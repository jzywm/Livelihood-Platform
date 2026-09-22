# Task 6 报告 · 识别失败与图像模糊的转人工路径（`tasks.md` 5.5）

## §1 状态

- **状态**：`DONE_WITH_CONCERNS`（1 条口径判断 + 1 条新符号，见 §6/§7）。
- **commit**：实现 `22f7fee`（`feature/aicore-ocr-k01`，起点 `c66dbf3`）；
  本报告由**紧随其后的**一个 `docs(aicore)` commit 入库（报告里写死自己的 commit 号只能靠
  `--amend`，而工单逐字禁止 `--amend`）。
- **产出**：`tests/api/test_ocr_degrade.py`（**新建，901 行，7 条用例**）+
  `src/aicore/service/ocr_service.py`（**+120 / −17**）。
- **门禁（终态）**：默认段 **1462 passed / 13 skipped / 64 deselected**（基线 1455 ⇒ **净增 7**）；
  集成段 **64 passed**（真跑，依赖已由用户启动）；`ruff` `All checks passed!`；
  `mypy --strict src` `Success: no issues found in 62 source files`；
  `lint-imports` `Contracts: 4 kept, 0 broken.`。
- **工作树**：无探针残留（§4 逐个登记、全部已删）；只改本任务 Files 列的两个路径。

## §2 逐 Step 命令与原始输出

命令一律在 `services/aicore` 下、`$env:PYTHONUTF8='1'` 并显式 `-o addopts="" -m`。

### Step 1–2：写红用例并确认红因

```
PS> & .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_degrade.py -q -o addopts="" -m "not integration"
=================================== ERRORS ====================================
_______________ ERROR collecting tests/api/test_ocr_degrade.py _______________
ImportError while importing test module '...\tests\api\test_ocr_degrade.py'.
tests\api\test_ocr_degrade.py:85: in <module>
    from aicore.service.ocr_service import (
E   ImportError: cannot import name '_suggestions_for' from 'aicore.service.ocr_service'
    (...\src\aicore\service\ocr_service.py)
=========================== short test summary info ===========================
ERROR tests/api/test_ocr_degrade.py
1 error in 0.30s
EXIT=2
```

**红因是"缺符号"**，不是"没连上 MySQL / Redis"这类环境红（收集期就红，根本没到夹具）。

**这条红之前还有一次真红，也如实记**：第一次跑报
`SyntaxError: 'await' outside async function`（我把 ③ 写成了 `def`）与
`fixture 'clock' not found`（跨文件 import 夹具函数不会注册进本模块的夹具表）
——两处都是**我的用例写错**，不是被测对象的问题，已修（见 §6 的偏离 4）。

### Step 3：实现最小改动

`src/aicore/service/ocr_service.py`：新增 `_payload_is_unreadable` 与 `_suggestions_for`、
给 `_needs_manual_review` 加"空字段集 ⇒ 转人工"的提前返回、`handle` 的两条落库分支合并为一条
（详见 §3 与 §6）。

### Step 4：跑它 + 既有降级用例

```
PS> & .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_degrade.py tests/unit/test_confidence.py tests/api/test_confidence_grading.py -q -o addopts="" -m "not integration"
============================= 26 passed in 0.69s ==============================
EXIT=0
```

Task 3 的既有判据（R3 / R22 / `None` 三分支）**逐条仍绿**：

```
PS> & .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_pipeline.py -q -o addopts="" -m "not integration"
tests/api/test_ocr_pipeline.py .................                         [100%]
============================= 17 passed in 1.13s ==============================
EXIT=0
```

### 五道门禁（各一次、不并发）

```
PS> & .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration"
==== 1462 passed, 13 skipped, 64 deselected, 1 warning in 70.51s (0:01:10) ====
EXIT=0

PS> & .\.venv\Scripts\python.exe -m pytest -o addopts="" -m integration
==================== 64 passed, 1475 deselected in 37.86s ====================
EXIT=0

PS> & .\.venv\Scripts\python.exe -m ruff check .
All checks passed!
RUFF_EXIT=0

PS> & .\.venv\Scripts\python.exe -m mypy --strict src
Success: no issues found in 62 source files
MYPY_EXIT=0

PS> & .\.venv\Scripts\lint-imports.exe
Contracts: 4 kept, 0 broken.
LINT_EXIT=0
```

`--numstat`（行数，取自 `git show --numstat 22f7fee`）：

```
120     17      services/aicore/src/aicore/service/ocr_service.py
901      0      services/aicore/tests/api/test_ocr_degrade.py
```

### Step 5：commit

```
PS> git add services/aicore/src/aicore/service/ocr_service.py services/aicore/tests/api/test_ocr_degrade.py
PS> git diff --cached --name-only      # 复核暂存清单只含这两个路径
PS> git diff --cached --check          # 冲突标记 / 行尾空白 / 文件末空行（$LASTEXITCODE 必须 0）
PS> git commit --no-verify -m "feat(aicore): OCR 降级三形态（模糊转人工 / 4003 / 5002 可分辨且不阻塞受理）"
```

