"""core/config.py（Pydantic Settings 配置模型）的字段级契约用例。

覆盖范围（Task 2.1）：必填项不给默认值、数值边界、枚举、`extra="forbid"`、
`get_settings()` 缓存与重建、`mysql_dsn` 不含口令。

**刻意不覆盖**跨字段的「启动四条校验」（prod + mock、真实通道缺密钥等）：那是 Task 2.2。
本文件只断言字段级失败，使两类错误在测试层面也分得清——字段级失败的错误 loc 指向具体字段。

与开发者本地 `.env` 的隔离：两条路径都只让默认文件**失效**，不换成别的配置文件——
- 直接构造：显式传 `_env_file=None`；
- `get_settings()` 无构造参数：`monkeypatch.chdir(_NO_ENV_DIR)` 让相对路径 `.env` 落空。
这样「本地有 `.env`、CI 没有」两种环境下结论一致，配置来源始终是环境变量。
"""

from __future__ import annotations

import os
import re
from collections.abc import Mapping
from pathlib import Path
from typing import get_args

import pytest
from pydantic import ValidationError
from pydantic_settings import BaseSettings, SettingsConfigDict

from aicore.core.config import Env, Settings, clear_settings_cache, get_settings

# `get_settings()` 不接受构造参数，无法像直接构造那样传 `_env_file=None`，故改为切换 CWD：
# 本文件所在目录没有 `.env`，相对路径 `.env` 自然落空。
# 为什么不用 pytest 的 `tmp_path`：本项目的沙箱环境禁止在系统临时目录下建目录
# （`PermissionError: [WinError 5]`），而「切到仓库内既有的无 `.env` 目录」既能隔离又不写任何文件。
_NO_ENV_DIR = Path(__file__).resolve().parent

# `.env.example` 与字段表的一致性检查用（见 test_env_example_matches_field_names_one_to_one）。
ENV_EXAMPLE = Path(__file__).resolve().parents[2] / ".env.example"
_ENV_VAR_RE = re.compile(r"^([A-Z][A-Z0-9_]*)=", re.MULTILINE)

# 设计文档字段表逐项固化：字段被增删或改名时本用例显式失败，而不是悄悄放行。
EXPECTED_FIELDS = frozenset(
    {
        "app_name",
        "env",
        "log_level",
        "mysql_host",
        "mysql_port",
        "mysql_user",
        "mysql_password",
        "mysql_database",
        "mysql_pool_size",
        "mysql_max_overflow",
        "mysql_readonly_host",
        "mysql_readonly_port",
        "redis_host",
        "redis_port",
        "redis_db",
        "provider",
        "deepseek_api_key",
        "internal_token",
        "daily_quota_per_account",
        "daily_budget_total",
        "budget_alert_ratio",
        "budget_degrade_ratio",
        "concurrency_limit",
        "lease_ms",
        "max_retries",
        # Task 4.3 的通道护栏四项（可选、有平台定档初值，故不进 REQUIRED_FIELDS）。
        "ai_call_timeout_s",
        "provider_max_retries",
        "circuit_error_ratio",
        "circuit_cooldown_s",
        # Task 4.10 的置信度分级两项（`er.md:301` 已定档 0.9 / 0.7，可配）。
        "confidence_high",
        "confidence_medium",
        # Task 2（计划 5.1）的脱敏等待上界：文档未规定数字，故与 4.3 的四项护栏同档
        # （有默认值、可覆盖、可标定）。
        "desensitize_timeout_s",
        # 计划 5.4（Task 4）的证照有效期预警阈值：裁定 R4 定档初值 30 天，可配。
        "cert_expiring_days",
        # Task 3 修复轮 1（裁定 R26）的 OCR 任务级超时：独立定档（默认 90.0s，可覆盖），
        # 取代"从 `ai_call_timeout_s` 借用"的旧口径——后者小于通道最坏预算，会掩盖 4003。
        "ocr_task_timeout_s",
        # W154：本机 mock 对象存储替身开关（默认 None=关闭；仅本机 mock 闭环用，非真实 OSS）。
        "mock_object_store_base_url",
    }
)

# 必填字段：MUST NOT 给默认值（硬规则 1）。
# 连接池两项（Task 3.4）在列：容量是**部署决策**，给默认值等于替运维做决定，
# 且「以为配了其实没配」会表现为连接耗尽——故与其它必填项同一档。
# 只读地址两项**刻意不在列**：它们是可选能力（None = 没有独立从库），
# 若定为必填，任何单实例环境都得把主库地址再写一遍——那是形式主义而非安全。
REQUIRED_FIELDS = (
    "mysql_host",
    "mysql_user",
    "mysql_password",
    "mysql_database",
    "mysql_pool_size",
    "mysql_max_overflow",
    "redis_host",
    "provider",
    "internal_token",
    "daily_quota_per_account",
    "daily_budget_total",
)

