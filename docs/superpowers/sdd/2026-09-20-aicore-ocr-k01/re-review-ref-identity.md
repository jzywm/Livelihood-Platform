# 限定范围复审：两档判据「有效声明标识」（`192df0c..41f68be`）

**结论（一行）**：**`Approved with Minor`** —— 0 Critical / 0 Important / **1 Minor** / 3 Nit。

- 工作树 `D:\progrom\.worktrees\aicore-architecture`，分支 `feature/aicore-ocr-k01`，`HEAD = 41f68be0e9acfb89240057cd176ece2f6de5328a`（复审期间未变）。
- 评审对象 = `git diff 192df0c..41f68be` ⇒ 2 提交 / 2 文件（`7022b64` 改 `services/aicore/tests/api/test_ocr_contract.py` **+142 / −6**；`41f68be` 加 `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/tiers-ref-criterion-report.md`）。
- **只读完成**：唯一写入 = 一份**临时探针** `services/aicore/tests/api/test_zz_review_ref_identity_TEMP.py`（取证后 `Remove-Item` 删除）+ 三份 `.superpowers/sdd/2026-09-20-aicore-ocr-k01/_tmp_*.py`（同删）。**未** `git add` / 未 commit / 未 `--amend`；删除后 `git status --porcelain` **空**（开始与结束各核一次）。
- **交付路径双写**：本文件同时落在**工作树** `<worktree>\.superpowers\sdd\2026-09-20-aicore-ocr-k01\re-review-ref-identity.md` 与**工作区根** `D:\progrom\.superpowers\sdd\2026-09-20-aicore-ocr-k01\re-review-ref-identity.md`（两处均为 `git` 已忽略的暂存目录）——派单给的相对路径在"工作树根 / 工作区根"下各有一份同名目录（上一轮 `re-review-tiers-criteria.md` 只在工作树那份），我无法从派单判定指哪一个，故**两处都写、内容逐字相同**，请控制者择一复制进 `docs/`。
- 解释器 `services\aicore\.venv\Scripts\python.exe`（`Python 3.14.6 | packaged by Anaconda`、`pytest 9.1.1`，与报告自报相符）；`$env:PYTHONUTF8='1'`；命令均带超时；门禁一次只跑一个、不并发。

---

## A. 新分支是否必要且正确

### A1 必要性：旧口径盲、新口径必红（我自己构造，未用交付者的探针）

自建探针（调用**真判据函数本体**，不重抄断言）：

```
[A1a] keys= ['400', '422'] | is_same_object= False | ref_equal= True
[A1a] OLD JUDGE VERDICT = GREEN (no raise) -> blind
.F
_________________ test_A1b_new_judge_is_red_on_ref_equivalent _________________
tests\api\test_zz_review_ref_identity_TEMP.py:66: in test_A1b_new_judge_is_red_on_ref_equivalent
    _assert_the_two_tiers_are_two_declarations(doc)
tests\api\test_ocr_contract.py:1114: in _assert_the_two_tiers_are_two_declarations
    assert bad_request != unprocessable, (
E   AssertionError: 契约 POST /aicore/ocr 的 '400' 与 '422' 的**有效声明标识相同**：两档都指向**同一个 `$ref` 目标**（'../../
_common/openapi.yaml#/components/responses/BadRequest'）——解析后是两个不同的 dict，却指向同一份声明，改一处即同时改两档；反向对照所依赖的
「两档各自独立声明」这一前提已经不成立
E   assert ('$ref', '../../_common/openapi.yaml#/components/responses/BadRequest') != ('$ref', '.././
_common/openapi.yaml#/components/responses/BadRequest')
```

- **旧口径**（逐字复刻 `_assert_the_two_tiers_are_two_declarations` 改前的 `responses["400"] is not responses["422"]`）喂同一份「两档 `$ref` 字符串相同」文档 ⇒ **不抛、判绿** ⇒ 旧判据在该形态上**确实盲**，新分支不是冗余。
- **新判据本体**喂**同一份**文档 ⇒ **真红**，回溯落在 `test_ocr_contract.py:1114` 的 `AssertionError`（不是收集错误、不是缺键消息），红因措辞命中「同一个 `$ref` 目标」。
- 我另用**穷举语料**机械验证「新口径**严格强于**旧口径」（不引入反向削弱）：

