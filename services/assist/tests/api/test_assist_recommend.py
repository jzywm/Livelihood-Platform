"""组 4 的 HTTP 面：recommend / guide（4.1 ~ 4.5）。"""

from fastapi.testclient import TestClient

from assist.main import create_app
from assist.port.catalog import CatalogItem
from assist.port.profile import ProfileWeight
from assist.provider.mock_catalog import DEMO_ITEMS, MockCatalog
from assist.provider.mock_profile import MockProfile

from tests.api.conftest import build_ctx

HEADERS = {"X-User-Id": "u-4001", "X-User-Role": "consumer", "X-User-Mfa": "false"}
OTHER = {"X-User-Id": "u-4002", "X-User-Role": "consumer", "X-User-Mfa": "false"}


def _client(ctx):
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def test_recommend_returns_eligible_candidates_with_reasons():
    client = _client(build_ctx())
    body = client.post("/assist/recommend", json={"category": "食材"}, headers=HEADERS).json()
    data = body["data"]
    assert body["code"] == 0
    assert data["insufficient"] is False
    assert len(data["candidates"]) == 10
    first = data["candidates"][0]
    assert {"itemId", "name", "price", "creditScore", "traceComplete", "reasons"} <= set(first)
    assert first["creditScore"] >= 80 and first["traceComplete"] is True
    assert first["reasons"], "理由不得为空（透明理由）"


def test_recommend_insufficient_is_reported_truthfully():
    client = _client(build_ctx())
    data = client.post("/assist/recommend", json={"category": "酒类"}, headers=HEADERS).json()["data"]
    assert data["insufficient"] is True
    assert data["candidates"] == []
    assert data["notice"]


def test_same_item_same_price_across_accounts():
    profile = MockProfile(weights={"u-4002": [ProfileWeight(factor_code="CREDIT", weight=2.0)]})
    plain = _client(build_ctx()).post("/assist/recommend", json={"category": "食材"}, headers=HEADERS).json()
    weighted = _client(build_ctx(profile=profile)).post(
        "/assist/recommend", json={"category": "食材"}, headers=OTHER
    ).json()
    plain_prices = {c["itemId"]: c["price"] for c in plain["data"]["candidates"]}
    for candidate in weighted["data"]["candidates"]:
        assert candidate["price"] == plain_prices[candidate["itemId"]], "同一商品对所有账号必须同价"


def test_guide_without_answers_returns_clarifications():
    client = _client(build_ctx())
    data = client.post("/assist/guide", json={"query": "帮我选个食用油"}, headers=HEADERS).json()["data"]
    assert len(data["clarifications"]) == 3
    assert all(item["skippable"] is True for item in data["clarifications"])
    assert data["comparisons"] == []
    assert {item["key"] for item in data["clarifications"]} == {"purpose", "budget", "recipient"}


def test_guide_with_answers_returns_at_most_five_comparisons():
    client = _client(build_ctx())
    payload = {"query": "帮我选", "answers": {"purpose": "食堂", "budget": "100 元以内", "recipient": "自己用"}}
    data = client.post("/assist/guide", json=payload, headers=HEADERS).json()["data"]
    assert data["clarifications"] == []
    comparisons = data["comparisons"]
    assert 1 <= len(comparisons) <= 5
    for item in comparisons:
        assert {"itemId", "name", "price", "creditScore", "traceComplete", "reviewRate", "reasons"} <= set(item)
        assert item["price"] <= 100


class _LiveCatalog:
    """live 数据源替身（仅用于快照对比；真实适配器不在本批范围内）。"""

    source = "live"

    def __init__(self, items: list[CatalogItem]) -> None:
        self._items = list(items)

    async def candidates(self, **kwargs) -> list[CatalogItem]:
        return list(self._items)


def test_recommend_response_adds_mode_fields_and_keeps_legacy_fields():
    # tasks 2.1：旧字段名与形态不变，新字段类型/取值正确。
    client = _client(build_ctx())
    body = client.post("/assist/recommend", json={"category": "食材"}, headers=HEADERS).json()
    data = body["data"]
    assert body["code"] == 0
    # 旧字段：不改名不删
    assert isinstance(data["candidates"], list) and data["candidates"]
    assert isinstance(data["insufficient"], bool)
    assert data["notice"] is None or isinstance(data["notice"], str)
    assert isinstance(data["candidates"][0]["reasons"], list)
    # 新字段：类型与枚举正确
    assert data["mode"] in {"PERSONALIZED", "GENERAL"}
    assert data["degraded"] is None or isinstance(data["degraded"], str)
    assert isinstance(data["demo"], bool) and data["demo"] is True
    assert isinstance(data["personalized"], bool)
    assert data["personalized"] is (data["mode"] == "PERSONALIZED")
    # 无画像权重 → 通用规则
    assert data["mode"] == "GENERAL"
    assert data["personalized"] is False
    assert not any("画像依据" in reason for c in data["candidates"] for reason in c["reasons"])


def test_recommend_mode_personalized_with_profile_weights():
    profile = MockProfile(
        weights={
            "u-4001": [
                ProfileWeight(
                    factor_code="CATEGORY_PREF",
                    weight=0.5,
                    evidence="习惯结论：CATEGORY_PREF · CAT_FOOD_GRAIN",
                )
            ]
        }
    )
    data = _client(build_ctx(profile=profile)).post(
        "/assist/recommend", json={"category": "食材"}, headers=HEADERS
    ).json()["data"]
    assert data["mode"] == "PERSONALIZED"
    assert data["personalized"] is True
    assert data["degraded"] is None
    assert all(
        any("品类匹配" in reason for reason in candidate["reasons"])
        for candidate in data["candidates"]
    )


def test_recommend_snapshot_differs_only_by_demo_across_catalog_sources():
    # tasks 3.2：同一请求在演示目录与 live 替身两种候选源下，响应只有 demo（与候选来源）变化。
    items = list(DEMO_ITEMS)
    demo_client = _client(build_ctx(catalog=MockCatalog(items=items)))
    live_client = _client(build_ctx(catalog=_LiveCatalog(items)))
    demo_data = demo_client.post(
        "/assist/recommend", json={"category": "食材"}, headers=HEADERS
    ).json()["data"]
    live_data = live_client.post(
        "/assist/recommend", json={"category": "食材"}, headers=HEADERS
    ).json()["data"]
    assert demo_data["demo"] is True
    assert live_data["demo"] is False
    demo_rest = {k: v for k, v in demo_data.items() if k != "demo"}
    live_rest = {k: v for k, v in live_data.items() if k != "demo"}
    assert demo_rest == live_rest
    # 旧字段形态同样不变
    assert set(demo_rest) >= {"candidates", "insufficient", "notice"}
