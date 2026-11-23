"""`service/habit/engine.py` 的纯函数单测：滚动窗口、账户 × 品类汇总、十类因素归一。

期望值从 `design.md` D3 的公式独立推导（`0.5 ** (days_ago / 30)`、最小样本量 20），
不抄实现常量；边界至少覆盖空输入、单品类、多品类与样本量 0 / 19 / 20 / 21。
"""

from __future__ import annotations

import ast
import math
from datetime import date
from pathlib import Path

import pytest

from aicore.service.habit import (
    FACTOR_CODES,
    MAX_EVIDENCE_COUNT,
    MIN_SAMPLE_COUNT,
    SAMPLE_SOURCES,
    UNSPECIFIED_SUBJECT,
    BehaviorDailyAgg,
    CategoryAggregate,
    FactorWeight,
    HabitConclusion,
    aggregate_by_category,
    normalize_factor_weights,
    resolve_window_start,
    summarize,
)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
SRC = PROJECT_ROOT / "src" / "aicore"
HABIT_PACKAGE = SRC / "service" / "habit"

PERIOD_END = date(2026, 3, 31)
#: 2026-03-30 相对窗口结束日的衰减权重（由 design 公式当场算出）。
W1 = 0.5 ** (1 / 30)
#: 2026-03-29 相对窗口结束日的衰减权重。
W2 = 0.5 ** (2 / 30)

#: 纯函数包内 MUST NOT 出现的 IO / 持久化依赖（R2 / spec「AICORE 不落库」）。
FORBIDDEN_IO_IMPORTS: frozenset[str] = frozenset(
    {
        "sqlalchemy",
        "pymysql",
        "sqlite3",
        "redis",
        "httpx",
        "requests",
        "aiohttp",
        "structlog",
        "logging",
        "pathlib",
        "tempfile",
        "os",
        "io",
        "shutil",
    }
)


def _row(
    stat_date: date,
    event_count: int,
    category: str | None = "CAT_FOOD_GRAIN",
    *,
    event_type: str = "VIEW",
    factors: dict[str, float] | None = None,
) -> BehaviorDailyAgg:
    return BehaviorDailyAgg(
        stat_date=stat_date,
        event_type=event_type,
        event_count=event_count,
        category_code=category,
        factor_snapshot=factors or {},
    )


# ---------------------------------------------------------------------------
# 90 天滚动窗口
# ---------------------------------------------------------------------------


def test_window_is_ninety_days_inclusive() -> None:
    """90 天窗口含首尾：2026-01-01 到 2026-03-31 正好 90 个自然日（31+28+31）。"""
    start = resolve_window_start(PERIOD_END)
    assert start == date(2026, 1, 1)
    assert (PERIOD_END - start).days + 1 == 90


def test_window_start_rejects_non_positive_days() -> None:
    """窗口天数必须为正。"""
    for invalid in (0, -1):
        with pytest.raises(ValueError):
            resolve_window_start(PERIOD_END, window_days=invalid)


def test_rows_outside_the_window_are_ignored() -> None:
    """窗口首尾两天计入，前一天与后一天都不计入。"""
    rows = [
        _row(date(2025, 12, 31), 100, "CAT_B"),
        _row(date(2026, 1, 1), 10, "CAT_A"),
        _row(date(2026, 3, 31), 10, "CAT_A"),
        _row(date(2026, 4, 1), 100, "CAT_B"),
    ]
    summary = summarize("acc_window", rows, period_end=PERIOD_END)
    assert summary.sample_count == 20
    assert [habit.topic_key for habit in summary.habits] == ["CAT_A"]
    assert summary.is_empty is False


