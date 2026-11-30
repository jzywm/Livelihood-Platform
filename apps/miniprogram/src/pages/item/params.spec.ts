import { describe, expect, it } from 'vitest'
import { parseItemDetailQuery } from './params'

/**
 * P-10 query 归一(任务 2.8)。
 *
 * `itemId` 来源:`src/router/routes.ts` 的 P-10 注册项,是契约路径参数,必填;
 * `skuId` 可选,只用于预选规格。缺 `itemId` 返回 null,由页面落缺参态(不白屏)。
 */
describe('P-10 itemId / skuId 解析', () => {
  it('itemId 与 skuId 原样保留契约名,不做二次改名', () => {
    expect(parseItemDetailQuery({ itemId: 'item_20260901001', skuId: 'sku_1' })).toEqual({
      itemId: 'item_20260901001',
      skuId: 'sku_1',
    })
  })

  it('skuId 缺省时为 null,不算缺参', () => {
    expect(parseItemDetailQuery({ itemId: 'item_1' })).toEqual({ itemId: 'item_1', skuId: null })
    expect(parseItemDetailQuery({ itemId: 'item_1', skuId: '   ' })).toEqual({
      itemId: 'item_1',
      skuId: null,
    })
  })

  it('缺 itemId(或空串)返回 null,页面据此进入缺参态', () => {
    expect(parseItemDetailQuery()).toBeNull()
    expect(parseItemDetailQuery({})).toBeNull()
    expect(parseItemDetailQuery({ itemId: '' })).toBeNull()
    expect(parseItemDetailQuery({ itemId: '  ' })).toBeNull()
    expect(parseItemDetailQuery({ itemId: 'item_1', skuId: '' })).toEqual({
      itemId: 'item_1',
      skuId: null,
    })
  })

  it('数字参数按十进制字符串收,非法类型视为未提供', () => {
    expect(parseItemDetailQuery({ itemId: 1001 })).toEqual({ itemId: '1001', skuId: null })
    expect(parseItemDetailQuery({ itemId: { bad: true } })).toBeNull()
  })
})
