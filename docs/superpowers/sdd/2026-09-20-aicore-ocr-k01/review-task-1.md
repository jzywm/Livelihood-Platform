# Task 1 独立评审：`ai_task.input_json`（Q1-A）

> 评审对象：分支 `feature/aicore-ocr-k01`，范围 **`580e340..f732fea`**（`f732fea708b90395668150afd913fb73fdf94a5d`，13 files / +788 −47）。
> 输入：`task-1-brief.md`（工单）、`task-1-report.md`（实现者报告，`DONE_WITH_CONCERNS`）、`review-580e340..f732fea.md`（提交列表 + stat + diff -U10，1726 行）。
> 评审方式：**只读**。除本文件外未改动任何被评审文件；未派发子代理；未提交、未 push、未 `git add`。
> 取证时工作区 `HEAD` 已被控制者推进到 `afca139`（台账提交），故本文所有行号/内容均以 **`f732fea`**（必要时以工作区当前文件，二在该提交中未被改动）为准。

---

## 0. 结论

| 项 | 结论 |
|---|---|
| **Spec 合规** | ✅ 通过（7 个 Step、文件清单、三源一致、4 处文档同步、红用例与验收句均满足；无缺失） |
| **任务质量** | **需修复**（1 条 Important：一条自证是恒真的假绿；其余为 Minor） |
| Critical | **0 条** |

一句话：**实现本身是对的、可上生产**（分层、幂等、三源、红线、迁移路径都经得起读代码）；扣分点集中在"一条被当作判别力证据交付的用例其实是同义反复"，以及若干顺手改动/文档滞后。

---

## 1. 对照工单的合规性

### 1.1 七个 Step

| Step | 工单要求 | 实测 | 判定 |
|---|---|---|---|
| 1 | 写红用例（受理后库里能看到载荷） | `tests/api/test_ocr_submit.py:444` `test_submitted_payload_is_persisted_so_the_handler_can_read_it`，断三键逐字 + 键集合恰为契约三键 | ✅（按现场事实改写夹具，已登记，见 §1.4） |
| 2 | 跑它，确认以"没有这一列"为红因 | 报告 §3.2：`sqlalchemy.exc.NoSuchColumnError: ... 'input_json'`；并如实登记两次"错误的红因"（`no such table: ai_task`、`physical_table` 导入路径）并修掉 | ✅ 红因正确 |
| 3 | 实现（models → DDL → er.md → submit → api） | `models.py:107`、`10_ai_task.template.sql:25`、`er.md:9/326/472`、`submit.py:162/214/232/326`、`api/ocr.py:198/213/262/272/290/310` | ✅ |
| 4 | 跑绿 + 三源比对 | 报告 §3.4：`289 passed`（含 `test_ddl_matches_er.py` + `test_schema_consistency.py` + `test_models.py`）；并登记了"补完模型期望值后先红一次"的真实过程 | ✅ |
| 5 | 迁移（给**已存在**的 `ai_task_YYYYMM` 幂等加列，`down_revision` = 基线） | `deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py`（`down_revision = "2523574bd75d"`，先查 `information_schema` 后 `add_column`，无任何 `drop_*`）；集成 6 passed | ✅（筛选判据的真库覆盖见 §2.B） |
| 6 | 文档同步 4 处 | README §5（`docs/README.md:88`）、PDD §11.1 图清单行（`产品设计文档.md:1854`）、PDD §11.1 引言（`:1844`，**保持**口径，见 §2.E）、PDD 版本历史当日行（`:43` v1.20 / 2026-09-20 / 🟡 待评审） | ✅ |
| 7 | commit | `f732fea`，subject 与工单逐字一致；`.githooks` 在本沙箱物理不可执行（**我已独立复现**，见 §1.5） | ✅ |

### 1.2 文件清单

- **改到**：`repository/models.py`、`deploy/sql/ddl/10_ai_task.template.sql`、`docs/er.md`、`docs/README.md`、`api/ocr.py`、`service/task/submit.py`、新建迁移、`tests/api/test_ocr_submit.py`、`tests/unit/test_models.py`、`tests/integration/test_submit_mysql.py`、`docs/design/产品设计文档.md` → 与工单 Files 行一致。
- **工单要求"确认"而非"改"**：`service/task/query.py` **未改**（`MUST NOT` 让 `input_json` 进对外快照），改用例正面钉住 → 见 §1.3、§2.D。
- **工单列了但本次无需改**：`tests/repository/test_ddl_matches_er.py`（它在 Step 4 里是被**运行**的对象；`er.md` ↔ DDL 两边同增一列，用例本身不需要改，实测绿）。
- **多做（工单文件清单外）**：`tests/api/test_task_poll.py` +96 行。判定见 §2.D：**必要且位置正确**，但属交付面扩展，建议由控制者登记。

### 1.3 三源一致 + 红线 + 分层

