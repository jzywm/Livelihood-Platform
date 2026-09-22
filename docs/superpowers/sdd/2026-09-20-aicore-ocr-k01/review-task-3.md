# 独立评审：Task 3（OCR 编排处理器 + 组合根接线）`943d9a8..cc6eb74`

- 被评对象：`cc6eb74`（父 `943d9a8`），7 files / +1923 / −47
- 评审输入：`task-3-brief.md`（工单）、`task-3-report.md`（实现者报告）、`review-943d9a8..cc6eb74.md`（评审包）、
  控制者台账 `progress.md:703-721`（R25~R27，落在 `f49654b`）
- 评审方式：**只读**。逐文件读 diff 与最终源码；独立复跑关键门禁；对判据判别力做**内存变异探针**（临时文件在
  `%TEMP%`，用完即删，工作树 `git status --porcelain` 评审前后均只有评审包那一条未跟踪文件）
- 环境：`services/aicore/.venv/Scripts/python.exe`、`$env:PYTHONUTF8=1`、PowerShell 5.1、每条命令带 `timeoutMs`

## 0. 结论

| 项 | 判定 |
|---|---|
| **Spec 合规** | **❌**。5.3 的功能面（fields/脱敏/落库/4003 分流）成立，但**绑定裁定 R2 的"超时 ⇒ 4003"这一半没有实现**（见 F5），且三条控制者裁定 R25/R26/R27 均未落地 |
| **任务质量** | **需修复**。Critical：0；Important：6（F1~F6）；Minor：8（F7~F14）。实现本身的正确性高于判据质量：**没有发现"写错了的代码"，发现的是"判据钉不住 + 一条裁定没实现 + 报告/证据对不齐"** |

## 1. 我独立实测到的（与报告数字对账）

| 命令 | 我实测 | 报告声称 | 结论 |
|---|---|---|---|
| `pytest tests/api/test_ocr_pipeline.py -o addopts="" -m "not integration"` | `9 passed in 1.98s` | 9 passed | ✅ 一致 |
| `pytest -o addopts="" -m "not integration"` | `1422 passed, 13 skipped, 62 deselected in 56.47s` | 1422 / 13 / 62 | ✅ 报告数字对 |
| `pytest tests/unit/test_task_runner.py` | `53 passed` | （未单列） | ✅ 既有执行器用例仍绿 |
| `pytest tests/api/test_confidence_grading.py` | `4 passed` | 删 1 补 9 | ✅ |
| `pytest tests/integration/test_main_assembly.py -m integration` | `9 passed` | 集成段 +2 | ✅（含两条新用例） |
| `pytest tests/structural` | `76 passed, 11 skipped` | 全绿 | ✅ |
| `ruff check .` | `All checks passed!` | 全绿 | ✅ |
| `lint-imports` | `Contracts: 4 kept, 0 broken` | 4 kept | ✅ |
| `pytest tests/unit/test_provider_mock.py tests/unit/test_ocr_match.py` | `87 passed` | — | ✅ 三类证照字段提取的既有判据仍绿 |
| `mypy --strict src` | **未复跑**（见 §6） | `Success: no issues found in 62 source files` | ⚠️ |
| `AST(943d9a8 版) == AST(cc6eb74 版)`（剥 docstring 后 `ast.dump`） | **`True`** | "一行代码没动" | ✅ 见 A |

## 2. 对照工单的合规性（Step 1~6 / 文件清单 / 验收句）

**结论：Step 1~6 全部有对应产物，无缺失；"多做"2 条（均已登记或工单自相矛盾）；验收句成立。**

- **Step 1（红用例）**：工单逐字给的两条用例都在（`test_ocr_pipeline.py:395`、`:458`），且从 4 条扩到 9 条。
  ⚠️ 第二条的断言形态改了：工单写 `handler_runner.last_error_code == "4003"`，实现改为读
  `_RecordingRunner.failure.code`（`test_ocr_pipeline.py:489-496`）。改动有正当理由（`TaskRunner.execute`
  的契约是"处理器失败**不重新抛出**"，薄包装拿不到码；`conftest.py:505-508` 自己写了这段理由），
  但**工单要求的口子 `last_error_code` 因此成了死代码**（F7）。
