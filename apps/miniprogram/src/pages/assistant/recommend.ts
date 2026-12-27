/**
 * P-07 对话内推荐取数与状态（任务 3.2；design.md D6）。
 *
 * 主路径（契约 v1.3.0）：服务端 `ChatReply.recommendations` 直接下发对话内推荐的完整候选，
 * 页面直接渲染候选与理由，不再发 `POST /assist/recommend`；空数组表示推荐分支无候选。
 *
 * 兼容回退路径（仅当应答**未携带** `recommendations` 键时生效）：以下两条同时成立才请求 AS-4：
 * 1. 应答动作帧 `type === 'RECOMMEND'`；
 * 2. 该帧带**可执行的推荐上下文**（`params`：契约 `RecommendRequest` 的 `category` / `keyword` /
 *    `budgetMin` / `budgetMax` / `trustedOnly`；`ChatAction.params` 已由契约声明）。
 *
 * 缺上下文时不额外请求，也不拿用户这句话去猜品类；应答带 `recommendations`（含空数组）时
 * 一定不发 AS-4。
 *
 * 渲染口径：
 * - 理由透明：`candidates[].reasons` 原样上屏，端侧不生成、不改写理由；
 * - 非竞价：候选顺序就是服务端「信用 40% + 溯源 30% + 价格 20% + 好评 10%」的规则排序结果，
 *   端侧 MUST NOT 重排（例如按价格或自造权重二次排序），也 MUST NOT 截断条数；
 * - 候选不足：`insufficient` 为真时优先展示契约给的 `notice`；契约未给文案时用
 *   `RECOMMEND_INSUFFICIENT_TEXT`（该文案契约未定义，已回报父 agent）。
 */

import { ref } from 'vue'
import type { Ref } from 'vue'
import type { ApiErrorKind, assist } from '@minsheng/api-client'
import { describeRequestError, request } from '../../request'
import type { AssistantMessage } from './assistant-chat'
import type { ChatActionFrame } from './action-frame'

/** 契约 `POST /assist/recommend` 的成功数据（`RecommendResult`） */
export type RecommendResult = Awaited<ReturnType<typeof assist.recommend>>

/** 契约 `Candidate`：一条推荐卡（名称 / 价格 / 信用分 / 溯源 / 透明理由） */
export type RecommendCandidate = RecommendResult['candidates'][number]

/** 契约 `RecommendRequest`：AS-4 的请求体（`trustedOnly` 在生成物里带契约默认值 false） */
export type RecommendRequestBody = Parameters<typeof assist.recommend>[0]

/** 推荐上下文：只带实际可用的契约字段，缺省字段一律不出现（不补造默认值） */
export type RecommendContext = Partial<RecommendRequestBody>

/** 推荐接口路径（`services/assist/docs/openapi.yaml`） */
export const RECOMMEND_PATH = '/assist/recommend'

/** 推荐区加载态文案（契约未定义，页面级提示语；已回报父 agent） */
export const RECOMMEND_LOADING_TEXT = '正在加载推荐'

/** 候选不足且契约未给 `notice` 时的如实提示（契约未定义文案，已回报父 agent） */
export const RECOMMEND_INSUFFICIENT_TEXT = '当前没有符合条件的推荐'

/** 一次 `POST /assist/recommend`：请求体就是动作帧带的推荐上下文 */
export const requestRecommend = (body: RecommendContext): Promise<RecommendResult> =>
  request<RecommendResult>(RECOMMEND_PATH, { method: 'POST', body })

/** 本区两档错误分类，与 `DataState.errorKind` 同集 */
export type RecommendErrorKind = 'network' | 'service'

/** 一条应答的推荐区状态 */
export type RecommendRegionState = 'loading' | 'ready' | 'error'

