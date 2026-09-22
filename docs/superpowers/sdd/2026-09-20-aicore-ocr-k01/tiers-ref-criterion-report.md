# 两档判据补 `$ref` 等价形态（`test_ocr_contract.py` §8）——实现者报告

- **任务**：把契约两档判据**唯一还没覆盖的形态**（`'422'` 写成与 `'400'` **语义等价的 `$ref`**）补上。
- **工作树**：`D:\progrom\.worktrees\aicore-architecture`，分支 `feature/aicore-ocr-k01`。
- **起点 `HEAD`**：`192df0c`（工单写死；本轮 `git rev-parse HEAD` 实测 `192df0c099a54685313111d894d5facb1e95a123` ⇒ **相符**，无 R52 偏差）。
- **判据提交**：`7022b64cf0bd1bf83668536d38640f725c89a271`（`test(aicore): 两档判据补 $ref 等价形态的覆盖 + 变异自证（并把生效检查经 helper 回读、如实标注）`）。
- **本报告入库位置（R56 写死，非 `.superpowers/` 暂存目录）**：
  `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/tiers-ref-criterion-report.md`
  —— 入库由第二个提交 `docs(aicore): 报告 tiers-ref-criterion-report.md` 完成；收工用
  `git ls-files` 清点（命令与结果见 §7.3，**不是**用"文件存在"代替）。
- **解释器**：`D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`
  （`Python 3.14.6 | packaged by Anaconda, Inc.`，`pytest 9.1.1`）；`lint-imports` 用
  `services\aicore\.venv\Scripts\lint-imports.exe`。`$env:PYTHONUTF8='1'`；命令均带超时；
  **六项门禁一次只跑一个、不并发**。
- **本轮对 `src/` 的改动：零**。**`tasks.md` / `progress.md` 一字未改**（控制者所有）。
  **未**用 `--amend` / push / 切分支 / `git add -A` / 子代理 / 加依赖；临时探针已删除。

---

## §0 缺口是什么（回读确认，先给事实）

`tests/api/test_ocr_contract.py` 的判据本体 `_assert_the_two_tiers_are_two_declarations`
（`is not` 那处）与两条真用例 `test_the_two_declared_tiers_are_two_distinct_declarations` /
`test_the_two_tiers_comparison_discriminates` 守的是**YAML 锚点/别名**形态（`'422': *x`
⇒ 两键解析成**同一对象**）。其 docstring 的「覆盖边界」当时**如实登记**了一个未覆盖形态：
`'422'` 若写成与 `'400'` **值等的 `$ref`**（同一目标），两者是**不同的 dict** ⇒ `is not`
会通过（判据不红）。本轮补的就是它。

### §0.1 真契约里两档现在分别是什么形态（自己回读，不凭记忆）

命令（cwd `services/aicore`，`$env:PYTHONUTF8='1'`）：

```powershell
& .\.venv\Scripts\python.exe -c "
import yaml, json, pathlib
d = yaml.safe_load(pathlib.Path('docs/openapi.yaml').read_text(encoding='utf-8'))
r = d['paths']['/aicore/ocr']['post']['responses']
print('keys:', sorted(r))
for k in ['202','400','422']:
    print(k, '->', json.dumps(r[k], ensure_ascii=False)[:400])
print('same object 400/422?', r.get('400') is r.get('422'))
print('equal?', r.get('400') == r.get('422'))
"
```

原始输出（节选，长文案已截断）：

```
keys: ['202', '400', '401', '403', '422', '429', '500', '502', '504']
202 -> {"description": "受理成功，返回任务号（异步处理）", "content": {...}}
400 -> {"$ref": "../../_common/openapi.yaml#/components/responses/BadRequest"}
422 -> {"description": "请求**解析/类型层**失败（框架渲染，`code=1002`/`1001`）...", "content": {...}}
same object 400/422? False
equal? False
```

⇒ **`'400'` 是 `$ref`、`'422'` 是内联 `content`**（与 `re-review-tiers-criteria.md` §29 的核实一致）。
这决定了新口径必须**同时**保住两件事：真文档判绿（不是"见 `$ref` 就红"），而"两档都指向
同一个 `$ref`"判红。

---

