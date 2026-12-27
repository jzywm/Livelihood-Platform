<template>
  <view class="assistant">
    <view class="assistant__intro">
      <text class="assistant__title">助手</text>
      <text class="assistant__hint">只帮你找页面、给推荐；去不去、信不信由你决定。</text>
    </view>

    <!--
      快捷操作卡（任务 3.1；design.md D6）：进入页面拉一次 `GET /assist/quick-actions`，
      卡片由服务端按登录角色下发；失败只降级本区，对话区不受影响。
    -->
    <view class="assistant__quick" :data-state="quickState">
      <view v-if="quickState === 'error'" class="assistant__quick-error">
        <text class="assistant__region-error-text">{{ quickErrorMessage }}</text>
        <button class="assistant__quick-retry" @click="loadQuickActions">
          {{ REGION_RETRY_TEXT }}
        </button>
      </view>
      <view v-else-if="quickActions.length > 0" class="assistant__quick-list">
        <button
          v-for="action in quickActions"
          :key="action.key"
          class="assistant__quick-action"
          :data-quick-key="action.key"
          @click="handleQuickAction(action)"
        >
          {{ action.label }}
        </button>
      </view>
    </view>

    <view class="assistant__messages">
      <view
        v-if="messages.length === 0 && !pending"
        class="assistant__welcome"
        data-role="welcome"
      >
        <text class="assistant__welcome-text">
          可以问我「怎么投诉一家店」，或者「哪里看红黑榜」。
        </text>
      </view>

      <view
        v-for="view in messageViews"
        :key="view.message.id"
        :class="['assistant__message', `assistant__message--${view.message.role}`]"
      >
        <text class="assistant__text">{{ view.message.text }}</text>

        <view v-if="view.message.actions.length > 0" class="assistant__actions">
          <template
            v-for="(action, index) in view.message.actions"
            :key="`${view.message.id}-${index}`"
          >
            <button
              v-if="action.type === 'NAVIGATE'"
              class="assistant__action"
              @click="handleAction(view.message, action)"
            >
              {{ action.title }}
            </button>
            <text v-else class="assistant__action-label">{{ action.title }}</text>
          </template>
        </view>

        <!--
          对话内推荐卡（任务 3.2 / 契约 v1.3.0）：优先直接渲染服务端
          `ChatReply.recommendations` 的候选与理由，不再二次请求 AS-4；
          仅当应答未携带该键时才回退到动作帧 RECOMMEND 的 params 取数（兼容路径），
          回退区自持状态，失败只降级本区（spec「推荐失败不影响对话」）。
        -->
        <view
          v-if="view.region !== null || view.direct"
          class="assistant__recommend"
          :data-state="view.region?.state ?? 'ready'"
          :data-source="view.direct ? 'chat-reply' : 'recommend-api'"
        >
          <view v-if="view.region?.state === 'loading'" class="assistant__recommend-loading">
            <text class="assistant__recommend-loading-text">{{ RECOMMEND_LOADING_TEXT }}</text>
          </view>

          <view v-else-if="view.region?.state === 'error'" class="assistant__recommend-error">
            <text class="assistant__region-error-text">{{ view.region.errorMessage }}</text>
            <button
              class="assistant__recommend-retry"
              @click="handleRecommendRetry(view.message)"
            >
              {{ REGION_RETRY_TEXT }}
            </button>
          </view>

          <view v-else class="assistant__recommend-list">
            <view
              v-for="candidate in view.cards"
              :key="candidate.itemId"
              class="assistant__recommend-card"
            >
              <view class="assistant__recommend-head">
                <text class="assistant__recommend-name">{{ candidate.name }}</text>
                <text class="assistant__recommend-price">¥{{ candidate.price }}</text>
              </view>
              <view class="assistant__recommend-reasons">
                <text
                  v-for="(reason, reasonIndex) in candidate.reasons"
                  :key="reasonIndex"
                  class="assistant__recommend-reason"
                >
                  {{ reason }}
                </text>
              </view>
            </view>
            <text v-if="view.notice !== null" class="assistant__recommend-notice">
              {{ view.notice }}
            </text>
          </view>
        </view>

        <text v-if="view.message.disclaimer" class="assistant__disclaimer">
          {{ view.message.disclaimer }}
        </text>
      </view>

      <!-- 首字之前可感知：请求未返回时只显示等待态，不做逐字上屏 -->
      <view v-if="pending" class="assistant__typing" role="status" aria-live="polite">
        <text class="assistant__typing-text">{{ TYPING_INDICATOR_TEXT }}</text>
      </view>

      <text v-if="notice" class="assistant__notice" role="status">{{ notice }}</text>
    </view>

    <!-- 四态容器：对话失败 / 越权时接管错误区，就绪态渲染上方消息列表 -->
    <DataState
      v-if="chatState !== 'ready'"
      :state="chatState"
      :error-kind="errorKind"
      :permission-reason="permissionReason"
      :on-retry="handleRetry"
    />

    <view class="assistant__composer">
      <input
        v-model="draft"
        class="assistant__input"
        type="text"
        placeholder="输入你的问题"
        :disabled="pending"
        @confirm="handleSend"
      />
      <button class="assistant__send" :disabled="pending" @click="handleSend">发送</button>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * P-07 助手独立页(任务 2.7 + 3.1/3.2;design.md D4 独立页、D5 整段返回、D6 推荐与快捷操作取数)。
 *
 * 本文件只做装配:对话状态在 `assistant-chat.ts`,动作帧跳转在 `action-frame.ts`,
 * 快捷操作卡在 `quick-actions.ts`,对话内推荐在 `recommend.ts`,
 * 运行期副作用在 `navigation-deps.ts`;模板不拼路径、不猜目标、不直接发请求。
 *
 * 三处取数的隔离(design.md D6):
 * - 快捷卡:进入页面(`onMounted`)拉一次 `GET /assist/quick-actions`,失败只降级本区;
 * - 对话:`POST /assist/chat` 保持不变,失败仍由 `DataState` 接管;
 * - 推荐:优先直接渲染服务端 `ChatReply.recommendations`;仅当应答未携带该键时,
 *   才在动作帧为 `RECOMMEND` 且带上下文时 `POST /assist/recommend`,回退取数失败只写该消息的推荐区。
 */

