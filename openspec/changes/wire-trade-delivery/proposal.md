# Proposal

## Why

TRADE 下单后从未真正创建过配送单：`DeliveryPort` 至今注入 `NoopDeliveryPort`，只记一条「配送单未建」日志（`P-34` 部分收口）。卡点不是代码，而是**两端都没有坐标**——DELIVERY 的 `POST /delivery/internal/orders` 要求取货点与收货点经纬度必填（`er.md` 的列 `NOT NULL`，且 `implement-delivery-realtime` 的 **D2** 裁决明确拒绝「坐标可空」与「占位坐标」），而 TRADE 只有收货人姓名/电话/地址文本，取货点在仓库里没有任何权威源。

同一根因还卡着 `P-61`：订单详情没有 `deliveryOrderId`，小程序只能把**交易单号**当配送单号传进 P-09，真实链路必然 `404 + 3006`。补上坐标与配送单号这两块，才能让「下单 → 配送单 → 骑手位置」第一次真正连起来。

## What Changes

- **PROD 提供取货点坐标**：`supplier_binding` 增三列 `pickup_detail` / `pickup_lng` / `pickup_lat`（可空，先加列不回填），由运维/种子登记；新增服务端内部读 `GET /prod/internal/suppliers/{supplierId}/pickup`（`X-Internal-Token`）。
- **TRADE 下单携带收货坐标**：`OrderCreateRequest` 增可选 `receiverLng` / `receiverLat`（成对、范围校验，缺省 `null`），由前端地图选点提供。
- **TRADE 真实建配送单**：下单时解析取货点（PROD 内部读）与收货点（请求坐标），两者齐备才调 `POST /delivery/internal/orders`（`X-Internal-Token` + `Idempotency-Key`）；返回的 `deliveryOrderId` 落 `order_YYYYMM.delivery_order_id` 并在 `OrderDetail` 回显。
- **失败语义**：配送建单是旁路，缺任一坐标、取货点未登记、DELIVERY 超时/5xx 一律只记 WARN，**不阻断下单、不回滚订单、不伪造配送单号**。
- **口径登记**：新增 `C-20`（TRADE→DELIVERY 内部建单）、`C-21`（TRADE→PROD 取货点读）、`E-60`（TRADE 的 DELIVERY 地址与读超时）、`E-61`（演示骑手账号）、`P-63`（取货点坐标的权威登记责任）；回写 `P-34` / `P-61`。（`E-56`–`E-59` 已被 ACC 侧占用，按「编号不复用」顺延。）
- **不做**：小程序/PC 的地图选点 UI（另开变更）、DELIVERY 的到货回调、删除两跳验收兼容、建单失败补偿任务。

## Capabilities

### New Capabilities

（无。本变更只改既有能力的对外行为。）

### Modified Capabilities

- `trade-service`：下单新增「坐标齐备则建配送单并把配送单号落入订单」的要求；订单详情新增 `deliveryOrderId` 回显；下单入参新增可选收货坐标。
- `prod-service`：`supplier_binding` 承载取货点坐标，并新增一条服务端内部读。

## Impact

- **代码**：`services/prod`（迁移、entity/mapper、内部读 controller/service、用例）、`services/trade`（契约、迁移 V5、`DeliveryCommand` / `HttpDeliveryPort` / 配置装配、下单与详情流程、用例）。
- **契约**：`services/trade/docs/openapi.yaml`（`OrderCreateRequest` / `OrderDetail`）、`services/prod/docs/openapi.yaml`（`x-external-interfaces` 新条目）、`packages/api-client` 生成类型、两份 apifox 产物。
- **数据**：`supplier_binding` 加三列；`order_YYYYMM` 加 `delivery_order_id`（可空）。
- **依赖**：TRADE 新增对 DELIVERY 的出向调用；DELIVERY 服务本身**不改**。
- **文档**：`services/{trade,prod}/docs/{README,er}.md`、`docs/联调口径/{pending,contract,env,README,changelog}.md`、`docs/architecture/02`、`BASELINE.md`。