"""任务 5.1 / 9.1 的单元测试：三轮槽位聚合与画像 TTL 缓存。"""

from __future__ import annotations

import pytest

from assist.port.profile import ProfileWeight
from assist.provider.mock_catalog import MockCatalog
from assist.provider.mock_llm import MockLlm
from assist.provider.mock_profile import MockProfile
from assist.service.profile_cache import DEFAULT_TTL_SECONDS, ProfileCache
from assist.service.recommend import Recommender
from assist.service.slots import (
    BUDGET_RANGES,
    aggregate_slots,
    category_from_text,
    extract_slots,
    has_purchase_intent,
    recent_user_texts,
)


def test_category_only_from_real_vocabulary() -> None:
    assert category_from_text("想买点食材") == "食材"
    assert category_from_text("要买食用油") == "食材"
    assert category_from_text("来瓶黄酒") == "酒类"
    assert category_from_text("想买点无人机") is None
    assert category_from_text("想买手机") is None


@pytest.mark.parametrize(
    "text,label,low,high",
    [
        ("预算30以内", "0-50", None, 30.0),
        ("预算80元", "50-100", None, 80.0),
        ("预算150左右", "100-300", None, 150.0),
        ("预算500元", "300+", None, 500.0),
        ("100-300元", "100-300", 100.0, 300.0),
        ("预算300到500", "300+", 300.0, 500.0),
        ("预算500-100元", "300+", 100.0, 500.0),
    ],
)
def test_budget_maps_to_fixed_ranges(text, label, low, high) -> None:
    slots = extract_slots(text)
    assert slots.budget == label
    assert slots.budget_min == low
    assert slots.budget_max == high
    assert slots.budget in {entry[0] for entry in BUDGET_RANGES}


def test_unknown_purchase_object_is_recorded_not_guessed() -> None:
    slots = extract_slots("想买点无人机")
    assert slots.category is None
    assert slots.unknown == "无人机"
    # 通用词不算未知购买对象
    assert extract_slots("想买点东西").unknown is None
    assert extract_slots("想买点什么").unknown is None


def test_aggregate_three_turns_narrows_without_losing_earlier_slots() -> None:
    texts = ["想买点食材", "预算100以内", "要能今天送到"]
    assert has_purchase_intent(texts) is True
    slots = aggregate_slots(texts)
    assert slots.category == "食材"
    assert slots.budget == "50-100"
    assert slots.budget_max == 100.0
    assert slots.delivery == "今天送到"
    assert slots.unknown is None
    assert slots.has_filter() is True


def test_latest_turn_overrides_budget_and_unknown_clears_old_category() -> None:
    slots = aggregate_slots(["想买点食材", "预算100以内", "预算30以内"])
    assert slots.category == "食材"
    assert slots.budget == "0-50"
    assert slots.budget_max == 30.0

    switched = aggregate_slots(["想买点食材", "想买点无人机"])
    assert switched.category is None
    assert switched.unknown == "无人机"
    assert switched.has_filter() is False


def test_recent_user_texts_takes_last_three_user_turns() -> None:
    history = [
        {"role": "user", "content": "第一轮"},
        {"role": "assistant", "content": "回答"},
        {"role": "user", "content": "第二轮"},
        {"role": "user", "content": "第三轮"},
    ]
    assert recent_user_texts(history, "第四轮", max_turns=3) == ["第二轮", "第三轮", "第四轮"]
    assert recent_user_texts([], "当前", max_turns=3) == ["当前"]


def test_profile_cache_ttl_empty_list_and_invalidation() -> None:
    now = [1000.0]
    cache = ProfileCache(ttl_seconds=DEFAULT_TTL_SECONDS, clock=lambda: now[0])
    assert DEFAULT_TTL_SECONDS == 600.0
    assert cache.get("u1") is None
    cache.set("u1", [])
    # 空列表也是有效缓存值（关闭个性化同样缓存，避免重复读 PROFILE）
    assert cache.get("u1") == []
    cache.set("u2", [ProfileWeight(factor_code="CREDIT", weight=1.5)])
    assert cache.get("u2")
    now[0] += 599
    assert cache.get("u2")
    now[0] += 1
    assert cache.get("u2") is None
    assert cache.get("u1") is None

    cache.set("u1", [])
    cache.invalidate("u1")
    assert cache.get("u1") is None
    cache.set("u1", [])
    cache.set("u2", [])
    cache.invalidate_all()
    assert cache.get("u1") is None
    assert cache.get("u2") is None


@pytest.mark.asyncio
async def test_recommender_reads_profile_once_per_ttl_and_after_invalidate() -> None:
    profile = MockProfile(
        weights={"u-1": [ProfileWeight(factor_code="CREDIT", weight=1.5, evidence="信用优先")]}
    )
    recommender = Recommender(MockCatalog(), profile=profile)
    first = await recommender.recommend("u-1", category="食材")
    second = await recommender.recommend("u-1", category="食材")
    assert first.mode == "PERSONALIZED" and second.mode == "PERSONALIZED"
    assert profile.weight_requests == ["u-1"]

    # 模拟 PROFILE 删除画像后的接线：显式失效缓存后重新读取
    profile._weights["u-1"] = []
    recommender.invalidate_profile("u-1")
    third = await recommender.recommend("u-1", category="食材")
    assert profile.weight_requests == ["u-1", "u-1"]
    assert third.mode == "GENERAL"
    assert third.degraded == "personalization_off"
    assert third.personalized is False
