# M-1 处置限定范围复审（独立复审者 · 第四轮）

- **复审对象**：`git diff 36021cf..a604564`（2 提交 / 3 文件）
  - ① `60ecd63` `test(aicore): 去掉反向对照里两条恒真断言…`
  - ② `a604564` `docs(aicore): 更正 N-3 报告的归因与用例计数口径`
- **工作树**：`D:\progrom\.worktrees\aicore-architecture`，分支 `feature/aicore-ocr-k01`，**HEAD = `a604564`**（复审开始与结束各核一次）
- **解释器**：`services\aicore\.venv\Scripts\python.exe` —— `Python 3.14.6` / `pytest 9.1.1`（实测，见 §Q5）
- **环境**：Windows + PowerShell 5.1，`$env:PYTHONUTF8='1'`，门禁**一次只跑一个、不并发**
- **只读纪律**：受控文件零改动（临时探针文件已删除）；**未** `git add` / 未 commit；结束时 `git status --porcelain` **空输出**

---

## 结论

**`Approved with Minor`** —— 0 Critical / 0 Important / **1 Minor** / 2 Nit。

两条恒真断言**已从可执行代码里真正消失**（残留命中全在 docstring 说明文字内，`:992-996`）；
删除后**反向对照仍有判别力**（我自建 3 个退化：状态码维红在 `test_ocr_contract.py:916`、业务码维红在 `:921`）；
归因更正是**就地更正且原句保留**，"该报告从未写过『degrade 原有 10 条』"这句**独立核对成立**（交付者没有假造待改的话）；
七项门禁**逐条复现**（`23` / `7` / `30 passed` / `1523 passed, 13 skipped, 68 deselected` / `68 passed` / `ruff All checks passed!` / `mypy Success` / `Contracts: 4 kept, 0 broken`）。

唯一 Minor 是**不是回归**的残留：M-1 建议里那条"改成对**契约对象**的比对"（`responses["400"] is not responses["422"]`）未被采纳，
交付者走了另一条分支（删除 + 报告/ docstring 双处撤回归因，M-1 亦允许）。删掉的那条断言**本来也验不到**这件事（它比的是 `int`），
故**零真实覆盖丢失**；但"契约里两档不是同一个对象"至今**没有任何判据**（详见 §Q3）。

---

## 分级清单

### Critical（0）

无。

### Important（0）

无。

### Minor（1）

#### m-1 契约里 `'400'` 与 `'422'` 两档的**对象级不同一**仍无判据（M-1 的第一条建议未采纳）

- **位置**：`services/aicore/tests/api/test_ocr_contract.py:976-1006`（反向对照）
- **事实**：被删的 `assert declared_400 != declared_422` 比较的是 `_declared_response_code()` 的返回值，
  而该函数 `return int(key)`（`:904`）⇒ 它**结构上不可能**发现"两个键指向同一段 YAML"（如 `'422': *bad_request` 锚点别名）。
  删掉它**没有**丢任何既有能力；但也**没有**补上 M-1 建议的 `responses["400"] is not responses["422"]` 那一维。
- **现状保证**（我核过、也实测过）：
  - **存在性**由 `_declared_response_code()` 的 `assert key in responses`（`:900-903`）显式保证 —— 缺键即 `AssertionError`；
    `'400'` 键由反向对照 `:999` 与 `test_declared_400_matches_a_malformed_task_id`（`:948`，走 tasks 路径）现读，
    `'422'` 键由 `test_declared_422_matches_a_parse_or_type_level_failure`（`:969`）现读。
  - **对象不同一**：无人保证（既不是本轮的回归，删前也没有）。
- **建议**（择一，均非阻断）：① 采纳 M-1 原建议加一条 `assert responses["400"] is not responses["422"]`（或比 `description`/`$ref`）；
  ② 在 `n3-contract-codes-report.md` §2.1 的更正块里**显式登记为"已知未覆盖"**，免得后来的复审把它误读成"两档关系已被守住"。

### Nit（2）

#### n-1 docstring 里逐字留了被删断言的字面（与上一轮 N-1 同一类机械扫描坑）

- **位置**：`test_ocr_contract.py:992-993`
  逐字含 `` `declared_400 != declared_422` `` 与 `` `status_code != declared_422` ``。
