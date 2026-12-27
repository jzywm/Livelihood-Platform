# W138 · PRD34 4.2 八条主线逐条走查 — 证据索引

- 任务：W138（总经理派单，接产品经理 W137）
- 执行：软件公司-测试工程师
- 走查日期：2026-12-20（UTC 05:02:49–06:16:31；本地 13:02–14:16）
- 范围：H5 `http://127.0.0.1:5173/` 与微信开发者工具工程 `apps/miniprogram/dist/build/mp-weixin`
- 代码基线：`HEAD 97898e3847866a02b0d3211f9ff63089e9fba41f`（走查前后未变）
- 证据目录：`docs/qa/prd34-4.2-eight-mainlines-20261220/`
- **总判定：7 条通过 / 1 条阻断（08 商户 OCR）**；两端主线结论一致。
- **4.2 保持 `[ ]`，本单未自勾。**

> 本报告只覆盖开发者工具 + automator 与 H5 的走查口径；不主张真机、稳定、性能、NFR、容量或真实云通道已验证。所有截图均**未经目视核对**，结论来自 DOM/页面文本与 Network 捕获，不来自看图。

## 0. 八条主线总判定

| 主线 | H5 | 微信开发者工具 | 结论 |
|---|---|---|---|
| 01 登录 | 通过 | 通过 | 消费者 `13800001111` 登录成功；H5 8 条请求（7 条 200、1 条导航前 captcha 无状态），MP 6 条均 200 |
| 02 首页 | 通过 | 通过 | 两端推荐卡各 10 张；请求各 3 条均 200 |
| 03 一店一档 | 通过 | 通过 | 店铺列表 8 条、`m_2001` 档案与价目表；两端各 3 条均 200 |
| 04 下单 | 通过（已知口径 P-33） | 通过（已知口径 P-33） | 真实下单、托管冻结、模拟支付；商品级下单无 `skuId`，服务端按起售价 ¥12.80 成单 |
| 05 订单与红黑榜 | 通过 | 通过 | 订单列表 1 张卡；详情 `deliveryOrderId:null`；红榜「共 5 条」；未发货 |
| 06 我的 | 通过（本次流水 0） | 通过（本次流水 0） | 消费者信用分 85；钱包 summary/flows 均为 0；无商户入口 |
| 07 AI 助手对话+推荐卡 | 通过（差异 D-1） | 通过（差异 D-1） | `/assist/chat` 200，服务端 5 个候选 + 1 个动作；两端 UI 均未渲染对话内推荐卡 |
| 08 商户 OCR 上传+识别结果 | **阻断** | **阻断** | `/aicore/ocr/uploads` 200，但 OSS 直传 DNS 失败；**`/aicore/ocr` 0 次**；无识别结果 |

**合计：7 通过 / 1 阻断。** 08 不能写「通过」，`4.2` 不能勾选。

## 1. 环境与边界

- 后端 9 个服务在 before/after 中 PID 与启动时间全部一致，详见 `env-compare.txt`：acc 8812、gateway 11220、cred 6700、prod 14120、profile 8520、aicore 4072、assist 8760、trade 11608、delivery 11852。
- gateway 8 条路由 `ready=true`，timeout 为 acc 1000 / assist 5000 / aicore 5000 / cred 1000 / delivery 1000 / prod 1000 / trade 3000 / profile 1000；5173 静态站在 before/after 均返回 200。
- H5 交付副本 `成果/06-启动包/h5/index.html` 577,772B，sha256 `0ee9b5fc88431e0c7092c471d5e9059d068af0660d92e02ed5767fda3c973998`；5173 的 node 进程 PID 1436（启动 11:56:45），本单未重启、未覆盖。
- 本单未启动/停止/修改任何后端、数据库、配置或源码；未 git commit；只启动并在结束时关闭了微信开发者工具。
- 9420/18888：`env-before.json` 无监听；`w138-devtools-during.json` 有监听（9420 PID 8308、18888 PID 11788）；`env-after.json` 与 `w138-devtools-after.json` 均为无监听。
- DevTools 启动：`devtools-auto.log` 中 `cli.bat auto` 输出 `√ auto`、`AUTO_EXIT=0`（13:28:33 调用因工具层挂起，13:42:01 重试成功）。关闭：`devtools-quit.log` 中 `cli.bat quit` 输出 `√ quit`、`EXIT=0`。
- H5 使用 CDP Network + DOM 捕获（等价于 Network 面板）；MP 使用 `miniprogram-automator` 的 request 事件 + 页面文本捕获（等价于自动抓包）。不是直接 curl 顶部替走查。

