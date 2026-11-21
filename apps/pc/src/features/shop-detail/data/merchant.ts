/**
 * 一店一档取数模块(openspec 变更 add-shop-detail-page · 任务 1.1 ·
 * spec Requirement「档案六分区一屏聚合」「两个数据区各自覆盖四态」的取数部分)。
 *
 * 口径说明(逐条对应依据,写在此处以免散落组件内):
 * - 一个请求拿全档案:契约 CRED-04(`GET /cred/merchants/{merchantId}`)的出参
 *   `MerchantDetail` 已聚合 `archive`(证照 / 处罚 / 抽检 / 投诉率 / 好评率 / 信用分 /
 *   异常标记)+ `priceList` + `commitment` + `ageGate`(design.md Context / D2),
 *   故本模块**只发一次**请求,不把四个子结构拆成多个请求——前端拆请求没有任何契约依据。
 * - 类型取生成物:`MerchantDetail` 经 `@minsheng/api-client/src/generated` 的 cred 命名空间
 *   取用,不手写同形 DTO(契约漂移由 scripts/check-contract-drift.mjs 门禁兜底)。
 * - `merchantId` 由调用方从 `useParams` 取(本模块不读路由),空串时以 `enabled: false`
 *   让查询不发请求;此时四态仍按加载态呈现(useApiQuery 的口径),页面据 id 缺失自行分流。
 * - 不在此判断 404 / `3006`:契约的 404 由 `request()` 归一成 `ApiError`,`3006` 的
 *   「商户不存在」表达交四态容器(design.md D6),数据层既不吞错误、也不映射成空态。
 */
import { cred as credApi } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import { queryKeys, withQueryParams } from '../../../query/keys'
import { useApiQuery } from '../../../query/useApiQuery'
import type { UseApiQueryResult } from '../../../query/useApiQuery'

/**
 * 契约生成物类型:CRED-04 出参一店一档聚合 MerchantDetail。
 *
 * 经 generated 聚合入口按服务命名空间取用(服务名用点号访问,bracket 访问服务名会 TS2709);
 * 下游页面(档案 / 价目 / 承诺 / 禁入)一律引用本类型,不再各自重声明。
 */
export type MerchantDetail = cred.components['schemas']['MerchantDetail']

/**
 * 一店一档查询键:档案键根 + `merchantId` 参数。
 *
 * 键根取自 `apps/pc/src/query/keys.ts`(唯一键来源,成员名 = 端点函数名),参数经
 * `withQueryParams` 并进键尾——不同商户各自一份缓存,失效时用键根前缀即可一并失效。
 * 参数名用 `merchantId`(与契约 path 参数同名),便于按键尾参数反查请求对象。
 */
export const merchantDetailKey = (merchantId: string) =>
  withQueryParams(queryKeys.cred.getMerchants, { merchantId })

/**
 * 一店一档查询(档案区唯一的取数入口)。
 *
 * - `query`:恒调端点函数 `cred.getMerchants(merchantId)`,请求通道仍是 api-client 的唯一
 *   `request()`;端点函数内部拼路径 / 拆信封 / 抛 `ApiError`,本模块不重复这些职责。
 * - `enabled: merchantId !== ''`:id 未就绪(路由参数为空)时不发请求,避免请求
 *   `/cred/merchants/` 这种无意义地址。
 * - 返回 `UseApiQueryResult<MerchantDetail>`(`state` / `data` / `error` / `retry`),
 *   四态渲染交 `DataStateBoundary`,本模块不判断 404、不把错误吞成空值。
 */
export function useMerchantDetail(merchantId: string): UseApiQueryResult<MerchantDetail> {
  return useApiQuery<MerchantDetail>({
    queryKey: merchantDetailKey(merchantId),
    query: () => credApi.getMerchants(merchantId),
    enabled: merchantId !== '',
  })
}
