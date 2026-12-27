"""候选端口与演示数据（任务 4.1）：数据齐全、返回副本、调用计数、预算过滤。

演示数据必须覆盖 design G4 与 tasks 4.1 的四个场景：达标 10 条（含原 3 条）/ 信用 70 /
溯源不完整 / 下架各 1 条，外加一个「全部不达标」的品类用于 insufficient 断言。
达标 10 条同时支撑 AC-09 的 ≥10 条演示候选（tasks 3.3）。
"""

from __future__ import annotations

from dataclasses import fields

import pytest

from assist.port.catalog import CandidateProvider, CatalogItem, CatalogPort
from assist.provider.mock_catalog import (
    DEMO_ITEMS,
    PROVIDER_SWITCH_KEY,
    MockCatalog,
    build_catalog,
)
from assist.service.ranking import eligible


def test_demo_items_cover_required_scenarios() -> None:
    # ①13 条食材中 10 条达标（原 3 条 + tasks 3.3 新增 7 条）+ ②信用 70 + ③溯源不完整 +
    # ④下架 = 13 条；另有酒类 1 条全部不达标，共 14 条
    assert len(DEMO_ITEMS) == 14
    food = [item for item in DEMO_ITEMS if item.category == "食材"]
    qualified = eligible(DEMO_ITEMS)
    assert len(qualified) >= 10, "默认演示池须满足 AC-09 的 ≥10 条达标候选"
    assert {
        "item_food_rice_001",
        "item_food_oil_002",
        "item_flour_003",
    } <= {item.item_id for item in qualified}, "原 3 条达标商品必须保留"
    assert {item.item_id for item in qualified} == {
        item.item_id for item in food if item.trace_complete and item.on_sale and item.credit_score >= 80
    }
    assert any(item.credit_score == 70 for item in DEMO_ITEMS), "需一条信用 70 供阈值过滤"
    assert any(not item.trace_complete for item in DEMO_ITEMS), "需一条溯源不完整供过滤"
    assert any(not item.on_sale for item in DEMO_ITEMS), "需一条下架供过滤"
    wine = [item for item in DEMO_ITEMS if item.category == "酒类"]
    assert len(wine) == 1 and wine[0].credit_score < 80, "酒类须全部不达标，用于 insufficient"


def test_item_fields_match_erd_65() -> None:
    assert [field.name for field in fields(CatalogItem)] == [
        "item_id",
        "name",
        "category",
        "price",
        "credit_score",
        "trace_complete",
        "review_rate",
        "on_sale",
    ]


def test_demo_source_is_marked() -> None:
    # 演示数据必须可区分（spec「演示数据可标注」），真实数据源实现不得沿用该标记
    assert MockCatalog().source == "mock"


def test_port_alias_keeps_design_naming() -> None:
    assert CandidateProvider is CatalogPort


async def test_candidates_returns_copy() -> None:
    catalog = MockCatalog()
    first = await catalog.candidates()
    assert len(first) == len(DEMO_ITEMS)
    first.clear()
    assert len(await catalog.candidates()) == len(DEMO_ITEMS), "调用方改返回值不得改内部状态"


async def test_calls_counter() -> None:
    catalog = MockCatalog()
    assert catalog.calls == 0
    await catalog.candidates()
    await catalog.candidates(category="食材")
    assert catalog.calls == 2


async def test_budget_filter() -> None:
    catalog = MockCatalog()
    items = await catalog.candidates(budget_min=50, budget_max=70)
    assert items and all(50 <= item.price <= 70 for item in items)
    assert {item.item_id for item in items} == {"item_food_rice_001", "item_food_broken_005"}


async def test_budget_min_only_and_max_only() -> None:
    catalog = MockCatalog()
    cheap = await catalog.candidates(budget_max=45)
    assert cheap and all(item.price <= 45 for item in cheap)
    pricey = await catalog.candidates(budget_min=100)
    assert pricey and all(item.price >= 100 for item in pricey)


async def test_category_filter() -> None:
    catalog = MockCatalog()
    food = await catalog.candidates(category="食材")
    assert len(food) == 13 and all(item.category == "食材" for item in food)


async def test_keyword_filter_matches_name() -> None:
    catalog = MockCatalog()
    hit = await catalog.candidates(keyword="大米")
    assert [item.item_id for item in hit] == ["item_food_rice_001"]


async def test_keyword_miss_keeps_demo_data_usable() -> None:
    # 演示数据只有 14 条：口语化关键词（如「食堂」）不命中时不做硬过滤，否则演示必空
    catalog = MockCatalog()
    assert len(await catalog.candidates(keyword="食堂")) == len(DEMO_ITEMS)


async def test_trusted_only_filters_by_credit() -> None:
    catalog = MockCatalog()
    trusted = await catalog.candidates(trusted_only=True)
    assert trusted and all(item.credit_score >= 90 for item in trusted)


async def test_custom_items_replace_demo_data() -> None:
    catalog = MockCatalog(items=[DEMO_ITEMS[0]])
    assert [item.item_id for item in await catalog.candidates()] == ["item_food_rice_001"]


class _FakeStore:
    """鸭子类型配置源：只提供 get(key, default)。"""

    def __init__(self, switches: dict[str, object]) -> None:
        self._switches = switches

    def get(self, key: str, default: object = None) -> object:
        return self._switches if key == "assist.switches" else default


def test_provider_switch_key_is_pinned() -> None:
    # 键名与装配层（api/deps.py 读 assist.switches.catalog_provider）必须一致，防止各写一套
    assert PROVIDER_SWITCH_KEY == "assist.switches.catalog_provider"


def test_build_catalog_defaults_to_demo_data() -> None:
    assert isinstance(build_catalog(), MockCatalog)
    assert isinstance(build_catalog(_FakeStore({})), MockCatalog)
    assert isinstance(build_catalog(_FakeStore({"catalog_provider": "mock"})), MockCatalog)


def test_build_catalog_switches_to_injected_live_source() -> None:
    live = MockCatalog(items=[DEMO_ITEMS[0]])
    chosen = build_catalog(_FakeStore({"catalog_provider": "live"}), live=live)
    assert chosen is live


def test_build_catalog_refuses_live_without_implementation() -> None:
    with pytest.raises(NotImplementedError):
        build_catalog(_FakeStore({"catalog_provider": "live"}))


def test_build_catalog_falls_back_on_unknown_value() -> None:
    assert isinstance(build_catalog(_FakeStore({"catalog_provider": "prod?"})), MockCatalog)