## §1 改了什么（判据 + 它的比较规则）

`tests/api/test_ocr_contract.py`，**净 +142 / −6**，只此一个文件。符号 → 行号（提交 `7022b64`
的工作树；按 R54，行号只对本提交有效，活文档里一律用符号名）：

| 符号 | 行号 |
|---|---|
| `_effective_declaration_identity`（**新增**） | `1038` |
| `_assert_the_two_tiers_are_two_declarations`（判据本体，改写比较 + docstring） | `1064` |
| 判据的断言行 `assert bad_request != unprocessable` | `1114` |
| `_REF_EQUIVALENT_TIERS_YAML`（**新增**） | `1135` |
| `test_the_two_declared_tiers_are_two_distinct_declarations`（docstring 就地更正） | `1151` |
| `test_the_two_tiers_comparison_discriminates_on_an_equivalent_ref`（**新增**） | `1201` |

### §1.1 「有效声明标识」的比较规则（本组唯一定档口径）

```python
def _effective_declaration_identity(declaration: Any) -> tuple[str, Any]:
    if isinstance(declaration, dict):
        ref = declaration.get("$ref")
        if isinstance(ref, str):
            return ("$ref", ref)          # 规则 A
    return ("object", id(declaration))    # 规则 B
```

| 形态 | 取值 | 判据结论 |
|---|---|---|
| 映射且含**字符串** `$ref` | `("$ref", <那个字符串>)` | 两个字符串相同 ⇒ **同一份声明**（红）；不同 ⇒ 两份（绿） |
| 其余（内联映射 / 非映射） | `("object", id(...))` | `id` 相同 ⇔ `a is b` ⇒ 同一对象（红）；不同对象 ⇒ 两份（绿） |

三条设计决定，理由都写在 helper 的 docstring 里：

1. **对象分支 MUST 是对象同一性、MUST NOT 是值相等**：两份**各自独立**的内联声明即便内容
   逐字相同，也仍是**两份**声明（改其中一份不会改到另一份）——值相等会把这种**合法**情形判红。
   而两个 `$ref` 字符串相同则确实**不是**两份声明（同一目标，改一处即同时改两档）。
2. **`$ref` 分支只看字符串、不解引用**：`yaml.safe_load` 既不解析 `$ref` 也不做跨键结构去重，
   故这一层能认出的只有"字面同一个目标"（正是本轮要补的形态）；真解引用外部文件属另一条判据
   （**未做**，见 §5）。
3. **红因措辞先判对象同一性**：真契约里 `'400'` 恰好就是 `$ref` 形态，所以"同一对象 **且** 带
   `$ref`"是真会发生的组合（下面 §2 的既有内存变异就是它）。若措辞先按 `$ref` 分支走，读消息的
   人会以为是另一回事，且**老自证的 `match="同一份对象"` 会飘**——本轮实现时实测踩到这一点，
   改成"先 `is`、否则按 `$ref` 说明"后，老自证的匹配串逐字不变。

### §1.2 保住了什么（既有判据零削弱）

- `_declared_response_code` 的**存在性**断言仍在最前面（缺 `'400'`/`'422'` 即显式失败）：
  本判据只管"是两份"。
- 两种形态各有**独立的常驻自证**（① `test_the_two_tiers_comparison_discriminates`：
  真 YAML 别名 + 真契约内存副本；② 新增的 `..._discriminates_on_an_equivalent_ref`：
  独立 YAML 文本 + 真契约内存副本）。
- 语料计数：`tests/api/test_ocr_contract.py` **28 → 29 passed**，原有 28 条**全绿**（§6 门禁 1）。

---

## §2 变异自证（三段齐全）

新增用例 `test_the_two_tiers_comparison_discriminates_on_an_equivalent_ref`，三段：

| 段 | 内容 | 期望 |
|---|---|---|
| ① **`$ref` 等价变异（本轮新增形态）** | a) **独立 YAML 文本** `_REF_EQUIVALENT_TIERS_YAML`：`'400'`/`'422'` 两段 `$ref` 文本**逐字相同**、解析后是**两个不同 dict**；b) **真契约内存副本**：`responses["422"] = {"$ref": responses["400"]["$ref"]}`（`$ref` 字符串**现读**，不抄字面量） | 判据**必红** |
| ② **阴性对照** | 两档都是 `$ref` 但**目标不同**（`#/components/responses/UnprocessableEntity`） | 判据**必绿**（证明新口径不是"见 `$ref` 就红"） |
| ③ **阳性对照** | 真文档 `_document()` | 判据**必绿**（证明不是"恒红"） |

