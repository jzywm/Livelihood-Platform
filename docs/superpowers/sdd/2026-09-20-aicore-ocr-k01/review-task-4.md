# Task 4 独立评审（`7496eeb..45c835e`，实现提交 `45c835e`）

评审者与实现者无共享上下文；本文件是一次性只读评审的产出，**未改动任何被评审文件**。
区间内改动恰好 5 个文件（+769 / −1），与工单 + 报告 §2 一致；我独立核对「提交的字节 = 磁盘的字节」全部 `SAME`：

```
SAME  services/aicore/.env.example
SAME  services/aicore/src/aicore/core/config.py
SAME  services/aicore/src/aicore/service/ocr_match.py
SAME  services/aicore/tests/unit/test_config.py
SAME  services/aicore/tests/unit/test_ocr_match.py
```

## 0. 两个结论

| 项 | 结论 |
|---|---|
| Spec 合规（对照工单 + `tasks.md` 5.4 + R4 + Q2-A + 纯度 + 分层） | **✅ 合规**（无缺失；«多做»仅 2 处且为既有用例机械强制，见 §1.6；4 条 Minor 见 §6，均不阻断） |
| 任务质量 | **Approved**（无 Critical / 无 Important；4 条 Minor + 1 条对工单的异议） |

复跑（有界、只跑相关文件）：`pytest tests/unit/test_ocr_match.py tests/unit/test_config.py tests/unit/test_config_startup.py tests/structural -q -o addopts=""`
⇒ `247 passed, 11 skipped in 3.34s`。与报告 §3.4 的 171 + 结构性用例数自洽（报告 39 条新用例包含其中）。

---

## 1. 对照工单的合规性（逐条）

### 1.1 五个规则档 —— 逐字对齐，无缺失
| 档 | 实现（`service/ocr_match.py`） | 用例 |
|---|---|---|
| `VALID`（`today + expiring_days <= 到期日`） | `:174-176` 落到 `VALID` + `()` | `test_ocr_match.py:143`、`:159` |
| `EXPIRING`（`today <= 到期日 < today + expiring_days`） | `:174-175` | `:143`、`:159`、`:247` |
| `EXPIRED`（`到期日 < today`） | `:172-173` | `:143`、`:159`、`:247` |
| 无 `有效期至` 字段 ⇒ `UNKNOWN` | `:165-166` | `:180`、`:192`、`:495` |
| 值无法解析 ⇒ `UNKNOWN` | `:169-170` | `:212`（8 参数，含脱敏形态 / 中文 / 带时间 / int / `None`） |

`summary` 与 `suggestions` 的**五种文案逐字**与工单规则表一致（`ocr_match.py:166/170/173/175/176`），
`EXPIRING` 的文案取**传入的** `expiring_days`（`:175`），不是常量。Q2-A 固定文案逐字一致（`:92`）。

### 1.2 裁定 R4（阈值）—— 满足，且是行为判据
- 唯一来源是参数，模块内**没有**默认值、不读配置（`ocr_match.py:179-201`，模块 docstring §四 `:45-50`）；
- 在库行为判据就是工单那条：同一张证照 `expiring_days=60` ⇒ `EXPIRING`、`=10` ⇒ `VALID`（`test_ocr_match.py:269-288`，断言写成元组一次比对，硬编码 / 忽略参数都过不了）；
- 我独立用**内存变异**把 `:174` 的 `expiring_days` 换成 `30`，该条判据随之判红（见 §7）；
- 默认 30 的钉法：`test_ocr_match.py:303-320` 现读 `Settings.model_fields[...].default` 与字面量 `30` 比对，**未**从被测常量取期望值；
- 「90 天」在 `ocr_match.py` / `config.py` / `.env.example` 里只作为**被否定的示例文本**出现，不是取值来源（字面读法的争议见 §6-M4）。

### 1.3 裁定 Q2-A（类目）—— 诚实降级，无冒充
- `category_match=False` 是**构造处硬编码**（`ocr_match.py:207`），`_classify` 不参与、`doc_type` 完全不参与推断（`:191-193`）；
- 固定文案**恒追加在末尾**（`:210`），五个 `doc_type` 一律如此（`test_ocr_match.py:328-336` 参数化 5 档），
  且带「经营范围」的自造可比对方也能不产生 True（`:339-358`）；
