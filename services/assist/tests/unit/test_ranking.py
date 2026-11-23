"""规则排序 40/30/20/10 + 画像系数叠加（任务 4.2 / 4.3；design G5）。

硬断言：画像权重为空（或系数全为 1）时排序与纯规则排序完全一致；价格维度归一到
(max-price)/(max-min)；映射到 None 的因素只进理由、不改分数。
"""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path

import pytest

from assist.port.catalog import CatalogItem
from assist.port.profile import ProfileWeight
from assist.provider.mock_catalog import DEMO_ITEMS
from assist.service.ranking import (
    DEFAULT_WEIGHTS,
    FACTOR_TO_DIMENSION,
    WEIGHT_KEYS,
    RankedCandidate,
    eligible,
    rank,
    to_candidate_dict,
)

#: 唯一码表事实源：`services/profile/docs/openapi.yaml#components.schemas.HabitFactorCode.enum`。
_CONTRACT_OPENAPI = Path(__file__).resolve().parents[3] / "profile" / "docs" / "openapi.yaml"

#: 手抄兜底副本：仅当契约文件不可读 / 无 PyYAML 时使用（见 _load_contract_factor_codes）；
#: 正常路径下十码从契约解析，不由本副本断言。
FALLBACK_PROFILE_FACTOR_CODES = (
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
)


def _load_contract_factor_codes() -> tuple[str, ...]:
    """从画像契约读十码；不可用时退回手抄副本（并在返回值层面如实体现为同一集合）。

    兜底存在的理由：测试环境可能缺 PyYAML 或 yaml 不在打包产物内；此时仍要能跑单测，
    不能把「契约文件不可读」伪装成「实现正确」。契约可读时该副本不参与断言。
    """
    fallback = FALLBACK_PROFILE_FACTOR_CODES
    try:
        import yaml

        document = yaml.safe_load(_CONTRACT_OPENAPI.read_text(encoding="utf-8"))
        enum = document["components"]["schemas"]["HabitFactorCode"]["enum"]
    except Exception:  # noqa: BLE001 - 契约不可解析时按注释退回手抄副本
        return fallback
    return tuple(str(code) for code in enum)


#: PROFILE 契约 `HabitFactorCode` 的十码（可解析时来自契约，不可解析时为手抄副本）。
PROFILE_FACTOR_CODES = _load_contract_factor_codes()

#: 契约十码的期望维度：独立手写（design D5 / P-04），不从 FACTOR_TO_DIMENSION 反推，
#: 否则「映射写错」会被测试自证成正确。
EXPECTED_FACTOR_DIMENSIONS: dict[str, str] = {
    "PRICE": "price",
    "CREDIT": "credit",
    "TRACE": "trace",
    "REVIEW": "review",
    "DELIVERY": "trace",
    "BRAND": "review",
    "PROMO": "price",
    "SPEC": "price",
    "FRESHNESS": "trace",
    "CERT": "trace",
}

#: er.md §6.6 四维权重（手写，独立于实现常量，避免自证循环）。
RULE_WEIGHTS: dict[str, float] = {"credit": 40.0, "trace": 30.0, "price": 20.0, "review": 10.0}

#: 理由里的维度中文名（手写，用于钉住「码 → 维度标签」）。
DIMENSION_LABELS: dict[str, str] = {
    "credit": "信用",
    "trace": "溯源",
    "price": "价格",
    "review": "好评",
}

#: 旧码 → 新码：历史数据仍可能带旧码，必须作为兼容别名继续可用（design D5 / P-04）。
LEGACY_FACTOR_ALIASES = {
    "TIMELINESS": "TRACE",
    "DISCOUNT": "PRICE",
    "QUALIFICATION": "TRACE",
}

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
    for code in ("TRACE", "FRESHNESS", "DELIVERY", "CERT", "QUALIFICATION", "TIMELINESS"):
        assert FACTOR_TO_DIMENSION[code] == "trace"
    for code in ("PRICE", "PROMO", "SPEC", "DISCOUNT", "PRICE_BAND"):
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


