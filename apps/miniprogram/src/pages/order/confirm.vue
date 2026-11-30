<template>
  <view class="confirm-page">
    <view class="confirm-page__head">
      <text class="confirm-page__title">确认订单</text>
      <!-- R13:依赖 TRADE 演示数据,「演示数据」标注不可移除 -->
      <DemoBadge v-if="model.isDemo" />
    </view>

    <text v-if="model.missingParam" class="confirm-page__notice" data-field="missing-param">
      缺少商品参数（itemId），请从商品详情页重新进入
    </text>

    <DataState
      :state="model.state"
      :error-kind="model.errorKind"
      empty-action-text="返回首页"
      :on-empty-action="goHome"
      :on-retry="reload"
    >
      <!-- 商品信息:只渲染契约字段(商品名 / 规格 / 服务端单价 / 供应商) -->
      <view v-if="model.item !== null" class="confirm-page__card" data-region="item">
        <text class="confirm-page__label">商品</text>
        <text class="confirm-page__value" data-field="item-name">{{ model.item.name }}</text>
        <text class="confirm-page__meta" data-field="item-spec">
          规格：{{ model.item.specText }}
        </text>
        <text class="confirm-page__meta" data-field="item-price">
          单价：{{ model.item.priceText }}
        </text>
        <text v-if="model.item.unitText !== null" class="confirm-page__meta" data-field="item-unit">
          计价单位：{{ model.item.unitText }}
        </text>
        <text v-if="model.sourceText !== null" class="confirm-page__meta" data-field="source">
          来源：{{ model.sourceText }}
        </text>
        <text v-if="model.priceNote !== null" class="confirm-page__hint" data-field="price-note">
          {{ model.priceNote }}
        </text>
      </view>

      <!-- 收货信息:只使用契约里的买方/卖方名称;地址与电话契约没有字段,显式提示缺口 -->
      <view class="confirm-page__card" data-region="receiver">
        <text class="confirm-page__label">收货信息</text>
        <text class="confirm-page__meta" data-field="receiver-buyer">
          收货方（买方）：{{ model.receiver.buyerText }}
        </text>
        <text class="confirm-page__meta" data-field="receiver-seller">
          供货方（卖方）：{{ model.receiver.sellerText }}
        </text>
        <text class="confirm-page__hint" data-field="receiver-address">
          {{ model.receiver.addressText }}
        </text>
      </view>

      <!-- 金额:商品单价是字符串小数,订单金额只读服务端 totalAmount,前端不重算(P-02) -->
      <view class="confirm-page__card" data-region="amount" data-money-standard="P-02">
        <text class="confirm-page__label">金额</text>
        <text class="confirm-page__meta" data-field="unit-price">
          商品单价：{{ model.amount.priceText }}
        </text>
        <text class="confirm-page__meta" data-field="qty">
          数量：{{ model.amount.qtyText }}
        </text>
        <text
          class="confirm-page__value"
          data-field="total-amount"
          :data-amount-source="model.amount.totalAmountSource"
        >
          订单金额：{{ model.amount.totalAmountText }}
        </text>
        <text class="confirm-page__hint" data-field="money-standard">
          {{ model.amount.standardText }}
        </text>
        <button v-if="model.canRetryOrder" data-action="retry-order" @click="retryOrder">
          重新读取订单金额
        </button>
      </view>

      <!-- 支付区:本期无真实支付通道,标注固定为「模拟」,不引导真实付款 -->
      <view class="confirm-page__card" data-region="pay">
        <text class="confirm-page__label" data-field="pay-simulated">
          {{ model.simulatedPaymentLabel }}
        </text>
        <text class="confirm-page__hint" data-field="pay-note">
          {{ model.simulatedPaymentNote }}
        </text>
        <button data-action="pay" :disabled="!model.canPay" @click="pay">
          {{ model.payLabel }}
        </button>
        <text v-if="model.payResultText !== null" class="confirm-page__value" data-field="pay-result">
          {{ model.payResultText }}
        </text>
        <text v-if="model.payErrorText !== null" class="confirm-page__error" data-field="pay-error">
          {{ model.payErrorText }}
        </text>
      </view>

      <view v-if="model.orderId !== null" class="confirm-page__card" data-region="order-result">
        <text class="confirm-page__label">下单结果</text>
        <text class="confirm-page__meta" data-field="order-id">订单号：{{ model.orderId }}</text>
        <text v-if="model.escrowStatus !== null" class="confirm-page__meta" data-field="escrow-status">
          货款托管：{{ model.escrowStatus }}
        </text>
      </view>

      <text v-if="model.submitErrorText !== null" class="confirm-page__error" data-field="submit-error">
        {{ model.submitErrorText }}
      </text>
      <text v-if="model.submitHintText !== null" class="confirm-page__hint" data-field="submit-hint">
        {{ model.submitHintText }}
      </text>

      <button
        class="confirm-page__submit"
        data-action="submit"
        :disabled="!model.canSubmit"
        @click="submit"
      >
        {{ model.submittingLabel }}
      </button>

      <text class="confirm-page__hint" data-field="idempotency-hint">
        同一笔提交重试会复用同一幂等键；下单成功后新的一笔使用新键。
      </text>
    </DataState>

    <text
      v-if="model.state === 'error' && model.errorMessage !== null"
      class="confirm-page__error"
      data-field="load-error"
    >
      {{ model.errorMessage }}
    </text>
  </view>
