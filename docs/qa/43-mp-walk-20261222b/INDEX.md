# W185 阶段 B：4.3 清单小程序端（MP）44 条补走证据索引

- 工单：W182 / W184 / W185（阶段 B 由测试工程师独占执行）
- 时间窗：2026-12-22T09:13Z（开工基线）至 2026-12-22T13:26:57.508Z（收尾实测）
- 范围：`成果/03-测试截图/inventory.md` 与 `成果/03-测试截图/inventory-results.json` 同一批 44 条，只走 MP 端
- 平台：微信开发者工具 automator（仅宿主栈；非真机）
- 结论口径：每条只允许「通过 / 受限 / 未通过」三档；受限与未通过均不折算为通过
- 本轮不判定 4.3 是否验收，不替产品经理判通过

## 1. 44 条三档总览

**通过 18 条 / 受限 25 条 / 未通过 1 条，合计 44 条。**

- 通过（18）：MP-01、MP-02、MP-03、MP-07、MP-09、MP-10、MP-12、MP-14、MP-16、MP-25、MP-26、MP-27、MP-28、MP-29、MP-32、MP-33、MP-42、MP-44
- 受限（25）：MP-04、MP-05、MP-06、MP-08、MP-11、MP-13、MP-17、MP-18、MP-19、MP-20、MP-21、MP-22、MP-23、MP-24、MP-30、MP-31、MP-34、MP-35、MP-36、MP-37、MP-38、MP-39、MP-40、MP-41、MP-43
- 未通过（1）：MP-15

## 2. 逐条 INDEX

证据文件均相对本目录，主证据在 `mp/`。截图在 `shots/`，全部标注「未经人工目视核对」。

