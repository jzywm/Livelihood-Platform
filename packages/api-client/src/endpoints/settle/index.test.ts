import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { deriveEndpointNames } from '../../internal/naming'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as settleEndpoints from './index'

/**
 * settle 端点模块(任务 3.12)的表驱动用例:14 个 operation 各一条
 * 「路径 / 方法 / 参数正确 + 返回值经 request() 解包」的断言。
 *
 * 三条口径与 `src/internal/endpoint-usage.test.ts` 一致:
 * - 假 adapter 是传输层既有注入点(`setTransportAdapter`),生产代码不这样做;
 * - 断言假 adapter 收到的 URL / 方法 / 请求体 / 幂等键,再断言函数返回值等于信封里的 `data`
 *   (信封解包只发生在 `request()`,端点函数不自带第二套解包);
 * - 契约路径里的 `{payrollId}` / `{warningId}` 只是类型键,故每条用例都断言真实 URL 不含 `{`。
 *
 * 本机受限 shell 里 vitest 起不来(esbuild spawn EPERM),用例按仓库既有写法编写,
 * 由 `pnpm run test:coverage` 在正常环境执行。
 */

interface RecordedCall {
  readonly url: string
  readonly method?: string
  readonly data?: string
  readonly headers: Readonly<Record<string, string>>
}

interface AdapterResult {
  readonly status: number
  readonly data: unknown
}

/** 假 adapter 收到的调用记录(每个用例开始清空) */
let calls: RecordedCall[] = []

/** 成功信封里的 `data`,由各用例指定 */
let payload: unknown = null

/** 非空时让假 adapter 返回失败信封,用于断言业务码错误照常上抛 */
let failure: { readonly code: number; readonly message: string } | null = null

const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  calls.push({
    url: config.url,
    method: config.method,
    data: config.data,
    headers: { ...config.headers },
  })
  if (failure !== null) {
    return { status: 200, data: { code: failure.code, message: failure.message, data: null } }
  }
  return {
    status: 200,
    data: { code: API_CODE_SUCCESS, message: 'ok', data: payload },
  }
}

