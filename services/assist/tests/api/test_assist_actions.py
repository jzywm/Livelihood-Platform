"""组 3 的 HTTP 面：navigate / operate / quick-actions（3.1 / 3.2 / 3.3）。"""

import pytest
from fastapi.testclient import TestClient

from assist.main import create_app

from tests.api.conftest import build_ctx

CONSUMER = {"X-User-Id": "u-3001", "X-User-Role": "consumer", "X-User-Mfa": "false"}
REGULATOR = {"X-User-Id": "u-3002", "X-User-Role": "regulator", "X-User-Mfa": "false"}


def _client(ctx):
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def test_navigate_whitelisted_intent():
    client = _client(build_ctx())
    body = client.post("/assist/navigate", json={"intent": "complaint"}, headers=CONSUMER).json()
    assert body["code"] == 0
    assert body["data"]["route"] == "/complain/create"
    assert body["data"]["needConfirm"] is True
    assert body["data"]["confirmText"]
    assert body["data"]["title"] == "我要投诉"


def test_navigate_unknown_intent_returns_3006():
    client = _client(build_ctx())
    response = client.post("/assist/navigate", json={"intent": "no_such_intent"}, headers=CONSUMER)
    assert response.status_code == 404
    assert response.json()["code"] == 3006


def test_navigate_cross_role_returns_2002():
    client = _client(build_ctx())
    response = client.post("/assist/navigate", json={"intent": "complaint"}, headers=REGULATOR)
    assert response.status_code == 403
    assert response.json()["code"] == 2002


def test_operate_safe_action_highlights_button():
    client = _client(build_ctx())
    body = client.post("/assist/operate", json={"intent": "complaint"}, headers=CONSUMER).json()
    assert body["data"]["autoExecute"] is True
    assert body["data"]["route"] == "/complain/create"
    assert body["data"]["highlight"] == "#btn-submit-complaint"
    assert body["data"]["steps"] == []
    assert body["data"]["disclaimer"] == "平台助手生成，请以页面信息为准"


def test_operate_non_safe_action_returns_steps():
    client = _client(build_ctx())
    body = client.post("/assist/operate", json={"intent": "complaint_progress"}, headers=CONSUMER).json()
    assert body["data"]["autoExecute"] is False
    assert body["data"]["route"] is None
    assert len(body["data"]["steps"]) == 2
    assert all(step["no"] >= 1 and step["text"] for step in body["data"]["steps"])


def test_quick_actions_filtered_by_role():
    ctx = build_ctx()
    client = _client(ctx)
    consumer = client.get("/assist/quick-actions", headers=CONSUMER).json()["data"]["actions"]
    regulator = client.get("/assist/quick-actions", headers=REGULATOR).json()["data"]["actions"]
    consumer_intents = {card["intent"] for card in consumer}
    regulator_intents = {card["intent"] for card in regulator}
    assert "complaint" in consumer_intents
    assert "complaint" not in regulator_intents
    assert all({"key", "label", "intent"} <= set(card) for card in consumer + regulator)
