/**
 * 首页展示层单测(P-02;tasks 2.2;design D8:`.vue` 不进 lint/tsc,组件正确性由本文件兜底)。
 *
 * 覆盖的验收:
 * 1. 「无今日提醒」:渲染后的文本不含「今日提醒」(queryByText 为空);
 * 2. 「快捷入口不依赖接口」:两个接口都失败时 4 个入口仍渲染,点击走已注册路由
 *    (tab 走 switchTab、页面栈页走 navigateTo);
 * 3. 「商品未就绪时入口不可点」(BUG-001):商品详情入口保持可见、标注「暂未开放」、disabled,
 *    点击 navigateTo 0 次;同组「秒杀会场」照常跳转;
 * 4. 「首页空态不借用筛选文案」(BUG-011):红榜空态显示「暂无红榜数据」+「去红黑榜看看」,
 *    不含「换个筛选条件」;
 * 5. 「单卡失败不影响其余」:红黑榜失败时该卡 errorKind = network、账户区正常;反之账户区
 *    service 错误时红黑榜照常渲染;
 * 6. 「红黑榜摘要卡数据」:成功时按契约字段渲染(名称 / 分数 / 红黑档 / 主体类型 / 上榜原因)。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import HomeBoard from './HomeBoard.vue'
import { PAGE_PATHS, isRegisteredRoute } from '../../router'
import {
  configureSessionHooks,
  installMiniProgramTransport,
  setRequestLogger,
} from '../../request'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import { setRuntimeForTest, tryRuntime } from '../../runtime/uni'
import type {
  AccountSummary,
  HomeSectionView,
  RecommendResult,
  RecommendSectionView,
  RedBlackSummary,
} from './home-data'
import {
  createHomeSections,
  loadHomeSections,
  toSectionView,
} from './home-data'
import {
  PRODUCT_ENTRIES,
  QUICK_ENTRIES,
  openProfileGuide,
  openQuickEntry,
  openRankingsBoard,
} from './quick-entries'
import { openMerchantDetail } from './detail-nav'

/** 账户区就绪数据(契约字段) */
const ACCOUNT_READY: HomeSectionView<AccountSummary> = {
  state: 'ready',
  data: { role: 'CONSUMER', realNameStatus: 'REALNAMED', mobile: '138****8000' },
  errorKind: null,
  errorMessage: null,
}

/** 红黑榜摘要就绪数据(只含契约字段) */
const RED_BLACK_READY: HomeSectionView<readonly RedBlackSummary[]> = {
  state: 'ready',
  data: [
    {
      subjectId: 'm_20260825001',
      name: '张*饭馆',
      subjectType: 'MERCHANT',
      score: 92,
      listType: 'RED',
      reason: '放心供应商',
    },
  ],
  errorKind: null,
  errorMessage: null,
}

/** 「为你推荐」契约候选(顺序故意不是按价格/名称排,用于断言渲染顺序 == 入参顺序) */
const RECOMMEND_CANDIDATES: RecommendResult['candidates'] = [
  {
    itemId: 'item_food_rice_001',
    name: '五常大米 5kg',
    category: '食材',
    price: 59.9,
    creditScore: 92,
    traceComplete: true,
    reviewRate: 0.96,
    reasons: ['供应商信用分 92,高于放心线 90', '溯源信息完整', '价格低于同类均价 8%', '好评率 96%'],
  },
  {
    itemId: 'item_food_oil_002',
    name: '非转基因食用油 5L',
    category: '食材',
    price: 79,
    creditScore: 88,
    traceComplete: true,
    reasons: ['供应商信用分 88', '溯源信息完整', '价格低于同类均价 5%'],
  },
  {
    itemId: 'item_flour_003',
    name: '高筋面粉 10kg',
    category: '食材',
    price: 45,
    creditScore: 85,
    traceComplete: false,
    reviewRate: 0.91,
    reasons: ['供应商信用分 85', '溯源信息不完整,已如实标注'],
  },
]

