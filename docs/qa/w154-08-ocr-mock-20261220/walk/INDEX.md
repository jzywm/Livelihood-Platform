# W155 · 08 商户 OCR mock 闭环 · H5 + 微信开发者工具两端页面级复走

- 工单：W155（接 W154 后端实施、W153 产品批准；只做取证与如实结论）
- 执行：软件公司-测试工程师
- 日期：2026-12-20 至 2026-12-21（Asia/Shanghai；正文时间为 UTC，除特别注明）
- 证据根目录：`docs/qa/w154-08-ocr-mock-20261220/walk/`
- 边界：只写本目录，不修改代码/配置/脚本/`tasks.md`/`pending.md`/`docs/联调口径/*`/W138、W140、W141、W146、W152 证据；不重启任何服务；不 commit；不勾选任何复选框。

## 一、总判定（只写本单实测）

**mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）。**

同时声明四条边界：

1. 真实 OSS 未接入，F4 / G-1 仍开（`aicore` 启动日志第 1100 行、`env-after.json` 的 openapi `mockOssPresent=false`）。
2. 真实视觉检测未接入；只验证了本机 mock 通道。
3. 识别字段与置信度为 mock 哈希模拟值，不是真实识别结果，不评价识别准确性。
4. 本单不判定 08 或 4.2 是否验收，不勾 tasks，不派 8.3b；最终定性由总经理/验收官按证据进行。

本判定不包含任何「OCR 通过」「真实云通道已验证」「真实识别/准确」「稳定通过」「真机通过」「滑块通过」「真人手工读图通过」含义。

## 二、任务与准入边界

- 只做 08 商户 OCR 线的两端页面级复走：H5（`http://127.0.0.1:5173/`）与微信开发者工具 automator（运行包 `apps/miniprogram/dist/build/mp-weixin`，页面 `pages/merchant/ocr/index`）。
- 走查前读取（只读）：`docs/qa/w154-08-ocr-mock-20261220/PLAN.md`、`impl/REPORT.md`、`services/aicore/tests/api/test_mock_oss.py`、`tests/api/test_ocr_mock_chain.py`；W138 旧证据只作入口/上次失败点背景，未作为本单证据。
- 全流程不重启后端/H5/DevTools 服务；仅启动和关闭本单自己控制的 DevTools 客户端。
- 测试图是专用声明输入：`test-input/aicore-declared-20x20.png`，143B，sha256 `6f97e14978b454d0f4ded5372d261fbd6a9e6eb03d0b24ba679f459d095bf720`，含 `aicore_redactions=face:1,1,1,1`（`test-input/make-png.log`）；不是外链占位图，不是夹具冒充结果。

## 三、环境前后一致性

快照：`env/env-before.json`（`2026-12-20T15:37:42.124Z`）与 `env/env-after.json`（`2026-12-20T17:55:17.817Z`）。

| 服务 | before PID | after PID | 监听 PID（前/后） | startTime（进程本机时间，无时区） |
|---|---:|---:|---|---|
| acc | 13332 | 13332 | 13332 / 13332 | 2026-12-20T15:40:17.743 |
| gateway | 11220 | 11220 | 11220 / 11220 | 2026-12-20T11:42:01.513 |
| cred | 6700 | 6700 | 6700 / 6700 | 2026-12-20T11:06:28.775 |
| prod | 14120 | 14120 | 14120 / 14120 | 2026-12-20T09:56:53.852 |
| profile | 8520 | 8520 | 8520 / 8520 | 2026-12-20T09:57:58.037 |
| aicore | 14068（父） | 14068（父） | 12588 / 12588 | 2026-12-20T22:55:27.744 |
| assist | 8760（父） | 8760（父） | 14312 / 14312 | 2026-12-20T09:59:30.822 |
| trade | 11608 | 11608 | 11608 / 11608 | 2026-12-20T09:59:41.142 |
| delivery | 11852 | 11852 | 11852 / 11852 | 2026-12-20T10:00:46.648 |