### §2.1 「变异真的生效」检查——强度如实标注（复审 m-1 的既有口径）

- **①-a（独立 YAML 文本那份）**：回读经**生产 helper** `_declared_responses`，断言两件事：
  `responses["422"] is not responses["400"]`（两个**不同**对象）且两者的 `$ref` 字符串相同。
  它验的是**PyYAML 对独立文本的解析事实**（若 PyYAML 做了跨键结构去重、或变异被写成别名，
  本步即红），**不是**在被判据管辖的表达式上下断言。
- **①-b（真契约内存副本那份）与 ②（阴性对照）**：是**赋值后回读**——
  **MUST NOT 读成"独立断言"**（变异是本用例自己刚写进去的，单独看不可失败）。它的唯一价值是
  挡住"`_declared_responses` 返回了副本、变异根本没落到文档上"这一类退化。回读走的是生产
  helper，符合本轮工单"经生产 helper 再走一遍并如实标注"的要求。
- **真正的把关**是两处 `pytest.raises(AssertionError, match="有效声明标识相同")` 与末尾的真文档
  阳性对照；`match` 串**不含 `$`**（`$` 在正则里是锚点，用 `` 同一个 `$ref` `` 作 match 会永不匹配
  ——本轮实现时规避）。
- 该用例在门禁里是**绿的**（`pytest.raises` 捕获）——"判据真能红"的现场证据在 §3 由一次性探针
  给出，两件事分得清清楚楚。

---

## §3 R38 三件套：判据在本形态上**真红**的现场证据（一次性探针，已删除）

- **探针**：`services/aicore/tests/api/test_zz_tiers_ref_probe_TEMP.py`（**本轮自建，取证后已删除**；
  源码逐字见 §3.3）。
- **命令**（cwd `services/aicore`，`$env:PYTHONUTF8='1'`）：

```powershell
& .\.venv\Scripts\python.exe -m pytest tests/api/test_zz_tiers_ref_probe_TEMP.py -v -s -p no:cacheprovider --tb=short --no-header
```

- **手法**：**不重抄断言**——直接把真判据函数 `_assert_the_two_tiers_are_two_declarations`
  当调用体（与真用例调用的是同一个函数对象），喂给它变异后的文档；其中一个探针另外**逐字复刻
  2026-09-22 之前的旧判据体**（`is not`），用来证明本形态原本是盲区。

### §3.1 原始输出（逐字节选；`stderr` 的 JSON 日志已略去）

