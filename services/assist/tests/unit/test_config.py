"""任务 1.4：五族键配置装载、热更新与变更留痕。

口径来源：`services/assist/docs/README.md` §4.3（五个键名）、`er.md` §5.5/§6.8/§6.9/§6.10
（热更新 + 变更留痕、路由与快捷卡与 FAQ 字段）、`design.md` G6（route 只在配置里）。
"""

from __future__ import annotations

from dataclasses import FrozenInstanceError
from datetime import datetime

import pytest

from assist.core.config import (
    CONFIG_KEYS,
    DEFAULTS,
    ConfigStore,
    Settings,
    build_config_store,
    load_settings,
    resolve_recommend_rate_limit,
)

# 五族键（README §4.3）——下面多处复用，改动即为契约变更。
FIVE_KEYS = {
    "assist.route.whitelist",
    "assist.quick-actions",
    "assist.faq.rules",
    "assist.recommend.weights",
    "assist.switches",
}

# faq-knowledge-base.md §2 的角色枚举。
ROLES = {"consumer", "merchant", "supplier", "worker", "regulator"}


# --------------------------------------------------------------------------
# 五族键与缺省值
# --------------------------------------------------------------------------


def test_config_keys_are_exactly_five_families():
    """CONFIG_KEYS 恰好是 README §4.3 的五个键，且每个键带中文说明。"""
    assert set(CONFIG_KEYS) == FIVE_KEYS
    for key, description in CONFIG_KEYS.items():
        assert isinstance(description, str) and description.strip(), key


def test_defaults_cover_every_config_key():
    """DEFAULTS 与 CONFIG_KEYS 一一对应：不少键、不多键。"""
    assert set(DEFAULTS) == FIVE_KEYS


def test_route_whitelist_default_contract():
    """路线白名单：每项含 route/roles/need_confirm；route 为平台内页、不外链。"""
    routes = DEFAULTS["assist.route.whitelist"]
    assert routes, "白名单不能为空，否则任何意图都只能回 3006"
    assert "complaint" in routes

    for intent, entry in routes.items():
        assert set(entry) >= {"route", "roles", "need_confirm", "confirm_text"}, intent
        assert entry["route"].startswith("/"), f"{intent} 的路由必须是平台内页相对路径"
        assert "://" not in entry["route"], f"{intent} 的路由不得指向外链"
        assert isinstance(entry["need_confirm"], bool), intent
        assert set(entry["roles"]) <= ROLES, intent
        assert entry["roles"], f"{intent} 至少要有一个可跳转角色"

    assert routes["complaint"]["route"] == "/complain/create"
    assert routes["complaint"]["need_confirm"] is True
    assert routes["complaint"]["confirm_text"]


def test_quick_actions_default_contract():
    """快捷操作卡：key/label/intent/roles 齐备，角色限定在已定义枚举内。"""
    actions = DEFAULTS["assist.quick-actions"]
    assert isinstance(actions, list) and actions

    for action in actions:
        assert set(action) >= {"key", "label", "intent", "roles"}
        assert action["label"].strip()
        assert set(action["roles"]) <= ROLES, action["key"]
        assert action["roles"], f"{action['key']} 角色不可用则永不下发，缺省值里没有意义"


def test_faq_rules_default_contract():
    """FAQ 规则库：至少 1 条，字段对齐 er.md §6.10，答案标注「以页面为准」、来源非外链。"""
    rules = DEFAULTS["assist.faq.rules"]
    assert isinstance(rules, list) and rules

    for rule in rules:
        assert set(rule) >= {"key", "question_pattern", "answer", "roles", "source"}
        assert rule["question_pattern"], rule["key"]
        assert "以页面为准" in rule["answer"], rule["key"]
        assert set(rule["roles"]) <= ROLES, rule["key"]
        assert rule["roles"], rule["key"]
        assert "http://" not in rule["source"] and "https://" not in rule["source"]
        # 热更新留痕字段（faq-knowledge-base.md §3）
        datetime.fromisoformat(rule["updated_at"])


def test_recommend_weights_default_contract():
    """推荐权重：信用 40 / 溯源 30 / 价格 20 / 好评 10，信用分阈值 80（er.md §5.7）。"""
    weights = DEFAULTS["assist.recommend.weights"]
    assert weights == {
        "credit": 40,
        "trace": 30,
        "price": 20,
        "review": 10,
        "credit_threshold": 80,
    }
    assert sum(weights[k] for k in ("credit", "trace", "price", "review")) == 100


