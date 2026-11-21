/**
 * ACC-09 当前用户取数(openspec 变更 add-frontend-home-page · 任务 3.1 / 3.3)。
 *
 * 依据:
 * - docs/接口文档汇总.md ACC-09(约 864 行):`GET /acc/me`,Bearer 鉴权,出参
 *   `Envelope<Account>`;`Account{accountId, role, realNameStatus, walletStatus,
 *   mobile(脱敏), realName(脱敏), createdAt}`;401 对应业务码 2001。
 * - design.md D8(取数通道):页面不直发请求,真实取数一律经 `@minsheng/api-client` 的
 *   端点函数(内部经唯一的 `request()`);类型取生成物,不手写同形类型(契约漂移由
 *   scripts/check-contract-drift.mjs 兜底)。
 * - design.md「协同约束」与 docs/联调口径/pending.md P-15:当前契约 `role` 为单值,
 *   `roles` / `primaryRole` 待 ACC 契约升版补齐;读取位与回落策略见 `useAccountProfile.ts`。
 *
 * 本模块只做「真实接口」取数,不提供 dev 占位分支:ACC 服务后端已实现、网关已放行
 * (`Path=/api/v1/acc/**`),与 cred / trace / ticket / prod 的 mock 先行口径不同。
 *
 * 任务 3.3 收口:`add-frontend-api-layer` 已归档,真实分支改为调端点函数 `acc.listMe()`,
 * 本文件不再出现契约路径字面量、也不直接经 `request()` 取数。
 */
import { acc as accApi } from '@minsheng/api-client'
import type { acc } from '@minsheng/api-client/src/generated'

/**
 * 当前用户账户信息(ACC-09 出参)。
 *
 * 服务命名空间走生成物聚合入口的子路径,且必须**点号访问** `acc.components[...]`——
 * 方括号访问服务名会被 TS 解释成索引类型并报 TS2709。
 */
export type AccountProfile = acc.components['schemas']['Account']

/**
 * 取当前用户账户信息(真实接口)。
 *
 * 失败一律由端点函数内的 `request()` 抛出 `ApiError` 自然冒泡(网络 / http / 业务码 2001 等),
 * 本函数不吞错、不返回空对象冒充成功——401 的会话清理与跳登录由既有请求层 + 路由守卫负责,
 * 页面侧不重复处理(任务 3.1 交付契约)。
 */
export async function fetchAccountProfile(): Promise<AccountProfile> {
  return accApi.listMe()
}