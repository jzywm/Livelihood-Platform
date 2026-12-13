/**
 * P-09 数据面单测(任务 3.3 / 3.5;implement-delivery-realtime 8.2)。
 *
 * 覆盖:契约字段落成展示视图(不含契约外字段)、车型 / 时间格式化、
 * 「更新于 x 秒前」的秒数换算、历史轨迹点(TrackResult → 已绘轨迹点)、
 * 3007 切断判据与「位置暂不可用」的区分(R10)、query 归一、
 * 收货点透传与距离 / ETA 文案(距离缺失为 null、整数米、千米一位小数、ETA 向上取整且标注估算)、
 * 两条契约路径拼接与「走真接口」的取数入口(传输层替身断言请求路径)。
 */

import { describe, expect, it } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import {
  LOCATION_CUT_OFF_CODE,
  POSITION_UNAVAILABLE_NOTICE,
  TRACK_PATH,
  estimateEtaMinutes,
  fetchRiderLocation,
  fetchRiderTrack,
  formatDistance,
  formatEta,
  formatUpdatedAgo,
  isLocationCutOff,
  isSameSpot,
  isTransientFailure,
  readOrderId,
  riderLocationPath,
  secondsSince,
  toDropoffView,
  toLocationTrailPoint,
  toPositionView,
  toTrailPoints,
  trackPath,
  vehicleTypeLabel,
} from './logistics-data'
import type { RiderRealtimeLocation, TrackResult } from './logistics-data'
import { createDeliveryTransport, networkDown, okBody } from './fake-delivery-transport'

const location = (overrides: Partial<RiderRealtimeLocation> = {}): RiderRealtimeLocation => ({
  orderId: 'D-2026090801',
  riderName: '张*明',
  vehicleType: 'E_BIKE',
  lng: 114.511,
  lat: 38.042,
  updatedAt: '2026-11-29T12:30:00Z',
  ...overrides,
})

/** 契约 `TrackResult` 的同形替身:点字段 `lng` / `lat` / `at` 必填,`hash` 可选 */
const trackResult = (): TrackResult => ({
  orderId: 'D-2026090801',
  points: [
    { lng: 114.503, lat: 38.036, at: '2026-11-29T12:10:00Z', hash: '9c1f0a2b3d4e5f60' },
    { lng: 114.506, lat: 38.038, at: '2026-11-29T12:15:00Z' },
    { lng: 114.511, lat: 38.042, at: '2026-11-29T12:30:00Z', hash: 'c8d4e1f0a9b2c3d4' },
  ],
  hash: 'c8d4e1f0a9b2c3d4',
  chainHead: '9c1f0a2b3d4e5f60',
  chainTail: 'c8d4e1f0a9b2c3d4',
  nextCursor: null,
  hasMore: false,
})



