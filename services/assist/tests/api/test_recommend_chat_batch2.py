"""任务 4.1 / 4.2 / 5.1 / 5.2 / 9.1 / 9.3 的 HTTP 集成测试。"""

from __future__ import annotations

import logging

import pytest
from fastapi.testclient import TestClient

from assist.core.http import CircuitBreaker
from assist.core.metrics import counters
from assist.main import create_app
from assist.port.catalog import CatalogItem
from assist.port.llm import LlmReply, LlmUnavailable
from assist.port.profile import ProfileWeight
from assist.provider.mock_catalog import MockCatalog
from assist.provider.mock_llm import MockLlm
from assist.provider.mock_profile import MockProfile
from assist.service.metrics_job import LLM_CALLS_TOTAL, RECOMMEND_REQUESTS_TOTAL
from assist.service.ranking import reason_trace_id
from assist.service.recommend import structured_reasons

from tests.api.conftest import IDENTITY_HEADERS, build_ctx

CANDIDATE_FIELDS = ("category", "creditScore", "traceComplete", "price", "reviewRate")


def _client(ctx) -> TestClient:  # noqa: ANN001
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def _post(client: TestClient, path: str, payload: dict, headers: dict | None = None) -> dict:
    response = client.post(path, json=payload, headers=headers or IDENTITY_HEADERS)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["code"] == 0, body
    return body["data"]


def _items(count: int) -> list[CatalogItem]:
    return [
        CatalogItem(
            item_id=f"item_{index:03d}",
            name=f"测试食材 {index}",
            category="食材",
            price=10.0 + index,
            credit_score=80.0 + (index % 20),
            trace_complete=True,
            review_rate=0.9,
        )
        for index in range(count)
    ]


def test_api_candidates_have_reason_trace_ids_recomputable_from_fields() -> None:
    data = _post(_client(build_ctx()), "/assist/recommend", {"category": "食材"})
    assert data["candidates"]
    for candidate in data["candidates"]:
        assert len(candidate["reasonTraceIds"]) == len(candidate["reasons"])
        allowed = {
            reason_trace_id(candidate["itemId"], field, candidate[field])
            for field in CANDIDATE_FIELDS
        }
        for trace_id in candidate["reasonTraceIds"]:
            assert trace_id in allowed, "traceId 必须能由候选对象真实字段复算"


@pytest.mark.asyncio
async def test_two_hundred_candidates_are_traceable() -> None:
    """4.1 抽样 200 条：每条候选的理由 traceId 都可由自身字段复算。"""
    from assist.service.recommend import Recommender

    recommender = Recommender(MockCatalog(items=_items(200)))
    outcome = await recommender.recommend("u-200", category="食材", limit=200)
    assert len(outcome.candidates) == 200
    for candidate in outcome.candidates:
        assert len(candidate["reasonTraceIds"]) == len(candidate["reasons"])
        allowed = {
            reason_trace_id(candidate["itemId"], field, candidate[field])
            for field in CANDIDATE_FIELDS
        }
        assert set(candidate["reasonTraceIds"]) <= allowed
        for reason in candidate["reasons"]:
            assert reason


