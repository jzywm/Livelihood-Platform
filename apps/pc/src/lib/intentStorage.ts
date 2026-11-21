/**
 * 幂等意图的持久化(openspec/changes/add-frontend-utils tasks 3.6 / 3.7、
 * design.md D6)。
 *
 * 边界:
 * - 只写 `status: 'unknown'` 的记录。成功/明确失败已在动作里结束,不落盘;
 * - 键空间 `msz:intent:<accountId>`,底层固定走 `@minsheng/shared` 的 `safeStorage`
 *   (sessionStorage + `msz:intent:` 白名单,不触碰令牌等敏感键);
 * - 只存 `{ route, fp, key, status, at }`,不存请求明文与金额/手机号(D4);
 * - TTL 24h(与后端 Redis TTL 对齐),同一 route+fingerprint 只保留一条,最多 5 条;
 * - 账号未确定(userId 为空)时不写、不读、不清。
 *
 * 本文件与 React 无关,既供 useIntentKey 使用,也供 sessionStore 在登出/换号时清理,
 * 避免 store 反向依赖 hook 形成循环。
 */
import { INTENT_KEY_PREFIX, safeStorage } from '@minsheng/shared'
import type { SafeStorage } from '@minsheng/shared'

/** 与 shared 的 INTENT_KEY_PREFIX 同源;再导出便于调用方拼键与断言 */
export const INTENT_STORAGE_PREFIX = INTENT_KEY_PREFIX

/** 与后端幂等记录 TTL 对齐:24 小时 */
export const INTENT_TTL_MS = 24 * 60 * 60 * 1000

/** 单账号最多保留 5 条未知意图(D6) */
export const INTENT_MAX_RECORDS = 5

/** 一条持久化的未知意图记录:字段与 design.md D6 一一对应 */
export interface IntentRecord {
  /** 发起提交时所在路由,用于刷新后按 route+fingerprint 找回 */
  readonly route: string
  /** 请求体指纹(不可逆短哈希,不含明文) */
  readonly fp: string
  /** 幂等键(含场景 slug 前缀) */
  readonly key: string
  /** 只有未知结果才持久化 */
  readonly status: 'unknown'
  /** 写入时间(毫秒时间戳),用于 TTL 与淘汰最旧 */
  readonly at: number
}

/** 未知意图的写入内容:status/at 由本模块补 */
export type UnknownIntentInput = Pick<IntentRecord, 'route' | 'fp' | 'key'>

/** 账号是否确定:null 与空串都视为「还没有身份」 */
const hasAccount = (userId: string | null | undefined): userId is string =>
  typeof userId === 'string' && userId !== ''

/** 存储键:`msz:intent:<accountId>`(D6) */
export const intentStorageKey = (userId: string): string => `${INTENT_STORAGE_PREFIX}${userId}`

const isIntentRecord = (value: unknown): value is IntentRecord => {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return (
    record.status === 'unknown' &&
    typeof record.route === 'string' &&
    typeof record.fp === 'string' &&
    typeof record.key === 'string' &&
    typeof record.at === 'number' &&
    Number.isFinite(record.at)
  )
}

/**
 * 容错解析:损坏的 JSON / 非数组 / 单条字段缺失都降级为「没有记录」,
 * 不因存储被用户或旧版本写坏而打断页面。
 */
const parseRecords = (raw: string | null): IntentRecord[] => {
  if (raw === null) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isIntentRecord)
  } catch {
    return []
  }
}

/**
 * 读取某账号的有效记录:过滤 TTL 过期项,按写入时间升序,最多返回 5 条。
 * 只读,不写回;物理清理发生在下一次写入/删除时。
 */
export function readIntentRecords(
  userId: string | null | undefined,
  now: number,
  storage: SafeStorage = safeStorage,
): IntentRecord[] {
  if (!hasAccount(userId)) return []
  return parseRecords(storage.getItem(intentStorageKey(userId)))
    .filter((record) => now - record.at < INTENT_TTL_MS)
    .sort((left, right) => left.at - right.at)
    .slice(-INTENT_MAX_RECORDS)
}

/**
 * 写入一条未知意图:
 * - 同一 route+fingerprint 覆盖旧记录(键可能因轮换而不同,不能让两条并存);
 * - 追加后按时间淘汰最旧,只留 5 条;
 * - `userId` 未确定时直接返回,不落盘(spec「账号身份未确定时不持久化」)。
 */
export function writeUnknownIntent(
  userId: string | null | undefined,
  input: UnknownIntentInput,
  now: number,
  storage: SafeStorage = safeStorage,
): void {
  if (!hasAccount(userId)) return

  const existing = readIntentRecords(userId, now, storage).filter(
    (record) => !(record.route === input.route && record.fp === input.fp),
  )
  const next: IntentRecord[] = [
    ...existing,
    { route: input.route, fp: input.fp, key: input.key, status: 'unknown' as const, at: now },
  ].slice(-INTENT_MAX_RECORDS)

  storage.setItem(intentStorageKey(userId), JSON.stringify(next))
}

/** 找回同 route+fingerprint 的有效未知记录;同键重复时取最新一条 */
export function findUnknownIntent(
  userId: string | null | undefined,
  route: string,
  fp: string,
  now: number,
  storage: SafeStorage = safeStorage,
): IntentRecord | undefined {
  const records = readIntentRecords(userId, now, storage)
  for (let index = records.length - 1; index >= 0; index -= 1) {
    const record = records[index]
    if (record.route === route && record.fp === fp) return record
  }
  return undefined
}

/**
 * 删除某条意图记录(成功/明确失败/用户确认无记录后调用)。
 * 记录不存在时保持存储原样,避免无意义写操作。
 */
export function removeIntentRecord(
  userId: string | null | undefined,
  route: string,
  fp: string,
  now: number,
  storage: SafeStorage = safeStorage,
): void {
  if (!hasAccount(userId)) return

  const existing = readIntentRecords(userId, now, storage)
  const next = existing.filter((record) => !(record.route === route && record.fp === fp))
  if (next.length === existing.length) return

  if (next.length === 0) {
    storage.removeItem(intentStorageKey(userId))
    return
  }
  storage.setItem(intentStorageKey(userId), JSON.stringify(next))
}

/** 清空某账号的全部意图记录(登出、换号时调用;userId 未确定时不操作) */
export function clearIntentRecords(
  userId: string | null | undefined,
  storage: SafeStorage = safeStorage,
): void {
  if (!hasAccount(userId)) return
  storage.removeItem(intentStorageKey(userId))
}
