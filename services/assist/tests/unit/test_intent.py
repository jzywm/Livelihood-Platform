"""意图分类：FAQ 规则优先、LLM 六类对齐、异常一律 FALLBACK、命中率埋点。"""

from __future__ import annotations

import pytest

from assist.port.llm import INTENT_TYPES, LlmReply, LlmUnavailable
from assist.provider.mock_llm import MockLlm
from assist.service.faq import FaqLibrary
from assist.service.intent import IntentClassifier, intent_stats, reset_intent_stats


@pytest.fixture(autouse=True)
def _clean_stats() -> None:
    reset_intent_stats()


def test_intent_types_match_openapi_enum() -> None:
    # openapi.yaml components.schemas.IntentType
    assert INTENT_TYPES == ("FAQ", "NAVIGATE", "RECOMMEND", "CLARIFY", "OPERATE", "FALLBACK")


async def test_faq_hit_short_circuits_llm() -> None:
    llm = MockLlm(reply=LlmReply(text="LLM 回答", intent_type="NAVIGATE"))
    clf = IntentClassifier(FaqLibrary(), llm)

    result = await clf.classify("我想问怎么投诉", "consumer", llm_available=True)

    assert result.intent_type == "FAQ"
    assert result.faq_hit is not None
    assert result.intent_key == result.faq_hit.rule.key
    assert llm.calls == 0


async def test_llm_used_when_faq_misses() -> None:
    llm = MockLlm(reply=LlmReply(text="已为你找到入口", intent_type="NAVIGATE", intent_key="entry_complaint"))
    clf = IntentClassifier(FaqLibrary(), llm)

    result = await clf.classify("我要找投诉入口页面", "consumer")

    assert llm.calls == 1
    assert result.intent_type == "NAVIGATE"
    assert result.intent_key == "entry_complaint"
    assert result.faq_hit is None


async def test_llm_unavailable_falls_back() -> None:
    llm = MockLlm(raises=LlmUnavailable("超时"))
    clf = IntentClassifier(FaqLibrary(), llm)

    result = await clf.classify("随便说点什么", "consumer")

    assert result.intent_type == "FALLBACK"
    assert result.intent_key is None
    assert result.faq_hit is None
    assert llm.calls == 1


async def test_llm_unexpected_error_falls_back() -> None:
    llm = MockLlm(raises=RuntimeError("上游 500"))
    clf = IntentClassifier(FaqLibrary(), llm)

    result = await clf.classify("随便说点什么", "consumer")

    assert result.intent_type == "FALLBACK"


async def test_invalid_intent_type_falls_back() -> None:
    llm = MockLlm(reply=LlmReply(text="越界类型", intent_type="SMALLTALK"))
    clf = IntentClassifier(FaqLibrary(), llm)

    result = await clf.classify("随便说点什么", "consumer")

    assert result.intent_type == "FALLBACK"
    assert result.intent_key is None


async def test_all_six_intents_pass_through() -> None:
    for expected in INTENT_TYPES:
        llm = MockLlm(reply=LlmReply(text="x", intent_type=expected))
        clf = IntentClassifier(FaqLibrary(), llm)
        result = await clf.classify("随便说点什么", "consumer")
        assert result.intent_type == expected


async def test_no_llm_configured_falls_back() -> None:
    clf = IntentClassifier(FaqLibrary(), None)

    result = await clf.classify("随便说点什么", "consumer")

    assert result.intent_type == "FALLBACK"
    assert result.faq_hit is None


async def test_llm_available_false_skips_llm() -> None:
    llm = MockLlm(reply=LlmReply(text="x", intent_type="NAVIGATE"))
    clf = IntentClassifier(FaqLibrary(), llm)

    result = await clf.classify("随便说点什么", "consumer", llm_available=False)

    assert result.intent_type == "FALLBACK"
    assert llm.calls == 0


async def test_faq_hit_rate_counters_are_readable_by_metrics_job() -> None:
    llm = MockLlm(reply=LlmReply(text="x", intent_type="RECOMMEND"))
    clf = IntentClassifier(FaqLibrary(), llm)

    await clf.classify("怎么投诉", "consumer")
    await clf.classify("想买点水果", "consumer")

    stats = intent_stats()
    assert stats["classify_total"] == 2
    assert stats["faq_hit"] == 1
    assert stats["llm_classified"] == 1
    assert stats["faq_hit_rate"] == 0.5
