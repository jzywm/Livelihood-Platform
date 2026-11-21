"""Nacos 配置源与监听器（任务 10.1 / design G13、R3）。

## dataId 约定（待补充：文档未定义 dataId）

er.md §5.5 只要求「五族键统一入配置中心」，未给出 dataId/group 命名。本实现按
「配置键族 = dataId」落地：每个族一个 dataId（如 `assist.route.whitelist`），
内容是该族的 JSON 值；group 缺省 `ASSIST_GROUP`（2026-11-10 拍板，与 Nacos
默认组隔离），namespace 缺省 `assist`。部署方若采用「单 dataId + 聚合 JSON」，
只需注入 `keys=("assist.config",)` 并让 load 返回完整五族值的包装实现，不改业务代码。

## 失败语义

- 单条缺失（404/空响应）→ 跳过该族，保留 ConfigStore 上一版；
- 单条坏 JSON → 跳过并记 `nacos_config_bad_json`；
- 传输错误 → 本次返回空 dict（`ConfigWatcher.apply()` 不会清空配置），记
  `nacos_config_load_failed` 并以 `last_error` 暴露；
- 任何情况都不抛异常：配置中心抖动不得把服务打挂。

## 监听

Nacos 的长轮询 `/cs/configs/listener` 需要 MD5 快照与 30s 挂起，测试与本地
成本高；本实现用可注入 interval 的轮询线程（缺省 15s），每轮调用
`ConfigWatcher.apply()`，变更留痕仍由 ConfigStore.changes() 承担。
"""

from __future__ import annotations

import json
import threading
from dataclasses import dataclass, field
from typing import Any, Iterable, Protocol

import httpx

from assist.core.config import CONFIG_KEYS, ConfigStore
from assist.core.config_source import ConfigWatcher
from assist.core.logging import get_logger, log_event

logger = get_logger("assist.nacos")

DEFAULT_GROUP = "DEFAULT_GROUP"
ASSIST_GROUP = "ASSIST_GROUP"
DEFAULT_NAMESPACE = "assist"
DEFAULT_TIMEOUT_SECONDS = 3.0


class _HttpClientLike(Protocol):
    def get(self, url: str, params: dict[str, str], timeout: float) -> Any: ...


@dataclass
class NacosConfigSource:
    """按「键族 = dataId」从 Nacos 拉取五族配置。"""

    base_url: str
    namespace: str = DEFAULT_NAMESPACE
    group: str = ASSIST_GROUP
    keys: Iterable[str] = field(default_factory=lambda: tuple(CONFIG_KEYS))
    client: _HttpClientLike | None = None
    timeout: float = DEFAULT_TIMEOUT_SECONDS
    last_error: str | None = None

    def __post_init__(self) -> None:
        self.base_url = str(self.base_url).rstrip("/")
        self.keys = tuple(self.keys)

    def _http(self) -> _HttpClientLike:
        if self.client is None:
            self.client = httpx.Client()
        return self.client

    def load(self) -> dict[str, Any]:
        """拉取全量五族值；失败族跳过，绝不抛异常。"""

        values: dict[str, Any] = {}
        self.last_error = None
        for key in self.keys:
            try:
                response = self._http().get(
                    f"{self.base_url}/nacos/v1/cs/configs",
                    params={"dataId": key, "group": self.group, "tenant": self.namespace},
                    timeout=self.timeout,
                )
            except Exception as exc:  # noqa: BLE001 - 配置中心故障不阻断启动
                self.last_error = str(exc)
                log_event(
                    logger,
                    "nacos_config_load_failed",
                    level="WARNING",
                    data_id=key,
                    error=type(exc).__name__,
                )
                continue
            if int(getattr(response, "status_code", 0)) != 200:
                continue
            text = str(getattr(response, "text", "") or "").strip()
            if not text:
                continue
            try:
                values[key] = json.loads(text)
            except ValueError:
                log_event(
                    logger,
                    "nacos_config_bad_json",
                    level="WARNING",
                    data_id=key,
                )
        return values


class NacosWatcher:
    """轮询 Nacos 并应用配置变更的后台线程（可注入 interval 便于测试）。"""

    def __init__(
        self,
        watcher: ConfigWatcher,
        *,
        interval_seconds: float = 15.0,
        name: str = "assist-nacos-watcher",
    ) -> None:
        self._watcher = watcher
        self._interval = max(0.01, float(interval_seconds))
        self._name = name
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    @property
    def running(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def run_once(self) -> list[dict]:
        """执行一次拉取 + 应用；异常转成空变更，不让监听线程退出。"""

        try:
            return self._watcher.apply()
        except Exception as exc:  # noqa: BLE001
            log_event(
                logger,
                "nacos_watch_apply_failed",
                level="ERROR",
                error=type(exc).__name__,
            )
            return []

    def start(self) -> None:
        if self.running:
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name=self._name, daemon=True)
        self._thread.start()

    def stop(self, timeout: float = 2.0) -> None:
        self._stop.set()
        if self._thread is not None:
            self._thread.join(timeout=timeout)
            self._thread = None

    def _loop(self) -> None:
        while not self._stop.wait(self._interval):
            self.run_once()


def build_nacos_watcher(
    store: ConfigStore,
    context: Any,
    *,
    base_url: str,
    namespace: str = DEFAULT_NAMESPACE,
    group: str = ASSIST_GROUP,
    interval_seconds: float = 15.0,
) -> NacosWatcher:
    """组合根便捷装配：Nacos 源 + ConfigWatcher + 轮询线程。"""

    source = NacosConfigSource(base_url=base_url, namespace=namespace, group=group)
    watcher = ConfigWatcher(store=store, source=source, context=context)
    return NacosWatcher(watcher, interval_seconds=interval_seconds)