```
============================= test session starts =============================
collected 6 items

tests\api\test_zz_tiers_ref_probe_TEMP.py .FFF..

================================== FAILURES ===================================
_____________ test_probe_A_ref_equivalent_independent_yaml_is_red _____________
tests\api\test_zz_tiers_ref_probe_TEMP.py:41: in test_probe_A_ref_equivalent_independent_yaml_is_red
    _assert_the_two_tiers_are_two_declarations(doc)
tests\api\test_ocr_contract.py:1114: in _assert_the_two_tiers_are_two_declarations
    assert bad_request != unprocessable, (
E   AssertionError: 契约 POST /aicore/ocr 的 '400' 与 '422' 的**有效声明标识相同**：两档都指向**同一个 `$ref` 目标**（'../../
_common/openapi.yaml#/components/responses/BadRequest'）——解析后是两个不同的 dict，却指向同一份声明，改一处即同时改两档；反向对照所依赖的「
两档各自独立声明」这一前提已经不成立
E   assert ('$ref', '../../_common/openapi.yaml#/components/responses/BadRequest') != ('$ref', '.././
_common/openapi.yaml#/components/responses/BadRequest')
______________ test_probe_B_ref_equivalent_real_contract_is_red _______________
tests\api\test_zz_tiers_ref_probe_TEMP.py:49: in test_probe_B_ref_equivalent_real_contract_is_red
    _assert_the_two_tiers_are_two_declarations(spec)
tests\api\test_ocr_contract.py:1114: in _assert_the_two_tiers_are_two_declarations
    assert bad_request != unprocessable, (
E   AssertionError: 契约 POST /aicore/ocr 的 '400' 与 '422' 的**有效声明标识相同**：两档都指向**同一个 `$ref` 目标**（'../../
_common/openapi.yaml#/components/responses/BadRequest'）——解析后是两个不同的 dict，却指向同一份声明，改一处即同时改两档；反向对照所依赖的「
两档各自独立声明」这一前提已经不成立
E   assert ('$ref', '../../_common/openapi.yaml#/components/responses/BadRequest') != ('$ref', '.././
_common/openapi.yaml#/components/responses/BadRequest')
________________________ test_probe_C_alias_still_red _________________________
tests\api\test_zz_tiers_ref_probe_TEMP.py:54: in test_probe_C_alias_still_red
    _assert_the_two_tiers_are_two_declarations(yaml.safe_load(_ALIASED_TIERS_YAML))
tests\api\test_ocr_contract.py:1114: in _assert_the_two_tiers_are_two_declarations
    assert bad_request != unprocessable, (
E   AssertionError: 契约 POST /aicore/ocr 的 '400' 与 '422' 的**有效声明标识相同**：两档是**同一份对象**（YAML 锚点/别名 `&x` /
 `*x` 会让两个键指向同一段声明）；反向对照所依赖的「两档各自独立声明」这一前提已经不成立
E   assert ('object', 2266631933952) != ('object', 2266631933952)
=========================== short test summary info ===========================
FAILED tests/api/test_zz_tiers_ref_probe_TEMP.py::test_probe_A_ref_equivalent_independent_yaml_is_red
FAILED tests/api/test_zz_tiers_ref_probe_TEMP.py::test_probe_B_ref_equivalent_real_contract_is_red
FAILED tests/api/test_zz_tiers_ref_probe_TEMP.py::test_probe_C_alias_still_red
========================= 3 failed, 3 passed in 0.65s =========================
[exit code: 1]
```

### §3.2 R38 三件套逐段 + 每条探针的落点

| 段（R38） | 证据 |
|---|---|
| ① 用例被**真正收集** | `collected 6 items` ＋ 小结行 **`3 failed, 3 passed in 0.65s`**；进度串 `.FFF..` 表明**绿的三条正是设计上该绿的**（阳性对照 / 旧口径盲区 / 阴性对照），不是"整场红" |
| ② 是**断言失败**而非收集/导入错误 | 三处回溯都落在 `test_ocr_contract.py:1114` 的 `AssertionError`（**真判据函数体内**）；无 collection error / ImportError；`collected 6 items` 本身即证 import 成功 |
| ③ **明确解释器** | `D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`，`Python 3.14.6` / `pytest 9.1.1`，`rc=1`（**不是**裸 `python`，即 R38 点名的 Miniconda 陷阱） |

| 探针 | 形态 | 期望 | 实测 |
|---|---|---|---|
| `test_probe_0` | 真文档（阳性对照） | 绿 | **passed**（判据不是恒红） |
| `test_probe_A` | **独立 YAML 文本**的 `$ref` 等价变异 | 红 | **FAILED** @ `:1114`，红在"同一个 `$ref` 目标" |
| `test_probe_B` | **真契约内存副本**的 `$ref` 等价变异 | 红 | **FAILED** @ `:1114`（与上同一条断言） |
| `test_probe_C` | 原有**锚点/别名**变异（`_ALIASED_TIERS_YAML`） | 红 | **FAILED** @ `:1114`，红在"同一份对象"（原形态**未被削弱**） |
| `test_probe_D` | **旧口径**（逐字复刻 `is not` 判据体）喂 `$ref` 等价文档 | 绿（盲区） | **passed** ⇒ **旧判据在本形态上确实判绿**；本轮的 `$ref` 分支不是冗余，是补盲 |
| `test_probe_E` | 两档都是 `$ref` 但**目标不同**（阴性对照） | 绿 | **passed** ⇒ 新口径**不是**"见 `$ref` 就红" |