- 9 个服务 before/after 的 PID、监听 PID、startTime 全部相同；`present=true`、`listening=true`；本轮未重启、未停止任何后端。
- H5：PID 1436；`成果/06-启动包/h5/index.html` 578,426B，sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`，mtime `2026-12-20T09:29:48.022Z`；`GET http://127.0.0.1:5173/` 的状态 200、大小与 sha 同文件。before/after 一致。
- `env/env-before.json` 的 `at` 为 UTC；上表 `startTime` 为进程本机时间（无时区），因此 aicore 的 `22:55:27` 与 `at` 的 UTC 日期不可直接横向换算。
- aicore 运行态：`env/env-after.json` 的 openapi 可见 6 个 paths：`/health`、`/aicore/ocr`、`/aicore/ocr/uploads`、`/aicore/ocr/tasks/{taskId}/adopt`、`/aicore/tasks/{taskId}`、`/aicore/habit/summarize`；`mockOssPresent=false`。这里只记录事实，不记缺陷。
- `aicore` 日志切片 `aicore-log-slice.txt`：59 行、9,769B，对应原始日志第 1092–1135 行；文件头记录全日志 9,066,509B、sha256 `7b8a7e9255b3a316620c9485e8ab6392238cc30527af2b979a583182859777b0`、totalLines 1136、切片时 `2026-12-20T18:01:19.560Z`。

### 仓库与任务状态

- `git rev-parse HEAD`：`97898e3847866a02b0d3211f9ff63089e9fba41f`，before/after 相同。
- `git status --porcelain`：before/after 均 252 行；工作树原有大量修改（非本单改动），本单只新增本证据目录（untracked）。
- `openspec/changes/add-handover-package-and-perf-dashboard/tasks.md` 第 41 行 4.2 仍为 `[ ]`（`env/env-after.json` 的 `tasksLine42` 快照是第 41 行原文）。
- 未 commit、未勾选任何复选框。

### 微信开发者工具客户端启停

- `env/env-before-devtools.json`（`2026-12-20T16:03:36.916Z`）：9420、18888 无监听，DevTools 进程 0。
- `env/devtools-started.txt`（`2026-12-21T00:11:40+08:00` = `2026-12-20T16:11:40Z`）：9420 PID 12680、18888 PID 14872；DevTools 相关进程约 21 个；autostart 日志见 `env/devtools-autostart.log`（autoPort 9420、`AUTO_EXIT=0`）。
- `env/devtools-close.log`：`2026-12-20T17:50:15Z close` exit=0，`2026-12-20T17:50:25Z quit` exit=0；日志中的 18888 IDE server 为 CLI 通信端口，随后退出。
- `env/env-after-devtools.json`（`2026-12-20T17:52:15.136Z`）：9420、18888 无监听，DevTools 进程 0。
- `env/devtools-closed.txt`（`2026-12-21T01:54:28.726+08:00` = `2026-12-20T17:54:28Z`）：9420、18888 的 pid 均为 null，`devtoolsProcesses` 为空。
- 5415 PID 10444 是既有监听进程，启动与收尾快照均存在且未动（不占用、不关闭）。

## 四、H5 页面级走查（真实 UI）

