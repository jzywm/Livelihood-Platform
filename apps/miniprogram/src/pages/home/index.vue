<template>
  <view class="home-page">
    <HomeBoard
      :account="accountView"
      :red-black="redBlackView"
      :recommend="recommendView"
      :entries="QUICK_ENTRIES"
      :goods-entries="PRODUCT_ENTRIES"
      :on-retry-account="account.load"
      :on-retry-red-black="redBlack.load"
      :on-retry-recommend="recommend.load"
      :on-complete-profile="openProfileGuide"
      :on-open-rankings="openRankingsBoard"
      @select="openQuickEntry"
      @select-merchant="openMerchantDetail"
    />
  </view>
</template>

<script setup lang="ts">
/**
 * P-02 首页装配层(spec「首页内容面」;父 agent R8)。
 *
 * 本文件只做三件事:
 * 1. 装登录守卫(任务 1.5 的统一入口);
 * 2. 创建三个独立数据区并在 `onLoad` 各自装载、各自重试(逻辑见 `home-data.ts`);
 * 3. 把 4 个快捷入口 + 「商品与秒杀」2 个入口(任务 4.4)与两区快照交给 `HomeBoard.vue`,
 *    摘要条目点击接 `detail-nav.ts` 的 P-04 跳转(任务 4.1)。
 *
 * 页面不出现「今日提醒」卡片,也不设替代数据源(design D7);两组入口常量都来自
 * `quick-entries.ts`,与两个接口的装载状态完全解耦。
 */
import { computed } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import HomeBoard from './HomeBoard.vue'
import { usePageGuard } from '../_shell/use-page-guard'
import { PAGE_PATHS } from '../../router'
import { createHomeSections, loadHomeSections, toRecommendView, toSectionView } from './home-data'
import {
  PRODUCT_ENTRIES,
  QUICK_ENTRIES,
  openProfileGuide,
  openQuickEntry,
  openRankingsBoard,
} from './quick-entries'
import { openMerchantDetail } from './detail-nav'

usePageGuard(PAGE_PATHS.home)

const sections = createHomeSections()
const { account, redBlack, recommend } = sections

/** 两区快照分别计算:一个区变化不会触发另一个区的重渲染语义 */
const accountView = computed(() => toSectionView(account))
const redBlackView = computed(() => toSectionView(redBlack))
const recommendView = computed(() => toRecommendView(recommend))

onLoad(() => {
  void loadHomeSections(sections)
})
</script>
