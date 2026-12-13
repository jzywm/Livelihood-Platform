import { describe, expect, it } from 'vitest'
import {
  CATEGORY_MAX_LENGTH,
  LIST_TYPE_LABELS,
  LIST_TYPE_OPTIONS,
  RANKINGS_CONTRACT_QUERY_KEYS,
  RANKINGS_FILTER_PARAMS,
  SUBJECT_TYPE_LABELS,
  SUBJECT_TYPE_OPTIONS,
  isCategoryOverlong,
  normalizeCategory,
  normalizeRankingsQuery,
  otherListType,
  toRequestQuery,
} from './params'

/**
 * P-05 参数归一的纯函数用例。
 *
 * 契约出处:`services/cred/docs/openapi.yaml:550-594`(GET /cred/redblack)、
 * `:1047-1051`(ScoreSubjectType)、`:567-573`(listType 枚举)、`:574-580`(category)。
 * 请求级行为(非法参数回退后照常发请求、不告警)在 `page-state.spec.ts` 覆盖。
 */

describe('P-05 契约参数 allowlist', () => {
  it('契约参数全集就是 page / pageSize / type / listType / category', () => {
    expect([...RANKINGS_CONTRACT_QUERY_KEYS]).toEqual([
      'page',
      'pageSize',
      'type',
      'listType',
      'category',
    ])
  })

  it('筛选参数是契约参数的子集:只有 listType / type / category,没有时间窗或位置入口', () => {
    expect([...RANKINGS_FILTER_PARAMS]).toEqual(['listType', 'type', 'category'])
    for (const param of RANKINGS_FILTER_PARAMS) {
      expect(RANKINGS_CONTRACT_QUERY_KEYS).toContain(param)
    }
    expect(RANKINGS_FILTER_PARAMS as readonly string[]).not.toContain('week')
    expect(RANKINGS_FILTER_PARAMS as readonly string[]).not.toContain('nearby')
  })
})

describe('P-05 筛选选项取值域来自契约枚举', () => {
  it('主体类型只映射到 ScoreSubjectType 的三个合法值', () => {
    expect(SUBJECT_TYPE_OPTIONS.map((option) => option.value)).toEqual([
      'MERCHANT',
      'PERSON',
      'SUPPLIER',
    ])
    expect(SUBJECT_TYPE_LABELS).toEqual({
      MERCHANT: '商户',
      PERSON: '人员',
      SUPPLIER: '供应商',
    })
  })

  it('红黑榜只映射到 listType 的两个合法值', () => {
    expect(LIST_TYPE_OPTIONS.map((option) => option.value)).toEqual(['RED', 'BLACK'])
    expect(LIST_TYPE_LABELS).toEqual({ RED: '红榜', BLACK: '黑榜' })
  })

  it('红黑互换只在两个契约值之间切换', () => {
    expect(otherListType('RED')).toBe('BLACK')
    expect(otherListType('BLACK')).toBe('RED')
  })
})

