/**
 * 演示数据 ↔ 契约一致性单测(任务 2.1/2.2;spec Scenario「演示数据与契约一致」「仅覆盖后端缺口」;
 * implement-delivery-realtime 8.1 收口)。
 *
 * 覆盖三件事:
 * 1. **路由集合收敛为空**:DELIVERY 两条 operation 落地后 `DEMO_ROUTES` / `DEMO_ROUTE_META` /
 *    `DEMO_BLOCKS` 都为空,`matchDemoRoute` 对本期落地的两条 DELIVERY 路径与 P-11~P-14 一律返回
 *    `null`(反向断言防回归:演示通道不得再把已落地 operation 抢走);
 * 2. **静态比对**:字段表(`RIDER_LOCATION_SHAPE` / `TRACK_RESULT_SHAPE` / `TRACK_POINT_SHAPE`)
 *    与契约 schema 的**双向**一致性由 `contract.ts` 的 `*_SHAPE_CHECK` 在 `tsc` 阶段保证;
 *    这里再用契约同形样本跑一遍运行时比对 —— 缺字段、多字段、值为 `undefined` 都点名报错;
 * 3. **反向自检**:确认比对器本身能发现缺字段与多字段(避免「永远通过」的假断言)。
 *
 * 样本来源:8.1 已删除 P-09 的演示构建器(`data.ts`),样本改为本文件内联的**契约同形值**
 * (只用于字段表校验,不含任何「演示路线 / 占位骑手名」语义)。
 */

import { describe, expect, it } from 'vitest'
import type { ContractShape } from './contract'
import { RIDER_LOCATION_SHAPE, TRACK_POINT_SHAPE, TRACK_RESULT_SHAPE } from './contract'
import { diffKeys, expectContractShaped } from './contract-test-utils'
import { DEMO_BLOCKS, DEMO_ROUTE_META, DEMO_ROUTES, matchDemoRoute } from './routes'
import type { RiderRealtimeLocation, TrackResult } from './contract'

interface FixtureCase {
  readonly label: string
  readonly shape: ContractShape
  readonly value: unknown
}

/** 契约同形的骑手位置样本(字段全部取自 `RiderRealtimeLocation`) */
const RIDER_LOCATION_SAMPLE: RiderRealtimeLocation = {
  orderId: 'D-2026090801',
  riderName: '张*明',
  vehicleType: 'E_BIKE',
  lng: 114.511,
  lat: 38.042,
  updatedAt: '2026-09-08T12:30:00Z',
}

/** 契约同形的轨迹出参样本(`points` 必填,`hash` / `chainHead` / `chainTail` 可选) */
const TRACK_SAMPLE: TrackResult = {
  orderId: 'D-2026090801',
  points: [
    { lng: 114.503, lat: 38.036, at: '2026-09-08T12:10:00Z' },
    { lng: 114.511, lat: 38.042, at: '2026-09-08T12:30:00Z', hash: '9c1f0a2b3d4e5f60' },
  ],
  hash: '9c1f0a2b3d4e5f60',
  chainHead: null,
  chainTail: '9c1f0a2b3d4e5f60',
  nextCursor: null,
  hasMore: false,
}

/** 静态样本:骑手位置、轨迹点、轨迹出参 */
const buildStaticCases = (): FixtureCase[] => {
  const cases: FixtureCase[] = [
    { label: '骑手位置', shape: RIDER_LOCATION_SHAPE, value: RIDER_LOCATION_SAMPLE },
  ]

  cases.push({ label: '骑手轨迹出参', shape: TRACK_RESULT_SHAPE, value: TRACK_SAMPLE })
  for (const [index, point] of TRACK_SAMPLE.points.entries()) {
    cases.push({ label: `轨迹点 #${index}`, shape: TRACK_POINT_SHAPE, value: point })
  }

  return cases
}

