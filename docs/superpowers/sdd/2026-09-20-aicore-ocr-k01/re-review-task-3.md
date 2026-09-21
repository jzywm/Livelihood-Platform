# 限定范围复审：Task 3 修复轮 1（`60027b0..0a0d8f3`）

- 被评对象：`0a0d8f3`（父 `60027b0`），10 files / **+1339 / −121**
- 复审范围（**限定**，不做全量 Task 3 复审）：F5 / F4 / F2-R25 / F1-R26 / F3-R27 五条逐条裁决，
  F6 追认项是否被再次改动，外加两处必须查实（① 既有判据是否被这次大改削弱；② 新判据的断言对象
  是不是被测真实现）
- 输入：`review-60027b0..0a0d8f3.md`（= 该区间的原始 diff，1975 行）、`task-3-report.md` §10、
  `review-task-3.md`（上一轮）、`task-3-brief.md`
- 方式：**只读**。逐文件读 diff 与最终源码；独立复跑默认段 / 集成单文件 / 三条静态门禁；
  另做**两处独立内存变异探针**（自写 pytest 插件在 `pytest_configure` 里替换**真模块属性**，
  探针在 `%TEMP%`，用完即删；工作树未被改动，见 §6）
- 环境：`services/aicore/.venv/Scripts/python.exe`（**3.14.6**）、`$env:PYTHONUTF8=1`、
  PowerShell 5.1、每条命令带 `timeoutMs ≤ 180000`；命令一律在 `services/aicore` 下、
  `-o addopts=""`、串行不并发

## 0. 结论

| 判项 | 裁决 | 一句话依据 |
|---|---|---|
| **F5**（脱敏超时 ⇒ `4003`） | **ADDRESSED** | `_desensitize` 真的被 `asyncio.wait_for` 按 `Settings.desensitize_timeout_s` 收口，超时抛 `ChannelFailureError(reason="desensitize-timeout")`（`4003`），边界如实登记，退化变异必红（我独立复现） |
| **F4**（池归属真判据） | **ADDRESSED** | 判据换成**执行期** `threading.current_thread().name` 命中 `CPU_THREAD_PREFIX`；我独立跑评审者当年那个变异（真源码改走 starlette 默认池）⇒ 主判据用例**由 9 passed 变成 1 failed** |
| **F2 / R25**（阈值读当次快照） | **ADDRESSED**（附 1 条残留，见 §4-①） | 执行期经 `thresholds_snapshot_of(row.model_meta)` 读回、缺失/残缺转人工 + WARNING、无任何回落；A/B 快照来源判据 + 忽略快照的变异必红 |
| **F1 / R26**（任务级超时独立定档） | **ADDRESSED** | 新增 `ocr_task_timeout_s=90.0 (gt=0)` 且 `timeout_s()` 只读它；判据从 `provider/guard.py` **现算**最坏预算（61.0s）+ 脱敏上界并断言**严格大于**；`registry.py` 那条"回来改"的登记真的收口 |
| **F3 / R27**（空源 WARNING + 误导 INFO 改准） | **ADDRESSED** | `main.py:182` 真的记 WARNING、`main.py:238` 的 INFO 真的带上"图像源=进程内替身…4003"；判据钉"级别必须 WARNING + 独有子串"，变异降级成 INFO 必红（`-m integration` 实跑 11 passed） |
| **F6**（`core/task_runner.py` 追认项） | **未再动** | `git diff --name-only 60027b0..0a0d8f3` 里**没有** `core/task_runner.py`（10 个文件与报告 §10.1 逐条一致）；新注释只**引用**它已有的 §二之二 |
| **修复 diff 内的新破坏** | **无 Critical / 无 Important** | 见 §4：3 条 Minor（一条 WARNING 分支在 M1 实链路不可达、一处判据消息标签写反、F8 悬空池被新用例放大） |

## 1. 我独立实测的（与报告 §10 对账）

