# W163 批次 1 证据报告：add-merchant-item-chain tasks 1.1–1.3

- 执行人：软件公司-后端工程师
- 执行日期：2026-12-21（Asia/Shanghai）
- 范围：`openspec/changes/add-merchant-item-chain/tasks.md` 的 1.1、1.2、1.3，仅此三项
- 目标环境：宿主服务栈（网关 `127.0.0.1:8081`、acc `127.0.0.1:8080`、PC 前端 Origin `http://127.0.0.1:5173`），宿主 MySQL 容器 `minsheng-mysql`

## 0. 结论摘要

| 项 | 状态 | 关键证据 |
|---|---|---|
| 1.1 幂等前置脚本 | 通过 | `scripts/seed-merchant-item-chain-precond.mjs`；两次成功 apply（第 1 次 +2 行，第 2 次 +0 行），另跑 `--verify` 通过 |
| 1.2 数据落地与前后快照 | 通过 | `post-counts.tsv`：`acc.account=4`、`prod.supplier_binding=5`、`cred.merchant=8`；既有行前后哈希一致 |
| 1.3 1005 PC 登录链 | 通过 | 4 个请求全部 HTTP 200 / code 0，落 `acc_1005`；`testAnswerCalls=0`，未用 demo-login |

两项收尾校验实测：`npx --no-install openspec validate --all --strict` 为 `Totals: 34 passed, 0 failed (34 items)`、EXIT=0；`node scripts/check-doc-consistency.mjs` 为 `PASS 19 / FAIL 0 / SKIP 3`、EXIT=0。日志见本目录 `openspec-validate.log`、`doc-consistency.log`。

口径偏差已在第 2、4 节如实说明：`acc.account` 无 `password`/`password_hash` 列；未使用 `/acc/auth/demo-login`。不因这两点修改业务代码或鉴权配置。

## 1. 改动范围与边界

本批新增：

- 脚本：`scripts/seed-merchant-item-chain-precond.mjs`（唯一新增的仓库脚本）
- 证据目录：`docs/qa/merchant-item-chain-20261221/01-data/`（本报告、SQL 前后快照、脚本输出、登录链脱敏日志、校验与扫描产物）
- 其中证据目录子目录：`sql/`（13 个 SQL 副本）、`tools/`（`login-walk.mjs`、`hash-snapshots.mjs`）

本批未做：

- 未改后端业务代码与配置，未改鉴权/验证码/演示登录配置
- 未改 PRD 35、`specs/`、`design.md`、`tasks.md`（未勾选任何复选框）
- 未改 W138/W154/W155/W156/W160 等旧证据
- 未重启 9 个宿主服务、H5 5173、aicore、容器栈；未起容器栈、未构建镜像、未开微信开发者工具
- 未 commit；未使用容器内 aicore/MySQL 顶替宿主库
- 未调用 `/acc/captcha/test-answer`，未调用 `/acc/auth/demo-login`，未绕过验证码

## 2. 1.1 幂等前置脚本

脚本路径：`scripts/seed-merchant-item-chain-precond.mjs`

执行方式（数据库口令只经环境变量传入，不打印、不写入仓库）：

```bash
MYSQL_PWD="$(docker exec minsheng-mysql sh -c 'printf %s "$MYSQL_ROOT_PASSWORD"')" \
  node scripts/seed-merchant-item-chain-precond.mjs --apply
MYSQL_PWD="$(docker exec minsheng-mysql sh -c 'printf %s "$MYSQL_ROOT_PASSWORD"')" \
  node scripts/seed-merchant-item-chain-precond.mjs --verify
```

设计要点：

