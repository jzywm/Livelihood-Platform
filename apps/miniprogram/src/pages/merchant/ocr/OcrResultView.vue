<template>
  <!--
    证照 OCR 结果区(P-08):只呈现「建议处理态 + 建议动作」。
    R-05/C8:AI 只标记不决策 —— 三种处理态的按钮都由人点击后才改变画面状态,
    本组件不自动采纳、不自动提交纠错、也不改任何后端数据。
  -->
  <view class="ocr-result" :data-tier="view.tier" data-region="result">
    <view class="ocr-result__head">
      <text class="ocr-result__tier">{{ view.tierLabel }}</text>
      <text class="ocr-result__confidence">最低置信度 {{ view.confidenceText }}</text>
    </view>
    <text class="ocr-result__hint">{{ view.tierHint }}</text>
    <text v-if="view.matchSummary !== ''" class="ocr-result__summary">
      {{ view.matchSummary }}
    </text>

    <view class="ocr-result__fields">
      <view
        v-for="field in view.fields"
        :key="field.fieldName"
        class="ocr-result__field"
        :data-field="field.fieldName"
        :data-field-tier="field.tier"
      >
        <text class="ocr-result__field-name">{{ field.fieldName }}</text>
        <text class="ocr-result__field-value">{{ field.value }}</text>
        <text class="ocr-result__field-confidence">{{ field.confidenceText }}</text>
      </view>
      <text v-if="view.fields.length === 0" class="ocr-result__hint">
        未提取到可用字段，需人工核对
      </text>
    </view>

    <text
      v-for="suggestion in view.suggestions"
      :key="suggestion"
      class="ocr-result__suggestion"
    >
      {{ suggestion }}
    </text>

    <!-- 三档处理态:三种文案 + 三个不同动作 -->
    <button
      v-if="view.tier === 'direct' && handling === 'pending'"
      class="ocr-result__action ocr-result__action--adopt"
      @click="emit('adopt')"
    >
      {{ view.actionLabel }}
    </button>
    <button
      v-else-if="view.tier === 'confirm' && handling === 'pending'"
      class="ocr-result__action ocr-result__action--confirm"
      @click="emit('confirm')"
    >
      {{ view.actionLabel }}
    </button>
    <view
      v-else-if="view.tier === 'correct' && handling === 'pending'"
      class="ocr-result__corrections"
    >
      <text class="ocr-result__label">
        按证照原件更正需要修改的字段（未改动的字段不提交）
      </text>
      <view v-for="field in view.fields" :key="field.fieldName" class="ocr-result__correction">
        <text class="ocr-result__field-name">{{ field.fieldName }}</text>
        <input
          class="ocr-result__input"
          :data-field="field.fieldName"
          :value="correctionValue(field)"
          @input="onCorrectionInput(field.fieldName, $event)"
        />
      </view>
      <button
        class="ocr-result__action ocr-result__action--correct"
        :disabled="correctionSubmitting"
        @click="emit('submit-corrections')"
      >
        {{ correctionSubmitting ? '提交中…' : view.actionLabel }}
      </button>
      <text v-if="correctionMessage !== ''" class="ocr-result__hint">{{ correctionMessage }}</text>
    </view>

    <text v-if="handling !== 'pending'" class="ocr-result__handled">{{ handledText }}</text>
    <text v-if="handlingMessage !== ''" class="ocr-result__hint">{{ handlingMessage }}</text>
    <text class="ocr-result__redline">AI 只标记，不自动采纳、不替你提交</text>
  </view>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ocrHandlingText } from './ocr'
import type { OcrFieldRow, OcrHandling, OcrResultViewModel } from './ocr'

const props = withDefaults(
  defineProps<{
    /** 结果视图模型:三档文案 / 字段行 / 契约给的人工核验提示 */
    view: OcrResultViewModel
    /** 人已做的处理;pending 时才呈现该档动作 */
    handling: OcrHandling
    /** 纠错草稿(字段名 → 人工值);只有被改动的字段会被提交 */
    correctionDraft: Record<string, string>
    correctionMessage?: string
    correctionSubmitting?: boolean
    /** 采纳/确认写服务端失败的原因(来自 describeRequestError),空串不渲染 */
    handlingMessage?: string
  }>(),
  { correctionMessage: '', correctionSubmitting: false, handlingMessage: '' },
)

