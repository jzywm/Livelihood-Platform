"""习惯计算纯函数包（无 IO、无写库路径）。

下游 api 层 MUST 从这里取公开函数与数据类：

- `engine`：90 天滚动窗口、账户 × 品类汇总、十类因素权重归一；
- `decay`：`0.5 ** (days_ago / 30)` 时间衰减与最小样本量 20 的置信度折减；
- `evidence`：每条结论不超过 3 条结构化证据（时间 / 标的 / 可读说明）。

本包不 import 数据库 / 缓存 / HTTP 客户端，不读写文件，不打日志（R2）：
习惯数据的权威存储与四权都在 PROFILE，AICORE 只算不存。
"""

from aicore.service.habit.decay import (
    HALF_LIFE_DAYS,
    MIN_SAMPLE_COUNT,
    confidence,
    decay_weight,
    is_sample_sufficient,
)
from aicore.service.habit.engine import (
    DEFAULT_SAMPLE_SOURCE,
    DEFAULT_WINDOW_DAYS,
    FACTOR_CODE_SET,
    FACTOR_CODES,
    HABIT_TYPE_CATEGORY_PREF,
    SAMPLE_SOURCES,
    BehaviorDailyAgg,
    CategoryAggregate,
    FactorWeight,
    HabitConclusion,
    HabitSummary,
    aggregate_by_category,
    normalize_factor_weights,
    resolve_window_start,
    summarize,
)
from aicore.service.habit.evidence import (
    MAX_EVIDENCE_COUNT,
    UNSPECIFIED_SUBJECT,
    Evidence,
    build_evidence,
)

__all__ = [
    "DEFAULT_SAMPLE_SOURCE",
    "DEFAULT_WINDOW_DAYS",
    "FACTOR_CODES",
    "FACTOR_CODE_SET",
    "HABIT_TYPE_CATEGORY_PREF",
    "HALF_LIFE_DAYS",
    "MAX_EVIDENCE_COUNT",
    "MIN_SAMPLE_COUNT",
    "SAMPLE_SOURCES",
    "UNSPECIFIED_SUBJECT",
    "BehaviorDailyAgg",
    "CategoryAggregate",
    "Evidence",
    "FactorWeight",
    "HabitConclusion",
    "HabitSummary",
    "aggregate_by_category",
    "build_evidence",
    "confidence",
    "decay_weight",
    "is_sample_sufficient",
    "normalize_factor_weights",
    "resolve_window_start",
    "summarize",
]
