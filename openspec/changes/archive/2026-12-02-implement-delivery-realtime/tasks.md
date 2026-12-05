# Tasks

> 口径：交付 **4 个公开 + 1 个内部** operation（见 `design.md` D1~D14）。其余 34 个公开 operation 不做（`paths` 实测 38 个公开 operation，落地 4 个，余额 34，见 design R23）；TRADE、SSE、抽稀、按月分表都不在本期。
> **契约先行**：第 1 组先把 `openapi.yaml` 改到目标形态，第 2~7 组照着实现；第 1 组完成后到第 3 组落地前，服务侧对 5 个新接口返回 404 属预期。
> 一次交付，不设阶段开关；每组用例随组落地，不集中到最后一组。

## 1. 契约与派生产物

- [x] 1.1 在 `services/delivery/docs/openapi.yaml` 的 `x-external-interfaces.endpoints` 增 `POST /delivery/internal/orders`：服务端 Token 鉴权、`Idempotency-Key` 必填、`tradeOrderId` 幂等、坐标必填，并声明 `400+1001` / `401` / `409+3008` / `500` 响应；验证 `grep -c "internal/orders" services/delivery/docs/openapi.yaml` ≥1 且 `node scripts/check-contract-drift.mjs` 退出码 0（paths 未变，delivery 仍 38/38）。
- [x] 1.2 把本期 4 个公开 operation 的 summary/description 从【M2 占位】改为交付口径，并写明三条未实现标注（SSE 开关后置、本期不抽稀仅 `limit` 分段、建单即 `DELIVERING` 故四态不可达）；验证 `grep -c "本期不实现\|未交付" services/delivery/docs/openapi.yaml` ≥3，且 4 个 operation 的 summary 不再含「占位」。
- [x] 1.3 重生成派生产物：`node .dsh/regen-apifox.cjs delivery --write` 与 `node packages/api-client/scripts/gen-types.mjs`；验证 `node scripts/check-contract-drift.mjs` 与 `node scripts/check-handwritten-api-types.mjs` 均退出码 0，`git diff --stat packages/api-client/src/generated/delivery.d.ts` 有变化。
- [x] 1.4 复核 4 个公开 operation 的手写端点在 `packages/api-client/src/endpoints/delivery/index.ts` 已存在（`createRiderLocation` / `getOrdersRiderLocation` / `getOrdersTrack` / `statusRiderOrders`），本期不新增端点函数；验证 `pnpm --filter @minsheng/api-client test` 退出码 0。

## 2. 服务骨架与依赖

- [x] 2.1 `services/delivery/pom.xml` 补 `common` / `spring-boot-starter-validation` / `mybatis-plus` / `flyway` / `spring-boot-starter-data-redis` / 测试器（照 `services/trade/pom.xml` 的版本口径），`application.yml` 补 datasource/redis/flyway 且全部走环境变量；验证 `mvn -q -B -pl services/delivery -am -DskipTests compile` 退出码 0。
- [x] 2.2 落六包骨架（`controller` / `service` / `repository` / `pojo/{bo,dto,entity,vo}` / `config` / `infrastructure`），补统一 `Envelope` 返回、`GlobalExceptionHandler`（`1001`/`2002`/`2004`/`3006`/`3007`/`3008`/`5002`）与 `TraceId`；验证 `node scripts/check-java-layering.mjs --service delivery` 退出码 0。
- [x] 2.3 在 `services/_common` 的 `StringRedisOps` 与 `LettuceStringRedisOps` 增 `set(key, value, ttlSeconds)`（只加方法不改签名）并补单测；验证 `mvn -q -B -pl services/_common,services/acc,services/cred -am verify` 退出码 0（ACC/CRED 为既有调用方，回归不破）。
- [x] 2.4 `services/delivery/.env.example` 补 `DELIVERY_DB_URL` / `DELIVERY_DB_USER` / `DELIVERY_DB_PASSWORD` / `DELIVERY_REDIS_URI` / `DELIVERY_INTERNAL_TOKEN` / `DELIVERY_GEOFENCE_RADIUS_M` / `DELIVERY_HEARTBEAT_DEDUPE_SECONDS` / `DELIVERY_RIDER_LOC_TTL_SECONDS`，并在 `docs/联调口径/env.md` 逐项新增 `E-` 条目（敏感值一律 `your_*`）；验证 `node scripts/check-doc-consistency.mjs` 退出码 0，且 `.env.example` 每个 `KEY=` 都能在 `env.md` 命中。

