"""规则排序 40/30/20/10 + 画像系数叠加（任务 4.2 / 4.3；design G5）。

硬断言：画像权重为空（或系数全为 1）时排序与纯规则排序完全一致；价格维度归一到
(max-price)/(max-min)；映射到 None 的因素只进理由、不改分数。
"""

from __future__ import annotations

from typing import Sequence

import pytest

from assist.port.catalog import CatalogItem
from assist.port.profile import ProfileWeight
from assist.provider.mock_catalog import DEMO_ITEMS
from assist.service.ranking import (
    DEFAULT_WEIGHTS,
    FACTOR_TO_DIMENSION,
    RankedCandidate,
    eligible,
    rank,
    to_candidate_dict,
)

CANDIDATE_KEYS = {
    "itemId",
    "name",
    "category",
    "price",
    "creditScore",
    "traceComplete",
    "reviewRate",
    "reasons",
}


def _item(
    item_id: str = "item_x",
    *,
    name: str = "商品",
    category: str | None = "食材",
    price: float = 100.0,
    credit_score: float = 90.0,
    trace_complete: bool = True,
    review_rate: float = 0.9,
    on_sale: bool = True,
) -> CatalogItem:
    return CatalogItem(
        item_id=item_id,
        name=name,
        category=category,
        price=price,
        credit_score=credit_score,
        trace_complete=trace_complete,
        review_rate=review_rate,
        on_sale=on_sale,
    )


def _shape(ranked: Sequence[RankedCandidate]) -> list[tuple[str, float]]:
    return [(entry.item.item_id, entry.score) for entry in ranked]


def test_default_weights_match_erd_66() -> None:
    assert DEFAULT_WEIGHTS == {
        "credit": 40,
        "trace": 30,
        "price": 20,
        "review": 10,
        "credit_threshold": 80,
    }
    assert sum(DEFAULT_WEIGHTS[key] for key in ("credit", "trace", "price", "review")) == 100


def test_factor_to_dimension_mapping() -> None:
    assert FACTOR_TO_DIMENSION["CREDIT"] == "credit"
    assert FACTOR_TO_DIMENSION["SUPPLIER_TRUST"] == "credit"
    for code in ("TRACE", "FRESHNESS", "QUALIFICATION", "TIMELINESS"):
        assert FACTOR_TO_DIMENSION[code] == "trace"
    for code in ("PRICE", "DISCOUNT", "SPEC", "PRICE_BAND"):
        assert FACTOR_TO_DIMENSION[code] == "price"
    for code in ("REVIEW", "BRAND"):
        assert FACTOR_TO_DIMENSION[code] == "review"
    for code in (
        "OCCUPATION",
        "CATEGORY_PREFERENCE",
        "AGE_FIT",
        "TIME_SLOT",
        "FREQUENCY",
        "CHANNEL",
    ):
        assert FACTOR_TO_DIMENSION[code] is None


def test_empty_profile_weights_equals_pure_rules() -> None:
    plain = rank(DEMO_ITEMS)
    with_empty = rank(DEMO_ITEMS, profile_weights=[])
    assert _shape(plain) == _shape(with_empty)


def test_neutral_profile_weights_equal_pure_rules() -> None:
    # design G5 硬断言：系数全为 1（中性）时排序与纯规则排序完全一致
    neutral = [ProfileWeight(factor_code=code, weight=1.0) for code in FACTOR_TO_DIMENSION]
    assert _shape(rank(DEMO_ITEMS, profile_weights=neutral)) == _shape(rank(DEMO_ITEMS))


def test_higher_credit_ranks_first_when_other_dims_equal() -> None:
    items = [
        _item("item_c85", credit_score=85.0, price=50.0),
        _item("item_c92", credit_score=92.0, price=50.0),
        _item("item_c88", credit_score=88.0, price=50.0),
    ]
    assert [entry.item.item_id for entry in rank(items)] == [
        "item_c92",
        "item_c88",
        "item_c85",
    ]


def test_hand_computed_scores_for_demo_food() -> None:
    # 手算（价格区间 45.0~79.0，spread=34.0）：
    # 面粉 34+30+20+9=93 / 大米 36.8+30+11.2353+9.6=87.6353 / 食用油 35.2+30+0+9.4=74.6
    qualified = [
        item
        for item in DEMO_ITEMS
        if item.item_id in {"item_food_rice_001", "item_food_oil_002", "item_flour_003"}
    ]
    ranked = rank(qualified)
    priced = [
        (entry.item.item_id, entry.score)
        for entry in ranked
        if entry.item.item_id in {"item_food_rice_001", "item_food_oil_002", "item_flour_003"}
    ]
    assert priced[0][0] == "item_flour_003"
    assert priced[0][1] == pytest.approx(93.0)
    assert priced[1][0] == "item_food_rice_001"
    assert priced[1][1] == pytest.approx(87.6353, abs=1e-4)
    assert priced[2][0] == "item_food_oil_002"
    assert priced[2][1] == pytest.approx(74.6)