| 命令 | 我实测 | 报告声称 | 结论 |
|---|---|---|---|
| `pytest tests/api/test_ocr_pipeline.py -o addopts="" -q` | `17 passed in 0.99s` | 17 passed | ✅（9 条既有 + 8 条新增，无用例丢失） |
| `pytest -o addopts="" -m "not integration" -q` | `1435 passed, 13 skipped, 64 deselected, 1 warning in 62.05s` | 1435 / 13 / 64 | ✅ 逐字一致 |
| `pytest tests/integration/test_main_assembly.py -o addopts="" -m integration -q` | `11 passed in 2.18s` | 11 passed | ✅（基线 9 + R27 两条；该文件不依赖外部依赖） |
| `pytest tests/structural -o addopts="" -m "not integration" -q` | `76 passed, 11 skipped`（87 collected） | 全绿 | ✅ 且**包含在**默认段内 |
| `ruff check .` | `All checks passed!`（exit 0） | 全绿 | ✅ |
| `mypy --strict src` | `Success: no issues found in 62 source files`（exit 0） | 同 | ✅ 我复跑了（上一轮未复跑） |
| `lint-imports` | `Contracts: 4 kept, 0 broken.`（exit 0） | 4 kept | ✅（`src` 侧 `ocr_service` 仍只 import `provider.base`） |
| 证据文件对账（`D:\progrom\logs\t3r1-*`） | 5 份被引用文件均存在；`t3r1-gate-default-FINAL.txt` 尾行 = 1435/13/64、`t3r1-it-assembly-FINAL.txt` = 11 passed、`t3r1-gate-mypy.txt` = 62 files | 同 | ✅ 归档与最终数值**这次对上了**（上一轮 F10 的"证据落后于修订"未复发） |

## 2. 五条逐条裁决（依据 + `文件:行号`）

### F5 —— **ADDRESSED**

① **真的有超时上界，且来自 `Settings.desensitize_timeout_s`**：
`src/aicore/service/ocr_service.py:390`（`bound_s = float(self._settings.desensitize_timeout_s)`）
→ `:392-404`（`await asyncio.wait_for(run_cpu_bound(..., executor=self._cpu_pool), timeout=bound_s)`）；
配置出处 `src/aicore/core/config.py:399`（`Field(default=3.0, gt=0)`）。**不是**任务级超时兜的。

② **超时真的产 `4003`**：`ocr_service.py:405-415`（`except TimeoutError` → ERROR 日志带
`extra={"reason": "desensitize-timeout"}` → `raise ChannelFailureError(reason=...) from exc`）；
`ChannelFailureError` 的默认码就是 `CHANNEL_FAILURE_CODE = 4003`（`src/aicore/core/errors.py:411`，
`reason` 属性在 `:413-415`）。判据本体 `tests/api/test_ocr_pipeline.py:1286-1313` 三条一起判：
未外发 + 抛了 `AiCoreError` + `code == 4003` **且** `reason == "desensitize-timeout"`（R14 的可分辨性）。
Python 3.14 下 `asyncio.TimeoutError is TimeoutError`，`except TimeoutError` 不会漏接
（`requires-python = ">=3.12"`，`pyproject.toml`）。

③ **边界如实登记，没有谎称"超时后计算已停止"**：`ocr_service.py:380-389` 逐字写"取消的是被等待的
协程 / Python 无法安全强杀线程 / 那个线程会跑到结束、产出一律被丢弃 / 不产生无界堆积是因为池有界"；
测试侧同口径 `test_ocr_pipeline.py:1362-1366`；上游同源登记 `src/aicore/core/task_runner.py:51-67`
（§二之二的表："已交给线程的工作（`run_cpu_bound`）**收不回来**"）。**未发现任何夸大**。

④ **退化变异（timeout 置 `None`）会让判据判红 —— 我独立复现过**：
- 仓库内常驻自证 `test_ocr_pipeline.py:1373-1401`：把真源码 `timeout=bound_s,` 换成 `timeout=None,`
  （锚点 `count == 1` 断言 + 变异体 `is not` 原对象），先断言**变异体那一轮真的跑完并调用了 Provider**
  （阳性对照，排除"什么都没跑到"），再断言判据抛 `脱敏超时却调用了 Provider|没有抛出任何`；
  默认段实跑绿 ⇒ 判据确实红了。
