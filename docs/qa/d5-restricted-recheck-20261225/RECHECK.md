# W223 · 25 条受限项补证复核 + 07 两条存疑标注核对

- 任务：W223（软件公司-产品经理派单，2026-12-25 09:47）
- 执行：软件公司-验收官，2026-12-25 09:47–10:4x（+08:00）
- 性质：**只读复核**。未改 `成果/07-成果展示.html`、未改 `docs/diagrams/`、未改业务代码 / PRD / specs / tasks / inventory，未勾 tasks，未 commit；未起容器栈、未构建、未压测、未开微信开发者工具、未重启任何服务。
- 本报告不判定 4.3 是否通过，不写「页面级通过」「整页全绿」「已验收」。

---

## 一、口径与来源（全部给到文件+行号）

### 1.1 25 条受限项清单的来源

| 内容 | 出处 |
|---|---|
| 「通过 18 条 / 受限 25 条 / 未通过 1 条，合计 44 条」 | `docs/qa/43-mp-walk-20261222b/INDEX.md:11` |
| 25 条编号（行内顺序） | `docs/qa/43-mp-walk-20261222b/INDEX.md:15`（汇总句在 `:12`）：MP-04、05、06、08、11、13、17、18、19、20、21、22、23、24、30、31、34、35、36、37、38、39、40、41、43 |
| 逐条受限依据 | `docs/qa/43-mp-walk-20261222b/INDEX.md:22-67` 表格（表头 `:22-23`，MP-04 起 `:27`，每条一行） |
| MP 序号 ↔ 清单页 / 页内序号 / 方法 / 接口 | `docs/qa/43-mp-walk-20261222/INDEX.md:99-143`（W183 逐条表；MP-23/24 两行在 `:107-108`） |
| 44 条静态清单原文 | `成果/03-测试截图/inventory.md` |

### 1.2 分组来源（G1/G2/G3/G4）

`docs/qa/w190-restricted25-evidence-plan-20261223/PLAN.md:11-16`（表头 `:11-12`，四组各一行）：

| 组 | 条目 | 数量 |
|---|---|---:|
| G1 样本缺失 | MP-04、05、06、08、23、24、37、40、41、43 | 10 |
| G2 分支未触发 | MP-11、13、35、36、38、39 | 6 |
| G3 缺陷阻塞 | MP-30、31、34 | 3 |
| G4 外部依赖 / 无入口 | MP-17、18、19、20、21、22 | 6 |

G1 + G2 = **16**，正对 `成果/07-成果展示.html:274` 说明列「G1 + G2 共 16 项中」；25 = 16 + G3 3 + G4 6。

### 1.3 W212 补证结果的位置与限制

- 汇总：`.tmp/w190/logs/w212-summary.md`（生成 2026-12-24T13:27:55.014+08:00）、`.tmp/w190/logs/w212-summary.json`；补跑汇总 `.tmp/w190/logs/w212-delivery-retry-summary.json`。
- 自述范围（`w212-summary.md:3-4`）：「API 级取证；页面级未做（本轮红线禁开微信开发者工具）」；每项小节首行亦写「记录：API 级 + 页面级未做」。
- **重要限制（本单发现）**：W212 的汇总与原始响应全部只在 `.tmp/w190/logs/` 下；`docs/qa/w190-restricted25-evidence-plan-20261223/evidence/`（`PLAN.md:94` 规定的位置；`:111` 的验收要求同样指向该目录）实际不存在（`ls` 实测无该目录），`docs/qa/` 下无 W212 报告。`.tmp/` 是仓库临时目录，按仓库规范会被清理——X=8 目前依赖临时目录里的文件，建议产品经理决定是否归档后再对外引用。

### 1.4 07 的位置

- `成果/07-成果展示.html:274`：`<td><span class="todo">待填 X / Y</span></td>`，说明列「G1 + G2 共 16 项中：补证通过 X 条、仍受限 Y 条」。
- `成果/07-成果展示.html:275`：G3（3 项）未做（缺陷阻塞）。
- `成果/07-成果展示.html:276`：G4（6 项）未做。
- `成果/07-成果展示.html:295`：信用分区块降级态。
- `成果/07-成果展示.html:296`：二次确认弹窗替身。

---

## 二、25 条逐条表