- 只新增两行：`acc.account` 的 `1005`，以及 `prod.supplier_binding (1002, s_0001, ACTIVE)`；两条均用 `INSERT ... SELECT ... WHERE NOT EXISTS`，不更新任何既有行。
- 执行前校验 1005 目标状态、1002 源账号状态、手机号指纹冲突、1002 既有绑定关系；不匹配即失败退出。
- 执行前后分别统计行数与受保护行（既有账号、既有绑定、商户）SHA-256，第二次必须零变更。
- 1005 的 `real_name`、`id_no` 从 1002 行复制密文（不落明文姓名和证件号）；`mobile` 密文与 `mobile_hash` 按账号 1005 单独生成；数据与现有种子脚本的本地演示数据派生口径一致，不含真实凭据或明文口令。

表结构事实（`schema-acc-account-columns.tsv` 实测，`information_schema.COLUMNS`）：

`acc.account` 共 11 列：`account_id, mobile, role, real_name_status, wallet_status, real_name, id_no, mobile_hash, created_at, closed_at, close_reason`。**不存在 `password` / `password_hash` 列**，1002 行也没有可复制的密码哈希。因此任务文字中「1005 的密码哈希按 1002 行同构复制」无对应字段；脚本只复制实名字段密文并生成手机号密文/指纹，不新增列、不写明文口令。

两次成功运行（最终脚本版本；中间两次失败迭代见下）：

| 运行 | 命令模式 | 执行前（acc / binding / merchant） | 本次变更行 | 执行后（acc / binding / merchant） | 证据 |
|---|---|---|---|---|---|
| run 1 | `--apply` | 3 / 4 / 8（1005=0，目标 binding=0） | acc 1005=1，binding=1，合计 2 | 4 / 5 / 8 | `script-run-1.log`，EXIT=0 |
| run 2 | `--apply` | 4 / 5 / 8（1005=1，目标 binding=1） | acc 1005=0，binding=0，**合计 0** | 4 / 5 / 8 | `script-run-2.log`，EXIT=0 |

受保护行行数与 SHA-256（两次运行前后均一致，取自脚本输出）：

- `acc.account`（不含 1005）：3 行，`ce6c1a47c0ffc4a2ef836fe1fb94084055207565e47b6a7576db0525c3a2b483`
- `cred.merchant`：8 行，`ed4e54a2f327964c0f72a90b84c60dd1c6902152402c4c46afa3bdb672670de6`
- `prod.supplier_binding`（不含本次新增行）：4 行，`9ef88576fec3a9ac213e88f9d0d18cc6cb2432d9f2d3accde81f3af3a2f93d0d`

最终 `--verify`（只读）：目标两行存在、受保护行数量与哈希一致，EXIT=0；证据 `script-verify-final.log`。

失败迭代留痕（均未产生数据变更，未计作两次成功运行）：

- `script-run-1-failed.log`：源账号 1002 状态解析格式不符合脚本预期（`CONCAT_WS` 分隔符问题），在写库前失败。
- `script-run-1-failed-2.log`：预检查询后执行 SQL 时出现 `ERROR 1052 ... Column 'account_id' in field list is ambiguous`；事务未提交，后续 run 1 之前复查仍为 `acc=3（1005=0）、binding=4（目标=0）`，无残留行。

## 3. 1.2 宿主库前后快照与目标断言

执行前后快照（TSV，含表头；哈希为整文件 SHA-256）：

| 快照文件 | 数据行数 | SHA-256 |
|---|---:|---|
| `pre-acc-account.tsv` | 3 | `3dd73595f785f8b8617cc5254b3c9f4b568c4a580fa9cf78cd2f8da534869658` |
| `post-acc-account-existing.tsv` | 3 | `3dd73595f785f8b8617cc5254b3c9f4b568c4a580fa9cf78cd2f8da534869658` |
| `post-acc-account.tsv` | 4 | `e7a8e80b836acc277a23bfef6b024e58784fd91592c914028e377aeb5787ee20` |
| `pre-supplier-binding.tsv` | 4 | `15127b7b07840df11545711a572d106efb4a9d91eaa98c25b6d031c88dc3b4b2` |
| `post-supplier-binding-existing.tsv` | 4 | `15127b7b07840df11545711a572d106efb4a9d91eaa98c25b6d031c88dc3b4b2` |
| `post-supplier-binding.tsv` | 5 | `89c2073bfe8bd4629deb64a7bbb5f243ef5f7ebd46fc72300cab232a09f6af82` |
| `pre-cred-merchant.tsv` | 8 | `894be596a549d56748a471dc61f3cf6d8616aa327674d5e6b0ec052b2ec879bc` |
| `post-cred-merchant.tsv` | 8 | `894be596a549d56748a471dc61f3cf6d8616aa327674d5e6b0ec052b2ec879bc` |

