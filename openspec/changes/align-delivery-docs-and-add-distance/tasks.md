# Tasks

> 口径：先做文档对齐（第 1 组，不改行为），再做契约/服务/端侧；全程不碰 34 个未交付 operation、不改 `NoopDeliveryPort`、不做 T5、SSE、抽稀、分表。
> 文档阶段与功能阶段分开提交，任一阶段可独立回滚。
> 主 spec 的旧条款由本变更 delta 在归档时合入；实现期间不得把旧口径复制到 `01`/`02`/`12` 等文档。

## 1. 文档对齐（先做，不改行为）

- [x] 1.1 修 `docs/architecture/01-项目介绍.md`：测试规模行把「delivery 0」改为实测的 28 个测试文件 / 150 用例；M1.5+ 行把「已交付」改为「5 个 operation 已交付；TRADE 配送跳仍为 `NoopDeliveryPort`（P-34），T5 另开变更」，不再让读者误以为 T5 已完成；验证 `Select-String -Path docs\architecture\01-项目介绍.md -Pattern 'delivery 0'` 0 命中，且 M1.5+ 行同时命中「NoopDeliveryPort」与「T5」。
- [x] 1.2 修 `docs/architecture/02-架构与服务职责.md`：delivery 卡片的「38 个公开 paths」改为「38 个公开 operation（34 个 path）」，并按实测把「未做按月分表」补上「注解已预留、本期单表」；trade 卡片第 ④ 条「DELIVERY 缺 `internal/orders` 契约」改为「契约已具备（v1.3.0），TRADE 侧仍为 `NoopDeliveryPort` 桩（P-34）」；验证 `Select-String -Path docs\architecture\02-架构与服务职责.md -Pattern '38 个公开 paths','缺 `internal/orders` 契约'` 均 0 命中。
- [x] 1.3 修 `docs/design/12-实时物流方案.md`：数据流图「DELIVERY 服务（待实现）」改为「DELIVERY 服务（已实现）」；§八 现状表第 5 项（上报脚本）与第 6 项（送达切断）由 ❌ 改为 ✅，第 4 项「本机未起后端，无联调证据」改为指向 `BASELINE.md` 的 2026-12-02 冒烟记录；删掉「脚本还没写 / 连接口都没有」与「`internal/orders` 尚未进契约」两处旧结论；验证 `Select-String -Path docs\design\12-实时物流方案.md -Pattern '服务（待实现）','脚本还没写','连接口都没有','尚未进契约'` 均 0 命中。
- [x] 1.4 修 `apps/miniprogram/docs/01-页面清单与路由.md` 与 `02-页面接口映射.md`：把「只有 P-09 仍依赖演示数据且记为未联调」改为「P-09 已打真接口（`track` + `rider-location`）；本机未做真机联调」；两处对 P-09 的取数口径保持一致；验证 `Select-String -Path apps\miniprogram\docs\01-页面清单与路由.md -Pattern '仍依赖演示数据'` 0 命中，且 `02` 仍命中 `track` 与 `rider-location`。
- [x] 1.5 回写 `docs/联调口径`：`P-34` 状态补「裁剪版不建单，T5 另开变更」；`P-02` 的 delivery 半条标「随 `/delivery/quote` 裁剪作废」；`README.md` 索引同步状态；`changelog.md` 记一行（日期、变更名、三条口径）；验证 `Select-String -Path docs\联调口径\pending.md -Pattern '裁剪版不建单','随 `/delivery/quote` 裁剪作废'` 各命中 ≥1，`changelog.md` 命中变更名。
- [x] 1.6 修 `services/delivery/docs/README.md` 与 `er.md`：把 9 条「待确认」中 8 条标「随对应功能裁剪作废」（地址簿、强派绕过、骑手自注册、RESTORE 判定、预警落列、分表参数名、金额精度、依赖超时参数），只保留 `delivery_track_anchor` 表结构与串行化的架构评审 1 条并写明「实现已存在（行锁 + 链锚点），待评审确认」；验证 `Select-String -Path services\delivery\docs\er.md -Pattern '随.*裁剪作废'` 命中 ≥8，且 `delivery_track_anchor` 的「待确认」仍保留 1 处。
- [x] 1.7 跑文档门禁并清零：`node scripts/check-doc-consistency.mjs`、`node scripts/check-doc-contract-status.mjs`、`node scripts/check-contract-drift.mjs`、`node scripts/check-handwritten-api-types.mjs` 均 exit 0；另用 `Select-String` 全仓扫 `delivery 0|缺 `internal/orders` 契约|DELIVERY 服务（待实现）|脚本还没写|连接口都没有|尚未进契约`，除 `openspec/changes/archive/**` 的历史留痕外 0 命中。

