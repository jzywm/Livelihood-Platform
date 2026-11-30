<template>
  <DetailBody
    :model="model"
    @retry-main="retryMain"
    @retry-sku="retrySku"
    @retry-reviews="retryReviews"
    @select-sku="selectSku"
    @purchase="purchase"
    @go-home="goHome"
  />
</template>

<script setup lang="ts">
/**
 * P-10 商品详情页面装配:守卫 + 一次 query 解析 + 取数控制器,展示交给 `detail-body.vue`。
 *
 * query 来源(`onLoad`):`itemId` 取自 `src/router/routes.ts` 的 P-10 注册项,是契约路径参数;
 * `skuId` 可选,用于预选规格。缺 `itemId` 时 `useItemDetail` 直接落「缺少商品参数」态,
 * 不发请求、不白屏(R8:分态与取数逻辑不在 `.vue`)。
 */
import { onLoad } from '@dcloudio/uni-app'
import { PAGE_PATHS } from '../../router'
import { usePageGuard } from '../_shell/use-page-guard'
import DetailBody from './detail-body.vue'
import { useItemDetail } from './use-item-detail'

usePageGuard(PAGE_PATHS.itemDetail)

const { model, load, retryMain, retrySku, retryReviews, selectSku, purchase, goHome } =
  useItemDetail()

onLoad((query?: Record<string, unknown>) => {
  // 只在这里触发一次装载;页内重试走 retryMain / retrySku / retryReviews,不重复解析 query
  void load(query ?? {})
})
</script>
