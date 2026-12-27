# W167 · apifox 派生产物重导出证据（2026-12-21）

## 范围与边界

- 任务：W171（W170 阶段二），按 `.dsh/regen-apifox.cjs` 预演结果写回 8 份
  `services/<svc>/docs/openapi.apifox.json`。
- 仅在写回阶段改动了 8 份 apifox 产物；生成器 `.dsh/regen-apifox.cjs` 未提交，
  `.gitignore` 未改，YAML、PRD、tasks、旧证据均未改。
- 未 commit、未勾选 tasks、未动 `docs/qa/merchant-item-chain-20261221/02-contracts/`
  与 `docs/qa/w168-8.3b-container-gap-fix-20261221/`。
- 未构建、未起栈、未重启服务、未开微信开发者工具；未启停任何容器。

## 放行前复核

- 8 份 YAML 当前 SHA256 与 `.tmp/w167-apifox-pre/preview-summary.json` 中的预演值
  全部一致，`yaml-apifox-precheck.log` 末行 `YAML vs preview: ALL_MATCH`，EXIT=0；
  W168 之后 YAML 未发生变化。
- 8 份 tracked apifox 放行前 `git status --porcelain` 命中 0 行；`git diff --stat`
  对 8 份产物为空，均为 git 干净基线。
- 放行前 `git status --porcelain` 共 **263 行**（101 `??` + 162 `M`）。与 W166
  回执的 262 行相比，仅多
  `?? docs/qa/w168-8.3b-container-gap-fix-20261221/`；对照文件为
  `docs/qa/merchant-item-chain-20261221/02-contracts/after-status.txt`，
  该目录为 W168 证据，本任务未触碰。
- 写回前目标证据目录 `docs/qa/w167-apifox-resync-20261221/` 不存在。

## 写回执行

- 命令：`node .dsh/regen-apifox.cjs all --write`
- 执行时间：`2026-12-21T21:29:10+08:00` → `2026-12-21T21:29:11+08:00`，EXIT=0。
- 生成器对 8 份均报告 `WROTE`；内容比对结果为 `MATCH 3 / DIFF 5`：
  acc / delivery / trade 为 MATCH，其余 5 份为 DIFF。
- `acc`、`delivery`、`trade` 写回字节与改前完全相同，因此不产生 git `M` 行；
  实际产生 `M` 的是 aicore / assist / cred / prod / profile 共 5 份。
- 完整原始输出见 `generator-write.log`，调用命令已记录在该日志首行。
- 写后复核 8 份 YAML 仍为 `YAML vs preview: ALL_MATCH`（EXIT=0），
  见 `yaml-apifox-postcheck.log`。

## 8 份产物前后哈希（逐份）

改前/改后 SHA256、字节数、增删行数如下（同时见 `hash-comparison.tsv`、
`pre-artifacts.json`、`post-artifacts.json`）：

| 服务 | 结果 | 改前字节 | 改后字节 | 改前 SHA256 | 改后 SHA256 | +行 | -行 |
|---|---|---:|---:|---|---|---:|---:|
| acc | MATCH | 295060 | 295060 | `9be3f3480e397be98a6126e7ad127d043f9c12a0f8bcb8f730242392953c997d` | `9be3f3480e397be98a6126e7ad127d043f9c12a0f8bcb8f730242392953c997d` | 0 | 0 |
| aicore | DIFF | 537570 | 539904 | `b4f0228efb12060a55b92fc288be8d931e6f597c45cdd940a462ca5eba3b274f` | `200705037a9f826d76064662e2c94fe8fa6fc5071f3bb213fca988b6c10962d7` | 22 | 0 |
| assist | DIFF | 177720 | 191873 | `1142b86af7e6ab95f303a76295d3934068c969441a5fb9bd16c8b3867d3525b6` | `e14e7aedb9bdc26db05df8548f8813735c025e927344a7c68d92f6b7454b3daf` | 244 | 14 |
| cred | DIFF | 300867 | 334682 | `cb737d08d1ac59878ceb3049aecf4e7982ca4e045b5f8c9369876002efb5944a` | `666f592a43a1d9d608a0f971702110210b906732c6ab981583e03bac9e4ebcf7` | 754 | 38 |
| delivery | MATCH | 1271860 | 1271860 | `a35a5bc449fcc1e72a3e045d63328c4be9ee4b6c08ba766b6d644519ba98b30f` | `a35a5bc449fcc1e72a3e045d63328c4be9ee4b6c08ba766b6d644519ba98b30f` | 0 | 0 |
| prod | DIFF | 449815 | 482103 | `4813c92fdc454f5423ce578f4c528befd306266e642b8d8cb5922c63d9933a3b` | `6c4a489346aacff576f69e2b8a40078454a571fde2a0ce6603e6cb88381c694c` | 799 | 13 |
| profile | DIFF | 209934 | 225162 | `740779065fb09c3139906eda2403821e2e631271d1e794cf11b556275e1ff451` | `7d1066d65772d6bcca9ec3e0deb1b62b5565880f5503fad3e28c970fd98adb88` | 262 | 4 |
| trade | MATCH | 474378 | 474378 | `abfead74bab4a3c38264d6b2308aa0d1c89179af5254328dcc58c3338e758848` | `abfead74bab4a3c38264d6b2308aa0d1c89179af5254328dcc58c3338e758848` | 0 | 0 |

