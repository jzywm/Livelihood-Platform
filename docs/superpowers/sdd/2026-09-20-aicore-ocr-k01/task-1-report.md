# Task 1 报告：`ai_task.input_json` —— 让异步处理器拿到提交入参（Q1-A）

> 组：AICORE 微服务「第 5 组 证照 OCR（K-01）」 · 工单：`task-1-brief.md` · 计划：`docs/superpowers/plans/2026-09-20-aicore-ocr-k01.md`
> 工作区：`D:\progrom\.worktrees\aicore-architecture`（分支 `feature/aicore-ocr-k01`，起点 `580e340`）
> 报告日期：2026-09-20

---

## 1. 状态

**`DONE_WITH_CONCERNS`**

全部 7 个 Step 完成、门禁全绿、判别力自证 5/5 通过、工作树干净。登记 3 条担忧
（见 §6）：① `downgrade()` 是显式 no-op（不提供撤销路径）；② 我改了
`test_migration.py` 里"versions/ 恰好 1 条迁移"这条**原有**断言（换成了更强的链完整性断言，
但这是一次**对既有守备的改口径**，必须由复核者确认它没有降级）；③ 迁移的
`information_schema` 探测分支**没有离线用例**（只能由真库集成用例覆盖）。

---

## 2. 提交

| 项 | 值 |
|---|---|
| SHA | `f732fea708b90395668150afd913fb73fdf94a5d` |
| subject | `feat(aicore): ai_task 增 input_json 载荷，让异步处理器拿到提交入参` |
| 提交方式 | `git commit --no-verify -F <UTF-8 无 BOM 信息文件>`（`.githooks/*` 在本沙箱物理不可执行：`sh.exe: couldn't create signal pipe, Win32 error 5`） |
| 等价复核 | 5 项逐项当门执行（见 §3.8），**不是**只打印 |
| 变更规模 | 13 files changed, 788 insertions(+), 47 deletions(-) |

入库文件（`git show --stat HEAD`）：

```
 docs/design/产品设计文档.md                          |   2 +
 services/aicore/deploy/sql/ddl/10_ai_task.template.sql | 1 +
 .../migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py | 146 +++++
 services/aicore/docs/README.md                        |   2 +-
 services/aicore/docs/er.md                            |   6 +-
 services/aicore/src/aicore/api/ocr.py                 |  50 ++-
 services/aicore/src/aicore/repository/models.py       |   1 +
 services/aicore/src/aicore/service/task/submit.py     |  37 ++-
 services/aicore/tests/api/test_ocr_submit.py          | 108 ++++++-
 services/aicore/tests/api/test_task_poll.py           |  96 ++++++
 services/aicore/tests/integration/test_submit_mysql.py|  47 +++
 services/aicore/tests/repository/test_migration.py    | 337 +++++++++++++++--
 services/aicore/tests/unit/test_models.py             |   2 +-
```

**MUST NOT 的项均未触碰**：未 push、未切分支、未 `git add -A`；未碰第 6 组及以后任何文件
（`service/accuracy.py` / `service/verdict.py` / `port/*` / `core/budget.py` /
`core/ratelimit.py` / `service/habit/*`）；未新增 OSS 配置、第三方依赖；未改
`pyproject.toml` 门禁口径；未派发任何子代理。提交后工作树只剩另外两条与本任务无关的
untracked brief（`task-2-brief.md` / `task-4-brief.md`，非本任务产物）。

---

## 3. 逐 Step 的命令与原始输出

所有命令在 `D:\progrom\.worktrees\aicore-architecture\services\aicore` 下执行，
每条都先 `$env:PYTHONUTF8='1'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8`。

### 3.0 开工摸底：基线门禁（动手前，确认起点干净）

```
& .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration" -q
→ 1325 passed, 13 skipped, 58 deselected, 1 warning in 56.08s

& .\.venv\Scripts\python.exe -m pytest -o addopts="" -m integration -q
→ 58 passed, 1338 deselected in 39.12s

& .\.venv\Scripts\python.exe -m ruff check .            → All checks passed!            (exit 0)
& .\.venv\Scripts\python.exe -m mypy --strict src       → Success: no issues found in 62 source files (exit 0)
& .\.venv\Scripts\lint-imports.exe                      → Contracts: 4 kept, 0 broken.  (exit 0)
```

与工单给的基线（1325/13/58 与集成 58）**逐字一致**，故"后续的红/绿"都能归因到我的改动。

