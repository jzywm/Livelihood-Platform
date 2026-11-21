"""core/logging.py 单测：JSON 行 schema、traceId 透出、敏感字段脱敏、装配幂等。

验收依据：tasks.md 1.3「JSON 日志与主站同 schema」「日志字段 schema 单测」。
"""

from __future__ import annotations

import json
import logging
import os
import re
import uuid

import pytest

from assist.core.logging import (
    LOG_SCHEMA_FIELDS,
    SENSITIVE_KEYS,
    build_audit_handler,
    configure_logging,
    format_record,
    get_logger,
    log_event,
)
from assist.core.trace import bind_trace_id

_TS = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$")

_PHONE = "13800138000"
_ID_CARD = "110101199003071234"
_BANK_CARD = "6222020200112233445"
_RAW_TEXT = f"我的手机号{_PHONE}"


class _Capture(logging.Handler):
    """收集原始 LogRecord，供 format_record 断言。"""

    def __init__(self) -> None:
        super().__init__()
        self.records: list[logging.LogRecord] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)


@pytest.fixture
def capture():
    logger = get_logger("assist.test")
    handler = _Capture()
    previous_level = logger.level
    logger.addHandler(handler)
    logger.setLevel(logging.DEBUG)
    bind_trace_id(None)
    try:
        yield handler
    finally:
        logger.removeHandler(handler)
        logger.setLevel(previous_level)
        bind_trace_id(None)


def _render(record: logging.LogRecord) -> tuple[str, dict]:
    line = format_record(record)
    assert "\n" not in line, "日志必须是单行"
    return line, json.loads(line)


def _json_handlers(logger: logging.Logger) -> list[logging.Handler]:
    return [h for h in logger.handlers if getattr(h, "_assist_json_handler", False)]


def test_schema_fields_constant():
    assert LOG_SCHEMA_FIELDS == ("ts", "level", "event", "traceId")


def test_sensitive_keys_constant():
    expected = {
        "phone",
        "idcard",
        "bankcard",
        "name",
        "address",
        "password",
        "token",
        "api_key",
        "message",
        "comment",
        "text",
        "content",
    }
    assert set(SENSITIVE_KEYS) == expected


def test_format_record_has_required_schema_fields(capture):
    log_event(get_logger("assist.test"), "api.request", path="/assist/health")
    line, payload = _render(capture.records[-1])
    assert list(payload)[:4] == list(LOG_SCHEMA_FIELDS), "四个必填字段固定在前"
    assert _TS.match(payload["ts"]), f"ts 必须是 ISO8601 UTC，实际 {payload['ts']}"
    assert payload["level"] == "INFO"
    assert payload["event"] == "api.request"
    assert payload["path"] == "/assist/health"


def test_trace_id_appears_in_line_when_bound(capture):
    bind_trace_id("3f2a1b9c8d7e6f50")
    log_event(get_logger("assist.test"), "outbound.acc", latencyMs=12)
    line, payload = _render(capture.records[-1])
    assert payload["traceId"] == "3f2a1b9c8d7e6f50"
    assert "3f2a1b9c8d7e6f50" in line, "API 日志与出向调用日志须能按 traceId 串起来"


def test_trace_id_is_null_when_unbound(capture):
    log_event(get_logger("assist.test"), "job.tick")
    line, payload = _render(capture.records[-1])
    assert payload["traceId"] is None
    assert '"traceId":null' in line.replace(" ", "")


@pytest.mark.parametrize(
    "fields",
    [
        {"message": _RAW_TEXT},
        {"phone": _PHONE},
        {"idcard": _ID_CARD},
        {"bankcard": _BANK_CARD},
        {"content": _RAW_TEXT},
        {"comment": _RAW_TEXT},
    ],
    ids=["message", "phone", "idcard", "bankcard", "content", "comment"],
)
def test_sensitive_fields_are_masked(capture, fields):
    key, raw_value = next(iter(fields.items()))
    log_event(get_logger("assist.test"), "chat.message", **fields)
    line, payload = _render(capture.records[-1])
    assert payload[key] == "***", "敏感字段整值替换为 ***（不截断、不保留前缀）"
    assert raw_value not in line, "原文不得出现在日志行内"


def test_plain_fields_are_not_masked(capture):
    log_event(
        get_logger("assist.test"),
        "chat.request",
        intentType="FAQ",
        latencyMs=12,
        cached=True,
    )
    _, payload = _render(capture.records[-1])
    assert payload["intentType"] == "FAQ"
    assert payload["latencyMs"] == 12
    assert payload["cached"] is True