- 时间：`startedAt 2026-12-20T15:57:47.537Z`；`finishedAt 15:58:05.922Z`。
- 测试账号（脱敏）：acc_1002 / MERCHANT（响应字段）；登录密码由既有测试账号提供，不在证据中打印。
- 入口：登录页 →（验证码 200、success=true）→ login 200/code 0 → `#/` 首页 → `我的` → `#/pages/merchant/ocr/index`。
- 验证码：`H2AL`，由 Bot 用颜色分离 ASCII 位图转写后输入，非真人手工读图、非 OCR；`testAnswerCallsThisPhase=0`（`h5/walk.json` 第 66 行），未调用 `/acc/captcha/test-answer`。首次失败轮验证码 `89MQ`，verify 200 success=false，错误 `Error: 未捕获 login 请求（verify 响应已保存）`，保留在 `h5/attempt1/`。
- verify：POST `/api/v1/acc/captcha/verify` 200、code=0、success=true、verifyToken 非空（脱敏为长度 21），timestamp `2026-12-20T15:57:49.832751900Z`（`h5/walk.json` 第 30–41 行）。
- login：POST `/api/v1/acc/auth/miniprogram/login` 200、code=0、expiresIn=900、accessToken/refreshToken 非空（脱敏，长度分别 324/325），timestamp `2026-12-20T15:57:50.440855500Z`（第 43–63 行）；落地 `#/`（第 68 行）。
- 登录到上传的间隔：login `15:57:50.440Z` → `POST /aicore/ocr/uploads` 请求 `15:57:58.019Z`（第 111 行）约 7.6 秒；远小于 900 秒 TTL。
- 文件选择：通过 CDP `DOM.setFileInputFiles` 选择 `test-input/aicore-declared-20x20.png`（`h5/02-walk.mjs` 第 73、217 行）。这是文件选择模拟，不是系统文件对话框，不写成人工选择。
- 网络记录：`h5/requests.json` 共 23 条；`h5/walk.json` 第 282 行记录总数。上传相关实测：
  - `POST /api/v1/aicore/ocr/uploads` 200，响应 `imageKey=cert/oss/2026/12/general/b281bc2c616c/ab83ee4951c047e4.png`；响应 timestamp `15:57:58.222Z`；OPTIONS 200。
  - 页面直传本机 `http://127.0.0.1:8083/aicore/mock-oss/cert/oss/2026/12/general/b281bc2c616c/ab83ee4951c047e4.png?...&Signature=[REDACTED]`，POST 200（`h5/requests.json` 543–561 行，status 在 557 行）；OPTIONS 204（573–585 行，status 在 585 行）；随后 OCR OPTIONS 200、POST 202、tasks GET 200、tasks OPTIONS 200。`access-control-allow-origin: http://127.0.0.1:5173` 在 `h5/requests.json` 第 560、590 行可查。
  - OCR：`POST /aicore/ocr` 202（`h5/requests.json` 第 631–646 行，status 202 在 646 行）；提交后 `taskId=task_202612e6dcb0455af640f1baa00`（`h5/walk.json` 第 170 行）。
  - tasks：`GET /api/v1/aicore/tasks/task_202612e6dcb0455af640f1baa00` 200，`status=SUCCEEDED`、`progress=100`、`fields` 5 项（`h5/walk.json` 170–205 行）。
- 页面 DOM 回读（`h5/walk.json` 第 229 行起）：
  - `dataTier=confirm`（229 行）；`confidence=最低置信度 83.1%`（232 行）。
  - 5 个字段：统一社会信用代码 `11010886******1789` 86.6%（confirm）、名称 `示例市示例商贸有限公司` 92.8%（direct）、法定代表人 `张**` 83.1%（confirm）、有效期至 `2028-07-14` 86.6%（confirm）、经营范围 `日用百货零售；日用百货零售（依法须经批准的项目除外）` 92.8%（direct）（233 行起）。
  - 建议文案「缺少申报类目，类目比对已转人工」；按钮「确认无误」；红线「AI 只标记，不自动采纳、不替你提交」；页面有「识别完成：处理动作由你确认后生效」。未点击「确认无误」，未做采纳/提交。
- 计数（`h5/walk.json` 446–453 行）：`uploadsCalls=2`（POST+OPTIONS）、`mockOssCalls=2`、`exactOcrPostCalls=1`、`tasksGetCalls=1`、`ossExampleComCalls=0`、`ossExampleComFailures=0`、`testAnswerCalls=0`、`testAnswerCallsAll=0`。`oss.example.com` 在 `h5/requests.json` 中 0 次。
- 页面 console：`errorOrWarn=[]`、`exceptionCount=0`（第 455–458 行）。
- H5 结论（本单实测）：mock 上传 → 本地替身对象存储 200 → 提交 OCR 202/code0 → tasks SUCCEEDED 且字段渲染，页面无 error/warn；**mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）**。不据此宣称真实 OSS/真实视觉检测。

### H5 本地 http 上传地址实测

- 实测收到本机 http 地址的 mock-oss 请求并 200/OPTIONS 204；页面接受 `http://127.0.0.1:8083/...` 上传地址（`h5/requests.json` 543–561 / 573–585 行、590 行；`h5/walk.json` 显示 `ossExampleComCalls=0`）。
- 该结论只证明 H5 页面接受该本地 http 地址，不外推真实 OSS 或公网地址。

## 五、微信开发者工具（automator）页面级走查（真实 UI，非真机）

