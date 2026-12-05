# Tasks

> 按 `docs/联调口径/` 先登记再实现；每个任务自带可跑的验收判据。实现顺序：口径 → PROD → TRADE → 契约产物 → 文档 → 门禁。

## 1. 口径登记（先做，缺一不许开工）

- [x] 1.1 `docs/联调口径/pending.md` 新增 `P-63`：取货点坐标的权威登记责任（PROD `supplier_binding` 三列，运维/种子登记），默认取值 ★「未登记 = 不建配送单（不造假坐标）」；状态 `待定`。验证：`grep -c 'P-63' docs/联调口径/pending.md` ≥ 1。
- [x] 1.2 `docs/联调口径/contract.md` 新增 `C-20`（`services/trade → services/delivery`：`POST /delivery/internal/orders`，内部 Token + `Idempotency-Key`，关键字段与失败形态）与 `C-21`（`services/trade → services/prod`：`GET /prod/internal/suppliers/{supplierId}/pickup`）。验证：`grep -c 'C-20\|C-21' docs/联调口径/contract.md` ≥ 2。
- [x] 1.3 `docs/联调口径/env.md` 新增 `E-60`（`TRADE_DELIVERY_BASE_URL` / `TRADE_DELIVERY_READ_TIMEOUT_MS`，缺省 `http://localhost:8084` / `2000`）与 `E-61`（`TRADE_DELIVERY_RIDER_ACCOUNT_ID`，缺省 `20001`）；`README.md` §5 索引与 `changelog.md` 各加一行。验证：`grep -c 'E-60\|E-61' docs/联调口径/{env,README,changelog}.md` 各 ≥ 1。（`E-56`–`E-59` 已被 ACC 侧占用，按「编号不复用」顺延。）

## 2. PROD：取货点数据与内部读

- [x] 2.1 新增 Flyway 迁移给 `supplier_binding` 加 `pickup_detail` / `pickup_lng` / `pickup_lat` 三列（可空）；`services/prod/docs/er.md` 的 `supplier_binding` 表设计同步三列与「未登记即空、不得占位」口径。验证：`mvn -q -B -pl services/prod -am test -Dtest=MigrationMysqlTest` 通过。
- [x] 2.2 `SupplierBindingEntity` / `SupplierBindingMapper`（含 XML）补三字段与 `selectAllBySupplierId` 的映射；新增 `SupplierPickupQuery` + `InternalSupplierPickupController`（路径 `/prod/internal/suppliers/{supplierId}/pickup`，`X-Internal-Token`，未绑定 `404 + 3006`、未登记坐标 `pickup=null`）。验证：`grep -c 'internal/suppliers/{supplierId}/pickup' services/prod/src/main/java/com/msz/prod/controller/InternalSupplierPickupController.java` ≥ 1。
- [x] 2.3 `services/prod/docs/openapi.yaml` 的 `x-external-interfaces.endpoints` 补该条目（不新增公开 operation）；重生成 apifox。验证：`node .dsh/regen-apifox.cjs prod --write` 输出 `MATCH`。
- [x] 2.4 用例：内部读三态（已登记 / 未登记 / 未绑定）+ Token 缺失 `401`。验证：`mvn -q -B -pl services/prod -am test` 全绿。

## 3. TRADE：契约、数据与出向适配

- [x] 3.1 `OrderCreateRequest` 增可选 `receiverLng` / `receiverLat`（成对、范围、6 位小数），`OrderDetail` 增只读 `deliveryOrderId`；描述写明「缺坐标不建配送单」。验证：`grep -c 'receiverLng\|deliveryOrderId' services/trade/docs/openapi.yaml` ≥ 2。
- [x] 3.2 新增迁移 `V5__trade_order_delivery_order_id.sql`：所有 `order_YYYYMM` 加 `delivery_order_id varchar(64) NULL`；`OrderEntity` / `OrderMapper` / `OrderDao` 同步。验证：`grep -c 'delivery_order_id' services/trade/src/main/resources/db/migration/V5__trade_order_delivery_order_id.sql` ≥ 1。
- [x] 3.3 `DeliveryCommand` 扩为建单所需字段（订单号、买家、卖家、商品清单、取货点、收货点、骑手账号）；新增 `HttpDeliveryPort`（`X-Internal-Token` + `Idempotency-Key: trade-delivery:<orderId>`，读超时 `TRADE_DELIVERY_READ_TIMEOUT_MS`），`TradeOutboundConfiguration` 按其装配替换 `NoopDeliveryPort`；`TradeProperties` / `application.yml` / `.env.example` 补 E-56 / E-57。验证：`grep -c 'TRADE_DELIVERY_BASE_URL' services/trade/src/main/resources/application.yml services/trade/.env.example` 各 ≥ 1。
- [x] 3.4 下单流程接入：事务提交后解析取货点（PROD `C-21`）+ 收货点（请求坐标），齐备才建单；成功写 `delivery_order_id`，失败只记 WARN。验证：用例覆盖「齐备建单 / 缺坐标跳过 / DELIVERY 超时跳过」三态。
- [x] 3.5 详情回显 `deliveryOrderId`（未建单 `null`，不得拿交易单号兜底）。验证：HTTP 用例断言 `null` 与真实值两态。
- [x] 3.6 用例：`HttpDeliveryPortTest`（WireMock：200 / 5xx / 读超时 / 同键幂等）；`OrderDeliveryWiringTest`（坐标齐备/缺失、写回列）。验证：`mvn -q -B -pl services/trade -am test` 全绿。

## 4. 契约产物与文档

- [x] 4.1 重生成 `packages/api-client/src/generated/{trade,prod}.d.ts` 与两份 apifox；`node scripts/check-contract-drift.mjs` 退出码 0。验证：`PASS 8 / FAIL 0 / SKIP 1`（gateway 无 apifox，脚本既定跳过；9 份契约零 FAIL）。
- [x] 4.2 回写 `services/trade/docs/README.md`（配送单号口径、失败语义）、`services/prod/docs/README.md`（取货点三列）、`docs/architecture/02` §2.7/§2.9；`docs/联调口径/pending.md` 的 `P-34` 改「建单半边已收口、回调仍待」、`P-61` 改「短期方案已落地（详情回 deliveryOrderId）」；`changelog.md` 追加。验证：`node scripts/check-doc-consistency.mjs` 与 `check-doc-contract-status.mjs` 退出码 0。

## 5. 门禁

- [x] 5.1 `mvn -q -B verify` 全绿（至少 `-pl services/trade,services/prod -am`）。
- [x] 5.2 `node scripts/check-java-layering.mjs`、`node scripts/check-handwritten-api-types.mjs`、`openspec validate wire-trade-delivery --strict` 均退出码 0。
- [x] 5.3 `BASELINE.md` 追加本轮结果；变更归档前 `openspec validate --all --strict` 全绿。