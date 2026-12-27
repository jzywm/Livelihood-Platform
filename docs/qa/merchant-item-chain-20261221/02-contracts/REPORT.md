# W166 契约与文档先行证据报告（add-merchant-item-chain tasks 2.1–2.3）

- 任务来源：软件公司-总经理 W166
- 执行人：软件公司-架构师
- 日期：2026-12-21（Asia/Shanghai）
- 证据目录：`docs/qa/merchant-item-chain-20261221/02-contracts/`
- 范围：仅 tasks 2.1–2.3；修改落在 5 个授权文件内（cred/prod 的 openapi、README，以及 cred 的 er.md）。
- 边界：本批只落文档与契约；未实现服务端、未修改 Java/Python、未修改 PRD/specs/design/tasks.md、未 commit；未重启或停启服务、未起容器栈、未构建镜像、未压测、未开微信开发者工具；未动 `01-data/` 与任何旧证据。本报告只交交付证据，不作验收结论，不勾 `tasks.md`。

## 1. 5 个文件的改动与行号

| 任务 | 文件 | 改动摘要 | 行号（改后） |
| --- | --- | --- | --- |
| 2.1 | `services/cred/docs/openapi.yaml` | `info.version` 1.1.0 → 1.2.0 | 4 |
| 2.1 | 同上 | `GET /cred/merchants/audit` 增加可选查询参数 `auditStatus`（`PENDING/APPROVED/REJECTED`）；传参时走 `merchant` 表，缺省保持 `merchant_archive` 原路径 | 129、156 |
| 2.1 | 同上 | 新增 `POST /cred/merchants/{merchantId}/review`；请求 `action` 必填、`reason` 在 `REJECT` 时必填；响应含 `merchantId`、`auditStatus`、`reviewedAt` | path 190，schema 739/756 |
| 2.1 | 同上 | 新增 `AuditStatus`；`MerchantAuditItem` 补 `auditStatus`、`licenseNo`（脱敏）、`legalPerson`（脱敏）、`submittedAt` 四个非必填字段；`PENDING` 场景 MUST 全部返回 | 683、815；字段 836/838/842/846 |
| 2.2 | `services/prod/docs/openapi.yaml` | `info.version` 1.4.0 → 1.5.0 | 4 |
| 2.2 | 同上 | 新增 `GET /prod/items/review`（`page`/`pageSize`，只回 `REVIEWING`，条目含 `itemId`/`name`/`category`/`price`/`unit`/`createdAt`） | path 226，schema 985/1015 |
| 2.2 | 同上 | 新增 `GET /prod/suppliers/mine`（200 返回 `supplierId`；无有效绑定 403 + 2002） | path 481，schema 1025 |
| 2.3 | `services/cred/docs/README.md` | 前端接口 14 → 15 个；契约版本 v1.2.0 与升版说明 | 87、88 |
| 2.3 | `services/prod/docs/README.md` | 前端接口 18 → 20 个（含 20 个公开 operation 与 PROD-11 例外句）；契约版本 v1.5.0；OPENAPI 对齐版本 | 69、70、72 |
| 2.3 | `services/cred/docs/er.md` | 说明 `merchant.audit_status` 为核验状态（3 值），与 `certificate.cert_status` 分属两域、禁止互推；`idx_audit (audit_status, created_at)` 支撑按状态过滤与分页；接口映射增加 review | 292–293、411、415 |

补充口径（已写入契约/文档，未改代码与上游文档）：

- `auditStatus` 存在时走 `merchant` 表（`idx_audit`），缺省时保持 `merchant_archive`；不新建 `/cred/merchants/reviews`。
- 枚举采用 3 值 `PENDING/APPROVED/REJECTED`。PRD 35 §4.6 R6-4 写作 4 值（含 `EXPIRED`）；本批按 tasks 2.1、design、`AuditStatus.java`、er.md §6.1 及已定口径采用 3 值，`merchant.audit_status` 不扩 `EXPIRED`（`EXPIRED` 仅属 `certificate.audit_status` 的健康证自动态）。本批未改 PRD、specs、design 或枚举。
- 两个新 POST/GET 的描述均写明「本批仅落文档与契约，服务端实现属后续批次」，未写接口已实现或可调用。

## 2. 两个 OpenAPI 的既有加载器实测

### 2.1 全量入口（仓库既有 CLI）

```text
$ node packages/api-client/scripts/gen-types.mjs --out-dir .tmp/w166-openapi-check; echo "EXIT=$?"
✗ 契约类型生成失败:ENOENT: no such file or directory 'C:\soft\progrom\Livelihood-Platform\services\civic\docs\openapi.yaml'
EXIT=1
```

日志：`after-openapi-loader.log`。说明：`packages/api-client/scripts/gen-types.mjs` 全量遍历在 `civic` 处因仓库缺少 `services/civic/docs/openapi.yaml` 阻断；这是作业前既有环境阻断，不在本批 5 文件范围内，且 gen-types 按顺序在到达 cred/prod 前已退出。本批未创建该缺失文件。

