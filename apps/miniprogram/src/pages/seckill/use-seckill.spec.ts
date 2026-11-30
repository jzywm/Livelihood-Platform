import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import { DEFAULT_PAGE_SIZE, FIRST_PAGE } from '../../router'
import type { OrderSubmitResult, SeckillOrderFn } from './data'
import {
  ORDER_SUBMIT_RESULT,
  SERVER_TIME,
  makeActivity,
  makeDeductResult,
  makeDetail,
  makeListPage,
} from './test-fixtures'
import { SECKILL_POLL_INTERVAL_MS, createSeckillController } from './use-seckill'
import type { SeckillControllerDeps } from './use-seckill'

/**
 * P-11 秒杀会场状态机单测(任务 3.1;R9 / R11:本机未起后端,验收要求的两条点验用本文件等价覆盖)。
 *
 * 覆盖验收口径:
 * - 「倒计时用服务端基准」:把设备时钟(假定时器)拨快 10 分钟 / 回调,剩余时间只按注入的单调
 *   经过时间减少,不随 `Date.now` 跳变;
 * - 「建单失败不再扣库存」:扣减成功后建单失败,重试只重建单,扣减调用次数 = 1;
 * - 「两步顺序」:先扣减后建单,断言调用顺序;
 * - 「售罄立即置灰 + 停止轮询」:进入售罄态后不再有轮询请求;
 * - 「幂等键复用」:同一抢购重试的幂等键相同,生成器只被调一次;重复点击只发一次建单请求。
 */

afterEach(() => {
  vi.useRealTimers()
})

/** 建一套全替身控制器:默认一切正常,用例只覆盖自己要验的那条 */
const createTestController = (overrides: SeckillControllerDeps = {}) => {
  const monotonic = { value: 0 }
  const fetchActivities = vi.fn(async () => makeListPage())
  const fetchActivity = vi.fn(async () => makeDetail())
  const deduct = vi.fn(async () => makeDeductResult())
  const createOrder = vi.fn(async () => ORDER_SUBMIT_RESULT)
  const issueKey = vi.fn(() => 'trade.order:key-1')
  const controller = createSeckillController({
    fetchActivities,
    fetchActivity,
    deduct,
    createOrder,
    issueKey,
    monotonic: () => monotonic.value,
    ...overrides,
  })
  return { controller, fetchActivities, fetchActivity, deduct, createOrder, issueKey, monotonic }
}

describe('活动列表与详情', () => {
  it('列表走契约分页参数;query 带 actId 时取该场详情', async () => {
    const { controller, fetchActivities, fetchActivity } = createTestController()

    await controller.load({ actId: 'act_1' })

    expect(fetchActivities).toHaveBeenCalledWith({
      page: FIRST_PAGE,
      pageSize: DEFAULT_PAGE_SIZE,
    })
    expect(fetchActivity).toHaveBeenCalledWith('act_1')

    const model = controller.model.value
    expect(model.actId).toBe('act_1')
    expect(model.cards).toHaveLength(1)
    expect(model.cards[0]?.seckillPriceText).toBe('¥99.00')
    expect(model.cards[0]?.soldRatioText).toBe('已抢 63%')
    expect(model.detailState).toBe('ready')
    expect(model.detail?.quotaText).toBe('还可抢 1 件')
    expect(model.canBuy).toBe(true)
  })

  it('不带 actId 时选中列表第一场(排序由服务端保证)', async () => {
    const { controller, fetchActivity } = createTestController({
      fetchActivities: vi.fn(async () =>
        makeListPage([
          makeActivity({ actId: 'act_first' }),
          makeActivity({ actId: 'act_second' }),
        ]),
      ),
    })

    await controller.load({})

    expect(fetchActivity).toHaveBeenCalledWith('act_first')
    expect(controller.model.value.actId).toBe('act_first')
  })

  it('详情失败可单独重试,列表不受影响', async () => {
    let detailCall = 0
    const fetchActivity = vi.fn(async () => {
      detailCall += 1
      if (detailCall === 1) throw new ApiError('对象不存在', { kind: 'business', code: 3006, status: 404 })
      return makeDetail()
    })
    const { controller } = createTestController({ fetchActivity })

    await controller.load({ actId: 'act_1' })
    expect(controller.model.value.detailState).toBe('error')
    expect(controller.model.value.detailErrorMessage).toBe('对象不存在')
    expect(controller.model.value.listState).toBe('ready')

    await controller.retryDetail()
    expect(controller.model.value.detailState).toBe('ready')
  })
})