```
[A2b] same-dict              old_red=True  new_red=True
[A2b] same-dict-with-ref     old_red=True  new_red=True
[A2b] same-none              old_red=True  new_red=True
[A2b] same-str               old_red=True  new_red=True
[A2b] same-list              old_red=True  new_red=True
[A2b] equal-inline-diff-obj  old_red=False new_red=False
[A2b] ref-vs-inline          old_red=False new_red=False
[A2b] ref-same-diff-obj      old_red=False new_red=True   <-- 本轮新增覆盖面
[A2b] ref-diff               old_red=False new_red=False
[A2b] ref-nonstr             old_red=False new_red=False
[A2b] old_red_cases= 5 | violations(old_red but not new_red)= []
```

⇒ 旧口径判红的 5 类（同一对象 / 同一 `$ref` 对象 / `None` / 同串 / 同 list）在新口径下**仍全部判红**，0 例反向削弱。

### A2 正确性 / 会不会引入「假红」（四种形态逐条实测）

实测手法：`_verdict(doc)` 直接跑**真判据本体**并捕获 `AssertionError`，逐条打印 GREEN / RED。

| # | 我构造的形态 | 期望 | **实测** | 交付者登记 | 我的判定 |
|---|---|---|---|---|---|
| ① | 两份**各自独立、内容逐字相同**的内联声明（同一段 YAML 里写两遍，`is_same_object=False, equal=True`） | 绿 | **GREEN** | 登记为「不是缺口，判绿正确」 | **属实且正确**：`('object', 1836297230272)` vs `('object', 1836297230208)`，两份声明，改一份不影响另一份 |
| ② | 一边 `{'$ref': '../../_common/openapi.yaml#/components/responses/BadRequest'}`，另一边把**该目标的真实内容**（`copy.deepcopy(_common` 的 `BadRequest`，keys=`['content','description']`）**内联** | 交付者登记「仍判绿」 | **GREEN** | §5.1 登记「仍未覆盖」 | **登记属实**；绿**可接受但不完整**——这是语义上真正的"同一目标"，判据认不出（明确登记为需真解引用，未做） |
| ③ | 两个 `$ref` 指向**不同**目标（`…BadRequest` vs `#/components/responses/UnprocessableEntity`） | 绿 | **GREEN** | §2 ② 阴性对照 | **属实**（证明不是"见 `$ref` 就红"） |
| ④ | 两个 `$ref` **字符串不同但指向同一目标**：`./` 前缀 / 多余的 `./` 路径段 / 多余的 `../_common` 段 | 交付者登记「只比字符串 ⇒ 仍判绿」 | **三条全 GREEN** | §5.3 登记 | **登记属实** |
| ④对照 | 把 ④ 的串换回**逐字相同** | 红 | **RED**（≤「同一个 `$ref` 目标」） | — | 证明 ④ 的绿不是"恒绿" |
| 补充 | `$ref` **+ 不同的兄弟键**（`{'$ref': R, description: A}` vs `{'$ref': R, description: B}`） | 未登记 | **RED** | 未登记 | 契约是 **OpenAPI 3.0.3**（`docs/openapi.yaml:1`），3.0.x 下 `$ref` 的兄弟键**被忽略** ⇒ 同一目标 ⇒ 判红**正确**；但若未来升 3.1（兄弟键可作覆盖）会变成**假红**，建议登记（见 Nit n-2） |

原始输出（节选）：

```
[A2-1] is_same_object= False | equal= True | identities= ('object', 1836297230272) ('object', 1836297230208)
[A2-1] VERDICT = GREEN
[A2-2] ref-side= ../../_common/openapi.yaml#/components/responses/BadRequest | inline-side keys= ['content', 'description']
[A2-2] VERDICT = GREEN
[A2-3] VERDICT = GREEN
[A2-4] dot-slash-prefix     422_ref='./../../_common/openapi.yaml#/components/responses/BadRequest'
       normpath-equal=True  (400='../../_common/openapi.yaml' 422='./../../_common/openapi.yaml')
       VERDICT = GREEN
[A2-4] extra-dot-segment    422_ref='../../_common/./openapi.yaml#/components/responses/BadRequest'
       normpath-equal=True  (400='../../_common/openapi.yaml' 422='../../_common/./openapi.yaml')
       VERDICT = GREEN
[A2-4] redundant-parent     422_ref='../../_common/../_common/openapi.yaml#/components/responses/BadRequest'
       VERDICT = GREEN
[A2-4] control(same-string) VERDICT = RED :: 契约 POST /aicore/ocr 的 '400' 与 '422' 的**有效声明标识相同**：…
```

