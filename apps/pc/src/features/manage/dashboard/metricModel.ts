/**
 * 经营工作台指标口径(openspec 变更 add-manage-backoffice-pages · 任务 4.1 / 4.2;
 * spec Requirement「商户工作台概览与待办」、design.md D3 / D7)。
 *
 * 本模块只放**纯口径**,不取数、不渲染:
 * - 订单状态口径:待发货 = `PAID`(已付款、卖家尚未发货),待验收 = `PENDING_ACCEPTANCE`
 *   (已发货、买家 48h 内待验收)。两个取值逐字取自契约状态机
 *   `services/trade/docs/openapi.yaml:922-928` 与生成物
 *   `packages/api-client/src/generated/trade.d.ts:1220-1228`,不自行拼字符串;
 * - 下钻路径:统一取 `routes/paths.ts` 的既有常量(页面不写路径字面量),
 *   订单页查询键固定为 `status`;
 * - 证照临期:父 agent 裁决「`validTo - 今天 ≤ 30 天` 记为临期」,天数阈值固化为
 *   `LICENSE_EXPIRING_DAYS = 30`(design.md D7),不得在别处另写天数;
 * - 展示值:计数类待办为 0 时返回 `null`,由卡片组件整卡不渲染(spec
 *   「无待办时不留空壳」);信用分不是待办计数,0 分仍必须渲染为「0 分」。
 *
 * 日期口径:契约的 `validTo` 是 `format: date`(如 `2030-12-31`),无时分秒;
 * 因此「今天」也按**本地日历日**归一到 UTC 零点再相减,避免时区把边界日算错。
 */
import type { cred, trade } from '@minsheng/api-client/src/generated'
import { MANAGE_LICENSE_PATH, MANAGE_ORDERS_PATH, MANAGE_PROFILE_PATH } from '../../../routes/paths'

/** 一店一档聚合(CRED-5 读接口):证照临期指标的原始数据来源 */
export type MerchantArchiveDetail = cred.components['schemas']['MerchantDetail']

/** 我的信用分(CRED-13):信用分指标的原始数据来源 */
export type MyCreditScore = cred.components['schemas']['ScoreMineResult']

/** 订单状态(TRADE 9 值状态机):待办计数按它筛选 */
export type OrderStatus = trade.components['schemas']['OrderStatus']

/** 订单页筛选键:与订单页约定固定为 `status`(任务 4.2) */
export const ORDER_STATUS_QUERY_KEY = 'status'

/**
 * 待发货订单状态:`PAID`(已付款 → 等待卖家发货)。
 * 依据:`services/trade/docs/openapi.yaml:922-928` 状态机「PENDING_PAYMENT → PAID →
 * SHIPPED → PENDING_ACCEPTANCE → COMPLETED」;生成物同值见 `trade.d.ts:1228`。
 */
export const PENDING_SHIPMENT_STATUS: OrderStatus = 'PAID'

/**
 * 待验收订单状态:`PENDING_ACCEPTANCE`(已发货 → 买家 48h 内待验收)。
 * 依据同上(状态机与生成物枚举)。
 */
export const PENDING_ACCEPTANCE_STATUS: OrderStatus = 'PENDING_ACCEPTANCE'

/**
 * 证照临期阈值(天):`validTo - 今天 ≤ 30` 记为临期(父 agent 裁决,design.md D7)。
 * 测试与实现都引用本常量,不在别处出现 30 这个字面量。
 */
export const LICENSE_EXPIRING_DAYS = 30

/** 一天的毫秒数(日期差换算用,不参与业务口径) */
const MILLIS_PER_DAY = 24 * 60 * 60 * 1000

/** 契约 `format: date` 的固定形状 `YYYY-MM-DD` */
const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** 把「今天」折算成本地日历日的 UTC 零点毫秒数(不受当前时分秒影响) */
function localDayStartUtc(today: Date): number {
  return Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
}

/**
 * 距离证照到期还有多少天(`validTo - 今天`,按日历日取整)。
 * - 无有效期 / 格式不是 `YYYY-MM-DD` → `null`(无法判断,不猜);
 * - 已过期 → 负数(仍满足「≤ 30 天」,按临期处理,见 `isLicenseExpiring`)。
 */