- 我核了契约前提：`OcrRequest` 确无申报类目入参（`docs/openapi.yaml:702-713` 只有 `imageKey`/`docType`/`scene`），Q2-A 的前提成立。
- 与工单**两版**的关系：实现与**重生成前**那版（「在 `suggestions` 里加一条固定文案」）与**重生成后**那版（「**恒追加**…无论哪一档」）**都一致**；重生成只补了口径说明，实现无需改动 —— 未发现与任一版本不一致之处。

### 1.4 纯度 —— 满足
无 IO、无写库、无网络、不改入参；`today` 是**必填 keyword-only**（`:179-185`），`date` 只在 `_parse_date` 里作为解析目标（`:151`）。
产物 `MatchOutcome` 不含任何字段值副本（`:104-118`，docstring `:111-112`），符合「MUST NOT 反脱敏 / MUST NOT 落库原值」。
测试内无 `sleep`（`grep sleep` 全文件 0 命中；`tests/structural/test_sleep_exemption_counts.py` 亦通过）。

### 1.5 分层 —— 满足
`service/ocr_match.py` 只 import 标准库（`collections.abc` / `dataclasses` / `datetime` / `typing`），
既无 `aicore.provider.*`（含 `provider.results`）也无 `aicore.repository.*`（`:74-79`）。
`lint-imports` 的 `4 kept, 0 broken` 与 `tests/structural/test_layering.py` 我复跑通过。
**注意**：测试文件 import `aicore.provider.mock` / `aicore.provider.results` 是**工单自己要求**的（用例必须现读通道产出，brief:11/22-25），
不落在「`service` 层 import 禁令」的适用对象（本模块）上，不是偏离。

### 1.6 «多做» 清单 —— 只有 2 处，且都机械强制
| 多做的文件 | 机械理由（我读源码确认） |
|---|---|
| `services/aicore/.env.example:75-80` | `test_config.py:177-193` 的 `test_env_example_matches_field_names_one_to_one` 用**集合相等**双向钉住模板与 `Settings.model_fields`（且 `extra="forbid"`，缺项 / 多项都红）；`test_config.py:172-174` 又用**集合相等**钉住 `EXPECTED_FIELDS` |
| `services/aicore/tests/unit/test_config.py:78-79, 256-257, 261-282` | 同上：不改 `EXPECTED_FIELDS`，`test_field_set_matches_design_table` 必红 |

⇒ 结论：这是「新增配置字段」在本仓库的既有规矩，**不是范围外发挥**；代价（+35 行 / 多 2 文件）报告 §5.1 已如实披露。
区间内**无**其它越界：`tasks.md` / `openapi.yaml` / `er.md` / `deserialize.py` / 第 6 组文件均未出现（diffstat 逐文件核对）。

### 1.7 字段名口径 —— 满足
`VALID_UNTIL_FIELD_NAME` 单处定义（`:89`）；Mock 通道三类证照模板与 `_UNKNOWN_DOC_FIELD_NAMES` 确含「有效期至」（我读 `provider/mock.py:202-233`），
与任务书给的控制者核对结论一致，且用例**现读**通道输出比对（见 §3-E）。

---

## 2. 任务质量（命名 / 注释 / 测试真实性 / 假绿）

- **命名与注释**：`_find_valid_until_field` / `_parse_date` / `_classify` 职责单一、命名达意；模块 docstring 把五件事（规则表 / Q2-A / R4 / 纯度 / 分层）分区写清并给出行号级出处，注释解释的是**取舍与代价**（如精确相等匹配 vs 子串、非字符串不 `str()` 再解析），不是复述代码。`ge=0` 的语义在字段 docstring（`config.py:453-455`）与 `.env.example:79` 都写明（见 §3-F）。
- **期望值出处**：`summary` / `suggestions` / `30` / Q2-A 文案全部在用例内独立写出（`test_ocr_match.py:59-60`）；唯二从被测对象 import 的是 `VALID_UNTIL_FIELD_NAME`（工单指定的唯一出处）与 `MatchOutcome` / `evaluate_match` 本身，前者另有现读通道输出的交叉判据，不构成自证。
- **测试是否断言真实行为**：37 条是「喂入参 → 断言真 SUT 的产物」或「现读真源码 / 真通道产出」。唯二的例外是 `test_purity_guards_discriminate_on_mutants`（判别力自证，主体是测试侧守卫）与 `test_settings_is_the_threshold_source...` 的后半段，两者的**范围**都能接受，但自称口径略宽（§6-M2/M3）。
- **假绿排查**：见 §3-A，**未发现第三条「恒真假绿」**。
- **可读性与一致性**：新用例与仓库既有形态（`_contract_field` 工厂、参数化、现读文档/通道、判别力自证）同款；`ruff check` / `mypy --strict` 我未复跑，报告 §3.5 给出 exit=0 的原始读数，且我用例文件级复跑无警告阻断。

