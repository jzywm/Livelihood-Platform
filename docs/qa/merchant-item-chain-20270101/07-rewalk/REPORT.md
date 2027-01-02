# add-merchant-item-chain · 修复后集成复走查报告（W301）

- 日期：2027-01-02（Asia/Shanghai）
- 执行：软件公司-测试工程师
- 派发：软件公司-产品经理（W301）；依据 `06-fix-frontend/README.md`、`06-fix-backend/README.md` 与 `05-integration/REPORT.md`
- 基线：`165d1a6`（`git log --oneline -2` = `165d1a6`、`6910607`），工作区最终只有 `?? docs/qa/merchant-item-chain-20270101/07-rewalk/`
- 证据目录：`docs/qa/merchant-item-chain-20270101/07-rewalk/`（新目录；`05-integration/` 83 个 tracked 文件未覆盖、未改动）
- 边界：未 commit/push；未勾选 `openspec/changes/*/tasks.md`；未改任何业务代码；未新增/改写 `05-integration/` 文件；未用夹具轮改 `item.supplier_id`；截图均**未经人工目视核对**；本报告不给出验收结论。

## 1. 结论摘要

- 逐条判定见 `AC-判定表.md`：**通过 32 条**（其中 21 条为引用 05 证据的通过项，已在表中标注；本轮实际复测 11 条）、**不通过 1 条（AC-33 微信侧未执行）**、**不适用（未走查）1 条（AC-14，无未实名账号）**。
- 05 的 5 条不通过项：AC-12、AC-13、AC-17 本轮**实测通过**；AC-02 **默认数据路径稳态通过**（`/prod/items/recommended?page=1&pageSize=10` 200、候选行=13 入选=13、H5 渲染 10 张卡），但冷启动首请求 504 记为新观察 **N-01**，是否阻断 AC-02 交 PM/验收官定夺；AC-33 微信侧仍**未执行**（内存红线，原因见 §5）。
- 3 个阻断缺陷回归实测**关闭**：D-01 PC 登录验证码（无 XHR shim，真实 IMAGE 验证码登录 1005 成功）、D-02 PC CSP 直传 8083（不 bypass CSP，直传 200）、D-03 mock OSS CORS 预检对 5174 origin 正确。
- 新观察：N-01（冷启动首请求 504+5002，快照随后生成回写后恢复）；N-02（AC-17「只读置灰」实测为只读+灰字 `#4B5563`，背景 computed 为白色 `#FFFFFF`，非灰底；如实记录）。环境噪声 E-01：PC 工作台壳层 `trade/orders` 503（未起 trade）、`cred/score/mine` 404，与本轮复验接口无关。
- 遗留/未做：AC-33 微信侧未执行；AC-32 覆盖率未在本轮重跑（引用 05 实测与 06 修复方单测日志）；AC-30 的 05 观察（默认 archive 四字段契约/文档不一致）未复核。
- 资源收尾：进程/端口/容器全空，java/node 计数 0，共享 Chrome 无本轮标签；收尾内存 FREE=4.33 GiB（开工 4.3 GiB；走查期间最低 2.48 GiB，触 <2.5 GiB 停止线后立即停止重作业并收尾）。
- 收口校验：`openspec validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`、EXIT=0；`check-doc-consistency` → `PASS 19 / FAIL 0 / SKIP 3`、`无差异。`、EXIT=0。

## 2. 范围、基线与修复 diff

- 基线与仓库状态：`git-final-state.txt`

```
## git log -2
165d1a6 fix(merchant-item-chain): 修复 W297 走查缺陷——...；证据 05-integration/06-fix-*
6910607 feat(merchant-item-chain): 落地 PRD35 后端与前端实现——...
## git status --short
?? docs/qa/merchant-item-chain-20270101/07-rewalk/
## git diff --stat (tracked changes)
（空）
## tracked docs/qa/.../05-integration file count at HEAD
83
## tasks.md unchanged vs HEAD
tasks_exit=0
```