import { computed, onMounted, ref } from 'vue'
import DataState from '../../components/states/DataState.vue'
import { PAGE_PATHS } from '../../router'
import { usePageGuard } from '../_shell/use-page-guard'
import type { AssistantMessage, ChatRecommendation } from './assistant-chat'
import { TYPING_INDICATOR_TEXT, requestChat, useAssistantChat } from './assistant-chat'
import type { ChatActionFrame } from './action-frame'
import { executeActionFrame } from './action-frame'
import type { RecommendCandidate, RecommendRegion } from './recommend'
import {
  RECOMMEND_INSUFFICIENT_TEXT,
  RECOMMEND_LOADING_TEXT,
  useAssistantRecommend,
} from './recommend'
import type { QuickAction } from './quick-actions'
import { useQuickActions } from './quick-actions'
import { createActionFrameDeps } from './navigation-deps'

usePageGuard(PAGE_PATHS.assistant)

/** 区块内重试按钮文案(与四态容器的「重新加载」同一口径) */
const REGION_RETRY_TEXT = '重新加载'

const {
  state: quickState,
  actions: quickActions,
  errorMessage: quickErrorMessage,
  load: loadQuickActions,
} = useQuickActions()

const { regions: recommendRegions, load: loadRecommend } = useAssistantRecommend()

const { messages, pending, error, send, retry } = useAssistantChat(requestChat, {
  // 应答未携带 recommendations 时才回退到动作帧取数(带该键时页面直接渲染,不再发 AS-4)
  onReply: (message: AssistantMessage) => {
    if (message.recommendations === undefined) void loadRecommend(message)
  },
})

const navigationDeps = createActionFrameDeps()

const draft = ref('')
const notice = ref('')

/** 进入页面拉一次快捷操作卡(design.md D6);失败只降级快捷区 */
onMounted(() => {
  void loadQuickActions()
})

/** 页面四态:对话失败进 error,越权进 forbidden;等待态由「正在输入」单独表达 */
const chatState = computed<'ready' | 'error' | 'forbidden'>(() => {
  const copy = error.value
  if (copy === null) return 'ready'
  return copy.kind === 'forbidden' ? 'forbidden' : 'error'
})

const errorKind = computed<'network' | 'service'>(() =>
  error.value?.kind === 'network' || error.value?.kind === 'timeout' ? 'network' : 'service',
)

