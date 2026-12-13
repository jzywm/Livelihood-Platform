<template>
  <view class="order-page">
    <view class="order-page__header">
      <view class="order-page__title-row">
        <text class="order-page__title">我的订单</text>
        <!-- 演示标注:只有本页确有 operation 走演示通道时才渲染(P-13 已转真接口 → 恒不渲染) -->
        <DemoBadge v-if="demoEnabled" />
      </view>
      <text class="order-page__subtitle">
        按状态筛选与分页 · 待付款可取消 · 已发货可确认收货
      </text>
    </view>

    <!-- 状态筛选:值即契约 `OrderStatus`,`ALL` 时请求不带 status -->
    <view class="order-filters" data-region="filters">
      <view
        v-for="filter in filters"
        :key="filter.value"
        class="order-filter"
        :class="{ 'order-filter--active': filter.value === status }"
        :data-status="filter.value"
        @click="onSelectStatus(filter.value)"
      >
        <text class="order-filter__text">{{ filter.label }}</text>
      </view>
    </view>

    <DataState
      :state="state"
      :error-kind="errorKind"
      :permission-reason="permissionReason"
      empty-action-text="刷新订单"
      :on-empty-action="onReload"
      :on-retry="onReload"
    >
      <view class="order-summary" data-region="summary">共 {{ total }} 条</view>

      <view class="order-list" data-region="list">
        <view
          v-for="row in items"
          :key="row.orderId"
          class="order-card"
          :data-order-id="row.orderId"
        >
          <view class="order-card__head">
            <text class="order-card__name">{{ row.itemName }}</text>
            <text class="order-card__status" :data-order-status="row.status">
              {{ row.statusLabel }}
            </text>
          </view>

          <view class="order-card__meta">
            <text class="order-card__meta-item">订单号 {{ row.orderId }}</text>
            <text class="order-card__meta-item">{{ row.counterpartName }}</text>
            <text class="order-card__meta-item">{{ row.createdAtText }}</text>
          </view>

          <view class="order-card__amount">
            <text class="order-card__amount-label">合计</text>
            <text class="order-card__amount-value" data-field="total-amount">
              {{ row.totalAmountText }}
            </text>
          </view>

          <!-- 可用操作说明同样由状态派生;不把「不能做什么」留到点击后再报错 -->
          <text class="order-card__hint" data-field="status-hint">{{ row.statusHint }}</text>

          <view class="order-card__actions">
            <button
              class="order-card__action"
              data-action="cancel"
              :disabled="!row.actions.cancel.enabled || isPending(row.orderId, 'cancel')"
              @click="onCancel(row.orderId)"
            >
              {{ row.actions.cancel.label }}
            </button>
            <button
              class="order-card__action"
              data-action="accept"
              :disabled="!row.actions.accept.enabled || isPending(row.orderId, 'accept')"
              @click="onAccept(row.orderId)"
            >
              {{ row.actions.accept.label }}
            </button>
            <!-- 不可评价时:按钮 disabled,不是点击后弹错(spec「状态决定入口可点性」) -->
            <button
              class="order-card__action"
              data-action="review"
              :disabled="!row.actions.review.enabled"
              @click="onReview(row.orderId)"
            >
              {{ row.actions.review.label }}
            </button>
            <button
              class="order-card__detail"
              data-action="detail"
              @click="onToggleDetail(row.orderId)"
            >
              {{ detailOrderId === row.orderId ? '收起详情' : '查看详情' }}
            </button>
          </view>

          <!-- 订单详情与状态时间轴:本页内展开,不新增路由 -->
          <view
            v-if="detailOrderId === row.orderId"
            class="order-detail"
            data-region="detail"
          >
            <DataState
              :state="detailState"
              :error-kind="detailErrorKind"
              :permission-reason="detailMessage"
              empty-title="订单详情暂不可用"
              empty-description="服务端未返回该订单的详情，可重新加载"
              empty-action-text="重新加载"
              :on-empty-action="onRetryDetail"
              :on-retry="onRetryDetail"
            >
              <view v-if="detail !== null" data-region="detail-body">
                <view class="order-detail__row">
                  <text class="order-detail__label">商品</text>
                  <text class="order-detail__value">{{ detail.itemName }}</text>
                </view>
                <view class="order-detail__row">
                  <text class="order-detail__label">买方</text>
                  <text class="order-detail__value">{{ detail.buyerName }}</text>
                </view>
                <view class="order-detail__row">
                  <text class="order-detail__label">卖方</text>
                  <text class="order-detail__value">{{ detail.sellerName }}</text>
                </view>
                <view class="order-detail__row">
                  <text class="order-detail__label">数量</text>
                  <text class="order-detail__value">{{ detail.qtyText }}</text>
                </view>
                <view class="order-detail__row">
                  <text class="order-detail__label">金额</text>
                  <text class="order-detail__value">{{ detail.totalAmountText }}</text>
                </view>
                <view v-if="detail.feeRateText !== null" class="order-detail__row">
                  <text class="order-detail__label">费用</text>
                  <text class="order-detail__value">{{ detail.feeRateText }}</text>
                </view>
                <view class="order-detail__row">
                  <text class="order-detail__label">状态</text>
                  <text class="order-detail__value">{{ detail.statusLabel }}</text>
                </view>
                <view class="order-detail__row">
                  <text class="order-detail__label">下单时间</text>
                  <text class="order-detail__value">{{ detail.createdAtText }}</text>
                </view>
                <view v-if="detail.shippedAtText !== null" class="order-detail__row">
                  <text class="order-detail__label">发货时间</text>
                  <text class="order-detail__value">{{ detail.shippedAtText }}</text>
                </view>
                <view v-if="detail.acceptedAtText !== null" class="order-detail__row">
                  <text class="order-detail__label">验收时间</text>
                  <text class="order-detail__value">{{ detail.acceptedAtText }}</text>
                </view>

                <!-- 物流入口(P-09):可配送且订单详情回显了 deliveryOrderId 才可点;
                     缺号 / 取详情失败置灰并提示,不可点时点击不跳转、不弹错 -->
                <view class="order-detail__actions" data-region="detail-actions">
                  <button
                    class="order-card__action"
                    data-action="logistics"
                    :disabled="!logisticsEnabled"
                    @click="onOpenLogistics"
                  >
                    {{ detail.actions.logistics.label }}
                  </button>
                  <text
                    v-if="!logisticsEnabled"
                    class="order-detail__action-hint"
                    data-field="logistics-hint"
                  >
                    {{ logisticsHint }}
                  </text>
                </view>

                <view v-if="detail.escrow !== null" class="order-detail__block" data-region="escrow">
                  <text class="order-detail__block-title">货款托管</text>
                  <view class="order-detail__row">
                    <text class="order-detail__label">托管单号</text>
                    <text class="order-detail__value">{{ detail.escrow.escrowId }}</text>
                  </view>
                  <view class="order-detail__row">
                    <text class="order-detail__label">托管状态</text>
                    <text class="order-detail__value">{{ detail.escrow.statusLabel }}</text>
                  </view>
                  <view class="order-detail__row">
                    <text class="order-detail__label">托管金额</text>
                    <text class="order-detail__value">{{ detail.escrow.amountText }}</text>
                  </view>
                  <view v-if="detail.escrow.channelOrderNo !== null" class="order-detail__row">
                    <text class="order-detail__label">通道交易号</text>
                    <text class="order-detail__value">{{ detail.escrow.channelOrderNo }}</text>
                  </view>
                </view>

                <view v-if="detail.split !== null" class="order-detail__block" data-region="split">
                  <text class="order-detail__block-title">分账</text>
                  <view class="order-detail__row">
                    <text class="order-detail__label">分账单号</text>
                    <text class="order-detail__value">{{ detail.split.splitId }}</text>
                  </view>
                  <view class="order-detail__row">
                    <text class="order-detail__label">卖方货款</text>
                    <text class="order-detail__value">{{ detail.split.goodsAmountText }}</text>
                  </view>
                  <view class="order-detail__row">
                    <text class="order-detail__label">服务费</text>
                    <text class="order-detail__value">{{ detail.split.feeAmountText }}</text>
                  </view>
                  <view class="order-detail__row">
                    <text class="order-detail__label">分账状态</text>
                    <text class="order-detail__value">{{ detail.split.statusLabel }}</text>
                  </view>
                </view>
              </view>

              <view class="order-timeline" data-region="timeline">
                <text class="order-timeline__title">状态时间轴</text>
                <text
                  v-if="timeline.length === 0"
                  class="order-timeline__empty"
                  data-region="timeline-empty"
                >
                  {{ timelineMessage }}
                </text>
                <view
                  v-for="event in timeline"
                  :key="event.eventId"
                  class="order-timeline__item"
                  :data-event-status="event.status"
                >
                  <view class="order-timeline__head">
                    <text class="order-timeline__status">{{ event.statusLabel }}</text>
                    <text class="order-timeline__time">{{ event.occurredAtText }}</text>
                  </view>
                  <text class="order-timeline__actor">{{ event.actorRoleLabel }}</text>
                  <text v-if="event.note !== null" class="order-timeline__note">
                    {{ event.note }}
                  </text>
                </view>
              </view>
            </DataState>
            <text
              v-if="detailState === 'error' || detailState === 'forbidden'"
              class="order-page__hint"
              data-region="detail-error"
            >
              {{ detailMessage }}
            </text>
          </view>
        </view>
      </view>

      <button
        v-if="hasMore"
        class="order-more"
        data-action="load-more"
        :disabled="loadingMore"
        @click="onLoadMore"
      >
        {{ loadingMore ? '加载中…' : '加载更多' }}
      </button>
      <text v-else-if="items.length > 0" class="order-no-more">没有更多了</text>
      <text v-if="loadMoreError !== ''" class="order-page__hint" data-region="load-more-error">
        {{ loadMoreError }}
      </text>
    </DataState>

    <text v-if="state === 'error' || state === 'forbidden'" class="order-page__hint">
      {{ permissionReason }}
    </text>
    <text v-if="actionError !== ''" class="order-page__hint" data-region="action-error">
      {{ actionError }}
    </text>
  </view>
