import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { AMOUNT_PLACEHOLDER, formatMoney } from '../../../shared/src/money'
import { createAmountColumn } from './amountColumn'
import type { TableColumn } from './Table'

afterEach(cleanup)

interface AmountRow {
  readonly id: string
  readonly amount?: number | null
}

/** 列类型是联合类型(分组列无 render),用例内收窄到「可渲染列」以便直接调用 render */
interface RenderableColumn {
  readonly align?: 'left' | 'right' | 'center'
  readonly render?: (value: unknown, record: AmountRow, index: number) => ReactNode
}

const renderCell = (column: TableColumn<AmountRow>, record: AmountRow): HTMLElement => {
  const { render: renderCellNode } = column as RenderableColumn
  if (renderCellNode === undefined) throw new Error('金额列必须提供 render')
  const view = render(<>{renderCellNode(undefined, record, 0)}</>)
  const node = view.container.firstElementChild
  if (node === null) throw new Error('金额列必须渲染出单元格')
  return node as HTMLElement
}

const buildColumn = (): TableColumn<AmountRow> =>
  createAmountColumn<AmountRow>({
    key: 'amount',
    title: '金额',
    getValue: (record) => record.amount,
  })

describe('amountColumn(金额列,tasks 1.5)', () => {
  it('格式化结果与 shared 的 formatMoney 一致', () => {
    const column = buildColumn()

    const cell = renderCell(column, { id: 'a', amount: 1234.5 })
    expect(cell.textContent).toBe(formatMoney(1234.5))
    expect(cell.dataset.amount).toBe('true')

    const large = renderCell(buildColumn(), { id: 'b', amount: 3200 })
    expect(large.textContent).toBe(formatMoney(3200))
    expect(large.textContent).toBe('3,200.00')
  })

  it('空值走占位符:null 与未给出都渲染 AMOUNT_PLACEHOLDER,不渲染 0 或空串', () => {
    const nullCell = renderCell(buildColumn(), { id: 'c', amount: null })
    expect(nullCell.textContent).toBe(AMOUNT_PLACEHOLDER)
    expect(nullCell.dataset.amount).toBe('placeholder')

    const missingCell = renderCell(buildColumn(), { id: 'd' })
    expect(missingCell.textContent).toBe(AMOUNT_PLACEHOLDER)
    expect(missingCell.dataset.amount).toBe('placeholder')
  })

  it('右对齐与 tabular-nums 存在:列 align 为 right,单元格内联等宽数字', () => {
    const column = buildColumn()
    const { align } = column as RenderableColumn
    expect(align).toBe('right')

    const cell = renderCell(column, { id: 'e', amount: 1 })
    expect(cell.getAttribute('style') ?? '').toContain('tabular-nums')
  })
})