# Task 2 独立评审：图像脱敏前置阶段（`service/desensitize.py`，计划 5.1）

> 评审人：独立任务评审者（与实现者无共享上下文）
> 区间：`40dc863..44bb424`（实现提交 `44bb424`，父提交 `40dc863`；派发 BASE `a6a552e`）
> 工作区：`D:\progrom\.worktrees\aicore-architecture`（分支 `feature/aicore-ocr-k01`）
> 输入：`task-2-brief.md`（重生成版）、`task-2-report.md`、`review-40dc863..44bb424.md`
> 纪律：只读；未改任何被评审文件；未派子代理；未提交；临时探针脚本跑完即删（本文件是本次评审**唯一**新增/修改物）
> 旁注（非本次评审产生）：`git status` 里另有 `?? review-40dc863..44bb424.md`（控制者生成的评审包）与 `M progress.md`（控制者评审期间同时写入的台账，`+26` 行，mtime 20:38:31）——两者都不是本评审者的改动。

**结论：Spec 合规 ✅（验证句三类的归属属 Task 3，已由工单/计划分配，不算 Task 2 缺失）／任务质量：需修复（1 Critical + 2 Important + 3 Minor）**

---

## 1. 对照工单的合规性

### 1.1 七个 Step 逐项

| Step | 工单要求 | 落地 | 判定 |
|---|---|---|---|
| 1 | 写红用例（4 条，一条一个语义） | `tests/unit/test_desensitize.py` 24 条，工单 4 条逐条在场且形状一致（`_png_with_declared_regions` / `TASK_ID` / `InProcessImageSink` / `Desensitized`） | ✅（+20 条为边界/判别力/形状/配置，见 1.3） |
| 2 | 跑它，红因 = `ImportError`/`AttributeError`，MUST NOT 其它红因 | 报告 §3.2 原始输出：`ImportError: cannot import name 'DeclaredRegionDetector'`（`1 error in 0.48s`） | ✅ |
| 3 | 实现最小到 4 条绿；`Settings.desensitize_timeout_s: float = Field(default=3.0, gt=0)`；剥净元数据；不留可还原路径 | `config.py:399` 逐字同；`desensitize.py:327-328` 用 `Image.new` + `paste`（结构性剥元数据）；`pnginfo=None`（:368） | ✅ |
| 4 | 本文件 + 结构守卫全绿 | 报告 §3.4 `180 passed, 11 skipped`；本轮复核 `test_source_guards.py` 绿 | ✅ |
| 5 | 追加「`desensitize` 可被 `run_cpu_bound` 承载」用例，**判据用线程名前缀**，且**不在生产代码加调用点** | `test_cpu_pool.py:237-291`（新 90 行）：`partial(_run, OCR_TASK_ID)` 零参形态 + `assert name.startswith(CPU_THREAD_PREFIX)`（:278）+ 直调阳性对照（:288）；生产代码零调用点（全仓 grep 证实） | ✅ 与**重生成后**的工单逐字一致（含 `functools.partial` 形态） |
| 6 | commit（逐文件 add，指定 subject） | `44bb424`，subject 逐字；`git diff --cached --check` 当门执行（报告 §3.7/§3.8） | ✅ |
| 7 | —（工单只到 Step 6） | — | ✅ 无多做 |

**工单两版本的一致性**：`afca139` → `40dc863` 对 `task-2-brief.md` 的唯一改动是 Step 5 那段（旧版：`await run_cpu_bound(desensitize, raw, task_id=..., executor=...)` + 判据「与主线程不同」；新版：`functools.partial` 零参形态 + 判据「线程名命中 `CPU_THREAD_PREFIX`」）。**实现落在新版口径上**，未出现「按旧版实现」的情形；也未发现任何一处与新版工单不一致的**行为**。唯一相关瑕疵是模块内一处 docstring 仍用旧调用形态（见 M-3）。

### 1.2 文件清单