| 条目 | 三档 | 证据文件 | 一句话依据 |
| --- | --- | --- | --- |
| MP-01 | 通过 | `mp/MP-01-03-home.json` | 首页打开时 `GET /acc/me` 200/0。 |
| MP-02 | 通过 | `mp/MP-01-03-home.json` | 同一轮 `GET /cred/redblack?page=1&pageSize=5&listType=RED&type=MERCHANT` 200/0。 |
| MP-03 | 通过 | `mp/MP-03-home-recommend.json` | `POST /assist/recommend` 200/0，推荐卡渲染 5 条。 |
| MP-04 | 受限 | `mp/MP-04-shops-load.json`、`-empty`、`-clear`、`-clear2`、`-invalid-score` | 列表/筛选/空态/清除/非法分均 200；列表仅 8 条少于 pageSize=20，加载更多控件未渲染，未触发该分支。 |
| MP-05 | 受限 | `mp/MP-05-rankings-{default,category,category2,supplier,black-person,page2}.json` | 6 次请求均 200；各筛选/翻页通过 `relaunch` 查询参数进入，未在页面内点击筛选/翻页控件；未触发 401+2001 与失败重试。 |
| MP-06 | 受限 | `mp/MP-06-08-mine.json`、`mp/MP-06-08-mine-retry.json` | score 首轮 504/5002，重试 200/0；预期 404+3006「账户无信用档案」分支未触发。 |
| MP-07 | 通过 | `mp/MP-06-08-mine.json`、`mp/MP-06-08-mine-retry.json` | `GET /acc/wallet/summary` 200/0。 |
| MP-08 | 受限 | `mp/MP-06-08-mine.json`、`mp/MP-06-08-mine-retry.json` | `GET /acc/wallet/flows` 200/0，当月 0 条，加载更多未渲染；404+3006 空态未触发。 |
| MP-09 | 通过 | `mp/captcha-*.json`、`mp/login-capture-*.json` | 验证码页多次 `GET /acc/captcha` 200/0。 |
| MP-10 | 通过 | `mp/login-consumer*.json`、`mp/login-merchant.json` | `POST /acc/captcha/verify` 均 200/0。 |
| MP-11 | 受限 | `mp/login-consumer*.json`、`mp/login-merchant.json` | 仅验证了登录成功路径 200/0；票据无效/已消费的 401+2001 分支未触发。 |
| MP-12 | 通过 | `mp/MP-12-13-shop-detail.json`、`mp/MP-12-shop-m_9999.json`、`mp/MP-12-shop-m_none.json` | 首轮 401/2001→refresh 200/0→详情 200/0；`m_9999` 404/3006、`m_none` 400/1002 均符合分支。 |
| MP-13 | 受限 | `mp/MP-12-13-shop-detail.json` | 价目表 200/0；未触发 401+2001、404+3006 与失败重试。 |
| MP-14 | 通过 | `mp/MP-14-assistant-chat.json` | quick-actions 200/0，`POST /assist/chat` 200/0，回复与推荐渲染。 |
| MP-15 | 未通过 | `mp/MP-15-assistant-wallet.json`、`env/nacos-wallet-whitelist.txt` | 助手返回 `{"type":"NAVIGATE","route":"/wallet","needConfirm":true}`，点击后不跳转；运行态 Nacos 关闭，生效默认白名单的路由是字符串 `/wallet`，MP `isNavigableRoute` 只接受 `/pages/`，属真实缺陷。 |
| MP-16 | 通过 | `mp/MP-16-assistant-quick.json` | `GET /assist/quick-actions` 200/0，快捷动作渲染。 |
| MP-17 | 受限 | 无独立证据文件 | 助手页没有 `/assist/recommend` 模块入口，接口未发出。 |
| MP-18 | 受限 | `mp/MP-18-ocr-upload.json`、`mp/MP-18-22-failure.json`、`mp/MP-18-22-upload-failure.json` | 上传签发 401/2001→refresh→200；直传 `https://oss.example.com/...` 报 `uploadFile:fail getaddrinfo ENOTFOUND oss.example.com`（status=null），提交按钮保持禁用，OCR 链阻断。 |
| MP-19 | 受限 | `mp/MP-18-ocr-upload.json`、`mp/MP-18-22-failure.json`、`mp/MP-18-22-upload-failure.json` | 上传未成功，未到 adopt，无 taskId。 |
| MP-20 | 受限 | 同上 | 未到 `POST /aicore/ocr`，无提交。 |
| MP-21 | 受限 | 同上 | 无任务，未轮询 `GET /aicore/tasks/{taskId}`。 |
| MP-22 | 受限 | 同上 | 无任务，无 corrections。 |
| MP-23 | 受限 | `mp/MP-23-24-logistics-Dmissing.json`、`mp/MP-23-24-logistics-Omissing.json`、`mp/MP-23-24-logistics-missingparam.json` | `D-2026122201` track 504/5002、rider-location 404/3006；`O-2026122201` 两者均 404/3006；无 200 样本；无参请求未发出（requests=[]）。 |
| MP-24 | 受限 | 同上 | 缺有效 D-/O- 200 样本，422+3007「终止轮询」分支未触发。 |
| MP-25 | 通过 | `mp/MP-25-27-item-detail.json`、`mp/MP-25-27-item-detail-retry.json` | item 首轮 504/5002，重试 200/0。 |
| MP-26 | 通过 | `mp/MP-25-27-item-detail-retry.json` | `GET /prod/items/9001/skus` 200/0。 |
| MP-27 | 通过 | `mp/MP-25-27-item-detail-retry.json`、`mp/MP-25-27-item-retry-idx1.json` | reviews 首轮 504/5002，重试 200/0（空评价列表）。 |
| MP-28 | 通过 | `mp/MP-28-29-seckill.json`、`mp/MP-28-29-seckill-retry-idx1.json` | 活动列表首轮 504/5002，重试 200/0。 |
| MP-29 | 通过 | `mp/MP-28-29-seckill-retry-idx1.json`、`mp/MP-28-29-seckill-retry-idx3.json`、`mp/MP-29-seckill-select.json` | 活动详情 200/0，选中活动后页面显示收货信息。 |
| MP-30 | 受限 | `mp/MP-29-seckill-select.json` | 页面未点击「立即抢购」，路径阻塞；未产生秒杀下单请求。 |
| MP-31 | 受限 | `mp/MP-29-seckill-select.json` | 未产生秒杀凭证，`POST /trade/orders` 未发出。 |
| MP-32 | 通过 | `mp/MP-32-33-confirm.json`、`mp/MP-32-33-confirm-retry.json`、`mp/MP-32-33-confirm-third.json` | 确认页 item 首轮 504/5002，重试 200/0。 |
| MP-33 | 通过 | `mp/MP-32-33-confirm-retry.json` | `GET /prod/items/9001/skus` 200/0。 |
| MP-34 | 受限 | `mp/MP-34-create-order.json`、`mp/MP-34-create-order-retry.json` | `POST /trade/orders` 两轮均 504/5002，无 orderId，后续确认页分支无法继续。 |
| MP-35 | 受限 | 无独立证据文件 | 无订单，`GET /trade/orders/{orderId}` 未触发。 |
| MP-36 | 受限 | 无独立证据文件 | 无订单，`POST /trade/orders/{orderId}/pay` 未触发。 |
| MP-37 | 受限 | `mp/MP-37-orders.json`、`-introspect`、`-introspect2`、`-filter`、`-empty`、`-all` | 列表 200/0，PAID 筛选/空态已验；`-introspect` 首轮 401/2001→refresh 504/5002 属失败轮；列表仅 2 条，加载更多未渲染。 |
| MP-38 | 受限 | `mp/MP-38-39-order-detail.json`、`mp/MP-38-39-order-detail-collapse.json`、`mp/MP-40-41-43-disabled.json` | 订单详情 200/0、收起详情已验证；401+2001 与失败重试未单独触发。 |
| MP-39 | 受限 | `mp/MP-38-39-order-detail.json`、`mp/MP-38-39-order-detail-collapse.json` | events 200/0；401+2001、空态动作与重试未触发。 |
| MP-40 | 受限 | `mp/MP-40-41-43-disabled.json` | 两条订单均为 PAID，取消按钮 disabled，未走取消成功分支。 |
| MP-41 | 受限 | `mp/MP-40-41-43-disabled.json` | 两条订单均为 PAID，确认收货按钮 disabled，未走验收分支。 |
| MP-42 | 通过 | `mp/MP-42-review-noncompleted.json` | PAID 订单进入评价被拒「仅已收货订单可评价」，未出现提交表单，符合非 COMPLETED 限制。 |
| MP-43 | 受限 | `mp/MP-40-41-43-disabled.json` | 无 COMPLETED 样本，`POST /trade/orders/{orderId}/review` 未发出。 |
| MP-44 | 通过 | `mp/MP-44-refresh.json` | 首页 3 个请求由 401/2001 经 refresh 200/0 全部恢复为 200/0。 |

