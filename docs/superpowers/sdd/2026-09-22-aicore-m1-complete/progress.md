# SDD ledger — plan: openspec/changes/complete-aicore-m1/tasks.md

> 变更：`complete-aicore-m1`（schema: spec-driven）｜批次顺序：第 0 组 → 6 → 7 → 8 → 9 → 10 → 11 → 12 → 13 → 14 → 15
> 工作区：第 0 组在 `D:\progrom`（主树，git 机制操作）；合并后新建 worktree `feature/aicore-m1-complete` 承接第 6~15 组
> 起始提交：目标分支 `feature/accountsfunds开发` @ `1587e5c`；待合并分支 `feature/aicore-ocr-k01` @ `f5c70e1`；merge-base `2a9d6dd`
> 规范依据（权威）：`openspec/changes/complete-aicore-m1/specs/ai-core-service/spec.md`（本变更新增 7 条）
> 唯一可手改源：接口 `services/aicore/docs/openapi.yaml`、库表 `services/aicore/docs/er.md`
> 执行口径（用户 2026-09-22 选定）：① 0.1 提交 + 0.2 合并一次做完；② 合并后新建分支 + 新 worktree；③ 按批次推进、每批收口汇报
> 解释器纪律：只能用 worktree 的 `services\aicore\.venv\Scripts\python.exe`；跑门禁前 MUST 先打印 `aicore.__file__` 证明被测树正确

## Rulings（控制者裁定，按时间顺序；每条含「若判错代价」）

- **R-M1**（2026-09-22）：第 0 组按**批次整体评审**，不逐任务派评审子代理。理由：0.1~0.7 全部落在同一组文件（4 个 aicore 文档 + `implement-aicore-service/tasks.md`）与同一段 git 状态上，逐任务评审会产生 7 份高度重叠的 diff。代价：若某单一任务的边界问题被整体 diff 掩盖，只能靠批次评审发现。
- **R-M2**（2026-09-22）：第 0 组的 git 机制（提交、合并、冲突裁定）由**控制者亲自执行**，不派实现者。理由：这些操作受「提交与派单必须串行」约束，且子代理有可能执行 `git add -A` 或触碰用户自己的 8 个未提交改动。代价：控制者上下文被占用，偏离 SDD 默认形态。
- **R-M3**（2026-09-22）：新变更工件（`openspec/changes/complete-aicore-m1/**`）作为**独立提交**落库，与 0.1 的文档/契约/日志提交分开。理由：0.1 的验证要求「这 12 个路径为空」，混提交会让该验证失去分辨力。代价：多一个提交。

## 前置冲突扫描（dispatch Task 1 之前 MUST 完成）

（待填：跨任务共享文件/接口表 + 每个任务自洽性表）

## 进度

- 2026-09-22：台账建立。起始三提交已固定：主树 `1587e5c`（目标分支）、worktree `f5c70e1`（待合并分支）、merge-base `2a9d6dd`。
- 2026-09-22：环境事实已核——主树**无** `services/aicore/.venv`（仅有 `.probe-venv`）；worktree 有 `.venv`；分支新增文件与主树 326 个未跟踪文件**零交集**（merge 不会被未跟踪文件挡）。

## 第 0 组执行记录

### 0.1（完成）2026-09-22
- 提交 `331b8b0`：12 个路径（8 个已跟踪 + 4 个未跟踪日志），`12 files changed, +6478 −1355`。
- 提交 `4866f43`：`openspec/changes/complete-aicore-m1/**` 5 个工件（`+423`）。
- 验收：`git status --porcelain --untracked-files=all` 对这 12 个路径为空（实测 **0**）✓；另 8 个无关改动未被提交 ✓。
- 两次提交均过 `git diff --cached --check` 硬闸 + 「暂存数 = 预期数」断言（12 / 5），未用 `git add -A`，未 `--amend`。

### 0.3 契约基线逐项复核（在合并结果上，2026-09-22）
| 项 | 结果 | 证据 |
|---|---|---|
| ① `paths` 含 3 个 M1 前端接口 | ✅ | `/aicore/ocr`、`/aicore/tasks/{taskId}`、`/aicore/ocr/tasks/{taskId}/corrections` 全部在 |
| ② 版本一致 | ✅ | `info.version = 1.2.0`；`README.md`/`tasks.md`/`er.md` 三处指针同步改写 |
| ③ `x-external-interfaces` 含 habitual + `X-Internal-Token` 在 `securitySchemes` | ⚠️ **半通过** | 附录含 `/aicore/habit/summarize` ✅；`securitySchemes` **不存在** ⇒ 见 **R-M4**（降为登记项） |
| ④ 两档声明都在 | ✅ | `POST /aicore/ocr` responses = `202,400,401,403,422,429,500,502,504`；`GET /aicore/tasks/{taskId}` = `200,400,401,403,404,429,500` |
| ⑤ `$ref` 全可解析 | ✅ | `$ref` 共 160 处（内部 55 / 跨文件 105），内部不可解析 **0**，跨文件 `_common/openapi.yaml` file_exists 与 pointer 全 True |
| 契约规模 | — | `paths` **10** / operation **11**（`/aicore/vision/reviews` 有 2 个 operation） |