def test_period_start_can_narrow_but_not_widen_the_window() -> None:
    """调用方给更晚的起始日 ⇒ 窗口变窄；给更早的起始日 ⇒ 仍按 90 天截断。"""
    rows = [_row(date(2026, 3, 20), 10, "CAT_A"), _row(date(2026, 3, 31), 10, "CAT_A")]

    narrowed = summarize(
        "acc_window", rows, period_end=PERIOD_END, period_start=date(2026, 3, 25)
    )
    assert narrowed.period_start == date(2026, 3, 25)
    assert narrowed.window_days == 7
    assert narrowed.sample_count == 10

    widened = summarize(
        "acc_window", rows, period_end=PERIOD_END, period_start=date(2025, 1, 1)
    )
    assert widened.period_start == date(2026, 1, 1)
    assert widened.window_days == 90
    assert widened.sample_count == 20


# ---------------------------------------------------------------------------
# 空输入 / 单品类 / 多品类
# ---------------------------------------------------------------------------


def test_empty_input_returns_ten_zero_factors_and_no_habits() -> None:
    """空输入：不报错、不硬凑结论；十个因素码仍固定返回，权重与置信度全为 0。"""
    summary = summarize("acc_empty", [], period_end=PERIOD_END)
    assert summary.period_start == date(2026, 1, 1)
    assert summary.window_days == 90
    assert summary.habits == ()
    assert len(summary.factors) == len(FACTOR_CODES) == 10
    assert [factor.factor_code for factor in summary.factors] == list(FACTOR_CODES)
    assert all(factor.weight == 0.0 for factor in summary.factors)
    assert all(factor.confidence == 0.0 for factor in summary.factors)
    assert all(factor.sample_count == 0 for factor in summary.factors)
    assert summary.sample_count == 0
    assert summary.is_empty is True
    assert summary.sample_source == "BEHAVIOR"


def test_single_category_habit_and_factor_weights() -> None:
    """单品类：品类偏好权重为 1；因素权重 = 各自衰减加权量 / 十类总量。"""
    rows = [
        _row(
            date(2026, 3, 30),
            12,
            factors={"PRICE": 10, "CREDIT": 30, "TIMELINESS": 1000},
            event_type="VIEW",
        ),
        _row(date(2026, 3, 31), 13, factors={"PRICE": 10}, event_type="SEARCH"),
    ]
    summary = summarize("acc_single", rows, period_end=PERIOD_END)

    assert summary.sample_count == 25
    assert summary.is_empty is False
    assert len(summary.habits) == 1
    habit = summary.habits[0]
    assert habit.habit_type == "CATEGORY_PREF"
    assert habit.topic_key == "CAT_FOOD_GRAIN"
    assert habit.weight == pytest.approx(1.0)
    assert habit.confidence == pytest.approx(1.0)
    assert habit.sample_count == 25
    assert 1 <= len(habit.evidence) <= MAX_EVIDENCE_COUNT

    price_total = 10 * W1 + 10
    credit_total = 30 * W1
    total = price_total + credit_total
    factors = {factor.factor_code: factor for factor in summary.factors}
    assert factors["PRICE"].weight == pytest.approx(price_total / total)
    assert factors["CREDIT"].weight == pytest.approx(credit_total / total)
    assert sum(factor.weight for factor in summary.factors) == pytest.approx(1.0)
    assert factors["PRICE"].sample_count == 25
    assert factors["CREDIT"].sample_count == 12
    assert factors["CREDIT"].confidence == pytest.approx((12 / 20) * 0.5)


def test_unknown_factor_codes_are_ignored() -> None:
    """码表外的因素码不参与计分（spec「未识别码只进理由不计分」），也不产生新码。"""
    without_unknown = [_row(PERIOD_END, 20, factors={"PRICE": 10})]
    with_unknown = [_row(PERIOD_END, 20, factors={"PRICE": 10, "TIMELINESS": 999})]

    expected = summarize("acc_code", without_unknown, period_end=PERIOD_END)
    actual = summarize("acc_code", with_unknown, period_end=PERIOD_END)
    assert [factor.factor_code for factor in actual.factors] == list(FACTOR_CODES)
    assert [factor.weight for factor in actual.factors] == [
        factor.weight for factor in expected.factors
    ]


