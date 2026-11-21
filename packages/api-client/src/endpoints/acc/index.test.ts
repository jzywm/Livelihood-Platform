import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { deriveEndpointNames } from '../../internal/naming'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as accEndpoints from './index'

/**
 * acc 端点模块(任务 3.1)的表驱动用例:19 个 operation 各一条
 * 「路径 / 方法 / 参数正确 + 返回值经 request() 解包」的断言。
 *
 * 三条口径与 `src/internal/endpoint-usage.test.ts` 一致:
 * - 假 adapter 是传输层既有注入点(`setTransportAdapter`),生产代码不这样做;
 * - 断言假 adapter 收到的 URL / 方法 / 请求体 / 幂等键,再断言函数返回值等于信封里的 `data`
 *   (信封解包只发生在 `request()`,端点函数不自带第二套解包);
 * - 契约路径里的 `{bindingId}` 只是类型键,故每条用例都断言真实 URL 不含 `{`。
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

const captchaVerifyBody: ApiBody<'/acc/captcha/verify', 'post'> = {
  captchaId: 'cap_1',
  offsetX: 137,
}

const registerBody: ApiBody<'/acc/register', 'post'> = {
  mobile: '13800138000',
  role: 'CONSUMER',
  captchaToken: 'ct_1',
}

const nfcRealnameBody: ApiBody<'/acc/realname/nfc', 'post'> = {
  idCard: '130123199001011234',
  faceToken: 'face_1',
}

const loginBody: ApiBody<'/acc/auth/login', 'post'> = {
  mobile: '13800138000',
  captchaToken: 'ct_1',
}

const bindBody: ApiBody<'/acc/wallet/bind', 'post'> = {
  channel: 'WECHAT',
  payeeAccount: '6222021234567890',
}

const replaceBindingBody: ApiBody<'/acc/wallet/bindings/{bindingId}', 'put'> = {
  channel: 'ALIPAY',
  payeeAccount: '6222021234567891',
}

const reconcileBody: ApiBody<'/acc/funds/reconcile', 'post'> = {
  from: '2026-01-01',
  to: '2026-01-31',
}

const accountCloseBody: ApiBody<'/acc/account/close', 'post'> = {
  reason: '不再使用',
}

// ── 响应 data 固定样例:同样取生成物类型,保证解包后的形状与契约一致 ────────────

const captchaChallenge: ApiData<'/acc/captcha', 'get'> = {
  captchaId: 'cap_1',
  type: 'SLIDER',
  expireAt: '2026-01-15T10:35:00Z',
}

const captchaVerifyResult: ApiData<'/acc/captcha/verify', 'post'> = {
  success: true,
  verifyToken: 'ct_2',
}

const registerResult: ApiData<'/acc/register', 'post'> = {
  bizId: 'rz_1',
  authorizeUrl: 'https://open.weixin.qq.com/connect/oauth2/authorize?appid=xxx',
  realNameStatus: 'REALNAMING',
}

const realnameStatusResult: ApiData<'/acc/realname/status', 'get'> = {
  accountId: 'acc_1',
  realNameStatus: 'REALNAMED',
}

const nfcRealnameResult: ApiData<'/acc/realname/nfc', 'post'> = {
  realNameLevel: 'ENHANCED',
}

const sessionView: ApiData<'/acc/auth/login', 'post'> = {
  accessToken: 'mock.short.token',
  tokenType: 'Bearer',
  expiresIn: 900,
  accountId: 'acc_1',
  role: 'CONSUMER',
}

const logoutResult: ApiData<'/acc/auth/logout', 'post'> = { revoked: true }

const account: ApiData<'/acc/me', 'get'> = {
  accountId: 'acc_1',
  role: 'CONSUMER',
  realNameStatus: 'REALNAMED',
  walletStatus: 'ACTIVE',
}

const walletFlowPage: ApiData<'/acc/wallet/flows', 'get'> = {
  list: [],
  total: 0,
  page: 2,
  pageSize: 20,
}

const walletSummary: ApiData<'/acc/wallet/summary', 'get'> = {
  totalIn: '8200.00',
  totalOut: '12.80',
}

/** 导出端点的 200 响应是 xlsx 二进制,`ApiData` 不覆盖非 JSON 内容,故按生成物类型取 string */
const walletFlowsExportFile = 'PK\u0003\u0004xlsx-bytes'