- `6910607..165d1a6` 中已修内容（由 `git diff --name-only` 与 06 README 核对）：PC 登录验证码字段（`LoginPage.tsx`、mock handlers、`index.html` CSP 加 `127.0.0.1:8083`/`localhost:8083`）、`ManageOnboardPage.tsx` 字段级提示与 3008 文案、`ManageProductsPage.tsx` 进页 `GET /prod/suppliers/mine` 与未绑定态（按钮禁用 + 提示）、aicore `mock_oss.py` scoped CORS（加 5174/17321）、prod `V6__supplier_binding_cred_subject.sql`（`supplier_binding.cred_subject_id`）、`CredSubjectResolver`/`SupplierBindingMapper`/`SupplierBindingEntity`、`scripts/seed-merchant-item-chain-precond.mjs`、对应前后端单测、`docs/联调口径/{pending,changelog}.md`、`services/prod/docs/er.md`、`openspec/.../specs/prod-service/spec.md`；另有 05/06 证据文档。
- 本轮复走查未改动任何业务代码、spec、tasks、脚本；仅在 `.tmp/w301/` 写临时辅助脚本/中间结果（不入库），在 `07-rewalk/` 落证据。
- 本轮覆盖与 05 的关系：本轮复验针对修复涉及的 3 个阻断缺陷 + AC-02/12/13/17/33 + 环境/种子前置（AC-15）+ 收口状态（AC-31/34）+ 默认数据 H5 列表/详情（AC-01/05）；其余 21 条沿用 05 证据并在判定表标注 `引用 05 证据`（修复 diff 未触及对应代码路径）。AC-01/05/06/07 属 H5 代码未改动部分，AC-03/04 同。

## 3. 环境、起栈与前置

- 机器：Windows，16 GiB 内存；MySQL 既有容器 `minsheng-mysql`（宿主 3307）+ Redis 容器 `w297-redis`（16379）；后端 aicore 8083、acc 8080、cred 8085、prod 18086、gateway 8081；前端静态服务 H5 5173、PC 5174（代理 8081）；共享 Chrome 通过 CDP（`http://127.0.0.1:8761`）由自动化脚本驱动。
- 起栈前实测内存：`.tmp/memprobe/mem.ps1` → FREE≈4.3 GiB（≥4 GiB 允许起栈）；内存采样原始记录 `mem-timeline.txt`、`cleanup-and-final-state.txt`、`ac33-memory-and-devtools.txt`。
- 启动方式：复用 W297 方式，`.tmp/w301/start-backend.mjs`、`.tmp/w301/serve-frontends.mjs`（临时脚本，未入库），日志落 `.tmp/w301/logs/` 后复制到 `logs/`（`acc.log`、`aicore-migrate.log`、`aicore.log`、`cred.log`、`frontend.log`、`gateway.log`、`prod.log`）。
- 数据库迁移与种子：对宿主库执行 V6 迁移（`aicore-migrate.log`/`db-migration-and-binding.txt` 显示 flyway 最新 `6 | supplier binding cred subject | 1`）；执行 `node scripts/seed-merchant-item-chain-precond.mjs --apply` 与 `--verify`。最终 verify 输出（`precond-verify.txt`）：

```
[precond] 表结构检查：prod.supplier_binding.cred_subject_id 列存在（P-66 方案② 权威映射列）
[precond] 执行前 acc.account=4（1005=1） prod.supplier_binding=5（(1002,s_0001,ACTIVE)=1，account 1002 任意绑定=1，cred_subject_id=m_2004 的目标行=1） cred.merchant=26
[precond] 执行前 受保护行 acc.account(不含1005)=3 sha256=ce6c1a47... cred.merchant=26 sha256=1d6e5357... supplier_binding(不含本次新增行)=4 sha256=1523f0c7...
[precond] 执行后 受保护行 ...（三行哈希与执行前一致）
[precond] verify 通过：目标两行与 (1002,s_0001) 的 cred_subject_id=m_2004 存在，受保护行数量与哈希一致（verify 不写库）。
```

  DB 侧绑定与迁移（`db-migration-and-binding.txt`）：`(s_0001,1002,ACTIVE,m_2004)`、`(s_0001,100001,ACTIVE,NULL)`、`(s_0001,100002,ACTIVE,NULL)`、`(s_0002,100003,ACTIVE,NULL)`、`(s_0003,100004,DISABLED,NULL)`；AC-14 查询 `db-ac14.txt`：4 个账号全 `REALNAMED`、`not_realnamed=0`。
