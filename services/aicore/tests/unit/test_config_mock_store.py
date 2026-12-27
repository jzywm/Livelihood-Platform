"""`Settings.mock_object_store_base_url`（W154）启动 fail-closed 规则的单测。

覆盖：默认 `None` 保持现状；合法基址（127.0.0.1 / localhost / [::1]、可带端口、
允许末尾单个 `/`）；非法基址（https、非回环主机、path/query/fragment/用户信息、
空串/首尾空白、非法端口）；环境组合（env=prod、provider != mock）。
隔离口径与 `test_config_startup.py` 相同：显式 `Settings(_env_file=None, ...)`、
先清空进程里的 `AICORE_*`，不碰 `get_settings()` 的进程级缓存。
"""

from __future__ import annotations

import os
from collections.abc import Mapping

import pytest
from pydantic import ValidationError

from aicore.core.config import ConfigRejected, Settings, _mock_store_base_url_violation

MOCK_STORE_ENV = "AICORE_MOCK_OBJECT_STORE_BASE_URL"
RULE_TAG = "[跨字段：mock-store]"

BASE_ENV: dict[str, str] = {
    "AICORE_MYSQL_HOST": "127.0.0.1",
    "AICORE_MYSQL_USER": "test_user",
    "AICORE_MYSQL_PASSWORD": "test_password",
    "AICORE_MYSQL_DATABASE": "aicore_test",
    "AICORE_MYSQL_POOL_SIZE": "5",
    "AICORE_MYSQL_MAX_OVERFLOW": "10",
    "AICORE_REDIS_HOST": "127.0.0.1",
    "AICORE_PROVIDER": "mock",
    "AICORE_INTERNAL_TOKEN": "test_internal_token",
    "AICORE_DAILY_QUOTA_PER_ACCOUNT": "1000",
    "AICORE_DAILY_BUDGET_TOTAL": "100000",
}


def _build(
    monkeypatch: pytest.MonkeyPatch,
    *,
    env_extra: Mapping[str, str] | None = None,
    **overrides: object,
) -> Settings:
    for name in [name for name in os.environ if name.upper().startswith("AICORE_")]:
        monkeypatch.delenv(name)
    for name, value in BASE_ENV.items():
        monkeypatch.setenv(name, value)
    for name, value in (env_extra or {}).items():
        monkeypatch.setenv(name, value)
    return Settings(_env_file=None, **overrides)


def _rejected_items(excinfo: pytest.ExceptionInfo[ValidationError]) -> list[str]:
    return list(ConfigRejected.from_validation_error(excinfo.value).items)


