# 配送服务（DELIVERY）数据库设计说明书

> 内容：**ER 图 + 分库分表方案 + 数据字典 + 表设计说明书**（§1 图 / §2 实体清单 / §3 设计约定 / §4 关系说明 / §5 分库分表 / §6 数据字典 / §7 表设计说明书）。
> 依据文档：`docs/design/产品设计文档.md` v1.0（基线）（§5.15 / §8.3.1；§6.4 无 DELIVERY 接口草案，见《微服务边界与职责基准》§4-C01/SSOT C-01，接口以 openapi.yaml 为准）、
> `docs/design/微服务边界与职责基准.md` v1.6（§2.14 / §3 / §4.5）、`docs/design/高并发架构演进设计.md` v1.0（§2.1~§2.6）、`services/delivery/docs/openapi.yaml` v1.4.0（`align-delivery-docs-and-add-distance` 由 v1.3.0 纯增量升版：`RiderRealtimeLocation` 增可选 `dropoff` / `distanceMeters`，不新增 operation；交付面仍为 4 个公开 operation + 1 个服务端间内部接口，表设计未变，**唯一可手改源**）。
> 数据域归属：**配送域**（§4.5 未单列，本文档随 M2 补充定义）——6 张表设计（含 1 张轨迹链锚点表）落共享主库 + `delivery_` schema 前缀隔离（Java 域既有路线），另 1 个 Redis 结构（骑手实时位置，不入库）；**本期（`implement-delivery-realtime`）只落地 4 张单表**（`delivery_order` / `delivery_order_event` / `delivery_track` / `delivery_track_anchor`），**不建 `rider_profile` / `delivery_alert`**（设计保留，见 §2/§5.2）。
> 口径：与 openapi.yaml 冲突时以 openapi.yaml 为准。
> 版本：v1.3 · 2026-11-30（本期数据层增量：`delivery_order` 增 `trade_order_id`（交易单号，`uk_trade_order` 唯一索引作建单幂等锚点，与必填 `Idempotency-Key` 双保险）与 `rider_account_id`（骑手账号 ID，替代本期不建的 `rider_profile` 判定骑手身份）；**本期按 4 张单表落地（DDL 见任务 3.1）**、Mapper 注解已按 `createdAt` 分表预留；`total_amount`/`delivery_fee` 本期占位 `0.00`（内部建单不含金额字段、DELIVERY 不计算不结算）；**不建** `rider_profile` / `delivery_alert`）。
> 上一版：v1.2 · 2026-11-16（契约一致性修订：`READY` 双语义与派单/接单/转调度、`ABNORMAL` restore 与 `ALERT_RESOLVE`/`RESTORE` 事件、`orderCreatedAt` 分表路由、金额 API `number`、密文列 `varchar(255)` + 加密格式、八项依赖与 GPS/高德前端直连、轨迹链锚点与同订单串行写、`r_` 前缀统一；接口对齐 openapi v1.2.0）。
> 更早版本：v1.1 · 2026-09-11（骑手端设计落地 + 车型/大件兼容 L-07 + 实时位置共享 L-08——delivery_order 增商铺取货点/货件规格/车型要求，rider_profile 增车辆类型/车牌/载重容积，rider_location 增车型；接口映射对齐 openapi v1.1.0）。

## 1. ER 图（Mermaid）

```mermaid
erDiagram
    %% DELIVERY 配送域 ER 图 · 本地配送 L-01~L-08（下单定位/状态机跟踪/商家接单备货/运营调度/运力管理/轨迹存证/车型大件兼容/骑手端与实时位置共享）
    %% 存储：共享主库 + delivery_ schema 前缀隔离；只增流水类按月分表(delivery_order/delivery_order_event/delivery_track_YYYYMM)
    %% 位置/轨迹按 R-03 分级授权(本人可见→授权可见→脱敏公示)、敏感字段密文(R-07)；轨迹只增不改+哈希存证(复用P-02)
    %% 结算复用 SETTLE、骑手信用复用 CRED、预警上报 DASH、出证复用 TICKET、账号/商品只读引用——逻辑关联、非外键
    %% L-07 车型与大件兼容：车辆类型 E_BIKE(电动车)/CAR(汽车)、货件规格(常规/大件)、派单按车型匹配
    %% L-08 骑手端与实时位置共享：骑手端位置心跳(POST /delivery/rider/location)写 Redis + 轨迹异步入存证链；配送中买家可见、送达即切断(R-03 授权可见级)
    %% 本期(implement-delivery-realtime)只建 delivery_order/delivery_order_event/delivery_track/delivery_track_anchor 四张单表(不启用按月路由,注解已预留)；
    %% RIDER_PROFILE/DELIVERY_ALERT 为设计保留、本期不建，骑手身份改由 delivery_order.rider_account_id 判定

    DELIVERY_ORDER {
        varchar order_id PK "配送单号D-前缀,号段连续可读如D-2026090801"
        varchar trade_order_id UK "交易单号(TRADE订单业务号,契约maxLength 64),逻辑关联TRADE.order(非外键);uk_trade_order唯一=建单幂等锚点,NULL豁免"
        bigint rider_account_id "骑手账号ID(ACC bigint内部账号,逻辑关联非外键);空=待分配,骑手类接口校验X-User-Id"
        bigint consumer_id "下单消费者:DB bigint内部账号ID(ACC权威),对外展示/日志用acc_前缀;只读引用,本人可见越权2002"
        varchar merchant_id "商户编号m_前缀,只读引用,本商户可见越权2002"
        varchar merchant_name "商家名称快照,脱敏展示"
        decimal merchant_pickup_lng "商铺取货点经度,L-08导航到商铺"
        decimal merchant_pickup_lat "商铺取货点纬度"
        varchar merchant_pickup_detail "商铺取货地址详情,脱敏存储"
        decimal address_lng "收货经度,R-03位置最小化/分级授权"
        decimal address_lat "收货纬度"
        varchar address_detail "收货地址详情,脱敏存储R-07"
        varchar receiver_name "收货人姓名,脱敏存储"
        varchar receiver_phone "收货人电话,密文AES-256-GCM,输出脱敏138****5678"
        json items "商品清单[{itemId,qty}]"
        decimal total_amount "订单总额(含配送费),DB decimal(18,2)/API number;本期占位0.00(不计算金额)"
        decimal delivery_fee "配送费,DB decimal(18,2)/API number;快照非账务;本期占位0.00"
        enum cargo_type "货件类型:NORMAL常规/OVERSIZED大件(L-07)"
        decimal cargo_weight_kg "货件重量kg,大件必填"
        decimal cargo_volume_m3 "货件体积m3,大件必填"
        enum vehicle_required "车型要求:E_BIKE/CAR,大件= CAR(L-07派单匹配)"
        varchar remark "消费者备注"
        enum status "状态机:PENDING_PAYMENT/PENDING_ACCEPT/PREPARING/READY/DELIVERING/DELIVERED/COMPLETED/CANCELLED/ABNORMAL;READY双语义(rider_id空=待派单/非空=已派单待取货)"
        varchar rider_id "骑手编号r_前缀,派单后回填且assign即DELIVERING;空=待派单"
        datetime estimated_at "预计送达时间"
        datetime created_at "下单时间,订单月路由键(event/track以orderCreatedAt参数路由)"
    }

    DELIVERY_ORDER_EVENT {
        bigint event_id PK "雪花ID,infra-idgen"
        varchar order_id "所属配送单,随单同月分表"
        enum action "处置动作:STATUS_CHANGE/ACCEPT/REJECT/PROGRESS/TRANSFER/ASSIGN/REASSIGN/CANCEL/URGE/CONFIRM/RIDER_ACCEPT/RIDER_PICKUP/RIDER_DELIVER/ALERT_RESOLVE/RESTORE"
        enum from_status "变更前状态,初始/催单为空"
        enum to_status "变更后状态,时间轴status"
        enum operator_type "操作方:CONSUMER/MERCHANT/RIDER/OPS/SYSTEM"
        varchar operator_id "操作人编号,审计留痕"
        varchar reason "原因留痕:拒单/取消/改派(计信用A-07)"
        datetime occurred_at "事件发生时间,时间轴at"
        datetime created_at "入账时间,非路由键(路由用订单created_at→orderCreatedAt)"
    }

    DELIVERY_TRACK {
        bigint track_id PK "雪花ID"
        varchar order_id "所属配送单,随单同月分表"
        decimal lng "轨迹经度"
        decimal lat "轨迹纬度"
        datetime at "定位时间戳"
        varchar hash "存证哈希:SHA-256(前链hash+行数据+时间戳),只增不改P-02;同order_id串行写"
        datetime created_at "写入时间,非路由键(路由用订单created_at→orderCreatedAt)"
    }

    DELIVERY_TRACK_ANCHOR {
        varchar order_id PK "所属配送单,与delivery_track同order_id"
        char month PK "订单月YYYYMM(按订单created_at),随链锚点同月分表"
        varchar last_hash "该订单该月最后一条轨迹的链hash,下一条hash的输入"
        datetime updated_at "链尾最后追加时间"
    }

    %% RIDER_PROFILE / DELIVERY_ALERT：本期不建（设计保留），字段为 M2 目标形态
    RIDER_PROFILE {
        varchar rider_id PK "骑手编号r_前缀,号段连续可读如r_20260901001"
        varchar name "骑手姓名,密文AES-256-GCM(IV+Tag+Base64);本人解密全名,运营/他人脱敏王*傅"
        varchar id_no "证件号,密文AES-256-GCM"
        varchar mobile "手机号,密文AES-256-GCM(IV+Tag+Base64),输出脱敏"
        boolean realname_status "实名核验状态"
        enum vehicle_type "车辆类型:E_BIKE电动车/CAR汽车(L-07)"
        varchar vehicle_no "车牌号,密文IV+Tag+Base64,输出脱敏冀A·***88(CAR必填)"
        decimal max_load_kg "最大载重kg(CAR大件能力)"
        decimal max_volume_m3 "最大容积m3"
        enum health_cert_status "健康证:VALID/EXPIRING/INVALID"
        date health_cert_valid_to "健康证有效期至"
        enum background_check "背景核验:PASSED/PENDING/REJECTED,复用A-06/F-03思路"
        decimal completion_rate "接单履约率0-1,信用权威在CRED,本表只读/事件同步"
        decimal overdue_rate "超时率0-1"
        int complaint_count "投诉数,信用档案复用A-06/F-03思路"
        boolean enabled "启用状态,停用后不可派单"
        datetime created_at "建档时间"
        datetime disabled_at "停用时间,软关闭留痕"
        varchar disable_reason "停用原因留痕"
    }

    DELIVERY_ALERT {
        varchar alert_id PK "预警号dal_前缀"
        varchar order_id "关联配送单,逻辑关联"
        enum type "异常类型:OVERDUE/DEVIATION/ABNORMAL_STAY"
        varchar detail "异常详情"
        enum status "处理状态:OPEN/RESOLVED,人工处置C8"
        datetime detected_at "检测时间"
        datetime resolved_at "处置时间"
        varchar resolved_by "处置人(运营账号ID),脱敏留痕"
        datetime created_at "创建时间"
    }

    RIDER_LOCATION {
        varchar rider_id PK "骑手编号r_前缀,Redis键rider:loc:{rider_id}"
        decimal lng "实时经度"
        decimal lat "实时纬度"
        enum online_status "在线状态:ONLINE/DELIVERING/OFFLINE"
        enum vehicle_type "车辆类型:E_BIKE/CAR(调度看板车型筛选)"
        varchar current_order_id "当前配送单,配送中时有值"
    }

    DELIVERY_ORDER ||--o{ DELIVERY_ORDER_EVENT : "状态流转/处置留痕,只增不改"
    DELIVERY_ORDER ||--o{ DELIVERY_TRACK : "轨迹存证,只增不改"
    DELIVERY_ORDER ||--|| DELIVERY_TRACK_ANCHOR : "轨迹链锚点,同order_id串行写"
    RIDER_PROFILE ||--o{ DELIVERY_ORDER : "派单承接/骑手接单,车型匹配(L-07)"
    DELIVERY_ORDER ||--o{ DELIVERY_ALERT : "异常预警,逻辑关联"

    %% trade_order_id → TRADE.order（逻辑关联、非外键）：uk_trade_order 唯一索引为建单幂等锚点（同一交易单重复建单返回首次结果）
    %% rider_account_id → ACC.account（逻辑关联、非外键）：骑手身份判定，替代本期不建的 rider_profile
    %% RIDER_LOCATION 存 Redis(在线状态/实时位置/车型,骑手端心跳刷新),不入 MySQL;经 rider_id 与 rider_profile 逻辑关联
    %% 外部逻辑关联(经内部接口/事件,非外键):consumer_id→ACC(账号实名,只读引用);merchant_id→TRADE/CRED(只读引用);
    %% 骑手信用/拒单履约事件→CRED(A-06/F-03,上报评分);结算/退款→SETTLE(I-04分账反向,支付确认回调驱动状态机);
    %% 超时/偏航/异常停留预警→DASH(A-08聚合);轨迹出证/纠纷仲裁→TICKET(D-02/T-15,复用不建第二套);
    %% 位置/轨迹数据源=骑手端手机GPS心跳(POST /delivery/rider/location,前端直连,不做北斗硬件对接);商品清单items→PROD只读取数;
    %% 导航经地图开放平台(高德)按车型唤起(E_BIKE=骑行/CAR=驾车),H5内嵌地图兜底——坐标由本服务提供、Key由前端环境变量管理
```

