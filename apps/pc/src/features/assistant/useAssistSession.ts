/**
 * 助手会话标识的跨刷新保持(openspec/changes/add-assistant-dock tasks 5.3、design.md D3)。
 *
 * 口径(D3):
 * - 只存 `sessionId` 与写入时间戳,键 `assist.sessionId`,载荷 `{ id, at }`,30 分钟过期;
 * - **不存对话原文**(spec「会话连续性与清理」);
 * - `sessionStorage` 随标签页关闭消失,不跨标签页共享(故不用 `localStorage`);
 * - 隐私模式 / 存储被禁用时**退回内存**:本次会话仍可用,刷新即新会话,功能不崩(D3 风险项)。
 *
 * 过期判定放在**读取时**:存储里可以留有已过期的载荷(比如标签页挂起后恢复),
 * 只要取用时超出 30 分钟就丢弃并删除,不把过期会话递给后端。
 */
import { useCallback, useState } from 'react'

/** 会话标识的存储键(D3 唯一登记处,别处不得再写一份字符串) */
export const ASSIST_SESSION_STORAGE_KEY = 'assist.sessionId'

/** 会话有效期:30 分钟(与后端 `get_or_create` 的无操作 TTL 对齐) */
export const ASSIST_SESSION_TTL_MS = 30 * 60 * 1000

/** 存储载荷:`at` 是写入时刻的毫秒时间戳 */
export interface StoredAssistSession {
  id: string
  at: number
}

export interface AssistSession {
  sessionId: string | null
  /** 记为当前会话并落 `sessionStorage`(存储不可用时只留内存) */
  remember(id: string): void
  /** 删除本地会话标识(清空会话 / 登出) */
  forget(): void
}

/** 取一个确实可用的 `sessionStorage`;不可用(隐私模式 / 被禁用 / 无 window)时返回 `null` */
function resolveStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    const storage = window.sessionStorage
    // 探测一次写读:某些环境只在 setItem 时才抛 QuotaExceeded / SecurityError
    const probeKey = '__assist_probe__'
    storage.setItem(probeKey, '1')
    storage.removeItem(probeKey)
    return storage
  } catch {
    return null
  }
}

/** 解析存储载荷;结构不符时返回 `null`(脏数据按「没有会话」处理,不抛错) */
function parseStoredSession(raw: string | null): StoredAssistSession | null {
  if (raw === null) return null
  try {
    const value = JSON.parse(raw) as unknown
    if (typeof value !== 'object' || value === null) return null
    const id = (value as { id?: unknown }).id
    const at = (value as { at?: unknown }).at
    if (typeof id !== 'string' || id === '') return null
    if (typeof at !== 'number' || !Number.isFinite(at)) return null
    return { id, at }
  } catch {
    return null
  }
}

/** 读取可用会话:未过期才返回 id;过期则顺手删除本地载荷 */
function loadSessionId(): string | null {
  const storage = resolveStorage()
  if (storage === null) return null
  try {
    const stored = parseStoredSession(storage.getItem(ASSIST_SESSION_STORAGE_KEY))
    if (stored === null) return null
    if (Date.now() - stored.at >= ASSIST_SESSION_TTL_MS) {
      storage.removeItem(ASSIST_SESSION_STORAGE_KEY)
      return null
    }
    return stored.id
  } catch {
    return null
  }
}

/**
 * 会话标识 hook:首次挂载时读存储(30 分钟内有效),`remember` 写入,`forget` 删除。
 * 存储不可用时 `sessionId` 仍能在本次挂载内保持(组件内存态),只是刷新后丢失。
 */
export function useAssistSession(): AssistSession {
  const [sessionId, setSessionId] = useState<string | null>(loadSessionId)

  const remember = useCallback((id: string): void => {
    if (id === '') return
    setSessionId(id)
    const storage = resolveStorage()
    if (storage === null) return
    try {
      const payload: StoredAssistSession = { id, at: Date.now() }
      storage.setItem(ASSIST_SESSION_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // 写入失败(配额 / 权限)不影响本次会话:内存态已生效,只是刷新后不续接
    }
  }, [])

  const forget = useCallback((): void => {
    setSessionId(null)
    const storage = resolveStorage()
    if (storage === null) return
    try {
      storage.removeItem(ASSIST_SESSION_STORAGE_KEY)
    } catch {
      // 删除失败同样不抛:界面已按「无会话」处理
    }
  }, [])

  return { sessionId, remember, forget }
}