- **我自己的探针（独立路径）**：`%TEMP%` 里放一个 pytest 插件，在 `pytest_configure` 里把
  **真类** `aicore.service.ocr_service.OcrTaskHandler._desensitize` 换成"没有 `wait_for` 的修复前形态"
  （运行时替换模块属性），跑正判据用例 `test_desensitize_timeout_becomes_4003_with_reason`：
  ```
  WARNING:root:MUTANT-ACTIVE: desensitize has NO wait_for bound (pre-fix shape)
  E  AssertionError: 脱敏超时却调用了 Provider([{'image_key': 'desensitized/task_2026073d69…',
     'doc_type': 'BUSINESS_LICENSE', 'timeout_s': 5.0}])——违反 D4/R-03：未完成脱敏的图像 MUST NOT 外发
  1 failed
  ```
  ⇒ 判据在"没有上界"这一退化上必红（红的成因正是判据第一条，不是别的原因）。探针已删。

### F4 —— **ADDRESSED**

- **现在断言的是执行期事实**：`tests/api/test_ocr_pipeline.py:236-261`（`_ThreadRecordingDetector` /
  `_ThreadRecordingSink` 包住真替身，在 `detect()`/`store()` 里记 `threading.current_thread().name`）
  → `:331-333` 逐用例新建 → 经 `_make_handler`（`:205-233`）注入**真处理器** → 判据本体
  `_assert_runs_on_cpu_pool`（`:294-327`）→ 主链路用例调用它（`:582`）。
- **前缀不是被测对象的常量**：`CPU_THREAD_PREFIX` 取自建池工厂 `src/aicore/core/task_runner.py:207`
  （`cpu_pool()` 在 `:1346`），故"跑在哪个池里"由池的制造者定义。
- **判据先钉观测非空**（`:310-316`）：空列表上"全部带前缀"是恒真的 —— 这一条正好堵住了上一轮
  那种"恒真假绿"的形态。
- **把真源码的池选择换成默认池 ⇒ 必红（我独立复现）**：仓库内自证
  `test_pool_attribution_criterion_discriminates`（`:1181-1249`）三段（前提自证 / 阴性对照 /
  退化变异 + 观测非空）；我另用自写插件把真类 `_desensitize` 换成
  `run_in_threadpool(partial(desensitize, …))`（= 评审者当年的 `%TEMP%` 探针形态），跑主判据用例：
  ```
  WARNING:root:MUTANT-ACTIVE: desensitize now runs on starlette default threadpool
  >  _assert_runs_on_cpu_pool(cpu_thread_probe.detector_names, cpu_thread_probe.sink_names)
  >      assert not offenders, (
  1 failed
  ```
  ⇒ **上一轮"9 passed"的形态现在必红**。旧的恒真断言 `handler_pool.received == [runner.executor]`
  与 `_PoolLedger` / `handler_pool` 夹具**整段删除**（`:202-216`、`:232-239`、`:434-441` 旧版），
  `conftest.py:467-477` 的 `inner` docstring 也改为如实叙述。

### F2 / R25 —— **ADDRESSED**（残留见 §4-①）

- **读的是行里的当次快照**：`src/aicore/service/ocr_service.py:337`
  （`thresholds = thresholds_snapshot_of(row.model_meta)`，在**同一行** `row` 上读，`:329-337`）
  → `:216` 随 `_load_payload` 三元组带出 → `:293-295` 交给 `_needs_manual_review(thresholds=…)`。
  读法来自 `src/aicore/service/task/confidence.py:212-233`（缺失返回 `None`、**刻意不回落**）。
- **缺失/残缺 ⇒ 转人工 + WARNING，且无回落**：`_snapshot_thresholds`（`ocr_service.py:481-503`）
  对"非 Mapping / 缺 `high`/`medium` 键 / 非数值"一律返回 `None`（键名取自
  `confidence.py:105-106`；我实测 `{'high':0.9}`、`{}`、`{'high':'x','medium':'y'}` 全部 `None`），
  `_needs_manual_review`（`:536-542`）随即记 WARNING 并 `return True`。全模块**没有**任何
  `self._settings.confidence_high/medium` 的读点（`grep` 无命中）⇒ 无静默回落。