判定口径：**「API 级补证通过」= W212 在 2026-12-24 发出该请求，并有原始响应体与汇总里的断言记录，经本单重读原始 JSON 复核一致；「仍受限」= 无 W212 覆盖（含只有零散日志、无报告无断言的情况）。任何一条都不是页面级结论。**

| 编号 | 描述（清单页 / 接口，依据 W185 INDEX 行） | W212 覆盖 | 证据（路径:行号 + 原始响应） | 判定 | 备注 |
|---|---|---|---|---|---|
| MP-04 | 找好店 · 商户目录 `GET /cred/merchants`（列表仅 8 条 < pageSize 20，加载更多未渲染；`INDEX.md:27`） | 是 | `.tmp/w190/logs/w212-summary.md:59-72`；原始 `w212-mp04-merchants-p1.json`、`-p2.json` | API 级通过（页面级未取得） | 本单复核 p1 code=0/total=24/20 条；p2 code=0/total=24/4 条 |
| MP-05 | 红黑榜 · `GET /cred/redblack?type=MERCHANT&listType=RED`（筛选/翻页未在页面内点击；`INDEX.md:28`） | 是 | `w212-summary.md:8-22`；原始 `w212-mp05-redblack-p1.json`、`-p2.json` | API 级通过（页面级未取得） | 复核 p1 code=0/total=21/20 条、p2 code=0/total=21/1 条；name 抓取时已脱敏，12-25 02:00 刷新会覆写（`w212-summary.md:23`） |
| MP-06 | 我的 · 信用分 `GET /cred/score/mine`（404+3006「无档案」分支未触发；`INDEX.md:29`） | 是 | `w212-summary.md:135-142`；原始 `w212-mp06-score-mine-1003.json` | API 级通过（页面级未取得） | 复核 code=3006、message=对象不存在（1003 REGULATOR）；页面空态未实测，代码位置见第四节 |
| MP-08 | 我的 · 钱包流水 `GET /acc/wallet/flows`（当月 0 条，加载更多未渲染；`INDEX.md:31`） | 是 | `w212-summary.md:27-40`；原始 `w212-mp08-wallet-p1.json`、`-p2.json` | API 级通过（页面级未取得） | 复核 p1 total=21/20 条、p2 total=21/1 条；该接口无 404+3006 分支，PLAN 标「不适用」 |
| MP-11 | 登录 · `POST /acc/auth/miniprogram/login`（票据无效/已消费 401+2001 未触发；`INDEX.md:34`） | 否 | 无（W212 未发出该场景请求） | 仍受限 | G2 未做 |
| MP-13 | 一店一档 · 价目表 `GET /cred/merchants/{merchantId}/price`（401+2001、404+3006、失败重试未触发；`INDEX.md:36`） | 否 | 仅零散日志 `.tmp/w190/logs/mp-13-retry.json`（12-24 12:26，HTTP 404/code 3006，无报告无断言） | 仍受限 | 404 不等于所需的 401 分支 |
| MP-17 | 助手 · `POST /assist/recommend`（无入口，接口未发出；`INDEX.md:40`） | 否 | 无 | 仍受限 | G4：加入口属改前端，未授权 |
| MP-18 | 证照上传 · `POST /aicore/ocr/uploads`（真实 OSS 未接入，直传 ENOTFOUND；`INDEX.md:41`） | 否 | 无 | 仍受限 | G4：真实 OSS 未接入 |
| MP-19 | 证照上传 · `POST /aicore/ocr/tasks/{taskId}/adopt`（无 taskId；`INDEX.md:42`） | 否 | 无 | 仍受限 | G4：同上 |
| MP-20 | 证照上传 · `POST /aicore/ocr`（未到提交；`INDEX.md:43`） | 否 | 无 | 仍受限 | G4：同上 |
| MP-21 | 证照上传 · `GET /aicore/tasks/{taskId}`（无任务，未轮询；`INDEX.md:44`） | 否 | 无 | 仍受限 | G4：同上 |
| MP-22 | 证照上传 · `POST /aicore/ocr/tasks/{taskId}/corrections`（无任务；`INDEX.md:45`） | 否 | 无 | 仍受限 | G4：同上 |
| MP-23 | 实时物流 · `GET /delivery/orders/{orderId}/track`（无 D- 200 样本；`INDEX.md:46`） | 是 | `w212-summary.md:74-99`；原始 `w212-mp23-track-D301.json`、`-D302.json`、`w212-mp23-noparam-track.json`、`w212-retry-mp23-track-O301.json` | API 级通过（页面级未取得） | 复核 D301 code=0（第 3 次重试才 200，前两次 504/5002 原文保留）；O- 404/3006；无参 404/3006。观测：D301 `points=[]`（轨迹点为空），PLAN 判据只要求 HTTP 200 |
| MP-24 | 实时物流 · `GET /delivery/orders/{orderId}/rider-location`（无 200 样本；422+3007 未触发；`INDEX.md:47`） | 是 | `w212-summary.md:102-130`；原始 `w212-retry-mp24-riderloc-D301.json`、`-D302.json`、`-O301.json` | API 级通过（页面级未取得） | 复核 D301 code=0 但 data=null/message=位置暂不可用（降级）；D302 HTTP 422/code 3007/data.reason=LOCATION_NOT_VISIBLE；O- 404/3006 |
| MP-30 | 秒杀会场 · `POST /prod/seckill/activities/{actId}/order`（未点「立即抢购」，无凭证；`INDEX.md:53`） | 否 | 无 | 仍受限 | G3：缺陷阻塞，引票 W180-T2 |
| MP-31 | 秒杀会场 · `POST /trade/orders`（无秒杀凭证，未发出；`INDEX.md:54`） | 否 | 无 | 仍受限 | G3：同上 |
| MP-34 | 下单确认 · `POST /trade/orders`（两轮均 504/5002；`INDEX.md:57`） | 否 | 无（W212 未发该请求） | 仍受限 | G3：下单 504，引票 |
| MP-35 | 下单确认 · `GET /trade/orders/{orderId}`（无订单未触发；`INDEX.md:58`） | 否 | 无 | 仍受限 | G2 未做（G1 已造出订单，但 401 场景未构造） |
| MP-36 | 下单确认 · `POST /trade/orders/{orderId}/pay`（无订单未触发；`INDEX.md:59`） | 否 | 零散日志 `.tmp/w190/logs/mp-40-36-41.json`（12-24 12:15，pay 002 → 504/5002）、`mp-40-36-retry.json`（12-24 12:17，pay 002 → 200/0） | 仍受限 | **旁证未计入 X**：确有 200/0 原文，但无报告、无断言、不在 W212 汇总；建议产品经理决定是否补一份可核报告后改判 |
| MP-37 | 我的订单 · `GET /trade/orders`（仅 2 条，第 2 页未触发；`INDEX.md:60`） | 是 | `w212-summary.md:43-56`；原始 `w212-mp37-orders-p1.json`、`-p2.json` | API 级通过（页面级未取得） | 复核 p1 total=24/20 条、p2 total=24/4 条 |
| MP-38 | 我的订单 · `GET /trade/orders/{orderId}`（401+2001 与失败重试未单独触发；`INDEX.md:61`） | 否 | 无 | 仍受限 | G2 未做 |
| MP-39 | 我的订单 · `GET /trade/orders/{orderId}/events`（401、空态动作、重试未触发；`INDEX.md:62`） | 否 | 无 | 仍受限 | G2 未做 |
| MP-40 | 我的订单 · `POST /trade/orders/{orderId}/cancel`（两条均 PAID，按钮 disabled；`INDEX.md:63`） | 否 | 零散日志 `mp-40-36-41.json`（cancel 001 → 504/5002）、`mp-40-36-retry.json`（重试 → 422/3007） | 仍受限 | 无成功样本；日志无报告无断言，不计 X |
| MP-41 | 我的订单 · `POST /trade/orders/{orderId}/accept` + MFA（无 SHIPPED，MFA 无绑定接口；`INDEX.md:64`） | 否 | 零散日志 `mp-40-36-41.json`（accept 003 → 403/2003 MFA 未通过） | 仍受限 | **旁证未计入 X**：403+2003 与 PLAN 预期一致，但无报告、无断言；且 PLAN 判据另含「按钮可点」（页面级） |
| MP-43 | 评价 · `POST /trade/orders/{orderId}/review`（无 COMPLETED 样本，未发出；`INDEX.md:66`） | 是 | `w212-summary.md:144-159`、写后 DB 复核 `:168-174`；原始 `w212-mp43-review.json`、`w212-final-db-recheck.txt` | API 级通过（页面级未取得） | 复核 code=0、data.reviewId=`trev_129450073288347648`；trade.trade_review 0→1，库内行 reviewer_id=1001/reviewee_id=1002/rating=5 |