export function daysUntilValidTo(validTo: string | undefined, today: Date): number | null {
  if (validTo === undefined) return null
  const matched = DATE_ONLY_PATTERN.exec(validTo)
  if (matched === null) return null

  const year = Number(matched[1])
  const month = Number(matched[2])
  const day = Number(matched[3])
  const target = Date.UTC(year, month - 1, day)
  return Math.round((target - localDayStartUtc(today)) / MILLIS_PER_DAY)
}

/**
 * 证照是否临期:`validTo - 今天 ≤ LICENSE_EXPIRING_DAYS`。
 * 有效期缺失 / 不可解析时不判临期(也不冒充「正常」,由页面决定如何说明)。
 */
export function isLicenseExpiring(validTo: string | undefined, today: Date): boolean {
  const days = daysUntilValidTo(validTo, today)
  return days !== null && days <= LICENSE_EXPIRING_DAYS
}

/**
 * 订单指标的下钻地址:订单处理页 + `status=<实际枚举值>`。
 * 使用 `URLSearchParams` 统一编码,不手工拼 `?status=`(值来自枚举,但仍按查询串规则编码)。
 */
export function ordersDrilldownPath(status: OrderStatus): string {
  const search = new URLSearchParams({ [ORDER_STATUS_QUERY_KEY]: status })
  return `${MANAGE_ORDERS_PATH}?${search.toString()}`
}

/**
 * 四张指标卡的下钻目标(页面只引用本表,不写路径字面量)。
 * - 待发货 / 待验收 → 订单处理页并带状态筛选(任务 4.2);
 * - 证照临期 → 证照上传 / OCR 页(父 agent 裁决);
 * - 信用分 → 档案维护页(父 agent 裁决:信用分/档案同页)。
 */
export const DASHBOARD_DRILLDOWN = {
  pendingShipment: ordersDrilldownPath(PENDING_SHIPMENT_STATUS),
  pendingAcceptance: ordersDrilldownPath(PENDING_ACCEPTANCE_STATUS),
  license: MANAGE_LICENSE_PATH,
  credit: MANAGE_PROFILE_PATH,
} as const

/** 指标卡的展示值(已格式化文本 + 单位 + 副信息);`null` 表示该项不渲染 */
export interface MetricPresentation {
  /** 指标值文本(由本模块格式化,展示件不拼业务格式) */
  readonly value: string
  /** 可选单位(如「单」「张」「分」) */
  readonly unit?: string
  /** 可选副信息(口径说明、到期日等) */
  readonly hint?: string
}

/**
 * 计数类待办的展示值:计数为 0(或非法)时返回 `null` → 整卡不渲染。
 * 这是 spec「无待办时不留空壳」在本模块的唯一落点,卡片组件不自行判断 0。
 */
function todoCountPresentation(
  count: number,
  unit: string,
  hint: string,
): MetricPresentation | null {
  if (!Number.isFinite(count) || count <= 0) return null
  return { value: String(count), unit, hint }
}

/** 待发货指标:已付款待发货订单数;0 单不渲染 */
export function pendingShipmentPresentation(count: number): MetricPresentation | null {
  return todoCountPresentation(count, '单', '已付款、等待发货的订单')
}

/** 待验收指标:已发货待验收订单数;0 单不渲染 */
export function pendingAcceptancePresentation(count: number): MetricPresentation | null {
  return todoCountPresentation(count, '单', '已发货、等待买家验收的订单')
}

/**
 * 证照临期指标:执照在 `LICENSE_EXPIRING_DAYS` 天内到期时显示「1 张」并给出到期日;
 * 不临期 / 无有效期时返回 `null`(该待办为 0,整卡不渲染)。
 */
export function licenseExpiringPresentation(
  detail: MerchantArchiveDetail,
  today: Date,
): MetricPresentation | null {
  const validTo = detail.archive?.license?.validTo
  if (validTo === undefined || !isLicenseExpiring(validTo, today)) return null
  return { value: '1', unit: '张', hint: `营业执照有效期至 ${validTo}` }
}

/**
 * 信用分指标:信用分不是「待办计数」,0 分也照常渲染(与计数为 0 时隐藏形成对照,
 * 测试据此证明「未渲染」与「渲染了但为 0」是两种可区分的状态)。
 */
export function creditScorePresentation(score: MyCreditScore): MetricPresentation {
  return { value: String(score.score), unit: '分', hint: '当前登录主体的信用分' }
}
