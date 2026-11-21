"""意图分类：FAQ 规则优先、未命中走 LLM 六类、不可用降级 FALLBACK（design G3）。"""

from __future__ import annotations

import threading
from dataclasses import dataclass

from assist.port.llm import INTENT_TYPES, LlmPort
from assist.service.faq import FaqHit, FaqLibrary

_COUNTER_KEYS = ("classify_total", "faq_hit", "llm_classified", "fallback")
_STATS: dict[str, int] = dict.fromkeys(_COUNTER_KEYS, 0)
_LOCK = threading.Lock()


def _bump(key: str) -> None:
    with _LOCK:
        _STATS[key] += 1


def reset_intent_stats() -> None:
    with _LOCK:
        for key in _COUNTER_KEYS:
            _STATS[key] = 0


def intent_stats() -> dict[str, float]:
    """进程内累计计数，供指标聚合 JOB（tasks 6.1）读取 FAQ 命中率，不含个体明细。"""
    with _LOCK:
        snapshot: dict[str, float] = dict(_STATS)
    total = snapshot["classify_total"]
    snapshot["faq_hit_rate"] = round(snapshot["faq_hit"] / total, 4) if total else 0.0
    return snapshot


@dataclass(frozen=True)
class IntentResult:
    """分类结果：intent_type 恒为 INTENT_TYPES 之一。"""

    intent_type: str
    intent_key: str | None
    faq_hit: FaqHit | None


class IntentClassifier:
    def __init__(self, faq: FaqLibrary, llm: LlmPort | None = None) -> None:
        self._faq = faq
        self._llm = llm

    async def classify(self, text: str, role: str, *, llm_available: bool = True) -> IntentResult:
        _bump("classify_total")

        hit = self._faq.match(text, role)
        if hit is not None:
            # 命中即答，绝不触达 LLM（容量前提是 FAQ 命中率 ≥60%）
            _bump("faq_hit")
            return IntentResult("FAQ", hit.rule.key, hit)

        if self._llm is not None and llm_available:
            try:
                reply = await self._llm.complete(
                    messages=[{"role": "user", "content": text}], timeout_seconds=3.0
                )
            except Exception:
                # LlmUnavailable 与其它上游异常一律降级（design G3：不出现纯 AI 硬答）
                _bump("fallback")
                return IntentResult("FALLBACK", None, None)
            if reply.intent_type in INTENT_TYPES:
                _bump("llm_classified")
                return IntentResult(reply.intent_type, reply.intent_key, None)

        _bump("fallback")
        return IntentResult("FALLBACK", None, None)
