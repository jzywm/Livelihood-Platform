"""QuickActionCatalog：按登录角色下发快捷卡（任务 3.2 / er.md §6.9，J-15）。"""

from __future__ import annotations

import logging

import pytest

from assist.core.config import DEFAULTS, ConfigStore
from assist.core.logging import get_audit_logger
from assist.service.faq import FaqLibrary
from assist.service.quick_actions import QuickAction, QuickActionCatalog

_ALL_ROLES = ["consumer", "merchant", "supplier", "worker", "regulator"]

_LOG_RECORD_STANDARD = frozenset(
    vars(logging.LogRecord("assist", logging.INFO, __file__, 0, "", None, None))
) | {"message", "asctime", "event"}


def _extra_fields(record: logging.LogRecord) -> dict[str, object]:
    return {key: value for key, value in vars(record).items() if key not in _LOG_RECORD_STANDARD}


class _AuditCapture(logging.Handler):
    """审计通道独立 handler（propagate=False，caplog 收不到）。"""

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


def _default_resolvers() -> dict[str, set[str]]:
    """按缺省配置装配三条执行通道（组合根在 9.6 应做同样的事）。"""
    return {
        "navigate": set(DEFAULTS["assist.route.whitelist"]),
        "faq": {row["key"] for row in DEFAULTS["assist.faq.rules"]},
        "chat": {"recommend"},
    }


class _FakeStore:
    """鸭子类型配置源：只实现 get(key, default)。"""

    def get(self, key: str, default: object = None) -> object:
        return default


def _default_roles(key: str) -> list[str]:
    """缺省配置里该卡片的可见角色（用于反查「不该下发的角色」）。"""
    for row in DEFAULTS["assist.quick-actions"]:
        if row["key"] == key:
            return list(row["roles"])
    raise AssertionError(f"缺省配置缺少卡片 {key}")


def test_consumer_sees_complaint_card_and_regulator_does_not() -> None:
    catalog = QuickActionCatalog(ConfigStore())

    consumer_keys = {card.key for card in catalog.for_role("consumer")}
    regulator_keys = {card.key for card in catalog.for_role("regulator")}

    assert "complaint_quick" in consumer_keys
    assert "complaint_quick" not in regulator_keys


def test_cards_carry_openapi_fields() -> None:
    cards = QuickActionCatalog(ConfigStore()).for_role("consumer")

    assert cards, "消费者的默认卡不应为空"
    for card in cards:
        assert isinstance(card, QuickAction)
        assert card.key and card.label and card.intent
    by_key = {card.key: card for card in cards}
    assert by_key["complaint_quick"].intent == "complaint"
    assert by_key["complaint_quick"].icon == "report"


def test_five_roles_each_get_only_their_own_cards() -> None:
    catalog = QuickActionCatalog(ConfigStore())

    for role in _ALL_ROLES:
        cards = catalog.for_role(role)
        assert cards, f"{role} 应有可下发的快捷卡"
        for card in cards:
            assert role in _default_roles(card.key), f"{card.key} 不该下发给 {role}"

    assert "regulator_todo" in {card.key for card in catalog.for_role("regulator")}
    assert "regulator_todo" not in {card.key for card in catalog.for_role("consumer")}


def test_unknown_role_gets_empty_list() -> None:
    assert QuickActionCatalog(ConfigStore()).for_role("anonymous") == []


def test_all_roles_card_is_delivered_to_every_role() -> None:
    store = ConfigStore(
        {
            "assist.quick-actions": [
                {
                    "key": "any_role_card",
                    "label": "全角色可见",
                    "intent": "faq_any",
                    "roles": _ALL_ROLES,
                },
                {
                    "key": "consumer_only",
                    "label": "仅消费者",
                    "intent": "complaint",
                    "roles": ["consumer"],
                },
            ]
        }
    )
    catalog = QuickActionCatalog(store)

    for role in _ALL_ROLES:
        keys = {card.key for card in catalog.for_role(role)}
        assert "any_role_card" in keys
    assert "consumer_only" in {card.key for card in catalog.for_role("consumer")}
    assert "consumer_only" not in {card.key for card in catalog.for_role("merchant")}


def test_reload_delivers_new_card_on_same_instance() -> None:
    store = ConfigStore()
    catalog = QuickActionCatalog(store)
    assert "refund_track_quick" not in {card.key for card in catalog.for_role("consumer")}

    rows = store.get("assist.quick-actions")
    rows.append(
        {
            "key": "refund_track_quick",
            "label": "查退款进度",
            "intent": "refund_track",
            "roles": ["consumer"],
        }
    )
    assert store.reload({"assist.quick-actions": rows}), "整族替换应留痕"

    keys = {card.key for card in catalog.for_role("consumer")}
    assert "refund_track_quick" in keys


