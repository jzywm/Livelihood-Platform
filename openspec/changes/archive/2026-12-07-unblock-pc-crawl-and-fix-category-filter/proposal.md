# Proposal

## Why

2026-12-05 的 PC 巡页（`docs/qa/PC-缺陷台账.md`）确认了两类必须一起收的问题：

1. **用户可见**：找好店的「品类」是自由文本框、服务端按 `category = ?` 等值过滤，输入「餐」直接得到「这个品类暂时还没有商户」的假空态（BUG-02）。旧实现刻意不造枚举下拉（`ShopsFilterBar` 文件头写明 MUST NOT），但「自由文本 + 等值匹配」这个组合本身就是缺陷来源。
2. **巡检受阻**：登录 mock 把 `role` 写死 `CONSUMER`，演示身份只有浏览器控制台入口，导致经营端 6 页、监管端 5 页在浏览器里根本到不了（BUG-06）；同时 `/acc/me` 未进 MSW，无网关时首页账号区降级并伴随 500 噪音（BUG-05）。

不修第 2 条，下一轮巡页仍然只有消费端 6 页可看；不修第 1 条，用户最常用的筛选会持续给出错误结论。两件事都只动前端与 mock，不改契约与后端，适合合成一个变更一次收口。

## What Changes

- **品类筛选改枚举下拉**：在 `@minsheng/shared` 登记一份品类字典（本期为 CRED 现有品类快照），找好店的品类控件由 `text` 改为 `select`（含「全部」），并把「品类必须是既有枚举」写进页面与测试；空态文案与筛选语义随之对齐。
- **mock 通道补角色切换**：`/acc/auth/login` 按手机号映射角色（`CONSUMER` / `MERCHANT` / `REGULATOR` 三个号段），登录结果记住本次会话角色；`GET /acc/me` 由 MSW 承接，返回契约声明的七个字段（**不含** `merchantId`，P-58 未定档前不造字段）。
- **巡页补全与台账回写**：用上述角色把消费端 6 页 + 经营端 6 页 + 监管端 5 页逐页走一遍（每页 6 个动作），把结论与新增缺陷写回 `docs/qa/PC-缺陷台账.md` 的覆盖表与缺陷表。
- **非目标**：不改后端、不改任何 `openapi.yaml`、不实现"刷新保持登录"（令牌按设计只驻内存，属既有取舍）、不解决 `merchantId` 缺口（P-58）、不改 `@minsheng/ui` 的 `FilterBar` 组件能力（它已支持 `select`）、不做品类枚举的契约接口。

## Capabilities

### New Capabilities

- 无。

### Modified Capabilities

- 无。S-01 找好店没有独立主规格（`openspec/specs/` 内不存在 `shared-shops-list`），本次改动落在未规格化页面的筛选控件与测试基建上；角色切换只存在于 MSW，不进入任何生产路径。故声明 `skip_specs: true`，并在 `design.md` 登记「若后续恢复 `shared-shops-list` 主规格，应把『品类为枚举』写成 Requirement」这一口径债务。

## Impact

- **代码**：`packages/shared`（新增品类字典与单测）、`apps/pc/src/features/shops/ShopsFilterBar.tsx` 及其测试、`apps/pc/src/pages/ShopsPage.test.tsx`、`apps/pc/src/mocks/handlers/acc.ts`（登录角色映射 + `/acc/me`）、必要时 `apps/pc/src/features/home/useAccountProfile` 的测试替身。
- **文档**：`docs/qa/PC-缺陷台账.md`（BUG-02/05/06 状态与 18 页覆盖表）、`docs/联调口径/pending.md`（品类枚举接口缺口登记 P 编号）。
- **数据 / 契约 / 依赖**：均不动。品类字典是客户端快照，与 CRED 现有数据一致，漂移风险在 `design.md` 的 Risks 里写明。
- **风险**：字典与后端实际品类漂移会让「新品类」商户不可达 —— 以「快照 + P 条目 + 单测锁定字典」缓解，真正解法定档在契约层。