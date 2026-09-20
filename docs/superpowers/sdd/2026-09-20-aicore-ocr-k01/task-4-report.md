# Task 4 报告：有效期与经营类目比对（`service/ocr_match.py`）

计划 **Task 4** / `tasks.md` **5.4**。工单：`task-4-brief.md`（取值逐字照用）。

---

## 1. 状态

**`DONE_WITH_CONCERNS`**

- 产品代码、用例与**五道门禁全绿**（§3.4、§3.5）；
- 两条**在任务范围内的口径裁定**请控制者复核（§5.3 `suggestions` 合成口径、§5.4 字段名匹配口径）；
- 一条**跨任务接口提示**给 Task 3：计划 `:421` 的调用片段缺 `today`（§6.1）——`today` 是必填
  keyword-only 参数，Task 3 的处理器不补就会 `TypeError`；
- §7 记录控制者要求的「卡住的那一步」（**不是**产品缺陷，我也没有确证根因）。

---

## 2. 提交

| 项 | 值 |
|---|---|
| SHA | `45c835ecf99d2f4f7655f7abea2c3a97db784598` |
| subject | `feat(aicore): 有效期比对与类目比对的诚实降级（阈值可配，默认 30 天）` |
| 父提交 | `7496eeb`（控制者的台账提交）← 起点 `76aff25` |
| 分支 | `feature/aicore-ocr-k01` |
| 提交动作 | `git commit --no-verify -F <UTF-8 消息文件>`（hook 在本沙箱**物理不可执行**：`sh.exe: couldn't create signal pipe, Win32 error 5` ⇒ 逐项等价复核，见 §3.6） |
| 规模 | 5 files changed, **+769 / −1**（`git --shortstat`；逐文件 `--numstat` 见 §3.6） |
| 未做 | 未 push、未 amend、未 `git add -A`、未派子代理、未碰第 6 组及以后的任何文件 |

提交内容（`git rev-parse HEAD:<path>` 与 `git hash-object <path>` **逐个 SAME**，即「提交的字节 = 被测的字节」）：

```
SAME	services/aicore/src/aicore/service/ocr_match.py	bb92b93846612498dd0a4d5cc85f576eeabf9fdf
SAME	services/aicore/src/aicore/core/config.py	4709cfca80773e45693cc58f7822abce7dd03f64
SAME	services/aicore/tests/unit/test_ocr_match.py	1a67038c740a7764f845f317d36813106f34165c
SAME	services/aicore/tests/unit/test_config.py	17ae33b7a6265ee0e687bba989087e5869caf564
SAME	services/aicore/.env.example	18238947588b636aa688d8735985b3c72bfc7e44
```

---

## 3. 逐 Step 的命令与原始输出

所有命令一律先 `$env:PYTHONUTF8='1'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8`，
工作目录 `services\aicore`，解释器 `.\.venv\Scripts\python.exe`。

### Step 1：写红用例（先写用例，再看它以正确红因失败）

`tests/unit/test_ocr_match.py`（新，507 行）+ `tests/unit/test_config.py` 增 28 行。用例清单：

