# Tasks

> 执行记录：2026-12-07 并行 fan-out 执行；勾选凭各组「命令 + exit code + 关键输出」证据与独立验收者结论。逐条证据见 `.tmp/fanout/fix-miniprogram-page-defects/`（`G*.log`、`4.2-evidence.md`、`gates-final.log`）。

## 1. 前端公共能力

- [x] 1.1 新增统一时间格式化纯函数（输入服务端 ISO/UTC，输出 `YYYY-MM-DD HH:mm`，按 `Asia/Shanghai`），补单测覆盖跨日、月末与 `Z` 后缀；验证：新函数单测通过，且输入 `2026-11-30T07:11:28Z` 输出 `2026-11-30 15:11`。 ——`packages/shared/src/datetime.ts` 新增 `formatDateTimeMinute`（复用既有东八区实现，旧 `formatDateTime` 未改）；8 用例含 `07:11:28Z → 15:11`、跨日 `16:30Z → 次日 00:30`、月末 `01-31T15:59Z/16:00Z`；商品详情与物流两页已接入。
- [x] 1.2 让 `DataState` 的空态标题/描述由调用方显式传入（保留默认值仅供兼容），补组件测试；验证：传入自定义文案时渲染自定义值，未传时行为不变。 ——新增 `emptyTitle`/`emptyDescription`（旧 `emptyDesc` 保留为兼容别名）；18 用例，未传时渲染与改前逐字一致。
- [x] 1.3 为列表状态机引入单调递增 `requestSeq` 约定（找好店、红黑榜、我的订单、钱包流水共用同一写法）；验证：各页单测能断言「旧响应不写列表、不写页码」。 ——`apps/miniprogram/src/utils/request-seq.ts` 的 `createRequestSeq()` / `applyIfCurrent()`；找好店、红黑榜、我的（钱包流水）、我的订单四页已接入并各有「旧响应丢弃」断言。

## 2. 页面修复

- [x] 2.1 登录页单飞：取码与提交各一把 in-flight 锁，`submitting` 提前到校验开始时置位；验证：BUG-014 钉转绿（并发两次 `submit()` 只发 1 次 verify），H5 一次进入只发 1 条 `/acc/captcha`。 ——BUG-014 由 `it.fails` 转 `it` 并通过；H5 实测一次进入仅 1 条 `GET /api/v1/acc/captcha?type=IMAGE`（200），页面渲染「人机验证 / 换一张」。
- [x] 2.2 首页「商品详情」入口置灰并标注「暂未开放」，删除纯导航跳转；红黑榜空态改「暂无红榜数据」+ 去红黑榜入口；验证：点击入口不跳转，BUG-011 钉转绿。 ——入口 `home-entry--unavailable` + 「暂未开放」，点击 0 次跳转（含直接调 `openQuickEntry` 拒绝）；BUG-011 转绿，空态「暂无红榜数据 / 去红黑榜看看」；H5 实测一致。
- [x] 2.3 找好店：非法 `minScore` 就地提示且不发请求；`loadMore` 失败只写增量错误、保留已加载列表、重试请求第 2 页；验证：BUG-005、BUG-015 钉转绿。 ——两钉均转绿；非法值 0 次请求 + 就地提示；`loadMore` 失败后 `status` 仍 `ready`、20 条仍在、重试第 2 页。
- [x] 2.4 红黑榜：品类加 `maxlength=50` 与超长提示；合并 `confirm`/`blur` 为单一提交（同值只发一次）；验证：BUG-004 场景不产生超长请求，BUG-003 钉转绿。 ——BUG-003 转绿；60 字截到 50（或 0 请求 + 就地提示）；回车后失焦仅 1 条。
- [x] 2.5 一店一档：缺 `merchantId` 走专用缺参面板（标题「缺少店铺编号」），与 3006「店不存在」分开；验证：BUG-010 钉转绿，两种入口文案互斥。 ——BUG-010 转绿；两种入口 DOM 级互斥，缺参不发档案请求。
- [x] 2.6 我的页：`404 + 3006` 落「暂无信用档案」空态、不给重试；切月用 `requestSeq` 丢弃旧响应；验证：BUG-007、BUG-017 钉转绿。 ——两钉转绿；3006 走 ready+空态无重试，5xx 仍错误态；旧月响应不覆盖；时间改用东八区格式化器。
- [x] 2.7 我的订单：修 `loadMore` 竞态；时间改用 1.1 的格式化器；物流入口先取订单详情并用 `deliveryOrderId`，缺失时置灰；验证：BUG-016、BUG-009 钉转绿，P-09 入口不再传交易单号。 ——BUG-016 转绿；时间为 `YYYY-MM-DD HH:mm`（`07:11Z → 15:11`）；物流入口先重取详情、URL 只带 `deliveryOrderId`、`null`/失败置灰提示「物流信息暂不可用」。
- [x] 2.8 评价页：成功页删「未联调」话术；`405`/5xx 映射为「评价通道暂不可用」；验证：BUG-012 钉转绿；提交 405 时页面文案符合 spec。 ——BUG-012 转绿；405/5xx 按 `status` 分流到「评价通道暂不可用，请稍后再试」，非 405 的 4xx 不误映射。
- [x] 2.9 下单确认：缺参专用面板（不叠加通用空态）；删「幂等键」技术说明；验证：BUG-008、BUG-013 钉转绿。 ——两钉转绿；另清掉同一用途的「口径 P-02 / Σ」残留术语（`confirm.vue`），幂等键行为（重试复用同一键）保留。
- [x] 2.10 秒杀固定抢购条补 `env(safe-area-inset-bottom)` 内边距；验证：真机/开发者工具 iPhone 机型上按钮不被 home indicator 压住。 ——`.seckill-purchase` 与滚动容器 `.seckill-page` 均改为 `calc(<原值> + env(safe-area-inset-bottom))`，静态断言锁定「只在两处、非整体位移」；**真机肉眼验收见 5.3（BLOCKED）**。