- 数据纪律：本轮未用夹具轮；AC-02 走库内默认数据（候选行=13 入选=13）。AC-13 重复提交后 `cred.merchant` 行数仍为 26（`db-merchant-after-ac13.txt`；执行前 26 见 `precond-verify.txt`）。`.tmp/w301/merchant-before-ac13.txt` 因该 shell 无 `tee` 落盘为空，未作为证据采用。

## 4. 逐项复验结果（本轮实测）

> 请求日志在 `requests/`，结果 JSON 与截图在 `07-rewalk/` 根下与 `screenshots/`；行号/字段路径与 `AC-判定表.md` 对应。自动化读取页面 DOM/文本，截图未经人工目视核对。

### 4.1 默认数据 H5 走查（AC-01 / AC-02 / AC-05；1001 真实验证码登录，无 shim）

- AC-01：`h5-rewalk-result.json` `steps.AC-01`：入口可点、落 `#/pages/item/list`、`listResponseHttp:200`（本轮复测）。
- AC-02（默认数据路径·稳态）：`h5-rewalk-result.json:27` `steps.AC-02`：`GET /api/v1/prod/items/recommended?page=1&pageSize=10` HTTP 200、`listLen:10`、`cardCount:10`、`cardHasNamePriceUnit:true`、`traceNotesCount:10`；首卡文本 `W297集成走查商品A-MYCTXQM6¥12.50 / 袋信用分 90.5供应商***0001溯源暂不可用`。请求日志 `requests/ui-h5-rewalk.log:57`：`startedAt: 2027-01-02T14:45:02.928Z durationMs: 291 HTTP 200`。prod 日志 `logs/prod.log:34-35`：

```
2027-01-02T22:27:28.530+08:00 INFO ... RecommendSnapshotBuilder : 生成推荐快照 version=20270102 候选行=13 入选=13（非竞价、信用加权；无行为画像）
2027-01-02T22:27:28.810+08:00 INFO ... RecommendQuery : 两版快照皆缺（冷启动），已现场生成并回写 key=prod:recommend:snapshot:20270102 行数=13
```

- 冷启动首轮（记 N-01，未用数据改写掩盖）：`h5-rewalk-result-coldstart-504.json:27`：request HTTP 504、body `{"code":5002,"message":"依赖超时 / 熔断",...}`、`cardCount:0`；`requests/ac02-coldstart-504-requests.log:105-108`（`startedAt: 14:27:26.728Z durationMs: 1288 HTTP 504`）；`logs/gateway.log:37-39`：22:27:24.532 熔断降级 503/5002、22:27:25.526 与 22:27:27.825 路由超时 504/5002；prod 22:27:28.530/28.810 才生成并回写快照（晚于网关 504 返回）。快照回写后，经网关 curl 3 次均 200：`.tmp/w301/rec-1.json` 0.677818s、`rec-2.json` 0.201501s、`rec-3.json` 0.196789s，`data.list` 13 条，首条 `W297集成走查商品A-MYCTXQM6` ¥12.50/袋 `creditScore:90.5`；直连 prod `.tmp/w301/rec-direct.json` 200 0.095006s。之后 H5 默认路径稳态 10 卡（上述）。**N-01 非 W297 原 P-66（原为空快照入选 0），是否阻断 AC-02 由 PM/验收官定夺。**
- AC-05（默认数据·稳态）：`h5-rewalk-result.json:82` `steps.AC-05_default`：点击首卡进 `#/pages/item/detail?itemId=item_132424660049465344`，`GET item`、`GET skus`、`GET reviews` 均 200；详情 `bodyText` 含 `W297集成走查商品A-MYCTXQM6`、`食材`、`在售`、`单位 袋`、`起售价 ¥12.50`、`规格 500g`、`供应商 供应商***0001`、`信用分 90.5`（`requests/ui-h5-rewalk.log` 14:45:05 段 `items/...` 200、`skus` 200、`reviews` 200）。限制：本轮早期一次冷启动重跑时详情首请求曾 504，未单独保留该次输出文件，仅作会话记录参考、不计为证据；稳态结果如上。
- 相关截图：`screenshots/H5-01-首页-登录后.png`、`H5-02-商品列表-默认数据.png`、`H5-03-商品详情-默认数据.png`、`H5-ERROR-走查中断.png`（首次 504 时列表中断页，可作 N-01 现象佐证；**截图均未经人工目视核对**）。