**计数核对**：覆盖 8 条（MP-04、05、06、08、23、24、37、43），未覆盖 17 条（MP-11、13、17、18、19、20、21、22、30、31、34、35、36、38、39、40、41），8 + 17 = 25 ✓。

---

## 三、X / Y 两个数字与定义句

### 3.1 25 条口径（本报告主口径）

- **X = 8 条**。定义句：**X 是「25 条受限项中，由 W212（2026-12-24）在 API 级发出请求、并有原始响应体与断言记录（HTTP 状态码 + 业务 code + total/条数）经本单重读复核一致的条数」，不含页面级，不含无报告的零散日志。**
- **Y = 17 条**。定义句：**Y 是「25 条中扣除 X 后仍受限的条数」，构成：G1 剩余 2（MP-40、MP-41）+ G2 未做 6（MP-11、13、35、36、38、39）+ G3 缺陷阻塞 3（MP-30、31、34）+ G4 外部依赖/无入口 6（MP-17~22）。**
- 校验：8 + 17 = 25；G1(10) = 8 通过 + 2 仍受限；G2(6) = 0 + 6。

### 3.2 16 条口径（G1 + G2，正对 07:274 说明列）

- **X = 8 条，Y = 8 条**（16 − 8）。
- 即：G1 10 项中 8 项 API 级通过、2 项仍受限；G2 6 项全部仍受限。

