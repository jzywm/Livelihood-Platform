"""`POST /aicore/ocr` 的**契约收口**用例（Task 5.2）。

## 它与 `test_ocr_submit.py` 的分工

`test_ocr_submit.py` 验的是**行为**（幂等、落库、准入、月边界）；
本文件只验**契约七条**，且每条的期望值都**现读 `docs/openapi.yaml`**：

1. 请求模型 `OcrRequest` 的字段集合 == 契约 `OcrRequest.properties`（外加 `required ⊆ 字段`）；
2. 两个**独立枚举 schema**（`DocType` / `OcrScene`）的取值域 == 实现里两个 `StrEnum` 的成员；
3. 受理回执的键集合 == 契约 `TaskAccepted.properties`，且 `taskId` 命中契约 pattern、`status` 固定
   —— 这一步刻意**不 import `TaskAccepted`**（否则「回执形状」的期望值就取自被测对象自己了）；
4. `scene` **被接受且落库**（v1.4 起进 `ai_task.input_json`，不是"校验后丢弃"）；
5. 契约声明的**成功响应码** == 装配后 app 上那条路由实际声明的 `status_code`
   （修复轮 1 / R31 新增）；
6. `GET /aicore/tasks/{taskId}` 的 `'400'` 档真实可达（非法 `taskId` ⇒ `400` + `1003`）；
7. `POST /aicore/ocr` 的 `'422'` 档真实可达（解析/类型层失败 ⇒ `422` + `1002`）
   —— 第 6、7 条是本轮（N-3）补的**响应码**判据，档位现读契约，不抄字面量。

**判别力**：上述每条判据都配一条自证（在第 5、6、8 节），手法统一为「在同一份判据表达式上喂
阳性对照 + 变异体」；其中两处变异**打在真源码上**（内存编译，文件从不被写）。

## 为什么契约里的枚举必须**单独**比对一次

`OcrRequest.docType` / `OcrRequest.scene` 在契约里是 `$ref` 到**独立的** `DocType` / `OcrScene`
schema，故「只比 `properties` 的键集合」对取值域**一个字都没验**：给 `scene` 加一个
`SUPERVISOR_REVIEWS`（多一个 s）在两边的键集合上都看不见，而那个值会在运行期被
`OcrScene(...)` 判成 `1003`——接口"看起来对齐"、实际多收/少收一个值。任务 3 就是那条判据。

## 为什么 `openapi.yaml` 是唯一可手改源

本项目口径：接口契约以 `services/aicore/docs/openapi.yaml` 为准（FastAPI 自动生成的
`/openapi.json` 里 `docType` 只显示 `string`——理由见 `api/ocr.py` 的模块 docstring 第 2 条）。
故本文件的期望值**一律现读那份文件**，MUST NOT 抄成常量。

## 夹具口径（工单：不存在 `sandbox` 这个夹具）

本文件只经真接口发请求，故与 `test_ocr_submit.py` 同一套夹具：`api_client` + `sandbox_engine`
（权限范例 `test_ocr_submit.py` 的提交/落库用例）。时钟夹具在本文件内**重声明**一份最小的：
跨测试文件 import 夹具名会让 pytest 把它当成模块级定义而与别的模块的 `clock` 相撞
（仓库里 `test_ocr_submit.py` / `test_task_poll.py` 已各自持有一份，同一条口径）。
"""

from __future__ import annotations

import json
import re
import sys
import types
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi import APIRouter, FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from pydantic import create_model
from sqlalchemy import Engine, MetaData, select, text
from sqlalchemy.orm import Session

from aicore.api import ocr as ocr_module
from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.api.ocr import (
    IDEMPOTENCY_KEY_HEADER,
    DocType,
    OcrRequest,
    OcrScene,
    submit_ocr,
)
from aicore.core import errors as errors_module
from aicore.core.errors import PARAM_MISSING_CODE
from aicore.main import create_app
from aicore.repository.base import physical_table
from aicore.repository.models import AiTask

PROJECT_ROOT = Path(__file__).resolve().parents[2]
#: **接口契约的唯一可手改源**（`api/ocr.py` 模块 docstring 第 2 条）。
OPENAPI = PROJECT_ROOT / "docs" / "openapi.yaml"
#: 两个被变异/被直接驱动的**生产**源码（修复轮 2：把探针固化成常驻测试，锚点打在真文件上）。
OCR_PY = PROJECT_ROOT / "src" / "aicore" / "api" / "ocr.py"
SUBMIT_PY = PROJECT_ROOT / "src" / "aicore" / "service" / "task" / "submit.py"

ACCOUNT_ID = "acc_ocr_contract"
IMAGE_KEY = "cert/oss/2026/07/contract.jpg"
DOC_TYPE = "BUSINESS_LICENSE"
#: 沙盒有表的那个月（`SANDBOX_TABLES` 的 `ai_task_202607`）。
JULY = datetime(2026, 7, 15, 10, 30, tzinfo=UTC)

#: 契约里两个**独立枚举 schema** 的名字（`openapi.yaml` 的 `components.schemas`）。
ENUM_SCHEMAS: tuple[tuple[str, str, type[OcrScene] | type[DocType]], ...] = (
    ("DocType", "docType", DocType),
    ("OcrScene", "scene", OcrScene),
)

#: 被收口的那条接口（契约 `paths` 键 == 路由对象上拼出来的完整路径）。
OCR_PATH = "/aicore/ocr"
#: 它的方法（`openapi.yaml` 的 `/aicore/ocr` 只声明了 `post`）。
OCR_METHOD = "POST"


class _Clock:
    """可注入时钟（`api/deps.py::get_now` 的替身），把分片月钉进沙盒有表的那一个月。"""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock(api_client: TestClient) -> _Clock:
    """替换 `get_now` 依赖（FastAPI 的标准通道）：本文件每个用例都要走一次真提交。"""
    holder = _Clock(JULY)
    api_client.app.dependency_overrides[get_now] = holder
    return holder


def _document() -> dict[str, Any]:
    """现读契约文件（缺文件 / 坏 YAML 时立刻抛，而不是静默返回空段）。"""
    loaded = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    assert isinstance(loaded, dict), f"{OPENAPI} 解析结果不是映射：{type(loaded).__name__}"
    return loaded


def _read_declared(schema_name: str) -> dict[str, Any]:
    """现读 `components.schemas.<schema_name>`（工单 §2 钉住的三个结构走这一个口子）。"""
    schema = _document()["components"]["schemas"][schema_name]
    assert isinstance(schema, dict), f"契约的 {schema_name} 不是映射：{type(schema).__name__}"
    return schema


def _properties_of(schema_name: str) -> set[str]:
    return set(_read_declared(schema_name)["properties"])


def _enum_values_of(schema_name: str) -> set[str]:
    """现读独立枚举 schema 的 `enum` 取值域。"""
    values = _read_declared(schema_name)["enum"]
    assert isinstance(values, list) and values, f"契约的 {schema_name}.enum 不是非空列表"
    return {str(value) for value in values}


def _load_input_json(engine: Engine, task_id: str) -> Any:
    """读回那一行的 `input_json` 原始值（JSON 列在裸 SQL 下是**文本**，这里如实返回）。"""
    with engine.connect() as conn:
        raw = conn.execute(
            text("select input_json from ai_task_202607 where task_id = :task_id"),
            {"task_id": task_id},
        ).scalar_one()
    return raw


def _payload(**fields: str) -> dict[str, str]:
    """只把**显式给了的**字段放进请求体（"没给"与"给了空串"是两件事，不能混）。"""
    return dict(fields)


def _assert_equal_member_sets(actual: Iterable[str], declared: Iterable[str], what: str) -> None:
    """**"两个集合逐一相等"的判据本体**（本文件每条用例与每份自证共用同一份）。

    单独抽出来是为了让"把实现换成缺一个成员的变异体 ⇒ 本判据必红"这条自证
    喂给**与真判据逐字相同**的表达式——否则自证验的是另一份代码，会与真判据漂移。
    """
    actual_set, declared_set = set(actual), set(declared)
    assert actual_set == declared_set, (
        f"{what} 与现读契约不一致：实现多出 {sorted(actual_set - declared_set)}，"
        f"实现缺少 {sorted(declared_set - actual_set)}"
    )


def _assert_matches_task_accepted_contract(data: Any) -> None:
    """受理回执形状的判据本体：**现读**契约的键集合 + 现读 pattern。

    `data` 是响应体的 `data` 段（原始 JSON 对象），**不是**任何 pydantic 模型的 dump——
    这正是本判据不 import `api/ocr.py::TaskAccepted` 的原因（见模块 docstring 第 3 条）。
    """
    assert isinstance(data, dict), f"受理回执的 data 应为对象，实际 {type(data).__name__}"
    declared = _read_declared("TaskAccepted")
    _assert_equal_member_sets(data, declared["properties"], "受理回执的键集合")
    # `required` 是**子集**关系（契约可以说"某些字段可选"），MUST NOT 比相等。
    assert set(declared["required"]) <= set(declared["properties"]), (
        f"契约 TaskAccepted.required={sorted(declared['required'])} 不在 properties "
        f"{sorted(declared['properties'])} 里"
    )
    task_id = data["taskId"]
    assert isinstance(task_id, str), f"taskId 应为字符串，实际 {type(task_id).__name__}"
    assert re.fullmatch(declared["properties"]["taskId"]["pattern"], task_id), (
        f"taskId 不符合契约 pattern {declared['properties']['taskId']['pattern']!r}：{task_id!r}"
    )
    statuses = declared["properties"]["status"]["enum"]
    assert isinstance(statuses, list) and statuses, "契约 TaskAccepted.status.enum 不是非空列表"
    assert data["status"] == statuses[0], (
        f"受理回执的 status 应等于契约声明的唯一取值 {statuses[0]!r}，实际 {data['status']!r}"
    )


