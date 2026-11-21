"""对话与会话相关接口（J-01/J-04/J-05/J-06）。

POST /assist/chat 支持 JSON 与 SSE 双模式；SSE 帧为 {event: token|action|done|error, data}，
并按 heartbeat_seconds 发送注释帧保活（design G11）。
"""

from __future__ import annotations

import asyncio
import json
import time
from typing import AsyncIterator

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, StreamingResponse

from assist.api.deps import AppContext, get_ctx, get_identity
from assist.core.envelope import ok
from assist.core.errors import AssistError
from assist.core.security import Identity
from assist.core.trace import current_trace_id
from assist.service.chat import handle_chat

router = APIRouter(tags=["chat"])

SSE_HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"


async def _stream_while_waiting(ctx: AppContext, identity: Identity, message: str, session_id: str | None) -> AsyncIterator[str]:
    """先开流、再跑编排：LLM 生成期按 heartbeat_seconds 发注释帧，结束后发 token/action/done。

    修的是任务 5.4 的缺口——原实现等 handle_chat（含 LLM）返回后才开流，等待期没有任何字节，
    网关若按「空闲/整条流」计时就会在这里掐断（E-12）。现在首个字节立即发出。
    """
    task = asyncio.create_task(
        handle_chat(ctx, identity, message=message, session_id=session_id)
    )
    interval = ctx.heartbeat_seconds if ctx.heartbeat_seconds > 0 else None
    try:
        if interval is None:
            await task
        else:
            while True:
                done, _ = await asyncio.wait({task}, timeout=interval)
                if done:
                    break
                yield ": keep-alive\n\n"
        outcome = task.result()
    except AssistError as exc:
        yield _sse("error", exc.to_envelope(current_trace_id()))
        return
    except Exception:  # noqa: BLE001 - 兜底：流已开始，只能用 error 帧报错
        from assist.core.envelope import fail

        yield _sse("error", fail(5000, "内部错误", current_trace_id()))
        return
    reply = outcome.to_reply()
    text: str = reply["reply"]
    step = max(1, len(text) // 3 or 1)
    for index in range(0, len(text), step):
        yield _sse("token", {"text": text[index : index + step]})
        await asyncio.sleep(0)
    for action in reply.get("actions") or []:
        yield _sse("action", action)
    yield _sse("done", reply)


async def _stream(ctx: AppContext, outcome) -> AsyncIterator[str]:
    """有限流：分片下发 token，片间按需插入注释帧保活，done 帧后立即结束。

    不加无限尾部——否则 TestClient / 反向代理会一直等下一帧；长连接保活由 done 之前的
    心跳覆盖（真正的 60s 长流验收见任务 5.4）。
    """
    reply = outcome.to_reply()
    text: str = reply["reply"]
    step = max(1, len(text) // 3 or 1)
    last_beat = time.monotonic()
    for index in range(0, len(text), step):
        yield _sse("token", {"text": text[index : index + step]})
        now = time.monotonic()
        if ctx.heartbeat_seconds > 0 and now - last_beat >= ctx.heartbeat_seconds:
            yield ": keep-alive\n\n"
            last_beat = now
        await asyncio.sleep(0)
    for action in reply.get("actions") or []:
        yield _sse("action", action)
    yield _sse("done", reply)


@router.post("/assist/chat")
async def chat(
    request: Request,
    payload: dict,
    ctx: AppContext = Depends(get_ctx),
    identity: Identity = Depends(get_identity),
):
    message = payload.get("message")
    if not isinstance(message, str) or not message.strip():
        from assist.core.errors import InvalidArgument

        raise InvalidArgument("message 不能为空")
    stream = bool(payload.get("stream", False))
    session_id = payload.get("sessionId")
    if stream:
        # SSE：立即开流（首字节不等 LLM），等待期发心跳，失败以 error 帧收尾
        return StreamingResponse(
            _stream_while_waiting(ctx, identity, message, session_id),
            media_type="text/event-stream",
            headers=SSE_HEADERS,
        )
    try:
        outcome = await handle_chat(ctx, identity, message=message, session_id=session_id)
    except AssistError as exc:
        return JSONResponse(status_code=exc.http_status, content=exc.to_envelope(current_trace_id()))
    return ok(outcome.to_reply(), current_trace_id())
