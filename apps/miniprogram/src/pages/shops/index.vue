<template>
  <view class="shops-page">
    <view class="shops-page__head">
      <text class="shops-page__title">找好店</text>
      <text class="shops-page__hint">按信用分从高到低</text>
    </view>

    <!--
      筛选控件只用契约里的三个筛选参数:keyword / category / minScore
      (services/cred/docs/openapi.yaml:92-114)。契约没有排序、距离、位置入参,
      本页不提供「排序」「附近」等控件(口径 P-18)。
    -->
    <view class="shops-page__filters">
      <input
        v-model="keywordDraft"
        class="shops-page__input"
        type="text"
        placeholder="商户名 / 商品关键词"
        :maxlength="SHOPS_TEXT_MAX_LENGTH"
        confirm-type="search"
      />
      <input
        v-model="categoryDraft"
        class="shops-page__input"
        type="text"
        placeholder="品类（如：餐饮）"
        :maxlength="SHOPS_TEXT_MAX_LENGTH"
      />
      <input
        v-model="minScoreDraft"
        class="shops-page__input"
        type="number"
        placeholder="最低信用分（0-100）"
      />
      <!--
        非法最低信用分就地提示(spec「非法信用分就地提示」/ BUG-005):
        文案来自状态机的 `minScoreError`,此时本次筛选被拦下、列表保持原状。
      -->
      <text
        v-if="minScoreError !== ''"
        class="shops-page__field-error"
        data-role="min-score-error"
      >
        {{ minScoreError }}
      </text>
      <button class="shops-page__apply" @click="handleApply">筛选</button>
    </view>

    <ShopsList
      :state="status"
      :items="items"
      :error-kind="errorKind"
      :error-message="errorMessage"
      :permission-reason="permissionReason"
      :has-more="hasMore"
      :loading-more="loadingMore"
      :load-more-error="loadMoreError"
      :on-empty-action="handleClearFilters"
      :on-retry="retry"
      :on-load-more="loadMore"
      :on-retry-load-more="retryLoadMore"
      :on-select="openMerchantDetail"
    />
  </view>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import ShopsList from './ShopsList.vue'
import { openMerchantDetail } from './detail-nav'
import { fetchMerchantsPage } from './merchants'
import { SHOPS_TEXT_MAX_LENGTH } from './params'
import { createShopsPage } from './shops-page'
import { usePageGuard } from '../_shell/use-page-guard'
import { PAGE_PATHS } from '../../router'

usePageGuard(PAGE_PATHS.shops)

// 页面只做装配:取数、归一、四态、分页全在 shops-page.ts / params.ts(R8)
const {
  items,
  status,
  errorKind,
  errorMessage,
  permissionReason,
  hasMore,
  loadingMore,
  minScoreError,
  loadMoreError,
  load,
  loadMore,
  retryLoadMore,
  applyFilters,
  clearFilters,
  retry,
} = createShopsPage({ fetchPage: fetchMerchantsPage })

// 输入框草稿:点「筛选」时才应用,避免每敲一个字符就发一次请求
const keywordDraft = ref('')
const categoryDraft = ref('')
const minScoreDraft = ref('')

const handleApply = (): void => {
  void applyFilters({
    keyword: keywordDraft.value,
    category: categoryDraft.value,
    minScore: minScoreDraft.value,
  })
}

// 空结果页的「清除筛选」:既要复位请求参数,也要把输入框里的草稿清掉
const handleClearFilters = (): void => {
  keywordDraft.value = ''
  categoryDraft.value = ''
  minScoreDraft.value = ''
  void clearFilters()
}

onMounted(() => {
  void load()
})
</script>

<style scoped>
.shops-page {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
  padding: 32rpx;
  background: #f5f7fa;
}

.shops-page__head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
}

.shops-page__title {
  font-size: 40rpx;
  font-weight: 700;
  color: #1f2937;
}

.shops-page__hint {
  font-size: 24rpx;
  color: #8c96a5;
}

.shops-page__filters {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  padding: 24rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.shops-page__input {
  box-sizing: border-box;
  height: 72rpx;
  padding: 0 24rpx;
  font-size: 28rpx;
  color: #1f2937;
  background: #f5f7fa;
  border-radius: 16rpx;
}

.shops-page__apply {
  margin-top: 8rpx;
  height: 72rpx;
  line-height: 72rpx;
  font-size: 28rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 36rpx;
}

/* 非法最低信用分的就地提示:紧贴输入框下方,不顶掉列表 */
.shops-page__field-error {
  margin-top: -4rpx;
  padding: 0 8rpx;
  font-size: 24rpx;
  line-height: 1.6;
  color: #d93025;
}

.shops-page__apply::after {
  border: 0;
}
</style>
