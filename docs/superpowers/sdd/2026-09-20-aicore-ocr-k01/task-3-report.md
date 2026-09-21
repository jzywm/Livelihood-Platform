# Task 3 报告：OCR 编排处理器（`service/ocr_service.py`）+ 组合根接线（计划 5.3）

## 1. 状态

**DONE_WITH_CONCERNS**

功能与门禁全绿（见 §3），但有两条需要控制者知情的取舍与一条**实现期被自证抓出的真缺陷**
（已修，见 §5.6），故不写 `DONE`：

- `needs_manual_review` 的分级阈值取**当前 `Settings`**，不是受理时冻进
  `ai_task.model_meta.thresholds` 的**当次快照**（`spec.md:128`）。M1 不可观测（见 §6.1），
  但 Task 7 要落"分级随输出返回"的档位时必须改；
- M1 的脱敏三件套是**进程内替身**，`provider=mock` 的部署里真实提交的任务会在"取原图"
  一步以 `4003` 失败（源是空的）。端到端判据不受影响（测试自己登记图像），
  但"部署起来真的能跑通一张图"在 M1 **未成立**（见 §6.2）。

## 2. 提交

| 项 | 值 |
|---|---|
| SHA | `cc6eb74` |
| subject | `feat(aicore): 落地 OCR 编排处理器并接上执行器（脱敏前置失败即拒外发）` |
| 起点 | `943d9a8` |
| 行数 | `7 files changed, 1923 insertions(+), 47 deletions(-)` |

`git --no-pager diff --numstat HEAD~1 HEAD`（**未引 `--stat` 的图形列**）：

```
10	7	services/aicore/src/aicore/core/task_runner.py
74	11	services/aicore/src/aicore/main.py
426	1	services/aicore/src/aicore/service/ocr_service.py
24	21	services/aicore/tests/api/test_confidence_grading.py
979	0	services/aicore/tests/api/test_ocr_pipeline.py
269	0	services/aicore/tests/conftest.py
141	7	services/aicore/tests/integration/test_main_assembly.py
```

提交门（`.githooks` 在本沙箱物理不可执行 ⇒ `--no-verify` + 逐项等价复核）：

- `git diff --cached --check` → 先报 `test_ocr_pipeline.py:980: new blank line at EOF`，
  修掉（文件末恰好一个换行）后 **exit 0**；
- 暂存清单复核（只含本任务的 7 条路径，逐条列出过）：`ocr_service.py` / `main.py` /
  `task_runner.py` / `test_ocr_pipeline.py` / `test_confidence_grading.py` /
  `conftest.py` / `test_main_assembly.py`；**无** `docs/superpowers/**`；
- 冲突标记（`^<<<<<<< `/`^>>>>>>> `/`^=======$`）在 `services/aicore` 范围内 → **0 命中**；
- 行尾空白 → 0；文件末空行 → 0（上面那条已修）；>1MB 文件 → 0（7 个文件全查）；
- 私钥/凭据模式（`BEGIN ... PRIVATE KEY` / `AKIA…` / `api_key="…"`）→ 0 命中；
  本任务新增文件里 `password|token` 只命中 `main.py` 里两条**既有**注释的字段名；
- 无真实 `.env` 入库；Conventional Commits：`feat(aicore): …`。

## 3. 逐 Step 命令与原始输出

以下命令的工作目录均为 `D:\progrom\.worktrees\aicore-architecture\services\aicore`，
`$py = .\.venv\Scripts\python.exe`，每条 `pwsh` 都带 `timeoutMs ≤ 180000`，
门禁**逐条串行**跑（不并发），长输出先落 `D:\progrom\logs\*.txt`（仓库外）再读。

### Step 1–2：写红用例 → 确认红因是"处理器还不存在"

```
PS> & $py -m pytest tests/api/test_ocr_pipeline.py -o addopts="" -m "not integration"
ERROR collecting tests/api/test_ocr_pipeline.py
E   ImportError: cannot import name 'OcrTaskHandler' from 'aicore.service.ocr_service'
    (...\src\aicore\service\ocr_service.py)
!!!!!!!!!!!!!!!!!!! Interrupted: 1 error during collection !!!!!!!!!!!!!!!!!!!!
=============================== 1 error in 0.31s ===============================
```

**红因正确**：不是"任务被 5000 判失败"（那是 `handlers={}` 的现状），而是被导入的
处理器类不存在。这正是工单 §Step 2 要求的红因。

### Step 3–4：实现 + 接线 → 绿

```
PS> & $py -m pytest tests/api/test_ocr_pipeline.py -o addopts="" -m "not integration"
9 passed in 1.30s                     # 最终形态（首轮 4 passed，逐步补到 9 条）

PS> & $py -m pytest tests/api tests/unit/test_task_registry.py -o addopts="" -m "not integration"
tests\api\test_ocr_pipeline.py .......                                   [ 22%]
======================== 84 passed, 1 warning in 5.24s ========================
```

实现期的两次真红（都不是"因为处理器不存在"）：

1. `t3-1.txt`：`2 failed, 2 passed` —— 两条失败用例是**测试侧夹具缺记录代理**
   （`last_exception` 从来没有被写），不是被测实现错。补 `_RecordingHandler` 后过；
2. `t3-3.txt`：`1 failed, 83 passed`
   —— `test_needs_manual_review_judgment_has_discriminating_power` 红，
   **红得有价值**：它证明"低置信度"那条判据在 `category_match=False` 下被**完全遮住**，
   于是"LOW ⇒ 1 / HIGH ⇒ 0"这种判据没有判别力。改法见 §4 与 §5.1。

### Step 5：五条门禁（各跑一次）