- **三源逐字**（工单 §"列定义（三源必须逐字一致）"）：
  - `services/aicore/deploy/sql/ddl/10_ai_task.template.sql:25`：`` `input_json`     json         NULL     DEFAULT NULL     COMMENT '提交入参载荷：{imageKey, docType, scene}；不含图像内容', `` —— 与工单**逐字**一致。
  - `src/aicore/repository/models.py:107`：`input_json: Mapped[dict[str, Any] | None] = mapped_column(JSON(), nullable=True)` —— 逐字一致。
  - `docs/er.md:326`：`| input_json | JSON | YES | — | NULL | **提交入参载荷（v1.4 增）**：…` —— 逐字一致；`er.md:472` §7.1 条目、`er.md:9` 版本行 v1.3→v1.4 均按工单文字落地。
  - 三方向由 `tests/repository/test_ddl_matches_er.py:418`（er ↔ DDL，走共享层 `schema.diff`）与 `tests/repository/test_schema_consistency.py`（含方向③ 模型 ↔ DDL）守住；`schema.diff` 覆盖列集合/**列顺序**/类型/可空/枚举（`repository/schema.py:516-561`，顺序分支在 `:539`）。
- **`MUST NOT` 项**：
  - 只加**一列**：三个源各 +1 行，迁移只 `add_column` 一列，**无新增索引/表**（模板 hunk 仅 1 行 `+`）。
  - **未改契约形状**：`openapi.yaml` 不在 13 个文件内；`TaskResult` 未动（`tests/api/test_task_poll.py:500-512` 现读 openapi 钉住）。
  - **`imageKey` 未进日志**：本提交未新增任何日志语句；`submit.py` 的两处日志（`:348`、`:387`）只打 `task_id`/`account_id`/分片月。
  - **`input_json` 未进对外快照**：`query.py` 的 `TaskSnapshot` 仍是原 7 字段（`service/task/query.py:62-93`），`snapshot_of` 不读该列。
- **分层**：`api/ocr.py` 的 import 只有 `aicore.api.*` / `aicore.core.*` / `aicore.service.*`（无 repository/provider）；本提交未新增任何 provider import。报告的门禁 `lint-imports → 4 kept, 0 broken` 与代码一致。
- **R5**：本任务未触碰"分片月取值"路径（`query.py` 未改；迁移的月份来自 `information_schema`，不是 `task_id`；新用例也用显式 `physical_table("ai_task", "202607")`）。无冲突。
- **合规红线**：`imageKey`/载荷未进任何响应或日志正文；本组"AI 只标记不决策"未受影响（本任务不改判定路径）。

### 1.4 工单片段与现场不符之处（实现者的偏离）

报告 §5.1 登记 8 条偏离，我逐条核对后**全部成立且改法合理**：

1. `sandbox` 夹具不存在 → 用 `sandbox_engine` + `physical_table`（`repository.base`）：现场事实。
2. 需要一个**物理表名**的 `select`（沙盒只有 `ai_task_202607`）：`test_ocr_submit.py` 用 `AiTask.__table__.to_metadata(MetaData(), name=physical_table("ai_task", "202607"))`——比"直接 `select(AiTask)`"更贴合"处理器也走 ORM"这件事，且不碰生产接口。
3. 非法 `scene` 分支改用**新的显式幂等键**（`test_ocr_submit.py:436`）：把"行数不变"从"幂等命中"里救出来，是**收紧**而非放松。
4. 用例 `test_scene_is_validated_but_never_persisted` 的**名字与口径已被本变更作废**，改名 `…_persisted_inside_the_payload`：旧断言 `"scene" not in row` **保留**（仍成立：没有 scene 独立列），另加载荷取值断言。
5. `test_none_idem_key_conflict_is_not_absorbed` 补 `scene=None`：签名新增显式形参，必须补。
6. `tests/api/test_task_poll.py` 的新守备：见 §2.D。

### 1.5 提交门（`--no-verify` 的正当性，已独立复核）

- 报告称 `.githooks/*` 在本沙箱物理不可执行（`sh.exe: couldn't create signal pipe, Win32 error 5`）。**我独立复现了这一点**：`D:\Program Files\Git\usr\bin\sh.exe -c 'echo sh-works'` → `fatal error - couldn't create signal pipe, Win32 error 5`，退出码 `-1073741502`。且控制者台账（`progress.md:145-151` R8）已把 `git commit --no-verify -F` 定为本沙箱的**既定命令形态** → 不是实现者违规。
- 门的**结果**我独立复核通过（对**已提交 diff**，不依赖实现者自述）：
  - `git diff --check 580e340..f732fea` → 退出码 **0**（无行尾空白/文件末多余空行）；
  - 788 行新增中：无合并冲突标记、无 `BEGIN … PRIVATE KEY`、无 `AKIA/ASIA[0-9A-Z]{16}`、无高置信硬编码凭据（`password|secret|api_key|access_token|client_secret …=…{8,}`）；
  - 无 >1MB 文件（最大 `docs/design/产品设计文档.md` = 201830 B）；13 个文件里无 `.env`。
  - 与 `.githooks/pre-commit` 的 6 项物理门（`:19-70`）逐项对应，无遗漏（实现者的 5 项清单把"冲突标记"并入了第 1 项）。

---

## 2. 重点判定 A~F

### A. 既有守备改口径是否让保护变弱 → **未变弱**（结论：不构成降级，无需修复轮）

先纠正一个前提：`test_migration.py` 里那条"临时产物泄漏进 `versions/`"的断言**没有被去掉，而是被改写**了。

