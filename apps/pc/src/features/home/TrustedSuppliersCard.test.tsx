import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError, setTransportAdapter } from '@minsheng/api-client'
import { createQueryClient } from '../../query/client'
import { TrustedSuppliersCard } from './TrustedSuppliersCard'
import { TRUSTED_SUPPLIERS_MOCK, fetchTrustedSuppliersFromTrace } from './data/trustedSuppliers'
import type { TrustedSupplierItem } from './data/trustedSuppliers'

/**
 * 真实契约路径的请求参数验证(任务 4.3 / 3.3):真实分支经端点函数
 * `trace.listSuppliers` 取数,故用 api-client 的传输适配器拦截最终 URL
 * (端点函数内部调用的是同一份 `request()`,不走模块替换),直接断言查询串含
 * `trustedOnly=true`(TRACE-02)。
 */

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setTransportAdapter(null)
})

/** 目标页占位文案(口径 P-13:目标页本体未交付,只验证跳转到达) */
const SUPPLIER_HOME_MARKER = 'S-19 供应商主页(测试占位)'
const SUPPLIER_LIST_MARKER = '供应商列表页(测试占位)'
const SHOPS_MARKER = 'S-01 找好店页(测试占位)'

/** 供应商主页探针:把路由参数回显为文本,断言条目跳转的 :id 随条目变化 */
function SupplierHomeProbe() {
  const { supplierId } = useParams()
  return <p>{`${SUPPLIER_HOME_MARKER}:${supplierId}`}</p>
}

