/**
 * 联调通道的**运行时**证据(openspec/changes/add-frontend-api-layer 任务 5.2)。
 *
 * 类型级自证(`MockData<…>` 注解 → `pnpm typecheck`)只证明「形状写对了」;
 * 本文件把同一批 handler 放进 `msw/node` 的 `setupServer`,用真实请求跑一遍,
 * 断言响应确实是 `{ code: 0, data: … }` 且分页字段齐备 —— 这才是「结构合法」的运行期证据。
 *
 * 覆盖:
 * - 9 个无后端服务的**全部 63 个 GET 端点**(列表断言分页结构 / 其余断言单实体非空);
 * - 每个服务至少一个「详情/单实体」的关键字段断言;
 * - `empty` / `error` / `slow` 三态;
 * - `fallback` 兜底(未注册端点返 5000,且不会漏到网络);
 * - 关键写端点的成功与业务错误(`dash/coupons/claim`、`trade/orders`)。
 *
 * 只跑在 Node 侧(`setupServer`),不用 `setupWorker`、不碰 jsdom 的 Service Worker。
 */
/* eslint-disable no-restricted-globals -- mocks 自身的 Node 侧测试,必须用原始传输驱动 handler */
/*
 * 上面这条豁免为什么必要、以及它的边界:
 *
 * `no-restricted-globals`(禁止页面直接用 fetch/XMLHttpRequest)守的是「页面必须走
 * @minsheng/api-client 的唯一请求通道」。本文件不是页面,而是 mocks 自身的测试:
 * handler 的职责就是拦截真实 HTTP,只有用原始传输(fetch)驱动,才能验证
 * 「请求确实被拦住、响应确实是契约形状、信封里 code === 0」。页面代码不受本豁免影响。
 * 若评审认为该豁免不可接受,替代方案是把本文件改成经 `request()` 驱动(但那样只能看到
 * 解包后的 data,`code/traceId/timestamp` 这些信封字段就无法直接断言了)。
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { setupServer } from 'msw/node'
import type { acc, civic, cred, dash, delivery, emp, prod, settle, ticket, trade, trace } from '@minsheng/api-client'
import { apiBaseUrl } from '../env'
import { setMockScenario } from '../scenario'
import type { MockEnvelope } from '../envelope'
import type { MockData } from '../types'
import type { MockPageSlice } from '../paging'
import { handlers } from './index'

/**
 * 请求基址:与传输层同源口径 —— 配了 `VITE_API_BASE_URL` 就用它(handler 模式串是绝对地址),
 * 没配就用一个本地 origin(handler 模式串是 `*` 前缀,匹配任意 origin)。
 * 两种情况都由 MSW 拦截,不会真的出网(`onUnhandledRequest: 'error'` 会把漏网请求直接判错)。
 */
const ORIGIN = apiBaseUrl === '' ? 'http://localhost:5173' : apiBaseUrl

const server = setupServer(...handlers)

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
})

afterEach(() => {
  setMockScenario(null)
  vi.restoreAllMocks()
})

afterAll(() => {
  server.close()
})

interface MockCall<T> {
  readonly status: number
  readonly body: MockEnvelope<T>
}

interface RawResponse {
  readonly status: number
  readonly text: string
}

/**
 * 原始 HTTP 调用:优先用 `fetch`(msw/node 的 FetchInterceptor);
 * jsdom 环境不保证注入 `fetch`,缺失时退回 `XMLHttpRequest`(msw/node 同样会拦截)。
 * 两条路径都由 MSW 接管,不会有真实网络请求。
 */
const sendRaw = async (url: string, init: RequestInit): Promise<RawResponse> => {
  if (typeof fetch === 'function') {
    const response = await fetch(url, init)
    return { status: response.status, text: await response.text() }
  }
  return await new Promise<RawResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(init.method ?? 'GET', url, true)
    const headers = (init.headers ?? {}) as Record<string, string>
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText })
    xhr.onerror = () => reject(new Error(`请求失败(既无 fetch 也无法用 XHR):${url}`))
    xhr.send(typeof init.body === 'string' ? init.body : null)
  })
}

const call = async <T>(path: string, init: RequestInit = {}): Promise<MockCall<T>> => {
  const raw = await sendRaw(`${ORIGIN}${path}`, init)
  return { status: raw.status, body: JSON.parse(raw.text) as MockEnvelope<T> }
}

