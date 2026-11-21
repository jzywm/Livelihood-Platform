"""清空会话（2.6）与回答评价（2.7）。"""

HEADERS = {"X-User-Id": "u-1001", "X-User-Role": "consumer", "X-User-Mfa": "false"}


def _client(ctx):
    from fastapi.testclient import TestClient
    from assist.main import create_app

    return TestClient(create_app(ctx), raise_server_exceptions=False)


def test_clear_session_after_chat():
    from tests.api.conftest import build_ctx

    client = _client(build_ctx())
    client.post("/assist/chat", json={"message": "怎么投诉一家店"}, headers=HEADERS)
    response = client.delete("/assist/session", headers=HEADERS)
    assert response.status_code == 200
    assert response.json()["data"]["status"] == "CLEARED"
    again = client.delete("/assist/session", headers=HEADERS)
    assert again.status_code == 404
    assert again.json()["code"] == 3006


def test_feedback_received_and_not_found():
    from tests.api.conftest import build_ctx

    client = _client(build_ctx())
    chat = client.post("/assist/chat", json={"message": "怎么投诉一家店"}, headers=HEADERS).json()
    message_id = chat["data"]["messageId"]
    ok_response = client.post(
        "/assist/feedback", json={"messageId": message_id, "useful": True, "comment": "电话13800138000"}, headers=HEADERS
    )
    assert ok_response.status_code == 200
    assert ok_response.json()["data"]["status"] == "RECEIVED"
    missing = client.post("/assist/feedback", json={"messageId": "msg_unknown", "useful": False}, headers=HEADERS)
    assert missing.status_code == 404
    assert missing.json()["code"] == 3006


def test_feedback_comment_too_long():
    from tests.api.conftest import build_ctx

    client = _client(build_ctx())
    chat = client.post("/assist/chat", json={"message": "怎么投诉一家店"}, headers=HEADERS).json()
    message_id = chat["data"]["messageId"]
    response = client.post(
        "/assist/feedback",
        json={"messageId": message_id, "useful": True, "comment": "字" * 501},
        headers=HEADERS,
    )
    assert response.status_code == 400
    assert response.json()["code"] == 1003