/** 测试注入独立查询客户端(关闭自动重试),避免用例之间共享缓存与重试计数 */
const renderCard = (load?: () => Promise<TrustedSupplierItem[]>) =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<TrustedSuppliersCard load={load} />} />
          <Route path="/suppliers" element={<p>{SUPPLIER_LIST_MARKER}</p>} />
          <Route path="/suppliers/:supplierId" element={<SupplierHomeProbe />} />
          <Route path="/shops" element={<p>{SHOPS_MARKER}</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

const region = (): HTMLElement => screen.getByTestId('home-trusted-suppliers')

describe('放心供应商卡 · TRACE-02 trustedOnly=true(任务 4.3 / 口径 P-10)', () => {
  it('后端未交付时缺省取数走 dev 占位,仅按契约字段渲染且不出现距离(spec:透明展示)', async () => {
    // 不注入 load:缺省即注入层 fetchTrustedSuppliers 的 dev 占位路径
    renderCard()

    expect(await screen.findByTestId('home-trusted-suppliers-card')).toBeTruthy()
    expect(region().dataset.state).toBe('success')

    // 卡头:标题 + 入选依据与非竞价说明(P-01)
    expect(screen.getByRole('heading', { name: '放心供应商' })).toBeTruthy()
    expect(screen.getByText('信用分 ≥85 且无质量投诉 · 动态授予，非竞价')).toBeTruthy()

    // 条目只渲染契约字段:脱敏名称·品类 / 信用分 / 好评率 / 放心标识
    expect(screen.getByText('金*农资 · 农资')).toBeTruthy()
    expect(screen.getByText('好评率 97%')).toBeTruthy()
    expect(screen.getAllByTestId('trusted-flag')).toHaveLength(TRUSTED_SUPPLIERS_MOCK.length)

    // 信用分语义色分档带 data-tone(四态设计说明 §4.1 / §9):
    // 占位数据遵守 trusted 授予规则(≥85),故全部落「红榜」success 档;
    // 60~84(良好)/ <60(待提升)两档由注入数据用例覆盖(见下方用例)
    const credits = screen.getAllByTestId('home-trusted-supplier-credit')
    expect(credits).toHaveLength(TRUSTED_SUPPLIERS_MOCK.length)
    expect(credits.map((chip) => chip.dataset.tone)).toEqual(
      TRUSTED_SUPPLIERS_MOCK.map(() => 'success'),
    )
    expect(screen.getByText('信用分 96 · 红榜')).toBeTruthy()
    expect(screen.getByText('信用分 86 · 红榜')).toBeTruthy()

    // 脱敏与无距离(用户裁决 #3:TRACE-02 无位置字段,卡片 MUST NOT 出现 km / 距离)
    expect(region().textContent).toContain('*')
    expect(region().textContent).not.toContain('km')
    expect(region().textContent).not.toContain('距离')

    // 卡头「查看全部」出口跳供应商列表页
    expect(screen.getByRole('link', { name: /查看全部/ }).getAttribute('href')).toBe('/suppliers')
  })

  it('首屏渲染骨架屏,数据到达后同一容器不重建(spec:加载态与最终内容同构)', async () => {
    renderCard(() => new Promise<TrustedSupplierItem[]>(() => {}))

    const regionBefore = region()
    expect(regionBefore.dataset.state).toBe('loading')
    // 骨架为容器透传的表格形态:1 表头行(卡头)+ rows 数据行(条目数)
    const table = regionBefore.querySelector('table')
    expect(table).not.toBeNull()
    expect(table?.querySelectorAll('thead tr')).toHaveLength(1)
    expect(table?.querySelectorAll('tbody tr')).toHaveLength(TRUSTED_SUPPLIERS_MOCK.length)
    expect(screen.queryByTestId('home-trusted-suppliers-card')).toBeNull()
  })

  it('请求失败呈现错误态:失败原因 + 重试动作,点击重试恢复展示(spec:榜单加载失败可重试)', async () => {
    const load = vi
      .fn<() => Promise<TrustedSupplierItem[]>>()
      .mockRejectedValueOnce(new ApiError('放心供应商服务未就绪', { kind: 'network' }))
      .mockResolvedValueOnce([...TRUSTED_SUPPLIERS_MOCK])
    renderCard(load)

    expect(await screen.findByText('放心供应商服务未就绪')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('网络异常,请检查网络后重试')).toBeTruthy()
    expect(screen.queryByTestId('home-trusted-suppliers-card')).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(load).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('home-trusted-suppliers-card')).toBeTruthy()
  })

  it('非 ApiError 的异常也落错误态(仍给可展示原因与重试)', async () => {
    renderCard(() => Promise.reject(new Error('供应商取数超时未分类')))

    expect(await screen.findByText('供应商取数超时未分类')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('无权限呈现无权限态,不按成功渲染(四态 MUST:无权限不空白)', async () => {
    renderCard(() =>
      Promise.reject(new ApiError('无权访问供应商列表', { kind: 'forbidden', code: 2002 })),
    )

    expect(await screen.findByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(region().dataset.state).toBe('forbidden')
    expect(screen.queryByTestId('home-trusted-suppliers-card')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('空态给「暂无放心供应商」结论与「去逛找好店」引导,而非空白(四态设计说明 §5)', async () => {
    renderCard(() => Promise.resolve([]))

    expect(await screen.findByText('暂无放心供应商')).toBeTruthy()
    expect(region().dataset.state).toBe('empty')
    const emptyLink = screen.getByRole('link', { name: '去逛找好店' })
    expect(emptyLink.getAttribute('href')).toBe('/shops')
    expect(screen.queryByTestId('home-trusted-suppliers-card')).toBeNull()

    // 引导动作真实可达 /shops
    fireEvent.click(emptyLink)
    expect(await screen.findByText(SHOPS_MARKER)).toBeTruthy()
  })

  it('每条目独立跳 /suppliers/:id,且 :id 随条目变化(用户裁决 #5 / 口径 P-13)', async () => {
    renderCard()

    await screen.findByTestId('home-trusted-suppliers-card')
    const links = screen.getAllByTestId('home-trusted-supplier-link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      TRUSTED_SUPPLIERS_MOCK.map((supplier) => `/suppliers/${supplier.supplierId}`),
    )
    // 每条目有可访问名称,读屏能分辨到具体主体
    expect(
      screen.getByRole('link', { name: `查看 ${TRUSTED_SUPPLIERS_MOCK[0].name} 的供应商主页` }),
    ).toBeTruthy()

    // 点击第一条到达对应供应商主页,而不是任一固定详情
    expect(
      screen.queryByText(`${SUPPLIER_HOME_MARKER}:${TRUSTED_SUPPLIERS_MOCK[0].supplierId}`),
    ).toBeNull()
    fireEvent.click(links[0])
    expect(
      await screen.findByText(`${SUPPLIER_HOME_MARKER}:${TRUSTED_SUPPLIERS_MOCK[0].supplierId}`),
    ).toBeTruthy()
  })

  it('卡头「查看全部」跳供应商列表页 /suppliers(卡片不整体跳单一详情)', async () => {
    renderCard()

    await screen.findByTestId('home-trusted-suppliers-card')
    fireEvent.click(screen.getByRole('link', { name: /查看全部/ }))

    expect(await screen.findByText(SUPPLIER_LIST_MARKER)).toBeTruthy()
  })

  it('数据源切换只改注入层:注入契约同形数据,结构不变且语义色三档/标识按数据渲染(任务 4.3 验证口径)', async () => {
    // 语义色其余档位(60~84 良好 / <60 待提升)由注入数据覆盖:
    // 占位数据只放 ≥85 的放心供应商,不把与 trusted 规则矛盾的分数写进 mock。
    // trusted:false 的条目低于授予门槛,仅用于验证「不臆造标识」。
    const backendShaped: TrustedSupplierItem[] = [
      {
        supplierId: 's_90000001',
        name: '测*农资',
        category: '农资',
        creditScore: 90,
        trusted: true,
        reviewRate: 0.9,
      },
      {
        supplierId: 's_90000002',
        name: '验*食材',
        category: '食材',
        creditScore: 84,
        trusted: false,
      },
      {
        // 可选的 reviewRate 缺省:卡片不臆造数值
        supplierId: 's_90000003',
        name: '低*分商户',
        category: '农资',
        creditScore: 55,
        trusted: false,
      },
    ]
    renderCard(() => Promise.resolve(backendShaped))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(screen.getAllByTestId('home-trusted-supplier-item')).toHaveLength(3)
    expect(screen.getByText('测*农资 · 农资')).toBeTruthy()
    expect(screen.getByText('信用分 90 · 红榜')).toBeTruthy()
    expect(screen.getByText('信用分 84 · 良好')).toBeTruthy()
    expect(screen.getByText('信用分 55 · 待提升')).toBeTruthy()
    // 三档语义色齐全:success / warning / error
    expect(screen.getAllByTestId('home-trusted-supplier-credit').map((chip) => chip.dataset.tone)).toEqual([
      'success',
      'warning',
      'error',
    ])
    // 仅 trusted=true 的条目展示放心标识(84/55 不满足 ≥85 授予规则 → 不显示)
    expect(screen.getAllByTestId('trusted-flag')).toHaveLength(1)
    expect(screen.getByText('好评率 90%')).toBeTruthy()
    // 默认 dev 占位数据不出现在注入数据源下
    expect(screen.queryByText('金*农资 · 农资')).toBeNull()
  })

  it('真实契约路径必带 trustedOnly=true(TRACE-02 请求参数口径)', async () => {
    const urls: string[] = []
    setTransportAdapter(async (config) => {
      urls.push(config.url)
      return {
        status: 200,
        data: JSON.stringify({
          code: 0,
          message: 'ok',
          data: {
            list: [...TRUSTED_SUPPLIERS_MOCK],
            total: TRUSTED_SUPPLIERS_MOCK.length,
            page: 1,
            pageSize: 5,
          },
        }),
      }
    })

    const suppliers = await fetchTrustedSuppliersFromTrace()

    expect(suppliers).toHaveLength(TRUSTED_SUPPLIERS_MOCK.length)
    expect(urls).toHaveLength(1)
    const url = new URL(urls[0] ?? '', 'http://gateway.local')
    expect(url.pathname).toBe('/trace/suppliers')
    expect(url.searchParams.get('page')).toBe('1')
    expect(url.searchParams.get('pageSize')).toBe('5')
    expect(url.searchParams.get('trustedOnly')).toBe('true')
    // 首页不做品类 / 信用分下限筛选:参数集合精确等于这三项
    expect([...url.searchParams.keys()].sort()).toEqual(['page', 'pageSize', 'trustedOnly'])
  })
})