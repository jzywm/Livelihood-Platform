/**
 * 店铺动态流取数(openspec/changes/add-shop-detail-page · 任务 1.2 ·
 * spec Requirement「店铺动态流独立取数」,design.md D5)。
 *
 * 口径(逐条对应依据):
 * - 独立取数:动态流以 `merchantId` 单独请求 CIVIC-20(`GET /civic/posts`),与档案
 *   (CRED-04)各用一个查询键、互不阻塞;查询键必须带 `merchantId`,不同商户不共享缓存
 *   (`shopPostsKey`)。
 * - 首屏 5 条:`page=1`、`pageSize=5`(契约上限 100,首屏只取小页量);只传契约定义的
 *   `merchantId` / `page` / `pageSize`,不传契约未定义参数。
 * - 只取已发布:服务端已过滤审核未通过的动态,前端仍按 `status === 'PUBLISHED'` 防御性
 *   再过滤一次(契约「审核未通过/被拒动态不展示」)。
 * - 图片不拼地址:`mediaKeys` 是 OSS 对象键而不是 URL,本模块只原值透传,不拼域名/前缀;
 *   渲染层只呈现文本、类型与时间(design D5 / spec「不拼图片地址」)。
 * - 失败不静默:取数失败抛 `ApiError` 交 `useApiQuery` → 四态容器呈现错误与重试,
 *   MUST NOT 返回空数组冒充成功(否则「动态加载失败」会被误呈现成「暂无店铺动态」)。
 *
 * 类型一律取契约生成物(`@minsheng/api-client/src/generated`),不手写同形 DTO——
 * 契约漂移由 scripts/check-contract-drift.mjs 门禁兜底。
 */
import { civic as civicApi } from '@minsheng/api-client'
import type { civic } from '@minsheng/api-client/src/generated'
import { queryKeys, useApiQuery, withQueryParams } from '../../../query'
import type { UseApiQueryResult } from '../../../query'

/** 契约生成物类型:CIVIC-20 出参条目 `MerchantPostItem`(一条店铺动态) */
export type MerchantPostItem = civic.components['schemas']['MerchantPostItem']

/** 首屏动态条数:与 design D5 的 `pageSize: 5` 一致(契约上限 100) */
export const SHOP_POSTS_PAGE_SIZE = 5

/**
 * 是否已发布。契约三态 `REVIEWING`(审核中)/ `PUBLISHED`(已展示)/ `REJECTED`(已拦截),
 * 服务端已过滤,前端防御性再过滤一次(AUDIT 兜底,不依赖单一侧过滤)。
 */
export const isPublishedPost = (post: MerchantPostItem): boolean => post.status === 'PUBLISHED'

/**
 * 店铺动态流查询键:`withQueryParams` 把参数并进键尾(服务 + 端点 + 参数)。
 *
 * `merchantId` 必须在键里:否则不同店铺共用一份缓存(串店),这是本任务的核心约束;
 * `page` / `pageSize` 一并进键,保证首屏 5 条的口径与缓存一一对应。
 */
export const shopPostsKey = (merchantId: string): readonly unknown[] =>
  withQueryParams(queryKeys.civic.listPosts, {
    merchantId,
    page: 1,
    pageSize: SHOP_POSTS_PAGE_SIZE,
  })

/**
 * 真实取数:经端点函数 `civic.listPosts`(内部经唯一 `request()`,信封已解包)请求 CIVIC-20,
 * 取 `list` 并只保留已发布条目;`mediaKeys` 原值透传,不拼 URL。
 *
 * `list` 为可选(生成物 `MerchantPostPage` 由 allOf 覆写 PageResult),缺省按空数组处理——
 * 「接口成功但无已发布动态」是空态,不是错误态。
 */
async function fetchShopPosts(merchantId: string): Promise<MerchantPostItem[]> {
  const page = await civicApi.listPosts({
    merchantId,
    page: 1,
    pageSize: SHOP_POSTS_PAGE_SIZE,
  })
  return (page.list ?? []).filter(isPublishedPost)
}

/**
 * 店铺动态流 hook:独立查询键 + 四态(空态按「无已发布动态」判定,与档案区各自表达)。
 * 返回的数据只含已发布条目;失败原因经 `state` / `error` 交给动态区自己的错误与重试。
 */
export function useShopPosts(merchantId: string): UseApiQueryResult<MerchantPostItem[]> {
  return useApiQuery({
    queryKey: shopPostsKey(merchantId),
    query: () => fetchShopPosts(merchantId),
    isEmpty: (list) => list.length === 0,
    // 空 id 不发请求:契约里不传 merchantId = 首页全站动态流,店铺页会串成别人的动态
    enabled: merchantId !== '',
  })
}