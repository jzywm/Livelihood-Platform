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

    <!--
      「为你推荐」(add-personalized-recommendation 8.1~8.3):独立数据区,五态在本组件内直接分派;
      候选顺序与理由原样渲染,不排序、不截断、不改写;`demo=true` 时逐卡标注「演示数据」。
    -->
    <view
      class="home-section home-section--recommend"
      :data-recommend-state="recommend.state"
    >
      <view class="home-section__head">
        <text class="home-section__title">为你推荐</text>
        <text
          v-if="recommend.data !== null && recommend.state !== 'error'"
          class="recommend-mode"
          data-recommend-mode
          :data-mode="recommend.data.mode"
        >
          {{ recommendModeLabel }}
        </text>
      </view>

      <!-- 加载态 -->
      <view
        v-if="recommend.state === 'loading'"
        class="data-state__panel data-state__panel--loading"
        data-recommend-panel="loading"
      >
        <text class="data-state__desc">{{ RECOMMEND_LOADING_TEXT }}</text>
      </view>

      <!-- 错误态:只影响本区,可重试 -->
      <view
        v-else-if="recommend.state === 'error'"
        class="data-state__panel data-state__panel--error"
        data-recommend-panel="error"
      >
        <text class="data-state__title">推荐加载失败</text>
        <text v-if="recommend.errorMessage !== null" class="data-state__desc">
          {{ recommend.errorMessage }}
        </text>
        <button class="data-state__retry" data-recommend-retry @click="handleRetryRecommend">
          重试
        </button>
      </view>

      <!-- 空态:服务端成功但 0 候选且非候选不足 -->
      <view
        v-else-if="recommend.state === 'empty'"
        class="data-state__panel data-state__panel--empty"
        data-recommend-panel="empty"
      >
        <text class="data-state__title">{{ RECOMMEND_EMPTY_TEXT }}</text>
      </view>

      <!-- 就绪 / 候选不足:候选与结构化理由原样上屏 -->
      <view v-else class="recommend-list" data-recommend-panel="list">
        <view
          v-if="recommend.state === 'insufficient'"
          class="recommend-notice"
          data-recommend-notice
        >
          <text class="recommend-notice__text">{{ recommendNoticeText }}</text>
        </view>
        <view
          v-for="candidate in recommendCandidates"
          :key="candidate.itemId"
          class="recommend-item"
          data-recommend-item
          :data-item-id="candidate.itemId"
        >
          <view class="recommend-item__head">
            <text class="recommend-item__name">{{ candidate.name }}</text>
            <text
              v-if="recommend.data?.demo === true"
              class="recommend-item__demo"
              data-demo-badge
            >
              {{ RECOMMEND_DEMO_TEXT }}
            </text>
          </view>
          <text class="recommend-item__meta">{{ candidate.metaText }}</text>
          <view class="recommend-item__reasons">
            <text
              v-for="(reason, reasonIndex) in candidate.reasons"
              :key="reasonIndex"
              class="recommend-item__reason"
            >
              {{ reason }}
            </text>
          </view>
        </view>
      </view>

      <!-- 未登录 / 画像缺失的通用结果:引导完善画像 -->
      <view
        v-if="recommend.showProfileGuide && recommend.state !== 'loading'"
        class="recommend-guide"
        data-recommend-guide
      >
        <text class="recommend-guide__text">
          {{ recommend.loggedIn ? '完善画像后，推荐会更贴合你的需求' : '登录并完善画像后，推荐会更贴合你的需求' }}
        </text>
        <button class="recommend-guide__action" data-complete-profile @click="handleCompleteProfile">
          {{ RECOMMEND_GUIDE_TEXT }}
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
 * 五个区域:
 * 1. 快捷入口:4 个纯导航按钮,`entries` 由页面注入常量;点击只 `emit('select')`,
 *    跳转由页面接 `openQuickEntry`,因此本组件不依赖任何接口状态;
 * 2. 商品与秒杀:2 个入口(任务 4.4,P-10 / P-11),同一套「不读接口」保证;商品详情在商品列表
 *    交付前置灰并标注「暂未开放」,点击不 `emit`、不跳转(BUG-001);
 * 3. 为你推荐:`recommend` 数据区,加载 / 空 / 候选不足 / 错误在本组件内直接分派;候选与理由
 *    原样渲染(不排序、不截断、不改写),`demo` 标逐卡展示,`mode` 展示通用/个性化;
 * 4. 红黑榜摘要卡:`redBlack` 数据区,四态交给 `DataState`;空态文案按首页场景显式传入
 *    (「暂无红榜数据」+「去红黑榜看看」),不借用 P-05 的筛选文案;商户条目可点,
 *    点击 `emit('select-merchant')` 由页面接 `openMerchantDetail` 跳 P-04;
 * 5. 账户信息:`account` 数据区,四态交给 `DataState`。
 *
 * 页面 MUST NOT 出现「今日提醒」卡片或入口(design D7):本模板不含该文案,也不设替代数据区。
 */