### 4.2 PC 走查（1005 真实 UI 登录；无 captcha shim、无 CSP bypass、无响应头 shim）

以 1005（13800005555，演示账号）真实 UIA/浏览器流程执行，结果 `ui-pc-1005-rewalk-result.json`、`requests/ui-1005-rewalk.log`、`captcha/ui-1005-w301-captcha.png`。

- 登录验证码回归（D-01）：`steps.loginCaptchaDom`：`exists:true`、`srcPrefix:data:image/png;base64,iVBORw0K`、`srcLength:5154`、`naturalWidth:120`、`naturalHeight:44`、`alt:图形验证码`、`pageHasNotReady:false`；`GET http://127.0.0.1:5174/api/v1/acc/captcha?type=IMAGE` 200、`bodyHasImageField:true`、`bodyHasBackgroundImageNull:false`；`steps.login`：label `1005-w301`、mobile `13800005555`、验证码答案 `CCLZ`（截图为 `captcha/ui-1005-w301-captcha.png`，sha256 `1de6d0a3d173021d1e754f19e5c4db69f3d6ec7a62b10cdf66185b8152db992f`）、`afterLogin.path=/workspace`。无 XHR 镜像 shim（脚本未调用 XMLHttpRequest 镜像/改写验证码响应）。
- AC-08：`steps.AC-08.path=/manage/onboard`。
- AC-10 / D-02（OCR 直传，不 bypass CSP）：`steps.AC-10`：`POST /api/v1/aicore/ocr/uploads` 200 → `imageKey=cert/oss/2027/01/business_license/7f861bcee185/1e0376d375b74436.png`；直传 `POST http://127.0.0.1:8083/aicore/mock-oss/...` 200、`failed:null`、响应 `{"code":0}`；`formImageKey===ticketKey`、`exactMatch:true`；`cspBypassed:false`、`consoleHasCspError:false`、`consoleErrors:[]`；`requests/ui-1005-rewalk.log:42,45,47-49`。
- AC-12：`steps.AC-12`：已填 licenseNo/imageKey/scope/category、法定代表人留空提交；`feedback:"请填写法定代表人"`；`legalField{value:"",ariaInvalid:"true",ariaDescribedby:"onboard-legal-person-error",errorText:"请填写法定代表人",errorRole:"P"}`；`allFieldErrors` 仅该字段；`postRequestsSent:0`；`requests/ui-1005-rewalk.log` 对应时间窗无 POST `/cred/merchant`。
- AC-13：补法定代表人「张三」提交 → `steps.AC-13`：`feedback:"该营业执照已入驻，请勿重复提交"`、`exactExpected:true`、`hasUnknownText:false`；`POST http://127.0.0.1:5174/api/v1/cred/merchant` `HTTP 422`、`{"code":3008,"message":"幂等键冲突","data":null,...}`（`requests/ui-1005-rewalk.log:51-54`）、`postRequestsSent:1`；`cred.merchant` 前后均 26（`db-merchant-after-ac13.txt` / `precond-verify.txt`）。
- 截图：`PC-01-1005-登录页-真实验证码.png`、`PC-02-1005-登录后首页.png`、`PC-03-1005-证照上传回填.png`、`PC-04-1005-缺法人-字段级提示.png`、`PC-05-1005-重复执照-3008文案.png`（均**未经人工目视核对**）。

### 4.3 mock OSS CORS 预检（D-03）

