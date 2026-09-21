# Task 9 报告 · 验收 AC-M1.11「OCR 结果可追溯」+ 本组收口（`tasks.md` 5.8）

> 分支 `feature/aicore-ocr-k01` · 起点 `a16b0ab` · 解释器一律 `services/aicore/.venv/Scripts/python.exe`
> （`lint-imports` 用同目录的 `.exe`；`PYTHONUTF8=1`；门禁**逐条单跑、无并发**）。
> 本报告里所有"原始输出"都逐字来自 `evidence/task9-*.txt`（命令与工作目录见各节），**不是复述结论**。

---

## 1. 交付物（逐字）

### 1.1 提交

| # | SHA | 内容 | 数字 |
|---|---|---|---|
| 1 | `5d13c1b` | `feat(aicore): Task 9 四段可追溯真库判据 + R40 收口（判据修复与自证）` | 9 files, **+1416 / −29** |
| 2 | `89ad47d` | `feat(aicore): 补 Task 3 F13 判据——取图失败时 Provider 零外发（含真源码变异自证）` | 1 file, **+186 / −0** |
| 3 | 见 `git log`（本报告 + 证据 + Task 8 报告更正） | `docs(aicore): Task 9 报告 + 证据 …` | 见 §1.4 |

**交付级 `git diff --shortstat a16b0ab 89ad47d` = `9 files changed, 1602 insertions(+), 29 deletions(-)`。**

### 1.2 `git diff --numstat a16b0ab 89ad47d`（逐字）

```
1	1	services/aicore/src/aicore/core/task_runner.py
3	2	services/aicore/src/aicore/service/ocr_service.py
431	12	services/aicore/tests/api/test_ocr_pipeline.py
9	1	services/aicore/tests/api/test_task_poll.py
855	0	services/aicore/tests/integration/test_ocr_pipeline_mysql.py
46	0	services/aicore/tests/support/er_doc.py
171	9	services/aicore/tests/unit/test_habit_lineage.py
68	2	services/aicore/tests/unit/test_ocr_match.py
18	2	services/aicore/tests/unit/test_task_repo_lineage.py
```

### 1.3 逐文件性质（含"为什么动它"）

| 文件 | 性质 |
|---|---|
| `tests/integration/test_ocr_pipeline_mysql.py` | **新建**：AC-M1.11 四段串联（真 MySQL）+ 幂等字面判据 + 越权 + 主判据的变异自证 |
| `tests/support/er_doc.py` | **新建**：`er.md` §6.1 键清单的**现读**助手（解析只写一份；R40-3 的"权威来源现读"） |
| `tests/api/test_ocr_pipeline.py` | **改**：血缘判据加"键集合恰好"+ 键集合自证（R40-3/M-6）；`_needs_manual_review` 加**空字段集**那一格与变异（Task 6 F1）；`_payload_is_unreadable` 快照缺失支判据（Task 6 F6）；**F13** 取图失败零外发判据 + 自证；Task 3 M-3 的文案更正 |
| `tests/unit/test_habit_lineage.py` | **改**：`_docstring_nodes` 排除修好（`id(node)`）+ 判据本体抽函数 + "docstring 提及不判违规"的判据与变异自证（R40-1/M-1） |
| `tests/unit/test_ocr_match.py` | **改**：纯度守卫补 `time` 家族（import 判据 + 两个变异样本 + `datetime.time` 正向对照）（Task 4 M-1） |
| `tests/unit/test_task_repo_lineage.py` | **改**：`WHERE` 判据收紧（不再是 `count("task_id") >= 2`）（Task 8 N-4） |
| `tests/api/test_task_poll.py` | **改**：M-3 的失效用例名改成合并后的真名（R40-2）；N-1 的就地登记（说明为何**不改**） |
| `src/aicore/service/ocr_service.py` | **改**：两处"类 docstring §二之二"改成"**模块** docstring"（Task 3 M-2，纯文档） |
| `src/aicore/core/task_runner.py` | **改**：同一处口径错误（`:1308` 的"类 docstring"）（同上，纯文档） |
| `docs/.../task-8-report.md` | **改**：4 处就地更正（§2.2/§2.3 的 13 failed **撤回**、§3.1、§R5、§R8 + N-1..N-4），原内容**保留不删** |

**MUST NOT 读成"改了功能代码"**：`src/` 的两处改动**只有文档字符串**（`1:1` 与 `3:2` 的行数差异，
其中 `3:2` 是两句注释改写）。功能行为一行未改。

---

## 2. AC-M1.11 的取证（`tasks.md:107` 逐字四段）

> 验收原文：「任务可追溯至所用通道 / 模型版本 / Prompt 版本 / 阈值快照，且能回溯到纠错留痕；
> 验证：以一次完整 OCR 任务取证（**任务 → 结果 → 血缘 → 纠错记录**）四段可串联」

### 2.1 怎么取证（真库、真路由、真处理器）

命令（工作目录 `services/aicore`）：

```
& .\.venv\Scripts\python.exe -m pytest tests/integration/test_ocr_pipeline_mysql.py::test_ocr_task_is_traceable_across_four_segments `
    -q -o addopts="" -m integration -s -p no:cacheprovider