## 2. 八组证据目录

| 组 | 目录 | 主要证据 |
|---|---|---|
| 01 登录 | `01-login/` | `requests-H5.json`、`requests-MP.json`、登录 DOM、H5 8 条/MP 6 条 |
| 02 首页 | `02-home/` | 两端请求、DOM、推荐卡计数 |
| 03 一店一档 | `03-shop-profile/` | 两端请求、店铺列表/档案 DOM |
| 04 下单 | `04-order/` | 两端请求、确认页/下单/支付 DOM、MP `flow-meta-MP.json` |
| 05 订单与红黑榜 | `05-orders-rankings/` | 两端请求、订单详情/红黑榜 DOM |
| 06 我的 | `06-mine/` | 两端请求、信用分/钱包 DOM |
| 07 AI 助手 | `07-assistant/` | 两端请求、DOM、两端请求摘要 |
| 08 商户 OCR | `08-merchant-ocr/` | 两端请求、`mp-ocr.json`、`h5-ocr.json`、`aicore-mock-check.txt`、原生选图日志 |

### 01 登录

- H5 共 8 条：7 条 200，1 条为导航前 captcha（无状态、无 failed）。消费者 `13800001111` 登录后进入首页。
- MP 共 6 条，均 200；日志 `login ok 13800001111 ttl=898 reqs=6`。
- `mp-walk.json` 中 token 内存 TTL 900s、storage 剩余 898s；H5 localStorage 出现 session 的 access/refresh 过期时间键，但**未提取具体 TTL 数值**。
- 截图 3 张（H5 1、MP 2）。

### 02 首页

- H5 3 条均 200，推荐卡 10 张；MP 3 条均 200，DOM 清点推荐商品 10 个。
- 截图 2 张（H5 1、MP 1）。

### 03 一店一档

- 店铺 top IDs：`m_2007,m_2001,m_2004,m_2002,m_2005,m_2006,m_2008,m_2003`。
- `m_2001` 为演示·安康面馆，信用分 92.5，执照 `DEMO-LIC-2026-****`，有效期至 2028-12-31，投诉率 50.00%，好评率 98.00%。
- H5 与 MP 各 3 条均 200；截图 4 张（H5 2、MP 2）。

### 04 下单

- H5 11 条均 200。商品 `item_9001` 演示·有机小米；确认页显示规格 `50kg/袋`、单价 `¥15.00`；订单号 `O-128002603958145024`；托管单号 `esc_128002603958145025`；下单响应 `escrowStatus:FROZEN`；金额 ¥12.80、费率 1.00%、卖方货款 ¥12.67、服务费 ¥0.13、`split.status:PENDING`。支付结果为「模拟支付成功：2026-12-20 13:16（simulated=true，无真实资金流转）」。
- MP 10 条均 200。订单号 `O-128015142347608064`；托管单号 `esc_128015142347608065`；`flow-meta-MP.json` 记录所选规格 `50kg/袋 ¥15.00 库存 120 可售`；金额同样为 ¥12.80 / 卖方货款 ¥12.67 / 服务费 ¥0.13；支付结果为「模拟支付成功：2026-12-20 14:06（simulated=true，无真实资金流转）」。
- **已知口径 P-33（不是缺陷、不返工）**：H5 与 MP 的确认页都展示所选 `50kg/袋 ¥15.00`，但 `POST /trade/orders` 请求体只有 `{itemId, qty, receiverName, receiverPhone, receiverAddress}`，**无 `skuId`**；服务端按商品起售价 ¥12.80 成单。依据 `docs/联调口径/pending.md` 的 P-33（「下单是商品级、按起售价成交；不扣库存；不补 skuId」），以及 `apps/miniprogram/src/pages/order/confirm-data.ts:66`、`confirm-params.ts:9`；确认页也提示「订单金额：下单后以服务端订单金额为准」。两端一致。**付款页/详情页显示的服务端金额与订单详情一致。**
- 截图 10 张（H5 5、MP 5）。