> 说明（自查诚实性）：`redundant-parent` 那条 `normpath-equal=False` 是我的检查脚本用了 `PurePosixPath` 比较（它不折叠 `..`）；`../../_common/../_common/openapi.yaml` 经路径解析就是同一个文件，与另两条同属 ④。

**结论**：在 OpenAPI 3.0.3 语义下**未发现假红**；① 判绿正确；②④ 判绿**与登记一致**，属"已登记、未做"的真实缺口而非本轮口径的意外。

### A3 `id()` 当身份令牌是否安全

**安全，有源码依据：**

- 被判的两个对象**在比较前后都被 `responses` 持有（存活）**：`_assert_the_two_tiers_are_two_declarations`（`test_ocr_contract.py:1100-1114`）先 `responses = _declared_responses(document, OCR_PATH, OCR_METHOD)`，再 `:1101`/`:1102` 取标识、`:1114` 比较；`responses` 是**活到函数结束**的局部名，`document` 形参也传递持有它们。CPython 保证**存活**对象 `id` 互不相同 ⇒ `id(a)==id(b)` ⇔ `a is b`。
- `_declared_responses`（`:890-901`）返回的是 `document["paths"][path][method]["responses"]` **本体**（无 `copy`、无缓存），故"持有"关系成立。
- 实测：`[A3] responses holds both: True True`（`responses["400"] is first`、`responses["422"] is second`）。
- 与 `is not` 的等价性实测：同一对象 5 类语料上 `new_red` 全为 True（A1 的 A2b 表）。
- 我另做了反向环境检查（对象释放后地址是否会被复用）：`[A3] freed-address-reuse-observed= False`——**该实验阴性只说明本次未观察到**，真正的依据是上面那条"存活期间 `id` 唯一"的语义保证，不是这个实验。

---

## B. 自证与既有判据

### B4 新增自证是否恒真 / 三段是否齐全

对象：`test_the_two_tiers_comparison_discriminates_on_an_equivalent_ref`（`test_ocr_contract.py:1201-1259`，门禁实测 **真实执行**：`1 selected / 1 passed, 28 deselected`）。

| 段 | 位置 | 是否**可失败** | 我的判定 |
|---|---|---|---|
| ① 变异真的生效（独立 YAML 文本 `_REF_EQUIVALENT_TIERS_YAML`） | `:1227`（两键不同对象）+ `:1231`（`$ref` 字符串相同），回读经生产 helper | **是**：验的是"PyYAML 把两段独立文本解析成两个不同 dict 且 `$ref` 相同"这一**解析事实**（若 PyYAML 跨键去重 / 变异写成别名即红） | 合格；它**不是**对判据管辖表达式的断言 |
| ① 变异真的生效（真契约内存副本） | `:1241` 赋值，`:1244`/`:1245-1247` 回读 | **否**（赋值后回读，结构上不可失败；只能挡"helper 返回副本"） | **但已如实标注**：docstring `:1212` 写明「MUST NOT 读成"独立断言"」、`:1217-1218` 明确「单独看不可失败，复审 m-1 的既有口径」——**上一轮 m-1 点名的"标签高估举证价值"没有重犯** |
| ② 阳性对照 | `:1259` `_assert_...( _document() )` 真文档（不在 `raises` 内） | **是** | 齐全；另有 `:1257` 阴性对照（两个不同 `$ref` 目标）也**不被 `raises` 包裹** |
| ③ 红在该红的那一条 | `:1234` / `:1248` `pytest.raises(AssertionError, match="有效声明标识相同")` | **是** | 该 match 串在**可执行**代码里的唯一来源是 `:1115` 的断言消息（`grep` 全文件：其余出现在 docstring 与 `match=` 自身）；`_declared_response_code` 的缺键消息是「没有声明」、`_declared_responses` 的是「不是映射」，均不匹配 ⇒ 红**只能**落在标识相等那条断言上 |

**不是恒真**：与 A1 的现场红灯（`test_ocr_contract.py:1114` 真回溯）互为独立证据；若变异没落到文档上，`:1234`/`:1248` 会以 `DID NOT RAISE` 失败。**三段齐全**，① 的强度**如实标注**（这是本轮相对 m-1 的实质改进）。

> 附带核实：`match` 串 `有效声明标识相同` **不含 `$`**（报告 §2.1 声称"本轮规避了 `$` 锚点陷阱"）——属实。

### B5 机械证明既有判据未被削弱（AST + 去 docstring + 归一行号）

