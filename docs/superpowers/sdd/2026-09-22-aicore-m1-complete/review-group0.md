# 第 0 组独立评审报告（只读评审，2026-09-22）

> 被评审对象：变更 `complete-aicore-m1` 第 0 组（事实来源对齐与合并收口），区间 `1587e5c..88fad6c`（6 个提交，含合并提交 `a5c05d3`）。
> 评审者无该会话历史；本报告的每条结论都来自**本轮实跑命令**，未采信评审包/台账的叙述。
> 唯一写入：本文件。未创建/修改/删除任何其他文件；未执行任何写 git 命令（无 add/commit/merge/stash/checkout/amend/push）。

## 判定

- **规格符合：❌**（0.1 / 0.2 / 0.3①②④⑤ / 0.5 / 0.6 / 0.7 的**事实**全部实测成立；但 **0.3③ 与 0.4 后半的验收条款既未满足、也未落到计划的权威文件**——见 I-1）
- **质量：`Changes requested`**（0 Critical / 1 Important / 8 Minor / 3 Nit；修复项全是文档级，无功能/证据/数据风险）

---

## ① 评审方法（实际跑过的命令与结果）

解释器：`D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`；shell：PowerShell 5.1.26100.9444（Desktop）。**未跑**测试套件（既未跑默认段，也未跑集成段）。

