/**
 * 路由注册表的一致性单测（tasks 2.1 / 2.2 / 2.3）。
 *
 * 期望值来源：`apps/docs/页面清单与信息架构.md` §3（`:183-323`）与附录 A（`:436-448`）、§4.2（`:341-346`）。
 * 下表为**逐条手抄/解析 IA 原文**得到的期望，不从注册表常量反抄——注册表改错时本表保持原文口径，
 * 测试即红（tasks 2.3「任一断言不成立即测试红」）。
 */
import { describe, expect, it } from 'vitest'
import { Role } from '@minsheng/shared'
import {
  INFRA_ROUTES,
  NAV_GROUPS,
  ROUTE_REGISTRY,
  assistantWhitelistFor,
  canEnterScope,
  isRoutableEntry,
  loginLandingRoute,
  mergeUniformRoles,
  navGroupsFor,
  outOfScopeRoute,
  requiredRolesByScope,
  routableRoutes,
  routesForScope,
} from './registry'
import type { RouteDelivery, RouteEntry, RouteScopeKey } from './registry'

/**
 * IA §3 全量清单逐条期望：`[页面编号, 页面名, 建议路由, 里程碑]`。
 * 109 行（G-10 的建议路由栏原文为「非独立路由」，故记 `null`）+ D31 新增的 M-41 / R-22 两行（design.md D3），
 * 共 111 行；新增两行的页面名与路由取 D31 口径（`docs/adr/03-裁剪说明.md` §3.1.2「秒杀活动配置」「红黑榜管理」）。
 */
const IA_SECTION_3: readonly (readonly [string, string, string | null, string])[] = [
  ['G-01', '登录 / 注册', '/auth/login', 'M1'],
  ['G-02', '实名认证（回传确认）', '/auth/realname', 'M1'],
  ['G-03', '首页（消费工作台·角色化落地）', '/', 'M1'],
  ['G-04', '平台费率/抽成公开公示页', '/me/fee-disclosure', 'M1'],
  ['G-05', '消息/通知中心', '/me/notifications', 'M1'],
  ['G-06', '个人中心·账号与安全', '/me/account', 'M1'],
  ['G-07', '个人中心·钱包与流水', '/me/wallet', 'M1'],
  ['G-08', '个人中心·画像管理（四权）', '/me/profile', 'M1'],
  ['G-09', '个人中心·存证与出证', '/me/evidence', 'M1'],
  ['G-10', '助手「问一问」（右侧侧边）', null, 'M1'],
  ['G-11', '我的消费券', '/me/coupons', 'M2'],
  ['S-01', '商户搜索/列表', '/shops', 'M1'],
  ['S-02', '一店一档档案公开页', '/shops/:id', 'M1'],
  ['S-03', '价目表（价格公示）', '/shops/:id/prices', 'M1'],
  ['S-04', '红黑榜公示', '/rankings', 'M1'],
  ['S-05', '人员履历（一人一档）', '/persons/:id', 'M1'],
  ['S-06', '扫码验真/溯源结果页', '/trace/:code', 'M1'],
  ['S-07', '抽检结果公示', '/inspections', 'M2'],
  ['S-08', '店铺直播/后厨直播/报价单', '/shops/:id/live', 'M2'],
  ['S-09', '发起投诉', '/complaints/new', 'M1'],
  ['S-10', '我的投诉/进度', '/complaints', 'M1'],
  ['S-11', '投诉详情', '/complaints/:id', 'M1'],
  ['S-12', '群众诉求（热线）提交', '/appeals/new', 'M1'],
  ['S-13', '我的诉求/进度（含讨论区）', '/appeals', 'M1'],
  ['S-14', '群众建议论坛', '/forum', 'M2'],
  ['S-15', '民生项目列表', '/civic-projects', 'M3'],
  ['S-16', '民生项目详情/提意见', '/civic-projects/:id', 'M3'],
  ['S-17', '选品广场首页', '/market', 'M2'],
  ['S-18', '商品详情页', '/market/products/:id', 'M2'],
  ['S-19', '供应商主页', '/suppliers/:id', 'M2'],
  ['S-20', '购物车/结算（B2C 延伸）', '/cart', 'M2'],
  ['S-21', '我的订单（采购/消费）', '/orders', 'M2'],
  ['S-22', '招工求职（求职者）', '/jobs', 'M2'],
  ['S-23', '优质小店榜单', '/recommend', 'M3'],
  ['S-24', '行业圈层论坛', '/circles', 'M3'],
  ['S-25', '我的工资流水', '/me/payroll', 'M1'],
  ['S-26', '直播列表', '/live', 'M2'],
  ['S-27', '直播详情', '/live/:id', 'M2'],
  ['S-28', '上门服务预约', '/home-services', 'M2'],
  ['S-29', '配送下单（地址定位选点）', '/delivery/checkout', 'M2'],
  ['S-30', '我的配送订单', '/delivery/orders', 'M2'],
  ['S-31', '配送订单详情', '/delivery/orders/:id', 'M2'],
  ['M-01', '经营工作台', '/workspace', 'M1'],
  ['M-02', '商户入驻', '/manage/onboard', 'M1'],
  ['M-03', '我的店铺/档案维护', '/manage/shop', 'M1'],
  ['M-04', '证照上传 / OCR 预审', '/manage/certificates', 'M1'],
  ['M-05', '价目表维护', '/manage/price-list', 'M1'],
  ['M-06', '禁入承诺标注', '/manage/commitment', 'M1'],
  ['M-07', '我的信用分/申诉', '/manage/credit', 'M1'],
  ['M-08', '入职登记（防童工核验）', '/manage/employments/new', 'M1'],
  ['M-09', '用工/考勤管理（含打卡）', '/manage/employments', 'M1'],
  ['M-10', '工资代付', '/manage/payroll', 'M1'],
  ['M-11', '零工结算', '/manage/payroll/gig', 'M2'],
  ['M-12', '投诉处理', '/manage/complaints', 'M1'],
  ['M-13', '差评申诉', '/manage/appeals', 'M2'],
  ['M-14', '货源发布', '/manage/freight/publish', 'M2'],
  ['M-15', '运单列表', '/manage/freight/orders', 'M2'],
  ['M-16', '接单大厅（司机）', '/manage/freight/hall', 'M2'],
  ['M-17', '运费结算', '/manage/freight/settlement', 'M2'],
  ['M-18', '供应商入驻/资质核验', '/manage/supplier/onboard', 'M1'],
  ['M-19', '供应商信用档案', '/manage/supplier/credit', 'M1'],
  ['M-20', '批次管理/溯源码生成', '/manage/batches', 'M1'],
  ['M-21', '环节上报', '/manage/batches/:id', 'M1'],
  ['M-22', '商品上架管理', '/manage/products', 'M2'],
  ['M-23', '采购选品/决策辅助', '/manage/purchase', 'M2'],
  ['M-24', '采购单/询价', '/manage/purchase/orders', 'M2'],
  ['M-25', '订单管理（发货/收款/退货）', '/manage/orders', 'M2'],
  ['M-26', '分账结算台账', '/manage/settlement', 'M2'],
  ['M-27', '餐厨垃圾登记', '/manage/waste', 'M3'],
  ['M-28', '收款绑定', '/manage/wallet/bind', 'M1'],
  ['M-29', '招工发布（雇主）', '/manage/jobs', 'M2'],
  ['M-30', '劳务信用与互评', '/manage/labor-credit', 'M1'],
  ['M-31', '司机信用档案', '/manage/freight/drivers/:id', 'M2'],
  ['M-32', '争议仲裁', '/manage/disputes/:id', 'M2'],
  ['M-33', '原材料拍照上报', '/manage/materials', 'M1'],
  ['M-34', '进货/原材料选品', '/manage/purchase/materials', 'M2'],
  ['M-35', '店铺动态发布', '/manage/posts', 'M2'],
  ['M-36', '消费券核销', '/manage/coupons', 'M2'],
  ['M-37', '直播开播', '/manage/live', 'M2'],
  ['M-38', '上门服务接单', '/manage/home-services', 'M2'],
  ['M-39', '运单详情（实时位置）', '/manage/freight/orders/:id', 'M2'],
  ['M-40', '配送订单管理（接单/备货/出餐）', '/manage/delivery/orders', 'M2'],
  ['M-41', '秒杀活动配置', '/manage/seckill', 'M2'],
  ['R-01', '监管工作台', '/supervise', 'M1'],
  ['R-02', '全量档案核验', '/supervise/archives', 'M1'],
  ['R-03', '证照核验（人工 + OCR）', '/supervise/archives/review', 'M1'],
  ['R-04', '信用总览', '/supervise/credit', 'M1'],
  ['R-05', '预警看板', '/supervise/alerts', 'M2'],
  ['R-06', '分级监管', '/supervise/risk-levels', 'M2'],
  ['R-07', '溯源监控台（含断链预警）', '/supervise/trace', 'M1'],
  ['R-09', '抽检管理/公示', '/supervise/inspections', 'M2'],
  ['R-10', '欠薪预警', '/supervise/payroll-alerts', 'M1'],
  ['R-11', '资金流水审计', '/supervise/funds', 'M1'],
  ['R-12', '工单分派/升级', '/supervise/tickets', 'M1'],
  ['R-13', '工单办结/公示', '/supervise/tickets/:id', 'M1'],
  ['R-14', '群众建议审核/答复', '/supervise/forum', 'M2'],
  ['R-15', '运费保障监控', '/supervise/freight', 'M2'],
  ['R-16', '抽成公示核验', '/supervise/fee', 'M2'],
  ['R-17', '建设方回应', '/supervise/civic-projects', 'M3'],
  ['R-18', '视觉合规审核工作台', '/supervise/ai-review', 'M2'],
  ['R-19', 'AI 治理/审计', '/supervise/ai-governance', 'M2'],
  ['R-20', '存证调取/出证', '/supervise/evidence', 'M1'],
  ['R-21', '原材料监督核验', '/supervise/materials', 'M2'],
  ['R-22', '红黑榜管理', '/supervise/rankings', 'M2'],
  ['R-23', '商品上架审核', '/supervise/items/review', 'M2'],
  ['O-01', '配送运营工作台', '/ops', 'M2'],
  ['O-02', '配送订单管理', '/ops/delivery/orders', 'M2'],
  ['O-03', '配送调度看板', '/ops/delivery/dispatch', 'M2'],
  ['O-04', '运力管理（骑手/配送员档案）', '/ops/delivery/riders', 'M2'],
  ['D-01', '骑手工作台', '/rider', 'M2'],
  ['D-02', '任务详情与导航', '/rider/orders/:id', 'M2'],
  ['D-03', '车辆与资质', '/rider/profile', 'M2'],
]