const permissionReason = computed(() => error.value?.message ?? '')

/**
 * 一条消息在模板里的推荐视图:
 * - `direct=true` 表示服务端 `ChatReply.recommendations` 直接下发,`region` 为 null;
 * - 否则 `region` 是动作帧回退路径(AS-4)的区状态,`direct=false`。
 * `cards` 统一成只读展示结构,模板只渲染一套卡片与理由。
 */
interface RecommendationCardView {
  readonly itemId: string
  readonly name: string
  readonly price: number
  readonly reasons: readonly string[]
}

interface MessageView {
  readonly message: AssistantMessage
  readonly region: RecommendRegion | null
  readonly direct: boolean
  readonly cards: readonly RecommendationCardView[]
  readonly notice: string | null
}

const toCardView = (candidate: ChatRecommendation | RecommendCandidate): RecommendationCardView => ({
  itemId: candidate.itemId,
  name: candidate.name,
  price: candidate.price,
  reasons: candidate.reasons,
})

const messageViews = computed<readonly MessageView[]>(() =>
  messages.value.map((message): MessageView => {
    // 主路径:ChatReply.recommendations 直接渲染(空数组表示推荐分支无候选)
    if (message.recommendations !== undefined) {
      const cards = message.recommendations.map(toCardView)
      return {
        message,
        region: null,
        direct: true,
        cards,
        notice: cards.length === 0 ? RECOMMEND_INSUFFICIENT_TEXT : null,
      }
    }
    const region = recommendRegions.value[message.id] ?? null
    if (region === null) {
      return { message, region: null, direct: false, cards: [], notice: null }
    }
    return {
      message,
      region,
      direct: false,
      cards: region.result?.candidates.map(toCardView) ?? [],
      notice: region.state === 'ready' ? noticeOf(region) : null,
    }
  }),
)

/** 候选不足的如实提示:优先用契约 `notice`,契约未给时用中性提示(不硬凑候选) */
const noticeOf = (region: RecommendRegion): string | null => {
  const result = region.result
  if (result === null) return null
  if (typeof result.notice === 'string' && result.notice.trim() !== '') return result.notice
  return result.insufficient ? RECOMMEND_INSUFFICIENT_TEXT : null
}

const handleSend = async (): Promise<void> => {
  const text = draft.value.trim()
  if (text === '' || pending.value) return
  draft.value = ''
  notice.value = ''
  await send(text)
}

const handleRetry = (): void => {
  void retry()
}

/** 快捷卡点击:把卡片文案当一次提问走对话(契约「点击卡片走 chat 或 operate」,分流待裁决) */
const handleQuickAction = async (action: QuickAction): Promise<void> => {
  if (pending.value) return
  draft.value = ''
  notice.value = ''
  await send(action.label)
}

/** 推荐区重试:同一条应答只重发 AS-4,不重发对话 */
const handleRecommendRetry = (message: AssistantMessage): void => {
  void loadRecommend(message)
}

/** 点击动作卡:三分支统一交给 `executeActionFrame`,页面只负责提示结果 */
const handleAction = async (
  message: AssistantMessage,
  action: ChatActionFrame,
): Promise<void> => {
  if (pending.value) return
  const outcome = await executeActionFrame(action, { intent: message.intent }, navigationDeps)
  notice.value = outcome.message ?? ''
}
</script>

<style scoped>
.assistant {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  padding: 32rpx;
  background: #f5f6f8;
}

.assistant__intro {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding-bottom: 24rpx;
}

.assistant__title {
  font-size: 40rpx;
  font-weight: 600;
  color: #1f2937;
}

.assistant__hint {
  font-size: 24rpx;
  line-height: 1.6;
  color: #6b7280;
}

/* 快捷操作卡:按角色渲染的意图卡,失败只降级本区 */
.assistant__quick {
  padding-bottom: 24rpx;
}

.assistant__quick-list {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 16rpx;
}

.assistant__quick-action {
  margin: 0;
  padding: 0 28rpx;
  height: 72rpx;
  line-height: 72rpx;
  font-size: 26rpx;
  color: #1f2937;
  background: #ffffff;
  border: 0;
  border-radius: 36rpx;
}

.assistant__quick-action::after {
  border: 0;
}

