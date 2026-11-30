/**
 * P-09 实时物流状态机单测(任务 3.5;R9/R11:本机未启动后端,两条「点验」用假定时器等价覆盖)。
 *
 * 覆盖验收要求的五类行为:
 * 1. 切后台停止轮询(推进 30s 请求数不变),回前台恢复(立即刷新 + 继续轮询);
 * 2. 断流不清空最后位置,「更新于 x 秒前」按 0 → 1 → 10 递增,恢复后归零;
 * 3. 送达终态(3007)停止请求、保留最后位置、文案逐字一致;
 * 4. 位置以平移方式更新:标记坐标变化,容器标识 / 原点 / 历史轨迹点保留;
 * 5. 首个请求失败落错误态可重试、无权限态、卸载丢弃在途结果、缺参不发请求、演示开关。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import { createLogisticsController } from './use-logistics'
import type { LogisticsRequest, RiderRealtimeLocation } from './logistics-data'

const BASE = Date.parse('2026-11-29T12:00:00Z')

const location = (overrides: Partial<RiderRealtimeLocation> = {}): RiderRealtimeLocation => ({
  orderId: 'D-2026090801',
  riderName: '王*傅',
  vehicleType: 'E_BIKE',
  lng: 114.511,
  lat: 38.042,
  updatedAt: new Date(Date.now()).toISOString(),
  ...overrides,
})

interface RecordedCall {
  readonly path: string
}

interface FakeRequest {
  readonly calls: RecordedCall[]
  readonly request: LogisticsRequest
}

/** 注入式请求替身:记录 path,按 handler 决定回什么 / 抛什么 */
const createFakeRequest = (handler: (path: string) => unknown): FakeRequest => {
  const calls: RecordedCall[] = []
  const request = (async (path: string) => {
    calls.push({ path })
    return handler(path)
  }) as unknown as LogisticsRequest
  return { calls, request }
}

/** 假定时器下的微任务冲刷(请求替身是 async,结果在微任务队列里) */
const flushMicrotasks = async (): Promise<void> => {
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
}

/** 手动 resolve 的 promise:用来断言卸载后在途结果被丢弃 */
const deferred = <T>(): { readonly promise: Promise<T>; readonly resolve: (value: T) => void } => {
  let resolvePromise: ((value: T) => void) | null = null
  const promise = new Promise<T>((resolve) => {
    resolvePromise = resolve
  })
  return {
    promise,
    resolve: (value: T) => resolvePromise?.(value),
  }
}

const createController = (
  fake: FakeRequest,
  options: { readonly orderId?: string; readonly isDemo?: boolean } = {},
) =>
  createLogisticsController({
    orderId: options.orderId ?? 'D-2026090801',
    request: fake.request,
    isDemo: () => options.isDemo ?? false,
  })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(BASE))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('随页面生命周期启停轮询', () => {
  it('切后台后推进 30s 不发请求,回前台立即恢复并继续轮询', async () => {
    const fake = createFakeRequest(() => location())
    const controller = createController(fake)

    controller.onShow()
    await flushMicrotasks()
    expect(fake.calls).toHaveLength(1)
    expect(controller.phase.value).toBe('ready')
    expect(fake.calls[0]?.path).toBe('/delivery/orders/D-2026090801/rider-location')

    // 切后台:隐藏即停,不再排下一次
    controller.onHide()
    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(fake.calls).toHaveLength(1)

    // 回前台:立即刷新一次,再按 2s 间隔继续
    controller.onShow()
    await flushMicrotasks()
    expect(fake.calls).toHaveLength(2)

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(fake.calls).toHaveLength(3)
  })

  it('卸载后不再请求,在途结果也不写回', async () => {
    const pending = deferred<RiderRealtimeLocation>()
    const fake = createFakeRequest(() => pending.promise)
    const controller = createController(fake)

    controller.onShow()
    await flushMicrotasks()
    expect(fake.calls).toHaveLength(1)

    controller.onUnload()
    pending.resolve(location())
    await flushMicrotasks()
    expect(controller.position.value).toBeNull()

    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(fake.calls).toHaveLength(1)
  })

  it('缺 orderId 时不发请求,只标记缺参', async () => {
    const fake = createFakeRequest(() => location())
    const controller = createLogisticsController({
      request: fake.request,
      isDemo: () => false,
    })

    controller.onShow()
    await flushMicrotasks()

    expect(controller.missingOrder.value).toBe(true)
    expect(fake.calls).toHaveLength(0)
  })

  it('onLoad 换单时重置上一单的位置与轨迹,并按可见状态重新加载', async () => {
    const fake = createFakeRequest(() => location({ lng: 114.6 }))
    const controller = createLogisticsController({
      request: fake.request,
      isDemo: () => false,
    })

    // onShow 先到、onLoad 后到:拿到 orderId 后立即补一次加载
    controller.onShow()
    await flushMicrotasks()
    controller.load('D-1')
    await flushMicrotasks()
    expect(controller.orderId.value).toBe('D-1')
    expect(controller.trail).toHaveLength(1)

    // 换单:旧位置 / 轨迹不跨单复用
    controller.load('D-2')
    await flushMicrotasks()
    expect(controller.orderId.value).toBe('D-2')
    expect(controller.trail).toHaveLength(1)
    expect(controller.position.value).not.toBeNull()
  })
})

