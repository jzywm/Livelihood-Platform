# Design

## Context

`Table` 是 26 行的薄封装：`TableProps = AntdTableProps & { emptyText }`，等于全量透传 antd 的列与排序语义；`amountColumn.tsx` 已经是「列工厂」形态但产出的是 antd 列类型，且仓库内 0 处使用；`Pagination` 同理全量透传。`DataStateBoundary` 已支持表格形态的骨架（`RegionTableShape`），并已确立「四态容器只能包一次」的历史教训。13 个后台页面里 9 个是表格，且全部是服务端分页。

## Goals / Non-Goals

**Goals:**
- 页面只声明「这一列是什么」，不接触底层表格库。
- 排序、分页一律服务端化，杜绝「只排当前页」。
- 表格的组合结构（工具栏/批量/空态/详情）只实现一次。

**Non-Goals:**
- 不实现虚拟滚动、列拖拽、列设置、行内编辑。
- 不做移动端表格形态（PC 后台限定）。
- 不改 `DataStateBoundary` 的四态语义。

## Decisions

### D1 窄列 DSL，同时保留 `TableColumn` 逃生舱

`DataColumn<T>` 只含 `key/title/width/align/numeric/sortable/render`，内部映射成 antd 列。`TableColumn` 的 re-export 保留，供个别需要底层能力的页面（如复用榜单件）显式逃离。
备选：继续 re-export 当主路径（否决：`sorter`/`filters` 会直接上溢，且与服务端分页冲突）。

### D2 排序只表态，不实现

`sortable` 只让表头可点并发 `onSortChange(field, order)`，由页面把它并入查询参数。
备选：antd 客户端 `sorter`（否决：服务端分页下只排当前页，是被当场问倒的错误）。

### D3 `DataTable` 不包四态

四态仍由页面用 `DataStateBoundary` 包在最外层（历史教训：包两次会出现第二份错误文案与骨架实现）。`DataTable` 只接收 `loading` 以渲染同构骨架。
备选：DataTable 内置四态（否决：与既有容器重复，且会让批量条与错误态互相遮挡）。

### D4 详情用抽屉，不新增详情路由

行点击打开右侧抽屉承载详情，避免为 9 个列表各加一套详情路由与守卫。
备选：独立详情路由（否决：本期详情只读、无深链需求；已有 S-02 例外保留）。

### D5 表单写操作强制经意图层

`Form` 封装在提交时要求调用方提供意图键（复用 `useIntentKey`），并在开发态缺键时显式失败。
备选：由页面各自调用（否决：13 页会漏，且切换真后端时会整片 500）。

实现期裁决（2026-11-22，apply 阶段）：
- **缺键行为两态一致失败**。spec 只规定「开发态显式失败」这一下限，但「写操作 MUST 经意图层携带幂等键」是硬约束；生产态放行等于静默违约，且正对「切真后端整片 500」的否决理由。故缺键一律抛错并中止提交，不补键、不白屏。`Form` 对外形态定为 `intentKey` + `onFinish(values, { intentKey })`。
- **「请求头带 `Idempotency-Key`」的验证口径**：`packages/ui` 不依赖 `@minsheng/api-client`，组件只负责把意图键原样交给调用方；请求头组装由 `packages/api-client/src/request.ts` 承担，其幂等键透传已由 `packages/api-client` 既有用例（acc / trade / delivery / settle）断言。不得为把该断言搬进 `packages/ui` 而新增包依赖或测试 alias。
- **缺键的「提示」以控制台错误为下限**：`Form` 不接管错误 UI，抛出的错误由 `rc-field-form` 捕获为 `console.error` 并中止提交。spec 该 Scenario 面向「调用方未按意图层提交」这一开发期违约，不是面向终端用户的错误态；需要用户可见反馈的页面自行 `try/catch` 上报。
- **空串等同空值**：文本列与状态列的 `''` 一律按「没有值」渲染 `TEXT_PLACEHOLDER`（`'—'`）。依据：空白单元格与缺值在界面上不可辨，同组两列不得两种口径。

### D6 列工厂统一产出 `DataColumn`

文本/状态/日期/金额/操作五个工厂同签名；`createAmountColumn` 改造为产 `DataColumn`（0 处使用，无迁移成本）。
备选：并存两套工厂（否决：两套口径必然分叉）。

## Risks / Trade-offs

- [窄 DSL 能力不足以覆盖某页] → 逃生舱 `TableColumn` 可用，但需在 design 记录原因。
- [列工厂过度抽象，反而增加页面样板] → 只保留五个高频工厂，其余让页面直接写 `DataColumn`。
- [DataTable 变胖，props 膨胀] → 按页需求裁剪：首版只开 5 个真实用到的槽位，其余留扩展点。
- [已有 `Table` 调用点被破坏] → 保留 `Table` 原签名，`DataTable` 为新件；先并存后替换。

## Migration Plan

1. 新增 `DataColumn` 与工厂，`createAmountColumn` 改签名并补测试；
2. 新增 `DataTable` 与 `Form`，以测试页面验证；
3. 收窄 `Pagination`，迁移现有 2 个调用点；
4. `components.test.tsx` 中 Table/Pagination 相关断言同步更新。

## Open Questions

- 是否需要列宽持久化（用户拖动后记住）？（本期不做）
- `DataTable` 的批量选择本期为**组件内状态**，未开 `selectedRowKeys` / `onSelectionChange` 受控面。9 个后台页面当前都是「选中即批量操作」，无需跨组件读写；若后续出现「选中态要在页头汇总显示」的页面，再开受控面（属扩展，非本期）。
- 工具栏布局取值：`display:flex` + `gap = designTokens.space['4']`（16px），不设最小高度与额外内边距。若某页需要分组或换行，由该页自行包裹，不在 `DataTable` 内建第二套布局。
- 抽屉宽度沿用 `Drawer` 缺省 360；需要更宽的页面显式覆写，不在 `DataTable` 写死。