## 3. 数据层

- [x] 3.1 新增 `services/delivery/src/main/resources/db/migration/V1__delivery_schema.sql`：建 `delivery_order`（含本期新增两列 `trade_order_id` / `rider_account_id` 与 `uk_trade_order`）、`delivery_order_event`、`delivery_track`、`delivery_track_anchor` 四张单表及 `er.md` §7 的索引；同时新增 `DELIVERY_IT_MYSQL` 开关（对齐 TRADE 的 `TRADE_IT_MYSQL` 口径）；验证 `DELIVERY_IT_MYSQL=true` 起服务后 `SHOW TABLES` 见 4 张表、`SHOW COLUMNS FROM delivery_order` 含两列、`SHOW INDEX` 含 `uk_trade_order`。
- [x] 3.2 落实体与 Mapper（Mapper 方法保留 `@ShardingKey(orderCreatedAtField="createdAt")` 声明但不启用按月路由）；验证真库往返用例：插入后按 `order_id` 与原值读回，`trade_order_id` 唯一约束冲突时抛可识别异常。
- [x] 3.3 事件仓储只提供追加（不提供 update/delete），并在类注释写明「只增不改」；验证用例断言仓储接口无更新方法，且两次追加后行数为 2。
- [x] 3.4 回写 `services/delivery/docs/er.md`：`delivery_order` 补 `trade_order_id` / `rider_account_id` 两列与 `uk_trade_order`，§5.2/§6.1 标注「本期单表、注解已按分表预留」，并写明本期不建 `rider_profile` / `delivery_alert`；验证七章标题齐全且 `grep -c "trade_order_id\|rider_account_id" services/delivery/docs/er.md` ≥4。

## 4. 内部建单

- [x] 4.1 实现 `POST /delivery/internal/orders`：内部 Token 校验（缺失/错误 `401`，fail-closed）、`Idempotency-Key` 缺失 `400+1001`、同一 `tradeOrderId` 重放返回首次结果且不产生第二单、同键不同意图 `409+3008`；验证用例覆盖四个分支，并断言配送单总数为 1。
- [x] 4.2 建单在同一事务内写 `delivery_order`（`status=DELIVERING`）与一条 `STATUS_CHANGE`（`operator_type=SYSTEM`，`reason` 注明「演示口径：跳过支付/接单/备货，见 P-34」）事件；验证用例断言事务回滚时两表均无写入，成功时事件恰一条。
- [x] 4.3 坐标必填校验：缺取货点或收货点任一经纬度返回 `400+1001` 且不落单；验证用例覆盖「缺取货点」「缺收货点」「经纬度越界」三条。

## 5. 心跳与实时位置