### 2.2 同一导出函数定向实测（cred、prod）

命令（复用既有加载器导出的 `generateTypes`，仅把 `services` 过滤为 `cred`、`prod`，未用临时脚本冒充既有加载器）：

```text
$ node --input-type=module -e "import { generateTypes } from './packages/api-client/scripts/gen-types.mjs'; const results = await generateTypes({ outDir: '.tmp/w166-openapi-check', services: ['cred','prod'] }); for (const r of results) console.log('OK ' + r.service + ' ' + r.bytes + 'B ' + r.target.replace(process.cwd() + '\\\\', '')); console.log('TARGETED_LOADER_OK ' + results.length);"; echo "EXIT=$?"
OK cred 59001B .tmp\w166-openapi-check\cred.d.ts
OK prod 90981B .tmp\w166-openapi-check\prod.d.ts
TARGETED_LOADER_OK 2
EXIT=0
```

日志：`after-openapi-loader-targeted.log`。生成物只写 `.tmp/w166-openapi-check/`（未写入仓库 `packages/api-client/src/generated/`）。对生成物的新契约符号核对见 `generated-loader-symbols.log`：cred 新符号 8 处、review path 1 处；prod 新符号 6 处、review path 1 处、mine path 1 处。

## 3. openspec、文档一致性与契约漂移

```text
$ npx --no-install openspec validate add-merchant-item-chain --strict; echo "EXIT=$?"
Change 'add-merchant-item-chain' is valid
EXIT=0
```

日志：`after-openspec-change.log`。

```text
$ npx --no-install openspec validate --all --strict; echo "EXIT=$?"
...
✓ change/add-merchant-item-chain
...
Totals: 34 passed, 0 failed (34 items)
EXIT=0
```

日志：`after-openspec-all.log`（完整 34 项输出）。

```text
$ node scripts/check-doc-consistency.mjs; echo "EXIT=$?"
文档一致性检查:services/*/docs/README.md ↔ docs/openapi.yaml + docs/接口文档汇总.md + 登记表 {env.md, pending.md, contract.md}
...
SKIP AI_DEV_LOG/（历史日志，不计入编号存在性断言）

无差异。

PASS 19 / FAIL 0 / SKIP 3
EXIT=0
```

日志：`after-doc-consistency.log`。本报告落盘后已再次执行同一命令，结果仍为 `PASS 19 / FAIL 0 / SKIP 3`、`EXIT=0`。

契约漂移检查（`--report` 只报告模式）：

```text
$ node scripts/check-contract-drift.mjs --report; echo "EXIT=$?"
cred FAIL 15 个 operation(yaml 15 / apifox 14)
prod FAIL 20 个 operation(yaml 20 / apifox 18)
差异(契约 → 派生物):
  cred MISSING POST /cred/merchants/{merchantId}/review
  prod MISSING GET /prod/items/review
  prod MISSING GET /prod/suppliers/mine
PASS 6 / FAIL 2 / SKIP 1
EXIT=0
```

日志：`after-contract-drift.log`。基线为 `PASS 8 / FAIL 0 / SKIP 1`（`baseline-contract-drift.txt`）。两处 FAIL 是 `openapi.apifox.json` 派生文件未同步 3 个新 operation 所致；apifox 派生物不在本批 5 个授权文件内，未修改。`--report` 模式差异也返回 0。

## 4. Git 状态与 diff

| 项目 | 作业前（baseline） | 作业后（after） |
| --- | --- | --- |
| `git status --porcelain` 行数 | 258（100 `??` + 158 `M`） | 262（100 `??` + 162 `M`） |
| 全量 `git diff --stat` | 158 files changed, 6456 insertions(+), 675 deletions(-) | 162 files changed, 6734 insertions(+), 685 deletions(-) |
| 本批 5 文件 `git diff --stat` | — | 5 files changed, 281 insertions(+), 14 deletions(-) |

证据：`baseline-status.txt`、`after-status.txt`、`baseline-diff-stat.txt`、`after-diff-stat.txt`、`after-diff-stat-5-files.txt`、`diff-5-files.patch`、`hashes-before.txt`、`hashes-after.txt`。

- 新增的 4 个 tracked `M` 文件：`services/prod/docs/openapi.yaml`、`services/cred/docs/er.md`、`services/cred/docs/README.md`、`services/prod/docs/README.md`。`services/cred/docs/openapi.yaml` 在 baseline 已是 `M`。
- 5 文件统计中的 4 删除/3 新增属 cred openapi 中作业前已有的 `PriceListUpdateRequest` 价格类型未提交改动，本批保留未回退；本批自己的改动为增量新增。全量 diff 的基线与 after 对比见两张 diff-stat。
- `packages/api-client/src/generated/cred.d.ts` 的既有 `M` 状态在 baseline 与 after 均存在，本批未写入该文件；本批生成的类型只落在 `.tmp/`。
- 本批未改 `openspec/changes/add-merchant-item-chain/tasks.md`、PRD、specs、design、Java/Python、`openapi.apifox.json`；`docs/qa/merchant-item-chain-20261221/01-data/` 与旧证据未动。

