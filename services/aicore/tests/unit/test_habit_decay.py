"""`service/habit/decay.py` 的纯函数单测。

期望值一律从 `design.md` D3 的公式独立推导，不抄实现常量：

- 时间衰减：`0.5 ** (days_ago / 30)`；
- 最小样本量 20：低于阈值必须折减，达到阈值后不再压低（spec「样本不足返回低置信度」）。

边界覆盖：0 / 19 / 20 / 21 条样本、衰减曲线 0 / 15 / 30 / 60 / 90 天、未来日期。
"""

from __future__ import annotations

import itertools
import math

import pytest

from aicore.service.habit.decay import (
    HALF_LIFE_DAYS,
    MIN_SAMPLE_COUNT,
    confidence,
    decay_weight,
    is_sample_sufficient,
)


def test_contract_constants_match_design() -> None:
    """`design.md` D3 钉死的两个口径：半衰期 30 天、最小样本量 20 条。"""
    assert HALF_LIFE_DAYS == 30
    assert MIN_SAMPLE_COUNT == 20


@pytest.mark.parametrize(
    ("days_ago", "expected"),
    [
        (0, 0.5**0),
        (15, 0.5**0.5),
        (30, 0.5**1),
        (60, 0.5**2),
        (90, 0.5**3),
    ],
)
def test_decay_weight_matches_the_design_formula(days_ago: int, expected: float) -> None:
    """衰减曲线逐点等于 `0.5 ** (days_ago / 30)`（期望值由公式当场算出）。"""
    assert decay_weight(days_ago) == pytest.approx(expected)


def test_decay_curve_is_strictly_decreasing_and_bounded() -> None:
    """0 到 120 天权重严格递减且始终落在 (0, 1]。"""
    weights = [decay_weight(days) for days in range(121)]
    assert weights[0] == pytest.approx(1.0)
    assert all(0.0 < weight <= 1.0 for weight in weights)
    assert all(left > right for left, right in itertools.pairwise(weights))


def test_future_dates_are_not_amplified() -> None:
    """未来日期（负数天数）按当天处理，权重 1.0，不放大单条证据。"""
    assert decay_weight(-1) == pytest.approx(1.0)
    assert decay_weight(-100) == pytest.approx(1.0)


def test_non_positive_half_life_is_rejected() -> None:
    """半衰期非正数属调用方错误。"""
    for invalid in (0, -1):
        with pytest.raises(ValueError):
            decay_weight(10, half_life_days=invalid)


@pytest.mark.parametrize(
    ("sample_count", "expected"),
    [
        (0, 0.0),
        (1, (1 / 20) * 0.5),
        (10, (10 / 20) * 0.5),
        (19, (19 / 20) * 0.5),
        (20, 1.0),
        (21, 1.0),
    ],
)
def test_confidence_boundaries(sample_count: int, expected: float) -> None:
    """0 / 19 / 20 / 21 的阈值边界：未达 20 按比例折减，达到 20 封顶 1.0。"""
    assert confidence(sample_count) == pytest.approx(expected)


def test_insufficient_sample_confidence_is_clearly_low() -> None:
    """样本不足（< 20）时置信度明显偏低：严格低于 0.5，且随样本量单调上升。"""
    low = [confidence(count) for count in range(1, 20)]
    assert all(value < 0.5 for value in low)
    assert all(left < right for left, right in itertools.pairwise(low))
    assert confidence(19) > confidence(1)


def test_confidence_never_exceeds_one_for_large_samples() -> None:
    """样本量远超阈值时置信度封顶 1.0，且不因样本量继续增长而越界。"""
    assert confidence(20) == pytest.approx(1.0)
    assert confidence(1_000) == pytest.approx(1.0)
    assert confidence(10**6) == pytest.approx(1.0)


def test_confidence_rejects_non_positive_min_sample_count() -> None:
    """最小样本量非正数属调用方错误。"""
    for invalid in (0, -5):
        with pytest.raises(ValueError):
            confidence(10, min_sample_count=invalid)


def test_custom_min_sample_count_moves_the_threshold() -> None:
    """阈值可配：min_sample_count=10 时，9 条折减、10 条满置信。"""
    assert confidence(9, min_sample_count=10) == pytest.approx((9 / 10) * 0.5)
    assert confidence(10, min_sample_count=10) == pytest.approx(1.0)


@pytest.mark.parametrize(
    ("sample_count", "expected"),
    [(0, False), (19, False), (20, True), (21, True), (100, True)],
)
def test_is_sample_sufficient_boundaries(sample_count: int, expected: bool) -> None:
    """最小样本量判定：19 不足、20 刚好达标（`>=` 语义）。"""
    assert is_sample_sufficient(sample_count) is expected


def test_is_sample_sufficient_rejects_non_positive_threshold() -> None:
    """最小样本量非正数属调用方错误。"""
    with pytest.raises(ValueError):
        is_sample_sufficient(10, min_sample_count=0)


def test_decay_and_confidence_are_finite() -> None:
    """纯计算的返回值始终有限（不出现 NaN / inf），可直接参与归一。"""
    assert math.isfinite(decay_weight(365))
    assert math.isfinite(confidence(10**9))
