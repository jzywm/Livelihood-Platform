import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { HomeSearchBar } from './HomeSearchBar'

afterEach(() => {
  cleanup()
})

/** 落点探针:渲染当前 pathname + search,供跳转断言(含查询串编码核验) */
function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>
}

// 组件与探针并排常驻(门禁终验修正):探针不得挂在 Routes 的 * 分支——
// 「不跳转」类用例停留在 / 时它也必须存在,跳转后持续显示当前地址
const renderSearchBar = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <HomeSearchBar />
      <LocationProbe />
    </MemoryRouter>,
  )

const input = (): HTMLInputElement =>
  screen.getByLabelText('页内搜索框') as HTMLInputElement

const location = (): string | null => screen.getByTestId('location-probe').textContent

describe('页内搜索 · 携带关键词跳转(spec「页内搜索携带关键词跳转」)', () => {
  it('输入关键词点「搜索」按钮 → /shops 且关键词经 encodeURIComponent 编码', () => {
    renderSearchBar()

    fireEvent.change(input(), { target: { value: '蔬菜' } })
    fireEvent.click(screen.getByRole('button', { name: '搜索' }))

    expect(location()).toBe('/shops?keyword=%E8%94%AC%E8%8F%9C')
  })

  it('关键词含空格时按 encodeURIComponent 口径编码(空格 → %20)', () => {
    renderSearchBar()

    fireEvent.change(input(), { target: { value: '张家口 蔬菜' } })
    fireEvent.click(screen.getByRole('button', { name: '搜索' }))

    expect(location()).toBe('/shops?keyword=%E5%BC%A0%E5%AE%B6%E5%8F%A3%20%E8%94%AC%E8%8F%9C')
  })

  it('回车提交与点按钮等价,同样携带编码后的关键词', () => {
    renderSearchBar()

    fireEvent.change(input(), { target: { value: '面粉' } })
    fireEvent.keyDown(input(), { key: 'Enter' })

    expect(location()).toBe('/shops?keyword=%E9%9D%A2%E7%B2%89')
  })

  it('普通按键(非回车)不触发提交', () => {
    renderSearchBar()

    fireEvent.change(input(), { target: { value: '面粉' } })
    fireEvent.keyDown(input(), { key: 'a' })

    expect(location()).toBe('/')
  })

  it('输入法组词中的回车是选词确认,不提交;组词结束后的回车才提交', () => {
    renderSearchBar()

    fireEvent.change(input(), { target: { value: '面' } })
    // 原生构造带 isComposing 的 keydown:fireEvent 无法注入只读属性,直接 dispatch
    input().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }),
    )
    expect(location()).toBe('/')

    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(location()).toBe('/shops?keyword=%E9%9D%A2')
  })

  it('空关键词不跳转', () => {
    renderSearchBar()

    fireEvent.click(screen.getByRole('button', { name: '搜索' }))

    expect(location()).toBe('/')
  })

  it('仅空白字符的关键词(trim 后为空)同样不跳转', () => {
    renderSearchBar()

    fireEvent.change(input(), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: '搜索' }))

    expect(location()).toBe('/')
  })
})
