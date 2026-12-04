/**
 * 订单状态文案与筛选选项(openspec 变更 add-manage-backoffice-pages · 任务 5.2;
 * spec Requirement「订单处理」、design.md D1 / D8)。
 *
 * 文案逐条取契约 description(`packages/api-client/src/generated/trade.d.ts:1220-1228`
 * 的 `OrderStatus`):PENDING_PAYMENT 待付款、PAID 已付款(托管)、SHIPPED 已发货(在途)、
 * PENDING_ACCEPTANCE 待验收(48h)、COMPLETED 已完成、REFUNDED 已退款、DISPUTING 争议中、
 * CLOSED 已关闭;不翻译、不自造状态词。
 *
 * **唯一的例外:`REFUNDING`**(openspec 变更 complete-trade-service · 任务 8.2,
 * design.md Risks「裁剪口径下 `REFUNDING` 仍是终态」):契约 description 写的是「退款中」,
 * 但裁剪版没有退款执行方,该状态**不会自动走完**,继续写「退款中」会让用户等一个不会到来的
 * 退款。故文案按 design 裁决改为「售后处理中（裁剪版无自动退款）」——这是唯一一处
 * 有意偏离契约 description 的状态词,且偏离方向是「不承诺做不到的事」。
 *
 * 为什么在本地映射而不是 `packages/shared` 的状态字典:该字典只登记 ticket / delivery /
 * settle / prod / cred / acc 等既有域,没有 trade 域(见 `packages/shared/src/status.ts`
 * 的 `STATUS_DICTIONARY`);本组写域不含 `packages/**`,按 D8「秒杀状态词暂在本地映射、
 * 待 shared 登记后收归」的同一口径先落在本文件,登记后再收归。
 *
 * 筛选项含一个空值选项(全部状态):空值即不发 `status` 查询参数,与 `listOrders` 的
 * 契约入参(可缺省)一致。
 */
import type { FilterOption } from '@minsheng/ui'
import type { OrderStatus } from './data'

/**
 * 契约 `OrderStatus` 的九个枚举值(顺序与生成物 enum 一致)。
 * 用途:地址栏 `status` 参数的合法性校验与筛选项生成,避免把契约外取值发给端点。
 */
export const ORDER_STATUS_VALUES = [
  'PENDING_PAYMENT',
  'PAID',
  'SHIPPED',
  'PENDING_ACCEPTANCE',
  'COMPLETED',
  'REFUNDING',
  'REFUNDED',
  'DISPUTING',
  'CLOSED',
] as const satisfies readonly OrderStatus[]

/**
 * 状态 → 中文文案:字符串逐条照抄契约 description,不做同义改写;
 * 仅 `REFUNDING` 按 design.md Risks 改为「售后处理中（裁剪版无自动退款）」(理由见文件头)。
 */
const ORDER_STATUS_LABEL: Readonly<Record<OrderStatus, string>> = {
  PENDING_PAYMENT: '待付款',
  PAID: '已付款',
  SHIPPED: '已发货',
  PENDING_ACCEPTANCE: '待验收',
  COMPLETED: '已完成',
  REFUNDING: '售后处理中（裁剪版无自动退款）',
  REFUNDED: '已退款',
  DISPUTING: '争议中',
  CLOSED: '已关闭',
}

/** 地址栏 / 端点的状态值是否合法:契约外取值按「未筛选」处理,不发给端点 */
export function isOrderStatus(value: string | null | undefined): value is OrderStatus {
  return (
    typeof value === 'string' && (ORDER_STATUS_VALUES as readonly string[]).includes(value)
  )
}

/** 状态文案;调用方保证入参是契约枚举(列表与写结果都来自生成类型) */
export const orderStatusLabel = (status: OrderStatus): string => ORDER_STATUS_LABEL[status]

/** 「全部状态」筛选值:空串即不带 `status` 查询参数 */
export const ORDER_STATUS_ALL = ''

/**
 * 筛选条的状态选项(全部状态 + 九个契约枚举):
 * 文案与值都来自上面同一份映射,页面不再自己拼第二份选项。
 */
export const ORDER_STATUS_FILTER_OPTIONS: readonly FilterOption[] = [
  { value: ORDER_STATUS_ALL, label: '全部状态' },
  ...ORDER_STATUS_VALUES.map((status) => ({
    value: status,
    label: ORDER_STATUS_LABEL[status],
  })),
]