- 运行包：`apps/miniprogram/dist/build/mp-weixin`（W151 重建包）；08 页 `pages/merchant/ocr/index`。
- 入口：清空 storage → `reLaunch pages/home/index` → `switchTab pages/mine/index` → 登录 → 首页 `pages/home/index` → 我的 → `pages/merchant/ocr/index`。
- 登录多次尝试均保留（未删除、未覆盖）：
  - attempt1 start `16:40:34.636Z`，verify 失败（200 success=false）`16:40:39.810Z`。
  - attempt2 start `16:42:14.230Z`，verify 请求 timeout。
  - attempt3 start `16:48:00.918Z`，verify 失败 `16:48:07.131Z`。
  - attempt4 start `16:55:27.917Z`，verify 失败 `16:55:33.458Z`。
  - attempt5 start `17:11:16.025Z`：验证码 `JZQN`（Bot 颜色分离 ASCII 位图转写，非真人手工读图、非 OCR）；verify 200/code0/success=true，verifyToken 长 21，timestamp `2026-12-20T17:11:22.222652800Z`；login 200/code0、expiresIn=900、accessToken 长 324 / refreshToken 长 325（均脱敏），timestamp `17:11:22.735353700Z`；`routeAfterLogin=pages/home/index`（`mp/attempt5/02-failure.json`、`02-login-verify.redacted.json` 第 23 行、`02-login-login.redacted.json` 第 29 行）。
- 文件选择失败与绕过（如实保留）：
  - `wx.chooseImage` 在该基础库（SDKVersion 3.18.2，`mp/attempt5/02-failure.json` 第 30 行）不存在：`Error: Uncaught Error: wx.chooseImage not exists`（第 207 行）；`wx-probe.mjs` 的 stdout 未单独落盘，不作为结论；attempt5 之后未改代码。
  - attempt6（start `17:30:04.624Z`）：运行时注入 `wx.chooseImage`，返回宿主绝对路径 `C:/soft/.../walk/test-input/aicore-declared-20x20.png`；`POST /aicore/ocr/uploads` 200（`17:30:13.928Z`，imageKey `.../fea778f3de2347b5.png`），随后 `wx.uploadFile` 失败：`uploadFile:fail createUploadTask:fail file not found`（`mp/attempt6/03-failure.json` 第 104、117 行）。
  - attempt7 的 04 轮（start `17:33:43.837Z`）：运行时注入 `chooseImage` 返回沙箱路径 `http://usr/w155-aicore-declared-20x20.png`（`04-failure.json` 第 12、19、89 行）。上传/直传/提交：
    - `uploads` 请求开始 `17:34:01.234Z`，HTTP 200，timestamp `17:34:01.811301Z`，imageKey `cert/oss/2026/12/general/b281bc2c616c/f80b9aa6839342b5.png`（`mp/04-all-requests.redacted.json` 第 35–41 行）。
    - 直传 `POST http://127.0.0.1:8083/aicore/mock-oss/...` HTTP 200、`{"code":0}`（`mp/04-all-requests.redacted.json` 第 52–63 行；`04-failure.json` 第 83、91 行 `urlHost=127.0.0.1:8083`、`requestIsLocalHttp=true`）。
    - `POST /api/v1/aicore/ocr` 202、code 0，taskId `task_202612a5c94f1ff7f848c49ced4`，dataStatus PROCESSING（`04-all-requests.redacted.json` 第 71 行；`04-failure.json` 第 103–105 行）。
    - 实际网络 5 条（`mp/04-all-requests.redacted.json` 共 5 个请求：uploads POST、mock-oss POST、OCR POST、tasks GET ×2）；`04-failure.json` 的 `ocr.tasks` 有 8 条观测，其中 7 条同时间戳 `17:34:10.831Z`、1 条 `17:34:13.622Z`，实际只发 2 个 GET，不能把观测数当请求数（`mp/04-all-requests.redacted.json` 第 4–15、35–41、52–63、83–102、118–137 行）。
    - 04 在尝试读取页面 `.ocr-result` 时 automator 抛 `Error: [object Object]`（`04-failure.json` 第 301 行），因此未生成 `04-walk.json`；失败保留，未修饰。
    - `04-failure.json` 的 `fileSelectionMock.restored=true` 是脚本误标；实际恢复发生在 05（`05-walk.json` 第 640–642 行，`wxChooseImageRestore`，`typeofNow=undefined`）。本目录未修改该 JSON，仅在此注明。
    - 04 的最终任务状态（只读取证）：`taskId=task_202612a5c94f1ff7f848c49ced4`、`SUCCEEDED`、`progress=100`、`fieldsCount=5`（`04-failure.json` 第 195–204 行）。
