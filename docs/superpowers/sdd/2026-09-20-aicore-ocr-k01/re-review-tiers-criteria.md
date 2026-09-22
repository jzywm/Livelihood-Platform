# 限定范围复审：两档不同一判据 + 变异自证固化（`0b0db28..4c31fe7`）

**结论（一行）**：**`Approved with Minor`** —— 0 Critical / 0 Important / **1 Minor** / 2 Nit。

- 工作树 `D:\progrom\.worktrees\aicore-architecture`，分支 `feature/aicore-ocr-k01`，`HEAD = dca1dde`（复审期间未变）。
- 评审对象 = `git diff 0b0db28..4c31fe7` ⇒ 仅 `services/aicore/tests/api/test_ocr_contract.py`，`+188 / −6`（`git diff --stat` 实测）。
- **只读完成**：全部实验走「内存脚本 + `git show` 读对象」+ 一次 stdin 探针，**未写任何受控文件**，未 `git add` / 未 commit。
  复审开始与结束时 `git status --porcelain` **均为空**；`HEAD` 全程 `dca1dde`。唯一写入 = 本文件（`.superpowers/sdd/.gitignore:1:*` 已忽略，`git check-ignore -v` 实测命中）。
- 五条新判据全部**真实执行**（`-k` 选中 5 条，`5 passed, 23 deselected`），非 skip / 非 deselect。

---

## A. 五条新判据是不是「真判据」

### A1 逐条：恒真断言 / 期望值来源 / 三段齐全

| # | 判据 | 恒真？ | 期望值来源 | ① 变异生效（独立断言） | ② 阳性对照 | ③ 红在该红那条 |
|---|---|---|---|---|---|---|
| 1 | `test_the_two_declared_tiers_are_two_distinct_declarations` (`:1075`) | **否，可失败**（见 A3 实测） | 契约文档的**结构属性**（对象同一性），不从实现反推 | 不适用（判据本体，无数值期望） | 由 #2 末行 `:1110` 反向复核真文档绿 | 不适用 |
| 2 | `test_the_two_tiers_comparison_discriminates` (`:1086`) | 否 | 同上 | ①a `:1097`（真 YAML 别名 ⇒ 同对象）、①b `:1106`（内存副本并档）——**两条都是「赋值后立刻回读」的后置条件，见 Minor m-1** | `:1110` 真文档上调同一份判据 = 绿 | `:1100` / `:1107` `match="同一份对象"`（该串**唯一**可执行来源是 `:1053`） |
| 3 | `test_reverse_control_discriminates_on_the_business_code_dimension` (`:1113`) | 否 | 变异输入 `1001`、真用例既有期望 `1003`，**均非从实现回读** | `:1131`（HTTP 400）＋ `:1132`（业务码 1001）——**走真 HTTP 请求，可失败**（若 monkeypatch 未生效即红） | `:1127` 变异前调**真用例函数** `_reverse_control` = 绿 | `:1134` `match="业务码应为 1003"`（`:938` 模板仅在 `expected_code==1003` 时产出该串） |
| 4 | `test_reverse_control_discriminates_on_the_status_code_dimension` (`:1138`) | 否 | 同上 | `:1158`（HTTP 422）＋ `:1159`（`PARAM_MISSING_CODE`，未硬编码）——真 HTTP，可失败 | `:1152` 变异前 `_reverse_control` = 绿 | `:1163` `match="HTTP 状态码与契约声明不符"`（唯一可执行来源 `:934`） |
| 5 | `test_dropping_the_declared_422_tier_fails_explicitly` (`:1167`) | 判据本体可失败；**但 ① 是 `del` 后回读的后置条件（不可失败）——Minor m-1** | 键存在性，契约文档属性 | `:1187`（见 Minor m-1） | `:1182` 调**真用例** `test_declared_422_...`（现读文件 + 真请求）= 绿 | `:1189` `match="没有声明"`（唯一可执行来源 `:918`） |

**关键结论**：五条都**不是恒真**。① 的两种形态要分开看——#3/#4 的 ① 走**真 HTTP 请求**（真变异，可失败），#2/#5 的 ① 是「赋值/删除后立刻回读」（不可失败）。但**两条 #2/#5 整体仍非假绿**：③ 的 `pytest.raises` 若变异没传到判据读取的那个对象上，会以 `DID NOT RAISE`（`Failed`）**失败**，② 的阳性对照把「恒红」也堵住。故 ① 的问题只是**举证价值被 docstring 高估**，不是假绿（Minor m-1）。

