"""任务 6.3：assist.task 非交互消费（design G2；er.md §5.3）。

幂等（messageId 查重）、重试上限 5 次 → DLQ、毒消息立即 DLQ、非交互链路隔离。
"""

from __future__ import annotations

from assist.queue.consumer import MAX_ATTEMPTS, AssistTaskConsumer, TaskMessage


def message(message_id: str = "m-1", kind: str = "safety_check") -> TaskMessage:
    return TaskMessage(message_id=message_id, kind=kind, payload={"sessionId": "s-1"})


def test_first_success_calls_handler_once_and_returns_done() -> None:
    calls: list[str] = []
    consumer = AssistTaskConsumer({"safety_check": lambda m: calls.append(m.message_id)})

    assert consumer.handle(message()) == "done"
    assert calls == ["m-1"]


def test_duplicate_message_id_skips_handler() -> None:
    calls: list[str] = []
    consumer = AssistTaskConsumer({"safety_check": lambda m: calls.append(m.message_id)})

    assert consumer.handle(message()) == "done"
    assert consumer.handle(message()) == "done"

    assert len(calls) == 1


def test_failures_retry_until_fifth_attempt_then_dlq() -> None:
    def boom(_: TaskMessage) -> None:
        raise RuntimeError("handler failed")

    consumer = AssistTaskConsumer({"safety_check": boom}, sleep=lambda _seconds: None)
    msg = message()

    results = [consumer.handle(msg) for _ in range(MAX_ATTEMPTS)]

    assert results == ["retry", "retry", "retry", "retry", "dlq"]
    assert msg.attempts == MAX_ATTEMPTS
    assert len(consumer.dlq) == 1


def test_retry_records_exponential_backoff() -> None:
    delays: list[float] = []

    def boom(_: TaskMessage) -> None:
        raise RuntimeError("handler failed")

    consumer = AssistTaskConsumer({"safety_check": boom}, sleep=delays.append)
    msg = message()
    consumer.handle(msg)
    consumer.handle(msg)
    consumer.handle(msg)

    assert delays[:3] == [1.0, 2.0, 4.0]


def test_unknown_kind_goes_straight_to_dlq_without_retry() -> None:
    consumer = AssistTaskConsumer({})

    assert consumer.handle(message(kind="unknown_kind")) == "dlq"
    assert len(consumer.dlq) == 1
    assert consumer.dlq[0].attempts == 0


def test_run_once_summarizes_outcomes() -> None:
    seen: list[str] = []
    consumer = AssistTaskConsumer(
        {"safety_check": lambda m: seen.append(m.message_id)},
    )

    summary = consumer.run_once(
        [
            TaskMessage("m-1", "safety_check", {}),
            TaskMessage("m-2", "poison", {}),
        ]
    )

    assert summary == {"done": 1, "retry": 0, "dlq": 1}
    assert seen == ["m-1"]


def test_consumer_source_does_not_import_fastapi() -> None:
    """非交互链路隔离：消费者源码不得 import fastapi（含其子模块）。"""

    import ast
    from pathlib import Path

    source = (
        Path(__file__).resolve().parents[2] / "src" / "assist" / "queue" / "consumer.py"
    ).read_text(encoding="utf-8")
    imported: list[str] = []
    for node in ast.walk(ast.parse(source)):
        if isinstance(node, ast.Import):
            imported.extend(alias.name for alias in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.append(node.module)

    assert not [name for name in imported if name.split(".")[0] == "fastapi"]
