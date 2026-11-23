"""习惯计算引擎：90 天滚动窗口、账户 × 品类汇总、十类因素权重归一。

纯函数实现，对应 `openspec/changes/implement-profile-habits/design.md` D3：

- **只算不存**：本模块不 import 数据库 / 缓存 / HTTP 客户端，不读写文件，不打日志（R2）；
- **90 天滚动窗口**：窗口含首尾两天，`period_end` 为最后一天，默认起始日 = `period_end - 89 天`；
- **账户 × 品类汇总**：窗口内按品类聚合事件量与衰减样本量，产出 `CATEGORY_PREF` 习惯结论；
- **十类因素权重归一**：因素码固定为 R1 的十值，按衰减加权量归一，分母为 0 时全部返回 0.0，
  不在码表内的因素码忽略（spec「未识别码只进理由不计分」）；
- **最小样本量 20**：低于阈值时结论置信度由 `decay.confidence` 折减，`is_empty` 置真，
  引擎仍保留结论（低置信度可被追溯），是否投影为空数组由 api 层决定。

design 未钉死的边角取值（本组取舍见 DEVIATION）：

- 窗口起始日按「含首尾」计：90 天 = `period_end - 89 天` 到 `period_end`；
- 调用方给了更早的 `period_start` 时按滚动窗口截断（窗口不被拉长），给了更晚的起始日时用更晚的；
- 未来日期（`stat_date > period_end`）不在窗口内；窗口内的未来相对日由 `decay_weight` 兜底为 1.0；
- `factorSnapshot` 中的非数值 / 非正数 / 未知码一律忽略，不报错；
- 只有包含品类码的行参与品类习惯，无品类码的行只参与因素汇总与账户样本量。
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from datetime import date, timedelta

from aicore.service.habit.decay import MIN_SAMPLE_COUNT, confidence, decay_weight
from aicore.service.habit.evidence import Evidence, build_evidence

#: 默认滚动窗口天数（`design.md` D3 / openapi 请求缺省值）。
DEFAULT_WINDOW_DAYS = 90

#: 因素码唯一码表（R1 / `design.md` D5），顺序即契约顺序，不得新增或改名。
FACTOR_CODES: tuple[str, ...] = (
    "PRICE",
    "CREDIT",
    "TRACE",
    "REVIEW",
    "DELIVERY",
    "BRAND",
    "PROMO",
    "SPEC",
    "FRESHNESS",
    "CERT",
)

#: 码表集合，用于忽略未知因素码（不另立同义码）。
FACTOR_CODE_SET: frozenset[str] = frozenset(FACTOR_CODES)

#: 样本来源的合法取值（openapi `sampleSource`）。
SAMPLE_SOURCES: frozenset[str] = frozenset({"BEHAVIOR", "PURCHASE", "MIXED"})

#: 缺省样本来源：M1 无交易数据时必须如实标 `BEHAVIOR`（spec「无交易期样本来源如实标注」）。
DEFAULT_SAMPLE_SOURCE = "BEHAVIOR"

#: 本组产出的习惯类型：当前入参字段只支持从品类聚合推导品类偏好。
HABIT_TYPE_CATEGORY_PREF = "CATEGORY_PREF"


@dataclass(frozen=True, slots=True)
class BehaviorDailyAgg:
    """一条行为日聚合（PROFILE `behavior_daily_agg` 的一行，已脱敏、不含对话原文）。"""

    stat_date: date
    event_type: str
    event_count: int
    category_code: str | None = None
    dwell_seconds: int = 0
    price_band: str | None = None
    factor_snapshot: Mapping[str, float] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if self.event_count < 0:
            raise ValueError("event_count 不得为负数")


@dataclass(frozen=True, slots=True)
class CategoryAggregate:
    """窗口内一个 账户 × 品类 的汇总（纯数据，不做任何 IO）。"""

    account_id: str
    category_code: str
    sample_count: int
    decayed_sample_count: float
    sources: tuple[BehaviorDailyAgg, ...]


@dataclass(frozen=True, slots=True)
class FactorWeight:
    """一类因素的结论：只含权重、置信度、样本量与结构化证据，不含人格标签。"""

    factor_code: str
    weight: float
    confidence: float
    sample_count: int
    decayed_weight: float
    evidence: tuple[Evidence, ...]


@dataclass(frozen=True, slots=True)
class HabitConclusion:
    """一条习惯结论：习惯类型 + 主题键 + 权重 / 置信度 / 样本量 / 证据。"""

    habit_type: str
    topic_key: str
    weight: float
    confidence: float
    sample_count: int
    evidence: tuple[Evidence, ...]


@dataclass(frozen=True, slots=True)
class HabitSummary:
    """一次习惯汇总的完整结果（无状态计算的返回值）。"""

    account_id: str
    period_start: date
    period_end: date
    window_days: int
    habits: tuple[HabitConclusion, ...]
    factors: tuple[FactorWeight, ...]
    is_empty: bool
    sample_count: int
    sample_source: str


def resolve_window_start(period_end: date, *, window_days: int = DEFAULT_WINDOW_DAYS) -> date:
    """返回含首尾的滚动窗口起始日：`period_end - (window_days - 1) 天`。

    90 天窗口因此覆盖 `period_end - 89 天` 到 `period_end` 共 90 个自然日。
    `window_days < 1` 属调用方错误。
    """
    if window_days < 1:
        raise ValueError("window_days 必须为正数")
    return period_end - timedelta(days=window_days - 1)


def aggregate_by_category(
    account_id: str,
    rows: Iterable[BehaviorDailyAgg],
    *,
    period_start: date,
    period_end: date,
) -> tuple[CategoryAggregate, ...]:
    """按 账户 × 品类 汇总窗口内的日聚合，返回按衰减样本量降序的品类列表。

    - 只统计 `period_start <= stat_date <= period_end` 且带品类码、事件数大于 0 的行；
    - `sample_count` 是原始事件数，`decayed_sample_count` 是按 `period_end` 衰减后的加权量；
    - `sources` 保留参与汇总的原始行（按日期、事件类型排序），供证据生成使用。
    """
    if not account_id.strip():
        raise ValueError("account_id 不得为空")
    if period_start > period_end:
        raise ValueError("period_start 不得晚于 period_end")

    grouped: dict[str, list[BehaviorDailyAgg]] = {}
    for row in rows:
        if not _in_window(row.stat_date, period_start, period_end):
            continue
        if row.event_count <= 0 or not row.category_code:
            continue
        grouped.setdefault(row.category_code, []).append(row)

    aggregates: list[CategoryAggregate] = []
    for category_code in sorted(grouped):
        sources = tuple(
            sorted(grouped[category_code], key=lambda row: (row.stat_date, row.event_type))
        )
        aggregates.append(
            CategoryAggregate(
                account_id=account_id,
                category_code=category_code,
                sample_count=sum(row.event_count for row in sources),
                decayed_sample_count=sum(
                    row.event_count * decay_weight((period_end - row.stat_date).days)
                    for row in sources
                ),
                sources=sources,
            )
        )
    return tuple(
        sorted(aggregates, key=lambda agg: (-agg.decayed_sample_count, agg.category_code))
    )


def normalize_factor_weights(totals: Mapping[str, float]) -> dict[str, float]:
    """把十类因素的衰减加权量归一为权重，固定返回十个码、顺序同 `FACTOR_CODES`。

    - 未知码忽略（不另立同义码），非数值 / 非正数 / 非有限值按 0 计；
    - 先按最大码值同比例缩放再求和：极大值（如两码各 1e308）直接相加会溢出为 `inf`
      并让全部权重静默变成 0，缩放后权重仍有限、和仍为 1；
    - 分母为 0（窗口内没有任何可识别因素证据）时全部返回 0.0，不做除零。
    """
    positive = {code: _as_positive_number(totals.get(code, 0.0)) for code in FACTOR_CODES}
    max_value = max(positive.values())
    if max_value <= 0:
        return dict.fromkeys(FACTOR_CODES, 0.0)
    scaled = {code: positive[code] / max_value for code in FACTOR_CODES}
    denominator = sum(scaled.values())
    if not math.isfinite(denominator) or denominator <= 0:
        return dict.fromkeys(FACTOR_CODES, 0.0)
    return {code: scaled[code] / denominator for code in FACTOR_CODES}


def summarize(
    account_id: str,
    rows: Iterable[BehaviorDailyAgg],
    *,
    period_end: date,
    period_start: date | None = None,
    window_days: int = DEFAULT_WINDOW_DAYS,
    min_sample_count: int = MIN_SAMPLE_COUNT,
    sample_source: str = DEFAULT_SAMPLE_SOURCE,
) -> HabitSummary:
    """执行一次无状态习惯汇总（90 天滚动窗口 + 十类因素归一 + 最小样本量折减）。

    参数：

    - `period_end`：统计窗口最后一天（含），也是时间衰减的参照日；
    - `period_start`：可选；缺省按滚动窗口计算。更早的起始日按窗口截断，
      更晚的起始日按调用方给的（窗口只会变窄，不会被拉长）；
    - `min_sample_count`：最小样本量，缺省 20；低于该值时 `is_empty=True` 且置信度折减；
    - `sample_source`：`BEHAVIOR` / `PURCHASE` / `MIXED`，缺省如实标 `BEHAVIOR`。

    返回的 `habits` 只含 `CATEGORY_PREF`（当前入参只支持品类聚合推导）；
    `factors` 固定十个码，权重之和为 1（无证据时为 0）。`is_empty` 只表示样本不足，
    结论仍带低置信度返回，投影为空数组与否由 api 层按契约决定。
    """
    if not account_id.strip():
        raise ValueError("account_id 不得为空")
    if min_sample_count <= 0:
        raise ValueError("min_sample_count 必须为正数")
    if sample_source not in SAMPLE_SOURCES:
        raise ValueError(f"sample_source 必须是 {sorted(SAMPLE_SOURCES)} 之一")

    rolling_start = resolve_window_start(period_end, window_days=window_days)
    if period_start is None:
        effective_start = rolling_start
    else:
        if period_start > period_end:
            raise ValueError("period_start 不得晚于 period_end")
        effective_start = max(period_start, rolling_start)

    window_rows = tuple(
        row for row in rows if _in_window(row.stat_date, effective_start, period_end)
    )
    sample_count = sum(row.event_count for row in window_rows)
    aggregates = aggregate_by_category(
        account_id, window_rows, period_start=effective_start, period_end=period_end
    )

    habits = _build_habits(
        aggregates, period_end=period_end, min_sample_count=min_sample_count
    )
    factors = _build_factors(
        window_rows, period_end=period_end, min_sample_count=min_sample_count
    )
    return HabitSummary(
        account_id=account_id,
        period_start=effective_start,
        period_end=period_end,
        window_days=(period_end - effective_start).days + 1,
        habits=habits,
        factors=factors,
        is_empty=sample_count < min_sample_count,
        sample_count=sample_count,
        sample_source=sample_source,
    )


def _build_habits(
    aggregates: tuple[CategoryAggregate, ...],
    *,
    period_end: date,
    min_sample_count: int,
) -> tuple[HabitConclusion, ...]:
    """把品类汇总转成习惯结论：权重为品类衰减样本量占比，置信度按品类样本量。"""
    total_decayed = sum(aggregate.decayed_sample_count for aggregate in aggregates)
    conclusions: list[HabitConclusion] = []
    for aggregate in aggregates:
        weight = (
            aggregate.decayed_sample_count / total_decayed if total_decayed > 0 else 0.0
        )
        conclusions.append(
            HabitConclusion(
                habit_type=HABIT_TYPE_CATEGORY_PREF,
                topic_key=aggregate.category_code,
                weight=weight,
                confidence=confidence(
                    aggregate.sample_count, min_sample_count=min_sample_count
                ),
                sample_count=aggregate.sample_count,
                evidence=build_evidence(
                    aggregate.sources,
                    conclusion=f"品类偏好 {aggregate.category_code}",
                    reference_date=period_end,
                ),
            )
        )
    return tuple(conclusions)


def _build_factors(
    rows: tuple[BehaviorDailyAgg, ...],
    *,
    period_end: date,
    min_sample_count: int,
) -> tuple[FactorWeight, ...]:
    """把窗口内的因素快照衰减累加并归一，固定输出十个因素码。"""
    totals = dict.fromkeys(FACTOR_CODES, 0.0)
    sample_counts = dict.fromkeys(FACTOR_CODES, 0)
    sources: dict[str, list[BehaviorDailyAgg]] = {code: [] for code in FACTOR_CODES}

    for row in rows:
        weight = decay_weight((period_end - row.stat_date).days)
        for code, raw_value in row.factor_snapshot.items():
            if code not in FACTOR_CODE_SET:
                continue
            value = _as_positive_number(raw_value)
            if value <= 0:
                continue
            totals[code] += value * weight
            sample_counts[code] += row.event_count
            sources[code].append(row)

    normalized = normalize_factor_weights(totals)
    return tuple(
        FactorWeight(
            factor_code=code,
            weight=normalized[code],
            confidence=(
                confidence(sample_counts[code], min_sample_count=min_sample_count)
                if totals[code] > 0
                else 0.0
            ),
            sample_count=sample_counts[code],
            decayed_weight=totals[code],
            evidence=build_evidence(
                sources[code],
                conclusion=f"因素 {code}",
                reference_date=period_end,
            ),
        )
        for code in FACTOR_CODES
    )


def _in_window(stat_date: date, period_start: date, period_end: date) -> bool:
    """日期是否落在含首尾的统计窗口内。"""
    return period_start <= stat_date <= period_end


def _as_positive_number(value: object) -> float:
    """把因素快照里的值收敛成非负浮点数；布尔 / 非数值 / 非有限值一律按 0 处理。"""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return 0.0
    number = float(value)
    if not math.isfinite(number) or number <= 0:
        return 0.0
    return number
