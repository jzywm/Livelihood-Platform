/**
 * 经营端「商品与规格库存」数据注入模块(openspec 变更 add-manage-backoffice-pages · 任务 1.2 / 5.1;
 * spec Requirement「商品与规格库存管理」、design.md D1 / D2 / D6 / D8)。
 *
 * 取数只经端点函数(页面不直连 `request()`,D2):
 * - 列表:`prod.listItemsMine`(PROD-2 我的商品列表,支持状态筛选),经 `useApiPagedQuery`;
 * - 商品级规格:`prod.getItems`(PROD-4 商品详情)按需读取 —— 列表契约 `ItemListItem` 没有 `spec`,
 *   design.md D8 的裁决是「规格经详情端点按需展示」,故本模块提供 `useProductDetail`:
 *   只有打开某件商品的详情抽屉时才发一次请求,同一商品在新鲜期内复用缓存(禁止逐行 N 次请求);
 * - 规格与库存:`prod.getItemsSkus`(PRD-4 商品规格列表,`SkuView{skuId,spec,price,stock,available}`,
 *   **不分页**,全量返回)。库存数据源就是这个端点(此前「契约无库存字段」的判断已被实测推翻),
 *   故本模块提供 `useProductSkus`:同样只在详情抽屉打开时按 `itemId` 请求,
 *   itemId 为空时 `enabled=false` 不发请求;列表页不逐行取 SKU(禁止 N+1 请求)。
 *
 * `available` 由服务端派生(= `stock > 0`),前端 MUST NOT 自行计算售罄(见 display.ts)。
 *
 * 批量下架的幂等键(父 agent 裁决:幂等域 = 每件一把派生键,派生键去掉域前缀):
 * 一次确认 = 一个批次键,页面经 `useIntentKey` 取到形如 `prod.delist:<uuid v4>` 的批次键;
 * `delistProducts` 按契约的**单件**端点逐件调用,每件请求的 `Idempotency-Key` 由本模块派生为
 * `<uuid>:<itemId>`(见 `delistItemIntentKey`)。同一批次重试复用同一批派生键,
 * 每件的幂等域互不串台;不同批次的批次键不同,派生键随之不同。
 * 商品号先按契约形态校验,不合规在发请求前按参数错误拒绝(不截断、不哈希)。
 *
 * 签名约定(六个经营端数据模块一致):
 * - 读:`useXxx(params)` → `UseApiPagedQueryResult<T>` / `UseApiQueryResult<T>`;
 * - 写:`xxx...(..., intentKey: string)`,批次键由 `useIntentKey` 给出(D6),逐件派生只发生在
 *   本模块,页面与测试都不自行拼键。
 */
import { useEffect, useMemo } from 'react'
import { ApiError, IDEMPOTENCY_KEY_MAX_LENGTH, prod as prodApi } from '@minsheng/api-client'
import type { prod } from '@minsheng/api-client/src/generated'
import { queryKeys, useApiPagedQuery, useApiQuery, withQueryParams } from '../../../query'
import type {
  QueryKeyParams,
  UseApiPagedQueryResult,
  UseApiQueryResult,
} from '../../../query'

/** 我的商品列表条目(生成物 `ItemListItem`,不手写同形类型) */
export type ProductListItem = prod.components['schemas']['ItemListItem']

/** 我的商品分页结构(`ItemPage` = `PageResult` + `list`) */
export type ProductListPage = prod.components['schemas']['ItemPage']

/** 商品状态(契约 5 值:草稿 / 待审核 / 已上架 / 已下架 / 强制下架) */
export type ProductStatus = prod.components['schemas']['ItemStatus']

/** 商品详情聚合(`ItemDetailResult` = item + supplierProfile;`spec` 只在 `item` 上) */
export type ProductDetail = prod.components['schemas']['ItemDetailResult']

/** 下架结果(契约 `DelistResult`:商品号 + 固定 `DELISTED` + 下架时间) */
export type ProductDelistResult = prod.components['schemas']['DelistResult']