`snapshot-hashes.json` 的 5 项 checks 全部为 `true`：`existingAccounts1001_1003_unchanged`、`existingBindings4Rows_unchanged`、`existingMerchants8Rows_unchanged`、`account1005Added`、`bindingAdded`。

目标断言（`target-assertions.tsv`，actual / expected）：

- `acc.account 1005 exists`：1 / 1
- `prod.supplier_binding (1002,s_0001,ACTIVE) exists`：1 / 1
- `existing supplier_binding rows (excl. added)`：4 / 4
- `existing cred.merchant rows`：8 / 8
- `acc.account password/password_hash columns`：0 / 0

目标行内容摘要（`post-target-rows.tsv`）：

- `acc.account` 1005：`role=MERCHANT`、`real_name_status=REALNAMED`、`wallet_status=ACTIVE`，`real_name_same_as_1002=1`、`id_no_same_as_1002=1`，`created_at=2026-12-21 00:00:00.000`，`closed_at=NULL`；`mobile`、`mobile_hash` 为该演示账号独立生成值。
- `prod.supplier_binding`：`(1002, s_0001, ACTIVE)`，`created_at=updated_at=2026-12-21 00:00:00.000`。既有 4 行绑定（含 `100004 / s_0003 / DISABLED` 留痕）保持原样。

## 4. 1.3 1005 PC 登录链

请求方式：全部经宿主网关 `http://127.0.0.1:8081/api/v1`，请求头带 PC 端 `Origin` / `Referer: http://127.0.0.1:5173`；使用现有图形验证码登录，4 个请求全部 HTTP 200 且业务 `code=0`。日志中 `token` / `verifyToken` / `captchaToken` / `accessToken` / `cookie` 已脱敏，验证码答案仅在本次 verify 使用并已失效。

关键行号按**物理行**实测，`login-chain.log` 共 97 行，请求起始行 4 / 23 / 40 / 61（`grep -n '^===== \['`）：

| # | 请求 | 起始行 | 关键结果 |
|---:|---|---:|---|
| 1 | `GET /api/v1/acc/captcha?type=IMAGE` | 4 | 200 / code 0；`captchaId=cap_128419343015874560`；返回 PNG（sha256 `03aae169...`） |
| 2 | `POST /api/v1/acc/captcha/verify` | 23 | 200 / code 0；`data.success=true`；`verifyToken` 已脱敏（长度 21） |
| 3 | `POST /api/v1/acc/auth/login` | 40 | 200 / code 0；`accountId=acc_1005`、`role=MERCHANT`、`tokenType=Bearer`、`mfa=false`；`accessToken` 已脱敏（长度 324）；`set-cookie` 已脱敏 |
| 4 | `GET /api/v1/acc/me` | 61 | 200 / code 0；`accountId=acc_1005`、`role=MERCHANT`、`realNameStatus=REALNAMED`、`walletStatus=ACTIVE`；手机号 `138****5555`、姓名 `演******端` |

`login-summary.json` 与 `login-chain.json` 的摘要：`requestCount=4`、`checks.allPassed=true`、`testAnswerCalls=0`。`login-chain.log` 的 summary 段在 83–97 行。

行号元数据校正说明：初次生成的摘要按日志数组条数计数（得到 50 行与 4/12/20/28），而日志正文中的响应 JSON 为多行文本；现已按物理行校正 `login-chain.log` summary、`login-chain.json.summary` 与 `login-summary.json` 为 97 行与 4/23/40/61，并修复归档工具 `tools/login-walk.mjs` 的计数方式。请求与响应正文未改动，未重发登录请求。

