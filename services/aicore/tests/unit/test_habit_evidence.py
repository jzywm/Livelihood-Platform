"""`service/habit/evidence.py` 的单测：证据条数上限与三项字段。

`tasks.md` 1.3 的验收句：每条结论生成不超过 3 条结构化证据（时间 / 标的 / 可读说明）。
判据只依赖 `evidence.py` 的公开契约，用本文件内的 `_Source` 证明它接受任意同形数据源。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta

import pytest

from aicore.service.habit.evidence import (
    MAX_EVIDENCE_COUNT,
    UNSPECIFIED_SUBJECT,
    Evidence,
    build_evidence,
)


@dataclass(frozen=True)
class _Source:
    """与 `BehaviorDailyAgg` 同形的证据候选行（协议的结构化替身）。"""

    stat_date: date
    event_type: str
    event_count: int
    category_code: str | None


REFERENCE = date(2026, 3, 31)


def _source(
    days_ago: int,
    count: int,
    category: str | None = "CAT_FOOD_GRAIN",
    event_type: str = "VIEW",
) -> _Source:
    return _Source(REFERENCE - timedelta(days=days_ago), event_type, count, category)


def test_max_evidence_count_is_three() -> None:
    """证据上限固定为 3（`tasks.md` 1.3）。"""
    assert MAX_EVIDENCE_COUNT == 3


def test_evidence_has_time_subject_and_readable_summary() -> None:
    """每条证据固定三项：时间 / 标的 / 可读说明，且说明由日聚合字段拼成。"""
    entries = build_evidence(
        [_source(1, 12, "CAT_FOOD_GRAIN")],
        conclusion="因素 CREDIT",
        reference_date=REFERENCE,
    )
    assert len(entries) == 1
    evidence = entries[0]
    assert isinstance(evidence, Evidence)
    assert evidence.occurred_at == date(2026, 3, 30)
    assert evidence.subject == "CAT_FOOD_GRAIN"
    assert "2026-03-30" in evidence.summary
    assert "VIEW" in evidence.summary
    assert "12" in evidence.summary
    assert "因素 CREDIT" in evidence.summary
    assert evidence.summary.strip() == evidence.summary


def test_missing_category_falls_back_to_unspecified_subject() -> None:
    """无品类码的行（只参与因素汇总）用明确的标的名占位，不编造品类。"""
    entries = build_evidence(
        [_source(0, 3, None)], conclusion="因素 PRICE", reference_date=REFERENCE
    )
    assert entries[0].subject == UNSPECIFIED_SUBJECT


def test_at_most_three_evidence_per_conclusion() -> None:
    """5 条候选只返回 3 条，且优先最近、分量最重的样本。"""
    sources = [_source(days, 5, event_type=f"E{days}") for days in (1, 2, 3, 4, 5)]
    entries = build_evidence(sources, conclusion="因素 PRICE", reference_date=REFERENCE)
    assert len(entries) == 3
    assert [entry.occurred_at for entry in entries] == [
        date(2026, 3, 30),
        date(2026, 3, 29),
        date(2026, 3, 28),
    ]


def test_heavier_sample_outranks_a_light_one_on_the_same_day() -> None:
    """同一天两条候选时，事件数大的排前面（衰减分数 = 衰减权重 × 事件数）。"""
    light = _source(1, 1, event_type="VIEW")
    heavy = _source(1, 100, event_type="SEARCH")
    entries = build_evidence(
        [light, heavy], conclusion="因素 PRICE", reference_date=REFERENCE
    )
    assert len(entries) == 2
    assert "SEARCH" in entries[0].summary
    assert "100" in entries[0].summary
    assert "VIEW" in entries[1].summary


def test_limit_is_clamped_to_three_and_zero_returns_nothing() -> None:
    """调用方限制超过 3 按 3 截断；为 0 时返回空元组。"""
    sources = [_source(days, 1, event_type=f"E{days}") for days in range(1, 6)]
    assert build_evidence(sources, conclusion="因素 PRICE", reference_date=REFERENCE, limit=0) == ()
    assert (
        len(build_evidence(sources, conclusion="因素 PRICE", reference_date=REFERENCE, limit=2))
        == 2
    )
    assert (
        len(build_evidence(sources, conclusion="因素 PRICE", reference_date=REFERENCE, limit=10))
        == 3
    )


def test_negative_limit_is_rejected() -> None:
    """负数条数属调用方错误。"""
    with pytest.raises(ValueError):
        build_evidence([], conclusion="因素 PRICE", reference_date=REFERENCE, limit=-1)


def test_empty_conclusion_is_rejected() -> None:
    """结论标签为空无法生成可读说明。"""
    with pytest.raises(ValueError):
        build_evidence([], conclusion="   ", reference_date=REFERENCE)


def test_no_candidates_returns_empty_tuple() -> None:
    """空输入不报错、不硬凑证据。"""
    assert build_evidence([], conclusion="因素 PRICE", reference_date=REFERENCE) == ()


def test_zero_event_rows_are_not_evidence() -> None:
    """事件数为 0 的行不构成证据（避免「有条目、无样本」的假证据）。"""
    assert (
        build_evidence(
            [_source(1, 0), _source(2, 0)],
            conclusion="因素 PRICE",
            reference_date=REFERENCE,
        )
        == ()
    )


def test_future_rows_are_excluded_from_evidence() -> None:
    """未来日期（stat_date > reference_date）不参与证据，不靠 1.0 衰减抢占榜首。"""
    sources = [
        _source(0, 100, event_type="TODAY"),
        _source(-5, 1000, event_type="FUTURE"),
        _source(1, 100, event_type="YESTERDAY"),
    ]
    entries = build_evidence(sources, conclusion="因素 PRICE", reference_date=REFERENCE)

    assert [entry.occurred_at for entry in entries] == [REFERENCE, REFERENCE - timedelta(days=1)]
    assert all(entry.occurred_at <= REFERENCE for entry in entries)
    assert all("FUTURE" not in entry.summary for entry in entries)
    assert all("1000" not in entry.summary for entry in entries)


def test_evidence_is_deterministic_regardless_of_input_order() -> None:
    """输入顺序不同，证据与顺序完全一致（排序键带日期与事件类型兜底）。"""
    sources = [_source(days, days, event_type=f"E{days}") for days in (3, 1, 2)]
    forward = build_evidence(sources, conclusion="因素 PRICE", reference_date=REFERENCE)
    backward = build_evidence(
        list(reversed(sources)), conclusion="因素 PRICE", reference_date=REFERENCE
    )
    assert forward == backward
