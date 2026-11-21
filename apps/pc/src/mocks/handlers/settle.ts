/**
 * settle(结算)联调 handler —— 服务无后端实现,按契约返结构合法响应(任务 5.2)。
 *
 * 覆盖:`services/settle/docs/openapi.yaml` 的 7 个列表端点 + 1 个详情端点,
 * 以及资金类写操作 `POST /settle/payroll/disburse` 的手写场景(成功 + 典型业务错误)。
 * 契约其余写端点由 `handlers/fallback.ts` 统一返 5000 并在控制台提示「尚未提供场景」。
 *
 * 数据只在本目录出现,页面组件不得内联假数据(design.md 硬约束)。
 */
import { http } from 'msw'
import type { settle } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockBody, MockData } from '../types'

type Paths = settle.ContractPaths
type PayrollPage = MockData<Paths, '/settle/payrolls', 'get'>
type PayrollsMinePage = MockData<Paths, '/settle/payrolls/mine', 'get'>
type PayrollDetail = MockData<Paths, '/settle/payrolls/{payrollId}', 'get'>
type ArrearsWarningPage = MockData<Paths, '/settle/arrears/warnings', 'get'>
type SplitPage = MockData<Paths, '/settle/splits', 'get'>
type GigDuePage = MockData<Paths, '/settle/gig/dues', 'get'>
type FreightEscrowPage = MockData<Paths, '/settle/freight/escrows', 'get'>
type SettleFlowPage = MockData<Paths, '/settle/flows', 'get'>
type PayrollSubmitResult = MockData<Paths, '/settle/payroll/disburse', 'post'>
type DisburseBody = MockBody<Paths, '/settle/payroll/disburse', 'post'>

/**
 * 分页条目类型:由契约分页结构索引得出(`PageResult & { list?: Item[] }`),
 * 只是取类型的写法,不另立一个同形 DTO(spec「手写同形类型被检出」)。
 */
type PayrollItem = NonNullable<PayrollPage['list']>[number]
type ArrearsWarningItem = NonNullable<ArrearsWarningPage['list']>[number]
type SplitItem = NonNullable<SplitPage['list']>[number]
type GigDueItem = NonNullable<GigDuePage['list']>[number]
type FreightEscrowItem = NonNullable<FreightEscrowPage['list']>[number]
type SettleFlowItem = NonNullable<SettleFlowPage['list']>[number]

/** 代付单:发起人视角 2 条(一条到账、一条待校验),覆盖两种状态渲染 */
const payrolls: PayrollItem[] = [
  {
    payrollId: 'pay_8f7e6d5c4b3a',
    employmentId: 'emp_20260801001',
    employerName: '张*农资',
    employeeName: '李*华',
    amount: '3200.00',
    status: 'PAID',
    channelOrderNo: 'wx4200001234567890',
    createdAt: '2026-01-15T08:00:00Z',
    paidAt: '2026-01-15T08:05:00Z',
  },
  {
    payrollId: 'pay_1a2b3c4d5e6f',
    employmentId: 'emp_20260801002',
    employerName: '王*果园',
    employeeName: '赵*强',
    amount: '1800.00',
    status: 'PENDING_VALIDATION',
    createdAt: '2026-01-16T01:10:00Z',
  },
]

/** 详情:代付单 + 考勤校验摘要 + 流水存证哈希 */
const payrollDetail: PayrollDetail = {
  ...payrolls[0],
  attendance: { month: '2026-01', hours: 168, checked: true },
  evidenceHash: 'a3f2b1c0d9e8f7a6',
}

const arrearsWarnings: ArrearsWarningItem[] = [
  {
    warningId: 'warn_7c6d5e4f3a2b',
    payrollId: 'pay_1a2b3c4d5e6f',
    merchantName: '张*农资',
    employeeName: '李*华',
    amount: '3200.00',
    dueDate: '2026-01-10',
    status: 'OVERDUE',
    createdAt: '2026-01-11T02:00:00Z',
  },
]

