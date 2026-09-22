# Task 9 报告 · 验收 AC-M1.11「OCR 结果可追溯」+ 本组收口（`tasks.md` 5.8）

> 分支 `feature/aicore-ocr-k01` · 起点 `a16b0ab` · 解释器一律 `services/aicore/.venv/Scripts/python.exe`
> （`lint-imports` 用同目录的 `.exe`；`PYTHONUTF8=1`；门禁**逐条单跑、无并发**）。
> 本报告里所有"原始输出"都逐字来自 `evidence/task9-*.txt`（命令与工作目录见各节），**不是复述结论**。
> **【2026-09-21 依复审 I-1/M-1 更正】** 例外一处：§2.2 的那个输出块**不在任何证据文件里**（已就地撤回"逐字"措辞）；
> 证据文件**全部为 UTF-8 无 BOM**（2026-09-21 重写，原 11 份是 UTF-16LE、git 视为 `Bin` 不可 diff）。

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

### 2.2 一次代表性运行的**形状**（`pytest -s` 现场输出；**判据不依赖这些字面值**）

> **【2026-09-21 依复审 I-1 更正】** 原标题写的是「原始输出（`evidence/task9-four-segment-ac-m1-11.txt`，逐字）」，
> 并在此块下写「输出内容逐字相同」——**这两句都不成立**，现撤回：
>
> - **① 它不在任何证据文件里**：块内的特征串（`task_202609701d2f6620db4ca687d0d`、`44030592******9983`、
>   `cor_3ce0ced4d3064805b29d71ec4313`）在 `evidence/` 的 12 份 `task9-*.txt` 里**一次都不出现**
>   （复审逐份搜过；`evidence/task9-four-segment-ac-m1-11.txt` 里那一次的 `task_id` 是
>   `task_2026091b3ad87cd99b46efac9f7`）。这段块来自**更早的一次运行**，被错贴成了"该文件的逐字内容"。
> - **② "逐字相同"为假**：段②/段④ 的字面值来自 Mock 通道，而 Mock 的产出由
>   `sha256(规范化入参)` 派生（`provider/mock.py:95-108`），入参里的 `image_key` 是脱敏键
>   `desensitized/<task_id>`（`service/desensitize.py:79-80, 261-262`），`task_id` **每次随机**
>   ⇒ **每次运行打印的值都不同**。复审在 HEAD 上重跑同一条用例，拿到的是**第三套**值
>   （`task_20260968fcb80b1b0a49b3be477` / `31011560******2684` / `cor_2bad1d85676246f19c6d91ab8b4b`）。
> - **③ 为什么这是报告缺陷而不是判据缺陷**：判据比的**不是**这些字面值 —— 段③ 比"键集合**恰好**等于现读
>   `er.md` §6.1 的五键 + 值等于**这次调用**的通道身份/受理期冻的阈值"，段④ 比 `task_id` 串联（由同月物理外键强制）。
>   故本块**只保证形状**（段的划分、键集合、表名同月分片、`validity` 落在四值枚举、`category_match=False`、
>   `needs_manual_review=True`）；**字面值以现场输出为准**，`evidence/task9-four-segment-ac-m1-11.txt` 是
>   与它同形的一份真产物（同一命令、同一条用例，只是另一次运行的随机值）。
> - **原块保留不删**（下面逐字保留当时的文字），仅改标题与括注。

```
=== AC-M1.11 四段取证（真 MySQL）===
段① 任务: {'task_id': 'task_202609701d2f6620db4ca687d0d', 'type': 'OCR', 'status': 'SUCCEEDED', 'progress': 100, 'physical_table': 'ai_task_202609'}
段② 结果: {'task_id': 'task_202609701d2f6620db4ca687d0d', 'physical_table': 'ocr_result_202609', 'fields_json': [{'value': '44030592******9983', 'fieldName': '统一社会信用代码', 'confidence': 0.8231}, {'value': '示例市示例检测有限公司', 'fieldName': '名称', 'confidence': 0.9504}, {'value': '赵**', 'fieldName': '法定代表人', 'confidence': 0.969}, {'value': '2026-01-04', 'fieldName': '有效期至', 'confidence': 0.8231}, {'value': '食品销售；食品销售（依法须经批准的项目除外）', 'fieldName': '经营范围', 'confidence': 0.9504}], 'validity': 'EXPIRED', 'category_match': False, 'needs_manual_review': True, 'suggestions_json': ['证照已过期，请人工核对', '缺少申报类目，类目比对已转人工']}
段③ 血缘: {'model_meta': {'channel': 'OCR', 'provider': 'mock', 'thresholds': {'high': 0.9, 'medium': 0.7}, 'modelVersion': 'mock-ocr-v1', 'promptVersion': 'mock-prompt-v1'}, 'documented_keys': ['channel', 'modelVersion', 'promptVersion', 'provider', 'thresholds']}
段④ 纠错记录: [{'correction_id': 'cor_3ce0ced4d3064805b29d71ec4313', 'task_id': 'task_202609701d2f6620db4ca687d0d', 'field_name': 'validUntil', 'ai_value': '44030592******9983', 'human_value': '2030-12-31', 'confidence': '0.72', 'corrected_by': '王*员', 'physical_table': 'ocr_correction_202609'}]
.
1 passed in 0.36s
```

（**【2026-09-21 依复审 I-1 更正】** 原括注逐字是「同日最终修订上重跑：`1 passed`，输出内容逐字相同；文件是重跑后的那一份。」
—— 「逐字相同」**为假**（理由见上）；且本块**不是** `evidence/task9-four-segment-ac-m1-11.txt` 的内容。
**可复现的只有形状与退出码 `1 passed`**；本块没有对应的证据文件，本报告不为它补造一份——
按裁定 R43 与"证据 MUST 可复现"的口径，**撤回比补造诚实**（补一份只记录"形状"的文件也无法证明任何字面值可复现）。
真证据：`evidence/task9-four-segment-ac-m1-11.txt`（另一次运行的同形输出，含真随机值），
以及**常驻**自证用例 `test_the_four_segment_criterion_discriminates`（判据本身会红，见 §3.3 与 §6）。）

### 2.3 四段各自的**判据**（不是"打印出来就算数"）

| 段 | 断言（判据本体 `_assert_four_segments_are_chained`） |
|---|---|
| ① 任务 | `type == "OCR"`；`status == "SUCCEEDED"` 且 `progress == 100`、`finished_at` 非空；`input_json` **逐字**等于请求的三个键；`model_meta.thresholds` **等于受理侧同一来源现算的那一份**；`shard.month == task_id` 内嵌月 |
| ② 结果 | 用**生产读路径** `OcrRepo.get_by_id(shard=…)` 读回；`fields_json` 非空且每条**键集合恰好**是 `{fieldName,value,confidence}`；`validity` 落在四值枚举；`category_match` 为假（Q2-A 诚实降级）；`needs_manual_review` 是布尔 |
| ③ 血缘 | 库行的键集合**恰好**等于**现读** `er.md` §6.1 的五个 camelCase 键；执行期四键等于**这次调用的通道身份**；`thresholds` 仍是受理期冻的那一份 |
| ④ 纠错记录 | `CorrectionRepo.insert` 构造一行（**同月物理外键** ⇒ 插得进就证明同分片）+ `list_by_task` 读回；**四段的 `task_id` 全等** ⇒ 串联成立 |

> **【2026-09-21 依复审 M-6 更正】** 段④ 那一行原来只把"串联"记在**断言**头上（`:489` 的
> `{corrections[0].task_id, result.task_id, task_row["task_id"], task_id} == {task_id}`）。
> 真正把"同分片"钉死的是**数据库的物理外键** `fk_ocr_correction_task_<YYYYMM>`
> （`FOREIGN KEY (task_id) REFERENCES ocr_result_YYYYMM(task_id) ON DELETE RESTRICT`）：
> 复审把段④的 `task_id` 换成**另一枚合法 id**，实测直接
> `pymysql.err.IntegrityError: (1452, 'Cannot add or update a child row: a foreign key constraint fails …')`
> ⇒ 不一致**根本插不进去**。故那条断言在"id 不存在"方向上**是多余的**，它只在"另一枚**已存在**的同月任务 id"方向上
> 才有独立价值。结论（串联成立）**比原稿的说法更强**，不是更弱；这一条同时加固了 §2.4 的诚实登记
> （"插得进就证明同分片"是真的）。原句保留不删。

期望值来源（MUST NOT 从被测实现反推）：阈值快照 = `Settings` 经 `confidence_thresholds` 现算；
通道身份 = `spy_provider.model_meta()`（真 Mock 通道）；键集合 = **现读 `er.md` §6.1**。

### 2.4 🔴 第四段：在 M1 **没有生产写入口**（如实登记，MUST NOT 读成已闭环）

`tasks.md:6.1` 的**缺口登记**已定档（非本任务新发现）：

- `ocr_correction` 在 `services/aicore/docs/openapi.yaml` 里**没有任何接口**；
- 契约里唯一写"人工复核结论"的是 **M2 的** `POST /aicore/vision/reviews/{reviewId}/verdict`
  （`openapi.yaml:363-366`，标注 `【M2 · K-03】`）⇒ **M1 的接口清单里没有人工核验结果的写入口**。
  > **【2026-09-21 依复审 N-1 更正】** 原稿此处写 `openapi.yaml:353-356`，**不是**那个接口的位置：
  > `:363-366` 才是该接口的 `路径声明 / post / tags / summary: 提交人工复核结论【M2 · K-03】`；
  > `:353-356` 是上一个响应（`:349-358` 的 `500` 响应）的 `schema/example`。本次已回读 `openapi.yaml` 核实。
  > **结论不受影响**（`ocr_correction` 在 `openapi.yaml` 里命中 **0** 次）。原行号保留在本次更正文字里。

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
  > **【2026-09-21 依复审 I-2 更正 —— 这一句是过度声称，现撤回】** 逐字更正为：
  >
  > - **① 已交付那一半**：`ocr_result.needs_manual_review` 与**逐字段 `confidence`** 随输出返回，**已交付**，
  >   并经 `tests/api/test_ocr_pipeline.py` 的两条端到端判据守住（`…_manual_review_is_always_set`；
  >   该用例 docstring 逐字写着"M1 不为它加列"）。
  > - **② 未交付那一半**：**分级档位本身**在 M1 契约里**没有任何字段** ——
  >   `services/aicore/docs/openapi.yaml` 的 `OcrResult`（`:765-779`：`fields` / `matchResult` / `needsManualReview`）
  >   与 `MatchResult`（`:743-764`：`validity` / `categoryMatch` / `summary` / `suggestions`）**都没有**
  >   `confidenceLevel` 一类的档位字段；`confidenceLevel` 只出现在 **M2 的** `vision_review` 侧
  >   （`openapi.yaml:251` 的查询参数与 `:889/941/979/1149/1190` 的 M2/M3 schema；
  >   `docs/er.md:63` 的 `enum confidence_level` 建在 **`vision_review`** 表上）。
  > - ⇒ **正确结论**：`tasks.md:53` 的缓期项在 M1 契约下**只是部分交付**，**MUST NOT 读成已闭**；
  >   落点 = `14.4` 文档口径同步 / M2 契约演进（**先改契约再改代码**）。
  >   控制者已按此口径收口 `tasks.md:51/53`；本报告措辞与之保持一致。
  >   原句保留在上一行（未删）。
- **替代判据的落点**（`tasks.md:53` 应指向这三处，登记文字由控制者改）：
  1. `tests/api/test_ocr_pipeline.py::test_pipeline_writes_one_ocr_result_row_with_desensitized_values`
     —— 真通道 → 真落库的端到端（Task 3 交付）；
  2. `tests/api/test_ocr_pipeline.py::test_output_carries_confidence_and_manual_review_is_always_set`
     —— **①`ocr_result.needs_manual_review` 与 ②分级所依据的 `confidence` 随输出返回**两条端到端断言
     （该用例 docstring 逐字写着"那条登记已删"）；
  3. Task 7 的轮询判据 `tests/api/test_task_poll.py::test_succeeded_ocr_task_returns_the_full_ocr_result_shape`
     —— `GET /aicore/tasks/{taskId}` 上 `result` 与库里那一行 + 契约形状逐字相符。
- ⇒ **【2026-09-21 依复审 I-2 更正】结论**：**"登记过期"这一半成立**（那条 in-repo 判据确实已删、替代落点如上），
  但**缓期项不是"已交付"而是"部分交付"**：①`needs_manual_review` 与逐字段 `confidence` 已交付；
  ②**分级档位本身在 M1 契约里没有落点**（`OcrResult`/`MatchResult` 均无该字段）⇒ **MUST NOT 读成已闭**，
  它的落点是 `14.4` 文档口径同步或 M2 契约演进。原句「登记过期（判据已删、缓期项已交付）」保留不删。
  `tasks.md` 文字由控制者统一改（我按指令未动它；控制者已按 ①/② 口径收口）。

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
| 15 | T3 F8 | 悬空池调用点计数 6→8（报告登记未修） | Minor | **归后续组**（落点：`task-3-report.md` §5 的"悬空池调用点计数"处加更正块，**实测为 8**，与 #17 同一份报告、同一次修订就地改；属**报告准确性**，不是判据缺口） |
| 16 | T3 F9 | `_SandboxSessionFactory.dispose()` 不可达 | Minor | **明确不改**：它是"组合根关停只释放自己创建的那个对象"的形状证明，注释已写明 |
| 17 | T3 F10 | 报告 §5 变异计数 7 处实为 6 处不同变异 | Minor | **归后续组**（落点：`task-3-report.md` §5 变异计数处加更正块，改为 **6 处不同变异**；`task-3-report.md` 不在本工单 Files 内） |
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
| 29 | T5 F4 | 报告 §7.2 的"自我更正 1"成因说（见 R32） | Minor | **归后续组**（落点：`task-5-report.md` §7.2 的"自我更正 1"处加更正块，把成因写实；R32 已定"自我更正也是判据"，是否再更正由控制者一并决定） |
| 30 | T5 F5 | `:824` 的 monkeypatch 对被断言对象无效 + 夹具未用 | Minor | **归后续组**（同 #26 文件；属"判据钉不住"类，需连同 F3 一起修） |
| 31 | T5 F6 | §7.3 两处表述不实 | Minor | **归后续组**（落点：`task-5-report.md` **§7.3** 逐句更正那两处表述，加更正块；与 #29 同一份报告、同一次修订） |
| 32 | T5 F7 | R31 判据的两条下游红分支无常驻证据 | Minor | **归后续组**（补常驻变异会动 `test_ocr_contract.py`，超出本工单 Files） |
| 33 | T6 F1 | 判据 0（空字段集 ⇒ 转人工）无直接判据，M1 被类目短路遮蔽 | Minor | **已修**：`test_needs_manual_review_judgment_has_discriminating_power` 加第 1 格（`category_match=True` + 空字段集）+ 第 3 个变异体"去掉空字段集判据"（四格期望值随之更新） |
| 34 | T6 F2 | "最弱字段够不够可信"的谓词写了两遍 | Minor | **明确不改**：`_payload_is_unreadable` 与 `_needs_manual_review` 的**语义不同**（前者答"图可不可读"、后者答"要不要转人工"），共享 `_snapshot_thresholds` 与 `classify_confidence`；合并会造出第二个含义模糊的谓词 |
| 35 | T6 F3 | 低置信档沿用"图像不可辨识，建议重新上传"，与"字段已识别出"不符、两档在 `suggestions_json` 不可分 | Minor（用户可见文案） | **归后续组**：改文案属**产品可见行为**（`spec.md:54` 的"在适用时"），须先定档文案与是否新增区分标记；不在收口任务里擅自改 |
| 36 | T6 F4 | 报告称"`_mutant_namespace` 不支持跨函数变异"概括过头 | Minor | **归后续组**（落点：`task-6-report.md` 该句处加更正块，改为"本文件只覆盖**单函数**替换"这类实测口径；`task-6-report.md` 不在本工单 Files 内） |
| 37 | T6 F5 | 报告称"`MANUAL_REVIEW_SUGGESTION` 常量未保留"——该常量从未存在 | Minor | **归后续组**（落点：`task-6-report.md` 该句处加更正块，改为"该常量从未存在"；Task 6 交回时的口头收口要落到文件里，否则台账上仍读得到） |
| 38 | T6 F6 | `_payload_is_unreadable` 的快照缺失支无判据 | Minor | **已修**：新增 `test_payload_unreadable_covers_the_missing_snapshot_branch`（判据本体 `_assert_no_retry_advice_without_a_snapshot` + 真源码变异"缺失支改成 True"⇒ 判据必红） |
| 39 | T6 F7 | `test_ocr_degrade.py:574` docstring 承诺"库里确实多一行 PROCESSING"，用例体未断言 `ai_task` 行 | Minor | **归后续组**（**【2026-09-21 依复审 M-4 更正：原归"明确不改"、理由是"本轮来不及做"——那是排期不是决策，不能据此结案】**落点：给 `tests/api/test_ocr_degrade.py` 加一个**裸 SQL 读行助手**，用例体直接断言 `ai_task` 多了一行 `PROCESSING`；与 #40（同文件 F8 的 FAILED/`error_code` 落库）**并成一件事**做。本轮未做、**MUST NOT 读成已验**） |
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

