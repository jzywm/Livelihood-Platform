"""一键代做（任务 3.3 / J-15，PDD §5.14.9）。

两种形态，差别只在「这一条意图是否属于白名单安全操作」：

- 安全操作（配置条目 auto_execute 为真）→ 前端跳转并高亮目标按钮，可代做的都替用户点了；
- 非安全操作 → 只给悬浮步骤卡（随页面滚动常驻），由用户逐步操作，助手不代按。

白名单判定、越权 2002、未映射 3006 全部复用 Navigator.resolve，不另立一套语义——
两套语义迟早会分叉，而分叉的那一条就是绕过角色的那条。
"""

from __future__ import annotations

from dataclasses import dataclass

from assist.service.navigate import Navigator

#: 合规标注（openapi OperateResult.disclaimer 同文）：助手给的是引导，页面才是准
DISCLAIMER = "平台助手生成，请以页面信息为准"

#: 无 steps 时的兜底步骤：至少把用户送到目标页，并说明「按提示完成」
_FALLBACK_STEP_TEMPLATE = "前往「{title}」页面，按提示完成操作"


@dataclass(frozen=True)
class OperateOutcome:
    """代做结果：字段与 openapi OperateResult 一一对应。"""

    auto_execute: bool
    route: str | None
    highlight: str | None
    steps: list[dict]
    disclaimer: str


def _as_text(value) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _normalize_steps(raw) -> list[dict]:
    """按 openapi OperateStep 只保留 no / text / route 三字段。

    多余字段不下发给前端（它们不属于契约，且配置里塞进来的任何东西都会原样过网）；
    缺 text 的步骤与非对象行丢弃——没有文字的步骤卡等于让用户自己猜。
    """
    if not isinstance(raw, list):
        return []
    steps: list[dict] = []
    for row in raw:
        if not isinstance(row, dict):
            continue
        text = _as_text(row.get("text"))
        if text is None:
            continue
        try:
            no = int(row.get("no"))
        except (TypeError, ValueError):
            no = len(steps) + 1
        step: dict = {"no": no, "text": text}
        route = _as_text(row.get("route"))
        if route is not None:
            step["route"] = route
        steps.append(step)
    return steps


class Operator:
    """一键代做：白名单安全操作 → 跳转并高亮；其余 → 步骤卡。"""

    def __init__(self, navigator: Navigator) -> None:
        self._navigator = navigator

    def execute(self, intent: str, role: str, params: dict | None = None) -> OperateOutcome:
        """执行代做判定。

        params 是 openapi OperateRequest 里的附加参数（如商户编号），M1 不参与白名单判定，
        也不回显——跳转定位由前端按 route + params 自行处理。
        """
        outcome = self._navigator.resolve(intent, role)  # 3006 / 2002 在此统一拦截
        entry = self._navigator.entry(intent) or {}

        if bool(entry.get("auto_execute")):
            return OperateOutcome(
                auto_execute=True,
                route=outcome.route,
                highlight=_as_text(entry.get("highlight")),
                steps=[],
                disclaimer=DISCLAIMER,
            )

        steps = _normalize_steps(entry.get("steps"))
        if not steps:
            steps = [
                {
                    "no": 1,
                    "text": _FALLBACK_STEP_TEMPLATE.format(title=outcome.title or intent),
                    "route": outcome.route,
                }
            ]
        return OperateOutcome(
            auto_execute=False,
            route=None,
            highlight=None,
            steps=steps,
            disclaimer=DISCLAIMER,
        )
