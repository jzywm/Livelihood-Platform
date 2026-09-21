# Task 8 独立评审 · `tasks.md` 5.7（模型与 Prompt 血缘留痕）

> **结论：`Approved with Minor`**
> 无 Critical。唯一 Important 落在**报告的证据链**（§2.2 的「13 failed」不可复现，纯文档，不触及冻结代码）；
> 另有 6 Minor + 4 Nit，其中 2 条是**新判据自身**的问题（一条假红隐患、一条端到端键集合缺口）。
> 冻结代码（`8c2b865`）经独立复核通过：门禁全绿、勘误①的 3 failed 逐字复现、
> 「只更新一列」与「键集合恰好 5 个 camelCase」均由我自己的探针独立证明。
> 若控制者要求「报告里的每条主张逐字可复现」，则唯一 Important（`I-1`）应升级为 `Changes requested`——请按此口径二选一。

| 项 | 值 |
|---|---|
| 评审对象 | `git diff 59a4671..8c2b865`（7 文件 +1942/−122，全在 `services/aicore/{src,tests}`） |
| 工作树 | `D:\progrom\.worktrees\aicore-architecture`，分支 `feature/aicore-ocr-k01`，HEAD = `99f38ee` |
| 文档提交 | `99f38ee`（`2 files changed, 713 insertions(+), 6 deletions(-)`，只改 `docs/`） |
| 解释器 / linter | `services\aicore\.venv\Scripts\python.exe` / `...\lint-imports.exe` |
| 评审方式 | 只读；所有变异均为**临时**，每次 `git checkout --` 还原并确认 `git status --porcelain` 空 |
| 未做 | 未 commit、未 `git add`、未 push、未改分支；未新建/删除受控文件（临时探针文件已删） |

**还原确认**（每轮终止状态）：

```
$ git rev-parse HEAD                     -> 99f38ee265cb6ed02df28fb49b5812d8efa45f53
$ git status --porcelain                 -> （空）
$ git diff --stat 99f38ee                -> （无输出）
$ git hash-object src/.../task_repo.py src/.../ocr_service.py src/.../task/query.py
41264ed1f718d9bc9ed04618a6e64555c7f7ecb6
9004a9de23bdc1dde64251ea48d2903a576e07cb
bac191b9e2fa0d83f28e8e164c13a242c58f9b6d
（= `git diff 59a4671..8c2b865` 的 index 右值，逐字一致）
```

---

## 0. 门禁原始输出（我自己跑的，每条命令各一次、顺序执行、无并发）

```
$ & .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration" -q
1510 passed, 13 skipped, 64 deselected, 8 warnings in 71.69s (0:01:11)
[exit code: 0]

$ & .\.venv\Scripts\python.exe -m pytest -o addopts="" -m integration -q
64 passed, 1523 deselected in 31.64s
[exit code: 0]

$ & .\.venv\Scripts\python.exe -m ruff check . --output-format=concise
All checks passed!
ruff exit=0

$ & .\.venv\Scripts\python.exe -m mypy --strict src
Success: no issues found in 62 source files
mypy exit=0

$ & .\.venv\Scripts\lint-imports.exe
Analyzed 62 files, 124 dependencies.
api 层不得直接依赖 repository / provider KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service KEPT
core 不得依赖任何业务层 KEPT
Contracts: 4 kept, 0 broken.
lint exit=0
```

默认段与简报给的基线 **1510 / 13 / 64** 逐字一致；集成段 **64 passed** 与报告一致。

---

## 1. 「对控制者主张（勘误① 的 3 failed）的复核结论」

**主张成立，我在默认段上逐字复现。**

变异（唯一位点，`service/ocr_service.py:585`）：

```
    identity_meta.pop(MODEL_META_THRESHOLDS_KEY, None)
->  # REVIEW-PROBE-MUTATION: pop removed
```

```
$ git checkout -- services/aicore/src/aicore/service/ocr_service.py   # （此前已变异）
$ & python.exe -m pytest -o addopts="" -m "not integration" -q
FAILED tests/api/test_ocr_pipeline.py::test_pipeline_writes_the_channel_identity_back_into_the_task_row
FAILED tests/api/test_ocr_pipeline.py::test_the_lineage_merge_semantics_self_proof
FAILED tests/unit/test_task_repo_lineage.py::test_the_merge_semantics_self_proof
3 failed, 1507 passed, 13 skipped, 64 deselected, 8 warnings in 71.89s (0:01:11)
[exit code: 1]
```

三条用例名与序号**逐字**与主张一致；随后 `git checkout --` 还原，`git status --porcelain` 空。

### ① 判别力够不够 —— 够，但三条红在**三个不同的机制**上

