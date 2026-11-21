"""配置源适配与热更新（任务 1.4 的集成面：改配置不重启即生效）。

Nacos 客户端由部署方注入，本模块只约定两个最小能力：
- `ConfigSource.load() -> dict`：拉取全量配置（族=整体值，与 ConfigStore.reload 语义一致）；
- `ConfigWatcher.apply() -> list[dict]`：比对并落库，返回变更留痕；有变化时回调组合根重建派生组件。

本地/测试用 `FileConfigSource`（JSON 文件）替换：不引入新依赖，也不需要真 Nacos。
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

from assist.core.config import ConfigStore


class ConfigSource(Protocol):
    def load(self) -> dict[str, Any]:  # pragma: no cover - 协议
        ...


@dataclass(frozen=True)
class FileConfigSource:
    """从 JSON 文件读全量配置；文件缺失或非法时返回空 dict（不抛异常，保留上一版）。"""

    path: Path

    def load(self) -> dict[str, Any]:
        try:
            raw = self.path.read_text(encoding="utf-8")
        except OSError:
            return {}
        try:
            data = json.loads(raw)
        except ValueError:
            return {}
        return data if isinstance(data, dict) else {}


@dataclass
class ConfigWatcher:
    """把配置源的一次拉取应用到 ConfigStore，并重建依赖配置的组件（如 FAQ 规则库）。"""

    store: ConfigStore
    source: ConfigSource
    context: Any = None

    def apply(self) -> list[dict]:
        values = self.source.load() or {}
        if not values:
            return []
        changes = self.store.reload(values)
        if changes and self.context is not None:
            self.context.rebuild_derived()
        return changes
