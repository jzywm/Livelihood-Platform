/**
 * 意图键 hook(openspec/changes/add-frontend-utils tasks 3.4 / 3.5 / 3.6 / 3.7、
 * design.md D2–D6)。
 *
 * 一个业务意图 = 场景 slug + 请求体指纹;同一指纹在成功/明确失败之前复用同一把键:
 * - 双击、网络层重试 → 复用(服务端按同键回放);
 * - 请求体实质变化 → 换键(不能静默拿回旧结果);
 * - 成功、明确失败 → 轮换(下一次是新的业务意图);
 * - 未知(3008 / 5xx / 超时 / 网络 / 取消)→ **保留键并持久化**,锁定提交,
 *   只有用户显式确认「记录中没有」后才解锁;解锁后仍用**同一把键**重提(D5、spec「未知结果不得按失败处理」)。
 *
 * 本 hook 不做自动重试,也不在未知态下偷偷换键;所有网络动作由注入的 submit 函数完成,
 * 因此用例可以用假时钟 + 提交桩覆盖五个集成场景,不访问真实网络。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { safeStorage } from '@minsheng/shared'
import type { SafeStorage } from '@minsheng/shared'
import {
  classifyOutcome,
  createIntentKeyState,
  fingerprint as buildFingerprint,
  rotate,
  restoreIntentKeyState,
} from '@minsheng/api-client'
import type {
  IntentKeyState,
  IntentOutcome,
  IntentPhase,
  OutcomeInput,
} from '@minsheng/api-client'
import { selectUserId, useSessionStore } from '../stores/sessionStore'
import {
  clearIntentRecords,
  findUnknownIntent,
  removeIntentRecord,
  writeUnknownIntent,
} from '../lib/intentStorage'

/** 提交函数收到的上下文:键与指纹由意图层给出,调用方不得自行替换键 */
export interface IntentSubmitContext {
  readonly key: string
  readonly fingerprint: string
}

/** 提交函数的返回值:void/null 视为成功,或返回 `{status, code, kind}` 参与分类 */
export type IntentSubmitResult = OutcomeInput | void | null

/** 注入的提交动作:生产路径包 api-client 的 request(),用例注入纯桩 */
export type IntentSubmit = (
  context: IntentSubmitContext,
) => IntentSubmitResult | Promise<IntentSubmitResult>

export interface UseIntentKeyInput {
  /** 场景 slug,取值来自 `IDEMPOTENT_WRITES` */
  readonly intent: string
  /** 请求体;指纹由它推导,变化即视为新意图 */
  readonly payload: unknown
  /** false 时 submit 直接返回 null(如页面未通过校验) */
  readonly enabled?: boolean
  /** 持久化记录的路由标识;缺省取当前 pathname */
  readonly route?: string
  /** 提交函数;也可在调用 submit 时注入 */
  readonly submit?: IntentSubmit
}

export interface UseIntentKeyOptions {
  /** 可注入的键生成器(测试用固定序列,design.md D13) */
  readonly generateKey?: (intent: string) => string
  /** 可注入的时钟(毫秒),用于 TTL 断言 */
  readonly now?: () => number
  /** 可注入的存储;缺省 safeStorage(测试用内存实现) */
  readonly storage?: SafeStorage
}

export interface UseIntentKeyResult {
  /** 当前意图的幂等键 */
  readonly key: string
  /** 当前请求体的指纹 */
  readonly fingerprint: string
  /** 当前阶段;页面据此锁定/恢复提交入口 */
  readonly phase: IntentPhase
  /** 最近一次失败/未知的分类入参,供失败态与链路标识展示 */
  readonly error: OutcomeInput | null
  /**
   * 发起一次提交。未知态下返回 null 且不执行(必须走 acknowledgeMissing);
   * `enabled === false` 或没有注入提交函数时同样返回 null。
   */
  readonly submit: (task?: IntentSubmit) => Promise<IntentOutcome | null>
  /**
   * 用户确认「记录中没有该笔」:清除持久化记录、回到 idle,但**保留同一把键**。
   * 保留键是安全关键:首笔请求可能已在服务端成功而前端未拿到结果,用同键重试时
   * 服务端会回放首次结果;若这里换新键,就会把「不确定」变成第二笔业务。
   * 键只在成功或明确失败后轮换(见 submit 与 design.md D3/D5)。
   */
  readonly acknowledgeMissing: () => void
}

interface InternalState {
  readonly keyState: IntentKeyState
  readonly phase: IntentPhase
  readonly error: OutcomeInput | null
}

