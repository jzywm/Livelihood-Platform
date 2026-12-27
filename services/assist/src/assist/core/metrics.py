"""治理指标：进程内计数器 + 日聚合存储（tasks 6.1；design G9；er.md §5.6）。

口径（主 spec「限流响应与治理指标口径」/ er.md §5.6）：
- 只出**脱敏聚合**、按日产出，MUST NOT 出个体明细 —— 本模块的存储行恰为 5 个聚合字段；
- 落 Redis 30 天滚动（`metrics:{date}` + TTL 30 天），供 DASH 监管看板读取（`GET /assist/internal/metrics`）。

后端契约（`MetricsBackend`）：`get(key)` / `set(key, value, ttl)` / `delete(key)`。
传 None 时用进程内实现（仅供开发与单测，TTL 语义与 Redis 一致）；生产用
`RedisMetricsBackend`（JSON 值 + 30 天 TTL，重启/换实例可读，tasks 10.3）。

计数器契约（`CounterStore`）：`inc/get/snapshot/reset`。默认是进程内 `Counters`；多副本要
「各副本共用一个计数」时注入 `RedisCounters`（`metrics:counters:{YYYY-MM-DD}` Hash + 30 天
TTL，tasks 10.3）。`counters()` 单例的默认行为不变，替换由组合根接线。
"""

from __future__ import annotations

import json
import math
import threading
import time
from dataclasses import dataclass
from datetime import date as _date
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Iterator, Protocol

from assist.core.errors import NotFound

#: 指标滚动窗口（天）：留痕 ≤30 天，与对话日志清理口径一致（er.md §5.6）
METRIC_WINDOW_DAYS = 30
METRIC_KEY_PREFIX = "metrics:"
METRIC_TTL_SECONDS = METRIC_WINDOW_DAYS * 86400

#: 多副本计数器键族：`metrics:counters:{YYYY-MM-DD}`（按 UTC 日分桶）
COUNTER_KEY_PREFIX = "metrics:counters:"

#: latest()/prune() 的回溯探测天数：后端契约只有 get/set/delete，没有 key 枚举，
#: 只能按日期窗口探；超过 2 倍窗口的残留行由 TTL 自然淘汰。
_SCAN_DAYS = METRIC_WINDOW_DAYS * 2


def utc_date(ts: float) -> str:
    """epoch 秒 → UTC 日期字符串（指标按 UTC 日切）。"""

    return datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d")


