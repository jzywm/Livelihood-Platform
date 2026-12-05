<template>
  <view class="ocr-page">
    <view class="ocr-page__head">
      <text class="ocr-page__title">证照上传</text>
      <text class="ocr-page__subtitle">AI 只标记，是否采纳由你确认（R-05 / C8）</text>
    </view>

    <!--
      上传区:请求体只取契约 OcrRequest 的 imageKey / docType / scene,
      不新增字段;证照类型选项 = 契约 DocType 的三个枚举值。
    -->
    <view class="ocr-page__panel" data-region="upload">
      <text class="ocr-page__label">证照类型</text>
      <view class="ocr-page__docs">
        <button
          v-for="option in DOC_TYPE_OPTIONS"
          :key="option.value"
          class="ocr-page__doc"
          :class="{ 'ocr-page__doc--active': docType === option.value }"
          :data-doc-type="option.value"
          @click="selectDocType(option.value)"
        >
          {{ option.label }}
        </button>
      </view>
      <button class="ocr-page__pick" @click="chooseImage">
        {{ imageName === '' ? '选择证照图片' : imageName }}
      </button>
      <button class="ocr-page__submit" :disabled="!canSubmit" @click="submit">
        提交 OCR 核验
      </button>
      <text class="ocr-page__hint">{{ uploadHint }}</text>
    </view>

    <!-- 提交中 / 错误 / 无权限交给 DataState(R8);成功结果走插槽 -->
    <DataState
      :state="dataState"
      :error-kind="errorKind"
      :permission-reason="permissionReason"
      :on-retry="retry"
    >
      <!-- 轮询中:进度取自契约 TaskResult.progress;终态后由状态机停止 -->
      <view v-if="phase === 'polling'" class="ocr-page__panel" data-region="polling">
        <text class="ocr-page__label">正在识别证照</text>
        <text class="ocr-page__hint">已查询 {{ attempts }} 次 · 进度 {{ progress }}%</text>
        <text class="ocr-page__hint">任务到终态后自动停止查询</text>
      </view>

      <!-- 结果:三档处理态由 OcrResultView 呈现 -->
      <OcrResultView
        v-else-if="resultView !== null"
        :view="resultView"
        :handling="handling"
        :correction-draft="correctionDraft"
        :correction-message="correctionMessage"
        :correction-submitting="correctionSubmitting"
        :handling-message="handlingMessage"
        @adopt="adopt"
        @confirm="confirm"
        @update-correction="updateCorrection"
        @submit-corrections="submitCorrections"
      />

      <!-- 空闲:说明本页动作边界 -->
      <view v-else class="ocr-page__panel" data-region="idle">
        <text class="ocr-page__hint">
          选择证照图片并提交，识别结果按置信度分三档呈现；低置信结果需人工更正
        </text>
      </view>
    </DataState>

    <!--
      DataState 给通用标题，具体原因(未认证 / 限流 / 服务端信封 message)由本行展示，
      文案来自 describeRequestError(R8),不在页面另造业务码文案表。
    -->
    <text v-if="dataState === 'error' && failureMessage !== ''" class="ocr-page__failure">
      {{ failureMessage }}
    </text>
  </view>
</template>

<script setup lang="ts">
/**
 * P-08 证照上传页入口(任务 2.9;可选页)。
 *
 * 职责只有三件:装登录守卫、建状态机、把小程序页面生命周期接到状态机的
 * `onHide` / `onShow` / `onUnload`(隐藏即停轮询、卸载即清理)。
 * 取数与轮询逻辑在 `ocr-data.ts` / `use-ocr.ts`,结果渲染在 `OcrResultView.vue`(R8)。
 */
import { onHide, onLoad, onShow, onUnload } from '@dcloudio/uni-app'
import DataState from '../../../components/states/DataState.vue'
import OcrResultView from './OcrResultView.vue'
import { DOC_TYPE_OPTIONS } from './ocr'
import { createOcrController } from './use-ocr'
import { usePageGuard } from '../../_shell/use-page-guard'
import { PAGE_PATHS } from '../../../router'

usePageGuard(PAGE_PATHS.merchantOcr)

const controller = createOcrController()
const {
  phase,
  dataState,
  docType,
  imageName,
  canSubmit,
  uploadHint,
  attempts,
  progress,
  resultView,
  handling,
  handlingMessage,
  correctionDraft,
  correctionMessage,
  correctionSubmitting,
  errorKind,
  permissionReason,
  failureMessage,
  selectDocType,
  chooseImage,
  submit,
  retry,
  adopt,
  confirm,
  updateCorrection,
  submitCorrections,
} = controller

/** 重进带任务号时按服务端状态恢复结果与已采纳结论(逻辑见 `use-ocr.ts` 的 `resume`) */
onLoad((query) => {
  const taskId = typeof query?.taskId === 'string' ? query.taskId : ''
  if (taskId !== '') void controller.resume(taskId)
})
onHide(() => controller.onHide())
onShow(() => controller.onShow())
onUnload(() => controller.onUnload())
</script>

<style scoped>
.ocr-page {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  padding: 32rpx;
  gap: 24rpx;
  background: #f5f6f8;
}

.ocr-page__head {
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}

.ocr-page__title {
  font-size: 44rpx;
  font-weight: 600;
  color: #1f2937;
}

.ocr-page__subtitle {
  font-size: 24rpx;
  color: #6b7280;
}

.ocr-page__panel {
  display: flex;
  flex-direction: column;
  padding: 32rpx;
  background: #ffffff;
  border-radius: 24rpx;
  box-shadow: 0 8rpx 24rpx rgba(31, 41, 55, 0.06);
}

.ocr-page__label {
  font-size: 28rpx;
  font-weight: 600;
  color: #1f2937;
}

.ocr-page__docs {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  margin-top: 16rpx;
  gap: 16rpx;
}

.ocr-page__doc {
  margin: 0;
  padding: 0 28rpx;
  height: 64rpx;
  line-height: 64rpx;
  font-size: 26rpx;
  color: #4b5563;
  background: #eef1f5;
  border: 0;
  border-radius: 32rpx;
}

.ocr-page__doc::after {
  border: 0;
}

.ocr-page__doc--active {
  color: #ffffff;
  background: #1a73e8;
}

.ocr-page__pick {
  margin-top: 24rpx;
  padding: 0 32rpx;
  height: 80rpx;
  line-height: 80rpx;
  font-size: 28rpx;
  color: #1a73e8;
  background: #f0f6ff;
  border: 1rpx solid #bfd6fb;
  border-radius: 16rpx;
}

.ocr-page__pick::after {
  border: 0;
}

.ocr-page__submit {
  margin-top: 24rpx;
  height: 84rpx;
  line-height: 84rpx;
  font-size: 30rpx;
  color: #ffffff;
  background: #1a73e8;
  border: 0;
  border-radius: 42rpx;
}

.ocr-page__submit::after {
  border: 0;
}

.ocr-page__submit[disabled] {
  color: #ffffff;
  background: #b9c6da;
}

.ocr-page__hint {
  margin-top: 12rpx;
  font-size: 26rpx;
  line-height: 1.6;
  color: #6b7280;
}

.ocr-page__failure {
  font-size: 26rpx;
  color: #d93025;
}
</style>