const hasOwn = (value: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key)

/**
 * 把提交函数的返回值转成分类入参:
 * - 只返回业务数据(没有 status/code/kind)按成功处理,避免把 `{id: '...'}` 误判为失败;
 * - 显式返回分类字段时原样收窄。
 */
const toOutcomeInput = (result: unknown): OutcomeInput => {
  if (typeof result !== 'object' || result === null) return { status: 200, code: 0 }

  const record = result as Record<string, unknown>
  const traceId = typeof record.traceId === 'string' ? record.traceId : undefined
  if (!hasOwn(record, 'status') && !hasOwn(record, 'code') && !hasOwn(record, 'kind')) {
    return { status: 200, code: 0, traceId }
  }

  return {
    status: typeof record.status === 'number' ? record.status : undefined,
    code: typeof record.code === 'number' ? record.code : undefined,
    kind: typeof record.kind === 'string' ? record.kind : undefined,
    traceId,
  }
}

/**
 * 把被捕获的异常转成分类入参:
 * - ApiError 的 kind/status/code 直接可用;
 * - axios 的 ECONNABORTED / ERR_CANCELED 与 DOM 的 AbortError 映射为超时/取消;
 * - 其余无法识别的异常按网络类未知处理(宁可让用户确认,也不误判为失败后换键重下)。
 */
const toOutcomeInputFromError = (error: unknown): OutcomeInput => {
  if (typeof error !== 'object' || error === null) return { kind: 'network' }

  const record = error as Record<string, unknown>
  const status = typeof record.status === 'number' ? record.status : undefined
  const code = typeof record.code === 'number' ? record.code : undefined
  const traceId = typeof record.traceId === 'string' ? record.traceId : undefined
  let kind = typeof record.kind === 'string' ? record.kind : undefined

  const transportCode = typeof record.code === 'string' ? record.code : undefined
  if (kind === undefined && (transportCode === 'ECONNABORTED' || transportCode === 'ETIMEDOUT')) {
    kind = 'timeout'
  }
  if (kind === undefined && transportCode === 'ERR_CANCELED') kind = 'cancelled'
  if (kind === undefined && record.name === 'AbortError') kind = 'cancelled'

  if (status === undefined && code === undefined && kind === undefined) {
    return { kind: 'network', traceId }
  }
  return { status, code, kind, traceId }
}

/** 路由标识:不依赖 react-router,避免 hook 只能在 Router 内使用 */
const readPathname = (): string => {
  const location = (globalThis as { location?: { pathname?: string } }).location
  const pathname = location?.pathname
  return typeof pathname === 'string' && pathname !== '' ? pathname : '/'
}

/**
 * 意图键 hook。
 *
 * 持久化时机(3.6):
 * - 只有 unknown 写入 `msz:intent:<userId>`;
 * - 成功/明确失败会删除对应记录;
 * - 挂载、刷新、换号、改指纹时按 route+fingerprint 尝试恢复 unknown 键。
 */