def _parse_day(day: str) -> _date | None:
    try:
        return datetime.strptime(day, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


class CounterStore(Protocol):
    """计数器契约：进程内 `Counters` 与多副本 `RedisCounters` 共用（`MetricsJob` 只依赖它）。"""

    def inc(self, name: str, n: int = 1) -> None: ...

    def get(self, name: str) -> int: ...

    def snapshot(self) -> dict[str, int]: ...

    def reset(self) -> None: ...


class Counters:
    """进程内计数器：同步 + 加锁，供 API/service 上报、指标 JOB 与 Prometheus 端点读取。"""

    def __init__(self) -> None:
        self._counts: dict[str, int] = {}
        self._lock = threading.Lock()

    def inc(self, name: str, n: int = 1) -> None:
        with self._lock:
            self._counts[name] = self._counts.get(name, 0) + int(n)

    def get(self, name: str) -> int:
        with self._lock:
            return self._counts.get(name, 0)

    def snapshot(self) -> dict[str, int]:
        with self._lock:
            return dict(self._counts)

    def reset(self) -> None:
        with self._lock:
            self._counts.clear()


#: 多副本计数：`HINCRBY` + `EXPIRE` 压成一次原子 Lua 往返（避免两次 RTT）
_LUA_INCR_WITH_TTL = """
local count = redis.call('HINCRBY', KEYS[1], ARGV[1], ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
return count
"""

_PROCESS_COUNTERS: CounterStore = Counters()


def counters() -> CounterStore:
    """进程级单例：组合根、路由与指标 JOB 共用一个实例。"""

    return _PROCESS_COUNTERS


def configure_counters(backend: CounterStore) -> None:
    """生产启动时切换到多副本 `RedisCounters`（任务 10.3）；测试/单机保持进程内。

    只在 `assist.run` 的真实启动路径调用，避免测试导入 main 时就改写全局计数介质。
    """

    global _PROCESS_COUNTERS
    _PROCESS_COUNTERS = backend


class RedisCounters:
    """多副本共享计数器：`metrics:counters:{YYYY-MM-DD}` Hash + 30 天 TTL。

    - **按 UTC 日分桶**：跨日自动换桶，`snapshot()` 只反映当日；历史桶按 TTL 淘汰。多个副本
      对同一 `(日期, 计数器名)` 做 `HINCRBY`，聚合值天然是各副本之和（tasks 10.3「多副本计数
      聚合」），`MetricsJob` 可直接用它与进程内 `Counters` 互换。
    - **单次 Lua 往返**：`HINCRBY` 与 `EXPIRE` 在同一段 Lua 里原子执行，避免两次 RTT 叠加到
      请求链路上，也不会出现「计数成功但 TTL 未设置」的窗口。
    - **`reset()` 只删当日桶**：历史桶属于 30 天指标留痕，不应被一次 reset 抹掉；进程内
      `Counters.reset()` 的语义是「清空当前计数」，两者对齐。
    - 坏字段（非整数）在 `snapshot()` 里跳过，不让一条脏数据打挂指标 JOB。
    """

    def __init__(
        self,
        url: str = "",
        *,
        clock: Callable[[], float] | None = None,
        ttl_seconds: int = METRIC_TTL_SECONDS,
        client: Any | None = None,
    ) -> None:
        if not url and client is None:
            raise ValueError("RedisCounters 需要 Redis url（或注入 client 供测试）")
        self.url = url
        self.ttl_seconds = int(ttl_seconds or METRIC_TTL_SECONDS)
        self._clock = clock or time.time
        self._client = client

    def _redis(self) -> Any:
        """懒建客户端：模块导入不触网，单测可注入 client 而完全不连接 Redis。"""

        if self._client is None:
            from redis import Redis

            self._client = Redis.from_url(
                self.url,
                decode_responses=True,
                socket_connect_timeout=0.5,
                socket_timeout=0.5,
            )
        return self._client

    def _key(self, now: float | None = None) -> str:
        return f"{COUNTER_KEY_PREFIX}{utc_date(self._clock() if now is None else now)}"

    def inc(self, name: str, n: int = 1) -> None:
        # 每次写入都把当日桶的 TTL 推回 30 天：只要还有事件，历史就还在窗口内
        self._redis().eval(
            _LUA_INCR_WITH_TTL,
            1,
            self._key(),
            name,
            int(n),
            self.ttl_seconds,
        )

    def get(self, name: str) -> int:
        return _as_int(self._redis().hget(self._key(), name))

    def snapshot(self) -> dict[str, int]:
        raw = self._redis().hgetall(self._key())
        counts: dict[str, int] = {}
        for name, value in raw.items():
            parsed = _as_int(value, missing=None)
            if parsed is not None:
                counts[str(name)] = parsed
        return counts

    def reset(self) -> None:
        """删除当日桶；历史日桶由 30 天 TTL 自然淘汰。"""

        self._redis().delete(self._key())


def _as_int(raw: Any, *, missing: int | None = 0) -> int | None:
    """把 Redis 返回的字符串转成整数；`missing` 决定坏值的处理（0 或跳过）。"""

    if raw is None:
        return 0 if missing is not None else None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return missing


@dataclass(frozen=True)
class DailyMetrics:
    """一日聚合行；字段集即对外契约（openapi GET /assist/internal/metrics 的 data）。"""

    date: str
    intent_hit_rate: float
    navigate_success_rate: float
    recommend_accept_rate: float
    sample_count: int

    def as_dict(self) -> dict[str, Any]:
        return {
            "date": self.date,
            "intent_hit_rate": self.intent_hit_rate,
            "navigate_success_rate": self.navigate_success_rate,
            "recommend_accept_rate": self.recommend_accept_rate,
            "sample_count": self.sample_count,
        }

    def as_json(self) -> dict[str, Any]:
        """对外驼峰字段（openapi）；比率保留 4 位小数。"""

        return {
            "date": self.date,
            "intentHitRate": round(self.intent_hit_rate, 4),
            "navigateSuccessRate": round(self.navigate_success_rate, 4),
            "recommendAcceptRate": round(self.recommend_accept_rate, 4),
            "sampleCount": self.sample_count,
        }


class MetricsBackend(Protocol):
    """日聚合行的存储契约：内存实现与 Redis 实现共用。"""

    def get(self, key: str) -> Any: ...

    def set(self, key: str, value: Any, ttl: float) -> None: ...

    def delete(self, key: str) -> None: ...


class MemoryMetricsBackend:
    """进程内实现：TTL 由注入的 clock 判定（禁止 sleep 等 TTL）。"""

    def __init__(self, clock: Callable[[], float]) -> None:
        self._clock = clock
        self._rows: dict[str, tuple[Any, float]] = {}

    def get(self, key: str) -> Any:
        row = self._rows.get(key)
        if row is None:
            return None
        value, expires_at = row
        if self._clock() >= expires_at:
            self._rows.pop(key, None)
            return None
        return value

    def set(self, key: str, value: Any, ttl: float) -> None:
        self._rows[key] = (value, self._clock() + float(ttl))

    def delete(self, key: str) -> None:
        self._rows.pop(key, None)


class RedisMetricsBackend:
    """日聚合行的 Redis 实现：`SET metrics:{date} <json> EX 30d`（tasks 10.3；design G9）。

    - **JSON 值而非 Hash**：一行就是 `DailyMetrics` 的 5 个聚合字段，整体读写、整体覆盖，
      与 `MemoryMetricsBackend` 的 dict 语义完全一致；`MetricsStore` 无需感知介质。
    - **30 天 TTL 由 `expire` 落地**：`MetricsStore.put` 传入的 TTL（`METRIC_TTL_SECONDS`）
      经 `EX` 写入；`ttl<=0` 时退回本实例默认值，绝不写入「永不过期」的键（留痕口径硬约束）。
    - **坏值按无数据**：`get` 遇到非 JSON 返回 None（与内存实现「行不存在」同语义），
      不让一条脏键打挂 `GET /assist/internal/metrics`。
    - **不吞写入异常**：写失败（Redis 不可用）必须冒到 JOB/调度日志，而不是假装写成功。
    """

    def __init__(
        self,
        url: str = "",
        *,
        default_ttl_seconds: float = METRIC_TTL_SECONDS,
        client: Any | None = None,
    ) -> None:
        if not url and client is None:
            raise ValueError("RedisMetricsBackend 需要 Redis url（或注入 client 供测试）")
        self.url = url
        self.default_ttl_seconds = float(default_ttl_seconds or METRIC_TTL_SECONDS)
        self._client = client

    def _redis(self) -> Any:
        """懒建客户端：模块导入不触网，单测可注入 client 而完全不连接 Redis。"""

        if self._client is None:
            from redis import Redis

            self._client = Redis.from_url(
                self.url,
                decode_responses=True,
                socket_connect_timeout=0.5,
                socket_timeout=0.5,
            )
        return self._client

    def get(self, key: str) -> Any:
        raw = self._redis().get(key)
        if raw is None:
            return None
        try:
            return json.loads(raw)
        except (TypeError, ValueError):
            return None

    def set(self, key: str, value: Any, ttl: float) -> None:
        seconds = self._ttl_seconds(ttl)
        payload = json.dumps(value, ensure_ascii=False)
        self._redis().set(key, payload, ex=seconds)

    def delete(self, key: str) -> None:
        self._redis().delete(key)

    def _ttl_seconds(self, ttl: float) -> int:
        """TTL 向上取整到秒，且至少 1 秒：Redis `EX` 不接受 0/负数，也绝不写无 TTL 的键。"""

        seconds = self.default_ttl_seconds if not ttl or float(ttl) <= 0 else float(ttl)
        return max(1, int(math.ceil(seconds)))


class MetricsStore:
    """日聚合指标存储：`metrics:{date}` 一行，30 天滚动。"""

    def __init__(
        self,
        backend: MetricsBackend | None = None,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self._clock = clock or time.time
        self._backend: MetricsBackend = (
            backend if backend is not None else MemoryMetricsBackend(self._clock)
        )

    def put(self, m: DailyMetrics) -> None:
        """写入（同日重复聚合即覆盖，不追加）。"""

        self._backend.set(f"{METRIC_KEY_PREFIX}{m.date}", m.as_dict(), METRIC_TTL_SECONDS)

    def get(self, date: str) -> DailyMetrics | None:
        raw = self._backend.get(f"{METRIC_KEY_PREFIX}{date}")
        if not isinstance(raw, dict):
            return None
        try:
            return DailyMetrics(**raw)
        except TypeError:
            # 坏行按「无数据」处理：宁可 404，也不回吐结构不明的数据
            return None

    def latest(self) -> DailyMetrics | None:
        """最近一个已完成聚合日（窗口内自今向前探测）。"""

        for day in self._recent_days(METRIC_WINDOW_DAYS):
            row = self.get(day)
            if row is not None:
                return row
        return None

    def prune(self) -> int:
        """删除早于 now-30 天的聚合行，返回删除条数。"""

        cutoff = self._today() - timedelta(days=METRIC_WINDOW_DAYS)
        removed = 0
        for day in self._recent_days(_SCAN_DAYS):
            parsed = _parse_day(day)
            if parsed is None or parsed >= cutoff:
                continue
            key = f"{METRIC_KEY_PREFIX}{day}"
            if self._backend.get(key) is None:
                continue
            self._backend.delete(key)
            removed += 1
        return removed

    def as_json(self, date: str | None = None) -> dict[str, Any]:
        """对外视图；`date` 缺省取最近一个聚合日，无数据 → 3006。"""

        row = self.latest() if date is None else self.get(date)
        if row is None:
            raise NotFound("该日无聚合指标")
        return row.as_json()

    def _today(self) -> _date:
        return datetime.fromtimestamp(self._clock(), timezone.utc).date()

    def _recent_days(self, days: int) -> Iterator[str]:
        today = self._today()
        for offset in range(days + 1):
            yield (today - timedelta(days=offset)).isoformat()
