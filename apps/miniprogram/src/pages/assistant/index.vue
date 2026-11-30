<template>
  <view class="assistant">
    <view class="assistant__intro">
      <text class="assistant__title">助手</text>
      <text class="assistant__hint">只帮你找页面、给推荐；去不去、信不信由你决定。</text>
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
        v-for="message in messages"
        :key="message.id"
        :class="['assistant__message', `assistant__message--${message.role}`]"
      >
        <text class="assistant__text">{{ message.text }}</text>

        <view v-if="message.actions.length > 0" class="assistant__actions">
          <template v-for="(action, index) in message.actions" :key="`${message.id}-${index}`">
            <button
              v-if="action.type === 'NAVIGATE'"
              class="assistant__action"
              @click="handleAction(message, action)"
            >
              {{ action.title }}
            </button>
            <text v-else class="assistant__action-label">{{ action.title }}</text>
          </template>
        </view>

        <text v-if="message.disclaimer" class="assistant__disclaimer">{{ message.disclaimer }}</text>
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
 * P-07 助手独立页(任务 2.7;design.md D4 独立页、D5 整段返回)。
 *
 * 本文件只做装配:对话状态在 `assistant-chat.ts`,动作帧跳转在 `action-frame.ts`,
 * 运行期副作用在 `navigation-deps.ts`;模板不拼路径、不猜目标、不直接发请求。
 */

import { computed, ref } from 'vue'
import DataState from '../../components/states/DataState.vue'
import { PAGE_PATHS } from '../../router'
import { usePageGuard } from '../_shell/use-page-guard'
import type { AssistantMessage } from './assistant-chat'
import { TYPING_INDICATOR_TEXT, useAssistantChat } from './assistant-chat'
import type { ChatActionFrame } from './action-frame'
import { executeActionFrame } from './action-frame'
import { createActionFrameDeps } from './navigation-deps'

usePageGuard(PAGE_PATHS.assistant)

const { messages, pending, error, send, retry } = useAssistantChat()
const navigationDeps = createActionFrameDeps()

const draft = ref('')
const notice = ref('')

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