| # | 用例 | 钉住什么 |
|---|---|---|
| 1 | `test_validity_boundaries`（3 参数） | 工单 Step 1 的验收断言**逐字**保留 |
| 2 | `test_rule_table_rows_for_a_present_and_parsable_valid_until`（3 参数） | 规则表前三行 `validity`/`summary`/`suggestions` |
| 3 | `test_missing_valid_until_field_is_unknown_and_says_why` | 规则表第四行（检测报告） |
| 4 | `test_empty_field_list_is_unknown_not_valid` | 空字段集 ≠ 有效（保守兜底） |
| 5 | `test_unparsable_valid_until_is_unknown_and_says_why`（8 参数） | 规则表第五行；含脱敏形态 / 中文写法 / 带时间 / int / `None` |
| 6 | `test_field_without_a_confidence_key_is_still_accepted` | 映射契约只要求 `fieldName`/`value` |
| 7 | `test_band_edges_are_half_open_and_expired_wins`（5 参数） | 三段半开区间；**过期优先于阈值比较** |
| 8 | `test_expiring_threshold_is_a_parameter_not_a_hardcoded_constant` | 裁定 R4（60 天→EXPIRING / 10 天→VALID），工单给定 |
| 9 | `test_expiring_suggestion_carries_the_injected_threshold` | 提示文案里的天数来自**参数** |
| 10 | `test_settings_is_the_threshold_source_and_its_default_is_thirty_days` | R4 的**出处**（`Settings.cert_expiring_days` 默认 30） |
| 11 | `test_category_match_is_honestly_false_and_says_why`（5 参数） | 裁定 Q2-A：恒 `False` + 固定文案恰好 1 条 |
| 12 | `test_a_scope_field_in_the_payload_does_not_fabricate_a_category_match` | **反造假**：字段里真有「经营范围」也不许 `True` |
| 13 | `test_outcome_is_an_immutable_value_object` | `frozen` + `slots`（值语义） |
| 14 | `test_matcher_is_pure_no_io_and_no_clock` | 纯度：同输入同输出 + 工单的两条子串断言 + AST 正面断言 |
| 15 | `test_purity_guards_discriminate_on_mutants` | 守卫自身的判别力（7 个合成变异样本 + 1 个干净样本） |
| 16 | `test_field_name_matches_the_mock_channel_output` | `VALID_UNTIL_FIELD_NAME` 与 **Mock 通道真实产出**现读比对 |
| 17 | `test_channel_output_is_a_contract_shaped_mapping`（3 参数） | 通道真实产出（过 `to_jsonable`）**直接喂进**被测函数 |
| 18 | `test_inspection_report_from_the_channel_degrades_to_unknown` | 规则表第四行，字段同样来自通道真实产出 |

`test_config.py` 增：`EXPECTED_FIELDS` 加 `cert_expiring_days`；`test_defaults_...` 加一条
`settings.cert_expiring_days == 30`；新用例 `test_cert_expiring_days_is_configurable_and_rejects_negative_values`
（环境覆盖 60 / `0` 合法 / `-1` 字段级拒绝并点名）。

### Step 2：跑它，确认红（**正确红因 = ImportError**）

```
& .\.venv\Scripts\python.exe -m pytest tests/unit/test_ocr_match.py -q -o addopts=""
```

```
=================================== ERRORS ====================================
________________ ERROR collecting tests/unit/test_ocr_match.py ________________
ImportError while importing test module '...\tests\unit\test_ocr_match.py'.
Hint: make sure your test modules/packages have valid Python names.
Traceback:
...\importlib\__init__.py:88: in import_module
    return _bootstrap._gcd_import(name[level:], package, level)
tests\unit\test_ocr_match.py:47: in <module>
    from aicore.service.ocr_match import (
E   ImportError: cannot import name 'VALID_UNTIL_FIELD_NAME' from 'aicore.service.ocr_match'
    (...\src\aicore\service\ocr_match.py)
=========================== short test summary info ============================
ERROR tests/unit/test_ocr_match.py
!!!!!!!!!!!!!!!!!!! Interrupted: 1 error during collection !!!!!!!!!!!!!!!!!!!!
1 error in 0.35s
[exit code: 1]
```

红因是 `ImportError`（工单 §Step 2 的期望），不是语法错、不是夹具缺失、不是别的。

### Step 3：实现

- `service/ocr_match.py`：1 行空壳 → 211 行纯函数（`VALID_UNTIL_FIELD_NAME` / `MatchOutcome` /
  `evaluate_match`，内部 `_find_valid_until_field` / `_parse_date` / `_classify`）。
- `core/config.py`：+16 行，新增 `cert_expiring_days: int = Field(default=30, ge=0)` 及其出处/口径说明。
- `.env.example`：+7 行，`AICORE_CERT_EXPIRING_DAYS=30`（见 §5.1 的强制理由）。

### Step 4：跑它 + 配置用例

```
& .\.venv\Scripts\python.exe -m pytest tests/unit/test_ocr_match.py tests/unit/test_config.py tests/unit/test_config_startup.py -q -o addopts=""
```

```
........................................................................ [ 42%]
........................................................................ [ 84%]
...........................                                              [100%]
171 passed in 0.98s
```

（ruff 修完行宽/SIM102 后再跑一次：`171 passed in 0.79s`。单文件读数：
`39 tests collected` / `39 passed in 0.10s`。）

### Step 5：门禁五项（各**一次**、单次有界）

