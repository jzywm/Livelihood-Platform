/**
 * P-08 证照上传页状态机单测(任务 2.9;R9/R11:本机未启动后端,用单测 + 假定时器等价覆盖
 * 两条「点验」——三档置信度三种处理态、终态后不再有状态查询请求)。
 *
 * 覆盖:
 * 1. 轮询间隔(2s,来自 PC 同流程 D7 裁决值;小程序契约未给数值,已记 NEEDS);
 * 2. 终态(SUCCEEDED / MANUAL_REVIEW / FAILED)清定时器、不再请求;
 * 3. 连续非终态到上限(15 次)判超时,不无限增长;
 * 4. 口径 P-03:提交成功码 202 与 200 都进入轮询(经统一请求层的真实路径 + 假传输适配器);
 * 5. 页面隐藏 / 回到前台 / 卸载对轮询的启停;
 * 6. AI 只标记不决策:终态后不自动采纳、不自动提交纠错,纠错只在人点击且字段被改动时提交。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError, setTransportAdapter } from '@minsheng/api-client'
import type { RequestOptions } from '../../../request'
import { createOcrController } from './use-ocr'
import type { OcrController } from './use-ocr'
import { OCR_POLL_INTERVAL_MS, OCR_POLL_MAX_ATTEMPTS } from './ocr'
import { OCR_SUBMIT_PATH } from './ocr-data'
import type { OcrPickedImage, OcrRequestFn, OcrTask } from './ocr-data'

const TASK_ID = 'task_2026019f2e7c1a3b4d5e6f7a8b9'
const IMAGE: OcrPickedImage = { fileName: 'license.jpg', imageKey: 'cert/oss/license.jpg' }

const TASK_PATH = `/aicore/tasks/${TASK_ID}`
const CORRECTIONS_PATH = `/aicore/ocr/tasks/${TASK_ID}/corrections`

const processing = (): OcrTask => ({
  taskId: TASK_ID,
  type: 'OCR',
  status: 'PROCESSING',
  progress: 40,
  createdAt: '2026-01-15T10:30:00Z',
})

const succeeded = (confidence: number): OcrTask => ({
  taskId: TASK_ID,
  type: 'OCR',
  status: 'SUCCEEDED',
  progress: 100,
  createdAt: '2026-01-15T10:30:00Z',
  finishedAt: '2026-01-15T10:30:05Z',
  result: {
    fields: [{ fieldName: '名称', value: '民生甄选', confidence }],
    matchResult: { validity: 'VALID', categoryMatch: true, summary: '证照在有效期内' },
  },
})

const failed = (errorCode: OcrTask['errorCode']): OcrTask => ({
  taskId: TASK_ID,
  type: 'OCR',
  status: 'FAILED',
  createdAt: '2026-01-15T10:30:00Z',
  finishedAt: '2026-01-15T10:30:05Z',
  ...(errorCode === undefined ? {} : { errorCode }),
})

interface RecordedCall {
  readonly path: string
  readonly options: RequestOptions | undefined
}

interface Harness {
  readonly calls: RecordedCall[]
  readonly controller: OcrController
}

type Responder = (path: string, options: RequestOptions | undefined) => unknown

const createHarness = (
  responder: Responder,
  pickImage: () => Promise<OcrPickedImage | null> = async () => IMAGE,
): Harness => {
  const calls: RecordedCall[] = []
  const request = (async (path: string, options?: RequestOptions): Promise<unknown> => {
    calls.push({ path, options })
    return responder(path, options)
  }) as unknown as OcrRequestFn
  return { calls, controller: createOcrController({ request, pickImage }) }
}

/** 提交恒受理,轮询按给定序列返回(序列耗尽后重复最后一项) */
const sequence = (...tasks: readonly OcrTask[]): Responder => {
  let index = 0
  return (path) => {
    if (path === OCR_SUBMIT_PATH) return { taskId: TASK_ID, status: 'PROCESSING' }
    const task = tasks[Math.min(index, tasks.length - 1)] ?? processing()
    index += 1
    return task
  }
}

/** 提交恒受理,轮询恒 PROCESSING(用于上限 / 生命周期用例) */
const alwaysProcessing: Responder = (path) =>
  path === OCR_SUBMIT_PATH ? { taskId: TASK_ID, status: 'PROCESSING' } : processing()

const pollCalls = (calls: readonly RecordedCall[]): number =>
  calls.filter((call) => call.path.startsWith('/aicore/tasks/')).length

