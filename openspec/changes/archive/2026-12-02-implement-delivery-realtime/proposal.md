# Proposal

## Why

`delivery` 是全仓唯一「契约 38 个 operation、业务实现 0 个」的骨架服务：`services/delivery/src` 只有 `DeliveryApplication` + `HealthController`（`GET /health`），网关路由 `ready: false`。这带来两处具体损失：小程序 P-09 实时物流页只能走演示数据通道（`DEMO_ROUTES` 全仓仅剩 DELIVERY 两条），TRADE 的 `DeliveryPort` 只能注入 `NoopDeliveryPort`（`P-34` 缺口）。位置与轨迹是 R-03 分级授权唯一可现场演示的落点，现在它没有任何真实后端证据。

现在做的时机：TRADE 已交付 9 个公开 operation + 1 个内部读，PROD 已落地 16 个 operation，端侧只剩 P-09 一条演示通道；补齐这条链路后，「订单状态机 + 实时位置 + 送达即切断」可以一条演示动线讲完，且不依赖任何裁剪掉的域。

> 口径边界：本变更**有意不做** README §1 里的 M2 全量 38 个（依据 `docs/adr/03-裁剪说明.md` §二「降级为骨架」与 `docs/design/12-实时物流方案.md` §一）。交付面与「不做清单」必须在 README、`docs/api/04-接口文档.md` §七、`docs/architecture/02` §2.7 三处保持一致。

## What Changes

- **契约（唯一可手改源）**：在 `services/delivery/docs/openapi.yaml` 的 `x-external-interfaces` 补 1 条服务端间接口 `POST /delivery/internal/orders`（服务端 Token 鉴权 + `Idempotency-Key`，坐标必填，`trade_order_id` 幂等）；把本期 4 个公开 operation 的描述从【M2 占位】改为交付口径，并标注 SSE 后置、不做轨迹抽稀；同批重生成 `packages/api-client/src/generated/delivery.d.ts` 与 `openapi.apifox.json`（产物禁止手改）。
- **服务实现**：`services/delivery` 落成六包骨架，交付 4 个公开接口 + 1 个内部接口——骑手位置心跳（Redis 实时位置 + 轨迹入 SHA-256 哈希链）、买家查实时位置（仅配送中可见、送达即切断）、查轨迹（分段 + 链哈希）、骑手取货/送达上报（GPS 围栏）；建 4 张表（`delivery_order` / `delivery_order_event` / `delivery_track` / `delivery_track_anchor`）+ Redis `rider:loc:{rider_id}`。
- **数据模型增量**：`delivery_order` 增 `trade_order_id`（`uk_trade_order` 幂等锚点）与 `rider_account_id`（骑手身份判定，替代本档不建的 `rider_profile`），并回写 `er.md`；本期单表 + 保留 `@ShardingKey` 注解，不做 Douglas-Peucker 抽稀。
- **网关**：`delivery` 路由 `ready: false → true`，同批更新既有路由断言用例。
- **端侧**：移除 P-09 的两条 DELIVERY 演示路由与「演示数据」标注，改打真接口；新增骑手位置演示脚本（造一条 `DELIVERING` 订单 → 沿折线心跳 → 置送达）。
- **明确不做（登记而非默认省略）**：其余 34 个公开 operation、`rider_profile` 与 `delivery_alert` 两张表、SSE 推送、轨迹抽稀、按月分表、TRADE 侧 `DeliveryPort` 接入、SETTLE 支付回调联动。

## Capabilities

### New Capabilities

- `delivery-service`: 配送单内部建单（幂等）、骑手实时位置心跳与轨迹存证链、买家按订单状态授权查看实时位置（送达即切断）、骑手取货/送达上报与围栏校验。

### Modified Capabilities

（无。`delivery-baseline` 只约束仓库级基线与环境模板，本变更满足其既有要求而不改动其条款；`contract-conformance` 的条款也未变，本变更只是新增一个被其约束的对象。）

## Impact

- **代码**：`services/delivery`（2 → 约 40 个 Java 文件、4 张表、1 个 Redis 结构）、`services/gateway`（路由 `ready` 位 + 2 个既有用例）、`apps/miniprogram`（P-09 去演示通道）、`services/_common`（`StringRedisOps` 增 `set`，需 ACC/CRED 回归）、`scripts/`（新增演示脚本）。
- **契约产物**：`services/delivery/docs/openapi.yaml`（v1.2.0 → v1.3.0，纯增量）、`packages/api-client/src/generated/delivery.d.ts`（+ 5 个 endpoint）、`openapi.apifox.json`（脚本重生成）。
- **文档**：`services/delivery/docs/{README,er}.md`、`docs/api/04-接口文档.md` §七、`docs/architecture/02` §2.7、`docs/联调口径/{env,contract,pending,changelog}.md`、`BASELINE.md`。
- **跨服务口径**：`P-34` 由「缺口未消」改为「契约 + DELIVERY 已落地、待 TRADE 取货点」；`P-05`（网关未启用 delivery 路由）随 `ready: true` 收口；TRADE 的两跳验收兼容**不动**（等真实到货回调上线再删）。
- **不影响**：TRADE 主流程与既有 9+1 结论、PROD、ACC 会话链路；本期无需新增下游依赖调用（不接 ACC/CRED/SETTLE/DASH/TICKET）。