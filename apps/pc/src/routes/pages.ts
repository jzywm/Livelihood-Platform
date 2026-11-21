/**
 * `pageId` → 页组件的**唯一映射**（design.md D8）。
 *
 * 注册表（`routes/registry.ts`）只登记元数据，回答不了「渲染什么」；本文件补这一层：
 * 路由生成时按 `pageId` 取组件，取不到即回落到统一占位 `pages/PagePlaceholder`（唯一一份，四端不各造）。
 * 组件不塞进 `RouteEntry`：注册表要保持可直接 JSON 化的纯数据，导航、助手白名单与一致性单测不得被渲染层依赖污染。
 *
 * 已实现页面共六条（其余一律返回 `null`，由占位承接）：
 * - G-03 首页 → `pages/HomePage.tsx`（懒加载，独立 chunk）
 * - G-01 登录 / 注册 → `pages/LoginPage.tsx` 的 `LoginPage`（懒加载，独立 chunk；
 *   原占位已由该页替换，见 placeholders.tsx 顶部注释）
 * - S-01 商户搜索/列表 → `pages/ShopsPage.tsx` 的 `ShopsPage`（懒加载，独立 chunk）
 * - S-02 一店一档档案公开页 → `pages/ShopDetailPage.tsx` 的 `ShopDetailPage`（懒加载，独立 chunk）
 * - S-04 红黑榜公示 → `pages/RankingsPage.tsx` 的 `RankingsPage`（懒加载，独立 chunk）
 * - S-21 我的订单 → `pages/placeholders.tsx` 的 `CheckoutPage`（静态引用：该组件在
 *   placeholders 内已被路由壳静态引用，另拆 chunk 无收益；保留 `/orders` 既有结算占位行为）
 *
 * S-01 / S-02 / S-04 的接入只改动本文件（design.md D1）：路由树仍由注册表生成，
 * `routes/router.tsx` 与 `routes/registry.ts` 均不改动，也不另写路径字面量。
 */
import { lazy } from 'react'
import type { ComponentType } from 'react'
import { CheckoutPage } from '../pages/placeholders'

/** 页面组件类型：路由 element 只需要一个无参可渲染组件 */
export type PageComponent = ComponentType

/** 「pageId → 组件」映射（本文件是唯一一份；不得在 router.tsx 另建第二份） */
const PAGE_COMPONENTS: Readonly<Record<string, PageComponent>> = {
  // 具名导出经懒加载映射为 default，沿 router.tsx 的既有写法（design.md D8：pageId → 懒加载组件）
  'G-01': lazy(() =>
    import('../pages/LoginPage').then((module) => ({ default: module.LoginPage })),
  ),
  'G-03': lazy(() => import('../pages/HomePage').then((module) => ({ default: module.HomePage }))),
  // 共享能力域三页：pageId 逐字取注册表（S-01 `/shops`、S-02 `/shops/:id`、S-04 `/rankings`），
  // 写法与 G-01/G-03 一致（具名导出经懒加载映射为 default），三页各自独立 chunk（design.md D1/D4）
  'S-01': lazy(() =>
    import('../pages/ShopsPage').then((module) => ({ default: module.ShopsPage })),
  ),
  'S-02': lazy(() =>
    import('../pages/ShopDetailPage').then((module) => ({ default: module.ShopDetailPage })),
  ),
  'S-04': lazy(() =>
    import('../pages/RankingsPage').then((module) => ({ default: module.RankingsPage })),
  ),
  'S-21': CheckoutPage,
}

/**
 * 已登记组件的页面编号（供单测断言「映射里的 pageId 都在注册表内」）。
 * 这是映射自身的键视图，不是第二份实现，也不参与渲染。
 */
export const MAPPED_PAGE_IDS: readonly string[] = Object.keys(PAGE_COMPONENTS)

/**
 * 按页面编号取组件；未登记返回 `null`（调用方回落到 `PagePlaceholder`）。
 * 用 `hasOwnProperty` 而非 `in`：避免 `'constructor'`/`'toString'`/`'__proto__'` 一类原型链键被误判为已登记。
 */
export function getPageComponent(pageId: string): PageComponent | null {
  if (!Object.prototype.hasOwnProperty.call(PAGE_COMPONENTS, pageId)) {
    return null
  }
  return PAGE_COMPONENTS[pageId]
}