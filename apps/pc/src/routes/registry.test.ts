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
  ROUTE_REGISTRY,
  assistantWhitelistFor,
  canEnterScope,
  loginLandingRoute,
  mergeUniformRoles,
  navGroupsFor,
  requiredRolesByScope,
  routableRoutes,
  routesForScope,
} from './registry'
import type { RouteEntry, RouteScopeKey } from './registry'

/**
 * IA §3 全量清单逐条期望：`[页面编号, 页面名, 建议路由, 里程碑]`。
 * 109 行；G-10 的建议路由栏原文为「非独立路由」（`:197`），故记 `null`。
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
  ['O-01', '配送运营工作台', '/ops', 'M2'],
  ['O-02', '配送订单管理', '/ops/delivery/orders', 'M2'],
  ['O-03', '配送调度看板', '/ops/delivery/dispatch', 'M2'],
  ['O-04', '运力管理（骑手/配送员档案）', '/ops/delivery/riders', 'M2'],
  ['D-01', '骑手工作台', '/rider', 'M2'],
  ['D-02', '任务详情与导航', '/rider/orders/:id', 'M2'],
  ['D-03', '车辆与资质', '/rider/profile', 'M2'],
]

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

/** §4.2 的全部分组名（按文档顺序展开） */
const NAV_GROUPS_IN_ORDER: readonly string[] = IA_SECTION_4_2_GROUPS.flatMap(
  ([, groups]) => groups,
)

/**
 * 骑手分组：IA §4.2（`:341-346`）只登记消费/共享、经营、监管、运营四类，**没有**骑手一行；
 * 该分组由本变更按 spec「骑手场景导航可见」与 design.md D7 补入（补 D-01/D-03，D-02 详情页不入导航）。
 * 分组名逐字取 design.md D7 的「骑手工作台」，条目标签取 IA §3.6 的页面名。
 */
const RIDER_NAV_GROUP = '骑手工作台'

/** 骑手分组的两条登记：`[页面编号, 条目标签, order]`（order 接在 §4.2 的 1..26 之后） */
const RIDER_NAV_ENTRIES: ReadonlyArray<readonly [string, string, number]> = [
  ['D-01', '任务列表', 27],
  ['D-03', '车辆与资质', 28],
]

/** 全部导航条目数：§4.2 的 26 个分组各一条 + 骑手分组的 2 条 */
const NAV_ENTRY_COUNT = NAV_GROUPS_IN_ORDER.length + RIDER_NAV_ENTRIES.length