### 3.3 页面级

- **页面级补证通过：0 条。** 这一轮与 W212 均未开微信开发者工具（W212 自述见 `w212-summary.md:3`；本单硬约束禁开），因此 25 条中没有任何一条可以写成页面级通过。

### 3.4 建议 07:274 填法（纯文本，产品经理可直接贴；本单未改文件）

- 状态列建议：`API 级通过 8 / 仍受限 8（G1+G2 共 16 项）`
- 说明列建议：`G1+G2 共 16 项：API 级补证通过 8 条（MP-04/05/06/08/23/24/37/43）、仍受限 8 条（MP-40、MP-41、MP-11、MP-13、MP-35、MP-36、MP-38、MP-39）；25 条合计 API 级通过 8 条 / 仍受限 17 条（另 9 条为 G3 3 + G4 6，未排）。页面级 0 条。`
- 若表格列宽不够，可只留：`API 级 8 / 仍受限 8（16 项）；25 条合计 8 / 17；页面级 0`

### 3.5 旁证（未计入 X，供产品经理决定是否另立一单）

| 条目 | 日志 | 实测 | 为什么不计 X |
|---|---|---|---|
| MP-36 支付 | `.tmp/w190/logs/mp-40-36-retry.json` | pay 002 → HTTP 200/code 0（status=PAID） | 无报告、无断言、不在 W212 汇总；且 MP-36 的受限原因是 401 分支未触发，200 通过路径不等于该分支已补 |
| MP-41 确认收货 | `.tmp/w190/logs/mp-40-36-41.json` | accept 003 → HTTP 403/code 2003「MFA 未通过」 | 与 PLAN 预期一致，但同样无报告无断言；PLAN 判据另含页面按钮可点 |
| MP-40 取消 | 同上两份 | 首轮 504/5002，重试 422/3007 | 无成功样本 |
| MP-13 价目表 | `mp-13-retry.json` | HTTP 404/code 3006 | 所需的是 401+2001 分支 |

时间戳与条目数已在本单逐份读取核对（`mp-40-36-41.json` 3 条、`mp-40-36-retry.json` 2 条、`mp-13-retry.json` 1 条）。

---

## 四、07:295「信用分区块降级态」核对

原文（`成果/07-成果展示.html:295`）：「**信用分区块降级态**：无数据时的降级展示已实现，未做端到端实测。」

### 4.1 代码核对（均按当前工作区文件，sha256 见附录 B）

