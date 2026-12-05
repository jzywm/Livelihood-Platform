# Proposal

## Why

`add-miniprogram-consumer`（2026-11-30 归档）交付的是「自动化证据 + 六条门禁全绿」，不是「可用交付」：14 页里有 6 页零入口（P-04、P-08、P-09、P-10、P-11、P-13），P-12 与 P-14 靠不可达的上游串着，**实际能走到的只有 4 个 tab + 助手 + 登录**；5 处数据块仍标 `NOT_INTEGRATED`；契约侧还有 6 处缺口（`P-40`~`P-45`）导致 spec 要求的行为根本无法表达——例如一店一档「未实名看脱敏版」没有字段可判、下单页「展示收货信息」没有字段可展。

同时后端成熟度已经分层，原来的「整端演示模式」不再适配：TRADE 的 9 个 operation 已于同日落地（网关 `ready: true`），PROD 秒杀可打真接口，只有 DELIVERY 仍是零代码。继续用 `VITE_MP_DEMO_ENABLED` 一个开关整体切演示，会把已经能联调的 4 页也挡在演示数据后面；而 P-09 又确实没有后端可打。

此外 `docs/api/04-接口文档.md` §十一 把 `AS-4`、`AS-7`、`DEL-3` 明确列为对应页面的依赖，但小程序端一个都没调——这是按契约口径漏做，不是「未联调」。

## What Changes

### 一、契约先行：先改接口文档，再动端侧

按 `contract-conformance`「契约是唯一事实源」的口径，把端侧被卡住的 6 条缺口先在 `services/*/docs/openapi.yaml` 内补齐，同批重生成 `packages/api-client/src/generated/*.d.ts` 并跑漂移门禁：

- `P-40`：ACC `CaptchaChallenge` 补 `IMAGE` 专用图片字段（现只能复用 `backgroundImage`）。
- `P-41`：CRED `MerchantArchive` / `MerchantDetail` 补实名状态或脱敏标记（现前端无法判定「未实名脱敏版」）。
- `P-42`：AICORE 补证照直传签发端点与 OCR「采纳/确认」持久化写入口（现只能拼 `cert/oss/<文件名>` 占位、采纳只置本地状态）。
- `P-43`：TRADE `/review`、`/cancel`、`/accept` 补 `Idempotency-Key`（现前端只能置灰防重）。
- `P-44`：PROD 秒杀扣减 `POST /prod/seckill/activities/{actId}/order` 补 `Idempotency-Key`（现超时即「不可再抢」）。
- `P-45`：TRADE `OrderCreateRequest` 补**必填**的收货人 / 电话 / 地址，`OrderDetail` 同三字段为可选（历史订单可能为空）——跟随 `complete-trade-service` 的 `design` D3 与 `V2__trade_order_receiver.sql`，两份变更 MUST 同口径。
- 口径纠偏：`P-46` 把订单详情与订单时间轴描述由「仅交易双方 / 监管可见」改为「仅买家本人」；`docs/api/04-接口文档.md` §十一 去掉 P-13 对 `TRD-4`（发货，卖家侧）的依赖。

**契约兼容口径**：除下列两处外，其余补字段一律 `optional`、补端点一律为新增 operation，MUST NOT 使既有调用方失败（详见 delta `contract-conformance`）。**BREAKING 两处，均与 `complete-trade-service` 同口径**：① 下单新增必填收货信息，未通过者由「下单成功」变为 `400 + 1001`；② `/review`、`/cancel`、`/accept` 的 `Idempotency-Key` 为必填头，调用方 MUST 始终携带。端侧对应改动为 P-12/P-11 新增收货信息录入、P-13/P-14 始终携带幂等键。

### 二、演示通道由「整端模式」收敛为「后端缺口替身」

- `DEMO_ROUTES` 只保留 DELIVERY 的两条（`rider-location`、`track`），即 P-09 的缺口。
- P-11、P-12、P-13、P-14 的演示路由移出通道：这 4 页后端已就绪，一律打真接口。
- `DEMO_BLOCKS` 由 5 处收敛为 1 处（仅 P-09），`readDataChannelStatus().pendingBlocks` 随之变更。
- 「演示数据」标注保留在 P-09，且 MUST NOT 被记为联调通过。

### 三、补齐契约要求但漏做的前端行为

