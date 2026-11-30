/**
 * P-09 数据面单测(任务 3.5;R9:本机未启动后端,纯函数用单测等价覆盖)。
 *
 * 覆盖:契约字段落成展示视图(不含契约外字段)、车型 / 时间格式化、
 * 「更新于 x 秒前」的秒数换算、平移坐标(含边界夹紧)、3007 切断判据、query 归一、路径拼接。
 */

import { describe, expect, it } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import {
  LOCATION_CUT_OFF_CODE,
  formatUpdatedAgo,
  formatUpdatedAt,
  isLocationCutOff,
  readOrderId,
  riderLocationPath,
  secondsSince,
  toMarkerPoint,
  toPositionView,
  vehicleTypeLabel,
} from './logistics-data'
import type { RiderRealtimeLocation } from './logistics-data'

const location = (overrides: Partial<RiderRealtimeLocation> = {}): RiderRealtimeLocation => ({
  orderId: 'D-2026090801',
  riderName: '王*傅',
  vehicleType: 'E_BIKE',
  lng: 114.511,
  lat: 38.042,
  updatedAt: '2026-11-29T12:30:00Z',
  ...overrides,
})

describe('契约字段 → 展示视图', () => {
  it('RiderRealtimeLocation 的字段映射到视图,经纬度与更新时间只做格式化', () => {
    const view = toPositionView(location())

    expect(view.orderId).toBe('D-2026090801')
    expect(view.riderName).toBe('王*傅')
    expect(view.vehicleLabel).toBe('电动车')
    expect(view.lng).toBe(114.511)
    expect(view.lat).toBe(38.042)
    expect(view.updatedAt).toBe('2026-11-29T12:30:00Z')
    expect(view.coordinateText).toContain('114.51100')
    expect(view.coordinateText).toContain('38.04200')
    expect(view.updatedAtText).toMatch(/^\d{2}:\d{2}:\d{2}$/)
  })

  it('可选字段缺省时不猜值:riderName 为空串、vehicleLabel 为空串', () => {
    const view = toPositionView(
      location({ riderName: undefined, vehicleType: undefined }),
    )

    expect(view.riderName).toBe('')
    expect(view.vehicleLabel).toBe('')
  })

  it('车型枚举只有契约里的两种(E_BIKE / CAR)', () => {
    expect(vehicleTypeLabel('E_BIKE')).toBe('电动车')
    expect(vehicleTypeLabel('CAR')).toBe('汽车')
    expect(vehicleTypeLabel(undefined)).toBe('')
  })

  it('非法更新时间原样返回,不伪造「现在」', () => {
    expect(formatUpdatedAt('not-a-time')).toBe('not-a-time')
  })
})

describe('「更新于 x 秒前」', () => {
  it('按整秒递增;未来时间与非法时间按 0 处理', () => {
    const at = '2026-11-29T12:30:00Z'
    const base = Date.parse(at)

    expect(secondsSince(at, base)).toBe(0)
    expect(secondsSince(at, base + 1000)).toBe(1)
    expect(secondsSince(at, base + 10_000)).toBe(10)
    expect(secondsSince(at, base - 5000)).toBe(0)
    expect(secondsSince('not-a-time', base)).toBe(0)
  })

  it('文案与 spec 逐字一致', () => {
    expect(formatUpdatedAgo(0)).toBe('更新于 0 秒前')
    expect(formatUpdatedAgo(10)).toBe('更新于 10 秒前')
  })
})

describe('位置平移的示意坐标', () => {
  const origin = { lng: 114.5, lat: 38.04 }

  it('同一点落在容器中心', () => {
    expect(toMarkerPoint(origin, origin)).toEqual({ xPercent: 50, yPercent: 50 })
  })

  it('向东 / 向北按比例平移(经度增大 x 增大,纬度增大 y 减小)', () => {
    expect(toMarkerPoint(origin, { lng: 114.501, lat: 38.0405 })).toEqual({
      xPercent: 53,
      yPercent: 48.5,
    })
  })

  it('大幅跳变夹在容器内,不会把标记甩出画面', () => {
    expect(toMarkerPoint(origin, { lng: 120, lat: 30 })).toEqual({
      xPercent: 88,
      yPercent: 88,
    })
    expect(toMarkerPoint(origin, { lng: 110, lat: 45 })).toEqual({
      xPercent: 12,
      yPercent: 12,
    })
  })
})

describe('契约终态判据与 query', () => {
  it('只把 3007(LOCATION_NOT_VISIBLE)当作位置切断', () => {
    expect(
      isLocationCutOff(
        new ApiError('状态不允许该操作', { kind: 'business', code: LOCATION_CUT_OFF_CODE, status: 422 }),
      ),
    ).toBe(true)
    expect(isLocationCutOff(new ApiError('对象不存在', { kind: 'business', code: 3006 }))).toBe(false)
    expect(isLocationCutOff(new ApiError('网络连接失败', { kind: 'network' }))).toBe(false)
    expect(isLocationCutOff(new Error('boom'))).toBe(false)
  })

  it('orderId 只取 query 里的契约名;缺失 / 空白返回空串', () => {
    expect(readOrderId({ orderId: '  D-1  ' })).toBe('D-1')
    expect(readOrderId({ orderId: 12 })).toBe('12')
    expect(readOrderId({})).toBe('')
    expect(readOrderId({ orderId: '   ' })).toBe('')
  })

  it('请求路径与契约模板一一对应', () => {
    expect(riderLocationPath('D-2026090801')).toBe(
      '/delivery/orders/D-2026090801/rider-location',
    )
  })
})
