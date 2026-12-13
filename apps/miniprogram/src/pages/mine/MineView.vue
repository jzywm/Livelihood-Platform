<template>
  <view class="mine">
    <!-- ⓪ 页面入口(纯导航,不依赖下面三个数据区的加载态)
         - 我的订单(P-13,spec「从我的进入订单」);
         - 经营端证照上传(P-08,可选页):仅经营侧角色渲染,非经营角色不出现入口 -->
    <view class="mine__section">
      <view class="mine__entries">
        <view class="mine__entry" data-entry="orders" @click="openOrders">
          <view class="mine__entry-main">
            <text class="mine__entry-title">我的订单</text>
            <text class="mine__entry-desc">按状态筛选 · 取消订单 · 确认收货 · 查看物流</text>
          </view>
          <text class="mine__entry-arrow">›</text>
        </view>

        <view
          v-if="controller.identity.merchantEntryVisible"
          class="mine__entry"
          data-entry="merchant-ocr"
          @click="openMerchantOcr"
        >
          <view class="mine__entry-main">
            <text class="mine__entry-title">证照上传</text>
            <text class="mine__entry-desc">经营端：营业执照等证照自动识别与核对</text>
          </view>
          <text class="mine__entry-arrow">›</text>
        </view>
      </view>
    </view>

    <!-- ① 我的信用分:得分构成 + 扣分明细(只读本人,口径 P-24) -->
    <view class="mine__section">
      <view class="mine__section-head">
        <text class="mine__section-title">我的信用分</text>
        <text class="mine__section-hint">仅本人可见</text>
      </view>
      <DataState
        :state="controller.score.status"
        :error-kind="controller.score.errorKind"
        :permission-reason="controller.score.message"
        :on-retry="reloadScore"
      >
        <!-- 404 + 3006「无信用档案」是合法空态:说明获取方式,不给重试按钮(ruling / 设计 D6) -->
        <view
          v-if="controller.score.archiveMissing"
          class="mine__card mine__archive-empty"
          data-region="score-empty"
        >
          <text class="mine__archive-empty-title">暂无信用档案</text>
          <text class="mine__archive-empty-desc">
            完成实名认证并产生交易或服务记录后，系统会为您建立信用档案。
          </text>
        </view>

        <view v-else class="mine__card" data-region="score">
          <view class="mine__score-head">
            <text class="mine__score-value">{{ controller.score.data?.scoreText }}</text>
            <text class="mine__score-meta">
              {{ controller.score.data?.subjectTypeLabel }} · 更新于
              {{ controller.score.data?.updatedAtText }}
            </text>
          </view>

          <text class="mine__sub-title">得分构成</text>
          <view class="mine__dims">
            <view
              v-for="dim in controller.score.data?.dims ?? []"
              :key="dim.name"
              class="mine__dim"
            >
              <text class="mine__dim-name">{{ dim.name }}</text>
              <text class="mine__dim-weight">{{ dim.weightText }}</text>
              <text class="mine__dim-score">{{ dim.scoreText }}</text>
            </view>
          </view>

          <text class="mine__sub-title">扣分明细</text>
          <view
            v-if="(controller.score.data?.deductions.length ?? 0) === 0"
            class="mine__empty-inline"
            data-region="deductions-empty"
          >
            <text class="mine__empty-text">暂无扣分</text>
          </view>
          <view v-else class="mine__deductions" data-region="deductions">
            <view
              v-for="(item, index) in controller.score.data?.deductions ?? []"
              :key="`${item.reason}-${index}`"
              class="mine__deduction"
            >
              <view class="mine__deduction-head">
                <text class="mine__deduction-reason">{{ item.reason }}</text>
                <text class="mine__deduction-points">{{ item.pointsText }}</text>
              </view>
              <text class="mine__deduction-meta">{{ item.metaText }}</text>
            </view>
          </view>
        </view>
      </DataState>
      <text v-if="controller.score.status === 'error'" class="mine__hint">
        {{ controller.score.message }}
      </text>
    </view>

    <!-- ② 记账簿汇总:入 / 出 / 分类合计(契约 WalletSummary) -->
    <view class="mine__section">
      <text class="mine__section-title">记账汇总</text>
      <DataState
        :state="controller.summary.status"
        :error-kind="controller.summary.errorKind"
        :permission-reason="controller.summary.message"
        :on-retry="reloadSummary"
      >
        <view class="mine__card" data-region="summary">
          <view class="mine__summary">
            <view class="mine__summary-item">
              <text class="mine__summary-label">累计入账</text>
              <text class="mine__summary-value mine__summary-value--in">
                {{ controller.summary.data?.totalIn }}
              </text>
            </view>
            <view class="mine__summary-item">
              <text class="mine__summary-label">累计出账</text>
              <text class="mine__summary-value mine__summary-value--out">
                {{ controller.summary.data?.totalOut }}
              </text>
            </view>
          </view>

          <text class="mine__sub-title">分类合计</text>
          <view
            v-if="(controller.summary.data?.byType.length ?? 0) === 0"
            class="mine__empty-inline"
            data-region="summary-empty"
          >
            <text class="mine__empty-text">暂无分类合计</text>
          </view>
          <view v-else class="mine__summary-types" data-region="summary-types">
            <view
              v-for="row in controller.summary.data?.byType ?? []"
              :key="`${row.type ?? 'UNKNOWN'}-${row.label}`"
              class="mine__summary-row"
            >
              <text class="mine__summary-type">{{ row.label }}</text>
              <text class="mine__summary-count">{{ row.countText }}</text>
              <text class="mine__summary-amount">{{ row.amount }}</text>
            </view>
          </view>
        </view>
      </DataState>
      <text v-if="controller.summary.status === 'error'" class="mine__hint">
        {{ controller.summary.message }}
      </text>
    </view>

    <!-- ③ 钱包流水:同一个月度只走同一条分页 path,切月只换 query -->
    <view class="mine__section">
      <view class="mine__section-head">
        <text class="mine__section-title">钱包流水</text>
        <text class="mine__section-hint">按月查询 · 翻页加载</text>
      </view>
      <view class="mine__months">
        <view
          v-for="option in controller.monthOptions"
          :key="option.value"
          class="mine__month"
          :class="{ 'mine__month--active': option.value === controller.flows.month }"
          :data-month="option.value"
          @click="selectMonth(option.value)"
        >
          <text class="mine__month-text">{{ option.label }}</text>
        </view>
      </view>

      <DataState
        :state="flowsState"
        :error-kind="controller.flows.errorKind"
        :permission-reason="controller.flows.message"
        :data-region="flowsState === 'empty' ? 'flows-empty' : undefined"
        empty-title="暂无记录"
        :empty-description="`${controller.flows.month} 没有流水`"
        :on-empty-action="reloadFlows"
        :on-retry="reloadFlows"
      >
        <view class="mine__flows" data-region="flows-list">
          <view
            v-for="flow in controller.flows.items"
            :key="flow.flowId"
            class="mine__flow"
            :data-flow-id="flow.flowId"
          >
            <view class="mine__flow-head">
              <text class="mine__flow-type">{{ flow.typeLabel }}</text>
              <text
                class="mine__flow-amount"
                :class="
                  flow.direction === 'IN'
                    ? 'mine__flow-amount--in'
                    : 'mine__flow-amount--out'
                "
              >
                {{ flow.amount }}
              </text>
            </view>
            <view class="mine__flow-meta">
              <text class="mine__flow-time">{{ flow.occurredAtText }}</text>
              <text class="mine__flow-tag">{{ flow.directionLabel }}</text>
              <text class="mine__flow-tag">{{ flow.statusLabel }}</text>
            </view>
          </view>

          <button
            v-if="controller.flows.hasMore"
            class="mine__more"
            :disabled="controller.flows.loadingMore"
            @click="loadMore"
          >
            {{ controller.flows.loadingMore ? '加载中…' : '加载更多' }}
          </button>
          <text v-else class="mine__no-more">没有更多了</text>
          <text v-if="controller.flows.loadMoreError !== ''" class="mine__hint">
            {{ controller.flows.loadMoreError }}
          </text>
        </view>
      </DataState>
      <text v-if="controller.flows.status === 'error'" class="mine__hint">
        {{ controller.flows.message }}
      </text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 「我的」页装配层(任务 2.6;R8:`.vue` 只做装配)。
 *
 * 本组件不取数、不拼错误文案:
 * - 三个数据区的取数与状态机在 `use-mine.ts`;
 * - 契约字段与格式化在 `mine-data.ts`;
 * - 四态由 `DataState.vue` 渲染,本文件只把 `status` / `errorKind` / `message` 传下去。
 *
 * 为什么「暂无记录」「暂无扣分」:扣分/分类合计是卡片内的局部空行,仍由本页渲染;
 * 流水区的「暂无记录」是**整个数据区的空态**,改由 `DataState` 的空态承担,文案经
 * `emptyTitle` / `emptyDesc` 传参(complete-miniprogram-consumer 7.3),不再写进 `ready` 插槽。
 */