### 05 订单与红黑榜

- H5 6 条均 200：订单卡 1 张、`hasNewOrderInList:true`；详情中 `deliveryOrderId:null`、`shippedAt:null`；时间轴 `PENDING_PAYMENT→PAID`；托管状态「冻结中」、分账状态「待分账」。
- MP 05 组 4 条均 200；多一张 `PRD34-4.2-05-order-detail-escrow-MP.png`。
- 红榜 H5 显示「共 5 条」（m_2005 86 / m_2004 90.5 / m_2002 88 / m_2007 94 / m_2001 92.5）；MP DOM 同样为「共 5 条」。
- **本次未发货、未生成配送单**，原因是本次流程未执行发货，不是接口失败；因此 `deliveryOrderId:null`。
- 截图 7 张（H5 3、MP 4）。

### 06 我的

- 消费者信用分 85（H5 与 MP 一致）。
- H5 钱包 `summary` 返回 `totalIn:"0", totalOut:"0", byType:[]`；`flows` 返回 `list:[], total:0`；MP 同样为 0/空。两端请求各 6/3 条均 200。
- H5 `hasMerchantEntry:false`（消费者没有商户入口）。
- 截图 2 张（H5 1、MP 1）。

### 07 AI 助手对话+推荐卡

- H5 7 条、MP 5 条，均 200。
- 聊天：H5 消息 `msg_676be5639cf040a9812c00fea6e1bed2`、会话 `sess_737a601e77f44a0ca80c53e22bfc7b11`；MP 消息 `msg_04e43a86a30d45ca8c436c91f2a4046f`、会话 `sess_56b139812c284946be7eb80a7eaa83e3`。
- chat 响应 `data.recommendations` 有 5 个候选，`data.actions` 有 1 条：`{"type":"RECOMMEND","title":"为您找到符合条件的推荐，可在页面查看详情"}`。
- **差异 D-1**：两端 UI 均未渲染对话内推荐卡（H5 `recommendCards=0`；MP `recommendCardCount=0`，`actionLabelCount=1`）。服务端 `build_actions` 为 title-only，`ChatAction` 无 `params` 上下文载体，端侧按「无上下文不额外请求」执行，`POST /assist/recommend` 不由该聊天动作触发。首页推荐卡两端各 10 张正常展示。
- **`/assist/recommend` 的正确口径**：由首页加载触发；07 组捕获的该请求是**进入助手前的首页加载**产生的（H5 `recommendTotal` 分组为 `01-login,02-home,07-assistant`；MP `assistant-welcome` 页 notes 亦作同样说明）。**不是**「助手欢迎页触发」，也**不是**「聊天动作触发」。
- 源码依据：`apps/miniprogram/src/pages/assistant/action-frame.ts:33`、`assistant/index.vue:162`、`home/home-data.ts:140/262`；会话/消息 ID 见 `h5-walk.json`、`mp-walk.json`。
- 截图 4 张（H5 2、MP 2）。

### 08 商户 OCR 上传+识别结果（阻断）