# ---------------------------------------------------------------------------
# 默认关闭 / 合法基址
# ---------------------------------------------------------------------------
def test_default_is_none_and_keeps_current_behavior(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = _build(monkeypatch)

    assert settings.mock_object_store_base_url is None


@pytest.mark.parametrize(
    "base_url",
    [
        "http://127.0.0.1:8083",
        "http://localhost:8083",
        "http://[::1]:8083",
        "http://127.0.0.1:8083/",
        "http://localhost",
    ],
)
def test_legal_mock_store_base_url_is_accepted(
    monkeypatch: pytest.MonkeyPatch, base_url: str
) -> None:
    settings = _build(monkeypatch, env_extra={MOCK_STORE_ENV: base_url})

    assert settings.mock_object_store_base_url == base_url


def test_env_var_maps_to_the_field(monkeypatch: pytest.MonkeyPatch) -> None:
    settings = _build(
        monkeypatch, env_extra={MOCK_STORE_ENV: "http://127.0.0.1:9099"}, env="dev"
    )

    assert settings.mock_object_store_base_url == "http://127.0.0.1:9099"


# ---------------------------------------------------------------------------
# 环境组合：env=prod / provider != mock
# ---------------------------------------------------------------------------
def test_prod_with_mock_store_is_rejected_and_collects_all_blockers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """env=prod 且 provider=mock 且设了 mock 基址：env-mock 与 mock-store 两条都列出。"""
    with pytest.raises(ValidationError) as excinfo:
        _build(
            monkeypatch,
            env_extra={
                "AICORE_ENV": "prod",
                "AICORE_INTERNAL_TOKEN": "test_internal_token_0123456789abcdef",
                MOCK_STORE_ENV: "http://127.0.0.1:8083",
            },
            internal_token="test_internal_token_0123456789abcdef",
        )
    items = _rejected_items(excinfo)
    assert any("[跨字段：env-mock]" in item or "env-mock" in item for item in items), items
    mock_store_items = [item for item in items if RULE_TAG in item]
    assert len(mock_store_items) == 1, items
    assert "生产环境不允许" in mock_store_items[0]


def test_prod_with_real_provider_and_mock_store_is_rejected_for_prod(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with pytest.raises(ValidationError) as excinfo:
        _build(
            monkeypatch,
            env_extra={
                "AICORE_ENV": "prod",
                MOCK_STORE_ENV: "http://127.0.0.1:8083",
                "AICORE_DEEPSEEK_API_KEY": "test_deepseek_placeholder",
            },
            provider="deepseek",
        )
    items = _rejected_items(excinfo)
    mock_store_items = [item for item in items if RULE_TAG in item]
    # prod 与「非 mock 通道」两条同时命中：逐条收集，一轮看到全部阻断项。
    assert len(mock_store_items) == 2, items
    assert any("生产环境不允许" in item for item in mock_store_items)
    assert any("非 mock 通道" in item for item in mock_store_items)


def test_non_mock_provider_with_mock_store_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    with pytest.raises(ValidationError) as excinfo:
        _build(
            monkeypatch,
            env_extra={MOCK_STORE_ENV: "http://127.0.0.1:8083"},
            provider="cloud_vision",
        )
    items = _rejected_items(excinfo)
    mock_store_items = [item for item in items if RULE_TAG in item]
    assert len(mock_store_items) == 1, items
    assert "非 mock 通道" in mock_store_items[0]
    assert "provider=cloud_vision" in mock_store_items[0]


# ---------------------------------------------------------------------------
# 非法基址（fail-closed，且诊断不回显原始取值）
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "base_url",
    [
        "https://127.0.0.1:8083",
        "http://10.0.0.1:8083",
        "http://0.0.0.0:8083",
        "http://example.com:8083",
        "http://127.0.0.1:8083/aicore",
        "http://127.0.0.1:8083/?x=1",
        "http://127.0.0.1:8083/#frag",
        "http://user:pass@127.0.0.1:8083",
        "http://127.0.0.1:notaport",
        "http://127.0.0.1:99999",
        "",
        "   ",
        " http://127.0.0.1:8083",
        "http://127.0.0.1:8083 ",
    ],
)
def test_illegal_mock_store_base_url_is_rejected_without_echoing_value(
    monkeypatch: pytest.MonkeyPatch, base_url: str
) -> None:
    with pytest.raises(ValidationError) as excinfo:
        _build(monkeypatch, env_extra={MOCK_STORE_ENV: base_url})
    items = _rejected_items(excinfo)
    mock_store_items = [item for item in items if RULE_TAG in item]
    assert len(mock_store_items) == 1, items
    assert "基址非法" in mock_store_items[0]
    if base_url.strip():
        assert base_url not in mock_store_items[0], "诊断信息回显了配置取值"


# ---------------------------------------------------------------------------
# 违规原因判定函数（逐条固定短语）
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    ("base_url", "expected_fragment"),
    [
        ("http://127.0.0.1:8083", None),
        ("http://localhost:8083/", None),
        ("http://[::1]:8083", None),
        ("", "为空或含首尾空白"),
        (" http://127.0.0.1:8083", "为空或含首尾空白"),
        ("https://127.0.0.1:8083", "http"),
        ("http://10.0.0.1:8083", "回环"),
        ("http://user@127.0.0.1:8083", "用户信息"),
        ("http://127.0.0.1:8083/sub", "path"),
        ("http://127.0.0.1:8083?a=1", "query"),
        ("http://127.0.0.1:8083#frag", "fragment"),
        ("http://127.0.0.1:abc", "端口"),
    ],
)
def test_mock_store_base_url_violation_phrases(
    base_url: str, expected_fragment: str | None
) -> None:
    reason = _mock_store_base_url_violation(base_url)
    if expected_fragment is None:
        assert reason is None
    else:
        assert reason is not None, f"{base_url!r} 应被拒绝"
        assert expected_fragment in reason, (base_url, reason)