describe('倒计时以服务端时间为基准(R15)', () => {
  it('设备时钟拨快 10 分钟后倒计时仍正确,往回拨也不增加', async () => {
    vi.useFakeTimers()
    const { controller, monotonic } = createTestController({
      fetchActivity: vi.fn(async () => makeDetail({}, SERVER_TIME, 0)),
    })

    await controller.load({ actId: 'act_1' })
    expect(controller.model.value.countdown.text).toBe('距结束 01:30:00')

    monotonic.value += 1_000
    await vi.advanceTimersByTimeAsync(1_000)
    expect(controller.model.value.countdown.text).toBe('距结束 01:29:59')

    // 把设备时钟(墙上时钟)拨快 10 分钟:倒计时不能少 10 分钟
    vi.setSystemTime(new Date('2026-11-11T00:40:00Z'))
    monotonic.value += 1_000
    await vi.advanceTimersByTimeAsync(1_000)
    expect(controller.model.value.countdown.text).toBe('距结束 01:29:58')

    // 往回拨到开抢前:倒计时不能变大
    vi.setSystemTime(new Date('2026-11-11T00:00:00Z'))
    monotonic.value += 1_000
    await vi.advanceTimersByTimeAsync(1_000)
    expect(controller.model.value.countdown.text).toBe('距结束 01:29:57')
  })
})

describe('售罄即时置灰并停止轮询', () => {
  it('轮询到活动余量为 0:立即置灰且不再有轮询请求', async () => {
    vi.useFakeTimers()
    let poll = 0
    const fetchActivity = vi.fn(async () => {
      poll += 1
      return poll === 1
        ? makeDetail({ remainingStock: 5 }, SERVER_TIME, 0)
        : makeDetail({ remainingStock: 0 }, SERVER_TIME, 0)
    })
    const { controller } = createTestController({ fetchActivity })

    await controller.load({ actId: 'act_1' })
    expect(controller.model.value.canBuy).toBe(true)
    expect(controller.model.value.closed).toBe(false)

    await vi.advanceTimersByTimeAsync(SECKILL_POLL_INTERVAL_MS)

    const model = controller.model.value
    expect(model.closed).toBe(true)
    expect(model.closedReason).toBe('已售罄')
    expect(model.canBuy).toBe(false)
    expect(model.purchaseButtonText).toBe('不可抢购')

    const calls = fetchActivity.mock.calls.length
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(SECKILL_POLL_INTERVAL_MS * 4)
    expect(fetchActivity.mock.calls.length).toBe(calls)
  })

  it('扣减返回余量为 0:立即置灰并停止轮询', async () => {
    vi.useFakeTimers()
    const { controller, fetchActivity } = createTestController({
      deduct: vi.fn(async () => makeDeductResult({ remainingStock: 0 })),
    })

    await controller.load({ actId: 'act_1' })
    await controller.purchase()

    const model = controller.model.value
    expect(model.closed).toBe(true)
    expect(model.closedReason).toBe('已售罄')
    expect(model.canBuy).toBe(false)

    const calls = fetchActivity.mock.calls.length
    await vi.advanceTimersByTimeAsync(SECKILL_POLL_INTERVAL_MS * 4)
    expect(fetchActivity.mock.calls.length).toBe(calls)
  })

  it('扣库存被服务端拒绝(3007):置灰、给出文案并停止轮询', async () => {
    vi.useFakeTimers()
    const { controller, fetchActivity } = createTestController({
      deduct: vi.fn(async () => {
        throw new ApiError('状态不允许该操作', { kind: 'business', code: 3007, status: 422 })
      }),
    })

    await controller.load({ actId: 'act_1' })
    await controller.purchase()

    const model = controller.model.value
    expect(model.closed).toBe(true)
    expect(model.closedReason).toBe('状态不允许该操作')
    expect(model.canBuy).toBe(false)
    expect(model.purchaseError).toBe('状态不允许该操作')

    const calls = fetchActivity.mock.calls.length
    await vi.advanceTimersByTimeAsync(SECKILL_POLL_INTERVAL_MS * 3)
    expect(fetchActivity.mock.calls.length).toBe(calls)
  })
})

