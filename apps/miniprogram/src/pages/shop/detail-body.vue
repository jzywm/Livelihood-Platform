<template>
  <view class="shop-detail" data-page="P-04">
    <!-- 专用缺参态:链接未带 merchantId 只是入口参数不完整,不发请求、不冒充「店不存在」 -->
    <view
      v-if="model.mainState === 'missing-param'"
      class="shop-detail__missing"
      data-state="missing-param"
    >
      <view class="shop-detail__missing-icon">!</view>
      <text class="shop-detail__missing-title" data-field="missing-param-title">{{
        missingParamTitle
      }}</text>
      <text class="shop-detail__missing-desc">{{ missingParamDesc }}</text>
      <button class="shop-detail__missing-action" @click="handleGoShops">
        {{ missingParamActionText }}
      </button>
    </view>

    <!-- 专用「店不存在」态:不渲染档案字段、不给重试(不可恢复,只提供返回) -->
    <view
      v-else-if="model.mainState === 'not-found'"
      class="shop-detail__not-found"
      data-state="not-found"
    >
      <view class="shop-detail__not-found-icon">!</view>
      <text class="shop-detail__not-found-title">{{ notFoundTitle }}</text>
      <text class="shop-detail__not-found-desc">{{ notFoundDesc }}</text>
      <button class="shop-detail__action" @click="handleGoShops">{{ emptyActionText }}</button>
    </view>

    <template v-else>
      <!-- 主信息区:加载 / 空 / 错误 / 就绪四态走 DataState;不存在态在上面单独表达 -->
      <view class="shop-detail__section">
        <DataState
          :state="model.mainDataState"
          :error-kind="model.errorKind"
          :empty-title="emptyTitle"
          :empty-description="emptyDescription"
          :empty-action-text="emptyActionText"
          :on-empty-action="handleGoShops"
          :on-retry="handleRetryMain"
        >
          <view v-if="model.archive" class="archive" data-state="archive">
            <view class="archive__head">
              <view class="archive__avatar">店</view>
              <view class="archive__title-group">
                <text class="archive__name">{{ model.archive.name }}</text>
                <text class="archive__meta">
                  {{ model.archive.category }} · 信用分 {{ model.archive.creditScoreText }}
                </text>
              </view>
            </view>
            <text class="archive__id">店铺编号 {{ model.archive.merchantId }}</text>

            <!-- 脱敏态:只依据契约 realNameStatus / desensitized;标记缺省时注明未经判定 -->
            <view class="archive__masking" data-field="masking" :data-masking-state="model.archive.masking.state">
              <text
                v-if="model.archive.masking.realNameStatusText"
                class="archive__line"
                data-field="real-name-status"
              >
                商户实名状态：{{ model.archive.masking.realNameStatusText }}
              </text>
              <text
                v-if="model.archive.masking.noteText"
                class="archive__line archive__line--masked"
                data-field="masking-note"
              >
                {{ model.archive.masking.noteText }}
              </text>
            </view>

            <view class="archive__block">
              <text class="archive__block-title">证照</text>
              <text class="archive__line">营业执照：{{ model.archive.licenseNo || '—' }}</text>
              <text class="archive__line">有效期至：{{ model.archive.licenseValidTo || '—' }}</text>
            </view>

            <view class="archive__rates">
              <view class="archive__rate">
                <text class="archive__rate-value">{{ model.archive.complaintRateText }}</text>
                <text class="archive__rate-label">投诉率</text>
              </view>
              <view class="archive__rate">
                <text class="archive__rate-value">{{ model.archive.reviewRateText }}</text>
                <text class="archive__rate-label">好评率</text>
              </view>
              <view class="archive__rate">
                <text class="archive__rate-value">{{ model.archive.creditScoreText }}</text>
                <text class="archive__rate-label">信用分</text>
              </view>
            </view>

            <view class="archive__block">
              <text class="archive__block-title">处罚记录</text>
              <text
                v-if="model.archive.punishments.length === 0"
                class="archive__line archive__line--muted"
              >
                暂无处罚记录
              </text>
              <text
                v-for="(item, index) in model.archive.punishments"
                :key="'punishment-' + index"
                class="archive__line"
              >
                {{ item }}
              </text>
            </view>

            <view class="archive__block">
              <text class="archive__block-title">抽检结果</text>
              <text
                v-if="model.archive.inspections.length === 0"
                class="archive__line archive__line--muted"
              >
                暂无抽检记录
              </text>
              <text
                v-for="(item, index) in model.archive.inspections"
                :key="'inspection-' + index"
                class="archive__line"
              >
                {{ item }}
              </text>
            </view>

            <view v-if="model.archive.anomalyTags.length" class="archive__tags">
              <text
                v-for="(tag, index) in model.archive.anomalyTags"
                :key="'tag-' + index"
                class="archive__tag"
              >
                {{ tag }}
              </text>
            </view>

            <view v-if="model.commitmentText || model.ageGateText" class="archive__block">
              <text v-if="model.commitmentText" class="archive__line">{{
                model.commitmentText
              }}</text>
              <text v-if="model.ageGateText" class="archive__line">{{ model.ageGateText }}</text>
            </view>
          </view>
        </DataState>
        <text
          v-if="model.mainState === 'error' && model.errorMessage"
          class="shop-detail__error-message"
        >
          {{ model.errorMessage }}
        </text>
      </view>

      <!-- 价目表区:独立请求、独立四态;任何一态都不回退上面的档案区 -->
      <view
        v-if="model.mainState === 'ready'"
        class="shop-detail__section shop-detail__price"
        data-state="price"
      >
        <text class="shop-detail__section-title">价目表</text>
        <DataState
          :state="model.priceState"
          :error-kind="model.priceErrorKind"
          :empty-title="priceEmptyTitle"
          :empty-description="priceEmptyDescription"
          empty-action-text="刷新价目表"
          :on-empty-action="handleRetryPrice"
          :on-retry="handleRetryPrice"
        >
          <view class="price-list">
            <view
              v-for="(item, index) in model.priceItems"
              :key="item.name + '-' + index"
              class="price-item"
            >
              <view class="price-item__main">
                <text class="price-item__name">{{ item.name }}</text>
                <text v-if="item.spec" class="price-item__spec">{{ item.spec }}</text>
              </view>
              <text class="price-item__price">{{ item.priceText }}</text>
            </view>
            <text v-if="model.priceVersionText" class="price-list__version">
              {{ model.priceVersionText }}
            </text>
          </view>
        </DataState>
        <text
          v-if="model.priceState === 'error' && model.priceErrorMessage"
          class="shop-detail__error-message"
        >
          {{ model.priceErrorMessage }}
        </text>
      </view>
    </template>
  </view>
