# W141 复走索引：W140 人机验证图片修复后的 01 登录组（H5 + 微信开发者工具）

- 任务：W141（总经理派单），只复走 PRD34 4.2 的 **01 登录**。
- 执行：软件公司-测试工程师。
- 工作目录：`C:\soft\progrom\Livelihood-Platform`。
- 证据目录：`docs/qa/w140-captcha-login-20261220/`。
- 正式截图：`成果/03-测试截图/W140-CAPTCHA-*`（15 张正式 + 5 张失败轮，索引见 `SCREENSHOTS.md` / `screenshots.json`）。
- 采集时间：2026-12-20 15:59:46 至 16:48:35（Asia/Shanghai）。
- 代码基线：`HEAD=97898e3847866a02b0d3211f9ff63089e9fba41f`。
- **tasks 4.2 仍为 `[ ]`**（`openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 第 41 行），本单未勾选、未改 tasks/PRD/openspec/pending。

## 0. 结论摘要

| 范围 | 结果 | 依据 |
|---|---|---|
| H5 01 登录 | **功能判据通过** | 图形验证码 `IMG` 可见（`data-url`、`complete=true`、120×44）；换一张后 captchaId 与图 SHA 均变化；执行 Bot 从页面图读出 `TAVC` 后手工输入；verify 200/code 0/`data.success=true`/verifyToken 非空；login 200/code 0 且带 token；落到 `#/` 首页；test-answer **0 次** |
| 微信开发者工具 01 主轮（无来路，直接登录） | **功能判据通过** | 换一张前后页面实际图 SHA、captchaId 均不同；读出 `22BF` 并手工输入；verify 200/code 0/`data.success=true`；login 200/code 0；落到 `pages/home/index`；test-answer **0 次** |
| 微信开发者工具 01 补充轮（W138 原入口：我的→登录） | **功能判据通过（第 2 次成功；第 1 次失败保留）** | 入口页显示“登录成功后将返回来路：/pages/mine/index”；第 1 次读 `8YV6` 后 verify 返回 `data.success=false`，未发 login；重新读图 `QJCS` 后 verify/login 成功，落到 `pages/mine/index`；test-answer **0 次** |
| SLIDER | **仅接口下发 + 图片解码证据** | 无 `type` 请求返回 `type=SLIDER`，`backgroundImage`（320×160）与 `sliderImage`（50×50）非空且可解码；**两端登录页均未呈现滑块 UI**，不写“滑块 UI 通过” |
| 02–06、07、08 | **本单未重做** | 沿用 W138 结论；07 为功能缺陷、08 为硬性阻断，不因本单 01 通过而改变 |

> 本单是“H5 + 微信开发者工具（automator）”的 01 登录复走，不是真机验证，不是真实云通道验证，也不覆盖性能/NFR/容量。未写“真机通过/稳定通过/性能已修复/NFR 达标/容量达标”。

## 1. 范围、操作口径与边界

### 1.1 范围

1. 仅重新走查 01 登录，H5 与微信开发者工具两端；从页面实际渲染的验证码图读取 4 位字符后手工输入，并记录换图、verify、login、落地页。
2. 额外保留 SLIDER 接口/图片解码证据，并核实两端登录页无滑块 UI。
3. 不复用、不重跑 02–06、07、08；不改 `docs/qa/8.1-devtools-smoke-20261220-final/`、`docs/qa/prd34-4.2-eight-mainlines-20261220/` 及其中任何文件。
4. 未改任何代码、测试、PRD、openspec/tasks、pending；未 commit；未重启/停止/更换任何后端、网关或 H5；未移动 5173；未改动 `成果/06-启动包/h5/`。

### 1.2 读图与输入口径（重要限制）

