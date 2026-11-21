"""一键代做（J-15 缺口条目：白名单安全操作跳转并高亮；非白名单仅步骤卡）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from assist.api.deps import AppContext, get_ctx, get_identity
from assist.core.envelope import ok
from assist.core.errors import InvalidArgument
from assist.core.security import Identity
from assist.core.trace import current_trace_id

router = APIRouter(tags=["action"])


@router.post("/assist/operate")
async def operate(
    payload: dict, ctx: AppContext = Depends(get_ctx), identity: Identity = Depends(get_identity)
) -> dict:
    intent = payload.get("intent")
    if not isinstance(intent, str) or not intent.strip():
        raise InvalidArgument("intent 不能为空")
    params = payload.get("params") if isinstance(payload.get("params"), dict) else None
    outcome = ctx.operator.execute(intent.strip(), identity.role, params)
    return ok(
        {
            "autoExecute": outcome.auto_execute,
            "route": outcome.route,
            "highlight": outcome.highlight,
            "steps": outcome.steps,
            "disclaimer": outcome.disclaimer,
        },
        current_trace_id(),
    )
