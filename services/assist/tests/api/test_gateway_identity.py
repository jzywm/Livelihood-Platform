"""任务 5.3 的**服务侧**可验证部分：身份头信任、越权、改写口径、限流业务码。

真实网关联调（RewritePath / AI 档限流 / 客户伪造身份头剥离）属 GATEWAY 侧实现，
本机无运行中的网关，故这里只固化服务侧契约：身份只来自 X-User-*、越权仍 2002、
服务只暴露 /assist/*（/api/v1/assist/* 由网关改写）、限流响应体 code=2004。
"""

from fastapi.testclient import TestClient

from assist.core.ratelimit import FixedWindowLimiter, RateLimiter
from assist.main import create_app

from tests.api.conftest import build_ctx

CONSUMER = {"X-User-Id": "u-5001", "X-User-Role": "consumer", "X-User-Mfa": "false"}
# 网关按 ACC 令牌**原样**透传的大写角色（六方枚举大写，P-57）
CONSUMER_UPPER = {"X-User-Id": "u-5001", "X-User-Role": "CONSUMER", "X-User-Mfa": "false"}
REGULATOR = {"X-User-Id": "u-5002", "X-User-Role": "regulator", "X-User-Mfa": "false"}


def _client(ctx):
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def test_identity_headers_from_gateway_are_parsed():
    client = _client(build_ctx())
    body = client.get("/assist/quick-actions", headers=CONSUMER).json()
    intents = {card["intent"] for card in body["data"]["actions"]}
    assert "complaint" in intents, "consumer 角色被正确解析"


def test_uppercase_role_from_gateway_is_normalized():
    """P-57：网关原样转发 ACC 的大写角色，服务入口归一后不再 403 + 2002。"""

    client = _client(build_ctx())
    quick_actions = client.get("/assist/quick-actions", headers=CONSUMER_UPPER)
    assert quick_actions.status_code == 200, quick_actions.text
    assert quick_actions.json()["code"] == 0

    chat = client.post("/assist/chat", json={"message": "怎么投诉"}, headers=CONSUMER_UPPER)
    assert chat.status_code == 200, chat.text
    assert chat.json()["code"] == 0


def test_missing_identity_header_is_2001():
    client = _client(build_ctx())
    response = client.post("/assist/chat", json={"message": "怎么投诉"})
    assert response.status_code == 401
    assert response.json()["code"] == 2001


def test_identity_is_not_taken_from_cookie():
    client = _client(build_ctx())
    response = client.post(
        "/assist/chat",
        json={"message": "怎么投诉"},
        cookies={"X-User-Id": "u-5001", "X-User-Role": "consumer"},
    )
    assert response.status_code == 401 and response.json()["code"] == 2001, "身份只认网关透传头"


def test_cross_role_still_2002_behind_gateway():
    client = _client(build_ctx())
    response = client.post("/assist/navigate", json={"intent": "complaint"}, headers=REGULATOR)
    assert response.status_code == 403 and response.json()["code"] == 2002


def test_service_only_serves_rewritten_prefix():
    client = _client(build_ctx())
    assert client.post("/api/v1/assist/chat", json={"message": "怎么投诉"}, headers=CONSUMER).status_code == 404
    assert client.post("/assist/chat", json={"message": "怎么投诉"}, headers=CONSUMER).status_code == 200


def test_rate_limited_recommend_returns_2004():
    ctx = build_ctx(recommend_rate_limit_max=1)
    # 测试注入固定时钟：两次请求必须落在同一 60 秒窗口，避免偶发跨窗口导致首请求被放行的抖动；
    # 不改变生产限流实现与语义。
    ctx.recommend_limiter = RateLimiter(FixedWindowLimiter(1, 60, clock=lambda: 0.0))
    client = _client(ctx)
    first = client.post("/assist/recommend", json={"category": "食材"}, headers=CONSUMER)
    assert first.status_code == 200
    second = client.post("/assist/recommend", json={"category": "食材"}, headers=CONSUMER)
    assert second.status_code == 429
    assert second.json()["code"] == 2004