- 执行模型不支持图像输入，**不是真人目视**。做法：对页面实际渲染的验证码 PNG 做颜色分离，转成 ASCII 位图后由执行 Bot 转写 4 位字符，再把答案通过命令行参数交给脚本输入。未使用 OCR。
- **未调用** `POST /api/v1/acc/captcha/test-answer`；未从服务端日志、测试代码或其他 Bot 获取答案；未用 `ACC_CAPTCHA_TEST_MODE=on` 启动或测试答案逻辑。
- 所有正式/失败截图均**未经人工目视核对**（验证码由执行 Bot 从页面图读取后手工输入）。文字证据来自 DOM/页面文本和网络响应，不来自目视读图。
- 这里的“通过”指 W141 的功能判据通过；`真人目视`这一条未被本机执行方式满足，按 W141 派单中“验证码由执行 Bot 从页面图读取后手工输入”的说明登记，供验收方判断口径是否接受。

### 1.3 采集命令与入口（摘要）

- 环境 before/after：`node snapshot.mjs before`、`node snapshot.mjs after`；比较结果见 `env-diff.json` / `env-diff.txt`。
- H5：`node h5-capture.mjs`（打开登录页、等图、点击“换一张”，保存首图/次图与 phase）；`node h5-submit.mjs TAVC`（答案只从命令行传入，输入手机号并提交）；`node h5-slider-check.mjs`。
- 微信开发者工具：`cli.bat auto` 启动（AppID `wxf73b0025894fedb4`，autoPort 9420）；`node mp-login-capture.mjs [--entry=mine]`；`node mp-login-submit.mjs --answer=<读取的4位码> [--expect=pages/mine/index]`；结束后 `cli.bat close`、`cli.bat quit`。
- 收尾只读检查：`node final-check.mjs`，输出 `final-state.json` / `final-state.txt`。
- 完整文件哈希清单：`INDEX.sha256`、`SHA256SUMS.txt`；复核脚本与输出：`selfcheck.mjs`、`SELF-CHECK.md`。

## 2. 两端逐项结果与关键证据

### 2.1 H5 01（交付副本 `http://127.0.0.1:5173/`）

| 判据 | 结果 | 证据 |
|---|---|---|
| 登录页是图形验证码图片，不是占位文案 | 通过 | `h5-captcha-phase.json`：验证码容器内为 `IMG`（`innerImg` 第 32–37 行、第 67–72 行），`complete=true`、`naturalWidth=120`、`naturalHeight=44`，`imageSrcType="data-url"`（第 38–40 行、第 73–75 行）；页面文本含“人机验证/换一张/请输入图形验证码/登录”（第 90 行） |
| 点“换一张”后 captchaId 与图片内容变化 | 通过 | 换图前 `cap_128044158194552832`、图 SHA-256 `30cbdaa49c4ac30f32b4302c7bce56c9598fe7fd5040608dc3336f24ee1e389a`（3486B，第 13/16 行）；换图后 `cap_128044160455282688`、图 SHA-256 `901306f481118a0b78131c241d7f5378fcd951cb55890f70710b0585fb584ec9`（3339B，第 49/52 行）；`changed.captchaId=true`、`changed.imageSha256=true`（第 78–80 行）；两张图原件为 `h5-captcha-before.original.png`、`h5-captcha-after.original.png` |
| 从页面图读出字符并手工输入 | 通过（执行 Bot 读图；见 1.2） | 读码 `TAVC`；`h5-manual-input.json` 记录 `sourceImageSha256=901306…`、`currentCaptchaId=cap_128044160455282688`、`answer=TAVC`，并注明“非 OCR、未用 test-answer”；`h5-login-phase.json` 的 `filledValues`（第 40–44 行）包含 `13800001111` 与 `TAVC`；提交前截图为 `W140-CAPTCHA-H5-05-login-filled.png` |
| `POST /api/v1/acc/captcha/verify` 成功 | 通过 | `h5-login-phase.json`：verify 摘要第 50–63 行；请求 seq=1，方法 POST 在第 103 行，URL `/api/v1/acc/captcha/verify` 在第 105 行；HTTP 200、code 0、`data.success=true`、verifyToken 长度 21（已脱敏） |
| `POST /api/v1/acc/auth/miniprogram/login` 成功 | 通过 | `h5-login-phase.json`：login 摘要第 65–84 行；请求 seq=4，方法 POST 在第 199 行，URL `/api/v1/acc/auth/miniprogram/login` 在第 201 行；HTTP 200、code 0；`accessToken` 长度 324、`refreshToken` 长度 325、`tokenType=Bearer`、`expiresIn=900`、`accountId=acc_1001`、`role=CONSUMER`（均已脱敏或仅记元数据）。**该接口响应 `data` 无 `success` 字段**，不要把 `success=undefined` 当成失败；正确判据是 HTTP 200/code 0/令牌字段，见 `h5-login-result-summary.json` 的说明 |
| 落到目标页（W138 口径：首页） | 通过 | 登录页文本“无有效来路：登录成功后将进入首页”（`h5-captcha-phase.json` 第 90 行）；`h5-login-phase.json` 的 `finalPage` 第 92–97 行为 `http://127.0.0.1:5173/#/`、hash `#/`、`hasHomeShopEntry=true`、`hasMine=false`；`landedOnHome=true`（第 98 行）；落地页截图为 `W140-CAPTCHA-H5-07-login-success.png` |
| test-answer 未调用 | 通过 | `h5-captcha-phase.json` 第 6 行 `testAnswerCalls=0`；`h5-login-phase.json` 第 99 行 `testAnswerCallsThisPhase=0`、第 100 行 `testAnswerCallsTotalAcrossBothH5Phases=0`；两 phase 共 13 条请求（3 + 10），URL 无 `/acc/captcha/test-answer` |
| 登录页无滑块 UI | 记录 | `h5-captcha-phase.json` 第 92 行 `hasSliderUi=false`；页面文本（第 90 行）只有图形验证码，没有滑块/拖动提示 |

