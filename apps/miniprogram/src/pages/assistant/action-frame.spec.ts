/**
 * 动作帧跳转单测(任务 2.7;R9/R11:本机未起后端,三条分支用等价单测覆盖)。
 *
 * 三条分支各一例:
 * - 需确认先确认:未确认不跳,确认后只跳一次;
 * - 未映射不猜路径:目标不在 `src/router/routes.ts` → 提示「没找到可跳转的页面」且不跳转;
 * - 越权不跳转:`/assist/navigate` 返回 `2002` → 提示无权限且不跳转。
 *
 * 另外锁定「动作帧自带 route 时不再调导航接口」与「非 NAVIGATE 帧不触发跳转」两条边界。
 */

import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import {
  NAVIGATE_FORBIDDEN_MESSAGE,
  NAVIGATE_NOT_FOUND_MESSAGE,
  executeActionFrame,
} from './action-frame'
import type { ActionFrameDeps, ChatActionFrame, NavigateResultLike } from './action-frame'

interface Harness {
  readonly deps: ActionFrameDeps
  readonly resolveRoute: ReturnType<typeof vi.fn<(intent: string) => Promise<NavigateResultLike>>>
  readonly confirm: ReturnType<typeof vi.fn<(content: string) => Promise<boolean>>>
  readonly navigateTo: ReturnType<typeof vi.fn<(url: string) => void>>
}

const createHarness = (): Harness => {
  const resolveRoute = vi.fn<(intent: string) => Promise<NavigateResultLike>>()
  const confirm = vi.fn<(content: string) => Promise<boolean>>()
  const navigateTo = vi.fn<(url: string) => void>()
  return { deps: { resolveRoute, confirm, navigateTo }, resolveRoute, confirm, navigateTo }
}