# 基线环境（与 conftest 注入同名同值，此处独立列出，使本文件不依赖 conftest 的内部实现）。
# 不含 AICORE_ENV：`env` 的默认值 dev 本身就是要断言的内容（Task 2.2 允许 dev/test 配 mock）。
# 值一律 test_* 占位符，MUST NOT 出现真实凭据。
BASE_ENV: dict[str, str] = {
    "AICORE_MYSQL_HOST": "127.0.0.1",
    "AICORE_MYSQL_USER": "test_user",
    "AICORE_MYSQL_PASSWORD": "test_password",
    "AICORE_MYSQL_DATABASE": "aicore_test",
    # 连接池两项必填，故必须在基线里；只读地址两项**刻意不铺**：
    # 「没配从库」（None → 回落主库）是默认分支，由默认值用例与只读用例各自显式断言。
    "AICORE_MYSQL_POOL_SIZE": "5",
    "AICORE_MYSQL_MAX_OVERFLOW": "10",
    "AICORE_REDIS_HOST": "127.0.0.1",
    "AICORE_PROVIDER": "mock",
    "AICORE_INTERNAL_TOKEN": "test_internal_token",
    "AICORE_DAILY_QUOTA_PER_ACCOUNT": "1000",
    "AICORE_DAILY_BUDGET_TOTAL": "100000",
}


def _clear_aicore_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """清掉进程里已有的 `AICORE_*`（含开发者本机导出的），使用例只看到本文件铺设的值。

    `monkeypatch` 保证用例结束后还原，不会把改动留给其他用例。
    """
    for name in [name for name in os.environ if name.upper().startswith("AICORE_")]:
        monkeypatch.delenv(name)


def _apply_base_env(monkeypatch: pytest.MonkeyPatch) -> None:
    """铺一份干净的基线环境。"""
    _clear_aicore_env(monkeypatch)
    for name, value in BASE_ENV.items():
        monkeypatch.setenv(name, value)


def build_settings(
    monkeypatch: pytest.MonkeyPatch,
    *,
    env_extra: Mapping[str, str] | None = None,
    **overrides: object,
) -> Settings:
    """在干净的基线环境上构造 `Settings`，可用关键字参数覆盖任意字段。

    `_env_file=None` 是显式构造参数（控制器裁定允许）：只让 `.env` 失效，
    不指向别的配置文件——缺失项用例因此不会因本地 `.env` 恰好有值而变绿。

    `env_extra` 在铺完基线**之后**写入，顺序不能反：`_apply_base_env` 会清掉进程里
    全部 `AICORE_*`，先设的值会被它抹掉（Task 2.2 起真实通道缺密钥即拒绝启动，
    顺序错了「真实通道 + 密钥」的用例会以缺密钥的面目失败）。
    """
    _apply_base_env(monkeypatch)
    for name, value in (env_extra or {}).items():
        monkeypatch.setenv(name, value)
    return Settings(_env_file=None, **overrides)


def _isolate_get_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    """让无参数的 `get_settings()` 也脱离本地 `.env`：切到不含 `.env` 的目录。"""
    monkeypatch.chdir(_NO_ENV_DIR)
    # 隔离自检：该目录一旦出现 `.env`，隔离即失效——宁可显式失败，也不静默读本地配置。
    assert not Path(".env").exists(), f"隔离目录 {_NO_ENV_DIR} 出现 .env，缓存用例失去隔离"
    _apply_base_env(monkeypatch)


def test_is_base_settings_subclass() -> None:
    """接口契约：`Settings` 必须是 Pydantic `BaseSettings` 子类。"""
    assert issubclass(Settings, BaseSettings)


def test_field_set_matches_design_table() -> None:
    """字段集合与设计文档字段表一一对应。"""
    assert set(Settings.model_fields) == set(EXPECTED_FIELDS)


def test_env_example_matches_field_names_one_to_one() -> None:
    """`.env.example` 的 `AICORE_*` 变量与字段名一一对应（两个方向都会踩坑）。

    模板里多出未识别变量：复制成 `.env` 后直接被 `extra="forbid"` 拒绝，模板不可用；
    模板里缺少字段（尤其必填项）：复制后服务起不来。故用集合相等把两者钉在一起，
    新增字段时同步更新模板——这条用例的价值正在于此。
    """
    declared_all = set(_ENV_VAR_RE.findall(ENV_EXAMPLE.read_text(encoding="utf-8")))
    declared = {name for name in declared_all if name.startswith("AICORE_")}
    expected = {f"AICORE_{name.upper()}" for name in Settings.model_fields}

    assert declared == expected, (
        f"模板多出：{sorted(declared - expected)}；模板缺少：{sorted(expected - declared)}"
    )
    # 非本服务前缀的键同样会被 `extra="forbid"` 拒绝：dotenv 源把未被任何字段消费的键
    # 原样交给 pydantic 判为多余项。故模板里不允许出现任何非 `AICORE_` 前缀的变量。
    assert declared_all == declared, f"模板含非本服务前缀变量：{sorted(declared_all - declared)}"