- **改前**（`580e340`）：`test_versions_dir_has_exactly_one_baseline_revision` 里 `assert len(files) == 1`（`tests/repository/test_migration.py` 旧 `:1`），以及 `test_autogenerate_converges_on_upgraded_db` 里 `assert len(sorted(VERSIONS_DIR.glob("*.py"))) == 1, "临时产物泄漏进了 versions/"`。
- **改后**（`f732fea`）：
  - `test_migration.py:171` `test_versions_dir_is_a_linear_chain_with_exactly_one_root`：revision 唯一（`:193`）、链解析自检（`:905` `previous in chain`，拼错的 id / 指向不存在的版本立即红）、根版本**恰好等于** `BASELINE_REVISION`（`:201-204`，常量在 `:84`）、文件数与 revision 数相符（`:205`）。
  - `test_migration.py:208` `test_every_revision_is_reachable_from_the_root`：无分叉（`:214`）、无环（`:221`）、**从根可达每一个版本**（`:225-227`，"永远不会被执行"的孤儿版本会被点名）。
  - `test_migration.py:871` `_baseline_path()`：`assert len(matches) == 1`（`*_baseline_*.py` 恰好一个）。
  - `test_migration.py:571-575`（`test_autogenerate_converges_on_upgraded_db` 内，`@pytest.mark.integration` 于 `:540`）：`delivery == sorted([_baseline_path().name, ADD_INPUT_JSON_MIGRATION.name])`。

**"新增一条迁移会不会 unnoticed"——由谁守、能不能判红：**

| 形态 | 判红者 | 证据 |
|---|---|---|
| 新迁移 `down_revision` 拼错/指向不存在 | `_revision_chain` 自检 | `test_migration.py:905` |
| 新迁移没接在链上（孤儿）、分叉、成环 | `test_every_revision_is_reachable_from_the_root` | `:214 / :221 / :225` |
| 多出一个"根"版本（`down_revision=None`） | `roots == [BASELINE_REVISION]` | `:201-204` |
| 基线被改名（生产 `alembic_version` 对不上） | 显式常量 + 文件名 | `:197-200`、`:871` |
| 交付目录里出现**计划外**文件/少一个迁移 | 交付清单**等式**（不是"至少两条"） | `:572-575` |

最后一条是**比旧断言更强**的：旧的 `len == 1` 只能表达"恰好一条"，新的表达式把**两个文件的文件名**都钉住了（多一个 `.py`、少一个、改名都红），"临时产物泄漏"的语义被完整接管且更精确。它与旧断言**同在集成段**（旧的那条原本也在同一个 `@pytest.mark.integration` 用例里），所以段覆盖没有变化。`probe_tmp`（`:449-470`）仍然把整份迁移目录复制到 `versions/` **之外**再 autogenerate（`:555-560`）。

**唯一如实登记的差别**（不构成降级，但应让控制者知道）：默认段（`-m "not integration"`）现在**不再**表达"迁移只有一条"这个不变量——这正是本任务必须放弃的旧口径（它把"恰好一条基线迁移"钉成了不变量，而 Step 5 要求新增一条迁移）。一条**正确接链**的新迁移在默认段不会被"发现"，只会在集成段被交付清单等式发现。这是"允许新增迁移"的必然代价，且发现能力仍在（换个段而已）。

### B. 迁移的 `information_schema` 探测（读代码判定）

代码：`deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py:189-241`（`_user_tables` / `_has_input_json` / `upgrade` / `downgrade`）。

1. **表名筛选会不会误伤/漏掉？不会。** 两级判据：SQL 侧 `LIKE 'ai_task%'`（`:174-178`，用**绑定参数** `:prefix`，非字符串拼接）+ Python 侧 `startswith("ai_task_")` **且** 后缀 `isdigit()` **且** 长度**恰好 6**（`:197-203`）。逐例核对：`ai_task_202607` ✓ 纳入；`ocr_result_202607` ✗（LIKE 前缀就不匹配，工单点名的误伤面不存在）；`ai_task`（无下划线，虽被 LIKE 命中）✗（`startswith("ai_task_")` 为假）；`ai_taskx202607` / `ai_task_notes` ✗；`ai_task_2026071`（7 位）✗；`ai_task_202607_bak` ✗。**漏掉**方面：`ai_task_YYYYMM` 的月份是 6 位数字，无其它合法形态，故不漏。
2. **零个已有月表安全。** `month_tables == []` ⇒ `upgrade()` 是纯 no-op（`:224-231`），既**不报错**也**不顺手建表**（建表职责在 `sharding.ensure_month_tables`，docstring `:217-219` 已写明）；新月份表由 `-x shard_month=` 钩子在 `upgrade` **之后**建（`env.py:312-316`），此时模板已含该列 ⇒ 天然带列。
3. **重复执行幂等。** 逐表"先查后加"（`:226-227`）；`ADD COLUMN` 无 `IF NOT EXISTS`，这一条是唯一可行做法。真库侧由 `test_migration.py:580` 覆盖，且它把 `alembic_version` **钉回基线**再跑第二遍（`:644-652`）——不是"head 已到位所以空跑"的假绿。
4. **SQL 注入面：无可用面。** 三处拼接逐一看：① `_FIND_MONTH_TABLES` / `_HAS_COLUMN` 全用 `sa.text` + 绑定参数（`:174-186`、`:196`、`:208-210`）；② `op.add_column(table, …)` 的表名是 Python 层已筛成 `ai_task_[0-9]{6}` 的**标识符**，且 SQLAlchemy 会加反引号 `:222-223` 有注释、`sharding` 的物理名同源；③ 迁移里唯一"值拼接"的地方在**测试**里（`test_migration.py:612/621/649`，表名/常量均非用户输入）。
5. **`downgrade()` no-op 可接受。** `env.py:136-151` `reject_unflagged_downgrade()` 逐字：`if _command_name() != "downgrade": return`（`:143-144`）→ `if x_arguments().get(X_ALLOW_DOWNGRADE) == "1": return`（`:145-146`）→ 否则 `raise util.CommandError("downgrade 默认被拒绝：spec §2.3 / er.md §5.6 …")`（`:147-151`）；由 `run_migrations_offline/online` 在开跑前调用（`:273`、`:295`）。即**默认路径上 `downgrade()` 根本不会被调用**，本迁移只留函数与可读理由（`:234-241`），且 `test_migration.py:354` 要求函数存在（防纸面能力）。
   **Minor 提示（已在 R10 登记，不要求本任务修）**：走演练通道 `-x allow_downgrade=1` 时 `downgrade base` 会**把 `alembic_version` 回退而列仍在**（结构/版本表短时漂移），且 `test_migration.py` 的集成用例 `test_downgrade_with_flag_reverts_baseline` 会真的执行到这条 no-op。因"升级幂等"，随后 `upgrade head` 可自愈；建议按 R10 落到 `14.4` 的部署说明里。