| 工单 Files 清单 | 实际 | 判定 |
|---|---|---|
| Modify `service/desensitize.py` | +369/-9 | ✅ |
| Test `tests/unit/test_desensitize.py`（新） | +718（新） | ✅ |
| Modify `core/config.py` | +13 | ✅ |
| （Step 5）`tests/unit/test_cpu_pool.py` | +90 | ✅ 工单 Step 5 明确要求 |
| **清单外**：`core/errors.py` +23 | R14(a) 的载体（裁定要求的能力，工单那条 `.reason` 断言**照原样成立**） | ✅ 必要且不可避免 |
| **清单外**：`provider/errors.py` +34/-10 | 工单外（重点 B，判定见 §2「B」） | ✅ 必要，行为未变 |
| **清单外**：`tests/unit/test_config.py` +8、`.env.example` +5 | 报告 §6.2 已登记：`test_config.py` 把字段表**逐项固化**、`.env.example` 与字段名 **1:1 比对**，不加则默认段直接红 | ✅ 机械强制，不是顺手改 |

**新增第三方依赖：无**（只用 `pyproject.toml` 既有 `pillow`）。**未改** `main.py` / `ocr_service.py` / provider 其它文件 / repository。

### 1.3 三条 fail-closed 语义（重点 C 的核对表）

| 语义 | 判据位置 | 断言强度 | 判定 |
|---|---|---|---|
| 1. 检测不出 ⇒ 失败 | `desensitize.py:341,346-347`（`if not regions: raise _fail(...)`，判决点在 `desensitize` 本层）；`test_empty_declaration_fails_closed:290`、`test_missing_declaration_fails_closed:272`、**`test_detector_returning_empty_sequence_fails_closed:303`**（用一个「返回空序列而不抛错」的检测器，直接打本层守点） | 强：断言 `code == 4003` 且 `reason` 精确等于 `"redaction-declaration-missing"`，并额外断言 sink 里**没有**留下任何「看起来脱敏过」的对象（:332-333） | ✅ **真的是 fail**，不是「零区域的成功」 |
| 2a. 源缺失 ⇒ 失败 | `InMemoryImageSource.fetch:243-246`；`test_source_missing_fails_closed:365` | 强：`code == 4003`、`reason == "image-source-missing"`；配**正向对照** `test_source_returns_registered_bytes_unchanged:376` 排除「源永远抛错」的假象 | ✅ |
| 2b. 解码失败 ⇒ 失败 | `desensitize.py:329-339`（`UnidentifiedImageError`/`DecompressionBombError`/`OSError`/`ValueError` → `image-undecodable`）；`test_undecodable_image_fails_closed:354` | 强（code + reason） | ✅ |
| 2c. 重绘失败 ⇒ 失败 | `desensitize.py:364-370`（save → `image-redaction-failed`） | 代码在场，**无专项用例** | ⚠️ 见 M-2（无工具能造出 save 失败） |
| 3. 超时 ⇒ 失败 | 工单 Step 3 明确「本函数自身不做超时」，超时归处理器；本任务只交付配置项 + `gt=0` 守备（`test_desensitize_timeout_setting_is_registered_and_positive:633` + `test_config.py` 的 3 条边界） | 配置层强（0/负数构造期被拒），**行为层无用例** | ✅ 与工单一致；行为判据归 Task 3（`tests/api/test_ocr_pipeline.py` 的 `Provider 未被调用` + `last_error_code == '4003'`，计划 :455-465 逐字） |

**无「异常后继续执行」分支**：`desensitize.py` 的 4 个 `except`（:224、:329、:369 与 `fetch` 的 :245/:270）全部 re-raise 或包成 `ChannelFailureError`，**一次都没用** `# ai-allow-swallow` 豁免通道（全文件 grep 零命中）；AST 守卫（`test_source_guards.py` 规则 6 扫 `GUARDED_FILES = ("service/desensitize.py", ...)`）保持绿。✅

### 1.4 裁定符合性