方法：`git show 192df0c:<path>` / `git show 41f68be:<path>` → `ast.parse` → **剥掉所有 `Module/FunctionDef/ClassDef` 的首条 docstring `Expr`** → `ast.dump(include_attributes=False)`（**自动归一行号**；不比原始源码/`co_code`，因为 docstring 是常量，本组已栽过两次）。

```
sha256 old(nodoc)= 3659f090e059fe82 len= 93244
sha256 new(nodoc)= 7e1c93240dfcbb00 len= 100626
func count old/new = 48 50
ADDED  : ['_effective_declaration_identity', 'test_the_two_tiers_comparison_discriminates_on_an_equivalent_ref']
REMOVED: []
CHANGED bodies: ['_assert_the_two_tiers_are_two_declarations']
test_* count old/new = 25 26
OLD test_* NOT AST-identical (docstring-stripped): []
ADDED test_* : ['test_the_two_tiers_comparison_discriminates_on_an_equivalent_ref']
module-level non-func old/new = 43 44
old module stmts all preserved in new (multiset): True
added module-level: [Assign(_REF_EQUIVALENT_TIERS_YAML)]
docstring changed? test_the_two_tiers_comparison_discriminates: False
docstring changed? test_the_two_declared_tiers_are_two_distinct_declarations: True
docstring changed? _assert_the_two_tiers_are_two_declarations: True
```

- **既有 25 个 `test_*` 函数（= 旧 28 条 item，含 2 处 `parametrize` 多出的 3 条）全部 AST 逐字相同**（装饰器也在 `FunctionDef` 的 dump 里，故 parametrize 亦未变）：当前采集 `29 items = 26 函数 + 3 参数化展开`，与旧 `28 = 25 + 3` 对得上。
- 删除函数 **0**；旧模块级非函数语句 **43 条全部以多重集保留**，只新增 1 条常量 `_REF_EQUIVALENT_TIERS_YAML`。
- **唯一被改的函数体** = 判据本体 `_assert_the_two_tiers_are_two_declarations`（本轮**有意**改比较规则 + 措辞），其余零改动。

⇒ 「既有 28 条判据未被削弱」**机械成立**（未被本轮改动，且新口径严格强于旧口径，见 A1）。

### B6 「覆盖边界」docstring：就地更正 + 原句保留（R55）

- **原句逐字保留、未删**：AST 取旧/新 docstring，从 `**覆盖边界` 起取旧块（去尾部 `rstrip`）在新 docstring 中**逐行逐字命中**：

```
paragraph preserved (rstripped): True
6 行中仅第 6 行不同：OLD='    '（闭合三引号前的缩进行） NEW=''（后接空行 + 更正块）
```

- **就地更正块**紧随其后（`:1088-1096`）：带日期 `[2026-09-22 就地更正——上面引号内原句保留不删]`、说明原句对"两边都是 `$ref` 且 `$ref` 字符串相同"**已不成立**、给出常驻自证名、标依据（工单 + `re-review-tiers-criteria.md` §C6），并**列出仍然未覆盖**的两种形态（ref↔inline、`allOf` 包一层）。
- **R55「引文 MUST 显式标注」**：报告 §4 把该段以 blockquote + 「**原文完整保留**」显式标注；我机械比对 5 行引文与 docstring 正文：

```
quoted lines: 5
all found with indent: True positions: [749, 804, 821, 902, 962]
consecutive & ordered: True
```

⇒ 引文**逐字属实**、位置连续。**B6 通过**。
（发现一处**措辞不精确**见 Minor m-1：报告 §4 把「判据 docstring **首句被改写**」也归入"原句保留"。）

---

## C. 门禁 + 报告

### C7 门禁复现（原始输出，一次只跑一个，cwd `services/aicore`）

```
=== GATE 1: pytest tests/api/test_ocr_contract.py ===
.............................                                            [100%]
29 passed in 13.53s
exit=0

=== GATE 2: pytest (default segment, ini addopts = -q -m "not integration") ===
1529 passed, 13 skipped, 68 deselected, 8 warnings in 90.81s (0:01:30)
exit=0

=== GATE 3: ruff check . ===
All checks passed!
exit=0
```

补充（非门禁，证明新增判据**真跑**而非 skip/deselect）：

```
collected 29 items / 28 deselected / 1 selected
tests\api\test_ocr_contract.py .                                         [100%]
====================== 1 passed, 28 deselected in 0.46s =======================
```

**加跑的报告自报门禁（自愿，题干只要求三条）**：

