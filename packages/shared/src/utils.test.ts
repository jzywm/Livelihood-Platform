import { beforeEach, describe, expect, it } from 'vitest'
import { maskIdCard, maskPhone, setTrackSink, trackEvent, type TrackProps } from './utils'

describe('maskPhone', () => {
  it('保留前 3 位与后 4 位', () => {
    expect(maskPhone('13800000000')).toBe('138****0000')
    expect(maskPhone('13800138000')).toBe('138****8000')
  })

  it('先去除首尾空格', () => {
    expect(maskPhone(' 13800138000 ')).toBe('138****8000')
  })

  it('空值返回空串', () => {
    expect(maskPhone('')).toBe('')
    expect(maskPhone(null)).toBe('')
    expect(maskPhone(undefined)).toBe('')
  })

  it('不足 7 位无法保留前后段', () => {
    expect(maskPhone('123456')).toBe('****')
  })

  it('星号数量随长度变化', () => {
    expect(maskPhone('1234567')).toBe('123**4567')
  })
})

describe('maskIdCard', () => {
  it('18 位证件号输出等长脱敏串', () => {
    expect(maskIdCard('110101199001011234')).toBe('110101********1234')
  })

  it('空值返回空串', () => {
    expect(maskIdCard('')).toBe('')
    expect(maskIdCard(null)).toBe('')
    expect(maskIdCard(undefined)).toBe('')
  })

  it('极短值整体打码', () => {
    expect(maskIdCard('1234')).toBe('****')
  })

  it('5-10 位保留前 2 位与后 2 位', () => {
    expect(maskIdCard('12345')).toBe('12*45')
    expect(maskIdCard('1101011')).toBe('11***11')
  })
})

describe('trackEvent', () => {
  beforeEach(() => {
    setTrackSink(null)
  })

  it('未注册出口时为空实现且不抛错', () => {
    expect(() => trackEvent('page_view', { page: 'home' })).not.toThrow()
  })

  it('注册出口后按事件名与属性上报', () => {
    const reported: Array<{ event: string; props?: TrackProps }> = []
    setTrackSink((event, props) => {
      reported.push({ event, props })
    })
    trackEvent('order_submit', { ok: true, code: 0 })
    trackEvent('page_view')
    expect(reported).toEqual([
      { event: 'order_submit', props: { ok: true, code: 0 } },
      { event: 'page_view', props: undefined },
    ])
  })

  it('撤销出口后不再上报', () => {
    let count = 0
    setTrackSink(() => {
      count += 1
    })
    trackEvent('a')
    setTrackSink(null)
    trackEvent('b')
    expect(count).toBe(1)
  })
})
