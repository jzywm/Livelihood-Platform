/**
 * 证照 OCR 的「创建任务 → 轮询结果」状态机(openspec 变更 add-manage-backoffice-pages ·
 * 任务 3.1;design.md D5 / D7;spec Requirement「证照上传与 OCR 结果」)。
 *
 * 流程(AI-1 → AI-3):
 * 1. `submit(body)` 调 `aicore.createOcr`(数据层 `submitCertificateOcr`),拿到 `taskId` 进入 polling;
 * 2. 每 `OCR_POLL_INTERVAL_MS`(2s)调一次 `aicore.getTasks`(数据层 `fetchOcrTask`),累计次数;
 * 3. 三态各自停止,绝不无限轮询:
 *    - 成功(`SUCCEEDED` / `MANUAL_REVIEW`)→ `succeeded`,不再排下一次;
 *    - 失败(`FAILED` 或查询本身报错)→ `failed`,不再排下一次;
 *    - 超时(查询满 `OCR_POLL_MAX_ATTEMPTS` 次仍 `PROCESSING`)→ `timeout`,不再排下一次;
 * 4. `timeout` 的 `retry()` 用**同一个 taskId** 重新查询(重新开始计数);
 *    `failed` 的 `retry()`:查询失败 → 同一任务重新查询;创建失败 / 任务失败 → 用同一份请求体重新创建。
 *
 * 定时器口径(父 agent 裁决):轮询用 `setTimeout` 逐次排期,每次只挂一个定时器;
 * 组件卸载时清掉未触发的定时器,并用 `runId` 让在途 Promise 的结果失效 ——
 * 卸载后 MUST NOT 再发起 AI-3 请求,也不再把结果写回已卸载的组件。
 *
 * 为什么不用 `useOcrTask` 的 `refetchInterval`:查询层的 Interval 无法表达「上限 15 次」与
 * 「卸载即停」的精确计数,而本页的验收点正是三态停止与超时入口;数据访问仍只经数据层的
 * 两个端点函数(D2),不绕过端点层自拼请求。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchOcrTask, submitCertificateOcr } from './data'
import type { CertificateOcrRequest, CertificateOcrTask } from './data'
import { OCR_POLL_INTERVAL_MS, OCR_POLL_MAX_ATTEMPTS, ocrTaskFailureReason } from './ocr'

/** 流程阶段:idle → submitting → polling →(succeeded | failed | timeout) */
export type OcrFlowPhase = 'idle' | 'submitting' | 'polling' | 'succeeded' | 'failed' | 'timeout'

/**
 * 重试方式:
 * - `poll`:同一任务重新查询(超时 / 查询本身失败);
 * - `submit`:用同一份请求体重新创建任务(创建失败 / 任务终态为 FAILED)。
 */
export type OcrRetryMode = 'submit' | 'poll'

export interface OcrFlowState {
  readonly phase: OcrFlowPhase
  /** AI-1 返回的任务号;创建失败时为 null */
  readonly taskId: string | null
  /** 最近一次 AI-3 结果(仅 polling / succeeded / failed 期间保留) */
  readonly task: CertificateOcrTask | null
  /** 已执行的 AI-3 查询次数(用于展示进度与判超时) */
  readonly attempts: number
  /** 失败原因(创建失败或任务失败);其余阶段为 null */
  readonly reason: string | null
  /** 失败 / 超时后的重试方式;其余阶段为 null */
  readonly retryMode: OcrRetryMode | null
}

export interface OcrFlow extends OcrFlowState {
  /** 创建 OCR 任务并开始轮询;submitting / polling 期间忽略重复调用(防重复创建) */
  readonly submit: (body: CertificateOcrRequest) => void
  /** 超时「重新查询」/ 失败「重试」的统一入口 */
  readonly retry: () => void
}

/** 失败原因的兜底取值:优先服务端/错误对象给出的 message,不自拟业务解释 */
const reasonFromError = (error: unknown): string => {
  if (error instanceof Error && error.message !== '') return error.message
  return '请求失败(未返回原因)'
}

const INITIAL_STATE: OcrFlowState = {
  phase: 'idle',
  taskId: null,
  task: null,
  attempts: 0,
  reason: null,
  retryMode: null,
}

