<template>
  <view class="login">
    <text class="login__title">登录</text>
    <text class="login__return">{{ returnText }}</text>

    <!--
      四态容器:挑战获取中 = 骨架、获取失败 = 错误态(带重试)、就绪 = 表单。
      spec「登录页闭环」的失败可重试入口就在这里,页面不再自写一套加载/错误壳。
    -->
    <DataState :state="captchaState" :error-kind="state.challengeErrorKind" :on-retry="onRefresh">
      <view class="login__form">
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
import { computed, reactive, ref } from 'vue'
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

const returnText = computed(() =>
  recorded.value === null
    ? '无有效来路：登录成功后将进入首页'
    : `登录成功后将返回来路：${resolvePostLoginRoute(recorded.value)}`,
)

const primaryText = computed(() => {
  if (state.submitting) return '登录中…'
  if (state.needsRefetch) return '重新获取验证码'
  return '登录'
})

const onRefresh = (): void => {
  void controller.refreshChallenge()
}

/** 主按钮:票据已作废时先换一张验证码,否则提交两步登录 */
const onPrimary = async (): Promise<void> => {
  if (state.needsRefetch) {
    await controller.refreshChallenge()
    return
  }
  await controller.submit()
}

onLoad((query) => {
  // 来路只来自守卫写入的 `redirect` 参数;本页不自行拼接(1.5 的红线)
  recorded.value = readReturnToFromQuery(query)
  void controller.refreshChallenge()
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
.login__return {
  font-size: 28rpx;
  color: #333;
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