- **R2（失败与超时同归 `4003`）**：全部 6 个 reason 均走 `ChannelFailureError`（`code` 恒 `4003`）；`str(exc)` == `DEFAULT_MESSAGES[4003]`（实测），未被 reason 污染。✅
- **口径更正 (a)（终态只有 `FAILED` + `error_code`，MUST NOT `MANUAL_REVIEW`）**：本提交**零** `MANUAL_REVIEW` 写入（生产文件 grep 零命中）。✅（状态写入本体属 Task 3）
- **R14（日志层可分辨 / 用户可见 message MUST NOT 带内部细节）**：实现选 (a)，两条都做到 —— `_fail():161-164` 用 `_logger.error(..., extra={"reason": reason})` 落**真结构化字段**，同时用 `%s` 参数把 reason 写进日志正文（刻意冗余，报告 §7-1 已登记）；异常 `message`/`str(exc)` == 平台文案且**不含** reason（`test_failure_reasons_are_distinguishable:452-458` 两层都断言）。✅ 工单原文 `caught.value.reason` 的签名的确在原实现下跑不通——**这是工单缺陷，不是实现缺陷**，实现按追加式补齐。✅
- **不可逆与不留存（重点 D）**：无原图 bytes 落盘/落库/入日志（`desensitize` 只在栈上持有入参，`_fail` 不接收也不记录任何 bytes 或 `imageKey`——`_fail(reason)` 签名本身即证据）；`Image.new` + `paste` + `pnginfo=None` 使元数据**结构性**进不了输出（注释 :320-326 如实写了「`convert()` 实测会继承 `info`」这一被证伪的旧认知）。正面判据：`test_output_carries_no_metadata:207` 取**文件字节事实**（`DECLARATION_KEY_LITERAL.encode() not in stored`），并配反向证据 `test_declared_key_round_trips_when_a_writer_is_explicit:229` 排除「读法失效导致的假通过」；`test_redacts_declared_regions_irreversibly:197` 断言 `raw != stored`。✅
- **M1 只交付机制 + 确定性替身（重点 G）**：模块 docstring :8-21 逐字写明「三个实现都是 **M1 的确定性替身**」「真实的人脸 / 车牌模型在 M1 **未接入**」「真实 OSS 取图 **未接入**（台账 F4）」「把上面的声明串当契约也是错的」；`DeclaredRegionDetector` 类 docstring :214 复述。守卫用例 `test_module_docstring_declares_the_m1_gap:652`。全文件 grep「已上线/真实…已接入」零命中，**无任何读起来像「已做真实人脸检测」的表述**。✅
- **接线签名**：`run_cpu_bound[U](fn: Callable[[], U], *, executor)`（`task_runner.py:1360`）零参形态在 `test_cpu_pool.py:272` 用 `partial` 正确承载；`cpu_pool()`（:1343）带 `thread_name_prefix=CPU_THREAD_PREFIX`（:1356，值 `"aicore-cpu"`，:205）。✅
- **工程纪律**：测试内**零** `sleep`（`test_desensitize.py` / `test_cpu_pool.py` 新增段 grep 零命中，`test_sleep_exemption_counts.py` 绿）；期望值全部**字面量 + 注明出处**（`CHANNEL_FAILURE_CODE_LITERAL = 4003`、`DECLARATION_KEY_LITERAL`、`SINK_KEY_PREFIX`、`BLACK/WHITE`、`TASK_ID`），且有一处**刻意再造一份**（`DECLARATION_KEY_LITERAL` 与生产 `DECLARATION_KEY` 分开，再用 `assert DECLARATION_KEY == DECLARATION_KEY_LITERAL`（:204）把两侧钉在一起——这一条是**正面示范**）；默认段无 Redis/MySQL（本轮跑 `107 passed, 11 skipped in 1.04s`，纯离线）。✅
- **探针不留文件**：`git status --porcelain` 交付态为空（报告 §3 声称的 3 个探针确实已清）。✅

---

## 2. 任务质量（重点 A / B / E 详解）

### A（最高优先）——有没有新的「恒真假绿」：**有 1 条 Critical**

实现者报称做了 13 条变异自证。**逐类抽查结果**：

**A-1 结论：这次的主体判据是真的**，我按「把退化实现喂给主判据、看它是否变红」复现了一条关键变异（内存变异，未落盘）：

