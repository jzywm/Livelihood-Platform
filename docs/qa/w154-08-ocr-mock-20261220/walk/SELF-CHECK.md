# W155 · 自检与核对记录

- 证据目录：`docs/qa/w154-08-ocr-mock-20261220/walk/`
- 执行：软件公司-测试工程师
- 口径：只记录本单实测；结论只使用允许句。截图全部「未经人工目视核对」。

## 一、逐项核对（对照派单要求）

| # | 派单要求 | 本单证据/核对结果 |
|---|---|---|
| 1 | 准备带 `aicore_redactions` 声明的专用测试 PNG、保存并记 sha | `test-input/aicore-declared-20x20.png`，143B，sha256 `6f97e14978b454d0f4ded5372d261fbd6a9e6eb03d0b24ba679f459d095bf720`；声明 `aicore_redactions=face:1,1,1,1`，见 `test-input/make-png.log`。 |
| 2 | H5 页面真实路径：上传 200 → 本机 mock-oss 200 → 提交 202/code0 → tasks SUCCEEDED → 字段渲染 | 已核对：`h5/requests.json` 543–561 行（mock-oss POST，status 200 在 557 行）、OCR POST 202（646 行）；`h5/walk.json` 170–205 行 tasks；233 行起字段。 |
| 3 | H5 必须实测接受本地 http 上传地址 | 已核对：`h5/requests.json` 543–561 / 573–585 行（POST 200 / OPTIONS 204）与 560/590 行 `access-control-allow-origin: http://127.0.0.1:5173`；`ossExampleComCalls=0`。 |
| 4 | MP 页面真实路径：上传 200 → 本机 mock-oss 200 → 提交 202/code0 → tasks SUCCEEDED → 字段渲染 | 已核对：`mp/04-all-requests.redacted.json` 35–41 行 uploads 200、52–63 行 mock-oss 200、71 行 OCR 202；`mp/attempt7/04-failure.json` 195–204 行 SUCCEEDED；`mp/05-walk.json` 结果页字段 1–5 非空。 |
| 5 | MP 必须实测接受本地 http 上传地址 | 已核对：`mp/04-all-requests.redacted.json` 52–63 行 HTTP 200；`mp/attempt7/04-failure.json` 83/91 行 `urlHost=127.0.0.1:8083`、`requestIsLocalHttp=true`；`resBody={"code":0}`。 |
| 6 | 不得调用 `/acc/captcha/test-answer` | H5 `h5/walk.json` 第 66/452/453 行均 0；MP `mp/05-walk.json` 第 627 行 0；`h5/requests.json` 无 test-answer 请求。两端的 verify/login 均为真实请求。 |
| 7 | `oss.example.com` 失败 0 次 | H5 `h5/walk.json` 450–451 行 0/0；MP `mp/05-walk.json` 628–629 行 0/0。 |
| 8 | aicore 以 `provider=mock` 起、本地替身对象存储、F4/G-1 仍开 | `aicore-log-slice.txt` 原始 1099、1100、1101 行；`env/env-after.json` 的 `log.startupEvidence` 含 1101 行 `provider=mock、ocr 通道=已装配、图像源=MockObjectStore（本机 mock 替身、非真实 OSS、重启即丢）`；1100 行 F4/G-1 仍开；openapi 6 paths、`mockOssPresent=false`。 |
| 9 | 页面 DOM 回读，不靠看图 | H5：`h5/walk.json` 229 行起（dataTier/confidence/5 字段）。MP：`mp/05-walk.json` 194–198 行、`ocrResult.fields` 20 节点（1–5 非空）。 |
| 10 | console error/exception 统计如实 | H5 `h5/walk.json` 455–458 行 errorOrWarn=[]、exceptionCount=0。MP `mp/05-walk.json` 633–637 行 1 条 `console.error`；来源未定位，未写成 0。 |
| 11 | 失败轮保留、不覆盖 | H5 `h5/attempt1/`（verify 失败）；MP attempts 1–4（verify 失败/超时）、attempt5（chooseImage 缺失）、attempt6（file not found）、attempt7/04（automator 读取结果抛错）均保留。 |
| 12 | 9 服务 PID/启动时间前后不变、H5 产物 sha 不变 | `env/env-before.json` vs `env/env-after.json`：9/9 服务 PID、监听 PID、startTime、present/listening 相同；H5 578,426B / `ab0372b853b94286…` 前后同；见下方实跑比较输出。 |
| 13 | DevTools 启动/关闭、端口释放、5415 不动 | `env/devtools-started.txt`、`env/devtools-autostart.log`、`env/devtools-close.log`（close/quit exit=0）、`env/devtools-closed.txt`（9420/18888 pid=null，devtoolsProcesses 空）、`env/env-before-devtools.json`/`env-after-devtools.json`（两端无监听、进程 0）；5415 PID 10444 启动/收尾快照均在。 |
| 14 | 未改代码/未改 tasks/未 commit | HEAD `97898e3847866a02b0d3211f9ff63089e9fba41f`，before/after 相同；`tasks.md` 第 41 行 4.2 仍 `[ ]`；`porcelainLines=252` before/after；未 commit。本单只新增 `walk/`（untracked）。 |
| 15 | SHA256SUMS 覆盖全部常规证据、独立复算 | 见“三、SHA 自校验”；`SHA256SUMS.txt` 覆盖 227 个常规证据文件（排除 3 个 SHA 产物），`entries=227 mismatches=0 missing=0 unlisted=0` 见 `SHA256SUMS.verify.txt`；清单自身 sha 在 `SHA256SUMS.sha256`。 |
| 16 | 密钥扫描 | 最终 165 个文本文件 0 命中，48/48 JSON 可解析；见 `SECRET-SCAN.txt`。 |
| 17 | 四条边界 | 已写入 `INDEX.md` 第一节与最终回执：真实 OSS 未接入（F4/G-1 仍开）、真实视觉检测未接入、识别值为 mock 哈希模拟值、不判定 08/4.2。 |
| 18 | 可选未声明 PNG 4003 边界 | 未做；`test-input/aicore-undeclared-20x20.png` 存在但未使用，不影响本单结论。 |

