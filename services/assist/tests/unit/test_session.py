"""core.session 单测：缺省新建、滑动 TTL、清空鉴权（er.md §6.1）。"""

from __future__ import annotations

import json

import pytest

from assist.core.errors import Forbidden, NotFound
from assist.core.session import (
    MAX_TURNS,
    SESSION_TTL_SECONDS,
    MemorySessionStore,
    RedisSessionStore,
    Session,
    build_session_store,
    new_session_id,
)


class FakeClock:
    """可推进的时钟替身：严禁 sleep 等真实时间。"""

    def __init__(self, start: float = 1_700_000_000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now

    def advance(self, seconds: float) -> None:
        self.now += seconds


class Settings:
    """settings 替身：只需要 build_session_store 读取的字段。"""

    def __init__(self, redis_url: str = "") -> None:
        self.redis_url = redis_url


def test_ttl_constant_is_thirty_minutes() -> None:
    assert SESSION_TTL_SECONDS == 1800


def test_new_session_id_uses_prefix_and_uuid() -> None:
    session_id = new_session_id()
    assert session_id.startswith("sess_")
    assert len(session_id) == len("sess_") + 32
    int(session_id.removeprefix("sess_"), 16)
    assert new_session_id() != session_id


async def test_get_or_create_makes_new_session_when_id_missing() -> None:
    store = MemorySessionStore(clock=FakeClock())
    session = await store.get_or_create(None, "acc_1001", "consumer")

    assert isinstance(session, Session)
    assert session.session_id.startswith("sess_")
    assert session.account_id == "acc_1001"
    assert session.role == "consumer"
    assert session.history == []
    assert session.last_active_at == FakeClock().now


async def test_get_or_create_reuses_same_session() -> None:
    store = MemorySessionStore(clock=FakeClock())
    created = await store.get_or_create(None, "acc_1001", "consumer")
    await store.append(created.session_id, "脱敏后的首轮问句")

    reused = await store.get_or_create(created.session_id, "acc_1001", "consumer")

    assert reused.session_id == created.session_id
    assert reused.history == ["脱敏后的首轮问句"]


async def test_get_or_create_rejects_foreign_account() -> None:
    store = MemorySessionStore(clock=FakeClock())
    created = await store.get_or_create(None, "acc_1001", "consumer")

    with pytest.raises(Forbidden) as excinfo:
        await store.get_or_create(created.session_id, "acc_2002", "consumer")

    assert excinfo.value.code == 2002


async def test_append_grows_history_and_renews_expiry() -> None:
    clock = FakeClock()
    store = MemorySessionStore(clock=clock)
    session = await store.get_or_create(None, "acc_1001", "merchant")
    created_at = session.last_active_at

    clock.advance(60)
    await store.append(session.session_id, "脱敏后的回答")

    touched = await store.get(session.session_id)
    assert touched is not None
    assert touched.history == ["脱敏后的回答"]
    assert touched.last_active_at == created_at + 60

    clock.advance(SESSION_TTL_SECONDS - 1)
    assert await store.get(session.session_id) is not None


async def test_expired_session_returns_none() -> None:
    clock = FakeClock()
    store = MemorySessionStore(clock=clock)
    session = await store.get_or_create(None, "acc_1001", "consumer")

    clock.advance(SESSION_TTL_SECONDS + 1)

    assert await store.get(session.session_id) is None


async def test_get_renews_sliding_ttl() -> None:
    clock = FakeClock()
    store = MemorySessionStore(clock=clock)
    session = await store.get_or_create(None, "acc_1001", "supplier")

    for _ in range(3):
        clock.advance(SESSION_TTL_SECONDS - 1)
        assert await store.get(session.session_id) is not None


async def test_append_unknown_session_raises_not_found() -> None:
    store = MemorySessionStore(clock=FakeClock())

    with pytest.raises(NotFound) as excinfo:
        await store.append("sess_missing", "脱敏文本")

    assert excinfo.value.code == 3006


async def test_clear_by_owner_empties_session() -> None:
    store = MemorySessionStore(clock=FakeClock())
    session = await store.get_or_create(None, "acc_1001", "regulator")
    await store.append(session.session_id, "脱敏文本")

    assert await store.clear(session.session_id, "acc_1001") is True
    assert await store.get(session.session_id) is None


async def test_clear_by_other_account_forbidden() -> None:
    store = MemorySessionStore(clock=FakeClock())
    session = await store.get_or_create(None, "acc_1001", "consumer")

    with pytest.raises(Forbidden) as excinfo:
        await store.clear(session.session_id, "acc_2002")

    assert excinfo.value.code == 2002
    assert await store.get(session.session_id) is not None


async def test_clear_unknown_session_not_found() -> None:
    store = MemorySessionStore(clock=FakeClock())

    with pytest.raises(NotFound) as excinfo:
        await store.clear("sess_missing", "acc_1001")

    assert excinfo.value.code == 3006


def test_build_session_store_falls_back_to_memory() -> None:
    store = build_session_store(Settings(redis_url=""))
    assert isinstance(store, MemorySessionStore)


def test_build_session_store_uses_redis_when_configured() -> None:
    store = build_session_store(Settings(redis_url="redis://127.0.0.1:6380/0"))
    assert isinstance(store, RedisSessionStore)


# ----------------------------------------------------------------------
# 任务 9.7：多轮 turns / lastAction（只追加用例，不改既有断言）
# ----------------------------------------------------------------------


async def test_append_turn_keeps_user_history_and_both_roles() -> None:
    store = MemorySessionStore(clock=FakeClock())
    session = await store.get_or_create(None, "acc_1001", "consumer")

    await store.append_turn(session.session_id, "user", "用户问句")
    await store.append_turn(session.session_id, "assistant", "助手回答")

    touched = await store.get(session.session_id)
    assert touched is not None
    assert touched.history == ["用户问句"], "history 仍只保留脱敏后的 user 文本"
    assert touched.turns == [
        {"role": "user", "content": "用户问句"},
        {"role": "assistant", "content": "助手回答"},
    ]


async def test_append_turn_trims_turns_to_last_twenty() -> None:
    store = MemorySessionStore(clock=FakeClock())
    session = await store.get_or_create(None, "acc_1001", "consumer")

    total = MAX_TURNS + 5
    for index in range(total):
        await store.append_turn(session.session_id, "user", f"问句{index}")

    touched = await store.get(session.session_id)
    assert touched is not None
    assert len(touched.turns) == MAX_TURNS
    assert touched.turns[0]["content"] == f"问句{total - MAX_TURNS}"
    assert touched.turns[-1]["content"] == f"问句{total - 1}"
    assert len(touched.history) == total, "history 不做截断，保持旧语义"


async def test_set_last_action_writes_and_renews_ttl() -> None:
    clock = FakeClock()
    store = MemorySessionStore(clock=clock)
    session = await store.get_or_create(None, "acc_1001", "consumer")
    created_at = session.last_active_at

    clock.advance(60)
    action = {"type": "NAVIGATE", "intent": "complaint", "route": "/complain/create"}
    assert await store.set_last_action(session.session_id, action) is True

    touched = await store.get(session.session_id)
    assert touched is not None
    assert touched.last_action == action
    assert touched.last_active_at == created_at + 60

    clock.advance(SESSION_TTL_SECONDS - 1)
    assert await store.get(session.session_id) is not None, "写入 lastAction 应续期 30 分钟"


async def test_set_last_action_unknown_session_returns_false() -> None:
    store = MemorySessionStore(clock=FakeClock())
    assert await store.set_last_action("sess_missing", {"type": "NAVIGATE"}) is False


async def test_last_action_cleared_after_ttl_expiry() -> None:
    clock = FakeClock()
    store = MemorySessionStore(clock=clock)
    session = await store.get_or_create(None, "acc_1001", "consumer")
    await store.set_last_action(session.session_id, {"type": "RECOMMEND", "itemId": "i-1"})

    clock.advance(SESSION_TTL_SECONDS + 1)
    assert await store.get(session.session_id) is None

    recreated = await store.get_or_create(session.session_id, "acc_1001", "consumer")
    assert recreated.turns == []
    assert recreated.last_action is None, "超时后不得带入任何跨会话记忆"


class FakeRedis:
    """只实现会话存储用到的 Hash 命令，用于断言 Redis 字段口径。"""

    def __init__(self) -> None:
        self.hashes: dict[str, dict] = {}
        self.ttls: dict[str, int] = {}

    async def hset(self, key: str, mapping: dict) -> None:
        self.hashes.setdefault(key, {}).update(mapping)

    async def expire(self, key: str, ttl: int) -> None:
        self.ttls[key] = ttl

    async def hgetall(self, key: str) -> dict:
        return dict(self.hashes.get(key, {}))

    async def delete(self, key: str) -> None:
        self.hashes.pop(key, None)

    async def eval(self, script: str, numkeys: int, key: str, *args) -> int:
        assert numkeys == 1
        if key not in self.hashes:
            return 0
        self.hashes[key]["last_action"] = args[0]
        self.hashes[key]["last_active_at"] = args[1]
        self.ttls[key] = int(args[2])
        return 1


async def test_redis_store_persists_turns_and_last_action_fields() -> None:
    store = RedisSessionStore("redis://127.0.0.1:6380/0", clock=FakeClock())
    fake = FakeRedis()
    store._client = fake  # noqa: SLF001 - 单测替身，不连真实 Redis
    session = await store.get_or_create(None, "acc_1001", "consumer")

    await store.append_turn(session.session_id, "user", "用户问句")
    await store.append_turn(session.session_id, "assistant", "助手回答")
    action = {"type": "RECOMMEND", "itemId": "i-1", "name": "食材"}
    assert await store.set_last_action(session.session_id, action) is True

    key = f"sess:{session.session_id}"
    raw = fake.hashes[key]
    assert [item["role"] for item in json.loads(raw["turns"])] == ["user", "assistant"]
    assert json.loads(raw["last_action"]) == action
    assert fake.ttls[key] == SESSION_TTL_SECONDS, "每次写入都要重置 TTL"

    loaded = await store.get(session.session_id)
    assert loaded is not None
    assert loaded.history == ["用户问句"]
    assert loaded.turns == [
        {"role": "user", "content": "用户问句"},
        {"role": "assistant", "content": "助手回答"},
    ]
    assert loaded.last_action == action


async def test_redis_set_last_action_unknown_session_returns_false() -> None:
    store = RedisSessionStore("redis://127.0.0.1:6380/0", clock=FakeClock())
    store._client = FakeRedis()  # noqa: SLF001

    assert await store.set_last_action("sess_missing", {"type": "NAVIGATE"}) is False