补充：
- H5 两个 phase 的请求全部为 200（captcha 3 条：GET/OPTIONS/GET；login 10 条：verify/login 及其 OPTIONS，以及登录后的 `/acc/me`、`/cred/redblack`、`/assist/recommend` 等）。
- H5 单独裁剪截图 `W140-CAPTCHA-H5-02-captcha-before-zoom.png`、`W140-CAPTCHA-H5-04-captcha-after-zoom.png`、`W140-CAPTCHA-H5-06-captcha-filled-zoom.png` 三张 SHA 同为 `e6ab005038aa78c72598ace40963283dd537332b83fb90fc643ae3d479002a2d`（12018B，832×306），原因未确认；**不作为换图判定依据**。换图判定以页面原图 SHA、响应中的 captchaId/图 SHA 和整页截图为准。
- 额外用带 Pillow 的 Python 从整页 01/03 同坐标裁剪了验证码区（`h5-fullpage-captcha-crop-before.png` 19910B、SHA `372fe7d9b80d6cdee34d434391b529473dfde43c08575af818b40609ef61e924`；`h5-fullpage-captcha-crop-after.png` 19630B、SHA `2662322dc34e0fdff3486b778eb0d94638722262f486db4bab4cc3ecf6046ef7`）；`h5-fullpage-crop-check.json` 记录 `same=false`、`changedPixels=28135`、`totalPixels=32775`。这只是整页裁剪后的辅助像素差异证据，不能替代接口层的图 SHA 变化。

### 2.2 微信开发者工具 01 主轮（直接登录，无来路）

