# Task 2 修复轮 1 限定范围复审（`db7761c..3012262`）

> 复审者：第 5 组独立复审者（与实现者、上一轮评审者均无共享上下文）
> 区间：`db7761c..3012262`（修复提交 `472bb76`，父提交 = `db7761c`；报告提交 `3012262`，只改 `task-2-report.md`）
> 工作区：`D:\progrom\.worktrees\aicore-architecture`（分支 `feature/aicore-ocr-k01`）
> 输入：修复包 `review-db7761c..3012262.md`、`task-2-report.md`（含 §9）、`review-task-2.md`、`task-2-brief.md`
> 纪律：**只读**；未改任何被评审文件；未派子代理；未提交；临时探针脚本只在 `%TEMP%` 落地并**已删除**（本文件是本次复审唯一新增物）
> 旁注（非本复审产生）：`git status` 里 `M progress.md`（mtime 20:54:03，本复审期间由控制者写入 `+30`）与 `?? review-db7761c..3012262.md`（控制者的修复包）——两者都不是本复审者的改动。

**结论：六条全部 `ADDRESSED`；修复 diff 内无 Critical / Important 新破坏；4 条 Minor（证据卫生 1 条、措辞与断言清点 3 条），均不削弱判据强度。**

---

## 0. 变更规模（修正输入里的一处数字）

| 文件 | 实际（`git diff --numstat db7761c..3012262`） |
|---|---|
| `tests/unit/test_desensitize.py` | +850 / −415（用例 24 → 39） |
| `src/aicore/service/desensitize.py` | +6 / −3（只有 docstring） |
| `task-2-report.md` | +298 / −62 |

任务书写的「test_desensitize.py +1265/−480」中的 `1265` 是 `--stat` 的**图形宽度列**，不是新增行数（该数见 `review-db7761c..3012262.md:12`）。不影响判定。

---

## 1. 六条裁决

| # | 判定 | 一句话依据（位置） |
|---|---|---|
| **C-1** | **ADDRESSED** | 恒真假绿的 `test_declaration_parser_is_not_vacuous` 及其依赖的 `_would_cover_black_box` / 内联重写几何已整条删除（基点 `test_desensitize.py:466-504`），判据抽成唯一一份 `_assert_redaction_is_effective`（`test_desensitize.py:225-241`），主用例 `:856` 与真源码变异体 `geometry-over-cover` / `geometry-under-cover`（`:562-586` → `test_criteria_reject_their_mutants` `:759-781`）调用同一函数对象；我独立掏空该判据的像素断言后，**恰好**这两条变异体用例不再拒绝（探针 V1），只留单点断言时同样不拒绝（V1b）。 |
| **I-1** | **ADDRESSED** | `test_source_lookup_is_not_vacuous` 与 `_would_read_own_registry` 已删（基点 `:507-527`、`:114-121`），断言落在 `_assert_source_lookup_is_keyed`（`test_desensitize.py:333-346`：登记键原样取回 + 未登记键 `4003`/`image-source-missing`），由 `test_source_missing_fails_closed:1019` 与变异体 `source-lookup-not-keyed:673-678` 共用；探针复跑该变异体为 PASSED。 |
| **I-2** | **ADDRESSED** | 14 条变异 + 10 条判据常驻入库（`_MUTANTS:559-696`、`_CRITERIA:698-744`），锚点「恰好出现一次」自检（`_load_mutated_module:476-514`，失败抛**刻意非 `AssertionError`** 的 `MutationAnchorError:467-473`）；我按报告 §5.1 的命令原样复跑：`16 passed, 23 deselected in 0.48s`（见 §4）。残留证据卫生问题见 **N-1**（§5.1/§9.5 的读数来自 38 条用例的中间态）。 |
| **M-1** | **ADDRESSED** | 报告 §2（`task-2-report.md:25-61`）分别记本轮 `472bb76` / 首轮交付态 `9d02091` / 被评审修订 `44bb424`，交代了 `reset --soft` 的改写经过，并给出双向 `git diff --name-only` 证据；我独立复跑：`44bb424↔9d02091` 与 `9d02091↔db7761c` 在 `src`/`tests`/`.env.example` 上均**空输出**，`472bb76` 的父提交是 `db7761c`。 |
| **M-2** | **ADDRESSED** | **保留分支 + 补了可达用例**：`test_redraw_failure_fails_closed`（`test_desensitize.py:1022-1052`）在 Pillow 边界注入 `Image.Image.save` → `OSError`，断言 `4003` + `reason="image-redaction-failed"`；我的探针（§4-5）把生产源码的 `except (OSError, ValueError)`（`desensitize.py:372-373`）在内存里去掉后，`OSError` 直接逃逸到调用方（= `5000` 的口子）而该用例的 `caught is not None` 会红 ⇒ 该分支**有判据、判据有判别力**；`desensitize.py` 全文件只有 1 处 `.save(`，该 `except` 是保存期异常的唯一出口。 |
| **M-3** | **ADDRESSED** | `desensitize.py:300-308` 已改为 `run_cpu_bound(functools.partial(desensitize, raw_image, task_id=…, detector=…, sink=…), executor=pool)`，并写明「只收零参可调用」；我核对 `core/task_runner.py:1360` = `async def run_cpu_bound[U](fn: Callable[[], U], *, executor: Executor) -> U` 逐字相符，旧形态已无残留。 |

