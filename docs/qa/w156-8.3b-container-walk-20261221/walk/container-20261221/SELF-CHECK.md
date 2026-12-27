# SELF-CHECK — W160 派单逐条自检

- 自检时间：2026-12-21T10:44:45Z（UTC）；证据根 `C = docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/`
- 依据：W160 派单（替换已取消 W158）、总经理 12-21 15:44 的 CORS 风险提示、W156 原派单中仍适用部分
- 状态口径：**通过 / 部分 / 阻断 / 未覆盖**；部分与阻断不写成通过，不判定 8.3，不勾选任何复选框
- 结论主报告：`README.md`；机器摘要：`SUMMARY.json`；失败轮：`FAILED-ATTEMPTS.md`；扫描：`SECRET-SCAN.txt`；完整性：`SHA256SUMS.txt`

## 一、走查范围（W160 一）

| # | 要求 | 状态 | 证据与说明 |
|---|---|---|---|
| 1.1 | H5（15173）页面级 01–07 | **部分** | 01 登录、02 首页、05 红黑榜、07 助手**通过**；03 一店一档、04 下单、05 我的订单**阻断**；06 我的**受限**（`cred/score/mine` 500、wallet 504）。逐组见 README §5、`h5/attempt9/h5-walk.json`、`resume-r2/`、`resume-r3/` |
| 1.2 | MP（automator，基础库 3.18.2）页面级 01–07 | **部分** | 01 登录、02 首页、05 红黑榜、07 助手**通过**；03 详情 500、04 下单**阻断**（`mp-walk.json.errors[0].line=04-order`，`orderDetailSkipped=true`）；06 **受限**；证据 `mp-walk.json`、`0x-*/requests-MP.json`、`resume-mp-04/`、`resume-mp-04b/` |
| 1.3 | H5 08 证照/OCR 全组 | **通过（仅 mock 链路闭环，M1 口径）** | 页面提交 `POST /aicore/ocr/uploads` 200 → mock-oss 200 → `POST /aicore/ocr` **202** → 轮询 200 `SUCCEEDED`；`08/h5/`、README §7；**挂四条边界**（见 §五），不写「OCR 通过」「容器通过」 |
| 1.4 | MP 08 全组 | **阻断** | attempt1/2 页面提示「验证码不正确或已过期，请重新获取」（只记现象，根因未判定）；第三次 10:09Z 栈已 down；无成功轮、无 MP 08 OCR 请求；`08/mp/`、README §7.7。01–07 的通过不混入 08 |
| 1.5 | MP 独立临时构建指向 18081；不覆盖旧 dist | **通过（mtime 未采集）** | `VITE_API_BASE_URL=http://127.0.0.1:18081/api/v1` → `.tmp/w156/mp-18081`：194 文件/436,855B，`18081` 出现 2 次、`8081` 0 次；旧 dist 194 文件/436,853B，前后 files/bytes 与 4 个关键 sha（app.json `9a3b3355…`、app.js `0a04826c…`、project.config.json `7e727733…`、common/vendor.js `8e6eefe2…`）不变（`env/env-before.json`/`env-after.json` 的 `mpDist`、`baselineCompare.identical=true`）；临时构建与旧 dist 相比 3/4 sha 相同，`common/vendor.js` 因内联 API base 由 `8e6eefe2…` 变为 `cbde3d79…`（仅临时构建）；**旧 dist mtime 未采集**，如实列为未覆盖 |
| 1.6 | 01 验证码由 Bot 转写（注明非真人目视）；不关验证码/鉴权/限流；不调 test-answer | **通过** | H5 `h5/attempt9/h5-walk.json.captchaRead.source` =「页面实际渲染的图形验证码（Bot 将 PNG 主色分离为 ASCII 位图后转写…非 OCR；未调用 test-answer、未读取服务端日志）」；MP `mp/01-capture.json` 同类；全部走查 `testAnswerCalls=0`（H5/MP/08 各记录） |
| 1.7 | 容器内演示登录经网关 3 账号 + 页面真实登录流程 | **通过** | API：`env/demo-login/run2.txt` 三账号 200（见 README §8）；页面：H5 01 账号 13800001111 真实验证码登录成功、H5 08 账号 13800002222 真实验证码登录成功、MP 01 13800001111 真实验证码登录成功（`h5/attempt9/`、`08/h5/a-real-login/`、`mp-walk.json`）；前端无调用网关 `/acc/auth/demo-login` 的页面入口（MP 登录页另有本地「演示：完成登录」按钮，仅写 `demo.access.*` 假会话、不请求网关，见 README §8） |
| 1.8 | 07 对话内推荐卡 5 张 + 25 条理由 | **通过（两端）** | H5：`recommendationsCount=5`、`totalReasons=25`、`reasonCounts=[5,5,5,5,5]`，来源 `POST /assist/chat` 响应（`h5/attempt9/07-assistant/chat-response.redacted.json`），DOM `cardCount=5`、`regions=[ready/chat-reply]`；MP：`mp-walk.json.assistant07`（5/25、`cardCount=5`、`dom-recommend.json`）。见 README §6 |
| 1.9 | 08 判别证据、偏差、sha、端口、边界 | **部分** | 见第二节 PM 6 条逐项；未完成项为 `/tmp/w156-fwd.log` 未导出、注入值实为 15173（非派单 18083）、旧 dist mtime 未采集、CORS before/after 探针与页面观测差异（见 2.3） |
| 1.10 | 失败轮原样保留、不缩规模、不换口径、不用宿主顶替 | **通过** | 失败轮见 `FAILED-ATTEMPTS.md`；URL host:port 统计 `request-hostport-stats.json`：8081/8083/18083=0；宿主 aicore 窗口 0 新增；未修改任何旧证据 |

