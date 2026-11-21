import { describe, expect, it, vi } from 'vitest'
import { createSanitizingSink, sanitizeTrackProps } from './telemetry'
import type { TrackProps } from './utils'

describe('sanitizeTrackProps · 键名命中敏感词', () => {
  it('令牌/密码/证件号/手机号/银行卡/账号键全部剔除', () => {
    const props: TrackProps = {
      page: 'order_detail',
      token: 'fixture-token',
      accessToken: 'fixture-token',
      password: 'fixture-password',
      secret: 'fixture-secret',
      idNo: '110101199001011234',
      id_no: '110101199001011234',
      mobile: '13800138000',
      phone: '13800138000',
      bank: '工商银行',
      accountNo: '6222020000001234',
      account_no: '6222020000001234',
      cardNo: '6222020000001234',
      card_no: '6222020000001234',
    }

    expect(sanitizeTrackProps(props)).toEqual({ page: 'order_detail' })
  })

  it('普通属性保留,类型不变', () => {
    const props: TrackProps = { page: 'home', amount: 3200, ok: true }
    expect(sanitizeTrackProps(props)).toEqual({ page: 'home', amount: 3200, ok: true })
  })
})

describe('sanitizeTrackProps · 值形如手机号/身份证', () => {
  it('中性键名但值为手机号,同样剔除', () => {
    expect(sanitizeTrackProps({ contact: '13800138000', page: 'home' })).toEqual({ page: 'home' })
  })

  it('中性键名但值为 18 位身份证号(含末位 X),同样剔除', () => {
    expect(sanitizeTrackProps({ remark: '110101199001011234', page: 'home' })).toEqual({
      page: 'home',
    })
    expect(sanitizeTrackProps({ remark: '11010119900101123X' })).toEqual({})
  })

  it('手机号数字直接作为属性值也被剔除', () => {
    expect(sanitizeTrackProps({ contact: 13800138000 })).toEqual({})
  })

  it('普通数字与短字符串不被误伤', () => {
    expect(sanitizeTrackProps({ amount: 1380013800, count: '12345' })).toEqual({
      amount: 1380013800,
      count: '12345',
    })
  })
})

describe('sanitizeTrackProps · 返回新对象', () => {
  it('不修改入参', () => {
    const props: TrackProps = { page: 'home', token: 'jwt-token' }
    const clean = sanitizeTrackProps(props)
    expect(clean).not.toBe(props)
    expect(props.token).toBe('jwt-token')
  })

  it('undefined 视为空属性', () => {
    expect(sanitizeTrackProps(undefined)).toEqual({})
  })
})

describe('createSanitizingSink · 出口前清洗', () => {
  it('转交前剔除敏感属性', () => {
    const sink = vi.fn()
    const safeSink = createSanitizingSink(sink)

    safeSink('order_submit', { orderId: 'ORD-1', phone: '13800138000', amount: 3200 })

    expect(sink).toHaveBeenCalledWith('order_submit', { orderId: 'ORD-1', amount: 3200 })
  })

  it('无属性事件仍以 undefined 透传,保持既有调用语义', () => {
    const sink = vi.fn()
    createSanitizingSink(sink)('page_view')
    expect(sink).toHaveBeenCalledWith('page_view', undefined)
  })
})
