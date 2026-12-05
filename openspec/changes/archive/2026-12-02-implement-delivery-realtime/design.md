# Design

## Context

见 `proposal.md`「Why」。设计必须落在四份既有定档口径之内，不重新决策它们：

| 口径来源 | 对本设计的约束 |
|---|---|
| `docs/adr/03-裁剪说明.md` §二 | delivery 降级为骨架，`下单/接单/调度/运力` 35 个接口不做 |
| `docs/design/12-实时物流方案.md` | 3 个公开接口 + 1 个内部建单；单表化简、同步入链、5s 轮询兜底 |
| `services/delivery/docs/openapi.yaml` v1.2.0 | 字段名、错误码（`3007`+`DeliveryErrorDetail.reason`）、路径一律不改名 |
| `services/delivery/docs/er.md` | 4 张表的列定义、哈希链公式、`orderCreatedAt` 路由口径 |

现状（2026-11-30 实测）：服务只有 `DeliveryApplication` + `HealthController` + `application.yml` 三个文件；`pom.xml` 只依赖 `spring-boot-starter-web`；网关 `id: delivery` 路由已存在但 `ready: false`；契约 38 个 operation 与 apifox 产物的漂移检查当前为绿（38/38）；小程序 `DEMO_ROUTES` 仅剩 DELIVERY 两条。

关键结构性缺口（本设计必须处理，不能绕过）：

1. `POST /delivery/internal/orders` **不在契约里**，TRADE 的建单出口只能是 `NoopDeliveryPort`（`P-34`）。
2. `er.md` 的取货点/收货点坐标列为 `NOT NULL`，而 TRADE 只有文本地址、商家取货点接口尚不存在。
3. `RiderLocationReport` 只有 `{orderId,lng,lat,at}`，没有 `riderId`；本档不建 `rider_profile`，因此没有「账号 → 骑手」映射。

## Goals / Non-Goals

**Goals:**

- 5 个 operation（4 公开 + 1 内部）在 `services/delivery` 真实可跑，数据落 MySQL + Redis，错误码与契约逐字一致。
- 「送达即切断」可被一条命令复现：心跳 → 买家可查 → 置送达 → 买家再查得 `422 + 3007 / LOCATION_NOT_VISIBLE`。
- 轨迹哈希链可独立重算校验，并发写不断链。
- 小程序 P-09 去掉演示通道，改打真接口。

**Non-Goals:**

- 不做其余的报价、下单、接单、派单、改派、催单、退款、调度看板、运力管理（共 **34 个公开 operation**；`paths` 实测 38 个公开 operation，落地 4 个，故余额 34 —— 前期口径写「33」是少算了一个，以实测为准，见 R23）。
- 不建 `rider_profile` / `delivery_alert`，不接 ACC/CRED/SETTLE/DASH/TICKET 任一出向依赖。
- 不做 SSE、不做 Douglas-Peucker 抽稀、不做按月分表（三处均在契约与文档显式标注未实现）。
- 不改 TRADE 代码，不动 TRADE 的两跳验收兼容分支。

## Decisions

### D1 交付面锁定为 4 公开 + 1 内部

依据 ADR-03 §二与 design12 §一，不再重复论证。新增的第 4 个公开接口是 `POST /delivery/rider/orders/{orderId}/status`：design12 §七 的演示脚本本就要「到达终点后 POST 一次状态=送达」，而 §二 只列了 3 个接口，是文档自身的不一致；不补它，「送达即切断」永远走不到。

- **备选**：只做 3 个（拒绝：链路无法闭环）；用内部端点推进状态（拒绝：脚本要携内部 Token，与「前端直连 GPS」口径矛盾）。

### D2 内部建单要求坐标必填，本期用种子脚本造单（2026-11-30 用户裁决）

`er.md` 的坐标列为 `NOT NULL`，DELIVERY 侧不伪造坐标。内部建单契约因此要求 `merchantPickup{detail,lng,lat}` 与 `address{detail,lng,lat}` 必填；TRADE 当前给不出（取货点接口不存在、订单只有文本地址），故本期 TRADE 不接入，演示订单由种子脚本产生。

- **备选**：坐标改可空（拒绝：需「先加列后收紧」的破坏性迁移口径，且会让「取货点/送达点」在数据上永久失真）；不做内部建单（拒绝：DELIVERY 日后接入没有约定面，`P-34` 无法推进）。
- **后果**：`P-34` 只能**部分收口**——契约与 DELIVERY 侧落地，TRADE 侧仍阻塞在取货点数据源，登记表必须如实写。