/** 「为你推荐」就绪快照(GENERAL + 演示数据标关闭) */
const RECOMMEND_DATA: RecommendResult = {
  candidates: RECOMMEND_CANDIDATES,
  insufficient: false,
  notice: null,
  mode: 'GENERAL',
  degraded: 'profile_missing',
  demo: false,
  personalized: false,
}

const RECOMMEND_READY: RecommendSectionView = {
  state: 'ready',
  data: RECOMMEND_DATA,
  errorKind: null,
  errorMessage: null,
  loggedIn: true,
  showProfileGuide: false,
}

/** 契约成功信封 */
const successEnvelope = (data: unknown) => ({
  statusCode: 200,
  data: { code: 0, message: 'ok', data, traceId: 'trace-home' },
})

/** 按文本找节点;找不到返回 null(验收要求「queryByText 为空」的同一语义) */
const queryByText = (wrapper: VueWrapper, text: string) =>
  wrapper.findAll('*').find((node) => node.text().includes(text)) ?? null

interface MountHandlers {
  readonly onRetryAccount?: () => void
  readonly onRetryRedBlack?: () => void
  readonly onRetryRecommend?: () => void
  readonly onCompleteProfile?: () => void
  readonly onOpenRankings?: () => void
}

/** 装配 HomeBoard:入口常量与三区快照都由页面注入,这里只替换回调 */
const mountBoard = (
  account: HomeSectionView<AccountSummary>,
  redBlack: HomeSectionView<readonly RedBlackSummary[]>,
  handlers: MountHandlers = {},
  recommend: RecommendSectionView = RECOMMEND_READY,
) =>
  mount(HomeBoard, {
    props: {
      account,
      redBlack,
      recommend,
      entries: QUICK_ENTRIES,
      goodsEntries: PRODUCT_ENTRIES,
      onRetryAccount: handlers.onRetryAccount ?? (() => {}),
      onRetryRedBlack: handlers.onRetryRedBlack ?? (() => {}),
      onRetryRecommend: handlers.onRetryRecommend ?? (() => {}),
      onCompleteProfile: handlers.onCompleteProfile ?? openProfileGuide,
      // 页面装配的顺序:入口点击 → openQuickEntry(纯导航逻辑);摘要条目 → openMerchantDetail;
      // 红榜空态 → openRankingsBoard(与快捷入口同一条 P-05 纯导航)
      onOpenRankings: handlers.onOpenRankings ?? openRankingsBoard,
      onSelect: openQuickEntry,
      onSelectMerchant: openMerchantDetail,
    },
  })

beforeEach(() => {
  setRequestLogger(() => {})
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
  installMiniProgramTransport()
})

afterEach(() => {
  uninstallFakeUni()
  setRequestLogger(null)
  configureSessionHooks({ getAccessToken: null, refreshToken: null, onUnauthorized: null })
})

/** 在 fake uni 上补导航 API,用于断言入口点击的真实落点 */
const installNavigation = () => {
  const navigateTo = vi.fn((options: { url: string }) => options.url)
  const switchTab = vi.fn((options: { url: string }) => options.url)
  let runtime = tryRuntime<Record<string, unknown>>('pages/home/home-board.spec')
  if (runtime === null) {
    runtime = {}
    setRuntimeForTest(runtime)
  }
  runtime.navigateTo = navigateTo
  runtime.switchTab = switchTab
  return { navigateTo, switchTab }
}

describe('首页:不出现今日提醒', () => {
  it('就绪渲染后文本不含「今日提醒」,queryByText 为空', () => {
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY)

    expect(queryByText(wrapper, '今日提醒')).toBeNull()
    expect(wrapper.text()).not.toContain('今日提醒')
  })

  it('两个数据区都失败时也不出现「今日提醒」', async () => {
    installFakeUni(() => ({ fail: 'request:fail' }))
    const sections = createHomeSections()
    await loadHomeSections(sections)

    const wrapper = mountBoard(toSectionView(sections.account), toSectionView(sections.redBlack))

    expect(queryByText(wrapper, '今日提醒')).toBeNull()
  })
})

