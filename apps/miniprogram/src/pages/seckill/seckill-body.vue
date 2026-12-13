<template>
  <view class="seckill-page" data-page="P-11">
    <view class="seckill-page__head">
      <text class="seckill-page__title">秒杀会场</text>
      <text class="seckill-page__subtitle">倒计时以服务端时间为准，售罄即止</text>
    </view>

    <!-- 活动列表:独立四态(R8),列表失败不影响下面的活动详情 -->
    <view class="seckill-page__section" data-section="list">
      <text class="seckill-page__section-title">进行中与预告</text>
      <DataState
        :state="model.listState"
        :error-kind="model.listErrorKind"
        empty-action-text="刷新活动"
        :on-empty-action="retryList"
        :on-retry="retryList"
      >
        <view class="seckill-list" data-field="activity-list">
          <button
            v-for="card in model.cards"
            :key="card.actId"
            class="seckill-card"
            :class="{
              'seckill-card--active': card.actId === model.actId,
              'seckill-card--closed': card.closed,
            }"
            :data-act-id="card.actId"
            :data-closed="card.closed ? 'true' : 'false'"
            @click="selectActivity(card.actId)"
          >
            <view class="seckill-card__head">
              <text class="seckill-card__name">{{ card.name }}</text>
              <text class="seckill-card__status">{{ card.statusText }}</text>
            </view>
            <view class="seckill-card__meta">
              <text class="seckill-card__price" data-field="card-price">
                {{ card.seckillPriceText }}
              </text>
              <text class="seckill-card__origin">{{ card.originalPriceText }}</text>
            </view>
            <text class="seckill-card__line">{{ card.categoryText }} · {{ card.remainingText }}</text>
            <text class="seckill-card__line">
              {{ card.soldRatioText }} · {{ card.purchaseLimitText }}
            </text>
          </button>
        </view>
      </DataState>
      <text
        v-if="model.listState === 'error' && model.listErrorMessage"
        class="seckill-page__error"
        data-field="list-error"
      >
        {{ model.listErrorMessage }}
      </text>
    </view>

    <!-- 活动详情:倒计时 / 已抢比例 / 每人限购,倒计时文字来自服务端基准 -->
    <view class="seckill-page__section" data-section="detail">
      <text class="seckill-page__section-title">活动详情</text>
      <DataState
        :state="model.detailState"
        :error-kind="model.detailErrorKind"
        empty-action-text="重新加载活动"
        :on-empty-action="retryDetail"
        :on-retry="retryDetail"
      >
        <view v-if="model.detail" class="seckill-detail" data-field="activity-detail">
          <text class="seckill-detail__name">{{ model.detail.name }}</text>
          <view class="seckill-detail__meta">
            <text class="seckill-detail__status">{{ model.detail.statusText }}</text>
            <text class="seckill-detail__category">{{ model.detail.categoryText }}</text>
          </view>
          <view class="seckill-detail__price-row">
            <text class="seckill-detail__price" data-field="seckill-price">
              {{ model.detail.seckillPriceText }}
            </text>
            <text class="seckill-detail__origin" data-field="original-price">
              {{ model.detail.originalPriceText }}
            </text>
          </view>
          <view class="seckill-detail__progress">
            <view class="seckill-detail__progress-bar">
              <view
                class="seckill-detail__progress-fill"
                :style="{ width: `${model.detail.soldRatioPercent}%` }"
              />
            </view>
            <text class="seckill-detail__progress-text" data-field="sold-ratio">
              {{ model.detail.soldRatioText }}
            </text>
          </view>
          <text class="seckill-detail__line" data-field="detail-stock">
            {{ model.detail.totalStockText }} · {{ model.detail.remainingStockText }}
          </text>
          <text class="seckill-detail__line">{{ model.detail.purchaseLimitText }}</text>
          <text class="seckill-detail__line">{{ model.detail.myPurchasedText }}</text>
          <text class="seckill-detail__line">{{ model.detail.quotaText }}</text>
          <text class="seckill-detail__countdown" data-field="detail-countdown">
            {{ model.countdown.text }}
          </text>
        </view>
      </DataState>
      <text
        v-if="model.detailState === 'error' && model.detailErrorMessage"
        class="seckill-page__error"
        data-field="detail-error"
      >
        {{ model.detailErrorMessage }}
      </text>
    </view>

    <!--
      收货信息(任务 5.8):录入 / 校验 / 本地留存全部复用 P-12 的 `ReceiverForm.vue` + `receiver.ts`,
      本页只负责把这些值带进建单请求。库存已锁定但三项缺失时,提示补录(补录后只重建单)。
    -->
    <view class="seckill-page__section" data-section="receiver">
      <text class="seckill-page__section-title">收货信息（下单必填）</text>
      <text
        v-if="model.receiverRequired"
        class="seckill-receiver__prompt"
        data-field="receiver-prompt"
      >
        {{ model.receiverPrompt }}
      </text>
      <view class="seckill-receiver">
        <ReceiverForm
          :model="model.receiver"
          :disabled="model.purchasing"
          @input="handleReceiverInput"
        />
      </view>
    </view>

    <!--
      抢购区标注:只在**本页确有 operation 走演示通道**时渲染(design D2 / spec「仅覆盖后端缺口」)。
      P-11 的列表 / 详情 / 扣减 / 建单后端均已就绪、演示路由已整组移除,`model.isDemo` 恒 false,
      因此这里不再出现「演示数据」——避免「标了演示、喝的却是真数据」。
      一旦将来又登记了 P-11 的演示路由,`model.isDemo` 变 true,标注入口就在这里,不会被藏起来。
    -->
    <view class="seckill-purchase" data-field="purchase-bar">
      <view class="seckill-purchase__badges" data-field="demo-badge-row">
        <DemoBadge v-if="model.isDemo" />
      </view>
      <view class="seckill-purchase__row">
        <text
          class="seckill-purchase__countdown"
          :class="{ 'seckill-purchase__countdown--urgent': model.countdown.urgent }"
          data-field="countdown"
          :data-phase="model.countdown.phase"
        >
          {{ model.countdown.text }}
        </text>
        <text v-if="model.detail" class="seckill-purchase__stock" data-field="purchase-stock">
          {{ model.detail.remainingStockText }}
        </text>
      </view>
      <text v-if="model.closedReason" class="seckill-purchase__closed" data-field="closed-reason">
        {{ model.closedReason }}
      </text>
      <text
        v-if="model.purchaseStepText"
        class="seckill-purchase__step"
        data-field="purchase-step"
      >
        {{ model.purchaseStepText }}
      </text>
      <text v-if="model.purchaseError" class="seckill-purchase__error" data-field="purchase-error">
        {{ model.purchaseError }}
      </text>
      <text v-if="model.purchaseOrderId" class="seckill-purchase__order" data-field="purchase-order">
        已创建订单 {{ model.purchaseOrderId }}
      </text>
      <button
        class="seckill-purchase__button"
        data-action="purchase"
        :disabled="!model.canBuy"
        @click="handlePurchase"
      >
        {{ model.purchaseButtonText }}
      </button>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * P-11 秒杀会场的渲染层(R8:`.vue` 只装配;逻辑在 `use-seckill.ts` / `view.ts` / `countdown.ts`)。
 *
 * 本组件只接一个 `model` 快照和四个回调,不取数、不判码、不算倒计时:
 * 售罄置灰由 `model.canBuy` 决定,倒计时文字由服务端基准算出,错误文案来自 `describeRequestError`。
 */