6. **未覆盖面（如实登记）**：`_user_tables` 的**筛选逻辑本身**在默认段只有 AST 判据（"SQL 字面量含 `information_schema.columns`" + "`upgrade()` 真的调用了 `_user_tables`/`_has_input_json`" + "无 `drop_*`" + "列名/类型是 `input_json`/JSON"，`test_migration.py:330-405`），真正的筛选正确性只由真库用例间接证明。判据能"红"的边界：**删掉那两个 helper 的调用会红**（`test_migration.py:377-379`），但**保留调用、改坏筛选表达式**（例如把 `== _MONTH_SUFFIX_LENGTH` 删掉）**不会红**——报告 §6.2 自报的正是这一点。改进建议（非阻塞）：把 `_user_tables` 做成对 `information_schema` 行集合的**纯函数**（如 `_month_table_names(names: Iterable[str])`），默认段直接喂一组假表名断言筛选结果（含 `ai_taskx202607`/`ocr_result_202607`/`ai_task_2026071` 三个反例），即可离线守住筛选判据。

### C. 判别力自证 5/5 的核对 → **4/5 成立，1/5 的"被点名判据"不成立；另有 1 条已入库的自证是假绿**

- **A（载荷键 snake_case）✅**：落在 `test_ocr_submit.py:444+` 的三键逐字断言上（`:487-498` 的 dict 相等）→ 必红。
- **B（`validate_scene` 恒返回 `SUPERVISOR_REVIEW`）❌ 点名错**：报告把判据归给 `test_scene_is_validated_and_persisted_inside_the_payload`，但**该用例发的就是 `scene="SUPERVISOR_REVIEW"`**（`test_ocr_submit.py:425`），断言的期望值也是 `"SUPERVISOR_REVIEW"`（`:432`）——**这个变异体在该用例下必绿**，抓不到。真正抓住它的是 `test_submitted_payload_is_persisted_so_the_handler_can_read_it`（`:444`，发 `MERCHANT_ONBOARDING` 并逐字断言载荷）。**属性仍有守备**（两个用例发两个不同场景值且各自逐字断言 ⇒ 任何常量实现都会被另一个抓住），故这是**报告证据的点名错误**，不是覆盖漏洞。
- **C（DDL 单边删列）✅**：落在 `test_ddl_matches_er.py:418` 走的 `schema.diff` 列集合分支（`schema.py:532-537`）→ 必红且点名 `ai_task`/`input_json`。
- **D（模型列序漂移）✅ 且列序确实在判据覆盖内**：`schema.diff` 显式比对列顺序（`schema.py:539-542`），`test_models.py:490-494` 用**元组相等**比对 `EXPECTED_COLUMNS`（`input_json` 在 index 3，`test_models.py:75-87`）——顺序被写死在这条判据里。两点须如实说明：① 报告的自证用的是 `AiTask.__table__` 的**临时副本**，真实用例读的是模块级 `AiTask`，故自证用的是"逐字同形"的**副本断言**而不是真用例本身（见 Important-1 对同类手法的批评）；② 既有的 `test_schema_consistency.py:234` 方向③的变异只动 `nullable`（`:212-224`），**不覆盖列序**，所以"模型侧列序"的实际守备是 `test_models.py:492` 这一条（默认段、真实、硬期望值）——**它能判红**，结论成立。
- **E（迁移删掉"先查后加"）✅**：删掉 `if _has_input_json(...): continue` 两行会让 `upgrade()` 不再调用 `_has_input_json` ⇒ `test_migration.py:377-379` 必红（`match="先查后加"`）。边界：**保留调用但改坏**（如把结果丢掉）不红 —— 见 §2.B 第 6 点。
- **⚠ 报告未列入 5 条、但已入库的那条"自证"是假绿**：`tests/api/test_task_poll.py:533-559`。见 Important-1。
- 另：探针文件 `tests/zz_probe_task1_discrimination.py` 声称"跑完即删、未入库"；工作区 `git status` 中确无此文件 ✓（但这也意味着 A~E 的**自证不可复现**——只有报告表格作证；这不是违规，`test_schema_consistency.py` 禁止"改真实文件再还原"，故内存变异是对的做法）。

