import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
  Empty,
  Form,
  Modal,
  Pagination,
  Spin,
  Table,
  UiThemeProvider,
  antdTheme,
  designTokens,
  toAntdColumns,
} from '../index'
import type { TableColumn, TableProps } from '../index'

afterEach(cleanup)

interface Row {
  id: string
}

const COLUMNS: TableColumn<Row>[] = [{ title: '工单号', dataIndex: 'id', key: 'id' }]
const ROWS: Row[] = [{ id: 'A-001' }, { id: 'A-002' }]

describe('设计令牌与 ConfigProvider 映射', () => {
  it('语义令牌与 antdTheme.token 一一对应(02:134 单一注入点)', () => {
    expect(antdTheme.token?.colorPrimary).toBe(designTokens.color.primary)
    expect(antdTheme.token?.colorSuccess).toBe(designTokens.color.success)
    expect(antdTheme.token?.colorWarning).toBe(designTokens.color.warning)
    expect(antdTheme.token?.colorError).toBe(designTokens.color.error)
    expect(antdTheme.token?.colorBgLayout).toBe(designTokens.color.bgPage)
    expect(antdTheme.token?.borderRadius).toBe(Number.parseInt(designTokens.radius.md, 10))
    expect(antdTheme.token?.fontSize).toBe(Number.parseInt(designTokens.fontSize.md, 10))
    // 字体族与行高也必须同步注入 antd(D5):只加令牌不改主题,Table/Form 仍会用系统字体。
    // 行高断言**钉住规范绝对值**(UI设计规范.md:139-140 的 14/22、13/20、16/24),
    // 期望 22 / 20 / 24 是规范里的数字,不从实现公式反推 —— 反推会让「注入等于没改」也通过,
    // 因为 22/14 ≈ 1.5714 恰等于 antd 的默认 seed 倍数。
    const pxOf = (value: string): number => Number.parseInt(value, 10)
    const lineHeight = antdTheme.token?.lineHeight ?? Number.NaN
    const lineHeightSM = antdTheme.token?.lineHeightSM ?? Number.NaN
    const lineHeightLG = antdTheme.token?.lineHeightLG ?? Number.NaN
    expect(antdTheme.token?.fontFamily).toBe(designTokens.fontFamily.sans)
    expect(Math.round(pxOf(designTokens.fontSize.md) * lineHeight)).toBe(22)
    expect(Math.round(pxOf(designTokens.fontSize.sm) * lineHeightSM)).toBe(20)
    // 反证「注入不是空操作」只对 SM 档成立:antd 默认 SM 倍数是 20/12 ≈ 1.6667(默认 fontSizeSM=12
    // 时得 20),本文件把 fontSizeSM 改成 13,不注入就会得 13 × 1.6667 ≈ 21.67,注入 20/13 ≈ 1.5385
    // 才回到规范的 20 —— 故 SM 必与 lineHeight 不同值,这才是有区分力的证据。
    expect(lineHeightSM).not.toBe(lineHeight)
    // LG 不作「注入生效」的证据:24/16 = 1.5 与 antd 默认 lineHeightLG 逐位相同(默认 16 × 1.5 也是
    // 24),换掉它结果不变;故这里只钉住它的换算结果 = 规范的 24,不拿它当反证。
    expect(Math.round(pxOf(designTokens.fontSize.lg) * lineHeightLG)).toBe(24)
  })

  it('令牌组齐备且集中在 designTokens 一处', () => {
    expect(Object.keys(designTokens.color)).toHaveLength(23)
    expect(Object.keys(designTokens.fontSize)).toHaveLength(9)
    expect(Object.keys(designTokens.space)).toHaveLength(9)
    // 圆角按语义分档(D4):数量断言在别组增档时会误报,故钉住具体键(含规范 §4.1 的 tag/overlay)
    for (const key of ['sm', 'md', 'lg', 'full', 'tag', 'overlay'] as const) {
      expect(Object.keys(designTokens.radius)).toContain(key)
    }
    expect(designTokens.radius.tag).toBe('6px')
    expect(designTokens.radius.overlay).toBe('16px')
  })

  it('UiThemeProvider 渲染子节点', () => {
    render(
      <UiThemeProvider>
        <p>主题注入点</p>
      </UiThemeProvider>,
    )

    expect(screen.getByText('主题注入点')).toBeTruthy()
  })
})

