/**
 * 路由注册表：四端全部页面元数据的单一事实源（design.md D4，spec「路由元数据以注册表为单一事实源」）。
 *
 * 四处消费同一份数据：
 * - 路由树生成：按 `pageId` 从 `routes/pages.ts` 取组件，取不到回落到 `pages/PagePlaceholder`（design.md D8）；
 * - 路由守卫：`requiredRolesByScope(scope)` 从该能力域条目的 `requiredRoles` 派生放行集合，条目字段即唯一事实源（design.md D4）；
 * - 侧边导航：`navGroupsFor(roles)` 按 `canEnterScope` 过滤、按 §4.2 的白话分组排序；
 * - 助手 J-02 白名单：`assistantWhitelistFor(roles)` = 注册表中标注可跳的页 ∩ 当前用户可进入的页（IA:374）。
 *
 * 本文件只放**纯元数据 + 纯函数**：不 import React、不 import 任何组件，
 * 以免导航、助手白名单与一致性单测被渲染层依赖污染（design.md D8「为什么不把组件塞进 RouteEntry」）。
 *
 * 取值出处（逐字照抄，不自拟）：
 * - 页面编号 / 页面名 / 建议路由 / 里程碑：apps/docs/页面清单与信息架构.md §3（`:183-323`），
 *   与附录 A（`:436-448`）的条数口径一致：合计 109 页（M1 50 / M2 53 / M3 6），
 *   其中 G-10 为「非独立路由」（`:197`），故可路由条目 108 条。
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

/** 一条路由的元数据（design.md D4 的七项 + 展示用的 `name` 与 `public`） */
export interface RouteEntry {
  /** 页面编号，直接采用 IA 编号（G-01、S-01、M-01、R-01、O-01、D-01） */
  readonly pageId: string
  /** 页面名，逐字取 IA §3（PagePlaceholder 展示用，design.md D8 的必要补充） */
  readonly name: string
  /** 建议路由，逐字取 IA §3；`null` 仅 G-10（IA:197「非独立路由」） */
  readonly path: string | null
  readonly scope: RouteScopeKey
  /** 进入该路由所需的角色集合；空数组 = 全员、只判登录（共享能力域与消费端） */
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
    scope: seed.scope,
    requiredRoles: REQUIRED_ROLES_BY_SCOPE[seed.scope],
    milestone: seed.milestone,
    assistantWhitelist: seed.assistantWhitelist ?? false,
    nav: seed.nav ?? null,
    public: seed.public ?? false,
  }
}

/**
 * 侧边导航条目：分组名与条目名同取 §4.2 的白话分组名。
 * 每个白话分组在 IA §4.2 只对应一个代表页（能力分组 → 落地页），故一组一条、`label` 即分组名。
 */
function navOf(group: string, order: number): RouteNav {
  return { group, label: group, order }
}

/**
 * 注册表全量条目：109 条，顺序按 IA §3 的编号顺序（G → S → M → R → O → D）。
 * 逐条字段（页面名 / 建议路由 / 里程碑）与 IA §3 逐字一致，由 `registry.test.ts` 的
 * 「逐条与 IA §3 对齐」用例锁定；改动任一条必须先改 IA 原文。
 */
