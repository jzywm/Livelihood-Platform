"""回答评价（J-05）：反馈仅脱敏留存、不回流第三方。"""

from __future__ import annotations

from fastapi import APIRouter, Depends

from assist.api.deps import AppContext, get_ctx, get_identity
from assist.core.envelope import ok
from assist.core.metrics import counters
from assist.service.metrics_job import RECOMMEND_USEFUL
from assist.core.errors import InvalidArgument
from assist.core.security import Identity
from assist.core.trace import current_trace_id

router = APIRouter(tags=["feedback"])


@router.post("/assist/feedback")
async def submit_feedback(
    payload: dict, ctx: AppContext = Depends(get_ctx), identity: Identity = Depends(get_identity)
) -> dict:
    message_id = payload.get("messageId")
    useful = payload.get("useful")
    if not isinstance(message_id, str) or not message_id:
        raise InvalidArgument("messageId 不能为空")
    if not isinstance(useful, bool):
        raise InvalidArgument("useful 必须为布尔值")
    if useful:
        # 推荐采纳率的分子：回答被评价为有用（分母口径文档未定义，见 metrics_job 的待确认登记）
        counters().inc(RECOMMEND_USEFUL)
    result = ctx.feedback.submit(
        message_id=message_id,
        account_id=identity.account_id,
        useful=useful,
        comment=payload.get("comment"),
    )
    return ok(result, current_trace_id())
