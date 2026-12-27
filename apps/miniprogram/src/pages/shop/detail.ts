/**
 * 一店一档(P-04,任务 2.4)的逻辑层:取数、分态与视图模型。
 *
 * 本文件只做四件事,`.vue` 只负责装配(R8):
 * 1. 契约取数:主信息 `GET /cred/merchants/{merchantId}` 一次取全档案
 *    (`MerchantDetail.archive` / `commitment` / `ageGate`);价目表按契约既有
 *    `GET /cred/merchants/{merchantId}/price` 独立装载(docs/02 §五 P-04 的第二个数据块,
 *    非本页自造接口),主信息不因价目表失败而回退;
 * 2. 分态:`3006`(业务码)/ HTTP 404 → 专用「店不存在」态;链接缺 `merchantId` → 专用
 *    「缺少店铺编号」态(不发请求、不冒充店不存在);`200` 但 `archive` 为空 → 空态;
 *    其余错误 → 错误态(`describeRequestError` 出文案);三者 MUST 分开,不把不存在画成空档案;
 * 3. 视图模型:只输出契约字段的白名单(证照 / 处罚 / 抽检 / 投诉率 / 好评率 / 信用分 /
 *    异常标记 / 承诺 / 禁购),契约外字段(联系方式、证件号等)一律不进入模板;
 * 4. 口径 P-20:溯源/后厨入口按前端固定路由拼接、不做本人视图分叉;本页引用处标注
 *    `口径 P-20`(小程序路由表当前没有这两页,故不渲染假入口,见 NEEDS)。
 * 5. 脱敏态:按契约 `realNameStatus` / `desensitized` 判定(两者都可选,顶层优先、
 *    回落 `MerchantArchive`);标记表明脱敏时给出说明,标记缺省时原样展示并注明「未经判定」,
 *    MUST NOT 由前端推断已实名 / 未实名(design D8、spec「标记缺省不臆断」)。
 *
 * 类型全部取自契约生成物(`@minsheng/api-client` 的 cred 端点返回值),不手写同形 DTO。
 */

import { ApiError, cred } from '@minsheng/api-client'
import { DATE_PLACEHOLDER, formatDate } from '@minsheng/shared'
import type { RequestErrorCopy } from '../../request'
import { describeRequestError } from '../../request'
import { parseMerchantDetailQuery } from '../../router'
import type { RawQuery } from '../../router'

/** `GET /cred/merchants/{merchantId}` 的成功数据(`MerchantDetail`) */
export type MerchantDetail = Awaited<ReturnType<typeof cred.getMerchants>>

/** `GET /cred/merchants/{merchantId}/price` 的成功数据(`PriceListQueryResult`) */
export type PriceListQueryResult = Awaited<ReturnType<typeof cred.getMerchantsPrice>>

/** 档案主体(`MerchantArchive`) */
export type MerchantArchive = NonNullable<MerchantDetail['archive']>

/** 价目条目(`PriceListItem`) */
export type PriceListItem = NonNullable<NonNullable<PriceListQueryResult['items']>[number]>

/**
 * 主信息区的六种状态:比四态容器多两个专用态 —— `not-found`(404 / 3006)与
 * `missing-param`(链接未带 `merchantId`);两者 MUST 互斥,不共用标题与面板。
 */
export type ShopMainState = 'loading' | 'ready' | 'empty' | 'error' | 'not-found' | 'missing-param'

/** 价目表区独立装载的四种状态 */
export type ShopPriceState = 'loading' | 'ready' | 'empty' | 'error'

/** 四态容器 `DataState` 接受的状态名 */
export type DataViewState = 'loading' | 'ready' | 'empty' | 'error'

/** 错误态归类的两种文案档位(与 `DataState` 的 `errorKind` 同口径) */
export type DataErrorKind = 'network' | 'service'

/** 「店不存在」业务码(services/_common/openapi.yaml 的 ErrorCode:3006 对象不存在) */
export const SHOP_NOT_FOUND_CODE = 3006

/** 专用「店不存在」态文案:与空态、缺参态 MUST 不同 */
export const SHOP_NOT_FOUND_TITLE = '店不存在'
export const SHOP_NOT_FOUND_DESC = '该店铺可能已下架，请返回找好店重新选择。'