- **Step 2（红因 = ImportError）**：只有报告 §3 的自述（一次性历史动作，无法从 diff 复核；见 §6）。
- **Step 3（组合根接线）**：逐条符合——`cpu_pool(settings.concurrency_limit)` 恰好一次
  （`main.py:176`）且用现成工厂、同一个池同时注入 `TaskRunner(executor=…)`（`main.py:196`）与
  `OcrTaskHandler(cpu_pool=…)`（`main.py:183`）、`handlers={"OCR": ocr_handler}`（`main.py:193`）、
  关停由组合根 `cpu_executor.shutdown(wait=False)`（`main.py:275`，写在 `runner.stop()` 之后）。**没有**为测试给
  生产类加"可替换引擎"入口（`ocr_service.py:117-119` 与 `main.py` 的装配都是产线形状）。
- **Step 4（两处会自己过期的判据）**：见 G，✅。
- **Step 5（三源/分层门禁）**：✅（实测见 §1；service 只 import `provider.base` 的 `OcrProvider`，
  `ocr_service.py:70`，契约 2 的放行边真的被用上）。
- **Step 6（commit）**：单提交、subject 与工单逐字一致。
- **文件清单对账**：工单 4 条 → 实际 7 条。**多做 2 条**：`core/task_runner.py`（工单外，A 项）、
  `tests/api/test_confidence_grading.py`（Step 4 正文要求改，但**工单的文件清单与 Step 6 的 `git add` 都漏了它**，
  属工单不自洽，见 §5-①）。`tests/integration/test_main_assembly.py` 同理（Step 4 要求、文件清单漏列）。**无缺失**。
- **验收句"输出值已脱敏"**：✅ 有真判据——`test_ocr_pipeline.py:442-452` 断言通道拿到的是
  `SINK_KEY_PREFIX+taskId`（不是原图键）**且**落点字节 ≠ 原图字节；M4 变异（把 `desensitized_key` 换回 `image_key`）实测必红。
- **验收句"三类证照（营业执照/许可证/检测报告）字段提取用例通过"**：由既有用例覆盖且仍绿
  （`test_provider_mock.py:285-290` 三类字段名、`test_ocr_match.py:444-460` 三类走真 Mock 通道，我实跑 87 passed）。
  ⚠️ **处理器这一层只跑了 `BUSINESS_LICENSE`**（工单没要求，记为覆盖矩阵缺口，Minor，不单独立 finding）。

## 3. 四个重点判定项

### A（工单外改动 `core/task_runner.py` +10/−7）：**Important（按您给定的规则；实质是零风险的记账项）**

① **功能上非必要**：5.3 不改它也能达成——三处改动全在 docstring/注释里（`task_runner.py:91-104` 模块 docstring、
`:279-284` `HandlerNotResolvedError`、`:1042-1054` `_unresolved_handler_error`），一行代码都没动。
② **行为零变化（已证）**：我用脚本对 `943d9a8` 与 `cc6eb74` 两版该文件做"剥掉 docstring 后 `ast.dump` 比较"
→ `AST(no-docstrings)-IDENTICAL: True`。领取/心跳/写回/错误码/日志语义全部逐字不变（连字符串常量都相同）。
③ **既有执行器用例仍绿**：`tests/unit/test_task_runner.py` 我实跑 `53 passed`；默认段 1422 passed。另查了"读源码文本"的
用例（`test_task_runner.py:2670-2702` 扫 `timeout_s`）——新 docstring 不含会误触的文本，安全。
**处置建议**：按您的规则我判 Important，但**建议控制者"追认"而不是打回**：它改的是**本任务自己导致过期**的叙述
（原文断言"`handlers` 为空 mapping / `service/ocr_service.py` 仍是空壳"，本任务之后是假的），且报告 §6.3 已登记。
**但同一纪律没有被一致执行**（见 F6）：另有两处同源叙述现在已经过期且未改未登记。

### B（R25，`needs_manual_review` 读当前 `Settings` 而非当次快照）：**算违反 `spec.md:128` ⇒ Important**

**判定：违反，且"不可观测"不足以豁免。** 依据：
- `spec.md:128` 逐字：「系统 MUST 为每个 AI 任务记录判定依据，包含所用通道、供应商、模型版本、提示词版本与
  **当次置信度阈值快照**。血缘信息 MUST 可随任务查询返回，使「依据什么模型与阈值作出的判定」可追溯」；
  目的（`progress.md:706-707` 逐字）是"同一任务在任何时候复算都得到同一结论"。
