"""Redis 限流与指标真实联调（任务 10.2 / 10.3）。

默认跳过；`ASSIST_TEST_REDIS_URL` 指向真实 Redis（建议 db 14）。
"""

from __future__ import annotations

import os
import time

import pytest
import redis

from assist.core.metrics import (
    METRIC_KEY_PREFIX,
    DailyMetrics,
    MetricsStore,
    RedisCounters,
    RedisMetricsBackend,
)
from assist.core.ratelimit import RedisFixedWindowLimiter, RedisTokenBucketLimiter

URL = os.getenv("ASSIST_TEST_REDIS_URL", "")

pytestmark = pytest.mark.skipif(
    not URL,
    reason="需要真实 Redis：设置 ASSIST_TEST_REDIS_URL=redis://127.0.0.1:6379/14",
)


@pytest.fixture(autouse=True)
def _clean_db():
    client = redis.Redis.from_url(URL, decode_responses=True)
    client.flushdb()
    yield
    client.flushdb()


def test_two_instances_share_rate_limit_quota() -> None:
    first = RedisFixedWindowLimiter(10, 60, URL)
    second = RedisFixedWindowLimiter(10, 60, URL)

    for _ in range(10):
        assert first.check("acc-1").allowed
    assert not second.check("acc-1").allowed, "第二个实例必须看到共享配额"

    key = redis.Redis.from_url(URL, decode_responses=True).keys("ratelimit:acc-1:*")
    assert key and redis.Redis.from_url(URL).ttl(key[0]) > 0


def test_token_bucket_two_instances_share_capacity() -> None:
    first = RedisTokenBucketLimiter(10, 60, URL)
    second = RedisTokenBucketLimiter(10, 60, URL)

    for index in range(10):
        (first if index % 2 == 0 else second).check("acc-tb")
    assert not second.check("acc-tb").allowed, "令牌桶容量也必须跨实例共享"


def test_limiter_falls_back_when_redis_fails() -> None:
    class BoomClient:
        def eval(self, *args, **kwargs):  # noqa: ANN002, ANN003
            raise ConnectionError("redis down")

    limiter = RedisFixedWindowLimiter(2, 60, URL, client=BoomClient())

    assert limiter.check("acc-2").allowed
    assert limiter.check("acc-2").allowed
    assert not limiter.check("acc-2").allowed, "降级后仍按同一阈值限流，不得放行"


def test_metrics_store_survives_restart() -> None:
    day = "2026-11-10"
    row = DailyMetrics(day, 0.5, 0.9, 0.3, 12)
    MetricsStore(RedisMetricsBackend(URL)).put(row)

    reloaded = MetricsStore(RedisMetricsBackend(URL)).get(day)

    assert reloaded == row
    ttl = redis.Redis.from_url(URL).ttl(f"{METRIC_KEY_PREFIX}{day}")
    assert 2_500_000 < ttl <= 2_592_000, f"指标行应保留约 30 天，实际 ttl={ttl}"


def test_redis_counters_aggregate_across_instances() -> None:
    first = RedisCounters(URL)
    second = RedisCounters(URL)

    first.inc("navigate_total")
    second.inc("navigate_total", 2)

    assert RedisCounters(URL).get("navigate_total") == 3
    assert first.snapshot()["navigate_total"] == 3


def test_metrics_ttl_is_thirty_days() -> None:
    backend = RedisMetricsBackend(URL)
    backend.set("metrics:probe", {"x": 1}, 30 * 86400)

    ttl = redis.Redis.from_url(URL).ttl("metrics:probe")
    assert 2_500_000 < ttl <= 2_592_000

    time.sleep(0)  # 保持与其他用例一致的真实 Redis 调用节奏