## 二、08 必须满足的 PM 6 条（W160 二）

| # | 要求 | 状态 | 证据与说明 |
|---|---|---|---|
| 2.1 | 容器 mock 存储侧命中记录（容器日志 `POST /aicore/mock-oss/...` + `/tmp/w156-fwd.log`，down 前导出）；同窗口宿主 aicore mock-oss、POST /aicore/ocr 新增 0；起止时间 UTC | **部分** | 容器日志已导出：`08/aicore-container.log`（962,371B）与 `08/aicore-container-requests-08.txt` 行 **819**（uploads 200 09:31:48.441Z）、**820**（mock-oss 200 09:31:48.477Z，来源 172.19.0.13 = h5 nginx）、**854**（POST /aicore/ocr 202 09:37:42.289Z）；窗口起点 `08/window-start.txt` 09:03:07Z；宿主 `08/host-aicore-window-20261221.json`（09:49:31Z）与 `08/host-aicore-final-check-20261221.json`（10:23:30Z）：1560 行、3/2/7 不变、`windowNewLines=0`/`windowNewPostMockOss=0`/`windowNewPostOcrExact=0`。**`/tmp/w156-fwd.log` 未导出**：Option A（07:55:47Z）已移除转发器，容器 10:00:41Z down 后消失，未能在 down 前单独导出；窗口内无转发器，mock 命中改由容器 aicore 日志 line 820 证明（README §7.5 已披露） |
| 2.2 | 偏差原样留痕：注入变量名+值、18083→8083 发布行、转发命令与存活、不用服务名原因、随容器消失未入镜像/仓库 | **部分（有偏差）** | 实注入 `AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:15173`（`08/container-inspect.json` env、`impl/optionA-aicore-after.txt`），**不是派单写的 18083**；Option A 后 `no public port '8083' published`、宿主 18083 NONE/连接拒绝（`impl/optionA-aicore-after.txt`、`impl/18083-before.txt` 开工前 not listening），18083 发布行已不存在；Option B 期转发器 `python -u /tmp/w156-fwd.py` 与「服务名不可用（回环地址守卫 fail-closed + 浏览器不解析服务名）」记录在 `impl/container-forwarder.txt`（总经理侧）；镜像仍 `msz/aicore:0.1.0-SNAPSHOT fbb66c083248` 未变、窗口期 nginx 响应改写不写仓库/交付包（`impl/optionA-nginx.diff`）。**偏差**：`/tmp/w156-fwd.log` 与转发器存活 ps 证据未在本单 `C/` 内，仅有 impl 记录 |
| 2.3 | H5 交付 sha 前后不变；MP 临时构建不覆盖旧 dist（hash+mtime 前后）；CORS 只临时放行 15173，给 OPTIONS before/after（8081 无 ACAO/403，18081 200+ACAO 15173）；鉴权/限流未关 | **部分** | H5：15173 响应 578,428B / `1d47544e…`（nginx 响应层 8081→18081，比交付多 2B）；交付文件 5173 前后 578,426B / `ab0372b8…`、PID 1436 不变（`env/env-before/after`）；MP：见 1.5（sha 同，mtime 未采集）。CORS：**页面实测** `08/h5/requests.json` seq1 OPTIONS 200，请求头 `Origin: http://127.0.0.1:15173`、响应 `Access-Control-Allow-Origin: http://127.0.0.1:15173`、`Allow-Credentials: true`、`acao=15173`、`corsError=None`；`h5/attempt9/01-login/requests-H5.json`、`h5-requests-all.json` 同样带 ACAO 15173；18081 共 3 条 OPTIONS（08）、attempt9 2 条。**对照探针**：`impl/gateway-cors-before-after.txt`（03:58:18Z）对 Origin 5173/localhost/15173 在 host:8081 与 cont:18081 **均未观察到 ACAO**；与页面实测不一致，原因未查明，**以页面级实测捕获为实时证据**，此差异列为观察项。8081 无 ACAO/403 仅有该 impl 探针记录，本单未另做探测。鉴权/限流：未关闭；观察到未登录 prelogin 3×401（MP 01 取图轮、MP 08 attempt1/2）、验证码校验失败轮保留；限流阈值/熔断未改（无配置改动） |
| 2.4 | 端口/回滚：18083 开工前空闲；收尾不由走查者 down/重启/动 8081/5173/宿主 aicore | **通过** | `impl/18083-before.txt`（not listening）；本单未 down/未重启任何容器或宿主服务；10:00:41Z 由总经理 compose down（`impl/compose-down.txt`、`impl/down-end.txt`）；10:15/10:16Z 复核 9420/18888/5415 无监听、compose 0/0、宿主 9 服务 PID 不变、5173 PID 1436（`env/env-after.json`、`impl/final-close-check.txt`） |
| 2.5 | 走不通如实阻断；不许宿主 aicore 顶替；01–07 通过不混入 08 | **通过** | MP 08 阻断如实记；08 走容器 aicore（容器日志命中）；宿主 aicore 窗口 0 新增；08 单独成节，结论不引用 01–07 |
| 2.6 | 不改业务代码/镜像/compose；不改 tasks.md/pending.md/旧证据；不勾 8.3、不 commit | **通过** | 本单只新增 `C/` 内文件；`git rev-parse HEAD` 与 porcelain 计数见第七节；未 commit；未改 tasks.md；未改旧证据；镜像 sha 未变 |

