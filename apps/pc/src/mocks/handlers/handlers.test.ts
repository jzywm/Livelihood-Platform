/**
 * 联调通道的**运行时**证据(openspec/changes/add-frontend-api-layer 任务 5.2)。
 *
 * 类型级自证(`MockData<…>` 注解 → `pnpm typecheck`)只证明「形状写对了」;
 * 本文件把同一批 handler 放进 `msw/node` 的 `setupServer`,用真实请求跑一遍,
 * 断言响应确实是 `{ code: 0, data: … }` 且分页字段齐备 —— 这才是「结构合法」的运行期证据。
 *
 * 覆盖:
 * - 9 个无后端服务的**全部 64 个 GET 端点**(列表断言分页结构 / 其余断言单实体非空);
 * - 每个服务至少一个「详情/单实体」的关键字段断言;
 * - 商品规格列表 `/prod/items/{itemId}/skus`(G2 补齐):售罄 / 可售两类与 3006 分支;
 * - `empty` / `error` / `slow` 三态;
 * - `fallback` 兜底(未注册端点返 5000,且不会漏到网络);
 * - 关键写端点的成功与业务错误(`dash/coupons/claim`、`trade/orders`);
 * - `acc` 角色按手机号切换与 `GET /acc/me`(七字段、无 `merchantId`、未登录 401 语义)
 *   (openspec 变更 `unblock-pc-crawl-and-fix-category-filter` 任务 3.1 / 3.2)。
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
import type { HttpHandler } from 'msw'
import type {
  acc,
  assist,
  civic,
  cred,
  dash,
  delivery,
  emp,
  prod,
  profile,
  settle,
  ticket,
  trade,
  trace,
} from '@minsheng/api-client'
import { clearSession, setSession } from '@minsheng/shared'
import { apiBaseUrl } from '../env'
import { setMockScenario } from '../scenario'
import type { MockEnvelope } from '../envelope'
import type { MockData } from '../types'
import type { MockPageSlice } from '../paging'
// 助手联调 fixture(变更 add-assistant-dock 任务 6.1/6.2):handler 与用例共用同一份数据
import {
  ASSIST_DISCLAIMER,
  DEMO_CANDIDATES,
  FEEDBACK_RESULT,
  INSUFFICIENT_NOTICE,
  OPERATE_RESULTS,
  SESSION_CLEAR_RESULT,
  SSE_KEEP_ALIVE_FRAME,
  chatReplyFor,
  quickActionsFor,
} from '../fixtures/assist'
import type {
  ChatActionData,
  ChatReplyData,
  FeedbackResultData,
  GuideResultData,
  NavigateResultData,
  OperateResultData,
  QuickActionsData,
  RecommendResultData,
  SessionClearData,
} from '../fixtures/assist'
// 助手白名单(design D10):代做 fixture 的可跳转 route 必须落在注册表派生出的 in-scope 白名单里。
// 用例直接与注册表同源反查,不在 mock 侧另写一份清单(两份清单必然漂移,这正是 G5 报告的成因)
import { assistantWhitelistFor } from '../../routes/registry'
// 监管工作台四卡计数(变更 add-supervise-workbench-page 任务 4.1):ACC-17 流水与用例同源
import { FUNDS_AUDIT_FLOWS } from '../fixtures/supervise-workbench'
import { handlers } from './index'
import { fallbackHandlers } from './fallback'
import assistHandlerSource from './assist.ts?raw'
// 经营端六页的开发态 handler(变更 add-manage-backoffice-pages 任务 7.1):
// 本文件同时锁定它们的注册位置与「首个命中」顺序
import { manageDashboardHandlers } from './manage-dashboard'
import { manageLicenseHandlers } from './manage-license'
import { manageOrdersHandlers } from './manage-orders'
import { manageProductsHandlers } from './manage-products'
import { manageProfileHandlers } from './manage-profile'
import { manageSeckillHandlers } from './manage-seckill'
// 联调开关的启用判据在 vite.config.ts / main.tsx 里(源码级门禁,见文件末尾 profile 段)。
// `?raw` 只取源码文本、不执行:读 vite.config.ts 会连带加载 vite 插件依赖,没有必要。
import browserSource from '../browser.ts?raw'
import mainSource from '../../main.tsx?raw'
import profileHandlerSource from './profile.ts?raw'
import viteConfigSource from '../../../vite.config.ts?raw'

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

// ── 9 个服务的全部 GET 端点(64 个,与契约逐条对齐)───────────────────────────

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
  '/prod/items/item_20261123001',
  // 详情抽屉的规格与库存(契约 SkuList,不分页):G2 补齐的开发态端点
  '/prod/items/item_20261123001/skus',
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

  it('prod 商品详情返回商品与供应商档案(由经营端 manage-products 样本承接)', async () => {
    // 注册顺序(任务 7.1):manage-products 的 `GET /prod/items/:itemId` 先于通用 prod.ts 注册
    // (经营端商品页要用本商户样本读规格),因此这里取它认识的商品号;
    // 通用 prod.ts 的同路径样本被遮蔽,属「按端点覆盖」的已知取舍,已记入交付 NEEDS。
    const { body } = await call<MockData<prod.ContractPaths, '/prod/items/{itemId}', 'get'>>(
      '/prod/items/item_20261123001',
    )
    expect(body.data?.item?.itemId).toBe('item_20261123001')
    expect(body.data?.supplierProfile?.supplierId).toBe('sup_202611001')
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

// ── 商品规格列表(openspec 变更 add-manage-backoffice-pages · G2 补齐开发态 mock)──
//
// 商品页的库存只在详情抽屉经 `GET /prod/items/{itemId}/skus` 展示(G1 已接上
// `api-client` 的 `getItemsSkus`),而此前 mock 缺这条端点:抽屉在开发态只能读到兜底 5000。
// 补齐后的断言不是「有数据」,而是「同时有售罄与可售,且 `available` 与 `stock` 自洽」——
// 页面只按 `available` 判定售罄,样本若自相矛盾,「售罄」就永远演示不出来。
// 覆盖:三件样本商品各一条,未知商品与 `constructor` / `__proto__` 走 3006。

/** 契约 `SkuList`(PRD-4,不分页):`itemId` + 全部 `skus` */
type SkuListResult = MockData<prod.ContractPaths, '/prod/items/{itemId}/skus', 'get'>