/**
 * 专用缺参态文案:链接未带 `merchantId` 只表示入口参数不完整,不代表店铺不存在。
 * MUST NOT 与 `SHOP_NOT_FOUND_TITLE` 共用标题,也不得借用通用空态(`DataState`)文案。
 */
export const SHOP_MISSING_PARAM_TITLE = '缺少店铺编号'
export const SHOP_MISSING_PARAM_DESC = '链接未携带店铺编号，请从找好店重新进入并选择一家店铺。'
/** 缺参面板的动作文案:去路是找好店(与空档案态各自一套,不互相借用) */
export const SHOP_MISSING_PARAM_ACTION_TEXT = '返回找好店'

/** 空档案态引导动作文案 */
export const SHOP_EMPTY_ACTION_TEXT = '返回找好店'

/**
 * 空档案态的标题与说明(design D6:本页场景文案显式传给 `DataState`)。
 *
 * `200` + 空档案是「店铺存在但暂无公示」,与「店不存在」「缺少店铺编号」都不是一回事,
 * 也 MUST NOT 借用 `DataState` 的通用默认「暂无内容 / 换个筛选条件或稍后再试」——
 * 本页根本没有筛选控件,那句默认文案会误导用户去改一个不存在的条件(BUG-008 同类问题)。
 */
export const SHOP_EMPTY_TITLE = '暂无公示档案'
export const SHOP_EMPTY_DESCRIPTION =
  '该店铺档案暂无公示内容，可稍后再查看，或返回找好店重新选择'

/** 价目表空态标题(design D6:本页没有筛选控件,不得沿用「暂无内容 / 换个筛选条件」) */
export const SHOP_PRICE_EMPTY_TITLE = '暂无公示价目表'

/** 价目表空态说明(不与主信息空态共用一句话,也不借用筛选话术) */
export const SHOP_PRICE_EMPTY_DESCRIPTION = '该店暂未公示价目表，可稍后再查看'

/** 契约 `MerchantRealNameStatus` 的枚举取值(CRED-04 写死,不新增未定义取值) */
export type MerchantRealNameStatus = NonNullable<MerchantArchive['realNameStatus']>

/** `realNameStatus` 枚举 → 展示文案:只映射契约已定义的三个取值 */
export const REAL_NAME_STATUS_TEXT: Readonly<Record<MerchantRealNameStatus, string>> = {
  UNREALNAMED: '未实名',
  REALNAMING: '审核中',
  REALNAMED: '已实名',
}

/** 脱敏说明:契约 `desensitized=true` 或实名状态为「未实名」时展示 */
export const SHOP_DESENSITIZED_NOTE =
  '该档案为脱敏版：姓名、证照号、联系方式等敏感字段已由服务端脱敏，页面按服务端返回值原样展示'

/** 标记缺省说明:两个标记都没返回时只注明未经判定,不推断已实名 / 未实名 */
export const SHOP_MASKING_UNJUDGED_NOTE =
  '契约未返回实名状态与脱敏标记，脱敏状态未经判定；以下字段按服务端返回值原样展示'

/** 脱敏态三档:desensitized = 标记表明已脱敏;clear = 标记表明未脱敏;unknown = 标记缺省 */
export type MaskingState = 'desensitized' | 'clear' | 'unknown'

/** 一店一档的脱敏视图:只由契约标记决定,前端不自行推断实名 */
export interface MaskingView {
  readonly state: MaskingState
  /** `realNameStatus` 的映射文案;缺省为 null */
  readonly realNameStatusText: string | null
  /** `desensitized` 原样值;缺省为 null(不用 false 顶替「没返回」) */
  readonly desensitized: boolean | null
  /** 说明文案:脱敏 / 未经判定时给出,标记表明未脱敏时为 null */
  readonly noteText: string | null
}

