"""core.ratelimit 单测：按账号固定窗口阈值与 429+2004 语义（design G8）。"""

from __future__ import annotations

import pytest
from concurrent.futures import ThreadPoolExecutor

from assist.core.errors import RateLimited
from assist.core.ratelimit import (
    FixedWindowLimiter,
    RateLimitDecision,
    RateLimiter,
    RedisFixedWindowLimiter,
    RedisTokenBucketLimiter,
    TOKEN_BUCKET_KEY_PREFIX,
)


class FakeClock:
    """可推进的时钟替身：严禁 sleep 等真实窗口。"""

    def __init__(self, start: float = 1_700_000_000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


def test_default_threshold_not_stricter_than_gateway_ai_tier() -> None:
    limiter = FixedWindowLimiter()

    assert limiter.max_requests == 10
    assert limiter.window_seconds == 60


def test_ten_requests_allowed_eleventh_rejected() -> None:
    limiter = FixedWindowLimiter(clock=FakeClock())

    decisions = [limiter.check("acc_1001") for _ in range(10)]

    assert all(decision.allowed for decision in decisions)
    assert decisions[0] == RateLimitDecision(allowed=True, remaining=9)
    assert decisions[-1] == RateLimitDecision(allowed=True, remaining=0)

    rejected = limiter.check("acc_1001")
    assert rejected.allowed is False
    assert rejected.remaining == 0


def test_counter_resets_in_next_window() -> None:
    clock = FakeClock()
    limiter = FixedWindowLimiter(max_requests=2, window_seconds=60, clock=clock)
    assert limiter.check("acc_1001").allowed
    assert limiter.check("acc_1001").allowed
    assert limiter.check("acc_1001").allowed is False

    clock.advance(60)

    assert limiter.check("acc_1001") == RateLimitDecision(allowed=True, remaining=1)


def test_counter_isolated_per_account() -> None:
    limiter = FixedWindowLimiter(max_requests=1, clock=FakeClock())
    assert limiter.check("acc_1001").allowed
    assert limiter.check("acc_1001").allowed is False

    assert limiter.check("acc_2002").allowed


def test_reset_clears_all_counters() -> None:
    limiter = FixedWindowLimiter(max_requests=1, clock=FakeClock())
    assert limiter.check("acc_1001").allowed
    assert limiter.check("acc_1001").allowed is False

    limiter.reset()

    assert limiter.check("acc_1001").allowed


def test_rate_limiter_raises_ratelimited_with_429_and_code_2004() -> None:
    limiter = RateLimiter(FixedWindowLimiter(max_requests=1, clock=FakeClock()))
    limiter.check("acc_1001")

    with pytest.raises(RateLimited) as excinfo:
        limiter.check("acc_1001")

    error = excinfo.value
    assert error.code == 2004
    assert error.http_status == 429
    assert error.layer == "service"


def test_rate_limiter_layer_is_configurable() -> None:
    limiter = RateLimiter(
        FixedWindowLimiter(max_requests=1, clock=FakeClock()), layer="gateway"
    )
    limiter.check("acc_1001")

    with pytest.raises(RateLimited) as excinfo:
        limiter.check("acc_1001")

    assert excinfo.value.layer == "gateway"


def test_rate_limiter_passes_under_threshold() -> None:
    limiter = RateLimiter(FixedWindowLimiter(max_requests=2, clock=FakeClock()))

    limiter.check("acc_1001")
    limiter.check("acc_1001")


# ------------------------------------------- Redis 共享固定窗口（tasks 10.2）


class FakeRedisEval:
    """只仿真 limiter 用到的 EVAL：INCR + 首次 EXPIRE 的计数语义。

    这里验证的是「键构造 / 判定数学 / 多实例共享同一份存储」；Lua 在真实 Redis 上的原子语义
    由 `tests/integration/test_redis_limiter_metrics.py` 断言，不在单测里假装。
    """

    def __init__(self) -> None:
        self.counts: dict[str, int] = {}
        self.expires: dict[str, int] = {}

    def eval(self, script: str, numkeys: int, key: str, ttl: int) -> int:
        assert numkeys == 1
        assert "INCR" in script and "EXPIRE" in script
        count = self.counts.get(key, 0) + 1
        self.counts[key] = count
        if count == 1:
            self.expires[key] = int(ttl)
        return count


class FlakyRedisEval:
    """前 `fail_times` 次抛连接错误，之后委托给真存储（模拟 Redis 抖动后恢复）。"""

    def __init__(self, backend: FakeRedisEval, fail_times: int = 1) -> None:
        self._backend = backend
        self._remaining_failures = fail_times
        self.attempts = 0

    def eval(self, script: str, numkeys: int, key: str, ttl: int) -> int:
        self.attempts += 1
        if self._remaining_failures > 0:
            self._remaining_failures -= 1
            raise ConnectionError("redis down")
        return self._backend.eval(script, numkeys, key, ttl)


class BrokenRedisEval:
    """始终失败：验证降级路径不会把 Redis 故障变成 500，也不会无条件放行。"""

    def eval(self, *args, **kwargs):  # noqa: ANN002, ANN003
        raise ConnectionError("redis down")


def redis_limiter(
    client,
    *,
    max_requests: int = 10,
    window_seconds: int = 60,
    clock: FakeClock | None = None,
) -> RedisFixedWindowLimiter:
    return RedisFixedWindowLimiter(
        max_requests=max_requests,
        window_seconds=window_seconds,
        url="redis://test:6379/14",
        clock=clock or FakeClock(),
        client=client,
    )


def test_redis_limiter_default_threshold_matches_gateway_ai_tier() -> None:
    limiter = redis_limiter(FakeRedisEval())

    assert limiter.max_requests == 10
    assert limiter.window_seconds == 60


def test_redis_limiter_shares_quota_between_two_instances() -> None:
    server = FakeRedisEval()
    clock = FakeClock()
    first = redis_limiter(server, clock=clock)
    second = redis_limiter(server, clock=clock)

    decisions = [first.check("acc_1001") for _ in range(10)]
    assert all(decision.allowed for decision in decisions)
    assert decisions[0] == RateLimitDecision(allowed=True, remaining=9)
    assert decisions[-1] == RateLimitDecision(allowed=True, remaining=0)

    # 第 11 次从**另一个实例**进来也必须被同一个 Redis 计数拒绝
    assert second.check("acc_1001") == RateLimitDecision(allowed=False, remaining=0)
    assert first.check("acc_1001").allowed is False
    # 配额按账号隔离：别人的额度不受影响
    assert second.check("acc_2002").allowed is True


def test_redis_limiter_resets_at_utc_window_boundary() -> None:
    server = FakeRedisEval()
    clock = FakeClock()
    limiter = redis_limiter(server, max_requests=2, clock=clock)

    assert limiter.check("acc_1001").allowed
    assert limiter.check("acc_1001").allowed
    assert limiter.check("acc_1001").allowed is False

    clock.advance(60)  # 进入下一个窗口：键里的 window_index 变了

    assert limiter.check("acc_1001") == RateLimitDecision(allowed=True, remaining=1)
    assert len(server.counts) == 2, "窗口边界应换成新键，而不是沿用旧计数"


def test_redis_limiter_key_is_account_scoped_with_window_ttl() -> None:
    server = FakeRedisEval()
    clock = FakeClock()
    limiter = redis_limiter(server, clock=clock)

    limiter.check("acc_1001")

    index = int(clock.now // 60)
    (key,) = server.expires
    assert key == f"ratelimit:acc_1001:{index}"
    assert server.expires[key] == 60


def test_redis_limiter_degrades_to_local_window_without_silently_allowing(
    caplog,
) -> None:
    limiter = redis_limiter(BrokenRedisEval())

    with caplog.at_level("WARNING", logger="assist.core.ratelimit"):
        decisions = [limiter.check("acc_1001") for _ in range(10)]
        rejected = limiter.check("acc_1001")

    # 不静默放行：降级期间仍是同一阈值（10 过、11 拒），而不是 Redis 挂了就全放行
    assert all(decision.allowed for decision in decisions)
    assert rejected == RateLimitDecision(allowed=False, remaining=0)
    warnings = [
        record
        for record in caplog.records
        if record.name == "assist.core.ratelimit" and record.levelname == "WARNING"
    ]
    assert warnings, "降级必须留 WARNING 告警，不能无声降级"
    assert getattr(warnings[0], "backend", None) == "redis"
    assert getattr(warnings[0], "error", None) == "ConnectionError"


def test_redis_limiter_returns_to_shared_quota_after_recovery(caplog) -> None:
    server = FakeRedisEval()
    flaky = FlakyRedisEval(server, fail_times=1)
    limiter = redis_limiter(flaky)

    with caplog.at_level("WARNING", logger="assist.core.ratelimit"):
        first = limiter.check("acc_1001")  # 第 1 次失败 → 本地兜底
        second = limiter.check("acc_1001")  # 第 2 次恢复 → 走 Redis

    assert first.allowed is True
    assert second.allowed is True
    assert flaky.attempts == 2
    assert server.counts, "恢复后应重新使用 Redis 共享计数（无熔断残留）"


def test_redis_limiter_requires_url_without_injected_client() -> None:
    with pytest.raises(ValueError):
        RedisFixedWindowLimiter(max_requests=10, window_seconds=60, url="")


def test_rate_limiter_accepts_redis_backend_and_keeps_429_2004() -> None:
    server = FakeRedisEval()
    limiter = RateLimiter(redis_limiter(server))

    for _ in range(10):
        limiter.check("acc_1001")

    with pytest.raises(RateLimited) as excinfo:
        limiter.check("acc_1001")

    error = excinfo.value
    assert error.code == 2004
    assert error.http_status == 429
    assert error.layer == "service"


class RecordingEval:
    """记录令牌桶 Lua 调用的 Redis 替身（只校验键名，不做真实计数）。"""

    def __init__(self) -> None:
        self.keys: list[str] = []

    def eval(self, script, numkeys, key, *args):  # noqa: ANN001, ANN002, ANN003
        self.keys.append(key)
        return (1, 59)


def test_token_bucket_default_key_prefix_is_unchanged() -> None:
    redis = RecordingEval()
    limiter = RedisTokenBucketLimiter(60, 60, client=redis)
    limiter.check("acc_1")
    assert redis.keys == [f"{TOKEN_BUCKET_KEY_PREFIX}acc_1"]
    assert redis.keys == ["ratelimit:tb:acc_1"]


def test_token_bucket_key_prefix_isolates_recommend_bucket() -> None:
    """推荐档使用独立 Redis 键空间，不能与通用 AI 档共享同一账号桶。"""
    general_redis = RecordingEval()
    recommend_redis = RecordingEval()
    general = RedisTokenBucketLimiter(10, 60, client=general_redis)
    recommend = RedisTokenBucketLimiter(
        60, 60, client=recommend_redis, key_prefix="ratelimit:recommend:tb:"
    )
    general.check("acc_1")
    recommend.check("acc_1")
    assert general_redis.keys == ["ratelimit:tb:acc_1"]
    assert recommend_redis.keys == ["ratelimit:recommend:tb:acc_1"]
    assert general_redis.keys != recommend_redis.keys


def test_fixed_window_check_is_thread_safe() -> None:
    """W124：推荐路由把限流放到线程池执行后，固定窗口计数不得超发或漏计。"""
    limiter = FixedWindowLimiter(max_requests=1000, window_seconds=60, clock=FakeClock())

    with ThreadPoolExecutor(max_workers=16) as pool:
        decisions = list(pool.map(lambda _: limiter.check("acc_1001"), range(1000)))

    assert all(decision.allowed for decision in decisions)
    assert sum(1 for decision in decisions if not decision.allowed) == 0
    assert limiter.check("acc_1001").allowed is False, "第 1001 次必须被拒"
