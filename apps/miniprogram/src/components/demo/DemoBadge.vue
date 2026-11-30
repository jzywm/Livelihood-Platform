<template>
  <view class="demo-badge" data-demo="true">
    <text class="demo-badge__dot" aria-hidden="true">·</text>
    <text class="demo-badge__text">{{ text }}</text>
  </view>
</template>

<script setup lang="ts">
/**
 * 「演示数据」标注组件(任务 1.6；spec「契约导出的演示数据与标注」Scenario「演示数据在界面上可辨识」)。
 *
 * 用在依赖演示数据的数据块上(P-09 / P-11 抢购 / P-12 / P-13 / P-14)。默认文案固定为「演示数据」，
 * 因为 spec 要求界面上存在这四个字；`text` 只用于在文案前后补场景说明，**不得**用它把标注去掉。
 */
withDefaults(
  defineProps<{
    /** 标注文案；默认「演示数据」 */
    text?: string
  }>(),
  { text: '演示数据' },
)
</script>

<style scoped>
.demo-badge {
  display: inline-flex;
  align-items: center;
  gap: 4rpx;
  padding: 2rpx 12rpx;
  border: 1rpx solid #d48806;
  border-radius: 999rpx;
  background: #fffbe6;
  color: #ad6800;
  font-size: 22rpx;
  line-height: 1.5;
}

.demo-badge__dot {
  color: #d48806;
}

.demo-badge__text {
  white-space: nowrap;
}
</style>
