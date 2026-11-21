"""意图 → 页面跳转（J-02；白名单 + 二次确认）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from assist.api.deps import AppContext, get_ctx, get_identity
from assist.core.envelope import ok
from assist.core.errors import InvalidArgument
from assist.core.metrics import counters
from assist.service.metrics_job import NAVIGATE_OK, NAVIGATE_TOTAL
from assist.core.security import Identity
from assist.core.trace import current_trace_id

router = APIRouter(tags=["navigate"])


@router.post("/assist/navigate")
async def navigate(
    payload: dict, ctx: AppContext = Depends(get_ctx), identity: Identity = Depends(get_identity)
) -> dict:
    intent = payload.get("intent")
    if not isinstance(intent, str) or not intent.strip():
        raise InvalidArgument("intent 不能为空")
    intent_key = intent.strip()
    counters().inc(NAVIGATE_TOTAL)
    outcome = ctx.navigator.resolve(intent_key, identity.role)
    counters().inc(NAVIGATE_OK)
    # 多轮指代：把本次动作记入当前会话，供下一轮「这个 / 就它」解析
    session_id = await ctx.latest_sessions.get(identity.account_id)
    if session_id:
        await ctx.sessions.set_last_action(
            session_id,
            {
                "type": "NAVIGATE",
                "intent": intent_key,
                "route": outcome.route,
                "title": outcome.title,
            },
        )
    return ok(
        {
            "route": outcome.route,
            "needConfirm": outcome.need_confirm,
            "confirmText": outcome.confirm_text,
            "title": outcome.title,
        },
        current_trace_id(),
    )
