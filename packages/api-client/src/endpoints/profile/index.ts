/**
 * profile 服务端点(openspec/changes/add-frontend-api-layer 任务 3.11)。
 *
 * 覆盖 `services/profile/docs/openapi.yaml` 的 11 个前端 operation,一个 operation 一个具名导出
 * 异步函数;函数名由 `src/internal/naming.ts` 的 `deriveEndpointNames` 按「方法 + 路径」机械派生
 * (design.md D3,`nameOverrides` 保持为空,故本文件不手写「路径 → 函数名」映射表):
 *
 *   GET    /profile/me                       listMe
 *   PUT    /profile/me                       updateMe
 *   DELETE /profile/me                       removeMe
 *   POST   /profile/me/opt-out               optOutMe
 *   PUT    /profile/auth                     updateAuth
 *   GET    /profile/audit                    listAudit
 *   GET    /profile/feeds                    listFeeds
 *   GET    /profile/guidance                 listGuidance
 *   GET    /profile/me/habits                listMeHabits
 *   DELETE /profile/me/habits                removeMeHabits
 *   GET    /profile/merchants/{merchantId}   getMerchants
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参/出参类型全部取自生成物:`ApiData<'/path', 'method'>` / `ApiBody<'/path', 'method'>`
 *   与 `profile.paths[...]`,不手写同形 DTO;
 * - 一律经 `request()` 发请求(唯一数据访问层),不自带第二套传输、判码或错误处理;
 * - GET 用 `query`、写操作用 `body`;路径参数手工拼进 URL(契约路径里的 `{param}` 只是类型键);
 * - 返回值是 `request()` 已解包的 `Envelope.data`(design.md D4),调用方不再判 `code`。
 *
 * 幂等:本服务没有资金类写操作,11 个 operation 也都不在契约声明 `Idempotency-Key` 的 8 条
 * 写接口表(`src/idempotency.ts` 的 `IDEMPOTENT_WRITES`)内,故端点函数不引入 `idempotencyKey`
 * 形参;写方法的键由传输层按既有规则处理,端点模块不生成兜底键。
 *
 * 契约里的 `x-external-interfaces`(`POST /profile/recommend`,ASSIST → PROFILE 服务端间)不在
 * `paths` 中,前端永远不调,故本模块不导出它。
 *
 * 语义不太自然的派生名(GET 单项资源的单数路径落到 `list*`、复数资源落成 `getMerchants`)属既定
 * 派生规则,`nameOverrides` 默认留空,故不在本文件自行改名,候选覆写登记在交付 NEEDS。
 */

import type { profile } from '../../generated'
import type { ApiBody, ApiData } from '../../internal'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { profile } from '@minsheng/api-client'`,再取 `profile.components` /
 * `profile.paths`,不再深导入 `src/generated/profile`。
 */
export type * from '../../generated/profile'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 profile 已含在其中) */
export type ContractPaths = profile.paths

/** GET /profile/audit 的查询参数(分页),类型取自生成物 */
type AuditListQuery = NonNullable<profile.paths['/profile/audit']['get']['parameters']['query']>

/** GET /profile/feeds 的查询参数(分页),类型取自生成物 */
type FeedListQuery = NonNullable<profile.paths['/profile/feeds']['get']['parameters']['query']>

// ── 画像四权(J-07/J-08)──────────────────────────────────────────────────────

/** 查看画像(四权之查看):维度标签 + 数据来源与授权状态 + 个性化开关 + 习惯摘要 */
export const listMe = (): Promise<ApiData<'/profile/me', 'get'>> =>
  request<ApiData<'/profile/me', 'get'>>('/profile/me', { method: 'GET' })

/** 修改 / 主动完善画像(四权之修改):纠错标签与兴趣/职业/城市自述,操作审计留痕 */
export const updateMe = (
  body: ApiBody<'/profile/me', 'put'>,
): Promise<ApiData<'/profile/me', 'put'>> =>
  request<ApiData<'/profile/me', 'put'>>('/profile/me', { method: 'PUT', body })

/** 删除画像(四权之删除):衍生数据 30 天内清理,删除后推荐回退通用规则 */
export const removeMe = (): Promise<ApiData<'/profile/me', 'delete'>> =>
  request<ApiData<'/profile/me', 'delete'>>('/profile/me', { method: 'DELETE' })

/** 关闭个性化(四权之关闭):停止行为画像采集,推荐回退通用规则;价格与画像无关(C7) */
export const optOutMe = (): Promise<ApiData<'/profile/me/opt-out', 'post'>> =>
  request<ApiData<'/profile/me/opt-out', 'post'>>('/profile/me/opt-out', { method: 'POST' })

// ── 数据源授权管理(J-07)─────────────────────────────────────────────────────

/** 数据源授权管理(授权 / 撤回):撤回后停止该数据源采集并清理已入画像字段,留痕可查 */
export const updateAuth = (
  body: ApiBody<'/profile/auth', 'put'>,
): Promise<ApiData<'/profile/auth', 'put'>> =>
  request<ApiData<'/profile/auth', 'put'>>('/profile/auth', { method: 'PUT', body })

// ── 操作审计(J-08)───────────────────────────────────────────────────────────

/** 操作审计留痕查询(查看/修改/授权/关闭/删除全审计,仅本人可见,分页) */
export const listAudit = (
  query: AuditListQuery = {},
): Promise<ApiData<'/profile/audit', 'get'>> =>
  request<ApiData<'/profile/audit', 'get'>>('/profile/audit', { method: 'GET', query })

// ── 个性化信息与使用引导(J-10/J-11)──────────────────────────────────────────

/** 个性化信息推荐(职业/年龄/行业类信息流;关闭个性化后 `personalized=false` 回退通用信息流) */
export const listFeeds = (query: FeedListQuery = {}): Promise<ApiData<'/profile/feeds', 'get'>> =>
  request<ApiData<'/profile/feeds', 'get'>>('/profile/feeds', { method: 'GET', query })

/** 个性化使用引导(按角色与熟练度给步骤引导 / 高频直达 / 异常行为提醒;含个性化开关状态) */
export const listGuidance = (): Promise<ApiData<'/profile/guidance', 'get'>> =>
  request<ApiData<'/profile/guidance', 'get'>>('/profile/guidance', { method: 'GET' })

// ── 习惯与购买影响因素(长期记忆,J-08 四权 / J-09 排序)───────────────────────

/** 查看我的习惯与购买影响因素(只含权重 + 样本量 + 可解释证据,不返回人格推断标签) */
export const listMeHabits = (): Promise<ApiData<'/profile/me/habits', 'get'>> =>
  request<ApiData<'/profile/me/habits', 'get'>>('/profile/me/habits', { method: 'GET' })

/** 清除我的习惯与购买影响因素(四权之删除的习惯侧入口;契约标注幂等,重复调用返回 `PURGED`) */
export const removeMeHabits = (): Promise<ApiData<'/profile/me/habits', 'delete'>> =>
  request<ApiData<'/profile/me/habits', 'delete'>>('/profile/me/habits', { method: 'DELETE' })

// ── 商铺画像(M2 占位)────────────────────────────────────────────────────────

/** 商铺画像(五类特征聚合,脱敏输出、来源可查;`merchantId` 是路径参数,拼进真实地址) */
export const getMerchants = (
  merchantId: string,
): Promise<ApiData<'/profile/merchants/{merchantId}', 'get'>> =>
  request<ApiData<'/profile/merchants/{merchantId}', 'get'>>(
    `/profile/merchants/${merchantId}`,
    { method: 'GET' },
  )