import { computed } from 'vue'
import type { PropType } from 'vue'
import DataState from '../../components/states/DataState.vue'
import {
  RECOMMEND_DEMO_TEXT,
  RECOMMEND_EMPTY_TEXT,
  RECOMMEND_GUIDE_TEXT,
  RECOMMEND_INSUFFICIENT_TEXT,
  RECOMMEND_LOADING_TEXT,
  RECOMMEND_MODE_LABEL,
} from './home-data'
import type {
  AccountSummary,
  HomeSectionView,
  RecommendSectionView,
  RedBlackSummary,
} from './home-data'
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
  /** 「为你推荐」数据区快照(`POST /assist/recommend`) */
  recommend: {
    type: Object as PropType<RecommendSectionView>,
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
  onRetryRecommend: { type: Function as PropType<() => void>, required: true },
  /** 未登录 / 画像缺失时的「完善画像」引导:由页面注入纯导航 */
  onCompleteProfile: { type: Function as PropType<() => void>, required: true },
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

/** 推荐模式文案(缺省按通用结果展示) */
const recommendModeLabel = computed(
  () => RECOMMEND_MODE_LABEL[props.recommend.data?.mode ?? 'GENERAL'],
)

/** 候选不足提示:优先展示契约 notice,缺省用页面级提示语 */
const recommendNoticeText = computed(
  () => props.recommend.data?.notice ?? RECOMMEND_INSUFFICIENT_TEXT,
)

/**
 * 推荐候选展示行:保持服务端数组顺序与条数,不排序、不截断;理由原样保留。
 * 只做展示格式换算(价格两位小数、好评率百分比、溯源文案)。
 */
const recommendCandidates = computed(() =>
  (props.recommend.data?.candidates ?? []).map((candidate) => ({
    ...candidate,
    reasons: Array.isArray(candidate.reasons) ? candidate.reasons : [],
    metaText: [
      typeof candidate.price === 'number' ? `¥${candidate.price.toFixed(2)}` : '¥--',
      `信用分 ${candidate.creditScore}`,
      candidate.traceComplete === true ? '溯源完整' : '溯源不完整',
      ...(typeof candidate.reviewRate === 'number'
        ? [`好评率 ${Math.round(candidate.reviewRate * 100)}%`]
        : []),
    ].join(' · '),
  })),
)

const handleRetryRecommend = (): void => {
  props.onRetryRecommend()
}

const handleCompleteProfile = (): void => {
  props.onCompleteProfile()
}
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

.home-section__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}

.recommend-mode {
  padding: 2rpx 12rpx;
  font-size: 22rpx;
  color: #2563eb;
  background: #eef4ff;
  border-radius: 8rpx;
}

.recommend-list {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 20rpx;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.recommend-notice {
  padding: 16rpx 20rpx;
  background: #fff7e6;
  border-radius: 12rpx;
}

.recommend-notice__text {
  font-size: 24rpx;
  color: #8a5a00;
}

.recommend-item {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
  padding: 20rpx 0;
  border-top: 1rpx solid #f0f1f3;
}

.recommend-item:first-child {
  border-top: 0;
  padding-top: 0;
}

.recommend-item__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12rpx;
}

.recommend-item__name {
  font-size: 30rpx;
  font-weight: 600;
  color: #1f2937;
}

.recommend-item__demo {
  padding: 2rpx 10rpx;
  font-size: 20rpx;
  color: #8a5a00;
  background: #fff7e6;
  border-radius: 6rpx;
}

.recommend-item__meta {
  font-size: 24rpx;
  color: #6b7280;
}

.recommend-item__reasons {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
  margin-top: 4rpx;
}

.recommend-item__reason {
  font-size: 24rpx;
  color: #444;
}

.recommend-guide {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  padding: 20rpx 24rpx;
  background: #f7f8fa;
  border-radius: 16rpx;
}

.recommend-guide__text {
  flex: 1 1 auto;
  font-size: 24rpx;
  color: #6b7280;
}

.recommend-guide__action {
  margin: 0;
  padding: 0 20rpx;
  height: 56rpx;
  line-height: 56rpx;
  font-size: 24rpx;
  color: #ffffff;
  background: #2563eb;
  border-radius: 12rpx;
}

.recommend-guide__action::after {
  border: 0;
}
</style>
