/**
 * P-03 参数归一单测(任务 2.3 验收 1 / 2)。
 *
 * 覆盖:
 * - 「页大小超限被夹到 100」:`pageSize=1000` → 请求参数 `pageSize=100`;`0` / `abc` / `-5` → 回退默认;
 * - 「空筛选回退默认」:空白关键词、空品类、未填信用分 → query 里不出现这些键(更不出现空串);
 * - `minScore` 合法区间与非法值回退(契约 `minimum: 0` / `maximum: 100`);
 * - 只产出契约内的五个参数:没有 `sort` / 坐标 / 距离(口径 P-18)。
 */

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_SHOPS_QUERY_PARAMS,
  SHOPS_MIN_SCORE_ERROR,
  SHOPS_PAGE_SIZE_DEFAULT,
  SHOPS_PAGE_SIZE_MAX,
  SHOPS_TEXT_MAX_LENGTH,
  buildMerchantsQuery,
  checkShopsMinScore,
  normalizeShopsParams,
} from './params'

describe('页大小归一(契约 PageSize:默认 20、上限 100)', () => {
  it('页大小超限被夹到 100', () => {
    expect(normalizeShopsParams({ pageSize: 1000 }).pageSize).toBe(SHOPS_PAGE_SIZE_MAX)
    expect(normalizeShopsParams({ pageSize: '250' }).pageSize).toBe(100)
    expect(buildMerchantsQuery(normalizeShopsParams({ pageSize: 1000 })).pageSize).toBe(100)
  })

  it('页大小在区间内原样保留(含上限 100)', () => {
    expect(normalizeShopsParams({ pageSize: 100 }).pageSize).toBe(100)
    expect(normalizeShopsParams({ pageSize: 7 }).pageSize).toBe(7)
  })

  it('0 / 负数 / 非数字回退默认 20', () => {
    for (const raw of [0, -5, 'abc', '', '   ', null, undefined, Number.NaN]) {
      expect(normalizeShopsParams({ pageSize: raw }).pageSize).toBe(SHOPS_PAGE_SIZE_DEFAULT)
    }
    expect(SHOPS_PAGE_SIZE_DEFAULT).toBe(20)
  })

  it('页码从 1 开始,0 / 负数 / 小数 / 非数字回退 1', () => {
    expect(normalizeShopsParams({ page: 3 }).page).toBe(3)
    for (const raw of [0, -1, 1.5, 'abc', '', null]) {
      expect(normalizeShopsParams({ page: raw }).page).toBe(1)
    }
  })
})

describe('空筛选回退默认', () => {
  it('空白关键词 / 空品类 / 未填信用分不进入 query(不含空值)', () => {
    const params = normalizeShopsParams({ keyword: '   ', category: '', minScore: '' })
    expect(params).toEqual({ ...DEFAULT_SHOPS_QUERY_PARAMS })

    const query = buildMerchantsQuery(params)
    expect(Object.keys(query).sort()).toEqual(['page', 'pageSize'])
    expect(query.keyword).toBeUndefined()
    expect(query.category).toBeUndefined()
    expect(query.minScore).toBeUndefined()

    const serialized = JSON.stringify(query)
    expect(serialized).not.toContain('""')
    expect(serialized).not.toContain('null')
  })

  it('文本筛选去首尾空白并截断到契约 maxLength 50', () => {
    expect(normalizeShopsParams({ keyword: '  张*饭馆  ' }).keyword).toBe('张*饭馆')
    const longKeyword = '铺'.repeat(SHOPS_TEXT_MAX_LENGTH + 10)
    expect(normalizeShopsParams({ keyword: longKeyword }).keyword).toHaveLength(
      SHOPS_TEXT_MAX_LENGTH,
    )
    expect(SHOPS_TEXT_MAX_LENGTH).toBe(50)
  })

  it('默认参数即空筛选 + 第 1 页 + 契约默认页大小', () => {
    expect(DEFAULT_SHOPS_QUERY_PARAMS).toEqual({
      keyword: null,
      category: null,
      minScore: null,
      page: 1,
      pageSize: 20,
    })
  })
})

describe('minScore 合法区间(契约 minimum 0 / maximum 100)', () => {
  it('区间内(含 0 与 100)原样下发', () => {
    for (const [raw, expected] of [
      ['0', 0],
      [0, 0],
      ['55.5', 55.5],
      ['100', 100],
      [100, 100],
    ] as const) {
      const params = normalizeShopsParams({ minScore: raw })
      expect(params.minScore).toBe(expected)
      expect(buildMerchantsQuery(params).minScore).toBe(expected)
    }
  })

  it('越界 / 非数字回退「不筛选」,query 里不出现 minScore', () => {
    for (const raw of ['-1', '-5', '101', 150, 'abc', '', '   ', null, undefined]) {
      expect(normalizeShopsParams({ minScore: raw }).minScore).toBeNull()
      expect(buildMerchantsQuery(normalizeShopsParams({ minScore: raw }))).not.toHaveProperty(
        'minScore',
      )
    }
  })
})

describe('minScore 输入校验(spec「非法信用分就地提示」/ BUG-005)', () => {
  it('合法值(含 0 / 100 / 小数)返回 ok 与原值', () => {
    for (const [raw, expected] of [
      ['0', 0],
      [0, 0],
      ['55.5', 55.5],
      ['100', 100],
      [100, 100],
    ] as const) {
      expect(checkShopsMinScore(raw)).toEqual({ ok: true, value: expected })
    }
  })

  it('空白 / 未填视为不筛选,而不是非法', () => {
    for (const raw of ['', '   ', null, undefined]) {
      expect(checkShopsMinScore(raw)).toEqual({ ok: true, value: null })
    }
  })

  it('非数字与越界都判非法,并给出统一的就地提示文案', () => {
    for (const raw of ['abc', '1e', '101', '-1', 150, -5, Number.POSITIVE_INFINITY]) {
      expect(checkShopsMinScore(raw)).toEqual({
        ok: false,
        message: SHOPS_MIN_SCORE_ERROR,
      })
    }
    expect(SHOPS_MIN_SCORE_ERROR).toBe('请输入 0-100 的数字')
  })
})

describe('只产出契约参数(口径 P-18)', () => {
  it('query 键只有 page / pageSize / category / keyword / minScore,没有排序与位置参数', () => {
    const query = buildMerchantsQuery(
      normalizeShopsParams({ keyword: '面', category: '餐饮', minScore: '80', page: 2, pageSize: 50 }),
    )

    expect(query).toEqual({
      page: 2,
      pageSize: 50,
      keyword: '面',
      category: '餐饮',
      minScore: 80,
    })
    expect(Object.keys(query).sort()).toEqual([
      'category',
      'keyword',
      'minScore',
      'page',
      'pageSize',
    ])
    for (const forbidden of ['sort', 'sortBy', 'order', 'lat', 'lng', 'distance', 'radius']) {
      expect(query).not.toHaveProperty(forbidden)
    }
  })
})