def _assert_scene_is_persisted(engine: Engine, task_id: str, expected: str | None) -> None:
    """`scene` 必须逐字进 `ai_task.input_json` 载荷（判据本体，供真用例与自证共用）。

    先断言原始列**非空**，是因为 `json.loads(None)` 会抛 `TypeError`——那是一条**与本判据无关**
    的红；换成显式断言，"实现压根没写载荷"这件事才落在本判据自己身上。
    """
    raw = _load_input_json(engine, task_id)
    assert raw is not None, f"task_id={task_id} 那一行的 input_json 是 NULL：载荷根本没落库"
    payload = json.loads(raw)
    assert isinstance(payload, dict), f"载荷应为 JSON 对象，实际 {type(payload).__name__}"
    assert "scene" in payload, (
        f"载荷里没有 scene 键（{sorted(payload)}）——契约的 OcrRequest 声明了它，"
        f"载荷缺键会让处理器分不清「没给」与「载荷残缺」"
    )
    assert payload["scene"] == expected, (
        f"载荷里的 scene 应为 {expected!r}，实际 {payload['scene']!r}：场景值没有逐字落库"
    )


def _submit(
    client: TestClient,
    *,
    scene: str | None,
    image_key: str = IMAGE_KEY,
    idempotency_key: str | None = None,
) -> dict[str, Any]:
    """发一次真提交（缺省即"字段不出现"），返回响应体的 `data` 段。

    `image_key` / `idempotency_key` 是给**变异自证**用的：变了实现之后还要再发一次，
    若两次用同一个 `imageKey`+`docType`，第二次会命中幂等、拿回**第一次那一行**
    ——于是"变异生效了吗"看起来永远是否（本用例第一次跑就是这么红的）。
    """
    response = client.post(
        "/aicore/ocr",
        json=_payload(
            **(
                {"imageKey": image_key, "docType": DOC_TYPE}
                | ({"scene": scene} if scene is not None else {})
            )
        ),
        headers={
            ACCOUNT_ID_HEADER: ACCOUNT_ID,
            **({IDEMPOTENCY_KEY_HEADER: idempotency_key} if idempotency_key else {}),
        },
    )
    assert response.status_code == 202, (
        f"前置提交失败（{response.status_code}）：{response.text[:200]}"
    )
    data: dict[str, Any] = response.json()["data"]
    return data


# ---------------------------------------------------------------------------
# 1. 请求模型 vs 契约 OcrRequest
# ---------------------------------------------------------------------------
def test_request_schema_fields_match_the_contract_exactly() -> None:
    """判据一：`OcrRequest.model_fields` 的键集合 **==** 契约 `OcrRequest.properties`（现读）。

    守的回归：`properties` 里加一个字段（例如给契约加了 `region`）而实现没跟 ⇒ 调用方按契约
    发过来、FastAPI 按模型静默丢弃（`OcrRequest` 不设 `extra="forbid"`），请求"成功"了但那个
    参数没生效；反过来实现多一个字段（例如有人加 `extra`）⇒ 模型收得进、契约里没有，前端
    无从知道该不该发。
    """
    declared = _read_declared("OcrRequest")
    _assert_equal_member_sets(
        OcrRequest.model_fields, declared["properties"], "OcrRequest 的字段集合"
    )
    assert set(declared["required"]) <= set(declared["properties"]), (
        f"契约 OcrRequest.required={sorted(declared['required'])} 不在 properties "
        f"{sorted(declared['properties'])} 里"
    )
    assert set(declared["required"]) <= set(OcrRequest.model_fields), (
        f"契约声明必填 {sorted(declared['required'])}，模型字段 {sorted(OcrRequest.model_fields)}"
        f"——必填字段在模型里不存在（或拼错）时，本接口的必填判定形同不存在"
    )


def test_request_field_comparison_discriminates() -> None:
    """判别力自证：模型的字段集合**少一个 / 多一个**时，上面那条判据必须红。

    用 `pydantic.create_model` 造两个**真模型**（真 `model_fields`，不是玩具对象）喂给
    `_assert_equal_member_sets`——与判据一逐字同一份表达式。两个阳性对照（真 `OcrRequest`
    与它自己的键集合）先证明这条表达式不是"恒红"：否则"变异体必红"可能只是因为判据对什么都红。
    """
    _assert_equal_member_sets(OcrRequest.model_fields, _properties_of("OcrRequest"), "阳性对照")
    fields = dict.fromkeys(OcrRequest.model_fields, (str | None, None))
    without_one = create_model(
        "OcrRequestWithoutOne", **{k: v for k, v in fields.items() if k != "scene"}
    )
    with_extra = create_model("OcrRequestWithExtra", **{**fields, "region": (str | None, None)})
    with pytest.raises(AssertionError, match="实现缺少"):
        _assert_equal_member_sets(
            without_one.model_fields, _properties_of("OcrRequest"), "缺一个字段"
        )
    with pytest.raises(AssertionError, match="实现多出"):
        _assert_equal_member_sets(
            with_extra.model_fields, _properties_of("OcrRequest"), "多一个字段"
        )


# ---------------------------------------------------------------------------
# 2. 两个独立枚举 schema vs 实现里的 StrEnum
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("schema_name", "field_name", "model"),
    [(name, field, model) for name, field, model in ENUM_SCHEMAS],
    ids=[name for name, _field, _model in ENUM_SCHEMAS],
)
def test_enum_members_match_the_independent_contract_schemas(
    schema_name: str, field_name: str, model: type[DocType] | type[OcrScene]
) -> None:
    """判据一之补：`docType` / `scene` 的取值域与契约里**独立枚举 schema** 逐值相等（现读）。

    为什么必须单独一条：`OcrRequest.properties` 对这两个字段是 `$ref`，只比键集合**看不见
    取值域**（见模块 docstring）。而取值域是运行期唯一被 `DocType(...)` / `OcrScene(...)`
    真正判定的东西——多一个值就是"接口收得进、编排认不出"，少一个就是"契约让发、接口 400"。
    顺带断言这两个字段在契约里确实是 `$ref` 到那个枚举 schema：若哪天有人把 `$ref` 内联成
    `type: string`，那条 `_enum_values_of` 会红（拿不到 enum），这条断言给出更直白的红因。
    """
    declared = _read_declared("OcrRequest")["properties"][field_name]
    assert declared.get("$ref") == f"#/components/schemas/{schema_name}", (
        f"契约里 OcrRequest.{field_name} 应 $ref 到独立的 {schema_name} schema"
        f"（才能单独比取值域），实际 {declared!r}"
    )
    _assert_equal_member_sets(
        (member.value for member in model),
        _enum_values_of(schema_name),
        f"{model.__name__} 的取值域",
    )


def test_enum_comparison_discriminates() -> None:
    """判别力自证：契约枚举**多一个值** ⇒ 上面那条判据必须红（且红因点到那个值）。

    两个阳性对照先证表达式不恒红：真 `DocType` 对齐真契约、真 `OcrScene` 对齐真契约。
    变体在**内存里**改现读结果（照 `services/_common/openapi.yaml` 与本仓库
    `test_provider_real.py` 的既有做法）：不落盘、不改契约，用完即还原。
    """
    for _schema, _field, model in ENUM_SCHEMAS:
        _assert_equal_member_sets(
            (member.value for member in model), _enum_values_of(_schema), "阳性对照"
        )
    spec = _document()
    doc_type = spec["components"]["schemas"]["DocType"]
    doc_type["enum"] = [*doc_type["enum"], "ID_CARD"]
    try:
        read_back = {str(value) for value in spec["components"]["schemas"]["DocType"]["enum"]}
        with pytest.raises(AssertionError, match="ID_CARD"):
            _assert_equal_member_sets(
                (member.value for member in DocType), read_back, "被加了值的 DocType"
            )
    finally:
        doc_type["enum"].remove("ID_CARD")


def test_the_document_we_read_really_carries_the_declared_values() -> None:
    """**接线自证**：证明 `_read_declared` / `_enum_values_of` 真读到了契约里那几行。

    它挡的是「解析器只读回半个文档」这一类退化——那样的解析器会让上面每一条判据都变成
    "空集合 == 空集合"的假绿。这里的三个 `DocType` 成员与三个 `OcrScene` 成员是
    **工单 §2 表格逐字给出的定档值**（控制者已核死的独立事实源），不是从实现读来的：
    `openapi.yaml` 的 `DocType` / `OcrScene` 的 `enum` 逐字如此。判据本体是"包含"而非"相等"
    ——相等那一半已由上面按现读契约比对实现的两条负责；若哪天**两者同时漂移**（契约与实现
    一起改成四个值），本模块的键/值比对会一起绿，故这里多钉一条"契约文件里那几行还在"。
    """
    assert _enum_values_of("DocType") >= {"BUSINESS_LICENSE", "PERMIT", "INSPECTION_REPORT"}
    assert _enum_values_of("OcrScene") >= {
        "MERCHANT_ONBOARDING",
        "CERT_RENEWAL",
        "SUPERVISOR_REVIEW",
    }
    assert _properties_of("TaskAccepted") >= {"taskId", "status"}
    raw_lines = OPENAPI.read_text(encoding="utf-8").splitlines()
    inline_enums = [line for line in raw_lines if re.match(r"^\s*enum:\s*\[", line)]
    assert len(inline_enums) >= 10, (
        f"契约文件里只解析出 {len(inline_enums)} 行内联 enum（下限 10）："
        f"要么文档被裁掉了枚举，要么本模块现读的不是那份文档"
    )


