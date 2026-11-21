"""assist.task 非交互消费（tasks 6.3；design G2；er.md §5.3）。

只承**非交互**任务：内容安全抽检、指标日聚合触发、反馈回流知识库。
- 幂等：同一 `messageId` 二次进入直接 `done`，不再调用 handler；
- 重试：失败 `attempts+1`，指数退避 1s→2s→4s…（er.md §5.3），达 `MAX_ATTEMPTS`(5) 次仍失败 → DLQ + 告警人工介入；
- 毒消息（无对应 handler 的 `kind`）立即 DLQ，不占重试额度；
- 交互链路隔离：本模块只有标准库与 core 依赖，**不得**依赖 FastAPI（来源静态断言见用例）。

重投（真正的时间等待）由队列负责；`sleep` 只用于观测退避动作，缺省不等待。
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Protocol

from assist.core.logging import get_logger, log_event

#: 重试上限：er.md §5.3「重试指数退避（1s→2s→4s…上限 5 次）→ DLQ + 告警」
MAX_ATTEMPTS = 5
BACKOFF_BASE_SECONDS = 1.0
BACKOFF_CAP_SECONDS = 30.0

DONE = "done"
RETRY = "retry"
DLQ = "dlq"

logger = get_logger("assist.task")


@dataclass
class TaskMessage:
    """assist.task 消息：`attempts` 随重投原地累加。"""

    message_id: str
    kind: str
    payload: dict
    attempts: int = 0


class IdempotencyStore(Protocol):
    """幂等台账：以业务键（messageId）查重。"""

    def seen(self, message_id: str) -> bool: ...

    def mark(self, message_id: str) -> None: ...


class MemoryIdempotency:
    """进程内幂等台账（仅供开发与单测；生产应由 Redis SETNX 实现）。"""

    def __init__(self) -> None:
        self._seen: set[str] = set()

    def seen(self, message_id: str) -> bool:
        return message_id in self._seen

    def mark(self, message_id: str) -> None:
        self._seen.add(message_id)


def backoff_seconds(attempts: int) -> float:
    """第 `attempts` 次失败后的等待时长：1s→2s→4s…，封顶 BACKOFF_CAP_SECONDS。"""

    if attempts <= 0:
        return 0.0
    return min(BACKOFF_BASE_SECONDS * (2 ** (attempts - 1)), BACKOFF_CAP_SECONDS)


class AssistTaskConsumer:
    """非交互任务消费者：handler 按 `kind` 分派，故障走重试 → DLQ 漏斗。"""

    def __init__(
        self,
        handlers: dict[str, Callable[[TaskMessage], None]],
        *,
        idempotency: IdempotencyStore | None = None,
        dlq: Any = None,
        sleep: Callable[[float], None] | None = None,
    ) -> None:
        self._handlers = dict(handlers)
        self._idempotency: IdempotencyStore = (
            idempotency if idempotency is not None else MemoryIdempotency()
        )
        #: DLQ 台账：缺省进程内列表，生产接队列的 assist.task.dlq
        self.dlq: Any = dlq if dlq is not None else []
        self._sleep = sleep

    def handle(self, message: TaskMessage) -> str:
        """消费单条消息，返回 `done` / `retry` / `dlq`。"""

        handler = self._handlers.get(message.kind)
        if handler is None:
            self._to_dlq(message, reason="unknown_kind")
            return DLQ
        if self._idempotency.seen(message.message_id):
            return DONE
        try:
            handler(message)
        except Exception:
            message.attempts = int(message.attempts) + 1
            log_event(
                logger,
                "assist_task_failed",
                level="WARNING",
                kind=message.kind,
                attempts=message.attempts,
            )
            if message.attempts >= MAX_ATTEMPTS:
                self._to_dlq(message, reason="max_attempts")
                return DLQ
            delay = backoff_seconds(message.attempts)
            if self._sleep is not None:
                self._sleep(delay)
            return RETRY
        self._idempotency.mark(message.message_id)
        return DONE

    def run_once(self, messages: list[TaskMessage]) -> dict[str, int]:
        """消费一批消息并汇总结果计数。"""

        summary = {DONE: 0, RETRY: 0, DLQ: 0}
        for message in messages:
            summary[self.handle(message)] += 1
        return summary

    def _to_dlq(self, message: TaskMessage, *, reason: str) -> None:
        record = TaskMessage(
            message_id=message.message_id,
            kind=message.kind,
            payload=dict(message.payload),
            attempts=message.attempts,
        )
        log_event(logger, "assist_task_dlq", level="ERROR", kind=message.kind, reason=reason)
        if hasattr(self.dlq, "append"):
            self.dlq.append(record)
        else:
            self.dlq(record)
