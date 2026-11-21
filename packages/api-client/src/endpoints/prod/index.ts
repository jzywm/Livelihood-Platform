/**
 * prod(选品广场 / 商品上架 / 供应商主页 / 采购决策辅助)服务端点函数 ——
 * openspec/changes/add-frontend-api-layer 任务 3.8。
 *
 * 契约:`services/prod/docs/openapi.yaml` 的 11 个 operation,一个 operation 对应一个具名导出函数。
 * 函数名由 `src/internal/naming.ts` 的派生器机械得到,本文件不另起命名规则、不改 `nameOverrides`
 * (design.md D3);派生结果与契约语义的出入只登记在任务书的 NEEDS 里,不在本文件里造特例。
 *
 * 每个端点函数都遵守本变更的调用契约(spec「接口端点模块的组织与调用契约」):
 * - 一律经 `request()` 发请求(唯一数据访问层),不自带传输、重试或错误处理;
 * - 入参出参类型全部取自生成物:`ApiData<'路径', '方法'>` / `ApiBody<'路径', '方法'>`,
 *   `query` 的类型也取 `prod.paths[...]['get']['parameters']['query']`,不手写同形类型;
 * - 路径参数手工拼进 URL(契约路径里的 `{itemId}` / `{supplierId}` 只是类型键);
 * - GET 走 `query`,写操作走 `body`;写操作同时支持透传 `idempotencyKey`。本服务没有资金类写
 *   操作(契约未声明 `Idempotency-Key`),幂等键按统一口径留给意图层,传输层只透传不代生成。
 *
 * 派生名备注(契约语义 vs 派生名,详见任务书 NEEDS):
 * - `getItems` 是「单个商品详情」,路径含动态段但资源段是复数 `items`,派生器按资源段命名;
 * - `createItems` 实为「商品上架审核提交」(POST /prod/items),派生器按「创建资源」兜底;
 * - `createAssist` 实为「采购决策辅助(需求→候选收敛→横向对比)」,不是创建一条业务记录;
 * - `listItemsMine` 是「我的商品列表」,因路径无动态段而定为集合查询,名字与本服务其他列表一致。
 * 以上均属派生器规则的可接受结果,未登记 `nameOverrides`。
 */

import type { prod } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 prod 已含在其中) */
export type ContractPaths = prod.paths

/** 选品广场检索的查询参数(取自生成物:分页 / 品类 / 信用分 / 溯源 / 价格 / 距地 / 排序 / 关键词) */
type MarketListQuery = NonNullable<prod.paths['/prod/items']['get']['parameters']['query']>

/** 我的商品列表的查询参数(取自生成物:分页 / 商品状态) */
type MyItemListQuery = NonNullable<prod.paths['/prod/items/mine']['get']['parameters']['query']>

/** 我的收藏列表的查询参数(取自生成物:分页 / 收藏类型) */
type FavoriteListQuery = NonNullable<prod.paths['/prod/favorites']['get']['parameters']['query']>

/** 首页今日推荐卡片的查询参数(取自生成物:分页 / 品类) */
type RecommendedListQuery = NonNullable<
  prod.paths['/prod/items/recommended']['get']['parameters']['query']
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