**逐条「期望值是否从被测实现反推」**：五条**都不是**。#1/#2 比的是文档结构同一性；#3/#4 的期望是**变异输入**与**真用例既有期望**（`1001`/`1003`/`PARAM_MISSING_CODE`）；#5 是键存在性。未发现「跑一遍实现再把输出抄成期望」的形态。

**附带核实**：`test_the_two_tiers_comparison_discriminates` docstring `:1090` 说「真契约里 `'400'` 是 `$ref`、`'422'` 是内联 `content`」——属实（`docs/openapi.yaml:83-84` `$ref`、`:85-103` 内联 `description`/`content`）。

### A2 `pytest.raises` 用得对不对（宽窄逐处判断）

全文件（`tests/` 全树）**不存在**任何 `pytest.raises(AssertionError)`（无 `match`）的**可执行**代码——`Select-String` 命中的 5 处里，`test_desensitize.py:33/:470` 位于 docstring 内，`test_task_registry.py:403/:443` 是「解析器拒绝坏输入」的正常拒绝用例。故本文件五处 `raises` **全部带 `match`**，且：

| 位置 | 类型 | `match` | 判断 |
|---|---|---|---|
| `:1100` / `:1107` | `AssertionError` | `同一份对象` | **够窄**。该串在文件里出现 3 次（`:1053` 断言消息、`:1100`/`:1107` 自身调用），**可执行来源唯一**（`:1053`）。收集错误不会在测试体内发生；`_declared_response_code` 的缺键消息是「没有声明」、`_declared_responses` 的是「不是映射」，均不含该串。 |
| `:1134` | `AssertionError` | `业务码应为 1003` | **够窄**。`:938` 的 f-string 仅在 `expected_code==1003` 时产出该串 ⇒ 本案 1（`body={}`，expected 1001）红也不匹配；且 `:1131/:1132` 已把状态码钉在 400，故红**只能**落在案 2 的业务码断言上。 |
| `:1163` | `AssertionError` | `HTTP 状态码与契约声明不符` | **够窄**。唯一可执行来源 `:934`（业务码断言是「业务码应为」，不匹配）。 |
| `:1189` | `AssertionError` | `没有声明` | **够窄**。唯一可执行来源 `:918`。 |

**另一个必须核实的面（本组既有纪律）**：`test_desensitize.py:467` `MutationAnchorError` 刻意**不继承** `AssertionError`，理由是「变异构造失败」MUST NOT 伪装成「判据拒绝了变异体」。本 diff 的四处 `pytest.raises` **块内只有「判据/真用例调用」**，全部变异构造与生效断言都在 `with` **之外**（`:1097/:1106/:1131/:1132/:1157-1161/:1187`）⇒ 该纪律**未被破坏**。同文件 `:32-34` 还记着「判据内部只用 `assert`」（`pytest.raises` 在「本应抛却没抛」时抛 `Failed`，不是 `AssertionError`）——被判据包裹的三处（`:1052` 本体、`_assert_response_code`、`_declared_response_code`）**全部只用 `assert`**，未混入 `pytest.raises`。

**结论：五处 `raises` 宽窄合格，无「吞掉收集错误/其它异常」的假绿。**

### A3 `is not` 那条判据能不能真红（我自建文档的独立取证）

用自建（**不是**交付者的 `_ALIASED_TIERS_YAML`）的锚点/别名文档喂给**判据本体** `_assert_the_two_tiers_are_two_declarations`：

```
P1 real-doc GREEN (no raise)
P2 keys= ['400', '422'] id400= 2791108037184 id422= 2791108037184 same_object= True
P2 my-alias-doc RED AssertionError match= True | type= AssertionError
P2b 400 is 422 (module-const-free) = True | equal-values = True | ids differ-from-equal-dict = True
P2c vendor-const same_object= True ids= 2791107903424 2791107903424
P3 $ref same_object= False equal= True
P3 ref-doc GREEN (no raise)
P4 real 400 type= dict 422 type= dict same= False
P4-after-mutation same-doc RED AssertionError match= True | type= AssertionError
P4-fresh-_document() GREEN (no raise)
```

自建 YAML（`'400': &bad` / `'422': *bad`，两键都在）：

