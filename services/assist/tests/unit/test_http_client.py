"""core/http.py 单测：内部 Token + traceId 注入、超时/5xx 降级、熔断打开短路。

验收依据：tasks.md 5.1「内部 Token + traceId + 超时/熔断/降级」；
services/assist/docs/README.md §4.2「第三方调用超时 / 重试 / 熔断护栏」。
网络一律用 httpx.MockTransport 替身，离线可跑（design G10）。
"""

from __future__ import annotations

import httpx
import pytest

from assist.core.errors import DependencyUnavailable, UpstreamFailed
from assist.core.http import DEFAULT_TIMEOUT_SECONDS, CircuitBreaker, InternalHttpClient
from assist.core.security import INTERNAL_TOKEN_HEADER
from assist.core.trace import TRACE_HEADER, bind_trace_id, current_trace_id

_BASE = "http://acc.assist.internal"
_TOKEN = "internal-secret"
_PATH = "/internal/probe"


@pytest.fixture(autouse=True)
def _reset_trace():
    """隔离 traceId 上下文，避免用例间串味。"""

    bind_trace_id(None)
    yield
    bind_trace_id(None)


class _Recorder:
    """记录每个请求，并按预设返回响应或抛异常（模拟超时/连接失败）。"""

    def __init__(self, response=None, exc: Exception | None = None) -> None:
        self.calls: list[httpx.Request] = []
        self._response = response
        self._exc = exc

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        if self._exc is not None:
            raise self._exc
        if callable(self._response):
            return self._response(request)
        return self._response

    def transport(self) -> httpx.MockTransport:
        return httpx.MockTransport(self)


def _ok(payload: dict | None = None) -> httpx.Response:
    body = payload if payload is not None else {"code": 0, "data": {"ok": True}}
    return httpx.Response(200, json=body)


def _client(recorder: _Recorder, **kwargs) -> InternalHttpClient:
    return InternalHttpClient(
        _BASE, internal_token=_TOKEN, transport=recorder.transport(), **kwargs
    )


def test_default_timeout_is_three_seconds() -> None:
    """护栏基线：出向调用缺省 3s（README §4.2 第三方调用超时护栏）。"""

    assert DEFAULT_TIMEOUT_SECONDS == 3.0


async def test_get_json_sends_internal_token_and_trace_id() -> None:
    """每个出向请求都带内部 Token（统一鉴权头）。"""

    bind_trace_id("3f2a1b9c8d7e6f50")
    recorder = _Recorder(_ok())
    await _client(recorder).get_json(_PATH)

    request = recorder.calls[0]
    assert request.headers[INTERNAL_TOKEN_HEADER] == _TOKEN


async def test_trace_id_header_matches_current_trace_id() -> None:
    """出向 traceId 与当前上下文一致（PDD §6.2 traceId 透传）。"""

    bind_trace_id("abcdef1234567890")
    recorder = _Recorder(_ok())
    client = _client(recorder)

    await client.get_json(_PATH)

    assert recorder.calls[0].headers[TRACE_HEADER] == current_trace_id() == "abcdef1234567890"


async def test_empty_internal_token_omits_header() -> None:
    """未配置内部 Token 时不发空头（空凭证头比缺头更糟）。"""

    recorder = _Recorder(_ok())
    client = InternalHttpClient(_BASE, internal_token="", transport=recorder.transport())

    await client.get_json(_PATH)

    assert INTERNAL_TOKEN_HEADER not in recorder.calls[0].headers


async def test_unbound_trace_id_omits_header() -> None:
    """上下文未绑定 traceId 时不注入空值头。"""

    recorder = _Recorder(_ok())
    await _client(recorder).get_json(_PATH)

    assert TRACE_HEADER not in recorder.calls[0].headers


async def test_path_and_params_forwarded() -> None:
    """路径由调用方（端口构造函数）给出，查询参数原样透传。"""

    recorder = _Recorder(_ok())
    await _client(recorder).get_json(_PATH, params={"account_id": "a_1"})

    request = recorder.calls[0]
    assert request.url.path == _PATH
    assert request.url.params["account_id"] == "a_1"


async def test_post_json_sends_payload_as_json() -> None:
    """写操作把 payload 作为 JSON 体发送。"""

    recorder = _Recorder(_ok({"code": 0, "data": {"ticket_id": "t_1"}}))
    await _client(recorder).post_json(_PATH, payload={"subject": "投诉"})

    request = recorder.calls[0]
    assert request.method == "POST"
    assert request.headers["content-type"] == "application/json"
    assert b'"subject"' in request.content


async def test_default_timeout_applies_to_request() -> None:
    """缺省超时确实落到请求上（而非只有常量）。"""

    recorder = _Recorder(_ok())
    await _client(recorder).get_json(_PATH)

    assert (recorder.calls[0].extensions.get("timeout") or {}).get("read") == pytest.approx(3.0)