import DataState from '../../components/states/DataState.vue'
import DemoBadge from '../../components/demo/DemoBadge.vue'
import ReceiverForm from '../order/ReceiverForm.vue'
import type { ReceiverFieldKey } from '../order/receiver'
import type { SeckillModel } from './use-seckill'

const props = defineProps<{ model: SeckillModel }>()

const emit = defineEmits<{
  (event: 'retry-list'): void
  (event: 'retry-detail'): void
  (event: 'select-activity', actId: string): void
  (event: 'purchase'): void
  (event: 'receiver-input', field: ReceiverFieldKey, value: string): void
}>()

const retryList = (): void => emit('retry-list')
const retryDetail = (): void => emit('retry-detail')
const selectActivity = (actId: string): void => emit('select-activity', actId)

/** 收货信息录入:原样转给上层状态机(取值 / 校验 / 留存都在 `../order/receiver`) */
const handleReceiverInput = (field: ReceiverFieldKey, value: string): void => {
  emit('receiver-input', field, value)
}

/** 售罄 / 购买中一律不发起抢购:按钮已 disabled,这里再挡一次(不依赖平台是否派发 click) */
const handlePurchase = (): void => {
  if (!props.model.canBuy) return
  emit('purchase')
}
</script>

<style scoped>
.seckill-page {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  padding: 32rpx;
  /*
   * BUG-018 / S-14:底部预留要与固定抢购条**同向**叠加安全区。
   * 抢购条自己加了 `env(safe-area-inset-bottom)` 后变高,若这里仍是裸 220rpx,
   * iPhone 全面屏上最后一条内容会被加高后的条压住;基数 220rpx 不变,只在其上再让出 home indicator。
   */
  padding-bottom: calc(220rpx + env(safe-area-inset-bottom));
  gap: 24rpx;
  background: #f5f6f8;
}

