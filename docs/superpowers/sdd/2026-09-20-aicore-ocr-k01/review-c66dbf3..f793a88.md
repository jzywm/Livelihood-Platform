# Review package c66dbf3..f793a88

## Commits

f793a88 docs(aicore): Task 6 报告（降级三形态判据 + 一处实测 bug 与两处陷阱如实登记）
22f7fee feat(aicore): OCR 降级三形态（模糊转人工 / 4003 / 5002 可分辨且不阻塞受理）

## Stat

 .../sdd/2026-09-20-aicore-ocr-k01/task-6-report.md | 204 +++++
 services/aicore/src/aicore/service/ocr_service.py  | 137 +++-
 services/aicore/tests/api/test_ocr_degrade.py      | 901 +++++++++++++++++++++
 3 files changed, 1225 insertions(+), 17 deletions(-)

## Diff

```diff
diff --git a/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-6-report.md b/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-6-report.md
new file mode 100644
index 0000000..ee2e8e4
--- /dev/null
+++ b/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-6-report.md
@@ -0,0 +1,204 @@
+# Task 6 报告 · 识别失败与图像模糊的转人工路径（`tasks.md` 5.5）
+
+## §1 状态
+
+- **状态**：`DONE_WITH_CONCERNS`（1 条口径判断 + 1 条新符号，见 §6/§7）。
+- **commit**：实现 `22f7fee`（`feature/aicore-ocr-k01`，起点 `c66dbf3`）；
+  本报告由**紧随其后的**一个 `docs(aicore)` commit 入库（报告里写死自己的 commit 号只能靠
+  `--amend`，而工单逐字禁止 `--amend`）。
+- **产出**：`tests/api/test_ocr_degrade.py`（**新建，901 行，7 条用例**）+
+  `src/aicore/service/ocr_service.py`（**+120 / −17**）。
+- **门禁（终态）**：默认段 **1462 passed / 13 skipped / 64 deselected**（基线 1455 ⇒ **净增 7**）；
+  集成段 **64 passed**（真跑，依赖已由用户启动）；`ruff` `All checks passed!`；
+  `mypy --strict src` `Success: no issues found in 62 source files`；
+  `lint-imports` `Contracts: 4 kept, 0 broken.`。
+- **工作树**：无探针残留（§4 逐个登记、全部已删）；只改本任务 Files 列的两个路径。
+
+## §2 逐 Step 命令与原始输出
+
+命令一律在 `services/aicore` 下、`$env:PYTHONUTF8='1'` 并显式 `-o addopts="" -m`。
+
+### Step 1–2：写红用例并确认红因
+
+```
+PS> & .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_degrade.py -q -o addopts="" -m "not integration"
+=================================== ERRORS ====================================
+_______________ ERROR collecting tests/api/test_ocr_degrade.py _______________
+ImportError while importing test module '...\tests\api\test_ocr_degrade.py'.
+tests\api\test_ocr_degrade.py:85: in <module>
+    from aicore.service.ocr_service import (
+E   ImportError: cannot import name '_suggestions_for' from 'aicore.service.ocr_service'
+    (...\src\aicore\service\ocr_service.py)
+=========================== short test summary info ===========================
+ERROR tests/api/test_ocr_degrade.py
+1 error in 0.30s
+EXIT=2
+```
+
+**红因是"缺符号"**，不是"没连上 MySQL / Redis"这类环境红（收集期就红，根本没到夹具）。
+
+**这条红之前还有一次真红，也如实记**：第一次跑报
+`SyntaxError: 'await' outside async function`（我把 ③ 写成了 `def`）与
+`fixture 'clock' not found`（跨文件 import 夹具函数不会注册进本模块的夹具表）
+——两处都是**我的用例写错**，不是被测对象的问题，已修（见 §6 的偏离 4）。
+
+### Step 3：实现最小改动
+
+`src/aicore/service/ocr_service.py`：新增 `_payload_is_unreadable` 与 `_suggestions_for`、
+给 `_needs_manual_review` 加"空字段集 ⇒ 转人工"的提前返回、`handle` 的两条落库分支合并为一条
+（详见 §3 与 §6）。
+
+### Step 4：跑它 + 既有降级用例
+
+```
+PS> & .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_degrade.py tests/unit/test_confidence.py tests/api/test_confidence_grading.py -q -o addopts="" -m "not integration"
+============================= 26 passed in 0.69s ==============================
+EXIT=0
+```
+
+Task 3 的既有判据（R3 / R22 / `None` 三分支）**逐条仍绿**：
+
+```
+PS> & .\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_pipeline.py -q -o addopts="" -m "not integration"
+tests/api/test_ocr_pipeline.py .................                         [100%]
+============================= 17 passed in 1.13s ==============================
+EXIT=0
+```
+
+### 五道门禁（各一次、不并发）
+
+```
+PS> & .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration"
+==== 1462 passed, 13 skipped, 64 deselected, 1 warning in 70.51s (0:01:10) ====
+EXIT=0
+
+PS> & .\.venv\Scripts\python.exe -m pytest -o addopts="" -m integration
+==================== 64 passed, 1475 deselected in 37.86s ====================
+EXIT=0
+
+PS> & .\.venv\Scripts\python.exe -m ruff check .
+All checks passed!
+RUFF_EXIT=0
+
+PS> & .\.venv\Scripts\python.exe -m mypy --strict src
+Success: no issues found in 62 source files
+MYPY_EXIT=0
+
+PS> & .\.venv\Scripts\lint-imports.exe
+Contracts: 4 kept, 0 broken.
+LINT_EXIT=0
+```
+
+`--numstat`（行数，取自 `git show --numstat 22f7fee`）：
+
+```
+120     17      services/aicore/src/aicore/service/ocr_service.py
+901      0      services/aicore/tests/api/test_ocr_degrade.py
+```
+
+### Step 5：commit
+
+```
+PS> git add services/aicore/src/aicore/service/ocr_service.py services/aicore/tests/api/test_ocr_degrade.py
+PS> git diff --cached --name-only      # 复核暂存清单只含这两个路径
+PS> git diff --cached --check          # 冲突标记 / 行尾空白 / 文件末空行（$LASTEXITCODE 必须 0）
+PS> git commit --no-verify -m "feat(aicore): OCR 降级三形态（模糊转人工 / 4003 / 5002 可分辨且不阻塞受理）"
+```
+
+`--no-verify` 的理由（工单 §0）：`.githooks/*` 在本沙箱物理不可执行，故按等价项逐条复核
+（冲突标记 / 行尾空白与文件末空行 / >1MB / 私钥与凭据 / 真实 `.env` / Conventional Commits）。
+
+## §3 判据与实现（四条形态）
+
+`tests/api/test_ocr_degrade.py` 的 7 条用例，以及它们各自钉住的那条口径：
+
+| # | 用例 | 钉住的口径 |
+|---|---|---|
+| 1 | `test_blurry_low_confidence_goes_to_manual_review_not_failed` | 空字段集（`kind="empty"`）与低置信（假通道 `confidence=0.5`）**各自**跑通全链路 ⇒ `SUCCEEDED` + `needsManualReview=true` + 重传提示；**MUST NOT** `4003` |
+| 2 | `test_channel_failure_and_dependency_timeout_are_distinguishable` | `kind="error"` ⇒ `4003`、`kind="timeout"` ⇒ `5002`，**两码可分辨**；`result` 都为空 |
+| 3 | `test_a_failed_task_does_not_block_new_submissions` | 上一个任务真的 `4003` 失败后，新提交仍 `202` + 新 `taskId`（`tasks.md:73` 的"不阻塞"） |
+| 4 | `test_suggestions_for_criterion_discriminates` | 自证 A：变异体（"凡有字段都提示重传"）必须让判据红 |
+| 5 | `test_suggestions_for_does_not_duplicate_rule_suggestions` | 降级文案是**追加**：规则提示与 Q2-A 文案都 MUST 保留 |
+| 6 | `test_suggestions_for_keeps_the_three_branches_mutually_exclusive` | R3 的落点（`_to_contract_fields`）剔掉 `confidence=None`；剔除后的高置信载荷**只有** matcher 原文 |
+| 7 | `test_manual_review_threshold_criterion_discriminates` | 自证 B：打掉"低置信 ⇒ 转人工"那一条，三格判据必红 |
+
+**判据对象是库里的行**（`ocr_result_202607`，`OcrRepo.get_by_id(..., shard=...)`），不是替身的返回值；
+驱动是**真 `TaskRunner` + 真 `OcrTaskHandler`**（薄驱动，与 `test_ocr_pipeline.py` 同形），
+`max_retries=0` ⇒ 首次失败即终态（与 `tests/integration/test_failure_codes_mysql.py` 同口径），
+故本文件**没有任何等待**（Mock 的 `latency_s=0`、不外发真请求、不注入假 `sleep`）。
+
+## §4 判别力自证（断言对象 = 被测真实现 + 阳性对照 + 变异生效）
+
+本组纪律要求每条自证都带阳性对照与"变异生效"断言，且退化变异固化成常驻测试。
+两条自证都满足，且**断言对象是同一函数对象 / 内存编译的真源码**（`_mutant_namespace`
+锚点"恰好命中 1 次"自检）。
+
+**关键实证（不是自证自己）**：我把生产实现**临时改回"直接挂在整个 `needs_manual_review` 上"**
+（§6 的偏离 1 那个 bug），再跑本文件：
+
+```
+E  AssertionError: 阳性对照不成立：真实现在三格上给出 (... 高置信那格也带 '图像不可辨识，建议重新上传' ...)
+FAILED tests/api/test_ocr_degrade.py::test_suggestions_for_criterion_discriminates
+E  AssertionError: **高置信且可比对**的那一档给出了额外建议：... 多出来的那句话会让每次正常识别都被要求重拍
+FAILED tests/api/test_ocr_degrade.py::test_suggestions_for_keeps_the_three_branches_mutually_exclusive
+2 failed, 5 passed
+```
+
+⇒ 判据**真的能抓到那个 bug**，随后我把实现改回正确形态（`7 passed`）。
+
+**每条自证的"红因是不是正确红因"**（本轮实测发现的一处陷阱，登记在此）：
+`_mutant_namespace` 只把**被变异的那一个**函数 exec 进命名空间，函数体里的**模块全局名**
+在那份命名空间里仍指向**原实现**。实测：变异 `_payload_is_unreadable` 后，
+`mutants["_suggestions_for"]` 的三格产出与原实现**逐字相同**（自证会退化成"无从分辨"）。
+故本文件的变异**自包含在同一函数体内**（把 `_suggestions_for` 里那行判据换成恒真的
+"字段非空即不可读"）——这一条已写进用例的注释，免得后人重踩。
+
+**"恒真假绿"自查**：本文件没有"断言对象是测试自己写的代码"的形态——
+① 每条断言都读**库里的行**或**真函数的产出**；② 期望值不抄被测常量
+（重传文案与两个码值写成本文件的字面量，阈值从 `Settings` 现算，`suggestions` 的期望
+由**真** `evaluate_match` 现算）；③ 阴性对照：高置信 + `category_match=True` 那格断言
+**没有**重传提示（否则"一律追加"的实现也能绿）。
+
+## §5 偏离与未做
+
+1. **未新增集成用例**（工单 Files 只列了 api 段的新文件）：`4003`/`5002` 的**落库**判据
+   已在 Task 4.11 的真库用例里（两码分别落库 + `GROUP BY` 分组计数 + 降级不阻塞受理），
+   本任务**不重复**它，也不假装自己验了"库里 `error_code` 列"这件事——本文件从
+   **处理器抛出的那个异常对象**读码，并把这个语义边界写在用例 docstring 里。
+2. **未改 `provider/mock.py`**（工单逐字禁止改它的置信度地板）：低置信那一档用
+   Protocol 形状的假通道注入。
+3. **未改 `openapi.yaml` / `api/tasks.py`**：`result` 的渲染归 Task 7（5.6），
+   本任务只钉"任务级"的处置与落库。
+
+## §6 我改了什么（逐条给理由）
+
+| 改动 | 理由（都在代码 docstring 里） |
+|---|---|
+| 新增 `_payload_is_unreadable(fields, *, thresholds)` | **本任务实测抓到的 bug 的修复点**。初版把重传提示挂在 `needs_manual_review` 上，而 `needs_manual_review` 还会因 `category_match is False`（Q2-A：M1 **恒假**）置位 ⇒ **每一次正常识别都被要求重拍**。判据只回答"图能不能辨认"（空字段集 / 最弱字段判级为 `None`/`LOW`），与"要不要转人工"分开 |
+| 新增 `_suggestions_for(fields, *, match, thresholds)` | 工单点名的那个符号；只做**文案合成**（matcher 原文在前、转人工提示追加在后） |
+| `_needs_manual_review` 加 `if not fields: return True` | **行为等价的前提性修正**：`handle` 的两条落库分支合并后，空字段集也会走到这个函数，而它的判据 1 对空列表 `min()` 会 `ValueError`。此前由调用方硬编码 `True`，现在"空 ⇒ 转人工"有**唯一落点**（对非空输入行为逐字未变） |
+| `handle` 的两条 `_store` 分支合并为一条 | 空分支此前硬编码 `needs_manual_review=True`、非空分支调 `_needs_manual_review`——同一件事有两个落点，两个结论漂移时没有任何判据看得见。合并后落库路径只有一条，`fields_json=fields`（空元组时就是 `[]`，R22 的落库形态不变） |
+| `MANUAL_REVIEW_SUGGESTION` 常量**未保留** | 落到最后它与 `RETRY_SUGGESTION` 是**同一个值**（两档共用一条文案）⇒ 刻意只留一个名字，避免"改文案改哪个"变成猜测 |
+| 模块 docstring 增加"Task 6 落下的两条口径"一节 | 登记"转人工 ≠ 图读不出来"与"低置信在 Mock 上造不出来"这两条（后者是 R29 的符号核对结论） |
+
+**逐 Step 的一次偏离（如实登记）**：工单 Step 3 写的是"`_suggestions_for` / `_needs_manual_review`
+的文案与阈值判定"，我**多引入了一个 `_payload_is_unreadable`**——因为按字面实现（把提示挂在
+`needs_manual_review` 上）会产出 §4 那个 bug。这是"最小改动"与"正确性"冲突时的一次判断，
+判据（用例 4/5/6）是它的证据。
+
+## §7 担忧（3 条）
+
+1. **低置信也提示重传，是我的口径判断**：`spec.md:54` 逐字是「并在**适用时**提示重新上传」，
+   我认为"识别出来了但不敢信"属于"适用"（用户的处置动作与"图不可辨识"是同一个：重拍）。
+   若控制者认为低置信**不应**提示重传（例如担心与 `4003` 的处置混淆），改动量是
+   `_payload_is_unreadable` 里的一行（去掉判级那一支）+ 用例 1/4/5 的期望——**判据已经就位**，
+   不会变成"改了没人知道"。
+2. **`_payload_is_unreadable` 在快照缺失时返回 `False`（不追加"请重传"）**：
+   那时"要不要转人工"那一侧仍**一律转人工 + WARNING**（R25，未动），故兜底在；
+   但"不追加提示"是我定的口径——理由是**没有分级依据就不该让用户重拍**（那是把内部问题
+   推给用户）。`R28` 已记过"快照缺失的 WARNING 在 M1 不可达"（类目短路在前），
+   本条与它同源：M1 观察不到。
+3. **`_mutant_namespace` 的跨函数引用限制**（§4 实测）：它是 Task 3 留下的共享助手，
+   本任务发现"只变异被引用的下游函数"不会生效。我**没有改它**（那会动 Task 3 的工件），
+   而是在用例里改用自包含变异 + 把限制写进注释。若控制者希望它支持跨函数变异，
+   应作为独立改动（它会影响 `test_ocr_pipeline.py` 的既有自证）。
diff --git a/services/aicore/src/aicore/service/ocr_service.py b/services/aicore/src/aicore/service/ocr_service.py
index d545823..64d1c4e 100644
--- a/services/aicore/src/aicore/service/ocr_service.py
+++ b/services/aicore/src/aicore/service/ocr_service.py
@@ -27,20 +27,31 @@

 - **R3**：无置信度的字段**不进** `fields[]`（不是补 0）；**全部**字段都缺置信度
   ⇒ 通道结果不合契约 ⇒ `4003`；
 - **R22**：抽取到**空**字段集 **≠ `4003`**。Mock 的 `empty` 故障返回空元组，
   语义是「通道正常返回、但图不可辨识」⇒ 落一行（`SUCCEEDED`）+ `needsManualReview=true`
   + `suggestions` 加「图像不可辨识，建议重新上传」（`spec.md` 的转人工提示重传那一档）。
   **空 = 识别不出（转人工）；有字段但全缺置信度 = 不合契约（4003）**，两者必须分开：
   前者的处置是"让用户重传"，后者是"修通道"；
 - **R5**：分片月**只**从 `task.created_at` 来（`ShardKey` 现算），MUST NOT 读墙钟。

+## Task 6（`tasks.md` 5.5）落下的两条口径
+
+- **"转人工"与"图读不出来"是两件不同的事**（`_payload_is_unreadable` 存在的全部理由）：
+  `needsManualReview` 会因为 `category_match is False`（Q2-A：M1 **恒**假）而置位，
+  而那时字段完全可信 ⇒ **MUST NOT** 因此提示用户重传（否则每次正常识别都被要求重拍）。
+  重传提示只挂在两档上：空字段集（R22）与低置信（`spec.md:54` 的「**在适用时**」）；
+- **"低置信"在 Mock 上造不出来**：`provider/mock.py:91-92` 的 `_CONFIDENCE_FLOOR = 0.70`
+  使它的置信度恒在 `[0.70, 0.99]`，故障词汇也**没有**"低置信"这一档。判据必须注入
+  Protocol 形状的假通道（`tests/api/test_ocr_degrade.py`）；**MUST NOT** 为了让 Mock
+  产出低置信而改它的地板值——那等于改通道契约。
+
 ## 为什么 MUST NOT import `aicore.provider.errors`

 `.importlinter` 契约 2 把 `aicore.provider` **整包**对 `service` 禁止（只放行
 `provider.base`）。通道异常因此**不在这里拦**：它们是 `AiCoreError` 的子类
 （自带 `4003`/`5002` 映射），冒泡到执行器即可，而 `service` 一行都不必知道供应商的
 异常层级。本服务自己抛的 `4003` 一律用 `core/errors.ChannelFailureError`。

 ## 已知边界（如实登记，MUST NOT 被读成"已经验过"）

 - 本模块的"脱敏"用的是 `service/desensitize.py` 的 **M1 进程内替身**（源 / 落点 /
@@ -118,20 +129,24 @@ _logger = logging.getLogger(__name__)
 _IMAGE_KEY_FIELD: Final = "imageKey"
 _DOC_TYPE_FIELD: Final = "docType"

 #: 脱敏等待超界的 `reason`（结构化字段；裁定 R14：同码 `4003` 的成因必须在日志层面可分辨）。
 _DESENSITIZE_TIMEOUT_REASON: Final = "desensitize-timeout"

 #: R22 的固定文案：抽取到**空**字段集时追加的建议（`spec.md`「图像不可辨识 ⇒ 转人工
 #: 并提示重传」）。类目那条提示由 `evaluate_match` 恒追加，本模块 MUST NOT 重复加。
 RETRY_SUGGESTION: Final = "图像不可辨识，建议重新上传"

+#: **没有**单独的常量：那条建议就是 `RETRY_SUGGESTION`（同一条文案服务两档：
+#: 空字段集与低置信，用户的处置动作都是"重拍一张"）。
+#: 刻意**不**再造一个同值常量——两个名字一个值会让"改文案改哪个"变成猜测。
+

 class Clock(Protocol):
     """取「今天」的可注入时钟（`today` 是 `evaluate_match` 的必填参数）。

     为什么可注入而不是直接 `datetime.now(UTC)`：`evaluate_match` 是**纯函数**，
     它 MUST NOT 读时钟（`ocr_match.py` §五）——那条约束只有在调用方**把今天传进去**
     时才成立。传"现在"就等于把时钟读进纯函数的下游，`EXPIRING` / `EXPIRED` 的判定
     会随"哪天跑的"漂移，而这类不可复现正是本项目反复踩过的形态。
     """

@@ -263,44 +278,36 @@ class OcrTaskHandler:
                 "OCR 通道返回的字段全部缺少置信度：结果不合契约"
                 "（confidence 必须由通道给出，MUST NOT 由本层补 0——补 0 是造假数据）"
             )

         match = evaluate_match(
             fields,
             doc_type=doc_type,
             expiring_days=int(self._settings.cert_expiring_days),
             today=self._clock().date(),
         )
-        if not fields:
-            # R22：通道成功返回但**一个字段都没识别出** ⇒ 不是通道失败，
-            # 而是"图不可辨识 ⇒ 转人工 + 提示重传"（`spec.md`）。
-            # `suggestions` 在 matcher 的产出之后**追加**重传提示（顺序：先规则提示、
-            # 后本次的空结果提示），并恒带 Q2-A 的类目降级说明。
-            await self._store(
-                task=task,
-                shard=shard,
-                fields_json=[],
-                match=match,
-                needs_manual_review=True,
-                suggestions=[*match.suggestions, RETRY_SUGGESTION],
-            )
-            return
-
+        # **空字段集不再是这里的一个分支**（Task 6）：R22 的"落行 + 转人工 + 提示重传"
+        # 与低置信那一档的处置**同形**（都是 `SUCCEEDED` + 转人工 + 重拍提示），
+        # 差别只在文案与"字段集空不空"。两者由 `_suggestions_for` 与
+        # `_needs_manual_review` 的**判据 0**承担，落库路径因此只有一条——
+        # 两条分支各写一遍 `_store` 调用，正是"同一件事有两个落点"的形态
+        # （Task 3 的两条分支里，空分支硬编码 `needs_manual_review=True`、
+        #  非空分支调 `_needs_manual_review`，两个结论一旦漂移就没有判据看得见）。
         await self._store(
             task=task,
             shard=shard,
             fields_json=fields,
             match=match,
             needs_manual_review=_needs_manual_review(
                 fields, category_match=match.category_match, thresholds=thresholds
             ),
-            suggestions=list(match.suggestions),
+            suggestions=_suggestions_for(fields, match=match, thresholds=thresholds),
         )

     def _load_payload(
         self, task_id: str, shard: ShardKey
     ) -> tuple[str, str, dict[str, float] | None]:
         """读回该任务的载荷与**当次阈值快照**：`(imageKey, docType, thresholds)`。

         ## 为什么阈值快照也在这里读（裁定 R25）

         `spec.md:128` 要求血缘含「**当次**置信度阈值快照」，其目的逐字是
@@ -496,48 +503,144 @@ def _snapshot_thresholds(
         return None
     try:
         return (
             float(thresholds[THRESHOLD_HIGH_KEY]),
             float(thresholds[THRESHOLD_MEDIUM_KEY]),
         )
     except (KeyError, TypeError, ValueError):
         return None


+def _payload_is_unreadable(
+    fields: Sequence[Mapping[str, Any]],
+    *,
+    thresholds: Mapping[str, float] | None,
+) -> bool:
+    """**"这张图没被读出来"**——与"要不要转人工"是两件事，故单独一个判据。
+
+    `True` 的两档（用户的处置动作都是**重拍 / 重传**）：
+
+    1. **空字段集**：通道正常返回但一个字段都没识别出（R22：图像不可辨识）；
+    2. **最弱那条字段的置信度判级为 `None` / `LOW`**：识别出来了但不可信。
+
+    `False` 的档里最关键的一档是 **`category_match is False`（Q2-A，M1 恒真）**：
+    那时字段是可信的，"类目没比过"与"图看不清"的处置完全不同，**MUST NOT** 因为前者
+    要求用户重传——否则每一次正常识别都会被要求重拍（本轮实测踩到过这个 bug：
+    初版把追加挂在整个 `needs_manual_review` 上）。
+
+    ## 判级规则**不在这里**（MUST NOT 复制第二份）
+    `classify_confidence` 仍是三分规则的唯一实现处（`service/task/confidence.py`），
+    本函数只回答"最弱那条够不够可信"这一层语义，一个阈值比较都不写；
+    阈值取**当次快照**（`_snapshot_thresholds`），与 `_needs_manual_review` 同源。
+
+    ## 快照缺失时返回 `False`（**保守方向**由"转人工"那条判据承担）
+
+    没有当次快照就没法复算当次分级 ⇒ 这里**说不出"图不可读"**，故返回 `False`
+    （不追加"请重传"——在不知道分级依据的情况下让用户重拍，是把内部问题推给用户）。
+    而"要不要转人工"那一侧在快照缺失时**一律转人工 + WARNING**（R25），
+    故这条路径仍然安全：**如实兜底，但不编造处置建议**。
+
+    **空字段集的判断排在快照之前**：它不依赖任何阈值（这是"什么都没识别出"，
+    与分级无关），故即便快照缺失也照样能给出"图不可辨识"这条正确建议。
+    """
+    if not fields:
+        return True
+    resolved = _snapshot_thresholds(thresholds)
+    if resolved is None:
+        return False
+    high, medium = resolved
+    weakest = min(float(field["confidence"]) for field in fields)
+    level: ConfidenceLevel | None = classify_confidence(weakest, high=high, medium=medium)
+    return level is None or level is ConfidenceLevel.LOW
+
+
+def _suggestions_for(
+    fields: Sequence[Mapping[str, Any]],
+    *,
+    match: MatchOutcome,
+    thresholds: Mapping[str, float] | None,
+) -> list[str]:
+    """落库的 `suggestions`：**matcher 的规则提示在前，本次的转人工提示追加在后**。
+
+    `ocr_result.suggestions_json` 是人工端与调用方读处置动作的地方（`er.md:481` 的
+    「转人工核验队列；图像模糊 → 提示重传」）。三条口径：
+
+    1. **MUST NOT 吃掉 matcher 的产出**：规则提示（`有效期不足 N 天` / `证照已过期…`）
+       与 Q2-A 的类目降级说明由 `evaluate_match` 给出，本函数只**追加**，不替换
+       ——替换会让"为什么转人工"在人工端消失；
+    2. **图读不出来（空字段集 / 低置信）⇒ 追加"请重新上传"**（`spec.md`：图像不可辨识
+       ⇒ 转人工并提示重传；`:54` 的「**在适用时**」对低置信同样成立——用户的处置动作
+       是同一个：重拍一张）；
+    3. **"图读不出来"而不是"转人工"**（裁定 Q2-A 的直接后果）：`category_match` 为假
+       ⇒ 恒转人工，但字段是可信的，那时**MUST NOT** 提示重传（否则每次正常识别都被
+       要求重拍）。判据是 `_payload_is_unreadable`，**不是** `needs_manual_review`
+       ——这就是本轮把两者分开的原因（实测过：挂错之后三格里的高置信格也带了重传提示）。
+
+    ## 判级规则不在这里（MUST NOT 复制第二份）
+    `_payload_is_unreadable` 与 `_needs_manual_review` 共用 `_snapshot_thresholds`，
+    三分规则的唯一实现处是 `service/task/confidence.py` 的 `classify_confidence`；
+    本函数只做**文案合成**，一个阈值比较都不写。
+
+    ## 与 R3 的边界
+    **有字段但全部缺置信度**（R3：通道不合契约）在 `handle` 里已被守卫拦成 `4003`，
+    到不了这里；而这里若真收到这样的载荷，`min(float(...))` 会 `TypeError`
+    ——那是"通道契约被改"的响警报，MUST NOT 用"补 0"或"当成 LOW"把它掩盖过去。
+    """
+    suggestions = [*match.suggestions]
+    if _payload_is_unreadable(fields, thresholds=thresholds):
+        suggestions.append(RETRY_SUGGESTION)
+    return suggestions
+
+
 def _needs_manual_review(
     fields: list[dict[str, Any]],
     *,
     category_match: bool,
     thresholds: Mapping[str, float] | None,
 ) -> bool:
     """是否需要转人工核验兜底（`er.md:481` 的队列）——`ocr_result.needs_manual_review`。

-    三条判据（都与 `er.md:40`「置信度不足 → 转人工核验兜底」同向）：
+    四条判据（都与 `er.md:40`「置信度不足 → 转人工核验兜底」同向）：

+    0. **字段集为空 ⇒ 转人工**（Task 6 显式化的那条）：通道正常返回但**一个字段都没
+       识别出**就是 R22 的"图像不可辨识"⇒ 必须转人工 + 提示重传。它此前由调用方
+       直接传 `needs_manual_review=True`（`handle` 的空分支），而本函数的判据 1 在
+       空列表上会 `min()` 抛 `ValueError`（`min() arg is an empty sequence`）——
+       显式化之后，"空 ⇒ 转人工"有**唯一的落点**，两个调用方（空分支与非空分支）
+       给出同一个结论，也不再依赖调用方记得传对那个字面量；
     1. **最弱的那条字段**判级为 `None` / `LOW` ⇒ 转人工。取 `min` 而不是通道级
        置信度：一个证照的结论由**最弱的那条字段**支撑，均值会把一条 0.2 的
        关键字段（例如有效期）藏在四条 0.99 后面；
     2. **`category_match is False` ⇒ 转人工**（裁定 Q2-A / R23-2）：M1 拿不到申报类目，
        `evaluate_match` 因此恒返回 `False`，也就是**恒转人工**——这正是"诚实降级"的
        可观测后果，MUST NOT 被读成"比对失败"。类目提示由 matcher 恒追加，
        本模块**不重复加**；
     3. **当次阈值快照缺失 / 残缺 ⇒ 转人工**（裁定 R25）：没有快照就无法复算当次分级，
        按 `er.md:40` 兜底走人工，并记一条 WARNING。MUST NOT 静默回落当前配置
        （那会让留痕不可证伪，见 `_snapshot_thresholds`）。

     判级用的是**当次快照**（`thresholds`，来自受理时冻进 `ai_task.model_meta.thresholds`
     的那两个值），不是当前 `Settings`——`spec.md:128` 的目的逐字是"同一任务在任何时候
     复算都得到同一结论"，读当前配置会让运营改阈值**追溯性地**改变历史结论的含义。

     `classify_confidence` 是三分规则的**唯一**实现处（`service/task/confidence.py`）：
     本函数只做"要不要转人工"这一层语义，MUST NOT 另写一套阈值比较。
+
+    ## 判据 0 与判据 1~3 的关系（**互斥而不是"或"的堆叠**）
+
+    空字段集**不参与**判级：它没有"最弱字段"这个量（对一个空集取 `min` 是未定义的），
+    故在这里**提前返回**——这也是"空 ≠ 全部缺置信度"在函数层的落点（R3 的守卫在
+    `handle` 里，且在更前面）。判据 1 因此只在 `fields` 非空时被求值。
     """
+    if not fields:
+        # 空字段集 = 图不可辨识（R22）：没有可判级的字段，处置是确定的一档。
+        return True
     if not category_match:
         return True
     resolved = _snapshot_thresholds(thresholds)
     if resolved is None:
         _logger.warning(
             "任务的置信度阈值快照缺失（ai_task.model_meta.thresholds）：无法复算当次分级，"
             "按 er.md:40 转人工兜底。MUST NOT 静默回落当前配置——那会让判定依据不可追溯"
         )
         return True
     high, medium = resolved
diff --git a/services/aicore/tests/api/test_ocr_degrade.py b/services/aicore/tests/api/test_ocr_degrade.py
new file mode 100644
index 0000000..bfb4a20
--- /dev/null
+++ b/services/aicore/tests/api/test_ocr_degrade.py
@@ -0,0 +1,901 @@
+"""OCR 降级三形态的端到端判据（第 5 组 Task 6 / `tasks.md` 5.5）。
+
+`tasks.md:73` 逐字：实现识别失败与图像模糊的转人工路径（`needsManualReview=true` 或任务降级，
+提示重传，**预审流程不因 OCR 失败而阻塞**）；验证：通道失败、图像模糊两类用例通过，
+且入驻预审调用方收到明确的降级信号。`spec.md:44`/`:54` 的两句是同一件事：
+「识别失败、通道异常或图像不可辨识 ⇒ 转入人工核验并**在适用时**提示重新上传」+
+「流程继续流转，不因 OCR 单点失败而阻塞」。
+
+## 四种形态与"唯一可注入的触发方式"（R29 的符号核对后果）
+
+判据的**触发条件必须真能造出来**，故每一档的注入方式都是现核过的：
+
+| 形态 | 触发（唯一可注入） | 期望 |
+|---|---|---|
+| 图像不可辨识 | `MockFault(kind="empty")` ⇒ 空字段集 | `SUCCEEDED` + 转人工 + 重传提示 |
+| 低置信（LOW） | Mock 造不出（地板 `0.70`）⇒ 注入假 `OcrProvider` | `SUCCEEDED` + 转人工 + 重传 |
+
+两条**失败**链路（同一张表的另外两行）走的是 `FAILED`，码必须可分辨：
+
+| 形态 | 触发（唯一可注入） | 期望 |
+|---|---|---|
+| 通道失败 | `MockFault(kind="error")` ⇒ 抛 `ProviderChannelFailureError` | `FAILED` + `4003` |
+| 依赖超时 | `MockFault(kind="timeout")` ⇒ 抛 `ProviderTimeoutError` | `FAILED` + `5002` |
+
+**为什么低置信那一档必须用假通道**：`provider/mock.py:91-92` 的
+`_CONFIDENCE_FLOOR = 0.70` 使 Mock 的置信度**恒落在 `[0.70, 0.99]`**，
+故障词汇也只有 `timeout` / `error` / `empty` 三档 ⇒ "低置信"在 Mock 上**造不出来**。
+**MUST NOT** 为了让 Mock 产出低置信而改它的地板值——那等于改通道契约
+（实测过一次：初稿把这一档写成"Mock 返回全部字段 `confidence < 0.7`"，
+那条判据**永远等不到自己的输入**，是"恒真假绿"的温床）。
+
+## 三条形态必须互斥（Task 3 已建立的 R3 / R22 / `None` 三分支）
+
+本文件的判据**钉住互斥性**，MUST NOT 把任何两档混成一件：
+**空字段集 ≠ 有字段但全缺置信度 ≠ `fields is None`**（三者处置不同：
+"让用户重传" / "修通道" / "修通道"）。故主判据同时断言
+"图像不可辨识那条**没有**被当失败"，与"低置信那条**也没有**被当失败"。
+
+## 为什么 `max_retries=0`
+
+`core/task_runner.py::_handle_failure` 对**可重试**类型（`OCR.retryable=True`，
+`registry.py:167`）的首次失败是 `requeue` + `defer(退避 1s)`，**不写** `error_code`
+（那不是"没有失败"，是"重试还没走完"，Task 3 的模块 docstring 已逐字登记）。
+本文件要断言的是**终态码**，故驱动参数取 `max_retries=0` ⇒ 首次失败即
+`mark_failed`（`task_runner.py:1191`），与 `tests/integration/test_failure_codes_mysql.py`
+的 `_run_one_task`（"`max_retries=0` ⇒ 首次失败即终态"）**同一条口径**。
+副作用是这一轮**不会**经过退避：本文件因此没有任何等待，也没有可注入的假 `sleep`
+（Mock 的 `sleep` 只在 `latency_s > 0` 时才被调用，而本文件不注入延迟）。
+
+## 判别力自证（本组已抓出四条"恒真假绿"）
+
+两条自证的**断言对象都是被测真实现**（从内存编译的真源码里取出的变异体 /
+同一个真函数对象），都带**阳性对照** + **"变异生效"断言**，且把退化变异
+**固化成常驻测试**（与 `tests/api/test_ocr_pipeline.py` 的 `_mutant_namespace` 同一取向）：
+文件从不被写，绝不做"改 `src/` + `finally` 还原"。
+"""
+
+from __future__ import annotations
+
+import uuid
+from collections.abc import Mapping
+from typing import Any
+
+import pytest
+from fastapi.testclient import TestClient
+from sqlalchemy import Engine
+from sqlalchemy.orm import Session
+
+from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
+from aicore.core.errors import CHANNEL_FAILURE_CODE, AiCoreError
+from aicore.core.lease import InMemoryLockStore
+from aicore.core.task_runner import RunnerConfig, cpu_pool
+from aicore.provider.mock import MockFault, MockOcrProvider, MockScript
+from aicore.provider.results import OcrField, ProviderIdentity, ProviderResult
+from aicore.repository.base import ShardKey
+from aicore.repository.ocr_repo import OcrRepo
+from aicore.repository.task_lease_store import SqlTaskLeaseStore
+from aicore.service.desensitize import DeclaredRegionDetector, InProcessImageSink
+from aicore.service.ocr_match import MatchOutcome, evaluate_match
+from aicore.service.ocr_service import (
+    _needs_manual_review,
+    _suggestions_for,
+    _to_contract_fields,
+)
+from aicore.service.task.confidence import confidence_thresholds
+from aicore.service.task.registry import REGISTRY
+from tests.api.test_ocr_pipeline import (
+    DECLARATION,
+    DOC_TYPE,
+    IMAGE_KEY_OK,
+    JULY,
+    TODAY,
+    _FakeClock,
+    _make_handler,
+    _mutant_namespace,
+    _new_source,
+    _RecordingHandler,
+    _RecordingRunner,
+)
+
+#: 提交用的账号。与本组其它文件各用各的（沙盒每用例一个内存库，账号仍分开以便排障）。
+ACCOUNT_ID = "acc_ocr_degrade"
+
+#: 任务在 `2026-07`（沙盒建了 `ocr_result_202607` 的那个月，R5：分片月只从 `created_at` 来）。
+SHARD_JULY = ShardKey(account_id=ACCOUNT_ID, created_at=JULY)
+
+#: 429 → 写死的**期望码**（需求原文里的两个码值，不从被测模块 import 常量再断言它——
+#: 那是"断言对象是测试自己写的代码"的形态，本组已抓出多条这种恒真假绿）。
+CHANNEL_FAILURE_CODE_LITERAL = 4003
+DEPENDENCY_TIMEOUT_CODE_LITERAL = 5002
+
+#: R22 / `spec.md` 的**重传提示**（需求原文，刻意写死：不从被测模块 import 常量再断言它）。
+RETRY_SUGGESTION_LITERAL = "图像不可辨识，建议重新上传"
+
+#: 低置信那档用的置信度。它落在**配置的中档下界（默认 0.7）之下**，
+#: 且期望值是**现算**出来的（见 `_expected_verdicts`），不读被测模块的常量。
+LOW_CONFIDENCE = 0.5
+#: 高置信那档（阴性对照：不许把"高置信"也塞进人工复核）。
+HIGH_CONFIDENCE = 0.99
+
+#: `_suggestions_for` 产出里**只属于降级档**的那条文案（中文原样取自函数签名处的常量值，
+#: 但这里是**独立副本**：谁把它改掉，断言就会红，而不是跟着一起改）。
+UNAVAILABLE_TEXT = "图像不可辨识，建议重新上传"
+
+
+class _FixedConfidenceProvider:
+    """返回**指定置信度**的单字段 OCR 通道替身（低置信档的输入形态）。
+
+    只实现处理器用到的那一个方法：处理器依赖的是 `provider/base.py` 的 `OcrProvider`
+    **结构**（契约 2 的放行面），故"形状够用"的替身在这里是合法输入。
+    字段非空是刻意的——空字段集走 R22 的另一条分支（图像不可辨识），
+    两档的输入必须能分开，否则本档的判据会与那条重叠。
+    """
+
+    name = "degrade-fixed-confidence"
+    model_version = "degrade-fixed-confidence-v1"
+    prompt_version = "degrade-fixed-confidence-v1"
+
+    def __init__(self, confidence: float) -> None:
+        self._confidence = confidence
+
+    async def recognize(
+        self, *, image_key: str, doc_type: str, timeout_s: float
+    ) -> ProviderResult:
+        return ProviderResult(
+            identity=ProviderIdentity(
+                channel="OCR",
+                provider=self.name,
+                model_version=self.model_version,
+                prompt_version=self.prompt_version,
+            ),
+            fields=(
+                OcrField(
+                    fieldName="有效期至",
+                    value="2027-01-01",
+                    confidence=self._confidence,
+                ),
+            ),
+            confidence=self._confidence,
+        )
+
+
+class _DegradeRunner(_RecordingRunner):
+    """本文件的记录版执行器（`max_retries=0` ⇒ **首次失败即终态**，见模块 docstring）。"""
+
+    def __init__(
+        self,
+        *,
+        store: SqlTaskLeaseStore,
+        locks: InMemoryLockStore,
+        handlers: Any,
+        policies: Any,
+    ) -> None:
+        super().__init__(
+            store=store,
+            locks=locks,
+            handlers=handlers,
+            policies=policies,
+            config=RunnerConfig(lease_ms=30_000, max_retries=0, concurrency_limit=1),
+        )
+
+
+class _DegradeRig:
+    """用例自己驱动的真执行器 + 它需要的几个件（**谁创建谁释放**，含 CPU 池）。"""
+
+    def __init__(
+        self,
+        runner: _DegradeRunner,
+        store: SqlTaskLeaseStore,
+        locks: InMemoryLockStore,
+        pool: Any,
+    ) -> None:
+        self.runner = runner
+        self.store = store
+        self.locks = locks
+        self.pool = pool
+
+    @property
+    def failure(self) -> AiCoreError | None:
+        """最近一次 `execute` 里处理器抛出的业务异常。
+
+        **必须读 `_DegradeRunner.failure` 而不是 `_RecordingRunner.failure`**（本轮实测踩过）：
+        `_RecordingRunner.execute` 那句 `type(self).failure = thrown` 写的是**实际类型**的属性，
+        而 `_DegradeRunner` 是它的子类 ⇒ 属性落在子类的 `__dict__` 里，
+        从父类那一侧读**恒为 `None`**（父类自己的 `failure = None` 挡住了继承查找）。
+        表现是"执行器日志明明记了 `code=4003`，判据却读到 `None`"——一条会让人
+        去怀疑产品代码的假象。故读取点收在这里，与写入点（`type(self)`）**同一个类**。
+        """
+        return _DegradeRunner.failure
+
+    async def close(self) -> None:
+        await self.runner.aclose()
+        self.pool.shutdown(wait=False)
+
+
+def _submit(api_client: TestClient, *, image_key: str = IMAGE_KEY_OK) -> str:
+    """提交一个任务（走**真接口**）；返回任务号。"""
+    response = api_client.post(
+        "/aicore/ocr",
+        json={"imageKey": image_key, "docType": DOC_TYPE},
+        headers={
+            ACCOUNT_ID_HEADER: ACCOUNT_ID,
+            "Idempotency-Key": f"idem-degrade-{uuid.uuid4().hex}",
+        },
+    )
+    assert response.status_code == 202, (
+        f"受理失败（{response.status_code}）：{response.text[:300]}"
+    )
+    task_id: str = response.json()["data"]["taskId"]
+    return task_id
+
+
+def _result_row(engine: Engine, task_id: str) -> Any:
+    """按分片键读回 `ocr_result_202607` 里那一行（R1：读取必须带分片键）。"""
+    with Session(engine) as session:
+        return OcrRepo().get_by_id(session, task_id, shard=SHARD_JULY)
+
+
+def _pin_clock(api_client: TestClient) -> None:
+    """把受理时刻钉进沙盒建了表的那个月（`get_now` 的注入点）。
+
+    **刻意用 `app.dependency_overrides` 而不是请求 `test_ocr_pipeline.py` 的 `clock` 夹具**
+    （本轮实测踩过：跨文件 import 夹具函数**不会**把它注册进本模块的夹具表，
+    pytest 报 `fixture 'clock' not found`——fixture 只有在 conftest 或本模块里定义才可见）。
+    这里复用的仍是那条既有注入口径（`_FakeClock` 替身 + `dependency_overrides`），
+    **不是**第二份实现，也没有 patch 任何生产函数。
+    """
+    api_client.app.dependency_overrides[get_now] = _FakeClock(JULY)
+
+
+async def _run_task(
+    api_client: TestClient,
+    *,
+    provider: Any,
+    source: Any,
+    sink: Any,
+    engine: Engine,
+    detector: Any = None,
+) -> tuple[str, AiCoreError | None, Any]:
+    """受理一个任务 → 真执行器驱动一轮 → 交出 `(task_id, 处理器抛出的异常, 结果行)`。
+
+    **观测非空是判据的前提**：`list_claimable` 为空即断言失败（MUST NOT 静默跳过——
+    跳过会让用例变成"什么都没跑"的假绿，与 `test_ocr_pipeline.py::_drive_one` 同口径）。
+    """
+    pool = cpu_pool(max_workers=1)
+    store = SqlTaskLeaseStore(api_client.app.state.engine_factory)
+    locks = InMemoryLockStore()
+    runner = _DegradeRunner(
+        store=store,
+        locks=locks,
+        handlers={
+            "OCR": _RecordingHandler(
+                _make_handler(
+                    api_client,
+                    provider=provider,
+                    source=source,
+                    sink=sink,
+                    pool=pool,
+                    detector=DeclaredRegionDetector() if detector is None else detector,
+                )
+            )
+        },
+        policies=dict(REGISTRY),
+    )
+    rig = _DegradeRig(runner=runner, store=store, locks=locks, pool=pool)
+    try:
+        task_id = _submit(api_client)
+        claimable = store.list_claimable(limit=1, now=JULY)
+        assert claimable, "沙盒里没有可领取的任务：受理那一步没落行"
+        task = claimable[0]
+        claim = await locks.acquire(task.task_id, lease_ms=30_000)
+        assert claim is not None, f"租约取不到（{task.task_id}）"
+        await runner.execute(task, claim=claim)
+    finally:
+        await rig.close()
+    return task_id, rig.failure, _result_row(engine, task_id)
+
+
+def _error_code(failure: AiCoreError | None) -> str | None:
+    """处理器抛出的**终码字符串**（`ai_task.error_code` 列是 `String(16)`，
+    执行器写回时就是 `str(error.code)`；取字符串形态少一层"数字还是字符串"的歧义）。"""
+    return None if failure is None else str(failure.code)
+
+
+def _assert_unavailable_becomes_manual_review(
+    *,
+    failure: AiCoreError | None,
+    row: Any,
+    label: str,
+) -> None:
+    """**图像不可辨识那一档的判据本体**（R22 + `spec.md:54`），两档共用同一份断言。
+
+    两条断言缺一不可：
+
+    - `failure is None`：图像不可辨识 **MUST NOT** 判失败——判 `4003` 会把
+      "图看不清"混进"通道坏了"的告警口径，两件事的运维动作不同；
+    - `needs_manual_review` 为真：识别成功但不可信 ⇒ 进人工兜底队列
+      （`er.md:40`/`:481`）。
+
+    抽成函数是为了让**判别力自证**把变异体跑出来的同一行喂给**同一份**判据
+    ——复制一份断言会各自漂移，"自证绿"与"真判据有没有判别力"就成了两件无关的事。
+    """
+    assert failure is None, (
+        f"{label}被当成了失败：处理器抛出 {failure!r}——"
+        f"`spec.md:54` 要求『转入人工核验并在适用时提示重新上传』，"
+        f"`tasks.md:73` 要求『预审流程不因 OCR 失败而阻塞』"
+        f"（空 / 低置信 ≠ 通道失败，MUST NOT 判 {CHANNEL_FAILURE_CODE_LITERAL}）"
+    )
+    assert row is not None, f"{label}没有落结果行：SUCCEEDED 必须写一行 `ocr_result`"
+    assert bool(row.needs_manual_review) is True, (
+        f"{label}没有进人工兜底队列（`er.md:40`：置信度不足 / 不可辨识 ⇒ 转人工核验兜底）"
+    )
+    assert UNAVAILABLE_TEXT in (row.suggestions_json or []), (
+        f"{label}的 `suggestions` 里缺少重传提示 {UNAVAILABLE_TEXT!r}："
+        f"人工端与调用方拿不到『重新上传』这条处置依据。实际 {row.suggestions_json!r}"
+    )
+
+
+def _assert_warning_relation(codes: Mapping[str, str]) -> None:
+    """**判据本体**：两条失败链路的业务码**必须不同**且各自正确。
+
+    参数收的是 `标签 → 终码字符串`（而不是两行数据库记录）：这样"终码从哪读"与
+    "两码是否可分辨"分开——自证可以把**变异体产生的那份映射**喂给同一份判据。
+
+    `4003` = 「等到了失败」（`openapi.yaml:204`），`5002` = 「没等到响应 / 熔断」（`:208`）；
+    `provider/errors.py` 的模块 docstring 逐字要求两者**计数与告警口径不同**，
+    故"都写成同一个码"是可分辨性的直接丧失。
+    """
+    assert codes["channel"] == str(CHANNEL_FAILURE_CODE_LITERAL), (
+        f"通道失败的终码应为 {CHANNEL_FAILURE_CODE_LITERAL}，实际 {codes['channel']!r}"
+    )
+    assert codes["timeout"] == str(DEPENDENCY_TIMEOUT_CODE_LITERAL), (
+        f"依赖超时的终码应为 {DEPENDENCY_TIMEOUT_CODE_LITERAL}，实际 {codes['timeout']!r}"
+        f"（`spec.md:72`：依赖调用超时 MUST 与通道失败区分标识）"
+    )
+    assert codes["channel"] != codes["timeout"], (
+        f"两条链路的终码被写成了同一个（{codes['channel']!r}）：运维的"
+        f"『通道故障视图』与『依赖劣化视图』合并成了一张表"
+    )
+
+
+def _form_inputs() -> tuple[MatchOutcome, MatchOutcome]:
+    """三档形态共用的两个 `MatchOutcome`（同一个**真纯函数**产出，不在用例里手拼）。
+
+    手拼 `MatchOutcome` 会让"字段载荷与判定结论一致"这件事失去前提
+    （例如空字段集本该是 `UNKNOWN` + 无有效期字段）。这里让真 `evaluate_match` 现算。
+    """
+    snapshot_fields = [
+        {"fieldName": "有效期至", "value": "2027-01-01", "confidence": LOW_CONFIDENCE}
+    ]
+    empty = evaluate_match([], doc_type=DOC_TYPE, expiring_days=30, today=TODAY)
+    with_field = evaluate_match(
+        snapshot_fields, doc_type=DOC_TYPE, expiring_days=30, today=TODAY
+    )
+    return empty, with_field
+
+
+def _expected_verdicts(
+    thresholds: Mapping[str, float],
+) -> tuple[bool, bool, bool]:
+    """三格切片的**期望真值**——**从 `settings` 现算**，MUST NOT 读被测模块的常量。
+
+    三格刻意都落在**同一条 `category_match=True`** 上（排除 Q2-A 那条恒真判据的遮挡）：
+
+    | 切片 | 输入 | 期望 `needs_manual_review` |
+    |---|---|---|
+    | 低置信 | `confidence=0.5`（< 中档下界） | 真（LOW ⇒ 转人工） |
+    | 中置信 | 中档下界（既不 < 也不 ≥ 高档下界） | 假（MEDIUM ⇒ 不转） |
+    | 高置信 | `0.99`（≥ 高档下界） | 假（HIGH ⇒ 不转） |
+
+    **中置信那格是刻意的**：只看 HIGH 的话，一个把 `MEDIUM` 也判成转人工的实现照样全绿。
+    阈值从**真 `Settings`** 现读（期望值不抄成常量），故"阈值可配"这件事也一并被钉住。
+    """
+    high = float(thresholds["high"])
+    medium = float(thresholds["medium"])
+    assert 0.0 <= medium <= high <= 1.0, (
+        f"阈值快照不在 [0,1] 内或次序颠倒：{dict(thresholds)}"
+    )
+    assert medium > LOW_CONFIDENCE, (
+        f"低置信切片 {LOW_CONFIDENCE} 不小于中档下界 {medium}："
+        f"本判据的前提不成立（它必须落在 LOW 档）"
+    )
+    assert high <= HIGH_CONFIDENCE, (
+        f"高置信切片 {HIGH_CONFIDENCE} 未达高档下界 {high}：本判据的前提不成立"
+    )
+    return (True, False, False)
+
+
+def _verdicts(impl: Any, thresholds: Mapping[str, float]) -> tuple[bool, ...]:
+    """把三格切片喂给某个 `_needs_manual_review` 实现，返回三格的判决。
+
+    **三格都传 `category_match=True`**：M1 的 `category_match` 恒 `False`（Q2-A）
+    ⇒ 那一条**恒置位**、会把置信度那一条完全遮住（Task 3 的判别力自证就是被这一点
+    真红过一次）。故只有在这一格上，"转不转人工"才**只**由置信度决定。
+    """
+    medium = float(thresholds["medium"])
+    high = float(thresholds["high"])
+    confidences = (LOW_CONFIDENCE, (medium + high) / 2, HIGH_CONFIDENCE)
+    return tuple(
+        bool(
+            impl(
+                [
+                    {
+                        "fieldName": "有效期至",
+                        "value": "2027-01-01",
+                        "confidence": confidence,
+                    }
+                ],
+                category_match=True,
+                thresholds=thresholds,
+            )
+        )
+        for confidence in confidences
+    )
+
+
+# ---------------------------------------------------------------------------
+# ① 图像模糊 / 不可辨识 / 低置信 ⇒ 转人工，MUST NOT 判失败
+# ---------------------------------------------------------------------------
+async def test_blurry_low_confidence_goes_to_manual_review_not_failed(
+    api_client: TestClient,
+    sandbox_engine: Engine,
+) -> None:
+    """图像模糊 = 识别成功但不可信 ⇒ 转人工兜底，MUST NOT 判失败（`tasks.md`:73）。
+
+    两种"不可信"的成因**各自**跑一条完整链路（受理 → 真执行器 → 真处理器 → 真落库），
+    判据对象是**库里的那一行**，不是某个替身的返回值：
+
+    | 成因 | 输入 | 为什么不能用另一种注入方式 |
+    |---|---|---|
+    | 图像不可辨识 | `MockFault(kind="empty")`（抽到空字段集） | Mock 没有"低置信"这一档（R29） |
+    | 低置信 | 假 `OcrProvider`（`confidence=0.5`，字段非空） | Mock 的置信度地板是 `0.70` |
+
+    两档都必须落 `SUCCEEDED` + `needsManualReview=true` + 重传提示：`spec.md:54`
+    逐字「转入人工核验，并在适用时提示重新上传」，`tasks.md:73` 逐字「预审流程
+    **不因 OCR 失败而阻塞**」。把它们判成 `4003` 会让"图看不清"与"通道坏了"
+    混成一个告警口径（`provider/errors.py` 的模块 docstring：两者计数与处置不同）。
+    """
+    _pin_clock(api_client)
+    _, empty_failure, empty_row = await _run_task(
+        api_client,
+        provider=MockOcrProvider(script=MockScript(fault=MockFault(kind="empty"))),
+        source=_new_source(declaration=DECLARATION),
+        sink=InProcessImageSink(),
+        engine=sandbox_engine,
+    )
+    _assert_unavailable_becomes_manual_review(
+        failure=empty_failure, row=empty_row, label="图像不可辨识（空字段集）"
+    )
+    assert empty_row.fields_json == [], (
+        f"空字段集应落空列表（通道确实什么都没识别出），实际 {empty_row.fields_json!r}"
+    )
+
+    _, low_failure, low_row = await _run_task(
+        api_client,
+        provider=_FixedConfidenceProvider(LOW_CONFIDENCE),
+        source=_new_source(declaration=DECLARATION),
+        sink=InProcessImageSink(),
+        engine=sandbox_engine,
+    )
+    _assert_unavailable_becomes_manual_review(
+        failure=low_failure, row=low_row, label=f"低置信（{LOW_CONFIDENCE}）"
+    )
+    assert [field["confidence"] for field in low_row.fields_json] == [LOW_CONFIDENCE], (
+        f"低置信那档的置信度没有随输出落库：{low_row.fields_json!r}——"
+        f"分级就没有可核的依据（`spec.md:58`：分级随 AI 输出一并返回）"
+    )
+
+
+# ---------------------------------------------------------------------------
+# ② 通道失败与依赖超时：两个码必须可分辨
+# ---------------------------------------------------------------------------
+async def test_channel_failure_and_dependency_timeout_are_distinguishable(
+    api_client: TestClient,
+    sandbox_engine: Engine,
+) -> None:
+    """两条链路的 `errorCode` 必须不同（`4003` vs `5002`）。
+
+    ## 两种故障都由**真 Mock 通道**注入，且都经**真执行器**（`max_retries=0` ⇒ 首次即终态）
+
+    `MockFault(kind="error")` ⇒ `ProviderChannelFailureError`（`4003`）；
+    `MockFault(kind="timeout")` ⇒ `ProviderTimeoutError`（`5002`）。两条都是通道层
+    **真实抛出**的异常，处理器不 catch（`ocr_service.py` 的模块 docstring §「为什么
+    MUST NOT import `aicore.provider.errors`」），执行器取的是异常自带的 `AiCoreError.code`
+    （`task_runner.py:1196`，**MUST NOT 由执行器猜**）。
+
+    ## 为什么从"处理器抛出的那个异常"读码
+
+    `OCR` 是**可重试**类型，故执行器对 `4003` 的正常处置是 requeue + 退避、**不写**
+    `error_code`。本文件用 `max_retries=0` 让它**立即终态**，但**仍不**把"库里的
+    `error_code` 列"当判据——那一位由 Task 4.11 的真库集成用例承担
+    （`tests/integration/test_failure_codes_mysql.py::test_two_failure_codes_land_separately_on_the_real_db`
+    断言 `status='FAILED'` + 两码分别落库 + `GROUP BY` 分组计数）。本文件不重复那条，
+    也不假装自己验了它（**如实的语义边界**）。
+    """
+    _pin_clock(api_client)
+    _, error_failure, error_row = await _run_task(
+        api_client,
+        provider=MockOcrProvider(script=MockScript(fault=MockFault(kind="error"))),
+        source=_new_source(declaration=DECLARATION),
+        sink=InProcessImageSink(),
+        engine=sandbox_engine,
+    )
+    _, timeout_failure, timeout_row = await _run_task(
+        api_client,
+        provider=MockOcrProvider(script=MockScript(fault=MockFault(kind="timeout"))),
+        source=_new_source(declaration=DECLARATION),
+        sink=InProcessImageSink(),
+        engine=sandbox_engine,
+    )
+
+    _assert_warning_relation(
+        {
+            "channel": str(_error_code(error_failure)),
+            "timeout": str(_error_code(timeout_failure)),
+        }
+    )
+    # 两条都是**失败**（不是"降级成转人工"）：`errorCode` 只在 FAILED 上有意义。
+    assert error_failure is not None and timeout_failure is not None, (
+        "两条故障都应由处理器抛出 `AiCoreError`（带通道自带的业务码），"
+        f"实际通道失败={error_failure!r}、依赖超时={timeout_failure!r}"
+    )
+    assert error_failure.code == CHANNEL_FAILURE_CODE, (
+        f"通道失败的码应为 {CHANNEL_FAILURE_CODE}（`ChannelFailureError`），"
+        f"实际 {error_failure.code}——处理器 MUST NOT 改写通道抛出的码"
+    )
+    # 失败时**没有**结果行（不落一行"看起来有判定"的假结论）。
+    assert error_row is None and timeout_row is None, (
+        f"失败却落了 `ocr_result` 行：{error_row!r} / {timeout_row!r}"
+        f"（FAILED 的任务不能带一份结果）"
+    )
+
+
+# ---------------------------------------------------------------------------
+# ③ 5.5 的「不阻塞」：上一个任务失败后，新提交仍被受理
+# ---------------------------------------------------------------------------
+async def test_a_failed_task_does_not_block_new_submissions(
+    api_client: TestClient,
+    sandbox_engine: Engine,
+) -> None:
+    """`tasks.md:73` 的「预审流程不因 OCR 失败而阻塞」：上一个任务失败后，新提交仍 `202`。
+
+    ## 与 Task 4.11 的集成用例分工（不重复）
+
+    `test_failure_codes_mysql.py::test_channel_downtime_does_not_block_new_submissions`
+    在**真 MySQL** 上验同一条口径；本条的沙盒形态仍值得写，因为它把两件事放进
+    **同一条链路**：① OCR 任务真的跑到了终态失败（不是"假定通道坏了"）；
+    ② 紧接着的新提交没有被那个失败状态挡住。
+
+    ## 两步（第一步是"上一个任务真的失败了"的证据）
+
+    1. 通道 `error` 故障 + `max_retries=0` ⇒ 任务真的 `FAILED(4003)`
+       （处理器抛出带 `4003` 的异常 = 该行已被执行器 `mark_failed`）；
+    2. 同一账号紧接着提交新任务 ⇒ `202` + 新 `taskId` + 库里确实多一行 `PROCESSING`。
+
+    ## M1 的边界（如实登记）
+
+    受理路径**不查询通道健康状态**（`api/ocr.py` 只写 `ai_task` 一行），故本条证明的是
+    "受理链路不被上一次失败阻塞"，**不**证明"端到端在通道宕机期间仍能完成识别"——
+    后者本来就不该成立（识别的前提是通道可用），M1 的降级动作是**转人工**。
+    """
+    _pin_clock(api_client)
+    first_task_id, failure, _ = await _run_task(
+        api_client,
+        provider=MockOcrProvider(script=MockScript(fault=MockFault(kind="error"))),
+        source=_new_source(declaration=DECLARATION),
+        sink=InProcessImageSink(),
+        engine=sandbox_engine,
+    )
+    assert failure is not None and failure.code == CHANNEL_FAILURE_CODE, (
+        f"前置不成立：上一个任务没有以 {CHANNEL_FAILURE_CODE} 失败（{failure!r}）——"
+        f'那样本条就退化成"通道没事时受理还能用"，对 5.5 零判别力'
+    )
+
+    new_task_id = _submit(api_client)
+    assert new_task_id not in {None, ""}, "新提交没有拿到任务号"
+    assert new_task_id != first_task_id, (
+        f"新提交拿到的是上一个（已失败的）任务号 {new_task_id}：幂等键复用了"
+        f"（本用例每次都用新的显式幂等键，故这只能是受理侧的问题）"
+    )
+    new_row = _result_row(sandbox_engine, new_task_id)
+    assert new_row is None, "新任务还没执行，不该有结果行（本用例只验受理）"
+
+
+# ---------------------------------------------------------------------------
+# ④ 判别力自证 A：`_suggestions_for` 的降级文案
+# ---------------------------------------------------------------------------
+def test_suggestions_for_criterion_discriminates() -> None:
+    """**判别力自证 A**：把真源码里那句"追加降级文案"打掉 ⇒ 判据必须红。
+
+    三段缺一不可（本组已抓出四条"恒真假绿"，判据的对象必须是**被测真实现**）：
+
+    1. **阳性对照**：真 `_suggestions_for` 的三格真值由本用例当场算出，且与期望一致
+       ——排除"判据一律判红"；
+    2. **变异真的生效**：变异体与原函数**不是同一个对象**，且锚点在真源码里**恰好 1 次**
+       （`_mutant_namespace` 自检）；三格产出与原实现**可分辨**；
+    3. **同一份判据判红**：喂给变异体那三格 ⇒ 必抛（红因是"缺重传提示"）。
+
+    变异体是**同一份真源码**的内存退化版（文件从不被写），退化的正是"谁顺手把
+    `suggestions` 精简成规则提示"这个真实会犯的错。
+    """
+    empty_match, field_match = _form_inputs()
+    thresholds = confidence_thresholds(high=0.9, medium=0.7)
+    cases: tuple[tuple[list[dict[str, Any]], MatchOutcome, bool], ...] = (
+        ([], empty_match, True),
+        (
+            [
+                {
+                    "fieldName": "有效期至",
+                    "value": "2027-01-01",
+                    "confidence": LOW_CONFIDENCE,
+                }
+            ],
+            field_match,
+            True,
+        ),
+        (
+            [
+                {
+                    "fieldName": "有效期至",
+                    "value": "2027-01-01",
+                    "confidence": HIGH_CONFIDENCE,
+                }
+            ],
+            field_match,
+            False,
+        ),
+    )
+
+    def produced(impl: Any) -> tuple[tuple[str, ...], ...]:
+        return tuple(
+            tuple(impl(fields, match=match, thresholds=thresholds))
+            for fields, match, _ in cases
+        )
+
+    originals = produced(_suggestions_for)
+    # **期望不手抄**：每格都是"matcher 的原文 + （转人工时）降级提示"，
+    # 其中 matcher 的原文由同一个匹配器**现算**（手抄一份会在规则表变动时静默失效）。
+    expected = tuple(
+        (
+            *match.suggestions,
+            *((UNAVAILABLE_TEXT,) if manual else ()),
+        )
+        for _, match, manual in cases
+    )
+    assert originals == expected, (
+        f"阳性对照不成立：真实现在三格上给出 {originals}（期望 {expected}）。"
+        f"三格依次是『空字段集（不可辨识）』『有字段但低置信』『有字段且高置信』"
+    )
+    # 前提自证：三格**必须真的分列**（否则"三格都对"这条判据可能只是同一格的复读）。
+    assert len(set(originals)) == 3, (
+        f"三格产出没有两两可分（{originals}）：'转人工'这条判据在三格上都一样，"
+        f"它就没有判别力"
+    )
+    assert originals[0][-1] == UNAVAILABLE_TEXT
+    assert originals[2][-1] != UNAVAILABLE_TEXT
+
+    # **变异打在 `_suggestions_for` 自己身上**（把"图能不能辨认"的判据换成一句恒真的
+    # "字段非空就算不可读"）：复现的正是本轮实测抓到的那个退化——Q2-A 的类目降级
+    # （`category_match` 恒假）也会触发重传提示，于是**每一次正常识别都被要求重拍**。
+    #
+    # **为什么不去变异 `_payload_is_unreadable`**（本轮实测踩过，如实登记）：
+    # `_mutant_namespace` 只把**被变异的那一个**函数 exec 进命名空间，而函数体里的模块
+    # 全局名在那份命名空间里仍指向**原实现**（实测：变异体三格产出与原实现逐字相同）
+    # ⇒ 自证会变成"变异体与原实现无从分辨"。故变异必须**自包含在同一函数体内**。
+    mutants = _mutant_namespace(
+        [
+            (
+                _suggestions_for,
+                (
+                    (
+                        "    if _payload_is_unreadable(fields, thresholds=thresholds):\n",
+                        "    if fields:\n",
+                    ),
+                ),
+            )
+        ]
+    )
+    degraded_suggestions_for = mutants[_suggestions_for.__name__]
+    assert degraded_suggestions_for is not _suggestions_for, (
+        "变异体与原函数是同一个对象：自证的前提不成立"
+    )
+    degraded = tuple(
+        tuple(degraded_suggestions_for(fields, match=match, thresholds=thresholds))
+        for fields, match, _ in cases
+    )
+    assert degraded != originals, (
+        f"变异没有生效（变异体三格仍是 {degraded}）：自证的前提不成立"
+    )
+    assert originals[2] == expected[2] and degraded[2] != expected[2], (
+        f"变异体在高置信那格没变（原 {originals[2]} / 变异 {degraded[2]}）："
+        f"本自证的前提不成立（该退化正是『凡有字段都提示重传』）"
+    )
+    # **同一份判据**喂给变异体那一格 ⇒ 必抛，且红因是"缺重传提示"。
+    with pytest.raises(AssertionError, match="缺少重传提示"):
+        _assert_unavailable_becomes_manual_review(
+            failure=None,
+            row=_StubRow(needs_manual_review=True, suggestions_json=degraded[0]),
+            label="图像不可辨识（空字段集）",
+        )
+
+
+class _StubRow:
+    """把"一行 `ocr_result`"的两个被读字段喂给判据本体的最小载体（**只服务自证**）。
+
+    自证里的那一行来自**变异体编译出的纯函数产出**（不是库里的行），故造不了 ORM 实体；
+    判据本体只读 `needs_manual_review` / `suggestions_json` 两个属性，
+    这里就只给这两个——多给一个字段就等于把"判据读了什么"变成猜测。
+    """
+
+    def __init__(self, *, needs_manual_review: bool, suggestions_json: list[str]) -> None:
+        self.needs_manual_review = needs_manual_review
+        self.suggestions_json = suggestions_json
+
+
+def test_suggestions_for_does_not_duplicate_rule_suggestions() -> None:
+    """**降级文案是"追加"，不是"替换"**：规则提示与 Q2-A 文案都 MUST 保留。
+
+    一个把 `suggestions` 整份重写成"请重新上传"的实现也能满足"含重传提示"，
+    但它会**吃掉** matcher 的规则提示（"有效期不足 N 天"）与 Q2-A 的降级说明
+    ——人工端因此读不到"为什么转人工"。本用例用一个**带规则提示**的 `MatchOutcome`
+    （真 `evaluate_match` 在 `EXPIRING` 档的产出）钉住这一点。
+    """
+    expiring_fields = [
+        {"fieldName": "有效期至", "value": "2026-07-20", "confidence": LOW_CONFIDENCE}
+    ]
+    expiring = evaluate_match(
+        expiring_fields, doc_type=DOC_TYPE, expiring_days=30, today=TODAY
+    )
+    assert len(expiring.suggestions) == 2, (
+        f"本用例的前提不成立：`EXPIRING` 档的规则文案应恰好 1 条 + Q2-A 1 条，"
+        f"实际 {expiring.suggestions!r}"
+    )
+    thresholds = confidence_thresholds(high=0.9, medium=0.7)
+
+    suggestions = _suggestions_for(
+        expiring_fields, match=expiring, thresholds=thresholds
+    )
+
+    assert list(expiring.suggestions) == suggestions[: len(expiring.suggestions)], (
+        f"降级文案吃掉了 matcher 的规则提示：{suggestions!r} 的前 {len(expiring.suggestions)} 条"
+        f"应逐字等于 {expiring.suggestions!r}"
+    )
+    assert suggestions[-1] == UNAVAILABLE_TEXT, (
+        f"降级文案应**追加在最后**（人工端按顺序读），实际 {suggestions!r}"
+    )
+
+
+def test_suggestions_for_keeps_the_three_branches_mutually_exclusive() -> None:
+    """**R22 的重传提示 MUST NOT 加到"不合契约"那一档上**（Task 3 的 R3 三分支互斥）。
+
+    | 输入 | 处置 | `suggestions` 里的重传提示 |
+    |---|---|---|
+    | 空字段集（通道正常、图不可辨识） | 落行 + 转人工（R22） | **有**（让用户重传） |
+    | 有字段但**全缺置信度** | `4003`（R3：通道不合契约） | **无**——那是"修通道"，不是"让用户重传" |
+
+    第二档由 `handle` 的 `result.fields and not fields` 守卫拦成 `4003`，
+    **到不了** `_suggestions_for`（Task 3 已有 `test_fields_without_confidence_fail_the_contract`
+    钉住那条守卫）。故本用例钉的是**跨模块的那条接口保证**：
+
+    1. `_to_contract_fields` 是 R3 的落点，它**逐字**剔掉 `confidence is None` 的字段
+       ——故 `_needs_manual_review` 拿到的载荷里**不可能**有 `None`（否则 `min()` 会
+       `TypeError`，那是"通道契约被改"的响警报，MUST NOT 用"补 0"或"当成 LOW"掩盖）；
+    2. 在它之后的那份载荷上（只剩带置信度的那条），`_suggestions_for` 给出的
+       **只有 matcher 的原文**——一个"有字段就补一句重传提示"的实现会在这里红。
+    """
+    payload = [
+        {"fieldName": "有效期至", "value": "2027-01-01", "confidence": None},
+        {"fieldName": "名称", "value": "示例市示例商贸有限公司", "confidence": HIGH_CONFIDENCE},
+    ]
+    thresholds = confidence_thresholds(high=0.9, medium=0.7)
+
+    kept = _to_contract_fields(
+        [
+            _OcrFieldLike(field["fieldName"], field["value"], field["confidence"])
+            for field in payload
+        ]
+    )
+    assert [field["fieldName"] for field in kept] == ["名称"], (
+        f"R3 的落点没有剔掉 `confidence=None` 的字段：{kept!r}——"
+        f"`provider/results.py` 逐字『补 0 是造假数据』，故它 MUST NOT 进结果集"
+    )
+
+    match = evaluate_match(kept, doc_type=DOC_TYPE, expiring_days=30, today=TODAY)
+    assert (
+        _needs_manual_review(kept, category_match=True, thresholds=thresholds) is False
+    ), "剔除之后只剩高置信字段 ⇒ 不该转人工（否则本用例的第二段断言没有对象）"
+    suggestions = _suggestions_for(kept, match=match, thresholds=thresholds)
+
+    assert suggestions == list(match.suggestions), (
+        f"**高置信且可比对**的那一档给出了额外建议：{suggestions!r} ≠ matcher 原文 "
+        f"{list(match.suggestions)!r}——多出来的那句话会让每次正常识别都被要求重拍"
+    )
+    assert UNAVAILABLE_TEXT not in suggestions
+
+
+class _OcrFieldLike:
+    """`provider/results.py::OcrField` 的形状替身（**只服务本文件的跨模块判据**）。
+
+    `service/` 层按契约 2 **不得 import `provider.results`**，而 `_to_contract_fields`
+    吃的是"有 `fieldName` / `value` / `confidence` 三个属性的对象"（它逐字读这三个名字）。
+    故这里给一个同形状的替身——**不是**第二份通道实现，只是把"R3 的落点读哪三个属性"
+    这件事变成可执行的判据。
+    """
+
+    def __init__(self, field_name: str, value: str, confidence: float | None) -> None:
+        self.fieldName = field_name
+        self.value = value
+        self.confidence = confidence
+
+
+# ---------------------------------------------------------------------------
+# ⑤ 判别力自证 B：`_needs_manual_review` 的阈值判定（低置信 ⇒ 转人工）
+# ---------------------------------------------------------------------------
+def _assert_threshold_verdicts(observed: tuple[bool, ...], expected: tuple[bool, ...]) -> None:
+    """**判据本体（B）**：三格阈值切片的判决必须逐格等于期望。
+
+    抽成函数是自证的前提：自证要把**变异体**那一轮的三格判决喂给**同一份**判据
+    （`with pytest.raises(match="阈值判定与期望不符")`）。写成裸
+    `assert _verdicts(mutant, …) == expected` 时，红因是 pytest 的重写断言消息
+    （`assert (False, …) == (True, …)`），**读不出**"是哪条口径被破坏了"
+    ——本轮实测踩过这一点，故把口径话放进判据本体。
+    """
+    assert observed == expected, (
+        f"阈值判定与期望不符：三格依次是『低置信转人工』『中置信不转』『高置信不转』，"
+        f"期望 {expected}，实际 {observed}"
+    )
+
+
+def test_manual_review_threshold_criterion_discriminates() -> None:
+    """**判别力自证 B**：把真源码里"低置信 ⇒ 转人工"那一条打掉 ⇒ 判据必须红。
+
+    ## 三格**都在 `category_match=True`** 上（这是本自证的关键）
+
+    M1 的 `category_match` 恒 `False`（Q2-A），那一条**恒置位**、会把置信度那条完全
+    遮住——Task 3 的判别力自证就是被这一点**真红过一次**（记录在
+    `test_ocr_pipeline.py::test_needs_manual_review_judgment_has_discriminating_power`）。
+    故三格都传 `category_match=True`，让"转不转人工"**只**由置信度决定。
+
+    ## 期望值从**真 `Settings`** 现算（`settings` 的阈值只有在用例里被注入的参数）
+
+    三格取：低置信 `0.5`、中档区间中点、高置信 `0.99`。中点那格是刻意的：
+    只看 `HIGH` 的话，一个把 `MEDIUM` 也判成转人工的实现照样全绿。
+    """
+    from aicore.core.config import get_settings
+
+    settings = get_settings()
+    thresholds = confidence_thresholds(
+        high=float(settings.confidence_high), medium=float(settings.confidence_medium)
+    )
+    expected = _expected_verdicts(thresholds)
+
+    original = _verdicts(_needs_manual_review, thresholds)
+    _assert_threshold_verdicts(original, expected)
+
+    mutants = _mutant_namespace(
+        [
+            (
+                _needs_manual_review,
+                (
+                    (
+                        "return level is None or level is ConfidenceLevel.LOW",
+                        "return False",
+                    ),
+                ),
+            )
+        ]
+    )
+    mutant = mutants[_needs_manual_review.__name__]
+    assert mutant is not _needs_manual_review, "变异体与原函数是同一个对象：自证的前提不成立"
+    degraded = _verdicts(mutant, thresholds)
+    assert degraded != original, (
+        f"变异没有生效（变异体三格仍是 {degraded}）：本自证的前提不成立"
+    )
+    assert degraded[0] is False, (
+        f"变异体在低置信那格仍给出 {degraded[0]}：本自证的前提不成立"
+        f"（它必须恰好在那一格上分道扬镳）"
+    )
+    # **同一份判据**喂给变异体：第一格必须判红，且红因就是那句可读的口径话。
+    with pytest.raises(AssertionError, match="阈值判定与期望不符"):
+        _assert_threshold_verdicts(degraded, expected)

```