### R-M4 —— 0.3 第③项按「现状」处置，不按「断言」处置
`X-Internal-Token` **不在** `services/aicore/docs/openapi.yaml`：`securitySchemes` 在本仓 **15 个服务的 openapi.yaml 中全为 0**，merge-base `2a9d6dd` / 目标 `1587e5c` / 分支 `f5c70e1` 三处也全为 0 ⇒ **合并没有丢任何东西**，是设计里「补写进 `securitySchemes`」这句定档**从未落地**。旁证：`services/_common/openapi.yaml:14` 只有 `bearerAuth`（终端 JWT），无服务端间凭据 scheme；头名目前只活在 `services/aicore/.env.example`（1 处）与 `x-external-interfaces` 的描述文字里。
**处置**：0.3 的③从「验收项」降为「登记项」（其余 4 项实测通过）；「补内部凭据的安全声明」列为 `10.3` 的**前置裁定**（按「先改契约再改代码」）。
**若判错代价**：若平台本意是在 `_common/openapi.yaml` 统一新增 scheme，则 aicore 单侧补声明会造成两处口径——故 `10.3` 开工前 MUST 先核对网关侧与 `_common` 的约定。

### R-M5 —— `tasks.md` 合并冲突的逐块裁定（2026-09-22）
| 块 | 位置 | 裁定 | 理由 |
|---|---|---|---|
| 1 | 头部「规范依据」行 | **并集**：`openapi.yaml` v1.2.0（HEAD 侧）+ `er.md` v1.5（分支侧）+ 保留 HEAD 的「任务数变更 86→87」段 | 两个指针各指向合并后真值；任务数段是 09-20 的清单维护事实，分支侧没有 |
| 2 | `5.2`~`5.8` | **分支侧**（`- [x]` + 交付/评审登记块），随后把 `5.2` 的 `v1.1.0` 改 `v1.2.0` | 分支侧含第 5 组全部交付与评审留痕；HEAD 侧只是未勾选的原句 |
| 3 | `6.1` 登记 | **HEAD 侧**（裁定结论：契约已补纠错写入口 v1.2.0） | 分支侧仍是「缺口登记（待裁定）」，已被 09-20 裁定取代 |
| 4 | `8.1` 登记 | **HEAD 侧**（裁定结论：与 `6.1` **不同源**，M1 交付守门 + 断言） | 分支侧写「与 6.1 同源」正是 HEAD 明确纠正的错误 |
**若判错代价**：任务清单勾选状态或裁定口径回退，第 6~14 组的实现前提被污染。

### 0.2 合并（进行中）
- `git merge --no-commit --no-ff feature/aicore-ocr-k01` → 3 文件冲突（`tasks.md` **4** 块 / `README.md` **1** 块 / `er.md` **1** 块），`openapi.yaml` **静默自动合并**；合计 **143** 个文件变更。
- 消解方式：CRLF 容忍正则 + 逐块裁定（R-M5）；残留标记实测 **0**；`er.md` / `README.md` 取分支侧后定点改写版本指针（`er.md` 依据文档 `openapi.yaml` v1.1.0→v1.2.0 并回填 09-20「文档同步」段；`README.md` 前端接口 10→**11 个**、path 9→**10**、对齐版本 v1.1.0→v1.2.0）。
- 门禁前置：解释器证明 `aicore -> D:\progrom\services\aicore\src\aicore\__init__.py`（**合并后的主树**，非 worktree）✓。
- **踩坑记（写入台账备查）**：工作副本是 **CRLF**（该文件 284 个 `\r`），首版冲突消解正则用 `^=======\n` ⇒ **0 命中**；脚本按守卫**拒绝写入**，未污染工作树。改为 `\r?\n` 后 4/1/1 块全部命中并消解。

