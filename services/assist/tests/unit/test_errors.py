"""业务异常：业务码、HTTP 状态与包络互转。"""

import pytest

from assist.core.errors import (
    ERROR_CODES,
    AssistError,
    DependencyUnavailable,
    Forbidden,
    InvalidArgument,
    NotFound,
    RateLimited,
    Unauthorized,
    UpstreamFailed,
)


@pytest.mark.parametrize(
    ("exc_type", "code", "http_status"),
    [
        (InvalidArgument, 1001, 400),
        (Unauthorized, 2001, 401),
        (Forbidden, 2002, 403),
        (RateLimited, 2004, 429),
        (NotFound, 3006, 404),
        (UpstreamFailed, 4003, 502),
        (DependencyUnavailable, 5002, 503),
    ],
)
def test_exception_codes_and_status(exc_type, code, http_status):
    exc = exc_type()
    assert exc.code == code
    assert exc.http_status == http_status
    body = exc.to_envelope("trace-1")
    assert body["code"] == code
    assert body["message"] == exc.message
    assert body["traceId"] == "trace-1"


def test_every_exception_code_is_registered():
    for exc_type in (
        InvalidArgument, Unauthorized, Forbidden, RateLimited, NotFound, UpstreamFailed, DependencyUnavailable
    ):
        assert exc_type.code in ERROR_CODES


def test_rate_limited_keeps_layer():
    exc = RateLimited(layer="gateway")
    assert exc.layer == "gateway"
    assert exc.code == 2004
    assert RateLimited().layer == "service"


def test_custom_message_overrides_default():
    assert AssistError("自定义").message == "自定义"
    assert UpstreamFailed().message.startswith("大模型服务失败")
