# Tasks

## 1. 契约先行（改文档 → 重生成 → 漂移门禁）

- [x] 1.1 `services/acc/docs/openapi.yaml` 的 `CaptchaChallenge` 补可选 `image` 字段（`IMAGE` 验证码图片，`description` 写明与 `backgroundImage` 的分工），同步 `services/acc/docs/README.md` 的字段说明。验证：`node packages/api-client/scripts/gen-types.mjs acc` 后 `packages/api-client/src/generated/acc.d.ts` 的 `CaptchaChallenge` 含可选 `image`（不在 `required` 内），`pnpm typecheck` 退出码 0。
- [x] 1.2 `services/cred/docs/openapi.yaml` 的 `MerchantArchive` 与 `MerchantDetail` 补可选 `realNameStatus`（枚举含未实名/审核中/已实名）与 `desensitized`（boolean），描述写明「脱敏由服务端完成、端侧只读标记」。验证：重生成后 `cred.d.ts` 两处 schema 均含这两个可选字段，`scripts/check-doc-consistency.mjs` 相关计数仍一致。
- [x] 1.3 `services/aicore/docs/openapi.yaml` 补两个 operation：`POST /aicore/ocr/uploads`（返回对象键与上传地址）与 `POST /aicore/ocr/tasks/{taskId}/adopt`（持久化采纳/确认），并在 `docs/api/04-接口文档.md` §五 的接口表补行、更新接口计数。验证：`docs/api/04-接口文档.md` §五 含这两条并标注编号；`node scripts/check-doc-operation-refs.mjs` 结论为「无缺失」、FAIL 0（aicore 引用数由 3 升 5 依赖小程序文档补引用，在 5.6 落地后由 8.1 复核）。
- [x] 1.4 `services/trade/docs/openapi.yaml` 的 `POST /trade/orders/{orderId}/review`、`/cancel`、`/accept` 声明 `Idempotency-Key` 请求头。**口径已改为跟随 `complete-trade-service` 的定档：该头为必填**（并行会话持续覆写本文件，本变更不再争抢该定义）；端侧三处写操作 MUST 始终携带该键。验证：三处 path 的 `Idempotency-Key` 解析为 `required: true` 或 `$ref` 到 `_common` 的必填参数；端侧 `pages/{order,review}` 的请求断言含该头（由 5.3 / 5.4 覆盖）。
- [x] 1.5 `services/prod/docs/openapi.yaml` 的 `POST /prod/seckill/activities/{actId}/order` 补 `Idempotency-Key` 头，描述写明「一次扣减一次凭证，重放同键返回同一凭证」。验证：该 path 段内出现 `IdempotencyKey`；重生成后 `prod.d.ts` 对应 operation 含该头。
- [x] 1.6 `services/trade/docs/openapi.yaml` 的 `OrderCreateRequest` 补 `receiverName` / `receiverPhone` / `receiverAddress` 三字段并**进入 `required`**（跟随 `complete-trade-service` 的 `design` D3 与 `V2__trade_order_receiver.sql`：下单必填收货信息属该变更声明的 BREAKING，两变更 MUST 同口径，不得一边必填一边可选）；`OrderDetail` 同三字段保持**可选**（历史订单可能为空）。验证：`OrderCreateRequest.required` 恰为 `[itemId, qty, receiverName, receiverPhone, receiverAddress]`；`OrderDetail` 三字段不在 `required` 内；重生成后 `trade.d.ts` 对应形状一致。
- [x] 1.7 口径纠偏：`docs/api/04-接口文档.md` §十一 去掉 P-13 对 `TRD-4`（发货，卖家侧）的依赖，并在 §九 注明 `TRD-4` 属卖家侧。**订单详情的可见范围修正（`P-46`）改由 `complete-trade-service` 承接**——该并行会话持续覆写 `services/trade/docs/openapi.yaml`，本变更不再修改该文件中与权限描述相关的段落。验证：§十一 表格行不含 `TRD-4`；`docs/api/04-接口文档.md` §九 有卖家侧说明；本变更不再声称已修正 openapi 详情/时间轴权限描述。
- [x] 1.8 契约批次收口：重生成全部受影响派生类型，跑漂移门禁与全工程类型检查。验证：`node scripts/check-contract-drift.mjs` 退出码 0、`node scripts/check-doc-consistency.mjs` 退出码 0、`pnpm typecheck` 退出码 0（含 PC 端不回归）。
- [x] 1.9 补 assist 契约的推荐上下文载体（实现 P-07 时发现的缺口）：`services/assist/docs/openapi.yaml` 的 `ChatAction` 补**可选** `params`（描述写明 `type=RECOMMEND` 时为检索条件上下文，缺省表示该帧不带可执行上下文），`info.version` 升一个 minor 并同步 README。验证：`ChatAction` 的 `required` 不含 `params`；重生成后 `assist.d.ts` 的 `ChatAction` 含可选 `params`；`check-doc-consistency.mjs` 与 `check-contract-drift.mjs` 退出码 0。