- 商户 `13800002222` 登录成功；H5 与 MP 的 `mine` 页均有「证照上传」入口。
- H5 共 15 条：12 条 200、1 条 captcha 无状态、OSS POST/OPTIONS 各 1 条 `net::ERR_NAME_NOT_RESOLVED`。`/aicore/ocr/uploads` 为 200；页面显示「证照图片上传失败，请检查网络后重试（提交已禁用）」；`/aicore/ocr` **0 次**。
- MP 主流程 12 条均 200；选图脚本另有 1 次 uploads 200、1 次 OSS 失败。`mp-ocr.json` 为 `requestsCount=2`、`uploads` 长度 2、`uploadAttempts` 长度 1、`ocrCalls=0`；`uploads` 的 2 条是同一请求被记录了两次。错误为 `uploadFile:fail Error: getaddrinfo ENOTFOUND oss.example.com`；`/aicore/ocr` **0 次**；无识别结果。
- 根因证据：`oss.example.com` 两端均无法解析；aicore 实例 PID 4072（监听子进程 PID 1380）/8083，日志第 1047 行启动、第 1052 行 `env=dev 使用 mock 通道`、第 1054 行 `InMemoryImageSource` 空注册表告警、第 1055 行 `provider=mock、ocr 通道=已装配、图像源=InMemoryImageSource（注册表为空，真实提交会在取图处 4003）`。`aicore-mock-check.txt` 中 `/health` 返回 `{"status":"ok"}`。
- 结论：**阻断**。不得写「OCR 通过」或「真实云通道已验证」；`/aicore/ocr/uploads` 成功只证明上传 URL 申请成功，不代表 OSS 直传或识别成功。
- 截图 8 张（H5 3、MP 5）。

## 3. 硬性请求证据与行号

行号按证据文件原样、1-based。H5/MP JSON 为格式化记录。

| 证据 | H5 | 微信开发者工具 |
|---|---|---|
| AI `POST /assist/chat` | `07-assistant/requests-H5.json` 第 **119** 行（200）；OPTIONS 第 **144** 行 | `07-assistant/requests-MP.json` 第 **442** 行（200） |
| AI `POST /assist/recommend` | `07-assistant/requests-H5.json` 第 **51** 行（200） | `07-assistant/requests-MP.json` 第 **118** 行（200） |
| chat 响应 | 5 个 `recommendations`、1 个 `actions`；H5 UI `recommendCards=0` | 5 个 `recommendations`、1 个 `actions`；`assistant-reply` 页 `extra.recommendCardCount=0`、`actionLabelCount=1` |
| OCR `POST /aicore/ocr/uploads` | `08-merchant-ocr/requests-H5.json` 第 **251** 行（200） | `08-merchant-ocr/mp-ocr.json` 第 **34/76** 行（同一请求重复记录，200） |
| OCR OSS 直传 | `08-merchant-ocr/requests-H5.json` 第 **274**（POST）、**290**（OPTIONS）行，均 `net::ERR_NAME_NOT_RESOLVED` | `08-merchant-ocr/mp-ocr.json` OSS URL 第 **56/98/116** 行、失败第 **64/106/124** 行 |
| `POST /aicore/ocr`（非 uploads） | 0 次 | 0 次；`ocrCalls` 第 **111** 行，空数组 |
| aicore mock | `.tmp/handover-launch/logs/aicore.log` 第 **1052**、**1055** 行；第 **1054** 行图像源告警 | 同左 |

- `/aicore/ocr` 统计采用精确匹配 `/aicore/ocr"`，不把 `/aicore/ocr/uploads` 计入；两端均为 0。
- `07-assistant/requests-MP.json` 的 `assistant-welcome` 页 notes 明确写明：「从首页入口进入 AI 助手；首页加载阶段触发 POST /assist/recommend，随后助手页 GET /assist/quick-actions」。
- `08-merchant-ocr/ocr-requests-summary-H5.txt`、`...-MP.txt` 记录了 H5/MP 的原始计数、行号与重复计数口径。

## 4. 真实流程数据来源