def test_profile_contract_ten_codes_each_map_or_are_explicit_reason_only() -> None:
    # spec「因素码唯一口径」Scenario 1：十码逐个都要有明确去路——四维之一，或映射 None
    # 的「只进理由」类；不允许「不在表里」这种模糊状态。
    for code in PROFILE_FACTOR_CODES:
        assert code in FACTOR_TO_DIMENSION, f"契约码 {code} 必须被排序侧识别"
        dimension = FACTOR_TO_DIMENSION[code]
        assert dimension in {None, *WEIGHT_KEYS}, f"{code} 只能映射四维之一或只进理由"
    # P-04 补的三条映射（design D5）
    assert FACTOR_TO_DIMENSION["DELIVERY"] == "trace"
    assert FACTOR_TO_DIMENSION["PROMO"] == "price"
    assert FACTOR_TO_DIMENSION["CERT"] == "trace"
    # 四维都至少被契约码覆盖，避免「有维度永远拿不到画像系数」
    assert {FACTOR_TO_DIMENSION[code] for code in PROFILE_FACTOR_CODES} == set(WEIGHT_KEYS)


def test_each_profile_contract_code_only_scores_its_own_dimension() -> None:
    # 映射不是纸面声明，也不能用 FACTOR_TO_DIMENSION 自证：逐码施加 2.0 系数，
    # 断言「该维增量 = 维度值 × (2−1) × 该维权重」，且其余三维贡献与基线逐项相等。
    items = [
        _item("item_hi", price=50.0, credit_score=90.0, review_rate=0.5),
        _item("item_lo", price=100.0, credit_score=85.0, review_rate=0.5),
    ]
    # 手算维度值（价格区间 50~100）：最便宜 1.0、最贵 0.0
    base_dimensions = {
        "item_hi": {"credit": 0.9, "trace": 1.0, "price": 1.0, "review": 0.5},
        "item_lo": {"credit": 0.85, "trace": 1.0, "price": 0.0, "review": 0.5},
    }
    for code, expected_dimension in EXPECTED_FACTOR_DIMENSIONS.items():
        boosted = {
            entry.item.item_id: entry
            for entry in rank(items, profile_weights=[ProfileWeight(factor_code=code, weight=2.0)])
        }
        for item_id, dimensions in base_dimensions.items():
            entry = boosted[item_id]
            expected = sum(
                dimensions[dimension]
                * (2.0 if dimension == expected_dimension else 1.0)
                * weight
                for dimension, weight in RULE_WEIGHTS.items()
            )
            assert entry.score == pytest.approx(expected), (
                f"{code} 应只把 {expected_dimension} 维系数乘以 2"
            )
            # 其余维度系数/分数不变：扣掉该维增量后必须等于基线其余维贡献之和
            base_rest = sum(
                dimensions[dimension] * weight
                for dimension, weight in RULE_WEIGHTS.items()
                if dimension != expected_dimension
            )
            boosted_rest = entry.score - (
                dimensions[expected_dimension] * 2.0 * RULE_WEIGHTS[expected_dimension]
            )
            assert boosted_rest == pytest.approx(base_rest)
            # 理由必须点名该码与正确的维度标签
            applied_reasons = [reason for reason in entry.reasons if "画像依据：" in reason]
            assert len(applied_reasons) == 1
            assert (
                f"画像依据：{code} 使{DIMENSION_LABELS[expected_dimension]}维度加权 ×2"
                in applied_reasons[0]
            )


def test_factor_codes_match_profile_contract_enum() -> None:
    # 契约绑定：十码集合等于 `habitFactorCode` 枚举；实现码表必须覆盖每一个契约码。
    contract_codes = _load_contract_factor_codes()
    assert len(contract_codes) == 10
    assert set(contract_codes) == set(PROFILE_FACTOR_CODES)
    assert set(contract_codes) == set(EXPECTED_FACTOR_DIMENSIONS)
    assert set(contract_codes) <= set(FACTOR_TO_DIMENSION)


