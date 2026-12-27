<template>
  <view class="logistics-page">
    <LogisticsView :controller="controller" @back="goBack" />
  </view>
</template>

<script setup lang="ts">
/**
 * P-09 实时物流页入口(任务 3.3 / 3.4 / 3.5)。
 *
 * 职责只有三件:装登录守卫、建状态机、把小程序页面生命周期接到状态机的
 * `onShow` / `onHide` / `onUnload`(显示启轮询、隐藏停、卸载清)。
 * 进入时的一次历史轨迹拉取由状态机的 `onShow` 触发(`ensureHistory`),轮询只追加;
 * 取数与断流 / 送达语义在 `use-logistics.ts`,渲染装配在 `LogisticsView.vue`(R8)。
 *
 * query 名 `orderId` 与 `src/router/routes.ts` 的 P-09 注册项一致,是契约路径参数名;
 * 页面内不二次改名。缺参时状态机不发请求(轨迹也不拉),只呈现缺参面板。
 */
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import { PAGE_PATHS } from '../../router'
import { tryRuntime } from '../../runtime/uni'
import { usePageGuard } from '../_shell/use-page-guard'
import LogisticsView from './LogisticsView.vue'
import { readOrderId } from './logistics-data'
import { createLogisticsController } from './use-logistics'

usePageGuard(PAGE_PATHS.logistics)

const controller = createLogisticsController()

onLoad((query?: Record<string, unknown>) => {
  controller.load(readOrderId(query ?? {}))
})

onShow(() => controller.onShow())
onHide(() => controller.onHide())
onUnload(() => controller.onUnload())

/** 小程序运行时的 `uni.navigateBack`(jsdom 下单测没有 `uni`,按可选读) */
interface MiniProgramRuntime {
  navigateBack?: (options?: { delta?: number }) => unknown
}

/** 缺参态的返回动作:页面栈为空时留在当前页,不跳错页 */
const goBack = (): void => {
  const navigateBack = tryRuntime<MiniProgramRuntime>('pages/logistics/index.vue')?.navigateBack
  if (navigateBack === undefined) return
  try {
    navigateBack({ delta: 1 })
  } catch {
    // 页面栈已空:保持当前页,由用户自行从入口返回
  }
}
</script>

<style scoped>
.logistics-page {
  min-height: 100vh;
  background: #f5f6f8;
}
</style>