- 快照**已经被正确冻结**（`api/ocr.py:276` 写 `model_meta.thresholds`，`test_confidence_grading.py:169` 的
  "提交 A → 改配置 → 提交 B → 回头读 A 仍是旧值"仍在守它），现成读法也在（`confidence.py:212`
  `thresholds_snapshot_of`）。**缺的正是执行期读回它**：`ocr_service.py:394-426` 的 `_needs_manual_review` 用
  `settings.confidence_high/medium` 现读值。
- **不可观测**这一事实成立（我确认）：`evaluate_match` 恒返回 `category_match=False`（`ocr_match.py:206-209`），
  而 `_needs_manual_review` 第一句就 `if not category_match: return True`（`ocr_service.py:418-419`）⇒
  **阈值那一段在 M1 的链路里根本不可达**，改阈值不会改变任何一行库内容。
- 但"今天看不见" ≠ "口径对"：这句代码是**公开展示的判定依据**（`ocr_service.py:415-416` 自己写了"已知偏离"），
  Task 7 要落库档位时它会立刻变成可观测的错误来源，而那时改动的上下文（R26 的新超时项、快照缺失处置）
  会一起挤进同一个修复轮——**越晚改越贵**。故判 **Important，修复轮改掉**，不建议"延到 Task 7"。
- **修复与本项判据建议**（与 R25 给的判据一致，我补上缺口的处置口径）：`_load_payload`（`ocr_service.py:261-306`）
  已经拿到 `row`，把 `thresholds_snapshot_of(row.model_meta)` 一并带出即可；**快照缺失时必须显式**——
  `thresholds_snapshot_of` 刻意不回落默认值（`confidence.py:212` 的 docstring），建议按 `er.md:40` 转人工
  （`needs_manual_review=True`）并记一条 WARNING，**MUST NOT** 静默回落当前配置。判据：
  ① 提交用阈值 A、执行期把 `Settings` 改成阈值 B，断言结论**跟 A 走**；② 变异"把读快照换回读 `settings`"必红。

### C（R26，任务级超时 `max(5.0, 3.0)`）：**会掩盖，判 Important（R26 的裁定我完全认同，且判据可另给）**

**判定：是，通道失败（`4003`）会被任务超时（`5002`）掩盖。**
- 链路事实：`ocr_service.py:145-157` 的 `timeout_s()` = `max(ai_call_timeout_s=5.0, desensitize_timeout_s=3.0)` = **5.0s**；
  执行器用它包住**整个 `handle`**（`task_runner.py:760-784`，超时即 `DependencyTimeoutError` = `5002`）。
- 通道事实：`guard.guarded_call` 对可重试失败（超时 / 429 / 5xx / transport）最多 **6 次尝试**、退避睡
  `[1,2,4,8,16]=31s`（`guard.py:328-382`，`config.py:372` `provider_max_retries=5`），每次尝试上界
  `min(声明值, ai_call_timeout_s)=5s`（`deepseek.py:208-214` 等三通道同款）⇒ **最坏 ≈ 61s**。
- 结论：**任何"会被重试"的通道失败都需要 ≥31s 才能吐出自己的码**，而任务级 5s 的护栏必然先响 ⇒ 运维只能看到
  `5002`，按 `error_code` 分组（`tasks.md` 4.11 的"分别计数"）会退化成"按快慢分组"而不是"按成因分组"，
  **4.11 的全部意义（二者可分辨）在真实部署里不成立**。唯一能在 5s 内看到 `4003` 的是**不可重试的 4xx**
  （`guard.py:364-369` 立即抛）——那是巧合，不是判据。
- **判据建议**（R26 已定修法：新增 `Settings.ocr_task_timeout_s: float = Field(default=90.0, gt=0)`、
  `timeout_s()` 读它、并收口 `registry.py:53` 那条"借用值不合适就回来改"的登记）：
  1. **有出处的约束（纯函数级）**：判据从 `Settings` **现算**通道最坏预算
     （`(provider_max_retries+1) * min(ai_call_timeout_s, …) + Σ backoff_base*factor**n + desensitize_timeout_s`），
     断言 `timeout_s() >` 该预算——**MUST NOT** 抄 `90.0`（期望值抄常量就是本组抓过的形态）；
  2. **行为级**：注入"每次尝试都超时"的假通道 + 假 `StepClock`（`guard.py:154` 的注入点，**不 sleep**），
     断言处理器把 `4003` 抛到执行器，而不是被 `5002` 改写；
  3. **变异**：把 `timeout_s()` 改回 `max(...)`，第 1、2 条必须红。