---

## 3. 重点判定项 A~G

### A（最高优先）：有没有第三条「恒真假绿」—— **没有**
逐类抽查结论：

1. 「判别力 / 守卫」型只有一条：`test_ocr_match.py:394-431`。它的断言对象**确实是测试侧写的守卫函数**（`:97-127`），
   单看它是「永不失败」的形态；但它**是阳性对照（positive control）而不是被测行为的替代品**：
   守卫本身在另一条用例里被喂**从磁盘现读的真源码**（`:386-391`，路径 `:53-54`），两条合起来才构成
   「判据不空转 + 真文件恰好干净」。这与前两次事故的形态（判别力用例充当"被测行为"的替身，于是产品从未被验）**不同**。
2. 「喂给变异体的是不是主判据同一个函数对象」—— **是**。我用 `importlib` 加载**在库的那份**测试模块，
   取的就是 `find_forbidden_service_imports` / `find_clock_reads` 本体（不是副本）跑变异（§7）。
3. 「变异是否打在真源码上」—— 报告的 10 行探针**打在真源码上**（import 注入、别名时钟、阈值写死、
   文案写死、`category_match=True`、半开区间、`frozen`/`slots` 都在 `ocr_match.py` 里；字段名那条打在 `:89` 常量上）。
   在库的 `test_purity_guards_discriminate_on_mutants` 则**只在合成源码上**做（§6-M2）。
4. 「有没有阳性对照」—— 有两侧：变异样本必须命中（`:421-423`）+ 干净样本必须 `== []`（`:430-431`）；
   真源码上也断言 `== []`（`:390-391`），不是「非空即过」。
5. 我另外自查了对照组：把真源码变异后喂**在库守卫**，导入类与别名时钟类均判红（§7 第 2 组输出）；
   唯一漏网的是 `time.time()` 家族（§6-M1），属**判据覆盖面**问题，不是恒真断言。
6. `test_matcher_is_pure_no_io_and_no_clock` 的 `first == second`（`:382-384`）本身很弱（纯函数恒真），
   但它不是该用例的唯一断言，且不构成假绿来源。

**判定：无 Important 级「必然抛 / 必然不抛」形态。**

### B 半开区间 —— 与规则表逐字一致
实现 `:172-176` 的判定顺序（先过期 → 再 `< today + expiring_days` → 否则 VALID）与规则表三行**等价**：
`今天 + N <= 到期日 ⇒ VALID`、`今天 <= 到期日 < 今天 + N ⇒ EXPIRING`、`到期日 < 今天 ⇒ EXPIRED`。
边界参数化用例（`:237-261`）：上边界 `today+30 == 到期日 ⇒ VALID`、少一天 `⇒ EXPIRING`、
`expiring_days=0` 退化档（到期日当天 `⇒ VALID`、差一天 `⇒ EXPIRED`）、`-5` 负阈值 `⇒ EXPIRED`（过期优先）。
我逐一验算通过；`expiring_days=0`「关掉预警带」的语义在 `config.py:453-455` / `.env.example:79` / 模块 docstring `:27-29` 三处写明。
EXPIRING 带的下边界（`到期日 == today`，N>0）虽未单列，但被 `("2026-07-01", 0, "VALID")` + 上边界两条**等价钉住**
（把 `:172` 的 `<` 改成 `<=` 该组必红），不记为缺口。

### C `category_match` 永不 True —— 成立
`evaluate_match` 是唯一出口，`:207` 直接写 `category_match=False`，`_classify` 不返回该字段，
不存在任何入参组合使其为 `True`（`frozen` 只挡改写，`__post_init__` 也没有把它改回去的路径）。
「反造假」用例（`:339-358`）的强度：`doc_type=BUSINESS_LICENSE` + 载荷里真有「经营范围」+ 有效期判 `VALID`，
断言 `is False` 且 `suggestions` **恰好** 1 条（= Q2-A 文案）。它能挡住两类自造规则
（① 按 `doc_type` 猜类目 ⇒ `:328-336` 的 5 档参数化必红；② 有经营范围就当成比对过 ⇒ 本条必红），
强度足够；`suggestions == (MISSING_CATEGORY_SUGGESTION,)` 的「恰好」写法还顺带盯住「只追加一次、不重复」。