```
DeclaredRegionDetector  regions=1 (4,4)=(0,0,0) (15,15)=(255,255,255) (6,4)=(0,0,0) (7,4)=(255,255,255)
BlackBox(mutant)        regions=1 (4,4)=(255,255,255) (15,15)=(255,255,255) ...
```

即：一个「不看声明值、只涂固定框」的检测器经**真实 `desensitize`** 后，`test_redacts_declared_regions_irreversibly` 的像素断言**必然红**（`(4,4)` 白、`(6,4)` 白）。故主判据的判别力问题**只在下面这两条「判别力自证」用例本身**，不在主判据。

**[Critical] `tests/unit/test_desensitize.py:466-504` `test_declaration_parser_is_not_vacuous` 是恒真自证（自证只对着测试自己写的函数）**

- 位置：`test_desensitize.py:476`、`:501`、`:504`。
- 事实：该用例**从不调用被测对象**。它调用的是测试文件内自己写的退化解 `_would_cover_black_box`（:101-111，硬编码 `return width >= 2 and height >= 2`）与测试文件内自己重写的几何 `_covered_pixels`（:481-499，内联重写了 `x + width - 1` 的闭区间矩形）。断言 `_would_cover_black_box(left, size) == _would_cover_black_box(right, size)`、`_covered_pixels(left) != _covered_pixels(right)`、`len(...) == 9` 全部只由**这两个测试侧函数的输入**决定。
- 判别力判定：该用例**从不引用 `desensitize` / `_parse_declaration` / `_validate_regions` 的任何行为**（只 import 了模块级常量 `DECLARATION_KEY` / `MAX_IMAGE_PIXELS` 与 `RedactionRegion` 类型），因此 `desensitize.py` 的**行为变异对它完全不可见**。最直接的证据：把生产代码的 `region.x + region.width - 1`（`desensitize.py:357`）变异成 `+ width`（多涂一列一行，M8 那一类），其他用例会红，**本用例照样绿**——因为 :481-499 是测试侧自己重写的几何。这正是「恒真假绿」的定义形态：判据的断言对象是测试侧实现。docstring（:467-471、:501-503）却声称「退化解必然被判红」「本文件的遮盖断言失去判别力」——**这个声称没有被证明**。
  （限定：该用例自身的 `left`/`right` 两组区域确实能区分「固定框」与「按声明」，所以我不能说它「对任何变异都恒真」；问题在于**它证明的判别力属于测试侧重写的那份几何，而不属于被测对象**。）
- 违反：本任务纪律「本项目的接受标准 = 一条今天就能红的用例」；组内既有教训（Task 1 的 I-1「自证用例永不失败」）。
- 建议（二选一，改动量都很小）：① 把退化检测器**经真实 `desensitize`** 跑一遍，断言主判据形态的红（就是上面我跑的那个 probe，约 10 行）；或 ② 删掉本用例并在 docstring 里如实写明「判别力由报告 §5.1 的**一次性探针**承担，探针未入库、不可复核」。**MUST NOT** 保持现在的写法并继续声称它证明了判别力。

**[Important] `test_desensitize.py:507-527` `test_source_lookup_is_not_vacuous` 的自证段同样是测试侧自证（半真半假）**

- 位置：`test_desensitize.py:515-520`。
- 事实：`:515`/`:518` 两条「自证前提」断言的是测试自己写的 `_would_read_own_registry`（:114-121，硬编码 `return bool(registry)`），与生产代码无关；真正有判别力的部分在 `:522-527`（`real: ImageSource = InMemoryImageSource(registry)` + 未登记键必须抛 `image-source-missing`），但那部分证明的是「**真实现**符合判据」，**不是**「退化解会被判红」——而用例名与 docstring（:508-511「退化解……在第二组断言上必然失败」）声称的恰恰是后者。
- 严重度低于 A-1：因为它至少**引用了真对象**（把 `fetch` 退化成常量会让 `:524` 红）。但「退化解被判红」这一句仍是未证明的声称。
- 建议：与 A-1 同法处理（把退化 `fetch` 经真断言跑一遍，或如实改写 docstring）。

