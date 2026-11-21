"""快捷操作卡目录（任务 3.2 / 9.6 / J-15，er.md §6.9）。

按登录角色下发：条目 roles 不含当前角色即不下发（角色不可用不下发，spec 与 §6.9 同口径）。
与白名单一样，卡片只在配置里——新增一张卡只改配置，且每次调用重读，热更新即生效。

## 死链防护（tasks.md 9.6）

每张卡的 `intent` 必须至少能被一条执行通道解析：`navigate`（白名单意图）、
`faq`（FAQ 条目键）、`operate`（一键代做意图）、`chat`（对话侧意图，如 recommend）。
解析器由组合根注入（`resolvers`），本模块不 import 配置实现、也不自己拼通道语义。

- `resolvers=None`：保持旧行为（不校验，全部下发）——用于未装配解析器的调用方；
- 解析不到的卡**不下发**，并写审计 `quick_action_invalid`（只带 key/intent/reason，
  不含用户内容）；坏卡不得让启动或请求失败；
- `invalid()` 供启动校验/排查一次性列出全部死链卡。
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from assist.core.logging import get_audit_logger, log_event

#: 快捷卡配置键族（README §4.3）
CONFIG_KEY = "assist.quick-actions"

#: 审计事件名（tasks.md 9.6）
INVALID_EVENT = "quick_action_invalid"


@dataclass(frozen=True)
class QuickAction:
    """一张快捷操作卡：字段与 openapi QuickAction 一一对应。"""

    key: str
    label: str
    intent: str
    icon: str | None


def _as_text(value) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _as_roles(value) -> tuple[str, ...]:
    """roles 归一：字符串视作单角色，其余可迭代值逐个转字符串。"""
    if value is None:
        return ()
    if isinstance(value, str):
        return (value.strip(),) if value.strip() else ()
    return tuple(str(item).strip() for item in value if str(item).strip())


def _normalize_resolvers(
    resolvers: Mapping[str, Iterable[str]] | None,
) -> dict[str, frozenset[str]] | None:
    """把各通道的意图集合固化为 frozenset（生成器只消费一次，不能每次请求重读）。"""
    if resolvers is None:
        return None
    normalized: dict[str, frozenset[str]] = {}
    for channel, intents in resolvers.items():
        if intents is None:
            continue
        if isinstance(intents, str):
            normalized[str(channel)] = frozenset({intents})
            continue
        normalized[str(channel)] = frozenset(str(item) for item in intents)
    return normalized


class QuickActionCatalog:
    """卡片目录：配置驱动、按角色过滤、按解析器校验意图是否有落点。"""

    def __init__(
        self,
        config,
        resolvers: Mapping[str, Iterable[str]] | None = None,
    ) -> None:
        """config 只需实现 get(key, default)（鸭子类型），通常即 ConfigStore。

        resolvers 形如 `{"navigate": {...}, "faq": {...}, "chat": {"recommend"}}`；
        为 None 时不做死链校验（旧行为）。
        """
        self._config = config
        if resolvers is not None and not isinstance(resolvers, Mapping):
            # 契约是 Mapping；拿到别的形状时按「未提供解析器」处理，启动不因装配错误失败
            resolvers = None
        self._resolvers = _normalize_resolvers(resolvers)
        #: 已审计过的 (key, intent)：请求内反复读配置不重复刷审计
        self._reported: set[tuple[str, str]] = set()

    def _rows(self) -> list:
        raw = self._config.get(CONFIG_KEY, [])
        return raw if isinstance(raw, list) else []

    def _cards(self) -> list[tuple[QuickAction, tuple[str, ...]]]:
        """解析出结构完整的卡（保持配置顺序）；残缺行丢弃，不参与死链统计。"""
        cards: list[tuple[QuickAction, tuple[str, ...]]] = []
        for row in self._rows():
            if not isinstance(row, dict):
                continue
            key = _as_text(row.get("key"))
            label = _as_text(row.get("label"))
            intent = _as_text(row.get("intent"))
            if not (key and label and intent):
                continue
            cards.append(
                (
                    QuickAction(
                        key=key, label=label, intent=intent, icon=_as_text(row.get("icon"))
                    ),
                    _as_roles(row.get("roles")),
                )
            )
        return cards

    def _resolvable(self, intent: str) -> bool:
        """intent 是否至少被一条通道解析；resolvers 为 None 时一律视为可解析。"""
        if self._resolvers is None:
            return True
        return any(intent in intents for intents in self._resolvers.values())

    @staticmethod
    def _invalid_item(card: QuickAction) -> dict[str, str]:
        return {"key": card.key, "intent": card.intent, "reason": "unresolved_intent"}

    def _audit_invalid(self, items: Iterable[dict[str, str]]) -> None:
        """坏卡留痕：事件不含 label 等用户可见文案，只带定位字段。"""
        fresh = []
        for item in items:
            marker = (item["key"], item["intent"])
            if marker in self._reported:
                continue
            self._reported.add(marker)
            fresh.append(item)
        if not fresh:
            return
        logger = get_audit_logger()
        for item in fresh:
            log_event(
                logger,
                INVALID_EVENT,
                key=item["key"],
                intent=item["intent"],
                reason=item["reason"],
            )

    def invalid(self) -> list[dict[str, str]]:
        """当前配置里所有解析不到执行落点的卡（启动校验/排查用）。"""
        items = [
            self._invalid_item(card)
            for card, _roles in self._cards()
            if not self._resolvable(card.intent)
        ]
        self._audit_invalid(items)
        return items

    def for_role(self, role: str) -> list[QuickAction]:
        """当前角色可用的卡片（保持配置顺序，前端按此顺序渲染）。

        key / label / intent 缺一即丢弃该行；intent 无落点同样不下发（9.6 死链防护），
        但只跳过该卡——坏卡不得让整个请求失败。
        """
        cards: list[QuickAction] = []
        invalid: list[dict[str, str]] = []
        for card, roles in self._cards():
            if not self._resolvable(card.intent):
                invalid.append(self._invalid_item(card))
                continue
            if role not in roles:
                continue
            cards.append(card)
        self._audit_invalid(invalid)
        return cards
