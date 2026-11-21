import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { QuickEntries } from './QuickEntries'
import type { QuickEntriesProps } from './QuickEntries'

afterEach(() => {
  cleanup()
})

/** 落点探针:渲染当前 pathname + search,供跳转断言 */
function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>
}

// 组件与探针并排常驻(门禁终验修正):探针不得挂在 Routes 的 * 分支——
// 「不跳转」类用例停留在 / 时它也必须存在,跳转后持续显示当前地址
const renderQuickEntries = (props: QuickEntriesProps = {}) =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <QuickEntries {...props} />
      <LocationProbe />
    </MemoryRouter>,
  )

const entry = (name: string): HTMLElement => screen.getByRole('button', { name })

const location = (): string | null => screen.getByTestId('location-probe').textContent

describe('快捷入口 · 四入口首屏直达(R-11 / tasks 4.1)', () => {
  it('四枚入口渲染齐全,可访问名称与线框 G-03 一一对应', () => {
    renderQuickEntries()

    expect(entry('快捷入口·找好店')).toBeTruthy()
    expect(entry('快捷入口·查真伪')).toBeTruthy()
    expect(entry('快捷入口·我要投诉')).toBeTruthy()
    expect(entry('快捷入口·热线')).toBeTruthy()
    // 外层导航地标也命名,便于读屏用户定位该区块
    expect(screen.getByRole('navigation', { name: '快捷入口' })).toBeTruthy()
  })

  it('找好店 → 商户搜索页 /shops(S-01)', () => {
    renderQuickEntries()

    fireEvent.click(entry('快捷入口·找好店'))

    expect(location()).toBe('/shops')
  })

  it('我要投诉 → 发起投诉页 /complaints/new(S-09,投诉 ≤3 步)', () => {
    renderQuickEntries()

    fireEvent.click(entry('快捷入口·我要投诉'))

    expect(location()).toBe('/complaints/new')
  })

  it('热线 → 群众诉求提交页 /appeals/new(S-12)', () => {
    renderQuickEntries()

    fireEvent.click(entry('快捷入口·热线'))

    expect(location()).toBe('/appeals/new')
  })

  it('查真伪 → 只触发 onScanVerify 回调,页内不做路由跳转', () => {
    const onScanVerify = vi.fn()
    renderQuickEntries({ onScanVerify })

    fireEvent.click(entry('快捷入口·查真伪'))

    expect(onScanVerify).toHaveBeenCalledTimes(1)
    // 落点(/trace/:code)由全局扫码处理器决定,页内不猜目标
    expect(location()).toBe('/')
  })

  it('onScanVerify 缺省时查真伪入口仍渲染、仍可聚焦,点击不抛错也不导航', () => {
    renderQuickEntries()

    const scan = entry('快捷入口·查真伪') as HTMLButtonElement
    expect(scan.disabled).toBe(false)

    scan.focus()
    expect(document.activeElement).toBe(scan)

    fireEvent.click(scan)
    expect(location()).toBe('/')
  })
})