describe('两步抢购与不重复扣减', () => {
  it('先扣库存后建单;建单失败重试只重建单,扣减调用次数 = 1', async () => {
    const sequence: string[] = []
    let failCreate = true
    const deduct = vi.fn(async () => {
      sequence.push('deduct')
      return makeDeductResult()
    })
    const createOrder = vi.fn<SeckillOrderFn>(async (body, key) => {
      // 记录「第几次建单 + 幂等键 + 凭证」:重试必须复用同一把键与同一张凭证
      sequence.push(`create:${key}:${body.seckillVoucher}`)
      if (failCreate) throw new Error('建单失败')
      return ORDER_SUBMIT_RESULT
    })
    const issueKey = vi.fn(() => 'trade.order:key-1')
    const { controller } = createTestController({ deduct, createOrder, issueKey })

    await controller.load({ actId: 'act_1' })

    await controller.purchase()
    expect(sequence).toEqual(['deduct', 'create:trade.order:key-1:skv_1'])
    expect(deduct).toHaveBeenCalledTimes(1)
    expect(controller.model.value.purchaseError).not.toBe('')
    expect(controller.model.value.purchaseOrderId).toBeNull()

    failCreate = false
    await controller.purchase()

    // 重试只重建单:扣减接口不会再被调用(任一步失败不重复扣)
    expect(sequence).toEqual([
      'deduct',
      'create:trade.order:key-1:skv_1',
      'create:trade.order:key-1:skv_1',
    ])
    expect(deduct).toHaveBeenCalledTimes(1)
    expect(createOrder).toHaveBeenCalledTimes(2)
    expect(createOrder.mock.calls[0]?.[1]).toBe('trade.order:key-1')
    expect(createOrder.mock.calls[1]?.[1]).toBe('trade.order:key-1')
    expect(issueKey).toHaveBeenCalledTimes(1)
    expect(createOrder.mock.calls[0]?.[0]).toEqual({
      itemId: 'item_1',
      qty: 1,
      seckillVoucher: 'skv_1',
    })
    expect(controller.model.value.purchaseOrderId).toBe('O-1')
    expect(controller.model.value.canBuy).toBe(false)
  })

  it('按钮即时置灰:同一时刻重复点击只发一次建单请求', async () => {
    const pending: { release: (() => void) | null } = { release: null }
    const createOrder = vi.fn(
      () =>
        new Promise<OrderSubmitResult>((resolve) => {
          pending.release = () => resolve(ORDER_SUBMIT_RESULT)
        }),
    )
    const { controller, deduct } = createTestController({ createOrder })

    await controller.load({ actId: 'act_1' })

    const first = controller.purchase()
    // 等扣减返回、进入建单在途
    await Promise.resolve()
    await Promise.resolve()
    expect(controller.model.value.purchasing).toBe(true)
    expect(controller.model.value.canBuy).toBe(false)

    const second = controller.purchase()
    expect(deduct).toHaveBeenCalledTimes(1)
    expect(createOrder).toHaveBeenCalledTimes(1)

    pending.release?.()
    await Promise.all([first, second])

    expect(createOrder).toHaveBeenCalledTimes(1)
    expect(controller.model.value.purchaseOrderId).toBe('O-1')
  })

  it('服务端同步代建单(orderId 非空):不再发第二步建单请求', async () => {
    const { controller, createOrder } = createTestController({
      deduct: vi.fn(async () => makeDeductResult({ orderId: 'O-9' })),
    })

    await controller.load({ actId: 'act_1' })
    await controller.purchase()

    expect(createOrder).not.toHaveBeenCalled()
    expect(controller.model.value.purchaseOrderId).toBe('O-9')
  })
})

describe('轮询随页面可见性启停', () => {
  it('隐藏即停、回前台恢复', async () => {
    vi.useFakeTimers()
    const { controller, fetchActivity } = createTestController()

    await controller.load({ actId: 'act_1' })
    controller.onHide()

    const calls = fetchActivity.mock.calls.length
    await vi.advanceTimersByTimeAsync(SECKILL_POLL_INTERVAL_MS * 3)
    expect(fetchActivity.mock.calls.length).toBe(calls)

    controller.onShow()
    await vi.advanceTimersByTimeAsync(SECKILL_POLL_INTERVAL_MS)
    expect(fetchActivity.mock.calls.length).toBeGreaterThan(calls)

    controller.onUnload()
    const afterUnload = fetchActivity.mock.calls.length
    await vi.advanceTimersByTimeAsync(SECKILL_POLL_INTERVAL_MS * 3)
    expect(fetchActivity.mock.calls.length).toBe(afterUnload)
  })
})