## 2. 实体清单

| 实体（表名） | 存储介质 | 说明 |
|---|---|---|
| `delivery_order` | 共享主库（delivery_ schema），**按月分表** | 配送单主表：下单/地址/金额/商家/骑手 + 状态机当前态（L-01/L-02）；**商铺取货点坐标 + 货件规格 + 车型要求**（L-07/L-08 导航与派单匹配）；**本期新增 `trade_order_id`（交易单号，`uk_trade_order` 幂等锚点）与 `rider_account_id`（骑手身份）** |
| `delivery_order_event` | 共享主库，**随单同月分表** | 订单状态流转 + 处置留痕（接单/拒单/备货/出餐/派单/改派/取消/催单/确认 + **骑手接单/取货/送达** + **预警处置/异常恢复 `ALERT_RESOLVE`/`RESTORE`**），承载状态时间轴 + L-04 治理审计 |
| `delivery_track` | 共享主库，**按月分表** | 配送全程位置轨迹存证：只增不改 + SHA-256 哈希链（L-06，复用 P-02；数据源 = 骑手端位置心跳，服务端异步入链）；**同一 `order_id` 串行写入**，链尾由 `delivery_track_anchor` 锚定 |
| `delivery_track_anchor` | 共享主库，**随 `delivery_track` 同月分表** | 轨迹哈希链锚点：每 `(order_id, month)` 一行，保存该月最后一条轨迹的 `last_hash`，支撑跨归档连续与并发写串行化（X-18；表结构与串行化的架构评审项见 §3 关键设计约定「轨迹哈希链与串行写（X-18）」，实现已存在（行锁 + 链锚点）） |
| `rider_profile` | 共享主库 | 骑手/配送员档案：实名/健康证/背景核验/信用（履约率/超时率/投诉）/启用状态（L-05）+ **车辆类型/车牌/载重容积（L-07 车型兼容）**；**本期（`implement-delivery-realtime`）不建**（设计保留；骑手身份改由 `delivery_order.rider_account_id` 判定） |
| `delivery_alert` | 共享主库 | 配送异常预警（超时/偏航/异常停留），推送线索人工处置（L-06 → A-08）；**本期不建**（设计保留，后续变更落地） |
| `rider_location` | Redis（内存态，不入库） | 在线骑手实时位置 + 在线状态 + **车型**（买家实时位置 S-31 与调度看板地图 O-03，骑手端心跳刷新） |

> **本期落地口径（2026-11-30，`implement-delivery-realtime`）**：本期按 **4 张单表**落地（DDL 见任务 3.1）——`delivery_order` / `delivery_order_event` / `delivery_track` / `delivery_track_anchor`（列定义、索引与 `uk_trade_order` 见 §6、§7）；`rider_profile` / `delivery_alert` **本期不建**（上表为 M2 设计保留），骑手身份由 `delivery_order.rider_account_id` 判定、异常预警本期不落表；四表**本期单表、Mapper 注解已按分表预留**（§5.2/§5.3）。

> 结算/退款复用 SETTLE、骑手信用复用 CRED、预警聚合上报 DASH、轨迹出证复用 TICKET、账号/商品只读引用 ACC/TRADE/PROD——本服务不重复建结算/存证体系。

## 3. 关键设计约定

