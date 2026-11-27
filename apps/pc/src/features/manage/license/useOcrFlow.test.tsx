/**
 * OCR 流程状态机单测(openspec 变更 add-manage-backoffice-pages · 任务 3.1;
 * spec Scenario「上传失败可重试」,design.md D5 / D7)。
 *
 * 用假时钟固定轮询口径,逐条验证:
 * - 成功 / 失败 / 超时三态各自停止轮询(超时 = 查询满 15 次);
 * - 超时后「重新查询」用同一 taskId 重查,创建失败后「重试」用同一份请求体重建;
 * - 组件卸载清掉未触发的定时器,卸载后不再发起 AI-3 请求;
 * - 轮询期间重复提交被忽略(不会产生第二个 OCR 任务)。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { ApiError } from '@minsheng/api-client'
import type { CertificateOcrRequest, CertificateOcrTask } from './data'
import { OCR_POLL_INTERVAL_MS, OCR_POLL_MAX_ATTEMPTS } from './ocr'
import { useOcrFlow } from './useOcrFlow'

/** 数据层替身:只替换两个端点函数,其余(常量 / 纯函数)走真实实现 */
const { submitOcrSpy, fetchOcrSpy } = vi.hoisted(() => ({
  submitOcrSpy: vi.fn(),
  fetchOcrSpy: vi.fn(),
}))

vi.mock('./data', () => ({
  submitCertificateOcr: submitOcrSpy,
  fetchOcrTask: fetchOcrSpy,
}))

/** 提交给 AI-1 的请求体(重试必须原样复用) */
const REQUEST: CertificateOcrRequest = { imageKey: 'cert/oss/license.png', docType: 'BUSINESS_LICENSE' }
const TASK_ID = 'task_2026110000000000000000001'

function makeTask(
  status: CertificateOcrTask['status'],
  overrides: Partial<CertificateOcrTask> = {},
): CertificateOcrTask {
  return {
    taskId: TASK_ID,
    type: 'OCR',
    status,
    createdAt: '2026-11-23T10:00:00Z',
    ...overrides,
  }
}

const PROCESSING = makeTask('PROCESSING', { progress: 40 })
const SUCCEEDED = makeTask('SUCCEEDED', {
  result: {
    fields: [{ fieldName: '商户名称', value: '张*农资', confidence: 0.96 }],
    matchResult: { validity: 'VALID', categoryMatch: true, summary: '类目一致' },
    needsManualReview: false,
  },
})
const FAILED = makeTask('FAILED', { errorCode: '4003' })

/** 提交后 flush 微任务:AI-1 的 Promise 结算 + 状态更新 */
const flush = async () => {
  await act(async () => {
    await Promise.resolve()
  })
}

/** 推进一次轮询间隔(定时器到点 + AI-3 Promise 结算) */
const pollOnce = async () => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
  })
}

/** 挂载并提交一次 AI-1;返回 renderHook 结果与提交函数 */
async function startFlow() {
  submitOcrSpy.mockResolvedValue({ taskId: TASK_ID, status: 'PROCESSING' })
  const hook = renderHook(() => useOcrFlow())
  act(() => {
    hook.result.current.submit(REQUEST)
  })
  await flush()
  return hook
}

beforeEach(() => {
  submitOcrSpy.mockReset()
  fetchOcrSpy.mockReset()
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useOcrFlow · 三态各自停止(任务 3.1)', () => {
  it('成功即停止:AI-3 返回 SUCCEEDED 后再推进时间不再发起查询', async () => {
    fetchOcrSpy.mockResolvedValue(SUCCEEDED)
    const { result } = await startFlow()

    expect(result.current.phase).toBe('polling')
    expect(submitOcrSpy).toHaveBeenCalledWith(REQUEST)

    await pollOnce()
    expect(fetchOcrSpy).toHaveBeenCalledTimes(1)
    expect(fetchOcrSpy).toHaveBeenCalledWith(TASK_ID)
    expect(result.current.phase).toBe('succeeded')
    expect(result.current.task).toEqual(SUCCEEDED)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * 5)
    })
    expect(fetchOcrSpy).toHaveBeenCalledTimes(1)
    expect(result.current.phase).toBe('succeeded')
  })

  it('失败即停止:FAILED 后不再查询,失败原因取契约 errorCode', async () => {
    fetchOcrSpy.mockResolvedValue(FAILED)
    const { result } = await startFlow()

    await pollOnce()
    expect(fetchOcrSpy).toHaveBeenCalledTimes(1)
    expect(result.current.phase).toBe('failed')
    expect(result.current.reason).toBe('OCR 任务失败(错误码 4003)')
    // 任务终态失败:重试方式是重新创建任务
    expect(result.current.retryMode).toBe('submit')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * 5)
    })
    expect(fetchOcrSpy).toHaveBeenCalledTimes(1)
  })

  it('超时即停止:查询满 15 次仍 PROCESSING 判超时,之后不再查询', async () => {
    fetchOcrSpy.mockResolvedValue(PROCESSING)
    const { result } = await startFlow()

    for (let attempt = 0; attempt < OCR_POLL_MAX_ATTEMPTS; attempt += 1) {
      await pollOnce()
    }

    expect(fetchOcrSpy).toHaveBeenCalledTimes(OCR_POLL_MAX_ATTEMPTS)
    expect(result.current.phase).toBe('timeout')
    expect(result.current.attempts).toBe(OCR_POLL_MAX_ATTEMPTS)
    expect(result.current.retryMode).toBe('poll')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * 5)
    })
    expect(fetchOcrSpy).toHaveBeenCalledTimes(OCR_POLL_MAX_ATTEMPTS)
  })

  it('卸载即停止:清理未触发的定时器,卸载后不再发起 AI-3 请求', async () => {
    fetchOcrSpy.mockResolvedValue(PROCESSING)
    const { unmount } = await startFlow()

    unmount()
    expect(fetchOcrSpy).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * OCR_POLL_MAX_ATTEMPTS)
    })
    expect(fetchOcrSpy).not.toHaveBeenCalled()
  })
})

