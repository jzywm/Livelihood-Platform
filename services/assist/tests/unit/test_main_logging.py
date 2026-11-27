"""tasks.md 1.3 补口：profile 端口的装配日志必须在真实启动路径可见。

口径来源：design.md「Risks」——「启动日志打印最终路径与是否启用 HTTP 适配器」。
G3 已在 `api/deps.py` 的 `_build_profile_port` 内发出
`assist.profile_port.ready` / `assist.profile_port.missing_internal_token`，
但 `create_app` 原先先 `build_context()` 再 `configure_logging()`：真实启动时
INFO 因 root 尚未挂 JSON handler 且级别仍是默认 WARNING 而丢失，WARNING 只走
lastResort 的裸消息（丢 event/path 字段）。本文件锁住「日志配置先于装配」这一
顺序，以及由此得到的「按既有 JSON 行格式可见」。

为了让断言对准**真实启动**的初始状态（而不是 import 期已被 `create_app()` 装好
的进程内残留），相关用例会先把 root 还原成「没有 assist JSON handler、级别
WARNING」，用完再恢复——否则顺序断言在任何实现下都会通过，等于没测。

说明：这里的断言都停留在装配层——`_build_profile_port` 只构造适配器、不发网络
请求，故不依赖真实 PROFILE。
"""

from __future__ import annotations

import json
import logging
from contextlib import contextmanager

import pytest

import assist.main as main_module
from assist.api.deps import build_context as real_build_context
from assist.core.logging import LOG_SCHEMA_FIELDS

PROFILE_READY = "assist.profile_port.ready"
PROFILE_MISSING_TOKEN = "assist.profile_port.missing_internal_token"
CONTRACT_PATH = "/profile/internal/profile"
DEPS_LOGGER = "assist.api.deps"

#: 受控 env：内部地址已配 + 内部令牌为空 → 一条 INFO（ready/http）+ 一条 WARNING。
_ENV_WITH_ADDRESS = {"ASSIST_PROFILE_BASE_URL": "http://127.0.0.1:8088", "ASSIST_INTERNAL_TOKEN": ""}
#: 受控 env：不配内部地址 → 走替身（ready/mock），不产生缺令牌告警。
_ENV_WITHOUT_ADDRESS = {"ASSIST_PROFILE_BASE_URL": ""}


def _json_handlers(logger: logging.Logger) -> list[logging.Handler]:
    return [h for h in logger.handlers if getattr(h, "_assist_json_handler", False)]


class _Capture(logging.Handler):
    """收集 deps logger 上的原始 LogRecord（不经 root handler，边发边留证）。"""

    def __init__(self) -> None:
        super().__init__()
        self.records: list[logging.LogRecord] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)


@contextmanager
def _startup_state():
    """把 root 还原成刚起进程的样子：无 assist JSON handler、级别为默认 WARNING。

    同时把 deps logger 的原始记录收进一份独立 handler：这样即使「日志未装配」
    （INFO 被级别过滤）也能分辨「没发」与「发了但不可见」。
    """
    root = logging.getLogger()
    saved_handlers = list(root.handlers)
    saved_level = root.level
    capture = _Capture()
    deps_logger = logging.getLogger(DEPS_LOGGER)
    saved_deps_level = deps_logger.level
    deps_logger.addHandler(capture)
    try:
        root.handlers = [h for h in saved_handlers if not getattr(h, "_assist_json_handler", False)]
        root.setLevel(logging.WARNING)
        deps_logger.setLevel(logging.NOTSET)  # 业务代码不设 per-logger 级别，取自 root
        yield capture
    finally:
        deps_logger.removeHandler(capture)
        deps_logger.setLevel(saved_deps_level)
        root.handlers = saved_handlers
        root.setLevel(saved_level)


def _events(records: list[logging.LogRecord]) -> list[str]:
    return [getattr(record, "event", "") for record in records]


def _first(records: list[logging.LogRecord], event: str) -> logging.LogRecord:
    return next(record for record in records if getattr(record, "event", "") == event)