| 事实 | 位置 |
|---|---|
| 信用分区块用 `DataState` 包裹，接 `state` / `errorKind` / `permissionReason`（加载、失败、无权限三态由组件统一渲染） | `apps/miniprogram/src/pages/mine/MineView.vue:37-42` |
| 「无档案」空态面板：标题「暂无信用档案」+ 说明「完成实名认证并产生交易或服务记录后…」，`data-region="score-empty"`，且**不给重试按钮**（注释写明系 ruling / 设计 D6） | `apps/miniprogram/src/pages/mine/MineView.vue:43-53` |
| 404 + 3006 的判定：`failure.status === 'ready'` 时 `score.data = null`、`score.archiveMissing = true`，不落 error 态 | `apps/miniprogram/src/pages/mine/use-mine.ts:287-292`（`data=null` 在 `:290`、`archiveMissing=true` 在 `:291`；整段 try/catch 为 `:279-294`） |
| 扣分明细为空时的行内空态「暂无扣分」 | `apps/miniprogram/src/pages/mine/MineView.vue:77-84` |
| `DataState` 四态实现：loading `/` empty `/` error `/` forbidden，其余走默认插槽 | `apps/miniprogram/src/components/states/DataState.vue:5`、`:30`、`:40`、`:48`、`:55` |
| 单测已覆盖：无档案时 `status=ready`、`archiveMissing=true`，渲染 `[data-region="score-empty"]`、不渲染 `score`、文本含「暂无信用档案」「实名认证」 | `apps/miniprogram/src/pages/mine/MineView.spec.ts:162-172`；状态机侧 `apps/miniprogram/src/pages/mine/use-mine.spec.ts:353-368` |

### 4.2 「未做端到端实测」是否仍成立

**仍成立。** 依据：

1. 4.3 走查中 MP-06 只取到 200/0 的「有档案」态（`docs/qa/43-mp-walk-20261222b/INDEX.md:29`：score 首轮 504/5002、重试 200/0，404+3006 分支未触发），无档案空态没有页面证据。
2. 本轮与 W212 均未开微信开发者工具（`w212-summary.md:3`）；W212 只在 1003 账号上取到接口层 404+3006（`w212-summary.md:135-142`，`w212-mp06-score-mine-1003.json`），那是接口响应，不是页面渲染证据。
3. 现有覆盖只有上述单测（Vue 挂载级），不是端到端。

### 4.3 判定与建议文案

**判定：成立（建议补出处，不必改结论）。** 唯一可收紧的是「降级展示」这个说法——代码里是「无档案空态」+ `DataState` 的失败/无权限态，建议把出处写上。

建议替换文案（一句话，纯文本，可直接贴）：

> **信用分区块降级态**：无档案（404+3006）时渲染「暂无信用档案」空态（`MineView.vue:43-53`，判定分支 `use-mine.ts:287-292`），加载/失败/无权限由 `DataState` 统一承担（`DataState.vue:5/30/40/48`）；仅有单测（`MineView.spec.ts:162-172`、`use-mine.spec.ts:353-368`），端到端页面级未实测。

---

## 五、07:296「二次确认弹窗替身」核对

原文（`成果/07-成果展示.html:296`）：「**二次确认弹窗替身**：小程序内二次确认以替身实现，非原生模态。」

### 5.1 代码核对

| 事实 | 位置 |
|---|---|
| 全仓小程序端只有一处二次确认：助手动作帧跳转前的确认 | `apps/miniprogram/src/pages/assistant/action-frame.ts:192-195`（`if (target.needConfirm) { const confirmed = await deps.confirm(...) }`） |
| 运行时实现是 `uni.showModal`（uni-app 封装，编译到小程序即原生 `wx.showModal`），带标题「确认跳转」、确认/取消按钮，取消与失败一律不跳（fail closed） | `apps/miniprogram/src/pages/assistant/navigation-deps.ts:6`（注释）、`:16`（标题）、`:26-35`（`uni.showModal({...})`） |
| 「替身」的实际出处：自动化走查里用 `mockWxMethod('showModal', {confirm:true})` 自动确认，**没有点真弹窗**；MP-15 报告把它列为必须披露的四点之一 | `docs/qa/43-mp15-rewalk-20261223/INDEX.md:50`；另见 `docs/qa/43-mp15-rewalk-20261223/MP-15-STATUS-AMENDMENT-PROPOSAL.md:48` |
| 订单页的取消 / 确认收货**没有二次确认**：按钮直接绑定动作，无 `showModal` 调用 | `apps/miniprogram/src/pages/order/list.vue:69-84`（两个按钮，`@click` 在 `:73`/`:81`）、`:363-369`（直接 `void cancel(orderId)` / `void accept(orderId)`）；`grep showModal` 在 `pages/order/` 下 0 命中 |

