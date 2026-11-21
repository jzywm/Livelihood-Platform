import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook } from '@testing-library/react'
import { Role, createSafeStorage } from '@minsheng/shared'
import type { StorageLike } from '@minsheng/shared'
import { ApiError, fingerprint } from '@minsheng/api-client'
import { useIntentKey } from './useIntentKey'
import type { IntentSubmit, IntentSubmitContext, UseIntentKeyInput, UseIntentKeyOptions } from './useIntentKey'
import {
  INTENT_MAX_RECORDS,
  INTENT_TTL_MS,
  clearIntentRecords,
  intentStorageKey,
  readIntentRecords,
  removeIntentRecord,
  writeUnknownIntent,
} from '../lib/intentStorage'
import { useSessionStore } from '../stores/sessionStore'

/** 内存 sessionStorage:暴露 dump 便于断言键空间与物理清理 */
const createMemoryStorage = (): StorageLike & { readonly dump: Map<string, string> } => {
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

const loginAs = (userId: string): void => {
  act(() => {
    useSessionStore.getState().login({
      token: `token-${userId}`,
      roles: [Role.OPERATOR],
      primaryRole: Role.OPERATOR,
      userId,
    })
  })
}

const logout = (): void => {
  act(() => {
    useSessionStore.getState().logout()
  })
}

const BASE_PROPS: UseIntentKeyInput = {
  intent: 'acc.bind',
  payload: { amount: '100.00' },
  route: '/wallet/bind',
}

/** 每次用例独立的内存存储、确定性键生成器与假时钟 */
const setup = () => {
  const memory = createMemoryStorage()
  const storage = createSafeStorage(memory, true)

  let sequence = 0
  const generateKey = (intent: string): string => {
    sequence += 1
    return `${intent}:00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`
  }

  let now = 1_000_000
  const options: UseIntentKeyOptions = {
    generateKey,
    now: () => now,
    storage,
  }

  const renderIntent = (props: Partial<UseIntentKeyInput> = {}) =>
    renderHook((input: UseIntentKeyInput) => useIntentKey(input, options), {
      initialProps: { ...BASE_PROPS, ...props },
    })

  return {
    memory,
    storage,
    generateKey,
    renderIntent,
    setNow: (value: number) => {
      now = value
    },
    getNow: () => now,
  }
}

beforeEach(() => {
  act(() => {
    useSessionStore.getState().logout()
  })
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
  act(() => {
    useSessionStore.getState().logout()
  })
  sessionStorage.clear()
  vi.restoreAllMocks()
})

describe('useIntentKey · 同指纹复用 / 指纹变化换键', () => {
  it('同一份数据重新渲染（新对象、同内容）复用同一个键', () => {
    loginAs('u-A')
    const { renderIntent } = setup()
    const { result, rerender } = renderIntent()

    const firstKey = result.current.key
    expect(firstKey).toMatch(/^acc\.bind:/)
    expect(result.current.phase).toBe('idle')

    rerender({ ...BASE_PROPS, payload: { amount: '100.00' } })
    expect(result.current.key).toBe(firstKey)
    expect(result.current.phase).toBe('idle')
  })

  it('改金额（指纹变化）换键，并回到 idle', () => {
    loginAs('u-A')
    const { renderIntent } = setup()
    const { result, rerender } = renderIntent()

    const firstKey = result.current.key
    rerender({ ...BASE_PROPS, payload: { amount: '200.00' } })

    expect(result.current.key).not.toBe(firstKey)
    expect(result.current.phase).toBe('idle')
  })

  it('enabled=false 或无提交函数时 submit 不执行', async () => {
    loginAs('u-A')
    const { renderIntent } = setup()
    const task = vi.fn<IntentSubmit>(async () => ({ status: 200, code: 0 }))

    const disabled = renderIntent({ enabled: false, submit: task })
    await act(async () => {
      await expect(disabled.result.current.submit()).resolves.toBeNull()
    })
    expect(task).not.toHaveBeenCalled()
    disabled.unmount()

    const noTask = renderIntent()
    await act(async () => {
      await expect(noTask.result.current.submit()).resolves.toBeNull()
    })
  })
})

describe('useIntentKey · 双击与结果流转', () => {
  it('双击提交产生两次请求但携带同一个键，成功后才轮换', async () => {
    loginAs('u-A')
    const { renderIntent } = setup()
    const calls: string[] = []
    const submit: IntentSubmit = async ({ key }: IntentSubmitContext) => {
      calls.push(key)
      return { status: 200, code: 0 }
    }
    const { result } = renderIntent({ submit })

    const firstKey = result.current.key
    await act(async () => {
      const first = result.current.submit()
      const second = result.current.submit()
      await Promise.all([first, second])
    })

    expect(calls).toHaveLength(2)
    expect(calls[0]).toBe(firstKey)
    expect(calls[1]).toBe(firstKey)
    expect(result.current.phase).toBe('success')
    expect(result.current.key).not.toBe(firstKey)
    expect(result.current.error).toMatchObject({ code: 0 })
  })

  it('明确失败后轮换新键，失败信息留给 describeCode', async () => {
    loginAs('u-A')
    const { renderIntent, storage, getNow } = setup()
    const submit: IntentSubmit = async () => {
      throw new ApiError('支付通道失败', {
        kind: 'business',
        code: 4002,
        status: 200,
        traceId: 'trace-4002',
      })
    }
    const { result } = renderIntent({ submit })
    const firstKey = result.current.key
    expect(readIntentRecords('u-A', getNow(), storage)).toHaveLength(0)

    await act(async () => {
      await result.current.submit()
    })

    expect(result.current.phase).toBe('failed')
    expect(result.current.error).toMatchObject({ code: 4002, traceId: 'trace-4002' })
    expect(result.current.key).not.toBe(firstKey)
    expect(readIntentRecords('u-A', getNow(), storage)).toHaveLength(0)
  })

  it('改金额后重提使用新键（旧失败键不得复用）', async () => {
    loginAs('u-A')
    const { renderIntent } = setup()
    const keys: string[] = []
    const submit: IntentSubmit = async ({ key }) => {
      keys.push(key)
      return { status: 200, code: 4002 }
    }
    const { result, rerender } = renderIntent({ submit })

    await act(async () => {
      await result.current.submit()
    })
    const failedKey = result.current.key

    rerender({ ...BASE_PROPS, payload: { amount: '300.00' }, submit })
    const changedKey = result.current.key
    expect(changedKey).not.toBe(failedKey)

    await act(async () => {
      await result.current.submit()
    })

    expect(keys[0]).not.toBe(keys[1])
    expect(keys[1]).toBe(changedKey)
    expect(result.current.phase).toBe('failed')
  })
})

describe('useIntentKey · 未知结果与刷新恢复', () => {
  it('超时判未知：保留同键、锁定提交、持久化；确认无记录后用同一键重提', async () => {
    loginAs('u-A')
    const { renderIntent, storage, getNow } = setup()
    let calls = 0
    const timeoutSubmit: IntentSubmit = async () => {
      calls += 1
      throw new ApiError('请求超时', { kind: 'timeout' })
    }
    const { result } = renderIntent({ submit: timeoutSubmit })

    const firstKey = result.current.key
    await act(async () => {
      await expect(result.current.submit()).resolves.toBe('unknown')
    })

    expect(result.current.phase).toBe('unknown')
    expect(result.current.key).toBe(firstKey)
    expect(result.current.error).toMatchObject({ kind: 'timeout' })
    expect(calls).toBe(1)
    expect(readIntentRecords('u-A', getNow(), storage)).toHaveLength(1)

    // 未知态下再次 submit:不执行、不自动重试
    await act(async () => {
      await expect(result.current.submit()).resolves.toBeNull()
    })
    expect(calls).toBe(1)
    expect(result.current.key).toBe(firstKey)

    act(() => {
      result.current.acknowledgeMissing()
    })
    expect(result.current.phase).toBe('idle')
    const nextKey = result.current.key
    // 安全关键:确认「记录中没有」不换键 —— 首笔可能已在服务端成功,同键重提才会回放首次结果
    expect(nextKey).toBe(firstKey)
    expect(readIntentRecords('u-A', getNow(), storage)).toHaveLength(0)

    await act(async () => {
      await expect(
        result.current.submit(async () => ({ status: 200, code: 0 })),
      ).resolves.toBe('success')
    })
    expect(calls).toBe(1)
    expect(result.current.phase).toBe('success')
    expect(result.current.key).not.toBe(nextKey)
  })

  it('刷新后恢复同一键与 unknown 阶段；确认后记录被清掉且键不变', async () => {
    loginAs('u-A')
    const context = setup()
    let calls = 0
    const submit: IntentSubmit = async () => {
      calls += 1
      return { kind: 'timeout' }
    }

    const first = context.renderIntent({ submit })
    const firstKey = first.result.current.key
    await act(async () => {
      await first.result.current.submit()
    })
    expect(first.result.current.phase).toBe('unknown')
    expect(context.storage.getItem(intentStorageKey('u-A'))).not.toBeNull()
    first.unmount()

    const second = context.renderIntent({ submit })
    expect(second.result.current.key).toBe(firstKey)
    expect(second.result.current.phase).toBe('unknown')
    expect(calls).toBe(1)

    await act(async () => {
      await expect(second.result.current.submit()).resolves.toBeNull()
    })
    expect(calls).toBe(1)

    act(() => {
      second.result.current.acknowledgeMissing()
    })
    expect(second.result.current.phase).toBe('idle')
    expect(second.result.current.key).toBe(firstKey)
    expect(context.storage.getItem(intentStorageKey('u-A'))).toBeNull()
  })

  it('过期（≥24h）的未知记录不被恢复', () => {
    loginAs('u-A')
    const context = setup()
    const staleKey = 'acc.bind:00000000-0000-4000-8000-999999999999'
    writeUnknownIntent(
      'u-A',
      { route: BASE_PROPS.route as string, fp: fingerprint(BASE_PROPS.payload), key: staleKey },
      1_000,
      context.storage,
    )
    context.setNow(1_000 + INTENT_TTL_MS)

    const { result } = context.renderIntent()
    expect(result.current.key).not.toBe(staleKey)
    expect(result.current.phase).toBe('idle')
    expect(readIntentRecords('u-A', context.getNow(), context.storage)).toHaveLength(0)
  })
})

describe('useIntentKey · 账号隔离与登出清理', () => {
  it('A→B 换号后清掉 A 的记录并换新键；登出后不再保留', async () => {
    const context = setup()
    loginAs('u-A')
    const submit: IntentSubmit = async () => ({ kind: 'timeout' })
    const { result } = context.renderIntent({ submit })

    const keyA = result.current.key
    await act(async () => {
      await result.current.submit()
    })
    expect(result.current.phase).toBe('unknown')
    expect(readIntentRecords('u-A', context.getNow(), context.storage)).toHaveLength(1)

    loginAs('u-B')
    expect(result.current.phase).toBe('idle')
    expect(result.current.key).not.toBe(keyA)
    expect(readIntentRecords('u-A', context.getNow(), context.storage)).toHaveLength(0)
    expect(readIntentRecords('u-B', context.getNow(), context.storage)).toHaveLength(0)

    const keyB = result.current.key
    await act(async () => {
      await result.current.submit()
    })
    expect(result.current.phase).toBe('unknown')
    expect(result.current.key).toBe(keyB)
    expect(readIntentRecords('u-B', context.getNow(), context.storage)).toHaveLength(1)

    logout()
    expect(result.current.phase).toBe('idle')
    expect(result.current.key).not.toBe(keyB)
    expect(readIntentRecords('u-B', context.getNow(), context.storage)).toHaveLength(0)
  })

  it('userId 为空时不写持久化，但内存里仍保持未知态', async () => {
    logout()
    const context = setup()
    const submit: IntentSubmit = async () => ({ kind: 'network' })
    const { result } = context.renderIntent({ submit })

    await act(async () => {
      await result.current.submit()
    })

    expect(result.current.phase).toBe('unknown')
    expect(context.memory.dump.size).toBe(0)
  })

  it('sessionStore.logout / 换号清空默认存储里的当前账号记录', () => {
    loginAs('u-A')
    expect(sessionStorage.length).toBe(0)

    writeUnknownIntent(
      'u-A',
      { route: '/wallet/bind', fp: 'fp-store-a', key: 'acc.bind:00000000-0000-4000-8000-000000000001' },
      1_000,
    )
    expect(readIntentRecords('u-A', 1_000)).toHaveLength(1)

    loginAs('u-B')
    expect(readIntentRecords('u-A', 1_000)).toHaveLength(0)
    expect(sessionStorage.getItem(intentStorageKey('u-A'))).toBeNull()

    writeUnknownIntent(
      'u-B',
      { route: '/wallet/bind', fp: 'fp-store-b', key: 'acc.bind:00000000-0000-4000-8000-000000000002' },
      1_000,
    )
    expect(readIntentRecords('u-B', 1_000)).toHaveLength(1)

    logout()
    expect(readIntentRecords('u-B', 1_000)).toHaveLength(0)
    expect(sessionStorage.getItem(intentStorageKey('u-B'))).toBeNull()
  })
})

describe('intentStorage · TTL / 上限 / 覆盖', () => {
  it('只保留最新 5 条，同一 route+fp 覆盖而不是追加', () => {
    const { memory, storage } = setup()
    const base = 1_000

    for (let index = 0; index < 6; index += 1) {
      writeUnknownIntent(
        'u-A',
        { route: '/wallet/bind', fp: `fp-${index}`, key: `acc.bind:key-${index}` },
        base + index,
        storage,
      )
    }

    const records = readIntentRecords('u-A', base + 10, storage)
    expect(records).toHaveLength(INTENT_MAX_RECORDS)
    expect(records.map((record) => record.fp)).toEqual(['fp-1', 'fp-2', 'fp-3', 'fp-4', 'fp-5'])
    expect(memory.dump.has('msz:intent:u-A')).toBe(true)

    writeUnknownIntent(
      'u-A',
      { route: '/wallet/bind', fp: 'fp-5', key: 'acc.bind:key-latest' },
      base + 20,
      storage,
    )
    const updated = readIntentRecords('u-A', base + 21, storage)
    expect(updated.filter((record) => record.fp === 'fp-5')).toHaveLength(1)
    expect(updated.find((record) => record.fp === 'fp-5')?.key).toBe('acc.bind:key-latest')
  })

  it('损坏的 JSON / 非数组降级为空记录，不影响页面', () => {
    const { storage } = setup()
    storage.setItem('msz:intent:u-A', 'not-json')
    expect(readIntentRecords('u-A', 1_000, storage)).toEqual([])

    storage.setItem('msz:intent:u-A', JSON.stringify({ route: '/x' }))
    expect(readIntentRecords('u-A', 1_000, storage)).toEqual([])
  })

  it('删除一条记录时保留同账号的其他意图，clear 清空整个键空间', () => {
    const { storage } = setup()
    writeUnknownIntent(
      'u-A',
      { route: '/wallet/bind', fp: 'fp-1', key: 'acc.bind:key-1' },
      1_000,
      storage,
    )
    writeUnknownIntent(
      'u-A',
      { route: '/wallet/reconcile', fp: 'fp-2', key: 'acc.reconcile:key-2' },
      1_001,
      storage,
    )

    removeIntentRecord('u-A', '/wallet/bind', 'fp-1', 1_002, storage)
    const remaining = readIntentRecords('u-A', 1_002, storage)
    expect(remaining).toHaveLength(1)
    expect(remaining[0].fp).toBe('fp-2')

    clearIntentRecords('u-A', storage)
    expect(readIntentRecords('u-A', 1_002, storage)).toEqual([])
    // 账号未确定时是 no-op，不会写到 "null" 键
    clearIntentRecords(null, storage)
    expect(storage.getItem('msz:intent:null')).toBeNull()
  })
})
