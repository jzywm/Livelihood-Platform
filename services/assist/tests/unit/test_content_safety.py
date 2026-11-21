"""内容安全：本地词表 + 未成年加严 + 未知年龄仅敏感品类加严（主 spec R1 核心场景）。"""

from __future__ import annotations

import inspect

from assist.core.config import ConfigStore
from assist.core.content_safety import (
    DEFAULT_TERMS,
    MINOR_SENSITIVE_CATEGORIES,
    MINOR_TERMS,
    ContentSafety,
    SafetyResult,
    load_baseline_terms,
)
from assist.port.content_safety import ContentSafetyPort
from assist.port.profile import MinorProfile
from assist.provider.mock_profile import MockProfile


def _store(**switches) -> ConfigStore:
    """switches 族覆盖：只带内容安全相关键，其余键缺失按未配置处理。"""
    values = {"content_safety_external": False, "content_safety_terms": []}
    values.update(switches)
    return ConfigStore({"assist.switches": values})


async def test_normal_text_is_not_blocked() -> None:
    safety = ContentSafety()

    result = await safety.check("帮我看看这个商户的信用分", minor=False, age_known=True)

    assert isinstance(result, SafetyResult)
    assert result.blocked is False
    assert result.reason is None
    assert result.strict is False


async def test_base_term_blocks() -> None:
    safety = ContentSafety()

    result = await safety.check(f"这里有{DEFAULT_TERMS[0]}", minor=False, age_known=True)

    assert result.blocked is True
    assert result.reason


async def test_minor_flag_tightens_and_blocks_minor_terms() -> None:
    safety = ContentSafety()

    clean = await safety.check("帮我看看流程", minor=True, age_known=True)
    assert clean.strict is True
    assert clean.blocked is False

    hit = await safety.check(f"这里有{MINOR_TERMS[0]}", minor=True, age_known=True)
    assert hit.strict is True
    assert hit.blocked is True
    assert hit.reason


async def test_minor_terms_not_applied_to_adults() -> None:
    safety = ContentSafety()

    result = await safety.check(f"这里有{MINOR_TERMS[0]}", minor=False, age_known=True)

    assert result.strict is False
    assert result.blocked is False


async def test_unknown_age_with_sensitive_category_is_strict() -> None:
    safety = ContentSafety()

    result = await safety.check("附近有什么娱乐场所", minor=False, age_known=False, categories=["娱乐"])

    assert result.strict is True
    assert result.blocked is False


async def test_unknown_age_with_sensitive_category_blocks_minor_terms() -> None:
    safety = ContentSafety()

    result = await safety.check(
        f"这里有{MINOR_TERMS[0]}", minor=False, age_known=False, categories=["酒类"]
    )

    assert result.strict is True
    assert result.blocked is True


async def test_unknown_age_with_ordinary_category_stays_normal() -> None:
    # 主 spec R1：标识缺失时不得因年龄未知拒绝普通问答
    safety = ContentSafety()

    result = await safety.check("食材怎么保存", minor=False, age_known=False, categories=["食材"])

    assert result.strict is False
    assert result.blocked is False


def test_minor_sensitive_categories_are_fixed_by_spec() -> None:
    assert MINOR_SENSITIVE_CATEGORIES == frozenset({"娱乐", "网吧", "医美", "酒类"})


async def test_external_channel_respects_switch() -> None:
    calls: list[str] = []

    class _External:
        async def check(self, text: str) -> bool:
            calls.append(text)
            return True

    off = ContentSafety(external=_External(), external_enabled=False)
    assert (await off.check("普通文本", minor=False)).blocked is False
    assert calls == []

    on = ContentSafety(external=_External(), external_enabled=True)
    blocked = await on.check("普通文本", minor=False)
    assert blocked.blocked is True
    assert blocked.reason
    assert calls == ["普通文本"]


async def test_profile_identifier_missing_only_tightens_sensitive_categories() -> None:
    # 主 spec R1 端到端形状：PROFILE 未返回标识 → 娱乐加严、食材照常
    profile = MockProfile(mapping={"acc-minor": MinorProfile(minor=True, age_band="10-13")})
    safety = ContentSafety()

    minor_account = await profile.minor_profile("acc-minor")
    assert minor_account.minor is True
    assert minor_account.age_band == "10-13"

    unknown = await profile.minor_profile("acc-unknown")
    assert unknown == MinorProfile(minor=False, age_band=None)

    entertainment = await safety.check(
        "附近有什么娱乐场所", minor=unknown.minor, age_known=unknown.age_band is not None, categories=["娱乐"]
    )
    ingredients = await safety.check(
        "食材怎么保存", minor=unknown.minor, age_known=unknown.age_band is not None, categories=["食材"]
    )

    assert entertainment.strict is True
    assert entertainment.blocked is False
    assert ingredients.strict is False
    assert ingredients.blocked is False
    assert profile.requests == ["acc-minor", "acc-unknown"]


