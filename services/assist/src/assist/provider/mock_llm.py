"""LLM 端口替身：可注入固定应答或异常，并记录调用次数供「FAQ 优先」断言。"""

from __future__ import annotations

from assist.port.llm import LlmReply


class MockLlm:
    def __init__(self, reply: LlmReply | None = None, raises: Exception | None = None) -> None:
        self.reply = reply if reply is not None else LlmReply(text="", intent_type="FALLBACK")
        self.raises = raises
        self.calls: int = 0
        self.last_messages: list[dict] | None = None
        self.last_timeout_seconds: float | None = None

    async def complete(self, *, messages: list[dict], timeout_seconds: float = 3.0) -> LlmReply:
        self.calls += 1
        self.last_messages = messages
        self.last_timeout_seconds = timeout_seconds
        if self.raises is not None:
            raise self.raises
        return self.reply