| # | 命令（要点） | 实测结果 |
|---|---|---|
| 1 | `git log/status/rev-parse`；`git rev-list --parents -n1 a5c05d3` | `a5c05d3` parents = `4866f43` + `f5c70e1`；`git merge-base f5c70e1 HEAD` = `f5c70e1`（分支已是祖先）；`1587e5c` 存在 |
| 2 | `git ls-tree -r --name-only f5c70e1\|HEAD -- services/aicore` + `Compare-Object` | **154 / 154，双向差集 0 / 0** |
| 3 | `git diff --name-status f5c70e1 HEAD -- services/aicore` | 只剩 **4** 个：`docs/README.md`、`docs/er.md`、`docs/openapi.apifox.json`、`docs/openapi.yaml` |
| 4 | `git diff --diff-filter=D --name-only f5c70e1 HEAD` | **0**（全仓无任何分支侧文件被合并删除） |
| 5 | `git cat-file -t HEAD:<第 5 组关键产物>` | `tests/api/test_ocr_contract.py`、`tests/api/test_ocr_degrade.py` **在**；迁移脚本真实路径是 `services/aicore/deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py`（**在**；派单里写的 `deploy/sql/...` 在仓根不存在） |
| 6 | `git diff --quiet f5c70e1 HEAD -- services/aicore/src services/aicore/tests` | 退出码 **0**（本批零 `src/tests` 改动） |
| 7 | `python` 解析 `services/aicore/docs/openapi.yaml`（YAML + 重复键检测 loader） | `info.version=1.2.0`；`paths` **10**、operation **11**；`/aicore/ocr` = `202,400,401,403,422,429,500,502,504`；`/aicore/tasks/{taskId}` = `200,400,401,403,404,429,500`；纠错入口 `POST /aicore/ocr/tasks/{taskId}/corrections` 在且含 `409`；**无重复键**；`components` 只有 `schemas`（无 `securitySchemes`）；顶层 `security: [{bearerAuth: []}]` |
| 8 | `python`：`$ref` 全量解析 | 共 **160**（内部 55 / 跨文件 105）；内部不可解析 **0**；跨文件缺失 **0**；唯一跨文件目标 `../../_common/openapi.yaml` |
| 9 | `git show f5c70e1\|4866f43\|HEAD:<4 文件>` 指针/计数比对 | README `11 个 operation / path 10 个 / openapi v1.2.0 / er.md v1.5`、er.md `v1.5 / 对齐 v1.2.0`、`implement-aicore-service/tasks.md` `v1.2.0 + er.md v1.5` —— 与 #7 实况**全部一致** |
| 10 | `git merge-tree 2a9d6dd 4866f43 f5c70e1`（旧式，只读）+ 按 `result/our/their/base` 头归并统计 `<<<<<<<` | `implement-aicore-service/tasks.md` **4** 块 / `er.md` **1** 块 / `README.md` **1** 块 = **6**，与 R-M5、`final-handover.md` §6 逐字一致 |
| 11 | `git diff 4866f43 HEAD -- implement-aicore-service/tasks.md` | 删除 14 行、全部是**定点替换**（`er.md v1.3→v1.5`、`3.1`/`4.3` 去行号、`5.1~5.8` 换成已勾选分支侧、`10.1`/`10.3` 改写）；`任务数变更 86→87` 段 `86 条` 命中 4 处**仍在**；`6.1`/`8.1` 裁定结论无删除；`5.2` 现为 `v1.2.0`。三处冲突文件在 HEAD 的 `<<<<<<<`/`>>>>>>>` 残留 = 0 |
| 12 | 任务号集合运算 | 旧文件 groups 1~14 = **87** 条（`1..5` 37 条 + `6..14` **50** 条）；新变更 `tasks.md` 对那 50 条 **missing = 0**，`new-only` = `0.1~0.7` + `12.6/12.7` + `15.1~15.16`；9 条转承登记声明的 `6+4+4+4+13+4+5+4+6 = 50` **算术与集合双对**，无错号、无重排 |
| 13 | `git log 1587e5c..HEAD --name-only` + 逐提交 `git show --stat/--name-status` | 6 个提交只含预期路径（12 / 5 / 135 / 1 / 3 / 3）；`.githooks/**`、`AGENT_MEMORY.md`、`docs/agent-sdlc-standard/**` **零命中**；`git status` 里这 8 个文件**仍是用户未提交改动** |
| 14 | `git reflog -12`、`git log --format='%h\|A:%ad\|C:%cd'` | 窗口内只有 `commit` / `commit (merge)`；**无 `commit (amend)`、无 reset/rebase**；author date == committer date |
| 15 | `git diff --check a5c05d3^1 a5c05d3` + 逐行归类 | **208** 条 `trailing whitespace.`，涉及 **7** 个文件，**100% 落在 `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/evidence/`**（域外 **0**）；`git diff --quiet f5c70e1 -- <该 evidence 目录>` 退出码 **0**（逐字节相同）；23 个 evidence `.txt` 全是文本、无 BOM |
| 16 | 16 个 `openapi.yaml` 逐个查 `securitySchemes`；`2a9d6dd / 1587e5c / 4866f43 / f5c70e1 / HEAD` 四点比对 | 只有 `services/_common/openapi.yaml` 有（`bearerAuth`）；**15 个服务契约全为 0**，四个历史点也全为 0 ⇒ 确认是「从未落地」而非合并丢失 |
| 17 | 读 `tests/conftest.py` 回落链 + `git check-ignore` + `Test-Path` | `if not os.environ.get("DSH_IT_MYSQL_PASSWORD"): _env_file = Path(__file__).resolve().parents[1] / ".env"` ⇒ `services/aicore/.env`；`services/aicore/.gitignore:12` 忽略它；**主树无该文件、worktree 有**；`integration_settings()` 用 `os.environ["DSH_IT_MYSQL_PASSWORD"]`；`git diff --quiet f5c70e1 HEAD -- tests/conftest.py` 退出码 **0** |
| 18 | `Set-Location` 后打印 `[Environment]::CurrentDirectory` / `Get-Location` | CD 恒为 `D:\progrom`、location 已变成子目录 ⇒ **R-M7 可复核** |
| 19 | `git show HEAD:services/aicore/pyproject.toml` | 第 107 行 `addopts = "-q -m \"not integration\""`，与 R-M8③ 的前置**逐字一致**（`-qq` 吞汇总行的**行为**未跑，见 §⑤） |
| 20 | `node .dsh/regen-apifox.cjs aicore`（**dry-run，无 `--write`**） | `aicore: DIFF (len existing=422343 vs regenerated=428137) first diff at offset 4071`，差分处 `"200"` vs `"202"`；跑后 `git status` 中 apifox **未被触碰** |
| 21 | `python` 比对 HEAD 的 apifox ↔ openapi | 差异**恰为 3 处**：`POST /aicore/ocr` `200`（应 `202`）且缺 `422`；`GET /aicore/tasks/{taskId}` 缺 `400` —— 与 R31 登记的 `1 → 3` 完全对应 |
| 22 | `openspec validate complete-aicore-m1 --strict` / `validate --all --strict` | `is valid` / **8 passed, 0 failed**（0.5 的验收句成立） |
| 23 | `git show HEAD:.../evidence/group0-{default,integration}.txt` | 默认段末行 `1529 passed, 13 skipped, 68 deselected`（1529+13+68 = **1610**）、集成段末行 `68 passed, 1542 deselected`（68+1542 = **1610**）⇒ 两段互洽、末行都是汇总行 |