describe('断流保留最后位置与更新时间递增', () => {
  it('连续失败后最后位置仍在,「更新于 x 秒前」按 0 → 1 → 10 递增,恢复后归零', async () => {
    let failing = false
    const fake = createFakeRequest(() => {
      if (failing) throw new ApiError('网络连接失败', { kind: 'network' })
      return location({ lng: 114.511, lat: 38.042 })
    })
    const controller = createController(fake)

    controller.onShow()
    await flushMicrotasks()
    expect(controller.updatedAgoText.value).toBe('更新于 0 秒前')
    expect(controller.stale.value).toBe(false)

    failing = true
    await vi.advanceTimersByTimeAsync(1_000)
    await flushMicrotasks()
    expect(controller.updatedAgoText.value).toBe('更新于 1 秒前')
    expect(controller.position.value).not.toBeNull()

    // 2s 时第一次轮询失败:进入断流,但最后位置与计时都还在
    await vi.advanceTimersByTimeAsync(1_000)
    await flushMicrotasks()
    expect(controller.stale.value).toBe(true)
    expect(controller.staleText.value).toContain('已保留最后位置')
    expect(controller.delivered.value).toBe(false)

    await vi.advanceTimersByTimeAsync(8_000)
    await flushMicrotasks()
    expect(controller.updatedAgoText.value).toBe('更新于 10 秒前')
    expect(controller.position.value).not.toBeNull()
    expect(controller.position.value?.lng).toBe(114.511)
    expect(controller.trail).toHaveLength(1)

    // 恢复:位置与时间都更新
    failing = false
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(controller.stale.value).toBe(false)
    expect(controller.updatedAgoText.value).toBe('更新于 0 秒前')
  })
})

describe('送达即切断', () => {
  it('3007 后停止请求、保留最后位置、文案含「配送完成，位置已停止共享」', async () => {
    let cutOff = false
    const fake = createFakeRequest(() => {
      if (cutOff) {
        throw new ApiError('状态不允许该操作', {
          kind: 'business',
          code: 3007,
          status: 422,
        })
      }
      return location()
    })
    const controller = createController(fake)

    controller.onShow()
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    expect(controller.trail).toHaveLength(2)
    const lastPosition = controller.position.value

    cutOff = true
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()

    expect(controller.phase.value).toBe('delivered')
    expect(controller.delivered.value).toBe(true)
    expect(controller.deliveredText).toContain('配送完成，位置已停止共享')
    expect(controller.position.value).toEqual(lastPosition)

    const callsAtCutOff = fake.calls.length
    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(fake.calls).toHaveLength(callsAtCutOff)
  })

  it('首帧就收到 3007 时也进入送达终态(无位置但提示正确)', async () => {
    const fake = createFakeRequest(() => {
      throw new ApiError('状态不允许该操作', { kind: 'business', code: 3007, status: 422 })
    })
    const controller = createController(fake)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.phase.value).toBe('delivered')
    expect(controller.position.value).toBeNull()
    expect(controller.dataState.value).toBe('ready')
  })
})

describe('位置以平移方式更新', () => {
  it('新位置只改标记坐标;容器、原点与历史轨迹点不被重置', async () => {
    let step = 0
    const fake = createFakeRequest(() =>
      location({
        lng: 114.511 + step * 0.001,
        lat: 38.042 + step * 0.0005,
      }),
    )
    const controller = createController(fake)

    controller.onShow()
    await flushMicrotasks()
    expect(controller.marker.value).toEqual({ xPercent: 50, yPercent: 50 })
    expect(controller.trail).toHaveLength(1)
    const layerId = controller.mapLayerId
    const originLng = controller.origin.value?.lng

    step = 1
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()

    // 标记按新坐标平移(0.001 经度 ≈ 3% 宽)
    expect(controller.marker.value).toEqual({ xPercent: 53, yPercent: 48.5 })
    // 容器与原点没换,历史点保留,最后位置是新的
    expect(controller.mapLayerId).toBe(layerId)
    expect(controller.origin.value?.lng).toBe(originLng)
    expect(controller.trail).toHaveLength(2)
    expect(controller.trail[0]?.lng).toBe(114.511)
    expect(controller.position.value?.lng).toBeCloseTo(114.512, 5)
  })
})

describe('首屏失败与权限', () => {
  it('首帧网络失败落错误态且不再自动轮询,重试后恢复', async () => {
    let failing = true
    const fake = createFakeRequest(() => {
      if (failing) throw new ApiError('网络连接失败', { kind: 'network' })
      return location()
    })
    const controller = createController(fake)

    controller.onShow()
    await flushMicrotasks()
    expect(controller.phase.value).toBe('error')
    expect(controller.dataState.value).toBe('error')
    expect(controller.errorKind.value).toBe('network')
    expect(controller.failureMessage.value).toBe('网络连接失败')

    await vi.advanceTimersByTimeAsync(30_000)
    await flushMicrotasks()
    expect(fake.calls).toHaveLength(1)

    failing = false
    controller.retry()
    await flushMicrotasks()
    expect(controller.phase.value).toBe('ready')
    expect(controller.position.value).not.toBeNull()
    expect(controller.requests.value).toBe(2)
  })

  it('2002 无权限落无权限态,原因来自 describeRequestError', async () => {
    const fake = createFakeRequest(() => {
      throw new ApiError('无权访问该订单', { kind: 'forbidden', code: 2002, status: 403 })
    })
    const controller = createController(fake)

    controller.onShow()
    await flushMicrotasks()

    expect(controller.phase.value).toBe('forbidden')
    expect(controller.dataState.value).toBe('forbidden')
    expect(controller.permissionReason.value).toBe('无权访问该订单')
  })
})

describe('演示数据通道标注', () => {
  it('演示通道开启时控制器暴露 isDemo,关闭时为 false', () => {
    const fake = createFakeRequest(() => location())

    expect(createController(fake, { isDemo: true }).isDemo).toBe(true)
    expect(createController(fake, { isDemo: false }).isDemo).toBe(false)
  })
})