describe('useOcrFlow · 重试入口(Scenario:上传失败可重试)', () => {
  it('超时后的「重新查询」用同一 taskId 重查,计数归零并可成功结束', async () => {
    fetchOcrSpy.mockResolvedValue(PROCESSING)
    const { result } = await startFlow()
    for (let attempt = 0; attempt < OCR_POLL_MAX_ATTEMPTS; attempt += 1) {
      await pollOnce()
    }
    expect(result.current.phase).toBe('timeout')

    fetchOcrSpy.mockResolvedValue(SUCCEEDED)
    act(() => {
      result.current.retry()
    })
    expect(result.current.phase).toBe('polling')
    expect(result.current.attempts).toBe(0)

    await pollOnce()
    expect(result.current.phase).toBe('succeeded')
    expect(fetchOcrSpy).toHaveBeenCalledTimes(OCR_POLL_MAX_ATTEMPTS + 1)
    // 只重新查询同一任务,不新建任务
    expect(submitOcrSpy).toHaveBeenCalledTimes(1)
  })

  it('创建失败后展示原因与重试方式,重试复用同一份请求体重新创建', async () => {
    submitOcrSpy.mockRejectedValueOnce(new ApiError('证照服务暂不可用', { kind: 'network' }))
    const { result } = renderHook(() => useOcrFlow())

    act(() => {
      result.current.submit(REQUEST)
    })
    await flush()

    expect(result.current.phase).toBe('failed')
    expect(result.current.reason).toBe('证照服务暂不可用')
    expect(result.current.retryMode).toBe('submit')

    submitOcrSpy.mockResolvedValueOnce({ taskId: TASK_ID, status: 'PROCESSING' })
    act(() => {
      result.current.retry()
    })
    await flush()

    expect(result.current.phase).toBe('polling')
    expect(submitOcrSpy).toHaveBeenCalledTimes(2)
    // 同一份请求体(相机 / 类型等已填字段不丢失)
    expect(submitOcrSpy.mock.calls[1]).toEqual(submitOcrSpy.mock.calls[0])
  })

  it('查询本身失败时记失败并给「重新查询」,重试仍是查同一任务', async () => {
    fetchOcrSpy.mockRejectedValueOnce(new ApiError('网络异常', { kind: 'network' }))
    const { result } = await startFlow()

    await pollOnce()
    expect(result.current.phase).toBe('failed')
    expect(result.current.reason).toBe('网络异常')
    expect(result.current.retryMode).toBe('poll')

    fetchOcrSpy.mockResolvedValueOnce(SUCCEEDED)
    act(() => {
      result.current.retry()
    })
    await pollOnce()

    expect(fetchOcrSpy).toHaveBeenCalledTimes(2)
    expect(result.current.phase).toBe('succeeded')
    expect(submitOcrSpy).toHaveBeenCalledTimes(1)
  })
})

describe('useOcrFlow · 防重复创建', () => {
  it('轮询期间再次提交被忽略:AI-1 只调用一次', async () => {
    fetchOcrSpy.mockResolvedValue(PROCESSING)
    const { result } = await startFlow()
    expect(result.current.phase).toBe('polling')

    act(() => {
      result.current.submit({ imageKey: 'cert/oss/another.png', docType: 'PERMIT' })
    })
    await flush()

    expect(submitOcrSpy).toHaveBeenCalledTimes(1)
    expect(submitOcrSpy).toHaveBeenCalledWith(REQUEST)
  })
})