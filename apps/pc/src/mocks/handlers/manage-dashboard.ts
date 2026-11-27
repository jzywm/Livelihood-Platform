/**
 * 经营工作台(M-01)开发态假数据 handler(openspec 变更 add-manage-backoffice-pages ·
 * 任务 4.1 / 4.2)。
 *
 * 本页依赖的三个端点在联调通道里各有一份**本页口径**的样本,与通用 handler 的区别:
 * - `GET /trade/orders`:按 `status` 过滤后再分页,`total` 是过滤后的总数——工作台指标取
 *   `PAID` / `PENDING_ACCEPTANCE` 两个状态的 `total`,必须真的能区分两个计数(通用
 *   `handlers/trade.ts` 不按状态收窄,返回的 total 对两个状态相同);
 * - `GET /cred/merchants/{merchantId}`:返回一店一档,且执照到期日落在临期窗口内
 *   (`validTo = 今天 + 20 天`),让「证照临期」卡有真实可渲染的数据;
 * - `GET /cred/score/mine`:返回当前主体的信用分。
 *
 * 注册口径:本数组**没有**并进 `mocks/handlers/index.ts`(该文件不在本组写域)。
 * 需要启用时,由 `mocks/handlers/index.ts` 的所有者在通用 `tradeHandlers` / `credHandlers`
 * **之前**展开本数组,否则同一个路径会先命中通用 handler,本页样本失效。
 *
 * 类型逐字取生成物(`MockData`),结构不合法在 `pnpm typecheck` 阶段失败。
 */
import { http } from 'msw'
import type { cred, trade } from '@minsheng/api-client'
import type { MockData } from '../types'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import {
  PENDING_ACCEPTANCE_STATUS,
  PENDING_SHIPMENT_STATUS,
} from '../../features/manage/dashboard/metricModel'

type TradePaths = trade.ContractPaths
type CredPaths = cred.ContractPaths
type OrderPage = MockData<TradePaths, '/trade/orders', 'get'>
type OrderItem = NonNullable<OrderPage['list']>[number]
type MerchantDetail = MockData<CredPaths, '/cred/merchants/{merchantId}', 'get'>
type ScoreMineResult = MockData<CredPaths, '/cred/score/mine', 'get'>

/** 本页样本对应的商户编号:与 `handlers/cred.ts` 的商户列表首项保持一致,便于两处互相核对 */
const DASHBOARD_MERCHANT_ID = 'mer_202601001'

/** 临期样本的天数偏移:20 天 < `LICENSE_EXPIRING_DAYS`(30),确保证照卡可渲染 */
const LICENSE_VALID_OFFSET_DAYS = 20

/** 待发货样本:`PAID`(已付款待卖家发货) */
const pendingShipmentOrders: OrderItem[] = [
  {
    orderId: 'order_m01_ship_001',
    itemName: '有机复合肥',
    counterpartName: '李*华',
    totalAmount: 337,
    status: PENDING_SHIPMENT_STATUS,
    createdAt: '2026-11-20T02:00:00Z',
  },
  {
    orderId: 'order_m01_ship_002',
    itemName: '当季脐橙(礼盒)',
    counterpartName: '王*果园',
    totalAmount: 88,
    status: PENDING_SHIPMENT_STATUS,
    createdAt: '2026-11-21T02:00:00Z',
  },
  {
    orderId: 'order_m01_ship_003',
    itemName: '家用工具箱',
    counterpartName: '赵*五金',
    totalAmount: 199,
    status: PENDING_SHIPMENT_STATUS,
    createdAt: '2026-11-22T02:00:00Z',
  },
]

/** 待验收样本:`PENDING_ACCEPTANCE`(已发货、买家待验收) */
const pendingAcceptanceOrders: OrderItem[] = [
  {
    orderId: 'order_m01_accept_001',
    itemName: '复合肥 50kg',
    counterpartName: '张*农资',
    totalAmount: 168.5,
    status: PENDING_ACCEPTANCE_STATUS,
    createdAt: '2026-11-19T02:00:00Z',
  },
  {
    orderId: 'order_m01_accept_002',
    itemName: '农机润滑油',
    counterpartName: '孙*维修',
    totalAmount: 59,
    status: PENDING_ACCEPTANCE_STATUS,
    createdAt: '2026-11-20T02:00:00Z',
  },
]

/** 把日期格式化为契约 `format: date` 的 `YYYY-MM-DD`(本地日历日) */
const formatDateOnly = (date: Date): string => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

/** 在「今天」上偏移若干天,得到临期样本的到期日 */
const licenseValidTo = (): string => {
  const date = new Date()
  date.setDate(date.getDate() + LICENSE_VALID_OFFSET_DAYS)
  return formatDateOnly(date)
}

/** 一店一档样本:执照 20 天后到期(临期),其余字段按契约必填项给齐 */
const dashboardMerchantDetail = (): MerchantDetail => ({
  archive: {
    merchantId: DASHBOARD_MERCHANT_ID,
    name: '张*农资',
    category: '农资',
    creditScore: 92,
    complaintRate: 0.01,
    reviewRate: 0.96,
    license: { licenseNo: '91330000MA2XXXXXXX', validTo: licenseValidTo() },
    punishments: [],
    inspections: [],
    anomalyTags: ['证照 30 天内到期'],
  },
})

/** 我的信用分样本 */
const dashboardScoreMine: ScoreMineResult = {
  subjectId: DASHBOARD_MERCHANT_ID,
  subjectType: 'MERCHANT',
  score: 92,
  dims: [
    { name: '基础合规', weight: 0.6, score: 95 },
    { name: '经营行为', weight: 0.4, score: 87 },
  ],
  updatedAt: '2026-11-23T00:00:00Z',
}

export const manageDashboardHandlers = [
  /** 订单列表:先按 `status` 收窄,再分页;`total` 是收窄后的总数 */
  http.get(apiPattern('/trade/orders'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const status = new URL(request.url).searchParams.get('status')
    const items =
      status === PENDING_SHIPMENT_STATUS
        ? pendingShipmentOrders
        : status === PENDING_ACCEPTANCE_STATUS
          ? pendingAcceptanceOrders
          : []
    const page: OrderPage = paginate(items, request)
    return ok(page)
  }),

  /** 一店一档:只认工作台样本商户;其他编号按契约 3006 返回,不伪装存在 */
  http.get(apiPattern('/cred/merchants/:merchantId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked

    const { merchantId } = params
    if (String(merchantId) !== DASHBOARD_MERCHANT_ID) {
      return fail(3006, `商户不存在:${String(merchantId)}`)
    }
    return ok(dashboardMerchantDetail())
  }),

  /** 我的信用分(登录主体维度) */
  http.get(apiPattern('/cred/score/mine'), async () => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    return ok(dashboardScoreMine)
  }),
]

export default manageDashboardHandlers
