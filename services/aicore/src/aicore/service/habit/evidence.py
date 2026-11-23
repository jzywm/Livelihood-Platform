"""购买影响因素与习惯结论的结构化证据生成（纯函数，无 IO、无写库路径）。

一条结论的证据 MUST 不超过 3 条（`tasks.md` 1.3），每条固定三项：

- **时间**：`occurred_at`，证据发生的统计日；
- **标的**：`subject`，证据落在哪个品类上（缺失时标注「未标注品类」）；
- **可读说明**：`summary`，中文短句，只含脱敏后的日聚合字段，不含对话原文。

证据挑选口径：按「衰减权重 × 事件数」降序取前 3 条，即最近、最有分量的样本优先；
排序键带日期与事件类型兜底，输入顺序不同也得到同一结果。晚于 `reference_date` 的
未来行直接排除：`decay_weight` 会把负天数兜底成 1.0，若让未来行参与排序，异常数据
反而会凭最大衰减抢到榜首——这是 engine 窗口过滤之外的纵深防御。

本模块只做纯计算（R2）：不 import 数据库 / 缓存 / HTTP 客户端，不读写文件，不打日志。
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from typing import Protocol

from aicore.service.habit.decay import decay_weight

#: 单条结论的证据条数上限（`tasks.md` 1.3：不超过 3 条）。
MAX_EVIDENCE_COUNT = 3

#: 品类缺失时的标的占位（非品类行为不参与品类习惯，但仍可能作为因素样本）。
UNSPECIFIED_SUBJECT = "未标注品类"


class EvidenceSource(Protocol):
    """证据候选行的最小形状（结构化协议，避免与 engine 的数据类互相依赖）。

    `BehaviorDailyAgg` 天然满足该协议；测试可用任意带这四个属性的对象。
    """

    stat_date: date
    event_type: str
    event_count: int
    category_code: str | None


@dataclass(frozen=True, slots=True)
class Evidence:
    """一条可解释证据：时间 / 标的 / 可读说明（不输出人格推断标签）。"""

    occurred_at: date
    subject: str
    summary: str


def build_evidence(
    sources: Iterable[EvidenceSource],
    *,
    conclusion: str,
    reference_date: date,
    limit: int = MAX_EVIDENCE_COUNT,
) -> tuple[Evidence, ...]:
    """为一条结论挑选至多 `limit`（且不超过 3）条结构化证据。

    - `sources`：候选日聚合行；`event_count <= 0` 与晚于 `reference_date` 的行不构成证据
      （未来日期会被 `decay_weight` 兜底成 1.0，参与排序会凭异常数据抢占榜首，故直接排除）；
    - `conclusion`：结论的可读标签（如「因素 CREDIT」），只用于说明文字；
    - `reference_date`：衰减参照日（统计窗口结束日），用于把 `stat_date` 换算成天数差；
    - `limit`：调用方最多要几条；负数属调用方错误，超过 3 按 3 截断。
    """
    if limit < 0:
        raise ValueError("limit 不得为负数")
    bounded_limit = min(limit, MAX_EVIDENCE_COUNT)
    if bounded_limit == 0:
        return ()
    label = conclusion.strip()
    if not label:
        raise ValueError("conclusion 不得为空")

    candidates = [
        source
        for source in sources
        if source.event_count > 0 and source.stat_date <= reference_date
    ]
    ranked = sorted(
        candidates,
        key=lambda source: (
            decay_weight((reference_date - source.stat_date).days) * source.event_count,
            source.stat_date,
            source.event_type,
            source.category_code or "",
        ),
        reverse=True,
    )
    return tuple(_to_evidence(source, label) for source in ranked[:bounded_limit])


def _to_evidence(source: EvidenceSource, conclusion: str) -> Evidence:
    """把一条日聚合行转成证据（固定三项：时间 / 标的 / 可读说明）。"""
    subject = source.category_code or UNSPECIFIED_SUBJECT
    summary = (
        f"{source.stat_date.isoformat()} 的 {source.event_type} 行为在「{subject}」"
        f"共 {source.event_count} 次，计入「{conclusion}」"
    )
    return Evidence(occurred_at=source.stat_date, subject=subject, summary=summary)