# ---------------------------------------------------------------------------
# 3. 受理回执 vs 契约 TaskAccepted
# ---------------------------------------------------------------------------
def test_task_accepted_response_matches_the_contract(api_client: TestClient, clock: _Clock) -> None:
    """判据二：真提交的受理回执 == 契约 `TaskAccepted`（键集合 + pattern + status）。

    与 `test_ocr_submit.py::test_accepted_returns_202_with_the_task_accepted_contract` 的分工：
    那条用**实现自己的** `TaskAccepted` 模型校验形状（多/少字段会红）；本条**不 import 那个
    模型**，期望值全部现读契约——两条一起才排除"实现与模型一起漂移、而契约没跟"。
    状态码仍是 `202`（工单裁定的差异），本用例只针对**响应体**，状态码由那条既有用例守。
    """
    data = _submit(api_client, scene=None)
    _assert_matches_task_accepted_contract(data)


def test_task_accepted_comparison_discriminates() -> None:
    """判别力自证：回执**多一个键**、`taskId` 形态**被写死**、`status` 改成别的值 ⇒ 必须红。

    三个变异体都喂给 `_assert_matches_task_accepted_contract`（与上一条逐字同一份判据），
    且都先看阳性对照（真回执形状的等价 dict）：证明这条判据不是"恒红"。
    第三个变异体（`status`）刻意用**契约 `TaskAccepted.status.enum` 之外**的
    `TaskStatus` 四值之一——受理回执说的是"已受理"，不是任务当前状态（`api/ocr.py` 的
    `TaskAccepted` docstring 逐字）。
    """
    real_shape = {"taskId": "task_202607" + "0123456789abcdef01234", "status": "PROCESSING"}
    _assert_matches_task_accepted_contract(real_shape)
    with pytest.raises(AssertionError, match="实现多出"):
        _assert_matches_task_accepted_contract({**real_shape, "extra": 1})
    with pytest.raises(AssertionError, match="pattern"):
        _assert_matches_task_accepted_contract({**real_shape, "taskId": "hard-coded-idem-key"})
    with pytest.raises(AssertionError, match="唯一取值"):
        _assert_matches_task_accepted_contract({**real_shape, "status": "SUCCEEDED"})


# ---------------------------------------------------------------------------
# 5. 契约声明的成功响应码 vs 路由实际声明的 `status_code`（Task 5 修复轮 1 / R31）
# ---------------------------------------------------------------------------
def _success_code_from_contract(path: str, method: str) -> int:
    """现读契约：该 path+method 的唯一 `2xx` 响应码（声明 0 个或多个都立刻抛）。"""
    responses = _document()["paths"][path][method.lower()]["responses"]
    assert isinstance(responses, dict), (
        f"契约 {path} 的 responses 不是映射：{type(responses).__name__}"
    )
    declared = {int(code) for code in responses if str(code).startswith("2")}
    assert len(declared) == 1, (
        f"契约 {path} 应恰好声明一个 2xx 成功码，实际 {sorted(declared)}："
        f"0 个说明它把成功码写成了别的形态，多个说明「哪个才是受理成功」没有定档"
    )
    return declared.pop()


def _effective_paths(app: FastAPI) -> set[str]:
    """装配后 app **自己生成的** OpenAPI 里的有效路径集合（`/v2/…` 这类前缀已折叠进去）。

    为什么用它而不是手拼前缀：`app.openapi()` 由 FastAPI 自己按**路由的实际挂载**渲染，
    是"这个 app 到底暴露了哪些路径"的权威答案；手拼要看 `include_context` / `parent` 之类的
    框架私有属性，双层 include 或改 prefix 时会静默算错——修复轮 2 之前这里正是栽在那上面。
    """
    return set(app.openapi()["paths"])


def _routes_with_effective_paths(app: FastAPI) -> list[tuple[str, Any]]:
    """递归把 app 的路由树摊平成 `(有效路径, APIRoute)` 列表。

    **有效路径由各层"挂载前缀"累加而成**：`include_router` 会给每次挂载造一个包装对象
    （原 router 在它的 `original_router` 上，**这次挂载的前缀**在它自己的
    `include_context.prefix` 上），而内层 router 的 `route.path` 是**未折叠前缀**的相对形态
    ⇒ 必须把沿途前缀带上。

    **为什么不用 `app.url_path_for(route.name)`**：它靠**路由名**反解路径，而同一条 router 被
    挂两次时两层的 `name` 相同、`url_path_for` 只回第一条的路径（实测：
    `app.include_router(ocr.router, prefix="/v2")` 之后它仍返回 `/aicore/ocr`）——用它会让"挂两次"
    这种情形静默判错。累加前缀没有这个歧义（每层前缀各自独立）。
    """
    found: list[tuple[str, Any]] = []

    def walk(container: Any, prefix: str) -> None:
        for candidate in getattr(container, "routes", ()):
            wrapper = getattr(candidate, "original_router", None)
            if wrapper is not None:
                context = getattr(candidate, "include_context", None)
                walk(wrapper, prefix + str(getattr(context, "prefix", "") or ""))
            elif isinstance(candidate, APIRoute):
                found.append((prefix + str(candidate.path), candidate))

    walk(app, "")
    return found


def _app_route(app: FastAPI, path: str, method: str) -> Any:
    """在**已经装配好的 app** 上取"有效路径为 `path` 的那条路由对象"（找不到即抛）。

    为什么在 app 上找而不是直接读 `api/ocr.py::router.routes`：本判据要守的回归是
    「**部署形态**里这条路由声明的成功码与契约不一致」——直接读模块级 router 会绕开
    "这条路由到底有没有被 `app.include_router` 挂进 app"（本仓库 L2 同型缺陷的形态）。
    """
    routes = _routes_with_effective_paths(app)
    matches = [
        route
        for candidate_path, route in routes
        if candidate_path == path and method in route.methods
    ]
    assert len(matches) == 1, (
        f"按有效路径 {method} {path} 在 app 上找到 {len(matches)} 条路由（要求恰好 1 条）；"
        f"实际暴露的有效路径：{sorted({candidate for candidate, _ in routes})}"
    )
    return matches[0]


def _assert_success_code_matches_the_contract(
    app: FastAPI, declared_code: int, *, path: str = OCR_PATH, method: str = OCR_METHOD
) -> None:
    """**R31 判据本体**：契约声明的成功码 == 该 app 上那条路由实际声明的 `status_code`。

    单独抽成函数，是为了让"把同一 router 换个前缀重挂"那条自证喂给**与真用例逐字相同**的
    表达式（否则自证验的是另一份代码，会与真判据漂移）。`declared_code` 由调用方现读契约得到；
    `path` / `method` 是给自证喂"另一条真实路径"用的口子（默认就是被收口的那条）。
    """
    declared = _effective_paths(app)
    assert path in declared, (
        f"契约声明的路径 {path} 不在装配后 app 的有效路径里：{sorted(declared)}——"
        f"路由被挂到了别的前缀下（额外 prefix / 双层 include），此时「按契约键接受它」就是假绿"
    )
    route = _app_route(app, path, method)
    status_code = route.status_code
    assert type(status_code) is int, (
        f"{method} {path} 路由的 status_code 应为整数，"
        f"实际 {status_code!r}（{type(status_code).__name__}）——"
        f"契约声明的是 {declared_code}，两者无法比对"
    )
    assert status_code == declared_code, (
        f"{method} {path} 的成功码漂移了：契约声明 {declared_code}、"
        f"路由实际 {status_code}——契约与实现必须逐字一致（R31：以实现的 202 为准，契约已同步）"
    )


def test_declared_success_response_matches_the_route(app: FastAPI) -> None:
    """**R31 判据**：契约该 path 声明的成功码 == 路由对象实际声明的 `status_code`。

    修复轮 1 的起因正是缺了这条判据：`/aicore/ocr` 的契约成功码写着 `'200'`、而实现从 Task 4.5
    起就回 `202`（控制者裁定），两个任务没人发现——因为既有用例只钉"实现回 202"这一半，
    **没有任何判据把契约文本与实现口径对起来**。这条判据是机械的：谁把契约改回 `'200'`
    （或把实现的 `status_code` 改成 200），它立刻红。

    `app` 是**真组合根**（`conftest.py::app` → `create_app()`）：判据因此覆盖"路由有没有被挂进
    app、挂在什么前缀下"这一层——换前缀重挂即红，见 `test_success_code_judge_is_not_fooled_…`。
    """
    _assert_success_code_matches_the_contract(
        app, _success_code_from_contract(OCR_PATH, OCR_METHOD)
    )


def test_success_code_judge_keeps_working_when_the_same_router_is_mounted_twice(
    app: FastAPI,
) -> None:
    """**判别力自证（评审原话的形态）**：把**同一个真 router** 额外挂一层前缀 ⇒ 那一条仍绿。

    与上一条互补：上一条钉"挂到别的前缀后，契约键**不再**是有效路径 ⇒ 必须红"；
    本条钉"额外挂一层之后，被额外挂的那一条**照样**能被判据找到并判绿"——
    即判据不会被"同一个端点出现在两条路径下"搞成恒红或恒绿。

    `app` 夹具 + `app.include_router(ocr_module.router, prefix="/v2")`：同一个 `create_app()`
    实例上，`ocr.router` 被挂了**两次**（`/aicore/ocr` 与 `/v2/aicore/ocr`）。修复轮 1 的写法
    （比相对 `path`）在这里会**碰巧**只挑中第一条；本判据按有效路径过滤，两条路径各自唯一。
    """
    app.include_router(ocr_module.router, prefix="/v2")
    double_path = f"/v2{OCR_PATH}"
    # 前置条件：**同一个端点**确实同时挂在两条有效路径下（否则本自证验不到"挂两次"）。
    # 按**限定名**比而不是 `is`：`include_router` 会为每次挂载包一层请求处理器，
    # 两次挂载的 `endpoint` 不是同一个对象（实测），只有限定名才认得出"是同一个端点"。
    mounted = {
        effective
        for effective, candidate in _routes_with_effective_paths(app)
        if f"{candidate.endpoint.__module__}.{candidate.endpoint.__qualname__}"
        == f"{submit_ocr.__module__}.{submit_ocr.__qualname__}"
    }
    assert mounted == {OCR_PATH, double_path}, (
        f"前置条件不成立：submit_ocr 的有效路径是 {sorted(mounted)}，"
        f"不是恰好 {{{OCR_PATH!r}, {double_path!r}}}"
    )

    declared = _success_code_from_contract(OCR_PATH, OCR_METHOD)
    _assert_success_code_matches_the_contract(app, declared)
    _assert_success_code_matches_the_contract(app, declared, path=double_path)