</template>

<script setup lang="ts">
/**
 * P-13 我的订单页面装配(任务 3.3;R8:`.vue` 只做装配)。
 *
 * - 取数 / 分页 / 写操作 / 详情与时间轴的状态机全在 `list-controller.ts`;
 * - 契约字段 → 展示视图、可点性矩阵、时间轴排序在 `list-data.ts`;
 * - 四态交给 `DataState.vue`,错误文案只在控制器里取 `describeRequestError`;
 * - 演示标注由「本页是否有 operation 走演示通道」驱动(`DemoBadge.vue`;P-13 已转真接口,
 *   故整端开关打开时也不渲染,与 P-11 / P-14 同一判据)。
 */
import { onLoad } from '@dcloudio/uni-app'
import DataState from '../../components/states/DataState.vue'
import DemoBadge from '../../components/demo/DemoBadge.vue'
import { PAGE_PATHS } from '../../router'
import { usePageGuard } from '../_shell/use-page-guard'
import { createOrderListController } from './list-controller'
import type { OrderStatusFilter } from './list-data'

usePageGuard(PAGE_PATHS.orderList)

const {
  status,
  filters,
  items,
  total,
  hasMore,
  loadingMore,
  loadMoreError,
  state,
  errorKind,
  permissionReason,
  detailOrderId,
  detailState,
  detail,
  detailErrorKind,
  detailMessage,
  timeline,
  timelineMessage,
  logisticsEnabled,
  logisticsHint,
  actionError,
  isPending,
  start,
  retry,
  selectStatus,
  loadMore,
  toggleDetail,
  retryDetail,
  cancel,
  accept,
  openReview,
  openLogistics,
  demoEnabled,
} = createOrderListController()

