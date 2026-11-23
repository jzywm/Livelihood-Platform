"""规则排序 40/30/20/10 + 画像系数叠加（tasks 4.2 / 4.3；design G5；er.md §6.6）。

合成顺序（design G5，四步不可换序）：

1. **规则分**：信用 40 + 溯源 30 + 价格 20 + 好评 10 → 归一后加权求和；
2. **取画像权重**：PROFILE 的 weights[]（系数，1 为中性），由调用方注入；
3. **系数叠加**：命中某维度的系数乘在该维度分数上（**叠加不替代**规则分，全 1 时排序与
   纯规则排序完全一致——这是 design G5 的可验证断言）；
4. **理由 + 同品同价**：生成透明中文理由（含画像依据），价格字段只读透出、任何权重都不
   得改写 price（不杀熟）。

归一化口径（可手算）：

- credit = 信用分 / 100；trace = 1.0 / 0.0；review = 好评率（0~1）；
- price = (max - price) / (max - min)，min == max 时记 1.0（同价不 penalize）。

本模块是纯函数、无 IO、不 import provider（替身靠注入端口对象）。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from assist.port.catalog import CatalogItem
from assist.port.profile import ProfileWeight

#: 缺省权重（er.md §6.6 / 配置族 assist.recommend.weights）：信用 40 + 溯源 30 + 价格 20 + 好评 10
DEFAULT_WEIGHTS: dict[str, float] = {
    "credit": 40,
    "trace": 30,
    "price": 20,
    "review": 10,
    "credit_threshold": 80,
}

#: 四个计分维度（顺序即理由输出顺序）
WEIGHT_KEYS: tuple[str, ...] = ("credit", "trace", "price", "review")

#: 画像契约的因素码 → 计分维度（design D5 / spec「因素码唯一口径」，P-04）。
#: 十码以 `services/profile/docs/openapi.yaml#HabitFactorCode` 为唯一码表，消费侧不得另立
#: 同义码；None 表示**只进理由、不计分**（M1 只在四维上叠加，职业/年龄等尚未形成可验证的
#: 品类权重，故 OCCUPATION 等先只作为理由依据展示，避免「看起来个性化、实际改了分」的黑盒）。
#: 码表之外的码同样只进理由、不计分，且不抛异常。
FACTOR_TO_DIMENSION: dict[str, str | None] = {
    # —— 画像契约十码（唯一口径）——
    "CREDIT": "credit",
    "TRACE": "trace",
    "PRICE": "price",
    "REVIEW": "review",
    "DELIVERY": "trace",
    "BRAND": "review",
    "PROMO": "price",
    "SPEC": "price",
    "FRESHNESS": "trace",
    "CERT": "trace",
    # —— 旧码：兼容别名，保留不报错，与新码落同一维度 ——
    "SUPPLIER_TRUST": "credit",
    "QUALIFICATION": "trace",
    "TIMELINESS": "trace",
    "DISCOUNT": "price",
    "PRICE_BAND": "price",
    # —— 只进理由、不计分 ——
    "OCCUPATION": None,
    "CATEGORY_PREFERENCE": None,
    "AGE_FIT": None,
    "TIME_SLOT": None,
    "FREQUENCY": None,
    "CHANNEL": None,
}

_DIMENSION_LABELS: dict[str, str] = {
    "credit": "信用",
    "trace": "溯源",
    "price": "价格",
    "review": "好评",
}


@dataclass(frozen=True)
class RankedCandidate:
    """一条排序结果：条目 + 分数 + 透明理由（openapi Candidate.reasons）。"""

    item: CatalogItem
    score: float
    reasons: list[str]


def _clamp01(value: float) -> float:
    """归一到 0~1：超界数据（信用分 120、好评率 1.2）不得把分数推到区间外。"""
    return min(max(float(value), 0.0), 1.0)


def _num(value: float) -> str:
    """理由里的数字：整数不带 .0（信用分 92，而不是信用分 92.0）。"""
    number = float(value)
    return str(int(number)) if number.is_integer() else f"{number:g}"


def _merge_weights(weights: Mapping[str, float] | None) -> dict[str, float]:
    """配置权重缺失/键不全时回退缺省；未知键忽略（坏配置不得改排序口径）。"""
    merged = dict(DEFAULT_WEIGHTS)
    for key, value in (weights or {}).items():
        if key in merged:
            merged[key] = float(value)
    return merged


def _profile_coefficients(
    profile_weights: Iterable[ProfileWeight],
) -> tuple[dict[str, float], dict[str, list[tuple[str, float]]], list[str]]:
    """把画像权重折成维度系数。

    返回 (维度系数, 维度→命中的(因素码, 系数)列表, 只进理由的说明)。同一维度多次命中按
    乘性叠加；系数为 1.0 视为中性、不留任何痕迹（理由里也不出现，避免噪音）。

    因素码口径（spec「因素码唯一口径」/ design D5）：

    - 空字符串与 ``None`` 视为「无因素码」，**静默丢弃**：不进理由、不计分（不是未识别码）；
    - 非空但不在码表内的码：不计分，仍进理由并如实标注，绝不抛异常；写入理由前把码值
      截断到 32 字符（超长码不得原样进理由）。
    """
    coefficients: dict[str, float] = {}
    applied: dict[str, list[tuple[str, float]]] = {}
    notes: list[str] = []
    for weight in profile_weights or ():
        raw_code = getattr(weight, "factor_code", None)
        if not raw_code:
            # 空字符串 / None = 无因素码，静默丢弃（不进理由、不计分）。
            continue
        code = str(raw_code)
        value = float(getattr(weight, "weight", 1.0))
        if code not in FACTOR_TO_DIMENSION:
            # 码表之外的码：不计分，但照样进理由、不抛异常；超长码截断到 32 字符。
            notes.append(
                f"参考画像特征 {code[:32]}（不在画像因素码表内，只作理由展示，不参与排序计分）"
            )
            continue
        dimension = FACTOR_TO_DIMENSION[code]
        if dimension is None:
            if value != 1.0:
                notes.append(f"参考画像特征 {code}（M1 只作理由展示，不参与排序计分）")
            continue
        coefficients[dimension] = coefficients.get(dimension, 1.0) * value
        if value != 1.0:
            applied.setdefault(dimension, []).append((code, value))
    return coefficients, applied, notes


def _price_dimensions(items: Sequence[CatalogItem]) -> list[float]:
    """价格维度：最便宜 1.0、最贵 0.0；全部同价时一律 1.0（同价不应被判为劣势）。"""
    prices = [float(item.price) for item in items]
    high, low = max(prices), min(prices)
    if high == low:
        return [1.0 for _ in prices]
    return [(high - price) / (high - low) for price in prices]


def _reason_price(price: float, high: float, low: float) -> str:
    if high == low:
        return f"价格与同类持平（{_num(price)} 元）"
    if price == low:
        return f"价格为同类最低（{_num(price)} 元）"
    if price == high:
        return f"价格为同类最高（{_num(price)} 元）"
    gap = (high - price) / high * 100
    return f"价格处于同类中位（{_num(price)} 元，较最贵的同类低 {gap:.0f}%）"


def _credit_reason(item: CatalogItem, threshold: float) -> str:
    """信用理由必须与事实一致：未达阈值时说未达，不在理由里替它「过关」。"""
    credit = float(item.credit_score)
    head = f"供应商信用分 {_num(credit)}"
    if credit >= threshold:
        return f"{head}，满足放心候选阈值（≥{_num(threshold)}）"
    return f"{head}，低于放心候选阈值（≥{_num(threshold)}）"


def _reasons(
    item: CatalogItem,
    *,
    credit_threshold: float,
    price_high: float,
    price_low: float,
    applied: Mapping[str, list[tuple[str, float]]],
    notes: Sequence[str],
) -> list[str]:
    """模板化透明理由：信用 / 溯源 / 价格相对位置 / 好评率 + 画像依据。"""
    reasons = [
        _credit_reason(item, credit_threshold),
        "溯源完整，可扫码验真" if item.trace_complete else "溯源链不完整，仅供提示参考",
        _reason_price(float(item.price), price_high, price_low),
        f"好评率 {round(float(item.review_rate) * 100)}%",
    ]
    for dimension in WEIGHT_KEYS:
        for code, value in applied.get(dimension, []):
            reasons.append(
                f"画像依据：{code} 使{_DIMENSION_LABELS[dimension]}维度加权 ×{value:g}"
                "（叠加不替代规则分）"
            )
    reasons.extend(notes)
    return reasons


def eligible(items: Iterable[CatalogItem], threshold: float | None = None) -> list[CatalogItem]:
    """候选过滤：在售 + 信用分 ≥ 阈值（缺省 80）+ 溯源完整。三条都满足才算达标。"""
    limit = float(DEFAULT_WEIGHTS["credit_threshold"] if threshold is None else threshold)
    return [
        item
        for item in items
        if item.on_sale and item.trace_complete and float(item.credit_score) >= limit
    ]


def rank(
    items: Iterable[CatalogItem],
    weights: Mapping[str, float] | None = None,
    profile_weights: Iterable[ProfileWeight] = (),
) -> list[RankedCandidate]:
    """按规则分 + 画像系数排序；分数降序，同分按 item_id 升序（稳定、可重复）。"""
    data = list(items)
    if not data:
        return []
    merged = _merge_weights(weights)
    coefficients, applied, notes = _profile_coefficients(profile_weights)
    price_dims = _price_dimensions(data)
    prices = [float(item.price) for item in data]
    price_high, price_low = max(prices), min(prices)
    ranked: list[RankedCandidate] = []
    for index, item in enumerate(data):
        dimensions = {
            "credit": _clamp01(float(item.credit_score) / 100.0),
            "trace": 1.0 if item.trace_complete else 0.0,
            "price": price_dims[index],
            "review": _clamp01(float(item.review_rate)),
        }
        score = sum(
            dimensions[dimension] * coefficients.get(dimension, 1.0) * merged[dimension]
            for dimension in WEIGHT_KEYS
        )
        ranked.append(
            RankedCandidate(
                item=item,
                score=round(score, 6),
                reasons=_reasons(
                    item,
                    credit_threshold=merged["credit_threshold"],
                    price_high=price_high,
                    price_low=price_low,
                    applied=applied,
                    notes=notes,
                ),
            )
        )
    ranked.sort(key=lambda entry: (-entry.score, entry.item.item_id))
    return ranked


def to_candidate_dict(ranked: RankedCandidate) -> dict:
    """转 openapi Candidate（驼峰字段）。price 原样透出：任何权重都不得改写价格。"""
    item = ranked.item
    return {
        "itemId": item.item_id,
        "name": item.name,
        "category": item.category,
        "price": item.price,
        "creditScore": item.credit_score,
        "traceComplete": item.trace_complete,
        "reviewRate": item.review_rate,
        "reasons": list(ranked.reasons),
    }