## 二、真实命令与输出

### 1. OpenSpec 全量校验（AGENTS 要求）

命令：
```
cd C:/soft/progrom/Livelihood-Platform
npx --no-install openspec validate --all --strict
```
输出（末段与汇总）：
```
✓ spec/acc-session
✓ change/add-frontend-test-gates
✓ change/add-handover-package-and-perf-dashboard
✓ change/add-load-test-harness
✓ change/add-peak-hour-simulation
✓ change/add-personalized-recommendation
✓ change/align-delivery-docs-and-add-distance
✓ change/audit-miniprogram-pages
✓ spec/consumer-home
✓ spec/consumer-login
✓ spec/contract-conformance
✓ spec/delivery-baseline
✓ spec/delivery-service
✓ change/detect-frontend-page-bugs
✓ change/fix-miniprogram-page-defects
✓ spec/manage-backoffice
✓ spec/miniprogram-consumer
✓ spec/miniprogram-runtime
✓ spec/platform-frontend-assistant
✓ spec/platform-frontend-backoffice-shell
✓ spec/platform-frontend-data-table
✓ spec/platform-frontend-desktop-shell
✓ spec/platform-frontend-profile
✓ spec/platform-frontend-routing
✓ spec/platform-frontend-session-bootstrap
✓ spec/platform-gateway
✓ spec/prod-service
✓ spec/service-tech-docs
✓ spec/smart-assistant
✓ spec/supervise-console
✓ spec/supervise-workbench
✓ spec/trade-service
✓ change/verify-frontend-e2e-acceptance
Totals: 33 passed, 0 failed (33 items)
EXIT=0
```
（stderr 三条 `skip_specs ... zero deltas accepted` 信息不影响退出码 0。）

### 2. 文档一致性（AGENTS 要求）

命令：
```
cd C:/soft/progrom/Livelihood-Platform
node scripts/check-doc-consistency.mjs
```
输出：
```
文档一致性检查:services/*/docs/README.md ↔ docs/openapi.yaml + docs/接口文档汇总.md + 登记表 {env.md, pending.md, contract.md}
服务 10 个:_common、acc、aicore、assist、cred、delivery、gateway、prod、profile、trade

SKIP _common: 无 docs/README.md 与 docs/openapi.yaml(不是带契约的业务服务,①②③ 跳过)
SKIP 汇总章不存在:docs/接口文档汇总.md(③ 汇总章的接口小节数整条断言跳过,9 个服务的 operation 数已统计,见 --verbose;不算失败)
SKIP AI_DEV_LOG/（历史日志，不计入编号存在性断言）

无差异。

PASS 19 / FAIL 0 / SKIP 3
EXIT=0
```

### 3. 环境前后快照比较（只读）

命令（内联 Node 读取 `env/env-before.json`、`env/env-after.json`）：
```
node - <<'NODE'
const b=require('./env/env-before.json'), a=require('./env/env-after.json');
let same=0; for(const x of a.backend){const y=b.backend.find(v=>v.svc===x.svc); if(y.pid===x.pid && JSON.stringify(y.listenerPids)===JSON.stringify(x.listenerPids) && y.startTime===x.startTime && y.present===true && y.listening===true) same++;}
console.log('at',b.at,'->',a.at);
console.log('backend',a.backend.map(x=>x.svc).join(','),'same(svc,pid,listenerPids,startTime,present,listening)=',same);
console.log('h5 same=',JSON.stringify(b.h5)===JSON.stringify(a.h5),'size',a.h5.size,'sha',a.h5.sha256);
console.log('head',b.repo.head===a.repo.head,b.repo.head,'porcelain',b.repo.porcelainLines,'->',a.repo.porcelainLines);
console.log('tasks',a.tasksLine42.slice(0,40));
NODE
```
输出：
```
at 2026-12-20T15:37:42.124Z -> 2026-12-20T17:55:17.817Z
backend acc,gateway,cred,prod,profile,aicore,assist,trade,delivery same(svc,pid,listenerPids,startTime,present,listening)= 9
h5 same= true size 578426 sha ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247
head true 97898e3847866a02b0d3211f9ff63089e9fba41f porcelain 252 -> 252
tasks line 41: - [ ] 4.2 八条主线逐条走查（登录、首页、一店一档、下
```

