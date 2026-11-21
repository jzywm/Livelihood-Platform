"""`assist.task` handler 单测（任务 10.4）：三个 kind 的分派与容错。"""

from __future__ import annotations

from assist.queue.consumer import TaskMessage
from assist.service.task_handlers import (
    CONTENT_SAFETY_CHECK,
    FEEDBACK_REFLEX,
    METRICS_AGGREGATE,
    build_handlers,
)


class FakeSafety:
    def __init__(self, blocked: bool = False) -> None:
        self.blocked = blocked
        self.calls: list[dict] = []

    async def check(self, text, *, minor, age_known, categories):  # noqa: ANN001
        self.calls.append(
            {"text": text, "minor": minor, "age_known": age_known, "categories": list(categories)}
        )

        class Result:
            blocked = self.blocked
            reason = "LOCAL_TERM"

        return Result()


class FakeJob:
    def __init__(self) -> None:
        self.dates: list[str | None] = []

    def run(self, date=None):  # noqa: ANN001
        self.dates.append(date)


class FakeFeedback:
    def __init__(self) -> None:
        self.calls: list[dict] = []

    def submit(self, *, message_id, account_id, useful, comment=None):  # noqa: ANN001
        self.calls.append(
            {"message_id": message_id, "account_id": account_id, "useful": useful, "comment": comment}
        )


def test_content_safety_handler_uses_payload_flags() -> None:
    safety = FakeSafety(blocked=True)
    handler = build_handlers(safety=safety)[CONTENT_SAFETY_CHECK]

    handler(
        TaskMessage(
            message_id="m-1",
            kind=CONTENT_SAFETY_CHECK,
            payload={"text": "脱敏文本", "minor": True, "ageKnown": False, "categories": ["娱乐"]},
        )
    )

    assert safety.calls == [
        {"text": "脱敏文本", "minor": True, "age_known": False, "categories": ["娱乐"]}
    ]


def test_content_safety_handler_ignores_empty_text() -> None:
    safety = FakeSafety()
    handler = build_handlers(safety=safety)[CONTENT_SAFETY_CHECK]

    handler(TaskMessage(message_id="m-2", kind=CONTENT_SAFETY_CHECK, payload={}))

    assert safety.calls == []


def test_metrics_handler_passes_date() -> None:
    job = FakeJob()
    handler = build_handlers(metrics_job=job)[METRICS_AGGREGATE]

    handler(TaskMessage(message_id="m-3", kind=METRICS_AGGREGATE, payload={"date": "2026-11-10"}))
    handler(TaskMessage(message_id="m-4", kind=METRICS_AGGREGATE, payload={}))

    assert job.dates == ["2026-11-10", None]


def test_feedback_reflux_handler_submits() -> None:
    feedback = FakeFeedback()
    handler = build_handlers(feedback=feedback)[FEEDBACK_REFLEX]

    handler(
        TaskMessage(
            message_id="m-5",
            kind=FEEDBACK_REFLEX,
            payload={"messageId": "msg_1", "accountId": "u-1", "useful": True, "comment": "好"},
        )
    )

    assert feedback.calls == [
        {"message_id": "msg_1", "account_id": "u-1", "useful": True, "comment": "好"}
    ]


def test_feedback_reflux_invalid_payload_is_noop() -> None:
    feedback = FakeFeedback()
    handler = build_handlers(feedback=feedback)[FEEDBACK_REFLEX]

    handler(TaskMessage(message_id="m-6", kind=FEEDBACK_REFLEX, payload={"messageId": "msg_1"}))

    assert feedback.calls == []


def test_feedback_reflux_prefers_reflux_over_resubmit() -> None:
    """9.5/10.4：回流 handler 走 reflux，不重复写一条评价。"""

    class FakeReflux:
        def __init__(self) -> None:
            self.calls: list[dict] = []

        def reflux(self, payload):  # noqa: ANN001
            self.calls.append(payload)

    feedback = FakeReflux()
    handler = build_handlers(feedback=feedback)[FEEDBACK_REFLEX]

    handler(
        TaskMessage(
            message_id="m-7",
            kind=FEEDBACK_REFLEX,
            payload={"messageId": "msg_1", "accountId": "u-1", "useful": True},
        )
    )

    assert feedback.calls == [
        {"messageId": "msg_1", "accountId": "u-1", "useful": True, "comment": None}
    ]
    assert not hasattr(feedback, "submit"), "不得回退到重复写评价"


def test_build_handlers_skips_missing_dependencies() -> None:
    assert build_handlers() == {}
    assert set(build_handlers(safety=FakeSafety())) == {CONTENT_SAFETY_CHECK}
