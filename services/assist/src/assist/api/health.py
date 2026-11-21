"""健康检查：依赖探活（任务 6.4）。"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request

from assist import __version__
from assist.api.deps import AppContext, get_ctx
from assist.core.envelope import ok
from assist.core.trace import current_trace_id

router = APIRouter(tags=["health"])


async def _probe_sessions(ctx: AppContext) -> bool:
    """会话存储探活：能 get 一次即视为可用（Memory 恒可用，Redis 不可用会抛）。"""
    try:
        await ctx.sessions.get("health-probe")
        return True
    except Exception:
        return False


def _probe_config(ctx: AppContext) -> bool:
    """配置源探活：五族键至少可读（Nacos 不可用时仍能用缺省基线，故只在完全读不到时判失败）。"""
    try:
        return ctx.config.get("assist.switches", None) is not None
    except Exception:
        return False


@router.get("/assist/health")
async def health(request: Request, ctx: AppContext = Depends(get_ctx)) -> dict[str, Any]:
    sessions_ok = await _probe_sessions(ctx)
    config_ok = _probe_config(ctx)
    degraded = not (sessions_ok and config_ok)
    return ok(
        {
            "status": "degraded" if degraded else "ok",
            "service": "assist",
            "version": __version__,
            "dependencies": {"sessions": sessions_ok, "config": config_ok},
        },
        current_trace_id(),
    )
