/**
 * `pageId` → 页组件的**唯一映射**（design.md D8）。
 *
 * 注册表（`routes/registry.ts`）只登记元数据，回答不了「渲染什么」；本文件补这一层：
 * 路由生成时按 `pageId` 取组件，取不到即回落到统一占位 `pages/PagePlaceholder`（唯一一份，四端不各造）。
 * 组件不塞进 `RouteEntry`：注册表要保持可直接 JSON 化的纯数据，导航、助手白名单与一致性单测不得被渲染层依赖污染。
 *
 * 已实现页面共十八条（`S-21` 受消费端总开关约束，关闭态为十七条；其余一律返回 `null`，由占位承接）：
 * - G-03 首页 → `pages/HomePage.tsx`（懒加载，独立 chunk）
 * - G-08 个人中心·画像管理（四权）→ `pages/ProfilePage.tsx`（懒加载，独立 chunk；
 *   add-profile-management-page 任务 1.1，页面只做版式与五分区组合）
 * - G-01 登录 / 注册 → `pages/LoginPage.tsx` 的 `LoginPage`（懒加载，独立 chunk；
 *   原占位已由该页替换，见 placeholders.tsx 顶部注释）
 * - S-01 商户搜索/列表 → `pages/ShopsPage.tsx` 的 `ShopsPage`（懒加载，独立 chunk）
 * - S-02 一店一档档案公开页 → `pages/ShopDetailPage.tsx` 的 `ShopDetailPage`（懒加载，独立 chunk）
 * - S-04 红黑榜公示 → `pages/RankingsPage.tsx` 的 `RankingsPage`（懒加载，独立 chunk）
 * - S-21 我的订单 → `pages/placeholders.tsx` 的 `CheckoutPage`（静态引用：该组件在
 *   placeholders 内已被路由壳静态引用，另拆 chunk 无收益；**仅当消费端总开关为 `true` 时挂入映射**，
 *   关闭态取不到组件，`/orders` 与未登记路径同一语义落「页面不存在」；但 `S-21` 在注册表为
 *   `out-of-scope`、路由树只挂 `routableRoutes()`，故开关打开同样不渲染 `/orders`，详见下方注释）
 * - R-01 监管工作台 → `pages/SuperviseWorkbenchPage.tsx`（懒加载，独立 chunk；
 *   add-supervise-workbench-page 任务 3.1。注册表条目早已是 `in-scope` + `assistantWhitelist: true`，
 *   design.md D5 明确不改注册表，故本文件只补「pageId → 组件」这一层映射）
 *
 * 监管端四页（add-supervise-pages 任务 5.2）：pageId 逐字取注册表
 * （R-02 `/supervise/archives`、R-11 `/supervise/funds`、R-04 `/supervise/credit`、
 * R-22 `/supervise/rankings`），写法同上、四页各自独立 chunk；导航项由注册表 `nav` 字段提供，
 * 本文件不另建菜单清单，也不改页面文件本身（父 agent 裁决 2）。
 *
 * 经营端六页（add-manage-backoffice-pages 任务 7.1，父 agent 裁决）：
 * 六条 pageId 一律指向 `routes/ManagePageEntries.tsx` 的薄装配组件（该文件负责读
 * `?merchantId=` 并按页面纯 props 接口注入），**不直接**指向页面文件：
 * - M-01 `/workspace` → `ManageDashboardEntry` → `pages/ManageDashboardPage.tsx`
 * - M-03 `/manage/shop` → `ManageProfileEntry` → `pages/ManageProfilePage.tsx`
 * - M-04 `/manage/certificates` → `ManageLicenseEntry` → `pages/ManageLicensePage.tsx`
 * - M-22 `/manage/products` → `ManageProductsEntry` → `pages/ManageProductsPage.tsx`
 * - M-25 `/manage/orders` → `ManageOrdersEntry` → `pages/ManageOrdersPage.tsx`
 * - M-41 `/manage/seckill` → `ManageSeckillEntry` → `pages/ManageSeckillPage.tsx`
 * 装配层内部对页面再走一层 `lazy()`，故六页仍各自独立 chunk；本文件只复用既有 lazy 写法。
 *
 * S-01 / S-02 / S-04 的接入只改动本文件（design.md D1）：路由树仍由注册表生成，
 * `routes/router.tsx` 与 `routes/registry.ts` 均不改动，也不另写路径字面量。
 *
 * 消费端非 PC 承载入口总开关（trim-pc-to-delivered-scope 任务 1.6、design.md D2/D7）：
 * `PC_CONSUMER_OFFSCOPE_ENTRIES` 为 `false` 时映射表不产出 `S-21` 键（`/orders` 注册表缺省为
 * out-of-scope，本就不进路由树，直达统一落「页面不存在」）；把它改回 `true` 即恢复
 * `'S-21': CheckoutPage`。两态都保留 `CheckoutPage` 的引用，开关只是条件展开、不注释代码。
 */