- 补充（R26 的修法**不覆盖**的一条）：把任务级超时放到 90s 之后，**脱敏卡死会变成"卡 90s 再 5002"**——
  R2 要的"脱敏超时 ⇒ 4003"仍然没有实现（F5），修 R26 时**必须同时修 F5**，否则掩盖问题只是从"通道"挪到"脱敏"。

### D（R27，组合根图像源为空）：**没有任何 WARNING ⇒ 静默不可接受 ⇒ Important**

- **判定：没有**。`main.py` 全文只有 4 处日志调用：`_logger.error`×3（`:61`、`:115`、`:264`）+ `_logger.info`×1（`:223`），
  **零 `warning`**。空源这件事只写在注释里（`main.py:170-176`）与报告 §6.2 里。
- 更糟的是现有 INFO 会误导：`main.py:223-232` 打 `provider=%s、ocr 通道=%s`，`provider=mock` 的部署下会打出
  "**ocr 通道=已装配**"——运维据此会认为 OCR 链路可用，而真实提交必然在 `source.fetch` 处 4003
  （`desensitize.py:241-247` → `reason=image-source-missing`），**这不是偶发故障而是 100% 的确定性失败**。
- 本案内还有先例：`core/config.py:623` 对"env=test + mock 通道"这种**部署形态事实**就是打 **WARNING**
  （我实跑测试时在 stderr 看到了它：「[告警：env-mock] …」）。同一条纪律（部署形态事实必须可观测）在这里没被应用。
- **修复**：在装配 `InMemoryImageSource()` 的那一行后记一条 `_logger.warning`，逐字说明"图像源是进程内替身、
  真实对象存储未接入 ⇒ 此刻 OCR 链路必在取图处 4003（reason=image-source-missing）"；并补判据（`caplog` 断言该
  WARNING 存在 + 变异"删掉这条 warning 必红"）。R27 已把这条定为要求，"静默"按 R27 **不接受**。

## 4. 其余必须查实的（E~I）

### E（有没有第三条"恒真假绿"）：**有 ⇒ Important（F4）**

- **第三条恒真假绿 = 池归属判据**：`test_ocr_pipeline.py:202-216`（`_PoolLedger`）、`:232-239`（`build_handler`）、
  `:434-441`（断言）＋`conftest.py:635`。`handler_pool.received` 记录的是**测试自己的夹具**传进去的实参，
  而那个实参**就是** `runner.executor`（`conftest.py:635`）⇒ `assert handler_pool.received == [handler_runner.inner.executor]`
  是"测试自证"，**与生产代码无关，恒真**（生产侧唯一被覆盖的是"测试自己的 `_make_handler` 把 `pool` 转发给构造器"）。
- **我当场做的内存变异（不是推断）**：`%TEMP%` 里放一个 pytest 插件，在 `pytest_configure` 里把
  `OcrTaskHandler._desensitize` 换成 **`starlette.concurrency.run_in_threadpool`**（即：脱敏**不再**跑在注入的
  `cpu_pool` 上，NFR/工单 §Step 3 明令禁止的形态）：
  ```
  MUTANT-ACTIVE: desensitize now runs on starlette default threadpool
  tests\api\test_ocr_pipeline.py .........
  ============================== 9 passed in 0.76s ==============================
  ```
  ⇒ **NFR"CPU 活经 `run_cpu_bound` + `cpu_pool`"在本任务没有任何判据钉住**，而 `test_ocr_pipeline.py:205-206` 的
  docstring 声称"让『脱敏跑在执行器的池里』成为**可断言的事实**"（overclaim）。探针文件已删（`PROBE-DELETED: True`），
  工作树无改动。
- **实现本身是对的**（我读码确认 `ocr_service.py:319-328` 确实 `run_cpu_bound(..., executor=self._cpu_pool)`），
  缺陷在**判据**：建议让 `detector`/`sink` 在执行时记录 `threading.current_thread().name`，断言它带
  `CPU_THREAD_PREFIX`（`task_runner.py:207`/`:1358`）——那才是"跑在哪个池里"的直接证据；或对注入的 `Executor`
  用 submit 计数替身。**注意**：合成根那一侧的 AST 判据（`test_main_assembly.py:507-560`）是**真的**（打在 `main.py` 真源码上）。
