/**
 * acc 服务端点模块(openspec/changes/add-frontend-api-layer 任务 3.1)。
 *
 * 覆盖 `services/acc/docs/openapi.yaml` 的 19 个 operation,一个 operation 一个具名导出异步函数;
 * 函数名由 `src/internal/naming.ts` 的 `deriveEndpointNames` 机械派生(design.md D3):
 *
 *   GET    /acc/captcha                       listCaptcha
 *   POST   /acc/captcha/verify                verifyCaptcha
 *   POST   /acc/register                      register
 *   GET    /acc/realname/status               listRealnameStatus
 *   POST   /acc/realname/nfc                  createRealnameNfc
 *   POST   /acc/auth/login                    loginAuth
 *   POST   /acc/auth/refresh                  refreshAuth
 *   POST   /acc/auth/logout                   logoutAuth
 *   GET    /acc/me                            listMe
 *   GET    /acc/wallet/flows                  listWalletFlows
 *   GET    /acc/wallet/summary                listWalletSummary
 *   GET    /acc/wallet/flows/export           listWalletFlowsExport
 *   POST   /acc/wallet/bind                   bindWallet
 *   GET    /acc/wallet/bindings               listWalletBindings
 *   PUT    /acc/wallet/bindings/{bindingId}   updateWalletBindings
 *   DELETE /acc/wallet/bindings/{bindingId}   removeWalletBindings
 *   GET    /acc/funds/audit                   listFundsAudit
 *   POST   /acc/funds/reconcile               reconcileFunds
 *   POST   /acc/account/close                 closeAccount
 *
 * 调用契约(spec「接口端点模块的组织与调用契约」):
 * - 入参出参类型全部取自生成物:`ApiData<'/acc/…', 'get'>` / `ApiBody<'/acc/…', 'post'>` /
 *   `acc.paths[…]['parameters']['query']`,不手写同形 DTO;
 * - 一律经 `request()` 发请求,不自带传输、判码或错误处理(信封在 `request()` 内解开);
 * - GET 用 `query`、写操作用 `body`,路径参数(`{bindingId}`)手工拼进 URL;
 * - 资金类写操作(bind / replace / reconcile,契约声明 `Idempotency-Key`)支持并原样透传
 *   `idempotencyKey`,键由意图层生成(见 `src/idempotency.ts` D7),本模块不生成兜底键。
 *
 * 两条契约形状上的已知限制(不在本组写域内,见交付 NEEDS):
 * - `GET /acc/wallet/flows/export` 的 200 响应是 xlsx 二进制,不是 `application/json`,
 *   故 `ApiData` 对它为 `never`;这里按生成物里该 mime 的内容类型标注返回值,
 *   而 `responseType: 'blob'` 属传输层(`request.ts` / `src/transport`)尚未提供的能力。
 * - `/acc/auth/refresh`、`/acc/auth/logout` 的 Cookie 头由浏览器自动携带,端点函数不接收凭据。
 */

import type { acc } from '../../generated'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { request } from '../../request'

/**
 * 本服务的契约命名空间随端点函数一起从包根导出(complete-miniprogram-consumer 7.1):
 * 端侧写 `import type { acc } from '@minsheng/api-client'`,再取 `acc.components` / `acc.paths`,
 * 不再深导入 `src/generated/acc`。
 */
export type * from '../../generated/acc'

/** 本服务的契约 `paths` 类型(端点函数 Path 参数的来源;服务前缀 acc 已含在其中) */
export type ContractPaths = acc.paths

/** 资金类写操作的调用选项 */
export interface AccWriteOptions {
  /**
   * 幂等键:契约声明 `Idempotency-Key` 的 acc 写接口(bind / replace / reconcile)由意图层给出,
   * 本模块原样透传;畸形或不给键的后果由传输层按契约口径处理,端点函数不自行生成。
   */
  readonly idempotencyKey?: string
}

// ── 查询参数类型:一律取生成物,不另写 DTO ──────────────────────────────────────

type CaptchaQuery = NonNullable<acc.paths['/acc/captcha']['get']['parameters']['query']>

type RealnameStatusQuery = NonNullable<
  acc.paths['/acc/realname/status']['get']['parameters']['query']
