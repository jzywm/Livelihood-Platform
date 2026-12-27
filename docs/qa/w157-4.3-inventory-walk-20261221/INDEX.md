# 4.3 清单 44 条补走证据（H5 端）— W157 / W165 重派

- 走查日期：2026-12-21（Asia/Shanghai）；本索引定稿：2026-12-21 22:13 +08:00
- 工单：W165（W161 未交付后重派）；范围：`成果/03-测试截图/inventory.md` 的 **44 条**（15 个路由 43 个页面调用点 + 1 条全局/会话层「令牌换发」）。
- 走查端：**仅 H5** `http://127.0.0.1:5173`（PID 1436）。微信开发者工具 automator（基础库 3.18.2）**本轮未开工**，所有条目 MP 端均未验证；两端要求未满足。
- 本目录只陈述本轮实测，不判定 4.3 是否通过，不勾选任何 tasks 复选框，不提交 git。

## 0. 结论总览

| 结论 | 条数 | 序号 |
|---|---:|---|
| 通过 | 18 | 1、2、3、5、7、9、10、12、16、25、26、27、28、29、32、34、42、44 |
| 受限 | 19 | 4、6、8、11、13、14、17、18、19、20、21、22、24、33、35、36、37、38、39 |
| 未通过 | 7 | 15、23、30、31、40、41、43 |
| 合计 | 44 | 1–44 |

> 结论逐条写入 `成果/03-测试截图/inventory-results.json`，由 `scripts/fill-inventory-results.mjs` 回写 `inventory.md` 第 7 列；未手改 md。
> 受限/未通过共 26 条，逐条原因见本文件 §4.2 与 JSON 的 `受限原因` 字段。

## 1. 环境与资源（开工 / 收尾）

### 1.1 服务与端口（收尾实测，与开工时 PID 一致）

| 组件 | 监听 | PID |
|---|---|---:|
| gateway | 8080 | 13332 |
| acc | 8081 | 11220 |
| assist | 8082 | 24204 |
| aicore | 8083 | 21164 |
| cred | 8084 | 11852 |
| prod | 8085 | 6700 |
| profile | 8086 | 14120 |
| trade | 8087 | 11608 |
| delivery | 8088 | 8520 |
| H5 静态站 | 127.0.0.1:5173 | 1436 |

- 9 个宿主服务未重启、端口未改；H5 5173/PID 1436 未动。
- **网络出口说明**：H5 页面由 5173 提供，交付产物内联 `VITE_API_BASE_URL="http://127.0.0.1:8081/api/v1"`（本轮对 5173 返回的 578,426B 产物实测命中 2 次），页面业务 API 直连宿主 8081；08 相关 mock-oss 直传地址由 uploads 响应给出，为宿主 8083。日志按 URL path 归并记录。

### 1.2 H5 交付物（开工与收尾均一致）

- `GET http://127.0.0.1:5173/` → HTTP 200；**578,426 B**；sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`。
- 收尾再次实测仍为 200 / 578,426B / 同一 sha256；交付物未被本轮改写。

### 1.3 资源与重作业纪律

| 项 | 开工 | 收尾（已关闭走查 Chrome 后） |
|---|---:|---:|
| FreeMB | 2463 | 2600 |
| TotalMB | 16383 | 16383 |
| docker 容器数 | 2 | 2 |
| node 进程数 | 1 | 1 |

- 过程实测 FreeMB 最低 1939；全程 **< 4096**。按 `docs/standards/16-多Bot并发与资源使用纪律.md`，**不启动微信开发者工具、不做 MP 构建、不开第二项重作业**；因此 MP 端未走查，不是缩规模，而是资源红线下的阻断。
- 本轮只运行一个走查重作业（H5），未起栈、未构建镜像、未压测、未跑 devtools。
- 收尾：Chrome 两个 CDP 页面经 `/json/close` 关闭后，进程 PID 18332 仍监听 5416，已 `taskkill /PID 18332 /T /F`；`5416/9420/18888` 实测无监听。

### 1.4 旧证据未被本轮写入（目录最新文件 mtime）

| 证据（工单） | 目录 | 文件数 | 最新文件 mtime（本轮未改） |
|---|---|---:|---|
| W138 | `docs/qa/prd34-4.2-eight-mainlines-20261220` | 103 | 2026-12-20 14:42 |
| W140 | `docs/qa/w140-captcha-login-20261220` | 98 | 2026-12-20 16:54 |
| W146 | `docs/qa/w142-07-assistant-walk-20261220` | 121 | 2026-12-20 19:11 |
| W152 | `docs/qa/w152-07-mp-assistant-walk-20261220` | 85 | 2026-12-20 20:07 |
| W154 | `docs/qa/w154-08-ocr-mock-20261220` | 250 | 2026-12-21 04:04 |
| W156/W160 | `docs/qa/w156-8.3b-container-walk-20261221` | 615 | 2026-12-21 19:17 |

- 以上 mtime 均早于本目录本轮生成/定稿时间；本轮未向这些目录、5173、9 服务、DB/种子写入，也未重跑 8.3b。

## 2. 方法与边界

- H5 页面级走查：Chromium/CDP 5416 打开 `http://127.0.0.1:5173`，由脚本逐项点击/输入/导航；页面 Network 捕获请求与响应，脚本按 STEP 写入 `requests/h5-requests.log`，回读 DOM/文本写入 `run/*.json`。截图由浏览器自动截取，**全部「未经人工目视核对」**。
- 44 条按 inventory.md 顺序逐条尝试；每条覆盖清单列的入口（页面加载、按钮、回调、分页/筛选/清空/重试等）。无法触发或会产生不可逆数据变更的入口，保留现状并如实记「未通过/受限」。
- 合法登录：常规页面验证码登录一次（Bot 对验证码位图转写，**非真人目视**；未调用 `/acc/captcha/test-answer`，未关闭验证码/鉴权/限流）；其余用已有会话，必要时先令会话失效再验证守卫刷新与回登录。
- 401+2001 守卫：通过让 access/refresh 失效后访问页面，观察真实页面请求与跳转；`run/guard.json` 记录 447–565 行的各页守卫。404+3006、400+1002 由真实请求触发。
- 422+3007：**本轮全部日志 0 条**；所有依赖该分支的条目均未写成通过（逐条见 §4.2）。
- MP 端未执行：未开微信开发者工具、未跑 automator、未做 MP 注入式选图，因此 MP 的 console.error 等 4.2 已知现象不在本轮结论内；本轮不引用 W160 的 8.3b 结论。
- 4.3 第 18–22 条 OCR 证据为本轮 H5 页面新采集（宿主 aicore 8083 的 mock 通道 + 本地替身对象存储 + 带 `aicore_redactions` 声明的测试 PNG），**未复用** W154/W155 或 W160 的结论；真实 OSS 未接入（F4/G-1 仍开）、真实视觉检测未接入、识别为 mock 哈希模拟值、非真机等四条边界继续保留。
- 不判定 4.3，不勾 tasks，不 commit；未改代码/PRD/specs/联调口径，未改交付物，未重启 9 服务，未动 5173 与保留进程。