## 三、证据与目录（W160 三）

| # | 要求 | 状态 | 证据 |
|---|---|---|---|
| 3.1 | 新建 `walk/container-20261221/`；W158 准备脚本留在 walk/ 原位不混 | **通过** | `C/` 新建；`walk/PAUSED-W158-NOTE.md`、`walk/cdp-lib.mjs` 仍在 `walk/` 根，未进 `C/` |
| 3.2 | INDEX.md、逐组请求/响应/DOM 回读/截图、环境前后、演示登录轮次、失败轮、请求计数、密钥扫描、SHA256SUMS（node crypto 生成并自校验）、关键行号 | **通过** | `INDEX.md`、`README.md`（§5 请求计数与行号、§12 host:port）、`SELF-CHECK.md`、`SUMMARY.json`、`FAILED-ATTEMPTS.md`、`SECRET-SCAN.txt`、`SHA256SUMS.txt`、`SHA256SUMS.verify.json`；逐组目录 `01-login/`…`07-assistant/`、`08/`、`env/`、`h5/`、`mp/`、`resume-*`、`defects/`、`shots/`、`test-input/`、`scripts-archive/` |
| 3.3 | 截图注「未经人工目视核对」 | **通过** | `README.md`、`INDEX.md`、各组 `*Note`/`screenshotsNote`、`shots/` 说明均标注；全部截图未经人工目视核对 |
| 3.4 | token/签名脱敏；最终扫描结果 | **通过** | `REDACTIONS.md`；`SECRET-SCAN.txt`（命令+真实输出，见下）；token 一律 `[REDACTED:length=N]`、签名 `[REDACTED:signature]` |
| 3.5 | 走查中工具挂起拆小命令 | **通过** | 全程命令短步执行；无遗留后台作业 |

## 四、08 专项核对（PM 6 条之外，走查 §三 及总经理 15:44 CORS 提示）

