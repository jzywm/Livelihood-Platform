<template>
  <view class="home-board">
    <!-- 快捷入口:纯导航,放在首屏最前;不读任何接口,两个数据区全失败时仍可点 -->
    <view class="home-section home-section--entries">
      <text class="home-section__title">快捷入口</text>
      <view class="home-entries">
        <button
          v-for="entry in entries"
          :key="entry.key"
          class="home-entry"
          :data-entry="entry.key"
          :data-available="entry.available ? 'true' : 'false'"
          :disabled="!entry.available"
          :aria-disabled="entry.available ? undefined : 'true'"
          @click="handleSelectEntry(entry)"
        >
          <text class="home-entry__title">{{ entry.title }}</text>
          <text v-if="entry.unavailableNote !== null" class="home-entry__note">
            {{ entry.unavailableNote }}
          </text>
        </button>
      </view>
    </view>

    <!--
      「商品与秒杀」入口(任务 4.4):与快捷入口同一套纯导航,不读接口。
      商品详情在商品列表交付前置灰(标注「暂未开放」,点击不跳转,spec「商品未就绪时入口不可点」);
      秒杀会场不带 actId,由 P-11 缺省取第一场。
    -->
    <view class="home-section home-section--goods">
      <text class="home-section__title">商品与秒杀</text>
      <view class="home-entries">
        <button
          v-for="entry in goodsEntries"
          :key="entry.key"
          class="home-entry"
          :class="{ 'home-entry--unavailable': !entry.available }"
          :data-goods-entry="entry.key"
          :data-available="entry.available ? 'true' : 'false'"
          :disabled="!entry.available"
          :aria-disabled="entry.available ? undefined : 'true'"
          @click="handleSelectEntry(entry)"
        >
          <text class="home-entry__title">{{ entry.title }}</text>
          <text v-if="entry.unavailableNote !== null" class="home-entry__note">
            {{ entry.unavailableNote }}
          </text>
        </button>
      </view>
    </view>

    <!-- 红黑榜摘要卡:独立数据区,失败只影响本卡 -->
    <view class="home-section home-section--redblack">
      <text class="home-section__title">红黑榜摘要</text>
      <DataState
        :state="redBlack.state"
        :error-kind="redBlack.errorKind ?? 'network'"
        empty-title="暂无红榜数据"
        empty-description="红榜暂无上榜主体，去红黑榜看看全部公示或稍后再来"
        empty-action-text="去红黑榜看看"
        :on-empty-action="onOpenRankings"
        :on-retry="onRetryRedBlack"
      >
        <view class="redblack-card">
          <view
            v-for="row in redBlackRows"
            :key="row.subjectId"
            class="redblack-row"
            :class="{ 'redblack-row--static': row.merchantId === null }"
            :data-merchant-id="row.merchantId ?? undefined"
            :data-clickable="row.merchantId === null ? 'false' : 'true'"
            @click="handleSelectMerchant(row)"
          >
            <view class="redblack-row__main">
              <view class="redblack-row__head">
                <text class="redblack-row__name">{{ row.name }}</text>
                <text class="redblack-row__badge">{{ listTypeLabel(row.listType) }}</text>
              </view>
              <text class="redblack-row__meta">
                {{ subjectTypeLabel(row.subjectType) }} · 信用分 {{ row.score }}
              </text>
              <text v-if="row.reason !== null" class="redblack-row__reason">{{ row.reason }}</text>
            </view>
          </view>
        </view>
      </DataState>
      <text
        v-if="redBlack.state === 'error' && redBlack.errorMessage !== null"
        class="home-section__error-detail"
      >
        {{ redBlack.errorMessage }}
      </text>
    </view>

    <!-- 账户区:独立数据区,失败只影响本卡 -->
    <view class="home-section home-section--account">
      <text class="home-section__title">账户信息</text>
      <DataState
        :state="account.state"
        :error-kind="account.errorKind ?? 'network'"
        empty-action-text="重新加载"
        :on-empty-action="onRetryAccount"
        :on-retry="onRetryAccount"
      >
        <view class="account-card">
          <view v-if="accountMobile !== null" class="account-row">
            <text class="account-row__label">手机号</text>
            <text class="account-row__value">{{ accountMobile }}</text>
          </view>
          <view class="account-row">
            <text class="account-row__label">角色</text>
            <text class="account-row__value">{{ accountRoleLabel }}</text>
          </view>
          <view class="account-row">
            <text class="account-row__label">实名状态</text>
            <text class="account-row__value">{{ accountRealNameLabel }}</text>
          </view>
        </view>
      </DataState>
      <text
        v-if="account.state === 'error' && account.errorMessage !== null"
        class="home-section__error-detail"
      >
        {{ account.errorMessage }}
      </text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 首页展示层(P-02):只做装配,不取数、不判错、不拼枚举文案
 * (父 agent R8:逻辑在 `home-data.ts` / `home-labels.ts` / `quick-entries.ts` / `detail-nav.ts`)。
 *
 * 四个区域:
 * 1. 快捷入口:4 个纯导航按钮,`entries` 由页面注入常量;点击只 `emit('select')`,
 *    跳转由页面接 `openQuickEntry`,因此本组件不依赖任何接口状态;
 * 2. 商品与秒杀:2 个入口(任务 4.4,P-10 / P-11),同一套「不读接口」保证;商品详情在商品列表
 *    交付前置灰并标注「暂未开放」,点击不 `emit`、不跳转(BUG-001);
 * 3. 红黑榜摘要卡:`redBlack` 数据区,四态交给 `DataState`;空态文案按首页场景显式传入
 *    (「暂无红榜数据」+「去红黑榜看看」),不借用 P-05 的筛选文案;商户条目可点,
 *    点击 `emit('select-merchant')` 由页面接 `openMerchantDetail` 跳 P-04;
 * 4. 账户信息:`account` 数据区,四态交给 `DataState`。
 *
 * 页面 MUST NOT 出现「今日提醒」卡片或入口(design D7):本模板不含该文案,也不设替代数据区。
 */