- P-07 助手页补 `AS-4 POST /assist/recommend`（对话内推荐卡，带透明理由）与 `AS-7 GET /assist/quick-actions`（按角色的快捷操作卡）。
- P-09 实时物流页补 `DEL-3 GET /delivery/orders/{orderId}/track`（历史轨迹），并把现有「自算平面的示意层」替换为真 `<map>` + `uni.createMapContext().translateMarker` 的平移更新。

### 四、页面互达（6 处入口接线）

找好店列表项 / 榜单条目 / 首页红黑榜摘要卡 → P-04；「我的」→ P-13；P-13 详情 → P-09；首页 → P-10、P-11；P-08 由「我的」页的经营端入口进入（可选页，按角色显隐）。接线后 14 页全部可达，MUST NOT 再出现「只能直开 URL」的页面。

### 五、联调转正与交付面收口

- P-11 / P-12 / P-13 / P-14 按真接口完成联调，`DEMO_BLOCKS` 只剩 P-09；`docs/04-逐页点验清单.md`、`docs/05-交付记录.md` 同步本轮结论。
- `docs/01-页面清单与路由.md`  §三 状态矩阵由 7 行扩到 14 页；`docs/02-页面接口映射.md` 两处「待补充」收口。
- 技术债：`packages/api-client` 根入口补齐传输类型导出（消掉 14 文件 / 19 行深导入）；小程序构建去掉 axios 动态加载；`DataState` 补 `emptyTitle` / `emptyDesc`。

### 不在本次范围

- **后端实现**：DELIVERY 仍零代码，TRADE、ACC、CRED、AICORE、PROD 的对应字段实现归各自服务后续变更；本变更只保证端侧在新契约下可用。
- **新页面**：退款 / 退货 / 争议 / 上门服务 4 类页仍按 `03-裁剪说明.md:132` 不做。
- **`docs/03` 三项待定**（分包 / H5 对外交付 / design tokens）：结论需产品拍板，本变更不预设。
- **8 项人工点验**：需真机 + 微信开发者工具，本变更只交付「可点验」状态与清单，不代打勾。
- **「信用分变化提醒」**：`03-裁剪说明.md:74` 提到用该卡替代今日提醒、数据源待补充，但端侧无数据源，本变更不实现，建议另登记 `P-xx`。

## Capabilities

### New Capabilities

无——本变更不引入新能力域，全部落在既有能力内。

### Modified Capabilities

- `miniprogram-consumer`：新增「页面互达」与「助手推荐与快捷操作」两条要求；修改实时物流（补轨迹与真地图）、一店一档（补实名标记判定）、下单确认（补收货信息）、我的订单与评价（补幂等键）、秒杀会场（补扣减幂等）、证照上传（补直传与采纳）。
- `miniprogram-runtime`：修改「契约导出的演示数据与标注」——演示通道由「服务未落地期间整端切换」改为「按 operation 的后端缺口替身」，已就绪的服务 MUST NOT 再走演示。
- `contract-conformance`：新增「契约补字段与补端点必须向后兼容」——补字段一律可选、补端点一律新增 operation，且同批重生成派生类型并跑漂移门禁。

## Impact

- **端侧**：`apps/miniprogram/src/pages/{home,shops,shop,rankings,mine,assistant,logistics,item,seckill,order,review,merchant/ocr}`、`src/demo/{routes,data,contract}.ts`、`src/components/states/DataState.vue`。
- **契约**：`services/acc/docs/openapi.yaml`、`services/cred/docs/openapi.yaml`、`services/aicore/docs/openapi.yaml`、`services/trade/docs/openapi.yaml`、`services/prod/docs/openapi.yaml`、`services/_common/openapi.yaml`。
- **派生类型**：`packages/api-client/src/generated/{acc,cred,aicore,trade,prod}.d.ts`、`packages/api-client/src/index.ts`（根导出）。
- **文档**：`docs/api/04-接口文档.md`（§七 / §九 / §十一）、`apps/miniprogram/docs/{01,02,04,05}*.md`、`docs/联调口径/pending.md`（`P-40`~`P-46` 回写）、`changelog.md`。
- **不影响**：PC 端页面、网关路由（`trade`/`prod`/`acc`/`cred`/`aicore` 已 `ready: true`）、`services/*/docs/er.md`（无建表变更）。