## 3. 授权例外与开工基线

- W181 因内存未达到 R3 只读线 2.5 GiB 按阻塞关闭，未走查任何一条，处理正确。
- 2026-12-22 用户私聊卡片明确选择「就在 2.1 GB 下直接开，风险我担」，原话为：「就在 2.1 GB 下直接开，风险我担」。这是用户本人承担风险的书面例外，不是放宽既定规则。
- 产品经理放行前实测 2.4122 GiB；W181 期间记录 1.8118 / 2.3533 / 0.9409 GiB，45 秒内出现过 2.66→2.17 GiB 抖动。
- 本次 W184 为重启后的冷启动专用窗口；W184 派单给出的干净基线：`os.freemem()` 11.0037 GiB、`DSH NEXT.exe` 10 个、进程 159、java 0、Docker 未起（该组值为总经理实测，本轮未重测；本轮开工实测见我司 09:13:22 的 `env/01-before.json`，DSH 已为 13 个）。
- 阶段 A 由总经理执行：`docker compose up -d mysql redis`（未 down -v、未删卷、未 drop 库），`node scripts/handover/start-demo.mjs` 起宿主 9 服务 exit 0；H5 由既有 `成果/06-启动包/serve-h5.mjs` 起在 5173（PID 11032），未构建。9 个服务与 H5 的 PID 见 `env/00-stageA-baseline.json`、`env/01-before.json`、`env/02-after.json`。
- 阶段 A 后 `2026-12-22T08:48:43.089Z` 实测 freemem 5.7957 GiB，9 服务健康、mysql/redis healthy。
- 门槛两次采样（间隔 125 秒，来自 `env/00-stageA-baseline.json`）：`2026-12-22T08:45:52.366Z` = 5.3239 GiB；`2026-12-22T08:47:57.289Z` = 5.9561 GiB；两次均 ≥4 GiB，放行阶段 B。
- 本轮开工 `2026-12-22T09:13:22.608Z`（`env/01-before.json`）：freemem 5.5026 GiB，DSH 13、devtools 0、wechat 0；9420/18888/18081/15173 无监听；HEAD `97898e3847866a02b0d3211f9ff63089e9fba41f`；`git status --porcelain` 275 行。
- 只走宿主栈（8080–8088 与 5173）；18081/15173 全程未监听；未起容器栈、未构建、未跑 MySQL4j 全量、未压测。
- 未结束任何进程腾内存；未关闭其他 Bot 会话；DSH 由 W184 基线 10 个变为开工实测 13 个，如实披露。

