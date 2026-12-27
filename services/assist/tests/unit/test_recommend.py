"""推荐服务（任务 4.2 / 4.3 / 4.5）：达标过滤、权重合成、如实提示与非竞价边界。

排序本身在 ranking 里（不重复实现）；这里断言服务的口径：只取达标候选、权重来自配置、
理由透明、同品同价、候选不足如实提示、响应无竞价字段、强监管品类给行政许可提示。
"""

from __future__ import annotations

from assist.core.config import ConfigStore
from assist.port.catalog import CatalogItem
from assist.port.profile import ProfileWeight
from assist.provider.mock_catalog import DEMO_ITEMS, MockCatalog, build_catalog
from assist.provider.mock_profile import MockProfile
from assist.service.ranking import DEFAULT_WEIGHTS
from assist.service.recommend import (
    DEGRADED_INSUFFICIENT,
    DEGRADED_PERSONALIZATION_OFF,
    DEGRADED_PROFILE_MISSING,
    INSUFFICIENT_NOTICE,
    MODE_GENERAL,
    MODE_PERSONALIZED,
    REGULATION_NOTICE,
    Recommender,
)

#: openapi.yaml components.schemas.Candidate 的字段全集（只允许这些）
CANDIDATE_KEYS = {
    "itemId",
    "name",
    "category",
    "price",
    "creditScore",
    "traceComplete",
    "reviewRate",
    "reasons",
    "reasonTraceIds",
}
#: 非竞价/不杀熟的结构红线：响应中不得出现付费位与销量类字段
BANNED_KEYS = {"paidRank", "adSlot", "topFee", "bidPrice", "salesVolume", "fakeSales", "soldCount"}
FOOD_IDS = {
    "item_food_rice_001",
    "item_food_oil_002",
    "item_flour_003",
    "item_food_egg_008",
    "item_food_noodle_009",
    "item_food_soy_010",
    "item_food_mushroom_011",
    "item_food_milk_012",
    "item_food_longrice_013",
    "item_food_beans_014",
}
FILTERED_IDS = {
    "item_food_low_004",  # 信用 70 < 80
    "item_food_broken_005",  # 溯源不完整
    "item_food_off_006",  # 下架
}


class _LiveCatalog:
    """live 数据源替身：只证明端口契约固定、切源不改对外字段。"""

    source = "live"

    def __init__(self, items: list[CatalogItem]) -> None:
        self._items = list(items)

    async def candidates(
        self,
        *,
        category: str | None = None,
        keyword: str | None = None,
        budget_min: float | None = None,
        budget_max: float | None = None,
        trusted_only: bool = False,
    ) -> list[CatalogItem]:
        return list(self._items)


async def test_only_qualified_candidates_are_returned() -> None:
    outcome = await Recommender(MockCatalog()).recommend("u-1", category="食材")
    ids = {candidate["itemId"] for candidate in outcome.candidates}
    assert len(outcome.candidates) == 10
    assert ids == FOOD_IDS
    assert not (ids & FILTERED_IDS), "信用 70 / 溯源不完整 / 下架三条都必须被过滤"
    assert outcome.insufficient is False
    assert outcome.notice is None


async def test_wine_category_is_insufficient_with_notice() -> None:
    outcome = await Recommender(MockCatalog()).recommend("u-1", category="酒类")
    assert outcome.candidates == []
    assert outcome.insufficient is True
    assert outcome.notice == INSUFFICIENT_NOTICE
    assert "放心" in outcome.notice and "调整筛选条件" in outcome.notice


async def test_same_item_same_price_across_accounts() -> None:
    profile = MockProfile(weights={"u-2": [ProfileWeight(factor_code="CREDIT", weight=2.0)]})
    plain = await Recommender(MockCatalog()).recommend("u-1", category="食材")
    weighted = await Recommender(MockCatalog(), profile=profile).recommend("u-2", category="食材")
    plain_prices = {candidate["itemId"]: candidate["price"] for candidate in plain.candidates}
    assert {c["itemId"] for c in weighted.candidates} == set(plain_prices)
    for candidate in weighted.candidates:
        assert candidate["price"] == plain_prices[candidate["itemId"]], "同一商品对所有人同价"