describe('联调 handler:商品规格列表(PRD-4,G2 补齐)', () => {
  it('返回 SkuList:itemId 回显,skus 同时含售罄与可售且 available 与 stock 自洽', async () => {
    const { status, body } = await call<SkuListResult>('/prod/items/item_20261123001/skus')
    expect(status).toBe(200)
    expect(body.code).toBe(0)

    const data = body.data
    expect(data?.itemId).toBe('item_20261123001')
    const skus = data?.skus ?? []
    expect(skus.length).toBeGreaterThan(1)

    // 售罄样本:stock 0 —— 页面据 available=false 显示「售罄」而不是空白
    const soldOut = skus.filter((sku) => sku.stock === 0)
    expect(soldOut.length).toBeGreaterThan(0)
    for (const sku of soldOut) expect(sku.available).toBe(false)

    // 可售样本:stock > 0 —— 同一商品里两种状态同屏,抽屉可对照演示
    const onSale = skus.filter((sku) => sku.stock > 0)
    expect(onSale.length).toBeGreaterThan(0)
    for (const sku of onSale) expect(sku.available).toBe(true)

    // 响应键集合就是契约声明的两项;每条 sku 恰好五项(不臆造额外字段)
    expect(Object.keys(data ?? {}).sort()).toEqual(['itemId', 'skus'])
    for (const sku of skus) {
      expect(Object.keys(sku).sort()).toEqual(['available', 'price', 'skuId', 'spec', 'stock'])
      expect(typeof sku.skuId).toBe('string')
      expect(typeof sku.spec).toBe('string')
      expect(typeof sku.price).toBe('string')
      expect(Number.isInteger(sku.stock)).toBe(true)
      expect(sku.stock).toBeGreaterThanOrEqual(0)
      // 契约:available 由服务端派生 = stock > 0,样本不得自相矛盾
      expect(sku.available).toBe(sku.stock > 0)
    }
  })

  it('三件商品都有规格,未知商品与原型键一律 3006(与商品详情同码)', async () => {
    for (const [itemId, expectedSkus] of [
      ['item_20261123001', 3],
      ['item_20261123002', 1],
      ['item_20261123003', 1],
    ] as const) {
      const { body } = await call<SkuListResult>(`/prod/items/${itemId}/skus`)
      expect(body.code, itemId).toBe(0)
      expect(body.data?.itemId, itemId).toBe(itemId)
      expect(body.data?.skus, itemId).toHaveLength(expectedSkus)
    }

    for (const itemId of ['item_not_exist', 'constructor', '__proto__']) {
      const missing = await call<never>(`/prod/items/${itemId}/skus`)
      expect(missing.status, itemId).toBe(200)
      expect(missing.body.code, itemId).toBe(3006)
      expect(missing.body.data, itemId).toBeNull()
    }
  })

  it('empty 场景返回空规格列表(抽屉显示「该商品暂无规格」),error 场景 5000', async () => {
    setMockScenario('empty')
    const empty = await call<SkuListResult>('/prod/items/item_20261123001/skus')
    expect(empty.body.code).toBe(0)
    expect(empty.body.data?.itemId).toBe('item_20261123001')
    expect(empty.body.data?.skus).toHaveLength(0)

    setMockScenario('error')
    const failed = await call<never>('/prod/items/item_20261123001/skus')
    expect(failed.body.code).toBe(5000)
    expect(failed.body.data).toBeNull()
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

// ── unblock-pc-crawl-and-fix-category-filter 任务 3.1 / 3.2:角色按号段切换 + /acc/me ──
//
// 覆盖 design.md D3 / D4 的两条决策:
// - 登录回包的 `role` 由手机号决定(`13800001111` / `13800002222` / `13800003333` 三号段,
//   其余号码回落 `CONSUMER`),演示身份不用再开控制台后门(BUG-06);
// - `GET /acc/me` 承接契约 `Account` 的七个字段,`role` 与最近一次登录同源,且**不含**
//   `merchantId`(P-58 未定档,不造字段);未登录时回 401 语义、不兜默认账户。
//
// 顺序纪律:mock 的「当前账户」是模块级状态(design.md D3),本文件只有本段与下面既有 acc
// 用例会成功登录。「未登录 → 401」必须排在**本文件第一次成功登录之前**,否则读到的是上一条
// 用例写入的账户 —— 这也是本段放在既有 acc 登录用例之前的原因(vitest 同文件按声明顺序执行)。
//
// 期望值一律写死在用例里(号段 → 角色、七字段名单),不从 handler 的实现常量抄写;
// 形状合法性另由 `MockData<…>` 在 typecheck 阶段自证。

/** 契约 `Account` 的七个字段(字段名与必填性以 `services/acc/docs/openapi.yaml` 为准) */
const ACCOUNT_FIELDS = [
  'accountId',
  'createdAt',
  'mobile',
  'realName',
  'realNameStatus',
  'role',
  'walletStatus',
] as const

type AccMe = MockData<acc.ContractPaths, '/acc/me', 'get'>

/** 走一次真实登录(ACC-02 固定图形码答案换到一次性票据,再用它调 ACC-06) */
const loginAs = async (mobile: string) =>
  postJson<MockData<acc.ContractPaths, '/acc/auth/login', 'post'>>('/acc/auth/login', {
    mobile,
    captchaToken: 'ct_mock_0001',
  })

describe('联调 handler:acc 角色按号段切换 + /acc/me(任务 3.1 / 3.2)', () => {
  it('未登录时 GET /acc/me 回 401 语义(2001),不凭空返回默认账户', async () => {
    const { body } = await call<never>('/acc/me')
    // mock 的 401 口径 = HTTP 200 + 业务码 2001(`envelope.ts` 文件头:信封优先于 HTTP 状态;
    // `request()` 把 2001 归一为 unauthenticated),与 ACC-06 无效票据同款。
    // 断言 code 而不是「有数据」:mock 若兜一个默认账户,「刷新掉线」这条既有设计就被掩盖了
    expect(body.code).toBe(2001)
    expect(body.data).toBeNull()
  })

  it.each([
    ['13800001111', 'CONSUMER'],
    ['13800002222', 'MERCHANT'],
    ['13800003333', 'REGULATOR'],
    // 未知号码回落 CONSUMER:保持既有演示行为的连续性(R4)
    ['13800138000', 'CONSUMER'],
  ])('手机号 %s 登录后角色为 %s', async (mobile, expectedRole) => {
    const { status, body } = await loginAs(mobile)
    expect(status).toBe(200)
    expect(body.code).toBe(0)
    expect(body.data?.role).toBe(expectedRole)
  })

  it('GET /acc/me 只回契约七字段(无 merchantId),role 与最近一次登录一致', async () => {
    const login = await loginAs('13800002222')
    expect(login.body.data?.role).toBe('MERCHANT')

    const { status, body } = await call<AccMe>('/acc/me')
    expect(status).toBe(200)
    expect(body.code).toBe(0)

    const data = body.data
    // 键集合就是契约声明的七项:多造一个 `merchantId` 会在这里红(R2)
    expect(Object.keys(data ?? {}).sort()).toEqual([...ACCOUNT_FIELDS])
    expect(Object.keys(data ?? {})).not.toContain('merchantId')
    expect('merchantId' in (data ?? {})).toBe(false)

    // role 与最近一次登录同源(同一个 currentAccount),不是各自写死的常量
    expect(data?.role).toBe(login.body.data?.role)
    expect(data?.accountId).toBe(login.body.data?.accountId)
    // 两个状态取契约 Account 的实际枚举;手机号 / 姓名按契约 description 脱敏输出
    expect(data?.realNameStatus).toBe('REALNAMED')
    expect(data?.walletStatus).toBe('ACTIVE')
    expect(data?.mobile).toBe('138****2222')
    expect(data?.realName).toBe('张*三')
    expect(Number.isNaN(Date.parse(data?.createdAt ?? ''))).toBe(false)
  })

  it('换号登录后 /acc/me 的角色随之切换(模块级当前账户被覆盖)', async () => {
    await loginAs('13800001111')
    expect((await call<AccMe>('/acc/me')).body.data?.role).toBe('CONSUMER')

    await loginAs('13800003333')
    expect((await call<AccMe>('/acc/me')).body.data?.role).toBe('REGULATOR')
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

  it('error 场景下 acc 登录三接口与 /acc/me 均返回 5000(页面错误态可验证)', async () => {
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

    // `/acc/me` 同样先过场景开关:5000 而不是 2001 —— 否则「无网关时首页账号区降级」
    // 这条错误态在本地演示不出来(任务 3.2 承接后新增)
    const me = await call<never>('/acc/me')
    expect(me.body.code).toBe(5000)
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
/** CRED-3 核验列表条目:工作台「证照临期」卡按 certStatus 过滤后读 total */
type CredMerchantAuditItem = NonNullable<
  MockData<cred.ContractPaths, '/cred/merchants/audit', 'get'>['list']
>[number]
/** ACC-17 资金审计流水条目:工作台「资金待对账」卡按 reconcileStatus 过滤后读 total */
type AccFundsAuditItem = NonNullable<
  MockData<acc.ContractPaths, '/acc/funds/audit', 'get'>['list']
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

// ── add-supervise-workbench-page 任务 4.1:四卡计数(pageSize=1 读 total)────────
//
// 四张卡都按 design.md D3 打落地页的同一端点、同一筛选参数,并以 `page=1&pageSize=1`
// 读 `total` 当计数(design.md D2:不新增统计端点)。因此 handler 必须满足两条:
// ① 先过滤再切页 —— `total` 是过滤后的全量条数,不是 `list.length`;
// ② 枚举外取值 → 1003 —— 契约只声明固定枚举、没有「忽略非法值」语义,真实后端同样回
//    1003(acc FundsController / cred MerchantAuditService),mock 不得静默回全量(假绿灯)。
//
// 期望值一律从 fixture 独立数出 / 独立标注,不从 handler 实现里的常量抄写:
// CRED-3 的 4 条档案、CRED-2 的 14 个商户、CRED-14 的 13 条榜单都在既有 fixture 里;
// ACC-17 的流水从 `fixtures/supervise-workbench.ts` 按字段过滤独立算出。

describe('联调 handler:监管工作台四卡计数(pageSize=1 读 total)(任务 4.1)', () => {
  it('证照临期卡:CRED-3 certStatus=EXPIRING 的 total 是过滤后的档案数,非法证照状态返回 1003', async () => {
    // 独立算出:先取未筛选全量(pageSize=100),在用例内按 certStatus 过滤,
    // 期望值来自 fixture 响应而不是 handler 实现里的常量(核验 fixture 共 4 条,EXPIRING 仅 1 条)
    const all = await call<MockPageSlice<CredMerchantAuditItem>>(
      '/cred/merchants/audit?page=1&pageSize=100',
    )
    expectPage(all)
    const expectedExpiring = (all.body.data?.list ?? []).filter(
      (item) => item.certStatus === 'EXPIRING',
    ).length
    expect(expectedExpiring).toBe(1)

    const result = await call<MockPageSlice<CredMerchantAuditItem>>(
      '/cred/merchants/audit?page=1&pageSize=1&certStatus=EXPIRING',
    )
    expectPage(result)
    expect(result.body.data?.list).toHaveLength(1)
    expect(result.body.data?.total).toBe(expectedExpiring)
    expect(result.body.data?.page).toBe(1)
    expect(result.body.data?.pageSize).toBe(1)
    expect(result.body.data?.list?.[0]?.certStatus).toBe('EXPIRING')

    // 枚举外取值与真实后端同口径回 1003(HTTP 200 + 非 0 业务码),不能静默忽略回全量
    const invalid = await call<never>(
      '/cred/merchants/audit?page=1&pageSize=1&certStatus=BOGUS',
    )
    expect(invalid.status).toBe(200)
    expect(invalid.body.code).toBe(1003)
    expect(invalid.body.data).toBeNull()
  })

  it('受信主体卡:CRED-2 无筛选时 total 是全部主体数,pageSize=1 只切首屏', async () => {
    // 独立数出:商户 fixture 共 14 条(mer_202601001 ~ mer_202601014)
    const result = await call<MockPageSlice<CredMerchantItem>>('/cred/merchants?page=1&pageSize=1')
    expectPage(result)
    expect(result.body.data?.list).toHaveLength(1)
    expect(result.body.data?.total).toBe(14)
    expect(result.body.data?.list?.length).not.toBe(result.body.data?.total)
  })

  it('资金待对账卡:ACC-17 reconcileStatus=PENDING 的 total 是待对账条数,非法对账状态返回 1003', async () => {
    // 独立算出:fixture 5 条流水中 PENDING 2 条(PENDING 两条 + RECONCILED 两条 + DIFF 一条)
    const pending = FUNDS_AUDIT_FLOWS.filter((flow) => flow.reconcileStatus === 'PENDING').length
    expect(pending).toBe(2)

    const result = await call<MockPageSlice<AccFundsAuditItem>>(
      '/acc/funds/audit?page=1&pageSize=1&reconcileStatus=PENDING',
    )
    expectPage(result)
    expect(result.body.data?.list).toHaveLength(1)
    expect(result.body.data?.total).toBe(pending)
    expect(result.body.data?.list?.[0]?.reconcileStatus).toBe('PENDING')

    // 枚举外取值(契约 reconcileStatus 之外)与真实后端同口径回 1003,不能静默忽略
    const invalid = await call<never>(
      '/acc/funds/audit?page=1&pageSize=1&reconcileStatus=BOGUS',
    )
    expect(invalid.status).toBe(200)
    expect(invalid.body.code).toBe(1003)
    expect(invalid.body.data).toBeNull()
  })

  it('榜单条目卡:CRED-14 无筛选时 total 是红黑榜全量,pageSize=1 只切首屏', async () => {
    // 独立算出:14 个商户按契约阈值(≥85 红榜 / <60 黑榜)筛出 9 条,
    // 再加 4 条人员/供应商样本 = 13 条(60~84 的中间档两边都不上)
    const result = await call<MockPageSlice<RedBlackListItem>>('/cred/redblack?page=1&pageSize=1')
    expectPage(result)
    expect(result.body.data?.list).toHaveLength(1)
    expect(result.body.data?.total).toBe(13)
    expect(result.body.data?.list?.length).not.toBe(result.body.data?.total)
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

// ── profile 画像管理页(openspec 变更 add-profile-management-page 任务 5.1)─────
//
// 覆盖面(对应任务 5.1 的三条验收点):
// 1. **handler 已注册**:11 个 operation 逐条发真实请求,全部由 `handlers/profile.ts` 承接并返回
//    `code=0` 的契约结构(不是兜底 5000、也不是漏网直连);
// 2. **只在 `VITE_MSW_ENABLED` 打开时启用**:启用判据在 `vite.config.ts` + `main.tsx` 的构建期
//    常量上,handler 自身不读开关 —— 用源码级门禁锁住这条分工(运行期没有开关可断言:开关关掉时
//    整个联调通道根本不加载,测试里连 handler 都 import 不到);
// 3. **分页响应形状符合契约**:`GET /profile/audit`(契约 `AuditPage` = PageResult + list)与
//    `GET /profile/feeds`(契约 `FeedResult` = 分页四项 + personalized)的分页字段与切页行为。
//
// 状态纪律:profile handler 只把「个性化开关」与「六类来源授权」做成了可读回的运行期状态
// (spec「关闭个性化后状态与说明同步」「撤回行为授权后开关变为关闭」要求读接口能反映写结果),
// 因此每条改状态的用例都在末尾按契约把状态改回初值,后续用例不依赖执行顺序。
// 同理,断言分页 `total` 时不写死条目数:先按 `pageSize=100` 取全量,再与分页响应互相对照。

type ProfilePaths = profile.ContractPaths
type ProfileMe = MockData<ProfilePaths, '/profile/me', 'get'>
type ProfileMeUpdate = MockData<ProfilePaths, '/profile/me', 'put'>
type ProfileMeDelete = MockData<ProfilePaths, '/profile/me', 'delete'>
/** 契约 v1.4.0 把 `cleanupDeadline` 列为必填,而入库的生成物尚未含该字段(交付 NEEDS 已登记) */
type ProfileMeDeleteResult = ProfileMeDelete & { cleanupDeadline: string }
type ProfileOptOut = MockData<ProfilePaths, '/profile/me/opt-out', 'post'>
type ProfileAuth = MockData<ProfilePaths, '/profile/auth', 'put'>
type ProfileAudit = MockData<ProfilePaths, '/profile/audit', 'get'>
type ProfileAuditAction = NonNullable<ProfileAudit['list']>[number]['action']
/**
 * 审计条目类型。`AuditPage` 是契约 `PageResult & { list?: AuditItem[] }` 的交叉类型,
 * **直接 for-of 交叉类型里的数组会退化成 `unknown`**(TypeScript 对交叉数组的可迭代类型不做归约),
 * 所以先按索引取元素类型再收窄成数组 —— 与既有 `CredMerchantItem` 一类写法同一口径。
 */
type ProfileAuditItem = NonNullable<ProfileAudit['list']>[number]
type ProfileFeeds = MockData<ProfilePaths, '/profile/feeds', 'get'>
type ProfileGuidance = MockData<ProfilePaths, '/profile/guidance', 'get'>
type ProfileHabits = MockData<ProfilePaths, '/profile/me/habits', 'get'>
type ProfileHabitsPurge = MockData<ProfilePaths, '/profile/me/habits', 'delete'>
type ProfileMerchant = MockData<ProfilePaths, '/profile/merchants/{merchantId}', 'get'>

/** 契约 `AuditItem.action` 的五个取值(查看/修改/授权/关闭/删除) */
const AUDIT_ACTIONS: readonly ProfileAuditAction[] = [
  'VIEW',
  'UPDATE',
  'AUTH',
  'OPT_OUT',
  'DELETE',
]

/** 契约 `ProfileSourceType` 的六类来源与固定顺序 */
const PROFILE_SOURCES = ['REALNAME', 'RESUME', 'BEHAVIOR', 'REVIEW', 'PURCHASE', 'MANUAL'] as const

/** 一天毫秒数:核对 `cleanupDeadline` = 删除时刻 + 30 天 */
const DAY_MS = 24 * 60 * 60 * 1000

/** 写请求的 JSON 头(传输层同款) */
const JSON_HEADERS = { 'Content-Type': 'application/json' } as const

describe('联调 handler:profile 的 11 个 operation 已注册(任务 5.1)', () => {
  it('11 个 operation 逐条返回 code=0,没有任何一条落到兜底或漏网', async () => {
    // 与 `services/profile/docs/openapi.yaml` 的 paths 逐条对应(父 agent R3 裁决:9 个 P1 + 2 个习惯)
    const operations: readonly (readonly [string, string, string?])[] = [
      ['GET', '/profile/me'],
      ['PUT', '/profile/me', JSON.stringify({ interests: ['有机食材'], occupation: '餐饮经营者' })],
      ['DELETE', '/profile/me'],
      ['POST', '/profile/me/opt-out'],
      ['PUT', '/profile/auth', JSON.stringify({ source: 'BEHAVIOR', authorized: true })],
      ['GET', '/profile/audit'],
      ['GET', '/profile/feeds'],
      ['GET', '/profile/guidance'],
      ['GET', '/profile/me/habits'],
      ['DELETE', '/profile/me/habits'],
      ['GET', '/profile/merchants/m_20260825001'],
    ]
    expect(operations).toHaveLength(11)

    for (const [method, path, rawBody] of operations) {
      const init: RequestInit = { method }
      if (rawBody !== undefined) {
        init.headers = JSON_HEADERS
        init.body = rawBody
      }

      const { status, body } = await call<unknown>(path, init)
      // 兜底 handler 对 profile 无覆盖,未注册的端点会被 `onUnhandledRequest: 'error'` 判错;
      // 走到这里且 code=0,即证明该 operation 由 profile handler 承接。
      expect(status, `${method} ${path} 的 HTTP 状态`).toBe(200)
      expect(body.code, `${method} ${path} 的 code`).toBe(0)
      expect(body.data, `${method} ${path} 的 data`).not.toBeNull()
    }

    // `POST /profile/me/opt-out` 在清单里把个性化关掉了:按契约 `PUT /profile/me` 的
    // `personalized=true`(openapi.yaml:527-532)复位,后续用例看到的仍是初值
    const restore = await call<ProfileMeUpdate>('/profile/me', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ personalized: true }),
    })
    expect(restore.body.code).toBe(0)
    expect(restore.body.data?.status).toBe('UPDATED')
  })
})

describe('联调 handler:profile 读取形状对齐契约', () => {
  it('GET /profile/me 返回六类来源、已授权来源的标签与个性化开关', async () => {
    const { status, body } = await call<ProfileMe>('/profile/me')
    expect(status).toBe(200)
    expect(body.code).toBe(0)

    const data = body.data
    // 契约 ProfileMeResult.required = tags / sources / authStatus / updatedAt
    expect(data?.authStatus).toBe('ENABLED')
    expect(Number.isNaN(Date.parse(data?.updatedAt ?? ''))).toBe(false)
    expect(data?.sources?.map((item) => item.source)).toEqual([...PROFILE_SOURCES])

    for (const source of data?.sources ?? []) {
      expect(typeof source.authorized).toBe('boolean')
      if (source.collectedAt !== undefined) {
        expect(Number.isNaN(Date.parse(source.collectedAt))).toBe(false)
      }
    }

    // 契约「撤回后该来源标签不再进入任何读路径」:标签的 source 必须在已授权集合内
    const authorized = new Set(
      (data?.sources ?? []).filter((item) => item.authorized).map((item) => item.source),
    )
    expect(data?.tags?.length ?? 0).toBeGreaterThan(0)
    for (const tag of data?.tags ?? []) {
      expect(typeof tag.name).toBe('string')
      expect(authorized.has(tag.source)).toBe(true)
    }

    // 契约 ProfileTag.source 只能是六类来源之一(枚举漂移会在这里红)
    for (const tag of data?.tags ?? []) {
      expect(PROFILE_SOURCES).toContain(tag.source)
    }
  })

  it('GET /profile/me/habits 覆盖六类习惯与十类因素,并带样本量/置信度/证据', async () => {
    const { body } = await call<ProfileHabits>('/profile/me/habits')
    expect(body.code).toBe(0)

    const data = body.data
    expect([...new Set((data?.habits ?? []).map((habit) => habit.habitType))]).toHaveLength(6)
    expect([...new Set((data?.factors ?? []).map((factor) => factor.factorCode))]).toHaveLength(10)
    expect(data?.personalized).toBe(true)
    expect(data?.sampleSource).toBe('BEHAVIOR')
    expect(Number.isNaN(Date.parse(data?.updatedAt ?? ''))).toBe(false)

    for (const habit of data?.habits ?? []) {
      expect(habit.weight).toBeGreaterThanOrEqual(0)
      expect(habit.weight).toBeLessThanOrEqual(1)
      expect(habit.confidence).toBeGreaterThanOrEqual(0)
      expect(habit.confidence).toBeLessThanOrEqual(1)
      expect(habit.sampleCount).toBeGreaterThan(0)
      expect(habit.evidence?.length ?? 0).toBeGreaterThan(0)
      expect(habit.evidence?.[0]?.summary.length ?? 0).toBeGreaterThan(0)
    }
    for (const factor of data?.factors ?? []) {
      expect(factor.weight).toBeGreaterThanOrEqual(0)
      expect(factor.weight).toBeLessThanOrEqual(1)
      expect(factor.sampleCount).toBeGreaterThan(0)
    }

    // spec「MUST NOT 展示人格推断标签」:响应键集合就是契约声明的五项,没有多余人格字段
    expect(Object.keys(data ?? {}).sort()).toEqual([
      'factors',
      'habits',
      'personalized',
      'sampleSource',
      'updatedAt',
    ])
  })

  it('GET /profile/guidance 返回步骤引导且 personalized 与开关一致', async () => {
    const { body } = await call<ProfileGuidance>('/profile/guidance')
    expect(body.code).toBe(0)
    expect(body.data?.personalized).toBe(true)
    expect(body.data?.items?.length ?? 0).toBeGreaterThan(0)
    for (const item of body.data?.items ?? []) {
      expect(item.guidanceId.length).toBeGreaterThan(0)
      expect(item.title.length).toBeGreaterThan(0)
      expect(item.steps.length).toBeGreaterThan(0)
    }
  })

  it('商铺画像按 merchantId 返回五类特征,未知 id 与原型键一律 3006', async () => {
    const found = await call<ProfileMerchant>('/profile/merchants/m_20260825001')
    expect(found.body.code).toBe(0)
    expect(found.body.data?.merchantId).toBe('m_20260825001')
    expect(found.body.data?.features).toHaveLength(5)
    expect(found.body.data?.creditScore).toBe(90)
    expect(found.body.data?.riskLevel).toBe('LOW')
    for (const feature of found.body.data?.features ?? []) {
      expect(feature.dimension.length).toBeGreaterThan(0)
      expect(feature.source.length).toBeGreaterThan(0)
    }

    // `constructor` / `__proto__` 走「与常量逐字比较」的 3006 分支,不会被当成画像返回
    for (const merchantId of ['m_not_exist', 'constructor', '__proto__']) {
      const missing = await call<never>(`/profile/merchants/${merchantId}`)
      expect(missing.status).toBe(200)
      expect(missing.body.code).toBe(3006)
      expect(missing.body.data).toBeNull()
    }
  })
})

describe('联调 handler:profile 分页形状与切页(任务 5.1)', () => {
  it('GET /profile/audit 分页四项齐备,切页只切当前页且 total 不变', async () => {
    const all = await call<ProfileAudit>('/profile/audit?pageSize=100')
    expect(all.body.code).toBe(0)
    const total = all.body.data?.total ?? 0
    expect(total).toBeGreaterThan(2)
    expect(all.body.data?.list).toHaveLength(total)

    const firstPage = await call<ProfileAudit>('/profile/audit?page=1&pageSize=2')
    expect(firstPage.body.code).toBe(0)
    expect(firstPage.body.data?.page).toBe(1)
    expect(firstPage.body.data?.pageSize).toBe(2)
    expect(firstPage.body.data?.total).toBe(total)
    expect(firstPage.body.data?.list).toHaveLength(2)

    const secondPage = await call<ProfileAudit>('/profile/audit?page=2&pageSize=2')
    expect(secondPage.body.data?.page).toBe(2)
    expect(secondPage.body.data?.total).toBe(total)
    expect(secondPage.body.data?.list).toHaveLength(2)

    // 两页不重叠:参数真的被读进切页,而不是忽略 page 返回同一批
    const allAudit: readonly ProfileAuditItem[] = all.body.data?.list ?? []
    const firstIds = (firstPage.body.data?.list ?? []).map(
      (item: ProfileAuditItem) => item.auditId,
    )
    const secondIds = (secondPage.body.data?.list ?? []).map(
      (item: ProfileAuditItem) => item.auditId,
    )
    expect(secondIds.some((auditId) => firstIds.includes(auditId))).toBe(false)

    // 契约 AuditItem.required = auditId / action / at;5 类操作都能在数据集里命中
    for (const item of allAudit) {
      expect(typeof item.auditId).toBe('string')
      expect(AUDIT_ACTIONS).toContain(item.action)
      expect(Number.isNaN(Date.parse(item.at))).toBe(false)
    }
    const seenActions = new Set(allAudit.map((item) => item.action))
    for (const action of AUDIT_ACTIONS) expect(seenActions.has(action)).toBe(true)

    // 越界页:空 list、total 不变(与既有分页口径一致)
    const beyond = await call<ProfileAudit>('/profile/audit?page=9&pageSize=2')
    expect(beyond.body.data?.list).toHaveLength(0)
    expect(beyond.body.data?.total).toBe(total)
  })

  it('GET /profile/feeds 分页四项与 personalized 同时齐备(契约 FeedResult 必填五项)', async () => {
    const all = await call<ProfileFeeds>('/profile/feeds?pageSize=100')
    expect(all.body.code).toBe(0)
    const total = all.body.data?.total ?? 0
    expect(total).toBeGreaterThan(3)
    expect(all.body.data?.list).toHaveLength(total)
    expect(all.body.data?.personalized).toBe(true)

    const page = await call<ProfileFeeds>('/profile/feeds?page=2&pageSize=3')
    expect(page.body.data?.page).toBe(2)
    expect(page.body.data?.pageSize).toBe(3)
    expect(page.body.data?.list).toHaveLength(3)
    expect(page.body.data?.total).toBe(total)
    expect(page.body.data?.personalized).toBe(true)

    // 契约 FeedItem.required = feedId / type / title;六类 FeedType 全覆盖
    expect(new Set((all.body.data?.list ?? []).map((item) => item.type)).size).toBe(6)
    for (const item of page.body.data?.list ?? []) {
      expect(item.feedId.length).toBeGreaterThan(0)
      expect(item.title.length).toBeGreaterThan(0)
    }
  })
})

describe('联调 handler:profile 写操作与授权拒绝分支', () => {
  it('关闭个性化后读接口同步关闭,personalized=true 可重新开启(状态可读回)', async () => {
    const closed = await call<ProfileOptOut>('/profile/me/opt-out', { method: 'POST' })
    expect(closed.body.code).toBe(0)
    expect(closed.body.data?.status).toBe('DISABLED')

    expect((await call<ProfileMe>('/profile/me')).body.data?.authStatus).toBe('DISABLED')
    expect((await call<ProfileFeeds>('/profile/feeds')).body.data?.personalized).toBe(false)
    expect((await call<ProfileGuidance>('/profile/guidance')).body.data?.personalized).toBe(false)
    expect((await call<ProfileHabits>('/profile/me/habits')).body.data?.personalized).toBe(false)

    // 契约 PUT /profile/me 的 `personalized=true` = 重新开启;顺带复位本文件后续用例的初值
    const reopened = await call<ProfileMeUpdate>('/profile/me', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ personalized: true }),
    })
    expect(reopened.body.code).toBe(0)
    expect(reopened.body.data?.status).toBe('UPDATED')
    expect((await call<ProfileMe>('/profile/me')).body.data?.authStatus).toBe('ENABLED')
  })

  it('撤回行为授权后该来源标签消失,重新授权后恢复', async () => {
    const revoked = await call<ProfileAuth>('/profile/auth', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ source: 'BEHAVIOR', authorized: false }),
    })
    expect(revoked.body.code).toBe(0)
    expect(revoked.body.data?.source).toBe('BEHAVIOR')
    expect(revoked.body.data?.authorized).toBe(false)
    expect(Number.isNaN(Date.parse(revoked.body.data?.updatedAt ?? ''))).toBe(false)

    const afterRevoke = await call<ProfileMe>('/profile/me')
    expect(
      afterRevoke.body.data?.sources?.find((item) => item.source === 'BEHAVIOR')?.authorized,
    ).toBe(false)
    expect((afterRevoke.body.data?.tags ?? []).some((tag) => tag.source === 'BEHAVIOR')).toBe(false)

    // 复位:重新授权行为来源
    const granted = await call<ProfileAuth>('/profile/auth', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ source: 'BEHAVIOR', authorized: true }),
    })
    expect(granted.body.data?.authorized).toBe(true)
    expect((await call<ProfileMe>('/profile/me')).body.data?.tags?.some((tag) => tag.source === 'BEHAVIOR')).toBe(true)
  })

  it('实名不可切换与非法来源均 1003 并在 data.reason 给理由;缺字段与空体 1001', async () => {
    // 契约 400/1003:不可切换来源的拒绝理由落在 `data.reason`(openapi.yaml:214-232)
    const realname = await call<{ reason: string }>('/profile/auth', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ source: 'REALNAME', authorized: false }),
    })
    expect(realname.body.code).toBe(1003)
    expect(realname.body.data?.reason).toContain('REALNAME')

    const unknown = await call<{ reason: string }>('/profile/auth', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ source: 'PHONE', authorized: true }),
    })
    expect(unknown.body.code).toBe(1003)
    expect(unknown.body.data?.reason).toContain('PHONE')

    // 契约 400/1001:参数缺失,`data=null`
    const missing = await call<never>('/profile/auth', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: JSON.stringify({ source: 'RESUME' }),
    })
    expect(missing.body.code).toBe(1001)
    expect(missing.body.data).toBeNull()

    const emptyBody = await call<never>('/profile/me', {
      method: 'PUT',
      headers: JSON_HEADERS,
      body: '',
    })
    expect(emptyBody.body.code).toBe(1001)
    expect(emptyBody.body.data).toBeNull()
  })

  it('DELETE /profile/me 返回 30 天清理期限与可解析的 cleanupDeadline', async () => {
    const before = Date.now()
    const { body } = await call<ProfileMeDeleteResult>('/profile/me', { method: 'DELETE' })
    expect(body.code).toBe(0)
    expect(body.data?.status).toBe('DELETED')
    expect(body.data?.cleanupDays).toBe(30)

    const deadline = Date.parse(body.data?.cleanupDeadline ?? '')
    expect(Number.isNaN(deadline)).toBe(false)
    // 契约:cleanupDeadline = deleted_at + 30 天;留 1 天浮量避免时钟抖动
    expect(deadline - before).toBeGreaterThanOrEqual(29 * DAY_MS)
    expect(deadline - before).toBeLessThanOrEqual(31 * DAY_MS)
  })

  it('DELETE /profile/me/habits 重复调用返回同结果 PURGED(契约幂等)', async () => {
    for (let round = 0; round < 2; round += 1) {
      const { body } = await call<ProfileHabitsPurge>('/profile/me/habits', { method: 'DELETE' })
      expect(body.code).toBe(0)
      expect(body.data?.status).toBe('PURGED')
      expect(body.data?.cleanupDays).toBe(30)
    }
  })
})

