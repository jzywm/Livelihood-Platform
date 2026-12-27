"""对话内推荐的槽位抽取与多轮聚合（tasks 5.1）。

口径：
- 品类只落到真实词表（M1 演示目录：食材 / 酒类）；未知购买对象不猜测，转 CLARIFY 追问；
- 预算只落到固定区间（0-50 / 50-100 / 100-300 / 300+），筛选仍用具体数字上限；
- 时效词（今天送到 / 当日达 / 明天 / 尽快）可识别，但 M1 演示目录与 /assist/recommend
  没有时效字段/参数，不参与筛选，仅在回复里如实说明；
- 最近 3 个用户轮次聚合：新轮覆盖旧轮的同类槽位，缺失槽位由更早轮次补齐。
"""

from __future__ import annotations

import re
from dataclasses import dataclass

#: 品类真实词表（键为候选品类名；同义词仅用于识别，不新增品类）
CATEGORY_TERMS: dict[str, tuple[str, ...]] = {
    "食材": ("食材", "粮油", "食用油", "蔬菜", "菜", "大米", "米", "面粉", "油"),
    "酒类": ("酒类", "黄酒", "酒"),
}

#: 固定预算区间（label, 下限, 上限；300+ 无上限）
BUDGET_RANGES: tuple[tuple[str, float, float | None], ...] = (
    ("0-50", 0.0, 50.0),
    ("50-100", 50.0, 100.0),
    ("100-300", 100.0, 300.0),
    ("300+", 300.0, None),
)

#: 时效词（识别但不筛选：M1 目录无该字段）
DELIVERY_TERMS = ("今天送到", "当日达", "今天到", "明天送", "明天到", "尽快送达", "尽快")

_PURCHASE_TERMS = (
    "想买",
    "我要买",
    "要买",
    "买点",
    "买些",
    "来点",
    "推荐",
    "选购",
    "购买",
    "挑",
)

_UNKNOWN_PATTERN = re.compile(
    r"(?:想买|我要买|要买|买点|买些|来点)(?P<thing>[\u4e00-\u9fa5A-Za-z0-9]{1,10})"
)
_GENERIC_THINGS = {
    "点",
    "些",
    "一些",
    "一点",
    "别的",
    "其他",
    "什么",
    "东西",
    "商品",
    "产品",
}
_RANGE_PATTERN = re.compile(
    r"(?P<low>\d+(?:\.\d+)?)\s*元?\s*(?:-|~|到|至)\s*(?P<high>\d+(?:\.\d+)?)\s*元?"
)
_MAX_PATTERN = re.compile(
    r"(?:预算\s*(?:大概|大约|约|在)?\s*)?(?P<max>\d+(?:\.\d+)?)\s*元?\s*(?:以内|以下|左右|封顶)"
)
_BUDGET_PATTERN = re.compile(
    r"预算\s*(?:大概|大约|约|在)?\s*(?P<max>\d+(?:\.\d+)?)\s*元?"
)


@dataclass(frozen=True)
class Slots:
    """一次/聚合后的槽位；未知对象仅用于追问，不进入筛选。"""

    category: str | None = None
    budget: str | None = None
    budget_min: float | None = None
    budget_max: float | None = None
    delivery: str | None = None
    unknown: str | None = None

    def has_filter(self) -> bool:
        return bool(self.category or self.budget)


def _clean_unknown(raw: str) -> str:
    text = raw
    for prefix in ("一点", "一些", "点", "些"):
        if text.startswith(prefix) and len(text) > len(prefix):
            text = text[len(prefix) :]
            break
    return text.strip("的 ")


def category_from_text(text: str) -> str | None:
    """按真实词表匹配品类（长词优先，避免「食用油」只命中「油」）。"""
    best: tuple[int, str] | None = None
    for category, terms in CATEGORY_TERMS.items():
        for term in terms:
            if term in text and (best is None or len(term) > best[0]):
                best = (len(term), category)
    return best[1] if best else None


def _bucket(low: float | None, high: float | None) -> str | None:
    if high is None and low is None:
        return None
    top = high if high is not None else low
    assert top is not None
    for label, lower, upper in BUDGET_RANGES:
        # 只配置上限（"预算80元"）时也要按落地值归桶，不能用 floor=0 去套非零下限。
        if top >= lower and (upper is None or top <= upper):
            return label
    return BUDGET_RANGES[-1][0]


def extract_slots(text: str) -> Slots:
    """从单轮文本抽取品类、预算区间与时效词。"""
    category = category_from_text(text)
    unknown: str | None = None
    if category is None:
        match = _UNKNOWN_PATTERN.search(text)
        if match:
            thing = _clean_unknown(match.group("thing"))
            if thing and thing not in _GENERIC_THINGS:
                unknown = thing
    budget: str | None = None
    budget_min: float | None = None
    budget_max: float | None = None
    range_match = _RANGE_PATTERN.search(text)
    if range_match:
        low = float(range_match.group("low"))
        high = float(range_match.group("high"))
        if low > high:
            low, high = high, low
        budget_min, budget_max = low, high
        budget = _bucket(low, high)
    else:
        max_match = _MAX_PATTERN.search(text) or _BUDGET_PATTERN.search(text)
        if max_match:
            budget_max = float(max_match.group("max"))
            budget = _bucket(None, budget_max)
    delivery = next((term for term in DELIVERY_TERMS if term in text), None)
    return Slots(
        category=category,
        budget=budget,
        budget_min=budget_min,
        budget_max=budget_max,
        delivery=delivery,
        unknown=unknown,
    )


def has_purchase_intent(texts: list[str]) -> bool:
    return any(term in text for text in texts for term in _PURCHASE_TERMS)


def recent_user_texts(
    history: list,
    current: str,
    max_turns: int = 3,
) -> list[str]:
    """取最近 max_turns 个用户轮次（含当前消息），按时间旧→新返回。"""
    texts: list[str] = []
    for item in history or []:
        if isinstance(item, dict):
            if str(item.get("role") or "user") != "user":
                continue
            content = item.get("content")
            if content is None:
                continue
            texts.append(str(content))
        else:
            texts.append(str(item))
    texts.append(current)
    return texts[-max(1, int(max_turns)) :]


def aggregate_slots(texts: list[str]) -> Slots:
    """聚合最近用户轮次槽位：新轮覆盖、缺失由旧轮补齐；新未知对象清空旧品类。"""
    category: str | None = None
    budget: str | None = None
    budget_min: float | None = None
    budget_max: float | None = None
    delivery: str | None = None
    unknown: str | None = None
    for text in texts:
        found = extract_slots(text)
        if found.category is not None:
            category = found.category
            unknown = None
        elif found.unknown is not None:
            # 用户换了一个词表外的购买对象：不得沿用旧品类冒充理解
            category = None
            unknown = found.unknown
        if found.budget is not None:
            budget = found.budget
            budget_min = found.budget_min
            budget_max = found.budget_max
        if found.delivery is not None:
            delivery = found.delivery
    return Slots(
        category=category,
        budget=budget,
        budget_min=budget_min,
        budget_max=budget_max,
        delivery=delivery,
        unknown=unknown,
    )