</template>

<script setup lang="ts">
/**
 * 一店一档的展示层(纯展示):只读页面模型、只抛动作,不取数、不改状态。
 * 逻辑全在 `detail.ts` / `use-shop-detail.ts`,本文件仅装配(R8)。
 *
 * 口径 P-20:溯源/后厨入口按前端固定路由拼接、不做本人视图分叉;小程序路由表当前
 * 没有这两页(`pages.json` / `router` 只读),故这里不渲染死链入口(详见 detail.ts 末尾)。
 */
import DataState from '../../components/states/DataState.vue'
import type { ShopDetailModel } from './detail'
import {
  SHOP_EMPTY_ACTION_TEXT,
  SHOP_EMPTY_DESCRIPTION,
  SHOP_EMPTY_TITLE,
  SHOP_MISSING_PARAM_ACTION_TEXT,
  SHOP_MISSING_PARAM_DESC,
  SHOP_MISSING_PARAM_TITLE,
  SHOP_NOT_FOUND_DESC,
  SHOP_NOT_FOUND_TITLE,
  SHOP_PRICE_EMPTY_DESCRIPTION,
  SHOP_PRICE_EMPTY_TITLE,
} from './detail'

defineProps<{ model: ShopDetailModel }>()
const emit = defineEmits<{
  goShops: []
  retryMain: []
  retryPrice: []
}>()

const notFoundTitle = SHOP_NOT_FOUND_TITLE
const notFoundDesc = SHOP_NOT_FOUND_DESC
const missingParamTitle = SHOP_MISSING_PARAM_TITLE
const missingParamDesc = SHOP_MISSING_PARAM_DESC
const missingParamActionText = SHOP_MISSING_PARAM_ACTION_TEXT
const emptyActionText = SHOP_EMPTY_ACTION_TEXT
/** 空档案态用本页专有文案:不沿用 `DataState` 的通用默认(D6,不出现「换个筛选条件」) */
const emptyTitle = SHOP_EMPTY_TITLE
const emptyDescription = SHOP_EMPTY_DESCRIPTION
/** 价目表空态同样显式传参:本页没有筛选控件,不得沿用「换个筛选条件」的默认文案(D6) */
const priceEmptyTitle = SHOP_PRICE_EMPTY_TITLE
const priceEmptyDescription = SHOP_PRICE_EMPTY_DESCRIPTION

const handleGoShops = (): void => emit('goShops')
const handleRetryMain = (): void => emit('retryMain')
const handleRetryPrice = (): void => emit('retryPrice')
</script>

