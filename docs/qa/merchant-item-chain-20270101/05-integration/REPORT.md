# add-merchant-item-chain · 收尾集成验证报告（tasks 9.1–9.3）

- 日期：2027-01-01（Asia/Shanghai）
- 基线：commit `6910607`（origin/main 已同步；本轮未 commit/push）
- 验证人：软件公司-测试工程师
- 证据目录：`docs/qa/merchant-item-chain-20270101/05-integration/`
- 判定表：`AC-判定表.md`；索引与复算方法：`README.md`；文件哈希：`SHA256SUMS`
- 结论边界：本报告只给实测数据与逐条 AC 判定，不代替验收官结论，不写「验收通过/全绿」。
- 截图说明：全部 30 张截图**未经人工目视核对**，页面结论来自自动化读取的 DOM/文本/请求日志；模型不支持看图。

## 1. 结论摘要

- **AC 分布（34 条）**：通过 **28**、不通过 **5**（AC-02、AC-12、AC-13、AC-17、AC-33）、不适用（未走查）**1**（AC-14，仅该条允许）。
- **走通链路**：1005 真实验证码登录 → PC 商户入驻（OCR 上传→mock OSS 直传→imageKey 回填→提交 PENDING）→ 1002 上架商品（待审核）→ 1003 监管侧证照核验/商品审核（通过/驳回、非 PENDING 3007、不存在 3006、越权 403+2002、缺理由 1002、列表脱敏、1003 列表仅 REVIEWING）→ 公开检索/我的商品核验。H5 消费者侧商品列表/详情/分页/空品类/溯源抑制用**夹具轮**走通（默认数据路径推荐为空，见 AC-02）。
- **阻断/缺口**：默认推荐快照为空（P-66）；AC-12/13 页面提示文案不符合；AC-17 两处 UI 不达标；微信开发者工具本轮未启动，AC-33 缺少小程序侧请求日志/截图；AC-14 无未实名账号未走查。
- **校验（9.3，本轮实测）**：`openspec validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`，`EXIT=0`（`openspec-validate.log`）；`check-doc-consistency.mjs` → `PASS 19 / FAIL 0 / SKIP 3`，`EXIT=0`（`doc-consistency.log`）。
- **单测（既有交付证据，不在本轮重跑）**：cred `Tests run: 496, Failures: 0, Errors: 0, Skipped: 3`；prod `Tests run: 485, Failures: 0, Errors: 0, Skipped: 9`（`03-backend/cred-mvn-test.log`、`prod-mvn-test.log`）；前端定向 13 文件 230 用例通过（`04-frontend/test-output.txt`）。本轮未跑全量 `mvn -f pom.xml test`，也未跑全量 `pnpm test`。
- **AC-32**：新增/改动行 diff 口径 **行 147/150=98.00%、分支 53/56=94.64%、方法 77/77=100%**；这是基于提交后 JaCoCo 报告对 diff 行归因，**不是重新跑 mvn 的官方 diff-cover**（详见 §5）。
- **未做项**：微信开发者工具/小程序端（未启动，后段内存 <4 GiB）；AC-14 未实名未走查；全量后端/前端测试未重跑；截图未人工目视；未重新构建镜像；未 commit/push、未勾 `tasks.md`。

## 2. 环境与启动方式

资源纪律按 `docs/standards/16-多Bot并发与资源使用纪律.md` 执行：重作业逐个串行，先测内存再起栈，作业完成后收尾。

- **内存基线**：`mem-before.txt` 实测起栈前 `TOTAL_GiB=16  FREE_GiB=4.91  USED_GiB=11.09`。走查后段约 19:20 内存回落实测 `FREE≈3.22 GiB`（<4 GiB，此后未再启动新服务/工具）。
- **MySQL**：复用既有 `minsheng-mysql` 容器，宿主端口 `3307`，root 连接口令仅经 `MYSQL_PWD` 环境变量使用（不入库、不打印、不写入本报告）。容器内库 `minsheng` 及 `acc/prod/cred/aicore` 等按既有 1.1–1.3 环境保留。
- **Redis**：`w297-redis` 容器，宿主端口 `16379`；为本次走查单独启动（ACC/CRED/PROD/AICORE 共用）。
- **后端**：用既有构建产物启动 5 个服务（未起 trade/profile/delivery/assist 以控内存）：使用 `.tmp/w297/start-backend.mjs` 统一注入环境变量（密钥从 `.tmp/handover-launch/secrets.json` 只读入内存，不打印；`MYSQL_PWD` 由环境传入）。
  - aicore `8083`（`services/aicore/.venv` 的 uvicorn，`AICORE_PROVIDER=mock`，mock OSS 同进程）
  - acc `8080`、cred `8085`、prod `18086`、gateway `8081`
