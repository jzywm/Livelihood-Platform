import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { DataColumn } from './columns'
import { DataTable } from './DataTable'
import type { DataTableSortOrder } from './DataTable'
import { antdTheme, designTokens } from '../tokens/tokens'

/**
 * DataTable 组合件用例(tasks 2.1~2.4)。
 *
 * 断言口径:
 * - 槽位用 `data-testid` 定位(缺省槽位断言为 null,证明「不渲染」而不是「隐藏」);
 * - 行高不复用 DataTable 内部常量自证,而是按「正文行高 + antd 单元格上下内边距 + 行底分隔线」
 *   从设计令牌与主题映射重新算一遍,实现写错时断言会失败;
 * - 排序断言只看回传参数与行序是否保持服务端给的样子,不依赖 antd 的排序类名。
 */

afterEach(cleanup)

interface Row {
  readonly id: string
  readonly name: string
  readonly amount: string
}

/** 两列:名称(普通列)+ 金额(可排序列),列数固定为 2 */
const COLUMNS: readonly DataColumn<Row>[] = [
  { key: 'name', title: '名称', render: (record) => record.name },
  { key: 'amount', title: '金额', sortable: true, render: (record) => record.amount },
]

/** 初始顺序是服务端给的(2.00 在前),若本件偷偷客户端排序,1.00 会跑到最前 */
const ROWS: readonly Row[] = [
  { id: 'r1', name: '张三', amount: '2.00' },
  { id: 'r2', name: '李四', amount: '1.00' },
]

const rowKey = (record: Row): string => record.id

/** 行高期望值:与实现同源但重新从令牌 / 主题映射计算,不引用被测文件内部常量 */
const BODY_LINE_HEIGHT = Number.parseInt(designTokens.lineHeight.body, 10)
const TABLE_CELL_PADDING = Number(antdTheme.token?.padding ?? Number.NaN)
const ROW_HEIGHT = BODY_LINE_HEIGHT + TABLE_CELL_PADDING * 2 + 1

/** 取最终表格的可见数据行(排除 antd 的测量行) */
const bodyRows = (root: HTMLElement): HTMLTableRowElement[] =>
  Array.from(root.querySelectorAll<HTMLTableRowElement>('.ant-table-tbody > tr')).filter(
    (row) => row.getAttribute('aria-hidden') !== 'true',
  )

/** 从骨架单元格的盒模型反算一行占位的高度:上下内边距 + 占位条 + 行底分隔线 */
const skeletonRowHeight = (skeleton: HTMLElement): number => {
  const cell = skeleton.querySelector('tbody td') as HTMLTableCellElement
  const bar = cell.querySelector('span') as HTMLElement
  const verticalPadding = Number.parseFloat(cell.style.paddingTop || cell.style.padding || '0')
  return verticalPadding * 2 + Number.parseFloat(bar.style.height) + 1
}

