"""Nacos 真实联调（任务 10.1）：发布 → 拉取 → 热更新 → 留痕。

默认跳过；`ASSIST_TEST_NACOS=1` 时对 127.0.0.1:8848 的 assist 命名空间执行。
"""

from __future__ import annotations

import os

import httpx
import pytest

from assist.core.config import ConfigStore
from assist.core.config_source import ConfigWatcher
from assist.core.nacos import NacosConfigSource, NacosWatcher

pytestmark = pytest.mark.skipif(
    not os.getenv("ASSIST_TEST_NACOS"),
    reason="需要真实 Nacos：设置 ASSIST_TEST_NACOS=1",
)

BASE = os.getenv("ASSIST_NACOS_BASE", "http://127.0.0.1:8848")
TENANT = os.getenv("ASSIST_NACOS_NAMESPACE", "assist")
GROUP = os.getenv("ASSIST_NACOS_GROUP", "ASSIST_GROUP")
DATA_ID = "assist.recommend.weights"
DEFAULT = {"credit": 40, "trace": 30, "price": 20, "review": 10, "credit_threshold": 80}


def _publish(content: dict) -> None:
    response = httpx.post(
        f"{BASE}/nacos/v1/cs/configs",
        data={
            "dataId": DATA_ID,
            "group": GROUP,
            "tenant": TENANT,
            "content": __import__("json").dumps(content, ensure_ascii=False),
            "type": "json",
        },
        timeout=5.0,
    )
    assert response.status_code == 200 and response.text.strip() == "true", response.text
    # 首次写自定义命名空间时 Nacos 可能有一次懒加载，轮询确认已可见
    expected = __import__("json").dumps(content, ensure_ascii=False)
    for _ in range(20):
        current = httpx.get(
            f"{BASE}/nacos/v1/cs/configs",
            params={"dataId": DATA_ID, "group": GROUP, "tenant": TENANT},
            timeout=5.0,
        )
        if current.status_code == 200 and current.text.strip() == expected:
            return
        __import__("time").sleep(0.05)
    raise AssertionError(f"Nacos 配置未在 1s 内可见: {DATA_ID}")


def _delete() -> None:
    httpx.delete(
        f"{BASE}/nacos/v1/cs/configs",
        params={"dataId": DATA_ID, "group": GROUP, "tenant": TENANT},
        timeout=5.0,
    )


def test_nacos_publish_pull_and_hot_reload() -> None:
    _publish(DEFAULT)
    try:
        source = NacosConfigSource(BASE, namespace=TENANT, group=GROUP, keys=(DATA_ID,))
        values = source.load()
        assert values[DATA_ID] == DEFAULT

        store = ConfigStore()
        watcher = ConfigWatcher(store=store, source=source)
        poller = NacosWatcher(watcher, interval_seconds=0.01)

        changes = poller.run_once()
        assert changes == []
        assert store.get(DATA_ID)["credit"] == 40

        _publish({**DEFAULT, "credit": 55})
        changes = poller.run_once()
        assert store.get(DATA_ID)["credit"] == 55
        assert len(changes) == 1
        assert changes[0]["old"]["credit"] == 40
        assert changes[0]["new"]["credit"] == 55
    finally:
        _delete()
