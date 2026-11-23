"""`POST /aicore/habit/summarize` 的**契约比对**用例（`tasks.md` 1.5）。

## 契约是唯一可手改源，期望值一律现读 YAML（R6）

本文件**不抄实现常量当契约**：每个期望值都从 `services/aicore/docs/openapi.yaml` 的
`x-external-interfaces.endpoints` 里那条 `POST /aicore/habit/summarize` **现读**
（`yaml.safe_load`），再与实现（pydantic 模型 / 枚举 / 真实响应）逐字段比对。唯一写死在
测试里的是**规格本身**给出的定档值（十类因素码 R3、六类习惯类型、`hab_` / `fac_` 前缀），
它们来自 spec / 父 agent 裁定，不是从实现抄来的——三个来源（契约 / 规格 / 实现）必须同时
一致，才能说明"没有漂移"。

## 逐字段覆盖（`tasks.md` 1.5 点名的六项）

| 字段 | 判据 |
|---|---|
| `habitId` | 契约 `type: string` + 描述里的 `hab_` 前缀 == 真实响应前缀；形态过 `core/idgen.py` |
| `factorId` | 同上（`fac_`） |
| `factorCode` | 契约 `enum` 十值 == `FactorCode` 成员 == `engine.FACTOR_CODES` == R3 的十值字面量 |
| `confidence` | 契约 `number` + `minimum`/`maximum` == 模型的 `ge`/`le`；真实响应落在区间内 |
| `sampleCount` | 契约 `integer` == 模型注解 `int`；真实响应是整数 |
| `evidence` | 契约 `required`/`properties` == 证据模型字段（无内部 `subject`）；真实响应键 ⊆ 契约 |

另含请求侧（`accountId` / `periodStart` / `periodEnd` / `behaviorDailyAgg` 与条目字段、
`priceBand` 枚举）与三段自证：解析器确实读到了那一段（防空解析的假绿）、
字段比对判据有判别力（缺一个 / 多一个必红）、枚举比对有判别力（多一个值必红）。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Any, get_args

import pytest
import yaml
from fastapi.testclient import TestClient

from aicore.api.habit import (
    INTERNAL_TOKEN_HEADER,
    BehaviorDailyAggInput,
    FactorCode,
    FactorEvidenceItem,
    FactorItem,
    HabitEvidenceItem,
    HabitItem,
    HabitSummarizeRequest,
    HabitSummaryResult,
    HabitType,
    PriceBand,
    SampleSource,
)
from aicore.core.idgen import validate_id
from aicore.service.habit import FACTOR_CODES

PROJECT_ROOT = Path(__file__).resolve().parents[2]
#: **接口契约的唯一可手改源**。
OPENAPI = PROJECT_ROOT / "docs" / "openapi.yaml"
PATH = "/aicore/habit/summarize"
METHOD = "POST"

TOKEN = "test_internal_token"
ACCOUNT = "acc_habit_contract_001"
PERIOD_END = date(2026, 9, 16)
PERIOD_START = PERIOD_END - timedelta(days=89)

#: 规格定档的十类因素码（R3 / spec「因素码唯一口径」）——**不是**从实现抄的。
SPEC_FACTOR_CODES = {
    "PRICE",
    "CREDIT",
    "TRACE",
    "REVIEW",
    "DELIVERY",
    "BRAND",
    "PROMO",
    "SPEC",
    "FRESHNESS",
    "CERT",
}

#: 契约 `habitType` 的六值（openapi 定档；本期只产出 `CATEGORY_PREF`，父 agent 裁定 P-29）。
SPEC_HABIT_TYPES = {
    "CATEGORY_PREF",
    "PRICE_BAND",
    "TIME_WINDOW",
    "FREQUENCY",
    "SUPPLIER_TRUST",
    "CHANNEL",
}


# ---------------------------------------------------------------------------
# 现读契约
# ---------------------------------------------------------------------------
def _document() -> dict[str, Any]:
    """现读契约文件（缺文件 / 坏 YAML 立即抛，MUST NOT 静默返回空段）。"""
    loaded = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    assert isinstance(loaded, dict), f"{OPENAPI} 解析结果不是映射：{type(loaded).__name__}"
    return loaded


def _habit_endpoint(document: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """取 `x-external-interfaces.endpoints` 里的 `POST /aicore/habit/summarize` 那一条。

    接口**不在** `paths` 里（契约逐字「服务端间接口（内部调用），前端勿调，不在上方 paths 中」），
    故只认 `x-external-interfaces` 这一段；找不到即显式失败（MUST NOT 退化成"没得比对所以绿"）。
    """
    source = _document() if document is None else document
    endpoints = source["x-external-interfaces"]["endpoints"]
    matches = [
        endpoint
        for endpoint in endpoints
        if endpoint.get("path") == PATH and str(endpoint.get("method", "")).upper() == METHOD
    ]
    assert len(matches) == 1, f"契约里 {METHOD} {PATH} 应恰好 1 条，实际 {len(matches)} 条"
    return matches[0]


def _request_schema() -> dict[str, Any]:
    """请求体 schema（`requestBody.content.application/json.schema`）。"""
    return _habit_endpoint()["requestBody"]["content"]["application/json"]["schema"]


def _response_data_schema() -> dict[str, Any]:
    """成功响应 `data` 段的 schema（`allOf` 里带 `data` 属性的那一支）。"""
    schema = _habit_endpoint()["responses"]["200"]["content"]["application/json"]["schema"]
    for branch in schema["allOf"]:
        data = branch.get("properties", {}).get("data")
        if isinstance(data, dict):
            return data
    raise AssertionError(f"契约 200 响应的 allOf 里没有 data 段：{schema}")


def _data_property(name: str) -> dict[str, Any]:
    """`data.<name>` 的 schema。"""
    return _response_data_schema()["properties"][name]


def _items_of(name: str) -> dict[str, Any]:
    """`data.<name>[]` 的条目 schema。"""
    return _data_property(name)["items"]


def _evidence_schema(parent: str) -> dict[str, Any]:
    """`data.<parent>[]` 条目里 `evidence[]` 的条目 schema。"""
    return _items_of(parent)["properties"]["evidence"]["items"]


#: 平台公共响应（`$ref: ../../_common/openapi.yaml#/components/responses/...` 的落点）。
PLATFORM_OPENAPI = PROJECT_ROOT.parent / "_common" / "openapi.yaml"


def _declared_example_code(response: Mapping[str, Any]) -> int:
    """取某档响应示例里的 `code`（`$ref` 时从平台公共契约现解）。"""
    target: Any = response
    ref = response.get("$ref")
    if ref is not None:
        assert ref.startswith("../../_common/openapi.yaml#/"), f"未知的 $ref：{ref!r}"
        node: Any = yaml.safe_load(PLATFORM_OPENAPI.read_text(encoding="utf-8"))
        for key in ref.split("#/", 1)[1].split("/"):
            node = node[key]
        target = node
    return int(target["content"]["application/json"]["example"]["code"])


# ---------------------------------------------------------------------------
# 判据本体（真用例与自证共用同一份表达式）
# ---------------------------------------------------------------------------
def _assert_fields_match(
    model_fields: Iterable[str],
    declared: Mapping[str, Any],
    what: str,
    *,
    optional_omitted: frozenset[str] = frozenset(),
) -> None:
    """**字段比对判据本体**：模型字段、契约 `properties`、契约 `required` 三者对齐。

    三条同时成立才算对齐：

    - **多**：模型出现的字段必须是契约声明过的（否则前端收到"文档里没有"的键）；
    - **缺**：契约 `required` 的字段必须在模型里（否则必填判定形同不存在）；
    - **可选遗漏**：契约声明但本实现**刻意不输出**的可选字段，必须恰好是 `optional_omitted`
      —— 这样"少了一个字段"不会被静默放过：要么它被实现，要么它被显式列进这份白名单。

    抽成函数是为了让自证喂给**与真用例逐字相同**的表达式（否则自证验的是另一份代码）。
    """
    declared_props = set(declared["properties"])
    actual = set(model_fields)
    assert actual <= declared_props, (
        f"{what} 出现了契约未声明的字段：{sorted(actual - declared_props)}"
    )
    required = set(declared["required"])
    assert required <= actual, f"{what} 缺少契约必填字段：{sorted(required - actual)}"
    assert declared_props - actual == set(optional_omitted), (
        f"{what} 未输出的契约字段是 {sorted(declared_props - actual)}，"
        f"期望恰好 {sorted(optional_omitted)}"
    )


def _assert_enum_matches(actual: Iterable[str], declared: Mapping[str, Any], what: str) -> None:
    """**枚举比对判据本体**：取值域逐值相等（多一个 / 少一个都红）。"""
    values = declared["enum"]
    assert isinstance(values, list) and values, f"契约枚举不是非空列表：{values!r}"
    actual_set, declared_set = set(actual), {str(value) for value in values}
    assert actual_set == declared_set, (
        f"{what} 与契约不一致：实现多出 {sorted(actual_set - declared_set)}，"
        f"实现缺少 {sorted(declared_set - actual_set)}"
    )


def _allows(annotation: Any, expected: type) -> bool:
    """注解是否允许 `expected`（支持 `X | None` 这种联合）。"""
    return annotation is expected or expected in get_args(annotation)


def _bounds(field: Any) -> tuple[Any, Any]:
    """取 pydantic 字段上的 `ge` / `le` 约束（没有即 `None`）。"""
    ge = next((getattr(item, "ge", None) for item in field.metadata if hasattr(item, "ge")), None)
    le = next((getattr(item, "le", None) for item in field.metadata if hasattr(item, "le")), None)
    return ge, le


def _model_field_names(model: type) -> set[str]:
    return set(model.model_fields)


# ---------------------------------------------------------------------------
# 1. 请求侧：字段集合 / 必填 / 条目字段与枚举
# ---------------------------------------------------------------------------
def test_request_fields_match_the_contract_exactly() -> None:
    """`HabitSummarizeRequest` 的字段集合 == 契约请求体 `properties`，且必填项齐全。"""
    declared = _request_schema()
    _assert_fields_match(HabitSummarizeRequest.model_fields, declared, "请求体字段")
    assert set(declared["required"]) == {
        "accountId",
        "periodStart",
        "periodEnd",
        "behaviorDailyAgg",
    }, f"契约请求体的必填项变了：{sorted(declared['required'])}"


def test_request_item_fields_and_price_band_match_the_contract() -> None:
    """`behaviorDailyAgg[]` 条目的字段集合 / 必填 / `priceBand` 枚举与契约一致。"""
    declared = _request_schema()["properties"]["behaviorDailyAgg"]["items"]
    _assert_fields_match(BehaviorDailyAggInput.model_fields, declared, "behaviorDailyAgg 条目")
    assert set(declared["required"]) == {"statDate", "eventType", "eventCount"}
    _assert_enum_matches(
        (member.value for member in PriceBand),
        declared["properties"]["priceBand"],
        "priceBand 枚举",
    )


def test_sample_source_enum_matches_the_contract_and_the_engine() -> None:
    """`sampleSource` 三方一致：契约枚举 / 请求模型 `Literal` / engine 的合法取值集合。"""
    from aicore.service.habit import SAMPLE_SOURCES

    declared = _request_schema()["properties"]["sampleSource"]
    contract = {str(value) for value in declared["enum"]}
    model = {str(value) for value in get_args(SampleSource)}
    assert contract == model == set(SAMPLE_SOURCES), (
        f"sampleSource 三方不一致：契约 {sorted(contract)} / 模型 {sorted(model)} / "
        f"engine {sorted(SAMPLE_SOURCES)}"
    )


# ---------------------------------------------------------------------------
# 2. 响应侧：data / habits / factors / evidence 字段
# ---------------------------------------------------------------------------
def test_response_data_fields_match_the_contract() -> None:
    """`HabitSummaryResult` 的字段集合 == 契约 `data.properties`（一个不多一个不少）。"""
    declared = _response_data_schema()
    _assert_fields_match(HabitSummaryResult.model_fields, declared, "响应的 data 段")
    assert set(declared["required"]) == {
        "accountId",
        "habits",
        "factors",
        "sampleSource",
        "computedAt",
    }


def test_habit_item_fields_match_the_contract() -> None:
    """`habits[]` 条目的字段：必填六项齐全，唯一刻意不输出的可选字段是 `topicLabel`。

    契约的 `topicLabel`（中文品类名）在引擎侧没有数据来源（只产出 `topicKey`），
    凭空造一个属于改契约；故它被显式列进白名单，而不是被"少了一个字段"静默放过。
    """
    declared = _items_of("habits")
    _assert_fields_match(
        HabitItem.model_fields,
        declared,
        "habits 条目",
        optional_omitted=frozenset({"topicLabel"}),
    )
    assert set(declared["required"]) == {
        "habitId",
        "habitType",
        "topicKey",
        "weight",
        "confidence",
        "sampleCount",
    }
    _assert_enum_matches(
        (member.value for member in HabitType),
        declared["properties"]["habitType"],
        "habitType 枚举",
    )


def test_factor_item_fields_match_the_contract() -> None:
    """`factors[]` 条目的字段：必填五项齐全，`evidence` 也在契约声明内。"""
    declared = _items_of("factors")
    _assert_fields_match(FactorItem.model_fields, declared, "factors 条目")
    assert set(declared["required"]) == {
        "factorId",
        "factorCode",
        "weight",
        "confidence",
        "sampleCount",
    }


# ---------------------------------------------------------------------------
# 3. 六项点名字段：habitId / factorId / factorCode / confidence / sampleCount / evidence
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("parent", "field", "expected_prefix"),
    [("habits", "habitId", "hab_"), ("factors", "factorId", "fac_")],
    ids=["habitId", "factorId"],
)
def test_business_id_prefix_matches_the_contract(
    parent: str, field: str, expected_prefix: str
) -> None:
    """`habitId` / `fac_` 前缀：契约的 `example` 与描述里的前缀 == 规格裁定 == 模型类型 `str`。"""
    declared = _data_property(parent)["items"]["properties"][field]
    example_prefix = f"{declared['example'].split('_')[0]}_"
    assert example_prefix == expected_prefix, (
        f"契约里 {field} 的示例前缀是 {example_prefix!r}，规格裁定是 {expected_prefix!r}"
    )
    assert expected_prefix in declared["description"], (
        f"契约对 {field} 的描述里没写前缀 {expected_prefix!r}：{declared['description']!r}"
    )
    assert declared["type"] == "string"
    model = HabitItem if parent == "habits" else FactorItem
    assert _allows(model.model_fields[field].annotation, str), (
        f"实现里 {field} 的注解不是 str：{model.model_fields[field].annotation!r}"
    )


def test_factor_code_enum_is_the_ten_from_contract_spec_and_engine() -> None:
    """`factorCode` **三方一致**：契约十值 / `FactorCode` / engine `FACTOR_CODES` / R3 字面量。"""
    declared = _items_of("factors")["properties"]["factorCode"]
    _assert_enum_matches(
        (member.value for member in FactorCode), declared, "factorCode 枚举"
    )
    _assert_enum_matches(FACTOR_CODES, declared, "engine 的因素码")
    _assert_enum_matches(SPEC_FACTOR_CODES, declared, "规格定档的十类因素码")


@pytest.mark.parametrize("parent", ["habits", "factors"])
@pytest.mark.parametrize("field", ["weight", "confidence"])
def test_weight_and_confidence_bounds_match_the_contract(parent: str, field: str) -> None:
    """`weight` / `confidence`：契约 `number` + `minimum`/`maximum` == 模型的 `ge`/`le`。"""
    declared = _data_property(parent)["items"]["properties"][field]
    assert declared["type"] == "number"
    model = HabitItem if parent == "habits" else FactorItem
    field_info = model.model_fields[field]
    assert _allows(field_info.annotation, float), f"{parent}.{field} 的注解不是 float"
    ge, le = _bounds(field_info)
    assert ge == declared["minimum"], (
        f"{parent}.{field} 的 ge={ge} 与契约 {declared['minimum']} 不符"
    )
    assert le == declared["maximum"], (
        f"{parent}.{field} 的 le={le} 与契约 {declared['maximum']} 不符"
    )


@pytest.mark.parametrize("parent", ["habits", "factors"])
def test_sample_count_is_an_integer_per_the_contract(parent: str) -> None:
    """`sampleCount`：契约 `integer`（`format: int32`）== 模型注解 `int`。"""
    declared = _data_property(parent)["items"]["properties"]["sampleCount"]
    assert declared["type"] == "integer"
    model = HabitItem if parent == "habits" else FactorItem
    assert _allows(model.model_fields["sampleCount"].annotation, int), (
        f"{parent}.sampleCount 的注解不是 int：{model.model_fields['sampleCount'].annotation!r}"
    )


@pytest.mark.parametrize(
    ("parent", "model"),
    [("habits", HabitEvidenceItem), ("factors", FactorEvidenceItem)],
    ids=["habits-evidence", "factors-evidence"],
)
def test_evidence_item_fields_match_the_contract(parent: str, model: type) -> None:
    """`evidence[]` 条目：**逐侧**比对契约声明的键（不含内部字段 `subject`）。

    契约两侧声明**不同**：习惯侧是 `summary` + `occurredAt`，因素侧**只有** `summary`。
    故实现也用两个模型，各自一个不多一个不少。多输出一个未声明的键（例如把 `occurredAt`
    也发给因素侧、或把内部 `subject` 发出去）都会让这条红。
    """
    declared = _evidence_schema(parent)
    _assert_fields_match(model.model_fields, declared, f"{parent} 的 evidence 条目")
    assert set(declared["required"]) == {"summary"}
    assert set(model.model_fields) == set(declared["properties"])
    assert "subject" not in model.model_fields, (
        "证据里出现了契约未声明的内部字段 `subject`：消费方无从依赖未声明的键"
    )
    assert declared["properties"]["summary"]["type"] == "string"
    if "occurredAt" in declared["properties"]:
        assert declared["properties"]["occurredAt"]["format"] == "date-time"
        assert _allows(model.model_fields["occurredAt"].annotation, datetime), (
            "occurredAt 的注解必须是 datetime（契约 format: date-time）"
        )
    else:  # pragma: no cover - 契约若补声明了因素侧时间，这里会走到上面那条分支
        assert "occurredAt" not in model.model_fields, (
            "契约在因素侧没有声明 occurredAt，实现 MUST NOT 输出它"
        )


# ---------------------------------------------------------------------------
# 4. 真实响应 vs 契约（端到端逐字段）
# ---------------------------------------------------------------------------
def _payload() -> dict[str, Any]:
    """一份能让接口产出非空结论的请求（30 条事件 ≥ 最小样本量 20）。"""
    return {
        "accountId": ACCOUNT,
        "periodStart": PERIOD_START.isoformat(),
        "periodEnd": PERIOD_END.isoformat(),
        "behaviorDailyAgg": [
            {
                "statDate": PERIOD_END.isoformat(),
                "eventType": "VIEW",
                "eventCount": 30,
                "categoryCode": "CAT_FOOD_GRAIN",
                "factorSnapshot": {"CREDIT": 3, "PRICE": 1},
            }
        ],
    }


def _assert_response_matches_contract(data: Mapping[str, Any]) -> None:
    """**端到端判据本体**：真实响应的每个键 / 值都落在契约声明内。"""
    declared = _response_data_schema()
    assert set(data) == set(declared["properties"]), (
        f"真实响应的键 {sorted(data)} 与契约 {sorted(declared['properties'])} 不一致"
    )
    assert set(declared["required"]) <= set(data)
    assert data["accountId"] == ACCOUNT
    assert data["sampleSource"] in {str(value) for value in get_args(SampleSource)}

    habit_declared = _items_of("habits")
    factor_declared = _items_of("factors")
    assert data["habits"], "样本 30 ≥ 20，应有习惯结论"
    for habit in data["habits"]:
        assert set(habit) == set(habit_declared["properties"]) - {"topicLabel"}
        assert set(habit_declared["required"]) <= set(habit)
        assert habit["habitId"].startswith("hab_")
        assert validate_id(habit["habitId"], "habit")
        assert habit["habitType"] in {member.value for member in HabitType}
        assert 0 <= habit["weight"] <= 1
        assert 0 <= habit["confidence"] <= 1
        assert isinstance(habit["sampleCount"], int)
        _assert_evidence_items(habit["evidence"], habit_declared)
    assert any(habit["evidence"] for habit in data["habits"]), (
        "样本充足时习惯结论应带证据（否则证据链路形同不存在）"
    )

    assert len(data["factors"]) == len(SPEC_FACTOR_CODES)
    for factor in data["factors"]:
        assert set(factor) == set(factor_declared["properties"])
        assert factor["factorId"].startswith("fac_")
        assert validate_id(factor["factorId"], "factor")
        assert factor["factorCode"] in SPEC_FACTOR_CODES
        assert 0 <= factor["weight"] <= 1
        assert 0 <= factor["confidence"] <= 1
        assert isinstance(factor["sampleCount"], int)
        _assert_evidence_items(factor["evidence"], factor_declared)
    assert any(factor["evidence"] for factor in data["factors"]), (
        "有快照证据的因素（CREDIT / PRICE）应带证据"
    )


def _assert_evidence_items(evidence: Any, parent_declared: Mapping[str, Any]) -> None:
    """真实证据条目：键 ⊆ 契约声明、`summary` 必填非空、有 `occurredAt` 时必须是 date-time。

    证据**条数可以为零**：没有快照证据的因素码（例如本次没出现的 `BRAND`）不硬凑证据；
    有证据时上限是 3 条（`tasks.md` 1.3）。
    """
    declared = parent_declared["properties"]["evidence"]["items"]
    assert isinstance(evidence, list), f"证据应为数组，实际 {type(evidence).__name__}"
    assert len(evidence) <= 3, f"证据条数 {len(evidence)} 超过 3 条上限"
    for item in evidence:
        assert set(item) <= set(declared["properties"]), (
            f"证据条目出现契约未声明的键：{sorted(set(item) - set(declared['properties']))}"
        )
        assert set(declared["required"]) <= set(item)
        assert isinstance(item["summary"], str) and item["summary"]
        if "occurredAt" in item:
            assert "occurredAt" in declared["properties"], (
                "契约在本侧没有声明 occurredAt，实现 MUST NOT 输出它"
            )
            occurred_at = datetime.fromisoformat(item["occurredAt"].replace("Z", "+00:00"))
            assert occurred_at.tzinfo == UTC


def test_real_response_matches_the_contract(api_client: TestClient) -> None:
    """发一次真请求：响应体逐字段落在契约内（这是一条**运行期**的漂移判据）。"""
    response = api_client.post(
        PATH, json=_payload(), headers={INTERNAL_TOKEN_HEADER: TOKEN}
    )
    assert response.status_code == 200, response.text[:300]
    body = response.json()
    assert body["code"] == 0
    _assert_response_matches_contract(body["data"])


# ---------------------------------------------------------------------------
# 5. 三段自证：解析器真的读到了、字段判据有判别力、枚举判据有判别力
# ---------------------------------------------------------------------------
def test_the_parser_really_reads_the_habit_section() -> None:
    """**接线自证**：证明现读的不是半个文档，且读到的正是 habit 那一条。

    没有这一条，`_habit_endpoint` 若返回一个空壳，"空集合 == 空集合"会让上面每条判据一起绿。
    这里的定档值来自**契约文本本身**（`hab_` / `fac_` / 十码里的两个 / habit 的描述关键词），
    不是从实现读来的。
    """
    endpoint = _habit_endpoint()
    assert endpoint["tags"] == ["habit"]
    assert "无状态" in endpoint["description"]
    assert "hab_" in endpoint["description"] and "fac_" in endpoint["description"]
    assert _response_data_schema()["required"], "data 段的 required 是空的，解析有问题"
    assert _items_of("factors")["properties"]["factorCode"]["enum"][0] == "PRICE"
    raw = OPENAPI.read_text(encoding="utf-8")
    assert f"path: {PATH}" in raw, f"契约文件里检索不到 `path: {PATH}`"


def test_field_comparison_discriminates() -> None:
    """**判别力自证**：模型少一个必填 / 多一个未声明字段 ⇒ 上面那条判据必须红。

    先看阳性对照（真实模型 vs 现读契约）证明判据不是恒红，再喂两个变异体。
    """
    declared = _items_of("factors")
    _assert_fields_match(FactorItem.model_fields, declared, "阳性对照")

    without_one = _model_field_names(FactorItem) - {"confidence"}
    with pytest.raises(AssertionError, match="缺少契约必填字段"):
        _assert_fields_match(without_one, declared, "缺 confidence 的模型")

    with_extra = _model_field_names(FactorItem) | {"personalityLabel"}
    with pytest.raises(AssertionError, match="契约未声明"):
        _assert_fields_match(with_extra, declared, "多一个字段的模型")

    with_omitted = _model_field_names(HabitEvidenceItem) | {"subject"}
    with pytest.raises(AssertionError, match="契约未声明"):
        _assert_fields_match(
            with_omitted, _evidence_schema("habits"), "多一个 subject 的证据模型"
        )


def test_enum_comparison_discriminates() -> None:
    """**判别力自证**：契约枚举多一个值 / 实现少一个值 ⇒ 枚举判据必须红。"""
    declared = _items_of("factors")["properties"]["factorCode"]
    _assert_enum_matches(FACTOR_CODES, declared, "阳性对照")

    mutated = {"enum": [*declared["enum"], "TIMELINESS"]}
    with pytest.raises(AssertionError, match="TIMELINESS"):
        _assert_enum_matches(FACTOR_CODES, mutated, "被加了一个值的契约")

    with pytest.raises(AssertionError, match="实现缺少"):
        _assert_enum_matches(set(FACTOR_CODES) - {"CERT"}, declared, "少了 CERT 的实现")


def test_response_shape_comparison_discriminates() -> None:
    """**判别力自证**：真实响应多一个键 / 少一个必填键 ⇒ 端到端判据必红。"""
    declared = _response_data_schema()["properties"]
    base = {
        "accountId": ACCOUNT,
        "habits": [],
        "factors": [],
        "sampleSource": "BEHAVIOR",
        "computedAt": "2026-09-16T02:00:00Z",
        "isEmpty": True,
        "windowDays": 90,
        "modelMeta": {},
    }
    assert set(base) == set(declared)
    with pytest.raises(AssertionError, match="不一致"):
        _assert_response_matches_contract({**base, "extra": 1})
    missing = dict(base)
    missing.pop("factors")
    with pytest.raises(AssertionError, match="不一致"):
        _assert_response_matches_contract(missing)


def test_the_error_codes_declared_for_the_habit_endpoint_are_known_to_the_service() -> None:
    """契约声明的错误码必须是本服务**真实可发出**的业务码（`core/errors.py` 的码集）。

    这条把"契约写了 401/403/429/504/500"与"实现真的会这样回"连起来：契约里出现一个服务
    发不出的码（拼错 / 平台未登记）时立刻红。示例码从契约现读，其中 `401/403/429` 是
    `$ref` 到平台公共响应（`services/_common/openapi.yaml`），故按 `$ref` 现解。
    `403` 本期没有触发路径（越权账号由 PROFILE 侧判定，AICORE 侧只有内部 Token 校验），
    如实保留在契约里但不伪造实现。
    """
    from aicore.core.errors import (
        DEPENDENCY_TIMEOUT_CODE,
        FORBIDDEN_CODE,
        INTERNAL_ERROR_CODE,
        RATE_LIMITED_CODE,
        UNAUTHORIZED_CODE,
    )

    responses = _habit_endpoint()["responses"]
    assert {"200", "401", "403", "429", "504", "500"} <= set(responses), sorted(responses)
    assert _declared_example_code(responses["401"]) == UNAUTHORIZED_CODE == 2001
    assert _declared_example_code(responses["403"]) == FORBIDDEN_CODE == 2002
    assert _declared_example_code(responses["429"]) == RATE_LIMITED_CODE == 2004
    assert _declared_example_code(responses["504"]) == DEPENDENCY_TIMEOUT_CODE == 5002
    assert _declared_example_code(responses["500"]) == INTERNAL_ERROR_CODE == 5000


def test_computed_at_is_a_utc_date_time(api_client: TestClient) -> None:
    """`computedAt` 按契约 `format: date-time` 输出（UTC、`Z` 结尾），可被解析。"""
    response = api_client.post(PATH, json=_payload(), headers={INTERNAL_TOKEN_HEADER: TOKEN})
    computed_at = response.json()["data"]["computedAt"]
    assert isinstance(computed_at, str) and computed_at.endswith("Z"), computed_at
    moment = datetime.fromisoformat(computed_at.replace("Z", "+00:00"))
    assert moment.tzinfo == UTC
