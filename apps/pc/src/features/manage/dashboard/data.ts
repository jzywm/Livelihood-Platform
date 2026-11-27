/**
 * 经营端工作台数据注入模块(openspec 变更 add-manage-backoffice-pages · 任务 1.2 / 4.1;
 * spec Requirement「商户工作台概览与待办」、design.md D1 / D2 / D3)。
 *
 * 本模块是 M-01 工作台唯一的取数入口:页面只消费本模块导出的 hook,不直连 `request()`,
 * 也不自造查询键(D2)。四个指标来自不同服务,各自一条查询、各自降级(D3):
 * - 待发货 / 待验收:TRADE 订单列表按状态取 1 条,用服务端 `total` 作为指标值
 *   (不拉全量再在前端计数——那会把分页契约变成前端分页);状态枚举与下钻口径见
 *   `./metricModel.ts`,本模块只引用常量,不重复定义;
 * - 证照临期:CRED 一店一档读接口,返回原始档案(含 `archive.license.validTo`),
 *   临期判定与天数阈值在 `./metricModel.ts`(父 agent 裁决 `LICENSE_EXPIRING_DAYS = 30`);
 * - 信用分:CRED「我的信用分」(登录主体维度,不传 subjectId)。
 *
 * 为什么信用分不用 ACC-9:本任务书把「ACC-9」列为信用分来源,但 ACC-9(`GET /acc/me`)
 * 的出参 `Account` 只有 accountId / role / 实名状态 / 钱包状态等,**没有任何信用分字段**
 * (`packages/api-client/src/generated/acc.d.ts:1185-1206`、`docs/api/04-接口文档.md:85`);
 * 信用分的契约来源是 CRED-13 `GET /cred/score/mine`
 * (`docs/api/04-接口文档.md:115`、生成物 `cred.d.ts:1183`)。本组按契约实值取数,
 * 该口径冲突已写入交付 NEEDS,由父 agent 裁定是否补 ACC 契约。
 *
 * 签名约定(六个经营端数据模块一致):
 * - 读:导出 `useXxx(...)`,返回查询层的 `UseApiQueryResult<T>`,四态仍由 `RequestState`
 *   表达,本模块不另造状态;
 * - 工作台只有下钻与展示,没有写操作,故本模块不导出写函数。
 *
 * 类型一律取契约生成物(`packages/api-client/src/generated`),不手写同形 DTO。
 */
import { ApiError, cred as credApi, trade as tradeApi } from '@minsheng/api-client'
import { queryKeys, useApiQuery, withQueryParams } from '../../../query'
import type { UseApiQueryResult } from '../../../query'
import { PENDING_ACCEPTANCE_STATUS, PENDING_SHIPMENT_STATUS } from './metricModel'
import type { MerchantArchiveDetail, MyCreditScore } from './metricModel'

// 任务 1.2 的既有出口保留:其他组按 `features/manage/dashboard/data` 取类型时不因本次拆分改导入路径
export type { MerchantArchiveDetail, MyCreditScore, OrderStatus } from './metricModel'

/**
 * 工作台取数入参。
 *
 * `merchantId` 是 CRED-5 的路径参数,由页面按当前登录商户给出;空串或不合白名单时该查询
 * 不发请求(与 `features/shop-detail/data/merchant.ts` 同一口径,另加路径段注入防护)。
 * 其余三个指标不依赖商户编号。
 *
 * 文档缺口(交付 NEEDS):当前会话契约(ACC-9)只下发 accountId,没有「我的商户编号」,
 * 故 M-01 页面无法自行解析 `merchantId`;本模块不猜、不把 accountId 冒充 merchantId,
 * 由页面以入参承接(为空 / 非法时证照卡显示「商户编号未就绪」而不是发一条必然 3006
 * 或可注入路径段的请求)。
 */
export interface DashboardParams {
  /** 当前商户编号(证照临期指标用) */
  readonly merchantId: string
}

/**
 * 商户编号白名单:CRED-5 的路径参数会被拼进 `/cred/merchants/${merchantId}`
 * (`packages/api-client/src/endpoints/cred/index.ts:88-93`),M-01 后续允许从
 * `?merchantId=` 读取时必须防路径段注入,故只接受字母 / 数字 / 下划线 / 连字符,
 * 长度 1~64。不合规的编号一律不发请求。
 */
const MERCHANT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** 商户编号是否可用于 CRED-5 路径(空串与非法值都返回 false) */
export function isValidMerchantId(merchantId: string): boolean {
  return MERCHANT_ID_PATTERN.test(merchantId)
}

/**
 * 待办计数只取 1 条:指标值只关心 `PageResult.total`,
 * 拉一整页既浪费带宽,也诱导前端用「当前页条数」冒充总数。
 */
const COUNT_PAGE = { page: 1, pageSize: 1 } as const

/**
 * 待发货计数的查询键:键根 + 与请求同一份参数。
 * 参数并进键后,同一个订单列表端点的不同状态筛选各自缓存,失效时仍可用键根前缀一并失效。
 */
export const pendingShipmentCountKey = withQueryParams(queryKeys.trade.listOrders, {
  ...COUNT_PAGE,
  status: PENDING_SHIPMENT_STATUS,
})

/** 待验收计数的查询键(同上,状态不同) */
export const pendingAcceptanceCountKey = withQueryParams(queryKeys.trade.listOrders, {
  ...COUNT_PAGE,
  status: PENDING_ACCEPTANCE_STATUS,
})

/** 证照指标的查询键:一店一档键根 + `merchantId`(与店铺档案页共用同一份缓存) */
export const licenseArchiveKey = (merchantId: string) =>
  withQueryParams(queryKeys.cred.getMerchants, { merchantId })