---

## ② 规格符合性（逐项）

| 任务 | 判定 | 依据（本轮实测） |
|---|---|---|
| 0.1 落库 8+4 个未提交/未跟踪文件 | ✅ | `331b8b0` = 12 路径，`4866f43` = 5 路径，二者**无交叉污染**；`git status` 里那 8 个无关文件仍是用户改动；`AI_DEV_LOG/README.md` 索引确实覆盖 09-18~09-21 |
| 0.2 合并 + 三处冲突裁定 + 合并结果门禁 | ✅ | parents/merge-base 见 #1；冲突块 4/1/1 独立复现（#10）；零残留标记；合并保真 154/154、全仓零删除（#2/#4）；门禁原始输出已入库（#23） |
| 0.3 契约基线唯一化 | **部分** | ①③(附录部分)④⑤ 实测通过（#7/#8）；②版本行四处一致（#9）；**③ 的 `securitySchemes` 半通过后降为登记项，但该降级没有落到 `complete-aicore-m1/tasks.md:14` 与 `design.md:56`** ⇒ 见 **I-1** |
| 0.4 服务端间接口引用口径 | **部分** | `10.1` 已改为指向 `x-external-interfaces` 附录且 `accountId` 已补（`contract-appendix-crosscheck.md` 逐字段表与本轮 #7/#8 一致）；**但「`securitySchemes` 头名与既有 design.md 一致」这半条在全批工件里没有任何证据行或降级登记** ⇒ 见 **I-1** |
| 0.5 第 6~14 组转承登记 | ✅（措辞偏差见 M-2） | 9 条组级登记、声明合计 **50**，与新变更任务号集合**双向一致**、无重排（#12）；`openspec validate --all --strict` 8/0（#22） |
| 0.6 `add-m1-core-capabilities` 组 7 转引用 + 三处过期口径 | ✅（措辞偏差见 M-5） | `f085d3e` 逐条指向正确；`7.2/7.6/7.7/7.4` 四处均已改；三处旧口径只剩**显式标注的引用/否定语境**（`失败转人工`=1、`429`=2、`v1.1.0`=1） |
| 0.7 更正 `final-handover.md`「无冲突」结论 | ✅（缺项见 M-6、顺序见 N-1） | `a5c05d3` parents、3 冲突 + 1 静默自动合并、冲突块数 4/1/1、`$ref` 160 处、「16 个已跟踪文件未提交」= 本日仍可见的 8 无关 + 8 相关 —— 与实测逐项吻合 |
| 项目约束：接口/库表唯一可手改源 | ✅ | `openapi.yaml` v1.2.0 是非生成源；`apifox` 未被本批手改（证据：#20/#21 + 331b8b0 时 apifox 与 openapi 的响应码计数逐项相同：`'422'=2 '400'=6 '202'=0 '200'=14`） |
| 项目约束：任务编号沿用不重排 | ✅ | #12 |
| 项目约束：证据可 diff 的 UTF-8 | ✅（一处证据链缺口见 M-3） | evidence 全是文本、无 BOM；门禁末行是汇总行（#15/#23） |
| 项目约束：不 `--amend` / 不 `add -A` 裹入无关改动 / 不 push | ✅ | #13/#14（reflog 无 amend；逐个提交路径集合与预期完全一致；无远端操作痕迹） |
| 项目约束：用户 8 个无关文件不被带走 | ✅ | #13 |
| 项目约束：本批不得有 `src/tests` 新行为改动 | ✅ | #6（`f5c70e1..HEAD` 对 `services/aicore/{src,tests}` 空 diff） |