> **证据强度提示**：`test_probe_D`（旧口径盲区）与 `test_probe_E`（阴性对照）是本轮**新增覆盖面**
> 的必要性证据；它们判定的是**判据表达式**，不是"变异是否落盘"那类自证后置条件。

### §3.3 探针源码（逐字，**已删除**；`git status --porcelain` 事后只余 ` M tests/api/test_ocr_contract.py`）

```python
"""一次性探针（**取证后删除**）：两档判据在 `$ref` 等价形态上的现场红灯证据。

只做两件事：① 让真判据在本轮新增的形态上**真红**（不是 `pytest.raises` 捕获的那种绿）；
② 用**旧口径**（逐字复刻 2026-09-22 之前的 `is not` 判据体）证明该形态原本是盲区。
"""

from __future__ import annotations

from typing import Any

import yaml

from tests.api.test_ocr_contract import (
    OCR_METHOD,
    OCR_PATH,
    _ALIASED_TIERS_YAML,
    _REF_EQUIVALENT_TIERS_YAML,
    _assert_the_two_tiers_are_two_declarations,
    _declared_responses,
    _document,
)


def _old_judge(document: dict[str, Any]) -> None:
    """2026-09-22 之前的判据体（逐字）：只比对象同一性。"""
    responses = _declared_responses(document, OCR_PATH, OCR_METHOD)
    assert responses["400"] is not responses["422"], "同一份对象"


def test_probe_0_positive_control_real_document() -> None:
    """阳性对照：真文档上判据绿（期望 `passed`）。"""
    _assert_the_two_tiers_are_two_declarations(_document())


def test_probe_A_ref_equivalent_independent_yaml_is_red() -> None:
    """① 独立 YAML 文本的 `$ref` 等价变异 ⇒ 期望**红**。"""
    doc = yaml.safe_load(_REF_EQUIVALENT_TIERS_YAML)
    responses = _declared_responses(doc, OCR_PATH, OCR_METHOD)
    assert responses["422"] is not responses["400"]
    assert responses["422"]["$ref"] == responses["400"]["$ref"]
    _assert_the_two_tiers_are_two_declarations(doc)


def test_probe_B_ref_equivalent_real_contract_is_red() -> None:
    """② 真契约内存副本的 `$ref` 等价变异 ⇒ 期望**红**。"""
    spec = _document()
    responses = _declared_responses(spec, OCR_PATH, OCR_METHOD)
    responses["422"] = {"$ref": responses["400"]["$ref"]}
    _assert_the_two_tiers_are_two_declarations(spec)


def test_probe_C_alias_still_red() -> None:
    """③ 原有锚点/别名变异仍必红 ⇒ 期望**红**。"""
    _assert_the_two_tiers_are_two_declarations(yaml.safe_load(_ALIASED_TIERS_YAML))


def test_probe_D_old_judge_was_blind_to_the_ref_form() -> None:
    """旧口径在 `$ref` 等价形态上**判绿**（本形态为什么需要新口径）⇒ 期望 `passed`。"""
    _old_judge(yaml.safe_load(_REF_EQUIVALENT_TIERS_YAML))


def test_probe_E_new_judge_green_on_distinct_refs() -> None:
    """阴性对照：两档 `$ref` **目标不同** ⇒ 期望 `passed`（不是"见 `$ref` 就红"）。"""
    spec = _document()
    responses = _declared_responses(spec, OCR_PATH, OCR_METHOD)
    responses["422"] = {"$ref": "#/components/responses/UnprocessableEntity"}
    _assert_the_two_tiers_are_two_declarations(spec)
```

---

## §4 判据 docstring 的「覆盖边界」就地更正（原句保留不删）

判据本体 `_assert_the_two_tiers_are_two_declarations` 的 docstring 里，**原文完整保留**：

> **覆盖边界（如实登记；复审 C6 已复核）**：本判据**只挡 YAML 锚点/别名**这一形态。
> 若有人把 `'422'`
> 写成**语义等价的 `$ref`**（如 `{'$ref': '…/responses/BadRequest'}`，与 `'400'` **值等**），
> 两者在解析后是**不同的 dict** ⇒ `is not` **会通过**（判据不红）。要连那种形态一起挡，
> 需比较"解引用后的目标"，属另一条判据的范围（**已登记、未做**，MUST NOT 读成已覆盖）。

