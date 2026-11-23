import { theme } from 'antd'
import type { Key, MouseEvent, ReactNode } from 'react'
import { useRef, useState } from 'react'
import { designTokens } from '../tokens/tokens'
import { BatchActionBar } from './BatchActionBar'
import type { BatchAction } from './BatchActionBar'
import { toAntdColumns } from './columns'
import type { DataColumn } from './columns'
import { Drawer } from './Drawer'
import { Skeleton } from './Skeleton'
import { Table } from './Table'
import type { TableProps } from './Table'

/**
 * 后台数据表格组合件(openspec 变更 add-backoffice-data-table · tasks 2.1~2.4)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:`toolbar` / `pager` / `empty` 三个槽位的节点原样渲染(empty 交给 `Table` 的
 *   `emptyText`,只在空数据时由底层表格呈现),`detail` / `detailTitle` 的返回值原样进抽屉;
 *   列语义只经 `DataColumn` 声明,由 G1 的 `toAntdColumns` 映射,本件不重写列映射。
 * - 收窄:
 *   1. 排序只表态(design.md D2):`sortable` 列仅让表头可点,点击后经 `onSortChange(field, order)`
 *      把字段与方向交给调用方并入服务端参数;本件不传比较函数,也不会对当前页重排。
 *      antd 第三次点击给出的 `order === undefined`(取消排序)原样透出,由页面移除参数。
 *   2. 不包四态(design.md D3):本件只接 `loading`,渲染与最终表格同列、同高的骨架;
 *      错误态 / 空态容器仍由页面用 `DataStateBoundary` 包在最外层,本件不内置第二层四态容器。
 *   3. 槽位缺省即不渲染:toolbar / pager / empty / batchActions / detail 任一未提供时不挂载
 *      对应节点(不是渲染后隐藏),因此不占高度、不留空白。
 *   4. 批量选择是本件的视图内状态:传了 `batchActions` 才出现选择列;未选中时批量条整条不渲染,
 *      选中后由 `BatchActionBar` 显示选中数并把选中键交给动作回调。
 *   5. 行点击出抽屉(design.md D4):只有给了 `detail` 才响应行点击;行内操作按钮、链接、
 *      输入控件等交互元素命中 `INTERACTIVE_SELECTOR` 时不冒泡触发行点击。
 *   6. 行高由本件单点给出:数据行与骨架行都按 `designTokens.lineHeight.body` +
 *      antd 单元格上下内边距 + 行底分隔线计算,加载切换到数据时表头与行高不跳动。
 *      骨架行数不在此自拟,`skeletonRows` 缺省交给 `Skeleton` 的既有缺省(3 行);
 *      页面需要与每页条数对齐时显式传入。
 * - 断言:`DataTable.test.tsx` 覆盖「五个槽位」「缺省槽位不占位」「批量条随选中出现」
 *   「行点击出抽屉且行内按钮不冒泡」「骨架与最终表格同列同高」「服务端排序只透出参数」。
 */

/** 排序方向:与 antd 的 `ascend` / `descend` 同义;`undefined` 表示取消排序(第三次点击) */
export type DataTableSortOrder = 'ascend' | 'descend'

/**
 * 行点击的「交互元素」判据:命中这些节点的点击属于控件自身行为,MUST NOT 再打开详情抽屉。
 * 以语义角色与原生控件为主,不依赖 antd 的样式类名;调用方自绘的非原生控件补 `role` 即可。
 */
const INTERACTIVE_SELECTOR = [
  'button',
  'a',
  'input',
  'select',
  'textarea',
  'label',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="switch"]',
].join(', ')

/** 骨架行底分隔线的宽度:Skeleton 表格形态盒模型的一部分(RankingsList 文件头同款口径) */
const SKELETON_ROW_BORDER = 1

/** 缺省结构定位标识;派生节点统一以 `${testId}-<槽位>` 命名,便于逐槽断言 */
const DEFAULT_TEST_ID = 'data-table'

