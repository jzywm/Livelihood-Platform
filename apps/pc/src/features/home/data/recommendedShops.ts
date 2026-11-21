/**
 * 优质小店榜数据注入层(任务 4.4,openspec 变更 add-frontend-home-page)。
 *
 * 口径 P-11(docs/联调口径/pending.md):CIVIC-17 `GET /civic/shops/recommended` 为 M3 占位、
 * 后端未实现——首页优质小店卡按用户裁决 #1「mock 先行」:占位数据严格按契约 schema 字段
 * 生成(design.md D3),后端交付后仅替换本模块(注入层)为经 request() 的真实取数,
 * 页面与卡片结构不变。
 *
 * 任务 3.2(通道收敛)/ 3.3(取数收官):本注入层为 `withDevMock(真实分支, 占位分支)` 形态——
 * - dev(`import.meta.env.DEV`)返回现有占位数据,保证后端未交付时卡片仍照契约结构展示;
 * - 生产构建走真实分支:经端点函数 `civic.listShopsRecommended` 调 `GET /civic/shops/recommended`
 *   并取 `ShopRecommendPage.list`。网关当前只放行 `/acc/**`(口径 P-10),故生产环境该请求会以
 *   `ApiError` 显式失败(错误态 + 重试),**绝不返回空数组冒充成功**;待后端与网关就绪即通,
 *   无需再改本模块的调用方。
 *
 * 契约出处:docs/接口文档汇总.md CIVIC-17 小节(出参 ShopRecommendPage{list,total,page,pageSize},
 * 条目 ShopRecommendItem{merchantId,name,industry,creditScore,reviewRate,reviewCount,tags})。
 * 类型一律取生成物(packages/api-client/src/generated/civic.d.ts),不手写同形类型——
 * 契约漂移由 scripts/check-contract-drift.mjs 门禁兜底。
 */
import { civic as civicApi } from '@minsheng/api-client'
import type { civic } from '@minsheng/api-client/src/generated'
import { notImplemented, withDevMock } from './channel'

/**
 * 契约生成物类型:CIVIC-17 出参条目 ShopRecommendItem。
 * 经 generated 聚合入口按服务命名空间取用(该入口的文档化用法,
 * 顶层 @minsheng/api-client 暂未转发业务服务命名空间)。
 */
export type RecommendedShopItem = civic.components['schemas']['ShopRecommendItem']

/** 契约 CIVIC-17 出参整页(生成物派生;真实分支从中取 `list`) */
type ShopRecommendPage = civic.components['schemas']['ShopRecommendPage']

/** 首页取数参数:只取第一页 5 条(与占位数据条数一致,骨架与数据态同构) */
const RECOMMENDED_SHOPS_PAGE = { page: 1, pageSize: 5 } as const

/**
 * 占位数据(3~5 条,此处 5 条):字段名逐字对齐 schema,取值参考接口文档 CIVIC-17
 * 成功示例(张*饭馆·餐饮·creditScore 90·reviewRate 0.95·reviewCount 128)与 schema
 * 描述的标签示例(放心供应商/明厨亮灶)。
 *
 * 口径说明(spec Requirement「优质小店榜单透明展示」):
 * - 名称按契约「小店名称(脱敏展示)」以 * 占位,不在前端二次加工;
 * - 榜单为信用加权、非竞价(P-01):排序按信用分降序,不出现竞价位次痕迹;
 * - 契约无位置/距离字段(design.md D4),占位数据亦不含距离;
 * - creditScore 取值覆盖语义色两档(≥85 与 60~84,四态设计说明 §4.1),
 *   供语义色渲染与用例断言;reviewCount/tags 为可选字段,个别条目留空以贴近真实形态。
 */
export const RECOMMENDED_SHOPS_MOCK: readonly RecommendedShopItem[] = [
  {
    merchantId: 'm_20260825001',
    name: '张*饭馆',
    industry: '餐饮',
    creditScore: 90,
    reviewRate: 0.95,
    reviewCount: 128,
    tags: ['放心供应商', '明厨亮灶'],
  },
  {
    merchantId: 'm_20260825002',
    name: '陈*果业',
    industry: '零售',
    creditScore: 88,
    reviewRate: 0.92,
    reviewCount: 86,
    tags: ['放心供应商'],
  },
  {
    merchantId: 'm_20260825003',
    name: '刘*家电维修',
    industry: '维修',
    creditScore: 84,
    reviewRate: 0.9,
    reviewCount: 57,
    tags: ['明码标价'],
  },
  {
    merchantId: 'm_20260825004',
    name: '吴*家政',
    industry: '家政',
    creditScore: 82,
    reviewRate: 0.93,
    reviewCount: 65,
  },
  {
    merchantId: 'm_20260825005',
    name: '周*小吃',
    industry: '餐饮',
    creditScore: 79,
    reviewRate: 0.88,
    reviewCount: 43,
  },
]

/**
 * 真实分支:生产构建消费契约 `GET /civic/shops/recommended`(CIVIC-17)。
 *
 * 首页只消费首屏推荐位,固定取第一页 5 条(与占位数据条数一致,骨架与数据态同构);
 * - 端点函数内的 `request()` 抛出的 `ApiError`(网关未放行 / 网络 / http / 业务错误)自然冒泡,
 *   交 `useApiQuery` → `DataStateBoundary` 呈现错误态与重试;
 * - 契约 `list` 是可选字段:合法空页返回空数组(空态由容器表达);整页 data 缺失视为
 *   后端未接通,抛 `notImplemented` 显式失败,不把「没实现」伪装成「没数据」。
 */
export async function fetchRecommendedShopsFromApi(): Promise<RecommendedShopItem[]> {
  // 端点函数内部经唯一的 `request()`,返回已拆信封的 `Envelope.data`(design.md D8)
  const page: ShopRecommendPage | undefined =
    await civicApi.listShopsRecommended(RECOMMENDED_SHOPS_PAGE)
  if (page === undefined || page === null) {
    throw notImplemented('CIVIC-17 优质小店榜')
  }
  return page.list ?? []
}

/** 占位分支(dev):每次返回副本,保持与真实请求「每次独立返回一份」同语义,避免污染常量 */
const loadRecommendedShopsMock = async (): Promise<RecommendedShopItem[]> => [
  ...RECOMMENDED_SHOPS_MOCK,
]

/**
 * 取数入口(注入层):按运行环境分流——dev 走占位数据,生产走真实契约(任务 3.2)。
 *
 * 对调用方(优质小店卡)来说签名与行为同四态口径:成功给条目、失败抛 `ApiError`、
 * 不返回空数组冒充成功;后端交付与网关放行后生产分支即通,卡片与页面结构不变。
 */
export function fetchRecommendedShops(): Promise<RecommendedShopItem[]> {
  return withDevMock(fetchRecommendedShopsFromApi, loadRecommendedShopsMock)()
}
