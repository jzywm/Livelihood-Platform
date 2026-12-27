"""会话存储：30 分钟滑动 TTL、缺省新建（er.md §6.1、§5.5）。

history 只存脱敏后文本；不留跨会话记忆。Redis 实现用 `sess:{session_id}` Hash，
内存实现仅供开发与单测，TTL 语义与 Redis 保持一致。
"""

from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Callable, Protocol

from assist.core.errors import Forbidden, NotFound

#: 会话空闲 TTL：30 分钟无操作自动清空
SESSION_TTL_SECONDS = 1800

#: turns 最多保留的条数（user + assistant 合并计数；供多轮指代只取最近上下文）
MAX_TURNS = 20

_SESSION_ID_PREFIX = "sess_"
_REDIS_KEY_PREFIX = "sess:"

_NOT_FOUND_MESSAGE = "会话不存在或已过期"
_FOREIGN_MESSAGE = "无权访问他人会话"


def new_session_id() -> str:
    """生成会话号：`sess_` 前缀 + UUID（er.md §5.5）。"""

    return f"{_SESSION_ID_PREFIX}{uuid.uuid4().hex}"


@dataclass
class Session:
    """会话上下文；`last_active_at` 用于滑动续期判定。

    `history` 保留脱敏后的用户消息（兼容既有读取方）；`turns` 同时记录 user 与
    assistant 轮次，供多轮对话与指代解析使用；`last_action` 保存最近一次动作对象。
    """

    session_id: str
    account_id: str
    role: str
    history: list[str]
    last_active_at: float
    turns: list[dict] = field(default_factory=list)
    last_action: dict | None = None


def _record_turn(session: Session, role: str, text: str) -> None:
    """追加一轮对话：turns 只留最近 MAX_TURNS 条，user 轮同时写入 history。"""

    session.turns.append({"role": role, "content": text})
    if len(session.turns) > MAX_TURNS:
        del session.turns[:-MAX_TURNS]
    if role == "user":
        session.history.append(text)


class SessionStore(Protocol):
    """会话存储契约：内存实现与 Redis 实现共用。"""

    async def get_or_create(
        self, session_id: str | None, account_id: str, role: str
    ) -> Session: ...

    async def get(self, session_id: str) -> Session | None: ...

    async def append(self, session_id: str, text: str) -> None: ...

    async def append_turn(self, session_id: str, role: str, text: str) -> None: ...

    async def set_last_action(self, session_id: str, action: dict) -> bool: ...

    async def clear(self, session_id: str, account_id: str) -> bool: ...


