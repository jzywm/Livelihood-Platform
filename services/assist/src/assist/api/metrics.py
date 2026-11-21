"""内部只读指标接口（tasks 6.2；design G9；openapi x-external-interfaces）。

DASH → ASSIST：读按日**脱敏聚合**的治理指标（意图命中率 / 跳转成功率 / 推荐采纳率），
只出聚合、不出个体明细（er.md §5.6）。内部 Token 鉴权、仅内网；
网关 InternalPathGuardFilter 对该前缀直接 404，前端永不调用。

认证失败 → 2001/401（引用公共 Unauthorized）；当日无聚合 → 3006/404；
`date` 缺省取最近一个已完成聚合日。
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request

from assist.api.deps import AppContext, get_ctx
from assist.core.envelope import ok
from assist.core.errors import DependencyUnavailable
from assist.core.security import require_internal_token
from assist.core.trace import current_trace_id

router = APIRouter(tags=["internal"])


@router.get("/assist/internal/metrics")
async def internal_metrics(
    request: Request,
    date: str | None = None,
    ctx: AppContext = Depends(get_ctx),
) -> dict[str, Any]:
    """治理指标读取（服务端间）。"""

    require_internal_token(dict(request.headers), ctx.settings.internal_token)
    store = getattr(ctx, "metrics_store", None)
    if store is None:
        raise DependencyUnavailable("指标存储未装配")
    return ok(store.as_json(date), current_trace_id())
