# Design

## Context

见 `proposal.md` 的 Why。当前事实：

- `services/delivery` 已交付 4 公开 + 1 内部 operation，150 用例；`delivery_order` 已有 `address_lng` / `address_lat` / `address_detail`，`RiderLocationQueryService.locate()` 为鉴权已经加载订单实体，`GeoDistance.meters(...)` 已是现成的 Haversine 纯函数。
- 买家端 `RiderRealtimeLocation` 只有 `orderId / lng / lat / updatedAt`，不含收货点；`TrackResult` 也不含收货点。P-09 因此只能画骑手与轨迹，画不出收货点，也算不出距离。
- 文档侧存在 10 处“实现前口径”残留（见 proposal），`miniprogram-consumer` 主 spec 的「实时物流页」仍写“后端未落地由演示数据提供”，与 P-09 已打真接口冲突。
- 裁剪版明确不做 34 个 operation、SSE、抽稀、分表、`rider_profile` / `delivery_alert`；本设计不碰这些边界。

## Goals / Non-Goals

**Goals:**

- 先把 delivery 相关文档与主 spec 对齐到“当前实现”，再动代码；文档与代码在同一变更内闭合，不把漂移留给下一个人。
- 买家在 P-09 能看到收货点、骑手到收货点的直线距离，并在每次轮询时更新；送达后随位置一起消失。
- 只改已交付的 `RiderRealtimeLocation`，保持“仅本单买家、仅配送中可见、送达即切断”的授权语义不变。

**Non-Goals:**

- 不做 T5 的 TRADE 真实建单（另开变更），不改 `NoopDeliveryPort`。
- 不做路线级距离/ETA，不接高德路径规划；不承诺 ETA 准确。
- 不改状态机四态、不恢复 34 个 operation、不做 SSE / 抽稀 / 分表。
- 不改变 `delivery_order` 表结构（收货坐标列已存在，无需迁移）。

## Decisions

### D1 文档对齐先行，且以“契约/ER 为唯一可手改源”

先做文档对齐，再做功能。理由：本变更会改 `openapi.yaml` 的 `RiderRealtimeLocation`；如果先改代码，文档会同时存在“旧实现口径”和“新字段口径”，很难判断哪处该改。先把 10 处残留改成当前事实，再在同一批文档上追加新字段，diff 可读、回滚面小。

备选：先做功能、最后统一回写文档——被否决，因为本仓文档门禁（`check-doc-consistency` / `check-doc-contract-status`）会在中间态变红，且容易漏掉交叉引用。

对齐口径：`services/delivery/docs/openapi.yaml` 与 `er.md` 是接口/库表的唯一可手改源；`01` / `02` / `12` / `10` / `api/04` / `联调口径` / 小程序文档只引用、不另立数字。文档里不再出现“delivery 0 个测试文件”“缺 `internal/orders` 契约”“服务待实现/脚本还没写”这类与实现相反的陈述。

### D2 距离在服务端算，前端不重复实现 Haversine

服务端已经在 `RiderLocationQueryService.locate()` 里加载了订单，`address_lng/address_lat` 与骑手坐标都在手边；用现成的 `GeoDistance.meters(...)` 算一次即可。前端只消费 `distanceMeters`，不再实现一份距离函数。

备选：接口回 `dropoff` 让前端算——被否决为主方案，因为距离口径（球面、取整、零值）会散落到前端，且前端要重复实现 Haversine；但 `dropoff` 仍然返回，用于地图 marker 与连线。

### D3 同时返回 `dropoff` 与 `distanceMeters`

只回 `distanceMeters` 只能显示一个数字，地图上仍然只有骑手一个点，讲不出“骑手和收货点的位置关系”；只回 `dropoff` 又会让前端承担距离计算。两者都回，职责清晰：服务端负责“算得对”，前端负责“画得出”。

`dropoff` 形状与内部建单的 `address` 对齐：`detail` / `lng` / `lat`。`detail` 是买家自己的收货地址，回给本单买家不越权；非本单买家在鉴权分支就 `403 + 2002`，不会走到字段组装。

### D4 距离用 Haversine 直线，ETA 用固定速度估算并显式标注