| 数据 | H5 | 微信开发者工具 | 证据位置 |
|---|---|---|---|
| 订单 | `O-128002603958145024` | `O-128015142347608064` | H5 `04-order/requests-H5.json`：`POST /trade/orders` 第 120 行、`POST .../pay` 第 208 行；MP 第 357、451 行 |
| 托管 | `esc_128002603958145025`，`FROZEN`，¥12.80 | `esc_128015142347608065`，¥12.80 | H5 `05-orders-rankings/requests-H5.json` 第 71 行详情响应（`deliveryOrderId:null` 在第 88 行）、第 94/117 行 events；MP 第 92 行详情、第 141 行 events |
| 事件/时间轴 | `PENDING_PAYMENT→PAID` | 同左 | 订单详情 events 与页面文本 |
| 配送单 | 无；`deliveryOrderId:null`、`shippedAt:null` | 无；本次未发货 | 同上；这是流程未执行发货，不是接口失败 |
| 钱包流水 | `totalIn:0 / totalOut:0 / flows:[]` | 同左 | H5 `06-mine/requests-H5.json` summary 第 28 行、flows 第 51 行；MP 第 64/87 行 |

- **钱包流水如何产生**：本次走查（真实下单 → 模拟支付 → 托管冻结）**没有产生钱包流水**；`GET /acc/wallet/summary` 返回累计入账/出账均为 0，`GET /acc/wallet/flows` 返回空列表，页面显示「2026-12 没有流水」；未手工写库、改表、补种子。即本次观察到的产生结果为 0 条，原因未在本单从代码层定位，列为走查观察项而非通过性结论。
- 订单与托管金额均来自真实流程；没有手工写库或伪造业务数据。

## 5. 两端差异、阻断与已知限制

### 5.1 缺陷/阻断/差异清单

1. **阻断（08，两端）**：`/aicore/ocr/uploads` 200，但 OSS `oss.example.com` DNS 失败，`/aicore/ocr` 0 次，无识别结果；aicore 为 `provider=mock` 且 `InMemoryImageSource` 注册表为空。客户端上传按钮保持禁用。需要环境/契约侧补齐 OSS 可达、真实或可完成识别的图像源后方可复走；本单不修。
2. **差异 D-1（07，两端）**：chat 服务端返回 5 个候选 + 1 个 `RECOMMEND` 动作，但动作无 `params` 上下文，端侧不额外请求、UI 不渲染对话内推荐卡（两端均为 0）；`/assist/recommend` 仅由首页加载触发。硬性请求证据齐备，但推荐卡在对话内未展示，建议产品/研发明确 `ChatAction` 上下文载体后再复走该展示点。
3. **已知口径 P-33（04，两端）**：确认页显示所选 50kg/袋 ¥15.00，`POST /trade/orders` 无 `skuId`，服务端按起售价 ¥12.80 成单；确认页已提示以服务端金额为准，P-33 已定档为裁剪口径，不判缺陷。
4. **观察项（06，两端）**：本次真实交易后钱包流水为 0；接口与页面一致，未做代码级归因；不据此宣称钱包功能验收通过。
5. **采集差异（非业务差异）**：H5 共 4 条无状态请求（01/08 导航前 captcha 各 1 条、OSS DNS 失败 2 条）；MP 主流程 46 条全部 200。H5 有浏览器 OPTIONS 预检，MP 无。两端业务结论一致。

### 5.2 已知限制

- 截图全部**未经目视核对**；结论来自页面文本/DOM 与 Network 记录，不代表对像素版式的人工确认。
- H5 08 的 `08-ocr-after-upload-H5.png` 与 `08-ocr-submit-result-H5.png` 字节完全相同（84,942B，sha256 `6ab564ae6606000df1eeb39c95aec9cccb3ee1b21414456e9cadefb37c112762`），是提交按钮保持禁用时的同状态重复图。
- MP 的 6 张截图（03-shop-profile、04-order-confirm-empty、05-order-detail、05-rankings、07-assistant-welcome、08-ocr-upload-idle）在 automator 首轮超时、第二轮才成功；最终 8 条 `status:done`、`errors:0`、`missingScreenshots:[]`、共 19 张 MP 截图。
- MP 08 选图使用 1×1、70B 的 `w138-license-sample.png`，仅用于链路测试；原生文件框由 WPM 以 L4 `type` 回读、L4 `click`（坐标 791,507）操作；L1 审批在本会话中被禁用，未重试。`ocr-pick-clicked.txt` 时间为 `2026-12-20T05:59:10.999Z`。
- H5 登录 TTL 未提取具体数值；只记录了 access/refresh 过期时间键存在。MP 明确为 900/898 秒。
- 未验证真实支付；支付为 `simulated=true` 模拟，无真实资金流转。
- 未发货、未生成配送单，因此没有配送单/物流的完成态证据。
- `w138-devtools-during.json` 内部 `phase:"before"` 为脚本遗留字段，内容实际是运行中快照（9420/18888 均有监听、21 个进程）；以同文件的实际端口与进程字段为准。
- 本单未改 tasks、PRD、inventory、旧证据；未 commit。

