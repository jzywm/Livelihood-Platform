/**
 * 今日推荐商品取数模块（openspec 变更 add-frontend-home-page · 任务 4.6 ·
 * spec Requirement「今日推荐商品卡片流」，数据源 PROD-11）。
 *
 * 口径 P-12——PROD-11 为 M1 首页设计先行接口（服务随 M2 交付），mock 先行，
 * 后端交付后仅替换本模块（注入层），页面结构不变；排序为非竞价信用加权（P-01），
 * 无个性化（R-07）。
 *
 * 展开依据：
 * - 契约：`GET /prod/items/recommended`，出参 `Envelope<MarketPage>`，条目复用
 *   `MarketItem`（docs/接口文档汇总.md 第 7 章 PROD-11 小节；services/prod/docs/openapi.yaml
 *   v1.1.0 → packages/api-client/src/generated/prod.d.ts，漂移门禁绿，契约已定档 C-08）。
 * - design.md D1（新增 PROD-11 独立接口，复用 MarketItem 不建第二套 schema）、
 *   D2（M1 推荐为通用非个性化口径）、D3（未交付接口 mock 先行：占位数据严格按
 *   openapi schema 字段生成，避免形状漂移）。
 * - 任务 3.2（通道收敛）/ 3.3（取数收官）：本注入层为 `withDevMock(真实分支, 占位分支)` 形态——
 *   dev 返回现有占位数据；生产分支经端点函数 `prod.listItemsRecommended` 调
 *   `/prod/items/recommended` 并取 `MarketPage.list`。PROD 服务无 src 且网关未放行
 *   （口径 P-10 / P-12），故生产环境该请求会以 `ApiError` 显式失败（错误态 + 重试），
 *   不返回空数组冒充成功；后端交付后无需再改调用方。
 * - 排序说明：数组顺序模拟服务端「非竞价、信用加权（P-01）」的推荐序（分数高者在前，
 *   每日定时刷新）；M1 无个性化（R-07 通用推荐口径），本模块与消费组件都不按用户
 *   行为画像重排数据，前端顺序即接口返回序。
 */
import { prod as prodApi } from '@minsheng/api-client'
import type { prod } from '@minsheng/api-client/src/generated'
import { notImplemented, withDevMock } from './channel'

/** 今日推荐商品条目：契约 PROD-11 复用的 MarketItem（生成物派生，禁止手写同形类型） */
export type RecommendedProductItem = prod.components['schemas']['MarketItem']

/** 契约 PROD-11 出参整页（生成物派生；真实分支从中取 `list`） */
type MarketPage = prod.components['schemas']['MarketPage']

/** 首页取数参数：只取第一页 6 条（与占位数据条数一致，骨架与数据态同构） */
const RECOMMENDED_PRODUCTS_PAGE = { page: 1, pageSize: 6 } as const

/**
 * 占位数据：6 条（任务交付口径 4~6 条），字段逐字对齐 MarketItem schema
 * （itemId / name / category / price / unit / supplierName / creditScore /
 * traceComplete / imageKeys），取值参考接口文档 PROD-11 成功示例
 * 「小麦种子（50kg/袋）· 农资 · '128.00' · 袋 · XX农资 · 92 · true」。
 *
 * 覆盖设计（供四态与推荐依据标签渲染验证）：
 * - 信用分两档语义色（四态设计说明 §4.1）：92 / 88 / 86 ≥85（绿），84 / 81 / 79 60~84（橙）；
 * - 溯源完整两种取值：5 条 true、1 条 false（诚实呈现「溯源未完整」标识，理由透明）；
 * - 品类取首期两品类（农资 / 食材），价格均为字符串小数（契约口径：元，两位小数）。
 *
 * imageKeys 为 OSS 对象键：仓内尚无对象存储直链 / 上传契约
 * （add-frontend-shell-components design.md 已确认无上传端点），本期不渲染图片，
 * 键值仍按 schema 生成以保证形状完整。
 */