export interface DataTableProps<RecordType> {
  /** 列语义:只声明 DataColumn,不接触底层表格库(design.md D1) */
  columns: readonly DataColumn<RecordType>[]
  /** 当前页数据(服务端分页:本件不切片、不排序) */
  dataSource: readonly RecordType[]
  /** 行稳定键:字符串字段名或取值函数 */
  rowKey: string | ((record: RecordType) => string)
  /** 加载态:只驱动同构骨架,不承载错误/空态语义(design.md D3) */
  loading?: boolean
  /** 骨架占位行数;缺省交给 Skeleton 的既有缺省(3 行),页面按每页条数对齐时显式传入 */
  skeletonRows?: number
  /** 工具栏槽位:筛选、新建等;未提供时不渲染、不占位 */
  toolbar?: ReactNode
  /** 分页槽位:由页面接既有 Pagination(页码来自地址栏);未提供时不渲染、不占位 */
  pager?: ReactNode
  /** 空态引导槽位:空态说明 + 引导动作;未提供时不渲染本件的空态节点 */
  empty?: ReactNode
  /** 批量动作:传了才出现选择列;未选中时批量条整条不渲染 */
  batchActions?: readonly BatchAction[]
  /**
   * 排序表态:可排序列点击表头后回传 `(field, order)`。
   * `field` 为列键;`order` 为 `ascend` / `descend`,第三次点击取消排序时为 `undefined`。
   */
  onSortChange?: (field: string, order: DataTableSortOrder | undefined) => void
  /** 详情内容渲染函数:提供后才响应行点击并挂载抽屉(design.md D4) */
  detail?: (record: RecordType) => ReactNode
  /** 详情抽屉标题:按当前行取值;未提供时标题留空(文案由调用方决定) */
  detailTitle?: (record: RecordType) => ReactNode
  /** 结构定位标识,缺省 `data-table`;派生节点为 `${testId}-toolbar` 等 */
  testId?: string
}

/** 槽位是否有内容:undefined / null 都视为「未提供」,不渲染占位容器 */
function hasSlot(node: ReactNode): boolean {
  return node !== undefined && node !== null
}

