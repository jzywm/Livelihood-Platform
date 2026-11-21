"""意图 → 白名单页面跳转（任务 3.1 / J-02）。

主 spec「配置化路由与快捷操作卡」的两条硬口径落在本模块：

- **route 只在配置里**：本文件不出现任何页面路径，路由只能从 `assist.route.whitelist` 取；
- **热更新即生效**：每次 resolve 都重新读配置，条目不在 __init__ 缓存——否则运营新增一条
  映射后必须重启服务才能跳转，等于让「无需重启」这条验收失效。

三条失败语义（与 openapi /assist/navigate 的 404、403 一致）：

- 未映射（或映射缺 route）→ NotFound(3006/404)，提示用户换个说法，绝不拼接/猜测路径；
- 角色不在条目 roles 内 → Forbidden(2002/403)，越权拦截先于任何跳转动作；
- 配置族缺失 → 按未映射处理，不抛非业务异常（配置中心不可用不该变成 500）。
"""

from __future__ import annotations

from dataclasses import dataclass

from assist.core.errors import Forbidden, NotFound

#: 白名单配置键族（README §4.3）；只按该键取值，不 import 配置实现（鸭子类型注入）
CONFIG_KEY = "assist.route.whitelist"

#: 未映射时的回显文案（openapi /assist/navigate 404 示例同文）
UNMAPPED_MESSAGE = "未找到可跳转的页面，请换个说法"


@dataclass(frozen=True)
class NavigateOutcome:
    """跳转结果：字段与 openapi NavigateResult 一一对应。"""

    route: str
    need_confirm: bool
    confirm_text: str | None
    title: str | None


def _as_roles(value) -> tuple[str, ...]:
    """roles 归一：字符串视作单角色，其余可迭代值逐个转字符串（配置脏数据不炸）。"""
    if value is None:
        return ()
    if isinstance(value, str):
        return (value.strip(),) if value.strip() else ()
    return tuple(str(item).strip() for item in value if str(item).strip())


def _as_optional_text(value) -> str | None:
    """可空文案：空串视同未配置（前端拿到空串会弹空确认框）。"""
    if value is None:
        return None
    text = str(value).strip()
    return text or None


class Navigator:
    """白名单路由表：意图 + 角色 → 跳转结果。"""

    def __init__(self, config) -> None:
        """config 只需实现 get(key, default)（鸭子类型），通常即 ConfigStore。"""
        self._config = config

    def _whitelist(self) -> dict:
        """取当前生效的白名单（配置仓储返回深拷贝，改它不影响配置本身）。"""
        raw = self._config.get(CONFIG_KEY, {})
        return raw if isinstance(raw, dict) else {}

    def intents(self) -> list[str]:
        """当前已映射的全部意图键（运营排查「哪些意图能跳」用）。"""
        return list(self._whitelist().keys())

    def entry(self, intent: str) -> dict | None:
        """原样返回该意图的配置条目；未映射返回 None。"""
        entry = self._whitelist().get(intent)
        return entry if isinstance(entry, dict) else None

    def resolve(self, intent: str, role: str) -> NavigateOutcome:
        """解析跳转结果：先判映射（3006），再判角色（2002）。"""
        entry = self.entry(intent)
        route = _as_optional_text(entry.get("route")) if entry else None
        if entry is None or route is None:
            # 条目存在但缺 route 同样不可跳：猜测路径比报错更危险
            raise NotFound(UNMAPPED_MESSAGE)
        if role not in _as_roles(entry.get("roles")):
            raise Forbidden()
        return NavigateOutcome(
            route=route,
            need_confirm=bool(entry.get("need_confirm", True)),
            confirm_text=_as_optional_text(entry.get("confirm_text")),
            title=_as_optional_text(entry.get("title")),
        )
