"""统一响应包络（与 services/_common/openapi.yaml 的 Envelope 对齐）。

字段：code / message / data / traceId / timestamp，成功 code=0，timestamp 为 ISO 8601 UTC（秒级、以 Z 结尾）。
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

CODE_OK = 0
MESSAGE_OK = "ok"


def now_iso() -> str:
    """当前 UTC 时间，形如 2026-01-15T10:30:00Z。"""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def ok(data: Any = None, trace_id: str | None = None) -> dict[str, Any]:
    return {
        "code": CODE_OK,
        "message": MESSAGE_OK,
        "data": data,
        "traceId": trace_id,
        "timestamp": now_iso(),
    }


def fail(code: int, message: str, trace_id: str | None = None, data: Any = None) -> dict[str, Any]:
    return {
        "code": code,
        "message": message,
        "data": data,
        "traceId": trace_id,
        "timestamp": now_iso(),
    }
