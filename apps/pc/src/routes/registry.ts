/**
 * 路由注册表：四端全部页面元数据的单一事实源（design.md D4，spec「路由元数据以注册表为单一事实源」）。
 *
 * 四处消费同一份数据：
 * - 路由树生成：只挂 `delivery` 为 `in-scope` / `base` 的条目（`routableRoutes()`，design.md D1、D2），
 *   再按 `pageId` 从 `routes/pages.ts` 取组件，取不到回落到 `pages/PagePlaceholder`（design.md D8）；
 * - 路由守卫：`requiredRolesByScope(scope)` 从该能力域条目的 `requiredRoles` 派生放行集合，条目字段即唯一事实源（design.md D4）；
 * - 侧边导航：`navGroupsFor(roles)` 按 `canEnterScope` 与交付归属（只列 PC 交付面内的条目）过滤、
 *   按 §4.2 的白话分组排序；
 * - 助手 J-02 白名单：`assistantWhitelistFor(roles)` = 注册表中标注可跳的页 ∩ 当前用户可进入的页（IA:374）。
 *
 * 本文件只放**纯元数据 + 纯函数**：不 import React、不 import 任何组件，
 * 以免导航、助手白名单与一致性单测被渲染层依赖污染（design.md D8「为什么不把组件塞进 RouteEntry」）。
 *
 * 取值出处（逐字照抄，不自拟）：
 * - 页面编号 / 页面名 / 建议路由 / 里程碑：apps/docs/页面清单与信息架构.md §3（`:183-323`），
 *   与附录 A（`:436-448`）的条数口径一致：原始清单 109 页（M1 50 / M2 53 / M3 6），
 *   其中 G-10 为「非独立路由」（`:197`），故原始可路由条目 108 条。
 * - 本变更另按 D31 新增 M-41（秒杀活动配置）/ R-22（红黑榜管理）两条（design.md D3），总数 111；
 *   路由可达集合不再按「path 非空」全量挂载，而是由 `delivery` 派生（`routableRoutes()`）。
 * - R-08 已删除（`:291`「原 R-08 已删除」，并入 R-07），本表不登记。
 * - scope 归属：G-* → consumer、S-* → shared、M-* → manage、R-* → supervise、O-* → ops、D-* → rider；
 *   经营端有两个落点：入口页 `/workspace`（M-01）与能力页 `/manage/*`（M-02~M-40），二者同属 manage（design.md D1）。
 * - 共享能力域不加端前缀、不施加角色守卫（design.md D2、spec 同名 Requirement）：consumer / shared 的
 *   `requiredRoles` 一律为空数组（语义 = 全员、只判登录）。
 * - 导航分组名逐字取 §4.2（`:341-346`）的白话能力分组；分组顺序按 §4.2（消费/共享 → 经营 → 监管 → 运营）。
 * - 助手白名单：IA 说明列标注「白名单可跳」的 6 条（S-02、S-06、M-10、R-05、R-12、O-01；`:205`、`:209`、`:249`、`:289`、`:295`、`:310`）。
 */
import { Role, ROLE_HOME_ROUTE, ROUTE_SCOPE } from '@minsheng/shared'
import type { RouteScope } from '@minsheng/shared'
import { scopeOfRole } from './paths'
import { matchesPathTemplate } from './registered'

/**
 * 能力域键：六种取值覆盖四端与共享能力域（tasks 2.1）。
 * 与 `@minsheng/shared` 的 `RouteScope`（带前导斜杠的前缀字面量）是两个层面：
 * 本键是注册表内的分类标签，前缀是 URL 形态；二者的对应关系见下方 `SCOPE_PREFIX`。
 */
export type RouteScopeKey = 'consumer' | 'shared' | 'manage' | 'supervise' | 'ops' | 'rider'

/** 侧边导航条目：分组名取 §4.2 的白话分组，`order` 为 §4.2 的分组顺序序号（全局递增，组内同样升序） */
export interface RouteNav {
  readonly group: string
  readonly label: string
  readonly order: number
}

/**
 * 交付归属（design.md D1、spec「注册表条目声明交付归属」，裁定 D31）：
 * - `in-scope`（PC 主线）：D31 本期后台页面，路由树挂载；
 * - `base`（技术底座）：`docs/adr/03-裁剪说明.md` §3.1.1 保留的 5 个既有页面资产，路由树挂载；
 * - `out-of-scope`（非 PC 承载）：其余条目，不挂路由，数据保留在注册表；D7 之后直达这些路径
 *   一律落「页面不存在」（承载说明页已下线），`outOfScopeRoute` 只保留为数据面查询（design.md D2、D7）。
 *
 * 取值是**唯一**的交付事实源：路由树只按本字段过滤，MUST NOT 另建路径清单（spec 同条 Requirement）。
 */
export type RouteDelivery = 'in-scope' | 'base' | 'out-of-scope'

/** 一条路由的元数据（design.md D4 的七项 + 展示用的 `name`、`public` 与交付归属 `delivery`） */
export interface RouteEntry {
  /** 页面编号，直接采用 IA 编号（G-01、S-01、M-01、R-01、O-01、D-01） */
  readonly pageId: string
  /** 页面名，逐字取 IA §3（PagePlaceholder 展示用，design.md D8 的必要补充） */
  readonly name: string
  /** 建议路由，逐字取 IA §3；`null` 仅 G-10（IA:197「非独立路由」） */
  readonly path: string | null
  /** 交付归属：路由树只挂 `in-scope` / `base`，其余不进路由（design.md D1、D2） */
  readonly delivery: RouteDelivery
  readonly scope: RouteScopeKey
  /**
   * 进入该路由所需的角色集合；空数组 = 全员、只判登录（共享能力域与消费端）。
   *
   * 逐条目覆盖（`RouteSeed.requiredRoles`，本变更 add-profile-management-page D8）：极少数根命名空间页面
   * 需要真正的角色限定（当前仅 G-08 画像管理 = `[CONSUMER]`），由条目显式声明，其余条目仍按 `scope` 派生。
   */
  readonly requiredRoles: readonly Role[]
  readonly milestone: 'M1' | 'M2' | 'M3'
  /** 是否可被助手 J-02 跳转（IA:374） */
  readonly assistantWhitelist: boolean
  /** 侧边导航登记；`null` = 不进侧边导航（详情页、动作页、auth 页） */
  readonly nav: RouteNav | null
  /** 是否免登录（仅 G-01 登录 / G-02 实名回传确认） */
  readonly public: boolean
}

/**
 * 各能力域的守卫角色集合（tasks 2.1 验证口径：`manage` = 商户 + 供应商，`supervise` = 监管，
 * `ops` = 运营，`rider` = 骑手；consumer / shared 空集合）。逐条派生，避免 109 条重复同一数组而漂移。
 *
 * 极少数根命名空间条目可用 `RouteSeed.requiredRoles` 逐条覆盖（当前仅 G-08 = `[CONSUMER]`）；
 * 覆盖只影响该条目自身，不改变本表，也不影响同域其它条目。
 */
