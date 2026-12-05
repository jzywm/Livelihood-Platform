/**
 * 首页快捷入口(P-02;spec「首页内容面」Scenario「快捷入口不依赖接口」)。
 *
 * 三条硬约束:
 * 1. 纯导航:入口清单是常量,取自 `src/router` 的已注册路径,**不读任何接口、不等待任何加载态**,
 *    因此两个数据区全部失败时 6 个入口仍可点击(本模块不 import 请求层,从依赖上保证这一点);
 * 2. 落点只用已注册路由:未注册路径不跳(不猜路径),tab 页走 `uni.switchTab`,页面栈页走
 *    `uni.navigateTo`——这是微信小程序的平台约束,navigateTo 打不开 tab 页;
 * 3. 不改路由:`pages.json` / `src/router` 只读,6 个入口全部复用既有注册项。
 *
 * 入口清单口径:
 * - 快捷入口 4 项是已定裁决(design D5 / docs/02 §三):找好店 / 红黑榜 / 我的 / 助手,
 *   改动会动已定口径,故不再增删;
 * - 另有两项纯导航入口(任务 4.4:首页 → P-10 商品详情、P-11 秒杀会场),与 docs/01 §2.2
 *   的入口说明对齐(商品详情从首页入口 / 列表进入,秒杀会场从首页入口进入),单独成组,
 *   不混进 4 个快捷入口的计数;
 * - 两组入口都只依赖已注册路由,不读接口、不等待加载态,因此两个数据区全失败时仍可点。
 */

import { PAGE_PATHS, isRegisteredRoute, isTabRoute } from '../../router'

/** 一个快捷入口:标题 + 已注册路径(纯导航,无接口依赖) */
export interface QuickEntry {
  /** 稳定标识,同时作为渲染 key 与单测选择器(`data-entry`) */
  readonly key: string
  /** 入口文案,取该页在 docs/01 的页面名 */
  readonly title: string
  /** 跳转目标:必须是 `src/router` 已注册的路径(不带查询串) */
  readonly path: string
}

/**
 * 4 个快捷入口(docs/01 页面名 + 已注册路径)。
 * 顺序:找好店 / 红黑榜 / 我的 对应 PC `QuickEntries` 的三个已交付入口,
 * 助手是本端独有的独立页(docs/01 P-07)。
 */
export const QUICK_ENTRIES: readonly QuickEntry[] = [
  { key: 'shops', title: '找好店', path: PAGE_PATHS.shops },
  { key: 'rankings', title: '红黑榜', path: PAGE_PATHS.rankings },
  { key: 'mine', title: '我的', path: PAGE_PATHS.mine },
  { key: 'assistant', title: '助手', path: PAGE_PATHS.assistant },
]

/**
 * 首页「商品与秒杀」入口(任务 4.4;design D5:首页两块入口分别跳 P-10、P-11)。
 *
 * 入口文案取 docs/01 的页面名(P-10 商品详情 / P-11 秒杀会场),不另拟营销文案;
 * 两项都是页面栈页,且都不带 query:
 * - P-10 缺 `itemId` 时走「缺少商品参数」态(页面已实现,不白屏、不猜商品);
 * - P-11 缺 `actId` 时加载活动列表并默认选第一场(页面已实现)。
 * 首页没有可信的商品 / 活动编号来源,编造参数会违反 design D8「不用前端猜值填补」,
 * 因此这两项只做纯导航,不依赖任何接口数据。
 */
export const PRODUCT_ENTRIES: readonly QuickEntry[] = [
  { key: 'itemDetail', title: '商品详情', path: PAGE_PATHS.itemDetail },
  { key: 'seckill', title: '秒杀会场', path: PAGE_PATHS.seckill },
]

/** 导航运行时:只取用得到的两个 API,便于单测替换 */
interface NavigationRuntime {
  readonly navigateTo?: (options: { url: string }) => unknown
  readonly switchTab?: (options: { url: string }) => unknown
}

/** 读小程序运行时的导航能力;读不到时静默不跳(单测/jsdom 环境) */
const readNavigationRuntime = (): NavigationRuntime | null =>
  (globalThis as unknown as { uni?: NavigationRuntime }).uni ?? null

/**
 * 打开一个首页入口(4 个快捷入口与「商品与秒杀」两项共用同一实现)。
 *
 * 不依赖任何接口数据:入口渲染时已把路径写死在常量里,本函数只做「已注册校验 + 选对导航 API」。
 * 未注册路径不跳转(spec「未映射不猜路径」的同口径),避免把用户送到死链。
 */
export const openQuickEntry = (entry: QuickEntry): void => {
  const runtime = readNavigationRuntime()
  if (runtime === null) return
  if (!isRegisteredRoute(entry.path)) return
  if (isTabRoute(entry.path)) {
    runtime.switchTab?.({ url: entry.path })
    return
  }
  runtime.navigateTo?.({ url: entry.path })
}
