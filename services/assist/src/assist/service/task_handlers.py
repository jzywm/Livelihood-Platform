"""`assist.task` 非交互 handler 集合（任务 10.4 / design G2）。

三个 handler 与队列 kind 一一对应：

- `content_safety_check`：内容安全抽检。载荷只应含**脱敏后**文本；命中即写审计
  事件（事件不含文本），不阻断交互链路。
- `metrics_aggregate`：触发一次日聚合 JOB（载荷可带 date，缺省当天）。
- `feedback_reflux`：评价回流。把评价写回反馈服务（知识库迭代的输入），失败只
  记日志、不重试到用户侧。

本模块不 import FastAPI，也不持有任何对话原文；依赖全部由组合根注入，便于单测。
"""

from __future__ import annotations

import asyncio
from typing import Any, Callable

from assist.core.logging import get_audit_logger, get_logger, log_event
from assist.queue.consumer import TaskMessage

logger = get_logger("assist.task.handlers")
audit = get_audit_logger()

CONTENT_SAFETY_CHECK = "content_safety_check"
METRICS_AGGREGATE = "metrics_aggregate"
FEEDBACK_REFLEX = "feedback_reflux"


def content_safety_handler(safety: Any) -> Callable[[TaskMessage], None]:
    """构造抽检 handler；safety 需实现 `async check(text, minor=..., age_known=..., categories=...)`。"""

    def handle(message: TaskMessage) -> None:
        text = message.payload.get("text")
        if not isinstance(text, str) or not text.strip():
            return
        result = asyncio.run(
            safety.check(
                text,
                minor=bool(message.payload.get("minor", False)),
                age_known=bool(message.payload.get("ageKnown", True)),
                categories=message.payload.get("categories") or (),
            )
        )
        if getattr(result, "blocked", False):
            audit.warning(
                "task_content_blocked",
                extra={"messageId": message.message_id, "reason": getattr(result, "reason", None)},
            )

    return handle


def metrics_aggregate_handler(job: Any) -> Callable[[TaskMessage], None]:
    """构造指标聚合 handler；job 需有 `run(date=None)`。"""

    def handle(message: TaskMessage) -> None:
        date = message.payload.get("date")
        job.run(str(date) if date else None)

    return handle


def feedback_reflux_handler(feedback: Any) -> Callable[[TaskMessage], None]:
    """构造反馈回流 handler：优先走 `feedback.reflux()`（不回写重复评价），否则退回 submit。"""

    def handle(message: TaskMessage) -> None:
        message_id = message.payload.get("messageId")
        account_id = message.payload.get("accountId")
        if not (isinstance(message_id, str) and isinstance(account_id, str)):
            log_event(logger, "feedback_reflux_invalid", level="WARNING")
            return
        payload = {
            "messageId": message_id,
            "accountId": account_id,
            "useful": bool(message.payload.get("useful", False)),
            "comment": message.payload.get("comment"),
        }
        if hasattr(feedback, "reflux"):
            feedback.reflux(payload)
            return
        feedback.submit(
            message_id=message_id,
            account_id=account_id,
            useful=payload["useful"],
            comment=payload["comment"],
        )

    return handle


def build_handlers(
    *,
    safety: Any = None,
    metrics_job: Any = None,
    feedback: Any = None,
) -> dict[str, Callable[[TaskMessage], None]]:
    """按注入的依赖装配可用 handler；缺失的 kind 不注册（消费时按 unknown_kind 进 DLQ）。"""

    handlers: dict[str, Callable[[TaskMessage], None]] = {}
    if safety is not None:
        handlers[CONTENT_SAFETY_CHECK] = content_safety_handler(safety)
    if metrics_job is not None:
        handlers[METRICS_AGGREGATE] = metrics_aggregate_handler(metrics_job)
    if feedback is not None:
        handlers[FEEDBACK_REFLEX] = feedback_reflux_handler(feedback)
    return handlers
