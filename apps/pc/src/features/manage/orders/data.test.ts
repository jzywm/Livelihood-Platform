/**
 * 订单写操作的数据层透传用例(openspec 变更 complete-trade-service · G3 修复)。
 *
 * 契约对 `POST /trade/orders/{orderId}/cancel` 与 `/accept` 都已声明 `Idempotency-Key`
 * (`$ref` 到 `_common`,键作用域 `orderId + operation`),`packages/api-client` 的
 * `cancelOrders` / `acceptOrders` 用 `{ idempotencyKey }` 选项把它转成请求头。
 *
 * 本文件只锁一件事:**数据层不吞键**——意图层给的键必须原样出现在端点调用上。
 * 键的生成(轮换、按账号隔离、未知结果不换键)由 `useIntentKey` 自己的用例负责;
 * 请求头真的发出去由 `packages/api-client` 的用例负责,三层各测各的,不重复也不遗漏。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { trade as tradeApi } from '@minsheng/api-client'
import type { trade } from '@minsheng/api-client/src/generated'
import { acceptOrder, cancelOrder } from './data'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    trade: {
      ...actual.trade,
      cancelOrders: vi.fn(),
      acceptOrders: vi.fn(),
    },
  }
})

type OrderView = trade.components['schemas']['OrderView']

const ORDER_ID = 'order_test_001'
/** 意图层给出的键形态:场景 slug + uuid v4(`useIntentKey` 的产出形态) */
const CANCEL_KEY = 'manage.order.cancel:9f1c2b34-5d6e-4f70-8a91-0b1c2d3e4f50'
const ACCEPT_KEY = 'manage.order.accept:0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'

/** 契约 `OrderView` 工厂:取消成功时状态固定 `CLOSED` */
function orderView(overrides: Partial<OrderView> = {}): OrderView {
  return {
    orderId: ORDER_ID,
    itemId: 'item_test_001',
    qty: 1,
    totalAmount: 337,
    status: 'CLOSED',
    createdAt: '2026-01-15T02:00:00Z',
    ...overrides,
  }
}

beforeEach(() => {
  vi.mocked(tradeApi.cancelOrders).mockReset()
  vi.mocked(tradeApi.acceptOrders).mockReset()
})

describe('写操作的幂等键透传(G3)', () => {
  it('取消:意图键作为 idempotencyKey 透传给端点(端点层据此写 Idempotency-Key 请求头)', async () => {
    vi.mocked(tradeApi.cancelOrders).mockResolvedValue(orderView())

    const result = await cancelOrder(ORDER_ID, CANCEL_KEY)

    expect(tradeApi.cancelOrders).toHaveBeenCalledTimes(1)
    expect(tradeApi.cancelOrders).toHaveBeenCalledWith(ORDER_ID, {
      idempotencyKey: CANCEL_KEY,
    })
    // 出参原样回传,数据层不改写服务端结果
    expect(result.status).toBe('CLOSED')
  })

  it('验收:同一套写法(键经 options 透传),不是只有取消特殊处理', async () => {
    vi.mocked(tradeApi.acceptOrders).mockResolvedValue({
      orderId: ORDER_ID,
      status: 'COMPLETED',
      action: 'RELEASE',
    })

    await acceptOrder(ORDER_ID, { result: 'ACCEPTED' }, ACCEPT_KEY)

    expect(tradeApi.acceptOrders).toHaveBeenCalledWith(
      ORDER_ID,
      { result: 'ACCEPTED' },
      { idempotencyKey: ACCEPT_KEY },
    )
  })

  it('重试复用同一把键时端点看到的是同一个键(数据层不自造兜底键)', async () => {
    vi.mocked(tradeApi.cancelOrders).mockResolvedValue(orderView())

    await cancelOrder(ORDER_ID, CANCEL_KEY)
    await cancelOrder(ORDER_ID, CANCEL_KEY)

    const keys = vi.mocked(tradeApi.cancelOrders).mock.calls.map((call) => call[1]?.idempotencyKey)
    expect(keys).toEqual([CANCEL_KEY, CANCEL_KEY])
  })
})