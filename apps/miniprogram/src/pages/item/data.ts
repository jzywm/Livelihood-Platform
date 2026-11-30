/**
 * P-10 商品详情取数(任务 2.8;R8:取数逻辑在本文件,`.vue` 只装配)。
 *
 * 三个数据块各走一个契约既有 operation(docs/02 §十一 P-10):
 * - 主信息 + 供应商聚合:`GET /prod/items/{itemId}` → `ItemDetailResult`;
 * - SKU 与库存(不分页):`GET /prod/items/{itemId}/skus` → `SkuList`;
 * - 评价摘要 + 分页列表:`GET /prod/items/{itemId}/reviews` → `ItemReviewPage`。
 *
 * 唯一请求出口是 `src/request`(`prod.*` 端点内部走统一 request),本页 MUST NOT 直接调用
 * `uni.request` / `wx.request`。类型取契约生成物,不手写同形 DTO。
 *
 * `itemId` 是路径参数,按 docs/02 既有口径 `encodeURIComponent` 后再拼路径,避免特殊字符
 * 把路径打断成两段(与 P-04 的 `encodeMerchantId` 同一做法)。
 */

import { prod } from '@minsheng/api-client'
import { DEFAULT_PAGE_SIZE, FIRST_PAGE } from '../../router'

/** 契约 `ItemDetailResult`(services/prod/docs/openapi.yaml:1054-1061) */
export type ItemDetailResult = Awaited<ReturnType<typeof prod.getItems>>

/** 契约 `ItemDetail`(同上 :954-1012) */
export type ItemDetail = NonNullable<ItemDetailResult['item']>

/** 契约 `SkuList`(同上 :1092-1107) */
export type SkuList = Awaited<ReturnType<typeof prod.getItemsSkus>>

/** 契约 `SkuView`(同上 :1062-1091);`available` 是服务端派生标记 */
export type SkuView = SkuList['skus'][number]

/** 契约 `ItemReviewPage`(同上 :1143-1192) */
export type ItemReviewPage = Awaited<ReturnType<typeof prod.getItemsReviews>>

/** 契约 `ItemReviewView`(同上 :1108-1142) */
export type ItemReviewView = ItemReviewPage['items'][number]

/** 评价列表本页取的条数:契约缺省 20、上限 100,详情页只展示一页摘要 + 列表 */
export const REVIEW_PAGE_SIZE = DEFAULT_PAGE_SIZE

/** 路径参数编码:只编码契约路径段,页面不二次改名 */
export const encodeItemId = (itemId: string): string => encodeURIComponent(itemId)

/** 主信息 + 供应商聚合(一次取全) */
export const fetchItemDetail = (itemId: string): Promise<ItemDetailResult> =>
  prod.getItems(encodeItemId(itemId))

/** SKU 与库存:全量返回、不分页(D3),单独的装载链路 */
export const fetchItemSkus = (itemId: string): Promise<SkuList> =>
  prod.getItemsSkus(encodeItemId(itemId))

/** 评价摘要 + 列表:摘要与列表同在一个响应,列表取第 1 页(分页参数用契约默认口径) */
export const fetchItemReviews = (itemId: string): Promise<ItemReviewPage> =>
  prod.getItemsReviews(encodeItemId(itemId), {
    page: FIRST_PAGE,
    pageSize: REVIEW_PAGE_SIZE,
  })
