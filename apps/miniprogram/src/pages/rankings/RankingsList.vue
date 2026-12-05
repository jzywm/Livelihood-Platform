<template>
  <!-- 榜单条目:顺序即接口返回顺序,模板不重排 -->
  <view class="rankings__list">
    <view
      v-for="item in items"
      :key="item.subjectId"
      class="rankings__item"
      :class="{ 'rankings__item--static': !isClickable(item) }"
      :data-subject-id="item.subjectId"
      :data-clickable="isClickable(item) ? 'true' : 'false'"
      @click="handleSelect(item)"
    >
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
</template>

<script setup lang="ts">
/**
 * P-05 榜单条目列表(任务 4.1;R8:`.vue` 只装配)。
 *
 * 条目可点性由主体类型决定:`MERCHANT` 可进 P-04 一店一档,`PERSON` / `SUPPLIER` 没有对应页面,
 * 置为不可点(`data-clickable="false"`),点击不发起跳转也不弹错(spec「不可进入的入口不可点」)。
 * 跳转实现由页面注入(`onSelect`),本组件不拼 URL、不读运行时。
 */
import type { RedBlackItem } from './data'
import { merchantIdOf } from './detail-nav'
import { LIST_TYPE_LABELS, SUBJECT_TYPE_LABELS } from './params'
import { formatUpdatedAt } from './page-state'

const props = defineProps<{
  items: readonly RedBlackItem[]
  /** 条目点击:页面注入 `openRankingItem`(商户才跳 P-04) */
  onSelect?: (item: RedBlackItem) => void
}>()

/** 该条目是否有可进入的落点 */
const isClickable = (item: RedBlackItem): boolean => merchantIdOf(item) !== null

/** 点击:不可进入的条目直接返回,不触发任何跳转副作用 */
const handleSelect = (item: RedBlackItem): void => {
  if (!isClickable(item)) return
  props.onSelect?.(item)
}
</script>

<style scoped>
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

/* 不可进入的主体(人员 / 供应商)保持常规外观,只去掉可点暗示 */
.rankings__item--static {
  opacity: 0.72;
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
</style>