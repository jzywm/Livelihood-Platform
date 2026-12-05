<template>
  <view class="review">
    <view class="review__header">
      <text class="review__title">发表评价</text>
      <!-- 标注只在「本页确有 operation 走演示通道」时出现;P-14 已转真接口 → 恒不渲染 -->
      <DemoBadge v-if="controller.isDemo" text="演示数据 · 评价" />
    </view>

    <DataState
      :state="controller.dataState"
      :error-kind="controller.errorKind"
      :permission-reason="controller.rejectReason"
      :on-retry="retry"
    >
      <!-- 就绪态:订单摘要 + 评价表单(仅已收货订单能走到这里) -->
      <view class="review__order" data-field="order-summary">
        <text class="review__order-item">{{ controller.order?.itemName }}</text>
        <text class="review__order-meta" data-field="order-meta">
          订单 {{ controller.order?.orderId }} · {{ controller.order?.statusText }} ·
          {{ controller.order?.totalAmountText }}
        </text>
      </view>

      <view v-if="controller.showForm" class="review__form" data-field="review-form">
        <text class="review__label">评分</text>
        <view class="review__ratings" data-field="rating-options">
          <view
            v-for="option in controller.ratingOptions"
            :key="option.value"
            class="review__rating"
            :class="{ 'review__rating--active': option.active }"
            :data-rating="option.value"
            @click="controller.selectRating(option.value)"
          >
            <text>{{ option.label }}</text>
          </view>
        </view>

        <text class="review__label">评价内容</text>
        <textarea
          class="review__textarea"
          data-field="comment-input"
          :value="controller.comment"
          :maxlength="controller.commentMaxLength"
          placeholder="说说这次购买体验"
          @input="onCommentInput"
        />
        <text class="review__counter" data-field="comment-counter">
          {{ controller.comment.length }}/{{ controller.commentMaxLength }}
        </text>

        <!-- 就地提示:校验不过不发请求 -->
        <text v-if="controller.draftError" class="review__error" data-field="draft-error">
          {{ controller.draftError }}
        </text>
        <text
          v-if="controller.submit.phase === 'failed'"
          class="review__error"
          data-field="submit-error"
        >
          {{ controller.submit.errorMessage }}
        </text>

        <button
          class="review__submit"
          data-action="submit"
          :disabled="!controller.canSubmit"
          @click="onSubmit"
        >
          提交评价
        </button>
      </view>

      <!-- 成功态:只提示成功 + 契约返回的评价编号;不臆造本地回显(回显属商品详情 P-10) -->
      <view
        v-else-if="controller.submit.phase === 'success'"
        class="review__success"
        data-field="submit-success"
      >
        <text class="review__success-title">评价提交成功</text>
        <text v-if="controller.submit.reviewId" class="review__success-meta" data-field="review-id">
          评价编号：{{ controller.submit.reviewId }}
        </text>
        <text class="review__success-note" data-field="submit-note">
          商品详情评价列表的刷新需真实后端，本期未联调
        </text>
      </view>
    </DataState>

    <!-- 错误态:`DataState` 只按档位给通用文案,具体原因另起一行 -->
    <text v-if="controller.phase === 'error'" class="review__hint" data-field="load-error">
      {{ controller.errorMessage }}
    </text>

    <!-- 拒绝态可返回:不白屏、不静默跳转 -->
    <button
      v-if="controller.phase === 'rejected'"
      class="review__back"
      data-action="back"
      @click="onBack"
    >
      返回
    </button>
  </view>
</template>

<script setup lang="ts">
/**
 * P-14 评价页展示装配(任务 3.4;R8:取数与状态机在 `use-review.ts`,本文件只装配)。
 *
 * 三件事:把 `DataState` 的四态接到控制器、把表单事件转给控制器、把跳转交给页面层。
 * 拒绝态(`forbidden`)只给原因 + 返回,不渲染任何提交控件(验收「仅已收货可进入」)。
 */
import DataState from '../../components/states/DataState.vue'
import DemoBadge from '../../components/demo/DemoBadge.vue'
import type { ReviewController } from './use-review'

const props = defineProps<{ controller: ReviewController }>()

const emit = defineEmits<{ back: [] }>()

/** 输入框事件:小程序侧值在 `detail.value`,H5 / jsdom 侧在 `target.value` */
interface CommentInputEvent {
  readonly detail?: { readonly value?: string }
  readonly target?: { readonly value?: string }
}

const onCommentInput = (event: CommentInputEvent): void => {
  const value = event.detail?.value ?? event.target?.value ?? ''
  props.controller.updateComment(value)
}

const onSubmit = (): void => {
  void props.controller.submitReview()
}

const retry = (): void => {
  void props.controller.retry()
}

const onBack = (): void => {
  emit('back')
}
</script>

<style scoped>
.review {
  min-height: 100vh;
  padding: 32rpx;
  box-sizing: border-box;
  background: #f5f6f8;
}

.review__header {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 32rpx;
}

.review__title {
  font-size: 36rpx;
  font-weight: 600;
  color: #1f2937;
}

.review__order {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 28rpx;
  margin-bottom: 24rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.review__order-item {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.review__order-meta {
  font-size: 24rpx;
  color: #6b7280;
}

.review__form {
  display: flex;
  flex-direction: column;
  padding: 28rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.review__label {
  margin-top: 16rpx;
  font-size: 26rpx;
  color: #374151;
}

.review__ratings {
  display: flex;
  gap: 16rpx;
  margin-top: 16rpx;
}

.review__rating {
  padding: 10rpx 22rpx;
  font-size: 24rpx;
  color: #6b7280;
  border: 1rpx solid #d1d5db;
  border-radius: 999rpx;
}

.review__rating--active {
  color: #ffffff;
  background: #1a73e8;
  border-color: #1a73e8;
}

.review__textarea {
  width: 100%;
  height: 240rpx;
  margin-top: 16rpx;
  padding: 20rpx;
  box-sizing: border-box;
  font-size: 26rpx;
  color: #1f2937;
  background: #f8f9fb;
  border-radius: 16rpx;
}

.review__counter {
  margin-top: 8rpx;
  font-size: 22rpx;
  color: #9ca3af;
  text-align: right;
}

.review__error {
  margin-top: 16rpx;
  font-size: 24rpx;
  color: #d93025;
}

.review__submit {
  margin-top: 32rpx;
  height: 80rpx;
  line-height: 80rpx;
  font-size: 28rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 40rpx;
}

.review__submit[disabled] {
  color: #ffffff;
  background: #a9bce0;
}

.review__submit::after {
  border: 0;
}

.review__success {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  padding: 48rpx 28rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.review__success-title {
  font-size: 32rpx;
  font-weight: 600;
  color: #0f7b3f;
}

.review__success-meta {
  font-size: 26rpx;
  color: #374151;
}

.review__success-note {
  font-size: 24rpx;
  color: #6b7280;
}

.review__hint {
  display: block;
  margin-top: 16rpx;
  font-size: 24rpx;
  color: #6b7280;
}

.review__back {
  margin-top: 32rpx;
  height: 80rpx;
  line-height: 80rpx;
  font-size: 28rpx;
  color: #1a73e8;
  background: #ffffff;
  border: 1rpx solid #1a73e8;
  border-radius: 40rpx;
}

.review__back::after {
  border: 0;
}
</style>