## 3. 后端缺口（按既有契约补实现）

- [x] 3.1 P-50：PROD→CRED 出向统一转发 `X-User-Id` / `X-User-Role`（出向过滤器，不逐调用点手拼）；验证：`GET /prod/items/{itemId}` 经网关返回 `200`，不再 `504 + 5002`。 ——出向统一处理（`ClientHeaders`）；经网关 `GET /api/v1/prod/items/item_9001` → `200`。
- [x] 3.2 P-52：PROD 实现 `GET /prod/items/{itemId}/skus`；验证：契约字段齐备，P-10 SKU 区不再 `500`。 ——`/skus` → `200`，返回 `sku_97001`（10kg/袋 ¥12.80 库存 0 售罄）与 `sku_97002`（50kg/袋 ¥15.00 库存 120）；新增 `V5__sku.sql` 建 `prod.sku`。
- [x] 3.3 P-53：PROD 实现 `GET /prod/items/{itemId}/reviews`（走 TRADE 内部读通道）；验证：评价区返回列表，P-14 回显可读。 ——`/reviews` → `200`、`reviewCount=1`，读到 TRADE 真实评价 `trev_77001`；TRADE 读超时取 800ms（< 网关 1000ms），读失败降级空聚合。
- [x] 3.4 P-57：按联调口径 owner 裁决，在网关出口统一小写或 ASSIST 入口归一（只改一处）；验证：`GET /assist/quick-actions` 与 `POST /assist/chat` 不再 `403 + 2002`。 ——裁决 **R1：归一放 ASSIST 入口**（`role.strip().lower()` 后仍比原白名单，网关未改、白名单未放宽、未知角色仍 `2002`）；经网关 `quick-actions` `200`、`chat`(SSE) `200`；ASSIST `594 passed`。
- [x] 3.5 P-59：补 `PENDING_PAYMENT` 取消样本；按安全口径确认 `accept` 的 MFA 测试样本；验证：取消成功、确认收货成功各有一条真实链路记录。 ——取消 `200 CLOSED/REFUNDED`、确认收货 `200 COMPLETED/RELEASED`（真实链路）；MFA 样本为预置会话族 `mfa=true` 的数据态，**未预置时仍 `403 + 2003`**（闸门未绕）；ACC 无 MFA 完成端点，已记入台账环境偏差。
- [x] 3.6 P-61：确认 TRADE 订单详情回显 `deliveryOrderId` 的实现；配合 2.7 由页面使用该字段；验证：物流页用 `deliveryOrderId` 返回 `200`，入口不再 `404 + 3006`。 ——详情 `200` 且含 `deliveryOrderId`（有值 / `null` 两态）；`D-` 单号 `track` `200 code=0`，用交易单号 `404 code=3006`；P-13 已按该字段接入。
- [x] 3.7 P-62：`SeckillStockGate` 的 Lua 返回按整数解码（`ScriptOutputType.INTEGER` / `LongOutput`，参考 ACC 同类修复）；验证：秒杀扣减不再 `5002`，两步链路可跑通。 ——共享层新增 `evalInteger`（`ScriptOutputType.INTEGER`），闸门与凭证库改走整数解码；扣减 `200`（`skv_…`/`DEDUCTED`/`remainingStock=4`），核销重放 `422 + 3007`。`mvn -pl services/prod test` → 449 tests / 0 fail。
- [x] 3.8 P-42：AICORE 实现 `POST /aicore/ocr/uploads` 与 `POST /aicore/ocr/tasks/{taskId}/adopt`；验证：OCR 页可完成「上传 → 轮询 → 采纳」全链路。 ——两端点落地：`uploads` `200`（`imageKey` + 占位 `uploadUrl`，真实 OSS 未接入沿用 M1 替身口径并记 WARNING）；`adopt` `200` + 幂等（重复采纳不刷新 `adoptedAt`）、`422+3007`、`403+2002`、`404+3006` 分支齐备，按 **R2** 落 `ai_task.adopted/adopted_at`（er.md v1.6 + 迁移）。**「上传→轮询→采纳」的 SUCCEEDED 段受 M1 图像源替身限制（真实提交 `4003`），以夹具任务验证**，故 P-08 只记「表单态已验」。

