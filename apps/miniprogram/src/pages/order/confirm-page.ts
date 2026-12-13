/**
 * P-12 下单确认页状态机与幂等提交(任务 3.2;R8:逻辑在本文件,`.vue` 只装配)。
 *
 * ## 幂等键怎么来、怎么复用
 *
 * 复用 `@minsheng/api-client` 的既有幂等能力(`packages/api-client/src/idempotency.ts`):
 * - 生成:`createIntentKeyState('trade.order', fingerprint(body))` → 内部 `newIdempotencyKey`
 *   → `<场景 slug>:<uuid v4>`,场景 slug 与契约 `IDEMPOTENT_WRITES` 里的 `POST /trade/orders`
 *   一致(`trade.order`);
 * - 复用:`nextKeyState(prev, fingerprint(body))` 在**请求体指纹未变**时原样返回上一把键;
 * - 换键:成功建单后 `rotate(prev)` 生成新键,下一次「新的一笔」提交才用新键。
 *
 * 「同一笔」的判定依据 = `fingerprint`(api-client 的规范化请求体短哈希):本页请求体为
 * `itemId` + `qty` + 收货信息三项(契约必填;无 `skuId`),同一商品、同一数量、同一收货信息的
 * 失败重试指纹不变 → 复用同键;收货信息改动即视为「新的一笔」,由 `nextKeyState` 换新键。
 * 建单成功后轮换,所以即使用同一商品再下一单也会得到新键。
 *
 * ## 收货信息采集
 *
 * 收货人 / 联系电话 / 收货地址由 `ReceiverForm`(与 P-11 共用)采集,`validateReceiver` 逐项校验;
 * 任一项为空或电话格式不合法时 `submit()` 就地提示并直接返回,MUST NOT 发请求,
 * MUST NOT 以空值或臆造值提交。
 *
 * ## 为什么按钮一点就灰
 *
 * 校验通过后,`submit()` 在**任何 await 之前**同步把 `submitting` 置 true;UI 的 `disabled`
 * 绑定它,因此连点只会有第一次进入请求分支(其余在函数第一行直接 return)。
 */

import { computed, ref, shallowRef } from 'vue'
import type { ComputedRef } from 'vue'
import {
  ApiError,
  classifyOutcome,
  createIntentKeyState,
  fingerprint,
  nextKeyState,
  rotate,
} from '@minsheng/api-client'
import type { IntentKeyState, IntentKeyStateOptions, IntentOutcome } from '@minsheng/api-client'
import { describeRequestError } from '../../request'
import type { RequestErrorCopy } from '../../request'
import { PAGE_PATHS, reLaunchTo } from '../../router'
import type { RawQuery } from '../../router'
import {
  createOrder as createOrderRequest,
  fetchItemDetail,
  fetchItemSkus,
  fetchOrderDetail,
  payOrder as payOrderRequest,
} from './confirm-data'
import type {
  ItemDetailResult,
  OrderCreateBody,
  OrderDetail,
  OrderDetailResult,
  OrderSubmitResult,
  PayResult,
  SkuList,
  SkuView,
} from './confirm-data'
import {
  ORDER_QTY,
  SIMULATED_PAYMENT_LABEL,
  SIMULATED_PAYMENT_NOTE,
  selectConfirmSku,
  toOrderAmountView,
  toOrderItemView,
  toPayResultText,
} from './confirm-logic'
import type { OrderAmountView, OrderItemView } from './confirm-logic'
import { useReceiverForm } from './receiver'
import type { ReceiverFieldKey, ReceiverFormView } from './receiver'
import { parseOrderConfirmQuery } from './confirm-params'

/** 建单意图的场景 slug:与 `IDEMPOTENT_WRITES` 的 `POST /trade/orders` 表项一致 */
export const ORDER_SUBMIT_INTENT = 'trade.order'

/** 页面主状态:与四态容器 `DataState` 同名;缺参不走 empty,由 `.vue` 的专用面板渲染 */
export type ConfirmPageState = 'loading' | 'ready' | 'empty' | 'error'

/** 错误态两档文案(与 `DataState` 的 `errorKind` 同口径) */
export type ConfirmErrorKind = 'network' | 'service'