<style scoped>
.shop-detail {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding: 32rpx;
  background: #f5f6f8;
}

.shop-detail__section {
  display: flex;
  flex-direction: column;
}

.shop-detail__section + .shop-detail__section {
  margin-top: 24rpx;
}

.shop-detail__section-title {
  padding: 8rpx 0 16rpx;
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}

.shop-detail__missing {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 80rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.shop-detail__missing-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 96rpx;
  height: 96rpx;
  font-size: 40rpx;
  color: #1a73e8;
  background: #e8f0fe;
  border-radius: 50%;
}

.shop-detail__missing-title {
  margin-top: 32rpx;
  font-size: 36rpx;
  font-weight: 600;
  color: #1f2937;
}

.shop-detail__missing-desc {
  margin-top: 16rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
  text-align: center;
}

.shop-detail__missing-action {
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

.shop-detail__missing-action::after {
  border: 0;
}

.shop-detail__not-found {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 80rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.shop-detail__not-found-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 96rpx;
  height: 96rpx;
  font-size: 40rpx;
  color: #b26a00;
  background: #fff4e0;
  border-radius: 50%;
}

.shop-detail__not-found-title {
  margin-top: 32rpx;
  font-size: 36rpx;
  font-weight: 600;
  color: #1f2937;
}

.shop-detail__not-found-desc {
  margin-top: 16rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
  text-align: center;
}

.shop-detail__action {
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

.shop-detail__action::after {
  border: 0;
}

.shop-detail__error-message {
  margin-top: 16rpx;
  font-size: 24rpx;
  line-height: 1.6;
  color: #6b7280;
  text-align: center;
}

.archive {
  box-sizing: border-box;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.archive__head {
  display: flex;
  align-items: center;
}

.archive__avatar {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 96rpx;
  height: 96rpx;
  font-size: 32rpx;
  color: #ffffff;
  background: #1a73e8;
  border-radius: 20rpx;
  flex-shrink: 0;
}

.archive__title-group {
  flex: 1;
  margin-left: 24rpx;
}

.archive__name {
  font-size: 36rpx;
  font-weight: 600;
  color: #1f2937;
}

.archive__meta {
  display: block;
  margin-top: 8rpx;
  font-size: 26rpx;
  color: #6b7280;
}

.archive__id {
  display: block;
  margin-top: 16rpx;
  font-size: 24rpx;
  color: #9ca3af;
}

.archive__block {
  margin-top: 28rpx;
  padding-top: 24rpx;
  border-top: 1rpx solid #eef1f5;
}

.archive__block-title {
  display: block;
  margin-bottom: 12rpx;
  font-size: 28rpx;
  font-weight: 600;
  color: #374151;
}

.archive__line {
  display: block;
  font-size: 26rpx;
  line-height: 1.7;
  color: #4b5563;
  word-break: break-all;
}

.archive__line--muted {
  color: #9ca3af;
}

.archive__masking {
  margin-top: 16rpx;
  padding: 16rpx 20rpx;
  background: #f7f8fa;
  border-radius: 12rpx;
}

.archive__line--masked {
  font-size: 24rpx;
  color: #b26a00;
}

.archive__rates {
  display: flex;
  justify-content: space-between;
  margin-top: 28rpx;
  padding: 24rpx 0;
  border-top: 1rpx solid #eef1f5;
  border-bottom: 1rpx solid #eef1f5;
}

.archive__rate {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
}

.archive__rate-value {
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}

.archive__rate-label {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #6b7280;
}

.archive__tags {
  display: flex;
  flex-wrap: wrap;
  margin-top: 24rpx;
}

.archive__tag {
  margin: 0 12rpx 12rpx 0;
  padding: 4rpx 16rpx;
  font-size: 22rpx;
  color: #b26a00;
  background: #fff4e0;
  border-radius: 8rpx;
}

.price-list {
  box-sizing: border-box;
  padding: 24rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.price-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 0;
  border-bottom: 1rpx solid #eef1f5;
}

.price-item__main {
  display: flex;
  flex: 1;
  flex-direction: column;
  margin-right: 24rpx;
}

.price-item__name {
  font-size: 28rpx;
  color: #1f2937;
}

.price-item__spec {
  margin-top: 4rpx;
  font-size: 22rpx;
  color: #9ca3af;
}

.price-item__price {
  font-size: 28rpx;
  font-weight: 600;
  color: #d93025;
}

.price-list__version {
  display: block;
  margin-top: 16rpx;
  font-size: 22rpx;
  color: #9ca3af;
  text-align: right;
}
</style>
