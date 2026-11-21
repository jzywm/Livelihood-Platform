import { describe, expect, it } from 'vitest'
import {
  AMOUNT_PLACEHOLDER,
  formatMoney,
  isValidAmount,
  type FormatMoneyOptions,
} from './money'

describe('formatMoney · 只格式化不运算', () => {
  it('契约两位小数字符串按千分位展示', () => {
    expect(formatMoney('3200.00')).toBe('3,200.00')
    expect(formatMoney('1234567.8')).toBe('1,234,567.80')
  })

  it('0 是真实金额,不按空值处理', () => {
    expect(formatMoney('0')).toBe('0.00')
    expect(formatMoney(0)).toBe('0.00')
  })

  it('负数保留负号(缺省允许)', () => {
    expect(formatMoney('-1234.50')).toBe('-1,234.50')
    expect(formatMoney(-0.5)).toBe('-0.50')
  })

  it('number 入参与字符串走同一条字符串路径', () => {
    expect(formatMoney(3200)).toBe('3,200.00')
    expect(formatMoney(1234567.8)).toBe('1,234,567.80')
    expect(formatMoney(0.1)).toBe('0.10')
  })

  it('币种符号可选,负号仍在最前', () => {
    const withSymbol: FormatMoneyOptions = { symbol: '¥' }
    expect(formatMoney('3200.00', withSymbol)).toBe('¥3,200.00')
    expect(formatMoney('-1234.5', withSymbol)).toBe('-¥1,234.50')
    expect(formatMoney('3200.00', { symbol: '' })).toBe('3,200.00')
  })

  it('空值与非法值统一返回占位符,不抛错', () => {
    for (const value of [null, undefined, '', '   ', 'abc', '1,000.00', '1e3', '1.234', '12.']) {
      expect(formatMoney(value)).toBe(AMOUNT_PLACEHOLDER)
    }
    expect(formatMoney(Number.NaN)).toBe(AMOUNT_PLACEHOLDER)
    expect(formatMoney(Number.POSITIVE_INFINITY)).toBe(AMOUNT_PLACEHOLDER)
  })

  it('可关闭负数展示', () => {
    expect(formatMoney('-1.00', { allowNegative: false })).toBe(AMOUNT_PLACEHOLDER)
  })

  it('不做算术:0.1 不会出现浮点尾数,浮点噪声不会被打扮成金额', () => {
    // 补零是字符串操作,不产生 0.30000000000000004 之类的痕迹
    expect(formatMoney('0.1')).toBe('0.10')
    expect(formatMoney('0.1')).not.toContain('30000000000000004')
    // 0.1 + 0.2 已经是浮点噪声(17 位小数),按「超过两位小数即非法」降级,而不是四舍五入回填
    expect(formatMoney(0.1 + 0.2)).toBe(AMOUNT_PLACEHOLDER)
    // 返回值是字符串,调用方无法在展示层继续做数值运算
    expect(typeof formatMoney('3200.00')).toBe('string')
    // 千分位只插分隔符,数字部分逐字符保留
    expect(formatMoney('1234567.89').replace(/,/g, '')).toBe('1234567.89')
  })

  it('不把两个金额相加:格式化结果不含求和值', () => {
    const first = formatMoney('1600.00')
    const second = formatMoney('1600.00')
    expect(first).toBe('1,600.00')
    expect(second).toBe('1,600.00')
    expect(first).not.toBe('3,200.00')
  })
})

describe('isValidAmount · 格式校验', () => {
  it('最多两位小数、非负(缺省)', () => {
    expect(isValidAmount('3200.00')).toBe(true)
    expect(isValidAmount('0')).toBe(true)
    expect(isValidAmount('1.2')).toBe(true)
    expect(isValidAmount('0.01')).toBe(true)
    expect(isValidAmount(3200)).toBe(true)
    expect(isValidAmount('1.234')).toBe(false)
  })

  it('负号由参数决定', () => {
    expect(isValidAmount('-1.00')).toBe(false)
    expect(isValidAmount('-1.00', { allowNegative: true })).toBe(true)
    expect(isValidAmount('-0.01', { allowNegative: true })).toBe(true)
  })

  it('空值与非法字面量不通过', () => {
    for (const value of [null, undefined, '', '  ', 'abc', '1,000', '1e3', '12.', '+1', '$1']) {
      expect(isValidAmount(value)).toBe(false)
    }
    expect(isValidAmount(Number.NaN)).toBe(false)
    expect(isValidAmount(Number.POSITIVE_INFINITY)).toBe(false)
  })

  it('校验只判断形态,不做范围判断', () => {
    expect(isValidAmount('99999999999.99')).toBe(true)
    expect(isValidAmount('0.00')).toBe(true)
  })
})