```
1) & $py -m pytest -o addopts="" -m "not integration"
   ==== 1422 passed, 13 skipped, 62 deselected, 1 warning in 64.08s (0:01:04) ====
   （基线 1414 / 13 / 60 ⇒ 净增 +8 passed、+2 deselected，逐项对账见 §4.1）

2) & $py -m pytest -o addopts="" -m integration
   ==================== 62 passed, 1435 deselected in 50.20s =====================
   （基线 60 passed ⇒ +2：本条工单新增的 `test_ocr_handler_guard_discriminates`
     与 `test_cpu_pool_is_built_once_and_shared_with_both_sides`）

3) & $py -m ruff check .
   All checks passed!

4) & $py -m mypy --strict src
   Success: no issues found in 62 source files

5) & .\.venv\Scripts\lint-imports.exe
   api 层不得直接依赖 repository / provider KEPT
   service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
   repository / provider / port 不得反向依赖 service KEPT
   core 不得依赖任何业务层 KEPT
   Contracts: 4 kept, 0 broken.
```

契约 2 的放行边（`aicore.service.** -> aicore.provider.base`）**第一次真的被用上**
（`service/ocr_service.py` 只 import `provider.base` 的 `OcrProvider`）——
`.importlinter:67-72` 里"放行表达式匹配不到真实导入就告警"的那条隐患至此消失。

## 4. 两条会自己过期的判据的处置

### 4.1 `tests/api/test_confidence_grading.py:330`（原 `test_m1_has_no_ocr_handler_…`）

- **处置**：**删除**该用例，把它要求的两条端到端判据补在**驱动执行的那一侧**文件里，
  并把原要求与兑现形态逐字写进该文件的注释块（`test_confidence_grading.py` 末尾）。
  测试数对账：删除 1 条（1420 → 1419 的默认段口径）由新增 9 条补回。
- **它要求的两条**：
  1. 端到端断言 `ocr_result.needs_manual_review`
     → `test_ocr_pipeline.py::test_low_confidence_field_turns_into_manual_review_end_to_end`
     （置信度 0.5 的字段走完 受理 → 真执行器 → 真处理器 → 真落库，读那一列）；
  2. 端到端断言分级随输出返回
     → `test_ocr_pipeline.py::test_output_carries_confidence_and_manual_review_is_always_set`
     （两档置信度 0.5 / 0.99 各跑一遍，断言 `fields_json` 里带的是**各自**的
     `confidence`，不是同一个常量）。
- **一个必须记下来的发现**：这条判据的"正反两档"（LOW ⇒ 1、HIGH ⇒ 0）**在 M1 不成立**。
  Q2-A 裁定 `category_match` **恒 False** ⇒ `needs_manual_review` **恒 1**。
  上一版用例按"HIGH ⇒ 0"写，被自己的自证判红（§5.1）。补上的判据因此判的是
  「`confidence` 真的随输出返回」「`category_match` 恒 False」「兜底为真」「`summary` 非空」。
- **"分级随输出返回"在 M1 兑现到哪一步（如实登记）**：`openapi.yaml` 的 `OcrResult`
  **没有**分级字段；`er.md:63` 的 `confidence_level` 列在 M2 的 `VISION_REVIEW` 表上
  （M1 加列会撞 Task 3.6 的三源比对）。故 M1 只兑现到"分级**所依据的** `confidence`
  随输出返回"。**MUST NOT** 被读成"分级字段已经在响应里"。

### 4.2 `tests/integration/test_main_assembly.py:462`

- **处置**：`assert runner.registered_handlers == ()` →
  `assert_ocr_handlers(runner.registered_handlers)`，判据本体抽成模块级函数，
  **键集合恰好**等于 `{"OCR"}`；同文件新增 `test_ocr_handler_guard_discriminates`
  把三种形态喂给**同一份**判据（`["OCR"]` 通过；`[]` 与
  `["OCR","VISION_REVIEW"]` 各 `AssertionError`）。原用例的 docstring/注释同步改写。
- 该断言此前是"空 mapping 是 M1 的事实"的登记，现在是"接线正确"的判据，
  且**多一个键也会红**（挡住"顺手给 M2 预留类型塞假处理器"）。

## 5. 判别力自证（每条：怎么被判红 + 阳性对照）

自证方式统一为：**内存变异**（`inspect.getsource` 取真源码 → `str.replace` →
`compile`/`exec` 到命名空间），或 **脚本级改文件 → 跑 → `finally` 按原字节还原**，
每次还原后都打印 `REVERTED_IDENTICAL=True`。**工作树里没有留下任何改动**
（提交前的 `git status --porcelain` 只列本任务的 7 条路径）。
脚本级变异逐条记录如下（每条都先断言锚点在真源码里**恰好出现 1 次**）：

| # | 变异（落在 `src/aicore/service/ocr_service.py`） | 期望红的用例 | 实测 |
|---|---|---|---|
| M4 | `image_key=desensitized_key,` → `image_key=image_key,`（跳过脱敏，把原图键发给通道） | `test_pipeline_writes_one_ocr_result_row_with_desensitized_values` | **1 failed** |
| M5 | `"图像不可辨识，建议重新上传"` → `"图像不可辨识"`（去掉 R22 文案） | `test_empty_fields_are_success_with_manual_review_not_channel_failure` | **1 failed** |
| M6 | `if not fields:`（R22 分支）→ `if not fields and result.fields is None:`（空集不再走 R22） | 同上 | **1 failed** |
| M7 | `if result.fields and not fields:`（R3 守卫）→ `if False:`（不合契约被接受） | `test_fields_without_confidence_fail_the_contract` | **1 failed** |
| M8 | `if result.fields is None:`（无载荷守卫）→ `if False:`（`fields=None` 被降级成转人工） | `test_success_without_fields_payload_fails_the_contract` | **1 failed** |
| M9 | `if provider is None:`（本部署无 OCR 通道）→ `if provider is None and False:` | `test_missing_ocr_channel_fails_explicitly_with_4003` | **1 failed** |
| M10 | `if result.fields and not fields:` → `if False:`（全缺置信度被接受并落库） | `test_fields_without_confidence_fail_the_contract` | **1 failed** |