/**
 * 交付归属的逐条期望（design.md D1、D31），按注册表顺序列出全部**非** `out-of-scope` 条目：
 * - `base` 5 条 = `docs/adr/03-裁剪说明.md` §3.1.1 保留的 5 个既有页面资产
 *   （HomePage `/` → G-03、LoginPage `/login` → G-01、ShopsPage `/shops` → S-01、
 *   ShopDetailPage `/shops/:id` → S-02、RankingsPage `/rankings` → S-04）；
 * - `in-scope` 13 条 = D31 的 13 页逐条对齐注册表后的落位，另加 R-01 监管工作台
 *   （spec「演示身份可回填且不绕过守卫」要求监管身份落地监管工作台，而 R-01 不在 ADR §3.1.2 的 4 条监管页里）；
 *   G-08 画像管理（add-profile-management-page 任务 1.2）由非 PC 承载改为 PC 主线，是消费端的唯一在册页面；
 *   D31 公共组的「异常页（403/404/无权限）」在注册表中没有条目，故无对应行。
 *
 * 其余 93 条一律 `out-of-scope`。手工逐条抄表（不从注册表反抄），归属漂移时测试即红。
 */
const DELIVERED_ENTRIES: ReadonlyArray<readonly [string, RouteDelivery]> = [
  ['G-01', 'base'],
  ['G-03', 'base'],
  ['G-08', 'in-scope'],
  ['G-10', 'in-scope'],
  ['S-01', 'base'],
  ['S-02', 'base'],
  ['S-04', 'base'],
  ['M-01', 'in-scope'],
  ['M-02', 'in-scope'],
  ['M-03', 'in-scope'],
  ['M-04', 'in-scope'],
  ['M-22', 'in-scope'],
  ['M-25', 'in-scope'],
  ['M-41', 'in-scope'],
  ['R-01', 'in-scope'],
  ['R-02', 'in-scope'],
  ['R-03', 'in-scope'],
  ['R-04', 'in-scope'],
  ['R-11', 'in-scope'],
  ['R-22', 'in-scope'],
  ['R-23', 'in-scope'],
]

/** 全部交付归属取值（三态齐全，供集合断言用） */
const DELIVERY_VALUES: readonly RouteDelivery[] = ['in-scope', 'base', 'out-of-scope']

/** IA §4.2 的白话能力分组，逐字照抄（`:341-346`），顺序即侧边导航的分组顺序 */
const IA_SECTION_4_2_GROUPS: readonly (readonly [string, readonly string[]])[] = [
  ['消费/共享能力', ['找好店', '查真伪', '投诉', '热线', '放心进货', '招工求职', '优质小店']],
  [
    '经营能力',
    ['经营工作台', '我的店铺', '商品上架', '批次溯源', '采购', '订单结算', '发工资', '物流'],
  ],
  ['监管能力', ['监管工作台', '档案核验', '预警', '工单', '溯源监控', '视觉审核', '资金审计']],
  ['运营能力', ['运营工作台', '配送订单管理', '调度看板', '运力管理']],
]

/**
 * 骑手分组：IA §4.2（`:341-346`）只登记消费/共享、经营、监管、运营四类，**没有**骑手一行；
 * 该分组由本变更按 spec「骑手场景导航可见」与 design.md D7 补入（补 D-01/D-03，D-02 详情页不入导航）。
 * 分组名逐字取 design.md D7 的「骑手工作台」，条目标签取 IA §3.6 的页面名。
 */
const RIDER_NAV_GROUP = '骑手工作台'

/** 骑手分组的两条登记：`[页面编号, 条目标签, order]`（order 接在既有分组的 1..19 之后） */
const RIDER_NAV_ENTRIES: ReadonlyArray<readonly [string, string, number]> = [
  ['D-01', '任务列表', 20],
  ['D-03', '车辆与资质', 21],
]

/**
 * 后台四组（tasks 3.1、裁决 R7/R8）：分组名 → 组内条目编号（数组顺序即组内顺序）。
 * 公共组当前没有 PC 主线可导航条目，故不在数据里出现（空分组不渲染）。
 */
const BACKOFFICE_NAV_GROUPS: ReadonlyArray<readonly [string, readonly string[]]> = [
  ['工作台', ['M-01', 'R-01']],
  ['经营', ['M-02', 'M-22', 'M-25', 'M-41', 'M-03', 'M-04']],
  ['监管', ['R-02', 'R-03', 'R-11', 'R-04', 'R-22', 'R-23']],
]

/** 后台 11 条主线条目的导航登记：`[页面编号, 分组, 条目标签, order]`（order 是 1..32 连续编号的后半段） */
const BACKOFFICE_NAV_ENTRIES: ReadonlyArray<readonly [string, string, string, number]> = [
  ['M-01', '工作台', '经营工作台', 22],
  ['M-02', '经营', '商户入驻', 23],
  ['R-01', '工作台', '监管工作台', 24],
  ['M-22', '经营', '商品上架管理', 25],
  ['M-25', '经营', '订单管理（发货/收款/退货）', 26],
  ['M-41', '经营', '秒杀活动配置', 27],
  ['M-03', '经营', '我的店铺/档案维护', 28],
  ['M-04', '经营', '证照上传 / OCR 预审', 29],
  ['R-02', '监管', '全量档案核验', 30],
  ['R-03', '监管', '证照核验（人工 + OCR）', 31],
  ['R-11', '监管', '资金流水审计', 32],
  ['R-04', '监管', '信用总览', 33],
  ['R-22', '监管', '红黑榜管理', 34],
  ['R-23', '监管', '商品上架审核', 35],
]

/**
 * 既有导航分组名（§4.2 去掉已改为后台四组的 7 个分组，顺序即导航顺序；骑手分组在末位）。
 *
 * trim-pc-to-delivered-scope 任务 2.1：消费端补登「红黑榜」（S-04）与「我的画像」（G-08）两条入口后，
 * 这里多出两个单条分组。注意「查真伪 / 投诉 / 热线 / 放心进货 / 招工求职 / 优质小店」六组
 * 仍保留在**数据面**（对应条目的 `nav` 字段不删，D4），只是交付归属为 `out-of-scope` 而不进侧栏。
 */
