import { afterEach, describe, expect, it } from 'vitest'
import {
  SESSION_HINT_KEY,
  clearSessionHint,
  hasSessionHint,
  markSessionHint,
} from './sessionHint'
import type { HintStorage } from './sessionHint'

/**
 * 「本机曾登录」提示标记单测(add-desktop-session-bootstrap tasks 2.2)。
 *
 * 断言三条不变量:
 * 1. 只写固定值 `'1'`,不写令牌/账户/角色(可读存储里出现敏感值即违规);
 * 2. 存储不可用或抛错时一律退化为「没有标记」,且**不抛异常**打断启动/登出;
 * 3. 默认落在 `localStorage`(跨进程重启保留),不是 sessionStorage。
 */
function memoryStorage(initial: Record<string, string> = {}): HintStorage & { readonly raw: Map<string, string> } {
  const raw = new Map(Object.entries(initial))
  return {
    raw,
    getItem: (key) => raw.get(key) ?? null,
    setItem: (key, value) => {
      raw.set(key, value)
    },
    removeItem: (key) => {
      raw.delete(key)
    },
  }
}

afterEach(() => {
  window.localStorage.clear()
})

describe('sessionHint · 读写语义', () => {
  it('未置位时判为「无标记」', () => {
    expect(hasSessionHint(memoryStorage())).toBe(false)
  })

  it('置位后只写入固定值 1,再读为 true', () => {
    const storage = memoryStorage()
    markSessionHint(storage)

    expect(storage.raw.get(SESSION_HINT_KEY)).toBe('1')
    expect(hasSessionHint(storage)).toBe(true)
    // 标记只有一个键:不夹带任何账户/角色/令牌字段
    expect([...storage.raw.keys()]).toEqual([SESSION_HINT_KEY])
  })

  it('清除后判为「无标记」', () => {
    const storage = memoryStorage()
    markSessionHint(storage)
    clearSessionHint(storage)

    expect(hasSessionHint(storage)).toBe(false)
    expect(storage.raw.size).toBe(0)
  })

  it('已被改写成其它值时按「无标记」处理(不信任外部写入)', () => {
    expect(hasSessionHint(memoryStorage({ [SESSION_HINT_KEY]: 'yes' }))).toBe(false)
    expect(hasSessionHint(memoryStorage({ [SESSION_HINT_KEY]: 'true' }))).toBe(false)
  })
})

describe('sessionHint · 存储不可用的退化', () => {
  it('存储为 null(不可用)时:读 false,写与清都不抛', () => {
    expect(hasSessionHint(null)).toBe(false)
    expect(() => markSessionHint(null)).not.toThrow()
    expect(() => clearSessionHint(null)).not.toThrow()
  })

  it('存储本身抛错(隐私模式/配额)时不向上冒泡', () => {
    const throwing: HintStorage = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: () => {
        throw new Error('SecurityError')
      },
    }

    expect(hasSessionHint(throwing)).toBe(false)
    expect(() => markSessionHint(throwing)).not.toThrow()
    expect(() => clearSessionHint(throwing)).not.toThrow()
  })
})

describe('sessionHint · 默认存储', () => {
  it('默认写 localStorage(桌面端跨进程重启保留),不写 sessionStorage', () => {
    markSessionHint()

    expect(window.localStorage.getItem(SESSION_HINT_KEY)).toBe('1')
    expect(window.sessionStorage.getItem(SESSION_HINT_KEY)).toBeNull()
    expect(hasSessionHint()).toBe(true)

    clearSessionHint()
    expect(hasSessionHint()).toBe(false)
  })
})