## 6. 环境 before / after 与 DevTools 时间线

- `env-before.json`：`2026-12-20T05:02:49.045Z`；`env-after.json`：`2026-12-20T06:16:31.206Z`。
- 9 个后端 PID 与启动时间一致（见 `env-compare.txt`）；gateway 8 条 ready；H5 PID 1436 启动时间一致；5173 两次均 200/577772B/同 sha256；9420/18888 两次均无监听。
- `w138-devtools-before.json`：`05:24:01.973Z`，0 个客户端进程、0 个监听；`w138-devtools-during.json`：`06:14:33.765Z`，21 个进程，9420 监听 PID 8308、18888 监听 PID 11788；`w138-devtools-after.json`：`06:16:15.841Z`，0/0/0。
- `devtools-auto.log` 与 `devtools-quit.log` 保存 cli 输出和退出码；`auto` 因工具调用层挂起重试过一次，成功后才开始 MP 主流程。

## 7. 截图索引（40 张，均未经目视核对）

位置：`成果/03-测试截图/`；文件名全部以 `PRD34-4.2-` 开头。哈希清单：`SHA256SUMS-screenshots.txt`（裸文件名，40 行，sha256 `be72ca67f715c72db1ffa62314e47a9cf051fdf20f60bddcf657fd0c002a7bf5`）。