- 05 只做结果页只读回读：不重新登录、不重新上传、无新业务请求。
  - 5 条请求来自 04 留在页面 JS 的 `globalThis.__w146.log` 转存（`05-continue.mjs` 第 97 行；`05-continue.mjs` 的转存逻辑与 `05-walk.json` 第 293–296 行）；不是 05 新发出的请求。计数：`uploadsPosts=1`、`mockOssRequests=1`、`ocrPosts=1`、`tasksGets=2`、`testAnswerCalls=0`、`ossExampleComCalls=0`、`ossExampleComFailures=0`、`refreshCalls=0`（`05-walk.json` 第 622–632 行）。
  - 页面 DOM：`dataTier=confirm`（194 行）、`dataRegion=result`（195 行）、`confidence=最低置信度 71.9%`（198 行）；`ocrResult.fields` 共 20 个节点，仅 1–5 非空（`05-walk.json` 中 `ocrResult.fields`）：统一社会信用代码 `11010894******3663` 79.7%（confirm）、名称 `示例市示例商贸有限公司` 76.8%（confirm）、法定代表人 `张**` 71.9%（confirm）、有效期至 `2028-07-12` 79.7%（confirm）、经营范围 `日用百货零售；食品销售（依法须经批准的项目除外）` 76.8%（confirm）。
  - 建议文案、按钮、红线与 H5 同；页面有「识别完成：处理动作由你确认后生效」。未点击「确认无误」。
  - 05 的 30 条 `readErrors`（`05-walk.json` 第 10–128 行）：20 个 `.ocr-result__field` 节点中 6–20 为空，对其读取 `data-field` 和 `data-field-tier` 各失败一次，共 30 条（最后一项 `field[20].data-field-tier`）；这是对空节点的只读探测失败，不是页面缺陷。
  - 页面 console：1 条 `{at:1797788051544, source:"console.error", text:"{}"}`（`05-walk.json` 第 633–637 行），时间 `17:34:11.544Z`，落在 04 两次 tasks GET 之间；来源未定位。因此**不能写 console 0 条**。
- MP 结论（本单实测）：在运行时注入文件选择、沙箱路径与本地 http 直传条件下，mock 上传、本地替身对象存储 200、提交 OCR 202、tasks SUCCEEDED、结果页字段与红线文案呈现；**mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）**。该结论不等于原生文件选择器、真机或真实 OSS 通过。

### MP 本地 http 上传地址实测

- 实测 `wx.uploadFile` 向 `http://127.0.0.1:8083/aicore/mock-oss/...` 直传 HTTP 200、`{"code":0}`、`requestIsLocalHttp=true`（`mp/04-all-requests.redacted.json` 52–63 行；`04-failure.json` 83/91 行）；页面随后允许提交并进入 202。
- 该结论仅证明该次运行时注入的文件路径 + 本机 http 地址被接受，不写成原生选择器或真实 OSS 通过。

## 六、两端差异与失败/残余

### 两端差异

| 事项 | H5 | 微信开发者工具 | 处理/说明 |
|---|---|---|---|
| 登录耗时 | 登录后约 7.6 秒发起 uploads | 登录 17:11:22Z → 04 uploads 17:34:01Z，约 22.64 分钟；attempt6 为约 18.7 分钟 | 见 TTL 残余 |
| 文件选择 | CDP `DOM.setFileInputFiles` 模拟 | 运行时注入 `wx.chooseImage` + 沙箱路径 | 均非原生/系统对话框实测 |
| OPTIONS | mock-oss/OCR 有 OPTIONS 200/204 | 5 条网络无 OPTIONS | 只记差异，不判缺陷 |
| console | 0 error/warn，exception=0 | 1 条来源未定位的 `console.error` | 见残余 |
| 字段 tier | 3 confirm + 2 direct | 5 项皆 confirm | 均为 mock 模拟值，不评准确性 |
| 字段值 | 统一社会信用代码尾 1789、有效期 2028-07-14、最低 83.1% | 尾 3663、有效期 2028-07-12、最低 71.9% | 均为 mock 哈希模拟值，不评准确性 |
| 失败轮 | 1 轮 verify 失败保留 | attempts 1–4 失败/超时、attempt5 chooseImage 失败、attempt6 file not found、04 automator 失败均保留 | 失败未覆盖 |

### 残余与风险（本单不修、不改配置、不重测）

