/**
 * 商品写函数用例(openspec 变更 add-manage-backoffice-pages · 任务 5.1;design.md D6 / D8)。
 *
 * 只验证数据注入层对「单件下架端点」的批量编排与逐件幂等键派生
 * (父 agent 裁决 NEEDS-1 / NEEDS-length):
 * - 一次批量意图 = 一次 `delistProducts` 调用,内部按选中商品逐件调用 `delistItems`;
 * - 批次键由意图层给出(`prod.delist:<uuid v4>`,只用于页面与日志);每件请求的键派生为
 *   `<uuid>:<itemId>`(去掉可读域前缀),同批次两件得到两把不同的键;
 * - 派生键长度 = 36 + 1 + len(itemId) ≤ 57(仓库既有 `IDEMPOTENCY_KEY_MAX_LENGTH`,契约 64 的收紧值);
 *   20 字符 itemId 是合法边界,派生键恰为 57;21 字符被拒;
 * - 同一批次重试:每件复用首轮那把派生键(服务端按件回放,不会产生第二笔);
 * - 不同批次:批次键不同,派生键随之不同;
 * - 商品号形态守卫:含 `/`、含 `..`、超长等不合规值在**任何请求发出前**按参数错误拒绝;
 * - 任一件失败时整体拒绝,不吞失败、不伪造成功。
 *
 * 端点模块用模块替身:只替换 `prod.delistItems`,其余导出保留真实实现。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { ApiError, IDEMPOTENCY_KEY_MAX_LENGTH, prod as prodApi } from '@minsheng/api-client'
import { createQueryClient } from '../../../query'
import {
  DELIST_DERIVED_KEY_MAX_LENGTH,
  DELIST_ITEM_ID_MAX_LENGTH,
  assertDelistItemId,
  delistItemIntentKey,
  delistProducts,
  useProductSkus,
} from './data'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    prod: { ...actual.prod, delistItems: vi.fn(), getItemsSkus: vi.fn() },
  }
})

const delistItems = vi.mocked(prodApi.delistItems)
const getItemsSkus = vi.mocked(prodApi.getItemsSkus)

/** 两个不同批次的 uuid 与批次键(批次键形态与 `useIntentKey` 生成的一致) */
const UUID_A = '123e4567-e89b-42d3-a456-426614174000'
const UUID_B = '223e4567-e89b-42d3-a456-426614174000'
const BATCH_A = `prod.delist:${UUID_A}`
const BATCH_B = `prod.delist:${UUID_B}`

/** 派生键形态:`<uuid>:<itemId>`(不带 `prod.delist:` 域前缀) */
const DERIVED_KEY_PATTERN = /^[0-9a-f-]{36}:item_\w+$/

/** 本轮逐件请求实际带上的 Idempotency-Key(按调用顺序) */
function delistKeys(): string[] {
  return delistItems.mock.calls.map(([, intentKey]) => {
    if (intentKey === undefined) throw new Error('下架请求没有携带幂等键')
    return intentKey
  })
}

beforeEach(() => {
  delistItems.mockReset()
  getItemsSkus.mockReset()
  delistItems.mockImplementation(async (itemId: string) => ({
    itemId,
    status: 'DELISTED',
    delistedAt: '2026-11-23T10:00:00Z',
  }))
})

afterEach(cleanup)

