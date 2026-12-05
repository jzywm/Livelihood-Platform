<template>
  <SeckillBody
    :model="model"
    @retry-list="retryList"
    @retry-detail="retryDetail"
    @select-activity="selectActivity"
    @purchase="purchase"
    @receiver-input="setReceiver"
  />
</template>

<script setup lang="ts">
/**
 * P-11 秒杀会场页装配(任务 3.1;R8:逻辑在 `.ts`,`.vue` 只装配)。
 *
 * 本文件只做四件事:
 * 1. 装登录守卫(任务 1.5 的统一入口);
 * 2. 建状态机(`use-seckill.ts`),`onLoad` 解析一次 query(`actId`)并装载;
 * 3. 把小程序页面生命周期接到状态机的 `onShow` / `onHide` / `onUnload`
 *    (隐藏即停轮询与倒计时,回前台恢复);
 * 4. 把 model 与动作(重试 / 切活动 / 抢购 / 收货信息录入)交给 `seckill-body.vue` 渲染。
 *    收货信息的取值、校验与本地留存复用 P-12 的 `../order/receiver`,本页只转接事件。
 *
 * 页面不直接发请求、不自己算倒计时、不自己判售罄(见 R8 / R15)。
 */
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import SeckillBody from './seckill-body.vue'
import { createSeckillController } from './use-seckill'
import { usePageGuard } from '../_shell/use-page-guard'
import { PAGE_PATHS } from '../../router'

usePageGuard(PAGE_PATHS.seckill)

const controller = createSeckillController()
const { model, retryList, retryDetail, selectActivity, purchase, setReceiver } = controller

onLoad((query?: Record<string, unknown>) => {
  // 只在 onLoad 解析一次 query;页内重试走 retryList / retryDetail,不重复解析
  void controller.load(query ?? {})
})
onShow(() => controller.onShow())
onHide(() => controller.onHide())
onUnload(() => controller.onUnload())
</script>
