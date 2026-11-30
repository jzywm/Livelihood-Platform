import { describe, expect, it } from 'vitest'
import { encodeActId, parseSeckillQuery } from './params'

/**
 * P-11 query 归一单测(任务 3.1):路由 query 名与契约路径参数一致(`actId`),
 * 非法值按「未提供」处理,不抛错、不自造第二个参数名。
 */

describe('P-11 query 归一', () => {
  it('读 actId;空白串 / 其它类型视为未提供', () => {
    expect(parseSeckillQuery({ actId: 'act_1' })).toEqual({ actId: 'act_1' })
    expect(parseSeckillQuery({ actId: '  act_1  ' })).toEqual({ actId: 'act_1' })
    expect(parseSeckillQuery({ actId: '   ' })).toEqual({ actId: null })
    expect(parseSeckillQuery({ actId: 20260901 })).toEqual({ actId: '20260901' })
    expect(parseSeckillQuery({ actId: {} })).toEqual({ actId: null })
    expect(parseSeckillQuery({})).toEqual({ actId: null })
  })

  it('路径参数按契约段编码,不改名、不丢字符', () => {
    expect(encodeActId('act_20261111001')).toBe('act_20261111001')
    expect(encodeActId('act/1')).toBe('act%2F1')
  })
})