**分布（【2026-09-21 依复审 M-3/M-4 更正】#39 由"明确不改"改归"后续组"，并给 #15/#29/#31/#36/#37 逐条补落点）**：
已修 **14** 条（#12/13/20/22/33/38/42/43/44/45/46/47/49/51）、
明确不改 **15** 条（#1/8/9/10/11/14/16/18/19/21/24/34/40/48/50）、
归后续组 **18** 条（#2/4/5/7/15/17/23/26/27/28/29/30/31/32/35/36/37/39）、
已闭 **4** 条（#3/6/25/41）。合计 **51** 行（T3 的 F7~F14 逐条入表）。
> 原分布逐字为「明确不改 **16** 条（…/34/**39**/40/48/50）、归后续组 **17** 条（…/35/36/37）」；
> 两条口径的唯一差别就是 #39 的归属，**总数 51 不变**。

> **【2026-09-21 全支终审修复轮追加】本表有 5 行的落点被终审判为"不可执行 / 自相矛盾"，已更正——**
> **以 §F-9 为准**（原处置文字一律保留不删，见上表）：
> - **#2 / #5**：原「归后续组（**第 3 组**）」**不可执行**（`tasks.md:27-34` 的 `3.1`~`3.8` 全 `[x]`）
>   ⇒ 改指 **`14.2`**（唯一未开工的红线合规自检取证任务）；**#4** 改判「**无需动作**」
>   （`er.md:4` 引的是上游文档真实版本，当前准确；原指 `14.4`，而 `14.4` 正文不覆盖它）；
>   **#27** 保留 `14.4` 但改明修正策略为「**按键名定位，不是再更新行号**」。
> - **#39 与 #40 自相矛盾**（#39 要求与 #40 合并，而 #40 判"明确不改"）⇒ **切断承接关系**：
>   #39 独立做（`test_ocr_degrade.py` 断言 `ai_task` 多一行 `PROCESSING`），#40 维持"明确不改"。
> - **#41 行尾交叉引用错**：「N-1 类（恒真）由 **#47** 承接」⇒ 应为 **#48**（#47 是 `model_meta` 键集合）。
> - **另补报 2 条本表遗漏项**（T3 F6 两句过期注释、T5 E-1 的 `maxLength: 32` 从未比对），
>   见 §F-9.4。**该表行数因此仍是 51，但覆盖的 finding 数增加 2 条。**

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
验证配方：改后重跑混跑应 **1583 passed, 13 skipped, 0 failed**（默认段 1515 + 集成段 68 = 1583，
与本次混跑的 `32 failed + 1551 passed = 1583` 同口径；收集总数 `1583 + 13 = 1596`）。
> **【2026-09-21 依复审 N-2 更正】** 原句写的是「**1583 passed / 0 failed**」——**漏了 `skipped`**，
> 照原话去对会看到"对不上"（实际会打出 `13 skipped`）。原句保留在 `task9-mixed-run-diagnosis.txt` 的同一处
> （该证据文件里也已就地更正）。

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
| 证据编码 | **【2026-09-21 依复审 M-1 更正】全部 12 份已重写为 UTF-8 无 BOM**（原 11 份是 UTF-16LE、进 git 后是 `Bin`，不可 diff；`task9-mixed-run-diagnosis.txt` 原为 UTF-8 **带 BOM**）——改写前后的逐份对照见文末「修复轮」节 |
| 提交卫生 | 每个提交都走 `git diff --cached --check`（末次 exit 0）+ `git diff --cached --name-only` 核对；`--no-verify`（沙箱内 `.githooks/*` 不可运行）；**未** `--amend` / push / 切分支 / `git add -A` |
| 工作树终态 | `git status --porcelain` 只剩本报告与证据（提交 3 之后为空） |

---

# 修复轮（复审 `Approved with Minor` 的处置）· 2026-09-21

> 复审件：`review-task-9.md`（结论 **`Approved with Minor`**：0 Critical / **2 Important** / 6 Minor / 4 Nit）。
> 本轮的**范围**按工单限定为**报告与证据质量**：两条 Important **只在报告文字**、**不触及功能代码**
> （`services/aicore/src/**` 本轮**零改动**）；`tasks.md` 与 `progress.md` **一行未动**（台账归控制者）。
> 提交卫生照旧：显式路径 + `--no-verify` + `git diff --cached --check` + `git diff --cached --name-only` 核对，
> **未** `--amend` / push / 切分支 / `git add -A`。

## F-1 逐条处置总表

| 编号 | 复审发现（一句话） | 本轮处置 | 落点 |
|---|---|---|---|
| **I-1** | §2.2 标"逐字来自 `evidence/task9-four-segment-ac-m1-11.txt`"，但该块不在任何证据文件里；:85"输出内容逐字相同"为假 | **撤回措辞**（选择修法 ②，见 F-2） | 本报告 §2.2 标题 + 括注（**原块与原句保留不删**） |
| **I-2** | :178"分级端到端**已由 Task 7 交付**"是过度声称 | **就地更正为"部分交付 ①/②"**（见 F-3） | 本报告 §3.5① 的结论与摘要句 |
| M-1 | 12 份证据里 11 份是 UTF-16LE（git 视 `Bin`） | **全部重写为 UTF-8 无 BOM**（裁定 R43，见 F-4） | `evidence/task9-*.txt` 12 份 |
| M-2 | `task9-mixed-run-diagnosis.txt` 两个数陈旧（1549→**1551**、1545→**1547**） | **就地更正 + 注明**（原数字保留在更正文字里） | 该证据文件的「定位过程」与文首更正块 |
| M-3 | #15/#29/#31/#36/#37 五条"归后续组"没有落点 | **逐条补**"哪个文件 / 哪个动作" | 本报告 §4 分诊表这 5 行 |
| M-4 | #39 用"排期"理由归"明确不改" | **改归"归后续组"+ 给落点**（排期不是"不改"） | 本报告 §4 #39 + 分布行 |
| M-5 | 同一文件里血缘键**现读**、字段键/`validity` 却**抄常量** | **两处也改成现读权威源**（见 F-5） | `tests/integration/test_ocr_pipeline_mysql.py` |
| M-6 | §2.3 把"段④串联"之功记在断言上（实为**同分片物理外键**强制） | **加更正块**：外键 `fk_ocr_correction_task_<YYYYMM>` + `IntegrityError 1452` | 本报告 §2.3 + 测试文件 docstring/注释 |
| N-1 | `openapi.yaml:353-356` 应为 **`:363-366`** | **回读确认后更正**（两处：报告 §2.4 + 测试文件 docstring） | 报告 §2.4、测试文件 |
| N-2 | "1583 passed / 0 failed"漏了 `skipped` | **补全为 `1583 passed, 13 skipped`** | 本报告 §5.1 与诊断证据文件 |
| N-3 | 段① docstring 写"`TaskRepo`/真路由…读回"，实际读法是**裸表** | **更正措辞**：真路由**写入** + 裸表读回（`TaskRepo` 不参与） | 测试文件模块 docstring |
| N-4 | 夹具 `DRILL_MONTH` 与任务月有两个来源（跨月零点窗口） | **加固 + 如实登记**（见 F-6） | 测试文件 |

**未做（如实登记）**：工单明确"**未过滤混跑 32 failed 不要动**"（`env.py` 不在本任务范围、已判**预先存在**、待用户裁定）——
本轮**未动** `deploy/sql/migration/env.py`，§5.1 与 §9 R1 的红灯登记原样保留。
**唯一触及 `tests/` 的改动是 M-5 + N-3/N-4**（同一份文件的契约现读与边界登记），**未削弱任何判据**（判据逐条对照见 F-5/F-6）。

## F-2 I-1 · 选**修法 ②（撤回措辞）**，并说明为什么不是修法 ①

工单给了两条路。**选 ②**，理由不是省事，而是**① 在这条事实上不诚实**：

- 那块输出里的**字面值**由 Mock 依 `sha256(规范入参)` 派生，入参含随机 `task_id`（每个任务号由 `new_id()` 现发）
  ⇒ **任何一次运行的值都不可能被"补一份证据"变成可复现**。补进去的文件只能证明"曾经有过一次这样的输出"，
  永远证明不了报告想说的"逐字相同"——那正是复审判为**为假**的那句话。
- 而**判据本身不依赖这些字面值**：段③ 比"键集合恰好等于现读 `er.md` §6.1 的五键 + 值等于**这次调用**的通道身份与受理期冻结的阈值"，
  段④ 的串联由**同分片物理外键**强制（M-6）。⇒ 报告只需要给**形状与键集合**，字面值以现场输出为准。

**改了什么（逐处）**：

1. §2.2 标题：`原始输出（evidence/…，逐字）` → **`一次代表性运行的形状（pytest -s 现场输出；判据不依赖这些字面值）`**；
2. 标题下加**撤回块**：① 该块的特征串在 12 份证据里**一次都不出现**（并给出证据文件里真正那一次的 `task_id`：
   `task_2026091b3ad87cd99b46efac9f7`）；② "逐字相同"为假的**原理**（`provider/mock.py:95-108` + `service/desensitize.py:79-80,261-262`）
   与复审拿到的**第三套值**；③ **为什么这是报告缺陷不是判据缺陷**；④ 真证据与**常驻自证**的指路。
3. :85 括注：把"输出内容逐字相同"改成「**可复现的只有形状与退出码 `1 passed`**」，并写明
   **本块没有对应的证据文件、本报告不为它补造一份**（撤回比补造诚实）。
4. **原块与原括注一句未删**（保留在更正文字之间）。

## F-3 I-2 · "已交付"改为**部分交付 ①/②**（与 `tasks.md:51/53` 的收口口径一致）

原句（保留不删）：「登记过期（判据已删、缓期项已交付）」。更正后的**结论**分两半写：

- **① 已交付**：`ocr_result.needs_manual_review` 与**逐字段 `confidence`** 随输出返回，由
  `tests/api/test_ocr_pipeline.py` 的两条端到端判据守住；
- **② 未交付**：**分级档位本身在 M1 契约里没有字段** —— `openapi.yaml` 的 `OcrResult`（`:765-779`）
  与 `MatchResult`（`:743-764`）均无 `confidenceLevel`；`confidenceLevel` 只在 **M2 的** `vision_review` 侧
  （`openapi.yaml:251`、`:889/941/979/1149/1190`；`docs/er.md:63` 把 `enum confidence_level` 建在 `vision_review` 表上）。
- ⇒ **MUST NOT 读成已闭**；落点 = **`14.4` 文档口径同步 / M2 契约演进（先改契约再改代码）**。
  控制者已按此口径收口 `tasks.md:51/53`（本轮**未动** `tasks.md`）。

## F-4 M-1（裁定 R43）· 12 份证据全部重写为 **UTF-8 无 BOM**（逐份核实）

**改写方式**：`[System.IO.File]::ReadAllBytes` 按源编码解码（UTF-16LE+BOM / UTF-8+BOM）→
`[System.IO.File]::WriteAllText($p, $text, (New-Object System.Text.UTF8Encoding($false)))`
（**不经过** `Set-Content -Encoding utf8`——PS 5.1 那个会**加 BOM**）。逐份**回读校验**：
`UTF8Encoding(false).GetString(ReadAllBytes(p)) -ceq $text` ⇒ **12/12 `identical=True`**。

**改写前后对照（逐份；`NUL` = 文件里的 `0x00` 字节数，`Bin` 的成因就是它）**：

```text
file                                    OLD(46d36df)                          NEW(worktree)
task9-coverage.txt                      15398B NUL=7698   UTF-16LE+BOM        7698B NUL=0   UTF-8 no BOM
task9-default.txt                        6052B NUL=3025   UTF-16LE+BOM        3025B NUL=0   UTF-8 no BOM
task9-four-segment-ac-m1-11.txt          5668B NUL=2733   UTF-16LE+BOM        3037B NUL=0   UTF-8 no BOM
task9-integration.txt                     240B NUL=119    UTF-16LE+BOM         119B NUL=0   UTF-8 no BOM
task9-lintimports.txt                    1200B NUL=399    UTF-16LE+BOM        1085B NUL=0   UTF-8 no BOM
task9-mixed-run-diagnosis.txt            2259B NUL=0      UTF-8+BOM           2295B NUL=0   UTF-8 no BOM   ← 另含 M-2/N-2 更正
task9-mixed.txt                        149006B NUL=66927  UTF-16LE+BOM       90110B NUL=0   UTF-8 no BOM
task9-mypy.txt                             92B NUL=45     UTF-16LE+BOM          45B NUL=0   UTF-8 no BOM
task9-new-integration-file.txt            202B NUL=100    UTF-16LE+BOM         100B NUL=0   UTF-8 no BOM
task9-red-A-sandbox-lineage-keyset.txt  15036B NUL=6554   UTF-16LE+BOM        9497B NUL=0   UTF-8 no BOM
task9-red-B-integration-four-segment.txt 17176B NUL=7821  UTF-16LE+BOM       10153B NUL=0   UTF-8 no BOM
task9-ruff.txt                             42B NUL=20     UTF-16LE+BOM          20B NUL=0   UTF-8 no BOM
```

