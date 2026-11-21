import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from '../../query/client'
import { RedBlackCard } from './RedBlackCard'
import { RED_BLACK_MOCK, RED_BLACK_QUERY } from './data/redBlack'
import type { RedBlackItem } from './data/redBlack'

/**
 * 红黑榜榜单卡(任务 4.2 · spec Requirement「优质小店榜单透明展示」+
 * 「首页数据区四态表达」,数据源 CRED-14):
 * - 四态(加载 / 空 / 错误 / 无权限)注入断言 data-state,照 RecommendedShopsCard.test.tsx 样板
 *   (QueryClientProvider + createQueryClient({ retry: 0 }),用例间不共享缓存与重试计数);
 * - 默认 mock 即验证「后端未实现时(口径 P-10)卡片仍照契约结构展示」场景;
 * - 语义色分档断言 `data-tone`(四态设计说明 §4.1 + §9 裁决:红榜 ≥85 / 良好 60~84);
 * - 请求参数与 CRED-14 query 表一致的断言(任务 4.2 验证项);
 * - 整卡跳 `/rankings`(S-04 红黑榜公示页)、空态引导跳 `/shops`;
 * - 不含距离(km)断言(spec 明文 MUST NOT 展示接口未提供的位置距离)。
 *
 * 注:本沙箱跑不了 vitest(esbuild spawn EPERM),用例照既有风格编写,不在本任务内执行。
 */

/** 落点探针:当前 pathname 供跳转断言(写法沿 HomeSearchBar.test.tsx / router.test.tsx) */
function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location-probe">{location.pathname}</p>
}

/**
 * 测试注入独立查询客户端(关闭自动重试),避免用例之间共享缓存与重试计数。
 * 卡片与探针并排常驻(不挂 Routes 的 * 分支):「未跳转」用例停留在 / 时探针也在。
 */
const renderCard = (load?: () => Promise<RedBlackItem[]>) =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={['/']}>
        <RedBlackCard load={load} />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )

