"""出方向内部 HTTP 客户端与熔断器（tasks.md 5.1 的公共骨架）。

口径来源：design.md G1（port/provider 可替换）、er.md §7.8（跨服务只读取数经统一鉴权 +
内部接口）、docs/README.md §4.2（第三方调用超时/重试/熔断护栏）、
docs/design/产品设计文档.md §6.2「双语言内部调用：统一鉴权头 + traceId 透传」。

## 三件事

1. **请求修饰**：每个出向请求带 `X-Internal-Token`（仅在配置了非空凭证时）与
   `X-Trace-Id`（取 `core.trace.current_trace_id()`，用 `inject` 生成新 dict 而不改调用方入参）。
   未绑定 traceId 时**不发**空值头——空值头会被下游当成「有 trace 但为空」，比缺头更难排查。
2. **错误归一**：超时/连接错误/5xx/2xx 非 JSON → `DependencyUnavailable`（5002）；
   4xx → `UpstreamFailed`（4003，上游明确拒绝）。调用方不必认识 httpx 异常。
3. **熔断护栏**：连续 `threshold` 次可用性失败后打开，冷却 `reset_after` 秒转半开，
   半开只放行**一次**探测；探测成功回 closed 并清零计数，探测失败立刻重开。

## 判定取舍（刻意的）

- **4xx 不计熔断失败**：4xx 说明依赖**可达**（对象不存在、参数不合法），熔断要防的是「打不
  通的依赖」，把 4xx 计进去会让一个拼错的 id 把整条通道熔断。同时记一次 success——
  通道确实健康。
- **2xx 非 JSON 计失败**：HTML 错误页、网关占位页都不是数据，说明通道行为不可信。
- **一次逻辑调用一次计数**：重试在调用方（`provider/deepseek.py`）内部，只有最终失败才计入熔断，
  否则 `max_retries=1` 会让阈值 5 变成 2.5 次调用就熔断。

## 路径与字段由外部给出

本模块不含任何业务路径字面量：ACC/CRED/TRACE/TICKET/PROFILE 的路径一律由端口构造函数传入
（tasks 5.1），字段名也由各端口自取；本模块只提供 `resolve_path`（模板/查询参数二选一）与
`unwrap_envelope`（Envelope 形状见 `services/_common/openapi.yaml`）两个通用工具。
"""

from __future__ import annotations

import threading
import time
from typing import Any, Callable, Mapping

import httpx

from assist.core.errors import DependencyUnavailable, UpstreamFailed
from assist.core.logging import get_logger, log_event
from assist.core.security import INTERNAL_TOKEN_HEADER
from assist.core.trace import current_trace_id, inject

#: 出向调用缺省超时（README §4.2 第三方调用超时护栏；与 Settings.llm_timeout_seconds 同值）
DEFAULT_TIMEOUT_SECONDS = 3.0

STATE_CLOSED = "closed"
STATE_OPEN = "open"
STATE_HALF_OPEN = "half_open"

_UNAVAILABLE_MESSAGE = "依赖超时或不可用"

_logger = get_logger("assist.core.http")


class CircuitBreaker:
    """连续失败熔断：closed → open → half_open → closed。

    `clock` 可注入（缺省 `time.monotonic`），使冷却窗口在单测里可推进而不必真睡。
    `failures` 暴露当前连续失败计数，供断言「成功一次即清零」。
    """

    def __init__(
        self,
        threshold: int = 5,
        reset_after: float = 30.0,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self._threshold = max(1, int(threshold))
        self._reset_after = max(0.0, float(reset_after))
        self._clock = clock or time.monotonic
        self._lock = threading.Lock()
        self._failures = 0
        self._opened_at: float | None = None
        self._probe_in_flight = False

    @property
    def threshold(self) -> int:
        return self._threshold

    @property
    def failures(self) -> int:
        """当前连续失败次数（成功一次即清零）。"""

        with self._lock:
            return self._failures

    @property
    def state(self) -> str:
        with self._lock:
            return self._state_locked()

    def allow(self) -> bool:
        """是否放行本次调用；半开状态下放行且仅放行一次探测。"""

        with self._lock:
            state = self._state_locked()
            if state == STATE_CLOSED:
                return True
            if state == STATE_OPEN:
                return False
            if self._probe_in_flight:
                return False
            self._probe_in_flight = True
            return True

    def record_success(self) -> None:
        """一次成功：清零计数并闭合熔断（含半开探测成功）。"""

        with self._lock:
            self._failures = 0
            self._opened_at = None
            self._probe_in_flight = False

    def record_failure(self) -> None:
        """一次可用性失败：达到阈值即打开；半开探测失败立刻重开并重新计时。"""

        with self._lock:
            self._failures += 1
            if (
                self._probe_in_flight
                or self._opened_at is not None
                or self._failures >= self._threshold
            ):
                self._opened_at = self._clock()
                self._probe_in_flight = False

    def _state_locked(self) -> str:
        if self._opened_at is None:
            return STATE_CLOSED
        if self._probe_in_flight:
            return STATE_HALF_OPEN
        if self._clock() - self._opened_at >= self._reset_after:
            return STATE_HALF_OPEN
        return STATE_OPEN


def resolve_path(path: str, **values: str) -> tuple[str, dict[str, str]]:
    """把构造期传入的路径与本次取值合并成 (path, params)。

    含 `{name}` 占位符时按模板替换进路径（RESTful 资源式）；否则原样返回路径、其余取值转
    查询参数。两条写法都映射同一份"路径由构造函数传入"，使内部接口风格差异不必改代码。
    """

    params: dict[str, str] = {}
    resolved = path
    for key, value in values.items():
        placeholder = "{" + key + "}"
        if placeholder in resolved:
            resolved = resolved.replace(placeholder, str(value))
        else:
            params[key] = str(value)
    return resolved, params


def unwrap_envelope(payload: Mapping[str, Any]) -> dict[str, Any]:
    """取出 Envelope 的 data（`_common/openapi.yaml` §components.schemas.Envelope）。

    data 不是对象时退回整个 payload——上游可能直接返回裸对象，硬套 Envelope 会丢数据。
    """

    data = payload.get("data")
    if isinstance(data, dict):
        return dict(data)
    return dict(payload)


def coerce_bool(value: Any) -> bool | None:
    """松散布尔归一：JSON 里 bool 可能被序列化成 "true"/1；其余值（含缺失）→ None。"""

    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        text = value.strip().lower()
        if text in {"true", "1", "yes", "on"}:
            return True
        if text in {"false", "0", "no", "off"}:
            return False
    return None


def coerce_number(value: Any) -> float | None:
    """松散数字归一：接受数字与数字字符串，其余（含 bool）→ None。"""

    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value.strip())
        except ValueError:
            return None
    return None


