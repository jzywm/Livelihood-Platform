<template>
  <view class="logistics">
    <!-- 缺参专用态:orderId 是契约路径参数,缺失时不发请求、不白屏、不猜订单 -->
    <view v-if="missingOrder" class="logistics__missing" data-state="missing-param">
      <view class="logistics__missing-icon">!</view>
      <text class="logistics__missing-title">缺少订单参数</text>
      <text class="logistics__missing-desc">
        实时物流需要订单号(orderId)才能查询骑手位置与历史轨迹,请从订单详情重新进入。
      </text>
      <button class="logistics__missing-action" @click="emit('back')">返回上一页</button>
    </view>

    <template v-else>
      <!-- 页面标题放在四态容器之外:加载 / 错误 / 就绪三态都看得到页名(P-09 已转真接口,不再有演示标注) -->
      <view class="logistics__title-row">
        <text class="logistics__title">实时物流</text>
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
          <!-- 还没有任何位置、且只是暂时取不到(网络 / 5xx):说「位置暂不可用」,不说送达 -->
          <text v-if="unavailable && !delivered" class="logistics__stale" data-field="unavailable">
            {{ unavailableText }}
          </text>
        </view>

        <!--
          地图承载(任务 3.4;design D3 / docs/design/12 §6.2):
          - 实例 id 固定为 `trackMap`,与 `createMapContext('trackMap')` 同一个值;
          - 骑手位置由 markers 落位,位置更新走 `use-map-marker.ts` 的 translateMarker 平移;
          - 已绘轨迹走 polyline,只追加不改写;视野交给 include-points,不手算缩放。
          地图实例不随位置更新重建(无可绘内容时才不渲染地图,显示空态文案)。
        -->
        <view class="logistics__map-wrap">
          <LogisticsMap
            v-if="hasMapContent"
            data-map-layer="true"
            :data-map-id="mapId"
            :markers="mapMarkers"
            :polyline="mapPolyline"
            :include-points="includePoints"
            :target="marker"
          />
          <view v-else class="logistics__map-empty" data-field="map-empty">
            <text class="logistics__map-empty-text">{{ mapEmptyText }}</text>
          </view>
        </view>

        <!-- 历史轨迹为空(`200` + `points: []`)是「暂无轨迹」空态,不是错误态:
             文案由本页显式传入(design D6),MUST NOT 出现「暂无内容 / 换个筛选条件」 -->
        <DataState
          v-if="trailEmpty"
          class="logistics__trail-empty"
          data-field="trail-empty"
          state="empty"
          :empty-title="trailEmptyTitle"
          :empty-description="trailEmptyDescription"
          empty-action-text="重新加载"
          :on-empty-action="retry"
        />

        <!-- 最后位置与更新时间:断流 (=有断流提示) 时不清空这里;送达切断后整块不再渲染(R10) -->
        <view v-if="coordinateText !== ''" class="logistics__card" data-section="position">
          <text class="logistics__coord" data-field="coordinate">{{ coordinateText }}</text>
          <!--
            直线距离与 ETA(任务 4.3;design D4):文案全部来自 4.1 的 `distanceText` / `etaText`,
            视图不重算 Haversine,也不新增格式化逻辑。两者任一为 null 时整行不渲染(不留「距离 --」)。
            距离挂在位置卡片里,因此送达切断(position 置空)时整行随卡片一起消失。
          -->
          <text v-if="distanceText !== ''" class="logistics__distance" data-field="distance">
            {{ distanceText }}
          </text>
          <text class="logistics__updated" data-field="updated-at">
            位置更新时间 {{ updatedAtText }}
          </text>
        </view>

        <!-- 已绘轨迹点数:送达后位置卡片消失,这一行仍能看出地图上画了多少个点 -->
        <text
          v-if="trail.length > 0"
          class="logistics__trail logistics__trail-count"
          data-field="trail-count"
        >
          地图上已绘制 {{ trail.length }} 个轨迹点
        </text>

        <!-- 终态(送达 / 取消共用同一 `422 + 3007` 闸门):轮询已停止,位置共享已切断
             (不再渲染上一次的经纬度),只留已绘轨迹 -->
        <view v-if="delivered" class="logistics__delivered" data-state="delivered">
          <text class="logistics__delivered-title" data-field="delivered-notice">
            {{ deliveredText }}
          </text>
          <text class="logistics__delivered-desc">
            本单已结束后,骑手位置共享随之关闭,服务端不再返回位置;地图只保留已绘轨迹
          </text>
        </view>

        <view class="logistics__hint">
          <text class="logistics__hint-text">
            进入时一次拉取历史轨迹,之后每 2 秒只追加新位置;切到后台自动暂停,回到前台继续。
            位置更新只平移标记,不清空地图。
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
 * P-09 实时物流页装配层(任务 3.3 / 3.4 / 3.5;R8:`.vue` 只装配)。
 *
 * 本组件不取数、不判终态、不拼错误文案:
 * - 历史轨迹与轮询的生命周期在 `use-logistics.ts`(取数走 `getOrdersTrack` /
 *   `getOrdersRiderLocation` 真接口,不再有「演示数据」标注);
 * - 契约字段、格式化与轨迹点视图在 `logistics-data.ts`;
 * - 地图入参(id / markers / polyline / include-points)与 translateMarker 在
 *   `map-marker.ts` + `use-map-marker.ts`(design D3 / docs/design/12 §6.2);
 * - 四态由 `DataState.vue` 渲染。
 */