describe('DataTable 组合结构(tasks 2.1)', () => {
  it('渲染 toolbar / table / pager 三个显式槽位,表格内容来自 DataColumn', () => {
    render(
      <DataTable<Row>
        columns={COLUMNS}
        dataSource={ROWS}
        rowKey={rowKey}
        toolbar={<span>筛选条件</span>}
        pager={<span>第 1 页</span>}
      />,
    )

    expect(screen.getByTestId('data-table-toolbar').textContent).toBe('筛选条件')
    // 工具栏内建横排(父 agent 裁决):flex + 垂直居中 + 16px 间距,不额外加内边距
    const toolbar = screen.getByTestId('data-table-toolbar')
    expect(toolbar.style.display).toBe('flex')
    expect(toolbar.style.alignItems).toBe('center')
    expect(toolbar.style.gap).toBe(designTokens.space['4'])
    expect(toolbar.style.padding).toBe('')
    expect(screen.getByTestId('data-table-pager').textContent).toBe('第 1 页')
    // 列语义经 G1 的映射进入底层表格:表头与单元格都在
    expect(screen.getByRole('columnheader', { name: '名称' })).toBeTruthy()
    expect(screen.getByRole('columnheader', { name: '金额' })).toBeTruthy()
    expect(screen.getByText('张三')).toBeTruthy()
    expect(bodyRows(screen.getByTestId('data-table'))).toHaveLength(2)
  })

  it('empty 槽位:有数据时不渲染;空数据时呈现调用方给的成因说明与引导动作', () => {
    const { rerender } = render(
      <DataTable<Row>
        columns={COLUMNS}
        dataSource={ROWS}
        rowKey={rowKey}
        empty={
          <>
            <p>没有符合筛选条件的工单</p>
            <button type="button">去创建工单</button>
          </>
        }
      />,
    )

    // 有数据时槽位不出现,也不留下空壳容器
    expect(screen.queryByTestId('data-table-empty')).toBeNull()

    rerender(
      <DataTable<Row>
        columns={COLUMNS}
        dataSource={[]}
        rowKey={rowKey}
        empty={
          <>
            <p>没有符合筛选条件的工单</p>
            <button type="button">去创建工单</button>
          </>
        }
      />,
    )

    expect(screen.getByTestId('data-table-empty')).toBeTruthy()
    expect(screen.getByText('没有符合筛选条件的工单')).toBeTruthy()
    expect(screen.getByRole('button', { name: '去创建工单' })).toBeTruthy()
    // 不是只显示底层缺省的「暂无数据」:调用方给的引导必须整份到达
    expect(screen.queryByText('暂无数据')).toBeNull()
  })

  it('loading 槽位:加载中渲染同构骨架而不是数据表格', () => {
    render(<DataTable<Row> columns={COLUMNS} dataSource={[]} rowKey={rowKey} loading />)

    expect(screen.getByTestId('data-table-loading')).toBeTruthy()
    expect(screen.getByTestId('data-table-skeleton')).toBeTruthy()
    // 真实表格本体的结构类名不出现(骨架是独立的同构占位,不是盖在数据表上的转圈)
    expect(document.querySelector('.ant-table')).toBeNull()
  })

  it('缺省槽位不占位:只给列与数据时,没有 toolbar / pager / empty / 批量条 / 详情节点', () => {
    const { rerender } = render(
      <DataTable<Row> columns={COLUMNS} dataSource={ROWS} rowKey={rowKey} />,
    )

    expect(screen.queryByTestId('data-table-toolbar')).toBeNull()
    expect(screen.queryByTestId('data-table-pager')).toBeNull()
    expect(screen.queryByTestId('data-table-empty')).toBeNull()
    expect(screen.queryByTestId('data-table-loading')).toBeNull()
    expect(screen.queryByTestId('data-table-detail')).toBeNull()
    expect(screen.queryByRole('toolbar', { name: '批量操作' })).toBeNull()

    // 空数据且未给 empty 时同样没有本件的空态容器(空数据由底层表格的既有缺省承载)
    rerender(<DataTable<Row> columns={COLUMNS} dataSource={[]} rowKey={rowKey} />)
    expect(screen.queryByTestId('data-table-empty')).toBeNull()
  })

  it('缺省槽位不占位(布局级):根节点只保留表格,补槽后按 toolbar→table→pager 顺序增加', () => {
    const { rerender } = render(
      <DataTable<Row> columns={COLUMNS} dataSource={ROWS} rowKey={rowKey} />,
    )

    const root = screen.getByTestId('data-table')
    // 只给列与数据时,根节点下只有表格本体:没有空壳包裹层可供「占高度」
    expect(root.children).toHaveLength(1)
    expect(root.children[0].querySelector('.ant-table')).not.toBeNull()

    rerender(
      <DataTable<Row>
        columns={COLUMNS}
        dataSource={ROWS}
        rowKey={rowKey}
        toolbar={<span>筛选条件</span>}
        pager={<span>第 1 页</span>}
      />,
    )

    const children = Array.from(root.children)
    // 两个槽位补齐后恰好从 1 个变 3 个,顺序固定;不多出占位节点
    expect(children).toHaveLength(3)
    expect(children[0].getAttribute('data-testid')).toBe('data-table-toolbar')
    expect(children[1].querySelector('.ant-table')).not.toBeNull()
    expect(children[2].getAttribute('data-testid')).toBe('data-table-pager')
  })
})