| 项 | 状态 | 证据 |
|---|---|---|
| 08 窗口内 `POST /aicore/ocr` 恰好 1 次、202/200 | **通过** | `08/h5/submit-round/requests.json` seq1 `POST /aicore/ocr` **202**（09:37:42.021Z）、seq2 OPTIONS 200；容器 `08/aicore-container-requests-08.txt` 行 854（09:37:42.289Z）**仅 1 条**；宿主窗口 0 新增；窗口外 08:01 探针 OCR 500（行 67）不计入本单窗口 |
| `code=0`、任务终态 SUCCEEDED、有识别字段、`oss.example.com` 0/0、test-answer 0 | **通过** | `08/h5/ocr-task-9846.json`：poll 09:45:47.719Z，`status=SUCCEEDED`、`progress=100`、`code=0`、`finishedAt=09:37:43.395Z`；5 字段（统一社会信用代码 `33010632******9571` 0.8216、名称 `示例市示例食品有限公司` 0.787、法定代表人 `王**` 0.7316、有效期至 `2028-05-16` 0.8216、经营范围 0.787）；`matchResult.validity=VALID`、`needsManualReview=true`；窗口内 `oss.example.com` 0 次 0 失败（宿主 `ossExampleCount=1` 为窗口前既有行，非本窗口）；`testAnswerCalls=0` |
| 08 页面报错/DOM | **通过** | `08/h5/console.json`：1 条 console.error `GET /api/v1/cred/score/mine 500`（与 06 同源缺陷），无 XHR 失败/CORS 报错；`08/h5/ocr-result-9846.html` 显示「需确认…AI 只标记，不自动采纳、不替你提交」；`ocr-result-9846.txt` 不存在（只引 `.html/.json/.png`） |
| CORS 风险（`mock_oss.py:58-60` 白名单仅 5173/ localhost:5173） | **通过（同源避开，未改任何绕过）** | 页面 mock 上传走同源 `http://127.0.0.1:15173/aicore/mock-oss/...`（nginx `location /aicore/mock-oss/` 代理进容器 aicore），`08/h5/requests.json` 无对应 OPTIONS、`08/h5/console.json` 无 CORS 报错；容器行 820 来源 172.19.0.13；**未改 Origin、未关 CORS、未改用宿主 aicore、未用 5173 冒充**；若走 18083 预期预检 400 无 ACAO（`impl/aicore-mock-oss-cors-probe.txt`），本轮未触发 |
| 08 四条边界随结论 | **通过** | 见 README §7.6：真实 OSS 未接入（F4/G-1 仍开）、真实视觉检测未接入、识别为 mock 哈希模拟值、仅容器内 mock 口径非真机；不写「OCR 通过」「容器通过」「可交付镜像」「生产就绪」 |
| 08 结论不掺入 01–07 | **通过** | README §2/§7 分列；本自检分列 |

## 五、未覆盖 / 偏差 / 观察项（如实，不掩盖）

1. **MP 08 阻断**：attempt1（09:43:50–09:46:06Z）、attempt2（09:49:00–09:51:56Z）均超时 `mine after login`，页面提示验证码不正确或已过期，未登录成功、无 MP 08 请求；根因未判定；第三次 10:09Z 取图时栈已 down（`08/mp/01-capture-failure.json`）。
2. **H5 03/04/05-orders 阻断、06 受限**：cred AES 解密 500（`defects/cred-aes-*`），trade 月表缺失 500（`defects/trade-order-table-missing-*`），网关 504（`defects/gateway-504-*`）。
3. **旧 dist mtime 未采集**：`env/env-before.json` 仅记录 files/bytes/keyShas；`.tmp/w156` 收尾删除后不可补采。
4. **`/tmp/w156-fwd.log` 未导出**：Option A（07:55:47Z）移除转发器，容器 down 后消失；改由容器 aicore 日志 819/820/854 与宿主 0 新增判别。
5. **注入值偏差**：派单写 `http://127.0.0.1:18083`；窗口实态（Option A）为 `http://127.0.0.1:15173`（同源 nginx 代理），18083 发布行在 Option A 后不存在；`impl/18083-before.txt` 与 `env/env-before.json` 的 18083 监听状态取于 Option B 期。
6. **08:01 选项 A 探针窗口外**：uploads 200（line 63）、mock-oss 200（line 64）、OCR 500 code 5000 trace `8a94ff97-7e0f-49c8-964e-4a80b61d94a8`（line 67），早于本单窗口 09:03:07Z，为探针非页面证据，不计入 08 结论。
7. **gateway-504 日志 0841 为空**：`defects/gateway-504-20261221T0841.log` 0 字节；0831 日志仅 1 行 08:31:45.110Z。
8. **CORS before/after 探针与页面实测不一致**：见 2.3；以页面实测为准，探针差异未查明，列观察项。
9. **MP 04 续轮未完成下单**：`resume-mp-04` chat 200、`resume-mp-04b` submit 500；`mp-walk.json.errors[0].line=04-order`，`orderDetailSkipped=true`。
10. **MP 08 相关记录 16 条 URL 字段**（`request-hostport-stats.json`），实际请求 attempt1/2 各 5 条（3×401 + 2×200），无成功轮。
11. **W158 已取消**：其 `PAUSED-W158-NOTE.md`、`cdp-lib.mjs` 留在 `walk/` 根，未混入 `C/`。