```yaml
paths:
  /aicore/ocr:
    post:
      responses:
        '400': &bad
          description: BadRequest (anchor target)
          content: {application/json: {schema: {type: object}}}
        '422': *bad
```

- **必红**：P2 红，且消息命中 `同一份对象` ⇒ 红在 `:1052` 那条 `is not` 上，**不是**因缺键（两键都在，缺键会走 `:918` 的「没有声明」）。
- **真文档上必绿**：P1 绿（另见门禁中 `:1075` 用例 passed）。
- **PyYAML 不深拷贝 ⇒ 两键同一对象：成立，给 `id()` 证据**：`id('400')==id('422')==2791108037184`（我的文档）、`2791107903424`（交付者常量），且 `is` 为 `True`（`is` 本身即权威）；同时 `inner["400"] == inner["422"]` 为 `True` 而 `id(...) != id({同值新字典})` ⇒ 相等**不是**把两个不同对象判等，就是**同一个对象**。
- 附带确认：`_document()` **每次现读文件**（`:121-125` 无缓存），故 `:1105` 对内存副本的并档**不泄漏**——P4 显示同一对象被并档后判据红，而 `_document()` 新取回后仍绿。

---

## B. 最小重构有没有动到三个真用例

### B4 机械证明：三个真用例可执行语义未变（AST / 去 docstring / 归一行号）

方法：`git show <rev>:<path>` 取两个 revision 的源码 → `ast.parse` → **剥掉所有 `Module/FunctionDef/ClassDef` 的首条 docstring `Expr`** → `ast.dump(include_attributes=False)`（**自动归一行号**；比原始源码/`co_code` 必然不等，因为 docstring 是常量，本组已栽过）。

```
sha256 old= c0c9ecca293177ff len= 39272
sha256 new= 2c7abf4aac45017d len= 46639
func count old/new = 41 48
ADDED  : ['_assert_the_two_tiers_are_two_declarations', '_declared_responses', 'test_dropping_the_declared_422_tier_fails_explicitly', 'test_reverse_control_discriminates_on_the_business_code_dimension', 'test_reverse_control_discriminates_on_the_status_code_dimension', 'test_the_two_declared_tiers_are_two_distinct_declarations', 'test_the_two_tiers_comparison_discriminates']
REMOVED: []
CHANGED bodies: ['_declared_response_code']
TARGET test_declared_400_matches_a_malformed_task_id: present_old=True present_new=True AST_EQUAL=True
TARGET test_declared_422_matches_a_parse_or_type_level_failure: present_old=True present_new=True AST_EQUAL=True
TARGET test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422: present_old=True present_new=True AST_EQUAL=True
module-level non-func stmts old/new: 39 43
all old module-level stmts preserved in new (as a multiset): True
added module-level stmts: 4 [ImportFrom(aicore.core, errors), ImportFrom(aicore.core.errors, PARAM_MISSING_CODE), Assign(_ALIASED_TIERS_YAML), Assign(_reverse_control)]
```

⇒ 41→48 个函数：**新增 7、删除 0、Bodies 变化的只有 `_declared_response_code` 一个**，**三个真用例 AST 逐字相同**（连 docstring 都未变：diff 无 hunk 落在 `:953-1025`）。模块级 39 条旧语句全部**原样保留**，只新增 4 条（2 条 import + 2 条常量）。

**被改的那一个函数的等价性，也机械证了**（把 `_declared_responses` 展开、`document := _document()` 后比对）：

```
OLD stmt kinds: ['Assign', 'Assert', 'Assert', 'Return']
NEW _declared_response_code stmt kinds: ['Assign', 'Assert', 'Return']
NEW _declared_responses stmt kinds: ['Assign', 'Assert', 'Return']
INDEX-EXPRESSION IDENTICAL: True
ISINSTANCE-ASSERT IDENTICAL: True
TAIL (Assert key + Return) IDENTICAL: True
PASS-THROUGH EXPR: IfExp(test=Compare(left=Name('document'), ops=[Is()], comparators=[Constant(None)]), body=Call(Name('_document')), orelse=Name('document'))
```

即：旧 `responses = _document()["paths"][path][method.lower()]["responses"]` 与新的 `_declared_responses(document, ...)` 首句**索引表达式逐字相同**（`document := _document()`），`isinstance` 断言、缺键断言、`return int(key)` 逐字相同 ⇒ `document is None` 路径下语义**完全未变**。

### B5 `document=None` 会不会绕开契约文件（默认成内存桩）

