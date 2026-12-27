# D2 MP 页面图册拍摄方案（W236）

> 来源：软件公司-产品经理 W236（正文称 W229）。
> 本文件只定义口径与执行前条件；本轮**不启动**微信开发者工具、**不启动**容器栈、**不构建**、**不运行** `capture.mjs`。真实截图尚未取得，等内存与运行窗口满足后再执行。

## 1. 口径

- 页面清单以 `apps/miniprogram/src/pages.json` 为准。该注册表共 15 条，排除开发页 `pages/dev/states/index`（`pages.json:88`）后，取 14 个业务页。
- 沿用 D1 图册的 14 页顺序。D1 口径见 `docs/qa/d1-page-gallery-20261224/INDEX.md`；D1 的截图与断言是 **H5** 证据，不能作为本目录 MP 页面的截图或断言结果。
- 小程序没有注册独立的「订单详情」页，`order/list` 内展开详情只作为 D1 的额外交互；本方案取 `order/list` 首屏，不另造页面名。
- `pages.json:95-119` 的 tabBar 只有 `home`、`shops`、`rankings`、`mine` 四页。脚本对全部页面（含这四页）统一用 `reLaunch(routeWithQuery)` 重新打开：`wx.reLaunch` 支持 tabBar 页，且能避免 `switchTab` 在当前已处于目标 tab 时 no-op、不重新触发 `onLoad`/首屏请求。不使用 `navigateTo`。
- 证据状态只使用 `normal`、`degraded`、`failed`，不使用 `empty`、`unreachable`。`normal` 只在期望态为 `normal` 且全部断言成立时使用；任何页面不可达、错误态、关键断言未满足或截图不合规都不得写成 `normal`。
  - `normal`：路由到达、截图成功、IHDR 为 375×812、全部文本/DOM/网络断言成立，且该页期望态为 `normal`。
  - `degraded`：路由到达、取得截图，但至少一项关键文本/DOM/网络断言未成立（包括期望态为 `degraded` 的页面）。保留失败断言与截图，不伪造正常数据。
  - `failed`：导航、路由、截图或脚本捕获过程失败（含截图不是 375×812）。能取得截图则保留为失败证据；无法取得则不生成 PNG，只保留 JSON。
- 不允许写「页面级通过」「整页全绿」「截图已人工核对」「H5 已验证」。回执只写实测状态、文件名、断言与缺项。

## 2. 页面、路由、query 与期望态