| 判据 | 结果 | 证据 |
|---|---|---|
| 图形验证码图片可见、换图生效 | 通过 | `mp-login-page-first.txt` 第 1 行“登录无有效来路：登录成功后将进入首页……”；`mp-captcha-phase.json`：换图前 `captchaId=cap_128048729587453952`（第 60 行），换图后 `captchaId=cap_128048753306243072`（第 107 行）；`changed.captchaId=true`、`changed.imageSha256=true`（第 112–115 行）；两次 GET captcha 均 200（请求数组第 117 行起）；test-answer 0（第 181 行） |
| 页面实际图与响应图配对 | 通过 | `mp-captcha-image-match.json` 独立重算：first 页面图 SHA `bd4f573a7e090554f0961d03aaedc4700015952d68ce3b084b47200b90b42538`（3334B）对应请求 0、captchaId `cap_128048729587453952`；second 页面图 SHA `39e4b2e761b8ae65f099d816ec13c3fe5ef570796f8e80f4d9d75c20e5140d15`（3347B）对应请求 1、captchaId `cap_128048753306243072`；均与响应图 SHA 相同 |
| 执行 Bot 读出字符并手工输入 | 通过（执行 Bot 读图；见 1.2） | 读码 `22BF`；`mp-manual-input.json`：`codeRead=22BF`、`testAnswerUsed=false`、`scriptAutoFilled=false`、来源为页面实际渲染 PNG（120×44），非 test-answer/服务端日志/其他 Bot；`mp-captcha-phase.json` 前/后图文件 `mp-captcha-first.original.png`、`mp-captcha-second.original.png`；填码截图为 `W140-CAPTCHA-MP-05-login-filled.png` |
| verify 成功 | 通过 | `mp-login-phase.json`：verify 摘要第 70–85 行（POST，HTTP 200、code 0、`dataSuccess=true`、verifyToken 长度 21）；`currentCaptcha` 第 34 行、`manualInput` 第 39 行；test-answer 0（第 147 行） |
| login 成功 | 通过 | 同文件：login 摘要第 87–101 行（POST，HTTP 200、code 0、accessToken/refreshToken 元数据）；`routeAfter` 第 115–121 行；`landing` 第 122–131 行 |
| 落地目标页 | 通过 | 落地路由 `pages/home/index`，页面栈 `["pages/home/index"]`，`matched=true`（第 131 行）；落地文本见 `mp-login-page-success.txt`；截图为 `W140-CAPTCHA-MP-07-login-success.png`；`status=PASS`（第 686 行） |
| 请求记录 | 记录 | `requests` 第 149 行起，共 7 条：2 条 GET captcha、verify、login、`/acc/me`、`/cred/redblack`、`/assist/recommend`，全部 200；`requests[2]/[3]` 为 verify/login；无 test-answer |
| 登录页无滑块 UI | 记录 | 页面文本与截图仅见图形验证码、“换一张”、图形验证码输入框；实际走 `type=IMAGE`（任务说明及捕获请求），未观察到滑块交互 |

### 2.3 微信开发者工具 01 补充轮（W138 原入口：我的→登录）

**入口与目标**：从“我的”页进入登录页，登录页文本为“登录成功后将返回来路：/pages/mine/index”（`mp-w138entry-login-page-first.txt` 第 1 行）；`mp-w138entry-login-phase.json` 第 6 行 `expectedRoute=pages/mine/index`。

**第 1 次：verify 失败，保留原始证据**

- 目录：`w138entry-attempt1-failed/`；截图 5 张（01/03/05/90-login-failed/90-login-verify-failed）。
- 读码 `8YV6`，从页面图读图后手工输入。`mp-w138entry-login-phase.json` 第 70–85 行 verify 记录：POST，HTTP 200、code 0、`dataSuccess=false`、verifyToken 不存在（`present=false`）；第 87 行 `status=FAIL`，第 88 行 `error=verify 未通过`，第 89–94 行失败时仍在 `pages/login/index`；未发出 login 请求；第 95 行 `testAnswerCalls=0`；第 96 行起共 7 条请求，只有 verify，无 login。
- 失败原因未确认：可能是读码误差，也可能是挑战失效；不把失败轮计为“首次成功”，也不据此判定产品缺陷。
- 失败轮 captcha 两张页面实际图的配对已在 2.4 纠正。

**第 2 次：重新读图 QJCS，验证码/登录/落地通过**

