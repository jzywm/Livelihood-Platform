<template>
  <ShopDetailBody
    :model="model"
    @go-shops="goShops"
    @retry-main="retryMain"
    @retry-price="retryPrice"
  />
</template>

<script setup lang="ts">
/**
 * P-04 一店一档页面装配:守卫 + 一次 query 解析 + 取数控制器,展示交给 `detail-body.vue`。
 * 逻辑在 `detail.ts` / `use-shop-detail.ts`,本文件不写分态与取数(R8)。
 */
import { onLoad } from '@dcloudio/uni-app'
import { usePageGuard } from '../_shell/use-page-guard'
import { PAGE_PATHS } from '../../router'
import ShopDetailBody from './detail-body.vue'
import { useShopDetail } from './use-shop-detail'

usePageGuard(PAGE_PATHS.shopDetail)

const { model, load, retryMain, retryPrice, goShops } = useShopDetail()

const handleLoad = (query?: Record<string, unknown>): void => {
  // 只在这里触发一次主信息请求;页内重试走 retryMain,不重复解析 query
  void load(query)
}

onLoad(handleLoad)
</script>