def test_create_app_configures_logging_before_build_context(monkeypatch):
    """日志配置必须早于 build_context——否则装配 INFO 在真实启动时看不见。"""
    # 宿主 shell 若设了该变量会经 deps._env 兜底进来，清掉才是真正的「未设置契约路径」
    monkeypatch.delenv("ASSIST_PROFILE_PATH", raising=False)
    seen: dict[str, object] = {}

    def probe_build_context():
        """进入 build_context 时先记录当时的日志装配状态，再走真实装配。"""
        root = logging.getLogger()
        seen["handlers"] = _json_handlers(root)
        seen["root_level"] = root.level
        return real_build_context(_ENV_WITH_ADDRESS)

    monkeypatch.setattr(main_module, "build_context", probe_build_context)

    with _startup_state() as capture:
        app = main_module.create_app()

    # 1) 顺序：build_context 被调用时 JSON handler 已挂、根级别已放行 INFO
    handlers = seen["handlers"]
    assert handlers, "build_context 之前必须已装配 assist JSON handler，否则启动日志丢弃"
    assert seen["root_level"] <= logging.INFO, "根级别必须已放行 INFO，否则装配 INFO 会丢"
    assert app.state.ctx is not None

    # 2) 可见性：两条装配日志都真实发出，且按既有 JSON 行格式渲染出 event/path
    events = _events(capture.records)
    assert PROFILE_READY in events, "装配成功必须留下 ready 事件"
    assert PROFILE_MISSING_TOKEN in events, "地址已配但令牌为空必须留下 WARNING"

    handler = handlers[0]
    payload = json.loads(handler.format(_first(capture.records, PROFILE_READY)))
    assert list(payload)[:4] == list(LOG_SCHEMA_FIELDS), "按既有四字段 schema 输出"
    assert payload["level"] == "INFO"
    assert payload["adapter"] == "http", "日志要说明启用了哪个适配器"
    assert payload["path"] == CONTRACT_PATH, "日志要说明最终路径（未注入 → 契约路径）"

    warn_payload = json.loads(handler.format(_first(capture.records, PROFILE_MISSING_TOKEN)))
    assert warn_payload["level"] == "WARNING"
    assert warn_payload["path"] == CONTRACT_PATH
    # 只报事实、不打印令牌：任何含 token 的字段名都不得出现
    assert not [key for key in warn_payload if "token" in key.lower()]


def test_create_app_logs_mock_adapter_when_base_url_absent(monkeypatch):
    """未配内部地址 → 装配日志说明走替身（adapter=mock, path=null），同一路径可见。"""
    seen: dict[str, object] = {}

    def probe_build_context():
        seen["handlers"] = _json_handlers(logging.getLogger())
        return real_build_context(_ENV_WITHOUT_ADDRESS)

    monkeypatch.setattr(main_module, "build_context", probe_build_context)

    with _startup_state() as capture:
        main_module.create_app()

    assert seen["handlers"], "装配前必须先挂好 JSON handler（与上一用例同一顺序约束）"
    ready = [
        record for record in capture.records if getattr(record, "event", "") == PROFILE_READY
    ]
    assert ready and ready[-1].adapter == "mock"
    assert ready[-1].path is None
    assert not [
        record
        for record in capture.records
        if getattr(record, "event", "") == PROFILE_MISSING_TOKEN
    ]


def test_create_app_with_injected_ctx_still_uses_its_settings(monkeypatch):
    """注入 ctx 的既有路径不变：日志级别取自 ctx.settings，且只挂一份 JSON handler。"""
    ctx = real_build_context(
        {"ASSIST_PROFILE_BASE_URL": "", "ASSIST_LOG_LEVEL": "WARNING", "ASSIST_INTERNAL_TOKEN": ""}
    )
    root = logging.getLogger()
    previous_level = root.level
    try:
        app = main_module.create_app(ctx)
        assert app.state.ctx is ctx
        assert root.level == logging.WARNING
        assert len(_json_handlers(root)) == 1, "重复调用不得重复挂 handler"
    finally:
        root.setLevel(previous_level)


@pytest.mark.parametrize("level", ["INFO", "DEBUG"])
def test_create_app_honours_log_level_from_env(monkeypatch, level):
    """未注入 ctx 时，启动日志级别取自 ASSIST_LOG_LEVEL（装配前那次装载与 build_context 同源）。"""
    monkeypatch.setenv("ASSIST_LOG_LEVEL", level)
    monkeypatch.setattr(
        main_module,
        "build_context",
        lambda: real_build_context(_ENV_WITHOUT_ADDRESS),
    )
    root = logging.getLogger()
    previous_level = root.level
    try:
        main_module.create_app()
        assert root.level == getattr(logging, level)
    finally:
        root.setLevel(previous_level)