/** 单个规格(契约 `SkuView`:skuId / spec / price / stock / available) */
export type ProductSku = prod.components['schemas']['SkuView']

/** 商品规格全量列表(契约 `SkuList`,**不分页**:skus 为该商品全部规格) */
export type ProductSkuList = prod.components['schemas']['SkuList']

/** 列表每页条数(页面给值;契约上限 100 由查询层收敛) */
export const PRODUCT_PAGE_SIZE = 10

/**
 * 批量下架的场景 slug(D6:键形如 `prod.delist:<uuid v4>`)。
 *
 * `IDEMPOTENT_WRITES` 只登记资金类写操作,PROD 下架不在其中;但 design.md D6 要求
 * 下架、取消订单、保存档案等写操作一律经意图层取键,故仍由本模块给出稳定的场景前缀,
 * 页面 MUST NOT 自行拼键。待契约补登该写接口后收归幂等写表(记入交付 NEEDS)。
 */
export const PRODUCT_DELIST_INTENT = 'prod.delist'

/**
 * 商品列表取数入参:字段与 PROD-2 query 参数一一对应。
 * `page` / `pageSize` 由页面从地址栏解析后传入,本模块不做第二份默认页量。
 */
export interface ProductListParams {
  /** 商品状态筛选(缺省即不筛) */
  readonly status?: ProductStatus
  /** 页码(从 1 开始,受控值) */
  readonly page: number
  /** 每页条数(页面给,上限 100) */
  readonly pageSize: number
}

/** 空页判定:本页没有商品是「空」态,由四态容器落到 empty 槽位 */
const isEmptyPage = (payload: ProductListPage): boolean => (payload.list?.length ?? 0) === 0

/**
 * 商品列表查询(本模块唯一的分页取数入口)。
 *
 * - 筛选指纹只含 `status`:页码若并入指纹,每次翻页都会被当成「筛选变化」而把页码打回第 1 页;
 * - 入参 `page` 是地址栏页码,与本层内部页码对齐(翻页 / 前进后退 / 刷新只有一份页码真相);
 * - `status` 为 `undefined` 时既不发筛选参数、也不进查询键(`withQueryParams` 丢弃 undefined)。
 */
export function useProductsQuery(
  params: ProductListParams,
): UseApiPagedQueryResult<ProductListPage> {
  const { status, page, pageSize } = params

  const filters = useMemo<QueryKeyParams>(() => ({ status }), [status])

  const result = useApiPagedQuery<ProductListPage>({
    queryKey: queryKeys.prod.listItemsMine,
    query: ({ page: requestPage, pageSize: requestPageSize }) =>
      prodApi.listItemsMine({ page: requestPage, pageSize: requestPageSize, status }),
    params: filters,
    pageSize,
    initialPage: page,
    isEmpty: isEmptyPage,
  })

  const { page: currentPage, setPage } = result

  // 地址栏页码变化(翻页 / 前进后退)时把查询层内部页码对齐到它
  useEffect(() => {
    if (currentPage !== page) setPage(page)
  }, [currentPage, page, setPage])

  return result
}

/**
 * 商品详情查询(规格的唯一来源)。
 *
 * `itemId` 为空时不发请求(详情抽屉关闭后仍保持 hook 调用顺序稳定);
 * 查询键 = `queryKeys.prod.getItems` + `{ itemId }`,因此同一商品在新鲜期内只请求一次,
 * 不同商品各有一份缓存 —— 页面在打开详情抽屉时调用它,不做逐行预取。
 */
export function useProductDetail(itemId: string): UseApiQueryResult<ProductDetail> {
  return useApiQuery<ProductDetail>({
    queryKey: withQueryParams(queryKeys.prod.getItems, { itemId }),
    query: () => prodApi.getItems(itemId),
    enabled: itemId !== '',
  })
}