**`git diff --stat` 对照（判据要求）**：

```text
$ git diff --stat 46d36df -- docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/evidence
 .../evidence/task9-coverage.txt                    | Bin 15398 -> 7596 bytes
 .../evidence/task9-default.txt                     | Bin 6052 -> 2989 bytes
 .../evidence/task9-four-segment-ac-m1-11.txt       | Bin 5668 -> 3013 bytes
 .../evidence/task9-integration.txt                 | Bin 240 -> 117 bytes
 .../evidence/task9-lintimports.txt                 | Bin 1200 -> 1061 bytes
 .../evidence/task9-mixed-run-diagnosis.txt         |  20 +++++++++++++++-----
 .../evidence/task9-mixed.txt                       | Bin 149006 -> 88527 bytes
 .../evidence/task9-mypy.txt                        | Bin 92 -> 44 bytes
 .../evidence/task9-new-integration-file.txt        | Bin 202 -> 98 bytes
 .../task9-red-A-sandbox-lineage-keyset.txt         | Bin 15036 -> 9368 bytes
 .../task9-red-B-integration-four-segment.txt       | Bin 17176 -> 9996 bytes
 11 files changed, 15 insertions(+), 5 deletions(-)
（task9-ruff.txt 因 stat 的路径列宽被省略号截断，行本身在 12 份之内：`Bin 42 -> 19 bytes`）
```

**⚠️ 上表 11 行仍显示 `Bin` —— 这不是"没修好"，而是 `git diff` 的固有行为，必须读清楚**：

- `git diff` 把**改动对**判成二进制，**只要任意一侧**是二进制即可 —— **旧侧**（`46d36df` 的 blob）
  就是 UTF-16LE/NUL，所以**这一次转换的 diff 必然显示 `Bin`，无法避免**（`--text` 也一样：
  实测 `git diff --text --stat` 仍打 `Bin`）。R43 要的是**证据本身今后可 diff**，不是"转换那一次的 diff 好看"。
- **新侧已是可读文本的证据（两条，可复核）**：
  1. `git show :<file>`（临时索引，取新 blob）⇒ **`All checks passed!`**（`task9-ruff.txt` 的原文逐字读出，
     不再被判为二进制）；
  2. **模拟一次后续编辑**（临时索引 + 临时工作树副本上追加一行，**不碰真索引**）⇒ `git diff` 打出**普通文本 diff**
     （`@@ -1 +1,2 @@ / All checks passed! / +x`），**不再是 `Bin … -> … bytes`**。
  3. 结构性质：12/12 份 `NUL=0` 且无 BOM（上表 `NEW` 列）——`Bin` 的成因（`0x00`）已被**彻底移除**。
- 下一次任何人对这些证据做修改时，`git diff` 都会显示**逐行文本**。

**`git diff --cached --check` 的硬闸：如实登记的例外（本轮唯一一次"闸响而内容一个字没改"）**

staged 之后硬闸（工单要求"失败即 `throw`"）**报错 exit=2**：**205 行 `trailing whitespace`**，
全部落在 `evidence/task9-*.txt`——逐份计数（`git diff --cached --check` 的原始分桶）：
`task9-mixed.txt` **175**、`task9-red-A-sandbox-lineage-keyset.txt` **15**、
`task9-red-B-integration-four-segment.txt` **12**、`task9-four-segment-ac-m1-11.txt` **2**、
`task9-lintimports.txt` **1** = **205**。
逐行核过之后**不剥**，理由是一条可复核的事实链：

1. 这 205 行**不是我写的**，是**原证据文件里就有的行尾空格**（pytest 的 `    ` 缩进续行、
   lint-imports 的 `"       ▲ "` 图形行）——被 `--check` 看见只是因为**文件从 `Bin` 变成了文本**
   （二进制文件不参与空白检查）。**提交时它们一个字都看不见**：`46d36df` 之前这些文件是 `Bin`。
2. 逐行实测（去 `CR` 后再看行尾）：这 205 行**全部**含真空格/制表符（**205/205**，"只是 CRLF"的误报 **0** 行）——
   确系原文件里就有的行尾空格（例：`task9-four-segment-ac-m1-11.txt:2` 行尾 `… "bizType": "", ` + `\r`；
   `task9-lintimports.txt:8` 行尾 `… ▲ ` + `\r`）。
3. **工单同时要求"内容与原文逐字一致"**（本组裁定 R43 的原话）。剥掉这 205 处空格 = **改动 pytest 自己的输出**，
   与"逐字一致"直接冲突；而 `--check` 是**为功能代码 diff 设的闸**，对"终端捕获件"没有可执行的收尾语义。
   ⇒ 两条要求冲突时，按**更具体、且本任务的主目标**（证据保真）执行，并把例外**登记在这里**。
4. **替代的可验证性（比 `--check` 更强）**：逐份实测——把两侧的 CRLF 折成 LF、各自 `rstrip` 行尾空白后比较，
   **12 份里 11 份逐字相等**（`task9-mixed-run-diagnosis.txt` 因 M-2/N-2 更正必然不同）：

```text
$ # 对每份 task9-*.txt：git show 46d36df:<p>  →  去掉 BOM 解码  vs  工作树（UTF-8）解码
$ # 两边都 .replace("\r\n","\n") 并逐行 rstrip 后比较：
task9-coverage.txt                          仅行尾空白之差 = True   原文 7596 字符 / 现 7596 字符
task9-default.txt                           仅行尾空白之差 = True   原文 2989 字符 / 现 2989 字符
task9-four-segment-ac-m1-11.txt             仅行尾空白之差 = True   原文 2809 字符 / 现 2809 字符
task9-integration.txt                       仅行尾空白之差 = True   原文  117 字符 / 现  117 字符
task9-lintimports.txt                       仅行尾空白之差 = True   原文  575 字符 / 现  575 字符
task9-mixed.txt                             仅行尾空白之差 = True   原文 72919 字符 / 现 72919 字符
task9-mypy.txt                              仅行尾空白之差 = True   原文   44 字符 / 现   44 字符
task9-new-integration-file.txt              仅行尾空白之差 = True   原文   98 字符 / 现   98 字符
task9-red-A-sandbox-lineage-keyset.txt      仅行尾空白之差 = True   原文 7388 字符 / 现 7388 字符
task9-red-B-integration-four-segment.txt    仅行尾空白之差 = True   原文 8430 字符 / 现 8430 字符
task9-ruff.txt                              仅行尾空白之差 = True
task9-mixed-run-diagnosis.txt               仅行尾空白之差 = False  （M-2/N-2 的更正所致，见该文件）
```

5. **闸在真正该拦的地方是过的**：① 第一个提交（`tests/` 的实质改动）`git diff --cached --check` **exit 0**；
   ② 文档提交里**报告本身**单独跑 `git diff --cached --check -- task-9-report.md` **exit 0**（无空白问题）；
   ③ 证据件里**我新增的行**（诊断文件的 M-2/N-2 更正块）也没有行尾空白。
   ⇒ 例外的范围**只有"原文件本来就有的行尾空格"**，不含任何本轮写入的字节。

> **给控制者的一句话**：若要求 `--check` 在**这个转换提交**上必须 exit 0，唯一的办法是**改动 pytest 的输出**
> （剥 205 处空格）——本轮**没有**这么做，并把选择理由与替代证据留在这里；请裁定。

## F-5 M-5 · `_OCR_FIELD_KEYS` / `_VALIDITY_VALUES` 改为**现读 `openapi.yaml`**（本轮唯一触及 `tests/` 的实质改动）

同文件的**血缘键**本来就现读 `er.md`（`model_meta_keys_from_er_md(ER_MD)`），而这两组是抄的常量，
口径不一。修法**选"也现读权威源"**（而不是"登记为何不能"），因为**能读、且读起来成本极低**——
`pyyaml` 是既有测试依赖（`services/_common/openapi.yaml` 的码表判据就在用）：

- 新增 `OPENAPI = Path(...).parents[2] / "docs" / "openapi.yaml"`（与 `ER_MD` 同口径，**不写绝对路径**）；
- 新增 `_contract_schema()`（**缺文件 / 坏 YAML / 缺 schema 时立刻抛**，不静默返回空集合 ——
  与 `er_doc.py` 的边界同一取向）→ `_ocr_field_keys()` 现读 **`OcrField.properties`**，
  `_validity_values()` 现读 **`MatchResult.properties.validity.enum`**；
- `_ocr_field_keys()` 里加**自检**：`properties` 与 `required` 不一致就**显式失败**（契约形态变了，
  本判据的期望值必须先人工核对）；
- 段② 的两条断言**本体未动**（仍是 `set(field) == _OCR_FIELD_KEYS` 与 `result.validity in _VALIDITY_VALUES`）
  ⇒ **判据没有被放宽**（恰恰相反：契约改了而代码没跟上时，这两条会**更早**红）。

**现读结果（实测）**：`_OCR_FIELD_KEYS = ['confidence','fieldName','value']`、
`_VALIDITY_VALUES = ['EXPIRED','EXPIRING','UNKNOWN','VALID']` —— 与原先抄的常量**取值相同**，
故这是**口径统一**、不是行为变化。契约本身的正确性仍由 `tests/api/test_ocr_contract.py` 守（未动）。

## F-6 N-3 / N-4 · 段①读法的措辞 + 跨月零点窗口

- **N-3**：模块 docstring 的"① 任务"由「`TaskRepo`/真路由受理 + 读回那一行」改为
  「**真路由写入 + 裸表读回**那一行（`TaskRepo` 不参与）」，并把物理外键**逐字**写进 ④ 行：
  `fk_ocr_correction_task_<YYYYMM>`（`ON DELETE RESTRICT`）。
- **N-4**：分片月**两个来源**（`DRILL_MONTH` = import 期墙钟；任务月 = `_month_of(task_id)`）**都保留**，但：
  - **读行/计数不再用 `DRILL_MONTH`**：`_rows_for_idem_key(..., month=...)` 由调用方按**任务月**传入；
  - **驱动前按任务月兜底建表**：`_ensure_month_tables(factory, month)`（**只建表、不清理** ——
    清理会把此刻已落库、正要驱动的任务行删掉；本轮我自己先写成了"建表 + 清理"，实测会红，已改回"只建表"）；
  - `mysql_tables` 的前置仍按 `DRILL_MONTH`（那时还没有任务号，无法知道任务月）；
  - **残留如实登记**：`mysql_tables` 的**收尾清理**仍只按 `DRILL_MONTH` ⇒ 跨月零点那一次运行
    可能在自己的账号下留一行旧月残行；它**不影响任何判据**（每个用例的幂等键都是随机新值、
    读行按任务月且限定自己的账号），故按"已知边界"登记，而不是把夹具签名叫成动态月。

## F-7 本轮门禁原始输出（各一次、逐条单跑、无并发；工作目录 `services/aicore`）

```text
$ & .\.venv\Scripts\python.exe -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider
1515 passed, 13 skipped, 68 deselected, 8 warnings in 78.36s (0:01:18)                exit=0
$ & .\.venv\Scripts\python.exe -m ruff check .
All checks passed!                                                                     exit=0
```

- **与基线逐字一致**：默认段 **`1515 passed / 13 skipped / 68 deselected`**（与本报告 §5 表第 1 行同）。
  本轮**只改文档与证据编码**（外加 1 份测试文件的契约现读/边界登记），故这条门禁的作用是**确认未破坏**：
  数字**一条不差**。
- **`tests/` 那一处改动的现场验证（本轮为此单跑，属工单允许的"证据"而非新门禁）**：

```text
$ & .\.venv\Scripts\python.exe -m pytest -q -o addopts="" -m integration tests/integration/test_ocr_pipeline_mysql.py -p no:cacheprovider
4 passed in 0.87s                                                                      exit=0
```

  （该文件 4 条判据全绿 —— 含被改动的四段主判据与幂等计数判据 ⇒ 现读 `openapi.yaml` 与"只建表"兜底都工作正常。）
- **未动**：`-m integration` 全段、覆盖率、`lint-imports`、混跑 —— 它们**不在本轮工单**的必跑清单里；
  混跑的 32 failed 按工单**明确不动**（预先存在，待用户裁定）。

## F-8 本节的残余风险（如实登记）

| # | 风险 | 现状 |
|---|---|---|
| F1 | §2.2 的那块输出**永久没有证据文件** | 这是**刻意的**：它的字面值不可复现（见 F-2）。可复核的是**同形的真产物** `evidence/task9-four-segment-ac-m1-11.txt` 与**常驻自证**用例 |
| F2 | 本次转换的 `git diff` 仍显示 `Bin` | `git` 对"一侧为二进制"的改动对即打 `Bin`（旧侧是 UTF-16LE）；新侧可读性由 `git show :<file>` 与"模拟后续编辑"两条实测证明（F-4） |
| F3 | `task9-mixed-run-diagnosis.txt` 的差额 2 条**因果**未逐字取证 | 已按"与 `89ad47d` 的 F13 补判据一致"**如实标注为一致性观察**，未写成定论 |
| F4 | 跨月零点窗口的**收尾清理**仍是 `DRILL_MONTH` | 已在测试文件与本报告中登记为已知边界；判据不依赖它（F-6） |
| F5 | I-2 的 ② 那一半（分级档位）**仍未交付** | 这是**契约缺口**，不是报告问题；落点 `14.4` / M2 契约演进，**MUST NOT 读成已闭** |

---

## F-9 全支终审修复轮（2026-09-21）：分诊表更正、漏项补报、跨任务重复实现登记

> 本节由**全支终审**（`whole-branch-review.md`）触发，只处理**登记与说明**类问题；
> 功能修复（`env.py` 日志、I-1 判据）与证据重编码（R43）**不在本节**，它们各自有独立提交。
> **本节不改任何判据**，所有更正都是"就地加更正块 + 原句保留不删"（沿用 R44 口径）。

### F-9.1 分诊表落点更正（终审 M-2 / M-4）