describe('联调 handler:profile 的 empty / error 场景', () => {
  it('empty:各分区返回空集合,分页端点 total=0', async () => {
    setMockScenario('empty')

    const me = await call<ProfileMe>('/profile/me')
    expect(me.body.code).toBe(0)
    expect(me.body.data?.tags).toHaveLength(0)
    expect(me.body.data?.sources).toHaveLength(0)
    expect(me.body.data?.habits).toHaveLength(0)

    const habits = await call<ProfileHabits>('/profile/me/habits')
    expect(habits.body.data?.habits).toHaveLength(0)
    expect(habits.body.data?.factors).toHaveLength(0)

    const guidance = await call<ProfileGuidance>('/profile/guidance')
    expect(guidance.body.data?.items).toHaveLength(0)

    const audit = await call<ProfileAudit>('/profile/audit')
    expect(audit.body.data?.total).toBe(0)
    expect(audit.body.data?.list).toHaveLength(0)

    const feeds = await call<ProfileFeeds>('/profile/feeds')
    expect(feeds.body.data?.total).toBe(0)
    expect(feeds.body.data?.list).toHaveLength(0)
  })

  it('error:读接口一律 5000 且 data 为 null(页面错误态可验证)', async () => {
    setMockScenario('error')

    for (const path of [
      '/profile/me',
      '/profile/audit',
      '/profile/feeds',
      '/profile/guidance',
      '/profile/me/habits',
      '/profile/merchants/m_20260825001',
    ]) {
      const { body } = await call<never>(path)
      expect(body.code, path).toBe(5000)
      expect(body.data, path).toBeNull()
    }
  })
})

