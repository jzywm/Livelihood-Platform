# Tasks

## 1. 门禁接入

- [x] 1.1 在 `.githooks/pre-commit` 增加 `node scripts/check-doc-contract-status.mjs`（排在 `check-doc-consistency` 之后）；验证：故意把一条已登记端点的状态列改错后提交被阻断并打印差异，还原后提交通过
- [x] 1.2 在 `.github/workflows/pr-checks.yml` 的 verify job 增加同名 step；验证：本地执行该命令 exit 0，workflow YAML 可解析（`actionlint` 或 `yq` 之一通过）
- [x] 1.3 同步 `pr-checks.yml` 注释里「11 条 apifox 落后」为实测值（当前 8 条，全属 delivery）；验证：注释数字与 `node scripts/check-contract-drift.mjs --report` 输出一致

## 2. 跨端口径登记

- [x] 2.1 `docs/联调口径/contract.md` 增 C-16：`OrderCreateRequest.seckillVoucher` 的方向（PROD→TRADE）、语义（一次性 / 未过期 / 与 `itemId` 匹配）、失败码（3007 + HTTP 422）；验证：编号唯一，字段名与 `openapi.yaml` 逐字一致
- [x] 2.2 `docs/联调口径/pending.md` 增 P-30：取消/超时关单的库存回补（责任方、候选方案、待定项）；验证：编号唯一，且可从 `cancel` 描述反查
- [x] 2.3 `docs/联调口径/changelog.md` 追加一行登记本次两条口径；验证：条目含日期、编号与一句话结论

## 3. 契约描述澄清

- [x] 3.1 `services/trade/docs/openapi.yaml` 的 `cancel` 描述补「回补机制待定，见 P-30」；验证：描述可检索 `P-30`，`regen-apifox trade` 返回 MATCH，漂移门禁零新增

## 4. 文档订正

- [x] 4.1 按 `services/prod/docs/openapi.yaml` 的 16 个 operation 逐条标注落地与否，订正 `04-接口文档.md` §八「不落地的 8 个」的数量并补上被漏掉的名称；验证：文档数量与 operation 数一致，`check-doc-contract-status` PASS
- [x] 4.2 核对 `04-接口文档.md` §九的状态列与「不落地」表述；验证：`check-doc-consistency` PASS

## 5. 回写与收口

- [x] 5.1 回写上一变更 `openspec/changes/add-prod-trade-contract-gap/proposal.md` 的 `What Changes` / `Impact`，补齐 D8 / D9 与新增脚本；验证：`openspec validate add-prod-trade-contract-gap --strict` 仍 valid，且 Capabilities 与 tasks 未被改动
- [x] 5.2 跑全量门禁；验证：`pnpm lint` / `pnpm typecheck` / `pnpm test` 与 `openspec validate --all --strict` 均 exit 0
  - **✅ 已完成（2026-11-27）**：`pnpm lint` exit 0；`pnpm typecheck` exit 0；`pnpm test` exit 0（185 文件 / 2332 用例，276.46 s）；`openspec validate --all --strict` exit 0（19 items，0 failed）。下面 2026-11-22 记录的两条「未达成项」（`matchesPathTemplate` 未导出、6 个测试文件红）在本次复跑中均未复现，「续跑条件」已满足。
  - 2026-11-22 实测（10/11 完成时）：`pnpm lint` exit 0；`openspec validate --all --strict` exit 0（17/17）；三条契约门禁 `check-doc-contract-status` exit 0（PASS 8 / FAIL 0）、`check-doc-consistency` exit 0（PASS 19 / FAIL 0，基线曾 FAIL 15）、`check-contract-drift --report` 仍 8 行全 delivery（零新增）。
  - **未达成项及归因（他域，非本变更引入）**：`pnpm typecheck` exit 2（`apps/pc/src/routes/registry.ts`：`matchesPathTemplate` 未从 `./registered` 导出且未使用）；`pnpm test` exit 1（6 个失败文件全在 `apps/pc`：`routes/acceptance`、`layouts/RootLayout`、`routes/access`、`features/rankings/RankingsList`、`routes/router`、`features/home/AssistantDock`）。归因证据：① 本变更 11 个写域文件全为 md/yaml/git hook/CI yml，无任何 `.ts`/`.tsx`；② `registry.ts`、`RootLayout.test.tsx`、`acceptance.test.tsx` 在开工基线 `dirty.before` 中已为 `M`；③ 两次运行失败数由 8 files/47 tests 变为 6 files/16 tests，工作区正被并行会话改写。
  - **续跑条件**：待并行变更（`refactor-pc-route-scope` 等）落地、`apps/pc` 转绿后，重跑 `pnpm typecheck && pnpm test` 并勾选本条。