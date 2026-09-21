# Task 6 独立评审 · `c66dbf3..f793a88`（G 阶段 · `tasks.md` 5.5 识别失败与图像模糊的转人工路径）

- 评审对象：`22f7fee`（实现）+ `f793a88`（报告）；`3 files, +1225/−17`
  （`tests/api/test_ocr_degrade.py` 新建 901 行 / 7 条用例、`src/aicore/service/ocr_service.py` +120/−17、报告 +204）。
- 评审者与实现者**无共享上下文**；本轮**只读**，未改任何被评审文件、未派子代理、未提交。
  一次性探针写在 `%TEMP%`，用完已删（`t6probe.py` / `t6probe2.py` 均已确认不存在），`git status --porcelain` 为空。
- 工单：`task-6-brief.md`（已按 R29 改正）；裁定：`progress.md` 的 R3/R22/R25/Q2-A/R28/R29/R33。

## §0 结论

- **对照工单的合规性：✅**（三种降级形态各有真判据、真触发；「不阻塞受理」有用例；第一条验收句实测满足；
  第二条验收句只在**持久层**被本 diff 满足，调用方可见面归 5.6/Task 7 ⇒ 跨任务边界，不判本 diff 缺陷）。
- **任务质量：Approved**（**0 Critical / 0 Important / 8 Minor**，其中 2 条是报告表述准确性）。
- 未发现第五条「恒真假绿」；Task 3 的 R3/R22/`None` 三分支互斥**未被破坏**（空字段集那一档产出逐字不变）；
  实现者实测抓到的那个 bug（重传提示挂在 `needs_manual_review` 上）**前提成立、修法正确**。

## §1 我实际跑过什么（每条有界、不并发）

| 命令（`services/aicore` 下，`$env:PYTHONUTF8='1'`） | 输出 |
|---|---|
| `pytest tests/api/test_ocr_degrade.py tests/api/test_ocr_pipeline.py tests/unit/test_confidence.py tests/api/test_confidence_grading.py -q -o addopts="" -m "not integration"` | `43 passed in 2.25s`（= 新文件 7 + Task 3 的 `test_ocr_pipeline.py` 17 + 两个 confidence 文件 19；与报告 §2 的 `26 passed` / `17 passed` 对得上） |
| `ruff check src/aicore/service/ocr_service.py tests/api/test_ocr_degrade.py` | `All checks passed!`（EXIT=0） |
| `mypy --strict src` | `Success: no issues found in 62 source files`（EXIT=0） |
| 探针 1（`%TEMP%`，内存，无文件改动） | 见 §3 C / §3 A 的原文输出 |
| 探针 2（`%TEMP%`，内存） | 见 §3 E① 的原文输出 |
| `git grep MANUAL_REVIEW_SUGGESTION c66dbf3 -- services/aicore` | 无输出（该常量从未存在） |

按纪律**未重跑整套门禁**（报告 §2 已带原始输出；我只核了与本次 diff 相关的 4 个文件 + 两条静态门禁）。

## §2 对照工单的合规性

### 2.1 四种注入形态都有真判据（无「触发条件造不出来」）

| 形态 | 落点 | 判据对象 |
|---|---|---|
| 图像不可辨识（空字段集） | `test_ocr_degrade.py:440-472` | 真 `MockFault(kind="empty")` → 真受理 → 真 `_DegradeRunner` → 真 `OcrTaskHandler` → 读 `ocr_result_202607` 的**行** |
| 低置信（LOW，Mock 造不出） | `test_ocr_degrade.py:126-160`（Protocol 形状假通道 `confidence=0.5`）+ `:474-487` | 同上（**未改** `provider/mock.py` 的地板值） |
| 通道失败 `4003` | `:517-537` | 真 `MockFault(kind="error")`，码取自处理器**真抛出的异常对象** |
| 依赖超时 `5002` | `:524-537` | 真 `MockFault(kind="timeout")`，同上 |
| 「不阻塞受理」 | `:557-602` | 先让上一个任务**真的**以 `4003` 失败，再提交新任务 ⇒ `202` + 新 `taskId` |