| 用例 | 红在哪 | 证据（原始输出片段） |
|---|---|---|
| `test_ocr_pipeline.py::test_pipeline_writes_the_channel_identity_back_into_the_task_row` | **真判据本体**（`_assert_lineage_has_both_segments`，`test_ocr_pipeline.py:1845`） | ``E AssertionError: `model_meta['thresholds']` 是 {}，而受理期冻进库的是 {'high': 0.9, 'medium': 0.7}——**第二段覆盖了第一段**`` |
| `test_task_repo_lineage.py::test_the_merge_semantics_self_proof` | **第 ② 段阳性对照**（`:186`，`_assert_two_segments_merged(production)`） | ``E AssertionError: `model_meta.thresholds` 是 {}，而受理期冻结的是 {'high': 0.86, 'medium': 0.66}——阈值快照被执行期的通道身份覆盖了`` |
| `test_ocr_pipeline.py::test_the_lineage_merge_semantics_self_proof` | **锚点自检**（`:1943`，`count == 1`） | ``E AssertionError: 变异锚点在 service/ocr_service.py 里出现 0 次（要求恰好 1 次）：'    identity_meta.pop(MODEL_META_THRESHOLDS_KEY, None)\n'`` |

**判读**：真源码变异**必红**（判别力够）。但要如实说清一点——
**两条自证用例的「③ 同一份判据判红」那一段在真源码变异下永远不可达**：
单元那条死在 ② 阳性对照、api 那条死在锚点自检（都排在 ③ 之前）。
③ 只在**健康源码 + 内存变异**（测试自己造变异体）的路径上被执行。
这不是缺陷（锚点自检与阳性对照都是刻意设计、且都带判定力），但报告把它写成
「变异时的红因」属于措辞不精确：**真正在真变异下红在判据本体上的只有第一条（端到端那条）**。

### ② 有没有「某条判据其实恒真」—— 三条都不恒真

我逐个看过并复现：
- 端到端那条的前提 ① `before == frozen`（受理期只写 `thresholds`）在真变异下仍然成立，
  所以它红在判据本体而不是前提上（原始输出确认）；
- 单元自证 ①（`mutated != production`）与 api 自证 ①（`thresholds == {}`）都是**独立于判据**的断言；
- 但**端到端判据本体不校验键集合**（见 `M-6`），这是唯一一处"判据比它声称的松"的地方。

### ③ 「执行期写回后 `thresholds` 仍可被 `thresholds_snapshot_of` 读回」是否**恰好**有一条在守

**是，而且只有一条钉在真实库行上**：

- **库行层**：`test_pipeline_writes_the_channel_identity_back_into_the_task_row`
  （经 `_assert_lineage_has_both_segments` 的 `for key, expected in frozen.items()` 那一段）
  ——我在真变异下确认它红，判据有判定力；
- **纯函数层（附加一格）**：`test_task_repo_lineage.py::test_the_merge_semantics_self_proof`
  的第 ② 段（`_assert_two_segments_merged(production)`）。

**但没有任何判据把写回后的那一行再喂给 `confidence.thresholds_snapshot_of` 去断言"读得回"**：
目前是"库里 `thresholds` 的值 == 受理期那一份"⇒ 由该函数"按 `MODEL_META_THRESHOLDS_KEY` 取值"的实现间接成立。
建议在端到端那条里补一行 `thresholds_snapshot_of(读回的那份) == frozen[KEY]`（一行成本，把"可读回"从推理变成判据）。

**另一处不对称**（同属 ③ 的边界）：我在单元自证里看到 `empty_existing` 那一格的键集合断言，
而端到端那条**不查键集合**——所以"恰好 5 个键"这件事在**库行**上今天是靠我把探针加进去才证到的（见 `Q1`/`M-6`）。

---

## 2. 逐题回答

### Q1 键名与 `er.md` §6.1 是否逐字一致 —— 是；恰好 5 个 camelCase 键，无多写/少写/无 snake_case

`er.md:331` 逐字：

```
| model_meta | JSON | YES | — | NULL | **模型/Prompt 血缘（2026-09-16 增）**：`{channel, provider, modelVersion, promptVersion, thresholds（high/medium）}`；满足 PRD §4「依据什么模型」可追溯 |
```

**独立证据（不只是读代码）**：我临时给端到端判据加了两条探针断言
（`set(model_meta) == set(identity) | set(frozen)` 与 `not [k for k in model_meta if "_" in k]`），
跑真链路：

```
$ & python.exe -m pytest -o addopts="" -m "not integration" -v tests\api\test_ocr_pipeline.py -k "lineage or pipeline_writes"
tests/api/test_ocr_pipeline.py::test_pipeline_writes_one_ocr_result_row_with_desensitized_values PASSED
tests/api/test_ocr_pipeline.py::test_pipeline_writes_the_channel_identity_back_into_the_task_row PASSED
tests/api/test_ocr_pipeline.py::test_the_lineage_merge_semantics_self_proof PASSED
3 passed, 16 deselected in 0.25s
```

⇒ 执行期真链路写进 `ai_task.model_meta` 的键集合**恰好** `{channel, provider, modelVersion, promptVersion, thresholds}`，
无多余键、无 `model_version`/`prompt_version` 之类 snake_case 漏出。探针随后 `git checkout --` 还原。

**契约本身另有**「现读 `er.md`」**的常驻判据**（非本任务新增，但正是守住这一条的尺子）：
`tests/unit/test_provider_results.py::test_model_meta_key_names_match_er_md_section_6_1`（`:108-130`）
用 `re.search(r"`\{(channel, provider[^}]*)\}`", ER_MD.read_text(...))` **现读** `er.md`
再与渲染器键集合比对；`..._uses_camel_case_not_snake_case`（`:133-142`）钉 camelCase。
⇒ 文档与代码一起改错也会被抓到，不是"抄常量验两遍"。

