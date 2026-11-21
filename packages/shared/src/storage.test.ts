import { describe, expect, it } from 'vitest'
import {
  INTENT_KEY_PREFIX,
  createSafeStorage,
  isAllowedStorageKey,
  isDevOrTestEnv,
  safeStorage,
  type StorageLike,
} from './storage'

/** 内存存储:模拟 sessionStorage,并暴露底层字典供断言 */
const createMemoryStore = (): StorageLike & { readonly dump: Map<string, string> } => {
  const dump = new Map<string, string>()
  return {
    dump,
    getItem: (key: string) => dump.get(key) ?? null,
    setItem: (key: string, value: string) => {
      dump.set(key, value)
    },
    removeItem: (key: string) => {
      dump.delete(key)
    },
  }
}

describe('isAllowedStorageKey · 白名单以 msz:intent: 为前缀', () => {
  it('放行意图键', () => {
    expect(INTENT_KEY_PREFIX).toBe('msz:intent:')
    expect(isAllowedStorageKey('msz:intent:user-1')).toBe(true)
    expect(isAllowedStorageKey('msz:intent:user-1:order')).toBe(true)
  })

  it('拒绝非白名单键、空后缀与空值', () => {
    expect(isAllowedStorageKey('auth:token')).toBe(false)
    expect(isAllowedStorageKey('msz:intent:')).toBe(false)
    expect(isAllowedStorageKey('MSZ:INTENT:user-1')).toBe(false)
    expect(isAllowedStorageKey('msz:other:user-1')).toBe(false)
    expect(isAllowedStorageKey('')).toBe(false)
    expect(isAllowedStorageKey(null)).toBe(false)
    expect(isAllowedStorageKey(undefined)).toBe(false)
  })
})

describe('createSafeStorage · 开发/测试环境对非白名单键抛错', () => {
  it('写入非白名单键抛错且不落盘', () => {
    const store = createMemoryStore()
    const storage = createSafeStorage(store, true)

    expect(() => storage.setItem('auth:token', 'plaintext-token')).toThrow(/白名单/)
    expect(store.dump.size).toBe(0)
  })

  it('读取与删除非白名单键同样抛错', () => {
    const storage = createSafeStorage(createMemoryStore(), true)
    expect(() => storage.getItem('auth:token')).toThrow(/白名单/)
    expect(() => storage.removeItem('auth:token')).toThrow(/白名单/)
  })

  it('抛出信息带白名单前缀与文档出处', () => {
    const storage = createSafeStorage(createMemoryStore(), true)
    expect(() => storage.setItem('auth:token', 'x')).toThrow(/msz:intent:/)
    expect(() => storage.setItem('auth:token', 'x')).toThrow(/06/)
  })
})

describe('createSafeStorage · 生产环境静默忽略', () => {
  it('非白名单写入不抛错、不落盘,读取返回 null', () => {
    const store = createMemoryStore()
    const storage = createSafeStorage(store, false)

    expect(() => storage.setItem('auth:token', 'plaintext-token')).not.toThrow()
    expect(store.dump.size).toBe(0)
    expect(storage.getItem('auth:token')).toBeNull()
    expect(() => storage.removeItem('auth:token')).not.toThrow()
  })
})

describe('createSafeStorage · 白名单键读写', () => {
  it('set/get/remove 走底层存储', () => {
    const store = createMemoryStore()
    const storage = createSafeStorage(store, true)

    storage.setItem('msz:intent:user-1', '{"key":"abc"}')
    expect(store.dump.get('msz:intent:user-1')).toBe('{"key":"abc"}')
    expect(storage.getItem('msz:intent:user-1')).toBe('{"key":"abc"}')

    storage.removeItem('msz:intent:user-1')
    expect(storage.getItem('msz:intent:user-1')).toBeNull()
  })

  it('底层存储异常时降级为不持久化,不打断页面', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('storage disabled')
      },
      setItem: () => {
        throw new Error('quota exceeded')
      },
      removeItem: () => {
        throw new Error('storage disabled')
      },
    }
    const storage = createSafeStorage(broken, true)

    expect(() => storage.setItem('msz:intent:user-1', 'x')).not.toThrow()
    expect(storage.getItem('msz:intent:user-1')).toBeNull()
    expect(() => storage.removeItem('msz:intent:user-1')).not.toThrow()
  })
})

describe('环境判定与应用默认实例', () => {
  it('vitest 下判定为开发/测试环境', () => {
    expect(isDevOrTestEnv()).toBe(true)
  })

  it('默认实例在测试环境拒绝非白名单键', () => {
    expect(() => safeStorage.setItem('auth:token', 'plaintext-token')).toThrow(/白名单/)
    expect(() => safeStorage.getItem('auth:token')).toThrow(/白名单/)
  })
})