| 组 | 文件名 | 字节 | sha256 前 16 位 | 目视状态 |
|---|---|---|---|---|
| 01 | PRD34-4.2-01-login-MP.png | 13527 | `7bf5938ea79cdd4d…` | 未经目视核对 |
| 01 | PRD34-4.2-01-login-consumer-H5.png | 50289 | `f739c5b9ae2f11d2…` | 未经目视核对 |
| 01 | PRD34-4.2-01-login-success-MP.png | 19421 | `abe1452087a5cb41…` | 未经目视核对 |
| 02 | PRD34-4.2-02-home-H5.png | 663449 | `bea53a95fa887a7d…` | 未经目视核对 |
| 02 | PRD34-4.2-02-home-MP.png | 26210 | `9ac0bc2e411cb1cf…` | 未经目视核对 |
| 03 | PRD34-4.2-03-shop-profile-H5.png | 162863 | `0afd39e6163fa42f…` | 未经目视核对 |
| 03 | PRD34-4.2-03-shop-profile-MP.png | 24217 | `ed65de3e567fab74…` | 未经目视核对 |
| 03 | PRD34-4.2-03-shops-list-H5.png | 185138 | `d51a93e881173d73…` | 未经目视核对 |
| 03 | PRD34-4.2-03-shops-list-MP.png | 17714 | `c547bfc326de7e5e…` | 未经目视核对 |
| 04 | PRD34-4.2-04-item-detail-H5.png | 103467 | `9a852c6d15107f13…` | 未经目视核对 |
| 04 | PRD34-4.2-04-item-detail-MP.png | 19305 | `d3f4fa10d3f58b3e…` | 未经目视核对 |
| 04 | PRD34-4.2-04-order-confirm-empty-H5.png | 123896 | `5ee1dd174335e3dc…` | 未经目视核对 |
| 04 | PRD34-4.2-04-order-confirm-empty-MP.png | 21155 | `03403e5930b3e9cc…` | 未经目视核对 |
| 04 | PRD34-4.2-04-order-confirm-filled-H5.png | 126672 | `eede457a0985a31d…` | 未经目视核对 |
| 04 | PRD34-4.2-04-order-confirm-filled-MP.png | 22004 | `9a214198354f14cc…` | 未经目视核对 |
| 04 | PRD34-4.2-04-order-created-H5.png | 140753 | `0c3a7ce61f6f289e…` | 未经目视核对 |
| 04 | PRD34-4.2-04-order-created-MP.png | 20501 | `f75e5f1b37fc8f5c…` | 未经目视核对 |
| 04 | PRD34-4.2-04-order-paid-H5.png | 161809 | `e5307e3464c64f2a…` | 未经目视核对 |
| 04 | PRD34-4.2-04-order-paid-MP.png | 20384 | `e491b88ee3e61839…` | 未经目视核对 |
| 05 | PRD34-4.2-05-order-detail-H5.png | 213591 | `44472f7d967ed5cb…` | 未经目视核对 |
| 05 | PRD34-4.2-05-order-detail-MP.png | 28374 | `2dd32b7564106d2c…` | 未经目视核对 |
| 05 | PRD34-4.2-05-order-detail-escrow-MP.png | 25566 | `ef77571a631574ce…` | 未经目视核对 |
| 05 | PRD34-4.2-05-orders-list-H5.png | 94815 | `6a346e761292c39d…` | 未经目视核对 |
| 05 | PRD34-4.2-05-orders-list-MP.png | 25923 | `3a414d8c743e8f67…` | 未经目视核对 |
| 05 | PRD34-4.2-05-rankings-H5.png | 156576 | `9df86bdd71bae75a…` | 未经目视核对 |
| 05 | PRD34-4.2-05-rankings-MP.png | 21121 | `9cb3318188c45b88…` | 未经目视核对 |
| 06 | PRD34-4.2-06-mine-H5.png | 142729 | `5d48acbafd712dc2…` | 未经目视核对 |
| 06 | PRD34-4.2-06-mine-MP.png | 19457 | `eacd9c7c78a18134…` | 未经目视核对 |
| 07 | PRD34-4.2-07-assistant-reply-H5.png | 108577 | `281310ab25b2c1b4…` | 未经目视核对 |
| 07 | PRD34-4.2-07-assistant-reply-MP.png | 22732 | `602bee3c08589847…` | 未经目视核对 |
| 07 | PRD34-4.2-07-assistant-welcome-H5.png | 58417 | `a4ef6c4bb59827ba…` | 未经目视核对 |
| 07 | PRD34-4.2-07-assistant-welcome-MP.png | 14080 | `ca5fcf898f4e1ba5…` | 未经目视核对 |
| 08 | PRD34-4.2-08-merchant-mine-H5.png | 151052 | `0d0d7e92ae5a9b2c…` | 未经目视核对 |
| 08 | PRD34-4.2-08-merchant-mine-MP.png | 19514 | `58d4dc94ea61d7c2…` | 未经目视核对 |
| 08 | PRD34-4.2-08-ocr-after-pick-MP.png | 18630 | `0622998b4cd46ddf…` | 未经目视核对 |
| 08 | PRD34-4.2-08-ocr-after-upload-H5.png | 84942 | `6ab564ae6606000d…` | 未经目视核对 |
| 08 | PRD34-4.2-08-ocr-idle-MP.png | 16374 | `1e4faba0c13f4f7d…` | 未经目视核对 |
| 08 | PRD34-4.2-08-ocr-submit-result-H5.png | 84942 | `6ab564ae6606000d…` | 未经目视核对 |
| 08 | PRD34-4.2-08-ocr-upload-idle-H5.png | 74570 | `2b34d9fbb28519d5…` | 未经目视核对 |
| 08 | PRD34-4.2-08-ocr-upload-idle-MP.png | 16365 | `a3e5673194b71ad4…` | 未经目视核对 |

**说明：以上 40 行全部为「未经目视核对」；本单没有对任何截图做肉眼版式确认。** 截图组数量：01=3、02=2、03=4、04=10、05=7、06=2、07=4、08=8；H5 19 张、MP 21 张。

## 8. 命令与产物哈希