const emit = defineEmits<{
  adopt: []
  confirm: []
  'update-correction': [fieldName: string, value: string]
  'submit-corrections': []
}>()

const handledText = computed(() => ocrHandlingText(props.handling))

const correctionValue = (field: OcrFieldRow): string =>
  props.correctionDraft[field.fieldName] ?? field.value

/** 小程序 input 事件的值在 `event.detail.value`;H5 / 单测里在 `event.target.value` */
const readInputValue = (event: Event): string => {
  const detail = (event as unknown as { detail?: { value?: unknown } }).detail
  if (typeof detail?.value === 'string') return detail.value
  const target = event.target as { value?: unknown } | null
  return typeof target?.value === 'string' ? target.value : ''
}

const onCorrectionInput = (fieldName: string, event: Event): void => {
  emit('update-correction', fieldName, readInputValue(event))
}
</script>

<style scoped>
.ocr-result {
  display: flex;
  flex-direction: column;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.ocr-result__head {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
}

.ocr-result__tier {
  font-size: 34rpx;
  font-weight: 600;
  color: #1f2937;
}

.ocr-result[data-tier='direct'] .ocr-result__tier {
  color: #1a7f37;
}

.ocr-result[data-tier='confirm'] .ocr-result__tier {
  color: #b26a00;
}

.ocr-result[data-tier='correct'] .ocr-result__tier {
  color: #d93025;
}

.ocr-result__confidence {
  font-size: 24rpx;
  color: #6b7280;
}

.ocr-result__hint {
  margin-top: 12rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
}

.ocr-result__summary {
  margin-top: 16rpx;
  font-size: 28rpx;
  color: #1f2937;
}

.ocr-result__fields {
  display: flex;
  flex-direction: column;
  margin-top: 24rpx;
  gap: 16rpx;
}

.ocr-result__field {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding: 16rpx 0;
  border-bottom: 1rpx solid #eef1f5;
}

.ocr-result__field-name {
  width: 40%;
  font-size: 26rpx;
  color: #4b5563;
}

.ocr-result__field-value {
  flex: 1;
  font-size: 26rpx;
  color: #1f2937;
  word-break: break-all;
}

.ocr-result__field-confidence {
  margin-left: 16rpx;
  font-size: 24rpx;
  color: #8c96a5;
}

.ocr-result__suggestion {
  margin-top: 12rpx;
  font-size: 26rpx;
  color: #b26a00;
}

.ocr-result__action {
  margin-top: 32rpx;
  padding: 0 48rpx;
  height: 76rpx;
  line-height: 76rpx;
  font-size: 28rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 38rpx;
}

.ocr-result__action::after {
  border: 0;
}

.ocr-result__action--adopt {
  background: #1a7f37;
}

.ocr-result__action--confirm {
  background: #b26a00;
}

.ocr-result__action--correct {
  background: #d93025;
}

.ocr-result__corrections {
  display: flex;
  flex-direction: column;
  margin-top: 24rpx;
}

.ocr-result__label {
  font-size: 26rpx;
  color: #4b5563;
}

.ocr-result__correction {
  display: flex;
  flex-direction: row;
  align-items: center;
  margin-top: 16rpx;
}

.ocr-result__input {
  flex: 1;
  margin-left: 16rpx;
  padding: 12rpx 16rpx;
  font-size: 26rpx;
  border: 1rpx solid #d1d5db;
  border-radius: 12rpx;
}

.ocr-result__handled {
  margin-top: 24rpx;
  font-size: 28rpx;
  font-weight: 600;
  color: #1a73e8;
}

.ocr-result__redline {
  margin-top: 16rpx;
  font-size: 22rpx;
  color: #8c96a5;
}
</style>