export function useIntentKey(
  input: UseIntentKeyInput,
  options: UseIntentKeyOptions = {},
): UseIntentKeyResult {
  const userId = useSessionStore(selectUserId)
  const route = input.route ?? readPathname()
  const fingerprint = buildFingerprint(input.payload)
  const now = options.now ?? Date.now
  const storage = options.storage ?? safeStorage
  const generateKey = options.generateKey

  const [state, setState] = useState<InternalState>(() => {
    const restored = findUnknownIntent(userId, route, fingerprint, now(), storage)
    if (restored !== undefined && restored.key.startsWith(`${input.intent}:`)) {
      return {
        keyState: restoreIntentKeyState(input.intent, fingerprint, restored.key),
        phase: 'unknown',
        error: null,
      }
    }
    return {
      keyState: createIntentKeyState(input.intent, fingerprint, { generateKey }),
      phase: 'idle',
      error: null,
    }
  })

  // 用 ref 保存最新值:submit 在 await 之后要判断「这次提交是否仍属于当前意图/账号」,
  // 不能依赖闭包里的旧 state(否则双击/换号时会把过期结果写进新意图)。
  const stateRef = useRef(state)
  const userIdRef = useRef(userId)
  const routeRef = useRef(route)
  stateRef.current = state
  userIdRef.current = userId
  routeRef.current = route

  /** 同步写 ref + setState:让紧随其后的 submit 读到最新键,避免 React 批处理造成双轮换 */
  const commit = useCallback((next: InternalState) => {
    stateRef.current = next
    setState(next)
  }, [])

  const previousRef = useRef({ fingerprint, intent: input.intent, userId, route })

  useEffect(() => {
    const previous = previousRef.current
    if (
      previous.fingerprint === fingerprint &&
      previous.intent === input.intent &&
      previous.userId === userId &&
      previous.route === route
    ) {
      return
    }
    previousRef.current = { fingerprint, intent: input.intent, userId, route }

    const accountChanged = previous.userId !== userId
    const routeChanged = previous.route !== route
    // 换号先清旧账号的持久化记录(spec「账号切换或登出时必须清除既有记录」)
    if (accountChanged && previous.userId !== null) {
      clearIntentRecords(previous.userId, storage)
    }

    const restored = findUnknownIntent(userId, route, fingerprint, now(), storage)
    if (restored !== undefined && restored.key.startsWith(`${input.intent}:`)) {
      commit({
        keyState: restoreIntentKeyState(input.intent, fingerprint, restored.key),
        phase: 'unknown',
        error: null,
      })
      return
    }

    const current = stateRef.current.keyState
    const reusable =
      !accountChanged &&
      !routeChanged &&
      current.intent === input.intent &&
      current.fingerprint === fingerprint

    if (reusable) {
      // 指纹没变:保留键;若之前是 failed/success,重置为 idle(这是同一意图的下一次操作)
      if (stateRef.current.phase !== 'unknown') {
        commit({ keyState: current, phase: 'idle', error: null })
      }
      return
    }

    // 指纹变化 / 换号 / 换页面:旧键不得跨意图或跨账号复用
    commit({
      keyState: createIntentKeyState(input.intent, fingerprint, { generateKey }),
      phase: 'idle',
      error: null,
    })
  }, [fingerprint, input.intent, userId, route, now, storage, generateKey, commit])

  const submit = useCallback(
    async (task?: IntentSubmit): Promise<IntentOutcome | null> => {
      if (input.enabled === false) return null
      if (stateRef.current.phase === 'unknown') return null

      const runner = task ?? input.submit
      if (runner === undefined) return null

      const submitted = stateRef.current.keyState
      const submittedUserId = userIdRef.current
      const submittedRoute = routeRef.current

      commit({ ...stateRef.current, phase: 'submitting', error: null })

      let classified: OutcomeInput
      try {
        const result = await runner({ key: submitted.key, fingerprint: submitted.fingerprint })
        classified = toOutcomeInput(result)
      } catch (error) {
        classified = toOutcomeInputFromError(error)
      }
      const outcome = classifyOutcome(classified)

      // 提交期间换了账号:结果属于旧账号,不能写进新账号的存储或 UI
      if (userIdRef.current !== submittedUserId) return outcome

      if (outcome === 'unknown') {
        writeUnknownIntent(
          submittedUserId,
          { route: submittedRoute, fp: submitted.fingerprint, key: submitted.key },
          now(),
          storage,
        )
      } else {
        removeIntentRecord(submittedUserId, submittedRoute, submitted.fingerprint, now(), storage)
      }

      const latest = stateRef.current.keyState
      const stillCurrent =
        latest.key === submitted.key && latest.fingerprint === submitted.fingerprint
      if (!stillCurrent) {
        // 双击的第二次 / 提交期间改了表单或换了号:不覆盖当前意图的 UI 状态
        return outcome
      }

      if (outcome === 'unknown') {
        commit({ keyState: latest, phase: 'unknown', error: classified })
      } else {
        // 成功或明确失败:轮换新键,下一次提交是新的业务意图(D3)
        commit({ keyState: rotate(latest, { generateKey }), phase: outcome, error: classified })
      }

      return outcome
    },
    [commit, generateKey, input.enabled, input.submit, now, storage],
  )

  const acknowledgeMissing = useCallback(() => {
    const current = stateRef.current
    if (current.phase !== 'unknown') return

    removeIntentRecord(userIdRef.current, routeRef.current, current.keyState.fingerprint, now(), storage)
    // 不换键:首笔可能已在服务端成功,用同键重试才能拿到首次结果而不是产生第二笔
    commit({
      keyState: current.keyState,
      phase: 'idle',
      error: null,
    })
  }, [commit, now, storage])

  return {
    key: state.keyState.key,
    fingerprint,
    phase: state.phase,
    error: state.error,
    submit,
    acknowledgeMissing,
  }
}

export default useIntentKey