/** 一条应答的推荐区：结果、错误分类与文案都由本模块持有，对话状态不受影响 */
export interface RecommendRegion {
  readonly state: RecommendRegionState
  readonly result: RecommendResult | null
  readonly errorKind: RecommendErrorKind | null
  readonly errorMessage: string | null
}

/** 推荐区控制器：页面按消息 id 取区状态，`load` 在收到应答时调一次 */
export interface AssistantRecommend {
  /** 键是页面侧消息 id（同一条应答只持有一份推荐区） */
  readonly regions: Ref<Record<string, RecommendRegion>>
  readonly load: (message: AssistantMessage) => Promise<void>
}

const toErrorKind = (kind: ApiErrorKind): RecommendErrorKind =>
  kind === 'network' || kind === 'timeout' ? 'network' : 'service'

/** 非空字符串判定：空白不当作可执行上下文 */
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== ''

/** 有限数字判定：`NaN` / `Infinity` 不当作可执行上下文 */
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

/**
 * 从一个动作帧读推荐上下文。
 *
 * 只认契约 `RecommendRequest` 声明的五个字段；一个可用字段都没有时返回 `null`
 * （即「不带上下文」），调用方据此不发请求。非 `RECOMMEND` 帧一律返回 `null`。
 */
export const readRecommendContext = (frame: ChatActionFrame): RecommendContext | null => {
  if (frame.type !== 'RECOMMEND') return null
  const params = frame.params
  if (params === null || typeof params !== 'object') return null

  const context: RecommendContext = {}
  const { category, keyword, budgetMin, budgetMax, trustedOnly } = params
  if (isNonEmptyString(category)) context.category = category
  if (isNonEmptyString(keyword)) context.keyword = keyword
  if (isFiniteNumber(budgetMin)) context.budgetMin = budgetMin
  if (isFiniteNumber(budgetMax)) context.budgetMax = budgetMax
  if (typeof trustedOnly === 'boolean') context.trustedOnly = trustedOnly

  return Object.keys(context).length === 0 ? null : context
}

/** 取应答里的第一个「带上下文的 RECOMMEND 帧」；没有则返回 `null`（不发请求） */
export const firstRecommendContext = (
  actions: readonly ChatActionFrame[],
): RecommendContext | null => {
  for (const action of actions) {
    const context = readRecommendContext(action)
    if (context !== null) return context
  }
  return null
}

/**
 * 构造对话内推荐的状态机；`fetchRecommend` 缺省走统一请求出口，单测注入替身即可不起网络。
 *
 * 失败只写本消息的推荐区（`error`），不冒泡到对话层：`load` 从不 reject，
 * 因此 `POST /assist/chat` 的成功应答不会被推荐失败改写。
 */
export const useAssistantRecommend = (
  fetchRecommend: (body: RecommendContext) => Promise<RecommendResult> = requestRecommend,
): AssistantRecommend => {
  const regions = ref<Record<string, RecommendRegion>>({})

  const write = (messageId: string, region: RecommendRegion): void => {
    regions.value = { ...regions.value, [messageId]: region }
  }

  const load = async (message: AssistantMessage): Promise<void> => {
    // 应答已携带服务端推荐候选(含空数组):由页面直接渲染,不再发 AS-4
    if (message.recommendations !== undefined) return
    const context = firstRecommendContext(message.actions)
    // 不带上下文：不额外请求，也不留一个空推荐区
    if (context === null) return
    // 同一条应答的请求在途时不重复发
    if (regions.value[message.id]?.state === 'loading') return

    write(message.id, { state: 'loading', result: null, errorKind: null, errorMessage: null })
    try {
      const result = await fetchRecommend(context)
      write(message.id, { state: 'ready', result, errorKind: null, errorMessage: null })
    } catch (cause) {
      const copy = describeRequestError(cause)
      write(message.id, {
        state: 'error',
        result: null,
        errorKind: toErrorKind(copy.kind),
        errorMessage: copy.message,
      })
    }
  }

  return { regions, load }
}