@pytest.mark.parametrize("field", REQUIRED_FIELDS)
def test_required_fields_have_no_default(field: str) -> None:
    """硬规则 1：必填项 MUST NOT 有默认值（默认值会把配置错误隐藏到运行时）。"""
    assert Settings.model_fields[field].is_required(), f"{field} 被给了默认值"


def test_env_example_is_a_usable_template(monkeypatch: pytest.MonkeyPatch) -> None:
    """模板必须**能直接用**：清掉进程环境后按 `.env.example` 构造 `Settings` 必须成功。

    这条比「名字一一对应」更强：它连带校验模板里的**取值**都合法——等价于运维
    `cp .env.example .env` 之后（除真实凭据外不填任何东西）服务能起来。
    Task 3.4 的连接池两项必填、只读两项可空，四种字段类型因此在模板里各有一行可校验。
    """
    _clear_aicore_env(monkeypatch)

    settings = Settings(_env_file=ENV_EXAMPLE)

    assert settings.mysql_pool_size == 5
    assert settings.mysql_max_overflow == 10
    assert settings.mysql_readonly_host == "your_readonly_host"
    assert settings.read_target_is_primary is False


def test_model_config_pins_env_contract() -> None:
    """硬规则 2 的配置面：前缀、大小写不敏感、extra=forbid、本地 `.env` 读取。"""
    assert Settings.model_config["env_prefix"] == "AICORE_"
    assert Settings.model_config["case_sensitive"] is False
    assert Settings.model_config["extra"] == "forbid"
    assert Settings.model_config["env_file"] == ".env"
    assert Settings.model_config["env_file_encoding"] == "utf-8"


