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
import { createSeckillController, readSeckillChannel } from './use-seckill'

/**
 * P-11 数据通道单测(任务 3.1 / 2.3;R13 / R9:本机未起后端,用假 `uni.request` 等价覆盖)。
 *
 * 口径(design D2 / spec「仅覆盖后端缺口」「按 operation 切换」):
 * - 演示通道只覆盖后端尚未落地的 DELIVERY(P-09)两个 operation;P-11 的列表 / 详情 /
 *   扣减 / 建单后端均已就绪,**演示路由已整组移除**;
 * - 因此无论 `VITE_MP_DEMO_ENABLED` 取什么值,本页四步请求都打到真实契约 path:
 *   扣减 `POST /prod/seckill/activities/{actId}/order`、建单 `POST /trade/orders`;
 * - 同一份页面代码(`data.ts` 的端点函数)在开关切换后不改一行;
 * - 本页 `isDemo` 恒 false(不渲染「演示数据」标注),`integration` 仍按交付汇总口径为
 *   `NOT_INTEGRATED`(是否改判为已联调属交付记录 6.5,不在本文件断言)。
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

/** 真实接口的假响应(与后端同形信封):演示开关打开也只会被这四条命中 */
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

/** 抢购第一步的幂等键(键作用域 `actId + accountId`,同键重放返回同一凭证) */
const DEDUCT_KEY = 'prod.seckill:key-deduct'
/** 抢购第二步的幂等键(slug 与 api-client 的 `trade.order` 一致) */
const ORDER_KEY = 'trade.order:key-1'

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

describe('P-11 数据通道(演示已不覆盖本页)', () => {
  it('演示关闭:列表 / 详情 / 扣减 / 建单都走真实传输,两步各带幂等键', async () => {
    vi.stubEnv(DEMO_SWITCH_ENV, 'false')
    installMiniProgramDataChannel()

    const page = await listSeckillActivities({})
    const detail = await getSeckillActivity('act_1')
    const deducted = await deductSeckillStock('act_1', 1, DEDUCT_KEY)
    const created = await createSeckillOrder(
      {
        itemId: 'item_1',
        qty: 1,
        receiverName: '张三',
        receiverPhone: '13800138000',
        receiverAddress: '浙江省杭州市西湖区文一西路 1 号',
        seckillVoucher: deducted.seckillVoucher,
      },
      ORDER_KEY,
    )

    expect(page.list?.[0]?.actId).toBe('act_1')
    expect(detail.serverTime).toBe('2026-11-11T00:30:00Z')
    expect(deducted.seckillVoucher).toBe('skv_real')
    expect(created.orderId).toBe('O-real')

    expect(fakeUni.calls).toHaveLength(4)
    expect(fakeUni.calls[2]?.url).toContain('/prod/seckill/activities/act_1/order')
    expect(fakeUni.calls[2]?.header['Idempotency-Key']).toBe(DEDUCT_KEY)
    expect(fakeUni.calls[3]?.url).toContain('/trade/orders')
    expect(fakeUni.calls[3]?.header['Idempotency-Key']).toBe(ORDER_KEY)

    expect(readSeckillChannel()).toEqual({ isDemo: false, integration: 'NOT_INTEGRATED' })
  })

  it('演示开启:抢购两步仍打到真实 path,不再命中演示通道', async () => {
    vi.stubEnv(DEMO_SWITCH_ENV, 'true')
    installMiniProgramDataChannel()
    fakeUni.calls.length = 0

    // 活动列表与详情:真实接口(后端已就绪,不因整端开关被挡在演示之后)
    const page = await listSeckillActivities({})
    const detail = await getSeckillActivity('act_1')
    expect(page.list?.[0]?.actId).toBe('act_1')
    expect(detail.activity.actId).toBe('act_1')

    // 抢购两步:同样打真实 path(演示路由已整组移除)
    const deducted = await deductSeckillStock('act_1', 1, DEDUCT_KEY)
    const created = await createSeckillOrder(
      {
        itemId: 'item_1',
        qty: 1,
        receiverName: '张三',
        receiverPhone: '13800138000',
        receiverAddress: '浙江省杭州市西湖区文一西路 1 号',
        seckillVoucher: deducted.seckillVoucher,
      },
      ORDER_KEY,
    )

    expect(fakeUni.calls).toHaveLength(4)
    expect(fakeUni.calls[2]?.url).toContain('/prod/seckill/activities/act_1/order')
    expect(fakeUni.calls[2]?.header['Idempotency-Key']).toBe(DEDUCT_KEY)
    expect(fakeUni.calls[3]?.url).toContain('/trade/orders')
    expect(fakeUni.calls[3]?.header['Idempotency-Key']).toBe(ORDER_KEY)

    // 出参来自真实响应的信封(演示信封的 traceId 是 demo-*),证明未被演示通道截获
    expect(deducted.seckillVoucher).toBe('skv_real')
    expect(created.orderId).toBe('O-real')
    expect(readSeckillChannel()).toEqual({ isDemo: false, integration: 'NOT_INTEGRATED' })
  })

  it('演示开关只切通道配置,不改页面调用方式:两种模式下扣减都返回同一真实契约数据', async () => {
    vi.stubEnv(DEMO_SWITCH_ENV, 'true')
    installMiniProgramDataChannel()
    const deductCallsBefore = fakeUni.calls.length
    const demoModeDeduct = await deductSeckillStock('act_1', 1, DEDUCT_KEY)

    vi.stubEnv(DEMO_SWITCH_ENV, 'false')
    installMiniProgramDataChannel()
    const realModeDeduct = await deductSeckillStock('act_1', 1, DEDUCT_KEY)

    // 两次都打到真实 path(开关只决定是否装配演示装饰器,本页无演示 operation)
    const deductCalls = fakeUni.calls.slice(deductCallsBefore)
    expect(deductCalls).toHaveLength(2)
    for (const call of deductCalls) {
      expect(call.url).toContain('/prod/seckill/activities/act_1/order')
      expect(call.header['Idempotency-Key']).toBe(DEDUCT_KEY)
    }
    expect(demoModeDeduct.actId).toBe('act_1')
    expect(realModeDeduct.actId).toBe('act_1')
    expect(demoModeDeduct.seckillVoucher).toBe(realModeDeduct.seckillVoucher)
    expect(typeof realModeDeduct.remainingStock).toBe('number')
    expect(readSeckillChannel().isDemo).toBe(false)
  })

  it('P-11 已转真接口:任何开关状态下都不渲染「演示数据」标注', () => {
    for (const switchValue of ['true', 'false']) {
      vi.stubEnv(DEMO_SWITCH_ENV, switchValue)
      installMiniProgramDataChannel()

      // 通道判据 + 页面模型双口径都必须是 false(标注由 model.isDemo 决定)
      expect(readSeckillChannel()).toEqual({ isDemo: false, integration: 'NOT_INTEGRATED' })
      const controller = createSeckillController({
        fetchActivities: async () => makeListPage(),
        fetchActivity: async () => makeDetail(),
      })
      expect(controller.model.value.isDemo).toBe(false)
      controller.onUnload()
    }
  })
})