async def test_reasons_carry_credit_trace_and_review_keywords() -> None:
    outcome = await Recommender(MockCatalog()).recommend("u-1", category="食材")
    for candidate in outcome.candidates:
        text = "，".join(candidate["reasons"])
        assert candidate["reasons"], "理由不得为空（透明理由）"
        assert "信用分" in text and "溯源" in text and "好评率" in text


async def test_config_weights_drive_the_order() -> None:
    config = ConfigStore(
        {"assist.recommend.weights": {"credit": 100, "trace": 0, "price": 0, "review": 0}}
    )
    outcome = await Recommender(MockCatalog(), config=config).recommend("u-1", category="食材")
    # 只保留信用权重时，前 3 名按信用分 92 / 91 / 90 排列
    assert [c["itemId"] for c in outcome.candidates[:3]] == [
        "item_food_rice_001",  # 92
        "item_food_egg_008",  # 91
        "item_food_mushroom_011",  # 90
    ]


async def test_default_weights_are_used_without_config() -> None:
    recommender = Recommender(MockCatalog())
    assert recommender._weights() == DEFAULT_WEIGHTS


async def test_config_credit_threshold_can_make_result_insufficient() -> None:
    config = ConfigStore({"assist.recommend.weights": {"credit_threshold": 99}})
    outcome = await Recommender(MockCatalog(), config=config).recommend("u-1", category="食材")
    assert outcome.candidates == []
    assert outcome.insufficient is True and outcome.notice == INSUFFICIENT_NOTICE


async def test_trusted_only_narrows_to_trusted_suppliers() -> None:
    outcome = await Recommender(MockCatalog()).recommend("u-1", trusted_only=True)
    # 信用 ≥90 的达标商品：鸡蛋 91 / 香菇 90 / 五常大米 92
    assert {c["itemId"] for c in outcome.candidates} == {
        "item_food_egg_008",
        "item_food_mushroom_011",
        "item_food_rice_001",
    }


async def test_budget_is_passed_to_port() -> None:
    outcome = await Recommender(MockCatalog()).recommend("u-1", budget_max=50)
    assert outcome.candidates and all(c["price"] <= 50 for c in outcome.candidates)


async def test_limit_caps_candidates() -> None:
    outcome = await Recommender(MockCatalog()).recommend("u-1", category="食材", limit=1)
    assert len(outcome.candidates) == 1


async def test_profile_none_means_pure_rules() -> None:
    plain = await Recommender(MockCatalog()).recommend("u-1", category="食材")
    assert [c["itemId"] for c in plain.candidates] == [
        "item_food_egg_008",
        "item_food_soy_010",
        "item_food_noodle_009",
        "item_food_mushroom_011",
        "item_food_beans_014",
        "item_flour_003",
        "item_food_rice_001",
        "item_food_milk_012",
        "item_food_oil_002",
        "item_food_longrice_013",
    ]


async def test_switching_catalog_source_keeps_contract() -> None:
    items = [
        CatalogItem(
            item_id="item_live_001",
            name="真实源商品",
            category="食材",
            price=59.9,
            credit_score=92.0,
            trace_complete=True,
            review_rate=0.96,
        )
    ]
    from_mock = await Recommender(MockCatalog(items=items)).recommend("u-1")
    from_live = await Recommender(_LiveCatalog(items)).recommend("u-1")
    assert [set(candidate) for candidate in from_mock.candidates] == [CANDIDATE_KEYS]
    assert [set(candidate) for candidate in from_live.candidates] == [CANDIDATE_KEYS]


async def test_response_has_no_bidding_or_sales_fields() -> None:
    outcome = await Recommender(MockCatalog()).recommend("u-1", category="食材")
    for candidate in outcome.candidates:
        assert set(candidate) == CANDIDATE_KEYS
        assert not (set(candidate) & BANNED_KEYS), "非竞价：响应不得含付费位/销量字段"


async def test_regulated_category_returns_licence_notice() -> None:
    outcome = await Recommender(MockCatalog()).recommend("u-1", category="农资")
    assert outcome.notice is not None
    assert "不替代行政许可" in outcome.notice
    assert outcome.insufficient is True


async def test_every_regulated_category_carries_the_licence_notice() -> None:
    for category in ("农资", "医美"):
        outcome = await Recommender(MockCatalog()).recommend("u-1", category=category)
        assert outcome.notice is not None and REGULATION_NOTICE in outcome.notice
        assert "不替代行政许可" in outcome.notice