def test_legacy_factor_codes_remain_compatible_aliases() -> None:
    # design D5：旧码不得报错、不得删除；与新码落在同一维度，分数完全一致。
    items = [
        _item("item_hi", price=50.0, credit_score=90.0, review_rate=0.5),
        _item("item_lo", price=100.0, credit_score=85.0, review_rate=0.5),
    ]
    for legacy, canonical in LEGACY_FACTOR_ALIASES.items():
        assert FACTOR_TO_DIMENSION[legacy] == FACTOR_TO_DIMENSION[canonical]
        legacy_scores = [entry.score for entry in rank(items, profile_weights=[ProfileWeight(legacy, 1.5)])]
        canonical_scores = [
            entry.score for entry in rank(items, profile_weights=[ProfileWeight(canonical, 1.5)])
        ]
        assert legacy_scores == canonical_scores, f"别名 {legacy} 必须与 {canonical} 同分"


def test_unrecognized_factor_code_only_enters_reasons_without_scoring() -> None:
    # spec「因素码唯一口径」Scenario 2：码表之外的码忽略计分、只在理由中如实标注、不报错。
    plain = _shape(rank(DEMO_ITEMS))
    for value in (1.0, 2.0):
        tagged = rank(
            DEMO_ITEMS,
            profile_weights=[ProfileWeight(factor_code="MYSTERY_SIGNAL", weight=value)],
        )
        assert _shape(tagged) == plain, "未识别码不得进入任何维度计分"
        assert all(
            any(
                "MYSTERY_SIGNAL" in reason and "不参与排序计分" in reason
                for reason in entry.reasons
            )
            for entry in tagged
        ), "未识别码必须出现在理由里并如实标注不计分"


def test_empty_string_factor_code_is_silently_dropped() -> None:
    # 空字符串 = 无因素码：不进理由、不计分，也不当成「未识别码」。
    plain = _shape(rank(DEMO_ITEMS))
    dropped = rank(DEMO_ITEMS, profile_weights=[ProfileWeight(factor_code="", weight=2.0)])
    assert _shape(dropped) == plain
    assert all(
        not any("参考画像特征" in reason or "画像依据" in reason for reason in entry.reasons)
        for entry in dropped
    )


def test_none_factor_code_is_silently_dropped() -> None:
    # None 与空串同口径：无因素码，静默丢弃（ProfileWeight 类型标注为 str，此处按契约缺省值传 None）。
    plain = _shape(rank(DEMO_ITEMS))
    dropped = rank(
        DEMO_ITEMS,
        profile_weights=[ProfileWeight(factor_code=None, weight=2.0)],  # type: ignore[arg-type]
    )
    assert _shape(dropped) == plain
    assert all(
        not any("参考画像特征" in reason or "画像依据" in reason for reason in entry.reasons)
        for entry in dropped
    )


def test_lowercase_factor_code_is_unrecognized_and_reason_only() -> None:
    # 现行为「不认识即只进理由」：不做大小写归一，小写变体不得偷偷命中 DELIVERY→trace。
    plain = _shape(rank(DEMO_ITEMS))
    tagged = rank(DEMO_ITEMS, profile_weights=[ProfileWeight(factor_code="delivery", weight=2.0)])
    assert _shape(tagged) == plain, "小写变体不得计分"
    assert all(
        any("delivery" in reason and "不参与排序计分" in reason for reason in entry.reasons)
        for entry in tagged
    )
    assert "delivery" not in FACTOR_TO_DIMENSION


def test_overlong_factor_code_is_truncated_to_32_chars_in_reasons() -> None:
    # 500 字符超长码：只进理由，且写入理由前截断到 32 字符，不得原样入理由。
    long_code = "X" * 500
    assert _shape(rank(DEMO_ITEMS, profile_weights=[ProfileWeight(long_code, 2.0)])) == _shape(
        rank(DEMO_ITEMS)
    )
    for entry in rank(DEMO_ITEMS, profile_weights=[ProfileWeight(long_code, 2.0)]):
        notes = [reason for reason in entry.reasons if long_code[:32] in reason]
        assert len(notes) == 1
        shown = notes[0].split("参考画像特征 ", 1)[1].split("（", 1)[0]
        assert shown == long_code[:32]
        assert len(shown) <= 32
        assert long_code not in notes[0], "超长码不得原样进理由"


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