```

链路：`POST /aicore/ocr`（**真路由** → 真 MySQL 落 `ai_task_YYYYMM`）→ 真 `TaskRunner.execute`
（真 `SqlTaskLeaseStore` 领取那一行）→ 真 `OcrTaskHandler.handle`（读载荷 + 阈值快照 → 脱敏 →
Mock 通道 → 写 `ocr_result_YYYYMM` + 血缘合并写回）→ 四段逐段从库里读回。

### 2.2 原始输出（`evidence/task9-four-segment-ac-m1-11.txt`，逐字）

```
=== AC-M1.11 四段取证（真 MySQL）===
段① 任务: {'task_id': 'task_202609701d2f6620db4ca687d0d', 'type': 'OCR', 'status': 'SUCCEEDED', 'progress': 100, 'physical_table': 'ai_task_202609'}
段② 结果: {'task_id': 'task_202609701d2f6620db4ca687d0d', 'physical_table': 'ocr_result_202609', 'fields_json': [{'value': '44030592******9983', 'fieldName': '统一社会信用代码', 'confidence': 0.8231}, {'value': '示例市示例检测有限公司', 'fieldName': '名称', 'confidence': 0.9504}, {'value': '赵**', 'fieldName': '法定代表人', 'confidence': 0.969}, {'value': '2026-01-04', 'fieldName': '有效期至', 'confidence': 0.8231}, {'value': '食品销售；食品销售（依法须经批准的项目除外）', 'fieldName': '经营范围', 'confidence': 0.9504}], 'validity': 'EXPIRED', 'category_match': False, 'needs_manual_review': True, 'suggestions_json': ['证照已过期，请人工核对', '缺少申报类目，类目比对已转人工']}
段③ 血缘: {'model_meta': {'channel': 'OCR', 'provider': 'mock', 'thresholds': {'high': 0.9, 'medium': 0.7}, 'modelVersion': 'mock-ocr-v1', 'promptVersion': 'mock-prompt-v1'}, 'documented_keys': ['channel', 'modelVersion', 'promptVersion', 'provider', 'thresholds']}
段④ 纠错记录: [{'correction_id': 'cor_3ce0ced4d3064805b29d71ec4313', 'task_id': 'task_202609701d2f6620db4ca687d0d', 'field_name': 'validUntil', 'ai_value': '44030592******9983', 'human_value': '2030-12-31', 'confidence': '0.72', 'corrected_by': '王*员', 'physical_table': 'ocr_correction_202609'}]
.
1 passed in 0.36s
```

（同日最终修订上重跑：`1 passed`，输出内容逐字相同；文件是重跑后的那一份。）

### 2.3 四段各自的**判据**（不是"打印出来就算数"）

| 段 | 断言（判据本体 `_assert_four_segments_are_chained`） |
|---|---|
| ① 任务 | `type == "OCR"`；`status == "SUCCEEDED"` 且 `progress == 100`、`finished_at` 非空；`input_json` **逐字**等于请求的三个键；`model_meta.thresholds` **等于受理侧同一来源现算的那一份**；`shard.month == task_id` 内嵌月 |
| ② 结果 | 用**生产读路径** `OcrRepo.get_by_id(shard=…)` 读回；`fields_json` 非空且每条**键集合恰好**是 `{fieldName,value,confidence}`；`validity` 落在四值枚举；`category_match` 为假（Q2-A 诚实降级）；`needs_manual_review` 是布尔 |
| ③ 血缘 | 库行的键集合**恰好**等于**现读** `er.md` §6.1 的五个 camelCase 键；执行期四键等于**这次调用的通道身份**；`thresholds` 仍是受理期冻的那一份 |
| ④ 纠错记录 | `CorrectionRepo.insert` 构造一行（**同月物理外键** ⇒ 插得进就证明同分片）+ `list_by_task` 读回；**四段的 `task_id` 全等** ⇒ 串联成立 |

期望值来源（MUST NOT 从被测实现反推）：阈值快照 = `Settings` 经 `confidence_thresholds` 现算；
通道身份 = `spy_provider.model_meta()`（真 Mock 通道）；键集合 = **现读 `er.md` §6.1**。

### 2.4 🔴 第四段：在 M1 **没有生产写入口**（如实登记，MUST NOT 读成已闭环）

`tasks.md:6.1` 的**缺口登记**已定档（非本任务新发现）：

- `ocr_correction` 在 `services/aicore/docs/openapi.yaml` 里**没有任何接口**；
- 契约里唯一写"人工复核结论"的是 **M2 的** `POST /aicore/vision/reviews/{reviewId}/verdict`
  （`openapi.yaml:353-356`，标注 `【M2 · K-03】`）⇒ **M1 的接口清单里没有人工核验结果的写入口**。

故第四段在本任务里是**测试数据驱动**的（与第 4 组 `handlers={}` 同形）：
它证明「**四段可串联**（数据模型 / 外键 / 查询能力就位）」，
**不**证明「人工核验回流已可用」。落点仍归 `tasks.md:6.1` 的两条分支
（① 补 M1 写入口——按「`openapi.yaml` 为接口唯一可手改源」**先改契约再改代码**；② 按"机制 + 结构性断言 + 测试驱动"验收）。

**本轮 MUST NOT 也没有**为此新增接口 / 响应字段 / 常量（`git diff` 里 `openapi.yaml` 零改动）。

---

## 3. R40 清单逐条处置

### 3.1 R40-1 · `test_habit_lineage.py` 的 docstring 排除恒不生效 —— **已修 + 配判据**

- **修法**：`if node in docstrings:` → **`if id(node) in docstrings:`**（`_docstring_nodes` 存的是 `id()`），
  并把扫描逻辑抽成**判据本体** `_task_table_literal_offenders(tree, *, filename)`（原用例改调它）。
- **新判据**：`test_docstring_mentions_of_the_task_table_are_not_violations`，三段齐全（内存变异，文件从不被写）：
  ① 变异体（修复前写法）在"只有 docstring 提及"的合成源码上报出的行号**恰好是 {1,5}**（两条 docstring）
  ——"排除恒不生效"的直接证据；② 阳性对照 A：真实现对"代码里真有字面量"的源码**仍报违规**（尺子有刻度）；
  阳性对照 B：真实现对 docstring-only 源码给出 `[]`；③ 同一句 `pytest.raises` 判红在**该红的那一条**上。
- **证据**：`tests/unit/test_habit_lineage.py` **13 passed**（原 12 + 1），见 §6.1 的默认段门禁。

### 3.2 R40-2 · `test_task_poll.py:1958` 引用已不存在的用例名 —— **已修**

改成合并后的**真名** `test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http`
（并注明"此前引的是合并前那个已不存在的名字"）。全仓 `def` 命中数：旧名 0、新名 1（`test_task_poll.py:2087`）。

### 3.3 R40-3 · 端到端血缘判据未校验 `model_meta` 键集合 —— **已补 + 自证**

- `_assert_lineage_has_both_segments` 现在**先**断言
  `set(model_meta) == set(model_meta_keys_from_er_md(ER_MD))`（**现读** `er.md` §6.1，不抄常量）。
- 解析只写一份：`tests/support/er_doc.py`（避免同一份文档解析在测试里各写一遍而漂移）。
- **新自证**：`test_the_lineage_key_set_criterion_discriminates` —— 真源码**内存变异**
  （`_merge_model_meta` 多写一个 `model_version` 别名）+ 真链路写库：
  ① 变异体的合并产物是 `er.md` 五键 + 别名（独立断言）；② 阳性对照：真实现那一行键集合**恰好**五键；
  ③ 把**变异体写进库的那一行**喂给同一份判据 ⇒ 必抛，且红在"键集合必须**恰好**相等"；
  ④ 反向对照：变异体那一行的五键**值全对**（红因不可能是"什么都没写"）。
- **R38 现场红灯证据**（一次性外部探针把 `er.md` 的键清单多报一个键，用完即删；文件在任何时候都不被写）：
  - 沙盒端到端：`evidence/task9-red-A-sandbox-lineage-keyset.txt`
    → `1 failed in 0.31s`，`AssertionError: ai_task.model_meta 的键集合是 [...5 键...]，而 er.md §6.1 记的是 [...6 键...]——键集合必须**恰好**相等`（**断言失败**，非收集/导入错误；venv 解释器）。
  - 真库四段：`evidence/task9-red-B-integration-four-segment.txt`
    → `1 failed in 0.37s`，`AssertionError: 段③ ... 键集合必须**恰好**相等`（红在**段③**）。

### 3.4 R40-4 · `task-8-report.md` 报告更正 —— **已就地更正（原内容保留不删）**

| 项 | 处置（都在 `task-8-report.md` 里加了带 🔴 标记的更正块） |
|---|---|
| §2.2「13 failed」 | **撤回**：给出"不可复现"的两条实测（§2.2 配方 `18 failed, 24 passed, 2 deselected`；§2.3 配方 `18 failed, 12 passed, 2 deselected`）+ 两条命令文件集合不同却称同一清单；**代码不回退**（同一声张已由评审者用真变异在另 4 条路径证到）；证据换成**常驻的内存变异自证**（§3.3 与本报告 §2.5 的清单） |
| §2.3「可复现配方」 | **作废**（原句保留）：它复现不出 §2.2 的清单；且它要求临时改 3 个生产文件，与本组"变异一律内存编译"的纪律冲突 |
| §3.1「既有 Task 5 判据变红」 | 就地更正：**实测那批仍绿**（该用例只经 `_load_payload` 读快照、不走写回路径）⇒ 正确论据是"**必须自带端到端判据**" |
| §R5 例子写错 | 就地更正：原举例 `+ "ai_task" +` **会红**；真盲区是**拆前缀** `"ai_" + "task"`（实测 12 条全绿），且运行时 driver 只 import 两个模块名 ⇒ 包内新增兄弟模块也不在覆盖内 |
| 收集数口径 | 就地更正为**实测**：`def 34→35`、收集数 **35→36**；「参数化扩了一档」不成立（`@pytest.mark.parametrize("error_code", ["4003","5002"])` 前后**各一条、未变**）——`git show 59a4671:<file>` 与 HEAD 逐条对照 |
| N-1 `isinstance(str)` 恒真 | 就地更正 + **代码里就地登记为何不改**（提到相等断言之前会改变既有自证 `:901` 的判红条款，属改既有判据） |
| N-2「18 条语句」 | 就地更正：**剥掉 docstring 后单个函数体是 8 条顶层语句**（AST 计 10 条 `stmt`）。实测命令：AST walk 该函数 ⇒ `len(body)=9`（含 docstring）、`stmt` 总数 11（含 docstring） |
| N-3 merge 用例名过宽 | 就地更正（如实登记：它写的是"调用方传入已合并的那份"，不测 `_merge_model_meta`）；**不改名**（会牵动台账/评审引用） |
| N-4 `count("task_id") >= 2` 太弱 | **已修**：切出 `WHERE` 子句，断言等值条件**恰好一个**、且不含 `status`/`account_id` |

### 3.5 R40-5 · `tasks.md` 两处"过期登记" —— **结论（未改 `tasks.md`，按指令只给结论）**

**① `tasks.md:53`（4.10 缓期登记）**：登记称"仓库内已有会自己过期的 in-repo 判据把它挂住：
`tests/api/test_confidence_grading.py::test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet`"。

- **核实结果**：该判据**已在 Task 3 按设计删除**（全仓 `def` 命中 0；`test_confidence_grading.py` 今天的用例集合里没有它）；
  它缓期的"分级端到端"**已由 Task 7 交付**。
- **替代判据的落点**（`tasks.md:53` 应指向这三处，登记文字由控制者改）：
  1. `tests/api/test_ocr_pipeline.py::test_pipeline_writes_one_ocr_result_row_with_desensitized_values`
     —— 真通道 → 真落库的端到端（Task 3 交付）；
  2. `tests/api/test_ocr_pipeline.py::test_output_carries_confidence_and_manual_review_is_always_set`
     —— **①`ocr_result.needs_manual_review` 与 ②分级所依据的 `confidence` 随输出返回**两条端到端断言
     （该用例 docstring 逐字写着"那条登记已删"）；
  3. Task 7 的轮询判据 `tests/api/test_task_poll.py::test_succeeded_ocr_task_returns_the_full_ocr_result_shape`
     —— `GET /aicore/tasks/{taskId}` 上 `result` 与库里那一行 + 契约形状逐字相符。
- ⇒ **结论：登记过期**（判据已删、缓期项已交付），替代落点如上。`tasks.md` 文字由控制者统一改（我按指令未动它）。

**② `tasks.md:51`（4.9 缓期登记）**：登记称"第 5 组处理器落地后 MUST 补「真 Provider 调用计数不增加」的断言"。

- **核实结果**：本轮开工前**没有补**——`test_ocr_submit.py` 数的是**处理器**调用次数、
  `test_ocr_pipeline.py` 数的是**单任务**的通道次数，没有"同键重提 ⇒ 真通道计数不增加"的判据。
- **本轮补上了**：`tests/integration/test_ocr_pipeline_mysql.py::test_duplicate_submit_does_not_create_a_second_task_or_result`
  —— 真 MySQL + 真通道计数：受理前 `call_count == 0`；同键第二次提交后库里**恰好一行** `ai_task`；
  驱动一轮后 `ocr_result` 里**恰好一行**结果、且 `provider.call_count == 1`；
  阳性对照：**换一个幂等键确实会新建一行**（"只有一行"不是因为没写库），且新键提交**不触发**通道调用。
  ⇒ **缺口已闭**，落点即上（`tasks.md:51` 的文字由控制者改）。

### 3.6 R40-6 · 本组累计 Minor 终审分诊 —— 见 §4

---

## 4. Minor 终审分诊表（来源 / 一句话 / 严重度 / 本轮处置）

> 口径：**未闭项**入表；"已闭"的是本轮或此前修复轮/复审已确认关闭的。
> 处置只有三种：**已修** / **明确不改（给理由）** / **归后续组**。

| # | 来源 | 一句话 | 严重度 | 本轮处置 |
|---|---|---|---|---|
| 1 | T1 M-1 | `test_ocr_submit.py:497` 一行 parametrize 被压成一行（`ruff format --check` 想还原） | Minor | **明确不改**：本仓的排版门是 `ruff check`（无 `format --check` 门）；改它只动格式、无判据收益 |
| 2 | T1 M-2 | 迁移缺 `AFTER idem_key` ⇒ 老月表列序在表尾、与新建月表不一致且无判据守 | Minor | **归后续组**（第 3 组）：改列序要真库迁移 + 需新判据，非本任务范围 |
| 3 | T1 M-3 | 报告 §4 自证 B 行点名判据错 | Minor | **已闭**：Task 1 修复轮已同源更正（本轮复核确认） |
| 4 | T1 M-4 | `docs/er.md:4` 依据文档仍写 PDD v1.19 | Minor | **归后续组**（`14.4` 文档口径同步）：改 `er.md` 头部版本行须按 db-design 规范同步 README/PDD |
| 5 | T1 M-5 | 迁移筛选表达式无离线判据（只有真库间接证据） | Minor | **归后续组**（第 3 组）：补离线判据需造迁移夹具，属该组范围 |
| 6 | T1 M-6 | `:635-636` docstring 仍称变异插在 `snapshot_of` 构造实参 | Minor | **已闭**：Task 7 修复轮已就地更正；本轮复核 `:1439-1458` 与实际类体锚点一致 |
| 7 | T2 N-1 | 报告 §9.5 的原始输出来自中间态（数字对不上终态） | Minor | **归后续组**（`task-2-report.md` 不在本工单 Files 内；控制者决定是否补更正块） |
| 8 | T2 N-2 | 变异锚点耦合生产源码逐字排版（`ruff format` 会让锚点失配） | Minor | **明确不改**：方向安全（锚点漂了会**显式红**在"锚点恰好 1 次"自检上）；且本仓无 format 门 |
| 9 | T2 N-3 | 清单守卫措辞应收紧为「`_CRITERIA` 的 10 条」 | Nit | **明确不改**：评审已判"标注足够（两处 ⚠️ 不声称行为判别力）"；改它只是文风 |
| 10 | T2 N-4/N-5 | 断言清点差异（被既有断言蕴含） | Nit | **明确不改**：已蕴含，改动无判别力收益 |
| 11 | T3 M-1 | R25 的 WARNING 分支排在 `category_match` 短路之后 ⇒ M1 实链路不产生 | Minor | **明确不改**（依裁定 **R28**）：不可达是 M1 不变量的产物（类目恒假），严格重排只值 1 行日志、不改变对外行为；M2 类目比对落地后自然可达 |
| 12 | T3 M-2 | `ocr_service.py` 把 `task_runner` 的**模块** docstring §二之二 说成"类 docstring" | Minor | **已修**：`ocr_service.py` 两处 + `task_runner.py:1308` 一处，改成"模块 docstring" |
| 13 | T3 M-3 | `test_ocr_pipeline.py` 失败消息把 0.4/0.3 标成"高阈值快照" | Minor | **已修**：改"**低**阈值快照（0.4/0.3）"（断言本身未动） |
| 14 | T3 F7 | `RunnerHarness.last_error_code` + `_CodeRecordingRunner` 是死代码 | Minor | **明确不改**：删它会移除"记录处理器抛出的业务码"这条夹具能力（第 6/11 组补判据时要用）；Task 3 已交付并经复审 |
| 15 | T3 F8 | 悬空池调用点计数 6→8（报告登记未修） | Minor | **归后续组**：属报告/结构统计口径，不是判据缺口 |
| 16 | T3 F9 | `_SandboxSessionFactory.dispose()` 不可达 | Minor | **明确不改**：它是"组合根关停只释放自己创建的那个对象"的形状证明，注释已写明 |
| 17 | T3 F10 | 报告 §5 变异计数 7 处实为 6 处不同变异 | Minor | **归后续组**（报告侧；`task-3-report.md` 不在本工单 Files 内） |
| 18 | T3 F11 | R22 的"落 `SUCCEEDED`"只被间接断言 | Minor | **明确不改**：既有 `test_empty_fields_are_success_with_manual_review_not_channel_failure` 已断言"有结果行 + 转人工"；本轮另补了 `_needs_manual_review` 判据 0 的**直接**判据（见 #31） |
| 19 | T3 F12 | `test_main_assembly.py` 的池判据只断言两处关键字名存在 | Minor | **明确不改**：同文件 `test_cpu_pool_is_built_once_and_shared_with_both_sides` 已有更严的源码级判据 + 裸构造器变异 |
| 20 | T3 F13 | **取图失败**时"不得调 provider"无用例（M1 真实部署唯一路径） | Minor（红线覆盖） | **已修**：新增 `test_provider_is_never_called_when_the_image_cannot_be_fetched`（真 `InMemoryImageSource` + 未登记键 ⇒ 生产 fail-closed 分支：`4003` + `reason=image-source-missing` + **零外发**）+ `test_fetch_failure_criterion_discriminates`（真源码变异：把"先取图后外发"反转成"先外发**原图键**" ⇒ 判据必红） |
| 21 | T3 F14 | docstring 用第一人称记录"本条不被当作分级链路的唯一证据" | Nit | **明确不改**：属文风；删掉反而丢失"判据边界"的信息 |
| 22 | T4 M1 | 纯度守卫漏 `time.time()` / `time.localtime()` / `from time import time` | Minor | **已修**（进度台账点名"并入 Task 9"）：加 `_FORBIDDEN_CLOCK_MODULES={"time"}` + `find_forbidden_clock_imports`（import 判据，避免 `datetime.time` 假红）+ 2 个变异样本 + 1 条正向对照 |
| 23 | T4 M2 | 报告 §4.1 的 10 行探针不可逐字复核 | Minor | **归后续组**（报告侧，历史探针已删；证据形式与 R38 同族问题） |
| 24 | T4 M3 | `test_settings_is_the_threshold_source` 自称"出处判据"偏宽 | Minor | **明确不改**：真正的接线判据在 Task 3/7（本轮 §3.3 的键集合判据亦覆盖），改名/改写无收益 |
| 25 | T4 M4 | brief「90 天」的字面读法争议 | Minor | **已闭**：已在 R24-2 改计划（工件侧），无剩余动作 |
| 26 | T5 F1 | `test_ocr_contract.py:6` 写"契约四条"而列了 5 条 | Minor | **归后续组**：`test_ocr_contract.py` 不在本工单 Files 内；纯文案 |
| 27 | T5 F2 | `api/ocr.py` 仍逐字引用已过时的 `openapi.yaml` 行号 | Minor | **归后续组**：行号引用会持续漂移（R31 已修过一次）；正确修法是改成按键名定位，属第 14 组文档同步 |
| 28 | T5 F3 | `test_ocr_contract.py:542-544` 的"两次挂载 endpoint 非同一对象"与实测相反 | Minor | **归后续组**（同 #26 文件；改断言口径需重跑其自证） |
| 29 | T5 F4 | 报告 §7.2 的"自我更正 1"成因说（见 R32） | Minor | **归后续组**（报告侧；R32 已定"自我更正也是判据"，由控制者决定是否再更正） |
| 30 | T5 F5 | `:824` 的 monkeypatch 对被断言对象无效 + 夹具未用 | Minor | **归后续组**（同 #26 文件；属"判据钉不住"类，需连同 F3 一起修） |
| 31 | T5 F6 | §7.3 两处表述不实 | Minor | **归后续组**（报告侧） |
| 32 | T5 F7 | R31 判据的两条下游红分支无常驻证据 | Minor | **归后续组**（补常驻变异会动 `test_ocr_contract.py`，超出本工单 Files） |
| 33 | T6 F1 | 判据 0（空字段集 ⇒ 转人工）无直接判据，M1 被类目短路遮蔽 | Minor | **已修**：`test_needs_manual_review_judgment_has_discriminating_power` 加第 1 格（`category_match=True` + 空字段集）+ 第 3 个变异体"去掉空字段集判据"（四格期望值随之更新） |
| 34 | T6 F2 | "最弱字段够不够可信"的谓词写了两遍 | Minor | **明确不改**：`_payload_is_unreadable` 与 `_needs_manual_review` 的**语义不同**（前者答"图可不可读"、后者答"要不要转人工"），共享 `_snapshot_thresholds` 与 `classify_confidence`；合并会造出第二个含义模糊的谓词 |
| 35 | T6 F3 | 低置信档沿用"图像不可辨识，建议重新上传"，与"字段已识别出"不符、两档在 `suggestions_json` 不可分 | Minor（用户可见文案） | **归后续组**：改文案属**产品可见行为**（`spec.md:54` 的"在适用时"），须先定档文案与是否新增区分标记；不在收口任务里擅自改 |
| 36 | T6 F4 | 报告称"`_mutant_namespace` 不支持跨函数变异"概括过头 | Minor | **归后续组**（报告侧） |
| 37 | T6 F5 | 报告称"`MANUAL_REVIEW_SUGGESTION` 常量未保留"——该常量从未存在 | Minor | **归后续组**（报告侧；已在 Task 6 交回时如实收口） |
| 38 | T6 F6 | `_payload_is_unreadable` 的快照缺失支无判据 | Minor | **已修**：新增 `test_payload_unreadable_covers_the_missing_snapshot_branch`（判据本体 `_assert_no_retry_advice_without_a_snapshot` + 真源码变异"缺失支改成 True"⇒ 判据必红） |
| 39 | T6 F7 | `test_ocr_degrade.py:574` docstring 承诺"库里确实多一行 PROCESSING"，用例体未断言 `ai_task` 行 | Minor | **明确不改**（本轮来不及做，如实登记）：补它要给该文件加一个裸 SQL 读行助手；已登记为缺口，MUST NOT 读成已验 |
| 40 | T6 F8 | FAILED/`error_code` 落库不在该文件断言（由集成用例覆盖，仅登记不算缺陷） | Minor | **明确不改**：评审自己写明"仅登记不算缺陷" |
| 41 | T7（4 Minor + 3 Nit） | R39 折进 Task 8 的那些（含"FAILED 分支恒真"必须真修的一条） | Minor×4 / Nit×3 | **已闭**：Task 8 已逐条处置（`task-8-report.md` §4.5 逐行列出落点与证据），`review-task-8.md` Q6 复核 `ADDRESSED`；其中 N-1 类（恒真）由 #47 承接 |
| 42 | T8 M-1 | `_docstring_nodes` 的排除恒不生效（假红隐患） | Minor | **已修**（= §3.1 / R40-1） |
| 43 | T8 M-2 | 报告 §3.1 误称去掉 `pop` 会让**既有** Task 5 判据红 | Minor | **已修**（报告就地更正，= R40-4） |
| 44 | T8 M-3 | `:1958` 引用不存在的用例名（R39 只修了一半） | Minor | **已修**（= §3.2 / R40-2） |
| 45 | T8 M-4 | R5 的例子错，真实盲区更大 | Minor | **已修**（报告就地更正，= R40-4） |
| 46 | T8 M-5 | 报告 §1.3 / R8 的收集数口径错 | Minor | **已修**（报告就地更正 + 实测 `def 34→35`、收集数 `35→36`，= R40-4） |
| 47 | T8 M-6 | 端到端判据不校验 `model_meta` 键集合 | Minor | **已修 + 自证**（= §3.3 / R40-3） |
| 48 | T8 N-1 | `test_task_poll.py:738` 的 `isinstance(..., str)` 恒真 | Nit | **明确不改 + 代码里就地登记**：提到相等断言之前会改既有自证 `:901` 的判红条款（属改既有判据）；理由写在代码注释里 |
| 49 | T8 N-2 | "18 条语句"口径错 | Nit | **已修**（报告就地更正 + 实测 8/10） |
| 50 | T8 N-3 | merge 用例名过宽 | Nit | **明确不改**：改名会牵动台账/评审引用；已在报告中如实登记它到底测什么 |
| 51 | T8 N-4 | `count("task_id") >= 2` 太弱 | Nit | **已修**：`WHERE` 子句只允许一个等值条件且不含 `status`/`account_id` |

**分布**：已修 **14** 条（#12/13/20/22/33/38/42/43/44/45/46/47/49/51）、
明确不改 **16** 条（#1/8/9/10/11/14/16/18/19/21/24/34/39/40/48/50）、
归后续组 **17** 条（#2/4/5/7/15/17/23/26/27/28/29/30/31/32/35/36/37）、
已闭 **4** 条（#3/6/25/41）。合计 **51** 行（T3 的 F7~F14 逐条入表）。

---

## 5. 门禁原始输出（各一次，逐条单跑，无并发；均在交付修订 `89ad47d` 上）

| # | 命令（工作目录 `services/aicore`） | 原始输出（逐字） | evidence |
|---|---|---|---|
| 1 | `python -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider` | `1515 passed, 13 skipped, 68 deselected, 8 warnings in 82.45s` · exit **0** | `task9-default.txt` |
| 2 | `python -m pytest -q -o addopts="" -m integration -p no:cacheprovider` | `68 passed, 1528 deselected in 47.05s` · exit **0** | `task9-integration.txt` |
| 3 | `python -m pytest -q -o addopts="" -p no:cacheprovider`（**混跑**） | `32 failed, 1551 passed, 13 skipped, 8 warnings in 131.11s` · exit **1**（见 §5.1） | `task9-mixed.txt` |
| 4 | `python -m ruff check .` | `All checks passed!` · exit **0** | `task9-ruff.txt` |
| 5 | `python -m mypy --strict src` | `Success: no issues found in 62 source files` · exit **0** | `task9-mypy.txt` |
| 6 | `.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` · exit **0** | `task9-lintimports.txt` |
| 7 | `python -m pytest --cov --cov-report=term-missing -p no:cacheprovider` | `Required test coverage of 80.0% reached. Total coverage: 96.74%` + `1515 passed, 13 skipped, 68 deselected` · exit **0** | `task9-coverage.txt` |

**与基线对照**（基线：默认段 `1510/13/64`、集成段 `64 passed`、ruff/mypy(62)/4 契约全绿）：

- 默认段 **+5 passed**（`test_habit_lineage` +1；`test_ocr_pipeline` +4：键集合自证、F6 判据、F13 判据与自证）、
  **deselected 64 → 68（+4 = 新集成文件的四条）**；
- 集成段 **64 → 68**（同为那四条）；
- 覆盖率 **96.74% ≥ 80%**（`fail_under=80` 的口径：`[tool.coverage.run] source=["src/aicore"]`，
  `omit = main.py + 三个真实通道模块`；命令用 `--cov` 无参 ⇒ 取该配置）。

### 5.1 混跑红灯：**已定位根因，且证明与本任务改动无关**（如实登记，未用 ignore 充绿）

原始输出在 `task9-mixed.txt`（**32 failed**），诊断原文在 `task9-mixed-run-diagnosis.txt`。三条证据：

1. `32 failed` 的**全部**形态是"日志/流捕获为空"（`caplog.text == ''`、`len(records) == 0`、
   `capsys.readouterr().err == ''`）——不是断言逻辑错；
2. **`--ignore=tests/integration/test_ocr_pipeline_mysql.py` 复跑仍 `32 failed`**（`1545 passed`）
   ⇒ 与 Task 9 新增的文件无关；
3. 逐文件配对定位到**唯一**触发者 `tests/repository/test_migration.py`（`1 failed, 20 passed`；其余 8 个 repository 文件全绿），
   根因探针（一轮命令，无副作用）逐字：

```
$ python -c "import logging; from logging.config import fileConfig; from alembic.config import Config; cfg=Config('alembic.ini');
    print('before:', logging.getLogger('aicore').disabled, ...);
    fileConfig(cfg.config_file_name);
    print('after fileConfig:', ...); logging.getLogger('aicore').setLevel(logging.DEBUG);
    print('after setLevel:', ..., 'isEnabledFor(WARNING)=', ...)"