- **前端**：`pnpm --filter @...` 既有脚本构建（日志 `.tmp/w297/build-h5.log`、`build-pc.log`），用 `.tmp/w297/serve-frontends.mjs` 起静态服务：H5 `http://127.0.0.1:5173`、PC `http://127.0.0.1:5174`（PC 同源 `/api/v1` 代理到 gateway 8081，保留 Host 以通过 ACC 登录来源校验）。URL/端口与构建日志对应。
- **种子与校验**：执行 `node scripts/seed-merchant-item-chain-precond.mjs --verify`（只读）与 `--apply`（幂等补齐前置数据）；`precond-verify.txt` 为 verify 原始输出（4 账号、5 绑定含 `(1002,s_0001,ACTIVE)`、24 商户、受保护行 sha256）。未新增其他演示账号；1005 全程走**真实验证码登录**（未关验证码、未用 demo-login）。
- **测试账号角色**：1001 CONSUMER、1002 MERCHANT（绑定 s_0001 ACTIVE，另有商品上架权限）、1003 REGULATOR、1005 MERCHANT（未绑定供应商，为本次入驻/未绑定场景账号）。
- **运行期 shim（仅脚本注入，不改产品代码）**：见 §6 缺陷 1–3；脚本在 `.tmp/w297/`，不属于产品代码，未入库。

## 3. 9.1 两端走查执行情况

### 3.1 H5 消费者端（`apps/miniprogram` 的 H5 构建；微信开发者工具本轮未启动）

- 默认轮结果：`h5-walk-result.json`（`steps.AC-01`…`AC-07` 等）、`requests/ui-h5.log`。登录经 H5 真实验证码（`/acc/captcha` + `/captcha/verify` + `/auth/miniprogram/login`）。
- 默认轮命中 AC-02 阻断：`POST /assist/recommend` 503+5002、推荐元素为空，页面显示「推荐加载失败依赖超时 / 熔断」；`prod.log` 显示 `候选行=12 入选=0 行数=0`（`default-recommend-empty-prod.log` 摘录）。
- 夹具轮（仅运行期脚本写入 1 条 supplier binding 与推荐所需数据，非产品数据路径）：`h5-walk-result.json` 记录 AC-02 卡片 10、AC-03 溯源不可用（10 条 traceNotes 均不含「溯源完整」）、AC-04 品类筛选 10→6、AC-05 详情/库存/评价请求各 1 次 200、AC-06 分页 10+2 共 12、AC-07 空品类（临时改库后在 `db-ac07-empty-category.log` 恢复）→「该品类暂无商品」。
- 截图 6 张（H5-01…H5-06）均在 `screenshots/`。

### 3.2 PC 端（监管/商户/消费者角色）

- 登录：1002/1003/1005 均经 PC 登录页真实验证码 UI 登录；见 `requests/ui-1005.log`、`ui-1002.log`、`ui-1003b.log` 与 `captcha/` 下验证码图/登录 JSON（`captchaSha256` 已记录）。1001/1003 的 API 复核使用真实登录 token，见 `requests/` API 日志。
- 1005（入驻与未绑定）：`ui-pc-1005-result.json`、`requests/ui-1005.log`、`requests/ui-1005-products.log`、`ui-pc-1005-unbound-products-result.json`。
  - 入驻页字段、留空法人前端拦截（AC-12 不通过）、OCR 上传/直传/imageKey 回填（AC-10）、POST `/cred/merchant` PENDING（AC-11）、重复执照 3008（AC-13 不通过）。
  - 商品列表 `/manage/products`：`GET /prod/items/mine` 403+2002 整页「无权限 / 越权」，上架按钮 `disabled:false`，未发 `/prod/suppliers/mine`，无「当前账号未绑定供应商」（AC-17 不通过）。注意截图 `screenshots/PC-24-1005-未绑定供应商-上架入口禁用.png` 的文件名沿用脚本标签，**实际按钮未禁用**，以 `ui-pc-1005-unbound-products-result.json:56` 的 `disabled:false` 为准。