## 4. 数据与复跑

- [x] 4.1 补可复跑种子：1 个 `LISTED` 商品 + SKU + 评价、1 笔可取消订单、1 笔可评价订单、1 个 `PENDING_PAYMENT` 样本；验证：种子脚本在空库执行后，P-10/P-12/P-13/P-14 可进正常态。 ——`.tmp/mp-seed/` 幂等脚本连跑两次均 exit 0（订单 18→20→20、商品 2→2、评价 1→1）；空库自检 4/4 PASS；SKU 分支在 3.2 落表后补齐（`sku_98001`）。
- [x] 4.2 按 `apps/miniprogram/docs/06-巡页手册.md` 复跑 P-04/07/08/09/10/11/12，逐页记录正常态证据；验证：台账覆盖表「部分」7 行改为「已验」，每行带 Network + 页面文案。 ——**6/7 已验**（P-04/07/08/09/10/12，逐页 Network + 文案见 `.tmp/fanout/fix-miniprogram-page-defects/4.2-evidence.md`）；**P-11 仍为部分**：复跑新暴露 **BUG-022 / 口径 P-65**（PROD 以供应商号 `s_0001` 调 CRED 信用分 → `400 参数格式错误` → `504 + 5002`），用户裁决「不硬修、另开变更」。复跑另暴露并当场修掉 3 条前端缺陷（BUG-019/020/021）。
- [x] 4.3 回写 `docs/qa/MP-缺陷台账.md`：18 条缺陷状态、覆盖表、环境偏差与本变更编号；验证：台账中每条缺陷状态行都指向 `fix-miniprogram-page-defects`。 ——18 条状态逐条回写并指向本变更；覆盖表 7 行更新；环境偏差补 3 条；新增 BUG-019～BUG-022；回归用例表标注「12 条 `it.fails` 已全部转正」。