| 判据 | 结果 | 证据 |
|---|---|---|
| 页面图与换图 | 通过 | `mp-w138entry-captcha-phase.json`：`changed.captchaId=true`、`changed.imageSha256=true`（第 112–115 行）；6 条请求（第 117 行起，含 3 条旧页无 token 的 401 和 3 条 GET captcha 200）；`testAnswerCalls=0`（第 286 行）。页面实际图配对见 2.4 |
| 手工读图输入 | 通过（执行 Bot 读图；见 1.2） | `mp-w138entry-manual-input.json`：`codeRead=QJCS`、`testAnswerUsed=false`、`scriptAutoFilled=false`；`mp-w138entry-login-phase.json` 第 34 行 `currentCaptcha`（SHA `cfbd321b…`，3130B）`sameAsReadImage=true`，第 39 行起 `manualInput`；填码截图为 `W140-CAPTCHA-MP-W138ENTRY-05-login-filled.png` |
| verify 成功 | 通过 | 同文件第 70–85 行：HTTP 200、code 0、`dataSuccess=true`、verifyToken 长度 21（脱敏）；POST verify 为 `requests[6]` |
| login 成功 | 通过 | 同文件第 87–101 行：HTTP 200、code 0、accessToken/refreshToken 元数据；POST login 为 `requests[7]`；`requests` 第 149 行起共 11 条（其中 3 条 401 是旧页面无 token 时的初始请求，不是登录失败） |
| 落到目标页 | 通过 | `routeAfter` 第 115–121 行：`pages/mine/index`、栈 `["pages/mine/index"]`；`landing` 第 122–131 行 `expectedRoute=pages/mine/index`、`matched=true`；落地文本见 `mp-w138entry-login-page-success.txt`；截图为 `W140-CAPTCHA-MP-W138ENTRY-07-login-success.png`；`status=PASS`（第 523 行） |
| test-answer 未调用 | 通过 | 同文件第 147 行 `testAnswerCalls=0`；captcha phase 第 286 行 `testAnswerCalls=0`；请求 URL 无 `/acc/captcha/test-answer` |

**W138 原入口事实核对（用于消除“首页 vs 我的页”口径歧义）**：

- W138 原始 01 组 MP 登录页实际显示“登录成功后将返回来路：/pages/mine/index”（`docs/qa/prd34-4.2-eight-mainlines-20261220/01-login/dom-MP-login-consumer-idle.txt` 第 1 行、`requests-MP.json` 第 18 行）；登录后页面栈是 `pages/mine/index`（`requests-MP.json` 第 27–29 行；`dom-MP-login-consumer-success.txt` 第 1 行为“我的”页文本）。
- W138 `INDEX.md` 第 54 行“登录后进入首页”写在 H5 条目下；第 55 行只记 MP 6 条请求均 200，**没有记录 MP 落地路由**。因此不能把 W138 第 54 行当作 MP 也落首页。
- W141 派单写着“沿用 W138 的 01 组入口……W138 口径：登录后进入首页”。本单做了两轮：主轮直接登录（无来路）落 `pages/home/index`，对应 W138 H5 的首页口径和 W141 的“首页”；补充轮复现 W138 MP 原入口（我的→登录，returnTo），落 `pages/mine/index`，对应 W138 MP 原始证据。
- **结论**：两种入口都是 `returnTo` 决定落地，均功能通过，不是缺陷。请产品经理确认 01 登录验收以哪条入口为准；若沿用 W138 MP 原入口，则落地应为“我的”，不能写“MP 首页”。本 INDEX 已把两轮分别列出，未把 MP 统一写成首页。

### 2.4 图片与响应配对的独立复核及纠正