const postJson = async <T>(path: string, payload: unknown): Promise<MockCall<T>> =>
  call<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })

/** 列表端点:分页结构必须齐备(list/total/page/pageSize,来自契约 PageResult) */
const expectPage = (result: MockCall<MockPageSlice<unknown>>): void => {
  expect(result.status).toBe(200)
  expect(result.body.code).toBe(0)
  const data = result.body.data
  expect(data).not.toBeNull()
  expect(Array.isArray(data?.list)).toBe(true)
  expect(typeof data?.total).toBe('number')
  expect(typeof data?.page).toBe('number')
  expect(typeof data?.pageSize).toBe('number')
}

// ── 9 个服务的全部 GET 端点(63 个,与契约逐条对齐)───────────────────────────

/** 分页列表端点(响应为 PageResult 派生结构) */
const LIST_PATHS: readonly string[] = [
  '/settle/payrolls',
  '/settle/payrolls/mine',
  '/settle/arrears/warnings',
  '/settle/splits',
  '/settle/gig/dues',
  '/settle/freight/escrows',
  '/settle/flows',
  '/cred/merchants',
  '/cred/merchants/audit',
  '/cred/redblack',
  '/emp/employments',
  '/emp/attendance',
  '/emp/reviews',
  '/emp/jobs',
  '/ticket/tickets/mine',
  '/ticket/tickets/pending',
  '/ticket/tickets/audit',
  '/trace/suppliers',
  '/trace/batches',
  '/trace/anomalies',
  '/trace/inspection',
  '/trace/lives',
  '/prod/items',
  '/prod/items/mine',
  '/prod/items/recommended',
  '/prod/favorites',
  '/trade/orders',
  '/trade/home-services',
  '/dash/alerts',
  '/dash/rating',
  '/dash/coupons/mine',
  '/delivery/orders',
  '/delivery/orders/merchant',
  '/delivery/rider/tasks',
  '/delivery/ops/orders',
  '/delivery/ops/alerts',
  '/delivery/ops/riders',
]

/** 单实体端点(详情 / 汇总 / 扫码等,响应为对象) */
const SINGLE_PATHS: readonly string[] = [
  '/settle/payrolls/pay_8f7e6d5c4b3a',
  '/cred/merchants/mer_202601001',
  '/cred/merchants/mer_202601001/price',
  '/cred/persons/per_20260801001',
  '/cred/scores/mer_202601001',
  '/cred/score/mine',
  '/emp/labor-credit/emp_20260801001',
  '/emp/labor-credit/mine',
  '/ticket/tickets/tkt_20260115001',
  '/trace/suppliers/sup_202601001',
  '/trace/scan/TRC20260115001',
  '/prod/items/item_20260115001',
  '/prod/suppliers/sup_202601001',
  '/trade/orders/order_20260115001',
  '/trade/disputes/dsp_20260115001',
  '/dash/fees',
  '/delivery/orders/dord_20260115001',
  '/delivery/orders/dord_20260115001/track',
  '/delivery/orders/dord_20260115001/rider-location',
  '/delivery/orders/dord_20260114002/refund',
  '/delivery/rider/orders/dord_20260115001',
  '/delivery/rider/profile',
  '/delivery/ops/overview',
  '/delivery/ops/riders/candidates',
  '/delivery/ops/riders/rider_202601001',
  '/delivery/ops/riders/locations',
]

describe('联调 handler:9 个无后端服务的查询端点', () => {
  it.each(LIST_PATHS)('列表端点 %s 返回结构合法的分页数据', async (path) => {
    expectPage(await call<MockPageSlice<unknown>>(path))
  })

  it.each(SINGLE_PATHS)('单实体端点 %s 返回 code=0 且有数据', async (path) => {
    const result = await call<Record<string, unknown>>(path)
    expect(result.status).toBe(200)
    expect(result.body.code).toBe(0)
    expect(result.body.data).not.toBeNull()
    expect(typeof result.body.data).toBe('object')
  })

  it('包络字段齐备(code / message / traceId / timestamp)', async () => {
    const { body } = await call<MockPageSlice<unknown>>('/settle/payrolls')
    expect(body.code).toBe(0)
    expect(typeof body.message).toBe('string')
    expect(typeof body.traceId).toBe('string')
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false)
  })
})