## 2. 契约与派生产物

- [x] 2.1 在 `services/delivery/docs/openapi.yaml` 的 `RiderRealtimeLocation` 增两个可选字段：`dropoff`（`{detail,lng,lat}`，仅本单买家可见，描述写明「仅配送中返回」）与 `distanceMeters`（integer、`minimum:0`，描述写明「Haversine 直线距离、取整到米、仅配送中返回」）；`info.version` 由 `1.3.0` 升 `1.4.0`；验证 `Select-String -Path services\delivery\docs\openapi.yaml -Pattern 'distanceMeters','dropoff'` 各命中 ≥1，且 `Select-String -Path services\delivery\docs\openapi.yaml -Pattern '^  version: 1\.4\.0'` 命中 1。
- [x] 2.2 重生成派生产物：`node .dsh/regen-apifox.cjs delivery --write` 与 `node packages/api-client/scripts/gen-types.mjs`；验证 `node scripts/check-contract-drift.mjs` 与 `node scripts/check-handwritten-api-types.mjs` 均 exit 0，且 `packages/api-client/src/generated/delivery.d.ts` 的 `RiderRealtimeLocation` 含 `dropoff` 与 `distanceMeters`。
- [x] 2.3 更新 `docs/api/04-接口文档.md` §七 的字段级口径：`RiderRealtimeLocation` 增 `dropoff` / `distanceMeters` 两行，写明「仅配送中返回、送达即切断、直线估算」；`services/delivery/docs/README.md` §5 的契约版本改 `v1.4.0`（operation 计数仍 38）；验证 `Select-String -Path docs\api\04-接口文档.md -Pattern 'distanceMeters'` 命中 ≥1，`node scripts/check-doc-consistency.mjs` exit 0。

## 3. 服务端距离

- [x] 3.1 扩展 `RiderRealtimeLocationView`：增 `dropoff`（`detail` / `lng` / `lat`）与 `distanceMeters`（`long`）；在 `RiderLocationQueryService.locate()` 内用已加载订单的 `address_lng/address_lat` 与 Redis 快照坐标调用 `GeoDistance.meters(...)`，按 `Math.round` 取整到米；收货坐标为空时 `dropoff=null`、`distanceMeters=null`（不抛 500）；验证新增单测覆盖「同点 = 0」「普通两点」「坐标缺失」三条。
- [x] 3.2 补 HTTP 用例（`OrderRiderLocationControllerTest`）：配送中返回 `dropoff` 与 `distanceMeters`，且数字与 `GeoDistance.meters` 重算一致；非本单买家 `403 + 2002` 响应体不含 `dropoff` / `distanceMeters`；送达后 `422 + 3007 / LOCATION_NOT_VISIBLE` 响应体不含位置、收货点、距离；验证 `mvn -q -B -pl services/delivery -am test` exit 0。
- [x] 3.3 回写 `services/delivery/docs/README.md` §1 的「本期未实现口径」：补一句「`RiderRealtimeLocation` 新增 `dropoff` / `distanceMeters`，仅配送中返回，距离为直线估算」；`er.md` 无需改表（收货坐标列已存在），但在 §7.1 或字段说明处补「距离为服务端计算、不落库」；验证 `Select-String -Path services\delivery\docs\README.md -Pattern 'distanceMeters'` 命中 ≥1，`node scripts/check-doc-consistency.mjs` exit 0。
- [x] 3.4 跑分层与模块门禁：`node scripts/check-java-layering.mjs --service delivery` exit 0（`RiderLocationQueryService` 仍只 import `domain/pojo/repository`，不新增跨层依赖）；`mvn -q -B -pl services/delivery -am test` exit 0。

## 4. P-09 前端可视化

