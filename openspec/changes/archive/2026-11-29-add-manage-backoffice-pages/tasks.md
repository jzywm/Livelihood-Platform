# Tasks

## 1. 前置与骨架

- [x] 1.1 确认 `add-prod-trade-contract-gap` 已落地（`prod`/`trade` 的 5 个操作可在生成物中找到）；验证：`packages/api-client/src/endpoints/{prod,trade}` 存在对应函数
- [x] 1.2 建 `apps/pc/src/features/manage/` 六个数据注入模块与目录骨架；验证：`pnpm typecheck` 通过，目录结构与 `features/shops/` 一致

## 2. 档案与价目表维护

- [x] 2.1 实现页面与表单（档案字段 + 价目表），保存经意图层；验证：保存成功且有 `Idempotency-Key`，未改动字段时点击保存不发请求
- [x] 2.2 价目表改动的生效范围提示；验证：保存前出现「将反映到一店一档公示页」的说明文案

## 3. 证照上传与 OCR

- [x] 3.1 实现上传 → 创建 OCR 任务 → 轮询结果 → 超时重试；验证：轮询在成功/失败/超时三态各停止，超时给重试入口
- [x] 3.2 低置信结果提示人工复核；验证：置信度低于阈值时不显示「已通过」

## 4. 商户工作台

- [x] 4.1 指标卡（待发货 / 待验收 / 证照临期 / 信用分）并行取数并各自降级；验证：单指标失败时其余指标正常渲染
- [x] 4.2 待办下钻到对应列表并带筛选；验证：点击「待发货」跳到订单页且状态筛选生效

## 5. 商品与订单

- [x] 5.1 商品列表：状态筛选、规格与库存展示、批量下架（二次确认）；验证：选中后批量条出现，确认前后各一条断言
      **✅ 已完成（2026-11-29 补正 R-1）**：状态筛选、批量下架二次确认此前已交付；「库存为 0 可辨识」原按 2026-11-23 的 D8 裁决不实现，2026-11-29 实测发现 `GET /prod/items/{itemId}/skus`（`SkuView{skuId,spec,price,stock,available}`）一直存在，经用户确认改由现有契约补齐，**不另立契约变更**。实现口径：详情抽屉打开时按商品取一次 SKU（`enabled` 控制，列表不逐行请求、不设库存列，避免 N+1），逐条展示规格/价格/库存，`available === false` 呈现「售罄」、可售呈现「可售」（不留空 `<dd>`），SKU 为空呈现「该商品暂无规格」；`stock` 只作数字展示，前端不计算 `available`。
      **证据**：`pnpm vitest run apps/pc/src/features/manage/products` → 0（4 files / 39 tests）；`pnpm vitest run apps/pc/src/pages` → 0（18 files / 261 tests）；`pnpm vitest run apps/pc/src/query` → 0（6 files / 30 tests，`prod.getItemsSkus` 已登记为第 96 个查询键）；`pnpm typecheck` → 0；`pnpm lint` → 0。
- [x] 5.2 订单处理：状态筛选与动作可用性；验证：未支付订单只呈现取消，发货与验收禁用并说明原因

## 6. 秒杀活动配置

- [x] 6.1 活动列表与状态展示；验证：进行中活动不可编辑库存并说明原因
- [x] 6.2 新建/编辑的时间区间冲突校验；验证：与既有活动重叠时阻止提交并提示

## 7. 路由映射与收口

- [x] 7.1 在 `routes/pages.ts` 登记 6 条 pageId 映射（含 M-41）；验证：`acceptance.test.tsx` 中六条路径直达页面本体
- [x] 7.2 每页四态验收（加载/空/错误/无权限）；验证：逐页手测记录写入变更说明
- [x] 7.3 跑全量门禁；验证：`pnpm lint` / `pnpm typecheck` / `pnpm test` 三条 exit 0
      **✅ 已完成（2026-11-27）**：`pnpm lint` exit 0；`pnpm typecheck` exit 0；`pnpm test` exit 0（185 文件 / 2332 用例，276.46 s）。
      **✅ 5.1 补正后复跑（2026-11-29，原生命令、真实退出码）**：`pnpm lint` exit 0；`pnpm typecheck` exit 0；`pnpm test` exit 0（185 文件 / 2364 用例，262.63 s）；`openspec validate add-manage-backoffice-pages --strict` → valid（exit 0）。日志：`.tmp/fanout/add-manage-backoffice-pages/final-test2.log`（测试）、`.tmp/.../final-test.log`（首跑，同结果）。

> **7.3 曾未勾选的原因（2026-11-24 20:15 实测；2026-11-27 已转绿，见上条）**：`pnpm lint` → 0、`pnpm typecheck` → 0、六页 99 tests → 0、`routes+query+mocks` 370 tests → 0；`pnpm test` 为 2159/2165，6 条失败**全在其他变更的文件**（`ProfilePage`、`RankingsPage`、`profile/SourceSection`、`shops/merchants`、`assist/sse`）或并发负载型超时。其中 `packages/api-client/src/endpoints/assist/sse.test.ts` 是真失败（期望 `https://gw.example/api/assist/chat`、实得 `/assist/chat`，base URL 未复用 `resolveApiConfig`）。把这 6 个文件单独一起跑为 99/100 通过（唯一失败仍是 assist/sse）。**待外部变更修完后重跑 `pnpm test` 全绿再勾选**。

## 已知契约缺口（2026-11-23 实测，需另立变更补齐）

以下缺口已影响任务完成判定，实现按 D4/D8 的裁决降级交付，**不臆造端点、不伪造字段**：

- ~~**5.1 库存为 0 可辨识**~~ → **已关闭（2026-11-29）**：原判定「全仓 PROD 契约均无库存字段」有误——`ItemListItem`/`ItemDetail` 确实没有，但 `GET /prod/items/{itemId}/skus` 一直提供 `SkuView{skuId,spec,price,stock,available}`（`services/prod/docs/openapi.yaml:1062-1101`，`packages/api-client/src/endpoints/prod/index.ts:115` 已导出）。已按现有契约补齐该 Scenario，任务 5.1 勾选，**无需另立 PROD 契约变更**。
- **6.1/6.2 秒杀 admin 写端点**：PROD 秒杀仅有列表 / 详情 / 买家下单三端点（`services/prod/docs/openapi.yaml:593-702`），无新建/编辑/改库存 → 已按 D4 以只读契约 + 客户端冲突校验 + `PROD_WRITE_ENABLED = false` 交付，真实持久化待 PROD 补端点。
- **商户编号来源**：会话 store 只有 `userId`，契约无「我的商户编号」 → 页面以 `merchantId` 入参承接，缺失显示「商户编号未就绪」，7.1 允许 `?merchantId=` 演示入口。
- **CRED-5 档案字段回显**：CRED-5 不回显 `scope`/`contact`，档案编辑区初始为空（不伪造）；CRED-5/7 契约也未声明 `Idempotency-Key` 头（请求头由意图层透传）。
- **证照上传通道**：cred/aicore 无 OSS 直传签名端点 → `imageKey` 由文件名派生占位值，真实上传待补端点。
- **查询键登记**：`query/keys.ts` 未登记 prod 秒杀 2 个与 trade 订单事件 1 个 GET（`keys.test.ts` 计数 92），由 7.1 收口时登记。
- **信用分来源**：ACC `Account` 无信用分字段，已改用 CRED-13（`cred.listScoreMine`）。