- 这条**是**说明文字（在 `"""` 内，语义明写"本条原先还有两条断言已按复审 Minor（M-1）删除"），**不是**真断言 ——
  我已用可执行证据排除了"真断言"的可能（§Q1）。但任何"grep 一下还有没有恒真断言"的机械复核都会**先命中这里**（本次我自己就命中并逐条判定了）。
- **建议**：写成不逐字复现的形态（如「原两条断言（`declared_400` 与 `declared_422` 的不等比较、以及状态码不等于 `'422'` 那一条）」），或在该行后缀「引号内为已删除原文，非活断言」。

#### n-2 变异自证仍是一次性探针、源码未固化（**同上一轮 M-4，本轮范围外，不重复计为新增问题**）

- 交付者的 `tests/api/test_zz_m1_probe_TEMP.py` 已删除（我复核 `glob **/*zz_m1*` **无命中**、`__pycache__` 无残 `.pyc`），
  故其逐字输出可从 `evidence/n3-m1-tautology-removal-probe.txt` 读，但**探针本体不可重跑**。
- 本轮复审我自己的探针同样是一次性（**源码已逐字附在 §Q2**，不随仓库交付，供后来者复原用）。

---

## §Q1 两条恒真断言是否真的从"可执行代码"里去掉了

**答：是，已真正去掉；剩余命中全部是 docstring 说明文字。**

命令（工作树根）：

```powershell
git diff --stat 36021cf..a604564
git diff 36021cf..a604564 -- services/aicore/tests/api/test_ocr_contract.py
```

原始输出（节选，逐字）：

```
 .../evidence/n3-m1-tautology-removal-probe.txt     |  71 ++++++++++++
 .../n3-contract-codes-report.md                    | 120 +++++++++++++++++++++
 services/aicore/tests/api/test_ocr_contract.py     |  34 +++---
 3 files changed, 208 insertions(+), 17 deletions(-)
```

```
-    declared_422 = _declared_response_code(OCR_PATH, OCR_METHOD, "422")
-    assert declared_400 != declared_422, (
-        f"契约把 `'400'` 与 `'422'` 声明成了同一个码（{declared_400}）：本对照失去意义"
-    )
-
     cases = (
-        ({}, 1001, "缺必填 imageKey"),
-        ({"imageKey": IMAGE_KEY, "docType": "NOPE"}, 1003, "docType 非枚举"),
-    )
-    for payload, expected_code, why in cases:
-        response = _post_ocr(api_client, payload)
-        _assert_response_code(response, declared_400, expected_code)
-        assert response.status_code != declared_422, (
-            f"{why} 落到了 `'422'` 档：本接口自己声明的必填/枚举 MUST 走业务路径（400）"
-        )
+        ({}, 1001),
+        ({"imageKey": IMAGE_KEY, "docType": "NOPE"}, 1003),
+    )
+    for payload, expected_code in cases:
+        _assert_response_code(_post_ocr(api_client, payload), declared_400, expected_code)
```

全工作树 grep（`declared_400 != declared_422|status_code != declared_422|declared_422`，18 命中）逐条判定：

| 文件 : 行 | 命中原文 | 判定 |
|---|---|---|
| `test_ocr_contract.py:969` | `declared_422 = _declared_response_code(OCR_PATH, OCR_METHOD, "422")` | **真代码，但不是被删的那两条**：这是 `test_declared_422_matches_a_parse_or_type_level_failure` 自己的局部变量（`:955-973`），本轮**本就该留** |
| `test_ocr_contract.py:992` | `**本条原先还有两条断言已按复审 Minor（M-1）删除**：\`declared_400 != declared_422\`` | **docstring 说明**（`test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422` 的 `"""` 内，函数 `def` 在 `:976`，docstring 结束于 `:998`，语句体从 `:999` 开始） |
| `test_ocr_contract.py:993` | `` 与 `status_code != declared_422` —— 前者恒真… `` | **docstring 说明**（同上） |
| `test_ocr_contract.py:996` | ``档本身仍由 `test_declared_422_matches_a_parse_or_type_level_failure` 现读契约守着；`` | **docstring 说明**（同上） |
| `report:191/200/201/376/377/379/397`、`progress.md:1678`、`evidence/n3-mutation-probe-output.txt:28-29` | — | 文档/历史证据里的引用，非可执行代码 |