- [x] 1.10 补 AICORE 采纳结论的只读面（实现 P-08 时发现的缺口）：`services/aicore/docs/openapi.yaml` 的任务结果 schema 补**可选** `adopted`（boolean）与 `adoptedAt`（date-time），描述写明「端侧据此只读呈现采纳结论，MUST NOT 通过重复调用 adopt 写接口来读状态」。验证：两字段均不在 `required` 内；重生成后 `aicore.d.ts` 含这两个可选字段；`check-contract-drift.mjs` 退出码 0。

## 2. 演示通道收敛为后端缺口替身

- [x] 2.1 `apps/miniprogram/src/demo/routes.ts` 移除 P-11/P-12/P-13/P-14 的 8 条路由，只保留 `GET /delivery/orders/{orderId}/rider-location` 与 `GET /delivery/orders/{orderId}/track`；同步删掉不再使用的构建器与失败分支。验证：`apps/miniprogram/src/demo/contract.spec.ts` 改为断言「路由集合恰为 2 条且均属 DELIVERY 契约」，`pnpm --filter @minsheng/miniprogram test` 通过。
- [x] 2.2 `apps/miniprogram/src/demo/routes.ts` 的 `DEMO_BLOCKS` 收敛为 P-09 一项，并补 `GET /delivery/orders/{orderId}/track` 的演示构建器（轨迹点数组 + 每点 `hash`，字段取自 `RiderTrack`/契约 schema）。验证：`readDataChannelStatus().pendingBlocks` 长度为 1；`demo/transport.spec.ts` 断言轨迹出参字段与契约 schema 一致、无契约外字段。
- [x] 2.3 更新受影响的页面单测：P-11/P-12/P-13/P-14 的用例改为断言请求打到真实 path（不再命中演示通道），并删除依赖演示状态的断言。**页面 spec 的改动按页面归属在第 5 组执行**（seckill / order / review 各自由其页面组负责），本组只负责 `src/demo/**` 侧断言与文档，MUST NOT 改 `pages/**`。验证：`pnpm --filter @minsheng/miniprogram test` 全绿，且这四个页面的 spec 文件中不再出现 `demo` 命中断言。
- [x] 2.4 同步 `apps/miniprogram/docs/02-页面接口映射.md` 的演示通道章节与 `apps/miniprogram/README.md` 的开关说明（写清「演示只覆盖 DELIVERY，其余打真接口」）。验证：两处文档不再出现「5 处演示数据块」表述；`grep` 检查无残留「P-11/P-12/P-13/P-14 演示」段落。

## 3. 补齐契约要求但漏做的端侧行为

