import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { DisclosureTable } from './DisclosureTable'
import type { DisclosureRow } from './DisclosureTable'

afterEach(cleanup)

/** spec 两个 Scenario 用的输入:三档差异 + 一条缺省档位(按待核实呈现) */
const ROWS: DisclosureRow[] = [
  { key: 'r1', item: '退换货时限', standard: '7 天', actual: '7 天', diff: 'match' },
  { key: 'r2', item: '营业时间', standard: '09:00-18:00', actual: '09:00-20:00', diff: 'mismatch' },
  { key: 'r3', item: '检定有效期', standard: '2026-12-31', actual: '待取数', diff: 'unknown' },
  { key: 'r4', item: '投诉受理电话', standard: '400-000-0000', actual: '400-000-0000' },
]

const dataRows = (root: HTMLElement): HTMLElement[] => Array.from(root.querySelectorAll<HTMLElement>('tbody tr[data-diff]'))

describe('DisclosureTable(公示对照表)', () => {
  it('三档差异以文字呈现,data-diff 与图标 aria-hidden 均正确', () => {
    render(<DisclosureTable rows={ROWS} label="公示对照表" />)

    const region = screen.getByTestId('disclosure-table')
    expect(region.getAttribute('aria-label')).toBe('公示对照表')

    // 四列真实表头语义
    const heads = Array.from(region.querySelectorAll('thead th'))
    expect(heads.map((th) => th.textContent)).toEqual(['公示项', '标准', '实际', '差异'])

    // 未给出 diff 的行按「待核实」归一,不猜成「一致」
    const rows = dataRows(region)
    expect(rows.map((row) => row.dataset.diff)).toEqual(['match', 'mismatch', 'unknown', 'unknown'])
    expect(rows[0].textContent).toContain('一致')
    expect(rows[1].textContent).toContain('不一致')
    expect(rows[2].textContent).toContain('待核实')
    expect(rows[3].textContent).toContain('待核实')

    // 差异不只靠颜色:每行图标与文字并存,且图标对读屏隐藏
    rows.forEach((row) => {
      const icon = row.querySelector('svg')
      expect(icon).not.toBeNull()
      expect((icon as Element).getAttribute('aria-hidden')).toBe('true')
    })

    // 表下标注位缺省为「公示内容以页面为准」
    expect(region.querySelector('[data-footnote]')?.textContent).toBe('公示内容以页面为准')
  })

  it('脱敏值与标准值同排呈现,对照关系不丢失', () => {
    render(
      <DisclosureTable
        rows={[{ key: 'phone', item: '联系电话', standard: '138****8888', actual: '139****0000', diff: 'mismatch' }]}
        label="公示对照表"
      />,
    )

    const row = dataRows(screen.getByTestId('disclosure-table'))[0]
    const cells = Array.from(row.querySelectorAll('td'))
    // 标准值与实际值在同一行同一排,对照关系由结构保证(组件不做脱敏,脱敏值由调用方传入)
    expect(cells[0].textContent).toBe('138****8888')
    expect(cells[1].textContent).toBe('139****0000')
    // 脱敏不遮掉差异语义
    expect(cells[2].textContent).toContain('不一致')
    expect(row.textContent).toContain('138****8888')
    expect(row.textContent).toContain('139****0000')
  })

  it('note 提供时以 data-note 呈现在对应行', () => {
    render(<DisclosureTable rows={ROWS} label="公示对照表" />)

    const rows = dataRows(screen.getByTestId('disclosure-table'))
    expect(rows[0].querySelector('[data-note]')).toBeNull()

    cleanup()
    render(
      <DisclosureTable
        rows={[
          { key: 'r1', item: '营业时间', standard: '09:00-18:00', actual: '09:00-20:00', diff: 'mismatch', note: '以门店现场公示为准' },
          { key: 'r2', item: '退换货时限', standard: '7 天', actual: '7 天', diff: 'match' },
        ]}
        label="公示对照表"
      />,
    )

    const noted = dataRows(screen.getByTestId('disclosure-table'))
    expect(noted[0].querySelector('[data-note]')?.textContent).toBe('以门店现场公示为准')
    expect(noted[0].textContent).toContain('营业时间')
    expect(noted[1].querySelector('[data-note]')).toBeNull()
  })

  it('rows 为空时呈现空态且不渲染 table', () => {
    render(<DisclosureTable rows={[]} label="空公示对照表" footnote="以门店现场公示为准" testId="empty-disclosure" />)

    const region = screen.getByTestId('empty-disclosure')
    expect(region.getAttribute('aria-label')).toBe('空公示对照表')
    expect(region.querySelector('table')).toBeNull()
    expect(region.textContent).toContain('暂无公示项')
    // 空态下标注位仍在,不出现整块空白
    expect(region.querySelector('[data-footnote]')?.textContent).toBe('以门店现场公示为准')
  })

  it('无路由与角色上下文时直接渲染不抛错', () => {
    expect(() =>
      render(
        <DisclosureTable
          rows={[{ key: 'x', item: '价格', standard: '10 元', actual: '10 元', diff: 'match' }]}
          label="公示对照表"
        />,
      ),
    ).not.toThrow()

    const region = screen.getByTestId('disclosure-table')
    expect(region.querySelector('table')).not.toBeNull()
    expect(dataRows(region)).toHaveLength(1)
  })
})