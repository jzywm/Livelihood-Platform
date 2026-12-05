import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ApiBody, ApiData } from '../../internal/api-types'
import { deriveEndpointNames } from '../../internal/naming'
import type { HttpMethod } from '../../internal/naming'
import { API_CODE_SUCCESS, setTransportAdapter } from '../../request'
import type { TransportAdapterConfig } from '../../transport'
import * as endpoints from './index'

/**
 * prod 服务端点用例(任务 3.8):表驱动,每个导出函数至少一条
 * 「路径 / 方法 / 参数正确 + 返回值解包」用例。
 *
 * 三条断言口径来自本变更的调用契约:
 * - 路径参数进 URL、查询参数进 query 串(GET 用 query、写操作用 body);
 * - 一律经 `request()` 发请求,故断言的是传输层收到的 URL / 方法 / 请求体,不自建第二套通道;
 * - 信封在 `request()` 内解开,端点函数直接返回 `data`,用例断言它与造好的响应一致。
 *
 * 夹具类型不用手写:`ApiBody` 校验请求体,`ApiData` 校验响应体,二者都取自生成物;
 * 函数名不写死期望值,而是与 `naming.ts` 的派生结果对照(design.md D3)。
 *
 * 假 adapter 是传输层既有注入点(与 `src/internal/endpoint-usage.test.ts`、`request.test.ts` 同款),
 * 生产代码里不出现。
 */

interface RecordedCall {
  readonly url: string
  readonly method?: string
  readonly data?: string
  readonly headers: Record<string, string>
}

interface AdapterResult {
  readonly status: number
  readonly data: unknown
}

type Responder = (call: RecordedCall) => AdapterResult

let calls: RecordedCall[] = []

/** 成功信封:`request()` 解包后返回里面的 data */
const envelopeBody = (data: unknown): unknown => ({
  code: API_CODE_SUCCESS,
  message: 'ok',
  data,
  traceId: 'trace-prod-1',
  timestamp: '2026-01-15T10:30:00Z',
})

const ok = (data: unknown): AdapterResult => ({ status: 200, data: envelopeBody(data) })

let respond: Responder = () => ok(null)

const testAdapter = async (config: TransportAdapterConfig): Promise<AdapterResult> => {
  const call: RecordedCall = {
    url: config.url,
    method: config.method,
    data: config.data,
    headers: config.headers,
  }
  calls.push(call)
  return respond(call)
}

