"""Nacos 配置源单测（任务 10.1）：拉取、容错、轮询应用。"""

from __future__ import annotations

import json

from assist.core.config import ConfigStore
from assist.core.config_source import ConfigWatcher
from assist.core.nacos import NacosConfigSource, NacosWatcher

FAMILIES = (
    "assist.route.whitelist",
    "assist.quick-actions",
    "assist.faq.rules",
    "assist.recommend.weights",
    "assist.switches",
)


class FakeResponse:
    def __init__(self, status_code: int = 200, text: str = "") -> None:
        self.status_code = status_code
        self.text = text


class FakeClient:
    """按 dataId 返回预置响应；值可动态改，模拟配置中心变更。"""

    def __init__(self, payload: dict[str, object], statuses: dict[str, int] | None = None) -> None:
        self.payload = payload
        self.statuses = statuses or {}
        self.calls: list[str] = []

    def get(self, url: str, params: dict[str, str], timeout: float):  # noqa: ANN001
        data_id = params["dataId"]
        self.calls.append(data_id)
        status = self.statuses.get(data_id, 200)
        if status != 200:
            return FakeResponse(status, "")
        if data_id not in self.payload:
            return FakeResponse(404, "")
        value = self.payload[data_id]
        # str 视作原始文本（用于构造坏 JSON），其余按 JSON 序列化
        text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
        return FakeResponse(200, text)


class BoomClient:
    def get(self, url: str, params: dict[str, str], timeout: float):  # noqa: ANN001
        raise RuntimeError("nacos down")


def test_load_parses_all_five_families() -> None:
    payload = {key: {"k": key} for key in FAMILIES}
    source = NacosConfigSource("http://127.0.0.1:8848/", client=FakeClient(payload))

    values = source.load()

    assert set(values) == set(FAMILIES)
    assert values["assist.switches"] == {"k": "assist.switches"}


def test_load_skips_missing_empty_and_bad_json() -> None:
    client = FakeClient(
        {
            "assist.route.whitelist": {"complaint": {"route": "/complain/create"}},
            "assist.quick-actions": "不是 JSON",
            "assist.faq.rules": [],
        }
    )
    source = NacosConfigSource("http://127.0.0.1:8848", client=client)

    values = source.load()

    assert set(values) == {"assist.route.whitelist", "assist.faq.rules"}


def test_load_never_raises_on_transport_error() -> None:
    source = NacosConfigSource("http://127.0.0.1:8848", client=BoomClient())

    assert source.load() == {}
    assert source.last_error and "nacos down" in source.last_error


def test_watcher_run_once_applies_and_records_old_new() -> None:
    default_weights = {
        "credit": 40,
        "trace": 30,
        "price": 20,
        "review": 10,
        "credit_threshold": 80,
    }
    client = FakeClient({"assist.recommend.weights": default_weights})
    store = ConfigStore()
    watcher = ConfigWatcher(store=store, source=NacosConfigSource("http://nacos", client=client))
    poller = NacosWatcher(watcher, interval_seconds=0.01)

    changes = poller.run_once()

    assert changes == [], "与缺省值相同不应留痕"

    client.payload["assist.recommend.weights"] = {**default_weights, "credit": 50}
    changes = poller.run_once()

    assert store.get("assist.recommend.weights")["credit"] == 50
    assert len(changes) == 1
    assert changes[0]["key"] == "assist.recommend.weights"
    assert changes[0]["old"]["credit"] == 40
    assert changes[0]["new"]["credit"] == 50


def test_watcher_start_stop_is_idempotent() -> None:
    source = NacosConfigSource("http://nacos", client=FakeClient({}))
    poller = NacosWatcher(ConfigWatcher(store=ConfigStore(), source=source), interval_seconds=0.01)

    poller.start()
    poller.start()
    assert poller.running
    poller.stop()
    assert not poller.running
