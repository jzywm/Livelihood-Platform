<template>
  <view class="login">
    <view class="login__tabs">
      <button
        class="login__tab login__tab--login"
        :class="{ 'login__tab--active': state.mode === 'login' }"
        @click="onSwitchMode('login')"
      >
        登录
      </button>
      <button
        class="login__tab login__tab--register"
        :class="{ 'login__tab--active': state.mode === 'register' }"
        @click="onSwitchMode('register')"
      >
        注册
      </button>
    </view>
    <text class="login__title">{{ state.mode === 'register' ? '注册' : '登录' }}</text>
    <text class="login__return">{{ returnText }}</text>
    <text v-if="isRegister" class="login__role">注册角色：消费者（固定）</text>
    <text v-if="state.successMessage" class="login__message login__message--success">
      {{ state.successMessage }}
    </text>

    <!--
      四态容器:挑战获取中 = 骨架、获取失败 = 错误态(带重试)、就绪 = 表单。
      spec「登录页闭环」的失败可重试入口就在这里,页面不再自写一套加载/错误壳。
    -->
    <DataState :state="captchaState" :error-kind="state.challengeErrorKind" :on-retry="onRefresh">
      <view v-if="isRegisterPolling" class="login__pending">
        <text class="login__pending-title">实名认证中</text>
        <text class="login__pending-desc">系统正在自动完成演示实名，请稍候…</text>
      </view>

      <view v-else-if="isRegisterFailed" class="login__failure">
        <text class="login__message">{{ state.message }}</text>
        <button class="login__retry" @click="onRetryRegister">重试</button>
      </view>

      <view v-else class="login__form">
        <view class="login__field">
          <text class="login__label">手机号</text>
          <input
            v-model="state.mobile"
            class="login__input"
            type="number"
            maxlength="11"
            placeholder="请输入 11 位手机号"
          />
          <text v-if="state.mobileError" class="login__error">{{ state.mobileError }}</text>
        </view>

        <view class="login__field">
          <text class="login__label">人机验证</text>
          <view class="login__captcha">
            <!--
              图片地址按契约取:IMAGE 分支优先 `image`,缺省回退 `backgroundImage`;
              两者都缺省时只显示占位文案,不臆造图片。「换一张」始终保留(重取挑战)。
            -->
            <image
              v-if="captchaImage !== null"
              class="login__captcha-image"
              :src="captchaImage"
              mode="widthFix"
            />
            <text v-else class="login__captcha-hint">{{ CAPTCHA_IMAGE_MISSING_MESSAGE }}</text>
            <button class="login__ghost" @click="onRefresh">换一张</button>
          </view>
          <input
            v-model="state.code"
            class="login__input"
            maxlength="8"
            placeholder="请输入图形验证码"
          />
          <text v-if="state.codeError" class="login__error">{{ state.codeError }}</text>
        </view>

        <text v-if="state.message" class="login__message">{{ state.message }}</text>

        <button class="login__submit" :disabled="state.submitting" @click="onPrimary">
          {{ primaryText }}
        </button>
      </view>
    </DataState>

    <!-- 挑战获取失败时,DataState 错误态给出网络/服务两档标题与重试;此处补一行 describeRequestError 的原文 -->
    <text v-if="state.phase === 'failed' && state.message" class="login__error-detail">
      {{ state.message }}
    </text>

    <!-- 演示入口，仅演示开关开启时渲染（VITE_MP_DEMO_ENABLED === 'true' 且非生产构建）；不得作为生产登录入口 -->
    <text v-if="demoEnabled" class="login__demo-hint">
      演示会话：非真实登录，不经过手机号与人机验证
    </text>
    <button v-if="demoEnabled" class="login__demo" @click="onDemoLogin">演示：完成登录</button>
  </view>
</template>

<script setup lang="ts">
/**
 * P-01 登录页(任务 2.1;spec「登录页闭环」)。
 *
 * 页面只做装配:两步登录的状态机、票据一次性与落点判定全在 `./logic`(可单测),
 * 这里只负责把 `state` 包成响应式、把按钮接到控制器上。
 *
 * - 取数只经 `./logic` → `src/request`(页面目录禁止直连 `uni.request`);
 * - 会话写入与来路回跳复用 `src/session` / `src/router` 的既有能力,本页不碰存储键;
 * - 演示按钮是 1.5 留下的入口,**保留**且仍只在演示开关打开时渲染,不承担生产登录。
 */
import { computed, onBeforeUnmount, reactive, ref } from 'vue'
import { onLoad } from '@dcloudio/uni-app'
import DataState from '../../components/states/DataState.vue'
import { readReturnToFromQuery, resolvePostLoginRoute } from '../../router'
import { completeDemoLogin, shouldRenderDemoLoginButton } from './demo-session'
import {
  CAPTCHA_IMAGE_MISSING_MESSAGE,
  createInitialLoginState,
  createLoginController,
  resolveCaptchaImage,
} from './logic'
import type { LoginMode } from './logic'

const state = reactive(createInitialLoginState())
const recorded = ref<string | null>(null)
const demoEnabled = shouldRenderDemoLoginButton()
const controller = createLoginController({
  state,
  readReturnTo: () => recorded.value,
})

/** DataState 的三档:加载中 / 获取失败 / 就绪(本页无空态与无权限态) */
const captchaState = computed<'loading' | 'error' | 'ready'>(() => {
  if (state.phase === 'failed') return 'error'
  if (state.phase === 'ready') return 'ready'
  return 'loading'
})