| # | page | 实际路由（query） | 期望态 | 关键网络断言（D1 实测，MP 以 `wx.request` 记录） | 关键文本 / DOM 断言 |
|---|------|------------------|--------|---------------------------------------------------|---------------------|
| 01 | `home` | `/pages/home/index`，无 query | normal | `POST /api/v1/assist/recommend` 200；`GET /api/v1/cred/redblack?page=1&pageSize=5&listType=RED&type=MERCHANT` 200；`GET /api/v1/acc/me` 200 | 文本含 `首页`、`快捷入口`、`为你推荐`；`data-entry=` 4 个、`data-goods-entry=` 2 个、存在 `data-recommend-mode` |
| 02 | `shops` | `/pages/shops/index`，无 query | normal | `GET /api/v1/cred/merchants?page=1&pageSize=20` 200 | 文本含 `找好店`；`data-merchant-id=` 20 个（`.shop-card`） |
| 03 | `rankings` | `/pages/rankings/index`，无 query | normal | `GET /api/v1/cred/redblack?page=1&pageSize=20&type=MERCHANT&listType=RED` 200 | 文本含 `红黑榜`、`共 21 条`；至少 1 个 `data-subject-id=` |
| 04 | `mine` | `/pages/mine/index`，无 query | normal | `GET /api/v1/cred/score/mine` 200；`GET /api/v1/acc/wallet/summary` 200；`GET /api/v1/acc/wallet/flows?page=1&pageSize=20&from=<当月首日>&to=<当月末日>` 200（脚本运行时按执行当月生成 from/to；2026-12 运行时为 `2026-12-01`/`2026-12-31`，D1 实测也是这两个日期） | 文本含 `我的信用分`、`钱包流水`（并含 `记账汇总`）；`data-region="score"`、`data-region="summary"`、`data-region="flows-list"` 各 1 个 |
| 05 | `login` | `/pages/login/index`，无 query | normal | `GET /api/v1/acc/captcha?type=IMAGE` 200 | 文本含 `登录`、`手机号`、`人机验证`；`.login__input` 与 `.login__ghost` 存在；**不输入、不提交登录** |
| 06 | `shop-detail` | `/pages/shop/detail?merchantId=m_2001` | normal | `GET /api/v1/cred/merchants/m_2001` 200；`GET /api/v1/cred/merchants/m_2001/price` 200 | 文本含 `一店一档`、`店铺编号 m_2001`；`data-page="P-04"`、`data-state="archive"`、`data-field="masking"` 存在 |
| 07 | `assistant` | `/pages/assistant/index`，无 query | normal | `GET /api/v1/assist/quick-actions` 200 | 文本含 `助手`、`帮我找附近的店`；`data-quick-key=` 至少 1 个、`data-role="welcome"` 存在；**不发起对话** |
| 08 | `merchant-ocr` | `/pages/merchant/ocr/index`，无 query | normal | 不发起 `/api/v1` 请求（未选图、未提交 OCR） | 文本含 `证照上传`、`证照类型`；`data-region="upload"`、`data-region="idle"` 各 1 个，`data-doc-type=` 3 个 |
| 09 | `logistics` | `/pages/logistics/index?orderId=O-190000000000000003` | degraded | `GET /api/v1/delivery/orders/O-190000000000000003/track` 404（业务 code 3006）；`GET /api/v1/delivery/orders/O-190000000000000003/rider-location` 404（业务 code 3006） | 文本含 `实时物流`、`对象不存在`；`data-state="missing-param"` 0 个（证明不是缺参态） |
| 10 | `item-detail` | `/pages/item/detail?itemId=item_9001` | normal | `GET /api/v1/prod/items/item_9001/skus` 200；`GET /api/v1/prod/items/item_9001` 200；`GET /api/v1/prod/items/item_9001/reviews?page=1&pageSize=20` 200 | 文本含 `商品详情`、`演示·有机小米`、`规格与库存`；`data-page="P-10"`、`data-field="sku-list"`、`data-field="review-list"` 存在 |
| 11 | `seckill` | `/pages/seckill/index`，无 query | normal | `GET /api/v1/prod/seckill/activities?page=1&pageSize=20` 200；`GET /api/v1/prod/seckill/activities/act9001` 200 | 文本含 `秒杀会场`、`演示·有机小米`；`data-act-id=` 至少 1 个、`data-field="activity-list"` 存在 |
| 12 | `order-confirm` | `/pages/order/confirm?itemId=item_9001` | normal | `GET /api/v1/prod/items/item_9001` 200；`GET /api/v1/prod/items/item_9001/skus` 200 | 文本含 `确认订单`、`演示·有机小米`；`data-region="item"`、`"receiver"`、`"amount"`、`"pay"` 各 1 个；**不点提交订单** |
| 13 | `order-list` | `/pages/order/list`，无 query | normal | `GET /api/v1/trade/orders?page=1&pageSize=20` 200 | 文本含 `我的订单`、`共 24 条`；`data-order-id=` 至少 1 个、`data-region="summary"` 存在 |
| 14 | `review` | `/pages/review/index?orderId=O-190000000000000004` | normal | `GET /api/v1/trade/orders/O-190000000000000004` 200 | 文本含 `发表评价`、`订单 O-190000000000000004`；`data-field="order-summary"`、`data-field="review-form"` 存在；**不点提交评价** |

说明：

- D1 的 `seckill` 还出现过 OPTIONS 预检，D1 的 `order-list` 还有主动展开详情/事件产生的 GET。MP 的 `wx.request` 网络记录不包含浏览器预检，本脚本也不点击展开,因此不把这些 D1 额外请求列为 MP 首屏断言；实际请求原样记入 JSON 的 `apiRequests`，不篡改。
- 页面数量随种子变化时，以实际文本为准：断言失败写入 `notes` 与 `assertions`，状态记 `degraded`，不修改种子来凑数。

## 3. 视口、模拟器与截图