- **另外两处自证我抽查后认为成立**：① `test_needs_manual_review_judgment_has_discriminating_power`
  （`test_ocr_pipeline.py:898-979`）：`inspect.getsource` 取**真源码**做内存变异、显式断言
  `mutant is not _needs_manual_review`（防"变异没生效"）、阳性对照三格真值由**原实现当场算出**、
  两个变异体各有**独立指定**的期望输出（`(False,False,True)` / `(True,False,False)`）——这一条是我见过的最扎实的形态；
  ② `test_ocr_handler_guard_discriminates`（`test_main_assembly.py:602-626`）喂三种形态给**同一份**判据本体 ✅。
- **"7 处内存变异"**：设计合规（锚点唯一、`str.replace` 后 `assert mutated != source`），但见 F10（实为 6 处不同变异、
  证据只归档 1 处；我**没有复跑**这 7 处，见 §6）。

### F（R3/R22 三分支是否真的互斥）：**是，真的互斥，且每条都有判据 ⇒ ✅**

读最终形态（`ocr_service.py:200-248`）：
```
① if result.fields is None:      → raise 4003      （"成功但没给载荷"）
② if result.fields and not fields: → raise 4003    （"给了字段但全缺置信度"，R3）
③ if not fields:                  → 落行 + needs_manual_review=True + RETRY_SUGGESTION（R22）
```
- **互斥性（逐格证）**：载荷 `None` → ①命中（③虽也为"空"但被①先拦）；载荷空元组 → ①不中、②要求真值不中、③命中；
  载荷非空且全缺置信度 → ②命中；载荷非空且有置信度 → 三条全不中。**两两互斥、无重叠、无不可达**。
- **每条都有判据**：① `test_success_without_fields_payload_fails_the_contract`（`:659`）；
  ② `test_fields_without_confidence_fail_the_contract`（`:584`）；③ `test_empty_fields_are_success_with_manual_review_not_channel_failure`（`:510`）。
  报告 §5.6 自述的第一版缺陷（`if not fields and result.fields:` 让 `raise` 不可达）我在 diff 里看到了**修正的痕迹与理由**
  （`ocr_service.py:216-227` 的注释、`_to_contract_fields` 的 `ocr_service.py:372-376`）——处置正确：
  **不是把判据改松，而是把口径写成互斥**，并给"空元组"这一格单独造了一个替身（`_NoFieldsPayloadProvider`）。
- 唯一可补强处：R22 的"落 `SUCCEEDED`"只被间接断言（见 F11，Minor）。

### G（两条"会自己过期"的判据是否正确删除/替换）：**✅（未改松），附一条 Minor**

- `test_confidence_grading.py`：原 `test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet`
  **整条删除**（diff `-21` 行，断言本体"`handlers={}` in main_source"随之消失，不可能"改松"），
  原要求逐字抄进注释块（`:313-333`）并落到驱动侧的两条真端到端：`test_low_confidence_field_turns_into_manual_review_end_to_end`
  （`:808`，读库里的列）与 `test_output_carries_confidence_and_manual_review_is_always_set`（`:836`，两档 0.5/0.99 各跑一条完整链路、
  断言 `fields_json` 里是**各自**的 `confidence`）。我实跑该文件 `4 passed`。
- `test_main_assembly.py`：`assert runner.registered_handlers == ()` → `assert_ocr_handlers(...)`（判据本体抽成模块级函数，
  键集合**恰好** `{"OCR"}`，`:585-600`），并新增 `test_ocr_handler_guard_discriminates`（`:602`）喂 `[]` 与
  `["OCR","VISION_REVIEW"]` 各必红。**这是"换成更强判据 + 判别力自证"，不是"改松"**。
- Minor：原登记同时承担**两条**提醒（① `needs_manual_review` 端到端、② "分级随输出返回"）。工单 Step 4 写"② 在 Task 7
  完成后补端到端，本步骤先抄进报告"——实现把 ① 做成了真判据、② 只做到"分级**所依据的** `confidence` 随输出返回"
  并把 M1 边界如实登记（`test_ocr_pipeline.py:866-868`、报告 §4.1）。**但 ② 的自动化提醒随那条用例一起消失了**
  （Task 7 的人只能读到注释/报告，不会遇到一条会自动变红的判据）。建议 Task 7 的台账里补一条会自己过期的判据占位。

### H（`conftest.py` +269 行的夹具是否诚实）：**基本诚实 ⇒ 合格，附两条 Minor（F7/F9）**