def test_success_code_judge_finds_that_one_real_route(app: FastAPI) -> None:
    """接线自证：路由解析器真的按**有效路径**挑出了那一条，且挑的是**那个端点**。

    - 解析器返回的路由对象，端点必须**就是** `api/ocr.py::submit_ocr`
      （不是"碰巧挂着 202 的别条路由"）；
    - 解析出的有效路径逐字等于契约键（这一层不是手拼的）；
    - 方法维度的阴性对照：拿一个**没挂 POST** 的真实路径去问，MUST 抛
      （证明解析器不是"给什么都返回第一条"）。
    """
    routes = _routes_with_effective_paths(app)
    paths_of_ocr = [path for path, route in routes if route.endpoint is submit_ocr]
    assert paths_of_ocr == [OCR_PATH], (
        f"submit_ocr 在 app 上的有效路径应为 [{OCR_PATH!r}]，实际 {paths_of_ocr}"
    )
    found = _app_route(app, OCR_PATH, OCR_METHOD)
    assert found.endpoint is submit_ocr
    with pytest.raises(AssertionError, match="恰好 1 条"):
        _app_route(app, "/health", OCR_METHOD)


def test_success_code_judge_is_not_fooled_by_a_re_mounted_router() -> None:
    """**判别力自证**：路由被挂到别的前缀下（**契约键不再被服务**）⇒ 判据必须红。

    修复轮 2 评审点出：修复轮 1 的写法只认 `route.path`（未折叠前缀的相对形态），因此
    "契约键还是不是有效路径"这一层它**根本没验**。本用例把这一点钉住，并**更正一处我自己的
    错误推理**：

    - **阳性对照**：真 `create_app()` 上判据绿（先证明它不是"恒红"）；
    - **① 独占挂载**（`moved_app`）：把 `ocr.router` 挂进一个**空的** `FastAPI()`，前缀 `/v2`
      —— 此时有效路径只有 `/aicore/tasks/{taskId}`（tasks router）与 `/v2/aicore/ocr`，**契约键
      `/aicore/ocr` 不再被服务**。修复轮 1 的写法会拿相对 `path` 命中并返回 202（"按契约键接受
      一个没被服务的路径"），本判据先问 `app.openapi()["paths"]` ⇒ 必须红；
    - **② 双层 include**（真外层 `APIRouter(prefix="/v2")` + 真内层 `APIRouter(prefix="/inner")`）：
      这类盘根错节的挂法下，本判据要在**有效路径** `/v2/inner/aicore/ocr` 上**绿**；
      修复轮 1 的写法在这里会假红——探针实测其成因是**内层 router 的 `.routes` 里一个真
      `APIRoute` 都没有**（全是包装对象），"只往下看一层"就拿不到路由对象。
      （§7.2 记了这次更正：我原先写的"相对 path 拼不齐"不是真正成因。）

    > **另一处更正**：我一度用"`app.include_router(ocr.router, prefix="/v2")` 造假绿"，那是**错的**
    > —— 额外挂载只会**新增**一条路径，契约键仍被服务（实测该 app 的有效路径同时含
    > `/aicore/ocr` 与 `/v2/aicore/ocr`），判据**应当**判绿；真正需要红的是"契约键不再被服务"
    > 那种形态（即下面的 `moved_app`）。该错误写法已删除，未留在本文件里。
    """
    _assert_success_code_matches_the_contract(
        create_app(), _success_code_from_contract(OCR_PATH, OCR_METHOD)
    )

    moved_app = FastAPI()
    moved_app.include_router(ocr_module.router, prefix="/v2")
    moved_paths = _effective_paths(moved_app)
    assert f"/v2{OCR_PATH}" in moved_paths and OCR_PATH not in moved_paths, (
        f"前置条件不成立：契约键 {OCR_PATH} 仍被服务（有效路径 {sorted(moved_paths)}），"
        f"验不到「契约键不再被服务」这一形态"
    )
    with pytest.raises(AssertionError, match="有效路径"):
        _assert_success_code_matches_the_contract(
            moved_app, _success_code_from_contract(OCR_PATH, OCR_METHOD)
        )

    outer_router = APIRouter(prefix="/v2")
    inner_router = APIRouter(prefix="/inner")
    inner_router.include_router(ocr_module.router)
    outer_router.include_router(inner_router)
    layered_app = FastAPI()
    layered_app.include_router(outer_router)

    layered_path = f"/v2/inner{OCR_PATH}"
    layered = _effective_paths(layered_app)
    assert layered_path in layered, (
        f"前置条件不成立：双层 include 没有生效，本自证验不到东西（有效路径 {sorted(layered)}）"
    )
    assert OCR_PATH not in layered, (
        f"前置条件不成立：{OCR_PATH} 竟然也暴露在 {sorted(layered)} 里——"
        f"那是另一种挂法，验不到双层场景"
    )
    assert list(inner_router.routes) and not any(
        isinstance(candidate, APIRoute) for candidate in inner_router.routes
    ), (
        f"前置条件不成立：内层 router 的 .routes 里已经有真 APIRoute 了"
        f"（{inner_router.routes!r}），"
        f"「只往下看一层就拿不到路由」这条前提不复现——假红的成因已变，本自证需重写"
    )
    _assert_success_code_matches_the_contract(
        layered_app,
        _success_code_from_contract(OCR_PATH, OCR_METHOD),
        path=layered_path,
    )


# ---------------------------------------------------------------------------
# 4. `scene` 被接受且**落库**（不是"校验后丢弃"）
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "scene",
    [member.value for member in OcrScene],
    ids=[member.name for member in OcrScene],
)
def test_scene_is_accepted_and_persisted_not_silently_dropped(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock, scene: str
) -> None:
    """判据三：`scene` 给了就必须**逐字落库**（Task 1 的 `ai_task.input_json`）。

    判据的**原始事实源是裸 SQL 读回的 `input_json` 列**，不是接口响应、也不是仓储读路径——
    用被测代码自己的读路径去验它自己的写路径，等于让同一个缺陷在两侧同时成立。
    值取自 `OcrScene` 的成员（"契约声明了哪些场景"由上面按 `openapi.yaml` 现读的判据负责），
    三条参数化覆盖**全部三个**枚举值：少写一个值就会在对应参数下红。
    """
    data = _submit(api_client, scene=scene)
    _assert_scene_is_persisted(sandbox_engine, data["taskId"], scene)


