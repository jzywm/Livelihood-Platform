<template>
  <view class="demo-page">
    <view class="demo-page__header">
      <text class="demo-page__title">数据区四态</text>
      <text class="demo-page__hint">
        可直达：?state=loading|empty|error|forbidden|ready；错误态可加 &kind=service
      </text>
    </view>

    <view class="demo-page__tabs">
      <button
        v-for="tab in tabs"
        :key="tab.value"
        class="demo-page__tab"
        :class="{ 'demo-page__tab--active': state === tab.value }"
        @click="switchState(tab.value)"
      >
        {{ tab.label }}
      </button>
    </view>

    <view v-if="state === 'error'" class="demo-page__kinds">
      <button
        v-for="kind in errorKinds"
        :key="kind.value"
        class="demo-page__kind"
        :class="{ 'demo-page__kind--active': errorKind === kind.value }"
        @click="switchErrorKind(kind.value)"
      >
        {{ kind.label }}
      </button>
    </view>

    <view class="demo-page__body">
      <DataState
        :state="state"
        :error-kind="errorKind"
        :permission-reason="permissionReason"
        empty-action-text="清除筛选"
        :on-empty-action="handleEmptyAction"
        :on-retry="handleRetry"
      >
        <view class="shop-card">
          <view class="shop-card__head">
            <view class="shop-card__avatar">店</view>
            <view class="shop-card__title-group">
              <text class="shop-card__name">示例店铺</text>
              <text class="shop-card__meta">信用分 96 · 生鲜零售 · 3.2km</text>
            </view>
          </view>
          <view class="shop-card__grid">
            <view v-for="item in cardItems" :key="item.label" class="shop-card__cell">
              <text class="shop-card__cell-value">{{ item.value }}</text>
              <text class="shop-card__cell-label">{{ item.label }}</text>
            </view>
          </view>
          <text class="shop-card__desc">
            加载态骨架与这张卡片盒模型一致：头像、标题行、四宫格与文本行的位置都不跳变。
          </text>
        </view>
      </DataState>
    </view>

    <view class="demo-page__log">
      <text class="demo-page__log-text">{{ logText }}</text>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { onLoad, onUnload } from '@dcloudio/uni-app'
import DataState from '../../../components/states/DataState.vue'

type DemoState = 'ready' | 'loading' | 'empty' | 'error' | 'forbidden'
type DemoErrorKind = 'network' | 'service'

const tabs: Array<{ value: DemoState; label: string }> = [
  { value: 'loading', label: '加载' },
  { value: 'empty', label: '空态' },
  { value: 'error', label: '错误' },
  { value: 'forbidden', label: '无权限' },
  { value: 'ready', label: '内容' },
]

const errorKinds: Array<{ value: DemoErrorKind; label: string }> = [
  { value: 'network', label: '网络错误' },
  { value: 'service', label: '服务错误' },
]

const cardItems = [
  { label: '在售商品', value: '28' },
  { label: '近 30 天好评', value: '96%' },
  { label: '平均送达', value: '32 分钟' },
  { label: '红榜次数', value: '4' },
]

const state = ref<DemoState>('loading')
const errorKind = ref<DemoErrorKind>('network')
const permissionReason = '示例：该账号未完成实名认证，暂不能查看完整档案。'
const logText = ref('当前为加载态：骨架与最终卡片同构。')

let retryTimer: ReturnType<typeof setTimeout> | undefined

function isDemoState(value: unknown): value is DemoState {
  return tabs.some((tab) => tab.value === value)
}

function clearRetryTimer() {
  if (retryTimer) {
    clearTimeout(retryTimer)
    retryTimer = undefined
  }
}

function switchState(next: DemoState) {
  clearRetryTimer()
  state.value = next
  logText.value = `当前状态：${next}`
}

function switchErrorKind(next: DemoErrorKind) {
  errorKind.value = next
  logText.value = next === 'network' ? '错误态：网络连接失败' : '错误态：服务暂时不可用'
}

function handleEmptyAction() {
  logText.value = '已触发空态引导动作（示例：清除筛选）'
}