- **判据三条，各有变异体，且"忽略快照"必红**：
  1. 同一输入 + 两套快照 ⇒ 结论不同（`False`/`True`），变异改读 `get_settings()` ⇒ 两套同结论 ⇒
     `test_ocr_pipeline.py:1584-1630`（判据本体 `_assert_snapshot_drives_the_verdict`，`:1556-1569`）；
  2. 缺失 ⇒ 转人工 + `caplog` 抓到 `aicore.service.ocr_service` 的 WARNING（`:1633-1656`），
     变异"缺失时回落当前配置" ⇒ 0.99 判成 HIGH ⇒ 判据红（`:1658-1684`）；
  3. **"提交用阈值 A、执行用阈值 B ⇒ 交出 A"**：`test_handler_carries_the_frozen_snapshot_into_the_judgment`
     （`:1703-1773`）——受理侧用现场 `Settings`（A）冻结、处理器拿 `model_copy` 的另一套（B），
     断言 `_load_payload` 交出的是 **A**；变异把 `thresholds_snapshot_of(row.model_meta)` 换成当前
     `Settings` 两个值 ⇒ 交出 B ⇒ 同一份判据红（先断言 `mutant_loaded[2] == current_thresholds`）。
- **M1 的可观测性边界是如实登记的**（模块 docstring 与用例 docstring）：`evaluate_match` 恒
  `category_match=False`（`src/aicore/service/ocr_match.py:205-211`）⇒ `needs_manual_review` 恒真，
  故"换阈值是否改变**落库结论**"在 M1 端到端链路**观察不到**；实现把判据拆成"函数级因果（①）+
  缺失分支（②）+ 来源级（③）"，**没有**假装端到端能分辨 A/B。

### F1 / R26 —— **ADDRESSED**

- **新增独立定档项**：`src/aicore/core/config.py:412-428`（`ocr_task_timeout_s: float = Field(default=90.0, gt=0)`，
  docstring 引 R26 与"必须容得下通道最坏预算 + 脱敏上界"）；`.env.example:52-57` 同步；
  `timeout_s()` 只读它：`ocr_service.py:195`（`return float(self._settings.ocr_task_timeout_s)`）。
  旧口径 `max(...)` 已从源码消失。
- **判据从 `provider/guard.py` 现算，不抄数字**：`test_ocr_pipeline.py:1407-1427`
  （`guard_config_from(settings)` 取尝试次数与单次上界、`GuardConfig` 的**字段默认值**取退避基数/公比
  → `(max_retries+1) * timeout_s + Σ base·factor^(n-1)`），断言**严格大于**
  `预算 + desensitize_timeout_s`（`:1430-1444`）。我核对了 `src/aicore/provider/guard.py:346-382`
  与 `:174-183`：尝试 `max_retries+1`、每次 `asyncio.wait_for(send(), timeout=config.timeout_s)`
  （而三通道都把声明的 `timeout_s` 与 `ai_call_timeout_s` 取 `min`，`deepseek.py:214` 等）、
  失败后退避 `base*factor**(attempt-1)` ⇒ 默认预算 **61.0s**，`90.0 > 61.0 + 3.0`。判据与真实护栏同源。
- **`registry.py` 那条"借用、实现执行器时需回来改"的登记真的收口（不是只加注释）**：
  `git show 60027b0:.../registry.py` 里的"**风险已登记**：Task 4.7 … 需要回来改这里"已**整句消失**
  （全仓 `回来改` 0 命中）；行内值换成独立快照 `_OCR_TASK_TIMEOUT_S`（`:132`，从字段元数据读默认，
  不写第二处数字，`:166`）；解析按类型分派 `_TIMEOUT_FIELD_BY_TYPE`（`:143-144`）
  + `_resolve_timeout_s(task_type, settings)`（`:199-211`，`get_policy` 传类型 `:242`）；
  并新增**会自己变红的收口判据** `test_every_implemented_type_has_its_own_task_timeout_field`
  （`tests/unit/test_task_registry.py`：键集合**恰好** == `implemented=True` 的类型、字段名存在、
  行内快照 == 字段默认值）。该判据能挡住"把 OCR 悄悄改回借用"（行 90.0 ≠ 借用字段默认 5.0 ⇒ 红）。
