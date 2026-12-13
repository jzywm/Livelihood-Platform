/**
 * P-14 评价页的状态机(任务 3.4;R8:逻辑在本文件,`.vue` 只装配)。
 *
 * 进入即校验(P-14 验收「仅已收货可进入」):
 * 1. 解析 `orderId` —— 缺参直接拒绝,不发请求;
 * 2. `GET /trade/orders/{orderId}` 读订单状态 —— **非 `COMPLETED`(已收货/已完成)直接拒绝**,
 *    渲染拒绝态且**不渲染提交表单**(不是渲染后点击才报错);
 * 3. 只有 `COMPLETED` 才进入就绪态,渲染订单摘要 + 评价表单。
 *
 * 提交(P-14 验收「提交走交易侧」+ R14 幂等):
 * - 只调 `POST /trade/orders/{orderId}/review`(TRADE),MUST NOT 调 PROD;
 * - 幂等键**已由契约声明**(任务 1.4:`services/trade/docs/openapi.yaml` 的
 *   `POST /trade/orders/{orderId}/review` 补可选 `Idempotency-Key`,描述写明「同键重放返回首次结果」;
 *   缺键时按 `orderId` + 状态机天然幂等返回既有结果)。端侧不再只是「透传」一个可选头:
 *   键经 `@minsheng/api-client` 的既有能力生成(`newIdempotencyKey` 形态 `<slug>:<uuid v4>`),
 *   并用 `fingerprint` + `createIntentKeyState` / `nextKeyState` 做「同一意图复用同一键」,
 *   由统一请求层写成 `Idempotency-Key` 请求头下发:
 *   重试(内容未变)复用同一个键,内容改了才换键(**重试 MUST NOT 换新键**,否则服务端视为另一次提交);
 * - 提交中按钮即时置灰(`canSubmit=false`),重复点击在 `submitting` 阶段直接返回,只发一次请求;
 * - 成功后只提示成功 + 展示契约返回的 `reviewId`,不臆造本地回显(回显属商品详情 P-10);
 * - 提交返回 `405` 或服务端 5xx 时给「评价通道暂不可用」这一可理解文案(spec「通道未就绪有可理解文案」),
 *   其余 4xx(参数错误、无权限等)仍用 `describeRequestError` 的原口径,不误映射成通道不可用。
 *
 * 演示标注(P-14 已转真接口):只有本页确有 operation 走演示通道时才置 `isDemo`,
 * 全局开关打开但 P-14 的演示路由已移除 → 标注不渲染(避免「标了演示、喝的却是真数据」)。
 *
 * 四态交给 `DataState.vue`:拒绝态映射为 `forbidden`(带原因、可返回),装载错误文案一律来自
 * `describeRequestError`;提交错误只在此之上加「405 / 5xx → 通道未就绪」一条分流,不另造错误码表。
 */

import { reactive } from 'vue'
import {
  ApiError,
  createIntentKeyState,
  fingerprint,
  newIdempotencyKey,
  nextKeyState,
} from '@minsheng/api-client'
import type { IntentKeyState } from '@minsheng/api-client'
import { request } from '../../request'
import type { RequestOptions } from '../../request'
import { describeRequestError } from '../../request'
import { readDataChannelStatus } from '../../demo'
import type { DemoBlockId } from '../../demo'
import type { RawQuery } from '../../router'
import { parseReviewQuery } from './params'
import {
  COMMENT_MAX_LENGTH,
  DEFAULT_RATING,
  RATING_MAX,
  RATING_MIN,
  REVIEW_INTENT,
  buildOrderDetailPath,
  buildReviewSubmitPath,
  describeOrderStatus,
  isReviewableStatus,
  ratingOptions,
  toReviewOrderView,
  toReviewRequestBody,
  validateReviewDraft,
} from './data'
import type {
  OrderDetailResult,
  RatingOption,
  ReviewOrderView,
  ReviewRequestBody,
  ReviewResult,
} from './data'

/** 请求注入点:生产用统一请求层,单测注入假函数并记录 path / 幂等键 */
export type ReviewRequest = <T>(path: string, options?: RequestOptions) => Promise<T>

