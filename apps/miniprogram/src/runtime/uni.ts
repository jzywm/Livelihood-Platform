/**
 * 小程序运行时能力统一出口（change: fix-miniprogram-uni-runtime；design D1–D3）。
 *
 * 小程序端取用宿主注入的运行时能力（导航、页面栈、本地存储、网络请求、地图上下文等）
 * 只经本模块。宿主 `uni` 在微信小程序里由运行时装在模块作用域可见的位置，不挂在
 * 全局对象上，因此直接引用 `uni` 标识符可以取到。
 *
 * H5 例外：H5 打包后 `window.uni` 只是空占位对象，真实 API 由 `@dcloudio/uni-h5`
 * 模块导出（编译器只为 `uni.<方法>` 成员访问注入命名导出）；只读裸 `uni` 取不到
 * 任何能力。H5 应用入口因此经 `setHostRuntime` 把官方 API 对象注册进来；微信小程序
 * 端不注册，仍走宿主注入的 `uni` 标识符；单测用 `setRuntimeForTest` 注入替身。
 *
 * 语义：
 * - `getRuntime(source)`：严约束调用方，取不到立即抛带来源的 `RuntimeUnavailableError`；
 * - `tryRuntime(source)`：保持各读取函数原有的「取不到返回 null」降级语义。测试模式
 *   （`import.meta.env.MODE === 'test'`）静默返回 null；非测试模式经既有错误通道
 *   `console.error` 上报一次（同一来源在会话内只报一次），再返回 null；
 * - `setHostRuntime(runtime)`：H5 应用入口注册官方 API 对象；优先于宿主 `uni`，
 *   但排在单测注入替身之后；
 * - `setRuntimeForTest` / `resetRuntimeForTest`：供单测经同一出口注入替身，不写宿主全局。
 *
 * 上报通道说明：项目内既有日志出口是请求层的 `console.info`（`src/request/logger.ts`），
 * 其字段白名单只收路径 / 状态码 / traceId；本模块的「运行时缺失」是启动期错误，
 * 沿用平台既有 `console.error`，只输出来源标识，不新增上报链路、不输出令牌或请求数据。
 */

/** 取不到宿主运行时能力时抛出的错误，`source` 指向取用方模块路径 */
export class RuntimeUnavailableError extends Error {
  readonly source: string

  constructor(source: string) {
    super(`小程序运行时能力不可用（来源：${source}）`)
    this.name = 'RuntimeUnavailableError'
    this.source = source
  }
}

/**
 * 宿主 `uni` 的类型声明。
 *
 * 这里只在类型层声明同名标识符，运行时仍解析到宿主装在作用域里的 `uni`；
 * 避免把 `@dcloudio/types` 的整棵命名空间带进逻辑层单测。
 */
declare const uni: unknown

/** 单测注入的替身；为 null / undefined 表示未注入 */
let injectedRuntime: unknown = null

/** 平台入口注册的宿主运行时（H5 专用）；为 null / undefined 表示未注册 */
let registeredHostRuntime: unknown = null

/** 本次会话内已上报过的来源，用于按来源去重 */
const reportedSources = new Set<string>()

/** 是否运行在测试模式（Vitest 下 `MODE` 为 `test`） */
const isTestMode = (): boolean => import.meta.env.MODE === 'test'

/**
 * 读宿主运行时；宿主未提供时返回 null。
 *
 * 注册的 H5 宿主运行时优先于裸 `uni`：H5 的 `window.uni` 为空占位对象，
 * 不能把它误当成可用运行时。微信小程序端不注册，仍读 `uni` 标识符。
 */
const readHostRuntime = (): unknown => {
  if (registeredHostRuntime !== null) return registeredHostRuntime
  if (typeof uni === 'undefined') return null
  return uni
}

/** 解析当前运行时能力：注入替身优先，其次注册的宿主运行时，最后宿主 `uni` */
const resolveRuntime = <T>(): T | null => {
  const runtime = injectedRuntime ?? readHostRuntime()
  if (runtime === null || runtime === undefined) return null
  return runtime as T
}

/** 非测试模式按来源去重上报一次运行时缺失；测试模式不上报 */
const reportUnavailable = (source: string): void => {
  if (isTestMode()) return
  if (reportedSources.has(source)) return
  reportedSources.add(source)
  console.error(`[miniprogram-runtime] 运行时能力不可用（来源：${source}）`)
}

/**
 * 取用宿主运行时能力；取不到抛出带来源的 `RuntimeUnavailableError`。
 *
 * 需要强约束的调用方使用本函数；保持静默降级语义的既有调用方使用 `tryRuntime`。
 */
export const getRuntime = <T = unknown>(source: string): T => {
  const runtime = resolveRuntime<T>()
  if (runtime === null) throw new RuntimeUnavailableError(source)
  return runtime
}

/**
 * 尝试取用宿主运行时能力；取不到返回 null。
 *
 * 测试模式（`import.meta.env.MODE === 'test'`）静默返回 null，不触发上报；
 * 非测试模式按来源去重，同一来源在本次会话内最多经 `console.error` 上报一次。
 */
export const tryRuntime = <T = unknown>(source: string): T | null => {
  const runtime = resolveRuntime<T>()
  if (runtime !== null) return runtime
  reportUnavailable(source)
  return null
}

/**
 * 平台入口注册宿主运行时（目前仅 H5 应用入口调用）。
 *
 * 不写宿主全局对象；H5 入口把 `@dcloudio/uni-h5` 的命名导出装配成运行时对象后
 * 经此注册。传 null / undefined 等价于未注册。微信小程序端不调用本函数。
 */
export const setHostRuntime = (runtime: unknown): void => {
  registeredHostRuntime = runtime ?? null
}

/** 单测注入运行时替身；传 null / undefined 等价于未注入 */
export const setRuntimeForTest = (runtime: unknown): void => {
  injectedRuntime = runtime
}

/** 单测复位：清空注入替身、注册的宿主运行时与按来源去重的上报记录，避免用例间串味 */
export const resetRuntimeForTest = (): void => {
  injectedRuntime = null
  registeredHostRuntime = null
  reportedSources.clear()
}