**阳性对照**（每个变异体都有）：变异前后**同一个用例**在同一份代码上的绿/红对照——
变异前 `9 passed`（§3 的 Step 4 输出）、变异后 1 failed；且每条断言的消息里都点名
它判的是哪条契约（例如 M4 那条会打印"Provider 拿到的是**原图**的键"）。
另有两处**用例内的**阳性对照（不走脚本变异）：

- `test_needs_manual_review_judgment_has_discriminating_power`：三格输入
  `(category_match, confidence) = (True, 0.5) / (True, 0.99) / (False, 0.99)`
  的**真值** `(True, False, True)` 由原实现当场算出（阳性对照），
  两个变异体分别给出 `(False, False, True)` 与 `(True, False, False)` ⇒ 各自**必红**。
  断言对象是**真源码里的同一个函数**（`inspect.getsource` + `exec`），
  并显式断言 `mutant is not _needs_manual_review`（防"变异没生效"）。
- `test_cpu_pool_is_built_once_and_shared_with_both_sides`：判据是 `main.py` 的 **AST**
  （`cpu_pool(...)` 恰好 1 次、无裸 `ThreadPoolExecutor(...)`、两个构造点各带
  `executor=` / `cpu_pool=`）；同用例把它自己在内存里把
  `cpu_pool(settings.concurrency_limit)` 换成 `ThreadPoolExecutor(max_workers=…)`，
  断言**同一份判据**必须报"裸构造器"——**必红**。
- `test_ocr_handler_guard_discriminates`：`assert_ocr_handlers` 喂 `[]` 与
  `["OCR","VISION_REVIEW"]` 各必红（判据本体与生产用例共用同一份函数）。

### 5.6 实现期被自证抓出的**真缺陷**（已修，值得单独记）

第一版的 R3 守卫写成 `if not fields and result.fields:`。它**看起来在守**，实际上
与下面的 R22 分支（`fields` 为空 ⇒ 落行 + 转人工）在**空元组**这一格语义重叠，
后写的分支把它遮住 ⇒ 那个 `raise` **不可达**。修的过程中我一度改成语义**更强**的
`is not None`，结果**把 R22 整个吞掉**（空元组被当成不合契约），
`test_empty_fields_are_success_…` 当场红。最终形态：

```python
if result.fields is None:          # 通道成功但没给载荷 ⇒ 不合契约（base.py 要求给 tuple）
    raise ChannelFailureError(...)
if result.fields and not fields:   # 给了字段但一条都没留下 ⇒ 全缺置信度 ⇒ 4003（R3）
    raise ChannelFailureError(...)
if not fields:                     # 空元组 ⇒ R22：落行 + needsManualReview=true + 建议重传
```

三条分支**两两互斥**，且每条都有一条用例 + 一个变异体（M7/M8/M6）钉住。
判据是第一版**不可达**这件事本身就是最好的证据：**没有自证就发现不了**。

## 6. 偏离与未做清单（含代价）

### 6.1 分级阈值取当前配置，不取当次快照（**已登记，需控制者裁定**）

- **偏离**：`_needs_manual_review` 用 `Settings.confidence_high/medium` 现读值，
  而不是 `ai_task.model_meta.thresholds` 的当次快照（`thresholds_snapshot_of` 是现成的读法）。
- **代价**：运营改阈值会影响"历史任务**若现在重算**"的判定。M1 **不可观测**：
  `needs_manual_review` 是**布尔**，而 `HIGH`/`MEDIUM` 之间怎么切都不改变它
  （只有 `LOW`/`None` 才置位），故两种实现今天给出**逐字相同**的库内容。
- **必须改的时点**：Task 7「分级随输出返回」一旦要落库**档位**，必须改读当次快照，
  否则历史任务的分级会随配置漂移（那正是 `spec.md:128` 要防的）。
- **为什么现在不改**：读完快照还要处理"快照缺失"（`thresholds_snapshot_of` 返回 `None`
  时按 `er.md:40` 兜底转人工），那是 Task 7 的判定面；现在做会造出一个没有判据的降级分支。

### 6.2 M1 的组合根图像源是空的（**上一条的镜像**）

- `main.py` 装的是 `InMemoryImageSource()`（空注册表）与 `InProcessImageSink()`：
  M1 没有 OSS 取图。**后果**：`provider=mock` 的部署里真实提交的任务会在
  `source.fetch` 一步以 `4003`（`reason=image-source-missing`）失败。
- **为什么这么写**：`OcrTaskHandler` 的 `source` 是**必填**构造参数（工单 §Interfaces
  的签名），组合根必须给一个；真实 OSS 实现不存在，凭空造一个"从 OSS 取图"的桩
  反而是把未接入说成已接入。故用 desensitize 模块里**已有的 M1 替身**并在装配处逐字登记。
- **端到端判据不受影响**：处理器用例自己登记图像、并用同一个源实例构造处理器。
  默认段与集成段因此全绿，而"部署起来真的能跑通一张图"在 M1 **未成立**。

### 6.3 其他偏离（都不改语义）