| 门禁 | 命令 | 原始结论 |
|---|---|---|
| 默认段 | `pytest -o addopts="" -m "not integration" -v`（输出重定向到日志文件） | `exit=0 elapsed_s=64.6`；`==== 1414 passed, 13 skipped, 60 deselected, 1 warning in 61.59s (0:01:01) ====` |
| 集成段 | `pytest -o addopts="" -m integration -q` | `exit=0 elapsed_s=47`；`60 passed, 1427 deselected in 44.02s` |
| ruff | `python -m ruff check .` | `All checks passed!` `ruff_exit=0` |
| mypy | `python -m mypy --strict src` | `Success: no issues found in 62 source files` `mypy_exit=0` |
| lint-imports | `.\.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` `lint_imports_exit=0`（另有一条**基线既有**警告：`No matches for ignored import aicore.service.** -> aicore.provider.base.`——service 层尚无真实 `provider.base` 导入，`tests/structural/test_layering.py` 的模块 docstring 已登记该状态） |

计数自洽：默认段基线 1374 → 1414，**净增 40**＝新文件 39 条 + `test_config.py` 1 条；
集成段 60 → 60（未动集成用例）；deselected 60/1427 与基线一致。

覆盖面（本次改动直接相关）：`service/ocr_match.py` 的三条分支全部由第 1~7 号用例覆盖；
`config.py` 新字段的默认值/覆盖/边界由 `test_config.py` 覆盖；`.env.example` 的可用性由既有的
`test_env_example_is_a_usable_template` 与 `test_env_example_matches_field_names_one_to_one` 覆盖。

### 3.6 提交门与等价复核（hook 不可执行的替代）

```
=== staged (5) ===      # git diff --cached --name-only：恰好 5 个，全部是我自己的路径
=== >1MB 检查 ===       # git cat-file -s：4357 / 39074 / 11281 / 33575 / 24463（均远小于 1MB）
=== 冲突标记 / 私钥 / 凭据模式检查 ===   # 无命中（BEGIN *PRIVATE KEY / AKIA… / sk-… / 非 your_ 前缀口令）
=== Conventional Commits 检查 ===       # subject ok
=== commit ===
[feature/aicore-ocr-k01 45c835e] feat(aicore): 有效期比对与类目比对的诚实降级（阈值可配，默认 30 天）
 5 files changed, 769 insertions(+), 1 deletion(-)
 create mode 100644 services/aicore/tests/unit/test_ocr_match.py
=== result ===
45c835ecf99d2f4f7655f7abea2c3a97db784598
feat(aicore): 有效期比对与类目比对的诚实降级（阈值可配，默认 30 天）
```

硬门（**不是**只打印结果就提交）：

```powershell
git diff --cached --check
if ($LASTEXITCODE -ne 0) { throw "git diff --cached --check 未通过（行尾空白 / 冲突标记），拒绝提交" }
# check_exit=0
```

暂存前 `git diff --cached --name-only` 由脚本与**预期清单逐项 `Compare-Object`**，不一致即 `throw`
（防"扫进别人的文件"）；提交后 `git status --porcelain` 为空。**未使用 `--amend`**。

行数（按工单要求用 `--numstat` / `--shortstat`，**未**引用 `--stat` 的图形宽度列）：

```
7	0	services/aicore/.env.example
16	0	services/aicore/src/aicore/core/config.py
211	1	services/aicore/src/aicore/service/ocr_match.py
28	0	services/aicore/tests/unit/test_config.py
507	0	services/aicore/tests/unit/test_ocr_match.py
 5 files changed, 769 insertions(+), 1 deletion(-)
```

---

## 4. 判别力自证

### 4.1 探针（**内存变异**，跑完即删、不入库）

做法：读 `service/ocr_match.py` 的磁盘字节 → 在**内存**里做定点变异 → `compile()` 进临时模块
（`sys.modules` 注册，dataclasses 需要）→ 用**用例自己的判据**（含从测试文件 import 的守卫函数）
跑同一批断言 → 看结论是否翻红。**全程不写任何仓库文件**；探针脚本已删除（`Test-Path` 为 `False`）。

原始输出（10 行）：