可执行体的现文（`:999-1006`，逐字）：

```python
    declared_400 = _declared_response_code(OCR_PATH, OCR_METHOD, "400")

    cases = (
        ({}, 1001),
        ({"imageKey": IMAGE_KEY, "docType": "NOPE"}, 1003),
    )
    for payload, expected_code in cases:
        _assert_response_code(_post_ocr(api_client, payload), declared_400, expected_code)
```

⇒ 该函数里**没有任何**比较 `declared_400`/`declared_422` 的 `assert`；`declared_422` 这个名字在该函数内已不存在。

---

## §Q2 删除后反向对照还有没有判别力（自建退化 + R38 三件套）

**答：有。我自建 4 个用例（1 阳性对照 + 3 退化），3 个退化全部必红，且两维各自红在该红的那一条。**

- **探针**：`services/aicore/tests/api/test_zz_rr_m1_probe_TEMP.py`（**我自建**，取证后已删除；源码见本节末）
- **命令**（cwd `services/aicore`，`$env:PYTHONUTF8='1'`）：
  `.\.venv\Scripts\python.exe -m pytest tests/api/test_zz_rr_m1_probe_TEMP.py -v -s -p no:cacheprovider --tb=short --no-header`
- **手法**：**不重抄断言**，只把真用例函数
  `tests.api.test_ocr_contract.test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422`
  import 进来当调用体，喂给它退化后的 client；每个退化**先独立断言退化真的生效**（不经任何被判据管辖的表达式）。
- **对 `src/` 的改动：零**（最小 app + `monkeypatch` 内存变异）。

原始输出（逐字节选；`stderr` 里的 JSON 日志已略去）：

```
============================= test session starts =============================
collected 4 items

tests\api\test_zz_rr_m1_probe_TEMP.py POSITIVE CONTROL OK: 真 app 上反向对照仍绿
.DEGRADATION A EFFECTIVE: HTTP 422 code=1001
FDEGRADATION B EFFECTIVE: HTTP 422 code=1001
FDEGRADATION C EFFECTIVE: HTTP 400 code=1001
F

================================== FAILURES ===================================
___________ test_probe_A_required_and_enum_handed_back_to_pydantic ____________
tests\api\test_zz_rr_m1_probe_TEMP.py:65: in test_probe_A_required_and_enum_handed_back_to_pydantic
    reverse_control(client)
tests\api\test_ocr_contract.py:1006: in test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422
    _assert_response_code(_post_ocr(api_client, payload), declared_400, expected_code)
tests\api\test_ocr_contract.py:916: in _assert_response_code
    assert response.status_code == declared_status, (
E   AssertionError: HTTP 状态码与契约声明不符：契约 400、实际 422——{"code":1001,"message":"参数缺失","data":null,...}
E   assert 422 == 400
________________ test_probe_B_real_app_required_mapped_to_422 _________________
tests\api\test_ocr_contract.py:916: in _assert_response_code
    assert response.status_code == declared_status, (
E   AssertionError: HTTP 状态码与契约声明不符：契约 400、实际 422——{"code":1001,"message":"缺少必填字段 imageKey（证照图像 OSS 对象键）",...}
E   assert 422 == 400
______________ test_probe_C_real_app_enum_code_collapses_to_1001 ______________
tests\api\test_ocr_contract.py:921: in _assert_response_code
    assert actual == expected_code, (
E   AssertionError: 业务码应为 1003，实际 1001：{"code":1001,"message":"docType 取值非法：只能是 ['BUSINESS_LICENSE', 'PERMIT', 'INSPECTION_REPORT'] 之一",...}
E   assert 1001 == 1003
=========================== short test summary info ===========================
FAILED tests/api/test_zz_rr_m1_probe_TEMP.py::test_probe_A_required_and_enum_handed_back_to_pydantic
FAILED tests/api/test_zz_rr_m1_probe_TEMP.py::test_probe_B_real_app_required_mapped_to_422
FAILED tests/api/test_zz_rr_m1_probe_TEMP.py::test_probe_C_real_app_enum_code_collapses_to_1001
========================= 3 failed, 1 passed in 0.81s =========================
rc=1
```