function handleRetry() {
  clearRetryTimer()
  logText.value = '已触发重试，数据区重新进入加载态'
  state.value = 'loading'
  retryTimer = setTimeout(() => {
    state.value = 'error'
    logText.value = '示例页不发起真实请求，重试结束仍回到错误态'
  }, 900)
}

onLoad((query) => {
  const requested = query?.state
  if (isDemoState(requested)) {
    state.value = requested
    logText.value = `当前状态：${requested}`
  }
  if (query?.kind === 'service') {
    errorKind.value = 'service'
  }
})

onUnload(() => {
  clearRetryTimer()
})
</script>

<style scoped>
.demo-page {
  box-sizing: border-box;
  min-height: 100vh;
  padding: 32rpx;
  background: #f5f6f8;
}

.demo-page__header {
  display: flex;
  flex-direction: column;
}

.demo-page__title {
  font-size: 40rpx;
  font-weight: 600;
  color: #1f2937;
}

.demo-page__hint {
  margin-top: 12rpx;
  font-size: 24rpx;
  line-height: 1.6;
  color: #6b7280;
}

.demo-page__tabs {
  display: flex;
  flex-wrap: wrap;
  margin-top: 24rpx;
}

.demo-page__tab,
.demo-page__kind {
  margin: 8rpx 16rpx 0 0;
  padding: 0 28rpx;
  height: 60rpx;
  line-height: 60rpx;
  font-size: 24rpx;
  color: #374151;
  background: #ffffff;
  border: 0;
  border-radius: 30rpx;
}

.demo-page__tab::after,
.demo-page__kind::after {
  border: 0;
}

.demo-page__tab--active,
.demo-page__kind--active {
  color: #ffffff;
  background: #1a73e8;
}

.demo-page__kinds {
  display: flex;
  margin-top: 8rpx;
}

.demo-page__body {
  margin-top: 24rpx;
}

.demo-page__log {
  margin-top: 24rpx;
  padding: 20rpx 24rpx;
  background: #ffffff;
  border-radius: 16rpx;
}

.demo-page__log-text {
  font-size: 24rpx;
  color: #6b7280;
}

.shop-card {
  box-sizing: border-box;
  /* 与 DataState 骨架共用同一组行高变量：最终卡片的盒模型、行高都取自 `.data-state` */
  padding: var(--data-state-card-padding);
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.shop-card__head {
  display: flex;
  align-items: center;
}

.shop-card__avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--data-state-avatar-size);
  height: var(--data-state-avatar-size);
  font-size: 32rpx;
  color: #ffffff;
  background: #1a73e8;
  border-radius: 20rpx;
  flex-shrink: 0;
}

.shop-card__title-group {
  display: flex;
  flex-direction: column;
  margin-left: 24rpx;
}

.shop-card__name {
  font-size: 32rpx;
  font-weight: 600;
  line-height: var(--data-state-title-line);
  color: #1f2937;
}

.shop-card__meta {
  margin-top: var(--data-state-meta-gap);
  font-size: 24rpx;
  line-height: var(--data-state-meta-line);
  color: #6b7280;
}

.shop-card__grid {
  display: flex;
  justify-content: space-between;
  margin-top: var(--data-state-grid-gap);
}

.shop-card__cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 23%;
  height: var(--data-state-cell-size);
  background: #f5f6f8;
  border-radius: 16rpx;
}

.shop-card__cell-value {
  font-size: 28rpx;
  font-weight: 600;
  color: #1f2937;
}

.shop-card__cell-label {
  margin-top: 4rpx;
  font-size: 20rpx;
  color: #6b7280;
}

.shop-card__desc {
  display: block;
  /* 说明行区与骨架同源：上间距、每行行高、预留行数都用同一组变量 */
  margin-top: var(--data-state-desc-gap);
  min-height: calc(var(--data-state-desc-line) * var(--data-state-desc-lines));
  font-size: 24rpx;
  line-height: var(--data-state-desc-line);
  color: #9ca3af;
}
</style>