R29 的两条约束都遵守了：低置信不靠 Mock（`_CONFIDENCE_FLOOR: float = 0.70` 在 `provider/mock.py:92`，实测符号与值都在），
`kind` 词汇表 `Literal["timeout","error","empty"]`（`mock.py:154`）未被扩表。

### 2.2 两条验收句

1. 「**通道失败、图像模糊两类用例通过**」⇒ **满足**：`:440-487`（图像模糊两档）与 `:493-551`（两条失败链路）实测 7 passed。
2. 「且**入驻预审调用方收到明确的降级信号**」⇒ **在持久层满足**：`ocr_result.needs_manual_review` +
   `suggestions_json` 被逐条断言（`:330-336`）。**调用方可见面**（`TaskResult.result.needsManualReview`，
   `docs/openapi.yaml:776-779`）由 5.6 承担（`tasks.md:74`），而本任务的 brief 明确「Produces: 无新接口」、
   Files 只列两条路径 ⇒ 记**跨任务边界**（`api/tasks.py:115` 的 `result` 现在恒 `None`），**不判本 diff 缺陷**。

### 2.3 缺失 / 多做 / 范围外

- **缺失**：无（工单 Files 的两条路径都动了，Step 1–5 都有产出；Step 4 的命令我复跑通过）。
- **多做（都能解释，不判违规）**：① 新增 `_payload_is_unreadable`（工单 Step 3 只点名
  `_suggestions_for` / `_needs_manual_review`）——报告 §6 逐条披露、控制者 R33-1 接受，且它修的是**计划里的语义混淆**；
  ② 低置信档也追加重传提示（工单表格那一行只要求 `SUCCEEDED + needsManualReview=true`）——R33-2 接受。
- **范围外改动**：无。`git diff --stat` 只有本任务两条路径 + 报告；`provider/mock.py`、`openapi.yaml`、`api/*` 均未动（报告 §5.2/§5.3 如实登记）。

## §3 重点判定项 A–G

### A（最高优先）有没有第五条「恒真假绿」——**无**

逐条抽查 901 行的 7 条用例：

- ① ② ③ 读**库里的行**（`_result_row`，`OcrResult` 实体），驱动是**真** `OcrTaskHandler` + **真** `TaskRunner`；
- ④ ⑤ ⑥ ⑦ 的断言对象是**真源码内存编译出来的函数**或**真函数的产出**：
  `_mutant_namespace` 用 `inspect.getsource`（`test_ocr_pipeline.py:1160`）+ 锚点「恰好出现 1 次」断言（`:1163-1166`）+ `mutant is not target`（`:1172-1174`），
  文件从不被写；
- **判据是同一个函数对象**：④ 与 ① 共用 `_assert_unavailable_becomes_manual_review`（`:305-336`），
  ⑦ 的阳性对照/变异体都喂给同一个 `_assert_threshold_verdicts`（`:835-847`）；
- **阳性对照 + 「变异生效」断言都在**：④ `originals == expected`（`:666-669`）+ `degraded != originals`（`:707`）+
  分道扬镳那一格（`:710-713`）；⑦ `_assert_threshold_verdicts(original, expected)`（`:874`）+ `degraded != original` + `degraded[0] is False`（`:892-898`）；
- **期望值不抄被测常量、也不由被测函数反算**（这是自证的关键）：④ 的 `expected` 里「要不要追加提示」是**硬编码**的
  `True, True, False`（`:624-648`），不是调 `_payload_is_unreadable` 现算；`match.suggestions` 由真 `evaluate_match` 现算（`:362-375`）；
  ⑦ 的阈值从真 `Settings` 读并断言前提（`:394-405`）。带**阴性对照**：高置信格断言**没有**重传提示（`:675-676`、`:814`）。

