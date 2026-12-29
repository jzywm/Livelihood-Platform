/**
 * 档案与价目表纯函数模型用例(openspec 变更 add-manage-backoffice-pages · 任务 2.1 / 2.2)。
 *
 * 重点锁定两条验收口径:
 * - 「未改动不提交」:无差异时 `buildMerchantProfileUpdate` 返回 `null`、
 *   `isPriceListDirty` 返回 `false`,页面据此不得调用写函数;
 * - 「价目表改动的生效范围」属页面文案,模型只保证提交体是「完整 items + 契约版本号」。
 */
import { describe, expect, it } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import type { PriceListDetail } from './data'
import {
  EMPTY_ARCHIVE_DRAFT,
  NO_CHANGE_MESSAGE,
  SAVE_FAILED_FALLBACK,
  SAVE_UNKNOWN_FALLBACK,
  buildArchiveIntentPayload,
  buildMerchantProfileUpdate,
  buildPriceIntentPayload,
  buildPriceListUpdate,
  describeSaveFailure,
  isPriceListDirty,
  normalizeArchiveDraft,
  normalizePriceRow,
  toPriceRows,
  validatePriceRows,
} from './model'
import type { PriceRow } from './model'

const PRICE_LIST: PriceListDetail = {
  items: [
    { name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' },
    { name: '复合肥', price: '120' },
  ],
  version: 4,
  updatedAt: '2026-01-15T10:30:00Z',
  history: [{ version: 3, updatedAt: '2026-01-08T09:00:00Z' }],
}

describe('档案字段的判脏与提交体(任务 2.1)', () => {
  it('未改动(含只改空白)时返回 null——页面据此不调写函数', () => {
    expect(buildMerchantProfileUpdate(EMPTY_ARCHIVE_DRAFT, EMPTY_ARCHIVE_DRAFT)).toBeNull()
    expect(
      buildMerchantProfileUpdate({ scope: '  ', contact: ' ' }, EMPTY_ARCHIVE_DRAFT),
    ).toBeNull()
  })

  it('只提交发生变化的字段,并去掉首尾空白', () => {
    expect(
      buildMerchantProfileUpdate(
        { scope: '  餐饮服务；食品销售  ', contact: '' },
        EMPTY_ARCHIVE_DRAFT,
      ),
    ).toEqual({ scope: '餐饮服务；食品销售' })

    expect(
      buildMerchantProfileUpdate(
        { scope: '', contact: ' 13800138000 ' },
        EMPTY_ARCHIVE_DRAFT,
      ),
    ).toEqual({ contact: '13800138000' })
  })

  it('两个字段都变时一起提交;已有基线被清空时提交空串(清空本身是改动)', () => {
    expect(
      buildMerchantProfileUpdate(
        { scope: '零售', contact: '010-1234' },
        { scope: '餐饮', contact: '010-0000' },
      ),
    ).toEqual({ scope: '零售', contact: '010-1234' })

    expect(
      buildMerchantProfileUpdate({ scope: '', contact: '' }, { scope: '餐饮', contact: '010-0000' }),
    ).toEqual({ scope: '', contact: '' })
  })

  it('意图载荷在未改动时是稳定空对象,有改动时就是差异字段', () => {
    const first = buildArchiveIntentPayload(EMPTY_ARCHIVE_DRAFT, EMPTY_ARCHIVE_DRAFT)
    const second = buildArchiveIntentPayload(EMPTY_ARCHIVE_DRAFT, EMPTY_ARCHIVE_DRAFT)
    expect(first).toBe(second)
    expect(first).toEqual({})
    expect(
      buildArchiveIntentPayload({ scope: '零售', contact: '' }, EMPTY_ARCHIVE_DRAFT),
    ).toEqual({ scope: '零售' })
  })

  it('归一化保持字段集合固定,不丢键', () => {
    expect(normalizeArchiveDraft({ scope: ' a ', contact: ' b ' })).toEqual({
      scope: 'a',
      contact: 'b',
    })
  })
})

describe('价目表行与判脏(任务 2.1)', () => {
  it('查询结果映射为编辑行:可选字段缺省为空串,金额保留契约字符串小数', () => {
    const rows = toPriceRows(PRICE_LIST)
    expect(rows.map((row) => [row.name, row.spec, row.unit, row.price])).toEqual([
      ['农药(除草剂)', '500ml/瓶', '瓶', '15.5'],
      ['复合肥', '', '', '120'],
    ])
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length)
  })

  it('未改动返回 false;15.50 与 15.5 视为同一个价格,不算改动', () => {
    const rows = toPriceRows(PRICE_LIST)
    expect(isPriceListDirty(rows, toPriceRows(PRICE_LIST))).toBe(false)

    const reformatted = rows.map((row, index) =>
      index === 0 ? { ...row, price: '15.50' } : row,
    )
    expect(isPriceListDirty(reformatted, rows)).toBe(false)
  })

  it('名称 / 价格实质变化、增删行都算改动', () => {
    const rows = toPriceRows(PRICE_LIST)
    expect(isPriceListDirty([{ ...rows[0]!, name: '新名称' }, rows[1]!], rows)).toBe(true)
    expect(isPriceListDirty([{ ...rows[0]!, price: '16' }, rows[1]!], rows)).toBe(true)
    expect(isPriceListDirty([rows[0]!], rows)).toBe(true)
    expect(isPriceListDirty([...rows, { ...rows[0]!, id: 'new' }], rows)).toBe(true)
  })

  it('空 spec / unit 与缺省等价:不因占位空串产生假改动', () => {
    const rows = toPriceRows(PRICE_LIST)
    const second = rows[1] as PriceRow
    expect(isPriceListDirty([rows[0]!, { ...second, spec: ' ', unit: ' ' }], rows)).toBe(false)
  })

  it('归一化行只去空白,不改行键', () => {
    expect(normalizePriceRow({ id: 'r', name: ' a ', spec: ' b ', unit: ' c ', price: ' 9 ' })).toEqual(
      { id: 'r', name: 'a', spec: 'b', unit: 'c', price: '9' },
    )
  })
})