const splits: SplitItem[] = [
  {
    splitId: 'split_9a8b7c6d5e4f',
    orderId: 'order_20260115001',
    merchantName: '张*农资',
    totalAmount: '1200.00',
    goodsAmount: '1152.00',
    feeAmount: '48.00',
    feeRate: 0.04,
    status: 'SUCCESS',
    createdAt: '2026-01-15T09:00:00Z',
  },
]

const gigDues: GigDueItem[] = [
  {
    employmentId: 'emp_20260801003',
    periodType: 'WEEKLY',
    periodStart: '2026-01-05',
    periodEnd: '2026-01-11',
    dueAmount: '960.00',
    paidAmount: '480.00',
    status: 'UNSETTLED',
  },
]

const freightEscrows: FreightEscrowItem[] = [
  {
    escrowId: 'esc_5f4e3d2c1b0a',
    freightOrderId: 'frt_20260114001',
    shipperName: '刘*货主',
    driverName: '陈*司机',
    amount: '860.00',
    status: 'FROZEN',
    createdAt: '2026-01-14T03:00:00Z',
  },
]

const settleFlows: SettleFlowItem[] = [
  {
    flowId: 'flow_0a1b2c3d4e5f',
    bizType: 'PAYROLL',
    merchantName: '张*农资',
    amount: '3200.00',
    channelOrderNo: 'wx4200001234567890',
    hash: 'a3f2b1c0d9e8f7a6',
    status: 'SUCCESS',
    createdAt: '2026-01-15T08:05:00Z',
  },
  {
    flowId: 'flow_f5e4d3c2b1a0',
    bizType: 'SPLIT',
    merchantName: '张*农资',
    amount: '1152.00',
    status: 'PROCESSING',
    createdAt: '2026-01-15T09:00:00Z',
  },
]

export const settleHandlers = [
  http.get(apiPattern('/settle/payrolls'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: PayrollPage = paginate(payrolls, request)
    return ok(page)
  }),

  http.get(apiPattern('/settle/payrolls/mine'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: PayrollsMinePage = paginate(payrolls.slice(0, 1), request)
    return ok(page)
  }),

  http.get(apiPattern('/settle/payrolls/:payrollId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { payrollId } = params
    // 场景:任意非 mock 单号 → 3006 对象不存在(页面验证「详情不存在」分支)
    if (payrollId !== payrollDetail.payrollId) {
      return fail(3006, `代付单不存在:${String(payrollId)}`)
    }
    return ok(payrollDetail)
  }),

  http.get(apiPattern('/settle/arrears/warnings'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: ArrearsWarningPage = paginate(arrearsWarnings, request)
    return ok(page)
  }),

  http.get(apiPattern('/settle/splits'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: SplitPage = paginate(splits, request)
    return ok(page)
  }),

  http.get(apiPattern('/settle/gig/dues'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: GigDuePage = paginate(gigDues, request)
    return ok(page)
  }),

  http.get(apiPattern('/settle/freight/escrows'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: FreightEscrowPage = paginate(freightEscrows, request)
    return ok(page)
  }),

  http.get(apiPattern('/settle/flows'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: SettleFlowPage = paginate(settleFlows, request)
    return ok(page)
  }),

  /**
   * 关键写端点手写场景(资金类,契约强制 `Idempotency-Key`):
   * - 成功:返回 `{ payrollId, status }`,状态取契约 PayrollStatus;
   * - 典型业务错误:`employmentId` 以 `emp_blocked` 开头 → 3007 状态不允许该操作
   *   (模拟「用工关系不可代付」,页面据此验证写失败分支)。
   */
  http.post(apiPattern('/settle/payroll/disburse'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const body = (await request.json()) as DisburseBody
    if (body.employmentId.startsWith('emp_blocked')) {
      return fail(3007, '该用工关系当前不可代付(考勤校验未通过)')
    }
    const result: PayrollSubmitResult = {
      payrollId: `pay_mock_${Date.now().toString(36)}`,
      status: 'DISBURSING',
    }
    return ok(result)
  }),
]