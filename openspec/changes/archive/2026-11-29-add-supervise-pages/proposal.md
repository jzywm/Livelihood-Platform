# Proposal

## Why

监管端 4 页（档案核验、资金审计与对账、信用总览、红黑榜查询）的接口全部就绪：`CRED-3` 核验列表已含 `certStatus` 与 `anomalyTags`（「证照临期」无需再改契约），`ACC-17/18` 对账完整，`CRED-12` 单主体可用，`CRED-14` 提供只读榜单。这是本轮**唯一能立刻真联调**的批次，当前 0 页交付。

## What Changes

- 实现 4 个页面：档案核验列表（筛选 + 抽屉看档案）、资金审计与对账（金额列 + 对账状态 + 导出）、信用总览（按页并发聚合 + 分数列）、红黑榜查询（复用只读榜单件）。
- 监管端守卫取 `REGULATOR`，并落实「可进页面但受限数据不整页拦截」的数据级越权分层。
- 全部走真实接口（ACC/CRED），不引入新的 mock 场景。

## Capabilities

### New Capabilities

- `supervise-console`: 监管端后台四个页面的行为契约（全量档案核验、资金审计与对账、信用总览、红黑榜查询）。

### Modified Capabilities

（无。）

## Impact

- 代码：`apps/pc/src/pages/`（4 个页面）、`apps/pc/src/features/supervise/`（扩展既有目录）、`routes/pages.ts`、导航分组。
- 依赖：`add-backoffice-data-table`（表格）、`refactor-pc-route-scope`（R-22 与导航、演示身份）。
- 接口缺口：`AC-2` 信用总览仍无聚合接口，按既定 C2 由前端分页并发聚合；`AC-3` 红黑榜无写接口，按既定 D1 降级为只读查询。