# 03-测试截图

由测试/人工放入。命名建议：`路径1-未登录点我的.png`、`路径2-登录后我的.png` 等。
未实测项按 PRD 34 design D8 如实标注，**不用旧截图冒充**。

## 当前文件与状态

| 文件 | 内容 | 状态 |
|---|---|---|
| `PRD34-3.2-AC04-断网双击首屏-W113.png` | 2026-12-18 21:20，W113 **单文件** H5 产物（`index.html` 577,772 字节、SHA-256 `0ee9b5fc…3998`）在**默认 Chrome 安全策略**下以 `file://` 打开、不可用代理模拟断网的登录首屏（430×932 DPR2；55,776 字节、SHA-256 `0635a172…b97f`）。同帧可见错误态「! 网络连接失败 请检查网络连接后重试 重新加载」 | **AC-04 口径 A 的通过证据（3.2 已勾选）**，依据验收官 #W114 独立复核「可签」；证据见 `docs/qa/prd34-3.2-offline-20261218b/INDEX.md` |
| `PRD34-3.3-W106-在线首屏.png` | 2026-12-18 17:55，W106 修复后 H5 产物经 5173 托管的在线首屏（网关 9 条请求：5 条非 OPTIONS + 4 条 OPTIONS 全 200、`CORS_FAILURES=0`） | 3.3 跨域链路的页面层记录。注意：该图为 **W106 的 48 文件产物**；最终单文件产物（W113）的在线不回退由 #W114 实测支撑（`OPTIONS=4` 全 200、`rejectedOptions=0`、`corsFailures=0`、`runtimeExceptions=0`），**未另存截图** |
| `inventory.md` | 机器生成的小程序「页面 × 交互项 × 接口」清单（PRD34 4.1，脚本 `scripts/extract-miniprogram-inventory.mjs`） | 已生成（233 行） |

本目录另有 `inventory-results.json`（走查结果记录）与本 `README.md`。目录内 PNG 共 54 张（2026-12-29 去重后）。

## 完整文件清单（54 张 PNG；按 PRD34 组号 / W140 序列排列）

