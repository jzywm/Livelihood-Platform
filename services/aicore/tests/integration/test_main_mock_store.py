"""组合根装配 `MockObjectStore` 的判据（W154）。

只验**装配**与**启动日志**（复用 `test_main_assembly.py` 的 `_lifespan_app` 口径）：
启用时唯一实例同时挂在 `app.state.mock_object_store` 与 `OcrTaskHandler._source`；
启动 INFO / WARNING 如实写明"本机 mock 闭环、非真实 OSS、F4/G-1 仍开"；默认关闭时
R27 的空源 WARNING 与 INFO 判据逐字保持；`env=test` 不装配执行器也不建 store。
"""

from __future__ import annotations

import logging

import pytest

from aicore.service.desensitize import InMemoryImageSource
from aicore.service.mock_object_store import MockObjectStore
from tests.integration.test_main_assembly import _assembly_settings, _lifespan_app
from tests.integration.test_main_assembly import pytestmark as _integration_mark

# 本文件的用例同样属于集成段（组合根装配在默认段被 `-m "not integration"` 跳过）。
pytestmark = _integration_mark

_BASE_URL = "http://127.0.0.1:8083"
_ENABLE_INFO_MARKERS = ("mock 对象存储替身已启用", "仅本机", "不是真实 OSS")
_ENABLE_WARNING_MARKERS = ("mock 闭环，不是真实 OSS", "F4", "G-1")
_DISABLED_WARNING_SUBSTRING = "真实对象存储未接入"


def _main_records(
    records: list[logging.LogRecord], *, level: int, substring: str
) -> list[logging.LogRecord]:
    return [
        record
        for record in records
        if record.name == "aicore.main"
        and record.levelno == level
        and substring in record.getMessage()
    ]


def test_enabled_mock_store_is_the_single_source_and_logs_the_boundary(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    settings = _assembly_settings(
        "dev", mock_object_store_base_url=_BASE_URL
    )
    with (
        caplog.at_level(logging.INFO),
        _lifespan_app(monkeypatch, env="dev", settings=settings) as (app, client),
    ):
        assert client.get("/health").status_code == 200

        store = app.state.mock_object_store
        assert isinstance(store, MockObjectStore)
        runner = app.state.task_runner
        assert runner.registered_handlers == ("OCR",)
        handler = runner._handlers["OCR"]
        # 同一个实例：上传路由（app.state）与 OCR 取图源（handler._source）。
        assert handler._source is store, "执行器必须用同一个 MockObjectStore 实例"
        assert not isinstance(handler._source, InMemoryImageSource)

        # mock-only 端点不进产品契约（openapi）。
        assert "/aicore/mock-oss" not in client.get("/openapi.json").text

    info_hit = _main_records(
        caplog.records, level=logging.INFO, substring=_ENABLE_INFO_MARKERS[0]
    )
    assert info_hit, [r.getMessage() for r in caplog.records]
    message = info_hit[0].getMessage()
    for marker in _ENABLE_INFO_MARKERS:
        assert marker in message, message

    warning_hit = _main_records(
        caplog.records, level=logging.WARNING, substring=_ENABLE_WARNING_MARKERS[0]
    )
    assert warning_hit, [r.getMessage() for r in caplog.records]
    warning_message = warning_hit[0].getMessage()
    for marker in _ENABLE_WARNING_MARKERS:
        assert marker in warning_message, warning_message

    # 启用替身时不再声称"空源"，也不应再出现 R27 的空源 WARNING。
    startup_info = _main_records(
        caplog.records, level=logging.INFO, substring="任务执行器已启动"
    )
    assert startup_info, "启动 INFO 不存在"
    assert "图像源=MockObjectStore" in startup_info[0].getMessage()
    assert not _main_records(
        caplog.records,
        level=logging.WARNING,
        substring=_DISABLED_WARNING_SUBSTRING,
    ), "启用 mock 替身时不应再打空源的 R27 WARNING"


def test_disabled_keeps_r27_warning_and_does_not_create_store(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    with (
        caplog.at_level(logging.INFO),
        _lifespan_app(monkeypatch, env="dev") as (app, client),
    ):
        assert client.get("/health").status_code == 200
        assert not hasattr(app.state, "mock_object_store")
        handler = app.state.task_runner._handlers["OCR"]
        assert isinstance(handler._source, InMemoryImageSource)

    assert _main_records(
        caplog.records,
        level=logging.WARNING,
        substring=_DISABLED_WARNING_SUBSTRING,
    ), "默认路径的 R27 空源 WARNING 必须保留"
    startup_info = _main_records(
        caplog.records, level=logging.INFO, substring="任务执行器已启动"
    )
    assert startup_info and "图像源=InMemoryImageSource" in startup_info[0].getMessage()
    assert not _main_records(
        caplog.records,
        level=logging.INFO,
        substring="mock 对象存储替身已启用",
    )


def test_env_test_creates_no_store_even_when_url_is_configured(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """`env=test` 不装配执行器（默认段禁连 Redis），也不建 mock store。"""
    settings = _assembly_settings(
        "test", mock_object_store_base_url=_BASE_URL
    )
    with (
        caplog.at_level(logging.INFO),
        _lifespan_app(monkeypatch, env="test", settings=settings) as (app, client),
    ):
        assert client.get("/health").status_code == 200
        assert not hasattr(app.state, "mock_object_store")

    assert not _main_records(
        caplog.records,
        level=logging.INFO,
        substring="mock 对象存储替身已启用",
    )