- 1002（商品上架）：`ui-pc-1002-result.json`、`requests/ui-1002.log`、`requests/api-prod-supplier-item.log`。
  - 打开「上架商品」抽屉才调 `/prod/suppliers/mine` 200 并只读回填（AC-17 第一条不通过）；商品 C/D 提交 200 REVIEWING（AC-18）；批次号 `abc` 前端拦截（AC-19）；supplierId 运行期改写 `s_9999` → 422+3005（AC-20，`rewriteLog` 留痕）。
- 1003（监管核验/商品审核）：`ui-pc-1003-part1-result.json`、`ui-pc-1003-part2-result.json`、`ui-pc-1003-recheck-result.json`、`requests/ui-1003b.log`、`requests/api-cred-audit-review.log`、`requests/api-prod-item-review.log`、`requests/api-ui-recheck.log`。
  - 证照核验列表 2 条、四字段脱敏；通过 A → APPROVED、驳 B（带理由）→ REJECTED；空理由/256 字被拦；非 PENDING 再审核 422+3007；不存在 404+3006（API）；越权 403+2002（API）；商品审核列表仅 C/D REVIEWING，通过 C→LISTED、驳回 D→DRAFT；再审核 3007；公开检索仅 C 可见。
- 30 张截图全部登记在 `SHA256SUMS`（PC-01…PC-24、H5-01…H5-06）；**均未经人工目视核对**。

### 3.3 关键请求响应体补齐情况

| 要求 | 证据 |
| --- | --- |
| `GET /cred/merchants/audit?auditStatus=PENDING` 脱敏列表 | `requests/api-cred-audit-review.log:23`（CRED-8）、`:140`（R2-CRED-5）；`cred-audit-pending-mask-check.json`；UI `requests/ui-1003b.log:38` |
| 证照 review：approve/reject、非 PENDING→3007、不存在→3006、缺 reason→1002 | `requests/api-cred-audit-review.log:59,66,73,80,87,94,101,108,115,122`（含 403+2002 越权响应体） |
| `GET /prod/suppliers/mine` 200 / 403+2002 | `requests/api-prod-supplier-item.log:5,11,17,23`；UI `requests/ui-1002.log:42` |
| `GET /prod/items/review` 200 且仅 REVIEWING / 非审核角色 403+2002 | `requests/api-prod-item-review.log:5,29,11,17,23`；UI `requests/ui-1003b.log:50` |
| `POST /cred/merchant` 成功响应体 | `requests/api-cred-onboard.log:33`（CRED-6，PENDING）；UI `requests/ui-1005.log` |
| `POST /prod/items` 成功响应体 | `requests/api-prod-supplier-item.log:50,57`（A/B）；UI `requests/ui-1002.log` |
| aicore OCR uploads→直传→imageKey 回填 | `requests/api-cred-onboard.log:5,12`；UI `requests/ui-1005.log`、`ui-pc-1005-result.json:145` |
| 越权审核 403 响应体 | `requests/api-cred-audit-review.log:73,80`；`requests/api-prod-item-review.log:36,42`；AC-25 另见 `:160,:167` 等 |
| 默认推荐为空的服务端原因 | `default-recommend-empty-prod.log`；`h5-fixture-supplier-mapping.log` |

未取得项：微信开发者工具侧全部请求/截图（见 AC-33）；AC-14 未实名账号未走查。

## 4. 逐条 AC 判定

完整表格（含每条证据路径/行号）见 **`AC-判定表.md`**。分布再述：通过 28 / 不通过 5 / 不适用未走查 1。

不通过 5 条要点：

