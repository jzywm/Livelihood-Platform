<template>
  <view class="rankings">
    <view class="rankings__header">
      <text class="rankings__title">红黑榜</text>
      <text class="rankings__subtitle">按主体类型与红黑分类公示，榜单每日定时刷新</text>
    </view>

    <!-- 筛选控件:三组即契约的三个筛选参数(listType / type / category),无第四组 -->
    <RankingsFilters
      :list-type="listType"
      :subject-type="subjectType"
      :category="category"
      @select-list-type="onSelectListType"
      @select-type="onSelectType"
      @change-category="onChangeCategory"
    />

    <DataState
      :state="state"
      :error-kind="errorKind"
      :permission-reason="permissionReason"
      :empty-action-text="emptyActionText"
      :on-empty-action="emptyAction"
      :on-retry="retry"
    >
      <view class="rankings__summary">共 {{ total }} 条</view>

      <view class="rankings__list">
        <view v-for="item in items" :key="item.subjectId" class="rankings__item">
          <view class="rankings__item-head">
            <text class="rankings__item-name">{{ item.name }}</text>
            <text class="rankings__item-badge">{{ LIST_TYPE_LABELS[item.listType] }}</text>
          </view>
          <view class="rankings__item-meta">
            <text class="rankings__item-type">{{ SUBJECT_TYPE_LABELS[item.subjectType] }}</text>
            <text class="rankings__item-score">{{ item.score }} 分</text>
          </view>
          <text v-if="item.reason" class="rankings__item-reason">{{ item.reason }}</text>
          <text v-if="item.updatedAt" class="rankings__item-updated">
            更新于 {{ formatUpdatedAt(item.updatedAt) }}
          </text>
        </view>
      </view>

      <view class="rankings__pager">
        <button class="rankings__pager-btn" :disabled="!canPrev" @click="goToPage(page - 1)">
          上一页
        </button>
        <text class="rankings__pager-info">{{ page }} / {{ totalPages }}</text>
        <button class="rankings__pager-btn" :disabled="!canNext" @click="goToPage(page + 1)">
          下一页
        </button>
      </view>
    </DataState>
  </view>
</template>

<script setup lang="ts">
/**
 * P-05 红黑榜页(任务 2.5)。
 *
 * 本文件只做装配(R8):筛选项交给 `RankingsFilters.vue`,四态交给 `DataState.vue`,
 * 参数归一 / 取数 / 状态机全在 `params.ts`、`data.ts`、`page-state.ts`;
 * 错误文案只来自 `describeRequestError`(见 `page-state.ts`),本页不写第二份。
 *
 * 口径 P-14:页面不提供「本周 / 时间段」筛选入口,请求也不带时间窗参数。
 * 口径 P-19:契约没有排队人数 / 等待时长 / 降权分流字段,页面不展示这类标签。
 */

import { onLoad } from '@dcloudio/uni-app'
import DataState from '../../components/states/DataState.vue'
import { PAGE_PATHS } from '../../router'
import { usePageGuard } from '../_shell/use-page-guard'
import RankingsFilters from './RankingsFilters.vue'
import { LIST_TYPE_LABELS, SUBJECT_TYPE_LABELS } from './params'
import type { RedBlackListType, ScoreSubjectType } from './params'
import { createRankingsController, formatUpdatedAt } from './page-state'

usePageGuard(PAGE_PATHS.rankings)

const controller = createRankingsController()
const {
  state,
  errorKind,
  permissionReason,
  emptyActionText,
  emptyAction,
  retry,
  items,
  total,
  listType,
  subjectType,
  category,
  page,
  totalPages,
  canPrev,
  canNext,
  goToPage,
  switchListType,
  selectSubjectType,
  setCategory,
} = controller

/** 直接打开 / 切换 tab 时由 `onLoad` 带入 query;非法值在 `start()` 内回退默认且不报错 */
onLoad((raw?: Record<string, unknown>) => {
  void controller.start(raw ?? {})
})

const onSelectListType = (value: RedBlackListType): void => {
  void switchListType(value)
}

const onSelectType = (value: ScoreSubjectType): void => {
  void selectSubjectType(value)
}

const onChangeCategory = (value: string): void => {
  void setCategory(value)
}
</script>

<style scoped>
.rankings {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
  padding: 32rpx;
}

.rankings__header {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.rankings__title {
  font-size: 44rpx;
  font-weight: 700;
  color: #111827;
}

.rankings__subtitle {
  font-size: 24rpx;
  color: #6b7280;
}

.rankings__summary {
  margin-bottom: 16rpx;
  font-size: 24rpx;
  color: #6b7280;
}

.rankings__list {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
}

.rankings__item {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
  padding: 28rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.rankings__item-head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.rankings__item-name {
  font-size: 32rpx;
  font-weight: 600;
  color: #111827;
}

.rankings__item-badge {
  padding: 4rpx 16rpx;
  font-size: 22rpx;
  color: #b42318;
  background: #fdecea;
  border-radius: 20rpx;
}

.rankings__item-meta {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 24rpx;
}

.rankings__item-type {
  font-size: 24rpx;
  color: #6b7280;
}

.rankings__item-score {
  font-size: 28rpx;
  font-weight: 600;
  color: #1a73e8;
}

.rankings__item-reason {
  font-size: 24rpx;
  color: #374151;
}

.rankings__item-updated {
  font-size: 22rpx;
  color: #9ca3af;
}

.rankings__pager {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 24rpx;
  margin-top: 24rpx;
}

.rankings__pager-btn {
  margin: 0;
  padding: 0 32rpx;
  height: 64rpx;
  line-height: 64rpx;
  font-size: 26rpx;
  color: #1a73e8;
  background: #eef4ff;
  border: 0;
  border-radius: 32rpx;
}

.rankings__pager-btn::after {
  border: 0;
}

.rankings__pager-btn[disabled] {
  color: #b6bcc6;
  background: #f3f5f8;
}

.rankings__pager-info {
  font-size: 24rpx;
  color: #6b7280;
}
</style>
