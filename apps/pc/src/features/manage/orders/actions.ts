/**
 * 订单动作可用性模型(openspec 变更 add-manage-backoffice-pages · 任务 5.2;
 * spec Scenario「状态决定动作」、design.md D1 / D6 / D8)。
 *
 * 父 agent 裁决(2026-11-23,本组不得再自拟):
 * - `PENDING_PAYMENT` 只有「取消」可用,发货与验收 MUST 禁用并说明原因;
 * - `PAID` 只有「发货」可用;`PENDING_ACCEPTANCE` 只有「验收」可用;其余状态没有可执行动作;
 * - 不允许的动作在行内一律以**禁用态 + 原因**呈现(不隐藏),因此本模型对每个状态都返回
 *   三项动作的完整可用性,页面据 `enabled` 渲染禁用按钮与原因文案。
 *
 * 状态判断只认契约 `OrderStatus` 九值,不猜测「已发货是否可再验收」之类的中间态:
 * 除上述三个状态外,`SHIPPED` / `COMPLETED` / `REFUNDING` / `REFUNDED` / `DISPUTING` /
 * `CLOSED` 三项动作全部禁用,原因写明当前状态。
 *
 * 本文件是纯函数(不依赖 React / 端点),页面与用例共用同一份判定,不出现第二套动作矩阵。
 */
import type { OrderStatus } from './data'
import { orderStatusLabel } from './display'

/** 订单动作键:与契约三个写端点一一对应(取消 / 发货 / 验收) */
export type OrderActionKey = 'cancel' | 'ship' | 'accept'

/** 一个动作的可用性:启用时 `reason` 为 null,禁用时必须给出用户可据以行动的原因 */
export interface OrderActionAvailability {
  readonly key: OrderActionKey
  readonly label: string
  readonly enabled: boolean
  readonly reason: string | null
}

/**
 * 服务端「订单状态冲突」业务码(非待付款取消 / 非已付款发货 / 非待验收验收 / 重复提交)。
 * 见 `packages/api-client/src/endpoints/trade/index.ts:97-112` 的取消注释与各写端点说明:
 * 冲突一律 3007,页面据此走「订单状态已变更，已刷新列表」，不当成功也不当普通失败。
 */
export const ORDER_STATE_CONFLICT_CODE = 3007

/** 动作按钮文案:动作词与契约端点语义一致,不使用「撤销」「确认」等泛化词 */
export const ORDER_ACTION_LABEL: Readonly<Record<OrderActionKey, string>> = {
  cancel: '取消',
  ship: '发货',
  accept: '验收',
}

/** 可用性判定的中间结果(不含动作名,便于三项动作复用) */
interface RuleResult {
  readonly enabled: boolean
  readonly reason: string | null
}

const enabled = (): RuleResult => ({ enabled: true, reason: null })

const disabled = (reason: string): RuleResult => ({ enabled: false, reason })

/**
 * 取消:契约 `POST /trade/orders/{orderId}/cancel` 仅 `PENDING_PAYMENT` 可取消
 * (`packages/api-client/src/endpoints/trade/index.ts:97-112`)。
 */
const cancelRule = (status: OrderStatus): RuleResult =>
  status === 'PENDING_PAYMENT'
    ? enabled()
    : disabled(`仅待付款订单可取消（当前：${orderStatusLabel(status)}）`)

/**
 * 发货:契约 `POST /trade/orders/{orderId}/ship`(已付款 → 已发货),非已付款由服务端以
 * 3007 拒绝;页面按状态先行禁用,避免把必然失败的请求发出去。
 */
const shipRule = (status: OrderStatus): RuleResult => {
  if (status === 'PAID') return enabled()
  if (status === 'PENDING_PAYMENT') return disabled('待付款订单不能发货，请先完成付款或取消')
  if (status === 'SHIPPED') return disabled('订单已发货，不能重复发货')
  if (status === 'PENDING_ACCEPTANCE') return disabled('订单已发货，等待买家验收')
  return disabled(`当前状态不可发货（当前：${orderStatusLabel(status)}）`)
}

/**
 * 验收:契约 `POST /trade/orders/{orderId}/accept`(48h 内可验收),仅待验收状态可用;
 * 未付款 / 未发货的订单不呈现可点的验收,避免误放款。
 */
const acceptRule = (status: OrderStatus): RuleResult => {
  if (status === 'PENDING_ACCEPTANCE') return enabled()
  if (status === 'PENDING_PAYMENT') return disabled('待付款订单不能验收')
  if (status === 'PAID') return disabled('卖家尚未发货，不能验收')
  if (status === 'SHIPPED') return disabled('买家尚未确认到货，暂不能验收')
  return disabled(`当前状态不可验收（当前：${orderStatusLabel(status)}）`)
}

/**
 * 解析某状态下三个动作的可用性。顺序固定为「取消、发货、验收」:
 * 页面按此顺序渲染,断言与读屏顺序也一致;不允许的动作返回 `enabled: false` + `reason`,
 * **不从列表里删掉**——否则「未渲染」与「禁用」在界面上不可辨(父 agent 裁决)。
 */
export function resolveOrderActions(status: OrderStatus): readonly OrderActionAvailability[] {
  const rules: readonly { key: OrderActionKey; rule: RuleResult }[] = [
    { key: 'cancel', rule: cancelRule(status) },
    { key: 'ship', rule: shipRule(status) },
    { key: 'accept', rule: acceptRule(status) },
  ]
  return rules.map(({ key, rule }) => ({
    key,
    label: ORDER_ACTION_LABEL[key],
    enabled: rule.enabled,
    reason: rule.reason,
  }))
}

/**
 * 一次写操作的结果分类(页面据此决定提示文案与是否刷新列表):
 * - `success`:状态迁移完成,提示可核对的结果并刷新;
 * - `state-changed`:服务端以 3007 拒绝(订单已被别的动作推进),按「订单状态已变更，已刷新列表」
 *   处理,MUST NOT 再提示一次成功(D8);
 * - `failed`:明确失败,只报失败原因;
 * - `unknown`:结果未知(超时 / 5xx / 3008),刷新列表供核对,不当作成功。
 */
export type OrderActionOutcomeKind = 'success' | 'state-changed' | 'failed' | 'unknown'

/** 动作结果:页面只消费这一份结构,不再从异常里二次判码 */
export interface OrderActionOutcome {
  readonly action: OrderActionKey
  readonly orderId: string
  readonly kind: OrderActionOutcomeKind
  /** 可直接展示给用户的结果文案(含订单号,便于与列表核对) */
  readonly message: string
}