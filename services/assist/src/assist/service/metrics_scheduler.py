"""每日指标聚合调度（tasks 10.3；design G9；PDD §6.3「对话指标聚合（每日）」）。

进程内线程按 **UTC 日切** 触发一次 `MetricsJob.run(date)`，把当日聚合行写进 `MetricsStore`
（Redis 后端时即 `metrics:{date}` + 30 天 TTL，供 `GET /assist/internal/metrics` 读取）。

## 语义（验收：调度自动产出当日行）

- **首次 `tick` 立即产出当日行**：调度随进程启动，重启不会让当天缺行（replica 重启后 DASH
  仍能读到「当日」这一行，直到第二天日切产出新行）。
- **同一 UTC 日只成功产出一次**：`tick` 记住已产出的日期，同日再 tick 直接返回 `None`；
  日切后第一次 tick 产出新日期的行。
- **失败重试**：只有 `job.run(date)` 成功才推进「已产出日」；失败时已记 `ERROR` 事件并原样
  抛出（线程循环吞掉异常继续跑），下一个 tick 会重试，避免一次 Redis 抖动丢掉整日指标。
- **多副本**：每个副本各跑一个线程，`MetricsStore.put` 对同键同日是覆盖写，结果幂等；
  计数器若注入 `RedisCounters`，各副本的增量已先聚合（见 metrics_job）。

## 可测性

`tick(now)` 是纯函数式入口（不依赖线程与真实时钟），单测直接传时间戳；`start()` / `stop()`
只包一层线程与 `Event`，`interval_seconds` 可调小以缩短用例等待。真实时间只用于轮询间隔，
日切判定一律用注入的 `clock`（默认 `time.time`）。
"""

from __future__ import annotations

import threading
import time
from typing import Any, Callable, Protocol

from assist.core.logging import get_logger, log_event
from assist.core.metrics import utc_date

logger = get_logger("assist.metrics")

#: 默认轮询间隔（秒）：每分钟看一次是否跨 UTC 日切
DEFAULT_INTERVAL_SECONDS = 60.0


class ScheduledJob(Protocol):
    """调度只要求一个 `run(date)`：`MetricsJob` 满足，测试可注入任意替身。"""

    def run(self, date: str | None = None) -> Any: ...


class MetricsScheduler:
    """按 UTC 日切触发日聚合 JOB 的进程内调度器（tasks 10.3）。"""

    def __init__(
        self,
        job: ScheduledJob,
        clock: Callable[[], float] | None = None,
        interval_seconds: float = DEFAULT_INTERVAL_SECONDS,
    ) -> None:
        if interval_seconds <= 0:
            raise ValueError("interval_seconds 必须为正数")
        self._job = job
        self._clock = clock or time.time
        self.interval_seconds = float(interval_seconds)
        self._last_day: str | None = None
        self._tick_lock = threading.Lock()
        self._thread_lock = threading.Lock()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    # ------------------------------------------------------------------ 单次触发

    def tick(self, now: float | None = None) -> str | None:
        """检查是否跨日；跨日（或首次）则跑一次 JOB，返回产出日期，同日返回 `None`。"""

        with self._tick_lock:
            day = utc_date(self._clock() if now is None else now)
            if day == self._last_day:
                return None
            try:
                self._job.run(day)
            except Exception:  # noqa: BLE001 - 记录后原样抛出：由调用方/线程循环决定重试
                log_event(logger, "metrics_schedule_failed", level="ERROR", date=day)
                raise
            self._last_day = day
            log_event(logger, "metrics_scheduled", date=day)
            return day

    # ------------------------------------------------------------------ 线程生命周期

    def start(self) -> None:
        """启动后台线程（幂等）：立即 tick 一次，之后每 `interval_seconds` 检查一次。"""

        with self._thread_lock:
            if self._thread is not None and self._thread.is_alive():
                return
            self._stop.clear()
            self._thread = threading.Thread(
                target=self._loop, name="assist-metrics-scheduler", daemon=True
            )
            self._thread.start()

    def stop(self) -> None:
        """停止后台线程并等待退出（幂等；线程卡在 JOB 里时最多等 2×interval）。"""

        with self._thread_lock:
            thread = self._thread
            self._thread = None
            self._stop.set()
        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout=max(1.0, 2.0 * self.interval_seconds))

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self.tick()
            except Exception:  # noqa: BLE001 - 失败已记录事件，线程不能因此退出（下一个 tick 重试）
                pass
            self._stop.wait(self.interval_seconds)

    def __enter__(self) -> MetricsScheduler:
        self.start()
        return self

    def __exit__(self, *exc_info: object) -> None:
        self.stop()