/** `onLoad` 带入 query(`status` / `page` / `pageSize`),非法值在控制器内回退默认 */
onLoad((raw?: Record<string, unknown>) => {
  void start(raw ?? {})
})

const onReload = (): void => {
  void retry()
}

const onSelectStatus = (next: OrderStatusFilter): void => {
  void selectStatus(next)
}

const onLoadMore = (): void => {
  void loadMore()
}

const onToggleDetail = (orderId: string): void => {
  void toggleDetail(orderId)
}

const onRetryDetail = (): void => {
  void retryDetail()
}

const onCancel = (orderId: string): void => {
  void cancel(orderId)
}

const onAccept = (orderId: string): void => {
  void accept(orderId)
}

const onReview = (orderId: string): void => {
  openReview(orderId)
}

/** 详情区物流入口:点击时先取订单详情拿 deliveryOrderId,URL 由控制器拼,本文件不拼 URL */
const onOpenLogistics = (): void => {
  void openLogistics()
}
</script>

<style scoped>
.order-page {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 24rpx;
  min-height: 100vh;
  padding: 32rpx 24rpx 64rpx;
  background: #f5f6f8;
}

.order-page__header {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.order-page__title-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
}

.order-page__title {
  font-size: 40rpx;
  font-weight: 700;
  color: #1f2937;
}