/** 图形验证码图片:优先契约 `image`,缺省回退 `backgroundImage`;都没有则 `null`(显示占位) */
const captchaImage = computed(() => resolveCaptchaImage(state.challenge))

const isRegister = computed(() => state.mode === 'register')

/** 注册提交后等待实名结果;`failed` 时展示失败提示与重试入口 */
const isRegisterPolling = computed(
  () => state.mode === 'register' && state.registrationPhase === 'polling',
)
const isRegisterFailed = computed(
  () => state.mode === 'register' && state.registrationPhase === 'failed',
)

const returnText = computed(() =>
  state.mode === 'register'
    ? '注册完成后将回到登录视图：使用新手机号重新登录'
    : recorded.value === null
      ? '无有效来路：登录成功后将进入首页'
      : `登录成功后将返回来路：${resolvePostLoginRoute(recorded.value)}`,
)

const primaryText = computed(() => {
  if (state.submitting) return state.mode === 'register' ? '注册中…' : '登录中…'
  if (state.needsRefetch) return '重新获取验证码'
  return state.mode === 'register' ? '注册' : '登录'
})

const onRefresh = (): void => {
  void controller.refreshChallenge()
}

/** 主按钮:票据已作废时先换一张验证码,否则按当前视图提交登录/注册 */
const onPrimary = async (): Promise<void> => {
  if (state.needsRefetch) {
    await controller.refreshChallenge()
    return
  }
  if (state.mode === 'register') {
    await controller.submitRegister()
    return
  }
  await controller.submit()
}

const onSwitchMode = (mode: LoginMode): void => {
  controller.setMode(mode)
}

const onRetryRegister = async (): Promise<void> => {
  await controller.retryRegistration()
}

onLoad((query) => {
  // 来路只来自守卫写入的 `redirect` 参数;本页不自行拼接(1.5 的红线)
  recorded.value = readReturnToFromQuery(query)
  void controller.refreshChallenge()
})

// 页面卸载时停止实名轮询,避免离开后仍有 status 请求在跑(H5 与 MP 都会触发)
onBeforeUnmount(() => {
  controller.dispose()
})

const onDemoLogin = (): void => {
  completeDemoLogin(recorded.value)
}
</script>

<style>
.login {
  display: flex;
  flex-direction: column;
  gap: 16rpx;
  padding: 64rpx 40rpx;
}
.login__title {
  font-size: 48rpx;
  font-weight: bold;
}
.login__tabs {
  display: flex;
  gap: 16rpx;
}
.login__tab {
  flex: 1;
  height: 72rpx;
  line-height: 72rpx;
  font-size: 28rpx;
  color: #2f6fed;
  background-color: #eef4ff;
  border-radius: 36rpx;
}
.login__tab::after {
  border: 0;
}
.login__tab--active {
  color: #ffffff;
  background-color: #2f6fed;
}
.login__return {
  font-size: 28rpx;
  color: #333;
}
.login__role {
  font-size: 26rpx;
  color: #4b5563;
}
.login__form {
  display: flex;
  flex-direction: column;
  gap: 32rpx;
}
.login__field {
  display: flex;
  flex-direction: column;
  gap: 12rpx;
}
.login__label {
  font-size: 28rpx;
  color: #1f2937;
}
.login__input {
  box-sizing: border-box;
  height: 88rpx;
  padding: 0 24rpx;
  font-size: 30rpx;
  background-color: #f5f7fa;
  border-radius: 16rpx;
}
.login__captcha {
  display: flex;
  align-items: center;
  gap: 24rpx;
}
.login__captcha-image {
  width: 260rpx;
  border-radius: 12rpx;
}
.login__captcha-hint {
  flex: 1;
  font-size: 24rpx;
  color: #8c96a5;
}
.login__ghost {
  flex-shrink: 0;
  height: 64rpx;
  line-height: 64rpx;
  padding: 0 24rpx;
  font-size: 26rpx;
  color: #2f6fed;
  background-color: #eef4ff;
  border-radius: 32rpx;
}
.login__error,
.login__message {
  font-size: 26rpx;
  color: #d93025;
}
.login__message--success {
  color: #188038;
}
.login__pending,
.login__failure {
  display: flex;
  flex-direction: column;
  gap: 24rpx;
  padding: 40rpx 0;
}
.login__pending-title {
  font-size: 32rpx;
  font-weight: 600;
  color: #1f2937;
}
.login__pending-desc {
  font-size: 26rpx;
  color: #6b7280;
}
.login__retry {
  height: 88rpx;
  line-height: 88rpx;
  font-size: 30rpx;
  color: #ffffff;
  background-color: #2f6fed;
  border-radius: 44rpx;
}
.login__retry::after {
  border: 0;
}
.login__error-detail {
  margin-top: 16rpx;
  font-size: 22rpx;
  color: #8c96a5;
}
.login__submit {
  height: 88rpx;
  line-height: 88rpx;
  font-size: 30rpx;
  color: #ffffff;
  background-color: #2f6fed;
  border-radius: 44rpx;
}
.login__submit::after {
  border: 0;
}
.login__demo-hint {
  margin-top: 24rpx;
  font-size: 24rpx;
  color: #c47f00;
}
.login__demo {
  margin-top: 8rpx;
  background-color: #2f6fed;
  color: #fff;
  font-size: 28rpx;
}
</style>
