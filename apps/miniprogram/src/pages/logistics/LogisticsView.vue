<template>
  <view class="logistics">
    <!-- 缺参专用态:orderId 是契约路径参数,缺失时不发请求、不白屏、不猜订单 -->
    <view v-if="missingOrder" class="logistics__missing" data-state="missing-param">
      <view class="logistics__missing-icon">!</view>
      <text class="logistics__missing-title">缺少订单参数</text>
      <text class="logistics__missing-desc">
        实时物流需要订单号(orderId)才能查询骑手位置,请从订单详情重新进入。
      </text>
      <button class="logistics__missing-action" @click="emit('back')">返回上一页</button>
    </view>

    <template v-else>
      <!-- 页面标题与演示标注放在四态容器之外:加载 / 错误态也不隐藏「演示数据」(R13) -->
      <view class="logistics__title-row">
        <text class="logistics__title">实时物流</text>
        <DemoBadge v-if="isDemo" />
      </view>

      <DataState
        :state="dataState"
        :error-kind="errorKind"
        :permission-reason="permissionReason"
        :on-retry="retry"
      >
        <view class="logistics__head">
          <view v-if="riderLabel !== ''" class="logistics__rider">
            <text class="logistics__rider-name" data-field="rider">{{ riderLabel }}</text>
            <text v-if="vehicleLabel !== ''" class="logistics__vehicle" data-field="vehicle">
              {{ vehicleLabel }}
            </text>
          </view>
          <text
            v-if="coordinateText !== ''"
            class="logistics__ago"
            data-field="updated-ago"
          >
            {{ updatedAgoText }}
          </text>
          <text v-if="stale && !delivered" class="logistics__stale" data-field="stale">
            {{ staleText }}
          </text>
        </view>

        <!--
          示意地图层:仓库内没有既有 <map> 基建、小程序地图 Key 未登记,故本组不引入地图 SDK,
          用坐标示意层承载同一语义——容器与标记组件保持同一实例,新位置只改标记 left/top(平移),
          轨迹点只追加不覆盖;若后续接入 <map>,这份 marker / 轨迹状态可直接喂给
          markers / include-points,同样不重建组件。
        -->
        <view class="logistics__map" data-map-layer="true" :data-map-id="mapLayerId">
          <view class="logistics__map-grid" aria-hidden="true" />
          <view
            v-for="point in trail"
            :key="point.key"
            class="logistics__trail-dot"
            :style="trailStyle(point)"
          />
          <view v-if="marker !== null" class="logistics__marker" data-field="marker" :style="markerStyle">
            <text class="logistics__marker-text">骑</text>
          </view>
          <view v-else class="logistics__map-empty" data-field="map-empty">
            <text class="logistics__map-empty-text">{{ mapEmptyText }}</text>
          </view>
        </view>

        <!-- 最后位置与更新时间:断流 / 送达都不清空这里 -->
        <view v-if="coordinateText !== ''" class="logistics__card" data-section="position">
          <text class="logistics__coord" data-field="coordinate">{{ coordinateText }}</text>
          <text class="logistics__updated" data-field="updated-at">
            位置更新时间 {{ updatedAtText }}
          </text>
          <text class="logistics__trail" data-field="trail-count">
            本次已收到 {{ trail.length }} 个位置更新
          </text>
        </view>

        <!-- 送达终态:轮询已停止,保留最后位置,只换提示 -->
        <view v-if="delivered" class="logistics__delivered" data-state="delivered">
          <text class="logistics__delivered-title" data-field="delivered-notice">
            {{ deliveredText }}
          </text>
          <text class="logistics__delivered-desc">
            骑手位置共享已随配送完成关闭,地图保留最后已知位置
          </text>
        </view>

        <view class="logistics__hint">
          <text class="logistics__hint-text">
            位置每 2 秒刷新;切到后台自动暂停,回到前台继续。位置更新只平移标记,不清空地图。
          </text>
        </view>
      </DataState>

      <!-- DataState 给通用标题,具体原因(未认证 / 限流 / 服务端信封 message)由本行展示 -->
      <text v-if="dataState === 'error' && failureMessage !== ''" class="logistics__failure">
        {{ failureMessage }}
      </text>
    </template>
  </view>
</template>

<script setup lang="ts">
/**
 * P-09 实时物流页装配层(任务 3.5;R8:`.vue` 只装配)。
 *
 * 本组件不取数、不判终态、不拼错误文案:
 * - 轮询 / 生命周期 / 断流与送达语义在 `use-logistics.ts`;
 * - 契约字段、格式化与平移坐标在 `logistics-data.ts`;
 * - 四态由 `DataState.vue` 渲染,演示标注用 `DemoBadge.vue`(R13)。
 */