1. **MP token TTL 未核实**：attempt5 登录 `17:11:22.735Z` 的 `expiresIn=900`；attempt6 uploads `17:30:13.928Z`（间隔 1121.9 秒 / 18.70 分钟）、attempt7/04 uploads 请求 `17:34:01.234Z`（间隔 1358.5 秒 / 22.64 分钟）仍返回 200，OCR 仍 202。已落盘的 MP 证据与 aicore 日志未见 `/acc/auth/refresh` 调用，04/05 `refreshCalls=0`；但刷新可能发生在未抓包的窗口，原因未核实。**建议后端/验收复核网关 token 校验与客户端刷新行为**；本单不判缺陷、不调配置、不重测。
2. MP `wx.chooseImage` 在该基础库不存在、attempt6 宿主路径 `file not found`、attempt7 automator `[object Object]` 属测试自动化/基础库/文件选择方式限制；根因未定位，未改代码。`mp/wx-probe.mjs` 的探测 stdout 未落盘，不能作为 chooseMedia/chooseMessageFile 结论。
3. MP 05 的 1 条 console.error 来源未定位，不能写 console 0 条。
4. MP 运行包开工前/收尾时的整体 hash 未在走查时落盘；收尾后补记了 08 页三个文件的当前 hash（见 `SELF-CHECK.md`），只能说明收尾时状态，不能证明走查全程未变。
5. 可选边界（无 `aicore_redactions` 声明仍 4003）未做；`test-input/aicore-undeclared-20x20.png` 虽存在但未使用，不影响本单结论。
6. 真实 OSS 未接入、F4/G-1 仍开、真实视觉检测未接入、字段值为 mock 哈希模拟值。
7. 两端失败轮与重试全部保留，未覆盖；截图全部未经人工目视核对。
8. 未做 08/4.2 验收判定、未派 8.3b、未通知除总经理外角色。

## 七、aicore 日志行号归属（`aicore-log-slice.txt`，原始 1092–1135 行）

- 1092 当前实例启动；1095 `Started server process [12588]`；1097 env=dev 使用 mock 通道告警；1099 mock 对象存储替身已启用；1100 F4/G-1 仍开告警；1101 `provider=mock`、`ocr 通道=已装配`、`图像源=MockObjectStore（本机 mock 替身、非真实 OSS、重启即丢）`；1102 startup complete；1103 uvicorn 8083。
- 1104–1108、1114–1115、1123–1124 健康检查/openapi；1109–1113 为总经理探测（OPTIONS 204/400、无签名 POST 403），**不是本单证据**；1116–1122 为 H5 请求；1125–1126 为 MP uploads；1127–1131 为 MP attempt7 04 轮；1132–1135 收尾快照。
- 1119 H5 mock 上传成功，imageKey 尾 `ab83ee4951c047e4`；1120 mock-oss POST 200；1127 MP mock 上传成功，尾 `f80b9aa6839342b5`；1128 mock-oss POST 200。
- 日志无 token/Authorization 明文；只引用关键行，未复制整文件到证据目录。

## 八、脱敏与扫描

- 已脱敏 9 个文件：`h5/requests.json`、`mp/04-all-requests.redacted.json`、`mp/04-failure.json`、`mp/05-all-requests.redacted.json`、`mp/05-walk.json`、`mp/attempt7/04-all-requests.redacted.json`、`mp/attempt7/04-failure.json`、`mp/02-login-login.redacted.json`、`mp/attempt5/02-login-login.redacted.json`。
- 脱敏规则：Authorization/Bearer 去除或 `[REDACTED]`；JWT、签名、令牌值不保留；查询串 `Signature=[REDACTED]`；token 值记录为 `[REDACTED:length=N]`；不打印密钥。
- 扫描范围：本目录 227 个常规证据文件（165 个文本 + 62 个 PNG；不含 `SHA256SUMS.txt`、`SHA256SUMS.verify.txt`、`SHA256SUMS.sha256` 三个产物）。最终结果：文本文件 **0 命中**；JSON **48/48 可解析，bad=0**。详见 `SECRET-SCAN.txt`。
- `test-answer` 调用 0 次（H5 `h5/walk.json` 第 66/452/453 行；MP `mp/05-walk.json` 第 627 行）；`oss.example.com` 调用/失败 0（H5 第 450–451 行；MP 第 628–629 行）。

