import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { DATE_PLACEHOLDER } from '../../../shared/src/datetime'
import { AMOUNT_PLACEHOLDER, formatMoney } from '../../../shared/src/money'
import {
  createActionColumn,
  createAmountColumn,
  createDateColumn,
  createStatusColumn,
  createTextColumn,
  TEXT_PLACEHOLDER,
  toAntdColumns,
} from './columns'
import type { DataColumn } from './columns'
import { Table } from './Table'

afterEach(cleanup)

interface Row {
  readonly id: string
  readonly name?: string | null
  readonly status?: string | null
  readonly createdAt?: string | null
  readonly amount?: string | number | null
}

/** 直接渲染 DSL 的 render:单元格内容即返回值(不经过底层表格) */
const renderCell = (column: DataColumn<Row>, record: Row, index = 0): HTMLElement => {
  const view = render(<>{column.render(record, index)}</>)
  return view.container
}

/** 映射结果的可断言形状:只取本层产出的字段(底层列类型是联合类型,用例内收窄) */
interface MappedColumn<RecordType> {
  readonly key?: string
  readonly dataIndex?: string
  readonly title?: ReactNode
  readonly width?: number
  readonly align?: string
  readonly sorter?: unknown
  readonly onCell?: (record: RecordType, index?: number) => {
    style?: { fontVariantNumeric?: string }
  }
  readonly render?: (value: unknown, record: RecordType, index: number) => ReactNode
}

const mapColumns = (columns: readonly DataColumn<Row>[]): MappedColumn<Row>[] =>
  toAntdColumns(columns) as unknown as MappedColumn<Row>[]

const headerCell = (container: HTMLElement): HTMLTableCellElement => {
  const cell = container.querySelector('th')
  if (cell === null) throw new Error('表格必须渲染表头')
  return cell
}

const bodyCells = (container: HTMLElement): HTMLTableCellElement[] =>
  Array.from(container.querySelectorAll('tbody td')) as HTMLTableCellElement[]

/** 底层 onChange 第三个实参(排序信息)的可断言形状:只取本层关心的三个字段 */
interface SorterInfo {
  readonly columnKey?: string
  readonly field?: string
  readonly order?: unknown
}

/** 第 n 次 onChange 上报的排序信息 */
const sorterOf = (onChange: { mock: { calls: unknown[][] } }, callIndex: number): SorterInfo =>
  (onChange.mock.calls[callIndex] as [unknown, unknown, SorterInfo])[2]