---

## 2. 四项必查

### ① 原始判据有没有被削弱 —— **没有**

方法：`git show db7761c:…/test_desensitize.py` 取出 24 条用例，做 AST 级「逐用例断言清单」对比（断言搬进 helper 会显示为缺失，故逐条人工归位），再逐条核对新位置。结论：

**基准判据全部保留：**

| 原判据 | 新位置 | 核对结果 |
|---|---|---|
| `test_redacts_declared_regions_irreversibly`（主判据） | `_assert_redaction_is_effective:225-241` + 主用例 `:850-863` | `regions==1`、`bytes_len==len(stored)`、`stored!=raw`、`image_key`、`DECLARATION_KEY==DECLARATION_KEY_LITERAL` **全部在场**；像素点**加强**：内点 1→7（`INSIDE_PIXELS:124` 含两条内边界 `(6,4)`/`(4,6)`）、外点 1→4（`OUTSIDE_PIXELS:127` 含两条外边界 `(7,4)`/`(4,7)`） |
| `test_missing_declaration_fails_closed` | `:896-919` | `code==4003` + `reason=="redaction-declaration-missing"` 在场（`pytest.raises` 改为 `try/except ChannelFailureError`，异种异常仍会逃逸成红） |
| `test_empty_declaration_fails_closed` | `:922-935` | reason 在场 |
| `test_malformed_declaration_fails_closed` | `:938-951` | `redaction-declaration-invalid` 在场 |
| `test_detector_returning_empty_sequence_fails_closed`（改名） | `_assert_detection_is_fail_closed:261-294` + `:954-962` | `code`+`reason`+「sink 里 MUST NOT 留下输出」三条全在 |
| `test_undecodable_image_fails_closed` | `:297-310` + `:1008-1010` | `code`+`image-undecodable` 在场 |
| `test_source_missing_fails_closed` | `:333-346` + `:1013-1019` | `code`+`image-source-missing` 在场，且**并入**了原 `test_source_returns_registered_bytes_unchanged` 的正向断言（`:339`） |
| `test_failure_reasons_are_distinguishable` | `:381-431` + `:1081-1088` | 逐条归位：恰好一条 ERROR、结构化 `reason` 非空、`reason in getMessage`、两种 reason **集合相等**且不同、`reason == exc.reason`、`message==str(exc)==DEFAULT_MESSAGES[4003]`、reason 不进 `message`/`str(exc)` —— **11 条一条不少** |
| `test_out_of_canvas_region_fails_closed` | `:313-330` + `:981-983` | `redaction-region-invalid` 在场 |
| `test_zero_sized_region_fails_closed` | `:965-978` | 在场 |
| `test_two_declared_regions_are_both_covered` | `:986-1000` | 4 条断言逐字保留 |
| `test_decompression_bomb_guard_stays_on` | `_png_beyond_the_bomb_limit:157-196` + `_assert_bomb_guard_is_enforced:359-378` | 「这张图确实被护栏拦下」(`assert bombed:188`)、`probe.size`、`reason==image-undecodable`、`MAX_IMAGE_PIXELS==Image.MAX_IMAGE_PIXELS` 全在 |
| `test_in_process_sink_keys_are_isolated_per_task` | `_assert_sink_keys_are_task_scoped:349-356` + `:1066-1068` | 3 条在场 |
| `test_in_process_sink_rejects_unknown_key` | `:1055-1063` | `desensitized-image-missing` 在场 |
| `test_desensitize_timeout_setting_is_registered_and_positive` | `:434-453` + `:1096-1102` | 原 2 条在场，**新增**「非正取值构造期被拒 2/2」「合法值可覆盖」⇒ **加强** |
| docstring / 签名 / dataclass / `RedactionRegion` 形状 4 条 | `:1105-1153` | 逐字未动 |

