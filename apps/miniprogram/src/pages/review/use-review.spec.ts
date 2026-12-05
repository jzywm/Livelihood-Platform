/**
 * P-14 评价页状态机单测(任务 3.4;R9/R11:两条「点验」在本机无后端,用单测等价覆盖)。
 *
 * 覆盖 acceptance 逐条:
 * 1. 非已收货(待支付 / 已发货 / 待验收 …)直接进入 → 拒绝态、无提交表单、零提交请求;
 * 2. 已收货(COMPLETED)可进入 → 表单可提交、成功提示;
 * 3. 提交 path 属于 TRADE(不是 PROD);
 * 4. 重试复用同一幂等键 + 重复点击只发一次请求;键经统一请求层写成 `Idempotency-Key` 请求头(契约 1.4);
 * 5. 评价内容校验:空 / 超长(契约 maxLength=1000)不发请求;
 * 6. 演示标注只在「本页确有 operation 走演示通道」时置 `isDemo`(P-14 已转真接口 → 注入判据决定)。
 */

import { describe, expect, it, afterEach } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import type { RequestOptions } from '../../request'
import { installMiniProgramTransport, setRequestLogger } from '../../request'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import { buildReviewSubmitPath, describeOrderStatus } from './data'
import type { OrderDetailResult, OrderStatus, ReviewResult } from './data'
import { createReviewController } from './use-review'
import type { ReviewRequest } from './use-review'

afterEach(() => {
  uninstallFakeUni()
  setRequestLogger(null)
})

interface RecordedRequest {
  readonly path: string
  readonly options: RequestOptions | undefined
}

interface Recorder {
  readonly request: ReviewRequest
  readonly calls: RecordedRequest[]
  readonly posts: () => RecordedRequest[]
}

type Handler = (path: string, options: RequestOptions | undefined) => Promise<unknown> | unknown

/** 记录每次请求的 path / options(幂等键、请求体都在 options 里) */
const createRecorder = (handler: Handler): Recorder => {
  const calls: RecordedRequest[] = []
  const request: ReviewRequest = async <T>(path: string, options?: RequestOptions): Promise<T> => {
    calls.push({ path, options })
    return (await handler(path, options)) as T
  }
  return {
    request,
    calls,
    posts: () => calls.filter((call) => call.options?.method === 'POST'),
  }
}

const ORDER_ID = 'O-20260901004'

const orderResult = (
  status: OrderStatus,
  orderId: string = ORDER_ID,
): OrderDetailResult => ({
  order: {
    orderId,
    itemId: 'item_20260901001',
    itemName: '小麦种子（50kg/袋）',
    qty: 5,
    totalAmount: 640,
    status,
    createdAt: '2026-09-06T14:00:00Z',
    acceptedAt: '2026-09-09T09:00:00Z',
  },
})

/** 确定性 uuid v4:证明键复用 / 换键,不依赖真实随机源 */
const sequentialUuid = (): (() => string) => {
  let sequence = 0
  return () => {
    sequence += 1
    return `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`
  }
}

const KEY_PATTERN = /^trade\.review:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** 真实接口的假响应(与后端同形信封):用于验证键确实进到 `Idempotency-Key` 请求头 */
const ENVELOPE_OK = (data: unknown): { statusCode: number; data: unknown } => ({
  statusCode: 200,
  data: {
    code: 0,
    message: 'ok',
    data,
    traceId: 'real-trace-1',
    timestamp: '2026-11-30T00:00:00Z',
  },
})

// 契约 `OrderStatus` 九个值去掉唯一放行的 `COMPLETED`,其余八个都必须逐个跑到拒绝路径
const NON_RECEIVED_STATUSES: readonly OrderStatus[] = [
  'PENDING_PAYMENT',
  'PAID',
  'SHIPPED',
  'PENDING_ACCEPTANCE',
  'REFUNDING',
  'REFUNDED',
  'DISPUTING',
  'CLOSED',
]