describe('联调 handler:profile 只在 VITE_MSW_ENABLED 打开时启用', () => {
  it('启用判据只落在 vite.config.ts 一处:serve 且 VITE_MSW_ENABLED 为字面量 true', () => {
    // 关闭态(未设置 / 非 true / 生产构建)时 mswEnabled 为 false,`__MSW_ENABLED__` 定义成字面量 false
    expect(viteConfigSource).toMatch(/command === 'serve' && env\.VITE_MSW_ENABLED === 'true'/)
    expect(viteConfigSource).toMatch(/__MSW_ENABLED__: JSON\.stringify\(mswEnabled\)/)
  })

  it('main.tsx 只在 __MSW_ENABLED__ 为真时加载联调通道;handler 自身不读开关', () => {
    expect(mainSource).toMatch(/import\.meta\.env\.DEV && typeof __MSW_ENABLED__ !== 'undefined' && __MSW_ENABLED__/)
    expect(mainSource).toContain("import('./mocks/browser')")
    // handler 若自己读开关,单测(`setupServer(...handlers)`)会被一起关掉:开关不归 handler 管
    expect(profileHandlerSource).not.toContain('import.meta.env.VITE_MSW_ENABLED')
  })

  it('单测环境不启动 Service Worker(MODE=test 短路,jsdom 下不会误红)', () => {
    expect(browserSource).toContain("import.meta.env.MODE === 'test'")
    expect(browserSource).toContain('if (!import.meta.env.DEV) return')
  })
})