**被删/被放松的断言（3 处，均不承重，登记为 N-4/N-5）：**

1. 主判据的**前提**断言 `DECLARATION_KEY_LITERAL in image.info`（基点 `:201`）没有进 `_assert_redaction_is_effective`；等价物在 `_assert_metadata_is_stripped:252`（对输入字节）与 `test_declared_key_round_trips…:886`。声明若真的没进图，`desensitize` 会抛 `redaction-declaration-missing` 直接让判据**以异常形式红**，故不构成假绿（**N-4**）。
2. `test_declared_key_round_trips_when_a_writer_is_explicit` 丢了 3 条：`result.image_key == …`、`sink.image.startswith(b"\x89PNG")`、输出里无声明块（基点 `:262-264`）。前两条被主用例/`Image.open`+`getpixel` 隐式覆盖，第三条被元数据判据（更强的形态）覆盖；`_EchoSink` 这条端到端路径消失，但主判据走的是真 sink（**N-5**）。
3. 炸弹判据丢了 `MAX_IMAGE_PIXELS is not None and MAX_IMAGE_PIXELS > 0`（基点 `:624`）：被 `bomb_pixels = 2 * MAX_IMAGE_PIXELS + 1`（`None` 会直接 `TypeError`）与 `assert bombed` 蕴含（**N-5**）。

**结论：没有承重断言被删除或放松；本轮的大改没有出现「修 A 改坏 B」形态。**

### ② 变异是否打在真源码上、判据是否同一份 —— **是**

- **真源码**：`_SERVICE_ROOT = Path(__file__).resolve().parents[2]`（`test_desensitize.py:460-462`）解析到 `services/aicore/src/aicore/{service/desensitize.py, core/config.py}`。探针实测 `_DESENSITIZE_PATH == aicore.service.desensitize.__file__` → `True`，`_CONFIG_PATH == aicore.core.config.__file__` → `True`；`timeout-bound-not-positive` 打的正是生产 `config.py:399` 的 `Field(default=3.0, gt=0)`。
- **变异机制**：`_load_mutated_module:476-514` 读真源码 → 逐锚点替换（**每个锚点出现次数必须 == 1**，否则 `MutationAnchorError`；替换后与原文相同也炸）→ `compile()` + `exec()` 成假模块。`desensitize` 的变异体**不注册**进 `sys.modules`（避免顶掉真模块污染同进程其它用例），但沿用真模块名以便 `caplog` 过滤继续成立（`:486-490`）。
- **同一函数对象**：`_CRITERIA:698-744` 的适配器直接引用 §"判据的唯一实现"里的那批函数（不是重抄断言）。我做了 spy 实验：把模块级 `_assert_redaction_is_effective` 换成计数包装后，**主用例 `test_redacts_declared_regions_irreversibly` 与变异自证 `geometry-over-cover` 都经过同一包装**（命中 2 次）⇒ 二者确实是同一个函数对象，而非两份断言。
- **阳性对照**：`test_criteria_accept_the_unmutated_source:784-791` 对 10 条判据 + 真模块逐一执行，未变异 MUST NOT 抛。它**有判别力**：我把该判据改成「对真源码也红」后，这条对照用例立刻红（探针 §4-3）；这条也同时兜住「判据里的前提断言（如炸弹图确实被拦下）失效」这种假绿。
- **变异表不是自满足的**：掏空 geometry 判据的像素断言后，`geometry-over-cover` / `geometry-under-cover` 两条用例变成 `Failed: DID NOT RAISE AssertionError`（探针 §4-V1/V1b）⇒ 变异表的红来自判据本身，不是「一红俱红」。

### ③ 清单守卫不能冒充行为判据 —— **没有冒充；自我标注足够，建议收紧一处措辞**