import { computed } from 'vue'
import type { PropType } from 'vue'
import DataState from '../../components/states/DataState.vue'
import type { AccountSummary, HomeSectionView, RedBlackSummary } from './home-data'
import { merchantIdOf } from './detail-nav'
import type { QuickEntry } from './quick-entries'
import { listTypeLabel, realNameStatusLabel, roleLabel, subjectTypeLabel } from './home-labels'

const props = defineProps({
  /** 账户数据区快照(`GET /acc/me`) */
  account: {
    type: Object as PropType<HomeSectionView<AccountSummary>>,
    required: true,
  },
  /** 红黑榜摘要数据区快照(`GET /cred/redblack`) */
  redBlack: {
    type: Object as PropType<HomeSectionView<readonly RedBlackSummary[]>>,
    required: true,
  },
  /** 4 个快捷入口:常量,与接口状态无关 */
  entries: {
    type: Array as PropType<readonly QuickEntry[]>,
    required: true,
  },
  /** 「商品与秒杀」两项入口(任务 4.4):常量,与接口状态无关;商品详情在商品列表交付前置灰 */
  goodsEntries: {
    type: Array as PropType<readonly QuickEntry[]>,
    required: true,
  },
  onRetryAccount: { type: Function as PropType<() => void>, required: true },
  onRetryRedBlack: { type: Function as PropType<() => void>, required: true },
  /** 红榜空态的「去红黑榜看看」:页面注入 P-05 的纯导航(空态不再借用筛选文案) */
  onOpenRankings: { type: Function as PropType<() => void>, required: true },
})

const emit = defineEmits(['select', 'select-merchant'])

