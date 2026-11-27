# Proposal

## Why

13 个后台页面里 9 个是表格或表单（档案核验、资金审计、信用总览、商品库存、订单处理、秒杀配置、红黑榜查询…）。当前 `Table` 只是 antd 的全量透传，金额列工厂与批量动作条从未被使用，`Pagination` 同样是全量透传。若继续这样，13 页会把 antd 的列语义与客户端排序散落到各处；而这些表格全是服务端分页，一旦页面写 antd 的客户端 `sorter`，排序只会排当前 20 条。

## What Changes

- 新增窄列类型 `DataColumn<T>` 与 5 个列工厂（文本 / 状态 / 日期 / 金额 / 操作列）。
- 新增 `DataTable` 组合件：工具栏、批量选择、表格、分页、空态、加载骨架、行点击出抽屉。
- 新增 `Form` 封装：受控、错误与提交态统一，写操作强制带幂等键。
- 收窄 `Pagination` 的透传面（当前是 `AntdPaginationProps` 全量透传）。
- **BREAKING** `createAmountColumn` 改为产出 `DataColumn`（仓库内 0 处使用，无业务影响）。

## Capabilities

### New Capabilities

- `platform-frontend-data-table`: 后台数据表格的列描述、组合结构与分页/批量/空态/抽屉的呈现契约。

### Modified Capabilities

（无。）

## Impact

- 代码：`packages/ui/src/components/` 的 `Table.tsx`、`amountColumn.tsx`、`Pagination.tsx`，新增 `DataTable.tsx`、`columns.tsx`、`Form.tsx`；`packages/ui/src/index.tsx` 导出面。
- 调用点：`apps/pc` 现有 `Table`（1 处）、`Pagination`（2 处）需适配新签名。
- 测试：新增列工厂与 DataTable 用例；`components.test.tsx`（16 例）中 Table/Pagination 相关断言需更新。
- 不在本变更内：任何业务页面（见 `add-manage-backoffice-pages` / `add-supervise-pages`）。