- 位置：`test_every_criterion_has_a_mutant:794-802`。它只做一件事：`set(_CRITERIA) - {变异体的 criterion_id}` 为空。**全文件、报告 §5.1、§9.6 三处都没有声称它证明行为判别力**（`:795` 逐字写「清单守卫，不是行为判据」；§9.6 表格标 ⚠️ 并写明「**不声称**任何行为判别力」）。⇒ 不构成新的恒真假绿。
- 它的失败方向也是安全的：变异表里的 `criterion_id` 打错 → `_CRITERIA[criterion_id]` 直接 `KeyError`（`:779`）而不是静默漏检。
- **建议收紧（N-3，Minor）**：守卫的措辞是「每条判据」，但代码范围只是 `_CRITERIA` 的 10 条；修复轮新增的 `test_redraw_failure_fails_closed`（M-2 的判据）**不在** `_CRITERIA` 里 ⇒ 它没有变异体，而 §5.1 第 4 条又写作「每条判据都至少有一条变异体在检它」。建议把措辞限定为「`_CRITERIA` 表里的每条判据」，或在报告里显式登记「不在变异表内的判据清单」。

### ④ M-2 的处置 —— **保留分支 + 补了可达且有判别力的用例**

- 形态：`monkeypatch.setattr(Image.Image, "save", _boom)`（`test_desensitize.py:1038`），造图在打桩**之前**（`:1033`），断言 `ChannelFailureError` + `code==4003` + `reason=="image-redaction-failed"`（`:1050-1052`）。
- 「是不是硬造」：这是**标准的边界故障注入**——重绘失败的真实成因（磁盘满 / 编码器内部错误）离线不可控，而 stub 打在 **Pillow 的 `Image.save`** 上、验的是我们这一侧「任何保存期异常都必须映射成 `4003`」的行为，不是在造一条生产上不可能走到的路径。判据的判别力我已独立验证：去掉 `desensitize.py:372-373` 的 `except (OSError, ValueError)` 后，`OSError` 逃逸出 `desensitize`（正是 `5000` 的形态），该用例的第一条断言必红；把 reason 改掉则第三条断言红。
- 「若删分支会不会逃逸 5000」：保留分支是对的。`desensitize.py` 里 `.save(` 只出现 1 次，其异常**没有**第二处捕获点 ⇒ 删掉该 `except` 就是让保存期异常直接变成本服务的未预期异常。报告 §9.4 的论述成立。

---

## 3. 修复 diff 内的新破坏

**Critical / Important：无。**
Minor：4 条（均不改变任何判据的强度或方向）。

| # | 严重度 | 位置 | 依据 |
|---|---|---|---|
| **N-1** | Minor（证据卫生） | `task-2-report.md:655-661`、`:676-678`、`:363` | §9.5 的三处「原始输出」来自**中间态**而非交付树：我实跑 `tests/unit/test_desensitize.py tests/unit/test_cpu_pool.py` = **49 passed**（39+10），而报告写 `48 passed`；§5.1 写「collected 38 items / 22 deselected」，最终树是 **39**（我复跑同一 `-k` ⇒ `16 passed, 23 deselected`）；`1359 + 15 = 1374 ≠ 1373`。38+10=48、1359+14=1373 自洽，说明这两条读数是加 M-2 用例**之前**取的。判据/代码不受影响（命令可复跑，我已复跑），但「原始输出 = 交付态」这一点与 M-1 要求的同一性纪律不一致。 |
| **N-2** | Minor（可维护性） | `test_desensitize.py:476-514`、`:553-555`；`desensitize.py:161-163` | 变异锚点把测试耦合到生产源码的**逐字排版**。`ruff 0.16.7 format --check` 显示 `desensitize.py` 会被重排（2 处 hunk，其中 `_logger.error(\n "…%s", reason, extra=…)` 会被并成一行）⇒ 一旦有人跑 `ruff format`，`_LOG_CALL_ANCHOR` 失配、`reason-not-structured` 直接 `MutationAnchorError`。方向是安全的（**炸而不是静默退化**，且 `:468-472` 已说明这是刻意的），项目也没有 `ruff format` 门（无 `.github/`、`pyproject.toml` 无 `[tool.ruff.format]`），且基点的 `desensitize.py` 本就 `format --check` 不合规 ⇒ 今天不红，登记为脆弱点即可。 |
| **N-3** | Minor（措辞） | `test_desensitize.py:794-802`；`task-2-report.md:348`、`:692` | 见 §2③：守卫与报告把「每条判据」用在只覆盖 `_CRITERIA`（10 条）的检查上，而新增的重绘判据（`:1022-1052`）不在表内、无变异体。 |
| **N-4** | Minor（断言清点） | 主判据 `test_desensitize.py:225-241`（基点 `:201`） | 「输入里确有声明块」这条前提断言未进主判据；等价物在 `:252` / `:886`，且声明缺失会让主判据以异常形式红 ⇒ 无假绿，只是前提不再由主判据自证。 |
| **N-5** | Minor（断言清点） | `:871-888`（基点 `:262-264`）、`:378`（基点 `:624`） | `test_declared_key_round_trips…` 少 3 条断言（被主用例/元数据判据/`Image.open` 隐式覆盖）；炸弹判据少 `MAX_IMAGE_PIXELS > 0`（被 `2*MAX+1` 与 `assert bombed` 蕴含）。 |