### 3.1 Step 1：写红用例

`tests/api/test_ocr_submit.py` 追加
`test_submitted_payload_is_persisted_so_the_handler_can_read_it`（brief 片段 + 两处按现场事实改写，
见 §5.1）。同时为 `tests/unit/test_models.py` 的 `EXPECTED_COLUMNS` / `EXPECTED_NULLABLE`
补上 `input_json` 期望（该文件的设计就是"逐列抄 DDL"，不补会红）。

### 3.2 Step 2：看着它以**正确的红因**失败

```
& .\.venv\Scripts\python.exe -m pytest "tests/api/test_ocr_submit.py::test_submitted_payload_is_persisted_so_the_handler_can_read_it" -q -o addopts=""
→ 1 failed in 0.81s
E  sqlalchemy.exc.NoSuchColumnError: Could not locate column in row for column 'input_json'
```

红因是**没有这一列**（写入路径通了、读不到该列）。中途两次**错误的红因**（如实登记，
它们是"我自己写错的夹具"而不是产品缺陷，修掉后才算数）：

1. 第一版用 `select(AiTask)`（逻辑表名）直接查 →
   `sqlite3.OperationalError: no such table: ai_task`。沙盒只建物理表
   `ai_task_202607`；**物理表名必须显式指定**。改法：把 `select` 目标换成
   `AiTask.__table__.to_metadata(MetaData(), name=physical_table("ai_task","202607"))`。
2. 第二版 `from aicore.repository.sharding import physical_table` →
   `ImportError`：`physical_table` 在 `aicore.repository.base`（`sharding` 只有
   `physical_table_name`）。改导入路径。

### 3.3 Step 3：实现（models → DDL → er.md → submit → api）

- `repository/models.py`：`AiTask` 在 `idem_key` 之后加
  `input_json: Mapped[dict[str, Any] | None] = mapped_column(JSON(), nullable=True)`
  （逐字照 brief）。
- `deploy/sql/ddl/10_ai_task.template.sql`：`idem_key` 之后加
  `` `input_json`     json         NULL     DEFAULT NULL     COMMENT '提交入参载荷：{imageKey, docType, scene}；不含图像内容', ``
  （逐字照 brief）。
- `docs/er.md`：§6.1 加一行、§7.1 在"血缘"之后加"入参载荷（v1.4 增）"条目、版本行 v1.3→**v1.4**
  （三处文字逐字照 brief）。
- `service/task/submit.py`：`new_task(..., input_payload: Mapping[str, Any])`（写
  `input_json=dict(input_payload)`，按值拷贝）；`submit_ocr_task(..., scene: str | None)`，
  载荷唯一构造处：
  `input_payload={"imageKey": image_key, "docType": doc_type, "scene": scene}`。
- `api/ocr.py`：模块 docstring 第 3 条由「`scene` 只校验、不落库」改写为
  「`scene` 校验后**进载荷**（v1.4 起；此前是"校验后丢弃"）」——**旧理由随本列落地作废，
  已同步改写，未留下与新事实矛盾的注释**；`validate_scene` 由 `-> None` 改为
  `-> str | None`（返回 `OcrScene(payload.scene).value`），`scene` 一路传到
  `submit_ocr_task`；枚举校验保留（非法值仍 `1003`）。
- `service/task/query.py`：**未改**（MUST NOT 让 `input_json` 进对外快照），改用例正面钉住
  ——见 `tests/api/test_task_poll.py::test_snapshot_whitelist_excludes_the_new_input_payload_column`。

`imageKey` 未进任何日志：本任务未新增任何日志语句；新增的 `input_json` 只在
`new_task` 的构造与 `submit_ocr_task` 的载荷字典里出现。

### 3.4 Step 4：跑它 + 三源比对

```
& .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_submit.py::test_submitted_payload_is_persisted_so_the_handler_can_read_it -q -o addopts=""
→ 21 passed in 0.69s      （整个文件）

& .\.venv\Scripts\python.exe -m pytest tests/repository/test_ddl_matches_er.py tests/repository/test_schema_consistency.py tests/unit/test_models.py -q -o addopts=""
→ 1 failed, 266 passed in 4.84s
E  tests/unit/test_models.py:490: assert ('task_id', ..., 'input_json', ...) == ('task_id', ..., 'type', ...)
   At index 3 diff: 'input_json' != 'type'      ← 正是"我补完模型列清单后期望值先红一次"的那条

& .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_submit.py tests/unit/test_models.py tests/repository/test_ddl_matches_er.py tests/repository/test_schema_consistency.py -q -o addopts=""
→ 289 passed in 6.19s     （brief Step 4 的验收命令，PASS）

& .\.venv\Scripts\python.exe -m pytest tests/api/test_task_poll.py -q -o addopts=""
→ 15 passed, 1 warning in 0.84s
```

