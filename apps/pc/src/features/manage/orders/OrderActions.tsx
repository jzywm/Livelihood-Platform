/**
 * 订单行内动作区(openspec 变更 add-manage-backoffice-pages · 任务 5.2;
 * spec Scenario「状态决定动作」「重复提交不产生第二次状态迁移」、design.md D6 / D8)。
 *
 * 三件事:
 * 1. 可用性:三项动作(取消 / 发货 / 验收)一律渲染,不允许的动作走 `disabled` 并附可见原因;
 *    判定只来自 `actions.ts` 的 `resolveOrderActions`,本组件不写第二套状态矩阵;
 * 2. 防重复:三个动作各经 `useIntentKey` 取键(D6)。契约对取消与验收均已声明
 *    `Idempotency-Key`(complete-trade-service 1.2,键作用域 `orderId + operation`),
 *    两把键都经数据层原样透传为请求头:同键重放由服务端返回首次结果、不重复写时间轴事件。
 *    本组件的同步闸门(`busyRef`)只额外挡住「同一把键在途时重复点击」,不替代幂等键;
 *    服务端对第二次提交返回 3007 时按「订单状态已变更，已刷新列表」处理,MUST NOT 再提示成功;
 * 3. 结果回报:把「成功 / 状态已变更 / 失败 / 未知」连同可核对文案交给页面,页面负责提示与刷新。
 *
 * 验收动作固定提交 `result: 'ACCEPTED'`(契约 `AcceptRequest`:确认验收 → 全额放款)。
 * 部分拒收 / 全额拒收需要买家填写拒收明细与证据,不属任务 5.2 的「验收」动作范围,本组件不擅自扩展。
 */
import { useRef } from 'react'
import type { CSSProperties } from 'react'
import { designTokens } from '@minsheng/ui'
import type { IntentPhase } from '@minsheng/api-client'
import { useIntentKey } from '../../../hooks/useIntentKey'
import { ORDER_STATE_CONFLICT_CODE, resolveOrderActions } from './actions'
import type { OrderActionKey, OrderActionOutcome } from './actions'
import { cancelOrder, shipOrder, acceptOrder } from './data'
import type {
  OrderAcceptResult,
  OrderCancelResult,
  OrderListItem,
  OrderShipResult,
} from './data'
import { orderStatusLabel } from './display'

/** 三个意图场景 slug(≤20 字符,符合幂等键 slug 规则);键由 `useIntentKey` 生成,本组件不造键 */
export const ORDER_CANCEL_INTENT = 'manage.order.cancel'
export const ORDER_SHIP_INTENT = 'manage.order.ship'
export const ORDER_ACCEPT_INTENT = 'manage.order.accept'

export interface OrderActionsProps {
  /** 当前订单(契约 `OrderItem`):状态决定动作可用性 */
  readonly order: OrderListItem
  /** 动作结果回报:页面据此渲染提示,并在非失败结果上刷新列表 */
  readonly onOutcome: (outcome: OrderActionOutcome) => void
}

/** 写函数返回值的持有器:赋值发生在异步闭包内,用显式取值函数避免 TS 把它窄化成 null */
interface ResultHolder<T> {
  value: T | null
}

function readHolder<T>(holder: ResultHolder<T>): T | null {
  return holder.value
}

interface FailureInfo {
  readonly code: number | undefined
  readonly message: string | undefined
}

/** 从异常里只取展示需要的两个字段(ApiError 结构),不把异常对象带到页面 */
function describeFailure(error: unknown): FailureInfo {
  if (typeof error !== 'object' || error === null) return { code: undefined, message: undefined }
  const record = error as { code?: unknown; message?: unknown }
  return {
    code: typeof record.code === 'number' ? record.code : undefined,
    message:
      typeof record.message === 'string' && record.message.trim() !== ''
        ? record.message
        : undefined,
  }
}

const FAILED_FALLBACK = '请稍后重试'

const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
}

const BUTTON_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: designTokens.space['2'],
}