/** 视图层的一条档案信息:只含契约字段,不含联系方式 / 证件号等契约外字段 */
export interface ArchiveView {
  readonly merchantId: string
  readonly name: string
  readonly category: string
  readonly licenseNo: string | null
  readonly licenseValidTo: string | null
  readonly punishments: readonly string[]
  readonly inspections: readonly string[]
  readonly complaintRateText: string
  readonly reviewRateText: string
  readonly creditScoreText: string
  readonly anomalyTags: readonly string[]
  /** 脱敏态:按契约 `realNameStatus` / `desensitized` 判定,标记缺省时落 unknown */
  readonly masking: MaskingView
}

/** 视图层的一条价目 */
export interface PriceItemView {
  readonly name: string
  readonly spec: string
  readonly unit: string
  readonly priceText: string
}

/** 页面渲染所需的完整视图模型(计算属性产出,模板不读原始契约对象) */
export interface ShopDetailModel {
  readonly merchantId: string | null
  readonly mainState: ShopMainState
  readonly mainDataState: DataViewState
  readonly errorKind: DataErrorKind
  readonly errorMessage: string | null
  readonly archive: ArchiveView | null
  readonly commitmentText: string | null
  readonly ageGateText: string | null
  readonly priceState: ShopPriceState
  readonly priceItems: readonly PriceItemView[]
  readonly priceVersionText: string | null
  readonly priceErrorMessage: string | null
  readonly priceErrorKind: DataErrorKind
}

/**
 * `merchantId` 是路径参数(docs/02 §五:must encodeURIComponent);端点函数只做契约路径拼接,
 * 编码留在页面逻辑层,避免特殊字符把路径打断成两段。
 */
export const encodeMerchantId = (merchantId: string): string => encodeURIComponent(merchantId)

/** 主信息一次取全:一个请求拿 `archive` / `commitment` / `ageGate` */
export const fetchMerchantDetail = (merchantId: string): Promise<MerchantDetail> =>
  cred.getMerchants(encodeMerchantId(merchantId))

/** 价目表独立装载:契约既有 `/price`(含更新历史),与主信息分开发请求 */
export const fetchPriceList = (merchantId: string): Promise<PriceListQueryResult> =>
  cred.getMerchantsPrice(encodeMerchantId(merchantId))

/** 契约 `NotFound` 的判据:业务码 3006 或 HTTP 404(与 PC `DataStateBoundary` 缺省判据同源) */
export const isShopNotFound = (error: unknown): boolean =>
  error instanceof ApiError &&
  (error.code === SHOP_NOT_FOUND_CODE || error.status === 404)

/** 业务码 / HTTP 状态之外的错误归为服务错误;只有网络与超时才算网络错误 */
export const toDataErrorKind = (copy: RequestErrorCopy | null): DataErrorKind =>
  copy?.kind === 'network' || copy?.kind === 'timeout' ? 'network' : 'service'

/** 主信息状态 → `DataState` 状态(不存在 / 缺参两个专用态由页面自己的面板渲染,不进四态容器) */
export const toMainDataState = (state: ShopMainState): DataViewState =>
  state === 'not-found' || state === 'missing-param' ? 'empty' : state

/** 空串按缺失处理,模板不渲染空白行 */
const readText = (value: string | undefined): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null

/**
 * `200` 但档案为空:与「店不存在」分开判,避免把存在但无公示的店画成不存在。
 *
 * 「空」按可展示字段判定:证照 / 处罚 / 抽检 / 三项比率 / 异常标记全无才算空。
 * 只在别的聚合字段(如 priceList)有值、archive 缺失时也算空,不拿其它区冒充档案。
 */
export const isEmptyArchive = (detail: MerchantDetail | null | undefined): boolean => {
  if (detail === null || detail === undefined) return true
  const archive = detail.archive
  // 契约对象字段可空:服务端可能显式回 `null`(与未下发同义),两者都按「无档案」处理
  if (archive === null || archive === undefined) return true
  const hasText =
    readText(archive.merchantId) !== null ||
    readText(archive.name) !== null ||
    readText(archive.category) !== null
  const hasNumber =
    typeof archive.creditScore === 'number' ||
    typeof archive.complaintRate === 'number' ||
    typeof archive.reviewRate === 'number'
  const hasLists =
    (archive.punishments?.length ?? 0) > 0 ||
    (archive.inspections?.length ?? 0) > 0 ||
    (archive.anomalyTags?.length ?? 0) > 0
  const hasLicense =
    readText(archive.license?.licenseNo) !== null || readText(archive.license?.validTo) !== null
  return !hasText && !hasNumber && !hasLists && !hasLicense
}