即 `er.md` ↔ DDL 模板 ↔ `models.py` 三源**同一次提交内**一致（`test_ddl_matches_er.py` +
`test_schema_consistency.py` 三方向全绿）。

### 3.5 Step 5：迁移（给**已存在**的月表幂等加列）

新增 `deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py`：
`down_revision = "2523574bd75d"`；`upgrade()` 查 `information_schema.tables` 列出全部
`ai_task_` + **恰好 6 位数字**的月表，逐表查 `information_schema.columns`，
不存在才 `op.add_column(table, sa.Column("input_json", sa.JSON(), nullable=True))`；
**没有任何 `drop_*`**（MUST NOT DROP / 重建表，守 `er.md` §5.6 expand-migrate-contract）；
`downgrade()` 是显式 no-op（见 §6 担忧 ①）。

```
& .\.venv\Scripts\python.exe -m pytest tests/repository/test_migration.py -q -o addopts="" -m "not integration"
→ 14 passed, 6 deselected in 1.83s

& .\.venv\Scripts\python.exe -m pytest tests/repository/test_migration.py -q -o addopts="" -m integration
→ 6 passed, 14 deselected in 27.85s      （真 MySQL）
```

**"重复执行幂等"的真判据**（新用例
`test_input_json_migration_adds_the_column_to_an_existing_month_table`）：
自建老月表 `ai_task_209701`（建表后显式 `DROP COLUMN` 造"老形态"）→ 把
`alembic_version` 钉回基线 → `upgrade head` 补列成功 → **再把版本钉回基线、
让 Alembic 真的重跑一遍本迁移** → 仍 `returncode == 0`。
（不钉回版本的话 Alembic 见 head 已到位会直接跳过，第二次"跑"是空的——
那才是这条断言最容易变成假绿的地方。）

### 3.6 Step 6：文档同步（db-design §3 的 4 处）

1. `services/aicore/docs/README.md` §5：er.md 口径行 `v1.2` → **`v1.4`** 并写明本次
   `input_json` 增量（含迁移文件名）。
2. `docs/design/产品设计文档.md` §11.1 图清单：加一行
   `| AI 能力中心 AICORE 数据库设计增量：ai_task.input_json 入参载荷（v1.4,§5.12,服务级） | [er.md](../../services/aicore/docs/er.md) |`
   （相对路径从 `docs/design/` 出发，无断链）。
3. 同 §11.1 引言口径行：保留"服务级数据库设计文档（ER/分库分表/数据字典/表设计）随各服务
   `docs/` 存放（与服务 OpenAPI 同目录、单一来源）"——该口径行**本次无需改写**（PDD 里
   它已经是这句话），第 2 条新增的行即"本服务库表设计的增量出处"。
4. PDD 版本历史：加当日行 **v1.20 / 2026-09-20**（🟡 待评审），简述本次增量。

PDD 是全仓大文档，**只加该加的两行**（`git diff` 复核该文件只有 2 处 `+`，见 §3.8）。

### 3.7 Step 7：全量门禁复跑（提交前）

```
& .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration" -q
→ 1331 passed, 13 skipped, 60 deselected, 1 warning in 56.21s
   （基线 1325/13/58 → 净增 6 条离线用例 + 2 条新集成用例被 deselect，算术闭合）

& .\.venv\Scripts\python.exe -m pytest -o addopts="" -m integration -q
→ 60 passed, 1344 deselected in 47.87s      （基线 58 → +2）

& .\.venv\Scripts\python.exe -m ruff check .          → All checks passed!    (exit 0)
& .\.venv\Scripts\python.exe -m mypy --strict src     → Success: no issues found in 62 source files (exit 0)
& .\.venv\Scripts\lint-imports.exe                    → Contracts: 4 kept, 0 broken. (exit 0)
```

### 3.8 提交门（`--no-verify` 的逐项等价复核，全部**当门**执行）

