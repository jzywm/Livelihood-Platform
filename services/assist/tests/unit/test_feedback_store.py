"""反馈存储单测（tasks.md 9.5）：内存语义 + 真实 Redis（`ASSIST_TEST_REDIS_URL` 启用）。

Redis 用例默认跳过；设置 `ASSIST_TEST_REDIS_URL='redis://127.0.0.1:6379/15'` 后对真实实例执行，
每个用例前后 `flushdb`（要求该库专供测试，禁止指向业务库）。

断言口径对齐 9.5 验收项：
- 写入后可读（登记 / 评价）；
- TTL 在 (2591900, 2592000]（30 天，即 FEEDBACK_TTL_SECONDS）；
- 两个 `FeedbackService` 共享同一 Redis 时「重启/换实例」仍可见（替换原来的进程内 dict/list）；
- 库中 `comment` 已脱敏、无手机号原文；
- 越权/不存在仍是 3006。
"""

from __future__ import annotations

import dataclasses
import json
import os

import pytest

from assist.core.desensitize import Desensitizer
from assist.core.errors import NotFound
from assist.core.feedback_store import (
    FEEDBACK_TTL_SECONDS,
    MESSAGE_KEY_PREFIX,
    RECORD_KEY_PREFIX,
    FeedbackRecord,
    MemoryFeedbackStore,
    RedisFeedbackStore,
)
from assist.service.feedback import FeedbackService

REDIS_URL = os.getenv("ASSIST_TEST_REDIS_URL", "")
PHONE = "13800138000"
ACCOUNT = "acc_1001"


def _record(
    message_id: str = "msg_1",
    submitted_at: str = "2026-11-10T06:42:10Z",
    comment: str | None = "很好用",
) -> FeedbackRecord:
    return FeedbackRecord(
        message_id=message_id,
        account_id=ACCOUNT,
        useful=True,
        comment=comment,
        submitted_at=submitted_at,
    )


def _ttl_is_thirty_days(ttl: int) -> bool:
    """留 100 秒余量吸收命令往返耗时，上界必须恰好是 30 天。"""

    return 2591900 < ttl <= 2592000


@pytest.fixture
def redis_client():
    """真实 Redis 客户端；未配置 `ASSIST_TEST_REDIS_URL` 时整条用例 skip。"""

    if not REDIS_URL:
        pytest.skip("需要真实 Redis：设置 ASSIST_TEST_REDIS_URL（如 redis://127.0.0.1:6379/15）")
    import redis

    client = redis.Redis.from_url(REDIS_URL, decode_responses=True)
    client.flushdb()
    try:
        yield client
    finally:
        client.flushdb()
        client.close()


# ---------------------------------------------------------------------------
# 内存实现：语义与 Redis 版一致（登记可查、评价按提交顺序累积、返回副本）
# ---------------------------------------------------------------------------


def test_ttl_constant_is_thirty_days() -> None:
    assert FEEDBACK_TTL_SECONDS == 30 * 86400 == 2592000


def test_memory_register_and_known() -> None:
    store = MemoryFeedbackStore()
    assert store.known("msg_a") is False

    store.register("msg_a", ACCOUNT)

    assert store.known("msg_a") is True
    assert store.known("msg_b") is False


def test_memory_register_overwrites_owner() -> None:
    """同一条消息重复登记以最后一次为准（重放/重试时不该留两条互相矛盾的归属）。"""

    store = MemoryFeedbackStore()
    store.register("msg_a", ACCOUNT)
    assert store.owner("msg_a") == ACCOUNT

    store.register("msg_a", "acc_9999")

    assert store.known("msg_a") is True
    assert store.owner("msg_a") == "acc_9999"


def test_memory_owner_is_none_for_unknown_message() -> None:
    assert MemoryFeedbackStore().owner("msg_unknown") is None


def test_memory_save_and_records_preserve_order() -> None:
    store = MemoryFeedbackStore()
    first, second = _record("msg_1", comment="第一条"), _record("msg_2", comment="第二条")

    store.save(first)
    store.save(second)

    assert store.records() == [first, second]


def test_memory_records_returns_a_copy() -> None:
    store = MemoryFeedbackStore()
    store.save(_record())

    snapshot = store.records()
    snapshot.clear()

    assert len(store.records()) == 1


# ---------------------------------------------------------------------------
# Redis 实现：真实实例（design G15：fb:msg:* / fb:record:*，30 天 TTL）
# ---------------------------------------------------------------------------


def test_redis_register_is_readable_and_carries_thirty_day_ttl(redis_client) -> None:
    store = RedisFeedbackStore(REDIS_URL)

    store.register("msg_live", ACCOUNT)

    key = f"{MESSAGE_KEY_PREFIX}msg_live"
    assert redis_client.get(key) == ACCOUNT
    assert store.known("msg_live") is True
    assert store.owner("msg_live") == ACCOUNT
    assert store.known("msg_missing") is False
    assert store.owner("msg_missing") is None
    assert _ttl_is_thirty_days(redis_client.ttl(key))
    # 未登记的键不存在，不能因为通配扫描而误判为「已登记」
    assert redis_client.exists(f"{MESSAGE_KEY_PREFIX}msg_missing") == 0