### D3 骑手身份用 `delivery_order.rider_account_id`

`delivery_order` 增 `rider_account_id bigint`（可空 = 待分配）。骑手类接口校验 `X-User-Id == rider_account_id`，不等即 `403 + 2002`。`rider_id`（`r_` 前缀业务号）保留为展示与派单凭据，本期由建单写入固定演示值。

- **备选**：建最小 `rider_profile`（拒绝：多 1 表 + 1 套档案能力，超出「最小真链路」，且 `L-05` 运力管理属 34 个不做项）；只看 `X-User-Role=RIDER`（拒绝：等于任何骑手账号可写任意订单，留下 IDOR，与 `er.md` 越权口径冲突）。
- **后果**：`RiderRealtimeLocation.riderName` 本期不返回（契约非必填），前端必须按缺省处理，不得显示占位假名。

### D4 建单即为 `DELIVERING`，写系统事件留痕

内部建单直接落 `status=DELIVERING`，并写一条 `STATUS_CHANGE`（`operator_type=SYSTEM`）事件，`reason` 注明「演示口径：跳过支付/接单/备货，见 P-34」。

- **备选**：建单 `READY` + 内部派单端点（拒绝：内部口变 2 条，且 `dispatch` 与 34 个不做项里的 `assign` 语义会长期混淆）；完整状态机（拒绝：需 3 条内部口 + SETTLE 回调联动，本期性价比为零）。
- **后果**：`PENDING_PAYMENT`/`PENDING_ACCEPT`/`PREPARING`/`READY` 四态在本期不可达，必须在 `README` 与契约描述里写明「本期仅 `DELIVERING`/`DELIVERED`/`CANCELLED` 可达」。

### D5 四表单表 + 保留 `@ShardingKey`，不做抽稀（用户裁决）

`delivery_order` / `delivery_order_event` / `delivery_track` / `delivery_track_anchor` 均建单表，Mapper 上保留 `@ShardingKey(orderCreatedAtField=...)` 声明但不启用按月路由；不实现 Douglas-Peucker。

- **备选**：单表 + 实现 10m 抽稀（拒绝：契约原描述已标「★待标定」，本期无数据量压力，抽稀属可后补的纯函数）；真按月分表（拒绝：+1~1.5 天且需跨月用例，与 design12 §4.3 的既定简化相反）。
- **后果**：与 `er.md` §5.2 的分片矩阵**暂时不一致**，两处都要标注「本期单表，列名与注解已按分表预留」；契约中「抽稀 10m / 每段 200 点」改为「本期不抽稀，仅 `limit` 分段」。

### D6 SSE 本期不做，契约标注「开关后置」

`GET .../rider-location` 只实现 JSON 一次性返回，前端 5s 短轮询兜底；契约保留 `Accept: text/event-stream` 描述但加「本期不实现，开关后置」，不删结构（避免破坏性升版）。

- **备选**：做双模（拒绝：+0.5~1 天，且演示价值低于「送达即切断」）；删掉 SSE 段（拒绝：破坏性修订，要升版并重导产物，收益只是文本更干净）。

### D7 TRADE 侧不动

`NoopDeliveryPort` 保持不变，两跳验收兼容继续存在。理由：D2 已决定坐标必填，TRADE 接了也只能传占位值；`trade/openapi.yaml:385` 明写「回调补齐后必须删除该兼容分支」，删除动作必须与真实到货回调节点同批发生，本期没有该节点。

- **备选**：接占位坐标（拒绝：会写出假坐标，且污染 `P-34` 的收口证据）；顺带补 TRADE 取货点接口（拒绝：跨服务扩期，且取货点数据本身无权威来源）。

### D8 建单幂等以数据库唯一索引为准

`delivery_order` 增 `trade_order_id` + `uk_trade_order` 唯一索引，与 `Idempotency-Key` 双保险：请求头缺失 → `400 + 1001`；命中唯一索引 → 返回既有配送单。正确性不依赖 Redis。

- **备选**：仅 Redis 幂等（拒绝：与 TRADE 的教训一致——`trade_write_idempotency` 落库就是为了不让正确性依赖缓存）；仅请求头（拒绝：重放不同键仍会建出第二单）。

### D9 同单轨迹串行用数据库行锁，不用 Redis 锁

写轨迹前对 `delivery_track_anchor` 该 `(order_id, month)` 行 `SELECT ... FOR UPDATE`，同事务内追加轨迹点并更新 `last_hash`。