| 偏离 | 理由 / 代价 |
|---|---|
| 两处数据库访问经 `run_in_threadpool` | 工单的九步流程没写这一层；但 `design.md:200-206` 把 MySQL 访问定在**线程池**，而 `handle` 是 `async`——直接在事件循环里做同步 SQL 会卡住同一实例上所有任务的受理与轮询（"并发数不高但 P95 爆表"）。与 `api/ocr.py::_submit_in_session` 同一条口径，**没有引入新池**（用 starlette/anyio 工作线程）。 |
| 行不在（`get_by_id` 返回 `None`）抛 `NotFoundError(3006)`，载荷残缺抛 `ParamError(1002)` | 工单把两者都写成"取不到 ⇒ 1002"。两者处置动作不同（"这一行没了"vs"载荷与受理契约不一致"），`core/errors.py` 里各自有明确定义的对象语义。**载荷残缺**那一档逐字按工单走 1002。 |
| `fields is None`（成功但没给载荷）⇒ `4003` | `provider/base.py` 要求"成功给 `tuple[OcrField, ...]`、失败抛异常"。降级成"转人工"会让"通道没按契约实现"永远不可见。代价：契约上不可达（Mock 不会这么返回），故这条判据靠一个专用替身钉住（M8）。 |
| `timeout_s()` 取两段上界的 `max` 而不是和 | 两段**串行**、各自有配置上界；相加等于"两段都恰好耗尽"，会让任务级超时比真实护栏之和还宽 ⇒ 最外层护栏失效。**未与设计文档核对过具体数字**（文档没有任务级超时数值，见 §7.1）。 |
| `conftest.py` 的 `_SandboxSessionFactory` 新增 `dispose()` | 组合根关停期对"自己装配的那个对象"调 `dispose()`（`main.py:278`）。沙盒替身原先没有它 ⇒ 每个用 `api_client` 的用例都会在关停期 `AttributeError`（实测：`t3-1` 之前的第一次全量跑）。实现为空，引擎的生命周期仍归 `sandbox_engine` 夹具（谁创建谁释放）。 |
| `core/task_runner.py` 的三处注释改写（10+/7-） | 原文写"M1 的现实是 `handlers` 为空 mapping / `service/ocr_service.py` 仍是空壳"。本任务之后那是**过期的**，而本组两条纪律就是"注释 MUST NOT 过期"。只改叙述，一行代码没动。 |
| `tests/conftest.py` 新增 `spy_provider` 夹具 + `RunnerHarness` + 记录版执行器 | 工单 §Step 3 要求的口子。替身是**包住真 Mock**（`select_providers` 选出来的那个），不是另写一份通道实现。`handler_runner` 夹具用 `runner._handlers["OCR"] = …` 这一处**私有赋值**：处理器必须拿到"执行器自己建的那个池"，而 `TaskRunner` 没有构造后注册处理器的公开方法（生产上不需要），给它加一个只为测试存在的入口是工单明禁的。 |

### 6.4 未做（明确不做）

- **不碰 `docs/superpowers/**`**：`tasks.md` 5.3 的勾选、台账、工单都不动（本组已有两次事故）。
- **不写 `MANUAL_REVIEW`**：`needs_manual_review` 是 `ocr_result` 的**列**，
  任务状态仍由执行器写 `SUCCEEDED`/`FAILED`/`REQUEUE`；
  `tests/structural/test_no_manual_review_writes.py` 全绿。
- **不在处理器里写中间进度**（`progress`）：终态写回是执行器的职责。
- **不给生产类加任何"测试专用"入口**（工单 §Step 3 逐字）。
- **不新增依赖**、不 push、不切分支、不 `--amend`、不 `git add -A`。

## 7. 风险 / 担忧

1. **`timeout_s()` 的数字没有被任何判据钉住**。它取 `max(ai_call_timeout_s,
   desensitize_timeout_s)` = 5.0s（默认值）。有没有用例断言"它随配置变"？
   没有。`test_task_runner.py` 只断言执行器**读** `handler.timeout_s()` 而不是策略里的值，
   不断言这个具体数字是否合适。**风险**：真实部署里 5.0s 对"一次脱敏 + 一次通道调用"
   可能偏紧（两段各有 3.0s / 5.0s 上界，串行最坏可能超过 5.0s ⇒ 任务级超时先于通道
   超时触发，表现为 `5002` 而不是通道自己的 `4003`）。修法要么改成求和、
   要么给任务级超时一个独立配置项——**都需要控制者定**（我没有设计文档依据）。
2. **`needs_manual_review` 在 M1 恒为 `True`**（Q2-A 的后果）。这不是缺陷，
   但它意味着"置信度分级"这条链路在 M1 的**端到端可观测效果为零**：
   一个把 `_needs_manual_review` 整个删掉、只写 `needs_manual_review=True` 的实现
   能让现有端到端判据全绿（`test_low_confidence_…` 与 `test_output_carries_…` 都只断言 `True`）。
   真正有判别力的是函数级自证（§5）。**建议**：Task 7 把档位落库后，
   再补一条"档位-布尔一致性"的端到端判据。
3. **`conftest.py` 的 `handler_runner` 用了一次私有赋值**（`runner._handlers`）。
   它是夹具而非生产代码，且注释写明了理由；但"测试碰私有成员"这件事本身是
   `SLF001` 那种规则的常见动机，若将来 ruff 开启该规则，这里会红（届时请按注释里的
   理由决定是豁免还是给 `TaskRunner` 加公开方法）。
4. **`spy_provider` 的 `calls` 只在夹具里记录**，"Provider 未被调用"这条红线判据
   因此依赖"处理器用的就是夹具包住的那个实例"。`handler_runner` 夹具通过构造器把
   同一个实例注入处理器，方向是对的，但**如果将来有人把处理器改成自己 new 一个通道**，
   这条判据会变红（这是期望的行为）——记下以免被当成误报。
5. **M2 的预埋没有被本任务验证**：`OcrTaskHandler` 只处理 `OCR`；
   `VISION_REVIEW` / `KITCHEN_ANOMALY` / `RISK_PREDICT` 仍是"已登记但无处理器"，
   领到它们的任务会 `5000`（`HandlerNotResolvedError`）。这是 M1 的既有事实，
   本任务只是把注释里的"M1 空 mapping"改成了"预留类型仍属这一档"。

---

# §10 修复轮 1 报告（独立评审 → `fix(aicore)` `0a0d8f3`）

