/**
 * P-03 找好店的取数出口(任务 2.3;R8:页面只经统一请求层取数,禁止 `uni.request`)。
 *
 * 口径:
 * - 路径与参数名取自契约 `GET /cred/merchants`(`services/cred/docs/openapi.yaml:82`);
 *   参数只有 `page` / `pageSize` / `category` / `keyword` / `minScore`,没有排序、坐标、
 *   距离入参(**口径 P-18**:M1 不实现商品卡、距离、排序控件);
 * - 出参类型取自生成物(`MerchantPage` = `PageResult` + `list`),不手写同形 DTO;
 * - 列表顺序完全取服务端(信用分降序),本层不排序、不二次筛选;
 * - 页面不直连传输层:统一走 `../../request` 的 `request()`,鉴权、信封、错误码映射都在那一层。
 */

import type { cred } from '@minsheng/api-client/src/generated'
import { request } from '../../request'
import type { MerchantsQuery } from './params'

/** CRED-02 出参条目 `MerchantListItem`(契约生成物) */
export type MerchantListItem = cred.components['schemas']['MerchantListItem']

/** CRED-02 出参分页结构 `MerchantPage`(契约生成物) */
export type MerchantsPage = cred.components['schemas']['MerchantPage']

/** 取数依赖的形状:生产用 `fetchMerchantsPage`,单测注入内存实现(便于断言请求参数) */
export interface MerchantsPageLoader {
  (query: MerchantsQuery, signal?: AbortSignal): Promise<MerchantsPage>
}

/**
 * 拉取一页商户。
 *
 * 只转发 `buildMerchantsQuery` 产出的契约参数;`sort` / 距离 / 坐标不在此出现(**口径 P-18**)。
 * `signal` 由调用方决定是否传,本层不持有取消器。
 */
export const fetchMerchantsPage: MerchantsPageLoader = (query, signal) =>
  request<MerchantsPage>('/cred/merchants', { method: 'GET', query, signal })