- [x] 3.1 P-07 助手页接快捷操作：进入页面拉一次 `GET /assist/quick-actions`，按角色渲染操作卡，失败只该区降级。验证：`pages/assistant/assistant-page.spec.ts` 新增「快捷卡按角色渲染」「快捷卡失败时对话区仍可发消息」两例并通过。
- [x] 3.2 P-07 助手页接对话内推荐：动作帧为 `RECOMMEND` 且带上下文时调 `POST /assist/recommend`，渲染推荐卡与透明理由；无上下文时不额外请求。验证：同文件新增「推荐卡展示理由」「无上下文不发请求」「推荐失败不影响对话」三例并通过。
- [x] 3.3 P-09 接历史轨迹：`pages/logistics/logistics-data.ts` 增加 `GET /delivery/orders/{orderId}/track` 取数，进入时拉一次并绘出全部轨迹点，轮询只追加。验证：`use-logistics.spec.ts` 新增「首次进入拉一次轨迹且只拉一次」「轮询追加不覆盖已绘点」两例并通过。
- [ ] 3.4 P-09 改为地图组件 + 标记平移：`LogisticsView.vue` 用 `<map>` 承载，位置更新走 `uni.createMapContext().translateMarker`，移除自算平面坐标。验证：`LogisticsView.spec.ts` 以桩地图断言「marker 坐标变化、地图实例 id 与已绘轨迹数组不变」；真机点验记录写入 `docs/04`。
- [x] 3.5 P-09 演示标注与未联调元信息保持：加载/错误/就绪三态均渲染「演示数据」，`DEMO_BLOCKS` 状态不被页面隐藏。验证：`logistics` 相关组件测试断言三态均有标注；`readDataChannelStatus().pendingBlocks` 仍为 `NOT_INTEGRATED`。

## 4. 页面互达（入口接线）

- [x] 4.1 找好店列表项、红黑榜条目、首页红黑榜摘要卡 → P-04：条目可点并带 `merchantId` 走 `navigateTo`。验证：`pages/shops/ShopsList`、`pages/rankings`、`pages/home` 三处测试各新增「点击跳 P-04 且 query 含 merchantId」一例并通过。
- [x] 4.2 「我的」页 → P-13：新增订单入口，`navigateTo` 到 `/pages/order/list`。验证：`pages/mine/MineView.spec.ts` 新增「点击订单入口跳 P-13」一例并通过。
- [x] 4.3 P-13 订单详情区 → P-09：可配送状态下展示物流入口，跳转带 `orderId`；不可配送状态置灰。验证：`pages/order/list-page.spec.ts` 新增「物流入口跳转带 orderId」「不可配送状态入口不可点」两例并通过。
- [x] 4.4 首页 → P-10 与 P-11：首页新增商品详情与秒杀会场两个入口（纯导航，不依赖接口，保持「接口全失败仍可点」）。验证：`pages/home/home-board.spec.ts` 新增「两入口在双接口失败时仍可跳转」一例并通过；入口集合与 `docs/02` §三 对齐。
- [x] 4.5 P-08 入口：在「我的」页加经营端证照入口，按角色显隐，非经营角色不可见。验证：`pages/mine` 测试新增「经营角色可见并跳 P-08」「消费角色不可见」两例并通过。
- [x] 4.6 可达性回归：新增一条「14 条注册路由全部有页内入口」的测试，逐一断言每条非 tab 路由至少被一个页面构造过 URL。验证：该测试通过；若某路由无入口则用例失败并指出路由名。
- [x] 4.7 更新 `apps/miniprogram/docs/01-页面清单与路由.md` §二 的入口说明与 §三 状态矩阵，扩到 14 页；并修正 `apps/miniprogram/docs/02-页面接口映射.md` P-09 段的历史存量错误（`/track` 入参契约实为 `cursor` / `limit`，原文写成 `orderId + orderCreatedAt`）。验证：文档中 14 个页面各有 loading/empty/error/forbidden 四列取值；`grep -c "^| P-"` 结果 ≥ 14；docs/02 的 P-09 段不再出现 `orderCreatedAt`。

- [x] 4.8 P-08 路由声明 `taskId` query：`apps/miniprogram/src/router/routes.ts` 的 P-08 注册项把 `taskId` 加入 `queryParams`（页面重进据此恢复任务，现为空数组导致恢复入口不可达）。验证：`src/router/routes.spec.ts` 断言 P-08 的 `queryParams` 含 `taskId`；`pnpm -F @minsheng/miniprogram exec vitest run src/router` 通过。

- [x] 4.9 登录成功后回填会话角色：在 `apps/miniprogram/src/session/**` 的登录成功路径调用 `@minsheng/shared` 的 `setPrimaryRole(...)`，取值来自 `ClientSessionView.role`；清理会话时同步清空。使「我的」页经营入口按真实角色显隐；角色缺失时保持 fail-closed（不显示入口，MUST NOT 默认放行）。验证：`session.spec.ts` 新增「登录成功后 primaryRole 等于会话角色」「清理会话后 primaryRole 被清空」两例并通过；`pages/mine` 的既有角色用例不需改动即仍绿。