describe('联调 handler:每个服务的详情关键字段', () => {
  it('settle 代付详情含考勤摘要与存证哈希', async () => {
    const { body } = await call<MockData<settle.ContractPaths, '/settle/payrolls/{payrollId}', 'get'>>(
      '/settle/payrolls/pay_8f7e6d5c4b3a',
    )
    expect(body.data?.payrollId).toBe('pay_8f7e6d5c4b3a')
    expect(body.data?.attendance?.checked).toBe(true)
    expect(body.data?.evidenceHash).toBeTruthy()
  })

  it('cred 商户详情返回档案主体与报价单', async () => {
    const { body } = await call<
      MockData<cred.ContractPaths, '/cred/merchants/{merchantId}', 'get'>
    >('/cred/merchants/mer_202601001')
    expect(body.data?.archive?.merchantId).toBe('mer_202601001')
    expect(body.data?.priceList?.version).toBeGreaterThan(0)
  })

  it('emp 劳务信用返回评分与维度', async () => {
    const { body } = await call<
      MockData<emp.ContractPaths, '/emp/labor-credit/{subjectId}', 'get'>
    >('/emp/labor-credit/emp_20260801001')
    expect(body.data?.subjectId).toBe('emp_20260801001')
    expect(Array.isArray(body.data?.dims)).toBe(true)
  })

  it('ticket 工单详情返回时间线', async () => {
    const { body } = await call<MockData<ticket.ContractPaths, '/ticket/tickets/{ticketId}', 'get'>>(
      '/ticket/tickets/tkt_20260115001',
    )
    expect(body.data?.ticketId).toBe('tkt_20260115001')
    expect(Array.isArray(body.data?.timeline)).toBe(true)
  })

  it('trace 供应商信用详情返回维度与扣分', async () => {
    const { body } = await call<
      MockData<trace.ContractPaths, '/trace/suppliers/{supplierId}', 'get'>
    >('/trace/suppliers/sup_202601001')
    expect(body.data?.supplierId).toBe('sup_202601001')
    expect(Array.isArray(body.data?.dims)).toBe(true)
  })

  it('prod 商品详情返回商品与供应商档案', async () => {
    const { body } = await call<MockData<prod.ContractPaths, '/prod/items/{itemId}', 'get'>>(
      '/prod/items/item_20260115001',
    )
    expect(body.data?.item?.itemId).toBe('item_20260115001')
    expect(body.data?.supplierProfile?.supplierId).toBe('sup_202601001')
  })

  it('trade 订单详情返回订单、托管与分账', async () => {
    const { body } = await call<MockData<trade.ContractPaths, '/trade/orders/{orderId}', 'get'>>(
      '/trade/orders/order_20260115001',
    )
    expect(body.data?.order?.orderId).toBe('order_20260115001')
    expect(body.data?.escrow?.status).toBeTruthy()
  })

  it('dash 费用口径返回分档与规则(dash 契约无详情端点,以单实体读取代之)', async () => {
    const { body } = await call<MockData<dash.ContractPaths, '/dash/fees', 'get'>>('/dash/fees')
    expect(Array.isArray(body.data?.items)).toBe(true)
    expect(typeof body.data?.rules).toBe('string')
  })

  it('delivery 配送详情返回时间线', async () => {
    const { body } = await call<MockData<delivery.ContractPaths, '/delivery/orders/{orderId}', 'get'>>(
      '/delivery/orders/dord_20260115001',
    )
    expect(body.data?.orderId).toBe('dord_20260115001')
    expect(Array.isArray(body.data?.timeline)).toBe(true)
  })
})

describe('联调 handler:详情的错误分支与分页参数', () => {
  it('不存在的代付单返回 3006', async () => {
    const { body } = await call<never>('/settle/payrolls/pay_not_exist')
    expect(body.code).toBe(3006)
    expect(body.data).toBeNull()
  })

  it('pageSize 生效且越界页返回空 list', async () => {
    const second = await call<MockPageSlice<unknown>>('/settle/payrolls?page=2&pageSize=1')
    expectPage(second)
    expect(second.body.data?.list).toHaveLength(1)
    expect(second.body.data?.page).toBe(2)
    expect(second.body.data?.pageSize).toBe(1)

    const beyond = await call<MockPageSlice<unknown>>('/settle/payrolls?page=9')
    expectPage(beyond)
    expect(beyond.body.data?.list).toHaveLength(0)
    expect(beyond.body.data?.total).toBe(2)
  })
})