async def test_external_failure_degrades_to_local_terms() -> None:
    class _Broken:
        async def check(self, text: str) -> bool:
            raise RuntimeError("外部通道不可用")

    safety = ContentSafety(external=_Broken(), external_enabled=True)

    assert (await safety.check("普通文本", minor=False)).blocked is False
    assert (await safety.check(DEFAULT_TERMS[1], minor=False)).blocked is True


# --------------------------------------------------------------------------
# 9.4 真实介质：词表从 assist.switches 装载、外部通道可注入端口
# --------------------------------------------------------------------------


def test_content_safety_port_exposes_async_check() -> None:
    assert hasattr(ContentSafetyPort, "check")
    assert inspect.iscoroutinefunction(ContentSafetyPort.check)


async def test_from_config_uses_configured_terms() -> None:
    safety = ContentSafety.from_config(
        _store(content_safety_terms=["配置违规甲", " 配置违规乙 "])
    )

    blocked = await safety.check("这里有配置违规甲", minor=False)
    assert blocked.blocked is True
    assert blocked.reason == "LOCAL_TERM:配置违规甲"
    # 非空配置词表覆盖基线：基线词不再拦截
    assert (await safety.check(f"这里有{DEFAULT_TERMS[0]}", minor=False)).blocked is False


async def test_from_config_empty_terms_falls_back_to_baseline() -> None:
    baseline = load_baseline_terms()
    for terms in ([], None):
        safety = ContentSafety.from_config(_store(content_safety_terms=terms))
        result = await safety.check(f"这里有{baseline[0]}", minor=False)
        assert result.blocked is True, f"terms={terms!r} 应回退基线词表"
        assert result.reason.startswith("LOCAL_TERM:")


async def test_from_config_missing_switches_family_falls_back_to_baseline() -> None:
    class _EmptyStore:
        def get(self, key: str, default: object = None) -> object:
            return default

    safety = ContentSafety.from_config(_EmptyStore())
    assert safety.external_enabled is False
    assert (await safety.check(f"这里有{load_baseline_terms()[0]}", minor=False)).blocked is True


def test_baseline_lexicon_is_packaged_and_categorized() -> None:
    """9.4 本地基线词库：随包发布、非空、覆盖五大类。"""
    terms = load_baseline_terms()

    assert len(terms) >= 30
    assert len(set(terms)) == len(terms), "基线词条不得重复"
    assert "网络赌博" in terms
    assert "未成年吸烟" in terms


async def test_baseline_lexicon_blocks_real_term() -> None:
    safety = ContentSafety(terms=load_baseline_terms())

    result = await safety.check("有人拉我网络赌博", minor=False)

    assert result.blocked is True
    assert result.reason == "LOCAL_TERM:网络赌博"


async def test_from_config_reads_external_switch_and_accepts_port() -> None:
    calls: list[str] = []

    class _External:
        async def check(self, text: str) -> bool:
            calls.append(text)
            return True

    off = ContentSafety.from_config(_store(content_safety_external=False), external=_External())
    assert (await off.check("普通文本", minor=False)).blocked is False
    assert calls == []

    on = ContentSafety.from_config(_store(content_safety_external=True), external=_External())
    result = await on.check("普通文本", minor=False)
    assert result.blocked is True
    assert result.reason == "EXTERNAL"
    assert calls == ["普通文本"]


async def test_from_config_external_failure_still_blocks_by_local_terms() -> None:
    class _Broken:
        async def check(self, text: str) -> bool:
            raise RuntimeError("外部通道不可用")

    safety = ContentSafety.from_config(
        _store(content_safety_external=True, content_safety_terms=["配置违规甲"]),
        external=_Broken(),
    )

    assert (await safety.check("普通文本", minor=False)).blocked is False
    blocked = await safety.check("这里有配置违规甲", minor=False)
    assert blocked.blocked is True
    assert blocked.reason == "LOCAL_TERM:配置违规甲"


async def test_from_config_keeps_minor_tightening() -> None:
    safety = ContentSafety.from_config(_store(content_safety_terms=["配置违规甲"]))

    adult = await safety.check(f"这里有{MINOR_TERMS[0]}", minor=False)
    assert adult.strict is False and adult.blocked is False

    minor = await safety.check(f"这里有{MINOR_TERMS[0]}", minor=True)
    assert minor.strict is True
    assert minor.blocked is True
