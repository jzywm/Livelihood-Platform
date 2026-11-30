<template>
  <view class="page-shell">
    <view class="page-shell__badge">
      <text class="page-shell__id">{{ pageId }}</text>
      <text class="page-shell__kind">{{ tab ? '常驻 tab' : '页面栈' }}</text>
    </view>
    <text class="page-shell__title">{{ title }}</text>
    <text class="page-shell__route">{{ route }}</text>
    <text class="page-shell__note">{{ note }}</text>
  </view>
</template>

<script setup>
/**
 * 页面壳(任务 1.5):只声明「这是哪一页、路径是什么、由哪个任务补内容」。
 * 页面 UI 与业务行为归 2.x / 3.x,本组不放任何取数与交互。
 */
defineProps({
  pageId: { type: String, required: true },
  title: { type: String, required: true },
  route: { type: String, required: true },
  note: { type: String, default: '' },
  tab: { type: Boolean, default: false },
})
</script>

<style>
.page-shell {
  display: flex;
  flex-direction: column;
  padding: 48rpx 40rpx;
  gap: 16rpx;
}
.page-shell__badge {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
}
.page-shell__id {
  font-size: 24rpx;
  color: #666;
}
.page-shell__kind {
  font-size: 24rpx;
  color: #2f6fed;
}
.page-shell__title {
  font-size: 44rpx;
  font-weight: bold;
}
.page-shell__route {
  font-size: 24rpx;
  color: #888;
}
.page-shell__note {
  margin-top: 8rpx;
  font-size: 26rpx;
  color: #444;
}
</style>