四项落点被终审判为**不可执行或自相矛盾**，逐条更正如下。**原处置文字一律保留**（见 §4 表体），
本小节是**追加的权威落点**。

| # | 原落点 | 为什么不可执行（终审实测） | **更正后的落点** |
|---|---|---|---|
| **#2** | 「**归后续组**（第 3 组）：改列序要真库迁移 + 需新判据」 | `tasks.md:27-34` 的 `3.1`~`3.8` **全为 `- [x]`** ⇒ 第 3 组已收口，全仓无"重开第 3 组"的任务 | **`14.2`**（`tasks.md:243`，唯一未开工的**红线合规自检取证**任务）：登记为「**结构性缺口，M1 不修**」——本缺陷只在"老月表 vs 新建月表列序不一致"时可见，而**全仓不存在老月表**（M1 首次上线，所有月表都由当前模板建出）；列序差异**不影响任何读写**（列按名绑定）。**须由 `14.2` 的取证记录承载"已知不一致 + 为何不阻断"** |
| **#5** | 「**归后续组**（第 3 组）：补离线判据需造迁移夹具，属该组范围」 | 同上 | **`14.2` 同组**（与 #2 并成一件事）：两者都是"迁移筛选表达式的离线判据缺口"。夹具已存在——`tests/repository/test_migration.py` 的 `probe_tmp` 夹具（临时迁移树 + 真 SQLite/真 MySQL），**不需要新造夹具** ⇒ 成本比原判断低，登记为「**可低成本补，M1 未做**」 |
| **#4** | 「**归后续组**（`14.4` 文档口径同步）：改 `er.md` 头部版本行须按 db-design 规范同步 README/PDD」 | `tasks.md:245` 的 `14.4` 正文只含 **PDD §6.4.13 路径 / AICORE README §3.2/§4.2 / SSOT §2.12** 三处，**不覆盖 `er.md` 头部版本行** | 「**明确不改（本组不修）**」，理由：`er.md:4` 引的 `docs/design/产品设计文档.md` **v1.19** 是**上游文档的真实版本**（不是过期引用），而 `er.md:9` 自己的版本行已是 **v1.4**、`openapi.yaml` 已同步为 v1.1.0 ⇒ 这一行**当前是准确的**，终审 M-3 列它是因为**报告侧**把它记成了待修。⇒ 落点改为「**无需动作**」，并撤出 `14.4` 的承接范围（`14.4` 不覆盖它，不应假装覆盖） |
| **#27** | 「**归后续组**：…属第 14 组文档同步」 | 同上：`14.4` 只列了 PDD/README/SSOT 三处，未列 `api/ocr.py` 的行号引用 | **`14.4`（保留，但补明修正策略）**：`api/ocr.py` 的 docstring 属于"与 `openapi.yaml` 的一致性文字"，落进 `14.4` 是恰当的；**但正确修法不是"更新行号"**——该文件 `:3-5` 自己逐字写着「行号**不写死**」，同一文件却写死了 5 处已过期的行号（终审 Nit 4：`:30`→实 `:83-84`、`:116`→`:702-706`、`:128`→`:707-711`、`:141`→`:712-723`、`:160`→`:790-807`）。⇒ 落点写为「**改成按键名定位**（与 `:3-5` 的自述一致），不是再更新一次行号」；R31 已修过一次、现在又漂了，正是"更新行号"这条路线失效的证据 |

### F-9.2 `#39` / `#40` 的自相矛盾（终审 M-4）

**矛盾**：`#39`（`:298`）要求「与 **#40**（同文件 F8 的 FAILED/`error_code` 落库）**并成一件事**做」，
而 `#40`（`:299`）的处置是「**明确不改**」⇒ **要合并的对象被判为不做**。

**二选一（本节裁定）**：**选 `#39` 的"要做"，撤 `#40` 的"明确不改"的承接关系**。

理由（逐条可核）：

1. `#39` 是**判据本体缺口**——`tests/api/test_ocr_degrade.py:574` 的 docstring **承诺**"库里确实多一行
   `PROCESSING`"，而用例体**从未断言 `ai_task` 行**。"docstring 承诺了、用例没做"是本组反复打的形态
   （R32/R34：**自述也是判据**）；这与 `#40` 的"仅登记不算缺陷"**性质不同**；
2. `#40` 的"明确不改"引用的是**评审自己的原话**「仅登记不算缺陷」（`review-task-6.md:228`）——
   该结论**成立**，故 `#40` 本身**维持"明确不改"**；
3. 但 `#39` 的落点**不应再过继给 `#40`**：`#39` 要的是"该文件自己断言 `ai_task` 行"，
   与 `#40` 说的"FAILED/`error_code` 落库由集成用例覆盖"是**两件事**（前者是 `PROCESSING` 行、
   后者是 `FAILED` + `error_code` 列）。
4. ⇒ **更正**：`#39` 的落点改为「**独立一件事**：给 `tests/api/test_ocr_degrade.py` 加裸 SQL 读行助手，
   用例体直接断言 `ai_task` 多一行 `PROCESSING`；**不再与 `#40` 合并**」。
   `#40` 保持"明确不改"。两条各自成立，不再互相引用。

**分布修正**：`#40` 仍在"明确不改"、`#39` 仍在"归后续组"⇒ **§4 表尾的分布（14 / 15 / 18 / 4）不变**，
本次只切断两条之间的**承接关系**。

### F-9.3 `#41` 行尾错交叉引用（终审 M-4）

`#41`（`:300`）行尾写「其中 N-1 类（恒真）由 **#47** 承接」。**#47 是"`model_meta` 键集合"**
（`:306`），**不是**恒真项。真正承接恒真项的是 **`#48`**（`:307`，`isinstance(..., str)` 恒真）。
⇒ **更正为 `#48`**。（终审 M-4 的判定逐字一致。）

### F-9.4 补报 2 条漏项（终审 M-3）

分诊表**从未出现**这两条（表内 0 处置），而它们来源明确、至今未修。两条均已按"就地更正 / 登记缺口"处置。

#### ① T3 F6 —— 两句**已过期**的注释（**本轮已就地更正**）

| 文件:行 | 原句（**保留不删**） | 为何过期 |
|---|---|---|
| `tests/integration/test_failure_codes_mysql.py:369` | «M1 的受理路径**不调通道**（`handlers={}`，没有 OCR 执行）…» | 组合根第 5 组 Task 3 已注入**真** `OcrTaskHandler` |
| `tests/api/test_ocr_submit.py:604` | «（`main.py` 注的是 `handlers={}`、`service/ocr_service.py` 还是空壳）⇒ 字面判据没有落点» | `main.py` 不再是 `handlers={}`；`ocr_service.py` 已是完整实现 |

**处置**：两处各加「就地更正」块，**原句保留**，并注明当下的正确口径。
**不改任何断言**（`ruff check` 对两文件全过）。第 2 处额外登记：字面判据「真 Provider 调用计数不增加」
**已补**，落点 `tests/integration/test_ocr_pipeline_mysql.py`（`tasks.md` 4.9 收口登记），
本用例仍是**离线等价形态**，两条并存、分工不同。

#### ② T5 E-1 —— `maxLength: 32` **从未比对**（**如实登记为缺口**）

**来源**：`review-task-5.md:132` / `:156`；`task-5-report.md:356` / `:394`、`re-review-task-5.md:257`
三处均记"缓期、未做"，但**分诊表内 T5 只到 F7**，此条**一行都没有**。

**实测复核（本轮自跑，2026-09-21）**：

```
$ Select-String -Path tests\api\test_ocr_contract.py -Pattern "maxLength"
（0 命中）
$ Select-String -Path docs\openapi.yaml -Pattern "maxLength"
138: maxLength: 32          <- TaskAccepted.taskId（受理回执）
801: maxLength: 32          <- TaskResult.taskId（轮询回执）
```

而 `tests/api/test_ocr_contract.py` 对 `TaskAccepted.taskId` 只有 **`pattern`** 断言
（`:185-186`：`re.fullmatch(declared["properties"]["taskId"]["pattern"], task_id)`），
**`maxLength: 32` 从未被读过** ⇒ 契约把长度写死 32、而判据只钉了形态，两者**可以静默漂移**。

**为什么这仍然不算严重**：`pattern` 是 `^task_[0-9]{6}[0-9a-f]{21}$` ⇒ 长度被形态**蕴含**
（`5 + 6 + 21 = 32`），故当前**没有**实际判别力损失；风险在"有人改 `pattern` 放宽长度、
而 `maxLength` 没跟着改（或反之）"这类**契约内部不自洽**。

**落点（缺口登记，本轮不修）**：`tests/api/test_ocr_contract.py` 的 `TaskAccepted` 判据处补一条
`maxLength` 比对（读 `declared["properties"]["taskId"]["maxLength"]`，与 `len(task_id)` 比），
**并与 `pattern` 蕴含的长度交叉断言**（`5 + 6 + 21 == 32` 现算，不抄字面量）——
后者才是这条的真正价值：它同时守住"契约两个约束自洽"。
**该文件不在 Task 9 工单 Files 内**，故按 T5 其余项的先例（#26/#28/#30/#32）归入同一批，不擅自改。

### F-9.5 终审查出的 3 处"同一规则多实现"（终审 §"跨任务一致性"，**本轮全部登记、不改**）

> 总口径：**都不致错**，且**都在本组 diff 之外或已显式登记**；本组取向是"一条规则一处实现"，
> 故逐条给出**落点**与**为何现在不改 / 该谁改**。**本轮不动 `src/`**（终审也已确认 `src/` 零改动）。

#### ① naive → UTC 归一 **3 处**

```
$ Select-String -Path src\aicore -Pattern "replace\(tzinfo=UTC\)"
src\aicore\service\task\query.py:357          return value if value.tzinfo is not None else value.replace(tzinfo=UTC)
src\aicore\api\tasks.py:343                   normalized = value if value.tzinfo is not None else value.replace(tzinfo=UTC)
src\aicore\repository\task_lease_store.py:430 created_at = created_at.replace(tzinfo=UTC)
```

**规则**：库里 naive `DATETIME` 的语义是 UTC。
**为何现在不改**：`query.py:350-355` **自己就登记了**与 `_utc_iso` 的重复及其后果
（"响应里的时间与分片月按不同时区解释"）⇒ 这是**已被承认的重复**，不是隐性漂移；
`task_lease_store.py:415-426` 是**组前**实现（不在本组 diff）。
**落点 / 该谁改**：唯一自然落点是 **`core/`**（datetime 归一是 core 层语义，且 `core` 不得依赖业务层，
故 3 处可共同依赖它）——属**跨层收敛**，不是本组收口能定的；登记为"**组外债 + 收敛落点 `core/`**"。
**风险**：低（三处逐字同规则；漂移方向是"时间偏移几小时"，会被 `_assert_shard_month_matches_task_id` 抓到）。

#### ② `level is None or level is LOW` **3 处**

```
$ Select-String -Path src\aicore -Pattern "level is None or level is ConfidenceLevel.LOW"
src\aicore\service\task\confidence.py:208     needs_manual_review=level is None or level is ConfidenceLevel.LOW,   # grade() 内
src\aicore\service\ocr_service.py:685         return level is None or level is ConfidenceLevel.LOW                 # _payload_is_unreadable
src\aicore\service\ocr_service.py:785         return level is None or level is ConfidenceLevel.LOW                 # _needs_manual_review
```

**`grade()` 是否真的没有生产调用方 —— 核实结论：确认没有**（与终审 §"跨任务一致性"一致）。

```
$ Select-String -Path src\aicore -Pattern "grade\("
（0 命中；`grade` 仅在 confidence.py:79 的 __all__ 与 :186 的定义处出现）
$ Select-String -Path tests -Pattern "grade\("
tests\unit\test_confidence.py:169/186/187/263/265/333/340   （唯一调用方是测试）
```

⇒ **登记为"机制已就位、未接入"**，与 `tasks.md:48` 的 `run_cpu_bound`（`4.8` 缓期登记）**同形**：
`grade()` 是一个**完整的、被导出的、有判据的**API，但**生产代码走的是 `classify_confidence`**
（`ocr_service.py:684` / `:780`）+ 各自那一行谓词。
**为何现在不改**：`#34`（T6 F2）已判"**明确不改**"并给了实质理由——`_payload_is_unreadable` 与
`_needs_manual_review` 的**语义不同**（前者答"图可不可读"、后者答"要不要转人工"），
把三处并成一个函数会造出"含义模糊的谓词"；**而 `grade()` 那一处是第三份**，收敛它需要先裁定
"`grade()` 到底要不要接入生产"。
**落点 / 该谁改**：① 若 M2 分级档位落地（`14.4` / M2 契约演进）时决定接入 `grade()`，
则**同时**把两处谓词改为调它；② 若决定不接入，则**删 `grade()` 或把它的 docstring 标注为"未接入"**，
否则它会持续被读成"生产在用的分级入口"。**该裁定落在 M2，不属本组**。
**本轮动作**：**登记 + 给落点**，不动代码（避免与 `#34` 的"明确不改"打架）。

#### ③ `Validity` 四值**两份独立声明**

```
$ Select-String -Path src\aicore -Pattern "VALID., .EXPIRING"
src\aicore\service\ocr_match.py:100   type Validity = Literal["VALID", "EXPIRING", "EXPIRED", "UNKNOWN"]
src\aicore\api\tasks.py:148           validity: Literal["VALID", "EXPIRING", "EXPIRED", "UNKNOWN"]
```

**为何现在不改**：漂移方向**响亮失败**（pydantic 报 `ValidationError` → `5000`），故终审定 Minor；
且 `api → service` 是**允许方向**（六层契约只禁 `service → api`），可直接
`from aicore.service.ocr_match import Validity` 收敛。
**落点 / 该谁改**：`api/tasks.py` 的 `MatchResult.validity` 改为 import 该 type alias 即可
（**一处、一行**）；**属下次动 `api/tasks.py` 时顺手做**，本轮为"零 `src/` 改动"不动它。

#### ④ 附带：`_FIELD_NAME_KEY` 在 **两处**各定义一次（终审同段列出）

```
src\aicore\service\ocr_match.py:96   _FIELD_NAME_KEY: Final = "fieldName"
src\aicore\service\task\query.py:104 _FIELD_NAME_KEY: Final = "fieldName"
```

**为何现在不改**：两者都在 **service 层内部**、都是同一字面量，且 `query.py:100-109` 的注释
逐字写明"它们是跨服务契约名…集中一处才好审"⇒ 这是**按模块集中**、不是漂移；
`query.py` 是**读侧**、`ocr_match.py` 是**写侧规则表**，两者不互相 import（`query.py:351` 的
`MUST NOT 再翻译一次` 同一条取向）。
**落点**：与 ③ 同批——若要收敛，正确落点是 **contract 常量模块**（例如 `core/contract.py`），
而不是让 service 内部两个模块互相 import（那会造出**跨职责依赖**）。
**风险**：极低（改一处忘另一处的表现是"键名拼错"，而两端各有判据现读 `openapi.yaml`）。