**状态：DONE_WITH_CONCERNS**。四条 Important（F5 / F1-R26 / F2-R25 / F3-R27）与 F4 全部落地并各有
**会红的判据 + 退化变异**；默认段与三条静态门禁全绿。**唯一未完成的门禁是集成段全量**，
原因是**外部依赖不可达**（本机 MySQL 服务 `Stopped`、Redis `127.0.0.1:6379` 拒绝连接），
与本次改动无关——证据见 §10.5。故不写 `DONE`。

## 10.1 提交与改动文件

| 项 | 值 |
|---|---|
| SHA | `0a0d8f3` |
| subject | `fix(aicore): OCR 修复轮 1 收口四条判据并落地 R25~R27（脱敏超时⇒4003、任务级超时独立定档）` |
| 起点 | `60027b0`（评审入库提交） |
| 行数 | `10 files changed, 1339 insertions(+), 121 deletions(-)` |

`git --no-pager diff --cached --numstat`（提交前原文，未引 `--stat` 的图形列）：

```
7	0	services/aicore/.env.example
17	0	services/aicore/src/aicore/core/config.py
20	4	services/aicore/src/aicore/main.py
169	45	services/aicore/src/aicore/service/ocr_service.py
53	16	services/aicore/src/aicore/service/task/registry.py
837	43	services/aicore/tests/api/test_ocr_pipeline.py
8	1	services/aicore/tests/conftest.py
127	0	services/aicore/tests/integration/test_main_assembly.py
41	0	services/aicore/tests/unit/test_config.py
60	12	services/aicore/tests/unit/test_task_registry.py
```

**文件清单全部在本任务权限内**；**没有** `docs/superpowers/**`（本报告文件本身**未提交**，
按上一轮惯例由控制者随台账/证据一并归档——见 §10.7）。

提交门（`.githooks` 在本沙箱物理不可执行 ⇒ `--no-verify` + 逐项等价复核）：

- `git diff --cached --name-only` 逐条复核 = 上面 10 条，**无** `docs/superpowers/**`、**无**真实 `.env`；
- `git diff --cached --check` → **exit 0**（行尾空白 0、文件末多余空行 0），随后 `if ($LASTEXITCODE -ne 0) { throw }` 硬门已过；
- 冲突标记（`^<<<<<<< `/`^>>>>>>> `/`^=======$`）在**新增行**里 → 0 命中；
- 暂存文件体积 → 最大 82,784 字节（`test_ocr_pipeline.py`），全部 < 1MB；
- 私钥 / 凭据模式（`BEGIN … PRIVATE KEY` / `AKIA…` / `api_key="…"` / `password="…"` / `secret="…"`）
  在新增行里 → 0 命中；
- Conventional Commits：`fix(aicore): …`（修复轮用 `fix`，与上一轮的 `feat` 区分）。

## 10.2 逐条 Important 的处置（怎么修的 / 判红证据）

**总口径**：每条口径都抽出一个**模块级判据本体函数**，生产用例与判别力自证**共用同一份**
（复制一份断言会各自漂移）；变异全部是**内存变异**（`inspect.getsource` 真源码 → `str.replace`
→ `compile`/`exec` 进一个共享命名空间），**文件从不被写**，工作树里没有留下任何变异体。

### F5（脱敏超时 ⇒ `4003`，R2 的后半句）

- **改法**：`ocr_service.py::_desensitize` 把那次 await 包进
  `asyncio.wait_for(..., timeout=float(self._settings.desensitize_timeout_s))`；
  `except TimeoutError` ⇒ 记一条带 `extra={"reason": "desensitize-timeout"}` 的 ERROR（R14 的成因可分辨），
  再抛 `ChannelFailureError(reason="desensitize-timeout")`（`4003`）。
  `desensitize` 自己的失败**仍然不 catch**（reason 不被洗掉）。
- **判据本体**：`_assert_desensitize_timeout_is_4003(failure, provider_calls)` —— 三条断言：
  ① 未外发（`D4/R-03`）；② 抛了 `AiCoreError`；③ `code == 4003` **且** `reason == "desensitize-timeout"`。
- **正判据**：`test_desensitize_timeout_becomes_4003_with_reason`。用**有界阻塞检测器**
  （`_HangingDetector`：`threading.Event.wait(timeout=0.3)`，非 sleep）模拟"卡住的 CPU 活"，
  注入 `desensitize_timeout_s = 0.05`，真处理器在 0.05s 到点后必须放弃等待。
- **判红证据（实测原文）**：退化变异把真源码的 `timeout=bound_s` 换成 `timeout=None`
  ⇒ 变异体等到阻塞检测器自己放开（0.3s）后**跑通全链路并调用了 Provider**，判据在第一条上红：
  `AssertionError: 脱敏超时却调用了 Provider([{'image_key': 'desensitized/task_2026074379179c1f2d4c949f1b6', …}])——违反 D4/R-03：未完成脱敏的图像 MUST NOT 外发`
  （本次开发期的原始输出，`D:\progrom\logs\t3r1-c.txt`）。该变异已固化为常驻用例
  `test_desensitize_timeout_criterion_discriminates`（`pytest.raises(..., match=r"脱敏超时却调用了 Provider|没有抛出任何")`）。
- **边界如实登记**（写进了实现 docstring、`desensitize.py` 的镜像位置与测试 docstring）：
  **`asyncio.wait_for` 取消的只是"等待"，停不下已经在池线程上跑的 `desensitize`**（Python 无法安全
  强杀线程）⇒ MUST NOT 谎称"超时后计算已停止"；不产生无界堆积的理由是 **CPU 池有界**
  （`cpu_pool(max_workers=concurrency_limit)`），最坏情况是并发额度被卡住的脱敏暂时占着。

### F1 + R26（任务级超时独立定档 + 有出处的约束）

- **改法**：新增 `Settings.ocr_task_timeout_s: float = Field(default=90.0, gt=0)`（docstring 引 R26）；
  `OcrTaskHandler.timeout_s()` 改为**只读它**；`.env.example` 与 `test_config.py::EXPECTED_FIELDS`
  同步（`test_env_example_matches_field_names_one_to_one` 强制一一对应）。
