"""按账号限流：服务层阈值不严于网关 AI 档（design G8 / tasks 10.2）。

同一阈值（默认 10 次/分钟/账号）有两个实现，共用 `check(key) -> RateLimitDecision`：

- `FixedWindowLimiter`：进程内固定窗口计数，只适合单实例或单测；
- `RedisFixedWindowLimiter`：Redis 内 **Lua 原子** `INCR` + 首次 `EXPIRE`，多实例共享同一份
  配额（er.md §5.5「令牌桶限流 key 按账号」）。固定窗口计数是令牌桶的同维度近似，阈值与
  网关 AI 档相同或更宽，避免「网关放行、服务内再拒」的双重惩罚。

超限一律 HTTP 429 + `code=2004`，日志带 `layer` 字段区分网关层与服务层（`RateLimiter`）。
"""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import dataclass
from typing import Any, Callable, Protocol

from assist.core.errors import RateLimited

_LOGGER = logging.getLogger(__name__)

#: Redis 键前缀：`ratelimit:{account_id}:{window_index}`（窗口按 epoch 对齐）
REDIS_KEY_PREFIX = "ratelimit:"

#: Redis 令牌桶缺省键前缀：`ratelimit:tb:{account_id}`；推荐读路径用独立前缀隔离计数
TOKEN_BUCKET_KEY_PREFIX = "ratelimit:tb:"

#: 单次 Redis 调用的超时上限（秒）：宁可快速降级，也不让 Redis 抖动把请求线程拖住
REDIS_TIMEOUT_SECONDS = 0.5

#: 原子「计数 + 首次设 TTL」：Lua 在 Redis 内单线程执行，不存在 INCR 成功而 EXPIRE 丢失的窗口
_LUA_INCR_WITH_TTL = """
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
"""


@dataclass(frozen=True)
class RateLimitDecision:
    """一次限流判定的结果；`remaining` 为当前窗口剩余额度。"""

    allowed: bool
    remaining: int


class Limiter(Protocol):
    """限流实现契约：进程内固定窗口与 Redis 共享计数共用（`RateLimiter` 只依赖它）。"""

    def check(self, key: str) -> RateLimitDecision: ...


