<template>
  <view class="review-page">
    <ReviewView :controller="controller" @back="goBack" />
  </view>
</template>

<script setup lang="ts">
/**
 * P-14 评价页入口(任务 3.4)。
 *
 * 职责只有三件:装登录守卫、建状态机、把 `onLoad` 的 query 交给状态机;
 * 取数与「仅已收货可进入」的判定在 `use-review.ts`,渲染装配在 `ReviewView.vue`(R8)。
 *
 * query 名 `orderId` 与 `src/router/routes.ts` 的 P-14 注册项一致,是契约路径参数名;
 * 页面内不二次改名。缺参或订单非已收货时,控制器直接落拒绝态(不开表单、不发提交请求)。
 */
import { onLoad } from '@dcloudio/uni-app'
import { PAGE_PATHS } from '../../router'
import { tryRuntime } from '../../runtime/uni'
import { usePageGuard } from '../_shell/use-page-guard'
import ReviewView from './ReviewView.vue'
import { createReviewController } from './use-review'

usePageGuard(PAGE_PATHS.review)

const controller = createReviewController()

onLoad((query?: Record<string, unknown>) => {
  void controller.load(query ?? {})
})

/** 小程序运行时的 `uni.navigateBack`(jsdom 下单测没有 `uni`,按可选读) */
interface MiniProgramRuntime {
  navigateBack?: (options?: { delta?: number }) => unknown
}

/** 拒绝态的返回动作:页面栈为空时留在原页,不跳错页 */
const goBack = (): void => {
  const navigateBack = tryRuntime<MiniProgramRuntime>('pages/review/index.vue')?.navigateBack
  if (navigateBack === undefined) return
  try {
    navigateBack({ delta: 1 })
  } catch {
    // 页面栈已空:保持当前页,由用户自行从入口返回
  }
}
</script>

<style scoped>
.review-page {
  min-height: 100vh;
  background: #f5f6f8;
}
</style>
