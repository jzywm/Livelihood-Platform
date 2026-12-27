/**
 * `@dcloudio/uni-h5` 的本地最小类型声明。
 *
 * 运行包只随发布携带 `dist` 下的 ESM 产物，不带 `.d.ts`；本工程只用
 * `runtime/uni-h5.ts` 把命名导出装配成运行时对象，具体能力由各调用方的
 * `tryRuntime<T>` 形状约束，因此这里只声明导出存在。
 */
declare module '@dcloudio/uni-h5' {
  export const request: unknown
  export const navigateTo: unknown
  export const navigateBack: unknown
  export const switchTab: unknown
  export const reLaunch: unknown
  export const getCurrentPages: unknown
  export const addInterceptor: unknown
  export const getStorageSync: unknown
  export const setStorageSync: unknown
  export const removeStorageSync: unknown
  export const createMapContext: unknown
}