**[Important] 报告 §5.1 声称的 13 条变异**（`task-2-report.md:313-334`）**不可从交付物复核**：探针脚本已删、未入库，留下的只有汇总文本（`等效变异 | M1 … 2 passed`），**没有命令、没有断言上下文、没有 `git status` 前后对照的原始输出**。其中：
- 「变异是否打在真源码/真对象上」——报称是文件级替换并逐字还原（§5.1 末尾三项 `True`），与工作树干净、以及我抽查复现的 BlackBox 结果一致，**可以是可信的**；
- 但「判据与主判据是同一个函数对象而非重抄」在**入库的**两条自证用例上**不成立**（见 A-1/A-2），故报告「13 条全部符合预期」与仓库内可复核的证据之间存在缺口。
- 建议：控制者要求实现者把 A-1/A-2 的退化变异**作为常驻用例**补进 `test_desensitize.py`（成本约 15 行），这比任何报告文本都更强；或在报告里明确标注「§5.1 不可复核，仅过程记录」。

**A-3 阳性对照（未变异必须不抛/必须成立）——在位**：`test_source_returns_registered_bytes_unchanged:376`、`test_declared_key_round_trips_when_a_writer_is_explicit:229`、`test_cpu_pool.py:288`（直调版本 `ident == loop_thread`）、`test_decompression_bomb_guard_stays_on:609-618`（先证「护栏确实会拦这张图」，再证「输入本身没坏」）。这几条的形态是对的。✅

**A-4 逐类抽查「必然抛/必然不抛」**：除 A-1/A-2 外，未发现其它恒真形态。特别核对了三处「容易变成恒真」的地方，**都是真的**：
- `test_failure_reasons_are_distinguishable:441-444` 用**集合相等**（`{missing_reason, undecodable_reason} == {两个字面量}`）而不是「两个不等」——这比「不相等」强得多，能挡住「两个都变成同一串 new reason」。✅
- `test_decompression_bomb_guard_stays_on:583-587` 的 `2 * MAX_IMAGE_PIXELS + 1`（而不是 `+1`）有实测依据（Pillow 对「刚过线」只 warn），docstring 如实写了这一点。✅
- `test_desensitize_timeout_setting_is_registered_and_positive:645-649` 取 `Settings.model_fields` 的**声明**（`field.default`），`gt=0` 的行为证据放在 `test_config.py` 的 `INVALID_BOUNDS`——没有把 `gt` 的断言写成对常量现取。✅

### B——工单外的 `provider/errors.py`（+34/-10）：**必要，且行为未变**，判定 ✅（非 Important）

我把它当成「实现者声称的必要连带」逐条独立验证：

**① 是否真的必要 —— 是（实测，两条独立理由）**

- **运行期覆盖（真故障）**：`ProviderChannelFailureError` 的 MRO 实测为 `[本类, ProviderError, ChannelFailureError, AiCoreError, Exception, ...]`。我按**改前**的调用序列构造了一个等价类：
  ```
  ProviderError.__init__(...) → ChannelFailureError.__init__(self)
  ⇒ reason = None          （ChannelFailureError.__init__ 的默认 reason=None 覆盖了 ProviderError 刚写下的值）
  ```
  实测 `OLD-form reason = None`，而 `test_provider_errors.py` 的 `channel.reason == "http-500"` 会因此变红——与报告 §4.3 的「10 条用例红」一致。**结论：若不加这处连带，R14(a) 会打破既有判据。**
- **静态检查**：`ProviderError.reason: str` 与 `ChannelFailureError.reason: str | None` 在多继承下 mypy 报不兼容；`reason: str` 的**收窄重声明**（:128）是合法方向（Liskov 允许收窄）且如实反映构造参数必填 `str`。
- **追问「能不能不改它而达成 R14(a)」**：存在**两条**可行替代——(i) 反向调用顺序（`ChannelFailureError.__init__` 先、`ProviderError.__init__` 后）；(ii) `ChannelFailureError.__init__(self, reason=r)`。我实测了 (i)：`reason` 正确但 `message` 被 `ProviderError` 的 `f"[{provider}.{operation}] {reason}"` 覆盖（**改变既有 `str(exc)` 文案 ⇒ 不可接受**）；(ii) 可行但必须同时**绕过** `ProviderError.__init__`，与本实现做的事等价，却仍需要 mypy 收窄声明。⇒ **当前写法是三条路里唯一同时保住 `str(exc)` 文案与类型合法的**，判定为**必要连带**，不报 Important。

