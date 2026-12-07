# Proposal

## Why

`pnpm typecheck` 在全仓范围红：`apps/miniprogram/src/demo/contract.ts:182` / `:188` 的两条编译期断言 `Type 'false' does not satisfy the constraint 'true'`。原因是 TRADE 契约在 `wire-trade-delivery`（口径 C-20）给 `OrderDetail` 新增了只读字段 `deliveryOrderId`，而小程序演示层的字段白名单 `ORDER_DETAIL_SHAPE.keys` 没跟上——契约导出物与白名单的双向断言按设计生效了，但红项一直没人收，导致两个前端变更的 `typecheck` 门禁都无法判绿。

## What Changes

- 在 `ORDER_DETAIL_SHAPE.keys` 补 `deliveryOrderId`（可选 / 可空，故不进 `required`），并在字段表注释里注明来源口径 C-20 与「只读、可为 null」。
- 不新增演示数据、不改 `data.ts`、不改 `DEMO_CONTRACT_SHAPES`（该表本就不覆盖订单详情），也不改契约与生成物。
- 非目标：不修全量 `pnpm test` 里 `acceptance.test.tsx` 的并发超时偶发（已在 `BASELINE.md` 登记，与本变更无关）；不调整 TRADE 契约。

## Capabilities

### New Capabilities

- 无。

### Modified Capabilities

- 无。这是演示层字段白名单与契约生成物的同步，属编译期断言修复，不改变任何对外行为，故 `skip_specs: true`。

## Impact

- **代码**：`apps/miniprogram/src/demo/contract.ts`（字段表 + 注释）。
- **门禁**：`pnpm typecheck` 由 exit 2 回到 exit 0，`fix-shop-detail-complaint-entry` 的 4.1 因此可判绿。
- **风险**：白名单是「允许出现的键」而非「必须出现的键」，补一个可选键不会让现有演示数据或页面行为变化；若后续 TRADE 再改 `OrderDetail`，同一断言会再次变红，属预期护栏。