`--no-verify` 的理由（工单 §0）：`.githooks/*` 在本沙箱物理不可执行，故按等价项逐条复核
（冲突标记 / 行尾空白与文件末空行 / >1MB / 私钥与凭据 / 真实 `.env` / Conventional Commits）。

## §3 判据与实现（四条形态）

`tests/api/test_ocr_degrade.py` 的 7 条用例，以及它们各自钉住的那条口径：

| # | 用例 | 钉住的口径 |
|---|---|---|
| 1 | `test_blurry_low_confidence_goes_to_manual_review_not_failed` | 空字段集（`kind="empty"`）与低置信（假通道 `confidence=0.5`）**各自**跑通全链路 ⇒ `SUCCEEDED` + `needsManualReview=true` + 重传提示；**MUST NOT** `4003` |
| 2 | `test_channel_failure_and_dependency_timeout_are_distinguishable` | `kind="error"` ⇒ `4003`、`kind="timeout"` ⇒ `5002`，**两码可分辨**；`result` 都为空 |
| 3 | `test_a_failed_task_does_not_block_new_submissions` | 上一个任务真的 `4003` 失败后，新提交仍 `202` + 新 `taskId`（`tasks.md:73` 的"不阻塞"） |
| 4 | `test_suggestions_for_criterion_discriminates` | 自证 A：变异体（"凡有字段都提示重传"）必须让判据红 |
| 5 | `test_suggestions_for_does_not_duplicate_rule_suggestions` | 降级文案是**追加**：规则提示与 Q2-A 文案都 MUST 保留 |
| 6 | `test_suggestions_for_keeps_the_three_branches_mutually_exclusive` | R3 的落点（`_to_contract_fields`）剔掉 `confidence=None`；剔除后的高置信载荷**只有** matcher 原文 |
| 7 | `test_manual_review_threshold_criterion_discriminates` | 自证 B：打掉"低置信 ⇒ 转人工"那一条，三格判据必红 |

**判据对象是库里的行**（`ocr_result_202607`，`OcrRepo.get_by_id(..., shard=...)`），不是替身的返回值；
驱动是**真 `TaskRunner` + 真 `OcrTaskHandler`**（薄驱动，与 `test_ocr_pipeline.py` 同形），
`max_retries=0` ⇒ 首次失败即终态（与 `tests/integration/test_failure_codes_mysql.py` 同口径），
故本文件**没有任何等待**（Mock 的 `latency_s=0`、不外发真请求、不注入假 `sleep`）。

## §4 判别力自证（断言对象 = 被测真实现 + 阳性对照 + 变异生效）

本组纪律要求每条自证都带阳性对照与"变异生效"断言，且退化变异固化成常驻测试。
两条自证都满足，且**断言对象是同一函数对象 / 内存编译的真源码**（`_mutant_namespace`
锚点"恰好命中 1 次"自检）。

**关键实证（不是自证自己）**：我把生产实现**临时改回"直接挂在整个 `needs_manual_review` 上"**
（§6 的偏离 1 那个 bug），再跑本文件：

```
E  AssertionError: 阳性对照不成立：真实现在三格上给出 (... 高置信那格也带 '图像不可辨识，建议重新上传' ...)
FAILED tests/api/test_ocr_degrade.py::test_suggestions_for_criterion_discriminates
E  AssertionError: **高置信且可比对**的那一档给出了额外建议：... 多出来的那句话会让每次正常识别都被要求重拍
FAILED tests/api/test_ocr_degrade.py::test_suggestions_for_keeps_the_three_branches_mutually_exclusive
2 failed, 5 passed
```

⇒ 判据**真的能抓到那个 bug**，随后我把实现改回正确形态（`7 passed`）。

**每条自证的"红因是不是正确红因"**（本轮实测发现的一处陷阱，登记在此）：
`_mutant_namespace` 只把**被变异的那一个**函数 exec 进命名空间，函数体里的**模块全局名**
在那份命名空间里仍指向**原实现**。实测：变异 `_payload_is_unreadable` 后，
`mutants["_suggestions_for"]` 的三格产出与原实现**逐字相同**（自证会退化成"无从分辨"）。
故本文件的变异**自包含在同一函数体内**（把 `_suggestions_for` 里那行判据换成恒真的
"字段非空即不可读"）——这一条已写进用例的注释，免得后人重踩。

**"恒真假绿"自查**：本文件没有"断言对象是测试自己写的代码"的形态——
① 每条断言都读**库里的行**或**真函数的产出**；② 期望值不抄被测常量
（重传文案与两个码值写成本文件的字面量，阈值从 `Settings` 现算，`suggestions` 的期望
由**真** `evaluate_match` 现算）；③ 阴性对照：高置信 + `category_match=True` 那格断言
**没有**重传提示（否则"一律追加"的实现也能绿）。