- 抓取脚本 `mp-login-capture.mjs:196` 将 `first.imageFromResponseSame:false` 固定写入，**不是实测比较**；原始 `mp-captcha-phase.json` / `mp-w138entry-captcha-phase.json` / 失败轮 phase 保留该字段未改。独立重算见 `mp-captcha-image-match.json`（2026-12-20T08:43:59.798Z，Node `crypto` 对页面 PNG 与请求响应图逐字节计算 SHA）。
- **MP 主轮**：页面 first `bd4f…` ↔ 请求 0 `cap_128048729587453952`；页面 second `39e4…` ↔ 请求 1 `cap_128048753306243072`；`same=true`。
- **W138 原入口成功轮**：记录的最早 GET 响应 `cap_128050699660431360`（图 `6019c26d…`，3369B）已被页面刷新替换，**不是页面 first 图**；页面 first 实际为 `e136cde0e3126319c6df109fca5967906090507d3b49a4cdf3f5c4ccdaae34d6`（3711B），对应请求 4，真实 captchaId **`cap_128050722754269184`**；页面 second `cfbd321b…`（3130B）对应请求 5，captchaId `cap_128050739535679488`。换图结论仍成立（两张页面图 SHA/ID 不同）。
- **W138 原入口失败轮**：记录的最早 GET 响应 `cap_128049851135954944`（图 `a6ba1d1a…`，3544B）同样已被替换；页面 first 实际为 `8e03c07ab828f7d6f26b0b1d3734eaef94465f12ab0feb43eafb152820fec976`（3644B），对应请求 4，真实 captchaId **`cap_128049875903320064`**；页面 second `d055611c…`（3814B）对应请求 5，captchaId `cap_128049892751839232`。
- 因此，**不得再用 `cap_128050699660431360` 配 W138 成功轮页面 first 图，也不得用 `cap_128049851135954944` 配失败轮页面 first 图**；本 INDEX 及回执按 `mp-captcha-image-match.json` 的纠正值书写。

### 2.5 SLIDER 证据（不夸大）

- `h5-slider-summary.json` / `h5-slider-summary.txt`：2026-12-20T08:07:36.763Z，`GET http://127.0.0.1:8081/api/v1/acc/captcha`（不带 `type`）→ HTTP 200、code 0；`type=SLIDER`，`captchaId=cap_128045628721729536`；`backgroundImage` 320×160、17078B、SHA `83a66950d3dab82c6b8fa841472f8eabba3e0ade8798524d2087bdb7422333c3`；`sliderImage` 50×50、2230B、SHA `ee40c0ab091a0395594157c9e2209a2fbf3c2465cfb2af0e7cdeac1b7d8f439b`；`imageDecodeOk=true`。
- 解码文件：`h5-slider-background.png`、`h5-slider-piece.png`；原始响应脱敏保存在 `h5-slider-response.raw.json`。
- 两端登录页未呈现滑块 UI：H5 `hasSliderUi=false`（`h5-captcha-phase.json` 第 92 行）；MP 页面仍是图形验证码+“换一张”，未观察到滑块交互。**不得写成“滑块 UI 通过”**；本单只证明接口能下发 SLIDER 两图且可解码，页面未接入滑块交互。

## 3. test-answer 覆盖核对

| 证据文件 | `testAnswerCalls` | 行号 / 备注 |
|---|---:|---|
| `h5-captcha-phase.json` | 0 | 第 6 行；3 条请求均无 test-answer |
| `h5-login-phase.json` | 0 | 第 99、100 行；10 条请求均无 test-answer |
| `mp-captcha-phase.json` | 0 | 第 181 行；2 条 GET captcha |
| `mp-login-phase.json` | 0 | 第 147 行；7 条请求 |
| `mp-w138entry-captcha-phase.json` | 0 | 第 286 行；6 条请求（含旧页 3 条 401） |
| `mp-w138entry-login-phase.json` | 0 | 第 147 行；11 条请求 |
| `w138entry-attempt1-failed/mp-w138entry-captcha-phase.json` | 0 | 6 条请求、`testAnswerCallRecords=[]` |
| `w138entry-attempt1-failed/mp-w138entry-login-phase.json` | 0 | 第 95 行；7 条请求 |
| `h5-login-result-summary.json` | 0 | 汇总字段 `testAnswerCallsThisPhase=0`，与 H5 login phase 一致 |
| `h5-slider-summary.json` | 0 | SLIDER 检查 `testAnswerCalls=0`，未调用 test-answer |

- 逐 phase 搜索 `requests` 中 URL 是否含 `/acc/captcha/test-answer`：**0 命中**；`selfcheck.mjs` 已重算并输出。
- 未使用 `ACC_CAPTCHA_TEST_MODE=on` 的答案接口，未读取服务端日志/测试代码/其他 Bot 的答案。
- 答案只从执行 Bot 读图后由命令行参数传入；脚本未从接口取答案。