| # | 文件 | 说明 | 来源/原文件名 |
|---:|---|---|---|
| 1 | `PRD34-3.2-AC04-断网双击首屏-W113.png` | 断网双击首屏（AC-04 口径 A 证据，W113 单文件产物） | 原名即此名（未改名） |
| 2 | `PRD34-3.3-W106-在线首屏.png` | 在线首屏（W106 48 文件产物，CORS 链路页面层记录） | 原名即此名（未改名） |
| 3 | `PRD34-4.2-01-登录成功-小程序.png` | 登录成功（小程序） | `PRD34-4.2-01-login-success-MP.png` |
| 4 | `PRD34-4.2-01-登录页-消费者-H5.png` | 登录页初始（消费者，H5） | `PRD34-4.2-01-login-consumer-H5.png` |
| 5 | `PRD34-4.2-01-登录页-小程序.png` | 登录页初始（小程序） | `PRD34-4.2-01-login-MP.png` |
| 6 | `PRD34-4.2-02-首页-小程序.png` | 首页（小程序） | `PRD34-4.2-02-home-MP.png` |
| 7 | `PRD34-4.2-02-首页-H5.png` | 首页（H5） | `PRD34-4.2-02-home-H5.png` |
| 8 | `PRD34-4.2-03-一店一档-小程序.png` | 一店一档（小程序） | `PRD34-4.2-03-shop-profile-MP.png` |
| 9 | `PRD34-4.2-03-一店一档-H5.png` | 一店一档（H5） | `PRD34-4.2-03-shop-profile-H5.png` |
| 10 | `PRD34-4.2-03-找好店-小程序.png` | 找好店（小程序） | `PRD34-4.2-03-shops-list-MP.png` |
| 11 | `PRD34-4.2-03-找好店-H5.png` | 找好店（H5） | `PRD34-4.2-03-shops-list-H5.png` |
| 12 | `PRD34-4.2-04-商品详情-小程序.png` | 商品详情（小程序） | `PRD34-4.2-04-item-detail-MP.png` |
| 13 | `PRD34-4.2-04-商品详情-H5.png` | 商品详情（H5） | `PRD34-4.2-04-item-detail-H5.png` |
| 14 | `PRD34-4.2-04-下单成功-小程序.png` | 下单成功（小程序） | `PRD34-4.2-04-order-created-MP.png` |
| 15 | `PRD34-4.2-04-下单成功-H5.png` | 下单成功（H5） | `PRD34-4.2-04-order-created-H5.png` |
| 16 | `PRD34-4.2-04-下单确认-空-小程序.png` | 下单确认页空态（小程序） | `PRD34-4.2-04-order-confirm-empty-MP.png` |
| 17 | `PRD34-4.2-04-下单确认-空-H5.png` | 下单确认页空态（H5） | `PRD34-4.2-04-order-confirm-empty-H5.png` |
| 18 | `PRD34-4.2-04-下单确认-已填-小程序.png` | 下单确认页已填写（小程序） | `PRD34-4.2-04-order-confirm-filled-MP.png` |
| 19 | `PRD34-4.2-04-下单确认-已填-H5.png` | 下单确认页已填写（H5） | `PRD34-4.2-04-order-confirm-filled-H5.png` |
| 20 | `PRD34-4.2-04-支付成功-小程序.png` | 支付成功（小程序） | `PRD34-4.2-04-order-paid-MP.png` |
| 21 | `PRD34-4.2-04-支付成功-H5.png` | 支付成功（H5） | `PRD34-4.2-04-order-paid-H5.png` |
| 22 | `PRD34-4.2-05-订单列表-小程序.png` | 订单列表（小程序） | `PRD34-4.2-05-orders-list-MP.png` |
| 23 | `PRD34-4.2-05-订单列表-H5.png` | 订单列表（H5） | `PRD34-4.2-05-orders-list-H5.png` |
| 24 | `PRD34-4.2-05-订单详情-托管-小程序.png` | 订单详情托管状态（小程序） | `PRD34-4.2-05-order-detail-escrow-MP.png` |
| 25 | `PRD34-4.2-05-订单详情-小程序.png` | 订单详情（小程序） | `PRD34-4.2-05-order-detail-MP.png` |
| 26 | `PRD34-4.2-05-订单详情-H5.png` | 订单详情（H5） | `PRD34-4.2-05-order-detail-H5.png` |
| 27 | `PRD34-4.2-05-红黑榜-小程序.png` | 红黑榜（小程序） | `PRD34-4.2-05-rankings-MP.png` |
| 28 | `PRD34-4.2-05-红黑榜-H5.png` | 红黑榜（H5） | `PRD34-4.2-05-rankings-H5.png` |
| 29 | `PRD34-4.2-06-我的-小程序.png` | 我的（小程序） | `PRD34-4.2-06-mine-MP.png` |
| 30 | `PRD34-4.2-06-我的-H5.png` | 我的（H5） | `PRD34-4.2-06-mine-H5.png` |
| 31 | `PRD34-4.2-07-助手欢迎-小程序.png` | 助手欢迎态（小程序） | `PRD34-4.2-07-assistant-welcome-MP.png` |
| 32 | `PRD34-4.2-07-助手欢迎-H5.png` | 助手欢迎态（H5） | `PRD34-4.2-07-assistant-welcome-H5.png` |
| 33 | `PRD34-4.2-07-助手回复-小程序.png` | 助手回复（小程序） | `PRD34-4.2-07-assistant-reply-MP.png` |
| 34 | `PRD34-4.2-07-助手回复-H5.png` | 助手回复（H5） | `PRD34-4.2-07-assistant-reply-H5.png` |
| 35 | `PRD34-4.2-08-商家中心-小程序.png` | 商家中心（小程序） | `PRD34-4.2-08-merchant-mine-MP.png` |
| 36 | `PRD34-4.2-08-商家中心-H5.png` | 商家中心（H5） | `PRD34-4.2-08-merchant-mine-H5.png` |
| 37 | `PRD34-4.2-08-证照上传-初始-小程序.png` | 证照上传页初始态（小程序） | `PRD34-4.2-08-ocr-upload-idle-MP.png` |
| 38 | `PRD34-4.2-08-证照上传-初始-H5.png` | 证照上传页初始态（H5） | `PRD34-4.2-08-ocr-upload-idle-H5.png` |
| 39 | `PRD34-4.2-08-证照识别-初始-小程序.png` | 证照识别页初始态（小程序） | `PRD34-4.2-08-ocr-idle-MP.png` |
| 40 | `PRD34-4.2-08-证照识别-提交结果-H5.png` | 证照识别提交结果（H5） | `PRD34-4.2-08-ocr-submit-result-H5.png` |
| 41 | `PRD34-4.2-08-证照识别-已选图-小程序.png` | 证照识别页已选图（小程序） | `PRD34-4.2-08-ocr-after-pick-MP.png` |
| 42 | `W140-验证码-小程序-01-登录页初始.png` | 登录页初始态（小程序） | `W140-CAPTCHA-MP-01-login-idle.png` |
| 43 | `W140-验证码-小程序-03-换图后登录页.png` | 换图后登录页（小程序） | `W140-CAPTCHA-MP-03-login-refreshed.png` |
| 44 | `W140-验证码-小程序-05-已填写登录页.png` | 已填写登录页（小程序） | `W140-CAPTCHA-MP-05-login-filled.png` |
| 45 | `W140-验证码-小程序-07-登录成功.png` | 登录成功（小程序） | `W140-CAPTCHA-MP-07-login-success.png` |
| 46 | `W140-验证码-小程序-W138入口-01-登录页初始.png` | 登录页初始态（小程序，经 W138 入口） | `W140-CAPTCHA-MP-W138ENTRY-01-login-idle.png` |
| 47 | `W140-验证码-小程序-W138入口-03-换图后登录页.png` | 换图后登录页（小程序，经 W138 入口） | `W140-CAPTCHA-MP-W138ENTRY-03-login-refreshed.png` |
| 48 | `W140-验证码-小程序-W138入口-05-已填写登录页.png` | 已填写登录页（小程序，经 W138 入口） | `W140-CAPTCHA-MP-W138ENTRY-05-login-filled.png` |
| 49 | `W140-验证码-小程序-W138入口-07-登录成功.png` | 登录成功（小程序，经 W138 入口） | `W140-CAPTCHA-MP-W138ENTRY-07-login-success.png` |
| 50 | `W140-验证码-H5-01-登录页初始.png` | 登录页初始态（H5） | `W140-CAPTCHA-H5-01-login-idle.png` |
| 51 | `W140-验证码-H5-02-换图前验证码特写.png` | 换图前验证码特写（H5） | `W140-CAPTCHA-H5-02-captcha-before-zoom.png` |
| 52 | `W140-验证码-H5-03-换图后登录页.png` | 换图后登录页（H5） | `W140-CAPTCHA-H5-03-login-refreshed.png` |
| 53 | `W140-验证码-H5-05-已填写登录页.png` | 已填写登录页（H5） | `W140-CAPTCHA-H5-05-login-filled.png` |
| 54 | `W140-验证码-H5-07-登录成功.png` | 登录成功（H5） | `W140-CAPTCHA-H5-07-login-success.png` |