## 3. 请求日志与分支计数

- `requests/h5-requests.log`：**570 行**；请求行 **448** 条 = `OPTIONS` 229 + 实际请求 219；方法分布 `GET 167 / POST 52 / OPTIONS 229`；STEP 标记 104 个。
- 状态分布（448）：`200=394`、`202=2`、`204=1`、`400=1`、`401=41`、`404=9`；**422=0**。
- 业务码分布：`code=0` 168、`code=1002` 1、`code=2001` 40、`code=3006` 9。
- 关键分支：
  - 401 状态 41 行，其中 `2001` 40 行；另有 1 行 `GET /api/v1/assist/quick-actions -> 401`（L160）未附业务码。
  - 404 9 行全部 `3006 对象不存在`；400 1 行为 `GET /api/v1/cred/merchants/m_none -> 400 code=1002 参数格式错误`（L153）。
  - 422 状态与 3007 业务码均为 0；未观察到 3007。
- 关键守卫行：401→refresh→重试成功见 L285/L287/L290（商品详情）、L392/L394/L396（助手）；refresh 失败→回登录见 L298/L300/L302（下单确认）、L379/L381/L558（评价/订单守卫）；`run/guard.json` 覆盖 447–565 行。
- 关键 404：L157 / L349 / L351；关键提交：L421（第一轮 POST /aicore/ocr 202）、L437（第二轮 202）、L439 任务 200、L442 adopt 200。

### 3.1 逐页直方图

| 页面 | 条数 | 通过 | 受限 | 未通过 |
|---|---:|---:|---:|---:|
| 首页 | 3 | 3 | 0 | 0 |
| 找好店 | 1 | 0 | 1 | 0 |
| 红黑榜 | 1 | 1 | 0 | 0 |
| 我的 | 3 | 1 | 2 | 0 |
| 登录页 | 3 | 2 | 1 | 0 |
| 一店一档 | 2 | 1 | 1 | 0 |
| AI 助手 | 4 | 1 | 2 | 1 |
| 商户 OCR | 5 | 0 | 5 | 0 |
| 实时物流 | 2 | 0 | 1 | 1 |
| 商品详情 | 3 | 3 | 0 | 0 |
| 秒杀会场 | 4 | 2 | 0 | 2 |
| 下单确认 | 5 | 2 | 3 | 0 |
| 我的订单 | 5 | 0 | 3 | 2 |
| 评价 | 2 | 1 | 0 | 1 |
| 全局/会话层 | 1 | 1 | 0 | 0 |

## 4. 44 条逐条结果

### 4.1 结果表

