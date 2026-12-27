"""推荐读路径独立限流：60 次/60 秒，不与 AI 档 10 次/分钟共桶（PRD 33 R6 / AC-21）。"""

from __future__ import annotations

import asyncio
import json
import threading
from dataclasses import replace

import httpx
from fastapi.testclient import TestClient

from assist.api.deps import _build_account_limiter
from assist.core.config import Settings
from assist.core.config_source import FileConfigSource
from assist.core.ratelimit import FixedWindowLimiter, RateLimiter
from assist.main import create_app

from tests.api.conftest import build_ctx

HEADERS = {"X-User-Id": "u-9001", "X-User-Role": "consumer", "X-User-Mfa": "false"}
RECOMMEND_PAYLOAD = {"category": "食材"}
GUIDE_PAYLOAD = {"query": "帮我选个食用油"}


def _client(ctx):
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def test_recommend_eleventh_request_is_not_rate_limited():
    """第 11 次 recommend 不再命中通用 10/60 桶。"""
    client = _client(build_ctx(recommend_clock=lambda: 0.0))
    outcomes = []
    for _ in range(11):
        response = client.post("/assist/recommend", json=RECOMMEND_PAYLOAD, headers=HEADERS)
        outcomes.append((response.status_code, response.json()["code"]))
    assert outcomes == [(200, 0)] * 11


def test_four_concurrent_recommends_after_ten_are_not_rate_limited():
    """已发 10 次后 4 并发 recommend 全部 200，0 个 429/2004。"""
    ctx = build_ctx(recommend_clock=lambda: 0.0)

    async def _run():
        transport = httpx.ASGITransport(app=create_app(ctx))
        async with httpx.AsyncClient(transport=transport, base_url="http://assist.test") as client:
            serial = [
                await client.post("/assist/recommend", json=RECOMMEND_PAYLOAD, headers=HEADERS)
                for _ in range(10)
            ]
            concurrent = await asyncio.gather(
                *(
                    client.post("/assist/recommend", json=RECOMMEND_PAYLOAD, headers=HEADERS)
                    for _ in range(4)
                )
            )
        return serial, concurrent

    serial, concurrent = asyncio.run(_run())
    serial_outcomes = [(r.status_code, r.json()["code"]) for r in serial]
    concurrent_outcomes = [(r.status_code, r.json()["code"]) for r in concurrent]
    assert serial_outcomes == [(200, 0)] * 10
    assert concurrent_outcomes == [(200, 0)] * 4
    assert sum(1 for status, code in concurrent_outcomes if status == 429 or code == 2004) == 0


def test_guide_eleventh_request_still_rate_limited():
    """/assist/guide 仍走通用 AI 档 10/60，第 11 次必须 429 + 2004。"""
    ctx = build_ctx()
    # 注入固定时钟，避免用例恰好跨过 60 秒窗口边界产生抖动。
    ctx.limiter = RateLimiter(FixedWindowLimiter(10, 60, clock=lambda: 0.0))
    client = _client(ctx)
    outcomes = []
    for _ in range(10):
        response = client.post("/assist/guide", json=GUIDE_PAYLOAD, headers=HEADERS)
        outcomes.append((response.status_code, response.json()["code"]))
    assert outcomes == [(200, 0)] * 10

    rejected = client.post("/assist/guide", json=GUIDE_PAYLOAD, headers=HEADERS)
    assert rejected.status_code == 429
    assert rejected.json()["code"] == 2004


def test_missing_recommend_switches_falls_back_to_sixty_and_warns(tmp_path, caplog):
    """配置整体替换为缺失 recommend 键时回落 60/60、记 WARN，并实际按 60 放行。"""
    config_file = tmp_path / "assist.json"
    config_file.write_text(json.dumps({"assist.switches": {}}), encoding="utf-8")

    with caplog.at_level("WARNING", logger="assist.api.deps"):
        ctx = build_ctx(
            recommend_rate_limit_max=2,
            recommend_clock=lambda: 0.0,
            config_source=FileConfigSource(config_file),
        )

    assert ctx.recommend_rate_limits == (60, 60)
    events = [
        record
        for record in caplog.records
        if record.levelname == "WARNING"
        and getattr(record, "event", "") == "assist.ratelimit.recommend.fallback"
    ]
    assert events, "缺失回落必须记 WARNING"
    assert "recommend_rate_limit_max:missing" in events[-1].issues

    client = _client(ctx)
    for _ in range(11):
        response = client.post("/assist/recommend", json=RECOMMEND_PAYLOAD, headers=HEADERS)
        assert response.status_code == 200 and response.json()["code"] == 0