export function DataTable<RecordType>({
  columns,
  dataSource,
  rowKey,
  loading = false,
  skeletonRows,
  toolbar,
  pager,
  empty,
  batchActions,
  onSortChange,
  detail,
  detailTitle,
  testId = DEFAULT_TEST_ID,
}: DataTableProps<RecordType>) {
  const { token } = theme.useToken()
  const [selectedRowKeys, setSelectedRowKeys] = useState<readonly Key[]>([])
  const [activeRecord, setActiveRecord] = useState<RecordType | null>(null)
  /**
   * 最近一次排序列键:antd 在第三次点击取消排序时把 sorter 的 field / columnKey 一并清空,
   * 只留 `order: undefined`。若不在本件记住上一次的列键,页面就收不到「取消排序」这条信息,
   * 地址栏里的排序参数会被静默保留(D2 要求原样透出由页面移除)。
   */
  const lastSortFieldRef = useRef<string | undefined>(undefined)

  /**
   * 行高单点:标题与单元格都按「正文行高 + antd 单元格上下内边距 + 行底分隔线」计算。
   * 骨架的占位条高度由同一个值反推,故加载态与数据态的表头行、数据行同高(2.4)。
   */
  const rowHeight =
    Number.parseInt(designTokens.lineHeight.body, 10) + token.padding * 2 + SKELETON_ROW_BORDER
  const skeletonBarHeight = rowHeight - token.paddingSM * 2 - SKELETON_ROW_BORDER

  // 列映射只走 G1 的 toAntdColumns:本件不出现第二套列映射(D1、D2)
  const antdColumns = toAntdColumns(columns)

  // 批量选择:有动作才给选择列;空动作列表等同于没有批量能力,不留一列无意义的复选框
  const activeBatchActions =
    batchActions !== undefined && batchActions.length > 0 ? batchActions : undefined
  const rowSelection: TableProps<RecordType>['rowSelection'] =
    activeBatchActions === undefined
      ? undefined
      : {
          selectedRowKeys: [...selectedRowKeys],
          onChange: (keys) => setSelectedRowKeys(keys),
        }

  const selectedKeys = selectedRowKeys.map((key) => String(key))
  // 未选中不渲染批量条;加载态不呈现上一轮残留的选中动作
  const showBatchBar = activeBatchActions !== undefined && selectedKeys.length > 0 && !loading

  // 加载态的选择列也必须占位,否则骨架与数据态的列数不一致(2.4)
  const skeletonColumns = columns.length + (rowSelection === undefined ? 0 : 1)

  /**
   * 行点击 → 抽屉。行内交互元素(操作按钮/链接/复选框等)自己处理点击,不冒泡出详情。
   */
  const handleRowClick = (record: RecordType) => (event: MouseEvent<HTMLElement>) => {
    if (detail === undefined) return
    const target = event.target as HTMLElement | null
    if (target !== null && target.closest(INTERACTIVE_SELECTOR) !== null) return
    setActiveRecord(record)
  }

  /** 排序只透传参数:本件不给列比较函数,故不会退化成「只排当前页」(D2) */
  const handleTableChange: NonNullable<TableProps<RecordType>['onChange']> = (
    _pagination,
    _filters,
    sorter,
  ) => {
    if (onSortChange === undefined) return
    // 本件未开启多列排序,antd 只会给单个 sorter;数组形态仅作类型兜底
    const single = Array.isArray(sorter) ? sorter[0] : sorter
    const rawField = single?.field ?? single?.columnKey
    const field = typeof rawField === 'string' ? rawField : undefined
    if (field !== undefined) {
      lastSortFieldRef.current = field
    }
    // 取消排序时 field 被 antd 清空,回落到最近一次排序列;仍无字段则不是排序事件,不回调
    const sortField = field ?? lastSortFieldRef.current
    if (sortField === undefined) return
    // 第三次点击 antd 给 order === undefined:原样透出,由页面移除排序参数
    onSortChange(sortField, single?.order ?? undefined)
  }

  return (
    <div data-testid={testId}>
      {hasSlot(toolbar) ? (
        // 工具栏内建横排(父 agent 2026-11-22 裁决):13 页都要「筛选 + 动作」同排,
        // 不内建就是 13 份重复;只给排布,不额外加内边距、不设最小高度。
        <div
          data-testid={`${testId}-toolbar`}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: designTokens.space['4'],
          }}
        >
          {toolbar}
        </div>
      ) : null}

      {showBatchBar && activeBatchActions !== undefined ? (
        <BatchActionBar
          selectedCount={selectedKeys.length}
          actions={activeBatchActions}
          selectedKeys={selectedKeys}
        />
      ) : null}

      {loading ? (
        <div
          data-testid={`${testId}-loading`}
          data-row-height={String(rowHeight)}
          // 骨架本身已由 Skeleton 的 role=status 播报加载中,这里不再叠第二层状态语义
        >
          <Skeleton
            rows={skeletonRows}
            columns={skeletonColumns}
            height={skeletonBarHeight}
            header
            label="表格加载中"
            testId={`${testId}-skeleton`}
          />
        </div>
      ) : (
        <Table<RecordType>
          rowKey={rowKey}
          columns={antdColumns}
          dataSource={dataSource}
          pagination={false}
          rowSelection={rowSelection}
          onChange={handleTableChange}
          emptyText={
            hasSlot(empty) ? <div data-testid={`${testId}-empty`}>{empty}</div> : undefined
          }
          onRow={(record) => ({
            onClick: handleRowClick(record),
            // 数据行与骨架行同高:加载切换到数据时表格不跳版(2.4)
            style: { height: rowHeight, cursor: detail === undefined ? undefined : 'pointer' },
          })}
        />
      )}

      {hasSlot(pager) ? <div data-testid={`${testId}-pager`}>{pager}</div> : null}

      {detail === undefined ? null : (
        <Drawer
          open={activeRecord !== null}
          onClose={() => setActiveRecord(null)}
          title={activeRecord === null ? undefined : detailTitle?.(activeRecord)}
          testId={`${testId}-detail`}
        >
          {activeRecord === null ? null : detail(activeRecord)}
        </Drawer>
      )}
    </div>
  )
}