describe('价目表校验与提交体(任务 2.1)', () => {
  it('合法行(含空表)返回 null', () => {
    expect(validatePriceRows(toPriceRows(PRICE_LIST))).toBeNull()
    expect(validatePriceRows([])).toBeNull()
  })

  it('名称必填、价格必须是有效数字,错误带行号', () => {
    const rows = toPriceRows(PRICE_LIST)
    expect(validatePriceRows([{ ...rows[0]!, name: '  ' }, rows[1]!])).toBe(
      '第 1 行：名称不能为空。',
    )
    expect(validatePriceRows([rows[0]!, { ...rows[1]!, price: '免费' }])).toBe(
      '第 2 行：价格必须是有效数字。',
    )
    expect(validatePriceRows([{ ...rows[0]!, price: '' }])).toBe('第 1 行：价格必须是有效数字。')
  })

  it('提交体是完整 items + 契约版本号;可选字段空时整项省略,金额保留字符串小数', () => {
    const rows = toPriceRows(PRICE_LIST)
    expect(buildPriceListUpdate(rows, 4)).toEqual({
      version: 4,
      items: [
        { name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' },
        { name: '复合肥', price: '120' },
      ],
    })
  })

  it('意图载荷包含版本与编辑态文本(格式变化也会换指纹)', () => {
    const rows = toPriceRows(PRICE_LIST)
    expect(buildPriceIntentPayload(rows, 4)).toEqual({
      version: 4,
      items: [
        { name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' },
        { name: '复合肥', spec: '', unit: '', price: '120' },
      ],
    })
  })
})

describe('保存失败提示', () => {
  it('按 ApiError.kind 给可行动文案,网络 / 超时明确为「结果尚未确定」', () => {
    expect(
      describeSaveFailure(
        new ApiError('无权操作', { kind: 'forbidden', status: 403 }),
      ),
    ).toContain('无权修改')
    expect(
      describeSaveFailure(new ApiError('请求超时', { kind: 'timeout' })),
    ).toContain('结果尚未确定')
    expect(
      describeSaveFailure(new ApiError('网络中断', { kind: 'network' })),
    ).toContain('结果尚未确定')
  })

  it('业务错误保留服务端 message;无法识别时给通用兜底', () => {
    expect(
      describeSaveFailure(new ApiError('版本冲突：价目表已被其他终端更新', { kind: 'business', code: 3007 })),
    ).toBe('版本冲突：价目表已被其他终端更新')
    expect(describeSaveFailure(new Error('boom'))).toBe(SAVE_FAILED_FALLBACK)
  })

  it('页面级固定文案保持稳定(未改动 / 未知结果)', () => {
    expect(NO_CHANGE_MESSAGE).toBe('未做任何修改，无需保存。')
    expect(SAVE_UNKNOWN_FALLBACK).toContain('结果尚未确定')
  })
})