**唯一缺口**：端到端判据本身不查键集合（见 `M-6`）——库行的"恰好 5 键"今天没有常驻判据。

### Q2 勘误① 的落点 —— 见第 1 节（主张成立，3 failed 逐字复现；三条红的机制不同）

### Q3 `update_model_meta` 真的只更新一列 —— 是，三重独立证明

1) **编译出的 SQL（我自己跑的）**：

```
COMPILED: UPDATE ai_task_202607 SET model_meta=:model_meta WHERE ai_task_202607.task_id = :task_id_1
SET COLUMNS: ['model_meta']
STATUS STMT: UPDATE ai_task_202607 SET status=:status, progress=:progress, finished_at=:finished_at WHERE ai_task_202607.task_id = :task_id_1
VALUES kwargs: ['model_meta'] positional: 0
```

2) **AST**：`model_meta_update_statement` 体内唯一的 `.values(...)` 调用关键字是 `['model_meta']`，无位置参数。

3) **既有三列构造器未被改宽**：`git diff 59a4671..8c2b865 -- src/aicore/repository/task_repo.py`
的全部删除行只有两行 import：

```
-from collections.abc import Sequence
-from typing import ClassVar, Final
```

`status_update_statement` 与 `TaskRepo.update_status` 一字未动；实测执行 SQL 之后
`status/progress/finished_at/error_code` 逐字未变由常驻判据 `test_the_lineage_write_leaves_the_executor_columns_alone` 承担。

**R2 属实**：`model_meta` 是**整列替换**（`test_a_stale_in_memory_snapshot_never_overwrites_the_row`
证明"调用方没带 `thresholds` 时库里就没有这个键"），合并归调用方；生产调用点只有一处：

```
$ git grep -n "update_model_meta" -- src
src/aicore/repository/task_repo.py:221 / :231(docstring) / :264
src/aicore/service/ocr_service.py:530        <- 唯一调用点
```

⇒ 今天无窗口；将来出现第二个写入者即退化为"最后写赢"，且**没有判据**能发现——与自述一致。

### Q4 习惯计算血缘不写 `ai_task` —— 12 条能判红；R5 的**例子**写错了，真实盲区更宽

**变异 1（真违规：包内临时探针模块，含 `from aicore.repository.task_repo import TaskRepo`
与字面量 `"update ai_task_202607 set model_meta = '{}'"`）**：

```
FAILED tests/unit/test_habit_lineage.py::test_the_habit_package_never_imports_a_task_repository
FAILED tests/unit/test_habit_lineage.py::test_no_habit_module_mentions_the_task_table_literal
2 failed, 10 passed in 0.24s
```

（逐字复现报告 §4.3 的那次探针；探针文件已删，`git status --porcelain` 空。）

**变异 2（把尺子弄瞎：`_scan_names` 改成 `return False`）**：

```
FAILED tests/unit/test_habit_lineage.py::test_the_sql_recorder_sees_an_ai_task_write
1 failed, 11 passed in 0.24s
```

⇒ 尺子自证那一条**是承重的**：尺子一瞎，**主判据（零记录）照旧全绿**——正是它要防的恒真假绿形态。

**变异 3（`_docstring_nodes` 的成员测试写法）**：见 `M-1`，这是我在本任务里找到的**唯一一条真实代码缺陷**。

**R5 复核（结论成立、例子写错）**：

- 报告 §9/R5 举的例子 `text("insert into " + "ai_task" + "_202607")` **其实会被抓到**：
  字面量 `"ai_task"` 本身就含前缀 `TASK_TABLE_PREFIX = "ai_task"`。实测（临时探针，docstring 不含该词）：

  ```
  AssertionError: 习惯包里出现了任务表名的字符串字面量：['_zz_review_probe_r5example.py:7 字面量里出现 ai_task']
  1 failed, 11 passed in 0.24s
  ```

- **真实盲区是"拆前缀"形态**（`_PREFIX = "ai_" + "task"`，任何单个字面量都不含完整表名）：

  ```
  $ # 探针模块：_PREFIX = "ai_" + "task"; TASK_TABLE_SQL = "update " + _PREFIX + "_202607 ..."
  ... 12 passed in 0.11s
  ```

  ⇒ **12 条全绿**（静态两条都不判违规）。

- 报告说"运行时那条能盖住它"——**不成立**：`_drive_habit_side_and_record` 只
  ① 打 `habit` 路由、② `import aicore.service.habit` 与 `...habit.engine`。
  包内**新增的兄弟模块**（我的探针文件）既不被 import 也不被路由触达，运行时判据照样绿（上面就是证据）。
  ⇒ R5 的实际范围应写成「拆前缀形态 + 包内未被 driver 触达的新模块，两条判据都盖不住」，
  而不是报告里那句「运行时那条能盖住它」。

### Q5 「恒真假绿」抽查 —— 三条新判据的期望值来源可接受；自证三段基本齐全；但发现 1 处恒真 + 1 处假红

抽查（期望值**不是**从被测实现反推）：

1. `test_task_repo_lineage.py::_EXPECTED_AFTER_MERGE`（`:102-109`）：**手工逐字写** er.md 的 5 个键，
   刻意不调 `ProviderIdentity.as_model_meta()` 造输入；另用 `test_the_identity_keys_are_exactly_the_five_of_er_6_1`
   把这份手工清单与**真渲染器**对齐（渲染器变则红）。✔
