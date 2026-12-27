/**
 * 首页快捷入口(P-02;spec「首页内容面」Scenario「快捷入口不依赖接口」)。
 *
 * 三条硬约束:
 * 1. 纯导航:入口清单是常量,取自 `src/router` 的已注册路径,**不读任何接口、不等待任何加载态**,
 *    因此两个数据区全部失败时 4 个快捷入口与「秒杀会场」仍可点击(本模块不 import 请求层,
 *    从依赖上保证这一点);
 * 2. 落点只用已注册路由:未注册路径不跳(不猜路径),tab 页走 `uni.switchTab`,页面栈页走
 *    `uni.navigateTo`——这是微信小程序的平台约束,navigateTo 打不开 tab 页;
 * 3. 不改路由:`pages.json` / `src/router` 只读,入口全部复用既有注册项。
 *
 * 入口清单口径:
 * - 快捷入口 4 项是已定裁决(design D5 / docs/02 §三):找好店 / 红黑榜 / 我的 / 助手,
 *   改动会动已定口径,故不再增删;
 * - 「商品与秒杀」两项(任务 4.4:首页 → P-10 商品详情、P-11 秒杀会场),与 docs/01 §2.2
 *   的入口说明对齐,单独成组,不混进 4 个快捷入口的计数;
 * - **商品详情入口在商品列表(P-18)交付前置灰**(BUG-001;spec「页面互达」Scenario
 *   「商品未就绪时入口不可点」):首页没有可信 `itemId` 来源,编造参数违反 design D8,
 *   因此入口保持可见、标注「暂未开放」、不发任何跳转;`path` 仅记录已注册落点,
 *   待商品列表交付时把 `available` 打开即可,导航行为由 `openQuickEntry` 统一把关。
 */

import { PAGE_PATHS, isRegisteredRoute, isTabRoute } from '../../router'
import { tryRuntime } from '../../runtime/uni'

/** 一个入口:标题 + 已注册路径 + 是否可进入(纯导航,无接口依赖) */
export interface QuickEntry {
  /** 稳定标识,同时作为渲染 key 与单测选择器(`data-entry` / `data-goods-entry`) */
  readonly key: string
  /** 入口文案,取该页在 docs/01 的页面名 */
  readonly title: string
  /** 跳转目标:必须是 `src/router` 已注册的路径(不带查询串) */
  readonly path: string
  /** 是否可进入;false 时入口保持可见但不可点,点击不发起任何跳转 */
  readonly available: boolean
  /** 不可进入时的状态标注(如「暂未开放」);可进入时为 null */
  readonly unavailableNote: string | null
}

const SHOPS_ENTRY: QuickEntry = {
  key: 'shops',
  title: '找好店',
  path: PAGE_PATHS.shops,
  available: true,
  unavailableNote: null,
}

/**
 * 红黑榜入口:既是 4 个快捷入口之一,也供首页红榜空态的「去红黑榜看看」复用
 * (spec「首页空态不借用筛选文案」要求空态给出该入口)。
 */
export const RANKINGS_ENTRY: QuickEntry = {
  key: 'rankings',
  title: '红黑榜',
  path: PAGE_PATHS.rankings,
  available: true,
  unavailableNote: null,
}

const MINE_ENTRY: QuickEntry = {
  key: 'mine',
  title: '我的',
  path: PAGE_PATHS.mine,
  available: true,
  unavailableNote: null,
}

const ASSISTANT_ENTRY: QuickEntry = {
  key: 'assistant',
  title: '助手',
  path: PAGE_PATHS.assistant,
  available: true,
  unavailableNote: null,
}

/**
 * 4 个快捷入口(docs/01 页面名 + 已注册路径)。
 * 顺序:找好店 / 红黑榜 / 我的 对应 PC `QuickEntries` 的三个已交付入口,
 * 助手是本端独有的独立页(docs/01 P-07)。
 */
export const QUICK_ENTRIES: readonly QuickEntry[] = [
  SHOPS_ENTRY,
  RANKINGS_ENTRY,
  MINE_ENTRY,
  ASSISTANT_ENTRY,
]

/**
 * 首页「商品与秒杀」入口(任务 4.4;design D5:首页两块入口分别跳 P-10、P-11)。
 *
 * 入口文案取 docs/01 的页面名(P-10 商品详情 / P-11 秒杀会场),不另拟营销文案:
 * - 商品详情:商品列表(P-18)尚未交付、首页没有可信 `itemId`,入口置为不可进入并标注
 *   「暂未开放」(BUG-001;spec「商品未就绪时入口不可点」),点击不跳转、不弹错;
 * - 秒杀会场:不带 `actId`,`P-11` 缺省取第一场(页面已实现),仍是纯导航。
 */
export const PRODUCT_ENTRIES: readonly QuickEntry[] = [
  {
    key: 'itemDetail',
    title: '商品详情',
    path: PAGE_PATHS.itemDetail,
    available: false,
    unavailableNote: '暂未开放',
  },
  {
    key: 'seckill',
    title: '秒杀会场',
    path: PAGE_PATHS.seckill,
    available: true,
    unavailableNote: null,
  },
]

/** 导航运行时:只取用得到的两个 API,便于单测替换 */
interface NavigationRuntime {
  readonly navigateTo?: (options: { url: string }) => unknown
  readonly switchTab?: (options: { url: string }) => unknown
}

/** 读小程序运行时的导航能力;读不到时静默不跳(单测/jsdom 环境) */
const readNavigationRuntime = (): NavigationRuntime | null =>
  tryRuntime<NavigationRuntime>('pages/home/quick-entries')

/**
 * 打开一个首页入口(4 个快捷入口与「商品与秒杀」两项共用同一实现)。
 *
 * 不依赖任何接口数据:入口渲染时已把路径写死在常量里,本函数只做「可进入判定 + 已注册校验 +
 * 选对导航 API」。不可进入的入口(如商品列表交付前的商品详情)直接返回:不跳转、不弹错,
 * spec「不可进入的入口不可点」;未注册路径同样不跳转,避免把用户送到死链。
 */
export const openQuickEntry = (entry: QuickEntry): void => {
  if (!entry.available) return
  const runtime = readNavigationRuntime()
  if (runtime === null) return
  if (!isRegisteredRoute(entry.path)) return
  if (isTabRoute(entry.path)) {
    runtime.switchTab?.({ url: entry.path })
    return
  }
  runtime.navigateTo?.({ url: entry.path })
}

/** 首页红榜空态的「去红黑榜看看」:与快捷入口走同一条纯导航(红黑榜是 tab 页) */
export const openRankingsBoard = (): void => openQuickEntry(RANKINGS_ENTRY)

/**
 * 「为你推荐」区未登录 / 画像缺失时的「完善画像」引导:
 * 当前小程序没有独立的画像编辑页(未注册 P-xx 画像路由),按已注册路由落到「我的」(tab 页),
 * 由「我的」承接登录与后续画像入口;不编造不存在的路由(候选任务 8.2,路由缺口已回报)。
 */
export const openProfileGuide = (): void => openQuickEntry(MINE_ENTRY)