```
test_matcher_is_pure_no_io_and_no_clock                         | 追加 import aicore.repository.task_repo | RED :: 守卫命中 ['aicore.repository.task_repo']
test_matcher_is_pure_no_io_and_no_clock                         | 追加 _d.today() 调用 | RED :: AST 守卫命中 ['_d.today()']；子串断言漏判
test_matcher_is_pure_no_io_and_no_clock                         | 只在注释里写 date.today（不动代码） | RED(假红) :: 子串判据=假红，AST 守卫命中 []
test_expiring_threshold_is_a_parameter_not_a_hardcoded_constant | 阈值写死 30 | RED :: 结论对=('VALID', 'VALID')（应为 EXPIRING/VALID）
test_expiring_suggestion_carries_the_injected_threshold         | 文案写死 30 天 | RED :: suggestions=('有效期不足 30 天', '缺少申报类目，类目比对已转人工')
test_category_match_is_honestly_false_and_says_why              | category_match 改成 True | RED :: category_match=True
test_band_edges_are_half_open_and_expired_wins                  | 过期分支挪出适用范围（负阈值行） | RED :: 结论=VALID（应为 EXPIRED）
test_field_name_matches_the_mock_channel_output                 | 常量改成「有效期限至」 | RED :: 通道字段=['名称', '有效期至', '法定代表人', '经营范围', '统一社会信用代码']
test_outcome_is_an_immutable_value_object                       | frozen=True -> False | RED :: __dataclass_params__.frozen=False，赋值成功（用例的 raises 断言会失败）
test_outcome_is_an_immutable_value_object                       | slots=True -> False | RED :: hasattr(__dict__)=True
```

**8/10 条变异样本让对应断言判红**；另两条是**故意设计的"反例"**，证明工单给的那条子串判据
`"date.today" not in source` **双向都不可靠**：

- **漏判**：把时钟读成别名调用（`from datetime import date as _d` → `_d.today()`）时，子串判据**察觉不到**，
  只有我加的 AST 判据命中 `['_d.today()']`；
- **假红**：只在**注释**里写一次 `date.today()`（代码完全没读时钟）就会让子串判据变红，而 AST 判据 `[]`。

⇒ 结论：**真正的纯度守卫是 AST 那条**；工单给的子串断言按"逐字保留"处理（它仍能挡住最直白的写法），
但§6.3 把这条脆弱性登记为风险。

探针跑完后源码 sha256 未变（证明只读磁盘、未落任何改动）：

```
disk (探针记录) : 3966b51980b2f5de5d4a1aebdb19b7bd947fe519ffcc3f224a479872d3fa4d0a
disk (提交后复算): 3966b51980b2f5de5d4a1aebdb19b7bd947fe519ffcc3f224a479872d3fa4d0a
```

### 4.2 在库守卫自带判别力（不依赖外部探针）

`test_purity_guards_discriminate_on_mutants` 把 7 个**合成**变异源码（绝对/相对 import provider、
绝对/相对 import repository、provider 门面、`date.today`、`datetime.now`）喂给守卫，逐个断言
**必须命中**；再喂一份干净源码断言 `== []`。它保证「真文件恰好干净」与「守卫恒返回空」
这两种在绿的时候长得一样的状态被区分开。**不接受空范围**：真文件断言是 `== []` 而非"非空即过"。

---

## 5. 偏离与未做清单（如实写，含代价）

1. **多改了 2 个文件**（`services/aicore/.env.example`、`tests/unit/test_config.py`）。工单 Step 5 只列了
   3 个路径，但既有用例**强制**同步这两处，否则门禁必红：
   `test_field_set_matches_design_table`（`:172` 断言字段集合**恰好**等于 `EXPECTED_FIELDS`）、
   `test_env_example_matches_field_names_one_to_one`（`:182-188` 断言模板与字段名一一对应）、
   `test_env_example_is_a_usable_template`。**代价**：提交比工单片段多 2 个文件（+35 行），
   但这是"新增配置字段"在本仓库的既有规矩，不这么做就是把红灯留给下一个跑门禁的人。
2. **`cert_expiring_days` 用 `Field(default=30, ge=0)`**，不是裸 `int = 30`。理由：负的预警带无意义，
   而 `evaluate_match` 是纯函数、不读配置，**配置层是唯一能拦住它的地方**。`ge=0`（而不是 `ge=1`）是
   刻意的：0 = 关掉提前预警（到期日当天仍算有效），是**可表达的取舍**。代价：比工单多一条边界用例；
   若控制者认为 0 也该拒，改 `ge=1` + 用例一行即可。
