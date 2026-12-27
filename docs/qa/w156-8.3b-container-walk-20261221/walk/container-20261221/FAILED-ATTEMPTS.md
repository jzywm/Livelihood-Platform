# W156 失败轮清单（原样保留，未删除/未覆盖）

- 本文件只汇总失败轮与中间失败记录，**不判定 8.3、不判定 08、不替产品经理勾选**。
- 所有失败请求/截图/DOM 保留在原目录；失败页文案只作为页面现象记录，**根因未判定**。
- 失败轮的存在不影响“无任何一轮 01–07 全过”的结论；成功片段见 `README.md`。

## 1. H5 01–07

| 目录/文件 | 时间（UTC） | 失败或未完成事实 |
|---|---|---|
| `h5/attempt1/` | 05:13–05:14Z | captcha 首轮 504（`captcha-probe-504-1.json`）、`01-capture.log` |
| `h5/attempt2/` | 05:13:13Z 起 | 取图后登录未落首页（`W156-H5-90-login-not-landed.png`） |
| `h5/attempt3/`、`attempt4/` | 05:40–05:54Z | 取图阶段失败，仅 `gateway.log`（`capture-failures/05-40-loadtimeout.log` 等；03/04/05 轮成功记录 `05-43/05-50/05-54-success.log`） |
| `h5/attempt5/` | 06:04Z 前 | 登录未落首页（`W156-H5-90-login-not-landed.png`、`gateway.log`；`capture-failures/06-04-success.log`） |
| `h5/attempt6/` | 06:05:43–06:08:31Z | 03 `.shop-card` 超时（06:06:16.818Z）、04 `[data-action=purchase]`、05 `.ranking-*`/`.order-card`；`h5-walk.json` 39 请求 |
| `h5/attempt7/` | 06:30:39–06:31:13Z | 01 登录后未落首页入口（06:31:13.223Z） |
| `h5/attempt8/` | 06:35:27–06:37:08Z | 03 `.shop-card` 超时（06:35:59.018Z）、04/05 超时；23 请求 |
| `h5/attempt9/` | 06:51:48–06:53:37Z | 03 `innerText('店铺编号')` 超时（06:52:24.520Z）、04 `[data-action=purchase]`、05 `.order-card`；27 请求；主轮结束，04 阻断 |
| `h5/resume-r1/` | 06:47:22–06:48:35Z | 截图落盘 ENOENT（目录未建）导致 02/03/05/06/07 记录失败；04/05 仍超时；13 请求 |
| `h5/resume-r2/` | 06:54:34–06:56:19Z | 03 `.confirm` 前 500/`店铺编号` 超时；04 `.confirm-page__submit` 超时；05 `.order-card` 超时；16 请求 |
| `h5/resume-r3/` | 06:58:07–06:59:52Z | 同 r2；16 请求；03/04/05 仍阻断 |
| `h5/capture-failures/` | 05:40、05:43、05:50、05:54、06:04Z | loadtimeout 与成功日志原样保留 |

- 结论：H5 无任何一轮 01–07 全过；01/02/07 与 05 红黑榜有成功片段，03/04/05 订单/06 阻断或受限，详见 `README.md` 的逐组表。
- H5 01 登录：verify/login 200、落首页；验证码未通过轮保留，只记现象。

## 2. MP 01–07

| 目录/文件 | 时间（UTC） | 失败或未完成事实 |
|---|---|---|
| `mp/attempt0-fail/` | 07:54:29–07:55:06Z | `screenshot failed: W156-MP-01-login-captcha.png`；保留 `mp-captcha.original.png`、`mp-login-page.txt` |
| `mp/attempt1/`、`attempt2/` | 07:55:29–07:55:43Z、07:58:50–07:59:04Z | 取图轮（`01-capture.json`），未进入走查 |
| `mp/attempt3-fail/` | 08:04:24–08:09:46Z | 01 登录后未落 mine（08:04:58.747Z）；03 `.home-entry[data-entry="shops"]` 不存在；7 张截图保留 |
| 主轮 `mp-walk.json` 内 04 | 08:32:13.780Z | 04 `status:"error"`，`Error: 未解析到订单号`；`orderDetailSkipped=true` |
| `mp/resume-mp-04/` | 08:38:32.043Z 起 | 续轮仅 1 条 `POST /assist/chat` 200，未完成下单 |
| `mp/resume-mp-04b/` | 08:42:00.191Z | 提交 `POST /trade/orders` 500（`Table 'trade.order_202612' doesn't exist`），04 仍阻断 |

- 主轮 03/05/06 页面流程 `done` 只表示页面步进完成：03 详情接口 500、05 订单列表为空、06 `cred/score/mine` 500，均不等于业务通过。
- 请求口径：主轮 27 条 + 01 取图 5 条 + 04 续轮 2 条 = 34 条；MP 07 以文件 5 条为准（README 曾写 6 条，已校正）。
- MP 01 登录成功轮以 `mp-walk.json` 为准；失败轮保留并注明只记现象。

## 3. H5 08

| 目录/文件 | 时间（UTC） | 失败或未完成事实 |
|---|---|---|
| `08/h5/attempt1-token-inject-role-missing/` | 09:13Z | 注入 token 缺 role，角色校验不过；保留截图/DOM |
| `08/h5/attempt2-wrong-captcha/` | 09:21Z | 验证码未通过，登录失败；保留截图/DOM |
| `08/h5/a-real-login/` | 09:17–09:26Z | 页面真实登录 3 次验证码未通过、最终成功（`login-result.json`、`captcha*-ascii.txt`、`refresh*.json`） |
| `08/h5/submit-round/`（中间件） | 09:37Z | 首次 `beforeSubmit` 提交按钮未就绪，重试后成功（`before-dom.txt`/`after-submit-dom.txt` 保留） |
| 08 窗口前探针（他人在 `impl/`） | 08:01:33Z | 选项 A 真实上传探针 OCR 500 code 5000（非本单页面证据，不计入 08） |

- 最终 H5 08 成功路径只走通一次，证据见 `08/README.md` 与 `08/h5/requests.json`、`08/h5/submit-round/requests.json`；OCR 窗口内恰 1 次 202。

## 4. MP 08

| 目录/文件 | 时间（UTC） | 失败事实 |
|---|---|---|
| `08/mp/attempt1-fail/` | 09:43:50–09:46:06Z | `Error: timeout: mine after login`；captchaId `cap_128432278442348544`；页面提示“验证码不正确或已过期，请重新获取”；`consoleErrors=[]` |
| `08/mp/attempt2-fail/` | 09:49:00–09:51:56Z | 同 attempt1；captchaId `cap_128433575124013056`；`consoleErrors=[]` |
| `08/mp/01-capture-failure.json` 等 | 10:09:18–10:09:46Z | 栈已 down，页面“网络连接失败”，未取得 08 页面 |

- 两次失败轮 `testAnswerCalls=0`；页面文案只记现象，**根因未判定**。
- 按产品经理裁决，MP 08 不再重跑；无 MP 08 成功轮、无 MP 08 OCR 请求；01–07 的通过不混入 08。
- `08/mp/01-capture-failure.json` 是收尾后栈已关闭时取图失败，不是第 3 个 08 业务轮。

## 5. 失败轮与总体口径

- H5 01–07：无全过轮；MP 01–07：无全过轮（04 阻断，03/05/06 业务不通过）。
- H5 08：页面链路走通，仅 M1 口径；MP 08：未走通。
- 不写“OCR 通过”“容器通过”“可交付镜像”；08 结论仍为“mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）”，四条边界不变。