.seckill-page__head {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.seckill-page__title {
  font-size: 44rpx;
  font-weight: 600;
  color: #1f2937;
}

.seckill-page__subtitle {
  font-size: 24rpx;
  color: #6b7280;
}

.seckill-page__section {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.seckill-page__section-title {
  font-size: 28rpx;
  font-weight: 600;
  color: #1f2937;
}

.seckill-page__error {
  font-size: 26rpx;
  color: #d93025;
}

.seckill-list {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.seckill-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  margin: 0;
  padding: 24rpx;
  background: #ffffff;
  border: 1rpx solid transparent;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
  text-align: left;
}

.seckill-card::after {
  border: 0;
}

.seckill-card--active {
  border-color: #1a73e8;
}

/* 售罄 / 已结束的活动卡:立即置灰(仍可点开看详情,但不能再抢) */
.seckill-card--closed {
  background: #f0f1f3;
  color: #9aa3af;
}

.seckill-card__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.seckill-card__name {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.seckill-card__status {
  font-size: 24rpx;
  color: #ad6800;
}

.seckill-card__meta {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  margin-top: 12rpx;
  gap: 16rpx;
}

.seckill-card__price {
  font-size: 34rpx;
  font-weight: 600;
  color: #d93025;
}

.seckill-card__origin {
  font-size: 24rpx;
  color: #9aa3af;
  text-decoration: line-through;
}

.seckill-card__line {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #6b7280;
}

.seckill-detail {
  display: flex;
  flex-direction: column;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.seckill-detail__name {
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}

.seckill-detail__meta {
  display: flex;
  flex-direction: row;
  margin-top: 8rpx;
  gap: 16rpx;
}

.seckill-detail__status {
  font-size: 24rpx;
  color: #ad6800;
}

.seckill-detail__category {
  font-size: 24rpx;
  color: #6b7280;
}

.seckill-detail__price-row {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  margin-top: 16rpx;
  gap: 16rpx;
}

.seckill-detail__price {
  font-size: 48rpx;
  font-weight: 600;
  color: #d93025;
}

.seckill-detail__origin {
  font-size: 24rpx;
  color: #9aa3af;
  text-decoration: line-through;
}

.seckill-detail__progress {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-top: 24rpx;
  gap: 16rpx;
}

.seckill-detail__progress-bar {
  position: relative;
  flex: 1;
  height: 16rpx;
  overflow: hidden;
  background: #eef1f5;
  border-radius: 8rpx;
}

.seckill-detail__progress-fill {
  height: 100%;
  background: #f3533d;
  border-radius: 8rpx;
}

.seckill-detail__progress-text {
  font-size: 24rpx;
  color: #6b7280;
}

.seckill-detail__line {
  margin-top: 8rpx;
  font-size: 26rpx;
  color: #4b5563;
}

.seckill-detail__countdown {
  margin-top: 16rpx;
  font-size: 30rpx;
  font-weight: 600;
  color: #d93025;
}

.seckill-receiver {
  padding: 24rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

/* 待补录提示:库存已锁定,只差收货信息 */
.seckill-receiver__prompt {
  font-size: 24rpx;
  line-height: 1.6;
  color: #ad6800;
}

.seckill-purchase {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  padding: 20rpx 32rpx 28rpx;
  /*
   * BUG-018 / S-14:底部固定抢购条避让安全区(iPhone 全面屏 home indicator)。
   * 只在原有 28rpx 底部内边距上叠加 env(safe-area-inset-bottom),不把整条往上移——
   * 整体位移会与页面预留的 padding-bottom 错位,并让条与内容之间露出背景。
   * `viewport-fit=cover` 已在 index.html 声明,安全区变量才有非 0 值;
   * 浏览器不支持 env() 时该声明被丢弃,自动回落到上面 shorthand 的 28rpx。
   */
  padding-bottom: calc(28rpx + env(safe-area-inset-bottom));
  gap: 8rpx;
  background: #ffffff;
  box-shadow: 0 -8rpx 24rpx rgba(31, 41, 55, 0.08);
}

.seckill-purchase__badges {
  display: flex;
  flex-direction: row;
  align-items: center;
}

.seckill-purchase__row {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.seckill-purchase__countdown {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.seckill-purchase__countdown--urgent {
  color: #d93025;
}

.seckill-purchase__stock {
  font-size: 24rpx;
  color: #6b7280;
}

.seckill-purchase__closed {
  font-size: 26rpx;
  color: #d93025;
}

.seckill-purchase__step {
  font-size: 24rpx;
  color: #1a73e8;
}

.seckill-purchase__error {
  font-size: 24rpx;
  color: #d93025;
}

.seckill-purchase__order {
  font-size: 24rpx;
  color: #1a7f37;
}

.seckill-purchase__button {
  margin-top: 8rpx;
  height: 88rpx;
  line-height: 88rpx;
  font-size: 32rpx;
  color: #ffffff;
  background: #f3533d;
  border: 0;
  border-radius: 44rpx;
}

.seckill-purchase__button::after {
  border: 0;
}

/* 售罄 / 结束 / 被拒:按钮立即置灰,不再可点 */
.seckill-purchase__button[disabled] {
  color: #ffffff;
  background: #b9c0ca;
}
</style>