describe('P-14 仅已收货可进入（非已收货直接进入被拒绝）', () => {
  it.each(NON_RECEIVED_STATUSES)(
    '订单状态 %s：直接进入为拒绝态、无提交表单、零提交请求',
    async (status) => {
      const recorder = createRecorder(() => orderResult(status))
      const controller = createReviewController({
        request: recorder.request,
        isDemo: () => false,
      })

      await controller.load({ orderId: ORDER_ID })

      expect(controller.phase).toBe('rejected')
      expect(controller.dataState).toBe('forbidden')
      expect(controller.rejectCode).toBe('NOT_RECEIVED')
      expect(controller.rejectReason).toContain(describeOrderStatus(status))
      expect(controller.rejectReason).toContain('仅已收货订单可评价')
      // 不得渲染提交表单(不是渲染后点击才报错)
      expect(controller.showForm).toBe(false)
      expect(controller.canSubmit).toBe(false)
      expect(controller.order).toBeNull()

      // 即使直接调用提交，也不发任何写请求
      await controller.submitReview()
      expect(recorder.posts()).toHaveLength(0)
      expect(controller.phase).toBe('rejected')
    },
  )

  it('缺 orderId：拒绝态，且一个请求都不发', async () => {
    const recorder = createRecorder(() => orderResult('COMPLETED'))
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })

    await controller.load({})

    expect(controller.phase).toBe('rejected')
    expect(controller.rejectCode).toBe('MISSING_ORDER_ID')
    expect(controller.showForm).toBe(false)
    expect(recorder.calls).toHaveLength(0)
  })

  it('无权查看该订单（2002/forbidden）：落拒绝态，不放行表单', async () => {
    const recorder = createRecorder(() => {
      throw new ApiError('无权查看该订单', { kind: 'forbidden', code: 2002, status: 403 })
    })
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })

    await controller.load({ orderId: ORDER_ID })

    expect(controller.phase).toBe('rejected')
    expect(controller.rejectCode).toBe('ORDER_FORBIDDEN')
    expect(controller.rejectReason).toBe('无权查看该订单')
    expect(controller.showForm).toBe(false)
  })

  it('订单详情为空：按服务错误处理（拿不到状态就不放行）', async () => {
    const recorder = createRecorder(() => ({}))
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })

    await controller.load({ orderId: ORDER_ID })

    expect(controller.phase).toBe('error')
    expect(controller.errorKind).toBe('service')
    expect(controller.errorMessage).toBe('订单详情为空，请稍后重试')
    expect(controller.showForm).toBe(false)
  })

  it('取订单失败：错误态 + describeRequestError 文案，可重试', async () => {
    let fail = true
    const recorder = createRecorder(() => {
      if (fail) throw new ApiError('请检查网络连接后重试', { kind: 'network' })
      return orderResult('COMPLETED')
    })
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })

    await controller.load({ orderId: ORDER_ID })
    expect(controller.phase).toBe('error')
    expect(controller.errorKind).toBe('network')
    expect(controller.errorMessage).toBe('请检查网络连接后重试')
    expect(controller.showForm).toBe(false)

    fail = false
    await controller.retry()
    expect(controller.phase).toBe('ready')
    expect(controller.showForm).toBe(true)
    // 重试复用同一个 orderId，不重新解析 query
    expect(recorder.calls.map((call) => call.path)).toEqual([
      `/trade/orders/${ORDER_ID}`,
      `/trade/orders/${ORDER_ID}`,
    ])
  })
})

describe('P-14 已收货可进入并提交（提交走交易侧）', () => {
  const completedHarness = () =>
    createRecorder((_path, options) =>
      options?.method === 'POST' ? { reviewId: 'trev_demo_001' } : orderResult('COMPLETED'),
    )

  it('COMPLETED 进入就绪态：订单摘要 + 表单 + 按钮可点', async () => {
    const recorder = completedHarness()
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })

    await controller.load({ orderId: ORDER_ID })

    expect(controller.phase).toBe('ready')
    expect(controller.dataState).toBe('ready')
    expect(controller.showForm).toBe(true)
    expect(controller.canSubmit).toBe(true)
    expect(controller.order).toEqual({
      orderId: ORDER_ID,
      itemName: '小麦种子（50kg/袋）',
      statusText: describeOrderStatus('COMPLETED'),
      totalAmountText: '¥640.00',
    })
    expect(controller.rating).toBe(5)
    expect(controller.ratingOptions.filter((option) => option.active)).toHaveLength(1)
  })

  it('提交成功：POST 到 TRADE path、带契约请求体、回显 reviewId', async () => {
    const recorder = completedHarness()
    const controller = createReviewController({
      request: recorder.request,
      isDemo: () => false,
      uuid: sequentialUuid(),
    })

    await controller.load({ orderId: ORDER_ID })
    controller.selectRating(4)
    controller.updateComment('  到货快，包装完好  ')
    await controller.submitReview()

    const posts = recorder.posts()
    expect(posts).toHaveLength(1)
    const post = posts[0]
    expect(post?.path).toBe(`/trade/orders/${ORDER_ID}/review`)
    expect(post?.path).toBe(buildReviewSubmitPath(ORDER_ID))
    expect(post?.options?.body).toEqual({ rating: 4, comment: '到货快，包装完好' })
    expect(post?.options?.method).toBe('POST')

    expect(controller.submit.phase).toBe('success')
    expect(controller.submit.reviewId).toBe('trev_demo_001')
    // 成功后不再渲染表单、按钮置灰
    expect(controller.showForm).toBe(false)
    expect(controller.canSubmit).toBe(false)

    // 成功后再点也只发一次
    await controller.submitReview()
    expect(recorder.posts()).toHaveLength(1)
  })

  it('提交 path 属于 TRADE，不碰 PROD 的写接口', async () => {
    const recorder = completedHarness()
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })

    await controller.load({ orderId: ORDER_ID })
    controller.updateComment('很好')
    await controller.submitReview()

    const post = recorder.posts()[0]
    expect(post?.path.startsWith('/trade/')).toBe(true)
    expect(post?.path).not.toContain('/prod/')
    // 本页只读订单详情 + 写评价两条 TRADE 请求
    expect(recorder.calls.map((call) => call.path)).toEqual([
      `/trade/orders/${ORDER_ID}`,
      `/trade/orders/${ORDER_ID}/review`,
    ])
  })

  it('幂等键形态为 <slug>:<uuid v4>，由 api-client 既有能力生成', async () => {
    const recorder = completedHarness()
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })

    await controller.load({ orderId: ORDER_ID })
    controller.updateComment('很好')
    await controller.submitReview()

    const key = recorder.posts()[0]?.options?.idempotencyKey
    expect(typeof key).toBe('string')
    expect(key).toMatch(KEY_PATTERN)
  })
})

