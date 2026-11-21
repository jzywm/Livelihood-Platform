import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REDIRECT,
  UNREGISTERED_ROUTE_HINT,
  buildPath,
  buildQuery,
  isSameOriginPath,
  safeRedirect,
} from './routing'

describe('buildPath · 模板替换与编码', () => {
  it('替换 {name} 并对参数值编码', () => {
    expect(buildPath('/manage/orders/{orderId}', { orderId: 'a b' })).toBe('/manage/orders/a%20b')
    expect(buildPath('/manage/orders/{orderId}', { orderId: 'a/b' })).toBe('/manage/orders/a%2Fb')
  })

  it('number 参数与多段模板', () => {
    expect(buildPath('/rider/tasks/{taskId}/detail/{tab}', { taskId: 12, tab: 'info' })).toBe(
      '/rider/tasks/12/detail/info',
    )
  })

  it('无占位符时原样返回', () => {
    expect(buildPath('/ops/gateway')).toBe('/ops/gateway')
  })

  it('缺模板参数直接抛错,不产出坏 URL', () => {
    expect(() => buildPath('/manage/orders/{orderId}')).toThrow(/orderId/)
    expect(() => buildPath('/manage/orders/{orderId}', { other: 1 })).toThrow(/orderId/)
  })
})

describe('buildQuery · 查询串序列化', () => {
  it('跳过 null/undefined,保留 0 与 false', () => {
    expect(buildQuery({ page: 1, q: 'a b', empty: null, skip: undefined, zero: 0, flag: false })).toBe(
      '?page=1&q=a+b&zero=0&flag=false',
    )
  })

  it('数组重复追加同名参数', () => {
    expect(buildQuery({ tag: ['a', 'b'], page: 2 })).toBe('?tag=a&tag=b&page=2')
  })

  it('空对象/全被跳过时返回空串(不是裸 ?)', () => {
    expect(buildQuery({})).toBe('')
    expect(buildQuery(undefined)).toBe('')
    expect(buildQuery({ a: null, b: undefined })).toBe('')
  })
})

describe('safeRedirect · 只接受同源相对路径', () => {
  it('脚本协议被拒绝', () => {
    expect(safeRedirect('javascript:alert(1)')).toBe(DEFAULT_REDIRECT)
  })

  it('协议相对地址被拒绝', () => {
    expect(safeRedirect('//evil.com')).toBe(DEFAULT_REDIRECT)
  })

  it('外域地址被拒绝', () => {
    expect(safeRedirect('https://evil.com')).toBe(DEFAULT_REDIRECT)
  })

  it('同源相对路径被接受(含查询串)', () => {
    expect(safeRedirect('/manage/x')).toBe('/manage/x')
    expect(safeRedirect('/manage/x?tab=1')).toBe('/manage/x?tab=1')
    expect(safeRedirect('  /supervise  ')).toBe('/supervise')
  })

  it('反斜杠变体与空值被拒绝', () => {
    expect(safeRedirect('\\\\evil.com')).toBe(DEFAULT_REDIRECT)
    expect(safeRedirect('/\\evil.com')).toBe(DEFAULT_REDIRECT)
    expect(safeRedirect('/ev\til')).toBe(DEFAULT_REDIRECT)
    expect(safeRedirect(' /evil')).toBe('/evil')
    expect(safeRedirect(null)).toBe(DEFAULT_REDIRECT)
    expect(safeRedirect(undefined)).toBe(DEFAULT_REDIRECT)
    expect(safeRedirect('')).toBe(DEFAULT_REDIRECT)
  })

  it('自定义 fallback 生效;fallback 自身非法时回到根路径', () => {
    expect(safeRedirect('javascript:alert(1)', '/manage')).toBe('/manage')
    expect(safeRedirect(null, '/manage')).toBe('/manage')
    expect(safeRedirect(null, 'https://evil.com')).toBe(DEFAULT_REDIRECT)
    expect(safeRedirect(null, 'javascript:alert(1)')).toBe(DEFAULT_REDIRECT)
  })

  it('isSameOriginPath 与 safeRedirect 同口径', () => {
    expect(isSameOriginPath('/manage')).toBe(true)
    expect(isSameOriginPath('manage')).toBe(false)
    expect(isSameOriginPath('https://evil.com')).toBe(false)
  })
})

// 路由白名单判定已迁至应用层注册表(apps/pc/src/routes);本模块只保留未登记提示文案
describe('UNREGISTERED_ROUTE_HINT · 未登记路由提示', () => {
  it('文案点明目标未登记且已取消跳转', () => {
    expect(UNREGISTERED_ROUTE_HINT).toContain('未登记')
  })
})