---

## 4. 独立取证记录（命令与原始输出，探针已删）

`$py = D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`（`$env:PYTHONUTF8='1'`，cwd = `services\aicore`）。

```
> $py -m pytest tests/unit/test_desensitize.py -o addopts="" -q
  39 passed in 0.77s
> $py -m pytest tests/unit/test_desensitize.py -o addopts="" -q -k "mutant or unmutated or criterion"
  16 passed, 23 deselected in 0.48s          （复现报告 §5.1 的选择集；总数 39 ≠ 报告里的 38）
> $py -m pytest tests/unit/test_cpu_pool.py -o addopts="" -q
  10 passed in 0.33s
> $py -m pytest tests/unit/test_desensitize.py tests/unit/test_cpu_pool.py -o addopts="" -q
  49 passed in 0.96s                         （报告 §9.5 写 48 —— 见 N-1）
> $py -m pytest tests/structural/test_source_guards.py -o addopts="" -q
  62 passed, 11 skipped in 0.11s
> $py -m ruff check tests/unit/test_desensitize.py src/aicore/service/desensitize.py
  All checks passed!
> git diff --name-only 44bb424 9d02091 -- services/aicore/src services/aicore/tests services/aicore/.env.example
  （空）
> git diff --name-only 9d02091 db7761c -- services/aicore/src services/aicore/tests services/aicore/.env.example
  （空）
```

一次性内存探针（`%TEMP%`，已删）关键输出：

```
== 0. 锚点指向的文件是不是真源码 ==
  _DESENSITIZE_PATH == 生产模块 __file__ : True
  _CONFIG_PATH       == 生产 config     : True
== 1. 变异表未改动状态下仍然有效 ==
  geometry-over-cover / geometry-under-cover / source-lookup-not-keyed: 判据拒绝了变异体
== 2. 掏空 geometry 判据的像素断言 ==
  V1(掏空)  geometry-over-cover : Failed: DID NOT RAISE AssertionError
  V1(掏空)  geometry-under-cover: Failed: DID NOT RAISE AssertionError
  V1b(单点) geometry-over-cover : Failed: DID NOT RAISE AssertionError
  还原后                        : 判据拒绝了变异体
== 3. 阳性对照有判别力 ==（把判据改成对真源码也红 ⇒ 对照用例正确地红了）
== 4. 同一函数对象 == spy 被调用次数 = 2（主用例 1 次 + 变异自证 1 次）
== 5. M-2 ==
  删除 except: escaped=OSError('探针注入：保存失败')  ⇒ 用例的 `caught is not None` 会红
  改 reason  : escaped=ChannelFailureError reason='x'
== 7. 规模 == _CRITERIA=10  _MUTANTS=14  未被覆盖的判据=[]  指向未知判据的变异=[]
```

---

## 5. ⚠️ 无法从 diff 判定

1. **整套门禁读数未复核**：按纪律未重跑整套。报告 §9.5 的默认段 `1373`（而非 1374）与集成段 `60` 未复核，其中默认段可由 `1359 + 15` 算术推断为 **1374**（与 N-1 同源）。
2. **`image-redaction-failed` 在无桩的真实环境下能否自然触发**（磁盘满 / 编码器错误）：未能离线构造；本轮判据建立在 Pillow 边界的打桩上（这一点报告 §9.4 措辞已如实说明），故「真实可达性」仍是**未证**，只是分支不再无判据。
3. **`ruff format` 若被引入为门禁**会对 N-2 的锚点造成什么（我实测的是 `ruff 0.16.7` 当前行为，未评估 CI 侧策略）。

---

## 6. 范围外观察（不属于本轮结论）

1. `progress.md` 在本复审期间被控制者写入（20:54:03，`+30`）——与本复审无关，我一次未碰。
2. 上一轮评审 §1.2/§2 已裁定的工单外改动（`core/errors.py`、`provider/errors.py`、`tests/unit/test_config.py`、`.env.example`）本轮 diff 未触碰，**未复评**。
3. 首轮报告 §4「`provider/errors.py` 必要连带」与本轮无关，未复评。
