"""跨实例会话索引真实联调（任务 10.5）。

默认跳过；`ASSIST_TEST_REDIS_URL` 指向真实 Redis。两个 `RedisSessionStore` +
`RedisSessionIndex` 模拟两个副本：A 建会话，B 只凭账号索引就能清空。
"""

from __future__ import annotations

import os

import pytest
import redis

from assist.core.session import RedisSessionIndex, RedisSessionStore

URL = os.getenv("ASSIST_TEST_REDIS_URL", "")

pytestmark = pytest.mark.skipif(
    not URL,
    reason="需要真实 Redis：设置 ASSIST_TEST_REDIS_URL=redis://127.0.0.1:6379/13",
)


@pytest.fixture(autouse=True)
def _clean_db():
    client = redis.Redis.from_url(URL, decode_responses=True)
    client.flushdb()
    yield
    client.flushdb()


async def test_second_instance_can_clear_session_by_account_index() -> None:
    store_a = RedisSessionStore(URL)
    index_a = RedisSessionIndex(URL)
    session = await store_a.get_or_create(None, "acc-1001", "consumer")
    await store_a.append_turn(session.session_id, "user", "怎么投诉")
    await index_a.set("acc-1001", session.session_id)

    store_b = RedisSessionStore(URL)
    index_b = RedisSessionIndex(URL)
    located = await index_b.get("acc-1001")

    assert located == session.session_id, "B 实例必须能按账号找到 A 实例的会话"
    await store_b.clear(located, "acc-1001")
    await index_b.clear("acc-1001")

    assert await store_a.get(session.session_id) is None
    assert await index_a.get("acc-1001") is None


async def test_index_ttl_is_thirty_minutes() -> None:
    index = RedisSessionIndex(URL)
    await index.set("acc-2002", "sess_probe")

    ttl = redis.Redis.from_url(URL).ttl("sess:account:acc-2002")
    assert 1700 < ttl <= 1800, f"索引 TTL 应与会话一致（1800s），实际 {ttl}"