#### ⑤ M-10 自述的指向（「§5 清单第 3~5 条」）**逐条收口**（2026-09-21 补记）

终审 M-10 的原话是「三处『同一规则两处实现』（都不致错，但可机械消除）——**详见 §5 清单第 3~5 条**」，
而上面 ①②③④ 落在的是 §5 的**第 2 条**（时间归一）、**第 5 条**（`needs_manual_review` 谓词）
与 **M-12**（`Validity`）——**与 M-10 的指向不是同一组**。为免两条口径对不上，这里把 §5 第 3~5 条**逐条收口**：

| §5 条 | 事项 | 本轮机械复核（原始输出见下） | 处置 |
|---|---|---|---|
| **第 3 条** | 阈值快照键名 `MODEL_META_THRESHOLDS_KEY` | `src` 内 8 处命中 = **7 处同一常量**（`:109` 定义、`:72` `__all__`、`:82`/`:121` import、`:219`/`:230`/`:586` 使用）+ **1 行 docstring**（`ocr_service.py:573`）；键名字面量在 `src` 内只剩 **1 处实现**（`provider/results.py:131`）+ 1 处定义点（`confidence.py:109`） | **登记为结构性重复，本轮不改**：终审同条已判「不算缺陷」。`provider` 层不得被 `service` import（契约 2 只放行 `provider.base`）⇒ `provider/results.py` **只能**写自己的键名；它被 `ocr_service.py:586` 的 `pop` + 端到端判据钉住。**落点**：随 `provider` 层收敛时一并看 |
| **第 4 条** | 分片月来源（`ShardKey(...)` 调用点） | `src` 内 13 处命中 = **10 个真实调用点** + 3 处 docstring（`ocr_service.py:11`、`query.py:27`、`:129`） | **无需动作**：终审抽查 6 个调用点判「口径一致 ✅」；本轮把**全部 10 个**列出，终审未列的 3 个同语义——`task_repo.py:140`（`insert` 用**被写入的同一个** `created_at` 字段，`:133-138` 逐字写明"结构上不存在漂移"）、`task_lease_store.py:190`（**扫描哨兵月**=当前月，不是分片来源）、`query.py:381`（**交叉断言**本身）⇒ 与终审结论一致 |
| **第 5 条** | `needs_manual_review` 谓词 3 份 | 见上一小节 **②** 的三处 grep（`confidence.py:208`、`ocr_service.py:685`、`:785`） | 与 ② 同一处置：**登记 + 落点 M2，本轮不改** |

```powershell
$ Get-ChildItem -Recurse -Filter *.py src\aicore | Select-String -Pattern 'MODEL_META_THRESHOLDS_KEY' | ...
src\aicore\service\ocr_service.py:121: MODEL_META_THRESHOLDS_KEY,
src\aicore\service\ocr_service.py:573: 快照的键名只有一处定义（`MODEL_META_THRESHOLDS_KEY`）。在这里手写一个字面量就等于
src\aicore\service\ocr_service.py:586: identity_meta.pop(MODEL_META_THRESHOLDS_KEY, None)
src\aicore\service\task\confidence.py:72: "MODEL_META_THRESHOLDS_KEY",
src\aicore\service\task\confidence.py:109: MODEL_META_THRESHOLDS_KEY: Final = "thresholds"
src\aicore\service\task\confidence.py:230: raw = model_meta.get(MODEL_META_THRESHOLDS_KEY)
src\aicore\service\task\submit.py:82: from aicore.service.task.confidence import MODEL_META_THRESHOLDS_KEY
src\aicore\service\task\submit.py:219: model_meta={MODEL_META_THRESHOLDS_KEY: dict(thresholds)},

$ Get-ChildItem -Recurse -Filter *.py src\aicore | Select-String -Pattern '\"thresholds\"' | ...
src\aicore\provider\results.py:131: "thresholds": dict(self.thresholds),        # ← src 内唯一实现侧字面量
src\aicore\service\ocr_service.py:500: `"thresholds": {}`，合并前 MUST 剔除它，否则会把受理期冻的那一份覆盖成空。
src\aicore\service\ocr_service.py:553: **含 `"thresholds": dict(self.thresholds)`**（`:131`）；而三个真实通道实现的 `_identity()`
src\aicore\service\ocr_service.py:555: ⇒ 实际返回 `"thresholds": {}`。
src\aicore\service\ocr_service.py:571: ## 键名从 `service/task/confidence` 导入（MUST NOT 手写 `"thresholds"`）
src\aicore\service\task\confidence.py:109: MODEL_META_THRESHOLDS_KEY: Final = "thresholds"        # ← 唯一定义点
src\aicore\service\task\submit.py:177: | `model_meta` | **只放阈值快照** `{"thresholds": {...}}`（见下） | §6.1 L295 + `spec.md:128` |

$ Get-ChildItem -Recurse -Filter *.py src\aicore | Select-String -Pattern 'ShardKey\(' | ...
src\aicore\repository\task_lease_store.py:190: return ShardKey(account_id=SCAN_ACCOUNT_SENTINEL, created_at=now).month
src\aicore\repository\task_lease_store.py:305: shard = ShardKey(account_id=account_id, created_at=created_at)
src\aicore\repository\task_lease_store.py:375: shard = ShardKey(account_id=account_id, created_at=created_at)
src\aicore\repository\task_repo.py:140: key = ShardKey(account_id=entity.account_id, created_at=entity.created_at)
src\aicore\service\ocr_service.py:11: | 1 | `ShardKey(account_id=task.account_id, created_at=task.created_at)` | —— |   # docstring
src\aicore\service\ocr_service.py:264: shard = ShardKey(account_id=task.account_id, created_at=task.created_at)
src\aicore\service\task\query.py:27: `ShardKey(account_id, created_at)`——分片键的两个分量都得由服务端认定的事实给出。  # docstring
src\aicore\service\task\query.py:129: `ShardKey(account_id, created_at)` 要用——分片键的两个分量都必须由**服务端认定的**  # docstring
src\aicore\service\task\query.py:211: shard=ShardKey(account_id=account_id, created_at=at),
src\aicore\service\task\query.py:281: shard=ShardKey(account_id=account_id, created_at=at),
src\aicore\service\task\query.py:329: shard = ShardKey(account_id=snapshot.account_id, created_at=_as_utc(snapshot.created_at))
src\aicore\service\task\query.py:381: by_created_at = ShardKey(
src\aicore\service\task\submit.py:306: shard = ShardKey(account_id=account_id, created_at=now)
```

### F-9.6 **判据盲区**：`query.py` 侧多写一个 `OcrField` 键，判据**看不到**（终审 M-9）

**终审实测**（真源码变异：`query.py::_ocr_field_to_contract` 的元素多一个 `"extraKey": 1`）：

```
$ git diff --numstat -- services/aicore/src/aicore/service/task/query.py
1	1	services/aicore/src/aicore/service/task/query.py
$ <venv>\python.exe -m pytest "tests/api/test_task_poll.py::test_succeeded_ocr_task_returns_the_full_ocr_result_shape" -o addopts="" -m "not integration" -q
1 passed in 0.93s                       # ← 判据仍绿
SERVICE MAPPING fields[0] = {'fieldName': 'x', 'value': 'y', 'confidence': 0.5, 'extraKey': 1}
AFTER pydantic          = {'fieldName': 'x', 'value': 'y', 'confidence': 0.5}
```

**定性**：**不是契约违规**——`api/tasks.py::OcrResult.model_validate` 是**收口点**，
pydantic 默认丢弃契约外键 ⇒ **响应干净**，`src` 的设计是对的。
问题是 `test_task_poll.py:594-596` 的 docstring **措辞过宽**（它声称"形状恰好相等：
多一个字段说明实现把库里的列名漏了出去"），而它守的是**响应**、不是 **service 映射**
⇒ 本组"多写一个键即红"的方法论在这条路径上**不成立**。

**补强建议（低成本，具体到落点）**：**在 `query.py` 自己的出口加一条常驻自检**，
而不是去改判据的措辞：

```python
# query.py::_ocr_field_to_contract 的 return 之前
out = {_FIELD_NAME_KEY: item[_FIELD_NAME_KEY], "value": item["value"],
       _CONFIDENCE_KEY: item[_CONFIDENCE_KEY]}
if set(out) != _OCR_FIELD_REQUIRED:            # 读侧的唯一键集合常量（:114，现读契约 required）
    raise AiCoreError(...)                     # 出口自检：读侧 MUST NOT 多写键
return out
```

**为什么这是低成本且正确的**：① 只需 **1 个 `if` + 1 行 `raise`**，无需新夹具、无需造脏行；
② 它复用**已经存在**的常量 `_OCR_FIELD_REQUIRED`（`:114`，逐字对应 `openapi.yaml` 的
`OcrField.required`）——**不引入第二份契约口径**，故不与"一条规则一处实现"冲突；
③ 它把判据从"响应层"**前移到 service 出口**，正是盲区所在那一层；
④ 它**不改任何既有判据**，故不存在"削弱判据"的风险。

**为何本轮不修**：本轮工单对 `src/` 的授权只到 `env.py`（①）与 `core/logging.py`（①），
`query.py` 不在其内；且终审**明确只要求"给出低成本补强建议或明确登记不修的理由"**。
⇒ 本节**给出建议 + 落点**，登记为「**可低成本补，本轮未做**」。
**落点**：下次动 `service/task/query.py` 时一并加（或作为 `14.2` 红线自检的一个子项）。

### F-9.7 **提交卫生**：更宽区间有 **4 个提交**把 task 报告混进代码提交（终审 M-13）

**指定区间 `56ca576..b6a8d96` 的 7 个代码提交全部干净**（只含 `services/aicore/**`，与 `tasks.md:108` 一致）。
**更宽区间**（真实组区间 `580e340..b6a8d96`）内有 **4 个**同时命中"代码路径 × `docs/superpowers` 路径"：

| SHA | subject | 混进的报告 |
|---|---|---|
| `9d0209110e679354e176f9d28a3a4fe6d5d07de7` | `feat(aicore): 落地图像脱敏前置阶段（fail-closed，失败与超时同归 4003）` | `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-2-report.md` |
| `d5a5a029109fdcc1d8edb7a252d96059d6a432f7` | `fix(aicore): R31 契约成功码同步为 202 并新增契约-路由一致性判据` | `…/task-5-report.md` |
| `be56a1b858944da694d635d3422f2e54bc6bef80` | `test(aicore): 修复轮 2 判据解析器改按有效路径 + 探针固化成常驻变异` | `…/task-5-report.md` |
| `1f12d8cb5729d40b2366f408c5378f83adcf047c` | `test(aicore): 解析器改按各层挂载前缀累加 + 更正自证里两处错误前提` | `…/task-5-report.md` |

（逐个实测：`9d02091` 代码侧 7 个文件 + 报告 1 个；`d5a5a02` 2 + 1；`be56a1b` 3 + 1；`1f12d8c` 1 + 1。
代码侧路径为 `services/aicore/{src,tests,deploy}/**`。）

**定性**：**Minor，登记不改**（历史提交无法在不改写历史的前提下修正，而本仓 MUST NOT `--amend`/push）。
**为何仍要登记**：台账自己接受"报告是过程证据"（`progress.md` 的 Task 2 记录），
但 Task 7/8/9 做到了"报告单独提交"⇒ **口径不一致**；且 3 个 Task 5 提交把**同一份**报告
反复带进代码 diff（同一文件三次进入代码提交的 diff 面）。
**落点**：本组收口已按 Task 7/8/9 的形态执行（修复轮的报告单独提交，见 `b6a8d96` 与本轮 `f1d6175`
之后的 docs 提交）；**前期的 4 个提交不追改**，只登记。

### F-9.8 本节自证与残余风险

| # | 项 | 现状 |
|---|---|---|
| 1 | **两条"同规则多实现"的收敛** | **未做**（`core/contract.py` 与 `core/` 的 datetime 归一分属两个跨层收敛，需先裁定落点）；已登记落点与"该谁改" |
| 2 | **`grade()` 是否接入生产** | **未裁定**（本轮只核实"无生产调用方"并登记为"机制已就位、未接入"）；裁定归 M2 |
| 3 | **`query.py` 出口自检** | **未做**（`src/` 授权范围外）；已给可复制的 3 行补丁与落点 |
| 4 | **T5 E-1 的 `maxLength`** | **未做**（`test_ocr_contract.py` 不在本工单 Files 内）；已给落点与"为何当前无判别力损失"（`pattern` 蕴含长度） |
| 5 | **#4 的实际动作** | **撤出 `14.4`**——`er.md:4` 引的是上游文档真实版本、当前准确，不需要动作。**这是本轮唯一"取消一个落点"的更正** |
| 6 | **#2 / #5 的落点改指 `14.2`** | `14.2` 是**未开工**任务（`tasks.md:243` 为 `- [ ]`）⇒ 落点可执行；但它本身也是 M1 收口之外的收口项，**不构成本组的交付承诺** |

---

## F-10 全支终审修复轮（env.py / I-1 / 分诊表）

> 本节由**接续实施者**在**被中断的修复轮**之后收尾落账。前半（`env.py` 的 R42 根因修复、
> I-1 判据假绿修复与阳性对照、R43 证据重编码、分诊表更正）由前序提交完成，**本节不重做它们**；
> 本节只做三件事：**① 逐项核验「报告里说 → 改动里做到没有」；② 把门禁电池补跑完并给原始输出；
> ③ 把「已提交但没有被验收」的遗留暴露出来**。写作口径照本组惯例：**原内容保留不删**，
> 更正处注明日期与依据。

### F-10.1 本节涉及的提交 SHA

| 角色 | SHA | 内容 |
|---|---|---|
| 起点 HEAD | `c89184c` | 控制者的 §12 第 4/5 项（R42 计数口径 30→32、I-2 区间口径）+ `tasks.md` 5.8 登记（**不在本轮**，MUST NOT 重写） |
| 起点前一个提交 | `f1d6175` | I-1 判据假绿修复（lifespan 二次运行覆盖沙盒）+ 阳性对照；R43 补完 7 份 UTF-16LE 证据 |
| 前序修复 | `1e3894d` | `deploy/sql/migration/env.py::_apply_migration_logging()`（`disable_existing_loggers=False` + 并回原有 root 处理器）、`src/aicore/core/logging.py::_reenable_service_loggers()`、`tests/unit/test_logging.py` 常驻判据 |
| **本轮①** | `34bf78f` | `docs(aicore): 分诊表更正与漏项补报（终审 M-2/M-3/M-4/M-9/M-10/M-12/M-13）` —— 只含 `task-9-report.md` |
| **本轮②** | `7e1097a` | `docs(aicore): 就地更正两处已过期的注释（终审 M-3 的 T3 F6）` —— 只含那两个测试文件（**零删除行**，22 行全在 docstring 里） |
| **本轮③** | `6859238` | `test(aicore): R42 常驻判据自足化（改走 Alembic 离线加载 env.py，去掉默认段对真 MySQL 的依赖）+ 两半变异自证；并修 f1d6175 遗留的两处注释超长（E501，零语义）` |
| **本提交④** | 本文件所在 docs 提交（`git log -1 --name-only` 即只含 `task-9-report.md`） | 本节落账 |