---

## ③ 质量

- **合并保真是本轮最扎实的一环**：`services/aicore` 跟踪文件 154/154、双向差集 0/0；全仓相对分支 tip **零删除**；`6f1c9a4d2b70` 迁移脚本、`test_ocr_contract.py`、`test_ocr_degrade.py` 三类第 5 组关键产物都在；`f5c70e1..HEAD` 只剩 4 个文档文件。
- **静默自动合并没有产生语义混合**：`openapi.yaml` 无重复键；版本行 1.2.0；`422`（`/aicore/ocr`）、`400`（`/aicore/tasks/{taskId}`）、纠错写入口 `path`（含 `409`）三者共存且与描述自洽；`paths` 10 / operation 11 与 README/er.md/tasks.md 的三处指针**逐项一致**（这是 0.3② 的实质）。
- **三处冲突裁定忠实**：独立复现 4/1/1 块；`git diff 4866f43 HEAD` 的 14 行删除**全部是定点替换**，没有一行目标侧独有内容被丢弃（`86→87` 段仍在、`6.1`/`8.1` 裁定结论无删除、`5.2` 指针已升 v1.2.0）；`5.1~5.8` 取分支侧后没有回退到「未勾选原句」。
- **提交卫生干净**：6 个提交路径集合与声明完全一致；reflog 无 amend/reset；用户 8 文件未被裹入；`git diff --check` 的 208 行 **100%** 落在 `evidence/` 且该目录与分支逐字节相同（R8/R45 的豁免用法正确，不是「关掉闸门」）。
- **R-M4 的事实结论站得住**：16 个 `openapi.yaml` 里只有 `_common` 有 `securitySchemes`（`bearerAuth`），且 `2a9d6dd/1587e5c/4866f43/f5c70e1` 四点全为 0 ⇒ **不是合并丢失**，是设计里那句「补写进 securitySchemes」从未落地。降级的**判断**可接受，**传播**不完整（I-1）。
- **R-M6 的因果链独立成立**：`conftest.py:122-127` 的回落目标就是被 gitignore 的 `services/aicore/.env`（主树无、worktree 有），且 `tests/conftest.py` 在 `f5c70e1` 与 HEAD **逐字节相同** ⇒ 那 1 例红与合并无关。缺的只是**原始红输出**这一份证据（M-3）。
- **扣分点集中在「自述与机械事实的落差」**：本批有 3 处验收/事实句一旦机械复核就为假（评审包 H「报错行数 = 0」实际 208、0.6「零残留」实际 1/2/1、0.5「每条带转承登记行」实际是 9 条组级登记），加上 R-M4 的降级没有回到计划权威文件。这些不会让任何测试变红，但会让**下一个执行者按错前提开工**。

---

## ④ 发现

### Important

**I-1｜R-M4 的「降级」只落在台账，没有落回计划的权威文件；0.4 的同源验收没有任何登记**
- 位置：`openspec/changes/complete-aicore-m1/tasks.md:14`（0.3③ 仍要求「`X-Internal-Token` 在 `securitySchemes`」）、`:15`（0.4 验证仍要求「`securitySchemes` 头名与既有 `design.md` 一致」）、`openspec/changes/complete-aicore-m1/design.md:56`（0.3 复核口径③照旧）、`openspec/changes/complete-aicore-m1/tasks.md:54`（新变更的 `10.3` **没有**前置裁定）对比 `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md:39,44`（R-M4 与「半通过」记录）。
- 证据：`securitySchemes` 在 `services/aicore/docs/openapi.yaml` **不存在**（`components` 只有 `schemas`），16 个服务契约里 15 个都没有，四个历史点也都没有（本轮 #16）。R-M4 的裁定只写进了 `implement-aicore-service/tasks.md:231` —— 而该文件正是本批自己声明「**本文件不再更新其勾选状态**、实现与验收口径以**该变更的 `tasks.md`** 为准」的那一份（`88fad6c` 的 9 条转承登记）。
- 会让什么变红/失效：① `complete-aicore-m1/tasks.md:14` 的 0.3 永远不会满足，机械核对 0.3 的人会得到「未通过」却找不到任何裁定原因；② 第 10 组开工时，`10.3`（唯一必须裁决「内部凭据 scheme 写在哪」的任务，`tasks.md:54`）**没有阻塞前提**，实施者会直接去「与不存在的 securityScheme 对齐」或自造一处声明，制造 `_common` 与 aicore 的两处口径（这正是 R-M4 自己写的「若判错代价」）；③ `design.md:56` 把③列为通过口径，与 `progress.md:39` 的「半通过」自相矛盾。
- 建议：把 R-M4 的结论按与 `implement-aicore-service/tasks.md:231` **同一措辞**回写三处 —— `tasks.md:14`（③ 改为「登记项 + 指向 R-M4」）、`design.md:56`、`tasks.md:54`（补「前置裁定：先改契约再改代码」）；并在 `contract-appendix-crosscheck.md` 末尾补一行「`securitySchemes` 头名核对：无 scheme ⇒ 结论同 R-M4（0.4 后半按登记项处置）」。
- 附：**该降级没有掩盖合并缺口**——本轮已独立证明「四点全 0、非合并丢失」；它掩盖的是**契约缺口本身**（平台无服务端间凭据 scheme）在新计划里的可追溯性。