**② 行为有没有变化 —— 无（实测）**

| 维度 | 实测值 | 判定 |
|---|---|---|
| 业务码 | `4003` | 未变 |
| HTTP 状态 | `502`（本文件未触碰 `HTTP_STATUS_BY_ERROR_CODE`） | 未变 |
| 用户文案 `message` / `str(exc)` / `args` | `DEFAULT_MESSAGES[4003]`（`大模型或视觉 API 失败`） | 未变（**这是关键**：`AiCoreError.__init__(self, None)` 与改前 `ChannelFailureError.__init__(self)` 落到同一条 `DEFAULT_MESSAGES` 分支） |
| `provider`/`operation`/`reason` | `vendor-x`/`complete`/`http-500` | 取值同源同值 |
| `isinstance` × `ProviderError`/`ChannelFailureError`/`AiCoreError` | 全 `True` | 未变（MRO 未改） |
| `ProviderTimeoutError` / `ProviderCircuitOpenError` | **一行未改** | 未变 |

**③ 既有用例**：我跑了 `tests/unit/test_provider_errors.py`（+ `test_source_guards.py` + 两个新文件）`107 passed, 11 skipped`，绿；`test_provider_real.py` / `test_provider_guard.py` / `test_provider_mock.py` 按报告 §4.3 也绿（未重跑整套，符合评审纪律）。

⇒ **B：非必要之说不成立、行为未变 ⇒ 不报**。这一处连带处理得干净且注释如实（`:111-122`），是本提交里质量较高的部分。

### C——三条 fail-closed 语义：**真的 fail**（见 §1.3 表）✅，唯一空缺见 M-2

### D——原图不留存：**无任何路径保留/落库/入日志**，判据正面钉住 ✅（见 §1.4）

### E——CPU 池判据的强度：**断言线程名前缀** ✅

`test_cpu_pool.py:278` `assert name.startswith(CPU_THREAD_PREFIX)`，其中 `name` 来自 `_run` 内部 `threading.current_thread().name`（:268）——即「跑在哪个池里」**可判定**，不是「不在主线程」。配套：`:276` `seen == [ident]`（由被测函数自己报告线程，非测试外部猜测）、`:277` `ident != loop_thread`、`:288` 直调阳性对照。旁证：`test_cpu_pool_threads_carry_the_documented_prefix:410` 与 `cpu_pool` 的 `thread_name_prefix=CPU_THREAD_PREFIX`（`task_runner.py:1356`）。⇒ 对「落到 anyio 默认池」这种真实退化**会变红**。✅ 与重生成工单 Step 5 的要求逐字一致。

### F——`.env.example`（+5）：**合规** ✅

新增 `AICORE_DESENSITIZE_TIMEOUT_S=3.0`（:50，值型，非凭据）；无 `your_` 需求（模板开头 :2-3 的约定是「**占位符**一律 `your_` 前缀」，数值型配置如 `AICORE_AI_CALL_TIMEOUT_S=5.0` 同档，不需要）；无任何真实凭据/密钥（我在 diff 上按密钥正则族复核零命中，与报告 §3.8 第 4 项一致）；注释说明了「文档未规定数字 ⇒ 可标定项」的出处。✅

### G——文档化缺口：**写清了** ✅

见 §1.4「M1 只交付机制 + 确定性替身」。补充：`InProcessImageSink` / `InMemoryImageSource` 的类 docstring 各自复述了「M1 替身 / 真实对象存储未接入」；`RedactionRegion` 的 kind 注释与 `_KINDS` 都标注为 M1 确定性约定而非平台契约（`desensitize.py:68`「**不是**平台契约」）。**零处**读起来像真实检测已上线。✅