import { lazy } from 'react'
import type { ComponentType } from 'react'
import { PC_CONSUMER_OFFSCOPE_ENTRIES } from '../features/home/offScopeEntries'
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
  // G-08 画像管理（消费者四权页）：独立 import() 保证独立 chunk（design.md Risks「路由懒加载」），
  // 路径取注册表 `G-08 /me/profile`，本文件不复制路径字面量
  'G-08': lazy(() =>
    import('../pages/ProfilePage').then((module) => ({ default: module.ProfilePage })),
  ),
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
  // S-21 我的订单（`/orders`）：注册表条目未写 `delivery`，按缺省落 out-of-scope，
  // 本就不进路由树；这里挂消费端总开关（tasks 1.6、design.md D2/D7），关闭态条件展开为空对象，
  // 不产出该键 → 取不到组件、直达落「页面不存在」；开关恢复即回到 `'S-21': CheckoutPage`。
  // 但开关并不恢复 `/orders` 的渲染：`S-21` 在注册表里是 `out-of-scope`，路由树只挂
  // `routableRoutes()`，故开 / 关两态下 `/orders` 都不会被渲染；打开开关只是让
  // `MAPPED_PAGE_IDS` 多一个键，令映射与注册表归属保持同向。真要恢复 `/orders`，须把 `S-21`
  // 的 `delivery` 改成 PC 承载（由 `isRoutableEntry` 放行），而不是翻这个开关。
  ...(PC_CONSUMER_OFFSCOPE_ENTRIES ? { 'S-21': CheckoutPage } : {}),
  // 经营端六页（add-manage-backoffice-pages 任务 7.1）：pageId 逐字取注册表
  // （M-01 `/workspace`、M-03 `/manage/shop`、M-04 `/manage/certificates`、
  // M-22 `/manage/products`、M-25 `/manage/orders`、M-41 `/manage/seckill`）。
  // 映射值指向薄装配组件而非页面本身：路由生成侧不向页面传 props，`?merchantId=`
  // 的读取与合法校验统一放在 `ManagePageEntries.tsx`（页面保持纯 props 接口）。
  'M-01': lazy(() =>
    import('./ManagePageEntries').then((module) => ({ default: module.ManageDashboardEntry })),
  ),
  'M-02': lazy(() =>
    import('./ManagePageEntries').then((module) => ({ default: module.ManageOnboardEntry })),
  ),
  'M-03': lazy(() =>
    import('./ManagePageEntries').then((module) => ({ default: module.ManageProfileEntry })),
  ),
  'M-04': lazy(() =>
    import('./ManagePageEntries').then((module) => ({ default: module.ManageLicenseEntry })),
  ),
  'M-22': lazy(() =>
    import('./ManagePageEntries').then((module) => ({ default: module.ManageProductsEntry })),
  ),
  'M-25': lazy(() =>
    import('./ManagePageEntries').then((module) => ({ default: module.ManageOrdersEntry })),
  ),
  'M-41': lazy(() =>
    import('./ManagePageEntries').then((module) => ({ default: module.ManageSeckillEntry })),
  ),
  // 监管端五页映射：R-01 是监管前缀 `/supervise` 的 index（add-supervise-workbench-page 任务 3.1，
  // design.md D5：注册表条目已登记、字段无需变更，只补这一行映射；不另建第二套注册机制）。
  'R-01': lazy(() =>
    import('../pages/SuperviseWorkbenchPage').then((module) => ({
      default: module.SuperviseWorkbenchPage,
    })),
  ),
  // 监管端四页（add-supervise-pages 任务 5.2）：pageId 逐字取注册表
  // （R-02 `/supervise/archives`、R-11 `/supervise/funds`、R-04 `/supervise/credit`、
  // R-22 `/supervise/rankings`）。四页均由 `supervise` 作用域的既有守卫放行 REGULATOR，
  // 本文件不新增角色判断、也不做 OPERATOR 代偿（design.md D1、父 agent 裁决 4）。
  'R-02': lazy(() =>
    import('../pages/SuperviseArchivesPage').then((module) => ({
      default: module.SuperviseArchivesPage,
    })),
  ),
  'R-03': lazy(() =>
    import('../pages/SuperviseCertReviewPage').then((module) => ({
      default: module.SuperviseCertReviewPage,
    })),
  ),
  'R-23': lazy(() =>
    import('../pages/SuperviseItemReviewPage').then((module) => ({
      default: module.SuperviseItemReviewPage,
    })),
  ),
  'R-11': lazy(() =>
    import('../pages/SuperviseFundsPage').then((module) => ({
      default: module.SuperviseFundsPage,
    })),
  ),
  'R-04': lazy(() =>
    import('../pages/SuperviseCreditPage').then((module) => ({
      default: module.SuperviseCreditPage,
    })),
  ),
  'R-22': lazy(() =>
    import('../pages/SuperviseRankingsPage').then((module) => ({
      default: module.SuperviseRankingsPage,
    })),
  ),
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
