"""每日指标聚合 JOB（tasks 6.1；design G9；PDD §6.3「对话指标聚合（每日）」）。

产出 `date/intentHitRate/navigateSuccessRate/recommendAcceptRate/sampleCount`，
落 MetricsStore（30 天滚动），供 `GET /assist/internal/metrics` 读取；不出个体明细（er.md §5.6）。

指标分母口径（**待确认：文档未定义**分母与上报点，此处为本实现约定，均可由组合根注入替换）
- `intentHitRate`     = `intent_stats()["faq_hit_rate"]`（FAQ 命中 / 意图分类总数，埋点见 service.intent）；
- `navigateSuccessRate` = `navigate_ok / navigate_total`（同日内进程累计）；
- `recommendAcceptRate` = `recommend_useful / recommend_total`；
- `sampleCount`        = `classify_total + navigate_total + recommend_total`（当日计数事件总数）；
- 分母为 0 时该比率记 `0.0`（不抛异常、不产生 NaN）。
计数器名 `navigate_ok/navigate_total/recommend_useful/recommend_total` 与「谁 inc」的上报点
（navigate/recommend 用例）由集成阶段接线（待确认：文档只给指标名，未给上报点）。

多副本（tasks 10.3）：`navigate_counter` / `recommend_counter` 只要求实现 `CounterStore`
（`inc/get/snapshot/reset`），组合根可注入 `core.metrics.RedisCounters`，让各副本的计数在
`metrics:counters:{date}` Hash 上聚合；缺省仍是进程内 `counters()` 单例，本模块不改默认行为。
"""

from __future__ import annotations

import time
from typing import Any, Callable

from assist.core.logging import get_logger, log_event
from assist.core.metrics import (
    CounterStore,
    DailyMetrics,
    MetricsStore,
    counters,
    utc_date,
)

#: 计数器名（与 core.metrics.counters() 同名键）
NAVIGATE_OK = "navigate_ok"
NAVIGATE_TOTAL = "navigate_total"
RECOMMEND_USEFUL = "recommend_useful"
RECOMMEND_TOTAL = "recommend_total"
#: 9.1 / 成本护栏：实际 LLM 调用次数与推荐请求数（比值 = llm_calls_per_request）
LLM_CALLS_TOTAL = "llm_calls_total"
RECOMMEND_REQUESTS_TOTAL = "recommend_requests_total"

#: 比率保留小数位（openapi：0~1 浮点）
_RATE_DIGITS = 4

logger = get_logger("assist.metrics")


def _default_intent_stats() -> dict[str, float]:
    """缺省读取意图分类埋点（延迟导入：JOB 不参与 API 进程装配时的重依赖）。"""

    from assist.service.intent import intent_stats

    return intent_stats()


def _rate(numerator: int, denominator: int) -> float:
    if not denominator:
        return 0.0
    return round(numerator / denominator, _RATE_DIGITS)


def llm_calls_per_request(counter: CounterStore | None = None) -> float:
    """LLM 调用次数 / 推荐请求数；分母为 0 时返回 0.0。"""
    store = counter if counter is not None else counters()
    requests = store.get(RECOMMEND_REQUESTS_TOTAL)
    if not requests:
        return 0.0
    return round(store.get(LLM_CALLS_TOTAL) / requests, _RATE_DIGITS)


class MetricsJob:
    """日聚合 JOB：读计数器与意图埋点 → 合成一日聚合行 → 落存储。"""

    def __init__(
        self,
        store: MetricsStore,
        *,
        navigate_counter: CounterStore | None = None,
        recommend_counter: CounterStore | None = None,
        intent_stats_fn: Callable[[], dict[str, Any]] | None = None,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self._store = store
        self._navigate = navigate_counter if navigate_counter is not None else counters()
        self._recommend = recommend_counter if recommend_counter is not None else counters()
        self._intent_stats = intent_stats_fn or _default_intent_stats
        self._clock = clock or time.time

    def run(self, date: str | None = None) -> DailyMetrics:
        """聚合指定日（缺省为 clock 当日的 UTC 日切）并返回聚合行。"""

        day = date or utc_date(self._clock())
        stats = self._intent_stats() or {}
        classify_total = int(stats.get("classify_total", 0))
        navigate_total = self._navigate.get(NAVIGATE_TOTAL)
        recommend_total = self._recommend.get(RECOMMEND_TOTAL)

        aggregated = DailyMetrics(
            date=day,
            intent_hit_rate=round(float(stats.get("faq_hit_rate", 0.0) or 0.0), _RATE_DIGITS),
            navigate_success_rate=_rate(self._navigate.get(NAVIGATE_OK), navigate_total),
            recommend_accept_rate=_rate(self._recommend.get(RECOMMEND_USEFUL), recommend_total),
            sample_count=classify_total + navigate_total + recommend_total,
        )
        self._store.put(aggregated)
        log_event(
            logger,
            "metrics_aggregated",
            date=aggregated.date,
            sample_count=aggregated.sample_count,
        )
        return aggregated