async def test_post_json_per_call_timeout_overrides_default() -> None:
    """post_json 支持逐次超时覆盖（不同上游给不同预算）。"""

    recorder = _Recorder(_ok())
    await _client(recorder).post_json(_PATH, payload={}, timeout=1.5)

    assert (recorder.calls[0].extensions.get("timeout") or {}).get("read") == pytest.approx(1.5)


async def test_timeout_maps_to_dependency_unavailable_5002() -> None:
    """超时 → 5002（er.md §7.8 / errors.DependencyUnavailable）。"""

    recorder = _Recorder(exc=httpx.ConnectTimeout("connect timeout"))
    with pytest.raises(DependencyUnavailable) as excinfo:
        await _client(recorder).get_json(_PATH)

    assert excinfo.value.code == 5002
    assert excinfo.value.http_status == 503


async def test_connect_error_maps_to_dependency_unavailable_5002() -> None:
    """连接类错误同样归 5002，不冒泡 httpx 异常。"""

    recorder = _Recorder(exc=httpx.ConnectError("refused"))
    with pytest.raises(DependencyUnavailable) as excinfo:
        await _client(recorder).post_json(_PATH, payload={})

    assert excinfo.value.code == 5002


async def test_http_5xx_maps_to_dependency_unavailable_5002() -> None:
    """上游 5xx = 依赖不可用 → 5002。"""

    recorder = _Recorder(httpx.Response(503, json={"code": 5002}))
    with pytest.raises(DependencyUnavailable) as excinfo:
        await _client(recorder).get_json(_PATH)

    assert excinfo.value.code == 5002


async def test_2xx_non_json_maps_to_dependency_unavailable_5002() -> None:
    """2xx 但非 JSON：视为上游故障（不把 HTML 错误页当数据）。"""

    recorder = _Recorder(httpx.Response(200, text="<html>oops</html>"))
    with pytest.raises(DependencyUnavailable) as excinfo:
        await _client(recorder).get_json(_PATH)

    assert excinfo.value.code == 5002


async def test_4xx_maps_to_upstream_failed_and_keeps_breaker_closed() -> None:
    """4xx 是上游明确拒绝（通道可达），归 4003 且不计熔断失败。"""

    recorder = _Recorder(httpx.Response(404, json={"code": 3006}))
    client = _client(recorder)
    with pytest.raises(UpstreamFailed) as excinfo:
        await client.get_json(_PATH)

    assert excinfo.value.code == 4003
    assert client.breaker.failures == 0
    assert client.breaker.state == "closed"


async def test_breaker_opens_after_threshold_failures() -> None:
    """连续 5 次失败 → 熔断打开、allow() 为 False。"""

    recorder = _Recorder(httpx.Response(503, json={}))
    client = _client(recorder)

    for _ in range(5):
        with pytest.raises(DependencyUnavailable):
            await client.get_json(_PATH)

    assert client.breaker.state == "open"
    assert client.breaker.allow() is False
    assert len(recorder.calls) == 5


async def test_open_breaker_short_circuits_without_network() -> None:
    """熔断打开后下一次请求直接 5002 且不打网络（保护上游）。"""

    recorder = _Recorder(httpx.Response(503, json={}))
    client = _client(recorder)
    for _ in range(5):
        with pytest.raises(DependencyUnavailable):
            await client.get_json(_PATH)

    with pytest.raises(DependencyUnavailable) as excinfo:
        await client.post_json(_PATH, payload={})

    assert excinfo.value.code == 5002
    assert len(recorder.calls) == 5


def test_record_success_resets_failure_count() -> None:
    """成功一次即清零计数（连续失败才熔断）。"""

    breaker = CircuitBreaker(threshold=5)
    for _ in range(4):
        breaker.record_failure()
    assert breaker.failures == 4

    breaker.record_success()

    assert breaker.failures == 0
    assert breaker.state == "closed"
    breaker.record_failure()
    assert breaker.state == "closed"


def test_breaker_half_open_after_reset_window() -> None:
    """冷却期后进入半开：只放行一次探测，成功即回到 closed。"""

    now = [1000.0]
    breaker = CircuitBreaker(threshold=1, reset_after=30.0, clock=lambda: now[0])
    breaker.record_failure()
    assert breaker.state == "open"
    assert breaker.allow() is False

    now[0] += 30.0

    assert breaker.state == "half_open"
    assert breaker.allow() is True
    assert breaker.allow() is False  # 探测在途，不再放行
    breaker.record_success()
    assert breaker.state == "closed"
    assert breaker.failures == 0


def test_half_open_probe_failure_reopens() -> None:
    """半开探测失败 → 立刻回到 open，重新计时。"""

    now = [0.0]
    breaker = CircuitBreaker(threshold=1, reset_after=10.0, clock=lambda: now[0])
    breaker.record_failure()
    now[0] += 10.0
    assert breaker.allow() is True

    breaker.record_failure()

    assert breaker.state == "open"
    assert breaker.allow() is False