- **既有 registry / config 用例仍绿，且未被改松**：`test_timeout_s_is_read_live_from_settings_not_a_frozen_constant`
  只**增强**（原来只测 4 个类型的借用值；现在分两档：OCR 现读 `ocr_task_timeout_s` 且两个注入值不同、
  三个预留位仍现读 `ai_call_timeout_s`，并断言预留位恰好 3 个）；原逐类型断言
  `policy.timeout_s == get_settings().ai_call_timeout_s` 换成按表取字段，语义仍是被测行为（不是抄期望值）。
  `test_config.py` 新增默认值 / 可覆盖 / `gt=0` 的**行为**判据（`:265-292`）与 `INVALID/VALID_BOUNDS`；
  `EXPECTED_FIELDS` 与 `.env.example` 的一一对应判据在默认段绿。
- **口径边界（报告已登记，我确认）**：执行器**从不读** `policy.timeout_s`——权威值只在
  `handler.timeout_s()`（`src/aicore/core/task_runner.py:429-437` 逐字）。故 registry 这侧是
  "同源声明 + 收口判据"，**因果修复**在 `timeout_s()`。另：`api/ocr.py:265` → `submit.py:320` 只取
  `policy.task_type`，故 5.0→90.0 **不改变任何落库数据**（无副作用式回归）。
  R26 未做"启动期跨字段校验"（§10.6-1 已如实登记），我认同那是下一轮的定档决定。

### F3 / R27 —— **ADDRESSED**

- **真的记 WARNING**：`src/aicore/main.py:175`（`source = InMemoryImageSource()`）之后
  `:182-187` 一条 `_logger.warning`，逐字说明"进程内替身 / 真实对象存储未接入 / 必然在取图处
  4003、reason=image-source-missing / 直到 OSS 取图接入"。修复前 `main.py` 零 WARNING（上一轮实测）。
- **那条误导 INFO 改准了**：`main.py:238-250` 的启动 INFO 现在同时打 `provider=`、`ocr 通道=`、
  **`图像源=InMemoryImageSource（进程内替身、注册表为空：真实提交会在取图处 4003）`** ⇒ 不再可能被
  读成"通道装配成功 = 链路可用"。
- **判据 + 变异**：`tests/integration/test_main_assembly.py:382` 的子串
  **`"真实对象存储未接入"`刻意独有**（改准后的 INFO 里也有"进程内替身"，共用等于没有判据——
  这次把上一轮 F6 的教训用上了）；`_assert_image_source_is_flagged`（`:404-421`）判
  **级别必须是 WARNING**；`_assert_info_names_the_image_source`（`:423-439`）判 INFO 含
  `图像源=` 与 `进程内替身`；正判据 `:441-459` 走 `env=dev` 真组合根 lifespan，我实跑该文件
  `-m integration` = **11 passed**；变异自证 `:461-489`（`_logger.warning` → `_logger.info`，
  消息逐字不变）先断言"那条记录确实存在、级别是 INFO"（排除"什么都没跑到"），再断言判据抛
  `没有任何 WARNING`。两处判据都落在不需要外部依赖的集成文件里。

### F6（追认项）—— **未再动** ✅

`git diff --name-only 60027b0..0a0d8f3` = 报告 §10.1 那 10 个文件，**不含** `core/task_runner.py`
（`Select-String 'task_runner'` 命中 0）。新代码只**引用**它已有的登记
（`ocr_service.py:388` 指 §二之二）。⚠️ 极小一处措辞不准：该登记在 `task_runner.py` 的
**模块** docstring（`:51`）里，而 `ocr_service.py:388` 写作"**类** docstring §二之二"（Minor，见 §4-②）。

## 3. 两处必须查实

### ① 既有判据有没有被削弱 —— **没有**（`test_ocr_pipeline.py` 9 条老用例逐条比对）

方法：用 `ast` 把 `60027b0` 与 `0a0d8f3` 两版该文件的**每个 `test_*` 函数体内的
`Assert` / `with pytest.raises` 片段**抽出来逐条做集合差（不是数个数）。