2. `test_ocr_pipeline.py::test_pipeline_writes_the_channel_identity_back_into_the_task_row`：
   `identity = spy_provider.model_meta()`（**受理时选中的那个通道实现现取**），
   `frozen = confidence_thresholds(现场 Settings)`（**与提交接口同一来源**）；并先立三段前提。✔
3. `test_task_poll.py::_assert_error_code_follows_the_contract`：期望值由**形参**给出（`expected_ok`），
   不再从 `data` 现取——这正是把上一版的恒真改掉的手法；我用"真 FAILED 数据 + 错期望值"验过它的刻度（见 Q6）。✔
4. 契约类断言的**现读**：`er.md` 侧由 `test_provider_results.py`（现读 §6.1）守；
   `openapi.yaml` 侧由 `test_response_fields_match_openapi_required_list` / `_openapi_schema`（现读）守。
   但本任务**新增**的 `MANUAL_REVIEW` / `errorCode` 语义（`openapi.yaml:836-839` / `:845-848`）
   是**硬编码语义**、不在运行期读 YAML——机械上无法从 `description` 文本推导，属可接受折中，
   但我确认它**不是**从被测实现反推的（期望值来自契约行号与 `FINISHED_AT_ISO` 常量）。

**自证三段**：`test_the_merge_semantics_self_proof`（单元）为四段（① 变异生效 ② 阳性对照 ③ 同一判据判红 ④ 反向对照），
api 那条亦为四段，`..._discriminates`（errorCode）四段，`test_the_read_order_...` 三段 + 真变异。
⇒ 「自证三段齐全」**成立**，且我按 Q6 对其中两处做了独立复核。

**发现（恒真/冗余）**：

- `N-1`：`_assert_error_code_follows_the_contract` 里 `assert isinstance(data["errorCode"], str)`
  在 `assert data["errorCode"] == expected_ok`（`expected_ok` 必为 `str`）之后**恒真**；
  文档说它拦"把数字渲染成 `4003`"——实际那种情况会先在相等断言上红（`4003 != "4003"`）。

**发现（假红隐患）**：`M-1`（见下）。

### Q6 折进的 Task 7 项（R39）逐条核

| 项 | 结论 | 我的证据 |
|---|---|---|
| **Minor1** `_assert_error_code_follows_the_contract(data, *, expected_ok=None)` | **真修** | 期望值改由形参给出（diff 逐字）；④ 段确实用**真 FAILED**（`_set_task_columns(status="FAILED", error_code="4003")` → 经 `_get` 真路由）拿到 `{'status': 'FAILED', 'errorCode': '4003'}`，再喂同一份判据本体**不抛**；我把该行改成 `expected_ok="4004"` 复跑：<br>``AssertionError: `errorCode` 与库里的列值不符（收到 '4003'，期望 '4004'）`` `1 failed, 35 deselected` ⇒ **真 FAILED 那一档确实跑到，且该档能判红** |
| **I-2 调用序判据** | **真修，且强于自证** | 判据本体断言 `calls == [...]` **逐字含次数**，任何反转/多读都红；替身 `_recording_load_pair` 记录后**原样委托真实现**（不吞异常、不改返回值）。我把 `api/tasks.py::_load_in_session` **忠实反转**（先 `load_task_result(session, probe)` 再判归属）后复跑：<br>``api 层的读取序是 ['load_task_result', 'load_owned_task', 'load_task_result']，契约要求恰好 ['load_owned_task', 'load_task_result']``<br>`2 failed, 34 deselected`（新判据 + 既有 `test_read_order_discriminates_before_ownership` 同红）⇒ 不是自证自己 |
| **`MANUAL_REVIEW`** | **真修** | `test_manual_review_carries_no_error_code_but_has_finished_at` 经真路由取回执：库列明明种了 `'4003'` 而 `errorCode is None`，同时 `finishedAt == FINISHED_AT_ISO`——两条闸门**宽窄不同**的对照成立（FAILED/SUCCEEDED 两档看不出来） |
| **M-2 两条 HTTP 用例合并** | **没丢覆盖** | 被删那条的函数体与保留那条**逐字相同**（8 条顶层语句：`_submit`/`_set_task_columns`/`sample`/`_insert_result_row`/`with TestClient`/3 条 assert，AST 计 10 个 `ast.stmt`），夹具同为 `service_mapping_passes_those_values_through`；被删那条独有的 docstring 内容（"两层而非两档" + `raise_server_exceptions=False` 的既有先例）**逐字保留**在新 docstring（`:2095-2127`），两个旧用例名也逐字记在 `:2097-2098` |
| **报告更正 9→10 个新函数** | **改对了** | `task-7-report.md` §11.7 保留原行 + 更正块，并给出可复现核对命令；`test_task_poll.py` 的 `def` 数实测 `34 (59a4671) → 35 (HEAD)` |
| **报告更正 `validity` 机制** | **改对了** | 我用 `tests/support/db_sandbox.py` 独立重跑四格（原始输出见附录 A）⇒ ① 裸 SQL 插得进 ② 裸 SQL 读得回 ③ `OcrRepo.get_by_id` 抛 `LookupError` ④ **Core 类型化列表**抛 `StatementError(builtins.LookupError)`。<br>**结论「造不出来」仍成立**：拦在读回时的 Enum 结果处理器，走不到 pydantic |
| **报告更正 `:1846` 用例名** | **只修了一半**（`M-3`） | 该 docstring 改成的是**当时**的真名，而该用例随后在**同一个提交里**被合并改名 ⇒ 交付树里仍留着一个**不存在的用例名**：`test_task_poll.py:1958` 引 `test_values_that_only_pydantic_can_reject_return_500_5000_over_http`（`def` 数 = **0**，全仓 `git grep` 也搜不到）。报告 §7.3 声称"并在合并之后指向合并后的名字"——实测未指向 |
| **报告更正 I-1 阳性对照** | **改对了** | `test_the_processing_state_gate_discriminates` 第 ② 段补了 `_assert_processing_result_is_empty({"result": production_result})`（`:2482-2487`）——上一版那句断言与被测判据无关，现在喂的是**同一份判据本体** |