describe('联调 handler:四态场景', () => {
  it('empty:分页列表清空且 total 为 0', async () => {
    setMockScenario('empty')
    const result = await call<MockPageSlice<unknown>>('/settle/payrolls')
    expectPage(result)
    expect(result.body.data?.list).toHaveLength(0)
    expect(result.body.data?.total).toBe(0)
  })

  it('empty:非分页集合也清空', async () => {
    setMockScenario('empty')
    const { body } = await call<MockData<delivery.ContractPaths, '/delivery/ops/riders/candidates', 'get'>>(
      '/delivery/ops/riders/candidates',
    )
    expect(body.code).toBe(0)
    expect(body.data?.riders).toHaveLength(0)
  })

  it('error:返回 5000 且 data 为 null', async () => {
    setMockScenario('error')
    const { body } = await call<never>('/cred/merchants')
    expect(body.code).toBe(5000)
    expect(body.data).toBeNull()
  })

  it('slow:响应延后 settle(加载中态)', async () => {
    setMockScenario('slow')
    let settled = false
    const pending = call<MockPageSlice<unknown>>('/settle/payrolls').then((result) => {
      settled = true
      return result
    })

    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(settled).toBe(false)

    const result = await pending
    expectPage(result)
  })
})

describe('联调 handler:兜底与关键写场景', () => {
  it('未注册的端点由 fallback 返回 5000,且不出网', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { status, body } = await call<never>('/settle/not-registered-yet')
    expect(status).toBe(200)
    expect(body.code).toBe(5000)
    expect(warn).toHaveBeenCalledOnce()
  })

  it('领券成功返回券码与有效期', async () => {
    const { body } = await postJson<MockData<dash.ContractPaths, '/dash/coupons/claim', 'post'>>(
      '/dash/coupons/claim',
      { batchId: 'batch_202601' },
    )
    expect(body.code).toBe(0)
    expect(typeof body.data?.couponId).toBe('string')
    expect(typeof body.data?.couponCode).toBe('string')
  })

  it('领券批次已领完返回 3007', async () => {
    const { body } = await postJson<never>('/dash/coupons/claim', { batchId: 'batch_depleted' })
    expect(body.code).toBe(3007)
  })

  it('下单数量超限返回 1003', async () => {
    const { body } = await postJson<never>('/trade/orders', { itemId: 'item_20260115001', qty: 100 })
    expect(body.code).toBe(1003)
  })
})

/**
 * acc 登录三接口的联调骨架(openspec 变更 add-frontend-home-first-screen 任务 2.3)。
 *
 * 断言的是「无后端时登录闭环可走通」的两条前提:
 * 1. 结构合法:形状由 `MockData<…>` 在 typecheck 阶段自证,这里再按契约字段逐项断言;
 * 2. 闭环可判定:固定答案能换到 verifyToken,错误答案 `success=false`(HTTP 200 非错误),
 *    无效票据登录 401 + 2001 —— 页面的三条失败支线因此可在本地被真实触发。
 * 联调通道并非真实后端:`error` 场景统一 5000 的兜底另有一条用例覆盖。
 */