def test_level_name_is_rendered(capture):
    log_event(get_logger("assist.test"), "llm.fallback", level="WARNING", reason="timeout")
    _, payload = _render(capture.records[-1])
    assert payload["level"] == "WARNING"
    assert payload["reason"] == "timeout"


def test_event_falls_back_to_plain_message(capture):
    get_logger("assist.test").info("plain message")
    _, payload = _render(capture.records[-1])
    assert payload["event"] == "plain message"


def test_configure_logging_is_idempotent():
    root = logging.getLogger()
    baseline = len(root.handlers)
    configure_logging("INFO")
    after_first = len(root.handlers)
    configure_logging("INFO")
    configure_logging("DEBUG")
    after_third = len(root.handlers)
    assert after_first == after_third, "重复调用不得重复挂 handler"
    assert after_first - baseline <= 1
    assert len(_json_handlers(root)) == 1
    assert root.level == logging.DEBUG, "重复调用仍应更新日志级别"


def test_configured_handler_emits_json_schema(capture):
    configure_logging("INFO")
    bind_trace_id("3f2a1b9c8d7e6f50")
    log_event(get_logger("assist.test"), "api.request", path="/assist/chat")
    handler = _json_handlers(logging.getLogger())[0]
    payload = json.loads(handler.format(capture.records[-1]))
    assert list(payload)[:4] == list(LOG_SCHEMA_FIELDS)
    assert payload["traceId"] == "3f2a1b9c8d7e6f50"
    assert payload["event"] == "api.request"


def test_get_logger_default_name():
    assert get_logger().name == "assist"
    assert get_logger("assist.core.trace").name == "assist.core.trace"


def test_configure_logging_takes_over_uvicorn_loggers():
    """任务 10.7：uvicorn 自带 handler 被清掉并改为向 root 传播，避免双份输出。"""
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logger = logging.getLogger(name)
        logger.handlers.clear()
        logger.addHandler(logging.StreamHandler())
        logger.propagate = False

    configure_logging("INFO")

    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        logger = logging.getLogger(name)
        assert logger.handlers == [], f"{name} 不应保留独立 handler"
        assert logger.propagate is True, f"{name} 应汇入 root JSON handler"
        assert logger.level == logging.INFO


def test_audit_channel_is_separate_and_redacted():
    """任务 10.5：审计走独立通道，输出不含对话原文，字段可回放。"""
    import io

    stream = io.StringIO()
    handler = build_audit_handler(None)
    handler.setStream(stream)
    logger = logging.getLogger("assist.audit-test")
    logger.handlers = [handler]
    logger.propagate = False
    logger.setLevel(logging.INFO)
    try:
        logger.warning("content_blocked", extra={"event": "content_blocked", "comment": "原始对话内容"})
        raw = stream.getvalue().strip()
        assert "原始对话内容" not in raw, "审计通道不得落对话原文"
        payload = json.loads(raw.splitlines()[-1])
        assert payload["channel"] == "audit"
        assert payload["event"] == "content_blocked"
        assert payload["comment"] == "***"
    finally:
        logger.handlers = []
        handler.close()


@pytest.mark.skipif(
    not os.getenv("ASSIST_TEST_TMP_DIR"),
    reason="需要可写临时目录：设置 ASSIST_TEST_TMP_DIR",
)
def test_audit_file_sink_is_append_only_and_redacted():
    """任务 10.5：审计落盘（WORM 挂载点的本地替身）且不含对话原文。"""
    path = os.path.join(os.getenv("ASSIST_TEST_TMP_DIR"), f"audit-{uuid.uuid4().hex}.log")
    handler = build_audit_handler(path)
    logger = logging.getLogger("assist.audit-file-test")
    logger.handlers = [handler]
    logger.propagate = False
    logger.setLevel(logging.INFO)
    try:
        logger.warning(
            "content_blocked",
            extra={"event": "content_blocked", "comment": "对话原文-13800138000"},
        )
        handler.flush()
        lines = [line for line in open(path, encoding="utf-8").read().splitlines() if line]
        assert len(lines) == 1
        assert "对话原文" not in lines[0] and "13800138000" not in lines[0]
        payload = json.loads(lines[0])
        assert payload["channel"] == "audit"
        assert payload["event"] == "content_blocked"
        assert payload["comment"] == "***"
    finally:
        logger.handlers = []
        handler.close()
        if os.path.exists(path):
            os.remove(path)
