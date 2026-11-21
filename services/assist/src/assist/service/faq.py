"""FAQ 规则库：规则优先命中（design G3），字段对齐 er.md §6.10 与 faq-knowledge-base.md。"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

from assist.core.logging import get_audit_logger, log_event

# Nacos 配置键族（README §4.3），from_config 只按该键取值，不 import 配置实现
CONFIG_KEY = "assist.faq.rules"


@dataclass(frozen=True)
class FaqRule:
    """一条 FAQ 条目：key 唯一，patterns 为口语化匹配模式，source 必填用于追溯。"""

    key: str
    patterns: tuple[str, ...]
    answer: str
    roles: tuple[str, ...]
    source: str


@dataclass(frozen=True)
class FaqHit:
    """命中结果：命中的规则与实际匹配到的模式（便于埋点与复盘）。"""

    rule: FaqRule
    matched_pattern: str


DEFAULT_RULES: tuple[FaqRule, ...] = (
    FaqRule(
        key="complaint_how_to",
        patterns=("怎么投诉", "投诉一家店要走什么流程", "投诉流程"),
        answer=(
            "1) 进入「我要投诉」→ 2) 选商户 → 3) 选类别（含「未成年人违规进入」）→ 4) 附证据提交；"
            "提交后可在「我的投诉」看进度，平台 48h 内处理。以页面为准。"
        ),
        roles=("consumer",),
        source="PDD §5.5.2 投诉直达流程（D-02）",
    ),
    FaqRule(
        key="realname_how_to",
        patterns=("怎么实名", "实名流程", "实名认证怎么做"),
        answer=("1) 进入「账户与实名」→ 2) 填写身份证信息 → 3) 完成人脸核验。以页面为准。"),
        roles=("worker", "merchant"),
        source="PDD §5.1 账户与实名（I1）",
    ),
    FaqRule(
        key="qr_verify_how_to",
        patterns=("怎么扫码验真", "扫码验真怎么用", "怎么验真"),
        answer=("1) 打开「扫码验真」→ 2) 扫商品一物一码 → 3) 查看溯源链路与断链提示。以页面为准。"),
        roles=("consumer", "merchant"),
        source="PDD §5.6 扫码验真（T3）",
    ),
)


#: 已定义角色集合（faq-knowledge-base.md §2）；条目 roles 只能取自这里
ALLOWED_ROLES = frozenset({"consumer", "merchant", "supplier", "worker", "regulator"})

#: source 必须是可定位的平台文档/页面前缀（delta R5 / faq-knowledge-base §5）
SOURCE_PREFIXES = ("PDD", "PRD", "§", "docs/", "页面")

#: 答案上限（faq-knowledge-base §5：≤300 字）
MAX_ANSWER_CHARS = 300

_EXTERNAL_LINK_TOKENS = ("http://", "https://", "www.")


def _normalize(text: str) -> str:
    return "".join(text.split()).lower()


def _as_tuple(value) -> tuple[str, ...]:
    if value is None:
        return ()
    if isinstance(value, str):
        return (value.strip(),) if value.strip() else ()
    return tuple(str(item).strip() for item in value if str(item).strip())


def _is_locatable_source(source: str) -> bool:
    """source 必须带 § 或页面路径，且以平台文档/页面前缀开头（delta R5）。"""

    if not source.startswith(SOURCE_PREFIXES):
        return False
    return "§" in source or "/" in source


def _has_external_link(text: str) -> bool:
    """禁止外链：答案与来源都不得出现 http(s) 或 www 域名。"""

    lowered = text.lower()
    return any(token in lowered for token in _EXTERNAL_LINK_TOKENS)


def _rule_from_row(row) -> FaqRule | None:
    """解析并校验一条配置条目；任一硬性条件不满足即拒绝（不抛异常）。

    校验口径（delta R5 / faq-knowledge-base §5）：
    - key / question_pattern / roles / answer / source 必填；
    - roles ⊆ 已定义五角色且非空；
    - source 以 PDD/PRD/§/docs/页面 开头，且含 § 或页面路径；
    - answer 与 source 均禁外链（http(s)/www）；
    - answer 必须含「以页面为准」，且 ≤300 字。
    """

    if not isinstance(row, dict):
        return None
    key = str(row.get("key") or "").strip()
    patterns = _as_tuple(row.get("question_pattern"))
    roles = _as_tuple(row.get("roles"))
    answer = str(row.get("answer") or "").strip()
    source = str(row.get("source") or "").strip()
    if not (key and patterns and roles and answer and source):
        return None
    if not set(roles) <= ALLOWED_ROLES:
        return None
    if not _is_locatable_source(source):
        return None
    if _has_external_link(source) or _has_external_link(answer):
        return None
    if "以页面为准" not in answer:
        return None
    if len(answer) > MAX_ANSWER_CHARS:
        return None
    return FaqRule(key=key, patterns=patterns, answer=answer, roles=roles, source=source)


def _rows_of(value) -> tuple:
    """配置族取值归一为行序列。

    只有 list/tuple 才是合法承载（er.md §6.10 的数组）；字符串/映射/数字都视作坏配置，
    直接回退内置条目——启动期不该因为一个错误类型抛 TypeError。
    """
    if isinstance(value, (list, tuple)):
        return tuple(value)
    return ()


def _audit(event: str, count: int) -> None:
    """装载/回退留痕：只带条目数，不带任何规则内容（审计通道不含对话与知识库正文）。"""
    log_event(get_audit_logger(), event, count=count)


class FaqLibrary:
    def __init__(self, rules: Iterable[FaqRule] = DEFAULT_RULES) -> None:
        self._rules = tuple(rules)

    @classmethod
    def from_config(cls, store) -> "FaqLibrary":
        """从配置源装载；store 只需实现 get(key, default)（鸭子类型）。

        配置缺失、坏配置或全量非法时回退内置条目并写审计，避免规则库空转导致问答
        直接落到 LLM（design G13）。每次装载都留一条 `faq_rules_loaded` 审计（含
        `faq_rules_fallback`），审计只带 count，不含条目内容。
        """
        rows = _rows_of(store.get(CONFIG_KEY, None))
        rules = []
        rejected = 0
        for row in rows:
            rule = _rule_from_row(row)
            if rule is None:
                rejected += 1
                continue
            rules.append(rule)
        if rejected:
            _audit("faq_rules_rejected", rejected)
        if rules:
            _audit("faq_rules_loaded", len(rules))
            return cls(rules=rules)
        _audit("faq_rules_fallback", len(DEFAULT_RULES))
        return cls()

    def keys(self) -> tuple[str, ...]:
        """当前规则库的条目键（快捷卡一致性校验等只读用途）。"""
        return tuple(rule.key for rule in self._rules)

    def has_key(self, key: str) -> bool:
        """条目键是否存在（配置热更新后用于判断某张卡是否仍有 FAQ 映射）。"""
        return any(rule.key == key for rule in self._rules)

    def match(self, text: str, role: str) -> FaqHit | None:
        """角色准入后按模式子串匹配；同一文本命中多条时取条目顺序靠前者。"""
        normalized = _normalize(text)
        if not normalized:
            return None
        for rule in self._rules:
            if role not in rule.roles:
                continue
            for pattern in rule.patterns:
                pattern_normalized = _normalize(pattern)
                if pattern_normalized and pattern_normalized in normalized:
                    return FaqHit(rule=rule, matched_pattern=pattern)
        return None

    def __len__(self) -> int:
        return len(self._rules)