- **收口 `registry.py:53`**：模块 docstring 的「超时口径」整节改写为
  「已实现类型独立定档、预留位仍在借用」；新增 `_TIMEOUT_FIELD_BY_TYPE = {"OCR": "ocr_task_timeout_s"}`
  与 `_OCR_TASK_TIMEOUT_S`（从字段元数据读默认，不写第二处数字）；`_resolve_timeout_s(task_type, settings)`
  按类型取字段，`get_policy` 传类型；`REGISTRY["OCR"].timeout_s` 换成独立快照值。
  那条逐字写着"实现执行器时若发现借用值不合适，需要回来改这里"的**登记到此收口**。
- **有出处的判据**（`不抄数字`）：`_worst_case_channel_budget_s(settings)` 用
  `guard_config_from(settings)` **现算** `(max_retries+1) × timeout_s + Σ base·factor^(n-1)`
  （退避基数/公比从 `GuardConfig` 的字段默认值读，因为平台文档把它们定档、不在 `Settings` 里）；
  `_assert_task_timeout_covers_channel_budget` 断言 `timeout_s() > 预算 + desensitize_timeout_s`。
- **正判据**：`test_task_level_timeout_covers_the_worst_case_channel_budget`（默认 90.0 > 64.0），
  并断言"换 `ocr_task_timeout_s` 之后 `timeout_s()` 立刻跟着变"（现读、非冻结）。
  另加：`test_config.py::test_ocr_task_timeout_setting_is_registered_and_positive`
  （默认 90.0 有出处 + `gt=0` 的**行为**判据）与
  `test_task_registry.py::test_every_implemented_type_has_its_own_task_timeout_field`
  （字段表键集合**恰好**等于 `implemented=True` 的类型，`getattr` 字段名存在性也钉住）。
- **判红证据**：退化变异把 `return float(self._settings.ocr_task_timeout_s)` 换回旧的
  `max(ai_call_timeout_s, desensitize_timeout_s)` ⇒ `test_task_level_timeout_criterion_discriminates`
  先断言变异体确实等于借用值（5.0），再断言**同一份判据**抛
  `AssertionError: 任务级超时 5.0s 不大于「通道最坏预算 61.0s + 脱敏上界 3.0s = 64.0s」…`。
  另：`test_timeout_s_is_read_live_from_settings_not_a_frozen_constant` 已按新口径改写
  （OCR 取 `ocr_task_timeout_s`、三个预留位仍借用 `ai_call_timeout_s`，两者都现读）。

### F2 + R25（分级阈值读**当次快照**）

- **改法**：`_load_payload` 在读到 `row` 时一并 `thresholds_snapshot_of(row.model_meta)` 带出
  （返回三元组）；`_needs_manual_review(fields, *, category_match, thresholds)` 改吃快照；
  新增 `_snapshot_thresholds`（缺失/残缺一律 `None`，**MUST NOT 回落当前配置**）；
  快照缺失 ⇒ 记 WARNING + **转人工兜底**（`er.md:40`）。模块 docstring 的「已知边界」第二条
  从"阈值取当前配置（偏离）"改写为"取当次快照"，并**如实登记 M1 的可观测性边界**。
- **判据（三条，各有变异体）**：
  1. `test_manual_review_follows_the_task_snapshot_not_current_settings`：同一份输入 +
     两套快照（`confidence_thresholds(0.4/0.3)` vs `(0.9/0.7)`）⇒ **结论不同**（`False` / `True`），
     判据本体 `_assert_snapshot_drives_the_verdict`。变异"忽略快照、改读 `get_settings()`"
     ⇒ 两套快照给出**同一个**结论 ⇒ 必红。
  2. `test_missing_thresholds_snapshot_turns_into_manual_review_with_a_warning`：`thresholds=None`
     ⇒ 转人工 **且** `caplog` 抓到 `aicore.service.ocr_service` 的「阈值快照缺失」WARNING。
     变异"缺失时静默回落当前配置"（真值 0.99 会被判成 HIGH）⇒ 判据抛
     `AssertionError: 快照缺失时没有转人工…` ⇒ 必红。
  3. `test_handler_carries_the_frozen_snapshot_into_the_judgment`：**受理用阈值 A**（现场 `Settings`）、
     处理器拿**阈值 B**（`model_copy`），`_load_payload` 交出的必须仍是 **A**（判据
     `_assert_loaded_frozen_snapshot`）。变异把 `thresholds_snapshot_of(row.model_meta)` 换成
     当前 `Settings` 的两个值 ⇒ 交出 B ⇒ 必红。
- **M1 的可观测性边界（如实登记，写进模块 docstring 与两条用例 docstring）**：M1 拿不到申报类目
  ⇒ `category_match` 恒 `False` ⇒ `needs_manual_review` **恒为真**，故"换阈值是否改变落库结论"
  在**端到端链路上观察不到**。故判据分成"函数级因果（①）"+"缺失分支（②）"+"来源级（③）"，
  **MUST NOT** 被读成"端到端也能分辨阈值 A/B"。

### F3 + R27（空图像源的 WARNING + 把误导的 INFO 改准）

- **改法**：`main.py` 装配 `InMemoryImageSource()` 之后记一条 `_logger.warning`，逐字说明
  "图像源是进程内替身、真实对象存储未接入 ⇒ 此刻 OCR 链路必然在取图处失败（4003、
  `reason=image-source-missing`）"；启动 INFO 增加 `图像源=%s`，取值为
  `"InMemoryImageSource（进程内替身、注册表为空：真实提交会在取图处 4003）"`。
- **判据**：`_assert_image_source_is_flagged`（**级别必须是 WARNING** + **独有子串**
  `"真实对象存储未接入"`——刻意不共用"进程内替身"，因为改准后的 INFO 里也有它，共用等于没有判据）
  与 `_assert_info_names_the_image_source`（INFO 必须同时含 `图像源=` 与 `进程内替身`）。
