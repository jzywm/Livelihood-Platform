/**
 * civic 服务端点(openspec/changes/add-frontend-api-layer 任务 2.3 / 本组 3.3)。
 *
 * 契约:services/civic/docs/openapi.yaml,20 个前端 operation 各有唯一具名导出函数
 * (spec「接口端点模块的组织与调用契约」)。本文件只做三件事,不做第四件:
 * - 函数名由 `src/internal/naming.ts` 的派生器机械给出(GET 集合 `list*` / GET 单项 `get*` /
 *   POST 动作段 `reply*`、`dispatch*`、`comment*` / POST 其余 `create*` / PUT `update*`),
 *   不自行命名;`nameOverrides` 保持默认空表(design.md D3)。
 * - 入参出参类型全部取自生成物:路径用 `ApiData` / `ApiBody` 的 Path 参数,查询参数用
 *   `civic.paths[...]['get']['parameters']['query']`,没有一处手写同形类型(design.md D4)。
 * - 一律经 `request()` 发请求:信封解包、业务码映射、鉴权、幂等键兜底都在传输层,
 *   这里不自带第二套传输或错误处理。
 *
 * 路径参数手工拼进 URL:契约路径里的 `{suggestionId}` 只是类型键,不是真实请求地址
 * (标准范式见 `src/internal/endpoint-usage.test.ts`)。
 *
 * 机械派生名读起来不自然的几处(单复数、资源名)不在本文件改名,已登记在交付说明的
 * NEEDS 里,等 `nameOverrides` 由契约负责人统一裁定。
 */