### D. 范围外改动 `tests/api/test_task_poll.py`（+96）的判定 → **必要、位置正确、纯追加、无放松既有用例**

- **纯追加**：该文件 diff 的 `-` 行数 = **0**（`git diff 580e340..f732fea -- …test_task_poll.py` 只有 3 行 import `+` 与两个新函数）。既有 13 个用例**一字未动**，故不存在"把既有用例改松/改紧"。
- **必要性**：工单 `task-1-brief.md:10` 要求"`query.py`（确认 `input_json` 不进对外快照）"，而 `query.py` 是输出白名单的**唯一落点**（`query.py:79-93` 自述），本提交前**没有任何用例守它**；工单的接受标准又要求"一条**今天就能红**的用例"。轮询用例的唯一居所就是 `test_task_poll.py`，放这里比塞进 `test_ocr_submit.py` 合理。
- **判据质量**：`test_task_poll.py:469-530` 是真判据——`dataclasses.fields(TaskSnapshot)` 现取 + 硬期望 7 元组（多字段即红）+ 现读 `openapi.yaml` 的 `TaskResult.properties` + 现读 `TaskResult.model_fields` + **用一行真 `AiTask`（带 `input_json`）走 `snapshot_of`** 反假绿（`:514-530`）。期望值不是从被测对象抄来的常量（是设计白名单字面量，另有 openapi 现读交叉）。
- **代价/风险**：计划 `docs/superpowers/plans/2026-09-20-aicore-ocr-k01.md:111` 把 `test_task_poll.py` 标为 **Task 7（result 渲染）** 的文件；Task 7 会改 `query.py`（计划 `:103` "血缘随任务返回"）。届时这条硬编码白名单**必须被有意识地改**——这正是设计意图（"加字段必须先有人签字"），但控制者应知道这不是随手的追加。
- **更好的做法**：保留 `:469-530`，删掉或重写 `:533-559`（见 Important-1）。此外 `:506-512` 的两条 `"input_json" not in openapi_properties / model_fields` 是"点名为空"式断言，最好同时断言 `openapi_properties == {"taskId","status","progress","result","errorCode","createdAt","finishedAt"}` 之类的**等式**（现值集合靠既有的 `test_response_fields_match_openapi_required_list` 兜住，故不强制）。

### E. 4 处文档同步 → **四处都在，相对路径可用，PDD 无顺手重排**

| # | db-design §3 要求 | 实测 | 判定 |
|---|---|---|---|
| 1 | README §5 er.md 口径行 | `services/aicore/docs/README.md:88`：v1.2 → **v1.4**，并写明本次 `input_json` 增量 + 迁移文件名 | ✅（原地更新而非新增第二行，符合 §5"引用行唯一"校验） |
| 2 | PDD §11.1 图清单加一行 | `docs/design/产品设计文档.md:1854` | ✅ |
| 3 | PDD §11.1 引言"保持/使用"口径 | `:1844` **未改**——该行今天已经是 db-design §3 第 3 条要求的那句（"服务级数据库设计文档（ER/分库分表/数据字典/表设计）随各服务 `docs/` 存放（与服务 OpenAPI 同目录、单一来源）"） | ✅（题面与技能一致；工单的"四处都必须提到增量"比技能更严，见 §4 异议） |
| 4 | PDD 版本历史加当日行 | `:43` `| v1.20 | 2026-09-20 | …input_json… | 🟡 待评审 |` | ✅ |

- **相对路径可用**：链接从 `docs/design/` 出发 `../../services/aicore/docs/er.md` → 解析到 `services/aicore/docs/er.md`（存在）✓。
- **无顺手重排**：`git diff 580e340..f732fea -- docs/design/产品设计文档.md` 的 `-` 行数 = **0**，只有 2 行 `+`（v1.20 行、图清单行）；表格结构完好。
- **日期自洽**（db-design §5 校验项）：`er.md:9` 版本行 `v1.4 · 2026-09-20` ↔ PDD 版本历史行 `2026-09-20` ✓。
- **Minor**：`er.md:4`「依据文档」仍写 `docs/design/产品设计文档.md` **v1.19**，而本次已在 PDD 新增 v1.20 行（`:43`）→ 文档头的"当前版本"口径滞后一格（db-design §1）。工单只要求改 §6.1/§7.1/版本行，故不判违规，建议顺手 19→20。
- **README 备注**：改前 README 写 v1.2 而 `er.md` 已是 v1.3（既有滞后），本次直接写到 v1.4 ⇒ 跳过了 v1.3 的登记。这属于"把既有滞后的口径一次性对齐到当前版本"，实现者在报告 §3.6 已如实说明，不算隐瞒。

### F. 计数自洽 → **完全对得上**

diff（`580e340..f732fea`）里的用例数变化，逐文件 `def test_` 计数（`git show` 两侧统计）：

| 文件 | 旧 | 新 | Δ | 其中集成段 |
|---|---|---|---|---|
| `tests/api/test_ocr_submit.py` | 16 | 17 | +1 | 0 |
| `tests/api/test_task_poll.py` | 13 | 15 | +2 | 0 |
| `tests/integration/test_submit_mysql.py` | 4 | 5 | +1 | +1（`pytestmark = pytest.mark.integration`，文件 `:64`） |
| `tests/repository/test_migration.py` | 17 | 20 | +3（改名 1↔1 + 新增 2 离线 + 1 集成） | +1（`@pytest.mark.integration`，`:579`） |
| `tests/unit/test_models.py` | 23 | 23 | 0 def，但 `EXPECTED_NULLABLE["AiTask"]` **多一项** ⇒ `NULLABLE_CASES`（`test_models.py:497-509`）**多 1 个参数化用例** | 0 |

