# Proposal

## Why

小程序端与 PC 端已累计确认 22 + 7 个页面级缺陷（`docs/qa/MP-缺陷台账.md`、`docs/qa/PC-缺陷台账.md`），但现有验证以逻辑单测为主——`06-巡页手册.md` 已明确「逻辑测试绿 ≠ 页面对」：单测替换了传输层，覆盖状态机与数据层，却不覆盖页面装配、入口参数、真实点击、页面栈与异步时序。这些缺陷仍是人工逐页巡出来后才补测，缺少在提交前自动发现「全部页面」问题的能力。更关键的是 BUG-019/020/021 三个高危缺陷同源（契约可空字段显式 `null`，视图 mapper 只判 `undefined` 致 `TypeError` 被吞、永久骨架），说明存在可归纳、可一次规则捕获多处的系统根因。因此需要在本次变更中把巡页手册的口头纪律变成一套分层自动检测与可验收报告，交由用户验收。

## What Changes

- 新增 L0 静态规则扫描（源码 + 契约，秒级，可入 CI）：把 `apps/miniprogram/docs/06-巡页手册.md` §3.1 必查清单落成可执行规则，至少覆盖可空字段 `x == null` 判定、入口参数 `buildPageUrl` 与 `params.ts` 必需 query 对齐、跳转 API `isTabRoute`→`switchTab` 否则 `navigateTo`、表单校验 `maxLength`/`pattern` 与 `maxlength` + 行内提示绑定、术语外泄（幂等键/口径/未联调/需真实后端/Σ 不出现在用户模板）、空态文案复用边界、时间统一 `formatDateTimeMinute`、固定底栏 `env(safe-area-inset-bottom)`、路由可达性。
- 新增 L1 契约驱动的页面状态矩阵（vitest，分钟级）：小程序 14 页 + PC 端 19 页 × `{loading, empty, error, forbidden, ready}` × 关键动作，用统一夹具 + 数据驱动场景表，统一断言「不抛异常 / 骨架退出 / 单一状态面板 / CTA 禁用 / 无内部术语」。
- 新增 L2 无头浏览器真实巡页（Playwright，H5 + 审计代理）：按页面内入口与 8 动作走查，采集 console error、重复请求、骨架不退出、横向溢出；以 fixture 模式隔离页面缺陷与后端 P-xx 缺口。
- 新增 L3 回归钉与验收报告：每个命中项落地 `it.fails` 回归钉 + 六字段缺陷台账草稿 + 按 F/C/B/I 分级的验收报告，供用户逐条验收。
- 明确检测边界：静态规则与无头巡页无法覆盖真机项（软键盘、地图图层、tabBar、安全区）与需人工裁定的 C 类口径分歧，报告中须标注「需真机补」并只报「两页口径不一致」而不自行裁决。

## Capabilities

### New Capabilities

- `frontend-page-bug-detection`: 前端页面级缺陷的自动检测能力——从静态规则扫描、契约驱动状态矩阵、无头真实巡页到回归钉与分级验收报告，覆盖小程序与 PC 两端全部页面，使页面级缺陷在提交前可被系统发现并汇总验收。

### Modified Capabilities

（无：本次只新增检测能力，不改变既有能力的对外行为要求。）

## Impact

- 受影响代码：`apps/miniprogram/src/**`（页面、视图 mapper、参数解析、路由跳转）、`apps/web-pc/src/**`（PC 端页面）、`apps/miniprogram/docs/06-巡页手册.md` 与 `apps/miniprogram/docs/MP-缺陷台账.md`、`docs/qa/PC-缺陷台账.md`（规则来源与报告落点）。
- 新增依赖：测试侧引入 Playwright（仅用于 L2 无头巡页，H5 + `VITE_MP_AUDIT_PROXY` 审计代理）；L0/L1 复用现有 vitest + jsdom + @vue/test-utils 栈，不新增其他测试框架。
- 受影响脚本与门禁：新增静态扫描脚本与汇总命令，接入既有 pre-commit / CI 检查步骤，不新增重复流水线阶段。
- 产物：`docs/qa/` 下按 F/C/B/I 分级的页面缺陷验收报告与六字段台账草稿。
- 注意：L0 静态规则须与既有 `contract-conformance` 能力的契约漂移门禁保持边界——本能力只检「页面渲染/状态/跳转/文案」缺陷，不重复校验契约-文档一致性。