## 5. 契约新字段落到页面

- [x] 5.1 P-04 一店一档按 `realNameStatus` / `desensitized` 判定脱敏态：标记表明脱敏时给出说明，标记缺省时原样展示并注明未经判定。验证：`pages/shop/detail.spec.ts` 新增「desensitized=true 渲染脱敏说明」「标记缺省不臆断」两例并通过。
- [x] 5.2 P-12 下单确认页改为**采集**收货信息：新增收货人 / 联系电话 / 收货地址三个录入项，随下单请求提交 `receiverName` / `receiverPhone` / `receiverAddress`；任一项缺失或格式不合法时阻止提交并就地提示（MUST NOT 发请求、MUST NOT 以空值或臆造值提交）。验证：`pages/order/confirm-page.spec.ts` 新增「三项齐备时随请求提交」「缺任一项时点击提交不发请求并就地提示」两例并通过。
- [x] 5.3 P-13 取消与确认收货接入幂等键：首次下发新键，失败重试复用同键，成功后换键。验证：`pages/order/list-controller.spec.ts` 新增「取消重试复用同键」「确认收货重试复用同键」两例并通过。
- [x] 5.4 P-14 评价的幂等键改为契约声明后仍复用同键（替换现有「透传」注释口径）。验证：`pages/review/use-review.spec.ts` 既有复用用例仍绿，且断言请求头含幂等键。
- [x] 5.5 P-11 抢购第一步带幂等键并可安全重放：超时后以同键重放一次，仍失败才落「不可再抢」；同时把「演示数据」标注改为**仅在确有 operation 走演示通道时渲染**（P-11 已转真接口，任何开关状态下都 MUST NOT 显示演示标注）。验证：`pages/seckill/use-seckill.spec.ts` 新增「超时同键重放一次」「重放仍超时落不可再抢」「已转真接口不渲染演示标注」三例并通过。
- [x] 5.6 P-08 证照上传走直传签发 + 采纳持久化：先取上传凭证再提交 OCR，采纳/确认调 adopt 端点并在重进后保持；同时把 `POST /aicore/ocr/uploads` 与 `.../adopt` 补进 `apps/miniprogram/docs/02-页面接口映射.md` 的 P-08 段（本组独占该文件的 P-08 段，演示通道章节归 2.4）。验证：`pages/merchant/ocr/use-ocr.spec.ts` 新增「未取到对象键不提交」「采纳后重进仍为已采纳」两例并通过；`node scripts/check-doc-operation-refs.mjs` 的 aicore 引用数由 3 变 5。
- [x] 5.7 P-01 登录页按 `image` 字段渲染图形验证码，字段缺省时回退 `backgroundImage` 并显示「换一张」。验证：`pages/login/logic.spec.ts` 新增「有 image 用 image」「无 image 回退占位」两例并通过。

- [x] 5.8 P-11 秒杀建单补收货信息：复用 P-12 的收货信息模块（录入、校验、本地留存），建单前若缺失则阻止建单并要求补录，MUST NOT 以空值建单、MUST NOT 因此重复扣减库存。验证：`pages/seckill/use-seckill.spec.ts` 新增「缺收货信息时不发起建单且扣减仍为 1 次」「补齐后建单请求体含三字段」两例并通过；`pnpm typecheck` 中 seckill 的文件不再因缺 `receiver*` 报错。

## 6. 联调转正与交付记录

