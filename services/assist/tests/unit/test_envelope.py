"""包络结构与时间格式（对齐 _common/openapi.yaml 的 Envelope）。"""

import re

from assist.core.envelope import CODE_OK, fail, now_iso, ok

ISO_Z = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")


def test_ok_has_all_envelope_fields():
    body = ok({"a": 1}, trace_id="abc12345")
    assert set(body) == {"code", "message", "data", "traceId", "timestamp"}
    assert body["code"] == CODE_OK == 0
    assert body["message"] == "ok"
    assert body["data"] == {"a": 1}
    assert body["traceId"] == "abc12345"
    assert ISO_Z.match(body["timestamp"])


def test_fail_carries_code_and_message():
    body = fail(2002, "无权限访问该资源", trace_id="t-1")
    assert body["code"] == 2002
    assert body["message"] == "无权限访问该资源"
    assert body["data"] is None
    assert body["traceId"] == "t-1"
    assert ISO_Z.match(body["timestamp"])


def test_now_iso_is_utc_seconds():
    assert ISO_Z.match(now_iso())