| 序号 | 页面 | 接口 | 结论 | 请求日志行 | 截图 | 运行记录 |
|---:|---|---|---|---|---|---|
| 1 | 首页 | GET /acc/me | 通过 | L5、L12、L17、L447 | 3 张 | `run/home.json`<br>`run/guard.json` |
| 2 | 首页 | GET /cred/redblack | 通过 | L6、L23、L25、L448 | 3 张 | `run/home.json`<br>`run/guard.json` |
| 3 | 首页 | POST /assist/recommend | 通过 | L7、L29、L31、L449 | 3 张 | `run/home.json`<br>`run/guard.json` |
| 4 | 找好店 | GET /cred/merchants | 受限 | L36、L39、L42、L45、L48、L50、L52、L56、L57、L458 | 10 张 | `run/shops.json`<br>`run/guard.json` |
| 5 | 红黑榜 | GET /cred/redblack | 通过 | L66、L68、L71、L79、L82、L84、L89、L96、L98、L100、L102、L103、L466 | 9 张 | `run/rankings.json`<br>`run/guard.json` |
| 6 | 我的 | GET /cred/score/mine | 受限 | L109、L122、L125、L475 | 3 张 | `run/mine.json`<br>`run/guard.json` |
| 7 | 我的 | GET /acc/wallet/summary | 通过 | L110、L123、L127、L476 | 3 张 | `run/mine.json`<br>`run/guard.json` |
| 8 | 我的 | GET /acc/wallet/flows | 受限 | L111、L116、L118、L124、L129、L477 | 5 张 | `run/mine.json`<br>`run/guard.json` |
| 9 | 登录页 | GET /acc/captcha | 通过 | L402、L454 | 1 张 | `run/login-merchant.json`<br>`run/guard.json` |
| 10 | 登录页 | POST /acc/captcha/verify | 通过 | L402、L403 | 1 张 | `run/login-merchant.json` |
| 11 | 登录页 | POST /acc/auth/miniprogram/login | 受限 | L403、L406 | 1 张 | `run/login-merchant.json` |
| 12 | 一店一档 | GET /cred/merchants/{id} | 通过 | L136、L141、L142、L153、L157、L488 | 5 张 | `run/shopdetail.json`<br>`run/shopdetail-notfound.json`<br>`run/guard.json` |
| 13 | 一店一档 | GET /cred/merchants/{id}/price | 受限 | L138、L148、L149 | 3 张 | `run/shopdetail.json` |
| 14 | AI 助手 | POST /assist/chat | 受限 | L170、L173、L175、L178、L181、L184、L187、L192、L197、L398 | 5 张 | `run/assistant-probe.json`<br>`run/assistant-probe2.json`<br>`run/assistant-probe3.json`<br>`run/assistant-probe4.json`<br>`run/assistant-wallet.json` |
| 15 | AI 助手 | POST /assist/navigate | 未通过 | L391、L396、L398 | 2 张 | `run/assistant-wallet.json` |
| 16 | AI 助手 | GET /assist/quick-actions | 通过 | L160、L163、L167、L392、L394、L396、L497 | 2 张 | `run/assistant-probe.json`<br>`run/assistant-wallet.json`<br>`run/guard.json` |
| 17 | AI 助手 | POST /assist/recommend | 受限 | L170、L197 | 2 张 | `run/assistant-probe.json`<br>`run/assistant-probe4.json` |
| 18 | 商户 OCR | POST /aicore/ocr/uploads | 受限 | L417、L431、L432、L433 | 2 张 | `run/ocr.json` |
| 19 | 商户 OCR | POST /aicore/ocr/tasks/{taskId}/adopt | 受限 | L426、L442 | 2 张 | `run/ocr.json` |
| 20 | 商户 OCR | POST /aicore/ocr | 受限 | L421、L437 | 2 张 | `run/ocr.json` |
| 21 | 商户 OCR | GET /aicore/tasks/{taskId} | 受限 | L423、L439 | 2 张 | `run/ocr.json` |
| 22 | 商户 OCR | POST /aicore/ocr/tasks/{taskId}/corrections | 受限 | L428、L444 | 2 张 | `run/ocr.json` |
| 23 | 实时物流 | GET /delivery/orders/{orderId}/rider-location | 未通过 | L349、L351、L353、L355、L357、L359、L368、L370 | 4 张 | `run/logistics.json`<br>`run/logistics-isolate.json` |
| 24 | 实时物流 | GET /delivery/orders/{orderId}/track | 受限 | L349、L353、L357、L368 | 4 张 | `run/logistics.json` |
| 25 | 商品详情 | GET /prod/items/{itemId} | 通过 | L217、L223、L226、L516 | 3 张 | `run/item.json`<br>`run/guard.json` |
| 26 | 商品详情 | GET /prod/items/{itemId}/skus | 通过 | L218、L224、L230、L233、L517 | 3 张 | `run/item.json`<br>`run/guard.json` |
| 27 | 商品详情 | GET /prod/items/{itemId}/reviews | 通过 | L219、L225、L232、L234、L518 | 3 张 | `run/item.json`<br>`run/guard.json` |
| 28 | 秒杀会场 | GET /prod/seckill/activities | 通过 | L244、L248、L261、L263、L271、L529 | 5 张 | `run/seckill.json`<br>`run/guard.json` |
| 29 | 秒杀会场 | GET /prod/seckill/activities/{actId} | 通过 | L246、L250、L252、L262、L273、L274、L535 | 4 张 | `run/seckill.json`<br>`run/guard.json` |
| 30 | 秒杀会场 | POST /prod/seckill/activities/{actId}/order | 未通过 | L237、L244、L246 | 2 张 | `run/seckill.json` |
| 31 | 秒杀会场 | POST /trade/orders | 未通过 | L237、L244、L246、L298 | 2 张 | `run/seckill.json`<br>`run/confirm.json` |
| 32 | 下单确认 | GET /prod/items/{itemId} | 通过 | L279、L285、L290、L540 | 3 张 | `run/confirm.json`<br>`run/guard.json` |
| 33 | 下单确认 | GET /prod/items/{itemId}/skus | 受限 | L292、L303 | 2 张 | `run/confirm.json` |
| 34 | 下单确认 | POST /trade/orders | 通过 | L297、L298、L300、L302 | 3 张 | `run/confirm.json` |
| 35 | 下单确认 | GET /trade/orders/{orderId} | 受限 | L278、L285、L298 | 1 张 | `run/confirm.json` |
| 36 | 下单确认 | POST /trade/orders/{orderId}/pay | 受限 | L278、L285、L298 | 1 张 | `run/confirm.json` |
| 37 | 我的订单 | GET /trade/orders | 受限 | L315、L330、L332、L334、L550 | 4 张 | `run/orderlist.json`<br>`run/guard.json` |
| 38 | 我的订单 | GET /trade/orders/{orderId} | 受限 | L337 | 1 张 | `run/orderlist.json` |
| 39 | 我的订单 | GET /trade/orders/{orderId}/events | 受限 | L338 | 1 张 | `run/orderlist.json` |
| 40 | 我的订单 | POST /trade/orders/{orderId}/cancel | 未通过 | L323、L330、L334 | 2 张 | `run/orderlist.json` |
| 41 | 我的订单 | POST /trade/orders/{orderId}/accept | 未通过 | L323、L330、L334 | 2 张 | `run/orderlist.json` |
| 42 | 评价 | GET /trade/orders/{orderId} | 通过 | L379、L381、L558 | 3 张 | `run/review.json`<br>`run/guard.json` |
| 43 | 评价 | POST /trade/orders/{orderId}/review | 未通过 | L372、L379 | 1 张 | `run/review.json` |
| 44 | 全局/会话层 | POST /acc/auth/miniprogram/refresh | 通过 | L392、L394、L396 | 2 张 | `run/assistant-wallet.json` |