def test_omitted_scene_is_persisted_as_an_explicit_null(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """`scene` **没给**时载荷里是 `null` 且**键仍在**（`submit.py` 的口径）。

    "没给 scene"与"载荷残缺"必须分得开：载荷缺键会让第 5 组的处理器无从判断这次请求
    到底带没带场景。`None` 那一半只能这么测——它是"未提交"的三态里唯一不能靠传值构造的。
    """
    data = _submit(api_client, scene=None)
    _assert_scene_is_persisted(sandbox_engine, data["taskId"], None)


def test_scene_persistence_comparison_discriminates(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """判别力自证：把 `scene` 在落库前**丢掉**（退回 v1.4 之前的"校验后丢弃"）⇒ 判据必红。

    **内存变异**（文件从不被写）：`api/ocr.py` 模块内的 `submit_ocr_task` 被换成一个
    "把 `scene` 参数抹成 None 再转交真实现"的包装——这正是本任务要防的那个退化形态
    （枚举照校验、值不进载荷）。三条一起看才算数：

    1. 阳性对照：真实现下落 `SUPERVISOR_REVIEW`，判据绿（证明判据不是恒红）；
    2. 变异**真的生效**（第一次提交确实没把值写进载荷）；
    3. 把**同一份判据**（`_assert_scene_is_persisted`，与上面两条逐字相同）喂给变异后的行
       ⇒ **必须抛**，且红在"载荷里的 scene"那一条上。
    """
    from aicore.api import ocr as ocr_module
    from aicore.service.task import submit as submit_module

    scene = OcrScene.SUPERVISOR_REVIEW.value
    control = _submit(api_client, scene=scene)
    _assert_scene_is_persisted(sandbox_engine, control["taskId"], scene)

    real_submit = submit_module.submit_ocr_task

    def dropping_scene(*args: Any, **kwargs: Any) -> Any:
        """把 `scene` 抹成 None：枚举校验照做，值不进载荷（v1.4 之前的口径）。"""
        kwargs["scene"] = None
        return real_submit(*args, **kwargs)

    monkeypatch.setattr(ocr_module, "submit_ocr_task", dropping_scene)
    # 换一个 imageKey + 显式幂等键：否则第二次提交会命中幂等、拿回**对照那一行**，
    # 于是"变异生效了吗"看起来永远是否（`_submit` 的 docstring 记了这次踩坑）。
    mutated = _submit(
        api_client,
        scene=scene,
        image_key=f"{IMAGE_KEY}.mutant",
        idempotency_key="idem-contract-mutant",
    )

    assert _load_input_json(sandbox_engine, mutated["taskId"]) is not None
    assert json.loads(_load_input_json(sandbox_engine, mutated["taskId"]))["scene"] is None, (
        "变异没有生效（载荷里仍有 scene 值）：本自证的前提不成立"
    )
    with pytest.raises(AssertionError, match="载荷里的 scene"):
        _assert_scene_is_persisted(sandbox_engine, mutated["taskId"], scene)


def test_the_orm_read_path_used_by_the_handler_also_sees_the_scene(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """载荷经 **ORM** 也读得出来（处理器走的就是映射），且与裸 SQL 那一份**同一个值**。

    为什么两条读路径都要看：裸 SQL 证"库里真的写了"（不被 ORM 的 JSON 反序列化掩盖），
    ORM 证"处理器读得到"（`JSON` 列在裸读下是字符串，两边的**形状**不同——只测一边就会把
    "类型对不对"这个关切漏掉）。物理表名必须显式给：`AiTask` 的逻辑名是 `ai_task`，
    库里只有 `ai_task_YYYYMM`（分片由 `repository/sharding.py` 现算）。
    """
    scene = OcrScene.CERT_RENEWAL.value
    data = _submit(api_client, scene=scene)
    physical = AiTask.__table__.to_metadata(MetaData(), name=physical_table("ai_task", "202607"))
    with Session(sandbox_engine) as session:
        row = (
            session.execute(select(physical).where(physical.c.task_id == data["taskId"]))
            .mappings()
            .one()
        )

    assert row["input_json"]["scene"] == scene
    assert json.loads(_load_input_json(sandbox_engine, data["taskId"]))["scene"] == scene, (
        "ORM 读出的 scene 与裸 SQL 读出的不是同一个值：两条读路径对不上"
    )


# ---------------------------------------------------------------------------
# 6. 生产变异 —— 把报告 §3(b) / §6.4 的一次性探针**固化成常驻测试**（Task 5 修复轮 2）
#
# ## 为什么必须固化（评审 Important-2）
#
# 修复轮 1 的 §3(b) 与 §6.4 记的是"临时改 `src/` 再还原"的一次性探针：报告里既没有脚本、
# 也没有可复现命令与落盘输出，第三次跑不出来，读者无法复核。本组的 Task 2/3 早已给出正确形态
# ——**判据抽成唯一一份函数 + 变异打在真源码上 + 阳性对照**（见 `test_ocr_submit.py` 的
# `_mutant_submit_module` / `_assert_distinct_tasks`）。下面两条把其中**最有价值的两个变异**
# 固化：① 生产代码多/少一个字段；② `scene` 被静默丢弃。每次门禁都会跑，不再依赖报告的可信度。
#
# ## 与"内存变异"的区别（§7 的一致性说明）
#
# 这两条**从不写文件**：把真源码读进来、在内存里替换一处、`compile` + `exec` 出一个临时模块，
# 再把它接到被 monkeypatch 的引用上。修复轮 1 报告里 M1~M4 是**临时写文件**（跑完即还原），
# 两者不是同一种手法——§7 已把口径统一；本节的常驻版本是**内存变异**。
# ---------------------------------------------------------------------------
#: 变异体模块名（临时挂进 `sys.modules`，供 `@dataclass` 解析自身；用完即删）。
_MUTANT_MODULE = "dsh_mutant_ocr_contract"


def _mutant_module(source_path: Path, anchor: str, replacement: str) -> Any:
    """把 `source_path` 的源码在**内存里**改一处，编译成一个变异模块（**文件从不被写**）。

    与 `test_ocr_submit.py::_mutant_submit_module` 同一取向（工单纪律：MUST NOT「改 `src/` +
    `finally` 还原」——那条路一旦被打断就把变异体留在工作树里）。

    锚点必须**恰好命中 1 次**：命中 0 次说明锚点漂了（变异没打上），命中多次说明改的位置不确定
    ——两种都必须显式失败，MUST NOT 让它静默变成"什么都没变"。
    """
    source = source_path.read_text(encoding="utf-8")
    count = source.count(anchor)
    assert count == 1, (
        f"变异锚点在 {source_path.name} 里出现 {count} 次（要求恰好 1 次）：{anchor!r}——"
        f"锚点漂了就必须先修锚点，MUST NOT 让它静默变成'什么都没变'"
    )
    module = types.ModuleType(_MUTANT_MODULE)
    module.__file__ = str(source_path)
    code = compile(source.replace(anchor, replacement), str(source_path), "exec")
    # 先挂 `sys.modules` 再 exec：模块里若有 `@dataclass`，它执行期会回查自己的模块。
    previous = sys.modules.get(_MUTANT_MODULE)
    sys.modules[_MUTANT_MODULE] = module
    try:
        exec(code, module.__dict__)
    finally:
        if previous is None:
            del sys.modules[_MUTANT_MODULE]
        else:
            sys.modules[_MUTANT_MODULE] = previous
    return module


def test_extra_field_injected_into_the_real_request_model_is_caught(
    api_client: TestClient, clock: _Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """**固化变异（真源码）**：`api/ocr.py` 的 `OcrRequest` 多一个字段 ⇒ 判据一必红。

    判据本体是 `_assert_equal_member_sets`（与判据一**逐字同一份表达式**）。顺序是"先看它绿、
    再看变异红"——阳性对照排除"恒红"：若判据对什么都红，这里第一步就红，本用例也红。
    """
    declared = _properties_of("OcrRequest")
    _assert_equal_member_sets(OcrRequest.model_fields, declared, "阳性对照")

    mutant = _mutant_module(
        OCR_PY,
        "    scene: str | None = None",
        "    scene: str | None = None\n    region: str | None = None  # 变异注入的字段",
    )
    monkeypatch.setattr(ocr_module, "OcrRequest", mutant.OcrRequest)

    assert "region" in mutant.OcrRequest.model_fields, (
        "变异没有生效：注入的字段没进模型 ⇒ 本自证的前提不成立"
    )
    with pytest.raises(AssertionError, match="实现多出"):
        _assert_equal_member_sets(mutant.OcrRequest.model_fields, declared, "注入后的模型")


def test_scene_dropped_from_the_real_payload_is_caught(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """**固化变异（真源码）**：`submit.py` 的载荷构造里 `scene` 被抹掉 ⇒ 判据三必红。

    变异打在 `service/task/submit.py` 里**构造载荷那一行**（`input_payload={"imageKey": …,
    "docType": doc_type, "scene": scene}`）——`scene` 的存在与否由源码决定，而这一行正是
    "场景值有没有进库"的唯一开关，所以"丢 `scene`"这个退化只能在源码上复现，不在测试里伪造。

    第二次提交用**新的显式幂等键 + 新 imageKey**：否则会命中幂等、拿回对照那一行，于是
    "变异生效了吗"看起来永远是否（`_submit` 的 docstring 记了修复轮 1 的这次踩坑）。
    """
    scene = OcrScene.SUPERVISOR_REVIEW.value
    control = _submit(api_client, scene=scene)
    _assert_scene_is_persisted(sandbox_engine, control["taskId"], scene)

    mutant = _mutant_module(
        SUBMIT_PY,
        '"docType": doc_type, "scene": scene}',
        '"docType": doc_type, "scene": None}',
    )
    monkeypatch.setattr(ocr_module, "submit_ocr_task", mutant.submit_ocr_task)

    mutated = _submit(
        api_client,
        scene=scene,
        image_key=f"{IMAGE_KEY}.mutant",
        idempotency_key="idem-contract-mutant",
    )
    assert mutated["taskId"] != control["taskId"], (
        "变异后的提交拿到了对照那一行的任务号：幂等把两次合并了，本自证验不到东西"
    )
    with pytest.raises(AssertionError, match="载荷里的 scene"):
        _assert_scene_is_persisted(sandbox_engine, mutated["taskId"], scene)


# ---------------------------------------------------------------------------
# 7. N-3：契约**补声明**的两档响应码（`GET /aicore/tasks/{taskId}` 的 `'400'`、
#    `POST /aicore/ocr` 的 `'422'`）——档位真实可达，且与实现逐字相符
#
# 复审确认这两档可达、实现也相符，但**没有机械判据**守着：契约补声明若把档位写错
# （例如 400 写成 422），或实现退回框架校验路径，当时**没有任何用例会红**。
# 与第 5 节（成功码）同一手法：期望状态码**现读契约的键**，MUST NOT 抄字面量。
# ---------------------------------------------------------------------------
#: 被 N-3 ① 收口的另一条接口（② 与反向对照仍在 `OCR_PATH` 上）。
TASKS_PATH = "/aicore/tasks/{taskId}"
TASKS_METHOD = "GET"

#: `taskId` 形态不合法的样例：解不出创建月 ⇒ `service/task/query.py` 抛 `ParamError(1003)`。
MALFORMED_TASK_ID = "not-a-task-id"


def _declared_responses(document: dict[str, Any], path: str, method: str) -> dict[str, Any]:
    """现读**给定文档**里该 path+method 的 `responses` 映射（不是映射即显式失败）。

    `document` 走**形参**而不是就地读文件：第 8 节的两条判据（档位存在性、两档对象不同一）
    都要能喂一份**内存变异后**的文档，故"文档"这一层必须可注入——与第 5 节把 `path` / `method`
    留作自证口子同一取向。
    """
    responses = document["paths"][path][method.lower()]["responses"]
    assert isinstance(responses, dict), (
        f"契约 {method} {path} 的 responses 不是映射：{type(responses).__name__}"
    )
    return responses


def _declared_response_code(
    path: str, method: str, key: str, *, document: dict[str, Any] | None = None
) -> int:
    """现读契约：该 path+method **确实声明了** `key` 这一档，返回它的整数值。

    N-3 两条判据比较的期望状态码**一律来自这里**，MUST NOT 抄字面量——抄字面量只能
    证明"实现回了某个码"，证明不了"契约声明的就是它"，而那正是这两档此前没人守的缺口。
    键不存在时**显式失败**：`'400'` / `'422'` 任一处从契约里消失都必须红，
    MUST NOT 退化成"观测到 4xx 就算过"。

    `document` 是给自证喂**内存变异文档**的口子（缺省即现读文件，三个真用例的调用一字未改）。
    """
    responses = _declared_responses(_document() if document is None else document, path, method)
    assert key in responses, (
        f"契约 {method} {path} **没有声明** '{key}' 这一档响应：实际声明 {sorted(responses)}"
        f"——档位不存在时本判据 MUST 显式失败，MUST NOT 退化成「观测到 4xx 就算过」"
    )
    return int(key)


def _assert_response_code(response: Any, declared_status: int, expected_code: int) -> None:
    """**N-3 判据本体**：观测状态码 == 现读契约声明的那一档，且业务码 == 期望值。

    只断 `status_code` 与 `code` 两个稳定量：`message` 文案来自平台默认表、易漂，
    而本判据要守的是"契约档位与实现口径对得上"，不是文案。

    单独抽成函数（本文件的既有手法）：变异自证要喂给**与真用例逐字相同**的表达式，
    否则自证验的是另一份代码，会与真判据漂移。
    """
    assert response.status_code == declared_status, (
        f"HTTP 状态码与契约声明不符：契约 {declared_status}、实际 {response.status_code}"
        f"——{response.text[:200]}"
    )
    actual = response.json()["code"]
    assert actual == expected_code, (
        f"业务码应为 {expected_code}，实际 {actual}：{response.text[:200]}"
    )


def _get_task(api_client: TestClient, task_id: str) -> Any:
    """发一次真轮询（与 `test_task_poll.py::_get` 同一形态：同一账号头，不做别的包装）。"""
    return api_client.get(f"/aicore/tasks/{task_id}", headers={ACCOUNT_ID_HEADER: ACCOUNT_ID})


def _post_ocr(api_client: TestClient, payload: Any) -> Any:
    """发一次真提交：只用于 N-3 的**失败**档，故不校验受理成功（与 `_submit` 的分工）。"""
    return api_client.post("/aicore/ocr", json=payload, headers={ACCOUNT_ID_HEADER: ACCOUNT_ID})


def test_declared_400_matches_a_malformed_task_id(api_client: TestClient) -> None:
    """**N-3 ①**：非法 `taskId` ⇒ 契约 `'400'` 档 + `1003`（状态码现读，不抄字面量）。

    这一档此前只有 `test_task_poll.py::test_poll_rejects_a_malformed_task_id` 断言
    "实现回 `400`"——**没有**任何判据把契约文本里那一档与观测值对起来；而契约的 `'400'`
    是 2026-09-21 才补声明的（复审 M-5），补声明当时若把档位写错（例如写成 `'422'`），
    不会有任何用例红。本判据补的就是这一半。

    期望值从哪来：状态码现读 `openapi.yaml` 该 path 的 `'400'` 键；业务码 `1003`
    （枚举或范围非法）取自 `service/task/query.py::load_owned_task` 把
    `task_month_of` 的 `ValueError` 转成 `ParamError(1003)` 的那一处，不是从响应反推的。
    """
    declared_400 = _declared_response_code(TASKS_PATH, TASKS_METHOD, "400")

    response = _get_task(api_client, MALFORMED_TASK_ID)

    _assert_response_code(response, declared_400, 1003)


def test_declared_422_matches_a_parse_or_type_level_failure(api_client: TestClient) -> None:
    """**N-3 ②**：解析/类型层失败 ⇒ 契约 `'422'` 档 + `1002`（状态码现读，不抄字面量）。

    这一档此前**一条判据都没有**：契约 2026-09-21 补声明 `/aicore/ocr` 的 `'422'` 之后，
    "它到底可不可达、可达时回的码对不对"没有任何机械证据（复审 N-3 点名的缺口）。

    期望值从哪来：状态码现读 `openapi.yaml` 该 path 的 `'422'` 键；业务码 `1002`
    （格式兜底档）取自 `core/errors.py::_validation_error_code`——`string_type` 既不在
    缺失表也不在枚举/范围表里，故落兜底。

    样例 `imageKey` 传**数字**：它只触发 pydantic 的类型校验（框架路径），
    不会落到 `require_image_key` 的业务路径上；这样"422 这一档"与"400 那一档"
    在同一个接口上被分得清清楚楚。
    """
    declared_422 = _declared_response_code(OCR_PATH, OCR_METHOD, "422")

    response = _post_ocr(api_client, {"imageKey": 123, "docType": DOC_TYPE})

    _assert_response_code(response, declared_422, 1002)


def test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422(
    api_client: TestClient,
) -> None:
    """**反向对照**：本接口自声明的必填/枚举走 `'400'` 档，MUST NOT 落到 `'422'` 档。

    没有这一条，"一律 4xx 就算过"的退化（把必填/枚举交回 pydantic ⇒ `422` + `1001`/`1003`）
    也能让上面两条绿。本对照的判别力**全部**来自逐档的
    `_assert_response_code(response, declared_400, …)`——它把观测到的**状态码**与**业务码
    同时**钉在 `'400'` 档那一格上，两维各自可红：

    - `body={}` ⇒ 状态码 `400` + `code == 1001`（缺 `imageKey`）；
    - `docType=NOPE` ⇒ 状态码 `400` + `code == 1003`（非枚举值）。

    两个期望码都是复审实测值，且分别对应 `api/ocr.py` 的 `require_image_key` /
    `require_doc_type` 抛出的 `PARAM_MISSING_CODE` / `PARAM_VALUE_CODE`。

    **本条原先还有两条断言已按复审 Minor（M-1）删除** —— **下面引号内为"已删除原文"**，
    仅供追溯；`grep` 或 AST 扫描 MUST NOT 把它当成**活断言**（本组已因此误判过三次：
    `/aicore/qa`、`没有声明 422`、以及本处两条断言字面）：`declared_400 != declared_422`
    与 `status_code != declared_422` —— 前者恒真（`_declared_response_code()` 返回
    `int(key)`，`'400'`→400、`'422'`→422，永不相等），后者又被前一条判据蕴含。恒真断言
    MUST NOT 冒充守护力：上面两档的判别力本来就只由 `_assert_response_code` 提供。`'422'`
    档本身仍由 `test_declared_422_matches_a_parse_or_type_level_failure` 现读契约守着；
    归因更正见 `n3-contract-codes-report.md` §2.1（复审 Minor 的处置）。
    """
    declared_400 = _declared_response_code(OCR_PATH, OCR_METHOD, "400")

    cases = (
        ({}, PARAM_MISSING_CODE),
        ({"imageKey": IMAGE_KEY, "docType": "NOPE"}, 1003),
    )
    for payload, expected_code in cases:
        _assert_response_code(_post_ocr(api_client, payload), declared_400, expected_code)


# ---------------------------------------------------------------------------
# 8. M-1 残留：契约里 `'400'` 与 `'422'` 两档 MUST 是**两份不同的声明**（对象级不同一）
#
# 起因（`re-review-m1-tautology.md` 的残留 Minor m-1）：`_declared_response_code` 只保证两个键
# **都存在**（缺键显式失败），没有任何判据保证它们是**两份不同的声明**。若有人用 YAML 锚点/别名
# 把 `'422'` 指向 `'400'` 那一份（`&x` / `*x`），两档在解析后的文档里就只剩一份，反向对照所依赖的
# 「两档各自独立声明」这一前提被悄悄抽掉——而当时**一条判据都不会红**（键还在，状态码仍是 400/422）。
# 本节另把报告 §⑤ 第 3 条登记"未固化"的三条一次性变异自证**固化成常驻用例**（本节后半三条
# `test_..._discriminates`）。
# ---------------------------------------------------------------------------
def _effective_declaration_identity(declaration: Any) -> tuple[str, Any]:
    """**有效声明标识**：判断"两档是不是同一份声明"的比较键（`is not` 的推广）。

    规则（本组唯一定档口径：两档各自取值，再比这一对是否相同）：

    - **映射且含字符串 `$ref`** ⇒ `("$ref", <那个 `$ref` 字符串>)`：`$ref` 是**指向**，
      两个 `$ref` 字符串相同即指向**同一个目标**——解析后哪怕是两个不同的 dict，
      语义上仍是同一份声明（改一处即同时改两档）；
    - **其余** ⇒ `("object", id(declaration))`：退回**对象同一性**（即原来的 `is not`），
      挡 YAML 锚点/别名（`&x` / `*x`）把两个键解析成**同一个对象**。

    `id()` 在这里只当**身份令牌**：被比的两个对象都还被 `responses` 持有（存活），
    不存在"地址回收后复用"的歧义；`id(a) == id(b)` 与 `a is b` 在存活对象上等价。

    **为什么对象分支 MUST 是同一性、MUST NOT 是值相等**：两份**各自独立**的内联声明即便内容
    逐字相同，也仍是**两份**声明（改其中一份不会改到另一份）——值相等会把这种合法情形判红。
    而两个 `$ref` 字符串相同则确实**不是**两份声明（同一目标）。把这两种情况分开处理，
    正是本函数存在的理由（对象分支挡 ①、`$ref` 分支挡 ②）。
    """
    if isinstance(declaration, dict):
        ref = declaration.get("$ref")
        if isinstance(ref, str):
            return ("$ref", ref)
    return ("object", id(declaration))


def _assert_the_two_tiers_are_two_declarations(document: dict[str, Any]) -> None:
    """**M-1 残留判据本体**：`'400'` 与 `'422'` 两档 MUST 是**两份不同的声明**——但本判据
    **只对两种形态可判**（同一对象；以及两边都是 `$ref` 且**字符串相同**）。一边 `$ref`、
    一边把目标内容**内联**时它**判绿**（见末尾「覆盖边界」）。
    **口径限定（复审 m-1 指出首句过宽，故此处如实收窄）**：首句读起来像"任何形态都能判"，
    实际只覆盖上述两种 ⇒ 末段的「覆盖边界」才是本判据的**完整口径**。

    为什么这值得守（不是洁癖）：反向对照的语义是"本接口自声明的必填/枚举走 `'400'` 档、
    MUST NOT 落到 `'422'` 档"——它默认两档是**两份独立的声明**。YAML 的锚点/别名（`&x` / `*x`）
    会让 `'422'` 与 `'400'` 解析成**同一个 Python 对象**（PyYAML 对别名**不做深拷贝**），此时
    "两档"在文档里只剩一份，"两档各自可达、语义不同"就变成一句空话；而键存在性判据
    （`key in responses`）**完全看不出来**。故这里的比较是**可失败的**判据，不是形式比较。

    **比较对象（2026-09-22 起）**：`_effective_declaration_identity`（规则与理由见其 docstring）
    ⇒ 本判据**同时**覆盖两种"两档只剩一份"的形态：
    ① 同一对象（YAML 锚点/别名）；② 两边都是 `$ref` 且 `$ref` 字符串相同（不同的 dict、
    同一目标）。两种形态各有常驻自证：① `..._comparison_discriminates`（真 YAML 别名 +
    真契约内存副本）、② `..._discriminates_on_an_equivalent_ref`（独立 YAML 文本 +
    真契约内存副本；后者本轮新增）。

    两个键的**存在性**仍复用 `_declared_response_code`（缺键即显式失败）：本判据只管"是两份"。

    **覆盖边界（如实登记；复审 C6 已复核）**：本判据**只挡 YAML 锚点/别名**这一形态。
    若有人把 `'422'`
    写成**语义等价的 `$ref`**（如 `{'$ref': '…/responses/BadRequest'}`，与 `'400'` **值等**），
    两者在解析后是**不同的 dict** ⇒ `is not` **会通过**（判据不红）。要连那种形态一起挡，
    需比较"解引用后的目标"，属另一条判据的范围（**已登记、未做**，MUST NOT 读成已覆盖）。

    > **[2026-09-22 就地更正——上面引号内原句保留不删]** 上段那句对"**两边都是 `$ref` 且
    > `$ref` 字符串相同**"这一形态**已不成立**：本轮把比较换成"有效声明标识"后，该形态**必红**
    > （常驻自证 `test_the_two_tiers_comparison_discriminates_on_an_equivalent_ref`，R38 现场
    > 红灯证据见 `tiers-ref-criterion-report.md` §3）。依据：本组工单（补此形态）与
    > `re-review-tiers-criteria.md` §C6（该边界当时**准确**、属"已登记、未做"）。
    > **仍然未覆盖**的形态（MUST NOT 读成已覆盖）：① 一边 `$ref`、另一边把**目标内容**逐字
    > 内联（要真解引用 `_common/openapi.yaml` 才认得出，属另一条判据）；② 把 `$ref` 包一层
    > （如 `allOf: [{'$ref': …}]`）；③ 同一目标的**两种不同 `$ref` 写法**（如 `./` 前缀差异——
    > 本判据只比**字符串**）；④ **`$ref` 带兄弟键**（`{'$ref': X, 'description': …}`）：
    > OpenAPI **3.0.3** 下兄弟键被忽略、判红是**正确**的，但**升到 3.1**（允许兄弟键）后
    > 会变成**假红**，届时 MUST 重定（复审 n-2）。
    > 注：两份**各自独立**但内容逐字相同的内联声明**不是**缺口
    > ——那是两份声明（改一份不影响另一份），对象分支判绿是**正确**行为。
    """
    _declared_response_code(OCR_PATH, OCR_METHOD, "400", document=document)
    _declared_response_code(OCR_PATH, OCR_METHOD, "422", document=document)
    responses = _declared_responses(document, OCR_PATH, OCR_METHOD)
    bad_request = _effective_declaration_identity(responses["400"])
    unprocessable = _effective_declaration_identity(responses["422"])
    # 红因的措辞**先判对象同一性**：同一个对象本身就已经是"同一份声明"，不需要再看 `$ref`
    # （真契约里 `'400'` 恰好就是 `$ref` 形态，故"同一对象 + 带 `$ref`"是真会发生的组合；
    # 若措辞先按 `$ref` 分支走，读消息的人会以为是另一回事，老自证的 match 也会飘）。
    detail = (
        "两档是**同一份对象**（YAML 锚点/别名 `&x` / `*x` 会让两个键指向同一段声明）"
        if responses["400"] is responses["422"]
        else (
            f"两档都指向**同一个 `$ref` 目标**（{bad_request[1]!r}）——"
            f"解析后是两个不同的 dict，却指向同一份声明，改一处即同时改两档"
        )
    )
    assert bad_request != unprocessable, (
        f"契约 {OCR_METHOD} {OCR_PATH} 的 '400' 与 '422' 的**有效声明标识相同**："
        f"{detail}；反向对照所依赖的「两档各自独立声明」这一前提已经不成立"
    )


#: 把 `'422'` 用 YAML **别名**指向 `'400'` 那份声明（真锚点语法；PyYAML 解析后是同一个对象）。
_ALIASED_TIERS_YAML = """\
paths:
  /aicore/ocr:
    post:
      responses:
        '400': &bad_request
          description: 参数异常（本段被 '422' 用别名共用）
        '422': *bad_request
"""


#: 把 `'422'` 写成与 `'400'` **逐字相同的 `$ref`**：两份**不同的**映射、**同一个目标**
#: （不是 YAML 别名——`yaml.safe_load` 既不解析 `$ref`、也不做跨键结构去重，故两个键是两个
#: 不同的 dict，`is not` 会判绿）。这是判据 docstring 里那条「覆盖边界」点名的形态。
_REF_EQUIVALENT_TIERS_YAML = """\
paths:
  /aicore/ocr:
    post:
      responses:
        '400':
          $ref: '../../_common/openapi.yaml#/components/responses/BadRequest'
        '422':
          $ref: '../../_common/openapi.yaml#/components/responses/BadRequest'
"""


#: **反向对照的真用例函数**（自证直接调用它，不重抄断言——与报告 §6.2 的探针同一手法）。
_reverse_control = test_the_interfaces_own_required_and_enum_rules_land_on_400_not_422


def test_the_two_declared_tiers_are_two_distinct_declarations() -> None:
    """**M-1 残留判据**：`openapi.yaml` 里 `'400'` 与 `'422'` 是两份不同的声明（`is not`）。

    判据本体在 `_assert_the_two_tiers_are_two_declarations`，与下面那条自证**逐字同一份**。
    这是 M-1 第一条建议（`responses["400"] is not responses["422"]`）的落地：被删除的
    `declared_400 != declared_422` 比的是 `int`（`'400'`→400、`'422'`→422），**结构上**发现不了
    "两个键指向同一段 YAML"这一类退化（见报告 §6.1 与 `re-review-m1-tautology.md` §Q3）。

    > **[2026-09-22：`is not` 已推广为"有效声明标识"]** 上面那句里的 `is not` 现在指比较规则的
    > **后一半**——判据本体改为：映射且含 `$ref` 比 `$ref` 目标、否则比对象同一性（`is not`）。
    > 新覆盖的 `$ref` 等价形态与本条自证见下面新增的
    > `test_the_two_tiers_comparison_discriminates_on_an_equivalent_ref`。原句保留不删。
    """
    _assert_the_two_tiers_are_two_declarations(_document())


def test_the_two_tiers_comparison_discriminates() -> None:
    """判别力自证：`'422'` 被锚点/别名**并进** `'400'` 那份声明 ⇒ 上面那条判据必红。

    两个变异体：① 真 YAML 文本（证 PyYAML 的锚点/别名行为——`*bad_request` 就是 `&bad_request`
    那个对象）；② **真契约的内存副本**（证在这份文档的实际形状下同样红，`'400'` 是 `$ref`、
    `'422'` 是内联 `content`，两者被并成一份）。两个都先**回读一次（经 helper）**
    确认变异确实落到文档上
    （**注意：这不是"独立断言"**——变异是本用例自己写进去的，单独看不可失败，见复审 m-1；
    它能挡住的只是"helper 返回副本"这类退化），再看判据红——否则"红了"可能只是因为文档缺键
    （那是另一条判据该管的事）。阳性对照在最后反向复核一次：真文档上判据绿，证明它不是"恒红"。
    """
    anchored = yaml.safe_load(_ALIASED_TIERS_YAML)
    anchored_responses = _declared_responses(anchored, OCR_PATH, OCR_METHOD)
    assert anchored_responses["400"] is anchored_responses["422"], (
        "变异没有生效：PyYAML 没把 `*bad_request` 解析成 `&bad_request` 那个对象"
    )
    with pytest.raises(AssertionError, match="同一份对象"):
        _assert_the_two_tiers_are_two_declarations(anchored)

    spec = _document()
    responses = _declared_responses(spec, OCR_PATH, OCR_METHOD)
    responses["422"] = responses["400"]
    # 回读**经 helper 再走一遍**（而不是回读刚才那次赋值的局部变量）：这样它至少能挡住
    # "`_declared_responses` 返回了副本、变异根本没落到文档上"这一类退化。但它**不是**
    # "独立断言"——变异是本用例自己刚写进去的，单独看它**不可失败**（复审 m-1）。
    # 真正的把关在下面的 `pytest.raises(..., match=...)` 与末尾的阳性对照。
    reread = _declared_responses(spec, OCR_PATH, OCR_METHOD)
    assert reread["422"] is reread["400"], "变异没有落到文档上（或 helper 返回了副本）"
    with pytest.raises(AssertionError, match="同一份对象"):
        _assert_the_two_tiers_are_two_declarations(spec)

    _assert_the_two_tiers_are_two_declarations(_document())


def test_the_two_tiers_comparison_discriminates_on_an_equivalent_ref() -> None:
    """判别力自证（**2026-09-22 新增形态**）：两档是**同一个 `$ref` 目标** ⇒ 上面那条必红。

    这是判据 docstring 里原「覆盖边界」点名的形态：两个键在解析后是**不同的 dict**
    （旧口径的 `is not` 判绿、看不见），却指向**同一个声明目标**——改一处即同时改两档，
    语义上仍是同一份声明。三段齐全：

    1. **变异真的生效**（强度如实标注，见下）；
    2. **阳性对照**：真文档上判据绿（证明它不是"恒红"，也不是"见 `$ref` 就红"）；
    3. **红在该红的那一条断言上**：`有效声明标识相同`。

    **生效检查的强度（MUST NOT 读成"独立断言"）**：
    ① 那份 `$ref` 等价文档是**独立 YAML 文本**（`_REF_EQUIVALENT_TIERS_YAML`），回读经生产
    helper `_declared_responses` ⇒ 它验的是"PyYAML 把两段文本解析成了两个**不同**的 dict、
    而 `$ref` 字符串相同"这一**解析事实**（若 PyYAML 做了跨键结构去重、或变异被写成别名，
    本步即红）——它**不是**对被判据管辖的表达式下断言；
    ② 真契约内存副本那一份是**赋值后回读**：**不是"独立断言"**（变异是本用例自己刚写进去的，
    单独看不可失败，复审 m-1 的既有口径），它唯一能挡的是"helper 返回了副本"。
    真正的把关是两处 `pytest.raises(..., match="有效声明标识相同")` 与末尾的阳性对照。

    阴性对照（两档都是 `$ref` 但**目标不同**）也钉在这里：它证明新口径不是"只要出现 `$ref`
    就红"。该对照的 `$ref` 目标**故意不存在**——本判据从不解引用（那正是仍然未覆盖的形态①），
    这里指出的正是这一点。
    """
    equivalent = yaml.safe_load(_REF_EQUIVALENT_TIERS_YAML)
    equivalent_responses = _declared_responses(equivalent, OCR_PATH, OCR_METHOD)
    assert equivalent_responses["422"] is not equivalent_responses["400"], (
        "变异形态不对：本形态要的是「两个**不同**的 dict、同一个 `$ref` 目标」——"
        "两键若是同一个对象，那验的是锚点/别名形态（由 ..._comparison_discriminates 守）"
    )
    assert equivalent_responses["422"]["$ref"] == equivalent_responses["400"]["$ref"], (
        "变异没有生效：两段的 `$ref` 字符串不同（或根本没解析出 `$ref`）"
    )
    with pytest.raises(AssertionError, match="有效声明标识相同"):
        _assert_the_two_tiers_are_two_declarations(equivalent)

    spec = _document()
    responses = _declared_responses(spec, OCR_PATH, OCR_METHOD)
    # 真契约里 `'400'` 本来就是 `$ref` 形态（这一步**现读**，不抄字面量）：把 `'422'` 换成
    # **另一个**映射，`$ref` 字符串取 `'400'` 那一份 ⇒ 旧口径（`is not`）判绿、新口径判红。
    responses["422"] = {"$ref": responses["400"]["$ref"]}
    # 回读经生产 helper（能挡"helper 返回副本"）；**不是"独立断言"**——见 docstring ②。
    reread = _declared_responses(spec, OCR_PATH, OCR_METHOD)
    assert reread["400"] is not reread["422"], "变异没有落到文档上（或 helper 返回了副本）"
    assert _effective_declaration_identity(reread["400"]) == _effective_declaration_identity(
        reread["422"]
    ), "变异没有落到文档上：两档的有效声明标识仍不同"
    with pytest.raises(AssertionError, match="有效声明标识相同"):
        _assert_the_two_tiers_are_two_declarations(spec)

    # **阴性对照**：两档都是 `$ref` 但**目标不同** ⇒ 判据 MUST 绿。
    distinct = _document()
    distinct_responses = _declared_responses(distinct, OCR_PATH, OCR_METHOD)
    distinct_responses["422"] = {"$ref": "#/components/responses/UnprocessableEntity"}
    reread_distinct = _declared_responses(distinct, OCR_PATH, OCR_METHOD)
    assert reread_distinct["422"] != reread_distinct["400"], "阴性对照没有生效"
    _assert_the_two_tiers_are_two_declarations(distinct)

    _assert_the_two_tiers_are_two_declarations(_document())


def test_reverse_control_discriminates_on_the_business_code_dimension(
    api_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """**固化自证（业务码维）**：`PARAM_VALUE_CODE` 由 `1003` 改成 `1001` ⇒ 反向对照必红。

    报告 §⑤ 第 3 条登记"未固化"的三条一次性探针之一（原探针形态见 §6.2 表格第 ② 行），
    现按本文件既有的 `test_..._discriminates` 形态常驻。三段齐全：

    1. **变异真的生效**（独立断言，不经任何判据）：`docType=NOPE` 仍回 `400` 档，
       但业务码已被串成 `1001`；
    2. **阳性对照**：变异前在真 app 上调**真用例函数** `_reverse_control` 是绿的（不是恒红）；
    3. **红在该红的那一条断言上**：同一份真用例函数在变异后必红，且红在 `_assert_response_code`
       的**业务码**那一半（`业务码应为 1003`），**状态码那一半没红**（依旧是 400）。
    """
    _reverse_control(api_client)

    monkeypatch.setattr(ocr_module, "PARAM_VALUE_CODE", 1001)
    probe = _post_ocr(api_client, {"imageKey": IMAGE_KEY, "docType": "NOPE"})
    assert probe.status_code == 400, f"变异未生效（档位串了）：{probe.text[:160]}"
    assert probe.json()["code"] == 1001, f"变异未生效（枚举码未串）：{probe.text[:160]}"

    with pytest.raises(AssertionError, match="业务码应为 1003"):
        _reverse_control(api_client)


def test_reverse_control_discriminates_on_the_status_code_dimension(
    api_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """**固化自证（状态码维）**：`1001` 档的 HTTP 映射由 `400` 改成 `422` ⇒ 必红在状态码断言。

    "本接口自声明的必填/枚举**交回**框架校验路径"的等价形态之一（工单给的第二个口子）：
    必填仍走 `ParamError(1001)` 的业务路径，但该档位被映射到 `422`。三段齐全：

    1. **变异真的生效**（独立断言）：`body={}` 回来的是 `HTTP 422` + `code == 1001`；
    2. **阳性对照**：变异前真 app 上 `_reverse_control` 绿；
    3. **红在该红的那一条断言上**：红在 `_assert_response_code` 的**状态码**那一半
       （`HTTP 状态码与契约声明不符`，`422 != 400`）——它排在业务码断言之前，故本维度的红
       先落在状态码这一条上（该维度的语义就是"档位错了"）。
    """
    _reverse_control(api_client)

    patched = dict(errors_module.HTTP_STATUS_BY_ERROR_CODE)
    patched[PARAM_MISSING_CODE] = 422
    monkeypatch.setattr(errors_module, "HTTP_STATUS_BY_ERROR_CODE", patched)
    probe = _post_ocr(api_client, {})
    assert probe.status_code == 422, f"变异未生效（档位没变）：{probe.text[:160]}"
    assert probe.json()["code"] == PARAM_MISSING_CODE, (
        f"变异未生效（业务码变了）：{probe.text[:160]}"
    )

    with pytest.raises(AssertionError, match="HTTP 状态码与契约声明不符"):
        _reverse_control(api_client)


def test_dropping_the_declared_422_tier_fails_explicitly(api_client: TestClient) -> None:
    """**固化自证（`'422'` 档）**：契约的 `'422'` 键从文档里消失 ⇒ 本判据**显式失败**。

    守的是 `_declared_response_code` docstring 里那句"档位不存在时本判据 MUST 显式失败，
    MUST NOT 退化成「观测到 4xx 就算过」"。三段齐全：

    1. **变异真的生效**（**回读经 helper**；**非"独立断言"**——删键是本用例刚做的，
       单独看不可失败，见复审 m-1）：内存文档里 `'422'` 键确已不在；
    2. **阳性对照**：**真用例** `test_declared_422_...` 在真文档上绿——它现读 `'422'` 键、
       并走一次真请求（若这条 helper 对什么都红，那条真用例也红）；
    3. **红在缺键那一条断言上**：`没有声明` 那半句（消息里会报出实际声明已只剩 `['400']`）。

    变异只喂给 `_declared_response_code` 本身：真用例现读的是**文件**、没有文档注入点，
    而本判据的比较对象就是这份文档 ⇒ 把变异文档喂给同一个 helper，是与真判据**逐字同一份**
    表达式（同一个函数、同一处断言）。
    """
    test_declared_422_matches_a_parse_or_type_level_failure(api_client)

    spec = _document()
    responses = _declared_responses(spec, OCR_PATH, OCR_METHOD)
    del responses["422"]
    # 同 `..._two_tiers_comparison_discriminates`：回读经 helper 再走一遍
    # （能挡住"helper 返回副本"），
    # 但**不是**"独立断言"——删键是本用例刚做的，单独看它**不可失败**（复审 m-1）。
    reread = _declared_responses(spec, OCR_PATH, OCR_METHOD)
    assert "422" not in reread, "变异没有落到文档上（或 helper 返回了副本）"

    with pytest.raises(AssertionError, match="没有声明"):
        _declared_response_code(OCR_PATH, OCR_METHOD, "422", document=spec)