### D 报告 §4.1 的 10 行变异自证 —— **那 2 条是诚实的反例，不是判据漏洞**
- 10 行里 8 行是**真源码变异**并让**对应用例**判红；另 2 行（`:196`、`:197`）是**故意设计的反例**，
  而且两条**都是冲着工单给的那条子串判据**去的：`:196` 证明子串**漏判**别名时钟（此时 **AST 守卫命中**了 `['_d.today()']`），
  `:197` 证明只在注释里写一句话就会让子串判据**假红**（AST 守卫 `[]`）。⇒ 它们是**判据边界的诚实披露**，不是「8 条之外逃逸的 2 个变异」；报告 §4.1 的措辞（"8/10…另两条是故意设计的反例"）与逐行输出自洽。
- 我**独立复现**了这两条的性质：用**在库守卫**跑 `_d.today()` ⇒ 命中；跑 `import time; time.time()` ⇒ **不命中**（§7）。
  即：AST 守卫确实补上了子串判据的漏判，但它自己的覆盖面止于 `date` / `datetime` 的 `now|utcnow|today`。
- 报告给的**原始输出**齐备（10 行逐条 + 变异描述 + 前后 `sha256` 相同），**但可复核性只有一半**：
  探针脚本 `D:\progrom\.task4-probe.py` 已删、正文未内联脚本或命令，第三人**无法**逐字重跑这 10 行
  （对比 `test_task_runner.py:2645-2663` / `test_no_manual_review_writes.py:133-149` 那种「锚点断言 + 真源码 replace + 阳性对照」的**在库**自证形态）。⇒ §6-M2。

### E 现读 Mock 通道输出 —— **确实现读**，不是常量自比
`test_field_name_matches_the_mock_channel_output`（`:439-464`）真的 `await MockOcrProvider().recognize(...)`，
拿 `field.fieldName` 的**实际集合**与 `VALID_UNTIL_FIELD_NAME` 比对，并按 doc_type 断言
（三类证照含、`INSPECTION_REPORT` 不含）——「有效期至」这五个字在**用例里一次都没写成字面量**，
没有「抄成常量再自我比对」的退化。我核了通道侧出处：`provider/mock.py:202-233`（`_DOC_FIELD_NAMES` / `_UNKNOWN_DOC_FIELD_NAMES`）确有该字段名。
`test_channel_output_is_a_contract_shaped_mapping`（`:467-492`）进一步把**真实产出**过 `to_jsonable` 后直接喂进被测函数，
并断言键集恰为 `{"fieldName","value","confidence"}`（我核 `provider/results.py:62-72` 与 `to_jsonable:179-194`，一致）；
其 `today=2026-01-01` + 窗口 0 的 `VALID` 期望不依赖摘要取值的具体月日
（我核 `mock.py:280-282`：年份恒为 `2026/2027/2028`，故必然 `>= 2026-01-01`），**不会因哈希取值而假红 / 抖动**。

### F `ge=0` 的语义 —— 已记录
字段 docstring `config.py:453-455`（「0 是合法配置——预警带为空…到期日当天仍算有效；负值无意义…字段级拒绝」）
+ `.env.example:79`（「取 0 = 关掉提前预警…负值被字段级校验拒绝」）+ 模块 docstring `:27-29`（纯函数侧兜底口径）
+ `test_config.py:261-282`（环境覆盖 60 / `0` 合法 / `-1` 字段级拒绝并**点名** `("cert_expiring_days",)`）。
三处文档 + 一条边界用例，语义清楚。**满足**。

### G «多做» —— 有机械强制的理由
见 §1.6：`test_field_set_matches_design_table`（`test_config.py:172-174`，集合相等）、
`test_env_example_matches_field_names_one_to_one`（`:177-193`，双向集合相等 + 非 `AICORE_` 前缀也拒）、
`test_env_example_is_a_usable_template`（`:202-216`，直接按模板构造 `Settings`，连带校验新取值合法）。
⇒ `.env.example` 与 `test_config.py` 的改动是**被迫的**，不做就是把红灯留给下一个跑门禁的人。**判定：正当，非范围外发挥。**

---

## 4. 对工单的异议（不计为实现缺陷）