```
=== mypy --strict src ===
Success: no issues found in 62 source files            exit=0
=== lint-imports ===
Analyzed 62 files, 124 dependencies.  /  Contracts: 4 kept, 0 broken.   exit=0
```

**报告入库与自报数字核对**：

| 报告自报 | 我的实测 | 判定 |
|---|---|---|
| 起点 `HEAD = 192df0c`，判据提交 `7022b64` | `git show --stat 7022b64` ⇒ `1 file changed, 142 insertions(+), 6 deletions(-)` | ✅ |
| 报告入库 `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/tiers-ref-criterion-report.md` | `git ls-files --error-unmatch …` **命中**；`git log -1 -- <path>` ⇒ `41f68be docs(aicore): 报告 tiers-ref-criterion-report.md` | ✅ **真入库**（不是"文件存在"） |
| 门禁 1 `29 passed in 13.47s` | `29 passed in 13.53s` | ✅ |
| 门禁 2 `1529 passed, 13 skipped, 68 deselected` | 逐字相同 | ✅ |
| 门禁 4 `All checks passed!` | 同 | ✅ |
| 门禁 5 `62 source files` | 同 | ✅ |
| 门禁 6 `4 kept, 0 broken` | 同 | ✅ |
| §1 行号表（helper `1038` / 判据 `1064` / assert `1114` / 常量 `1135` / 真用例 `1151` / 新用例 `1201`） | 逐条核对**全部命中** | ✅ |
| §0.1 真契约 `'400'` 是 `$ref`、`'422'` 是内联 `content`、两键不同对象 | 我独立回读：`400 -> {"$ref": "../../_common/openapi.yaml#/components/responses/BadRequest"}`、`400 is 422? False` | ✅ |
| §7.1 提交 ① 的信息含 `` `$ref` `` 逐字 | `git show --format="%s"` ⇒ `test(aicore): 两档判据补 \`$ref\` 等价形态的覆盖…` | ✅ |
| §6 门禁 3 集成段 `68 passed, 1542 deselected` | **未复现**（见「未能验证的项」1） | ⚠ 未核 |
| §3 一次性探针的原始输出 | **无法离线复核**（文件已删）；但其每条**结论**我已用自建探针独立复现 | ⚠ 部分 |
| §7.3 声称未把产出写进 `.superpowers/` | `git status --porcelain` 全程空、范围 diff 只有 2 文件 | ✅（与"报告在 `docs/`"一致） |

---

## 分级发现

### Critical
无。

### Important
无。

### Minor（1）

**m-1 判据 docstring 首句的自我描述强于实际口径；报告 §4 又把「首句被改写」称作"原句保留"。**

- 实证：**A2-②** —— 一边 `$ref`、另一边把**同一目标的真实内容内联**（我用 `services/_common/openapi.yaml` 的 `BadRequest` 真内容 deepcopy 构造）**仍判绿**（`VERDICT = GREEN`）。也就是说判据实际覆盖的是「逐字同一 `$ref` 字符串」这一**语法子集**，而不是「同一份声明」这一语义全集。
- 判据 docstring 首句（`:1065`）写的是「`'400'` 与 `'422'` 两档是**两份不同的声明**」；真正的口径在第 3 段与更正块才收窄到"两种形态"。docstring **已登记**残余形态（`:1093-1096`）、报告 §5.1 也登记了，故**不是隐藏缺口、不阻断**；问题是**首句（判据的自我描述）比它守的东西强**——本组 R34「自述也是主张」。
- 报告 §4 的措辞不准确：它把两处"就地更正"统称「（同一纪律，**原句保留**）」，但第 1 条正文自己就写着「判据本体 docstring **首句由"是不同对象"改为"是两份不同的声明"**」——首句是**原地改写**，原句**没有**保留在任何地方（另一处「故 `is not` 在这里是…」也在 `:1071` 被原地改成「故这里的比较是…」）。真正"原句保留"的只有「覆盖边界」那一段（B6 已机械证明）。→ 自述与事实口径不一致（措辞层面）。
- **建议**（低风险、择一）：① 首句改为「两档是**两份不同的声明**（本判据的口径见下：同一对象 或 同一 `$ref` 字符串；语义等价仍未覆盖）」；② 或把首句的旧措辞也纳入更正块（如 `原首句：「…在解析后的文档里是不同对象。」`）；③ 报告 §4 把"原句保留"限定为「仅覆盖边界段」，第 1 条如实写成"首句改写（未保留原措辞）"。

### Nit（3）