### 合并保真证明（0.2 的关键验收，2026-09-22）
- 合并后 `services/aicore` 跟踪文件 **154** = 分支 `f5c70e1` 的 **154**；双向差集 **0/0**（`git ls-files` vs `git ls-tree`）。
- `git diff --stat f5c70e1 -- services/aicore` 只剩 **4 个文件**：`docs/README.md`(4) / `docs/er.md`(7) 是我按 R-M5 的定点改写，`docs/openapi.yaml`(171) / `docs/openapi.apifox.json`(6528) 是目标侧（v1.2.0 纠错写入口 + apifox 产物）单边变更——**分支独有内容零丢失**。
- 第 5 组关键产物在合并结果中确认存在：`tests/api/test_ocr_contract.py`、`tests/api/test_ocr_degrade.py`、`deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py`。

### R-M6 —— 集成段 1 例红是**环境**，不是合并引入（A/B 已证）
- 现象：主树集成段 `tests/integration/test_submit_mysql.py::test_primary_read_has_no_replica_to_compare_against` → `KeyError: 'DSH_IT_MYSQL_PASSWORD'`（`<frozen os>:709`）。
- 根因：`tests/conftest.py:122-127` 的回落链是「显式 `DSH_IT_MYSQL_PASSWORD` → 读 `services/aicore/.env` 的 `AICORE_MYSQL_PASSWORD`」，而该 `.env`（776 B，14 键）**只存在于 worktree**、被 gitignore、merge 不携带也不应携带 ⇒ 主树无口令来源。
- A/B 对照：同一用例在 worktree 用同一解释器 **通过**（`.` 100%），主树 **红** ⇒ 与合并代码无关。
- 处置：跑主树集成段时**从 worktree `.env` 取值注入环境变量**（不回显内容、不复制凭据文件），实测注入 15 字符后集成段 **68/68 通过**。落点：本台账 + 后续批次开工前须注入同一变量（`10.3`/`13.x` 的集成取证同样依赖）。
- **若判错代价**：若后续误以为主树可直接跑集成段，会重复踩同一次 `KeyError`；已在台账写明注入方式。
- **红运行原始输出已归档**：`evidence/group0-integration-no-env.txt`（不注入 `DSH_IT_MYSQL_PASSWORD` 跑该单条用例的原样重定向，末行 `1 failed, 2 warnings in 0.71s`，`KeyError: 'DSH_IT_MYSQL_PASSWORD'` 落在 `tests\conftest.py:847`）⇒ 自此可复核的是「**该单条用例在无口令下必红**」这一条（同一解释器、主树、无环境变量）；「集成段**整段恰好只红 1 条**」**未归档、不入证据链**（本条证据只覆盖单条运行，`1 failed` 不能推出整段红数）。

### R-M7 —— `[System.IO.File]::*` 不随 `Set-Location`（踩坑记）
.NET 文件 API 用进程的 `CurrentDirectory`，**不认 PowerShell 的 location**：`Set-Location D:\progrom\services\aicore` 后用相对路径 `[System.IO.File]::ReadAllLines('tests/...')` 会去 `D:\progrom\tests\...` 找。**处置**：台账/脚本/探针给 `.NET` 文件 API 一律传**绝对路径**。

### R-M8 —— 取证命令的两条硬约束（踩坑记）
① PS 5.1 的 `Tee-Object` 写的是 **UTF-16LE**，与「证据 MUST 可 diff 的 UTF-8」冲突（已就地转码为 UTF-8 无 BOM）；
② 原生命令经 `2>&1 |` 管道时**最后一行会被丢**——两次捕获都丢了 pytest 的汇总行（`N passed, ...`），而历史取证文件 `evidence/task9-default.txt` 末行正是该汇总行。
**处置**：门禁取证一律走 `cmd /c "<py> -m pytest ... > <file> 2>&1"` 原样重定向，并**复核末行是汇总行**（不是"— Docs:"那句）。

### R-M9 —— fix-round1（2026-09-22）的空白硬闸：7 行按 R45 豁免并登记（不关闸门）
- 事实：`git diff --cached --check`（fix-round1 暂存区）退出码 **2**，报错行 **7**，**全部**落在
  `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt`（第 7/9/12/17/19/29/33 行，均为 `+` 后 4 空格的 pytest 代码摘录行尾）。
- 处置：**逐字保留**（R45：逐字归档的输出不改写），按 R45 的用法登记为豁免——**本条口径仅指提交 `97846b7` 的暂存区检查**（`git diff --cached --check`，暂存区 = 该提交内容）：该次报错行 **7/7** 全在该 evidence 文件内、域外 **0**。**轮级区间**（`88fad6c..10cfb2c`）的分布不适用本条，见 `re-review-fix-round1.md` 的 **NB-1** 与本台账 **R-M10** 的整改。
- 自证：本证据文件自身的行尾空白已去（否则证据会被自己的硬闸判红）；`m4-diff-check-208.txt` 同理（内容逐字、行尾空白已去，文件内已注明）。
- **若判错代价**：若把该 7 行打磨成无行尾空白，则 M-3 的「原样重定向」证据变成二次加工件，反而失去可复核性。

