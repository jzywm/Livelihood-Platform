"""画像权重短缓存（tasks 9.1）：同一账号 10 分钟内最多读一次 PROFILE。

PROFILE 的内部读端口不返回删除标记/时间戳（`services/profile/docs/openapi.yaml` 无该字段），
M1 不能自动感知画像删除；本模块提供 TTL 与显式失效入口，供后续 PROFILE 删除事件/删除标记
接入时调用 `Recommender.invalidate_profile(account_id)`。
"""

from __future__ import annotations

import threading
import time
from typing import Callable

#: 缓存有效期（秒）：10 分钟（PRD 33 / tasks 9.1）
DEFAULT_TTL_SECONDS = 600.0


class ProfileCache:
    """账号 → 画像权重列表的进程内 TTL 缓存；空列表也是有效缓存值。"""

    def __init__(
        self,
        ttl_seconds: float = DEFAULT_TTL_SECONDS,
        clock: Callable[[], float] = time.time,
    ) -> None:
        self._ttl = max(0.0, float(ttl_seconds))
        self._clock = clock
        self._entries: dict[str, tuple[float, list]] = {}
        self._lock = threading.Lock()

    def get(self, account_id: str) -> list | None:
        """命中未过期则返回权重列表；缺失或过期返回 None（过期条目顺手删除）。"""
        now = float(self._clock())
        with self._lock:
            entry = self._entries.get(account_id)
            if entry is None:
                return None
            stored_at, value = entry
            if self._ttl <= 0 or now - stored_at >= self._ttl:
                self._entries.pop(account_id, None)
                return None
            return list(value)

    def set(self, account_id: str, weights: list) -> None:
        now = float(self._clock())
        with self._lock:
            self._entries[account_id] = (now, list(weights))

    def invalidate(self, account_id: str) -> None:
        """删除单个账号的缓存（PROFILE 删除画像后由接线方调用）。"""
        with self._lock:
            self._entries.pop(account_id, None)

    def invalidate_all(self) -> None:
        with self._lock:
            self._entries.clear()