## 六、W156 原派单中仍适用的要求（核对）

| 项 | 状态 | 说明 |
|---|---|---|
| STACK-READY 与栈健康 | **通过** | 03:52:01Z `impl/STACK-READY.txt`；12 容器 Up/healthy、15173 200、18081 可达；本单 env-before 12/12 healthy |
| MP 临时构建记录命令/退出码/产物端口/旧 dist sha | **部分** | 产物计数/关键 sha 见 `env/env-before.json` 的 `mpNewBuild`（194 文件/436,855B、`18081`×2、`8081`×0、3/4 sha 同旧 dist、vendor 因内联 base 变化）与 `mpDist`（旧 dist 前后一致）；**构建命令文本与退出码未落盘**（`.tmp/w156` 收尾清理后不可回溯，`C/` 内仅 README §1 记录环境变量 `VITE_API_BASE_URL`），**旧 dist 与临时构建 mtime 未采集**——如实列为未覆盖，不编造 |
| 适配 W138 脚本到本窗口 | **通过** | `C/scripts-archive/` 归档 11 个脚本 + README；`h5/`、`mp/`、`cdp-lib.mjs` |
| 证据骨架（INDEX、逐组、before 快照） | **通过** | `INDEX.md`、`01-login/`…`07-assistant/`、`08/`、`env/env-before.*` |
| 01–07 两端页面级、失败轮保留 | **部分** | 逐组见 1.1/1.2；失败轮 `FAILED-ATTEMPTS.md` |
| 请求 host:port 统计、8081/8083=0 | **通过** | `request-hostport-stats.json`：8081/8083/18083=0；593 URL 字段，剔除 env 入口扫描 2 条后 569 条 |
| 容器内 demo 登录 3 账号 + 会话验证 + 无页面入口 | **通过** | `env/demo-login/run2.txt`、`requests-redacted.json`、`frontend-entry-scan.json`；无页面入口，经网关 API |
| 08 暂不做（原 W156 阶段）→ 后续派单授权 | **通过** | 本单已按 W160 完整执行 H5 08，MP 08 阻断 |
| SECRET-SCAN、SHA256SUMS、回执 | **通过** | `SECRET-SCAN.txt`、`SHA256SUMS.txt`/`.verify.json`；回执向总经理 |
| 不判定 8.3、不勾选 | **通过** | 未勾 tasks.md、未 commit、结论不写 8.3 通过 |

## 七、校验与仓库状态（自检时实测，2026-12-21T11:10Z–11:13Z）

下列命令均在仓库根 `C:\soft\progrom\Livelihood-Platform` 执行，真实输出摘录：

1. `npx openspec validate --all --strict`（2026-12-21T11:10:09Z 起，exit 0；末行）
```
Totals: 34 passed, 0 failed (34 items)
```
2. `node scripts/check-doc-consistency.mjs`（2026-12-21T11:10:55Z，exit 0；末尾）
```
无差异。

PASS 19 / FAIL 0 / SKIP 3
```
3. 仓库状态
- `git rev-parse HEAD` = `97898e3847866a02b0d3211f9ff63089e9fba41f`（未 commit）。
- `git status --porcelain` 共 258 行；本单唯一新增为 `?? docs/qa/w156-8.3b-container-walk-20261221/`，其余 257 行为开工前既有工作区改动，本单未改、未提交。
- `openspec/changes/add-handover-package-and-perf-dashboard/tasks.md`：4.2 为 `[x]`（开工前已由 PM 勾选），4.3 为 `[ ]`；本单未改 tasks.md、未勾任何复选框。
4. 交付物与宿主（未动）
- `成果/06-启动包/h5/index.html`：578,426 B，sha256 `ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`（与 `env/env-before.json`、`env/env-after.json` 的 5173 探测一致）。
- `netstat -ano`：`127.0.0.1:5173 LISTENING 1436`（走查前后同一 PID）；9420、18888 无 LISTENING（DevTools/CDP 已关闭）。
- `apps/miniprogram/dist/build/mp-weixin`：194 个文件 / 436,853 B（与走查前记录一致；本单使用 `.tmp/w156/mp-18081` 独立构建，未覆盖旧 dist）。
5. 清单自校验（`SHA256SUMS.verify.json`）
`entries=489, mismatches=0, missing=0, unlisted=0, totalFiles=491`；`SHA256SUMS.txt` 由 node crypto 生成，覆盖除自身与校验结果文件外的 489 个文件（含 `INDEX.md`），排除 `SHA256SUMS.txt`、`SHA256SUMS.verify.json`。本节与 `INDEX.md` 写入后已重算清单并再次自校验，结果不变。
