"""ACC 出向端口：账户/实名只读引用（er.md §7.8「只读引用，不复制权威数据」）。

契约（tasks.md 5.1）：内部 Token + traceId + 超时/熔断/降级；**内部调用不直连数据库**。
本端口的职责边界只有两件事：

1. 把 account_id 交给 HTTP 客户端（路径由构造函数传入，模块内无业务路径字面量）；
2. 取出 Envelope 的 data 返回，**不解释业务字段**——ACC 的字段语义归 ACC，ASSIST 只透传。

降级：依赖不可用（5002）或上游拒绝（4003）时返回空字典，不把异常抛给编排层——账户/实名
只是推荐的增强信息，缺它也应继续走 FAQ/规则链路（er.md §7.8「不复制权威数据」）。

（待确认：ACC 内部接口路径与字段名——仓库文档只给出对外契约（services/acc/docs/openapi.yaml），
未定义服务间内部接口，故路径由装配层通过构造函数注入。）
"""

from __future__ import annotations

from typing import Protocol

from assist.core.errors import AssistError
from assist.core.http import InternalHttpClient, resolve_path, unwrap_envelope
from assist.core.logging import get_logger, log_event

_logger = get_logger("assist.port.acc")


class AccPort(Protocol):
    """账户只读引用端口（M2 接真实实现时只加实现，不改契约）。"""

    async def account(self, account_id: str) -> dict: ...


class HttpAccPort:
    """经内部 HTTP 接口取账户信息。

    `path` 由装配层给出：含 `{account_id}` 占位符时替换进路径，否则 account_id 作为查询参数。
    """

    def __init__(self, client: InternalHttpClient, path: str) -> None:
        self._client = client
        self._path = path

    async def account(self, account_id: str) -> dict:
        path, params = resolve_path(self._path, account_id=account_id)
        try:
            payload = await self._client.get_json(path, params=params or None)
        except AssistError as exc:
            log_event(
                _logger,
                "assist.port.acc.degraded",
                level="WARNING",
                path=path,
                code=getattr(exc, "code", None),
            )
            return {}
        return unwrap_envelope(payload)
