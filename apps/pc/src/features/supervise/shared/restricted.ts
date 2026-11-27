/**
 * 监管端「数据级受限」判定与描述(openspec 变更 add-supervise-pages · 任务 5.1;
 * spec Requirement「监管越权分层与整页拦截分离」的两个 Scenario)。
 *
 * 唯一事实源是 `@minsheng/api-client` 的 `ApiError`(父 agent Ruling 1):
 * - 受限 = `error instanceof ApiError && error.kind === 'forbidden'`;
 * - MUST NOT 用 HTTP 状态字面量 403 自行判断,也不把 `business` / `http` 当受限;
 * - 其余 kind 维持各页既有错误态,不走受限表达。
 *
 * 本文件只做纯数据判断与描述,不渲染、不取数;渲染件见 `RestrictedNotice.tsx`。
 * 描述结果中的 `traceId` / `code` 原样透传服务端给出的值(可追溯),不存在时为 `undefined`,
 * 由渲染件决定不渲染空占位。
 */

import { ApiError } from '@minsheng/api-client'

/** 受限描述:服务端原因 + 可追溯标识(traceId / 业务码),后两者缺省即无 */
export interface Restriction {
  /** 受限原因:forbidden 时取服务端给出的 `ApiError.message`;非受限 / 非 Error 时为稳定兜底文案 */
  readonly reason: string
  /** 服务端链路标识:存在时由受限表达原值展示 */
  readonly traceId?: string
  /** 服务端业务码(如 2002);只透传,不在前端推断含义 */
  readonly code?: number
}

/**
 * 稳定兜底原因:调用方没拿到具体的 `ApiError`(或异常值不是 Error)时使用。
 * 文案固定,保证每一处受限表达都有可读原因,不会出现空白。
 */
export const RESTRICTION_FALLBACK_REASON = '该内容受限（服务端未返回具体原因）'

/**
 * 是否为「数据级受限」(唯一判定依据,父 agent Ruling 1)。
 *
 * 只认 `ApiError.kind === 'forbidden'`:
 * - HTTP 403 但业务码不是 2002 时,`request()` 会映射成 `business` / `http`,不算受限;
 * - `business` / `http` / `network` 等其余 kind 一律返回 false,由各页既有错误态承载。
 *
 * 入参是 `unknown`:任何异常值(含 `null` / 字符串 / 原型污染对象)都只会得到 false,不抛错。
 */
export function isRestricted(error: unknown): boolean {
  return error instanceof ApiError && error.kind === 'forbidden'
}

/**
 * 受限描述(父 agent Ruling 2):forbidden 时取 `ApiError.message` 作原因,
 * `traceId` / `code` 原样透传;非 forbidden 或非 Error 时给稳定兜底原因,
 * `traceId` / `code` 均为 `undefined`。
 *
 * MUST NOT 抛错:入参可能是任意 reject 值(字符串 / 数字 / 原型污染对象等)。
 */
export function describeRestriction(error: unknown): Restriction {
  if (isRestricted(error)) {
    const apiError = error as ApiError
    const reason = apiError.message.trim() === '' ? RESTRICTION_FALLBACK_REASON : apiError.message
    return {
      reason,
      traceId: apiError.traceId,
      code: apiError.code,
    }
  }

  return { reason: RESTRICTION_FALLBACK_REASON }
}

/**
 * 由请求态的 forbidden 分支(`RequestState.forbidden` 只保留 message)与原始错误共同得到描述。
 *
 * 为什么需要它:`fromError()` 把 forbidden 折叠成 `{ status: 'forbidden', message }`,
 * `traceId` / `code` 只存在于原始的 `ApiError` 上;页面把「查询缓存里的原始错误」传进来,
 * 就能在保留 `state.message` 兜底的同时恢复可追溯信息(任务 5.1 的验收口径)。
 * 原始错误不是 forbidden 时仍使用 `state.message`(非空)或稳定兜底文案,不抛错。
 */
export function describeRestrictionState(message: string, error?: unknown): Restriction {
  if (isRestricted(error)) return describeRestriction(error)
  return { reason: message.trim() === '' ? RESTRICTION_FALLBACK_REASON : message }
}