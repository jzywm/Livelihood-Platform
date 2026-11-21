import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { KpiCard } from './KpiCard'

/**
 * KpiCard 用例(tasks 2.3):
 * 「实体卡片底座只提供结构槽位」同类口径——槽位缺省不留空壳;不内建任何业务字段映射。
 */
afterEach(cleanup)

/** 槽位查询:所有槽位统一以 data-slot 暴露,断言不依赖样式类名 */
const slotOf = (root: HTMLElement, slot: string): HTMLElement | null =>
  root.querySelector(`[data-slot="${slot}"]`)

describe('KpiCard(看板卡片)', () => {
  it('必填的指标名与指标值按槽位渲染', () => {
    render(<KpiCard label="本月信用分均值" value="83.5" testId="kpi" />)

    const root = screen.getByTestId('kpi')
    // 指标名同时是根节点的可访问名称
    expect(root.tagName).toBe('SECTION')
    expect(root.getAttribute('aria-label')).toBe('本月信用分均值')

    const labelSlot = slotOf(root, 'label') as HTMLElement
    expect(labelSlot.textContent).toBe('本月信用分均值')
    expect(slotOf(root, 'value-text')?.textContent).toBe('83.5')
  })

  it('可选槽位缺省时不渲染空壳,也不占布局', () => {
    const { container } = render(<KpiCard label="订单量" value={128} />)

    const root = screen.getByTestId('kpi-card')
    // 只有「指标名」「指标值」两个槽位:单位 / 副信息 / 趋势都没有节点,布局里没有空壳
    expect(root.children).toHaveLength(2)
    expect(slotOf(root, 'unit')).toBeNull()
    expect(slotOf(root, 'hint')).toBeNull()
    expect(slotOf(root, 'trend')).toBeNull()
    expect(root.querySelector('[data-trend-symbol]')).toBeNull()
    // 缺省趋势时根节点不带 data-trend,调用方无法据此误判为有趋势
    expect(root.hasAttribute('data-trend')).toBe(false)
    // 除两个槽位自身的文字外没有多余文本(无空白占位)
    expect(container.textContent).toBe('订单量128')
  })

  it('trend 同时呈现方向符号与文字,根节点 data-trend 正确且符号对读屏隐藏', () => {
    render(
      <KpiCard
        label="投诉率"
        value="1.2"
        unit="%"
        trend={{ direction: 'down', text: '较上月下降 3.2%' }}
      />,
    )

    const root = screen.getByTestId('kpi-card')
    expect(root.getAttribute('data-trend')).toBe('down')

    const symbol = root.querySelector('[data-trend-symbol]') as HTMLElement
    expect(symbol.textContent).toBe('↓')
    // 符号只是视觉提示,读屏跳过;语义由文字承担
    expect(symbol.getAttribute('aria-hidden')).toBe('true')
    expect(slotOf(root, 'trend')?.textContent).toBe('↓较上月下降 3.2%')
    expect(screen.getByText('较上月下降 3.2%')).toBeTruthy()
  })

  it('指标值容器使用等宽数字(tabular-nums)', () => {
    render(<KpiCard label="好评率" value="98.6" unit="%" />)

    const valueSlot = slotOf(screen.getByTestId('kpi-card'), 'value') as HTMLElement
    // §3.4「金额/分数/流水用等宽数字」:等宽数字落在值容器上,数字节点继承
    expect(valueSlot.getAttribute('style')).toContain('tabular-nums')
  })
})