def test_multi_category_weights_sum_to_one_and_sort_by_weight() -> None:
    """多品类：每个品类一条结论，权重之和为 1，按衰减样本量降序。"""
    rows = [
        _row(date(2026, 3, 31), 10, "CAT_A", factors={"PRICE": 5}),
        _row(date(2026, 3, 30), 10, "CAT_B", factors={"CREDIT": 10}),
        _row(date(2026, 3, 29), 5, "CAT_A", factors={"PRICE": 5}),
    ]
    summary = summarize("acc_multi", rows, period_end=PERIOD_END)

    assert summary.sample_count == 25
    assert [habit.topic_key for habit in summary.habits] == ["CAT_A", "CAT_B"]
    cat_a_decayed = 10 + 5 * W2
    cat_b_decayed = 10 * W1
    total_decayed = cat_a_decayed + cat_b_decayed
    assert summary.habits[0].weight == pytest.approx(cat_a_decayed / total_decayed)
    assert summary.habits[1].weight == pytest.approx(cat_b_decayed / total_decayed)
    assert sum(habit.weight for habit in summary.habits) == pytest.approx(1.0)
    assert summary.habits[0].sample_count == 15
    assert summary.habits[1].sample_count == 10
    assert summary.habits[0].confidence == pytest.approx((15 / 20) * 0.5)
    assert summary.habits[1].confidence == pytest.approx((10 / 20) * 0.5)

    price_total = 5 + 5 * W2
    credit_total = 10 * W1
    factor_total = price_total + credit_total
    factors = {factor.factor_code: factor for factor in summary.factors}
    assert factors["PRICE"].weight == pytest.approx(price_total / factor_total)
    assert factors["CREDIT"].weight == pytest.approx(credit_total / factor_total)
    assert factors["PRICE"].sample_count == 15
    assert factors["CREDIT"].sample_count == 10


# ---------------------------------------------------------------------------
# 账户 × 品类汇总与归一函数
# ---------------------------------------------------------------------------


def test_aggregate_by_category_filters_window_and_labels_account() -> None:
    """汇总函数只统计窗口内带品类的行，账户号原样带到每条汇总。"""
    rows = [
        _row(date(2026, 3, 30), 4, "CAT_A"),
        _row(date(2026, 4, 1), 4, "CAT_B"),
        _row(date(2026, 3, 31), 0, "CAT_A"),
    ]
    aggregates = aggregate_by_category(
        "acc_agg", rows, period_start=date(2026, 1, 1), period_end=PERIOD_END
    )
    assert len(aggregates) == 1
    aggregate = aggregates[0]
    assert isinstance(aggregate, CategoryAggregate)
    assert aggregate.account_id == "acc_agg"
    assert aggregate.category_code == "CAT_A"
    assert aggregate.sample_count == 4
    assert aggregate.decayed_sample_count == pytest.approx(4 * W1)
    assert len(aggregate.sources) == 1


def test_normalize_factor_weights_returns_shares_of_the_ten_codes() -> None:
    """归一后权重就是各码占十类总量的份额：1:3 ⇒ 0.25 / 0.75，未知码忽略。"""
    weights = normalize_factor_weights({"PRICE": 1, "CREDIT": 3, "TIMELINESS": 100})
    assert list(weights) == list(FACTOR_CODES)
    assert weights["PRICE"] == pytest.approx(0.25)
    assert weights["CREDIT"] == pytest.approx(0.75)
    assert sum(weights.values()) == pytest.approx(1.0)
    assert all(weights[code] == 0.0 for code in FACTOR_CODES if code not in {"PRICE", "CREDIT"})


def test_normalize_factor_weights_without_evidence_returns_zeros() -> None:
    """分母为 0（没有任何可识别因素证据）时全部返回 0.0，不做除零。"""
    assert normalize_factor_weights({}) == dict.fromkeys(FACTOR_CODES, 0.0)
    assert normalize_factor_weights({"PRICE": 0, "TIMELINESS": 5}) == dict.fromkeys(
        FACTOR_CODES, 0.0
    )


