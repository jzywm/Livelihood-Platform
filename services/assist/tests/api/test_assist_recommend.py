"""组 4 的 HTTP 面：recommend / guide（4.1 ~ 4.5）。"""

from fastapi.testclient import TestClient

from assist.main import create_app
from assist.port.profile import ProfileWeight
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
    assert len(data["candidates"]) == 3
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