## §5 偏离与未做

1. **未新增集成用例**（工单 Files 只列了 api 段的新文件）：`4003`/`5002` 的**落库**判据
   已在 Task 4.11 的真库用例里（两码分别落库 + `GROUP BY` 分组计数 + 降级不阻塞受理），
   本任务**不重复**它，也不假装自己验了"库里 `error_code` 列"这件事——本文件从
   **处理器抛出的那个异常对象**读码，并把这个语义边界写在用例 docstring 里。
2. **未改 `provider/mock.py`**（工单逐字禁止改它的置信度地板）：低置信那一档用
   Protocol 形状的假通道注入。
3. **未改 `openapi.yaml` / `api/tasks.py`**：`result` 的渲染归 Task 7（5.6），
   本任务只钉"任务级"的处置与落库。

## §6 我改了什么（逐条给理由）

| 改动 | 理由（都在代码 docstring 里） |
|---|---|
| 新增 `_payload_is_unreadable(fields, *, thresholds)` | **本任务实测抓到的 bug 的修复点**。初版把重传提示挂在 `needs_manual_review` 上，而 `needs_manual_review` 还会因 `category_match is False`（Q2-A：M1 **恒假**）置位 ⇒ **每一次正常识别都被要求重拍**。判据只回答"图能不能辨认"（空字段集 / 最弱字段判级为 `None`/`LOW`），与"要不要转人工"分开 |
| 新增 `_suggestions_for(fields, *, match, thresholds)` | 工单点名的那个符号；只做**文案合成**（matcher 原文在前、转人工提示追加在后） |
| `_needs_manual_review` 加 `if not fields: return True` | **行为等价的前提性修正**：`handle` 的两条落库分支合并后，空字段集也会走到这个函数，而它的判据 1 对空列表 `min()` 会 `ValueError`。此前由调用方硬编码 `True`，现在"空 ⇒ 转人工"有**唯一落点**（对非空输入行为逐字未变） |
| `handle` 的两条 `_store` 分支合并为一条 | 空分支此前硬编码 `needs_manual_review=True`、非空分支调 `_needs_manual_review`——同一件事有两个落点，两个结论漂移时没有任何判据看得见。合并后落库路径只有一条，`fields_json=fields`（空元组时就是 `[]`，R22 的落库形态不变） |
| `MANUAL_REVIEW_SUGGESTION` 常量**未保留** | 落到最后它与 `RETRY_SUGGESTION` 是**同一个值**（两档共用一条文案）⇒ 刻意只留一个名字，避免"改文案改哪个"变成猜测 |
| 模块 docstring 增加"Task 6 落下的两条口径"一节 | 登记"转人工 ≠ 图读不出来"与"低置信在 Mock 上造不出来"这两条（后者是 R29 的符号核对结论） |

**逐 Step 的一次偏离（如实登记）**：工单 Step 3 写的是"`_suggestions_for` / `_needs_manual_review`
的文案与阈值判定"，我**多引入了一个 `_payload_is_unreadable`**——因为按字面实现（把提示挂在
`needs_manual_review` 上）会产出 §4 那个 bug。这是"最小改动"与"正确性"冲突时的一次判断，
判据（用例 4/5/6）是它的证据。

## §7 担忧（3 条）

1. **低置信也提示重传，是我的口径判断**：`spec.md:54` 逐字是「并在**适用时**提示重新上传」，
   我认为"识别出来了但不敢信"属于"适用"（用户的处置动作与"图不可辨识"是同一个：重拍）。
   若控制者认为低置信**不应**提示重传（例如担心与 `4003` 的处置混淆），改动量是
   `_payload_is_unreadable` 里的一行（去掉判级那一支）+ 用例 1/4/5 的期望——**判据已经就位**，
   不会变成"改了没人知道"。
2. **`_payload_is_unreadable` 在快照缺失时返回 `False`（不追加"请重传"）**：
   那时"要不要转人工"那一侧仍**一律转人工 + WARNING**（R25，未动），故兜底在；
   但"不追加提示"是我定的口径——理由是**没有分级依据就不该让用户重拍**（那是把内部问题
   推给用户）。`R28` 已记过"快照缺失的 WARNING 在 M1 不可达"（类目短路在前），
   本条与它同源：M1 观察不到。
3. **`_mutant_namespace` 的跨函数引用限制**（§4 实测）：它是 Task 3 留下的共享助手，
   本任务发现"只变异被引用的下游函数"不会生效。我**没有改它**（那会动 Task 3 的工件），
   而是在用例里改用自包含变异 + 把限制写进注释。若控制者希望它支持跨函数变异，
   应作为独立改动（它会影响 `test_ocr_pipeline.py` 的既有自证）。