⇒ **离线段新增 5 def + 1 参数化 = 6**：`1325 + 6 = 1331` ✓；**deselect 58 → 60**（两个新集成用例）✓；**集成段 58 → 60** ✓。报告 §3.7 的"净增 6 条离线用例 + 2 条新集成用例被 deselect，算术闭合"**成立**（`13 skipped` 未变，diff 未新增 skip）。我按题面要求**未重跑**整套测试，只用 diff 的用例数与 marker 判定。

---

## 3. 发现清单

### Critical

无。

### Important

**I-1. `tests/api/test_task_poll.py:533-559` 的"判别力自证"是恒真的假绿（同义反复），且被报告当作判别力证据交付**

- **位置**：`services/aicore/tests/api/test_task_poll.py:533-559`（用例 `test_snapshot_whitelist_guard_discriminates`），报告 `task-1-report.md:267`（§5.1 第 8 条把它算作"+ 一条判别力自证"）。
- **违反的条款**：
  - 本项目测试纪律（计划 `docs/superpowers/plans/2026-09-20-aicore-ocr-k01.md:64`）：「期望值 MUST NOT 抄自被测对象的常量」与本轮接受标准「**探针/验证工具本身也是判据**」；
  - 仓库**已明文固化**的同型纪律：`tests/api/test_deps.py:160`「**判据必须经过被测的那一环**」（并在 `:145-157` 把"用例把真应用那一环替成直接读写引擎"记为**假绿**留档）；`tests/api/test_confidence_grading.py:154-156`「自证若复制一份断言，两边会各自漂移，于是'自证能判红'证明的就不是'真判据能判红'」。
- **证据（为什么它是恒真）**：
  - 变异体是 `dataclasses.make_dataclass` **凭空造**的类（`:546-550`），**没有一处涉及 `query.py` / `snapshot_of` / 任何真实行**；
  - `:551-555` 已断言 `mutant_whitelist != whitelist`（8 元组 vs 7 元组，恒真）；
  - `:556-559` 内的 `assert mutant_whitelist == whitelist, "快照字段集合变了…"` 因此**必然抛**，`pytest.raises(..., match="快照字段集合变了")` **必然通过** —— 这条用例只有在 `make_dataclass` 本身报错时才可能失败，对被测对象零判别力；
  - 它还把真判据的断言**逐字重抄**了一份（`:491-499` vs `:557-558`），正是 `test_confidence_grading.py:154-156` 禁止的形态。
- **影响**：主判据（`:469-530`）本身是好的，故**没有**削弱"`input_json` 不进快照"的守备；但报告把这条恒真用例作为"判别力自证"计入交付，使"守备已被证明能判红"这一结论在该项上**不成立**；同时它是一条永久绿用例（虚增 1 条离线用例）。
- **建议**（二选一，都很小）：
  1. **删掉**该用例（主判据已含"点名 + 字段集合等式 + 真实体反假绿"三层），自证改在报告里以探针形式登记；或
  2. **改成与仓库既有真做法同款**（照抄 `test_confidence_grading.py:234-253` 的 `_mutant_*_module` 手法）：内存编译一份把 `input_json` 加进 `TaskSnapshot` 并在 `snapshot_of` 里填值的 `query.py` 变异模块 → 断言"变异真的生效"（能从变异快照上读到 `input_json`）→ 把白名单判据**抽成共享 helper**（真用例与自证共用同一份）喂给 `dataclasses.fields(mutant.TaskSnapshot)` ⇒ 必须红。这样"判据经过了被测的那一环"。
- **严重度**：Important（不阻塞产品正确性，但属必须改的假绿 + 被当作证据的无效自证）。

### Minor

**M-1. `tests/api/test_ocr_submit.py:497` 顺手改坏了一行无关代码（parametrize 两行被压成一行）**

- **位置**：`services/aicore/tests/api/test_ocr_submit.py:497`：`    ("task_type", "expect_in_message"),    [`。
- **证据**：`git diff 580e340..f732fea` 该处为 `-("task_type", "expect_in_message"),` / `-    [` → `+("task_type", "expect_in_message"),    [`；`ruff format --check tests/api/test_ocr_submit.py` 明确指出该行应恢复为两行（`would be reformatted`，命中点 `:493-495`）。
- **违反的条款**：工单 `task-1-brief.md` 的 Step 7 提交范围与"`git diff --cached --check` 当门"能覆盖的是空白类问题，**不能**覆盖这种行内意外合并；属范围外的无谓改动（虽在工单允许改的文件内）。
- **建议**：还原为两行。**严重度**：Minor。

**M-2. 迁移未指定 `AFTER idem_key`，同一逻辑表会出现两种物理列序（且无判据守）**

