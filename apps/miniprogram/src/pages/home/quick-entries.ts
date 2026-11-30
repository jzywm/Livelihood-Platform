/**
 * 首页快捷入口(P-02;spec「首页内容面」Scenario「快捷入口不依赖接口」)。
 *
 * 三条硬约束:
 * 1. 纯导航:入口清单是常量,取自 `src/router` 的已注册路径,**不读任何接口、不等待任何加载态**,
 *    因此两个数据区全部失败时 4 个入口仍可点击(本模块不 import 请求层,从依赖上保证这一点);
 * 2. 落点只用已注册路由:未注册路径不跳(不猜路径),tab 页走 `uni.switchTab`,页面栈页走
 *    `uni.navigateTo`——这是微信小程序的平台约束,navigateTo 打不开 tab 页;
 * 3. 不改路由:`pages.json` / `src/router` 只读,4 个入口全部复用既有注册项。
 *
 * 入口清单口径:spec 只定「4 个快捷入口」,未逐项点名。取 PC 首页三个真实可达入口在小程序端的
 * 对应页(找好店 / 红黑榜 / 我的,见 openspec/specs/consumer-home 与 docs/01 §二)+ 本端独有的
 * 助手页(P-07)。四项都是已注册路由且不需要 query 参数;若后续要换成「我的订单」等其它落点,
 * 只改本文件的 `QUICK_ENTRIES` 一处。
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

/** 导航运行时:只取用得到的两个 API,便于单测替换 */
interface NavigationRuntime {
  readonly navigateTo?: (options: { url: string }) => unknown
  readonly switchTab?: (options: { url: string }) => unknown
}

/** 读小程序运行时的导航能力;读不到时静默不跳(单测/jsdom 环境) */
const readNavigationRuntime = (): NavigationRuntime | null =>
  (globalThis as unknown as { uni?: NavigationRuntime }).uni ?? null

/**
 * 打开一个快捷入口。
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
