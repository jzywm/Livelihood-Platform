<template>
  <!--
    筛选控件(任务 2.5)。
    控件集合由契约参数唯一决定:`listType` / `type` / `category` 三组,各组的取值域
    来自 `params.ts` 里对契约枚举的映射。这里不出现「本周」「附近」「排队」「分流」一类
    契约外入口(口径 P-14 / P-19),新增第四组即等于新增契约外筛选,单测会拦下。
  -->
  <view class="rankings-filters">
    <view class="rankings-filters__group" data-param="listType">
      <text class="rankings-filters__label">榜单</text>
      <view class="rankings-filters__options">
        <button
          v-for="option in LIST_TYPE_OPTIONS"
          :key="option.value"
          class="rankings-filters__chip"
          :class="{ 'rankings-filters__chip--active': option.value === listType }"
          :data-value="option.value"
          :aria-pressed="option.value === listType"
          @click="selectListType(option.value)"
        >
          {{ option.label }}
        </button>
      </view>
    </view>

    <view class="rankings-filters__group" data-param="type">
      <text class="rankings-filters__label">主体类型</text>
      <view class="rankings-filters__options">
        <button
          v-for="option in SUBJECT_TYPE_OPTIONS"
          :key="option.value"
          class="rankings-filters__chip"
          :class="{ 'rankings-filters__chip--active': option.value === subjectType }"
          :data-value="option.value"
          :aria-pressed="option.value === subjectType"
          @click="selectSubjectType(option.value)"
        >
          {{ option.label }}
        </button>
      </view>
    </view>

    <view class="rankings-filters__group" data-param="category">
      <text class="rankings-filters__label">品类</text>
      <!--
        口径 P-21:契约无品类枚举与字典接口,按自由文本原样透传,不做本地码表校验。
        BUG-004:契约 `category` 的 `maxLength` 是 50;控件用 `maxlength` 先限制,
        并在超长时就地提示、停止提交,不把超长值原样作为筛选条件发请求。
      -->
      <view class="rankings-filters__category">
        <input
          class="rankings-filters__input"
          :value="draft"
          placeholder="输入品类（可选）"
          :maxlength="CATEGORY_MAX_LENGTH"
          confirm-type="search"
          @input="onDraftInput"
          @confirm="commitCategory"
          @blur="commitCategory"
        />
        <text v-if="categoryHint" class="rankings-filters__hint">{{ categoryHint }}</text>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * P-05 筛选控件(R8:纯展示,不取数、不持有页面状态)。
 *
 * - 选项列表、中文名与「哪三个参数」全部来自 `params.ts`(契约枚举的映射),
 *   组件本身不硬编码取值,也不再造第二份枚举;
 * - 只发三种事件给页面:切榜单 / 切主体类型 / 改品类,由页面控制器统一回第 1 页取数。
 */

import { ref, watch } from 'vue'
import {
  CATEGORY_MAX_LENGTH,
  CATEGORY_TOO_LONG_HINT,
  LIST_TYPE_OPTIONS,
  SUBJECT_TYPE_OPTIONS,
  isCategoryOverlong,
} from './params'
import type { RedBlackListType, ScoreSubjectType } from './params'

const props = defineProps<{
  readonly listType: RedBlackListType
  readonly subjectType: ScoreSubjectType
  readonly category?: string
}>()

const emit = defineEmits<{
  (event: 'select-list-type', value: RedBlackListType): void
  (event: 'select-type', value: ScoreSubjectType): void
  (event: 'change-category', value: string): void
}>()

const selectListType = (value: RedBlackListType): void => {
  emit('select-list-type', value)
}

const selectSubjectType = (value: ScoreSubjectType): void => {
  emit('select-type', value)
}

/**
 * 品类输入框只在「确认 / 失焦」时提交,不在每次按键时发请求;
 * 输入过程中先写本地草稿,页面状态不会被逐字改写。
 *
 * 两个事件是**同一个提交入口**(BUG-003):确认后紧跟着的失焦不再重复提交。
 * 去重按「值比对」——草稿(去首尾空白后)与上次已提交值相同即不发第二次;
 * 不用时间窗去抖,用户改了值再确认仍会正常发一条。
 */
const draft = ref(props.category ?? '')
/** 上一次已提交的品类(去首尾空白);同值不重复提交(BUG-003) */
const lastSubmitted = ref((props.category ?? '').trim())
/** 超长就地提示;空串即无提示(BUG-004) */
const categoryHint = ref('')

watch(
  () => props.category,
  (value) => {
    draft.value = value ?? ''
    lastSubmitted.value = (value ?? '').trim()
    categoryHint.value = ''
  },
)

/** 小程序 `input` 事件取 `event.detail.value`,H5 取 `event.target.value`,两处都收 */
const onDraftInput = (event: {
  readonly detail?: { readonly value?: string }
  readonly target?: { readonly value?: string }
}): void => {
  draft.value = event.detail?.value ?? event.target?.value ?? ''
  categoryHint.value = isCategoryOverlong(draft.value) ? CATEGORY_TOO_LONG_HINT : ''
}

/** 单一提交入口:`confirm` 与 `blur` 都走这里(BUG-003 / BUG-004) */
const commitCategory = (): void => {
  if (isCategoryOverlong(draft.value)) {
    // 超长不提交:保留用户输入并就地提示,列表维持原状,绝不按超长值取数
    categoryHint.value = CATEGORY_TOO_LONG_HINT
    return
  }
  const value = draft.value.trim()
  if (value === lastSubmitted.value) return
  lastSubmitted.value = value
  categoryHint.value = ''
  emit('change-category', draft.value)
}
</script>

<style scoped>
.rankings-filters {
  display: flex;
  flex-direction: column;
  gap: 20rpx;
  padding: 24rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.rankings-filters__group {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 20rpx;
}

.rankings-filters__label {
  flex-shrink: 0;
  width: 120rpx;
  font-size: 26rpx;
  color: #6b7280;
}

.rankings-filters__options {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 16rpx;
}

.rankings-filters__chip {
  margin: 0;
  padding: 0 24rpx;
  height: 56rpx;
  line-height: 56rpx;
  font-size: 26rpx;
  color: #1f2937;
  background: #f3f5f8;
  border: 0;
  border-radius: 28rpx;
}

.rankings-filters__chip::after {
  border: 0;
}

.rankings-filters__chip--active {
  color: #ffffff;
  background: #1a73e8;
}

.rankings-filters__category {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.rankings-filters__hint {
  font-size: 22rpx;
  line-height: 1.4;
  color: #d93025;
}

.rankings-filters__input {
  width: 100%;
  height: 62rpx;
  padding: 0 20rpx;
  font-size: 26rpx;
  color: #1f2937;
  background: #f7f8fa;
  border-radius: 12rpx;
}
</style>