/** 页面装载阶段:拒绝态不是错误态,单独一档(渲染「不可评价」原因,可返回) */
export type ReviewPhase = 'loading' | 'ready' | 'rejected' | 'error'

/** 错误两档文案(与 `DataState.vue` 的 `errorKind` 同口径) */
export type ReviewErrorKind = 'network' | 'service'

/** 提交阶段:成功后不再允许重复提交 */
export type ReviewSubmitPhase = 'idle' | 'submitting' | 'success' | 'failed'

/** 拒绝原因分类(单测与文案都从这里分派) */
export type ReviewRejectCode = 'MISSING_ORDER_ID' | 'NOT_RECEIVED' | 'ORDER_FORBIDDEN'

/** 交给 `DataState.vue` 的四态取值(拒绝态映射为 `forbidden`,带原因且不渲染表单) */
export type ReviewDataState = 'loading' | 'ready' | 'error' | 'forbidden'

/** 提交区状态 */
export interface ReviewSubmitState {
  phase: ReviewSubmitPhase
  errorMessage: string
  /** 契约 `TradeReviewResult.reviewId`;未成功时为 null */
  reviewId: string | null
}

/** 页面可用的状态与动作(模板只从这里取值,不直接发请求) */
export interface ReviewController {
  readonly orderId: string | null
  readonly phase: ReviewPhase
  readonly rejectCode: ReviewRejectCode | null
  readonly rejectReason: string
  readonly errorKind: ReviewErrorKind
  readonly errorMessage: string
  /** 演示标注判据:只有本页确有 operation 走演示通道时才为 true(P-14 已转真接口 → 恒 false) */
  readonly isDemo: boolean
  readonly order: ReviewOrderView | null
  readonly rating: number
  readonly comment: string
  readonly commentMaxLength: number
  readonly ratingOptions: readonly RatingOption[]
  readonly draftError: string
  readonly submit: ReviewSubmitState
  /** `DataState.vue` 的状态取值(拒绝态 → `forbidden`) */
  readonly dataState: ReviewDataState
  /** 提交按钮可点性(提交中 / 已成功 / 未就绪一律 false → 按钮即时置灰) */
  readonly canSubmit: boolean
  /** 是否渲染提交表单(拒绝态、错误态、加载中、已成功都不渲染) */
  readonly showForm: boolean
  load: (raw?: RawQuery) => Promise<void>
  retry: () => Promise<void>
  selectRating: (rating: number) => void
  updateComment: (comment: string) => void
  submitReview: () => Promise<void>
}

/** 创建依赖:请求、演示判据、幂等键随机源均可注入(单测不起 H5、不连后端) */
export interface ReviewControllerOptions {
  readonly request?: ReviewRequest
  /** 演示通道判定;缺省按「本页 operation 是否仍走演示」判定,不读整端开关 */
  readonly isDemo?: () => boolean
  /** 幂等键的 uuid v4 随机源;缺省用 `@minsheng/api-client` 的默认实现 */
  readonly uuid?: () => string
}

/** 演示数据块编号(仅用于判断「本页是否还有 operation 走演示通道」) */
export const REVIEW_DEMO_BLOCK: DemoBlockId = 'P-14'

/**
 * 本页是否仍有 operation 走演示通道(P-14 已全部转真接口 → 恒 false)。
 *
 * 判据是「本页 operation 的后端状态」(design D2),不是整端开关:
 * 开关打开但本页已无演示路由时,页面读的仍是真接口,标注就必须不出现。
 */
const hasDemoOperations = (): boolean =>
  readDataChannelStatus().routes.some((route) => route.block === REVIEW_DEMO_BLOCK)

/** 拒绝态文案:缺参 */
const MISSING_ORDER_REASON = '缺少订单参数，无法评价'

/** 服务端返回空订单时按服务错误处理(拿不到状态就不能放行,失败关闭) */
const EMPTY_ORDER_MESSAGE = '订单详情为空，请稍后重试'

/** 提交通道未就绪(`405` / 服务端 5xx)时的可理解文案(spec「通道未就绪有可理解文案」) */
export const REVIEW_CHANNEL_UNAVAILABLE_MESSAGE = '评价通道暂不可用，请稍后再试'

