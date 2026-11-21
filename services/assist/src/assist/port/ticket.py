"""TICKET 出向端口：人工兜底建单（er.md §7.8 人工入口 G-01）。

契约（tasks.md 5.1）：内部 Token + traceId + 超时/熔断/降级。**写操作不降级**：
LLM 不可用要转人工入口，此刻建单失败必须让调用方知道（上面还有 FAQ 兜底与提示文案），
吞掉 5002 会让"已转人工"变成一句空话——所以本端口把异常原样上抛，由编排层决定口径。

payload 原样透传：工单字段属 TICKET 的业务（subject/detail/优先级等），ASSIST 不做 schema 解释。

（待确认：TICKET 内部建单接口路径与请求体字段——文档只定义对外契约
（services/ticket/docs/openapi.yaml 的 /ticket/complaint 等），服务间内部接口未定义；路径注入。）
"""

from __future__ import annotations

from typing import Protocol

from assist.core.http import InternalHttpClient, unwrap_envelope
from assist.core.logging import get_logger, log_event

_logger = get_logger("assist.port.ticket")


class TicketPort(Protocol):
    """人工兜底建单端口。"""

    async def create_ticket(self, payload: dict) -> dict: ...


class HttpTicketPort:
    """经内部 HTTP 接口建单；`path` 由装配层给出（模块内无业务路径字面量）。"""

    def __init__(self, client: InternalHttpClient, path: str) -> None:
        self._client = client
        self._path = path

    async def create_ticket(self, payload: dict) -> dict:
        # 不 catch：写操作失败必须上抛（5002/4003 由编排层统一转兜底提示）
        response = await self._client.post_json(self._path, payload=payload)
        result = unwrap_envelope(response)
        log_event(_logger, "assist.port.ticket.created", ticketId=result.get("ticket_id"))
        return result