const REQUIRED_ROLES_BY_SCOPE: Record<RouteScopeKey, readonly Role[]> = {
  consumer: [],
  shared: [],
  manage: [Role.MERCHANT, Role.SUPPLIER],
  supervise: [Role.REGULATOR],
  ops: [Role.OPERATOR],
  rider: [Role.WORKER],
}

/** 能力域键 → 角色前缀（consumer / shared 位于根命名空间，不属于任何角色前缀） */
const SCOPE_PREFIX: Record<RouteScopeKey, RouteScope | null> = {
  consumer: null,
  shared: null,
  manage: ROUTE_SCOPE.MANAGE,
  supervise: ROUTE_SCOPE.SUPERVISE,
  ops: ROUTE_SCOPE.OPS,
  rider: ROUTE_SCOPE.RIDER,
}

/** 注册表条目的声明式入参：`requiredRoles` 由 `scope` 派生，其余字段逐条登记 */
interface RouteSeed {
  readonly pageId: string
  readonly name: string
  readonly path: string | null
  readonly scope: RouteScopeKey
  /** 交付归属；缺省 = `out-of-scope`（未标注即非 PC 承载，D31 的 16 条逐一显式标注） */
  readonly delivery?: RouteDelivery
  /**
   * 逐条目角色覆盖（缺省 = 按 `scope` 从 `REQUIRED_ROLES_BY_SCOPE` 派生）。
   *
   * 仅用于「根命名空间中确需角色限定」的例外：消费端 / 共享能力域默认只判登录（全员），
   * 但 spec「页面准入与路由」要求画像管理页 MUST 受消费端角色守卫（design.md D8），
   * 故 G-08 显式声明 `[Role.CONSUMER]`。其余条目 MUST NOT 使用本字段，避免把
   * 「同一能力域角色集合统一」的口径悄悄拆成逐条各写一份。
   */
  readonly requiredRoles?: readonly Role[]
  readonly milestone: RouteEntry['milestone']
  readonly assistantWhitelist?: boolean
  readonly nav?: RouteNav
  readonly public?: boolean
}

/** 由声明式入参补全 `requiredRoles` 与缺省项，得到一条完整条目 */
function defineRoute(seed: RouteSeed): RouteEntry {
  return {
    pageId: seed.pageId,
    name: seed.name,
    path: seed.path,
    delivery: seed.delivery ?? 'out-of-scope',
    scope: seed.scope,
    // 逐条目覆盖优先（当前仅 G-08）；未声明时完全沿用按能力域派生的既有行为
    requiredRoles: seed.requiredRoles ?? REQUIRED_ROLES_BY_SCOPE[seed.scope],
    milestone: seed.milestone,
    assistantWhitelist: seed.assistantWhitelist ?? false,
    nav: seed.nav ?? null,
    public: seed.public ?? false,
  }
}

/**
 * 侧边导航条目：`label` 缺省取分组名（§4.2 的能力分组一组一条代表页时二者相同）；
 * 后台四组里一个分组承载多条主线条目时显式给条目名（取页面名，不自造简称）。
 */
function navOf(group: string, order: number, label: string = group): RouteNav {
  return { group, label, order }
}

/** 后台导航的分组定义（分组名 + 顺序） */
export interface NavGroupDefinition {
  readonly key: string
  readonly label: string
  /** 分组顺序（1 起，升序渲染；空分组不渲染） */
  readonly order: number
}

/**
 * 后台导航四组：分组名与顺序的唯一来源（design.md D4、spec「后台导航按能力分组派生」，裁决 R7/R8）：
 * - 工作台 = M-01 经营工作台 + R-01 监管工作台；
 * - 经营 = M-22 / M-25 / M-41 / M-03 / M-04；监管 = R-02 / R-11 / R-04 / R-22；
 * - 公共组当前没有 PC 主线可导航条目，**空分组不渲染**。
 *
 * `layouts/RootLayout.tsx` 不得硬编码分组名或条目清单（Scenario「分组仍来自注册表」）：
 * 改注册表某条目的 `nav.group` 或 `delivery`，侧栏即随之变化。
 */
export const NAV_GROUPS: readonly NavGroupDefinition[] = [
  { key: '工作台', label: '工作台', order: 1 },
  { key: '经营', label: '经营', order: 2 },
  { key: '监管', label: '监管', order: 3 },
  { key: '公共', label: '公共', order: 4 },
]

/**
 * 注册表全量条目：111 条 = IA §3 的 109 条 + D31 新增的 M-41 / R-22（design.md D3），
 * 顺序按 IA §3 的编号顺序（G → S → M → R → O → D），新增条目紧随各自编号段末条。
 * 逐条字段（页面名 / 建议路由 / 里程碑）与原 IA §3 逐字一致，由 `registry.test.ts` 的
 * 「逐条与 IA §3 对齐」用例锁定（表内另补 M-41 / R-22 两行，出处 D31）。
 *
 * 交付归属（D31）：`in-scope` 13 条、`base` 5 条、其余 93 条 `out-of-scope`，合计 111 条
 * （与 `registry.test.ts` 的逐条期望一致）。`in-scope` 的构成 = D31 的经营 6 页 + 监管 4 页 +
 * 公共组助手浮层（G-10）+ R-01 监管工作台（spec 要求监管身份落地，不在 ADR 的 4 条监管页里）+
 * G-08 画像管理（add-profile-management-page）；公共组的登录 / 首页复用底座 G-01 / G-03，故记 `base`；
 * 公共组异常页（403/404）在注册表里没有条目。`base` 的 5 条即 §3.1.1 的 5 个既有页面资产。
 * 未标注 `delivery` 的条目一律按 `out-of-scope` 落库（见 `defineRoute` 缺省值）。
 */