describe('Table', () => {
  // 任务 4.1 更新:新页面经窄列 DSL(`DataColumn` + `toAntdColumns`)描述列,可排序列只让表头可点,
  // 排序参数进 `onChange` 交由服务端并入查询参数(design.md D2);本件不对当前页重排。
  it('有数据时渲染表头与数据行,可排序列只表态不重排当前页', () => {
    const onChange = vi.fn<NonNullable<TableProps<Row>['onChange']>>()
    const columns: TableColumn<Row>[] = toAntdColumns<Row>([
      { key: 'id', title: '工单号', sortable: true, render: (row) => row.id },
    ])

    const { container } = render(
      <Table<Row> rowKey="id" columns={columns} dataSource={ROWS} onChange={onChange} />,
    )

    expect(screen.getByRole('columnheader', { name: '工单号' })).toBeTruthy()
    expect(screen.getByText('A-001')).toBeTruthy()
    expect(screen.getByText('A-002')).toBeTruthy()

    // antd 会额外渲染一行 aria-hidden 的测量行,行断言限定在可见数据行内
    const dataRows = (): HTMLTableRowElement[] =>
      Array.from(container.querySelectorAll<HTMLTableRowElement>('.ant-table-tbody > tr')).filter(
        (row) => row.getAttribute('aria-hidden') !== 'true',
      )
    expect(dataRows()).toHaveLength(2)

    // 点表头:只把排序意图交给底层表格的 onChange(field = 列键、order = ascend);
    // 行序仍是服务端给的 A-001 → A-002,不存在「只排当前页」的客户端比较
    fireEvent.click(screen.getByRole('columnheader', { name: '工单号' }))
    const [, , sorter] = onChange.mock.calls[0]
    expect(sorter).toMatchObject({ field: 'id', order: 'ascend' })
    expect(dataRows()[0].textContent).toContain('A-001')
  })

  it('无数据时渲染本包缺省空态(说明成因的结构由 Empty 提供)', () => {
    const { container } = render(<Table rowKey="id" columns={COLUMNS} dataSource={[]} />)

    expect(screen.getByText('暂无数据')).toBeTruthy()
    // 空态是本包 Empty(带说明容器)而不是裸文案;占位行存在而数据行为 0
    expect(container.querySelector('.ant-empty')).not.toBeNull()
    expect(container.querySelector('.ant-table-placeholder')).not.toBeNull()
    expect(container.querySelectorAll('.ant-table-tbody > tr.ant-table-row')).toHaveLength(0)
  })

  it('emptyText 覆盖缺省空态,并可承接引导动作', () => {
    render(
      <Table
        rowKey="id"
        columns={COLUMNS}
        dataSource={[]}
        emptyText={
          <Empty
            description="暂无工单,去发起投诉"
            action={<a href="/complaint/new">去发起投诉</a>}
          />
        }
      />,
    )

    expect(screen.getByText('暂无工单,去发起投诉')).toBeTruthy()
    expect(screen.getByRole('link', { name: '去发起投诉' })).toBeTruthy()
    expect(screen.queryByText('暂无数据')).toBeNull()
  })
})

describe('Empty', () => {
  it('缺省说明为「暂无数据」', () => {
    render(<Empty />)

    expect(screen.getByText('暂无数据')).toBeTruthy()
  })

  it('自定义说明与引导动作同时可渲染', () => {
    render(<Empty description="暂无投诉记录" action={<a href="/complaint/new">去提交</a>} />)

    expect(screen.getByText('暂无投诉记录')).toBeTruthy()
    expect(screen.getByRole('link', { name: '去提交' })).toBeTruthy()
  })
})