const binding: ApiData<'/acc/wallet/bind', 'post'> = {
  bindingId: 'bnd_1',
  channel: 'WECHAT',
  status: 'BOUND',
  createdAt: '2026-01-15T10:30:00Z',
}

const bindings: ApiData<'/acc/wallet/bindings', 'get'> = [binding]

const unboundResult: ApiData<'/acc/wallet/bindings/{bindingId}', 'delete'> = {
  bindingId: 'bnd_1',
  status: 'UNBOUND',
}

const fundsAuditFlowPage: ApiData<'/acc/funds/audit', 'get'> = {
  list: [],
  total: 0,
  page: 1,
  pageSize: 50,
}

const reconcileResult: ApiData<'/acc/funds/reconcile', 'post'> = {
  reconcileId: 'rec_1',
  status: 'DONE',
  diffCount: 0,
}

const closedAccount: ApiData<'/acc/account/close', 'post'> = {
  accountId: 'acc_1',
  closedAt: '2026-01-15T10:30:00Z',
}

/** 资金类写操作的幂等键:形态取自 `newIdempotencyKey`(`<场景 slug>:<uuid v4>`) */
const BIND_IDEMPOTENCY_KEY = 'acc.bind:11111111-2222-4333-8444-555555555555'
const RECONCILE_IDEMPOTENCY_KEY = 'acc.reconcile:66666666-7777-4888-8999-000000000000'

