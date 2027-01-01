/**
 * 路由路径口径(唯一一处):四个角色前缀、经营工作台入口、登录页、结算路径。
 *
 * 注意(openspec refactor-multi-end-routing-followups tasks 2.3):`/login` 短别名与
 * `/supervise/data-demo` 样例路由属**基础设施路由**,权威登记在 `routes/registry.ts` 的
 * `INFRA_ROUTES`,路由生成侧从那里取路径;本文件不再持有它们的拼装常量。
 * 出处:
 * - apps/docs/页面清单与信息架构.md:78(五个工作台入口页)、:84-91(四个角色前缀与 /auth/*)
 * - apps/docs/页面清单与信息架构.md:95(入口页与能力页并存:/workspace 不是 /manage 的别名)
 * - docs/design/diagrams/pageflow-key-paths.json:48(login = /auth/login)、:52(checkout = 结算 · /orders)
 * - openspec/changes/prepare-frontend-dev-env design.md D3(四前缀各为独立布局 + 守卫 + 懒加载)
 * - openspec/changes/refactor-multi-end-routing design.md D1、D5(落地语义由 ROLE_HOME_ROUTE 表达)
 * - openspec/changes/trim-pc-to-delivered-scope design.md D8(运营 / 骑手落地改指 `/`)、
 *   父 agent 裁决 R-6(能力域归属按角色显式登记,不随落地路由变化)
 */
import { ROLE_VALUES, ROUTE_SCOPE, Role } from '@minsheng/shared'
import type { RouteScope } from '@minsheng/shared'

/** 结算(下单)落地路径:pageflow-key-paths.json:52 的 checkout 节点为「结算 · /orders」 */
export const CHECKOUT_PATH = '/orders'

/** 登录页路径:/auth/login(信息架构 §1.3 与 pageflow 的 login 节点一致) */
export const LOGIN_PATH = '/auth/login'

/**
 * 经营工作台入口页(M-01)。
 *
 * 「入口页」与「前缀」是两个概念(IA:78、IA:235):`/workspace` 是场景工作台的**入口页**,
 * 不带 `/*` 子路由;`/manage/*` 是经营**能力**页前缀(M-02~M-40),二者并存且互不重定向 ——
 * apps/docs/页面清单与信息架构.md:95「入口页与能力页并存」、:236(§3.3 标题原文
 * 「`/workspace` + `/manage/*`」;M-01 行见 :240)。故 `/workspace` 不进 `ROUTE_SCOPE`
 * (那是四个能力域前缀),而作为根级独立路由由 `routes/router.tsx` 生成
 * (refactor-multi-end-routing 任务 3.1、design.md D1)。
 */
export const WORKSPACE_PATH = '/workspace'

/**
 * 经营端六页的路径常量(openspec 变更 add-manage-backoffice-pages · 任务 1.2,父 agent 裁决追加)。
 *
 * 取值逐条来自注册表(唯一事实源,`routes/registry.ts` 的 `path` 字段):
 * - M-01 经营工作台 → `/workspace`(registry.ts:230),与上方入口页是同一条路由,
 *   故直接复用 `WORKSPACE_PATH`,不在本文件出现第二个 `/workspace` 字面量;
 * - M-22 商品上架管理 → `/manage/products`(registry.ts:251);
 * - M-25 订单管理(发货/收款/退货)→ `/manage/orders`(registry.ts:254);
 * - M-41 秒杀活动配置 → `/manage/seckill`(registry.ts:272);
 * - M-03 我的店铺/档案维护 → `/manage/shop`(registry.ts:232);
 * - M-04 证照上传 / OCR 预审 → `/manage/certificates`(registry.ts:233)。
 *
 * 为什么加在这里:工作台指标要下钻到订单页并带状态筛选(spec「指标可下钻」),页面之间
 * 也会互相跳转;字面量散落在 `features/manage/**` 会各写一份、改一处漏一处,故路径常量
 * 仍只在本文件维护。本组只加常量:不改 `routes/pages.ts` 的 pageId → 组件映射
 * (任务 7.1 的写域),也不改任何既有常量的值。
 */
export const MANAGE_DASHBOARD_PATH = WORKSPACE_PATH
export const MANAGE_PRODUCTS_PATH = '/manage/products'
export const MANAGE_ORDERS_PATH = '/manage/orders'
export const MANAGE_SECKILL_PATH = '/manage/seckill'
export const MANAGE_PROFILE_PATH = '/manage/shop'
export const MANAGE_LICENSE_PATH = '/manage/certificates'
/** M-02 商户入驻(条款:经营分组与商品管理同级可见) */
export const MANAGE_ONBOARD_PATH = '/manage/onboard'

