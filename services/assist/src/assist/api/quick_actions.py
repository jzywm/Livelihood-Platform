"""快捷操作卡（J-15；按登录角色下发，角色不可用不下发）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from assist.api.deps import AppContext, get_ctx, get_identity
from assist.core.envelope import ok
from assist.core.security import Identity
from assist.core.trace import current_trace_id

router = APIRouter(tags=["action"])


@router.get("/assist/quick-actions")
async def quick_actions(ctx: AppContext = Depends(get_ctx), identity: Identity = Depends(get_identity)) -> dict:
    actions = [
        {
            "key": card.key,
            "label": card.label,
            "intent": card.intent,
            "icon": card.icon,
        }
        for card in ctx.quick_actions.for_role(identity.role)
    ]
    return ok({"actions": actions}, current_trace_id())