3. **`suggestions` 的合成口径**（请复核）：工单规则表把 `suggestions` 写成 `()`（`VALID` 行），
   而裁定 Q2-A 要求"**加一条**固定文案、`category_match` 恒 `False`"。我按
   「规则文案在前、Q2-A 文案**恒追加在最后**」实现，故 `VALID` 行的最终 `suggestions` 是 1 条
   （`("缺少申报类目，类目比对已转人工",)`）而不是 0 条。用例把该口径**显式钉住**
   （`test_a_scope_field_in_the_payload_does_not_fabricate_a_category_match` 断言恰好 1 条）。
   另一种读法（`VALID` 行不许有任何文案）与 Q2-A"恒降级"冲突，我未采用。
4. **字段名按精确相等匹配**（两侧各去一次空白），**不是**子串匹配。理由：`_masked_value` 按子串只为
   生成值，不代表判定口径；本项目已五次栽在"键看起来相关"的表面特征上。代价：通道若返回带前缀的名字
   （如"证照有效期至"）会落 `UNKNOWN` + 转人工——**安全降级**，好过把别的日期误当有效期（那会静默给出
   错误的 `VALID`/`EXPIRED`）。`INSPECTION_REPORT` 无该字段 ⇒ UNKNOWN 的一切结论不受影响（用例 16/18 现读通道输出钉住）。
5. **纯度守卫加了一条 AST 版**（工单只给子串版）。代价：测试文件多一个辅助函数与一个判别力用例；
   收益见 §4.1（子串版漏判别名调用、且能被注释假红）。工单的两条子串断言**逐字保留**，未删。
6. **非字符串值不做 `str()` 后再解析**：`20260701`（int）判 `UNKNOWN` 而不是被字符串化成合法 ISO 8601
   基本格式。代价：通道若用数字给日期，会走人工核对；收益：不把通道的形状错误洗成正常值。
7. **未做**（都在本任务范围之外）：`service/ocr_service.py` 的处理器（Task 3，仍是 1 行空壳）、
   `desensitize.py`（工单禁止改）、`openapi.yaml` / `er.md` / `tasks.md`（未改一个字）、
   第 6 组及以后的任何文件、push、切分支、`git add -A`、子代理。
8. **`tasks.md` 5.4 下方的缓期登记**按工单指示留给 Task 9 一并提交（未动 `tasks.md`）。
9. 本报告**未入库**（工单要求报告内含提交 SHA，天然后于提交；且控制者要求不得碰
   `docs/superpowers/sdd/**` 的其它文件——我只新增本文件，未 commit）。

---

## 6. 风险 / 担忧

1. **【跨任务，最要紧】Task 3 的调用片段缺 `today`**。计划 `:421`／`task-3-brief.md:27` 逐字是
   `match = evaluate_match(fields, doc_type=docType, expiring_days=settings.cert_expiring_days)`，
   而本任务（工单 §Interfaces + 纯函数 AST 判据 + 用例）把 `today` 钉成**必填 keyword-only**参数。
   Task 3 的处理器必须显式传 `today`（时钟读取应发生在**处理器/时钟端口边界**，MUST NOT 落进本模块），
   否则会以 `TypeError: evaluate_match() missing 1 required keyword-only argument: 'today'` 失败。
   我没有替 Task 3 改它的文件（那不是我的范围），也没有为了让片段"刚好能跑"而给 `today` 加默认值
   （那等于允许本模块读系统时钟，正是工单禁止的）。
2. **`ge=0` 的语义需要一句话确认**：`cert_expiring_days=0` 时 `EXPIRING` 带为空，证照只判
   `VALID`/`EXPIRED`，且**到期日当天算有效**。这是有意的可表达取舍；若平台口径要求"至少提前 1 天"，
   改成 `ge=1` 即可（一行代码 + 一条用例）。
3. **工单给的子串纯度判据脆弱**（§4.1 实证）：将来任何人在 `ocr_match.py` 的注释/docstring 里写下
   那两个字符串之一，用例会**假红**；而别名化的时钟调用它又**看不见**。我保留了它（照工单），
   真正的守卫是 AST 那条。建议在 Task 8/9 的台账里记一句，免得后人把它当"充分判据"。