## 4. 内存时间序列

- 全量采样：`env/memory-samples.csv`，7437 行；首行 `2026-12-22T09:15:01.314Z=5.6791 GiB`，末行 `2026-12-22T13:25:44.465Z=4.1391 GiB`（CSV 第二列为 epoch ms，第三列为 freemem 字节数；GiB 列为换算值）。
- 全程最低：`2.1427 GiB @ 2026-12-22T13:01:07.850Z`；全程最高：`5.7054 GiB @ 2026-12-22T09:15:03.329Z`。
- 开发者工具窗口（09:15:56–13:05:18Z）：最低 `2.1427 GiB @ 13:01:07.850Z`，最高 `5.678 GiB @ 11:30:57.013Z`。
- 未触发 <1.0 GiB 硬停线；全程无 <1.0 GiB，也无 <1.85 GiB 采样。
- 关键时点：

| UTC | freemem GiB | 说明 |
| --- | ---: | --- |
| 2026-12-22T08:48:43.089Z | 5.7957 | 阶段 A 完成后（`env/00-stageA-baseline.json`） |
| 2026-12-22T09:13:22.608Z | 5.5026 | 阶段 B 开工（`env/01-before.json`） |
| 2026-12-22T09:15:03.329Z | 5.7054 | 全程最高 |
| 2026-12-22T09:15:55.774Z | 5.5019 | 首次 auto 启动尝试附近 |
| 2026-12-22T09:19:34.861Z | 5.2234 | 重试 auto 成功 |
| 2026-12-22T10:05:47.163Z | 2.8643 | 最近样本，≥10 条后 |
| 2026-12-22T10:39:15.783Z | 3.4094 | 最近样本，≥20 条后 |
| 2026-12-22T10:50:17.513Z | 3.1249 | 最近样本，≥30 条后 |
| 2026-12-22T11:30:57.013Z | 5.6780 | 工具窗口内最高 |
| 2026-12-22T12:31:00.122Z | 3.3547 | DOM/automator 挂起后关闭前 |
| 2026-12-22T12:32:17.024Z | 5.4630 | close/quit 后 |
| 2026-12-22T12:37:45.425Z | 2.6842 | 绝对路径重启后（`env/devtools-start.log` 同窗口直接测量为 2.6721，差 0.0121） |
| 2026-12-22T12:49:19.642Z | 3.2359 | 44 条走查完成后最近样本（也作为 ≥40 条后的最近样本） |
| 2026-12-22T13:01:07.850Z | 2.1427 | 全程最低 |
| 2026-12-22T13:04:01.419Z | 3.1329 | 收尾前 |
| 2026-12-22T13:05:07.917Z | 3.4588 | 最终 close 开始前 |
| 2026-12-22T13:05:18.114Z | 3.2315 | close/quit 完成 |
| 2026-12-22T13:05:52.431Z | 4.8675 | 关工具后快照（`env/devtools-stop.log` 直接测量 4.8315，差 0.0360） |
| 2026-12-22T13:15:17.228Z | 5.2637 | close 后约 10 分钟 |
| 2026-12-22T13:15:55.533Z | 4.8367 | 13:15:18–13:16 窗口最低 |
| 2026-12-22T13:26:57.508Z | 3.7594 | 收尾（`env/02-after.json`） |