before: False False
after fileConfig: True True
after setLevel: True isEnabledFor(WARNING)= False
```

**机制**：`deploy/sql/migration/env.py:60` 调 `fileConfig(config.config_file_name)`，其默认
`disable_existing_loggers=True` 把**所有**未出现在 `alembic.ini [loggers]` 里的既有日志器
（含 `aicore` / `aicore.core.config` / `aicore.service.desensitize` …）置为 `disabled=True`；
而 `core/logging.py` 的 `configure_logging` 只 `setLevel` + 换 root 处理器，**不清 `disabled` 标志**
⇒ 同一进程内此后 `aicore.*` 的记录一条都到不了 `caplog`/`capsys`。

**一行修法（本轮未修，理由见 §8）**：`fileConfig(config.config_file_name, disable_existing_loggers=False)`；
验证配方：改后重跑混跑应 **1583 passed / 0 failed**（默认段 1515 + 集成段 68 = 1583，
与本次混跑的 `32 failed + 1551 passed = 1583` 同口径）。

---

## 6. AC-M1.11 四段 + 新增判据的"会红"证据（R38 口径）

除 §3.3 的两条现场红灯外，新增/修改判据的判别力证据一律是**常驻**的（不再是一次性探针）：

| 判据 | 判别力证据（用例名） | 形态 |
|---|---|---|
| 键集合恰好（沙盒端到端） | `test_the_lineage_key_set_criterion_discriminates` + `task9-red-A-*.txt` | 真源码内存变异 + 现场 `1 failed` |
| 键集合恰好（真库四段） | `test_the_four_segment_criterion_discriminates` + `task9-red-B-*.txt` | 真源码内存变异 + 真库跑链路 + 现场 `1 failed`（红在段③） |
| docstring 提及不判违规 | `test_docstring_mentions_of_the_task_table_are_not_violations` | 内存变异（修复前写法）三段齐全 |
| 取图失败零外发 | `test_fetch_failure_criterion_discriminates` | 内存变异（顺序反转，先发原图键）三段齐全 |
| 判据 0（空 ⇒ 转人工） | `test_needs_manual_review_judgment_has_discriminating_power` 第 3 变异体 | 真源码内存变异（四格期望值） |
| 快照缺失支（`_payload_is_unreadable`） | `test_payload_unreadable_covers_the_missing_snapshot_branch` | 真源码内存变异（`return False` → `True`） |
| `time` 家族纯度 | `test_purity_guards_discriminate_on_mutants` 的 2 个新样本 + 正向对照 | 守卫自身的变异样本表 |
| `WHERE` 只一个条件 | `test_the_update_statement_targets_exactly_one_row` | 直接读编译 SQL 的 `WHERE` 子句 |

所有"某判据会红"的主张都给出了：**用例被真正收集**（`N failed` 小结行）、**是断言失败而非收集/导入错误**、
**解释器是 `services/aicore/.venv/Scripts/python.exe`**。

---

## 7. 偏离与自我更正

1. **工单 Files 的偏离（+2 条）**：① 新建 `tests/support/er_doc.py`（R40-3 要求"现读 `er.md`"，
   解析若在测试里再写一份会漂移）；② `src/aicore/core/task_runner.py` 的**一行文档**修正——
   它与 Task 3 M-2 是**同一处**口径错误（"类 docstring"应为"模块 docstring"），不修会留下同型错误。
2. **第三个提交**：F13 判据是在第一个 `feat` 提交之后补的（R40-6 分诊时判定"低成本且属红线覆盖"），
   按"不改写已交付历史"的纪律**另起一个 `feat` 提交**，而不是 `--amend`。
3. **`tasks.md` / `progress.md` 一行未动**（按派单指令：勾选与台账归控制者；R40-5 的两处过期登记
   只在 §3.5 给结论）。因此本任务**没有**在 `tasks.md:5.8` 处留下勾选或登记行——那两件事请控制者按
   §3.5 的结论落笔。
4. **自我更正（本次开工后我自己抓到的一处）**：Task 8 N-1 我原本"顺手修好"（把 `isinstance` 提到相等断言之前），
   实测立刻把既有自证 `test_error_code_is_only_for_failed_tasks_discriminates` 的 `:901`
   从"与库里的列值不符"改红到类型那一条上 ⇒ **属改既有判据**，于是**回退**并在代码里就地登记理由
   （登记 #48）。这条与 R32 同族：**"顺手改好"也要先证明它没有改坏别的东西。**
5. **提交门拦下一次真实失误**：`git diff --cached --check` 报
   `tests/api/test_ocr_pipeline.py:2270: new blank line at EOF` ⇒ 修掉后才提交（R8 的门按设计生效）。
6. **未用 `--ignore` 充绿**：混跑红灯是**真实红灯**，我用 `--ignore` 复跑只为**归因**（证明不是自己造成的），
   报告里同时给出红灯数字与根因，**没有**把它写成"通过"。

---

## 8. 未做项（如实登记，MUST NOT 读成"已经做了"）

1. **混跑仍然红（32 failed）**：根因已定位（§5.1），一行修法已给出，但
   `deploy/sql/migration/env.py` **不在本工单 Files 内**（属第 3 组的迁移载体），
   且改它会改变 alembic CLI 的日志行为 ⇒ **不在收口任务里擅自改**。落点建议：由控制者开一个小修复任务
   （改动 = 1 行 + 1 条"混跑不红"的验收），或并入第 11 组（可观测性）一起做。
2. **`tasks.md` / `progress.md` 未改**（§7.3）：5.8 的勾选、5.4/5.7 的登记行、两处过期登记的改写
   都留给控制者的台账环节。
3. **Task 6 F7 未修**（#39）：docstring 承诺多于断言（未断言 `ai_task` 行）。
4. **Task 6 F3 未改**（#35）：低置信档的用户可见文案需要产品口径定档，不属收口任务。
5. **`deploy/Dockerfile` 仍**不存在**（缺口照旧）**：`tasks.md:11` 的**缺口登记**已定档
   ——它是 `design.md:116`/`:321` 与 `proposal.md:9`/`:45` 明确列出的交付物，而本文件 86 条任务**无一条覆盖它**；
   登记的落点是"**第 14 组收口前必须补**（容器化载体是 13.x 端到端联调与部署的前置），
   **MUST NOT 读成本任务已完成**"。本轮核实：仓库根 `deploy/` 不存在、全仓只有
   `services/acc/deploy/Dockerfile` 与 `services/gateway/deploy/Dockerfile`（**没有 aicore 的**）。
   ⇒ 本任务**不补**（不在工单 Files 内，且第 1 组已裁定归属第 14 组前），只**确认缺口仍在**。
6. **Task 8 的 §2.2 探针 diff 没有补交**：报告改为**撤回**该清单并给出常驻自证（§3.4）；
   "补一份探针 diff 再 revert"那条路与本组"变异一律内存编译、MUST NOT 改 `src/` 再还原"的纪律冲突，
   故不采用（这一点在更正块里逐字写明）。
7. **未跑的东西**：`-W error`、`ruff format --check`、压测（`13.4`）——都不在本任务门禁清单内。

---

## 9. 残余风险（如实登记）

| # | 风险 | 现状与代价 |
|---|---|---|
| R1 | **混跑段仍然红**（32 条，全为"日志捕获为空"） | 已定位到 `env.py` 的 `fileConfig` 默认行为（§5.1）。**今天的实际影响**：任何"把默认段与集成段放进同一个 pytest 进程"的 CI 编排都会看到假红；默认段/集成段**分开跑**不受影响（本任务两条门禁均绿）。修法一行，落点见 §8.1 |
| R2 | 四段里的**第四段在 M1 无生产写入口** | 只证明"可串联"（数据模型 + 外键 + 读链路），**不**证明"人工核验回流已可用"。落点 `tasks.md:6.1`（两条分支），MUST NOT 读成闭环 |
| R3 | 四段取证用的是"测试侧装配的处理器"而非组合根装配的那个 | 组合根的图像源在 M1 是**空替身** ⇒ 真实提交必然 `4003`（`main.py` 的 WARNING + R27 判据守着）。本文件证明的是"受理（真路由）→ 执行器（真 execute）→ 处理器（真 handle）→ 真 MySQL"这条链路 |
| R4 | `test_fetch_failure_criterion_discriminates` 的变异体会**多调一次通道**（原图键） | 这是**刻意的**退化形态（红线 D4/R-03 的形态），只在测试沙盒里跑；但它会真的发出一次 Mock 调用并留下一条 `PROCESSING` 行（沙盒逐用例隔离） |
| R5 | `er.md` 键清单的现读解析依赖那一行的措辞 | 解析失败时**显式抛错**（MUST NOT 静默返回空集合）；但若有人只改 `er.md` 不跑测试，键集合判据不会自己知道——它靠 `test_provider_results.py` 与本次两处判据共同守着 |
| R6 | Task 3 的 M-1（R25 的 WARNING 在 M1 不可达）保持不改 | 依 R28 的裁定；M2 类目比对落地后自然可达，届时若仍不可达需重开 |
| R7 | 两处过期登记（`tasks.md:51/53`）的实际文字仍过期 | 本轮只给结论（§3.5），文字改写归控制者；在改之前，读 `tasks.md` 的人仍会读到那两句话 |
| R8 | 覆盖率的排除项口径 | `96.74%` 是 `pyproject.toml` 既定口径（omit 组合根 + 三个真实通道骨架）下的数字；换口径会变 |

---

## 10. 本报告自身的可核验标识

| 项 | 值 |
|---|---|
| 起点 | `a16b0ab`（工作树干净） |
| 提交 1（判据） | `5d13c1b` |
| 提交 2（F13 判据） | `89ad47d` |
| 提交 3（本报告 + 证据 + Task 8 更正） | `git log -1`（`docs(aicore): …`） |
| 交付级数字 | `git diff --shortstat a16b0ab 89ad47d` = `9 files changed, 1602 insertions(+), 29 deletions(-)` |
| 证据目录 | `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/evidence/task9-*.txt`（**12** 份，原始文本） |
| 提交卫生 | 每个提交都走 `git diff --cached --check`（末次 exit 0）+ `git diff --cached --name-only` 核对；`--no-verify`（沙箱内 `.githooks/*` 不可运行）；**未** `--amend` / push / 切分支 / `git add -A` |
| 工作树终态 | `git status --porcelain` 只剩本报告与证据（提交 3 之后为空） |