- **位置**：`deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py:228-231`（`op.add_column(table, sa.Column(INPUT_JSON_COLUMN, sa.JSON(), nullable=True))`）。
- **证据/影响**：新月份表由模板建 ⇒ `input_json` 位于 `idem_key` 之后（模板 `:25`）；**已有**月表走 `ALTER TABLE ADD COLUMN`（无 `AFTER`）⇒ 该列落在**表尾**。三源比对只比"模板文本 ↔ er.md ↔ 模型元数据"，真库月表的列序**无人守**：`test_migration.py:626-642` 只断言"存在 / `data_type=json` / `is_nullable=YES`"。工单的列定义未要求 `AFTER`，故**不算违规**。
- **建议**：① 迁移里加 `after="idem_key"`（MySQL 支持，AST 判据不受影响）；或② 在迁移 docstring 明说"老表列序在表尾、不追平"；③ 更硬的判据：把迁移后的老月表与"按当前模板现建的月表"（`MIGRATION_MONTH` 之外另建一张）用现成的 `schema.diff` 比对 ⇒ 列序/类型/可空一起守。**严重度**：Minor。

**M-3. 报告 §4 自证 B 行点名的判据抓不到该变异（报告证据不准确）**

- **位置**：`task-1-report.md:242`（B 行）vs `tests/api/test_ocr_submit.py:425`+`:432`（该用例发的/期望的都是 `SUPERVISOR_REVIEW`）；真正能抓住该变异的是 `test_ocr_submit.py:444`+（发 `MERCHANT_ONBOARDING`）。
- **影响**：不构成覆盖漏洞（属性仍被另一个用例守住），但"5/5"这一结论里 1/5 的**点名判据不成立**，控制者不应据此认为该用例具备该判别力。
- **建议**：报告 B 行改点名到 `test_submitted_payload_is_persisted_so_the_handler_can_read_it`（或补一句"该用例发的场景值与被变异常量同名，故由载荷用例承担"）。**严重度**：Minor。

**M-4. `er.md:4`「依据文档」版本滞后于本次新增的 PDD 版本行**

- **位置**：`services/aicore/docs/er.md:4`（`产品设计文档.md` v1.19）vs `docs/design/产品设计文档.md:43`（本次新增 v1.20 行）。
- **违反的条款**：db-design 技能 §1「依据文档」行要求写**当前版本**（本任务升 `er.md` 版本行，未同步该处）；工单未要求，故不判违规。
- **建议**：`v1.19` → `v1.20`。**严重度**：Minor。

**M-5. 迁移筛选判据本身无离线判据（报告 §6.2 自报，确认为真）**

- **位置**：`deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py:189-203`；现有离线判据 `tests/repository/test_migration.py:330-405`；真库判据 `:580-656`。
- **影响**：AST 判据能抓"helper 从未被调用/存在破坏性 op/列名或类型不对"，抓不到"筛选表达式写错但 helper 被调用"（例如删掉 `len(...) == _MONTH_SUFFIX_LENGTH`）⇒ 症状正是"漏掉某些月表却报成功"。
- **建议**：把"表名筛选"抽成纯函数（吃 `Iterable[str]`），默认段用含 `ai_task_202607` / `ai_taskx202607` / `ocr_result_202607` / `ai_task_2026071` / `ai_task_notes` 的输入断言筛选结果。**严重度**：Minor（真库用例已覆盖主路径，且迁移只在发版时跑）。**注**：因此我把它列入"⚠ 无法从 diff 单独判定筛选正确性"，见 §6。

---

## 4. 对工单的异议（不是实现缺陷）

1. **`task-1-brief.md:103`「四处都必须提到本次 `input_json` 增量」与 db-design §3 第 3 条冲突**：技能对 PDD §11.1 **引言**的要求是「**保持/使用**口径『服务级数据库设计文档（ER/分库分表/数据字典/表设计）随各服务 `docs/` 存放（与服务 OpenAPI 同目录、单一来源）』」——那是一句平台级口径，不是增量登记位；该行今天已经**就是**这句话。实现者选择不改（报告 §3.6 第 3 条、§5.3 第 2 条已登记），把"本次增量的出处"落在图清单行与版本历史行——**与技能一致**。若控制者确实要求"引言也写增量"，应改写技能 §3 而不是判实现者缺失。
2. **`task-1-brief.md:11` 的 Test 清单把 `tests/repository/test_ddl_matches_er.py` 列为"需改"**，但本次 `er.md` 与 DDL 同步加列后该文件无需修改（实测绿）。这是工单"测试清单"与"必须改的文件"混写的口径问题：建议以后区分"需改的测试文件"与"必须现跑的测试文件"。
3. **`task-1-brief.md:5` 的行号（`…template.sql:24`）与实际插入行（`:25`）差一行**；`task-1-brief.md:4` 的 `models.py:104-151` 是区间引用，可接受。属工单精度问题，无实质影响。
4. **`task-1-brief.md:96` 要求迁移"对已存在的 `ai_task_YYYYMM` 执行幂等加列"，但没规定"零月表"与"老表列序"两个边界**；实现者的 no-op 处理正确（§2.B.2），列序见 M-2。建议把这些边界写进工单模板。

---

## 5. 质量评估（除上述发现外）