const LEGACY_NAV_GROUP_NAMES: readonly string[] = [
  ...IA_SECTION_4_2_GROUPS[0][1],
  '红黑榜',
  '我的画像',
  '批次溯源',
  '采购',
  '发工资',
  '物流',
  '预警',
  '工单',
  '溯源监控',
  '视觉审核',
  ...IA_SECTION_4_2_GROUPS[3][1],
  RIDER_NAV_GROUP,
]

/** 既有导航条目数：22 个单条分组 + 骑手分组 2 条 */
const LEGACY_NAV_ENTRY_COUNT = LEGACY_NAV_GROUP_NAMES.length + 1

/** 全部导航条目数：既有 23 条 + 后台 11 条（含 S-04 / G-08 两条补登，共 34 条 nav 登记） */
const NAV_ENTRY_COUNT = LEGACY_NAV_ENTRY_COUNT + BACKOFFICE_NAV_ENTRIES.length

/** 消费端侧栏的三项（4.4 的验收口径：找好店 / 红黑榜 / 我的画像），`[页面编号, 分组, order]` */
const CONSUMER_NAV_ENTRIES: ReadonlyArray<readonly [string, string, number]> = [
  ['S-01', '找好店', 1],
  ['S-04', '红黑榜', 5],
  ['G-08', '我的画像', 6],
]

/** 1.7 点名验证的 6 条非 PC 承载条目：`nav` 字段保留，但不得进消费端侧栏 */
const OFF_SCOPE_NAV_PAGE_IDS: readonly string[] = ['S-07', 'S-10', 'S-13', 'S-17', 'S-22', 'S-23']

/** 共享能力域（IA §3.2）的点名路由，语义 = 全员可见、只判登录（tasks 2.3） */
const SHARED_ROUTES_WITHOUT_ROLE_GUARD: readonly string[] = [
  '/shops',
  '/shops/:id',
  '/trace/:code',
  '/complaints',
  '/complaints/new',
  '/appeals',
  '/market',
  '/orders',
]

/** 四个角色专属前缀（IA §1.3 的 `/manage/*`、`/supervise/*`、`/ops/*`、`/rider/*`） */
const ROLE_PREFIXES: readonly string[] = ['/manage', '/supervise', '/ops', '/rider']

function entryById(pageId: string): RouteEntry {
  const entry = ROUTE_REGISTRY.find((candidate) => candidate.pageId === pageId)
  if (entry === undefined) {
    throw new Error(`注册表缺少页面 ${pageId}`)
  }
  return entry
}

function pageIdsOf(entries: readonly RouteEntry[]): readonly string[] {
  return entries.map((entry) => entry.pageId)
}

describe('注册表与 IA §3 逐条对齐（tasks 2.1）', () => {
  it('条数口径：共 112 条（109 + D31 两条 + R-23），可路由 20 条，M1 50 / M2 56 / M3 6', () => {
    expect(ROUTE_REGISTRY).toHaveLength(112)
    // 可路由 = 交付归属 ∈ {in-scope, base} 且 path 非空：13 条 in-scope 中 G-10 无独立路由，
    // 故 12 + 5 base = 17（G-08 在 add-profile-management-page 任务 1.2 改为 PC 主线后计入）
    expect(routableRoutes()).toHaveLength(20)
    expect(ROUTE_REGISTRY.filter((entry) => entry.milestone === 'M1')).toHaveLength(50)
    expect(ROUTE_REGISTRY.filter((entry) => entry.milestone === 'M2')).toHaveLength(56)
    expect(ROUTE_REGISTRY.filter((entry) => entry.milestone === 'M3')).toHaveLength(6)
  })

  it('逐条：页面编号、页面名、建议路由、里程碑与 IA §3 逐字一致', () => {
    const actual = ROUTE_REGISTRY.map((entry) => [entry.pageId, entry.name, entry.path, entry.milestone])
    expect(actual).toEqual(IA_SECTION_3)
  })

  it('页面编号唯一，且 R-08 不登记（IA:291「原 R-08 已删除」，并入 R-07）', () => {
    const pageIds = pageIdsOf(ROUTE_REGISTRY)
    expect(new Set(pageIds).size).toBe(pageIds.length)
    expect(pageIds).not.toContain('R-08')
  })

  it('path 唯一；仅 G-10 无独立路由（IA:197「非独立路由」）', () => {
    const paths = ROUTE_REGISTRY.map((entry) => entry.path).filter((path) => path !== null)
    expect(new Set(paths).size).toBe(paths.length)
    expect(ROUTE_REGISTRY.filter((entry) => entry.path === null).map((entry) => entry.pageId)).toEqual([
      'G-10',
    ])
  })

  it('六个能力域条数：consumer 11 / shared 31 / manage 41 / supervise 22 / ops 4 / rider 3', () => {
    const counts = ROUTE_REGISTRY.reduce<Record<string, number>>((accumulated, entry) => {
      accumulated[entry.scope] = (accumulated[entry.scope] ?? 0) + 1
      return accumulated
    }, {})
    expect(counts).toEqual({
      consumer: 11,
      shared: 31,
      manage: 41,
      supervise: 22,
      ops: 4,
      rider: 3,
    })
  })

  it('页面编号段与能力域一一对应（G→consumer、S→shared、M→manage、R→supervise、O→ops、D→rider）', () => {
    const expectedByPrefix: Readonly<Record<string, string>> = {
      G: 'consumer',
      S: 'shared',
      M: 'manage',
      R: 'supervise',
      O: 'ops',
      D: 'rider',
    }
    for (const entry of ROUTE_REGISTRY) {
      expect(entry.scope, `${entry.pageId} 的 scope 归属不符`).toBe(
        expectedByPrefix[entry.pageId.slice(0, 1)],
      )
    }
  })

  it('页面编号的六大段与 IA §3 的编号段一致', () => {
    const prefixes = new Set(ROUTE_REGISTRY.map((entry) => entry.pageId.slice(0, 1)))
    expect([...prefixes].sort()).toEqual(['D', 'G', 'M', 'O', 'R', 'S'])
  })
})

describe('交付归属（tasks 1.1、design.md D1、spec「注册表条目声明交付归属」）', () => {
  it('逐条：21 条非 out-of-scope 的归属与 D31 一致，其余 91 条一律 out-of-scope', () => {
    const delivered = ROUTE_REGISTRY.filter((entry) => entry.delivery !== 'out-of-scope').map(
      (entry) => [entry.pageId, entry.delivery],
    )
    expect(delivered).toEqual(DELIVERED_ENTRIES)

    const deliveredIds = new Set(DELIVERED_ENTRIES.map(([pageId]) => pageId))
    for (const entry of ROUTE_REGISTRY) {
      if (!deliveredIds.has(entry.pageId)) {
        expect(entry.delivery, `${entry.pageId} 应为「非 PC 承载」`).toBe('out-of-scope')
      }
    }
  })

  it('三态计数：in-scope 16 / base 5 / out-of-scope 91，取值只有三种', () => {
    const counts = ROUTE_REGISTRY.reduce<Record<string, number>>((accumulated, entry) => {
      accumulated[entry.delivery] = (accumulated[entry.delivery] ?? 0) + 1
      return accumulated
    }, {})
    expect(counts).toEqual({ 'in-scope': 16, base: 5, 'out-of-scope': 91 })
    for (const entry of ROUTE_REGISTRY) {
      expect(DELIVERY_VALUES, `${entry.pageId} 的交付归属越界`).toContain(entry.delivery)
    }
  })

  it('场景「非 PC 承载的条目不挂路由」：in-scope / base 之外一律不进可路由集合', () => {
    const routableIds = new Set(routableRoutes().map((entry) => entry.pageId))
    const outOfScope = ROUTE_REGISTRY.filter((entry) => entry.delivery === 'out-of-scope')
    expect(outOfScope).toHaveLength(91)
    for (const entry of outOfScope) {
      expect(routableIds.has(entry.pageId), `${entry.pageId} 不应进入路由树`).toBe(false)
    }
    // 点名：/market（S-17 选品广场）是非 PC 承载，可路由集合里没有它，但路由可达性结论只来自 delivery
    expect(entryById('S-17').path).toBe('/market')
    expect(routableRoutes().some((entry) => entry.path === '/market')).toBe(false)
    // 反向：PC 承载的条目都在可路由集合里（G-10 除外，它没有独立路由）
    for (const [pageId, delivery] of DELIVERED_ENTRIES) {
      if (pageId === 'G-10') {
        expect(entryById(pageId).path).toBeNull()
        continue
      }
      expect(routableIds.has(pageId), `${pageId}（${delivery}）应可路由`).toBe(true)
    }
  })

  it('场景「调整归属不改路由文件」：可达性只由 delivery 一个字段派生', () => {
    const market = entryById('S-17')
    expect(isRoutableEntry(market)).toBe(false)
    // 把归属从「非 PC 承载」改成「PC 主线」——可达性随之改变，无需另建清单
    expect(isRoutableEntry({ ...market, delivery: 'in-scope' })).toBe(true)
    // 反过来把底座条目改成非 PC 承载，可达性同样随之关闭
    expect(isRoutableEntry(entryById('S-01'))).toBe(true)
    expect(isRoutableEntry({ ...entryById('S-01'), delivery: 'out-of-scope' })).toBe(false)
  })
})