验证码处理：`captcha-1005.png` 是验证码接口返回的图片（非页面截图），**未经人工目视核对**；执行 Bot 将图片按主色分离为 ASCII 位图（`captcha-1005-ascii.txt`）后目视转写，转写码用于 verify。未调用 `/acc/captcha/test-answer`。

关于「演示口令口径」：`acc.account` 当前无口令字段，`POST /acc/auth/login` 的实际请求体为 `mobile + captchaToken`，即手机号 + 验证码免密登录；`POST /acc/auth/demo-login` 是另一条会跳过验证码的演示入口（需服务端演示码），与任务给定的 `/acc/captcha → verify → login → /acc/me` 链及「不关验证码」要求不一致，因此本批未使用 demo-login。登录成功已由上述 4 请求链证明；如经理要求另行验证 demo-login 口径，请明确指示。

过程备注：16:50 手动首次请求 `GET /acc/captcha` 曾返回 504 / code 5002（`gateway.log` 第 2111 行，网关路由超时）；16:52 由脚本重试同一接口即返回 200，随后全链通过。期间未重启服务、未改配置、未绕过验证码。详见 `ops-notes.txt`。首次 504 未作为通过证据。

本次验证为 PC 端接口链（带 PC Origin/Referer），不是浏览器页面点按截图；本目录未提供页面截图，验证码图片已按要求标注「未经人工目视核对」。

## 5. 证据清单与校验

- SQL 前后快照与目标查询：`pre-*.tsv`、`post-*.tsv`、`post-target-rows.tsv`、`post-counts.tsv`、`target-assertions.tsv`、`schema-acc-account-columns.tsv`
- 脚本输出：`script-run-1.log`、`script-run-2.log`、`script-verify-final.log`、两次失败留痕 `script-run-1-failed*.log`
- 快照哈希与断言：`snapshot-hashes.json`
- 登录链：`login-chain.log`、`login-chain.json`、`login-summary.json`、`captcha-1005.png`、`captcha-1005-ascii.txt`、`captcha-ascii.py`、`captcha-response.json`
- 过程备注：`ops-notes.txt`
- SQL 与工具副本：`sql/`（13 个 SQL）、`tools/`（`login-walk.mjs`、`hash-snapshots.mjs`）
- 收尾校验：`openspec-validate.log`、`doc-consistency.log`（见第 0 节）
- 密钥扫描：`secret-scan.json`、`secret-scan.log`；对证据目录执行真实凭据值与标准凭据模式扫描，**hits=0**。扫描规则包括：MySQL root 口令值（从容器环境变量读取，不落盘、不打印）、JWT（`eyJ...`）、未脱敏 Bearer token、演示口令码模式、既有 acc 指纹测试常量、明文数据库口令赋值、私钥头、AWS Access Key。新增数据前置脚本未复制进证据目录；该脚本只使用仓库既有本地演示数据派生材料，不含真实凭据。`SHA256SUMS*` 只含文件哈希，未作为凭据扫描对象。
- 完整性：`SHA256SUMS.txt`（node:crypto 生成）覆盖除自身和 `SHA256SUMS.verify.log` 以外的本目录全部文件；自校验结果见 `SHA256SUMS.verify.log`。

## 6. 边界与验收建议

- 1005 是演示账号，只写入宿主库；`cred.merchant` 与既有绑定未被本次改动；本次没有做 R2 商户入驻（属于后续批次）。
- 未发现阻断 1.1–1.3 的问题。唯一需要经理判断的口径问题：`acc.account` 无密码哈希字段、且未使用 demo-login（原因见第 2、4 节）；本批交付的 1005 已能通过既有验证码登录链登录并返回 `acc_1005`。
- 据此，本批证据满足进入下一批（tasks 2.x）的前置条件；是否进入由软件公司-总经理判定。