export function useOcrFlow(): OcrFlow {
  const [state, setState] = useState<OcrFlowState>(INITIAL_STATE)

  /** 最近一次提交的请求体:重试时原样复用(已填字段不丢失) */
  const requestRef = useRef<CertificateOcrRequest | null>(null)
  /** 流程代次:新提交或卸载后,在途结果一律丢弃 */
  const runIdRef = useRef(0)
  /** 当前阶段的同步镜像:submit 在 setState 之后立即读 phase 不会拿到旧值 */
  const phaseRef = useRef<OcrFlowPhase>(INITIAL_STATE.phase)
  phaseRef.current = state.phase

  const submit = useCallback((body: CertificateOcrRequest) => {
    const currentPhase = phaseRef.current
    // 防重复创建:提交中 / 轮询中再点一次不会产生第二个 OCR 任务
    if (currentPhase === 'submitting' || currentPhase === 'polling') return

    requestRef.current = body
    runIdRef.current += 1
    const run = runIdRef.current

    setState({
      phase: 'submitting',
      taskId: null,
      task: null,
      attempts: 0,
      reason: null,
      retryMode: null,
    })

    void (async () => {
      try {
        const accepted = await submitCertificateOcr(body)
        if (run !== runIdRef.current) return
        setState((previous) => ({
          ...previous,
          phase: 'polling',
          taskId: accepted.taskId,
        }))
      } catch (error) {
        if (run !== runIdRef.current) return
        setState({
          phase: 'failed',
          taskId: null,
          task: null,
          attempts: 0,
          reason: reasonFromError(error),
          retryMode: 'submit',
        })
      }
    })()
  }, [])

  const retry = useCallback(() => {
    const { retryMode, taskId } = state
    // 超时 / 查询失败:同一任务重新查询,计数归零,不新建任务
    if (retryMode === 'poll' && taskId !== null) {
      setState((previous) => ({
        ...previous,
        phase: 'polling',
        task: null,
        attempts: 0,
        reason: null,
        retryMode: null,
      }))
      return
    }
    // 创建失败 / 任务失败:用同一份请求体重新创建(请求体仍保留在 ref 里)
    const request = requestRef.current
    if (request !== null) submit(request)
  }, [state, submit])

  // 轮询:每次只挂一个定时器;phase / attempts 变化时旧定时器由 cleanup 清掉
  useEffect(() => {
    if (state.phase !== 'polling' || state.taskId === null) return undefined

    const taskId = state.taskId
    const run = runIdRef.current
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const task = await fetchOcrTask(taskId)
          if (run !== runIdRef.current) return

          const nextAttempts = state.attempts + 1
          setState((previous) => {
            if (task.status === 'PROCESSING') {
              // 满上限仍无终态:判超时并停止轮询(不再排下一次)
              return nextAttempts >= OCR_POLL_MAX_ATTEMPTS
                ? { ...previous, task, attempts: nextAttempts, phase: 'timeout', retryMode: 'poll' }
                : { ...previous, task, attempts: nextAttempts, phase: 'polling' }
            }
            if (task.status === 'FAILED') {
              return {
                ...previous,
                task,
                attempts: nextAttempts,
                phase: 'failed',
                reason: ocrTaskFailureReason(task),
                retryMode: 'submit',
              }
            }
            // SUCCEEDED / MANUAL_REVIEW:终态,结果交渲染层判低置信
            return { ...previous, task, attempts: nextAttempts, phase: 'succeeded' }
          })
        } catch (error) {
          if (run !== runIdRef.current) return
          setState((previous) => ({
            ...previous,
            attempts: previous.attempts + 1,
            phase: 'failed',
            reason: reasonFromError(error),
            retryMode: 'poll',
          }))
        }
      })()
    }, OCR_POLL_INTERVAL_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [state.phase, state.taskId, state.attempts])

  // 卸载:让在途 Promise 的结果失效(定时器由上面的 cleanup 清掉)
  useEffect(
    () => () => {
      runIdRef.current += 1
    },
    [],
  )

  return { ...state, submit, retry }
}

export default useOcrFlow