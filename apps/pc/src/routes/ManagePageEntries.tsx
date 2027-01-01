/**
 * 经营端六页的 **pageId 薄装配层**（openspec 变更 add-manage-backoffice-pages · 任务 7.1）。
 *
 * 为什么需要这一层：`routes/pages.ts` 的映射只回答「pageId → 组件」，路由生成侧
 * （`routes/router.tsx`）不向页面传任何 props；而 M-01 / M-03 / M-04 的页面接口要求
 * 显式 `merchantId`（design.md D8：会话 store 只有 `userId`，契约无「我的商户编号」端点，
 * 页面 MUST NOT 用 `userId` 冒充商户主体）。父 agent 裁决的试点演示入口是地址栏
 * `?merchantId=`：由本层读取、校验后作为 `merchantId` 传入页面。
 *
 * 边界（本文件只做装配，不改页面）：
 * - 六个页面文件由其他组并行维护，页面保持纯 props 接口；本文件**禁止**出现任何业务逻辑；
 * - M-22 / M-25 / M-41 的页面接口不接收 `merchantId`（商品/订单按当前登录主体取数，
 *   秒杀配置是平台活动列表），因此这三次装配只负责「挂载页面」，不向页面塞未知 prop；
 * - 页面组件用 `lazy()` 在本文件内按需加载：`pages.ts` 里六条映射都指向本模块，
 *   若本文件静态 import 六个页面，会把六页打进同一个 chunk；改成页面级 `lazy()`
 *   后仍保持每页独立 chunk（design.md Risks「路由懒加载」的既有口径）。
 *
 * 商户编号校验口径（父 agent 裁决原文）：`useSearchParams` 读 `?merchantId=`，
 * 仅接受 `/^[A-Za-z0-9_-]{1,64}$/`，不合法按「未提供」处理（传 `undefined`，
 * 页面据此展示「商户编号未就绪」且不发请求）。不做 trim / 大小写归一：地址栏原值
 * 即演示入参，避免把 ` m_1 ` 这类脏值「修好」成另一个编号。
 */
import { lazy } from 'react'
import { useSearchParams } from 'react-router-dom'

/**
 * 商户编号入参白名单（design.md D8 父 agent 裁决）：1~64 位字母、数字、下划线、连字符。
 * 不合法一律按「未提供」处理，既避免路径段注入，也避免把非法值当编号发给 CRED。
 */
export const MERCHANT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/**
 * 解析 `?merchantId=` 的原始值：合法则原样返回，缺失 / 非法返回 `undefined`。
 * 抽成纯函数是为了让「合法与非法取值」可被单测直接覆盖，不必靠渲染页面反推。
 */
export function parseMerchantIdParam(raw: string | null | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined
  return MERCHANT_ID_PATTERN.test(raw) ? raw : undefined
}

/** 当前地址栏里的商户编号（未提供 / 不合法 → `undefined`） */
function useMerchantIdParam(): string | undefined {
  const [searchParams] = useSearchParams()
  return parseMerchantIdParam(searchParams.get('merchantId'))
}

// 六页各自一个 lazy：保持每页独立 chunk（见文件头「边界」第 3 条）
const ManageDashboardPage = lazy(() =>
  import('../pages/ManageDashboardPage').then((module) => ({
    default: module.ManageDashboardPage,
  })),
)
const ManageOnboardPage = lazy(() =>
  import('../pages/ManageOnboardPage').then((module) => ({ default: module.ManageOnboardPage })),
)
const ManageProfilePage = lazy(() =>
  import('../pages/ManageProfilePage').then((module) => ({ default: module.ManageProfilePage })),
)
const ManageLicensePage = lazy(() =>
  import('../pages/ManageLicensePage').then((module) => ({ default: module.ManageLicensePage })),
)
const ManageProductsPage = lazy(() =>
  import('../pages/ManageProductsPage').then((module) => ({ default: module.ManageProductsPage })),
)
const ManageOrdersPage = lazy(() =>
  import('../pages/ManageOrdersPage').then((module) => ({ default: module.ManageOrdersPage })),
)
const ManageSeckillPage = lazy(() =>
  import('../pages/ManageSeckillPage').then((module) => ({ default: module.ManageSeckillPage })),
)

/** M-01 经营工作台：证照指标需要 `merchantId`，由地址栏试点入参承接（D8） */
export function ManageDashboardEntry() {
  const merchantId = useMerchantIdParam()
  return <ManageDashboardPage merchantId={merchantId} />
}

/** M-02 商户入驻：页面不依赖地址栏入参，本装配只负责挂载 */
export function ManageOnboardEntry() {
  return <ManageOnboardPage />
}

/** M-03 我的店铺/档案维护：档案与价目表都按 `merchantId` 取数（D8） */
export function ManageProfileEntry() {
  const merchantId = useMerchantIdParam()
  return <ManageProfilePage merchantId={merchantId} />
}

/** M-04 证照上传 / OCR 预审：CRED-5 路径参数同样是 `merchantId`（D8） */
export function ManageLicenseEntry() {
  const merchantId = useMerchantIdParam()
  return <ManageLicensePage merchantId={merchantId} />
}

/**
 * M-22 商品上架管理：页面接口不接收 `merchantId`（按当前登录主体取「我的商品」），
 * 本装配只负责挂载，不向页面传未知 prop。
 */
export function ManageProductsEntry() {
  return <ManageProductsPage />
}

/** M-25 订单处理：页面自己从地址栏读 `status` / `page`，不接收 `merchantId` */
export function ManageOrdersEntry() {
  return <ManageOrdersPage />
}

/** M-41 秒杀活动配置：平台活动列表，页面接口不接收 `merchantId` */
export function ManageSeckillEntry() {
  return <ManageSeckillPage />
}
