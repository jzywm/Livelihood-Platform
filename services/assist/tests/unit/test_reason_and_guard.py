"""任务 4.1 / 4.2 / 9.3 的单元测试：理由可回溯、模型串句回退、LLM 日配额。"""

from __future__ import annotations

import logging

import pytest

from assist.core.metrics import Counters
from assist.port.catalog import CatalogItem
from assist.port.llm import LlmReply, LlmUnavailable
from assist.provider.mock_catalog import MockCatalog
from assist.provider.mock_llm import MockLlm
from assist.provider.mock_profile import MockProfile
from assist.service.llm_guard import (
    DEFAULT_DAILY_CALL_LIMIT,
    LlmCostGuard,
)
from assist.service.ranking import (
    ReasonFact,
    eligible,
    rank,
    reason_trace_id,
    to_candidate_dict,
)
from assist.service.recommend import (
    DEGRADED_LLM,
    Recommender,
    structured_reasons,
)


def _item(item_id: str, *, price: float, credit: float, trace: bool, review: float) -> CatalogItem:
    return CatalogItem(
        item_id=item_id,
        name=f"商品{item_id}",
        category="食材",
        price=price,
        credit_score=credit,
        trace_complete=trace,
        review_rate=review,
    )


def test_reason_trace_ids_follow_reasons_and_are_recomputable_from_candidate() -> None:
    """4.1：每条理由对应一个 traceId，且字段值可从候选对象真实字段复算。"""
    items = [
        _item("i1", price=50.0, credit=92.0, trace=True, review=0.96),
        _item("i2", price=80.0, credit=85.0, trace=False, review=0.90),
    ]
    ranked = rank(items)
    for entry in ranked:
        candidate = to_candidate_dict(entry)
        assert len(candidate["reasonTraceIds"]) == len(candidate["reasons"])
        assert len(candidate["reasonTraceIds"]) == len(entry.reason_facts)
        for fact, reason, trace_id in zip(
            entry.reason_facts,
            candidate["reasons"],
            candidate["reasonTraceIds"],
            strict=True,
        ):
            assert fact.text == reason
            assert trace_id == reason_trace_id(candidate["itemId"], fact.field, fact.value)
            if fact.field != "profile":
                # 理由事实的字段名就是候选对象字段名，值必须取得到且相等
                assert fact.field in candidate
                assert candidate[fact.field] == fact.value


def test_reason_trace_id_changes_when_candidate_field_changes() -> None:
    a = _item("i1", price=50.0, credit=92.0, trace=True, review=0.96)
    b = _item("i1", price=51.0, credit=92.0, trace=True, review=0.96)
    trace_a = to_candidate_dict(rank([a])[0])["reasonTraceIds"]
    trace_b = to_candidate_dict(rank([b])[0])["reasonTraceIds"]
    assert trace_a != trace_b
    assert reason_trace_id("i1", "price", 50.0) != reason_trace_id("i1", "price", 51.0)
    # 同一输入稳定
    assert reason_trace_id("i1", "price", 50.0) == reason_trace_id("i1", "price", 50.0)


def test_profile_reason_trace_id_is_recomputable_from_fact() -> None:
    from assist.port.profile import ProfileWeight

    entry = rank(
        [_item("i1", price=50.0, credit=92.0, trace=True, review=0.96)],
        profile_weights=[ProfileWeight(factor_code="CREDIT", weight=1.5, evidence="信用优先")],
    )[0]
    candidate = to_candidate_dict(entry)
    profile_facts = [fact for fact in entry.reason_facts if fact.field == "profile"]
    assert profile_facts
    assert candidate["reasons"][-1] == profile_facts[-1].text
    assert candidate["reasonTraceIds"][-1] == reason_trace_id(
        "i1", "profile", profile_facts[-1].value
    )


class _Config:
    def __init__(self, values: dict):
        self.values = values

    def get(self, key, default=None):
        current = self.values
        for part in key.split("."):
            if not isinstance(current, dict) or part not in current:
                return default
            current = current[part]
        return current