## 4. 环境 before / after 与收尾状态

### 4.1 前后快照（`env-before.json` / `env-after.json` / `env-diff.json` / `env-diff.txt`）

- before：`2026-12-20 15:59:46+08:00`；after：`2026-12-20 16:30:36+08:00`；比较结果 `allSame=true`。
- 9 个后端 + H5 在两端快照中 PID、启动时间、监听端口均一致：

| 服务 | PID | 启动时间 | 端口 | after 与 before |
|---|---:|---|---:|---|
| acc | 13332 | 2026-12-20T15:40:17.743 | 8080 | 一致 |
| gateway | 11220 | 2026-12-20T11:42:01.513 | 8081 | 一致 |
| cred | 6700 | 2026-12-20T11:06:28.775 | 8085 | 一致 |
| prod | 14120 | 2026-12-20T09:56:53.852 | 8086 | 一致 |
| profile | 8520 | 2026-12-20T09:57:58.037 | 8088 | 一致 |
| aicore | 4072 | 2026-12-20T09:59:17.248 | 8083（监听 PID 1380） | 一致 |
| assist | 8760 | 2026-12-20T09:59:30.822 | 8082（监听 PID 14312） | 一致 |
| trade | 11608 | 2026-12-20T09:59:41.142 | 8087 | 一致 |
| delivery | 11852 | 2026-12-20T10:00:46.648 | 8084 | 一致 |

- H5 进程：PID 1436（node），启动 `2026-12-20T11:56:45.049`；监听 `127.0.0.1:5173`。交付副本 `成果/06-启动包/h5/index.html`：577772B，SHA-256 `0ee9b5fc88431e0c7092c471d5e9059d068af0660d92e02ed5767fda3c973998`，mtime `2026-12-18T13:19:59.524Z`，HTTP 200。
- gateway 8 条路由 ready=true；各路由超时：acc=1000、cred=1000、delivery=1000、prod=1000、profile=1000、trade=3000、assist=5000、aicore=5000（ms）。
- 快照时监听：`0.0.0.0:8080#13332`、`8081#11220`、`8084#11852`、`8085#6700`、`8086#14120`、`8087#11608`、`8088#8520`、`127.0.0.1:5173#1436`、`127.0.0.1:5415#10444`、`127.0.0.1:8082#14312`、`127.0.0.1:8083#1380`。
- 仓库：HEAD `97898e3847866a02b0d3211f9ff63089e9fba41f`，porcelain 行数 224；before/after 一致，未提交。
- DevTools before/after：进程数 0，9420/18888 无监听。

### 4.2 微信开发者工具启动与关闭

- 启动：`devtools-autostart.log` 记录 16:16:22 开始，`cli.bat auto` 输出 AppID `wxf73b0025894fedb4`、autoPort 9420、`AUTO_EXIT=0`，16:16:38 结束。
- 关闭：`devtools-close.log` 记录 16:29:25 开始；`cli.bat close` 输出 `CLOSE_EXIT=0`；`cli.bat quit` 输出 `QUIT_EXIT=0`；16:29:31 结束；16:29:56 复查 `NO_LISTENERS`、`NO_DEVTOOLS_PROCESSES`。此后未再启动 DevTools。
- 收尾（16:48:35）`final-state.json` / `final-state.txt`：`allServicesPidStartSame=true`，`listener9420=[]`、`listener18888=[]`、`devtoolsProcesses=0`；`tasks42Unchecked=true`。

## 5. 失败、未做与口径限制