**不会。** 读源码证据：

- `_declared_response_code`（`:904-921`）唯一取文档处是 `:916`：
  `responses = _declared_responses(_document() if document is None else document, path, method)`。
- `_document()`（`:121-125`）**无缓存、无桩**：`yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))`，`OPENAPI = PROJECT_ROOT / "docs" / "openapi.yaml"`（`:80`）；解析结果不是 `dict` 即 `assert` 显式失败。
- 三个真用例调用处**全部不传 `document`**：`:965`、`:986`、`:1018` ⇒ 一律走 `_document()` 现读文件。
- 默认值是 `None` 而非任何模块级可变文档；模块级**不存在**「已解析文档」的全局常量（AST 证据见 B4：新增的模块级语句只有 2 个 import + 2 个常量 `_ALIASED_TIERS_YAML` / `_reverse_control`）。
- 交叉证据：B4 的 `INDEX-EXPRESSION IDENTICAL: True` 说明默认路径与原实现**同一个表达式**，不存在「默认改成内存桩」的替换面。

---

## C. 交付者自报的两条覆盖边界是否准确（R34）

### C6 「不用锚点、写成语义等价 `$ref` 的 `'422'` 不在覆盖内」——**准确**

自建 `'422': {$ref: '#/components/responses/BadRequest'}` 形态（与 `'400'` 逐字相同的 `$ref`）：

```
P3 $ref same_object= False equal= True
P3 ref-doc GREEN (no raise)
```

两键**值相等但对象不同**（`yaml.safe_load` 不解析 `$ref`、也不做跨键结构去重）⇒ **确实不红**，边界描述准确。报告 `§7.4.3`（`n3-contract-codes-report.md:650-652`）的登记与实际行为一致，且未把这条说成已覆盖。

### C7 「缺键变异只能喂 helper（真用例现读文件、无文档形参）」——**准确**

- 变异只喂给 helper：`test_dropping_the_declared_422_tier_fails_explicitly:1189-1190`
  `with pytest.raises(AssertionError, match="没有声明"): _declared_response_code(OCR_PATH, OCR_METHOD, "422", document=spec)`。
- 真用例确实拿不到文档形参：`test_declared_422_matches_a_parse_or_type_level_failure(api_client)` 的签名在 `:972`（**只有 `api_client`**），其 helper 调用在 `:986` 是 `_declared_response_code(OCR_PATH, OCR_METHOD, "422")`（**不传 `document`**）；另两条真用例同形（`:965`、`:1018`）。
- 故「真用例在缺键文档下也红」这一层**本轮确实没有机械取证**，交付者的登记（`n3-contract-codes-report.md:646-649`）**如实**。可补强的一句边界：被取证的只是「同一个函数的同一处断言」，**不是**「同一个调用点」——真用例走的 `document=None` 分支永不缺键。

---

## D. 门禁（原始输出，一次只跑一个）

解释器 `services\aicore\.venv\Scripts\python.exe`，`$env:PYTHONUTF8='1'`，cwd `services\aicore`。

**① `python -m pytest tests/api/test_ocr_contract.py`**
```
............................                                             [100%]
28 passed in 14.75s
```
（基线 28 passed ✅）

**② `python -m pytest`（默认段，ini `addopts = -q -m "not integration"`）**
```
1528 passed, 13 skipped, 68 deselected, 8 warnings in 107.87s (0:01:47)
```
（基线 `1528 passed / 13 skipped / 68 deselected` ✅ 逐字一致）

**③ `python -m ruff check .`**
```
All checks passed!
exit=0
```

**④ 补充（非门禁）：五条新判据真实执行**
```
collected 28 items / 23 deselected / 5 selected
tests\api\test_ocr_contract.py .....                                     [100%]
====================== 5 passed, 23 deselected in 1.20s =======================
```

**只读确认（收尾）**
```
$ git status --porcelain     # 空
$ git rev-parse --short HEAD # dca1dde
$ git diff --stat HEAD       # 空
```

---

## 分级发现

### Critical
无。

### Important
无。

### Minor（1）

**m-1 `test_the_two_tiers_comparison_discriminates:1106` 与 `test_dropping_the_declared_422_tier_fails_explicitly:1187` 的「① 变异真的生效（独立断言）」是赋值/删除的后置条件，结构上不可失败。**