const BUTTON_STYLE: CSSProperties = {
  padding: `${designTokens.space['1']} ${designTokens.space['2']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.sm,
  cursor: 'pointer',
}

const REASON_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textSecondary,
}

export function OrderActions({ order, onOutcome }: OrderActionsProps) {
  const { orderId } = order

  // D6:三个动作各取一把键;载荷只含订单号,同一订单同一动作在成功前复用同一把键
  const cancelIntent = useIntentKey({
    intent: ORDER_CANCEL_INTENT,
    payload: { orderId, action: 'cancel' },
  })
  const shipIntent = useIntentKey({
    intent: ORDER_SHIP_INTENT,
    payload: { orderId, action: 'ship' },
  })
  const acceptIntent = useIntentKey({
    intent: ORDER_ACCEPT_INTENT,
    payload: { orderId, action: 'accept' },
  })

  /**
   * 同步在途闸门:`phase` 要等 React 重渲染后才变成 submitting,
   * 连点时第二次点击可能读到旧渲染;因此用 ref 在事件处理函数内同步上锁,发完请求才释放。
   * 它只防「同一个键在途时重复点击」,幂等由透传给端点的意图键承担(D6)。
   */
  const busyRef = useRef(false)

  const finish = (
    action: OrderActionKey,
    kind: OrderActionOutcome['kind'],
    message: string,
  ): void => {
    onOutcome({ action, orderId, kind, message })
  }

  /** 3007:订单已被别的动作推进(含重复提交),按状态已变更处理,绝不提示成功 */
  const handleStateConflict = (action: OrderActionKey): void => {
    finish(action, 'state-changed', `订单状态已变更，已刷新列表（订单 ${orderId}）`)
  }

  const handleCancel = async (): Promise<void> => {
    if (busyRef.current) return
    busyRef.current = true
    const holder: ResultHolder<OrderCancelResult> = { value: null }
    let failure: unknown = null
    try {
      const outcome = await cancelIntent.submit(async ({ key }) => {
        try {
          holder.value = await cancelOrder(orderId, key)
          return { status: 200, code: 0 }
        } catch (cause) {
          failure = cause
          throw cause
        }
      })
      if (outcome === null) return
      if (outcome === 'success') {
        const status = readHolder(holder)?.status ?? 'CLOSED'
        finish('cancel', 'success', `订单 ${orderId} 已取消（状态：${orderStatusLabel(status)}）`)
        return
      }
      if (outcome === 'unknown') {
        finish('cancel', 'unknown', `订单 ${orderId} 的取消结果未知，已刷新列表，请核对订单状态`)
        return
      }
      const info = describeFailure(failure)
      if (info.code === ORDER_STATE_CONFLICT_CODE) {
        handleStateConflict('cancel')
        return
      }
      finish('cancel', 'failed', `订单 ${orderId} 取消失败：${info.message ?? FAILED_FALLBACK}`)
    } finally {
      busyRef.current = false
    }
  }

  const handleShip = async (): Promise<void> => {
    if (busyRef.current) return
    busyRef.current = true
    const holder: ResultHolder<OrderShipResult> = { value: null }
    let failure: unknown = null
    try {
      const outcome = await shipIntent.submit(async () => {
        try {
          // 契约 `ShipRequest` 的 logisticsNo / carrier 均可选;列表页不采集物流信息,先不填
          holder.value = await shipOrder(orderId, {})
          return { status: 200, code: 0 }
        } catch (cause) {
          failure = cause
          throw cause
        }
      })
      if (outcome === null) return
      if (outcome === 'success') {
        const status = readHolder(holder)?.status ?? 'SHIPPED'
        finish('ship', 'success', `订单 ${orderId} 已发货（状态：${orderStatusLabel(status)}）`)
        return
      }
      if (outcome === 'unknown') {
        finish('ship', 'unknown', `订单 ${orderId} 的发货结果未知，已刷新列表，请核对订单状态`)
        return
      }
      const info = describeFailure(failure)
      if (info.code === ORDER_STATE_CONFLICT_CODE) {
        handleStateConflict('ship')
        return
      }
      finish('ship', 'failed', `订单 ${orderId} 发货失败：${info.message ?? FAILED_FALLBACK}`)
    } finally {
      busyRef.current = false
    }
  }

  const handleAccept = async (): Promise<void> => {
    if (busyRef.current) return
    busyRef.current = true
    const holder: ResultHolder<OrderAcceptResult> = { value: null }
    let failure: unknown = null
    try {
      const outcome = await acceptIntent.submit(async ({ key }) => {
        try {
          holder.value = await acceptOrder(orderId, { result: 'ACCEPTED' }, key)
          return { status: 200, code: 0 }
        } catch (cause) {
          failure = cause
          throw cause
        }
      })
      if (outcome === null) return
      if (outcome === 'success') {
        const status = readHolder(holder)?.status ?? 'COMPLETED'
        finish('accept', 'success', `订单 ${orderId} 已验收（状态：${orderStatusLabel(status)}）`)
        return
      }
      if (outcome === 'unknown') {
        finish('accept', 'unknown', `订单 ${orderId} 的验收结果未知，已刷新列表，请核对订单状态`)
        return
      }
      const info = describeFailure(failure)
      if (info.code === ORDER_STATE_CONFLICT_CODE) {
        handleStateConflict('accept')
        return
      }
      finish('accept', 'failed', `订单 ${orderId} 验收失败：${info.message ?? FAILED_FALLBACK}`)
    } finally {
      busyRef.current = false
    }
  }

  const intents: Readonly<Record<OrderActionKey, { readonly phase: IntentPhase }>> = {
    cancel: cancelIntent,
    ship: shipIntent,
    accept: acceptIntent,
  }
  const handlers: Readonly<Record<OrderActionKey, () => Promise<void>>> = {
    cancel: handleCancel,
    ship: handleShip,
    accept: handleAccept,
  }

  const actions = resolveOrderActions(order.status)
  const disabledActions = actions.filter((action) => !action.enabled)

  return (
    <div data-testid={`order-actions-${orderId}`} style={ROOT_STYLE}>
      <div style={BUTTON_ROW_STYLE}>
        {actions.map((action) => {
          const phase = intents[action.key].phase
          // 提交中 / 结果未知时锁住按钮:结果未知必须先核对,不能悄悄换新意图重提(D5);
          // 明确失败与成功不锁,失败可重试,成功后的再次提交由服务端以 3007 兜底(D8)
          const locked = phase === 'submitting' || phase === 'unknown'
          const disabled = !action.enabled || locked
          const title =
            action.reason ??
            (phase === 'submitting'
              ? '正在提交，请勿重复操作'
              : phase === 'unknown'
                ? '上次提交结果未知，请先核对订单状态'
                : undefined)
          return (
            <button
              key={action.key}
              type="button"
              data-testid={`order-action-${action.key}`}
              disabled={disabled}
              title={title}
              style={BUTTON_STYLE}
              onClick={() => {
                void handlers[action.key]()
              }}
            >
              {action.label}
            </button>
          )
        })}
      </div>
      {disabledActions.length === 0 ? null : (
        <p data-testid={`order-action-reasons-${orderId}`} style={REASON_STYLE}>
          不可用原因：
          {disabledActions.map((action) => `${action.label}—${action.reason}`).join('；')}
        </p>
      )}
    </div>
  )
}

export default OrderActions