`1e3894d` / `f1d6175` **MUST NOT 重写、MUST NOT `--amend`**（硬约束），本轮对它们的唯一处置是
**③ 里那两处超长注释的零语义折行**（见 F-10.7）。

### F-10.2 交付级 diff（含 `--numstat` 与 `--shortstat`）

```powershell
$ git diff --shortstat f1d6175..6859238
 7 files changed, 637 insertions(+), 82 deletions(-)

$ git diff --numstat f1d6175..6859238
36      7       docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/progress.md      <- 控制者 c89184c（不在本轮）
311     0       docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-9-report.md <- 本轮①
13      0       openspec/changes/implement-aicore-service/tasks.md              <- 控制者 c89184c（不在本轮）
10      0       services/aicore/tests/api/test_ocr_submit.py                    <- 本轮②
4       2       services/aicore/tests/api/test_task_poll.py                     <- 本轮③（只折行两句注释）
12      0       services/aicore/tests/integration/test_failure_codes_mysql.py   <- 本轮②
251     73      services/aicore/tests/unit/test_logging.py                      <- 本轮③
```

**就地更正（2026-09-22，全支终审复审 Nit-6）**：上面七行的**路径原本是缩写**（`docs/.../progress.md`
这种），数字逐字正确但路径不可逐字复现 ⇒ 已按 `git diff --numstat f1d6175..6859238` 的原始
输出**补齐为完整路径**（数字与 `--shortstat` 的 `7 files changed, 637 insertions(+), 82 deletions(-)`
一字未动）。

逐提交 `git show --numstat`：

```powershell
$ git show --numstat --format='%h %s' 34bf78f
34bf78f docs(aicore): 分诊表更正与漏项补报（终审 M-2/M-3/M-4/M-9/M-10/M-12/M-13）
311     0       docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-9-report.md

$ git show --numstat --format='%h %s' 7e1097a
7e1097a docs(aicore): 就地更正两处已过期的注释（终审 M-3 的 T3 F6）
10      0       services/aicore/tests/api/test_ocr_submit.py
12      0       services/aicore/tests/integration/test_failure_codes_mysql.py

$ git show --numstat --format='%h %s' 6859238
6859238 test(aicore): R42 常驻判据自足化（…）+ 两半变异自证；并修 f1d6175 遗留的两处注释超长（E501，零语义）
4       2       services/aicore/tests/api/test_task_poll.py
251     73      services/aicore/tests/unit/test_logging.py
```

`f1d6175..④`（把本节所在的 docs 提交算进来）= **7 files changed, 875 insertions(+), 82 deletions(-)**
——即 ③ 的 `637` 加上**本节自身的 `+238/−0`**（④ 只追加 `task-9-report.md` 的 F-10，`git show --numstat ④` 可直接复核；④ 不改任何代码/判据）。
**注**：交付 diff 里的 `progress.md` / `tasks.md` 两行是**控制者 `c89184c`** 的内容，本轮的
3 个提交**一行都没碰**它们（MUST NOT 改，见硬约束）。

### F-10.3 门禁电池（原始输出；逐条单跑、无并发、带超时）

解释器（**唯一**，七条门禁全部用它）：`D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`
工作目录：`services\aicore`（F-10.2 的 git 命令在 worktree 根 `D:\progrom\.worktrees\aicore-architecture`）；
`PYTHONUTF8=1`；每条命令都加 `-p no:cacheprovider`。

| # | 命令 | 结果（原始汇总行） | exit |
|---|---|---|---|
| 1 | `python -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider` | `1519 passed, 13 skipped, 68 deselected, 8 warnings in 79.07s (0:01:19)` | **0** |
| 2 | `python -m pytest -q -o addopts="" -m integration -p no:cacheprovider` | `68 passed, 1532 deselected in 33.96s` | **0** |
| 3 | `python -m pytest -q -o addopts="" -p no:cacheprovider`（**混跑**，不加 `-m`） | `1587 passed, 13 skipped, 8 warnings in 112.58s (0:01:52)`，`FAILED` 行数 **0** | **0** |
| 4 | `python -m ruff check .` | `All checks passed!` | **0** |
| 5 | `python -m mypy --strict src` | `Success: no issues found in 62 source files` | **0** |
| 6 | `.venv\Scripts\lint-imports.exe` | `Analyzed 62 files, 124 dependencies.` + `Contracts: 4 kept, 0 broken.`（四条契约逐条 `KEPT`） | **0** |
| 7 | `python -m pytest --cov --cov-report=term-missing -p no:cacheprovider` | `TOTAL 3110 101 97%` + `Required test coverage of 80.0% reached. Total coverage: 96.75%` + `1519 passed, 13 skipped, 68 deselected, 8 warnings in 82.36s (0:01:22)` | **0** |

**基线对齐**：默认段基线 `1515 passed` ⇒ 本轮 `1519`（`+1` = 前序 `1e3894d` 的常驻判据、
`+1` = 前序 `f1d6175` 的 I-1 阳性对照、`+2` = 本轮③新增的两条**变异自证**）；集成段回到基线
**`68 passed`**；覆盖率 基线 `96.74%` ⇒ `96.75%`；`ruff` / `mypy`（62 文件）/ `lint-imports`
（4 kept）均与基线一致。

#### F-10.3.1 「环境不可用」的过程记录（**已作废，保留原始输出**）

2026-09-22 上午首次开跑时，本机 MySQL / Redis **均不在运行**，导致门禁 1/2/3/7 不可复现：

```powershell
$ Get-Service MySQL            -> Status = Stopped（StartType = Automatic）
$ Start-Service MySQL          -> "Cannot open MySQL service on computer '.'."（非管理员，拒绝）
$ Test-NetConnection 127.0.0.1 -Port 3306  -> False
$ Test-NetConnection 127.0.0.1 -Port 6379  -> False

$ python -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider
1 failed, 1516 passed, 13 skipped, 68 deselected, 8 warnings in 91.17s (0:01:31)     # exit 1
FAILED tests/unit/test_logging.py::test_configuring_logging_restores_loggers_disabled_by_a_foreign_fileconfig
E   ConnectionRefusedError: [WinError 10061] 由于目标计算机积极拒绝，无法连接。
tests\conftest.py:302: ConnectionRefusedError            # pymysql -> sqlalchemy -> 127.0.0.1:3306

$ python -m pytest -q -o addopts="" -m integration -p no:cacheprovider
4 failed, 19 passed, 45 skipped, 1530 deselected in 203.68s (0:03:23)                # exit 1
FAILED tests/integration/test_lease_redis.py::test_attempt_counter_semantics_match_the_in_memory_store
FAILED tests/integration/test_lease_redis.py::test_both_implementations_truncate_defer_to_whole_milliseconds
FAILED tests/integration/test_lease_redis.py::test_both_implementations_do_not_defer_below_one_millisecond[0.0001]
FAILED tests/integration/test_lease_redis.py::test_both_implementations_do_not_defer_below_one_millisecond[0.0009]
E   redis.exceptions.ConnectionError: Error 22 connecting to 127.0.0.1:6379. 远程计算机拒绝网络连接。
```

**用户手工启动服务后已复现**（控制者用真实 TCP 连接复核：`mysql(3306) = True`、`redis(6379) = True`、
`Get-Service MySQL -> Running`），F-10.3 的七条门禁即**恢复后**的结果。
⇒ 上表这段**不是**代码缺陷的判据，它是「**当时环境不可用**」的过程记录；**它同时暴露了 F-10.7 的那条真缺陷**
（默认段的一条判据依赖真 MySQL）。

**一条就地更正（2026-09-22）**：本次开跑时我曾据
`Test-Path services\aicore\.env -> False` 判定「`.env` 丢失」，**这是错的**——那条命令**没给 `workdir`**，
相对路径落到了主检出 `D:\progrom`（而非 worktree `D:\progrom\.worktrees\aicore-architecture`），
查的是**另一棵树**。`.env` 在 worktree 里**存在**（控制者以绝对路径实测 `True`）。
⇒ 教训与 R36 同族：**相对路径 + 错误的 cwd 会静默地查错树**，本组凡"用相对路径取证"的命令
MUST 同时给出 `workdir`（本节 F-10.2 / F-10.3 的命令都在 `services\aicore` 或 worktree 根下执行，已逐条注明）。

#### F-10.3.2 阴性对照：判据**不再需要真库**（本轮③的直接验收）

把 MySQL / Redis 端点指到一个**必然拒绝**的端口（任何连接尝试都会立刻 `ConnectionRefused`）：

```powershell
$ $env:DSH_IT_MYSQL_PORT='1'; $env:DSH_IT_REDIS_PORT='1'
$ python -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider tests/unit/test_logging.py `
    -k "env_py_guard or configuring_logging_restores"
3 passed, 50 deselected in 0.46s          # exit 0
```

⇒ 判据 + 两条变异自证在**没有 MySQL / 没有 Redis** 的环境里同样绿（修复前同样的场景会红在
`ConnectionRefused [WinError 10061]`，见 F-10.3.1）。

#### F-10.3.3 R48 的两半变异自证（原始输出，阳性对照不红）

支配方式：把 `env.py::_apply_migration_logging` 的**两处破坏各自**摘掉一次（逐字锚点 + "锚点恰好
命中 1 次"自检），喂给**同一份判据函数** `_assert_env_load_kept_host_logging()`：

```text
[未变异（阳性对照）] => 判据绿（PASS）
[变异① 摘掉 disable_existing_loggers=False] => 判据红（FAILED）：加载 `env.py` 时禁用了宿主进程的服务日志器——这正是 R42 混跑 32 failed 的根因（`disable_existing_loggers` 必须是 `False`）：['aicore.core.config', 'aicore.core.errors', 'aicore.core.task_runner', 'aicore.main', 'aicore.provider._http', 'aicore.provider.cloud_ocr', 'aicore.provider.cloud_vision', 'aicore.provider.deepseek', 'aicore.provider.selector', 'aicore.repository.session', 'aicore.repository.task_lease_store', 'aicore.service.desensitize', 'aicore.service.ocr_service', 'aicore.service.task.submit']
[变异② 摘掉『并回原有 root 处理器』] => 判据红（FAILED）：`fileConfig` 把进程原有的 root 处理器清掉了、且没并回来——这一处`disable_existing_loggers=False` 管不到（那个开关只管日志器对象），故必须有`finally`里那次并回。当前 root.handlers = [<StreamHandler <stderr> (NOTSET)>]
```

对应到 pytest（**用例被真正收集**、**是断言失败**、**解释器同 F-10.3**，按 R38 三件套）：

```powershell
$ python -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider tests/unit/test_logging.py `
    -k "env_py_guard or configuring_logging_restores"
...                                                                      [100%]
3 passed, 50 deselected in 0.45s          # exit 0
```

⇒ **两半分别判红、阳性对照不红**；两处破坏**各自**有判据钉住（不再是"摘掉第二半也全绿"）。

**就地更正（2026-09-22，全支终审复审 Nit-4）**：上面变异①里那份被禁用日志器的清单
（以及台账 `progress.md:1302` 的"15 个"、`progress.md:1440` 的"14 个"）**个数是会话相关量**，
不是可复现事实——列表成员取决于当时 `logging.root.manager.loggerDict` 里**已存在**哪些服务
日志器（父级 `aicore`、`tests/unit/test_logging.py` 的探针日志器是否已建），**同一份代码实测
14~16**。判据本身只用**集合差**与 `match` 前缀、**不依赖**这个数，故结论不受影响；但把它写成
固定数字是"对工件的陈述而未先固定标识"（R36/R47 同族）。`progress.md` 是**控制者所有**
（本工单 MUST NOT 改），故那里的两处数字**未动**，在此登记。

### F-10.4 混跑（R42）改前 / 改后对照

| 时点 | 来源 | 原始汇总行 |
|---|---|---|
| **改前**（2026-09-21 21:00:07） | scratch `.fix-before-mixed.txt`（149,006 B，本轮读完留档后**已删除**） | `32 failed, 1551 passed, 13 skipped, 8 warnings in 121.74s (0:02:01)` |
| **改后**（2026-09-21 21:09:12） | scratch `.fix-after-mixed.txt`（6,186 B，同上**已删除**） | `1584 passed, 13 skipped, 8 warnings in 110.86s (0:01:50)` |
| **本轮重跑**（2026-09-22，最终树 = ③） | 门禁 3 的原始输出（上表逐字抄录） | `1587 passed, 13 skipped, 8 warnings in 112.58s (0:01:52)`，`FAILED` **0** |

**计数对齐**（三组互不矛盾）：

- 改前：`32 + 1551 + 13 = 1596` 条参与；**32 条 FAILED 全是"`caplog` 收不到记录"**（清单见 scratch 文件，
  与 §5.1 的根因诊断逐项相符）；
- 改后：`1584 + 13 = 1597`（**+1** = 前序 `1e3894d` 新增的常驻判据本身也进来了），`0 failed`；
- 本轮：`1587 + 13 = 1600`（`+2` = 本轮③ 新增的两条变异自证，`+1` = 前序 `f1d6175` 的 I-1 阳性对照
  是在上面那次 scratch 之后才提交的），`0 failed`。

⇒ **核心验收达成：`32 failed ⇒ 0 failed`**（混跑段不再有假红），且这条修复由 F-10.3.3 的两半变异
自证与 F-10.3.2 的**阴性对照**共同钉住。两个 scratch 探针文件**用完即删**，交付树里不留。

### F-10.5 §12 各条归属与状态（5 条最小修改集 / 展开 7 个 finding + §3 四条登记）

`whole-branch-review.md` §12 共 **5 条**，其中第 3 条捆了 **M-2/M-3/M-4** 三个 finding；另附 §3 的
四个"登记类"Minor。逐项如下：

