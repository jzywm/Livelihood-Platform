<template>
  <view class="item-list-page">
    <view class="item-list-page__head">
      <text class="item-list-page__title">商品列表</text>
      <text class="item-list-page__hint">起售价为最便宜规格价格</text>
    </view>
    <view class="item-list-page__filters">
      <button
        v-for="value in ITEM_CATEGORIES"
        :key="value"
        class="item-list-page__category"
        :data-category="value"
        :data-active="category === value ? 'true' : 'false'"
        @click="handleCategory(value)"
      >
        {{ value }}
      </button>
    </view>
    <text v-if="status === 'error' && errorMessage !== ''" data-role="error-message">
      {{ errorMessage }}
    </text>
    <DataState
      :state="status"
      :error-kind="errorKind"
      :permission-reason="permissionReason"
      empty-title="该品类暂无商品"
      empty-description="换个品类后再试"
      :on-retry="retry"
    >
      <view
        v-for="item in items"
        :key="item.itemId"
        class="item-card"
        :data-item-id="item.itemId"
        @click="openDetail(item.itemId)"
      >
        <text class="item-card__name">{{ item.name }}</text>
        <text class="item-card__price">¥{{ item.price }} / {{ item.unit ?? '' }}</text>
        <text class="item-card__credit">信用分 {{ item.creditScore }}</text>
        <text class="item-card__supplier">{{ item.supplierName ?? '' }}</text>
        <text class="item-card__trace" data-role="trace-note">溯源暂不可用</text>
      </view>
      <view v-if="loadMoreError !== ''" class="item-list-page__more-error">
        <text>{{ loadMoreError }}</text>
        <button :disabled="loadingMore" @click="retryLoadMore">重试</button>
      </view>
      <button
        v-else-if="hasMore"
        class="item-list-page__more"
        :disabled="loadingMore"
        @click="loadMore"
      >
        {{ loadingMore ? '加载中…' : '加载更多' }}
      </button>
    </DataState>
  </view>
</template>

<script setup lang="ts">
import { onMounted } from 'vue'
import { onReachBottom } from '@dcloudio/uni-app'
import DataState from '../../components/states/DataState.vue'
import { PAGE_PATHS } from '../../router'
import { usePageGuard } from '../_shell/use-page-guard'
import {
  ITEM_CATEGORIES,
  createItemListPage,
  fetchRecommendedPage,
  itemDetailUrl,
} from './list-page'
import type { ItemCategory } from './list-page'

usePageGuard(PAGE_PATHS.itemList)

const {
  category,
  items,
  status,
  errorKind,
  errorMessage,
  permissionReason,
  loadingMore,
  loadMoreError,
  hasMore,
  load,
  loadMore,
  retryLoadMore,
  retry,
  setCategory,
} = createItemListPage({ fetchPage: fetchRecommendedPage })

const handleCategory = (value: ItemCategory) => {
  void setCategory(value)
}

const openDetail = (itemId: string) => {
  uni.navigateTo({ url: itemDetailUrl(itemId) })
}

onMounted(() => {
  void load()
})
onReachBottom(() => {
  void loadMore()
})
</script>