1. **AC-02**：默认数据路径 `prod` 推荐快照 `候选行=12 入选=0 行数=0`，H5 首屏推荐无卡片并显示依赖超时/熔断文案；夹具轮 10 张卡不视为默认通过。证据 `default-recommend-empty-prod.log`、`requests/ui-h5.log:12,57`、`h5-fixture-supplier-mapping.log`。
2. **AC-12**：前端拦截了留空法人，但反馈仅「请填写完整必填项并上传营业执照」，未指出「法定代表人」；`ui-pc-1005-result.json:164`。
3. **AC-13**：重复执照 HTTP 422+3008、未新增行，但页面反馈「提交结果未知，请先核对是否已入驻，不要重复提交」，不含「该营业执照已入驻」；`ui-pc-1005-result.json:180`。
4. **AC-17**：① 1002 进 `/manage/products` 未即调 `suppliers/mine`，打开抽屉才调（`requests/ui-1002.log:42` 晚于 `:38`）；② 未绑定 1005 进入即 `/prod/items/mine` 403+2002 → 整页通用「无权限 / 越权」，上架按钮未禁用，未调 `/prod/suppliers/mine`，无「当前账号未绑定供应商」（`ui-pc-1005-unbound-products-result.json:52,56,83,84`、`requests/ui-1005-products.log:42,46`）。
5. **AC-33**：微信开发者工具侧本轮未启动（走查后段 FREE≈3.22 GiB <4 GiB，按纪律不得启动），无小程序端请求日志/截图；H5 侧日志与 6 张截图已有。哈希清单 `SHA256SUMS` 可复算，但仅覆盖现有证据。

不适用：**AC-14**——4 个测试账号均 `REALNAMED`，无未实名账号可走查（`db-ac14-15.log`、`precond-verify.txt`）；未写通过。

通过项中的口径限制：AC-03…AC-07 为夹具轮；AC-10 依赖 3 个运行期 shim；AC-20 依赖运行期请求体改写；AC-30 附契约/文档观察；AC-32 为 diff 行归因。均已在判定表逐条标注。

## 5. AC-32 覆盖率实测与缺口

- 数据来源：提交 `6910607` 提交后既有的 JaCoCo XML（`services/cred/target/site/jacoco/jacoco.xml`、`services/prod/target/site/jacoco/jacoco.xml`），diff 取 `git diff -U0 6910607^ 6910607 -- services/cred/src/main/java services/prod/src/main/java` 的新增/改动行；脚本 `.tmp/w297/diff-coverage.mjs`（副本 `coverage-diff.mjs`，产出行/分支统计，运行依赖 git 与上述 XML）；方法覆盖是在同一 diff 类集合上对 JaCoCo XML 的 `<method>` METHOD 计数另行汇总后写入 `coverage-diff-result.json` 的 `methodCoverage`，并非该脚本直接产出。
- 结果（`coverage-diff-result.json`）：
  - 行：covered 147 / missed 3 / total 150 = **98.00%**
  - 分支：covered 53 / missed 3 / total 56 = **94.64%**
  - 方法：diff 涉及 21 个 Java 类的 JaCoCo `<method>` METHOD counter 汇总 = covered 77 / missed 0 / total 77 = **100%**
  - 未映射行 496：diff 中的空行、注释、import、注解等 JaCoCo 非可执行行，不计入分母。
- 已知整类低分支（结果 JSON `limitation`）：`SupplierController` 2/4、`ItemReviewTaskViewMapper` 1/2、`ItemReviewTaskPage` 1/2；未覆盖的 3 个新增可执行行也来自这 3 个类的异常/空态分支。整类方法覆盖率并非全部 ≥80%，本 AC 按「新增/改动可执行行」口径判通过，并如实披露。
- **缺口**：本轮未重新执行 `mvn -f pom.xml test`（资源纪律、且服务已停），因此不是官方 diff-cover 产物；仓库 `03-backend/README.md` 明确说明此前只产出整类 JaCoCo（`jacoco-cred-changed.csv`、`jacoco-prod-changed.csv`）。前端 13 文件 230 用例来自 `04-frontend/test-output.txt`，本轮无全量 `pnpm test`。

## 6. 缺陷与观察（不修业务代码，如实提交）

**阻断/需返工（对应不通过 AC）**