## 改名与去重记录（2026-12-29）

按用户 2026-12-29 要求「在测试截屏那里尽可能使用中文命名，然后把重复的删掉」执行：**只改文件名、不改 PNG 字节**；重复文件先记 SHA-256 再删除；已基本中文的 2 张（`PRD34-3.2-AC04-断网双击首屏-W113.png`、`PRD34-3.3-W106-在线首屏.png`）保持不动。改名/删除前后逐张比对 SHA-256，54 张改名后 SHA-256 与改名前一致；改名目标在改名时均不存在，无同名冲突。

### 旧名 → 新名对照（52 张）

| 旧文件名 | 新文件名 |
|---|---|
| `PRD34-4.2-01-login-consumer-H5.png` | `PRD34-4.2-01-登录页-消费者-H5.png` |
| `PRD34-4.2-01-login-MP.png` | `PRD34-4.2-01-登录页-小程序.png` |
| `PRD34-4.2-01-login-success-MP.png` | `PRD34-4.2-01-登录成功-小程序.png` |
| `PRD34-4.2-02-home-H5.png` | `PRD34-4.2-02-首页-H5.png` |
| `PRD34-4.2-02-home-MP.png` | `PRD34-4.2-02-首页-小程序.png` |
| `PRD34-4.2-03-shop-profile-H5.png` | `PRD34-4.2-03-一店一档-H5.png` |
| `PRD34-4.2-03-shop-profile-MP.png` | `PRD34-4.2-03-一店一档-小程序.png` |
| `PRD34-4.2-03-shops-list-H5.png` | `PRD34-4.2-03-找好店-H5.png` |
| `PRD34-4.2-03-shops-list-MP.png` | `PRD34-4.2-03-找好店-小程序.png` |
| `PRD34-4.2-04-item-detail-H5.png` | `PRD34-4.2-04-商品详情-H5.png` |
| `PRD34-4.2-04-item-detail-MP.png` | `PRD34-4.2-04-商品详情-小程序.png` |
| `PRD34-4.2-04-order-confirm-empty-H5.png` | `PRD34-4.2-04-下单确认-空-H5.png` |
| `PRD34-4.2-04-order-confirm-empty-MP.png` | `PRD34-4.2-04-下单确认-空-小程序.png` |
| `PRD34-4.2-04-order-confirm-filled-H5.png` | `PRD34-4.2-04-下单确认-已填-H5.png` |
| `PRD34-4.2-04-order-confirm-filled-MP.png` | `PRD34-4.2-04-下单确认-已填-小程序.png` |
| `PRD34-4.2-04-order-created-H5.png` | `PRD34-4.2-04-下单成功-H5.png` |
| `PRD34-4.2-04-order-created-MP.png` | `PRD34-4.2-04-下单成功-小程序.png` |
| `PRD34-4.2-04-order-paid-H5.png` | `PRD34-4.2-04-支付成功-H5.png` |
| `PRD34-4.2-04-order-paid-MP.png` | `PRD34-4.2-04-支付成功-小程序.png` |
| `PRD34-4.2-05-order-detail-escrow-MP.png` | `PRD34-4.2-05-订单详情-托管-小程序.png` |
| `PRD34-4.2-05-order-detail-H5.png` | `PRD34-4.2-05-订单详情-H5.png` |
| `PRD34-4.2-05-order-detail-MP.png` | `PRD34-4.2-05-订单详情-小程序.png` |
| `PRD34-4.2-05-orders-list-H5.png` | `PRD34-4.2-05-订单列表-H5.png` |
| `PRD34-4.2-05-orders-list-MP.png` | `PRD34-4.2-05-订单列表-小程序.png` |
| `PRD34-4.2-05-rankings-H5.png` | `PRD34-4.2-05-红黑榜-H5.png` |
| `PRD34-4.2-05-rankings-MP.png` | `PRD34-4.2-05-红黑榜-小程序.png` |
| `PRD34-4.2-06-mine-H5.png` | `PRD34-4.2-06-我的-H5.png` |
| `PRD34-4.2-06-mine-MP.png` | `PRD34-4.2-06-我的-小程序.png` |
| `PRD34-4.2-07-assistant-reply-H5.png` | `PRD34-4.2-07-助手回复-H5.png` |
| `PRD34-4.2-07-assistant-reply-MP.png` | `PRD34-4.2-07-助手回复-小程序.png` |
| `PRD34-4.2-07-assistant-welcome-H5.png` | `PRD34-4.2-07-助手欢迎-H5.png` |
| `PRD34-4.2-07-assistant-welcome-MP.png` | `PRD34-4.2-07-助手欢迎-小程序.png` |
| `PRD34-4.2-08-merchant-mine-H5.png` | `PRD34-4.2-08-商家中心-H5.png` |
| `PRD34-4.2-08-merchant-mine-MP.png` | `PRD34-4.2-08-商家中心-小程序.png` |
| `PRD34-4.2-08-ocr-after-pick-MP.png` | `PRD34-4.2-08-证照识别-已选图-小程序.png` |
| `PRD34-4.2-08-ocr-idle-MP.png` | `PRD34-4.2-08-证照识别-初始-小程序.png` |
| `PRD34-4.2-08-ocr-submit-result-H5.png` | `PRD34-4.2-08-证照识别-提交结果-H5.png` |
| `PRD34-4.2-08-ocr-upload-idle-H5.png` | `PRD34-4.2-08-证照上传-初始-H5.png` |
| `PRD34-4.2-08-ocr-upload-idle-MP.png` | `PRD34-4.2-08-证照上传-初始-小程序.png` |
| `W140-CAPTCHA-H5-01-login-idle.png` | `W140-验证码-H5-01-登录页初始.png` |
| `W140-CAPTCHA-H5-02-captcha-before-zoom.png` | `W140-验证码-H5-02-换图前验证码特写.png` |
| `W140-CAPTCHA-H5-03-login-refreshed.png` | `W140-验证码-H5-03-换图后登录页.png` |
| `W140-CAPTCHA-H5-05-login-filled.png` | `W140-验证码-H5-05-已填写登录页.png` |
| `W140-CAPTCHA-H5-07-login-success.png` | `W140-验证码-H5-07-登录成功.png` |
| `W140-CAPTCHA-MP-01-login-idle.png` | `W140-验证码-小程序-01-登录页初始.png` |
| `W140-CAPTCHA-MP-03-login-refreshed.png` | `W140-验证码-小程序-03-换图后登录页.png` |
| `W140-CAPTCHA-MP-05-login-filled.png` | `W140-验证码-小程序-05-已填写登录页.png` |
| `W140-CAPTCHA-MP-07-login-success.png` | `W140-验证码-小程序-07-登录成功.png` |
| `W140-CAPTCHA-MP-W138ENTRY-01-login-idle.png` | `W140-验证码-小程序-W138入口-01-登录页初始.png` |
| `W140-CAPTCHA-MP-W138ENTRY-03-login-refreshed.png` | `W140-验证码-小程序-W138入口-03-换图后登录页.png` |
| `W140-CAPTCHA-MP-W138ENTRY-05-login-filled.png` | `W140-验证码-小程序-W138入口-05-已填写登录页.png` |
| `W140-CAPTCHA-MP-W138ENTRY-07-login-success.png` | `W140-验证码-小程序-W138入口-07-登录成功.png` |

