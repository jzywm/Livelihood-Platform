"""反馈与消息登记的存储介质（tasks.md 9.5 / design.md G15 / er.md §5.6 / AC-C6）。

消息登记（`fb:msg:{messageId}` → accountId）与评价（`fb:record:{YYYY-MM-DD}` 列表）落 Redis，
**TTL 30 天**；`comment` 进入本模块时已由 service 层脱敏，库中不含原文。进程内实现只保留给
单测与单机开发（design G15：「进程内实现仅给单测」）。

## 为什么 message 与 record 都各自带 TTL

`comment` 虽是脱敏后文本，仍属用户留痕：er.md §5.6「对话日志 ≤30 天脱敏留存」同样约束评价记录。
两个键族各自 `expire`，到期由 Redis 自然淘汰，不需要额外清理 JOB，也不会出现「登记过期了、
评价还留着」的口径漂移。

## 为什么评价按日分键

`fb:record:{date}` 是列表：按日分键让「某日评价」可以整键过期、整键读取，单个 key 不会随 30 天
累积无限增长。`records()` 按 key 名（即日期）升序汇总，同日内保持提交顺序——顺序稳定即可，
调用方不依赖跨日的精确时刻排序。

## 为什么 FeedbackRecord 定义在 core

存储契约的返回类型就是记录本身；若把它留在 service 层，core 就要反向 import service，破坏
「api → service → port → core」的分层（`.importlinter` 与 `tests/structural/test_layering.py`）。
service 层再导出同一个类，所以 `FeedbackRecord` 的字段与 `records()` 的返回口径不变。
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from typing import Any, Protocol

#: 反馈留痕 TTL：30 天（30 × 86400 秒，与 er.md §5.6 的留痕清理口径一致）
FEEDBACK_TTL_SECONDS = 30 * 86400

#: 键族前缀（design G15）：消息登记 / 评价记录
MESSAGE_KEY_PREFIX = "fb:msg:"
RECORD_KEY_PREFIX = "fb:record:"


@dataclass(frozen=True)
class FeedbackRecord:
    """一条评价：`message_id` 为凭据，`comment` 只存脱敏后文本（无原文字段）。"""

    message_id: str
    account_id: str
    useful: bool
    comment: str | None
    submitted_at: str


class FeedbackStore(Protocol):
    """反馈存储契约：内存实现与 Redis 实现共用（方法全部同步，与 service 的同步签名对齐）。

    `owner()` 是 `known()` 之外的**归属**查询：`known` 只能回答「在不在」，而 submit 的
    归属校验要回答「是不是你的」。两者合起来才能让「不存在」与「他人消息」同码 3006
    （不泄漏消息是否存在）。不把两者合成 `known(message_id, account_id=None)`，是为了让
    存在性判断（10.4 的幂等/抽检也需要）保持单一语义。
    """

    def register(self, message_id: str, account_id: str) -> None: ...

    def known(self, message_id: str) -> bool: ...

    def owner(self, message_id: str) -> str | None: ...

    def save(self, record: FeedbackRecord) -> None: ...

    def records(self) -> list[FeedbackRecord]: ...


class MemoryFeedbackStore:
    """进程内实现：单测与单机开发用，语义与 Redis 版一致（登记可查、评价按提交顺序累积）。

    内存实现**没有 TTL**——进程退出即全部丢失，这正是它不能上生产的原因（design G15：
    多副本下进程内登记会让「消息存在性」随实例漂移）。
    """

    def __init__(self) -> None:
        self._messages: dict[str, str] = {}
        self._records: list[FeedbackRecord] = []

    def register(self, message_id: str, account_id: str) -> None:
        self._messages[message_id] = account_id

    def known(self, message_id: str) -> bool:
        return message_id in self._messages

    def owner(self, message_id: str) -> str | None:
        return self._messages.get(message_id)

    def save(self, record: FeedbackRecord) -> None:
        self._records.append(record)

    def records(self) -> list[FeedbackRecord]:
        """返回副本：调用方改返回值不能改到存储本身。"""

        return list(self._records)


class RedisFeedbackStore:
    """Redis 实现：消息登记为单值键，评价为按日列表键，均 30 天 TTL。

    用同步 `redis.Redis`（不是 `redis.asyncio`）：`FeedbackService.register/known/submit/records`
    都是同步签名，API 侧直接调用；换成异步客户端会逼着整条链路改成 async。
    """

    def __init__(self, url: str, ttl_seconds: int = FEEDBACK_TTL_SECONDS) -> None:
        self.url = url
        self.ttl_seconds = int(ttl_seconds or FEEDBACK_TTL_SECONDS)
        self._client: Any | None = None

    @staticmethod
    def message_key(message_id: str) -> str:
        return f"{MESSAGE_KEY_PREFIX}{message_id}"

    @staticmethod
    def record_key(day: str) -> str:
        return f"{RECORD_KEY_PREFIX}{day}"

    def _redis(self) -> Any:
        """懒建客户端：模块导入不触网，测试也只在真正用到 Redis 时才连接。"""

        if self._client is None:
            from redis import Redis

            self._client = Redis.from_url(self.url, decode_responses=True)
        return self._client

    def register(self, message_id: str, account_id: str) -> None:
        """登记消息归属并**同时**设置 TTL：单条 `SET ... EX`，不留「无过期时间」的窗口。"""

        self._redis().set(self.message_key(message_id), account_id, ex=self.ttl_seconds)

    def known(self, message_id: str) -> bool:
        """仅判在不在：过期即视作不存在（与 3006 的「对象不存在」语义一致）。"""

        return bool(self._redis().exists(self.message_key(message_id)))

    def owner(self, message_id: str) -> str | None:
        """登记时写入的 account_id；键已过期则返回 None（不再区分「从未登记」）。"""

        value = self._redis().get(self.message_key(message_id))
        return None if value is None else str(value)

    def save(self, record: FeedbackRecord) -> None:
        """`RPUSH` + `EXPIRE` 放进同一事务：要么两项都生效，要么都不生效。"""

        day = record.submitted_at[:10]
        key = self.record_key(day)
        client = self._redis()
        pipe = client.pipeline()
        pipe.rpush(key, json.dumps(asdict(record), ensure_ascii=False))
        # 每次写入都把该日键的过期时间推到 30 天后；同一天追加不缩短已有 TTL
        pipe.expire(key, self.ttl_seconds)
        pipe.execute()

    def records(self) -> list[FeedbackRecord]:
        """`SCAN` 出全部日期键后逐键 `LRANGE`，跨日按 key 名升序汇总。

        单条坏记录（非 JSON / 非对象）跳过而不是让整次读取失败：评价已经落库，读取侧
        不该被一条脏数据打挂。
        """

        client = self._redis()
        collected: list[FeedbackRecord] = []
        for key in sorted(client.scan_iter(match=f"{RECORD_KEY_PREFIX}*")):
            for raw in client.lrange(key, 0, -1):
                record = _decode_record(raw)
                if record is not None:
                    collected.append(record)
        return collected


def _decode_record(raw: str) -> FeedbackRecord | None:
    """反序列化一条评价；脏数据返回 None（读取侧跳过，不抛异常）。"""

    try:
        payload = json.loads(raw)
    except (TypeError, ValueError):
        return None
    if not isinstance(payload, dict):
        return None
    comment = payload.get("comment")
    return FeedbackRecord(
        message_id=str(payload.get("message_id", "")),
        account_id=str(payload.get("account_id", "")),
        useful=bool(payload.get("useful", False)),
        comment=None if comment is None else str(comment),
        submitted_at=str(payload.get("submitted_at", "")),
    )