## 5. 登录、验证码与会话注入

- 宿主 demo-login 实测关闭：`POST http://127.0.0.1:8081/api/v1/acc/auth/demo-login` → 404/3006；探针 `env/demo-login-probe.json` / `.txt`，时间 `2026-12-22T14:05:28.136Z`（consumer `138****1111` 404/3006/596ms、merchant `138****2222` 404/3006/93ms，无 token）。本轮未启用 demo-login，也未为它改配置或重启 acc。
- 因 demo-login 关闭，经 W183 批准的偏离改为真实图形验证码登录：从 MP 登录页真实抓图，Bot 位图转写（非真人、非 OCR、非 test-answer），未关闭验证码/鉴权/限流，未改 ACC 配置。
- 验证码实际次数（按脚本、工具调用与已保存证据重算）：**GET /acc/captcha 共 10 次（consumer 9 / merchant 1）**；**POST /acc/captcha/verify 共 8 次（consumer 7 / merchant 1）**；**登录成功 5 次（consumer 4 / merchant 1）**。
- consumer 的 9 次 GET：09:26:13.977（后续轮覆盖）、09:33:21.406（EEWP，成功）、09:49:12.724（SVLP，成功，后被覆盖）、11:24:43.830（GET 200 但 img 超时，未提交）、11:48:08.918（O9SJ，登录超时失败）、11:55:35.820（S9AT，登录超时失败）、12:07:33.228（T6N6，成功，后被覆盖）、12:24（自动抓图，未提交；`mp/MP-37-orders-introspect.json`）、12:38:21.130（3QRN，成功，`mp/login-consumer.json`）。
- merchant 的 1 次 GET：09:35:40.190 抓图 → 09:37:19–09:37:31 NGYB 成功（`mp/login-merchant.json`）。
- 12:27:20.011 `capture-current.mjs` 报 `no refresh button`（`mp/captcha-consumer-failure.json`，requests=[]），不构成一次 GET。
- 失败轮全部保留在可保留范围内：consumer 11:24（抓图超时）、11:48/11:55/11:59 窗口内登录超时（`mp/login-consumer-failure.json` at 11:59:43.216）等。
- 明文验证码答案已脱敏 `[REDACTED:captcha-answer]`；手机号脱敏；10 个 `Signature=` 已脱敏。
- 证据留存缺口（如实披露）：实际 10 次 GET / 8 次 verify / 5 次成功，但只保留 7 个含 GET 记录的证据文件（按去重轮次约 6 轮）、4 个含 verify 记录文件、3 个含登录 200 的文件。相对实际次数，**缺 4 次 GET、4 次 verify、2 次登录成功轮证据**，原因是同名 JSON/截图为登录轮复用并被后续轮覆盖。保留文件不等于实际次数，本 INDEX 与请求计数不以保留文件数替代实际次数。
- 宿主 ACC 日志在 W185 窗口 `captcha.createMs=0`、`captcha.verifyMs=0`、`login.captchaConsumeMs=0`，无法独立证实次数；次数按 `.tmp/w185` 脚本、工具调用与已保存证据重算，未编造。
- 会话注入：登录成功 5 次，凭证落盘 5 次；`.tmp/w185/sessions/` 现存 `consumer.json`（mtime `2026-12-22T12:10:35.820Z`）与 `merchant.json`（mtime `2026-12-22T09:53:30.010Z`）。`walk-lib.mjs:73-77 setSession` 写 storage；磁盘含 `setSession(` 的脚本 30 个（含定义），可见执行锚点约 35 处；因命令索引 `C:/Users/Administrator/.dsh/bot/chat-index.sqlite` 的 args 截断至约 160 字符、且存在内联注入，**无法精确复算会话注入总次数**，不编造数字，不使用「每角色 1 次」的表述。