/** 取数/提交依赖:单测注入替身,不注入时走真实端点 */
export interface OrderConfirmDeps {
  readonly fetchItem?: (itemId: string) => Promise<ItemDetailResult>
  readonly fetchSkus?: (itemId: string) => Promise<SkuList>
  readonly createOrder?: (body: OrderCreateBody, idempotencyKey: string) => Promise<OrderSubmitResult>
  readonly fetchOrder?: (orderId: string) => Promise<OrderDetailResult>
  readonly payOrder?: (orderId: string) => Promise<PayResult>
  /** 幂等键生成器(测试注入确定性序列;缺省走 api-client 的 `newIdempotencyKey`) */
  readonly generateKey?: (intent: string) => string
  readonly goHome?: () => void
}

/** 页面可用的状态与动作(模板只从这里取值) */
export interface OrderConfirmModel {
  readonly state: ConfirmPageState
  readonly errorKind: ConfirmErrorKind
  readonly errorMessage: string | null
  readonly missingParam: boolean
  readonly item: OrderItemView | null
  readonly priceNote: string | null
  /** 来路 query `source`(只展示,不是契约字段,不进入请求体) */
  readonly sourceText: string | null
  readonly receiver: ReceiverFormView
  readonly amount: OrderAmountView
  readonly orderId: string | null
  readonly escrowStatus: string | null
  readonly submitting: boolean
  readonly submittingLabel: string
  readonly canSubmit: boolean
  readonly submitErrorText: string | null
  readonly submitHintText: string | null
  readonly canRetryOrder: boolean
  readonly simulatedPaymentLabel: string
  readonly simulatedPaymentNote: string
  readonly paying: boolean
  readonly canPay: boolean
  readonly payLabel: string
  readonly payResultText: string | null
  readonly payErrorText: string | null
}

/** 页面控制器 */
export interface OrderConfirmPage {
  readonly model: ComputedRef<OrderConfirmModel>
  readonly load: (query?: RawQuery) => Promise<void>
  readonly reload: () => Promise<void>
  readonly submit: () => Promise<void>
  readonly retryOrder: () => Promise<void>
  readonly pay: () => Promise<void>
  readonly goHome: () => void
  /** 写单个收货字段(录入组件把 input 事件解成 field + value 后调用);同时回写本地留存 */
  readonly setReceiver: (field: ReceiverFieldKey, value: string) => void
}

/** 错误 → 四态容器的两档文案:只有网络 / 超时算网络错误 */
const toConfirmErrorKind = (copy: RequestErrorCopy | null): ConfirmErrorKind =>
  copy?.kind === 'network' || copy?.kind === 'timeout' ? 'network' : 'service'

/** 错误 → 幂等结果三分类(unknown 提示「重试复用同键」,failed 可直接重试) */
const toIntentOutcome = (error: unknown): IntentOutcome => {
  if (error instanceof ApiError) {
    return classifyOutcome({
      status: error.status ?? null,
      code: error.code ?? null,
      kind: error.kind,
    })
  }
  return classifyOutcome({ kind: 'unknown' })
}

/** 缺省跳转:本页是页面栈页,失败时回首页 */
const goHomeDefault = (): void => reLaunchTo(PAGE_PATHS.home)

/**
 * 建一个下单确认页控制器。
 *
 * `load` 只应由 `onLoad` 调一次;页内重载走 `reload`,复用同一份 query。
 * 建单成功后 `submit()` 不再被 UI 触发(按钮置灰),但控制器允许连续调用以表达
 * 「新的一笔」——成功后键已轮换,第二笔天然使用新键。
 */
