"""对话内商品推荐（J-03；透明理由、非竞价、候选不足如实提示）。"""

from __future__ import annotations

import asyncio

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
    # 限流与计数使用同步 Redis 客户端；放线程池执行，避免 Redis 抖动时阻塞整个事件循环。
    def admit() -> None:
        ctx.recommend_limiter.check(identity.account_id)
        counters().inc(RECOMMEND_TOTAL)

    await asyncio.to_thread(admit)
    outcome = await ctx.recommender.recommend(
        identity.account_id,
        category=payload.get("category"),
        keyword=payload.get("keyword"),
        budget_min=payload.get("budgetMin"),
        budget_max=payload.get("budgetMax"),
        trusted_only=bool(payload.get("trustedOnly", False)),
        path="list",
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
            # tasks 2.1：新增模式/降级/演示标记，旧字段不改名不删
            "mode": outcome.mode,
            "degraded": outcome.degraded,
            "demo": outcome.demo,
            "personalized": outcome.personalized,
        },
        current_trace_id(),
    )
