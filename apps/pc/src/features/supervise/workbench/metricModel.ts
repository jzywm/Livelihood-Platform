/**
 * 监管工作台四卡口径(openspec 变更 add-supervise-workbench-page · 任务 1.2;
 * spec Requirement「四页入口概览」「计数与落地页同一口径」「下钻保留筛选条件」,
 * design.md D2 / D3 / D4)。
 *
 * 本模块只放**纯口径**,不取数、不渲染:
 * - 四张卡的键、名称、口径说明逐字取自 design.md D3 表(:50-55),端点 / 参数 / 落地页不改写;
 * - 计数一律 `page=1&pageSize=1` 读 `PageResult.total`(D2:不新增统计端点、不本地估算),
 *   与 M-01 的 `COUNT_PAGE` 手法同源(`features/manage/dashboard/data.ts:71`);
 * - 下钻落地页 pathname 取 `routes/paths.ts` 的监管端常量(页面不写路径字面量,D4);
 *   筛选参数与计数参数**同一份来源** `filters`,故「卡片计数口径 = 落地页初始筛选」由构造
 *   保证,而不是两处各写一遍再靠人记得同步。
 *
 * 本文件不出现 `/supervise...` 路径字面量:路径一旦散落,改注册表(design.md D5 明确不改)
 * 或改 `paths.ts` 时就会漏改;`metricModel.test.ts` 有一条源码扫描用例守住这一点。
 */
import type { acc, cred } from '@minsheng/api-client/src/generated'
import {
  SUPERVISE_ARCHIVES_PATH,
  SUPERVISE_CREDIT_PATH,
  SUPERVISE_FUNDS_PATH,
  SUPERVISE_RANKINGS_PATH,
} from '../../../routes/paths'

/** CRED-3 的证照状态(契约枚举 `CertStatus`:VALID / EXPIRING / EXPIRED / UNDER_REVIEW) */
export type CertStatus = cred.components['schemas']['CertStatus']

/**
 * ACC-17 的对账状态筛选(`PENDING` / `RECONCILED` / `DIFF`)。
 * 契约未给该内联枚举单独命名 schema,故从生成物的 query 节点取,不手写同形联合类型。
 */
export type ReconcileStatus = NonNullable<
  NonNullable<acc.paths['/acc/funds/audit']['get']['parameters']['query']>['reconcileStatus']
>

/** 证照临期卡的筛选值:CRED-3 `certStatus=EXPIRING`(design.md D3 表第 1 行) */
export const EXPIRING_CERT_STATUS: CertStatus = 'EXPIRING'

/** 资金待对账卡的筛选值:ACC-17 `reconcileStatus=PENDING`(design.md D3 表第 3 行) */
export const PENDING_RECONCILE_STATUS: ReconcileStatus = 'PENDING'

/**
 * 计数查询的固定分页:`page=1&pageSize=1`(design.md D2)。
 * `PageResult.total` 是契约必填字段,取 1 条即可读到全量总数,四张卡因此零新增接口。
 */
export const COUNT_QUERY_PARAMS = { page: 1, pageSize: 1 } as const

/** 四张卡的稳定键(父 agent 裁决:英文标识;中文名称走卡片的 `name`,不参与查找) */
export const SUPERVISE_METRIC_KEYS = [
  'certExpiring',
  'trustedSubjects',
  'fundsPending',
  'rankingEntries',
] as const

/** 一张入口卡的稳定键:证照临期 / 受信主体 / 资金待对账 / 榜单条目 */
export type SuperviseMetricKey = (typeof SUPERVISE_METRIC_KEYS)[number]

/** 契约用例编号(design.md D3 表「端点」列的编号部分:CRED-3 / CRED-2 / ACC-17 / CRED-14) */
export type SuperviseMetricApiId = 'CRED-3' | 'CRED-2' | 'ACC-17' | 'CRED-14'

/** 端点所属服务(api-client 的命名空间名) */
export type SuperviseMetricService = 'cred' | 'acc'

/** 端点操作名(`packages/api-client/src/endpoints/<service>` 的具名导出函数名) */
export type SuperviseMetricOperation =
  'listMerchantsAudit' | 'listMerchants' | 'listFundsAudit' | 'listRedblack'

/** 一张卡的取数端点标识:编号 + 服务 + 操作名,三段一起对应 D3 表「端点」列 */
export interface SuperviseMetricEndpoint {
  /** 契约用例编号,如 `CRED-3` */
  readonly apiId: SuperviseMetricApiId
  /** 服务命名空间,如 `cred` */
  readonly service: SuperviseMetricService
  /** 端点函数名,如 `listMerchantsAudit` */
  readonly operation: SuperviseMetricOperation
}

/**
 * 计数查询参数:固定 `page=1,pageSize=1` + 本卡筛选值。
 * 值用契约枚举字面量(`EXPIRING` / `PENDING`),不是页面自造的显示文案。
 */
export type SuperviseMetricParams = Readonly<Record<string, string | number>>

