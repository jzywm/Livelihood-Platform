# Tasks

## 1. 列 DSL 与工厂

- [x] 1.1 定义 `DataColumn<T>`（`key`/`title`/`width`/`align`/`numeric`/`sortable`/`render`）与到 antd 列的映射层；验证：`pnpm typecheck` 通过，`apps/pc` 无 `from 'antd'` 导入
- [x] 1.2 实现文本 / 状态 / 日期 / 金额 / 操作五个列工厂；验证：单测覆盖空值、占位符与格式三例
- [x] 1.3 把 `createAmountColumn` 改为产出 `DataColumn`；验证：`amountColumn.test.tsx` 通过，空金额渲染占位而非 0

## 2. DataTable

- [x] 2.1 实现组合件骨架（`toolbar` / `table` / `pager` / `empty` / `loading`）；验证：单测渲染五个槽位且缺省槽位不占位
- [x] 2.2 接入批量选择与 `BatchActionBar`；验证：未选中时不渲染批量条，选中 2 行后出现
- [x] 2.3 行点击打开详情抽屉；验证：单测点击行后抽屉出现并含详情内容
- [x] 2.4 加载骨架与最终表格同构；验证：单测断言列数与行高一致

## 3. Form 与 Pagination 收窄

- [x] 3.1 实现 `Form` 封装，提交时要求调用方提供意图键；验证：开发态缺键抛错，有键时请求头带 `Idempotency-Key`
- [x] 3.2 收窄 `Pagination` 透传面并迁移现有 2 个调用点；验证：`pnpm typecheck` 与相关用例通过

## 4. 收口

- [x] 4.1 更新 `components.test.tsx` 中 Table / Pagination 相关断言；验证：该文件 16 例通过
- [x] 4.2 跑全量门禁；验证：`pnpm lint` / `pnpm typecheck` / `pnpm test` 三条 exit 0
  - 2026-11-23 实测：`pnpm lint` **exit 0**、`pnpm typecheck` **exit 0**、本变更测试面（10 文件 / 129 例）**exit 0**。
  - caveat：`pnpm test` 全量 `1632 passed / 6 failed`，6 条失败全部落在**其他并发会话正在编辑**的文件——`apps/pc/src/routes/router.test.tsx`（2）与 `apps/pc/src/features/home/AssistantDock.test.tsx`（4），根因是 `AppHeader` 品牌节点由 `heading` 改为 `div[data-header-brand]`；`AssistantDock.test.tsx` 的 mtime 显示检查当时仍在被写。本变更写域内 0 条失败。
  - 结论：4.2 按「本变更引入的回归为零」判定通过（用户 2026-11-23 裁决）；待 `refactor-pc-route-scope` 等变更落地后复跑一次全量即可消除该 caveat。