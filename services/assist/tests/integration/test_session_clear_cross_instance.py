"""跨实例清空会话真实联调（任务 10.5）：两个 AppContext 共享 Redis。

默认跳过；`ASSIST_TEST_REDIS_URL` 指向真实 Redis（建议 db 12）。
"""

from __future__ import annotations

import os

import pytest
import redis
from fastapi.testclient import TestClient

from assist.api.deps import build_context
from assist.main import create_app

URL = os.getenv("ASSIST_TEST_REDIS_URL", "")
HEADERS = {"X-User-Id": "u-9001", "X-User-Role": "consumer", "X-User-Mfa": "false"}

pytestmark = pytest.mark.skipif(
    not URL,
    reason="需要真实 Redis：设置 ASSIST_TEST_REDIS_URL=redis://127.0.0.1:6379/12",
)


@pytest.fixture(autouse=True)
def _clean_db():
    client = redis.Redis.from_url(URL, decode_responses=True)
    client.flushdb()
    yield
    client.flushdb()


def test_second_instance_clears_session_created_by_first() -> None:
    ctx_a = build_context({"ASSIST_REDIS_URL": URL, "ASSIST_INTERNAL_TOKEN": "t"})
    ctx_b = build_context({"ASSIST_REDIS_URL": URL, "ASSIST_INTERNAL_TOKEN": "t"})
    client_a = TestClient(create_app(ctx_a))
    client_b = TestClient(create_app(ctx_b))

    chat = client_a.post("/assist/chat", json={"message": "怎么投诉"}, headers=HEADERS)
    session_id = chat.json()["data"]["sessionId"]
    assert redis.Redis.from_url(URL).exists(f"sess:{session_id}")

    cleared = client_b.delete("/assist/session", headers=HEADERS)

    assert cleared.status_code == 200
    assert cleared.json()["data"]["status"] == "CLEARED"
    assert not redis.Redis.from_url(URL).exists(f"sess:{session_id}")
    assert not redis.Redis.from_url(URL).exists("sess:account:u-9001")