| 用例 | 退化形态 | 独立断言（不看判据） | **红落点 / 哪一维** |
|---|---|---|---|
| `test_probe_0` | 无（阳性对照，真 app） | — | **绿**（证明反向对照不是恒红） |
| `test_probe_A` | 最小 app：`imageKey: str`（必填）+ `docType: DocType`（枚举注解）+ **真** `register_exception_handlers` ⇒ `{}` 由框架渲染 | `HTTP 422 code=1001` | `test_ocr_contract.py:916` — **状态码维** `assert 422 == 400` |
| `test_probe_B` | **真 app + 真业务路径**：`monkeypatch` 把 `HTTP_STATUS_BY_ERROR_CODE[1001]` 改成 `422`（必填走 `ParamError(1001)`，但档位串到 422） | `HTTP 422 code=1001`（日志 `业务异常 code=1001 http=422`） | `test_ocr_contract.py:916` — **状态码维** |
| `test_probe_C` | **真 app + 真业务路径**：`monkeypatch` 把 `aicore.api.ocr.PARAM_VALUE_CODE` 改成 `1001`（档位仍 400，枚举码串档） | `HTTP 400 code=1001` | `test_ocr_contract.py:921` — **业务码维** `assert 1001 == 1003` |

**R38 三件套**：

| 段 | 证据 |
|---|---|
| 用例被**真正收集** | `collected 4 items` ＋ 小结行 `3 failed, 1 passed in 0.81s`（探针**未**红在".", 阳性对照那一条是绿的） |
| 是**断言失败**而非收集/导入错误 | 三处回溯都落在 `test_ocr_contract.py:916` / `:921` 的 `AssertionError`（真判据函数体内），无 collection/import error；`collected 4 items` 本身即证 import 成功 |
| **明确解释器** | `services\aicore\.venv\Scripts\python.exe`，`Python 3.14.6` / `pytest 9.1.1`，`rc=1` |

探针源码（逐字，已删除）：

```python
"""独立复审探针（一次性；取证后删除）。"""
from __future__ import annotations
from typing import Any
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import BaseModel
import aicore.api.ocr as ocr_module
import aicore.core.errors as errors_module
from aicore.api.deps import ACCOUNT_ID_HEADER
from aicore.api.ocr import DocType
from aicore.core.errors import register_exception_handlers
from tests.api.test_ocr_contract import (
    test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422 as reverse_control,
)

_HDR = {ACCOUNT_ID_HEADER: "rr-probe-account"}


class _DegradedBody(BaseModel):
    imageKey: str  # noqa: N815
    docType: DocType  # noqa: N815


def _degraded_pydantic_client() -> TestClient:
    app = FastAPI()
    register_exception_handlers(app)

    @app.post("/aicore/ocr")
    def _submit(body: _DegradedBody) -> dict[str, Any]:  # pragma: no cover
        return {"code": 0, "message": "should not reach", "data": None}

    return TestClient(app)


def test_probe_0_positive_control_real_app_is_green(api_client: TestClient) -> None:
    reverse_control(api_client)
    print("POSITIVE CONTROL OK: 真 app 上反向对照仍绿")


def test_probe_A_required_and_enum_handed_back_to_pydantic() -> None:
    client = _degraded_pydantic_client()
    raw = client.post("/aicore/ocr", json={}, headers=_HDR)
    print(f"DEGRADATION A EFFECTIVE: HTTP {raw.status_code} code={raw.json()['code']}")
    assert raw.status_code == 422, f"退化未生效：{raw.status_code} {raw.text[:120]}"
    assert raw.json()["code"] == 1001, raw.text[:160]
    reverse_control(client)


def test_probe_B_real_app_required_mapped_to_422(
    api_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    patched = dict(errors_module.HTTP_STATUS_BY_ERROR_CODE)
    patched[1001] = 422
    monkeypatch.setattr(errors_module, "HTTP_STATUS_BY_ERROR_CODE", patched)
    raw = api_client.post("/aicore/ocr", json={}, headers=_HDR)
    print(f"DEGRADATION B EFFECTIVE: HTTP {raw.status_code} code={raw.json()['code']}")
    assert raw.status_code == 422, f"退化未生效：{raw.status_code} {raw.text[:120]}"
    assert raw.json()["code"] == 1001, raw.text[:160]
    reverse_control(api_client)


def test_probe_C_real_app_enum_code_collapses_to_1001(
    api_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(ocr_module, "PARAM_VALUE_CODE", 1001)
    raw = api_client.post(
        "/aicore/ocr", json={"imageKey": "rr/probe.png", "docType": "NOPE"}, headers=_HDR
    )
    print(f"DEGRADATION C EFFECTIVE: HTTP {raw.status_code} code={raw.json()['code']}")
    assert raw.status_code == 400, f"退化未生效：{raw.status_code} {raw.text[:120]}"
    assert raw.json()["code"] == 1001, raw.text[:160]
    reverse_control(api_client)
```

