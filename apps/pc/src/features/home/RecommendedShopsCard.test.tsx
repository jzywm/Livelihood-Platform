import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from '../../query/client'
import { RecommendedShopsCard } from './RecommendedShopsCard'
import { RECOMMENDED_SHOPS_MOCK } from './data/recommendedShops'
import type { RecommendedShopItem } from './data/recommendedShops'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** /recommend 目标页占位文案:断言跳转到达(口径 P-13:目标页本体未交付) */
const RECOMMEND_MARKER = 'S-23 优质小店榜单页(测试占位)'

/** 测试注入独立查询客户端(关闭自动重试),避免用例之间共享缓存与重试计数 */
const renderCard = (load?: () => Promise<RecommendedShopItem[]>) =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<RecommendedShopsCard load={load} />} />
          <Route path="/recommend" element={<p>{RECOMMEND_MARKER}</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

const region = (): HTMLElement => screen.getByTestId('home-recommended-shops')

describe('优质小店卡 · CIVIC-17 mock 先行(任务 4.4 / 口径 P-11)', () => {
  it('后端未交付时缺省取数走本地 mock,卡片照契约结构展示(spec:接口未交付时仍展示)', async () => {
    // 不注入 load:缺省即注入层 fetchRecommendedShops 的本地 mock——
    // 「后端未交付时卡片仍展示」的默认路径验证
    renderCard()

    expect(await screen.findByTestId('home-recommended-shops-card')).toBeTruthy()
    expect(region().dataset.state).toBe('success')

    // 卡头与条目按契约字段渲染:名称(契约侧脱敏,带 *)/行业/信用分/好评率/点评数/标签
    expect(screen.getByRole('heading', { name: '优质小店' })).toBeTruthy()
    expect(screen.getByText('张*饭馆 · 餐饮')).toBeTruthy()
    expect(screen.getByText('好评率 95% · 128 条点评')).toBeTruthy()
    // 标签可重复出现(两条同持「放心供应商」),用 getAllByText 断言全部渲染
    expect(screen.getAllByText('放心供应商')).toHaveLength(2)
    expect(screen.getByText('明厨亮灶')).toBeTruthy()

    // mock 覆盖语义色两档(四态设计说明 §4.1:≥85 绿 / 60~84 橙),
    // 徽标带 data-tone 供档位断言,与 StatusBadge 口径一致
    const credits = screen.getAllByTestId('home-recommended-shop-credit')
    expect(credits).toHaveLength(RECOMMENDED_SHOPS_MOCK.length)
    expect(credits.map((chip) => chip.dataset.tone)).toEqual([
      'success',
      'success',
      'warning',
      'warning',
      'warning',
    ])

    // 非竞价脱敏口径:名称含脱敏占位,不出现距离与竞价位次痕迹(design.md D4 / P-01)
    expect(region().textContent).toContain('*')
    expect(region().textContent).not.toContain('km')
    expect(region().textContent).not.toContain('距离')
    expect(screen.getByText('按信用分与群众点评加权排序 · 免费上榜,非竞价')).toBeTruthy()
  })

  it('首屏渲染骨架屏,数据到达后同一容器不重建(spec:加载态与最终内容同构)', async () => {
    const load = vi.fn(() => Promise.resolve([...RECOMMENDED_SHOPS_MOCK]))
    renderCard(load)

    const regionBefore = region()
    expect(regionBefore.dataset.state).toBe('loading')
    // 骨架为容器透传的表格形态:1 表头行(对应卡头)+ rows 数据行(对应条目数)
    const table = regionBefore.querySelector('table')
    expect(table).not.toBeNull()
    expect(table?.querySelectorAll('thead tr')).toHaveLength(1)
    expect(table?.querySelectorAll('tbody tr')).toHaveLength(RECOMMENDED_SHOPS_MOCK.length)

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    // 状态切换不重建区域节点
    expect(region()).toBe(regionBefore)
    expect(screen.getAllByTestId('home-recommended-shop-item')).toHaveLength(
      RECOMMENDED_SHOPS_MOCK.length,
    )
  })

  it('请求失败呈现错误态:失败原因 + 重试动作,点击重试恢复展示(spec:榜单加载失败可重试)', async () => {
    const load = vi
      .fn<() => Promise<RecommendedShopItem[]>>()
      .mockRejectedValueOnce(new ApiError('优质小店榜服务未就绪', { kind: 'network' }))
      .mockResolvedValueOnce([...RECOMMENDED_SHOPS_MOCK])
    renderCard(load)

    expect(await screen.findByText('优质小店榜服务未就绪')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('alert')).toBeTruthy()
    expect(screen.getByText('网络异常,请检查网络后重试')).toBeTruthy()
    // 不是空白、也不是无限加载
    expect(screen.queryByTestId('home-recommended-shops-card')).toBeNull()
    expect(load).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(load).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('home-recommended-shops-card')).toBeTruthy()
  })

  it('非 ApiError 的异常也落错误态(仍给可展示原因与重试)', async () => {
    renderCard(() => Promise.reject(new Error('榜单取数线程池拒绝')))

    expect(await screen.findByText('榜单取数线程池拒绝')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('无权限呈现无权限态,不按成功渲染(四态 MUST:无权限不空白)', async () => {
    renderCard(() =>
      Promise.reject(new ApiError('无权访问优质小店榜', { kind: 'forbidden', code: 2002 })),
    )

    expect(await screen.findByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(region().dataset.state).toBe('forbidden')
    expect(screen.queryByTestId('home-recommended-shops-card')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('空榜单呈现空态与引导动作,而非空白(spec:空态必附引导,四态设计说明 §5)', async () => {
    renderCard(() => Promise.resolve([]))

    expect(await screen.findByText('暂无优质小店上榜')).toBeTruthy()
    expect(region().dataset.state).toBe('empty')
    expect(screen.getByRole('link', { name: '去逛找好店' })).toBeTruthy()
    expect(screen.queryByTestId('home-recommended-shops-card')).toBeNull()
  })

  it('整卡可点击,跳转优质小店榜单页 /recommend(spec:榜单卡可点击跳转)', async () => {
    renderCard()

    await screen.findByTestId('home-recommended-shops-card')
    expect(screen.queryByText(RECOMMEND_MARKER)).toBeNull()

    fireEvent.click(screen.getByRole('link', { name: '查看优质小店完整榜单' }))

    expect(await screen.findByText(RECOMMEND_MARKER)).toBeTruthy()
  })

  it('空态引导动作同样进入 /recommend(空态给出口,不把用户困在空态)', async () => {
    renderCard(() => Promise.resolve([]))

    await screen.findByText('暂无优质小店上榜')
    fireEvent.click(screen.getByRole('link', { name: '去逛找好店' }))

    expect(await screen.findByText(RECOMMEND_MARKER)).toBeTruthy()
  })

  it('数据源切换只改注入层:注入契约同形数据,页面结构不变(任务 4.4 验证口径)', async () => {
    // 模拟后端交付后的数据源:load 换成返回同 schema 形状的另一批数据,
    // 组件与页面结构零改动
    const backendShaped: RecommendedShopItem[] = [
      {
        merchantId: 'm_90000001',
        name: '孙*包子铺',
        industry: '餐饮',
        creditScore: 92,
        reviewRate: 0.97,
        reviewCount: 301,
        tags: ['明厨亮灶'],
      },
      {
        merchantId: 'm_90000002',
        name: '钱*修鞋摊',
        industry: '维修',
        creditScore: 78,
        reviewRate: 0.86,
        reviewCount: 19,
      },
    ]
    renderCard(() => Promise.resolve(backendShaped))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    // 结构标识与字段渲染方式同默认 mock 路径,条目数随数据、不随数据源
    expect(screen.getByTestId('home-recommended-shops-card')).toBeTruthy()
    expect(screen.getAllByTestId('home-recommended-shop-item')).toHaveLength(2)
    expect(screen.getByText('孙*包子铺 · 餐饮')).toBeTruthy()
    expect(screen.getByText('信用分 92 · 红榜')).toBeTruthy()
    expect(screen.getByText('信用分 78 · 良好')).toBeTruthy()
    // 默认 mock 数据不出现在注入数据源下
    expect(screen.queryByText('张*饭馆 · 餐饮')).toBeNull()
  })
})