- **备选**：Redis 分布式锁（拒绝：Redis 不可用时会阻断核心写入，而写库本身可用；本期单库单表无跨实例写冲突压力）。
- **后果**：写路径事务变长（一条 INSERT + 一行 UPDATE），心跳接口的 P95 目标仍远低于 500ms。

### D10 `_common` 的 `StringRedisOps` 增 `set(key,value,ttl)`

现有接口只有 `incr/expire/get/getDel/setNx/eval`，无「覆盖写 + TTL」，而心跳必须每次刷新同键。

- **备选**：用 `eval` 写 Lua（拒绝：把简单 SET 藏进脚本，可读性与可测性都差）；DELIVERY 直接注入 `RedisTemplate`（拒绝：绕过 `_common` 唯一机制库，后续换连接实现要改两处）。
- **后果**：改动落在 `services/_common`，必须跑 ACC/CRED 回归（两者都依赖该库）。

### D11 心跳去重用 `setNx` + 1 秒 TTL

`setNx("rider:hb:{riderId}", 服务端毫秒时间戳, 1)` 失败即 `429 + 2004`，且不追加轨迹点。

### D12 演示脚本用 Node，直连服务端口

脚本直连 `http://localhost:8084`（不经网关，避免 JWT），携带 `X-User-Id` = 该演示订单的 `rider_account_id`。放 `scripts/`，不打包进服务。

- **备选**：经网关（拒绝：需真实 ACC 会话与 JWT，演示环境依赖过重）；Python（拒绝：仓库脚本门禁与 CI 都是 Node，统一更省事）。

### D13 网关 `ready` 翻转与断言同批改

`ready: false → true` 必须与三个既有断言同批更新：`GatewayOpsControllerTest`（`delivery` 保持 false 的断言）、`GatewayImplementedServiceRoutesIntegrationTest`（路由清单与 `timeout` 元数据）。`/api/v1/delivery/internal/**` 仍被网关拦截（既有用例 `assertBlocked` 保持）。

### D14 与环境变量口径

新增变量按既有命名惯例（对齐 E-23/E-48）：`DELIVERY_DB_URL` / `DELIVERY_DB_USER` / `DELIVERY_DB_PASSWORD` / `DELIVERY_REDIS_URI` / `DELIVERY_INTERNAL_TOKEN` / `DELIVERY_GEOFENCE_RADIUS_M`（默认 200）/ `DELIVERY_HEARTBEAT_DEDUPE_SECONDS`（默认 1）/ `DELIVERY_RIDER_LOC_TTL_SECONDS`（默认 60）。每个变量必须在 `docs/联调口径/env.md` 有 `E-` 条目，且写入 `services/delivery/.env.example`（`delivery-baseline` 的硬要求）。

## Risks / Trade-offs

- [坐标数据源断链，`P-34` 无法真正关闭] → 本期用种子单演示，登记表写「部分收口」；`README` 与 `docs/architecture/02` 不得出现「已建单/已联调」措辞。
- [无 `rider_profile`，`riderName` 恒空] → 字段保持 optional，小程序按缺省分支处理；不做占位假名。
- [`_common` 改接口波及 ACC/CRED] → 只加方法不改签名，`mvn -pl services/_common,services/acc,services/cred verify` 必跑。
- [单表与 `er.md` §5.2 分片矩阵不一致] → 两处同时写「本期单表、注解已预留」，并由 `check-doc-consistency` 兜住版本/计数。
- [34 个未实现 operation 被误记为已交付] → 契约逐条加「本期未交付」标注，README 写「4 公开 + 1 内部」，`BASELINE.md` 只登记真实跑过的数字。
- [Redis 不可用时心跳 500] → 实时位置读取失败返回「位置暂不可用」+ 最后已知点，不返回 500（design12 §九）；轨迹写入不依赖 Redis，仅去重降级为不去重。
- [客户端 `at` 可伪造] → 哈希链与去重一律用服务端时间，`at` 只作记录字段。

## Migration Plan

1. 契约先行：改 `openapi.yaml` → 重生成 `delivery.d.ts` 与 `openapi.apifox.json` → `check-contract-drift` 绿（此后第 3 步前服务侧仍返回 404，属预期）。
2. 建表：`V1__delivery_schema.sql` 纯新增 4 表（无历史数据、无回填），`delivery_order` 含 `trade_order_id` / `rider_account_id` 与 `uk_trade_order`。
3. 服务实现 → 本地 `SERVER_PORT=8084` 起服务，用种子脚本跑通「建单 → 心跳 → 买家查 → 送达 → 买家再查被拒」。
4. 网关 `ready: true` + 断言更新，`GET /gateway/routes` 中 `delivery` 就绪位为真。
5. 端侧：删除 2 条演示路由与「演示数据」标注，P-09 改打真接口。
6. **回滚**：全部为新增（表、接口、文件），回滚 = 恢复 `ready: false` + 还原端侧 `DEMO_ROUTES` + 停用新接口；无数据迁移、无破坏性 DDL，不需要双写或回灌。

