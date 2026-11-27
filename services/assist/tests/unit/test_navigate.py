"""Navigator：白名单命中、未映射 3006、越权 2002 与配置热更新（任务 3.1 / J-02）。

口径：主 spec「配置化路由与快捷操作卡」（route 只在配置里、热更新即生效、未映射 3006、
越权 2002）、er.md §6.8 字段、openapi NavigateResult。
"""

from __future__ import annotations

import pytest

from assist.core.config import ConfigStore
from assist.core.errors import Forbidden, NotFound
from assist.service.navigate import NavigateOutcome, Navigator


class _FakeStore:
    """鸭子类型配置源：只实现 get(key, default)，证明 Navigator 不依赖配置实现。"""

    def __init__(self, data: dict[str, object]) -> None:
        self._data = data

    def get(self, key: str, default: object = None) -> object:
        return self._data.get(key, default)


def test_complaint_for_consumer_hits_whitelist() -> None:
    outcome = Navigator(ConfigStore()).resolve("complaint", "consumer")

    assert isinstance(outcome, NavigateOutcome)
    assert outcome.route == "/complain/create"
    assert outcome.need_confirm is True
    # 二次确认文案与目标页标题都要有，否则前端只能弹一个空确认框
    assert outcome.confirm_text and outcome.title


def test_unmapped_intent_returns_3006() -> None:
    with pytest.raises(NotFound) as excinfo:
        Navigator(ConfigStore()).resolve("no_such_intent", "consumer")

    assert excinfo.value.code == 3006
    assert excinfo.value.http_status == 404
    assert "换个说法" in excinfo.value.message


def test_role_not_in_entry_returns_2002() -> None:
    # complaint 只开放给 consumer / worker，监管角色属越权
    with pytest.raises(Forbidden) as excinfo:
        Navigator(ConfigStore()).resolve("complaint", "regulator")

    assert excinfo.value.code == 2002
    assert excinfo.value.http_status == 403


def test_route_comes_from_config_only() -> None:
    store = ConfigStore(
        {
            "assist.route.whitelist": {
                "demo_page": {
                    "route": "/demo/page",
                    "roles": ["consumer"],
                    "need_confirm": False,
                    "confirm_text": None,
                    "title": "演示页",
                }
            }
        }
    )
    outcome = Navigator(store).resolve("demo_page", "consumer")

    # 路由取值只可能来自配置：换配置即换路由
    assert outcome.route == "/demo/page"
    assert outcome.need_confirm is False
    assert outcome.confirm_text is None
    assert outcome.title == "演示页"


def test_entry_without_route_is_treated_as_unmapped() -> None:
    store = ConfigStore(
        {"assist.route.whitelist": {"broken": {"roles": ["consumer"], "title": "缺路由"}}}
    )

    with pytest.raises(NotFound) as excinfo:
        Navigator(store).resolve("broken", "consumer")
    assert excinfo.value.code == 3006


def test_reload_makes_new_intent_navigable_on_same_instance() -> None:
    store = ConfigStore()
    navigator = Navigator(store)
    assert "refund_track" not in navigator.intents()
    with pytest.raises(NotFound):
        navigator.resolve("refund_track", "consumer")

    # 运营在配置中心整族推送（族内整体替换），服务侧只调 reload
    whitelist = store.get("assist.route.whitelist")
    whitelist["refund_track"] = {
        "route": "/refund/track",
        "roles": ["consumer"],
        "need_confirm": True,
        "confirm_text": "即将前往「退款进度」，确认跳转？",
        "title": "退款进度",
    }
    assert store.reload({"assist.route.whitelist": whitelist}), "整族替换应留痕"

    outcome = navigator.resolve("refund_track", "consumer")
    assert outcome.route == "/refund/track"
    assert outcome.title == "退款进度"
    # 同一个 Navigator 实例即可见新意图：条目没有被缓存进 __init__
    assert "refund_track" in navigator.intents()
    assert navigator.entry("refund_track")["route"] == "/refund/track"


def test_intents_and_entry_expose_config_entries() -> None:
    navigator = Navigator(ConfigStore())

    assert "complaint" in navigator.intents()
    assert navigator.entry("complaint")["route"] == "/complain/create"
    assert navigator.entry("no_such_intent") is None