- 目标：iPhone X 模拟器，视口 **375×812**。由**操作者**在微信开发者工具里选设备、把模拟器缩放到 100%，并尽量放大工具窗口；脚本不能保证工具窗口的缩放状态。
- 截图使用 `.tmp/mp-audit/node_modules/miniprogram-automator`（版本 0.13.0）的 `screenshot()`，对应开发者工具的 `App.captureScreenshot`。连接地址由 `--ws-endpoint` 指定，默认 `ws://127.0.0.1:9420`。
- **尺寸必须验收**：脚本写入 PNG 后自行读取 IHDR 的第 16–23 字节，要求宽高严格等于 375×812。若尺寸不符，保留该图作为失败证据，`state=failed`，并在 `notes` 写明实际宽高；**不拉伸、不放大、不裁剪、不伪造**。
- 该要求不是形式主义：2026-12-26 用 PNG IHDR 复核到，`docs/qa/8.1-devtools-smoke-20261219/w121-path1-login.png` 为 149×321，`docs/qa/43-mp15-rewalk-20261223/shots/W188-MP15-01-assistant-welcome.png` 为 306×660。历史 automator 截图会随模拟器/窗口缩放返回非 375×812 的像素尺寸，不能假定设备名选对就自动合规。
- 不把 `docs/qa/43-mp-walk-20261222b/`、`docs/qa/43-mp-walk-20261222/`、`docs/qa/8.1-devtools-smoke-20261219/` 等既有截图复制成本次产物；本次必须现场采集。

## 4. 自动化端口与既有做法

- 既有连接写法：`docs/qa/8.1-devtools-smoke-20261219/w121-path34-v4.mjs:15` 使用 `automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' })`；同目录 `w121-path34-v4.mjs:7` 写明 automator 安装位置。
- 本方案不硬编码“唯一正确端口”：`capture.mjs` 默认 **9420**，可用 `--auto-port <n>` 或 `--ws-endpoint <url>` 覆盖。若后续有正式端口变更，传入新值即可。
- **不使用** 18888、9222、14615 作为 automator 连接口；它们是历史工具/浏览器调试相关端口。9420 的「已废弃」依据未在 `docs/qa` 既有记录中检索到；如产品经理给出新端口，以参数为准。
- 本轮不查/不验证 9420 是否有监听，也不启动工具。实际采集时，脚本在连接前检查该 TCP 端口是否监听；未监听则退出并提示操作者先启动 automator（见第 5 节）。

## 5. 操作前必须满足的条件（脚本启动前自检）

1. **内存门槛（硬闸门）**：先按原版运行

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .tmp/memprobe/mem.ps1
   ```

   解析 `FREE_GiB`；**小于 4.00 GiB 立即退出**，不启动工具、不截图、不连接 automator。人工打开开发者工具之前也要先跑同一脚本确认。
2. **后端栈**：确认本机 `8080`–`8088` 九个后端端口均在监听（`scripts/handover/start-demo.mjs`：acc 8080、cred 8085、prod 8086、profile 8088、assist 8082、trade 8087、delivery 8084、gateway 8081、aicore 8083；见该文件相应 `SERVER_PORT`/`*_BASE_URL` 行）。任缺一个，脚本立即退出，不进入页面采集。
3. **automator 窗口**：操作者先用 CLI 打开本项目构建产物并开启 automator：

   ```bat
   "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat" auto --project "C:\soft\progrom\Livelihood-Platform\apps\miniprogram\dist\build\mp-weixin" --auto-port 9420
   ```

   脚本默认连接 `ws://127.0.0.1:9420`；端口不监听则退出并提示先执行这一步。脚本**不自动启动/关闭**开发者工具，也不自动构建小程序包。
4. **构建产物**：`apps/miniprogram/dist/build/mp-weixin/project.config.json` 必须存在；脚本只读该配置，不构建、不改 `urlCheck`。
5. **登录会话**：采集前须已有有效的小程序登录态（`wx` 本地存储里的会话）。脚本**不执行登录、不提交任何表单、不处理验证码**。若页面被路由守卫带回 `pages/login/index`，该页按路由断言失败记 `failed`，保留现场截图与 `actualRoute`，不伪造 `normal`。
6. **种子数据**：与 D1 同份数据前提（`m_2001` 商户、`item_9001` 商品、`act9001` 秒杀、`O-190000000000000003` 订单、`O-190000000000000004` 订单、榜单共 21 条、订单共 24 条）。数据不同则断言失败，状态按第 1 节规则降级；脚本不重灌种子。
7. **依赖**：Node 只使用内置模块与上述已安装的 `miniprogram-automator 0.13.0`；不安装 npm 依赖。PowerShell 只用来运行原版 `mem.ps1`。