describe('DataTable 四态边界(design D3)', () => {
  it('不在表格内部再包一层四态:无 data-state 容器、无重试入口、无 alert 错误态', () => {
    const { rerender } = render(
      <DataTable<Row> columns={COLUMNS} dataSource={[]} rowKey={rowKey} loading />,
    )

    const root = screen.getByTestId('data-table')
    expect(root.querySelector('[data-state]')).toBeNull()
    expect(root.querySelector('[role="alert"]')).toBeNull()
    expect(screen.queryByRole('button', { name: /重试/ })).toBeNull()

    // 成功态(含空数据)同样只有本件自己的结构:四态容器只能由外层页面包一次
    rerender(<DataTable<Row> columns={COLUMNS} dataSource={[]} rowKey={rowKey} />)
    expect(root.querySelector('[data-state]')).toBeNull()
    expect(root.querySelector('[role="alert"]')).toBeNull()
    expect(screen.queryByRole('button', { name: /重试/ })).toBeNull()
  })
})

describe('DataTable 批量选择(tasks 2.2)', () => {
  it('未选中不渲染批量条;选中 2 行后出现并显示选中数,动作回调携带选中键', () => {
    const onExport = vi.fn()
    render(
      <DataTable<Row>
        columns={COLUMNS}
        dataSource={ROWS}
        rowKey={rowKey}
        batchActions={[{ key: 'export', label: '导出', onClick: onExport }]}
      />,
    )

    expect(screen.queryByRole('toolbar', { name: '批量操作' })).toBeNull()

    // antd 的选择列:索引 0 是全选,随后每行一个
    fireEvent.click(screen.getAllByRole('checkbox')[1])
    fireEvent.click(screen.getAllByRole('checkbox')[2])

    const bar = screen.getByRole('toolbar', { name: '批量操作' })
    expect(bar.dataset.selectedCount).toBe('2')
    expect(screen.getByText('已选 2 项')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '导出' }))
    expect(onExport).toHaveBeenCalledWith(['r1', 'r2'])
  })

  it('没有批量动作时不出现选择列(不凭空造复选框)', () => {
    render(<DataTable<Row> columns={COLUMNS} dataSource={ROWS} rowKey={rowKey} />)

    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })
})

describe('DataTable 详情抽屉(tasks 2.3)', () => {
  it('点击行打开抽屉,标题与内容都由调用方的 detail 渲染函数给出', async () => {
    render(
      <DataTable<Row>
        columns={COLUMNS}
        dataSource={ROWS}
        rowKey={rowKey}
        detail={(record) => <p>{`详情:${record.name}`}</p>}
        detailTitle={(record) => `${record.name}详情`}
      />,
    )

    // 未点击前不挂载抽屉内容
    expect(screen.queryByText('详情:张三')).toBeNull()

    fireEvent.click(screen.getByText('张三'))

    expect(await screen.findByText('详情:张三')).toBeTruthy()
    expect(screen.getByTestId('data-table-detail')).toBeTruthy()
    expect(screen.getByText('张三详情')).toBeTruthy()

    // 关闭:Esc 走 Drawer 的 onClose,详情内容卸载
    const panel = document.querySelector('.ant-drawer-content') as HTMLElement
    fireEvent.keyDown(panel, { key: 'Escape', keyCode: 27 })
    await waitFor(() => expect(screen.queryByText('详情:张三')).toBeNull())
  })

  it('行内操作按钮点击不冒泡触发行点击:按钮回调执行,抽屉不打开', () => {
    const onEdit = vi.fn()
    const columns: DataColumn<Row>[] = [
      ...COLUMNS,
      {
        key: 'actions',
        title: '操作',
        render: (record) => (
          <button type="button" onClick={() => onEdit(record.id)}>
            编辑
          </button>
        ),
      },
    ]

    render(
      <DataTable<Row>
        columns={columns}
        dataSource={ROWS}
        rowKey={rowKey}
        detail={(record) => <p>{`详情:${record.name}`}</p>}
      />,
    )

    // antd 会额外渲染一行 aria-hidden 的测量行,按钮断言限定在可见数据行内
    const [firstRow] = bodyRows(screen.getByTestId('data-table'))
    fireEvent.click(within(firstRow).getByRole('button', { name: '编辑' }))

    expect(onEdit).toHaveBeenCalledWith('r1')
    expect(screen.queryByText('详情:张三')).toBeNull()
    expect(screen.queryByTestId('data-table-detail')).toBeNull()
  })

  it('未提供 detail 时点击行不打开抽屉', () => {
    render(<DataTable<Row> columns={COLUMNS} dataSource={ROWS} rowKey={rowKey} />)

    fireEvent.click(screen.getByText('张三'))

    expect(screen.queryByTestId('data-table-detail')).toBeNull()
  })

  it('未提供 onSortChange 时点击可排序列表头不报错,也不对当前页重排', () => {
    const { container } = render(
      <DataTable<Row> columns={COLUMNS} dataSource={ROWS} rowKey={rowKey} />,
    )

    expect(() => fireEvent.click(screen.getByRole('columnheader', { name: '金额' }))).not.toThrow()
    // 没有比较函数:行序仍是服务端给的 2.00 在前
    expect(bodyRows(container)[0].textContent).toContain('张三')
  })
})