</template>

<script setup lang="ts">
/**
 * P-12 下单确认页面装配(任务 3.2)。
 *
 * 职责只有三件:装登录守卫、把 `onLoad` 的 query 交给控制器、把 `model` 绑到模板。
 * 取数、幂等键生成/复用/轮换、按钮置灰与支付模拟状态机全部在 `confirm-page.ts`(R8);
 * 金额与收货信息只渲染契约字段,金额口径标注 P-02;`.vue` 不直接发请求。
 */
import { onLoad } from '@dcloudio/uni-app'
import DataState from '../../components/states/DataState.vue'
import DemoBadge from '../../components/demo/DemoBadge.vue'
import { PAGE_PATHS } from '../../router'
import { usePageGuard } from '../_shell/use-page-guard'
import { useOrderConfirm } from './confirm-page'
import type { OrderConfirmDeps } from './confirm-page'

usePageGuard(PAGE_PATHS.orderConfirm)

const props = defineProps<{
  /** 单测注入点;页面运行时不传,走真实端点与 api-client 的幂等键生成 */
  deps?: OrderConfirmDeps
}>()

const { model, load, reload, submit, retryOrder, pay, goHome } = useOrderConfirm(
  props.deps ?? {},
)

onLoad((query?: Record<string, unknown>) => {
  // 只在这里触发一次装载;页内重载走 reload,复用同一份 query
  void load(query ?? {})
})
</script>

<style scoped>
.confirm-page {
  min-height: 100vh;
  padding: 24rpx;
  background: #f5f6f8;
}

.confirm-page__head {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-bottom: 24rpx;
}

.confirm-page__title {
  font-size: 36rpx;
  font-weight: 600;
  color: #1f2937;
}

.confirm-page__card {
  margin-bottom: 24rpx;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.confirm-page__label {
  display: block;
  margin-bottom: 16rpx;
  font-size: 28rpx;
  font-weight: 600;
  color: #1f2937;
}

.confirm-page__value {
  display: block;
  margin-bottom: 12rpx;
  font-size: 32rpx;
  color: #1f2937;
}

.confirm-page__meta {
  display: block;
  margin-bottom: 8rpx;
  font-size: 26rpx;
  color: #4b5563;
}

.confirm-page__hint {
  display: block;
  margin-top: 12rpx;
  font-size: 22rpx;
  line-height: 1.6;
  color: #6b7280;
}

.confirm-page__notice,
.confirm-page__error {
  display: block;
  margin: 16rpx 0;
  font-size: 26rpx;
  line-height: 1.6;
  color: #d93025;
}

.confirm-page__submit {
  margin-top: 24rpx;
  height: 88rpx;
  line-height: 88rpx;
  font-size: 30rpx;
  color: #ffffff;
  background: #1a73e8;
  border-radius: 44rpx;
}

.confirm-page__submit[disabled] {
  color: #ffffff;
  background: #9aa4b2;
}
</style>
