"""core/trace.py 单测：入向 traceId 校验复用、出向注入、contextvars 绑定。

验收依据：tasks.md 1.3「入向取 X-Trace-Id、缺失则生成；出向注入」。
"""

from __future__ import annotations

import contextvars
import re
import threading

import pytest

from assist.core.trace import (
    TRACE_HEADER,
    bind_trace_id,
    current_trace_id,
    get_or_create,
    inject,
    new_trace_id,
)

_HEX16 = re.compile(r"^[0-9a-f]{16}$")

_LEGAL_IDS = [
    "3f2a1b9c8d7e6f50",  # 主站示例（openapi Envelope example）
    "abcd1234",  # 下界 8
    "a" * 64,  # 上界 64
    "ABCDEF-1234-XYZ",  # 允许大写与连字符
]

_ILLEGAL_IDS = [
    None,
    "",
    "abcdefg",  # 7 位，过短
    "a" * 65,  # 65 位，过长
    "abcdef_1234",  # 下划线非法
    "abc 1234",  # 空格非法
    "abc/1234",  # 斜杠非法
    "traced中文1234",  # 非 ASCII 非法
    "abcdefgh\n",  # 尾部换行：$ 匹配陷阱，须按全文匹配判定非法
]


@pytest.fixture(autouse=True)
def _reset_trace():
    """隔离上下文：每条用例前后清空 traceId 绑定。"""
    bind_trace_id(None)
    yield
    bind_trace_id(None)


def test_header_name_is_x_trace_id():
    assert TRACE_HEADER == "X-Trace-Id"


def test_new_trace_id_is_16_hex():
    for _ in range(100):
        assert _HEX16.match(new_trace_id()), "traceId 必须是 16 位小写 hex"


def test_new_trace_id_is_unique_enough():
    assert len({new_trace_id() for _ in range(1000)}) == 1000


@pytest.mark.parametrize("header_value", _LEGAL_IDS)
def test_get_or_create_reuses_legal_value(header_value):
    assert get_or_create(header_value) == header_value


@pytest.mark.parametrize("header_value", _ILLEGAL_IDS, ids=[repr(v) for v in _ILLEGAL_IDS])
def test_get_or_create_rebuilds_illegal_value(header_value):
    trace_id = get_or_create(header_value)
    assert _HEX16.match(trace_id), "非法入向 traceId 必须重建为 16 位 hex"
    assert trace_id != header_value


def test_get_or_create_rebuilds_to_legal_value():
    """重建结果自身必须满足复用口径，避免下游再次判定非法。"""
    rebuilt = get_or_create("bad")
    assert get_or_create(rebuilt) == rebuilt


def test_inject_returns_new_dict_without_mutating_input():
    origin = {"X-User-Id": "u-1"}
    headers = inject(origin, "3f2a1b9c8d7e6f50")
    assert headers == {"X-User-Id": "u-1", TRACE_HEADER: "3f2a1b9c8d7e6f50"}
    assert headers is not origin
    assert origin == {"X-User-Id": "u-1"}, "出向注入不得修改调用方入参"


def test_inject_accepts_none_headers():
    assert inject(None, "3f2a1b9c8d7e6f50") == {TRACE_HEADER: "3f2a1b9c8d7e6f50"}


def test_inject_overrides_existing_trace_header():
    origin = {"x-trace-id": "stale-trace-id"}
    headers = inject(origin, "3f2a1b9c8d7e6f50")
    assert headers == {TRACE_HEADER: "3f2a1b9c8d7e6f50"}, "同名头（大小写不敏感）只保留一个"
    assert origin == {"x-trace-id": "stale-trace-id"}


def test_bind_and_current_roundtrip():
    assert current_trace_id() is None
    bind_trace_id("3f2a1b9c8d7e6f50")
    assert current_trace_id() == "3f2a1b9c8d7e6f50"
    bind_trace_id("abcd1234")
    assert current_trace_id() == "abcd1234"
    bind_trace_id(None)
    assert current_trace_id() is None


def test_bind_is_copied_into_child_context():
    """同一请求内派生 context 时 traceId 可串。"""
    bind_trace_id("3f2a1b9c8d7e6f50")
    assert contextvars.copy_context().run(current_trace_id) == "3f2a1b9c8d7e6f50"


def test_bind_is_isolated_between_threads():
    """新线程不继承请求上下文，避免串号。"""
    bind_trace_id("3f2a1b9c8d7e6f50")
    seen: list[str | None] = []
    thread = threading.Thread(target=lambda: seen.append(current_trace_id()))
    thread.start()
    thread.join()
    assert seen == [None]
    assert current_trace_id() == "3f2a1b9c8d7e6f50"