# ---------------------------------------------------------------------------
# 最小样本量 0 / 19 / 20 / 21
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("event_count", "is_empty", "expected_confidence"),
    [
        (0, True, 0.0),
        (19, True, (19 / 20) * 0.5),
        (20, False, 1.0),
        (21, False, 1.0),
    ],
)
def test_minimum_sample_thresholds(
    event_count: int, is_empty: bool, expected_confidence: float
) -> None:
    """样本量 0 / 19 / 20 / 21：低于 20 折减且 is_empty；达到 20 起为满置信。"""
    rows = (
        []
        if event_count == 0
        else [_row(PERIOD_END, event_count, factors={"PRICE": event_count})]
    )
    summary = summarize("acc_sample", rows, period_end=PERIOD_END)
    assert summary.sample_count == event_count
    assert summary.is_empty is is_empty
    if event_count == 0:
        assert summary.habits == ()
        assert all(factor.confidence == 0.0 for factor in summary.factors)
    else:
        assert summary.habits[0].confidence == pytest.approx(expected_confidence)
        assert summary.factors[0].confidence == pytest.approx(expected_confidence)
        if event_count < MIN_SAMPLE_COUNT:
            assert summary.habits[0].confidence < 0.5


# ---------------------------------------------------------------------------
# 入参校验 / 样本来源 / 结论形状
# ---------------------------------------------------------------------------


def test_sample_source_defaults_to_behavior_and_accepts_contract_values() -> None:
    """M1 无交易数据时样本来源如实标 BEHAVIOR；契约三值可透传。"""
    assert summarize("acc_src", [], period_end=PERIOD_END).sample_source == "BEHAVIOR"
    assert {"BEHAVIOR", "PURCHASE", "MIXED"} == SAMPLE_SOURCES
    for source in sorted(SAMPLE_SOURCES):
        summary = summarize("acc_src", [], period_end=PERIOD_END, sample_source=source)
        assert summary.sample_source == source


def test_invalid_arguments_are_rejected() -> None:
    """账户号为空、来源不在码表、样本量非正、事件数为负、区间倒置都属调用方错误。"""
    with pytest.raises(ValueError):
        summarize("   ", [], period_end=PERIOD_END)
    with pytest.raises(ValueError):
        summarize("acc", [], period_end=PERIOD_END, sample_source="GUESS")
    with pytest.raises(ValueError):
        summarize("acc", [], period_end=PERIOD_END, min_sample_count=0)
    with pytest.raises(ValueError):
        summarize("acc", [], period_end=PERIOD_END, window_days=0)
    with pytest.raises(ValueError):
        summarize("acc", [], period_end=PERIOD_END, period_start=date(2026, 4, 1))
    with pytest.raises(ValueError):
        BehaviorDailyAgg(stat_date=PERIOD_END, event_type="VIEW", event_count=-1)


def test_conclusions_expose_no_personality_label() -> None:
    """结论只含权重 / 置信度 / 样本量 / 证据，不输出「价格敏感型」一类人格标签。"""
    assert set(FactorWeight.__dataclass_fields__) == {
        "factor_code",
        "weight",
        "confidence",
        "sample_count",
        "decayed_weight",
        "evidence",
    }
    assert set(HabitConclusion.__dataclass_fields__) == {
        "habit_type",
        "topic_key",
        "weight",
        "confidence",
        "sample_count",
        "evidence",
    }

    summary = summarize(
        "acc_label",
        [_row(PERIOD_END, 20, factors={"PRICE": 10})],
        period_end=PERIOD_END,
    )
    texts = [entry.summary for factor in summary.factors for entry in factor.evidence]
    texts += [entry.summary for habit in summary.habits for entry in habit.evidence]
    assert texts, "样本足够时应当有证据，否则本用例没有检验到结论形状"
    assert all("敏感型" not in text and "人格" not in text for text in texts)
    assert summary.habits[0].topic_key == "CAT_FOOD_GRAIN"


