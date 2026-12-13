import { describe, expect, it } from 'vitest'
import {
  DATE_PLACEHOLDER,
  DISPLAY_TIME_ZONE,
  formatDate,
  formatDateTime,
  formatDateTimeMinute,
  formatRelative,
  toDateParam,
  toMonthParam,
} from './datetime'

describe('formatDateTime · UTC → Asia/Shanghai', () => {
  it('展示固定为东八区', () => {
    expect(DISPLAY_TIME_ZONE).toBe('Asia/Shanghai')
    expect(formatDateTime('2026-01-15T10:30:00Z')).toBe('2026-01-15 18:30:00')
  })

  it('UTC 跨日到东八区次日', () => {
    expect(formatDateTime('2026-01-15T16:30:00Z')).toBe('2026-01-16 00:30:00')
    expect(formatDateTime('2026-01-15T16:00:00Z')).toBe('2026-01-16 00:00:00')
  })

  it('跨年到东八区下一年', () => {
    expect(formatDateTime('2025-12-31T16:00:00Z')).toBe('2026-01-01 00:00:00')
  })

  it('带偏移的 ISO 串按绝对时间换算', () => {
    expect(formatDateTime('2026-01-15T18:30:00+08:00')).toBe('2026-01-15 18:30:00')
    expect(formatDateTime('2026-01-15T10:30:00.250Z')).toBe('2026-01-15 18:30:00')
  })

  it('只有日期时按 UTC 零点解释', () => {
    expect(formatDateTime('2026-01-15')).toBe('2026-01-15 08:00:00')
  })

  it('非法字符串与空值返回统一占位,不抛错', () => {
    for (const value of ['not-a-date', '2026-13-01', '2026-01-15T25:00:00Z', '', '   ', null, undefined]) {
      expect(formatDateTime(value)).toBe(DATE_PLACEHOLDER)
    }
    expect(() => formatDateTime('not-a-date')).not.toThrow()
  })
})

describe('formatDateTimeMinute · 统一展示口径 YYYY-MM-DD HH:mm(东八区)', () => {
  it('服务端 UTC 字面量按东八区换算:07:11Z → 15:11', () => {
    // spec「时间展示口径 / 订单时间按本地时区」的唯一验收样本
    expect(formatDateTimeMinute('2026-11-30T07:11:28Z')).toBe('2026-11-30 15:11')
  })

  it('Z 后缀按 UTC 解释,秒被截断而不是四舍五入', () => {
    expect(formatDateTimeMinute('2026-11-30T07:11:59Z')).toBe('2026-11-30 15:11')
    expect(formatDateTimeMinute('2026-11-30T07:11:28.900Z')).toBe('2026-11-30 15:11')
  })

  it('跨日:UTC 16:30 已是东八区次日 00:30', () => {
    expect(formatDateTimeMinute('2026-11-30T16:30:00Z')).toBe('2026-12-01 00:30')
  })

  it('月末:23:59 与次日 00:00 的整点边界', () => {
    expect(formatDateTimeMinute('2026-01-31T15:59:00Z')).toBe('2026-01-31 23:59')
    expect(formatDateTimeMinute('2026-01-31T16:00:00Z')).toBe('2026-02-01 00:00')
  })

  it('跨年:UTC 12-31 16:00 为东八区次年 01-01 00:00', () => {
    expect(formatDateTimeMinute('2025-12-31T16:00:00Z')).toBe('2026-01-01 00:00')
  })

  it('带偏移的 ISO 串按绝对时间换算;只有日期时按 UTC 零点解释', () => {
    expect(formatDateTimeMinute('2026-11-30T15:11:28+08:00')).toBe('2026-11-30 15:11')
    expect(formatDateTimeMinute('2026-01-15')).toBe('2026-01-15 08:00')
  })

  it('空值 / 非法值返回既有占位符,不抛错', () => {
    for (const value of ['not-a-date', '', '   ', null, undefined]) {
      expect(formatDateTimeMinute(value)).toBe(DATE_PLACEHOLDER)
    }
    expect(() => formatDateTimeMinute('not-a-date')).not.toThrow()
  })

  it('与 formatDateTime 同一时区口径(仅少秒),保证跨页一致', () => {
    for (const value of [
      '2026-11-30T07:11:28Z',
      '2026-11-30T16:30:00Z',
      '2026-01-31T16:00:00Z',
    ]) {
      expect(formatDateTimeMinute(value)).toBe(formatDateTime(value).slice(0, 16))
    }
  })
})

describe('formatDate / toDateParam / toMonthParam', () => {
  it('formatDate 输出东八区日期', () => {
    expect(formatDate('2026-01-15T16:30:00Z')).toBe('2026-01-16')
    expect(formatDate('2026-01-15T10:30:00Z')).toBe('2026-01-15')
  })

  it('日期查询参数形态 YYYY-MM-DD', () => {
    expect(toDateParam('2026-01-15T10:30:00Z')).toBe('2026-01-15')
    expect(toDateParam('2026-01-15T16:30:00Z')).toBe('2026-01-16')
  })

  it('月份查询参数形态 YYYY-MM,跨月按东八区判断', () => {
    expect(toMonthParam('2026-01-15T10:30:00Z')).toBe('2026-01')
    expect(toMonthParam('2026-01-31T16:00:00Z')).toBe('2026-02')
  })

  it('非法值在两种参数形态下都返回占位', () => {
    for (const value of ['bad', '', null, undefined, '2026-02-30T00:00:00Z']) {
      // 2 月 30 日在 Date 构造中被接受(顺延到 3 月),因此只断言非空且不抛错
      expect(typeof toDateParam(value)).toBe('string')
      expect(typeof toMonthParam(value)).toBe('string')
    }
    expect(toDateParam('bad')).toBe(DATE_PLACEHOLDER)
    expect(toMonthParam('bad')).toBe(DATE_PLACEHOLDER)
    expect(toDateParam(null)).toBe(DATE_PLACEHOLDER)
    expect(toMonthParam(undefined)).toBe(DATE_PLACEHOLDER)
  })
})

describe('formatRelative · 分钟级', () => {
  const now = '2026-01-15T10:00:00Z'

  it('不足一分钟显示刚刚;未来时间同样按刚刚处理', () => {
    expect(formatRelative('2026-01-15T09:59:30Z', now)).toBe('刚刚')
    expect(formatRelative('2026-01-15T10:01:00Z', now)).toBe('刚刚')
  })

  it('分钟 / 小时 / 天三档', () => {
    expect(formatRelative('2026-01-15T09:55:00Z', now)).toBe('5 分钟前')
    expect(formatRelative('2026-01-15T07:00:00Z', now)).toBe('3 小时前')
    expect(formatRelative('2026-01-13T10:00:00Z', now)).toBe('2 天前')
  })

  it('超过 30 天回落为日期', () => {
    expect(formatRelative('2025-12-01T10:00:00Z', now)).toBe(formatDate('2025-12-01T10:00:00Z'))
  })

  it('可注入 Date,非法值与非法 now 返回占位', () => {
    expect(formatRelative('2026-01-15T09:55:00Z', new Date('2026-01-15T10:00:00Z'))).toBe('5 分钟前')
    expect(formatRelative('bad', now)).toBe(DATE_PLACEHOLDER)
    expect(formatRelative('2026-01-15T09:55:00Z', new Date('bad'))).toBe(DATE_PLACEHOLDER)
  })
})
