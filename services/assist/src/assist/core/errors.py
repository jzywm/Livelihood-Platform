"""平台统一业务码与异常基类。

分段依据 PDD §6.2；`2004` 与网关一致（429 + 2004），ASSIST 不另造限流业务码（主 spec「限流响应与治理指标口径」）。
"""

from __future__ import annotations

from typing import Any

from assist.core.envelope import fail

#: 本服务实现用到的业务码（是 _common/openapi.yaml ErrorCode 枚举的子集，由 scripts/check_error_codes.py 断言）
ERROR_CODES: dict[int, str] = {
    0: "成功",
    1001: "参数缺失",
    1003: "枚举/范围非法",
    5000: "内部错误",
    2001: "未登录或 Token 已失效",
    2002: "无权限访问该资源",
    2004: "请求过于频繁",
    3006: "对象不存在",
    4003: "大模型服务失败",
    5002: "依赖超时或不可用",
    5003: "网关暂不可用",
}


class AssistError(Exception):
    """业务异常基类：携带业务码、HTTP 状态与可回显的提示。"""

    code: int = 5000
    http_status: int = 500
    default_message: str = "内部错误"

    def __init__(self, message: str | None = None, *, data: Any = None) -> None:
        self.message = message or self.default_message
        self.data = data
        super().__init__(self.message)

    def to_envelope(self, trace_id: str | None = None) -> dict[str, Any]:
        return fail(self.code, self.message, trace_id, self.data)


class InvalidArgument(AssistError):
    code = 1001
    http_status = 400
    default_message = "参数缺失"


class OutOfRange(AssistError):
    code = 1003
    http_status = 400
    default_message = "枚举/范围非法"


class Unauthorized(AssistError):
    code = 2001
    http_status = 401
    default_message = "未登录或 Token 已失效"


class Forbidden(AssistError):
    code = 2002
    http_status = 403
    default_message = "无权限访问该资源"


class RateLimited(AssistError):
    """限流拒绝：429 + 2004；layer 标明是哪一层拒的（gateway / service）。"""

    code = 2004
    http_status = 429
    default_message = "请求过于频繁"

    def __init__(self, message: str | None = None, *, layer: str = "service", data: Any = None) -> None:
        self.layer = layer
        super().__init__(message, data=data)


class NotFound(AssistError):
    code = 3006
    http_status = 404
    default_message = "对象不存在"


class UpstreamFailed(AssistError):
    code = 4003
    http_status = 502
    default_message = "大模型服务失败，已为您转 FAQ 或人工入口"


class DependencyUnavailable(AssistError):
    code = 5002
    http_status = 503
    default_message = "依赖超时或不可用"
