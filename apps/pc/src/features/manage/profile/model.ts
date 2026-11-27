/**
 * 档案与价目表维护的纯函数模型(M-03;openspec 变更 add-manage-backoffice-pages ·
 * 任务 2.1 / 2.2、spec「档案与价目表维护」、design.md D1 / D6)。
 *
 * 本文件不依赖 React、不发请求,只回答三个问题:
 * 1. **有没有改动**:档案按「字段级差异」判脏,价目表按「整表快照」判脏;
 *    未改动即返回 `null` / `false`,页面据此 MUST NOT 调用写函数(spec「未改动不提交」)。
 * 2. **要提交什么**:只提交改动字段(A-03 契约允许部分更新);价目表按 A-04 契约
 *    提交完整 `items` + 乐观锁 `version`。
 * 3. **输入是否可提交**:名称必填、价格必须是有限数字;契约没有的约束不在此自拟。
 *
 * 口径说明:
 * - 经营范围 / 联系方式在 CRED-5 的 `MerchantDetail` 里没有回显字段,故档案草稿的
 *   初始基线是「空值」——页面不伪造当前值;用户填写什么,差异就从空值算起。
 *   这是契约缺口(交付 NEEDS),不是页面自行取舍。
 * - 价目表条目没有稳定 id:编辑态用 `price-row-<n>` 作为 React 行键,判脏只比较业务字段,
 *   行键不参与比较(删掉再补一条同内容的行不应算改动)。
 * - 价格在判脏与提交时都归一为数值(`15.50` 与 `15.5` 是同一个价格),避免「只改格式」
 *   被当成实质改动;但输入框里仍保留用户输入的原样文本。
 */
import { ApiError } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import type {
  MerchantProfileUpdate,
  PriceListDetail,
  PriceListUpdate,
} from './data'

/** 档案维护的两个可编辑字段(A-03 的 `MerchantUpdateRequest` 子集) */
export interface ArchiveDraft {
  readonly scope: string
  readonly contact: string
}

/** 档案草稿的初始值:CRED-5 不回显这两个字段,故不预填任何值 */
export const EMPTY_ARCHIVE_DRAFT: ArchiveDraft = { scope: '', contact: '' }

/** 价目表编辑行:金额在编辑态是字符串,提交时才转 number */
export interface PriceRow {
  /** 编辑态行键(不进请求体,不参与判脏) */
  readonly id: string
  readonly name: string
  readonly spec: string
  readonly unit: string
  readonly price: string
}

/** 保存反馈的语义档位:成功 / 未改动 / 失败 */
export type SaveFeedbackTone = 'success' | 'info' | 'error'

/** 保存反馈:页面按 tone 决定用 `role="status"` 还是 `role="alert"` 呈现 */
export interface SaveFeedback {
  readonly tone: SaveFeedbackTone
  readonly text: string
}

/**
 * 两个写操作的意图场景 slug。
 *
 * 取值形态遵守 `newIdempotencyKey` 的 slug 约束(小写字母 / 数字 / 点,长度 ≤20);
 * 但 CRED-5 / CRED-7 **尚未**登记进 `packages/api-client/src/idempotency.ts` 的
 * `IDEMPOTENT_WRITES` 表,也尚未在 CRED 契约里声明 `Idempotency-Key` 请求头 ——
 * 按父 agent 裁决,页面仍 MUST 经 `useIntentKey` 取键并显式透传(见交付 NEEDS)。
 */
export const CRED_PROFILE_INTENT = 'cred.profile'
export const CRED_PRICE_INTENT = 'cred.price'

/** 未改动时给 `useIntentKey` 的稳定载荷:不再是新对象,指纹也不会随渲染抖动 */
const NO_INTENT_PAYLOAD: Readonly<Record<string, never>> = {}

/** 去首尾空白:提交与判脏共用同一套归一,避免「只加空格」被当成改动 */
const trim = (value: string): string => value.trim()

/** 档案草稿归一:判脏 / 基线回写都走这里 */
export function normalizeArchiveDraft(draft: ArchiveDraft): ArchiveDraft {
  return { scope: trim(draft.scope), contact: trim(draft.contact) }
}

/**
 * 构建 A-03 请求体:只放发生变化的字段;无改动返回 `null`。
 *
 * `null` 是「MUST NOT 调写函数」的判据,页面不得在 `null` 时仍调用 `submit` / 写函数。
 */
export function buildMerchantProfileUpdate(
  current: ArchiveDraft,
  baseline: ArchiveDraft,
): MerchantProfileUpdate | null {
  const next = normalizeArchiveDraft(current)
  const base = normalizeArchiveDraft(baseline)
  const update: MerchantProfileUpdate = {}

  if (next.scope !== base.scope) update.scope = next.scope
  if (next.contact !== base.contact) update.contact = next.contact

  return Object.keys(update).length === 0 ? null : update
}

/** 档案意图载荷:无改动给稳定空对象,有改动给「将要提交的差异字段」 */
export function buildArchiveIntentPayload(
  current: ArchiveDraft,
  baseline: ArchiveDraft,
): unknown {
  return buildMerchantProfileUpdate(current, baseline) ?? NO_INTENT_PAYLOAD
}

/**
 * 价目表查询结果 → 编辑行。
 *
 * 条目没有稳定 id,行键按当前位置生成;行键只服务 React 列表,不参与请求与判脏。
 */
