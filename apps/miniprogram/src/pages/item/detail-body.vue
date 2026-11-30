<template>
  <view class="item-detail" data-page="P-10">
    <!-- 缺参专用态:itemId 是契约路径参数,缺失时不发请求、不白屏、不猜商品 -->
    <view v-if="model.missingParam" class="item-detail__missing" data-state="missing-param">
      <view class="item-detail__missing-icon">!</view>
      <text class="item-detail__missing-title">缺少商品参数</text>
      <text class="item-detail__missing-desc">
        链接需要带商品编号 itemId，请从商品列表或首页重新进入。
      </text>
      <button class="item-detail__missing-action" @click="handleGoHome">返回首页</button>
    </view>

    <template v-else>
      <!-- 主信息区:独立四态,失败不影响下面的 SKU 与评价区 -->
      <view class="item-detail__section" data-section="main">
        <DataState
          :state="model.mainState"
          :error-kind="model.mainErrorKind"
          empty-action-text="重新加载商品"
          :on-empty-action="handleRetryMain"
          :on-retry="handleRetryMain"
        >
          <view v-if="model.main" class="item-main">
            <text class="item-main__name">{{ model.main.name }}</text>
            <view class="item-main__meta">
              <text class="item-main__category">{{ model.main.categoryText }}</text>
              <text class="item-main__status">{{ model.main.statusText }}</text>
              <text v-if="model.main.unitText" class="item-main__unit">
                单位 {{ model.main.unitText }}
              </text>
            </view>
            <text class="item-main__price" data-field="item-price">
              起售价 {{ model.main.priceText }}
            </text>
            <view class="item-main__lines">
              <text v-if="model.main.specText" class="item-main__line">
                规格 {{ model.main.specText }}
              </text>
              <text v-if="model.main.supplierNameText" class="item-main__line">
                供应商 {{ model.main.supplierNameText }}
              </text>
              <text v-if="model.main.creditScoreText" class="item-main__line">
                信用分 {{ model.main.creditScoreText }}
              </text>
            </view>
            <text v-if="model.main.riskNoticeText" class="item-main__risk">
              {{ model.main.riskNoticeText }}
            </text>
          </view>
        </DataState>
        <text
          v-if="model.mainState === 'error' && model.mainErrorMessage"
          class="item-detail__error"
          data-field="main-error"
        >
          {{ model.mainErrorMessage }}
        </text>
      </view>

      <!-- SKU 与库存:可售 / 售罄只读服务端派生 available;stock 仅静态展示(口径 P-33) -->
      <view class="item-detail__section" data-section="sku">
        <text class="item-detail__section-title">规格与库存</text>
        <DataState
          :state="model.skuState"
          :error-kind="model.skuErrorKind"
          empty-action-text="重新加载规格"
          :on-empty-action="handleRetrySku"
          :on-retry="handleRetrySku"
        >
          <view class="sku-list" data-field="sku-list">
            <button
              v-for="sku in model.skus"
              :key="sku.skuId"
              class="sku-chip"
              :class="{
                'sku-chip--selected': sku.skuId === model.selectedSkuId,
                'sku-chip--soldout': !sku.available,
              }"
              :data-sku-id="sku.skuId"
              :data-available="sku.available ? 'true' : 'false'"
              :disabled="!sku.available"
              @click="handleSelectSku(sku.skuId)"
            >
              <text class="sku-chip__spec">{{ sku.specText }}</text>
              <text class="sku-chip__price">{{ sku.priceText }}</text>
              <text class="sku-chip__stock">{{ sku.stockText }}</text>
              <text class="sku-chip__availability">{{ sku.availabilityText }}</text>
            </button>
          </view>

          <view v-if="model.selectedSku" class="sku-selected" data-field="selected-sku">
            <text class="sku-selected__price" data-field="selected-price">
              {{ model.selectedSku.priceText }}
            </text>
            <text class="sku-selected__stock" data-field="selected-stock">
              {{ model.selectedSku.stockText }}
            </text>
          </view>

          <!-- 购买入口:全 SKU 不可售时 disabled,点击不产生跳转;本期不扣库存(口径 P-33) -->
          <view class="purchase-bar" data-field="purchase-bar">
            <text v-if="model.allSoldOut" class="purchase-bar__hint" data-field="sold-out-hint">
              全部规格已售罄
            </text>
            <text
              v-else-if="model.selectedSku && !model.selectedSku.available"
              class="purchase-bar__hint"
            >
              该规格已售罄，请选择其它规格
            </text>
            <button
              class="purchase-bar__button"
              data-action="purchase"
              :disabled="!model.canPurchase"
              @click="handlePurchase"
            >
              立即购买
            </button>
          </view>
        </DataState>
        <text
          v-if="model.skuState === 'error' && model.skuErrorMessage"
          class="item-detail__error"
          data-field="sku-error"
        >
          {{ model.skuErrorMessage }}
        </text>
      </view>

      <!-- 评价摘要与列表:摘要独立于列表渲染,列表空走 DataState 空态 -->
      <view class="item-detail__section" data-section="reviews">
        <text class="item-detail__section-title">评价</text>
        <view v-if="model.reviewSummary" class="review-summary" data-field="review-summary">
          <text class="review-summary__rate" data-field="positive-rate">
            {{ model.reviewSummary.positiveRateText }}
          </text>
          <text class="review-summary__rate-label">好评率</text>
          <text class="review-summary__count" data-field="review-count">
            {{ model.reviewSummary.countText }}
          </text>
        </view>
        <DataState
          :state="model.reviewState"
          :error-kind="model.reviewErrorKind"
          empty-action-text="刷新评价"
          :on-empty-action="handleRetryReviews"
          :on-retry="handleRetryReviews"
        >
          <view class="review-list" data-field="review-list">
            <view
              v-for="review in model.reviews"
              :key="review.reviewId"
              class="review-item"
              data-field="review-item"
            >
              <view class="review-item__head">
                <text class="review-item__buyer">{{ review.buyerNameMasked }}</text>
                <text class="review-item__rating">{{ review.ratingText }}</text>
              </view>
              <text class="review-item__content">{{ review.content }}</text>
              <text class="review-item__time">{{ review.createdAtText }}</text>
            </view>
          </view>
        </DataState>
        <text
          v-if="model.reviewState === 'error' && model.reviewErrorMessage"
          class="item-detail__error"
          data-field="review-error"
        >
          {{ model.reviewErrorMessage }}
        </text>
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
/**
 * P-10 商品详情的展示层(纯展示):只读页面模型、只抛动作,不取数、不改状态。
 * 取数与状态机在 `use-item-detail.ts` / `detail.ts`,本文件只做装配(R8)。
 */
