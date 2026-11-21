"""LLM 出向端口：意图六类枚举与调用契约（design G3）。"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

# 与 openapi.yaml components.schemas.IntentType 一致，不新增类型（design G3）
INTENT_TYPES = ("FAQ", "NAVIGATE", "RECOMMEND", "CLARIFY", "OPERATE", "FALLBACK")


@dataclass(frozen=True)
class LlmReply:
    """LLM 应答：正文、意图分类结果与可选意图键。"""

    text: str
    intent_type: str
    intent_key: str | None = None


class LlmUnavailable(Exception):
    """LLM 通道不可用（超时/熔断/上游错误），调用方必须降级到 FALLBACK。"""


class LlmPort(Protocol):
    """对话/意图编排端口（设计仅允许作对话与意图，不做工具调用）。"""

    async def complete(self, *, messages: list[dict], timeout_seconds: float = 3.0) -> LlmReply: ...
