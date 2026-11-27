import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@minsheng/api-client'
import { createQueryClient } from '../../query/client'
import { RecommendedProducts } from './RecommendedProducts'
import { RECOMMENDED_PRODUCT_MOCK } from './data/recommendedProducts'
import type { RecommendedProductItem } from './data/recommendedProducts'

/**
 * 今日推荐商品卡片流（任务 4.6 · spec Requirement「今日推荐商品卡片流」+
 * 「首页数据区四态表达」；trim-pc-to-delivered-scope 1.4 / 1.9 收口）：
 * - 四态（加载 / 空 / 错误 / 无权限）注入断言 data-state，照 DemoDataRegion.test.tsx 样板；
 * - 默认 mock 即验证「接口未交付时占位渲染」场景（P-12：不注入 load，走占位数据）；
 * - 断言渲染含推荐依据标签（信用分 / 溯源完整，G-03 理由透明）；
 * - 点商品卡不跳转（spec「推荐卡不做跨载体跳转」：商品详情由小程序端承载，1.4 摘掉外层 `<Link>`）；
 * - 成功态卡片流带「演示数据」标识（ADR §3.2：保留但数据仍走 mock，1.9）；
 * - 渲染顺序即接口返回序（R-07 无个性化排序的可测代理：注入乱序数据断言保序）。
 */

/** 把当前地址暴露给断言（声明式路由下没有 router.state 可读，沿 router.test.tsx 的写法） */
function LocationProbe() {
  const location = useLocation()
  return <p data-testid="location">{location.pathname}</p>
}

/** 测试注入独立查询客户端（关闭自动重试），避免用例之间共享缓存与重试计数 */
const renderRegion = (load?: () => Promise<RecommendedProductItem[]>) =>
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      <MemoryRouter>
        <RecommendedProducts load={load} />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )

const region = (): HTMLElement => screen.getByTestId('recommended-products')

afterEach(() => {
  cleanup()
})

