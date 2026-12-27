"""澄清式导购（任务 4.4）：无 answers 给模板化追问，有 answers 给 ≤5 个透明对比。"""

from __future__ import annotations

from assist.port.catalog import CatalogItem
from assist.provider.mock_catalog import MockCatalog
from assist.service.guide import CLARIFY_TEMPLATES, Guide
from assist.service.recommend import RecommendOutcome, Recommender

COMPARISON_KEYS = {
    "itemId",
    "name",
    "price",
    "creditScore",
    "traceComplete",
    "reviewRate",
    "reasons",
}


def _item(index: int) -> CatalogItem:
    return CatalogItem(
        item_id=f"item_many_{index:03d}",
        name=f"批量商品 {index}",
        category="食材",
        price=50.0 + index,
        credit_score=90.0,
        trace_complete=True,
        review_rate=0.95,
    )


class _StubRecommender:
    """记录调用参数的替身：证明 guide 复用 Recommender，而不是自己再排一遍序。"""

    def __init__(self) -> None:
        self.calls: list[dict] = []

    async def recommend(self, account_id: str, **kwargs) -> RecommendOutcome:
        self.calls.append({"account_id": account_id, **kwargs})
        return RecommendOutcome(
            candidates=[
                {
                    "itemId": "item_stub_001",
                    "name": "替身商品",
                    "category": "食材",
                    "price": 88.0,
                    "creditScore": 91.0,
                    "traceComplete": True,
                    "reviewRate": 0.93,
                    "reasons": ["供应商信用分 91，溯源完整"],
                }
            ],
            insufficient=False,
            notice=None,
        )


def test_clarify_templates_are_three_and_skippable() -> None:
    assert len(CLARIFY_TEMPLATES) == 3
    assert [template["key"] for template in CLARIFY_TEMPLATES] == ["purpose", "budget", "recipient"]
    for template in CLARIFY_TEMPLATES:
        assert template["skippable"] is True
        assert template["question"].strip()
        assert template["options"], "模板化追问须给出可选项，前端才能一键回填"


async def test_no_answers_returns_clarifications_only() -> None:
    result = await Guide(Recommender(MockCatalog())).guide("u-1", query="帮我选个食用油")
    assert [item["key"] for item in result["clarifications"]] == [
        "purpose",
        "budget",
        "recipient",
    ]
    assert all(item["skippable"] is True for item in result["clarifications"])
    assert result["comparisons"] == []


async def test_blank_answers_are_treated_as_missing() -> None:
    guide = Guide(Recommender(MockCatalog()))
    for answers in (None, {}, {"purpose": "  ", "budget": ""}):
        result = await guide.guide("u-1", answers=answers)
        assert len(result["clarifications"]) == 3
        assert result["comparisons"] == []


async def test_answered_returns_at_most_five_comparisons_with_full_fields() -> None:
    guide = Guide(Recommender(MockCatalog()))
    result = await guide.guide(
        "u-1", query="帮我选", answers={"purpose": "食堂", "recipient": "自己用"}
    )
    assert result["clarifications"] == []
    comparisons = result["comparisons"]
    assert 1 <= len(comparisons) <= 5
    for comparison in comparisons:
        assert set(comparison) == COMPARISON_KEYS
        assert comparison["reasons"], "对比理由不得为空"


async def test_budget_answer_becomes_budget_max() -> None:
    guide = Guide(Recommender(MockCatalog()))
    narrow = await guide.guide("u-1", answers={"budget": "50 元以内"})
    # 演示池扩容后 50 元内达标食材有 6 条；guide 最多给 5 条对比（按价格从低到高）。
    assert [c["itemId"] for c in narrow["comparisons"]] == [
        "item_food_soy_010",
        "item_food_noodle_009",
        "item_food_egg_008",
        "item_food_beans_014",
        "item_food_mushroom_011",
    ]
    assert all(c["price"] <= 50 for c in narrow["comparisons"])


async def test_purpose_answer_becomes_keyword() -> None:
    guide = Guide(Recommender(MockCatalog()))
    result = await guide.guide("u-1", answers={"purpose": "大米"})
    assert [c["itemId"] for c in result["comparisons"]] == ["item_food_rice_001"]


async def test_comparisons_are_capped_at_five() -> None:
    catalog = MockCatalog(items=[_item(index) for index in range(1, 8)])
    result = await Guide(Recommender(catalog)).guide("u-1", answers={"purpose": "食堂"})
    assert len(result["comparisons"]) == 5


async def test_guide_delegates_to_recommender() -> None:
    stub = _StubRecommender()
    result = await Guide(stub).guide(
        "u-9", query="帮我选", answers={"purpose": "食堂", "budget": "100 元以内"}
    )
    assert len(stub.calls) == 1
    call = stub.calls[0]
    assert call["account_id"] == "u-9"
    assert call["budget_max"] == 100
    assert call["limit"] == 5, "对比上限 5 由 guide 收口"
    assert "食堂" in call["keyword"]
    assert [c["itemId"] for c in result["comparisons"]] == ["item_stub_001"]


async def test_clarifications_are_returned_as_copies() -> None:
    guide = Guide(Recommender(MockCatalog()))
    first = await guide.guide("u-1")
    first["clarifications"][0]["options"].append("被改坏")
    second = await guide.guide("u-1")
    assert "被改坏" not in second["clarifications"][0]["options"]