describe('P-14 幂等：重试复用同一键、重复点击只发一次', () => {
  it('首次提交失败后重试：复用同一幂等键，成功后不再发', async () => {
    let attempt = 0
    const recorder = createRecorder((_path, options) => {
      if (options?.method !== 'POST') return orderResult('COMPLETED')
      attempt += 1
      if (attempt === 1) {
        throw new ApiError('状态不允许该操作', { kind: 'business', code: 3007, status: 422 })
      }
      return { reviewId: 'trev_retry' } satisfies ReviewResult
    })
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })

    await controller.load({ orderId: ORDER_ID })
    controller.updateComment('到货快')

    await controller.submitReview()
    expect(controller.submit.phase).toBe('failed')
    expect(controller.submit.errorMessage).toBe('状态不允许该操作')
    expect(controller.canSubmit).toBe(true)

    await controller.submitReview()
    const posts = recorder.posts()
    expect(posts).toHaveLength(2)
    expect(posts[0]?.options?.idempotencyKey).toBe(posts[1]?.options?.idempotencyKey)
    expect(posts[1]?.options?.idempotencyKey).toMatch(KEY_PATTERN)
    expect(controller.submit.phase).toBe('success')
  })

  it('内容改了才换键（不同意图不共用一把键）', async () => {
    let attempt = 0
    const recorder = createRecorder((_path, options) => {
      if (options?.method !== 'POST') return orderResult('COMPLETED')
      attempt += 1
      if (attempt === 1) throw new ApiError('请求失败，请稍后重试', { kind: 'http', status: 502 })
      return { reviewId: 'trev_retry' } satisfies ReviewResult
    })
    const controller = createReviewController({
      request: recorder.request,
      isDemo: () => false,
      uuid: sequentialUuid(),
    })

    await controller.load({ orderId: ORDER_ID })
    controller.updateComment('第一次的内容')
    await controller.submitReview()

    controller.updateComment('改过的内容')
    await controller.submitReview()

    const posts = recorder.posts()
    expect(posts).toHaveLength(2)
    expect(posts[0]?.options?.idempotencyKey).not.toBe(posts[1]?.options?.idempotencyKey)
  })

  it('重复点击：提交在途时再次点击只发一次请求，按钮即时置灰', async () => {
    let release: (value: ReviewResult) => void = () => {}
    const pending = new Promise<ReviewResult>((resolve) => {
      release = resolve
    })
    const recorder = createRecorder((_path, options) =>
      options?.method === 'POST' ? pending : orderResult('COMPLETED'),
    )
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })

    await controller.load({ orderId: ORDER_ID })
    controller.updateComment('很好')

    const first = controller.submitReview()
    const second = controller.submitReview()
    expect(recorder.posts()).toHaveLength(1)
    expect(controller.submit.phase).toBe('submitting')
    expect(controller.canSubmit).toBe(false)

    release({ reviewId: 'trev_once' })
    await Promise.all([first, second])

    expect(recorder.posts()).toHaveLength(1)
    expect(controller.submit.phase).toBe('success')
  })
})

