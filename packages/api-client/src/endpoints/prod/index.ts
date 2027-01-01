/**
 * prod(选品广场 / 商品上架 / 供应商主页 / 采购决策辅助)服务端点函数 ——
 * openspec/changes/add-frontend-api-layer 任务 3.8。
 *
 * 契约:`services/prod/docs/openapi.yaml` 的 18 个 operation,本文件各对应一个具名导出函数
 * (含 `GET /prod/inquiries` 与 `POST /prod/items/{itemId}/review`;3 个秒杀 operation 见文末「秒杀」段;
 * `GET /prod/items/{itemId}/skus`、`GET /prod/items/{itemId}/reviews` 见「商品规格与评价」段)。
 * 函数名由 `src/internal/naming.ts` 的派生器机械得到,本文件不另起命名规则、不改 `nameOverrides`
 * (design.md D3);派生结果与契约语义的出入只登记在任务书的 NEEDS 里,不在本文件里造特例。
 *
 * 每个端点函数都遵守本变更的调用契约(spec「接口端点模块的组织与调用契约」):
 * - 一律经 `request()` 发请求(唯一数据访问层),不自带传输、重试或错误处理;
 * - 入参出参类型全部取自生成物:`ApiData<'路径', '方法'>` / `ApiBody<'路径', '方法'>`,
 *   `query` 的类型也取 `prod.paths[...]['get']['parameters']['query']`,不手写同形类型;
 * - 路径参数手工拼进 URL(契约路径里的 `{itemId}` / `{supplierId}` 只是类型键);
 * - GET 走 `query`,写操作走 `body`;写操作同时支持透传 `idempotencyKey`。契约仅在 `POST /prod/items`
 *   声明 `Idempotency-Key`,其余写操作按统一口径由意图层给出幂等键,传输层只透传不代生成。
 *
 * 派生名备注(契约语义 vs 派生名,详见任务书 NEEDS):
 * - `getItems` 是「单个商品详情」,路径含动态段但资源段是复数 `items`,派生器按资源段命名;
 * - `createItems` 实为「商品上架审核提交」(POST /prod/items),派生器按「创建资源」兜底;
 * - `createAssist` 实为「采购决策辅助(需求→候选收敛→横向对比)」,不是创建一条业务记录;
 * - `listItemsMine` 是「我的商品列表」,因路径无动态段而定为集合查询,名字与本服务其他列表一致;
 * - `createSeckillActivitiesOrder` 实为「秒杀扣活动库存」(POST /prod/seckill/activities/{actId}/order),
 *   `order` 不在 `ACTION_SEGMENTS` 动作词表,派生器按 `create*` 兜底(同 `createItems`)。
 * 以上均属派生器规则的可接受结果,未登记 `nameOverrides`。
 */

