"""`POST /aicore/habit/summarize` 的行为用例（`tasks.md` 1.4）。

## 本文件钉的是什么

1. **统一信封 + 内部 Token**：成功 `code=0`，缺 / 错 Token 一律 `401` + `2001`；
2. **`hab_` / `fac_` 业务号**：由 AICORE 生成、总长 32（`er.md` §5.4 的 `varchar(32)`）、
   每次调用重新发号（`design.md` D4：PROFILE 原样落库、不重新发号）；
3. **入参校验不 500**：缺字段 / 类型错 / 窗口非法 / 账户 id 为空各有对应的平台业务码；
4. **样本不足回空数组**（契约 `isEmpty` 逐字「true → habits/factors 为空数组，不硬凑」），
   达到最小样本量 20 后置信度才封顶；
5. **只算不存（R1）**：一次真请求期间**一条 SQL 都没有**（SQL 记录器 + 正例自证），
   且本模块的依赖树里没有任何数据库依赖、源码里没有任何持久化 import；
6. **衰减来自 `service/habit`、接口不重算（R4）**：用两个已知日期的品类反推
   `0.5 ** (days_ago / 30)`，断言接口返回的权重与 `decay.decay_weight` 逐值一致。

## 夹具口径

`api_client`（`tests/conftest.py`）= 真组合根 + sqlite 沙盒；`sandbox_engine` 是同一个沙盒引擎
——SQL 记录器挂在它上面，故「请求期间零语句」这条判据读的就是**这个服务的真实数据库口径**。
时钟用 `app.dependency_overrides[get_now]` 注入固定时刻（`computedAt` 因而可断言）。
"""

from __future__ import annotations

import ast
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Annotated, Any

import pytest
from fastapi import Depends, FastAPI
from fastapi.routing import APIRoute
from fastapi.testclient import TestClient
from sqlalchemy import event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from aicore.api.deps import get_engine_factory, get_now
from aicore.api.habit import (
    INTERNAL_TOKEN_HEADER,
    MAX_WINDOW_DAYS,
    HabitType,
)
from aicore.core.idgen import MAX_ID_LENGTH, validate_id
from aicore.service.habit import FACTOR_CODES, decay_weight

PROJECT_ROOT = Path(__file__).resolve().parents[2]
#: 被收口的接口（契约 `x-external-interfaces` 的 path 逐字）。
PATH = "/aicore/habit/summarize"
#: `tests/conftest.py` 注入的内部 Token（`AICORE_INTERNAL_TOKEN`）。
TOKEN = "test_internal_token"
ACCOUNT = "acc_habit_api_001"
#: 统计窗口：含首尾 90 天（`periodEnd - 89 天` 到 `periodEnd`）。
PERIOD_END = date(2026, 9, 16)
PERIOD_START = PERIOD_END - timedelta(days=89)
#: 固定 `computedAt`（注入时钟），让"回执里的计算时刻"可断言。
NOW = datetime(2026, 9, 16, 2, 0, tzinfo=UTC)