def test_switches_default_contract():
    """开关族：LLM 可用性、内容安全外部通道、未成年敏感品类、限流阈值。"""
    switches = DEFAULTS["assist.switches"]
    assert switches["llm_enabled"] is True
    assert switches["content_safety_external"] is False
    assert switches["minor_categories"] == ["娱乐", "网吧", "医美", "酒类"]
    assert switches["rate_limit_max"] == 10
    assert switches["rate_limit_window_seconds"] == 60
    assert switches["recommend_rate_limit_max"] == 60
    assert switches["recommend_rate_limit_window_seconds"] == 60


def test_recommend_rate_limit_defaults_to_sixty_per_minute_and_matches_gateway():
    """推荐读路径单列配额：缺省 60/60，不严于网关 recommend 档，也不与 AI 档共桶。"""
    switches = DEFAULTS["assist.switches"]
    assert switches["recommend_rate_limit_max"] == 60
    assert switches["recommend_rate_limit_window_seconds"] == 60
    assert switches["recommend_rate_limit_max"] != switches["rate_limit_max"]


def test_resolve_recommend_rate_limit_reads_configured_values():
    assert resolve_recommend_rate_limit(
        {"recommend_rate_limit_max": 120, "recommend_rate_limit_window_seconds": 30}
    ) == (120, 30, ())
    assert resolve_recommend_rate_limit({"recommend_rate_limit_max": "90"}) == (
        90,
        60,
        ("recommend_rate_limit_window_seconds:missing",),
    )


@pytest.mark.parametrize("max_value", [None, 0, -1, "abc", "", True, 1.5])
def test_resolve_recommend_rate_limit_invalid_max_falls_back_to_sixty(max_value):
    """非法/缺失值逐项回落 60/60，并返回 issues 供装配层记 WARN。"""
    switches = {"recommend_rate_limit_max": max_value, "recommend_rate_limit_window_seconds": 60}
    max_requests, window_seconds, issues = resolve_recommend_rate_limit(switches)
    assert (max_requests, window_seconds) == (60, 60)
    assert issues, "非法配置必须留下可告警的 issues"
    assert not any(key.startswith("recommend_rate_limit_window_seconds") for key in issues)


def test_resolve_recommend_rate_limit_missing_switches_falls_back_to_sixty():
    assert resolve_recommend_rate_limit(None) == (
        60,
        60,
        (
            "recommend_rate_limit_max:missing",
            "recommend_rate_limit_window_seconds:missing",
        ),
    )
    assert resolve_recommend_rate_limit({}) == (
        60,
        60,
        (
            "recommend_rate_limit_max:missing",
            "recommend_rate_limit_window_seconds:missing",
        ),
    )


# --------------------------------------------------------------------------
# load_settings：环境变量装载与非法值回退
# --------------------------------------------------------------------------


def test_load_settings_defaults_when_env_empty():
    """空环境变量映射 → 全部取缺省，不抛异常。"""
    settings = load_settings({})

    assert settings.env == "local"
    assert settings.log_level == "INFO"
    assert settings.redis_url == "redis://127.0.0.1:6379/3"
    assert settings.nacos_enabled is False
    assert settings.nacos_server == "127.0.0.1:8848"
    assert settings.nacos_namespace == "assist"
    assert settings.llm_model == "deepseek-chat"
    assert settings.llm_timeout_seconds == 3.0
    assert isinstance(settings.llm_timeout_seconds, float)
    assert settings.rate_limit_max == 10
    assert settings.rate_limit_window_seconds == 60
    assert settings.recommend_rate_limit_max == 60
    assert settings.recommend_rate_limit_window_seconds == 60
    assert settings.internal_token == ""


