"""FAQ 规则库：命中、角色隔离、配置装载与来源可追溯。"""

from __future__ import annotations

import logging

import pytest

from assist.core.config import DEFAULTS, ConfigStore
from assist.core.logging import get_audit_logger
from assist.service.faq import DEFAULT_RULES, FaqHit, FaqLibrary, FaqRule

# LogRecord 内建属性（与 core.logging 的 extra 剥离口径一致），用于断言审计只带 count
_LOG_RECORD_STANDARD = frozenset(
    vars(logging.LogRecord("assist", logging.INFO, __file__, 0, "", None, None))
) | {"message", "asctime", "event"}


def _extra_fields(record: logging.LogRecord) -> dict[str, object]:
    return {key: value for key, value in vars(record).items() if key not in _LOG_RECORD_STANDARD}


class _AuditCapture(logging.Handler):
    """把审计通道的记录留在内存里（审计 logger propagate=False，caplog 收不到）。"""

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


def test_default_rules_cover_three_topics_with_source() -> None:
    assert len(DEFAULT_RULES) >= 3
    keys = {rule.key for rule in DEFAULT_RULES}
    assert {"complaint_how_to", "realname_how_to", "qr_verify_how_to"} <= keys
    for rule in DEFAULT_RULES:
        assert rule.source.strip(), f"{rule.key} 缺少来源（er.md §6.10 要求 source 必填）"
        assert rule.patterns and rule.roles


def test_match_returns_matched_pattern() -> None:
    lib = FaqLibrary()
    hit = lib.match("我想问一下怎么投诉商家", "consumer")

    assert isinstance(hit, FaqHit)
    assert hit.rule.key == "complaint_how_to"
    assert hit.matched_pattern in hit.rule.patterns


def test_match_is_role_scoped() -> None:
    lib = FaqLibrary()
    # 实名条目只下发给 worker，消费者问同一句话不命中（faq-knowledge-base §2）
    assert lib.match("怎么实名", "worker") is not None
    assert lib.match("怎么实名", "consumer") is None


def test_match_ignores_whitespace_and_unknown_text() -> None:
    lib = FaqLibrary()
    assert lib.match("怎么 投诉", "consumer") is not None
    assert lib.match("今天天气怎么样", "consumer") is None


def test_len_reports_rule_count() -> None:
    lib = FaqLibrary(rules=[DEFAULT_RULES[0], DEFAULT_RULES[1]])
    assert len(lib) == 2


class _FakeStore:
    """鸭子类型配置源：只提供 get(key, default)。"""

    def __init__(self, data: dict[str, object]) -> None:
        self._data = data

    def get(self, key: str, default: object = None) -> object:
        return self._data.get(key, default)


def test_from_config_reads_rules_duck_typed() -> None:
    store = _FakeStore(
        {
            "assist.faq.rules": [
                {
                    "key": "refund_how_to",
                    "question_pattern": ["怎么退款", "退款流程"],
                    "answer": "1) 进入「我的订单」→ 2) 选订单 → 3) 申请退款。以页面为准。",
                    "roles": ["consumer"],
                    "source": "PDD §5.5 售后流程",
                }
            ]
        }
    )
    lib = FaqLibrary.from_config(store)

    assert len(lib) == 1
    hit = lib.match("退款流程是什么", "consumer")
    assert hit is not None
    assert hit.rule.key == "refund_how_to"
    assert hit.rule.source == "PDD §5.5 售后流程"


def test_from_config_skips_invalid_rows_and_falls_back_to_defaults() -> None:
    store = _FakeStore(
        {
            "assist.faq.rules": [
                {"key": "broken", "answer": "缺少 patterns 与 roles"},
                {"key": "", "question_pattern": ["x"], "answer": "y", "roles": ["consumer"]},
            ]
        }
    )
    lib = FaqLibrary.from_config(store)
    # 全部非法行被丢弃 → 不产生空规则库（回退默认条目）
    assert len(lib) == len(DEFAULT_RULES)

    empty = FaqLibrary.from_config(_FakeStore({}))
    assert len(empty) == len(DEFAULT_RULES)


def test_from_config_accepts_plain_strings_and_skips_non_dict_rows() -> None:
    store = _FakeStore(
        {
            "assist.faq.rules": [
                "非法行：不是对象",
                {
                    "key": "hotline_how_to",
                    "question_pattern": "怎么打热线",
                    "answer": "1) 进入「群众热线」→ 2) 填写诉求。以页面为准。",
                    "roles": "consumer",
                    "source": "PDD §5.5 群众热线",
                },
            ]
        }
    )
    lib = FaqLibrary.from_config(store)

    assert len(lib) == 1
    hit = lib.match("怎么打热线", "consumer")
    assert hit is not None
    assert hit.rule.patterns == ("怎么打热线",)
    assert hit.rule.roles == ("consumer",)


