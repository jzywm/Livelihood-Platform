"""FAQ 发布校验（任务 9.3 / delta R5）：来源可定位、禁外链、角色枚举、标注与长度。"""

from __future__ import annotations

import logging

import pytest

from assist.core.logging import get_audit_logger
from assist.service.faq import DEFAULT_RULES, FaqLibrary

_LOG_RECORD_STANDARD = frozenset(
    vars(logging.LogRecord("assist", logging.INFO, __file__, 0, "", None, None))
) | {"message", "asctime", "event"}


class _AuditCapture(logging.Handler):
    def __init__(self) -> None:
        super().__init__()
        self.records: list[logging.LogRecord] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(record)


@pytest.fixture
def audit_records():
    logger = get_audit_logger()
    handler = _AuditCapture()
    logger.addHandler(handler)
    try:
        yield handler.records
    finally:
        logger.removeHandler(handler)


class _Store:
    def __init__(self, rows) -> None:
        self._rows = rows

    def get(self, key, default=None):  # noqa: ANN001
        return self._rows if key == "assist.faq.rules" else default


def _row(**overrides):
    base = {
        "key": "refund_how_to",
        "question_pattern": ["怎么退款"],
        "answer": "1) 进入「我的订单」→ 2) 申请退款。以页面为准。",
        "roles": ["consumer"],
        "source": "PDD §5.5 售后流程",
    }
    base.update(overrides)
    return base


def _rejected_events(records: list[logging.LogRecord]) -> list[logging.LogRecord]:
    return [record for record in records if getattr(record, "event", "") == "faq_rules_rejected"]


@pytest.mark.parametrize(
    "overrides",
    [
        {"source": ""},
        {"source": "内部资料 §5.5"},  # 前缀不可定位
        {"source": "PDD 5.5 售后流程"},  # 无 § 或页面路径
        {"source": "PDD §5.5 https://evil.example"},  # 来源外链
        {"answer": "打开 https://evil.example 操作。以页面为准。"},  # 答案外链
        {"roles": ["admin"]},  # 未定义角色
        {"roles": []},
        {"answer": "1) 进入订单 → 2) 申请退款。"},  # 缺「以页面为准」
        {"answer": "以页面为准。" + "说明" * 200},  # >300 字
        {"question_pattern": []},
        {"key": ""},
    ],
)
def test_invalid_rows_are_rejected(overrides, audit_records) -> None:
    lib = FaqLibrary.from_config(_Store([_row(**overrides)]))

    assert len(lib) == len(DEFAULT_RULES), "非法条目应被拒绝并回退内置"
    rejected = _rejected_events(audit_records)
    assert len(rejected) == 1 and getattr(rejected[0], "count", None) == 1


@pytest.mark.parametrize(
    "source",
    [
        "PDD §5.5.2 投诉直达流程（D-02）",
        "PRD §3.4 红线",
        "§5.7 助手服务",
        "docs/design/产品设计文档.md §5.7",
        "页面 /complain/create",
    ],
)
def test_locatable_sources_are_accepted(source) -> None:
    lib = FaqLibrary.from_config(_Store([_row(source=source)]))

    assert len(lib) == 1
    assert lib.keys() == ("refund_how_to",)


def test_one_invalid_row_does_not_drop_valid_rows(audit_records) -> None:
    lib = FaqLibrary.from_config(
        _Store(
            [
                _row(key="bad", source="内部资料"),
                _row(key="good", source="PDD §5.5 售后流程"),
            ]
        )
    )

    assert lib.keys() == ("good",)
    assert len(_rejected_events(audit_records)) == 1


def test_all_invalid_rows_fall_back_to_defaults(audit_records) -> None:
    lib = FaqLibrary.from_config(_Store([_row(source="内部资料"), _row(roles=["admin"])]))

    assert len(lib) == len(DEFAULT_RULES)
    assert getattr(_rejected_events(audit_records)[0], "count", None) == 2


def test_non_dict_rows_count_as_rejected(audit_records) -> None:
    lib = FaqLibrary.from_config(_Store(["不是对象", _row()]))

    assert len(lib) == 1
    assert len(_rejected_events(audit_records)) == 1