距离复用 `GeoDistance.meters(...)`（球面大圆距离，米），与围栏校验同一套算法，避免“显示 1.2 km、围栏却按另一套算法判 200 m”的口径分裂。`distanceMeters` 取整到米。

ETA 只是界面文案：`ceil(distanceMeters / (15 km/h))`，按电动车保守速度估算；不区分车型（`vehicleType` 本期不返回），不接路况。界面固定标注“直线估算”，不写“预计送达时间”。

备选：接高德路径规划——被否决，成本 2~3 天且引入 Key/配额/超时降级，当前没有真实路况数据，ETA 准确性撑不住；留给后续变更。

### D5 契约纯增量升版 `v1.3.0 -> v1.4.0`

两个字段都可选，旧客户端忽略即可；不改任何已有字段的类型/必填性，不新增 operation，不改错误码。按 SemVer 走 minor。

同批重生成 `packages/api-client/src/generated/delivery.d.ts` 与 `openapi.apifox.json`；产物禁止手改。

### D6 收货点与距离只在 `DELIVERING` 返回

沿用现有闸门：订单非 `DELIVERING` 直接 `422 + 3007 / LOCATION_NOT_VISIBLE`，不组装位置、收货点、距离。这样“送达即切断”不需要新增分支，也不会出现“位置没了但收货点还在”的半切断状态。

### D7 P-09 地图增加收货点 marker 与连线

`map-marker.ts` 从“单骑手 marker”扩展为“骑手 marker + 收货点 marker + 两点连线”；`include-points` 同时包含骑手与收货点，视野不因新增 marker 而跑偏。距离文案放在地图下方位置卡片，随每次轮询更新；送达终态整块移除。

备选：只在文案里显示距离、不加 marker——被否决，因为用户要的是“显示骑手以及客户”，只有数字没有位置关系，演示价值减半。

### D8 文档登记口径按裁剪版重定档

- `P-34`：保持“部分收口（不关闭）”，补一句“裁剪版不建单，T5 另开变更”；不把它算作本变更的交付。
- `P-02`：delivery 的 `QuoteResult.deliveryFee` 属裁剪掉的 `/delivery/quote`，标“delivery 侧随裁剪作废”；TRADE/SETTLE 的金额类型仍按原登记。
- `er.md` / `README.md` 的 9 条“待确认”：8 条标“随对应功能裁剪作废”，只保留 `delivery_track_anchor` 表结构与串行化的架构评审 1 条，并写明“实现已存在（行锁 + 链锚点），待评审确认”。

## Risks / Trade-offs

- [直线距离不等于骑行距离，ETA 会偏低] → 界面与文档统一标“直线估算”，不承诺准确；面试话术主动说明“生产接路径规划”。
- [`dropoff.detail` 属收货地址] → 仅本单买家可见，鉴权分支先于字段组装；日志不打印 `detail`，只打印 `orderId` 与距离。
- [契约新增字段导致类型/产物漂移] → 契约改完立即重生成 `delivery.d.ts` 与 apifox，跑 `check-contract-drift` / `check-handwritten-api-types`。
- [文档对齐一次改 10 处，容易与在途变更冲突] → 先做文档阶段、单独提交，改完立即跑 `check-doc-consistency` / `check-doc-contract-status` / `openspec validate --all --strict`。
- [地图新增 marker 改变视野] → `include-points` 同时含骑手与收货点；无收货点时退回单点视野，不出现空白地图。
- [距离为 0 或坐标缺失] → 同点返回 `0`；收货坐标在 DB 是 NOT NULL，若历史脏数据为空则按 `null` 处理、前端不显示距离，不抛 500。

## Migration Plan

1. 纯增量字段，无 DB 迁移；旧客户端不受影响。
2. 契约先改并重生成产物，再改服务与端侧；每步跑对应门禁。
3. 回滚：回退 `openapi.yaml` 与生成产物、服务与前端改动即可；新增字段可选，不需要数据回滚。
4. 文档阶段与功能阶段分开提交，任一阶段可独立回滚。

## Open Questions

- 后续是否按车型（E_BIKE / CAR）或时段调整 ETA 速度常数？本期固定 15 km/h，等 `vehicleType` 真正返回后再议；不影响本变更的 specs 与任务拆分。