class MemorySessionStore:
    """进程内会话存储：`clock` 可注入以便用例推进时间（禁止 sleep 等 TTL）。"""

    def __init__(
        self,
        ttl_seconds: int = SESSION_TTL_SECONDS,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self.ttl_seconds = ttl_seconds
        self._clock = clock or time.time
        self._sessions: dict[str, Session] = {}

    async def get_or_create(
        self, session_id: str | None, account_id: str, role: str
    ) -> Session:
        now = self._clock()
        if session_id:
            existing = self._live(session_id, now)
            if existing is not None:
                if existing.account_id != account_id:
                    raise Forbidden(_FOREIGN_MESSAGE)
                existing.role = role
                existing.last_active_at = now
                return existing
        session = Session(
            session_id=session_id or new_session_id(),
            account_id=account_id,
            role=role,
            history=[],
            last_active_at=now,
            turns=[],
            last_action=None,
        )
        self._sessions[session.session_id] = session
        return session

    async def get(self, session_id: str) -> Session | None:
        now = self._clock()
        session = self._live(session_id, now)
        if session is None:
            return None
        session.last_active_at = now
        return session

    async def append(self, session_id: str, text: str) -> None:
        now = self._clock()
        session = self._live(session_id, now)
        if session is None:
            raise NotFound(_NOT_FOUND_MESSAGE)
        session.history.append(text)
        session.last_active_at = now

    async def append_turn(self, session_id: str, role: str, text: str) -> None:
        """追加一轮 user/assistant 对话；会话不存在时与 append 同样报 3006。"""

        now = self._clock()
        session = self._live(session_id, now)
        if session is None:
            raise NotFound(_NOT_FOUND_MESSAGE)
        _record_turn(session, role, text)
        session.last_active_at = now

    async def set_last_action(self, session_id: str, action: dict) -> bool:
        """记下最近一次动作对象；会话不存在/已过期时返回 False（不抛异常）。"""

        now = self._clock()
        session = self._live(session_id, now)
        if session is None:
            return False
        session.last_action = dict(action)
        session.last_active_at = now
        return True

    async def clear(self, session_id: str, account_id: str) -> bool:
        session = self._live(session_id, self._clock())
        if session is None:
            raise NotFound(_NOT_FOUND_MESSAGE)
        if session.account_id != account_id:
            raise Forbidden(_FOREIGN_MESSAGE)
        del self._sessions[session_id]
        return True

    def _live(self, session_id: str, now: float) -> Session | None:
        """取未过期会话；过期即视作已清空并移除。"""

        session = self._sessions.get(session_id)
        if session is None:
            return None
        if now - session.last_active_at >= self.ttl_seconds:
            del self._sessions[session_id]
            return None
        return session


def _load_turns(raw: Any) -> list[dict]:
    """解析 Redis 里的 turns；缺省/坏 JSON 一律视作空，不让脏数据拖垮会话。"""

    if not raw:
        return []
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        return []
    if not isinstance(parsed, list):
        return []
    turns: list[dict] = []
    for item in parsed:
        if not isinstance(item, dict):
            continue
        content = item.get("content")
        if content is None:
            continue
        turns.append({"role": str(item.get("role") or "user"), "content": str(content)})
    return turns


def _load_last_action(raw: Any) -> dict | None:
    """解析 Redis 里的 last_action；缺省/坏 JSON/非对象一律视作无。"""

    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except (TypeError, ValueError):
        return None
    return dict(parsed) if isinstance(parsed, dict) else None


#: 只改 last_action / last_active_at 并续期，未读取历史字段，单次往返且保留「不存在返回 False」语义
_LUA_SET_LAST_ACTION = """
local key = KEYS[1]
if redis.call('EXISTS', key) == 0 then
  return 0
end
redis.call('HSET', key, 'last_action', ARGV[1], 'last_active_at', ARGV[2])
redis.call('EXPIRE', key, ARGV[3])
return 1
"""


class RedisSessionStore:
    """独立 Redis 实例上的会话存储：Hash 字段 + `expire` 实现滑动续期。"""

    def __init__(
        self,
        url: str,
        ttl_seconds: int = SESSION_TTL_SECONDS,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self.url = url
        self.ttl_seconds = ttl_seconds
        self._clock = clock or time.time
        self._client: Any | None = None

    @staticmethod
    def _key(session_id: str) -> str:
        return f"{_REDIS_KEY_PREFIX}{session_id}"

    def _redis(self) -> Any:
        if self._client is None:
            from redis.asyncio import Redis

            self._client = Redis.from_url(self.url, decode_responses=True)
        return self._client

    async def _read(self, session_id: str) -> Session | None:
        raw = await self._redis().hgetall(self._key(session_id))
        if not raw:
            return None
        history = json.loads(raw.get("history") or "[]")
        return Session(
            session_id=session_id,
            account_id=raw.get("account_id", ""),
            role=raw.get("role", ""),
            history=[str(item) for item in history],
            last_active_at=float(raw.get("last_active_at") or 0.0),
            turns=_load_turns(raw.get("turns")),
            last_action=_load_last_action(raw.get("last_action")),
        )

    async def _write(self, session: Session) -> None:
        """整条写回并重置 TTL：每次活动都把过期时间推到 30 分钟后。"""

        client = self._redis()
        key = self._key(session.session_id)
        await client.hset(
            key,
            mapping={
                "account_id": session.account_id,
                "role": session.role,
                "history": json.dumps(session.history, ensure_ascii=False),
                "turns": json.dumps(session.turns, ensure_ascii=False),
                "last_action": json.dumps(session.last_action, ensure_ascii=False),
                "last_active_at": repr(session.last_active_at),
            },
        )
        await client.expire(key, self.ttl_seconds)

    async def get_or_create(
        self, session_id: str | None, account_id: str, role: str
    ) -> Session:
        now = self._clock()
        if session_id:
            existing = await self._read(session_id)
            if existing is not None:
                if existing.account_id != account_id:
                    raise Forbidden(_FOREIGN_MESSAGE)
                existing.role = role
                existing.last_active_at = now
                await self._write(existing)
                return existing
        session = Session(
            session_id=session_id or new_session_id(),
            account_id=account_id,
            role=role,
            history=[],
            last_active_at=now,
            turns=[],
            last_action=None,
        )
        await self._write(session)
        return session

    async def get(self, session_id: str) -> Session | None:
        session = await self._read(session_id)
        if session is None:
            return None
        session.last_active_at = self._clock()
        await self._write(session)
        return session

    async def append(self, session_id: str, text: str) -> None:
        session = await self._read(session_id)
        if session is None:
            raise NotFound(_NOT_FOUND_MESSAGE)
        session.history.append(text)
        session.last_active_at = self._clock()
        await self._write(session)

    async def append_turn(self, session_id: str, role: str, text: str) -> None:
        """追加一轮 user/assistant 对话；会话不存在时与 append 同样报 3006。"""

        session = await self._read(session_id)
        if session is None:
            raise NotFound(_NOT_FOUND_MESSAGE)
        _record_turn(session, role, text)
        session.last_active_at = self._clock()
        await self._write(session)

    async def set_last_action(self, session_id: str, action: dict) -> bool:
        """记下最近一次动作对象并续期；会话不存在/已过期时返回 False。

        只改写 `last_action`/`last_active_at` 两个字段（不读回整条会话，避免历史字段被并发
        写入覆盖），并用 Lua 把存在性判断、写入与续期压成一次 Redis 往返。
        """

        updated = await self._redis().eval(
            _LUA_SET_LAST_ACTION,
            1,
            self._key(session_id),
            json.dumps(action, ensure_ascii=False),
            repr(self._clock()),
            self.ttl_seconds,
        )
        return bool(int(updated))

    async def clear(self, session_id: str, account_id: str) -> bool:
        session = await self._read(session_id)
        if session is None:
            raise NotFound(_NOT_FOUND_MESSAGE)
        if session.account_id != account_id:
            raise Forbidden(_FOREIGN_MESSAGE)
        await self._redis().delete(self._key(session_id))
        return True


def build_session_store(settings: Any) -> SessionStore:
    """按配置装配：`redis_url` 为空时退化到内存实现（单机开发与单测）。"""

    url = str(getattr(settings, "redis_url", "") or "")
    ttl_seconds = int(
        getattr(settings, "session_ttl_seconds", SESSION_TTL_SECONDS) or SESSION_TTL_SECONDS
    )
    if not url:
        return MemorySessionStore(ttl_seconds=ttl_seconds)
    return RedisSessionStore(url, ttl_seconds=ttl_seconds)


# ---------------------------------------------------------------------------
# 账号 → 最近会话索引（任务 10.5）
#
# `DELETE /assist/session` 不带 sessionId，只能靠「当前账号的最近会话」定位；
# 进程内字典在多副本下会随实例漂移（A 实例建的会话，B 实例清不掉）。这里给它
# 一个与 SessionStore 同生命周期的契约：内存实现给单测，Redis 实现给生产。
# ---------------------------------------------------------------------------

_ACCOUNT_KEY_PREFIX = "sess:account:"


class SessionIndex(Protocol):
    """账号 → 最近 session_id 的索引契约。"""

    async def get(self, account_id: str) -> str | None: ...

    async def set(self, account_id: str, session_id: str) -> None: ...

    async def clear(self, account_id: str) -> None: ...


class MemorySessionIndex:
    """进程内索引：`clock` 可注入，TTL 与 session 一致（30 分钟）。"""

    def __init__(
        self,
        ttl_seconds: int = SESSION_TTL_SECONDS,
        clock: Callable[[], float] | None = None,
    ) -> None:
        self.ttl_seconds = ttl_seconds
        self._clock = clock or time.time
        self._rows: dict[str, tuple[str, float]] = {}

    async def get(self, account_id: str) -> str | None:
        row = self._rows.get(account_id)
        if row is None:
            return None
        session_id, expires_at = row
        if self._clock() >= expires_at:
            self._rows.pop(account_id, None)
            return None
        return session_id

    async def set(self, account_id: str, session_id: str) -> None:
        self._rows[account_id] = (session_id, self._clock() + self.ttl_seconds)

    async def clear(self, account_id: str) -> None:
        self._rows.pop(account_id, None)


class RedisSessionIndex:
    """Redis 索引：`sess:account:{account_id}` → session_id，TTL 30 分钟。"""

    def __init__(
        self,
        url: str,
        ttl_seconds: int = SESSION_TTL_SECONDS,
        client: Any | None = None,
    ) -> None:
        self.url = url
        self.ttl_seconds = int(ttl_seconds or SESSION_TTL_SECONDS)
        self._client = client

    def _redis(self) -> Any:
        if self._client is None:
            from redis.asyncio import Redis

            self._client = Redis.from_url(self.url, decode_responses=True)
        return self._client

    @staticmethod
    def key(account_id: str) -> str:
        return f"{_ACCOUNT_KEY_PREFIX}{account_id}"

    async def get(self, account_id: str) -> str | None:
        value = await self._redis().get(self.key(account_id))
        return str(value) if value else None

    async def set(self, account_id: str, session_id: str) -> None:
        await self._redis().set(self.key(account_id), session_id, ex=self.ttl_seconds)

    async def clear(self, account_id: str) -> None:
        await self._redis().delete(self.key(account_id))


def build_session_index(settings: Any) -> SessionIndex:
    """按配置装配账号索引：Redis 有 URL 用 Redis，否则内存（单机/单测）。"""

    url = str(getattr(settings, "redis_url", "") or "")
    if not url:
        return MemorySessionIndex()
    return RedisSessionIndex(url)