### Minor

**M-1｜apifox 生成物的 drift 被合并原样带进结果树，且阻塞理由不准确**
- 位置：`services/aicore/docs/openapi.apifox.json`（HEAD）、`openspec/changes/complete-aicore-m1/design.md:143`；登记在 `tasks.md` 的 `15.11`。
- 证据：`node .dsh/regen-apifox.cjs aicore`（dry-run，未写盘）→ `DIFF (len existing=422343 vs regenerated=428137) first diff at offset 4071`，差分处 `"200"` vs `"202"`；脚本化比对确认差异恰为 3 处（`/aicore/ocr` 的 `200→202` 与缺 `422`、`tasks` 缺 `400`）。`design.md:143` 称「apifox 再生成工具缺失/需要外部工具或联网环境」，但该机 **node 可用**、仓内工作树有 `.dsh/regen-apifox.cjs`（`.dsh/` 被 `.gitignore:41` 忽略，故「仓内无脚本」对**已提交**内容是成立的，对**本机**不成立）。
- 会让什么变红/失效：`packages/api-client` 从 apifox 生成的 TS 里 `POST /aicore/ocr` 仍是 `200`、且没有 `422`/`400` 分支 ⇒ 前端按 `200` 判成功。本次不手改是对的，但「无法在本机消除」不成立。
- 建议：`design.md:143` 改为「已提交仓内无脚本；本机 `.dsh/regen-apifox.cjs` 可用 dry-run 复核」，并把 `15.11` 的验收句写明「用该脚本 `--write` 后 `regen` 报 MATCH」。

**M-2｜0.5 的验收句与实际交付形态不符**
- 位置：`openspec/changes/complete-aicore-m1/tasks.md` 0.5「该文件第 6~14 组**每条**带转承登记行」。
- 证据：实际是 **9 条组级**登记行（`git show HEAD:...tasks.md | Select-String '转承登记'` = 9 行）覆盖 50 条任务，其中 41 条**没有**自己的登记行。
- 会让什么变红/失效：按字面机械核对「每条带登记行」会判红，导致 0.5 被误判未完成。
- 建议：改为「第 6~14 组**每组**带一条转承登记行且指向本变更（合计 50 条）」。

**M-3｜R-M6 的「集成段 1 例红」没有归档原始输出**
- 位置：`docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md:69-74`；对照 `evidence/group0-integration.txt`（只有绿的那一次：`68 passed, 1542 deselected`）。
- 证据：`git show HEAD:...group0-integration.txt` 全文仅 2 行，是**修复后**的运行；红运行（`KeyError: 'DSH_IT_MYSQL_PASSWORD'`）只存在于台账叙述里。因果链本身可独立成立（#17 + `git diff --quiet f5c70e1 HEAD -- tests/conftest.py` 退出 0）。
- 会让什么变红/失效：违反「退出码与自述都不是证据，必须落到具体输出行」；后续若有人问「当时到底红了几条」，无人能复核（尤其「只红 1 条」这一句）。
- 建议：把红运行的原样输出（`cmd /c "... > evidence/group0-integration-no-env.txt 2>&1"`）补进 `evidence/`，或在台账把该句降级为「未归档的一次观测，不入证据链」。

