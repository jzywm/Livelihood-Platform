import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import { DEFAULT_PAGE_SIZE, FIRST_PAGE } from '../../router'
import type { OrderSubmitResult, SeckillDeductFn, SeckillOrderFn } from './data'
import {
  ORDER_SUBMIT_RESULT,
  SERVER_TIME,
  makeActivity,
  makeDeductResult,
  makeDetail,
  makeListPage,
} from './test-fixtures'
import {
  SECKILL_DEDUCT_UNKNOWN_TEXT,
  SECKILL_POLL_INTERVAL_MS,
  createSeckillController,
} from './use-seckill'
import type { SeckillControllerDeps } from './use-seckill'
import {
  RECEIVER_ADDRESS_REQUIRED,
  RECEIVER_NAME_REQUIRED,
  RECEIVER_PHONE_REQUIRED,
  RECEIVER_STORAGE_KEY,
} from '../order/receiver'
import type { ReceiverFormValue, ReceiverStorage } from '../order/receiver'

/**
 * P-11 秒杀会场状态机单测(任务 3.1;R9 / R11:本机未起后端,验收要求的两条点验用本文件等价覆盖)。
 *
 * 覆盖验收口径:
 * - 「倒计时用服务端基准」:把设备时钟(假定时器)拨快 10 分钟 / 回调,剩余时间只按注入的单调
 *   经过时间减少,不随 `Date.now` 跳变;
 * - 「建单失败不再扣库存」:扣减成功后建单失败,重试只重建单,扣减调用次数 = 1;
 * - 「两步顺序」:先扣减后建单,断言调用顺序;
 * - 「售罄立即置灰 + 停止轮询」:进入售罄态后不再有轮询请求;
 * - 「幂等键复用」:同一抢购重试的幂等键相同,生成器只被调一次;重复点击只发一次建单请求;
 * - 「缺收货信息不建单」(任务 5.8):扣减成功后因收货信息缺失停在待补录,不建单、不重复扣减。
 */

afterEach(() => {
  vi.useRealTimers()
})

/** 内存版收货信息留存(不碰设备存储;`null` = 无留存,等价于首次进入) */
const createMemoryReceiverStorage = (
  value: ReceiverFormValue | null,
): ReceiverStorage => {
  const map = new Map<string, string>()
  if (value !== null) map.set(RECEIVER_STORAGE_KEY, JSON.stringify(value))
  return {
    get: (key) => map.get(key) ?? null,
    set: (key, next) => {
      map.set(key, next)
    },
    remove: (key) => {
      map.delete(key)
    },
  }
}

/** 有留存时的收货信息:默认让既有用例走「信息齐全」路径(缺失场景显式注入空留存) */
const STORED_RECEIVER: ReceiverFormValue = {
  receiverName: '张三',
  receiverPhone: '13800138000',
  receiverAddress: '浙江省杭州市西湖区文一西路 1 号',
}

