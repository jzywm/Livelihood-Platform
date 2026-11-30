/**
 * P-09 实时物流渲染层单测(任务 3.5;R9:本机未启动后端,界面点验用单测等价覆盖)。
 *
 * 覆盖验收里必须在界面上看得见的部分:
 * - 演示通道开启时渲染「演示数据」标注(R13,不可移除);
 * - 送达后显示「配送完成,位置已停止共享」且最后位置仍在地图上;
 * - 断流时显示「更新于 x 秒前」与保留最后位置的提示;
 * - 位置以平移方式更新:标记 style 的 left/top 跟随坐标,地图容器标识不变;
 * - 缺 orderId 时呈现缺参面板(不是白屏、不发请求),返回动作可点。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import { ApiError } from '@minsheng/api-client'
import LogisticsView from './LogisticsView.vue'
import { createLogisticsController } from './use-logistics'
import type { LogisticsController } from './use-logistics'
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

const createFakeRequest = (
  handler: (path: string) => unknown,
): { readonly request: LogisticsRequest; readonly calls: string[] } => {
  const calls: string[] = []
  const request = (async (path: string) => {
    calls.push(path)
    return handler(path)
  }) as unknown as LogisticsRequest
  return { request, calls }
}

const flushMicrotasks = async (): Promise<void> => {
  for (let index = 0; index < 10; index += 1) await Promise.resolve()
}

const mountController = async (
  controller: LogisticsController,
): Promise<ReturnType<typeof mount>> => {
  controller.onShow()
  await flushMicrotasks()
  return mount(LogisticsView, { props: { controller } })
}

const controllerFor = (
  handler: (path: string) => unknown,
  options: { readonly isDemo?: boolean; readonly orderId?: string } = {},
): LogisticsController =>
  createLogisticsController({
    orderId: options.orderId ?? 'D-2026090801',
    request: createFakeRequest(handler).request,
    isDemo: () => options.isDemo ?? false,
  })

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(BASE))
})

afterEach(() => {
  vi.useRealTimers()
})

describe('渲染层:位置与演示标注', () => {
  it('演示通道开启时「演示数据」标注存在;关闭时不渲染', async () => {
    const onWrapper = await mountController(controllerFor(() => location(), { isDemo: true }))
    expect(onWrapper.find('.demo-badge').exists()).toBe(true)
    expect(onWrapper.text()).toContain('演示数据')

    const offWrapper = await mountController(controllerFor(() => location(), { isDemo: false }))
    expect(offWrapper.find('.demo-badge').exists()).toBe(false)
  })

  it('加载 / 错误态也保留「演示数据」标注,不被页面状态隐藏', async () => {
    const wrapper = await mountController(
      controllerFor(
        () => {
          throw new ApiError('网络连接失败', { kind: 'network' })
        },
        { isDemo: true },
      ),
    )

    expect(wrapper.find('.data-state').attributes('data-state')).toBe('error')
    expect(wrapper.find('.demo-badge').exists()).toBe(true)
  })

  it('最后位置以标记呈现,style 的 left/top 是平移坐标;容器标识稳定', async () => {
    const wrapper = await mountController(controllerFor(() => location()))

    const marker = wrapper.find('[data-field="marker"]')
    expect(marker.exists()).toBe(true)
    expect(marker.attributes('style')).toContain('left: 50%')
    expect(marker.attributes('style')).toContain('top: 50%')

    const layer = wrapper.find('[data-map-layer="true"]')
    expect(layer.exists()).toBe(true)
    expect(layer.attributes('data-map-id')).toBe('logistics-map-layer')

    expect(wrapper.find('[data-field="coordinate"]').text()).toContain('114.51100')
    expect(wrapper.find('[data-field="updated-ago"]').text()).toBe('更新于 0 秒前')
  })

  it('断流时显示「更新于 x 秒前」与保留最后位置的提示,标记不清空', async () => {
    let failing = false
    const wrapper = await mountController(
      controllerFor(() => {
        if (failing) throw new ApiError('网络连接失败', { kind: 'network' })
        return location()
      }),
    )

    failing = true
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()

    expect(wrapper.find('[data-field="marker"]').exists()).toBe(true)
    expect(wrapper.find('[data-field="stale"]').text()).toContain('已保留最后位置')
    expect(wrapper.find('[data-field="updated-ago"]').text()).toBe('更新于 2 秒前')
  })
})

describe('渲染层:送达终态', () => {
  it('送达后显示终态文案,最后位置仍在地图上', async () => {
    let cutOff = false
    const wrapper = await mountController(
      controllerFor(() => {
        if (cutOff) {
          throw new ApiError('状态不允许该操作', { kind: 'business', code: 3007, status: 422 })
        }
        return location()
      }),
    )

    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    cutOff = true
    await vi.advanceTimersByTimeAsync(2_000)
    await flushMicrotasks()
    await nextTick()

    const delivered = wrapper.find('[data-state="delivered"]')
    expect(delivered.exists()).toBe(true)
    expect(delivered.text()).toContain('配送完成，位置已停止共享')
    expect(wrapper.find('[data-field="marker"]').exists()).toBe(true)
    expect(wrapper.find('[data-field="trail-count"]').text()).toContain('2 个位置更新')
  })

  it('首帧即送达时显示终态文案,地图空态改为「位置共享已结束」', async () => {
    const wrapper = await mountController(
      controllerFor(() => {
        throw new ApiError('状态不允许该操作', { kind: 'business', code: 3007, status: 422 })
      }),
    )

    expect(wrapper.find('[data-state="delivered"]').exists()).toBe(true)
    expect(wrapper.find('[data-field="map-empty"]').text()).toContain('位置共享已结束')
  })
})

describe('渲染层:缺参兜底', () => {
  it('缺 orderId 时呈现缺参面板,返回动作可点', async () => {
    const fake = createFakeRequest(() => location())
    const controller = createLogisticsController({
      request: fake.request,
      isDemo: () => false,
    })
    const wrapper = await mountController(controller)

    expect(wrapper.find('[data-state="missing-param"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('缺少订单参数')
    expect(fake.calls).toHaveLength(0)

    await wrapper.find('.logistics__missing-action').trigger('click')
    expect(wrapper.emitted('back')).toHaveLength(1)
  })
})