1. **工单 Step 1 保留了一条它自己论证过「不可靠」的判据**：brief:81 要求
   `assert "datetime.now" not in source and "date.today" not in source`，而 brief:87-90 又逐条论证
   字符串判据「会被注释假红、会被别名假绿」——同一份工单里两种口径。实现者按「逐字保留 + 另加 AST 判据」处理（`:388` + `:390-391`），
   代价是给未来埋了一个**假红点**：任何人在 `ocr_match.py` 的 docstring 里写下那两个字面量，用例就会红（报告 §6.3 已自报）。
   建议下一步（Task 8/9 或台账）明确：子串那行**降级为冗余**，纯度判据以 AST 为准；否则它是一颗定时假红。
2. **brief:44「MUST NOT 出现在代码里」的口径需要收窄**：字面读法与「注释里标注它是非规范示例」相冲突（§6-M4）。
3. **`tasks.md` 5.4 的「类目不符」一档与规则表五档不是同一套划分**：5.4 的验证句是
   「有效期内 / 临期 / 已过期 / 无有效期字段 / 类目不符」，其中「类目不符」在 Q2-A 下**必然是恒 False 的降级档**（没有真比对），
   而规则表的第五行（值无法解析）在 5.4 里没有对应词。实现两边都覆盖了（`:212`、`:328`），不算缺陷；
   但若 P 阶段要逐字对照 5.4，建议在 `tasks.md` 5.4 下方把「类目不符 = 恒降级」写明，免得后人以为做过真比对。

---

## 5. ⚠️ 无法从 diff / 报告判定的条目

1. **报告 §7「卡住的那一步」的根因**：无法判定（无进程栈、无法复现）。但**与本次 diff 无关**这一点可判：
   我按有界方式复跑相关文件 3.34s 通过；报告给出的整段默认段读数（`1414 passed … in 61.59s`）与基线计数自洽（1374 + 40）。
2. **报告 §3.5 的五道门禁读数**（ruff / mypy / lint-imports / 集成段 / 默认段全绿）：我只复跑了相关单元 + 结构性用例，
   未复跑整套（按评审纪律）。⇒ 门禁结论**采信报告**，未独立验证。
3. **§4.1 那 10 行的逐字重跑**：不可复核（探针脚本已删、未内联，见 §3-D）。其中「真源码 + 在库判据」的部分我用等价的内存变异自行补做了 6 条（§7 第 2 组），结论与报告一致方向。
4. **Task 3 的接线**（`Settings.cert_expiring_days` → 处理器 → `evaluate_match`，含必填 `today`）：不在本区间，无法判定；报告 §6.1 的跨任务提示（计划 `:421` 的调用片段缺 `today`）我核了 `docs/superpowers/plans/2026-09-20-aicore-ocr-k01.md:518` 的签名确实要求必填，**提示成立**，应由 Task 3 处理。

---

## 6. 发现清单（位置 + 依据 + 建议 + 严重度）

**M1（Minor）纯度判据覆盖不到 `time` 模块的时钟读取。**
位置：`services/aicore/tests/unit/test_ocr_match.py:73`、`:115-127`（守卫只认 `.now / .utcnow / .today`），`:388`。
依据：绑定约束「纯函数：…**不读系统时钟**」；报告 §4.2 自称该守卫是「真正的纯度守卫」。
证据（我用**在库**守卫实测，§7）：

```
mutant 'import time; return time.time()'            clock_hits=[]  import_hits=[]
mutant 'return time.localtime()'                    clock_hits=[]  import_hits=[]
mutant 'from time import time; return time()'       clock_hits=[]  import_hits=[]
注入真源码 'import time; _ = time.time()'           clock_hits=[]  （子串判据也不命中）
```

建议：`_CLOCK_READ_ATTRS` 之外补 `time.time` / `time.localtime` / `time.monotonic` 形态（或直接禁 `time` 模块 import），
并在报告/台账登记该判据的覆盖面边界。影响：**当前源码确无时钟读取**（真源码两侧守卫均 `[]`，我实测），故不是现网假绿，只是未来一条静默通道。

**M2（Minor）判别力自证只在合成源码上做；报告里的真源码变异未留在库里、且不可复核。**
位置：`tests/unit/test_ocr_match.py:400-431`；报告 §4.1。
依据：工单要求「用例从 Mock 输出里现读」「E/A 类判据要对真源码变异」的同一取向；仓库既有先例是**在库**的真源码变异：
`tests/unit/test_task_runner.py:2645-2663`（锚点断言 + `source.replace` + 命中断言）、
`tests/structural/test_no_manual_review_writes.py:133-149`（锚点 `count == 1` + 阳性对照）。
建议：把报告 §4.1 中「import 注入」与「别名时钟」两条按上款形态搬进 `test_purity_guards_discriminate_on_mutants`
（真源码 replace + `assert anchor in source` + 未变异源码 `== []`），并补一条「变异后不得等于原文」的防空转断言。
影响：我已自行补做了这一步（§7），守卫在真源码上**有效**，所以这是**证据强度 / 可复核性**问题，不是判据失效。