#: 两条同分候选（不同品类），用于验证 snapshot 对比只差 demo/候选来源。
def _snapshot_items() -> list[CatalogItem]:
    return [
        CatalogItem(
            item_id="item_snap_food",
            name="快照食材",
            category="食材",
            price=59.9,
            credit_score=92.0,
            trace_complete=True,
            review_rate=0.96,
        ),
        CatalogItem(
            item_id="item_snap_wine",
            name="快照酒类",
            category="酒类",
            price=128.0,
            credit_score=90.0,
            trace_complete=True,
            review_rate=0.90,
        ),
    ]


async def test_mode_general_when_profile_port_missing() -> None:
    # tasks 2.1：画像缺失 → 回退通用规则，mode=GENERAL、personalized=False、degraded 标来源。
    outcome = await Recommender(MockCatalog()).recommend("u-1", category="食材")
    assert outcome.mode == MODE_GENERAL
    assert outcome.personalized is False
    assert outcome.degraded == DEGRADED_PROFILE_MISSING


async def test_mode_general_when_profile_weights_are_empty() -> None:
    # 关闭个性化/未授权/样本不足 → PROFILE 返回空权重 → mode=GENERAL，且不出现画像依据。
    outcome = await Recommender(MockCatalog(), profile=MockProfile()).recommend(
        "u-1", category="食材"
    )
    assert outcome.mode == MODE_GENERAL
    assert outcome.personalized is False
    assert outcome.degraded == DEGRADED_PERSONALIZATION_OFF
    for candidate in outcome.candidates:
        assert not any("画像依据" in reason for reason in candidate["reasons"])


async def test_mode_personalized_when_profile_weights_present() -> None:
    profile = MockProfile(
        weights={
            "u-1": [
                ProfileWeight(
                    factor_code="CATEGORY_PREF",
                    weight=0.5,
                    evidence="习惯结论：CATEGORY_PREF · CAT_FOOD_GRAIN",
                )
            ]
        }
    )
    outcome = await Recommender(MockCatalog(), profile=profile).recommend("u-1", category="食材")
    assert outcome.mode == MODE_PERSONALIZED
    assert outcome.personalized is True
    assert outcome.degraded is None
    assert any(
        "命中偏好品类「食材」" in reason
        for candidate in outcome.candidates
        for reason in candidate["reasons"]
    )


async def test_insufficient_marks_degraded_when_personalized() -> None:
    # 候选不足是独立标记 insufficient=true；在无可画像是缺失码时 degraded=insufficient。
    profile = MockProfile(weights={"u-1": [ProfileWeight(factor_code="CREDIT", weight=1.5)]})
    outcome = await Recommender(MockCatalog(), profile=profile).recommend("u-1", category="酒类")
    assert outcome.insufficient is True
    assert outcome.mode == MODE_PERSONALIZED
    assert outcome.degraded == DEGRADED_INSUFFICIENT
    assert outcome.notice == INSUFFICIENT_NOTICE


async def test_demo_flag_follows_catalog_source_only() -> None:
    # tasks 3.2：demo=true 仅由候选来源决定（演示目录），不靠前端硬编码。
    demo = await Recommender(MockCatalog(items=_snapshot_items())).recommend("u-1")
    live = await Recommender(_LiveCatalog(_snapshot_items())).recommend("u-1")
    assert demo.demo is True
    assert live.demo is False


async def test_config_switch_changes_only_demo_and_catalog_source() -> None:
    # tasks 3.2：同一请求在 mock/live 两种配置（替换候选源实现）下，响应快照除 demo 外完全一致。
    live = _LiveCatalog(list(DEMO_ITEMS))
    mock_config = ConfigStore({"assist.switches": {"catalog_provider": "mock"}})
    live_config = ConfigStore({"assist.switches": {"catalog_provider": "live"}})
    from_mock = await Recommender(build_catalog(mock_config, live=live)).recommend(
        "u-1", category="食材"
    )
    from_live = await Recommender(build_catalog(live_config, live=live)).recommend(
        "u-1", category="食材"
    )
    assert from_mock.demo is True
    assert from_live.demo is False

    def _rest(outcome) -> tuple:
        return (
            outcome.candidates,
            outcome.insufficient,
            outcome.notice,
            outcome.mode,
            outcome.degraded,
            outcome.personalized,
        )

    assert _rest(from_mock) == _rest(from_live)
