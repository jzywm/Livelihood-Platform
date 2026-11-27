# Proposal

## Why

经营端 3 页依赖的 5 个操作只存在于文档，尚未写进契约：秒杀活动列表/详情/扣库存（PRD-6/7/8）、订单取消（TRD-8）、订单事件时间轴（TRD-9），`docs/api/04-接口文档.md` §六/§九 均标注「本期新增（契约无）」。前端若按自造字段做 mock，将来实现必然漂移；「MSW 先行」方案成立的前提正是 **mock 严格按契约形状生成**。

## What Changes

- `services/prod/docs/openapi.yaml` 补 `GET /prod/seckill/activities`、`GET /prod/seckill/activities/{actId}`、`POST /prod/seckill/activities/{actId}/order` 三个 operation 及所需 schema。
- `services/trade/docs/openapi.yaml` 补 `POST /trade/orders/{orderId}/cancel` 与 `GET /trade/orders/{orderId}/events`。
- 重生成 `packages/api-client/src/generated/` 类型产物，契约漂移门禁覆盖新增 operation。
- 回写 `docs/api/04-接口文档.md` 的状态列（「本期新增（契约无）」→「契约已定」）。
- （D8）`OrderCreateRequest` 增**可选** `seckillVoucher`（string ≤64，PROD 秒杀下单返回；携带时 TRADE 校验一次性 / 未过期 / 与 `itemId` 匹配，失败按 3007 + HTTP 422），并重派生 apifox 与前端类型。
- （D9）新增 `.gitattributes`，对派生契约产物（`services/*/docs/openapi.apifox.json`、`packages/api-client/src/generated/*.d.ts`）强制 `text eol=lf`。
- 新增 `scripts/check-doc-contract-status.mjs`：对 `04-接口文档.md` 状态列与 `services/*/docs/openapi.yaml` 做双向一致性校验（A 契约已有但文档标「契约无」；B 文档标「已定」但契约没有），补齐 spec「状态列与契约一致」Scenario 此前无机械证据的缺口。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `contract-conformance`: 新增「缺口端点必须先入契约再被前端引用」的口径，使 mock 与实现共享同一份形状。

## Impact

- 契约：`services/prod/docs/openapi.yaml`、`services/trade/docs/openapi.yaml`（含 `seckillVoucher` 可选字段，D8）。
- 产物：`packages/api-client/src/generated/{prod,trade}.d.ts` 与端点函数、`services/*/docs/openapi.apifox.json`；`.gitattributes` 锁行尾（D9）。
- 门禁：`scripts/check-contract-drift.mjs`、`check-handwritten-api-types.mjs`、新增 `scripts/check-doc-contract-status.mjs`。
- 不改变任何服务实现；`add-manage-backoffice-pages` 依赖本变更先行落地。
- 遗留（不在本变更范围）：`check-doc-contract-status.mjs` 的 pre-commit / PR 入口由后续变更 `close-contract-gap-followups` 接入；`seckillVoucher` 与库存回补口径分别登记为该变更的 C-16 / P-30。