### 4.2 受限 / 未通过逐条原因

| 序号 | 页面 | 接口 | 结论 | 原因 |
|---:|---|---|---|---|
| 4 | 找好店 | GET /cred/merchants | 受限 | 加载更多入口未渲染：total=8 ≤ pageSize=20，hasMore=false，onLoadMore/retryLoadMore 不可触发；已验正常、关键词/品类/最低分筛选、非法分就地提示不发请求、空态→清除、错误→重试、401+2001 回登录、卡片跳转。 |
| 6 | 我的 | GET /cred/score/mine | 受限 | 预期 404+3006（账户无信用档案）未触发：当前种子账号有信用分，无可用无档案账号且未改数据；已验 200、错误→重试、401+2001 回登录。 |
| 8 | 我的 | GET /acc/wallet/flows | 受限 | 当前月 0 条，加载更多入口不渲染，onLoadMore 未触发；已验 200、切月 2026-11、空态刷新、错误→重试、401+2001。 |
| 11 | 登录页 | POST /acc/auth/miniprogram/login | 受限 | 仅验证成功路径 200/0（W140 与本轮 H5）；票据无效/已消费的 401+2001 未触发（不重复解验证码）；微信开发者工具端未走查。 |
| 13 | 一店一档 | GET /cred/merchants/{id}/price | 受限 | 已验 200、失败→重试；401 未观察（失效令牌时主信息 401 即回登录，未到价目表）；价目表 404 未触发。 |
| 14 | AI 助手 | POST /assist/chat | 受限 | 成功路径已验证：推荐 5 卡+25 理由、投诉/订单等应答与动作卡；chat 自身 401 未观察（失效令牌时仅 quick-actions 发出 401 并回登录）；401 通用机制见 392→394。 |
| 15 | AI 助手 | POST /assist/navigate | 未通过 | 点击「打开我的钱包」动作卡后提示「没找到可跳转的页面，换个说法」，全日志无 /assist/navigate 请求。根因：后端 build_actions() 给出 PC 路径（如 /wallet），前端 isNavigableRoute() 要求 /pages/ 前缀，校验失败直接 not-found，不调用接口；接口 401/200 均未验证。 |
| 17 | AI 助手 | POST /assist/recommend | 受限 | 助手页无 /assist/recommend 模板/生命周期入口，本轮未发出该请求；对话内推荐卡由 /assist/chat 提供（5 卡+25 理由），故该接口 200/401 均未验证；首页 /assist/recommend 见序号 3。 |
| 18 | 商户 OCR | POST /aicore/ocr/uploads | 受限 | 上传签发 200/0 并直传 mock OSS 200；401 未观察（失效令牌时页面守卫先回登录，未见 uploads 请求）。真实 OSS 未接入（F4/G-1 仍开），仅带 aicore_redactions 声明的 143B 测试 PNG，非真机。 |
| 19 | 商户 OCR | POST /aicore/ocr/tasks/{taskId}/adopt | 受限 | 采纳 200/0（adopted:true）；401 未观察。识别为 mock 哈希模拟值、真实视觉检测未接入、仅带声明的测试 PNG、非真机；两轮任务均采纳，任务状态已变更且无撤销 API。 |
| 20 | 商户 OCR | POST /aicore/ocr | 受限 | 提交 202/0，任务最终 SUCCEEDED（5 字段）；401 未观察。mock 通道 + 本地替身对象存储 + 带声明测试图，真实 OSS/真实视觉检测未接入、非真机。 |
| 21 | 商户 OCR | GET /aicore/tasks/{taskId} | 受限 | 轮询到终态 200/0、SUCCEEDED；401 未观察；识别为 mock 哈希模拟值。 |
| 22 | 商户 OCR | POST /aicore/ocr/tasks/{taskId}/corrections | 受限 | mock 识别结果 dataTier=confirm，页面未渲染 correct 档纠错入口，未发出 corrections 请求；该接口 200/401 均未验证。 |
| 23 | 实时物流 | GET /delivery/orders/{orderId}/rider-location | 未通过 | 预期 422+3007（终止轮询）未验证；实测 404+3006 后每 2s 继续轮询（349–360），缺参页仍见旧订单请求（368/370）；隔离复核时登录态过期被守卫送回登录页（566 起仅 captcha），缺参页是否残留旧轮询未定论。无可用的配送中/非配送中订单，未造数据。 |
| 24 | 实时物流 | GET /delivery/orders/{orderId}/track | 受限 | 仅有 404+3006（对象不存在），未获 200 轨迹，也未观察 401；无配送中订单，未改数据。同上，缺参页隔离复核因登录态过期未成功。 |
| 30 | 秒杀会场 | POST /prod/seckill/activities/{actId}/order | 未通过 | 未点击「立即抢购」。源码 use-seckill.ts:548-593 在 purchase() 内先 deductWithReplay 扣减库存，再校验收货人/电话/地址；当前收货信息为空，点击会先扣库存并生成 pendingIntents，且无撤销。为避免不可逆数据变更未执行，3007（售罄/未开始/超限购）与 401 均未验证，未造数据。 |
| 31 | 秒杀会场 | POST /trade/orders | 未通过 | 同上，未执行抢购，未发出该秒杀下单请求；401/200/3007 均未验证。日志 298 的 401 来自下单确认页（序号 34），不能作为本行证据。 |
| 33 | 下单确认 | GET /prod/items/{itemId}/skus | 受限 | 成功 200 已验证；401 未观察（item 401 经 refresh 后继续成功，未让 skus 单独遇 401）；未造单。 |
| 35 | 下单确认 | GET /trade/orders/{orderId} | 受限 | 未创建订单，未进入订单金额重读/支付页，该请求未触发；200/401 均未验证。 |
| 36 | 下单确认 | POST /trade/orders/{orderId}/pay | 受限 | 未创建订单，未进入支付，pay 未触发；200/401 均未验证。 |
| 37 | 我的订单 | GET /trade/orders | 受限 | 200、status=PAID 筛选、401+2001 已验证；加载更多入口未渲染（仅 2 条，页面「没有更多了」），onLoadMore 未触发。 |
| 38 | 我的订单 | GET /trade/orders/{orderId} | 受限 | 展开详情 GET 200/0；401 未单独观察（守卫在列表 401 即回登录）；详情失败重试未触发。 |
| 39 | 我的订单 | GET /trade/orders/{orderId}/events | 受限 | 展开详情 GET events 200/0；401 未单独观察；空态动作/重试未触发。 |
| 40 | 我的订单 | POST /trade/orders/{orderId}/cancel | 未通过 | 为避免订单状态不可逆变更，未点击取消；401/200 均未验证，未造数据、未改 DB。 |
| 41 | 我的订单 | POST /trade/orders/{orderId}/accept | 未通过 | 未点击验收（两个订单均为 PAID，避免状态变更）；3007 非待验收与 401/200 均未验证。 |
| 43 | 评价 | POST /trade/orders/{orderId}/review | 未通过 | 无 COMPLETED（已收货）订单，评价页不渲染表单与「提交评价」按钮，POST review 未发出；401/200 均未验证，未造数据。 |