describe('选择器：outOfScopeRoute（design.md D2、spec「非 PC 承载路径呈现承载说明」）', () => {
  it('按 path 精确命中非 PC 承载条目', () => {
    expect(outOfScopeRoute('/market')?.pageId).toBe('S-17')
    expect(outOfScopeRoute('/manage/onboard')).toBeUndefined()
    expect(outOfScopeRoute('/supervise/tickets')?.pageId).toBe('R-12')
    expect(outOfScopeRoute('/rider')?.pageId).toBe('D-01')
  })

  it('已登记 out-of-scope 动态模板的实例路径同样命中（复用 registered.ts 的模板匹配，GAP 5）', () => {
    // 真实存在的 out-of-scope 动态模板：M-21 /manage/batches/:id、S-18 /market/products/:id
    expect(outOfScopeRoute('/manage/batches/b_1')?.pageId).toBe('M-21')
    expect(outOfScopeRoute('/market/products/p_1')?.pageId).toBe('S-18')
    // 尾斜杠按 registered.ts 既有 normalizePlatformPath 归一后命中（不是本函数新增的归一化）
    expect(outOfScopeRoute('/market/')?.pageId).toBe('S-17')
  })

  it('PC 承载条目与完全未登记的路径一律 undefined（不得误报「由小程序承载」）', () => {
    for (const path of [
      '/',
      '/shops',
      '/shops/:id',
      '/rankings',
      '/auth/login',
      '/workspace',
      '/supervise',
      '/manage/seckill',
      '/supervise/rankings',
    ]) {
      expect(outOfScopeRoute(path), `${path} 是 PC 承载条目`).toBeUndefined()
    }
    for (const path of ['/no-such-page', '/shops/s_1', '']) {
      expect(outOfScopeRoute(path), `${path} 不应命中任何非 PC 承载条目`).toBeUndefined()
    }
    // 动态段只匹配单个路径段：更深的未登记路径不得因前缀相同命中
    expect(outOfScopeRoute('/manage/batches/b_1/reviews')).toBeUndefined()
  })
})

describe('基础设施路由登记（design.md D2、spec「唯一路径清单与基础设施路由」）', () => {
  it('恰登记 /login（alias）与 /supervise/data-demo（demo）两条', () => {
    expect(INFRA_ROUTES).toEqual([
      { path: '/login', kind: 'alias' },
      { path: '/supervise/data-demo', kind: 'demo' },
    ])
  })

  it('基础设施路径唯一，且都是绝对路径（兜底段 * 不算路径）', () => {
    const paths = INFRA_ROUTES.map((route) => route.path)
    expect(new Set(paths).size).toBe(paths.length)
    for (const path of paths) {
      expect(path.startsWith('/')).toBe(true)
      expect(path).not.toBe('*')
    }
  })

  it('kind 只允许 alias / demo', () => {
    for (const route of INFRA_ROUTES) {
      expect(['alias', 'demo']).toContain(route.kind)
    }
  })

  it('与页面条目的 path 不重复（基础设施路由不得混进 111 条页面清单）', () => {
    const pagePaths = new Set(
      ROUTE_REGISTRY.flatMap((entry) => (entry.path === null ? [] : [entry.path])),
    )
    for (const route of INFRA_ROUTES) {
      expect(pagePaths.has(route.path), `${route.path} 与页面条目重复`).toBe(false)
    }
    expect(pagePaths.has('/login')).toBe(false)
    expect(pagePaths.has('/supervise/data-demo')).toBe(false)
  })
})

describe('scope 与 path 前缀自洽（tasks 2.3）', () => {
  it('manage 必以 /manage/ 开头或等于 /workspace（入口页与能力域前缀并存）', () => {
    for (const entry of ROUTE_REGISTRY.filter((candidate) => candidate.scope === 'manage')) {
      const path = entry.path
      expect(path).not.toBeNull()
      expect(path === '/workspace' || (path ?? '').startsWith('/manage/')).toBe(true)
    }
    expect(entryById('M-01').path).toBe('/workspace')
  })

  it('supervise / ops / rider 必以各自前缀开头或等于前缀本身', () => {
    for (const scope of ['supervise', 'ops', 'rider'] as const) {
      const prefix = `/${scope}`
      for (const entry of ROUTE_REGISTRY.filter((candidate) => candidate.scope === scope)) {
        const path = entry.path ?? ''
        expect(path === prefix || path.startsWith(`${prefix}/`)).toBe(true)
      }
    }
  })

  it('consumer 位于根命名空间的 / 、/auth/*、/me/*', () => {
    for (const entry of ROUTE_REGISTRY.filter(
      (candidate) => candidate.scope === 'consumer' && candidate.path !== null,
    )) {
      const path = entry.path ?? ''
      expect(path === '/' || path.startsWith('/auth/') || path.startsWith('/me/')).toBe(true)
    }
  })

  it('shared 位于根命名空间，不落任何角色前缀', () => {
    for (const entry of ROUTE_REGISTRY.filter(
      (candidate) => candidate.scope === 'shared' && candidate.path !== null,
    )) {
      const path = entry.path ?? ''
      expect(path.startsWith('/')).toBe(true)
      for (const prefix of ROLE_PREFIXES) {
        expect(path === prefix || path.startsWith(`${prefix}/`)).toBe(false)
      }
      // S-25 我的工资流水在 /me/payroll（IA:228 归 3.2 共享能力域），故不排除 /me/*
      expect(path === '/workspace').toBe(false)
    }
  })

  it('G-01 与 G-02 免登录，其余条目均需登录', () => {
    const publicIds = ROUTE_REGISTRY.filter((entry) => entry.public).map((entry) => entry.pageId)
    expect(publicIds).toEqual(['G-01', 'G-02'])
  })
})

describe('共享能力域不施加角色守卫（design.md D2、spec「共享能力域不加端前缀且不施加角色守卫」）', () => {
  it('IA 点名的共享路由 requiredRoles 为空（语义 = 全员、只判登录）', () => {
    for (const path of SHARED_ROUTES_WITHOUT_ROLE_GUARD) {
      const entry = ROUTE_REGISTRY.find((candidate) => candidate.path === path)
      expect(entry, `共享路由 ${path} 未登记`).toBeDefined()
      expect(entry?.requiredRoles).toEqual([])
    }
  })

  it('除 G-08 外，consumer 与 shared 条目的 requiredRoles 为空（语义 = 全员、只判登录）', () => {
    for (const entry of ROUTE_REGISTRY) {
      if (entry.scope === 'consumer' || entry.scope === 'shared') {
        // G-08 是根命名空间唯一的逐条目角色覆盖，由下一条用例单独锁定
        if (entry.pageId === 'G-08') continue
        expect(entry.requiredRoles, `${entry.pageId} 不得施加角色守卫`).toEqual([])
      }
    }
  })

  it('根命名空间唯一的角色限定：G-08 声明 [CONSUMER]，不波及其它 consumer / shared 条目', () => {
    // spec「页面准入与路由」：画像管理页 MUST 受消费端角色守卫；design.md D8 同向。
    expect(entryById('G-08').requiredRoles).toEqual([Role.CONSUMER])
    // 例外只此一条：其余根命名空间条目 MUST NOT 因本次改动获得角色限定
    const overridden = ROUTE_REGISTRY.filter(
      (entry) =>
        (entry.scope === 'consumer' || entry.scope === 'shared') && entry.requiredRoles.length > 0,
    ).map((entry) => entry.pageId)
    expect(overridden).toEqual(['G-08'])
    // 角色专属域不受影响：仍按能力域派生
    expect(entryById('M-22').requiredRoles).toEqual([Role.MERCHANT, Role.SUPPLIER])
  })

  it('角色专属域按能力域派生：manage = 商户 + 供应商，supervise / ops / rider 各一个角色', () => {
    expect(entryById('M-01').requiredRoles).toEqual([Role.MERCHANT, Role.SUPPLIER])
    expect(entryById('R-01').requiredRoles).toEqual([Role.REGULATOR])
    expect(entryById('O-01').requiredRoles).toEqual([Role.OPERATOR])
    expect(entryById('D-01').requiredRoles).toEqual([Role.WORKER])
  })
})

