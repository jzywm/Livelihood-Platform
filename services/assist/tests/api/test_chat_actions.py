"""任务 9.1：对话主链路按六类意图生成动作卡（design G12）。

验收口径：
- FAQ 命中：无动作卡，且 0 次 LLM；
- NAVIGATE：route/needConfirm 来自 `assist.route.whitelist`；
- RECOMMEND / CLARIFY：title-only（只有 type + title）；
- OPERATE：安全操作带 route；
- FALLBACK：无动作卡；
- 未映射 NAVIGATE：静默不产卡，对话仍成功；
- SSE：`stream=true` 时下发 `event: action` 帧。
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from assist.main import create_app
from assist.port.llm import LlmReply
from assist.provider.mock_llm import MockLlm
from tests.api.conftest import build_ctx

HEADERS = {"X-User-Id": "u-9001", "X-User-Role": "consumer", "X-User-Mfa": "false"}
REGULATOR_HEADERS = {"X-User-Id": "u-9002", "X-User-Role": "regulator", "X-User-Mfa": "false"}


def _client(ctx):
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def _chat(ctx, message: str) -> dict:
    response = _client(ctx).post("/assist/chat", json={"message": message}, headers=HEADERS)
    assert response.status_code == 200
    body = response.json()
    assert body["code"] == 0
    return body["data"]


def test_faq_hit_has_no_action_and_never_calls_llm():
    llm = MockLlm(reply=LlmReply(text="不该被调用", intent_type="NAVIGATE", intent_key="complaint"))
    data = _chat(build_ctx(llm=llm), "怎么投诉一家店")

    assert data["intentType"] == "FAQ"
    assert data["actions"] is None, "FAQ 命中不产动作卡"
    assert llm.calls == 0, "FAQ 命中仍必须 0 次 LLM"


def test_navigate_intent_returns_whitelist_route():
    llm = MockLlm(reply=LlmReply(text="已为您找到投诉入口。", intent_type="NAVIGATE", intent_key="complaint"))
    data = _chat(build_ctx(llm=llm), "带我去投诉")

    assert data["intentType"] == "NAVIGATE"
    assert isinstance(data["actions"], list) and len(data["actions"]) == 1
    action = data["actions"][0]
    assert action["type"] == "NAVIGATE"
    assert action["route"] == "/complain/create"
    assert action["needConfirm"] is True
    assert action["title"], "动作卡标题不得为空"
    assert "我要投诉" in action["title"]


@pytest.mark.parametrize(
    ("intent_type", "message"),
    [("RECOMMEND", "给我推荐一些食材"), ("CLARIFY", "随便说说")],
)
def test_recommend_and_clarify_are_title_only(intent_type: str, message: str):
    llm = MockLlm(reply=LlmReply(text="好的。", intent_type=intent_type))
    data = _chat(build_ctx(llm=llm), message)

    assert data["intentType"] == intent_type
    action = data["actions"][0]
    assert set(action) == {"type", "title"}, "title-only：不得夹带 route 等业务字段"
    assert action["type"] == intent_type
    assert action["title"]


def test_operate_intent_returns_route_for_safe_action():
    llm = MockLlm(reply=LlmReply(text="已为您准备投诉。", intent_type="OPERATE", intent_key="complaint"))
    data = _chat(build_ctx(llm=llm), "帮我一键投诉")

    assert data["intentType"] == "OPERATE"
    action = data["actions"][0]
    assert action["type"] == "OPERATE"
    assert action["route"] == "/complain/create", "auto_execute 的安全操作应带白名单 route"
    assert action["title"]


def test_fallback_has_no_action():
    llm = MockLlm(reply=LlmReply(text="我可以帮您转人工。", intent_type="FALLBACK"))
    data = _chat(build_ctx(llm=llm), "随便说说")

    assert data["intentType"] == "FALLBACK"
    assert data["actions"] is None


def test_unmapped_navigate_is_silent_and_chat_still_succeeds():
    llm = MockLlm(
        reply=LlmReply(text="暂时找不到入口。", intent_type="NAVIGATE", intent_key="no_such_intent")
    )
    data = _chat(build_ctx(llm=llm), "带我去一个不存在的地方")

    assert data["intentType"] == "NAVIGATE"
    assert data["actions"] is None, "未映射意图静默不产卡，不得让对话失败"
    assert data["reply"] == "暂时找不到入口。"


def test_cross_role_navigate_is_silent():
    llm = MockLlm(reply=LlmReply(text="暂无权限。", intent_type="NAVIGATE", intent_key="complaint"))
    response = _client(build_ctx(llm=llm)).post(
        "/assist/chat", json={"message": "带我去投诉"}, headers=REGULATOR_HEADERS
    )

    assert response.status_code == 200
    assert response.json()["code"] == 0
    assert response.json()["data"]["actions"] is None, "越权意图静默不产卡（对话不报 403）"


def test_sse_stream_emits_action_frame():
    llm = MockLlm(reply=LlmReply(text="已为您找到投诉入口。", intent_type="NAVIGATE", intent_key="complaint"))
    client = _client(build_ctx(llm=llm, heartbeat_seconds=0.01))

    with client.stream(
        "POST",
        "/assist/chat",
        json={"message": "带我去投诉", "stream": True},
        headers=HEADERS,
    ) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        text = "".join(response.iter_text())

    assert "event: action" in text
    assert "NAVIGATE" in text
    assert "/complain/create" in text