/**
 * 商品规格与库存查询(库存的唯一来源)。
 *
 * 端点 `GET /prod/items/{itemId}/skus` 不分页,一次拿到该商品全部 SKU
 * (`spec` / `price` / `stock` / 服务端派生的 `available`);查询键 =
 * `queryKeys.prod.getItemsSkus` + `{ itemId }`,同一商品在新鲜期内只请求一次。
 *
 * 与 `useProductDetail` 同一口径:`itemId` 为空(抽屉关闭)时 `enabled=false` 不发请求;
 * 只在抽屉打开时调用,列表渲染期间不逐行预取(禁止 N+1)。
 */
export function useProductSkus(itemId: string): UseApiQueryResult<ProductSkuList> {
  return useApiQuery<ProductSkuList>({
    queryKey: withQueryParams(queryKeys.prod.getItemsSkus, { itemId }),
    query: () => prodApi.getItemsSkus(itemId),
    enabled: itemId !== '',
  })
}

/**
 * 单件下架(写操作):`POST /prod/items/{itemId}/delist`。
 *
 * 键由调用方的意图层(`useIntentKey`)给出并原样透传,端点函数负责落成
 * `Idempotency-Key` 请求头;本函数不生成兜底键、不重试(重复提交由服务端按同键回放)。
 */
export function delistProduct(
  itemId: string,
  intentKey: string,
): Promise<ProductDelistResult> {
  return prodApi.delistItems(itemId, intentKey)
}

/**
 * 逐件幂等键的派生规则(父 agent 裁决 NEEDS-1 / NEEDS-length)。
 *
 * 一次批量下架 = 一个批次键(`${PRODUCT_DELIST_INTENT}:<uuid v4>`,由 `useIntentKey` 给出,
 * 只用于页面与日志,不经网络);每件请求的 `Idempotency-Key` = `<uuid>:<itemId>`,
 * 即**去掉可读域前缀,只留 uuid 段**再与商品号拼接。
 *
 * 为什么必须逐件派生:`delistItems` 是**单件**端点(`packages/api-client/src/endpoints/prod/
 * index.ts:109`),契约没有声明「一把键覆盖多件」的语义。若多件复用同一把键,服务端按键回放时
 * 只会回放首件结果,其余件会被静默当成重复提交而漏掉下架。派生后每件的幂等域独立:
 * 同一批次重试时每件仍复用自己那把派生键(服务端按件回放,不会产生第二笔),
 * 不同批次的批次键不同,派生键也随之不同。
 *
 * 为什么不在派生键里保留 `prod.delist:` 前缀:键长 = 36(uuid)+1(`:`)+len(itemId)。
 * 仓库既有口径是 `IDEMPOTENCY_KEY_MAX_LENGTH = 57`(契约上限 64、本仓自留更严;
 * 同文件的 `IDEMPOTENCY_SLUG_MAX_LENGTH = 20` 即「57 - 1 - 36」的同一算法)。
 * 在下方守卫(itemId ≤ 20 且校验形态)下派生键最长 36 + 1 + 20 = 57,恰好贴住上限;
 * 保留 12 字符的域前缀会把商品号顶出上限,整批下架会被意图层 / 网关拒绝。
 * 派生长度上限直接引用该常量,不另立魔数。
 *
 * 派生只发生在数据注入层:页面只拿批次键,页面与展示件都不拼幂等键(D6)。
 */

/** 批次键前缀:与 `useIntentKey` 的意图 slug 同源,只在本模块用于拆出 uuid 段 */
const DELIST_BATCH_KEY_PREFIX = `${PRODUCT_DELIST_INTENT}:`

/** 批次键里的 uuid 段形态(v4),保证派生键前半段长度恰为 36 */
const BATCH_UUID_V4_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/**
 * 商品号形态(契约由服务端生成:`item_YYYYMMDD###`;只允许字母/数字/下划线)。
 * 收紧到 `item_` + 1~15 位 = 6~20 字符,保证 `36 + 1 + len(itemId) ≤ 57`。
 */
