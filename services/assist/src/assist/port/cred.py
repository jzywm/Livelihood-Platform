"""CRED 出向端口：信用分 / 放心供应商标识只读引用（er.md §7.8）。

契约（tasks.md 5.1）：内部 Token + traceId + 超时/熔断/降级。关键字段取用：
`credit_score`（信用分）与 `trusted`（放心供商标识）——两者都是**展示与排序的输入**，
缺失时返回 None 由排序层按"无信用信息"处理，而不是伪造 0 分（0 分会把商品排到最末）。

降级：依赖不可用/上游拒绝 → 关键字段 None，不抛异常（推荐链路不因信用分缺失而失败）。

（待确认：CRED 内部接口路径与字段名——文档只定义了对外契约
（services/cred/docs/openapi.yaml 的 /cred/scores/{subjectId} 等），服务间内部接口未定义；
故路径由构造函数注入，字段名按 design G4 候选字段 `credit_score`/`trusted` 取用。）
"""

from __future__ import annotations

from typing import Protocol

from assist.core.errors import AssistError
from assist.core.http import (
    InternalHttpClient,
    coerce_bool,
    coerce_number,
    resolve_path,
    unwrap_envelope,
)
from assist.core.logging import get_logger, log_event

_logger = get_logger("assist.port.cred")

#: 关键字段名（设计 G4 候选字段口径）；缺字段即为 None，不猜测别的命名
CREDIT_SCORE_FIELD = "credit_score"
TRUSTED_FIELD = "trusted"


class CreditPort(Protocol):
    """信用要素只读引用端口。"""

    async def credit(self, merchant_id: str) -> dict: ...


class HttpCreditPort:
    """经内部 HTTP 接口取信用要素；`path` 由装配层给出（支持 `{merchant_id}` 模板）。"""

    def __init__(self, client: InternalHttpClient, path: str) -> None:
        self._client = client
        self._path = path

    async def credit(self, merchant_id: str) -> dict:
        path, params = resolve_path(self._path, merchant_id=merchant_id)
        try:
            payload = await self._client.get_json(path, params=params or None)
        except AssistError as exc:
            log_event(
                _logger,
                "assist.port.cred.degraded",
                level="WARNING",
                path=path,
                code=getattr(exc, "code", None),
            )
            return self._normalized({})
        return self._normalized(unwrap_envelope(payload))

    @staticmethod
    def _normalized(data: dict) -> dict:
        """透传原文 + 补两个归一后的关键字段（松散 JSON 容错，见 core.http.coerce_*）。"""

        result = dict(data)
        result[CREDIT_SCORE_FIELD] = coerce_number(data.get(CREDIT_SCORE_FIELD))
        result[TRUSTED_FIELD] = coerce_bool(data.get(TRUSTED_FIELD))
        return result
