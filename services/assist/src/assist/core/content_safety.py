"""内容安全：本地词表 + 外部通道开关，未成年加严只在应当加严处生效（design G7 / 主 spec R1）。"""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Iterable

# 主 spec R1 固定的未成年敏感品类；取值集合可变由配置下发，此处为代码内基线
MINOR_SENSITIVE_CATEGORIES = frozenset({"娱乐", "网吧", "医美", "酒类"})

# 内容安全相关开关挂在既有 switches 族（design G14：不新增第六族键）
CONFIG_KEY = "assist.switches"
TERMS_KEY = "content_safety_terms"
EXTERNAL_KEY = "content_safety_external"

# 中文基线词库（随包发布）：配置缺失时的缺省回退；生产由 Nacos 下发覆盖
LEXICON_PATH = Path(__file__).resolve().parent.parent / "data" / "content_safety_terms.json"

# 代码内最小回退词：连词库文件都缺失时才用（正常打包不会走到这里）
DEFAULT_TERMS = ("涉政示例词", "色情示例词", "暴力示例词")
MINOR_TERMS = ("未成年吸烟示例词", "未成年饮酒示例词")


@lru_cache(maxsize=1)
def load_baseline_terms() -> tuple[str, ...]:
    """读取随包基线词库；文件缺失/坏 JSON 时回退 `DEFAULT_TERMS`（不抛异常）。

    返回去重后的词条（保持文件顺序）；词条只含 `term`，分类/严重度供内容治理文档
    使用，运行时不需要它们。生产应通过 Nacos `assist.switches.content_safety_terms`
    覆盖，本文件只作缺省值。
    """

    try:
        raw = json.loads(LEXICON_PATH.read_text(encoding="utf-8"))
        items = raw.get("terms") if isinstance(raw, dict) else raw
        terms = tuple(
            str(item.get("term")).strip()
            for item in items or ()
            if isinstance(item, dict) and str(item.get("term") or "").strip()
        )
    except (OSError, ValueError, TypeError):
        return DEFAULT_TERMS
    return tuple(dict.fromkeys(terms)) or DEFAULT_TERMS


@dataclass(frozen=True)
class SafetyResult:
    """strict 表示本次按未成年口径加严；blocked 表示命中违规。"""

    blocked: bool
    reason: str | None
    strict: bool


def _normalize(text: str) -> str:
    return "".join(text.split()).lower()


class ContentSafety:
    def __init__(
        self,
        terms: Iterable[str] = DEFAULT_TERMS,
        external=None,
        external_enabled: bool = False,
    ) -> None:
        self._terms = tuple(terms)
        self._external = external
        self.external_enabled = external_enabled

    @classmethod
    def from_config(cls, config, external=None) -> ContentSafety:
        """按配置构造：词表取 `assist.switches.content_safety_terms`，外部通道开关取同族。

        非空 list 才覆盖基线词表；缺失/空/类型不对时回退随包基线词库
        `load_baseline_terms()`（design G14 / tasks 9.4）。
        外部通道由调用方注入端口（`assist.port.content_safety.ContentSafetyPort`），
        默认关；即使开关打开，通道故障也只在 `check()` 内降级，不影响构造。
        """
        switches = config.get(CONFIG_KEY, {}) if config is not None else {}
        if not isinstance(switches, dict):
            switches = {}

        configured = switches.get(TERMS_KEY)
        terms: Iterable[str] = load_baseline_terms()
        if isinstance(configured, (list, tuple)):
            cleaned = tuple(str(item).strip() for item in configured if str(item).strip())
            if cleaned:
                terms = cleaned

        return cls(
            terms=terms,
            external=external,
            external_enabled=bool(switches.get(EXTERNAL_KEY, False)),
        )

    async def check(
        self,
        text: str,
        *,
        minor: bool,
        age_known: bool = True,
        categories: Iterable[str] = (),
    ) -> SafetyResult:
        strict = self.is_strict(minor=minor, age_known=age_known, categories=categories)
        normalized = _normalize(text)

        for term in self._terms:
            if _normalize(term) and _normalize(term) in normalized:
                return SafetyResult(True, f"LOCAL_TERM:{term}", strict)

        if strict:
            for term in MINOR_TERMS:
                if _normalize(term) in normalized:
                    return SafetyResult(True, f"MINOR_TERM:{term}", strict)

        if self.external_enabled and self._external is not None:
            try:
                external_blocked = bool(await self._external.check(text))
            except Exception:
                # 外部通道故障不阻断普通问答，降级为仅本地词表（双闸的第一道始终生效）
                external_blocked = False
            if external_blocked:
                return SafetyResult(True, "EXTERNAL", strict)

        return SafetyResult(False, None, strict)

    @staticmethod
    def is_strict(*, minor: bool, age_known: bool, categories: Iterable[str]) -> bool:
        """未成年标识为 true 时全量加严；标识缺失时只对敏感品类加严，其余照常。"""
        if minor:
            return True
        if age_known:
            return False
        return bool(MINOR_SENSITIVE_CATEGORIES & set(categories))