（`_HDR` 走 `ACCOUNT_ID_HEADER`，与真判据 `_post_ocr` 同一形态；`monkeypatch` 在**调用期**生效——
`_handle_ai_core_error`（`core/errors.py:464`）按模块全局查表，`require_doc_type`（`api/ocr.py:209`）同理。）

---

## §Q3 有没有因为删断言而丢掉覆盖

**答：既有覆盖零损失；有一条**从未存在过**的能力仍未被补上（见 Minor m-1）。**

1. **被删的两条本来验不到任何东西**（源码证据）：
   - `_declared_response_code`（`:888-904`）的返回是 `int(key)`（`:904`）⇒ `declared_400 != declared_422` 恒为 `400 != 422`；
   - `:1004` 的 `status_code != declared_422` 被同一循环上一层 `_assert_response_code(..., declared_400, …)` 蕴含
     （`_assert_response_code` 第一维就是 `assert response.status_code == declared_status`，`:916`），故也不可能失败。
2. **"契约里 `'400'` 与 `'422'` 两档都存在"现在由谁保证 ⇒ `_declared_response_code()` 把缺键做成显式失败**：

```python
    responses = _document()["paths"][path][method.lower()]["responses"]
    assert isinstance(responses, dict), (...)
    assert key in responses, (
        f"契约 {method} {path} **没有声明** '{key}' 这一档响应：实际声明 {sorted(responses)}"
        f"——档位不存在时本判据 MUST 显式失败，MUST NOT 退化成「观测到 4xx 就算过」"
    )
    return int(key)
```
   （`test_ocr_contract.py:896-904`）

   调用点：`'400'` ⇒ 反向对照 `:999`（+ `:948` tasks 路径）；`'422'` ⇒ `:969`。两档任一被从契约里删掉，都会在**收集后的执行期**红。
3. **实测该保证真的生效**（内存变异，**未写任何文件**；`_document` 就地替换为缺 `'422'` 键的映射）：

```powershell
$code | & .\.venv\Scripts\python.exe -
```

```
REAL CONTRACT response keys: ['202', '400', '401', '403', '422', '429', '500', '502', '504']
declared 400/422 -> 400 422
KEY-ABSENT -> AssertionError: 契约 POST /aicore/ocr **没有声明** '422' 这一档响应：实际声明 ['400']——档位不存在时本判据 MUST 显式失败，MUST NOT 退化成「观测到 4xx 就算过」
rc=0
```

4. **代价**：`'400'`/`'422'` 两档**对象级不同一**（YAML 锚点别名等）无人守 —— 但这是**新增能力缺口**，不是本轮回归（被删的断言比的是 `int`，同样发现不了）。已记为 Minor m-1。

---

## §Q4 报告更正是否诚实

**答：诚实。①§2.1 就地更正且原句保留；②"该报告本身从未写过『degrade 原有 10 条』"独立核对**成立**，交付者没有假造一句待改的话。**

1. **原位 + 保留原句**：报告 diff 的 numstat 是 **`120 0`（纯新增、零删除）**；§2.1 表格第 3 行末的原句
   （`n3-contract-codes-report.md:192`：「…并把 `'400'`/`'422'` 两档都现读出来先证不是同一个键」）**逐字未动**，
   更正在其后以带日期的引用块追加（`:198-208`），块首逐字写着「**上面表格里的原句保留不删**」，并自陈
   「**把守护力记错了对象**」、点名两条断言恒真的理由、说明已删除（提交 ①，±17 行）、指向
   `evidence/n3-m1-tautology-removal-probe.txt` 与本文第 ⑥ 节。
   `git diff --numstat 36021cf..a604564` 原始输出：

