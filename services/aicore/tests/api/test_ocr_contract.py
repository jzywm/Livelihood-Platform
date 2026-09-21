"""`POST /aicore/ocr` 的**契约收口**用例（Task 5.2）。

## 它与 `test_ocr_submit.py` 的分工

`test_ocr_submit.py` 验的是**行为**（幂等、落库、准入、月边界）；
本文件只验**契约**三条，且每条的期望值都**现读 `docs/openapi.yaml`**：

1. 请求模型 `OcrRequest` 的字段集合 == 契约 `OcrRequest.properties`（外加 `required ⊆ 字段`）；
2. 两个**独立枚举 schema**（`DocType` / `OcrScene`）的取值域 == 实现里两个 `StrEnum` 的成员；
3. 受理回执的键集合 == 契约 `TaskAccepted.properties`，且 `taskId` 命中契约 pattern、`status` 固定
   —— 这一步刻意**不 import `TaskAccepted`**（否则「回执形状」的期望值就取自被测对象自己了）；
4. `scene` **被接受且落库**（v1.4 起进 `ai_task.input_json`，不是"校验后丢弃"）。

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
from collections.abc import Iterable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi import FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from pydantic import create_model
from sqlalchemy import Engine, MetaData, select, text
from sqlalchemy.orm import Session

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.api.ocr import IDEMPOTENCY_KEY_HEADER, DocType, OcrRequest, OcrScene
from aicore.repository.base import physical_table
from aicore.repository.models import AiTask

PROJECT_ROOT = Path(__file__).resolve().parents[2]
#: **接口契约的唯一可手改源**（`api/ocr.py` 模块 docstring 第 2 条）。
OPENAPI = PROJECT_ROOT / "docs" / "openapi.yaml"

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
    `openapi.yaml:695` / `:700` 逐字如此。判据本体是"包含"而非"相等"——相等那一半
    已由上面按现读契约比对实现的两条负责；若哪天**两者同时漂移**（契约与实现一起改成
    四个值），本模块的键/值比对会一起绿，故这里多钉一条"契约文件里那几行还在"。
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


def _full_path(route: Any) -> str:
    """在错误消息里显示"契约里写的那条路径"（前缀来自 include 上下文，取不到就用路由自己的）。"""
    path = str(getattr(route, "path", route))
    context = getattr(route, "include_context", None)
    prefix = getattr(context, "prefix", "") or ""
    return f"{prefix}{path}"


def _app_route(app: FastAPI, path: str, method: str) -> Any:
    """在**已经装配好的 app** 上按 (路径, 方法) 找路由对象（找不到即抛，绝不返回 None）。

    为什么在 app 上递归找而不是直接读 `api/ocr.py::router.routes`：本判据要守的回归是
    「**部署形态**里这条路由声明的成功码与契约不一致」——直接读模块级 router 会绕开
    "这条路由到底有没有被 `app.include_router` 挂进 app"（本仓库 L2 同型缺陷的形态）。

    两跳结构：顶层是 `include_router` 的包装（**它没有 `path`/`methods`**，只有
    `original_router` + `include_context`），下钻一层才是真的 `APIRoute`。按类型分派：
    "是不是路由"用 `APIRoute` 判（那是公开类），"是不是包装"用 `original_router` 判。
    """
    seen: list[str] = []

    def search(container: Any) -> Any:
        for candidate in getattr(container, "routes", ()):
            wrapper = getattr(candidate, "original_router", None)
            if wrapper is not None:
                found = search(wrapper)
                if found is not None:
                    return found
                continue
            if not isinstance(candidate, APIRoute):
                continue
            seen.append(f"{_full_path(candidate)}[{','.join(sorted(candidate.methods))}]")
            if _full_path(candidate) == path and method in candidate.methods:
                return candidate
        return None

    for top in app.routes:
        if getattr(top, "original_router", None) is not None:
            found = search(top.original_router)
            if found is not None:
                return found
    raise AssertionError(
        f"在已经装配好的 app 上找不到 {method} {path}；实际探到：{sorted(set(seen))}"
    )


def test_declared_success_response_matches_the_route(app: FastAPI) -> None:
    """**R31 判据**：契约该 path 声明的成功码 == 路由对象实际声明的 `status_code`。

    本轮修复轮 1 的起因正是缺了这条判据：`/aicore/ocr` 的契约成功码写着 `'200'`、
    而实现从 Task 4.5 起就回 `202`（控制者裁定），两个任务没人发现——因为既有用例
    只钉"实现回 202"这一半，**没有任何判据把契约文本与实现口径对起来**。
    这条判据是机械的：谁把契约改回 `'200'`（或把实现的 `status_code` 改成 200），它立刻红。

    `status_code` 断言 `type(...) is int`：路由对象上它也可能是 `None`（表示"按各响应各自声明"）
    或 `Response` 实例——那两种形态下本判据**没有可比的整数**，必须显式失败而不是被 `int()`
    悄悄转换（例如把 `None` 变成 0）后给出一个误导的红因。
    """
    declared = _success_code_from_contract(OCR_PATH, OCR_METHOD)
    route = _app_route(app, OCR_PATH, OCR_METHOD)

    status_code = route.status_code
    assert type(status_code) is int, (
        f"{OCR_METHOD} {OCR_PATH} 路由的 status_code 应为整数，"
        f"实际 {status_code!r}（{type(status_code).__name__}）——"
        f"契约声明的是 {declared}，两者无法比对"
    )
    assert status_code == declared, (
        f"{OCR_METHOD} {OCR_PATH} 的成功码漂移了：契约声明 {declared}、"
        f"路由实际 {status_code}（{_full_path(route)}）——"
        f"契约与实现必须逐字一致（R31：以实现的 202 为准，契约已同步）"
    )


def test_success_code_judge_finds_that_one_real_route(app: FastAPI) -> None:
    """接线自证：路由解析器**真的按路径挑出了那一条**，而不是"随便挑一条 / 永远抛"。

    三条一起看：① 阳性——真路由找得到且路径正是 `/aicore/ocr`；② 阴性对照——不存在的路径
    MUST 抛（证明解析器不是"给什么都返回第一个路由"）；③ 方法维度——比契约多设一个方法仍
    找得到（说明方法匹配没写死成"只认某一个"）。
    `_full_path` 的拼接也在这条上被验到（找到的路由完整路径必须逐字等于契约键）。
    """
    found = _app_route(app, OCR_PATH, OCR_METHOD)
    assert _full_path(found) == OCR_PATH
    with pytest.raises(AssertionError, match="找不到"):
        _app_route(app, "/aicore/not-a-real-path", OCR_METHOD)
    assert _app_route(app, OCR_PATH, "POST") is found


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
