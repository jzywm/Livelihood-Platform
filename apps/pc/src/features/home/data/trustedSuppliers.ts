/**
 * 放心供应商取数注入层(任务 4.3,openspec 变更 add-frontend-home-page ·
 * spec Requirement「优质小店榜单透明展示」)。
 *
 * 口径与依据:
 * - 契约:TRACE-02 `GET /trace/suppliers`,query `page` / `pageSize` / `category` /
 *   `trustedOnly`(boolean,默认 false)/ `minScore`;出参 `Envelope<SupplierPage>`,
 *   条目 `SupplierItem{supplierId,name,category,creditScore,trusted?,reviewRate?}`
 *   (docs/接口文档汇总.md 第 7 章 TRACE-02 小节;生成物
 *   packages/api-client/src/generated/trace.d.ts,漂移由 check-contract-drift 门禁兜底)。
 * - P-10(docs/联调口径/pending.md):TRACE 服务当前无实现、网关未放行 `/api/v1/trace/**`,
 *   真实数据拿不到——按用户裁决「先实现功能,后端完成即可用」与 4.4/4.6 同口径,
 *   真实分支已接端点函数 `trace.listSuppliers`,dev 态由 `channel.ts` 的 `withDevMock`
 *   切到契约形状占位数据;后端交付后仅改本模块(注入层),卡片与页面结构不变(design.md D3)。
 * - P-13:跳转目标页 S-19 供应商主页 `/suppliers/:id` 属 M2、尚未交付;条目跳转逻辑
 *   先行实现(用户裁决 #5),联调依赖已登记。
 * - P-01:榜单非竞价;「放心供应商」由 TRACE 按信用分 ≥85 且无质量投诉动态授予/撤销,
 *   前端不排序、不带竞价位次痕迹。
 * - R-03:名称脱敏展示(契约侧已脱敏),前端不二次加工、不补全。
 * - 用户裁决 #3:TRACE-02 无位置字段,本模块占位数据 MUST NOT 生成距离。
 *
 * 类型一律取生成物(点号访问命名空间,方括号访问服务名会触发 TS2709),不手写同形类型。
 */
import { trace as traceApi } from '@minsheng/api-client'
import type { trace } from '@minsheng/api-client/src/generated'
import { withDevMock } from './channel'

/** TRACE-02 出参条目 `SupplierItem`(生成物派生) */
export type TrustedSupplierItem = trace.components['schemas']['SupplierItem']

/**
 * 占位数据(5 条,任务口径 4~5 条):字段逐字对齐 `SupplierItem` schema,
 * 取值参考接口文档 TRACE-02 成功示例(s_20260825001 / XX农资 / 农资 / 92 / true / 0.96)。
 *
 * 覆盖设计:
 * - 名称按契约「脱敏展示」以 * 占位,如「金*农资」,不在前端二次加工;
 * - 品类取首期两品类(农资 / 食材);
 * - 占位数据遵守契约的 trusted 授予规则(≥85 且无质量投诉):creditScore 全部 ≥85、
 *   trusted 全为 true(与 `trustedOnly=true` 查询语义一致),不与业务规则自相矛盾;
 *   语义色其余档位(60~84 良好 / <60 待提升)由测试注入数据覆盖,不写进占位数据;
 * - reviewRate 均为 0~1 小数。
 *
 * 无距离字段:TRACE-02 契约不含位置/距离,占位数据亦不生成(用户裁决 #3)。
 */
export const TRUSTED_SUPPLIERS_MOCK: readonly TrustedSupplierItem[] = [
  {
    supplierId: 's_20260825001',
    name: '金*农资',
    category: '农资',
    creditScore: 96,
    trusted: true,
    reviewRate: 0.97,
  },
  {
    supplierId: 's_20260825002',
    name: '沃*农资',
    category: '农资',
    creditScore: 92,
    trusted: true,
    reviewRate: 0.95,
  },
  {
    supplierId: 's_20260825003',
    name: '禾*农资',
    category: '农资',
    creditScore: 90,
    trusted: true,
    reviewRate: 0.94,
  },
  {
    supplierId: 's_20260825004',
    name: '鲜*食材',
    category: '食材',
    creditScore: 88,
    trusted: true,
    reviewRate: 0.92,
  },
  {
    supplierId: 's_20260825005',
    name: '绿*蔬菜',
    category: '食材',
    creditScore: 86,
    trusted: true,
    reviewRate: 0.9,
  },
]

/** 首页取数参数:只要放心供应商(trustedOnly=true),首页取第一页小页量 */
const TRUSTED_SUPPLIERS_PAGE = 1
const TRUSTED_SUPPLIERS_PAGE_SIZE = 5

/**
 * 真实契约分支:端点函数 `trace.listSuppliers`(TRACE-02 `GET /trace/suppliers`),
 * **必带 `trustedOnly=true`**(spec「仅渲染契约字段」的数据前提;后端交付后直接可用)。
 *
 * 导出边界:本函数作为「真实契约分支入口」**只供测试与将来单点切换使用**;
 * 页面/卡片一律消费下方 `fetchTrustedSuppliers`(带 dev mock 开关),
 * MUST NOT 绕过开关直接调用本函数,否则 mock/真实两条路径的切换点会散落到调用方。
 * 单测通过注入传输适配器直接验证本分支的 `trustedOnly` 参数。
 */
export async function fetchTrustedSuppliersFromTrace(): Promise<TrustedSupplierItem[]> {
  // 端点函数内部经唯一的 `request()`,返回已拆信封的 `Envelope.data`(design.md D8)
  const page = await traceApi.listSuppliers({
    page: TRUSTED_SUPPLIERS_PAGE,
    pageSize: TRUSTED_SUPPLIERS_PAGE_SIZE,
    trustedOnly: true,
  })
  // 契约 list 必填(PageResult 覆写),生成物标记为可选,按空页安全兜底
  return page.list ?? []
}

/** dev 态占位取数:每次返回副本,保持与真实请求「每次独立返回一份」同语义 */
async function fetchTrustedSuppliersMock(): Promise<TrustedSupplierItem[]> {
  return [...TRUSTED_SUPPLIERS_MOCK]
}

/**
 * 取数入口(注入层):dev 态返回契约形状占位数据,生产构建始终走真实契约路径
 * (P-10 期间后端未连通则落错误态,不静默返回空数组冒充成功)。
 *
 * 后端交付后的切换方式:无需改动——本函数已把 real 分支接到 TRACE-02 端点函数
 * (任务 3.3 收口,`add-frontend-api-layer` 已归档)。
 */
export async function fetchTrustedSuppliers(): Promise<TrustedSupplierItem[]> {
  return withDevMock(fetchTrustedSuppliersFromTrace, fetchTrustedSuppliersMock)()
}