import { computed } from 'vue'
import DataState from '../../components/states/DataState.vue'
import type { MineController } from './use-mine'

const props = defineProps<{ controller: MineController }>()

/**
 * 流水区的四态:控制器把「就绪但零行」当 ready,这里折算成 DataState 的 `empty`。
 * 折算只改显示态,不改控制器的 `status`(分页、切月都仍按 ready 处理)。
 */
const flowsState = computed<'empty' | MineController['flows']['status']>(() =>
  props.controller.flows.status === 'ready' && props.controller.flows.items.length === 0
    ? 'empty'
    : props.controller.flows.status,
)

/** 订单入口只做导航:落点与 URL 生成都在 `use-mine.ts`,本文件不拼路径 */
const openOrders = (): void => {
  props.controller.openOrderList()
}

/** 经营端证照入口:可见性由控制器的角色判据决定,非经营角色这里不会被渲染 */
const openMerchantOcr = (): void => {
  props.controller.openMerchantOcr()
}

const reloadScore = (): void => {
  void props.controller.reloadScore()
}

const reloadSummary = (): void => {
  void props.controller.reloadSummary()
}

const reloadFlows = (): void => {
  void props.controller.reloadFlows()
}

const selectMonth = (month: string): void => {
  void props.controller.selectMonth(month)
}