| §12 | 内容 | 归属（谁做） | 状态 |
|---|---|---|---|
| **1** | **[I-1]** 修 `test_task_poll.py:2146` 第二客户端 + 补**界内 `confidence` ⇒ `200`** 阳性对照 | 前序 **`f1d6175`** | **完成**（不在本轮范围；本轮未改一行） |
| **2** | **[M-1]** 重编码 `evidence/task9-ruff.txt`（+ 决定 6 份 `task3-*` 的去留/豁免登记） | 前序 **`f1d6175`**（R43 补完 7 份 UTF-16LE） | **完成**（不在本轮范围）。附带：本轮修掉 `f1d6175` **遗留**的 2 处 E501（见 F-10.7） |
| **3a** | **[M-2]** 分诊表 #2 / #5 的落点指向**已收口**的第 3 组 ⇒ 不可执行 | **本轮①**（`34bf78f`，F-9.1） | **完成**：#2 / #5 改指 **`14.2`**（唯一未开工的红线自检任务），并写明"结构性缺口 / 可低成本补、M1 不修" |
| **3b** | **[M-3]** 分诊表**漏报**两条（T3 F6 两句过期注释、T5 E-1 的 `maxLength: 32` 未比对） | **本轮①+②**（`34bf78f` + `7e1097a`，F-9.4） | **完成**：T3 F6 **就地更正**（②，原句保留、零断言改动）；T5 E-1 **如实登记为缺口**并给落点（①）。**口径说明**见 F-10.6 第 1/2 行 |
| **3c** | **[M-4]** #4/#27 的 `14.4` 落点要么扩范围要么改指；#39 解掉与 #40 的矛盾；#41 行尾 `#47`→`#48` | **本轮①**（`34bf78f`，F-9.1/F-9.2/F-9.3） | **完成**：#4 改判「**无需动作**」（撤出 `14.4`）；#27 **保留 `14.4` 但改明策略**为"按键名定位、不再更新行号"；#39 **切断与 #40 的承接关系**（独立做，`#40` 维持"明确不改"）；#41 交叉引用更正为 **`#48`** |
| **4** | **[M-11]** `progress.md` / `tasks.md` 的 R42 措辞更正（基线 30 + 本组新增 2 条 = 32） | **控制者** `c89184c` | **完成**（**不在本轮**；本轮 MUST NOT 改 `tasks.md` / `progress.md`，实测未改） |
| **5** | **[I-2]** 更正"第 5 组区间"口径（`580e340..b6a8d96`） | **控制者** `c89184c` | **完成**（**不在本轮**） |
| §3 附 | **[M-9]** `query.py` 侧多写字段键判据看不到 | **本轮①**（F-9.6） | **登记完成**：给出 3 行"出口自检"补丁与落点；**未做**（`src/` 在授权范围外） |
| §3 附 | **[M-10]** 三处"同一规则两处实现"（→ §5 清单第 3~5 条） | **本轮①**（F-9.5 ①~④ **+ 本轮补的 ⑤**） | **登记完成**。⑤ 是接续时补的：终审 M-10 的自述落点是 **§5 第 3~5 条**，而原文只登记了 §5 第 2/5 条与 M-12 ⇒ 已补一张三行表把 §5 第 3/4/5 条**逐条收口**（含 grep 原文） |
| §3 附 | **[M-12]** `Validity` 四值两份独立声明 | **本轮①**（F-9.5③） | **登记完成**：落点 = `api/tasks.py` 改为 import type alias（一行）；**未做**（`src/` 外） |
| §3 附 | **[M-13]** 更宽区间有 4 个提交把报告混进代码提交 | **本轮①**（F-9.7） | **登记完成**：4 个 SHA 逐个列明；**不追改**历史，本轮起按"报告单独提交"执行（①②③④ 即为该口径的实例） |

### F-10.6 逐项核验：「报告里说 → 改动里做到没有」

| # | 报告（§12 / §3）要求 | 改动里实际做到 | 判定 |
|---|---|---|---|
| 1 | §12-3：**补 T3 F6 与 T5 E-1 两行** | 两条都**有处置**，但形态是 **`§F-9.4` 的"补报小节" + `§4` 表头的指向块**，**不是往 51 行表体里插两行**；报告里明确写了"该表行数因此仍是 51，但覆盖的 finding 数增加 2 条" | **实质完成，口径有差异**（理由见下一行）。**不重写**（改写别人的成品会丢掉已做的推理） |
| 2 | 同上：为什么不插行 | 插行会**同时推翻**三处已成立的口径：`§4` 表尾分布（已修 14 / 明确不改 15 / 归后续组 18 / 已闭 4 = **51**）、F-9.2 的"分布不变"、§8.1 的"抽查 20/51 行" | **接受现形态**：两条 finding 的可执行性（有落点、有处置、有证据）已达成；插行只改计数、不改结论。留待控制者裁定是否要改插行 |
| 3 | §12-3：**#2/#5 改落点** | F-9.1：`#2` → `14.2`（附"为何 M1 不修"：全仓无老月表、列序差异不影响读写）；`#5` → `14.2` 同组，并**纠正了原判断的成本**（`probe_tmp` 夹具已存在） | **做到** |
| 4 | §12-3：**#4/#27 的 `14.4` 落点要么扩范围要么改指** | `#4` → **撤出 `14.4`、判"无需动作"**（`er.md:4` 引的是上游真实版本、当前准确）；`#27` → 保留 `14.4`、改明策略为"按键名定位" | **做到**（选的是"改指"，并给了可核理由） |
| 5 | §12-3：**#39 解掉与 #40 的矛盾** | F-9.2：选"`#39` 独立做"，明确 `#39` 与 `#40` 是**两件事**（`PROCESSING` 行 vs `FAILED`/`error_code` 列），**切断承接关系** | **做到** |
| 6 | §12-3：**#41 行尾 `#47`→`#48`** | F-9.3：逐字更正，并说明 `#47` 是 `model_meta` 键集合、真正承接恒真项的是 `#48` | **做到** |
| 7 | §3 **M-9/M-10/M-12/M-13 登记** | F-9.6（M-9，含补丁与落点）/ F-9.5（M-10、M-12）/ F-9.7（M-13，4 个 SHA） | **做到**；其中 M-10 的"§5 第 3~5 条"指向由**本轮补的 ⑤** 收口 |
| 8 | §12-1 / §12-2（I-1、M-1） | 已在 `f1d6175`；本轮**只**修它遗留的 2 处 E501（折行注释） | **做到**（未重做已完成部分） |
| 9 | §12-4 / §12-5（M-11、I-2） | 控制者 `c89184c`；本轮未碰 `progress.md` / `tasks.md` | **做到**（不在范围） |

**判定结论：§12 中属于本轮的项（第 3 条全部 + §3 四条登记）全部覆盖，无遗漏**；
唯一"口径差异"是第 1 行（**补报小节 ≠ 往表里插两行**），理由与影响已在第 2 行写明，
留待控制者裁定是否需要改成插行（本轮**不擅自改**已提交的成品）。

### F-10.7 本轮新增的问题与修复：R42 判据"假自足"（**未验收提交的遗留**）

**定性（按控制者 2026-09-22 的裁定）**：这不是"环境问题"，而是**「已提交 ≠ 已验收」**——
`1e3894d` / `f1d6175` 是在**门禁电池没跑完**的情况下提交的，故其中至少有两处缺陷没被发现，
本轮接续者**补跑门禁后暴露出来**：

| 遗留 | 证据 | 处置 |
|---|---|---|
| **A. 默认段新增了对真 MySQL 的依赖** | `1e3894d` 新增的 `tests/unit/test_logging.py::test_configuring_logging_restores_loggers_disabled_by_a_foreign_fileconfig` 用 `command.revision(..., autogenerate=True)` 驱动 ⇒ **autogenerate 必须先连库**；其 docstring 却声称"**不连库**……默认段就能跑"。MySQL 一停，**默认段**立刻红（F-10.3.1 的原始输出） | **本轮③**：改为 **Alembic 离线加载**（`command.upgrade(cfg, <基线 revision>, sql=True)`，`env.py::run_migrations_offline()` 只渲染 SQL、不建连接），**保留"真加载 `env.py`"这条成因路径**；判据本体抽成 `_assert_env_load_kept_host_logging()` 四条断言；**并补上原版缺的第二处判据**（哨兵 root 处理器仍在）+ **两条变异自证**。**不 skip、不 mock 处理器**（否则等于判据可静默不跑） |
| **B. `ruff check .` 红：两处注释超长** | `tests/api/test_task_poll.py:2122`（103 > 100）、`:2181`（102 > 100），`git blame` 两行**都出自 `f1d6175`** | **本轮③**：**只重新折行注释**（4 增 2 删、零语义、不动断言），提交信息里单列该项 |

两处的**验收证据**分别是 F-10.3.3（R48 两半变异 + 阳性对照）与 F-10.3 门禁 4（`All checks passed!`，exit 0）。

### F-10.8 残余与未做项（如实登记，不假装闭）

| # | 项 | 现状 |
|---|---|---|
| 1 | **M-9 的 `query.py` 出口自检** | **未做**（`src/` 授权外）；已给可复制的 3 行补丁与落点 |
| 2 | **M-10 / M-12 的跨层收敛**（`core/` datetime 归一、`core/contract.py` 常量、`Validity` 改 import） | **未做**；落点与"该谁改"已在 F-9.5 逐条登记 |
| 3 | **T5 E-1 的 `maxLength: 32` 比对** | **未做**（`test_ocr_contract.py` 不在本工单 Files 内）；已给落点与"为何当前无判别力损失"（`pattern` 蕴含长度） |
| 4 | **`1e3894d` / `f1d6175` 的其余内容是否还有未验收项** | 本轮已跑完七条门禁（全绿）；**不能断言"再无别的"**——只可以说"**当前门禁清单**下没有红" |
| 5 | **两个 scratch 探针文件** | 数字已留档（F-10.4）后**已删除**；收工 `git status --porcelain` 只剩已提交内容 |
| 6 | **§12 第 1/2/4/5 项** | 不在本轮（`f1d6175` 与 `c89184c` 已完成），本轮未重做、未 `--amend` |

---

## F-11 复审 Minor / Nit 的处置（2026-09-22，最后一轮小修复）

**范围**：`re-review-fix-round.md`（`Approved with Minor`）的 **Minor-1 / Minor-2 / Minor-3** 与
**Nit-2 / Nit-3 / Nit-4 / Nit-6**。**不在本轮**：Minor-4（`progress.md` 的"§12 六项"）与 Nit-5
（均落在 `progress.md`，**控制者所有**且已就地更正）；Nit-1 是"登记类"（判据由绝对改增量 ⇒ **变宽**、
不涉及本轮三处破坏，且按 R32/R34 已在本报告登记）⇒ 本轮**不动判据**。

**提交**：① `ccec825`（`deploy/sql/migration/env.py` + `src/aicore/core/logging.py` +
`tests/unit/test_logging.py`）；② **本节所在的 docs 提交**（只追加本报告，不改任何代码/判据）。
**硬约束遵守**：未 `--amend`、未 push、未切分支、未 `git add -A`；提交用**显式路径**，
`git diff --cached --name-only` 逐字核对（① 只有上列 3 个文件）+ `--no-verify`，
且提交前 `git diff --cached --check` **exit 0**（非绿即中止，不靠放宽换绿）；未改
`tasks.md` / `progress.md`；**临时探针已全部删除**（收工 `git status --porcelain` 只剩本轮改动）。

**R52 起点核对**：工单写 `HEAD = 762e8ec`；实测 `git rev-parse HEAD` =
`762e8ece0fce066978938ccd1ee69a018f2c8bba`、分支 `feature/aicore-ocr-k01`、工作树起手**干净** ⇒ **一致**。

### F-11.1 Minor-1（R51）：`root.level` 复原 + 该机制的**全部**可观测状态

`env.py::_apply_migration_logging` 现在把 `root.level` 与处理器放在**同一处、同一取向**快照/复原：

```python
    root = logging.getLogger()
    handlers_before = list(root.handlers)
    level_before = root.level
    try:
        fileConfig(config_file_name, disable_existing_loggers=False)
    finally:
        for handler in handlers_before:
            if handler not in root.handlers:
                root.addHandler(handler)
        root.setLevel(level_before)
```

R51 要求的"全部可观测状态"枚举（**实测**，真 `alembic.ini`、`disable_existing_loggers=False`、
root 上先挂哨兵处理器、`root.level = DEBUG`、`manager.disable = 0`；已逐项写进函数 docstring）：

```text
BEFORE: {'root.level': 10, 'root.disabled': False, 'root.propagate': True, 'root.filters': [],
         'manager.disable': 0, 'n_handlers': 1, 'handlerList_len': 2, 'handlers_map_len': 0,
         'effective': 10}
AFTER : {'root.level': 30, 'root.disabled': False, 'root.propagate': True, 'root.filters': [],
         'manager.disable': 0, 'n_handlers': 1, 'handlerList_len': 1, 'handlers_map_len': 1,
         'effective': 30}
sentinel in root.handlers: False
sentinel._closed: True                          # _clearExistingHandlers() 把原有处理器 flush+close 了
restored root.level: 10    effective: 10
sentinel stream: 'PROBE-INFO-AFTER-LOAD\n'      # close 过的处理器**输出照旧**
emit worked: True
```

| 可观测状态 | 实测（前 → 后） | 本轮处置 |
|---|---|---|
| `root.handlers` | 哨兵被摘掉、换成 ini 的 `StreamHandler` | **复原**（第②处：丢掉的并回） |
| `root.level` | `10 (DEBUG) → 30 (WARNING)` | **复原**（第③处：`root.setLevel(level_before)`） |
| 已存在日志器的 `disabled` | 只有 `disable_existing_loggers=True` 时才置位；本文件传 `False` ⇒ 一个都不置 | **无须复原**（破坏在入口关掉；另有常驻判据钉住它没被改回 `True`） |
| `root.manager.disable` | `0 → 0` | **不复原**：`fileConfig` 不碰 `logging.disable()` 的总闸，**没有状态被改动** |
| `root.disabled` / `root.propagate` / `root.filters` | `False / True / []` 前后逐字相同 | **不复原**：三项都不被 `fileConfig` 触碰（`disable_existing` 只遍历 `loggerDict`，root 不在其中） |
| `logging._handlerList` / `logging._handlers` | `_handlerList` `2 → 1`；哨兵 `_closed` `False → True`（`_clearExistingHandlers()` 先 flush + close） | **登记不复原**：`close()` 不可逆，重建对象等于替宿主换处理器；残余仅"不再参与进程退出时 `logging.shutdown()` 收尾" |

**docstring 的过度声称已就地更正**：原句"修复后宿主进程的日志配置……依然**逐字可用**"改为
"日志依然**可用**"，并写明逐项复原的是 `handlers` / `level` / `disabled` 三项、`close()` 是已登记残余
（R44 同型：不让"逐字"这种绝对措辞覆盖没做到的部分）。

### F-11.2 判据补强：让第③处**可判红**（原探针对它零判别力）

`_assert_env_load_kept_host_logging()` 由**四**条改为**五**条，关键两处：