describe('列 DSL 与映射层(tasks 1.1)', () => {
  // spec「列以自有语义描述」Scenario「新增列只需声明语义」
  it('新增列只需声明七个语义字段:映射为底层列,取值形参不参与渲染', () => {
    const [mapped] = mapColumns([
      {
        key: 'name',
        title: '名称',
        width: 160,
        align: 'left',
        numeric: false,
        sortable: true,
        render: () => '张三',
      },
    ])

    expect(mapped.key).toBe('name')
    // 列键即底层 dataIndex:排序回调按它回传字段(design.md D2)
    expect(mapped.dataIndex).toBe('name')
    expect(mapped.title).toBe('名称')
    expect(mapped.width).toBe(160)
    expect(mapped.align).toBe('left')
    expect(mapped.sorter).toBe(true)
    // 底层 render 收到的 value 被忽略,取值只走 DSL 的 render(record, index)
    expect(mapped.render?.('底层取值', { id: 'r-1' }, 0)).toBe('张三')
  })

  // spec「列以自有语义描述」Scenario「服务端分页下不出现客户端排序」
  it('可排序列只映射 sorter: true、不产出比较函数,当前页数据不被本地重排', () => {
    const [sortable] = mapColumns([
      { key: 'amount', title: '金额', sortable: true, render: () => '' },
    ])
    expect(sortable.sorter).toBe(true)
    // 没有比较函数 -> 底层库不会对当前页做客户端排序
    expect(typeof sortable.sorter).not.toBe('function')

    const [plain] = mapColumns([{ key: 'name', title: '名称', render: () => '' }])
    expect(plain.sorter).toBeUndefined()

    // 点击表头只把排序参数交给调用方,行序保持服务端给的样子(2.00 在前)
    const onChange = vi.fn()
    const rows: Row[] = [
      { id: 'a', amount: '2.00' },
      { id: 'b', amount: '1.00' },
    ]
    const columns = toAntdColumns<Row>([
      createAmountColumn<Row>({
        key: 'amount',
        title: '金额',
        sortable: true,
        getValue: (row) => row.amount,
      }),
    ])
    const { container } = render(
      <Table<Row>
        rowKey="id"
        columns={columns}
        dataSource={rows}
        pagination={false}
        onChange={onChange}
      />,
    )

    const header = headerCell(container)
    // 表头可点:antd 给可排序列的表头补上排序类名与 tabIndex(精确断言,不用包含匹配)
    expect(header.classList.contains('ant-table-column-has-sorters')).toBe(true)
    expect(header.tabIndex).toBe(0)

    /** 第 n 次 onChange 上报的排序参数(读取 SorterResult 的 order 字段) */
    const orderOf = (callIndex: number): unknown => sorterOf(onChange, callIndex).order

    // 第一击:未排 -> 升序(点击前重新取表头,避免持有上一次渲染的节点)
    fireEvent.click(headerCell(container))
    expect(onChange).toHaveBeenCalledTimes(1)
    const firstSorter = sorterOf(onChange, 0)
    expect(firstSorter.field).toBe('amount')
    expect(firstSorter.columnKey).toBe('amount')
    expect(firstSorter.order).toBe('ascend')
    expect(headerCell(container).getAttribute('aria-sort')).toBe('ascending')

    // 第二击:升序 -> 降序
    fireEvent.click(headerCell(container))
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(orderOf(1)).toBe('descend')
    expect(headerCell(container).getAttribute('aria-sort')).toBe('descending')

    // 第三击:降序 -> 取消排序(order 为 undefined),表头回到未排序态
    fireEvent.click(headerCell(container))
    expect(onChange).toHaveBeenCalledTimes(3)
    expect(orderOf(2)).toBeUndefined()
    expect(headerCell(container).getAttribute('aria-sort')).toBeNull()

    // 行序始终等于服务端给的顺序(2.00 在前):三次点击都没有触发本地重排
    expect(bodyCells(container).map((cell) => cell.textContent)).toEqual(['2.00', '1.00'])
  })

  it('数值列缺省右对齐并给单元格加等宽数字,显式 align 优先;非数值列不注入单元格样式', () => {
    const [numeric] = mapColumns([
      { key: 'score', title: '分数', numeric: true, render: () => '1' },
    ])
    expect(numeric.align).toBe('right')
    expect(numeric.onCell?.({ id: 'r-1' }).style).toEqual({ fontVariantNumeric: 'tabular-nums' })

    // 显式对齐优先于 numeric 的缺省右对齐
    const [centered] = mapColumns([
      { key: 'score', title: '分数', numeric: true, align: 'center', render: () => '1' },
    ])
    expect(centered.align).toBe('center')

    const [plain] = mapColumns([{ key: 'name', title: '名称', render: () => 'x' }])
    expect(plain.align).toBeUndefined()
    expect(plain.onCell).toBeUndefined()
  })

  // spec「列以自有语义描述」Scenario「新增列只需声明语义」:列键是任意字符串,
  // 含与 Object 原型同名的特殊键时也必须原样映射、不崩、不串列
  it('原型键作列键:映射为同名 key/dataIndex,渲染不崩、不串列、不污染原型', () => {
    const columns: DataColumn<Row>[] = [
      { key: '__proto__', title: '原型键', render: (record) => `proto:${record.id}` },
      { key: 'constructor', title: '构造键', render: (record) => `ctor:${record.id}` },
    ]

    const mapped = mapColumns(columns)
    // key 兼作 dataIndex:特殊键也逐字保留,不能被改写或丢列
    expect(mapped.map((column) => column.key)).toEqual(['__proto__', 'constructor'])
    expect(mapped.map((column) => column.dataIndex)).toEqual(['__proto__', 'constructor'])
    // 取值仍只走 DSL 的 render,底层 value 形参不影响结果
    expect(mapped[0]?.render?.(undefined, { id: 'r-1' }, 0)).toBe('proto:r-1')
    expect(mapped[1]?.render?.(undefined, { id: 'r-1' }, 0)).toBe('ctor:r-1')

    const { container } = render(
      <Table<Row>
        rowKey="id"
        columns={toAntdColumns<Row>(columns)}
        dataSource={[{ id: 'r-1' }]}
        pagination={false}
      />,
    )

    // 两列各自渲染自己的取值:不串列、不互相覆盖
    expect(bodyCells(container).map((cell) => cell.textContent)).toEqual(['proto:r-1', 'ctor:r-1'])
    expect(Array.from(container.querySelectorAll('th')).map((cell) => cell.textContent)).toEqual([
      '原型键',
      '构造键',
    ])

    // 不污染原型:映射/渲染没有把列键当成赋值目标写入 Object.prototype
    const probe: Record<string, unknown> = {}
    expect(Object.getPrototypeOf(probe)).toBe(Object.prototype)
    expect(Object.keys(probe)).toEqual([])
    expect(({} as { polluted?: unknown }).polluted).toBeUndefined()
  })
})