- **判红证据**：变异把那次调用的 `_logger.warning` 降级成 `_logger.info`（消息逐字不变）
  ⇒ `test_image_source_warning_criterion_discriminates` 先断言"那条记录确实存在、级别是 INFO"
  （排除"什么都没跑到"），再断言判据抛 `AssertionError: …没有任何 WARNING…`。
- 这两条判据落在 `tests/integration/test_main_assembly.py`（`env != "test"` 分支只在集成段跑得到），
  该文件**不需要任何外部依赖**（其 docstring 已逐字说明），实跑见 §10.5。

### F4（池归属的**真判据**）

- **为什么上一版是恒真**：`handler_pool.received == [handler_runner.inner.executor]` 两侧都是
  **测试夹具自己传的实参**；评审者用内存变异（脱敏改走 starlette 默认线程池）实测仍 9 passed。
- **改法**：删掉 `_PoolLedger` / `handler_pool` / 那条断言；新增 `_CpuThreadProbe`
  （`_ThreadRecordingDetector` + `_ThreadRecordingSink`，都是**包住真替身**的记录代理），
  在 `detector.detect()` / `sink.store()` 里记录 `threading.current_thread().name`；
  判据本体 `_assert_runs_on_cpu_pool(detector_names, sink_names)` 断言
  **观测非空**（否则"全部带前缀"在空列表上恒真）+ **每个名字都带 `CPU_THREAD_PREFIX`**
  （前缀取自**建池工厂** `core/task_runner.py`，不是被测模块的常量）。主判据用例用它替换旧断言。
- **判红证据**：`test_pool_attribution_criterion_discriminates` 三段：① 前提自证
  （真 `cpu_pool(1)` 跑出来的线程名确实带前缀）；② 阴性对照（判据对 `"MainThread"` 必红）；
  ③ 退化变异（真源码里 `run_cpu_bound(...)` → `run_in_threadpool(...)`、并去掉
  `executor=self._cpu_pool,`）⇒ 变异体那一轮确实跑完脱敏，判据仍必红。
- **顺带清掉的孤儿**（由本轮改动直接产生，不是顺手修 Minor）：`test_ocr_pipeline.py` 里失去用途的
  `sink` 夹具删除；`conftest.py::RunnerHarness.inner` 的 docstring 改为如实叙述
  （它不再被用例用于断言池归属，池归属改由线程名判）。

## 10.3 覆盖测试（新增 13 条默认段 + 2 条集成段）

| 文件 | 变化 | 内容 |
|---|---|---|
| `tests/api/test_ocr_pipeline.py` | 9 → **17** 条 | F4 正判据（并入主链路用例）+ 5 条变异自证（F4 / F5 / F1 / F2×2）+ 3 条 F5/F1/F2 正判据 + F2 来源判据 |
| `tests/unit/test_config.py` | +4 | `ocr_task_timeout_s` 的默认值/可覆盖/`gt=0` 行为判据 + `INVALID_BOUNDS`×2 + `VALID_BOUNDS`×1 |
| `tests/unit/test_task_registry.py` | +1（另改 2 条） | 新增"已实现类型必须各有独立超时字段"；两条借用值判据按新口径改写 |
| `tests/integration/test_main_assembly.py` | 9 → **11** 条 | R27 正判据 + R27 变异自证 |

**默认段计数对账**：基线 `1422 passed / 13 skipped / 62 deselected` → 现
`1435 / 13 / 64`，净增 **+13 passed、+2 deselected**（`+8` 来自 `test_ocr_pipeline.py`、
`+4` 来自 `test_config.py`、`+1` 来自 `test_task_registry.py`；`+2 deselected` = 集成段新增的两条）。
**一条测试都没有被改松**：`test_needs_manual_review_judgment_has_discriminating_power` 的
三格真值与两个变异体逐字保留（只把第三个实参 `settings=` 换成同一现场配置构成的 `thresholds=`）。

## 10.4 实际命令与原始输出（串行、每条带 `timeoutMs ≤ 180000`）

工作目录 `D:\progrom\.worktrees\aicore-architecture\services\aicore`，`$py = .\.venv\Scripts\python.exe`，
长输出先落 `D:\progrom\logs\*.txt`（仓库外）再读；没有用 `Select-Object` 把管道做成黑盒。

```
1) & $py -m pytest -o addopts="" -m "not integration"
   ==== 1435 passed, 13 skipped, 64 deselected, 1 warning in 64.94s (0:01:04) ====   （t3r1-gate-default-FINAL.txt）

2) & $py -m ruff check .
   All checks passed!                                                                （终态复跑，exit 0）

3) & $py -m mypy --strict src
   Success: no issues found in 62 source files                                       （t3r1-gate-mypy.txt）

4) & .\.venv\Scripts\lint-imports.exe
   api 层不得直接依赖 repository / provider KEPT
   service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
   repository / provider / port 不得反向依赖 service KEPT
   core 不得依赖任何业务层 KEPT
   Contracts: 4 kept, 0 broken.                                                      （t3r1-gate-lintimports.txt）

5) & $py -m pytest tests/integration/test_main_assembly.py -o addopts="" -m integration
   ============================= 11 passed in 2.25s ==============================   （t3r1-it-assembly-FINAL.txt）
```

定向复跑（开发期，用于定位红因）：

```
tests/api/test_ocr_pipeline.py .................  [100%]     17 passed in 1.39s        （t3r1-d.txt）
tests/unit/test_task_registry.py + tests/unit/test_config.py   131 passed in 1.07s     （t3r1-e.txt）
```

## 10.5 ⚠️ 集成段全量**未能完成**：外部依赖不可达（环境阻断，非本次改动）

命令与原始输出（`D:\progrom\logs\t3r1-gate-integration.txt`，180s 超时被杀）：

