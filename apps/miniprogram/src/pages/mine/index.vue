<template>
  <view class="mine-page">
    <MineView :controller="controller" />
  </view>
</template>

<script setup lang="ts">
/**
 * 「我的」页入口(任务 2.6 / P-06)。
 *
 * 职责只有三件:装登录守卫、建状态机、首屏触发一次三区加载;
 * 取数逻辑在 `mine-data.ts` / `use-mine.ts`,渲染装配在 `MineView.vue`(R8)。
 */
import { onMounted } from 'vue'
import MineView from './MineView.vue'
import { createMineController } from './use-mine'
import { usePageGuard } from '../_shell/use-page-guard'
import { PAGE_PATHS } from '../../router'

usePageGuard(PAGE_PATHS.mine)

const controller = createMineController()

onMounted(() => {
  void controller.loadAll()
})
</script>

<style scoped>
.mine-page {
  min-height: 100vh;
  background: #f5f6f8;
}
</style>