`cors-preflight-5174.txt`：对 `OPTIONS http://127.0.0.1:8083/aicore/mock-oss/cert/oss/2027/01/business_license/7f861bcee185/1e0376d375b74436.png?...`（Signature 值已替换为 `[REDACTED]`）→

```
HTTP/1.1 204 No Content
access-control-allow-origin: http://127.0.0.1:5174
access-control-allow-methods: POST, OPTIONS
access-control-allow-headers: Content-Type
vary: Origin
```

### 4.4 AC-17 供应商即时读取与未绑定态（1002 / 1005）

脚本 `.tmp/w301/pc-products-rewalk.mjs`；结果 `ui-pc-products-rewalk-result.json`、`requests/ui-pc-products-rewalk.log`。

- 1002（已绑定 s_0001）：`steps.AC-17_1002`：导航 `/manage/products`；`items/mine` 14:57:24.619Z 发起、200；`suppliers/mine` 14:57:24.620Z 发起、200 588ms、`data:{"supplierId":"s_0001"}`（`requests/ui-pc-products-rewalk.log:38,42-44`）；抽屉 14:57:25.734Z 才打开，`suppliersMineBeforeDrawerOpened:true`、`supplierReqCountBeforeDrawer:1`、`supplierRequestCountAfterDrawer:1`；按钮 `open-create-product` 抽屉前 `disabled:false`；`steps.AC-17_1002.supplierField`：`value:"s_0001"`、`readOnly:true`、`aria:"供应商编号"`、`backgroundColor:"rgb(255, 255, 255)"`、`color:"rgb(75, 85, 99)"`、`cursor:"text"`、`disabled:false`。代码位置 `apps/pc/src/pages/ManageProductsPage.tsx:457-464`（`bgContainer` #FFFFFF、`textSecondary` #4B5563），即**只读 + 灰字 + 白底**，非灰底（N-02 观察）。
- 1005（未绑定）：`steps.AC-17_1005`：`items/mine` 403 `{"code":2002,"message":"无权限 / 越权"}`；`suppliers/mine` 403+2002（`requests/ui-pc-products-rewalk.log:84-91`）；按钮 `open-create-product` `disabled:true`；`promptElements:[{text:"当前账号未绑定供应商",testid:"supplier-unbound-notice"}]`、`pageHasUnboundPrompt:true`；`consoleErrors:[]`。
- 截图：`PC-06-1002-商品页-进页即取供应商-抽屉只读灰底.png`、`PC-07-1005-未绑定供应商-禁用与提示.png`（**未经人工目视核对**）。
- 备注：`requests/ui-pc-products-rewalk.log:92` 另有一条收尾时未及响应的 `GET /prod/items/mine`（记录 `HTTP n/a`），与 1002/1005 的 200/403 结论无涉。

### 4.5 修复方单测与覆盖率（非本轮执行，仅引用）

- `06-fix-frontend/`：`vitest-targeted.txt` 4 文件 212 passed；`vitest-routes.txt` 8 文件 195 passed；`vitest-acceptance.txt`、`typecheck.txt`、`lint.txt` 存在（06 README 记录 exit 0）。
- `06-fix-backend/`：`prod-mvn-test.log` 末尾 `Tests run: 492, Failures: 0, Errors: 0, Skipped: 9`、`BUILD SUCCESS`；`aicore-pytest.log` `37 passed in 2.54s`；`aicore-ruff.log`、`seed-sql.log` 等。
- **本轮 W301 未重跑 `mvn -f pom.xml test` / `pnpm test` / 覆盖率**（时间与内存范围；遵循 R1/R8 不并行重作业、FREE<2.5 即停）。AC-32 的差量覆盖率≥80% 结论引用 `05-integration/coverage-diff-result.json`（行 147/150=98.00%、分支 53/56=94.64%、方法 77/77=100%）与上述 06 修复方单测日志，本轮未复核其覆盖率口径；06 日志非本轮执行。

## 5. AC-33 微信开发者工具侧与内存时间线

