/**
 * 经营端「档案与价目表维护」数据注入模块(openspec 变更 add-manage-backoffice-pages ·
 * 任务 1.2;spec Requirement「档案与价目表维护」、design.md D1 / D2 / D6)。
 *
 * 取数只经端点函数,页面不直连 `request()`(D2):
 * - 商户档案:`cred.getMerchants`(CRED-5,一店一档聚合:archive + priceList + commitment + ageGate);
 * - 价目表:`cred.getMerchantsPrice`(CRED-6,含版本与更新历史,供乐观锁取 `version`)。
 *
 * 写操作经意图层(design.md D6):
 * - `saveMerchantProfile`:`PUT /cred/merchants/{merchantId}`(A-03 档案维护);
 * - `savePriceList`:`PUT /cred/merchants/{merchantId}/price`(A-04,版本号乐观锁:
 *   请求体 `version` 必须来自最近一次查询结果,不匹配服务端返回 3007);
 * - 两把键都由调用方的 `useIntentKey` 给出并原样透传,模块内不生成、不轮换键。
 *
 * 「未改动不提交」「价目表改动反映到一店一档公示页」两条都是页面/Spec 行为:
 * 本模块只提供取数与提交函数,不替页面判脏、不写提示文案。
 *
 * 路径安全:`merchantId` 是 CRED-5/6/7 的 URL 路径段,入口按
 * `^[A-Za-z0-9_-]{1,64}$` 校验;不合规的值不发请求(读走 `enabled:false`,
 * 写直接以业务错误拒绝),页面按「商户编号未就绪」处理。判据只有 `isValidMerchantId` 一处。
 *
 * 签名约定(六个经营端数据模块一致):
 * - 读:`useXxx(...)` → `UseApiQueryResult<T>`;
 * - 写:`saveXxx(..., intentKey: string)`。
 */
import { ApiError, cred as credApi } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import { queryKeys, useApiQuery, withQueryParams } from '../../../query'
import type { UseApiQueryResult } from '../../../query'

/**
 * 商户编号白名单:CRED-5/6/7 把 `merchantId` 直接拼进 URL 路径段
 * (`/cred/merchants/${merchantId}`),若 7.1 允许从 `?merchantId=` 取值,
 * 含 `/`、`..`、空白或超长的值会改变请求路径。入口先按同一字符集拦一次,
 * 不合规一律按「商户编号未就绪」处理:不发请求、不露出可提交表单。
 *
 * 取值口径:字母 / 数字 / `_` / `-`,长度 1~64(与既有契约示例 `m_20260825001`、
 * `mer_202601001` 兼容;`mer.1` 这类含点的值也拒绝,宁可未就绪也不拼可疑路径)。
 */
const MERCHANT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** 商户编号是否可安全用作 CRED 路径段(页面与数据层共用同一判据) */
export function isValidMerchantId(merchantId: string): boolean {
  return MERCHANT_ID_PATTERN.test(merchantId)
}

/** 写操作入口的防御:页面已拦一次,数据层再拦一次,避免其他调用方绕过页面拼路径 */
const rejectInvalidMerchantId = (): Promise<never> =>
  Promise.reject(new ApiError('商户编号未就绪，无法保存', { kind: 'business' }))

/** 一店一档聚合(档案区的数据来源) */
export type MerchantProfile = cred.components['schemas']['MerchantDetail']

/** 价目表查询结果(当前价目表 + 更新历史;`version` 是乐观锁依据) */
export type PriceListDetail = cred.components['schemas']['PriceListQueryResult']

/** 档案维护请求体(A-03;至少提交一个更新项由服务端校验) */
export type MerchantProfileUpdate = cred.components['schemas']['MerchantUpdateRequest']

/** 档案维护结果(商户号 + 更新时间) */
export type MerchantProfileUpdateResult = cred.components['schemas']['MerchantUpdateResult']

/** 价目表维护请求体(A-04;`items` + 乐观锁 `version`) */
export type PriceListUpdate = cred.components['schemas']['PriceListUpdateRequest']

/** 价目表维护结果(保存后的当前价目表) */
export type PriceListUpdateResult = cred.components['schemas']['PriceListResult']

/**
 * 档案查询键:一店一档键根 + `merchantId`(与店铺档案页共用同一份缓存)。
 * 查询键常量只来自 `queryKeys`,本模块不另造键根。
 */
export const merchantProfileKey = (merchantId: string) =>
  withQueryParams(queryKeys.cred.getMerchants, { merchantId })

/** 价目表查询键:价目表键根 + `merchantId` */
export const priceListKey = (merchantId: string) =>
  withQueryParams(queryKeys.cred.getMerchantsPrice, { merchantId })

/** 商户档案查询;`merchantId` 空白、含路径字符或超长时不发请求 */
export function useMerchantProfile(merchantId: string): UseApiQueryResult<MerchantProfile> {
  return useApiQuery<MerchantProfile>({
    queryKey: merchantProfileKey(merchantId),
    query: () => credApi.getMerchants(merchantId),
    enabled: isValidMerchantId(merchantId),
  })
}

/** 价目表查询(含历史版本);`merchantId` 空白、含路径字符或超长时不发请求 */
export function usePriceList(merchantId: string): UseApiQueryResult<PriceListDetail> {
  return useApiQuery<PriceListDetail>({
    queryKey: priceListKey(merchantId),
    query: () => credApi.getMerchantsPrice(merchantId),
    enabled: isValidMerchantId(merchantId),
  })
}

/**
 * 保存商户档案(A-03 写操作)。
 *
 * `intentKey` 由 `useIntentKey` 按「商户号 + 请求体指纹」给出并原样透传;
 * 未改动字段时页面不应调用本函数(spec「未改动不提交」),数据层不做页面级脏检查。
 */
export function saveMerchantProfile(
  merchantId: string,
  body: MerchantProfileUpdate,
  intentKey: string,
): Promise<MerchantProfileUpdateResult> {
  if (!isValidMerchantId(merchantId)) return rejectInvalidMerchantId()
  return credApi.updateMerchants(merchantId, body, intentKey)
}

/**
 * 保存价目表(A-04 写操作,版本号乐观锁)。
 *
 * `body.version` 取最近一次 `usePriceList` 的返回版本;版本不匹配时服务端以 3007 拒绝,
 * `request()` 统一抛 `ApiError`,本函数不重试、不改写版本。
 */
export function savePriceList(
  merchantId: string,
  body: PriceListUpdate,
  intentKey: string,
): Promise<PriceListUpdateResult> {
  if (!isValidMerchantId(merchantId)) return rejectInvalidMerchantId()
  return credApi.updateMerchantsPrice(merchantId, body, intentKey)
}

export default useMerchantProfile