def test_redis_save_writes_dated_json_list_with_ttl(redis_client) -> None:
    store = RedisFeedbackStore(REDIS_URL)
    record = _record("msg_dated", submitted_at="2026-11-10T06:42:10Z")

    store.save(record)

    key = f"{RECORD_KEY_PREFIX}2026-11-10"
    assert redis_client.type(key) == "list"
    assert redis_client.llen(key) == 1
    payload = json.loads(redis_client.lindex(key, 0))
    assert payload == {
        "message_id": "msg_dated",
        "account_id": ACCOUNT,
        "useful": True,
        "comment": "很好用",
        "submitted_at": "2026-11-10T06:42:10Z",
    }
    assert _ttl_is_thirty_days(redis_client.ttl(key))
    assert store.records() == [record]


def test_redis_records_aggregate_days_in_stable_order(redis_client) -> None:
    store = RedisFeedbackStore(REDIS_URL)
    later = _record("msg_later", submitted_at="2026-11-11T00:00:01Z", comment="第二天")
    earlier = _record("msg_earlier", submitted_at="2026-11-10T23:59:59Z", comment="第一天")
    store.save(later)
    store.save(earlier)

    records = store.records()

    # 跨日按 key 名（日期）升序：先 11-10 的 earlier，再 11-11 的 later
    assert [record.message_id for record in records] == ["msg_earlier", "msg_later"]
    # 每个日期键各一条
    assert redis_client.llen(f"{RECORD_KEY_PREFIX}2026-11-10") == 1
    assert redis_client.llen(f"{RECORD_KEY_PREFIX}2026-11-11") == 1


def test_redis_records_only_scans_feedback_keys(redis_client) -> None:
    """只汇总 `fb:record:*`：会话键、消息登记键都不算评价。"""

    store = RedisFeedbackStore(REDIS_URL)
    store.register("msg_x", ACCOUNT)
    store.save(_record("msg_x"))
    redis_client.set("sess:probe", "not-a-record")
    redis_client.rpush(f"{RECORD_KEY_PREFIX}2026-11-12", "not-json")

    records = store.records()

    assert [record.message_id for record in records] == ["msg_x"]


def test_redis_shared_between_services_survives_restart_and_is_desensitized(redis_client) -> None:
    """9.5 核心验收：换一个 FeedbackService（模拟重启/换实例）仍可查，且库里没有原文。"""

    first = FeedbackService(Desensitizer(), store=RedisFeedbackStore(REDIS_URL))
    message_id = "msg_shared"
    first.register(message_id, ACCOUNT)
    first.submit(
        message_id=message_id,
        account_id=ACCOUNT,
        useful=True,
        comment=f"客服让我打{PHONE}，我叫张三",
    )

    restarted = FeedbackService(Desensitizer(), store=RedisFeedbackStore(REDIS_URL))

    assert restarted.known(message_id) is True
    records = restarted.records()
    assert len(records) == 1
    assert records[0].message_id == message_id
    assert "[手机号]" in (records[0].comment or "")
    assert PHONE not in (records[0].comment or "")
    assert PHONE not in repr(records[0])

    # 落库原文（JSON）里也没有手机号：脱敏发生在 save 之前
    for key in redis_client.scan_iter(match=f"{RECORD_KEY_PREFIX}*"):
        for raw in redis_client.lrange(key, 0, -1):
            assert PHONE not in raw


def test_redis_store_keeps_not_found_semantics(redis_client) -> None:
    """介质换成 Redis 后 3006 语义不变：不存在与他人消息同码。"""

    store = RedisFeedbackStore(REDIS_URL)
    store.register("msg_owned", ACCOUNT)
    service = FeedbackService(Desensitizer(), store=store)

    with pytest.raises(NotFound) as missing:
        service.submit(message_id="msg_unknown", account_id=ACCOUNT, useful=True)
    assert missing.value.code == 3006

    with pytest.raises(NotFound) as foreign:
        service.submit(message_id="msg_owned", account_id="acc_2002", useful=True, comment="越权")
    assert foreign.value.code == 3006
    assert service.records() == []


def test_redis_store_default_ttl_is_thirty_days() -> None:
    assert RedisFeedbackStore("redis://127.0.0.1:6379/15").ttl_seconds == FEEDBACK_TTL_SECONDS


def test_feedback_record_has_no_plaintext_field() -> None:
    """AC-C6：记录结构里没有 original/raw 这类原文通道。"""

    names = {field.name for field in dataclasses.fields(FeedbackRecord)}
    assert names == {"message_id", "account_id", "useful", "comment", "submitted_at"}