**报告 §4「把实现临时改回旧形态 ⇒ 2 条判据当场变红」我做了独立复现**（内存探针，用真 `_to_contract_fields` + 真 `evaluate_match`，
按"把提示挂在 `needs_manual_review` 上"写出旧形态）：

```
P1  category_match(real evaluate_match) = False | suggestions = ('未识别到有效期字段，请人工核对', '缺少申报类目，类目比对已转人工')
P1b _needs_manual_review(high-conf, category_match=m.category_match) = True
P2 old_form  = ['未识别到有效期字段，请人工核对', '缺少申报类目，类目比对已转人工', '图像不可辨识，建议重新上传']
P2 new_form  = ['未识别到有效期字段，请人工核对', '缺少申报类目，类目比对已转人工']
P2 test6 assertion (new == match.suggestions) -> True
P2 test6 assertion on OLD -> False | extra: ['图像不可辨识，建议重新上传']
```

⇒ 旧形态在**高置信**那一格确实多出重传提示，`test_suggestions_for_keeps_the_three_branches_mutually_exclusive:810` 当场为假；
报告给出的两条失败消息（`阳性对照不成立：真实现在三格上给出 …` / `**高置信且可比对**的那一档给出了额外建议`）
与文件里的断言文本逐字对应（`:666-669`、`:810-813`）⇒ 「判据有判别力」这一断言**成立**（唯一无法核的是他们那次终端记录本身，见 §6）。

残余观察（不构成缺陷）：④ 里的 `_StubRow` 让共用判据的**第一半**（`needs_manual_review is True`）在该自证里恒真——
判别力完全由**第二半**（重传文案）承担，故不是假绿；但读的人要清楚这一点。

### B（本轮最重要的回归风险）三分支互斥是否被破坏——**未被破坏，且逐字等价**

逐支核对 `c66dbf3` 与 `f793a88` 的 `handle`：

| 形态 | Task 3 行为（`c66dbf3:254-297`） | Task 6 行为（`ocr_service.py:254-304`） | 结论 |
|---|---|---|---|
| ③ `fields is None` | `raise ChannelFailureError` ⇒ `4003` | 同一段，未改 | 逐字一致 |
| ② 有字段但全缺置信度 | `if result.fields and not fields: raise` ⇒ `4003` | 同一段，未改 | 逐字一致 |
| ① 空字段集 | 硬编码 `needs_manual_review=True`、`suggestions=[*match.suggestions, RETRY_SUGGESTION]`、`fields_json=[]` | `_needs_manual_review([])`（新判据 0）⇒ `True`；`_suggestions_for([])`（`if not fields` 在快照之前）⇒ 同一文案追加在末位；`fields_json=fields=[]` | **产出逐字一致**（顺序、`[]`、提示位置都不变） |

- `_needs_manual_review` 新增的 `if not fields: return True`（`ocr_service.py:634-636`）对**非空输入零行为变化**
  （纯提前返回；报告 §6 的"行为等价的前提性修正"属实）。唯一 M1 观察不到的差别：空字段集 + 快照缺失时不再**可能**打 WARNING
  ——Task 3 的空分支从不调用该函数，本来就不会打 ⇒ 非回归。
- 既有 Task 3 判据仍绿：`test_ocr_pipeline.py` 17 passed（含全 `None` 置信度 ⇒ `4003`、R22 端到端、R25 三格与 caplog）。
- 判据层面的互斥也被新用例再钉一遍：`test_ocr_degrade.py:769-814`（`_to_contract_fields` 剔除 `confidence=None` ⇒ 只剩高置信字段 ⇒ **只有** matcher 原文）。

### C（它实测抓到的 bug 是否真存在、修法是否正确）——**前提成立，修法正确**