// ── 经营端六组 handler 的注册位置(openspec 变更 add-manage-backoffice-pages 任务 7.1)──
//
// 父 agent 裁决是「按端点覆盖,不按服务前置」,所以这里不笼统断言「六个数组都在最前面」:
// ① 六个数组都必须完整注册;
// ② 覆盖清单(表)必须与六组实际声明的 (method, path) 一致 —— 新增 handler 时这条会红,
//    提醒作者回到 `handlers/index.ts` 重新判断位置;
// ③ 每个声明端点由**预期** handler 先命中:经营页需要不同行为的端点由 manage handler 先命中;
//    会让 S-02 / R-02 等既有页面读到窄样本的端点,则有意让既有域 handler 先命中;
// ④ fallback 始终收尾,今日推荐不被商品页的 `:itemId` 吞掉。

interface ManageHandlerGroup {
  readonly name: string
  readonly handlers: readonly HttpHandler[]
}

/** 六个 manage handler 数组与其归属名(表断言与「是否已注册」共用) */
const MANAGE_HANDLER_GROUPS: readonly ManageHandlerGroup[] = [
  { name: 'manage-dashboard', handlers: manageDashboardHandlers },
  { name: 'manage-license', handlers: manageLicenseHandlers },
  { name: 'manage-orders', handlers: manageOrdersHandlers },
  { name: 'manage-products', handlers: manageProductsHandlers },
  { name: 'manage-profile', handlers: manageProfileHandlers },
  { name: 'manage-seckill', handlers: manageSeckillHandlers },
]

/** handler → 归属名(只有 manage 组的 handler 有名字;既有域 handler 一律视为 `existing-domain`) */
const OWNER_BY_HANDLER = new Map<HttpHandler, string>(
  MANAGE_HANDLER_GROUPS.flatMap((group) =>
    group.handlers.map((handler): [HttpHandler, string] => [handler, group.name]),
  ),
)

/**
 * 把 handler 的匹配模式归一到契约路径(以 `*` 开头的通配模式,如 `*` + `/trade/orders`,
 * 以及 `<base>/trade/orders` → `/trade/orders`)。
 * 非字符串模式(自定义 predicate)返回 `null`;本文件的汇总 handler 全是字符串模式。
 */
function normalizedHandlerPath(path: unknown): string | null {
  if (typeof path !== 'string') return null
  if (path.startsWith('*')) return path.slice(1)
  if (apiBaseUrl !== '' && path.startsWith(apiBaseUrl)) return path.slice(apiBaseUrl.length)
  return path
}

/** handler 的身份键:`METHOD /契约路径`;无法归一时返回 `null` */
function handlerKey(handler: HttpHandler): string | null {
  const { method, path } = handler.info
  if (typeof method !== 'string') return null
  const normalized = normalizedHandlerPath(path)
  return normalized === null ? null : `${method.toUpperCase()} ${normalized}`
}

/**
 * 覆盖清单(父 agent 裁决要求写成可维护的表):
 * `firstOwner` 有两种取值——
 * - 某个 manage 组名:该端点必须由这一组先命中(经营页需要不同的行为);
 * - `existing-domain`:有意让既有域 handler 先命中(窄样本会破坏既有页面)。
 */
interface CoveredEndpoint {
  readonly method: 'GET' | 'POST' | 'PUT'
  readonly path: string
  readonly firstOwner: string
}

const COVERED_ENDPOINTS: readonly CoveredEndpoint[] = [
  // 订单页需要按 status 收窄后再分页:必须先于 trade.ts 与 manage-dashboard
  { method: 'GET', path: '/trade/orders', firstOwner: 'manage-orders' },
  // 订单页的三个状态迁移写操作:契约状态机是唯一边界,由 manage-orders 的状态化样本承接
  { method: 'POST', path: '/trade/orders/:orderId/cancel', firstOwner: 'manage-orders' },
  { method: 'POST', path: '/trade/orders/:orderId/ship', firstOwner: 'manage-orders' },
  { method: 'POST', path: '/trade/orders/:orderId/accept', firstOwner: 'manage-orders' },
  // 详情与时间轴(complete-trade-service 8.1):订单页详情抽屉按单读取,先于 trade.ts 的同路径样本
  { method: 'GET', path: '/trade/orders/:orderId', firstOwner: 'manage-orders' },
  { method: 'GET', path: '/trade/orders/:orderId/events', firstOwner: 'manage-orders' },
  // 商品页需要本商户样本与规格详情:必须先于 prod.ts
  { method: 'GET', path: '/prod/items/mine', firstOwner: 'manage-products' },
  { method: 'GET', path: '/prod/items/:itemId', firstOwner: 'manage-products' },
  { method: 'POST', path: '/prod/items/:itemId/delist', firstOwner: 'manage-products' },
  // 商品详情抽屉的规格与库存(PRD-4,不分页):prod.ts 未覆盖,由 manage-products 承接,
  // 只需排在 fallback 之前(G2 补齐开发态 mock)
  { method: 'GET', path: '/prod/items/:itemId/skus', firstOwner: 'manage-products' },
  // 秒杀页的两个只读端点:prod.ts 未覆盖,仍按裁决前置
  { method: 'GET', path: '/prod/seckill/activities', firstOwner: 'manage-seckill' },
  { method: 'GET', path: '/prod/seckill/activities/:actId', firstOwner: 'manage-seckill' },
  // 档案页的写请求:既有域没有 PUT 场景(原先落 fallback 5000),由 manage-profile 承接
  { method: 'PUT', path: '/cred/merchants/:merchantId', firstOwner: 'manage-profile' },
  { method: 'PUT', path: '/cred/merchants/:merchantId/price', firstOwner: 'manage-profile' },
  // 证照页的 OCR 两端点:aicore 没有既有 handler,由 manage-license 承接
  { method: 'POST', path: '/aicore/ocr', firstOwner: 'manage-license' },
  { method: 'GET', path: '/aicore/tasks/:taskId', firstOwner: 'manage-license' },
  // 工作台的窄样本只认一个商户编号,前置会让 S-02 其余商户 3006、并吞掉 /cred/merchants/audit;
  // 有意让通用 CRED handler 先命中(工作台的指标仍由通用数据正常渲染)
  { method: 'GET', path: '/cred/merchants/:merchantId', firstOwner: 'existing-domain' },
  { method: 'GET', path: '/cred/score/mine', firstOwner: 'existing-domain' },
]