### Q7 红灯证据的强度 —— **未能复现；实测 18 failed，报告 §2.2 与 §2.3 互不自洽**（= `I-1`）

我按报告 §2.3 给出的可复现配方**逐字**做了（`model_meta_update_statement`、
`TaskRepo.update_model_meta`、`_merge_model_meta`、`load_model_meta` 各塞一行
`raise NotImplementedError("TASK8_TEMP_RED_PROBE")`），然后跑报告给的两条命令：

```
### 命令 A（§2.2：三个文件，与报告 §2.2 逐字一致）
$ python.exe -m pytest -o addopts="" -m "not integration" -q ^
    tests\unit\test_task_repo_lineage.py tests\unit\test_habit_lineage.py tests\api\test_ocr_pipeline.py -k "not desensitize_timeout"
... （11 条 test_task_repo_lineage 的 FAILED 与报告一致）
FAILED tests/api/test_ocr_pipeline.py::test_pipeline_writes_one_ocr_result_row_with_desensitized_values
FAILED tests/api/test_ocr_pipeline.py::test_empty_fields_are_success_with_manual_review_not_channel_failure
FAILED tests/api/test_ocr_pipeline.py::test_low_confidence_field_turns_into_manual_review_end_to_end
FAILED tests/api/test_ocr_pipeline.py::test_output_carries_confidence_and_manual_review_is_always_set
FAILED tests/api/test_ocr_pipeline.py::test_pool_attribution_criterion_discriminates
FAILED tests/api/test_ocr_pipeline.py::test_pipeline_writes_the_channel_identity_back_into_the_task_row
FAILED tests/api/test_ocr_pipeline.py::test_the_lineage_merge_semantics_self_proof
18 failed, 24 passed, 2 deselected in 1.34s

### 命令 B（§2.3：两个文件）
18 failed, 12 passed, 2 deselected in 1.23s
```

**报告说 13 failed / 29 passed。我得到 18 failed / 24 passed。**

原因可判定、且**不是我的配方走样**：`_merge_model_meta` 一抛，`_insert_result` 就抛，
于是**所有真正跑完 `handle()` 的既有管道用例**（上面前 5 条，属 Task 5）一起红；
而 **② 若让 `_merge_model_meta` 不抛**（stub），则 `test_the_lineage_merge_semantics_self_proof`（api）
与 `test_the_lineage_write_leaves_the_executor_columns_alone` 等又不会按报告那份清单红。
⇒ 在"四个符号各自抛 NotImplementedError"这条配方下，**13 这个数字不可达**；
报告 §2.3 的命令还比 §2.2 少一个文件却写"期望：13 failed（与 §2.2 的清单逐字一致）"，两条命令**互不自洽**。

**证据强度判定**：**不够**。理由：
- 第一次红（`ImportError`，§2.1）有原始输出、可复现（"用例先于实现"这一半成立）；
- 第二次红（§2.2）只留抄录、探针 diff 未留（报告已如实登记 R1）——
  而**可复现命令本身也不能复现**，所以这一格目前是"无法证真也无法证伪"的抄录；
- 影响面：它只影响"每条判据各自会红"这一主张的**举证方式**。
  **实质结论我已用别的手段独立证到**：① 勘误① 的真变异 3 failed 逐字复现（第 1 节）；
  ② 习惯侧 2 failed + 尺子自证 1 failed（Q4）；③ errorCode 真 FAILED 档判红（Q6）；
  ④ 调用序真反转 2 failed（Q6）。⇒ **不需要**因此回退代码，但报告 §2.2/§2.3 应当改成
  "18 failed（其中 5 条既有管道用例被探针牵连）"或补一份真探针 diff。
- 附带一处措辞错：§2.2 那句"13 条红，逐条对应 Task 8 的 13 条新用例"——
  这两个文件里的新用例是 **15** 条（`test_task_repo_lineage` 13 + `test_ocr_pipeline` 2），
  全任务新增 **27** 条（+`test_habit_lineage` 12）。

### Q8 其余残余风险与「未做项」—— 基本如实，R5 的例子错（已列 `M-4`），另有 3 处该报未报

如实、我复核过：