### 4.3 重点证据

- **07 推荐卡**（序号 14，受限；`/assist/chat` 自身的 401 未观察）：`POST /assist/chat` 200 code=0（L170；L171 为 OPTIONS）；`run/assistant-probe.json` 的 `assistant-chat-recommend.result` 回读 `cards:5`、`reasons:25`、`cardReasonCounts:[5,5,5,5,5]`、`sources:["chat-reply"]`。截图 `assistant-recommend.png`（未经人工目视核对）。
- **08/OCR 链路**（序号 18–22，均受限）：两轮 uploads→ocr→task→adopt。第二轮完整链路：`POST /api/v1/aicore/ocr/uploads` 200 code=0（L432）、`POST /aicore/mock-oss/...` 200 code=0（L433，Signature 已脱敏）、`OPTIONS mock-oss` 204（L434）、`POST /api/v1/aicore/ocr` 202 code=0（L437）、任务 `GET` 200 code=0 终态 `SUCCEEDED`（L439，`run/ocr.json` 5 个字段）、`POST .../adopt` 200 code=0 `adopted:true`（L442）。第一轮见 L417–L426（uploads 200、POST ocr 202、任务 200、adopt 200）。`ocr-corrections` 在 L428 与 L444 只有 STEP、无请求（`dataTier=confirm`，未渲染 corrections 入口）。两轮 OCR 任务均已 adopt，产生任务状态变化，**无撤销 API，未回滚**。
- **受限边界（不得越过）**：① 真实 OSS 未接入（F4/G-1 仍开）；② 真实视觉检测未接入，识别为 mock 哈希模拟值；③ 仅带 `aicore_redactions` 声明的专用测试 PNG；④ 仅宿主 aicore mock 口径、非真机（W160 的 8.3b 容器内 08 未重跑、未参与本单结论）；⑤ 4.2 口径的 aicore 窗口期临时注入 mock 地址；⑥ 01 为 Bot 位图转写、非真人读图。第 18–22 条逐条已记受限原因。
- **序号 15 缺陷**：点击「打开我的钱包」动作卡后提示「没找到可跳转的页面，换个说法」，570 行日志无 `/assist/navigate`；根因 `build_actions()` 给出 PC 路径（如 `/wallet`），前端 `isNavigableRoute()` 要求 `/pages/` 前缀，校验失败即 not-found，接口 200/401 均未验证。
- **序号 23**：`GET logistics` 404+3006（L349/L351）后页面每 2s 继续轮询（L353–L360）；缺参页仍发旧订单请求（L368/L370）；隔离复核因登录态过期，566 行起只见 captcha、未形成结论。422/3007 未验证。
- **未执行不可逆操作**：秒杀「立即抢购」未点（源码先扣库存后校验收货信息，收货信息为空，会生成 pendingIntents 且无撤销）；订单「取消」「验收」未点（会改变订单状态）；评价无 COMPLETED 订单，不渲染提交表单；均未造数据。对应序号 30/31/40/41/43 记未通过。

