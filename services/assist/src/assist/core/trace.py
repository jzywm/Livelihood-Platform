"""traceId 透传：入向复用网关头、出向注入、按上下文绑定。

口径与主站一致（docs/er.md §3）：同一 traceId 贯穿 API 日志与出向调用日志，
可被 SkyWalking/OTel 串联；形状为 16 位 hex，与 openapi Envelope 示例
3f2a1b9c8d7e6f50 同形。
"""

from __future__ import annotations

import re
import uuid
from contextvars import ContextVar

TRACE_HEADER = "X-Trace-Id"

# 网关/主站下发的 traceId：字母、数字、连字符，长度 8~64
_TRACE_ID_PATTERN = re.compile(r"[A-Za-z0-9-]{8,64}")

_TRACE_ID: ContextVar[str | None] = ContextVar("assist_trace_id", default=None)


def new_trace_id() -> str:
    """生成 16 位 hex traceId。"""
    return uuid.uuid4().hex[:16]


def get_or_create(header_value: str | None) -> str:
    """入向 traceId 合法则复用，否则新建。

    用 fullmatch 判定：正则末尾的 $ 会容忍尾部换行，不足以拒绝带换行的值。
    """
    if isinstance(header_value, str) and _TRACE_ID_PATTERN.fullmatch(header_value):
        return header_value
    return new_trace_id()


def inject(headers: dict[str, str] | None, trace_id: str) -> dict[str, str]:
    """返回注入 traceId 的新 dict，不修改调用方入参。

    同名头按大小写不敏感去重，避免 X-Trace-Id 与 x-trace-id 并存。
    """
    merged = {
        key: value
        for key, value in (headers or {}).items()
        if key.lower() != TRACE_HEADER.lower()
    }
    merged[TRACE_HEADER] = trace_id
    return merged


def bind_trace_id(trace_id: str | None) -> None:
    """把 traceId 绑到当前上下文；传 None 清除。"""
    _TRACE_ID.set(trace_id)


def current_trace_id() -> str | None:
    """读取当前上下文的 traceId，未绑定时为 None。"""
    return _TRACE_ID.get()