describe('联调 handler:经营端六组 handler 的注册位置(任务 7.1)', () => {
  it('六个 manage handler 数组都已完整注册,且没有一条落到兜底之后', () => {
    const fallbackStart = handlers.indexOf(fallbackHandlers[0] as HttpHandler)
    expect(fallbackStart).toBeGreaterThanOrEqual(0)

    for (const group of MANAGE_HANDLER_GROUPS) {
      expect(group.handlers.length, `${group.name} 是空数组`).toBeGreaterThan(0)
      for (const handler of group.handlers) {
        const index = handlers.indexOf(handler)
        expect(index, `${group.name} 的 handler 未注册`).toBeGreaterThanOrEqual(0)
        expect(index, `${group.name} 的 handler 落在 fallback 之后`).toBeLessThan(fallbackStart)
      }
    }
  })

  it('覆盖清单与六组实际声明的 (method, path) 一致(新增 handler 时须同步更新清单)', () => {
    const declared = [
      ...new Set(
        MANAGE_HANDLER_GROUPS.flatMap((group) =>
          group.handlers.flatMap((handler) => {
            const key = handlerKey(handler)
            return key === null ? [] : [key]
          }),
        ),
      ),
    ].sort()
    const listed = COVERED_ENDPOINTS.map((row) => `${row.method} ${row.path}`).sort()

    expect(listed).toEqual(declared)
  })

  it('每个声明端点由预期 handler 先命中(按端点覆盖,不按服务前置)', () => {
    for (const row of COVERED_ENDPOINTS) {
      const key = `${row.method} ${row.path}`
      const first = handlers.find((handler) => handlerKey(handler) === key)
      expect(first, `${key} 没有任何 handler 命中`).toBeDefined()
      if (first === undefined) continue
      const owner = OWNER_BY_HANDLER.get(first) ?? 'existing-domain'
      expect(owner, `${key} 的首个命中者应为 ${row.firstOwner}`).toBe(row.firstOwner)
    }
  })

  it('今日推荐不被商品页的 :itemId 吞掉(本次注册不破坏首页数据)', () => {
    const first = handlers.find((handler) => handlerKey(handler) === 'GET /prod/items/recommended')
    expect(first, 'GET /prod/items/recommended 没有 handler 命中').toBeDefined()
    if (first === undefined) return
    expect(OWNER_BY_HANDLER.has(first)).toBe(false)
    expect(handlerKey(first)).toBe('GET /prod/items/recommended')
  })

  it('fallback 始终在最后,且数组尾部恰为 fallbackHandlers', () => {
    expect(handlers.slice(-fallbackHandlers.length)).toEqual([...fallbackHandlers])
  })
})

// ── assist 8 个 operation(openspec 变更 add-assistant-dock 任务 6.1)──────────
//
// 与 `services/assist/docs/openapi.yaml` 逐条对齐的运行时证据:
// 1. **8 个 operation 都由 `handlers/assist.ts` 承接**:逐条发真实请求,`code=0` 且 `data` 非空
//    (assist 不在 fallback 的 9 个前缀里,未注册的端点会被 `onUnhandledRequest: 'error'` 直接判错);
// 2. **字段对齐契约 schema**:`ChatReply` / `NavigateResult` / `RecommendResult` / `GuideResult` /
//    `OperateResult` / `QuickActionsResult` / `FeedbackResult` / `SessionClearResult` 的 required 字段
//    逐项断言(字段名、枚举取值、数值区间);
// 3. **chat 双模式**:JSON 返回完整 `ChatReply`;SSE 返回 `text/event-stream`,≥2 个 `token` 帧 +
//    每个动作一帧 `action` + 一帧 `done`(`done` 的 data 是完整 `ChatReply`),`error` 场景以
//    `event: error` 帧收尾且 HTTP 仍为 200(与 `api/chat.py` 同口径);
// 4. **快捷卡按角色**:CONSUMER 与 MERCHANT 的卡片不同,且与 `mocks/fixtures/assist.ts` 同源
//    (任务 6.2:handler 与用例共用一份 fixture,回复/候选不在 handler 里硬编码);
// 5. **错误分支**:缺参数 1001、意图未登记 3006、`error` 场景 5000。
//
// 状态纪律:`GET /assist/quick-actions` 的角色取自 `@minsheng/shared` 的内存会话,因此每条改角色的
// 用例末尾(以及本段 afterEach)都 `clearSession()` 复位,后续用例不依赖执行顺序、也不泄漏登录态。

/** 取响应头的原始请求:优先 `fetch`(msw/node 的 FetchInterceptor),缺失时退回 XHR 读 `getAllResponseHeaders` */
interface DetailedResponse {
  readonly status: number
  readonly contentType: string | null
  readonly text: string
}

const sendDetailed = async (path: string, init: RequestInit = {}): Promise<DetailedResponse> => {
  const url = `${ORIGIN}${path}`
  if (typeof fetch === 'function') {
    const response = await fetch(url, init)
    return {
      status: response.status,
      contentType: response.headers.get('content-type'),
      text: await response.text(),
    }
  }
  return await new Promise<DetailedResponse>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(init.method ?? 'GET', url, true)
    const headers = (init.headers ?? {}) as Record<string, string>
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
    xhr.onload = () =>
      resolve({
        status: xhr.status,
        contentType: xhr.getResponseHeader('content-type'),
        text: xhr.responseText,
      })
    xhr.onerror = () => reject(new Error(`请求失败(既无 fetch 也无法用 XHR):${url}`))
    xhr.send(typeof init.body === 'string' ? init.body : null)
  })
}

/** POST JSON 并保留响应头(SSE 用例要断言 `Content-Type: text/event-stream`) */
const postDetailed = (path: string, payload: unknown): Promise<DetailedResponse> =>
  sendDetailed(path, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify(payload),
  })

/** 一帧 SSE 的解析结果:注释帧(`: keep-alive`)的 `event` 与 `data` 都是 null */
interface ParsedSseFrame {
  readonly event: string | null
  readonly data: string | null
}

/** 按空行分帧,取 `event:` / `data:` 两行;注释帧(`:` 开头)不参与事件断言 */
const parseSseFrames = (raw: string): ParsedSseFrame[] => {
  const frames: ParsedSseFrame[] = []
  for (const block of raw.split('\n\n')) {
    if (block.trim() === '') continue
    let event: string | null = null
    let data: string | null = null
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue
      if (line.startsWith('event:')) event = line.slice('event:'.length).trim()
      else if (line.startsWith('data:')) data = line.slice('data:'.length).trim()
    }
    frames.push({ event, data })
  }
  return frames
}

/** 按角色登录(只用内存会话;`setSession` 是 `@minsheng/shared` 的唯一写入口) */
const signInAs = (role: 'CONSUMER' | 'MERCHANT'): void => {
  setSession({ token: 'mock-assist-token', roles: [role], primaryRole: role })
}

describe('联调 handler:assist 的 8 个 operation 已注册(任务 6.1)', () => {
  afterEach(() => {
    clearSession()
  })

  it('handler 覆盖契约声明的全部 8 个 assist operation', () => {
    // 与 `services/assist/docs/openapi.yaml` 的 paths 逐条对应(8 个前端 operation)
    const contractPaths: readonly (keyof assist.ContractPaths)[] = [
      '/assist/chat',
      '/assist/session',
      '/assist/navigate',
      '/assist/recommend',
      '/assist/guide',
      '/assist/operate',
      '/assist/quick-actions',
      '/assist/feedback',
    ]
    expect(contractPaths).toHaveLength(8)

    for (const [method, path] of [
      ['POST', '/assist/chat'],
      ['DELETE', '/assist/session'],
      ['POST', '/assist/navigate'],
      ['POST', '/assist/recommend'],
      ['POST', '/assist/guide'],
      ['POST', '/assist/operate'],
      ['GET', '/assist/quick-actions'],
      ['POST', '/assist/feedback'],
    ] as const) {
      const key = `${method} ${path}`
      const first = handlers.find((handler) => handlerKey(handler) === key)
      expect(first, `${key} 没有任何 handler 命中`).toBeDefined()
      // 不是兜底:assist 不在 fallback 的 9 个前缀里,未注册时 onUnhandledRequest 会直接判错
      expect(fallbackHandlers.includes(first as (typeof fallbackHandlers)[number])).toBe(false)
    }
  })

  it('8 个 operation 逐条返回 code=0,没有任何一条落到兜底或漏网', async () => {
    const operations: readonly (readonly [string, string, string?])[] = [
      ['POST', '/assist/chat', JSON.stringify({ message: '怎么投诉一家店？', stream: false })],
      ['DELETE', '/assist/session'],
      ['POST', '/assist/navigate', JSON.stringify({ intent: 'complaint' })],
      ['POST', '/assist/recommend', JSON.stringify({ category: '食材' })],
      ['POST', '/assist/guide', JSON.stringify({ query: '帮我选个化肥' })],
      ['POST', '/assist/operate', JSON.stringify({ intent: 'complaint' })],
      ['GET', '/assist/quick-actions'],
      [
        'POST',
        '/assist/feedback',
        JSON.stringify({ messageId: 'msg_g6_complaint_0001', useful: true }),
      ],
    ]
    expect(operations).toHaveLength(8)

    for (const [method, path, rawBody] of operations) {
      const init: RequestInit = { method }
      if (rawBody !== undefined) {
        init.headers = JSON_HEADERS
        init.body = rawBody
      }

      const { status, body } = await call<unknown>(path, init)
      expect(status, `${method} ${path} 的 HTTP 状态`).toBe(200)
      expect(body.code, `${method} ${path} 的 code`).toBe(0)
      expect(body.data, `${method} ${path} 的 data`).not.toBeNull()
    }
  })

  it('handler 不硬编码回复与候选:数据只来自 fixtures/assist(任务 6.2)', () => {
    // 回复正文与候选名称留在 fixture;handler 只做意图分派与信封组装
    expect(assistHandlerSource).toContain("from '../fixtures/assist'")
    expect(assistHandlerSource).not.toContain('投诉可以直接在平台发起')
    expect(assistHandlerSource).not.toContain('五常大米')
    expect(assistHandlerSource).not.toContain('帮我找附近的店')
  })
})