## 九、截图清单（共 27 张正式图；全部「未经人工目视核对」）

正式图目录：`shots/`。下列每一张截图及本证据目录内其余 35 张失败/过程 PNG 副本（分布在各 attempt/captcha 子目录），**均未经人工目视核对**；截图只作留痕，不作为字段值/DOM 结论的唯一来源，字段结论以 `h5/walk.json`、`mp/05-walk.json` 的 DOM 回读为准。

H5（10 张）：

| 文件名 | 阶段 |
|---|---|
| W155-08-H5-01-login-captcha.png | 登录页/验证码 |
| W155-08-H5-02-captcha-zoom.png | 验证码放大 |
| W155-08-H5-03-login-filled.png | 填入账号/验证码 |
| W155-08-H5-04-login-landed.png | 登录落地 |
| W155-08-H5-05-home.png | 首页 |
| W155-08-H5-06-mine.png | 我的 |
| W155-08-H5-07-ocr-before-upload.png | OCR 上传前 |
| W155-08-H5-08-ocr-after-upload.png | 上传后 |
| W155-08-H5-09-ocr-result.png | 识别结果 |
| W155-08-H5-10-ocr-final.png | 最终页 |

MP（17 张）：

| 文件名 | 阶段 |
|---|---|
| W155-08-MP-01-login-captcha.png | 登录页/验证码 |
| W155-08-MP-01b-captcha-before-refresh.png | 换一张前 |
| W155-08-MP-01c-login-captcha-refreshed.png | 换一张后 |
| W155-08-MP-02-login-filled.png | 填入 |
| W155-08-MP-03-after-login.png | 登录后 |
| W155-08-MP-04-mine.png | 我的 |
| W155-08-MP-05-ocr-before-upload.png | OCR 上传前 |
| W155-08-MP-06-ocr-before-upload-r2.png | 重试上传前 r2 |
| W155-08-MP-07-ocr-after-upload.png | 上传后（失败） |
| W155-08-MP-10-ocr-ready-r4.png | 04 轮就绪 |
| W155-08-MP-11-ocr-after-upload-r4.png | 04 轮上传后 |
| W155-08-MP-12-ocr-result-r5.png | 05 结果页 |
| W155-08-MP-13-ocr-final-r5.png | 05 最终页 |
| W155-08-MP-90-login-verify-failed.png | 验证失败 |
| W155-08-MP-99-failure.png | 失败 |
| W155-08-MP-99-failure-r3.png | 失败 r3 |
| W155-08-MP-99-failure-r4.png | 失败 r4 |

- 全证据目录 PNG 总数 62；正式 27（均在 `shots/`）；其余 35 为失败/中间过程副本（分布在各子目录，含 H5 attempt1、MP attempts/captcha 原始副本），同样未经人工目视核对。
- 所有截图说明中的「未经人工目视核对」不因脚本/DOM 读取而改为已核对。

## 十、目录树、SHA 与自校验

- 证据根目录最终：227 个常规证据文件（165 文本 + 62 PNG）+ 3 个 SHA 产物 = 230 个文件。
- `SHA256SUMS.txt`：用 Node `crypto` 生成，覆盖**除 3 个 SHA 产物外的 227 个常规证据文件**；相对路径为 POSIX 形式，按 JS 字符串排序；每行 `<sha256>  <path>`。
- `SHA256SUMS.verify.txt`：独立脚本复算输出；实际为 `entries=227 mismatches=0 missing=0 unlisted=0`。
- `SHA256SUMS.sha256`：`SHA256SUMS.txt` 自身的 sha256。
- `SELF-CHECK.md`：逐项核对表、真实命令与输出、未确认项。
- `SECRET-SCAN.txt`：扫描范围、9 个脱敏文件、命中与 JSON 解析结果。
- 目录其余内容包括：`shots/`（截图）、`test-input/`（专用测试 PNG 与生成日志）、`h5/`（脚本、请求、DOM、失败轮）、`mp/`（脚本、请求、失败轮、结果页回读）、`env/`（前后快照、DevTools 证据、日志切片元数据）、`aicore-log-slice.txt`、`cdp-lib.mjs`。
- SHA 产物生成后不再修改被覆盖的 227 个文件；清单自身 sha 不写入 `SELF-CHECK.md`（避免循环），只在 `SHA256SUMS.sha256` 与本回执中给出。
