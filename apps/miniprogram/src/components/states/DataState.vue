<template>
  <view class="data-state" :data-state="state">
    <!-- 加载态：与最终卡片同构的骨架，避免加载完成时页面布局跳变 -->
    <view
      v-if="state === 'loading'"
      class="data-state__skeleton"
      aria-busy="true"
      aria-label="加载中"
    >
      <view class="data-state__skeleton-card">
        <view class="data-state__skeleton-head">
          <view class="data-state__skeleton-avatar" />
          <view class="data-state__skeleton-title-group">
            <view class="data-state__skeleton-line data-state__skeleton-line--title" />
            <view class="data-state__skeleton-line data-state__skeleton-line--meta" />
          </view>
        </view>
        <view class="data-state__skeleton-grid">
          <view v-for="n in 4" :key="n" class="data-state__skeleton-cell" />
        </view>
        <!-- 说明行区：行数与行高由共享变量决定，与最终卡片的说明文案占位同高 -->
        <view class="data-state__skeleton-desc">
          <view class="data-state__skeleton-line data-state__skeleton-line--desc" />
          <view class="data-state__skeleton-line data-state__skeleton-line--desc-short" />
        </view>
      </view>
    </view>

    <!-- 空态：必须附带引导动作，不能只显示「暂无数据」；标题与描述由页面显式传参，未传时用通用文案 -->
    <view v-else-if="state === 'empty'" class="data-state__panel data-state__panel--empty">
      <view class="data-state__icon data-state__icon--empty">空</view>
      <text class="data-state__title">{{ emptyTitle }}</text>
      <text class="data-state__desc">{{ resolvedEmptyDescription }}</text>
      <button class="data-state__action data-state__empty-action" @click="handleEmptyAction">
        {{ emptyActionText }}
      </button>
    </view>

    <!-- 错误态：区分网络错误与服务错误，并提供重试入口 -->
    <view v-else-if="state === 'error'" class="data-state__panel data-state__panel--error">
      <view class="data-state__icon data-state__icon--error">!</view>
      <text class="data-state__title">{{ errorTitle }}</text>
      <text class="data-state__desc">{{ errorDesc }}</text>
      <button class="data-state__action data-state__retry" @click="handleRetry">重新加载</button>
    </view>

    <!-- 无权限态：说明原因，不白屏、不静默跳转 -->
    <view v-else-if="state === 'forbidden'" class="data-state__panel data-state__panel--forbidden">
      <view class="data-state__icon data-state__icon--forbidden">权</view>
      <text class="data-state__title">暂无访问权限</text>
      <text class="data-state__desc">{{ permissionReason }}</text>
    </view>

    <!-- 就绪态：渲染页面提供的最终内容 -->
    <slot v-else />
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue'

type DataStateName = 'ready' | 'loading' | 'empty' | 'error' | 'forbidden'
type DataErrorKind = 'network' | 'service'

const props = withDefaults(
  defineProps<{
    state?: DataStateName
    errorKind?: DataErrorKind
    permissionReason?: string
    /**
     * 空态标题与描述：业务文案由调用方显式传入（complete-miniprogram-consumer 7.3，
     * fix-miniprogram-page-defects D6「文案按场景传入，不共用默认值」）。
     *
     * 此前空态标题固定为「暂无内容」，页面只能把真正的空态文案写进 `ready` 插槽里绕开，
     * 结果同一份「空」有两种实现。现在页面直接传文案，四态仍只有一个渲染点。
     *
     * 两个字段的默认值只为兼容既有调用点保留：未传时渲染结果与改造前逐字节一致。
     * 组件不按路由猜场景，也不替调用方决定文案；与筛选无关的场景 MUST 显式传参，
     * 不得沿用默认的「换个筛选条件或稍后再试」。
     */
    emptyTitle?: string
    /** 空态描述（本字段为推荐写法）；与兼容别名 `emptyDesc` 同时传入时以本字段为准 */
    emptyDescription?: string
    /**
     * @deprecated 空态描述的兼容别名，等价于 `emptyDescription`（旧调用点仍在用）。
     * 新代码用 `emptyDescription`；两者都不传时才回退默认文案。
     */
    emptyDesc?: string
    emptyActionText?: string
    onEmptyAction?: () => void
    onRetry?: () => void
  }>(),
  {
    state: 'ready',
    errorKind: 'network',
    permissionReason: '当前账号无权查看该内容，请联系管理员开通权限。',
    emptyTitle: '暂无内容',
    emptyDesc: '换个筛选条件或稍后再试',
    emptyActionText: '刷新看看',
  },
)

const errorTitle = computed(() =>
  props.errorKind === 'network' ? '网络连接失败' : '服务暂时不可用',
)

