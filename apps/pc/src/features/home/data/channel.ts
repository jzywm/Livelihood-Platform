/**
 * 首页取数通道(openspec 变更 add-frontend-home-page · 任务 3.2 / 3.3)。
 *
 * 本模块是首页五个数据区(g-03)取数的**唯一分流点**,只保留一件事:
 * **dev 环境 mock 开关**——后端未实现的服务(cred / trace / ticket / prod 均无 src,
 * 网关也只放行 acc)在 `import.meta.env.DEV` 下走契约形状占位数据;生产构建走真实
 * 契约端点。占位数据只允许出现在 `features/home/data/*.ts` 的注入层,**MUST NOT**
 * 写进页面组件(add-frontend-api-layer 的同口径要求)。
 *
 * 任务 3.3 收口后:
 * - 查询键不再由本模块提供。六组键已合并进 `apps/pc/src/query/keys.ts` 的 `queryKeys`
 *   (成员名 = 端点函数名,`add-frontend-api-layer` 已归档并覆盖这 6 个端点),带参数的
 *   查询用 `withQueryParams(键根, 参数)` 把参数并进键——首页不再有第二套查询键;
 * - 真实分支一律调 `@minsheng/api-client` 的端点函数(内部经唯一的 `request()`),
 *   本模块与各注入层都不再出现契约路径字面量;
 * - 失败不静默:两条路径都抛 `ApiError`,由 `useApiQuery` → `DataStateBoundary`
 *   统一表达四态(platform-frontend-engineering「每个数据区域覆盖四态」)。
 */
import { ApiError } from '@minsheng/api-client'

/**
 * 是否处于「后端未实现、按契约占位」的开发态。
 *
 * 判据是 Vite 的 `DEV`(dev server 与测试为 true,`vite build` 产物为 false),而不是新造
 * 一个 VITE_* 变量:新变量须在建 `.env.example` 模板并到 `docs/联调口径/env.md` 登记 E-xx
 * (integration-contract 口径),而本开关在语义上等价于「开发态」,不引入新的部署差异项。
 */
export function isDevMockMode(): boolean {
  // 非 Vite 环境(如 node 直跑)下 import.meta.env 可能缺失,按「非 mock」安全降级
  const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env
  return env?.DEV === true
}

/**
 * 契约形状的占位数据在开发态替代真实端点调用。
 *
 * 调用方**必须同时提供** `real`:生产构建永远走真实契约路径,不允许只有 mock 分支的
 * 数据区进入交付物(否则等于把假数据写进页面)。
 *
 * 第三个参数 `isDev` 只为**可测试性**而存在:缺省取运行环境判定(`isDevMockMode()`),
 * 测试可显式传入布尔把分流确定化——`vi.stubEnv('DEV', …)` 在本仓 vitest 环境里改不动
 * 已注入的 `import.meta.env`,靠环境桩驱动的用例会假绿/假红(2026-11-17 实测)。
 *
 * @param real 真实取数:调 `@minsheng/api-client` 的端点函数(内部经 `request()`)
 * @param mock 占位取数:返回逐字对齐契约 schema 的条目
 * @param isDev 是否走占位分支,缺省按运行环境判定
 */
export function withDevMock<T>(
  real: () => Promise<T>,
  mock: () => Promise<T>,
  isDev: boolean = isDevMockMode(),
): () => Promise<T> {
  return () => (isDev ? mock() : real())
}

/**
 * 构造一条「契约未对齐」的失败,用于真实路径尚未接通时的显式报错,禁止返回空数组冒充成功。
 * 页面据此进入错误态(原因 + 重试),而不是把「没数据」和「没实现」混为一谈。
 */
export function notImplemented(feature: string): ApiError {
  return new ApiError(`${feature} 接口后端未交付`, { kind: 'business', code: 5000 })
}