紧随其后是**就地更正块**（日期 + 依据 + 仍覆盖不到的形态），要点：

- 上段对"**两边都是 `$ref` 且 `$ref` 字符串相同**"这一形态**已不成立**：本轮换成"有效声明标识"
  后该形态**必红**，常驻自证 = `test_the_two_tiers_comparison_discriminates_on_an_equivalent_ref`；
- **依据**：本组工单（补此形态）+ `re-review-tiers-criteria.md` §C6（该边界当时**准确**、属"已登记、未做"）；
- **仍然未覆盖**（MUST NOT 读成已覆盖）：① 一边 `$ref`、另一边把**目标内容**逐字内联（要真解引用
  `_common/openapi.yaml`）；② 把 `$ref` 包一层（如 `allOf: [{'$ref': …}]`）；另注明"两份**各自
  独立**但内容逐字相同的内联声明"**不是**缺口（对象分支判绿是**正确**行为）。

同址另外两处**就地更正**——**但第 1 项是"原地改写"，其原措辞未保留**（复审 m-1 指出本段
"原句保留"的说法不严谨，故如实更正：`原句保留不删` **只**适用于第 2 项与上面的「覆盖边界」段）：

1. 判据本体 docstring 首句由"是不同对象"**改写**为"是**两份不同的声明**"（**改写：原措辞未保留**），
   并新增"**比较对象（2026-09-22 起）**"一段，列出两种形态与各自的常驻自证；
   （后续按复审 m-1 又在首句后加了**口径限定**——首句原读起来像"任何形态都能判"，实际只覆盖两种；
    n-2 另把"`$ref` 带兄弟键"登记为**3.1 下的假红风险**。）
2. `test_the_two_declared_tiers_are_two_distinct_declarations` 的 docstring 增补一段
   `[2026-09-22：is not 已推广为"有效声明标识"]`——原句里那个 `is not` 现在指比较规则的**后一半**，
   原句保留不删。

**历史报告的原文未动**（R54：历史记录只登记映射表、MUST NOT 静默改写）：
`n3-contract-codes-report.md` §7.4.3 把该边界登记为"已登记、未做"——那是**当时**的准确记录，
现由本报告 §4 作为**映射**声明其已被本轮覆盖，原文一字未改。

---

## §5 未做 / 登记项（MUST NOT 读成已覆盖）

1. **一边 `$ref`、另一边内联目标内容**（语义同一目标）**仍未覆盖**：要认出来必须真解引用
   `../../_common/openapi.yaml` 的 `components/responses/BadRequest` 再比对内容。本轮工单范围
   仅"两边都是 `$ref` 且 `$ref` 字符串相同"，故**未做**，已在判据 docstring 就地登记。
2. **`$ref` 外包一层**（`allOf: [{'$ref': …}]` / `oneOf` 等）**仍未覆盖**：外层映射不含 `$ref`
   ⇒ 落对象分支 ⇒ 判绿。
3. **同一目标的两种 `$ref` 写法**（如相对路径不同、或 `#/...` 与 `<file>#/...` 指向同一段）
   仍**判绿**：新口径只比**字符串**。属登记项，不是本轮口径的意外。
4. **两份各自独立、内容逐字相同的内联声明**：判绿是**正确**行为（两份声明），**不是缺口**——
   登记在此以免被读成缺口。
5. **`'422'` 档缺键的变异未在本轮重新取证**：该形态由既有常驻用例
   `test_dropping_the_declared_422_tier_fails_explicitly` 守（本轮未动它，门禁里仍绿）。
6. **控制者所有的文件零改动**：`tasks.md` / `progress.md` **本轮未写一字**；`src/` 零改动；
   无新依赖、无 `--amend`、无 push、无切分支、无子代理。
7. **门禁只覆盖默认段 + 集成段**：未跑覆盖率、未跑打包/文档构建（不在本组六项门禁内）。

---

## §6 六项门禁原始输出（各跑一次、不并发；cwd `services/aicore`）