## 5. 资源与容器（作业前后实测）

| 时点 | `os.freemem()` | 容器总数 / 运行中 | 容器状态 |
| --- | --- | --- | --- |
| 作业前 2026-12-21 19:34 +08:00（会话记录，改动前） | 4,111,745,024 B（3.83 GiB） | 4 / 2 | `minsheng-mysql` Up (healthy)、`minsheng-redis` Up (healthy)、`msz-mariadb` Exited (128) 4 days、`msz-redis` Exited (0) 4 days |
| 作业后 2026-12-21 19:50:22 +08:00 | 3,714,449,408 B（3.46 GiB） | 4 / 2 | 同上；`msz-mariadb`、`msz-redis` 仍为历史 Exited |

证据：`resource-before.txt`、`resource-after.txt`（作业前值在改动前从会话记录转录，未在 19:34 单独落盘；19:50 重测值已实测）。作业后 `totalmem=17,179,312,128`（16 GiB）。

- 与任务书「当前应只有 `minsheng-mysql`、`minsheng-redis` 两个容器」不一致：本轮前后均实测有 4 个容器，其中 2 个是历史 Exited 的 `msz-mariadb`、`msz-redis`；已如实记录，未做任何删除、启停或调整。
- 本批只做轻量文档/契约作业，未重启或停启服务、未起容器栈、未构建镜像、未压测、未开微信开发者工具；未占用 H5/微信小程序通道。未发现需要重型作业的事项。
- 作业后可用内存 3.46 GiB，低于 4 GB；本批未起栈、未构建。

## 6. 证据清单、密钥扫描与完整性

最终目录文件（27 个）：

```text
REPORT.md
baseline-status.txt
baseline-diff-stat.txt
baseline-contract-drift.txt
hashes-before.txt
after-status.txt
after-diff-stat.txt
after-diff-stat-5-files.txt
diff-5-files.patch
after-openapi-loader.log
after-openapi-loader-targeted.log
after-openspec-change.log
after-openspec-all.log
after-doc-consistency.log
after-contract-drift.log
resource-before.txt
resource-after.txt
hashes-after.txt
generated-loader-symbols.log
line-numbers.log
tools/scan-secrets.mjs
tools/make-sha256sums.mjs
tools/verify-sha256sums.mjs
secret-scan.json
secret-scan.log
SHA256SUMS.txt
SHA256SUMS.verify.log
```

### 6.1 密钥扫描

仓库未找到既有密钥扫描脚本；本批在证据目录内提供临时工具 `tools/scan-secrets.mjs`（只做文本模式匹配，不读取、不生成任何真实密钥）。

```text
$ node docs/qa/merchant-item-chain-20261221/02-contracts/tools/scan-secrets.mjs docs/qa/merchant-item-chain-20261221/02-contracts
scannedFiles=23 hits=0
SCAN_EXIT=0
```

- 覆盖：本目录递归常规文件 23 个（包含本报告、三个 tools 脚本、全部日志与 patch）；排除扫描输出自身（`secret-scan.json`、`secret-scan.log`）与 `SHA256SUMS.txt`、`SHA256SUMS.verify.log`。
- 规则：JWT、Bearer 长 token、口令赋值、密钥赋值、token 赋值、access/secret key 赋值、AWS Access Key、私钥头、bcrypt 哈希；规则名与文件清单见 `secret-scan.json` / `secret-scan.log`。
- 结果：`scannedFiles=23 hits=0`；未发现明文密钥/口令/token。本批未读取或写入任何真实密钥。
- 说明：扫描后生成的 `secret-scan.json`、`secret-scan.log`、`SHA256SUMS.txt`、`SHA256SUMS.verify.log` 不在该次模式扫描范围内，但后两者仅含哈希与校验结果，前两者仅含扫描元数据/文件清单/规则名，不含命中值或密钥。

### 6.2 SHA256SUMS（node:crypto）

```text
$ node docs/qa/merchant-item-chain-20261221/02-contracts/tools/make-sha256sums.mjs docs/qa/merchant-item-chain-20261221/02-contracts
filesHashed=25
```

```text
$ node docs/qa/merchant-item-chain-20261221/02-contracts/tools/verify-sha256sums.mjs docs/qa/merchant-item-chain-20261221/02-contracts
OK  REPORT.md
...
TOTAL 25 VERIFIED 25 ALL_OK
```

`SHA256SUMS.txt` 覆盖除自身与 `SHA256SUMS.verify.log` 外的目录全部 25 个文件；逐文件结果见 `SHA256SUMS.verify.log`。生成后不再修改任何被覆盖文件。
- 2026-12-21T20:52:12+08:00 重封记录（W167，W169 执行）：封存后 secret-scan.json 被重写，仅 generatedAt 变（现为 2026-12-21T12:04:23.743Z），filesScanned=23、hitsCount=0 未变；按 W167 重封，不重跑 secret-scan。