def test_load_settings_reads_and_coerces_env():
    """合法环境变量按类型转换：bool / int / float / str。"""
    settings = load_settings(
        {
            "ASSIST_ENV": "prod",
            "ASSIST_LOG_LEVEL": "DEBUG",
            "ASSIST_REDIS_URL": "redis://10.0.0.5:6379/1",
            "ASSIST_NACOS_ENABLED": "true",
            "ASSIST_NACOS_SERVER": "nacos:8848",
            "ASSIST_NACOS_NAMESPACE": "assist-prod",
            "ASSIST_LLM_BASE_URL": "https://llm.internal",
            "ASSIST_LLM_API_KEY": "sk-test",
            "ASSIST_LLM_MODEL": "deepseek-reasoner",
            "ASSIST_LLM_TIMEOUT_SECONDS": "7.5",
            "ASSIST_RATE_LIMIT_MAX": "20",
            "ASSIST_RATE_LIMIT_WINDOW_SECONDS": "30",
            "ASSIST_RECOMMEND_RATE_LIMIT_MAX": "75",
            "ASSIST_RECOMMEND_RATE_LIMIT_WINDOW_SECONDS": "45",
            "ASSIST_INTERNAL_TOKEN": "token-x",
        }
    )

    assert settings.env == "prod"
    assert settings.log_level == "DEBUG"
    assert settings.nacos_enabled is True
    assert settings.llm_timeout_seconds == 7.5
    assert settings.rate_limit_max == 20
    assert settings.rate_limit_window_seconds == 30
    assert settings.recommend_rate_limit_max == 75
    assert settings.recommend_rate_limit_window_seconds == 45
    assert settings.internal_token == "token-x"


@pytest.mark.parametrize(("raw", "expected"), [("abc", 60), ("", 60), ("0", 60), ("-3", 60)])
def test_load_settings_recommend_rate_limit_invalid_falls_back(raw, expected):
    settings = load_settings({"ASSIST_RECOMMEND_RATE_LIMIT_MAX": raw})
    assert settings.recommend_rate_limit_max == expected


@pytest.mark.parametrize(("raw", "expected"), [("abc", 60), ("0", 60), ("-3", 60)])
def test_load_settings_recommend_rate_limit_window_invalid_falls_back(raw, expected):
    settings = load_settings({"ASSIST_RECOMMEND_RATE_LIMIT_WINDOW_SECONDS": raw})
    assert settings.recommend_rate_limit_window_seconds == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("abc", 10),
        ("", 10),
        ("0", 10),
        ("-3", 10),
    ],
)
def test_load_settings_rate_limit_max_invalid_falls_back(raw, expected):
    """限流阈值非法（非整数 / 空 / 非正）→ 回退缺省，不抛异常。"""
    settings = load_settings({"ASSIST_RATE_LIMIT_MAX": raw})
    assert settings.rate_limit_max == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("abc", 60),
        ("0", 60),
        ("-1", 60),
    ],
)
def test_load_settings_rate_limit_window_invalid_falls_back(raw, expected):
    settings = load_settings({"ASSIST_RATE_LIMIT_WINDOW_SECONDS": raw})
    assert settings.rate_limit_window_seconds == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("abc", 3.0),
        ("0", 3.0),
        ("-2.5", 3.0),
    ],
)
def test_load_settings_timeout_invalid_falls_back(raw, expected):
    settings = load_settings({"ASSIST_LLM_TIMEOUT_SECONDS": raw})
    assert settings.llm_timeout_seconds == expected
    assert isinstance(settings.llm_timeout_seconds, float)


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("maybe", False),
        ("", False),
        ("TRUE", True),
        ("1", True),
        ("off", False),
        ("yes", True),
    ],
)
def test_load_settings_nacos_enabled_bool_parsing(raw, expected):
    """布尔项只认白名单词；非法词回退缺省（False），不抛异常。"""
    assert load_settings({"ASSIST_NACOS_ENABLED": raw}).nacos_enabled is expected


def test_settings_is_frozen():
    """Settings 不可变：装载后不会被业务代码就地改写。"""
    settings = load_settings({})
    with pytest.raises(FrozenInstanceError):
        settings.rate_limit_max = 99  # type: ignore[misc]


def test_settings_has_no_unexpected_fields():
    """字段集合与契约一致，防止悄悄新增没人管的配置项。"""
    assert set(Settings.__dataclass_fields__) == {
        "env",
        "log_level",
        "redis_url",
        "nacos_enabled",
        "nacos_server",
        "nacos_namespace",
        "nacos_group",
        "nacos_interval_seconds",
        "rabbitmq_url",
        "audit_log_path",
        "llm_base_url",
        "llm_api_key",
        "llm_model",
        "llm_timeout_seconds",
        "rate_limit_max",
        "rate_limit_window_seconds",
        "recommend_rate_limit_max",
        "recommend_rate_limit_window_seconds",
        "internal_token",
    }