## Open Questions

- 取货点坐标的权威来源（TRADE 商家配送档案接口由谁定档）——不影响本期，`P-34` 保持登记。
- 围栏半径阈值 200m 的运营标定值——本期可配（`DELIVERY_GEOFENCE_RADIUS_M`），标定后只改配置。
- 真实骑手端后台持续定位在小程序的权限清单——design12 §九 已登记，本期用脚本代替。
- `chainHead` 是否需要在 `TrackResult` 里由服务端返回真实链头（契约已声明可选）——本期返回锚点前可推导值，若验收不要求可留空，归档前复核。

## Rulings（实施期裁决，2026-11-30）

> 实施过程中文档未定、由父 agent 当场裁决并留痕的条目。子 agent 无权改工件，裁决一律由父 agent 回写本节。

| 编号 | 裁决 | 依据 | 猜错的代价 |
|---|---|---|---|
| R1 | 本机无 Redis：`DELIVERY_REDIS_URI` 为空时由装配层退到内存实现，配置键用 `delivery.redis.uri`（不设 `spring.data.redis.url`，Boot 3.5.0 空值即抛 `RedisUrlSyntaxException` 使启动失败） | 实测：空 `spring.data.redis.url` → `CONTEXT_FAIL`；ACC/CRED 已有「未配置 Redis → `InMemoryStringRedisOps`」先例 | 本地冒烟起不来，或被误当多副本安全 |
| R2 | `StringRedisOps.set(key,value,ttlSeconds)` 以 **`default` 方法**加在接口上（默认抛 `UnsupportedOperationException`），只在 `LettuceStringRedisOps` 与 DELIVERY 内存实现覆盖 | D10；ACC/CRED/PROD/TRADE/PROFILE 共十余个实现类，加抽象方法会让全仓编译红 | 别处「以为能 set、实际抛异常」，故 javadoc 必须写明 |
| R3 | 真库口径 `jdbc:mysql://127.0.0.1:3307`、root 空口令（与 TRADE 一致）；只约束示例值与说明文本 | 本机 3307 实例在位；`TRADE_IT_MYSQL` 既有口径 | 示例值写成 3306，联调者连错端口 |
| R4 | 内部建单必填 = `tradeOrderId` / `consumerId` / `merchantId` / `riderAccountId` / `merchantPickup{detail,lng,lat}` / `address{detail,lng,lat}` / `items[{itemId,qty}]`；**不含** `totalAmount` / `deliveryFee`，两列 `NOT NULL DEFAULT 0.00` 占位 | D2/D3/D4/D8 + `er.md` §6.1 的 NOT NULL 列；R-01 不沉淀资金；`P-02` 保持「本期不涉及金额」 | 契约与服务端入参不一致，4 组被迫自拟字段名 |
| R5 | `info.version` 升 `1.3.0`；README「契约版本」由任务 9.2 同批同步（9.2 前 `check-doc-consistency` 临时红属预期） | proposal Impact「v1.2.0 → v1.3.0」 | 版本与派生物不一致，归档时对不上 |
| R6 | `DELIVERY_IT_MYSQL` 开关归任务 3.1，2.1 只声明 Flyway locations | 对齐 `TRADE_IT_MYSQL` 口径 | 真库用例无处门控 |
| R7 | 不同步 PDD：`docs/design/产品设计文档.md` 在仓库不存在，真实源在 `.gitignore:105` 忽略的 `docs/_source/` | 仓库现状 | 改了也进不了库，白费一次同步 |
| R8 | `trade_order_id varchar(64) NULL` + `UNIQUE KEY uk_trade_order`（NULL 不参与唯一判定），内部建单必传 | D8；给未来无交易单号直下单留口 | 出现无交易单号的配送单 |
| R9 | 契约示例用 TRADE 真实前缀 `O-`（`OrderNumbers.PREFIX`） | `services/trade` 号段口径 | 文档示例与真实单号对不上 |
| R10 | `rider-location` 返回 `422+3007` 即终态：停止轮询、清空 `position`、不再渲染上次经纬度；网络/500 走「位置暂不可用」并继续轮询 | spec「送达后立即切断」；D6 短轮询 | 送达后仍显示骑手位置，等于没切断 |
| R11 | `riderName` 缺失按缺省文案，不显示占位假名、不据此判整块失败 | D3 后果 | 假名与「已接入运力」的误读 |
| R12 | 授权最小改写 `demo/{contract,seed,transport}.spec.ts`（只改演示路由/P-09 演示块相关断言，保留「DELIVERY 两条路径不再命中」反断言；删除用例须逐条说明） | 8.1 要求 `DEMO_ROUTES` 为空且整套用例绿 | 只删不补，演示通道回归时无人发现 |
| R13 | `DELIVERY_DB_URL/USER/PASSWORD` 三项 `${VAR:}` 空默认、未注入即启动失败（fail-closed） | `E-52` 登记口径；不把 root/空口令固化成仓库默认 | 「以为能起、实际带默认口令连库」 |
| R14 | 内部端点鉴权头统一 `X-Internal-Token`（`required`），不用 `Authorization: Bearer` | TRADE `openapi.yaml:1767/1781` 与 `E-07/E-35/E-44` 既有口径 | 照登记表注入全 401 |
| R15 | 小程序 P-09 保留既有 2s 轮询（`POLL_INTERVAL_MS`），契约与 D6 的「5s」按「≤5s 短轮询」理解 | `docs/02` §十 已登记；2s 更快且不改既有实现 | 为对齐字面改成 5s 属无收益改动 |
| R16 | 分表注解按 `_common` 现有属性落地（`businessKeyField="orderId"` + `createdAtField="createdAt"`），不虚构 `orderCreatedAtField` | `_common` 已冻结、注解无该属性；任务文本写作 `orderCreatedAtField` 属笔误 | 伪造属性会让 `_common` 破冻结；启用月表时须按 `createdAt` 路由 |
| R17 | `uk_trade_order` 保持 `trade_order_id` 单列全局唯一（`er.md` §7.1 原文） | 本期单表；全局唯一让「同一交易单只可能有一张配送单」在分表前也是硬约束 | 启用月表后需改为 `(trade_order_id, month)`，届时会放宽跨月唯一 |
| R18 | 内部建单 `409+3008`（同键不同意图）用 `StringRedisOps` 存 `delivery:idem:{Idempotency-Key} → tradeOrderId` 指纹（TTL 24h），同键不同指纹即冲突；Redis 不可用时跳过该守卫 | D8「正确性不依赖 Redis」——该守卫只防误用，正确性锚点仍是 `uk_trade_order`；与 D11 用 Redis 做去重同一姿态 | 守卫在无 Redis 时退化，但不会造出第二张配送单 |
| R19 | 全服务统一：**缺 `X-User-Id` → `401+2001`**，**头存在但非本单当事人 → `403+2002`**（含买家查轨迹/实时位置、骑手上报） | `docs/api/04-接口文档.md:244/266`「服务只信任网关注入的头，缺失即 401+2001」；G11 的心跳与实时位置已如此 | 同服务内两种鉴权语义并存，联调时 401/403 断言互相打架 |
| R20 | 轨迹分页用 `(at, track_id)` 键集游标（`cursor` 为服务端 opaque 串）；`limit` 默认 200、`>500` 截到 500、`<=0` 与非法 `cursor` → `400+1001` | 契约只声明参数与上限；`er.md` §6.3 无 `seq`/`prev_hash` 列，排序只能落在既有列上 | 静默回首页会让客户端翻页死循环；不截断会让单次查询失控 |
| R21 | `TrackerResult.hash` = `chainTail` = `delivery_track_anchor.last_hash`，`chainHead` = `HashChainService` 创世哈希；无锚点时三字段整体省略 | 契约把 `hash` 标为必填但未标 nullable；「锚点前可推导值」见 Open Questions 末条 | 返回 null 会破坏「每段可校验」的客户端契约 |
| R22 | Redis `rider:loc:{rider_id}` 的 JSON 值内补 `updated_at`（键名与其它字段不变） | 契约 `RiderRealtimeLocation.updatedAt` 必填，而 `er.md` §6.6 未列该字段 | 买家侧拿不到更新时间；`er.md` §6.6 需回写（已排给文档组） |
| R23 | 交付面计数以实测为准：`services/delivery/docs/openapi.yaml` 的 `paths` 有 **38 个公开 operation**，本期落地 **4** 个，其余 **34** 个未交付；内部 operation 在 `x-external-interfaces` 中，不计入 38 也不计入 34 | 实测 `paths` operation 计数 38（`check-contract-drift` 亦报 38/38）；前期「33」为少算一个 | 文档写 33 会让「38 = 4 + 33」对不上，评审一算就穿 |