describe('联调 handler:acc 登录三接口(任务 2.3)', () => {
  it('ACC-01 取图形验证码返回 captchaId、图片与过期时间', async () => {
    const { status, body } = await call<MockData<acc.ContractPaths, '/acc/captcha', 'get'>>(
      '/acc/captcha?type=IMAGE',
    )
    expect(status).toBe(200)
    expect(body.code).toBe(0)
    expect(body.data?.type).toBe('IMAGE')
    expect(typeof body.data?.captchaId).toBe('string')
    expect(body.data?.backgroundImage?.startsWith('data:image/')).toBe(true)
    expect(Number.isNaN(Date.parse(body.data?.expireAt ?? ''))).toBe(false)
  })

  it('ACC-02 答案正确时下发 verifyToken,答案错误时 success=false 且不下发', async () => {
    const passed = await postJson<MockData<acc.ContractPaths, '/acc/captcha/verify', 'post'>>(
      '/acc/captcha/verify',
      { captchaId: 'cap_mock_0001', code: '1234' },
    )
    expect(passed.body.code).toBe(0)
    expect(passed.body.data?.success).toBe(true)
    expect(typeof passed.body.data?.verifyToken).toBe('string')

    const rejected = await postJson<MockData<acc.ContractPaths, '/acc/captcha/verify', 'post'>>(
      '/acc/captcha/verify',
      { captchaId: 'cap_mock_0001', code: '0000' },
    )
    // 校验未通过是业务结果而不是 HTTP 错误:信封仍为 code=0
    expect(rejected.body.code).toBe(0)
    expect(rejected.body.data?.success).toBe(false)
    expect(rejected.body.data?.verifyToken ?? null).toBeNull()
  })

  it('ACC-06 凭 verifyToken 登录返回会话字段,无效票据返回 2001', async () => {
    const passed = await postJson<MockData<acc.ContractPaths, '/acc/auth/login', 'post'>>(
      '/acc/auth/login',
      { mobile: '13800138000', captchaToken: 'ct_mock_0001' },
    )
    expect(passed.body.code).toBe(0)
    expect(typeof passed.body.data?.accessToken).toBe('string')
    expect(passed.body.data?.tokenType).toBe('Bearer')
    expect(passed.body.data?.accountId).toBe('acc_1001')
    expect(passed.body.data?.role).toBe('CONSUMER')

    const rejected = await postJson<never>('/acc/auth/login', {
      mobile: '13800138000',
      captchaToken: 'ct_invalid',
    })
    expect(rejected.body.code).toBe(2001)
    expect(rejected.body.data).toBeNull()
  })

  it('error 场景下 acc 登录三接口均返回 5000(页面错误态可验证)', async () => {
    setMockScenario('error')

    const captcha = await call<never>('/acc/captcha?type=IMAGE')
    expect(captcha.body.code).toBe(5000)

    const verify = await postJson<never>('/acc/captcha/verify', {
      captchaId: 'cap_mock_0001',
      code: '1234',
    })
    expect(verify.body.code).toBe(5000)

    const login = await postJson<never>('/acc/auth/login', {
      mobile: '13800138000',
      captchaToken: 'ct_mock_0001',
    })
    expect(login.body.code).toBe(5000)
  })
})

// ── add-shared-page-kit 任务 3.5:联调数据的契约参数运行期断言 ─────────────────
//
// 与上面「端点结构合法」的用例互补:这里验证 handler 真的读懂了
// `keyword/category/minScore/page`、`type/listType`、`merchantId` ——
// 而不是忽略参数返回固定数据(design.md D4)。全部经 `msw/node` 发真实请求;
// 场景开关由 afterEach 统一复位,不会泄漏到后续用例。

type CredMerchantItem = NonNullable<
  MockData<cred.ContractPaths, '/cred/merchants', 'get'>['list']
>[number]
type RedBlackListItem = NonNullable<
  MockData<cred.ContractPaths, '/cred/redblack', 'get'>['list']
>[number]
type CivicPostItem = NonNullable<MockData<civic.ContractPaths, '/civic/posts', 'get'>['list']>[number]

