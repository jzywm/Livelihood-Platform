/**
 * 消费端「非 PC 承载入口」总开关 —— openspec/changes/trim-pc-to-delivered-scope tasks 1.1。
 *
 * 语义：`false` = 消费端非 PC 入口全部下线；改 `true` 即整组恢复。
 * 消费点一律写成「常量 + 条件渲染」，不写注释掉的代码（design D2）。
 *
 * 谁共用它（同一开关，单点改值恢复下列消费点）：
 * - 首页快捷入口 `QuickEntries`：「查真伪」「我要投诉」「热线」三项（tasks 1.2）；
 * - 首页数据区 `TodayReminder` 整块、`TrustedSuppliersCard` 整卡、`RecommendedShopsCard` 整卡
 *   （tasks 1.3）；
 * - 首页推荐流 `RecommendedProducts` 卡片外层的 `<Link>`（tasks 1.4）；
 * - 兜底页 `placeholders.tsx` 的「该能力由小程序端承载」分支（tasks 1.5）；
 * - 路由映射 `routes/pages.ts` 的 `'S-21': CheckoutPage`（`/orders`，tasks 1.6）；
 * - 店铺动态 `ShopPosts`（`/shops/:id` 动态区，tasks 1.8）；
 * - 一店一档「我要投诉」入口（`/shops/:id` 档案成功态，fix-shop-detail-complaint-entry）：
 *   目标 S-09 `/complaints/new` 未进路由树，关闭态整条动作行不渲染，避免可见 CTA 直达 404。
 *
 * 侧栏不随本开关恢复（裁决 R-11）：消费端侧栏由 `isRoutableEntry`（主线 ∪ 底座）无条件过滤
 * （design D4），「侧栏只列 PC 交付面内页面」是路由不变量，故改 `true` 也不会让 6 条
 * `out-of-scope` 死链回到菜单；要恢复某条入口须改它的 `delivery`，与本开关无关。
 *
 * 为什么不用注释掉的代码（design D2 的理由）：注释掉的代码不进类型检查，会留下未使用 import
 * 与变量触发 ESLint，且每处注释还得连带注释测试，回滚时极易漏；开关常量让代码仍在编译与
 * 类型检查范围内，单点改值即可恢复。
 *
 * 边界：本开关只切断「消费面」（路由树 / 首页 / 兜底页），注册表 92 条「非 PC 承载」
 * 条目作为数据保留不删（design D3）；数据面不因本开关变化。
 *
 * 本文件只持一个常量：无 import、无副作用、无运行时代码，任何层引用都不会引入循环依赖，
 * 也不会在 import 时触发行为。
 */

/** 消费端非 PC 承载入口的总开关：false = 全部下线，改 true 即整组恢复 */
export const PC_CONSUMER_OFFSCOPE_ENTRIES: boolean = false