/** 建一套全替身控制器:默认一切正常,用例只覆盖自己要验的那条 */
const createTestController = (overrides: SeckillControllerDeps = {}) => {
  const monotonic = { value: 0 }
  const fetchActivities = vi.fn(async () => makeListPage())
  const fetchActivity = vi.fn(async () => makeDetail())
  const deduct = vi.fn<SeckillDeductFn>(async () => makeDeductResult())
  const createOrder = vi.fn(async () => ORDER_SUBMIT_RESULT)
  const issueKey = vi.fn(() => 'trade.order:key-1')
  const controller = createSeckillController({
    fetchActivities,
    fetchActivity,
    deduct,
    createOrder,
    issueKey,
    monotonic: () => monotonic.value,
    receiverStorage: createMemoryReceiverStorage(STORED_RECEIVER),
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
    const deduct = vi.fn<SeckillDeductFn>(async () => {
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
    // 第一步必带幂等键:形态 <slug>:<uuid v4>,slug 为 prod.seckill
    expect(deduct.mock.calls[0]?.[0]).toBe('act_1')
    expect(deduct.mock.calls[0]?.[1]).toBe(1)
    expect(deduct.mock.calls[0]?.[2]).toMatch(
      /^prod\.seckill:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
    expect(createOrder).toHaveBeenCalledTimes(2)
    expect(createOrder.mock.calls[0]?.[1]).toBe('trade.order:key-1')
    expect(createOrder.mock.calls[1]?.[1]).toBe('trade.order:key-1')
    expect(issueKey).toHaveBeenCalledTimes(1)
    expect(createOrder.mock.calls[0]?.[0]).toEqual({
      itemId: 'item_1',
      qty: 1,
      receiverName: STORED_RECEIVER.receiverName,
      receiverPhone: STORED_RECEIVER.receiverPhone,
      receiverAddress: STORED_RECEIVER.receiverAddress,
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

describe('扣减超时按同一幂等键重放(spec「扣减超时按同一幂等键重放」)', () => {
  const DEDUCT_KEY = 'prod.seckill:key-deduct'

  it('超时同键重放一次:第二次成功即继续建单,不生成第二把键', async () => {
    let deductAttempt = 0
    const deduct = vi.fn<SeckillDeductFn>(async () => {
      deductAttempt += 1
      // 第一次超时 = 结果未知;服务端可能已扣减,只能拿同一把键问一次
      if (deductAttempt === 1) {
        throw new ApiError('请求超时,请稍后重试', { kind: 'timeout' })
      }
      return makeDeductResult()
    })
    const createOrder = vi.fn<SeckillOrderFn>(async () => ORDER_SUBMIT_RESULT)
    const issueDeductKey = vi.fn(() => DEDUCT_KEY)
    const { controller } = createTestController({ deduct, createOrder, issueDeductKey })

    await controller.load({ actId: 'act_1' })
    await controller.purchase()

    // 调用计数是硬证据:正好两次,且两次的键完全相同(不是只断言最终状态)
    expect(deduct).toHaveBeenCalledTimes(2)
    expect(deduct.mock.calls[0]).toEqual(['act_1', 1, DEDUCT_KEY])
    expect(deduct.mock.calls[1]).toEqual(['act_1', 1, DEDUCT_KEY])
    expect(deduct.mock.calls[1]?.[2]).toBe(deduct.mock.calls[0]?.[2])
    // 键生成器只调一次:重放不是新意图
    expect(issueDeductKey).toHaveBeenCalledTimes(1)

    // 重放拿到凭证后照常进入第二步(建单用 trade.order 键,与扣减键互不混用)
    expect(createOrder).toHaveBeenCalledTimes(1)
    expect(createOrder.mock.calls[0]?.[1]).toBe('trade.order:key-1')
    expect(createOrder.mock.calls[0]?.[0]).toEqual({
      itemId: 'item_1',
      qty: 1,
      receiverName: STORED_RECEIVER.receiverName,
      receiverPhone: STORED_RECEIVER.receiverPhone,
      receiverAddress: STORED_RECEIVER.receiverAddress,
      seckillVoucher: 'skv_1',
    })
    expect(controller.model.value.purchaseOrderId).toBe('O-1')
    expect(controller.model.value.purchaseError).toBe('')
    expect(controller.model.value.closed).toBe(false)
  })

  it('重放仍超时落不可再抢:不再发第三次扣减,也不建单', async () => {
    const deduct = vi.fn<SeckillDeductFn>(async () => {
      throw new ApiError('请求超时,请稍后重试', { kind: 'timeout' })
    })
    const createOrder = vi.fn<SeckillOrderFn>(async () => ORDER_SUBMIT_RESULT)
    const issueDeductKey = vi.fn(() => DEDUCT_KEY)
    const { controller } = createTestController({ deduct, createOrder, issueDeductKey })

    await controller.load({ actId: 'act_1' })
    await controller.purchase()

    // 只重放一次:两次超时后 MUST NOT 自动发第三次
    expect(deduct).toHaveBeenCalledTimes(2)
    expect(deduct.mock.calls[0]?.[2]).toBe(DEDUCT_KEY)
    expect(deduct.mock.calls[1]?.[2]).toBe(DEDUCT_KEY)
    expect(createOrder).not.toHaveBeenCalled()

    const model = controller.model.value
    expect(model.closed).toBe(true)
    expect(model.closedReason).toBe(SECKILL_DEDUCT_UNKNOWN_TEXT)
    expect(model.closedReason).toContain('不可再抢')
    expect(model.canBuy).toBe(false)
    expect(model.purchaseButtonText).toBe('不可抢购')
    expect(model.purchaseError).toBe('请求超时,请稍后重试')

    // 落「不可再抢」后再点也不会发出第三次扣减
    await controller.purchase()
    expect(deduct).toHaveBeenCalledTimes(2)
    expect(createOrder).not.toHaveBeenCalled()
  })
})

describe('秒杀建单补收货信息(任务 5.8 / spec「缺收货信息不建单」)', () => {
  it('缺收货信息时不发起建单且扣减仍为 1 次', async () => {
    const deduct = vi.fn<SeckillDeductFn>(async () => makeDeductResult())
    const createOrder = vi.fn<SeckillOrderFn>(async () => ORDER_SUBMIT_RESULT)
    const { controller } = createTestController({
      deduct,
      createOrder,
      // 首次进入、本地无留存:三项都空
      receiverStorage: createMemoryReceiverStorage(null),
    })

    await controller.load({ actId: 'act_1' })
    await controller.purchase()

    // 扣减只发生一次(凭证已拿到);收货信息缺失 → 建单被拦下,不发建单请求
    expect(deduct).toHaveBeenCalledTimes(1)
    expect(createOrder).not.toHaveBeenCalled()

    const model = controller.model.value
    expect(model.purchaseOrderId).toBeNull()
    // 停在「待补录」:提示可见 + 逐项错误就地展示,不是静默失败
    expect(model.receiverRequired).toBe(true)
    expect(model.receiverPrompt).not.toBe('')
    expect(model.receiver.errors.receiverName).toBe(RECEIVER_NAME_REQUIRED)
    expect(model.receiver.errors.receiverPhone).toBe(RECEIVER_PHONE_REQUIRED)
    expect(model.receiver.errors.receiverAddress).toBe(RECEIVER_ADDRESS_REQUIRED)
    // 按钮仍可点(补录后能继续提交),但不会因此再扣一次
    expect(model.canBuy).toBe(true)
    expect(model.purchaseButtonText).toBe('补全收货信息后提交')

    // 重复点击仍不建单、也不再扣减:凭证没丢,扣减次数保持 1
    await controller.purchase()
    expect(deduct).toHaveBeenCalledTimes(1)
    expect(createOrder).not.toHaveBeenCalled()

    // 只填空白字符 = 没填(trim 后为空),同样不建单
    controller.setReceiver('receiverName', '   ')
    controller.setReceiver('receiverPhone', '   ')
    controller.setReceiver('receiverAddress', '   ')
    await controller.purchase()
    expect(deduct).toHaveBeenCalledTimes(1)
    expect(createOrder).not.toHaveBeenCalled()
  })

  it('补齐后建单请求体含三字段,扣减仍为 1 次', async () => {
    const deduct = vi.fn<SeckillDeductFn>(async () => makeDeductResult())
    const createOrder = vi.fn<SeckillOrderFn>(async () => ORDER_SUBMIT_RESULT)
    const { controller } = createTestController({
      deduct,
      createOrder,
      receiverStorage: createMemoryReceiverStorage(null),
    })

    await controller.load({ actId: 'act_1' })
    // 第一次:扣减成功,但缺收货信息 → 停在待补录
    await controller.purchase()
    expect(deduct).toHaveBeenCalledTimes(1)
    expect(createOrder).not.toHaveBeenCalled()

    // 补录三项(首尾空白应被 trim 掉,不把用户输入的空格带进请求体)
    controller.setReceiver('receiverName', ' 张三 ')
    controller.setReceiver('receiverPhone', '13800138000')
    controller.setReceiver('receiverAddress', ' 浙江省杭州市西湖区文一西路 1 号 ')
    expect(controller.model.value.receiverRequired).toBe(false)

    // 补录后再点:只重建单,扣减接口不会再被调用
    await controller.purchase()

    expect(deduct).toHaveBeenCalledTimes(1)
    expect(createOrder).toHaveBeenCalledTimes(1)
    expect(createOrder.mock.calls[0]?.[0]).toEqual({
      itemId: 'item_1',
      qty: 1,
      receiverName: '张三',
      receiverPhone: '13800138000',
      receiverAddress: '浙江省杭州市西湖区文一西路 1 号',
      seckillVoucher: 'skv_1',
    })
    // 建单幂等键仍复用扣减后生成的那一把(补录不是新的抢购意图)
    expect(createOrder.mock.calls[0]?.[1]).toBe('trade.order:key-1')
    expect(controller.model.value.purchaseOrderId).toBe('O-1')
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