import { computed } from 'vue'
import DataState from '../../components/states/DataState.vue'
import LogisticsMap from './LogisticsMap.vue'
import {
  POSITION_UNAVAILABLE_NOTICE,
  TRAIL_EMPTY_DESCRIPTION,
  TRAIL_EMPTY_TITLE,
} from './logistics-data'
import type { DropoffPoint } from './logistics-data'
import type { LogisticsController } from './use-logistics'
import { useMapLayers } from './use-map-marker'

const props = defineProps<{ controller: LogisticsController }>()
const emit = defineEmits<{ (event: 'back'): void }>()

const {
  dataState,
  errorKind,
  permissionReason,
  failureMessage,
  missingOrder,
  delivered,
  deliveredText,
  updatedAgoText,
  stale,
  staleText,
  unavailable,
  unavailableText,
  marker,
  trail,
  historyState,
  trackPointCount,
  position,
  mapId,
  riderLabel,
  vehicleLabel,
  coordinateText,
  updatedAtText,
  retry,
} = props.controller

/**
 * 位置更新的平移由地图组件自己完成(`LogisticsMap` → `use-marker-translator`):
 * 本页只把「标记目标坐标」交给它,地图实例与已绘轨迹数组都不动。
 */

/** 有轨迹或有最后位置才画地图;两者都没有时显示文案(不看空地图) */
const hasMapContent = computed(() => trail.length > 0 || marker.value !== null)

/** 轨迹区空态文案(design D6:显式传参,不借用 DataState 的通用默认) */
const trailEmptyTitle = TRAIL_EMPTY_TITLE
const trailEmptyDescription = TRAIL_EMPTY_DESCRIPTION

/**
 * 轨迹区空态:历史轨迹已拉取成功(`historyState === 'ready'`)但一个历史点都没有
 * (`points: []`)。
 *
 * 这是「该单暂无历史轨迹」,不是服务故障:P-09 实测里空轨迹被通用错误态吞掉,
 * 用户看到「服务暂时不可用 / 请求失败」。判定只看**历史轨迹点数**:轮询追加的实时点
 * 不改变「有没有历史轨迹」这件事,否则空轨迹会随第一帧位置到达而被误判为有轨迹。
 * 送达终态有自己的提示块,不落这里。
 */
const trailEmpty = computed(
  () => !delivered.value && historyState.value === 'ready' && trackPointCount.value === 0,
)

/**
 * 收货点:取 4.1 的 `position.dropoff`(契约原样透传),送达 / 取消终态整块切断(design D7)。
 *
 * 状态机在 `422 + 3007` 时已把 `position` 置空,这里再显式兜一层:即使某天终态仍留着旧位置,
 * 也不会把收货点 marker / 连线带到「位置已停止共享」之后。
 */
const dropoff = computed<DropoffPoint | null>(() =>
  delivered.value ? null : position.value?.dropoff ?? null,
)

/**
 * 地图三份入参(任务 4.2 的组合式):骑手 marker + 收货点 marker、轨迹线 + 「骑手 -> 收货点」连线、
 * 视野含两者。收货点传 null 即整块切断(无 marker、无连线、视野退回单点),已绘轨迹不受影响。
 */
const {
  markers: mapMarkers,
  polyline: mapPolyline,
  includePoints,
} = useMapLayers({
  rider: () => marker.value,
  dropoff: () => dropoff.value,
  trail: () => trail,
})

/**
 * 位置卡片里的距离行(任务 4.3;design D4):只拼接 4.1 已算好的 `distanceText` / `etaText`,
 * 视图不做距离换算、不重算 Haversine。任一为 null(契约未返回距离 / 收货坐标为空)时整行不渲染。
 */
const distanceText = computed(() => {
  if (delivered.value) return ''
  const current = position.value
  if (current === null || current.distanceText === null || current.etaText === null) return ''
  return `距收货地址 ${current.distanceText} · ${current.etaText}`
})

const mapEmptyText = computed(() => {
  if (delivered.value) return '位置共享已结束'
  if (unavailable.value) return POSITION_UNAVAILABLE_NOTICE
  return '骑手接单中,位置尚未共享'
})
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

.logistics__map-wrap {
  position: relative;
  height: 520rpx;
  overflow: hidden;
  background: #e9eef5;
  border-radius: 24rpx;
}

/* 空态覆盖在地图位上:没有可绘内容时只看文案,不渲染空地图 */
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

/* 直线距离行:与经纬度同处位置卡片,送达切断时随卡片消失(任务 4.3) */
.logistics__distance {
  font-size: 26rpx;
  font-weight: 600;
  color: #1a73e8;
}

.logistics__updated,
.logistics__trail {
  font-size: 24rpx;
  color: #8c96a5;
}

.logistics__trail-count {
  padding: 0 8rpx;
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