import type { civic } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { civic } from '@minsheng/api-client'`,再取 `civic.components` /
 * `civic.paths`,不再深导入 `src/generated/civic`。
 */
export type * from '../../generated/civic'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 civic 已含在其中) */
export type ContractPaths = civic.paths

// ── 查询参数类型:全部取自生成物,不另写 DTO ─────────────────────────────────────
type SuggestionListQuery = NonNullable<
  civic.paths['/civic/suggestion']['get']['parameters']['query']
>
type ProjectListQuery = NonNullable<civic.paths['/civic/projects']['get']['parameters']['query']>
type ProjectCommentListQuery = NonNullable<
  civic.paths['/civic/projects/{projectId}/comments']['get']['parameters']['query']
>
type ForumPostListQuery = NonNullable<
  civic.paths['/civic/forum/posts']['get']['parameters']['query']
>
type ShopRecommendListQuery = NonNullable<
  civic.paths['/civic/shops/recommended']['get']['parameters']['query']
>
type MerchantPostListQuery = NonNullable<civic.paths['/civic/posts']['get']['parameters']['query']>

/**
 * 写操作的附加选项。
 *
 * 契约给 civic 的 11 个写接口都声明了 `Idempotency-Key`(见各 operation 的 header),
 * 故写函数一律支持透传:调用方显式给键时原样交给 `request()`(重试复用同一键),
 * 不给时由传输层按写方法生成,本模块不生成、不改写、不缓存任何键。
 * `signal` 一并透传,便于页面离开时取消在途写请求。
 */
interface CivicWriteOptions {
  readonly idempotencyKey?: string
  readonly signal?: AbortSignal
}

// ── 群众建议 G-02(5 个)──────────────────────────────────────────────────────

/** GET /civic/suggestion:群众建议列表(含采纳公示,分页筛选) */
export const listSuggestion = (
  query: SuggestionListQuery = {},
): Promise<ApiData<'/civic/suggestion', 'get'>> =>
  request<ApiData<'/civic/suggestion', 'get'>>('/civic/suggestion', { method: 'GET', query })

/** POST /civic/suggestion:提交群众建议(实名/匿名可选) */
export const createSuggestion = (
  body: ApiBody<'/civic/suggestion', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/suggestion', 'post'>> =>
  request<ApiData<'/civic/suggestion', 'post'>>('/civic/suggestion', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
    signal: options.signal,
  })

/** GET /civic/suggestions/{suggestionId}:建议详情(含答复与采纳公示) */
export const getSuggestions = (
  suggestionId: string,
): Promise<ApiData<'/civic/suggestions/{suggestionId}', 'get'>> =>
  request<ApiData<'/civic/suggestions/{suggestionId}', 'get'>>(
    `/civic/suggestions/${suggestionId}`,
    { method: 'GET' },
  )

/** POST /civic/suggestions/{suggestionId}/reply:部门限时答复(采纳/部分采纳/不采纳 + 理由) */
export const replySuggestions = (
  suggestionId: string,
  body: ApiBody<'/civic/suggestions/{suggestionId}/reply', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/suggestions/{suggestionId}/reply', 'post'>> =>
  request<ApiData<'/civic/suggestions/{suggestionId}/reply', 'post'>>(
    `/civic/suggestions/${suggestionId}/reply`,
    {
      method: 'POST',
      body,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    },
  )

/** POST /civic/suggestions/{suggestionId}/dispatch:平台审核通过后分派部门 */
export const dispatchSuggestions = (
  suggestionId: string,
  body: ApiBody<'/civic/suggestions/{suggestionId}/dispatch', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/suggestions/{suggestionId}/dispatch', 'post'>> =>
  request<ApiData<'/civic/suggestions/{suggestionId}/dispatch', 'post'>>(
    `/civic/suggestions/${suggestionId}/dispatch`,
    {
      method: 'POST',
      body,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    },
  )

// ── 民生项目 H-01 / H-02(7 个)───────────────────────────────────────────────

/** GET /civic/projects:民生项目公开列表(计划/资金/工期/责任部门,分页筛选) */
export const listProjects = (
  query: ProjectListQuery = {},
): Promise<ApiData<'/civic/projects', 'get'>> =>
  request<ApiData<'/civic/projects', 'get'>>('/civic/projects', { method: 'GET', query })

/** POST /civic/projects:民生项目发布 */
export const createProjects = (
  body: ApiBody<'/civic/projects', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/projects', 'post'>> =>
  request<ApiData<'/civic/projects', 'post'>>('/civic/projects', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
    signal: options.signal,
  })

/** GET /civic/projects/{projectId}:民生项目详情与进度 */
export const getProjects = (
  projectId: string,
): Promise<ApiData<'/civic/projects/{projectId}', 'get'>> =>
  request<ApiData<'/civic/projects/{projectId}', 'get'>>(`/civic/projects/${projectId}`, {
    method: 'GET',
  })

/** PUT /civic/projects/{projectId}/progress:责任部门同步项目进度(图文/视频/数据) */
export const updateProjectsProgress = (
  projectId: string,
  body: ApiBody<'/civic/projects/{projectId}/progress', 'put'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/projects/{projectId}/progress', 'put'>> =>
  request<ApiData<'/civic/projects/{projectId}/progress', 'put'>>(
    `/civic/projects/${projectId}/progress`,
    {
      method: 'PUT',
      body,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    },
  )

/** POST /civic/projects/{projectId}/comment:群众对项目提意见 */
export const commentProjects = (
  projectId: string,
  body: ApiBody<'/civic/projects/{projectId}/comment', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/projects/{projectId}/comment', 'post'>> =>
  request<ApiData<'/civic/projects/{projectId}/comment', 'post'>>(
    `/civic/projects/${projectId}/comment`,
    {
      method: 'POST',
      body,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    },
  )

/** GET /civic/projects/{projectId}/comments:项目意见列表(含建设方回应公示) */
export const getProjectsComments = (
  projectId: string,
  query: ProjectCommentListQuery = {},
): Promise<ApiData<'/civic/projects/{projectId}/comments', 'get'>> =>
  request<ApiData<'/civic/projects/{projectId}/comments', 'get'>>(
    `/civic/projects/${projectId}/comments`,
    { method: 'GET', query },
  )

/** POST /civic/projects/{projectId}/comments/{commentId}/reply:建设方限时回应 */
export const replyProjectsComments = (
  projectId: string,
  commentId: string,
  body: ApiBody<'/civic/projects/{projectId}/comments/{commentId}/reply', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/projects/{projectId}/comments/{commentId}/reply', 'post'>> =>
  request<ApiData<'/civic/projects/{projectId}/comments/{commentId}/reply', 'post'>>(
    `/civic/projects/${projectId}/comments/${commentId}/reply`,
    {
      method: 'POST',
      body,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    },
  )

// ── 行业圈层论坛 E-01(4 个)─────────────────────────────────────────────────

/** POST /civic/forum/post:行业圈层论坛发帖 */
export const createForumPost = (
  body: ApiBody<'/civic/forum/post', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/forum/post', 'post'>> =>
  request<ApiData<'/civic/forum/post', 'post'>>('/civic/forum/post', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
    signal: options.signal,
  })

/** GET /civic/forum/posts:论坛帖子列表(按圈层/关键词筛选,分页) */
export const listForumPosts = (
  query: ForumPostListQuery = {},
): Promise<ApiData<'/civic/forum/posts', 'get'>> =>
  request<ApiData<'/civic/forum/posts', 'get'>>('/civic/forum/posts', { method: 'GET', query })

/** GET /civic/forum/posts/{postId}:帖子详情(含回复) */
export const getForumPosts = (
  postId: string,
): Promise<ApiData<'/civic/forum/posts/{postId}', 'get'>> =>
  request<ApiData<'/civic/forum/posts/{postId}', 'get'>>(`/civic/forum/posts/${postId}`, {
    method: 'GET',
  })

/** POST /civic/forum/posts/{postId}/reply:回帖 */
export const replyForumPosts = (
  postId: string,
  body: ApiBody<'/civic/forum/posts/{postId}/reply', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/forum/posts/{postId}/reply', 'post'>> =>
  request<ApiData<'/civic/forum/posts/{postId}/reply', 'post'>>(
    `/civic/forum/posts/${postId}/reply`,
    {
      method: 'POST',
      body,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    },
  )

// ── 优质小店 E-02(2 个)─────────────────────────────────────────────────────

/** GET /civic/shops/recommended:优质小店免费推广榜(信用加权,非竞价) */
export const listShopsRecommended = (
  query: ShopRecommendListQuery = {},
): Promise<ApiData<'/civic/shops/recommended', 'get'>> =>
  request<ApiData<'/civic/shops/recommended', 'get'>>('/civic/shops/recommended', {
    method: 'GET',
    query,
  })

/** POST /civic/shops/{merchantId}/reviews:群众点评小店 */
export const createShopsReviews = (
  merchantId: string,
  body: ApiBody<'/civic/shops/{merchantId}/reviews', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/shops/{merchantId}/reviews', 'post'>> =>
  request<ApiData<'/civic/shops/{merchantId}/reviews', 'post'>>(
    `/civic/shops/${merchantId}/reviews`,
    {
      method: 'POST',
      body,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    },
  )

// ── 商户动态流 E-04(2 个)───────────────────────────────────────────────────

/** GET /civic/posts:动态流列表(传 merchantId = 店铺主页,不传 = 首页动态流) */
export const listPosts = (
  query: MerchantPostListQuery = {},
): Promise<ApiData<'/civic/posts', 'get'>> =>
  request<ApiData<'/civic/posts', 'get'>>('/civic/posts', { method: 'GET', query })

/** POST /civic/posts:商户发布动态(图文/短视频) */
export const createPosts = (
  body: ApiBody<'/civic/posts', 'post'>,
  options: CivicWriteOptions = {},
): Promise<ApiData<'/civic/posts', 'post'>> =>
  request<ApiData<'/civic/posts', 'post'>>('/civic/posts', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
    signal: options.signal,
  })