import DataState from '../../components/states/DataState.vue'
import type { ItemDetailModel } from './use-item-detail'

const props = defineProps<{ model: ItemDetailModel }>()

const emit = defineEmits<{
  retryMain: []
  retrySku: []
  retryReviews: []
  selectSku: [skuId: string]
  purchase: []
  goHome: []
}>()

const handleRetryMain = (): void => emit('retryMain')
const handleRetrySku = (): void => emit('retrySku')
const handleRetryReviews = (): void => emit('retryReviews')
const handleSelectSku = (skuId: string): void => emit('selectSku', skuId)
const handleGoHome = (): void => emit('goHome')

/** 双保险:按钮 disabled 之外再在事件层拦一次,确保售罄时没有任何跳转副作用 */
const handlePurchase = (): void => {
  if (!props.model.canPurchase) return
  emit('purchase')
}
</script>

<style scoped>
.item-detail {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding: 32rpx;
  background: #f5f6f8;
}

.item-detail__section {
  display: flex;
  flex-direction: column;
}

.item-detail__section + .item-detail__section {
  margin-top: 24rpx;
}

.item-detail__section-title {
  padding: 8rpx 0 16rpx;
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}

.item-detail__error {
  margin-top: 12rpx;
  font-size: 26rpx;
  color: #d93025;
}

