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
