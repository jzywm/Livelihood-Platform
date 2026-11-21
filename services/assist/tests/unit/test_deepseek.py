"""DeepSeek 通道单测（tasks.md 5.2）。

验收依据：tasks.md 5.2「脱敏后调用、超时/重试/熔断、健康检查与降级开关」；
er.md §7.8（LLM 仅作对话/意图/流程编排、密钥 KMS 注入）；README §4.2（超时/重试/熔断护栏）；
docs/acceptance-m1.md 二「数据不出域」证据用例 test_source_has_no_environ_read。
网络一律用 httpx.MockTransport 替身，离线可跑（design G10）。

说明（待确认）：仓库文档未写 DeepSeek 的请求/响应体形状，本适配器按 OpenAI 兼容
（model + messages）实现，意图字段若不存在则用构造参数 default_intent 兜底。
"""

from __future__ import annotations

import json
import logging
from pathlib import Path

import httpx
import pytest

import assist.provider.deepseek as deepseek_module
from assist.core.http import CircuitBreaker
from assist.port.llm import INTENT_TYPES, LlmUnavailable
from assist.provider.deepseek import DeepSeekLlm

_BASE = "https://api.deepseek.test"
_KEY = "sk-secret-0123456789"
_MODEL = "deepseek-chat"
_MESSAGES = [{"role": "user", "content": "帮我找个 100 元以内的保温杯"}]


class _Recorder:
    """记录请求并回放预设响应/异常，统计真实出网次数。"""

    def __init__(self, response: httpx.Response | None = None, exc: Exception | None = None) -> None:
        self.calls: list[httpx.Request] = []
        self._response = response
        self._exc = exc

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        if self._exc is not None:
            raise self._exc
        assert self._response is not None
        return self._response


def _llm(recorder: _Recorder, **kwargs) -> DeepSeekLlm:
    return DeepSeekLlm(_BASE, _KEY, _MODEL, transport=httpx.MockTransport(recorder), **kwargs)


def _reply(text: str = "好的", **extra: object) -> httpx.Response:
    message = {"role": "assistant", "content": text}
    message.update({key: value for key, value in extra.items() if key in ("intent_type", "intent_key")})
    payload: dict[str, object] = {"choices": [{"index": 0, "message": message}]}
    for key, value in extra.items():
        if key not in message:
            payload[key] = value
    return httpx.Response(200, json=payload)


# ---------------------------------------------------------------------------
# 请求形状与密钥
# ---------------------------------------------------------------------------


async def test_request_body_has_only_model_and_messages() -> None:
    """请求体只含 model/messages：不夹带用户身份、密钥或平台内部字段。"""

    recorder = _Recorder(_reply())
    await _llm(recorder).complete(messages=_MESSAGES)

    request = recorder.calls[0]
    body = json.loads(request.content)
    assert set(body) == {"model", "messages"}
    assert body["model"] == _MODEL
    assert body["messages"] == _MESSAGES
    assert _KEY not in request.content.decode()


async def test_authorization_header_is_bearer() -> None:
    """鉴权头为 Bearer <api_key>（服务端收敛，前端不持密钥）。"""

    recorder = _Recorder(_reply())
    await _llm(recorder).complete(messages=_MESSAGES)

    assert recorder.calls[0].headers["authorization"] == f"Bearer {_KEY}"


async def test_custom_path_is_used() -> None:
    """通道路径可配置（OpenAI 兼容 /chat/completions 为缺省）。"""

    recorder = _Recorder(_reply())
    await _llm(recorder).complete(messages=_MESSAGES)
    assert recorder.calls[0].url.path == "/chat/completions"

    recorder2 = _Recorder(_reply())
    await _llm(recorder2, path="/v1/chat/completions").complete(messages=_MESSAGES)
    assert recorder2.calls[0].url.path == "/v1/chat/completions"


# ---------------------------------------------------------------------------
# 解析与意图兜底
# ---------------------------------------------------------------------------


async def test_complete_returns_text_and_default_intent() -> None:
    """应答无意图字段 → 用构造参数 default_intent（不臆造「从文本猜意图」）。"""

    recorder = _Recorder(_reply("请补充想要的品类"))
    reply = await _llm(recorder).complete(messages=_MESSAGES)

    assert reply.text == "请补充想要的品类"
    assert reply.intent_type == "CLARIFY"
    assert reply.intent_type in INTENT_TYPES
    assert reply.intent_key is None


async def test_complete_reads_intent_from_response() -> None:
    """上游给出 intent_type/intent_key 时采用之（字段名待确认）。"""

    recorder = _Recorder(_reply("为你推荐三款", intent_type="RECOMMEND", intent_key="recommend_1"))
    reply = await _llm(recorder).complete(messages=_MESSAGES)

    assert reply.intent_type == "RECOMMEND"
    assert reply.intent_key == "recommend_1"


async def test_complete_reads_top_level_intent() -> None:
    """顶层 intentType 同样识别（大小写/层级差异容错）。"""

    payload = {"intentType": "NAVIGATE", "choices": [{"message": {"content": "去订单页"}}]}
    recorder = _Recorder(httpx.Response(200, json=payload))
    reply = await _llm(recorder).complete(messages=_MESSAGES)

    assert reply.intent_type == "NAVIGATE"


async def test_invalid_intent_falls_back_to_default() -> None:
    """未知意图值不采信：回退 default_intent（枚举与 openapi IntentType 一致，不新增类型）。"""

    recorder = _Recorder(_reply("嗯", intent_type="SING_A_SONG"))
    reply = await _llm(recorder).complete(messages=_MESSAGES)

    assert reply.intent_type == "CLARIFY"


