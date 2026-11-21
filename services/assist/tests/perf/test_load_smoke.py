"""本机并发冒烟基线（tasks.md 8.3 的**非规划峰值**部分）。

**本机冒烟基线，不是 AC-NFR-7 的规划峰值 1.5x 压测。**
口径：先跑 `WARMUP` 个预热请求（跳过冷启动与首次调度抖动、不计入统计），再并发
`CONCURRENCY` 个 `POST /assist/chat`（FAQ 分支，不触达 LLM）计量：全部 200 +
p95 上界 + 进程内 FAQ 命中率（`assist.service.intent.intent_stats()`，tasks.md 8.3 口径 ≥60%）。

**p95 判定取宽松上界 5000ms**：本机的 CPU/GC/杀毒与并行测试都会抖动，2000ms 这类紧阈值在全量并发跑时
会假红（属用例设计缺陷，不是实现缺陷）。真实 SLO 与容量结论由压测环境按 PDD §8 `AC-NFR-7`
（规划峰值 1.5x）执行并归档压测报告，本文件**不构成**该验收证据。

装配与口径：
- `httpx.ASGITransport` 直连 `create_app(build_ctx(...))`，不起真实网络监听，
  测得的是应用内耗时（不含网络/网关）；
- 聊天内容 `怎么投诉` 命中 FAQ 规则库，不触达 LLM（R2 降时延降成本口径）；
- 限流阈值放大到总请求数的 2 倍：按账号 10 次/分是业务口径（R2），不应把限流误判成性能问题。

注：`tests/perf` 不建 `__init__.py`（本任务只允许写清单内文件），故在此显式补齐仓库根路径，
不依赖 pytest 的包根推导顺序。
"""

from __future__ import annotations

import asyncio
import sys
import time
from pathlib import Path

import httpx

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

from assist.main import create_app  # noqa: E402
from assist.service.intent import intent_stats, reset_intent_stats  # noqa: E402

from tests.api.conftest import build_ctx  # noqa: E402

CONCURRENCY = 50
#: 预热请求数：不计入统计，只为避开冷启动/首次调度抖动（≥5）
WARMUP = 5
#: p95 宽松上界（毫秒）：避免 CI/本机负载抖动造成的假红；真实 SLO 由压测环境与 AC-NFR-7 覆盖
P95_LIMIT_MS = 5000.0
FAQ_HIT_RATE_FLOOR = 0.6
HEADERS = {"X-User-Id": "u-8001", "X-User-Role": "consumer", "X-User-Mfa": "false"}
PAYLOAD = {"message": "怎么投诉"}


def _p95(samples: list[float]) -> float:
    ordered = sorted(samples)
    index = min(len(ordered) - 1, int(round(0.95 * (len(ordered) - 1))))
    return ordered[index]


async def test_fifty_concurrent_faq_chats_stay_within_baseline():
    """50 并发 FAQ 对话：全部 200，计量窗口 p95 < 5000ms 上界，FAQ 命中率 ≥0.6（本机冒烟基线）。"""
    ctx = build_ctx(rate_limit_max=(CONCURRENCY + WARMUP) * 2)
    transport = httpx.ASGITransport(app=create_app(ctx))
    reset_intent_stats()

    async with httpx.AsyncClient(transport=transport, base_url="http://assist.test") as client:

        async def timed() -> tuple[int, float]:
            started = time.perf_counter()
            response = await client.post("/assist/chat", json=PAYLOAD, headers=HEADERS)
            return response.status_code, (time.perf_counter() - started) * 1000

        warmed = [await timed() for _ in range(WARMUP)]
        measured = await asyncio.gather(*(timed() for _ in range(CONCURRENCY)))

    warmup_statuses = [status for status, _ in warmed]
    measured_statuses = [status for status, _ in measured]
    p95 = _p95([duration for _, duration in measured])
    stats = intent_stats()

    assert warmup_statuses.count(200) == WARMUP, (
        f"预热期出现非 200：{sorted(set(warmup_statuses))}（200 共 {warmup_statuses.count(200)}/{WARMUP}）"
    )
    assert measured_statuses.count(200) == CONCURRENCY, (
        f"并发下出现非 200：{sorted(set(measured_statuses))}"
        f"（200 共 {measured_statuses.count(200)}/{CONCURRENCY}）"
    )
    assert p95 < P95_LIMIT_MS, (
        f"p95={p95:.1f}ms 超宽松上界 {P95_LIMIT_MS}ms（样本 {CONCURRENCY}，FAQ 命中率 {stats['faq_hit_rate']}）"
    )
    assert stats["faq_hit_rate"] >= FAQ_HIT_RATE_FLOOR, (
        f"FAQ 命中率 {stats['faq_hit_rate']} 低于 tasks.md 8.3 的 ≥{FAQ_HIT_RATE_FLOOR} 口径"
    )