**n-1 新增自证的「真契约内存副本」段与真契约形状强耦合：`responses["400"]["$ref"]`（`:1241`）假定 `'400'` 是**含 `$ref` 的映射**。**
若真契约的 `'400'` 将来改成内联声明，该步会以 `KeyError`/`TypeError` **报错**（不是判绿，故非假绿），但错误形态与"判据红了"混在一起，排查成本高。建议前置一行显式断言（例如 `assert isinstance(responses["400"], dict) and isinstance(responses["400"].get("$ref"), str), "本自证依赖真契约 '400' 为 $ref 形态"`），把"契约形状变了"与"判据红了"分开。

**n-2 `$ref` + 不同兄弟键这一形态未登记（我实测判红）。**
`{'$ref': R, description: A}` vs `{'$ref': R, description: B}` ⇒ 判据 **RED**。当前契约是 **OpenAPI 3.0.3**，3.0.x 下 `$ref` 的兄弟键被忽略 ⇒ 同一目标 ⇒ 判红**正确**；但同一 helper 若面对 **3.1**(`description`/`summary` 兄弟键有覆盖语义) 会把两份**可区分**的声明判红（假红）。建议在报告 §5 登记一行，免未来升版时变成未登记的假红。

**n-3 `_effective_declaration_identity` 对非映射声明返回 `("object", id(...))` 与对**内联映射**同一处理，语料里"两个值相等但不同对象"一律判绿（两份声明）——方向正确；但 helper 名里的 "identity" 在非映射分支上其实是"对象同一性"，与 `$ref` 分支的"目标标识"是两种语义混在一个返回值里。**仅命名/可读性，无行为影响，可不改。

### 已闭合 / 无需再记

- **必要性成立**：旧口径在该形态上判绿（A1a）、新口径判红（A1b），且新口径**严格强于**旧口径（A2b 穷举 0 反例）。
- **上一轮 `re-review-tiers-criteria.md` 的 Minor m-1（自证 ① 被标成"独立断言"）已按建议处置**：`test_the_two_tiers_comparison_discriminates`（`:1174`/`:1191`）、`test_dropping_the_declared_422_tier_fails_explicitly`（`:1322`/`:1339`）改标为「不是独立断言」，本轮新增用例同样沿用该口径。**注**：这两处改写在 `192df0c`（本范围起点）**之前**已经存在，不在本次 diff 内（AST 证明本范围未触碰）。
- **零覆盖丢失**：删除函数 0、既有 25 个 `test_*` AST 逐字相同、模块级旧语句全保留（B5）。
- **docstring 的「覆盖边界」原句逐字保留**（B6）。

---

## 未能验证的项

1. **集成段未复现**：报告 §6 门禁 3 自报 `68 passed, 1542 deselected in 39.48s`；题干 C7 只要求「契约文件 + 默认段 + ruff」且要求门禁不并发，我**未跑** `-m integration`，故该数字**未核**（基线 `68 passed` 与我的派单基线一致，但非本轮实测）。
2. **报告 §3 的一次性探针原始输出无法离线复核**：`services/aicore/tests/api/test_zz_tiers_ref_probe_TEMP.py` 已删除，我无法证明那段 `3 failed, 3 passed` 的文本**逐字**来自那次运行。我改为用**自建探针独立复现它主张的每一条结论**（旧口径盲 / 新口径红 / 别名形态仍红 / 两个不同 `$ref` 绿 / 真文档绿），结论**全部一致**；但"该输出就是从那份探针跑出来的"这一点属**未验证**。
3. **报告 §6.1 的 RUF002 历史不可复现**：`〔…〕` 首跑 2 errors 的**过程**无法重放（当前 `ruff check .` 全过，我已核）；只核了结果。
4. **`_REF_EQUIVALENT_TIERS_YAML` 的 `$ref` 目标是否真实存在**：我核了 `services/_common/openapi.yaml` 确有 `components.responses.BadRequest`（判据本身不解引用，此点不影响结论，已核）。
5. **未枚举本文件之外**其它可能退化形态的判据覆盖（如 `responses` 整体换成 list、`'400'` 写成 `null`）——超出本次限定范围。
6. **未核 `tasks.md` / `progress.md` 在 `192df0c` 之前的历史是否被动过**（R54 属控制者范围）；仅核了本范围 diff 只含 2 个文件。

---

## 只读收尾

```
$ git status --porcelain      # 空（探针删除后复核）
$ git rev-parse HEAD          # 41f68be0e9acfb89240057cd176ece2f6de5328a
```