/** 全部分组名（§4.2 顺序 + 骑手分组），用于分组名集合断言 */
const ALL_NAV_GROUP_NAMES: readonly string[] = [...NAV_GROUPS_IN_ORDER, RIDER_NAV_GROUP]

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
  it('条数口径：共 109 条，可路由 108 条，M1 50 / M2 53 / M3 6（IA:438-448）', () => {
    expect(ROUTE_REGISTRY).toHaveLength(109)
    expect(routableRoutes()).toHaveLength(108)
    expect(ROUTE_REGISTRY.filter((entry) => entry.milestone === 'M1')).toHaveLength(50)
    expect(ROUTE_REGISTRY.filter((entry) => entry.milestone === 'M2')).toHaveLength(53)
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

  it('六个能力域条数：consumer 11 / shared 31 / manage 40 / supervise 20 / ops 4 / rider 3', () => {
    const counts = ROUTE_REGISTRY.reduce<Record<string, number>>((accumulated, entry) => {
      accumulated[entry.scope] = (accumulated[entry.scope] ?? 0) + 1
      return accumulated
    }, {})
    expect(counts).toEqual({
      consumer: 11,
      shared: 31,
      manage: 40,
      supervise: 20,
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

  it('与页面条目的 path 不重复（基础设施路由不得混进 109 条页面清单）', () => {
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

  it('全部 consumer 与 shared 条目的 requiredRoles 为空', () => {
    for (const entry of ROUTE_REGISTRY) {
      if (entry.scope === 'consumer' || entry.scope === 'shared') {
        expect(entry.requiredRoles, `${entry.pageId} 不得施加角色守卫`).toEqual([])
      }
    }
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

  it('六个能力域的角色集合取自条目，且与该 scope 逐条 requiredRoles 完全相同', () => {
    for (const scope of SCOPES) {
      const derived = requiredRolesByScope(scope)
      expect(derived, `${scope} 的角色集合与 design.md D4 不符`).toEqual(EXPECTED_BY_SCOPE[scope])

      const entries = ROUTE_REGISTRY.filter((entry) => entry.scope === scope)
      expect(entries.length, `${scope} 下没有任何条目`).toBeGreaterThan(0)
      for (const entry of entries) {
        expect(entry.requiredRoles, `${entry.pageId} 的角色集合与该能力域其余条目不一致`).toEqual(
          derived,
        )
      }
    }
  })

  it('同一 scope 的条目角色集合唯一（排序后只有一个取值）', () => {
    for (const scope of SCOPES) {
      const keys = new Set(
        ROUTE_REGISTRY.filter((entry) => entry.scope === scope).map((entry) =>
          [...entry.requiredRoles].sort().join(','),
        ),
      )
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

describe('助手白名单登记（IA:374「标注白名单可跳的页面」）', () => {
  it('仅 S-02、S-06、M-10、R-05、R-12、O-01 六条标注可跳', () => {
    const whitelisted = ROUTE_REGISTRY.filter((entry) => entry.assistantWhitelist).map(
      (entry) => entry.pageId,
    )
    expect(whitelisted).toEqual(['S-02', 'S-06', 'M-10', 'R-05', 'R-12', 'O-01'])
  })
})

describe('侧边导航登记（IA:341-346 + design.md D7 的骑手分组）', () => {
  it('分组名逐字取 §4.2 的 26 个白话分组，外加骑手工作台一组', () => {
    const groups = new Set(
      ROUTE_REGISTRY.flatMap((entry) => (entry.nav === null ? [] : [entry.nav.group])),
    )
    // 分组名集合与文档逐字一致（顺序由下一条「分组顺序按 §4.2」锁定）
    expect([...groups].sort()).toEqual([...ALL_NAV_GROUP_NAMES].sort())
    expect(groups.size).toBe(ALL_NAV_GROUP_NAMES.length)
  })

  it('除骑手分组外每组恰有一条代表页；order 是 1..28 的排列（互不重复）', () => {
    const navEntries = ROUTE_REGISTRY.flatMap((entry) => (entry.nav === null ? [] : [entry.nav]))
    expect(navEntries).toHaveLength(NAV_ENTRY_COUNT)
    const orders = navEntries.map((nav) => nav.order).sort((left, right) => left - right)
    expect(orders).toEqual(Array.from({ length: NAV_ENTRY_COUNT }, (_, index) => index + 1))

    // 骑手分组是本轮唯一的多条目分组（任务列表 + 车辆与资质）；其余分组仍是一条代表页
    const countByGroup = navEntries.reduce<Record<string, number>>((accumulated, nav) => {
      accumulated[nav.group] = (accumulated[nav.group] ?? 0) + 1
      return accumulated
    }, {})
    expect(countByGroup[RIDER_NAV_GROUP]).toBe(RIDER_NAV_ENTRIES.length)
    for (const [group, count] of Object.entries(countByGroup)) {
      if (group !== RIDER_NAV_GROUP) expect(count, `${group} 应只有一条代表页`).toBe(1)
    }
  })

  it('分组顺序按 §4.2：消费/共享 → 经营 → 监管 → 运营 → 骑手', () => {
    const ordered = ROUTE_REGISTRY.flatMap((entry) => (entry.nav === null ? [] : [entry.nav]))
      .slice()
      .sort((left, right) => left.order - right.order)
    expect(
      ordered.slice(0, NAV_GROUPS_IN_ORDER.length).map((nav) => nav.group),
    ).toEqual(NAV_GROUPS_IN_ORDER)
    expect(ordered.slice(NAV_GROUPS_IN_ORDER.length).map((nav) => nav.group)).toEqual(
      RIDER_NAV_ENTRIES.map(() => RIDER_NAV_GROUP),
    )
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
  it('按能力域取路由，只返回可路由条目且条数与 IA 一致', () => {
    expect(routesForScope('consumer').map((entry) => entry.pageId)).toHaveLength(10)
    expect(routesForScope('shared')).toHaveLength(31)
    expect(routesForScope('manage')).toHaveLength(40)
    expect(routesForScope('supervise')).toHaveLength(20)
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

describe('选择器：routableRoutes（tasks 2.2）', () => {
  it('全部可路由条目 path 非空，覆盖四端入口页', () => {
    const routes = routableRoutes()
    expect(routes).toHaveLength(108)
    for (const entry of routes) {
      expect(entry.path).not.toBeNull()
    }
    const paths = routes.map((entry) => entry.path)
    for (const path of ['/', '/workspace', '/supervise', '/ops', '/rider']) {
      expect(paths).toContain(path)
    }
  })
})

describe('选择器：loginLandingRoute（design.md D5）', () => {
  it('六个角色逐条落在既定工作台，消费端落在 /', () => {
    const expected: ReadonlyArray<readonly [Role, string]> = [
      [Role.CONSUMER, '/'],
      [Role.MERCHANT, '/workspace'],
      [Role.SUPPLIER, '/workspace'],
      [Role.REGULATOR, '/supervise'],
      [Role.OPERATOR, '/ops'],
      [Role.WORKER, '/rider'],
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

describe('选择器：navGroupsFor（tasks 2.2）', () => {
  it('未登录无菜单', () => {
    expect(navGroupsFor([])).toEqual([])
  })

  it('单角色消费用户只看到 §4.2 的消费/共享七个分组', () => {
    expect(navGroupsFor([Role.CONSUMER]).map((group) => group.label)).toEqual([
      '找好店',
      '查真伪',
      '投诉',
      '热线',
      '放心进货',
      '招工求职',
      '优质小店',
    ])
  })

  it('经营角色 = 消费/共享 + 经营能力，分组顺序按 §4.2', () => {
    expect(navGroupsFor([Role.MERCHANT]).map((group) => group.label)).toEqual([
      ...IA_SECTION_4_2_GROUPS[0][1],
      ...IA_SECTION_4_2_GROUPS[1][1],
    ])
    expect(navGroupsFor([Role.SUPPLIER]).map((group) => group.label)).toEqual(
      navGroupsFor([Role.MERCHANT]).map((group) => group.label),
    )
  })

  it('监管角色与运营角色各自叠加自己的分组', () => {
    expect(navGroupsFor([Role.REGULATOR]).map((group) => group.label)).toEqual([
      ...IA_SECTION_4_2_GROUPS[0][1],
      ...IA_SECTION_4_2_GROUPS[2][1],
    ])
    expect(navGroupsFor([Role.OPERATOR]).map((group) => group.label)).toEqual([
      ...IA_SECTION_4_2_GROUPS[0][1],
      ...IA_SECTION_4_2_GROUPS[3][1],
    ])
  })

  it('多角色用户合并且不重复分组', () => {
    const labels = navGroupsFor([Role.CONSUMER, Role.MERCHANT]).map((group) => group.label)
    expect(labels).toEqual([...IA_SECTION_4_2_GROUPS[0][1], ...IA_SECTION_4_2_GROUPS[1][1]])
    expect(new Set(labels).size).toBe(labels.length)
  })

  it('分组条目指向注册表路径，键为页面编号', () => {
    const roles = [Role.CONSUMER, Role.MERCHANT, Role.REGULATOR, Role.OPERATOR, Role.WORKER]
    for (const group of navGroupsFor(roles)) {
      for (const item of group.items) {
        expect(item.key).toBe(entryById(item.key).pageId)
        expect(item.path).toBe(entryById(item.key).path)
        // 导航条目名取注册表 `nav.label`：§4.2 的能力分组以分组名为条目标签，
        // 骑手分组按 design.md D7 用页面名（任务列表 / 车辆与资质）
        expect(item.label).toBe(entryById(item.key).nav?.label)
      }
    }
  })

  it('[WORKER] 菜单含骑手工作台分组（任务列表 + 车辆与资质），共享分组仍在', () => {
    const groups = navGroupsFor([Role.WORKER])

    // 顺序：§4.2 的消费/共享七组在前，骑手分组在后（order 27/28）
    expect(groups.map((group) => group.label)).toEqual([
      ...IA_SECTION_4_2_GROUPS[0][1],
      RIDER_NAV_GROUP,
    ])

    const rider = groups.find((group) => group.key === RIDER_NAV_GROUP)
    expect(rider, 'WORKER 看不到骑手工作台分组').toBeDefined()
    expect(rider?.label).toBe(RIDER_NAV_GROUP)
    expect(rider?.items.map((item) => item.key)).toEqual(['D-01', 'D-03'])
    expect(rider?.items.map((item) => item.label)).toEqual(['任务列表', '车辆与资质'])
    expect(rider?.items.map((item) => item.path)).toEqual(['/rider', '/rider/profile'])

    // 共享分组仍在：不是只剩骑手分组
    expect(groups.map((group) => group.key)).toEqual(
      expect.arrayContaining([...IA_SECTION_4_2_GROUPS[0][1]]),
    )
    expect(groups.filter((group) => group.key === '找好店')).toHaveLength(1)
  })

  it('四端入口页各在自己的分组里', () => {
    const labels = navGroupsFor([Role.MERCHANT, Role.REGULATOR, Role.OPERATOR]).flatMap((group) =>
      group.items.map((item) => `${group.label}:${item.path}`),
    )
    expect(labels).toContain('经营工作台:/workspace')
    expect(labels).toContain('监管工作台:/supervise')
    expect(labels).toContain('运营工作台:/ops')
  })
})

describe('选择器：assistantWhitelistFor（IA:373-374）', () => {
  it('未登录为空集合', () => {
    expect(assistantWhitelistFor([])).toEqual([])
  })

  it('消费端只能跳到共享能力域的 S-02 与 S-06', () => {
    expect(pageIdsOf(assistantWhitelistFor([Role.CONSUMER]))).toEqual(['S-02', 'S-06'])
  })

  it('经营端叠加 M-10，监管端叠加 R-05 与 R-12，运营端叠加 O-01', () => {
    expect(pageIdsOf(assistantWhitelistFor([Role.MERCHANT]))).toEqual(['S-02', 'S-06', 'M-10'])
    expect(pageIdsOf(assistantWhitelistFor([Role.REGULATOR]))).toEqual([
      'S-02',
      'S-06',
      'R-05',
      'R-12',
    ])
    expect(pageIdsOf(assistantWhitelistFor([Role.OPERATOR]))).toEqual(['S-02', 'S-06', 'O-01'])
  })

  it('无权限的白名单页被过滤掉（spec「无权限目标被过滤」）', () => {
    // 商户拿不到监管白名单 M-10 之外的越权目标：R-05/R-12/O-01 均不在其集合内
    expect(pageIdsOf(assistantWhitelistFor([Role.MERCHANT]))).not.toContain('R-05')
    expect(pageIdsOf(assistantWhitelistFor([Role.MERCHANT]))).not.toContain('O-01')
    // 全角色持有者拿到六条全量
    const all = assistantWhitelistFor([
      Role.CONSUMER,
      Role.MERCHANT,
      Role.SUPPLIER,
      Role.WORKER,
      Role.REGULATOR,
      Role.OPERATOR,
    ])
    expect(pageIdsOf(all)).toEqual(['S-02', 'S-06', 'M-10', 'R-05', 'R-12', 'O-01'])
  })

  it('白名单条目都有可直达路径', () => {
    for (const role of [Role.CONSUMER, Role.MERCHANT, Role.REGULATOR, Role.OPERATOR]) {
      for (const entry of assistantWhitelistFor([role])) {
        expect(entry.path).not.toBeNull()
        expect(entry.assistantWhitelist).toBe(true)
      }
    }
  })
})