/* 缺参态:给出原因与唯一出口动作,不渲染空白页 */
.item-detail__missing {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 80rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.item-detail__missing-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 96rpx;
  height: 96rpx;
  color: #b26a00;
  background: #fff4e0;
  border-radius: 50%;
  font-size: 32rpx;
}

.item-detail__missing-title {
  margin-top: 32rpx;
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}

.item-detail__missing-desc {
  margin-top: 16rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
  text-align: center;
}

.item-detail__missing-action {
  margin-top: 40rpx;
  padding: 0 48rpx;
  height: 72rpx;
  line-height: 72rpx;
  font-size: 28rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 36rpx;
}

.item-detail__missing-action::after {
  border: 0;
}

/* 主信息区 */
.item-main {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.item-main__name {
  font-size: 40rpx;
  font-weight: 700;
  color: #111827;
}

.item-main__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-top: 16rpx;
  font-size: 24rpx;
  color: #6b7280;
}

.item-main__status {
  color: #2f6fed;
}

.item-main__price {
  margin-top: 24rpx;
  font-size: 36rpx;
  font-weight: 700;
  color: #d93025;
}

.item-main__lines {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  margin-top: 16rpx;
}

.item-main__line {
  font-size: 26rpx;
  color: #4b5563;
}

.item-main__risk {
  margin-top: 16rpx;
  padding: 12rpx 16rpx;
  font-size: 24rpx;
  color: #b26a00;
  background: #fff4e0;
  border-radius: 12rpx;
}

/* 规格区 */
.sku-list {
  display: flex;
  flex-wrap: wrap;
  gap: 16rpx;
}

.sku-chip {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4rpx;
  min-width: 200rpx;
  margin: 0;
  padding: 20rpx 24rpx;
  font-size: 24rpx;
  line-height: 1.5;
  color: #1f2937;
  background: #ffffff;
  border: 2rpx solid #e5e7eb;
  border-radius: 16rpx;
}

.sku-chip::after {
  border: 0;
}

.sku-chip--selected {
  border-color: #1a73e8;
  background: #eef4ff;
}

.sku-chip--soldout {
  color: #9ca3af;
  background: #f3f4f6;
}

.sku-chip__price {
  font-weight: 600;
  color: #d93025;
}

.sku-chip--soldout .sku-chip__price {
  color: #9ca3af;
}

.sku-selected {
  display: flex;
  align-items: baseline;
  gap: 16rpx;
  margin-top: 24rpx;
  padding: 20rpx 24rpx;
  background: #ffffff;
  border-radius: 16rpx;
}

.sku-selected__price {
  font-size: 34rpx;
  font-weight: 700;
  color: #d93025;
}

.sku-selected__stock {
  font-size: 24rpx;
  color: #6b7280;
}

/* 购买入口 */
.purchase-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 24rpx;
}

.purchase-bar__hint {
  font-size: 24rpx;
  color: #b26a00;
}

.purchase-bar__button {
  min-width: 240rpx;
  height: 80rpx;
  line-height: 80rpx;
  font-size: 30rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 40rpx;
}

.purchase-bar__button::after {
  border: 0;
}

.purchase-bar__button[disabled] {
  color: #ffffff;
  background: #c4c9d1;
}

/* 评价区 */
.review-summary {
  display: flex;
  align-items: baseline;
  gap: 12rpx;
  padding: 24rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.review-summary__rate {
  font-size: 36rpx;
  font-weight: 700;
  color: #111827;
}

.review-summary__rate-label,
.review-summary__count {
  font-size: 24rpx;
  color: #6b7280;
}

.review-list {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  margin-top: 16rpx;
}

.review-item {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 24rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.review-item__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.review-item__buyer {
  font-size: 26rpx;
  font-weight: 600;
  color: #1f2937;
}

.review-item__rating {
  font-size: 24rpx;
  color: #b26a00;
}

.review-item__content {
  font-size: 26rpx;
  line-height: 1.6;
  color: #374151;
}

.review-item__time {
  font-size: 22rpx;
  color: #9ca3af;
}
</style>