### 删除的 3 个重复文件

| 删除的旧文件名 | SHA-256 | 字节数 | 保留的新文件名（SHA-256 相同） |
|---|---|---:|---|
| `PRD34-4.2-08-ocr-after-upload-H5.png` | `6ab564ae6606000df1eeb39c95aec9cccb3ee1b21414456e9cadefb37c112762` | 84,942 | `PRD34-4.2-08-证照识别-提交结果-H5.png` |
| `W140-CAPTCHA-H5-04-captcha-after-zoom.png` | `e6ab005038aa78c72598ace40963283dd537332b83fb90fc643ae3d479002a2d` | 12,018 | `W140-验证码-H5-02-换图前验证码特写.png` |
| `W140-CAPTCHA-H5-06-captcha-filled-zoom.png` | `e6ab005038aa78c72598ace40963283dd537332b83fb90fc643ae3d479002a2d` | 12,018 | `W140-验证码-H5-02-换图前验证码特写.png` |

- `PRD34-4.2-08-ocr-after-upload-H5.png` 与 `PRD34-4.2-08-ocr-submit-result-H5.png` 字节完全相同，保留后者并改名为 `PRD34-4.2-08-证照识别-提交结果-H5.png`（合并后仅 1 张）。
- `W140-CAPTCHA-H5-04-captcha-after-zoom.png`、`W140-CAPTCHA-H5-06-captcha-filled-zoom.png` 与 `W140-CAPTCHA-H5-02-captcha-before-zoom.png` 字节完全相同，保留 02 并改名为 `W140-验证码-H5-02-换图前验证码特写.png`（合并后仅 1 张）。
- 历史取证记录 `docs/qa/` 仍按抓取时的原文件名引用（未改写历史）；需要定位文件时按上表旧名 → 新名对照，或按 SHA-256 对照。`inventory.md` / `inventory-results.json` 未改动。