def test_defaults_are_applied_when_only_required_values_given(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """只给必填项时，其余字段取文档默认值；`env` 默认 dev、`provider` 来自环境。"""
    settings = build_settings(monkeypatch)

    assert settings.env == "dev"
    assert settings.provider == "mock"
    assert settings.app_name == "aicore"
    assert settings.log_level == "INFO"
    assert settings.mysql_port == 3306
    assert settings.mysql_pool_size == 5  # 来自环境变量（必填项：没有默认值可断言）
    assert settings.mysql_max_overflow == 10
    # 只读地址两项有默认值：None = 没有独立从库（可空字段的默认值正是「回落」本身）。
    assert settings.mysql_readonly_host is None
    assert settings.mysql_readonly_port is None
    assert settings.read_target_is_primary is True
    assert settings.redis_port == 6379
    assert settings.redis_db == 0
    assert settings.deepseek_api_key is None
    assert settings.budget_alert_ratio == 0.8
    assert settings.budget_degrade_ratio == 1.0
    assert settings.concurrency_limit == 4
    assert settings.lease_ms == 30000
    assert settings.max_retries == 3
    # Task 4.10：置信度分级阈值走 `er.md:301` 的已定档值（0.9 / 0.7）。
    assert settings.confidence_high == 0.9
    assert settings.confidence_medium == 0.7
    # 计划 5.4（Task 4）：证照有效期预警窗口的定档初值 30 天（裁定 R4）。
    assert settings.cert_expiring_days == 30
    # Task 3 修复轮 1（裁定 R26）：OCR 任务级超时的定档初值 90.0s。
    assert settings.ocr_task_timeout_s == 90.0


def test_ocr_task_timeout_setting_is_registered_and_positive(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """裁定 R26 的新配置项 `ocr_task_timeout_s`：默认 90.0、可覆盖、非正取值被拒。

    判据取**构造行为**（`Settings(...)` 真的抛 `ValidationError`）而不是读 `Field(gt=0)`
    那行字：把 `gt=0` 删掉时，只有行为判据会红（与 `desensitize_timeout_s` 同一取向）。

    **它为什么必须存在**：此前任务级超时是从单次调用超时借来的 `max(5.0, 3.0)`，
    小于通道最坏预算（默认 ≈ 61s）⇒ 任务级超时先响、`4003` 被 `5002` 掩盖。
    "这个值与最坏预算的关系"由 `tests/api/test_ocr_pipeline.py` 的判据从
    `provider/guard.py` 现算后断言；本条只钉"旋钮存在、默认值有出处、非法取值被拒"。
    """
    field = Settings.model_fields["ocr_task_timeout_s"]
    assert field.default == 90.0, (
        f"默认值应为 90.0（R26：≥ 通道最坏预算 61s + 脱敏上界 3s + 余量），实际 {field.default}"
    )
    assert not field.is_required(), "可标定项必须有默认值，否则每个部署都被迫写一个数"

    assert build_settings(monkeypatch, ocr_task_timeout_s=0.0001).ocr_task_timeout_s == 0.0001, (
        "合法取值必须可覆盖默认值"
    )
    for bad in (0, -1.0):
        with pytest.raises(ValidationError) as excinfo:
            build_settings(monkeypatch, ocr_task_timeout_s=bad)
        assert [err["loc"] for err in excinfo.value.errors()] == [("ocr_task_timeout_s",)], (
            f"{bad!r} 必须是**字段级**错误并点名该字段：0 或负数等于关掉/立刻超时，"
            f"正常任务会被全部判超时（5002）"
        )


def test_cert_expiring_days_is_configurable_and_rejects_negative_values(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """计划 5.4 的预警阈值：可从环境覆盖、`0` 合法（关掉提前预警）、负值字段级拒绝。

    为什么要专门守负值：`ocr_match.evaluate_match` 是纯函数、不读配置，
    配置层是**唯一**能拦住「预警带为负」的地方。漏拦的后果不是报错而是
    一段没有意义的窗口（负带为空），而运营以为自己配了「提前 N 天预警」。
    """
    overridden = build_settings(
        monkeypatch, env_extra={"AICORE_CERT_EXPIRING_DAYS": "60"}
    )
    assert overridden.cert_expiring_days == 60

    # 0 = 关掉提前预警（证照只判有效 / 过期）——合法配置，MUST NOT 被当成配错。
    assert build_settings(monkeypatch, cert_expiring_days=0).cert_expiring_days == 0

    with pytest.raises(ValidationError) as excinfo:
        build_settings(monkeypatch, cert_expiring_days=-1)
    assert [err["loc"] for err in excinfo.value.errors()] == [("cert_expiring_days",)], (
        "负阈值必须是**字段级**错误并点名该字段，而不是让服务带着它起来"
    )


def test_confidence_thresholds_reject_a_reversed_pair(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """`confidence_medium > confidence_high` → 拒绝启动（跨字段规则 `confidence-order`）。

    与 `budget_degrade_ratio < budget_alert_ratio` 同一档：两个字段各自都在 `[0, 1]` 内，
    字段级校验看不出它们**相对**错了；而反序的后果是"中档区间变空 + `high` 以下一段被判成
    HIGH"——运营以为改了中档线，实际得到了另一个档位表，现场没有任何信号。

    只测"反序被拒"不够，故同时断言**相等是允许的**（`medium == high` ⇒ MEDIUM 档为空，
    是一个可表达的取舍），以及**正序被接受**（否则这条规则可能只是"任何组合都拒"）。
    """
    _clear_aicore_env(monkeypatch)
    for name, value in BASE_ENV.items():
        monkeypatch.setenv(name, value)

    with pytest.raises(ValidationError) as excinfo:
        build_settings(
            monkeypatch,
            env_extra={"AICORE_CONFIDENCE_HIGH": "0.7", "AICORE_CONFIDENCE_MEDIUM": "0.9"},
        )
    assert "confidence-order" in str(excinfo.value), (
        f"反序的两条阈值必须被跨字段规则拦下并点名：{excinfo.value}"
    )

    # 相等：允许（MEDIUM 档为空是合法取舍）。
    equal = build_settings(
        monkeypatch,
        env_extra={"AICORE_CONFIDENCE_HIGH": "0.8", "AICORE_CONFIDENCE_MEDIUM": "0.8"},
    )
    assert equal.confidence_high == equal.confidence_medium == 0.8

    # 正序：接受。
    normal = build_settings(
        monkeypatch,
        env_extra={"AICORE_CONFIDENCE_HIGH": "0.95", "AICORE_CONFIDENCE_MEDIUM": "0.6"},
    )
    assert (normal.confidence_high, normal.confidence_medium) == (0.95, 0.6)


@pytest.mark.parametrize("missing", REQUIRED_FIELDS)
def test_missing_required_field_is_rejected(
    monkeypatch: pytest.MonkeyPatch, missing: str
) -> None:
    """必填项缺失 → `ValidationError`，且错误必须点名缺失的那一项。"""
    _clear_aicore_env(monkeypatch)
    for name, value in BASE_ENV.items():
        if name != f"AICORE_{missing.upper()}":
            monkeypatch.setenv(name, value)

    with pytest.raises(ValidationError) as excinfo:
        Settings(_env_file=None)

    errors = excinfo.value.errors()
    assert (missing,) in [err["loc"] for err in errors], (
        f"{missing} 缺失必须被判为必填缺失，实际错误：{errors}"
    )
    assert missing in str(excinfo.value), "错误信息里必须看得到缺失的字段名（供运维排查）"


# 真实通道的占位密钥（MUST NOT 使用真实密钥）。注入方式只能是 `build_settings(env_extra=...)`：
# 先 `monkeypatch.setenv` 再调 `build_settings` 等于没设——后者会先清空全部 `AICORE_*`
# （原实现正是这样，于是「真实通道 + 密钥」的用例其实一个密钥都没给，直到 Task 2.2
# 的规则 2「真实通道缺密钥即拒绝启动」落地才暴露出来）。
DEEPSEEK_KEY_ENV: dict[str, str] = {"AICORE_DEEPSEEK_API_KEY": "test_deepseek_placeholder"}


def test_guard_source_is_inert_without_env_prefix(monkeypatch: pytest.MonkeyPatch) -> None:
    """`_UnknownEnvVarSource` 的两条自我保护：不提供字段值；无前缀时不产出任何键。

    两条分支在正常路径上不可达（前缀恒为 `AICORE_`），但不能删：前缀若被改空，
    环境里**所有**变量都会被判成多余项，服务将完全无法启动；而若本源开始提供字段值，
    取值优先级会被悄悄改变。故用直接调用把这两条边界钉住。
    """
    from aicore.core.config import _UnknownEnvVarSource

    class _NoPrefixSettings(Settings):
        model_config = SettingsConfigDict(env_prefix="")

    monkeypatch.setenv("UNRELATED_VARIABLE", "value")
    source = _UnknownEnvVarSource(_NoPrefixSettings)

    assert source() == {}
    assert source.get_field_value(Settings.model_fields["app_name"], "app_name") == (
        None,
        "app_name",
        False,
    )


def test_unknown_prefixed_env_var_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    """硬规则 2：写了不存在的 `AICORE_*` 环境变量必须报错，而非默默忽略。

    实现说明（也是本用例的存在理由）：pydantic-settings 2.15 的 `EnvSettingsSource`
    只遍历已知字段，`os.environ` 中的未识别变量会被**静默忽略**；config.py 因此追加了一个
    只产出「未识别 `AICORE_*`」的 settings source，由 `extra="forbid"` 判定。本用例断言的
    正是这条链路，而不只是 `model_config["extra"]` 的取值。
    """
    _apply_base_env(monkeypatch)
    monkeypatch.setenv("AICORE_NOT_A_REAL_SETTING", "typo")

    with pytest.raises(ValidationError) as excinfo:
        Settings(_env_file=None)

    errors = excinfo.value.errors()
    extra_errors = [err for err in errors if err["type"] == "extra_forbidden"]
    assert extra_errors, f"未识别变量必须判为多余项，实际错误：{errors}"
    assert any("not_a_real_setting" in str(err["loc"][0]).lower() for err in extra_errors), (
        f"错误必须点名未识别的变量，实际：{extra_errors}"
    )


def test_unknown_unprefixed_env_var_is_ignored(monkeypatch: pytest.MonkeyPatch) -> None:
    """边界：`extra="forbid"` 只管本服务的 `AICORE_` 前缀变量，不得误伤无关环境变量。"""
    expected = build_settings(monkeypatch)
    monkeypatch.setenv("SOME_UNRELATED_VARIABLE", "value")

    assert Settings(_env_file=None).mysql_host == expected.mysql_host


def test_unknown_constructor_kwarg_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    """构造函数路径同样受 `extra="forbid"` 管辖（Pydantic 内建行为，一并钉住）。"""
    with pytest.raises(ValidationError) as excinfo:
        build_settings(monkeypatch, not_a_real_field="typo")

    assert ("not_a_real_field",) in [err["loc"] for err in excinfo.value.errors()]


def test_lowercase_env_var_is_honoured(monkeypatch: pytest.MonkeyPatch) -> None:
    """`case_sensitive=False`：全小写的 `aicore_mysql_user` 同样生效。"""
    _clear_aicore_env(monkeypatch)
    for name, value in BASE_ENV.items():
        if name != "AICORE_MYSQL_USER":
            monkeypatch.setenv(name, value)
    monkeypatch.setenv("aicore_mysql_user", "test_lower_user")

    assert Settings(_env_file=None).mysql_user == "test_lower_user"


INVALID_BOUNDS: tuple[tuple[str, object], ...] = (
    ("mysql_port", 0),
    ("mysql_port", 70000),
    ("mysql_pool_size", 0),
    ("mysql_max_overflow", -1),
    ("mysql_readonly_port", 0),
    ("mysql_readonly_port", 70000),
    ("redis_port", 0),
    ("redis_port", 70000),
    ("redis_db", -1),
    ("daily_quota_per_account", 0),
    ("daily_budget_total", 0),
    ("budget_alert_ratio", 0),
    ("budget_alert_ratio", 1.5),
    ("budget_degrade_ratio", 0),
    ("budget_degrade_ratio", 1.5),
    ("concurrency_limit", 0),
    ("lease_ms", 0),
    ("max_retries", -1),
    # Task 2（计划 5.1）：脱敏等待上界 `gt=0` —— 0 与负数都必须被字段级拒绝。
    ("desensitize_timeout_s", 0),
    ("desensitize_timeout_s", -1.0),
    # Task 3 修复轮 1（裁定 R26）：任务级超时同样 `gt=0` —— 0 等价于"立刻超时"。
    ("ocr_task_timeout_s", 0),
    ("ocr_task_timeout_s", -1.0),
    ("internal_token", ""),
)


@pytest.mark.parametrize(("field", "value"), INVALID_BOUNDS)
def test_invalid_bound_values_are_rejected(
    monkeypatch: pytest.MonkeyPatch, field: str, value: object
) -> None:
    """越界值必须在字段级被拒绝，且错误 loc 指向该字段。"""
    with pytest.raises(ValidationError) as excinfo:
        build_settings(monkeypatch, **{field: value})

    locs = [err["loc"] for err in excinfo.value.errors()]
    assert (field,) in locs, f"{field}={value!r} 必须被字段级边界拒绝，实际错误：{locs}"


VALID_BOUNDS: tuple[tuple[str, object], ...] = (
    ("mysql_port", 1),
    ("mysql_port", 65535),
    ("mysql_pool_size", 1),
    ("mysql_max_overflow", 0),
    # 只读端口必须**与只读主机成对**：单配端口会被 `readonly-pair` 跨字段规则拒绝
    # （控制者裁定，理由见 test_readonly_port_without_host_is_rejected），
    # 故边界值用例同时在 `env_extra` 里补上主机，验的仍是"端口边界被接受"这件事。
    ("mysql_readonly_port", 1),
    ("mysql_readonly_port", 65535),
    ("redis_port", 1),
    ("redis_port", 65535),
    ("redis_db", 0),
    ("daily_quota_per_account", 1),
    ("daily_budget_total", 1),
    ("budget_alert_ratio", 0.0001),
    ("budget_alert_ratio", 0.9999),
    ("budget_degrade_ratio", 1.0),
    ("concurrency_limit", 1),
    ("lease_ms", 1),
    ("max_retries", 0),
    # 严格大于 0：最小的合法取值（`gt` 而非 `ge`，故 0 不在合法侧、由上面的用例守着）。
    ("desensitize_timeout_s", 0.0001),
    # 同上：R26 的任务级超时也是 `gt`，故 0 不在合法侧。
    ("ocr_task_timeout_s", 0.0001),
    ("internal_token", "x"),
)


@pytest.mark.parametrize(("field", "value"), VALID_BOUNDS)
def test_boundary_values_are_accepted(
    monkeypatch: pytest.MonkeyPatch, field: str, value: object
) -> None:
    """边界值必须被接受——防止把 `ge`/`le` 写成 `gt`/`lt` 这类「偏严」错误。

    `mysql_readonly_port` 的两条会额外带上只读主机：该端口不能单独配置
    （`readonly-pair` 跨字段规则，见 `test_readonly_port_without_host_is_rejected`），
    但"端口边界是否被接受"这件事仍要被验到，故把配对项补齐而不是删掉这两条。
    """
    extra = {"mysql_readonly_host": "10.20.30.40"} if field == "mysql_readonly_port" else {}
    settings = build_settings(monkeypatch, **{field: value}, **extra)

    assert getattr(settings, field) == value


@pytest.mark.parametrize("provider", ["mock", "deepseek", "cloud_vision", "cloud_ocr"])
def test_provider_accepts_each_channel(monkeypatch: pytest.MonkeyPatch, provider: str) -> None:
    """四个通道枚举值都必须被接受（构造参数优先级高于注入的 `AICORE_PROVIDER`）。"""
    settings = build_settings(monkeypatch, env_extra=DEEPSEEK_KEY_ENV, provider=provider)

    assert settings.provider == provider


def test_provider_rejects_unknown_channel(monkeypatch: pytest.MonkeyPatch) -> None:
    """未知通道必须被枚举拒绝，且错误指向 `provider`。"""
    with pytest.raises(ValidationError) as excinfo:
        build_settings(monkeypatch, provider="openai")

    assert ("provider",) in [err["loc"] for err in excinfo.value.errors()]


@pytest.mark.parametrize(
    ("env", "provider", "real_channel"),
    [
        ("dev", "mock", False),
        ("test", "mock", False),
        # prod 用「真实通道 + 密钥」这一合法生产组合，避免与 Task 2.2 的生产规则相互干扰。
        ("prod", "deepseek", True),
    ],
)
def test_env_accepts_dev_test_prod(
    monkeypatch: pytest.MonkeyPatch, env: str, provider: str, real_channel: bool
) -> None:
    """`env` 接受 dev / test / prod 三值。"""
    # 走 `env_extra` 而不是先 `setenv`：`build_settings` 会先清空全部 `AICORE_*`。
    extra = DEEPSEEK_KEY_ENV if real_channel else None
    settings = build_settings(monkeypatch, env_extra=extra, env=env, provider=provider)

    assert settings.env == env


def test_env_rejects_unknown_value(monkeypatch: pytest.MonkeyPatch) -> None:
    """`env` 之外的取值必须被拒绝（如 staging）。"""
    with pytest.raises(ValidationError) as excinfo:
        build_settings(monkeypatch, env="staging")

    assert ("env",) in [err["loc"] for err in excinfo.value.errors()]


def test_env_alias_is_dev_test_prod() -> None:
    """`Env` 类型别名恰为三值字面量（Task 2.2 的跨字段规则复用该别名）。

    `type Env = ...`（PEP 695）的值需经 `__value__` 取回：Python 3.14 实测
    `get_args(Env)` 返回空元组，直接对别名取 args 会得到一条恒真的空断言。
    """
    assert set(get_args(Env.__value__)) == {"dev", "test", "prod"}


def test_get_settings_returns_same_instance(monkeypatch: pytest.MonkeyPatch) -> None:
    """`get_settings()` 带缓存：重复调用返回**同一实例**。"""
    _isolate_get_settings(monkeypatch)
    clear_settings_cache()
    try:
        first = get_settings()

        assert get_settings() is first
    finally:
        # 缓存是进程级状态，用例结束必须清掉，避免影响其他用例。
        clear_settings_cache()


def test_clear_settings_cache_rebuilds_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """`clear_settings_cache()` 后必须真的重建：只有「对象不是同一个」不足以证明重读了环境。"""
    _isolate_get_settings(monkeypatch)
    clear_settings_cache()
    try:
        first = get_settings()
        assert first.mysql_user == "test_user"

        monkeypatch.setenv("AICORE_MYSQL_USER", "test_user_after_clear")
        assert get_settings() is first, "缓存期内必须复用旧实例"
        assert get_settings().mysql_user == "test_user", "缓存期内不应重读环境"

        clear_settings_cache()
        second = get_settings()
        assert second is not first
        assert second.mysql_user == "test_user_after_clear", "重建后必须读到新的环境值"
    finally:
        clear_settings_cache()


def test_mysql_dsn_names_target_without_password(monkeypatch: pytest.MonkeyPatch) -> None:
    """`mysql_dsn` 可安全写日志：含 host / user / database，MUST NOT 含口令。"""
    dsn = build_settings(monkeypatch).mysql_dsn

    assert "127.0.0.1" in dsn
    assert "test_user" in dsn
    assert "aicore_test" in dsn
    assert "3306" in dsn
    assert "test_password" not in dsn, f"DSN 泄漏了口令：{dsn}"


def test_mysql_dsn_does_not_change_with_password(monkeypatch: pytest.MonkeyPatch) -> None:
    """阴性对照：只改口令，DSN 必须逐字不变——证明口令没有以任何形式进入该串。"""
    first = build_settings(monkeypatch)
    monkeypatch.setenv("AICORE_MYSQL_PASSWORD", "test_password_rotated")
    second = Settings(_env_file=None)

    assert second.mysql_password == "test_password_rotated"
    assert second.mysql_dsn == first.mysql_dsn


# ---------------------------------------------------------------------------
# 只读（从库）地址（Task 3.4）：可空、回落只认 None、回落必须「看得见」
# ---------------------------------------------------------------------------


def test_readonly_address_is_optional_and_falls_back_to_primary(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """未配只读地址时只读目标就是主库，且**回落事实可断言**（`read_target_is_primary`）。

    这条属性是给日志与自检用的：本机只有一个实例，回落是常态，
    MUST NOT 把「回落主库」说成（或让调用方误以为）「已分离」。
    """
    settings = build_settings(monkeypatch)

    assert settings.read_target_is_primary is True
    assert settings.mysql_read_host == settings.mysql_host
    assert settings.mysql_read_port == settings.mysql_port
    # 只读 DSN 与主库 DSN 在「没配从库」时逐字相同——这正是回落的形式化表达。
    assert settings.mysql_read_dsn == settings.mysql_dsn


def test_readonly_address_overrides_the_read_target(monkeypatch: pytest.MonkeyPatch) -> None:
    """配了只读地址就按其取值：host / port 与主库不同，且回落标志为 False。"""
    settings = build_settings(
        monkeypatch, mysql_readonly_host="10.20.30.40", mysql_readonly_port=3307
    )

    assert settings.read_target_is_primary is False
    assert settings.mysql_read_host == "10.20.30.40"
    assert settings.mysql_read_port == 3307
    assert settings.mysql_read_dsn != settings.mysql_dsn
    assert "10.20.30.40" in settings.mysql_read_dsn
    assert "3307" in settings.mysql_read_dsn


def test_readonly_port_without_host_is_rejected(monkeypatch: pytest.MonkeyPatch) -> None:
    """只配只读端口、不配只读主机 → **拒绝启动**（控制者裁定，取代"端口生效"）。

    这里原本断言的是「端口与地址各自独立回落，单独配端口 MUST NOT 被静默丢弃」，
    其论证（`[跨字段：readonly-pair]` 落地时重写过这条用例）是：
    「落到『主库 host + 指定端口』是个错配置，但静默忽略端口更糟」——**该论证成立**，
    但它只看了两个选项。还有第三个：**既不静默忽略、也不去连错地址，而是明确拒绝**。

    裁定理由（三条，逐条可核）：
    1. 「主库地址 + 非默认端口」**没有任何部署会要这个连接**；
       它最可能的原因是"想配从库却漏了 host"。
    2. 静默接受的实际后果是**运行期连不上**，而根因（漏配 host）在日志里看不出来；
       拒绝则把"漏配"变成启动期一句话，运维一轮就能定位。
    3. 代价极小：多写一行配置。

    **仍然保持"不静默忽略"的原则**——拒绝本身就是最强的"不忽略"。
    注意与「只配 host」的区别：那个组合**合法**（同端口不同主机的从库是常见拓扑），
    由 `test_readonly_address_overrides_the_read_target` 覆盖（它配了 host 与 port，
    断言只读端口取到配置值）；「只配 host、端口回落主库」则由
    `test_readonly_address_is_optional_and_falls_back_to_primary` 的端口口径间接守住。
    """
    with pytest.raises(ValidationError) as excinfo:
        build_settings(monkeypatch, mysql_readonly_port=3307)

    errors = excinfo.value.errors()
    assert errors[0]["loc"] == (), "配对约束是跨字段规则，loc 应为空元组"
    assert "[跨字段：readonly-pair]" in errors[0]["msg"]
    # 消息必须点出"要怎么改"，而不只是"不行"
    assert "AICORE_MYSQL_READONLY_HOST" in errors[0]["msg"]


@pytest.mark.parametrize("blank", ["", "   "])
def test_blank_readonly_host_is_rejected_at_construction(
    monkeypatch: pytest.MonkeyPatch, blank: str
) -> None:
    """空串 / 纯空白 MUST NOT 被当成「没配从库」：构造期即判为字段级错误。

    与 `None` 的区别是刻意的：`None` 是「没有独立从库」，空串是「配了但配错了」。
    静默回落会让配错重新表现为「看起来正常」。
    """
    with pytest.raises(ValidationError) as excinfo:
        build_settings(monkeypatch, mysql_readonly_host=blank)

    errors = excinfo.value.errors()
    assert ("mysql_readonly_host",) in [err["loc"] for err in errors], (
        f"空串必须被判为 mysql_readonly_host 的字段级错误，实际：{errors}"
    )
    assert "不是写一个空值" in str(excinfo.value) or "是两回事" in str(excinfo.value), (
        f"错误信息必须说清「空串 ≠ 没配」，实际：{excinfo.value}"
    )


def test_blank_readonly_host_is_rejected_even_when_validation_is_bypassed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """绕过构造校验（`model_copy` 不校验）后，派生属性仍 MUST NOT 静默回落。

    字段校验器只管「构造 Settings」这条路径；`model_copy(update=...)` / 直接改属性
    都不经过它。若属性侧只按 `is None` 判断，空串就会悄悄变成「回落主库」——
    配错重新表现为正常。故两条路径各判一次。
    """
    clean = build_settings(monkeypatch)
    bypassed = clean.model_copy(update={"mysql_readonly_host": "  "})

    with pytest.raises(ValueError, match="回落只认 None"):
        _ = bypassed.mysql_read_host


def test_mysql_read_dsn_names_the_read_target_without_password(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """只读 DSN 与主库 DSN 同口径：含 host / user / database，MUST NOT 含口令。"""
    dsn = build_settings(monkeypatch, mysql_readonly_host="10.20.30.40").mysql_read_dsn

    assert "10.20.30.40" in dsn
    assert "test_user" in dsn
    assert "aicore_test" in dsn
    assert "test_password" not in dsn, f"只读 DSN 泄漏了口令：{dsn}"


def test_mysql_read_dsn_does_not_change_with_password(monkeypatch: pytest.MonkeyPatch) -> None:
    """阴性对照：只改口令，只读 DSN 同样逐字不变。"""
    first = build_settings(monkeypatch, mysql_readonly_host="10.20.30.40")
    monkeypatch.setenv("AICORE_MYSQL_PASSWORD", "test_password_rotated")
    second = Settings(_env_file=None, mysql_readonly_host="10.20.30.40")

    assert second.mysql_password == "test_password_rotated"
    assert second.mysql_read_dsn == first.mysql_read_dsn