export const useOrderConfirm = (deps: OrderConfirmDeps = {}): OrderConfirmPage => {
  const fetchItem = deps.fetchItem ?? fetchItemDetail
  const fetchSkus = deps.fetchSkus ?? fetchItemSkus
  const createOrder = deps.createOrder ?? createOrderRequest
  const fetchOrder = deps.fetchOrder ?? fetchOrderDetail
  const payOrder = deps.payOrder ?? payOrderRequest
  const goHome = deps.goHome ?? goHomeDefault
  const keyOptions: IntentKeyStateOptions =
    deps.generateKey === undefined ? {} : { generateKey: deps.generateKey }

  const state = ref<ConfirmPageState>('loading')
  const loadError = shallowRef<unknown>(null)
  const missingParam = ref(false)
  const itemId = ref<string | null>(null)
  const source = ref<string | null>(null)
  const rawItem = shallowRef<ItemDetailResult['item'] | null>(null)
  const rawSkus = shallowRef<readonly SkuView[]>([])
  const selectedSku = shallowRef<SkuView | null>(null)
  const skuError = shallowRef<unknown>(null)

  const orderId = ref<string | null>(null)
  const escrowStatus = ref<string | null>(null)
  const orderDetail = shallowRef<OrderDetail | null>(null)
  const detailError = ref<string | null>(null)

  const submitting = ref(false)
  const submitError = ref<string | null>(null)
  const outcome = shallowRef<IntentOutcome | null>(null)
  const intent = shallowRef<IntentKeyState | null>(null)

  const paying = ref(false)
  const payResult = shallowRef<PayResult | null>(null)
  const payError = ref<string | null>(null)

  /** 本页采集的收货信息(契约 `OrderCreateRequest` 三个必填字段;录入/校验/留存见 `receiver.ts`) */
  const receiver = useReceiverForm()

  let lastQuery: RawQuery = {}
  let loadSeq = 0

  const itemView = computed<OrderItemView | null>(() =>
    toOrderItemView(rawItem.value, selectedSku.value),
  )

  const priceNote = computed<string | null>(() =>
    skuError.value === null ? null : '规格信息读取失败，按商品起售价展示',
  )

  const amountView = computed<OrderAmountView>(() =>
    toOrderAmountView(
      orderDetail.value,
      itemView.value?.priceText ?? '—',
      ORDER_QTY,
      orderId.value === null ? undefined : '订单金额读取失败，请重新读取',
    ),
  )

  const errorCopy = computed<RequestErrorCopy | null>(() =>
    loadError.value === null ? null : describeRequestError(loadError.value),
  )

  const submitHintText = computed<string | null>(() => {
    if (submitError.value === null) return null
    // 用户词汇,不用「幂等键」等实现术语(spec「不向用户展示开发术语」/ BUG-013)
    if (outcome.value === 'unknown') {
      return '结果未知：重试不会重复下单，请稍后在订单页查看结果'
    }
    return '重试不会重复下单，请放心再次提交'
  })

  const payResultText = computed<string | null>(() =>
    payResult.value === null ? null : toPayResultText(payResult.value),
  )

  const submitLabel = computed<string>(() => {
    if (submitting.value) return '提交中…'
    if (orderId.value !== null) return '订单已创建'
    if (submitError.value !== null) return '重新提交'
    return '提交订单'
  })

  const canSubmit = computed<boolean>(
    () =>
      state.value === 'ready' &&
      itemView.value !== null &&
      !submitting.value &&
      orderId.value === null,
  )

  const canPay = computed<boolean>(
    () => orderId.value !== null && !paying.value && payResult.value === null,
  )

  const payLabel = computed<string>(() => {
    if (paying.value) return '支付中…'
    if (payResult.value !== null) return '已模拟支付'
    return SIMULATED_PAYMENT_LABEL
  })

  /** 清掉上一笔提交留下的结果(不动幂等键:键的轮换由成功 / 失败分支决定) */
  const clearOrderResult = (): void => {
    orderId.value = null
    escrowStatus.value = null
    orderDetail.value = null
    detailError.value = null
    submitting.value = false
    submitError.value = null
    outcome.value = null
    paying.value = false
    payResult.value = null
    payError.value = null
  }

  const load = async (query: RawQuery = {}): Promise<void> => {
    lastQuery = query
    const seq = ++loadSeq
    clearOrderResult()
    intent.value = null
    itemId.value = null
    source.value = null
    rawItem.value = null
    rawSkus.value = []
    selectedSku.value = null
    skuError.value = null
    loadError.value = null
    // 每次进入页面重新采集收货信息:预填最近一次本地留存,取不到则空表单
    receiver.reload()

    const parsed = parseOrderConfirmQuery(query)
    if (parsed === null) {
      missingParam.value = true
      state.value = 'empty'
      return
    }

    missingParam.value = false
    itemId.value = parsed.itemId
    source.value = parsed.source
    state.value = 'loading'

    try {
      const itemResult = await fetchItem(parsed.itemId)
      if (seq !== loadSeq) return
      rawItem.value = itemResult.item ?? null
      if (toOrderItemView(rawItem.value, null) === null) {
        state.value = 'empty'
        return
      }

      // 规格读取失败不拖垮整页:回落到商品起售价展示(字符串小数,原样渲染)
      try {
        const skuResult = await fetchSkus(parsed.itemId)
        if (seq !== loadSeq) return
        rawSkus.value = skuResult.skus ?? []
        selectedSku.value = selectConfirmSku(rawSkus.value, parsed.skuId)
      } catch (skuFailure) {
        if (seq !== loadSeq) return
        rawSkus.value = []
        selectedSku.value = null
        skuError.value = skuFailure
      }

      state.value = 'ready'
    } catch (error) {
      if (seq !== loadSeq) return
      loadError.value = error
      state.value = 'error'
    }
  }

  const reload = async (): Promise<void> => {
    await load(lastQuery)
  }

  /** 读服务端订单详情:金额、买方/卖方名称都只从这里取;失败不清空已建订单 */
  const refreshOrderDetail = async (): Promise<void> => {
    const currentOrderId = orderId.value
    if (currentOrderId === null) return
    detailError.value = null
    try {
      const result = await fetchOrder(currentOrderId)
      if (orderId.value !== currentOrderId) return
      orderDetail.value = result.order ?? null
      if (orderDetail.value === null) detailError.value = '订单详情未返回订单信息'
    } catch (error) {
      if (orderId.value !== currentOrderId) return
      orderDetail.value = null
      detailError.value = describeRequestError(error).message
    }
  }

  const submit = async (): Promise<void> => {
    // 同步守卫:连点时只有第一次进入请求分支,后续在第一个 await 之前就返回
    if (submitting.value || state.value !== 'ready' || itemId.value === null) return
    if (itemView.value === null) return

    // 收货信息必填:校验不过就地逐项提示并拦下,MUST NOT 发请求、MUST NOT 以空值提交
    receiver.showErrors()
    const validation = receiver.validation.value
    if (!validation.valid) return

    submitting.value = true
    submitError.value = null
    outcome.value = null

    try {
      const body: OrderCreateBody = {
        itemId: itemId.value,
        qty: ORDER_QTY,
        receiverName: validation.value.receiverName,
        receiverPhone: validation.value.receiverPhone,
        receiverAddress: validation.value.receiverAddress,
      }
      const bodyFingerprint = fingerprint(body)

      // 同一笔(指纹不变)复用上一把键;新的一笔(指纹变化)由 nextKeyState 换新键
      const nextIntent =
        intent.value === null
          ? createIntentKeyState(ORDER_SUBMIT_INTENT, bodyFingerprint, keyOptions)
          : nextKeyState(intent.value, bodyFingerprint, keyOptions)
      intent.value = nextIntent

      // 上一笔已成功、用户又发起「新的一笔」:清掉上一笔展示,键已在成功时轮换
      if (orderId.value !== null) {
        orderId.value = null
        escrowStatus.value = null
        orderDetail.value = null
        detailError.value = null
        payResult.value = null
        payError.value = null
      }

      const created = await createOrder(body, nextIntent.key)
      orderId.value = created.orderId
      escrowStatus.value = created.escrowStatus
      // 成功后轮换:下一次新的一笔 MUST 换新键(失败重试不走这里)
      intent.value = rotate(nextIntent, keyOptions)
    } catch (error) {
      submitError.value = describeRequestError(error).message
      outcome.value = toIntentOutcome(error)
      return
    } finally {
      submitting.value = false
    }

    await refreshOrderDetail()
  }

  const retryOrder = async (): Promise<void> => {
    await refreshOrderDetail()
  }

  const pay = async (): Promise<void> => {
    if (paying.value || orderId.value === null || payResult.value !== null) return
    paying.value = true
    payError.value = null
    try {
      const result = await payOrder(orderId.value)
      payResult.value = result
    } catch (error) {
      payError.value = describeRequestError(error).message
    } finally {
      paying.value = false
    }
  }

  const model = computed<OrderConfirmModel>(() => ({
    state: state.value,
    errorKind: toConfirmErrorKind(errorCopy.value),
    errorMessage: errorCopy.value?.message ?? null,
    missingParam: missingParam.value,
    item: itemView.value,
    priceNote: priceNote.value,
    sourceText: source.value,
    receiver: receiver.model.value,
    amount: amountView.value,
    orderId: orderId.value,
    escrowStatus: escrowStatus.value,
    submitting: submitting.value,
    submittingLabel: submitLabel.value,
    canSubmit: canSubmit.value,
    submitErrorText: submitError.value,
    submitHintText: submitHintText.value,
    canRetryOrder: orderId.value !== null && detailError.value !== null,
    simulatedPaymentLabel: SIMULATED_PAYMENT_LABEL,
    simulatedPaymentNote: SIMULATED_PAYMENT_NOTE,
    paying: paying.value,
    canPay: canPay.value,
    payLabel: payLabel.value,
    payResultText: payResultText.value,
    payErrorText: payError.value,
  }))

  return {
    model,
    load,
    reload,
    submit,
    retryOrder,
    pay,
    goHome,
    setReceiver: receiver.setReceiver,
  }
}