/**
 * 入口点击(两组入口共用):不可进入的入口(商品列表交付前的商品详情)在事件层直接返回,
 * 即使 disabled 按钮被程序化触发也不 `emit`,不发起跳转、不弹错(spec「不可进入的入口不可点」)。
 */
const handleSelectEntry = (entry: QuickEntry): void => {
  if (!entry.available) return
  emit('select', entry)
}

/** 红黑榜摘要行 + 该行的 P-04 落点(`merchantId` 为 null 表示不可点) */
interface RedBlackRow extends RedBlackSummary {
  readonly merchantId: string | null
}

/** 红黑榜摘要行(就绪态下非空;空态由 DataState 承担);商户主体的 `subjectId` 即 `merchantId` */
const redBlackRows = computed<readonly RedBlackRow[]>(() =>
  (props.redBlack.data ?? []).map((row) => ({ ...row, merchantId: merchantIdOf(row) })),
)

/**
 * 摘要条目点击(任务 4.1):只把 `merchantId` 抛给页面,跳转与 URL 生成在 `detail-nav.ts`。
 * 非商户主体没有一店一档页,直接返回(不可点的入口不发起跳转)。
 */
const handleSelectMerchant = (row: RedBlackRow): void => {
  if (row.merchantId === null) return
  emit('select-merchant', row.merchantId)
}

/** 手机号由服务端脱敏后下发(契约字段注释「138****8000」),缺省时不渲染该行 */
const accountMobile = computed<string | null>(() => props.account.data?.mobile ?? null)

const accountRoleLabel = computed(() => roleLabel(props.account.data?.role))
const accountRealNameLabel = computed(() => realNameStatusLabel(props.account.data?.realNameStatus))
</script>

<style scoped>
.home-board {
  display: flex;
  flex-direction: column;
  padding: 32rpx 32rpx 48rpx;
  gap: 32rpx;
}

.home-section {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
}

.home-section__title {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.home-section__error-detail {
  font-size: 22rpx;
  color: #8c96a5;
}

.home-entries {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  gap: 20rpx;
}

/* 四入口两列等宽:窄视口下也不横向溢出;样式只服务展示,不含业务逻辑 */
.home-entry {
  box-sizing: border-box;
  flex: 1 1 calc(50% - 10rpx);
  min-width: 0;
  height: 112rpx;
  line-height: 112rpx;
  padding: 0;
  font-size: 30rpx;
  color: #1f2937;
  background: #ffffff;
  border-radius: 20rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.home-entry::after {
  border: 0;
}

/* 入口内是「标题 + 状态标注」两个行内文本:标注为空时视觉与单行入口一致 */
.home-entry__note {
  margin-left: 8rpx;
  font-size: 24rpx;
  color: #8c96a5;
}

/* 不可进入的入口:保持可见、去可点暗示,不隐藏入口(spec「商品未就绪时入口不可点」) */
.home-entry--unavailable {
  color: #8c96a5;
  background: #f2f3f5;
  box-shadow: none;
}

.redblack-card,
.account-card {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 24rpx;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.redblack-row {
  display: flex;
  flex-direction: column;
}

/* 非商户主体没有一店一档页:保持常规外观,只去掉可点暗示(spec「不可进入的入口不可点」) */
.redblack-row--static {
  opacity: 0.72;
}

.redblack-row__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 16rpx;
}

.redblack-row__name {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.redblack-row__badge {
  padding: 2rpx 12rpx;
  font-size: 22rpx;
  color: #ffffff;
  background: #d93025;
  border-radius: 8rpx;
}

.redblack-row__meta {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #6b7280;
}

.redblack-row__reason {
  margin-top: 8rpx;
  font-size: 24rpx;
  color: #444;
}

.account-row {
  display: flex;
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
}

.account-row__label {
  font-size: 26rpx;
  color: #6b7280;
}

.account-row__value {
  font-size: 28rpx;
  color: #1f2937;
}
</style>