def test_price_dimension_is_normalized_and_zero_for_most_expensive() -> None:
    # 只有价格不同：信用 90/溯源完整/好评 0.5 → 基础分 36+30+5=71，价格维 1.0/0.5/0.0
    items = [
        _item("item_p100", price=100.0, credit_score=90.0, review_rate=0.5),
        _item("item_p10", price=10.0, credit_score=90.0, review_rate=0.5),
        _item("item_p55", price=55.0, credit_score=90.0, review_rate=0.5),
    ]
    scores = {entry.item.item_id: entry.score for entry in rank(items)}
    assert scores["item_p10"] == pytest.approx(91.0)
    assert scores["item_p55"] == pytest.approx(81.0)
    assert scores["item_p100"] == pytest.approx(71.0), "最贵者价格维为 0 分"


def test_price_dimension_full_when_all_prices_equal() -> None:
    single = rank([_item("item_s", price=66.0, credit_score=90.0, review_rate=0.5)])
    assert single[0].score == pytest.approx(36 + 30 + 20 + 5)


def test_credit_coefficient_flips_a_credit_only_runner_up() -> None:
    # i_a 只在非信用维度领先（好评 1.0 对 0.6），i_b 只在信用上领先（92 对 85）
    items = [
        _item("item_a", price=50.0, credit_score=85.0, review_rate=1.0),
        _item("item_b", price=50.0, credit_score=92.0, review_rate=0.6),
    ]
    assert [entry.item.item_id for entry in rank(items)] == ["item_a", "item_b"]
    boosted = rank(items, profile_weights=[ProfileWeight(factor_code="CREDIT", weight=2.0)])
    assert [entry.item.item_id for entry in boosted] == ["item_b", "item_a"]


def test_none_mapped_factor_only_affects_reasons() -> None:
    plain = rank(DEMO_ITEMS)
    tagged = rank(DEMO_ITEMS, profile_weights=[ProfileWeight(factor_code="OCCUPATION", weight=1.5)])
    assert _shape(tagged) == _shape(plain), "映射 None 的因素不得改分数"
    assert all(any("OCCUPATION" in reason for reason in entry.reasons) for entry in tagged)


def test_reasons_are_transparent_chinese() -> None:
    ranked = {entry.item.item_id: entry for entry in rank(DEMO_ITEMS)}
    rice = ranked["item_food_rice_001"]
    text = "，".join(rice.reasons)
    assert "信用分 92" in text
    assert "溯源完整" in text
    assert "好评率" in text
    assert "价格" in text, "理由须给出价格相对位置"


def test_reason_states_below_threshold_credit_as_is() -> None:
    # 理由不得替未达阈值的候选「过关」（rank 是公开函数，可被任何数据集调用）
    low = rank([_item("item_low", credit_score=70.0)])[0]
    assert any("信用分 70" in reason and "低于" in reason for reason in low.reasons)


def test_to_candidate_dict_is_camel_case_per_openapi() -> None:
    entry = rank([_item("item_camel", price=59.9, credit_score=92.0)])[0]
    candidate = to_candidate_dict(entry)
    assert set(candidate) == CANDIDATE_KEYS
    assert candidate["itemId"] == "item_camel"
    assert candidate["price"] == 59.9, "价格原样透出，任何权重都不得改写"
    assert candidate["creditScore"] == 92.0
    assert candidate["traceComplete"] is True
    assert candidate["reviewRate"] == 0.9
    assert candidate["reasons"] == list(entry.reasons)


def test_ties_break_by_item_id() -> None:
    ranked = rank([_item("item_z"), _item("item_a")])
    assert [entry.item.item_id for entry in ranked] == ["item_a", "item_z"]
    assert ranked[0].score == ranked[1].score


def test_eligible_applies_three_conditions() -> None:
    items = [
        _item("item_ok", credit_score=88.0),
        _item("item_low_credit", credit_score=70.0),
        _item("item_broken_trace", credit_score=95.0, trace_complete=False),
        _item("item_off_sale", credit_score=95.0, on_sale=False),
    ]
    assert [item.item_id for item in eligible(items)] == ["item_ok"]
    assert [item.item_id for item in eligible(items, threshold=90)] == []
    assert [item.item_id for item in eligible(items, threshold=70)] == ["item_ok", "item_low_credit"]


def test_rank_on_empty_input() -> None:
    assert rank([]) == []
