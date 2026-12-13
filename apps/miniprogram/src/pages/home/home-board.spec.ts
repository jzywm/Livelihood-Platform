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
import type {
  AccountSummary,
  HomeSectionView,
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
  readonly onOpenRankings?: () => void
}

/** 装配 HomeBoard:入口常量与两区快照都由页面注入,这里只替换回调 */
const mountBoard = (
  account: HomeSectionView<AccountSummary>,
  redBlack: HomeSectionView<readonly RedBlackSummary[]>,
  handlers: MountHandlers = {},
) =>
  mount(HomeBoard, {
    props: {
      account,
      redBlack,
      entries: QUICK_ENTRIES,
      goodsEntries: PRODUCT_ENTRIES,
      onRetryAccount: handlers.onRetryAccount ?? (() => {}),
      onRetryRedBlack: handlers.onRetryRedBlack ?? (() => {}),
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
  const globals = globalThis as unknown as { uni?: Record<string, unknown> }
  if (globals.uni === undefined) globals.uni = {}
  globals.uni.navigateTo = navigateTo
  globals.uni.switchTab = switchTab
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