- `:1105-1106`：`responses["422"] = responses["400"]` 紧接 `assert responses["422"] is responses["400"]` —— 对普通 `dict` 恒真。
- `:1186-1187`：`del responses["422"]` 紧接 `assert "422" not in responses` —— 对普通 `dict` 恒真。
- 二者和本组反复点名的「恒真假绿」**同类**，且 docstring 明确把它们标成「**独立断言**」（`:1121` 措辞、`:1173` 措辞）——按 R34（自述也是主张），这一标签**高估**了它们的举证价值：它们**不能**证明变异传到了判据读取的那份文档上。
- **未构成整体假绿**（已核）：若变异真没传到，`:1107` / `:1189` 的 `pytest.raises` 会以 `DID NOT RAISE` 失败；`:1110` / `:1182` 的阳性对照另行堵住「恒红」。#3/#4 的 ① 走**真 HTTP 请求**，属于真独立断言，不在本条内。
- 建议（择一，低风险）：删掉这两条 ① 断言并把 docstring 的「独立断言」改为「变异由 ③ 的 `DID NOT RAISE` 兜住」；或换成**非后置条件**的写法——例如断言判据**自己**导航到的对象就是被变异的那一个（`_declared_responses(spec, OCR_PATH, OCR_METHOD) is responses`），或直接用「**构造时就缺键**」的文档（而不是先 `del`）。

### Nit（2）

**n-1 `test_reverse_control_discriminates_on_the_business_code_dimension:1129/:1132` 硬编码 `1001`。**
`PARAM_MISSING_CODE` 已在 `:73` 导入（另一维 `:1155` 就用的它），这里写成字面量 `1001` 反而让「串到**另一档**的码」这一语义不自描述。若将来平台把缺参码改成别的值，本变异会退化成 no-op（届时 `pytest.raises` 会以 `DID NOT RAISE` 报错，故只是可读性/稳健性 Nit，非假绿）。建议 `monkeypatch.setattr(ocr_module, "PARAM_VALUE_CODE", PARAM_MISSING_CODE)` 并同步 `:1132`。

**n-2 判据的「已知边界」只登记在报告里，没随判据本身入档。**
`_assert_the_two_tiers_are_two_declarations` 的 docstring（`:1039-1047`）解释了「为什么 `is not` 可失败」，但**未**写明 C6 那条边界（`$ref` 等价 / 逐字重复的内联副本**不红**）。该边界目前只在 `n3-contract-codes-report.md:650-652`。按本仓 R55「说明文字与判据同址」的既有风格，建议在判据 docstring 里加一行「已知边界」。

### 已闭合（无需再记）

- `re-review-m1-tautology.md` 的**唯一残留 Minor m-1**（`responses["400"] is not responses["422"]` 无判据）——**已闭合**，且经我自建锚点文档独立取证**可失败**（A3）。
- `n3-contract-codes-report.md` §5（`:348-356`）登记的「变异自证未固化」——**已闭合**：三条 `test_..._discriminates` 常驻、每次门禁都跑（D④ 实测 5 selected / 5 passed）。
- 「零覆盖丢失 / 三个真用例未被波及」——B4 以 AST 机械证明（三个真用例逐字相同、删除函数 0 个）。

---

## 未能验证的项

1. **集成段**（`-m integration`，基线 68 passed）**未复现** —— 工单 D8 只要求契约文件 + 默认段 + ruff，且要求门禁不并发。
2. **`mypy --strict src`（基线 62 文件）与 `import-linter`、`tests/structural/*` 的专项结论未复现** —— 不在 D8 列表内（默认段已隐含跑过 `tests/structural`，但我未单独取该段的原始输出）。
3. **本报告未重新判定 `n3-contract-codes-report.md` §7.4 之外的报告主张**（例如 `§1.2` 的 `+36` 算术、`er.md` 行号引用、apifox drift）——均超出本次限定范围。
4. **未机械取证「若变异为 no-op，这两条自证会失败」**：未在真源码上做「去掉 monkeypatch」的对照组（那需要改动受控文件）。该结论目前由 `pytest.raises` 的 `DID NOT RAISE` 语义 + `:1127/:1152/:1182` 的阳性对照**推定**，非本轮实测。
5. **未验证真实契约在「锚点/别名」之外的其它退化形态**（如 `responses` 换成 `list`、`'400'` 写成 `null`）是否都有判据守着 —— 那些属 `_declared_responses` 的 `isinstance` 断言与其它既有判据，本轮未逐条枚举取证。