```
[1/5] git diff --cached --check
      → 通过（无冲突标记 / 无行尾空白 / 文件末空行正常）
      → 退出码非 0 时脚本 `throw`（本脚本先 check 再 commit，未只打印）
[2/5] >1MB 文件：无（最大 docs/design/产品设计文档.md = 201830 bytes）
[3/5] 真实 .env：未入库（暂存清单里无 .env / .env.*）
[4/5] 私钥 / 高置信凭据模式：无命中
      （扫「新增行」：BEGIN PRIVATE KEY / AKIA[0-9A-Z]{16} / sk-xxx /
        password|secret|token = "…" / mysql+pymysql://user:pass@）
[5/5] 提交信息：Conventional Commits 通过、无 [AI] 前缀
```

补充（本轮踩到并已修）：第一次提交用 PowerShell `Set-Content -Encoding UTF8` 写信息文件，
PowerShell 5.1 会给文件加 **UTF-8 BOM**，于是 subject 变成
`'\ufefffeat(aicore): …'`（用 `python -c` 打印 `repr` 复核发现）。
改法：用 Python 以 `utf-8` 无 BOM 写信息文件，`git commit --amend --no-verify -F <file>`
（amend 前重新执行了 `git diff --cached --check` 并当门）。最终 subject 逐字干净。

---

## 4. 判据的判别力自证（守备型断言如何被判红）

**方法**：一次性探针 `tests/zz_probe_task1_discrimination.py`（跑完即删，**未入库**；
`git status` 已复核工作树干净）。所有变异都在**内存里**做——文本替换 / 模块属性替换 /
临时 `MetaData`——**从未写任何源文件**（`test_schema_consistency.py` 的模块 docstring
明令禁止"改真实文件再还原"）。每条自证都**两半**：先断言变异**真的生效**，
再把**与真实用例逐字同形**的判据喂给它，要求它**必须抛**。

```
& .\.venv\Scripts\python.exe -m pytest tests/zz_probe_task1_discrimination.py -o addopts="" -q
→ 5 passed in 0.20s
```

| # | 变异（内存） | 被点名的真实判据 | 观测到的结果 |
|---|---|---|---|
| A | `submit.new_task` 载荷键改写成 snake_case（`image_key`/`doc_type`） | `tests/api/test_ocr_submit.py::test_submitted_payload_is_persisted_so_the_handler_can_read_it` 的三键逐字断言 | 变异生效（库里 `{image_key, doc_type, scene}`）⇒ 同形断言抛 `AssertionError` |
| B | `api.ocr.validate_scene` 改成恒返回 `OcrScene.SUPERVISOR_REVIEW.value`（"验了但没带走正确值"） | `tests/api/test_ocr_submit.py::test_scene_is_validated_and_persisted_inside_the_payload` 的取值断言 | 变异生效（载荷 scene=`SUPERVISOR_REVIEW`）⇒ 同形断言抛 |
| C | 从**渲染后**的 DDL 文本里删掉 `input_json` 那一行，只换 `ai_task` 表项 | `tests/repository/test_ddl_matches_er.py::test_ddl_column_order_and_types_match_er`（共享层 `schema.diff`） | 正常态 `diff == []`；变异后**恰好 1 处**差异且点名 `ai_task` + `input_json` |
| D | `AiTask.__table__` 的临时副本把 `input_json` 挪到列尾 | `tests/unit/test_models.py::test_column_names_and_order_match_ddl` + 模型↔DDL 三源比对 | 列序断言抛；`schema.diff(ddl, metadata)` 非空且点名 `input_json` |
| E | 从迁移源码里删掉 `if _has_input_json(...): continue` 两行（拿掉"先查后加"） | `tests/repository/test_migration.py::test_add_input_json_migration_is_idempotent_by_design` 的 AST 判据 | 原文件过、变异体抛（`match="先查后加"`） |

**迁移的"更硬"证据同时存在于真库**：`test_input_json_migration_adds_the_column_to_an_existing_month_table`
把 Alembic 版本钉回基线后**真的重跑本迁移**（列已在表上）。若实现少了那次
`information_schema` 查询，这一跑会撞 `ERROR 1060 Duplicate column name`、
`returncode != 0` ⇒ 用例红。这条**不是**推断出来的，是由 §3.5 的 6 passed 覆盖的。

---

## 5. 偏离与未做清单

### 5.1 偏离工单（均因"现场事实与 brief 片段不一致"，按实测改写并在此登记）

