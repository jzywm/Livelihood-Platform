/**
 * dash(运营看板)联调 handler —— 服务无后端实现,按契约返结构合法响应(任务 5.2)。
 *
 * 覆盖:`services/dash/docs/openapi.yaml` 的 4 个查询端点 + 关键写端点
 * `POST /dash/coupons/claim` 的手写场景(成功 + 典型业务错误:券已领完)。
 */
import { http } from 'msw'
import type { dash } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockBody, MockData } from '../types'

type Paths = dash.ContractPaths
type FeeQueryResult = MockData<Paths, '/dash/fees', 'get'>
type AlertPage = MockData<Paths, '/dash/alerts', 'get'>
type RatingPage = MockData<Paths, '/dash/rating', 'get'>
type CouponPage = MockData<Paths, '/dash/coupons/mine', 'get'>
type CouponClaimResult = MockData<Paths, '/dash/coupons/claim', 'post'>
type CouponClaimBody = MockBody<Paths, '/dash/coupons/claim', 'post'>

type AlertItem = NonNullable<AlertPage['list']>[number]
type RatingItem = NonNullable<RatingPage['list']>[number]
type CouponItem = NonNullable<CouponPage['list']>[number]

const fees: FeeQueryResult = {
  items: [
    { category: '农资', rateMin: 0.02, rateMax: 0.05, updatedAt: '2026-01-01T00:00:00Z' },
    { category: '生鲜', rateMin: 0.03, rateMax: 0.06, updatedAt: '2026-01-01T00:00:00Z' },
  ],
  rules: '按品类分档收取平台服务费;单笔不低于 0.5 元',
  updatedAt: '2026-01-01T00:00:00Z',
}

const alerts: AlertItem[] = [
  {
    alertId: 'alert_7c6d5e4f',
    type: 'CERT_EXPIRING',
    level: 'WARNING',
    status: 'OPEN',
    merchantName: '李*粮油',
    detail: '食品经营许可证 30 天内到期',
    createdAt: '2026-01-15T02:00:00Z',
  },
  {
    alertId: 'alert_3a2b1c0d',
    type: 'MINOR_ENTRY',
    level: 'CRITICAL',
    status: 'DISPOSED',
    merchantName: '赵*水产',
    detail: '疑似未成年人下单,已拦截并复核',
    createdAt: '2026-01-12T02:00:00Z',
    disposedAt: '2026-01-12T05:00:00Z',
  },
]

const ratings: RatingItem[] = [
  {
    merchantId: 'mer_202601001',
    merchantName: '张*农资',
    creditScore: 92,
    riskLevel: 'LOW',
    inspectFrequency: 'RARE',
    updatedAt: '2026-01-15T00:00:00Z',
  },
  {
    merchantId: 'mer_202601009',
    merchantName: '赵*水产',
    creditScore: 41,
    riskLevel: 'HIGH',
    inspectFrequency: 'FREQUENT',
    updatedAt: '2026-01-15T00:00:00Z',
  },
]

const coupons: CouponItem[] = [
  {
    couponId: 'cpn_20260115001',
    couponCode: 'MC20260115001',
    amount: '10.00',
    validFrom: '2026-01-15T00:00:00Z',
    validTo: '2026-02-15T00:00:00Z',
    status: 'AVAILABLE',
  },
  {
    couponId: 'cpn_20251201007',
    couponCode: 'MC20251201007',
    amount: '5.00',
    validFrom: '2025-12-01T00:00:00Z',
    validTo: '2025-12-31T00:00:00Z',
    status: 'EXPIRED',
  },
]

export const dashHandlers = [
  http.get(apiPattern('/dash/fees'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    return ok(fees)
  }),

  http.get(apiPattern('/dash/alerts'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: AlertPage = paginate(alerts, request)
    return ok(page)
  }),

  http.get(apiPattern('/dash/rating'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: RatingPage = paginate(ratings, request)
    return ok(page)
  }),

  http.get(apiPattern('/dash/coupons/mine'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: CouponPage = paginate(coupons, request)
    return ok(page)
  }),

  /**
   * 关键写端点手写场景(领券):
   * - 成功:返回券码与有效期;
   * - 典型业务错误:`batchId` 为 `batch_depleted` → 3007 状态不允许该操作(券已领完);
   * - `batchId` 为 `batch_age_limited` → 3010 违规对象(未成年人不可领)。
   */
  http.post(apiPattern('/dash/coupons/claim'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const body = (await request.json()) as CouponClaimBody
    if (body.batchId === 'batch_depleted') return fail(3007, '该批次优惠券已领完')
    if (body.batchId === 'batch_age_limited') return fail(3010, '该券不支持未成年人领取')
    const result: CouponClaimResult = {
      couponId: `cpn_mock_${Date.now().toString(36)}`,
      couponCode: `MC${Date.now().toString(36).toUpperCase()}`,
      amount: '10.00',
      validTo: '2026-02-15T00:00:00Z',
    }
    return ok(result)
  }),
]