describe('五个列工厂(tasks 1.2)', () => {
  it('文本列:取值原样呈现;空值(含空串)渲染统一占位符而非 0 或空白,且不注入默认列宽', () => {
    const column = createTextColumn<Row>({
      key: 'name',
      title: '名称',
      getValue: (record) => record.name,
    })

    expect(column.key).toBe('name')
    expect(column.title).toBe('名称')
    // 默认列宽:不设(未声明 width 即交给底层自适应)
    expect(column.width).toBeUndefined()
    expect(renderCell(column, { id: 'r-1', name: '张三' }).textContent).toBe('张三')

    const empty = renderCell(column, { id: 'r-2', name: null })
    // 独立字面量:GAP-1 —— 即便 TEXT_PLACEHOLDER 常量本身被改写,本断言也会失败
    expect(empty.textContent).toBe('—')
    // 双重覆盖:常量与实现口径一致
    expect(empty.textContent).toBe(TEXT_PLACEHOLDER)
    expect(empty.textContent).not.toBe('0')
    expect(empty.textContent).not.toBe('')

    // 空串等同空值(GAP-2 裁决):文本列不再原样渲染空白
    const blank = renderCell(column, { id: 'r-3', name: '' })
    expect(blank.textContent).toBe('—')
    expect(blank.textContent).toBe(TEXT_PLACEHOLDER)
    expect(blank.textContent).not.toBe('')
    expect(blank.textContent).not.toBe('0')

    // 状态列同口径:空串与 null 呈现一致,不出现空白单元格
    const statusColumn = createStatusColumn<Row>({
      key: 'status',
      title: '状态',
      domain: 'ticket',
      getValue: (record) => record.status,
    })
    expect(renderCell(statusColumn, { id: 'r-4', status: '' }).textContent).toBe('—')
    expect(renderCell(statusColumn, { id: 'r-5', status: null }).textContent).toBe('—')
  })

  it('状态列:已登记枚举按词表呈现文案与档位;未知码原样呈现,不吞值', () => {
    const column = createStatusColumn<Row>({
      key: 'status',
      title: '状态',
      domain: 'ticket',
      getValue: (record) => record.status,
    })

    const resolved = renderCell(column, { id: 'r-1', status: 'RESOLVED' }).firstElementChild
    expect(resolved?.textContent).toBe('已解决')
    expect((resolved as HTMLElement).dataset.tone).toBe('success')

    const unknown = renderCell(column, { id: 'r-2', status: 'NOT_A_REAL_STATUS' }).firstElementChild
    expect(unknown?.textContent).toBe('NOT_A_REAL_STATUS')
    expect((unknown as HTMLElement).dataset.tone).toBe('neutral')
    expect((unknown as HTMLElement).dataset.unregistered).toBe('true')
  })

  it('状态列空值:渲染统一占位符,不渲染空徽章', () => {
    const column = createStatusColumn<Row>({
      key: 'status',
      title: '状态',
      domain: 'settle',
      getValue: (record) => record.status,
    })

    const missing = renderCell(column, { id: 'r-1' })
    expect(missing.textContent).toBe(TEXT_PLACEHOLDER)
    expect(missing.textContent).not.toBe('')
    expect(missing.querySelector('[data-tone]')).toBeNull()

    const blank = renderCell(column, { id: 'r-2', status: '' })
    expect(blank.textContent).toBe(TEXT_PLACEHOLDER)
    expect(blank.querySelector('[data-tone]')).toBeNull()
  })

  it('日期列:按东八区格式化;空值与非法值渲染统一占位符', () => {
    const column = createDateColumn<Row>({
      key: 'createdAt',
      title: '创建时间',
      getValue: (record) => record.createdAt,
    })

    // UTC 16:30 在东八区已是次日,断言展示固定东八区而不是浏览器时区
    expect(renderCell(column, { id: 'r-1', createdAt: '2026-01-14T16:30:00Z' }).textContent).toBe(
      '2026-01-15',
    )
    expect(renderCell(column, { id: 'r-2', createdAt: null }).textContent).toBe(DATE_PLACEHOLDER)
    expect(renderCell(column, { id: 'r-3', createdAt: 'not-a-date' }).textContent).toBe(
      DATE_PLACEHOLDER,
    )
  })

  it('金额列:格式化与 shared 的 formatMoney 一致;空值与非法值渲染占位符而非 0 或空串', () => {
    const column = createAmountColumn<Row>({
      key: 'amount',
      title: '金额',
      getValue: (record) => record.amount,
    })

    // 列语义:右对齐 + 数值列(等宽数字由映射层落到单元格)
    expect(column.align).toBe('right')
    expect(column.numeric).toBe(true)

    expect(renderCell(column, { id: 'r-1', amount: 3200 }).textContent).toBe('3,200.00')
    expect(renderCell(column, { id: 'r-2', amount: '12.5' }).textContent).toBe(
      formatMoney('12.5'),
    )

    const empty = renderCell(column, { id: 'r-3', amount: null })
    expect(empty.textContent).toBe(AMOUNT_PLACEHOLDER)
    expect(empty.textContent).not.toBe('0')
    expect(empty.textContent).not.toBe('')

    // GAP-5:formatMoney 判非法的输入一律降级为占位符,绝不渲染成 0 或空串
    const illegalInputs: readonly (readonly [label: string, value: string | number])[] = [
      ['空串', ''],
      ['空白串', '   '],
      ['非数字', 'abc'],
      ['三位小数', '3.456'],
      ['千分位字面量', '1,234.00'],
      ['科学计数法', '1e3'],
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
    ]
    for (const [label, value] of illegalInputs) {
      const cell = renderCell(column, { id: 'r-illegal', amount: value })
      // 先用 shared 的口径确认这确实是非法值,再断言渲染结果
      expect(formatMoney(value), label).toBe(AMOUNT_PLACEHOLDER)
      expect(cell.textContent, label).toBe(AMOUNT_PLACEHOLDER)
      expect(cell.textContent, label).not.toBe('0')
      expect(cell.textContent, label).not.toBe('')
    }
  })

  it('操作列:内容与回调全部由页面 render 提供,并回传整行与行号', () => {
    const onEdit = vi.fn()
    const column = createActionColumn<Row>({
      key: 'actions',
      title: '操作',
      width: 120,
      render: (record, index) => (
        <button type="button" onClick={() => onEdit(record.id, index)}>
          编辑
        </button>
      ),
    })

    expect(column.width).toBe(120)

    const view = render(<>{column.render({ id: 'r-1' }, 3)}</>)
    const button = view.getByRole('button', { name: '编辑' })
    fireEvent.click(button)
    expect(onEdit).toHaveBeenCalledWith('r-1', 3)
  })
})

describe('金额列渲染对齐(spec Scenario「金额对齐可核对」)', () => {
  it('表头与单元格同为右对齐,单元格数字等宽', () => {
    const columns = toAntdColumns<Row>([
      createAmountColumn<Row>({ key: 'amount', title: '金额', getValue: (row) => row.amount }),
    ])
    const { container } = render(
      <Table<Row> rowKey="id" columns={columns} dataSource={[{ id: 'a', amount: 3200 }]} pagination={false} />,
    )

    const header = headerCell(container)
    const [cell] = bodyCells(container)
    if (cell === undefined) throw new Error('表格必须渲染数据单元格')

    expect(header.style.textAlign).toBe('right')
    expect(cell.style.textAlign).toBe('right')
    expect(cell.style.fontVariantNumeric).toBe('tabular-nums')
    expect(cell.textContent).toBe('3,200.00')
  })
})
