<template>
  <view class="shops-list">
    <!--
      空结果:spec「空结果可脱困」要求展示「没有符合条件的店」并提供清除筛选动作。
      四态容器由 DataState 统一承担(R8),但它的空态标题是组件内固定文案(components 只读,
      本组不得改),所以这句业务文案在本页给出;去除筛选的动作仍走 DataState 的
      `emptyActionText` / `onEmptyAction`,不另造按钮。
    -->
    <text v-if="state === 'empty'" class="shops-list__empty-hint">没有符合条件的店</text>
    <!--
      错误文案只用 describeRequestError(R8):DataState 的错误面板给通用标题与重试,
      具体原因(未认证 / 限流 / 服务端信封 message)由本行展示,不另写业务码文案表。
    -->
    <text v-else-if="state === 'error' && errorMessage !== ''" class="shops-list__error-message">
      {{ errorMessage }}
    </text>

    <DataState
      :state="state"
      :error-kind="errorKind"
      :permission-reason="permissionReason"
      empty-action-text="清除筛选"
      :on-empty-action="onEmptyAction"
      :on-retry="onRetry"
    >
      <!--
        顺序即接口返回顺序:信用分降序是服务端序(ORDER BY credit_score DESC),
        模板不做任何排序(**口径 P-18**)。
      -->
      <view
        v-for="merchant in items"
        :key="merchant.merchantId"
        class="shop-card"
        :data-merchant-id="merchant.merchantId"
      >
        <view class="shop-card__head">
          <text class="shop-card__name">{{ merchant.name }}</text>
          <text class="shop-card__score">信用分 {{ formatCreditScore(merchant.creditScore) }}</text>
        </view>
        <view class="shop-card__meta">
          <text class="shop-card__category">{{ merchant.category }}</text>
          <text class="shop-card__review">好评率 {{ formatReviewRate(merchant.reviewRate) }}</text>
        </view>
      </view>

      <button
        v-if="hasMore"
        class="shops-list__more"
        :disabled="loadingMore"
        @click="onLoadMore"
      >
        {{ loadingMore ? '加载中…' : '加载更多' }}
      </button>
    </DataState>
  </view>
</template>

<script setup lang="ts">
import DataState from '../../components/states/DataState.vue'
import { formatCreditScore, formatReviewRate } from './format'
import type { MerchantListItem } from './merchants'
import type { ShopsErrorKind, ShopsPageStatus } from './shops-page'

withDefaults(
  defineProps<{
    state: ShopsPageStatus
    items: MerchantListItem[]
    errorKind?: ShopsErrorKind
    errorMessage?: string
    permissionReason?: string
    hasMore?: boolean
    loadingMore?: boolean
    onEmptyAction?: () => void
    onRetry?: () => void
    onLoadMore?: () => void
  }>(),
  {
    errorKind: 'service',
    errorMessage: '',
    permissionReason: '当前账号无权查看该内容，请联系管理员开通权限。',
    hasMore: false,
    loadingMore: false,
  },
)
</script>

<style scoped>
.shops-list {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
}

.shops-list__empty-hint {
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
  text-align: center;
}

.shops-list__error-message {
  padding: 0 8rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
  text-align: center;
}

.shop-card {
  box-sizing: border-box;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.shop-card__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 16rpx;
}

.shop-card__name {
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}

.shop-card__score {
  flex-shrink: 0;
  font-size: 28rpx;
  font-weight: 600;
  color: #1a73e8;
}

.shop-card__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 16rpx;
  font-size: 26rpx;
  color: #6b7280;
}

.shops-list__more {
  margin-top: 8rpx;
  height: 80rpx;
  line-height: 80rpx;
  font-size: 28rpx;
  color: #1a73e8;
  background: #ffffff;
  border: 1rpx solid #c7d7f5;
  border-radius: 40rpx;
}

.shops-list__more::after {
  border: 0;
}
</style>