### 5.2 判定

**判定：表述不准。** 理由：

1. 产品实现**就是原生模态** `uni.showModal`（→`wx.showModal`），不是替身；
2. 「替身」只存在于自动化走查（`mockWxMethod`），是被测手段的替身，不是产品实现的替身；
3. 原文「非原生模态」与代码相反，会被读成「产品里没有真弹窗」，属实质性错误表述；
4. 若这条本意指订单取消/确认收货的二次确认，则小程序里根本没有二次确认（`list.vue` 直接提交），也不是「替身实现」。

### 5.3 建议替换文案（一句话，纯文本，可直接贴）

> **二次确认弹窗**：实现为原生 `uni.showModal`（→`wx.showModal`，`navigation-deps.ts:26-35`，触发点 `action-frame.ts:192-195`）；「替身」只出现在自动化走查里——用 `mockWxMethod('showModal', {confirm:true})` 自动确认、未点真弹窗（`docs/qa/43-mp15-rewalk-20261223/INDEX.md:50`）；订单取消/确认收货无二次确认。

---

## 六、口径与编号不一致（须在对外材料里避开）

`docs/qa/43-mp-walk-20261222/INDEX.md:107-108`（W183 表）把 **MP-23 记为 rider-location、MP-24 记为 track**；而 `docs/qa/43-mp-walk-20261222b/INDEX.md:46-47`（W185 台账）的受限依据是 **MP-23 讲 track 的 `D-2026122201` 504/5002、MP-24 讲 422+3007（rider-location 的状态分支）**。W212 采用后者（MP-23=track、MP-24=rider-location）。

本报告采用 **台账 + W212 一致** 的口径；W183 表属旧口径错位。对外只写 MP 编号、不写「第几张图第几个接口」即可规避。

---

## 七、未取得项（照实写）

1. **页面级证据：0 条**，未取得（本轮硬约束禁开微信开发者工具；W212 同）。
2. **G2 6 条（MP-11、13、35、36、38、39）的 401+2001 / 失败重试分支：未取得**（W212 未做 G2）。
3. **MP-40、MP-41 的可核报告：未取得**（只有零散日志，无报告无断言；MP-36 的 200/0 同理）。
4. **W212 在 `docs/qa/` 下的归档报告：未取得**（`PLAN.md:94` 要求的 `evidence/` 目录不存在，证据只在 `.tmp/w190/logs/`）。
5. **MP-23 的轨迹点：未取得**（`w212-mp23-track-D301.json` 返回 `points: []`；判据只要求 HTTP 200，故不改变判定，但「有轨迹可看」这一点没有证据）。
6. **`npx openspec validate` / `node scripts/check-doc-consistency.mjs`：未执行**（本单只读、未改任何规格或文档一致性相关文件；且本单硬约束不含构建与校验作业）。

---

## 八、只读与资源

### 8.1 开工内存实测（2026-12-25 09:47，脚本 `.tmp/memprobe/mem.ps1`）

三行汇总与 TOP 进程组原值（该次运行未把完整表格另存为文本，以下为当时的整份记录）：

```
TOTAL_GiB=16  FREE_GiB=4.66  USED_GiB=11.34
--- TOP process groups by WorkingSet ---
DSH NEXT 16 个 3951 MB
java 7 个 2087 MB
vmmem 1 个 1697 MB
svchost 69 个 964 MB
chrome 9 个 519 MB
MsMpEng 1 个 439 MB
com.docker.backend 313 MB
--- node processes (DSH sessions / workers) ---
17872 57 MB 09:22:38
19260 50 MB 18:40:38
```

### 8.2 收尾内存实测（2026-12-25 10:3x，同一脚本，整份输出未截断）