describe('P-05 缺省值与非法值回退', () => {
  it('未传任何参数:红榜 / 商户 / 第 1 页 / 每页 20 条', () => {
    expect(normalizeRankingsQuery()).toEqual({
      page: 1,
      pageSize: 20,
      type: 'MERCHANT',
      listType: 'RED',
    })
  })

  it.each(['abc', 'merchant', ''])('非法 type=%j 回退默认 MERCHANT', (value) => {
    const query = normalizeRankingsQuery({ type: value })
    expect(query.type).toBe('MERCHANT')
    expect(query.listType).toBe('RED')
  })

  it.each(['xyz', 'black', ''])('非法 listType=%j 回退默认 RED', (value) => {
    const query = normalizeRankingsQuery({ listType: value })
    expect(query.listType).toBe('RED')
    expect(query.type).toBe('MERCHANT')
  })

  it('非法 type / listType 混写时两者都回退,合法分页参数保留', () => {
    const query = normalizeRankingsQuery({ type: 'ADMIN', listType: 'BLUE', page: '3', pageSize: '50' })
    expect(query).toEqual({ page: 3, pageSize: 50, type: 'MERCHANT', listType: 'RED' })
  })

  it.each(['1000', '101'])('页大小超过上限 100 时夹到 100(入参 %j)', (value) => {
    expect(normalizeRankingsQuery({ pageSize: value }).pageSize).toBe(100)
  })

  it('页大小正好 100 时保留 100', () => {
    expect(normalizeRankingsQuery({ pageSize: '100' }).pageSize).toBe(100)
  })

  it.each(['abc', '0', '-5', '20.5'])('页大小非法值 %j 回退 20', (value) => {
    expect(normalizeRankingsQuery({ pageSize: value }).pageSize).toBe(20)
  })

  it.each(['abc', '0', '-5'])('页码非法值 %j 回退第 1 页', (value) => {
    expect(normalizeRankingsQuery({ page: value }).page).toBe(1)
  })
})

describe('P-05 品类归一(口径 P-21:自由文本,不做码表校验)', () => {
  it('去首尾空白后原样保留', () => {
    expect(normalizeCategory('  生鲜  ')).toBe('生鲜')
    expect(normalizeRankingsQuery({ category: ' 餐饮 ' }).category).toBe('餐饮')
  })

  it.each(['', '   ', undefined, null, 123])('空值 / 非字符串 %j 视为不筛', (value) => {
    expect(normalizeCategory(value)).toBeUndefined()
    expect(normalizeRankingsQuery({ category: value }).category).toBeUndefined()
  })
})

describe('P-05 品类契约长度(maxLength 50;BUG-004)', () => {
  it('契约上限常量等于 openapi 的 maxLength: 50', () => {
    expect(CATEGORY_MAX_LENGTH).toBe(50)
    expect(isCategoryOverlong('餐'.repeat(50))).toBe(false)
    expect(isCategoryOverlong('餐'.repeat(51))).toBe(true)
  })

  it('60 字品类归一后截到 50,不会原样进 query', () => {
    expect(normalizeCategory('餐'.repeat(60))).toHaveLength(50)

    const requestQuery = toRequestQuery(normalizeRankingsQuery({ category: '餐'.repeat(60) }))
    expect(String(requestQuery.category)).toHaveLength(50)
  })

  it('截断前先去掉首尾空白', () => {
    expect(normalizeCategory(`  ${'餐'.repeat(60)}  `)).toHaveLength(50)
  })
})

describe('P-05 请求参数只含契约键(口径 P-14)', () => {
  it('无品类时请求键为 page / pageSize / type / listType', () => {
    const requestQuery = toRequestQuery(normalizeRankingsQuery({ type: 'PERSON' }))
    expect(Object.keys(requestQuery)).toEqual(['page', 'pageSize', 'type', 'listType'])
    expect(requestQuery).toEqual({ page: 1, pageSize: 20, type: 'PERSON', listType: 'RED' })
  })

  it('有品类时补上 category,键集合仍 ⊆ 契约五参数', () => {
    const requestQuery = toRequestQuery(normalizeRankingsQuery({ category: ' 生鲜 ' }))
    expect(requestQuery.category).toBe('生鲜')
    for (const key of Object.keys(requestQuery)) {
      expect(RANKINGS_CONTRACT_QUERY_KEYS).toContain(key)
    }
  })

  it('门面:任何入参下请求键都不会越出契约 allowlist', () => {
    const requestQuery = toRequestQuery(
      normalizeRankingsQuery({ type: 'abc', listType: 'xyz', page: '2', pageSize: '1000' }),
    )
    for (const key of Object.keys(requestQuery)) {
      expect(RANKINGS_CONTRACT_QUERY_KEYS).toContain(key)
    }
    expect(Object.keys(requestQuery)).not.toContain('week')
    expect(Object.keys(requestQuery)).not.toContain('nearby')
  })
})