- [x] 5.1 实现 `POST /delivery/rider/location`：写入 Redis `rider:loc:{rider_id}`（TTL 取配置）、`X-User-Id` 与 `rider_account_id` 不等返回 `403+2002`、订单非 `DELIVERING` 返回 `422+3007`（`STATUS_NOT_ALLOWED`）、同骑手去重窗口内重复返回 `429+2004` 且不追加轨迹；验证用例覆盖四个分支。
- [x] 5.2 轨迹追加：对 `delivery_track_anchor` 行加锁串行写，`hash` 由 `com.msz.common.evidence.HashChainService` 计算、链尾更新 `last_hash`，与轨迹写入同事务；验证用例断言「两点链可重算通过」「并发两次写入后链锚点等于最后一点哈希、校验通过」「相邻重复点不重复入链」。
- [x] 5.3 实现 `GET /delivery/orders/{orderId}/rider-location`：本单买家（`consumer_id`）`200` 返回经纬度与更新时间；他人 `403+2002`；非 `DELIVERING`（含 `DELIVERED`、`CANCELLED`）返回 `422+3007` 且 `reason=LOCATION_NOT_VISIBLE` 且不返回最后一次位置；验证用例覆盖四个分支。
- [x] 5.4 Redis 不可用降级：实时位置读取失败返回「位置暂不可用」且不返回 `500`，轨迹写入与心跳受理不受影响（仅去重降级为不去重）；验证用例以注入异常的 fake 存储断言响应码与文案。

## 6. 轨迹查询

- [x] 6.1 实现 `GET /delivery/orders/{orderId}/track`：由服务端按订单创建时间定位轨迹数据、支持 `cursor`/`limit`（默认 200、上限 500），返回 `points[]`（含每点 `hash`）、`hash`、`chainHead`、`chainTail`、`nextCursor`、`hasMore`；验证用例覆盖「3 点 + `limit=2` 分段与游标」「无轨迹返回 `200` 与空数组」。
- [x] 6.2 授权：非本单买家查询轨迹 `403+2002`；验证用例断言响应体不含任何轨迹点字段。
- [x] 6.3 轨迹定位不接受客户端时间/月份参数：契约不声明该参数，服务端显式忽略同名查询参数；验证用例断言「传入错误月份参数仍返回正确轨迹」。

## 7. 取货与送达上报

- [x] 7.1 实现 `POST /delivery/rider/orders/{orderId}/status`：仅本单骑手（否则 `403+2002`）；`PICKUP` / `DELIVERED` 校验与取货点、送达点距离在 `DELIVERY_GEOFENCE_RADIUS_M` 内（超出 `422+3007` + `GEOFENCE_FAILED` 且状态不变）；`DELIVERED` 成功后置 `DELIVERED` 并写 `RIDER_DELIVER` 事件、`PICKUP` 写 `RIDER_PICKUP`；验证用例覆盖「围栏内成功」「围栏外拒绝且状态不变」「非本单骑手拒绝」「非法状态 `3007`」。
- [x] 7.2 送达后联动：`DELIVERED` 之后 `rider-location` 必须返回 `422+3007`（与 5.3 同一条闸门，不新增分支）、Redis `current_order_id` 清空；验证用例端到端断言一次。
- [x] 7.3 围栏半径可配：临界值内成功、临界值外拒绝；验证用例把 `DELIVERY_GEOFENCE_RADIUS_M` 分别设为 0 与极大值断言两种走向。

## 8. 端侧与演示脚本

- [x] 8.1 `apps/miniprogram/src/demo/routes.ts` 删除 DELIVERY 两条路由、`DEMO_ROUTES` 收敛为空、移除 P-09 的「演示数据」标注与对应 `DEMO_ROUTE_META` 引用；验证 `pnpm --filter @minsheng/miniprogram test` 退出码 0，且用例断言 `DEMO_ROUTES` 长度为 0。
- [x] 8.2 P-09 取数改走真接口（进入拉一次 `getOrdersTrack`、轮询 `getOrdersRiderLocation`、末站进 `isLocationCutOff` 终态、`riderName` 缺失时按缺省处理）；验证 `use-logistics` 用例断言请求路径与终态，且不再依赖演示构建器。
- [x] 8.3 新增 `scripts/delivery-rider-demo.mjs`：造 1 条 `DELIVERING` 订单（走内部建单）→ 沿 10~20 点折线每 2s `POST /delivery/rider/location` → 终点 `POST .../status {action:DELIVERED}`，直连 `http://localhost:8084` 并带 `X-User-Id`（= 该单 `rider_account_id`）；验证本地实跑一次，输出「12 次心跳 + 1 次送达」，随后买家查询返回 `422+3007`。