>

type WalletFlowsQuery = NonNullable<acc.paths['/acc/wallet/flows']['get']['parameters']['query']>

type WalletFlowsExportQuery = NonNullable<
  acc.paths['/acc/wallet/flows/export']['get']['parameters']['query']
>

type FundsAuditQuery = NonNullable<acc.paths['/acc/funds/audit']['get']['parameters']['query']>

/**
 * 导出账单的响应体类型:取自生成物里该 operation 200 响应的 xlsx 内容类型
 * (不是手写同形类型;`ApiData` 只解 `application/json`,故这里直接引用契约节点)。
 */
type WalletFlowsExportFile =
  acc.paths['/acc/wallet/flows/export']['get']['responses'][200]['content']['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']

// ── 人机验证 ──────────────────────────────────────────────────────────────────

/** 获取人机验证挑战(默认滑块,可降级图形);`type` 缺省由后端取 SLIDER。 */
export const listCaptcha = (query: CaptchaQuery = {}): Promise<ApiData<'/acc/captcha', 'get'>> =>
  request<ApiData<'/acc/captcha', 'get'>>('/acc/captcha', { method: 'GET', query })

/** 校验人机验证结果,成功时下发一次性凭证 `verifyToken`(供注册/登录回填)。 */
export const verifyCaptcha = (
  body: ApiBody<'/acc/captcha/verify', 'post'>,
): Promise<ApiData<'/acc/captcha/verify', 'post'>> =>
  request<ApiData<'/acc/captcha/verify', 'post'>>('/acc/captcha/verify', { method: 'POST', body })

// ── 注册与实名 ────────────────────────────────────────────────────────────────

/** 注册(实名登录入口,返回第三方授权跳转地址与业务号)。 */
export const register = (
  body: ApiBody<'/acc/register', 'post'>,
): Promise<ApiData<'/acc/register', 'post'>> =>
  request<ApiData<'/acc/register', 'post'>>('/acc/register', { method: 'POST', body })

/** 按 `bizId` 轮询实名状态;`bizId` 是契约必填查询参数,故无缺省值。 */
export const listRealnameStatus = (
  query: RealnameStatusQuery,
): Promise<ApiData<'/acc/realname/status', 'get'>> =>
  request<ApiData<'/acc/realname/status', 'get'>>('/acc/realname/status', { method: 'GET', query })

/** 强实名增强(NFC 读证 + 人脸活体)。 */
export const createRealnameNfc = (
  body: ApiBody<'/acc/realname/nfc', 'post'>,
): Promise<ApiData<'/acc/realname/nfc', 'post'>> =>
  request<ApiData<'/acc/realname/nfc', 'post'>>('/acc/realname/nfc', { method: 'POST', body })

// ── 会话 ──────────────────────────────────────────────────────────────────────

/** 免密登录:短 token 在响应体,长 token 仅经 `Set-Cookie` 下发(浏览器自动携带)。 */
export const loginAuth = (
  body: ApiBody<'/acc/auth/login', 'post'>,
): Promise<ApiData<'/acc/auth/login', 'post'>> =>
  request<ApiData<'/acc/auth/login', 'post'>>('/acc/auth/login', { method: 'POST', body })

/**
 * 换发 token 对:凭 Cookie 中的长 token 换发,无请求体。
 * 传输层对 `/acc/auth/*` 不做 401 自动换发与重放,避免换发失败时递归。
 */
export const refreshAuth = (): Promise<ApiData<'/acc/auth/refresh', 'post'>> =>
  request<ApiData<'/acc/auth/refresh', 'post'>>('/acc/auth/refresh', { method: 'POST' })

/** 登出(吊销当前会话族,幂等)。 */
export const logoutAuth = (): Promise<ApiData<'/acc/auth/logout', 'post'>> =>
  request<ApiData<'/acc/auth/logout', 'post'>>('/acc/auth/logout', { method: 'POST' })

/** 当前用户 + 角色 + 实名状态(脱敏)。 */
export const listMe = (): Promise<ApiData<'/acc/me', 'get'>> =>
  request<ApiData<'/acc/me', 'get'>>('/acc/me', { method: 'GET' })

