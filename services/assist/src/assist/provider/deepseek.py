"""DeepSeek 通道适配器（tasks.md 5.2；er.md §7.8 LLM 只作对话/意图/流程编排）。

口径来源：er.md §7.8（仅对话/意图/流程编排、不开放自由工具调用、密钥 KMS 注入、不入库不入日志）、
docs/README.md §4.2（第三方调用超时/重试/熔断护栏）、核心成果 PDD §6.1「大模型云 API 由 Python
服务收敛、前端不持有密钥」、design G2/G3（LLM 只在交互链路内调用，失败走 4003 兜底）。

## 边界（都在断言里）

- **只发送 messages**：请求体只有 `model` + `messages`。messages 已由调用方（service/chat.py）
  脱敏——适配器**不做**脱敏，也不额外拼系统提示、不夹带用户身份/账号/画像：多带一个字段就是
  一次不可控的出域。
- **密钥只从构造参数读取**：本模块不做任何环境变量读取、不读文件、不打印密钥；注入点在
  装配层（环境变量/KMS）。日志只记 model/路径/状态/耗时/异常类型。
- **失败一律 `LlmUnavailable`**：超时、连接错误、5xx、4xx、应答不可解析都归一为这一个异常，
  由编排层转 4003 + FALLBACK + FAQ/人工入口（不纯 AI 硬答）。
- **意图不臆造**：应答里没有意图字段时用构造参数 `default_intent`；不从文本猜意图。
  上游给了但不在 `INTENT_TYPES` 里也不采信（枚举与 openapi IntentType 一致，不新增类型）。

## 重试与熔断的计数口径

`max_retries` 是**重试次数**（不含首次尝试）：`max_retries=1` → 最多 2 次出网。只有超时/连接
错误/5xx 重试——4xx（密钥失效、参数非法）重试无意义，白烧一次预算。熔断按**逻辑调用**计数：
一次 complete() 无论重试几次，最终失败只计一次失败，否则阈值 5 会被重试悄悄放大成 2.5 次调用。

## 健康检查不烧 token

`healthy()` 缺省只反映熔断状态；只有装配层显式给出 `health_path`（DeepSeek 的免费探活端点）时
才真的发一次 GET。对话接口是计费接口，用它探活等于把健康检查变成成本项。

（待确认：仓库文档未写 DeepSeek 的请求/响应体形状与意图字段名，故按 OpenAI 兼容
`model`/`messages` 与 `choices[0].message.content` 实现，意图字段认
`intent_type`/`intentType`/`intent_key`/`intentKey`（顶层或 message 内），缺失即用
`default_intent`；是否向外部平台透传内部 X-Trace-Id 亦未定，本适配器**不**透传。）
"""

from __future__ import annotations

import time

import httpx

from assist.core.http import STATE_OPEN, CircuitBreaker
from assist.core.logging import get_logger, log_event
from assist.port.llm import INTENT_TYPES, LlmReply, LlmUnavailable

__all__ = ["DeepSeekLlm"]

#: 缺省通道路径（OpenAI 兼容；可被构造参数覆盖）
DEFAULT_CHAT_PATH = "/chat/completions"

_logger = get_logger("assist.provider.deepseek")

#: 意图字段候选名（顶层与 message 内都认）
_INTENT_KEYS = ("intent_type", "intentType")
_INTENT_KEY_KEYS = ("intent_key", "intentKey")


class _MalformedReply(Exception):
    """应答不是可解析的 OpenAI 兼容结构（内部用，对外统一成 LlmUnavailable）。"""


