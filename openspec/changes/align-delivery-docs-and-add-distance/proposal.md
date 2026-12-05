# Proposal

## Why

DELIVERY 已按裁剪版交付 4 个公开 + 1 个内部 operation，但交付后留下的文档仍停在实现前：`01-项目介绍` 写「delivery 0 个测试文件」、`02-架构与服务职责` 写「DELIVERY 缺 `internal/orders` 契约」、`12-实时物流方案` 写「服务待实现 / 脚本还没写 / 连接口都没有」、`miniprogram-consumer` 主 spec 仍写「后端尚未落地期间由演示数据提供」。同一份仓库里「已完成」与「未实现」互相矛盾，既让面试讲解容易被戳穿，也让 P-09 的真实链路被低估。同时，P-09 已经能显示骑手位置与轨迹，但买家看不到「骑手离收货点还有多远」——最后一公里缺一个可读的数字。

现在做的时机：DELIVERY 的实现与用例都已稳定，补齐文档不会与在途代码冲突；距离字段只是在已交付的 `RiderRealtimeLocation` 上做纯增量，不触碰裁剪版明确不做的 34 个 operation，也不改变「送达即切断」的授权语义。

## What Changes

- **文档对齐（先做，不改行为）**：修正 10 处与实现不符的正文陈述——`01` 的「delivery 0 个测试文件」与 M1.5+「已交付」的混写、`02` 的「38 个公开 paths」与 trade 卡片「DELIVERY 缺 `internal/orders` 契约」、`12` 的「服务待实现 / 脚本还没写 / 连接口都没有 / `internal/orders` 尚未进契约 / §八 第 5、6 项 ❌」、`apps/miniprogram/docs/01` 的「P-09 仍依赖演示数据」；同步 `miniprogram-consumer` 主 spec 中「后端尚未落地期间由演示数据提供」的旧条款。
- **登记口径重定档**：`P-34` 改为「部分收口（不关闭）；裁剪版不建单，T5 另开变更」，`P-02` 的 delivery 半条标「随 `/delivery/quote` 裁剪作废」，`er.md`/`README.md` 的 9 条「待确认」中 8 条标「随对应功能裁剪作废」，只保留 `delivery_track_anchor` 表结构与串行化的架构评审 1 条。
- **契约（唯一可手改源）**：`RiderRealtimeLocation` 增两个可选字段——`dropoff{detail,lng,lat}`（收货点，仅本单买家可见）与 `distanceMeters`（骑手到收货点的 Haversine 直线距离，米）；`info.version` 由 `v1.3.0` 升 `v1.4.0`（纯增量）；同批重生成 `packages/api-client/src/generated/delivery.d.ts` 与 `openapi.apifox.json`。
- **服务**：`RiderLocationQueryService` 在已经加载的订单上取 `address_lng/address_lat`，复用 `GeoDistance.meters(...)` 计算距离；只回距离与收货点，不回其它敏感字段；非 `DELIVERING` 仍走同一 `422 + 3007 / LOCATION_NOT_VISIBLE` 闸门，不返回任何位置。
- **端侧（P-09）**：地图增加收货点 marker、骑手到收货点的连线；页面显示「距收货地址 1.2 km · 预计 6 分钟（直线估算）」；距离随每次轮询更新；送达后随位置一起消失，只留已绘轨迹。
- **明确不做**：不改 34 个未交付 operation、不改状态机四态、不做 SSE / 轨迹抽稀 / 按月分表、不接 TRADE 真实建单（T5 另开变更）、不引入高德路径规划或路线级 ETA。

## Capabilities

### New Capabilities

（无。本变更不新增能力，只在既有能力上做增量。）

### Modified Capabilities

- `delivery-service`: 买家实时位置接口新增收货点与直线距离字段；「仅本单买家、仅配送中可见、送达即切断」的授权语义不变。
- `miniprogram-consumer`: 实时物流页新增收货点 marker 与距离展示；删除「后端尚未落地期间由演示数据提供」的旧条款，改为真实接口口径。

## Impact

- **契约产物**：`services/delivery/docs/openapi.yaml`（v1.3.0 → v1.4.0）、`packages/api-client/src/generated/delivery.d.ts`、`services/delivery/docs/openapi.apifox.json`（脚本重生成，禁止手改）。
- **服务**：`services/delivery` 的 `RiderRealtimeLocationView`、`RiderLocationQueryService`、`OrderRiderLocationController` 及对应 HTTP / 真库用例。
- **端侧**：`apps/miniprogram/src/pages/logistics/*`（`logistics-data.ts` / `LogisticsView.vue` / `map-marker.ts`）与用例。
- **文档**：`services/delivery/docs/{README,er}.md`、`docs/api/04-接口文档.md` §七、`docs/architecture/{01,02}`、`docs/design/{10,12}`、`docs/联调口径/{pending,README,changelog}`、`apps/miniprogram/docs/{01,02}`、`openspec/specs/miniprogram-consumer/spec.md`。
- **兼容性**：两个新字段均可选，旧客户端不受影响；`distanceMeters` 是球面直线距离，不是路径规划距离，文档与界面均标注「估算」，不承诺准确 ETA。
- **不影响**：TRADE 主流程与 `NoopDeliveryPort`、34 个未交付 operation、网关路由、SETTLE / DASH / CRED / TICKET 的裁剪结论。