describe('首页:快捷入口不依赖接口', () => {
  it('两个接口都失败时,4 个入口仍渲染且点击跳已注册路由', async () => {
    installFakeUni(() => ({ fail: 'request:fail' }))
    const sections = createHomeSections()
    await loadHomeSections(sections)
    expect(sections.account.state.value).toBe('error')
    expect(sections.redBlack.state.value).toBe('error')

    const { navigateTo, switchTab } = installNavigation()
    const wrapper = mountBoard(toSectionView(sections.account), toSectionView(sections.redBlack))

    const entries = wrapper.findAll('[data-entry]')
    expect(entries).toHaveLength(4)
    // 4 个快捷入口全部可点(商品详情的置灰不影响它们)
    expect(entries.every((entry) => entry.attributes('data-available') === 'true')).toBe(true)
    expect(entries.every((entry) => entry.attributes('disabled') === undefined)).toBe(true)

    for (const key of ['shops', 'rankings', 'mine', 'assistant']) {
      await wrapper.find(`[data-entry="${key}"]`).trigger('click')
    }

    // tab 页走 switchTab,页面栈页走 navigateTo(微信平台约束),落点全部是已注册路径
    expect(switchTab).toHaveBeenCalledWith({ url: PAGE_PATHS.shops })
    expect(switchTab).toHaveBeenCalledWith({ url: PAGE_PATHS.rankings })
    expect(switchTab).toHaveBeenCalledWith({ url: PAGE_PATHS.mine })
    expect(navigateTo).toHaveBeenCalledWith({ url: PAGE_PATHS.assistant })
    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(switchTab).toHaveBeenCalledTimes(3)

    const urls = [
      ...switchTab.mock.calls.map(([options]) => options.url),
      ...navigateTo.mock.calls.map(([options]) => options.url),
    ]
    expect(urls.every((url) => isRegisteredRoute(url))).toBe(true)
    expect(new Set(urls).size).toBe(4)
  })
})

describe('首页:红黑榜摘要条目跳一店一档(任务 4.1;design D5)', () => {
  it('点击摘要条目走 navigateTo 跳 P-04,query 带 merchantId', async () => {
    const { navigateTo } = installNavigation()
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY)

    await wrapper.get('.redblack-row').trigger('click')

    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalledWith({
      url: '/pages/shop/detail?merchantId=m_20260825001',
    })
    expect(isRegisteredRoute('/pages/shop/detail?merchantId=m_20260825001')).toBe(true)
  })
})

describe('首页:商品详情入口暂未开放(BUG-001;spec「商品未就绪时入口不可点」)', () => {
  it('两个接口都失败时入口仍可见但不可点:标注「暂未开放」、点击不跳转;秒杀会场照常跳转', async () => {
    installFakeUni(() => ({ fail: 'request:fail' }))
    const sections = createHomeSections()
    await loadHomeSections(sections)
    expect(sections.account.state.value).toBe('error')
    expect(sections.redBlack.state.value).toBe('error')

    const { navigateTo, switchTab } = installNavigation()
    const wrapper = mountBoard(toSectionView(sections.account), toSectionView(sections.redBlack))

    const entries = wrapper.findAll('[data-goods-entry]')
    expect(entries).toHaveLength(2)
    // 入口保持可见(不隐藏),文案由「商品详情」+「暂未开放」组成
    expect(entries.map((entry) => entry.text())).toEqual(['商品详情暂未开放', '秒杀会场'])

    const itemEntry = wrapper.get('[data-goods-entry="itemDetail"]')
    expect(itemEntry.attributes('data-available')).toBe('false')
    expect(itemEntry.attributes('aria-disabled')).toBe('true')
    expect((itemEntry.element as HTMLButtonElement).disabled).toBe(true)
    expect(wrapper.text()).toContain('暂未开放')
    expect(wrapper.find('[data-goods-entry="seckill"]').attributes('data-available')).toBe('true')

    // ① 点击商品详情:navigateTo 与 switchTab 都不被调用(不可进入的入口不可点)
    await itemEntry.trigger('click')
    expect(navigateTo).not.toHaveBeenCalled()
    expect(switchTab).not.toHaveBeenCalled()

    // 导航层同样拒绝:即使绕过按钮直接调用 openQuickEntry,也不发起跳转
    openQuickEntry(PRODUCT_ENTRIES[0])
    expect(navigateTo).not.toHaveBeenCalled()
    expect(switchTab).not.toHaveBeenCalled()

    // ④ 同组其余入口仍可点击并跳转
    await wrapper.get('[data-goods-entry="seckill"]').trigger('click')
    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalledWith({ url: PAGE_PATHS.seckill })
    expect(isRegisteredRoute(PAGE_PATHS.seckill)).toBe(true)
  })
})

