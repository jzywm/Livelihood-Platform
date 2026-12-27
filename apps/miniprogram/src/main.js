import { createSSRApp } from 'vue'
import App from './App.vue'
// #ifdef H5
import { installH5HostRuntime } from './runtime/uni-h5'
// #endif
import { installMiniProgramDataChannel } from './demo'
import { installSession } from './session'
import { installRouteGuard, redirectToLoginWithReturn } from './router'

// #ifdef H5
// H5 打包产物的 window.uni 是空占位对象，真实 API 从 @dcloudio/uni-h5 导出；
// 先注册宿主运行时，后面的会话、路由守卫与请求层都经 runtime/uni.ts 取用。
// 微信小程序构建会条件编译剥离本块，继续使用宿主注入的 uni 标识符。
installH5HostRuntime()
// #endif

/**
 * 应用入口一次接线(任务 1.5;R4 / R6-c)。
 *
 * 顺序固定为「数据通道 → 会话 → 路由守卫」:
 * 1. `installMiniProgramDataChannel()`:传输注入层的唯一入口(`src/demo/index.ts`)。
 *    `VITE_MP_DEMO_ENABLED` 关闭(默认)时它内部回落到真实 `uni.request` 适配器,
 *    开启时装配「演示优先 + 真实兜底」的适配器——因此入口 MUST NOT 直接调
 *    `installMiniProgramTransport()`,否则演示通道永远不会被装配;
 * 2. `installSession()`:注入令牌来源与静默换发钩子(换发钩子由适配器在请求时读取,
 *    所以必须排在数据通道之后);会话失效时经守卫跳登录页并记录来路;
 * 3. `installRouteGuard()`:挂导航拦截器,未登录点 tab / 跳转在发出前就被引导到登录页。
 *
 * 各页 onLoad / onShow 的 `usePageGuard` 是第三重兜底(覆盖直接打开 URL 的场景)。
 */
let runtimeInstalled = false

const installRuntime = () => {
  if (runtimeInstalled) return
  runtimeInstalled = true
  installMiniProgramDataChannel()
  installSession({ redirectToLogin: redirectToLoginWithReturn })
  installRouteGuard()
}

export function createApp() {
  installRuntime()
  const app = createSSRApp(App)
  return { app }
}
