"""指标调度单测（任务 10.3）：同日只跑一次、日切再跑、失败重试。"""

from __future__ import annotations

from assist.service.metrics_scheduler import MetricsScheduler


class FakeJob:
    def __init__(self, fail_times: int = 0) -> None:
        self.dates: list[str | None] = []
        self.fail_times = fail_times

    def run(self, date=None):  # noqa: ANN001
        if self.fail_times > 0:
            self.fail_times -= 1
            raise RuntimeError("redis down")
        self.dates.append(date)


class FakeClock:
    def __init__(self, now: float) -> None:
        self.now = now

    def __call__(self) -> float:
        return self.now


def test_tick_produces_once_per_utc_day() -> None:
    clock = FakeClock(1_700_000_000.0)  # 2023-11-14T22:13:20Z
    job = FakeJob()
    scheduler = MetricsScheduler(job, clock=clock)

    first = scheduler.tick()
    assert first == "2023-11-14"
    assert scheduler.tick() is None, "同一 UTC 日不得重复产出"
    assert job.dates == ["2023-11-14"]

    clock.now += 86400
    assert scheduler.tick() == "2023-11-15"
    assert job.dates == ["2023-11-14", "2023-11-15"]


def test_failed_tick_is_retried() -> None:
    clock = FakeClock(1_700_000_000.0)
    job = FakeJob(fail_times=1)
    scheduler = MetricsScheduler(job, clock=clock)

    try:
        scheduler.tick()
    except RuntimeError:
        pass
    else:  # pragma: no cover
        raise AssertionError("失败应向上抛出，由线程循环重试")

    assert scheduler.tick() == "2023-11-14"
    assert job.dates == ["2023-11-14"]


def test_start_stop_is_idempotent() -> None:
    job = FakeJob()
    scheduler = MetricsScheduler(job, interval_seconds=0.01)
    scheduler.start()
    scheduler.start()
    scheduler.stop()
    scheduler.stop()
    assert not getattr(scheduler, "running", False)