---

## 3. 发现清单（按严重度）

| # | 严重度 | 位置 | 违反条款（原文） | 发现 | 建议 |
|---|---|---|---|---|---|
| C-1 | **Critical** | `services/aicore/tests/unit/test_desensitize.py:466-504`（关键行 :476、:501、:504） | 纪律「本项目的接受标准 = **一条今天就能红的用例**」；§A 重点「凡『必然抛 / 必然不抛』的形态一律报 Important」 | `test_declaration_parser_is_not_vacuous` 是自证错位：只调用测试侧自写的退化解 `_would_cover_black_box`（:101-111）与测试侧重写的几何 `_covered_pixels`（:481-499），**不引用被测对象的任何行为**（例：`desensitize.py:357` 的 `x+width-1` 变异成 `+width` 时本用例照样绿）⇒ 它证明的判别力属于测试侧那份几何，而 docstring 声称它证明了「按声明遮盖」的判别力 | 把退化检测器**经真实 `desensitize`** 跑一遍并断言主判据形态（我实测：BlackBox 让 `(4,4)`/`(6,4)` 变白 ⇒ 主判据必红）；或删除该用例并把判别力如实记为「仅报告 §5.1 的一次性探针，不可复核」 |
| I-1 | **Important** | `tests/unit/test_desensitize.py:507-527`（关键行 :515、:518） | 同上 | `test_source_lookup_is_not_vacuous` 的「自证前提」两条断言只针对测试侧函数 `_would_read_own_registry`（:114-121）；「退化解必然失败」这句声称无证据（真正跑真断言的部分证明了真实现合规，而非退化解被判红） | 同 C-1；或改写 docstring 去掉未证明的声称 |
| I-2 | **Important** | `task-2-report.md:313-334`（§5.1） | 评审纪律要求判据可复核；报告作为交付物（随提交入库） | 13 条变异的**唯一证据是报告文本**：探针脚本已删、无命令、无断言上下文、无原始输出；而入库的两条「判别力自证」用例恰恰**不是**这种强度（C-1/I-1）。「13 条全部符合预期」这句话在仓库内不可验证 | 控制者要求把 C-1/I-1 的退化变异固化为常驻用例；或在 §5.1 显式标注「不可复核，仅过程记录」 |
| M-1 | Minor | `task-2-report.md:28` | — | 报告 §2 记「最终 HEAD = `d5efa155…`」，但交付态的 HEAD 是 `44bb424`（`git cat-file -t d5efa155` 存在，reflog 显示 `44bb424 HEAD@{3}: reset: moving to 44bb424`）。二者**代码树逐字相同**，差异仅在 `task-2-report.md` 自身（`git diff --stat 44bb424 d5efa155` = 该文件 2+/8-）⇒ 不影响被测代码，但报告 §2「核验请以 `git log -1` 的终止 SHA 为准」在当前交付态下指向另一个 SHA | 报告 §2 改记实际 HEAD `44bb424`，并注明「报告经控制者 reset 后被改回，报告内 SHA 只对应 amend 链当时的状态」 |
| M-2 | Minor | `src/aicore/service/desensitize.py:364-370` | 工单语义 2「源缺失 / 解码失败 / **重绘失败** ⇒ 失败」 | `image-redaction-failed` 这一档**只被结构守卫覆盖，没有任何行为用例**（报告如实承认未造出）。这不是缺陷，但该 reason 的判别力为零 | 在报告 §6.3 的「未做」清单里显式登记「重绘失败档无用例」；或在 `_fail` 设计上给出可注入的 save 失败点 |
| M-3 | Minor | `src/aicore/service/desensitize.py:302-303` | 工单（重生成版）Step 5 的接线口径 | `desensitize` docstring 仍写**旧版**调用形态 `run_cpu_bound(desensitize, raw, task_id=…, detector=…, sink=…, executor=…)`——这正是工单勘误里指出的「会直接 `TypeError`」的形态；工单已改、`test_cpu_pool.py:272` 用的是正确形态，只有这句文档停在旧版 | 改为 `run_cpu_bound(partial(desensitize, raw, task_id=…, detector=…, sink=…), executor=pool)` |