describe('演示路由只覆盖后端缺口', () => {
  it('DEMO_ROUTES 收敛为空:DELIVERY 两条 operation 落地后不再有演示覆盖', () => {
    expect(DEMO_ROUTES).toHaveLength(0)
    expect(DEMO_ROUTE_META).toHaveLength(0)
  })

  it('DEMO_BLOCKS 收敛为空:不再登记任何页面为「未联调演示块」', () => {
    expect(DEMO_BLOCKS).toHaveLength(0)
  })

  it('本期落地的 DELIVERY 两条与 P-11~P-14 的 operation 在 matchDemoRoute 下都返回 null', () => {
    const removed: readonly { readonly method: string; readonly url: string }[] = [
      { method: 'POST', url: '/prod/seckill/activities/act_1/order' },
      { method: 'POST', url: '/trade/orders' },
      { method: 'POST', url: '/trade/orders/O-20260901001/pay' },
      { method: 'POST', url: '/trade/orders/O-20260901001/cancel' },
      { method: 'POST', url: '/trade/orders/O-20260901003/accept' },
      { method: 'POST', url: '/trade/orders/O-20260901004/review' },
      { method: 'GET', url: '/trade/orders' },
      { method: 'GET', url: '/trade/orders/O-20260901004' },
      { method: 'GET', url: '/trade/orders/O-20260901004/events' },
      { method: 'GET', url: '/prod/items/item_20260901001/reviews' },
      // 8.1 删除的最后两条演示路由:改打真接口后不得再被演示通道命中
      { method: 'GET', url: '/delivery/orders/D-2026090801/rider-location' },
      { method: 'GET', url: '/delivery/orders/D-2026090801/track' },
    ]

    for (const entry of removed) {
      expect(matchDemoRoute(entry.method, entry.url), `${entry.method} ${entry.url}`).toBeNull()
    }
  })
})

describe('演示数据与契约一致', () => {
  it('契约同形样本的字段名与字段表逐类一致,且没有契约外字段', () => {
    const cases = buildStaticCases()
    expect(cases.length).toBeGreaterThan(0)
    for (const testCase of cases) {
      expectContractShaped(testCase.shape, testCase.label, testCase.value)
    }
  })

  it('收货点与距离是可选字段:旧样本不带它们仍通过字段表校验,带齐/取 null 同样通过', () => {
    // 字段表收录两个新字段(漏收录时 contract.ts 的 KeysEqual 会在 tsc 阶段失败)
    expect(RIDER_LOCATION_SHAPE.keys).toContain('dropoff')
    expect(RIDER_LOCATION_SHAPE.keys).toContain('distanceMeters')
    // 但都不在必填名单里:旧演示数据缺这两个字段仍算契约同形
    expect(RIDER_LOCATION_SHAPE.required).not.toContain('dropoff')
    expect(RIDER_LOCATION_SHAPE.required).not.toContain('distanceMeters')

    // 兼容旧演示数据:不带两个新字段的样本仍然通过
    expectContractShaped(
      RIDER_LOCATION_SHAPE,
      '骑手位置(旧样本,无 dropoff / distanceMeters)',
      RIDER_LOCATION_SAMPLE,
    )

    // 带齐两个字段的样本同样通过;dropoff 的结构由契约类型约束为 {detail,lng,lat}
    const dropoff: NonNullable<RiderRealtimeLocation['dropoff']> = {
      detail: '裕华区 XX 路 88 号',
      lng: 114.52,
      lat: 38.05,
    }
    const deliveringSample: RiderRealtimeLocation = {
      ...RIDER_LOCATION_SAMPLE,
      dropoff,
      distanceMeters: 1280,
    }

    expect(Object.keys(dropoff)).toEqual(['detail', 'lng', 'lat'])
    expectContractShaped(
      RIDER_LOCATION_SHAPE,
      '骑手位置(配送中,含 dropoff / distanceMeters)',
      deliveringSample,
    )

    // 可空:历史脏数据收货坐标为空、或送达后字段取 null,仍是契约同形
    expectContractShaped(RIDER_LOCATION_SHAPE, '骑手位置(dropoff / distanceMeters 为 null)', {
      ...RIDER_LOCATION_SAMPLE,
      dropoff: null,
      distanceMeters: null,
    })
  })

  it('反向自检:缺必填字段、多出契约外字段、值为 undefined 都会被点名', () => {
    const incomplete = diffKeys(TRACK_RESULT_SHAPE, { orderId: 'D-2026090801' })
    expect(incomplete.missing).toContain('points')

    const withExtra = diffKeys(TRACK_RESULT_SHAPE, { ...TRACK_SAMPLE, stock: 0 })
    expect(withExtra.extra).toEqual(['stock'])

    const withUndefined = diffKeys(TRACK_POINT_SHAPE, {
      lng: 114.511,
      lat: 38.042,
      at: '2026-09-08T12:30:00Z',
      hash: undefined,
    })
    expect(withUndefined.undefinedKeys).toEqual(['hash'])
  })
})
