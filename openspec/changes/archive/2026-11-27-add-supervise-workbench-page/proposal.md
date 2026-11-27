# Proposal

## Why

PC 路由注册表把 R-01 `/supervise` 标为 `in-scope`（`routes/registry.ts:302`），登录落地规则也要求监管身份进入该路径，但 `routes/pages.ts` 里没有 `R-01` 的组件映射，于是监管身份登录后看到的是统一占位页（`R-01 监管工作台` + 里程碑说明），而不是工作台。四个子页（R-02 / R-04 / R-11 / R-22）已由 `add-supervise-pages` 交付，入口页反而空着，且当前没有任何变更认领该页本体。

## What Changes

- 新增 R-01 监管工作台概览页：四张入口卡分别对应 R-02 全量档案核验、R-04 信用总览、R-11 资金流水审计、R-22 红黑榜管理；每卡给出计数、口径说明与下钻链接。
- 计数一律取各落地页自身的端点与筛选参数（CRED-3 / CRED-2 / ACC-17 / CRED-14），不新增统计端点、不做本地估算。
- 单卡取数失败只降级该卡，其余卡照常渲染；四路均无权限时呈现页面级无权限结论与返回入口。
- 下钻链接携带筛选参数（`?certStatus=`、`?reconcileStatus=`），R-02 与 R-11 两个落地页补「地址栏参数 → 初始筛选」的读取，使卡片数字与落地结果一致。
- 页面保持只读：不提供处置、下发核查单、调整榜单等写操作入口（对齐 ADR-001「监管端只做看 + 核验」）。
- 在 `routes/pages.ts` 登记 `R-01` 映射；不改注册表条目（该条目已是 `in-scope`），不动路由树生成逻辑。

## Capabilities

### New Capabilities

- `supervise-workbench`: 监管工作台（R-01）的只读概览行为——四页入口卡的计数口径、单卡降级与重试、全无权限态、下钻时筛选条件的传递与落地，以及不承载写操作的边界。

### Modified Capabilities

（无）`.openspec.yaml` 未声明 `skip_specs`，本变更以新能力 `supervise-workbench` 承载全部行为增量；`platform-frontend-routing` 的既有要求（「监管身份登录落地监管工作台」）不变，本变更只是让它成立。

## Impact

- 新增：`apps/pc/src/pages/SuperviseWorkbenchPage.tsx`、`apps/pc/src/features/supervise/workbench/`（取数、卡片、四态）。
- 修改：`apps/pc/src/routes/pages.ts`（新增 `R-01` 映射）；`apps/pc/src/pages/SuperviseArchivesPage.tsx`（读 `?certStatus=` 作初始筛选）；`apps/pc/src/pages/SuperviseFundsPage.tsx`（读 `?reconcileStatus=` 作初始筛选）。
- 测试：`routes/pages.test.tsx`、`routes/acceptance.test.tsx`（`/supervise` 由占位改为页面本体）、两个落地页的筛选用例、新页面的四态与单卡降级用例。
- Mock：`apps/pc/src/mocks/handlers/cred.ts`、`acc.ts` 已有对应端点，本变更只需确认计数场景（`pageSize=1` 读 `total`）可被覆盖，不新增端点。
- 依赖：仅用既有契约 CRED-2 / CRED-3 / CRED-14 与 ACC-17，不新增服务、不改 `services/*/docs/openapi.yaml`。
- 文档：交付后回写 `docs/frontend/联调切换清单.md` 中与监管端页面本体相关的过期表述（具体条目由后续收口任务处理，避免与 `add-assistant-dock` 6.3 的助手行冲突）。