5 份 DIFF 的原因与预演一致：

- aicore：HEAD YAML 的 `TaskResult` 与 `GET /aicore/tasks/{taskId}` 的 200
  内联 schema 已包含 `adopted`、`adoptedAt` 属性，旧 apifox 的对应 properties
  缺失；属于已提交 YAML 与派生文件未同步。
- assist：工作区未提交 YAML v1.3.0 中的 `ChatReply.recommendations`、
  `Candidate.reasonTraceIds`、`RecommendResult.mode/degraded/demo/personalized`
  及 required 等字段。
- cred：工作区 YAML v1.2.0 新增 `POST /cred/merchants/{merchantId}/review`、
  `AuditStatus`/`MerchantReviewRequest`/`MerchantReviewResult`、audit 四个字段
  与 `auditStatus` 查询参数；并包含 `price` 由 number 改为 string 的未提交改动。
- prod：工作区 YAML v1.5.0 新增 `GET /prod/items/review`、
  `GET /prod/suppliers/mine` 及 `ItemReviewTaskItem`/`ItemReviewTaskPage`/
  `SupplierMineResult`。
- profile：旧 apifox 提交 `76afa04`，YAML 在 `d3b4826` 更新为 v1.4.0；
  `DELETE /profile/me/habits` 新增 403，`x-external-interfaces.endpoints`
  由 2 个增至 3 个（新增 `POST /profile/internal/events`）。

本次未回退任何工作区 YAML；4 份未提交 YAML（assist、cred、gateway、prod）保持原状，
gateway 无 apifox 产物，drift 口径为 SKIP。

## 写后校验（原始输出见对应日志）

### 契约漂移

命令：`node scripts/check-contract-drift.mjs --report`

- 原始末行：`PASS 8 / FAIL 0 / SKIP 1`
- 缺失清单：无
- EXIT=0
- 逐服务 operation：acc 21/21、aicore 13/13、assist 8/8、cred 15/15、
  delivery 38/38、prod 20/20、profile 11/11、trade 19/19；gateway SKIP。
  详见 `drift-report.log`。

### OpenSpec 校验

命令：`npx --no-install openspec validate --all --strict`

- 目标 change：`✓ change/add-merchant-item-chain`
- 原始末行：`Totals: 34 passed, 0 failed (34 items)`
- EXIT=0
- 完整输出见 `openspec-validate-all.log`。

### 文档一致性

命令：`node scripts/check-doc-consistency.mjs`

- 原始末行：`PASS 19 / FAIL 0 / SKIP 3`
- 输出含 `无差异。`
- EXIT=0
- 完整输出见 `doc-consistency.log`。

## git 状态与 diff stat

- `pre-git-status.txt`：263 行（101 `??` + 162 `M`）。
- 写回后、建立本证据目录前：268 行（101 `??` + 167 `M`），
  见 `post-write-git-status-before-evidence.txt`。
- 本证据目录落盘后：**269 行**（102 `??` + 167 `M`），见 `post-git-status.txt`。
  相对放行前只多 5 个 apifox `M` 和本证据目录 1 个 `??`；
  对比见 `post-status-vs-pre.txt`，未出现其它改动或删除。
- `git diff --stat -- services/*/docs/openapi.apifox.json`：
  `5 files changed, 2081 insertions(+), 69 deletions(-)`，
  见 `post-apifox-diff-stat.txt`；逐文件 numstat 见 `post-apifox-numstat.txt`。
- 全量 tracked diff stat 当前为 `167 files changed, 8815 insertions(+), 754 deletions(-)`，
  见 `post-diff-stat.txt`；其中包含本任务之前已存在的 tracked 改动。

## 资源实测

- 写回前 `os.freemem()`：`3220955136`；写回后：`3330842624`；
  `os.totalmem()`：`17179312128`。见 `resources-before.txt` / `resources-after.txt`。
- `docker ps -a` 前后一致：2 个运行中（`minsheng-redis` healthy、
  `minsheng-mysql` healthy）；2 个 Exited（`msz-mariadb`、`msz-redis`）。
  见 `docker-before.txt` / `docker-after.txt`。本任务只执行只读 `docker ps`。

## 证据文件

- `REPORT.md`
- `generator-write.log`
- `pre-git-status.txt`、`post-git-status.txt`
- `post-write-git-status-before-evidence.txt`、`post-status-vs-pre.txt`、
  `post-write-status-only-vs-pre.txt`
- `pre-diff-stat.txt`、`post-diff-stat.txt`
- `post-apifox-diff-stat.txt`、`post-apifox-numstat.txt`、
  `pre-apifox-status.txt`、`post-apifox-status.txt`
- `pre-artifacts.json`、`post-artifacts.json`、`hash-comparison.tsv`
- `yaml-apifox-precheck.log`、`yaml-apifox-postcheck.log`
- `drift-report.log`、`openspec-validate-all.log`、`doc-consistency.log`
- `resources-before.txt`、`resources-after.txt`、
  `docker-before.txt`、`docker-after.txt`