export function toPriceRows(priceList: Pick<PriceListDetail, 'items'> | undefined): PriceRow[] {
  const items = priceList?.items ?? []
  return items.map((item, index) => ({
    id: `price-row-${index}`,
    name: item.name,
    spec: item.spec ?? '',
    unit: item.unit ?? '',
    price: String(item.price),
  }))
}

/** 单行归一:去掉首尾空白,金额保留输入文本(判脏时再归一成数值) */
export function normalizePriceRow(row: PriceRow): PriceRow {
  return {
    ...row,
    name: trim(row.name),
    spec: trim(row.spec),
    unit: trim(row.unit),
    price: trim(row.price),
  }
}

/**
 * 判脏用的价格归一:
 * - 可解析成有限数字 → 统一成 `String(Number(...))`,让 `15.50` 与 `15.5` 等价;
 * - 空串 / 非法文本 → 原样(这样「价格被改坏」本身算改动,保存时才由校验拦下)。
 */
const priceSignature = (text: string): string => {
  const raw = trim(text)
  if (raw === '') return ''
  const parsed = Number(raw)
  return Number.isFinite(parsed) ? String(parsed) : raw
}

/** 单行业务签名:不含行键,只含会提交的四个字段 */
const rowSignature = (row: PriceRow): string => {
  const normalized = normalizePriceRow(row)
  return JSON.stringify([
    normalized.name,
    normalized.spec,
    normalized.unit,
    priceSignature(normalized.price),
  ])
}

/**
 * 价目表是否改动:按行序比较业务签名。
 *
 * 行序是价目表的一部分(契约 `items` 是数组),因此「换序」算改动;
 * 行键、空的 spec/unit(契约可选)与金额文本格式不算改动。
 */
export function isPriceListDirty(rows: readonly PriceRow[], baseline: readonly PriceRow[]): boolean {
  if (rows.length !== baseline.length) return true
  return rows.some((row, index) => rowSignature(row) !== rowSignature(baseline[index] as PriceRow))
}

/**
 * 价目表校验:返回第一条可理解错误,全部合法返回 `null`。
 *
 * 只校验契约的必填/类型语义:名称必填、价格必须是有限数字。不设价格上下限、
 * 不限制条目数量(契约允许空数组),也不替平台做「不代定价」之外的业务判断(R-07)。
 */
export function validatePriceRows(rows: readonly PriceRow[]): string | null {
  for (const [index, row] of rows.entries()) {
    const line = index + 1
    if (trim(row.name) === '') return `第 ${line} 行：名称不能为空。`
    const price = trim(row.price)
    if (price === '' || !Number.isFinite(Number(price))) {
      return `第 ${line} 行：价格必须是有效数字。`
    }
  }
  return null
}

/** 编辑行 → 契约条目:金额转 number,可选字段为空时整项省略(不提交空串) */
function toPriceListItem(row: PriceRow): cred.components['schemas']['PriceListItem'] {
  const normalized = normalizePriceRow(row)
  const item: cred.components['schemas']['PriceListItem'] = {
    name: normalized.name,
    price: Number(normalized.price),
  }
  if (normalized.spec !== '') item.spec = normalized.spec
  if (normalized.unit !== '') item.unit = normalized.unit
  return item
}

/**
 * 构建 A-04 请求体:完整 `items` + 最近一次查询得到的 `version`(乐观锁依据)。
 * 调用前 MUST 先通过 {@link validatePriceRows};本函数不重复抛业务错误。
 */
export function buildPriceListUpdate(
  rows: readonly PriceRow[],
  version: number,
): PriceListUpdate {
  return { items: rows.map(toPriceListItem), version }
}

/** 价目表意图载荷:包含版本与编辑态文本(格式变化也会换指纹,避免同键回放旧结果) */
export function buildPriceIntentPayload(rows: readonly PriceRow[], version: number): unknown {
  return {
    version,
    items: rows.map((row) => {
      const normalized = normalizePriceRow(row)
      return {
        name: normalized.name,
        spec: normalized.spec,
        unit: normalized.unit,
        price: normalized.price,
      }
    }),
  }
}

/**
 * 保存失败的可理解提示:网络 / 超时归「结果未知」类(由意图层按 unknown 处理),
 * 其余按 `ApiError` 的语义给可行动文案;无法识别时给通用兜底,不渲染空白。
 */
export function describeSaveFailure(cause: unknown): string {
  if (cause instanceof ApiError) {
    if (cause.kind === 'forbidden') return '当前账号无权修改该商户信息，请联系管理员。'
    if (cause.kind === 'unauthenticated') return '登录状态已失效，请重新登录后再保存。'
    if (cause.kind === 'timeout') return '保存请求超时，结果尚未确定，请先核对记录再重试。'
    if (cause.kind === 'network') return '网络异常，保存结果尚未确定，请先核对记录再重试。'
    if (cause.message.trim() !== '') return cause.message
  }
  return '保存失败，请稍后重试。'
}

/** 明确失败且没有可展示原因时的兜底文案 */
export const SAVE_FAILED_FALLBACK = '保存失败，请稍后重试。'

/** 未知结果(超时 / 网络 / 幂等冲突)的提示:不按失败引导用户重下第二笔 */
export const SAVE_UNKNOWN_FALLBACK = '保存结果尚未确定，请先核对记录；确认没有该笔后再重新提交。'

/** 未改动时点击保存的提示(spec「未改动不提交」的可感知反馈) */
export const NO_CHANGE_MESSAGE = '未做任何修改，无需保存。'