describe('DataTable 加载骨架与最终表格同构(tasks 2.4)', () => {
  it('列数与行高一致:骨架表头列数 = 数据表列数,骨架行高 = 数据行高', () => {
    const { container, rerender } = render(
      <DataTable<Row> columns={COLUMNS} dataSource={[]} rowKey={rowKey} loading />,
    )

    const skeleton = screen.getByTestId('data-table-skeleton')
    expect(skeleton.querySelectorAll('thead th')).toHaveLength(COLUMNS.length)
    expect(skeletonRowHeight(skeleton)).toBe(ROW_HEIGHT)

    rerender(<DataTable<Row> columns={COLUMNS} dataSource={ROWS} rowKey={rowKey} />)

    const table = container.querySelector('.ant-table') as HTMLElement
    expect(table).not.toBeNull()
    expect(table.querySelectorAll('thead th')).toHaveLength(COLUMNS.length)

    const [firstRow] = bodyRows(container)
    expect(firstRow.style.height).toBe(`${ROW_HEIGHT}px`)
    // 骨架行与数据行取同一个行高:加载完成时表头与行高不跳版
    expect(screen.getByTestId('data-table')).toBeTruthy()
  })

  it('加载骨架按 skeletonRows 渲染占位行,选择列也计入列数', () => {
    render(
      <DataTable<Row>
        columns={COLUMNS}
        dataSource={[]}
        rowKey={rowKey}
        loading
        skeletonRows={4}
        batchActions={[{ key: 'export', label: '导出', onClick: () => undefined }]}
      />,
    )

    const skeleton = screen.getByTestId('data-table-skeleton')
    // 2 个数据列 + 1 个选择列 = 3 列,4 行
    expect(skeleton.querySelectorAll('thead th')).toHaveLength(3)
    expect(skeleton.querySelectorAll('tbody tr')).toHaveLength(4)
  })
})

describe('DataTable 服务端排序(tasks 2.1 / design D2)', () => {
  it('点击表头只回传 (field, order),第三次取消透出 undefined,且不重排当前页', () => {
    const onSortChange = vi.fn<(field: string, order: DataTableSortOrder | undefined) => void>()
    const { container } = render(
      <DataTable<Row>
        columns={COLUMNS}
        dataSource={ROWS}
        rowKey={rowKey}
        onSortChange={onSortChange}
      />,
    )

    const header = (): HTMLElement => screen.getByRole('columnheader', { name: '金额' })
    fireEvent.click(header())
    fireEvent.click(header())
    fireEvent.click(header())

    expect(onSortChange).toHaveBeenNthCalledWith(1, 'amount', 'ascend')
    expect(onSortChange).toHaveBeenNthCalledWith(2, 'amount', 'descend')
    // antd 第三击取消排序:order 为 undefined,原样交给页面移除参数
    expect(onSortChange).toHaveBeenNthCalledWith(3, 'amount', undefined)

    // 只表态不实现:行序保持服务端给的样子(2.00 在前),不会只对当前页排序
    expect(bodyRows(container)[0].textContent).toContain('2.00')
  })
})