## 3.2 的判据与口径

- 口径依据：PRD `docs/requirements/34-交付打包与压测可视化需求.md` §6.1「AC-04 口径澄清」（用户 2026-12-18 19:14 回复「A」）。
- 五条判据同时成立：①静态资源全成功且 404=0；②无被拒预检；③无 CORS 失败；④无未捕获运行时异常；⑤错误态与重试入口可见、不白屏。
- 单文件产物**已内联全部资源**，故判据①的实测表述是「**无外部静态子资源**（`staticTotal=0`、`staticRequestUrls=[]`）+ **文档请求 1 条 status 200** + 404=0」，**不是「12/12 全 200」**（后者属 48 文件版本口径，不可混比）。
- 断网下 8 条业务/预检请求全部 `net::ERR_PROXY_CONNECTION_FAILED`、`successfulBusinessResponses=0` 属预期，不计缺陷。
- 动态路由另做 5 条探针（home / shops / shop detail / rankings / mine），逐条无白屏、无 404、无异常、无 CORS 失败，`file://` 资源请求 0。
- 证据目录：`docs/qa/prd34-3.2-offline-20261218b/`（13 个文件：`INDEX.md`、离线/在线 JSON 与日志、PNG、`offline-check.mjs`、构建与复制一致性日志）。

