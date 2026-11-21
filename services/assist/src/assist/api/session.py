"""清空当前会话上下文（J-04）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from assist.api.deps import AppContext, get_ctx, get_identity
from assist.core.envelope import ok
from assist.core.errors import NotFound
from assist.core.security import Identity
from assist.core.trace import current_trace_id

router = APIRouter(tags=["chat"])


@router.delete("/assist/session")
async def clear_session(
    ctx: AppContext = Depends(get_ctx), identity: Identity = Depends(get_identity)
) -> dict:
    session_id = await ctx.latest_sessions.get(identity.account_id)
    if session_id is None:
        raise NotFound("当前没有可清空的会话")
    await ctx.sessions.clear(session_id, identity.account_id)
    await ctx.latest_sessions.clear(identity.account_id)
    return ok({"status": "CLEARED"}, current_trace_id())