interface EndpointCase {
  /** 端点函数名;同时用于「19 个导出函数齐备」的断言 */
  readonly name: keyof typeof accEndpoints
  /** 用例标题 */
  readonly title: string
  /** 契约路径(动态段保留 `{param}`),用于核对函数名确实由派生器产出 */
  readonly path: string
  readonly method: 'GET' | 'POST' | 'PUT' | 'DELETE'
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
    name: 'listCaptcha',
    title: 'listCaptcha:GET /acc/captcha,查询参数拼进 URL',
    path: '/acc/captcha',
    method: 'GET',
    url: '/acc/captcha?type=IMAGE',
    data: captchaChallenge,
    run: () => accEndpoints.listCaptcha({ type: 'IMAGE' }),
  },
  {
    name: 'verifyCaptcha',
    title: 'verifyCaptcha:POST /acc/captcha/verify,请求体为校验入参',
    path: '/acc/captcha/verify',
    method: 'POST',
    url: '/acc/captcha/verify',
    body: captchaVerifyBody,
    data: captchaVerifyResult,
    run: () => accEndpoints.verifyCaptcha(captchaVerifyBody),
  },
  {
    name: 'register',
    title: 'register:POST /acc/register,请求体为注册入参',
    path: '/acc/register',
    method: 'POST',
    url: '/acc/register',
    body: registerBody,
    data: registerResult,
    run: () => accEndpoints.register(registerBody),
  },
  {
    name: 'listRealnameStatus',
    title: 'listRealnameStatus:GET /acc/realname/status,必填 bizId 进入查询串',
    path: '/acc/realname/status',
    method: 'GET',
    url: '/acc/realname/status?bizId=rz_1',
    data: realnameStatusResult,
    run: () => accEndpoints.listRealnameStatus({ bizId: 'rz_1' }),
  },
  {
    name: 'createRealnameNfc',
    title: 'createRealnameNfc:POST /acc/realname/nfc,请求体为 NFC 读证入参',
    path: '/acc/realname/nfc',
    method: 'POST',
    url: '/acc/realname/nfc',
    body: nfcRealnameBody,
    data: nfcRealnameResult,
    run: () => accEndpoints.createRealnameNfc(nfcRealnameBody),
  },
  {
    name: 'loginAuth',
    title: 'loginAuth:POST /acc/auth/login,请求体为登录入参',
    path: '/acc/auth/login',
    method: 'POST',
    url: '/acc/auth/login',
    body: loginBody,
    data: sessionView,
    run: () => accEndpoints.loginAuth(loginBody),
  },
  {
    name: 'refreshAuth',
    title: 'refreshAuth:POST /acc/auth/refresh,无请求体(长 token 走 Cookie)',
    path: '/acc/auth/refresh',
    method: 'POST',
    url: '/acc/auth/refresh',
    data: sessionView,
    run: () => accEndpoints.refreshAuth(),
  },
  {
    name: 'logoutAuth',
    title: 'logoutAuth:POST /acc/auth/logout,无请求体',
    path: '/acc/auth/logout',
    method: 'POST',
    url: '/acc/auth/logout',
    data: logoutResult,
    run: () => accEndpoints.logoutAuth(),
  },
  {
    name: 'listMe',
    title: 'listMe:GET /acc/me,无查询参数',
    path: '/acc/me',
    method: 'GET',
    url: '/acc/me',
    data: account,
    run: () => accEndpoints.listMe(),
  },
  {
    name: 'listWalletFlows',
    title: 'listWalletFlows:GET /acc/wallet/flows,分页与类型筛选进入查询串',
    path: '/acc/wallet/flows',
    method: 'GET',
    url: '/acc/wallet/flows?page=2&pageSize=20&type=PAYROLL',
    data: walletFlowPage,
    run: () => accEndpoints.listWalletFlows({ page: 2, pageSize: 20, type: 'PAYROLL' }),
  },
  {
    name: 'listWalletSummary',
    title: 'listWalletSummary:GET /acc/wallet/summary,无查询参数',
    path: '/acc/wallet/summary',
    method: 'GET',
    url: '/acc/wallet/summary',
    data: walletSummary,
    run: () => accEndpoints.listWalletSummary(),
  },
  {
    name: 'listWalletFlowsExport',
    title: 'listWalletFlowsExport:GET /acc/wallet/flows/export,筛选条件进入查询串',
    path: '/acc/wallet/flows/export',
    method: 'GET',
    url: '/acc/wallet/flows/export?type=OTHER&from=2026-01-01&to=2026-01-31',
    data: walletFlowsExportFile,
    run: () =>
      accEndpoints.listWalletFlowsExport({ type: 'OTHER', from: '2026-01-01', to: '2026-01-31' }),
  },
  {
    name: 'bindWallet',
    title: 'bindWallet:POST /acc/wallet/bind,请求体 + 幂等键透传',
    path: '/acc/wallet/bind',
    method: 'POST',
    url: '/acc/wallet/bind',
    body: bindBody,
    idempotencyKey: BIND_IDEMPOTENCY_KEY,
    data: binding,
    run: () => accEndpoints.bindWallet(bindBody, { idempotencyKey: BIND_IDEMPOTENCY_KEY }),
  },
  {
    name: 'listWalletBindings',
    title: 'listWalletBindings:GET /acc/wallet/bindings,无查询参数',
    path: '/acc/wallet/bindings',
    method: 'GET',
    url: '/acc/wallet/bindings',
    data: bindings,
    run: () => accEndpoints.listWalletBindings(),
  },
  {
    name: 'updateWalletBindings',
    title: 'updateWalletBindings:PUT /acc/wallet/bindings/{bindingId},路径参数替换 + 幂等键透传',
    path: '/acc/wallet/bindings/{bindingId}',
    method: 'PUT',
    url: '/acc/wallet/bindings/bnd_1',
    body: replaceBindingBody,
    idempotencyKey: BIND_IDEMPOTENCY_KEY,
    data: binding,
    run: () =>
      accEndpoints.updateWalletBindings('bnd_1', replaceBindingBody, {
        idempotencyKey: BIND_IDEMPOTENCY_KEY,
      }),
  },
  {
    name: 'removeWalletBindings',
    title: 'removeWalletBindings:DELETE /acc/wallet/bindings/{bindingId},路径参数替换',
    path: '/acc/wallet/bindings/{bindingId}',
    method: 'DELETE',
    url: '/acc/wallet/bindings/bnd_1',
    data: unboundResult,
    run: () => accEndpoints.removeWalletBindings('bnd_1'),
  },
  {
    name: 'listFundsAudit',
    title: 'listFundsAudit:GET /acc/funds/audit,分页与对账状态进入查询串',
    path: '/acc/funds/audit',
    method: 'GET',
    url: '/acc/funds/audit?page=1&pageSize=50&reconcileStatus=DIFF',
    data: fundsAuditFlowPage,
    run: () => accEndpoints.listFundsAudit({ page: 1, pageSize: 50, reconcileStatus: 'DIFF' }),
  },
  {
    name: 'reconcileFunds',
    title: 'reconcileFunds:POST /acc/funds/reconcile,请求体 + 幂等键透传',
    path: '/acc/funds/reconcile',
    method: 'POST',
    url: '/acc/funds/reconcile',
    body: reconcileBody,
    idempotencyKey: RECONCILE_IDEMPOTENCY_KEY,
    data: reconcileResult,
    run: () =>
      accEndpoints.reconcileFunds(reconcileBody, { idempotencyKey: RECONCILE_IDEMPOTENCY_KEY }),
  },
  {
    name: 'closeAccount',
    title: 'closeAccount:POST /acc/account/close,请求体为注销入参',
    path: '/acc/account/close',
    method: 'POST',
    url: '/acc/account/close',
    body: accountCloseBody,
    data: closedAccount,
    run: () => accEndpoints.closeAccount(accountCloseBody),
  },
]