```
71	0	docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/evidence/n3-m1-tautology-removal-probe.txt
120	0	docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/n3-contract-codes-report.md
17	17	services/aicore/tests/api/test_ocr_contract.py
```

2. **独立核对"报告从未写过那句"**：把该报告**所有历史版本**逐版 diff 后搜 `10 条` / `degrade`：

```powershell
git log --all -p -- docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/n3-contract-codes-report.md |
  Select-String -Pattern "degrade.*10|10 条"
```

原始输出（**唯一命中**，且是 `a604564` 新增的那句本身）：

```
+- 题面里"`test_ocr_degrade.py` **原有 10 条**"这一错口径出自**派单工单**（不是本报告：本报告此前逐行核过，
```

   现文 `:448-452`（§6.3）与 `:37/:126/:149/:158`（degrade 的行号引用，均不含条数）一致 ⇒ 报告**此前确实没有**任何 degrade 条数口径。
   错口径的真实出处独立找到两处，均指向**派单工单**、且被控制者自己认领：

   - `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/progress.md:1744-1745`（`git blame` 逐字：`36021cfa`）：
     「**另一处更正（控制者自己写错的）**：我在派单工单里写 `test_ocr_degrade.py`"**原有 10 条**"，复审实测**收集 7 条**（`test_ocr_contract.py` 23 ＋ `test_ocr_degrade.py` 7 = **`30 passed`**）⇒ **以实测为准**。」
     ⇒ 报告 §6.3「已由控制者提交 `36021cf` 在 `progress.md:1744-1745` 就地更正」**逐字成立**。
   - `D:\progrom\AI_DEV_LOG\2026-09-21.md:345`：「**它还纠正了我两处**：① 我在派单里写 `test_ocr_degrade.py`"原有 10 条"，实测**收集 7 条**…」
     （同文件 `:349-351` 记「实现者**拒绝假造更正**…因此**没有**在报告里编造一句"待改的话"」——与我的独立结论一致。）

3. 报告其它可核事实：`§6.5` 称"本报告自 `55dc868` 起已入库" ⇒ `git log --reverse -- <report>` 首条正是 `55dc868`，成立；
   `§6.1` 称删断言"±17 行、用例条数不变" ⇒ numstat `17 17`、门禁 `23 passed`，成立。

---

## §Q5 门禁（自己复现；一次只跑一个、不并发）

| # | 命令（cwd `services/aicore`） | 我的原始输出（末行） | 会话基线 | rc |
|---|---|---|---|---|
| 1 | `.\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py` | `23 passed in 7.50s` | 23 | 0 |
| 2 | `.\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_degrade.py` | `7 passed in 0.28s` | 7 | 0 |
| 2b | `.\.venv\Scripts\python.exe -m pytest tests/api/test_ocr_contract.py tests/api/test_ocr_degrade.py` | `30 passed in 9.28s` | 30 | 0 |
| 3 | `.\.venv\Scripts\python.exe -m pytest`（默认段，`addopts = -q -m "not integration"`） | `1523 passed, 13 skipped, 68 deselected, 8 warnings in 87.00s (0:01:26)` | 1523 / 13 / 68 | 0 |
| 4 | `.\.venv\Scripts\python.exe -m ruff check .` | `All checks passed!` | 全过 | 0 |
| 5 | `.\.venv\Scripts\python.exe -m mypy --strict src` | `Success: no issues found in 62 source files` | 62 文件 | 0 |
| 6 | `.\.venv\Scripts\lint-imports.exe` | `Analyzed 62 files, 124 dependencies.` / `Contracts: 4 kept, 0 broken.` | 4 kept / 0 broken | 0 |
| 7 | `.\.venv\Scripts\python.exe -m pytest -m integration` | `68 passed, 1536 deselected in 37.98s` | 68 passed | 0 |

解释器实测：`Python 3.14.6`、`pytest 9.1.1`（与 `evidence/n3-m1-tautology-removal-probe.txt` 头部自陈一致）。
**全部与会话基线逐项一致**（报告 §6.4 列的七项与我跑出的**计数/结论**一致；耗时为机器相关量，不复核）。

---

## §Q6 `evidence/n3-m1-tautology-removal-probe.txt` 是否可 diff 的文本、内容与报告引用是否一致