- **没有给生产类加"只为测试"的入口**：`OcrTaskHandler` 无任何测试后门（`ocr_service.py:117-119` 明确声明）；
  `main.py` 的装配是产线形状；夹具侧的注入点只有一处私有赋值 `runner._handlers["OCR"] = …`（`conftest.py:635`），
  注释把"为什么不能用公开方法（生产上不需要 / 工单明禁）"写清了。✅
- **替身方向正确（不是"另写一份实现"）**：`spy_provider` **包住** `select_providers(mock)` 选出来的真 Mock
  （`conftest.py:668-680`），未选路之外自造实现；`RunnerHarness` 用的是**真 `TaskRunner`**（真 store / 内存租约 / 真策略表），
  `run_one` 的三步等价于 `run_forever` 的一轮，且"无任务即断言失败"（`conftest.py:489-491`）——**没有静默跳过型假绿**。✅
- **夹具名/用法与工单不一致处已登记**：`sandbox` → `sandbox_engine`、`run_one()` → `run_one(now=JULY)`
  （`test_ocr_pipeline.py:19-26`）✅；`last_error_code` 这个工单口子没被用上 → F7。
- `_SandboxSessionFactory.dispose()`（`conftest.py:376-384`）**不可达且理由与 `main.py` 的注释矛盾** → F9。

### I（脱敏前的字节来源：失败时 MUST NOT 调 provider）：**脱敏失败一侧合格；取图失败一侧无用例 ⇒ Minor（F13）**

- **脱敏失败**：`test_ocr_pipeline.py:458-504` 强度够：`provider` 是**同一个** `SpyOcrProvider` 实例经构造器注入真处理器，
  断言 `provider.calls == []` **且** `failure.code == 4003`（后者由处理器真抛出的对象读出，不是替身自报）；
  图片是"真 PNG + 无 `tEXt` 声明"（`:136-153`），故走的是 `desensitize` 语义 1 的真失败路径。✅
- **取图失败**：**没有用例**。全仓没有"源里没有这张图 ⇒ `source.fetch` 抛 `image-source-missing` ⇒ 不调 provider"的判据，
  而这正是 M1 组合根（空源，R27）在真实部署里的**唯一**路径——恰恰是最该有判据的一格。建议补
  `InMemoryImageSource()`（空注册表）＋ `SpyOcrProvider` 的用例，断言 `calls == []` 且码为 4003。
- **脱敏超时**：无用例，且**实现也不存在**（F5）。

## 5. 其他发现（Minor，逐条：位置 / 依据 / 建议）

- **F6（Minor，但建议与 A 一起处置）**：`tests/integration/test_failure_codes_mysql.py:369` 仍写
  「M1 的受理路径**不调通道**（`handlers={}`，没有 OCR 执行）」、`tests/api/test_ocr_submit.py:600-601` 仍写
  「`main.py` 注的是 `handlers={}`、`service/ocr_service.py` 还是空壳」——本任务之后这两句都是**假陈述**。
  依据：本组纪律"注释 MUST NOT 过期"（实现者正是用这条理由去改 `task_runner.py` 的，`report §6.3`）。
  建议：要么一并改（再两条工单外改动，需在报告登记），要么在报告里登记"这两处待改"。
- **F7（Minor）**：`conftest.py:474-483`（`RunnerHarness.last_error_code`）+ `:500-518`（`_CodeRecordingRunner`）是**死代码**——
  全仓无用例读 `last_error_code`（工单 §Step 1 本要求它）；真正在用的是 `test_ocr_pipeline.py:277-304` 里**另一份**
  同形的 `_RecordingRunner`（两份重复实现，迟早漂移）。建议二选一：用例改用 `last_error_code`，或删掉
  `_CodeRecordingRunner`/`last_error_code` 并在报告里说明工单该口子被哪种形态取代。
- **F8（Minor）**：`test_ocr_pipeline.py:319-348`（`_make_rig`）给处理器造的池是 `cpu_pool(max_workers=1)`，
  而 `TaskRunner(...)` **未传 `executor=`** ⇒ 执行器又自建一个池：**这里有两个池**（与 docstring 说的"与 `handler_runner` 夹具同形"不符），
  且处理器那个池**从不 shutdown**（`_Rig.close()` 只 `runner.aclose()`）⇒ 每次 `_make_rig` 泄漏一个线程池。
  建议：把池提到 `_Rig` 里、在 `close()` 里 `shutdown(wait=False)`，或直接 `executor=pool` 复用同一个池。