**M-4｜评审包 H 节的事实句与实测不符**
- 位置：`docs/superpowers/sdd/2026-09-22-aicore-m1-complete/group0-review-package.md:507`「merge 暂存区 check 报错行数 = 0」。
- 证据：`git diff --check a5c05d3^1 a5c05d3` 实测 **208** 条 `trailing whitespace.`（涉及 7 个文件，域外 0）。豁免的**实质**正确（100% 在 evidence 下、目录与 `f5c70e1` 逐字节相同、退出码 0），但该数字作字面读是假的，且下一行「涉及文件（去重）：」为空与之并列会误导。
- 会让什么变红/失效：按本项目的先例（报告里不可复现的数字被定为 Important 的证据链缺陷），这一句会削弱整个 R8/R45 段的可信度；而它本该是**唯一**能证明「豁免被正确使用」的那一段。
- 建议：改为「报错行数 = **208**（全部 `trailing whitespace.`，100% 落在 `.../2026-09-20-aicore-ocr-k01/evidence/`，域外 0）」。

**M-5｜0.6 的验收句「三处旧口径零残留」机械为假**
- 位置：`openspec/changes/complete-aicore-m1/tasks.md` 0.6 验收句；`git show f085d3e` 的提交信息已自行限定为「承接块内 1 处为显式标注的引用」。
- 证据：`add-m1-core-capabilities/tasks.md` 中 `失败转人工` = **1**、`429` = **2**、`v1.1.0` = **1**（分别在显式标注的承接块、`7.6` 的否定句「不是 429」）。
- 会让什么变红/失效：机械 grep 复核 0.6 会判红。
- 建议：验收句改为「零**未标注**残留（标注形式符合 R55）」，并给出三处的行号。

**M-6｜`final-handover.md` §6 的承接清单漏 3 项**
- 位置：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/final-handover.md:86`「第 3、4、5、6、7、9、10、11、12、14 项由第 15 组逐项处置」。
- 证据：§4 表共 15 项；被点名的 13/15 各自有承接；**1 → 15.1、2 → 15.2、8 → 15.8**（`openspec/changes/complete-aicore-m1/tasks.md` 三行文本与 §4 表逐字对应）却没进这份清单 ⇒ 读者会以为 §4 的 1/2/8 无人认领。
- 建议：改为「第 1、2、3、4、5、6、7、8、9、10、11、12、14 项由第 15 组逐项处置（分别对应 15.1~15.14 中同名项）」。

**M-7｜README 的服务端间接口口径与实况互斥（0.4 的同类混淆未清）**
- 位置：`services/aicore/docs/README.md:101`「前端接口 **11 个**……（path 10 个，`/aicore/habit/summarize` 为服务端间）」。
- 证据：实测 `paths` = 10 且**不含** `/aicore/habit/summarize`（它只在 `x-external-interfaces.endpoints`，与 `/aicore/kitchen/anomalies`、`/aicore/risk/scan` 并列）；同一行末尾自己写「服务端间接口 3 个见文末附录」⇒ 句中括号把非 path 的接口算进了 path。
- 会让什么变红/失效：这正是 0.4 要消灭的那类「契约出处被读成在 `paths` 里」的混淆（0.4 在 `10.1` 已就地改对，README 未同步）；`10.1`/`10.3` 的实现者若以 README 为准会去 `paths` 里找 habit 接口。
- 建议：括号改为「path 10 个，均为前端接口；服务端间 3 个见文末 `x-external-interfaces`（含 `/aicore/habit/summarize`）」。

**M-8｜门禁取证缺「被测树证明」行**
- 位置：`evidence/group0-default.txt`（首行即 pytest 进度点）、`progress.md:9`（「跑门禁前 MUST 先打印 `aicore.__file__` 证明被测树正确」）。
- 证据：取证文件里没有该证明行；自述（progress.md:61「`aicore -> D:\progrom\services\aicore\src\aicore\__init__.py`」）不算证据。**弱旁证成立**：警告里 `rootdir` 指向 `D:\progrom\services\aicore`（主树），而 venv 来自 worktree。
- 会让什么变红/失效：无法从证据文件本身排除「门禁跑在 worktree（分支树）而非合并后的主树」这一可能，而这正是本批最需要证明的一步。
- 建议：把证明行一并写进 `evidence/group0-default.txt` 头部（`python -c "import aicore;print(aicore.__file__)"`）。

### Nit

**N-1｜`final-handover.md` 章节顺序被新节打乱**
- 位置：`:77` 插入 `## 6.`，而 `:93` 才是 `## 5. 未执行的合并步骤` ⇒ 全文读序变成 §4 → §6 → §5。建议把新节移到文件末尾或改号为 §6 放在 §5 之后。

