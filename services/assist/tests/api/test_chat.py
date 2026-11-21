"""对话主链路（任务 2.1/2.2/2.3/2.4/2.5 的 HTTP 面）。"""

import json

from assist.port.llm import LlmReply, LlmUnavailable
from assist.provider.mock_llm import MockLlm
from assist.provider.mock_profile import MockProfile
from assist.port.profile import MinorProfile
from assist.service.chat import BLOCKED_REPLY, DISCLAIMER

HEADERS = {"X-User-Id": "u-1001", "X-User-Role": "consumer", "X-User-Mfa": "false"}


def _client(ctx):
    from fastapi.testclient import TestClient
    from assist.main import create_app

    return TestClient(create_app(ctx), raise_server_exceptions=False)


def test_faq_hit_answers_without_calling_llm():
    from tests.api.conftest import build_ctx

    llm = MockLlm(reply=LlmReply(text="不该被调用", intent_type="CLARIFY"))
    client = _client(build_ctx(llm=llm))
    response = client.post("/assist/chat", json={"message": "怎么投诉一家店"}, headers=HEADERS)
    assert response.status_code == 200
    body = response.json()
    assert body["code"] == 0
    assert body["data"]["intentType"] == "FAQ"
    assert body["data"]["disclaimer"] == DISCLAIMER
    assert body["data"]["citations"][0]["source"]
    assert body["data"]["sessionId"].startswith("sess_")
    assert body["data"]["messageId"].startswith("msg_")
    assert llm.calls == 0, "FAQ 命中时不得调用 LLM"


def test_llm_path_returns_model_reply():
    from tests.api.conftest import build_ctx

    llm = MockLlm(reply=LlmReply(text="这是来自模型的回答。", intent_type="CLARIFY"))
    client = _client(build_ctx(llm=llm))
    response = client.post("/assist/chat", json={"message": "帮我随便讲讲"}, headers=HEADERS)
    assert response.status_code == 200
    body = response.json()
    assert body["data"]["reply"] == "这是来自模型的回答。"
    assert body["data"]["intentType"] == "CLARIFY"
    assert llm.calls == 1


def test_llm_unavailable_returns_4003_with_fallback():
    from tests.api.conftest import build_ctx

    client = _client(build_ctx(llm=MockLlm(raises=LlmUnavailable())))
    response = client.post("/assist/chat", json={"message": "帮我随便讲讲"}, headers=HEADERS)
    assert response.status_code == 502
    body = response.json()
    assert body["code"] == 4003
    assert body["data"]["fallback"] == "FAQ"
    assert "G-01" in body["data"]["humanEntry"]


def test_blocked_output_is_replaced():
    from tests.api.conftest import build_ctx

    from assist.core.content_safety import load_baseline_terms

    term = load_baseline_terms()[0]
    llm = MockLlm(reply=LlmReply(text=f"包含{term}的输出", intent_type="CLARIFY"))
    client = _client(build_ctx(llm=llm))
    response = client.post("/assist/chat", json={"message": "帮我随便讲讲"}, headers=HEADERS)
    assert response.status_code == 200
    assert response.json()["data"]["reply"] == BLOCKED_REPLY
    assert term not in response.json()["data"]["reply"]


def test_minor_account_is_strict():
    from tests.api.conftest import build_ctx

    from assist.core.content_safety import load_baseline_terms

    profile = MockProfile({"u-1001": MinorProfile(minor=True, age_band="<25")})
    llm = MockLlm(reply=LlmReply(text=load_baseline_terms()[0], intent_type="CLARIFY"))
    client = _client(build_ctx(llm=llm, profile=profile))
    response = client.post("/assist/chat", json={"message": "帮我随便讲讲"}, headers=HEADERS)
    assert response.json()["data"]["reply"] == BLOCKED_REPLY


def test_rate_limit_returns_429_2004():
    from tests.api.conftest import build_ctx

    client = _client(build_ctx(rate_limit_max=1))
    first = client.post("/assist/chat", json={"message": "怎么投诉一家店"}, headers=HEADERS)
    second = client.post("/assist/chat", json={"message": "怎么投诉一家店"}, headers=HEADERS)
    assert first.status_code == 200
    assert second.status_code == 429
    assert second.json()["code"] == 2004


def test_session_context_kept_across_turns():
    from tests.api.conftest import build_ctx

    client = _client(build_ctx())
    first = client.post("/assist/chat", json={"message": "怎么投诉一家店"}, headers=HEADERS).json()
    session_id = first["data"]["sessionId"]
    second = client.post(
        "/assist/chat", json={"message": "怎么实名认证", "sessionId": session_id}, headers=HEADERS
    ).json()
    assert second["data"]["sessionId"] == session_id


def test_sse_stream_emits_tokens_and_done():
    from tests.api.conftest import build_ctx

    client = _client(build_ctx(heartbeat_seconds=0.01))
    with client.stream(
        "POST", "/assist/chat", json={"message": "怎么投诉一家店", "stream": True}, headers=HEADERS
    ) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        events: list[str] = []
        done_payload = None
        for line in response.iter_lines():
            if line.startswith("event:"):
                events.append(line.split(":", 1)[1].strip())
            elif line.startswith("data:") and "done" in "".join(events[-1:]):
                done_payload = json.loads(line.split(":", 1)[1].strip())
                break
        assert events[0] == "token"
        assert "done" in events
        assert done_payload is not None and done_payload["disclaimer"] == DISCLAIMER


def test_sse_error_frame_when_llm_down():
    from tests.api.conftest import build_ctx

    client = _client(build_ctx(llm=MockLlm(raises=LlmUnavailable())))
    with client.stream(
        "POST", "/assist/chat", json={"message": "帮我随便讲讲", "stream": True}, headers=HEADERS
    ) as response:
        text = "".join(response.iter_text())
    assert "event: error" in text
    assert "4003" in text


def test_startup_faq_library_loads_configured_rules(ctx):
    """任务 9.2：组合根启动即装载配置族（6 条），而不是只认内置 3 条。"""
    assert len(ctx.faq.keys()) == 6
    assert "merchant_onboard_how" in ctx.faq.keys()


def test_configured_merchant_faq_hits_without_llm(ctx):
    """任务 9.2：配置族新增的商户入驻条目可被命中，且不触达 LLM。"""
    merchant = {"X-User-Id": "u-3001", "X-User-Role": "merchant", "X-User-Mfa": "false"}
    response = _client(ctx).post("/assist/chat", json={"message": "怎么入驻"}, headers=merchant)

    body = response.json()["data"]
    assert body["intentType"] == "FAQ"
    assert "商户入驻" in body["reply"]
    assert ctx.llm.calls == 0