# --------------------------------------------------------------------------
# 1.5：白名单缺省路由对齐 apps/pc 注册表的 6 条 in-scope 页面（design.md D10）
# --------------------------------------------------------------------------

#: 注册表 `assistantWhitelist=true` 且 `delivery='in-scope'` 的 6 条 PC 主线页面
#: （apps/pc/src/routes/registry.ts：M-01 / M-22 / M-25 / R-01 / R-02 / R-11）。
#: 路径必须逐字一致，否则前端 `findAssistantTarget(route, role)` 全部拒绝。
IN_SCOPE_WHITELIST: dict[str, tuple[str, list[str]]] = {
    "workspace": ("/workspace", ["merchant", "supplier"]),
    "products": ("/manage/products", ["merchant", "supplier"]),
    "orders": ("/manage/orders", ["merchant", "supplier"]),
    "supervise_home": ("/supervise", ["regulator"]),
    "supervise_archives": ("/supervise/archives", ["regulator"]),
    "supervise_funds": ("/supervise/funds", ["regulator"]),
}

#: A 阶段之前已有的 8 条意图：保留不删（兼容既有运营配置与回滚）。
LEGACY_WHITELIST_INTENTS = {
    "complaint",
    "complaint_progress",
    "credit_check",
    "merchant_profile",
    "trace_check",
    "wallet",
    "realname",
    "regulator_alerts",
}


def test_route_whitelist_drops_nothing_legacy():
    """1.5：新增 6 条只做「追加」，既有 8 条一条不删（回滚只需撤掉新增条目）。"""
    routes = DEFAULTS["assist.route.whitelist"]
    assert LEGACY_WHITELIST_INTENTS <= set(routes)


@pytest.mark.parametrize(
    ("intent", "route", "roles"),
    [(intent, *value) for intent, value in IN_SCOPE_WHITELIST.items()],
)
def test_in_scope_whitelist_paths_match_registry(intent, route, roles):
    """1.5：6 条 in-scope 意图的路径/角色与 apps/pc 注册表逐字一致（D10）。"""
    entry = DEFAULTS["assist.route.whitelist"][intent]

    assert entry["route"] == route
    assert entry["roles"] == roles
    # 跳转前二次确认保持既有缺省；非安全操作不得一键代做
    assert entry["need_confirm"] is True
    assert entry["auto_execute"] is False
    # 标题与确认文案都要是中文且含页面名，否则前端只能弹空/无信息的确认框
    assert entry["title"].strip()
    assert not entry["title"].isascii()
    assert entry["title"] in entry["confirm_text"]


def test_in_scope_whitelist_has_exactly_six_aligned_routes():
    """1.5：6 条 in-scope 路由齐全，且不夹带注册表之外的路径（白名单不猜路径）。"""
    routes = DEFAULTS["assist.route.whitelist"]
    assert len(routes) == len(LEGACY_WHITELIST_INTENTS) + len(IN_SCOPE_WHITELIST)

    in_scope_paths = {
        entry["route"] for intent, entry in routes.items() if intent in IN_SCOPE_WHITELIST
    }
    assert in_scope_paths == {path for path, _ in IN_SCOPE_WHITELIST.values()}


# --------------------------------------------------------------------------
# ConfigStore：读取、快照、热更新与变更留痕
# --------------------------------------------------------------------------


def test_config_store_get_and_snapshot_from_defaults():
    store = ConfigStore()
    assert store.get("assist.recommend.weights")["credit"] == 40
    assert set(store.snapshot()) == FIVE_KEYS
    assert store.changes() == []
    assert store.get("assist.不存在", "fallback") == "fallback"


def test_config_store_accepts_overrides_at_construction():
    store = ConfigStore({"assist.switches": {"llm_enabled": False}})
    assert store.get("assist.switches")["llm_enabled"] is False
    # 未覆盖的族仍取缺省
    assert store.get("assist.route.whitelist")["complaint"]["route"] == "/complain/create"