describe('联调 handler:cred 列表按契约参数过滤(任务 3.1)', () => {
  it('keyword 按名称包含过滤,total 为过滤后总数', async () => {
    const result = await call<MockPageSlice<CredMerchantItem>>(
      `/cred/merchants?keyword=${encodeURIComponent('农')}`,
    )
    expectPage(result)
    expect(result.body.data?.total).toBe(3)
    expect(result.body.data?.list).toHaveLength(3)
    expect(result.body.data?.list?.every((item) => item.name.includes('农'))).toBe(true)
  })

  it('category 等值过滤,与全量请求返回不同的 list 与 total', async () => {
    const all = await call<MockPageSlice<CredMerchantItem>>('/cred/merchants?pageSize=100')
    expectPage(all)
    expect(all.body.data?.total).toBe(14)

    const result = await call<MockPageSlice<CredMerchantItem>>(
      `/cred/merchants?category=${encodeURIComponent('生鲜')}`,
    )
    expectPage(result)
    expect(result.body.data?.total).toBe(3)
    expect(result.body.data?.total).not.toBe(all.body.data?.total)
    expect(new Set(result.body.data?.list?.map((item) => item.category) ?? [])).toEqual(
      new Set(['生鲜']),
    )
  })

  it('minScore 为分数下限:85 边界包含、84 不包含', async () => {
    const result = await call<MockPageSlice<CredMerchantItem>>('/cred/merchants?minScore=85&pageSize=100')
    expectPage(result)
    expect(result.body.data?.total).toBe(6)
    expect(result.body.data?.list?.every((item) => item.creditScore >= 85)).toBe(true)
    expect(result.body.data?.list?.some((item) => item.creditScore === 85)).toBe(true)
    expect(result.body.data?.list?.some((item) => item.creditScore === 84)).toBe(false)
  })

  it('筛选与分页叠加:total 是过滤后总数,分页只切当前页', async () => {
    const result = await call<MockPageSlice<CredMerchantItem>>(
      `/cred/merchants?category=${encodeURIComponent('餐饮')}&page=2&pageSize=1`,
    )
    expectPage(result)
    expect(result.body.data?.total).toBe(3)
    expect(result.body.data?.list).toHaveLength(1)
    expect(result.body.data?.page).toBe(2)
    expect(result.body.data?.pageSize).toBe(1)
    expect(result.body.data?.list?.[0]?.category).toBe('餐饮')
  })

  it('empty 场景下筛选结果仍为空 list 且 total=0', async () => {
    setMockScenario('empty')
    const result = await call<MockPageSlice<CredMerchantItem>>('/cred/merchants?keyword=农&minScore=85')
    expectPage(result)
    expect(result.body.data?.list).toHaveLength(0)
    expect(result.body.data?.total).toBe(0)
  })
})

describe('联调 handler:cred 详情覆盖列表里的每个 merchantId(任务 3.2)', () => {
  it('列表前两条 id 的详情均 200,名称与分数与列表一致', async () => {
    const list = await call<MockPageSlice<CredMerchantItem>>('/cred/merchants?page=1&pageSize=2')
    const firstTwo = list.body.data?.list ?? []
    expect(firstTwo).toHaveLength(2)

    for (const item of firstTwo) {
      const detail = await call<MockData<cred.ContractPaths, '/cred/merchants/{merchantId}', 'get'>>(
        `/cred/merchants/${item.merchantId}`,
      )
      expect(detail.status).toBe(200)
      expect(detail.body.code).toBe(0)
      expect(detail.body.data?.archive?.merchantId).toBe(item.merchantId)
      expect(detail.body.data?.archive?.name).toBe(item.name)
      expect(detail.body.data?.archive?.creditScore).toBe(item.creditScore)
      // 契约声明的四块形状必须齐备(S-02 一店一档)
      expect(detail.body.data?.priceList?.version).toBeGreaterThan(0)
      expect(detail.body.data?.commitment?.status).toBe('COMMITTED')
      expect(typeof detail.body.data?.ageGate?.restricted).toBe('boolean')
    }
  })

  it('未知 id 才返回 3006', async () => {
    const { status, body } = await call<never>('/cred/merchants/mer_not_exist')
    expect(status).toBe(200)
    expect(body.code).toBe(3006)
    expect(body.data).toBeNull()
  })
})

describe('联调 handler:红黑榜按 type/listType 过滤(任务 3.3)', () => {
  it('type=MERCHANT&listType=BLACK 只返回黑榜商户', async () => {
    const result = await call<MockPageSlice<RedBlackListItem>>(
      '/cred/redblack?type=MERCHANT&listType=BLACK&pageSize=100',
    )
    expectPage(result)
    expect(result.body.data?.total).toBe(3)
    expect(result.body.data?.list).toHaveLength(3)
    for (const item of result.body.data?.list ?? []) {
      expect(item.subjectType).toBe('MERCHANT')
      expect(item.listType).toBe('BLACK')
      expect(item.score).toBeLessThan(60)
    }
  })

  it('listType=RED 的条目分数均 ≥85,type 过滤不混入其他主体', async () => {
    const red = await call<MockPageSlice<RedBlackListItem>>('/cred/redblack?listType=RED&pageSize=100')
    expectPage(red)
    expect(red.body.data?.total).toBe(8)
    expect((red.body.data?.list ?? []).every((item) => item.listType === 'RED')).toBe(true)
    expect((red.body.data?.list ?? []).every((item) => item.score >= 85)).toBe(true)

    const persons = await call<MockPageSlice<RedBlackListItem>>('/cred/redblack?type=PERSON&pageSize=100')
    expectPage(persons)
    expect(persons.body.data?.total).toBe(2)
    expect((persons.body.data?.list ?? []).every((item) => item.subjectType === 'PERSON')).toBe(true)
  })

  it('empty 场景下红黑榜返回空 list 与 total=0', async () => {
    setMockScenario('empty')
    const result = await call<MockPageSlice<RedBlackListItem>>('/cred/redblack?type=MERCHANT')
    expectPage(result)
    expect(result.body.data?.list).toHaveLength(0)
    expect(result.body.data?.total).toBe(0)
  })
})