- **命名/分层/注释**：与仓库既有风格**高度一致**——中文 docstring 带依据与出处（`er.md:326`、`spec.md:128` 等）、"如实登记偏离"、口径变更留痕（`api/ocr.py` 模块 docstring 第 3 条把"校验后丢弃 → 进载荷"的变更写成可追溯的一段，`api/ocr.py:198-217` 还解释了"为什么返回值取自 `OcrScene(...)` 而不是原样回传"，`submit.py:179-197` 解释了"按值拷一份"的理由）。`new_task` 只做"原样落库"、键名只在受理处拼一次（单一真相），分层职责干净。
- **错误处理**：新增路径未引入任何 `except` 静默分支；非法 `scene` 仍 `1003`；`_submit_in_session` 的线程边界与注释未被打乱。
- **断言真实行为**：默认段走真 `TestClient` + 真 ORM 映射读回（`test_ocr_submit.py:479-490`）+ 真 JSON 列序列化；集成段在**真 MySQL** 上验写入与 camelCase 键读回（`test_submit_mysql.py:247-287`，且该文件 `:87-106` 每例前后按账号清理，不会因 `uk_idem` 幂等命中而假绿）；迁移用例在真库上"删列造老形态 → 钉版本 → 真跑迁移 → 再钉回 → 真重跑"（`test_migration.py:604-656`），**不是**"head 已到位所以空跑"。
- **假绿排查结论**：除 Important-1 外，我逐条查了新增断言：`test_migration.py:351` 用 `is_file()` 正向要求迁移存在；`:354` 要求 `downgrade()` 函数存在；`:359` 要求 `add_column` 真被调用；`:402-405` 要求列名恰为 `input_json` 且构造 `sa.JSON()`；`test_task_poll.py:506-512` 的三条"不在"断言有 `KeyError`/既有用例兜底，不空转；`test_submitted_payload_...`（`test_ocr_submit.py:485-492`）的三键**等式**（不是子集）也顺手排除了"载荷多塞了键"。**无"永远为假"的断言**。
- **测试内无 `sleep`**：对 5 个被改测试文件 grep `sleep(`/`time.sleep`/`asyncio.sleep` → 0 命中 ✓。
- **默认段不连 Redis/MySQL**：新增离线用例只用 sqlite 沙盒、内存对象与 AST/文本读取；两个新集成用例均挂 `@pytest.mark.integration`（`test_submit_mysql.py:64`、`test_migration.py:579`）✓。

---

## 6. ⚠ 无法从 diff 单独判定的条目（交控制者）

1. **迁移的 `information_schema` 筛选表达式正确性**（§2.B.6 / M-5）：`_user_tables` 的 6 位数字筛选只被真库用例间接证明，"筛选写错却报成功"这一形态在默认段**不可判红**。判定依据是报告 §3.5 的 `6 passed`（真库），我未重跑。
2. **A~E 五处内存变异的原始探针输出**：探针文件 `tests/zz_probe_task1_discrimination.py` 未入库（工作区确认不存在），我只能按"判据是否覆盖该变异点"静态核对（结论见 §2.C），**不能**核对探针的实际运行输出。其中 B 的点名判据经核对**不成立**（M-3）。
3. **报告 §3.7 的门禁复跑数字**（`1331/13/60`、`60 passed`、ruff/mypy/lint-imports）：按题面要求我**未重跑**整套测试；计数自洽性已用 diff 静态核对通过（§2.F），运行结果本身无法从 diff 判定。
4. **"工作树干净"**：评审期间控制者已把 `HEAD` 推进到 `afca139`（台账 + `task-2/4-brief.md` 入库），且 `task-1-report.md` / `review-580e340..f732fea.md` 为 untracked —— 这与报告 §2 的表述（"提交后工作树只剩两条 untracked brief"）**在我观察的时刻**不一致，但可完全由控制者在实现者交付后的操作解释，非实现者问题，故不列为发现。

---

## 7. 复核方法与证据索引（可复现）

```powershell
cd D:\progrom\.worktrees\aicore-architecture          # 只读，未改动任何被评审文件
$env:PYTHONUTF8='1'
git log --oneline -1 f732fea                           # 评审目标
git show --stat f732fea                                # 13 files, +788 −47（与报告表一致）
git diff --check 580e340..f732fea                      # exit 0
git diff 580e340..f732fea -- services/aicore/tests/api/test_task_poll.py   # `-` 行 0（纯追加）
git diff 580e340..f732fea -- "docs/design/产品设计文档.md"                  # `-` 行 0（无重排）
& 'D:\Program Files\Git\usr\bin\sh.exe' -c 'echo x'    # 复现 couldn't create signal pipe, Win32 error 5
& .\.venv\Scripts\python.exe -m ruff format --check tests\api\test_ocr_submit.py   # 指出 :497 未格式化（M-1）
```

关键代码位置（`f732fea`）：`models.py:107` · `10_ai_task.template.sql:25` · `er.md:4/9/326/472` · `README.md:88` · `产品设计文档.md:43/1844/1854` · `api/ocr.py:198/213/262/272/290/310` · `submit.py:162/214/232/326` · 迁移 `.../6f1c9a4d2b70_add_ai_task_input_json.py:174-241` · `env.py:136-151/273/295/312-316` · `query.py:62-93` · `schema.py:516-561`（列序分支 `:539`）· `test_migration.py:171/208/330/351/354/359/402-405/449/541/571-575/579/580/604-656/871/885-905` · `test_ocr_submit.py:402/425/432/444/485-492/497` · `test_task_poll.py:469-530/533-559` · `test_submit_mysql.py:64/87-106/247-287` · `test_models.py:75-87/187-205/490-517`。