### 4. 开发者工具启停（文件证据摘录）

- `env/devtools-started.txt`：`2026-12-21T00:11:40+08:00`；9420 PID 12680、18888 PID 14872；5415 PID 10444（既有）；DevTools 进程列表约 21 个。
- `env/devtools-close.log`：`2026-12-20T17:50:15Z close` 后 `exit=0`；`2026-12-20T17:50:25Z quit` 后 `exit=0`。
- `env/devtools-closed.txt`：`2026-12-21T01:54:28.7264265+08:00`；9420/18888 pid=null，`devtoolsProcesses` 空；5415 不在关闭范围。
- `env/env-before-devtools.json`/`env/env-after-devtools.json`：9420、18888 均无监听；`devtoolsProcesses.count=0`。

### 5. SHA 自校验

- 生成：内联 Node `crypto` 遍历 walk 目录，排除 `SHA256SUMS.txt`、`SHA256SUMS.verify.txt`、`SHA256SUMS.sha256`，写入相对 POSIX 路径与 sha256。
- 独立复算输出写入 `SHA256SUMS.verify.txt`，本单最终结果：**entries=227 mismatches=0 missing=0 unlisted=0**。
- `SHA256SUMS.sha256`：`SHA256SUMS.txt` 自身 sha256（不复写进本文件以避免循环）。
- 上述结果以下方“最终生成记录”补充的实际输出为准。

### 6. 最终密钥扫描

- 最终扫描结果以 `SECRET-SCAN.txt` 为准：165 个文本文件、0 命中；JSON 48/48 可解析、bad=0。

## 三、最终生成记录（SHA 清单与复扫）

- 第一轮：写 `INDEX.md`、`SELF-CHECK.md`、`SECRET-SCAN.txt` 后复扫；随后生成 `SHA256SUMS.txt` 并用独立脚本复算。
- 第二轮：将实际复算输出补入本文件，再重新生成 `SHA256SUMS.txt` 并复算，确保最终 227 个常规证据文件与清单一致。
- 最终 SHA 复算结果（`SHA256SUMS.verify.txt` 的条目行，真实输出）：

```
entries=227 mismatches=0 missing=0 unlisted=0
```

  完整输出的时间与清单自身 sha 见 `SHA256SUMS.verify.txt`；清单自身 sha 不写入本文件。
- 最终清单自身 sha256（`SHA256SUMS.sha256` 内容）：见 `SHA256SUMS.sha256` 与本单回执；不写入本文件。
- 最终文件计数：227 个常规证据文件（165 文本 + 62 PNG）+ 3 个 SHA 产物 = 230 个文件。
- 生成清单并复验后不再修改被覆盖的 227 个文件。

## 四、未确认项（如实登记）

1. **MP 运行包开工前/收尾时的整体 hash**：走查时未单独落盘。收尾后补记 08 页文件状态（2026-12-21T03:31+08 左右复核，文件 mtime 均为 `2026-12-20T11:16:16Z`）：`pages/merchant/ocr/index.js` 1924B / sha256 `e73fee4ce2fc9e22278ae0ed5acfbc60e49f0b34816bd8c7296a4f533abdc8d2`；`index.wxml` 1901B / `101c95a7db3192efa478e7117110bc25a2ff8cfa592be877a82654883ccdee62`；`index.json` 173B / `771b30be31e20b09238a7c4a2bd6750c1c30cea58b2eabbb2d5333cf05190f46`。只能说明复核时状态，不能证明走查全程未变。
2. **MP token TTL**：登录 `expiresIn=900`，attempt6/attempt7 在 18.7/22.6 分钟后 uploads 仍 200、OCR 仍 202；已落盘证据未见 refresh，04/05 `refreshCalls=0`。原因未核实，可能涉及网关校验、客户端刷新发生在未抓包窗口等；建议后端/验收复核，本单不判缺陷、不改配置。
3. **MP automator/基础库/文件选择**：`wx.chooseImage` 不存在（基础库 3.18.2）、attempt6 宿主路径 file not found、04 读结果时 automator `[object Object]`；根因未定位，未改代码。`mp/wx-probe.mjs` 的 stdout 未落盘，不作为 chooseMedia/chooseMessageFile 的结论依据。
4. **MP 05 的 1 条 `console.error`**：时间 `17:34:11.544Z`，来源未定位；不能写 console 0 条。
5. **可选 4003 边界**：未做。
6. **真实 OSS/真实视觉检测**：均未接入；F4/G-1 仍开；识别值为 mock 哈希模拟值。
7. **截图目视核对**：27 张正式图及 35 张失败/过程 PNG 全部未经人工目视核对。
8. **验证码读图**：H5 `H2AL`、MP `JZQN` 均由 Bot 颜色分离 ASCII 位图转写后输入，不是真人手工读图，不是 OCR；未调用 test-answer（0 次）。