beforeEach(() => {
  calls = []
  payload = null
  failure = null
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

// ── 请求体固定样例:类型取自生成物,写错字段在编译期就失败 ──────────────────────

const payrollDisburseBody: ApiBody<'/settle/payroll/disburse', 'post'> = {
  employmentId: 'emp_20260801001',
  amount: '3200.00',
  payeeAccount: 'bind_9f8e7d6c5b4a',
  remark: '2026 年 1 月工资',
}

const evidenceBody: ApiBody<'/settle/evidence', 'post'> = {
  bizType: 'PAYROLL',
  bizId: 'pay_8f7e6d5c4b3a',
  purpose: '劳动仲裁',
}

const gigDisburseBody: ApiBody<'/settle/gig/disburse', 'post'> = {
  employmentId: 'emp_20260801002',
  periodType: 'MONTHLY',
  periodStart: '2026-01-01',
  periodEnd: '2026-01-31',
  amount: '2400.00',
  payeeAccount: 'bind_9f8e7d6c5b4a',
}

const freightReleaseBody: ApiBody<'/settle/freight/release', 'post'> = {
  escrowId: 'esc_8f7e6d5c4b3a',
}

// ── 响应 data 固定样例:同样取生成物类型,保证解包后的形状与契约一致 ────────────

const payrollSubmitResult: ApiData<'/settle/payroll/disburse', 'post'> = {
  payrollId: 'pay_8f7e6d5c4b3a',
  status: 'DISBURSING',
}

const payrollItem: ApiData<'/settle/payrolls/{payrollId}', 'get'> = {
  payrollId: 'pay_8f7e6d5c4b3a',
  employmentId: 'emp_20260801001',
  employeeName: '李*华',
  amount: '3200.00',
  status: 'PAID',
  channelOrderNo: 'wx4200001234567890',
  createdAt: '2026-01-15T10:30:00Z',
  paidAt: '2026-01-15T10:31:00Z',
}

const payrollPage: ApiData<'/settle/payrolls', 'get'> = {
  list: [payrollItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

const payrollMinePage: ApiData<'/settle/payrolls/mine', 'get'> = {
  list: [payrollItem],
  total: 1,
  page: 2,
  pageSize: 10,
}

const payrollDetail: ApiData<'/settle/payrolls/{payrollId}', 'get'> = {
  ...payrollItem,
  attendance: { month: '2026-01', hours: 168, checked: true },
  evidenceHash: 'a3f2b1c0d9e8f7a6',
}

const payrollConfirmResult: ApiData<'/settle/payrolls/{payrollId}/confirm', 'post'> = {
  payrollId: 'pay_8f7e6d5c4b3a',
  status: 'CONFIRMED',
  confirmedAt: '2026-01-15T11:00:00Z',
}

/** 分页项类型:从生成物的分页 `list` 取元素,同样不手写同形结构 */
type ArrearsWarningItem = NonNullable<ApiData<'/settle/arrears/warnings', 'get'>['list']>[number]

const arrearsWarningItem: ArrearsWarningItem = {
  warningId: 'warn_9f8e7d6c5b4a',
  payrollId: 'pay_8f7e6d5c4b3a',
  merchantName: '张*农资',
  employeeName: '李*华',
  amount: '3200.00',
  dueDate: '2026-01-10',
  status: 'OVERDUE',
  createdAt: '2026-01-11T08:00:00Z',
}

const arrearsWarningPage: ApiData<'/settle/arrears/warnings', 'get'> = {
  list: [arrearsWarningItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

const arrearsUrgeResult: ApiData<'/settle/arrears/warnings/{warningId}/urge', 'post'> = {
  warningId: 'warn_9f8e7d6c5b4a',
  status: 'URGED',
  urgedAt: '2026-01-12T09:00:00Z',
}

const evidenceResult: ApiData<'/settle/evidence', 'post'> = {
  evidenceId: 'evd_1a2b3c4d5e6f',
  hash: '9c8d7e6f5a4b3c2d',
  downloadUrl: 'https://oss.example.com/evidence/evd_1a2b3c4d5e6f.zip?sign=xxx',
  createdAt: '2026-01-15T12:00:00Z',
}

type SplitItem = NonNullable<ApiData<'/settle/splits', 'get'>['list']>[number]

const splitItem: SplitItem = {
  splitId: 'spl_8f7e6d5c4b3a',
  orderId: 'O-2026082503',
  merchantName: 'XX食材',
  totalAmount: '500.00',
  goodsAmount: '495.00',
  feeAmount: '5.00',
  feeRate: 0.01,
  status: 'SUCCESS',
  createdAt: '2026-01-15T10:30:00Z',
}

const splitPage: ApiData<'/settle/splits', 'get'> = {
  list: [splitItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

const gigDisburseResult: ApiData<'/settle/gig/disburse', 'post'> = {
  gigSettleId: 'gig_8f7e6d5c4b3a',
  status: 'DISBURSING',
}

type GigDueItem = NonNullable<ApiData<'/settle/gig/dues', 'get'>['list']>[number]

const gigDueItem: GigDueItem = {
  employmentId: 'emp_20260801002',
  periodType: 'MONTHLY',
  periodStart: '2026-01-01',
  periodEnd: '2026-01-31',
  dueAmount: '2400.00',
  paidAmount: '0.00',
  status: 'UNSETTLED',
}

const gigDuePage: ApiData<'/settle/gig/dues', 'get'> = {
  list: [gigDueItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

type FreightEscrowItem = NonNullable<ApiData<'/settle/freight/escrows', 'get'>['list']>[number]

const freightEscrowItem: FreightEscrowItem = {
  escrowId: 'esc_8f7e6d5c4b3a',
  freightOrderId: 'F-2026082501',
  shipperName: '王*材',
  driverName: '赵*运',
  amount: '800.00',
  status: 'FROZEN',
  createdAt: '2026-01-15T10:30:00Z',
}

const freightEscrowPage: ApiData<'/settle/freight/escrows', 'get'> = {
  list: [freightEscrowItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

const freightReleaseResult: ApiData<'/settle/freight/release', 'post'> = {
  escrowId: 'esc_8f7e6d5c4b3a',
  status: 'RELEASED',
  releasedAt: '2026-01-16T10:00:00Z',
}

type SettleFlowItem = NonNullable<ApiData<'/settle/flows', 'get'>['list']>[number]

const settleFlowItem: SettleFlowItem = {
  flowId: 'sf_8f7e6d5c4b3a',
  bizType: 'PAYROLL',
  merchantName: '张*农资',
  amount: '3200.00',
  channelOrderNo: 'wx4200001234567890',
  hash: 'a3f2b1c0d9e8f7a6',
  status: 'SUCCESS',
  createdAt: '2026-01-15T10:30:00Z',
}

const settleFlowPage: ApiData<'/settle/flows', 'get'> = {
  list: [settleFlowItem],
  total: 1,
  page: 1,
  pageSize: 20,
}

/** 资金类写操作的幂等键:形态取自 `newIdempotencyKey`(`<场景 slug>:<uuid v4>`) */
const PAYROLL_IDEMPOTENCY_KEY = 'settle.payroll:11111111-2222-4333-8444-555555555555'
const GIG_IDEMPOTENCY_KEY = 'settle.gig:66666666-7777-4888-8999-000000000000'
const FREIGHT_IDEMPOTENCY_KEY = 'settle.freight:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

interface EndpointCase {
  /** 端点函数名;同时用于「14 个导出函数齐备」的断言 */
  readonly name: keyof typeof settleEndpoints
  /** 用例标题 */
  readonly title: string
  /** 契约路径(动态段保留 `{param}`),用于核对函数名确实由派生器产出 */
  readonly path: string
  readonly method: 'GET' | 'POST'
  /** 期望的完整 URL(含查询串) */
  readonly url: string
  /** 期望请求体(仅写操作);`undefined` 表示无请求体 */
  readonly body?: unknown
  /** 期望透传的幂等键(仅契约声明 `Idempotency-Key` 的写操作) */
  readonly idempotencyKey?: string
  /** 信封 data 与期望返回值 */
  readonly data: unknown
  readonly run: () => Promise<unknown>
}

const cases: EndpointCase[] = [
  {
    name: 'disbursePayroll',
    title: 'disbursePayroll:POST /settle/payroll/disburse,请求体 + 幂等键透传',
    path: '/settle/payroll/disburse',
    method: 'POST',
    url: '/settle/payroll/disburse',
    body: payrollDisburseBody,
    idempotencyKey: PAYROLL_IDEMPOTENCY_KEY,
    data: payrollSubmitResult,
    run: () =>
      settleEndpoints.disbursePayroll(payrollDisburseBody, {
        idempotencyKey: PAYROLL_IDEMPOTENCY_KEY,
      }),
  },
  {
    name: 'listPayrolls',
    title: 'listPayrolls:GET /settle/payrolls,分页与月份/状态筛选进入查询串',
    path: '/settle/payrolls',
    method: 'GET',
    url: '/settle/payrolls?page=1&pageSize=20&status=PAID&month=2026-01',
    data: payrollPage,
    run: () =>
      settleEndpoints.listPayrolls({ page: 1, pageSize: 20, status: 'PAID', month: '2026-01' }),
  },
  {
    name: 'listPayrollsMine',
    title: 'listPayrollsMine:GET /settle/payrolls/mine,分页参数进入查询串',
    path: '/settle/payrolls/mine',
    method: 'GET',
    url: '/settle/payrolls/mine?page=2&pageSize=10',
    data: payrollMinePage,
    run: () => settleEndpoints.listPayrollsMine({ page: 2, pageSize: 10 }),
  },
  {
    name: 'getPayrolls',
    title: 'getPayrolls:GET /settle/payrolls/{payrollId},路径参数替换',
    path: '/settle/payrolls/{payrollId}',
    method: 'GET',
    url: '/settle/payrolls/pay_8f7e6d5c4b3a',
    data: payrollDetail,
    run: () => settleEndpoints.getPayrolls('pay_8f7e6d5c4b3a'),
  },
  {
    name: 'confirmPayrolls',
    title: 'confirmPayrolls:POST /settle/payrolls/{payrollId}/confirm,路径参数替换、无请求体',
    path: '/settle/payrolls/{payrollId}/confirm',
    method: 'POST',
    url: '/settle/payrolls/pay_8f7e6d5c4b3a/confirm',
    data: payrollConfirmResult,
    run: () => settleEndpoints.confirmPayrolls('pay_8f7e6d5c4b3a'),
  },
  {
    name: 'listArrearsWarnings',
    title: 'listArrearsWarnings:GET /settle/arrears/warnings,分页与状态筛选进入查询串',
    path: '/settle/arrears/warnings',
    method: 'GET',
    url: '/settle/arrears/warnings?page=1&pageSize=20&status=OVERDUE',
    data: arrearsWarningPage,
    run: () => settleEndpoints.listArrearsWarnings({ page: 1, pageSize: 20, status: 'OVERDUE' }),
  },
  {
    name: 'urgeArrearsWarnings',
    title: 'urgeArrearsWarnings:POST /settle/arrears/warnings/{warningId}/urge,路径参数替换',
    path: '/settle/arrears/warnings/{warningId}/urge',
    method: 'POST',
    url: '/settle/arrears/warnings/warn_9f8e7d6c5b4a/urge',
    data: arrearsUrgeResult,
    run: () => settleEndpoints.urgeArrearsWarnings('warn_9f8e7d6c5b4a'),
  },
  {
    name: 'createEvidence',
    title: 'createEvidence:POST /settle/evidence,请求体为出证入参',
    path: '/settle/evidence',
    method: 'POST',
    url: '/settle/evidence',
    body: evidenceBody,
    data: evidenceResult,
    run: () => settleEndpoints.createEvidence(evidenceBody),
  },
  {
    name: 'listSplits',
    title: 'listSplits:GET /settle/splits,分页与状态/月份筛选进入查询串',
    path: '/settle/splits',
    method: 'GET',
    url: '/settle/splits?page=1&pageSize=20&status=SUCCESS&month=2026-01',
    data: splitPage,
    run: () =>
      settleEndpoints.listSplits({ page: 1, pageSize: 20, status: 'SUCCESS', month: '2026-01' }),
  },
  {
    name: 'disburseGig',
    title: 'disburseGig:POST /settle/gig/disburse,请求体 + 幂等键透传',
    path: '/settle/gig/disburse',
    method: 'POST',
    url: '/settle/gig/disburse',
    body: gigDisburseBody,
    idempotencyKey: GIG_IDEMPOTENCY_KEY,
    data: gigDisburseResult,
    run: () =>
      settleEndpoints.disburseGig(gigDisburseBody, { idempotencyKey: GIG_IDEMPOTENCY_KEY }),
  },
  {
    name: 'listGigDues',
    title: 'listGigDues:GET /settle/gig/dues,结算周期筛选进入查询串',
    path: '/settle/gig/dues',
    method: 'GET',
    url: '/settle/gig/dues?periodType=MONTHLY',
    data: gigDuePage,
    run: () => settleEndpoints.listGigDues({ periodType: 'MONTHLY' }),
  },
  {
    name: 'listFreightEscrows',
    title: 'listFreightEscrows:GET /settle/freight/escrows,分页与托管状态进入查询串',
    path: '/settle/freight/escrows',
    method: 'GET',
    url: '/settle/freight/escrows?page=1&pageSize=20&status=FROZEN',
    data: freightEscrowPage,
    run: () => settleEndpoints.listFreightEscrows({ page: 1, pageSize: 20, status: 'FROZEN' }),
  },
  {
    name: 'releaseFreight',
    title: 'releaseFreight:POST /settle/freight/release,请求体 + 幂等键透传',
    path: '/settle/freight/release',
    method: 'POST',
    url: '/settle/freight/release',
    body: freightReleaseBody,
    idempotencyKey: FREIGHT_IDEMPOTENCY_KEY,
    data: freightReleaseResult,
    run: () =>
      settleEndpoints.releaseFreight(freightReleaseBody, {
        idempotencyKey: FREIGHT_IDEMPOTENCY_KEY,
      }),
  },
  {
    name: 'listFlows',
    title: 'listFlows:GET /settle/flows,业务类型与月份筛选进入查询串',
    path: '/settle/flows',
    method: 'GET',
    url: '/settle/flows?bizType=PAYROLL&month=2026-01',
    data: settleFlowPage,
    run: () => settleEndpoints.listFlows({ bizType: 'PAYROLL', month: '2026-01' }),
  },
]

describe('settle 端点模块:14 个 operation 一个具名导出函数', () => {
  const exportedFunctions = Object.entries(settleEndpoints)
    .filter(([, value]) => typeof value === 'function')
    .map(([name]) => name)
    .sort()

  it('导出函数数为 14,且与表驱动用例一一对应', () => {
    expect(exportedFunctions).toHaveLength(14)
    expect(new Set(exportedFunctions).size).toBe(14)
    expect(exportedFunctions).toEqual(cases.map((testCase) => testCase.name).sort())
  })

  it('函数名全部由命名派生器给出(未手写映射)', () => {
    const derived = deriveEndpointNames(
      cases.map((testCase) => ({ method: testCase.method, path: testCase.path })),
    )
    expect(derived.map((endpoint) => endpoint.name)).toEqual(cases.map((testCase) => testCase.name))
  })
})

describe('settle 端点:路径 / 方法 / 参数正确 + 返回值经 request() 解包', () => {
  it.each(cases)('$title', async (testCase) => {
    payload = testCase.data

    const result = await testCase.run()

    expect(calls).toHaveLength(1)
    const [call] = calls
    // 契约路径里的 `{param}` 只是类型键:真实地址必须已替换
    expect(call.url).not.toContain('{')
    expect(call.url).toBe(testCase.url)
    expect(call.method?.toUpperCase()).toBe(testCase.method)

    if (testCase.body === undefined) {
      expect(call.data).toBeUndefined()
    } else {
      expect(JSON.parse(call.data ?? 'null')).toEqual(testCase.body)
    }

    // 信封在 request() 内解开:返回的就是 data,不是 Envelope
    expect(result).toEqual(testCase.data)
    expect(result).not.toHaveProperty('code')
  })
})

describe('settle 端点:资金类写操作的幂等键语义', () => {
  const fundCases = cases.filter((testCase) => testCase.idempotencyKey !== undefined)

  it('三条资金类写操作(代付/零工/运费)都显式透传调用方给的幂等键', async () => {
    expect(fundCases.map((testCase) => testCase.name).sort()).toEqual([
      'disburseGig',
      'disbursePayroll',
      'releaseFreight',
    ])

    for (const testCase of fundCases) {
      calls = []
      payload = testCase.data

      await testCase.run()

      expect(calls[0].headers['Idempotency-Key']).toBe(testCase.idempotencyKey)
    }
  })

  it('同一幂等键重复调用时原样透传,端点层不换新键', async () => {
    payload = payrollSubmitResult

    await settleEndpoints.disbursePayroll(payrollDisburseBody, {
      idempotencyKey: PAYROLL_IDEMPOTENCY_KEY,
    })
    await settleEndpoints.disbursePayroll(payrollDisburseBody, {
      idempotencyKey: PAYROLL_IDEMPOTENCY_KEY,
    })

    expect(calls).toHaveLength(2)
    expect(calls[0].headers['Idempotency-Key']).toBe(PAYROLL_IDEMPOTENCY_KEY)
    expect(calls[1].headers['Idempotency-Key']).toBe(PAYROLL_IDEMPOTENCY_KEY)
  })

  it('契约未声明幂等键的写操作不接收该参数(函数元数不含 options)', () => {
    for (const name of ['confirmPayrolls', 'urgeArrearsWarnings', 'createEvidence'] as const) {
      expect(settleEndpoints[name].length).toBeLessThanOrEqual(1)
    }
  })

  it('业务码错误照常上抛,端点层不做第二套错误处理', async () => {
    failure = { code: 3002, message: '收款账户与实名不一致' }

    await expect(
      settleEndpoints.disbursePayroll(payrollDisburseBody, {
        idempotencyKey: PAYROLL_IDEMPOTENCY_KEY,
      }),
    ).rejects.toThrow('收款账户与实名不一致')
  })
})

describe('settle 端点:查询参数缺省', () => {
  it('查询参数缺省时 URL 不带查询串', async () => {
    payload = payrollPage

    await settleEndpoints.listPayrolls()

    expect(calls[0].url).toBe('/settle/payrolls')
  })

  it('监管端流水审计缺省时 URL 不带查询串', async () => {
    payload = settleFlowPage

    await settleEndpoints.listFlows()

    expect(calls[0].url).toBe('/settle/flows')
  })
})