## 6. 请求统计

产物：`env/request-counts.json`、`env/request-counts.txt`（生成于 `2026-12-22T13:46:59.767Z`）。

- 扫描 65 个 JSON：含非空 `requests` 的文件 58 个；`requests=[]` 的文件 7 个；无 `requests` 字段的文件 0 个。
- 按文件累计记录 117 条；按 `startedAt+method+url+status` 去重 92 条（无 `startedAt` 的登录轮按文件+序号独立计）。**117 与 92 都不能当作实际 HTTP 总次数**：同一轮被多个证据文件重复引用会抬高 117，已覆盖轮次/缺失证据会使去重值偏低；实际次数包含被覆盖轮，无法精确复算。
- 按文件累计状态：`{"200":81,"400":1,"401":8,"404":4,"504":12,"null":11}`；去重状态：`{"200":63,"400":1,"401":6,"404":4,"504":9,"null":9}`；方法分布 GET 85 / POST 32。
- HTTP 失败记录（status≥400）25 条（按文件累计、同一轮重复引用重复计）；上传网络失败 3 条（3 个 OCR 证据文件引用同一轮 `uploadFile:fail ENOTFOUND oss.example.com`）；导航中止 8 条（登录轮 3 个请求，status=null 且 fail=null，不计 HTTP 失败）。
- 分组计数（按文件累计，含失败轮）：

| 组 | 文件数 | 记录数 | 状态分布 | HTTP 失败记录 |
| --- | ---: | ---: | --- | ---: |
| MP-01–03 首页 | 2 | 6 | `{"200":6}` | 0 |
| MP-04 找好店 | 5 | 11 | `{"200":11}` | 0 |
| MP-05 红黑榜 | 6 | 6 | `{"200":6}` | 0 |
| MP-06–08 我的 | 2 | 6 | `{"200":5,"504":1}` | 1 |
| MP-12–13 一店一档 | 3 | 6 | `{"200":3,"400":1,"401":1,"404":1}` | 3 |
| MP-14–17 助手 | 3 | 5 | `{"200":5}` | 0 |
| MP-18–22 证照上传 | 3 | 12 | `{"200":6,"401":3,"null":3}` | 6 |
| MP-23–24 实时物流 | 2 | 4 | `{"404":3,"504":1}` | 4 |
| MP-25–27 商品详情 | 3 | 8 | `{"200":4,"504":4}` | 4 |
| MP-28–31 秒杀会场 | 3 | 4 | `{"200":3,"504":1}` | 1 |
| MP-32–36 下单确认 | 5 | 6 | `{"200":2,"504":4}` | 4 |
| MP-37–41 我的订单 | 9 | 13 | `{"200":11,"401":1,"504":1}` | 2 |
| MP-42–43 评价 | 1 | 1 | `{"200":1}` | 0 |
| MP-44 全局刷新 | 1 | 7 | `{"200":4,"401":3}` | 3 |
| MP-09–11 登录/验证码 | 10 | 22 | `{"200":14,"null":8}` | 0 |

- `requests=[]` 的 7 个文件：`MP-23-24-logistics-missingparam.json`、`MP-25-27-item-retry-idx2.json`、`MP-25-27-item-retry-idx3.json`、`MP-25-27-item-retry-idx4.json`、`MP-28-29-seckill-retry-idx2.json`、`MP-29-seckill-select.json`、`captcha-consumer-failure.json`。
- `MP-34-create-order.json` 与 `MP-34-create-order-retry.json` 各 1 条 `POST /trade/orders`，均 504/5002。

## 7. 覆盖丢失、失败轮与证据偏差