1. **注入**：`root.setLevel(logging.DEBUG)`（并记 `level_before`，`finally` 复原）；
2. **行为面探针**：用一个**名字不含点**的日志器 `__aicore_env_load_probe__`（父级只有 root ⇒
   有效级别只由 `root.level` 决定；用 `aicore.*` 会被别的用例留在父级上的级别污染），
   先断言其有效级别 `== DEBUG`（前提），装载后发 **`.info()`**，断言该记录
   **真的到达 root 上的哨兵处理器**（`sentinel_stream.getvalue()`）——失败消息里同时给出
   `root.level` 的当前值；`caplog` 面（R42 受害现场）保留，同样改用 `.info()`。

**为什么必须改**：原探针发 `.error()`——它在 `WARNING` 级下**本来就通得过**，故"摘掉 `root.level`
复原"时判据照旧全绿（复审实测，Minor-1）。

### F-11.3 三半变异自证（R48 + R51：三处破坏**各自**有判据；阳性对照不红）

交付里的三条 `test_env_py_guard_discriminates_*`（摘掉①`disable_existing_loggers=False`
／②并回处理器／③`root.setLevel(level_before)`）喂给**同一份判据函数**：

```powershell
$ python.exe -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider tests/unit/test_logging.py `
    -k "env_py_guard or configuring_logging_restores"
4 passed, 50 deselected in 0.45s          # exit 0（阳性对照 + 三半变异自证）
```

**"红在该红的那条断言上"的逐条取证**（一次性探针打印失败帧，探针**已删除**）：

```text
=== [0] unmutated positive control => GREEN (PASS) ===
=== [1] drop disable_existing_loggers=False => ASSERTION ERROR ===
    red at: test_logging.py:682
    message: 加载 `env.py` 时禁用了宿主进程的服务日志器——这正是 R42 混跑 32 failed 的根因
             （`disable_existing_loggers` 必须是 `False`）：['aicore.core.config', 'aicore.core.errors',
             'aicore.core.task_runner', 'aicore.main', … 'aicore.service.task.submit']
=== [2] drop merge-back of the host root handlers => ASSERTION ERROR ===
    red at: test_logging.py:686
    message: `fileConfig` 把进程原有的 root 处理器清掉了、且没并回来——…当前 root.handlers =
             [<StreamHandler <stderr> (NOTSET)>]
=== [3] drop restore of root.level => ASSERTION ERROR ===
    red at: test_logging.py:695
    message: `fileConfig` 依 `[logger_root] level` 把 `root.level` 压成 `WARNING` 且没复原 ⇒ 继承 root
             级别的日志器发出的 `INFO` 记录根本发不出去…当前 root.level = WARNING（应为 DEBUG）、
             哨兵处理器收到的文本 = 'Context impl MySQLImpl.\nGenerating static SQL\n
             Will assume non-transactional DDL.\nRunning upgrade  -> 2523574bd75d, baseline schema\n'
```

⇒ **三条断言一一对应三处破坏**、互不遮蔽：①红在"被禁用"、②红在"哨兵处理器仍在"、
③红在"`INFO` 到不了哨兵"（③的失败文本里只有 Alembic 自己的记录，探针那条 `INFO` 从未生成）；
未变异的阳性对照**绿**。R38 三件套齐（用例被真正收集 `4 passed, 50 deselected`／是**断言失败**而非
收集错误／解释器 = `.venv\Scripts\python.exe`）。

**自足性（不依赖真库）**：把端点指到必然拒绝的端口后**同一组判据**仍全绿（**无 skip / xfail / 新 marker**）：

```powershell
$ $env:DSH_IT_MYSQL_PORT='1'; $env:DSH_IT_REDIS_PORT='1'
$ python.exe -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider tests/unit/test_logging.py `
    -k "env_py_guard or configuring_logging_restores"
4 passed, 50 deselected in 0.33s          # exit 0
```

### F-11.4 Minor-2：变异自证失败时探针目录**不再泄漏**（含"故意失败"的原始输出）

两处修改（各一行）：① `created.append(root)` 提到 `shutil.copytree` **之前**（锚点自检失败也登记）；
② 目录名 `.aicore-logging-probe-*` → `probe-aicore-logging-*`，命中既有
`services/aicore/.gitignore:22` 的 `probe-*/`。

**验证（故意让变异自证失败）**：在真 `env.py` 里把并回锚点改成
`for handler in handlers_before :`（一个空格，零语义）⇒ ②号自证**必红在锚点自检**上：

```powershell
$ python.exe -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider tests/unit/test_logging.py `
    -k "env_py_guard or configuring_logging_restores"
E   AssertionError: 变异锚点在 `env.py` 里命中 0 次（应为 1）：'    finally:\n        for handler in
    handlers_before:\n            if handler not in root.handlers:\n                root.addHandler(handler)\n'
tests\unit\test_logging.py:604: AssertionError
1 failed, 3 passed, 50 deselected in 0.48s          # exit 1
$ git status --porcelain                            # ← 跑完后**无** `??` 探针目录
 M services/aicore/deploy/sql/migration/env.py
 M services/aicore/src/aicore/core/logging.py
 M services/aicore/tests/unit/test_logging.py
$ Get-ChildItem services\aicore -Directory -Force | ? { $_.Name -like '*logging-probe-*' }
（无输出 ⇒ 目录**真的**被 `finally` 删掉了，不只是"被忽略"）
$ New-Item -ItemType Directory services\aicore\probe-aicore-logging-verify   # 用真目录验证忽略规则
$ git check-ignore -v services/aicore/probe-aicore-logging-verify
services/aicore/.gitignore:22:probe-*/	services/aicore/probe-aicore-logging-verify     # exit 0
$ git status --porcelain                            # 该目录存在时同样不出现 `??`
（只有上列 3 个 ` M`）
```

⇒ **两层都成立**：清理提前（"失败也登记、必被清理"）**且**即使清理失效也命中 `.gitignore`
（复审当时 `git check-ignore` 是 **exit 1**，现已 exit 0）。扰动已用备份还原，
`env.py` 的 SHA256 前后一致（`0BB16CA3…5213`），扰动痕迹为零。

### F-11.5 Minor-3：阳性前提改为**本次调用的 delta**（不再过度声称）

**处置选择**：让前提**更强/更局部**（而不是只改 docstring）——判据装载前把
`logging.getLogger("alembic").setLevel(logging.WARNING)`，只有**本次** `fileConfig`（依
`[logger_alembic] level = INFO`）能把它改回 `INFO`；`finally` 还原原级别。

**验证（复现复审的"预满足"场景）**：把判据调用的装载换成 no-op（= `env.py` 不再被加载），
并**在同进程里先跑一次 `fileConfig`**（等价于"先跑 `tests/repository/test_migration.py`"），
此时**旧前提（进程全局）已被预满足**：

```text
[probe] 旧前提（进程全局）此刻 = INFO
[probe] 判据红在: 阳性前提不成立：`alembic.ini` 的 `[logger_alembic] level = INFO` 没在**这一次加载**
        里生效（本判据加载前置成 `WARNING`，现在仍是 WARNING） ⇒ 这一次根本没跑过 `fileConfig`，
        下面那句『没被破坏』是空的
[probe] 结论：前提是本次调用的 delta ⇒ 预满足的进程全局状态不再能造出假绿
```

⇒ 复审实测的"混跑会话下**全绿**"这个假绿入口**已关闭**；docstring 里那句"`env.py` 一旦不再被加载
（或 Alembic 换了加载方式），它会**响亮地红**在前提上"因此**成立**，并附上就地更正说明
（原文在混跑会话下不成立）。探针**已删除**。

### F-11.6 Nit 处置（逐条状态）

| Nit | 状态 | 落点 |
|---|---|---|
| **Nit-2**（`env.py:57-58` 只有 1 个空行） | **已修**（补第二个空行，对齐本文件其他顶层 `def`）；`ruff check .` 仍全过 | `ccec825` |
| **Nit-3**（"顺序保持'原有在前'"与实测相反） | **已就地更正**为"宿主处理器排在**最后**（`root.addHandler` 是追加），实测 `order=['StreamHandler','Rec']`"，并注明功能影响仅同流交错顺序 | `ccec825` |
| **Nit-4**（"14 / 15 个被禁用日志器"是会话相关量） | **已改**：代码侧（`_reenable_service_loggers` docstring、`_service_loggers_disabled` docstring）注明"**个数随会话已建日志器而变，实测 14~16**、断言 MUST NOT 钉死个数"；报告侧见 F-10.3.3 的就地更正。**`progress.md:1302` / `:1440` 的数字未动**（控制者所有，本工单 MUST NOT 改）⇒ 在此登记 | `ccec825` + 本提交 |
| **Nit-6**（F-10.2 的 `--numstat` 路径缩写） | **已就地更正**为 `git diff --numstat f1d6175..6859238` 的**完整路径**（数字逐字未动，附更正说明） | 本提交 |
| Nit-1（判据由绝对改增量） | **本轮不动判据**（方向是变宽、不涉及三处破坏；已在复审报告与本报告登记） | — |
| Nit-5（收尾节标题少列 `c89184c`） | 控制者已在 `progress.md` 就地更正 | 控制者 |

### F-11.7 门禁电池（原始输出；逐条单跑、无并发、带超时）

解释器（**唯一**，七条全部用它）：`D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`；
工作目录 `services\aicore`（git 命令在 worktree 根）；`PYTHONUTF8=1`；每条都加 `-p no:cacheprovider`。

| # | 命令 | 原始汇总行 | exit | 结论 |
|---|---|---|---|---|
| 1 | `python -m pytest -q -o addopts="" -m "not integration"` | `1520 passed, 13 skipped, 68 deselected, 8 warnings in 77.60s (0:01:17)` | **0** | **绿**（基线 1519 ⇒ +1 = 本轮新增的第三条变异自证） |
| 2 | `python -m pytest -q -o addopts="" -m integration` | `4 failed, 48 passed, 16 skipped, 1533 deselected in 281.66s (0:04:41)` | **1** | **🔴 未绿——环境阻塞（Redis 6379 不在运行），非本轮代码** |
| 3 | `python -m pytest -q -o addopts=""`（**混跑**） | `4 failed, 1568 passed, 29 skipped, 8 warnings in 355.31s (0:05:55)` | **1** | **🔴 未绿——同 4 条 Redis 用例，`FAILED` 行 0 条与本轮相关** |
| 4 | `python -m ruff check .` | `All checks passed!` | **0** | **绿** |
| 5 | `python -m mypy --strict src` | `Success: no issues found in 62 source files` | **0** | **绿** |
| 6 | `.venv\Scripts\lint-imports.exe` | `Analyzed 62 files, 124 dependencies.` + `Contracts: 4 kept, 0 broken.` | **0** | **绿** |
| 7 | `python -m pytest --cov --cov-report=term-missing` | `TOTAL 3110 101 97%` + `Required test coverage of 80.0% reached. Total coverage: 96.75%` + `1520 passed, 13 skipped, 68 deselected, 8 warnings in 81.95s (0:01:21)` | **0** | **绿**（与基线 96.75% 逐字一致） |

**门禁 2 / 3 未绿的完整证据与环境判定（MUST NOT 读成"已绿"）**：

```powershell
$ Test-NetConnection 127.0.0.1 -Port 6379 -WarningAction SilentlyContinue
6379: False                                   # MySQL 3306: True
$ Get-Service | ? { $_.Name -match 'redis|mysql' }
MySQL   Running                                # 没有任何 redis 服务
$ Get-Process | ? { $_.ProcessName -match 'redis' }      # 无输出
$ Get-Command redis-server                    # 不在 PATH；常见安装路径逐一 Test-Path 均为 False
$ Get-Command docker                          # 无 docker ⇒ 无法以容器拉起

FAILED tests/integration/test_lease_redis.py::test_attempt_counter_semantics_match_the_in_memory_store
FAILED tests/integration/test_lease_redis.py::test_both_implementations_truncate_defer_to_whole_milliseconds
FAILED tests/integration/test_lease_redis.py::test_both_implementations_do_not_defer_below_one_millisecond[0.0001]
FAILED tests/integration/test_lease_redis.py::test_both_implementations_do_not_defer_below_one_millisecond[0.0009]
E   redis.exceptions.ConnectionError: Error 22 connecting to 127.0.0.1:6379. 远程计算机拒绝网络连接。.
    .venv\Lib\site-packages\redis\asyncio\connection.py:876: ConnectionError
```

- **这 4 条正是 F-10.3.1 已留档的"环境不可用"形态**（连库前的 socket 拒绝，测试名逐字相同）；
  本轮 diff 只动 `env.py` 的日志恢复、`core/logging.py` 的一处 docstring 与 `tests/unit/test_logging.py`，
  **不触碰 `test_lease_redis.py` 或其任何依赖**。
- **计数对齐（证明差的只有 Redis）**：集成段基线 `68 passed` ⇒ 本轮 `48 passed + 4 failed + 16 skipped = 68`；
  混跑基线 `1587 passed + 13 skipped = 1600` ⇒ 本轮 `1568 + 4 + 29 = 1601`（**+1 = 本轮新增的第三条变异自证**，
  它落在默认段且为绿）。**没有任何一条非 Redis 用例由绿转红。**
- **未做任何放宽**：没有加 `-m`、没有加 `skip` / `xfail` / 新 marker、没有改判据、没有把集成段排除出混跑。
  拉起 Redis 后**原样重跑**门禁 2 / 3 即可（无需改代码）。

### F-11.8 残余风险与未做项（如实登记）

1. **门禁 2 / 3 未绿是环境阻塞**：本轮**不能**声称"七条全绿"；控制者拉起 Redis（6379）后 MUST
   原样复跑这两条（预期 `68 passed` 与 `0 failed`）。
2. **`_clearExistingHandlers()` 的 `close()` 不可逆**：已登记的残余——被并回的处理器仍能输出（实测），
   只是不再参与进程退出时的 `logging.shutdown()` 收尾。要彻底闭环需替宿主重建处理器，代价大于收益。
3. **`root.level` 复原是"设回原值"**：若宿主在 `fileConfig` 期间**并发**改了 root 级别，本轮会把它覆盖回
   快照值（与处理器并回同一取向的已知边界）。
4. **探针目录对 `.gitignore` 的依赖**：`probe-aicore-logging-*` 被忽略依赖
   `services/aicore/.gitignore:22` 的 `probe-*/`；该规则若被删，Minor-2 的"清理提前"仍是第一道防线
   （本轮已用"故意失败"实测目录真的被删）。
5. **Nit-4 的旧数字仍在 `progress.md:1302` / `:1440`**（控制者所有，MUST NOT 改）——已在 F-10.3.3 登记。
6. **本轮未验证项**：`1e3894d` / `f1d6175` 的其余内容仍只能说"**当前门禁清单**下无红"，不等于"再无别的"
   （同 F-10.8 第 4 条）。