```
collected 1512 items / 1448 deselected / 64 selected
tests\integration\test_failure_codes_mysql.py Esss                       [  6%]
tests\integration\test_lease_redis.py sssssssF.....FFF                   [ 31%]
tests\integration\test_main_assembly.py ...........                      [ 48%]
tests\integration\test_runner_redis.py ssssss.s                          [ 60%]
tests\integration\test_submit_mysql.py ssss.                             [ 68%]
tests\repository\test_apply_ddl_mysql.py ssss.                           [ 76%]
[timed out after 180000ms]  [exit code: 1]
```

单独复跑失败文件，拿到失败原文（`t3r1-it-lease.txt`）：

```
E  redis.exceptions.ConnectionError: Error 22 connecting to 127.0.0.1:6379. 远程计算机拒绝网络连接。
============= 4 failed, 5 passed, 7 skipped in 120.64s (0:02:00) =============
```

环境事实（独立探针，与代码无关）：

```
port 6379 reachable=False
port 3306 reachable=False
Get-Service | ? Name -match 'mysql|redis|docker'  →  MySQL   Stopped      （无 redis 服务）
& $py -m pytest tests/integration/test_failure_codes_mysql.py tests/repository/test_apply_ddl_mysql.py -m integration
   → 1 passed, 8 skipped in 18.27s                                            （t3r1-it-mysql.txt）
```

**结论与边界（MUST NOT 被读成"集成段验过了"）**：

- 失败/卡住的**全部**是 MySQL / Redis 依赖用例：原文是 **TCP 连接被拒**（`Error 22 … 拒绝网络连接`），
  本机 **MySQL 服务处于 `Stopped`**、6379 无监听；**本次改动一行都没有碰** Redis / MySQL / 仓储 / 迁移路径；
- 集成段里**我改动到的那一个文件不需要任何外部依赖**（其 docstring 逐字说明"N6 的修复"），
  实跑 **11 passed**（基线 9 + 本轮 R27 的两条）；
- 与基线 `62 passed` 的差异**无法在本环境核对**，需在 MySQL/Redis 恢复后由控制者复跑
  （★ 这是本报告最需要复审的一处：我**没有**任何"集成段全绿"的证据）。

## 10.6 偏离 / 未做清单

| # | 项 | 处置与理由 |
|---|---|---|
| 1 | **配置层未加跨字段校验**（`ocr_task_timeout_s > 通道最坏预算 + desensitize_timeout_s`） | R26 要的是"**判据**"（我已落成默认段判据）。做成启动期校验会**新增一条拒绝启动路径**（改部署行为），且预算随 `ai_call_timeout_s`/`provider_max_retries` 变化，误伤的部署会起不来——那是控制者的定档决定，本轮不擅自加。代价：一个把 `ai_call_timeout_s` 配到 20s 的部署仍可能让任务级超时先响；判据会在 CI 用**默认值**时红，但运行时不会拦。 |
| 2 | 评审 §8 建议的"**行为级**：注入恒超时假通道 + 假 `StepClock`，断言 `4003` 不被 `5002` 改写" | **未做**。控制者 §3 对 F1 只要求"有出处的判据"（预算现算 + 变异）。做它需要把假时钟注入三个通道实现，属另一处改动面；登记为未做，避免把"这一轮"撑成两个任务。 |
| 3 | 8 条 Minor（F7 `last_error_code`/`_CodeRecordingRunner` 死代码、F8 `_make_rig` 第二个池、F9 沙盒 `dispose()` 不可达、F10~F14） | **一条未动**（SDD 缓期）。特别说明：`_make_rig` 里 `cpu_pool(max_workers=1)` 这个悬空池仍在（F8），我只保证**本轮新写的** `standalone_pool` 夹具"谁创建谁释放"。 |
| 4 | F6 的两处过期注释（`tests/integration/test_failure_codes_mysql.py:369`、`tests/api/test_ocr_submit.py:600-601`） | 控制者已裁定 F6 **追认、不用动**，故仍过期。**登记在此**：本任务之后那两句"`handlers={}` / `ocr_service` 是空壳"依旧是假陈述。 |
| 5 | 快照**残缺**（有 `thresholds` 键但缺 `high`/`medium`） | 新写的 `_snapshot_thresholds` 把它与"完全缺失"**同一档**处置（`None` ⇒ 转人工 + WARNING）。这是我定的一处口径（`thresholds_snapshot_of` 只保证"整个键缺失返回 `None`"，不含键完整性校验）；`MUST NOT` 静默回落当前配置的方向与 R25 一致，但"残缺"这一格的判定面比 R25 字面更宽，**如实登记**。 |
| 6 | 本报告文件 | **未提交**（`docs/superpowers/**` 按纪律不碰；上一轮的惯例也是由控制者随台账/证据归档，见 `f49654b`）。工作树在 `0a0d8f3` 之后只有这一处未提交改动。 |

## 10.7 担忧（给控制者）

1. **集成段全量没有证据**（§10.5）：MySQL 服务 `Stopped`、Redis 不可达。请在他们恢复后复跑
   `-m integration` 与我的 2 处集成段改动一起核对（预期 64 passed）。
2. **F5 的诚实边界**：超时**不**停线程。若运维看到"脱敏超时"告警后并发额度仍被占着，
   那不是 bug 而是本文档登记过的物理事实（池有界，不堆积）。
3. **F2 的端到端仍不可观测**：M1 `needs_manual_review` 恒真。Task 7 落库**档位**时，
   请把"档位↔布尔一致性"的端到端判据补上（本轮已把"读当次快照"的来源判据钉住，
   但"改阈值会改结论"在端到端层面仍要等 Task 7 才有意义）。
4. **R26 的判据在默认值下成立，但运行时无护栏**（§10.6-1）：若控制者要"启动期就拒绝不自洽的配置"，
   那需要一条新的跨字段规则 + 一条拒绝启动的判据，属下一轮的活。