describe('守卫角色由条目派生：requiredRolesByScope（tasks 2.2、spec「守卫消费条目角色声明」）', () => {
  /** 六个能力域键（注册表 scope 的全集）；断言按此顺序逐域检查 */
  const SCOPES: readonly RouteScopeKey[] = [
    'consumer',
    'shared',
    'manage',
    'supervise',
    'ops',
    'rider',
  ]

  /** design.md D4 的期望集合：经营端两个角色，监管/运营/骑手各一个，消费/共享为空 */
  const EXPECTED_BY_SCOPE: Readonly<Record<RouteScopeKey, readonly Role[]>> = {
    consumer: [],
    shared: [],
    manage: [Role.MERCHANT, Role.SUPPLIER],
    supervise: [Role.REGULATOR],
    ops: [Role.OPERATOR],
    rider: [Role.WORKER],
  }

  /** 根命名空间的作用域键：没有前缀树，守卫按条目挂，scope 级集合恒为空（G-08 的覆盖不参与派生） */
  const ROOT_SCOPES: readonly RouteScopeKey[] = ['consumer', 'shared']

  it('六个能力域的角色集合与 design.md D4 一致（根命名空间恒为空集合）', () => {
    for (const scope of SCOPES) {
      expect(requiredRolesByScope(scope), `${scope} 的角色集合与 design.md D4 不符`).toEqual(
        EXPECTED_BY_SCOPE[scope],
      )
      // 根命名空间的空集合不因逐条目覆盖而改变：G-08 由 router 按条目单独挂守卫
      if (ROOT_SCOPES.includes(scope)) {
        expect(requiredRolesByScope(scope)).toEqual([])
      }
    }
  })

  it('角色专属域内逐条 requiredRoles 与该域派生集合相同（根命名空间允许唯一的 G-08 覆盖）', () => {
    for (const scope of SCOPES) {
      const derived = requiredRolesByScope(scope)
      const entries = ROUTE_REGISTRY.filter((entry) => entry.scope === scope)
      expect(entries.length, `${scope} 下没有任何条目`).toBeGreaterThan(0)
      for (const entry of entries) {
        if (entry.pageId === 'G-08') {
          expect(entry.requiredRoles).toEqual([Role.CONSUMER])
          continue
        }
        expect(entry.requiredRoles, `${entry.pageId} 的角色集合与该能力域其余条目不一致`).toEqual(
          derived,
        )
      }
    }
  })

  it('同一 scope 的条目角色集合唯一（根命名空间仅 G-08 一条覆盖）', () => {
    for (const scope of SCOPES) {
      const keys = new Set(
        ROUTE_REGISTRY.filter((entry) => entry.scope === scope).map((entry) =>
          [...entry.requiredRoles].sort().join(','),
        ),
      )
      if (ROOT_SCOPES.includes(scope)) {
        // 根命名空间按条目判定：consumer 恰有两个取值（空集合 + G-08 的 [CONSUMER]），
        // shared 仍只有空集合；用取值锁定，多出一个覆盖就会红。
        expect([...keys].sort()).toEqual(scope === 'consumer' ? ['', 'CONSUMER'] : [''])
        continue
      }
      expect(keys.size, `${scope} 内出现了多个角色集合`).toBe(1)
    }
  })

  /** 手工构造一条条目：只关心 scope 与 requiredRoles，其余字段取最小合法值 */
  function fixtureEntry(
    pageId: string,
    scope: RouteScopeKey,
    requiredRoles: readonly Role[],
  ): RouteEntry {
    return {
      pageId,
      name: pageId,
      path: `/${pageId}`,
      delivery: 'out-of-scope',
      scope,
      requiredRoles,
      milestone: 'M1',
      assistantWhitelist: false,
      nav: null,
      public: false,
    }
  }

  it('异构条目：同 scope 角色集合不一致时抛错，消息含 scope 与两个集合', () => {
    // 真实注册表经 defineRoute 统一从 REQUIRED_ROLES_BY_SCOPE 派生，恒一致；
    // 「不一致即抛错」只能用手工异构条目证明该分支可达（tasks 2.2 验证口径）
    const entries = [
      fixtureEntry('T-01', 'manage', [Role.MERCHANT]),
      fixtureEntry('T-02', 'manage', [Role.MERCHANT, Role.SUPPLIER]),
    ]

    expect(() => mergeUniformRoles(entries, 'manage')).toThrow(
      /^能力域 manage 的 requiredRoles 不一致：T-01 声明 \[MERCHANT\]，T-02 声明 \[MERCHANT,SUPPLIER\]/,
    )
  })

  it('集合比较与角色顺序无关：同一集合的不同顺序不算不一致', () => {
    const entries = [
      fixtureEntry('T-03', 'manage', [Role.MERCHANT, Role.SUPPLIER]),
      fixtureEntry('T-04', 'manage', [Role.SUPPLIER, Role.MERCHANT]),
    ]

    expect(mergeUniformRoles(entries, 'manage')).toEqual([Role.MERCHANT, Role.SUPPLIER])
  })

  it('空条目集合返回空角色集合', () => {
    expect(mergeUniformRoles([], 'rider')).toEqual([])
  })
})

describe('助手白名单登记（IA:374「标注白名单可跳的页面」+ 裁决 R9）', () => {
  it('12 条标注可跳：原有 6 条保留字段值 + 主线条目重标注的 6 条', () => {
    const whitelisted = ROUTE_REGISTRY.filter((entry) => entry.assistantWhitelist).map(
      (entry) => entry.pageId,
    )
    expect(whitelisted).toEqual([
      'S-02',
      'S-06',
      'M-01',
      'M-10',
      'M-22',
      'M-25',
      'R-01',
      'R-02',
      'R-05',
      'R-11',
      'R-12',
      'O-01',
    ])
  })

  it('原有 6 条字段值不动，由 delivery 过滤自然失效：主线条目里恰有 6 条可跳', () => {
    const inScopeWhitelisted = ROUTE_REGISTRY.filter(
      (entry) => entry.delivery === 'in-scope' && entry.assistantWhitelist,
    ).map((entry) => entry.pageId)
    expect(inScopeWhitelisted).toEqual(['M-01', 'M-22', 'M-25', 'R-01', 'R-02', 'R-11'])
  })
})

