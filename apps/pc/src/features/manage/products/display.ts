/**
 * 经营端商品页的展示口径(openspec 变更 add-manage-backoffice-pages · 任务 5.1)。
 *
 * 只做「契约枚举 / 缺省字段 → 界面文案」的映射,不取数、不发请求:
 * - 状态文案取 `packages/shared` 的 `prod` 域状态词表(唯一词表来源),本文件不另写一份中文;
 * - 状态筛选项的取值逐条取自契约 `ItemStatus`(prod.d.ts:965 的五个值),顺序与契约一致;
 * - 库存:PROD 契约(列表与详情)都没有库存字段(design.md D8 裁决),界面 MUST 明确标注
 *   「库存信息暂不可用（契约未提供）」,不得显示空白、更不得用 0 / 占位数字冒充;
 * - 规格:只有商品详情端点返回 `spec`,缺省时统一显示「规格未填写」。
 */
import { getStatusEntry } from '@minsheng/shared'
import type { FilterOption } from '@minsheng/ui'
import type { ProductStatus } from './data'

/**
 * 契约 `ItemStatus` 的五个实际取值(prod.d.ts:965:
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
 * 库存列的固定文案(design.md D8:契约无库存字段)。
 *
 * 这条文案是**如实呈现缺口**,不是占位数字:列表与详情两处共用同一常量,
 * 测试引用常量而非硬编码字面量。
 */
export const PRODUCT_STOCK_UNAVAILABLE = '库存信息暂不可用（契约未提供）'

/** 详情端点取不到规格时的统一文案(不显示空白) */
export const PRODUCT_SPEC_MISSING = '规格未填写'

/** 规格展示:去掉首尾空白后为空即视为未填写 */
export function formatProductSpec(spec: string | null | undefined): string {
  const trimmed = typeof spec === 'string' ? spec.trim() : ''
  return trimmed === '' ? PRODUCT_SPEC_MISSING : trimmed
}