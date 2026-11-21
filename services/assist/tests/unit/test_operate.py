"""Operator：白名单安全操作一键代做 / 非白名单仅步骤卡（任务 3.3 / J-15，PDD §5.14.9）。

口径：openapi OperateResult{autoExecute, route?, highlight?, steps[], disclaimer?} 与
OperateStep{no, text, route?}；越权 2002、未映射 3006 复用跳转白名单语义。
"""

from __future__ import annotations

import pytest

from assist.core.config import ConfigStore
from assist.core.errors import Forbidden, NotFound
from assist.service.navigate import Navigator
from assist.service.operate import DISCLAIMER, OperateOutcome, Operator


def _operator(store: ConfigStore | None = None) -> Operator:
    return Operator(Navigator(store if store is not None else ConfigStore()))


def test_safe_operation_auto_executes_with_route_and_highlight() -> None:
    outcome = _operator().execute("complaint", "consumer")

    assert isinstance(outcome, OperateOutcome)
    assert outcome.auto_execute is True
    assert outcome.route == "/complain/create"
    assert outcome.highlight == "#btn-submit-complaint"
    # 一键代做已跳转并高亮目标按钮，不再下发步骤卡
    assert outcome.steps == []
    assert outcome.disclaimer == DISCLAIMER


def test_non_safe_operation_returns_steps_only() -> None:
    outcome = _operator().execute("complaint_progress", "consumer", {"orderId": "o-1"})

    assert outcome.auto_execute is False
    assert outcome.route is None
    assert outcome.highlight is None
    assert len(outcome.steps) == 2
    for step in outcome.steps:
        assert isinstance(step["no"], int)
        assert isinstance(step["text"], str) and step["text"].strip()
    # 步骤可选带该步对应路由
    assert outcome.steps[0]["route"] == "/complain/list"
    assert "route" not in outcome.steps[1]
    assert outcome.disclaimer == DISCLAIMER


def test_unmapped_intent_returns_3006() -> None:
    with pytest.raises(NotFound) as excinfo:
        _operator().execute("no_such_intent", "consumer")

    assert excinfo.value.code == 3006


def test_forbidden_role_returns_2002() -> None:
    with pytest.raises(Forbidden) as excinfo:
        _operator().execute("complaint", "regulator")

    assert excinfo.value.code == 2002


def test_entry_without_steps_falls_back_to_single_step() -> None:
    store = ConfigStore(
        {
            "assist.route.whitelist": {
                "credit_check": {
                    "route": "/credit/detail",
                    "roles": ["consumer"],
                    "need_confirm": True,
                    "confirm_text": "即将前往「信用详情」，确认跳转？",
                    "title": "信用详情",
                }
            }
        }
    )
    outcome = _operator(store).execute("credit_check", "consumer")

    assert outcome.auto_execute is False
    assert outcome.route is None
    assert outcome.steps == [
        {"no": 1, "text": "前往「信用详情」页面，按提示完成操作", "route": "/credit/detail"}
    ]
    assert outcome.disclaimer == DISCLAIMER


def test_auto_execute_flag_comes_from_config_only() -> None:
    store = ConfigStore(
        {
            "assist.route.whitelist": {
                "demo_safe": {
                    "route": "/demo/safe",
                    "roles": ["consumer"],
                    "need_confirm": True,
                    "confirm_text": "确认跳转？",
                    "title": "演示安全操作",
                    "auto_execute": True,
                    "highlight": "#btn-demo",
                }
            }
        }
    )
    outcome = _operator(store).execute("demo_safe", "consumer")

    assert outcome.auto_execute is True
    assert outcome.route == "/demo/safe"
    assert outcome.highlight == "#btn-demo"
    assert outcome.steps == []


def test_steps_keep_only_openapi_fields() -> None:
    store = ConfigStore(
        {
            "assist.route.whitelist": {
                "dirty_steps": {
                    "route": "/demo/dirty",
                    "roles": ["consumer"],
                    "need_confirm": True,
                    "confirm_text": "确认跳转？",
                    "title": "脏步骤",
                    "steps": [
                        {"no": 1, "text": "第一步", "route": "/demo/dirty", "extra": "多余字段"},
                        {"no": 2},
                        "非法行：不是对象",
                    ],
                }
            }
        }
    )
    outcome = _operator(store).execute("dirty_steps", "consumer")

    # 只保留 no/text/route（OperateStep 三字段）；缺 text 的步骤与非对象行被丢弃
    assert outcome.steps == [{"no": 1, "text": "第一步", "route": "/demo/dirty"}]
