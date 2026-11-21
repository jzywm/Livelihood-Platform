"""service.feedback 单测（tasks.md 9.5）：登记 / 评价 / 归属 3006 / 长度 1003 / 脱敏后无原文。

存储语义（内存 / Redis）的用例在 `test_feedback_store.py`；本文件只断言 service 层的行为：
校验顺序、脱敏前置、`{"status": "RECEIVED"}` 响应与回流钩子的副作用边界。
"""

from __future__ import annotations

import dataclasses

import pytest

from assist.core.desensitize import Desensitizer
from assist.core.errors import NotFound, OutOfRange
from assist.core.feedback_store import FeedbackRecord, MemoryFeedbackStore
from assist.service.feedback import MAX_COMMENT_LENGTH, FeedbackService, new_message_id

PHONE = "13800138000"
ACCOUNT = "acc_1001"
OTHER_ACCOUNT = "acc_2002"


def _service(**kwargs) -> FeedbackService:
    return FeedbackService(Desensitizer(), **kwargs)


def test_new_message_id_uses_prefix_and_uuid() -> None:
    message_id = new_message_id()
    assert message_id.startswith("msg_")
    assert len(message_id) == len("msg_") + 32
    int(message_id.removeprefix("msg_"), 16)
    assert new_message_id() != message_id


def test_default_store_is_memory_store() -> None:
    """缺省走进程内实现（design G15：进程内实现仅给单测/单机）；生产由组合根注入 Redis 版。"""

    service = _service()
    assert isinstance(service.store, MemoryFeedbackStore)


def test_register_then_known() -> None:
    service = _service()
    message_id = new_message_id()
    assert service.known(message_id) is False

    service.register(message_id, ACCOUNT)

    assert service.known(message_id) is True
    # 登记后 known 与归属无关，归属校验在 submit 里做
    assert service.known(new_message_id()) is False


def test_submit_returns_received_and_records_fields() -> None:
    service = _service()
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)

    result = service.submit(
        message_id=message_id, account_id=ACCOUNT, useful=True, comment="很有用"
    )

    assert result == {"status": "RECEIVED"}
    records = service.records()
    assert len(records) == 1
    record = records[0]
    assert isinstance(record, FeedbackRecord)
    assert record.message_id == message_id
    assert record.account_id == ACCOUNT
    assert record.useful is True
    assert record.comment == "很有用"
    # ISO 8601 UTC，秒级
    assert record.submitted_at.endswith("Z") and len(record.submitted_at) == 20


def test_submit_without_comment_keeps_none() -> None:
    service = _service()
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)

    service.submit(message_id=message_id, account_id=ACCOUNT, useful=False)

    assert service.records()[0].comment is None


def test_submit_empty_comment_is_none() -> None:
    """空串等同没填：不落空字符串，避免「有意见但内容为空」的假记录。"""

    service = _service()
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)

    service.submit(message_id=message_id, account_id=ACCOUNT, useful=True, comment="")

    assert service.records()[0].comment is None


def test_unknown_message_id_raises_3006() -> None:
    service = _service()

    with pytest.raises(NotFound) as excinfo:
        service.submit(message_id="msg_unknown", account_id=ACCOUNT, useful=True)

    assert excinfo.value.code == 3006
    assert service.records() == []


def test_foreign_message_id_raises_3006() -> None:
    """越权与不存在同码：不泄漏「这条消息存在，只是不属于你」。"""

    service = _service()
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)

    with pytest.raises(NotFound) as excinfo:
        service.submit(message_id=message_id, account_id=OTHER_ACCOUNT, useful=True, comment="偷看")

    assert excinfo.value.code == 3006
    assert service.records() == []


def test_comment_over_limit_raises_1003() -> None:
    service = _service()
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)

    with pytest.raises(OutOfRange) as excinfo:
        service.submit(
            message_id=message_id,
            account_id=ACCOUNT,
            useful=True,
            comment="字" * (MAX_COMMENT_LENGTH + 1),
        )

    assert excinfo.value.code == 1003
    assert service.records() == []


def test_comment_at_limit_is_accepted() -> None:
    service = _service()
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)

    result = service.submit(
        message_id=message_id, account_id=ACCOUNT, useful=True, comment="字" * MAX_COMMENT_LENGTH
    )

    assert result == {"status": "RECEIVED"}
    assert len(service.records()[0].comment or "") == MAX_COMMENT_LENGTH


def test_comment_is_desensitized_and_plaintext_never_stored() -> None:
    """AC-C6 留痕三档①：原文绝不落库——记录上不存在原文，连 repr / asdict 也没有。"""

    service = _service()
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)

    service.submit(
        message_id=message_id,
        account_id=ACCOUNT,
        useful=True,
        comment=f"客服让我打{PHONE}，我叫张三",
    )

    record = service.records()[0]
    assert PHONE not in (record.comment or "")
    assert "[手机号]" in (record.comment or "")
    assert PHONE not in repr(record)
    assert PHONE not in str(dataclasses.asdict(record))


def test_records_returns_a_copy() -> None:
    service = _service()
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)
    service.submit(message_id=message_id, account_id=ACCOUNT, useful=True)

    snapshot = service.records()
    snapshot.clear()

    assert len(service.records()) == 1


def test_records_accumulate_in_submission_order() -> None:
    service = _service()
    first, second = new_message_id(), new_message_id()
    service.register(first, ACCOUNT)
    service.register(second, ACCOUNT)

    service.submit(message_id=first, account_id=ACCOUNT, useful=True, comment="第一条")
    service.submit(message_id=second, account_id=ACCOUNT, useful=False, comment="第二条")

    assert [record.comment for record in service.records()] == ["第一条", "第二条"]


def test_memory_store_can_be_shared_across_service_instances() -> None:
    """换一个 service 实例（模拟重启的另一条装配路径）仍能看到登记与评价。"""

    store = MemoryFeedbackStore()
    first = _service(store=store)
    message_id = new_message_id()
    first.register(message_id, ACCOUNT)
    first.submit(message_id=message_id, account_id=ACCOUNT, useful=True, comment="共享")

    second = _service(store=store)

    assert second.known(message_id) is True
    assert [record.comment for record in second.records()] == ["共享"]


def test_on_submit_receives_the_saved_desensitized_record() -> None:
    """回流钩子拿到的必须是**已落库**的那条记录（脱敏后），供 10.4 投递 assist.task。"""

    delivered: list[FeedbackRecord] = []
    service = _service(on_submit=delivered.append)
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)

    service.submit(message_id=message_id, account_id=ACCOUNT, useful=True, comment=f"电话{PHONE}")

    assert delivered == service.records()
    assert PHONE not in (delivered[0].comment or "")


def test_on_submit_failure_does_not_fail_submit() -> None:
    """记录已落库，回流投递失败不回滚、不改变响应（重试交给 10.4 的 MQ/DLQ）。"""

    def boom(_record: FeedbackRecord) -> None:
        raise RuntimeError("mq down")

    service = _service(on_submit=boom)
    message_id = new_message_id()
    service.register(message_id, ACCOUNT)

    result = service.submit(
        message_id=message_id, account_id=ACCOUNT, useful=True, comment="重试交给 MQ"
    )

    assert result == {"status": "RECEIVED"}
    assert len(service.records()) == 1


def test_feedback_record_has_no_plaintext_field() -> None:
    """结构断言：`FeedbackRecord` 的字段集固定，没有 original/raw 这类第二出口。"""

    names = {field.name for field in dataclasses.fields(FeedbackRecord)}
    assert names == {"message_id", "account_id", "useful", "comment", "submitted_at"}