describe('acc 端点模块:19 个 operation 一个具名导出函数', () => {
  const exportedFunctions = Object.entries(accEndpoints)
    .filter(([, value]) => typeof value === 'function')
    .map(([name]) => name)
    .sort()

  it('导出函数数为 19,且与表驱动用例一一对应', () => {
    expect(exportedFunctions).toHaveLength(19)
    expect(new Set(exportedFunctions).size).toBe(19)
    expect(exportedFunctions).toEqual(cases.map((testCase) => testCase.name).sort())
  })

  it('函数名全部由命名派生器给出(未手写映射)', () => {
    const derived = deriveEndpointNames(
      cases.map((testCase) => ({ method: testCase.method, path: testCase.path })),
    )
    expect(derived.map((endpoint) => endpoint.name)).toEqual(cases.map((testCase) => testCase.name))
  })
})

describe('acc 端点:路径 / 方法 / 参数正确 + 返回值经 request() 解包', () => {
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

    if (testCase.idempotencyKey !== undefined) {
      expect(call.headers['Idempotency-Key']).toBe(testCase.idempotencyKey)
    }

    // 信封在 request() 内解开:返回的就是 data,不是 Envelope
    expect(result).toEqual(testCase.data)
    expect(result).not.toHaveProperty('code')
  })
})

describe('acc 端点:资金类写操作的幂等键语义', () => {
  it('同一幂等键重复调用时原样透传,端点层不换新键', async () => {
    payload = binding

    await accEndpoints.bindWallet(bindBody, { idempotencyKey: BIND_IDEMPOTENCY_KEY })
    await accEndpoints.bindWallet(bindBody, { idempotencyKey: BIND_IDEMPOTENCY_KEY })

    expect(calls).toHaveLength(2)
    expect(calls[0].headers['Idempotency-Key']).toBe(BIND_IDEMPOTENCY_KEY)
    expect(calls[1].headers['Idempotency-Key']).toBe(BIND_IDEMPOTENCY_KEY)
  })

  it('业务码错误照常上抛,端点层不做第二套错误处理', async () => {
    failure = { code: 3002, message: '实名不匹配' }

    await expect(
      accEndpoints.bindWallet(bindBody, { idempotencyKey: BIND_IDEMPOTENCY_KEY }),
    ).rejects.toThrow('实名不匹配')
  })

  it('查询参数缺省时 URL 不带查询串', async () => {
    payload = walletFlowPage

    await accEndpoints.listWalletFlows()

    expect(calls[0].url).toBe('/acc/wallet/flows')
  })
})