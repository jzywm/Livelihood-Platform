"""澄清式导购（J-13；无 answers 返回模板化追问，有 answers 返回 ≤5 个透明对比）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from assist.api.deps import AppContext, get_ctx, get_identity
from assist.core.envelope import ok
from assist.core.security import Identity
from assist.core.trace import current_trace_id

router = APIRouter(tags=["recommend"])


@router.post("/assist/guide")
async def guide(
    payload: dict, ctx: AppContext = Depends(get_ctx), identity: Identity = Depends(get_identity)
) -> dict:
    ctx.limiter.check(identity.account_id)
    answers = payload.get("answers") if isinstance(payload.get("answers"), dict) else None
    result = await ctx.guide_service.guide(
        identity.account_id,
        query=payload.get("query"),
        answers=answers,
        role=identity.role,
    )
    return ok(result, current_trace_id())