describe('联调 handler:assist 对话(JSON 与 SSE 双模式)', () => {
  afterEach(() => {
    clearSession()
  })

  it('POST /assist/chat(JSON)返回完整 ChatReply,字段与契约 required 一致', async () => {
    const { status, body } = await postJson<ChatReplyData>('/assist/chat', {
      message: '怎么投诉一家店？',
      stream: false,
      sessionId: 'sess_test_0001',
    })
    expect(status).toBe(200)
    expect(body.code).toBe(0)

    const expected = chatReplyFor('怎么投诉一家店？')
    const data = body.data
    // 契约 ChatReply.required = messageId / reply / disclaimer
    expect(data?.messageId).toBe(expected.messageId)
    expect(data?.reply).toBe(expected.reply)
    expect(data?.disclaimer).toBe(ASSIST_DISCLAIMER)
    // sessionId 回显请求值(契约「新建会话时返回」)
    expect(data?.sessionId).toBe('sess_test_0001')
    // intentType 取契约 IntentType 的六个枚举值之一
    expect(['FAQ', 'NAVIGATE', 'RECOMMEND', 'CLARIFY', 'OPERATE', 'FALLBACK']).toContain(
      data?.intentType,
    )

    // 契约 Citation.required = source;ChatAction.required = type / title
    expect(data?.citations?.[0]?.source).toContain('D-02')
    expect(data?.suggestions?.length ?? 0).toBeGreaterThan(0)
    const action = data?.actions?.[0]
    expect(action?.type).toBe('NAVIGATE')
    expect(action?.title).toContain('我要投诉')
    expect(action?.route).toBe('/complaints/new')
    expect(action?.needConfirm).toBe(true)
  })

  it('POST /assist/chat 空 message 返回 1001(参数错误,data 为 null)', async () => {
    const { body } = await postJson<never>('/assist/chat', { message: '   ', stream: false })
    expect(body.code).toBe(1001)
    expect(body.data).toBeNull()
  })

  it('POST /assist/chat(SSE)返回 text/event-stream:≥2 个 token + 1 个 action + 1 个 done', async () => {
    const response = await postDetailed('/assist/chat', {
      message: '怎么投诉一家店？',
      stream: true,
    })
    expect(response.status).toBe(200)
    expect(response.contentType).toContain('text/event-stream')

    const frames = parseSseFrames(response.text)
    const tokens = frames.filter((frame) => frame.event === 'token')
    const actions = frames.filter((frame) => frame.event === 'action')
    const done = frames.filter((frame) => frame.event === 'done')

    expect(tokens.length).toBeGreaterThanOrEqual(2)
    expect(actions).toHaveLength(1)
    expect(done).toHaveLength(1)
    expect(frames.some((frame) => frame.event === 'error')).toBe(false)

    // 增量 token 拼起来必须等于 done 帧里的完整回答
    const streamed = tokens
      .map((frame) => JSON.parse(frame.data ?? '{}') as { text: string })
      .map((payload) => payload.text)
      .join('')
    const reply = JSON.parse(done[0]?.data ?? '{}') as ChatReplyData
    expect(streamed).toBe(reply.reply)
    expect(reply.reply).toBe(chatReplyFor('怎么投诉一家店？').reply)
    expect(reply.disclaimer).toBe(ASSIST_DISCLAIMER)

    // action 帧的数据就是 ChatAction 本身(不是包在信封里的)
    const action = JSON.parse(actions[0]?.data ?? '{}') as ChatActionData
    expect(action).toEqual(chatReplyFor('怎么投诉一家店？').actions?.[0])

    // 等待期保活注释帧(后端 chat.py 的 `: keep-alive`)
    expect(response.text).toContain(SSE_KEEP_ALIVE_FRAME)
  })

  it('error 场景下 SSE 以 event: error 帧收尾,HTTP 仍为 200 且含 code=5000', async () => {
    setMockScenario('error')
    const response = await postDetailed('/assist/chat', { message: '怎么投诉', stream: true })
    expect(response.status).toBe(200)
    expect(response.contentType).toContain('text/event-stream')

    const frames = parseSseFrames(response.text)
    expect(frames).toHaveLength(1)
    expect(frames[0]?.event).toBe('error')
    const envelope = JSON.parse(frames[0]?.data ?? '{}') as {
      code: number
      data: null
      traceId: string
      timestamp: string
    }
    expect(envelope.code).toBe(5000)
    expect(envelope.data).toBeNull()
    expect(typeof envelope.traceId).toBe('string')
    expect(Number.isNaN(Date.parse(envelope.timestamp))).toBe(false)
  })
})

