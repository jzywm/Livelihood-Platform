import { describe, expect, it } from 'vitest'
import {
  hasMaskChar,
  maskAccountNo,
  maskBankCard,
  maskEmail,
  maskName,
  maskVehicleNo,
} from './mask'
// 既有两个函数仍在 utils.ts:这里一并断言「已脱敏值幂等」在既有口径上同样成立
import { maskIdCard, maskPhone } from './utils'

/** 连续脱敏两次:结果必须与输入一致(design.md D8;spec「已脱敏值再次经过脱敏入口」) */
const maskTwice = (mask: (value: string) => string, value: string): string => mask(mask(value))

describe('脱敏入口 · 对已脱敏值幂等', () => {
  it('契约示例串原样返回,连续两次不变', () => {
    /** 契约/文档中已脱敏的示例串(tasks.md 2.3 指定的四条) */
    const cases: ReadonlyArray<{ mask: (value: string) => string; value: string }> = [
      { mask: maskPhone, value: '138****8000' },
      { mask: maskIdCard, value: '1301**********1234' },
      { mask: maskBankCard, value: '6222********890' },
      { mask: maskVehicleNo, value: '冀A·***88' },
    ]

    for (const { mask, value } of cases) {
      expect(mask(value)).toBe(value)
      expect(maskTwice(mask, value)).toBe(value)
    }
  })

  it('含掩码字符即命中,不再二次处理', () => {
    expect(hasMaskChar('138****8000')).toBe(true)
    expect(hasMaskChar('13800138000')).toBe(false)
    expect(hasMaskChar(null)).toBe(false)

    // 长度与可见位都不被改写
    expect(maskBankCard('6222********890')).toBe('6222********890')
    expect(maskEmail('z***@example.com')).toBe('z***@example.com')
    expect(maskName('张*')).toBe('张*')
    expect(maskAccountNo('622***1234')).toBe('622***1234')
  })
})

describe('maskName', () => {
  it('保留首字,3 字及以上另保留末字', () => {
    expect(maskName('张三')).toBe('张*')
    expect(maskName('张三丰')).toBe('张*丰')
    expect(maskName('欧阳娜娜')).toBe('欧**娜')
  })

  it('单字整体打码', () => {
    expect(maskName('李')).toBe('*')
  })

  it('空值返回空串', () => {
    expect(maskName('')).toBe('')
    expect(maskName(null)).toBe('')
    expect(maskName(undefined)).toBe('')
    expect(maskName('   ')).toBe('')
  })
})

describe('maskBankCard / maskAccountNo', () => {
  it('银行卡保留前 4 后 3,与后端示例口径一致', () => {
    expect(maskBankCard('6222020000001234')).toBe('6222*********234')
    expect(maskBankCard('6222********890')).toBe('6222********890')
  })

  it('短卡号整体打码或保留首末各 1 位', () => {
    expect(maskBankCard('1234')).toBe('****')
    expect(maskBankCard('12345')).toBe('1***5')
  })

  it('收款账号保留前 3 后 4', () => {
    expect(maskAccountNo('6222020000001234')).toBe('622*********1234')
    expect(maskAccountNo('1234')).toBe('****')
    expect(maskAccountNo('12345')).toBe('1***5')
  })

  it('收款账号为邮箱形态时走邮箱口径', () => {
    expect(maskAccountNo('zhangsan@example.com')).toBe('z***@example.com')
  })

  it('空值返回空串', () => {
    expect(maskBankCard('')).toBe('')
    expect(maskBankCard(null)).toBe('')
    expect(maskAccountNo(undefined)).toBe('')
  })
})

describe('maskVehicleNo', () => {
  it('保留省份简称、发牌机关字母与后 2 位', () => {
    expect(maskVehicleNo('冀A·88888')).toBe('冀A·***88')
    expect(maskVehicleNo('冀A12345')).toBe('冀A***45')
    expect(maskVehicleNo('京B·12345')).toBe('京B·***45')
  })

  it('极短车牌整体打码', () => {
    expect(maskVehicleNo('冀A')).toBe('**')
    expect(maskVehicleNo('冀')).toBe('*')
  })

  it('空值返回空串', () => {
    expect(maskVehicleNo('')).toBe('')
    expect(maskVehicleNo(null)).toBe('')
  })
})

describe('maskEmail', () => {
  it('保留本地部分首字符与完整域名', () => {
    expect(maskEmail('zhangsan@example.com')).toBe('z***@example.com')
    expect(maskEmail('a@b.cn')).toBe('a***@b.cn')
  })

  it('非法形态整体打码,不吐出原文', () => {
    expect(maskEmail('not-an-email')).toBe('****')
    expect(maskEmail('@example.com')).toBe('****')
    expect(maskEmail('zhangsan@')).toBe('****')
  })

  it('空值返回空串', () => {
    expect(maskEmail('')).toBe('')
    expect(maskEmail(undefined)).toBe('')
  })
})