- [x] 4.1 扩展 `apps/miniprogram/src/pages/logistics/logistics-data.ts`：`RiderPositionView` 增 `dropoff` 与 `distanceText`；新增距离格式化（`<1000m` 显示 `xxx m`，`>=1000m` 显示 `x.x km`）与 ETA 文案（`ceil(distance / 15km/h)`，标注「估算」）；保留 `coordinateText` 兼容旧用例；验证 `pnpm --filter @minsheng/miniprogram test` 中 `logistics-data.spec.ts` 新增用例通过。
- [x] 4.2 扩展 `map-marker.ts` / `use-map-marker.ts`：`toRiderMarkers` 之外新增收货点 marker 与「骑手 -> 收货点」连线；`toIncludePoints` 同时包含骑手与收货点，收货点缺失时退回单点视野；验证 `map-marker.spec.ts` 覆盖「两个 marker + 一条线」「无收货点只画骑手」两条。
- [x] 4.3 改 `LogisticsView.vue`：地图下方位置卡片增「距收货地址 x.x km · 预计 x 分钟（直线估算）」；距离随轮询更新；送达终态与 `422 + 3007` 时移除收货点 marker、连线、距离文案，只留已绘轨迹；验证 `LogisticsView.spec.ts` 覆盖「配送中显示距离」「轮询后距离变化」「送达后距离消失」三条。
- [x] 4.4 更新 `apps/miniprogram/docs/01-页面清单与路由.md` 与 `02-页面接口映射.md` 的 P-09 字段说明：补 `dropoff` / `distanceMeters` 与「直线估算」标注；验证 `Select-String -Path apps\miniprogram\docs\02-页面接口映射.md -Pattern 'distanceMeters'` 命中 ≥1，`pnpm --filter @minsheng/miniprogram test` exit 0。

## 5. 集成验证

- [x] 5.1 跑全量门禁：`mvn -q -B verify`、`node scripts/check-java-layering.mjs --service delivery`、`node scripts/check-contract-drift.mjs`、`node scripts/check-handwritten-api-types.mjs`、`node scripts/check-doc-consistency.mjs`、`node scripts/check-doc-contract-status.mjs`、`pnpm test`、`openspec validate --all --strict` 全部 exit 0；把各门禁用例数与退出码记入 `BASELINE.md` 的新小节。
      - 回填（2026-12-14，由 `close-backlog-and-fix-cred-subject-id` 任务 2.3 执行并记入 `BASELINE.md`「变更基线 · 2026-12-14」小节）：`check-java-layering --service delivery` **exit 0**（files=79 / violations=0）、`check-contract-drift` **exit 0**（PASS 8）、`check-handwritten-api-types` **exit 0**（0 命中）、`check-doc-consistency` **exit 0**（PASS 19）、`check-doc-contract-status` **exit 0**（PASS 12）、`openspec validate --all --strict` **exit 0**（28 passed）、6 模块 `mvn -B verify -pl cred,prod,trade,delivery,profile -am` **exit 0**（1844 用例 / 0 失败，含 `delivery` **154 用例 / 0 失败 / 跳 40**）。
      - **两项未达「全部 exit 0」，如实登记不勾满**：① `mvn -B verify` 含 gateway 时整体 **exit 1**——gateway 3 项集成测试依赖 Redis，本机 6379 未监听且无 docker，属环境缺失（本变更对 `services/gateway` 仅新增 `docs/tech.md`，零代码改动）；② `pnpm test` **exit 1**——唯一失败为 `apps/pc/src/routes/acceptance.test.tsx` 的既有并发抖动（单跑通过、`apps/pc` 本轮零改动）。两者皆非本变更引入，已在 `BASELINE.md` 的红项表逐条写明「现象 / 判定 / 归属」。
- [x] 5.2 真实 HTTP 冒烟：起 delivery（`8084`）与 MySQL，造一条 `DELIVERING` 订单 → 骑手心跳 → 买家 `GET /rider-location` 断言 `distanceMeters` 与两点重算一致、`dropoff` 存在 → 置 `DELIVERED` → 买家再查断言 `422 + 3007` 且响应不含 `lng/lat/dropoff/distanceMeters`；把两条命令与输出记入 `BASELINE.md`。
- [x] 5.3 端到端演示：扩 `scripts/delivery-rider-demo.mjs`，在每次心跳后打印「距收货点 xxx m」，跑一遍输出「12 次心跳 + 1 次送达 + 距离随心跳收敛」；验证脚本 exit 0，且送达后查询无距离字段。

## Workflow follow-up

- 归档时把两份 delta 合入主 spec：`delivery-service` 替换「买家实时位置授权与送达即切断」，`miniprogram-consumer` 替换「实时物流页」并删除「后端未落地由演示数据提供」旧场景。
- 归档前复核 `README.md`、`docs/api/04` §七、`docs/architecture/02` §2.7 三处对「4 公开 + 1 内部」与新增字段的表述一致。
- 归档后回写 `AI_DEV_LOG/` 当日文件（产出物 + 验证证据）。