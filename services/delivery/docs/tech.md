# 配送服务（delivery）技术文档

> 本文只回答「这个服务长什么样、请求怎么走、东西存在哪、坏了怎么办、还欠什么」这一层问题。
> 字段级事实看契约，表结构级事实看 `er.md`；本文不复述二者，只在需要时给出结论与指路。

## 1. 文档元信息

| 项 | 内容 |
|---|---|
| 服务码 | `delivery`（与服务目录 `services/delivery` 同名） |
| 文档路径 | `services/delivery/docs/tech.md` |
| 服务类型 | 有库 Java 服务（Java 17 + Spring Boot，端口 8084），因此 14 章 + 附录全章齐备 |
| 文档状态 | 与当前实现同步：4 个公开 operation + 1 个服务端间内部 operation 已交付；未交付 34 条，逐条见 §7.3 |
| 本文的边界 | 写结构、链路、机制、非功能、运维、债；不写接口字段、表结构、契约规模、用例数量与未实测的性能数字 |
| 最近核对 | 2026-12-07，按仓库内代码、`README.md`、`er.md`、`openapi.yaml`、`db/migration/` 与构建配置逐项复核 |

### 1.1 唯一出处表（六行固定）

正文所有可漂移的数字与事实都从这六处取值；本文与它们是单向依赖——正文引用出处，不反向定义事实。

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | `services/delivery/docs/openapi.yaml` |
| 库表 | `services/delivery/docs/er.md` |
| 服务定位与边界 | 同服务 `README.md` |
| 端口与环境变量 | `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

### 1.2 裁剪声明汇总

本服务持有关系库、且是 Java 进程，按 14 号规范的裁剪规则**没有需要裁剪的章节**：§5 领域模型与 §8 数据与存储均按实填写，不写裁剪说明。

需要读者注意的边界不是「章被裁掉」，而是「章内某些内容按规范就不该出现在这里」：

- 接口字段、错误码全集、请求/响应 schema → `openapi.yaml`；本文只给 operation 级结论。
- 表字段、字段类型、索引 DDL → `er.md` 与 `db/migration/`；本文只给表名、分片键、索引要点与事务边界。
- 契约规模、operation 总数、用例数量 → 一律不复述；本文只给「已交付 / 未交付」的交付面结论。
- 吞吐、延迟、容量 → 仓库内没有本服务的压测记录，出现处一律写「待补充」（见 §10.4）。

### 1.3 阅读顺序建议

第一次接触本服务：§2（它管什么）→ §3（整体形状）→ §6（五条主链路）→ §7（哪些能用、哪些不能用）。
要排障：§12（可观测与运维）→ §6 对应链路 → §9（鉴权、幂等、降级口径）。
要接着做：§7.3（未交付清单与原因）→ §8.6（数据缺口）→ §14（技术债与去向）。

## 2. 服务定位与边界

### 2.1 一句话定位

DELIVERY 负责「同城即时配送」这条业务链：配送单的创建与状态推进、骑手位置心跳与轨迹存证、买家侧的实时位置与轨迹查询，以及取货/送达的围栏校验。它是配送域写入口，但**不是**交易、结算、账号、信用、预警或出证体系的权威；完整定位（需求编号、里程碑、三端分布）以同服务 `README.md` §1 为准。

### 2.2 本服务负责什么

| 职责 | 落点 | 现状 |
|---|---|---|
| 服务端间建单 | 内部 operation，`X-Internal-Token` + 幂等键 | 已交付 |
| 配送单状态推进 | 订单表 + 事件表留痕 | 只有 `DELIVERING → DELIVERED` 一条前进边可达 |
| 骑手位置心跳 | Redis 实时位置 + 轨迹哈希链 | 已交付 |
| 买家实时位置查询 | 配送中授权可见、送达即切断 | 已交付 |
| 轨迹分段查询 | 按服务端订单月定位，键集分页 | 已交付 |
| 取货/送达上报 | 围栏校验 + 事件留痕 | 已交付 |
| 轨迹存证 | 只增不改 + SHA-256 哈希链 + 链锚点 | 已交付（同步写，未接 MQ） |

### 2.3 本服务明确不负责什么

| 不负责的事 | 归属 | 本服务的处理 |
|---|---|---|
| 金额、定价、结算与退款 | SETTLE | 建单不含金额，两列占位；不计算、不结算 |
| 交易订单、商家、商品 | TRADE / PROD | 只存业务号与快照，逻辑关联、不建外键、不读对方库 |
| 账号、实名、登录态 | ACC | 只存内部账号 ID，身份由网关注入 |
| 骑手信用权威 | CRED | 未接信用事件；履约/超时/投诉数不以本服务为准 |
| 异常预警聚合与推送 | DASH | 无预警表、无预警接口（§8.6、§14） |
| 轨迹出证、纠纷仲裁 | TICKET | 只保证链可查，不建第二套出证体系 |
| 地图导航、GPS 采集 | 前端直连 | 只收坐标、只存坐标，不代理地图调用 |
| 地址簿 CRUD | 前端本地存储 | 只接收下单地址快照，不建地址簿表 |
| 派单算法 | 人工派单（设计口径） | 派单接口整体未交付（§7.3） |

### 2.4 上下游与协作方向

| 方向 | 对端 | 通道 | 现状 |
|---|---|---|---|
| 入站 | 小程序 / 演示脚本 → 网关 | HTTPS，`/api/v1/delivery/**` 经网关重写为 `/delivery/**` | 网关路由就绪标记为 `true` |
| 入站 | TRADE → DELIVERY | 服务间直连内部 operation，不经网关；口径见 `C-20` | 建单侧已交付；调用方是否真实发起以其自身变更为准 |
| 出站 | 无同步出站调用 | — | 本期没有 HTTP 客户端、没有 MQ 生产者；CRED / DASH / TICKET / SETTLE 的联动均为设计保留 |
| 读依赖 | MySQL | JDBC（MyBatis-Plus + Flyway） | 启动强依赖，数据源未注入即启动失败 |
| 读依赖 | Redis | Lettuce（`_common` 的 `StringRedisOps`） | 可选依赖；为空时退到进程内实现，仅单实例语义 |

### 2.5 本期交付面（一句话结论）

- 公开 operation：**已交付 4 个**，即位置心跳、买家实时位置、轨迹查询、骑手取货/送达上报。
- 服务端间 operation：**已交付 1 个**，即内部建单。
- 其余 **34 个未交付**，逐条路径、方法与原因见 §7.3；未交付的请求在 MVC 层没有映射，统一返回 `404 + 3006` 且 `data=null`，**不伪造成功响应**（§7.4）。
- 网关侧 `delivery` 路由就绪标记已为 `true`，但「路由就绪」只说明转发可达，不代表 34 个未交付 operation 可用。

### 2.6 平台红线的落地位置

| 红线 | 在本服务的落点 |
|---|---|
| R-03 位置/轨迹分级授权 | 实时位置与轨迹只对**本单买家**开放；位置只在 `DELIVERING` 期间可见，离开配送中一律 `422 + 3007`（`LOCATION_NOT_VISIBLE`），不返回「最后一次位置」；运营侧位置接口本期未交付 |
| R-07 敏感个人信息保护 | 收货人电话、骑手证件/手机号/车牌等列按密文列设计（`er.md` 口径）；本期建单不写收货人姓名与电话，加密写入路径尚无代码入口，属已登记缺口（§14） |
| P-02 存证只增不改 | 轨迹表只追加；哈希链链尾落锚点表；应用层不提供修改/删除轨迹的入口 |
| R-01 不重复建结算/存证体系 | 不建余额、账单、结算表；金额两列占位；出证复用 TICKET 的设计口径 |

## 3. 架构总览

### 3.1 整体形状

```
小程序 P-09 / 本地演示脚本
        │  HTTPS  /api/v1/delivery/**
        ▼
   gateway（验签、注入 X-User-Id、路径重写、路由超时）
        │  /delivery/**            （内部前缀 /api/v1/delivery/internal/** 被网关直接 404）
        ▼
┌─────────────────────────────── delivery :8084（单进程） ───────────────────────────────┐
│  controller/      4 个公开端点 + 1 个内部端点 + 统一错误出口（@RestControllerAdvice）   │
│  application/     order（建单/状态）、location（心跳/查询）、track（入链/分段查询）     │
│  domain/          错误码与原因、业务异常、Haversine 距离、轨迹行数据归一                │
│  repository/      MyBatis-Plus Mapper（4 张单表；@ShardingKey 仅声明、不启用路由）      │
│  config/          配置绑定与启动期校验、Redis 出口装配、只讲 JSON 的内容协商            │
└───────────────┬───────────────────────────────────────────────┬───────────────────────┘
                │                                               │
                ▼                                               ▼
   MySQL（共享主库，delivery_ 前缀，4 张单表）          Redis（rider:loc:{rider_id} / rider:hb:{riderId}）
   轨迹链：delivery_track + delivery_track_anchor        实时位置与心跳去重；为空时退进程内实现
                ▲
                │ 服务间直连（不经网关）
        TRADE ──┘  内部建单（X-Internal-Token + Idempotency-Key）
```

一句话：**一个 Spring Boot 进程、一个共享主库、一个可选 Redis，没有 MQ、没有独立缓存层、没有跨服务同步编排**。实时位置链路是同步写库的，这一点决定了它的降级与容量口径（§6.2、§10）。

### 3.2 进程内组件

| 组件 | 职责 | 不做什么 |
|---|---|---|
| `controller` | 读身份头、收参数、调用用例、包统一信封 | 不含状态判定、不触库、不触 Redis |
| `application`（order / location / track） | 三条用例族的编排、事务边界 | 不拼 SQL、不做 HTTP、不判归属（归属在各用例） |
| `domain` | 错误码与原因、业务异常、距离算法、轨迹行数据 | 不依赖 Spring Web、不依赖 Mapper |
| `repository` | 4 张表的读写与行锁语句 | 不做业务判断 |
| `config` / `infrastructure` | 配置绑定与 fail-fast、Redis 选型、内容协商；无 Redis 时的进程内实现 | 不承载业务分支、不提供多副本一致性 |

### 3.3 外部依赖与失败姿态

| 依赖 | 必要性 | 不可用时的行为 |
|---|---|---|
| MySQL | 启动强依赖 | 数据源未注入即启动失败；运行期 SQL 失败 → `500 + 5000` |
| Redis | 可选 | 退进程内实现并 WARN；多副本下位置/去重不跨实例，**生产必须注入** |
| 网关 | 部署依赖 | 客户端到不了本服务；本服务自身不感知 |
| 地图 / GPS | 前端依赖 | 本服务无感知：没有坐标无法建单，没有心跳就没有位置 |

### 3.4 关键架构取舍

1. **同步入链，不接 MQ**：一次心跳里完成「Redis 覆盖写 + 轨迹事务入链」，代价是 RT 含一次数据库事务，收益是没有中间件与重投顺序问题。
2. **同单轨迹串行用数据库行锁，不用 Redis 锁**：Redis 是可降级依赖，不能成为「能不能写存证」的前提；锚点表行锁是唯一串行点。
3. **单表 + 注解预留**：表名不带月份后缀，`@ShardingKey` 只作声明；启用时改路由开关而非改列定义（§8.2）。
4. **只讲 JSON，忽略 `Accept`**：避免客户端只发 `text/event-stream` 时得到 406；SSE 未实现，不用 406 假装支持。
5. **授权判定放在用例层**：控制器只解析身份，这样直接调用用例也不会绕过归属校验。

## 4. 代码结构与分层

### 4.1 六包骨架的实际落点

规则条款的唯一来源是 `docs/standards/07-目录结构与命名约定.md`（G-01…G-18）；本节只写「规则在本服务落在哪个目录、有没有偏差」，不复述规则内容。

| 包 | 本服务目录 | 职责 | 代表类 |
|---|---|---|---|
| controller | `controller/`、`controller/support/` | 入站适配、身份头与 traceId 读取、统一错误出口（业务码 → HTTP 状态 + 信封） | `RiderLocationController`、`OrderTrackController`、`RiderOrderStatusController`、`InternalOrderController`、`GlobalExceptionHandler` |
| application | `application/order`、`application/location`、`application/track` | 用例编排、事务边界声明 | `DeliveryOrderCreationService`、`RiderLocationService`、`TrackChainWriter` |
| domain | `domain/model`、`domain/support`、`domain/service` | 错误码、业务异常、距离与链行数据 | `DeliveryErrorCode`、`DeliveryErrorReason`、`GeoDistance`、`TrackRowData` |
| repository | `repository/` | MyBatis-Plus Mapper 与行锁语句 | `DeliveryOrderMapper`、`DeliveryTrackMapper`、`DeliveryTrackAnchorMapper` |
| pojo | `pojo/{bo,dto,entity,vo}/` | 入参 DTO、实体、出参 VO、内部 BO | `InternalOrderCreateRequest`、`DeliveryOrderEntity`、`RiderRealtimeLocationView` |
| infrastructure | `infrastructure/redis/` | 无 Redis 时的进程内字符串实现 | `InMemoryStringRedisOps` |
| config | `config/` | 配置绑定、启动期校验、Redis 装配、内容协商 | `DeliveryProperties`、`DeliveryRuntimeConfiguration`、`DeliveryWebConfiguration` |

### 4.2 依赖方向

- `controller → application → domain / repository / pojo`，反向依赖禁止；`controller` 不 import `repository`，`application` 不 import `controller` 与 `infrastructure`。
- `domain` 不依赖 Spring Web、不依赖 MyBatis；距离算法与轨迹行数据是纯函数，可单测。
- `repository` 只做数据访问；跨表事务的「四步顺序」写在 `application/track`，不写进 Mapper。
- `infrastructure` 实现的是 `_common` 的端口（`StringRedisOps`），业务代码只依赖端口，不依赖具体实现。

### 4.3 与标准骨架的偏差（如实登记）

| 偏差 | 现状 | 影响 |
|---|---|---|
| `application/port`、`application/support`、`domain/service` 只有 `package-info.java` | 预留位，尚无类型 | 不影响分层判定；说明这些层当前没有独立职责，将来放端口/领域服务 |
| 没有 `TrustedHeaderAuthFilter` | 身份头在 `controller/support/DeliveryCallers` 直接读取并 fail-closed | 与部分 Java 服务的过滤器形态不同，但口径一致：缺头即 `401 + 2001` |
| 单个 Maven 模块，无服务内多模块 | `services/delivery` 即一个 jar | 包边界承担分层职责，不靠模块边界 |
| `pojo` 下无 `mapper` 子包 | Mapper 全在 `repository/` | 与 07 号规范的落位一致，例外仅作记录 |

### 4.4 分层校验

```bash
node scripts/check-java-layering.mjs --service delivery
```

预期：退出码 0，输出 `violations=0`。该命令只校验结构，不校验业务正确性。

## 5. 领域模型

### 5.1 核心概念

| 概念 | 代码落点 | 说明 |
|---|---|---|
| 配送单 | `DeliveryOrderEntity` + `delivery_order` | 聚合根：下单快照、当前状态、骑手归属、取货/收货点坐标；金额两列只占位 |
| 订单事件 | `DeliveryOrderEventEntity` + `delivery_order_event` | 只增不改的状态流转与处置留痕，时间轴由它投影 |
| 轨迹点 / 链锚点 | `DeliveryTrackEntity` / `DeliveryTrackAnchorEntity` | 轨迹只增、每点带前链哈希；锚点每「订单号 + 订单月」一行，是同单写入的串行化点 |
| 骑手实时位置 | `RiderLocationSnapshot` + Redis `rider:loc:{rider_id}` | 运行时态、不入库、只保留最新一点、短 TTL |
| 身份三元组 | `consumer_id` / `rider_account_id` / `rider_id` | 前两者是 ACC 内部账号 ID（授权判定），后者是 `r_` 前缀业务号（展示与派单凭据） |

### 5.2 状态机

枚举有 9 个状态，**本期可达的只有 3 个**：`DELIVERING`（建单即进入）、`DELIVERED`（骑手送达上报）、`CANCELLED`（状态枚举存在，但本期没有交付任何取消 operation，因此正常路径不可达）。

```
(内部建单) ──► DELIVERING ──(RIDER_DELIVER + 围栏通过)──► DELIVERED
                   │
                   └──(取货 RIDER_PICKUP：状态不变，只留痕)

不可达（本期无入口）：PENDING_PAYMENT / PENDING_ACCEPT / PREPARING / READY / COMPLETED / CANCELLED / ABNORMAL
```

| 迁移 | 触发 | 是否写事件 | 本期是否可达 |
|---|---|---|---|
| 无 → `DELIVERING` | 内部建单 | 是（`STATUS_CHANGE`，`operator_type=SYSTEM`） | 可达 |
| `DELIVERING` → `DELIVERING` | 骑手取货上报 | 是（`RIDER_PICKUP`） | 可达 |
| `DELIVERING` → `DELIVERED` | 骑手送达上报 | 是（`RIDER_DELIVER`，与状态同事务） | 可达 |
| `READY → DELIVERING` | 运营强派 / 骑手抢单 | 设计为 `ASSIGN` / `RIDER_ACCEPT` | 不可达（operation 未交付） |
| `ABNORMAL → READY / DELIVERING` | 运营恢复 | 设计为 `RESTORE` | 不可达（无异常态入口） |

`READY` 的双语义（`rider_id` 空 = 待派单、非空 = 已派单待取货）与「不新增 `ASSIGNED` 状态」是 `er.md` 的设计口径；本期没有派单链路，因此该语义只存在于表与文档，不存在于代码分支。

### 5.3 不变量

1. **归属唯一**：买家侧只能操作/读取 `consumer_id` 等于调用方账号的订单；骑手侧只能操作 `rider_account_id` 等于调用方账号的订单。不相等即 `403 + 2002`，且拒绝发生在读 Redis、写状态之前。
2. **状态闸门优先于副作用**：心跳、取货/送达、实时位置查询都先判订单状态；状态不符即拒绝，不产生事件、不写位置、不追加轨迹。
3. **轨迹链连续**：同一订单的轨迹点按追加顺序成链，链尾只由锚点表持有；相邻重复点（同经纬度且紧邻）直接跳过。
4. **同单串行**：同一 `order_id` 的轨迹写入由锚点行锁串行化（`TrackChainWriter` 的 `@Transactional` + `selectForUpdate`），不同订单可并发。
5. **只增不改**：订单事件与轨迹没有修改/删除的业务入口；锚点只更新链尾与时间。
6. **时间以服务端为准**：受理时间、轨迹时间、哈希输入都用服务端 UTC 毫秒；客户端 `at` 只做契约兼容。
7. **坐标归一**：入链与落库前经纬度归一到 6 位小数，保证哈希与库内值同源。
8. **金额不参与**：建单不读、不算、不写金额，金额列由库默认占位。

## 6. 关键链路

五条链路覆盖本期全部已交付能力。每条都写「正常步骤 + 失败/降级分支」，因为排障时真正要看的往往是分支。

### 6.1 链路一：服务端间建单（TRADE → DELIVERY）

**入口**：内部 operation（`POST` + `/delivery/internal/orders`），不经网关；网关对 `/api/v1/delivery/internal/**` 直接返回 `404 + 3006`。
**调用方口径**：`C-20`；鉴权头 `X-Internal-Token` 与幂等头 `Idempotency-Key` 必填。

正常步骤：

比对 `X-Internal-Token`（未配置期望值、缺失或不相等 → `401 + 2001`，不触库、不触 Redis）→ 必填与坐标校验（交易单号、消费者账号、商户号、骑手账号、取货点、收货点、商品清单缺一 → `400 + 1001`；经纬度越界同码，不落单）→ 按 `trade_order_id` 回查（命中即返回首次结果，**不产生第二张单**）→ 同键不同意图守卫（Redis 记录「幂等键 → 交易单号」，已绑定其它单号 → `409 + 3008`）→ 同一事务写配送单（状态直接 `DELIVERING`，骑手号写演示值）与一条 `STATUS_CHANGE` 系统事件。

并发插入撞唯一键时，识别 `uk_trade_order` 冲突后回查并返回并发胜出的首单，不冒 500。

失败/降级分支：Redis 不可用 → 跳过同键守卫并 WARN，唯一索引仍兜底；并发撞唯一键 → 回查首单返回；数据库异常 → 整体回滚、`500 + 5000`，不会只落订单或只落事件；调用方超时/不可达 → 由调用方按 `C-20` 折叠，本服务不补偿。

### 6.2 链路二：骑手位置心跳

**入口**：`POST /delivery/rider/location`（公开，网关校验后透传 `X-User-Id`）。

正常步骤：

1. 解析身份；缺/非法 `X-User-Id` → `401 + 2001`。
2. 必填兜底：缺订单号或经纬度 → `400 + 1001`。
3. 查订单：不存在 → `404 + 3006`；`rider_account_id` 为空或不等于调用方 → `403 + 2002`，**不写任何副作用**。
4. 状态闸门：订单不是 `DELIVERING` → `422 + 3007`（`STATUS_NOT_ALLOWED`）。
5. 心跳去重：`setNx("rider:hb:{riderId}", 服务端毫秒, 窗口秒)`；窗口内重复 → `429 + 2004`，**不刷新位置、不追加轨迹**。
6. 覆盖写实时位置键：经纬度、在线状态、车型、当前订单号、更新时间，并续 TTL。
7. 轨迹入链（独立事务，见 6.2.1）。
8. 返回受理结果（订单号 + 服务端受理时间）。

#### 6.2.1 轨迹入链（同一事务）

建锚点行（首点为创世哈希）→ 对「订单号 + 订单月」锚点行加排他锁（同单串行，**不用 Redis 锁**）→ 读最后一点，归一化坐标相同则直接返回既有链尾、不新增点 → 计算 `hash = SHA-256(前链 hash + 行数据 + 时间戳)` → 插入轨迹点 → 更新链尾。任一步失败整笔回滚，不会出现「点已入链但链尾没动」。

失败/降级分支：Redis 去重异常 → 不去重并 WARN，心跳继续；实时位置写入异常 → 位置暂不可用并 WARN，轨迹仍入链；轨迹事务失败 → 整个心跳失败（存证不能假装成功）；订单缺骑手号 → 跳过位置写入，轨迹仍入链。客户端 `at` 不参与任何判定。

### 6.3 链路三：买家查骑手实时位置

**入口**：`GET /delivery/orders/{orderId}/rider-location`（公开）。

正常步骤：

解析身份（缺失 `401 + 2001`）→ 查订单（不存在 `404 + 3006`）→ 归属校验（`consumer_id` 不等即 `403 + 2002`，**不返回任何位置字段**）→ 状态闸门（不是 `DELIVERING` 即 `422 + 3007` / `LOCATION_NOT_VISIBLE`，**不返回「最后一次位置」**，送达即切断）→ 读 Redis 快照并组装位置四项 + 收货点 + 直线距离。

收货点与距离仅在收货坐标与地址详情齐全时返回，任一缺失则两者整组为 `null`，位置字段照常返回、不抛 500。距离用 Haversine 球面直线、四舍五入到米，与围栏校验同一算法；**不是路径规划距离**，不作为 ETA 承诺。

失败/降级分支：Redis 不可用或从未上报/TTL 过期 → 位置为空，接入层返回「位置暂不可用」，**不返回 500**；非本单买家 → `403 + 2002`；已送达/已取消 → `422 + 3007`，两者响应体都不含经纬度、收货点与距离；客户端发 `Accept: text/event-stream` 被忽略，仍返回一次性 JSON（不做 406、不假装 SSE）。

### 6.4 链路四：买家查轨迹分段

**入口**：`GET /delivery/orders/{orderId}/track`（公开）。

正常步骤：

1. 解析身份；查订单；归属校验（非本单买家 `403 + 2002` 且**不读轨迹表**）。
2. 由订单的 `created_at` 推导「订单月」，按订单月定位锚点行；**客户端传的月份/日期参数一律丢弃**，不参与定位。
3. 解析 `cursor` / `limit`：缺省按契约默认、超过上限按契约截断、非法值 → `400 + 1001`。
4. 键集分页读取（按 `at` + 轨迹 ID 的游标），多取一条判断是否还有下一页，多出的一条不返回。
5. 返回本段点列（每点带哈希）、链头/链尾、下一页游标与是否还有更多。
6. 无轨迹不是 404：返回空点列 + 无更多。

失败/降级分支：订单月内无锚点行 → 链头/链尾为空（契约可空），点列照常返回；游标非法 → `400 + 1001`；本期单表，启用分表后仍按订单月选表、不接受客户端月份；读取失败按 5xx，不伪造点列。

### 6.5 链路五：骑手取货/送达与「送达即切断」

**入口**：`POST /delivery/rider/orders/{orderId}/status`（公开）。

正常步骤：

解析身份与必填（订单号、动作缺失 `400 + 1001`；订单不存在 `404 + 3006`）→ 归属校验（非本单骑手 `403 + 2002`，**先鉴权、后读位置与写库**）→ 状态闸门（非 `DELIVERING` 或动作非法 `422 + 3007` / `STATUS_NOT_ALLOWED`）→ 围栏校验（最近位置与取货点/收货点的球面距离超半径 `422 + 3007` / `GEOFENCE_FAILED`，**状态与事件都不变**）。

取货只写一条 `RIDER_PICKUP` 事件，状态仍为 `DELIVERING`；送达在同一事务内推进到 `DELIVERED` 并写 `RIDER_DELIVER` 事件，随后清空 Redis 位置值里的当前订单号。送达之后再查实时位置即命中 6.3 的状态闸门 → `422 + 3007`，实现「送达即切断」。

失败/降级分支：位置不可读（Redis 故障或从未上报）或目标点坐标缺失 → **fail-closed** 判围栏失败，不放行、不写状态；送达后清 Redis 失败 → 只 WARN，买家可见性由数据库状态闸门决定；取货事件写失败 → 本次上报失败，状态本就不变、无需补偿。

## 7. 接口契约

### 7.1 口径

- 契约的唯一可手改源是 `services/delivery/docs/openapi.yaml`；**版本号与 operation 总规模以该文件为准**，本文不复述。
- 本章只做两件事：给每个 operation 标状态；把未交付项逐条列出并说明原因。「契约里写了」不等于「已交付」——已交付要求 MVC 有映射、能走完用例、有测试。

### 7.2 已交付 operation

| # | operation | 角色 | 鉴权 | 关键结论 |
|---|---|---|---|---|
| 1 | `POST /delivery/rider/location` | 骑手 | 网关注入 `X-User-Id`，须等于订单骑手账号 | 写 Redis 实时位置 + 轨迹入链；窗口内重复心跳 `429 + 2004` |
| 2 | `GET /delivery/orders/{orderId}/rider-location` | 买家 | 同上，须等于订单消费者账号 | 仅配送中可见；带收货点与直线距离（可空）；送达即切断 |
| 3 | `GET /delivery/orders/{orderId}/track` | 买家 | 同上，须等于订单消费者账号 | 键集分页；服务端按订单月定位；无轨迹返回空集 |
| 4 | `POST /delivery/rider/orders/{orderId}/status` | 骑手 | 同上，须等于订单骑手账号 | 取货/送达；围栏校验；送达同事务改状态 |

服务端间内部 operation（**不在**公开 `paths` 里，不计入公开交付面，前端永不调用）：

| # | 方法与路径 | 鉴权 | 关键结论 |
|---|---|---|---|
| I1 | `POST` + `/delivery/internal/orders` | `X-Internal-Token`（fail-closed）+ `Idempotency-Key` | 建单即 `DELIVERING`；`uk_trade_order` 幂等；金额不参与；口径 `C-20` |

### 7.3 未交付 operation（34 条，逐条）

下表是本期交付面的差额结论：**未交付 34 条**，与 §7.2 的 4 个公开 operation 合计为契约公开 operation 的规模（总规模以契约文件为准）。每条都给出路径、方法与原因；原因为「依赖 XX 未落地」的，去向统一在 §14.2。

#### 7.3.1 报价与消费者订单（4 条）

| # | operation | 未交付原因 |
|---|---|---|
| 1 | `POST /delivery/quote` | 依赖配送范围、配送费规则与地图/地址能力；裁剪版不交付报价链路 |
| 2 | `POST /delivery/orders` | 依赖报价、地址快照与支付前状态；本期建单只留内部入口，避免两套建单口径 |
| 3 | `GET /delivery/orders` | 依赖支付前四态与分页查询；本期没有这些状态的数据来源 |
| 4 | `GET /delivery/orders/{orderId}` | 依赖状态时间轴与商户/运营动作；本期只有骑手动作，详情无法完整投影 |

#### 7.3.2 消费者售后动作（3 条）

| # | operation | 未交付原因 |
|---|---|---|
| 5 | `POST /delivery/orders/{orderId}/urge` | 依赖通知/推送通道与超时判定；本服务无通知组件 |
| 6 | `POST /delivery/orders/{orderId}/confirm` | 依赖 `COMPLETED` 终态；本期状态机只到 `DELIVERED` |
| 7 | `GET /delivery/orders/{orderId}/refund` | 依赖 SETTLE 退款单；DELIVERY 不建结算体系 |

#### 7.3.3 商户接单与备货（5 条）

| # | operation | 未交付原因 |
|---|---|---|
| 8 | `GET /delivery/orders/merchant` | 依赖商户身份透传与接单链路；本期无商户侧状态写入 |
| 9 | `POST /delivery/orders/{orderId}/accept` | 依赖 `PENDING_ACCEPT → PREPARING`；本期两态不可达 |
| 10 | `POST /delivery/orders/{orderId}/reject` | 依赖信用事件上报 CRED；本期未接，拒绝原因无处归集 |
| 11 | `POST /delivery/orders/{orderId}/progress` | 依赖 `PREPARING → READY`；本期两态不可达 |
| 12 | `POST /delivery/orders/{orderId}/transfer` | 依赖运营看板与 `READY` 保持语义；本期无运营链路 |

#### 7.3.4 骑手任务与档案（6 条）

| # | operation | 未交付原因 |
|---|---|---|
| 13 | `GET /delivery/rider/tasks` | 依赖车型匹配与派单数据；本期无 `rider_profile`、无派单结果 |
| 14 | `POST /delivery/rider/tasks/{orderId}/accept` | 依赖 `READY` 且骑手号为空的公开任务；本期无该状态 |
| 15 | `GET /delivery/rider/orders/{orderId}` | 依赖任务聚合与双导航坐标；任务详情接口未落 |
| 16 | `PUT /delivery/rider/online-status` | 依赖档案与独立在线态；本期在线态只由心跳写成 `DELIVERING` |
| 17 | `GET /delivery/rider/profile` | 依赖 `rider_profile` 表——**本期未建**；身份暂由订单骑手账号列判定 |
| 18 | `PUT /delivery/rider/profile` | 同上；车辆信息（车型/车牌/载重/容积）没有落表 |

#### 7.3.5 运营调度与运力（16 条）

| # | operation | 未交付原因 |
|---|---|---|
| 19 | `GET /delivery/ops/overview` | 依赖异步聚合/快照；本期无聚合任务，也不允许看板压 OLTP 主库 |
| 20 | `GET /delivery/ops/orders` | 依赖跨状态、跨月筛选与从库查询；本期单表且无运营查询形态 |
| 21 | `POST /delivery/ops/orders/{orderId}/assign` | 依赖骑手档案、车型匹配与派单冲突判定；档案未建 |
| 22 | `POST /delivery/ops/orders/{orderId}/reassign` | 依赖派单冲突与 `3007` 原因口径；没有首次派单就没有改派 |
| 23 | `POST /delivery/ops/orders/{orderId}/cancel` | 依赖 `CANCELLED` 流转与退款联动；两条都不在本期 |
| 24 | `POST /delivery/ops/orders/{orderId}/restore` | 依赖 `ABNORMAL` 态与 `RESTORE` 事件；本期无异常态入口 |
| 25 | `GET /delivery/ops/alerts` | 依赖 `delivery_alert` 表——**本期未建** |
| 26 | `POST /delivery/ops/alerts/{alertId}/resolve` | 同上；还依赖 `ALERT_RESOLVE` 事件 |
| 27 | `GET /delivery/ops/riders` | 依赖 `rider_profile`（**未建**） |
| 28 | `POST /delivery/ops/riders` | 运营代建档案依赖 `rider_profile`（**未建**） |
| 29 | `GET /delivery/ops/riders/candidates` | 依赖 `rider_profile` 的车型/载重与实时位置筛选 |
| 30 | `GET /delivery/ops/riders/{riderId}` | 档案详情依赖 `rider_profile`（**未建**） |
| 31 | `PUT /delivery/ops/riders/{riderId}` | 档案维护依赖 `rider_profile`（**未建**） |
| 32 | `POST /delivery/ops/riders/{riderId}/status` | 停用/启用依赖档案启用位；表未建 |
| 33 | `POST /delivery/ops/riders/{riderId}/verify` | 依赖 `rider_profile` 与 ACC/CRED 协作；两边都未接 |
| 34 | `GET /delivery/ops/riders/locations` | Redis 已有位置，但运营聚合接口与角色鉴权未交付 |

### 7.4 未交付语义：不伪造成功

未交付 operation 在 MVC 层没有映射，请求落到静态资源兜底并抛「无资源」异常；统一错误出口翻译为 `404 + 3006`，响应体只有 `code / message / data=null / traceId / timestamp`。不会出现 `500 + 5000` 谎报、`200` 假成功或 `501` 占位；同名路径方法不对（如对内部建单路径发 `GET`）返回 `405 + 3006`。这条口径有专门的 MVC 切片测试守着（§13.2）。

### 7.5 差额结论怎么复核

```bash
node scripts/check-service-tech-docs.mjs --json
```

该门禁会校验本文出现的 `METHOD /路径` 引用能否在 `services/delivery/docs/openapi.yaml` 的顶层 `paths` 中解析；未交付条数与原因的核对以 §7.3 的表格为准。内部 operation 不在顶层 `paths`，因此本文用「方法 + 路径分列」的形式书写，避免被误判为公开 operation。

## 8. 数据与存储

### 8.1 介质划分

MySQL（共享主库、`delivery_` 前缀）持久化配送单、事件、轨迹点与链锚点，4 张单表、本期不启用按月路由。Redis 只存骑手实时位置与心跳去重标记，短 TTL、不入库，为空时退进程内实现。没有 MQ、对象存储、搜索引擎或独立缓存层；轨迹的「异步入链」设计本期落成同步写库（§3.4）。

### 8.2 表清单与分片结论

表与字段的完整定义见 `er.md`；本节只给「有哪些表、按什么分、现在是什么形态」。

| 表 | 用途 | 设计分片方式 | 分片/路由键 | 本期形态 |
|---|---|---|---|---|
| `delivery_order` | 配送单主表（快照 + 当前状态 + 骑手归属） | 按月分表 | `consumer_id` + 下单时间 | 单表 |
| `delivery_order_event` | 状态流转与处置留痕（只增） | 随单同月分表 | `order_id` + 订单创建时间（`orderCreatedAt`） | 单表 |
| `delivery_track` | 位置轨迹存证（只增 + 哈希链） | 按月分表 | `order_id` + 订单创建时间（`orderCreatedAt`） | 单表 |
| `delivery_track_anchor` | 轨迹链尾锚点（每单每月一行） | 随轨迹同月分表 | `order_id` + 月份 | 单表 |

**结论**：本期是 4 张单表，表名不带月份后缀；Mapper 保留 `@ShardingKey` 声明但**不注册按月路由拦截器**。启用分表时只改路由开关，不改列定义与查询形态。

`rider_profile` 与 `delivery_alert` 是 `er.md` 的设计保留表，**本期没有建**：前者不存在的直接后果是骑手身份改由订单的 `rider_account_id` 判定、骑手档案类 operation 全部未交付；后者不存在的直接后果是超时/偏航/异常停留没有落表、预警类 operation 全部未交付。这两项在 §8.6 与 §14 各登记一次，避免被误读为「已存在」。

### 8.3 索引与约束要点

| 表 | 关键索引/约束 | 支撑什么 |
|---|---|---|
| `delivery_order` | 主键、`uk_trade_order` 唯一键 | 建单幂等锚点；并发重复建单只留一张 |
| `delivery_order` | 消费者/商户/状态/骑手 各 + 创建时间 | 四类列表下推，避免跨片扫描 |
| `delivery_order_event` | 主键、订单 + 入账时间、操作人 + 入账时间 | 时间轴与治理审计 |
| `delivery_track` | 主键、订单 + 定位时间 | 轨迹分段加载（键集分页） |
| `delivery_track_anchor` | 复合主键（订单号 + 月份） | 按订单定位链尾；行锁串行化 |

注意两个容易混的时间列：订单的 `created_at` 是**路由键**；事件/轨迹自己的 `created_at` 是**入库时间，不参与路由**。查询时永远先由订单拿订单月，再定位同月数据。

### 8.4 事务边界

| 事务 | 包含什么 | 为什么必须同事务 |
|---|---|---|
| 建单 | 配送单 + 系统事件 | 不允许「有单没事件」 |
| 轨迹追加 | 锚点锁定 + 点插入 + 链尾更新 | 不允许「点已入链、链尾没动」 |
| 送达 | 状态更新 + 骑手送达事件 | 状态与留痕同生共死 |

不在事务内的写入：Redis 的实时位置、心跳去重标记、送达后清当前订单号。它们是可降级/可重建的运行时态，不能反过来决定数据库事务成败。

### 8.5 迁移脚本

| 脚本 | 用途 | 说明 |
|---|---|---|
| `db/migration/V1__delivery_schema.sql` | 建 4 张单表、主键、唯一键与索引 | 由 Flyway 在启动时执行；`baseline-on-migrate` 打开，允许非空 schema 接入 |
| 后续脚本（无） | — | 本服务当前只有 V1；新增变更须另加版本号，不改 V1 |

Flyway 的脚本位置固定为 `classpath:db/migration`，目录缺失不会让启动失败（配置显式允许），但**表不存在会让运行期 SQL 失败**，属于环境未就绪而非代码兜底。

### 8.6 数据缺口（必须如实读）

| 缺口 | 事实 | 当前替代 |
|---|---|---|
| `rider_profile` 未建 | 表不存在；实名、健康证、车辆、启用状态均无持久化 | 身份由订单的 `rider_account_id` 判定，骑手号写演示值；车型只有订单侧「车型要求」快照 |
| `delivery_alert` 未建 | 表不存在；超时/偏航/异常停留无落表与处置记录 | 无替代：本期不产生预警，预警接口未交付 |
| 地址簿表未建 | 只有下单地址快照，没有地址 CRUD | 前端本地存储承担地址簿 |
| 金额两列占位 | 两列只由库默认值占位 | 建单契约不含金额，DELIVERY 不计算、不结算（R-01） |
| 收货人姓名/电话无写入路径 | 列存在但内部建单不写；加密与脱敏属设计口径 | 已交付 operation 不展示收货人，故未暴露；写入路径落地前不得声称已加密 |
| 无出证/归档实现 | 轨迹可查、链可验，但没有归档与出证接口 | 出证复用 TICKET；归档是分表启用后的配套 |

### 8.7 分片演进注意点

分片键与路由参数已写进 Mapper 声明与表注释，但**没有启用**；不要看到 `@ShardingKey` 就以为已经在按月路由。启用顺序：按订单月回灌/双写 → 校验链连续 → 切读 → 下线单表；轨迹跨月连续性由锚点携带的链尾哈希保证，运营看板必须走异步聚合/从库。

## 9. 横切机制

### 9.1 鉴权与身份

| 面 | 机制 | 失败形态 |
|---|---|---|
| 公开 operation | 只信任网关注入的 `X-User-Id`；控制器解析为账号号，用例判「是否本单买家/骑手」 | 缺/非法头 → `401 + 2001`；不是本单当事人 → `403 + 2002` |
| 内部 operation | `X-Internal-Token` 与配置逐字相等；服务端未配置即视为不可用 | 缺失/不匹配/未配置 → `401 + 2001`，在进入用例前拒绝 |
| 网关侧 | `/api/v1/delivery/internal/**` 整段拦截 | `404 + 3006`，不经路由转发到本服务 |
| 运营角色 | 本期没有已交付的运营 operation | 运营角色判定随运营接口一并后置 |

公开侧不在过滤器里做鉴权：本服务没有会话与角色矩阵，归属判定必须拿到订单实体，放在用例层才能保证「拒绝发生在读位置与写状态之前」。

### 9.2 幂等与并发

| 场景 | 幂等手段 | 退化行为 |
|---|---|---|
| 内部建单 | 必填 `Idempotency-Key` + `uk_trade_order` 唯一索引（双保险）；同交易单回查首单 | Redis 不可用时只跳过「同键不同意图」守卫，唯一索引仍保证不重复建单 |
| 同键不同意图 | Redis 记录幂等键指纹（TTL 24h） | Redis 故障时跳过守卫并 WARN，不阻断建单 |
| 骑手心跳 | `setNx` 去重窗口（秒级） | Redis 故障时不去重，心跳照常受理 |
| 同一骑手并发派单/接单 | 设计为幂等/乐观锁拦截（`3007` + `DISPATCH_CONFLICT`） | 本期派单/接单未交付，该分支不存在于代码 |
| 配送单状态推进 | 「先读状态、再在事务内更新」；送达用状态条件更新 | 并发重复送达：后到者命中状态闸门或条件更新失败，不会写两条送达事件 |

### 9.3 缓存/Redis 机制

| 键 | 内容 | 生命周期 | 用途 |
|---|---|---|---|
| `rider:loc:{rider_id}` | 经纬度、在线状态、车型、当前订单号、更新时间 | 每次心跳覆盖并续 TTL | 买家实时位置与围栏校验的最近位置 |
| `rider:hb:{riderId}` | 服务端毫秒时间戳 | 去重窗口 | 心跳限频 |

- 连接串为空时装配进程内实现并打 WARN；这只在单实例下成立，多副本会出现「A 实例写、B 实例读不到」。
- 所有 Redis 读写都按「可降级」处理：读失败 → 位置暂不可用；写失败 → 只 WARN；**只有数据库失败才会让核心写入失败**。
- 没有缓存穿透/雪崩治理，因为这里没有「缓存数据库查询结果」的模式，只有运行时态键。

### 9.4 数据分级与脱敏（R-03 / R-07）

- 收货地址与收货点坐标属敏感位置：只在本单买家的链路中使用，地址按脱敏口径输出，日志不打印详情。
- 收货人电话/姓名按密文列设计；本期建单不写，因此没有明文落库风险，也没有「已加密」的既成事实可宣称。
- 骑手实时位置仅配送中对本单买家可见，送达/取消即拒绝；运营侧接口未交付。
- 轨迹仅本单买家可查，哈希链只增不改；车牌/证件/手机号属 `rider_profile` 设计范围，表未建、本期不产生该类数据。
- 最小必要：日志与错误信息只带订单号、账号号、距离、状态；轨迹哈希行数据只含订单号与归一化坐标。

### 9.5 限流

- 本服务没有引入独立的限流组件（无 Sentinel / Resilience4j / Bucket4j）。
- 唯一的服务内限频是心跳去重（同一骑手在窗口内只受理一次），超频返回 `429 + 2004`。
- 网关层的路由超时与熔断由网关负责，本服务不重复实现；跨服务总口径见 `docs/联调口径/`。
- 未交付的写接口（下单、派单、改派、抢单）设计上要求幂等键，但**不能用幂等键替代限流**；这两件事在后续变更里要分开落。

### 9.6 错误码与信封

- 所有响应（含错误）走统一信封，成功码为 `0`，HTTP 状态与业务码双轨。
- 映射：`400 + 1001` 参数缺失/非法；`401 + 2001` 未认证；`403 + 2002` 越权；`429 + 2004` 心跳超频；`404 + 3006` 对象/路由不存在（方法不匹配为 `405 + 3006`）；`422 + 3007` 状态/围栏/位置不可见（`data.reason` 区分）；`409 + 3008` 幂等冲突；`503 + 5002` 依赖超时；`500 + 5000` 未分类异常。
- `3007` 的 `data.reason` 是客户端可编程处理的关键：`STATUS_NOT_ALLOWED` / `GEOFENCE_FAILED` / `LOCATION_NOT_VISIBLE` 的处置完全不同。

## 10. 非功能与容量

### 10.1 可用性目标与现状

- 服务等级目标为 L2，具体数值与平台基线以 `README.md` §4 与 `BASELINE.md` 为准。
- 现状是单进程、单库、无多副本协调；Redis 为空时退进程内实现，**多副本下实时位置会不一致**。这不是「可用性已达标」的证据。
- 单点：MySQL 不可用则建单、心跳、查询全部失败；Redis 不可用只影响实时位置与去重（§10.5）。

### 10.2 超时、重试与背压

| 环节 | 口径 | 说明 |
|---|---|---|
| 网关 → 本服务 | 按内部服务档配置 | 超时由网关折叠为依赖失败，本服务无感知 |
| 本服务 → MySQL / Redis | 未单独设超时，走驱动/客户端缺省 | 慢查询占用请求线程；Redis 慢会拖慢心跳，失败按降级 |
| 重试 / 背压 | 服务内不自动重试；无队列、无信号量、无舱壁 | 并发直接落到 Tomcat 线程池与数据库连接池 |

### 10.3 并发与资源

- 同步阻塞模型（Spring MVC + Tomcat），没有 WebFlux、自定义线程池或 `@Async`。
- 同一订单的轨迹写入由数据库行锁串行化，不同订单无共享锁、可并发。
- 连接池与线程数均未覆写，使用 Spring Boot 缺省；容量评估必须结合部署参数。
- 没有批量/导出接口；轨迹查询有分段上限（以契约为准），避免一次拉全量。

### 10.4 容量结论：待补充

**待补充：仓库内没有本服务链路的压测记录。** 不给出 QPS、P95/P99、最大连接数、单机承载等估计值。

现有可核对的事实只有：

- 轨迹写入量 ≈ 心跳次数 × 每单时长 / 心跳间隔；心跳间隔由骑手端决定，服务端只做去重，不能假设固定频率。
- 轨迹表是只增表，容量增长与订单量、配送时长正相关；归档与分表策略是设计口径（§8.2、§8.7），本期未执行。
- Redis 只存最新一点，内存占用与在线骑手数成正比，不随历史增长。

需要容量结论时，应在目标部署参数下补压测，并把结果写进 `BASELINE.md`，本文只引用，不自行估算。

### 10.5 降级矩阵

| 故障 | 建单 | 心跳 | 买家查位置 | 轨迹查询 | 取货/送达 |
|---|---|---|---|---|---|
| Redis 不可用 | 继续（跳过幂等守卫） | 继续（不去重、位置不写） | 返回「位置暂不可用」 | 不受影响 | 围栏 fail-closed，拒绝 |
| MySQL 不可用 | 失败 5xx | 失败 5xx | 失败 5xx | 失败 5xx | 失败 5xx |
| 网关不可用 | 内部调用不受影响（直连） | 客户端不可达 | 客户端不可达 | 客户端不可达 | 客户端不可达 |
| 骑手未上报位置 | 不受影响 | — | 位置暂不可用 | 不受影响 | 围栏 fail-closed，拒绝 |

### 10.6 数据保留

轨迹与事件是只增数据，热表保留月数、冷归档阈值与归档形态以 `er.md` §5.5 / §5.7 为准。本期单表、没有归档任务，「保留多久」目前只是设计结论，不是运行事实。

## 11. 配置与部署

### 11.1 配置项与来源

配置值一律不抄进本文；下表只给「键 → 环境变量 → 出处」，值以 `docs/联调口径/env.md` 与 `application.yml` 为准。

| 配置键 | 环境变量 | 必要性 | 口径 |
|---|---|---|---|
| `server.port` | `SERVER_PORT` | 必填（有缺省） | `E-09`，DELIVERY 端口 8084 |
| `spring.datasource.url/username/password` | `DELIVERY_DB_URL` / `DELIVERY_DB_USER` / `DELIVERY_DB_PASSWORD` | 必填 | `E-52`；缺省为空，未注入即启动失败（fail-closed，不静默退化） |
| `delivery.redis.uri` | `DELIVERY_REDIS_URI` | 可选 | `E-53`；为空即进程内实现，生产必须注入 |
| `delivery.internal-token` | `DELIVERY_INTERNAL_TOKEN` | 必填 | `E-54`；为空即内部端点全部 401 |
| `delivery.geofence-radius-m` / `heartbeat-dedupe-seconds` / `rider-loc-ttl-seconds` | `DELIVERY_GEOFENCE_RADIUS_M` / `DELIVERY_HEARTBEAT_DEDUPE_SECONDS` / `DELIVERY_RIDER_LOC_TTL_SECONDS` | 可选（均有合法缺省） | `E-55`；围栏为负、去重/TTL 非正均启动失败 |
| `spring.flyway.*` | 无 | 代码/配置常量 | 迁移位置、baseline 策略；不新增环境变量 |

为什么用 `delivery.redis.uri` 而不是 Spring Boot 的 `spring.data.redis.url`：后者在空字符串时判为非法 URL 并让整个上下文启动失败，与「Redis 可选」的定位冲突。这是配置层的取舍，不是两套 Redis 机制。

### 11.2 启动依赖与顺序

MySQL 必先可用：数据源注入后建池即取连接，连不上就启动失败。Flyway 在启动期按版本执行 `classpath:db/migration` 下的脚本；目录缺失不失败，但表缺失会让运行期 SQL 失败。Redis 可选：URI 为空时装配进程内实现并 WARN，配了 URI 但连不上则首次命令才失败（启动不 ping）。网关可选：没有网关时公开 operation 仍可直连本机端口冒烟，只是拿不到受信身份头。

### 11.3 部署形态

- 单个 Spring Boot 可执行 jar，监听 8084；进程内无本地磁盘状态（日志除外）。
- 网关侧一条 `delivery` 路由，路径 `/api/v1/delivery/**` 重写为 `/delivery/**`，就绪标记已为 `true`。
- 网关对 `/api/v1/delivery/internal/**` 整段拦截，内部 operation 只允许服务间直连。
- 环境变量模板：`services/delivery/.env.example`（只放变量名与占位值，不放真实主机/口令）。
- 本地启动：`node scripts/run-service.mjs delivery`（先构建 jar；必需变量缺失会一次性列全并退出，不打印取值）。该启动器内的服务说明文字是骨架期写的，已落后于当前交付面（见 §14.3 末条）。

### 11.4 配置校验（启动期 fail-fast）

- 围栏半径为负 → 启动失败（负半径会让所有取货/送达都失败，属配置事故）。
- 去重窗口或位置 TTL 非正 → 启动失败（Redis 的过期参数不接受非正数）。
- 内部 Token 为空**不**导致启动失败，但内部端点全部 401；这是 fail-closed 的语义，不是配置错误被吞掉。
- Redis URI 为空**不**导致启动失败，但会打 WARN；这是可降级能力的语义。

## 12. 可观测与运维

### 12.1 现有能力

| 能力 | 现状 | 位置 |
|---|---|---|
| 应用日志 | SLF4J，控制台输出；业务拒绝记 WARN，5xxx 记 ERROR 带堆栈 | `GlobalExceptionHandler` 与各用例 |
| 链路标识 | 读取网关透传的请求 ID 并回填到信封；缺失时留空，不自行生成 | `controller/support/DeliveryRequests` |
| 健康检查 | `GET /health` 返回服务名与固定状态，**不检查数据库/Redis** | `HealthController` |
| 生命周期日志 | 启动时打印 Redis 选型（Lettuce 或进程内）与降级原因 | `DeliveryRuntimeConfiguration` |
| 业务日志 | 建单重放、建单并发冲突、心跳降级、位置读取降级、送达清标记降级 | 各用例 |

### 12.2 指标缺失（如实登记）

**本服务没有引入 actuator、micrometer 或任何指标/告警组件**（构建文件与源码中均无相关依赖或类型）。因此：

| 缺口 | 事实 | 当前替代 |
|---|---|---|
| 指标采集 | 无 meter registry、无 `/actuator/*` 端点 | 只能看日志与数据库/Redis 现状 |
| 看板 / 告警 | 没有面板、没有告警规则与通知链路 | 无；不要按文档去找面板，故障靠人工发现 |
| 依赖健康 | `/health` 不探测 MySQL/Redis | 用连接失败日志与客户端报错判断 |
| 业务指标（履约率/超时率/心跳丢失率） | README 列为目标，本服务无实现 | 从订单表与轨迹表手工聚合 |

**不要**在排障时假设存在 Prometheus 指标或告警规则；当前唯一可用的观测面是日志 + 数据库/Redis 查询 + 网关路由状态。

### 12.3 常见故障的排查路径

| 现象 | 先看什么 | 常见原因 |
|---|---|---|
| 「位置暂不可用」 | Redis 降级 WARN；`rider:loc:{rider_id}` 是否存在且未过期 | 未上报、TTL 过期、Redis 不可用、订单缺骑手号 |
| 心跳 `429 + 2004` | 是否在去重窗口内重复上报 | 客户端重试过密；窗口配置过大 |
| 内部建单 `401 + 2001` | 两侧 `X-Internal-Token` 是否同值、服务端是否配置 | 两侧不同值、未注入、请求头缺失 |
| 某接口 `404 + 3006` | 是否在 §7.3 未交付清单里 | 未交付（正常口径）或网关内部前缀拦截 |
| 取货/送达 `422 + 3007`（`GEOFENCE_FAILED`） | 最近位置是否存在、是否在围栏内、订单坐标是否齐全 | 未上报、过期、超距、坐标缺失（fail-closed） |
| 轨迹为空 | 是否有轨迹；订单月是否由创建时间推导 | 从未心跳、客户端月份被忽略、本期无归档 |

### 12.4 运维动作

- 重启：进程重启不会丢数据库数据；进程内 Redis 兜底会丢实时位置与去重标记（可重建）。
- 迁移：Flyway 在启动时执行；新增脚本必须递增版本号，不改已执行脚本。
- 扩副本：**必须先注入真实 Redis**，否则实时位置与去重只在单实例成立；数据库侧要评估连接池总量。
- 观测依赖：MySQL 用客户端查表与 `SHOW INDEX`；Redis 用 `GET rider:loc:{rider_id}` 看位置、`TTL` 看剩余寿命。

## 13. 测试与验收

### 13.1 测试分层

| 层 | 形态 | 覆盖对象 | 运行条件 |
|---|---|---|---|
| 单元测试 | 纯 JUnit，无 Spring | 距离算法、配置边界、用例编排、错误映射 | 默认运行 |
| MVC 切片 | `@WebMvcTest` + 真实 advice | 控制器入参/出参、错误信封、未交付 operation 的 `404 + 3006` | 默认运行 |
| MySQL 集成 | `@SpringBootTest` + 真实 MySQL + Flyway | 4 张表建表、唯一索引、Mapper 往返、不加载分表拦截器 | 需 `DELIVERY_IT_MYSQL=true`，否则跳过 |
| 降级测试 | 注入失败的 Redis 端口实现 | 心跳在 Redis 故障下仍受理、轨迹仍入链 | 默认运行 |

### 13.2 覆盖结论（按链路）

| 链路 | 已覆盖 | 未覆盖/缺口 |
|---|---|---|
| 内部建单 | 必填/坐标越界、幂等重放、同键不同意图、并发唯一键冲突、Token 缺失 | 与 TRADE 的真实两跳联调 |
| 心跳 | 身份/归属/状态/去重、Redis 降级、轨迹入链、相邻重复点 | 真机 GPS、网络抖动 |
| 买家实时位置 | 归属、状态切断、收货点/距离缺失降级、Redis 故障 | SSE（未实现）、前端轮询时序 |
| 轨迹查询 | 归属、分页游标、空集、链头/链尾、客户端月份被忽略 | 分表后的跨月选表（未启用） |
| 取货/送达 | 围栏通过/失败、状态闸门、送达事务、送达后位置不可见 | 真实地图围栏、骑手端真机 |
| 数据层 | 4 表建表、索引、只增写入、`@ShardingKey` 已声明但拦截器未注册 | 分表路由行为（未启用） |

### 13.3 明确没有的测试

- 没有性能/压测用例（§10.4）、没有 SSE 用例（能力未实现）、没有真实网关的端到端用例（网关行为以网关自己的测试为准）。
- 没有真机骑手端联调记录（演示脚本只证明接口链路能走通），也没有安全渗透/越权自动化扫描（归属校验靠用例级测试覆盖）。

### 13.4 运行命令

```powershell
# 默认测试（MySQL 集成用例自动跳过）
mvn -q -pl services/delivery -am test

# 打开真实 MySQL 集成用例（需本机 3307 的 MySQL；库名见测试类注释）
$env:DELIVERY_IT_MYSQL='true'; mvn -q -pl services/delivery -am test
```

预期：构建成功、测试失败数为 0；MySQL 集成用例在未设环境变量时显示为跳过而不是失败。

### 13.5 验收口径现状

- 已交付的 4 个公开 + 1 个内部 operation 有对应的 MVC/用例/集成测试。
- 演示链路（脚本上报心跳 → 买家查位置 → 送达 → 再查被拒）已有本地冒烟记录，记录在 `BASELINE.md`；本文不复制其中的数字。
- 「网关就绪」不等于「端到端联调完成」：当前没有真机、没有真实地图、没有生产 Redis 的联调证据，相关结论一律以降级口径书写。

## 14. 技术债与演进

### 14.1 本期未实现的五项能力（每项一行）

| 能力 | 状态 | 当前事实 | 去向 |
|---|---|---|---|
| SSE 推送 | **本期未实现**（开关后置） | 内容协商固定 JSON，`Accept: text/event-stream` 被忽略，买家靠短轮询 | 另开变更实现流式推送 |
| 轨迹抽稀（Douglas-Peucker） | **本期未实现**（不抽稀） | 轨迹按契约 `limit` 分段，无抽稀算法与阈值 | 与分段加载一起做，先有实测密度 |
| 按月分表 | **本期未实现**（单表） | 4 表都是单表；`@ShardingKey` 只声明、拦截器未注册 | 按 §8.7 双写/回灌/切读/收缩 |
| `rider_profile` | **本期未建表** | 身份由订单骑手账号列判定；档案/车辆/健康证/启用状态无持久化 | 运力与档案类 operation 一并落地 |
| `delivery_alert` | **本期未建表** | 超时/偏航/异常停留不落表，预警接口未交付 | 检测、落表、处置与 DASH 聚合一起设计 |

### 14.2 34 条未交付 operation 的去向

| 组 | 条数 | 去向 |
|---|---|---|
| 报价与消费者订单 | 4 | 依赖报价/地址/支付前状态；先定金额与配送范围口径，再落消费者下单链路 |
| 消费者售后动作 | 3 | 催单依赖通知通道；确认收货依赖 `COMPLETED`；退款依赖 SETTLE |
| 商户接单与备货 | 5 | 先把 `PENDING_ACCEPT / PREPARING / READY` 三态跑通，再接商户端 |
| 骑手任务与档案 | 6 | 先建 `rider_profile` 与派单/抢单链路，再开任务列表与在线状态 |
| 运营调度与运力 | 16 | 依赖档案、预警表、聚合看板与运营角色鉴权；建议最后做 |

这五组不是「按接口数量平均分配」的待办，而是有依赖顺序的：**档案与状态机是前置，运营看板是后置**。先做运营接口会得到一堆没有数据来源的空壳。

### 14.3 其他已知债

| # | 债 | 影响 | 建议 |
|---|---|---|---|
| 1 | 四态不可达（`PENDING_PAYMENT` / `PENDING_ACCEPT` / `PREPARING` / `READY`） | 商户与支付前链路无法表达 | 与商户接单、支付回调一起落，不单独补状态 |
| 2 | 金额两列占位 | 总额与配送费没有业务含义 | 与报价链路一起定；定稿前不要读这两列做展示 |
| 3 | `riderName` 本期不返回 | 买家端不显示骑手姓名 | 等 `rider_profile` 落地；当前前端按缺省处理，不显示假名 |
| 4 | 轨迹同步入链（未接 MQ） | 心跳 RT 含数据库事务 | 先压测再决定是否异步；异步化时保留幂等与链尾语义 |
| 5 | 指标/告警缺失（§12.2） | 故障靠人工发现，业务指标无法自动计算 | 独立变更引入 actuator + micrometer，先补最小指标 |
| 6 | 无独立限流 | 心跳以外的写接口没有服务内限频 | 与网关限流分工，不要用幂等键冒充限流 |
| 7 | 无归档/出证实现 | 轨迹只增不减，长期容量与出证缺配套 | 归档随分表一起做；出证复用 TICKET |
| 8 | 收货人姓名/电话无写入路径 | 加密与脱敏只是设计口径 | 写入路径落地时同时落 R-07，不能先写明文后补 |
| 9 | 无运营角色判定 | 运营类 operation 全部未交付 | 随运营接口一起做，避免「有接口没鉴权」 |
| 10 | `scripts/run-service.mjs` 的 delivery 说明仍是骨架期文字 | 启动器提示与现状不符 | 属其他写域，已进 NEEDS；本服务文档以 §2.5 为准 |

### 14.4 建议的演进顺序

先补观测（最小指标 + 依赖健康检查，让后续变更能被验证）→ 补档案与状态机（`rider_profile`、商户接单、四态流转，这是 34 条里大半接口的前置）→ 补预警（`delivery_alert` + 检测 + 处置，与 DASH 口径一起定）→ 补运营看板（聚合走从库/异步）→ 有实测数据量后再启用分表与抽稀 → 最后在轮询已被验证的前提下替换为 SSE。

## 15. 附录

### 15.1 术语

| 术语 | 含义 |
|---|---|
| operation | 契约里的一个「方法 + 路径」组合；本文用它统计交付面 |
| 内部 operation | 不进公开 `paths`、不经网关、只允许服务间直连的接口（本服务指内部建单） |
| 订单月 | 由订单创建时间推导出的 `YYYYMM`；轨迹/事件的查询与路由按它定位，不按行内入库时间 |
| 链锚点 | 每单每月一行，保存该月最后一条轨迹的哈希；同单写入的串行化点 |
| 哈希链 | 轨迹点的哈希包含前链哈希、行数据与服务端时间戳；只增不改 |
| 抽稀 | 按几何算法减少轨迹点数量（Douglas-Peucker）；本期未实现 |
| 分表 | 按订单月拆成多张物理表；本期只建单表、注解预留 |
| 围栏 | 取货/送达时必须位于目标点一定半径内；超距拒绝且状态不变 |
| fail-closed | 无法证明「允许」时按拒绝处理（围栏不可测、内部 Token 未配置） |
| 降级 | 非核心能力失败时继续主流程（Redis 故障时的位置与去重） |
| 统一信封 | 平台统一响应结构（`code / message / data / traceId / timestamp`），成功码为 0 |

### 15.2 自检命令

| 校验目的 | 命令 | 预期结果 |
|---|---|---|
| 章节完整性 + 裁剪标记 + 路径可解析 | `node scripts/check-service-tech-docs.mjs` | 退出码 0；`delivery` 置「已交付」后输出含 `delivery(进程型): 章节 15/15` 的通过行，未登记前只统计不判红 |
| 同上，机器可读 | `node scripts/check-service-tech-docs.mjs --json` | 退出码 0、`problems` 为空；未登记前 `summary.delivered=0`、`summary.undeliveredServices` 含 `delivery` |
| `E-`/`P-`/`C-` 编号有效性 | `node scripts/check-doc-consistency.mjs` | 退出码 0，PASS 计数含本文件；`E-09` / `E-52`~`E-55` / `C-20` 均可解析 |
| 契约与文档状态一致性 | `node scripts/check-doc-contract-status.mjs` | 退出码 0 |
| 契约 ↔ 产物漂移（只报告） | `node scripts/check-contract-drift.mjs --report` | 退出码 0，已知落后项逐条打印 |
| Java 分层 | `node scripts/check-java-layering.mjs --service delivery` | 退出码 0，输出 `violations=0` |
| 构建与测试 | `mvn -q -pl services/delivery -am test` | 退出码 0；MySQL 集成用例未设 `DELIVERY_IT_MYSQL` 时跳过而非失败 |
| 未交付条数复核（PowerShell） | `(Select-String -Path 'services/delivery/docs/openapi.yaml' -Pattern '^    (get|post|put|patch|delete):').Count` | 输出契约顶层 `paths` 的方法键总数；减去 4 个已交付公开 operation 应等于 §7.3 的 34 条 |

#### 人工核对（契约与库表一致性）

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 表数量与表名 | `services/delivery/docs/er.md` 实体清单 | 逐表一一对应，无增无减 |
| 分片键与分表策略 | `services/delivery/docs/er.md` 的分库分表方案节 | 分片键与「哪些表按月」结论一致 |
| 事务边界与幂等键 | `services/delivery/docs/er.md` 的关键设计约定节 + 本文件对应章 | 表述互相引用且无矛盾 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### 15.3 维护约定

- 事实变化时改唯一出处（契约 / `er.md` / `env.md` / `BASELINE.md`），再同步本文结论；**不允许**为迁就本文去改契约或库表。新增/交付 operation 时同时更新 §7.2 与 §7.3，保证两边条数互补。
- 新增表或启用分表时更新 §8.2 与 §8.6；`rider_profile` / `delivery_alert` 一旦建表，必须从缺口表移除并补链路。引入指标组件时重写 §12.2，在那之前不得描述不存在的指标、面板或告警。
- 章节名与顺序由 `docs/standards/14-服务技术文档规范.md` 定义；改章名必须按该规范 §九 同批改门禁常量，不允许只改本文。