class DeepSeekLlm:
    """DeepSeek 开放平台客户端（LLM 端口实现）。

    `transport` 注入位用于 `httpx.MockTransport`（单测无网络，design G10）；
    `breaker` 缺省自建一个，使通道默认受护栏保护。
    """

    def __init__(
        self,
        base_url: str,
        api_key: str,
        model: str,
        *,
        path: str = DEFAULT_CHAT_PATH,
        timeout: float = 3.0,
        transport: httpx.AsyncBaseTransport | None = None,
        breaker: CircuitBreaker | None = None,
        max_retries: int = 1,
        default_intent: str = "CLARIFY",
        health_path: str | None = None,
    ) -> None:
        self._base_url = base_url
        self._api_key = api_key
        self._model = model
        self._path = path
        self._timeout = float(timeout)
        self._max_retries = max(0, int(max_retries))
        self._default_intent = default_intent if default_intent in INTENT_TYPES else "CLARIFY"
        self._health_path = health_path
        self.breaker = breaker if breaker is not None else CircuitBreaker()
        self._client = httpx.AsyncClient(
            base_url=base_url, timeout=self._timeout, transport=transport
        )

    @property
    def model(self) -> str:
        return self._model

    @property
    def default_intent(self) -> str:
        return self._default_intent

    async def complete(self, *, messages: list[dict], timeout_seconds: float = 3.0) -> LlmReply:
        """发一次对话补全（含受限重试）；失败一律 `LlmUnavailable`。"""

        if not self.breaker.allow():
            log_event(
                _logger, "assist.llm.circuit_open", level="WARNING", model=self._model
            )
            raise LlmUnavailable("LLM 熔断打开，已转兜底链路")

        body = {"model": self._model, "messages": messages}
        attempts = 1 + self._max_retries
        last_error: BaseException | None = None

        for attempt in range(1, attempts + 1):
            started = time.monotonic()
            try:
                response = await self._client.post(
                    self._path,
                    json=body,
                    headers=self._headers(),
                    timeout=float(timeout_seconds),
                )
            except httpx.HTTPError as exc:
                last_error = exc
                self._log_attempt("timeout", attempt, attempts, started)
                continue

            status = response.status_code
            if status >= 500:
                last_error = None
                self._log_attempt("upstream_error", attempt, attempts, started, status=status)
                continue
            if status >= 400:
                # 上游可达但拒绝（密钥失效/参数非法）：重试无意义，且不算可用性故障
                self._log_attempt("rejected", attempt, attempts, started, status=status)
                raise LlmUnavailable(f"LLM 返回 {status}")

            try:
                reply = self._parse(response)
            except _MalformedReply as exc:
                self.breaker.record_failure()
                self._log_attempt("malformed", attempt, attempts, started, status=status)
                raise LlmUnavailable("LLM 应答无法解析，已转兜底链路") from exc

            self.breaker.record_success()
            log_event(
                _logger,
                "assist.llm.completed",
                model=self._model,
                intentType=reply.intent_type,
                attempt=attempt,
                elapsedMs=round((time.monotonic() - started) * 1000, 1),
            )
            return reply

        # 重试耗尽：一次逻辑调用只计一次失败（见模块 docstring 的计数口径）
        self.breaker.record_failure()
        raise LlmUnavailable("LLM 超时或不可用，已转兜底链路") from last_error

    async def healthy(self) -> bool:
        """通道是否可用：熔断未打开，且（配置了探活路径时）探活端点可达。"""

        if self.breaker.state == STATE_OPEN:
            return False
        if not self._health_path:
            return True
        try:
            response = await self._client.get(
                self._health_path, headers=self._headers(), timeout=self._timeout
            )
        except httpx.HTTPError as exc:
            self.breaker.record_failure()
            log_event(
                _logger,
                "assist.llm.health_failed",
                level="WARNING",
                model=self._model,
                error=type(exc).__name__,
            )
            return False
        if response.status_code >= 500:
            self.breaker.record_failure()
            log_event(
                _logger,
                "assist.llm.health_failed",
                level="WARNING",
                model=self._model,
                status=response.status_code,
            )
            return False
        return True

    async def aclose(self) -> None:
        """释放底层连接池。"""

        await self._client.aclose()

    def _headers(self) -> dict[str, str]:
        """鉴权头：Bearer 密钥。不透传内部 X-Trace-Id（外部平台无需内部标识）。"""

        return {"Authorization": f"Bearer {self._api_key}"}

    def _parse(self, response: httpx.Response) -> LlmReply:
        """按 OpenAI 兼容形状取正文与意图；结构不符抛 `_MalformedReply`。"""

        try:
            payload = response.json()
        except ValueError as exc:
            raise _MalformedReply("body is not json") from exc
        if not isinstance(payload, dict):
            raise _MalformedReply("body is not an object")

        text = ""
        intent = None
        intent_key = None
        choices = payload.get("choices")
        if isinstance(choices, list) and choices:
            first = choices[0] if isinstance(choices[0], dict) else {}
            message = first.get("message")
            if isinstance(message, dict):
                content = message.get("content")
                text = content if isinstance(content, str) else ""
                intent = _pick(message, _INTENT_KEYS)
                intent_key = _pick(message, _INTENT_KEY_KEYS)
            intent = intent if intent is not None else _pick(first, _INTENT_KEYS)

        intent = intent if intent is not None else _pick(payload, _INTENT_KEYS)
        intent_key = intent_key if intent_key is not None else _pick(payload, _INTENT_KEY_KEYS)

        resolved = intent if isinstance(intent, str) and intent in INTENT_TYPES else self._default_intent
        key = intent_key if isinstance(intent_key, str) and intent_key else None
        return LlmReply(text=text, intent_type=resolved, intent_key=key)

    def _log_attempt(
        self,
        reason: str,
        attempt: int,
        attempts: int,
        started: float,
        *,
        status: int | None = None,
    ) -> None:
        """记录一次尝试：只记状态与耗时，不记 messages 与密钥。"""

        log_event(
            _logger,
            "assist.llm.attempt_failed",
            level="WARNING",
            model=self._model,
            reason=reason,
            status=status,
            attempt=attempt,
            attempts=attempts,
            elapsedMs=round((time.monotonic() - started) * 1000, 1),
        )


def _pick(data: dict, keys: tuple[str, ...]) -> object | None:
    """按候选名取第一个非 None 值（命名差异容错）。"""

    for key in keys:
        value = data.get(key)
        if value is not None:
            return value
    return None
