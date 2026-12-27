/**
 * H5 宿主运行时装配（PRD34 3.x 后续）。
 *
 * H5 打包后 `window.uni` 只是编译器放置的空占位对象，真实的 `request` / 导航 / 存储等
 * API 由 `@dcloudio/uni-h5` 的命名导出提供。这里只装配本工程经 `runtime/uni.ts`
 * 实际取用的那部分 API，再由 H5 入口注册到统一出口；微信小程序端不走本文件。
 */

import {
  addInterceptor,
  createMapContext,
  getCurrentPages,
  getStorageSync,
  navigateBack,
  navigateTo,
  reLaunch,
  removeStorageSync,
  request,
  setStorageSync,
  switchTab,
} from '@dcloudio/uni-h5'
import { setHostRuntime } from './uni'

/**
 * H5 宿主运行时对象。
 *
 * 字段与微信端 `uni` 上同名 API 对应，只收 `runtime/uni.ts` 的调用方实际取用的能力；
 * `request` 交给 `request/transport.ts` 继续复用既有请求层与错误语义。
 */
export const h5HostRuntime = {
  request,
  navigateTo,
  navigateBack,
  switchTab,
  reLaunch,
  getCurrentPages,
  addInterceptor,
  getStorageSync,
  setStorageSync,
  removeStorageSync,
  createMapContext,
} as const

/** 在 H5 应用入口调用一次，注册 H5 宿主运行时供 `runtime/uni.ts` 统一读取 */
export const installH5HostRuntime = (): void => {
  setHostRuntime(h5HostRuntime)
}