- **R2**（整列替换 / 调用方合并 / 未来多写入者）——属实，`git grep` 只有一个生产调用点（Q3）；
- **R3**（`_load_payload` 3→4 元组）——属实：生产调用者只有 `handle`（`ocr_service.py:265`），
  其余全是测试接缝；解包错会 `ValueError`（带判定力的失败）；
- **R4**（JSON 列裸 SQL 读回是字符串）——属实：`_raw_model_meta` / `_task_model_meta` 都先判 `Mapping` 再 `json.loads`，
  两条读路径都兼容；
- **R6**（`MANUAL_REVIEW` 在 M1 无触发者）——属实：`git grep MANUAL_REVIEW src` 只有模型枚举、
  api 的 Literal/渲染分支与 `ocr_service` 的「MUST NOT 写」注释，没有生产者；
- **R7**（monkeypatch 语义）——属实，且我用真反转验证过它会红；
- **R9**（`expected_ok=None` 对 "FAILED + 库列 NULL" 会走"要求 None"那一支）——属实（读码即可判定），
  且报告自己点明了这是**边界**而非覆盖；
- **未做项 1-5** —— 属实：`api/tasks.py` 一行未改（`git diff 59a4671..8c2b865` 的 7 个路径里没有它）、
  `load_model_meta` 无 HTTP 调用方、习惯 `modelMeta` 本体仍未实现（`api/habit.py` 与
  `service/habit/*.py` 都是单行 docstring 空壳）、`model_meta` 写入不是 COALESCE/部分更新。

该报未报（除 `M-1`/`M-4` 外）：

- **`M-2`**：报告 §3.1 与 `test_task_repo_lineage.py` 模块 docstring（`:33-35`）都写
  「naive 合并 ⇒ 既有 Task 5 判据变红（`test_handler_carries_the_frozen_snapshot_into_the_judgment`）」
  ——**这句是错的**。那条用例只经 `_load_payload` 读回快照，**不经过写回路径**；
  真变异下它**仍然绿**（1507 passed 里就有它）。实际三条红全是 Task 8 新增判据。
- **`M-3`**：`:1846` 用例名只修了一半（见 Q6 表）。
- **`M-5`**：收集数口径写错（见 Q10）。

### Q9 门禁 —— 见第 0 节（全部原样通过，与报告数字一致）

补充：报告 §5.4 的命令是裸 `mypy`；我用简报要求的 `mypy --strict src` 重跑，输出与之一致
（`Success: no issues found in 62 source files`）。

### Q10 报告与台账对账

| 报告主张 | 实测 | 判定 |
|---|---|---|
| §1.1 `git show --numstat 8c2b865` 七行数字 | 逐字一致（97/2、141/10、73/0、266/3、332/107、400/0、633/0） | **一字不差** |
| §1.2 交付级 `--shortstat 59a4671 8c2b865` | `7 files changed, 1942 insertions(+), 122 deletions(-)` | **一字不差** |
| §1.2/§5.6 七个路径的 `--name-only` | 逐字一致（`src` 3 + `tests` 4） | **一致** |
| §1.2 「提交 2 只改 docs」 | `git diff --numstat 8c2b865..99f38ee` = task-7-report 64/6 + task-8-report 649/0 | **一致**（`--shortstat` = `2 files changed, 713 insertions(+), 6 deletions(-)`；简报里的「+713/−6」正是**两份报告合计**，不是 `task-7-report.md` 单文件） |
| §1.3 / R8 「净 +1 `def`、收集数 **34→36**」 | `def` 数 `34→35` ✔；**收集数实测 `35→36`**（`--collect-only`：`_zz_old_task_poll.py` = 35，HEAD = 36） | `def` 对，**收集数错**（差 1）；R8 的"参数化扩了一档"亦无据（本次没有新增 `parametrize`，+1 全部来自净增的那个 `def`） |
| §5.1 「基线 1482 → 1510（+28）」 | 逐文件收集数增量：`test_task_repo_lineage` +13、`test_habit_lineage` **+12**（12 个用例、其中参数化那条展开成 5 格后合计仍是 12）、`test_ocr_pipeline` 17→19 **+2**、`test_task_poll` 35→36 **+1** ⇒ **+28** | **一致**（1482 = 1510 − 28，算术闭合） |
| §4.3 habit 探针「2 failed, 10 passed」 | 逐字复现 | **一致** |
| §7.2 `validity` 四格探针 | 四格全部独立复现（附录 A） | **一致** |
| `task-7-report.md` 改动「只该是那四处更正」 | 实测 `64/6`：3 条新增表格行（I-1 补 / M-1 补 / M-2 补）+ `validity` 机制段重写 + §11.7「9→10」更正块 + **新增 §12 一节**（R39 处置表） | 都是**文档**、无代码；但比"四处更正"**多**（含一整节新增），报告 §7 只列了四条 —— 建议如实写成"四项更正 + §12 新增一节" |

---

## 3. 发现分级

### Critical
（无）

### Important

**I-1 报告 §2.2 的「13 failed」不可复现，且 §2.2 与 §2.3 的命令/清单互不自洽**（`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-8-report.md:106-162`）

- 原始输出：见 Q7（我按配方跑：命令 A = `18 failed, 24 passed, 2 deselected`；命令 B = `18 failed, 12 passed, 2 deselected`）。
- 为什么是问题：报告把"每条判据各自会红"的**唯一证据**放在这一段；而它既没有探针 diff（已如实登记 R1），
  给的"可复现命令"也复现不出那张清单，且两条命令的文件集合不同却声称同一份清单。