/**
 * 待发货订单数(端点函数直接调用形式)。
 * 端点内部经唯一的 `request()`,本函数不拼路径、不判业务码。
 */
export async function loadPendingShipmentCount(): Promise<number> {
  const page = await tradeApi.listOrders({ ...COUNT_PAGE, status: PENDING_SHIPMENT_STATUS })
  return page.total
}

/** 待验收订单数(同上) */
export async function loadPendingAcceptanceCount(): Promise<number> {
  const page = await tradeApi.listOrders({ ...COUNT_PAGE, status: PENDING_ACCEPTANCE_STATUS })
  return page.total
}

/** 证照档案(一店一档读接口):交给调用方的仍是原始档案,临期判定在 metricModel */
export async function loadLicenseArchive(merchantId: string): Promise<MerchantArchiveDetail> {
  // 双保险:即使调用方绕过 hook 直接调本函数,也不把非法路径段拼进请求
  if (!isValidMerchantId(merchantId)) {
    throw new ApiError('商户编号不合法，已停止取数', { kind: 'business', code: 1001 })
  }
  return credApi.getMerchants(merchantId)
}

/** 我的信用分(登录主体维度) */
export async function loadCreditScore(): Promise<MyCreditScore> {
  return credApi.listScoreMine()
}

/**
 * 四路取数的注入面。
 *
 * 生产路径用下面的 `DEFAULT_DASHBOARD_LOADERS`;测试可注入替身把「并行取数 / 单指标失败」
 * 确定化(与 `features/home` 各组件的 `load` 注入同一做法),而不必起 Service Worker。
 */
export interface DashboardLoaders {
  /** 待发货计数 */
  readonly loadPendingShipmentCount: () => Promise<number>
  /** 待验收计数 */
  readonly loadPendingAcceptanceCount: () => Promise<number>
  /** 证照档案(入参为商户编号) */
  readonly loadLicenseArchive: (merchantId: string) => Promise<MerchantArchiveDetail>
  /** 我的信用分 */
  readonly loadCreditScore: () => Promise<MyCreditScore>
}

/** 生产取数:四个端点函数各一条,互不聚合 */
export const DEFAULT_DASHBOARD_LOADERS: DashboardLoaders = {
  loadPendingShipmentCount,
  loadPendingAcceptanceCount,
  loadLicenseArchive,
  loadCreditScore,
}

/**
 * 待发货指标卡查询。
 * 失败只让本指标进入错误态,不影响其余三个指标(D3 的独立降级)。
 */
export function usePendingShipmentCount(
  load: () => Promise<number> = loadPendingShipmentCount,
): UseApiQueryResult<number> {
  return useApiQuery<number>({
    queryKey: pendingShipmentCountKey,
    query: load,
  })
}

/** 待验收指标卡查询(失败只降级本卡) */
export function usePendingAcceptanceCount(
  load: () => Promise<number> = loadPendingAcceptanceCount,
): UseApiQueryResult<number> {
  return useApiQuery<number>({
    queryKey: pendingAcceptanceCountKey,
    query: load,
  })
}

/**
 * 证照档案查询(CRED-5 读接口):返回原始档案,临期判定与文案由 `./metricModel.ts` 处理。
 * `merchantId` 为空或不合白名单时 `enabled: false`,不发 `/cred/merchants/` 这种无意义 /
 * 可注入路径段的请求。
 */
export function useLicenseArchive(
  merchantId: string,
  load: (merchantId: string) => Promise<MerchantArchiveDetail> = loadLicenseArchive,
): UseApiQueryResult<MerchantArchiveDetail> {
  return useApiQuery<MerchantArchiveDetail>({
    queryKey: licenseArchiveKey(merchantId),
    query: () => load(merchantId),
    enabled: isValidMerchantId(merchantId),
  })
}

/** 信用分指标卡查询(CRED-13 我的信用分,登录主体维度) */
export function useCreditScore(
  load: () => Promise<MyCreditScore> = loadCreditScore,
): UseApiQueryResult<MyCreditScore> {
  return useApiQuery<MyCreditScore>({
    queryKey: queryKeys.cred.listScoreMine,
    query: load,
  })
}

/** 工作台四个指标各自的查询结果(每一份都可独立处于加载 / 错误 / 成功态) */
export interface DashboardMetricQueries {
  readonly pendingShipment: UseApiQueryResult<number>
  readonly pendingAcceptance: UseApiQueryResult<number>
  readonly licenseArchive: UseApiQueryResult<MerchantArchiveDetail>
  readonly creditScore: UseApiQueryResult<MyCreditScore>
}

/**
 * 工作台指标聚合入口:四条查询并行发起,任一失败只让对应指标卡进入错误态(D3)。
 *
 * 本 hook 只做「把四个查询打包返回」,不合并 `RequestState`——合并会重新造一个
 * 「部分失败」状态,页面反而无法逐个降级。
 */
export function useDashboardMetrics(
  { merchantId }: DashboardParams,
  loaders: DashboardLoaders = DEFAULT_DASHBOARD_LOADERS,
): DashboardMetricQueries {
  const pendingShipment = usePendingShipmentCount(loaders.loadPendingShipmentCount)
  const pendingAcceptance = usePendingAcceptanceCount(loaders.loadPendingAcceptanceCount)
  const licenseArchive = useLicenseArchive(merchantId, loaders.loadLicenseArchive)
  const creditScore = useCreditScore(loaders.loadCreditScore)

  return { pendingShipment, pendingAcceptance, licenseArchive, creditScore }
}

export default useDashboardMetrics