describe('Spin', () => {
  it('无子元素时给 role=status 与缺省文案', () => {
    render(<Spin />)

    expect(screen.getByRole('status').textContent).toContain('加载中')
  })

  it('包裹子元素时按嵌套态渲染并采用自定义 tip', () => {
    render(
      <Spin tip="加载工单中">
        <p>正在加载的表格</p>
      </Spin>,
    )

    expect(screen.getByText('正在加载的表格')).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('Pagination', () => {
  // 任务 3.2 收窄后 `current` / `pageSize` / `total` 是必填的受控参数(服务端分页:
  // 页码与页大小来自地址栏),故这里显式给出;透传面与回调行为见 Pagination.test.tsx。
  it('缺省展示「共 N 条」,页数只由服务端 total 与 pageSize 算出', () => {
    render(<Pagination current={1} pageSize={10} total={45} onChange={() => undefined} />)

    expect(screen.getByText('共 45 条')).toBeTruthy()
    // 45 条 / 每页 10 条 = 5 页:页数只认服务端总数,组件自身不切片
    expect(screen.getByTitle('5')).toBeTruthy()
    expect(screen.queryByTitle('6')).toBeNull()
  })

  it('当前页落到激活项:current=3 时激活项文本为 3', () => {
    // 页码是受控参数(来自地址栏):组件必须把 current 原样呈现为激活项,
    // 而不是自己记一个内部当前页——否则刷新后会出现「地址栏第 3 页、激活项第 1 页」。
    render(<Pagination current={3} pageSize={10} total={45} onChange={() => undefined} />)

    const active = document.querySelector('.ant-pagination-item-active')
    expect(active?.textContent).toBe('3')
  })

  it('showTotal 可覆盖缺省统计文案', () => {
    render(
      <Pagination
        current={1}
        pageSize={10}
        total={12}
        onChange={() => undefined}
        showTotal={(total) => `合计 ${total} 项`}
      />,
    )

    expect(screen.getByText('合计 12 项')).toBeTruthy()
    expect(screen.queryByText('共 12 条')).toBeNull()
  })
})

describe('Modal', () => {
  it('open 时渲染标题、影响说明与缺省按钮文案', () => {
    render(
      <Modal open title="发起代付">
        确认后立即出款,不可撤销
      </Modal>,
    )

    expect(screen.getByText('发起代付')).toBeTruthy()
    expect(screen.getByText('确认后立即出款,不可撤销')).toBeTruthy()
    expect(screen.getByRole('button', { name: /确\s*定/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /取\s*消/ })).toBeTruthy()
  })

  it('okText / cancelText 可覆盖', () => {
    render(
      <Modal open title="删除价目" okText="删除" cancelText="再想想">
        删除后不可恢复
      </Modal>,
    )

    // antd 会在两个汉字之间插入空格,故用正则匹配可访问名称
    expect(screen.getByRole('button', { name: /删\s*除/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: '再想想' })).toBeTruthy()
  })
})

describe('Form', () => {
  it('渲染标签与带初值的控件', () => {
    render(
      <Form initialValues={{ phone: '13800000000' }}>
        <Form.Item name="phone" label="手机号">
          <input aria-label="手机号" />
        </Form.Item>
      </Form>,
    )

    const input = screen.getByLabelText('手机号') as HTMLInputElement
    expect(input.value).toBe('13800000000')
  })

  it('layout 可覆盖为 inline', () => {
    const { container } = render(
      <Form layout="inline">
        <Form.Item name="keyword" label="关键词">
          <input aria-label="关键词" />
        </Form.Item>
      </Form>,
    )

    expect(container.querySelector('.ant-form-inline')).toBeTruthy()
  })
})