describe('今日推荐商品卡片流 · 四态、演示数据标识与不跳转（任务 4.6 · PROD-11 mock 先行）', () => {
  it('接口未交付时按契约结构占位渲染（P-12 默认 mock）：成功态逐项呈现契约字段', async () => {
    // 不注入 load：走 data/recommendedProducts 的占位数据，即 spec 场景
    // 「推荐流接口未交付时占位渲染——按契约结构以占位数据渲染」
    renderRegion()

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(screen.getAllByTestId('recommended-product-card')).toHaveLength(RECOMMENDED_PRODUCT_MOCK.length)
    // 品名 / 价格（契约字符串小数原样渲染）/ 供应商名逐条出现
    for (const item of RECOMMENDED_PRODUCT_MOCK) {
      expect(screen.getByText(item.name)).toBeTruthy()
      expect(screen.getByText(item.price)).toBeTruthy()
      expect(screen.getByText(item.supplierName ?? '')).toBeTruthy()
    }
    // 品类（首期农资 / 食材）与计价单位
    expect(screen.getAllByText('农资')).toHaveLength(3)
    expect(screen.getAllByText('食材')).toHaveLength(3)
    expect(screen.getAllByText('/袋')).toHaveLength(3)
    expect(screen.getAllByText('/箱')).toHaveLength(2)
    expect(screen.getAllByText('/桶')).toHaveLength(1)
    // 金额等宽数字（03-组件与交互规范.md:30 金额右对齐 + tabular-nums）
    expect(screen.getByText('128.00').style.fontVariantNumeric).toBe('tabular-nums')
  })

  it('渲染顺序即接口返回序，前端无个性化重排（R-07：M1 通用推荐口径，不做行为画像排序）', async () => {
    // 注入一个与服务端信用加权序不同的乱序返回：若组件内存在任何重排
    // （按信用分 / 画像等），下列保序断言即失败
    const shuffled = [
      RECOMMENDED_PRODUCT_MOCK[3],
      RECOMMENDED_PRODUCT_MOCK[0],
      RECOMMENDED_PRODUCT_MOCK[5],
      RECOMMENDED_PRODUCT_MOCK[1],
      RECOMMENDED_PRODUCT_MOCK[4],
      RECOMMENDED_PRODUCT_MOCK[2],
    ]
    renderRegion(() => Promise.resolve(shuffled))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    const names = screen.getAllByTestId('product-name').map((node) => node.textContent)
    expect(names).toEqual(shuffled.map((item) => item.name))
  })

  it('首屏渲染骨架屏（加载态），数据到达后同一容器切换为成功态，不重建区域', async () => {
    let resolveItems: ((items: RecommendedProductItem[]) => void) | undefined
    const load = () =>
      new Promise<RecommendedProductItem[]>((resolve) => {
        resolveItems = resolve
      })
    renderRegion(load)

    expect(region().dataset.state).toBe('loading')
    // 骨架经 DataStateBoundary 渲染（容器 testId 派生；表格式近似的选型见组件注释）
    expect(screen.getByTestId('recommended-products-skeleton')).toBeTruthy()

    const regionBefore = region()
    resolveItems?.(RECOMMENDED_PRODUCT_MOCK)

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    // 同一容器节点：状态切换不重建区域，已渲染元素不位移
    expect(region()).toBe(regionBefore)
    expect(screen.getAllByTestId('recommended-product-card')).toHaveLength(RECOMMENDED_PRODUCT_MOCK.length)
  })

  it('推荐流为空呈现空态与引导动作（今日暂无推荐商品 + 去逛找好店），而非空白或无限加载', async () => {
    renderRegion(() => Promise.resolve([]))

    expect(await screen.findByText(/今日暂无推荐商品/)).toBeTruthy()
    expect(region().dataset.state).toBe('empty')
    // 空态 MUST 附引导动作（四态设计说明 §5：说明为什么空 + 引导动作）
    expect(screen.getByRole('link', { name: '去逛找好店' })).toBeTruthy()
    expect(screen.queryAllByTestId('recommended-product-card')).toHaveLength(0)
  })

  it('请求失败呈现错误态：失败原因 + 重试动作，重试成功后恢复卡片流', async () => {
    const load = vi
      .fn<() => Promise<RecommendedProductItem[]>>()
      .mockRejectedValueOnce(new ApiError('推荐服务不可达', { kind: 'network' }))
      .mockResolvedValueOnce(RECOMMENDED_PRODUCT_MOCK)
    renderRegion(load)

    expect(await screen.findByText('推荐服务不可达')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.getByRole('alert')).toBeTruthy()
    // 错误分类文案由 DataStateBoundary 统一给出（网络错误口径）
    expect(screen.getByText('网络异常,请检查网络后重试')).toBeTruthy()
    // 不是空白、也不是无限加载
    expect(screen.queryAllByTestId('recommended-product-card')).toHaveLength(0)
    expect(load).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '重试' }))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(load).toHaveBeenCalledTimes(2)
    expect(screen.getAllByTestId('recommended-product-card')).toHaveLength(RECOMMENDED_PRODUCT_MOCK.length)
  })

  it('无权限呈现无权限态，不按有权限渲染、不落错误态', async () => {
    renderRegion(() =>
      Promise.reject(new ApiError('无权访问今日推荐', { kind: 'forbidden', code: 2002 })),
    )

    expect(await screen.findByRole('heading', { name: '无权限' })).toBeTruthy()
    expect(region().dataset.state).toBe('forbidden')
    expect(screen.getByText('无权访问今日推荐')).toBeTruthy()
    expect(screen.queryAllByTestId('recommended-product-card')).toHaveLength(0)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('点商品卡不发生路由跳转（spec「推荐卡不做跨载体跳转」：详情页由小程序端承载）', async () => {
    renderRegion()
    await waitFor(() => expect(region().dataset.state).toBe('success'))

    // 1.4：关闭态卡片外层不再是 `<Link>`，而是普通容器——卡片仍有 data-testid 与全部展示字段
    const cards = screen.getAllByTestId('recommended-product-card')
    expect(cards).toHaveLength(RECOMMENDED_PRODUCT_MOCK.length)
    for (const card of cards) {
      expect(card.tagName).toBe('DIV')
      expect(card.closest('a')).toBeNull()
    }
    // 成功态整块不再有跳转链接（空态的「去逛找好店」不在此态渲染）
    expect(screen.queryAllByRole('link')).toHaveLength(0)

    fireEvent.click(cards[0])
    expect(screen.getByTestId('location').textContent).toBe('/')

    fireEvent.click(cards[cards.length - 1])
    expect(screen.getByTestId('location').textContent).toBe('/')
  })

  it('「演示数据」标识只在成功态出现：卡片流之前一个，加载 / 空 / 错误态均不渲染', async () => {
    // 1.9：ADR §3.2 的保留口径是「保留 + 数据仍走 mock，需标演示数据」
    let resolveItems: ((items: RecommendedProductItem[]) => void) | undefined
    renderRegion(
      () =>
        new Promise<RecommendedProductItem[]>((resolve) => {
          resolveItems = resolve
        }),
    )
    expect(region().dataset.state).toBe('loading')
    expect(screen.queryByTestId('recommended-demo-badge')).toBeNull()

    resolveItems?.(RECOMMENDED_PRODUCT_MOCK)
    await waitFor(() => expect(region().dataset.state).toBe('success'))
    const badge = screen.getByTestId('recommended-demo-badge')
    expect(badge.textContent).toBe('演示数据')
    // 整段卡片流只标一次，不逐卡重复
    expect(screen.getAllByTestId('recommended-demo-badge')).toHaveLength(1)
    // 位置口径：在商品网格之前
    const grid = screen.getByTestId('recommended-products-grid')
    expect(badge.compareDocumentPosition(grid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 徽标用 designTokens 取色（浅底深字），不写裸色值
    expect(badge.style.background).not.toBe('')
    expect(badge.style.color).not.toBe('')

    cleanup()

    // 空态不渲染（空态已有「去逛找好店」引导，不冒充有推荐数据）
    renderRegion(() => Promise.resolve([]))
    await waitFor(() => expect(region().dataset.state).toBe('empty'))
    expect(screen.queryByTestId('recommended-demo-badge')).toBeNull()

    cleanup()

    // 错误态不渲染
    renderRegion(() => Promise.reject(new ApiError('推荐服务不可达', { kind: 'network' })))
    expect(await screen.findByText('推荐服务不可达')).toBeTruthy()
    expect(region().dataset.state).toBe('error')
    expect(screen.queryByTestId('recommended-demo-badge')).toBeNull()
  })

  it('推荐依据标签：信用分按语义色分档（≥85 绿 / 60~84 橙），溯源完整两种取值各自成档', async () => {
    renderRegion()
    await waitFor(() => expect(region().dataset.state).toBe('success'))

    // G-03 五词「理由透明」：每卡都有信用分 + 溯源两条依据标签
    expect(screen.getAllByTestId('recommendation-basis')).toHaveLength(RECOMMENDED_PRODUCT_MOCK.length)
    const creditBadges = screen.getAllByTestId('credit-basis')
    expect(creditBadges).toHaveLength(RECOMMENDED_PRODUCT_MOCK.length)
    // 92（≥85）→ success；84（60~84）→ warning（四态设计说明 §4.1 语义色口径）
    const creditPairs = creditBadges.map((badge) => [badge.dataset.tone, badge.textContent])
    expect(creditPairs).toContainEqual(['success', '信用分 92'])
    expect(creditPairs).toContainEqual(['warning', '信用分 84'])

    const traceBadges = screen.getAllByTestId('trace-basis')
    const tracePairs = traceBadges.map((badge) => [badge.dataset.tone, badge.textContent])
    expect(tracePairs).toContainEqual(['success', '溯源完整'])
    expect(tracePairs).toContainEqual(['warning', '溯源未完整'])
  })

  it('契约可选字段缺省与低信用分档（≤40 红档）也能成卡，不因缺字段空白', async () => {
    // supplierName / unit 在 schema 中可选：缺省时对应行不渲染，其余契约字段照常
    const item: RecommendedProductItem = {
      itemId: 'item_20260901099',
      name: '散装土豆（占位缺省样例）',
      category: '食材',
      price: '2.50',
      creditScore: 38,
      traceComplete: false,
    }
    renderRegion(() => Promise.resolve([item]))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    expect(screen.getByText('散装土豆（占位缺省样例）')).toBeTruthy()
    expect(screen.getByText('2.50')).toBeTruthy()
    // 38 ≤ 40 → 红档（UI设计规范.md §2.5 低分口径）
    const badge = screen.getByTestId('credit-basis')
    expect(badge.dataset.tone).toBe('error')
    expect(badge.textContent).toBe('信用分 38')
    // 1.4：卡片仍完整成卡并保留 data-testid，但不再是链接、点击不跳转
    const card = screen.getByTestId('recommended-product-card')
    expect(card.tagName).toBe('DIV')
    fireEvent.click(card)
    expect(screen.getByTestId('location').textContent).toBe('/')
  })

  it('非有限数走 shared 口径：Infinity 与 NaN 一律落 error 档（不设本地特判）', async () => {
    /**
     * 2026-11-19 验收裁定（R12）：原实现让 `Infinity` 参与本地区间比较而被判为 success；
     * 归一后由 shared 的 `getCreditTier` 判 `!Number.isFinite` → RISK → error。这是已裁定的共享口径
     * （packages/shared/src/credit.ts「非有限数(NaN / Infinity / -Infinity)一律归 risk」），
     * 不是本组实现的选择；保留旧值只能在本地加 Infinity 特判，等于在 4.2 收敛后再埋一处
     * 第二来源，代价远大于收益（JSON 传输无法承载 Infinity，真实数据路径不可达），故接受归一。
     * 本用例把归一钉成显式契约，防止后来人按「旧行为」改回去。
     */
    const nonFinite: RecommendedProductItem[] = [
      {
        itemId: 'item_20261119001',
        name: '非有限数样例（Infinity）',
        category: '食材',
        price: '1.00',
        creditScore: Number.POSITIVE_INFINITY,
        traceComplete: true,
      },
      {
        itemId: 'item_20261119002',
        name: '非有限数样例（NaN）',
        category: '食材',
        price: '1.00',
        creditScore: Number.NaN,
        traceComplete: true,
      },
    ]
    renderRegion(() => Promise.resolve(nonFinite))

    await waitFor(() => expect(region().dataset.state).toBe('success'))
    // 两档都必须是 error（shared 的 RISK 档），且文案原样渲染分数、不被改写
    const pairs = screen.getAllByTestId('credit-basis').map((badge) => [badge.dataset.tone, badge.textContent])
    expect(pairs).toEqual([
      ['error', '信用分 Infinity'],
      ['error', '信用分 NaN'],
    ])
  })
})
