# Design

## Context

- 契约现状：DELIVERY 的 `POST /delivery/internal/orders`（`x-external-interfaces`）要求 `merchantPickup{detail,lng,lat}` 与 `address{detail,lng,lat}` 必填，鉴权 `X-Internal-Token`（`DELIVERY_INTERNAL_TOKEN`，E-54），`tradeOrderId` 唯一索引 `uk_trade_order` 做幂等锚点，同时要求 `Idempotency-Key`。
- TRADE 现状：`DeliveryCommand(orderId,itemId,qty)` 只够打日志；`NoopDeliveryPort` 恒返回 `created=false`；`order_YYYYMM` 无配送单号列；`OrderDetail` 无 `deliveryOrderId`。
- 取货点坐标在仓库里没有权威源：CRED 一店一档只有文本地址（P-18 已确认无位置字段），PROD `supplier_binding` 目前只有 `account_id` / `supplier_id` / `status`。
- `implement-delivery-realtime` 的 **D2** 已裁决：坐标不可空、不可占位（会让取货点/送达点在数据上永久失真）。本设计必须在该约束下取真实坐标。

## Goals / Non-Goals

**Goals:**

1. 让 TRADE 在坐标齐备时真实创建 DELIVERY 配送单，并把 `deliveryOrderId` 落库、在订单详情回显（解 `P-61` 的短期方案）。
2. 取货点坐标有可运维的权威落点（PROD `supplier_binding` + 内部读），不经 CRED、不改 DELIVERY。
3. 配送建单失败不影响下单：不阻断、不回滚、不造假号。

**Non-Goals:**

- 小程序/PC 的地图选点与地址坐标采集 UI（另开变更；本变更只让接口收得到坐标）。
- DELIVERY → TRADE 的到货回调；因此 `SHIPPED → accept` 的两跳兼容**保留**。
- 建单失败的补偿/重试任务（本期只记 WARN 与可查日志）。
- 修改 DELIVERY 服务或它的建单契约。

## Decisions

### D1 取货点坐标归 PROD `supplier_binding`，三列可空、先加列不回填

`supplier_binding` 已经是「账户 → 供应商」的唯一权威映射，取货点属于供应商主数据，追加 `pickup_detail varchar(200)` / `pickup_lng decimal(10,6)` / `pickup_lat decimal(10,6)` 三列（全部 `NULL` 允许）。

- **为什么不放 CRED**：一店一档的定位是信用/档案公示，不承担配送主数据；且 P-18 已确认它没有位置字段。
- **为什么不新建 TRADE 侧表**：取货点天然属于供应商，放 TRADE 会造出第二份供应商主数据。
- **为什么可空**：运维登记是逐步的，未登记时按「无取货点」降级（不建单），而不是造假坐标。空值与「坐标为 0」严格区分。

### D2 收货坐标由下单请求携带，成对可选

`OrderCreateRequest` 增两个可选字段 `receiverLng` / `receiverLat`（`-180~180` / `-90~90`，精度 `decimal(10,6)`）。

- **成对校验**：只传一个 → `400 + 1002`；都不传 → 合法（普通下单，只是不建配送单）。
- **来源**：前端地图选点/定位（另开变更）。本变更不采集、不推断、不从文本地址地理编码。
- **为什么不设默认坐标**：D2 的约束是「数据不失真」，默认值等于造假。

### D3 建单触发条件与失败语义

```
下单成功（订单已落库、托管已冻结）
  └─ 取货点（PROD 内部读，命中且三字段齐备）
  └─ 收货点（请求里的 receiverLng/receiverLat 齐备）
        ├─ 两者齐备 → POST /delivery/internal/orders
        │     ├─ 2xx → deliveryOrderId 落 order.delivery_order_id（独立事务）
        │     └─ 超时/5xx/不可达/响应不合法 → WARN「配送单未建」，订单照常成功
        └─ 任一缺失 → 跳过 + WARN（含缺失原因），订单照常成功
```

- 建单调用放在订单事务**提交之后**（同 `ProfileEventPort` 的旁路口径），避免配送故障回滚订单；失败不回滚、不重试。
- 幂等：`Idempotency-Key` = `trade-delivery:<orderId>`（固定值，重复调用返回同一配送单）；DELIVERY 侧 `uk_trade_order` 是第二道保险。
- 超时：读 `2000ms`、连接 `1000ms`（沿用 E-45 / D11 档位），不因配送拖慢下单响应。

### D4 `deliveryOrderId` 落库并在详情回显（P-61 短期方案）

`order_YYYYMM` 加一列 `delivery_order_id varchar(64) NULL`（V5 迁移，全部月表），`OrderDetail` 回显 `deliveryOrderId`（未建单为 `null`）。

- **为什么落库而不是实时反查 DELIVERY**：列表/详情是高频读；反查会引入一次跨服务调用与新的失败面。**中期**方案（DELIVERY 支持 `?tradeOrderId=` 反查）另议。
- 字段只读、只回本单买家（与详情同鉴权）。

### D5 演示骑手账号取配置值

DELIVERY 建单要求 `riderAccountId`（本期无派单，设计 D3 明确是演示骑手）。TRADE 侧新增 `TRADE_DELIVERY_RIDER_ACCOUNT_ID`，缺省 `20001`（与 `scripts/delivery-rider-demo.mjs` 的演示骑手一致）。

### D6 不改 DELIVERY、不删两跳验收兼容

DELIVERY 的建单契约与实现已经够用；到货回调仍不存在，故 `SHIPPED → accept` 的两跳兼容**保留**，`P-34` 只把「建单」半边收口，回调半边仍待后续变更。

## Risks / Trade-offs

- **坐标长期为空 → 线仍然不产出配送单**：前端选点未做，演示时只能靠 API 直传坐标验证。这是有意的：宁可线不亮，也不写假坐标。文档必须如实写「端到端需前端坐标」。
- **`supplier_binding` 三列无人登记 → 建单永远跳过**：需要运维/种子登记；本变更提供迁移与内部读，不提供登记后台。登记责任登记为 `P-63`。
- **建单与订单非原子**：订单成功但配送单失败会留下「无配送单的已支付订单」，本期只能靠 WARN 排查，补偿任务留待后续。
- **`deliveryOrderId` 列可空**：所有历史订单与新订单都可能为 `null`，前端必须按「暂无配送单」处理，不得拿交易单号兜底（`P-61` 的硬约束）。