// ── 钱包记账簿 ────────────────────────────────────────────────────────────────

/** 本人钱包流水分页查询(页码/页大小/类型/日期区间)。 */
export const listWalletFlows = (
  query: WalletFlowsQuery = {},
): Promise<ApiData<'/acc/wallet/flows', 'get'>> =>
  request<ApiData<'/acc/wallet/flows', 'get'>>('/acc/wallet/flows', { method: 'GET', query })

/** 钱包记账簿汇总(累计入/出与各类型合计)。 */
export const listWalletSummary = (): Promise<ApiData<'/acc/wallet/summary', 'get'>> =>
  request<ApiData<'/acc/wallet/summary', 'get'>>('/acc/wallet/summary', { method: 'GET' })

/** 导出钱包流水 Excel 账单(响应体是二进制流,见文件头「已知限制」)。 */
export const listWalletFlowsExport = (
  query: WalletFlowsExportQuery = {},
): Promise<WalletFlowsExportFile> =>
  request<WalletFlowsExportFile>('/acc/wallet/flows/export', { method: 'GET', query })

/** 绑定收款账户(资金类写操作,幂等键由意图层给出并透传)。 */
export const bindWallet = (
  body: ApiBody<'/acc/wallet/bind', 'post'>,
  options: AccWriteOptions = {},
): Promise<ApiData<'/acc/wallet/bind', 'post'>> =>
  request<ApiData<'/acc/wallet/bind', 'post'>>('/acc/wallet/bind', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

/** 查询收款账户绑定列表。 */
export const listWalletBindings = (): Promise<ApiData<'/acc/wallet/bindings', 'get'>> =>
  request<ApiData<'/acc/wallet/bindings', 'get'>>('/acc/wallet/bindings', { method: 'GET' })

/** 更换收款账户绑定(资金类写操作,沿用幂等键防重复)。 */
export const updateWalletBindings = (
  bindingId: string,
  body: ApiBody<'/acc/wallet/bindings/{bindingId}', 'put'>,
  options: AccWriteOptions = {},
): Promise<ApiData<'/acc/wallet/bindings/{bindingId}', 'put'>> =>
  request<ApiData<'/acc/wallet/bindings/{bindingId}', 'put'>>(`/acc/wallet/bindings/${bindingId}`, {
    method: 'PUT',
    body,
    idempotencyKey: options.idempotencyKey,
  })

/** 解绑收款账户(契约未声明 `Idempotency-Key`,故不接收幂等键)。 */
export const removeWalletBindings = (
  bindingId: string,
): Promise<ApiData<'/acc/wallet/bindings/{bindingId}', 'delete'>> =>
  request<ApiData<'/acc/wallet/bindings/{bindingId}', 'delete'>>(
    `/acc/wallet/bindings/${bindingId}`,
    { method: 'DELETE' },
  )

// ── 资金监管 ──────────────────────────────────────────────────────────────────

/** 监管端资金流水审计(全量 + 对账状态筛选)。 */
export const listFundsAudit = (
  query: FundsAuditQuery = {},
): Promise<ApiData<'/acc/funds/audit', 'get'>> =>
  request<ApiData<'/acc/funds/audit', 'get'>>('/acc/funds/audit', { method: 'GET', query })

/** 触发资金对账(资金类写操作,幂等键由意图层给出并透传)。 */
export const reconcileFunds = (
  body: ApiBody<'/acc/funds/reconcile', 'post'>,
  options: AccWriteOptions = {},
): Promise<ApiData<'/acc/funds/reconcile', 'post'>> =>
  request<ApiData<'/acc/funds/reconcile', 'post'>>('/acc/funds/reconcile', {
    method: 'POST',
    body,
    idempotencyKey: options.idempotencyKey,
  })

// ── 账号 ──────────────────────────────────────────────────────────────────────

/** 账号注销(danger 操作,二次确认由页面承担;契约未声明幂等键)。 */
export const closeAccount = (
  body: ApiBody<'/acc/account/close', 'post'>,
): Promise<ApiData<'/acc/account/close', 'post'>> =>
  request<ApiData<'/acc/account/close', 'post'>>('/acc/account/close', { method: 'POST', body })