/** 百分比:契约是 0~1 小数(好评率 0.95 → 95.00%);缺失显示破折号 */
export const formatRate = (value: number | undefined): string =>
  typeof value === 'number' && Number.isFinite(value) ? `${(value * 100).toFixed(2)}%` : '—'

/** 信用分:整数不补小数位,带小数保留一位(90 → 90,90.5 → 90.5) */
export const formatScore = (value: number | undefined): string => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
  return Number.isInteger(value) ? String(value) : value.toFixed(1)
}

/** 契约字符串小数的十进制字面量校验:不接受空串、十六进制、科学计数法等非十进制写法 */
const DECIMAL_STRING_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/

/**
 * 金额:契约 `PriceListItem.price` 是字符串小数(元),统一两位小数展示。
 *
 * - string:先校验十进制字面量,再按数值 `toFixed(2)` 输出,避免直接拼接原串把 `"15.5"`
 *   显示成 `¥15.5`,也避免二进制浮点尾数泄漏到展示文案;
 * - number:保持既有行为;
 * - 空串 / 非数字 / NaN / Infinity / null / undefined → `—`。
 */
export const formatMoney = (value: string | number | null | undefined): string => {
  if (typeof value === 'string') {
    const text = value.trim()
    if (!DECIMAL_STRING_PATTERN.test(text)) return '—'
    const amount = Number(text)
    return Number.isFinite(amount) ? `¥${amount.toFixed(2)}` : '—'
  }
  return typeof value === 'number' && Number.isFinite(value) ? `¥${value.toFixed(2)}` : '—'
}

/**
 * 脱敏态判定(契约唯一事实源):
 * - 取值来源:`MerchantDetail` 顶层优先,缺省回落到 `MerchantArchive`(两处 schema 都有这两个可选字段);
 * - 判定:`desensitized === true` 或 `realNameStatus === 'UNREALNAMED'` → 脱敏版;
 * - 两标记都缺省 → `unknown`,原样展示字段并注明「未经判定」,MUST NOT 推断已实名 / 未实名;
 * - `desensitized === false` 与实名状态任一存在 → `clear`(契约已给出判定,不额外说明)。
 *
 * 注意:`REALNAMING`(审核中)不是契约定义的「脱敏」取值,只按枚举原文展示、不推断脱敏。
 */
export const toMaskingView = (detail: MerchantDetail): MaskingView => {
  const status = detail.realNameStatus ?? detail.archive?.realNameStatus
  const desensitized = detail.desensitized ?? detail.archive?.desensitized ?? null

  if (desensitized === true || status === 'UNREALNAMED') {
    return {
      state: 'desensitized',
      realNameStatusText: status === undefined ? null : REAL_NAME_STATUS_TEXT[status],
      desensitized,
      noteText: SHOP_DESENSITIZED_NOTE,
    }
  }
  if (status === undefined && desensitized === null) {
    return { state: 'unknown', realNameStatusText: null, desensitized: null, noteText: SHOP_MASKING_UNJUDGED_NOTE }
  }
  return {
    state: 'clear',
    realNameStatusText: status === undefined ? null : REAL_NAME_STATUS_TEXT[status],
    desensitized,
    noteText: null,
  }
}

/** 档案主体 → 视图模型:字段白名单,契约外字段不进入模板 */
export const toArchiveView = (detail: MerchantDetail): ArchiveView | null => {
  const archive = detail.archive
  // 可空对象字段:null 与 undefined 同为「未下发」,不展示该区
  if (archive === null || archive === undefined) return null
  return {
    merchantId: archive.merchantId,
    name: archive.name,
    category: archive.category,
    licenseNo: readText(archive.license?.licenseNo),
    licenseValidTo: readText(archive.license?.validTo),
    punishments: [...(archive.punishments ?? [])],
    inspections: [...(archive.inspections ?? [])],
    complaintRateText: formatRate(archive.complaintRate),
    reviewRateText: formatRate(archive.reviewRate),
    creditScoreText: formatScore(archive.creditScore),
    anomalyTags: [...(archive.anomalyTags ?? [])],
    masking: toMaskingView(detail),
  }
}