#: 十类因素码的**字面量**（R3 定档；不进实现常量，避免"自证循环"）。
TEN_FACTOR_CODES = {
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


class _Clock:
    """可注入时钟（`api/deps.py::get_now` 的替身）：`computedAt` 由它现取。"""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock(api_client: TestClient) -> _Clock:
    holder = _Clock(NOW)
    api_client.app.dependency_overrides[get_now] = holder
    return holder


def _agg(
    stat_date: date,
    event_count: int,
    *,
    category: str | None = "CAT_FOOD_GRAIN",
    event_type: str = "VIEW",
    factor: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """造一条行为日聚合法入参（缺省带品类与 VIEW 类型）。"""
    item: dict[str, Any] = {
        "statDate": stat_date.isoformat(),
        "eventType": event_type,
        "eventCount": event_count,
    }
    if category is not None:
        item["categoryCode"] = category
    if factor is not None:
        item["factorSnapshot"] = factor
    return item


def _payload(**overrides: Any) -> dict[str, Any]:
    """缺省请求体：一个 30 条事件、带两类因素快照的账户。"""
    base: dict[str, Any] = {
        "accountId": ACCOUNT,
        "periodStart": PERIOD_START.isoformat(),
        "periodEnd": PERIOD_END.isoformat(),
        "behaviorDailyAgg": [
            _agg(PERIOD_END, 30, factor={"CREDIT": 3, "PRICE": 1, "TRACE": 0}),
        ],
    }
    base.update(overrides)
    return base


def _post(
    client: TestClient,
    payload: dict[str, Any] | None = None,
    *,
    token: str | None = TOKEN,
) -> Any:
    """发一次真请求；`token=None` 即"不带头"，`token` 给了别的值即"带错了"。"""
    headers = {} if token is None else {INTERNAL_TOKEN_HEADER: token}
    return client.post(PATH, json=_payload() if payload is None else payload, headers=headers)


def _data(client: TestClient, payload: dict[str, Any] | None = None) -> dict[str, Any]:
    """发一次成功请求并返回信封里的 `data` 段（失败即当场断言失败）。"""
    response = _post(client, payload)
    assert response.status_code == 200, (
        f"期望 200，实际 {response.status_code}：{response.text[:300]}"
    )
    body = response.json()
    assert body["code"] == 0, f"成功信封的 code 应为 0，实际 {body['code']}"
    data: dict[str, Any] = body["data"]
    return data


# ---------------------------------------------------------------------------
# 1. 成功路径：统一信封 + 契约字段
# ---------------------------------------------------------------------------
def test_summarize_returns_the_platform_envelope_with_habits_and_factors(
    api_client: TestClient, clock: _Clock
) -> None:
    """成功一次：平台信封四必填 + `data` 段的习惯 / 因素 / 回执字段。"""
    response = _post(api_client)
    assert response.status_code == 200
    body = response.json()
    assert body["code"] == 0
    assert body["traceId"]
    assert body["timestamp"].endswith("Z")
    assert body["data"]["accountId"] == ACCOUNT
    assert body["data"]["sampleSource"] == "BEHAVIOR"  # M1 无交易数据 → 如实标 BEHAVIOR
    assert body["data"]["isEmpty"] is False
    assert body["data"]["windowDays"] == 90
    assert body["data"]["computedAt"] == "2026-09-16T02:00:00Z"
    # 30 条事件、单一品类 ⇒ 一条 CATEGORY_PREF 结论（本期只算这一类，见子 agent 裁定 P-29）
    assert [habit["habitType"] for habit in body["data"]["habits"]] == ["CATEGORY_PREF"]
    assert len(body["data"]["factors"]) == len(FACTOR_CODES) == 10


def test_factor_codes_are_the_exact_ten_and_weights_are_normalized(
    api_client: TestClient, clock: _Clock
) -> None:
    """十类因素码一个不多一个不少，且权重归一（分母来自 engine，接口不重算）。

    权重之和是"归一"这条口径的可判定形式；`CREDIT` 快照 3、`PRICE` 快照 1 ⇒ 0.75 / 0.25。
    第三个未知码 `TIMELINESS`（不在码表内）MUST 被忽略、不报错（spec「未识别码只进理由不计分」）。
    """
    data = _data(
        api_client,
        _payload(
            behaviorDailyAgg=[
                _agg(PERIOD_END, 30, factor={"CREDIT": 3, "PRICE": 1, "TIMELINESS": 99})
            ]
        ),
    )
    weights = {factor["factorCode"]: factor["weight"] for factor in data["factors"]}
    assert set(weights) == TEN_FACTOR_CODES == set(FACTOR_CODES)
    assert sum(weights.values()) == pytest.approx(1.0)
    assert weights["CREDIT"] == pytest.approx(0.75)
    assert weights["PRICE"] == pytest.approx(0.25)
    # 没有快照证据的码权重为 0、置信度 0（不硬凑证据）
    assert weights["BRAND"] == 0.0
    brand = {factor["confidence"] for factor in data["factors"] if factor["factorCode"] == "BRAND"}
    assert brand == {0.0}


def test_habit_and_factor_ids_are_aicore_business_numbers(
    api_client: TestClient, clock: _Clock
) -> None:
    """`habitId` / `factorId` 由 AICORE 发号：`hab_` / `fac_` 前缀、总长 32、形态合法且互不重复。

    `validate_id` 是 `core/idgen.py` 的既有判据（前缀 + 小写 hex + 总长 32），
    故这条同时守住「不按 PROFILE 的雪花重新发号」这条跨语言边界（`design.md` D4）。
    """
    data = _data(
        api_client,
        _payload(
            behaviorDailyAgg=[
                _agg(PERIOD_END, 20, category="CAT_A", factor={"CREDIT": 1}),
                _agg(PERIOD_END, 10, category="CAT_B", factor={"PRICE": 1}),
            ]
        ),
    )
    habit_ids = [habit["habitId"] for habit in data["habits"]]
    factor_ids = [factor["factorId"] for factor in data["factors"]]
    assert len(habit_ids) == 2
    assert all(value.startswith("hab_") for value in habit_ids)
    assert all(value.startswith("fac_") for value in factor_ids)
    assert all(validate_id(value, "habit") for value in habit_ids), habit_ids
    assert all(validate_id(value, "factor") for value in factor_ids), factor_ids
    assert all(len(value) == MAX_ID_LENGTH == 32 for value in habit_ids + factor_ids)
    assert len(set(habit_ids)) == len(habit_ids) == 2
    assert len(set(factor_ids)) == len(factor_ids) == 10


def test_recalculation_issues_new_ids_but_keeps_the_weights(
    api_client: TestClient, clock: _Clock
) -> None:
    """同一请求连发两次：业务号**重新发**（D4），权重与样本量不变（计算是确定性的）。

    「重算覆盖原行」由 PROFILE 的唯一键负责，本接口只保证「每次计算都带一份可落库的新号」。
    """
    first = _data(api_client)
    second = _data(api_client)
    assert [habit["habitId"] for habit in first["habits"]] != [
        habit["habitId"] for habit in second["habits"]
    ]
    assert [factor["factorId"] for factor in first["factors"]] != [
        factor["factorId"] for factor in second["factors"]
    ]
    assert [
        (habit["topicKey"], habit["weight"], habit["sampleCount"]) for habit in first["habits"]
    ] == [(habit["topicKey"], habit["weight"], habit["sampleCount"]) for habit in second["habits"]]


# ---------------------------------------------------------------------------
# 2. 样本不足 / 空入参（契约 isEmpty 口径）
# ---------------------------------------------------------------------------
def test_insufficient_sample_yields_no_high_confidence_conclusions(
    api_client: TestClient, clock: _Clock
) -> None:
    """19 条 < 最小样本量 20 ⇒ `isEmpty=true` + 空数组（契约「不硬凑」）。

    spec「样本不足返回低置信度」的接口级落点：**不给出任何高置信结论**——接口按契约把
    样本不足的结论投影为空数组，而"置信度按样本量折减"的曲线由 G1 的
    `service/habit/decay.confidence` 提供并有独立单测（本接口 MUST NOT 重算）。
    """
    data = _data(
        api_client, _payload(behaviorDailyAgg=[_agg(PERIOD_END, 19, factor={"CREDIT": 1})])
    )
    assert data["isEmpty"] is True
    assert data["habits"] == []
    assert data["factors"] == []


def test_reaching_the_minimum_sample_count_unlocks_full_confidence(
    api_client: TestClient, clock: _Clock
) -> None:
    """20 条 = 最小样本量 ⇒ 置信度封顶 1.0（与上一条构成 19/20 的阈值边界）。"""
    data = _data(
        api_client, _payload(behaviorDailyAgg=[_agg(PERIOD_END, 20, factor={"CREDIT": 1})])
    )
    assert data["isEmpty"] is False
    assert data["habits"][0]["confidence"] == pytest.approx(1.0)
    credit = next(factor for factor in data["factors"] if factor["factorCode"] == "CREDIT")
    assert credit["confidence"] == pytest.approx(1.0)
    assert credit["sampleCount"] == 20


def test_empty_behavior_daily_agg_returns_is_empty_not_an_error(
    api_client: TestClient, clock: _Clock
) -> None:
    """契约「`behaviorDailyAgg` 为空 → 返回 `isEmpty=true` 与空数组（不报错、不硬凑）」。"""
    data = _data(api_client, _payload(behaviorDailyAgg=[]))
    assert data["isEmpty"] is True
    assert data["habits"] == []
    assert data["factors"] == []


# ---------------------------------------------------------------------------
# 3. 证据：条数上限与契约字段
# ---------------------------------------------------------------------------
def test_evidence_is_at_most_three_items_and_only_contract_fields(
    api_client: TestClient, clock: _Clock
) -> None:
    """每条结论证据 ≤ 3 条（`tasks.md` 1.3），且只输出契约声明的 `summary` / `occurredAt`。

    契约的 evidence 条目只声明这两个键；`service/habit/evidence.py` 的 `subject` 是**内部字段**，
    MUST NOT 出现在响应里（消费方无从依赖未声明的键）。「标的」已含在 `summary` 的可读说明中。
    """
    rows = [
        _agg(date(2026, 9, day), 6, factor={"CREDIT": 1})
        for day in (10, 11, 12, 13, 14)  # 5 条候选 → 证据只留 3 条
    ]
    data = _data(api_client, _payload(behaviorDailyAgg=rows))
    assert data["habits"], "样本 30 ≥ 20，应有习惯结论"
    credit = next(factor for factor in data["factors"] if factor["factorCode"] == "CREDIT")
    for evidence in data["habits"][0]["evidence"]:
        assert set(evidence) <= {"summary", "occurredAt"}, (
            f"习惯证据条目出现契约未声明的字段：{sorted(evidence)}"
        )
        assert isinstance(evidence["summary"], str) and evidence["summary"]
        occurred_at = evidence["occurredAt"]
        assert isinstance(occurred_at, str) and occurred_at.endswith("Z")
        datetime.fromisoformat(occurred_at.replace("Z", "+00:00"))  # 必须是合法 date-time
    # 因素侧契约只声明 `summary`：多输出一个键就是越契约（`occurredAt` 只属于习惯侧）。
    for evidence in credit["evidence"]:
        assert set(evidence) == {"summary"}, f"因素证据条目应只有 summary：{sorted(evidence)}"
        assert isinstance(evidence["summary"], str) and evidence["summary"]
    assert 1 <= len(data["habits"][0]["evidence"]) <= 3
    assert 1 <= len(credit["evidence"]) <= 3


# ---------------------------------------------------------------------------
# 4. 内部 Token（401 / 2001）
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("token", "what"),
    [(None, "没有带 Token"), ("wrong_token", "Token 不对"), ("", "Token 是空串")],
    ids=["missing", "wrong", "empty"],
)
def test_internal_token_is_required(
    api_client: TestClient, clock: _Clock, token: str | None, what: str
) -> None:
    """缺 / 错 / 空 Token 一律 `401` + `2001`（契约 401「内部凭据缺失或无效」）。"""
    response = _post(api_client, token=token)
    assert response.status_code == 401, (
        f"{what} 时实际 {response.status_code}：{response.text[:200]}"
    )
    body = response.json()
    assert body["code"] == 2001
    assert body["data"] is None


# ---------------------------------------------------------------------------
# 5. 入参校验：统一信封、不得 500
# ---------------------------------------------------------------------------
def test_missing_required_field_is_1001_not_500(api_client: TestClient, clock: _Clock) -> None:
    """缺 `accountId` ⇒ 框架校验路径（422）+ `1001`（参数缺失），仍是平台信封。"""
    payload = _payload()
    payload.pop("accountId")
    response = _post(api_client, payload)
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == 1001
    assert body["data"] is None
    assert body["traceId"] and body["timestamp"].endswith("Z")


def test_blank_account_id_is_rejected_not_500(api_client: TestClient, clock: _Clock) -> None:
    """账户 id 为空串 / 纯空白 ⇒ `1xxx` 参数类业务码（不是 500）。"""
    for account in ("", "   "):
        response = _post(api_client, _payload(accountId=account))
        assert response.status_code == 422, f"accountId={account!r} 时实际 {response.status_code}"
        assert response.json()["code"] in {1002, 1003}


def test_window_start_after_end_is_400_and_1003(api_client: TestClient, clock: _Clock) -> None:
    """窗口非法（起始日晚于结束日）⇒ `400` + `1003`（本接口自己声明的业务规则）。"""
    response = _post(
        api_client,
        _payload(
            periodStart=PERIOD_END.isoformat(),
            periodEnd=(PERIOD_START).isoformat(),
        ),
    )
    assert response.status_code == 400, response.text[:300]
    assert response.json()["code"] == 1003


@pytest.mark.parametrize(
    ("overrides", "expected"),
    [
        ({"windowDays": 0}, 1003),
        ({"windowDays": MAX_WINDOW_DAYS + 1}, 1003),
        ({"minSampleCount": 0}, 1003),
        ({"sampleSource": "UNKNOWN"}, 1003),
        ({"accountId": 123}, 1002),
    ],
    ids=["window=0", "window=too-large", "min-sample=0", "bad-sample-source", "account-not-str"],
)
def test_invalid_scalars_are_rejected_with_param_codes(
    api_client: TestClient, clock: _Clock, overrides: dict[str, Any], expected: int
) -> None:
    """标量入参的越界 / 枚举 / 类型错误：一律 `422` + `1xxx`，MUST NOT 500。"""
    response = _post(api_client, _payload(**overrides))
    assert response.status_code == 422, response.text[:300]
    assert response.json()["code"] == expected


def test_bad_behavior_item_is_rejected_with_param_codes(
    api_client: TestClient, clock: _Clock
) -> None:
    """日聚合条目内的类型 / 枚举错误：`eventCount` 负数 / `priceBand` 非枚举 / 缺 `statDate`。"""
    cases: list[tuple[list[dict[str, Any]], int]] = [
        ([{"statDate": PERIOD_END.isoformat(), "eventType": "VIEW", "eventCount": -1}], 1003),
        (
            [
                {
                    "statDate": PERIOD_END.isoformat(),
                    "eventType": "VIEW",
                    "eventCount": 1,
                    "priceBand": "ULTRA",
                }
            ],
            1003,
        ),
        ([{"eventType": "VIEW", "eventCount": 1}], 1001),
    ]
    for rows, expected in cases:
        response = _post(api_client, _payload(behaviorDailyAgg=rows))
        assert response.status_code == 422, response.text[:300]
        assert response.json()["code"] == expected


# ---------------------------------------------------------------------------
# 6. 衰减 / 窗口由 `service/habit` 提供（R4：接口层不重算公式）
# ---------------------------------------------------------------------------
def test_weights_follow_the_decay_formula_from_the_habit_package(
    api_client: TestClient, clock: _Clock
) -> None:
    """两个品类各 30 条，一个在窗口末日、一个在 30 天前 ⇒ 权重 2/3 与 1/3。

    期望值**由 `decay.decay_weight(30)` 现算**（0.5），而不是把 2/3 抄成字面量：
    接口若自己写了一份衰减（例如"不衰减"或"半衰期 60 天"），这条立刻红。
    """
    older = PERIOD_END - timedelta(days=30)
    data = _data(
        api_client,
        _payload(
            behaviorDailyAgg=[
                _agg(PERIOD_END, 30, category="CAT_RECENT"),
                _agg(older, 30, category="CAT_OLDER"),
            ]
        ),
    )
    decayed_older = 30 * decay_weight(30)
    total = 30 + decayed_older
    weights = {habit["topicKey"]: habit["weight"] for habit in data["habits"]}
    assert weights["CAT_RECENT"] == pytest.approx(30 / total)
    assert weights["CAT_OLDER"] == pytest.approx(decayed_older / total)
    assert weights["CAT_OLDER"] == pytest.approx(1 / 3, abs=1e-9)


def test_window_days_is_echoed_and_truncates_a_looser_period_start(
    api_client: TestClient, clock: _Clock
) -> None:
    """`windowDays` 回执实际使用的天数；更早的 `periodStart` 被滚动窗口截断（engine 的口径）。"""
    default = _data(api_client)
    assert default["windowDays"] == 90

    narrowed = _data(api_client, _payload(windowDays=30))
    assert narrowed["windowDays"] == 30

    # 起始日给到 120 天前，但窗口声明 90 天：实际窗口仍应是 90 天（不被拉长）。
    looser = _data(
        api_client,
        _payload(periodStart=(PERIOD_END - timedelta(days=119)).isoformat()),
    )
    assert looser["windowDays"] == 90


# ---------------------------------------------------------------------------
# 7. 只算不存（R1）：零 SQL + 零持久化依赖 + 零持久化 import
# ---------------------------------------------------------------------------
def _record_all_statements(engine: Engine, statements: list[str]) -> Any:
    """在引擎上挂一个记录器，返回"摘钩子"的函数（用例自己负责摘）。"""

    def _record(
        conn: Any, cursor: Any, statement: str, parameters: Any, context: Any, executemany: bool
    ) -> None:
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", _record)

    def _detach() -> None:
        event.remove(engine, "before_cursor_execute", _record)

    return _detach


def test_the_sql_recorder_actually_has_ticks(sandbox_engine: Engine) -> None:
    """**记录器自证**：一条故意的语句 MUST 被记到——否则下一条"零语句"是恒真假绿。"""
    statements: list[str] = []
    detach = _record_all_statements(sandbox_engine, statements)
    try:
        with Session(sandbox_engine) as session:
            session.execute(text("select 1")).one()
    finally:
        detach()
    assert statements, "记录器没有看见故意发出的 `select 1`：尺子没有刻度"


def test_a_summarize_request_executes_zero_sql(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**spec「AICORE 不落库」**：一次真请求期间，数据库上**一条语句都没有**。

    判据覆盖整条请求链路（中间件 / 依赖 / 计算 / 响应），不只是"没调仓储"：
    任何一次 `session.execute` / ORM 读写都会在这里留下语句。`sandbox_engine` 就是
    `api_client` 实际挂着的那个引擎（`tests/conftest.py::api_client` 的装配），故不存在
    "量了另一把尺子"的可能。
    """
    statements: list[str] = []
    detach = _record_all_statements(sandbox_engine, statements)
    try:
        response = _post(api_client)
    finally:
        detach()
    assert response.status_code == 200, response.text[:300]
    assert statements == [], (
        f"一次习惯计算期间执行了 {len(statements)} 条 SQL：{[s[:120] for s in statements]}——"
        f"spec「AICORE 不落库」/ R1 要求整条请求无持久化"
    )


def _dependency_names(route: APIRoute) -> set[str]:
    """摊平一条路由的依赖树，返回全部依赖可调用对象的名字（含端点自身）。"""
    names: set[str] = set()
    stack = [route.dependant]
    while stack:
        dependant = stack.pop()
        if dependant.call is not None:
            names.add(getattr(dependant.call, "__name__", repr(dependant.call)))
        stack.extend(dependant.dependencies)
    return names


def _api_routes(app: Any) -> list[tuple[str, APIRoute]]:
    """摊平 app 的路由树，返回 `(有效路径, APIRoute)` 列表。

    本仓库的 FastAPI 版本把每次 `include_router` 包成 `_IncludedRouter`（原 router 在
    `original_router` 上、本次挂载的前缀在 `include_context.prefix` 上），故 `app.routes`
    里直接看到的不是 `APIRoute`——必须递归展开（与 `test_ocr_contract.py` 同一手法）。
    """
    found: list[tuple[str, APIRoute]] = []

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


def _habit_route(client: TestClient) -> APIRoute:
    """取装配后 app 上那条习惯路由（找不到即断言失败，MUST NOT 静默跳过）。"""
    matches = [
        route
        for path, route in _api_routes(client.app)
        if path == PATH and "POST" in route.methods
    ]
    assert len(matches) == 1, f"按 {PATH} 找到 {len(matches)} 条路由（要求恰好 1 条）"
    return matches[0]


def test_the_route_hangs_on_no_database_dependency(api_client: TestClient) -> None:
    """依赖树里只有「配置 / 时钟 / Token / 端点本身」，**没有**任何数据库依赖。

    与上一条互补：零 SQL 证"这次没发生"，依赖树证"结构上没有可发生的入口"——
    后者在异常分支 / 未来改动里仍然成立。
    """
    route = _habit_route(api_client)
    names = _dependency_names(route)
    assert names == {
        "summarize_habit",
        "require_internal_token",
        "get_settings",
        "get_now",
    }, f"习惯路由的依赖树与预期不符：{sorted(names)}"
    assert "get_engine_factory" not in names


def test_the_dependency_check_discriminates(api_client: TestClient) -> None:
    """**判据自证**：一个真的依赖了 `get_engine_factory` 的路由，同一判据必须认出来。"""
    probe_app = FastAPI()

    @probe_app.get("/probe")
    def probe(factory: Annotated[Any, Depends(get_engine_factory)]) -> dict[str, str]:
        return {"ok": "never called"}

    probe_route = next(
        route
        for route in probe_app.routes
        if isinstance(route, APIRoute) and route.path == "/probe"
    )
    assert "get_engine_factory" in _dependency_names(probe_route)
    assert "get_engine_factory" not in _dependency_names(_habit_route(api_client))


#: 本模块 MUST NOT import 的持久化入口（静态判据的判据本体）。
FORBIDDEN_PERSISTENCE_IMPORTS = (
    "aicore.repository",
    "sqlalchemy",
    "pymysql",
    "alembic",
    "redis",
    "sqlite3",
)


def test_the_habit_api_module_imports_nothing_that_can_persist() -> None:
    """静态判据：`api/habit.py` 没有任何通往数据库 / 缓存的 import。

    运行期那条只覆盖"这一次跑到了的代码"；这条在**写下来的那一刻**就拦住
    `from aicore.repository... import ...` 之类的入口（未来在异常分支里偷偷落库也看得见）。
    """
    source = (PROJECT_ROOT / "src" / "aicore" / "api" / "habit.py").read_text(encoding="utf-8")
    tree = ast.parse(source)
    imported: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.append(node.module)
    offenders = [
        name
        for name in imported
        if any(
            name == prefix or name.startswith(f"{prefix}.")
            for prefix in FORBIDDEN_PERSISTENCE_IMPORTS
        )
    ]
    assert offenders == [], f"`api/habit.py` 出现了持久化 import：{offenders}"
    assert imported, "扫描结果为空：源码解析有问题，这条判据没有意义"


def test_habit_type_enum_is_the_six_from_the_contract() -> None:
    """`habitType` 的取值域与契约六值一致；**本期只产出 `CATEGORY_PREF`**（父 agent 裁定）。"""
    assert {member.value for member in HabitType} == {
        "CATEGORY_PREF",
        "PRICE_BAND",
        "TIME_WINDOW",
        "FREQUENCY",
        "SUPPLIER_TRUST",
        "CHANNEL",
    }
    assert "CATEGORY_PREF" in {member.value for member in HabitType}
