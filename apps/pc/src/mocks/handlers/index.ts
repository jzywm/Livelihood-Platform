/**
 * handler 汇总(任务 5.1「handler 按服务组织」)。
 *
 * 顺序即匹配优先级:先注册具体服务 handler,最后才是兜底 —— MSW 取第一个命中的 handler,
 * 所以兜底的 `/<服务>/*` 只能放在末尾,否则会吃掉前面所有具体端点。
 *
 * 经营端六组 handler 的注册口径(openspec 变更 add-manage-backoffice-pages 任务 7.1;
 * 父 agent 裁决「按端点覆盖,不按服务前置」):
 * - 只有当某个 `(method, path)` 已被既有域 handler 声明、且经营页需要**不同行为**时,
 *   该 manage handler 才必须排在既有域 handler **之前**:
 *   - `manage-orders` 的 `GET /trade/orders`(按 `status` 收窄后再分页,`total` 是收窄后总数)
 *     先于 `handlers/trade.ts`(不按状态收窄)与 `manage-dashboard`(只认两个状态,缺省会清空列表);
 *   - `manage-products` 的 `GET /prod/items/mine`、`GET /prod/items/:itemId`
 *     先于 `handlers/prod.ts`(`GET /prod/items/:itemId/skus` 是 G2 补齐的规格列表端点,
 *     `prod.ts` 没有同路径,只需排在 `fallbackHandlers` 之前即可,随本组一起前置);
 *   - `manage-seckill` 先于 `handlers/prod.ts`(目前无重叠,按父 agent 裁决保持前置);
 * - 既有域 handler 未覆盖的方法 / 路径(`manage-profile` 的两个 PUT、`manage-license`
 *   的 aicore 两个端点)只需排在 `fallbackHandlers` 之前,避免抢走别的页面的通用数据;
 * - `manage-dashboard` 的三个端点都已被**更完整**的 handler 覆盖(§见下),故整组排在
 *   通用 handler 之后、fallback 之前:它的 `GET /cred/merchants/:merchantId` 只认
 *   `mer_202601001`,若前置会让 S-02 一店一档对其余 13 个商户直接 3006,并吞掉
 *   `/cred/merchants/audit`(R-02 全量档案核验)——这是「按端点覆盖」原则下的必然结论,
 *   不为了「统一前置」牺牲既有页面。该组仍完整注册,新 handler 增删时由
 *   `handlers.test.ts` 的覆盖清单提醒重新判断位置。
 *
 * `/prod/items/recommended` 的特例:`manage-products` 的 `GET /prod/items/:itemId` 会把
 * `recommended` 当成商品号,因此把 `prod.ts` 里的今日推荐 handler 单独提到
 * `manage-products` 之前注册;`prod.ts` 其余 handler 仍在原位。
 */
import { accHandlers } from './acc'
// 助手浮窗的 8 个 assist operation(变更 add-assistant-dock 任务 6.1;端点前缀 /assist/** 无重叠)
import { assistHandlers } from './assist'
import { civicHandlers } from './civic'
import { credHandlers } from './cred'
import { dashHandlers } from './dash'
import { deliveryHandlers } from './delivery'
import { empHandlers } from './emp'
import { fallbackHandlers } from './fallback'
// 经营端六页(变更 add-manage-backoffice-pages)的开发态 handler
import { manageDashboardHandlers } from './manage-dashboard'
import { manageLicenseHandlers } from './manage-license'
import { manageOrdersHandlers } from './manage-orders'
import { manageProductsHandlers } from './manage-products'
import { manageProfileHandlers } from './manage-profile'
import { manageSeckillHandlers } from './manage-seckill'
import { prodHandlers } from './prod'
import { apiPattern } from '../env'
// profile 承接画像管理页(G-08)的 11 个前端 operation(变更 add-profile-management-page 任务 5.1)
import { profileHandlers } from './profile'
import { settleHandlers } from './settle'
import { ticketHandlers } from './ticket'
import { traceHandlers } from './trace'
import { tradeHandlers } from './trade'

/**
 * 今日推荐(首页 G-03 的数据源)必须先于 `manage-products` 的 `:itemId` 注册,
 * 否则 `/prod/items/recommended` 会被当成商品号命中商品详情 → 3006。
 * 按路径拆分 `prodHandlers` 只影响这一条的注册位置,其余 handler 顺序不变。
 */
const RECOMMENDED_ITEMS_PATH = apiPattern('/prod/items/recommended')
const prodRecommendedHandlers = prodHandlers.filter(
  (handler) => handler.info.path === RECOMMENDED_ITEMS_PATH,
)
const prodOtherHandlers = prodHandlers.filter(
  (handler) => handler.info.path !== RECOMMENDED_ITEMS_PATH,
)

export const handlers = [
  // acc 在联调通道里承接五个端点:登录三接口(ACC-01/02/06)、ACC-17 资金流水审计,以及 `GET /acc/me`(由 unblock-pc-crawl-and-fix-category-filter 补入);其余 /acc/* 仍直连网关(design.md D4)
  ...accHandlers,
  ...settleHandlers,
  // 订单页的列表端点:按状态收窄 + 六种状态齐全,须早于 trade.ts 与 manage-dashboard
  ...manageOrdersHandlers,
  // 首页推荐须早于 manage-products 的 /prod/items/:itemId(见上方常量注释)
  ...prodRecommendedHandlers,
  // 商品页的「我的商品 / 详情 / 规格库存 / 下架」:前两条须早于 prod.ts 的同名 GET
  ...manageProductsHandlers,
  // 秒杀页的 PRD-6/7 端点(prod.ts 未覆盖),按裁决仍放在通用商品 handler 之前
  ...manageSeckillHandlers,
  ...credHandlers,
  ...empHandlers,
  ...ticketHandlers,
  ...traceHandlers,
  ...prodOtherHandlers,
  ...tradeHandlers,
  ...dashHandlers,
  ...deliveryHandlers,
  // civic 只承接 GET /civic/posts(有后端实现但网关未开放路由的例外,见 handlers/civic.ts
  // 与联调口径 P-22);必须排在 fallbackHandlers 之前,其余 /civic/* 仍直连网关
  ...civicHandlers,
  // 画像管理页的 11 个 operation(9 个 P1 + 2 个习惯);必须排在 fallbackHandlers 之前
  ...profileHandlers,
  // 档案 / 证照页的写请求:既有域 handler 未覆盖(PUT 原先落 5000),排在通用 handler 之后
  ...manageProfileHandlers,
  ...manageLicenseHandlers,
  // 工作台样本:端点均已被上面更完整的 handler 覆盖,整组放在最后(见文件头说明)
  ...manageDashboardHandlers,
  // 助手浮窗的 8 个 operation(变更 add-assistant-dock 任务 6.1):/assist/** 与既有 handler
  // 无 (method, path) 重叠,只需排在 fallbackHandlers 之前(assist 也不在 fallback 的 9 个前缀里)
  ...assistHandlers,
  ...fallbackHandlers,
]