**答：是文本（非 `Bin`），无 NUL 字节，内容与报告引用一致。**

- `git diff --numstat 36021cf..a604564` 把它记作 `71 0`（**文本**；若是二进制会显示 `- -`）；
  `git diff --check 36021cf..a604564` ⇒ **无输出、`rc=0`**（无行尾空白告警，与文件头自陈"本次运行实测恰好没有以空白结尾的行"一致）。
- 字节检查：`len=9517`、`hasNUL=False`、`hasCR=True`（CRLF，72 行，末行以 `` ``` `` + CRLF 收尾）⇒ 可 diff。
- **14/14** 关键串在报告 §6.2 节选与 evidence 原件中**逐字一致**（我逐串比对，各命中 1 次）：
  `collected 3 items`、`POSITIVE CONTROL OK: 反向对照在真 app 上仍绿`、
  `DEGRADATION EFFECTIVE (必填/枚举交回 pydantic): HTTP 422 code=1001`、
  `DEGRADATION EFFECTIVE (枚举码 1003→1001，仍在 400 档): HTTP 400 code=1001`、
  `tests\api\test_ocr_contract.py:916: in _assert_response_code`、`tests\api\test_ocr_contract.py:921: in _assert_response_code`、
  `AssertionError: HTTP 状态码与契约声明不符：契约 400、实际 422`、`assert 422 == 400`、
  `AssertionError: 业务码应为 1003，实际 1001`、`assert 1001 == 1003`、
  `2 failed, 1 passed in 0.68s`、`platform win32 -- Python 3.14.6, pytest-9.1.1`、
  两条 `FAILED tests/api/test_zz_m1_probe_TEMP.py::test_probe_{1,2}_…`。
- 报告节选的两处省略（`:423`、`:428`）以显式 `...` 标出，且省略前的文字与原件逐字相同 ⇒ 是**节选**而非改写。
- 报告自陈"探针 `tests/api/test_zz_m1_probe_TEMP.py` 取证后已删除" ⇒ 我复核 `glob **/*zz_m1*` **无命中**、`__pycache__` 无残 `.pyc`。
- 行号引用自洽：`evidence` 里红落点 `:916`/`:921` 与 **HEAD 现文件**的 `_assert_response_code` 两条断言行号一致（见 §Q1 的现文）。

---

## 未能验证的项（MUST NOT 读成已验）

1. **交付者探针的源码与运行过程**：探针文件已删除，我只能核"其逐字输出与报告引用一致、红落点与 HEAD 行号自洽"。
   其探针**代码本身**不可复跑 —— 我用自己的 3 个退化独立复现了同一结论（§Q2），故结论可信，但其**手法细节**（是否真未重抄断言）无法机械复核。
2. **报告 §6.2 中"复审的三种退化 C/D/E 红落点同此"**：我读了上一轮 `re-review-n3.md` §② M-1 的结论文字，
   **未**重跑上一轮那三个退化（其原始输出在 `re-review-n3.md` §B.5）。
3. **"本报告此前逐行核过（没有写过 degrade 条数）"这一过程声明**：属作者流程主张，无法机械验证；
   其**结果**（报告任何历史版本都没有该口径）已由 §Q4 独立核对成立。
4. **耗时为机器相关量**：报告 §6.4 的秒数与我的实测秒数（`7.50s` vs `7.80s` 等）不同属预期，我只核计数与 `rc`。
5. **未复核的既有项**：上一轮 M-2（§1.2 的 `+36`/`+62` 算术）、M-3、M-4、N-1~N-3 等**不在本工单范围**，
   本轮未重新判定（交付者 §6.5 亦声明未处置）。

---

## 只读纪律确认

- 受控文件**零改动**：唯一临时写入是探针 `services/aicore/tests/api/test_zz_rr_m1_probe_TEMP.py`（已 `Remove-Item`，
  连同 `__pycache__` 残 `.pyc`），**未**对 `src/`、`tests/` 现有文件、`docs/`、`openspec/` 做任何编辑；
  未使用 `git add` / `git commit` / `git checkout --`（无需还原：未变异既有文件）。
- 复审结束时的原始输出：

```
=== final git status --porcelain ===
rc=0
=== HEAD ===
a604564
```

`git status --porcelain` **空输出**，HEAD 仍为 `a604564`。