def test_config_store_snapshot_is_isolated_from_callers():
    """快照/读取不得把内部状态交出去：调用方改了返回值不能影响配置。"""
    store = ConfigStore()
    snapshot = store.snapshot()
    snapshot["assist.route.whitelist"]["complaint"]["route"] = "/hacked"

    assert store.get("assist.route.whitelist")["complaint"]["route"] == "/complain/create"

    fetched = store.get("assist.route.whitelist")
    fetched["complaint"]["route"] = "/hacked-2"
    assert store.get("assist.route.whitelist")["complaint"]["route"] == "/complain/create"


def test_reload_applies_new_value_and_records_change():
    """热更新：reload 后不重启即可读到新值，且留痕含 key/old/new/at。"""
    store = ConfigStore()
    assert "supplier_onboard" not in DEFAULTS["assist.route.whitelist"]
    new_routes = {
        **DEFAULTS["assist.route.whitelist"],
        "supplier_onboard": {
            "route": "/supplier/onboard",
            "roles": ["supplier"],
            "need_confirm": True,
            "confirm_text": "即将前往「供应商入驻」，确认跳转？",
            "title": "供应商入驻",
        },
    }

    records = store.reload({"assist.route.whitelist": new_routes})

    # 热更新：不重启即生效（新意图立刻可按新映射跳转）
    assert store.get("assist.route.whitelist")["supplier_onboard"]["route"] == "/supplier/onboard"
    assert len(records) == 1

    record = records[0]
    assert set(record) == {"key", "old", "new", "at"}
    assert record["key"] == "assist.route.whitelist"
    assert "supplier_onboard" not in record["old"]
    assert "supplier_onboard" in record["new"]
    assert record["at"].endswith("Z")
    datetime.fromisoformat(record["at"])
    assert store.changes() == records


def test_reload_with_same_value_records_nothing():
    """同值热更新（Nacos 重复推送同一版本）不产生留痕。"""
    store = ConfigStore()
    assert store.reload(dict(DEFAULTS)) == []
    assert store.changes() == []


def test_reload_family_is_whole_value_and_other_families_untouched():
    """族即整体值：一次推送带的是该族全量（Nacos 按 dataId 全量下发），不做族内深合并。

    深合并能让「删掉一个意图」永远生效不了，故族内整体替换；族间互不影响——只推一族时
    另外四族保持原值。
    """
    store = ConfigStore()
    store.reload({"assist.switches": {"llm_enabled": False}})

    assert store.get("assist.switches") == {"llm_enabled": False}
    assert store.get("assist.faq.rules") == DEFAULTS["assist.faq.rules"]
    assert store.get("assist.route.whitelist") == DEFAULTS["assist.route.whitelist"]


def test_reload_change_history_accumulates_in_order():
    """留痕按发生顺序累积，后一条的 old 即前一条的 new（可回放）。"""
    store = ConfigStore()
    store.reload({"assist.recommend.weights": {**DEFAULTS["assist.recommend.weights"], "credit": 50}})
    store.reload({"assist.recommend.weights": {**DEFAULTS["assist.recommend.weights"], "credit": 60}})

    history = store.changes()
    assert [r["new"]["credit"] for r in history] == [50, 60]
    assert [r["old"]["credit"] for r in history] == [40, 50]
    assert store.get("assist.recommend.weights")["credit"] == 60


def test_reload_ignores_unknown_keys():
    """非五族键不装载也不留痕：热更新回调拿到整段配置载荷时不得污染本服务配置。"""
    store = ConfigStore()
    records = store.reload({"assist.unknown.key": {"x": 1}})

    assert records == []
    assert store.get("assist.unknown.key", "absent") == "absent"
    assert set(store.snapshot()) == FIVE_KEYS


# --------------------------------------------------------------------------
# build_config_store：环境变量兜底，配置中心优先
# --------------------------------------------------------------------------


def test_build_config_store_seeds_switches_from_settings():
    """限流阈值只有一处口径：未下发 switches 时取 ASSIST_* 环境变量值。"""
    store = build_config_store(load_settings({"ASSIST_RATE_LIMIT_MAX": "5"}))

    assert store.get("assist.switches")["rate_limit_max"] == 5
    assert build_config_store().get("assist.switches")["rate_limit_max"] == 10
    assert store.changes() == []