describe('侧边导航登记（tasks 3.1：§4.2 既有分组 + 后台四组）', () => {
  it('11 条主线条目按「工作台 / 经营 / 监管」登记，组内顺序按 R7', () => {
    for (const [pageId, group, label, order] of BACKOFFICE_NAV_ENTRIES) {
      expect(entryById(pageId).nav, `${pageId} 未登记侧边导航`).toEqual({ group, label, order })
    }
    // 公共组当前无 in-scope 可导航条目：分组数据里不出现（空分组不渲染）
    expect(ROUTE_REGISTRY.filter((entry) => entry.nav?.group === '公共')).toEqual([])
  })

  it('分组名集合 = §4.2 既有分组（含补登的红黑榜 / 我的画像）+ 后台四组里的三组（公共组空，不出现）', () => {
    const groups = new Set(
      ROUTE_REGISTRY.flatMap((entry) => (entry.nav === null ? [] : [entry.nav.group])),
    )
    const expected = [...LEGACY_NAV_GROUP_NAMES, ...BACKOFFICE_NAV_GROUPS.map(([group]) => group)]
    expect([...groups].sort()).toEqual(expected.sort())
  })

  it('后台域的 in-scope 条目 nav.group 必须是 NAV_GROUPS 里的合法分组（GAP-5）', () => {
    // 非法分组原先被 backofficeNavGroups 静默丢弃：注册表笔误表现为侧栏少一条且测试不红。
    // 只校后台域（经营 / 监管）：消费端主线条目 G-08 用消费端分组「我的画像」，由消费分支渲染，
    // 不参与后台四组校验（否则「补一条消费端 nav」会被误判为分组笔误）。
    const groupKeys = new Set(NAV_GROUPS.map((group) => group.key))
    const illegal = ROUTE_REGISTRY.filter(
      (entry) =>
        entry.delivery === 'in-scope' &&
        (entry.scope === 'manage' || entry.scope === 'supervise') &&
        entry.nav !== null &&
        !groupKeys.has(entry.nav.group),
    ).map((entry) => `${entry.pageId}:${entry.nav?.group ?? ''}`)
    expect(illegal).toEqual([])
    // 消费端主线条目的分组照登记，不进 NAV_GROUPS
    expect(entryById('G-08').delivery).toBe('in-scope')
    expect(entryById('G-08').nav?.group).toBe('我的画像')
  })

  it('消费端补登 G-08 的 nav 不影响后台侧栏：经营 / 监管分支不抛错、也不出现「我的画像」', () => {
    // 后台分支只收经营 / 监管域条目；消费端分组不在 NAV_GROUPS 里，必须跳过而不是当成笔误抛错
    for (const role of [Role.MERCHANT, Role.SUPPLIER, Role.REGULATOR]) {
      const groups = navGroupsFor([role])
      expect(groups.map((group) => group.key)).not.toContain('我的画像')
      expect(groups.flatMap((group) => group.items.map((item) => item.key))).not.toContain('G-08')
    }
    expect(() => navGroupsFor([Role.MERCHANT])).not.toThrow()
  })

  it('共享能力域条目配了合法后台组名也不进后台侧栏，且不抛错（能力域口径优先于分组名）', () => {
    // G4：能力域判断必须先于分组名校验。这里给一条 shared 条目配上合法的「经营」组，
    // 若实现把「分组名合法」当作放行条件，它就会漏进经营侧栏——与 BACKOFFICE_SCOPES 口径矛盾。
    const sharedWithBackofficeGroup: RouteEntry = {
      pageId: 'T-09',
      name: '共享能力域构造条目',
      path: '/t-09',
      delivery: 'in-scope',
      scope: 'shared',
      requiredRoles: [],
      milestone: 'M1',
      assistantWhitelist: false,
      nav: { group: '经营', label: '共享域构造条目', order: 33 },
      public: false,
    }
    const entries = [...ROUTE_REGISTRY, sharedWithBackofficeGroup]

    // 不抛错：合法分组名不该触发「分组笔误」异常，但条目仍必须被跳过
    expect(() => navGroupsFor([Role.MERCHANT], entries)).not.toThrow()
    const groups = navGroupsFor([Role.MERCHANT], entries)
    expect(groups.map((group) => group.key)).toEqual(['工作台', '经营'])
    expect(groups.flatMap((group) => group.items.map((item) => item.key))).not.toContain('T-09')
    expect(groups.flatMap((group) => group.items.map((item) => item.label))).not.toContain(
      '共享域构造条目',
    )
  })

  it('后台导航遇到 NAV_GROUPS 之外的 nav.group 显式抛错，消息带页面编号与非法分组', () => {
    const index = ROUTE_REGISTRY.findIndex((entry) => entry.pageId === 'M-22')
    const original = ROUTE_REGISTRY[index]
    if (original === undefined || original.nav === null) {
      throw new Error('注册表缺少 M-22 导航登记')
    }
    // 只改条目副本，不动 ROUTE_REGISTRY 本体（无需还原）
    const entries = [...ROUTE_REGISTRY]
    entries[index] = { ...original, nav: { ...original.nav, group: '经营（笔误）' } }

    expect(() => navGroupsFor([Role.MERCHANT], entries)).toThrow(/M-22/)
    expect(() => navGroupsFor([Role.MERCHANT], entries)).toThrow(/经营（笔误）/)
  })

  it('PC 交付面内 order 互不重复；数据面仍 1..32，补登两条与已下线分组并列 5 / 6', () => {
    const navEntries = ROUTE_REGISTRY.flatMap((entry) => (entry.nav === null ? [] : [entry.nav]))
    expect(navEntries).toHaveLength(NAV_ENTRY_COUNT)

    // 可渲染集合（in-scope / base）的 order 必须互不重复：同 order 两条会让侧栏顺序取决于数组顺序
    const deliveredOrders = ROUTE_REGISTRY.flatMap((entry) =>
      entry.nav !== null && entry.delivery !== 'out-of-scope' ? [entry.nav.order] : [],
    )
    expect(new Set(deliveredOrders).size).toBe(deliveredOrders.length)

    // 数据面：既有 1..32 的编号不动，新增 M-02 / R-03 / R-23 续接 33..35，S-04 / G-08 复用 5 / 6
    const orders = navEntries.map((nav) => nav.order).sort((left, right) => left - right)
    expect(orders).toEqual(
      [...Array.from({ length: 32 }, (_, index) => index + 1), 33, 34, 35, 5, 6].sort(
        (left, right) => left - right,
      ),
    )

    for (const [group, pageIds] of BACKOFFICE_NAV_GROUPS) {
      const actual = navEntries
        .filter((nav) => nav.group === group)
        .sort((left, right) => left.order - right.order)
        .map((nav) => nav.label)
      expect(actual).toEqual(pageIds.map((pageId) => entryById(pageId).nav?.label))
    }
  })

  it('各组条目数：工作台 2 / 经营 6 / 监管 6 / 骑手 2，其余既有分组各 1 条', () => {
    const countByGroup = ROUTE_REGISTRY.flatMap((entry) =>
      entry.nav === null ? [] : [entry.nav.group],
    ).reduce<Record<string, number>>((accumulated, group) => {
      accumulated[group] = (accumulated[group] ?? 0) + 1
      return accumulated
    }, {})
    expect(countByGroup['工作台']).toBe(2)
    expect(countByGroup['经营']).toBe(6)
    expect(countByGroup['监管']).toBe(6)
    expect(countByGroup[RIDER_NAV_GROUP]).toBe(RIDER_NAV_ENTRIES.length)
    for (const [group, count] of Object.entries(countByGroup)) {
      if (!['工作台', '经营', '监管', RIDER_NAV_GROUP].includes(group)) {
        expect(count, `${group} 应只有一条代表页`).toBe(1)
      }
    }
  })

  it('导航顺序：PC 交付面按 order 升序（找好店 → 红黑榜 → 我的画像 → 后台四组），非 PC 承载条目只在数据面', () => {
    const delivered = ROUTE_REGISTRY.flatMap((entry) =>
      entry.nav !== null && entry.delivery !== 'out-of-scope' ? [entry.nav] : [],
    )
      .slice()
      .sort((left, right) => left.order - right.order)

    expect(delivered.map((nav) => nav.group)).toEqual([
      '找好店',
      '红黑榜',
      '我的画像',
      '工作台',
      '经营',
      '工作台',
      '经营',
      '经营',
      '经营',
      '经营',
      '经营',
      '监管',
      '监管',
      '监管',
      '监管',
      '监管',
      '监管',
    ])
    expect(delivered.map((nav) => nav.order)).toEqual([
      1, 5, 6, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35,
    ])

    // 数据面不被抹掉（D4）：非 PC 承载条目的 nav 仍在，含 1.7 点名的 6 条与已裁出 PC 的运营 / 骑手
    const offScopeNavIds = ROUTE_REGISTRY.flatMap((entry) =>
      entry.nav !== null && entry.delivery === 'out-of-scope' ? [entry.pageId] : [],
    )
    for (const pageId of OFF_SCOPE_NAV_PAGE_IDS) {
      expect(offScopeNavIds).toContain(pageId)
    }
    expect(offScopeNavIds).toContain('O-01')
    expect(offScopeNavIds).toContain('D-01')
  })

  it('骑手分组的两条登记：D-01 任务列表、D-03 车辆与资质，D-02 详情页不入导航', () => {
    const riderEntries = ROUTE_REGISTRY.flatMap((entry) =>
      entry.nav?.group === RIDER_NAV_GROUP && entry.nav !== null
        ? [[entry.pageId, entry.nav.label, entry.nav.order] as const]
        : [],
    )
    expect(riderEntries).toEqual(RIDER_NAV_ENTRIES)
    expect(entryById('D-02').nav).toBeNull()
    expect(entryById('D-02').path).toBe('/rider/orders/:id')
  })

  it('详情页、动作页、auth 页不登记侧边导航', () => {
    for (const entry of ROUTE_REGISTRY) {
      const path = entry.path ?? ''
      const isDetailOrAction = path.includes(':') || path.startsWith('/auth/') || path.endsWith('/new')
      if (isDetailOrAction) {
        expect(entry.nav, `${entry.pageId} ${path} 不应进侧边导航`).toBeNull()
      }
    }
    expect(entryById('S-02').nav).toBeNull()
    expect(entryById('S-09').nav).toBeNull()
    expect(entryById('G-01').nav).toBeNull()
  })
})

