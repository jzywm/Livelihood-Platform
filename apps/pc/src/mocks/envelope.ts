/**
 * 统一响应包络(openspec/changes/add-frontend-api-layer 任务 5.1)。
 *
 * 形状取自契约 `Envelope`:`{ code, message, data, traceId, timestamp }`,成功 `code = 0`。
 * **成员集合不在此手写**:`MockEnvelope` 是生成类型的包装(对 `Envelope` 做 `Omit` 后只把
 * `data` 收窄成具体业务数据),见 `scripts/check-handwritten-api-types.mjs` 的放行判据
 * 「对生成类型的别名 / 包装」;手抄字段会被该门禁判红。
 *
 * 业务错误一律「HTTP 200 + 非 0 code」:这与传输层口径一致(`request()` 内信封优先于 HTTP 状态),
 * 页面拿到的仍是 `ApiError`,四态里的「错误态」因此与真实后端同路。
 */
import { HttpResponse } from 'msw'
import type { settle } from '@minsheng/api-client'
import type { MockResponseBody } from './types'

/**
 * 契约 Envelope 的类型锚点:取 settle 某个列表端点的 200 响应体全文。
 * `Envelope` 是 `_common` 的公共结构,被 14 份契约各内联一份(design.md D2),
 * 取业务服务的那一份(其 `code` 覆盖 0 与全部 ErrorCode 分段),不用网关生成物
 * (网关的 `code` 只是 GatewayErrorCode 子集,不含 0)。
 */
type ContractEnvelope = MockResponseBody<settle.ContractPaths, '/settle/payrolls', 'get'>

/** `Envelope` + 具体业务数据(把可选的 `data: unknown` 收窄成 T,失败时为 null) */
export type MockEnvelope<T> = Omit<ContractEnvelope, 'data'> & { data: T | null }

/** 联调响应的链路标识固定值,便于在控制台一眼区分真后端与拦截器(字符集符合契约 `^[A-Za-z0-9._-]+$`) */
export const MOCK_TRACE_ID = 'mock-g18-0000'

const envelope = <T>(code: number, message: string, data: T | null): MockEnvelope<T> => ({
  code: code as ContractEnvelope['code'],
  message,
  data,
  traceId: MOCK_TRACE_ID,
  timestamp: new Date().toISOString(),
})

/** 成功响应:业务数据放进 data,信封在传输层被解开 */
export const ok = <T>(data: T, message = 'ok'): Response =>
  HttpResponse.json(envelope(0, message, data))

/**
 * 失败响应:code 取 `_common` 的 ErrorCode 分段
 * (1xxx 参数 / 2xxx 鉴权 / 3xxx 业务规则 / 4xxx 第三方 / 5xxx 系统)。
 */
export const fail = (code: number, message: string): Response =>
  HttpResponse.json(envelope(code, message, null))