/**
 * G36-T4:假定时器用例的显式超时上限。
 *
 * 这些用例本身不慢,但「假定时器逐轮推进 + 请求链路微任务」在并行 worker 满负载时
 * 会顶到 vitest 默认的 5000ms(全量首跑曾在「202 进入轮询并走到结果」上 5000ms 超时,
 * 定向与复跑均绿)。加固范围 = 走真实请求层的 P-03 两条 + 需要推进满 15 轮轮询的三条。
 * 只放宽等待上限,**不改断言内容、不改轮询实现**。
 */
const SLOW_CASE_TIMEOUT_MS = 15_000

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('轮询间隔(2s，来自 PC 同流程 D7；小程序契约未给数值，见 NEEDS)', () => {
  it('提交后未到间隔不发查询；到 2s 才查一次并累计次数', async () => {
    const { calls, controller } = createHarness(sequence(processing()))
    await controller.chooseImage()
    await controller.submit()

    expect(controller.phase.value).toBe('polling')
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS - 1)
    expect(pollCalls(calls)).toBe(0)

    await vi.advanceTimersByTimeAsync(1)
    expect(pollCalls(calls)).toBe(1)
    expect(controller.attempts.value).toBe(1)
    expect(calls[1]?.path).toBe(TASK_PATH)
    expect(calls[1]?.options?.method).toBe('GET')

    controller.onUnload()
  })
})

describe('终态停止轮询(spec「终态停止轮询」)', () => {
  it('推进到 SUCCEEDED 后定时器为 0，且之后不再有状态查询请求', async () => {
    const { calls, controller } = createHarness(sequence(processing(), succeeded(0.95)))
    await controller.chooseImage()
    await controller.submit()

    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    expect(controller.phase.value).toBe('polling')
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    expect(controller.phase.value).toBe('ready')
    expect(vi.getTimerCount()).toBe(0)

    const pollsAtTerminal = pollCalls(calls)
    expect(pollsAtTerminal).toBe(2)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(pollCalls(calls)).toBe(pollsAtTerminal)
    expect(controller.phase.value).toBe('ready')
  })

  it('MANUAL_REVIEW 也是终态：停止轮询并按「需纠错」呈现', async () => {
    const manual: OcrTask = {
      ...succeeded(0.95),
      status: 'MANUAL_REVIEW',
    }
    const { calls, controller } = createHarness(sequence(manual))
    await controller.chooseImage()
    await controller.submit()

    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    expect(controller.phase.value).toBe('ready')
    expect(controller.resultView.value?.tier).toBe('correct')
    expect(vi.getTimerCount()).toBe(0)

    const pollsAtTerminal = pollCalls(calls)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(pollCalls(calls)).toBe(pollsAtTerminal)
  })

  it('FAILED 也是终态：停止轮询并给出契约 errorCode 原因', async () => {
    const { calls, controller } = createHarness(sequence(failed('4003')))
    await controller.chooseImage()
    await controller.submit()

    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    expect(controller.phase.value).toBe('failed')
    expect(controller.dataState.value).toBe('error')
    expect(controller.failureMessage.value).toContain('4003')
    expect(vi.getTimerCount()).toBe(0)

    const pollsAtTerminal = pollCalls(calls)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(pollCalls(calls)).toBe(pollsAtTerminal)
  })
})

describe('连续非终态不无限增长(上限 15 次，约 30s 判超时)', () => {
  it(
    '满 15 次仍 PROCESSING → 超时态、定时器清零、不再请求',
    async () => {
      const { calls, controller } = createHarness(alwaysProcessing)
      await controller.chooseImage()
      await controller.submit()

      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * OCR_POLL_MAX_ATTEMPTS)
      expect(controller.attempts.value).toBe(OCR_POLL_MAX_ATTEMPTS)
      expect(pollCalls(calls)).toBe(OCR_POLL_MAX_ATTEMPTS)
      expect(controller.phase.value).toBe('timeout')
      expect(controller.dataState.value).toBe('error')
      expect(controller.failureMessage.value).toContain('15')
      expect(vi.getTimerCount()).toBe(0)

      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * 10)
      expect(pollCalls(calls)).toBe(OCR_POLL_MAX_ATTEMPTS)
    },
    SLOW_CASE_TIMEOUT_MS,
  )
})