- **前提独立验证**：`service/ocr_match.py:207` 把 `category_match=False` **写死**（模块 docstring `:36`/`:198` 也这么登记）；
  真 `evaluate_match(高置信载荷)` 返回 `False`（探针 `P1`）；`_needs_manual_review(高置信字段, category_match=False)` ⇒ `True`（`P1b`）
  ⇒ **M1 下「转人工」恒真** ⇒ 把重传提示挂在 `needs_manual_review` 上，**每次正常识别都会被要求重拍**（探针 `P2` 的 `old_form`）。
  ⇒ 报告 §6/§7.1 描述的这个 bug **真实存在**。
- **修法正确**：`_payload_is_unreadable`（`:513-553`）只回答"图能不能辨认"，`_suggestions_for`（`:556-591`）只做文案合成并在
  `:589-590` 追加一次；`handle` 两条落库分支合并为一条（`:295-304`），"空 ⇒ 转人工"有了唯一落点。
- **有没有更简的等价修法**：可以（把判级内联进 `_suggestions_for`，少一个函数），但那会让"文案合成"函数里出现分级谓词、
  且失去一个可被单独喂输入的判据对象。**不建议回退**；建议只做 §4 F2 的抽取（把最弱字段谓词收成一处）。

### D（控制者已裁定的两条）——**均不提异议**

- ① 接受「把重传提示与转人工拆开」：`needs_manual_review` 表达"要人看"，`_payload_is_unreadable` 表达"图能不能辨认"，
  两者判据不同（前者含 Q2-A 的恒假 `category_match`，后者不含）⇒ 与 R3×R22 的"两条裁定在同一点重叠会让其中一条永远不生效"同类，拆开正确。
- ② 接受「低置信档也追加重传提示」：`spec.md:54` 逐字「系统将任务转为人工核验队列，并在**适用时**提示重新上传」，
  低置信档的处置动作与"不可辨识"同为重拍 ⇒ "适用"的读法站得住；控制者已在 `progress.md:993-1000`（R33）登记代价
  （一行 + 用例 1/4/5 的期望）。
  **对实现选择的一条建议（不是异议）**：不对"要不要提示"提异议，只对"用哪句话"提——见 F3。

### E（三条如实登记的陷阱）——**两条属实、一条概括过头；没有被悄悄放宽的判据**

- ① **部分属实**：报告 §4/§7.3 的实测观察（"只变异下游函数"⇒ 变异体与原实现逐字相同）在探针 1 里复现（`P3` 两行都是原产出）；
  但**概括不成立**——`_mutant_namespace` 在**同一次调用里**给多个函数共用 `globals`（`test_ocr_pipeline.py:1155-1158`），
  探针 2 证明跨函数变异**有效**：

  ```
  baseline: ['未识别到有效期字段，请人工核对', '缺少申报类目，类目比对已转人工']
  cross-fn mutant _payload_is_unreadable(high) = True
  cross-fn mutant _suggestions_for(high)        = ['未识别到有效期字段，请人工核对', '缺少申报类目，类目比对已转人工', '图像不可辨识，建议重新上传']
  ```

  且 Task 3 的既有用例 `test_ocr_pipeline.py:1659-1684`（变异 `_snapshot_thresholds` + 不补丁重 exec `_needs_manual_review`）
  就**依赖**跨函数变异、今天仍是绿的。⇒ 准确表述是「**只**变异下游函数不会影响**没被重新 exec 的**上游函数」。
  它选的"自包含变异"仍然正确，**未动** Task 3 的助手也对。**没有判据被放宽**。
- ② **属实**：`_RecordingRunner.failure` 是**类属性**（`test_ocr_pipeline.py:428`），`reset()`/`execute()` 写的是
  `type(self).failure`（`:432`、`:439`）⇒ 子类 `_DegradeRunner` 的实例把它写进**子类** `__dict__`，
  而 `_RecordingRunner.failure` 会先命中父类自己的 `None`（父类 `__dict__` 里有 `failure = None`，挡住向子类查找）
  ⇒ "执行器日志 4003、判据读到 `None`"的假象真实存在；`_DegradeRig.failure`（`test_ocr_degrade.py:198-209`）与写入点同类，**收口正确**。