export const RECOMMENDED_PRODUCT_MOCK: RecommendedProductItem[] = [
  {
    itemId: 'item_20260901001',
    name: '小麦种子（50kg/袋）',
    category: '农资',
    price: '128.00',
    unit: '袋',
    supplierName: 'XX农资',
    creditScore: 92,
    traceComplete: true,
    imageKeys: ['prod/items/item_20260901001/01.jpg'],
  },
  {
    itemId: 'item_20260901002',
    name: '玉米缓释肥（40kg/袋）',
    category: '农资',
    price: '96.50',
    unit: '袋',
    supplierName: 'YY农资',
    creditScore: 88,
    traceComplete: true,
    imageKeys: ['prod/items/item_20260901002/01.jpg'],
  },
  {
    itemId: 'item_20260901003',
    name: '冬储大白菜（10kg/箱）',
    category: '食材',
    price: '36.80',
    unit: '箱',
    supplierName: 'ZZ蔬菜合作社',
    creditScore: 86,
    traceComplete: true,
    imageKeys: ['prod/items/item_20260901003/01.jpg'],
  },
  {
    itemId: 'item_20260901004',
    name: '富硒小米（5kg/袋）',
    category: '食材',
    price: '45.00',
    unit: '袋',
    supplierName: '民生粮仓',
    creditScore: 84,
    traceComplete: true,
    imageKeys: ['prod/items/item_20260901004/01.jpg'],
  },
  {
    itemId: 'item_20260901005',
    name: '土鸡蛋（30枚/箱）',
    category: '食材',
    price: '39.90',
    unit: '箱',
    supplierName: 'BB养殖场',
    creditScore: 81,
    traceComplete: false,
    imageKeys: ['prod/items/item_20260901005/01.jpg'],
  },
  {
    itemId: 'item_20260901006',
    name: '复合微生物菌剂（20kg/桶）',
    category: '农资',
    price: '158.00',
    unit: '桶',
    supplierName: 'AA农资',
    creditScore: 79,
    traceComplete: false,
    imageKeys: ['prod/items/item_20260901006/01.jpg'],
  },
]

/**
 * 真实分支（生产构建）：经端点函数 `prod.listItemsRecommended` 消费契约
 * `GET /prod/items/recommended`（PROD-11）。
 *
 * - 端点函数内的 `request()` 抛出的 `ApiError`（网关未放行 / 网络 / http / 业务错误）自然冒泡，
 *   交 `useApiQuery` → `DataStateBoundary` 呈现错误态与重试；
 * - 契约 `list` 可选：合法空页返回空数组（空态由容器表达）；整页 data 缺失视为后端未接通，
 *   抛 `notImplemented` 显式失败，不把「没实现」伪装成「没数据」。
 */
export async function fetchRecommendedProductsFromApi(): Promise<RecommendedProductItem[]> {
  // 端点函数内部经唯一的 `request()`，返回已拆信封的 `Envelope.data`（design.md D8）
  const page: MarketPage | undefined = await prodApi.listItemsRecommended(RECOMMENDED_PRODUCTS_PAGE)
  if (page === undefined || page === null) {
    throw notImplemented('PROD-11 今日推荐商品')
  }
  return page.list ?? []
}

/** 占位分支（dev）：返回浅拷贝，避免消费方误改模块级占位数据 */
const loadRecommendedProductsMock = async (): Promise<RecommendedProductItem[]> => [
  ...RECOMMENDED_PRODUCT_MOCK,
]

/**
 * 取数（注入层）：按运行环境分流——dev 返回契约形状的占位数据，生产走真实契约（任务 3.2）。
 * 签名与失败语义不变：成功给条目、失败抛 `ApiError`、不返回空数组冒充成功。
 */
export function fetchRecommendedProducts(): Promise<RecommendedProductItem[]> {
  return withDevMock(fetchRecommendedProductsFromApi, loadRecommendedProductsMock)()
}