def test_build_config_store_seeds_recommend_limits_from_settings():
    store = build_config_store(
        load_settings(
            {
                "ASSIST_RECOMMEND_RATE_LIMIT_MAX": "90",
                "ASSIST_RECOMMEND_RATE_LIMIT_WINDOW_SECONDS": "30",
            }
        )
    )
    switches = store.get("assist.switches")
    assert switches["recommend_rate_limit_max"] == 90
    assert switches["recommend_rate_limit_window_seconds"] == 30


def test_build_config_store_reload_overrides_settings_baseline():
    """配置中心下发的 switches 覆盖环境变量兜底值（配置中心优先），并留痕。"""
    store = build_config_store(load_settings({"ASSIST_RATE_LIMIT_MAX": "5"}))
    records = store.reload({"assist.switches": {"rate_limit_max": 3}})

    assert store.get("assist.switches")["rate_limit_max"] == 3
    assert records[0]["old"]["rate_limit_max"] == 5


# --------------------------------------------------------------------------
# 9.6 / 9.4 缺省配置追加契约：payroll 卡下线、入驻 FAQ 补齐、内容安全词表就位
# --------------------------------------------------------------------------


def test_quick_actions_drop_payroll_card():
    """9.6：payroll 卡下线（无 navigate / FAQ 映射，属死链卡）。"""
    actions = DEFAULTS["assist.quick-actions"]
    assert "payroll" not in {action["key"] for action in actions}
    assert "operate_payroll" not in {action["intent"] for action in actions}


def test_merchant_onboard_faq_entry_contract():
    """9.6：merchant_onboard 补一条可发布口径的 FAQ 条目（faq-knowledge-base §3/§5）。"""
    rules = {rule["key"]: rule for rule in DEFAULTS["assist.faq.rules"]}
    rule = rules["merchant_onboard_how"]

    assert {"怎么入驻", "入驻流程", "开店要什么"} <= set(rule["question_pattern"])
    assert "以页面为准" in rule["answer"]
    assert rule["roles"] == ["merchant"]
    assert rule["source"] == "PDD §5.2 商户入驻（A1）"
    assert rule["status"] == "LIVE"
    assert rule["version"] == 1
    assert rule["reviewer"].strip()
    datetime.fromisoformat(rule["updated_at"])


def test_merchant_onboard_card_points_at_faq_entry():
    """9.6：卡片的 intent 指向真实存在的 FAQ 条目键，而不是悬空的 faq_ 前缀。"""
    cards = {action["key"]: action for action in DEFAULTS["assist.quick-actions"]}
    faq_keys = {rule["key"] for rule in DEFAULTS["assist.faq.rules"]}

    assert cards["merchant_onboard"]["intent"] in faq_keys


def test_switches_expose_content_safety_terms_baseline():
    """9.4：词表挂在既有 switches 族（不新增第六族键），缺省空 list 由 from_config 回退。"""
    assert DEFAULTS["assist.switches"]["content_safety_terms"] == []


# --------------------------------------------------------------------------
# 1.3：PROFILE 内部读缺省路径（C-14 / E-36）与缺令牌启动告警
#
# 说明：`_build_profile_port` 只装配适配器（构造 InternalHttpClient/HttpProfile），
# 不发任何网络请求，故这里的用例都是纯装配断言，不依赖真实 PROFILE。
# --------------------------------------------------------------------------


def _profile_env(**overrides: str) -> dict[str, str]:
    """构造一份独立的环境映射，避免用例之间经 os.environ 串味。"""
    base = {"ASSIST_PROFILE_BASE_URL": "http://127.0.0.1:8088"}
    base.update(overrides)
    return base


def test_profile_port_path_constant_matches_contract():
    """路径缺省值即 C-14 / E-36 登记的 `/profile/internal/profile`（GET 与 POST 同路径）。"""
    from assist.api.deps import PROFILE_INTERNAL_PATH

    assert PROFILE_INTERNAL_PATH == "/profile/internal/profile"


def test_profile_port_default_path_is_contract_path(monkeypatch):
    """未设置 `ASSIST_PROFILE_PATH` → 取契约路径，不落到旧的 `/internal/profile`。"""
    from assist.api.deps import _build_profile_port
    from assist.provider.http_profile import HttpProfile

    # 宿主 shell 若设了该变量会经 `_env` 兜底进来，先清掉才是真正的「未设置」
    monkeypatch.delenv("ASSIST_PROFILE_PATH", raising=False)
    port = _build_profile_port(load_settings({}), _profile_env())

    assert isinstance(port, HttpProfile)
    # HttpProfile 不对外暴露路径，只能读内部字段（调用形状与字段兼容逻辑未动）
    assert port._path == "/profile/internal/profile"


