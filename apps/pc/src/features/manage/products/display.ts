/**
 * 经营端商品页的展示口径(openspec 变更 add-manage-backoffice-pages · 任务 5.1)。
 *
 * 只做「契约枚举 / 缺省字段 → 界面文案」的映射,不取数、不发请求:
 * - 状态文案取 `packages/shared` 的 `prod` 域状态词表(唯一词表来源),本文件不另写一份中文;
 * - 状态筛选项的取值逐条取自契约 `ItemStatus`(prod.d.ts 的五个值),顺序与契约一致;
 * - 库存:契约 `SkuView` 提供 `stock`(可售库存)与 `available`(服务端派生的可售标记),
 *   库存只在详情抽屉按 SKU 展示;售罄判定**只看 `available === false`**,
 *   `stock` 仅作数字展示,不参与推导(契约明示前端 MUST NOT 自行计算,避免与扣减时序打架);
 * - 规格:详情端点返回商品级 `spec`,SKU 端点返回规格级 `spec`,缺省时统一显示「规格未填写」。
 */
import { getStatusEntry } from '@minsheng/shared'
import type { FilterOption } from '@minsheng/ui'
import type { ProductSku, ProductStatus } from './data'

/**
 * 契约 `ItemStatus` 的五个实际取值(prod.d.ts:
 * `DRAFT | REVIEWING | LISTED | DELISTED | FORCE_DELISTED`)。
 *
 * 生成物是 `.d.ts`,没有运行期枚举对象可直接遍历;这里用 `satisfies` 把字面量数组
 * 钉在契约类型上 —— 契约增删状态时 typecheck 会失败,不会悄悄漏掉筛选项。
 */
export const PRODUCT_STATUS_VALUES = [
  'DRAFT',
  'REVIEWING',
  'LISTED',
  'DELISTED',
  'FORCE_DELISTED',
] as const satisfies readonly ProductStatus[]

/** 状态筛选里「全部」的取值(空串表示不传 `status`) */
export const PRODUCT_STATUS_FILTER_ALL = ''

/** 状态筛选选项:第一项是「全部状态」,其余与契约 `ItemStatus` 一一对应 */
export const PRODUCT_STATUS_FILTER_OPTIONS: readonly FilterOption[] = [
  { value: PRODUCT_STATUS_FILTER_ALL, label: '全部状态' },
  ...PRODUCT_STATUS_VALUES.map((value) => ({ value, label: productStatusLabel(value) })),
]

/** 收窄:筛选控件回传的字符串是否属于契约 `ItemStatus` */
export function isProductStatus(value: string): value is ProductStatus {
  return (PRODUCT_STATUS_VALUES as readonly string[]).includes(value)
}

/**
 * 状态文案:只查 `packages/shared` 的 `prod` 域词表;契约外的未知码原样呈现,
 * 保留可诊断性(与状态列的未知值口径一致)。
 */
export function productStatusLabel(status: string): string {
  return getStatusEntry('prod', status)?.label ?? status
}

/**
 * 库存为 0 的状态标记(spec Scenario「库存为 0 可辨识」):MUST NOT 显示为空白。
 *
 * 判定入口是 `isSkuSoldOut`,依据契约 `SkuView.available`(服务端派生,= `stock > 0`);
 * 本常量只是文案,不参与判定。
 */
export const PRODUCT_SOLD_OUT = '售罄'

/** SKU 列表为空时的空态文案(spec:MUST NOT 显示为空白) */
export const PRODUCT_SKU_EMPTY = '该商品暂无规格'

/**
 * 可售 SKU 的状态标记:与 `PRODUCT_SOLD_OUT` 同一展示位置(状态列),不留空的 `<dd>`。
 * 同样只由服务端派生的 `available` 决定(见 `isSkuSoldOut`)。
 */
export const PRODUCT_AVAILABLE = '可售'

/** 详情端点 / SKU 端点取不到规格时的统一文案(不显示空白) */
export const PRODUCT_SPEC_MISSING = '规格未填写'

/**
 * 售罄判定:只认服务端派生的 `available === false`。
 *
 * 契约 `SkuView.available` 明示由服务端派生,前端 MUST NOT 自行用 `stock` 计算;
 * 因此即使出现 `available: true` 而 `stock: 0` 的矛盾数据,也按 `available` 呈现为可售
 * (该矛盾已记入交付 DEVIATION,由服务端修数据)。
 */
export function isSkuSoldOut(sku: Pick<ProductSku, 'available'>): boolean {
  return sku.available === false
}

/**
 * 库存数字展示:契约 `stock` 是 `minimum: 0` 的整数,照实呈现(0 也显示为 `0`,
 * 售罄状态由 `PRODUCT_SOLD_OUT` 另行标记,不由数字推导)。
 */
export function formatSkuStock(stock: number): string {
  return String(stock)
}

/** 规格展示:去掉首尾空白后为空即视为未填写 */
export function formatProductSpec(spec: string | null | undefined): string {
  const trimmed = typeof spec === 'string' ? spec.trim() : ''
  return trimmed === '' ? PRODUCT_SPEC_MISSING : trimmed
}