def test_works_with_duck_typed_config_source() -> None:
    store = _FakeStore(
        {
            "assist.route.whitelist": {
                "wallet_demo": {
                    "route": "/wallet",
                    "roles": ["consumer"],
                    "need_confirm": True,
                    "confirm_text": "即将前往「我的钱包」，确认跳转？",
                    "title": "我的钱包",
                }
            }
        }
    )

    assert Navigator(store).resolve("wallet_demo", "consumer").route == "/wallet"


def test_missing_family_is_treated_as_unmapped() -> None:
    # 配置中心未下发该族时不得抛非业务异常，一律按未映射处理
    with pytest.raises(NotFound) as excinfo:
        Navigator(_FakeStore({})).resolve("complaint", "consumer")
    assert excinfo.value.code == 3006
    assert Navigator(_FakeStore({})).intents() == []


# --------------------------------------------------------------------------
# 1.5：白名单缺省路由对齐 apps/pc 注册表的 6 条 in-scope 页面（design.md D10）
#
# 前端 `findAssistantTarget(route, role)` 只认注册表里 `assistantWhitelist=true`
# 且 `delivery='in-scope'` 的路径，故这里逐条验证「意图 → 注册表路径 + 可进入角色」。
# --------------------------------------------------------------------------

IN_SCOPE_TARGETS = [
    # (意图键, 注册表路径, 注册表 pageId, 可进入角色)
    ("workspace", "/workspace", "M-01", ["merchant", "supplier"]),
    ("products", "/manage/products", "M-22", ["merchant", "supplier"]),
    ("orders", "/manage/orders", "M-25", ["merchant", "supplier"]),
    ("supervise_home", "/supervise", "R-01", ["regulator"]),
    ("supervise_archives", "/supervise/archives", "R-02", ["regulator"]),
    ("supervise_funds", "/supervise/funds", "R-11", ["regulator"]),
]

ALL_ROLES = ["consumer", "merchant", "supplier", "worker", "regulator"]


@pytest.mark.parametrize(("intent", "route", "page_id", "roles"), IN_SCOPE_TARGETS)
def test_in_scope_intent_resolves_to_registry_route(intent, route, page_id, roles) -> None:
    """每条 in-scope 意图都能解析出注册表路径，且对可进入角色逐个命中。"""
    navigator = Navigator(ConfigStore())
    for role in roles:
        outcome = navigator.resolve(intent, role)
        assert outcome.route == route, f"{intent} 必须逐字指向注册表 {page_id} 的 {route}"
        assert outcome.need_confirm is True
        assert outcome.confirm_text and outcome.title


def test_in_scope_targets_cover_exactly_the_six_registry_pages() -> None:
    """6 条 pageId ↔ 意图的映射齐全，没有多也没有少（注册表 in-scope 白名单页就这 6 条）。"""
    navigator = Navigator(ConfigStore())

    assert {
        page_id: navigator.entry(intent)["route"] for intent, route, page_id, _ in IN_SCOPE_TARGETS
    } == {
        "M-01": "/workspace",
        "M-22": "/manage/products",
        "M-25": "/manage/orders",
        "R-01": "/supervise",
        "R-02": "/supervise/archives",
        "R-11": "/supervise/funds",
    }


@pytest.mark.parametrize(("intent", "route", "page_id", "roles"), IN_SCOPE_TARGETS)
def test_in_scope_intent_rejects_roles_outside_scope(intent, route, page_id, roles) -> None:
    """注册表 scope 之外的角色一律 2002：越权拦截先于跳转。"""
    forbidden = [role for role in ALL_ROLES if role not in roles]
    assert forbidden, f"{intent} 不该对全部角色开放"

    navigator = Navigator(ConfigStore())
    for role in forbidden:
        with pytest.raises(Forbidden) as excinfo:
            navigator.resolve(intent, role)
        assert excinfo.value.code == 2002


def test_legacy_intents_stay_navigable_after_alignment() -> None:
    """1.5：新增 6 条只做追加，既有意图不被挤掉（旧配置/回滚仍可用）。"""
    navigator = Navigator(ConfigStore())

    for intent, role, route in [
        ("complaint", "consumer", "/complain/create"),
        ("credit_check", "consumer", "/credit/detail"),
        ("regulator_alerts", "regulator", "/regulator/alerts"),
    ]:
        assert intent in navigator.intents()
        assert navigator.resolve(intent, role).route == route