| 老用例 | 老/新断言条数 | 差异 |
|---|---|---|
| `test_pipeline_writes_one_ocr_result_row_with_desensitized_values` | 10 → 9 | **删**：`handler_pool.received == [handler_runner.inner.executor]`（F4 判定的**恒真**断言，删=增强）；**换引用**：`sink.fetch(...)` → `cpu_thread_probe.sink.fetch(...)`（同一个物理落点，见下）；**加**：`_assert_runs_on_cpu_pool(...)`（函数调用，不计入 Assert 数） |
| `test_provider_is_never_called_when_desensitization_fails` | 4 → 4 | 逐字相同（含 `provider.calls == []`、`failure.code == 4003`、`("PROCESSING", None)`） |
| `test_empty_fields_are_success_with_manual_review_not_channel_failure` | 6 → 6 | 逐字相同（R22 三分支之一：空列表 + 转人工 + `RETRY_SUGGESTION` 字面量 + `category_match` 假） |
| `test_fields_without_confidence_fail_the_contract` | 2 → 2 | 逐字相同（R3） |
| `test_success_without_fields_payload_fails_the_contract` | 2 → 2 | 逐字相同（`fields=None` 那一格） |
| `test_missing_ocr_channel_fails_explicitly_with_4003` | 2 → 2 | 逐字相同 |
| `test_low_confidence_field_turns_into_manual_review_end_to_end` | 3 → 3 | 逐字相同（读库列） |
| `test_output_carries_confidence_and_manual_review_is_always_set` | 8 → 8 | 逐字相同（两档 `confidence` 各自随输出返回、`category_match` 假、`summary` 非空） |
| `test_needs_manual_review_judgment_has_discriminating_power` | 6 → 6 | 逐字相同（三格真值 + 两个变异体 + `mutant is not _needs_manual_review`）；只把第三个实参 `settings=` 换成**同一现场配置构成**的 `thresholds=` |

- 该文件的断言行数 **48 → 79**（+31），用例 9 → 17，**没有一条老断言被放松**。
- 关于"换引用"那一条：`cpu_thread_probe.sink` 就是 `build_handler`（`:350-374`）注入处理器的
  **同一个** `InProcessImageSink`（`_ThreadRecordingSink.store` 逐字委托给内层），故
  "脱敏输出字节 ≠ 原图字节"这条判据的语义**逐字保留**（我实跑该用例绿）。
- "**4003/5002 分流**"：老文件里 `5002` 出现 **0** 次（只在别处 docstring），即它**从来不是**一条
  被执行过的断言，故不存在"被削弱"；新文件 8 处 `5002` 全在判据消息/docstring 里解释"为什么不能是
  5002"，`CHANNEL_FAILURE_CODE` 断言点 9 → 11。
- 另外两处**会自己过期**的判据（`test_confidence_grading.py` 的 `handlers={}`、`test_main_assembly.py`
  的 `registered_handlers == ()`）落在**上一提交** `cc6eb74`，本区间**未再触碰**
  （本区间的 `test_main_assembly.py` 是 `@@ -371,6 +371,133 @@`，**纯新增、0 删除**）。

### ② 新判据的断言对象是不是"被测真实现" —— **是**（7 处新变异逐条抽查）

共用法：`_mutant_namespace`（`test_ocr_pipeline.py:1136-1175`）用 `inspect.getsource(真对象)`
→ `str.replace` → `compile/exec` 进**同一个命名空间**；每条锚点断言 `count == 1`、变异体
`is not` 原对象；判据**抽成模块级函数**，正判据与自证**共用同一份**（不复制）。