.order-page__subtitle {
  font-size: 24rpx;
  color: #8c96a5;
}

.order-filters {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 12rpx;
}

.order-filter {
  padding: 10rpx 24rpx;
  border-radius: 999rpx;
  background: #eef1f5;
}

.order-filter--active {
  background: #1a73e8;
}

.order-filter__text {
  font-size: 24rpx;
  color: #4b5563;
}

.order-filter--active .order-filter__text {
  color: #ffffff;
}

.order-summary {
  font-size: 24rpx;
  color: #8c96a5;
  margin-bottom: 12rpx;
}

.order-list {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.order-card {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  padding: 28rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.order-card__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}

.order-card__name {
  flex: 1;
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.order-card__status {
  font-size: 24rpx;
  color: #1a73e8;
}

.order-card__meta {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 8rpx 20rpx;
  font-size: 22rpx;
  color: #8c96a5;
}

.order-card__amount {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: 12rpx;
}

.order-card__amount-label {
  font-size: 24rpx;
  color: #6b7280;
}

.order-card__amount-value {
  font-size: 34rpx;
  font-weight: 700;
  color: #1f2937;
}

.order-card__hint {
  font-size: 22rpx;
  color: #b26a00;
}

.order-card__actions {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 16rpx;
  margin-top: 8rpx;
}

.order-card__action,
.order-card__detail {
  margin: 0;
  padding: 0 28rpx;
  height: 60rpx;
  line-height: 60rpx;
  font-size: 24rpx;
  color: #1a73e8;
  background: #eef4ff;
  border: 0;
  border-radius: 30rpx;
}

.order-card__detail {
  color: #4b5563;
  background: #eef1f5;
}

.order-card__action::after,
.order-card__detail::after {
  border: 0;
}

.order-card__action[disabled],
.order-card__detail[disabled] {
  color: #a9b4c4;
  background: #f2f4f7;
}

.order-detail {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  margin-top: 12rpx;
  padding: 24rpx;
  background: #f7f8fa;
  border-radius: 20rpx;
}

.order-detail__row {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  gap: 16rpx;
  padding: 6rpx 0;
  font-size: 24rpx;
}

.order-detail__label {
  color: #8c96a5;
}

.order-detail__value {
  flex: 1;
  text-align: right;
  color: #1f2937;
}

.order-detail__block {
  margin-top: 12rpx;
  padding-top: 12rpx;
  border-top: 1rpx solid #e5e8ee;
}

.order-detail__actions {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 16rpx;
  margin-top: 16rpx;
  padding-top: 16rpx;
  border-top: 1rpx solid #e5e8ee;
}

.order-detail__action-hint {
  font-size: 22rpx;
  color: #b26a00;
}

.order-detail__block-title {
  font-size: 26rpx;
  font-weight: 600;
  color: #374151;
}

.order-timeline {
  margin-top: 20rpx;
  padding-top: 16rpx;
  border-top: 1rpx solid #e5e8ee;
}

.order-timeline__title {
  display: block;
  font-size: 26rpx;
  font-weight: 600;
  color: #374151;
}

.order-timeline__empty {
  display: block;
  margin-top: 12rpx;
  font-size: 24rpx;
  color: #8c96a5;
}

.order-timeline__item {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  margin-top: 16rpx;
  padding-left: 20rpx;
  border-left: 3rpx solid #d6dce6;
}

.order-timeline__head {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  gap: 16rpx;
}

.order-timeline__status {
  font-size: 26rpx;
  font-weight: 600;
  color: #1f2937;
}

.order-timeline__time {
  font-size: 22rpx;
  color: #8c96a5;
}

.order-timeline__actor {
  font-size: 22rpx;
  color: #6b7280;
}

.order-timeline__note {
  font-size: 22rpx;
  color: #8c96a5;
}

.order-more {
  margin-top: 24rpx;
  padding: 0 48rpx;
  height: 72rpx;
  line-height: 72rpx;
  font-size: 26rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 36rpx;
}

.order-more::after {
  border: 0;
}

.order-more[disabled] {
  background: #a9b4c4;
}

.order-no-more {
  display: block;
  padding: 20rpx 0;
  text-align: center;
  font-size: 24rpx;
  color: #b0b8c4;
}

.order-page__hint {
  display: block;
  padding: 0 8rpx;
  font-size: 24rpx;
  color: #d93025;
}
</style>
