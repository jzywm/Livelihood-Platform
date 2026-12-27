"""任务 6.1/6.2：脱敏聚合指标存储与内部只读接口（design G9；openapi x-external-interfaces）。

断言口径对齐 docs/openapi.yaml：
- GET /assist/internal/metrics 返回 date / intentHitRate / navigateSuccessRate / recommendAcceptRate（+ 可选 sampleCount）；
- 无内部 Token 或 Token 不匹配 → 2001（401）；无当日聚合 → 3006（404）；
- 指标只出脱敏聚合，字段集恰为 5 个聚合字段，不含个体明细。
"""

from __future__ import annotations

import datetime as dt
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.responses import JSONResponse

from assist.api import metrics as metrics_api
from assist.core.errors import AssistError, NotFound
from assist.core.metrics import (
    METRIC_WINDOW_DAYS,
    Counters,
    DailyMetrics,
    MetricsStore,
    RedisCounters,
    configure_counters,
    counters,
    utc_date,
)
from assist.core.trace import current_trace_id

BASE_TS = dt.datetime(2026, 11, 7, 3, 0, tzinfo=dt.timezone.utc).timestamp()
DAY = 86400.0
AGGREGATE_FIELDS = {
    "date",
    "intent_hit_rate",
    "navigate_success_rate",
    "recommend_accept_rate",
    "sample_count",
}


class Clock:
    """可推进的时钟：避免 sleep 等 TTL（与 MemorySessionStore 同手法）。"""

    def __init__(self, ts: float = BASE_TS) -> None:
        self.ts = ts

    def __call__(self) -> float:
        return self.ts

    def advance_days(self, days: float) -> None:
        self.ts += days * DAY


class RecordingBackend:
    """后端契约替身：get/set/delete 三个方法，记录写入的 key 与 ttl。"""

    def __init__(self) -> None:
        self.data: dict[str, object] = {}
        self.ttls: dict[str, float] = {}

    def get(self, key: str):
        return self.data.get(key)

    def set(self, key: str, value, ttl: float) -> None:
        self.data[key] = value
        self.ttls[key] = ttl

    def delete(self, key: str) -> None:
        self.data.pop(key, None)
        self.ttls.pop(key, None)


def sample(date: str = "2026-11-07") -> DailyMetrics:
    return DailyMetrics(
        date=date,
        intent_hit_rate=0.66,
        navigate_success_rate=0.92,
        recommend_accept_rate=0.31,
        sample_count=1240,
    )


# ---------------------------------------------------------------- Counters


def test_counters_accumulate_and_default_to_one() -> None:
    c = Counters()
    c.inc("navigate_total")
    c.inc("navigate_total", 4)
    assert c.get("navigate_total") == 5
    assert c.get("never_seen") == 0


def test_counters_snapshot_is_a_copy_and_reset_clears() -> None:
    c = Counters()
    c.inc("recommend_useful", 2)
    snap = c.snapshot()
    snap["recommend_useful"] = 999
    assert c.get("recommend_useful") == 2
    assert c.snapshot() == {"recommend_useful": 2}

    c.reset()
    assert c.snapshot() == {}


def test_counters_singleton_is_process_wide() -> None:
    assert counters() is counters()


def test_utc_date_formats_epoch_as_iso_day() -> None:
    assert utc_date(BASE_TS) == "2026-11-07"
    assert utc_date(BASE_TS + DAY) == "2026-11-08"


# ------------------------------------------------------------- MetricsStore


def test_metrics_store_put_get_latest_roundtrip() -> None:
    store = MetricsStore(clock=Clock())
    assert store.get("2026-11-07") is None
    assert store.latest() is None

    store.put(sample("2026-11-06"))
    store.put(sample("2026-11-07"))

    assert store.get("2026-11-07") == sample("2026-11-07")
    assert store.latest() == sample("2026-11-07")


def test_metrics_store_writes_namespaced_key_with_window_ttl() -> None:
    backend = RecordingBackend()
    store = MetricsStore(backend=backend, clock=Clock())
    store.put(sample("2026-11-07"))

    assert list(backend.data) == ["metrics:2026-11-07"]
    assert backend.ttls["metrics:2026-11-07"] == METRIC_WINDOW_DAYS * 86400


def test_metrics_store_prune_drops_entries_older_than_window() -> None:
    # 用不带 TTL 的后端：prune 正是为「后端未淘汰」的残留行兜底（Redis 版靠 TTL + 本方法双保险）
    backend = RecordingBackend()
    clock = Clock()
    store = MetricsStore(backend=backend, clock=clock)
    store.put(sample("2026-11-07"))

    clock.advance_days(31)  # now = 2026-12-08 → cutoff = 2026-11-08
    store.put(sample("2026-11-08"))  # 恰在窗口边界（刚产出）

    # 2026-11-07 早于 now-30 天 → 删；2026-11-08 恰在边界 → 留
    assert store.prune() == 1
    assert store.get("2026-11-07") is None
    assert store.get("2026-11-08") == sample("2026-11-08")


def test_metrics_store_prune_on_empty_store_returns_zero() -> None:
    assert MetricsStore(clock=Clock()).prune() == 0


def test_metrics_store_memory_backend_expires_after_ttl() -> None:
    clock = Clock()
    store = MetricsStore(clock=clock)
    store.put(sample("2026-11-07"))
    clock.advance_days(METRIC_WINDOW_DAYS + 1)
    assert store.get("2026-11-07") is None