describe('动作帧跳转三分支', () => {
  it('需确认先确认：未确认不跳，确认后只跳一次', async () => {
    const { deps, resolveRoute, confirm, navigateTo } = createHarness()
    const frame: ChatActionFrame = {
      type: 'NAVIGATE',
      title: '我的订单',
      route: '/pages/order/list',
      needConfirm: true,
    }

    confirm.mockResolvedValue(false)
    const cancelled = await executeActionFrame(frame, {}, deps)

    expect(cancelled.kind).toBe('cancelled')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(confirm).toHaveBeenCalledWith('即将前往「我的订单」，确认跳转？')
    expect(navigateTo).not.toHaveBeenCalled()

    confirm.mockResolvedValue(true)
    const navigated = await executeActionFrame(frame, {}, deps)

    expect(navigated).toMatchObject({ kind: 'navigated', route: '/pages/order/list' })
    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalledWith('/pages/order/list')
    // 动作帧已带目标:不再额外调 /assist/navigate
    expect(resolveRoute).not.toHaveBeenCalled()
  })

  it('未映射不猜路径：目标不在 routes.ts → 提示「没找到可跳转的页面」且不跳转', async () => {
    const { deps, confirm, navigateTo } = createHarness()

    const outcome = await executeActionFrame(
      { type: 'NAVIGATE', title: '我要投诉', route: '/pages/complain/create' },
      {},
      deps,
    )

    expect(outcome.kind).toBe('not-found')
    expect(outcome.message).toBe(NAVIGATE_NOT_FOUND_MESSAGE)
    expect(outcome.message).toContain('没找到可跳转的页面')
    expect(navigateTo).not.toHaveBeenCalled()
    // 未映射先于确认:连确认都不弹
    expect(confirm).not.toHaveBeenCalled()

    // 动作帧既无 route 也无 intent:同样不猜路径
    const noTarget = await executeActionFrame({ type: 'NAVIGATE', title: '去看看' }, {}, deps)
    expect(noTarget.kind).toBe('not-found')
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('越权不跳转：/assist/navigate 返回 2002 → 提示无权限且不跳转', async () => {
    const { deps, resolveRoute, confirm, navigateTo } = createHarness()
    resolveRoute.mockRejectedValue(
      new ApiError('无权访问该页面', { kind: 'forbidden', code: 2002, status: 403 }),
    )

    const outcome = await executeActionFrame(
      { type: 'NAVIGATE', title: '我的订单' },
      { intent: 'order_list' },
      deps,
    )

    expect(resolveRoute).toHaveBeenCalledTimes(1)
    expect(resolveRoute).toHaveBeenCalledWith('order_list')
    expect(outcome.kind).toBe('forbidden')
    expect(outcome.message).toBe(NAVIGATE_FORBIDDEN_MESSAGE)
    expect(outcome.message).toContain('无权限')
    expect(navigateTo).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('动作帧跳转边界', () => {
  it('语义路径别名：/wallet 需确认，确认前不跳，确认后解析为 /pages/mine/index 且只跳一次', async () => {
    const { deps, confirm, navigateTo } = createHarness()
    const frame: ChatActionFrame = {
      type: 'NAVIGATE',
      title: '我的钱包',
      route: '/wallet',
      needConfirm: true,
    }

    confirm.mockResolvedValue(false)
    const cancelled = await executeActionFrame(frame, {}, deps)

    expect(cancelled.kind).toBe('cancelled')
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(navigateTo).not.toHaveBeenCalled()

    confirm.mockResolvedValue(true)
    const navigated = await executeActionFrame(frame, {}, deps)

    expect(navigated.kind).toBe('navigated')
    expect(navigated.route).toBe('/pages/mine/index')
    expect(navigateTo).toHaveBeenCalledTimes(1)
    expect(navigateTo).toHaveBeenCalledWith('/pages/mine/index')
    expect(navigateTo.mock.calls.flat()).not.toContain('/wallet')
  })

  it('语义路径别名只处理不带 query 的精确路径：/wallet?x=1 按未找到处理', async () => {
    const { deps, confirm, navigateTo } = createHarness()

    const outcome = await executeActionFrame(
      { type: 'NAVIGATE', title: '我的钱包', route: '/wallet?x=1' },
      {},
      deps,
    )

    expect(outcome.kind).toBe('not-found')
    expect(outcome.message).toBe(NAVIGATE_NOT_FOUND_MESSAGE)
    expect(navigateTo).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('未注册路径（/me/wallet）按未找到处理，别名表不会放行任意路由', async () => {
    const { deps, confirm, navigateTo } = createHarness()

    const outcome = await executeActionFrame(
      { type: 'NAVIGATE', title: '我的钱包', route: '/me/wallet' },
      {},
      deps,
    )

    expect(outcome.kind).toBe('not-found')
    expect(outcome.message).toBe(NAVIGATE_NOT_FOUND_MESSAGE)
    expect(navigateTo).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })

  it('导航接口 3006 / 404 统一成「没找到可跳转的页面」', async () => {
    const { deps, resolveRoute, navigateTo } = createHarness()
    resolveRoute.mockRejectedValue(
      new ApiError('未找到可跳转的页面', { kind: 'business', code: 3006, status: 404 }),
    )

    const outcome = await executeActionFrame(
      { type: 'NAVIGATE', title: '我要投诉' },
      { intent: 'complaint' },
      deps,
    )

    expect(outcome.kind).toBe('not-found')
    expect(outcome.message).toBe(NAVIGATE_NOT_FOUND_MESSAGE)
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('缺 route 时按意图调接口，并用返回的 confirmText 二次确认后跳转', async () => {
    const { deps, resolveRoute, confirm, navigateTo } = createHarness()
    resolveRoute.mockResolvedValue({
      route: '/pages/shop/detail?merchantId=m_1001',
      needConfirm: true,
      confirmText: '即将前往「一店一档」，确认跳转？',
      title: '一店一档',
    })
    confirm.mockResolvedValue(true)

    const outcome = await executeActionFrame(
      { type: 'NAVIGATE', title: '一店一档' },
      { intent: 'merchant_detail' },
      deps,
    )

    expect(resolveRoute).toHaveBeenCalledWith('merchant_detail')
    expect(confirm).toHaveBeenCalledWith('即将前往「一店一档」，确认跳转？')
    expect(navigateTo).toHaveBeenCalledWith('/pages/shop/detail?merchantId=m_1001')
    expect(outcome.kind).toBe('navigated')
  })

  it('已注册路由的 query 只认契约参数，未知参数按未映射处理(fail closed)', async () => {
    const { deps, navigateTo } = createHarness()

    const allowed = await executeActionFrame(
      { type: 'NAVIGATE', title: '一店一档', route: '/pages/shop/detail?merchantId=m_1001' },
      {},
      deps,
    )
    expect(allowed.kind).toBe('navigated')
    expect(navigateTo).toHaveBeenCalledWith('/pages/shop/detail?merchantId=m_1001')

    const rejected = await executeActionFrame(
      { type: 'NAVIGATE', title: '一店一档', route: '/pages/shop/detail?shopId=m_1001' },
      {},
      deps,
    )
    expect(rejected.kind).toBe('not-found')
    expect(navigateTo).toHaveBeenCalledTimes(1)
  })

  it('非 NAVIGATE 动作帧只展示，不查路由也不跳转', async () => {
    const { deps, resolveRoute, confirm, navigateTo } = createHarness()

    const outcome = await executeActionFrame(
      { type: 'RECOMMEND', title: '为你推荐了三家店' },
      { intent: 'recommend' },
      deps,
    )

    expect(outcome.kind).toBe('ignored')
    expect(resolveRoute).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(navigateTo).not.toHaveBeenCalled()
  })
})