describe('口径 P-03:提交成功码 202(权威)与 200(Apifox 产物)都进入轮询', () => {
  const runWithStatus = async (status: number): Promise<OcrController> => {
    const urls: string[] = []
    const task: OcrTask = succeeded(0.95)
    setTransportAdapter(async (config: { url: string }) => {
      urls.push(config.url)
      if (config.url.endsWith(OCR_SUBMIT_PATH)) {
        return { status, data: { code: 0, message: 'ok', data: { taskId: TASK_ID, status: 'PROCESSING' } } }
      }
      return { status: 200, data: { code: 0, message: 'ok', data: task } }
    })

    const controller = createOcrController({ pickImage: async () => IMAGE })
    await controller.chooseImage()
    await controller.submit()
    expect(controller.phase.value).toBe('polling')
    expect(urls.filter((url) => url.endsWith(OCR_SUBMIT_PATH))).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    expect(controller.phase.value).toBe('ready')
    expect(controller.resultView.value?.tier).toBe('direct')
    expect(vi.getTimerCount()).toBe(0)
    return controller
  }

  afterEach(() => {
    setTransportAdapter(null)
  })

  it(
    '202 进入轮询并走到结果',
    async () => {
      await runWithStatus(202)
    },
    SLOW_CASE_TIMEOUT_MS,
  )

  it(
    '200 同样进入轮询并走到结果(容忍 Apifox 产物)',
    async () => {
      await runWithStatus(200)
    },
    SLOW_CASE_TIMEOUT_MS,
  )
})

describe('页面隐藏 / 回到前台 / 卸载清理(小程序页面生命周期)', () => {
  it('onHide 后定时器清零且不再查询；onShow 恢复；onUnload 后彻底停止', async () => {
    const { calls, controller } = createHarness(alwaysProcessing)
    await controller.chooseImage()
    await controller.submit()
    expect(vi.getTimerCount()).toBe(1)

    controller.onHide()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(pollCalls(calls)).toBe(0)

    controller.onShow()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    expect(pollCalls(calls)).toBe(1)

    controller.onUnload()
    expect(vi.getTimerCount()).toBe(0)
    const pollsAtUnload = pollCalls(calls)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(pollCalls(calls)).toBe(pollsAtUnload)

    // 卸载后再回到前台也不能复活轮询
    controller.onShow()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(pollCalls(calls)).toBe(pollsAtUnload)
  })

  it('提交在途时隐藏页面：返回后不排查询，onShow 才恢复', async () => {
    const calls: RecordedCall[] = []
    const deferred: { release?: (value: unknown) => void } = {}
    const controller = createOcrController({
      request: (async (path: string, options?: RequestOptions): Promise<unknown> => {
        calls.push({ path, options })
        return new Promise<unknown>((resolve) => {
          deferred.release = resolve
        })
      }) as unknown as OcrRequestFn,
      pickImage: async () => IMAGE,
    })
    await controller.chooseImage()

    const pending = controller.submit()
    controller.onHide()
    if (deferred.release === undefined) throw new Error('提交未发出请求')
    deferred.release({ taskId: TASK_ID, status: 'PROCESSING' })
    await pending

    expect(controller.phase.value).toBe('polling')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls.filter((call) => call.path.startsWith('/aicore/tasks/'))).toHaveLength(0)

    controller.onShow()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    expect(calls.filter((call) => call.path.startsWith('/aicore/tasks/'))).toHaveLength(1)
    controller.onUnload()
  })
})

describe('AI 只标记不决策(R-05/C8)', () => {
  it('到终态后不自动采纳、不自动提交纠错；人点「采纳」也不发请求', async () => {
    const { calls, controller } = createHarness(sequence(succeeded(0.95)))
    await controller.chooseImage()
    await controller.submit()
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)

    expect(controller.phase.value).toBe('ready')
    expect(controller.handling.value).toBe('pending')
    // 只有提交 + 一次查询，没有任何自动写操作
    expect(calls).toHaveLength(2)
    expect(calls.some((call) => call.path.includes('/corrections'))).toBe(false)

    controller.adopt()
    expect(controller.handling.value).toBe('adopted')
    expect(calls).toHaveLength(2)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(calls).toHaveLength(2)
  })

  it('低置信结果不会自动纠错；无改动不发请求，改动后才由人显式提交', async () => {
    const { calls, controller } = createHarness(sequence(succeeded(0.4)))
    await controller.chooseImage()
    await controller.submit()
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)

    expect(controller.phase.value).toBe('ready')
    expect(controller.tier.value).toBe('correct')
    expect(controller.handling.value).toBe('pending')
    expect(calls).toHaveLength(2)
    expect(calls.some((call) => call.path.includes('/corrections'))).toBe(false)

    await controller.submitCorrections()
    expect(calls).toHaveLength(2)
    expect(controller.correctionMessage.value).toContain('没有改动的字段')

    controller.updateCorrection('名称', '民生甄选（更正）')
    await controller.submitCorrections()
    expect(calls).toHaveLength(3)
    expect(calls[2]?.path).toBe(CORRECTIONS_PATH)
    expect(calls[2]?.options?.body).toEqual({
      fields: [{ fieldName: '名称', humanValue: '民生甄选（更正）' }],
    })
    expect(controller.handling.value).toBe('corrected')
  })
})