- **R-03 位置/轨迹分级授权**：位置/轨迹按「本人可见 → 授权可见 → 脱敏公示」三级——消费者本人可见全程轨迹（`GET /delivery/orders/{orderId}/track`）；**骑手实时位置仅「配送中」对下单买家授权可见**（`GET /delivery/orders/{orderId}/rider-location`，**本期不实现 SSE（开关后置），前端 5s 短轮询兜底★**，送达即切断）；仲裁/监管经授权可见；调度看板地图热力仅脱敏聚合、最小化展示（`GET /delivery/ops/riders/locations`）。
- **R-07 敏感个人信息加密存储**：收货人电话、骑手证件号/手机号/姓名/**车牌号**等 L1 敏感字段 AES-256-GCM 加密存储、脱敏输出（如 138\*\*\*\*5678、王\*傅、冀A·\*\*\*88）；收货地址/商铺取货地址详情脱敏存储。**密文格式统一为 `IV + Tag + Base64`**，密钥版本独立记录（数据库仅存密文与密钥版本号，密钥本体由 KMS/HSM 管理，不落库）；密文列统一 `varchar(255)`（§6）；骑手姓名本人可见解密全名、运营/他人脱敏（X-22）。
- **P-02 存证只增不改（复用不重建）**：`delivery_track` 时间戳 + SHA-256 哈希链（前链 hash + 行数据 + 时间戳），只增不改（应用层禁 UPDATE/DELETE，库层回收写权限）；**轨迹点由 DELIVERY 服务端在骑手端位置心跳（POST /delivery/rider/location）时异步写入存证链**（**本期不抽稀**：Douglas-Peucker 10m / 每段 200 点★为后续设计，本期按契约仅 `limit` 分段，默认 200 / 上限 500）；轨迹出证复用 TICKET（D-02/T-15），**不建第二套存证/出证体系**。
- **复用 SETTLE 结算（不重复建）**：配送费/退款复用 SETTLE（I-04 分账反向）；订单状态机 `PENDING_PAYMENT → PENDING_ACCEPT` 由 SETTLE 支付确认回调驱动，本服务无金额沉淀/余额字段（配送费为快照字段，非账务）。
- **派单方式（2026-09-11 定档，2026-11-16 契约修订）**：**人工派单**——配送多为非即时需求，**不引入派单算法**；运营端按车型/距离/负载简单筛选辅助人工选择（R-05 AI 只标记不决策原则保留于 AI 视觉/预警场景，不适用于派单）；异常预警只推送线索、人工处置（C8），不自动定责。
- **派单/接单/转调度单一解释（X-01）**：运营强派 `assign` 写 `rider_id` 并**直接进入 `DELIVERING`**；骑手 `accept` 仅接受 `READY` 且 `rider_id` 为空的公开任务（抢单）→ `DELIVERING`；`transfer` 只把订单转运营调度、状态**保持 `READY`**；**`READY` 双语义：`rider_id` 空=待派单、非空=已派单待取货**，不新增 `ASSIGNED` 状态。冲突：已派单再强派 → `3007` + `reason=DISPATCH_CONFLICT`；已派单再抢单 → `3007` + `reason=STATUS_NOT_ALLOWED`。`(待确认：随对应功能裁剪作废——强派绕过；裁剪版不交付该能力；原问题：运营强派是否绕过骑手接单确认)`
- **L-07 车型与大件兼容（2026-09-11 新增）**：车辆类型 `E_BIKE`（电动车，常规小件）/`CAR`（汽车，可运大件）；运单携带货件规格（`cargo_type` NORMAL/OVERSIZED + 重量/体积）与 `vehicle_required` 车型要求（OVERSIZED 必为 CAR）；**派单/骑手接单按车型匹配**——骑手接单时校验 `vehicle_type`/`max_load_kg`/`max_volume_m3` 是否满足运单要求，不满足 → 3007「车型不匹配」；骑手可切换车型（`PUT /delivery/rider/profile`），更新后按新车型参与任务分发。
- **L-08 导航与位置共享（2026-09-11 新增）**：运单快照商铺取货点（`merchant_pickup_*`）与配送点（`address_*`）坐标，骑手端按车型唤起地图开放平台导航（E_BIKE=骑行 / CAR=驾车，H5 内嵌地图兜底）；地图 Key 由前端环境变量管理、不经本服务落库；取货/送达上报做 **GPS 围栏校验**（骑手须位于取货/送达点附近），不满足 → 3007「请到达指定地点后再操作」。
- **越权（IDOR）**：订单仅当事人可见——消费者本人（`consumer_id`）/本商户（`merchant_id`）/当事骑手（`rider_id`）/平台运营角色（`/ops`），越权报 2002；骑手档案本人可见完整、他人仅脱敏，运营角色可见（2002）。
- **状态机**：配送订单 9 态（§5.15.5/PRD §6.10）`PENDING_PAYMENT → PENDING_ACCEPT → PREPARING → READY → DELIVERING → DELIVERED → COMPLETED`，分支 `CANCELLED`、`ABNORMAL`；`READY` 双语义（`rider_id` 空=待派单 / 非空=已派单待取货）；骑手接单 `READY → DELIVERING`、取货/送达为 DELIVERING 内动作；**`ABNORMAL` 可经运营 `restore` 恢复至 `READY` 或 `DELIVERING`**（写 `RESTORE` 事件，恢复目标状态规则 `(待确认：随对应功能裁剪作废——RESTORE 判定；裁剪版不交付该能力；原问题：READY/DELIVERING 的恢复目标判定条件)`）；非允许状态操作报 3007。
- **预警处置（X-12）**：`delivery_alert` 由 `OPEN → RESOLVED`（`POST /delivery/ops/alerts/{alertId}/resolve`，`resolution: HANDLED`/`FALSE_ALARM` + `reason`），写 `resolved_at`/`resolved_by` 与 `delivery_order_event.action=ALERT_RESOLVE` 留痕；`(待确认：随对应功能裁剪作废——预警落列；裁剪版不交付该能力；原问题：处置结论是否单独落列，或仅存于 detail/reason)`。
- **幂等与并发**：下单 `POST /delivery/orders`、派单 `assign`、改派 `reassign`、骑手接单 `accept` 四类写接口要求 `Idempotency-Key`（required、≤64 字符）；同键重放返回首次结果、同键不同意图返回 `3008`；同一骑手并发接单/派单幂等/乐观锁拦截（3007「已改派，请刷新」）；接单/拒单/备货/出餐/取货/送达二次确认。
- **建单幂等（本期 D8）**：`POST /delivery/internal/orders`（服务端间建单）要求必填 `Idempotency-Key`（缺失 → `400+1001`），并以 `delivery_order.uk_trade_order`（`trade_order_id` 唯一索引）为准与请求头**双保险**——同一交易单重复提交（同键或不同键）返回首次配送单、不产生第二张单；正确性不依赖 Redis。`trade_order_id` 可空且 NULL 豁免唯一判定（内部建单必传；NULL 仅留给未来无交易单号的直下单场景）。
- **本期单表与骑手身份（D3/D5）**：`delivery_order` / `delivery_order_event` / `delivery_track` / `delivery_track_anchor` 四表**本期按 4 张单表落地（DDL 见任务 3.1）**，Mapper 保留 `@ShardingKey(orderCreatedAtField="createdAt")` 声明但**不启用按月路由**（§5.2/§5.3），列名与注解已按分表预留；**本期不建 `rider_profile`**，骑手身份由 `delivery_order.rider_account_id`（`bigint`，可空 = 待分配）判定——骑手类接口校验 `X-User-Id` 与本列相等（不等 → `403+2002`），`rider_id`（`r_` 前缀）保留为展示与派单凭据、本期由建单写入固定演示值。
- **骑手档案生命周期（X-10）**：运营端 O-04 **代建**档案、**核验**（实名/健康证/背景核验结果）与**停用/启用**；骑手本人仅维护车辆信息（车型/车牌/载重/容积）与查看本人档案；**CRED 为信用权威**，本服务的履约率/超时率/投诉数为只读引用/事件同步，不反向覆盖 CRED；`(待确认：随对应功能裁剪作废——骑手自注册；裁剪版不交付该能力；原问题：是否允许骑手自注册)`。
- **处置留痕审计**：接单/拒单/备货/出餐/派单/改派/取消/催单/**骑手接单/取货/送达**全部落 `delivery_order_event` 留痕可审计（L-04 治理口径，operator_type 增 RIDER）；拒单原因留痕计入信用（A-07，事件上报 CRED）；审计日志 ≥6 个月（WORM/哈希链）。
- **分布式 ID**：写库 Java 域雪花 ID（`infra-idgen`）+ 可读业务号（号段 `id_allocator`：`order_id` `D-` 前缀、`rider_id` `r_` 前缀）；workerId Redis INCR + 租约；**时钟回拨三档预案**（L1 ≤5s 退避 → L2 自动切号段兜底 → L3 拒绝发号，Prometheus 指标 + Alertmanager 分级告警，见高并发 §2.3.1~§2.3.4）适用。
- **分表**：`delivery_order`/`delivery_order_event`/`delivery_track`/`delivery_track_anchor` 按月分表（§5.2）；`rider_profile`/`delivery_alert` 主数据/工作单不分片；**event/track 以订单 `created_at` 作为 `orderCreatedAt` 路由参数**，行内 `created_at` 是入库时间、**不作路由键**；不依赖 ID 内嵌时间戳。`(待确认：随对应功能裁剪作废——分表参数名；裁剪版不交付该能力；原问题：公共分表层是否接受 `orderCreatedAt` 参数名)`；**本期不启用路由、按 4 张单表落地（DDL 见任务 3.1）**（§5.2/§5.3）。
- **轨迹哈希链与串行写（X-18）**：`delivery_track.hash = SHA-256(前链 hash + 行数据 + 时间戳)`，只增不改；**同一 `order_id` 的轨迹写入串行化**（DB 行锁或 Redis 锁），链尾写入 `delivery_track_anchor.last_hash`（每 `(order_id, month)` 一行）；跨归档时归档清单携带该段最后 hash，保证链连续。`(待确认：锚点表结构与串行化的架构评审——实现已存在（行锁 + 链锚点），待评审确认)`
- **金额口径（X-04）**：DB `decimal(18,2)`；API 输出 `number`（openapi v1.4.0，`minimum:0`）；服务端按 decimal 计算并保留两位小数；未来若改字符串小数属**破坏性升版**，不在本版实施。`(待确认：随对应功能裁剪作废——金额精度；裁剪版不交付该能力；原问题：是否接受 JSON number 的金额精度风险)`；**本期不计算金额**——内部建单契约不含 `totalAmount`/`deliveryFee`，`total_amount`/`delivery_fee` 两列占位 `0.00`（§6.1/§7.1，红线 R-01）。
- **实时推送**：订单状态/位置实时推送**本期不实现 SSE（开关后置）**，前端 5s 短轮询兜底★；**本期不抽稀**（Douglas-Peucker 10m / 每段 200 点★为后续设计、后补），契约 v1.4.0 仅 `limit` 分段（默认 200 / 上限 500）；后续抽稀启用后再叠加分段加载（README §4.2）降低带宽；骑手实时位置/在线状态/车型走 Redis 心跳（TTL 30s~60s★），不入 MySQL。

## 4. 关系说明

| 关系 | 基数 | 说明 |
|---|---|---|
| DELIVERY_ORDER — DELIVERY_ORDER_EVENT | 1 : N | 状态流转/处置留痕，只增不改（承载时间轴 + 治理审计） |
| DELIVERY_ORDER — DELIVERY_TRACK | 1 : N | 轨迹存证，只增不改 + 哈希链（L-06） |
| DELIVERY_ORDER — DELIVERY_TRACK_ANCHOR | 1 : 1 | 轨迹链锚点（每 `(order_id, month)` 一行），同 `order_id` 串行写，保存链尾 `last_hash`（X-18） |
| DELIVERY_ORDER — TRADE.ORDER | 1 : 0..1 | 交易单号 `trade_order_id`（逻辑关联、非外键）；`uk_trade_order` 唯一索引 = 建单幂等锚点（同一交易单重复建单返回首次结果）；本期 TRADE 侧仍为桩（`P-34`） |
| RIDER_PROFILE — DELIVERY_ORDER | 1 : N | 派单承接/骑手接单（车型匹配 L-07；骑手端 M2 交付、设计先行）；**本期 `rider_profile` 不建**，骑手身份经 `rider_account_id` → ACC 账号判定 |
| DELIVERY_ORDER — DELIVERY_ALERT | 1 : N | 异常预警（逻辑关联，非外键）；**本期 `delivery_alert` 不建** |
| RIDER_LOCATION | 独立 | Redis 实体，经 `rider_id` 与 `rider_profile` 逻辑关联 |
| → ACC / TRADE / PROD / CRED / SETTLE / DASH / TICKET / GPS / 高德 | 逻辑关联 | 账号实名、商家/订单、商品清单与商品价、骑手信用、结算退款、预警聚合、轨迹出证与投诉跳转、位置数据源、导航唤起（只读引用/事件上报/前端直连，非外键；逐项见 §7.7） |

---

## 5. 分库分表方案

> 平台级策略以《高并发架构演进设计》v1.0 §2.1~§2.6 为准，本节做「平台策略 → DELIVERY 配送域」的落地映射。§2.2 分表方案表未单列 DELIVERY，本域按平台口径（只增流水类按月分表、主数据不分片）补充定义。

### 5.1 分库与隔离

| 阶段 | 平台形态 | DELIVERY 落位 |
|---|---|---|
| P1 地基期（M1） | 模块化单体共享主库（MySQL 8，主从读写分离） | 占位期不建表；M2 交付时表落共享主库，**`delivery_` schema 前缀隔离**（对齐高并发 §6 优化点① 硬边界：禁跨域直连读表） |
| P2 服务化期（M2） | 交易/结算独立库，其余域共享主库 | **DELIVERY 全程留共享主库**，不独立成库（非交易/结算域）；订单流水量级触发阈值后再评估独立成库（§5.7） |
| 容灾 | 两地三中心：同城双活 + 异地灾备 | RPO≤15min / RTO≤30min（L1）；DELIVERY 可用性 L2（≥99.9%），随共享主库容灾体系 |

### 5.2 DELIVERY 分片矩阵

| 表 | 分片方式 | 分片键 | 表命名 | 归档策略 | 里程碑 |
|---|---|---|---|---|---|
| `delivery_order` | **按月分表**（工作单，随单闭案） | `consumer_id` + `created_at`（本单下单时间） | `delivery_order_YYYYMM` | >12 月热转冷 OSS（Parquet/压缩），保留热表 12 个月 | M2 起 |
| `delivery_order_event` | **随单同月分表**（只增留痕） | `order_id` + `orderCreatedAt`（订单 `created_at`） | `delivery_order_event_YYYYMM` | 同 delivery_order（随单归档） | M2 起 |
| `delivery_track` | **按月分表**（只增流水 + 存证） | `order_id` + `orderCreatedAt`（订单 `created_at`） | `delivery_track_YYYYMM` | >12 月热转冷 OSS，**哈希链跨归档连续** | M2 起 |
| `delivery_track_anchor` | **随 `delivery_track` 同月分表**（链锚点，每订单每月一行） | `order_id` + `month` | `delivery_track_anchor_YYYYMM` | 随 `delivery_track` 归档，保留该段最后 hash | M2 起 |
| `rider_profile` | **不分片**（主数据，行数有限 + 强一致更新） | — | `rider_profile` | 不归档、不物理删除（停用=软关闭） | M2 起 |
| `delivery_alert` | 不分片（工作单，行数可控） | — | `delivery_alert` | 审计留痕 ≥6 个月（WORM/哈希链），处置后归档 | M2 起 |

> **本期落地口径（2026-11-30，`implement-delivery-realtime`）**：**本期单表、注解已按分表预留**——上表四张表（`delivery_order` / `delivery_order_event` / `delivery_track` / `delivery_track_anchor`）本期均建**单表**（表名不带 `_YYYYMM` 后缀、不启用路由插件），Mapper 保留 `@ShardingKey(orderCreatedAtField="createdAt")` 声明但不启用按月路由；上表分片矩阵为平台口径与**启用分表时的目标形态**，启用时只改路由开关、不改列定义与注解。`rider_profile` / `delivery_alert` 本期不建（设计保留，见 §2）。

> **分片阈值**（平台级建议初值，压测/数据增长标定）：单表 >2000 万行 或 >20GB 触发再分；按月分表天然可控，冷数据到点即归档，避免单表膨胀到亿级。
> 说明：`delivery_order_event`/`delivery_track` 随单同月分表（订单生命周期短、以小时计），保证「订单详情 + 状态时间轴 + 轨迹」同分片、免跨分片 JOIN；`delivery_order` 单内另建 `merchant_id + created_at` 二级索引，支撑商户列表下推（非跨片）。

### 5.3 分表路由规则

- **路由层**：M1 用 MyBatis-Plus 自定义分表插件（拦截按月路由）+ 统一 `ShardingKey` 注解；M2 分库后评估 ShardingSphere-Proxy（业务零改造）。
- **写入**：`delivery_order` 按本单 `created_at` 月份路由到 `delivery_order_YYYYMM`；**`delivery_order_event`/`delivery_track`/`delivery_track_anchor` 以订单 `created_at` 作为 `orderCreatedAt` 路由参数**（`ShardingKey` 显式声明：event/track/anchor 为 `order_id` + `orderCreatedAt`）→ `{表}_YYYYMM`。**行内 `created_at` 是入库时间（`delivery_track.created_at` 为写入时间），不作路由键**；不依赖 ID 内嵌时间戳。
- **查询**：订单详情/时间轴/轨迹查询先按 `order_id` 取订单的 `created_at` 得到订单月，再定位同月 `delivery_order_event_YYYYMM`/`delivery_track_YYYYMM` 表（**按订单月选表**，不按行内 `created_at`）。`(待确认：随对应功能裁剪作废——分表参数名；裁剪版不交付该能力；原问题：公共分表层是否接受 `orderCreatedAt` 参数名)`
- **本人/商户查询**（GET /delivery/orders、GET /delivery/orders/merchant）：带 `from/to` → 命中 1..N 张月表，按表分页后合并排序；**必须携带 `consumer_id`/`merchant_id` 下推**（水平越权校验 + 分片键剪枝）。
- **运营全量查询**（GET /delivery/ops/orders）：按 `status` 跨月筛选，聚合走异步/从库（§5.5），不进 OLTP 主库。
- **跨月查询**：禁止 SQL UNION 全表扫描；优先「业务键 + 日期范围」索引下推，跨月聚合走异步/从库。
- **禁止跨分片 JOIN / 聚合 / 事务**：运营看板总览（订单量/履约率/异常数/在线运力）走异步聚合 + 快照，不进 OLTP 主库。
- **本期（2026-11-30）**：路由插件**不启用**，四张表均落单表（`delivery_order` 等无 `_YYYYMM` 后缀）；`@ShardingKey(orderCreatedAtField="createdAt")` 注解与 `orderCreatedAt` 路由参数已按上节预留，启用分表时只改开关，不改列定义与查询形态（§5.2）。

### 5.4 分布式 ID 与主键策略

| 表 | 主键 | 生成方式 | 说明 |
|---|---|---|---|
| `delivery_order.order_id` | varchar 业务号 | 号段 `id_allocator`（连续可读） | API 输出 `D-` 前缀（如 D-2026090801），下单/跟踪凭据 |
| `delivery_order_event.event_id` | bigint 雪花 ID | 统一组件 `infra-idgen` | 接口内嵌（时间轴 timeline），无独立前缀输出 |
| `delivery_track.track_id` | bigint 雪花 ID | `infra-idgen` | 接口内嵌（轨迹点 points + hash），无独立前缀输出 |
| `delivery_track_anchor` | (`order_id`, `month`) 联合主键 | 随订单（无独立 ID） | 每订单每月一行，仅更新 `last_hash`/`updated_at`（X-18） |
| `rider_profile.rider_id` | varchar 业务号 | 号段 `id_allocator` | API 输出 `r_` 前缀（如 r_20260901001），派单/档案凭据 |
| `delivery_alert.alert_id` | varchar 业务号 | 号段/雪花 | API 输出 `dal_` 前缀，预警处置凭据 |

- workerId：Redis `INCR` 分配 + 实例重启复用（租约），撞车 → 拒绝发号 + P0 告警。
- **时钟回拨三档预案**（《高并发架构演进设计》§2.3.1~§2.3.4）：L1 轻微回拨（≤5s）退避等待 → L2 超预算**自动切号段模式兜底**（`id_allocator` 表 DB 自增，不依赖时钟）→ L3 号段不可用**拒绝发号 + 快速失败**；Prometheus 指标 + Alertmanager 分级告警 + NTP 治理。L2 号段兜底期间主键不含时间戳，**分表路由仍以业务字段为准**（订单 `created_at`/`orderCreatedAt`），业务无感。
- 号段业务号（`D-`/`r_` 前缀）本身即走 `id_allocator` 号段轨，与雪花轨按 `biz_tag` 隔离，双轨并存不冲突。

### 5.5 读写分离与冷热归档

- **读写分离**：主库写、从库读（`@ReadOnly` 注解路由）；配送核心「写后立即读」（接单/派单/确认收货后立即查状态）**强制走主库**，避免主从延迟读到旧状态。
- **冷热归档**：`delivery_order`/`delivery_order_event`/`delivery_track`/`delivery_track_anchor` >12 月热转冷 OSS（Parquet/压缩），查询走归档快照；运营看板/审计按需回捞；**归档清单携带该段最后 `last_hash`**，保证跨归档链连续。
- **存证**：轨迹只增不改 + `hash` 哈希链（P-02），**同一 `order_id` 串行写、链尾落 `delivery_track_anchor`**，归档前后哈希链不断（跨归档连续）。
- **实时数据**：骑手在线状态/实时位置走 Redis 心跳（短 TTL），不落 MySQL；从库 + Redis 双层兜底（§2.4 多级缓存）。

### 5.6 演进步骤（expand-migrate-contract）

> 任何表结构/分表规则变更按「扩展 → 迁移 → 收缩」执行，禁止破坏性 DDL 直上生产（对齐高并发 §2.6）：
> ① **双写**：新表上线，旧表 + 新表双写（幂等）→ ② **回灌**：历史数据按分片键回灌新表，校验一致性 → ③ **切读**：读流量切新表，旧表降级只读 → ④ **收缩**：观察稳定后下线旧表。

### 5.7 待标定项
> ✅ 2026-09-11 评审定档:共性项(分片阈值 2000 万行/20GB、回拨窗口 W=5s/step=1000、热表 12 个月)已评审通过;带 ★ 项初值已定、压测/运行标定;本表待决项裁决与遗留见 [docs/待评审事项汇总.md](/docs/待评审事项汇总.md) 顶部「⭐ 定档记录(2026-09-11)」与 §6 数据库待标定项。

| 项 | 建议初值 | 裁决方式 |
|---|---|---|
| 分片阈值 | 单表 >2000 万行 / >20GB | 评审 + 数据增长标定 |
| 回拨容忍窗口 W / 号段步长 | W=5s、step=1000 | 评审 + 压测标定（TBD-10） |
| 热表保留月数 | 12 个月 | 评审 |
| 配送范围/配送费规则（L-01 报价） | ✅ 已定（2026-09-11）：3km 内 6 元起步 + 大件按重量/体积加价★；超范围 deliverable=false 显式提示 | 已定档，★压测/运营标定 |
| 接单/备货超时 SLA（deadlineAt 倒计时） | ✅ 已定（2026-09-11）：接单 2min / 备货 15min 超时自动处理/预警 | 已定档，★运行标定 |
| 轨迹抽稀阈值（Douglas-Peucker）+ 分段加载大小 | ✅ 已定（2026-09-11）：抽稀 10m / 每段 200 点；**本期不实现抽稀**（契约 v1.4.0 仅 `limit` 分段，默认 200 / 上限 500，抽稀后补） | 已定档，★压测标定；本期不实现 |
| 骑手位置心跳频率（Redis TTL） | 30s~60s | 评审 + 压测标定 |
| 派单辅助筛选规则（人工派单） | 按车型/距离/负载排序展示，人工选择（不引入算法） | ✅ 已定（2026-09-11） |
| DELIVERY 独立成库触发阈值 | 订单流水单表逼近 2000 万行 | 数据增长标定 |

---

## 6. 数据字典

> 通用约定：MySQL 8.0，引擎 InnoDB，字符集 utf8mb4；时间 `datetime(3)` 毫秒精度、UTC 存储、输出 Asia/Shanghai；金额 `decimal(18,2)` 存储、**API 输出 `number`（openapi v1.4.0，`minimum:0`）**，服务端按 decimal 计算并保留两位小数，未来改字符串小数需**破坏性升版**；经纬度 `decimal(10,6)`；数组/内嵌对象用 JSON 列；「密文」= AES-256-GCM 加密存储（L1 敏感），**格式 `IV + Tag + Base64`，密钥版本独立记录**，密文列统一 `varchar(255)`。
> **枚举值与 openapi.yaml `components.schemas` 一一对应**（`DeliveryOrderStatus`/`DeliveryAlertType`/`RiderOnlineStatus`/健康证/背景核验/预警状态等）；带 ★ 的值为建议初值、待标定（§5.7）；`action`/`operator_type` 为内部枚举（非 openapi 直接定义，映射自 openapi 路径，待评审）。

### 6.1 delivery_order（配送单；**本期单表** `delivery_order`，设计按月分表 `delivery_order_YYYYMM`、注解已按分表预留）

> **本期落地口径（2026-11-30，`implement-delivery-realtime`）**：**本期单表、注解已按分表预留**——`delivery_order` 本期建单表（表名 `delivery_order`，无 `_YYYYMM` 后缀），Mapper 的 `@ShardingKey(orderCreatedAtField="createdAt")` 按分表预留但不启用（§5.2/§5.3）；本期增列 `trade_order_id`（`uk_trade_order` 唯一索引 = 建单幂等锚点）与 `rider_account_id`（骑手身份），本期**不建** `rider_profile` / `delivery_alert`。

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| order_id | varchar(32) | NO | PK | — | 配送单号 `D-` 前缀（号段 id_allocator，连续可读，如 D-2026090801） |
| trade_order_id | varchar(64) | YES | UK | NULL | 交易单号（TRADE 订单业务号，如 `O-2026090801`；逻辑关联 `TRADE.order`、非外键；契约 `InternalOrderCreateRequest.tradeOrderId` 为 string、`maxLength: 64`）；**`uk_trade_order` 唯一索引 = 建单幂等锚点**——同一交易单重复建单返回首次结果、不产生第二张单；**NULL 豁免**（NULL 不参与唯一判定）：内部建单必传；NULL 仅留给未来无交易单号的直下单场景 |
| consumer_id | bigint UNSIGNED | NO | — | — | 下单消费者账号：**DB `bigint` 内部账号 ID**（ACC 权威，只读引用）；**对外展示/日志使用 `acc_` 前缀**；本人订单列表 + 越权 2002 校验；**内部建单 `POST /delivery/internal/orders` 必填来源** |
| merchant_id | varchar(32) | NO | — | — | 商户编号（`m_` 前缀，TRADE/CRED 域，只读引用）；商户列表 + 越权 2002 校验；**内部建单 `POST /delivery/internal/orders` 必填来源** |
| merchant_name | varchar(64) | YES | — | NULL | 商家名称快照（脱敏展示） |
| merchant_pickup_lng | decimal(10,6) | NO | — | — | 商铺取货点经度（下单时快照，L-08 骑手「导航到商铺」） |
| merchant_pickup_lat | decimal(10,6) | NO | — | — | 商铺取货点纬度 |
| merchant_pickup_detail | varchar(200) | YES | — | NULL | 商铺取货地址详情（脱敏存储 R-07） |
| address_lng | decimal(10,6) | NO | — | — | 收货经度（R-03 位置最小化/分级授权，脱敏输出） |
| address_lat | decimal(10,6) | NO | — | — | 收货纬度 |
| address_detail | varchar(200) | NO | — | — | 收货地址详情（脱敏存储 R-07） |
| receiver_name | varchar(50) | YES | — | NULL | 收货人姓名（脱敏存储） |
| receiver_phone | varchar(255) | YES | — | NULL | 收货人电话，**密文**（格式 `IV+Tag+Base64`，密钥版本独立记录）；输出脱敏如 138\*\*\*\*5678 |
| items | JSON | NO | — | — | 商品清单 `[{itemId, qty}]`（下单；**内部建单 `POST /delivery/internal/orders` 必填来源**）；详情回显 `[{name, qty}]` 关联 PROD 只读取数 |
| total_amount | decimal(18,2) | NO | — | 0.00 | 订单总额（含配送费），DB decimal(18,2)/**API `number`**；**本期占位 `0.00`：DELIVERY 不计算金额、不参与结算**（内部建单契约不含金额字段，红线 R-01）；`P-02` 金额类型（number/字符串小数）待定 |
| delivery_fee | decimal(18,2) | NO | — | 0.00 | 配送费（快照，非账务；结算复用 SETTLE），DB decimal(18,2)/**API `number`**；**本期占位 `0.00`（不计算、不结算，同 `total_amount`）** |
| cargo_type | enum('NORMAL','OVERSIZED') | NO | — | NORMAL | 货件类型（L-07）：常规/大件；OVERSIZED 时 weight/volume 必填、vehicle_required=CAR |
| cargo_weight_kg | decimal(10,2) | YES | — | NULL | 货件重量 kg（大件必填，车型/载重匹配） |
| cargo_volume_m3 | decimal(10,2) | YES | — | NULL | 货件体积 m³（大件必填） |
| vehicle_required | enum('E_BIKE','CAR') | NO | — | E_BIKE | 车型要求（L-07）：常规=E_BIKE、大件=CAR；派单/骑手接单按此匹配 |
| remark | varchar(200) | YES | — | NULL | 消费者备注 |
| status | enum('PENDING_PAYMENT','PENDING_ACCEPT','PREPARING','READY','DELIVERING','DELIVERED','COMPLETED','CANCELLED','ABNORMAL') | NO | — | PENDING_PAYMENT | 配送订单状态机（当前态，同 openapi DeliveryOrderStatus） |
| rider_id | varchar(32) | YES | — | NULL | 骑手编号（`r_` 前缀），派单后回填；**空=待派单、非空=已派单**（`READY` 双语义）；`assign` 写入后即 `DELIVERING` |
| rider_account_id | bigint UNSIGNED | YES | — | NULL | 骑手账号 ID（ACC `bigint` 内部账号 ID；逻辑关联 `ACC.account`、非外键）；**空 = 待分配**；**内部建单 `POST /delivery/internal/orders` 必传**（列仍可空以支持未来待分配）；骑手类接口校验 `X-User-Id` 与本列相等（不等 → `403+2002`）；替代本期不建的 `rider_profile`，`rider_id` 仅作展示/派单凭据 |
| estimated_at | datetime(3) | YES | — | NULL | 预计送达时间（报价/下单时计算） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 下单时间；**订单月路由键**（event/track/anchor 以本字段作为 `orderCreatedAt` 路由参数） |

### 6.2 delivery_order_event（订单状态流转 + 处置留痕，随单同月分表 delivery_order_event_YYYYMM）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| event_id | bigint UNSIGNED | NO | PK | — | 雪花 ID（`infra-idgen`），内部留痕 |
| order_id | varchar(32) | NO | — | — | 所属配送单，**随单同月分表** |
| action | enum('STATUS_CHANGE','ACCEPT','REJECT','PROGRESS','TRANSFER','ASSIGN','REASSIGN','CANCEL','URGE','CONFIRM','RIDER_ACCEPT','RIDER_PICKUP','RIDER_DELIVER','ALERT_RESOLVE','RESTORE') | NO | — | — | 处置动作（映射 openapi 路径；STATUS_CHANGE 为系统状态流转，★待评审；RIDER_* 为骑手端动作；**ALERT_RESOLVE 预警处置、RESTORE 异常恢复**，X-12） |
| from_status | enum('PENDING_PAYMENT','PENDING_ACCEPT','PREPARING','READY','DELIVERING','DELIVERED','COMPLETED','CANCELLED','ABNORMAL') | YES | — | NULL | 变更前状态（初始/催单无状态变更时为空） |
| to_status | enum('PENDING_PAYMENT','PENDING_ACCEPT','PREPARING','READY','DELIVERING','DELIVERED','COMPLETED','CANCELLED','ABNORMAL') | YES | — | NULL | 变更后状态（时间轴 `status`） |
| operator_type | enum('CONSUMER','MERCHANT','RIDER','OPS','SYSTEM') | NO | — | SYSTEM | 操作方（消费者/商户/骑手/运营/系统自动，★待评审；RIDER 为骑手端动作，L-08） |
| operator_id | varchar(64) | YES | — | NULL | 操作人编号（account/merchant/ops，审计留痕，脱敏） |
| reason | varchar(500) | YES | — | NULL | 原因留痕：拒单/取消/改派（拒单计入信用 A-07） |
| occurred_at | datetime(3) | NO | — | — | 事件发生时间（时间轴 `at`） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 入账时间（**非路由键**；路由用订单 `created_at` → `orderCreatedAt`） |

### 6.3 delivery_track（位置轨迹存证，按月分表 delivery_track_YYYYMM）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| track_id | bigint UNSIGNED | NO | PK | — | 雪花 ID（`infra-idgen`），内部流水 |
| order_id | varchar(32) | NO | — | — | 所属配送单，**随单同月分表** |
| lng | decimal(10,6) | NO | — | — | 轨迹经度 |
| lat | decimal(10,6) | NO | — | — | 轨迹纬度 |
| at | datetime(3) | NO | — | — | 定位时间戳（骑手端位置心跳 POST /delivery/rider/location 上报，服务端异步入存证链；原 x-external POST /delivery/track 已下线） |
| hash | varchar(128) | NO | — | — | 存证哈希：SHA-256(前链 hash + 行数据 + 时间戳)，哈希链只增不改（P-02）；同 `order_id` 串行写 |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 写入时间（**非路由键**；路由用订单 `created_at` → `orderCreatedAt`，按订单月选表） |

> **链锚点（X-18）**：链尾写入 `delivery_track_anchor`（§6.7），每 `(order_id, month)` 一行；同一 `order_id` 的轨迹写入串行化（DB 行锁或 Redis 锁）。`(锚点表结构与串行化的架构评审项见 §3 关键设计约定 X-18，实现已存在（行锁 + 链锚点）)`

### 6.4 rider_profile（骑手档案，不分片；**本期不建，设计保留**）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| rider_id | varchar(32) | NO | PK | — | 骑手编号 `r_` 前缀（号段，如 r_20260901001） |
| name | varchar(255) | NO | — | — | 骑手姓名，**密文**（`IV+Tag+Base64`，密钥版本独立记录）；**本人可见解密全名，运营/他人脱敏**（如 王\*傅） |
| id_no | varchar(255) | NO | — | — | 证件号，**密文**（复用 A-06/F-03 思路） |
| mobile | varchar(255) | NO | — | — | 手机号，**密文**（`IV+Tag+Base64`，密钥版本独立记录）；输出脱敏 |
| realname_status | tinyint(1) | NO | — | 0 | 实名核验状态（boolean） |
| vehicle_type | enum('E_BIKE','CAR') | NO | — | E_BIKE | 车辆类型（L-07）：E_BIKE 电动车 / CAR 汽车（可运大件）；派单/接单匹配键 |
| vehicle_no | varchar(255) | YES | — | NULL | 车牌号（CAR 必填），**密文**（`IV+Tag+Base64`，密钥版本独立记录）；输出脱敏如 冀A·\*\*\*88 |
| max_load_kg | decimal(10,2) | YES | — | NULL | 最大载重 kg（CAR 大件能力，接单校验） |
| max_volume_m3 | decimal(10,2) | YES | — | NULL | 最大容积 m³ |
| health_cert_status | enum('VALID','EXPIRING','INVALID') | NO | — | — | 健康证状态（同 openapi） |
| health_cert_valid_to | date | YES | — | NULL | 健康证有效期至 |
| background_check | enum('PASSED','PENDING','REJECTED') | NO | — | PENDING | 背景核验状态（同 openapi，复用 A-06/F-03 思路） |
| completion_rate | decimal(5,4) | NO | — | 0 | 接单履约率 0~1（信用档案，权威在 CRED，只读引用/事件同步） |
| overdue_rate | decimal(5,4) | NO | — | 0 | 超时率 0~1 |
| complaint_count | int UNSIGNED | NO | — | 0 | 投诉数（信用档案） |
| enabled | tinyint(1) | NO | — | 1 | 启用状态（停用后不可派单） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 建档时间 |
| disabled_at | datetime(3) | YES | — | NULL | 停用时间（软关闭留痕） |
| disable_reason | varchar(500) | YES | — | NULL | 停用原因留痕 |

> **档案生命周期（X-10）**：运营端 O-04 **代建**档案、**核验**（实名/健康证/背景核验结果）与**停用/启用**（`enabled`/`disabled_at`/`disable_reason` 软关闭）；骑手本人仅维护车辆信息（`vehicle_type`/`vehicle_no`/`max_load_kg`/`max_volume_m3`）与查看本人档案；**CRED 为信用权威**，本表 `completion_rate`/`overdue_rate`/`complaint_count` 只读引用/事件同步。`(待确认：随对应功能裁剪作废——骑手自注册；裁剪版不交付该能力；原问题：是否允许骑手自注册)`
> 在线状态（`ONLINE`/`DELIVERING`/`OFFLINE`）为运行时态，存 Redis（§6.6），不入 `rider_profile`；停用/启用（`enabled`）为持久管理动作。

### 6.5 delivery_alert（配送异常预警，不分片；**本期不建，设计保留**）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| alert_id | varchar(32) | NO | PK | — | 预警号 `dal_` 前缀 |
| order_id | varchar(32) | NO | — | — | 关联配送单（逻辑关联） |
| type | enum('OVERDUE','DEVIATION','ABNORMAL_STAY') | NO | — | — | 异常类型（超时/偏航/异常停留，同 openapi DeliveryAlertType） |
| detail | varchar(500) | YES | — | NULL | 异常详情（如「超出预计送达时间 15 分钟」） |
| status | enum('OPEN','RESOLVED') | NO | — | OPEN | 处理状态（人工处置 C8，同 openapi） |
| detected_at | datetime(3) | NO | — | — | 检测时间 |
| resolved_at | datetime(3) | YES | — | NULL | 处置时间 |
| resolved_by | varchar(64) | YES | — | NULL | 处置人（运营账号 ID，脱敏留痕）；对应 `POST /delivery/ops/alerts/{alertId}/resolve`，`(待确认：随对应功能裁剪作废——预警落列；裁剪版不交付该能力；原问题：HANDLED/FALSE_ALARM 结论是否单独落列)` |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 创建时间 |

### 6.6 rider_location（骑手实时位置 + 在线状态，Redis 不入库）

| 字段 | 类型 | 说明 |
|---|---|---|
| key | `rider:loc:{rider_id}` | 骑手编号 `r_` 前缀 |
| lng / lat | string(double) | 实时经纬度（骑手端 GPS 心跳上报 POST /delivery/rider/location） |
| online_status | string | ONLINE 在线 / DELIVERING 配送中 / OFFLINE 离线 |
| vehicle_type | string | 车辆类型 E_BIKE / CAR（调度看板车型筛选 + 买家端展示） |
| current_order_id | string | 当前配送单（配送中时有值） |
| updated_at | string(ISO 8601 UTC) | 位置更新时间；契约 `RiderRealtimeLocation.updatedAt` 必填，与其它字段同写在 `rider:loc:{rider_id}` 的值内（`design.md` R22） |
| TTL / 消费 | — | 短 TTL（30s~60s★，§5.7），心跳续期；离线自动过期 |

### 6.7 delivery_track_anchor（轨迹哈希链锚点，随 delivery_track 同月分表）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| order_id | varchar(32) | NO | PK | — | 所属配送单（与 `delivery_track.order_id` 一致，同单同月） |
| month | char(6) | NO | PK | — | 订单月 `YYYYMM`（按订单 `created_at`，作为 `orderCreatedAt` 的月份值） |
| last_hash | varchar(128) | NO | — | — | 该订单该月最后一条轨迹的链 `hash`，即下一段哈希的输入（X-18） |
| updated_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 链尾最后追加时间 |

> 唯一性：`(order_id, month)` 联合主键，每订单每月一行；只更新 `last_hash`/`updated_at`，不删除。跨归档时归档清单携带该段最后 hash，保证下一段可续链。`(锚点表结构与串行化的架构评审项见 §3 关键设计约定 X-18，实现已存在（行锁 + 链锚点）)`

---

## 7. 表设计说明书

### 7.1 delivery_order（配送单；**本期单表**，设计按月分表）

- **用途**：本地配送下单主表——地址定位选点/配送范围校验/配送费快照/商家/骑手/状态机当前态（L-01/L-02/L-03），**商铺取货点坐标 + 货件规格 + 车型要求（L-07/L-08 导航与派单匹配）**，订单列表/详情/商家接单/骑手任务/运营调度的统一载体；**本期建单入口为服务端间 `POST /delivery/internal/orders`**（建单即 `DELIVERING` 并写 `STATUS_CHANGE` 系统事件；TRADE 侧仍为桩，`P-34`）。
- **主键**：`order_id` varchar 业务号（号段 `id_allocator`，`D-` 前缀，连续可读，如 D-2026090801）。
- **收货点与距离（服务端计算、不落库）**：`RiderRealtimeLocation` 的 `dropoff`（收货点 `detail` / `lng` / `lat`）直接取自本表 `address_detail` / `address_lng` / `address_lat` 的订单快照，**不新增列**；`distanceMeters` 为骑手快照坐标到收货点的 Haversine 直线距离（整数米、取整），**由服务端计算、不落库**——不入 MySQL、也不在 Redis `rider:loc` 增字段；两者仅订单 `DELIVERING` 期间随响应返回，送达/取消即与位置一并切断，`delivery_order` 表结构与字段定义不变。
- **索引**：PRIMARY KEY(`order_id`)；UNIQUE KEY `uk_trade_order`(`trade_order_id`)——**建单幂等锚点**（同一 `tradeOrderId` 重复建单返回首次结果、不产生第二张单；**NULL 豁免**，NULL 不参与唯一判定）；KEY `idx_consumer_created`(`consumer_id`, `created_at`)——本人订单分页 + **分片键剪枝**；KEY `idx_merchant_created`(`merchant_id`, `created_at`)——商户订单列表下推（时间分片内，非跨片）；KEY `idx_status_created`(`status`, `created_at`)——运营/商户状态筛选；KEY `idx_rider_created`(`rider_id`, `created_at`)——骑手任务列表下推（L-08）。
- **约束**：配送订单 9 态状态机（§5.15.5）；**`READY` 双语义（`rider_id` 空=待派单 / 非空=已派单待取货）**；`assign` 写 `rider_id` 后直接 `DELIVERING`、`rider accept` 仅接受未派单 `READY`、`transfer` 保持 `READY`；`ABNORMAL` 经 `restore` 回 `READY`/`DELIVERING`；非允许状态操作报 3007；派单/接单冲突幂等/乐观锁（3007 + `DISPATCH_CONFLICT`/`STATUS_NOT_ALLOWED`）；**车型匹配**（`vehicle_required` vs 骑手 `vehicle_type`/载重，不满足 3007「车型不匹配」，L-07）；`consumer_id`/`merchant_id`/`rider_id` 越权校验（2002）；结算/退款复用 SETTLE，本服务无金额沉淀（金额类型口径见 §6 通用约定）；**交易单号幂等**（`trade_order_id` + `uk_trade_order`，与必填 `Idempotency-Key` 双保险，正确性不依赖 Redis；`tradeOrderId` 缺失由契约层返回 `400+1001`）；**骑手身份**（`rider_account_id` 与 `X-User-Id` 相等校验，不等 `403+2002`）；**金额列本期占位**（`total_amount`/`delivery_fee` 默认 `0.00`，内部建单契约**不含**金额字段、DELIVERY 不计算也不参与结算，红线 R-01；`P-02` 金额类型待定）；**本期单表**（表名无 `_YYYYMM` 后缀，`@ShardingKey` 注解已按分表预留）。
- **安全**：`receiver_phone` 密文（列长 `varchar(255)`，`IV+Tag+Base64`，密钥版本独立记录）、`receiver_name`/`address_detail`/`merchant_name`/`merchant_pickup_detail` 脱敏存储；位置按 R-03 分级授权、最小化（R-07）。
- **生命周期**：>12 月热转冷 OSS，保留热表 12 个月（随单闭案归档，不物理删除）。
- **接口映射**：**POST /delivery/internal/orders（服务端间内部建单，x-external-interfaces；`Idempotency-Key` + `trade_order_id` 幂等，建单写 `STATUS_CHANGE` 系统事件）**、POST /delivery/quote（报价，校验范围）、POST /delivery/orders（下单）、GET /delivery/orders（本人列表）、GET /delivery/orders/{orderId}（详情 + 时间轴）、GET /delivery/orders/merchant（商户列表）、GET /delivery/ops/orders（运营全量）、GET /delivery/rider/tasks（骑手任务）、GET /delivery/rider/orders/{orderId}（骑手任务详情 + 导航）。

### 7.2 delivery_order_event（订单状态流转 + 处置留痕，随单同月分表）

- **用途**：订单全生命周期状态流转与处置留痕（接单/拒单/备货/出餐/转调度/派单/改派/取消/催单/确认收货），承载状态时间轴（TimelineEvent）与 L-04 治理审计（处置留痕可审计）。
- **主键**：`event_id` bigint 雪花 ID（`infra-idgen`）；接口内嵌（时间轴 timeline），无独立前缀输出。
- **索引**：PRIMARY KEY(`event_id`)；KEY `idx_order_created`(`order_id`, `created_at`)——订单时间轴 + **分片键剪枝**（随单同月，详情同分片免跨片 JOIN）；KEY `idx_operator_created`(`operator_id`, `created_at`)——治理审计检索。
- **约束**：**只增不改**（应用层禁 UPDATE/DELETE，库层回收写权限）；`to_status` 为时间轴 `status`；`action` 含 `ALERT_RESOLVE`（预警处置）/`RESTORE`（异常恢复）；`reason` 承载拒单/取消/改派/恢复原因留痕；拒单事件上报 CRED 计信用（A-07）；**分表路由以订单 `created_at` 作为 `orderCreatedAt`，行内 `created_at` 不入路由键**。
- **安全**：`operator_id` 审计留痕脱敏；处置留痕审计 ≥6 个月（WORM/哈希链）。
- **生命周期**：随 `delivery_order` 归档（>12 月热转冷 OSS），审计留痕 ≥6 个月。
- **接口映射**：POST /delivery/orders/{orderId}/accept、reject、progress、transfer、urge、confirm；POST /delivery/ops/orders/{orderId}/assign、reassign、cancel、**restore（写 `RESTORE`）**；**POST /delivery/ops/alerts/{alertId}/resolve（写 `ALERT_RESOLVE`）**；POST /delivery/rider/tasks/{orderId}/accept（骑手接单）、POST /delivery/rider/orders/{orderId}/status（骑手取货/送达）；GET /delivery/orders/{orderId}（时间轴 timeline）。

### 7.3 delivery_track（位置轨迹存证，按月分表）

- **用途**：配送全程 GPS 轨迹点存证（时间戳 + 哈希，L-06），只增不改、可出证（复用 P-02），供订单详情地图回放 + 纠纷仲裁出证。
- **主键**：`track_id` bigint 雪花 ID（`infra-idgen`）；接口内嵌（points + hash），无独立前缀输出。
- **索引**：PRIMARY KEY(`track_id`)；KEY `idx_order_at`(`order_id`, `at`)——轨迹分段加载 + **分片键剪枝**。
- **约束**：**只增不改 + 哈希链**（`hash` = SHA-256(前链 hash + 行数据 + 时间戳)）；**同一 `order_id` 串行写入**（DB 行锁或 Redis 锁），链尾落 `delivery_track_anchor.last_hash`（§6.7）；**本期不抽稀**（Douglas-Peucker 为后续设计、后补），契约仅 `limit` 分段（默认 200 / 上限 500）；R-03 分级授权（本人可见→授权可见→脱敏）；**路由以订单 `created_at` 作为 `orderCreatedAt`，行内 `created_at` 为写入时间、不作路由键**。
- **安全**：轨迹仅本人/授权方可见（2002/403 拦截）；哈希链可出证（复用 TICKET D-02/T-15，不建第二套）。
- **生命周期**：>12 月热转冷 OSS（Parquet/压缩），**哈希链跨归档连续**（归档清单携带 `last_hash`）；审计/出证按需回捞。
- **接口映射**：POST /delivery/rider/location（骑手位置心跳，服务端异步入存证链）、GET /delivery/orders/{orderId}/track（轨迹查询 + 存证哈希）。

### 7.4 rider_profile（骑手档案，不分片；**本期不建，设计保留**）

- **用途**：骑手/配送员运力档案——实名、健康证、背景核验、信用档案（履约率/超时率/投诉）、启用状态（L-05），**车辆类型/车牌/载重容积（L-07 车型兼容）**；供运营派单与运力管理 + **骑手端本人档案（D-03，可切换车型/维护车辆信息）**。
- **主键**：`rider_id` varchar 业务号（号段 `id_allocator`，`r_` 前缀，如 r_20260901001）。
- **索引**：PRIMARY KEY(`rider_id`)；KEY `idx_enabled`(`enabled`)——可派单骑手筛选；KEY `idx_health_status`(`health_cert_status`, `created_at`)——健康证临期扫描；KEY `idx_vehicle`(`vehicle_type`, `enabled`)——按车型筛选可派单骑手（L-07 派单匹配）。
- **约束**：**运营端 O-04 代建/核验/停启用**（创建、实名/健康证/背景核验结果、停用/启用二次确认 + `disabled_at`/`disable_reason` 软关闭）；**骑手本人仅维护车辆信息**（车型/车牌/载重/容积）；停用后不可派单（`enabled=false`）；**车型切换影响派单匹配**（更新后按新车型参与任务分发）；**CRED 为信用权威**，本表信用字段只读引用/事件同步；在线状态为运行时态、存 Redis，不入本表。`(待确认：随对应功能裁剪作废——骑手自注册；裁剪版不交付该能力；原问题：是否允许骑手自注册)`
- **安全**：`name`/`id_no`/`mobile`/`vehicle_no` 密文（L1 敏感，列长 `varchar(255)`，`IV+Tag+Base64`，密钥版本独立记录）；`name` 本人返回解密全名、运营/他人脱敏（王\*傅、冀A·\*\*\*88）；背景核验/健康证复用 A-06/F-03 思路。
- **生命周期**：不归档、不物理删除（停用=软关闭）；审计留痕 ≥6 个月。
- **接口映射**：GET /delivery/ops/riders（列表）、GET /delivery/ops/riders/{riderId}（档案详情）、**POST /delivery/ops/riders（运营代建）**、**PUT /delivery/ops/riders/{riderId}（运营维护车辆/资质）**、**POST /delivery/ops/riders/{riderId}/verify（实名/健康证/背景核验）**、POST /delivery/ops/riders/{riderId}/status（停用/启用）、GET /delivery/rider/profile（骑手本人档案）、PUT /delivery/rider/profile（**骑手本人仅维护车辆信息**）。

### 7.5 delivery_alert（配送异常预警，不分片；**本期不建，设计保留**）

- **用途**：配送异常预警（超时/偏航/异常停留，L-06）自动生成并推送运营端；预警只推送线索、人工处置（C8），处置留痕可审计。
- **主键**：`alert_id` varchar 业务号（`dal_` 前缀）。
- **索引**：PRIMARY KEY(`alert_id`)；KEY `idx_type_status`(`type`, `status`, `detected_at`)——预警列表筛选；KEY `idx_order`(`order_id`)——按单反查预警。
- **约束**：状态机 `OPEN → RESOLVED`（人工处置）；**处置接口 `POST /delivery/ops/alerts/{alertId}/resolve`**（`resolution: HANDLED`/`FALSE_ALARM` + `reason`）写 `status=RESOLVED`/`resolved_at`/`resolved_by`，并写 `delivery_order_event.action=ALERT_RESOLVE`；预警与 `delivery_order` 逻辑关联（非外键）；异常检测由 JOB 扫描（§6.3 定时任务）触发。`(待确认：随对应功能裁剪作废——预警落列；裁剪版不交付该能力；原问题：处置结论是否单独落列)`
- **安全**：预警仅运营角色可见（2002）；处置留痕审计 ≥6 个月（WORM/哈希链）。
- **生命周期**：处置后归档；审计留痕 ≥6 个月。
- **接口映射**：GET /delivery/ops/alerts（预警列表，按 type 筛选）、POST /delivery/ops/alerts/{alertId}/resolve（预警处置，写 `ALERT_RESOLVE` 事件）。

### 7.6 rider_location（骑手实时位置，Redis）

- **用途**：**骑手端位置心跳（POST /delivery/rider/location）写入的实时位置 + 在线状态 + 车型**——买家实时位置（S-31，`GET /delivery/orders/{orderId}/rider-location`，配送中授权可见、送达即切断）与调度看板地图（O-03，订单热力 + 骑手位置一屏可见，L-04）。
- **结构**：Redis String/Hash `rider:loc:{rider_id}`（§6.6）；骑手端 GPS 心跳上报（F-02，不做北斗硬件对接）；轨迹存证由服务端异步入 `delivery_track` 哈希链。
- **约束**：位置按 R-03 分级授权——买家仅「配送中」可见（R-03 授权可见级）；调度看板仅运营角色可见（2002）；离线自动过期。
- **生命周期**：TTL 30s~60s★（§5.7）心跳续期；不入 MySQL。
- **接口映射**：POST /delivery/rider/location（骑手端心跳上报）、GET /delivery/orders/{orderId}/rider-location（买家实时位置）、GET /delivery/ops/riders/locations（调度看板地图实时位置）。

### 7.7 出方向依赖（跨服务，逻辑关联）

> 依赖清单以本节为 canonical（八项），README §1 为其摘要；逐项注明「用途 / 只读或写入 / 失败降级」。GPS/高德为前端直连，不经本服务落库。

| # | 依赖 | 用途 | 只读/写入 | 失败降级 |
|---|---|---|---|---|
| 1 | ACC | 账号实名与 `consumer_id` 校验（`acc_` 前缀） | 只读 | 下单/实名校验失败 → 下游超时 `504+5002` / 熔断或无实例 `503+5002` / 网关自身依赖不可用 `503+5003`，不静默放行；列表回显降级为内部 ID |
| 2 | TRADE | 商家/订单关联（`merchant_id`）+ 商家配送档案取货点（`(待补充：TRADE 取货点接口尚不存在)`） | 只读 | 报价/下单按失败形态返回（下游超时 `504+5002` / 熔断或无实例 `503+5002` / 网关自身依赖不可用 `503+5003`）；既有订单用本地快照，不受影响 |
| 3 | PROD | 商品名称回显 + 商品价 `price` | 只读 | 报价/下单按失败形态返回（下游超时 `504+5002` / 熔断或无实例 `503+5002` / 网关自身依赖不可用 `503+5003`）（金额必须服务端计算，不接受客户端传金额）；详情名称回显降级为 `itemId` |
| 4 | CRED | 拒单/履约/超时/投诉事件上报 + 信用档案（权威在 CRED） | 写入（事件）+ 只读（档案） | 事件进本地重试队列，不阻塞主流程；信用展示用本服务快照并标注「同步中」 |
| 5 | SETTLE | 配送费/分账/退款（I-04 分账反向）+ 支付确认回调驱动 `PENDING_PAYMENT → PENDING_ACCEPT` | 写入请求 | 退款查询不可用 → `refund` 返回空/未知态，不伪造退款成功；回调缺失不推进状态 |
| 6 | DASH | 超时/偏航/异常停留预警聚合（A-08） | 写入（事件） | 本地 `delivery_alert` 保留 + 重试，不丢预警 |
| 7 | TICKET | 轨迹出证/纠纷仲裁（D-02/T-15）+ 投诉跳转 | 写入请求 | 出证/跳转失败显式提示，不建第二套存证；本地哈希链仍可自校验 |
| 8 | GPS | 手机定位（F-02），**前端直连**；不做北斗硬件对接 | 只读（前端） | 定位失败前端显式提示，不落假坐标；心跳缺失由服务端标记超时/预警 |

- **GPS（前端直连）**：手机定位数据源，同 F-02；不做北斗硬件对接；坐标仅由骑手端心跳上报，本服务不代持定位权限。
- **高德（前端直连）**：地图开放平台，按车型唤起导航（`E_BIKE`=骑行 / `CAR`=驾车），H5 内嵌地图兜底；Key 由前端环境变量管理、不经本服务落库。

> `(待确认：随对应功能裁剪作废——依赖超时参数；裁剪版不交付该能力；原问题：各依赖的超时/重试/熔断参数与降级细节，以 `docs/联调口径/` 登记为准)`

### 7.8 delivery_track_anchor（轨迹哈希链锚点，随 delivery_track 同月分表）

> X-18 新增表；为使 §7.7 继续作为八项依赖清单，本节置于依赖说明之后，表结构见 §6.7。

- **用途**：记录每个 `(order_id, month)` 轨迹链的最后哈希，作为下一段哈希的输入；支撑同一订单并发写串行化、跨月/跨归档链连续（P-02 只增不改的落地锚点）。
- **主键**：`(order_id, month)` 联合主键，无独立 ID；`month` 取订单 `created_at` 的 `YYYYMM`（与 `orderCreatedAt` 同源）。
- **索引**：PRIMARY KEY(`order_id`, `month`)——按订单定位链尾；无二级索引。
- **约束**：只更新 `last_hash`/`updated_at`，不删除；**同一 `order_id` 串行写入**（DB 行锁或 Redis 锁）；写轨迹与更新锚点同一事务/同一临界区；归档清单携带最后 `last_hash`。`(锚点表结构与串行化的架构评审项见 §3 关键设计约定 X-18，实现已存在（行锁 + 链锚点）)`
- **安全**：仅存哈希（不含轨迹明文）；读取权限随 `delivery_track`（本人/授权方，2002/403）。
- **生命周期**：随 `delivery_track` 同月归档（>12 月热转冷 OSS），保留该段最后 hash。
- **接口映射**：无独立前端接口；由 `POST /delivery/rider/location` 异步入链时维护；`GET /delivery/orders/{orderId}/track` 返回总 `hash`（`chainHead`/`chainTail` 的增补见 X-18，`(待补充：openapi 轨迹结果尚未提供 chainHead/chainTail，需与 CT-17 一并补齐)`）。

---

*文档结束 · 与 `services/delivery/docs/openapi.yaml`（唯一可手改源，v1.4.0；v1.3.0 为上一版基线，纯增量升版、表设计未变）、《高并发架构演进设计》v1.0 §2、《产品设计文档》v1.0（基线） §5.15/§8.3.1、《微服务边界与职责基准》v1.6 §2.14 同步维护。*