.assistant__quick-error {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
  padding: 20rpx 24rpx;
  background: #fff4e0;
  border-radius: 16rpx;
}

.assistant__quick-retry {
  margin: 0;
  padding: 0 24rpx;
  height: 56rpx;
  line-height: 56rpx;
  font-size: 24rpx;
  color: #ffffff;
  background: #b26a00;
  border: 0;
  border-radius: 28rpx;
}

.assistant__quick-retry::after {
  border: 0;
}

.assistant__region-error-text {
  flex: 1;
  font-size: 24rpx;
  line-height: 1.6;
  color: #b26a00;
}

/* 对话内推荐卡:理由逐条可见,顺序即服务端规则排序 */
.assistant__recommend {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.assistant__recommend-loading {
  padding: 16rpx 24rpx;
  background: #f5f6f8;
  border-radius: 16rpx;
}

.assistant__recommend-loading-text {
  font-size: 24rpx;
  color: #6b7280;
}

.assistant__recommend-error {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
  padding: 16rpx 24rpx;
  background: #fff4e0;
  border-radius: 16rpx;
}

.assistant__recommend-retry {
  margin: 0;
  padding: 0 24rpx;
  height: 56rpx;
  line-height: 56rpx;
  font-size: 24rpx;
  color: #ffffff;
  background: #b26a00;
  border: 0;
  border-radius: 28rpx;
}

.assistant__recommend-retry::after {
  border: 0;
}

.assistant__recommend-list {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.assistant__recommend-card {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 20rpx 24rpx;
  background: #f5f6f8;
  border-radius: 16rpx;
}

.assistant__recommend-head {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
  gap: 16rpx;
}

.assistant__recommend-name {
  flex: 1;
  font-size: 28rpx;
  font-weight: 600;
  color: #1f2937;
}

.assistant__recommend-price {
  font-size: 28rpx;
  color: #1a73e8;
}

.assistant__recommend-reasons {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}

.assistant__recommend-reason {
  font-size: 24rpx;
  line-height: 1.6;
  color: #6b7280;
}

.assistant__recommend-notice {
  font-size: 24rpx;
  line-height: 1.6;
  color: #b26a00;
}

.assistant__messages {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 24rpx;
  padding-bottom: 24rpx;
}

.assistant__welcome {
  padding: 40rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.assistant__welcome-text {
  font-size: 28rpx;
  line-height: 1.6;
  color: #6b7280;
}

.assistant__message {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  padding: 28rpx 32rpx;
  border-radius: 24rpx;
}

.assistant__message--user {
  align-self: flex-end;
  max-width: 80%;
  background: #1a73e8;
}

.assistant__message--assistant {
  background: #ffffff;
}

.assistant__message--user .assistant__text {
  color: #ffffff;
}

.assistant__text {
  font-size: 30rpx;
  line-height: 1.6;
  color: #1f2937;
  white-space: pre-wrap;
  word-break: break-word;
}

.assistant__actions {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.assistant__action {
  margin: 0;
  padding: 0 32rpx;
  height: 72rpx;
  line-height: 72rpx;
  font-size: 28rpx;
  color: #1a73e8;
  background: #eef4fe;
  border: 0;
  border-radius: 36rpx;
}

.assistant__action::after {
  border: 0;
}

.assistant__action-label {
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
}

.assistant__disclaimer {
  font-size: 22rpx;
  line-height: 1.6;
  color: #9ca3af;
}

.assistant__typing {
  align-self: flex-start;
  padding: 16rpx 28rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.assistant__typing-text {
  font-size: 26rpx;
  color: #6b7280;
}

.assistant__notice {
  padding: 16rpx 24rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #b26a00;
  background: #fff4e0;
  border-radius: 16rpx;
}

.assistant__composer {
  display: flex;
  align-items: center;
  gap: 16rpx;
  padding: 16rpx 0 24rpx;
}

.assistant__input {
  flex: 1;
  height: 80rpx;
  padding: 0 28rpx;
  font-size: 28rpx;
  color: #1f2937;
  background: #ffffff;
  border-radius: 40rpx;
}

.assistant__send {
  margin: 0;
  width: 152rpx;
  height: 80rpx;
  line-height: 80rpx;
  font-size: 28rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 40rpx;
}

.assistant__send::after {
  border: 0;
}
</style>