### R-M8 补 —— 被测树证明（fix-round1 / M-8）
本约束的「跑门禁前先证明被测树」此前只有自述、没有取证行。现补落 `evidence/group0-interpreter-proof.txt`（解释器绝对路径 + `-c "import aicore;print(aicore.__file__)"` 真实回显 + 该次 `PYTHONPATH`），并在 `evidence/group0-default.txt` **顶部加 2 行显式标注**（标注不在原始 pytest 捕获内容之内，标注行以 `#` 开头并声明「以下为原始 pytest 捕获输出」）；`group0-integration.txt` 与 `group0-integration-no-env.txt` 同一解释器、同一主树。

### 0.6（完成）2026-09-22
`openspec/changes/add-m1-core-capabilities/tasks.md`：在组 7 标题后插入**承接与口径更正**块（含 `7.1`~`7.7` 逐条指向 `complete-aicore-m1` 的任务号），并就地把三处过期口径改掉（`7.2`「失败转人工」→ `FAILED`+`4003`；`7.6`「429」→ 业务码 `2004`；`7.7` 契约 `v1.1.0`→`v1.2.0` 且注明在 `x-external-interfaces` 附录），另把 `7.4` 的 `er.md` 指针 v1.2→v1.5。复核：三处旧口径残留 **0**（`失败转人工` 剩 1 处是承接块里**显式标注的引用**，符合「引用被删原文须标注」）。

### R-M10 —— 轮级空白硬闸的豁免前提（fix-round2 / NB-1 整改，2026-09-22）
- **纪律**：`git diff --check <区间>`（轮级）的豁免前提是**命中行 100% 落在 `evidence/` 下**。`evidence/` 之外的任何文件（含本台账与 `fix-round1-report.md`）**MUST NOT** 复制带行尾空白的逐字输出——只能**引用**证据文件（如 `evidence/fix-round1-gate1-cached-check.txt`）或给出不含行尾空白的行号清单。
- **本次违反与整改**：fix-round1 的报告在 §④ 复制了闸①输出的 7 个内容行（`+` 后 4 空格 / `+tests\...:427: `），使区间 `88fad6c..10cfb2c` 的 14 个命中行里 **7 行（50%）落在 `evidence/` 之外**（复审 `re-review-fix-round1.md` 的 **NB-1**）。fix-round2 已把该块改为「行号清单 + 指向唯一逐字归档」，并收窄 R-M9 第 2 条的「域外 0」口径（只指 `97846b7` 的暂存区检查）。
- **同源收窄**：R-M6 的「集成段恰好只红 1 条…自此可复核」已收窄为「该**单条**用例在无口令下必红；整段红数未归档、不入证据链」（复审 M-3 的 PARTIAL 判定）。
- **若判错代价**：若把「域外 0」继续按轮级读，则下一次同类修复会重复引入域外命中，豁免纪律形同失效。

---

## 停止点（2026-09-22，用户指示「停止当前所有任务」）

- **分支 / HEAD**：`feature/accountsfunds开发` @ **`c97febf`**；工作树干净——只剩**用户自己的 8 个无关改动**（`.githooks/**`、`AGENT_MEMORY.md`、`docs/agent-sdlc-standard/**`）。**未 push**。
- **第 0 组**：任务 `0.1`~`0.7` **全部完成并入库**（含合并提交 `a5c05d3`，共 10 个提交）。
- **批次评审（R-M1）已跑完**：`review-group0.md` → 规格符合 **❌** / 质量 **`Changes requested`**，**0 Critical / 1 Important / 8 Minor / 3 Nit**（`I-1` = R-M4 的降级未回写到计划权威文件；另含 M-1 apifox 本机可再生、M-4 评审包事实句、M-5 0.6 措辞等）。
- **修复循环状态（重要）**：
  - **round1 已执行并复审完毕**：`fix-round1-report.md`；复审 `re-review-fix-round1.md` → **11 ADDRESSED / 0 NOT ADDRESSED / 1 PARTIAL（M-3）+ 2 条新破坏**（`NB-1` 空白闸域外 7 行、`NB-2` 自述 HEAD/路径数不符），质量 `Changes requested`。
  - **round2 已执行**（`3688fdb` → `c2769f6` → `c97febf`，域外命中 **0**、`openspec validate` 8/0、`evidence/*.txt` 内容未动），**但其限定范围复审被用户中止、未产出判定**（`re-review-fix-round2.md` **不存在**）。
  - ⇒ **恢复后的第一件事**：重派 round2 的限定范围复审（区间 `10cfb2c..c97febf`；硬验收 = `git diff --check 88fad6c..HEAD` 的命中行 **100% 在 `evidence/` 下、域外为 0**，且 `evidence/*.txt` 未被改动）。