describe('delistProducts(批量下架编排)', () => {
  it('同批次两件:逐件调用单件端点,每件派生出不同且合规的幂等键', async () => {
    const results = await delistProducts(['item_1', 'item_2'], BATCH_A)

    expect(delistItems).toHaveBeenCalledTimes(2)
    expect(delistItems.mock.calls.map(([itemId]) => itemId)).toEqual(['item_1', 'item_2'])

    const keys = delistKeys()
    // 两件不使用同一把键:每件的幂等域独立
    expect(keys[0]).not.toBe(keys[1])
    for (const key of keys) {
      expect(key).toMatch(DERIVED_KEY_PATTERN)
      // 长度 = 36 + 1 + len(itemId),不超过仓库既有幂等键上限 57
      expect(key.length).toBeLessThanOrEqual(DELIST_DERIVED_KEY_MAX_LENGTH)
      expect(key.length).toBeLessThanOrEqual(IDEMPOTENCY_KEY_MAX_LENGTH)
    }
    expect(keys).toEqual([
      delistItemIntentKey(BATCH_A, 'item_1'),
      delistItemIntentKey(BATCH_A, 'item_2'),
    ])
    // 派生键不带可读域前缀
    expect(keys).toEqual([`${UUID_A}:item_1`, `${UUID_A}:item_2`])
    expect(keys[0]?.startsWith('prod.delist:')).toBe(false)

    expect(results.map((result) => result.itemId)).toEqual(['item_1', 'item_2'])
  })

  it('同批次重试:每件复用的派生键与首轮完全相同(按件回放,不产生第二笔)', async () => {
    await delistProducts(['item_1', 'item_2'], BATCH_A)
    const firstRound = delistKeys()

    delistItems.mockClear()
    await delistProducts(['item_1', 'item_2'], BATCH_A)
    const secondRound = delistKeys()

    expect(firstRound).toHaveLength(2)
    expect(secondRound).toEqual(firstRound)
  })

  it('不同批次:同一件商品的派生键不同', async () => {
    await delistProducts(['item_1'], BATCH_A)
    const firstRoundKey = delistKeys()[0]

    delistItems.mockClear()
    await delistProducts(['item_1'], BATCH_B)
    const secondRoundKey = delistKeys()[0]

    expect(firstRoundKey).toBe(`${UUID_A}:item_1`)
    expect(secondRoundKey).toBe(`${UUID_B}:item_1`)
    expect(secondRoundKey).not.toBe(firstRoundKey)
  })

  it('20 字符 itemId 合法,派生键恰为 57(长度边界)', async () => {
    const itemId = `item_${'a'.repeat(15)}` // 5 + 15 = 20 字符
    expect(itemId).toHaveLength(DELIST_ITEM_ID_MAX_LENGTH)
    expect(DELIST_ITEM_ID_MAX_LENGTH).toBe(20)
    // 派生长度上限直接对齐仓库既有常量,不另有魔数
    expect(DELIST_DERIVED_KEY_MAX_LENGTH).toBe(IDEMPOTENCY_KEY_MAX_LENGTH)
    expect(DELIST_DERIVED_KEY_MAX_LENGTH).toBe(57)

    const key = delistItemIntentKey(BATCH_A, itemId)
    expect(key).toBe(`${UUID_A}:${itemId}`)
    expect(key).toHaveLength(36 + 1 + itemId.length)
    expect(key).toHaveLength(57)

    await delistProducts([itemId], BATCH_A)
    expect(delistKeys()).toEqual([key])
  })

  it('21 字符 itemId 被拒:参数错误且一次请求都不发', async () => {
    const itemId = `item_${'a'.repeat(16)}` // 5 + 16 = 21 字符
    expect(itemId).toHaveLength(21)

    await expect(delistProducts(['item_1', itemId], BATCH_A)).rejects.toMatchObject({
      code: 1002,
    })
    expect(delistItems).not.toHaveBeenCalled()
  })

  it.each([
    { name: '含路径分隔符 /', itemId: 'item_1/2' },
    { name: '含 ..', itemId: 'item_..' },
    { name: '形态超出 15 位', itemId: `item_${'a'.repeat(30)}` },
    { name: '完全不是商品号', itemId: 'not-an-item' },
  ])('非法商品号($name)按参数错误拒绝,且一次请求都不发', async ({ itemId }) => {
    // 前面放一个合法商品号:守卫必须在**任何**请求发出前整体拒绝,不能出现半批下架
    await expect(delistProducts(['item_1', itemId], BATCH_A)).rejects.toMatchObject({
      code: 1002,
    })
    expect(delistItems).not.toHaveBeenCalled()
  })

  it('空选中不发任何请求', async () => {
    await expect(delistProducts([], BATCH_A)).resolves.toEqual([])
    expect(delistItems).not.toHaveBeenCalled()
  })

  it('任一件失败时整体拒绝,不吞失败', async () => {
    delistItems.mockRejectedValueOnce(
      new ApiError('状态不允许该操作', { kind: 'business', code: 3007 }),
    )

    await expect(delistProducts(['item_1', 'item_2'], BATCH_A)).rejects.toMatchObject({
      code: 3007,
    })
  })
})

describe('assertDelistItemId(商品号形态守卫)', () => {
  it('合规商品号通过(含契约示例与 20 字符边界);不合规抛参数错误', () => {
    expect(() => assertDelistItemId('item_20260901001')).not.toThrow() // 契约示例,16 字符
    expect(() => assertDelistItemId('item_20261123001')).not.toThrow()
    expect(() => assertDelistItemId('item_1')).not.toThrow()
    expect(() => assertDelistItemId(`item_${'a'.repeat(15)}`)).not.toThrow() // 20 字符边界

    expect(() => assertDelistItemId(`item_${'a'.repeat(16)}`)).toThrow(ApiError) // 21 字符
    expect(() => assertDelistItemId('item_1/2')).toThrow(ApiError)
    expect(() => assertDelistItemId('item_..')).toThrow(ApiError)
  })
})

/**
 * 规格与库存取数(任务 5.1):`GET /prod/items/{itemId}/skus` 不分页全量返回,
 * 抽屉打开时才按 itemId 请求;itemId 为空(抽屉关闭)时查询层 `enabled=false` 不发请求。
 */
describe('useProductSkus(规格与库存取数)', () => {
  const wrapperFor = (client: QueryClient) =>
    ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client }, children)

  const SKU_PAYLOAD = {
    itemId: 'item_1',
    skus: [
      { skuId: 'sku_1', spec: '10kg/袋', price: '30.00', stock: 0, available: false },
    ],
  }

  it('按 itemId 请求规格端点,查询键落在 prod.getItemsSkus 并带 itemId 参数', async () => {
    getItemsSkus.mockResolvedValue(SKU_PAYLOAD)
    const client = createQueryClient({ retry: 0 })

    const { result } = renderHook(() => useProductSkus('item_1'), {
      wrapper: wrapperFor(client),
    })

    await waitFor(() => expect(result.current.state.status).toBe('success'))
    expect(getItemsSkus).toHaveBeenCalledTimes(1)
    expect(getItemsSkus).toHaveBeenCalledWith('item_1')
    expect(client.getQueryCache().getAll().map((query) => query.queryKey)).toEqual([
      ['prod', 'getItemsSkus', { itemId: 'item_1' }],
    ])
  })

  it('itemId 为空串(抽屉关闭)时不发请求', async () => {
    const client = createQueryClient({ retry: 0 })
    renderHook(() => useProductSkus(''), { wrapper: wrapperFor(client) })

    await act(async () => {
      await Promise.resolve()
    })
    expect(getItemsSkus).not.toHaveBeenCalled()
  })
})