def test_recommend_rate_limit_hot_reload_takes_effect(tmp_path):
    """配置中心热更新 recommend 阈值后，下一个请求即按新阈值判定。"""
    config_file = tmp_path / "assist.json"
    config_file.write_text(
        json.dumps(
            {
                "assist.switches": {
                    "recommend_rate_limit_max": 2,
                    "recommend_rate_limit_window_seconds": 60,
                }
            }
        ),
        encoding="utf-8",
    )
    ctx = build_ctx(recommend_clock=lambda: 0.0, config_source=FileConfigSource(config_file))
    assert ctx.recommend_rate_limits == (2, 60)

    client = _client(ctx)
    for _ in range(2):
        response = client.post("/assist/recommend", json=RECOMMEND_PAYLOAD, headers=HEADERS)
        assert response.status_code == 200
    third = client.post("/assist/recommend", json=RECOMMEND_PAYLOAD, headers=HEADERS)
    assert third.status_code == 429 and third.json()["code"] == 2004

    config_file.write_text(
        json.dumps(
            {
                "assist.switches": {
                    "recommend_rate_limit_max": 3,
                    "recommend_rate_limit_window_seconds": 60,
                }
            }
        ),
        encoding="utf-8",
    )
    changes = ctx.watcher.apply()
    assert any(change["key"] == "assist.switches" for change in changes)
    assert ctx.recommend_rate_limits == (3, 60)

    for _ in range(3):
        response = client.post("/assist/recommend", json=RECOMMEND_PAYLOAD, headers=HEADERS)
        assert response.status_code == 200
    fourth = client.post("/assist/recommend", json=RECOMMEND_PAYLOAD, headers=HEADERS)
    assert fourth.status_code == 429 and fourth.json()["code"] == 2004


def test_build_account_limiter_without_redis_uses_fixed_window():
    """无 Redis 部署路径：推荐档同样装配进程内固定窗口，不依赖 Redis。"""
    limiter = _build_account_limiter(
        60, 60, Settings(redis_url=""), key_prefix="ratelimit:recommend:tb:"
    )
    limiter.check("acc-no-redis")
    assert limiter._limiter.max_requests == 60
    assert limiter._limiter.window_seconds == 60


def test_app_context_resolves_recommend_limits_when_not_supplied():
    ctx = replace(build_ctx(recommend_clock=lambda: 0.0), recommend_rate_limits=None)
    assert ctx.recommend_rate_limits == (60, 60)


def test_recommend_admission_runs_off_event_loop_thread():
    """W124：同步 Redis 限流/计数改在线程池执行，不阻塞 FastAPI 事件循环。"""

    async def _run():
        ctx = build_ctx(recommend_clock=lambda: 0.0)
        limiter = RateLimiter(FixedWindowLimiter(60, 60, clock=lambda: 0.0))
        original = limiter.check
        seen: list[int] = []

        def recording(account_id: str) -> None:
            seen.append(threading.get_ident())
            original(account_id)

        limiter.check = recording  # type: ignore[method-assign]
        ctx.recommend_limiter = limiter
        event_loop_thread = threading.get_ident()
        transport = httpx.ASGITransport(app=create_app(ctx))
        async with httpx.AsyncClient(transport=transport, base_url="http://assist.test") as client:
            response = await client.post(
                "/assist/recommend", json=RECOMMEND_PAYLOAD, headers=HEADERS
            )
        return response, seen, event_loop_thread

    response, seen, event_loop_thread = asyncio.run(_run())
    assert response.status_code == 200
    assert seen and all(ident != event_loop_thread for ident in seen)