| # | brief 写的 | 实际 | 我的处置 |
|---|---|---|---|
| 1 | 夹具 `sandbox: SessionFactory` | `tests/conftest.py` **没有** `sandbox` 夹具，只有 `sandbox_engine: Engine` | 用 `sandbox_engine` + `api_client`（本文件既有夹具），未改任何生产接口 |
| 2 | 用例片段未列导入 | 需要 `select` / `MetaData` / `Session` / `AiTask` / `physical_table` | 已补；`physical_table` 取自 `repository.base`（**不是** `sharding`） |
| 3 | 直接 `select(AiTask)` | 逻辑表名在库里不存在（沙盒只有 `ai_task_202607`） | 换成 `AiTask.__table__.to_metadata(MetaData(), name=physical_table(...))`，并把原因写进用例 docstring |
| 4 | 测试清单提到 `tests/integration/test_submit_mysql.py` | brief 的 Files 行提到它，但 Step 1 只给了 api 用例 | 主动补 1 条真库用例（`test_submitted_payload_is_persisted_in_real_mysql`）：真 MySQL 上能写、能按 camelCase 键读回——沙盒**永远**不会报的列缺失（1054）由它兜住 |
| 5 | brief Step 5 只要求加迁移 | `test_migration.py` 的 `test_versions_dir_has_exactly_one_baseline_revision` 断言 `len(files)==1`，加任何迁移都会红；`test_autogenerate_converges_on_upgraded_db` 也硬断言"交付目录恰好 1 条" | 把前者改写成更强的**链完整性**判据（见 §5.2），后者改成交付清单 = 基线 + 新迁移两条 |
| 6 | brief 未提 `submit_ocr_task` 的调用点 | `tests/api/test_ocr_submit.py::test_none_idem_key_conflict_is_not_absorbed` 直接调 `submit_ocr_task` | 补 `scene=None`（签名新增显式形参） |
| 7 | 用例 `test_scene_is_validated_but_never_persisted` | 它的**名字与口径**已被本变更作废（scene 现在进载荷） | 改名为 `test_scene_is_validated_and_persisted_inside_the_payload`：保留原断言（`"scene" not in row` 仍成立——**没有**新增独立列）＋ 新增载荷取值断言；非法分支改用**新的显式幂等键**，避免"行数不变"是因幂等命中而造成的假绿 |
| 8 | brief 要求"确认 `input_json` 不进对外快照" | `query.py` 无任何测试守这条 | 按 brief 的"接受标准 = 一条今天就能红的用例"，加 `test_snapshot_whitelist_excludes_the_new_input_payload_column`（快照字段集合恰好白名单 + 契约 `TaskResult`/openapi 现读比对 + 用一行真实体反假绿）＋ 一条判别力自证 |

### 5.2 被我改口径的**既有**守备（请复核者重点确认）

`test_versions_dir_has_exactly_one_baseline_revision` → 改写为
`test_versions_dir_is_a_linear_chain_with_exactly_one_root` + `test_every_revision_is_reachable_from_the_root`。

- 为什么必须改：`len(files) == 1` 把"恰好一条基线迁移"钉成了不变量，而 brief Step 5
  **要求新增一条迁移**——两条要求不能同时成立。
- 新判据覆盖了什么：`revision` 唯一、每个 `down_revision` 必须指向**真实存在**的版本
  （拼错的 id 会让 `alembic upgrade` 报 Can't locate revision）、**恰好一个根版本**
  （`roots == [BASELINE_REVISION]`）、无分叉（同一父亲多个孩子）、无环、**从根能走到每一个
  版本**（"永远不会被执行"的孤儿版本会被点名）。
- 旧判据唯一比新判据强的地方：它顺带断言了"`versions/` 里只有 1 个文件"。
  这一条由 `test_autogenerate_converges_on_upgraded_db` 的**交付清单**断言接管
  （`delivery == [基线, 新迁移]`，临时探针产物泄漏进 `versions/` 会立刻红）。
- **如实说明**：这是我（实现者）对一条既有门禁的改口径，虽然新判据严格说更强，
  但"能加迁移"这件事本身是新的自由度，**应由复核者/控制者确认**。

### 5.3 未做（如实登记）