def test_profile_port_explicit_path_is_not_overridden():
    """部署显式注入的路径优先：代码缺省不得覆盖既有显式配置。"""
    from assist.api.deps import _build_profile_port
    from assist.provider.http_profile import HttpProfile

    port = _build_profile_port(
        load_settings({}), _profile_env(ASSIST_PROFILE_PATH="/profile/internal/custom")
    )

    assert isinstance(port, HttpProfile)
    assert port._path == "/profile/internal/custom"


def test_profile_port_blank_path_falls_back_to_contract_path():
    """显式置空视同未配置（环境变量留空是「没填」），回退契约路径。"""
    from assist.api.deps import _build_profile_port

    port = _build_profile_port(load_settings({}), _profile_env(ASSIST_PROFILE_PATH=""))

    assert port._path == "/profile/internal/profile"


def test_profile_port_uses_mock_without_base_url():
    """未配地址 = 不启用 HTTP 适配器，回退 MockProfile，且不产生缺令牌告警。"""
    from assist.api.deps import _build_profile_port
    from assist.provider.mock_profile import MockProfile

    port = _build_profile_port(load_settings({}), {"ASSIST_PROFILE_BASE_URL": ""})

    assert isinstance(port, MockProfile)


def test_profile_port_warns_when_base_url_set_but_token_missing(caplog):
    """地址非空 + 内部令牌为空 → 启动 WARNING，说明内部读会因缺令牌失败。"""
    import logging

    from assist.api.deps import _build_profile_port

    settings = load_settings({})  # internal_token 缺省为空
    assert settings.internal_token == ""

    with caplog.at_level(logging.WARNING, logger="assist.api.deps"):
        _build_profile_port(settings, _profile_env())

    warnings = [
        record
        for record in caplog.records
        if record.name == "assist.api.deps" and record.levelno == logging.WARNING
    ]
    assert warnings, "地址已配但令牌为空必须告警，否则内部读静默降级成「没有画像」"
    event = warnings[0]
    assert getattr(event, "event", "") == "assist.profile_port.missing_internal_token"
    # 告警给出最终路径便于定位，但不得携带令牌字段（令牌值本身一律不进日志）
    assert getattr(event, "path", "") == "/profile/internal/profile"
    assert not hasattr(event, "internal_token")
    assert not hasattr(event, "token")


def test_profile_port_quiet_when_internal_token_present(caplog):
    """令牌已注入 → 不告警（正常联调配置不该刷 WARNING）。"""
    import logging

    from assist.api.deps import _build_profile_port
    from assist.provider.http_profile import HttpProfile

    settings = load_settings({"ASSIST_INTERNAL_TOKEN": "it-token"})

    with caplog.at_level(logging.WARNING, logger="assist.api.deps"):
        port = _build_profile_port(settings, _profile_env())

    assert isinstance(port, HttpProfile)
    warnings = [
        record
        for record in caplog.records
        if record.name == "assist.api.deps" and record.levelno >= logging.WARNING
    ]
    assert warnings == []


def test_profile_port_logs_final_path_and_adapter(caplog, monkeypatch):
    """design.md「Risks」：启动日志可见最终路径与是否启用 HTTP 适配器。"""
    import logging

    from assist.api.deps import _build_profile_port

    monkeypatch.delenv("ASSIST_PROFILE_PATH", raising=False)
    with caplog.at_level(logging.INFO, logger="assist.api.deps"):
        _build_profile_port(load_settings({}), _profile_env())
    http_ready = [
        r
        for r in caplog.records
        if getattr(r, "event", "") == "assist.profile_port.ready"
    ]
    assert http_ready and http_ready[-1].adapter == "http"
    assert http_ready[-1].path == "/profile/internal/profile"

    caplog.clear()
    with caplog.at_level(logging.INFO, logger="assist.api.deps"):
        _build_profile_port(load_settings({}), {"ASSIST_PROFILE_BASE_URL": ""})
    mock_ready = [
        r
        for r in caplog.records
        if getattr(r, "event", "") == "assist.profile_port.ready"
    ]
    assert mock_ready and mock_ready[-1].adapter == "mock"