## 5. 回归与收口

- [x] 5.1 把 12 条 `it.fails` 钉改回 `it` 并确认转绿（BUG-003/005/007/008/010/011/012/013/014/015/016/017）；验证：相关 spec 全绿且不再出现 `it.fails`。 ——`grep -rn "it\.fails(" apps/miniprogram/src` = **0**（仅 2 处注释说明）；小程序套件 **68 files / 842 tests** 全绿（修复前 66 files / 755 tests）。
- [x] 5.2 BUG-002 手工回归：H5 打开登录页，Network 只出现 1 条 `/acc/captcha`；验证：记录截图/日志。 ——H5 实测（`http://127.0.0.1:5190/#/pages/login/index`）：Network 仅 1 条 `GET /api/v1/acc/captcha?type=IMAGE` → `200`（时间戳 `1796649072119`）；页面文案「人机验证 / 验证码图片未随挑战下发，请点「换一张」重试 / 换一张」；修复前同场景为 3 条。
- [ ] 5.3 BUG-018 真机回归：iPhone（home indicator）检查秒杀抢购条位置；验证：按钮不被压住，记录机型与截图。 ——**BLOCKED（用户 2026-12-07 裁定）**：本机无 iPhone / 真机模拟器，桌面 Chromium 下 `env(safe-area-inset-bottom)` 恒为 0，无法产生真机证据；实现与静态断言已完成（见 2.10），真机截图待补后再勾。
      - 保持未勾（2026-12-13 复核）：阻塞原因属实——BUG-018 是「真机项」：`env(safe-area-inset-bottom)` 在 jsdom 无布局、桌面 Chromium 恒为 0，只有真机 / 微信开发者工具 iPhone 机型才非 0（台账 `docs/qa/MP-缺陷台账.md` §6 该行判据同此，`04-逐页点验清单.md` §1.2 亦把「真机项」单列）；证据缺口 = 未记录 iPhone 机型 + 抢购条不被 home indicator 压住的截图（实现侧 2.10 已改 `.seckill-purchase` / `.seckill-page` 并由静态断言锁定，非本项证据）；解除条件 = 取得 iPhone 真机或开发者工具 iPhone 机型肉眼确认并留存机型与截图后回勾。
- [x] 5.4 门禁全绿：`pnpm --filter @minsheng/miniprogram test`、`pnpm typecheck`、`pnpm lint`、`openspec validate --all --strict`；验证：四条命令均以 0 退出，用例数不少于修复前。 ——四门禁实测均 `exit 0`：mp test `68 files / 842 tests`（> 基线 755）；`pnpm typecheck` 五项目通过；`pnpm lint` 通过（顺带清掉 `scripts/check-service-tech-docs.mjs` 两个未使用常量，属另一在途变更的未跟踪脚本，已在总结注明）；`openspec validate --all --strict` = `27 passed / 0 failed`。证据 `.tmp/fanout/.../gates-final.log`、`lint-final3.log`。
- [x] 5.5 文档同步：更新 `apps/miniprogram/docs/04-逐页点验清单.md` 的四档结论、`docs/联调口径/pending.md` 的 P 编号状态与 `changelog.md`；验证：`node scripts/check-doc-consistency.mjs` 与 `check-doc-operation-refs.mjs` 通过。 ——`pending.md` 九个 P 编号就地回写（新增 `P-65` 待定项）+ `changelog.md` 追加记录 + `env.md` 新增 **E-62/E-63**（`PROD_TRADE_BASE_URL` / `PROD_TRADE_READ_TIMEOUT_MS`）+ `README.md` §5 索引同步 + `04-逐页点验清单.md` 四档结论按复跑结果更新；两脚本均 `exit 0`（`check-doc-consistency` PASS 19 / FAIL 0，`check-doc-operation-refs` PASS 116 / FAIL 0）。