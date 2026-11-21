"""两个 app 实例的限流器共享 Redis 配额（任务 10.2）。

默认跳过；`ASSIST_TEST_REDIS_URL` 指向真实 Redis（建议 db 11）。
不经过 HTTP/TestClient：直接取两个 `build_context()` 的 limiter，避免事件循环隔离
干扰，验证的仍是「两个 app 实例共用同一配额」这一行为。
"""

from __future__ import annotations

import os

import pytest
import redis

from assist.api.deps import build_context
from assist.core.errors import RateLimited

URL = os.getenv("ASSIST_TEST_REDIS_URL", "")

pytestmark = pytest.mark.skipif(
    not URL,
    reason="需要真实 Redis：设置 ASSIST_TEST_REDIS_URL=redis://127.0.0.1:6379/11",
)


@pytest.fixture(autouse=True)
def _clean_db():
    client = redis.Redis.from_url(URL, decode_responses=True)
    client.flushdb()
    yield
    client.flushdb()


def test_two_apps_share_ten_per_minute_quota() -> None:
    limiter_a = build_context({"ASSIST_REDIS_URL": URL}).limiter
    limiter_b = build_context({"ASSIST_REDIS_URL": URL}).limiter

    for index in range(10):
        (limiter_a if index % 2 == 0 else limiter_b).check("u-rate-1")

    with pytest.raises(RateLimited) as excinfo:
        limiter_a.check("u-rate-1")

    assert excinfo.value.code == 2004
    assert excinfo.value.http_status == 429