describe('选择器：routesForScope（tasks 2.2）', () => {
  it('按能力域取条目，只返回 path 非空的条目且条数与 IA 一致', () => {
    expect(routesForScope('consumer').map((entry) => entry.pageId)).toHaveLength(10)
    expect(routesForScope('shared')).toHaveLength(31)
    expect(routesForScope('manage')).toHaveLength(41)
    expect(routesForScope('supervise')).toHaveLength(22)
    expect(routesForScope('ops')).toHaveLength(4)
    expect(routesForScope('rider')).toHaveLength(3)
    for (const scope of ['consumer', 'shared', 'manage', 'supervise', 'ops', 'rider'] as const) {
      for (const entry of routesForScope(scope)) {
        expect(entry.scope).toBe(scope)
        expect(entry.path).not.toBeNull()
      }
    }
  })

  it('consumer 不含无独立路由的 G-10；manage 含入口页 /workspace', () => {
    expect(pageIdsOf(routesForScope('consumer'))).not.toContain('G-10')
    expect(pageIdsOf(routesForScope('manage'))).toContain('M-01')
    expect(entryById('M-01').path).toBe('/workspace')
  })
})

describe('选择器：routableRoutes（tasks 1.1 / 1.3、spec「注册表条目声明交付归属」）', () => {
  it('只返回交付归属为 in-scope / base 的条目，全部 path 非空', () => {
    const routes = routableRoutes()
    expect(routes).toHaveLength(20)
    for (const entry of routes) {
      expect(entry.path, `${entry.pageId} 不应进入路由树`).not.toBeNull()
      expect(['in-scope', 'base'], `${entry.pageId} 的交付归属不是 PC 承载`).toContain(
        entry.delivery,
      )
    }
    const paths = routes.map((entry) => entry.path)
    // 四端入口里只有经营 / 监管 + 三个底座消费页仍在交付面（/ops、/rider 已裁出 PC 范围）
    for (const path of ['/', '/workspace', '/supervise', '/shops', '/rankings']) {
      expect(paths).toContain(path)
    }
    expect(paths).not.toContain('/ops')
    expect(paths).not.toContain('/rider')
  })
})

describe('选择器：loginLandingRoute（design.md D5、D8）', () => {
  it('六个角色逐条落在既定工作台；运营 / 骑手本期 PC 零页面，落在消费端首页 /', () => {
    // 运营 / 骑手的两条端在本期 PC 端零页面，落 /ops、/rider 会直接落「页面不存在」，
    // 故 ROLE_HOME_ROUTE 改指 /（trim-pc-to-delivered-scope 任务 2.2、design.md D8）。
    const expected: ReadonlyArray<readonly [Role, string]> = [
      [Role.CONSUMER, '/'],
      [Role.MERCHANT, '/workspace'],
      [Role.SUPPLIER, '/workspace'],
      [Role.REGULATOR, '/supervise'],
      [Role.OPERATOR, '/'],
      [Role.WORKER, '/'],
    ]
    for (const [role, path] of expected) {
      expect(loginLandingRoute(role)).toBe(path)
    }
  })
})

describe('选择器：canEnterScope（spec「角色判定基于角色集合」）', () => {
  it('消费端与共享能力域只判登录：空集合拒绝，任一角色放行', () => {
    expect(canEnterScope([], 'consumer')).toBe(false)
    expect(canEnterScope([], 'shared')).toBe(false)
    for (const role of [Role.CONSUMER, Role.MERCHANT, Role.REGULATOR, Role.OPERATOR, Role.WORKER]) {
      expect(canEnterScope([role], 'consumer')).toBe(true)
      expect(canEnterScope([role], 'shared')).toBe(true)
    }
  })

  it('角色专属域按能力域判定，跨域不串', () => {
    expect(canEnterScope([Role.MERCHANT], 'manage')).toBe(true)
    expect(canEnterScope([Role.SUPPLIER], 'manage')).toBe(true)
    expect(canEnterScope([Role.REGULATOR], 'manage')).toBe(false)
    expect(canEnterScope([Role.REGULATOR], 'supervise')).toBe(true)
    expect(canEnterScope([Role.MERCHANT], 'supervise')).toBe(false)
    expect(canEnterScope([Role.OPERATOR], 'ops')).toBe(true)
    expect(canEnterScope([Role.WORKER], 'rider')).toBe(true)
    expect(canEnterScope([Role.OPERATOR], 'rider')).toBe(false)
  })

  it('多角色用户在各自能力域均可进入（一人多角色能力叠加）', () => {
    const roles = [Role.CONSUMER, Role.MERCHANT]
    expect(canEnterScope(roles, 'consumer')).toBe(true)
    expect(canEnterScope(roles, 'shared')).toBe(true)
    expect(canEnterScope(roles, 'manage')).toBe(true)
    expect(canEnterScope(roles, 'supervise')).toBe(false)
  })
})