| # | 变异 | 打在真源码？ | 判据同一函数对象？ | 阳性对照 | 结论 |
|---|---|---|---|---|---|
| 1 | F4：真类里 `run_cpu_bound`→`run_in_threadpool` 且删 `executor=self._cpu_pool,`（`:1214-1227`） | ✅ `inspect.getsource(OcrTaskHandler)` | ✅ `_assert_runs_on_cpu_pool` | ✅ `cpu_pool(1)` 现跑线程名带前缀 + `"MainThread"` 阴性对照 + 变异轮观测非空（`:1244-1247`） | 成立（我另有独立探针，见 §2-F4） |
| 2 | F5：`timeout=bound_s,`→`timeout=None,`（`:1382-1389`） | ✅ | ✅ `_assert_desensitize_timeout_is_4003` | ✅ 断言变异体那一轮**真的调用了 Provider**（`:1393-1396`） | 成立（我独立复现） |
| 3 | F1：`return float(...ocr_task_timeout_s)`→旧的 `max(...)`（`:1509-1522`） | ✅ | ✅ `_assert_task_timeout_covers_channel_budget` | ✅ 真实现先过同一判据（`:1500-1507`）+ 断言变异体等于旧借用值 5.0（`:1531-1537`） | 成立 |
| 4 | F2-a：`resolved = _snapshot_thresholds(thresholds)`→读 `get_settings()`（`:1608-1622`） | ✅ | ✅ `_assert_snapshot_drives_the_verdict` | ✅ 真实现三格 == `(True,False,True)` + 断言变异体两套快照**同结论** | 成立 |
| 5 | F2-b：`_snapshot_thresholds` 缺失时回落当前配置 + 重 exec `_needs_manual_review`（`:1659-1676`） | ✅（共享命名空间，故"回落"这条退化是真的） | ✅ `_assert_missing_snapshot_is_manual_review` | ✅ 真实现那条先在 `:1647-1656` 过判据（含 `caplog` 真 WARNING）+ 断言变异体 `missing_verdict is False` | 成立 |
| 6 | F2-c：`thresholds = thresholds_snapshot_of(row.model_meta)`→当前 `Settings`（`:1744-1757`） | ✅ | ✅ `_assert_loaded_frozen_snapshot` | ✅ 真 `_load_payload` 先过判据 + 断言变异体读回 == B | 成立 |
| 7 | R27：`main.py` 的 `_logger.warning(`→`_logger.info(`（`:461-489`） | ✅ 真 `main.py` 文本 → 变异模块 | ✅ `_assert_image_source_is_flagged` | ✅ 断言那条记录**存在且级别是 INFO**（排除"什么都没跑到"） | 成立 |

- 另外两处**旧**自证我复核后仍成立：`test_needs_manual_review_judgment_has_discriminating_power`
  （两个变异体各有**独立指定**的期望输出）+ `test_main_assembly.py` 的池/AST 判据（打在 `main.py` 真源码）。
- **一处残留（不影响上述 7 条，但如实登记）**：R25 的**接线**——`handle` 把
  `_load_payload` 交出的快照传给 `_needs_manual_review`（`ocr_service.py:293-295`）——**没有任何判据**。
  把该处实参改成 `thresholds=None` 对现有 17 条用例**全部不可见**（三个 R25 判据分别直接调函数、
  直接调 `_load_payload`）。在 M1 这是**逻辑上必然**的（`category_match` 恒假 ⇒ 判决恒真，与阈值无关），
  故是"等 Task 7 才有意义"的缺口，不是本轮引入的破坏。**该结论由源码静态判定得出，未做运行时变异**
  （对 `handle` 调用点做变异会与 `_mutant_namespace` 的 `getsource` 冲突，属探针形态限制）。

## 4. 本轮 diff 内的新发现（**均 Non-blocking，Critical 0 / Important 0**）

- **①（Minor，但请控制者过目）R25 的 WARNING 分支在 M1 实链路里不可达**：`ocr_service.py:534-535`
  `if not category_match: return True` **排在** `:536-542` 的快照缺失分支之前，而 M1 的
  `evaluate_match` 恒返回 `category_match=False`（`ocr_match.py:205-211`）⇒ 真实链路里
  "快照缺失"永远不会走到那条 WARNING。我实测：
  ```
  category_match=False snapshot=None -> verdict=True  WARNING=[]
  category_match=True  snapshot=None -> verdict=True  WARNING=['任务的置信度阈值快照缺失（a…']
  ```
  即：**判决侧合规**（转人工、且无任何回落），**观测侧在 M1 缺失信号**（"静默"这一形态正是 R25
  要防的）。若控制者把 R25 的 WARNING 读作"必须在实链路可观测"，则该半句应判 NOT ADDRESSED；
  若按"缺失 ⇒ 转人工 + 不得回落"读，则已满足。建议下一轮把该 WARNING 提到类目短路之前
  （一行搬家，且现有 `caplog` 判据会自动覆盖新位置）。