import type { prod } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { prod } from '@minsheng/api-client'`,再取 `prod.components` /
 * `prod.paths`,不再深导入 `src/generated/prod`。
 */
export type * from '../../generated/prod'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 prod 已含在其中) */
export type ContractPaths = prod.paths

/** 选品广场检索的查询参数(取自生成物:分页 / 品类 / 信用分 / 溯源 / 价格 / 距地 / 排序 / 关键词) */
type MarketListQuery = NonNullable<prod.paths['/prod/items']['get']['parameters']['query']>

/** 我的商品列表的查询参数(取自生成物:分页 / 商品状态) */
type MyItemListQuery = NonNullable<prod.paths['/prod/items/mine']['get']['parameters']['query']>

/** 商品评价聚合的查询参数(取自生成物:分页;好评率与评价总数在响应里,不在查询里) */
type ItemReviewListQuery = NonNullable<
  prod.paths['/prod/items/{itemId}/reviews']['get']['parameters']['query']
>

/** 我的收藏列表的查询参数(取自生成物:分页 / 收藏类型) */
type FavoriteListQuery = NonNullable<prod.paths['/prod/favorites']['get']['parameters']['query']>

/** 供应商询价收件箱的查询参数(取自生成物:分页 / 回应状态) */
type InquiriesListQuery = NonNullable<prod.paths['/prod/inquiries']['get']['parameters']['query']>

/** 首页今日推荐卡片的查询参数(取自生成物:分页 / 品类) */
type RecommendedListQuery = NonNullable<
  prod.paths['/prod/items/recommended']['get']['parameters']['query']
>

/** 秒杀活动列表的查询参数(取自生成物:分页 / 活动状态筛选) */
type SeckillActivityListQuery = NonNullable<
  prod.paths['/prod/seckill/activities']['get']['parameters']['query']
>

// ── 选品广场与商品上架 ────────────────────────────────────────────────────────

/**
 * 跨行业选品广场检索【M2 · T-03】:GET /prod/items。
 *
 * 按行业/品类组织商品浏览:信用分 / 溯源完整 / 价格区间 / 距地筛选与排序,分页;
 * 平台只做信息撮合展示、不自营销售(R-08),排序非竞价(P-01),由后端保证。
 */
export const listItems = (
  query: MarketListQuery = {},
): Promise<ApiData<'/prod/items', 'get'>> =>
  request<ApiData<'/prod/items', 'get'>>('/prod/items', { method: 'GET', query })

/**
 * 商品上架审核提交(关联资质/批号/检测报告)【M2 · T-02】:POST /prod/items。
 *
 * 资质/报告过期 → 3003、批号格式非法 → 1002、批次不存在 → 3006、供应商未入驻 → 3005,
 * 均由 `request()` 统一抛 `ApiError`,本函数不判码。重复提交敏感,幂等键由意图层给出。
 */
export const createItems = (
  body: ApiBody<'/prod/items', 'post'>,
  idempotencyKey?: string,
): Promise<ApiData<'/prod/items', 'post'>> =>
  request<ApiData<'/prod/items', 'post'>>('/prod/items', {
    method: 'POST',
    body,
    idempotencyKey,
  })

/**
 * 我的商品列表(上架管理)【M2 · T-02】:GET /prod/items/mine。
 *
 * 供应商本人商品列表:按状态(审核中/已上架/已下架)筛选并分页;仅本人可见(2002 由后端拦截)。
 */
export const listItemsMine = (
  query: MyItemListQuery = {},
): Promise<ApiData<'/prod/items/mine', 'get'>> =>
  request<ApiData<'/prod/items/mine', 'get'>>('/prod/items/mine', { method: 'GET', query })

/**
 * 商品透明详情页(线框 S-18)【M2 · T-04】:GET /prod/items/{itemId}。
 *
 * 聚合来源 / 批次 / 检测 / 信用 / 价格 / 溯源码(item + supplierProfile);商品不存在 → 3006。
 * 溯源码验真与投诉入口的路由由前端按标识自行拼接,本接口只回数据。
 */
export const getItems = (itemId: string): Promise<ApiData<'/prod/items/{itemId}', 'get'>> =>
  request<ApiData<'/prod/items/{itemId}', 'get'>>(`/prod/items/${itemId}`, { method: 'GET' })

// ── 商品规格与评价(详情页 PRD-4 / PRD-5;评价写入归 TRADE,D23)──────────────────

/**
 * 商品规格列表(规格 / 价格 / 库存,不分页)【PRD-4 · M2 占位】:
 * GET /prod/items/{itemId}/skus。
 *
 * 返回该商品全部 SKU,供详情页规格选择与 PC 后台「商品与规格库存管理」页使用。
 * **不分页(D3)**:`skus` 全量返回,与 `MarketPage` / `PageResult` 等分页列表接口区别对待。
 * `available` 由服务端派生(= `stock > 0`),前端不自算——前端计算会与库存扣减时序打架;
 * `price` 为 string 小数,与服务既有 `item.price` 口径一致。
 * `stock` 是普通库存账本,与秒杀活动库存 `seckill_sku.stock` 两套账、互不占用(D22)。
 * 商品不存在 → 3006,由 `request()` 统一抛 `ApiError`。
 */
export const getItemsSkus = (
  itemId: string,
): Promise<ApiData<'/prod/items/{itemId}/skus', 'get'>> =>
  request<ApiData<'/prod/items/{itemId}/skus', 'get'>>(`/prod/items/${itemId}/skus`, {
    method: 'GET',
  })

/**
 * 商品评价只读聚合(好评率 + 分页评价列表)【PRD-5 · M2 占位】:
 * GET /prod/items/{itemId}/reviews。
 *
 * 评价写入在 TRADE(D23),本端点只读聚合:PROD 经 TRADE 内部接口读取后直传,不自存评价副本(D5)。
 * 读失败按「取不到就是没有」返回 `reviewCount=0` 的合法空聚合,不会让商品详情整体 5xx(D28/D29)。
 * `positiveRate` 为 string(0~1 四位小数),与 ASSIST 侧 D24 贝叶斯平滑同一数值口径;
 * `buyerNameMasked` 已脱敏(R-03),不透出买家真名。分页口径:`page` 缺省 1、`pageSize` 缺省 20 且上限 100。
 * 商品不存在 → 3006。
 */
export const getItemsReviews = (
  itemId: string,
  query: ItemReviewListQuery = {},
): Promise<ApiData<'/prod/items/{itemId}/reviews', 'get'>> =>
  request<ApiData<'/prod/items/{itemId}/reviews', 'get'>>(`/prod/items/${itemId}/reviews`, {
    method: 'GET',
    query,
  })

/**
 * 商品主动下架(留痕)【M2 · T-02】:POST /prod/items/{itemId}/delist。
 *
 * 状态机:已上架 → 下架;已下架重复操作 → 3007,仅本人商品可下架(2002)。
 * 强制下架(资质临期/投诉激增)为平台事件触发,无前端接口。
 */
export const delistItems = (
  itemId: string,
  idempotencyKey?: string,
): Promise<ApiData<'/prod/items/{itemId}/delist', 'post'>> =>
  request<ApiData<'/prod/items/{itemId}/delist', 'post'>>(`/prod/items/${itemId}/delist`, {
    method: 'POST',
    idempotencyKey,
  })

/**
 * 商品审核动作(通过 / 驳回 + 驳回理由)【M2 · T-02】:POST /prod/items/{itemId}/review。
 *
 * 通过:`REVIEWING → LISTED`;驳回:`REVIEWING → DRAFT`(退回草稿,理由复用 `delist_reason`,
 * 不新增终态枚举值)。`action=REJECT` 缺 `reason` → 1002,商品非 `REVIEWING` → 3007,
 * 越权 → 2002,商品不存在 → 3006。审核是留痕写操作,重复提交敏感,幂等键由意图层给出。
 */
export const reviewItems = (
  itemId: string,
  body: ApiBody<'/prod/items/{itemId}/review', 'post'>,
  idempotencyKey?: string,
): Promise<ApiData<'/prod/items/{itemId}/review', 'post'>> =>
  request<ApiData<'/prod/items/{itemId}/review', 'post'>>(`/prod/items/${itemId}/review`, {
    method: 'POST',
    body,
    idempotencyKey,
  })

// ── 供应商主页 ────────────────────────────────────────────────────────────────

/**
 * 供应商主页(资质/信用构成/在售商品)【M2 · T-04】:GET /prod/suppliers/{supplierId}。
 *
 * 数据源 CRED(信用分权威存储)+ TRACE(放心标识/资质);对象不存在 → 3006。
 * 作为选商决策依据展示,前端不参与信用分计算。
 */
export const getSuppliers = (
  supplierId: string,
): Promise<ApiData<'/prod/suppliers/{supplierId}', 'get'>> =>
  request<ApiData<'/prod/suppliers/{supplierId}', 'get'>>(`/prod/suppliers/${supplierId}`, {
    method: 'GET',
  })

// ── 采购决策辅助:需求收敛 / 收藏 / 询价 ─────────────────────────────────────

/**
 * 采购决策辅助(需求→候选收敛→横向对比)【M2 · T-21】:POST /prod/assist。
 *
 * 请求体可空(用途/用量/预算均可选);返回候选收敛与横向对比,候选不足时 `insufficient=true`
 * 如实提示、不硬凑;只做撮合与信息辅助——不代下单、不代定价(R-08)。
 */
export const createAssist = (
  body: ApiBody<'/prod/assist', 'post'>,
  idempotencyKey?: string,
): Promise<ApiData<'/prod/assist', 'post'>> =>
  request<ApiData<'/prod/assist', 'post'>>('/prod/assist', {
    method: 'POST',
    body,
    idempotencyKey,
  })

/**
 * 我的收藏列表【M2 · T-21】:GET /prod/favorites。
 *
 * 采购方收藏列表(商品/供应商),分页并按收藏类型筛选;可衔接询价与担保下单。
 */
export const listFavorites = (
  query: FavoriteListQuery = {},
): Promise<ApiData<'/prod/favorites', 'get'>> =>
  request<ApiData<'/prod/favorites', 'get'>>('/prod/favorites', { method: 'GET', query })

/**
 * 收藏商品/供应商【M2 · T-21】:POST /prod/favorites。
 *
 * 对象不存在 → 3006,重复收藏 → 3007(状态不允许);返回收藏号。重复点击敏感,
 * 幂等键由意图层给出。
 */
export const createFavorites = (
  body: ApiBody<'/prod/favorites', 'post'>,
  idempotencyKey?: string,
): Promise<ApiData<'/prod/favorites', 'post'>> =>
  request<ApiData<'/prod/favorites', 'post'>>('/prod/favorites', {
    method: 'POST',
    body,
    idempotencyKey,
  })

/**
 * 询价【M2 · T-21】:POST /prod/inquiries。
 *
 * 采购方向供应商询价(content 必填,用量/预算可选);对象不存在 → 3006;
 * 只做信息撮合、不代定价(R-08)。重复提交敏感,幂等键由意图层给出。
 */
export const createInquiries = (
  body: ApiBody<'/prod/inquiries', 'post'>,
  idempotencyKey?: string,
): Promise<ApiData<'/prod/inquiries', 'post'>> =>
  request<ApiData<'/prod/inquiries', 'post'>>('/prod/inquiries', {
    method: 'POST',
    body,
    idempotencyKey,
  })

/**
 * 供应商询价收件箱(只读)【M2 · T-21】:GET /prod/inquiries。
 *
 * 供应商查看收到的询价(D2 = A2):只读分页,`supplier_id` 取自鉴权上下文、不接收客户端传入
 * (防越权读他人收件箱 → 2002);`status` 反映是否已回应(PENDING / RESPONDED)。
 * 不提供双向往来对话写入口,对话延至 M3。
 */
export const listInquiries = (
  query: InquiriesListQuery = {},
): Promise<ApiData<'/prod/inquiries', 'get'>> =>
  request<ApiData<'/prod/inquiries', 'get'>>('/prod/inquiries', { method: 'GET', query })

// ── 首页推荐 ──────────────────────────────────────────────────────────────────

/**
 * 首页今日推荐商品卡片流【M1 首页设计先行 · G-03/9C】:GET /prod/items/recommended。
 *
 * 首页推荐区唯一数据源;非竞价、信用加权(P-01),每日定时刷新;响应复用 MarketPage 与
 * 选品广场卡片同构(不建第二套 schema),推荐依据由前端渲染为透明标签。
 */
export const listItemsRecommended = (
  query: RecommendedListQuery = {},
): Promise<ApiData<'/prod/items/recommended', 'get'>> =>
  request<ApiData<'/prod/items/recommended', 'get'>>('/prod/items/recommended', {
    method: 'GET',
    query,
  })

/**
 * 待审核商品列表(监管商品核验 R-23):GET /prod/items/review。
 *
 * 仅返回如 `REVIEWING` 商品,按 createdAt 升序分页;非审核角色 → 403 + 2002。
 */
export const listItemsReview = (
  query: ItemReviewListQuery = {},
): Promise<ApiData<'/prod/items/review', 'get'>> =>
  request<ApiData<'/prod/items/review', 'get'>>('/prod/items/review', { method: 'GET', query })

/** 当前账户的供应商绑定(只读;仅含 ACTIVE 绑定解析出的 supplierId):GET /prod/suppliers/mine。 */
export const listSuppliersMine = (): Promise<
  ApiData<'/prod/suppliers/mine', 'get'>
> => request<ApiData<'/prod/suppliers/mine', 'get'>>('/prod/suppliers/mine', { method: 'GET' })

// ── 秒杀(P-11 · PRD-6/7/8;活动库存独立分配 D22)────────────────────────────────

/**
 * 秒杀活动列表(会场:进行中 / 预告)【PRD-6 · M2 占位】:GET /prod/seckill/activities。
 *
 * 活动条目复用选品广场同构商品卡(`MarketItem`,D3),前端不必为秒杀建第二套卡片渲染。
 * **活动库存独立分配(D22)**:活动库存走 `seckill_sku.stock` 独立账本,不占用商品库存 `sku.stock`,
 * 售罄不影响商品详情页可见性与正常售价售卖。排序为「进行中在前、预告在后,同状态按开抢时间升序」,
 * 非竞价(P-01),由后端保证。
 */
export const listSeckillActivities = (
  query: SeckillActivityListQuery = {},
): Promise<ApiData<'/prod/seckill/activities', 'get'>> =>
  request<ApiData<'/prod/seckill/activities', 'get'>>('/prod/seckill/activities', {
    method: 'GET',
    query,
  })

/**
 * 秒杀活动详情(倒计时基准 / 已抢比例 / 本账号已抢件数)【PRD-7 · M2 占位】:
 * GET /prod/seckill/activities/{actId}。
 *
 * 倒计时用响应的 `serverTime` 与 `startAt`/`endAt` 计算,避免本地时钟漂移;限购按账号维度计数
 * (不按设备/IP),本账号已抢件数为 `myPurchasedQuantity`。活动不存在 → 3006;活动已结束仍可查
 * 详情(`status=ENDED`,不再可下单)。
 */
export const getSeckillActivities = (
  actId: string,
): Promise<ApiData<'/prod/seckill/activities/{actId}', 'get'>> =>
  request<ApiData<'/prod/seckill/activities/{actId}', 'get'>>(
    `/prod/seckill/activities/${actId}`,
    { method: 'GET' },
  )

/**
 * 秒杀扣活动库存(返回秒杀凭证与订单号)【PRD-8 · M2 占位】:
 * POST /prod/seckill/activities/{actId}/order。
 *
 * 只扣活动库存(D22 两套账),不扣商品库存;返回一次性 `seckillVoucher` 与 `orderId`
 * (未同步建单时为 null,前端再用凭证调 `POST /trade/orders` 建单)。活动非 `ONGOING` / 库存不足 /
 * 超出账号维度限购 → 3007,活动不存在 → 3006,`quantity` 非法 → 1002,均由 `request()` 统一抛
 * `ApiError`,本函数不判码。扣减重复敏感,幂等键由意图层给出。
 */
export const createSeckillActivitiesOrder = (
  actId: string,
  body: ApiBody<'/prod/seckill/activities/{actId}/order', 'post'>,
  idempotencyKey?: string,
): Promise<ApiData<'/prod/seckill/activities/{actId}/order', 'post'>> =>
  request<ApiData<'/prod/seckill/activities/{actId}/order', 'post'>>(
    `/prod/seckill/activities/${actId}/order`,
    { method: 'POST', body, idempotencyKey },
  )