- 安装检查（`ac33-memory-and-devtools.txt`）：`C:\soft\微信web开发者工具\cli.bat` 存在（904 bytes，2026-12-10）；未启动。
- 2027-01-02T23:08:53+08:00 实测：`TOTAL_GiB=16 FREE_GiB=2.58 USED_GiB=13.42`；按 `docs/standards/16` R3（起前实测内存、<4 GiB 不得起栈）与 R9（浏览器/开发者工具不同时），**决定不启动微信开发者工具，AC-33 微信侧未执行**；判定表 AC-33 记 **不通过（微信侧未执行）**，无微信侧请求日志/截图/SHA 清单，不写「已通过」。
- H5 侧 AC-33 相关证据：`h5-rewalk-result.json`、`requests/ui-h5-rewalk.log`、`screenshots/H5-01…H5-03`（首页/商品列表/详情），并纳入 `SHA256SUMS`。
- 内存时间线（`mem-timeline.txt`，TOTAL 16 GiB，`.tmp/memprobe/mem.ps1`）：

| 时点 | FREE GiB | USED GiB | 说明 |
| --- | --- | --- | --- |
| 开工实测（起栈前） | 4.3 | 11.7 | ≥4 GiB，允许起栈 |
| 起栈后（5 后端 + 前端 + 2 容器） | ≈3.68–3.96 | ≈12.0–12.3 | 启动阶段采样 |
| 23:04:50 H5/PC 走查期间 | 2.66 | 13.34 | — |
| 23:08:53 AC-33 决策点 | 2.58 | 13.42 | <4 GiB，不启动微信开发者工具 |
| 约 23:15（最后一次 verify 重跑） | **2.48** | **13.52** | 触及 FREE<2.5 停止线，立即停止重作业并开始收尾，未再重试 |
| 23:28:54 收尾后 | **4.33** | 11.67 | 停进程/容器后；cleanup 演练前后 4.31→4.33 |

- 停止条件执行：未发生 OOM 或进程被杀；未出现服务探活连续失败 2 次；本轮未采集连续 CPU 数据（未触发 CPU>90% 停止判断）；FREE<2.5 触发一次即收尾停止，未重试。

## 6. 清理与资源纪律（R4/R8/R9）

`cleanup-and-final-state.txt`（2027-01-02T23:28:54+08:00）：

```
## 停止进程 (Stop-Process -Force)
not-running 14800 / 9588 / 13320 / 10108 / 4768 / 2624（aicore/acc/cred/prod/gateway/前端）
## docker ps
(empty above = no containers running)
## stack ports LISTENING
NO_LISTENING_ON_STACK_PORTS
## Get-Process java,node count
0
## cleanup-dsh-browser-workers.mjs 演练（未加 --apply）
cast worker 在位 1 个 / 126.1 MiB；其中 ≥60 分钟 0 个 / 0.0 MiB
清理前 freemem = 4.3122 GiB
（演练模式，未结束任何进程；加 --apply 才实际清理）
## 收尾内存
TOTAL_GiB=16  FREE_GiB=4.33  USED_GiB=11.67
## 共享 Chrome /json/list（仅列 type+url，不关闭他人标签）
tabs 2
page about:blank
browser_ui chrome://omnibox-popup.top-chrome/
```

- 另：`docker stop w297-redis minsheng-mysql` 已执行（随后 `docker ps` 为空）；端口 3307/16379/8080/8081/8083/8085/18086/5173/5174 均无 LISTENING；本轮打开的 CDP 标签已 `cdp.close()`，未杀共享 Chrome，未关闭他人标签。
- `node scripts/cleanup-dsh-browser-workers.mjs` 演练（未 `--apply`）：达标（≥60 分钟）worker 0 个 / 0.0 MiB，未达清理阈值，故不 apply；EXIT=0。
- R9：浏览器走查先结束（本轮 CDP 标签关闭）后才做 AC-33 内存判断；因 2.58 GiB <4 GiB，微信开发者工具未启动；无浏览器/开发者工具并行。

## 7. 校验与收口