describe('首页:单卡失败不影响其余区域', () => {
  it('红黑榜失败 → 该卡 DataState 呈 error(network),账户区正常渲染', async () => {
    installFakeUni((call) =>
      call.url.startsWith('/cred/redblack')
        ? { fail: 'request:fail' }
        : successEnvelope({
            accountId: 'acc_6d5e4f3a2b1c',
            role: 'CONSUMER',
            realNameStatus: 'REALNAMED',
            walletStatus: 'ACTIVE',
            mobile: '138****8000',
          }),
    )
    const sections = createHomeSections()
    await loadHomeSections(sections)

    const onRetryRedBlack = vi.fn()
    const onRetryAccount = vi.fn()
    const wrapper = mountBoard(toSectionView(sections.account), toSectionView(sections.redBlack), {
      onRetryRedBlack,
      onRetryAccount,
    })

    const redBlackState = wrapper.find('.home-section--redblack .data-state')
    expect(redBlackState.attributes('data-state')).toBe('error')
    expect(redBlackState.text()).toContain('网络连接失败')
    expect(wrapper.find('.home-section--redblack').text()).toContain('网络异常,请检查网络后重试')

    const accountState = wrapper.find('.home-section--account .data-state')
    expect(accountState.attributes('data-state')).toBe('ready')
    expect(wrapper.find('.home-section--account').text()).toContain('138****8000')

    // 重试只作用于失败的那一区
    await wrapper.find('.home-section--redblack .data-state__retry').trigger('click')
    expect(onRetryRedBlack).toHaveBeenCalledTimes(1)
    expect(onRetryAccount).not.toHaveBeenCalled()
  })

  it('账户区失败(service)→ 该卡呈服务错误态,红黑榜照常渲染', () => {
    const accountError: HomeSectionView<AccountSummary> = {
      state: 'error',
      data: null,
      errorKind: 'service',
      errorMessage: '请求失败(HTTP 500)',
    }

    const wrapper = mountBoard(accountError, RED_BLACK_READY)

    const accountState = wrapper.find('.home-section--account .data-state')
    expect(accountState.attributes('data-state')).toBe('error')
    expect(accountState.text()).toContain('服务暂时不可用')
    expect(wrapper.find('.home-section--account').text()).toContain('请求失败(HTTP 500)')

    const redBlackState = wrapper.find('.home-section--redblack .data-state')
    expect(redBlackState.attributes('data-state')).toBe('ready')
    expect(wrapper.find('.home-section--redblack').text()).toContain('张*饭馆')
  })
})