## 5. 截图清单（73 张，全部未经人工目视核对）

| # | 文件 | 标注 |
|---:|---|---|
| 1 | `screenshots/assistant-complaint.png` | 未经人工目视核对 |
| 2 | `screenshots/assistant-order.png` | 未经人工目视核对 |
| 3 | `screenshots/assistant-ready.png` | 未经人工目视核对 |
| 4 | `screenshots/assistant-recommend.png` | 未经人工目视核对 |
| 5 | `screenshots/assistant-wallet-action.png` | 未经人工目视核对 |
| 6 | `screenshots/assistant-wallet-clicked.png` | 未经人工目视核对 |
| 7 | `screenshots/confirm-401-login.png` | 未经人工目视核对 |
| 8 | `screenshots/confirm-filled.png` | 未经人工目视核对 |
| 9 | `screenshots/confirm-ready.png` | 未经人工目视核对 |
| 10 | `screenshots/home-account-error.png` | 未经人工目视核对 |
| 11 | `screenshots/home-account-retried.png` | 未经人工目视核对 |
| 12 | `screenshots/home-ready.png` | 未经人工目视核对 |
| 13 | `screenshots/home-recommend-error.png` | 未经人工目视核对 |
| 14 | `screenshots/home-recommend-retried.png` | 未经人工目视核对 |
| 15 | `screenshots/home-redblack-error.png` | 未经人工目视核对 |
| 16 | `screenshots/home-redblack-retried.png` | 未经人工目视核对 |
| 17 | `screenshots/item-main-error.png` | 未经人工目视核对 |
| 18 | `screenshots/item-main-retried.png` | 未经人工目视核对 |
| 19 | `screenshots/item-ready.png` | 未经人工目视核对 |
| 20 | `screenshots/item-sku-reviews-error.png` | 未经人工目视核对 |
| 21 | `screenshots/item-sku-reviews-retried.png` | 未经人工目视核对 |
| 22 | `screenshots/login-merchant-landed.png` | 未经人工目视核对 |
| 23 | `screenshots/logistics-missing-isolated.png` | 未经人工目视核对 |
| 24 | `screenshots/logistics-missing.png` | 未经人工目视核对 |
| 25 | `screenshots/logistics-ready.png` | 未经人工目视核对 |
| 26 | `screenshots/logistics-retry.png` | 未经人工目视核对 |
| 27 | `screenshots/mine-error.png` | 未经人工目视核对 |
| 28 | `screenshots/mine-month-empty.png` | 未经人工目视核对 |
| 29 | `screenshots/mine-month-refreshed.png` | 未经人工目视核对 |
| 30 | `screenshots/mine-ready.png` | 未经人工目视核对 |
| 31 | `screenshots/mine-retried.png` | 未经人工目视核对 |
| 32 | `screenshots/ocr-confirmed.png` | 未经人工目视核对 |
| 33 | `screenshots/ocr-ready.png` | 未经人工目视核对 |
| 34 | `screenshots/ocr-result.png` | 未经人工目视核对 |
| 35 | `screenshots/ocr-uploaded.png` | 未经人工目视核对 |
| 36 | `screenshots/orderlist-detail.png` | 未经人工目视核对 |
| 37 | `screenshots/orderlist-loadmore.png` | 未经人工目视核对 |
| 38 | `screenshots/orderlist-paid.png` | 未经人工目视核对 |
| 39 | `screenshots/orderlist-ready.png` | 未经人工目视核对 |
| 40 | `screenshots/rankings-black.png` | 未经人工目视核对 |
| 41 | `screenshots/rankings-category.png` | 未经人工目视核对 |
| 42 | `screenshots/rankings-empty-action.png` | 未经人工目视核对 |
| 43 | `screenshots/rankings-empty.png` | 未经人工目视核对 |
| 44 | `screenshots/rankings-error.png` | 未经人工目视核对 |
| 45 | `screenshots/rankings-page2.png` | 未经人工目视核对 |
| 46 | `screenshots/rankings-person.png` | 未经人工目视核对 |
| 47 | `screenshots/rankings-ready.png` | 未经人工目视核对 |
| 48 | `screenshots/rankings-retried.png` | 未经人工目视核对 |
| 49 | `screenshots/review-back.png` | 未经人工目视核对 |
| 50 | `screenshots/review-missing.png` | 未经人工目视核对 |
| 51 | `screenshots/review-ready.png` | 未经人工目视核对 |
| 52 | `screenshots/seckill-detail-error.png` | 未经人工目视核对 |
| 53 | `screenshots/seckill-detail-retried.png` | 未经人工目视核对 |
| 54 | `screenshots/seckill-list-error.png` | 未经人工目视核对 |
| 55 | `screenshots/seckill-ready.png` | 未经人工目视核对 |
| 56 | `screenshots/seckill-selected.png` | 未经人工目视核对 |
| 57 | `screenshots/shopdetail-main-error.png` | 未经人工目视核对 |
| 58 | `screenshots/shopdetail-main-retried.png` | 未经人工目视核对 |
| 59 | `screenshots/shopdetail-missing.png` | 未经人工目视核对 |
| 60 | `screenshots/shopdetail-notfound.png` | 未经人工目视核对 |
| 61 | `screenshots/shopdetail-price-error.png` | 未经人工目视核对 |
| 62 | `screenshots/shopdetail-price-retried.png` | 未经人工目视核对 |
| 63 | `screenshots/shopdetail-ready.png` | 未经人工目视核对 |
| 64 | `screenshots/shops-cleared.png` | 未经人工目视核对 |
| 65 | `screenshots/shops-empty.png` | 未经人工目视核对 |
| 66 | `screenshots/shops-error.png` | 未经人工目视核对 |
| 67 | `screenshots/shops-filter-category.png` | 未经人工目视核对 |
| 68 | `screenshots/shops-filter-keyword.png` | 未经人工目视核对 |
| 69 | `screenshots/shops-filter-minscore.png` | 未经人工目视核对 |
| 70 | `screenshots/shops-minscore-invalid.png` | 未经人工目视核对 |
| 71 | `screenshots/shops-open-detail.png` | 未经人工目视核对 |
| 72 | `screenshots/shops-ready.png` | 未经人工目视核对 |
| 73 | `screenshots/shops-retried.png` | 未经人工目视核对 |

