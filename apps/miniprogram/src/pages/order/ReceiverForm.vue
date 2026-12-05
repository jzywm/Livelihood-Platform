<template>
  <view class="receiver-form" data-region="receiver-form">
    <view class="receiver-form__field" data-field="receiver-name-field">
      <text class="receiver-form__label">收货人</text>
      <input
        class="receiver-form__input"
        data-field="receiver-name"
        type="text"
        placeholder="请填写收货人姓名"
        :value="model.receiverName"
        :disabled="disabled"
        @input="handleInput('receiverName', $event)"
      />
      <text
        v-if="model.errors.receiverName !== null"
        class="receiver-form__error"
        data-error="receiver-name"
      >
        {{ model.errors.receiverName }}
      </text>
    </view>

    <view class="receiver-form__field" data-field="receiver-phone-field">
      <text class="receiver-form__label">联系电话</text>
      <input
        class="receiver-form__input"
        data-field="receiver-phone"
        type="text"
        placeholder="请填写 11 位手机号"
        :value="model.receiverPhone"
        :disabled="disabled"
        @input="handleInput('receiverPhone', $event)"
      />
      <text
        v-if="model.errors.receiverPhone !== null"
        class="receiver-form__error"
        data-error="receiver-phone"
      >
        {{ model.errors.receiverPhone }}
      </text>
    </view>

    <view class="receiver-form__field" data-field="receiver-address-field">
      <text class="receiver-form__label">收货地址</text>
      <input
        class="receiver-form__input"
        data-field="receiver-address"
        type="text"
        placeholder="请填写详细收货地址"
        :value="model.receiverAddress"
        :disabled="disabled"
        @input="handleInput('receiverAddress', $event)"
      />
      <text
        v-if="model.errors.receiverAddress !== null"
        class="receiver-form__error"
        data-error="receiver-address"
      >
        {{ model.errors.receiverAddress }}
      </text>
    </view>
  </view>
</template>

<script setup lang="ts">
/**
 * 收货信息录入组件:P-12 下单确认页与 P-11 秒杀建单共用(任务 5.2)。
 *
 * 纯展示 + 抛事件:值来自 `model`(含逐项错误),输入只 `emit('input', field, value)`,
 * 取值与校验规则全部在 `./receiver`(不重复实现,也不在本组件内存状态)。
 * 每个录入项带 `data-field="receiver-*"`,错误带 `data-error="receiver-*"`,便于点验与单测定位。
 */
import { readReceiverInputValue } from './receiver'
import type { ReceiverFieldKey, ReceiverFormView } from './receiver'

withDefaults(defineProps<{ model: ReceiverFormView; disabled?: boolean }>(), {
  disabled: false,
})

const emit = defineEmits<{
  input: [field: ReceiverFieldKey, value: string]
}>()

const handleInput = (field: ReceiverFieldKey, event: unknown): void => {
  emit('input', field, readReceiverInputValue(event))
}
</script>

<style scoped>
.receiver-form {
  display: flex;
  flex-direction: column;
}

.receiver-form__field {
  margin-top: 20rpx;
}

.receiver-form__field:first-child {
  margin-top: 0;
}

.receiver-form__label {
  display: block;
  margin-bottom: 10rpx;
  font-size: 26rpx;
  color: #374151;
}

.receiver-form__input {
  box-sizing: border-box;
  width: 100%;
  height: 72rpx;
  padding: 0 20rpx;
  font-size: 26rpx;
  color: #1f2937;
  background: #f7f8fa;
  border: 1rpx solid #e5e7eb;
  border-radius: 12rpx;
}

.receiver-form__input[disabled] {
  color: #9ca3af;
  background: #f2f3f5;
}

.receiver-form__error {
  display: block;
  margin-top: 8rpx;
  font-size: 22rpx;
  line-height: 1.6;
  color: #d93025;
}
</style>