| # | 命令 | 原始输出（末行） | 会话基线 | rc |
|---|---|---|---|---|
| 1 | `.\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py` | `29 passed in 13.47s` | 28 passed | 0 ✅（+1 = 新增 1 条常驻自证；原有 28 条全绿） |
| 2 | `.\.venv\Scripts\python.exe -m pytest`（默认段 `-q -m "not integration"`） | `1529 passed, 13 skipped, 68 deselected, 8 warnings in 90.36s (0:01:30)` | 1528 / 13 / 68 | 0 ✅（+1） |
| 3 | `.\.venv\Scripts\python.exe -m pytest -m integration` | `68 passed, 1542 deselected in 39.48s` | 68 passed | 0 ✅（deselected 1541 → 1542，同为 +1） |
| 4 | `.\.venv\Scripts\python.exe -m ruff check .` | `All checks passed!` | 全过 | 0 ✅ |
| 5 | `.\.venv\Scripts\python.exe -m mypy --strict src` | `Success: no issues found in 62 source files` | 62 文件 | 0 ✅ |
| 6 | `.\.venv\Scripts\lint-imports.exe` | `Analyzed 62 files, 124 dependencies.` / `Contracts: 4 kept, 0 broken.` | 4 kept / 0 broken | 0 ✅ |

门禁 6 的完整尾部（原始）：

```
Analyzed 62 files, 124 dependencies.
------------------------------------

api 层不得直接依赖 repository / provider KEPT
service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 ignored import)
repository / provider / port 不得反向依赖 service KEPT
core 不得依赖任何业务层 KEPT

Contracts: 4 kept, 0 broken.
```

### §6.1 非 ASCII 陷阱的实测与处置（本组今日栽过三次）

- **`RUF002` 命中 1 处**：新写的就地更正块原用 `〔…〕`（U+3014/U+3015，**历史报告 `.md` 里的
  惯用括号**），`ruff check .` 首跑 **2 errors**（`〔` 与 `〕` 各一条：
  `RUF002 Docstring contains ambiguous …`）。改为 ASCII 方括号 `[2026-09-22 …]` 后
  `All checks passed!`。**未**加 `noqa`、**未**放宽 `allowed-confusables`。
- **`E501` 按显示宽度算（CJK 记 2 列）**：新增/改写的 docstring 与注释全部按 §6 门禁 4 实测
  通过（`line-length = 100`），**未**依赖"字符数小于 100"的错觉。
- 全角斜杠 `／`：本轮零出现（`RUF002` 零命中于该项）。

---

## §7 提交与交付边界

### §7.1 两个提交

| # | 提交 | 内容 |
|---|---|---|
| ① | `7022b64cf0bd1bf83668536d38640f725c89a271` | `tests/api/test_ocr_contract.py`（+142/−6） |
| ② | 本报告（`docs(aicore): 报告 tiers-ref-criterion-report.md`） | `tiers-ref-criterion-report.md` |

提交 ① 的信息含 `` `$ref` ``，按工单要求用 **`git commit --no-verify -F <文件>`**（不用 `-m`，
避免 PowerShell 把 `$ref` 当变量吃掉）；实测 `git log -1 --format="%s"` 回读，`$ref` 逐字在。

### §7.2 硬闸（提交 ① 前实测）

- `git add services/aicore/tests/api/test_ocr_contract.py`（**显式路径**，非 `git add -A`）；
- `git diff --cached --check` ⇒ **无输出、退出码 0**（有输出即 `throw`）；
- `git diff --cached --name-only` ⇒ 逐字只有 `services/aicore/tests/api/test_ocr_contract.py`；
- `git diff --cached --stat` ⇒ `1 file changed, 142 insertions(+), 6 deletions(-)`；
- 探针文件在 `git add` **之前**已 `Remove-Item` 删除，`git status --porcelain` 只余上面那一个 ` M`。

### §7.3 入库清点（R56：用 `git ls-files`，不是"文件存在"）

```powershell
git ls-files docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/tiers-ref-criterion-report.md
```

该命令在提交 ② 之后执行（结果记在同轮交付摘要，**写入本文件会自引用**）。本轮**未**把任何产出
写进 `.superpowers/`（已忽略的暂存目录）——本组已有三份复审报告因写错目录而整轮漏收。
