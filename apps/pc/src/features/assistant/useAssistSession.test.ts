/**
 * 会话连续性 hook 单测(openspec/changes/add-assistant-dock tasks 5.3、design.md D3)。
 *
 * 用假时钟把「30 分钟」这一条阈值钉死:载荷 `{ id, at }` 在有效期内复用、过期即丢弃并删除;
 * 另覆盖 `remember` / `forget` 的存储读写,以及 `sessionStorage` 不可用时退回内存、不抛错。
 * 组件层的「30 分钟内 / 30 分钟外 / 清空 / 登出」四例见 `AssistantDock.test.tsx`。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import {
  ASSIST_SESSION_STORAGE_KEY,
  ASSIST_SESSION_TTL_MS,
  useAssistSession,
} from './useAssistSession'

const NOW = new Date('2026-01-01T00:00:00.000Z')

function seedSession(id: string, at: number): void {
  window.sessionStorage.setItem(ASSIST_SESSION_STORAGE_KEY, JSON.stringify({ id, at }))
}

function storedPayload(): unknown {
  const raw = window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)
  return raw === null ? null : (JSON.parse(raw) as unknown)
}

beforeEach(() => {
  window.sessionStorage.clear()
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.sessionStorage.clear()
})

describe('useAssistSession · 有效期内复用', () => {
  it('30 分钟内的载荷:挂载时直接复用其中的 sessionId', () => {
    seedSession('sess_within', NOW.getTime() - 10 * 60 * 1000)

    const { result } = renderHook(() => useAssistSession())

    expect(result.current.sessionId).toBe('sess_within')
    // 有效载荷不删除
    expect(storedPayload()).toMatchObject({ id: 'sess_within' })
  })

  it('恰好 30 分钟前写入即视为过期(边界取 >=)', () => {
    seedSession('sess_boundary', NOW.getTime() - ASSIST_SESSION_TTL_MS)

    const { result } = renderHook(() => useAssistSession())

    expect(result.current.sessionId).toBeNull()
    expect(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)).toBeNull()
  })
})

describe('useAssistSession · 过期与脏数据', () => {
  it('超过 30 分钟:不复用,并删除本地载荷', () => {
    seedSession('sess_expired', NOW.getTime() - 31 * 60 * 1000)

    const { result } = renderHook(() => useAssistSession())

    expect(result.current.sessionId).toBeNull()
    expect(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)).toBeNull()
  })

  it('载荷结构不符:按「没有会话」处理,不抛错', () => {
    window.sessionStorage.setItem(ASSIST_SESSION_STORAGE_KEY, '{"id":42,"at":"yesterday"}')

    const { result } = renderHook(() => useAssistSession())

    expect(result.current.sessionId).toBeNull()
  })
})

describe('useAssistSession · 写入与删除', () => {
  it('remember 写入 { id, at } 并更新内存态', () => {
    const { result } = renderHook(() => useAssistSession())

    act(() => {
      result.current.remember('sess_new')
    })

    expect(result.current.sessionId).toBe('sess_new')
    expect(storedPayload()).toEqual({ id: 'sess_new', at: NOW.getTime() })
  })

  it('forget 删除本地载荷并把内存态清空', () => {
    seedSession('sess_within', NOW.getTime() - 60 * 1000)
    const { result } = renderHook(() => useAssistSession())
    expect(result.current.sessionId).toBe('sess_within')

    act(() => {
      result.current.forget()
    })

    expect(result.current.sessionId).toBeNull()
    expect(window.sessionStorage.getItem(ASSIST_SESSION_STORAGE_KEY)).toBeNull()
  })

  it('空 id 不写入(避免把无效会话号递给后端)', () => {
    const { result } = renderHook(() => useAssistSession())

    act(() => {
      result.current.remember('')
    })

    expect(result.current.sessionId).toBeNull()
    expect(storedPayload()).toBeNull()
  })
})

describe('useAssistSession · 存储不可用', () => {
  it('sessionStorage 抛错时退回内存态:remember 仍生效且不崩', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => {
      throw new Error('SecurityError: storage disabled')
    })

    const { result } = renderHook(() => useAssistSession())
    expect(result.current.sessionId).toBeNull()

    act(() => {
      result.current.remember('sess_memory')
    })

    expect(result.current.sessionId).toBe('sess_memory')
  })

  it('存储清空后重新挂载即新会话(刷新不续接,但功能不崩)', () => {
    seedSession('sess_within', NOW.getTime() - 60 * 1000)
    const first = renderHook(() => useAssistSession())
    expect(first.result.current.sessionId).toBe('sess_within')
    first.unmount()

    window.sessionStorage.clear()
    const second = renderHook(() => useAssistSession())

    expect(second.result.current.sessionId).toBeNull()
  })
})