1. PC 登录页验证码字段缺陷：`apps/pc` 登录页读取 `challenge.backgroundImage`，而 ACC IMAGE 验证码返回 `data.image`，真实 UI 显示「验证码图片未就绪」。走查用**运行期 XHR 镜像 shim**（不改产品代码），未关验证码、未用 demo-login。相关文件 `ui-pc-1002-result.json` 等 `testShim` 字段有记录。
2. PC CSP 缺陷：PC 页 CSP `connect-src 'self'` 阻断直传 `127.0.0.1:8083` 的 mock OSS；走查用 `Page.setBypassCSP`（运行期）。
3. mock OSS CORS 缺陷：`services/aicore/src/aicore/api/mock_oss.py` 的 `ALLOWED_ORIGINS` 只含 H5 端口 5173，不含 PC 5174；走查用运行期响应头 shim。
4. 默认推荐快照为空：`prod` 日志 `候选行=12 入选=0 行数=0`（P-66 CredSubjectResolver UNRESOLVED，见 `h5-fixture-supplier-mapping.log` 文件头）→ AC-02 不通过。
5. AC-12 文案：留空法人仅提示「请填写完整必填项并上传营业执照」，未指名字段。
6. AC-13 文案：重复执照提示「提交结果未知，请先核对是否已入驻，不要重复提交」，非「该营业执照已入驻」。
7. AC-17：进页未即调 `suppliers/mine`；未绑定商户商品列表进入即被 `items/mine` 403 拦成通用无权限页，上架按钮未禁用、无指定提示。

**契约/文档观察**

8. 默认 archive（不带 `auditStatus`）的 `/cred/merchants/audit` 条目现含 `auditStatus/licenseNo/legalPerson/submittedAt` 四字段，与 `03-backend`/`04-frontend` README 所述「另一路径四字段为 null」不一致；`ac30-regression-result.json` 记了实际 `firstKeys`。需研发经理确认是文档过时还是实现偏差；AC-30 的筛选语义/200 回归本身通过。
9. `industry/keyword` 在带 `auditStatus` 时不下推（`03` README §5 已说明），既有 `certStatus/EXPIRING/industry/keyword` 四项无 auditStatus 回归均 200。

**运行噪声/其他观察（不直接判 AC 失败，但留痕）**

10. 同账户不同 license 曾 500+5001（旧数据清理后成功）；唯一约束映射到 3008。
11. `StubOssPort.exists` 对不存在 key 放行（AC-15 预置验证中观察）；`MerchantOcrPrecheck` 对非 AICORE 枚举 docType 只 WARN；入驻接口未校验 MERCHANT 角色（待产品/研发确认）；`cred.certificate` 对 APPROVED 商户的 `audit_status` 仍 PENDING。
12. 1005 登录后 `/trade/orders` 503+5002、`/cred/score/mine` 404+3006；1003 监管工作台 `/acc/funds/audit` 500+5000 等噪声（页面 consoleErrors 均为空）；PC token 仅驻内存、整页刷新回登录属既有设计；H5 默认 home 显示「推荐加载失败依赖超时 / 熔断」。
13. AC-10 的 OCR 走查依赖 shim；AC-20 的请求日志是改写前请求体，改写前后见 `ui-pc-1002-result.json` 的 `rewriteLog`。

## 7. 9.3 最终校验原始结果

- `openspec-validate.log`（2027-01-01T11:17:32Z，首轮）与 `openspec-validate-final.log`（所有证据文档写完后重跑）：命令 `npx --no-install openspec validate --all --strict`，逐项 `✓`，末尾 `Totals: 36 passed, 0 failed (36 items)`，`EXIT=0`。
- `doc-consistency.log`（2027-01-01T11:18:10Z，首轮）与 `doc-consistency-final.log`（最终重跑）：命令 `node scripts/check-doc-consistency.mjs`，输出 `无差异。`、`PASS 19 / FAIL 0 / SKIP 3`，`EXIT=0`。SKIP 为 `_common`（非带契约业务服务）、`docs/接口文档汇总.md` 不存在（该段断言跳过）、`AI_DEV_LOG/` 历史日志。
- 两项均为纯静态校验，服务停止不影响；本轮以原始输出落盘为准；本轮未改任何被检查的文档/契约/业务代码。
- `SHA256SUMS` 在最终校验日志、Git 记录与全部文档写完后生成，覆盖生成时本目录全部文件（不含自身）；生成后已用 node crypto 逐行复算：`checked 115 mismatches 0`。

## 8. 内存与清理