describe('重试与提交参数(契约 OcrRequest 只传 imageKey / docType / scene)', () => {
  it('提交失败后重试：用当前选择重新提交并进入轮询', async () => {
    let postCount = 0
    const { controller } = createHarness((path) => {
      if (path === OCR_SUBMIT_PATH) {
        postCount += 1
        if (postCount === 1) throw new ApiError('网络异常，请检查网络后重试', { kind: 'network' })
        return { taskId: TASK_ID, status: 'PROCESSING' }
      }
      return succeeded(0.95)
    })
    await controller.chooseImage()
    await controller.submit()
    expect(controller.phase.value).toBe('failed')

    await controller.retry()
    expect(controller.phase.value).toBe('polling')
    expect(postCount).toBe(2)
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    expect(controller.phase.value).toBe('ready')
  })

  it(
    '超时后重试同一任务：计数归零重新查询，不新建任务',
    async () => {
      const { calls, controller } = createHarness(alwaysProcessing)
      await controller.chooseImage()
      await controller.submit()
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * OCR_POLL_MAX_ATTEMPTS)
      expect(controller.phase.value).toBe('timeout')
      const postsBeforeRetry = calls.filter((call) => call.path === OCR_SUBMIT_PATH).length

      await controller.retry()
      expect(controller.phase.value).toBe('polling')
      expect(controller.attempts.value).toBe(0)
      expect(vi.getTimerCount()).toBe(1)

      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
      expect(controller.attempts.value).toBe(1)
      expect(calls.filter((call) => call.path === OCR_SUBMIT_PATH)).toHaveLength(postsBeforeRetry)
      controller.onUnload()
    },
    SLOW_CASE_TIMEOUT_MS,
  )

  it('证照类型选择进入提交请求体；scene 固定为契约里的商户入驻场景', async () => {
    const { calls, controller } = createHarness(sequence(succeeded(0.95)))
    await controller.chooseImage()
    controller.selectDocType('PERMIT')
    await controller.submit()

    expect(calls[0]?.options?.body).toEqual({
      imageKey: IMAGE.imageKey,
      docType: 'PERMIT',
      scene: 'MERCHANT_ONBOARDING',
    })
    controller.onUnload()
  })

  it('用户取消选择 / 选择器抛错时保持未选择，不会误提交', async () => {
    const cancelled = createHarness(alwaysProcessing, async () => null)
    await cancelled.controller.chooseImage()
    expect(cancelled.controller.imageName.value).toBe('')
    expect(cancelled.controller.canSubmit.value).toBe(false)
    await cancelled.controller.submit()
    expect(cancelled.calls).toHaveLength(0)

    const broken = createHarness(alwaysProcessing, async () => {
      throw new Error('当前运行时不支持 chooseImage')
    })
    await expect(broken.controller.chooseImage()).resolves.toBeUndefined()
    expect(broken.controller.canSubmit.value).toBe(false)
    expect(broken.calls).toHaveLength(0)
  })
})

describe('人工动作的档位守卫(不跨档生效)', () => {
  it('需确认档点「采纳」不生效；可直接采纳档点「确认」不生效', async () => {
    const confirmTier = createHarness(sequence(succeeded(0.75)))
    await confirmTier.controller.chooseImage()
    await confirmTier.controller.submit()
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    confirmTier.controller.adopt()
    expect(confirmTier.controller.handling.value).toBe('pending')
    confirmTier.controller.confirm()
    expect(confirmTier.controller.handling.value).toBe('confirmed')

    const directTier = createHarness(sequence(succeeded(0.95)))
    await directTier.controller.chooseImage()
    await directTier.controller.submit()
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
    directTier.controller.confirm()
    expect(directTier.controller.handling.value).toBe('pending')
    directTier.controller.adopt()
    expect(directTier.controller.handling.value).toBe('adopted')
  })
})