class InternalHttpClient:
    """服务端内部接口客户端：统一鉴权头 + traceId 透传 + 超时 + 熔断 + 错误归一。

    `transport` 注入位用于 `httpx.MockTransport`（单测无网络，design G10）；
    `breaker` 缺省自建一个，使**每个**客户端都受护栏保护，而不是只有显式注入的才受保护。
    """

    def __init__(
        self,
        base_url: str,
        *,
        internal_token: str = "",
        timeout: float = DEFAULT_TIMEOUT_SECONDS,
        transport: httpx.AsyncBaseTransport | None = None,
        breaker: CircuitBreaker | None = None,
    ) -> None:
        self._base_url = base_url
        self._internal_token = internal_token
        self._timeout = float(timeout)
        self.breaker = breaker if breaker is not None else CircuitBreaker()
        self._client = httpx.AsyncClient(
            base_url=base_url, timeout=self._timeout, transport=transport
        )

    @property
    def base_url(self) -> str:
        return self._base_url

    @property
    def timeout(self) -> float:
        return self._timeout

    async def get_json(self, path: str, *, params: dict | None = None) -> dict:
        """GET 并解析 JSON 对象。"""

        return await self._request("GET", path, params=params)

    async def post_json(
        self, path: str, *, payload: dict | None = None, timeout: float | None = None
    ) -> dict:
        """POST JSON 体并解析 JSON 对象；`timeout` 可逐次覆盖缺省值。"""

        return await self._request("POST", path, payload=payload, timeout=timeout)

    async def aclose(self) -> None:
        """释放底层连接池（进程退出或测试收尾调用）。"""

        await self._client.aclose()

    def _headers(self) -> dict[str, str]:
        """统一鉴权头 + 当前 traceId（新 dict，不改任何调用方入参）。"""

        headers: dict[str, str] = {}
        if self._internal_token:
            headers[INTERNAL_TOKEN_HEADER] = self._internal_token
        trace_id = current_trace_id()
        if trace_id:
            headers = inject(headers, trace_id)
        return headers

    async def _request(
        self,
        method: str,
        path: str,
        *,
        params: dict | None = None,
        payload: dict | None = None,
        timeout: float | None = None,
    ) -> dict:
        if not self.breaker.allow():
            log_event(_logger, "assist.dependency.circuit_open", level="WARNING", path=path)
            raise DependencyUnavailable(_UNAVAILABLE_MESSAGE)

        effective_timeout = self._timeout if timeout is None else float(timeout)
        started = time.monotonic()
        try:
            response = await self._client.request(
                method,
                path,
                params=params,
                json=payload,
                headers=self._headers(),
                timeout=effective_timeout,
            )
        except httpx.HTTPError as exc:
            self.breaker.record_failure()
            self._log_failure(path, exc, started)
            raise DependencyUnavailable(_UNAVAILABLE_MESSAGE) from exc

        status = response.status_code
        if status >= 500:
            self.breaker.record_failure()
            self._log_failure(path, None, started, status=status)
            raise DependencyUnavailable(_UNAVAILABLE_MESSAGE)
        if status >= 400:
            # 上游可达但拒绝：不计熔断失败（见模块 docstring 的判定取舍）
            self.breaker.record_success()
            log_event(
                _logger,
                "assist.dependency.rejected",
                level="WARNING",
                path=path,
                status=status,
            )
            raise UpstreamFailed(f"依赖返回 {status}")

        try:
            payload_json = response.json()
        except ValueError as exc:
            self.breaker.record_failure()
            self._log_failure(path, exc, started, status=status)
            raise DependencyUnavailable(_UNAVAILABLE_MESSAGE) from exc
        if not isinstance(payload_json, dict):
            self.breaker.record_failure()
            self._log_failure(path, None, started, status=status)
            raise DependencyUnavailable(_UNAVAILABLE_MESSAGE)

        self.breaker.record_success()
        log_event(
            _logger,
            "assist.dependency.ok",
            path=path,
            status=status,
            elapsedMs=round((time.monotonic() - started) * 1000, 1),
        )
        return payload_json

    def _log_failure(
        self,
        path: str,
        exc: BaseException | None,
        started: float,
        *,
        status: int | None = None,
    ) -> None:
        """失败日志只记路径/状态/耗时/异常类型，不记请求体与应答体。"""

        log_event(
            _logger,
            "assist.dependency.failed",
            level="WARNING",
            path=path,
            status=status,
            error=type(exc).__name__ if exc is not None else None,
            elapsedMs=round((time.monotonic() - started) * 1000, 1),
        )