describe('首页:红黑榜摘要卡按契约字段渲染', () => {
  it('成功时渲染名称 / 红黑档 / 主体类型 / 分数 / 上榜原因', () => {
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY)

    expect(wrapper.find('.home-section--redblack').text()).toContain('张*饭馆')
    expect(wrapper.find('.home-section--redblack').text()).toContain('红榜')
    expect(wrapper.find('.home-section--redblack').text()).toMatch(/商户\s*·\s*信用分\s*92/)
    expect(wrapper.find('.home-section--redblack').text()).toContain('放心供应商')
  })

  it('红黑榜为空 → 该卡呈「暂无红榜数据」空态并提供「去红黑榜看看」入口', async () => {
    const empty: HomeSectionView<readonly RedBlackSummary[]> = {
      state: 'empty',
      data: [],
      errorKind: null,
      errorMessage: null,
    }
    const { switchTab } = installNavigation()

    const wrapper = mountBoard(ACCOUNT_READY, empty)

    const redBlackState = wrapper.find('.home-section--redblack .data-state')
    expect(redBlackState.attributes('data-state')).toBe('empty')
    expect(wrapper.find('.home-section--redblack').text()).toContain('暂无红榜数据')
    expect(wrapper.find('.home-section--redblack').text()).not.toContain('换个筛选条件')

    const action = wrapper.find('.home-section--redblack .data-state__empty-action')
    expect(action.exists()).toBe(true)
    expect(action.text()).toContain('去红黑榜看看')

    // 空态动作直达 P-05(红黑榜是 tab 页,走 switchTab)
    await action.trigger('click')
    expect(switchTab).toHaveBeenCalledTimes(1)
    expect(switchTab).toHaveBeenCalledWith({ url: PAGE_PATHS.rankings })
  })
})

describe('巡页回归:已知页面缺陷（docs/qa/MP-缺陷台账.md）', () => {
  // BUG-011:首页没有筛选控件,空态却复用「换个筛选条件」;修复后由 it.fails 转正。
  it('BUG-011:首页红黑榜空态显示「暂无红榜数据」,不出现「换个筛选条件」', () => {
    const empty: HomeSectionView<readonly RedBlackSummary[]> = {
      state: 'empty',
      data: [],
      errorKind: null,
      errorMessage: null,
    }
    const wrapper = mountBoard(ACCOUNT_READY, empty)

    const redBlackText = wrapper.find('.home-section--redblack').text()
    expect(redBlackText).toContain('暂无红榜数据')
    expect(wrapper.text()).not.toContain('换个筛选条件')
    expect(wrapper.find('.home-section--redblack .data-state__empty-action').text()).toContain(
      '去红黑榜看看',
    )
  })
})

describe('首页「为你推荐」:候选 / 理由 / 演示标 / mode 原样渲染(任务 8.1、8.2)', () => {
  it('候选按入参顺序逐条渲染,每条理由原样可见,价格 / 信用分 / 溯源 / 好评率齐全', () => {
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY)

    expect(wrapper.get('.home-section--recommend').attributes('data-recommend-state')).toBe(
      'ready',
    )
    const items = wrapper.findAll('[data-recommend-item]')
    expect(items).toHaveLength(3)
    expect(items.map((item) => item.find('.recommend-item__name').text())).toEqual([
      '五常大米 5kg',
      '非转基因食用油 5L',
      '高筋面粉 10kg',
    ])
    expect(items.map((item) => item.attributes('data-item-id'))).toEqual([
      'item_food_rice_001',
      'item_food_oil_002',
      'item_flour_003',
    ])

    // 结构化理由逐条原样:第一条 4 条,第二条 3 条,第三条 2 条
    expect(items[0]?.findAll('.recommend-item__reason').map((node) => node.text())).toEqual(
      RECOMMEND_CANDIDATES[0]?.reasons,
    )
    expect(items[1]?.findAll('.recommend-item__reason').map((node) => node.text())).toEqual(
      RECOMMEND_CANDIDATES[1]?.reasons,
    )
    expect(items[2]?.findAll('.recommend-item__reason').map((node) => node.text())).toEqual(
      RECOMMEND_CANDIDATES[2]?.reasons,
    )

    const firstMeta = items[0]?.find('.recommend-item__meta').text() ?? ''
    expect(firstMeta).toContain('¥59.90')
    expect(firstMeta).toContain('信用分 92')
    expect(firstMeta).toContain('溯源完整')
    expect(firstMeta).toContain('好评率 96%')
    const thirdMeta = items[2]?.find('.recommend-item__meta').text() ?? ''
    expect(thirdMeta).toContain('溯源不完整')
  })

  it('demo=true 时每张候选卡各带一枚「演示数据」标;demo=false 时不显示', () => {
    const withDemo = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      data: { ...RECOMMEND_DATA, demo: true },
    })
    const badges = withDemo.findAll('[data-demo-badge]')
    expect(badges).toHaveLength(3)
    expect(badges.every((badge) => badge.text() === '演示数据')).toBe(true)

    const withoutDemo = mountBoard(ACCOUNT_READY, RED_BLACK_READY)
    expect(withoutDemo.findAll('[data-demo-badge]')).toHaveLength(0)
  })

  it('mode 展示:data-mode 与文案随结果变化(GENERAL=通用推荐,PERSONALIZED=个性化推荐)', () => {
    const general = mountBoard(ACCOUNT_READY, RED_BLACK_READY)
    const generalMode = general.get('[data-recommend-mode]')
    expect(generalMode.attributes('data-mode')).toBe('GENERAL')
    expect(generalMode.text()).toBe('通用推荐')

    const personalized = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      data: { ...RECOMMEND_DATA, mode: 'PERSONALIZED', degraded: null, personalized: true },
    })
    const personalizedMode = personalized.get('[data-recommend-mode]')
    expect(personalizedMode.attributes('data-mode')).toBe('PERSONALIZED')
    expect(personalizedMode.text()).toBe('个性化推荐')
  })
})