describe('P-14 幂等键进请求头（契约 1.4 声明 Idempotency-Key）', () => {
  const HEADER_KEY = 'trade.review:00000000-0000-4000-8000-000000000001'

  /** 走统一请求层 + 假 uni:断言的是真正下发的 HTTP 头,不是页面内部的 options */
  const setupTransport = (
    responder: Parameters<typeof installFakeUni>[0],
  ): ReturnType<typeof installFakeUni> => {
    const fakeUni = installFakeUni(responder)
    installMiniProgramTransport()
    setRequestLogger(null)
    return fakeUni
  }

  it('提交成功:POST 真实 path 且请求头 Idempotency-Key 为契约声明的那把键', async () => {
    const fakeUni = setupTransport((call) =>
      call.method === 'POST'
        ? ENVELOPE_OK({ reviewId: 'trev_header' })
        : ENVELOPE_OK(orderResult('COMPLETED')),
    )
    const controller = createReviewController({ isDemo: () => false, uuid: sequentialUuid() })

    await controller.load({ orderId: ORDER_ID })
    controller.updateComment('到货快')
    await controller.submitReview()

    const post = fakeUni.calls.find((call) => call.method === 'POST')
    expect(post?.url).toContain(`/trade/orders/${ORDER_ID}/review`)
    expect(post?.header['Idempotency-Key']).toBe(HEADER_KEY)
    expect(controller.submit.phase).toBe('success')
    expect(controller.submit.reviewId).toBe('trev_header')
  })

  it('超时后重试:两次 POST 的 Idempotency-Key 请求头相同(重试不换新键)', async () => {
    let postAttempt = 0
    const fakeUni = setupTransport((call) => {
      if (call.method !== 'POST') return ENVELOPE_OK(orderResult('COMPLETED'))
      postAttempt += 1
      if (postAttempt === 1) return { fail: 'request:fail timeout' }
      return ENVELOPE_OK({ reviewId: 'trev_retry_header' })
    })
    const controller = createReviewController({ isDemo: () => false, uuid: sequentialUuid() })

    await controller.load({ orderId: ORDER_ID })
    controller.updateComment('到货快')

    await controller.submitReview()
    expect(controller.submit.phase).toBe('failed')

    await controller.submitReview()
    expect(controller.submit.phase).toBe('success')

    const posts = fakeUni.calls.filter((call) => call.method === 'POST')
    expect(posts).toHaveLength(2)
    expect(posts[0]?.header['Idempotency-Key']).toBe(HEADER_KEY)
    expect(posts[1]?.header['Idempotency-Key']).toBe(HEADER_KEY)
  })
})

describe('P-14 评价内容校验：不发请求并就地提示', () => {
  const readyHarness = () => {
    const recorder = createRecorder((_path, options) =>
      options?.method === 'POST' ? { reviewId: 'trev_ok' } : orderResult('COMPLETED'),
    )
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })
    return { recorder, controller }
  }

  it('空内容 / 纯空白：就地提示且零请求', async () => {
    const { recorder, controller } = readyHarness()
    await controller.load({ orderId: ORDER_ID })

    controller.updateComment('   ')
    await controller.submitReview()

    expect(recorder.posts()).toHaveLength(0)
    expect(controller.draftError).toBe('请填写评价内容')
    expect(controller.submit.phase).toBe('idle')
    expect(controller.showForm).toBe(true)

    // 编辑后提示立即消失
    controller.updateComment('到货快')
    expect(controller.draftError).toBe('')
  })

  it('超过契约上限 1000 字：就地提示且零请求', async () => {
    const { recorder, controller } = readyHarness()
    await controller.load({ orderId: ORDER_ID })

    controller.updateComment('好'.repeat(1001))
    await controller.submitReview()

    expect(recorder.posts()).toHaveLength(0)
    expect(controller.draftError).toBe('评价内容不能超过 1000 字')
  })

  it('正好 1000 字：允许提交（上限按契约 maxLength 收，不自行收严）', async () => {
    const { recorder, controller } = readyHarness()
    await controller.load({ orderId: ORDER_ID })

    controller.updateComment('好'.repeat(1000))
    await controller.submitReview()

    expect(recorder.posts()).toHaveLength(1)
    expect(controller.submit.phase).toBe('success')
  })
})

describe('P-14 演示标注判据（由调用方注入）', () => {
  it('判据为 true 时 isDemo=true（交由 DemoBadge 渲染「演示数据」）', async () => {
    const recorder = createRecorder(() => orderResult('COMPLETED'))
    const controller = createReviewController({ request: recorder.request, isDemo: () => true })

    await controller.load({ orderId: ORDER_ID })
    expect(controller.isDemo).toBe(true)
  })

  it('判据为 false 时 isDemo=false', () => {
    const recorder = createRecorder(() => orderResult('COMPLETED'))
    const controller = createReviewController({ request: recorder.request, isDemo: () => false })
    expect(controller.isDemo).toBe(false)
  })
})
