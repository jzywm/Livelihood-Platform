<template>
  <view class="shops-list">
    <!--
      空结果:spec「空结果可脱困」要求展示「没有符合条件的店」并提供清除筛选动作。
      文案经 DataState 的 `emptyTitle` / `emptyDesc` 传参渲染
      (complete-miniprogram-consumer 7.3:空态只有一个渲染点,不再在本页另写一行提示)。
    -->
    <!--
      错误文案只用 describeRequestError(R8):DataState 的错误面板给通用标题与重试,
      具体原因(未认证 / 限流 / 服务端信封 message)由本行展示,不另写业务码文案表。
    -->
    <text v-if="state === 'error' && errorMessage !== ''" class="shops-list__error-message">
      {{ errorMessage }}
    </text>

    <DataState
      :state="state"
      :error-kind="errorKind"
      :permission-reason="permissionReason"
      empty-title="没有符合条件的店"
      empty-description="换个关键词或放宽信用分再试"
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
        @click="handleSelect(merchant.merchantId)"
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

      <!--
        增量失败(design D5):翻页失败只影响增量,已加载的卡片照常渲染,
        底部就地提示并允许重试;不把整页切到错误面板、也不清空列表。
      -->
      <view v-if="loadMoreError !== ''" class="shops-list__more-error">
        <text class="shops-list__more-error-text">{{ loadMoreError }}</text>
        <button
          class="shops-list__more-retry"
          :disabled="loadingMore"
          @click="onRetryLoadMore"
        >
          {{ loadingMore ? '加载中…' : '重试' }}
        </button>
      </view>

      <button
        v-else-if="hasMore"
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

const props = withDefaults(
  defineProps<{
    state: ShopsPageStatus
    items: MerchantListItem[]
    errorKind?: ShopsErrorKind
    errorMessage?: string
    permissionReason?: string
    hasMore?: boolean
    loadingMore?: boolean
    /** 加载更多的增量错误文案(非空即在列表底部就地提示,不影响整页状态) */
    loadMoreError?: string
    onEmptyAction?: () => void
    onRetry?: () => void
    onLoadMore?: () => void
    /** 增量失败后的重试(仍请求 `page + 1`,由页面状态机保证) */
    onRetryLoadMore?: () => void
    /** 条目点击(任务 4.1):由页面注入 P-04 跳转,本组件不自己拼 URL */
    onSelect?: (merchantId: string) => void
  }>(),
  {
    errorKind: 'service',
    errorMessage: '',
    permissionReason: '当前账号无权查看该内容，请联系管理员开通权限。',
    hasMore: false,
    loadingMore: false,
    loadMoreError: '',
  },
)

/**
 * 条目点击 → 交给页面注入的跳转(design D5:入口挂在数据载体上)。
 * 列表项一定带 `merchantId`(契约必填字段),因此每张卡都可点;没有 id 时不发起跳转。
 */
const handleSelect = (merchantId: string): void => {
  if (merchantId === '') return
  props.onSelect?.(merchantId)
}
</script>

<style scoped>
.shops-list {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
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

/* 增量失败提示:与「加载更多」同一条底部位置,换行显示原因 + 重试,不遮挡已加载卡片 */
.shops-list__more-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  padding: 24rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.shops-list__more-error-text {
  flex: 1;
  font-size: 26rpx;
  line-height: 1.6;
  color: #d93025;
}

.shops-list__more-retry {
  flex-shrink: 0;
  margin: 0;
  padding: 0 40rpx;
  height: 64rpx;
  line-height: 64rpx;
  font-size: 26rpx;
  color: #1a73e8;
  background: #ffffff;
  border: 1rpx solid #c7d7f5;
  border-radius: 32rpx;
}

.shops-list__more-retry::after {
  border: 0;
}
</style>