describe('首页「为你推荐」:加载 / 空 / 候选不足 / 错误四态(任务 8.1)', () => {
  it('加载态:显示「正在加载推荐」,不渲染候选与 mode 标', () => {
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      state: 'loading',
      data: null,
    })

    expect(wrapper.find('[data-recommend-panel="loading"]').text()).toContain('正在加载推荐')
    expect(wrapper.findAll('[data-recommend-item]')).toHaveLength(0)
    expect(wrapper.find('[data-recommend-mode]').exists()).toBe(false)
  })

  it('空态:显示「暂无推荐内容」,不显示候选', () => {
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      state: 'empty',
      data: { ...RECOMMEND_DATA, candidates: [], notice: null, degraded: null },
    })

    expect(wrapper.find('[data-recommend-panel="empty"]').text()).toContain('暂无推荐内容')
    expect(wrapper.findAll('[data-recommend-item]')).toHaveLength(0)
    expect(wrapper.find('[data-recommend-notice]').exists()).toBe(false)
  })

  it('候选不足态:显示契约 notice 并保留候选;notice 缺省时用「当前没有符合条件的推荐」', () => {
    const firstCandidate = RECOMMEND_CANDIDATES[0]
    const withNotice = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      state: 'insufficient',
      data: {
        ...RECOMMEND_DATA,
        candidates: firstCandidate === undefined ? [] : [firstCandidate],
        insufficient: true,
        degraded: 'insufficient',
        notice: '当前品类符合「放心」标准的在售商品较少,已为您展示最接近的选项',
      },
    })
    expect(withNotice.get('[data-recommend-notice]').text()).toContain(
      '当前品类符合「放心」标准的在售商品较少,已为您展示最接近的选项',
    )
    expect(withNotice.findAll('[data-recommend-item]')).toHaveLength(1)

    const fallback = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      state: 'insufficient',
      data: {
        ...RECOMMEND_DATA,
        candidates: firstCandidate === undefined ? [] : [firstCandidate],
        insufficient: true,
        degraded: 'insufficient',
        notice: null,
      },
    })
    expect(fallback.get('[data-recommend-notice]').text()).toContain('当前没有符合条件的推荐')
    expect(fallback.findAll('[data-recommend-item]')).toHaveLength(1)
  })

  it('错误态:显示「推荐加载失败」与错误文案、重试按钮;账户区与红黑榜区仍正常渲染', async () => {
    const onRetryRecommend = vi.fn()
    const onRetryAccount = vi.fn()
    const onRetryRedBlack = vi.fn()
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {
      onRetryRecommend,
      onRetryAccount,
      onRetryRedBlack,
    }, {
      ...RECOMMEND_READY,
      state: 'error',
      data: null,
      errorKind: 'service',
      errorMessage: '请求失败(HTTP 500)',
    })

    const errorPanel = wrapper.get('[data-recommend-panel="error"]')
    expect(errorPanel.text()).toContain('推荐加载失败')
    expect(errorPanel.text()).toContain('请求失败(HTTP 500)')
    // 错误态不渲染候选与 mode 标
    expect(wrapper.findAll('[data-recommend-item]')).toHaveLength(0)
    expect(wrapper.find('[data-recommend-mode]').exists()).toBe(false)
    // 其余区块不受影响
    expect(wrapper.find('.home-section--account').text()).toContain('138****8000')
    expect(wrapper.find('.home-section--redblack').text()).toContain('张*饭馆')
    // 重试只触发推荐区回调
    await wrapper.get('[data-recommend-retry]').trigger('click')
    expect(onRetryRecommend).toHaveBeenCalledTimes(1)
    expect(onRetryAccount).not.toHaveBeenCalled()
    expect(onRetryRedBlack).not.toHaveBeenCalled()
  })

  it('错误态(超时):展示「请求超时,请稍后重试」,账户区与红黑榜区照常 ready', () => {
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      state: 'error',
      data: null,
      errorKind: 'network',
      errorMessage: '请求超时,请稍后重试',
    })

    expect(wrapper.get('[data-recommend-panel="error"]').text()).toContain(
      '请求超时,请稍后重试',
    )
    expect(wrapper.find('.home-section--account').text()).toContain('138****8000')
    expect(wrapper.find('.home-section--redblack').text()).toContain('张*饭馆')
  })
})