## 6. 采集流程、命名与 JSON 口径

- 脚本：`capture.mjs`（同目录）。支持 `--out <目录>`、`--only <序号或page名逗号列表>`、`--dry-run`、`--auto-port`、`--ws-endpoint`。
- `--dry-run` **只打印计划**：不运行 PowerShell、不探测 TCP、不连接 automator、不调用 `wx.request`、不写文件、不创建输出目录。
- 实际执行顺序：内存自检 → 后端/automator 端口自检 → 加载 automator 并连接 → 安装一次 `wx.request` 记录补丁（只记 `/api/v1`，字段含 method/url/HTTP status/业务 code/ms/fail）→ 每页 `reLaunch(routeWithQuery)`（含 tabBar 页）→ 等待路由和页面文本渲染 → 文本/DOM/网络断言 → 截图并校验 IHDR → 写 JSON。每页单独 `try/catch`，单页异常不中止其他页。
- 不主动点击提交类按钮；首页入口、订单展开等交互也不在脚本里自动执行。登录页只取验证码加载与页面文本。
- 产物命名：`D2-mp-<2位序号>-<page>-<实际state>.png` 与同名 `.json`，依次为 01–14。默认输出目录 `docs/qa/d2-mp-page-gallery-20261226/mp/`，可用 `--out` 覆盖。**文件名中的 state 是实际结论，不是期望态**；期望 `normal` 的页面若失败，会产出 `...-degraded.*` 或 `...-failed.*`。
- JSON 必含字段：`page`、`route`、`state`、`capturedAt`、`viewport`、`apiRequests`、`textDigest`、`textLength`、`expectedText`、`notes`；另写 `actualRoute`、`query`、`expectedState`、`assertions`、`captureTool` 供复核。`viewport` 为 `{width:375,height:812,device:"iPhone X",screenshotWidth,screenshotHeight,matchesScreenshot}`；尺寸不符时 `matchesScreenshot=false`。
- `textDigest` 取页面可见文本（剥离 WXML 标签、压缩空白后按行连接）前 800 个字符；`textLength` 为截断前的完整长度。`expectedText` 是期望必含文本，不替代断言结果。
- 退出码：全选页面没有 `failed` 为 0；至少一页 `failed` 为 1；`--dry-run`、参数错误、自检/连接失败分别为 0、64、2。`degraded` 不是脚本错误，退出码为 0，但 JSON 与汇总必须显式列出。

## 7. 失败降级写法

- 导航抛错或路由不符：`state=failed`；若仍能截到当前画面则保留为 `-failed.png`，否则只写 JSON，`notes` 写明失败原因。等待窗口超时但路由正确、截图合规时，按第 1 节规则根据断言结果记 `normal` 或 `degraded`，并在 `notes` 写明超时。
- 页面到达但接口/文本/DOM 断言失败：`state=degraded`，截图照常保存，`assertions` 中逐项 `pass:false`；不得改写成 `normal`。
- 只读降级页（09）：期望就是 `degraded`；两接口 404/3006 与 `对象不存在` 都记录；若后来返回 200，则断言按实际失败，仍不伪造。
- 截图尺寸不合规：`state=failed`，保留原图，`matchesScreenshot=false`；不通过缩放凑 375×812。
- 本方案不包含：「全页通过」「全绿」「人工核对」「已验收」此类结论。

## 8. 当前未取得项

- 真实 MP 截图：**0 张**。原因：本轮按 W236 只写方案与脚本，未启动微信开发者工具（06:08 用 `netstat -ano` 查看，8080–8088、9420、18888、18889 均无监听；未打开模拟器）。
- 真实 MP JSON：未产生（依赖截图/运行时采集）。
- 本次脚本只做了语法检查（`node --check`），未运行采集。