- 验证码/登录保留缺口见第 5 节：实际 10/8/5，保留文件按轮次约 6/4/3，缺 4 GET、4 verify、2 成功轮。
- MP-34 的 12:20、12:22 两次失败轮证据分别被后续同名文件覆盖，现存文件保留的是之后的失败轮；两次 12:20/12:22 的具体 JSON 已丢失，只保留于当轮工具输出/计数，本 INDEX 披露而不补造。
- 12:24 自动抓图未提交验证码，不计 GET；记录在 `mp/MP-37-orders-introspect.json`。
- 09:51、12:09 的 consumer 登录成功轮证据被后续轮覆盖。
- MP-12 首轮 `GET /cred/merchants/m_2007` 401/2001 经 refresh 200 恢复为 200，这是换发成功路径，**不是失败轮**；MP-37 `-introspect` 的 refresh 504/5002 是失败轮，已计入失败统计。
- 截图 53 张，逐张见 `env/screenshot-list.txt`，全部标注「未经人工目视核对」；本索引不宣称已人工目视。
- 开发者工具实际 SDKVersion 3.18.1，与 W165 工单所列 3.18.2 不一致，如实披露；平台为 devtools，非真机。
- `DSH NEXT.exe` 开工 13 个，与 W184 干净基线 10 个不同；未关闭任何他人 Bot 会话。
- `git status --porcelain` 开工/收尾均 275 行（W183 派单基线曾为 273 行）；本单未改代码、未 commit、未改 `inventory.md` / `inventory-results.json` / `tasks.md` / PRD / specs / `docs/联调口径/*`，未写任何旧证据目录。
- `.tmp/w185/env-snapshot-after.stderr` 为收尾快照 stderr，仅 4 条 Git LF→CRLF warning，无错误行。
- `02-after` 的 H5 交付物与阶段 A 基线一致：H5 交付文件 sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`、578426B；`dist` 194 文件 / 436853B；`app.js` sha256 `0a04826c2f98f84a60ed9102bf36748fd48c29852011965324e31556e74e58e3`；`project.config.json` sha256 `7e727733b28d4fe959b9ddb429ccd9f6d5b4515ed9cef6d106e868da2ff73af4`。
- `inventory.md` 未被改动：sha256 `ef66f19cc2d80a98f9f944057926b782eea959dfde1b73874a42e6612563aefa`、29377B；`inventory-results.json` 未被改动：sha256 `476f277f86b9c3f449a967e84ea6d12ad19b3448fa280c7ced9b15af8c1d8aa7`、56006B。
- 旧证据目录仅核验文件数与最新 mtime（未全量哈希，未改写）：`w152-07-mp-assistant-walk-20261220` 85 文件 / `2026-12-20T12:07:41.100Z`；`w157-4.3-inventory-walk-20261221` 99 / `2026-12-22T02:58:44.070Z`；`w175-4.3-failure-triage-20261221` 1 / `2026-12-22T02:58:19.439Z`；`w180-4.3-record-amendment-tickets-20261222` 2 / `2026-12-22T03:01:44.722Z`；`43-mp-walk-20261222` 13 / `2026-12-22T04:39:46.516Z`。
- `tasks.md:63` 仍为 `- [ ] 4.3 ...`，未勾选；HEAD 仍为 `97898e3847866a02b0d3211f9ff63089e9fba41f`。

## 8. R7：未执行项及原因（不得写成通过）

- MP-05：未在页面内点击筛选/翻页控件（用 `relaunch` 参数进入各分支）；未触发 401+2001、失败重试。
- MP-06：未进入「无信用档案」404+3006 分支（当前账号有档案）。
- MP-08：`/acc/wallet/flows` 当月 0 条，加载更多未渲染；404+3006 空态未触发。
- MP-11：无效/已消费票据的 401+2001 未触发（仅成功登录路径）。
- MP-13：价目表 401+2001、404+3006、失败重试未触发。
- MP-17：助手页无 `/assist/recommend` 模块入口，接口未发出。
- MP-19–MP-22：真实 OSS 未接入，签名后直传 `oss.example.com` 解析失败，无 taskId；adopt、`POST /aicore/ocr`、任务轮询、corrections 均未执行。
- MP-23–MP-24：无有效 D-/O- 的 200 样本；无参请求未发出；422+3007 终止轮询未触发。
- MP-30、MP-31：秒杀页未点击「立即抢购」，无可用的秒杀凭证，`POST /trade/orders` 未发出（路径阻塞；空收货信息先扣库存是既有独立 P1，不在此重报）。
- MP-35、MP-36：无订单，订单详情与支付接口未触发。
- MP-37：仅 2 条订单，加载更多未渲染；401+2001 经 refresh 504 属失败轮，不是成功换发。
- MP-38、MP-39：订单详情/events 的 401+2001、失败重试、空态动作未单独触发。
- MP-40、MP-41：两条订单均 PAID，取消/确认收货按钮 disabled，未走非 PAID 样本分支。
- MP-43：无 COMPLETED 样本，评价提交 `POST /trade/orders/{orderId}/review` 未发出。
- MP-04：列表 8 条少于 pageSize=20，加载更多未渲染。

以上未执行项均按受限记录（除已列明通过项外），未改成通过。

## 9. 开发者工具启停与收尾

- 首次 auto：`START_UTC=2026-12-22T09:15:56Z`，因 IDE 已占用 18888 返回 `ESOCKETTIMEDOUT`，`AUTO_EXIT=0`（`env/devtools-start.log`）。
- 重试 auto：`2026-12-22T09:19:34Z` 成功，`AUTO_RETRY_EXIT=0`，AppID `wxf73b0025894fedb4`，autoPort 9420，IDE server 18888。
- 中途重启：`2026-12-22T11:31:15Z` 因 DOM 自动化挂起重启成功。
- 12:31 关闭/重启：12:31:06Z 记录 freemem 2.6721 GiB，执行 `cli.bat close` 再 `quit`；12:32:17Z 9420/18888 无监听。12:33:14Z 以相对路径 auto 失败（`code 19: 请检查 project.config.json`）；12:34:51Z 改绝对路径成功，12:35:35Z `AUTO_EXIT=0`，12:37:46Z freemem 2.6721 GiB。
- 最终关闭：`CLOSE_RETRY_START_UTC=2026-12-22T13:05:07Z`，`close` exit 0、`quit` exit 0，结束 `2026-12-22T13:05:18Z`（`env/devtools-stop.log`）。
- `2026-12-22T13:05:52Z` 实测：`PORT 9420 NO_LISTEN pid=null`、`PORT 18888 NO_LISTEN pid=null`、微信开发者工具进程 `COUNT=0`、auto/IDE 相关进程 `COUNT=0`。
- `env/02-after.json`（13:26:57.508Z）：devtools 0、wechat 0；9420/18888/18081/15173 无监听；9 个服务与 5173 的 PID 与开工一致；Docker `minsheng-redis`、`minsheng-mysql` 均 `Up 5 hours (healthy)`；HEAD 与开工一致。
- close 后 10 分钟：`2026-12-22T13:15:17.228Z` freemem 5.2637 GiB。
- 本项目成果文件未改动；本轮未执行 `start-demo`、`stop-demo`、未动 mysql/redis 容器、未起 handover compose、未构建、未压测。

## 10. 收尾校验

- `npx --no-install openspec validate --all --strict`：输出存 `env/openspec-validate.log`；`OPENSPEC_EXIT=0`；`Totals: 34 passed, 0 failed (34 items)`（含 1 个 change INFO：skip_specs）。
- `node scripts/check-doc-consistency.mjs`：输出存 `env/doc-consistency.log`；`DOC_CONSISTENCY_EXIT=0`；`无差异。` `PASS 19 / FAIL 0 / SKIP 3`。
- 密钥扫描：执行 `.tmp/w185/secret-scan.mjs`，结果以 `SECRET-SCAN.txt` 为准；清单生成前要求 `hits: 0`、`RESULT: CLEAN (0 hits)`、退出码 0。
- SHA-256：`SHA256SUMS.txt` 由 `.tmp/w185/make-sha.mjs` 生成，`SHA256SUMS.verify.log` 由 `.tmp/w185/verify-sha.mjs` 生成；校验日志不列入清单。**清单生成后不再改写任何被清单覆盖的证据文件与 INDEX。**
- 统计/验收边界：本单只覆盖 MP 端，不写「两端通过」；不判定 4.3 是否通过，不勾选 `tasks.md`，不提交 commit。