export const ROUTE_REGISTRY: readonly RouteEntry[] = [
  // ── 3.1 全局公共区（IA:184-198，11 条）──────────────────────────────────────────
  // G-01 是 §3.1.1 保留的 LoginPage（`/login` 别名指向本条目），故记「技术底座」；
  // 它同时是 D31 公共组的「登录（复用 G-01）」——复用的含义就是底座资产，不重复计主线。
  defineRoute({ pageId: 'G-01', name: '登录 / 注册', path: '/auth/login', scope: 'consumer', delivery: 'base', milestone: 'M1', public: true }),
  defineRoute({ pageId: 'G-02', name: '实名认证（回传确认）', path: '/auth/realname', scope: 'consumer', milestone: 'M1', public: true }),
  defineRoute({ pageId: 'G-03', name: '首页（消费工作台·角色化落地）', path: '/', scope: 'consumer', delivery: 'base', milestone: 'M1' }),
  defineRoute({ pageId: 'G-04', name: '平台费率/抽成公开公示页', path: '/me/fee-disclosure', scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-05', name: '消息/通知中心', path: '/me/notifications', scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-06', name: '个人中心·账号与安全', path: '/me/account', scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-07', name: '个人中心·钱包与流水', path: '/me/wallet', scope: 'consumer', milestone: 'M1' }),
  // G-08 是消费端唯一「必须由本人进入」的页面（四权只对本人开放，design.md D1/D8）：
  // - `delivery: 'in-scope'` 把它从非 PC 承载改为 PC 主线，路由树才会挂载；
  // - `requiredRoles: [CONSUMER]` 是根命名空间唯一的逐条目角色覆盖——其余 consumer / shared 条目
  //   仍为全员只判登录（MUST NOT 顺手给它们加角色限定）；
  // - `nav`（trim-pc-to-delivered-scope 任务 2.1）：消费端分组「我的画像」，order 6 接在找好店 1、
  //   红黑榜 5 之后，使 4.4 验收的消费角色侧栏恰为「找好店 / 红黑榜 / 我的画像」三项；
  //   它不并入后台四组——后台分支只收经营 / 监管域的条目（见 `backofficeNavGroups`）；
  // - 不加 `assistantWhitelist`：画像管理是个人中心深链，不进助手白名单。
  defineRoute({ pageId: 'G-08', name: '个人中心·画像管理（四权）', path: '/me/profile', scope: 'consumer', delivery: 'in-scope', requiredRoles: [Role.CONSUMER], milestone: 'M1', nav: navOf('我的画像', 6) }),
  defineRoute({ pageId: 'G-09', name: '个人中心·存证与出证', path: '/me/evidence', scope: 'consumer', milestone: 'M1' }),
  // IA:197「非独立路由」：助手是右侧常驻侧边组件，占独立路由会与主内容抢层级，故 path 为空；
  // 交付归属仍是 D31 公共组的「助手浮层（复用 G-10 / AssistantDock）」，无 path 故不进可路由集合。
  defineRoute({ pageId: 'G-10', name: '助手「问一问」（右侧侧边）', path: null, scope: 'consumer', delivery: 'in-scope', milestone: 'M1' }),
  defineRoute({ pageId: 'G-11', name: '我的消费券', path: '/me/coupons', scope: 'consumer', milestone: 'M2' }),

  // ── 3.2 共享能力域（IA:200-234，31 条；不加端前缀、不施加角色守卫）──────────────
  // 其中 S-01 / S-02 / S-04 是 §3.1.1 保留的 ShopsPage / ShopDetailPage / RankingsPage 三个底座资产
  defineRoute({ pageId: 'S-01', name: '商户搜索/列表', path: '/shops', scope: 'shared', delivery: 'base', milestone: 'M1', nav: navOf('找好店', 1) }),
  defineRoute({ pageId: 'S-02', name: '一店一档档案公开页', path: '/shops/:id', scope: 'shared', delivery: 'base', milestone: 'M1', assistantWhitelist: true }),
  defineRoute({ pageId: 'S-03', name: '价目表（价格公示）', path: '/shops/:id/prices', scope: 'shared', milestone: 'M1' }),
  // S-04 是 §3.1.1 保留的底座页面，此前只挂路由不登记导航（trim-pc-to-delivered-scope 任务 2.1 补齐）：
  // 消费端分组「红黑榜」，order 5 与 S-01 找好店 1、G-08 我的画像 6 共同构成消费角色侧栏三项（4.4）。
  defineRoute({ pageId: 'S-04', name: '红黑榜公示', path: '/rankings', scope: 'shared', delivery: 'base', milestone: 'M1', nav: navOf('红黑榜', 5) }),
  defineRoute({ pageId: 'S-05', name: '人员履历（一人一档）', path: '/persons/:id', scope: 'shared', milestone: 'M1' }),
  defineRoute({ pageId: 'S-06', name: '扫码验真/溯源结果页', path: '/trace/:code', scope: 'shared', milestone: 'M1', assistantWhitelist: true }),
  defineRoute({ pageId: 'S-07', name: '抽检结果公示', path: '/inspections', scope: 'shared', milestone: 'M2', nav: navOf('查真伪', 2) }),
  defineRoute({ pageId: 'S-08', name: '店铺直播/后厨直播/报价单', path: '/shops/:id/live', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-09', name: '发起投诉', path: '/complaints/new', scope: 'shared', milestone: 'M1' }),
  defineRoute({ pageId: 'S-10', name: '我的投诉/进度', path: '/complaints', scope: 'shared', milestone: 'M1', nav: navOf('投诉', 3) }),
  defineRoute({ pageId: 'S-11', name: '投诉详情', path: '/complaints/:id', scope: 'shared', milestone: 'M1' }),
  defineRoute({ pageId: 'S-12', name: '群众诉求（热线）提交', path: '/appeals/new', scope: 'shared', milestone: 'M1' }),
  defineRoute({ pageId: 'S-13', name: '我的诉求/进度（含讨论区）', path: '/appeals', scope: 'shared', milestone: 'M1', nav: navOf('热线', 4) }),
  defineRoute({ pageId: 'S-14', name: '群众建议论坛', path: '/forum', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-15', name: '民生项目列表', path: '/civic-projects', scope: 'shared', milestone: 'M3' }),
  defineRoute({ pageId: 'S-16', name: '民生项目详情/提意见', path: '/civic-projects/:id', scope: 'shared', milestone: 'M3' }),
  defineRoute({ pageId: 'S-17', name: '选品广场首页', path: '/market', scope: 'shared', milestone: 'M2', nav: navOf('放心进货', 5) }),
  defineRoute({ pageId: 'S-18', name: '商品详情页', path: '/market/products/:id', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-19', name: '供应商主页', path: '/suppliers/:id', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-20', name: '购物车/结算（B2C 延伸）', path: '/cart', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-21', name: '我的订单（采购/消费）', path: '/orders', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-22', name: '招工求职（求职者）', path: '/jobs', scope: 'shared', milestone: 'M2', nav: navOf('招工求职', 6) }),
  defineRoute({ pageId: 'S-23', name: '优质小店榜单', path: '/recommend', scope: 'shared', milestone: 'M3', nav: navOf('优质小店', 7) }),
  defineRoute({ pageId: 'S-24', name: '行业圈层论坛', path: '/circles', scope: 'shared', milestone: 'M3' }),
  defineRoute({ pageId: 'S-25', name: '我的工资流水', path: '/me/payroll', scope: 'shared', milestone: 'M1' }),
  defineRoute({ pageId: 'S-26', name: '直播列表', path: '/live', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-27', name: '直播详情', path: '/live/:id', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-28', name: '上门服务预约', path: '/home-services', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-29', name: '配送下单（地址定位选点）', path: '/delivery/checkout', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-30', name: '我的配送订单', path: '/delivery/orders', scope: 'shared', milestone: 'M2' }),
  defineRoute({ pageId: 'S-31', name: '配送订单详情', path: '/delivery/orders/:id', scope: 'shared', milestone: 'M2' }),

  // ── 3.3 经营能力域（IA:236-279，40 条 + D31 新增 M-41；入口页 /workspace + 能力页 /manage/*）────
  // D31 本期经营 6 页的落位（`docs/adr/03-裁剪说明.md` §3.1.2）：商户工作台→M-01、商品与规格库存→M-22、
  // 订单处理→M-25、秒杀活动配置→M-41、档案与价目表维护→M-03、证照上传+OCR→M-04。
  defineRoute({ pageId: 'M-01', name: '经营工作台', path: '/workspace', scope: 'manage', delivery: 'in-scope', milestone: 'M1', assistantWhitelist: true, nav: navOf('工作台', 22, '经营工作台') }),
  defineRoute({ pageId: 'M-02', name: '商户入驻', path: '/manage/onboard', scope: 'manage', delivery: 'in-scope', milestone: 'M1', nav: navOf('经营', 23, '商户入驻') }),
  defineRoute({ pageId: 'M-03', name: '我的店铺/档案维护', path: '/manage/shop', scope: 'manage', delivery: 'in-scope', milestone: 'M1', nav: navOf('经营', 28, '我的店铺/档案维护') }),
  defineRoute({ pageId: 'M-04', name: '证照上传 / OCR 预审', path: '/manage/certificates', scope: 'manage', delivery: 'in-scope', milestone: 'M1', nav: navOf('经营', 29, '证照上传 / OCR 预审') }),
  defineRoute({ pageId: 'M-05', name: '价目表维护', path: '/manage/price-list', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-06', name: '禁入承诺标注', path: '/manage/commitment', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-07', name: '我的信用分/申诉', path: '/manage/credit', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-08', name: '入职登记（防童工核验）', path: '/manage/employments/new', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-09', name: '用工/考勤管理（含打卡）', path: '/manage/employments', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-10', name: '工资代付', path: '/manage/payroll', scope: 'manage', milestone: 'M1', assistantWhitelist: true, nav: navOf('发工资', 10) }),
  defineRoute({ pageId: 'M-11', name: '零工结算', path: '/manage/payroll/gig', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-12', name: '投诉处理', path: '/manage/complaints', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-13', name: '差评申诉', path: '/manage/appeals', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-14', name: '货源发布', path: '/manage/freight/publish', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-15', name: '运单列表', path: '/manage/freight/orders', scope: 'manage', milestone: 'M2', nav: navOf('物流', 11) }),
  defineRoute({ pageId: 'M-16', name: '接单大厅（司机）', path: '/manage/freight/hall', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-17', name: '运费结算', path: '/manage/freight/settlement', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-18', name: '供应商入驻/资质核验', path: '/manage/supplier/onboard', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-19', name: '供应商信用档案', path: '/manage/supplier/credit', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-20', name: '批次管理/溯源码生成', path: '/manage/batches', scope: 'manage', milestone: 'M1', nav: navOf('批次溯源', 8) }),
  defineRoute({ pageId: 'M-21', name: '环节上报', path: '/manage/batches/:id', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-22', name: '商品上架管理', path: '/manage/products', scope: 'manage', delivery: 'in-scope', milestone: 'M2', assistantWhitelist: true, nav: navOf('经营', 25, '商品上架管理') }),
  defineRoute({ pageId: 'M-23', name: '采购选品/决策辅助', path: '/manage/purchase', scope: 'manage', milestone: 'M2', nav: navOf('采购', 9) }),
  defineRoute({ pageId: 'M-24', name: '采购单/询价', path: '/manage/purchase/orders', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-25', name: '订单管理（发货/收款/退货）', path: '/manage/orders', scope: 'manage', delivery: 'in-scope', milestone: 'M2', assistantWhitelist: true, nav: navOf('经营', 26, '订单管理（发货/收款/退货）') }),
  defineRoute({ pageId: 'M-26', name: '分账结算台账', path: '/manage/settlement', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-27', name: '餐厨垃圾登记', path: '/manage/waste', scope: 'manage', milestone: 'M3' }),
  defineRoute({ pageId: 'M-28', name: '收款绑定', path: '/manage/wallet/bind', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-29', name: '招工发布（雇主）', path: '/manage/jobs', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-30', name: '劳务信用与互评', path: '/manage/labor-credit', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-31', name: '司机信用档案', path: '/manage/freight/drivers/:id', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-32', name: '争议仲裁', path: '/manage/disputes/:id', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-33', name: '原材料拍照上报', path: '/manage/materials', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-34', name: '进货/原材料选品', path: '/manage/purchase/materials', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-35', name: '店铺动态发布', path: '/manage/posts', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-36', name: '消费券核销', path: '/manage/coupons', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-37', name: '直播开播', path: '/manage/live', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-38', name: '上门服务接单', path: '/manage/home-services', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-39', name: '运单详情（实时位置）', path: '/manage/freight/orders/:id', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-40', name: '配送订单管理（接单/备货/出餐）', path: '/manage/delivery/orders', scope: 'manage', milestone: 'M2' }),
  // D31 新增（design.md D3：不复用 S-04 公示页——公示与管理的权限口径不同）。
  // 编号接在 M-40 之后；导航分组与顺序按 R7 的「经营」组（组内第四条），可跳转标注不在此列（R9）。
  defineRoute({ pageId: 'M-41', name: '秒杀活动配置', path: '/manage/seckill', scope: 'manage', delivery: 'in-scope', milestone: 'M2', nav: navOf('经营', 27, '秒杀活动配置') }),

  // ── 3.4 监管能力域（IA:281-304，20 条 + D31 新增 R-22；R-08 已删除，并入 R-07）────────────────
  // D31 本期监管 4 页的落位：档案核验列表→R-02、资金审计+对账→R-11、信用总览→R-04、红黑榜管理→R-22。
  // R-01 不在 ADR §3.1.2 的 4 条监管页清单里，但 spec「演示身份可回填且不绕过守卫」的 Scenario
  // 要求监管身份「落地监管工作台」，且 `ROLE_HOME_ROUTE[REGULATOR] = /supervise`——不挂它监管端没有落地页，
  // 故按「PC 承载」登记（已在报告 NEEDS 里请父 agent 确认，见本组返回）。
  defineRoute({ pageId: 'R-01', name: '监管工作台', path: '/supervise', scope: 'supervise', delivery: 'in-scope', milestone: 'M1', assistantWhitelist: true, nav: navOf('工作台', 24, '监管工作台') }),
  defineRoute({ pageId: 'R-02', name: '全量档案核验', path: '/supervise/archives', scope: 'supervise', delivery: 'in-scope', milestone: 'M1', assistantWhitelist: true, nav: navOf('监管', 30, '全量档案核验') }),
  defineRoute({ pageId: 'R-03', name: '证照核验（人工 + OCR）', path: '/supervise/archives/review', scope: 'supervise', delivery: 'in-scope', milestone: 'M1', nav: navOf('监管', 31, '证照核验（人工 + OCR）') }),
  defineRoute({ pageId: 'R-04', name: '信用总览', path: '/supervise/credit', scope: 'supervise', delivery: 'in-scope', milestone: 'M1', nav: navOf('监管', 33, '信用总览') }),
  defineRoute({ pageId: 'R-05', name: '预警看板', path: '/supervise/alerts', scope: 'supervise', milestone: 'M2', assistantWhitelist: true, nav: navOf('预警', 12) }),
  defineRoute({ pageId: 'R-06', name: '分级监管', path: '/supervise/risk-levels', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-07', name: '溯源监控台（含断链预警）', path: '/supervise/trace', scope: 'supervise', milestone: 'M1', nav: navOf('溯源监控', 14) }),
  defineRoute({ pageId: 'R-09', name: '抽检管理/公示', path: '/supervise/inspections', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-10', name: '欠薪预警', path: '/supervise/payroll-alerts', scope: 'supervise', milestone: 'M1' }),
  defineRoute({ pageId: 'R-11', name: '资金流水审计', path: '/supervise/funds', scope: 'supervise', delivery: 'in-scope', milestone: 'M1', assistantWhitelist: true, nav: navOf('监管', 32, '资金流水审计') }),
  defineRoute({ pageId: 'R-12', name: '工单分派/升级', path: '/supervise/tickets', scope: 'supervise', milestone: 'M1', assistantWhitelist: true, nav: navOf('工单', 13) }),
  defineRoute({ pageId: 'R-13', name: '工单办结/公示', path: '/supervise/tickets/:id', scope: 'supervise', milestone: 'M1' }),
  defineRoute({ pageId: 'R-14', name: '群众建议审核/答复', path: '/supervise/forum', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-15', name: '运费保障监控', path: '/supervise/freight', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-16', name: '抽成公示核验', path: '/supervise/fee', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-17', name: '建设方回应', path: '/supervise/civic-projects', scope: 'supervise', milestone: 'M3' }),
  defineRoute({ pageId: 'R-18', name: '视觉合规审核工作台', path: '/supervise/ai-review', scope: 'supervise', milestone: 'M2', nav: navOf('视觉审核', 15) }),
  defineRoute({ pageId: 'R-19', name: 'AI 治理/审计', path: '/supervise/ai-governance', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-20', name: '存证调取/出证', path: '/supervise/evidence', scope: 'supervise', milestone: 'M1' }),
  defineRoute({ pageId: 'R-21', name: '原材料监督核验', path: '/supervise/materials', scope: 'supervise', milestone: 'M2' }),
  // D31 新增（design.md D3）：红黑榜管理是后台页，与 S-04 公示页分属不同权限口径，不复用公示条目。
  // 导航分组与顺序按 R7 的「监管」组（组内第四条），可跳转标注不在此列（R9）。
  defineRoute({ pageId: 'R-22', name: '红黑榜管理', path: '/supervise/rankings', scope: 'supervise', delivery: 'in-scope', milestone: 'M2', nav: navOf('监管', 34, '红黑榜管理') }),
  // R-23 商品审核（add-merchant-item-chain D2）：监管组，与 R-02 同级。
  defineRoute({ pageId: 'R-23', name: '商品上架审核', path: '/supervise/items/review', scope: 'supervise', delivery: 'in-scope', milestone: 'M2', nav: navOf('监管', 35, '商品上架审核') }),

  // ── 3.5 运营能力域（IA:306-313，4 条）────────────────────────────────────────
  defineRoute({ pageId: 'O-01', name: '配送运营工作台', path: '/ops', scope: 'ops', milestone: 'M2', assistantWhitelist: true, nav: navOf('运营工作台', 16) }),
  defineRoute({ pageId: 'O-02', name: '配送订单管理', path: '/ops/delivery/orders', scope: 'ops', milestone: 'M2', nav: navOf('配送订单管理', 17) }),
  defineRoute({ pageId: 'O-03', name: '配送调度看板', path: '/ops/delivery/dispatch', scope: 'ops', milestone: 'M2', nav: navOf('调度看板', 18) }),
  defineRoute({ pageId: 'O-04', name: '运力管理（骑手/配送员档案）', path: '/ops/delivery/riders', scope: 'ops', milestone: 'M2', nav: navOf('运力管理', 19) }),

  // ── 3.6 骑手能力域（IA:315-323，3 条）────────────────────────────────────────
  // 骑手导航（design.md D7 曾按 spec「骑手场景导航可见」补「骑手工作台」分组的两条出口）：
  // 1.7 之后 D-01 / D-03 的交付归属为 `out-of-scope`（`/rider`、`/rider/profile` 不再挂载），
  // 该分组已不再渲染——`nav` 字段作为数据保留在注册表，不进入侧栏；详情页 D-02 带 `:id`，本就不入导航。
  defineRoute({ pageId: 'D-01', name: '骑手工作台', path: '/rider', scope: 'rider', milestone: 'M2', nav: { group: '骑手工作台', label: '任务列表', order: 20 } }),
  defineRoute({ pageId: 'D-02', name: '任务详情与导航', path: '/rider/orders/:id', scope: 'rider', milestone: 'M2' }),
  defineRoute({ pageId: 'D-03', name: '车辆与资质', path: '/rider/profile', scope: 'rider', milestone: 'M2', nav: { group: '骑手工作台', label: '车辆与资质', order: 21 } }),
]

/**
 * 基础设施路由（design.md D2、spec「唯一路径清单与基础设施路由」）：
 * 它们是「非页面路由」——不进 IA §3 的 109 条计数，也没有可信的页面编号，故**不扩展** `RouteEntry`
 * （否则条数口径、里程碑统计、导航分组与助手白名单的选择器都会被污染），改用独立条目登记。
 * - `alias`：可读短别名，由路由生成侧重定向到权威路径（`/login` → G-01 `/auth/login`）；
 * - `demo`：样例数据区域，不是 IA 页面（`/supervise/data-demo`）。
 *
 * 字面量门禁与平台内路径判定以 `ROUTE_REGISTRY`（`path !== null`）∪ `INFRA_ROUTES` 为唯一允许集合，
 * 故本数组是这两条路径在仓库里的唯一登记处。
 */
export interface InfraRoute {
  readonly path: string
  readonly kind: 'alias' | 'demo'
}

export const INFRA_ROUTES: readonly InfraRoute[] = [
  { path: '/login', kind: 'alias' },
  { path: '/supervise/data-demo', kind: 'demo' },
]

/**
 * 按能力域取条目（只筛 `path` 非空；**不**按交付归属过滤）。
 * 路由树的挂载口径走 `routableRoutes()`；本函数保留给「按域看全量地图」的消费者。
 * 消费端与共享能力域共占据根命名空间，但分属两个 capability：消费者落在 `consumer`（含 `/auth/*`、`/me/*`）。
 */
export function routesForScope(scope: RouteScopeKey): readonly RouteEntry[] {
  return ROUTE_REGISTRY.filter((entry) => entry.scope === scope && entry.path !== null)
}

/** 全部可路由条目（交付归属 ∈ {in-scope, base} 且 `path` 非空；G-10 助手不是独立路由，故不在其中） */
export function routableRoutes(): readonly RouteEntry[] {
  return ROUTE_REGISTRY.filter(isRoutableEntry)
}

/**
 * 某条目是否由 PC 承载（spec「注册表条目声明交付归属」，design.md D1）：
 * 交付归属为 `in-scope` / `base` 且具有独立路由（`path` 非空）。
 *
 * 这是路由可达性的**唯一**判据，单独导出是为了让「调整归属即改路由可达性、不必手改路由文件」
 * 这一 Scenario 可被单测直接验证（翻转 `delivery` 后本函数结果随之改变）。
 *
 * 消费端侧栏的 PC 交付面口径与之一致（`legacyNavGroups` 复用它作过滤）：可进路由树即可进消费端侧栏，
 * 避免「路由树已摘、菜单仍指着它」的错位（任务 1.7、design.md D4）。后台侧栏另加 `isPcDelivered`，
 * 技术底座（`base`）不进后台四组（design.md Open Questions）。
 */
export function isRoutableEntry(entry: RouteEntry): boolean {
  return entry.delivery !== 'out-of-scope' && entry.path !== null
}

/**
 * 某条目是否落在「PC 主线」（`delivery === 'in-scope'`，spec「注册表条目声明交付归属」，design.md D1）。
 *
 * 后台侧栏、助手白名单与跳转前二次确认共用本判据：此前同一门槛在 `registry.ts` 与
 * `features/assistant/whitelist.ts` 各写一份，改一处漏一处就会让三处口径分叉。
 * 注意与技术底座（`base`）区分：底座可路由，但不进后台菜单、也不进助手白名单（design.md D5 与 Open Questions）。
 */
export function isPcDelivered(entry: RouteEntry): boolean {
  return entry.delivery === 'in-scope'
}

/**
 * 按路径命中一条「非 PC 承载」的已登记条目（design.md D2；D7 之后仅供数据面查询）。
 *
 * D7 已下线承载说明页：兜底页与路由层不再读本函数，直达非 PC 路径（无论注册表里是否登记）
 * 一律呈现「页面不存在」——「是否已登记」不再改变用户可见结果，也不会再出现
 * 「由小程序承载」的说明页。本函数保留只为数据面查询（核对哪些路径仍登记在册），
 * 不得被再次接回渲染分支。
 *
 * 匹配复用 `registered.ts` 导出的 `matchesPathTemplate`（与 `isPlatformRoute` 共用同一套模板口径，
 * 不在本文件复制匹配逻辑）：精确路径与已登记动态模板的实例路径都命中
 * （`/manage/batches/b_1` → M-21 `/manage/batches/:id`、`/market/products/p_1` → S-18），
 * 未登记路径仍返回 `undefined`。
 */
export function outOfScopeRoute(path: string): RouteEntry | undefined {
  return ROUTE_REGISTRY.find(
    (entry) =>
      entry.delivery === 'out-of-scope' &&
      entry.path !== null &&
      matchesPathTemplate(entry.path, path),
  )
}

/** 角色集合的规范形（排序后拼接）：只用于比较两个 `requiredRoles` 是否为同一集合 */
function roleSetKey(roles: readonly Role[]): string {
  return [...roles].sort().join(',')
}

/**
 * 把「同一能力域的一组条目」归纳成一个守卫角色集合（tasks 2.2、spec「守卫消费条目角色声明」、design.md D4）。
 *
 * 规则：空集合返回 `[]`；否则以首条为基准，后续任一条的角色集合（排序后比较，顺序无关）与之不同即抛错，
 * 错误消息带上 scope 与两个不同的集合。返回首条自身的数组，不复制、不重排。
 *
 * 单独抽成可注入条目的纯函数，是为了让「不一致即抛错」这一分支可被测试真正走到：
 * 真实注册表经 `defineRoute` 统一从 `REQUIRED_ROLES_BY_SCOPE[scope]` 派生，恒一致，
 * 只测真实数据的话该分支永远不可达（tasks 2.2 验证要求单测证明它确实会抛）。
 */
export function mergeUniformRoles(
  entries: readonly RouteEntry[],
  scope: RouteScopeKey,
): readonly Role[] {
  if (entries.length === 0) {
    return []
  }
  const reference = entries[0]
  const referenceKey = roleSetKey(reference.requiredRoles)
  for (const entry of entries.slice(1)) {
    const currentKey = roleSetKey(entry.requiredRoles)
    if (currentKey !== referenceKey) {
      throw new Error(
        `能力域 ${scope} 的 requiredRoles 不一致：${reference.pageId} 声明 [${referenceKey}]，` +
          `${entry.pageId} 声明 [${currentKey}]；同一能力域的守卫角色必须由条目统一派生（design.md D4）`,
      )
    }
  }
  return reference.requiredRoles
}

/**
 * 某能力域的守卫角色集合：从该 scope 下**全部条目**的 `requiredRoles` 派生，直接委托 `mergeUniformRoles`。
 *
 * 条目字段是唯一事实源，MUST NOT 再用独立的前缀→角色映射替代
 * （`rolesForScope` 由 `scopeOfRole` 反查「能力域 → 角色集合」，是旁路而非守卫的事实源；
 *   `scopeOfRole` 的能力域归属按角色显式登记，不随落地路由变化）。
 * consumer / shared 为空数组（语义 = 全员、只判登录，design.md D2）。
 *
 * 根命名空间的逐条目覆盖（G-08 = `[CONSUMER]`，本变更 D8）不参与本函数：那条例外由
 * `router.tsx` 按条目单独挂 `RequireAuth`；本函数只服务**前缀树**的守卫集合，
 * 故 consumer / shared 一律返回空集合（与覆盖前行为一致），前缀树角色仍严格统一。
 */
export function requiredRolesByScope(scope: RouteScopeKey): readonly Role[] {
  // 根命名空间没有前缀树，守卫按条目挂（见上）；提前返回也避免把逐条目覆盖当成「能力域不一致」抛错
  if (SCOPE_PREFIX[scope] === null) {
    return []
  }
  return mergeUniformRoles(
    ROUTE_REGISTRY.filter((entry) => entry.scope === scope),
    scope,
  )
}

/**
 * 落地表未登记取值时的退化落点：消费端首页 `/`
 * （spec「落地表未登记的角色退化为首页并留记录」）。
 */
const FALLBACK_LANDING_ROUTE = '/'

/**
 * 落地表未登记取值的开发期记录（spec 同一场景的「留记录」）。
 *
 * 沿用仓库既有的开发期告警写法：`console.warn` 以 `import.meta.env.DEV` 包裹
 * （见 `main.tsx`、`mocks/browser.ts`）——生产构建里 `DEV` 被替换成字面量 `false`，
 * `false && …` 整段被摇掉，生产不产生日志噪音。只对**未登记取值**记录，六个正常取值零日志；
 * MUST NOT 改为 `throw`（spec 明确 MUST NOT 抛错）。
 */
function warnUnregisteredLandingRole(role: Role): void {
  if (import.meta.env.DEV) {
    console.warn(
      `[routes] 登录落地表未登记角色取值 "${String(role)}"，落地路由退化为 ${FALLBACK_LANDING_ROUTE}` +
        '（spec「落地表未登记的角色退化为首页并留记录」）',
    )
  }
}

/**
 * 登录落地路由：角色 → 落地路由的单一映射（design.md D5，`ROLE_HOME_ROUTE`）。
 * 不做「角色 → 前缀」反推：经营端落在入口页 `/workspace` 而不是 `/manage`。
 *
 * 取值来自运行期（如接口回传的旧枚举被强转成 `Role`）时可能不在表内：本函数**自身**退化为
 * `/` 并留一条开发期记录，MUST NOT 返回 `undefined`（否则调用方会 `navigate(undefined)`），
 * 也 MUST NOT 按角色名前缀猜路由（spec「落地表未登记的角色退化为首页并留记录」）。
 */
export function loginLandingRoute(role: Role): string {
  // 查表结果按「可能不存在」处理：类型标注是 `Record<Role, string>`，但运行期取值不受它约束
  const route = (ROLE_HOME_ROUTE as Readonly<Record<string, string | undefined>>)[role]
  if (typeof route === 'string') {
    return route
  }
  warnUnregisteredLandingRole(role)
  return FALLBACK_LANDING_ROUTE
}

/**
 * 当前角色集合能否进入某能力域（spec「角色判定基于角色集合，一人多角色可跨场景」）。
 * - consumer / shared：只判登录（`roles` 非空即放行），MUST NOT 施加角色限定（design.md D2）；
 * - 其余能力域：角色集合中存在任一角色其能力域前缀按 `scopeOfRole` 显式登记为该前缀即放行
 *   （不另建映射，也不由落地路由反推）。
 */
export function canEnterScope(roles: readonly Role[], scope: RouteScopeKey): boolean {
  const prefix = SCOPE_PREFIX[scope]
  if (prefix === null) {
    return roles.length > 0
  }
  return roles.some((role) => scopeOfRole(role) === prefix)
}

/**
 * 按路径取命名空间归属（返回能力域键）：登录落地判定「这条来路属于哪个命名空间」用。
 *
 * 归属只取自注册表条目已声明的 `scope`（`defineRoute({ scope })`），角色专属前缀的对应关系
 * 一律复用既有 `SCOPE_PREFIX`——MUST NOT 另建 `startsWith('/shops')` 一类前缀字面量表：
 * - 先按 `matchesPathTemplate` 命中 `ROUTE_REGISTRY` 的条目（与 `isPlatformRoute` 同一套模板口径，
 *   查询串 / 哈希 / 尾斜杠 / `:id` 动态段一并规整），返回该条目的 `scope`；因此 `/shops/:id`
 *   落在 shared、`/` 落在 consumer，二者虽同在根命名空间也不会混淆；
 * - 基础设施路由（`INFRA_ROUTES`）没有 `scope` 字段：若其 URL 落在某个角色专属前缀下，
 *   按 `SCOPE_PREFIX` 反查对应能力域（如 `/supervise/data-demo` → `supervise`）；
 * - 其余未登记路径返回 `null`，由调用方按「不可进入」保守处理，本函数不放行任何路径。
 */
export function scopeKeyOfPath(path: string): RouteScopeKey | null {
  const entry = ROUTE_REGISTRY.find(
    (candidate) => candidate.path !== null && matchesPathTemplate(candidate.path, path),
  )
  if (entry !== undefined) {
    return entry.scope
  }

  // 只有已登记的基础设施路由才允许按既有前缀映射反查归属；未登记路径不在本分支放行
  const isInfraRoute = INFRA_ROUTES.some((route) => matchesPathTemplate(route.path, path))
  if (!isInfraRoute) {
    return null
  }

  const normalized = path.trim()
  const matched = (Object.entries(SCOPE_PREFIX) as Array<[RouteScopeKey, RouteScope | null]>).find(
    ([, prefix]) =>
      prefix !== null && (normalized === prefix || normalized.startsWith(`${prefix}/`)),
  )
  return matched?.[0] ?? null
}

/** 侧边导航条目（`key` 取页面编号，`label` 取 §4.2 白话分组名，`path` 取注册表路径） */
export interface NavGroupItem {
  readonly key: string
  readonly label: string
  readonly path: string
}

/** 侧边导航分组（`key` 与 `label` 同取 §4.2 的白话分组名——文档未给键名，不自拟 slug） */
export interface NavGroup {
  readonly key: string
  readonly label: string
  readonly items: readonly NavGroupItem[]
}

/** 后台角色的能力域（经营 / 监管）：侧栏只按四组派生，消费端与共享能力域入口不进后台菜单 */
const BACKOFFICE_SCOPES: readonly RouteScopeKey[] = ['manage', 'supervise']

/**
 * 当前角色集合是否后台角色（能进入经营或监管能力域即算：MERCHANT / SUPPLIER / REGULATOR）。
 * 复用 `canEnterScope` 派生，不另建角色清单；消费 / 运营 / 骑手侧沿用既有菜单口径。
 */
export function isBackofficeRoleSet(roles: readonly Role[]): boolean {
  return roles.some((role) => BACKOFFICE_SCOPES.some((scope) => canEnterScope([role], scope)))
}

/** 后台模式下来源已确定分组的一条可见项 */
interface BackofficeNavItem {
  readonly nav: RouteNav
  readonly path: string
  readonly pageId: string
  readonly group: NavGroupDefinition
}

/** 待归并的导航项（分组键 / 分组标题已定） */
interface NavItemSeed {
  readonly nav: RouteNav
  readonly path: string
  readonly pageId: string
  readonly key: string
  readonly label: string
}

/** 按「先组序、再组内 order」归并成 `NavGroup`，只对实际有条目的组建组（空分组不渲染） */
function groupNavItems(visible: readonly NavItemSeed[]): readonly NavGroup[] {
  const groups: { key: string; label: string; items: NavGroupItem[] }[] = []
  for (const item of visible) {
    let group = groups.find((candidate) => candidate.key === item.key)
    if (group === undefined) {
      group = { key: item.key, label: item.label, items: [] }
      groups.push(group)
    }
    group.items.push({ key: item.pageId, label: item.nav.label, path: item.path })
  }
  return groups
}

/**
 * 后台导航：交付归属为 PC 主线（`in-scope`）∩ 可进入 ∩ 四组之内（`NAV_GROUPS`）。
 *
 * 交付归属过滤是 R8b 的核心：把某条目从「非 PC 承载」改成「PC 主线」，侧栏随之出现，
 * 布局层无需改动；技术底座（`base`）同样撤出后台菜单（design.md Open Questions）。
 * 分组名与顺序取 `NAV_GROUPS`，组内顺序取注册表 `nav.order`；空分组不渲染。
 */
function backofficeNavGroups(
  roles: readonly Role[],
  entries: readonly RouteEntry[],
): readonly NavGroup[] {
  const visible = entries
    .flatMap<BackofficeNavItem>((entry): BackofficeNavItem[] => {
      const nav = entry.nav
      const path = entry.path
      if (!isPcDelivered(entry) || nav === null || path === null) return []
      if (!canEnterScope(roles, entry.scope)) return []
      // 消费端与共享能力域入口不进后台菜单（口径同 `canEnterScope` / `BACKOFFICE_SCOPES`）。
      // 本判定必须前置为无条件跳过：若放到 `NAV_GROUPS` 查不到之后，某条 consumer / shared 条目
      // 一旦配上**合法**的后台组名就会漏进经营 / 监管侧栏，与上面的能力域口径自相矛盾。
      if (!BACKOFFICE_SCOPES.includes(entry.scope)) return []
      const group = NAV_GROUPS.find((candidate) => candidate.key === nav.group)
      if (group === undefined) {
        // 后台域内仍显式抛错：静默丢弃会让注册表笔误表现为「入口凭空消失且测试不红」。
        throw new Error(
          `注册表条目 ${entry.pageId} 的 nav.group「${nav.group}」不在 NAV_GROUPS 里` +
            `（合法分组：${NAV_GROUPS.map((candidate) => candidate.key).join(' / ')}）；` +
            '分组笔误会让后台侧栏静默少掉一条入口，故显式抛错',
        )
      }
      return [{ nav, path, pageId: entry.pageId, group }]
    })
    .sort((left, right) => left.group.order - right.group.order || left.nav.order - right.nav.order)

  return groupNavItems(
    visible.map((item) => ({
      nav: item.nav,
      path: item.path,
      pageId: item.pageId,
      key: item.group.key,
      label: item.group.label,
    })),
  )
}

/**
 * 消费 / 共享 / 运营 / 骑手侧的既有菜单口径：分组键与分组标题仍取 `nav.group`、组内顺序仍取 `nav.order`，
 * 但**交付归属参与过滤**——只列 PC 交付面内（`delivery` 为 `in-scope` / `base`，即 `isRoutableEntry`）的条目。
 *
 * 与后台分支同源：两分支都以注册表 `delivery` 为唯一判据，改归属即改菜单，布局层无需改动
 * （spec「消费端侧边导航只列 PC 交付面内的页面」、design.md D4）。
 * 非 PC 承载（`out-of-scope`）条目的 `nav` 字段**保留在数据面**（D4：数据面留、消费面断），
 * 只是不再渲染成菜单项；恢复某条入口的正确做法是把它的 `delivery` 改成 PC 承载，而不是重写本分支。
 *
 * `base`（技术底座）必须放行：S-01 找好店 / S-04 红黑榜都是已交付的底座页面，
 * 4.4 的验收要求消费角色侧栏三项「找好店 / 红黑榜 / 我的画像」——若只放行 `in-scope`，
 * 前两项会连同 6 条非 PC 承载条目一起消失，与 spec「PC 主线或技术底座」的口径不符。
 *
 * 同一过滤对运营 / 骑手分支同样生效：`/ops`、`/rider` 在 2.3 后不再挂载，其 O-* / D-* 条目
 * 均为 `out-of-scope`，因此不再渲染为菜单项（`nav` 数据仍保留，见 `RIDER_NAV_ENTRIES` 的用例）。
 */
function legacyNavGroups(
  roles: readonly Role[],
  entries: readonly RouteEntry[],
): readonly NavGroup[] {
  const visible = entries
    .flatMap((entry) => {
      const nav = entry.nav
      const path = entry.path
      if (nav === null || path === null || !canEnterScope(roles, entry.scope)) {
        return []
      }
      // 只列 PC 交付面内的条目：非 PC 承载的 `nav` 保留在数据面，但不进侧栏（D4）
      if (!isRoutableEntry(entry)) return []
      return [{ nav, path, pageId: entry.pageId }]
    })
    .sort((left, right) => left.nav.order - right.nav.order)

  return groupNavItems(
    visible.map((item) => ({
      nav: item.nav,
      path: item.path,
      pageId: item.pageId,
      // 既有口径：分组键与分组标题都取 `nav.group`（一组一条时二者相同）
      key: item.nav.group,
      label: item.nav.group,
    })),
  )
}

/**
 * 侧边导航分组（tasks 3.1、design.md D4、spec「后台导航按能力分组派生」）：
 * - 后台角色（经营 / 监管）：只出现「工作台 / 经营 / 监管 / 公共」四组（公共组为空则不渲染），
 *   分组与条目全部来自注册表 `nav` 与 `NAV_GROUPS`，布局层不持有任何分组名或条目清单；
 * - 消费 / 运营 / 骑手侧：分组口径不变（`nav.group` 一条一组），但两分支同样按交付归属过滤，
 *   只列 PC 交付面内的条目——非 PC 承载条目的 `nav` 留在数据面、不进侧栏
 *   （trim-pc-to-delivered-scope 任务 1.7、spec「消费端侧边导航只列 PC 交付面内的页面」）。
 *
 * `entries` 缺省为注册表全量；显式传入是为了让「改注册表字段 → 侧栏随之变化」可被单测直接验证
 * （不复制实现、不向布局层下发清单）。
 */
export function navGroupsFor(
  roles: readonly Role[],
  entries: readonly RouteEntry[] = ROUTE_REGISTRY,
): readonly NavGroup[] {
  return isBackofficeRoleSet(roles)
    ? backofficeNavGroups(roles, entries)
    : legacyNavGroups(roles, entries)
}

/**
 * 助手 J-02 白名单候选集（design.md D5、裁决 R9）：
 * `delivery === 'in-scope'`（PC 主线）∩ 注册表标注可跳 `assistantWhitelist` ∩ 当前用户可进入。
 * 技术底座（`base`，含 S-02 等原有白名单页）与非 PC 承载条目一律不进白名单；
 * 按当前角色集合实时计算，MUST NOT 使用静态全量列表（IA:374）。
 */
export function assistantWhitelistFor(roles: readonly Role[]): readonly RouteEntry[] {
  return ROUTE_REGISTRY.filter(
    (entry) =>
      isPcDelivered(entry) &&
      entry.assistantWhitelist &&
      entry.path !== null &&
      canEnterScope(roles, entry.scope),
  )
}