const region = (): HTMLElement => screen.getByTestId('home-redblack')
const location = (): string | null => screen.getByTestId('location-probe').textContent

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('红黑榜卡 · CRED-14(任务 4.2 / 口径 P-10 后端未实现)', () => {
  it('后端未实现时缺省取数走契约形状占位,卡片仍照契约结构展示(P-10)', async () => {
    // 不注入 load:缺省即注入层 fetchRedBlackRanking 的 withDevMock(dev 态占位分支)——
    // 「真实数据拿不到时卡片仍展示」的默认路径验证
    renderCard()

    expect(await screen.findByTestId('home-redblack-card')).toBeTruthy()
    expect(region().dataset.state).toBe('success')

    // 卡头:标题 + 周期/非竞价说明(P-01;文案口径 P-14 待联调)
    expect(screen.getByRole('heading', { name: '红黑榜' })).toBeTruthy()
    expect(screen.getByText('本周榜单 · 信用加权公示,非竞价')).toBeTruthy()

    // 条目按契约字段渲染:脱敏名称 / 分数 / 上榜原因
    expect(screen.getByText('张*饭馆')).toBeTruthy()
    expect(screen.getByText('92 分 · 红榜')).toBeTruthy()
    expect(screen.getByText('明码标价')).toBeTruthy()
    // 同一上榜原因可重复出现(「放心供应商」两条),用 getAllByText 断言全部渲染
    expect(screen.getAllByText('放心供应商')).toHaveLength(2)
    expect(screen.getAllByText('明厨亮灶')).toHaveLength(2)
    expect(screen.getAllByTestId('home-redblack-item')).toHaveLength(RED_BLACK_MOCK.length)

    // 脱敏(R-03):名称带 * 占位,前端不还原
    expect(region().textContent).toContain('*')
    // 非竞价 + 无位置口径:契约无距离字段,卡片 MUST NOT 出现距离(design.md D4)
    expect(region().textContent).not.toContain('km')
    expect(region().textContent).not.toContain('距离')
    expect(region().textContent).not.toContain('竞价排名')
  })

  it('占位数据全部落红榜绿档(≥85,与 CRED-14 阈值一致,不伪造橙档条目)', async () => {
    renderCard()

    await screen.findByTestId('home-redblack-card')
    // 占位数据 92/90/88/86/85 全 ≥85 → 全绿档;60~84 橙档与 <60 红档由下方「注入契约同形数据」用例覆盖
    expect(screen.getAllByTestId('home-redblack-score').map((chip) => chip.dataset.tone)).toEqual([
      'success',
      'success',
      'success',
      'success',
      'success',
    ])
  })

  it('真实分支请求参数与 CRED-14 query 表一致,且不传契约外参数(P-14 无时间窗)', () => {
    // 真实分支的请求参数只有一个来源(注入层常量,经端点函数传入),此处逐项与契约对齐:
    // page/pageSize/listType 三个参数即首页取首屏红榜所需,契约外参数(如「本周」)不得出现
    expect(RED_BLACK_QUERY).toEqual({ page: 1, pageSize: 5, listType: 'RED' })
    // 参数集合精确等于契约允许的这三项:多一个(时间窗等)即失败
    expect(Object.keys(RED_BLACK_QUERY).sort()).toEqual(['listType', 'page', 'pageSize'])
  })

  it('首屏渲染骨架屏,数据到达后同一容器不重建(加载态与最终内容同构)', async () => {
    const load = vi.fn(() => Promise.resolve([...RED_BLACK_MOCK]))
    renderCard(load)

    const regionBefore = region()
    expect(regionBefore.dataset.state).toBe('loading')
    // 骨架为容器透传的表格形态:1 表头行(对应卡头)+ rows 数据行(对应条目数)
    const table = regionBefore.querySelector('table')
    expect(table).not.toBeNull()
    expect(table?.querySelectorAll('thead tr')).toHaveLength(1)
    expect(table?.querySelectorAll('tbody tr')).toHaveLength(RED_BLACK_MOCK.length)

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    // 状态切换不重建区域节点
    expect(region()).toBe(regionBefore)
    expect(screen.getAllByTestId('home-redblack-item')).toHaveLength(RED_BLACK_MOCK.length)
  })

  it('请求失败呈现错误态:失败原因 + 重试动作,点击重试恢复展示(spec:榜单加载失败可重试)', async () => {
    const load = vi
      .fn<() => Promise<RedBlackItem[]>>()
      .mockRejectedValueOnce(new ApiError('红黑榜服务未就绪', { kind: 'network' }))
      .mockResolvedValueOnce([...RED_BLACK_MOCK])
    renderCard(load)

    expect(await screen.findByText('红黑榜服务未就绪')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('网络异常,请检查网络后重试')).toBeTruthy()
    // 不是空白、也不是无限加载
    expect(screen.queryByTestId('home-redblack-card')).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(load).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('home-redblack-card')).toBeTruthy()
  })

  it('非 ApiError 的异常也落错误态(仍给可展示原因与重试)', async () => {
    renderCard(() => Promise.reject(new Error('红黑榜取数线程池拒绝')))

    expect(await screen.findByText('红黑榜取数线程池拒绝')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('无权限呈现无权限态,不按成功渲染(四态 MUST:无权限不空白)', async () => {
    renderCard(() =>
      Promise.reject(new ApiError('无权访问红黑榜', { kind: 'forbidden', code: 2002 })),
    )

    expect(await screen.findByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(region().dataset.state).toBe('forbidden')
    expect(screen.queryByTestId('home-redblack-card')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('空榜呈现空态与「本周暂无上榜」引导,而非空白(spec:空态必附引导,四态设计说明 §5)', async () => {
    renderCard(() => Promise.resolve([]))

    expect(await screen.findByText('本周暂无上榜')).toBeTruthy()
    expect(region().dataset.state).toBe('empty')
    expect(screen.getByRole('link', { name: '去逛找好店' })).toBeTruthy()
    expect(screen.queryByTestId('home-redblack-card')).toBeNull()
  })

  it('整卡可点击,跳转红黑榜公示页 /rankings(spec:榜单卡可点击跳转)', async () => {
    renderCard()

    await screen.findByTestId('home-redblack-card')
    expect(location()).toBe('/')

    fireEvent.click(screen.getByRole('link', { name: '查看红黑榜完整榜单' }))

    expect(location()).toBe('/rankings')
  })

  it('空态引导动作进入 /shops(空态给出口,不把用户困在空态)', async () => {
    renderCard(() => Promise.resolve([]))

    await screen.findByText('本周暂无上榜')
    fireEvent.click(screen.getByRole('link', { name: '去逛找好店' }))

    expect(location()).toBe('/shops')
  })

  it('注入契约同形数据:结构不变、条目数与档位随数据(后端交付后单点切换的代理验证)', async () => {
    // 模拟 CRED 后端交付后的数据源:同一 schema 形状的另一批条目,组件与页面结构零改动
    const backendShaped: RedBlackItem[] = [
      {
        subjectId: 'm_90000001',
        name: '孙*包子铺',
        subjectType: 'MERCHANT',
        score: 95,
        listType: 'RED',
        reason: '明厨亮灶',
        updatedAt: '2026-11-17T09:10:00Z',
      },
      {
        subjectId: 'sup_90000002',
        name: '赵*蔬菜合作社',
        subjectType: 'SUPPLIER',
        score: 72,
        listType: 'RED',
        reason: '放心供应商',
        updatedAt: '2026-11-17T09:10:00Z',
      },
      {
        // 增补 <60 档条目:占位数据遵守 CRED-14「≥85 红榜」阈值故不含低分条目,
        // 语义色第三档(待提升/红)只能由注入数据覆盖——否则该分支永远无用例触达
        subjectId: 'm_90000003',
        name: '郑*面馆',
        subjectType: 'MERCHANT',
        score: 55,
        listType: 'RED',
        reason: '限期整改',
        updatedAt: '2026-11-17T09:10:00Z',
      },
    ]
    renderCard(() => Promise.resolve(backendShaped))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(screen.getByTestId('home-redblack-card')).toBeTruthy()
    expect(screen.getAllByTestId('home-redblack-item')).toHaveLength(3)
    expect(screen.getByText('95 分 · 红榜')).toBeTruthy()
    expect(screen.getByText('72 分 · 良好')).toBeTruthy()
    expect(screen.getByText('55 分 · 待提升')).toBeTruthy()
    // 三档语义色随数据落位:≥85 绿 / 60~84 橙 / <60 红
    expect(
      screen.getAllByTestId('home-redblack-score').map((chip) => chip.dataset.tone),
    ).toEqual(['success', 'warning', 'error'])
    // 缺省占位数据不出现在注入数据源下(数据来源只有注入层一处)
    expect(screen.queryByText('张*饭馆')).toBeNull()
  })

  it('reason 为契约可选字段:缺省时不渲染空的原因行(不造假数据)', async () => {
    const withoutReason: RedBlackItem[] = [
      {
        subjectId: 'm_90000003',
        name: '郑*五金店',
        subjectType: 'MERCHANT',
        score: 87,
        listType: 'RED',
      },
    ]
    renderCard(() => Promise.resolve(withoutReason))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(screen.getByText('郑*五金店')).toBeTruthy()
    expect(screen.getByText('87 分 · 红榜')).toBeTruthy()
    // 只有名称与徽标两段,原因段不渲染
    expect(screen.getAllByTestId('home-redblack-item')[0].textContent).toBe('郑*五金店87 分 · 红榜')
  })
})