- **F9（Minor）**：`conftest.py:376-384` 新增的 `_SandboxSessionFactory.dispose()` **不可达**：关停块调的是**局部变量**
  `engine_factory`（`main.py:126` 建、`:287` 释放，是 lifespan 自建的真 `EngineFactory`），而沙盒替身只替换
  `app.state.engine_factory`（`conftest.py:408`）；`main.py:284-286` 的注释恰好写着「沙盒替身**没有** `dispose()`，
  若写成 `app.state.engine_factory.dispose()` 会 AttributeError」——即"沙盒没有 dispose"才是被刻意依赖的事实。
  全仓 `grep '\.dispose\('` 无任何调用命中沙盒替身（`test_main_assembly.py:109` 那条打在真 `EngineFactory` 的子类上）。
  报告 §6.3 给的理由（"每个用 `api_client` 的用例都会在关停期 AttributeError"）不成立。
  建议：删掉它，或把理由改成真实成因——照现状会给后来人一个**假因果**。
- **F10（Minor，报告/证据对账）**：① 报告 §5 说"7 处内存变异"，实际只有 **6 处不同变异**（M7 与 M10 是同一处
  `if result.fields and not fields:` → `if False:`，只是标签/期望红用例的表述不同）——本组对"数字漂了"是有专门纪律的；
  ② `evidence/` 只归档了 **1 处**变异的原始输出（`task3-mutb-M2c.txt` = M8）；
  ③ `evidence/task3-t3-default.txt` 是**较早修订**的输出（`test_ocr_pipeline.py .......`=7 条、`1420 passed / 61 deselected`），
  而行最终修订是 9 条 / `1422 passed / 62 deselected`（**我实跑确认报告数字是对的**）⇒ **归档证据落后于最终修订**。
  建议：重跑并重归档默认段 + 集成段；把"7 处"改成"6 处不同变异"并逐条列名（含各自的期望红用例）。
- **F11（Minor）**：R22 的"落 `SUCCEEDED`"只被间接断言（`test_ocr_pipeline.py:535-541` 断言"没抛异常 + 有结果行"）。
  同文件已有 `_task_status` 助手，且在 4003 那条里用它断言了 `("PROCESSING", None)`（`:500-504`）。
  建议对称补一句 `assert _task_status(sandbox_engine, task_id) == ("SUCCEEDED", None)`，把 R22 的三件事都钉住。
- **F12（Minor）**：`test_main_assembly.py:507-560` 的池判据只断言两处**关键字名**存在（`"executor" in keywords`、
  `"cpu_pool" in keywords`），**没有断言两个关键字的值是同一个对象**：`TaskRunner(executor=None, …)` 能通过
  （于是执行器自建第二个池），`import ThreadPoolExecutor as TPE` 也能绕过裸构造器检查。docstring 第 2 条
  声称"那次调用的结果**同时出现在**两个关键字上"，比断言强。建议断言两处关键字的 `value` 都是同一个 `ast.Name`
  （`cpu_executor`），并补"两值不同 ⇒ 必红"的变异体。
- **F13（Minor）**：见 I 项——取图失败时"不得调 provider"无用例（M1 真实部署的唯一路径）。
- **F14（Minor）**：`test_ocr_pipeline.py:792`、`:826` 等处的 docstring 用第一人称记录了"本条不被当作分级链路的唯一证据"
  等**过程叙述**（诚实的自我降级，价值很高），但其中"上一版用例按 HIGH ⇒ 0 写，被自己的自证判红"一段属**实现史**，
  与本组"注释只描述**现在**的契约"的取向略有张力；不影响正确性，登记不改也可（若采纳，建议移到报告而不是留在测试里）。

## 6. ⚠️ 无法判定 / 未复核

1. **报告 §5 的 7 处脚本级变异中 6 处的原始输出无法核对**：`evidence/` 只归档了 M8 一处。我按"变异设计是否合规"
   （锚点 `assert anchor in source` 唯一、变异体与原函数**对象不同**、期望红用例指定）审阅，**没有复跑**
   （复跑需脚本级改文件，超出只读授权）。**我自己的 1 处内存变异（F4）是独立证据**，它证明的是"NFR 无判据"，不是"那 6 处变异跑过"。
2. **Step 2 的"红因是 ImportError"**：只有报告自述（一次性历史动作，diff 里无法复核）。
3. **`mypy --strict src` 我未复跑**（报告与 `evidence/task3-t3-mypy.txt` 都写 `Success: no issues found in 62 source files`；
   `ruff` / `structural` / `lint-imports` 我复跑均绿）。另：**集成段全量（62 条）我未复跑**，只跑了我评审需要的那一个文件（9 passed）。