- **未入库的产出（2 个，均在 `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/`）**：`re-review-fix-round1.md`（round1 复审报告）、`fix-round1-review-package.md`（round1 复审输入包）。收尾（N-3 同类要求）应把二者连同 round2 复审报告一并入库。
- **未做的事**：新 worktree `feature/aicore-m1-complete` **未创建**；第 6~15 组（第 6~14 组 **50** 条 + 第 15 组遗留 **16** 条）**一条未开工**。
- **建议的恢复顺序（勿跳步）**：
  1. 重派 round2 限定范围复审；
  2. 若 `Approved*` → 入库上述未跟踪产出 + round2 复审报告 → 销第 0 组（台账补 R-M10 完成行与「第 0 组 7/7」）；
  3. 从 `c97febf` 建 worktree `feature/aicore-m1-complete`（**MUST NOT 删** `.worktrees/aicore-architecture`，那里有本仓唯一的 `.venv`）；
  4. 开第 6 组：开工前先读 `services/aicore/docs/openapi.yaml` 的 `POST /aicore/ocr/tasks/{taskId}/corrections` 与 `er.md` §7.3，**契约/库表先改文档再改代码**；单任务 TDD（先红后绿）+ 独立评审 + 台账。
- **环境必知（复跑门禁用）**：解释器 = `D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`；主树**无** `services/aicore/.env`（集成段需从 worktree `.env` 注入 `DSH_IT_MYSQL_PASSWORD`，**不回显、不复制凭据文件**）；`PYTHONPATH` 指向主树 `services\aicore\src`，并**先打印 `aicore.__file__` 证明被测树**；门禁取证走 `cmd /c "... > file 2>&1"`（别用 `Tee-Object`，别再叠加 `-q`）。

---

## 第 0 组收口（2026-09-22）

- **评审链**：批次评审 `review-group0.md`（规格 ❌ / `Changes requested`，0 Critical / 1 Important / 8 Minor / 3 Nit）→ 修复轮 1（`97846b7` + `76e7613` + 报告 `8570cc8` / `10cfb2c`）→ 限定复审 `re-review-fix-round1.md`（11 ADDRESSED / 0 NOT ADDRESSED / 1 PARTIAL + 新破坏 `NB-1` / `NB-2`，`Changes requested`）→ 修复轮 2（`3688fdb` / `c2769f6` / `c97febf`）→ 限定复审 `re-review-fix-round2.md`（**12 ADDRESSED / 0 NOT ADDRESSED / 0 PARTIAL**，**域外空白命中 0**，质量 **`Approved with Minor`**）。
- **第 0 组：7/7 完成**（`0.1`~`0.7`）；HEAD = `c97febf`；工作树干净（只剩用户自己的 8 个无关改动）。
- **R-M11（唯一残留 Minor 的处置）**：复审残留 `NB-R2-1`——`fix-round1-report.md:4` / `:101` / `:175` 把 HEAD 相对命令冻结成会失效的字面值——**不开第 3 轮**，按复审者建议**并入本次收口提交**修掉（3 行文档，不改任何验收项，零功能 / 零证据风险）。**若判错代价**：这三行会与后续 HEAD 不一致——已改为固定区间 `88fad6c..10cfb2c`，并注明「截至 `c97febf` 为 17 个路径」。
- **同批入库的未跟踪产出**：`re-review-fix-round1.md`、`re-review-fix-round2.md`、`fix-round1-review-package.md`。后者是**生成物**（diff 拼装包，可再生产物），入库时**去掉 14 行行尾空白**并在此逐字声明——与 `fix-round1-gate1-cached-check.txt` 的处置同一先例；它不是逐字证据。
- **「停止点」节的状态**：该节记录的是停止当时的现场，其中「round2 复审未产出判定」**已被本节取代**（round2 复审于恢复后完成并给 `Approved with Minor`）；停止点的其余内容（环境必知、恢复顺序）仍然有效。
- **下一步**：从 `c97febf` 建 worktree `feature/aicore-m1-complete`，开第 6 组；`6.1` 的两处前置裁定（`corrected_by` 取值来源、`Idempotency-Key` 的载体）按 2026-09-22 的契约 / 库表研读结论落到工单。