- ③ **代码行为属实，两处理由不成立**：`ocr_service.py:545-549` 确实是"空字段集先返回 `True`，快照缺失返回 `False`"，转人工那侧未动，
  **没有判据被放宽**；但（a）"兜底仍由『一律转人工 + **WARNING**』承担"在 M1 只是名义上的——该路径的 `_needs_manual_review`
  会被 `:637-638` 的类目短路先返回，**不产生 WARNING**（R28 已裁定该 WARNING 在 M1 不可达，`progress.md:823-836`）；
  （b）把这支的"不可达"归因于「`category_match` 恒假」不成立：`_payload_is_unreadable` 的 `False` 支**与 `category_match` 无关**，
  它只取决于当次快照是否存在；真正让它不可达的是"受理路径恒写快照"这条假设 ⇒ 覆盖缺口比报告说的更值得记（见 F6）。

### F（`4003` 与 `5002` 可分辨）——**分别钉住**

- `_assert_warning_relation`（`test_ocr_degrade.py:339-359`）对 `channel`、`timeout` **各一条**字面量断言
  （`4003` / `5002` 写成本文件常量，`:109-110`），**外加**一条 `codes["channel"] != codes["timeout"]` ⇒ 不是"有个错误码"级别的断言；
  再把同一份映射喂给变异体无从造假（`:532-537` 传的就是"标签 → 终码"这份映射）。
- `result` 一侧更强：断言两条链路**都没有** `ocr_result` 行（`:548-551`），并断言两个异常对象都非 `None`（`:539-542`）。
  语义边界（不在本文件断言库上的 `error_code` 列 / `status='FAILED'`）由 `tests/integration/test_failure_codes_mysql.py:227`
  与 `:351` 承担，报告 §5.1 如实登记（见 F8）。

### G（夹具与离线）——**合规**

- 真处理器（`_make_handler` 造真 `OcrTaskHandler`，外层 `_RecordingHandler` 只记录并原样上抛）+ 真执行器
  （`_DegradeRunner(TaskRunner)`，`RunnerConfig(max_retries=0)`）+ `api_client` / `sandbox_engine`；
  驱动形态与 `test_ocr_pipeline.py::_make_rig:460-494` 同形（处理器拿就地 `cpu_pool(max_workers=1)`，由 `_DegradeRig.close()` 释放，比既有形态多做了释放）。
- **不存在 `sandbox` 夹具**：`tests/conftest.py` 只有 `sandbox_engine:387`；新文件引用的名字全部存在。
- 生产类没有"只为测试"的入口：新增的两个符号都在 `handle` 的生产路径上被调用；`git diff --stat` 只有两条路径 + 报告。
- **默认段离线**：`api_client` = 真组合根 + sqlite 沙盒（`tests/conftest.py:396-409`），锁用 `InMemoryLockStore`，
  图源/落点用 `InMemoryImageSource` / `InProcessImageSink` ⇒ 不连 MySQL/Redis；实测 `-m "not integration"` 43 passed / 2.25s。
- **无任意 `sleep`**：全文件只有 `:47-48` 两行**说明文字**提到 sleep，没有任何 `sleep(` 调用（`Select-String` 计数为 2，都是该注释）。

## §4 发现（每条：位置 + 依据 + 建议 + 严重度）

> 全部为 **Minor**；无 Critical / Important。**未把工单本身的要求当成实现缺陷**。

