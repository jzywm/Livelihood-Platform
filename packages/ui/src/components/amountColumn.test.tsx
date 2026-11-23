import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { AMOUNT_PLACEHOLDER, formatMoney } from '../../../shared/src/money'
import { createAmountColumn } from './amountColumn'
import { toAntdColumns } from './columns'
import type { DataColumn } from './columns'

afterEach(cleanup)

interface AmountRow {
  readonly id: string
  /** 契约金额(两位小数字符串);`number` 仅为个别端点兼容 */
  readonly amount?: string | number | null
}

/** 金额列产物:显式标注 `DataColumn`,若工厂仍返回底层列类型,此处即类型失败(tasks 1.3) */
const buildColumn = (): DataColumn<AmountRow> =>
  createAmountColumn<AmountRow>({
    key: 'amount',
    title: '金额',
    getValue: (record) => record.amount,
  })

/** 直接调用 DSL 的 render:单元格内容即返回值(不经过底层表格) */
const renderCellText = (column: DataColumn<AmountRow>, record: AmountRow): string => {
  const view = render(<>{column.render(record, 0)}</>)
  return view.container.textContent ?? ''
}

/** 映射结果的可断言形状:底层列类型是联合类型,用例内收窄到金额列用到的字段 */
interface MappedColumn {
  readonly align?: string
  readonly onCell?: (record: AmountRow, index?: number) => {
    style?: { fontVariantNumeric?: string }
  }
}

describe('amountColumn(金额列,tasks 1.3)', () => {
  it('工厂产出窄列 DSL 的 DataColumn,不携带底层列字段', () => {
    const column = buildColumn()

    expect(column.key).toBe('amount')
    expect(column.title).toBe('金额')
    // 底层列的字段不得泄漏到页面签名(design.md D1):取值只经 render
    expect(column).not.toHaveProperty('dataIndex')
    expect(column).not.toHaveProperty('onCell')
  })

  it('格式化结果与 shared 的 formatMoney 一致', () => {
    const column = buildColumn()

    expect(renderCellText(column, { id: 'a', amount: 1234.5 })).toBe(formatMoney(1234.5))
    // 契约金额是字符串两位小数:格式化不解析、不运算
    expect(renderCellText(column, { id: 'b', amount: '3200.00' })).toBe('3,200.00')
  })

  it('0 是真实金额:渲染 0.00,不被当成空值替换为占位符', () => {
    expect(renderCellText(buildColumn(), { id: 'zero', amount: 0 })).toBe('0.00')
    expect(renderCellText(buildColumn(), { id: 'zero-str', amount: '0.00' })).toBe('0.00')
  })

  it('空值走占位符:null 与未给出都渲染 AMOUNT_PLACEHOLDER,不渲染 0 或空串', () => {
    const nullText = renderCellText(buildColumn(), { id: 'c', amount: null })
    expect(nullText).toBe(AMOUNT_PLACEHOLDER)
    expect(nullText).not.toBe('0')
    expect(nullText).not.toBe('')

    const missingText = renderCellText(buildColumn(), { id: 'd' })
    expect(missingText).toBe(AMOUNT_PLACEHOLDER)
    expect(missingText).not.toBe('0')
    expect(missingText).not.toBe('')
  })

  it('右对齐与等宽数字由列映射层保证:align 为 right,单元格内联 tabular-nums', () => {
    const column = buildColumn()
    // 列语义声明:表头与单元格同时右对齐(spec Scenario「金额对齐可核对」)
    expect(column.align).toBe('right')
    expect(column.numeric).toBe(true)

    const [mapped] = toAntdColumns([column]) as unknown as MappedColumn[]
    expect(mapped.align).toBe('right')
    expect(mapped.onCell?.({ id: 'e' }).style).toEqual({ fontVariantNumeric: 'tabular-nums' })
  })
})