- 已排除：`login-merchant-filled.png`（含已消费验证码）；`dbg-*`、`g1-*` 等调试/准备截图不纳入本清单。
- 73 张均为自动化截图，未作人工目视核对；缩略图不作为视觉判定依据。

## 6. 运行记录（21 份）

| 文件 | 用途 |
|---|---|
| `run/assistant-probe.json` | 助手对话推荐卡、投诉/订单快捷卡等 |
| `run/assistant-probe2.json` | 助手补充探针 |
| `run/assistant-probe3.json` | 助手补充探针 |
| `run/assistant-probe4.json` | 助手补充探针 |
| `run/assistant-wallet.json` | 「打开我的钱包」动作卡（序号 15 缺陷） |
| `run/confirm.json` | 下单确认页、401 守卫与刷新失败 |
| `run/guard.json` | 各页会话失效守卫（401+2001 回登录） |
| `run/home.json` | 首页加载、推荐卡、异常/重试 |
| `run/item.json` | 商品详情、SKU、401→refresh→重试 |
| `run/login-merchant.json` | 常规验证码登录成功轮 |
| `run/logistics-isolate.json` | 物流隔离复核（登录态过期失败） |
| `run/logistics.json` | 物流 404+3006 及轮询、缺参页 |
| `run/mine.json` | 我的页加载、切月、空态、重试 |
| `run/ocr.json` | 商户证照 OCR 两轮（upload/ocr/task/adopt/纠错缺入口） |
| `run/orderlist.json` | 我的订单加载、筛选、加载更多 |
| `run/rankings.json` | 红黑榜筛选、分页、重试 |
| `run/review.json` | 评价页/订单详情/401 守卫 |
| `run/seckill.json` | 秒杀会场列表、详情、未点击抢购 |
| `run/shopdetail-notfound.json` | 一店一档合法格式不存在商户 404+3006 |
| `run/shopdetail.json` | 一店一档详情、SKU、价目表、重试 |
| `run/shops.json` | 找好店筛选/清空/重试/空态回跳 |