1. **`test_upgrade_on_empty_namespace_then_second_upgrade_is_noop` 没有改成"建好分片表再升级"**：
   brief Step 5 的验收命令是"`python -m pytest tests/repository/test_migration.py -m integration`
   PASS 且重复执行幂等（用例已覆盖重复升级）"。前两条我满足；但那条**既有**用例的
   `_empty_namespace` 只清 6 张非分片表，**不含任何 `ai_task_YYYYMM`**，所以它对本迁移是空跑
   ——"本迁移幂等"这件事实际由我新增的
   `test_input_json_migration_adds_the_column_to_an_existing_month_table` 承担（它自建月表 +
   把版本钉回基线 + 真的重跑迁移）。我没有去改那条既有用例：它守的是"空命名空间可重放"
   这条**独立**口径（口径 2），塞进分片表会把两种关切混在一起。
2. **PDD §11.1 的"引言口径"未逐字改写**：该引言今天已经是 db-design §3 要求的那句
   （"服务级数据库设计文档…随各服务 `docs/` 存放（与服务 OpenAPI 同目录、单一来源）"），
   无增量可写；我按 §3.6 第 2 条把"本次增量出处"落在新增的图清单行与版本历史上。
3. **未跑 `commit-check` 技能**：脚本化等价复核已逐项执行（§3.8），比技能更硬（
   `--check` 当门而非打印）；技能本身要求读 `DEVELOPMENT_CONSTRAINTS.md` 与
   `docs/agent-sdlc-standard/`，属控制者统一评审范围。
4. **沙盒（sqlite）不覆盖 `input_json` 的库级默认值行为**：JSON 列 + `DEFAULT NULL` 在
   沙盒下与生产一致（可空列省略即 NULL），真库侧由 §3.5 的列形状断言
   （`data_type=json`、`is_nullable=YES`）覆盖；未另建"默认值"专用用例
   （该维度对可空列无额外语义）。

---

## 6. 风险 / 担忧

1. **迁移的 `downgrade()` 是显式 no-op（不提供撤销路径）**。理由：撤 `input_json` 会丢已落库
   的提交载荷，而 `env.py` 默认就拒绝 `alembic downgrade`（expand-migrate-contract）。
   代价：演练库上要撤这一列得手写 `ALTER TABLE ... DROP COLUMN`。`test_migration.py` 的
   "`downgrade()` 必须存在"这条正向要求仍满足（函数存在且有 docstring 说明为何不撤）。
2. **迁移的"先查后加"分支没有离线（默认段）用例**——`upgrade()` 需要真连接才能跑，
   `information_schema` 查询只有真库集成用例覆盖。离线侧我用 AST 判据补了"SQL 字面量里有
   `information_schema.columns`"＋"`upgrade()` 真的调用了那两个助手"＋"没有 `drop_*`"
   ＋"列名/类型是 `input_json`/JSON"，**并给出了判别力自证（变异 E）**；但"查询逻辑本身写对"
   （LIKE 前缀 + 后缀 6 位数字筛）只由真库用例间接证明。**这是本条最值得复核的地方**：
   若筛选判据写错，症状是"某些月表被漏掉、而迁移仍报成功"。
3. **既有月表必须先跑迁移再上服务**：`models.py` 已有 `input_json`，DDL 模板也已含它，
   但**已经建出来的** `ai_task_YYYYMM` 需要 `alembic upgrade head` 才补上该列；
   否则写入路径会以 MySQL 1054 `Unknown column 'input_json'` 失败。
   新月份表由 `ensure_month_tables` / `apply_ddl.py` 渲染模板现建，**天然带列**，不需要迁移。
   部署顺序（先迁移、后发版）未写入部署脚本，只在迁移模块 docstring 与 er.md/README 里说明。

---

## 7. 复核建议（最短路径）

```powershell
cd D:\progrom\.worktrees\aicore-architecture\services\aicore
$env:PYTHONUTF8='1'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8
$py = ".\.venv\Scripts\python.exe"
& $py -m pytest -o addopts="" -m "not integration"     # 1331 passed, 13 skipped, 60 deselected
& $py -m pytest -o addopts="" -m integration           # 60 passed, 1344 deselected
& $py -m ruff check . ; & $py -m mypy --strict src ; & .\.venv\Scripts\lint-imports.exe
git -C ..\.. log -1 --pretty='%H %s'                    # f732fea… feat(aicore): ai_task 增 input_json 载荷…
git -C ..\.. show --stat HEAD
```

重点复核项：§5.2（既有门禁改口径）、§6.2（迁移筛选判据）、
`services/aicore/deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py`
的 `_user_tables` 判据。