async def test_custom_default_intent_is_respected() -> None:
    recorder = _Recorder(_reply("兜底"))
    reply = await _llm(recorder, default_intent="FALLBACK").complete(messages=_MESSAGES)

    assert reply.intent_type == "FALLBACK"


# ---------------------------------------------------------------------------
# 超时 / 重试 / 熔断 → LlmUnavailable（上游 4003 由 service 兜底）
# ---------------------------------------------------------------------------


async def test_timeout_raises_llm_unavailable_with_one_retry() -> None:
    """超时 → LlmUnavailable；max_retries=1 表示共 2 次尝试。"""

    recorder = _Recorder(exc=httpx.ConnectTimeout("timeout"))
    with pytest.raises(LlmUnavailable):
        await _llm(recorder).complete(messages=_MESSAGES)

    assert len(recorder.calls) == 2


async def test_zero_retries_means_single_attempt() -> None:
    """max_retries=0 → 只尝试 1 次（成本优先场景）。"""

    recorder = _Recorder(exc=httpx.ConnectTimeout("timeout"))
    with pytest.raises(LlmUnavailable):
        await _llm(recorder, max_retries=0).complete(messages=_MESSAGES)

    assert len(recorder.calls) == 1


async def test_http_5xx_raises_llm_unavailable() -> None:
    """5xx → LlmUnavailable（调用方转 FALLBACK，不纯 AI 硬答）。"""

    recorder = _Recorder(httpx.Response(502, json={"error": "bad gateway"}))
    with pytest.raises(LlmUnavailable):
        await _llm(recorder).complete(messages=_MESSAGES)

    assert len(recorder.calls) == 2


async def test_4xx_does_not_retry() -> None:
    """4xx（如密钥失效）重试无意义：不重试但仍降级为 LlmUnavailable。"""

    recorder = _Recorder(httpx.Response(401, json={"error": "invalid key"}))
    with pytest.raises(LlmUnavailable):
        await _llm(recorder).complete(messages=_MESSAGES)

    assert len(recorder.calls) == 1


async def test_malformed_body_raises_llm_unavailable() -> None:
    recorder = _Recorder(httpx.Response(200, text="not json"))
    with pytest.raises(LlmUnavailable):
        await _llm(recorder).complete(messages=_MESSAGES)


async def test_open_breaker_raises_without_network() -> None:
    """熔断打开 → 直接 LlmUnavailable，一个请求都不发。"""

    breaker = CircuitBreaker(threshold=1)
    breaker.record_failure()
    recorder = _Recorder(_reply())

    with pytest.raises(LlmUnavailable):
        await _llm(recorder, breaker=breaker).complete(messages=_MESSAGES)

    assert recorder.calls == []


async def test_repeated_failures_open_the_breaker() -> None:
    """连续失败把通道熔断（护栏：不把上游打穿）。"""

    recorder = _Recorder(httpx.Response(503, json={}))
    llm = _llm(recorder)

    for _ in range(5):
        with pytest.raises(LlmUnavailable):
            await llm.complete(messages=_MESSAGES)

    assert llm.breaker.state == "open"
    assert await llm.healthy() is False


# ---------------------------------------------------------------------------
# 健康检查
# ---------------------------------------------------------------------------


async def test_healthy_true_without_spending_tokens() -> None:
    """未配置探活路径时 healthy() 不花 token（健康 = 熔断未打开）。"""

    recorder = _Recorder(_reply())
    assert await _llm(recorder).healthy() is True
    assert recorder.calls == []


async def test_healthy_false_when_breaker_open() -> None:
    """熔断打开时健康检查为 False（降级开关据此处置）。"""

    breaker = CircuitBreaker(threshold=1)
    breaker.record_failure()
    assert await _llm(_Recorder(_reply()), breaker=breaker).healthy() is False


async def test_healthy_false_when_probe_endpoint_fails() -> None:
    """配置了探活路径时按真实可达性判定。"""

    recorder = _Recorder(httpx.Response(503, json={}))
    llm = _llm(recorder, health_path="/models")

    assert await llm.healthy() is False
    assert recorder.calls[0].url.path == "/models"


# ---------------------------------------------------------------------------
# 结构性断言：密钥只从构造参数注入、不进日志
# ---------------------------------------------------------------------------

_SOURCE = Path(deepseek_module.__file__)


def test_source_has_no_environ_read() -> None:
    """结构性断言：密钥只从构造参数注入，模块内不读环境变量（KMS/环境变量在装配层读）。"""

    text = _SOURCE.read_text(encoding="utf-8")
    assert "os.environ" not in text
    assert "getenv" not in text
    assert "import os" not in text


def test_source_does_not_log_api_key() -> None:
    """结构性断言：日志调用里不出现 api_key 字段。"""

    text = _SOURCE.read_text(encoding="utf-8")
    assert "api_key=" not in text
    assert "Authorization" in text


async def test_api_key_and_message_text_never_reach_logs(caplog: pytest.LogCaptureFixture) -> None:
    """运行期断言：失败日志不含密钥、也不含对话内容（R-06 原文不落日志）。"""

    caplog.set_level(logging.DEBUG)
    phone = "13800138000"
    recorder = _Recorder(httpx.Response(503, json={}))
    llm = _llm(recorder, max_retries=0)

    with pytest.raises(LlmUnavailable):
        await llm.complete(messages=[{"role": "user", "content": f"我电话 {phone}"}])

    assert _KEY not in caplog.text
    assert phone not in caplog.text