## 撤下记录

- `PRD34-3.2-H5断网首屏.png`（W101，2026-12-18 16:04，104,642 字节）**已撤下**：其产物早于 W103（H5 运行时注册）与 W106（跳转拒绝捕获/去重）的重建，不代表最终产物。文件存档于 `.tmp/void-20261218/`（不随包交付）。
- `PRD34-3.2-W106-断网复测-待AC04口径.png`（W106，2026-12-18 17:55，55,776 字节）**已撤下**：产物为 48 文件版本，已被 W113 单文件产物替代；文件名中的「待AC04口径」也已过期（口径 19:14 定为 A）。文件存档于 `.tmp/void-20261218/`。

## 限制

- 本包内截图为**留存证据**，未做人工目视核对（本团队在册模型均不接受图像输入，不写「截图已核对」）；判定依据是脚本输出的 JSON 断言与文本计数。
- 断网验证为 Headless Chrome + 不可用代理（`127.0.0.1:9`）的自动化**等价验证**，**不是人工拔网线双击**，也不是真机；全程未使用 `--allow-file-access-from-files`、`--disable-web-security`、`--user-data-dir`。
- 本图与作废目录中的 W106 图、以及 `docs/qa/prd34-3.2-offline-20261218/`（superseded）里的 1924 图**字节完全相同**（同 sha `0635a172…b97f`）。这是 Chrome 同视口 PNG 编码确定性所致，验收官 #W114 以 mtime（=运行瞬间 21:20:28）与「PNG 内无时间戳块」两项旁证判为同一画面重拍；**仅凭字节无法区分重拍与复制**，故不据此宣称任何额外结论。