@pytest.mark.asyncio
async def test_list_mode_uses_zero_llm_calls_and_synthesize_calls_once() -> None:
    llm = MockLlm(reply=LlmReply(text="模型串句结果", intent_type="CLARIFY"))
    recommender = Recommender(MockCatalog(), config=_Config({}), llm=llm)
    outcome = await recommender.recommend("u-1", category="食材")
    assert llm.calls == 0, "首页列表模式不得调用 LLM"
    assert outcome.candidates

    synthesis = await recommender.synthesize(outcome.candidates, role="consumer", endpoint="/assist/chat")
    assert synthesis.used_llm is True
    assert synthesis.text == "模型串句结果"
    assert synthesis.degraded is None
    assert llm.calls == 1
    # 只传候选已有结构化理由，不传用户身份
    assert llm.last_messages is not None
    user_payload = llm.last_messages[-1]["content"]
    assert "reasons" in user_payload and "u-1" not in user_payload


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "raises,reply_text",
    [
        (LlmUnavailable("down"), ""),
        (TimeoutError("timeout"), ""),
        (None, "   "),
    ],
)
async def test_synthesize_failure_falls_back_to_structured_text(raises, reply_text) -> None:
    llm = MockLlm(reply=LlmReply(text=reply_text, intent_type="CLARIFY"), raises=raises)
    recommender = Recommender(MockCatalog(), config=_Config({}), llm=llm)
    outcome = await recommender.recommend("u-1", category="食材")
    synthesis = await recommender.synthesize(outcome.candidates)
    assert synthesis.used_llm is False
    assert synthesis.degraded == DEGRADED_LLM
    assert synthesis.text == structured_reasons(outcome.candidates[0])
    assert llm.calls == 1


@pytest.mark.asyncio
async def test_synthesize_skips_llm_when_daily_quota_exhausted() -> None:
    llm = MockLlm(reply=LlmReply(text="不应出现", intent_type="CLARIFY"))
    config = _Config({"assist": {"switches": {"llm_daily_call_limit": 0}}})
    recommender = Recommender(MockCatalog(), config=config, llm=llm)
    outcome = await recommender.recommend("u-1", category="食材")
    synthesis = await recommender.synthesize(outcome.candidates)
    assert synthesis.used_llm is False
    assert synthesis.degraded == DEGRADED_LLM
    assert synthesis.text == structured_reasons(outcome.candidates[0])
    assert llm.calls == 0


def test_llm_guard_default_limit_and_config_override() -> None:
    assert LlmCostGuard().limit() == DEFAULT_DAILY_CALL_LIMIT == 1000
    assert LlmCostGuard(config=_Config({})).limit() == 1000
    assert LlmCostGuard(config=_Config({"assist": {"switches": {"llm_daily_call_limit": "5"}}})).limit() == 5
    # 非法配置回退缺省，不抛异常
    for bad in ("bad", None, True, -3):
        guard = LlmCostGuard(
            config=_Config({"assist": {"switches": {"llm_daily_call_limit": bad}}})
        )
        expected = 0 if bad == -3 else 1000
        assert guard.limit() == expected


def test_llm_guard_counts_by_caller_and_exhausts_at_limit() -> None:
    now = [1_700_000_000.0]
    guard = LlmCostGuard(
        config=_Config({"assist": {"switches": {"llm_daily_call_limit": 2}}}),
        clock=lambda: now[0],
    )
    assert guard.exhausted() is False
    assert guard.try_acquire("chat", role="consumer", endpoint="/assist/chat") is True
    assert guard.try_acquire("recommend.synthesize", role="consumer", endpoint="/assist/chat") is True
    assert guard.exhausted() is True
    assert guard.try_acquire("chat", role="consumer", endpoint="/assist/chat") is False
    snapshot = guard.snapshot()
    assert snapshot["total"] == 2
    assert snapshot["byCaller"] == {"chat": 1, "recommend.synthesize": 1}
    assert snapshot["limit"] == 2
    assert guard.today_total() == 2

    # 跨 UTC 日重新计数；按调用方归因不串日
    now[0] += 86400
    assert guard.today_total() == 0
    assert guard.try_acquire("chat") is True
    assert guard.snapshot()["byCaller"] == {"chat": 1}


def test_llm_guard_logs_quota_exceeded_without_sensitive_fields(caplog) -> None:
    guard = LlmCostGuard(
        config=_Config({"assist": {"switches": {"llm_daily_call_limit": 0}}}),
    )
    with caplog.at_level(logging.INFO, logger="assist.llm_guard"):
        assert guard.try_acquire("chat", role="consumer", endpoint="/assist/chat") is False
    records = [r for r in caplog.records if getattr(r, "event", "") == "assist.llm.quota_exceeded"]
    assert len(records) == 1
    record = records[0]
    assert record.caller == "chat"
    assert record.limit == 0
    assert record.date
    assert not hasattr(record, "__field_message")
    assert not hasattr(record, "token")


def test_llm_guard_daily_summary_shape() -> None:
    guard = LlmCostGuard(clock=lambda: 1_700_000_000.0)
    guard.try_acquire("chat")
    summary = guard.daily_summary()
    assert summary["date"] == "2023-11-14"
    assert summary["total"] == 1
    assert summary["limit"] == 1000
    assert summary["byCaller"] == {"chat": 1}
