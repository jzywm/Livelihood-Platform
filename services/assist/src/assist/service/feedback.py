"""回答评价（J-05）：只留脱敏意见，不回流第三方。

存储介质见 `core/feedback_store.py`（tasks.md 9.5 / design.md G15）：消息登记与评价落
`fb:msg:*` / `fb:record:*`（30 天 TTL），进程内实现只给单测；`comment` **先脱敏后落库**，
库里没有原文字段（AC-C6 留痕三档①）。

`on_submit` 是评价回流钩子，留给 10.4 接 `assist.task`（MQ）；本任务不实现 MQ。
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timezone

from assist.core.desensitize import Desensitizer
from assist.core.errors import NotFound, OutOfRange
from assist.core.feedback_store import (
    FeedbackRecord,
    FeedbackStore,
    MemoryFeedbackStore,
)
from assist.core.logging import get_audit_logger

logger = logging.getLogger(__name__)

MAX_COMMENT_LENGTH = 500


def new_message_id() -> str:
    return "msg_" + uuid.uuid4().hex


@dataclass
class FeedbackService:
    """消息登记 + 评价落库（同步签名；存储实现由构造参数注入）。

    缺省 `MemoryFeedbackStore` 只够单测与单机开发：多副本下「消息存在性」会随实例漂移，
    生产由组合根注入 `RedisFeedbackStore`（design G15）。本任务不改 `api/deps.py`，
    接线由集成层完成。
    """

    desensitizer: Desensitizer
    store: FeedbackStore | None = None
    #: 评价回流钩子（10.4 接 assist.task）；None 表示不投递
    on_submit: Callable[[FeedbackRecord], None] | None = None

    def __post_init__(self) -> None:
        if self.store is None:
            self.store = MemoryFeedbackStore()

    def register(self, message_id: str, account_id: str) -> None:
        self.store.register(message_id, account_id)

    def known(self, message_id: str) -> bool:
        return self.store.known(message_id)

    def owner(self, message_id: str) -> str | None:
        """消息登记的归属账号；仅 `known()` 不够时（归属校验）用。"""

        return self.store.owner(message_id)

    def submit(
        self, *, message_id: str, account_id: str, useful: bool, comment: str | None = None
    ) -> dict:
        """先校验归属（不存在/他人消息一律 3006），再校验长度（1003），脱敏后落库。

        归属先于长度：否则「猜一个 messageId + 超长 comment」能靠 1003/3006 的差异探测消息是否存在。
        """

        owner = self.store.owner(message_id)
        if owner is None or owner != account_id:
            raise NotFound("对象不存在")
        if comment is not None and len(comment) > MAX_COMMENT_LENGTH:
            raise OutOfRange(f"意见不能超过 {MAX_COMMENT_LENGTH} 字")
        # 脱敏前不落任何介质：record.comment 只有脱敏后文本
        safe_comment = self.desensitizer.run(comment).text if comment else None
        record = FeedbackRecord(
            message_id=message_id,
            account_id=account_id,
            useful=useful,
            comment=safe_comment,
            submitted_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        )
        self.store.save(record)
        self._notify(record)
        return {"status": "RECEIVED"}

    def records(self) -> list[FeedbackRecord]:
        return self.store.records()

    def reflux(self, record: dict | FeedbackRecord) -> None:
        """评价回流的知识库入口（10.4 消费 handler 调用）。

        本阶段不实现知识库写入，只落一条**不带评价文本**的审计事件，证明回流链路
        已打通；真正的知识库迭代由运营侧消费该事件/后续接口完成。
        """

        message_id = record.get("messageId") if isinstance(record, dict) else record.message_id
        useful = record.get("useful") if isinstance(record, dict) else record.useful
        get_audit_logger().info(
            "feedback_refluxed",
            extra={"messageId": message_id, "useful": useful},
        )

    def _notify(self, record: FeedbackRecord) -> None:
        """评价回流钩子：记录**已落库**后调用，投递失败不回滚、不改变 `submit` 的响应。

        理由：评价已经持久化，MQ 抖动不该让用户看到 500（用户会重试，反而刷出重复评价）；
        投递失败由 10.4 的 MQ 重试/DLQ 与 `records()` 兜底。日志只记事件，不带评价内容。
        """

        if self.on_submit is None:
            return
        try:
            self.on_submit(record)
        except Exception:  # 回流失败不得打挂评价主链路（记录已落库，投递由 10.4 重试）
            logger.warning("feedback_submit_delivery_failed", exc_info=True)
