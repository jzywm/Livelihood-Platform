"""任务 6.1：每日指标聚合 JOB（design G9 / PDD §6.3「对话指标聚合（每日）」）。

口径（文档只给了三个指标名，未给分母定义 → 见 metrics_job 模块 docstring 的「待确认」）：
intent_hit_rate 取 intent_stats()["faq_hit_rate"]；跳转/推荐取计数器比值；分母 0 记 0.0。
"""

from __future__ import annotations

import datetime as dt

from assist.core.metrics import Counters, DailyMetrics, MetricsStore
from assist.service.metrics_job import MetricsJob

BASE_TS = dt.datetime(2026, 11, 7, 3, 0, tzinfo=dt.timezone.utc).timestamp()
DAY = 86400.0


class Clock:
    def __init__(self, ts: float = BASE_TS) -> None:
        self.ts = ts

    def __call__(self) -> float:
        return self.ts


def build_job(
    *,
    navigate_ok: int = 0,
    navigate_total: int = 0,
    recommend_useful: int = 0,
    recommend_total: int = 0,
    intent_stats: dict[str, float] | None = None,
    clock: Clock | None = None,
):
    navigate = Counters()
    navigate.inc("navigate_ok", navigate_ok)
    navigate.inc("navigate_total", navigate_total)
    recommend = Counters()
    recommend.inc("recommend_useful", recommend_useful)
    recommend.inc("recommend_total", recommend_total)
    stats = {"classify_total": 0, "faq_hit_rate": 0.0} if intent_stats is None else intent_stats
    store = MetricsStore(clock=clock or Clock())
    job = MetricsJob(
        store,
        navigate_counter=navigate,
        recommend_counter=recommend,
        intent_stats_fn=lambda: stats,
        clock=clock or Clock(),
    )
    return job, store


def test_run_produces_expected_aggregates_rounded_to_four_decimals() -> None:
    job, store = build_job(
        navigate_ok=9,
        navigate_total=10,
        recommend_useful=1,
        recommend_total=3,
        intent_stats={"classify_total": 10, "faq_hit": 6, "faq_hit_rate": 0.6},
        clock=Clock(),
    )

    produced = job.run("2026-11-07")

    assert produced.date == "2026-11-07"
    assert produced.intent_hit_rate == 0.6
    assert produced.navigate_success_rate == 0.9
    assert produced.recommend_accept_rate == 0.3333
    # sampleCount = 计数事件总数（意图 10 + 跳转 10 + 推荐 3）
    assert produced.sample_count == 23
    assert store.get("2026-11-07") == produced


def test_run_defaults_to_clock_day() -> None:
    job, store = build_job(navigate_total=1, navigate_ok=1)
    produced = job.run()
    assert produced.date == "2026-11-07"
    assert store.get("2026-11-07") == produced


def test_run_with_zero_denominators_yields_zero_rates_without_raising() -> None:
    job, _ = build_job(clock=Clock())
    produced = job.run("2026-11-07")
    assert produced.intent_hit_rate == 0.0
    assert produced.navigate_success_rate == 0.0
    assert produced.recommend_accept_rate == 0.0
    assert produced.sample_count == 0


def test_run_is_readable_through_store_as_json() -> None:
    job, store = build_job(navigate_ok=1, navigate_total=2, clock=Clock())
    job.run("2026-11-07")
    payload = store.as_json("2026-11-07")
    assert payload["navigateSuccessRate"] == 0.5
    assert set(payload) == {
        "date",
        "intentHitRate",
        "navigateSuccessRate",
        "recommendAcceptRate",
        "sampleCount",
    }


def test_daily_metrics_carries_no_individual_detail() -> None:
    fields = set(DailyMetrics.__dataclass_fields__)
    assert fields == {
        "date",
        "intent_hit_rate",
        "navigate_success_rate",
        "recommend_accept_rate",
        "sample_count",
    }


def test_run_overwrites_same_day_entry_instead_of_appending() -> None:
    job, store = build_job(navigate_ok=1, navigate_total=2, clock=Clock())
    job.run("2026-11-07")
    second = job.run("2026-11-07")
    assert store.get("2026-11-07") == second
    assert second.navigate_success_rate == 0.5