const loadMore = (): void => {
  void props.controller.loadMore()
}
</script>

<style scoped>
.mine {
  display: flex;
  flex-direction: column;
  gap: 40rpx;
  padding: 32rpx 24rpx 64rpx;
}

.mine__section {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.mine__section-head {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
}

.mine__entries {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.mine__entry {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  padding: 28rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.mine__entry-main {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.mine__entry-title {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.mine__entry-desc {
  font-size: 22rpx;
  color: #8c96a5;
}

.mine__entry-arrow {
  font-size: 36rpx;
  color: #b0b8c4;
}

.mine__section-title {
  font-size: 34rpx;
  font-weight: 600;
  color: #1f2937;
}

.mine__section-hint {
  font-size: 24rpx;
  color: #8c96a5;
}

.mine__card {
  box-sizing: border-box;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

/* 无信用档案空态:只说明情况与获取方式,不提供重试按钮(BUG-007) */
.mine__archive-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16rpx;
  padding: 64rpx 40rpx;
}

.mine__archive-empty-title {
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}

.mine__archive-empty-desc {
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
  text-align: center;
}

.mine__score-head {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  gap: 16rpx;
}

.mine__score-value {
  font-size: 72rpx;
  font-weight: 700;
  color: #1a73e8;
}

.mine__score-meta {
  font-size: 24rpx;
  color: #8c96a5;
}

.mine__sub-title {
  display: block;
  margin-top: 24rpx;
  font-size: 28rpx;
  font-weight: 600;
  color: #374151;
}

.mine__dims {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  margin-top: 16rpx;
}

.mine__dim {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  font-size: 26rpx;
  color: #4b5563;
}

.mine__dim-name {
  flex: 1;
}

.mine__dim-weight {
  width: 160rpx;
  color: #8c96a5;
}

.mine__dim-score {
  width: 100rpx;
  text-align: right;
  font-weight: 600;
  color: #1f2937;
}

.mine__deductions {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  margin-top: 16rpx;
}

.mine__deduction {
  padding: 16rpx;
  background: #f7f8fa;
  border-radius: 16rpx;
}

.mine__deduction-head {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
}

.mine__deduction-reason {
  font-size: 26rpx;
  color: #1f2937;
}

.mine__deduction-points {
  font-size: 26rpx;
  font-weight: 600;
  color: #d93025;
}

.mine__deduction-meta {
  display: block;
  margin-top: 8rpx;
  font-size: 22rpx;
  color: #8c96a5;
}

.mine__summary {
  display: flex;
  flex-direction: row;
  gap: 24rpx;
}

.mine__summary-item {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 24rpx;
  background: #f7f8fa;
  border-radius: 16rpx;
}

.mine__summary-label {
  font-size: 24rpx;
  color: #8c96a5;
}

.mine__summary-value {
  font-size: 40rpx;
  font-weight: 600;
}

.mine__summary-value--in {
  color: #0f9d58;
}

.mine__summary-value--out {
  color: #d93025;
}

.mine__summary-types {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  margin-top: 16rpx;
}

.mine__summary-row {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  font-size: 26rpx;
  color: #4b5563;
}

.mine__summary-type {
  flex: 1;
}

.mine__summary-count {
  width: 140rpx;
  color: #8c96a5;
}

.mine__summary-amount {
  width: 180rpx;
  text-align: right;
  font-weight: 600;
  color: #1f2937;
}

.mine__months {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 12rpx;
}

.mine__month {
  padding: 8rpx 24rpx;
  border-radius: 28rpx;
  background: #eef1f5;
}

.mine__month--active {
  background: #1a73e8;
}

.mine__month-text {
  font-size: 24rpx;
  color: #4b5563;
}

.mine__month--active .mine__month-text {
  color: #ffffff;
}

.mine__flows {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.mine__flow {
  box-sizing: border-box;
  padding: 24rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.mine__flow-head {
  display: flex;
  flex-direction: row;
  align-items: baseline;
  justify-content: space-between;
}

.mine__flow-type {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.mine__flow-amount {
  font-size: 36rpx;
  font-weight: 700;
}

.mine__flow-amount--in {
  color: #0f9d58;
}

.mine__flow-amount--out {
  color: #d93025;
}

.mine__flow-meta {
  display: flex;
  flex-direction: row;
  gap: 16rpx;
  margin-top: 8rpx;
  font-size: 22rpx;
  color: #8c96a5;
}

.mine__empty-inline {
  display: flex;
  justify-content: center;
  margin-top: 16rpx;
  padding: 24rpx;
  background: #f7f8fa;
  border-radius: 16rpx;
}

.mine__empty-text {
  font-size: 28rpx;
  color: #6b7280;
}

.mine__more {
  margin-top: 16rpx;
  padding: 0 40rpx;
  height: 64rpx;
  line-height: 64rpx;
  font-size: 26rpx;
  color: #ffffff;
  background: #1a73e8;
  border-radius: 32rpx;
}

.mine__more::after {
  border: 0;
}

.mine__more[disabled] {
  background: #a9b4c4;
}

.mine__no-more {
  display: block;
  padding: 16rpx 0;
  text-align: center;
  font-size: 24rpx;
  color: #b0b8c4;
}

.mine__hint {
  display: block;
  padding: 0 8rpx;
  font-size: 24rpx;
  color: #d93025;
}
</style>