describe('选择器：navGroupsFor（tasks 3.1、spec「后台导航按能力分组派生」）', () => {
  it('未登录无菜单', () => {
    expect(navGroupsFor([])).toEqual([])
  })

  it('CONSUMER：只列 PC 交付面内的三组（找好店 / 红黑榜 / 我的画像），6 条非 PC 承载条目不出现', () => {
    const groups = navGroupsFor([Role.CONSUMER])

    // 分组与条目全部来自注册表（S-01 order 1、S-04 order 5、G-08 order 6），布局层不持有清单
    expect(groups.map((group) => [group.key, group.items.map((item) => item.key)])).toEqual(
      CONSUMER_NAV_ENTRIES.map(([pageId, group]) => [group, [pageId]]),
    )
    expect(groups.map((group) => entryById(group.items[0]?.key ?? '').nav?.order)).toEqual(
      CONSUMER_NAV_ENTRIES.map(([, , order]) => order),
    )
    expect(groups.flatMap((group) => group.items.map((item) => item.path))).toEqual([
      '/shops',
      '/rankings',
      '/me/profile',
    ])

    // 1.7 点名：6 条 out-of-scope 条目的 nav 保留在数据面，但不渲染成菜单项
    const keys = groups.flatMap((group) => group.items.map((item) => item.key))
    const labels = groups.flatMap((group) => group.items.map((item) => item.label))
    expect(keys).toEqual(['S-01', 'S-04', 'G-08'])
    for (const pageId of OFF_SCOPE_NAV_PAGE_IDS) {
      const nav = entryById(pageId).nav
      expect(nav, `${pageId} 的 nav 字段应保留在数据面（D4：数据面留、消费面断）`).not.toBeNull()
      expect(keys, `${pageId} 不应出现在消费端侧栏`).not.toContain(pageId)
      expect(labels).not.toContain(nav?.label)
    }
  })

  it('MERCHANT / SUPPLIER：后台侧栏恰为「工作台、经营」，不出现消费端 / 共享 / 监管入口', () => {
    for (const roles of [[Role.MERCHANT], [Role.SUPPLIER]] as const) {
      const groups = navGroupsFor(roles)
      expect(groups.map((group) => group.label)).toEqual(['工作台', '经营'])
      const labels = groups.flatMap((group) => group.items.map((item) => item.label))
      for (const consumerEntry of ['找好店', '红黑榜', '我的画像']) {
        expect(labels).not.toContain(consumerEntry)
      }
      expect(groups.map((group) => group.key)).not.toContain('监管')
    }
  })

  it('REGULATOR：后台侧栏恰为「工作台、监管」，不出现经营与消费端入口', () => {
    const groups = navGroupsFor([Role.REGULATOR])
    expect(groups.map((group) => group.label)).toEqual(['工作台', '监管'])
    const keys = groups.flatMap((group) => group.items.map((item) => item.key))
    expect(keys).toEqual(['R-01', 'R-02', 'R-03', 'R-11', 'R-04', 'R-22', 'R-23'])
    expect(groups.map((group) => group.key)).not.toContain('经营')
  })

  it('工作台分组的条目随角色能力域过滤：经营只见 M-01，监管只见 R-01', () => {
    const merchantWorkbench = navGroupsFor([Role.MERCHANT]).find(
      (group) => group.key === '工作台',
    )
    expect(merchantWorkbench?.items.map((item) => item.key)).toEqual(['M-01'])
    const regulatorWorkbench = navGroupsFor([Role.REGULATOR]).find(
      (group) => group.key === '工作台',
    )
    expect(regulatorWorkbench?.items.map((item) => item.key)).toEqual(['R-01'])
  })

  it('公共组为空时不出现在任何角色的菜单里（不渲染空分组）', () => {
    for (const roles of [[Role.MERCHANT], [Role.SUPPLIER], [Role.REGULATOR], [Role.CONSUMER]]) {
      const groups = navGroupsFor(roles)
      expect(groups.map((group) => group.key)).not.toContain('公共')
      for (const group of groups) {
        expect(group.items.length, `${group.label} 是空分组`).toBeGreaterThan(0)
      }
    }
  })

  it('OPERATOR / WORKER：侧栏只列 PC 交付面内的消费端三项（运营 / 骑手条目已裁出 PC）', () => {
    // O-* / D-* 条目均为 out-of-scope（/ops、/rider 在本期 PC 零页面），交付归属过滤后不再渲染；
    // 两条角色登录后落在消费端首页，侧栏看到的正是消费端三项（4.4）。
    for (const role of [Role.OPERATOR, Role.WORKER]) {
      expect(navGroupsFor([role]).map((group) => group.label)).toEqual([
        '找好店',
        '红黑榜',
        '我的画像',
      ])
    }
  })

  it('多角色 [CONSUMER, MERCHANT]：仍是后台口径，共享分组不混入', () => {
    const labels = navGroupsFor([Role.CONSUMER, Role.MERCHANT]).map((group) => group.label)
    expect(labels).toEqual(['工作台', '经营'])
    expect(new Set(labels).size).toBe(labels.length)
    expect(labels).not.toContain('找好店')
  })

  it('分组条目指向注册表路径，键为页面编号', () => {
    const roles = [Role.MERCHANT, Role.REGULATOR]
    for (const group of navGroupsFor(roles)) {
      for (const item of group.items) {
        expect(item.key).toBe(entryById(item.key).pageId)
        expect(item.path).toBe(entryById(item.key).path)
        expect(item.label).toBe(entryById(item.key).nav?.label)
      }
    }
  })

  it('[WORKER] 骑手工作台分组随交付归属过滤不再渲染（D-01 / D-03 的 nav 数据仍保留）', () => {
    const groups = navGroupsFor([Role.WORKER])

    // /rider、/rider/profile 在 2.3 后不再挂载，D-01 / D-03 仍是 out-of-scope → 不进侧栏
    expect(groups.map((group) => group.key)).toEqual(['找好店', '红黑榜', '我的画像'])
    expect(groups.map((group) => group.key)).not.toContain(RIDER_NAV_GROUP)

    // 数据面不动（D4）：两条 nav 仍登记，改 delivery 即恢复入口，布局层无需改动
    expect(entryById('D-01').nav).toEqual({ group: RIDER_NAV_GROUP, label: '任务列表', order: 20 })
    expect(entryById('D-03').nav).toEqual({ group: RIDER_NAV_GROUP, label: '车辆与资质', order: 21 })

    // 消费端三项仍在（共享分组没有因骑手分组消失而丢失）
    expect(groups.filter((group) => group.key === '找好店')).toHaveLength(1)
  })

  it('四端入口页：经营 / 监管入口在后台分组内，运营入口不进后台侧栏', () => {
    const labels = navGroupsFor([Role.MERCHANT, Role.REGULATOR, Role.OPERATOR]).flatMap((group) =>
      group.items.map((item) => `${group.label}:${item.path}`),
    )
    expect(labels).toContain('工作台:/workspace')
    expect(labels).toContain('工作台:/supervise')
    expect(labels).not.toContain('运营工作台:/ops')
  })

  it('数据驱动：改注册表某条目的 nav.group → 分组结果随之变化（布局层无需改动）', () => {
    const entries = [...ROUTE_REGISTRY]
    const index = entries.findIndex((entry) => entry.pageId === 'M-01')
    const target = entries[index]
    if (target === undefined || target.nav === null) throw new Error('注册表缺少 M-01 导航登记')
    // 只改注册表字段：把经营工作台从「工作台」挪到「监管」
    entries[index] = { ...target, nav: { ...target.nav, group: '监管' } }

    const labels = navGroupsFor([Role.MERCHANT], entries).map((group) => group.label)
    expect(labels).toEqual(['经营', '监管'])
    expect(labels).not.toContain('工作台')
    const regulatorItems = navGroupsFor([Role.MERCHANT], entries)
      .find((group) => group.key === '监管')
      ?.items.map((item) => item.key)
    expect(regulatorItems).toContain('M-01')
  })

  it('数据驱动：改条目 delivery（out-of-scope → in-scope）→ 后台侧栏出现该条目', () => {
    // 用后台域条目（M-10）做数据驱动：consumer / shared 条目即便配上合法后台组名也不进后台侧栏
    // （见上一条 G4 用例），拿 S-17 验「侧栏出现」会与能力域口径冲突。
    const entries = [...ROUTE_REGISTRY]
    const index = entries.findIndex((entry) => entry.pageId === 'M-10')
    const target = entries[index]
    if (target === undefined) throw new Error('注册表缺少 M-10')
    // 第一步：只把导航分组指到「经营」，交付归属仍是非 PC 承载 → 侧栏不出现
    const withNav = { ...target, nav: { group: '经营', label: '工资代付', order: 36 } }
    entries[index] = withNav
    expect(
      navGroupsFor([Role.MERCHANT], entries).flatMap((group) =>
        group.items.map((item) => item.key),
      ),
    ).not.toContain('M-10')

    // 第二步：只改 delivery → 出现（交付归属是唯一过滤依据，布局层无需改动）
    entries[index] = { ...withNav, delivery: 'in-scope' }
    expect(
      navGroupsFor([Role.MERCHANT], entries).flatMap((group) =>
        group.items.map((item) => item.key),
      ),
    ).toContain('M-10')
  })
})

describe('选择器：assistantWhitelistFor（design.md D5 = PC 主线 ∩ 可进入、裁决 R9）', () => {
  it('未登录为空集合', () => {
    expect(assistantWhitelistFor([])).toEqual([])
  })

  it('后台角色白名单不含技术底座 5 条与任何非 PC 承载条目', () => {
    const baseIds = ROUTE_REGISTRY.filter((entry) => entry.delivery === 'base').map(
      (entry) => entry.pageId,
    )
    expect(baseIds).toEqual(['G-01', 'G-03', 'S-01', 'S-02', 'S-04'])
    for (const roles of [[Role.MERCHANT], [Role.SUPPLIER], [Role.REGULATOR]] as const) {
      const ids = pageIdsOf(assistantWhitelistFor(roles))
      for (const entry of assistantWhitelistFor(roles)) {
        expect(entry.delivery, `${entry.pageId} 不是 PC 主线`).toBe('in-scope')
        expect(entry.assistantWhitelist).toBe(true)
        expect(entry.path).not.toBeNull()
      }
      for (const baseId of baseIds) expect(ids).not.toContain(baseId)
      // 原有 6 条白名单里只有 S-02 落在交付面且属底座，其余为非 PC 承载；后台角色一条都拿不到
      for (const legacyId of ['S-02', 'S-06', 'M-10', 'R-05', 'R-12', 'O-01']) {
        expect(ids).not.toContain(legacyId)
      }
    }
  })

  it('经营端恰为 M-01 / M-22 / M-25，监管端恰为 R-01 / R-02 / R-11', () => {
    expect(pageIdsOf(assistantWhitelistFor([Role.MERCHANT]))).toEqual(['M-01', 'M-22', 'M-25'])
    expect(pageIdsOf(assistantWhitelistFor([Role.SUPPLIER]))).toEqual(['M-01', 'M-22', 'M-25'])
    expect(pageIdsOf(assistantWhitelistFor([Role.REGULATOR]))).toEqual(['R-01', 'R-02', 'R-11'])
  })

  it('消费 / 运营 / 骑手角色没有 PC 主线可跳目标', () => {
    for (const role of [Role.CONSUMER, Role.OPERATOR, Role.WORKER]) {
      expect(pageIdsOf(assistantWhitelistFor([role]))).toEqual([])
    }
  })

  it('多角色并集：经营 + 监管 6 条全量，且不含底座 / 非 PC 承载', () => {
    const all = assistantWhitelistFor([
      Role.CONSUMER,
      Role.MERCHANT,
      Role.SUPPLIER,
      Role.WORKER,
      Role.REGULATOR,
      Role.OPERATOR,
    ])
    expect(pageIdsOf(all)).toEqual(['M-01', 'M-22', 'M-25', 'R-01', 'R-02', 'R-11'])
    expect(all.every((entry) => entry.delivery === 'in-scope')).toBe(true)
  })

  it('白名单条目都有可直达路径', () => {
    for (const role of [Role.MERCHANT, Role.REGULATOR]) {
      for (const entry of assistantWhitelistFor([role])) {
        expect(entry.path).not.toBeNull()
        expect(entry.assistantWhitelist).toBe(true)
      }
    }
  })
})