- **F1（Minor · 覆盖）新判据 0 没有直接判据，且其效果在 M1 被类目短路遮蔽。**
  位置：`services/aicore/src/aicore/service/ocr_service.py:634-636`。
  依据：Task 6 新增的"空字段集 ⇒ 转人工"是**新引入**的口径，但 M1 下 `handle` 传进来的 `category_match` 恒 `False`
  （`ocr_match.py:207`），`if not category_match: return True`（`:637-638`）会先返回 ⇒ 删掉判据 0，新文件的用例 ① 仍然绿；
  既有 Task 3 的三格判据（`test_ocr_pipeline.py:1074`）用的都是非空字段。实测支撑：探针 `P1b`。
  建议：补 1 条函数级判据 `_needs_manual_review([], category_match=True, thresholds=<真快照>) is True`（现状是 `min()` 抛 `ValueError`），
  把新口径钉住；否则它是本 diff 唯一"新行为无判据"的地方。
- **F2（Minor · 两处落点）"最弱字段够不够可信"的谓词被写了两遍。**
  位置：`ocr_service.py:550-553`（`_payload_is_unreadable`）与 `:646-653`（`_needs_manual_review`）——`high, medium = resolved` /
  `min(float(field["confidence"]) ...)` / `classify_confidence(...)` / `level is None or level is ConfidenceLevel.LOW` **逐字重复**。
  依据：工单 Step 3「复用 `service/task/confidence.py`，**MUST NOT** 复制第二份分级规则」；以及实现者自己合并 `_store` 两条分支的理由
  （`ocr_service.py:288-294`：「同一件事有两个落点……一旦漂移就没有判据看得见」）——同一条批评适用于这 6 行，而这两份现在**没有判据**看着它们是否一致。
  建议：抽 `_weakest_level(fields, resolved) -> ConfidenceLevel | None` 供两处调用（或让一次判定同时返回
  `(needs_manual_review, payload_unreadable)`）。
- **F3（Minor · 用户可见文案）低置信档沿用了与事实不符的那句话。**
  位置：`ocr_service.py:137`（`RETRY_SUGGESTION = "图像不可辨识，建议重新上传"`）+ `:589-590`（两档共用）。
  依据：低置信档的字段是**识别出来了**的（本文件用例 ① 自己就断言 `fields_json` 里有 `confidence=0.5` 那条，`test_ocr_degrade.py:484-487`），
  而 `spec.md:44` 的枚举是「识别失败、通道异常或**图像不可辨识**」；`:54` 只说「在**适用时**提示重新上传」。
  这不构成对 R33-2 的异议（处置动作同为重拍），只针对"同一句话服务两档"这一实现选择——它同时让两档在 `suggestions_json` 上不可分辨。
  附带一处**生产注释未同步**：`:135-136` 的常量注释仍写「抽取到**空**字段集时追加的建议」，而该常量现在服务两档（只有新增的 `:139-141` 才提到两档）。
  建议：给低置信档一条措辞准确的文案（如「识别置信度偏低，建议重新上传清晰照片」），并同步 `:135-136`。
- **F4（Minor · 报告表述）「`_mutant_namespace` 不支持跨函数变异」概括过头。**
  位置：`task-6-report.md:202`（§7.3）、§4 末段。
  依据：探针 2 的原文输出（§3 E①）证明**同一次调用**里跨函数变异有效；`test_ocr_pipeline.py:1659-1684` 就靠它跑绿。
  建议：把结论收窄成「**只**变异下游函数不影响**未被重新 exec 的**上游函数」，并补一句"跨函数变异要两个目标都列进 `mutations`"。
- **F5（Minor · 报告表述）「`MANUAL_REVIEW_SUGGESTION` 常量未保留」与事实不符。**
  位置：`task-6-report.md:181`。
  依据：`git grep MANUAL_REVIEW_SUGGESTION c66dbf3 -- services/aicore` **无输出** ⇒ 该常量从未存在，`ocr_service.py:139-141` 的说明块是**新增**的
  （不存在"删掉一个同值常量"这件事）。
  建议：改成"刻意**不**引入第二个同值常量"。