def test_every_conclusion_has_at_most_three_evidence_entries() -> None:
    """5 条日聚合也只生成至多 3 条证据（习惯与因素结论一致）。"""
    rows = [
        _row(
            date(2026, 3, day),
            5,
            factors={"PRICE": 5},
            event_type=f"E{day}",
        )
        for day in range(20, 25)
    ]
    summary = summarize("acc_evidence", rows, period_end=PERIOD_END)
    assert summary.habits
    assert len(summary.habits[0].evidence) == MAX_EVIDENCE_COUNT
    for factor in summary.factors:
        assert len(factor.evidence) <= MAX_EVIDENCE_COUNT


def test_habit_package_has_no_io_or_persistence_imports() -> None:
    """静态判据：纯函数包不 import 数据库 / 缓存 / HTTP / 日志库，也不直接 open 文件。"""
    files = sorted(HABIT_PACKAGE.glob("*.py"))
    assert {path.name for path in files} >= {"__init__.py", "engine.py", "decay.py", "evidence.py"}

    offenders: list[str] = []
    for path in files:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            else:
                names = []
            for name in names:
                root = name.split(".")[0]
                if root in FORBIDDEN_IO_IMPORTS:
                    offenders.append(f"{path.name}:{node.lineno} 导入了 {name!r}")
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Name)
                and node.func.id == "open"
            ):
                offenders.append(f"{path.name}:{node.lineno} 直接 open 文件")

    assert offenders == [], f"习惯纯函数包出现 IO / 持久化路径：{offenders}"


def test_normalize_factor_weights_survives_extreme_values() -> None:
    """极大值同比例缩放后仍得到有限权重（1e308 + 1e308 不再溢出成全 0）。"""
    weights = normalize_factor_weights({"PRICE": 1e308, "CREDIT": 1e308})
    assert weights["PRICE"] == pytest.approx(0.5)
    assert weights["CREDIT"] == pytest.approx(0.5)
    assert all(math.isfinite(value) for value in weights.values())
    assert sum(weights.values()) == pytest.approx(1.0)

    skewed = normalize_factor_weights({"PRICE": 1e308, "CREDIT": 1e307})
    assert skewed["PRICE"] == pytest.approx(10 / 11)
    assert skewed["CREDIT"] == pytest.approx(1 / 11)

    non_finite = normalize_factor_weights(
        {"PRICE": float("inf"), "CREDIT": float("nan"), "TRACE": 1.0}
    )
    assert non_finite["PRICE"] == 0.0
    assert non_finite["CREDIT"] == 0.0
    assert non_finite["TRACE"] == pytest.approx(1.0)
    assert all(math.isfinite(value) for value in non_finite.values())


def test_rows_without_category_only_contribute_to_factors_and_sample_count() -> None:
    """无品类码的行只进因素汇总与账户样本量，不产生品类习惯（docstring 声明）。"""
    rows = [
        _row(PERIOD_END, 10, None, factors={"PRICE": 10}),
        _row(PERIOD_END, 10, "CAT_A", factors={"PRICE": 10}),
    ]
    summary = summarize("acc_no_category", rows, period_end=PERIOD_END)

    assert summary.sample_count == 20
    assert summary.is_empty is False
    assert [habit.topic_key for habit in summary.habits] == ["CAT_A"]
    habit = summary.habits[0]
    assert habit.sample_count == 10
    assert habit.weight == pytest.approx(1.0)
    assert habit.confidence == pytest.approx((10 / 20) * 0.5)

    factors = {factor.factor_code: factor for factor in summary.factors}
    assert factors["PRICE"].sample_count == 20
    assert factors["PRICE"].weight == pytest.approx(1.0)
    assert factors["PRICE"].confidence == pytest.approx(1.0)
    assert {entry.subject for entry in factors["PRICE"].evidence} == {
        "CAT_A",
        UNSPECIFIED_SUBJECT,
    }


def test_summarize_returns_immutable_snapshot() -> None:
    """返回值是冻结数据类：调用方无法顺手改写结论（无状态计算的边界）。"""
    summary = summarize("acc_frozen", [], period_end=PERIOD_END)
    with pytest.raises(AttributeError):
        summary.is_empty = False  # type: ignore[misc]