def test_invalid_rows_are_skipped() -> None:
    store = ConfigStore(
        {
            "assist.quick-actions": [
                "非法行：不是对象",
                {"key": "no_label", "intent": "x", "roles": ["consumer"]},
                {"key": "no_roles", "label": "无角色", "intent": "x"},
                {"key": "ok_card", "label": "正常卡", "intent": "credit_check", "roles": ["consumer"]},
            ]
        }
    )
    cards = QuickActionCatalog(store).for_role("consumer")

    assert [card.key for card in cards] == ["ok_card"]
    assert cards[0].icon is None


def test_missing_family_yields_empty_list() -> None:
    assert QuickActionCatalog(_FakeStore()).for_role("consumer") == []


# --------------------------------------------------------------------------
# 9.6 快捷卡一致性：无死链、坏卡不下发并留痕、resolvers=None 保持旧行为
# --------------------------------------------------------------------------


def test_default_cards_have_no_dead_links() -> None:
    """缺省配置的每张卡 intent 都能被 navigate / faq / chat 之一解析。"""
    catalog = QuickActionCatalog(ConfigStore(), _default_resolvers())

    assert catalog.invalid() == []
    for role in _ALL_ROLES:
        assert catalog.for_role(role), f"{role} 应有可下发的卡"


def test_default_cards_drop_payroll() -> None:
    catalog = QuickActionCatalog(ConfigStore())

    keys = {card.key for role in _ALL_ROLES for card in catalog.for_role(role)}
    intents = {card.intent for role in _ALL_ROLES for card in catalog.for_role(role)}

    assert "payroll" not in keys
    assert "operate_payroll" not in intents


def test_merchant_onboard_card_resolves_to_faq_entry() -> None:
    """merchant_onboard 卡补了 FAQ 条目后，intent 能被 FAQ 条目键解析。"""
    catalog = QuickActionCatalog(ConfigStore(), _default_resolvers())
    merchant_cards = {card.key: card for card in catalog.for_role("merchant")}

    assert "merchant_onboard" in merchant_cards
    intent = merchant_cards["merchant_onboard"].intent
    assert FaqLibrary.from_config(ConfigStore()).has_key(intent)
    assert catalog.invalid() == []


def test_unresolved_cards_are_filtered_reported_and_audited(audit_records) -> None:
    """映射被删掉的卡不下发、invalid() 报出，并写 quick_action_invalid 审计。"""
    store = ConfigStore(
        {
            "assist.quick-actions": [
                {
                    "key": "dead_card",
                    "label": "死链卡",
                    "intent": "operate_payroll",
                    "roles": ["merchant"],
                },
                {
                    "key": "ok_card",
                    "label": "正常卡",
                    "intent": "complaint",
                    "roles": ["merchant"],
                },
            ]
        }
    )
    catalog = QuickActionCatalog(store, {"navigate": {"complaint"}})

    # 坏卡不得让请求失败，且只跳过它自己
    assert [card.key for card in catalog.for_role("merchant")] == ["ok_card"]
    assert catalog.invalid() == [
        {"key": "dead_card", "intent": "operate_payroll", "reason": "unresolved_intent"}
    ]

    events = [r for r in audit_records if getattr(r, "event", None) == "quick_action_invalid"]
    assert len(events) == 1, "同一坏卡在 for_role 与 invalid() 之间不应重复留痕"
    assert _extra_fields(events[0]) == {
        "key": "dead_card",
        "intent": "operate_payroll",
        "reason": "unresolved_intent",
    }


def test_resolvers_none_keeps_legacy_behavior(audit_records) -> None:
    """未注入解析器时保持旧行为：不校验、全部下发、不写审计。"""
    store = ConfigStore(
        {
            "assist.quick-actions": [
                {
                    "key": "legacy_card",
                    "label": "旧行为卡",
                    "intent": "operate_payroll",
                    "roles": ["merchant"],
                }
            ]
        }
    )
    catalog = QuickActionCatalog(store)

    assert [card.key for card in catalog.for_role("merchant")] == ["legacy_card"]
    assert catalog.invalid() == []
    assert not [
        r for r in audit_records if getattr(r, "event", None) == "quick_action_invalid"
    ]
