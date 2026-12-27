"""LLM 成本护栏轻量版（PRD 33 号 L156 / AC-09）。

能力（M1 轻量版）：
- 按 UTC 日统计 ASSIST 侧实际 LLM 调用次数，并按调用方归因（chat / recommend.synthesize …）；
- 日阈值取配置 `assist.switches.llm_daily_call_limit`（缺省/非法回退 1000）；
- 达到阈值后拒绝新的调用并记 `assist.llm.quota_exceeded` WARNING，业务侧降级为
  结构化文案/通用推荐；每次成功放行记 `assist.llm.call` INFO；
- 只记调用方、角色、接口与计数，不记密钥、用户输入或画像明细。
"""

from __future__ import annotations

import threading
import time
from collections.abc import Mapping
from typing import Any, Callable

from assist.core.logging import get_logger, log_event
from assist.core.metrics import utc_date

logger = get_logger("assist.llm_guard")

#: 配置键族与字段
CONFIG_KEY = "assist.switches"
LIMIT_KEY = "llm_daily_call_limit"
#: 日调用阈值缺省值（写入 README）
DEFAULT_DAILY_CALL_LIMIT = 1000


class LlmCostGuard:
    """进程内按日 LLM 调用配额；线程安全，热更新时每次读取配置。"""

    def __init__(
        self,
        config: Any | None = None,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._config = config
        self._clock = clock
        self._counts: dict[str, int] = {}
        self._by_caller: dict[str, dict[str, int]] = {}
        self._lock = threading.Lock()

    def _limit(self) -> int:
        if self._config is None:
            return DEFAULT_DAILY_CALL_LIMIT
        switches = self._config.get(CONFIG_KEY, None)
        if not isinstance(switches, Mapping) or LIMIT_KEY not in switches:
            return DEFAULT_DAILY_CALL_LIMIT
        raw = switches.get(LIMIT_KEY)
        if isinstance(raw, bool):
            return DEFAULT_DAILY_CALL_LIMIT
        try:
            value = int(raw)
        except (TypeError, ValueError):
            return DEFAULT_DAILY_CALL_LIMIT
        return max(0, value)

    def _today(self) -> str:
        return utc_date(self._clock())

    def limit(self) -> int:
        return self._limit()

    def today_total(self, date: str | None = None) -> int:
        day = date or self._today()
        with self._lock:
            return self._counts.get(day, 0)

    def exhausted(self) -> bool:
        """当日额度是否已用尽（只读判断，不触发调用）。"""
        return self.today_total() >= self._limit()

    def try_acquire(
        self,
        caller: str,
        *,
        role: str | None = None,
        endpoint: str | None = None,
    ) -> bool:
        """尝试占用一次当日 LLM 调用额度；成功返回 True，超限返回 False。"""
        day = self._today()
        limit = self._limit()
        with self._lock:
            count = self._counts.get(day, 0)
            if count >= limit:
                allowed = False
            else:
                count += 1
                self._counts[day] = count
                per = self._by_caller.setdefault(day, {})
                per[caller] = per.get(caller, 0) + 1
                allowed = True
        if not allowed:
            log_event(
                logger,
                "assist.llm.quota_exceeded",
                level="WARNING",
                caller=caller,
                role=role,
                endpoint=endpoint,
                date=day,
                count=count,
                limit=limit,
            )
            return False
        log_event(
            logger,
            "assist.llm.call",
            caller=caller,
            role=role,
            endpoint=endpoint,
            date=day,
            count=count,
        )
        return True

    def snapshot(self, date: str | None = None) -> dict:
        day = date or self._today()
        with self._lock:
            total = self._counts.get(day, 0)
            by_caller = dict(self._by_caller.get(day, {}))
        return {
            "date": day,
            "total": total,
            "byCaller": by_caller,
            "limit": self._limit(),
        }

    def daily_summary(self, date: str | None = None) -> dict:
        """输出当日汇总并记日志（供运维/定时任务查看）。"""
        summary = self.snapshot(date)
        log_event(
            logger,
            "assist.llm.daily_summary",
            date=summary["date"],
            total=summary["total"],
            limit=summary["limit"],
            byCaller=summary["byCaller"],
        )
        return summary