const errorDesc = computed(() =>
  props.errorKind === 'network' ? '请检查网络连接后重试' : '服务开小差了，请稍后重试',
)

/**
 * 空态描述取值顺序：`emptyDescription`（推荐） → `emptyDesc`（兼容别名） → 默认文案。
 * `emptyDesc` 的默认值负责兜底，所以两者都不传时仍是改造前的「换个筛选条件或稍后再试」。
 */
const resolvedEmptyDescription = computed(() => props.emptyDescription ?? props.emptyDesc)

function handleEmptyAction() {
  props.onEmptyAction?.()
}

function handleRetry() {
  props.onRetry?.()
}
</script>

<style scoped>
/*
 * 骨架与最终内容共享的一组行高变量（spec「加载态与最终内容同构」）。
 *
 * 骨架样式与演示页最终卡片（`src/pages/dev/states/index.vue` 的 `.shop-card`）只引用这组变量，
 * 不再各写字面量高度：两边的行结构一一对应（卡片内边距 / 头像 / 标题行 / 元信息行 /
 * 四宫格 / 说明行区），高度由同一份数值算出，而不是给骨架补一个固定像素。
 * 说明行区是唯一随视口变化的部分：手机视口（约 375）下演示文案折成 2 行，宽视口下只有 1 行，
 * 所以两侧都用 `--data-state-desc-lines` 预留行数（最终卡片用 min-height 撑到同一高度），
 * 文案不超过预留行数时加载态与就绪态同高。
 * 变量定义在 `.data-state` 上，插槽里的最终卡片经 CSS 变量继承拿到同一份数值。
 */
.data-state {
  width: 100%;
  --data-state-card-padding: 32rpx;
  --data-state-avatar-size: 96rpx;
  --data-state-title-line: 38rpx;
  --data-state-meta-line: 32rpx;
  --data-state-meta-gap: 8rpx;
  --data-state-grid-gap: 32rpx;
  --data-state-cell-size: 96rpx;
  --data-state-desc-gap: 24rpx;
  --data-state-desc-line: 38.4rpx;
  /* 说明行区预留行数：手机视口下演示文案为 2 行，骨架与最终卡片都按这个行数占位 */
  --data-state-desc-lines: 2;
}

/* 骨架与最终卡片使用同一套盒模型：圆角、内边距、行高一致 */
.data-state__skeleton-card {
  box-sizing: border-box;
  padding: var(--data-state-card-padding);
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.data-state__skeleton-head {
  display: flex;
  align-items: center;
}

.data-state__skeleton-avatar {
  width: var(--data-state-avatar-size);
  height: var(--data-state-avatar-size);
  border-radius: 20rpx;
  background: #eef1f5;
  flex-shrink: 0;
}

.data-state__skeleton-title-group {
  flex: 1;
  margin-left: 24rpx;
}

.data-state__skeleton-line {
  border-radius: 8rpx;
  background: #eef1f5;
}

.data-state__skeleton-line--title {
  width: 45%;
  height: var(--data-state-title-line);
}

.data-state__skeleton-line--meta {
  width: 65%;
  margin-top: var(--data-state-meta-gap);
  height: var(--data-state-meta-line);
}

.data-state__skeleton-grid {
  display: flex;
  justify-content: space-between;
  margin-top: var(--data-state-grid-gap);
}

.data-state__skeleton-cell {
  width: 23%;
  height: var(--data-state-cell-size);
  border-radius: 16rpx;
  background: #eef1f5;
}

/* 说明行区：总高 = 行高 × 预留行数，与 `.shop-card__desc` 的 min-height 同源 */
.data-state__skeleton-desc {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  margin-top: var(--data-state-desc-gap);
  height: calc(var(--data-state-desc-line) * var(--data-state-desc-lines));
}

.data-state__skeleton-line--desc {
  width: 100%;
  height: var(--data-state-desc-line);
}

.data-state__skeleton-line--desc-short {
  width: 65%;
  height: var(--data-state-desc-line);
}

.data-state__panel {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 80rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.data-state__icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 96rpx;
  height: 96rpx;
  border-radius: 50%;
  font-size: 32rpx;
}

.data-state__icon--empty {
  color: #8c96a5;
  background: #eef1f5;
}

.data-state__icon--error {
  color: #d93025;
  background: #fdecea;
}

.data-state__icon--forbidden {
  color: #b26a00;
  background: #fff4e0;
}

.data-state__title {
  margin-top: 32rpx;
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}

.data-state__desc {
  margin-top: 16rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
  text-align: center;
}

.data-state__action {
  margin-top: 40rpx;
  padding: 0 48rpx;
  height: 72rpx;
  line-height: 72rpx;
  font-size: 28rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 36rpx;
}

.data-state__action::after {
  border: 0;
}
</style>
