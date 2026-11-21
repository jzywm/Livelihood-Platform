"""任务 9.7：多轮上下文与「这个 / 就它」指代（B-04）。

验收口径：
- 同一会话两轮，assistant 轮次进入下一轮 LLM 消息；
- navigate / recommend 成功后写入会话 lastAction；
- 推荐后说「就这个」，system 消息带上轮 itemId；
- 无候选不覆盖 lastAction；无指代词不注入 lastAction。
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from assist.main import create_app
from assist.port.llm import LlmReply
from assist.provider.mock_llm import MockLlm
from assist.service.chat import build_llm_messages
from tests.api.conftest import build_ctx

HEADERS = {"X-User-Id": "u-9101", "X-User-Role": "consumer", "X-User-Mfa": "false"}


def _client(ctx):
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def _start_session(client) -> str:
    body = client.post("/assist/chat", json={"message": "随便说说"}, headers=HEADERS).json()
    assert body["code"] == 0
    return body["data"]["sessionId"]


def test_build_llm_messages_accepts_legacy_str_history():
    messages = build_llm_messages(["上一轮问题"], "本轮问题")

    assert messages[0]["role"] == "system"
    assert messages[1] == {"role": "user", "content": "上一轮问题"}
    assert messages[-1] == {"role": "user", "content": "本轮问题"}


def test_build_llm_messages_puts_last_action_into_system_message():
    messages = build_llm_messages(
        [{"role": "assistant", "content": "已为您找到推荐"}],
        "就这个",
        {"type": "RECOMMEND", "itemId": "i-1001"},
    )

    assert "用户上一轮操作对象" in messages[0]["content"]
    assert "i-1001" in messages[0]["content"]
    assert messages[1] == {"role": "assistant", "content": "已为您找到推荐"}


def test_second_turn_llm_messages_include_assistant_history():
    llm = MockLlm(reply=LlmReply(text="第一轮回答", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm)
    client = _client(ctx)

    first = client.post("/assist/chat", json={"message": "随便说说"}, headers=HEADERS).json()
    session_id = first["data"]["sessionId"]
    second = client.post(
        "/assist/chat",
        json={"message": "再说说", "sessionId": session_id},
        headers=HEADERS,
    )
    assert second.status_code == 200

    messages = llm.last_messages
    assert messages is not None
    assert {"role": "user", "content": "随便说说"} in messages
    assert {"role": "assistant", "content": "第一轮回答"} in messages, "assistant 轮次必须进入下一轮上下文"
    assert messages[-1] == {"role": "user", "content": "再说说"}


async def test_chat_persists_user_and_assistant_turns():
    llm = MockLlm(reply=LlmReply(text="第一轮回答", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm)
    client = _client(ctx)

    session_id = _start_session(client)
    session = await ctx.sessions.get(session_id)
    assert session is not None
    assert session.turns == [
        {"role": "user", "content": "随便说说"},
        {"role": "assistant", "content": "第一轮回答"},
    ]


async def test_navigate_success_records_last_action():
    ctx = build_ctx()
    client = _client(ctx)
    session_id = _start_session(client)

    body = client.post("/assist/navigate", json={"intent": "complaint"}, headers=HEADERS).json()
    assert body["code"] == 0

    session = await ctx.sessions.get(session_id)
    assert session is not None
    assert session.last_action == {
        "type": "NAVIGATE",
        "intent": "complaint",
        "route": "/complain/create",
        "title": "我要投诉",
    }


async def test_reference_after_recommend_injects_item_id():
    llm = MockLlm(reply=LlmReply(text="好的。", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm)
    client = _client(ctx)
    session_id = _start_session(client)

    recommended = client.post("/assist/recommend", json={"category": "食材"}, headers=HEADERS).json()
    assert recommended["code"] == 0
    first = recommended["data"]["candidates"][0]
    item_id = first["itemId"]

    response = client.post(
        "/assist/chat",
        json={"message": "就这个", "sessionId": session_id},
        headers=HEADERS,
    )
    assert response.status_code == 200
    assert response.json()["code"] == 0

    system = llm.last_messages[0]
    assert system["role"] == "system"
    assert "用户上一轮操作对象" in system["content"]
    assert item_id in system["content"], "「就这个」应能指向上一轮推荐的第一名商品"

    session = await ctx.sessions.get(session_id)
    assert session is not None
    assert session.last_action == {
        "type": "RECOMMEND",
        "itemId": item_id,
        "name": first["name"],
    }


async def test_second_turn_without_reference_does_not_inject_last_action():
    llm = MockLlm(reply=LlmReply(text="好的。", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm)
    client = _client(ctx)
    session_id = _start_session(client)
    client.post("/assist/recommend", json={"category": "食材"}, headers=HEADERS)

    client.post(
        "/assist/chat",
        json={"message": "再推荐点别的", "sessionId": session_id},
        headers=HEADERS,
    )

    assert "用户上一轮操作对象" not in llm.last_messages[0]["content"]


async def test_recommend_without_candidates_does_not_overwrite_last_action():
    llm = MockLlm(reply=LlmReply(text="好的。", intent_type="CLARIFY"))
    ctx = build_ctx(llm=llm)
    client = _client(ctx)
    session_id = _start_session(client)

    first = client.post("/assist/recommend", json={"category": "食材"}, headers=HEADERS).json()
    item_id = first["data"]["candidates"][0]["itemId"]
    empty = client.post("/assist/recommend", json={"category": "酒类"}, headers=HEADERS).json()
    assert empty["data"]["candidates"] == []

    session = await ctx.sessions.get(session_id)
    assert session is not None
    assert session.last_action is not None
    assert session.last_action["type"] == "RECOMMEND"
    assert session.last_action["itemId"] == item_id, "无候选时不得把 lastAction 清空/改写"
