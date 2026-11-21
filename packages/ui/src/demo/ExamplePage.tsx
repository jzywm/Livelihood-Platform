import { Table } from '../components/Table'
import type { TableColumn } from '../components/Table'
import { UiThemeProvider } from '../index'

export interface WorkOrderRow {
  id: string
  title: string
  status: string
}

const DEMO_ROWS: WorkOrderRow[] = [
  { id: 'G1-20260912-001', title: '薪资拖欠投诉', status: '待处理' },
  { id: 'G1-20260912-002', title: '价目表与实际不符', status: '处理中' },
  { id: 'G1-20260912-003', title: '证照到期提醒', status: '已办结' },
]

const COLUMNS: TableColumn<WorkOrderRow>[] = [
  { title: '工单号', dataIndex: 'id', key: 'id' },
  { title: '事项', dataIndex: 'title', key: 'title' },
  { title: '状态', dataIndex: 'status', key: 'status' },
]

export interface ExamplePageProps {
  /** 示例数据;传空数组即走空态分支(tasks 2.4 的两条验证路径) */
  rows?: WorkOrderRow[]
}

/**
 * 示例页(tasks 2.4 的验收载体):只经 @minsheng/ui 的组件与令牌渲染 —— 不直连 antd、不写色值字面量。
 * 颜色全部来自 `UiThemeProvider` 注入的 `antdTheme`,故改 tokens.ts 一处即全页同步(02:134)。
 * 不接进 apps/pc:apps/pc/src 属 tasks 3.x 的范围。
 */
export function ExamplePage({ rows = DEMO_ROWS }: ExamplePageProps) {
  return (
    <UiThemeProvider>
      <main>
        <h1>示例页 · 工单列表</h1>
        <p>本页经 packages/ui 的表格与空态渲染,令牌由 UiThemeProvider 单点注入。</p>
        <Table<WorkOrderRow>
          rowKey="id"
          columns={COLUMNS}
          dataSource={rows}
          emptyText="暂无工单,去发起投诉"
        />
      </main>
    </UiThemeProvider>
  )
}