- **F6（Minor · 覆盖/理由）`_payload_is_unreadable` 的快照缺失支无判据，且报告给的理由不成立。**
  位置：`ocr_service.py:547-549`；`task-6-report.md:196-200`（§7.2）。
  依据：报告称"兜底仍由『一律转人工 + WARNING』承担"，但该路径在 M1 会被 `:637-638` 的类目短路先返回、**不打 WARNING**
  （R28 已裁定该 WARNING 在 M1 不可达：`progress.md:823-836`）；报告把它归因于「`category_match` 恒假 ⇒ 永远先返回 `True`」，
  但这一支**与 `category_match` 无关**（只看快照是否存在），真正的不可达理由是"受理路径恒写快照"。
  行为本身正确（保守：不知道分级依据就不要求用户重拍），故 Minor。
  建议：补 1 条函数级判据（`非空高置信字段, thresholds=None ⇒ 不追加提示`），并改写不可达理由。
- **F7（Minor · docstring 与断言不一致）"不阻塞"用例的承诺多于断言。**
  位置：`tests/api/test_ocr_degrade.py:574`（docstring 写「库里确实多一行 `PROCESSING`」）vs 用例体 `:595-602`
  （只断言 `202` + 新 `taskId` ≠ 上一个 + 新任务**没有**结果行）。
  依据：本组纪律是"承诺要有判据"（`test_ocr_pipeline.py:496-499` 的同款理由：静默跳过/未断言会让用例变成假绿）。
  建议：补一次 `ai_task_202607`（或 `store.list_claimable`）断言新任务真的落了行且状态为 `PROCESSING`；否则删掉 docstring 里那一项。
- **F8（Minor · 语义边界，不判缺陷）** `status='FAILED'` 与库上 `error_code` 列不在本文件断言。
  位置：`tests/api/test_ocr_degrade.py:299-302`（从异常对象取码）、`:507-514`（docstring 如实登记边界）。
  依据：该位由 `tests/integration/test_failure_codes_mysql.py:227`（两码分别落库 + `GROUP BY`）与 `:351`（通道宕机不阻塞新提交）承担，
  且本任务的 brief 只列 api 段新文件 ⇒ **不判缺陷**，仅登记"本文件证明的是处理器抛了哪个码"。

## §5 对工单 / 对控制者裁定的异议

- **对工单的异议：无。**
- **对控制者裁定的异议：无。** R33-1（拆开重传提示与转人工）我完全同意；R33-2（低置信也追加重传提示）我认为依据
  `spec.md:54`「在**适用时**」站得住，**不提异议**；只在 §4 F3 对"用哪句话"提了一条措辞建议（不改变裁定）。

## §6 ⚠️ 无法从 diff 判定

1. 报告 §4 那次「把生产实现**临时改回**旧形态 ⇒ `2 failed, 5 passed`」的**原始终端记录**：我只能复现等价形态（§3 A 的探针 2 段），
   并通过"报告里的失败消息与用例里的断言文本逐字一致"交叉印证；无法核它当时的现场输出。
2. 全量门禁数字（`1462 passed / 13 skipped / 64 deselected`、集成段 `64 passed`）：按评审纪律**未重跑整套**；
   我核了与本 diff 相关的 4 个文件（43 passed，与报告 §2 的 26+17 一致）。
3. `lint-imports`（`Contracts: 4 kept`）：未重跑（本 diff 未新增跨层 import；新文件从 `tests.api.test_ocr_pipeline` 取助手，
   生产侧 `ocr_service.py` 的 import 面未变，可由 `mypy --strict` + `ruff` 全绿 + 既有判据绿间接支持）。

---

**评审者结论**：Spec 合规 ✅ / 任务质量 **Approved**（0 Critical、0 Important、8 Minor）。
本 diff 最有价值的产出是它实测抓到并修掉的那个语义混淆（`needs_manual_review` 恒真 ⇒ 每次正常识别都被要求重拍），
且该修复有真判据（判据对象是真源码的内存变异 + 与端到端用例共用的同一份断言函数）。