```
TOTAL_GiB=16  FREE_GiB=4.2  USED_GiB=11.8
--- TOP 15 process groups by WorkingSet ---

Name                Count WS_MB
----                ----- -----
DSH NEXT               18  4352
java                    7  2070
vmmem                   1  1699
svchost                69   961
chrome                  9   529
MsMpEng                 1   437
com.docker.backend      2   323
conhost                16   256
Docker Desktop          5   225
python                  4   168
explorer                1   153
PhoneExperienceHost     1   142
dwm                     1   135
powershell              2   128
meshcall-router         2   112


--- node processes (DSH sessions / workers) ---

   Id WS_MB StartTime
   -- ----- ---------
17872    57 09:22:38 
19260    50 18:40:38 
```

### 8.3 只读与残留

- `git status --porcelain` 开工时 **294** 项既有未提交修改（本单未产生任何源码/文档改动；新增文件仅本报告目录）。
- `.tmp/w223/` 仅放本单核对用的 `cited-sha256.txt`，收尾删除，残留 0。
- 未起容器栈、未构建、未压测、未开微信开发者工具、未重启服务、未查库（本单一律读文件即可，无 SQL 需求）。开工与收尾 `java`（7 个，2087→2070 MB）、`vmmem`（1697→1699 MB）、`com.docker.backend`（313→323 MB）基本持平，说明容器栈是既有运行、本单未动它。

---

## 附录 A：本单重读的 W212 原始 JSON（字段级复核）

| 文件 | 复核字段 | 实测 |
|---|---|---|
| `w212-mp05-redblack-p1.json` / `-p2.json` | code / data.total / data.list 长度 | 0 / 21 / 20；0 / 21 / 1 |
| `w212-mp08-wallet-p1.json` / `-p2.json` | code / data.total / 长度 | 0 / 21 / 20；0 / 21 / 1 |
| `w212-mp37-orders-p1.json` / `-p2.json` | code / data.total / 长度 | 0 / 24 / 20；0 / 24 / 4 |
| `w212-mp04-merchants-p1.json` / `-p2.json` | code / data.total / 长度 | 0 / 24 / 20；0 / 24 / 4 |
| `w212-mp06-score-mine-1003.json` | code / message | 3006 / 对象不存在 |
| `w212-mp23-track-D301.json` | code / data.orderId / points | 0 / D-W190-2026122301 / [] |
| `w212-retry-mp24-riderloc-D302.json` | code / data.reason | 3007 / LOCATION_NOT_VISIBLE |
| `w212-mp43-review.json` | code / data.reviewId | 0 / trev_129450073288347648 |

以上与 `w212-summary.md` 对应小节的断言一致（小节行号见第二节表格）。

## 附录 B：引用文件 sha256（复核时点）

```
c80fd2a64c79d8b64ea4f55d4bd15231c6dede569da3970f35939017e4545b4f  apps/miniprogram/src/pages/mine/MineView.vue
0bfaf7d586cd61118260bac67947ca094e6db6ef5524f7c7e1c2d4e002053389  apps/miniprogram/src/pages/mine/use-mine.ts
21a812b87f6831a14a94932e9b0a7ef5f568514ad617d96d40a4c5782ce400a7  apps/miniprogram/src/components/states/DataState.vue
65d2e83797f9fa2aa963eeb319e5c10faea8780c7155eeb748ba5393f1cb5636  apps/miniprogram/src/pages/assistant/navigation-deps.ts
bf259d3bb699e3e6013ba2d4a17afebd1f1c16b1d04d1a0fb9eaacedfc348263  apps/miniprogram/src/pages/assistant/action-frame.ts
319a27b2be202efb2edc99a523bcc217e12e51e69f8e2ae620aff5c2737e4911  apps/miniprogram/src/pages/order/list.vue
e30cb467e90b58da72e0c8661bb172e65f1859de9c4e7b43bf07847ef3007d8a  成果/07-成果展示.html
727c809004055eedfbe46fcc39386d4d0689c648b4b6935b53758dc9d939d18f  docs/qa/43-mp-walk-20261222b/INDEX.md
0b7e54213a7f878fbe8b86cef787b1050f29c93b11eb54d16eeb59e96c71103b  .tmp/w190/logs/w212-summary.md
```