**无 Critical/Important 的其它面**：不可逆形态、元数据剥离、日志无 `imageKey`、无 Redis/MySQL、无 `sleep`、无新增依赖、`lint-imports` 4 契约 KEPT（`provider/errors.py` 的 import 仍指向 `core.errors`，未引入 service→provider 反向依赖）、提交不带 `[AI]` 前缀 —— 均符合。

---

## 4. 对工单 / 控制者工件的异议（不是实现缺陷）

1. **`task-2-brief.md:88/99` 的 `caught.value.reason` 在原签名下跑不通** —— 工单在实现者开工后被重生成，但**只修了 Step 5**（`afca139`→`40dc863` 的 diff 仅此一处），`reason` 这条仍是「假设存在」的形态，靠 R14 裁定兜住。**这不是实现缺陷**（实现按追加式补齐，工单断言照原样成立）。建议工单下一版把 R14 的裁定原文直接写进 `Interfaces` 段，避免后续任务重复踩。
2. **`task-2-brief.md:90` 的 `_pnginfo(...)` 是编造的夹具名**（与 R15 记录的三处同类），实现者按仓库实际改为 `PngInfo()` + `add_text` 并登记在报告 §6.1。**这不是实现缺陷**。
3. **验收句归属**：`tasks.md:61` 的验证句含「脱敏**超时拒绝**用例」与「脱敏**失败时 Provider 未被调用**」，而本任务工单 Step 3 明确「本函数自身不判超时」、Step 5 明确「调用点落在 Task 3 的处理器里」。⇒ 这两条**在架构上不可能由 Task 2 单独满足**，计划已把它们放进 `tests/api/test_ocr_pipeline.py`（计划 :455-465 逐字含 `spy_provider.calls == []` 与 `last_error_code == "4003"`）。Task 2 交付的是它们的**前置条件**（纯同步函数 + `partial` 形态 + 配置项 + 失败即抛且 sink 里不留对象）。**建议控制者在 Task 2 的台账里显式写「超时拒绝 / Provider 未被调用 两条验收句 → Task 3 收口」，以免最终验收时被误读为 Task 2 缺失。**
4. **为什么本任务没写「超时 ⇒ 4003」的行为用例**：报告 §5.2 的理由（真 `time.sleep` 触发超时会违反 sleep 纪律、且与既有 `await sleep` 超时判据重复）**成立**，我接受。但需注意：`desensitize_timeout_s` 在交付态**没有任何消费者**（处理器在 Task 3），故它现在的「可标定性」只是**声明级**的（`model_fields` + 边界），不是行为级的 —— 这属于任务切分的必然结果，登记即可。

---

## 5. ⚠️ 无法从 diff / 仓库判定

1. **报告 §5.1 的 13 条变异是否真如所述**（哪些文件、哪些行、pytest 原始输出）：探针与原始输出未入库，**无法判定**；我只能判定其中「入库的两条自证用例判别力不足」（C-1/I-1）与我自行复现的 BlackBox 变异结果。
2. **`image-redaction-failed`（重绘失败）在真实 Pillow 下是否可达**：未构造出触发条件，无法判定该分支是否「死代码」。
3. **报告 §3.6 的整段门禁读数**（默认段 `1359 passed / 13 skipped / 60 deselected`、集成段 `60 passed`、ruff/mypy/lint-imports）：按评审纪律**未重跑整套**；我只独立重跑了 `test_desensitize.py` + `test_cpu_pool.py` + `test_provider_errors.py` + `test_source_guards.py`（`107 passed, 11 skipped in 1.04s`）与若干内存探针。整套读数**未复核**。
4. `provider/errors.py` 改动对**本仓其它未跑文件**（如集成段里的 provider 相关用例）是否有连带影响：读 diff 判定为无（只动 `ProviderChannelFailureError.__init__` 与一条类型收窄），但**未重跑集成段**。