describe('首页「为你推荐」:「完善画像」引导(任务 8.2)', () => {
  it('未登录通用结果:显示「登录并完善画像后…」与「完善画像」按钮,点击走纯导航到「我的」', async () => {
    const { switchTab, navigateTo } = installNavigation()
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      loggedIn: false,
      showProfileGuide: true,
    })

    const guide = wrapper.get('[data-recommend-guide]')
    expect(guide.text()).toContain('登录并完善画像后，推荐会更贴合你的需求')
    const action = guide.get('[data-complete-profile]')
    expect(action.text()).toBe('完善画像')

    await action.trigger('click')
    // 当前没有独立画像页:落到已注册的「我的」tab 页
    expect(switchTab).toHaveBeenCalledWith({ url: PAGE_PATHS.mine })
    expect(navigateTo).not.toHaveBeenCalled()
    expect(isRegisteredRoute(PAGE_PATHS.mine)).toBe(true)
  })

  it('已登录但画像缺失的通用结果:显示「完善画像后…」引导', () => {
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      loggedIn: true,
      showProfileGuide: true,
    })

    expect(wrapper.get('[data-recommend-guide]').text()).toContain(
      '完善画像后，推荐会更贴合你的需求',
    )
  })

  it('个性化结果 / 非缺画像降级:不显示引导', () => {
    const personalized = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      data: { ...RECOMMEND_DATA, mode: 'PERSONALIZED', degraded: null, personalized: true },
      showProfileGuide: false,
    })
    expect(personalized.find('[data-recommend-guide]').exists()).toBe(false)

    const llmDegraded = mountBoard(ACCOUNT_READY, RED_BLACK_READY, {}, {
      ...RECOMMEND_READY,
      data: { ...RECOMMEND_DATA, degraded: 'llm' },
      showProfileGuide: false,
    })
    expect(llmDegraded.find('[data-recommend-guide]').exists()).toBe(false)
  })

  it('页面装配的 onCompleteProfile 回调确实触发', async () => {
    const onCompleteProfile = vi.fn()
    const wrapper = mountBoard(ACCOUNT_READY, RED_BLACK_READY, { onCompleteProfile }, {
      ...RECOMMEND_READY,
      loggedIn: false,
      showProfileGuide: true,
    })

    await wrapper.get('[data-complete-profile]').trigger('click')
    expect(onCompleteProfile).toHaveBeenCalledTimes(1)
  })
})