/**
 * 履约承诺(`CommitmentResult.status`)的展示文案;缺省返回 null。
 *
 * 契约 `MerchantDetail.commitment` 是可选对象,服务端未承诺时可能**显式回 `null`**
 * (P-04 实测 `data.commitment=null`)。`null` 与 `undefined` 一视同仁地当「无该字段」:
 * 不展示承诺行,也 MUST NOT 臆断成「未承诺」;直接读 `null.status` 会抛 `TypeError`,
 * 使整页渲染中断、加载骨架永不退出 —— 所以这里是判空而不是 `??` 裹一层默认值。
 */
export const toCommitmentText = (
  commitment: MerchantDetail['commitment'] | null,
): string | null => {
  if (commitment === null || commitment === undefined) return null
  if (commitment.status === 'COMMITTED') return '未成年人禁入承诺：已签署'
  if (commitment.status === 'REVOKED') return '未成年人禁入承诺：已撤销'
  return `未成年人禁入承诺：${commitment.status}`
}

/**
 * 禁购标记(`AgeGateResult.restricted`)的展示文案;缺省返回 null。
 *
 * `ageGate` 同为可选对象且服务端可能回 `null`:与 `undefined` 同样按「无该字段」处理,
 * 不展示该行,也不臆断成「未开启」(spec「标记缺省不臆断」)。
 */
export const toAgeGateText = (ageGate: MerchantDetail['ageGate'] | null): string | null => {
  if (ageGate === null || ageGate === undefined) return null
  return ageGate.restricted ? '未成年人禁购标记：已开启' : '未成年人禁购标记：未开启'
}

/** 价目条目 → 视图模型 */
export const toPriceItemViews = (
  items: PriceListQueryResult['items'],
): readonly PriceItemView[] =>
  (items ?? []).map((item: PriceListItem) => ({
    name: item.name,
    spec: readText(item.spec) ?? '',
    unit: readText(item.unit) ?? '',
    priceText: formatMoney(item.price),
  }))

/**
 * 价目表版本行:版本号 + 更新日期(只取日期,不擅自加时分)。
 *
 * `updatedAt` 是契约 `format: date-time`,MUST 按 `Asia/Shanghai` 换算后再取日期
 * (spec「时间展示口径」):`2026-01-15T22:30:00Z` 应展示为 `2026-01-16`,直接截取 UTC
 * 字面量会差一天。口径与订单 / 商品 / 我的 / 物流同源,统一走 `@minsheng/shared` 的 `formatDate`。
 */
export const toPriceVersionText = (result: PriceListQueryResult | null): string | null => {
  if (result === null) return null
  const updatedAt = readText(result.updatedAt)
  const updatedDate = updatedAt === null ? null : formatDate(updatedAt)
  if (updatedDate === null || updatedDate === DATE_PLACEHOLDER) return `版本 v${result.version}`
  return `版本 v${result.version} · 更新于 ${updatedDate}`
}

/** 把任意异常翻译成页面文案(401 / 429 等分流口径由请求层唯一提供) */
export const describeShopError = (error: unknown): RequestErrorCopy =>
  describeRequestError(error)

/**
 * 解析页面 query:只认契约路径参数名 `merchantId`;缺失 / 空串 / 非契约名(`id`)均返回 null,
 * 页面据此落专用「缺少店铺编号」态(不白屏、不发无意义请求、不冒充「店不存在」)。
 */
export const parseShopQuery = (query: RawQuery = {}): string | null =>
  parseMerchantDetailQuery(query)?.merchantId ?? null

/*
 * 口径 P-20:溯源/后厨入口按前端固定路由拼接、不做本人视图分叉。
 * 契约 `MerchantArchive` 没有入口标识字段,P-20 的默认取值是「前端固定拼接」;但小程序
 * 14 条路由(`pages.json` / `router/routes.ts`,本组只读)里没有溯源页与后厨页,
 * 现在渲染入口只会产出死链。故本页不渲染假入口,待路由补齐后在此追加固定路径即可,
 * 仍不按登录者是否店主分叉。
 */
