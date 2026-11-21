"""TRACE 出向端口：批次溯源完整度只读引用（er.md §7.8；recommend 的 30% 因子来源）。

契约（tasks.md 5.1）：内部 Token + traceId + 超时/熔断/降级。关键字段取用：
`trace_complete`（溯源是否四环节完整）——排序层的 30% 因子直接吃这个字段，
缺失时返回 None（按"溯源未核实"处理，而不是假装完整）。

降级：依赖不可用/上游拒绝 → 关键字段 None，不抛异常。

（待确认：TRACE 内部接口路径与字段名——文档只定义对外契约
（services/trace/docs/openapi.yaml 的 /trace/batches 等），服务间内部接口未定义；路径注入。）
"""

from __future__ import annotations

from typing import Protocol

from assist.core.errors import AssistError
from assist.core.http import InternalHttpClient, coerce_bool, resolve_path, unwrap_envelope
from assist.core.logging import get_logger, log_event

_logger = get_logger("assist.port.trace_data")

#: 关键字段名（排序 30% 因子口径）；缺字段即为 None
TRACE_COMPLETE_FIELD = "trace_complete"


class TracePort(Protocol):
    """溯源完整度只读引用端口。"""

    async def trace(self, batch_id: str) -> dict: ...


class HttpTracePort:
    """经内部 HTTP 接口取批次溯源信息；`path` 由装配层给出（支持 `{batch_id}` 模板）。"""

    def __init__(self, client: InternalHttpClient, path: str) -> None:
        self._client = client
        self._path = path

    async def trace(self, batch_id: str) -> dict:
        path, params = resolve_path(self._path, batch_id=batch_id)
        try:
            payload = await self._client.get_json(path, params=params or None)
        except AssistError as exc:
            log_event(
                _logger,
                "assist.port.trace.degraded",
                level="WARNING",
                path=path,
                code=getattr(exc, "code", None),
            )
            return self._normalized({})
        return self._normalized(unwrap_envelope(payload))

    @staticmethod
    def _normalized(data: dict) -> dict:
        result = dict(data)
        result[TRACE_COMPLETE_FIELD] = coerce_bool(data.get(TRACE_COMPLETE_FIELD))
        return result