import { computed } from 'vue'
import DataState from '../../components/states/DataState.vue'
import DemoBadge from '../../components/demo/DemoBadge.vue'
import type { LogisticsController } from './use-logistics'
import type { TrailPoint } from './logistics-data'

const props = defineProps<{ controller: LogisticsController }>()
const emit = defineEmits<{ (event: 'back'): void }>()

const {
  dataState,
  errorKind,
  permissionReason,
  failureMessage,
  missingOrder,
  isDemo,
  delivered,
  deliveredText,
  updatedAgoText,
  stale,
  staleText,
  marker,
  trail,
  mapLayerId,
  riderLabel,
  vehicleLabel,
  coordinateText,
  updatedAtText,
  retry,
} = props.controller

/** 标记只改 left/top(CSS transition 负责平移);不重建标记组件 */
const markerStyle = computed(() => {
  const point = marker.value
  if (point === null) return {}
  return { left: `${point.xPercent}%`, top: `${point.yPercent}%` }
})

const trailStyle = (point: TrailPoint): Record<string, string> => ({
  left: `${point.xPercent}%`,
  top: `${point.yPercent}%`,
})

const mapEmptyText = computed(() =>
  delivered.value ? '位置共享已结束' : '骑手接单中,位置尚未共享',
)
</script>

<style scoped>
.logistics {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
  padding: 32rpx 24rpx 64rpx;
  min-height: 100vh;
  background: #f5f6f8;
}

.logistics__head {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}

.logistics__title-row {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
}

.logistics__title {
  font-size: 40rpx;
  font-weight: 600;
  color: #1f2937;
}

.logistics__rider {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12rpx;
}

.logistics__rider-name {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.logistics__vehicle {
  padding: 2rpx 16rpx;
  font-size: 22rpx;
  color: #1a73e8;
  background: #e8f0fe;
  border-radius: 999rpx;
}

.logistics__ago {
  font-size: 24rpx;
  color: #8c96a5;
}

.logistics__stale {
  font-size: 24rpx;
  color: #b26a00;
}

.logistics__map {
  position: relative;
  height: 520rpx;
  overflow: hidden;
  background: #e9eef5;
  border-radius: 24rpx;
}

/* 示意网格:让「平移」在无底图时也可见 */
.logistics__map-grid {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  background-image: linear-gradient(rgba(26, 115, 232, 0.09) 1rpx, transparent 1rpx),
    linear-gradient(90deg, rgba(26, 115, 232, 0.09) 1rpx, transparent 1rpx);
  background-size: 64rpx 64rpx;
}

.logistics__trail-dot {
  position: absolute;
  width: 12rpx;
  height: 12rpx;
  margin: -6rpx 0 0 -6rpx;
  background: rgba(26, 115, 232, 0.45);
  border-radius: 50%;
}

/* 平移:位置变化只改 left/top,过渡由 CSS 完成,不重建容器 */
.logistics__marker {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56rpx;
  height: 56rpx;
  margin: -28rpx 0 0 -28rpx;
  background: #1a73e8;
  border: 4rpx solid #ffffff;
  border-radius: 50%;
  box-shadow: 0 6rpx 16rpx rgba(26, 115, 232, 0.35);
  transition: left 600ms ease, top 600ms ease;
}

.logistics__marker-text {
  font-size: 22rpx;
  color: #ffffff;
}

.logistics__map-empty {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.logistics__map-empty-text {
  font-size: 26rpx;
  color: #6b7280;
}

.logistics__card {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 28rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.logistics__coord {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.logistics__updated,
.logistics__trail {
  font-size: 24rpx;
  color: #8c96a5;
}

.logistics__delivered {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 28rpx 32rpx;
  background: #f0f7ee;
  border: 1rpx solid #cfe6c6;
  border-radius: 24rpx;
}

.logistics__delivered-title {
  font-size: 30rpx;
  font-weight: 600;
  color: #1e6b34;
}

.logistics__delivered-desc {
  font-size: 24rpx;
  color: #4b5563;
}

.logistics__hint {
  padding: 0 8rpx;
}

.logistics__hint-text {
  font-size: 24rpx;
  line-height: 1.6;
  color: #8c96a5;
}

.logistics__failure {
  display: block;
  padding: 0 8rpx;
  font-size: 24rpx;
  color: #d93025;
}

.logistics__missing {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16rpx;
  padding: 96rpx 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
}

.logistics__missing-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 96rpx;
  height: 96rpx;
  font-size: 40rpx;
  color: #b26a00;
  background: #fff4e0;
  border-radius: 50%;
}

.logistics__missing-title {
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}

.logistics__missing-desc {
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
  text-align: center;
}

.logistics__missing-action {
  margin-top: 16rpx;
  padding: 0 48rpx;
  height: 72rpx;
  line-height: 72rpx;
  font-size: 28rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 36rpx;
}

.logistics__missing-action::after {
  border: 0;
}
</style>
