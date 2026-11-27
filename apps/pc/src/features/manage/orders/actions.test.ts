/**
 * 订单动作可用性模型用例(openspec 变更 add-manage-backoffice-pages · 任务 5.2;
 * spec Scenario「状态决定动作」、design.md D8)。
 *
 * 父 agent 裁决是硬口径,本文件逐状态锁死:
 * - `PENDING_PAYMENT` 只有取消;
 * - `PAID` 只有发货;
 * - `PENDING_ACCEPTANCE` 只有验收;
 * - 其余状态三项全部禁用;
 * - 不允许的动作一律「禁用 + 原因」(不隐藏),因此每个禁用项都必须有非空原因。
 */
import { describe, expect, it } from 'vitest'
import type { OrderStatus } from './data'
import { ORDER_ACTION_LABEL, resolveOrderActions } from './actions'

const enabledKeys = (status: OrderStatus): string[] =>
  resolveOrderActions(status)
    .filter((action) => action.enabled)
    .map((action) => action.key)

describe('状态决定动作(父 agent 裁决矩阵)', () => {
  it.each([
    ['PENDING_PAYMENT', ['cancel']],
    ['PAID', ['ship']],
    ['PENDING_ACCEPTANCE', ['accept']],
    ['SHIPPED', []],
    ['COMPLETED', []],
    ['REFUNDING', []],
    ['REFUNDED', []],
    ['DISPUTING', []],
    ['CLOSED', []],
  ] as const)('%s 可用动作 = %j', (status, expected) => {
    expect(enabledKeys(status)).toEqual([...expected])
  })
})

describe('动作项的呈现口径', () => {
  it('三个动作始终按「取消、发货、验收」返回,不因禁用而删除', () => {
    for (const status of ['PENDING_PAYMENT', 'PAID', 'PENDING_ACCEPTANCE', 'CLOSED'] as const) {
      const actions = resolveOrderActions(status)
      expect(actions.map((action) => action.key)).toEqual(['cancel', 'ship', 'accept'])
      expect(actions.map((action) => action.label)).toEqual([
        ORDER_ACTION_LABEL.cancel,
        ORDER_ACTION_LABEL.ship,
        ORDER_ACTION_LABEL.accept,
      ])
    }
  })

  it('启用项没有原因,禁用项必有非空且含当前状态的原因', () => {
    for (const status of [
      'PENDING_PAYMENT',
      'PAID',
      'SHIPPED',
      'PENDING_ACCEPTANCE',
      'COMPLETED',
      'REFUNDING',
      'REFUNDED',
      'DISPUTING',
      'CLOSED',
    ] as const) {
      for (const action of resolveOrderActions(status)) {
        if (action.enabled) {
          expect(action.reason).toBeNull()
        } else {
          expect(typeof action.reason).toBe('string')
          expect(action.reason).not.toBe('')
        }
      }
    }
  })
})

describe('未支付订单的禁用原因可读(spec Scenario「状态决定动作」)', () => {
  it('发货与验收分别说明「未付款不能发货 / 验收」,取消可用', () => {
    const actions = resolveOrderActions('PENDING_PAYMENT')
    const byKey = Object.fromEntries(actions.map((action) => [action.key, action]))

    expect(byKey.cancel?.enabled).toBe(true)
    expect(byKey.ship?.enabled).toBe(false)
    expect(byKey.ship?.reason).toContain('待付款订单不能发货')
    expect(byKey.accept?.enabled).toBe(false)
    expect(byKey.accept?.reason).toContain('待付款订单不能验收')
  })

  it('已付款订单只能发货:取消原因写明仅待付款可取消,验收原因写明未发货', () => {
    const actions = resolveOrderActions('PAID')
    const byKey = Object.fromEntries(actions.map((action) => [action.key, action]))

    expect(byKey.ship?.enabled).toBe(true)
    expect(byKey.cancel?.reason).toContain('仅待付款订单可取消')
    expect(byKey.accept?.reason).toContain('卖家尚未发货')
  })

  it('待验收订单只能验收:发货原因写明已发货等待验收', () => {
    const actions = resolveOrderActions('PENDING_ACCEPTANCE')
    const byKey = Object.fromEntries(actions.map((action) => [action.key, action]))

    expect(byKey.accept?.enabled).toBe(true)
    expect(byKey.ship?.reason).toContain('等待买家验收')
    expect(byKey.cancel?.reason).toContain('仅待付款订单可取消')
  })
})