/**
 * 提交失败是否属于「评价通道未就绪」:看 **HTTP 状态**而非业务码。
 *
 * 判据只有两条:`405`(路由/通道尚未开放)与服务端 `5xx`;
 * 其余 4xx(400 参数错误、403 无权限、422 状态不允许等)MUST NOT 被映射成通道不可用,
 * 仍按原口径提示(避免把「用户填错了」误导成「后端坏了」)。
 */
export const isReviewChannelUnavailable = (error: unknown): boolean => {
  if (!(error instanceof ApiError)) return false
  const status = error.status
  if (typeof status !== 'number') return false
  return status === 405 || (status >= 500 && status < 600)
}

/** 提交失败的页面文案:通道未就绪给专用文案,其余沿用统一错误描述 */
export const describeReviewSubmitError = (error: unknown): string =>
  isReviewChannelUnavailable(error)
    ? REVIEW_CHANNEL_UNAVAILABLE_MESSAGE
    : describeRequestError(error).message

/**
 * 建一个评价页控制器。
 *
 * `load` 只应由 `onLoad` 调一次;页内重试走 `retry`(复用同一 `orderId`,不重新解析 query)。
 */
export const createReviewController = (
  options: ReviewControllerOptions = {},
): ReviewController => {
  const resolveRequest: ReviewRequest = options.request ?? request
  const resolveIsDemo: () => boolean = options.isDemo ?? hasDemoOperations
  const generateKey = (intent: string): string =>
    options.uuid === undefined ? newIdempotencyKey(intent) : newIdempotencyKey(intent, options.uuid)

  /** 幂等键状态:同一意图(订单 + 评分 + 内容指纹)持同一把键 */
  let keyState: IntentKeyState | null = null

  const controller = reactive({
    orderId: null as string | null,
    phase: 'loading' as ReviewPhase,
    rejectCode: null as ReviewRejectCode | null,
    rejectReason: '',
    errorKind: 'service' as ReviewErrorKind,
    errorMessage: '',
    isDemo: resolveIsDemo(),
    order: null as ReviewOrderView | null,
    rating: DEFAULT_RATING,
    comment: '',
    commentMaxLength: COMMENT_MAX_LENGTH,
    ratingOptions: ratingOptions(DEFAULT_RATING),
    draftError: '',
    submit: {
      phase: 'idle' as ReviewSubmitPhase,
      errorMessage: '',
      reviewId: null as string | null,
    },
    canSubmit: false,
    showForm: false,
    dataState: 'loading' as ReviewDataState,

    load,
    retry,
    selectRating,
    updateComment,
    submitReview,
  })

  /** 派生字段统一在一处刷新,避免模板各自拼状态 */
  const syncDerived = (): void => {
    controller.canSubmit =
      controller.phase === 'ready' &&
      controller.submit.phase !== 'submitting' &&
      controller.submit.phase !== 'success'
    controller.showForm = controller.phase === 'ready' && controller.submit.phase !== 'success'
    controller.dataState = controller.phase === 'rejected' ? 'forbidden' : controller.phase
    controller.ratingOptions = ratingOptions(controller.rating)
  }

  /** 进入拒绝态:清掉订单摘要与表单相关状态,保证不渲染提交表单 */
  const reject = (code: ReviewRejectCode, reason: string): void => {
    controller.phase = 'rejected'
    controller.rejectCode = code
    controller.rejectReason = reason
    controller.order = null
    controller.draftError = ''
    syncDerived()
  }

  /** 错误态:文案一律来自 `describeRequestError`,`2002` 等无权限落拒绝态 */
  const fail = (error: unknown): void => {
    const copy = describeRequestError(error)
    controller.errorKind =
      copy.kind === 'network' || copy.kind === 'timeout' ? 'network' : 'service'
    controller.errorMessage = copy.message
    if (copy.kind === 'forbidden') {
      reject('ORDER_FORBIDDEN', copy.message)
      return
    }
    controller.phase = 'error'
    syncDerived()
  }

  /** 按 `orderId` 读订单详情并做「仅已收货可进入」判定 */
  const loadOrder = async (orderId: string): Promise<void> => {
    controller.orderId = orderId
    controller.phase = 'loading'
    controller.rejectCode = null
    controller.rejectReason = ''
    controller.errorMessage = ''
    controller.draftError = ''
    syncDerived()

    let result: OrderDetailResult
    try {
      result = await resolveRequest<OrderDetailResult>(buildOrderDetailPath(orderId), {
        method: 'GET',
      })
    } catch (error) {
      fail(error)
      return
    }

    const order = result?.order
    if (order === undefined || order === null) {
      controller.phase = 'error'
      controller.errorKind = 'service'
      controller.errorMessage = EMPTY_ORDER_MESSAGE
      syncDerived()
      return
    }

    controller.order = toReviewOrderView(order)
    if (!isReviewableStatus(order.status)) {
      reject(
        'NOT_RECEIVED',
        `订单当前状态为「${describeOrderStatus(order.status)}」，仅已收货订单可评价`,
      )
      return
    }

    controller.phase = 'ready'
    syncDerived()
  }

  /** 进入页:解析 query 后按订单状态放行或拒绝 */
  async function load(raw: RawQuery = {}): Promise<void> {
    const query = parseReviewQuery(raw)
    if (query === null) {
      controller.orderId = null
      reject('MISSING_ORDER_ID', MISSING_ORDER_REASON)
      return
    }
    await loadOrder(query.orderId)
  }

  /** 页内重试:复用同一个 `orderId`,不重新解析 query */
  async function retry(): Promise<void> {
    if (controller.orderId === null) {
      reject('MISSING_ORDER_ID', MISSING_ORDER_REASON)
      return
    }
    await loadOrder(controller.orderId)
  }

  function selectRating(rating: number): void {
    if (!Number.isInteger(rating) || rating < RATING_MIN || rating > RATING_MAX) return
    controller.rating = rating
    controller.draftError = ''
    syncDerived()
  }

  function updateComment(comment: string): void {
    controller.comment = comment
    controller.draftError = ''
  }

  /**
   * 取本次提交的幂等键:同一意图(订单 + 评分 + 内容)复用同一把键。
   * 内容变了视为新意图才换键(api-client `nextKeyState` 的既有语义)。
   */
  const resolveIdempotencyKey = (orderId: string, body: ReviewRequestBody): string => {
    const signature = fingerprint({
      orderId,
      rating: body.rating,
      comment: body.comment ?? '',
    })
    keyState =
      keyState === null
        ? createIntentKeyState(REVIEW_INTENT, signature, { generateKey })
        : nextKeyState(keyState, signature, { generateKey })
    return keyState.key
  }

  /** 提交评价:校验 → 置灰 → 一次 POST(带幂等键)→ 成功提示 */
  async function submitReview(): Promise<void> {
    if (controller.phase !== 'ready' || controller.orderId === null) return
    // 重复点击 / 成功后再点:直接返回,不再发请求(只发一次)
    if (controller.submit.phase === 'submitting' || controller.submit.phase === 'success') {
      return
    }

    const draftError = validateReviewDraft({
      rating: controller.rating,
      comment: controller.comment,
    })
    if (draftError !== null) {
      // 就地提示,不发请求
      controller.draftError = draftError
      return
    }

    const orderId = controller.orderId
    const body = toReviewRequestBody({ rating: controller.rating, comment: controller.comment })
    const idempotencyKey = resolveIdempotencyKey(orderId, body)

    controller.draftError = ''
    controller.submit.phase = 'submitting'
    controller.submit.errorMessage = ''
    syncDerived()

    let result: ReviewResult
    try {
      result = await resolveRequest<ReviewResult>(buildReviewSubmitPath(orderId), {
        method: 'POST',
        body,
        idempotencyKey,
      })
    } catch (error) {
      // 405 / 5xx → 通道未就绪专用文案;其余错误沿用 describeRequestError 的原口径
      controller.submit.errorMessage = describeReviewSubmitError(error)
      controller.submit.phase = 'failed'
      syncDerived()
      return
    }

    controller.submit.reviewId = typeof result?.reviewId === 'string' ? result.reviewId : null
    controller.submit.phase = 'success'
    syncDerived()
  }

  return controller
}