def test_match_returns_none_for_blank_text() -> None:
    lib = FaqLibrary()
    assert lib.match("   ", "consumer") is None
    assert lib.match("", "consumer") is None


def test_custom_rule_roundtrip() -> None:
    rule = FaqRule(
        key="demo",
        patterns=("演示问题",),
        answer="演示答案，以页面为准。",
        roles=("consumer",),
        source="27-需求 §5 演示章节",
    )
    lib = FaqLibrary(rules=[rule])

    assert isinstance(lib.match("这是演示问题吗", "consumer"), FaqHit)
    assert lib.match("这是演示问题吗", "merchant") is None


# --------------------------------------------------------------------------
# 9.2 启动装载与回退：审计留痕 + 条目键只读视图
# --------------------------------------------------------------------------


def test_keys_and_has_key_expose_loaded_rule_keys() -> None:
    lib = FaqLibrary()

    assert lib.keys() == tuple(rule.key for rule in DEFAULT_RULES)
    assert lib.has_key("complaint_how_to") is True
    assert lib.has_key("no_such_rule") is False

    custom = FaqLibrary.from_config(
        _FakeStore(
            {
                "assist.faq.rules": [
                    {
                        "key": "refund_how_to",
                        "question_pattern": ["怎么退款"],
                        "answer": "1) 进入「我的订单」→ 2) 申请退款。以页面为准。",
                        "roles": ["consumer"],
                        "source": "PDD §5.5 售后流程",
                    }
                ]
            }
        )
    )
    assert custom.keys() == ("refund_how_to",)
    assert custom.has_key("refund_how_to") is True


def test_from_config_loaded_event_carries_only_count(audit_records) -> None:
    """装载到配置条目时写 faq_rules_loaded：只有 count，不带条目内容。"""
    store = _FakeStore(
        {
            "assist.faq.rules": [
                {
                    "key": "audit_probe_how",
                    "question_pattern": ["审计探针"],
                    "answer": "审计探针答案，以页面为准。",
                    "roles": ["consumer"],
                    "source": "PDD §5.5 演示章节",
                }
            ]
        }
    )

    lib = FaqLibrary.from_config(store)

    loaded = [r for r in audit_records if getattr(r, "event", None) == "faq_rules_loaded"]
    assert len(loaded) == 1
    assert loaded[0].count == len(lib) == 1
    assert _extra_fields(loaded[0]) == {"count": 1}
    assert "审计探针答案" not in repr(_extra_fields(loaded[0]))


def test_from_config_bad_or_empty_config_falls_back_with_audit(audit_records) -> None:
    """空配置 / 非数组坏配置 / 全量非法行：保留内置条目并写 faq_rules_fallback。"""
    libs = [
        FaqLibrary.from_config(_FakeStore({})),
        FaqLibrary.from_config(_FakeStore({"assist.faq.rules": []})),
        FaqLibrary.from_config(_FakeStore({"assist.faq.rules": "坏配置：不是数组"})),
        FaqLibrary.from_config(_FakeStore({"assist.faq.rules": [{"key": "broken"}]})),
    ]

    assert all(len(lib) == len(DEFAULT_RULES) for lib in libs)
    fallback = [r for r in audit_records if getattr(r, "event", None) == "faq_rules_fallback"]
    assert len(fallback) == len(libs)
    for record in fallback:
        assert record.count == len(DEFAULT_RULES)
        assert _extra_fields(record) == {"count": len(DEFAULT_RULES)}


def test_from_config_loads_config_family_including_merchant_onboard() -> None:
    """组合根可直接用 ConfigStore 装载：配置族 6 条（含 9.6 新增入驻条目）而非内置 3 条。"""
    lib = FaqLibrary.from_config(ConfigStore())

    assert len(lib) == len(DEFAULTS["assist.faq.rules"])
    assert lib.has_key("merchant_onboard_how")
    hit = lib.match("入驻流程是怎样的", "merchant")
    assert hit is not None
    assert hit.rule.key == "merchant_onboard_how"
    # 角色隔离不变：入驻条目只对商户下发
    assert lib.match("入驻流程是怎样的", "consumer") is None
