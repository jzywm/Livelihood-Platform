# Proposal

## Why

`services/trade` 的契约早已写完（`openapi.yaml` 19 个 operation、`er.md` 7 张表口径），但实现只有 `TradeApplication` 与 `HealthController` 两个类，网关对它标注 `ready: false`。后果是三条链路同时空转：PC 经营端「商户工作台待办计数」与「订单处理」两页只能吃 MSW 假数据；消费端商品详情的「下单/支付/验收」在交付面上没有真实载体；PROD 的评价聚合（PRD-5）要读 TRADE 的内部评价接口，该接口至今不存在。

M2「透明交易上线」的核心是交易闭环，而闭环的载体就是 TRADE。这也是本仓最后两个骨架服务里唯一能立刻把已有页面切成真数据的一个——DELIVERY 是纯 M2 新增、PC 端零消费方，优先级低于它。

## What Changes

- **落地 9 个公开 operation**（契约已有，按 ADR `D20` 定档，不做全量 19 个）：下单、订单列表、订单详情、模拟支付、取消、发货、验收、交易互评、订单时间轴。
- **落地 1 个服务端间 operation**：`GET /trade/internal/items/{itemId}/reviews`（`D5` 裁决，PROD 评价只读聚合的唯一通道），内部 Token 鉴权、网关不可达。
- **落 4 张表**：`order_YYYYMM` / `escrow_YYYYMM`（按月分表 + `buyer_id` 分片键）、`trade_review`、以及 `er.md` 现缺的 `order_event`（时间轴要回 `actorRole` + `note` + 精确时刻，无法从状态列派生）。`dispute` / `return_order` / `home_service` 三张表本期不建。
- **三个出向 Port 以桩落地**：`SplitPort`（SETTLE 已裁）、`DeliveryPort`（`D26` 的 `POST /delivery/internal/orders` 契约尚未声明）、`SeckillVoucherPort`（核销通道待裁，见 design `D-A`）。桩一律"失败不阻断主流程 + 明确日志"，不得静默吞掉。
- **接三条已就绪的服务端间通道**：CRED `POST /cred/score/events`（互评计分）、PROFILE `POST /profile/internal/events`（下单/支付/验收行为事件，顺手关掉 `P-29` 的 TRADE 侧）、PROD `GET /prod/items/{itemId}`（商品只读）。
- **网关 `trade` 路由 `ready` 由 `false` 翻为 `true`**，并把主规格里已被 PROD/PROFILE 实现追平的"骨架服务 = 未就绪"表述一并校正。
- **登记口径**：新增 `P-xx`（秒杀凭证核销通道、DELIVERY 建单契约缺口、普通库存不扣减）与 `E-xx`（TRADE 出向地址/内部 Token/超时/幂等 TTL/实例标识），并把金额类型口径并入既有 `P-02` 的裁决范围。
- **不改契约**：本期不新增、不改写任何 `openapi.yaml` operation；发现的 4 处契约/文档不一致只写进 design 的 Risks 与待定登记，不在本变更内单方修改。

## Capabilities

### New Capabilities

- `trade-service`: 担保交易与履约能力——订单状态机（待支付→已支付→已发货→待验收→已完成，含取消/拒绝两个分支）、货款托管不碰资金、买卖双方权限边界、幂等域、验收放款与交易互评的跨域联动、订单时间轴、以及供 PROD/ASSIST 复用的单商品评价内部读通道。

### Modified Capabilities

- `platform-gateway`: 「已实现服务的路由接入」这条 Requirement 把骨架服务写死为 `PROD` / `TRADE` / `DELIVERY` / `PROFILE` 且要求标注未就绪；PROD 与 PROFILE 早已实现且 `ready: true`，本变更落地 TRADE 后同样翻转。不校正则该 Requirement 在合入当日即为假，故随本变更一并改口径（DELIVERY 仍保持未就绪）。

## Impact

- 代码：`services/trade/src/main/**`（controller / application / domain / pojo / repository / infrastructure 六层新建）、`services/trade/src/main/resources/db/migration/V1__trade_schema.sql`、`services/trade/.env.example`、`services/trade/docs/{README.md,er.md}`（补 `order_event` 表与口径回写）。
- 配置：`services/gateway/src/main/resources/application.yml`（`id: trade` 的 `ready` 与注释）、`services/gateway/.env.example` 不新增变量。
- 文档与口径：`docs/联调口径/pending.md`（新增 `P-xx`）、`docs/联调口径/env.md`（新增 `E-xx`）、`docs/联调口径/changelog.md`、`docs/architecture/02-架构与服务职责.md`（TRADE 实现程度由"骨架"改"最小实现"）、`docs/90-文件清单.md`（服务状态表）。
- 派生产物：`packages/api-client/src/generated/trade.d.ts` 无需重生成（契约未变），但需跑 `node scripts/check-contract-drift.mjs` 证明未漂移。
- 前端：`apps/pc` 不改代码；`features/manage/{dashboard,orders}` 与商品详情页在 MSW 开关关闭后即可取真实数据（属联调，不属本变更交付面）。
- 门禁：`mvn -q -B -pl services/trade -am verify`、`node scripts/check-java-layering.mjs --service trade`、`node scripts/check-contract-drift.mjs`、`node scripts/check-doc-consistency.mjs`、`openspec validate --strict`。