4. **R25/R26/R27 的"时间顺序"**：这三条裁定落在 `f49654b`（`cc6eb74` 之后的台账提交），**不在被评 diff 内**。
   因此我把 F1/F2/F3 表述为"**与裁定不符，需在修复轮落地**"，而**不**表述为"实现者违反了当时已知的要求"——
   若控制者的意图是"这三条在派单时已口头给出"，则严重度不变（Important），只是归因不同。

## 7. 对工单/裁定的异议（不当作实现缺陷）

- **① 工单 Step 1/Step 6 与文件清单不自洽**：`test_confidence_grading.py` 与 `test_main_assembly.py` 是 Step 4
  **明确要求改**的文件，却不在文件清单与 Step 6 的 `git add` 里；`core/task_runner.py` 不在清单里却被改了（A）。
  建议工单的"文件清单"以 Step 为准重列。
- **② 工单第 26 行（第 6 步）与裁定 R22 直接冲突**：工单逐字写「若结果为空集 ⇒ `ChannelFailureError`」，
  而 R22 定「空字段集 ≠ 4003」。实现按 R22 处理（正确），但**这条重叠口径正是本轮 R3 守卫"不可达"缺陷的温床**
  （报告 §5.6 已把教训写入台账）。建议按本组惯例给工单这一行加"口径更正"注记，而不是让两句话并存。
- **③ 工单 Step 1 的 `handler_runner.last_error_code == "4003"` 与 Step 3 的"薄包装/store 替身"要求互斥**：
  `TaskRunner.execute` 的契约是"处理器失败**不重新抛出**"，故薄包装**拿不到**终码；要记录码就必须在**执行器**
  上做一层（`_RecordingRunner`）。实现者的处置是对的，工单该处口径应更正（并说明 `last_error_code` 这种"夹具直读码"
  的形态与"读处理器抛出对象"哪种是权威）。
- **④ 工单 Step 4 对 `test_confidence_grading.py:330` 的 ② 只写"Task 7 再补"，没说"删掉那条登记后 ② 的提醒去哪"**：
  结果是 ② 只剩注释/报告（G 的 Minor）。建议工单要求"删除时必须在目标文件留一条会自己过期的占位判据"。

## 8. 修复轮建议清单（按优先级）

1. **F5 + F1（同一条因果链，一起修）**：新增 `Settings.ocr_task_timeout_s`（R26 已定 90.0 / `gt=0`）、`timeout_s()` 读它、
   补"任务超时 > 通道最坏预算 + 脱敏超时"的现算判据与行为判据、收口 `registry.py:53`；
   **同时**给脱敏那一步加显式 deadline 并 `raise ChannelFailureError(reason="desensitize-timeout")`（R2 的"超时"那一半）。
2. **F2（R25）**：`_needs_manual_review` 改读 `thresholds_snapshot_of(row.model_meta)`，快照缺失显式转人工 + WARNING，
   按 R25 的判据（阈值 A/B 对照）与变异体落地。
3. **F3（R27）**：组合根装配空源处加一条 WARNING（可观测信号），并补判据 + 变异体。
4. **F4**：把"脱敏跑在注入池里"改成可判（线程名 `CPU_THREAD_PREFIX` 或 Executor submit 计数），删掉/改写
   `_PoolLedger` 那条恒真断言与 overclaim 的 docstring。
5. **F7/F8/F9**：清掉死代码与不可达代码（`last_error_code`/`_CodeRecordingRunner`、沙盒 `dispose()`、`_make_rig` 的第二个池）。
6. **F10/F11/F12/F13/F6**：报告与证据对账（6 处变异 vs 7、重归档最终修订的输出）、R22 补 `SUCCEEDED` 断言、
   池判据补"值是同一对象"、取图失败补"不调 provider"用例、两处过期注释一并改或登记。

## 9. 评审产出与工作树状态

- 本文件：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/review-task-3.md`
- 评审期间**未修改任何被评审文件**：`git status --porcelain` 仅 `?? docs/.../review-943d9a8..cc6eb74.md`（评审包，评审前既存）
  与本文件；一次性变异探针写在 `%TEMP%\dsh_probe_pool.py` 并已删除（`PROBE-DELETED: True`）。
- 复跑命令与实测数字见 §1（全部在 `services/aicore` 下、`-o addopts=""`、每条带 `timeoutMs ≤ 180000`）。