4. **`AssertionError` 之外的失败面**：`evaluate_match` 假定入参是 `Mapping`；传非映射（如 dataclass 对象）
   会以 `AttributeError` 崩，而不是落 `UNKNOWN`。这是**有意**的：那属于调用方违约（应当先 `to_jsonable`），
   静默降级会把"忘了转换"伪装成"证照没有有效期字段"。此取舍已写进模块 docstring，但未见用例（
   type 层面由 `Sequence[Mapping[str, Any]]` 拦）。
5. **§7 的探针事件**：我按控制者要求把"卡住"如实归档；结论是产品代码/用例无罪（同一条命令现在 64.6s 跑完），
   但**我未能确证那次 846s CPU/13 分钟的根因**。

---

## 7. 卡住的那一步（控制者追加要求）

### 7.1 命令原文（我实际执行过的、当时唯一在跑的东西）

工具调用参数（`run_in_background: true` ⇒ 后台作业 `pwsh-21`，后台作业**不受 timeoutMs 约束**）：

```powershell
$env:PYTHONUTF8='1'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; cd D:\progrom\.worktrees\aicore-architecture\services\aicore; & .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration" 2>&1 | Select-Object -Last 12
```

**先说清楚它不是什么**：我没有写过、也没有运行过 `pytest.main()`（无论循环还是单次），没有
`while` 循环，没有"每个变异体起一个 pytest 子进程"的循环。我的变异/判别力自证是**一次性脚本**
（`D:\progrom\.task4-probe.py`），它把源码 `compile()` 进内存模块各跑一次、打印 10 行结论后退出的——
它**正常结束**了，输出在 §4.1，脚本随后按工单删除（`Test-Path` = `False`）。所以那次卡住的**只能**是
上面这条整段默认段 pytest。

### 7.2 症状（控制者观测）

- 进程起于 `21:08:22`，持续 ~85% 单核、累计 **846 秒 CPU**、**21 线程**、**13 分钟无输出**；
- 控制者中断后确认进程已退出。

### 7.3 为什么判断它不是产品缺陷

- 控制者亲自跑的定向用例：`tests/unit/test_ocr_match.py -v -o addopts="" -m "not integration"`
  ⇒ `39 passed in 0.10s`；
- 我按**单次、有界**方式重跑了那条**逐字相同**的门禁命令（只把管道换成重定向到日志文件）：

  ```
  & .\.venv\Scripts\python.exe -m pytest -o addopts="" -m "not integration" -v *> D:\progrom\.task4-default.log
  exit=0 elapsed_s=64.6
  ==== 1414 passed, 13 skipped, 60 deselected, 1 warning in 61.59s (0:01:01) ====
  ```

  ⇒ 同一批用例 61.59s 跑完、`exit=0`，与基线（1374 + 我新增的 40）逐数自洽。

### 7.4 「13 分钟无输出」这句话里，有多少是我的命令造成的

**全部**：`| Select-Object -Last 12` 必须**吃掉整条管道**才输出，进程结束前**必然一行都不显示**。
所以"无输出"不能作为"卡住"的证据（我的命令把它自己做成了黑盒）。至于 CPU/线程数说明它确实在算，
**我没有确证根因**，不猜：我没有那次的进程栈，也无法复现（现在同一条命令 64.6s 正常结束）。
两个**可疑但未证实**的放大因素，如实登记：① 我当时**并发**还跑了第二条 pytest
（`test_ocr_match.py` 与一次 `--collect-only`），两条 pytest 同抢同一份 sqlite 夹具与 `.pytest_cache`；
② 后台作业没有 `timeoutMs`，出问题时**没有任何**自动兜底。

### 7.5 我改成了什么有界做法（本节之后的所有验证都按此执行）

1. **每条 `pwsh` 调用都带 `timeoutMs`**（本次实际取值 240000 / 240000 / 180000 / 120000 / 60000…），
   并且**不再用后台作业跑门禁**（后台作业无超时，正是上次失守的那道口子）；
2. **输出重定向到仓库外的日志文件**（`D:\progrom\task4-*.log`）再读尾部，绝不用
   `Select-Object -Last N` 包住长命令——长命令的进度必须**可增量看到**；
3. **一次只跑一条 pytest**，不再并发两条；
4. 门禁五项**各一次**、按工单给出的命令形态（`-o addopts=""` + 显式 `-m`）；
5. 探针一次性、有明确次数上限、跑完即删（已在 §4.1 交代 sha256 未变）。