- **②（Minor，措辞）**`ocr_service.py:388` 写"`core/task_runner.py` 的**类** docstring §二之二"，
  实际 §二之二 在**模块** docstring（`task_runner.py:51`）。内容真实存在、只是层级说错。
- **③（Minor，判据消息标签写反）**`test_ocr_pipeline.py:1563` 的失败消息写
  "**高**阈值快照（0.4/0.3）下 0.5 应判 HIGH"——`0.4/0.3` 是 `_SNAPSHOT_LOW_BAR`（**低**阈值）。
  断言本身正确（`with_low_bar is False`），只有文案反了；同函数下一条（0.9/0.7 → "高阈值"）是对的。
  本组对"文案必须准确"有纪律，建议顺手改。
- **④（Minor，登记一致性）**F8 的悬空池被放大：`_make_rig`（`test_ocr_pipeline.py:454-494`）仍在
  内部 `cpu_pool(max_workers=1)` 且不在 `_Rig.close()` 里 shutdown，本轮把它的调用点从 **6 处
  扩到 8 处**（`rig = _make_rig(` 实测 6 → 8）。报告 §10.6-3 已如实登记"F8 一条未动"，
  故只是**代价变大**，不是新缺陷；
  本轮新写的 `standalone_pool` 夹具（`:336-347`）确实做到了"谁创建谁释放"。
- **⑤（观察，非缺陷）**R26 的护栏只在**默认值**下成立：`ocr_task_timeout_s` 与
  `ai_call_timeout_s`/`provider_max_retries` 之间**没有运行期跨字段校验**（报告 §10.6-1 已登记），
  把 `ai_call_timeout_s` 配到 20s 的部署仍会让任务级超时先响；判据只会在 CI（默认值）下红。

## 5. ⚠️ 因环境阻断而无法验证的条目（**MUST NOT 读成"已验证"**）

我独立探针确认的环境事实：`Get-Service MySQL` → **Stopped**；`Test-NetConnection 127.0.0.1:3306`
与 `:6379` → **False**（Redis 无监听；`wsl` 存在但不可用）。

1. **集成段全量（基线 62/64 条）**未复跑、也无法复跑：`tests/integration/test_failure_codes_mysql.py`、
   `test_lease_redis.py`、`test_runner_redis.py`、`test_submit_mysql.py`、
   `tests/repository/test_apply_ddl_mysql.py` 里凡依赖真 MySQL / 真 Redis 的用例本轮**无任何证据**
   （报告 §10.5 也已如实声明；其 180s 被杀与 `Error 22 … 拒绝网络连接` 的原文我未复现，只复现了不通）。
2. 我复跑的 `-m integration` **只覆盖** `tests/integration/test_main_assembly.py`（11 passed）——
   该文件不需要外部依赖（其 lifespan 装配点被换成记录版）。
3. **默认段的库形态是 SQLite 沙盒**，故 `ai_task_YYYYMM` / `ocr_result_YYYYMM` 的分片 DDL、
   月表路由、真实 MySQL 事务语义在本轮**未被验证**；只验证了处理器/仓储在这些表上的行为。
4. `-m integration` 的 **64 deselected** 与基线 62 的差值（= 本轮新增 2 条集成用例）我按收集数核对，
   但"集成段最终总数"这个结论依赖上一项，故不算已验证。

## 6. 评审产出与工作树状态

- 本文件：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/re-review-task-3.md`
- 评审期间**未修改任何被评审文件**：`git status --porcelain` 仅
  `?? docs/.../review-60027b0..0a0d8f3.md`（评审包，**评审前既存**）与本文件；`HEAD` 仍 `d9821bf`。
- 两处一次性探针：`%TEMP%\dsh_probe_pool.py`、`%TEMP%\dsh_probe_f5.py`，均已删除
  （两次输出均打印 `PROBE-DELETED: True`）。其余检查全部用 `python -c` 内联脚本（无落盘）。
- 复跑命令与实测数字见 §1/§2；所有 pytest 均带 `-o addopts=""`、`timeoutMs ≤ 180000`、串行执行。
