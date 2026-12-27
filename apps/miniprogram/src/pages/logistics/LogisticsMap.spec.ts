/**
 * P-09 地图组件单测(任务 3.4;design D3;docs/design/12 §6.2)。
 *
 * 这里不桩地图:直接挂真实 `LogisticsMap.vue`(jsdom 把 `<map>` 当 HTML 原生标签渲染),
 * 断言三件事:
 * 1. 地图实例 id 固定 `trackMap`,且目标坐标变化时**同一个节点**不被替换;
 * 2. 位置更新调用 `uni.createMapContext('trackMap').translateMarker`,参数按 §6.2 固定
 *    (markerId / duration:1800 / autoRotate:true / destination 为新坐标);
 * 3. 没有地图上下文时静默降级,不抛错。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import LogisticsMap from './LogisticsMap.vue'
import { createMarkerTranslator } from './use-map-marker'
import type { GeoPoint } from './logistics-data'
import type { MapContextLike, TranslateMarkerOptions } from './map-marker'
import { resetRuntimeForTest, setRuntimeForTest } from '../../runtime/uni'

const first: GeoPoint = { lng: 114.512, lat: 38.043 }
const next: GeoPoint = { lng: 114.513, lat: 38.043 }

const mapProps = (target: GeoPoint | null) => ({
  markers: [{ id: 1, latitude: target?.lat ?? 38.043, longitude: target?.lng ?? 114.512 }],
  polyline: [
    {
      points: [
        { latitude: 38.036, longitude: 114.503 },
        { latitude: 38.043, longitude: target?.lng ?? 114.512 },
      ],
      color: '#1677ffCC',
      width: 6,
      arrowLine: true,
    },
  ],
  includePoints: [{ latitude: 38.036, longitude: 114.503 }],
  target,
})

/** 假地图上下文:记录 createMapContext 的入参与 translateMarker 的调用 */
const installMapContext = () => {
  const calls: TranslateMarkerOptions[] = []
  const mapIds: string[] = []
  setRuntimeForTest({
    createMapContext: (mapId: string) => {
      mapIds.push(mapId)
      return { translateMarker: (options: TranslateMarkerOptions) => calls.push(options) }
    },
  })
  return { calls, mapIds }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-11-29T12:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
  resetRuntimeForTest()
})

describe('地图组件:实例 id 与标记平移', () => {
  it('渲染原生地图,实例 id 固定 trackMap;首帧只落位,不发平移', async () => {
    const mapContext = installMapContext()
    const wrapper = mount(LogisticsMap, { props: mapProps(first) })

    expect(wrapper.element.tagName).toBe('MAP')
    expect(wrapper.element.getAttribute('id')).toBe('trackMap')
    expect(mapContext.calls).toHaveLength(0)
    expect(mapContext.mapIds).toHaveLength(0)
  })

  it('目标坐标变化:在同一个地图节点上平移既有标记,不重建实例', async () => {
    const mapContext = installMapContext()
    const wrapper = mount(LogisticsMap, { props: mapProps(first) })
    const mapElement = wrapper.element

    await wrapper.setProps(mapProps(next))
    await nextTick()

    expect(wrapper.element.isSameNode(mapElement)).toBe(true)
    expect(wrapper.element.getAttribute('id')).toBe('trackMap')
    expect(mapContext.mapIds).toEqual(['trackMap'])
    expect(mapContext.calls).toHaveLength(1)
    expect(mapContext.calls[0]).toEqual({
      markerId: 1,
      destination: { latitude: 38.043, longitude: 114.513 },
      duration: 1800,
      autoRotate: true,
    })
  })

  it('没有 uni 时静默降级:目标坐标变化也不抛错,地图节点不变', async () => {
    const wrapper = mount(LogisticsMap, { props: mapProps(first) })
    const mapElement = wrapper.element

    await wrapper.setProps(mapProps(next))
    await nextTick()

    expect(wrapper.element.isSameNode(mapElement)).toBe(true)
    expect(wrapper.element.getAttribute('id')).toBe('trackMap')
  })
})

describe('平移器:首个坐标只记基线,之后才平移', () => {
  it('基线不发平移;坐标变化一次平移一次;同坐标重复不发', () => {
    const calls: TranslateMarkerOptions[] = []
    let resolved = 0
    const context: MapContextLike = {
      translateMarker: (options) => calls.push(options),
    }
    const translator = createMarkerTranslator({
      context: () => {
        resolved += 1
        return context
      },
    })

    expect(translator.sync(first)).toBe(false)
    expect(translator.translates).toBe(0)

    expect(translator.sync(next)).toBe(true)
    expect(translator.translates).toBe(1)
    expect(calls[0]?.destination).toEqual({ latitude: 38.043, longitude: 114.513 })

    // 同一坐标再同步一次:不再发平移
    expect(translator.sync(next)).toBe(false)
    expect(translator.translates).toBe(1)
    // 上下文只解析一次
    expect(resolved).toBe(1)
  })

  it('空坐标不建立基线,也不触发平移', () => {
    const context: MapContextLike = { translateMarker: () => undefined }
    const translator = createMarkerTranslator({ context: () => context })

    expect(translator.sync(null)).toBe(false)
    expect(translator.sync(first)).toBe(false)
    expect(translator.translates).toBe(0)
  })
})