describe('契约字段 → 展示视图', () => {
  it('RiderRealtimeLocation 的字段映射到视图,经纬度与更新时间只做格式化', () => {
    const view = toPositionView(location())

    expect(view.orderId).toBe('D-2026090801')
    expect(view.riderName).toBe('张*明')
    expect(view.vehicleLabel).toBe('电动车')
    expect(view.lng).toBe(114.511)
    expect(view.lat).toBe(38.042)
    expect(view.updatedAt).toBe('2026-11-29T12:30:00Z')
    expect(view.coordinateText).toContain('114.51100')
    expect(view.coordinateText).toContain('38.04200')
    expect(view.updatedAtText).toBe('2026-11-29 20:30')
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

  it('更新时间与订单/商品/我的同口径:UTC 按东八区换算成 YYYY-MM-DD HH:mm', () => {
    // spec「时间展示口径 / 跨页一致」:同一时间在物流页与订单页必须同格式、同时区
    expect(toPositionView(location({ updatedAt: '2026-11-30T07:11:28Z' })).updatedAtText).toBe(
      '2026-11-30 15:11',
    )
    expect(toPositionView(location({ updatedAt: '2026-11-30T16:30:00Z' })).updatedAtText).toBe(
      '2026-12-01 00:30',
    )
  })

  it('非法更新时间降级为统一占位符,不原样回显、也不伪造「现在」', () => {
    expect(toPositionView(location({ updatedAt: 'not-a-time' })).updatedAtText).toBe('—')
  })
})

describe('历史轨迹 → 已绘轨迹点', () => {
  it('把 TrackResult.points 全部按契约顺序转成轨迹点,一个不丢', () => {
    const points = toTrailPoints(trackResult())

    expect(points).toHaveLength(3)
    expect(points.map((point) => point.lng)).toEqual([114.503, 114.506, 114.511])
    expect(points.map((point) => point.lat)).toEqual([38.036, 38.038, 38.042])
    expect(points.map((point) => point.at)).toEqual([
      '2026-11-29T12:10:00Z',
      '2026-11-29T12:15:00Z',
      '2026-11-29T12:30:00Z',
    ])
  })

  it('轨迹点的 key 互不相同,hash 原样保留;契约缺省 hash 时为 null(不臆造)', () => {
    const points = toTrailPoints(trackResult())

    expect(new Set(points.map((point) => point.key)).size).toBe(3)
    expect(points[0]?.hash).toBe('9c1f0a2b3d4e5f60')
    expect(points[1]?.hash).toBeNull()
    expect(points[2]?.hash).toBe('c8d4e1f0a9b2c3d4')
  })

  it('轮询位置追加为轨迹点:at 取 updatedAt,没有存证哈希', () => {
    const point = toLocationTrailPoint(location({ updatedAt: '2026-11-29T12:31:00Z' }), 7)

    expect(point.key).toBe('poll-7-2026-11-29T12:31:00Z')
    expect(point.lng).toBe(114.511)
    expect(point.lat).toBe(38.042)
    expect(point.at).toBe('2026-11-29T12:31:00Z')
    expect(point.hash).toBeNull()
  })

  it('同一点判定只比坐标,用于过滤重复帧', () => {
    const base = { lng: 114.5, lat: 38.04 }
    expect(isSameSpot(base, { lng: 114.5, lat: 38.04 })).toBe(true)
    expect(isSameSpot(base, { lng: 114.5001, lat: 38.04 })).toBe(false)
    expect(isSameSpot(base, { lng: 114.5, lat: 38.0401 })).toBe(false)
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

  it('网络 / 超时 / 5xx 是「暂时取不到位置」,与 3007 切断区分开(R10)', () => {
    expect(isTransientFailure(new ApiError('网络连接失败', { kind: 'network' }))).toBe(true)
    expect(isTransientFailure(new ApiError('请求超时', { kind: 'timeout' }))).toBe(true)
    expect(isTransientFailure(new ApiError('服务暂时不可用', { kind: 'business', status: 503 }))).toBe(
      true,
    )
    expect(isTransientFailure(new ApiError('请求失败(HTTP 500)', { kind: 'http', status: 500 }))).toBe(
      true,
    )
    // 4xx 业务错误与 3007 都不算「暂时」:前者走错误态,后者是送达终态
    expect(isTransientFailure(new ApiError('配送订单不存在', { kind: 'business', code: 3006, status: 404 }))).toBe(
      false,
    )
    expect(
      isTransientFailure(
        new ApiError('状态不允许该操作', { kind: 'business', code: LOCATION_CUT_OFF_CODE, status: 422 }),
      ),
    ).toBe(false)
    expect(isTransientFailure(new Error('boom'))).toBe(false)
    expect(POSITION_UNAVAILABLE_NOTICE).toBe('位置暂不可用')
  })

  it('orderId 只取 query 里的契约名;缺失 / 空白返回空串', () => {
    expect(readOrderId({ orderId: '  D-1  ' })).toBe('D-1')
    expect(readOrderId({ orderId: 12 })).toBe('12')
    expect(readOrderId({})).toBe('')
    expect(readOrderId({ orderId: '   ' })).toBe('')
  })

  it('两条请求路径与契约模板一一对应', () => {
    expect(riderLocationPath('D-2026090801')).toBe(
      '/delivery/orders/D-2026090801/rider-location',
    )
    expect(trackPath('D-2026090801')).toBe('/delivery/orders/D-2026090801/track')
    expect(TRACK_PATH).toBe('/delivery/orders/{orderId}/track')
  })
})

describe('取数走真接口', () => {
  it('调一次 GET …/track(不带 cursor / limit)与 GET …/rider-location,路径即端点函数发出的地址', async () => {
    const fake = createDeliveryTransport((call) =>
      call.url.endsWith('/track') ? okBody(trackResult()) : okBody(location()),
    )
    fake.install()
    try {
      const fetched = await fetchRiderTrack('D-2026090801')

      expect(fetched).toEqual(trackResult())
      expect(fake.urls).toEqual(['/delivery/orders/D-2026090801/track'])
      // 进入时一次拉全:不带分段参数(design D3)
      expect(fake.urls[0]).not.toContain('?')

      const position = await fetchRiderLocation('D-2026090801')
      expect(position).toEqual(location())
      expect(fake.urls).toEqual([
        '/delivery/orders/D-2026090801/track',
        '/delivery/orders/D-2026090801/rider-location',
      ])
      expect(fake.calls.every((call) => call.method === 'GET')).toBe(true)
    } finally {
      fake.restore()
    }
  })

  it('断网时把传输层错误原样上抛(ApiError kind=network),由状态机按「位置暂不可用」分流', async () => {
    const fake = createDeliveryTransport(() => networkDown())
    fake.install()
    try {
      await expect(fetchRiderLocation('D-2026090801')).rejects.toMatchObject({ kind: 'network' })
      expect(fake.urls).toEqual(['/delivery/orders/D-2026090801/rider-location'])
    } finally {
      fake.restore()
    }
  })
})

describe('收货点与距离文案', () => {
  it('dropoff 原样透传 detail / lng / lat;缺失或为 null 时为 null(不臆造)', () => {
    const dropoff = { detail: '裕华区 XX 路 88 号', lng: 114.52, lat: 38.05 }

    expect(toDropoffView(dropoff)).toEqual(dropoff)
    expect(toDropoffView(undefined)).toBeNull()
    expect(toDropoffView(null)).toBeNull()

    const view = toPositionView(location({ dropoff }))
    expect(view.dropoff).toEqual(dropoff)
    expect(toPositionView(location()).dropoff).toBeNull()
    expect(toPositionView(location({ dropoff: null })).dropoff).toBeNull()
  })

  it('不足 1000 m 输出整数米(含 0)', () => {
    expect(formatDistance(0)).toBe('0 m')
    expect(formatDistance(123)).toBe('123 m')
    expect(formatDistance(999)).toBe('999 m')
    expect(toPositionView(location({ distanceMeters: 128 })).distanceText).toBe('128 m')
  })

  it('1000 m 及以上输出一位小数的千米(四舍五入到 0.1 km)', () => {
    expect(formatDistance(1000)).toBe('1.0 km')
    expect(formatDistance(1234)).toBe('1.2 km')
    expect(formatDistance(1250)).toBe('1.3 km')
    expect(formatDistance(9950)).toBe('10.0 km')
    expect(toPositionView(location({ distanceMeters: 1234 })).distanceText).toBe('1.2 km')
  })

  it('距离文案随每一帧 location 重新计算(轮询换坐标即换文案)', () => {
    const first = toPositionView(location({ distanceMeters: 1234 }))
    const second = toPositionView(location({ distanceMeters: 128 }))

    expect(first.distanceText).toBe('1.2 km')
    expect(second.distanceText).toBe('128 m')
    expect(second.etaText).not.toBe(first.etaText)
  })

  it('距离缺失时为 null(不是空串、不是 0 m),视图据此不渲染', () => {
    expect(formatDistance(undefined)).toBeNull()
    expect(formatDistance(null)).toBeNull()
    expect(formatDistance(Number.NaN)).toBeNull()
    expect(formatDistance(-1)).toBeNull()

    const view = toPositionView(location())
    expect(view.distanceText).toBeNull()
    expect(view.etaText).toBeNull()
  })

  it('ETA 按 15 km/h 向上取整到分钟、最少 1 分钟,文案含「估算」', () => {
    expect(estimateEtaMinutes(0)).toBe(1)
    expect(estimateEtaMinutes(1)).toBe(1)
    expect(estimateEtaMinutes(1000)).toBe(4)
    expect(estimateEtaMinutes(1280)).toBe(6)
    expect(estimateEtaMinutes(15_000)).toBe(60)
    expect(estimateEtaMinutes(undefined)).toBeNull()

    expect(formatEta(1280)).toBe('预计 6 分钟（直线估算）')
    expect(formatEta(1280)).toContain('估算')
    expect(formatEta(null)).toBeNull()
    expect(toPositionView(location({ distanceMeters: 1280 })).etaText).toBe(
      '预计 6 分钟（直线估算）',
    )
  })

  it('新增字段不改变 coordinateText 旧语义(经纬度各 5 位小数)', () => {
    const view = toPositionView(
      location({
        dropoff: { detail: '裕华区 XX 路 88 号', lng: 114.52, lat: 38.05 },
        distanceMeters: 1234,
      }),
    )

    expect(view.coordinateText).toBe('经度 114.51100 · 纬度 38.04200')
  })
})