**N-2｜同一文件里 `$ref` 计数两个数字并存**
- 位置：`:87`「`$ref` 全部可解析（**160** 处，0 处不可解析）」vs §4 第 10 项「**43** 处 `$ref` 全部可解析」。实测 160（内部 55 / 跨文件 105）为当前真值；43 应是旧口径。建议注明「43 → 160（口径：含跨文件 `$ref`）」。

**N-3｜评审包自身未入库也未按 base..head 登记**
- 位置：`git status` → `?? docs/superpowers/sdd/2026-09-22-aicore-m1-complete/group0-review-package.md`（同目录的 `progress.md` / `contract-appendix-crosscheck.md` / `evidence/**` 都已入库）。
- 依据：既有纪律（R54 一类）要求可再生产物「只登记 base..head，不重复入库」。当前二者都没做 ⇒ 本组的评审输入可失。建议要么入库，要么在台账登记其 `1587e5c..88fad6c`。

---

## ⑤ 无法从现有材料判定

1. **合并前那次「含未提交改动的 merge-tree 预演」本身**（`final-handover.md:80` 的「16 个已跟踪文件未提交」）已不可复现——原始脏树状态不存在了。但**等价事实**已可复核：用 `4866f43`（0.1 把那 8 个文件落成的提交）与 `f5c70e1` 跑旧式 `merge-tree`，冲突块数与文件分布**逐字等于** 4/1/1，parents 也等于 `4866f43 + f5c70e1`。
2. **「集成段恰好只红 1 条」**：只证到「根因是主树缺被 gitignore 的 `services/aicore/.env`、与合并无关」，未证条数（未跑集成段，也无红运行的原始输出）。参见 M-3。
3. **`Tee-Object` 写 UTF-16LE（R-M8①）**：核对需要写盘，本轮未做。相关**可复核替代**已做：仓内 23 个 evidence `.txt` 全部是文本、无 BOM，`git diff --check` 能逐行报出其中的行尾空白。
4. **`-qq` 吞掉 pytest 汇总行 / `-o addopts=""` 会恢复约 50 条集成用例（R-M8②③）**：前置已逐字核实（`services/aicore/pyproject.toml:107`），但行为验证需要跑 pytest（会写字节码/缓存），本轮未跑。
5. **`0.3⑥ tests/api/test_ocr_contract.py` 全绿、以及默认段/集成段门禁本身**：本轮按派单**未跑测试套件**；只核到取证文件的两段末行自洽（1529+13+68 = 68+1542 = 1610）。
6. **`apifox` 是否曾在更早会话被手工编辑**：本轮只证到「`331b8b0` 落库的那一版与该提交的 `openapi.yaml` 在响应码维度逐项相同（`'422'=2 '400'=6 '202'=0 '200'=14`）⇒ 该版是生成物而非手改」，更早的编辑史不在本批证据范围内。
7. **`1.2.0` 契约下 `x-external-interfaces` 的 `/aicore/kitchen/anomalies` 同时出现在 `paths`**（3 条附录中 1 条与前端 path 重名）是否为刻意设计：两侧（`f5c70e1`/`4866f43`）都如此，本批未改动，故不作为本批发现，仅记为口径背景。
