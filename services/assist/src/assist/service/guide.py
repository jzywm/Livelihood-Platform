"""澄清式导购（tasks 4.4；J3 扩展 / J-13，B-08）。

两阶段：无 answers（或全空）→ 三条模板化追问（用途/预算/给谁用，均可跳过）；有 answers
→ 复用 Recommender 收敛候选，输出 ≤5 个带理由的透明对比（不重复实现排序）。

问答回填口径：purpose/recipient 作为关键词，budget 解析出的数字作为预算上限；
两者都空时回退用原始 query 当关键词。role 预留给未成年人敏感品类加严（组 3/5 接入）。
"""

from __future__ import annotations

import re
from typing import Any

from assist.service.recommend import Recommender

#: 对比上限（openapi GuideResult.comparisons.maxItems = 5）
MAX_COMPARISONS = 5

#: 模板化追问（er.md §6.6 clarifications；openapi ClarifyQuestion 四字段）
CLARIFY_TEMPLATES: tuple[dict, ...] = (
    {
        "key": "purpose",
        "question": "大概做什么用途？",
        "options": ["家庭日常", "厨房烹饪", "食堂/门店用", "田间/农用"],
        "skippable": True,
    },
    {
        "key": "budget",
        "question": "预算大概多少？",
        "options": ["100 元以内", "100-300 元", "300 元以上"],
        "skippable": True,
    },
    {
        "key": "recipient",
        "question": "给谁用？",
        "options": ["自己用", "家人用", "店里/单位用"],
        "skippable": True,
    },
)

_NUMBER = re.compile(r"\d+(?:\.\d+)?")

#: 对比字段（openapi GuideComparison；guide 不输出 category，保持契约字段全集）
_COMPARISON_FIELDS = (
    "itemId",
    "name",
    "price",
    "creditScore",
    "traceComplete",
    "reviewRate",
    "reasons",
)


def _clarifications() -> list[dict]:
    """追问模板的深拷贝（选项列表也复制，调用方改返回值不影响模板）。"""
    return [
        {**template, "options": list(template.get("options") or [])}
        for template in CLARIFY_TEMPLATES
    ]


def _parse_budget(text: Any) -> float | None:
    """从口语预算里取上限数字：「100 元以内」→ 100，「100-300 元」→ 300，「300 元以上」→ 300。"""
    if not isinstance(text, str):
        return None
    numbers = [float(match) for match in _NUMBER.findall(text)]
    return max(numbers) if numbers else None


def _filled(answers: dict | None) -> dict[str, str]:
    """只留非空字符串答案：空串/None 等同「跳过」（三问均可跳过）。"""
    result: dict[str, str] = {}
    for key, value in (answers or {}).items():
        if isinstance(value, str) and value.strip():
            result[key] = value.strip()
    return result


def _to_comparison(candidate: dict) -> dict:
    """openapi Candidate → GuideComparison（只保留对比需要的字段，契约字段全集固定）。"""
    return {field: candidate[field] for field in _COMPARISON_FIELDS}


class Guide:
    """澄清式导购：追问 → 收敛 → 透明对比 ≤5。"""

    def __init__(self, recommender: Recommender) -> None:
        self._recommender = recommender

    async def guide(
        self,
        account_id: str,
        *,
        query: str | None = None,
        answers: dict | None = None,
        role: str = "consumer",
    ) -> dict:
        filled = _filled(answers)
        if not filled:
            # 首次提问或全部跳过：先给模板化追问，不出候选（不臆断用户想买什么）
            return {"clarifications": _clarifications(), "comparisons": []}

        keyword = " ".join(
            filled[key] for key in ("purpose", "recipient") if key in filled
        ).strip()
        if not keyword and isinstance(query, str):
            keyword = query.strip()
        outcome = await self._recommender.recommend(
            account_id,
            keyword=keyword or None,
            budget_max=_parse_budget(filled.get("budget")),
            limit=MAX_COMPARISONS,
            path="guide",
        )
        comparisons = [_to_comparison(candidate) for candidate in outcome.candidates]
        return {"clarifications": [], "comparisons": comparisons[:MAX_COMPARISONS]}