def test_metrics_store_as_json_uses_camel_case_aggregate_fields() -> None:
    store = MetricsStore(clock=Clock())
    store.put(sample("2026-11-07"))

    payload = store.as_json("2026-11-07")

    assert payload == {
        "date": "2026-11-07",
        "intentHitRate": 0.66,
        "navigateSuccessRate": 0.92,
        "recommendAcceptRate": 0.31,
        "sampleCount": 1240,
    }


def test_metrics_store_as_json_defaults_to_latest_day() -> None:
    store = MetricsStore(clock=Clock())
    store.put(sample("2026-11-06"))
    store.put(sample("2026-11-07"))
    assert store.as_json()["date"] == "2026-11-07"


def test_metrics_store_as_json_without_data_raises_not_found() -> None:
    store = MetricsStore(clock=Clock())
    with pytest.raises(NotFound) as excinfo:
        store.as_json("2026-11-07")
    assert excinfo.value.code == 3006


def test_daily_metrics_has_exactly_five_aggregate_fields() -> None:
    assert set(DailyMetrics.__dataclass_fields__) == AGGREGATE_FIELDS


# ------------------------------------------------- 内部只读指标接口（6.2）


def build_client(store, token: str = "t-internal") -> SimpleNamespace:
    """最小装配：只挂内部指标路由，避免牵连整应用与外部依赖。"""

    ctx = SimpleNamespace(
        settings=SimpleNamespace(internal_token=token), metrics_store=store
    )
    app = FastAPI()
    app.state.ctx = ctx

    @app.exception_handler(AssistError)
    async def handle_assist_error(request, exc: AssistError):
        return JSONResponse(status_code=exc.http_status, content=exc.to_envelope(current_trace_id()))

    app.include_router(metrics_api.router)
    from fastapi.testclient import TestClient

    return SimpleNamespace(client=TestClient(app), ctx=ctx)


def test_internal_metrics_returns_aggregate_for_date() -> None:
    store = MetricsStore(clock=Clock())
    store.put(sample("2026-11-07"))
    client = build_client(store).client

    response = client.get(
        "/assist/internal/metrics",
        params={"date": "2026-11-07"},
        headers={"X-Internal-Token": "t-internal"},
    )

    assert response.status_code == 200
    body = response.json()
    assert body["code"] == 0
    assert body["data"] == {
        "date": "2026-11-07",
        "intentHitRate": 0.66,
        "navigateSuccessRate": 0.92,
        "recommendAcceptRate": 0.31,
        "sampleCount": 1240,
    }


def test_internal_metrics_without_token_is_2001() -> None:
    store = MetricsStore(clock=Clock())
    store.put(sample("2026-11-07"))
    client = build_client(store).client

    response = client.get("/assist/internal/metrics", params={"date": "2026-11-07"})

    assert response.status_code == 401
    assert response.json()["code"] == 2001


def test_internal_metrics_with_wrong_token_is_2001() -> None:
    store = MetricsStore(clock=Clock())
    store.put(sample("2026-11-07"))
    client = build_client(store).client

    response = client.get(
        "/assist/internal/metrics",
        params={"date": "2026-11-07"},
        headers={"X-Internal-Token": "nope"},
    )

    assert response.status_code == 401
    assert response.json()["code"] == 2001


def test_internal_metrics_for_unknown_date_is_3006() -> None:
    store = MetricsStore(clock=Clock())
    client = build_client(store).client

    response = client.get(
        "/assist/internal/metrics",
        params={"date": "2026-01-01"},
        headers={"X-Internal-Token": "t-internal"},
    )

    assert response.status_code == 404
    assert response.json()["code"] == 3006


def test_internal_metrics_without_store_is_degraded_5002() -> None:
    ctx = SimpleNamespace(settings=SimpleNamespace(internal_token="t-internal"))
    app = FastAPI()
    app.state.ctx = ctx

    @app.exception_handler(AssistError)
    async def handle_assist_error(request, exc: AssistError):
        return JSONResponse(status_code=exc.http_status, content=exc.to_envelope(current_trace_id()))

    app.include_router(metrics_api.router)
    from fastapi.testclient import TestClient

    response = TestClient(app).get(
        "/assist/internal/metrics", headers={"X-Internal-Token": "t-internal"}
    )

    assert response.status_code == 503
    assert response.json()["code"] == 5002


def test_configure_counters_switches_backend() -> None:
    """10.3：生产启动可把进程内计数器切到 Redis 多副本实现（测试后恢复）。"""
    original = counters()
    fake = Counters()
    try:
        configure_counters(fake)
        assert counters() is fake
    finally:
        configure_counters(original)


def test_redis_counters_inc_uses_single_lua_round_trip() -> None:
    """W124：HINCRBY + EXPIRE 合并为一次 eval，不再串行两次 Redis 往返。"""
    calls = []

    class FakeRedis:
        def eval(self, script, numkeys, key, name, n, ttl):
            calls.append((script, numkeys, key, name, n, ttl))
            return n

    client = FakeRedis()
    rc = RedisCounters(client=client, clock=lambda: BASE_TS, ttl_seconds=123)
    rc.inc("recommend_total", 2)

    assert len(calls) == 1
    script, numkeys, key, name, n, ttl = calls[0]
    assert "HINCRBY" in script and "EXPIRE" in script
    assert numkeys == 1
    assert key == f"metrics:counters:{utc_date(BASE_TS)}"
    assert (name, n, ttl) == ("recommend_total", 2, 123)