class FixedWindowLimiter:
    """固定窗口计数器：`clock` 可注入，用例可直接推进窗口而不是等真实时间。"""

    def __init__(
        self,
        max_requests: int = 10,
        window_seconds: int = 60,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._clock = clock or time.monotonic
        self._counters: dict[str, tuple[int, int]] = {}
        # 推荐路由把限流判定放到线程池执行，固定窗口计数必须线程安全
        self._lock = threading.Lock()

    def check(self, key: str) -> RateLimitDecision:
        with self._lock:
            index = int(self._clock() // self.window_seconds)
            window, count = self._counters.get(key, (index, 0))
            if window != index:
                count = 0
            if count >= self.max_requests:
                self._counters[key] = (index, count)
                return RateLimitDecision(allowed=False, remaining=0)
            count += 1
            self._counters[key] = (index, count)
            return RateLimitDecision(allowed=True, remaining=self.max_requests - count)

    def reset(self) -> None:
        with self._lock:
            self._counters.clear()


class RedisFixedWindowLimiter:
    """Redis 共享固定窗口：多实例（多个 app 进程/副本）共用一个账号配额。

    键为 `ratelimit:{account_id}:{window_index}`，`window_index = 本地时钟 // 窗口秒数`，
    因此所有实例的窗口边界都按 epoch 对齐（与 `FixedWindowLimiter` 同语义）；Lua 脚本把
    `INCR` 与「仅首次 `EXPIRE`」压成一次原子调用，避免「计数了但没 TTL」导致键永久驻留。

    ## 失败（Redis 不可用）时的降级语义：告警后回退本地固定窗口，绝不静默放行

    - **不静默放行**：每次 Redis 调用失败都会记 `WARNING`（携带 `backend=redis` 与异常类型），
      然后交给本进程的 `FixedWindowLimiter` 继续按**同一阈值**判定；超限仍然是 429 + 2004。
    - **不 fail-closed**：若 Redis 故障就一律拒绝，等于把一次缓存故障放大成全站 429；本服务
      限流只是网关失效时的兜底（design G8），可用性优先，但兜底本身仍然限流。
    - **代价（明确取舍）**：降级期间每个实例各自计数，多实例下**总配额最多放大到实例数倍**；
      这是本取舍的已知缺口，靠 WARNING 告警发现并修复 Redis，而不是假装拦住了。
    - **自动恢复**：不做熔断/冷却状态，每次请求都重试 Redis；恢复后的第一个请求即回到共享配额
      （本地兜底计数此后不再参与判定）。
    - **超时上限** `REDIS_TIMEOUT_SECONDS`：Redis 卡住时最多多等 0.5s 就降级，不让限流组件
      成为请求链路的长时间阻塞点。

    时钟偏差：窗口索引取自本机时钟，多实例时钟偏差（或 NTP 回拨）会在边界附近短暂放宽/收紧
    配额；部署侧按 er.md 时间口径要求 NTP 同步。
    """

    def __init__(
        self,
        max_requests: int = 10,
        window_seconds: int = 60,
        url: str = "",
        *,
        clock: Callable[[], float] | None = None,
        fallback: Limiter | None = None,
        client: Any | None = None,
    ) -> None:
        if max_requests <= 0 or window_seconds <= 0:
            raise ValueError("max_requests 与 window_seconds 必须为正数")
        if not url and client is None:
            raise ValueError("RedisFixedWindowLimiter 需要 Redis url（或注入 client 供测试）")
        self.max_requests = int(max_requests)
        self.window_seconds = int(window_seconds)
        self.url = url
        self._clock = clock or time.time
        self._client = client
        #: 降级兜底：故障期间仍按同一阈值限制本实例流量（见类 docstring 的取舍）
        self._fallback: Limiter = fallback or FixedWindowLimiter(
            self.max_requests, self.window_seconds, clock=self._clock
        )

    def _redis(self) -> Any:
        """懒建客户端：模块导入不触网，单测可注入 client 而完全不连接 Redis。"""

        if self._client is None:
            from redis import Redis

            self._client = Redis.from_url(
                self.url,
                decode_responses=True,
                socket_connect_timeout=REDIS_TIMEOUT_SECONDS,
                socket_timeout=REDIS_TIMEOUT_SECONDS,
            )
        return self._client

    def check(self, key: str) -> RateLimitDecision:
        window_index = int(self._clock() // self.window_seconds)
        redis_key = f"{REDIS_KEY_PREFIX}{key}:{window_index}"
        try:
            count = int(
                self._redis().eval(_LUA_INCR_WITH_TTL, 1, redis_key, self.window_seconds)
            )
        except Exception as exc:  # noqa: BLE001 - 任何 Redis 故障都降级，不能把 500 冒给用户
            return self._degrade(key, exc)
        if count > self.max_requests:
            return RateLimitDecision(allowed=False, remaining=0)
        return RateLimitDecision(
            allowed=True, remaining=max(0, self.max_requests - count)
        )

    def _degrade(self, key: str, exc: Exception) -> RateLimitDecision:
        """Redis 失败：告警 + 回退本地窗口；绝不返回「无条件放行」。"""

        _LOGGER.warning(
            "限流 Redis 不可用，降级为进程内固定窗口",
            extra={
                "layer": "service",
                "backend": "redis",
                "error": type(exc).__name__,
            },
        )
        return self._fallback.check(key)

    def reset(self) -> None:
        """只清本地兜底计数；Redis 键靠窗口 TTL 自然淘汰（测试可直接 flushdb）。"""

        reset = getattr(self._fallback, "reset", None)
        if callable(reset):
            reset()


#: 原子令牌桶：按时间差补桶 → 扣 1 → 写回 + TTL；返回 {allowed, remaining}
_TOKEN_BUCKET_LUA = """
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local rate = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local ttl = tonumber(ARGV[4])
local bucket = redis.call('HMGET', key, 'tokens', 'ts')
local tokens = tonumber(bucket[1])
local ts = tonumber(bucket[2])
if tokens == nil then tokens = capacity end
if ts == nil then ts = now end
local delta = now - ts
if delta < 0 then delta = 0 end
tokens = math.min(capacity, tokens + delta * rate)
local allowed = 0
if tokens >= 1 then
  tokens = tokens - 1
  allowed = 1
end
redis.call('HSET', key, 'tokens', tostring(tokens), 'ts', tostring(now))
redis.call('EXPIRE', key, ttl)
return {allowed, math.floor(tokens)}
"""


class RedisTokenBucketLimiter:
    """Redis 令牌桶：多实例共享容量，按 `max_requests / window_seconds` 匀速补充。

    Lua 原子完成「按时间差补桶 → 扣 1 → 写回 + TTL」，两个实例并发请求不会超发；
    桶按账号建键（缺省 `ratelimit:tb:{account_id}`，可用 `key_prefix` 给不同档位隔离），
    与 er.md §5.5「令牌桶限流 key 按账号」一致。

    Redis 故障时与 `RedisFixedWindowLimiter` 同一取舍：告警后降级本地固定窗口，
    **不静默放行**、也不 fail-closed；降级期间多实例总配额最多放大到实例数倍。
    """

    def __init__(
        self,
        max_requests: int = 10,
        window_seconds: int = 60,
        url: str = "",
        *,
        clock: Callable[[], float] | None = None,
        fallback: Limiter | None = None,
        client: Any | None = None,
        key_prefix: str = TOKEN_BUCKET_KEY_PREFIX,
    ) -> None:
        if max_requests <= 0 or window_seconds <= 0:
            raise ValueError("max_requests 与 window_seconds 必须为正数")
        if not url and client is None:
            raise ValueError("RedisTokenBucketLimiter 需要 Redis url（或注入 client 供测试）")
        self.max_requests = int(max_requests)
        self.window_seconds = int(window_seconds)
        self.rate = self.max_requests / self.window_seconds
        self.url = url
        self.key_prefix = key_prefix or TOKEN_BUCKET_KEY_PREFIX
        self._clock = clock or time.time
        self._client = client
        self._fallback: Limiter = fallback or FixedWindowLimiter(
            self.max_requests, self.window_seconds, clock=self._clock
        )

    def _redis(self) -> Any:
        if self._client is None:
            from redis import Redis

            self._client = Redis.from_url(
                self.url,
                decode_responses=True,
                socket_connect_timeout=REDIS_TIMEOUT_SECONDS,
                socket_timeout=REDIS_TIMEOUT_SECONDS,
            )
        return self._client

    def check(self, key: str) -> RateLimitDecision:
        redis_key = f"{self.key_prefix}{key}"
        now = self._clock()
        try:
            allowed, remaining = self._redis().eval(
                _TOKEN_BUCKET_LUA,
                1,
                redis_key,
                self.max_requests,
                self.rate,
                now,
                self.window_seconds * 2,
            )
        except Exception as exc:  # noqa: BLE001 - 任何 Redis 故障都降级
            return self._degrade(key, exc)
        return RateLimitDecision(
            allowed=bool(int(allowed)), remaining=max(0, int(remaining))
        )

    def _degrade(self, key: str, exc: Exception) -> RateLimitDecision:
        _LOGGER.warning(
            "限流 Redis 令牌桶不可用，降级为进程内固定窗口",
            extra={"layer": "service", "backend": "redis_token_bucket", "error": type(exc).__name__},
        )
        return self._fallback.check(key)

    def reset(self) -> None:
        reset = getattr(self._fallback, "reset", None)
        if callable(reset):
            reset()


class RateLimiter:
    """限流门面：按账号判定，超限抛 429 + 2004 并留痕是哪一层拒的。

    `limiter` 接受任一 `Limiter` 实现——进程内固定窗口（单实例）或
    `RedisFixedWindowLimiter`（多实例共享配额），门面本身不感知介质。
    """

    def __init__(self, limiter: Limiter, layer: str = "service") -> None:
        self._limiter = limiter
        self.layer = layer

    def check(self, account_id: str) -> None:
        decision = self._limiter.check(account_id)
        if decision.allowed:
            return
        _LOGGER.warning(
            "限流拒绝", extra={"layer": self.layer, "account_id": account_id}
        )
        raise RateLimited("请求过于频繁，请稍后再试", layer=self.layer)
