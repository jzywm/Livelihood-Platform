"""对话内商品推荐（J-03；透明理由、非竞价、候选不足如实提示）。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from assist.api.deps import AppContext, get_ctx, get_identity
from assist.core.envelope import ok
from assist.core.metrics import counters
from assist.service.metrics_job import RECOMMEND_TOTAL
from assist.core.security import Identity
from assist.core.trace import current_trace_id

router = APIRouter(tags=["recommend"])


@router.post("/assist/recommend")
async def recommend(
    payload: dict, ctx: AppContext = Depends(get_ctx), identity: Identity = Depends(get_identity)
) -> dict:
    ctx.limiter.check(identity.account_id)
    counters().inc(RECOMMEND_TOTAL)
    outcome = await ctx.recommender.recommend(
        identity.account_id,
        category=payload.get("category"),
        keyword=payload.get("keyword"),
        budget_min=payload.get("budgetMin"),
        budget_max=payload.get("budgetMax"),
        trusted_only=bool(payload.get("trustedOnly", False)),
    )
    # 多轮指代：有候选才把第一名记入会话；无候选不写，避免「就这个」指向空对象
    if outcome.candidates:
        session_id = await ctx.latest_sessions.get(identity.account_id)
        if session_id:
            first = outcome.candidates[0]
            await ctx.sessions.set_last_action(
                session_id,
                {
                    "type": "RECOMMEND",
                    "itemId": first.get("itemId"),
                    "name": first.get("name"),
                },
            )
    return ok(
        {
            "candidates": outcome.candidates,
            "insufficient": outcome.insufficient,
            "notice": outcome.notice,
        },
        current_trace_id(),
    )