## 9. 网关与文档回写

- [x] 9.1 `services/gateway/src/main/resources/application.yml` 的 `id: delivery` 路由 `ready: false → true`，同批更新 `GatewayOpsControllerTest` 与 `GatewayImplementedServiceRoutesIntegrationTest` 中「delivery 保持 false」的断言（`/api/v1/delivery/internal/**` 仍被网关拦截的用例保持）；验证 `mvn -q -B -pl services/gateway -am verify` 退出码 0，且 `GET /gateway/routes` 中 `delivery` 就绪位为真。
- [x] 9.2 更新 `services/delivery/docs/README.md`：实现程度改为「4 公开 + 1 内部已落地、其余 34 个未交付」，写明四态不可达、SSE/抽稀/分表未实现、`riderName` 本期不返回；验证 `node scripts/check-doc-consistency.mjs` 退出码 0（契约版本与 operation 计数 38 仍一致）。
- [x] 9.3 同步 `docs/api/04-接口文档.md` §七 与 `docs/architecture/02-架构与服务职责.md` §2.7：三处对「4 公开 + 1 内部」的表述一致，删除「38 个一个都没落」类陈述；验证三处各命中「4 个公开」或「4 公开」，且 `grep -c "一个都没落" docs/architecture/02-架构与服务职责.md` = 0。
- [x] 9.4 回写 `docs/联调口径/pending.md`：`P-34` 改「契约 + DELIVERY 已落地、待 TRADE 取货点」（部分收口，不关闭），`P-05` 收口为「路由 `ready: true`」，`P-02` 标注「本期不涉及金额字段」；`docs/联调口径/changelog.md` 记一行；验证 `node scripts/check-doc-consistency.mjs` 退出码 0 且 `grep -c "P-34" docs/联调口径/pending.md` ≥1。
- [x] 9.5 在 `BASELINE.md` 新增「implement-delivery-realtime」一节，登记日期、环境、各门禁用例数与退出码；验证 `Select-String -Path BASELINE.md -Pattern "implement-delivery-realtime"` 命中 ≥1。

## 10. 集成验证

- [x] 10.1 跑全量门禁：`mvn -q -B verify`、`mvn -q -B -pl services/_common,services/acc,services/cred verify`、`DELIVERY_IT_MYSQL=true mvn -B -pl services/delivery test`、`node scripts/check-java-layering.mjs --service delivery`、`node scripts/check-contract-drift.mjs`、`node scripts/check-handwritten-api-types.mjs`、`node scripts/check-doc-consistency.mjs`、`node scripts/check-doc-contract-status.mjs`、`pnpm test`、`openspec validate --all --strict` 全部退出码 0。
- [x] 10.2 对 5 个 operation 做真实请求冒烟（4 公开 + 1 内部），每条含至少一条失败分支（`403+2002` / `422+3007` / `429+2004` / `400+1001` / `409+3008`），响应码与关键字段记入 `BASELINE.md`，且 5 条均无 `404`/`501`。
- [x] 10.3 端到端联调一条动线：种子建单 → 脚本心跳 → 买家查询可见 → 置送达 → 买家再查得 `422+3007/LOCATION_NOT_VISIBLE` → 轨迹查询返回完整点集与可校验链哈希；把两条 `curl`/脚本命令与输出记入 `BASELINE.md`。
- [x] 10.4 `openspec validate implement-delivery-realtime --strict` 退出码 0；`openspec status --change implement-delivery-realtime` 四个工件均为 `done`。

## Workflow follow-up

- 归档前把 delta 的 7 条要求合入 `openspec/specs/delivery-service/spec.md`，主 spec 的 `## Purpose` 不得留占位。
- 归档时复核 `README.md`、`docs/api/04` §七、`docs/architecture/02` §2.7 三处的交付面与「不做清单」完全一致。
- 归档后回写 `AI_DEV_LOG/` 当日文件（产出物 + 验证证据）。