/** 下钻目标:`pathname` 来自 `routes/paths.ts` 常量,`search` 由同一份筛选参数编码 */
export interface SuperviseMetricDrilldown {
  /** 落地页路径(不含查询串);取值来自 `routes/paths.ts` 的监管端常量 */
  readonly pathname: string
  /** 查询串(不含 `?`);无筛选时为空串 */
  readonly search: string
  /** 可直接用作链接的完整地址;无筛选时等于 `pathname` */
  readonly href: string
}

/** 一张入口卡的口径(D3 表一行 + 派生出的查询参数与下钻地址) */
export interface SuperviseMetricCard {
  /** 稳定键(英文,供跨模块查找) */
  readonly key: SuperviseMetricKey
  /** 卡名(中文,逐字取 D3 表) */
  readonly name: string
  /** 口径说明(逐字取 D3 表「计数含义」列) */
  readonly description: string
  /** 取数端点 */
  readonly endpoint: SuperviseMetricEndpoint
  /** 计数查询参数(固定分页 + 筛选) */
  readonly params: SuperviseMetricParams
  /** 本卡筛选值(计数与下钻共用同一份) */
  readonly filters: Readonly<Record<string, string>>
  /** 下钻目标(由落地页常量 + 筛选参数派生) */
  readonly drilldown: SuperviseMetricDrilldown
}

/** 构造一张卡所需的 D3 表字段(查询参数与下钻地址由本模块派生,不由调用方填) */
export interface SuperviseMetricDefinitionInput {
  readonly key: SuperviseMetricKey
  readonly name: string
  readonly description: string
  readonly endpoint: SuperviseMetricEndpoint
  /** 落地页 pathname:必须是 `routes/paths.ts` 的常量,不写字符串字面量 */
  readonly landPath: string
  /** 卡片口径的筛选值;计数参数与下钻查询共用这一份(design.md D4) */
  readonly filters?: Readonly<Record<string, string>>
}

/**
 * 由 D3 表的一行构造入口卡:查询参数与下钻地址都由 `landPath` + `filters` 派生,
 * 保证「卡片计数」与「落地页初始筛选」不会各写一遍;`params` 恒含 `page=1&pageSize=1`。
 */
function defineMetric(input: SuperviseMetricDefinitionInput): SuperviseMetricCard {
  const filters: Record<string, string> = input.filters === undefined ? {} : { ...input.filters }
  const search = new URLSearchParams(filters).toString()
  return {
    key: input.key,
    name: input.name,
    description: input.description,
    endpoint: input.endpoint,
    filters,
    params: { ...COUNT_QUERY_PARAMS, ...filters },
    drilldown: {
      pathname: input.landPath,
      search,
      href: search === '' ? input.landPath : `${input.landPath}?${search}`,
    },
  }
}

/**
 * 四张入口卡(design.md D3 表逐行):
 * 证照临期 → R-02、受信主体 → R-04、资金待对账 → R-11、榜单条目 → R-22。
 * 名称与口径说明逐字取 D3 表,不自拟措辞;参数只有 D3 表列出的那些。
 */
export const SUPERVISE_METRICS: readonly SuperviseMetricCard[] = [
  defineMetric({
    key: 'certExpiring',
    name: '证照临期',
    description: '临期证照的档案数',
    endpoint: { apiId: 'CRED-3', service: 'cred', operation: 'listMerchantsAudit' },
    landPath: SUPERVISE_ARCHIVES_PATH,
    filters: { certStatus: EXPIRING_CERT_STATUS },
  }),
  defineMetric({
    key: 'trustedSubjects',
    name: '受信主体',
    description: '信用总览可聚合的主体数',
    endpoint: { apiId: 'CRED-2', service: 'cred', operation: 'listMerchants' },
    landPath: SUPERVISE_CREDIT_PATH,
  }),
  defineMetric({
    key: 'fundsPending',
    name: '资金待对账',
    description: '待对账流水条数',
    endpoint: { apiId: 'ACC-17', service: 'acc', operation: 'listFundsAudit' },
    landPath: SUPERVISE_FUNDS_PATH,
    filters: { reconcileStatus: PENDING_RECONCILE_STATUS },
  }),
  defineMetric({
    key: 'rankingEntries',
    name: '榜单条目',
    description: '红黑榜条目总数',
    endpoint: { apiId: 'CRED-14', service: 'cred', operation: 'listRedblack' },
    landPath: SUPERVISE_RANKINGS_PATH,
  }),
]

/**
 * 按稳定键取一张卡(渲染层通常直接遍历 `SUPERVISE_METRICS`;按 key 定位时用本函数)。
 * 取不到时抛错而不是返回 `undefined`:卡片漏登记应当立刻暴露,不静默留白。
 */
export function metricCardOf(key: SuperviseMetricKey): SuperviseMetricCard {
  const card = SUPERVISE_METRICS.find((metric) => metric.key === key)
  if (card === undefined) {
    throw new Error(`未登记的监管工作台指标:${key}`)
  }
  return card
}