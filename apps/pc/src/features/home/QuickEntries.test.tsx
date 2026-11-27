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
const renderQuickEntries = (props: QuickEntriesProps = {}, Component = QuickEntries) =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <Component {...props} />
      <LocationProbe />
    </MemoryRouter>,
  )

const entry = (name: string): HTMLElement => screen.getByRole('button', { name })

const location = (): string | null => screen.getByTestId('location-probe').textContent

const nav = (): HTMLElement => screen.getByRole('navigation', { name: '快捷入口' })

describe('快捷入口 · 三入口只指向 PC 已交付页面(tasks 1.2 / consumer-home)', () => {
  // Scenario「三入口首屏可见可点」:三个入口一并可见,可访问名称与 spec 的三个名字一一对应
  it('三枚入口渲染齐全,可访问名称对应「找好店 / 红黑榜 / 我的画像」', () => {
    renderQuickEntries()

    expect(entry('快捷入口·找好店')).toBeTruthy()
    expect(entry('快捷入口·红黑榜')).toBeTruthy()
    expect(entry('快捷入口·我的画像')).toBeTruthy()
    // 三张卡并列时副标题不得残缺(裁决 R-9 定稿文案)
    expect(screen.getByText('红黑同榜 · 按信用分层')).toBeTruthy()
    expect(screen.getByText('画像四权 · 随时可撤回')).toBeTruthy()
    // 外层导航地标也命名,便于读屏用户定位该区块
    expect(nav()).toBeTruthy()
    // 关闭态三入口 = 三列网格(四列改三列),不换行不堆叠
    expect(nav().style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))')
  })

  // Scenario「三入口首屏可见可点」:找好店 → 商户搜索页 /shops
  it('找好店 → 商户搜索页 /shops(S-01)', () => {
    renderQuickEntries()

    fireEvent.click(entry('快捷入口·找好店'))

    expect(location()).toBe('/shops')
  })

  // Scenario「三入口首屏可见可点」:红黑榜 → 红黑榜公示页 /rankings
  it('红黑榜 → 红黑榜公示页 /rankings(S-04)', () => {
    renderQuickEntries()

    fireEvent.click(entry('快捷入口·红黑榜'))

    expect(location()).toBe('/rankings')
  })

  // Scenario「三入口首屏可见可点」:我的画像 → 画像管理页 /me/profile
  it('我的画像 → 画像管理页 /me/profile(G-08)', () => {
    renderQuickEntries()

    fireEvent.click(entry('快捷入口·我的画像'))

    expect(location()).toBe('/me/profile')
  })

  // Scenario「不提供依赖已裁服务的入口」:开关关闭时三项既不在 DOM,也不出现在可访问名称里
  it('开关关闭时不渲染「查真伪 / 我要投诉 / 热线」,可访问名称与正文都取不到', () => {
    renderQuickEntries()

    expect(screen.queryByRole('button', { name: '快捷入口·查真伪' })).toBeNull()
    expect(screen.queryByRole('button', { name: '快捷入口·我要投诉' })).toBeNull()
    expect(screen.queryByRole('button', { name: '快捷入口·热线' })).toBeNull()
    expect(screen.queryByText('查真伪')).toBeNull()
    expect(screen.queryByText('我要投诉')).toBeNull()
    expect(screen.queryByText('热线')).toBeNull()
    // 关闭态下仅剩三枚按钮,没有以其他名称藏着的第四项
    expect(screen.getAllByRole('button')).toHaveLength(3)
  })

  // 「代码保留、挂在开关之后」:关闭态即使传了 onScanVerify,也没有扫码入口可点(回调不被触发)
  it('关闭态传入 onScanVerify 也不会被触发(扫码入口不在渲染树里)', () => {
    const onScanVerify = vi.fn()
    renderQuickEntries({ onScanVerify })

    expect(screen.queryByRole('button', { name: '快捷入口·查真伪' })).toBeNull()
    expect(onScanVerify).not.toHaveBeenCalled()
  })
})

describe('快捷入口 · 开关恢复态(PC_CONSUMER_OFFSCOPE_ENTRIES = true)', () => {
  afterEach(() => {
    vi.doUnmock('./offScopeEntries')
    vi.resetModules()
  })

  // 「原三项保留代码并挂在开关之后」:开关打开即回到改动前四入口四列
  it('开关打开时恢复四入口四列,查真伪重新只走 onScanVerify 回调', async () => {
    vi.resetModules()
    vi.doMock('./offScopeEntries', () => ({ PC_CONSUMER_OFFSCOPE_ENTRIES: true }))
    const { QuickEntries: RestoredQuickEntries } = await import('./QuickEntries')

    const onScanVerify = vi.fn()
    renderQuickEntries({ onScanVerify }, RestoredQuickEntries)

    expect(entry('快捷入口·找好店')).toBeTruthy()
    expect(entry('快捷入口·查真伪')).toBeTruthy()
    expect(entry('快捷入口·我要投诉')).toBeTruthy()
    expect(entry('快捷入口·热线')).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(4)
    expect(nav().style.gridTemplateColumns).toBe('repeat(4, minmax(0, 1fr))')

    fireEvent.click(entry('快捷入口·查真伪'))
    expect(onScanVerify).toHaveBeenCalledTimes(1)
    expect(location()).toBe('/')
  })
})
