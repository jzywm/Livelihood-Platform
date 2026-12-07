# Tasks

> 红项是既有的：动手前先跑一次记录现场，再补字段，最后跑门禁。

## 1. 记录红项

- [x] 1.1 `pnpm typecheck`；验证：exit 2，两条 `apps/miniprogram/src/demo/contract.ts(182,10)` / `(188,10)` `TS2344: Type 'false' does not satisfy the constraint 'true'`（实测 20:35）。

## 2. 对齐字段表

- [x] 2.1 在 `ORDER_DETAIL_SHAPE.keys` 末尾补 `deliveryOrderId`（可空 → 只进 `keys`、不进 `required`），并给字段表加注释注明 C-20 与「未建单为 null、不得兜底」；验证：`pnpm typecheck` exit 0（实测 20:37，五份 tsconfig 全过）。
- [x] 2.2 不新增演示数据、不改 `DEMO_CONTRACT_SHAPES`；验证：`npx vitest run apps/miniprogram/src/demo/contract.spec.ts` 6/6 通过。

## 3. 门禁

- [x] 3.1 `pnpm lint`；验证：exit 0（实测 20:38）。
- [x] 3.2 `openspec validate align-demo-order-detail-shape --strict`；验证：exit 0。

## Workflow follow-up

- 本变更的收益是让 `fix-shop-detail-complaint-entry` 的 4.1（`pnpm typecheck`）可判绿；归档顺序建议先本变更、后前者。
- 全量 `pnpm test` 的 `acceptance.test.tsx` 并发超时偶发不属本变更，按 `BASELINE.md` 既有登记处理，不在此重复修复。