- **内存实测**：`mem-before.txt`：`TOTAL_GiB=16  FREE_GiB=4.91  USED_GiB=11.09`；走查后段约 19:20 实测 `FREE≈3.22 GiB`；清理后 `mem-after.txt`：`TOTAL_GiB=16  FREE_GiB=4.1  USED_GiB=11.9`。整份输出见这两个文件。
- **进程清理**：结束本轮启动的后端 Java/Python 进程（acc/cred/prod/gateway/aicore 及其子进程）与前端静态服务 node 进程；`Get-Process java,node` 实测无输出（空）。注：aicore 为 uvicorn（Python），一并结束；`Get-Process java,node` 空不代表 Python 曾残留，已按 PID 结束。
- **容器停止**：`docker stop w297-redis minsheng-mysql` 返回两容器名；`docker ps --format '{{.Names}} {{.Status}}'` 实测空输出（无运行容器；Docker Desktop 进程本身保留，未关闭）。
- **端口**：`netstat -ano` 查 8080、8081、8083、8085、18086、5173、5174、3307、16379 均无 LISTENING。
- **浏览器**：本轮脚本自建 CDP tab 均随脚本结束关闭；共享 CDP `http://127.0.0.1:8761/json/list` 剩余为他人 youtube/tonal/高校等无关 tab 与 about:blank，未关闭。无本轮残留页面。
- **DSH browser worker 清理脚本**：执行 `node scripts/cleanup-dsh-browser-workers.mjs --help`（实际输出演练结果）：`cast worker 在位 1 个 / 129.9 MiB；其中 ≥60 分钟 0 个 / 0.0 MiB`、`清理前 freemem = 3.7652 GiB`、`（演练模式，未结束任何进程；加 --apply 才实际清理）`。因无 ≥60 分钟的可清理 worker，**未执行 `--apply`**，未结束该 worker。
- **清理后未再启动任何服务/容器/重作业**。

## 9. Git 记录

- 最终 `git status --short`、`git diff --stat`、对 `6910607` 的受保护路径 diff 见 `git-status-final.txt`、`git-diff-stat-final.txt`、`git-history-protection.txt`。预期（实测以文件为准）：仅 `?? docs/qa/merchant-item-chain-20270101/05-integration/` 未跟踪，无已跟踪改动；受保护历史 `docs/qa/merchant-item-chain-20261221`、`docs/qa/merchant-item-chain-20270101/01-data`…`04-frontend`、`openspec/changes/add-merchant-item-chain/tasks.md` 与 `6910607` 无 diff（退出码 0）。
- 未 `git commit`、未 `git push`、未勾 `tasks.md`；未修改业务实现代码。本轮仅新增/更新 `05-integration/` 下证据与本报告、`coverage-diff.mjs` 副本；`SHA256SUMS` 覆盖最终文件（不含其自身）。

## 10. 未做项（明确声明）

1. **微信开发者工具/小程序端未启动**：未取得 MP 端请求日志、截图；AC-33 判不通过。原因：走查后段内存 FREE 3.22 GiB <4 GiB，资源纪律不允许再起工具；此前阶段内存 4.91 GiB 时未安排该步骤，属本轮排期缺口，不推给「起栈前不足」。
2. **AC-14 未走查**：无未实名账号，按规则记不适用。
3. **全量后端 `mvn -f pom.xml test` 未重跑**：采用既有 03-backend 交付日志；未产生新的整类/全量覆盖率报告。
4. **前端全量 `pnpm test` / `test:coverage` 未跑**：仅有既有定向 13 文件 230 用例结果。
5. **截图未经人工目视核对**：模型不支持看图，全部截图结论依赖自动化 DOM/文本与请求证据。
6. **AC-10/AC-20 使用了运行期 shim / 请求改写**：产品缺陷 1–3 已记录，未修；AC-20 的请求日志为改写前 body。
7. **未重新构建镜像/未做压测**：不属于 9.1–9.3 必须项，且资源受限未做。
8. **未 commit/push、未勾 `tasks.md`**：按任务要求保留为交付待验收状态。
9. **未对旧 `docs/qa/merchant-item-chain-20261221` / 20270101 既有交付证据作任何改动**（见 git 记录）。
10. **AC-02 默认轮未保留独立结果 JSON**：仅有既有 H5 日志与 prod 日志摘录，未补造。