describe('页面提示与按钮可用性(装配层直接读取的 computed)', () => {
  it('提交中 / 轮询中给出对应提示，两个阶段都不允许再次提交', async () => {
    const deferred: { release?: (value: unknown) => void } = {}
    const controller = createOcrController({
      request: (async () =>
        new Promise<unknown>((resolve) => {
          deferred.release = resolve
        })) as unknown as OcrRequestFn,
      pickImage: async () => IMAGE,
    })
    await controller.chooseImage()

    const pending = controller.submit()
    expect(controller.uploadHint.value).toBe('正在提交 OCR 任务…')
    expect(controller.canSubmit.value).toBe(false)

    if (deferred.release === undefined) throw new Error('提交未发出请求')
    deferred.release({ taskId: TASK_ID, status: 'PROCESSING' })
    await pending
    expect(controller.uploadHint.value).toContain('正在识别证照')
    expect(controller.canSubmit.value).toBe(false)
    controller.onUnload()
  })

  it(
    '就绪 / 超时 / 失败阶段给出可行动提示',
    async () => {
      const ready = createHarness(sequence(succeeded(0.95)))
      await ready.controller.chooseImage()
      await ready.controller.submit()
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
      expect(ready.controller.uploadHint.value).toContain('识别完成')
      expect(ready.controller.canSubmit.value).toBe(true)

      const timeout = createHarness(alwaysProcessing)
      await timeout.controller.chooseImage()
      await timeout.controller.submit()
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * OCR_POLL_MAX_ATTEMPTS)
      expect(timeout.controller.uploadHint.value).toContain('上限')

      const failedCase = createHarness(sequence(failed('5002')))
      await failedCase.controller.chooseImage()
      await failedCase.controller.submit()
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
      expect(failedCase.controller.uploadHint.value).toContain('已停止')
    },
    SLOW_CASE_TIMEOUT_MS,
  )
})

describe('纠错提交失败', () => {
  it('保留草稿并展示服务端文案，处理态不前进', async () => {
    const { controller } = createHarness((path) => {
      if (path === OCR_SUBMIT_PATH) return { taskId: TASK_ID, status: 'PROCESSING' }
      if (path.endsWith('/corrections')) {
        throw new ApiError('无权提交该任务的纠错', { kind: 'forbidden', code: 2002 })
      }
      return succeeded(0.4)
    })
    await controller.chooseImage()
    await controller.submit()
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)

    controller.updateCorrection('名称', '民生甄选（更正）')
    await controller.submitCorrections()

    expect(controller.correctionMessage.value).toBe('无权提交该任务的纠错')
    expect(controller.handling.value).toBe('pending')
    expect(controller.correctionSubmitting.value).toBe(false)
    expect(controller.correctionDraft['名称']).toBe('民生甄选（更正）')
  })
})

describe('错误文案与四态映射(R8:错误文案走 describeRequestError)', () => {
  it('提交 2002 → 无权限态，文案取服务端信封 message', async () => {
    const { controller } = createHarness(() => {
      throw new ApiError('无权访问该证照任务', { kind: 'forbidden', code: 2002, status: 403 })
    })
    await controller.chooseImage()
    await controller.submit()

    expect(controller.phase.value).toBe('failed')
    expect(controller.dataState.value).toBe('forbidden')
    expect(controller.permissionReason.value).toBe('无权访问该证照任务')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('查询网络失败 → 网络错误态，并停止轮询', async () => {
    let submitAccepted = false
    const { controller } = createHarness((path) => {
      if (path === OCR_SUBMIT_PATH) {
        submitAccepted = true
        return { taskId: TASK_ID, status: 'PROCESSING' }
      }
      if (!submitAccepted) throw new ApiError('不应发生', { kind: 'business' })
      throw new ApiError('网络异常，请检查网络后重试', { kind: 'network' })
    })
    await controller.chooseImage()
    await controller.submit()
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)

    expect(controller.phase.value).toBe('failed')
    expect(controller.dataState.value).toBe('error')
    expect(controller.errorKind.value).toBe('network')
    expect(controller.failureMessage.value).toBe('网络异常，请检查网络后重试')
    expect(vi.getTimerCount()).toBe(0)

    await vi.advanceTimersByTimeAsync(60_000)
    expect(controller.phase.value).toBe('failed')
  })
})