export const ROUTE_REGISTRY: readonly RouteEntry[] = [
  // ── 3.1 全局公共区（IA:184-198，11 条）──────────────────────────────────────────
  defineRoute({ pageId: 'G-01', name: '登录 / 注册', path: '/auth/login', scope: 'consumer', milestone: 'M1', public: true }),
  defineRoute({ pageId: 'G-02', name: '实名认证（回传确认）', path: '/auth/realname', scope: 'consumer', milestone: 'M1', public: true }),
  defineRoute({ pageId: 'G-03', name: '首页（消费工作台·角色化落地）', path: '/', scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-04', name: '平台费率/抽成公开公示页', path: '/me/fee-disclosure', scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-05', name: '消息/通知中心', path: '/me/notifications', scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-06', name: '个人中心·账号与安全', path: '/me/account', scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-07', name: '个人中心·钱包与流水', path: '/me/wallet', scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-08', name: '个人中心·画像管理（四权）', path: '/me/profile', scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-09', name: '个人中心·存证与出证', path: '/me/evidence', scope: 'consumer', milestone: 'M1' }),
  // IA:197「非独立路由」：助手是右侧常驻侧边组件，占独立路由会与主内容抢层级，故 path 为空
  defineRoute({ pageId: 'G-10', name: '助手「问一问」（右侧侧边）', path: null, scope: 'consumer', milestone: 'M1' }),
  defineRoute({ pageId: 'G-11', name: '我的消费券', path: '/me/coupons', scope: 'consumer', milestone: 'M2' }),

  // ── 3.2 共享能力域（IA:200-234，31 条；不加端前缀、不施加角色守卫）──────────────
  defineRoute({ pageId: 'S-01', name: '商户搜索/列表', path: '/shops', scope: 'shared', milestone: 'M1', nav: navOf('找好店', 1) }),
  defineRoute({ pageId: 'S-02', name: '一店一档档案公开页', path: '/shops/:id', scope: 'shared', milestone: 'M1', assistantWhitelist: true }),
  defineRoute({ pageId: 'S-03', name: '价目表（价格公示）', path: '/shops/:id/prices', scope: 'shared', milestone: 'M1' }),
  defineRoute({ pageId: 'S-04', name: '红黑榜公示', path: '/rankings', scope: 'shared', milestone: 'M1' }),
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

  // ── 3.3 经营能力域（IA:236-279，40 条；入口页 /workspace + 能力页 /manage/*）────
  defineRoute({ pageId: 'M-01', name: '经营工作台', path: '/workspace', scope: 'manage', milestone: 'M1', nav: navOf('经营工作台', 8) }),
  defineRoute({ pageId: 'M-02', name: '商户入驻', path: '/manage/onboard', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-03', name: '我的店铺/档案维护', path: '/manage/shop', scope: 'manage', milestone: 'M1', nav: navOf('我的店铺', 9) }),
  defineRoute({ pageId: 'M-04', name: '证照上传 / OCR 预审', path: '/manage/certificates', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-05', name: '价目表维护', path: '/manage/price-list', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-06', name: '禁入承诺标注', path: '/manage/commitment', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-07', name: '我的信用分/申诉', path: '/manage/credit', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-08', name: '入职登记（防童工核验）', path: '/manage/employments/new', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-09', name: '用工/考勤管理（含打卡）', path: '/manage/employments', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-10', name: '工资代付', path: '/manage/payroll', scope: 'manage', milestone: 'M1', assistantWhitelist: true, nav: navOf('发工资', 14) }),
  defineRoute({ pageId: 'M-11', name: '零工结算', path: '/manage/payroll/gig', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-12', name: '投诉处理', path: '/manage/complaints', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-13', name: '差评申诉', path: '/manage/appeals', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-14', name: '货源发布', path: '/manage/freight/publish', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-15', name: '运单列表', path: '/manage/freight/orders', scope: 'manage', milestone: 'M2', nav: navOf('物流', 15) }),
  defineRoute({ pageId: 'M-16', name: '接单大厅（司机）', path: '/manage/freight/hall', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-17', name: '运费结算', path: '/manage/freight/settlement', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-18', name: '供应商入驻/资质核验', path: '/manage/supplier/onboard', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-19', name: '供应商信用档案', path: '/manage/supplier/credit', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-20', name: '批次管理/溯源码生成', path: '/manage/batches', scope: 'manage', milestone: 'M1', nav: navOf('批次溯源', 11) }),
  defineRoute({ pageId: 'M-21', name: '环节上报', path: '/manage/batches/:id', scope: 'manage', milestone: 'M1' }),
  defineRoute({ pageId: 'M-22', name: '商品上架管理', path: '/manage/products', scope: 'manage', milestone: 'M2', nav: navOf('商品上架', 10) }),
  defineRoute({ pageId: 'M-23', name: '采购选品/决策辅助', path: '/manage/purchase', scope: 'manage', milestone: 'M2', nav: navOf('采购', 12) }),
  defineRoute({ pageId: 'M-24', name: '采购单/询价', path: '/manage/purchase/orders', scope: 'manage', milestone: 'M2' }),
  defineRoute({ pageId: 'M-25', name: '订单管理（发货/收款/退货）', path: '/manage/orders', scope: 'manage', milestone: 'M2', nav: navOf('订单结算', 13) }),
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

  // ── 3.4 监管能力域（IA:281-304，20 条；R-08 已删除，并入 R-07）────────────────
  defineRoute({ pageId: 'R-01', name: '监管工作台', path: '/supervise', scope: 'supervise', milestone: 'M1', nav: navOf('监管工作台', 16) }),
  defineRoute({ pageId: 'R-02', name: '全量档案核验', path: '/supervise/archives', scope: 'supervise', milestone: 'M1', nav: navOf('档案核验', 17) }),
  defineRoute({ pageId: 'R-03', name: '证照核验（人工 + OCR）', path: '/supervise/archives/review', scope: 'supervise', milestone: 'M1' }),
  defineRoute({ pageId: 'R-04', name: '信用总览', path: '/supervise/credit', scope: 'supervise', milestone: 'M1' }),
  defineRoute({ pageId: 'R-05', name: '预警看板', path: '/supervise/alerts', scope: 'supervise', milestone: 'M2', assistantWhitelist: true, nav: navOf('预警', 18) }),
  defineRoute({ pageId: 'R-06', name: '分级监管', path: '/supervise/risk-levels', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-07', name: '溯源监控台（含断链预警）', path: '/supervise/trace', scope: 'supervise', milestone: 'M1', nav: navOf('溯源监控', 20) }),
  defineRoute({ pageId: 'R-09', name: '抽检管理/公示', path: '/supervise/inspections', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-10', name: '欠薪预警', path: '/supervise/payroll-alerts', scope: 'supervise', milestone: 'M1' }),
  defineRoute({ pageId: 'R-11', name: '资金流水审计', path: '/supervise/funds', scope: 'supervise', milestone: 'M1', nav: navOf('资金审计', 22) }),
  defineRoute({ pageId: 'R-12', name: '工单分派/升级', path: '/supervise/tickets', scope: 'supervise', milestone: 'M1', assistantWhitelist: true, nav: navOf('工单', 19) }),
  defineRoute({ pageId: 'R-13', name: '工单办结/公示', path: '/supervise/tickets/:id', scope: 'supervise', milestone: 'M1' }),
  defineRoute({ pageId: 'R-14', name: '群众建议审核/答复', path: '/supervise/forum', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-15', name: '运费保障监控', path: '/supervise/freight', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-16', name: '抽成公示核验', path: '/supervise/fee', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-17', name: '建设方回应', path: '/supervise/civic-projects', scope: 'supervise', milestone: 'M3' }),
  defineRoute({ pageId: 'R-18', name: '视觉合规审核工作台', path: '/supervise/ai-review', scope: 'supervise', milestone: 'M2', nav: navOf('视觉审核', 21) }),
  defineRoute({ pageId: 'R-19', name: 'AI 治理/审计', path: '/supervise/ai-governance', scope: 'supervise', milestone: 'M2' }),
  defineRoute({ pageId: 'R-20', name: '存证调取/出证', path: '/supervise/evidence', scope: 'supervise', milestone: 'M1' }),
  defineRoute({ pageId: 'R-21', name: '原材料监督核验', path: '/supervise/materials', scope: 'supervise', milestone: 'M2' }),

  // ── 3.5 运营能力域（IA:306-313，4 条）────────────────────────────────────────
  defineRoute({ pageId: 'O-01', name: '配送运营工作台', path: '/ops', scope: 'ops', milestone: 'M2', assistantWhitelist: true, nav: navOf('运营工作台', 23) }),
  defineRoute({ pageId: 'O-02', name: '配送订单管理', path: '/ops/delivery/orders', scope: 'ops', milestone: 'M2', nav: navOf('配送订单管理', 24) }),
  defineRoute({ pageId: 'O-03', name: '配送调度看板', path: '/ops/delivery/dispatch', scope: 'ops', milestone: 'M2', nav: navOf('调度看板', 25) }),
  defineRoute({ pageId: 'O-04', name: '运力管理（骑手/配送员档案）', path: '/ops/delivery/riders', scope: 'ops', milestone: 'M2', nav: navOf('运力管理', 26) }),

  // ── 3.6 骑手能力域（IA:315-323，3 条）────────────────────────────────────────
  // 骑手场景导航（design.md D7、spec「骑手场景导航可见」）：WORKER 单角色只看到共享分组是缺陷，
  // 故补「骑手工作台」分组的两条出口——D-01 任务列表与 D-03 车辆与资质；详情页 D-02 带 `:id`，不入导航。
  defineRoute({ pageId: 'D-01', name: '骑手工作台', path: '/rider', scope: 'rider', milestone: 'M2', nav: { group: '骑手工作台', label: '任务列表', order: 27 } }),
  defineRoute({ pageId: 'D-02', name: '任务详情与导航', path: '/rider/orders/:id', scope: 'rider', milestone: 'M2' }),
  defineRoute({ pageId: 'D-03', name: '车辆与资质', path: '/rider/profile', scope: 'rider', milestone: 'M2', nav: { group: '骑手工作台', label: '车辆与资质', order: 28 } }),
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
 * 按能力域取路由（只返回可路由条目，`path` 非空）。
 * 消费端与共享能力域共占据根命名空间，但分属两个 capability：消费者落在 `consumer`（含 `/auth/*`、`/me/*`）。
 */
export function routesForScope(scope: RouteScopeKey): readonly RouteEntry[] {
  return ROUTE_REGISTRY.filter((entry) => entry.scope === scope && entry.path !== null)
}

/** 全部可路由条目（`path` 非空；G-10 助手不是独立路由，故不在其中） */
export function routableRoutes(): readonly RouteEntry[] {
  return ROUTE_REGISTRY.filter((entry) => entry.path !== null)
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
 * （`rolesForScope` 是「角色 → 落地路由」反推的旁路，不是守卫的事实源）。
 * consumer / shared 为空数组（语义 = 全员、只判登录，design.md D2）。
 */
export function requiredRolesByScope(scope: RouteScopeKey): readonly Role[] {
  return mergeUniformRoles(
    ROUTE_REGISTRY.filter((entry) => entry.scope === scope),
    scope,
  )
}

/**
 * 登录落地路由：角色 → 落地路由的单一映射（design.md D5，`ROLE_HOME_ROUTE`）。
 * 不做「角色 → 前缀」反推：经营端落在入口页 `/workspace` 而不是 `/manage`。
 */
export function loginLandingRoute(role: Role): string {
  return ROLE_HOME_ROUTE[role]
}

/**
 * 当前角色集合能否进入某能力域（spec「角色判定基于角色集合，一人多角色可跨场景」）。
 * - consumer / shared：只判登录（`roles` 非空即放行），MUST NOT 施加角色限定（design.md D2）；
 * - 其余能力域：角色集合中存在任一角色其落地路由落在该前缀即放行（`scopeOfRole` 反推，不另建映射）。
 */
export function canEnterScope(roles: readonly Role[], scope: RouteScopeKey): boolean {
  const prefix = SCOPE_PREFIX[scope]
  if (prefix === null) {
    return roles.length > 0
  }
  return roles.some((role) => scopeOfRole(role) === prefix)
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

/**
 * 侧边导航分组：按 `canEnterScope` 过滤 → 按 `nav.order` 升序 → 按分组首条归并。
 * 单角色用户只看到自己场景的菜单，消费/共享能力全员可见（IA:342「全员可见」、IA:346）。
 */
export function navGroupsFor(roles: readonly Role[]): readonly NavGroup[] {
  const visible = ROUTE_REGISTRY.flatMap((entry) => {
    const nav = entry.nav
    const path = entry.path
    if (nav === null || path === null || !canEnterScope(roles, entry.scope)) {
      return []
    }
    return [{ nav, path, pageId: entry.pageId }]
  }).sort((left, right) => left.nav.order - right.nav.order)

  const groups: { key: string; label: string; items: NavGroupItem[] }[] = []
  for (const item of visible) {
    let group = groups.find((candidate) => candidate.key === item.nav.group)
    if (group === undefined) {
      // 分组键与分组标题都取 `nav.group`：§4.2 的能力分组一组一条时二者相同，
      // 骑手分组一组两条时条目标签是页面名（任务列表 / 车辆与资质），分组标题仍须是「骑手工作台」
      group = { key: item.nav.group, label: item.nav.group, items: [] }
      groups.push(group)
    }
    group.items.push({ key: item.pageId, label: item.nav.label, path: item.path })
  }
  return groups
}

/**
 * 助手 J-02 白名单候选集：注册表中标注「白名单可跳」的页 ∩ 当前用户可进入的页（IA:374）。
 * 按当前角色集合实时计算，MUST NOT 使用静态全量列表；越权目标在过滤后不可达（IA:374、spec 同名 Scenario）。
 */
export function assistantWhitelistFor(roles: readonly Role[]): readonly RouteEntry[] {
  return ROUTE_REGISTRY.filter(
    (entry) => entry.assistantWhitelist && entry.path !== null && canEnterScope(roles, entry.scope),
  )
}