- 影响：**不影响冻结代码**。同一声张的实质我用四种独立方式证到了（第 1 节 + Q4 + Q6）。
- 建议：把 §2.2 改成 `18 failed（其中 5 条是既有管道用例被探针牵连）/ 24 passed`，并在 §2.3 里把两条命令
  的文件集合与期望值对齐；或（更好）补一份"探针 diff + 原始输出"一次性提交后 revert。

### Minor

**M-1 `test_habit_lineage.py::_docstring_nodes` 的 docstring 排除**恒不生效**（假红隐患）**

`tests/unit/test_habit_lineage.py:321`（用 `id()` 集合）+ `:332-350`（收集 `id()`）

```python
found.add(id(first.value))          # :349 —— 存的是 int
...
if node in docstrings:              # :321 —— 拿 ast 节点对象去比 int，恒 False
```

- 我按同一段逻辑实测：
  ```
  found ids count: 1
  node in found  (judge as written): False
  id(node) in found (fix): True
  ```
- 连带实测（探针文件，模块 docstring 里含 `ai_task`）：
  ```
  AssertionError: 习惯包里出现了任务表名的字符串字面量：['_zz_review_probe_dynamic.py:1 字面量里出现 ai_task']
  ```
  **第 1 行就是 docstring** —— 与 `:311-312` 文档承诺的"docstring 由 `_docstring_nodes` 排除"相反。
- 为什么是问题：判据比它宣称的更严，会在**第 10 组**往习惯包写一句合法说明（例如
  "本包 MUST NOT 写 `ai_task`"）时**假红**，而这类"假红→顺手把守卫改松"的路径正是恒真假绿的温床。
  今天包内 4 个模块的 docstring 都没提到该表名，所以是**潜在**问题（这也解释了为什么全绿）。
- 建议：改成 `if id(node) in docstrings:`（一行），并补一条"docstring 里提到表名不判违规"的对照用例。

**M-2 报告 §3.1（及 `test_task_repo_lineage.py:33-35`）误称去掉 pop 会让**既有** Task 5 判据变红**

- 实测：真变异下 `test_handler_carries_the_frozen_snapshot_into_the_judgment` **通过**（3 failed 清单里没有它）。
  该用例只经 `_load_payload` 读回快照，不经过写回路径。
- 为什么是问题：这是全组最关心的那一步的"为什么必须剔除"的论据之一；论据里掺了一条不成立的事实，
  会让下一棒误以为"既有绿灯就是安全网"（实际安全网全是 Task 8 自己新加的）。
- 建议：把那半句改成"既有 Task 5 判据**不会**红（它不走写回路径）⇒ 本任务必须自带端到端判据"。

**M-3 R39 第 5 项（`:1846` 引用不存在的用例名）只修了一半** — `tests/api/test_task_poll.py:1958`

- `Select-String`：`test_values_that_only_pydantic_can_reject_return_500_5000_over_http` 在该文件 **`def` 数 = 0**、
  全仓 `git grep` 无命中，但有 **2 处引用**（`:1958` 是失效引用；`:2097-2098` 是合法的"上一版有两条"历史说明）。
- 报告 §7.3 声称"并在合并之后指向合并后的名字"——未做到。
- 建议：`:1958` 改为 `test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http`。

**M-4 R5 的例子错，真实盲区更大** — `task-8-report.md:602-606`

- 报告例子 `+ "ai_task" +` 实测**会红**（字面量 `"ai_task"` 命中前缀）；
- 真盲区是 `"ai_" + "task"` 这类拆前缀形态（实测 `12 passed`）；
- 且"运行时那条能盖住它"不成立：运行时 driver 只 import `aicore.service.habit` 与 `...engine`，
  **包内新增兄弟模块**根本不在覆盖范围内（探针在场时运行时判据仍绿）。
- 建议：把 R5 改为「拆前缀形态 + 未被 driver 触达的新模块，静态/运行时两条都盖不住；
  第 10 组 MUST 把 driver 改成"包内全模块 import + 对真路由发真请求"」。

**M-5 报告 §1.3 / R8 的收集数口径错** — `task-8-report.md:49`、`:623-628`

- 实测 `35 → 36`（`def` 数 `34 → 35`）；报告的"34→36"与"参数化扩了一档"都不成立。
- 为什么是问题：这一格是"判据总数下降 1"的论证（R8），数字错了会让控制者按错的口径对账。

**M-6 端到端判据不校验 `model_meta` 的**键集合**

- `_assert_lineage_has_both_segments` 只逐键比对 `identity`（跳过 thresholds）与 `frozen`；
  多写一个键（哪怕 snake_case）**不会被任何常驻判据发现**——我是加了两行探针才把"恰好 5 键"钉住的。
- 键集合目前由单元层的 `_assert_two_segments_merged`（吃 `real_merge` 的产物）+ 现读 `er.md` 的渲染器判据间接守，
  但**库行**上没有。
- 建议：在该判据本体里加 `assert set(model_meta) == set(identity) | set(frozen)`。

### Nit