/** 头名大小写不敏感读取(axios 会把头规范化) */
const headerOf = (name: string): string | undefined => {
  const call = calls[calls.length - 1]
  if (call === undefined) return undefined
  const key = Object.keys(call.headers).find((item) => item.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : call.headers[key]
}

beforeEach(() => {
  calls = []
  respond = () => ok(null)
  setTransportAdapter(testAdapter)
})

afterEach(() => {
  setTransportAdapter(null)
})

// ── 请求体夹具:用生成物的 `ApiBody` 校验(不手写同形类型)────────────────────────────

const itemCreateBody = {
  supplierId: 's_20260825001',
  category: 'agri',
  batchId: 'b_20260901001',
  reportKeys: ['oss/report/2026/09/detect001.pdf'],
  name: 'seed 50kg',
  spec: '50kg/bag',
  price: '128.00',
  unit: 'bag',
  imageKeys: ['oss/item/2026/09/001.jpg'],
} satisfies ApiBody<'/prod/items', 'post'>

const assistBody = {
  category: 'agri',
  purpose: 'autumn wheat topdressing',
  quantity: '20 bag',
  budget: '3000 CNY',
  trustOnly: true,
  lng: 116.4,
  lat: 39.9,
} satisfies ApiBody<'/prod/assist', 'post'>

const favoriteBody = {
  targetType: 'ITEM',
  targetId: 'item_20260901001',
} satisfies ApiBody<'/prod/favorites', 'post'>

const inquiryBody = {
  supplierId: 's_20260825001',
  itemId: 'item_20260901001',
  content: 'bulk price and lead time for 20 bags',
  quantity: '20 bag',
  budget: '3000 CNY',
} satisfies ApiBody<'/prod/inquiries', 'post'>

const seckillOrderBody = {
  quantity: 1,
} satisfies ApiBody<'/prod/seckill/activities/{actId}/order', 'post'>

/** 秒杀扣减的幂等键(与小程序 `use-seckill.ts` 的 `prod.seckill` 场景同一形态) */
const SECKILL_DEDUCT_KEY = 'prod.seckill:123e4567-e89b-42d3-a456-426614174000'

const reviewBody = {
  action: 'REJECT',
  reason: '检测报告已过期，请补充近 6 个月内的报告',
} satisfies ApiBody<'/prod/items/{itemId}/review', 'post'>

// ── 端点表:18 个 operation 各一行 ───────────────────────────────────────────────

interface EndpointCase {
  /** 端点函数名(必须等于 naming.ts 对该 (方法, 路径) 的派生结果) */
  readonly name: keyof typeof endpoints
  readonly method: HttpMethod
  /** 契约路径(`{param}` 只是类型键) */
  readonly path: string
  /** 按契约给最小合法参数后真正调用端点函数 */
  readonly call: () => Promise<unknown>
  /** 传输层应收到的 URL(路径参数已替换、查询参数已拼接) */
  readonly expectedUrl: string
  /** 写操作应发出的 JSON 体;GET 无请求体 */
  readonly expectedBody?: unknown
  /** 契约声明 `Idempotency-Key` 的写操作应原样透传的键(complete-miniprogram-consumer 7.4) */
  readonly expectedIdempotencyKey?: string
  /** 造好的成功信封 data(类型经 `ApiData` 校验),也是端点函数的返回值 */
  readonly response: unknown
}

const itemId = 'item_20260901001'
const supplierId = 's_20260825001'
const favoriteId = 'fav_8f7e6d5c4b3a'
const inquiryId = 'inq_8f7e6d5c4b3a'
const seckillActId = 'act_20261111001'

/** 秒杀活动条目(PRD-6/7 同构):商品部分复用选品广场 `MarketItem`(D3) */
const seckillActivity = {
  actId: seckillActId,
  item: {
    itemId,
    name: 'seed 50kg',
    category: 'agri',
    price: '128.00',
    unit: 'bag',
    supplierName: 'XX agri',
    creditScore: 92,
    traceComplete: true,
  },
  seckillPrice: '99.00',
  totalStock: 100,
  remainingStock: 37,
  soldRatio: 0.63,
  purchaseLimit: 2,
  status: 'ONGOING',
  startAt: '2026-11-11T00:00:00Z',
  endAt: '2026-11-11T02:00:00Z',
} satisfies ApiData<'/prod/seckill/activities/{actId}', 'get'>['activity']

const ENDPOINT_CASES: readonly EndpointCase[] = [
  {
    name: 'listItems',
    method: 'GET',
    path: '/prod/items',
    call: () =>
      endpoints.listItems({
        page: 1,
        pageSize: 20,
        category: 'agri',
        creditMin: 90,
        traceFull: true,
        priceMin: '100.00',
        priceMax: '200.00',
        lng: 116.4,
        lat: 39.9,
        distanceKm: 50,
        sortBy: 'CREDIT',
        sortOrder: 'DESC',
        keyword: 'seed',
      }),
    expectedUrl:
      '/prod/items?page=1&pageSize=20&category=agri&creditMin=90&traceFull=true' +
      '&priceMin=100.00&priceMax=200.00&lng=116.4&lat=39.9&distanceKm=50' +
      '&sortBy=CREDIT&sortOrder=DESC&keyword=seed',
    response: {
      list: [
        {
          itemId,
          name: 'seed 50kg',
          category: 'agri',
          price: '128.00',
          unit: 'bag',
          supplierName: 'XX agri',
          creditScore: 92,
          traceComplete: true,
          imageKeys: ['oss/item/2026/09/001.jpg'],
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    } satisfies ApiData<'/prod/items', 'get'>,
  },
  {
    name: 'createItems',
    method: 'POST',
    path: '/prod/items',
    call: () => endpoints.createItems(itemCreateBody),
    expectedUrl: '/prod/items',
    expectedBody: itemCreateBody,
    response: {
      itemId,
      status: 'REVIEWING',
    } satisfies ApiData<'/prod/items', 'post'>,
  },
  {
    name: 'listItemsMine',
    method: 'GET',
    path: '/prod/items/mine',
    call: () => endpoints.listItemsMine({ page: 1, pageSize: 20, status: 'LISTED' }),
    expectedUrl: '/prod/items/mine?page=1&pageSize=20&status=LISTED',
    response: {
      list: [
        {
          itemId,
          name: 'seed 50kg',
          category: 'agri',
          price: '128.00',
          unit: 'bag',
          status: 'LISTED',
          createdAt: '2026-09-01T10:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    } satisfies ApiData<'/prod/items/mine', 'get'>,
  },
  {
    name: 'getItems',
    method: 'GET',
    path: '/prod/items/{itemId}',
    call: () => endpoints.getItems(itemId),
    expectedUrl: `/prod/items/${itemId}`,
    response: {
      item: {
        itemId,
        name: 'seed 50kg',
        category: 'agri',
        price: '128.00',
        unit: 'bag',
        spec: '50kg/bag',
        images: ['oss/item/2026/09/001.jpg'],
        batchId: 'b_20260901001',
        traceCode: 'MZ-AGR-B20260901-01',
        reportKeys: ['oss/report/2026/09/detect001.pdf'],
        creditScore: 92,
        supplierId,
        supplierName: 'XX agri',
        status: 'LISTED',
        riskNotice: '该商品关联资质将于 30 天内到期',
      },
      supplierProfile: {
        supplierId,
        name: 'XX agri',
        category: 'agri',
        creditScore: 92,
        trusted: true,
        reviewRate: 0.96,
        redblackStatus: 'RED',
        itemCount: 12,
      },
    } satisfies ApiData<'/prod/items/{itemId}', 'get'>,
  },
  {
    name: 'getItemsSkus',
    method: 'GET',
    path: '/prod/items/{itemId}/skus',
    call: () => endpoints.getItemsSkus(itemId),
    expectedUrl: `/prod/items/${itemId}/skus`,
    response: {
      itemId,
      skus: [
        {
          skuId: 'sku_20260901001',
          spec: '50kg/袋',
          price: '128.00',
          stock: 120,
          available: true,
        },
      ],
    } satisfies ApiData<'/prod/items/{itemId}/skus', 'get'>,
  },
  {
    name: 'getItemsReviews',
    method: 'GET',
    path: '/prod/items/{itemId}/reviews',
    call: () => endpoints.getItemsReviews(itemId, { page: 1, pageSize: 20 }),
    expectedUrl: `/prod/items/${itemId}/reviews?page=1&pageSize=20`,
    response: {
      itemId,
      reviewCount: 128,
      positiveRate: '0.9600',
      page: 1,
      pageSize: 20,
      total: 128,
      items: [
        {
          reviewId: 'rv_20260905001',
          orderId: 'O-20260904001',
          rating: 5,
          content: '到货快，包装完好',
          buyerNameMasked: '李**',
          createdAt: '2026-09-05T10:00:00Z',
        },
      ],
    } satisfies ApiData<'/prod/items/{itemId}/reviews', 'get'>,
  },
  {
    name: 'delistItems',
    method: 'POST',
    path: '/prod/items/{itemId}/delist',
    call: () => endpoints.delistItems(itemId),
    expectedUrl: `/prod/items/${itemId}/delist`,
    response: {
      itemId,
      status: 'DELISTED',
      delistedAt: '2026-09-05T10:00:00Z',
    } satisfies ApiData<'/prod/items/{itemId}/delist', 'post'>,
  },
  {
    name: 'reviewItems',
    method: 'POST',
    path: '/prod/items/{itemId}/review',
    call: () => endpoints.reviewItems(itemId, reviewBody),
    expectedUrl: `/prod/items/${itemId}/review`,
    expectedBody: reviewBody,
    response: {
      itemId,
      status: 'DRAFT',
      reviewedAt: '2026-09-01T12:00:00Z',
      reviewedBy: '审****01',
      reason: reviewBody.reason,
    } satisfies ApiData<'/prod/items/{itemId}/review', 'post'>,
  },
  {
    name: 'getSuppliers',
    method: 'GET',
    path: '/prod/suppliers/{supplierId}',
    call: () => endpoints.getSuppliers(supplierId),
    expectedUrl: `/prod/suppliers/${supplierId}`,
    response: {
      supplierProfile: {
        supplierId,
        name: 'XX agri',
        category: 'agri',
        creditScore: 92,
        trusted: true,
        reviewRate: 0.96,
        redblackStatus: 'NONE',
        itemCount: 12,
      },
      creditDims: [{ name: '资质合规', weight: 0.3, score: 95 }],
      qualifications: [
        {
          type: '经营许可证',
          name: '农药经营许可证',
          no: '冀农经许****21',
          validTo: '2027-03-31',
        },
      ],
      items: [
        {
          itemId,
          name: 'seed 50kg',
          category: 'agri',
          price: '128.00',
          creditScore: 92,
          traceComplete: true,
        },
      ],
    } satisfies ApiData<'/prod/suppliers/{supplierId}', 'get'>,
  },
  {
    name: 'createAssist',
    method: 'POST',
    path: '/prod/assist',
    call: () => endpoints.createAssist(assistBody),
    expectedUrl: '/prod/assist',
    expectedBody: assistBody,
    response: {
      candidates: [
        {
          supplierId,
          supplierName: 'XX agri',
          creditScore: 92,
          creditDims: [{ name: '资质合规', weight: 0.3, score: 95 }],
          trusted: true,
          priceRange: '128~135 CNY/bag',
          traceComplete: true,
          detectionReport: [{ name: 'seed quality report', validTo: '2026-12-31' }],
          fulfillmentRate: 0.98,
          distanceKm: 12.5,
          itemIds: [itemId],
        },
      ],
      insufficient: false,
      notice: '当前品类符合标准的在售供应商较少',
    } satisfies ApiData<'/prod/assist', 'post'>,
  },
  {
    name: 'listFavorites',
    method: 'GET',
    path: '/prod/favorites',
    call: () => endpoints.listFavorites({ page: 1, pageSize: 20, targetType: 'SUPPLIER' }),
    expectedUrl: '/prod/favorites?page=1&pageSize=20&targetType=SUPPLIER',
    response: {
      list: [
        {
          favoriteId,
          targetType: 'SUPPLIER',
          targetId: supplierId,
          name: 'XX agri',
          createdAt: '2026-09-01T10:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    } satisfies ApiData<'/prod/favorites', 'get'>,
  },
  {
    name: 'createFavorites',
    method: 'POST',
    path: '/prod/favorites',
    call: () => endpoints.createFavorites(favoriteBody),
    expectedUrl: '/prod/favorites',
    expectedBody: favoriteBody,
    response: { favoriteId } satisfies ApiData<'/prod/favorites', 'post'>,
  },
  {
    name: 'createInquiries',
    method: 'POST',
    path: '/prod/inquiries',
    call: () => endpoints.createInquiries(inquiryBody),
    expectedUrl: '/prod/inquiries',
    expectedBody: inquiryBody,
    response: { inquiryId, status: 'PENDING' } satisfies ApiData<'/prod/inquiries', 'post'>,
  },
  {
    name: 'listInquiries',
    method: 'GET',
    path: '/prod/inquiries',
    call: () => endpoints.listInquiries({ page: 1, pageSize: 20, status: 'PENDING' }),
    expectedUrl: '/prod/inquiries?page=1&pageSize=20&status=PENDING',
    response: {
      list: [
        {
          inquiryId,
          supplierId,
          itemId,
          content: 'bulk price and lead time for 20 bags',
          status: 'PENDING',
          createdAt: '2026-09-01T10:00:00Z',
        },
      ],
      total: 1,
      page: 1,
      pageSize: 20,
    } satisfies ApiData<'/prod/inquiries', 'get'>,
  },
  {
    name: 'listItemsRecommended',
    method: 'GET',
    path: '/prod/items/recommended',
    call: () => endpoints.listItemsRecommended({ page: 1, pageSize: 6, category: 'agri' }),
    expectedUrl: '/prod/items/recommended?page=1&pageSize=6&category=agri',
    response: {
      list: [
        {
          itemId,
          name: 'seed 50kg',
          category: 'agri',
          price: '128.00',
          creditScore: 92,
          traceComplete: true,
        },
      ],
      total: 1,
      page: 1,
      pageSize: 6,
    } satisfies ApiData<'/prod/items/recommended', 'get'>,
  },
  {
    name: 'listSeckillActivities',
    method: 'GET',
    path: '/prod/seckill/activities',
    call: () => endpoints.listSeckillActivities({ page: 1, pageSize: 20, status: 'ONGOING' }),
    expectedUrl: '/prod/seckill/activities?page=1&pageSize=20&status=ONGOING',
    response: {
      list: [seckillActivity],
      total: 1,
      page: 1,
      pageSize: 20,
    } satisfies ApiData<'/prod/seckill/activities', 'get'>,
  },
  {
    name: 'getSeckillActivities',
    method: 'GET',
    path: '/prod/seckill/activities/{actId}',
    call: () => endpoints.getSeckillActivities(seckillActId),
    expectedUrl: `/prod/seckill/activities/${seckillActId}`,
    response: {
      activity: seckillActivity,
      serverTime: '2026-11-11T00:30:00Z',
      myPurchasedQuantity: 1,
    } satisfies ApiData<'/prod/seckill/activities/{actId}', 'get'>,
  },
  {
    name: 'createSeckillActivitiesOrder',
    method: 'POST',
    path: '/prod/seckill/activities/{actId}/order',
    // 秒杀扣减已登记进 `IDEMPOTENT_WRITES`(7.4):开发态缺键直接失败,与小程序端一致须显式给键
    call: () =>
      endpoints.createSeckillActivitiesOrder(seckillActId, seckillOrderBody, SECKILL_DEDUCT_KEY),
    expectedUrl: `/prod/seckill/activities/${seckillActId}/order`,
    expectedBody: seckillOrderBody,
    expectedIdempotencyKey: SECKILL_DEDUCT_KEY,
    response: {
      orderId: null,
      actId: seckillActId,
      seckillVoucher: 'skv_8f7e6d5c4b3a',
      deductStatus: 'DEDUCTED',
      remainingStock: 36,
    } satisfies ApiData<'/prod/seckill/activities/{actId}/order', 'post'>,
  },
]

describe('prod 端点:路径 / 方法 / 参数正确,返回值已解包', () => {
  for (const testCase of ENDPOINT_CASES) {
    it(`${testCase.method} ${testCase.path} → ${testCase.name}`, async () => {
      respond = () => ok(testCase.response)

      const result = await testCase.call()

      expect(calls).toHaveLength(1)
      const call = calls[0]

      // 路径参数已替换进 URL:契约路径里的 `{param}` 不会出现在真实地址里
      expect(call.url).toBe(testCase.expectedUrl)
      expect(call.url).not.toContain('{')
      expect(call.method?.toUpperCase()).toBe(testCase.method)

      if (testCase.expectedBody === undefined) {
        // GET 不带请求体
        expect(call.data).toBeUndefined()
      } else {
        expect(JSON.parse(call.data as string)).toEqual(testCase.expectedBody)
      }

      // 幂等键原样透传:传输层不得替换或重新生成
      if (testCase.expectedIdempotencyKey !== undefined) {
        expect(headerOf('Idempotency-Key')).toBe(testCase.expectedIdempotencyKey)
      }

      // 信封在 request() 内解开:端点函数直接返回 data
      expect(result).toEqual(testCase.response)
    })
  }
})

describe('prod 端点:导出与命名契约', () => {
  const exportedFunctionNames = (): string[] =>
    Object.entries(endpoints)
      .filter(([, value]) => typeof value === 'function')
      .map(([name]) => name)
      .sort()

  it('导出函数数为 18(契约 18 个 operation 全覆盖)', () => {
    // 契约(services/prod/docs/openapi.yaml)现有 18 个 operation,本模块逐一覆盖:
    // 原 11 个 + add-prod-trade-contract-gap 新增的 3 个秒杀 operation + 本轮补链的 2 个
    // (GET /prod/inquiries、POST /prod/items/{itemId}/review)
    // + add-ecommerce-contract(契约 v1.3.0)新增的 2 个
    // (GET /prod/items/{itemId}/skus、GET /prod/items/{itemId}/reviews)。
    expect(exportedFunctionNames()).toHaveLength(18)
    expect(ENDPOINT_CASES).toHaveLength(18)
  })

  it('每个用例登记的端点都在模块里真实导出且是函数', () => {
    for (const testCase of ENDPOINT_CASES) {
      expect(typeof endpoints[testCase.name]).toBe('function')
    }
  })

  it('导出函数名与 naming.ts 的派生结果逐一对应(未自行命名、未登记覆写)', () => {
    const derived = deriveEndpointNames(
      ENDPOINT_CASES.map(({ method, path }) => ({ method, path })),
    )

    expect(derived).toHaveLength(18)
    // 本服务命名空间内无同名冲突,故不带数字后缀
    expect(new Set(derived.map((entry) => entry.name)).size).toBe(18)
    expect(derived.map((entry) => entry.name).sort()).toEqual(exportedFunctionNames())
    expect(ENDPOINT_CASES.map((testCase) => testCase.name).sort()).toEqual(exportedFunctionNames())
  })

  it('逐条:用例登记的端点函数名等于该 (方法, 路径) 的派生名', () => {
    for (const testCase of ENDPOINT_CASES) {
      const [exercised] = deriveEndpointNames([{ method: testCase.method, path: testCase.path }])

      expect(exercised.name).toBe(testCase.name)
      expect(exercised.method).toBe(testCase.method)
      expect(exercised.path).toBe(testCase.path)
      expect(exercised.overridden).toBe(false)
    }
  })
})

describe('prod 端点:写操作的幂等键', () => {
  it('调用方给出的 idempotencyKey 原样透传为 Idempotency-Key 头', async () => {
    respond = () => ok({ favoriteId })

    await endpoints.createFavorites(favoriteBody, 'prod.favorite:0f1e2d3c')

    expect(headerOf('Idempotency-Key')).toBe('prod.favorite:0f1e2d3c')
  })

  it('未给键时写操作仍带一把非空幂等键(由传输层兜底,端点不自己造键)', async () => {
    respond = () => ok({ inquiryId })

    await endpoints.createInquiries(inquiryBody)

    expect(headerOf('Idempotency-Key')).toBeTruthy()
    expect(headerOf('Idempotency-Key')).not.toBe('')
  })
})

describe('prod 端点:错误原样上抛', () => {
  it('业务失败信封由 request() 解释成 ApiError,端点不自带第二套错误处理', async () => {
    respond = () => ({
      status: 200,
      data: {
        code: 3006,
        message: '对象不存在',
        data: null,
        traceId: 'trace-prod-1',
        timestamp: '2026-01-15T10:30:00Z',
      },
    })

    await expect(endpoints.getItems(itemId)).rejects.toMatchObject({
      name: 'ApiError',
      kind: 'business',
      code: 3006,
      status: 200,
    })

    expect(calls).toHaveLength(1)
  })
})