export const DELIST_ITEM_ID_PATTERN = /^item_[A-Za-z0-9_]{1,15}$/

/** 商品号长度上限(与形态守卫一起使用;超长一律按参数错误拒绝) */
export const DELIST_ITEM_ID_MAX_LENGTH = 20

/** 逐件派生键长度上限:直接对齐仓库既有 `IDEMPOTENCY_KEY_MAX_LENGTH`(57),不另立魔数 */
export const DELIST_DERIVED_KEY_MAX_LENGTH = IDEMPOTENCY_KEY_MAX_LENGTH

/**
 * 参数错误:商品号不合规时**在发任何请求之前**拒绝(契约 itemId 由服务端生成,形态受控;
 * 不截断、不哈希,避免静默改号或产生碰撞)。用业务码 1002(参数错误)让意图层归类为明确失败。
 */
const invalidItemIdError = (itemId: string): ApiError =>
  new ApiError(`商品编号非法，未发起下架请求：${JSON.stringify(itemId)}`, {
    kind: 'business',
    code: 1002,
  })

/** 校验商品号形态与长度;不合规直接抛参数错误(调用方据此不发请求) */
export function assertDelistItemId(itemId: string): void {
  if (!DELIST_ITEM_ID_PATTERN.test(itemId) || itemId.length > DELIST_ITEM_ID_MAX_LENGTH) {
    throw invalidItemIdError(itemId)
  }
}

/** 从批次键取出 uuid 段;批次键不是 `prod.delist:<uuid v4>` 时属调用方编程错误 */
const delistBatchUuid = (batchKey: string): string => {
  if (!batchKey.startsWith(DELIST_BATCH_KEY_PREFIX)) {
    throw new TypeError(`批量下架批次键缺少场景前缀：${JSON.stringify(batchKey)}`)
  }
  const uuid = batchKey.slice(DELIST_BATCH_KEY_PREFIX.length)
  if (!BATCH_UUID_V4_PATTERN.test(uuid)) {
    throw new TypeError(`批量下架批次键不是 uuid v4 形态：${JSON.stringify(batchKey)}`)
  }
  return uuid.toLowerCase()
}

/**
 * 派生某一件的幂等键:`<uuid>:<itemId>`。
 *
 * 先校验商品号、再拼键、最后校验长度 —— 任一不合规都抛参数错误,
 * `delistProducts` 会在调用任何端点前把所有商品号先派生一遍,因此非法商品号不会发出部分请求。
 */
export function delistItemIntentKey(batchKey: string, itemId: string): string {
  const uuid = delistBatchUuid(batchKey)
  assertDelistItemId(itemId)
  const key = `${uuid}:${itemId}`
  if (key.length > DELIST_DERIVED_KEY_MAX_LENGTH) throw invalidItemIdError(itemId)
  return key
}

/**
 * 批量下架(一次确认只调用本函数一次)。
 *
 * 契约只提供**单件**下架端点(`POST /prod/items/{itemId}/delist`),没有批量端点;
 * 因此按选中的商品逐件调用,每件带 `delistItemIntentKey(批次键, itemId)` 派生的键
 * (见上方派生规则)。批次键由页面经意图层取得并原样传入,本函数不改写批次键本身。
 *
 * 先派生**全部**键再发请求:任何一件商品号非法都会在第一次网络调用之前整体拒绝,
 * 不会出现「前几件已下架、后一件非法」的半批状态。
 *
 * 任一件失败时 `Promise.all` 原样拒绝,不吞失败、不伪造成功。
 */
export async function delistProducts(
  itemIds: readonly string[],
  batchKey: string,
): Promise<ProductDelistResult[]> {
  const derivedKeys = itemIds.map((itemId) => delistItemIntentKey(batchKey, itemId))
  return Promise.all(
    itemIds.map((itemId, index) => prodApi.delistItems(itemId, derivedKeys[index])),
  )
}

export default useProductsQuery