- [ ] 6.1 P-12 与 P-13 真接口联调：起网关 + TRADE（含 MySQL/Redis），逐页点验建单、支付、列表、取消、确认收货、时间轴。验证：`docs/04` 对应两行结论改为「已联调」并附点验记录（截图或请求日志），MUST NOT 在任何未跑通的项上写通过。
- [ ] 6.2 P-14 真接口联调：评价提交走 TRADE、回显走 PROD 聚合。验证：提交后在 P-10 评价列表读到该条；`docs/04` 该行结论与依据同步。
- [ ] 6.3 P-11 真接口联调：秒杀扣减拿凭证 → 建单两步走通，售罄置灰。验证：`docs/04` 该行结论改为「已联调」，并记录扣减与建单各一次调用。
- [x] 6.4 更新 `apps/miniprogram/docs/04-逐页点验清单.md`：14 行「进入方式」全部改为页内入口（P-09 仍标演示并注明原因），§三 未联调清单收敛为 1 行。验证：清单内「只能直开 URL」表述为 0 处；未联调行数 = 1。
- [x] 6.5 更新 `apps/miniprogram/docs/05-交付记录.md`：记录本轮范围、真接口/演示的分界、仍未通过项（P-09 演示、P-41/P-45 字段待后端、8 项人工点验）。验证：记录中真接口页数与 `DEMO_BLOCKS` 实际一致，且不含「已全部联调」一类结论。

## 7. 技术债清零

- [x] 7.1 `packages/api-client/src/index.ts` 补齐传输类型导出（`TransportAdapter` 等），端侧改为从根入口导入。验证：`grep -rn "@minsheng/api-client/src/" apps\miniprogram\src` 命中 0；`pnpm typecheck` 退出码 0。
- [x] 7.2 去掉小程序构建里的 axios 动态加载：为 `api-client` 增加直连适配器注入缝，使端侧构建图不含 `axios-client.ts`。验证：小程序测试与类型检查通过；`node scripts/check-contract-drift.mjs` 仍为 0；在小程序侧检索不到对 axios 的引用。
- [x] 7.3 `apps/miniprogram/src/components/states/DataState.vue` 补 `emptyTitle` / `emptyDesc` 属性，页面改为传参而非在 `ready` 插槽内写文案。验证：`DataState.spec.ts` 新增「传参渲染标题与描述」一例；全端 `pnpm --filter @minsheng/miniprogram test` 通过。

- [x] 7.4 把秒杀扣减登记进 `packages/api-client` 的幂等写操作表：`IDEMPOTENT_WRITES` 增加 `/prod/seckill/activities/{actId}/order`（契约 1.5 已声明 `Idempotency-Key`，但登记表尚无该条）。验证：该表条目数由 11 增至 12；`pnpm -F @minsheng/api-client exec tsc --noEmit` 通过；`pnpm -F @minsheng/miniprogram exec vitest run src/pages/seckill` 不回归。

## 8. 集成门禁

- [x] 8.1 六条门禁逐条实跑：`pnpm lint`、`pnpm typecheck`、`pnpm test`、`node scripts/check-doc-operation-refs.mjs`、`openspec validate complete-miniprogram-consumer --strict`、`git diff --check`。验证：六条命令退出码均为 0，逐条结果写入 `docs/05-交付记录.md`。
- [x] 8.2 契约与文档三方一致：`node scripts/check-contract-drift.mjs`、`node scripts/check-doc-consistency.mjs`、`node scripts/check-java-layering.mjs`。验证：三条退出码为 0；`docs/api/04-接口文档.md` 的接口计数与各服务 operation 数一致。
- [x] 8.3 回写联调口径：`docs/联调口径/pending.md` 的 `P-40`~`P-46` 状态改为「已定（契约已改，后端实现待排期）」并写明字段名，另新增一条登记 AICORE `adopt` 的持久化数据模型待定（新编号，不得复用已废弃编号），`changelog.md` 记行。验证：六条 `P-xx` 状态不再是「待定」；新增条目编号在登记表内唯一；`node scripts/check-doc-consistency.mjs` 仍为 0（编号引用有据）。

## Workflow follow-up

- 归档前确认 `P-41`/`P-45` 的字段实现归属已登记（ACC/CRED/TRADE 后续变更），并在 proposal 的 Impact 中保持一致。
- 归档时把三份 delta 合入主 spec；`miniprogram-consumer` 与 `miniprogram-runtime` 为既有能力，不新增 `## Purpose`；`contract-conformance` 新增的 Requirement 直接追加。
- 归档后在 `AI_DEV_LOG/` 当日文件记录本轮收口结论（产出物 + 验证证据），并注明 8 项人工点验仍未打勾。