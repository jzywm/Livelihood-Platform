import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setRequestLogger } from '../../request'
import { installFakeUni, uninstallFakeUni } from '../../request/test-utils/fake-uni'
import type { FakeUni, RecordedUniCall } from '../../request/test-utils/fake-uni'
import { DEMO_SWITCH_ENV, installMiniProgramDataChannel } from '../../demo'
import {
  createSeckillOrder,
  deductSeckillStock,
  getSeckillActivity,
  listSeckillActivities,
} from './data'
import { makeDetail, makeListPage } from './test-fixtures'
import { readSeckillChannel } from './use-seckill'

/**
 * P-11 数据通道单测(任务 3.1;R13 / R9:本机未起后端,「抢购走演示、列表与详情走真接口」用本文件等价覆盖)。
 *
 * 口径:
 * - 演示通道只覆盖抢购第一步(`src/demo/routes.ts:198-206`),建单走演示路由
 *   (`/trade/orders`,同上 :307-333);活动列表与详情**没有**演示路由,始终回落真接口;
 * - 同一份页面代码(`data.ts` 的端点函数)在开关切换后不改一行;
 * - `readSeckillChannel()` 给出 `isDemo` 与 `NOT_INTEGRATED`,供交付汇总标记「未联调」。
 */

const ENVELOPE_OK = (data: unknown): { statusCode: number; data: unknown } => ({
  statusCode: 200,
  data: {
    code: 0,
    message: 'ok',
    data,
    traceId: 'real-trace-1',
    timestamp: '2026-11-11T00:30:00Z',
  },
})

/** 真实接口的假响应(与后端同形信封):演示模式下不该被抢购两步命中 */
const respondReal = (call: RecordedUniCall): { statusCode: number; data: unknown } => {
  const url = call.url
  if (url.includes('/prod/seckill/activities/act_1/order')) {
    return ENVELOPE_OK({
      orderId: null,
      actId: 'act_1',
      seckillVoucher: 'skv_real',
      deductStatus: 'DEDUCTED',
      remainingStock: 36,
    })
  }
  if (url.includes('/trade/orders')) {
    return ENVELOPE_OK({ orderId: 'O-real', escrowStatus: 'FROZEN' })
  }
  if (url.includes('/prod/seckill/activities/act_1')) return ENVELOPE_OK(makeDetail())
  if (url.includes('/prod/seckill/activities')) return ENVELOPE_OK(makeListPage())
  return { statusCode: 404, data: { code: 3006, message: '对象不存在' } }
}

let fakeUni: FakeUni

beforeEach(() => {
  vi.unstubAllEnvs()
  fakeUni = installFakeUni(respondReal)
  setRequestLogger(null)
})

afterEach(() => {
  vi.unstubAllEnvs()
  uninstallFakeUni()
  setRequestLogger(null)
})

describe('P-11 数据通道', () => {
  it('演示关闭:列表 / 详情 / 扣减 / 建单都走真实传输,建单带幂等键', async () => {
    vi.stubEnv(DEMO_SWITCH_ENV, 'false')
    installMiniProgramDataChannel()

    const page = await listSeckillActivities({})
    const detail = await getSeckillActivity('act_1')
    const deducted = await deductSeckillStock('act_1', 1)
    const created = await createSeckillOrder(
      { itemId: 'item_1', qty: 1, seckillVoucher: deducted.seckillVoucher },
      'trade.order:key-1',
    )

    expect(page.list?.[0]?.actId).toBe('act_1')
    expect(detail.serverTime).toBe('2026-11-11T00:30:00Z')
    expect(deducted.seckillVoucher).toBe('skv_real')
    expect(created.orderId).toBe('O-real')

    expect(fakeUni.calls).toHaveLength(4)
    expect(fakeUni.calls[2]?.url).toContain('/prod/seckill/activities/act_1/order')
    expect(fakeUni.calls[3]?.url).toContain('/trade/orders')
    expect(fakeUni.calls[3]?.header['Idempotency-Key']).toBe('trade.order:key-1')

    expect(readSeckillChannel()).toEqual({ isDemo: false, integration: 'NOT_INTEGRATED' })
  })

  it('演示开启:抢购两步走演示通道(不发请求),活动列表与详情仍走真接口', async () => {
    vi.stubEnv(DEMO_SWITCH_ENV, 'true')
    installMiniProgramDataChannel()
    fakeUni.calls.length = 0

    // 活动列表与详情:演示路由没有覆盖 → 回落真接口(正是 spec「活动列表与详情用真接口」)
    const page = await listSeckillActivities({})
    const detail = await getSeckillActivity('act_1')
    expect(fakeUni.calls).toHaveLength(2)
    expect(page.list?.[0]?.actId).toBe('act_1')
    expect(detail.activity.actId).toBe('act_1')

    // 抢购两步:命中演示路由,不再发请求
    const deducted = await deductSeckillStock('act_1', 1)
    const created = await createSeckillOrder(
      { itemId: 'item_1', qty: 1, seckillVoucher: deducted.seckillVoucher },
      'trade.order:key-1',
    )

    expect(fakeUni.calls).toHaveLength(2)
    expect(deducted.seckillVoucher.startsWith('skv_')).toBe(true)
    expect(created.orderId).not.toBe('')
    expect(readSeckillChannel()).toEqual({ isDemo: true, integration: 'NOT_INTEGRATED' })
  })

  it('演示开关只切通道,不改页面调用方式:同一函数两种模式下都返回契约同形数据', async () => {
    vi.stubEnv(DEMO_SWITCH_ENV, 'true')
    installMiniProgramDataChannel()
    const demoDeduct = await deductSeckillStock('act_1', 1)

    vi.stubEnv(DEMO_SWITCH_ENV, 'false')
    installMiniProgramDataChannel()
    const realDeduct = await deductSeckillStock('act_1', 1)

    // 两种通道都产出一次性凭证与活动余量,页面代码零改动
    expect(demoDeduct.actId).toBe('act_1')
    expect(realDeduct.actId).toBe('act_1')
    expect(demoDeduct.seckillVoucher).not.toBe(realDeduct.seckillVoucher)
    expect(typeof demoDeduct.remainingStock).toBe('number')
    expect(readSeckillChannel().isDemo).toBe(false)
  })
})