describe('联调 handler:assist 意图执行(跳转 / 推荐 / 导购 / 代做)', () => {
  afterEach(() => {
    clearSession()
  })

  it('POST /assist/navigate 返回白名单路由与二次确认标记;未登记意图 3006、缺 intent 1001', async () => {
    const found = await postJson<NavigateResultData>('/assist/navigate', { intent: 'complaint' })
    expect(found.body.code).toBe(0)
    const data = found.body.data
    // 契约 NavigateResult.required = route / needConfirm
    expect(data?.route).toBe('/complaints/new')
    expect(data?.needConfirm).toBe(true)
    expect(data?.confirmText).toContain('我要投诉')
    expect(data?.title).toBe('我要投诉')

    for (const intent of ['no_such_intent', 'constructor', '__proto__']) {
      const missing = await postJson<never>('/assist/navigate', { intent })
      expect(missing.body.code, intent).toBe(3006)
      expect(missing.body.data, intent).toBeNull()
    }

    const noIntent = await postJson<never>('/assist/navigate', {})
    expect(noIntent.body.code).toBe(1001)
  })

  it('POST /assist/recommend 返回候选与透明理由,trustedOnly 收窄,候选不足如实提示', async () => {
    const { body } = await postJson<RecommendResultData>('/assist/recommend', { category: '食材' })
    expect(body.code).toBe(0)
    const data = body.data
    // 契约 RecommendResult.required = candidates / insufficient
    expect(data?.insufficient).toBe(false)
    expect(data?.candidates).toHaveLength(DEMO_CANDIDATES.length)
    // 与 fixture 同源:条目与顺序都来自 DEMO_CANDIDATES(40/30/20/10 规则排序后的演示候选)
    expect(data?.candidates?.map((candidate) => candidate.itemId)).toEqual(
      DEMO_CANDIDATES.map((candidate) => candidate.itemId),
    )

    for (const candidate of data?.candidates ?? []) {
      // 契约 Candidate.required = itemId / name / price / creditScore / traceComplete / reasons
      expect(candidate.itemId.length).toBeGreaterThan(0)
      expect(candidate.name.length).toBeGreaterThan(0)
      expect(typeof candidate.price).toBe('number')
      expect(candidate.creditScore).toBeGreaterThanOrEqual(80)
      expect(candidate.creditScore).toBeLessThanOrEqual(100)
      expect(candidate.traceComplete).toBe(true)
      expect(candidate.reasons.length).toBeGreaterThan(0)
      if (candidate.reviewRate !== undefined) {
        expect(candidate.reviewRate).toBeGreaterThanOrEqual(0)
        expect(candidate.reviewRate).toBeLessThanOrEqual(1)
      }
    }

    const trusted = await postJson<RecommendResultData>('/assist/recommend', {
      category: '食材',
      trustedOnly: true,
    })
    expect(trusted.body.data?.candidates?.every((candidate) => candidate.creditScore >= 90)).toBe(
      true,
    )
    expect(trusted.body.data?.candidates?.length).toBeLessThan(DEMO_CANDIDATES.length)

    const scarce = await postJson<RecommendResultData>('/assist/recommend', { category: '酒类' })
    expect(scarce.body.data?.insufficient).toBe(true)
    expect(scarce.body.data?.candidates).toHaveLength(0)
    expect(scarce.body.data?.notice).toBe(INSUFFICIENT_NOTICE)
  })

  it('POST /assist/guide 未答返回模板追问,已答返回 ≤5 条带理由对比', async () => {
    const asked = await postJson<GuideResultData>('/assist/guide', { query: '帮我选个化肥' })
    expect(asked.body.code).toBe(0)
    expect(asked.body.data?.comparisons ?? []).toHaveLength(0)
    const clarifications = asked.body.data?.clarifications ?? []
    expect(clarifications.length).toBeGreaterThan(0)
    for (const question of clarifications) {
      // 契约 ClarifyQuestion.required = key / question / skippable
      expect(question.key.length).toBeGreaterThan(0)
      expect(question.question.length).toBeGreaterThan(0)
      expect(typeof question.skippable).toBe('boolean')
    }

    const answered = await postJson<GuideResultData>('/assist/guide', {
      query: '帮我选个化肥',
      answers: { purpose: '玉米追肥', budget: '100 元以内' },
    })
    const comparisons = answered.body.data?.comparisons ?? []
    expect(comparisons.length).toBeGreaterThan(0)
    // 契约 GuideResult.comparisons 的 maxItems = 5
    expect(comparisons.length).toBeLessThanOrEqual(5)
    expect(answered.body.data?.clarifications ?? []).toHaveLength(0)
    for (const comparison of comparisons) {
      // 契约 GuideComparison.required 全部字段
      expect(comparison.itemId.length).toBeGreaterThan(0)
      expect(typeof comparison.price).toBe('number')
      expect(comparison.creditScore).toBeGreaterThanOrEqual(0)
      expect(comparison.creditScore).toBeLessThanOrEqual(100)
      expect(comparison.traceComplete).toBe(true)
      expect(comparison.reviewRate).toBeGreaterThanOrEqual(0)
      expect(comparison.reviewRate).toBeLessThanOrEqual(1)
      expect(comparison.reasons.length).toBeGreaterThan(0)
    }

    // 全部跳过(空答案对象)等价于「还没答」,仍返回追问而不是硬给对比
    const skipped = await postJson<GuideResultData>('/assist/guide', {
      query: '帮我选个化肥',
      answers: {},
    })
    expect(skipped.body.data?.clarifications?.length ?? 0).toBeGreaterThan(0)
  })

  it('POST /assist/operate 消费者投诉只给步骤卡(不承诺跳转),非安全操作同样只给步骤卡', async () => {
    // design D10:消费者「我要投诉」在 A 阶段只走 FAQ + 人工入口/步骤 —— S-09 `/complaints/new`
    // 属 shared/out-of-scope,不在前端助手白名单,因此**不下发 route**,否则 ActionCards 反查失败,
    // 消费者只会看到「目标不可达」的 OPERATE 卡(G5 报告的 mock fixture 白名单漂移)
    const complaint = await postJson<OperateResultData>('/assist/operate', { intent: 'complaint' })
    expect(complaint.body.code).toBe(0)
    // 契约 OperateResult.required = autoExecute
    expect(complaint.body.data?.autoExecute).toBe(false)
    expect(complaint.body.data?.route).toBeUndefined()
    expect(complaint.body.data?.highlight).toBeUndefined()
    expect(complaint.body.data?.disclaimer).toBe(ASSIST_DISCLAIMER)

    const complaintSteps = complaint.body.data?.steps ?? []
    expect(complaintSteps.length).toBeGreaterThan(0)
    for (const step of complaintSteps) {
      // 契约 OperateStep.required = no / text
      expect(step.no).toBeGreaterThanOrEqual(1)
      expect(step.text.length).toBeGreaterThan(0)
      // 步骤卡只是说明文案:不带可跳转 route(尤其不能把白名单外的 S-09 塞进步骤里)
      expect(step.route).toBeUndefined()
    }

    const guided = await postJson<OperateResultData>('/assist/operate', {
      intent: 'complaint_progress',
    })
    expect(guided.body.data?.autoExecute).toBe(false)
    expect(guided.body.data?.route ?? null).toBeNull()
    const steps = guided.body.data?.steps ?? []
    expect(steps.length).toBeGreaterThan(0)
    for (const step of steps) {
      // 契约 OperateStep.required = no / text
      expect(step.no).toBeGreaterThanOrEqual(1)
      expect(step.text.length).toBeGreaterThan(0)
    }

    const unknown = await postJson<never>('/assist/operate', { intent: 'no_such_action' })
    expect(unknown.body.code).toBe(3006)
    expect(unknown.body.data).toBeNull()

    const noIntent = await postJson<never>('/assist/operate', {})
    expect(noIntent.body.code).toBe(1001)
  })

  it('代做 fixture 的可跳转 route 只落在 6 条 in-scope 白名单页(经营/监管路由不变)', () => {
    // 与注册表同源(design D10):manage 三条 + supervise 三条 = A 阶段已对齐的 6 条白名单,
    // 代做结果只允许把 route 指向它们;fixture 与注册表任一侧漂移都会在这里红
    const inScopeRoutes = assistantWhitelistFor(['MERCHANT', 'REGULATOR']).map(
      (entry) => entry.path,
    )
    expect(inScopeRoutes).toEqual([
      '/workspace',
      '/manage/products',
      '/manage/orders',
      '/supervise',
      '/supervise/archives',
      '/supervise/funds',
    ])
    for (const [intent, result] of OPERATE_RESULTS) {
      if (result.route === undefined) continue
      expect(inScopeRoutes, `代做意图 ${intent} 的 route 不在助手白名单`).toContain(result.route)
    }
  })
})

describe('联调 handler:assist 快捷卡按角色下发与四态(任务 6.1)', () => {
  afterEach(() => {
    clearSession()
  })

  it('GET /assist/quick-actions 按角色下发:CONSUMER 与 MERCHANT 的卡片不同', async () => {
    // 无会话时按 CONSUMER 兜底(浮窗只在有角色时挂载,兜底只为联调可读)
    clearSession()
    const consumer = await call<QuickActionsData>('/assist/quick-actions')
    expect(consumer.body.code).toBe(0)
    const consumerCards = consumer.body.data?.actions ?? []
    expect(consumerCards.map((card) => card.key)).toEqual(
      quickActionsFor(['CONSUMER']).map((card) => card.key),
    )
    expect(consumerCards.length).toBeGreaterThan(0)

    signInAs('MERCHANT')
    const merchant = await call<QuickActionsData>('/assist/quick-actions')
    expect(merchant.body.code).toBe(0)
    const merchantCards = merchant.body.data?.actions ?? []
    expect(merchantCards.map((card) => card.key)).toEqual(
      quickActionsFor(['MERCHANT']).map((card) => card.key),
    )
    expect(merchantCards.length).toBeGreaterThan(0)

    // 角色差异:两份清单不相等,消费者专属卡不下发给商户,反之亦然
    expect(merchantCards.map((card) => card.key)).not.toEqual(
      consumerCards.map((card) => card.key),
    )
    expect(merchantCards.some((card) => card.key === 'nearby_store')).toBe(false)
    expect(consumerCards.some((card) => card.key === 'merchant_onboard')).toBe(false)

    // 契约 QuickAction.required = key / label / intent(icon 可选)
    for (const card of [...consumerCards, ...merchantCards]) {
      expect(card.key.length).toBeGreaterThan(0)
      expect(card.label.length).toBeGreaterThan(0)
      expect(card.intent.length).toBeGreaterThan(0)
    }
  })

  it('empty 场景下快捷卡为空数组,页面仍可渲染空态', async () => {
    setMockScenario('empty')
    const { body } = await call<QuickActionsData>('/assist/quick-actions')
    expect(body.code).toBe(0)
    expect(body.data?.actions).toHaveLength(0)
  })

  it('error 场景下 7 个 JSON operation 一律 5000 且 data 为 null(页面错误态可验证)', async () => {
    setMockScenario('error')
    // SSE 的 error 分支单独断言(以 error 帧收尾、HTTP 200),这里只覆盖 JSON / 无体 operation
    const operations: readonly (readonly [string, string, string?])[] = [
      ['POST', '/assist/chat', JSON.stringify({ message: '怎么投诉', stream: false })],
      ['DELETE', '/assist/session'],
      ['POST', '/assist/navigate', JSON.stringify({ intent: 'complaint' })],
      ['POST', '/assist/recommend', JSON.stringify({ category: '食材' })],
      ['POST', '/assist/guide', JSON.stringify({ query: '帮我选个化肥' })],
      ['POST', '/assist/operate', JSON.stringify({ intent: 'complaint' })],
      ['GET', '/assist/quick-actions'],
    ]

    for (const [method, path, rawBody] of operations) {
      const init: RequestInit = { method }
      if (rawBody !== undefined) {
        init.headers = JSON_HEADERS
        init.body = rawBody
      }
      const { body } = await call<never>(path, init)
      expect(body.code, `${method} ${path} 的 code`).toBe(5000)
      expect(body.data, `${method} ${path} 的 data`).toBeNull()
    }
  })
})

describe('联调 handler:assist 会话清理与反馈', () => {
  afterEach(() => {
    clearSession()
  })

  it('DELETE /assist/session 返回 CLEARED,重复调用同结果(契约幂等)', async () => {
    for (let round = 0; round < 2; round += 1) {
      const { body } = await call<SessionClearData>('/assist/session', { method: 'DELETE' })
      expect(body.code).toBe(0)
      expect(body.data?.status).toBe(SESSION_CLEAR_RESULT.status)
    }
  })

  it('POST /assist/feedback 返回 RECEIVED;缺 messageId / useful 返回 1001', async () => {
    const accepted = await postJson<FeedbackResultData>('/assist/feedback', {
      messageId: 'msg_g6_complaint_0001',
      useful: true,
      comment: '希望步骤更详细',
    })
    expect(accepted.body.code).toBe(0)
    // 契约 FeedbackResult.required = status,枚举只有 RECEIVED
    expect(accepted.body.data?.status).toBe(FEEDBACK_RESULT.status)

    // useful=false 同样是合法提交(只是结论不同)
    const negative = await postJson<FeedbackResultData>('/assist/feedback', {
      messageId: 'msg_g6_complaint_0001',
      useful: false,
    })
    expect(negative.body.code).toBe(0)
    expect(negative.body.data?.status).toBe('RECEIVED')

    const noMessage = await postJson<never>('/assist/feedback', { useful: true })
    expect(noMessage.body.code).toBe(1001)
    expect(noMessage.body.data).toBeNull()

    const noUseful = await postJson<never>('/assist/feedback', {
      messageId: 'msg_g6_complaint_0001',
    })
    expect(noUseful.body.code).toBe(1001)
    expect(noUseful.body.data).toBeNull()
  })
})