describe('联调 handler:civic 动态流(任务 3.4 / P-22)', () => {
  it('按 merchantId 返回该店已发布动态,分页字段齐备', async () => {
    const result = await call<MockPageSlice<CivicPostItem>>(
      '/civic/posts?merchantId=mer_202601001&pageSize=100',
    )
    expectPage(result)
    expect(result.body.data?.total).toBe(2)
    expect(result.body.data?.list).toHaveLength(2)
    for (const post of result.body.data?.list ?? []) {
      expect(post.merchantId).toBe('mer_202601001')
      expect(post.status).toBe('PUBLISHED')
    }
  })

  it('不传 merchantId 返回首页动态流,审核中/已拦截的动态不展示', async () => {
    const result = await call<MockPageSlice<CivicPostItem>>('/civic/posts?pageSize=100')
    expectPage(result)
    expect(result.body.data?.total).toBe(5)
    expect([...new Set((result.body.data?.list ?? []).map((post) => post.status))]).toEqual([
      'PUBLISHED',
    ])
    expect((result.body.data?.list ?? []).some((post) => post.postId === 'mpost_20260115003')).toBe(
      false,
    )
    expect((result.body.data?.list ?? []).some((post) => post.postId === 'mpost_20260114004')).toBe(
      false,
    )
  })

  it('mediaKeys 只回 OSS 对象键,不拼可访问地址', async () => {
    const result = await call<MockPageSlice<CivicPostItem>>(
      '/civic/posts?merchantId=mer_202601001&pageSize=100',
    )
    const keys = (result.body.data?.list ?? []).flatMap((post) => post.mediaKeys ?? [])
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      expect(key.startsWith('civic/')).toBe(true)
      expect(key.includes('://')).toBe(false)
    }
  })

  it('分页参数生效:pageSize 切页、越界页为空且 total 不变', async () => {
    const first = await call<MockPageSlice<CivicPostItem>>('/civic/posts?page=1&pageSize=2')
    expectPage(first)
    expect(first.body.data?.list).toHaveLength(2)
    expect(first.body.data?.total).toBe(5)

    const third = await call<MockPageSlice<CivicPostItem>>('/civic/posts?page=3&pageSize=2')
    expectPage(third)
    expect(third.body.data?.list).toHaveLength(1)
    expect(third.body.data?.total).toBe(5)

    const beyond = await call<MockPageSlice<CivicPostItem>>('/civic/posts?page=9&pageSize=2')
    expectPage(beyond)
    expect(beyond.body.data?.list).toHaveLength(0)
    expect(beyond.body.data?.total).toBe(5)
  })

  it('empty 场景返回空 list 与 total=0', async () => {
    setMockScenario('empty')
    const result = await call<MockPageSlice<CivicPostItem>>('/civic/posts?merchantId=mer_202601001')
    expectPage(result)
    expect(result.body.data?.list).toHaveLength(0)
    expect(result.body.data?.total).toBe(0)
  })

  it('error 场景返回 5000 且 data 为 null', async () => {
    setMockScenario('error')
    const { body } = await call<never>('/civic/posts')
    expect(body.code).toBe(5000)
    expect(body.data).toBeNull()
  })

  it('slow 场景响应延后(加载中态可验证)', async () => {
    setMockScenario('slow')
    let settled = false
    const pending = call<MockPageSlice<CivicPostItem>>('/civic/posts').then((result) => {
      settled = true
      return result
    })

    await new Promise((resolve) => setTimeout(resolve, 120))
    expect(settled).toBe(false)

    const result = await pending
    expectPage(result)
  })
})