"""健康检查与 traceId 透传（任务 1.1 冒烟 + 1.3 入向透传）。"""

from fastapi.testclient import TestClient


def test_health_ok(client: TestClient):
    response = client.get("/assist/health")
    assert response.status_code == 200
    body = response.json()
    assert body["code"] == 0
    assert body["data"]["status"] == "ok"
    assert body["data"]["service"] == "assist"
    assert body["traceId"]


def test_trace_id_reused_from_incoming_header(ctx):
    from assist.main import create_app

    client = TestClient(create_app(ctx))
    response = client.get("/assist/health", headers={"X-Trace-Id": "abc12345deadbeef"})
    assert response.headers["X-Trace-Id"] == "abc12345deadbeef"
    assert response.json()["traceId"] == "abc12345deadbeef"


def test_missing_identity_returns_2001(client: TestClient):
    response = client.post("/assist/chat", json={"message": "怎么投诉"})
    assert response.status_code == 401
    assert response.json()["code"] == 2001