**M3（Minor）`test_settings_is_the_threshold_source...` 的 docstring 自称「R4 的**出处**判据」，口径略宽。**
位置：`tests/unit/test_ocr_match.py:303-320`。
依据：实际断言 = 字段存在 + 默认 30（`:311-312`）+ 把该默认值喂进纯函数仍判 `EXPIRING`（`:314-320`）；
`Settings → 调用方 → evaluate_match` 的接线在 Task 3，未（也无法）在本用例内被验。
建议：把「R4 的出处判据」改成「R4 的出处**声明**判据（接线由 Task 3 的用例钉）」，或加一行注释指向 Task 3。
影响：措辞，不影响判据有效性。

**M4（Minor）brief:44「MUST NOT 出现在代码里」的字面读法被三处注释/docstring 打破（均为明确否定的引用）。**
位置：`service/ocr_match.py:48`、`core/config.py:449-451`、`.env.example:78`。
依据：brief:44 逐字「契约 `example` 与 `er.md` 注释里的「90 天」是示例文本，MUST NOT 出现在代码里」；
而 R4 的实质要求是「不得作为阈值来源」，实现满足（阈值为参数，无默认、无字面量）。
建议：控制者确认口径为「不得作为取值来源」（则四处引用是**恰当的口径标注**，与本仓库 `config.py:426` 引 `er.md:301` 同款）；
若坚持字面读法，则记一条已知偏离并在 P 阶段一并说明。影响：仅文档口径。

**观-1（观察，不计缺陷）`MatchOutcome.validity` 用了新别名 `type Validity = ...`（`ocr_match.py:100`）。**
与工单 Interfaces 的 `Literal[...]` 注解**语义等价**（`mypy --strict` 过），未导出到 `__all__`，不影响调用方；不构成偏离。

**观-2（观察，不计缺陷）`evaluate_match` 对非 `Mapping` 入参会以 `AttributeError` 崩而不是降级。**
报告 §6.4 已自报并给理由（调用方违约应当先 `to_jsonable`，静默降级会把「忘了转换」伪装成「没有有效期字段」）。
我认同该取舍；且 `test_channel_output_is_a_contract_shaped_mapping` 已把「契约形状」钉在通道真实产出上。工单未要求此形态的用例。

---

## 7. 我的独立复核（有界命令 + 原始输出）

1）**只跑相关文件**（≤3 分钟，无整套复跑）：

```
& .\.venv\Scripts\python.exe -m pytest tests/unit/test_ocr_match.py tests/unit/test_config.py tests/unit/test_config_startup.py tests/structural -q -o addopts=""
=> 247 passed, 11 skipped in 3.34s
```

2）**在库守卫**（`importlib` 加载 `tests/unit/test_ocr_match.py` 本体，用的是**同一函数对象**）——
先判「真源码干净」，再把变异**注入真源码文本**（不落盘、不写文件）：

```
REAL find_forbidden: []            REAL find_clock: []

# 时钟形态（合成样本）
alias _d.today()          clock_hits=['_d.today()']
datetime.date.today()     clock_hits=['datetime.date.today()']
time.time()               clock_hits=[]          <-- M1
time.localtime()          clock_hits=[]          <-- M1
from time import time     clock_hits=[]          <-- M1

# 真源码变异（source.replace 锚点 + assert 不相等）
inject absolute repository import   imports=['aicore.repository.task_repo']   clock=[]
inject provider.results import      imports=['aicore.provider.results']       clock=[]
inject alias clock call             imports=[]                                clock=['_d.today()']
inject time.time() call             imports=[]                                clock=[]   <-- M1
hardcode threshold 30               imports=[]                                clock=[]   （由行为判据 :269 判红，非守卫职责）
category_match True                 imports=[]                                clock=[]   （由行为判据 :332/:339 判红）
```

结论：导入类与别名时钟类的判别力在**真源码**上确实成立（补上了 M2 的证据强度）；`time.time()` 家族漏网（M1）。

3）**未做的事**（评审纪律）：未改任何被评审文件（提交 blob 与磁盘逐文件 `SAME`，见开头）、未派子代理、未提交、未留探针文件
（全部探针走 `python -c` 内联，无落盘脚本）。