def test_list_mode_never_calls_llm() -> None:
    llm = MockLlm(reply=LlmReply(text="不应调用", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm)
    data = _post(_client(ctx), "/assist/recommend", {"category": "食材"})
    assert data["candidates"]
    assert llm.calls == 0


def test_chat_synthesis_success_uses_model_text_and_candidates() -> None:
    llm = MockLlm(reply=LlmReply(text="模型串句：五常大米值得选。", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm)
    data = _post(_client(ctx), "/assist/chat", {"message": "想买点食材"})
    assert data["intentType"] == "RECOMMEND"
    assert data["reply"] == "模型串句：五常大米值得选。"
    assert len(data["recommendations"]) >= 3
    assert llm.calls == 1
    for candidate in data["recommendations"]:
        assert candidate["reasons"] and candidate["reasonTraceIds"]
    # 模型只看到结构化理由，不看到用户身份
    user_message = llm.last_messages[-1]["content"]
    assert "u-1001" not in user_message


@pytest.mark.parametrize(
    "failure",
    [LlmUnavailable("down"), TimeoutError("timeout")],
)
def test_chat_synthesis_failure_returns_candidates_with_structured_reply(failure) -> None:
    llm = MockLlm(raises=failure)
    ctx = build_ctx(llm=llm)
    client = _client(ctx)
    data = _post(client, "/assist/chat", {"message": "想买点食材"})
    assert data["intentType"] == "RECOMMEND"
    assert len(data["recommendations"]) >= 3, "LLM 超时/失败仍应返回规则候选"
    assert data["reply"] == structured_reasons(data["recommendations"][0])
    assert llm.calls == 1


def test_chat_three_turn_narrowing_keeps_candidates_and_delivery_note() -> None:
    llm = MockLlm(reply=LlmReply(text="已按规则为您推荐。", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm, rate_limit_max=100)
    client = _client(ctx)
    first = _post(client, "/assist/chat", {"message": "想买点食材"})
    session_id = first["sessionId"]
    assert len(first["recommendations"]) >= 3

    second = _post(
        client,
        "/assist/chat",
        {"message": "预算100以内", "sessionId": session_id},
    )
    assert len(second["recommendations"]) >= 3
    assert all(c["price"] <= 100 for c in second["recommendations"])

    third = _post(
        client,
        "/assist/chat",
        {"message": "要能今天送到", "sessionId": session_id},
    )
    assert third["intentType"] == "RECOMMEND"
    assert len(third["recommendations"]) >= 3
    assert all(c["reasons"] and c["reasonTraceIds"] for c in third["recommendations"])
    assert third["suggestions"] == ["当前演示目录暂不支持时效筛选，已按品类与预算推荐。"]
    assert llm.calls == 3, "每请求最多 1 次 LLM 调用"


def test_chat_unknown_purchase_object_clarifies_without_llm() -> None:
    llm = MockLlm()
    ctx = build_ctx(llm=llm)
    data = _post(_client(ctx), "/assist/chat", {"message": "想买点无人机"})
    assert data["intentType"] == "CLARIFY"
    assert "无人机" in data["reply"]
    assert "recommendations" not in data
    assert llm.calls == 0


def test_chat_budget_without_category_asks_for_category() -> None:
    llm = MockLlm()
    ctx = build_ctx(llm=llm)
    data = _post(_client(ctx), "/assist/chat", {"message": "推荐一下预算100以内的商品"})
    assert data["intentType"] == "CLARIFY"
    assert "品类" in data["reply"]
    assert "recommendations" not in data
    assert llm.calls == 0


def test_direct_intent_complaint_progress_returns_action_without_llm() -> None:
    llm = MockLlm()
    ctx = build_ctx(llm=llm)
    data = _post(_client(ctx), "/assist/chat", {"message": "打开我的投诉"})
    assert data["intentType"] == "NAVIGATE"
    assert data["intent"] == "complaint_progress"
    assert data["actions"] and data["actions"][0]["type"] == "NAVIGATE"
    assert data["actions"][0]["route"] == "/complain/list"
    assert "recommendations" not in data
    assert llm.calls == 0


def test_direct_intent_orders_for_merchant_returns_action_without_llm() -> None:
    llm = MockLlm()
    ctx = build_ctx(llm=llm)
    headers = dict(IDENTITY_HEADERS)
    headers["X-User-Role"] = "merchant"
    data = _post(_client(ctx), "/assist/chat", {"message": "打开我的订单"}, headers)
    assert data["intent"] == "orders"
    assert data["intentType"] == "NAVIGATE"
    assert data["actions"] and data["actions"][0]["route"] == "/manage/orders"
    assert llm.calls == 0


def test_direct_intent_does_not_override_faq() -> None:
    llm = MockLlm()
    ctx = build_ctx(llm=llm)
    # FAQ 命中优先于直接意图；问题含「投诉」不触发「打开我的投诉」类短语
    data = _post(_client(ctx), "/assist/chat", {"message": "怎么投诉"})
    assert data["intentType"] == "FAQ"
    assert llm.calls == 0


def test_profile_cache_one_read_per_account_and_invalidate_after_delete() -> None:
    profile = MockProfile(
        weights={"u-1001": [ProfileWeight(factor_code="CREDIT", weight=1.5, evidence="信用优先")]}
    )
    ctx = build_ctx(profile=profile)
    client = _client(ctx)
    first = _post(client, "/assist/recommend", {"category": "食材"})
    second = _post(client, "/assist/recommend", {"category": "食材"})
    assert first["mode"] == "PERSONALIZED"
    assert second["mode"] == "PERSONALIZED"
    assert profile.weight_requests == ["u-1001"]

    # 模拟 PROFILE 删除画像：清空替身权重并让 ASSIST 失效缓存
    profile._weights["u-1001"] = []
    ctx.recommender.invalidate_profile("u-1001")
    third = _post(client, "/assist/recommend", {"category": "食材"})
    assert profile.weight_requests == ["u-1001", "u-1001"]
    assert third["mode"] == "GENERAL"
    assert third["degraded"] == "personalization_off"
    assert third["personalized"] is False
    assert not any(
        "画像依据" in reason for candidate in third["candidates"] for reason in candidate["reasons"]
    )


def test_recommend_trace_log_fields_and_no_sensitive_data(caplog) -> None:
    ctx = build_ctx()
    with caplog.at_level(logging.INFO, logger="assist.service.recommend"):
        _post(_client(ctx), "/assist/recommend", {"category": "食材"})
    records = [r for r in caplog.records if getattr(r, "event", "") == "assist.recommend.trace"]
    assert len(records) == 1
    record = records[0]
    assert record.path == "list"
    assert set(record.timings) >= {"catalogMs", "profileMs", "rankMs", "totalMs"}
    assert record.degraded == "personalization_off"
    assert record.mode == "GENERAL"
    assert record.llmCalls == 0
    assert record.candidates >= 1
    # 不写用户身份、对话原文、密钥
    assert not hasattr(record, "__field_message")
    assert not hasattr(record, "token")
    assert "u-1001" not in str(record.__dict__)


def test_llm_calls_per_request_metric_and_prometheus_gauge() -> None:
    counters().reset()
    llm = MockLlm(reply=LlmReply(text="模型串句：已按规则推荐。", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm, rate_limit_max=100)
    client = _client(ctx)
    _post(client, "/assist/chat", {"message": "想买点食材"})
    assert counters().get(RECOMMEND_REQUESTS_TOTAL) == 1
    assert counters().get(LLM_CALLS_TOTAL) == 1
    metrics = client.get("/metrics")
    assert metrics.status_code == 200
    lines = metrics.text.splitlines()
    assert "assist_llm_calls_per_request 1.0" in lines
    assert any(line.startswith("assist_llm_calls_total ") for line in lines)
    assert any(line.startswith("assist_recommend_requests_total ") for line in lines)


def test_ac09_quota_exhausted_returns_ten_general_candidates_with_notice() -> None:
    # 不注入替身目录：使用默认真实演示池（14 条、达标 10 条），验证 AC-09 ≥10 条。
    llm = MockLlm(reply=LlmReply(text="不应调用", intent_type="CLARIFY"))
    ctx = build_ctx(
        llm=llm,
        profile=MockProfile(
            weights={"u-1001": [ProfileWeight(factor_code="CREDIT", weight=1.5, evidence="信用优先")]}
        ),
    )
    ctx.config.reload({"assist.switches": {"llm_daily_call_limit": 0}})
    data = _post(_client(ctx), "/assist/recommend", {"category": "食材"})
    assert len(data["candidates"]) >= 10
    assert data["mode"] == "GENERAL"
    assert data["personalized"] is False
    assert data["degraded"] == "llm"
    assert "通用推荐" in (data["notice"] or "")
    assert data["insufficient"] is False
    assert data["demo"] is True
    assert llm.calls == 0


def test_ac09_llm_disabled_returns_ten_general_candidates_with_notice() -> None:
    # 不注入替身目录：使用默认真实演示池（14 条、达标 10 条），验证 AC-09 ≥10 条。
    llm = MockLlm(reply=LlmReply(text="不应调用", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm)
    ctx.config.reload({"assist.switches": {"llm_enabled": False}})
    data = _post(_client(ctx), "/assist/recommend", {"category": "食材"})
    assert len(data["candidates"]) >= 10
    assert data["mode"] == "GENERAL"
    assert data["degraded"] == "llm"
    assert "通用推荐" in (data["notice"] or "")
    assert data["demo"] is True
    assert llm.calls == 0


class _TimeoutLlm(MockLlm):
    """LLM 连续超时替身：每次调用记一次熔断失败并抛超时，验证 AC-09 故障注入链路。"""

    def __init__(self) -> None:
        super().__init__(reply=LlmReply(text="不应调用", intent_type="CLARIFY"))
        self.breaker = CircuitBreaker()

    async def complete(self, *, messages: list[dict], timeout_seconds: float = 3.0) -> LlmReply:
        self.calls += 1
        self.last_messages = messages
        self.last_timeout_seconds = timeout_seconds
        self.breaker.record_failure()
        raise TimeoutError("模拟 LLM 超时")


def test_ac09_llm_timeout_falls_back_to_ten_general_candidates() -> None:
    # 默认真实演示池 + 连续 5 次串句超时打开熔断：推荐列表仍返回 ≥10 条并标记通用推荐。
    llm = _TimeoutLlm()
    ctx = build_ctx(
        llm=llm,
        rate_limit_max=10,
        profile=MockProfile(
            weights={"u-1001": [ProfileWeight(factor_code="CREDIT", weight=1.5, evidence="信用优先")]}
        ),
    )
    client = _client(ctx)
    for _ in range(5):
        chat = _post(client, "/assist/chat", {"message": "想买点食材"})
        assert chat["recommendations"], "模型超时不应导致对话推荐整页失败"
    assert llm.calls == 5
    assert llm.breaker.state == "open"
    assert llm.breaker.failures == 5

    data = _post(client, "/assist/recommend", {"category": "食材"})
    assert len(data["candidates"]) >= 10
    assert data["mode"] == "GENERAL"
    assert data["personalized"] is False
    assert data["degraded"] == "llm"
    assert "通用推荐" in (data["notice"] or "")
    assert data["insufficient"] is False
    assert data["demo"] is True
    assert llm.calls == 5, "首页列表模式不得再调用 LLM"
    assert llm.breaker.failures == 5, "列表模式不得再触达 LLM"