- **N-1** `test_task_poll.py:738`：`isinstance(data["errorCode"], str)` 在前一句相等断言之后恒真（`expected_ok` 必为 `str`）。
- **N-2** `test_task_poll.py:2099`：「函数体 **18 条语句**逐字相同」——单个函数体是 8 条顶层语句（AST 计 10）；18 是两条之和。
- **N-3** `test_task_repo_lineage.py:320` 的用例名声称"第二段合并进库里的那一行"，实际是**调用方传入已合并的那份**再写回；
  它不测 `_merge_model_meta`（测那段的是同文件自证的阳性对照）。
- **N-4** `test_task_repo_lineage.py:284`：`compiled.count("task_id") >= 2` 太弱（用例名说 exactly one row），
  `WHERE` 里多一个非主键条件也照样绿。

---

## 4. 未能验证的项（如实列出，不推测填空）

1. **报告 §2.2 的 13 条红原始输出**：无法复现（我得到 18 failed，且换一种探针组合又对不上报告清单）。
   我不宣称"报告造假"，只宣称：**该清单在报告给出的配方下不可复现**，且我看不出还有哪种
   "四个符号都让用例走到各自失败点"的探针组合能同时满足"§2.2 的 13 条"与"5 条既有管道用例仍绿"。
2. **报告 §2.1 第一次红灯**：我没有回到实现前的树上重跑（会产生一次 worktree 检出），
   故只核对了**文本自洽性**（`ImportError: cannot import name 'model_meta_update_statement'` 与
   `test_task_repo_lineage.py:62` 的 import 逐字对应，成立）。
3. **`task-7-report.md` 里 §11.7 引用命令 `git show --numstat 6fd77d0` 的历史输出**：我未逐字重跑该历史命令
   （只需 `def` 数对账，我用 HEAD 与 `59a4671` 两个版本实测 `34→35` 予以旁证）。
4. **`tests/structural/test_no_manual_review_writes.py` 的机制**：我确认它存在且被 R6 引用，但未逐行复核它如何机械守着（与本任务的改动无关）。
5. **简报里「`task-7-report.md`（+713/−6）」这一写法**：实测单文件是 `+64/−6`，`713/6` 是**提交 2 两份文档的合计**。
   我按"合计"理解并核对一致，未把它当成交付缺陷（若简报本意是单文件，则简报数字有误）。

## 附录 A · `validity` 四格探针（我自己重跑，`tests/support/db_sandbox.py` 的 sqlite 沙盒）

```
=== (1) raw-SQL insert with out-of-enum validity ===
raw insert: OK (dirty row accepted)
=== (2) raw-SQL read back ===
raw read: NOT_A_VALIDITY
=== (3) OcrRepo.get_by_id (ORM read path) ===
ORM read failed: LookupError 'NOT_A_VALIDITY' is not among the defined enum values.
  Enum name: ocr_result_validity. Possible values: VALID, EXPIRING, EXPIRED, UNKNOWN
=== (4) Core（类型化 Table 列）UPDATE ===
Core (typed column) update failed: StatementError (builtins.LookupError) 'ALSO_BAD' is not among
  the defined enum values. Enum name: ocr_result_validity. Possible values: VALID, EXPIRING, EXPIRED, UNKNOWN
```

（我第一版第 ④ 格用**裸 `text()`** 写，结果是"无错"——这恰好反证了报告的口径：
绑定期 `LookupError` 只在 **ORM/Core 类型化列**路径上，裸 SQL 绕得过。）

## 附录 B · 本次用过的全部变异/探针（均已还原，最终 `git status --porcelain` 空）

| # | 对象 | 变异 | 结果 |
|---|---|---|---|
| 1 | `src/.../ocr_service.py:585` | 去掉 `identity_meta.pop(...)` | **3 failed / 1507 passed**，三条名与勘误①一致 |
| 2 | `tests/api/test_ocr_pipeline.py::_assert_lineage_has_both_segments` | 加"键集合恰好 + 无 snake_case"探针 | 3 passed ⇒ 库行恰好 5 个 camelCase 键 |
| 3 | `tests/api/test_ocr_pipeline.py` | 还原（`git checkout --`） | 干净 |
| 4 | `src/.../api/tasks.py::_load_in_session` | 忠实反转读取序 | **2 failed**（新判据 + 既有判据） |
| 5 | `src/aicore/service/habit/_zz_review_probe_*.py`（4 个临时模块，逐个删） | 真违规 / 报告 R5 例子 / 拆前缀形态 | **2 failed** / **1 failed** / **12 passed** |
| 6 | `tests/unit/test_habit_lineage.py::_scan_names` | `return False`（弄瞎尺子） | **1 failed / 11 passed** |
| 7 | `tests/api/test_task_poll.py:892` | `expected_ok="4003"` → `"4004"` | **1 failed**（`与库里的列值不符`）⇒ 真 FAILED 档有刻度 |
| 8 | `src/.../{task_repo,ocr_service,query}.py` 4 个符号 | `raise NotImplementedError` 探针（复现报告 §2.2/§2.3） | **18 failed / 24 passed**（命令 A）与 **18 failed / 12 passed**（命令 B） |
| 9 | `tests/api/_zz_old_{task_poll,pipeline}.py`（临时文件，已删） | 收集 `59a4671` 版本的用例数 | task_poll `35`、pipeline `17` |