/**
 * 监管端五条路径常量(openspec 变更 add-supervise-workbench-page · 任务 1.2,父 agent 裁决追加)。
 *
 * 取值逐条来自注册表(唯一事实源,`routes/registry.ts` 的 `path` 字段):
 * - R-01 监管工作台 → `/supervise`(registry.ts:302;值复用 `ROUTE_SCOPE.SUPERVISE`,
 *   与 `MANAGE_DASHBOARD_PATH = WORKSPACE_PATH` 是同一条复用先例,不保留第二个字面量);
 * - R-02 全量档案核验 → `/supervise/archives`(registry.ts:303);
 * - R-04 信用总览 → `/supervise/credit`(registry.ts:305);
 * - R-11 资金流水审计 → `/supervise/funds`(registry.ts:311);
 * - R-22 红黑榜管理 → `/supervise/rankings`(registry.ts:324)。
 *
 * 为什么加在这里:监管工作台的入口卡要下钻到四个监管页并带筛选参数(spec「下钻保留筛选条件」,
 * design.md D4「下钻链接由常量派生」);字面量若散落在 `features/supervise/**`,改注册表或改本
 * 文件时会各改一处、漏一处。故与上方 MANAGE_* 同理,路径常量仍只在本文件维护。
 * 本组只追加常量:不改 `routes/registry.ts`(design.md D5 明确不改注册表),也不改任何既有
 * 常量的值与 `scopeOfRole` / `rolesForScope` 逻辑。
 */
export const SUPERVISE_WORKBENCH_PATH = ROUTE_SCOPE.SUPERVISE
export const SUPERVISE_ARCHIVES_PATH = '/supervise/archives'
export const SUPERVISE_CREDIT_PATH = '/supervise/credit'
export const SUPERVISE_FUNDS_PATH = '/supervise/funds'
export const SUPERVISE_RANKINGS_PATH = '/supervise/rankings'
/** R-03 证照核验(人工 + OCR) */
export const SUPERVISE_CERT_REVIEW_PATH = '/supervise/archives/review'
/** R-23 商品上架审核 */
export const SUPERVISE_ITEM_REVIEW_PATH = '/supervise/items/review'

/** 消费端根命名空间的路径(消费工作台入口) */
export const CONSUMER_HOME_PATH = '/'

/** 四个角色前缀的中文标识(布局标识文案与侧边导航共用) */
export const SCOPE_LABEL: Record<RouteScope, string> = {
  [ROUTE_SCOPE.MANAGE]: '经营工作台',
  [ROUTE_SCOPE.SUPERVISE]: '监管工作台',
  [ROUTE_SCOPE.OPS]: '运营工作台',
  [ROUTE_SCOPE.RIDER]: '骑手工作台',
}

/**
 * 角色 → 所属能力域前缀(设计裁决 R-6:显式登记,不再从 ROLE_HOME_ROUTE 反推)。
 *
 * 落地路由与能力域归属是两件事:D8 只改「登录落地页」,能力域归属按角色显式登记——
 * 运营 / 骑手在本期 PC 端零页面、登录落地改为 `/`(design.md D8),但注册表条目仍作为
 * 数据保留(design.md D3),故两条角色的能力域仍是 OPS / RIDER,不因落地改指而变成
 * 「任何角色都进不去的空域」。落地语义只由 shared 的 `ROLE_HOME_ROUTE` 表达。
 *
 * - CONSUMER:`/` 是消费根命名空间,不属于任何角色专属前缀,返回 null;
 * - MERCHANT / SUPPLIER:经营端有两个落点——入口页 `/workspace` 与能力页 `/manage/*`,
 *   二者的能力域都是 MANAGE;
 * - REGULATOR / OPERATOR / WORKER:分别归 SUPERVISE / OPS / RIDER。
 *
 * Role 是闭合枚举,`Record<Role, …>` 在编译期强制六个取值全覆盖;运行时若收到表外值,
 * 查表得 undefined,按「无名空间」返回 null,不猜测前缀。
 */
const ROLE_SCOPE: Readonly<Record<Role, RouteScope | null>> = {
  [Role.CONSUMER]: null,
  [Role.MERCHANT]: ROUTE_SCOPE.MANAGE,
  [Role.SUPPLIER]: ROUTE_SCOPE.MANAGE,
  [Role.REGULATOR]: ROUTE_SCOPE.SUPERVISE,
  [Role.OPERATOR]: ROUTE_SCOPE.OPS,
  [Role.WORKER]: ROUTE_SCOPE.RIDER,
}

/** 角色 → 所属工作台前缀(能力域归属;登录落地路由另见 `ROLE_HOME_ROUTE`) */
export function scopeOfRole(role: Role): RouteScope | null {
  return ROLE_SCOPE[role] ?? null
}

/**
 * 某个角色前缀放行的角色集合:按 scopeOfRole 反查,不另建一份映射。
 * 因此 MANAGE = [MERCHANT, SUPPLIER](消费端落在 `/`,不属于经营前缀)。
 */
export function rolesForScope(scope: RouteScope): readonly Role[] {
  return ROLE_VALUES.filter((role) => scopeOfRole(role) === scope)
}