1. **W141 未重做 02–06、07、08**：按任务范围只做 01；沿用 W138 结论和证据（07 AI 助手为功能缺陷、08 商户 OCR 为硬性阻断；详见 W138 INDEX）。本单不因此宣称 4.2 八组通过。
2. **W138 原入口第 1 次 verify 失败**：读码 `8YV6`，verify HTTP 200/code 0/`data.success=false`，未发 login；原因未确认。失败证据保留在 `w138entry-attempt1-failed/`，未删除、未用自动化答案救场。
3. **读图方式**：执行 Bot 无图像输入，使用颜色分离 ASCII 位图转写，不是真人目视，未用 OCR；截图全部未经人工目视核对。功能判据通过不等于“真人目视读图”已由自然人完成。
4. **H5 02/04/06 裁剪图同 SHA**：三张 12018B、832×306 的截图字节完全相同，原因未确认；不作为换图判定依据。换图依据为页面原图 SHA、captchaId 与整页截图；还用整页同坐标裁剪做了辅助像素差异核对（28135/32775 像素不同）。
5. **MP 页面图与响应配对**：原始 phase 的 `first.imageFromResponseSame:false` 是脚本固定值；已用 `mp-captcha-image-match.json` 独立重算并纠正 W138 两轮的 first captchaId。原始 phase 未修改，引用时以本 INDEX 与 `mp-captcha-image-match.json` 为准。
6. **W138 INDEX MP 落地缺口**：W138 INDEX 第 55 行未记录 MP 落地路由；W138 原始页面证据显示 MP 从“我的→登录”回到 `pages/mine/index`。W141 主轮无来路落首页，补充轮回“我的”；请产品经理确认验收口径。该差异不判缺陷。
7. **SLIDER**：只证明接口下发和图片解码，两端登录页未呈现滑块 UI；未测试拖动/滑块校验，未写“滑块 UI 通过”。
8. **环境/口径**：仅 H5（5173 交付副本）与微信开发者工具 automator；不是真机，不是真实云通道；未验证真实云 OCR/AI，也未验证性能、NFR、容量。未关闭 L1/L2/L3。
9. **登录响应 success 字段**：H5 login 响应 `data` 无 `success` 字段；`h5-login-phase.txt`/摘要中 `success=undefined` 是展示层/字段缺失，不代表登录失败。MP W138 的 3 条 401 是旧页面无 token 的初始请求，不是 verify/login 失败。
10. **tasks**：4.2 仍为 `[ ]`，本单未自勾；是否勾选由产品经理按证据决定。

## 6. 文件与哈希清单

- `INDEX.sha256`：覆盖本 `INDEX.md` + 证据目录内全部文件（含子目录、脚本、JSON、原始图片、日志、本清单生成前的收尾文件），不含 `INDEX.sha256` 自身与 `SHA256SUMS.txt`。
- `SHA256SUMS.txt`：覆盖 `INDEX.md`、`INDEX.sha256`、`SELF-CHECK.md`、证据目录内全部文件（含子目录）以及 `成果/03-测试截图/W140-CAPTCHA-*.png`（20 张），不含 `SHA256SUMS.txt` 自身。
- `selfcheck.mjs` / `SELF-CHECK.md`：`selfcheck.mjs` 用 Node `crypto` 生成上述两个清单，再只读重算核对条目数、存在性、`tasks 4.2`、DevTools 关闭、服务 PID/启动时间、截图 SHA、test-answer=0、token 明文命中数；`SELF-CHECK.md` 记录证据自检结果，清单生成与最终核对结果由脚本在终端打印（并写入 W141 回执），不写回被清单覆盖的文件，避免循环改变哈希。
- 正式截图 15 张 + 失败轮 5 张的索引和 SHA 见 `SCREENSHOTS.md` / `screenshots.json`，全部注明“未经人工目视核对”。

## 7. 交付结论

- 01 登录组：H5 通过（功能判据）；MP 直接登录主轮通过；MP W138 原入口补充轮第 2 次通过（第 1 次失败保留），两轮落地分别为 `pages/home/index` 与 `pages/mine/index`，入口由 `returnTo` 决定。
- 换图、手工读图输入、verify 200/code 0/`data.success=true`/verifyToken、login 200/code 0、落地页证据齐全；test-answer 所有 phase 为 **0 次**。
- SLIDER 仅有接口与图片解码证据，两端登录页无滑块 UI。
- 4.2 仍为 `[ ]`；本单不替产品经理勾选，不替验收官判定整体验收通过。