## 7. 失败轮 / 偏差 / 未覆盖（原样保留）

- **MP 端全部未验证**：FreeMB 2463（开工）/ 过程最低 1939 / 收尾 2600，均 < 4096；未开微信开发者工具、未构建 MP、未跑 automator（基础库 3.18.2 未验证）。所有条目结论仅覆盖 H5 端。
- **隔离复核失败**：`run/logistics-isolate.json` 因登录态过期，566 行起只见 captcha，物流隔离结论未形成。
- **422/3007 未触发**：全日志 0 条；涉及超限购/售罄/未开始等分支的条目不写通过。
- **未解验证码、未造数据**：受限登录票据/已消费验证码分支未重复解验证码；缺信用档案、配送中/已完成订单等数据不做 DB/种子修改；不可逆向操作未执行。
- **401 未单独观察**：多个受限条目只验证了 200 成功路径和刷新/守卫；这些条目标「受限」并写明 401 未观察，不推定为通过。
- **第一轮 OCR 的 mock-oss 捕获缺口**：L417–L426 只见 uploads 200→POST ocr 202，未见 mock-oss 行；第二轮 L432–L434 记录了 mock-oss 200/204。第一轮未捕获的原因未确认，未为此改代码/改日志。
- **登录验证码**：仅常规登录成功轮一次（L402 verify 200、L403 login 200；详 `run/login-merchant.json`）；验证码答案/票据未落盘；`login-merchant-filled.png` 因含已消费验证码已排除。
- **密钥脱敏**：`run/ocr.json` 4 处、日志 2 处 OSS `Signature` 改为 `[REDACTED:length=64]`；无 raw Signature。`run/login-merchant.json` 与日志 STEP 标题各保留 1 处公开演示账号手机号（3 处合计，派单明确给出、非密钥）。
- **截图**：73 张全部「未经人工目视核对」；未做 OCR/视觉扫描，缩略图不能作为通过依据。

## 8. 校验与 SHA 自检

### 8.1 两项校验（本轮实测）

```text
$ npx openspec validate --all --strict
Totals: 34 passed, 0 failed (34 items)
EXIT=0

$ node scripts/check-doc-consistency.mjs
PASS 19 / FAIL 0 / SKIP 3
无差异。
EXIT=0
```

### 8.2 inventory.md 回写（脚本 `scripts/fill-inventory-results.mjs`）

```text
改前：bytes=29506 lines=233 sha16=bc336beb211c9f90
改后：bytes=29395 lines=233 sha16=3bac49a5749fe15c
数据行：匹配 44/44；实际改动 44 行
结论直方图：{"通过":18,"未通过":7,"受限":19}
幂等复跑：bytes=29395 lines=233 sha16=3bac49a5749fe15c；实际改动 0 行
```

### 8.3 SHA256SUMS

`SHA256SUMS.txt` 用 node `crypto` 生成，覆盖除自身外的 **97** 个文件（本 INDEX、`SECRET-SCAN.txt`、1 份请求日志、21 份 run JSON、73 张截图），复算 **97/97 一致**。生成后不再修改上述 97 个文件；复算命令与结果见 `SHA256SUMS.txt` 与 `SHA256SUMS.verify.txt`。

### 8.4 密钥扫描

`SECRET-SCAN.txt`：jwt 0、Bearer 0、raw Signature 0、secret 赋值 0、test-answer 0、DEMO-ONLY 0、oss.example.com 0；`[REDACTED:length=64]` 6 处；公开演示账号手机号 3 处（非密钥，报告内已掩码）。扫描对象为本目录 INDEX + 日志 + 21 份 JSON 共 23 个文本文件；截图未 OCR。

## 9. 改动清单与边界

- 新增：`scripts/fill-inventory-results.mjs`、`成果/03-测试截图/inventory-results.json`、`docs/qa/w157-4.3-inventory-walk-20261221/`（本目录）。
- 回写：`成果/03-测试截图/inventory.md` **仅第 7 列**（改前/改后见 §8.2）；该文件在本仓库 git 状态为未跟踪（`??`），本轮不提交。
- 未改：后端/前端代码、PRD、specs/design、`docs/联调口径/*`、交付物、旧证据；未勾任何 tasks 复选框（`openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 的 4.3 仍为 `[ ]`）；未 commit（HEAD `97898e3`）。
- 未重启 9 个宿主服务、未动 5173/PID 1436、未动 DB/种子；未重跑 8.3b；未把 W160 的 8.3b 报告作为 4.3 结果。
- 临时脚本在 `.tmp/w157/`，不计入本目录 SHA。

## 10. 复现入口

```powershell
cd C:\soft\progrom\Livelihood-Platform
node scripts/fill-inventory-results.mjs
npx openspec validate --all --strict
node scripts/check-doc-consistency.mjs
# 证据复算：node .tmp/w157/verify-sha.mjs（或按 SHA256SUMS.txt 逐行复算）
```

---
本目录证据由 H5 端页面级走查产生；**不构成对 4.3 的验收判定**。