- 走查：H5 用 CDP 自动走查（`h5-walk.mjs` 等），MP 用 `miniprogram-automator` 主流程与 OCR 选图脚本（`mp-run.mjs`、`w138-mp-ocr.mjs`）；原始 JSON/日志见各分组目录。
- 收尾只读核验：`cd docs/qa/prd34-4.2-eight-mainlines-20261220 && node final-verify.mjs > final-verify.txt 2>&1`（结果见 `final-verify.txt`；脚本不启动/停止/修改任何服务）。
- 实际核验结果（**EXIT=0**，输出见 `final-verify.txt`）：H5 59 条（55 条 200 / 4 条无状态）；MP 主流程 46 条全 200；AI 行号 51/119/144（H5）与 118/442（MP）；两端 chat 均 5 个候选 / 1 个动作且 UI 推荐卡为 0；OCR 行号 251/274/290（H5）与 34/76、`ocrCalls` 111（MP），`/aicore/ocr` 两端精确匹配均为 0；aicore 日志 1052/1054/1055 三处命中；截图 40 张（H5 19 / MP 21），INDEX 40 行且与目录一一对应，全部未经目视核对；4.2 为 `[ ]`；HEAD 未变、`git status --porcelain` 222 行；9 个后端 PID/启动时间一致；H5 PID 1436 与 5173 哈希一致；8 条路由 ready；9420/18888 在 before/after 均为空。
- 截图清单：`成果/03-测试截图/SHA256SUMS-screenshots.txt` 的逐文件 SHA256；清单自身 sha256 `be72ca67f715c72db1ffa62314e47a9cf051fdf20f60bddcf657fd0c002a7bf5`。
- 全证据清单：`SHA256SUMS-evidence.txt`（收入本 INDEX、`final-verify.txt`、`final-verify.mjs`、截图清单及全部证据文件；不包含清单自身）。校验方法与逐文件结果见回执与清单。
- 关键产物 sha256：

| 产物 | sha256 |
|---|---|
| `成果/06-启动包/h5/index.html` | `0ee9b5fc88431e0c7092c471d5e9059d068af0660d92e02ed5767fda3c973998` |
| `h5-walk.json` | `ff321e462b007569f79df3aba4592caa405d09718a84ac160d330695720736ed` |
| `mp-walk.json` | `674ccab2a3bf390045fd73c390cc09ff6a9102f5578535f10f336b95cba0157a` |
| `08-merchant-ocr/mp-ocr.json` | `1ff3fa7a1a5089949b623ba0469886bd2fbda68b9405240999bf0d4c3c767f0f` |
| `env-before.json` | `09cb57db7ee90edb14462eb8279cff7ae834048fd40b961b7451dc0e6900f02a` |
| `env-after.json` | `d4d62108ebc6ddf5ba74d52d338711c387fc45b8034574bee84a154a542464df` |
| `w138-devtools-before.json` | `50396410c45b67e397eb468eaf348b535bbb501973ec283b779924b3abe39dcc` |
| `w138-devtools-during.json` | `7d935aea549f572f9ac2f220f11b02a76b3212559ba5ebf85a87436cc80405fe` |
| `w138-devtools-after.json` | `2c5feb3c343912ca1865cc47832b84be72917e77cc1d6d0307f189483ba9447c` |

## 9. 结论边界与下一步

- 08 在 OCR 硬性条件补齐前**不得**勾选 4.2；本单只提交证据，不替产品经理或验收官判定。
- 建议产品经理：① 4.2 暂保持 `[ ]`，等 08 的 OSS 可达 / 识别链路复走后再评估；② 和研发确认 D-1（对话内推荐卡）与 P-33（商品级下单价格口径）是否需在 4.2 验收说明中显式登记；③ 安排钱包流水 0 的归因确认。
- 建议研发/环境：修复 `oss.example.com` 可达性；确认 aicore 是否应继续 mock 或补可识别图像源；补 `ChatAction` 推荐上下文载体（若 4.2 要求对话内推荐卡可见）。
- 未做：真实支付、发货/配送、真实云通道、真机、性能/容量/NFR 验证。
