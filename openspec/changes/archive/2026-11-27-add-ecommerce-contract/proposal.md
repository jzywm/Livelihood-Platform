# Proposal

## Why

小程序端电商 5 页（P-10 商品详情、P-11 秒杀会场、P-12 下单确认、P-13 我的订单、P-14 评价）已确认落在**本期交付范围**，但这 5 页依赖的接口里还有 **3 个 operation 只存在于文档、不在契约**，`docs/api/04-接口文档.md` 至今标注「本期新增（契约无）」：

| 编号 | Method | Path | 04 文档现状 |
|---|---|---|---|
| PRD-4 | GET | `/prod/items/{itemId}/skus` | 本期新增（契约无） |
| PRD-5 | GET | `/prod/items/{itemId}/reviews` | 本期新增（契约无） |
| TRD-7 | POST | `/trade/orders/{orderId}/pay` | 本期新增（契约无） |

另外 PRD-6/7/8 与 TRD-8/9 已被变更 `add-prod-trade-contract-gap` 补齐，所以本轮缺口正是且仅是上述 3 条。前端若照 `apps/miniprogram/docs/02-页面接口映射.md` 自造字段做 mock，实现时必然漂移——那条因果链已经在仓库里发生过一次：该文档引用的 `/prod/items/{itemId}/skus` 与 `/reviews` 在契约中**零命中**，而现有门禁抓不到。

**现有门禁为什么没拦住**：`scripts/check-doc-contract-status.mjs` 只双向校验「文档状态列 ↔ 契约」——它判 A（契约已有但文档标「契约无」）与 B（文档标「已定」但契约没有）。这 3 条在两侧都自认「契约无」，属于 A、B 都不覆盖的第三种状态，因此脚本报「无差异」。盲区不是脚本写错，而是**页面前端文档对 operation 的引用没有任何机械校验**。

第三件事是数据归属必须同批裁决，否则契约会写成无法实现的形状：

- **SKU**：`docs/adr/03-裁剪说明.md` §二要求 prod 复活时「加 SKU / 库存」，`docs/adr/11-决策记录.md` **D22** 也以「秒杀库存 `seckill_sku.stock` 独立于 `sku.stock`」为前提，`04-接口文档.md` §十 的 PC 后台「商品与规格库存管理」页依赖 PRD-4——但实施变更 `implement-prod-service` 的 `design.md` 明写「不建 `sku` 表、不给 `item` 加库存列」。这是**对已写死设计的一次改判**，按 D19 的规矩必须显式留痕，不能悄悄补表。
- **评价**：**D23** 定「写入归 TRADE（`POST /trade/orders/{orderId}/review`）、PROD 只做只读聚合展示」，**D24** 又要求评价影响推荐（落在 ASSIST 已存在的 `review_rate`）。但 TRADE 契约里**没有按 `itemId` 列举评价的接口**（`GET /trade/orders` 是按账户的，聚合不出单品评价）。若 PRD-5 让 PROD 自己存评价副本，就直接违反 D23 的数据归属。

## What Changes

- `services/prod/docs/openapi.yaml` 补 2 个 operation 与所需 schema：`GET /prod/items/{itemId}/skus`（PRD-4，返回规格列表：规格名、价格、可用库存）、`GET /prod/items/{itemId}/reviews`（PRD-5，只读聚合：评价数、好评率、分页列表）。
- 裁决并留痕 **SKU 落表**：新增 `sku` 表（`item_id` 外键、规格名、价格、`stock`），与 `seckill_sku.stock` 的独立账本关系写清（D22 的「秒杀不吃普通库存」）。同批回写 `services/prod/docs/er.md` / `design.md` / `docs/design/05-数据模型与查询方案.md`，把 `implement-prod-service` design 里「不建 `sku` 表」改为「本轮补 `sku` 表」并注明改判理由与出处。
- `services/trade/docs/openapi.yaml` 补 `POST /trade/orders/{orderId}/pay`（TRD-7，**模拟支付**：直接置 `PAID`，不接三方通道、不做回调验签，与 D20 一致），并把「担保托管」降级为标记字段的口径写进 operation 描述。
- 新增**服务端间**只读契约 `GET /trade/internal/items/{itemId}/reviews`：写入 `x-external-interfaces`（不进公开 `paths`）并同步 `services/gateway` 的 `gateway.internal-paths`（`/api/v1/trade/internal/`），供 PROD 的 PRD-5 聚合与 ASSIST 的 D24 推荐权重共用；一次拉取同时产出「单品评价聚合」与「分页明细」。
- 重生成 `packages/api-client/src/generated/{prod,trade}.d.ts`、`src/endpoints/{prod,trade}/` 端点函数与 `services/*/docs/openapi.apifox.json`；契约漂移门禁覆盖全部新增 operation。
- `docs/api/04-接口文档.md` 把这 3 行的状态列由「本期新增（契约无）」改为「契约已定」，并补内部接口附录行。
- 补一条窄口径门禁 `scripts/check-doc-operation-refs.mjs`：校验 `apps/miniprogram/docs/02-页面接口映射.md` 中出现的每个 `/服务/路径` 引用在对应 `services/*/docs/openapi.yaml` 中存在（本次漂移的正是这条链路），不校验 `04-接口文档.md` 以免把内部接口与已废弃项卷进来。
- **非 BREAKING**：不修改任何既有 operation 的路径、方法、参数或响应形状；`sku` 表为增量表，`item` 现有列不动。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `contract-conformance`: 新增「缺口端点必须先入契约再被页面文档引用」的反向校验口径——现有 A/B 两向校验之外，页面文档对 operation 的引用也必须能在契约中找到；并登记本次 SKU 表裁决为「契约自身有错 → 同批改契约 + 重生成 + 跑漂移门禁」的实例。

## Impact

- 契约：`services/prod/docs/openapi.yaml`（+2 operation）、`services/trade/docs/openapi.yaml`（+1 公开 operation、+1 `x-external-interfaces` 条目）。
- 数据：`services/prod/docs/er.md` 表数 6 → 7（增 `sku`）；`docs/design/05-数据模型与查询方案.md` §一/§二 同步；`implement-prod-service/design.md` 的「不建 sku 表」按改判留痕更新。
- 网关：`gateway.internal-paths` 增 `/api/v1/trade/internal/`。
- 产物：`packages/api-client/src/generated/{prod,trade}.d.ts`、`src/endpoints/{prod,trade}/`、`services/{prod,trade}/docs/openapi.apifox.json`。
- 门禁：`scripts/check-contract-drift.mjs`、`scripts/check-doc-contract-status.mjs`、新增 `scripts/check-doc-operation-refs.mjs`。
- 文档：`docs/api/04-接口文档.md`、`docs/联调口径/{pending,contract,changelog}.md`。
- **不改变任何服务实现**：本变更只定契约与归属，`sku` 表 DDL、`/pay` 与 `/skus` 的服务端实现由后续实施变更承接；`apps/miniprogram` 代码不在本变更范围。