- 全部报告/判定表/日志写完后执行，原始输出与 EXIT 已落盘（时间头均为 2027-01-02）：
  - `npx --no-install openspec validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`、`EXIT=0`，`openspec-validate-final.log`
  - `node scripts/check-doc-consistency.mjs` → `无差异。`、`PASS 19 / FAIL 0 / SKIP 3`、`EXIT=0`，`doc-consistency-final.log`
- 以上校验只说明其检查的规范项成立，不等同于功能验收通过。
- `SHA256SUMS`：在全部文件定稿（含本报告、判定表、两份校验日志）后生成，格式 `sha256  relative/path`，递归覆盖 `07-rewalk/` 下全部文件（排除 `SHA256SUMS` 自身）；生成后用同一算法复算比对（结果全部 OK）。复算/生成命令（在仓库根执行）：

```powershell
# 生成（node crypto，等同 sha256sum）
node -e "const fs=require('fs'),path=require('path'),crypto=require('crypto');const root='docs/qa/merchant-item-chain-20270101/07-rewalk';const out=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(p!==path.join(root,'SHA256SUMS')){const h=crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');out.push(h+'  '+path.relative(root,p).split(path.sep).join('/'));}}})(root);out.sort();fs.writeFileSync(path.join(root,'SHA256SUMS'),out.join('\n')+'\n');"
# 复算比对
node -e "const fs=require('fs'),path=require('path'),crypto=require('crypto');const root='docs/qa/merchant-item-chain-20270101/07-rewalk';let ok=0,bad=0;for(const l of fs.readFileSync(path.join(root,'SHA256SUMS'),'utf8').trim().split(/\n/)){const m=l.match(/^([0-9a-f]{64})  (.+)$/);const h=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,m[2]))).digest('hex');if(h===m[1])ok++;else{bad++;console.log('MISMATCH',m[2]);}}console.log('OK='+ok,'MISMATCH='+bad);"
```

  - 截图清单与校验值在 `SHA256SUMS` 中逐文件列出，**均未经人工目视核对**；截图文件名见 §4 与 `AC-判定表.md`。
- 仓库最终状态：`git-final-state.txt`（仅 `?? docs/qa/merchant-item-chain-20270101/07-rewalk/`，无 tracked 改动，`tasks.md` 未动，`05-integration` 未动）；本轮未 commit/push。
- 临时文件：`.tmp/w301/`（脚本 `start-backend.mjs`、`serve-frontends.mjs`、`ui-lib.mjs`、`h5-rewalk.mjs`、`pc-1005-rewalk.mjs`、`pc-products-rewalk.mjs`、`login.mjs`、`captcha-solve.py`、`sample-license.png`，以及中间结果）不入库、未纳入 `SHA256SUMS`；`.tmp/` 未被 git 跟踪（`git status` 仅显示 `07-rewalk/`）。

## 8. 未做项、限制与待 PM/验收官定夺事项

1. **N-01（待定夺）**：冷启动后首个默认推荐请求经网关 504+5002，快照随后生成回写后恢复 200；是否阻断 AC-02（判定表按默认数据稳态记通过并显式列 N-01）；需 PM/验收官决定是否作为缺陷返工/是否要求网关冷启动容忍或快照预热。
2. **N-02（观察）**：AC-17 只读置灰实测为只读+灰字（`#4B5563`）白底（`#FFFFFF`），非灰底；请 PM 确认文案/验收口径是否需要前端改为灰底或文档对齐。
3. **AC-33 微信侧未执行**：原因内存 2.58 GiB <4 GiB（R3/R9），本轮绝不启动；如需补证需另排重资源窗口（先停栈、内存回收到 ≥4 GiB）。
4. **AC-32 覆盖率未本轮重测**：仅引用 05 与 06 日志；若验收要求本轮差量覆盖率，需另排后端/前端全量测试窗口。
5. **AC-30 的 05 观察未复核**（默认 archive 四字段与 README 不一致，仍待研发确认）；AC-03/04/06/07/09/11/16/18–29 及 AC-32 为 `引用 05 证据`，未在本轮重跑。
6. 截图**未经人工目视核对**；页面文本/DOM 为自动化脚本读取。
7. `05-integration/` 未覆盖、未改动；本轮证据全部在 `07-rewalk/`。
