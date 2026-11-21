"""任务 5.4 的缺口回归：LLM 生成期必须有 SSE 帧（不能被网关按空闲/整流掐断）。

原实现等 handle_chat（含 LLM）返回后才开流，等待期零字节；本文件固化「先开流 + 等待期心跳」。
"""

from __future__ import annotations

import asyncio
import os

import pytest
from fastapi.testclient import TestClient

from assist.main import create_app
from assist.port.llm import LlmReply

from tests.api.conftest import build_ctx

HEADERS = {'X-User-Id': 'u-6001', 'X-User-Role': 'consumer', 'X-User-Mfa': 'false'}
#: 不命中 FAQ 的问句，强制走 LLM 分支
NON_FAQ_MESSAGE = '帮我随便讲讲这个平台'


class SlowLlm:
    """替身：模拟 LLM 生成耗时（等待期正是要验证的窗口）。"""

    def __init__(self, delay: float) -> None:
        self.delay = delay
        self.calls = 0

    async def complete(self, *, messages: list[dict], timeout_seconds: float = 3.0) -> LlmReply:
        self.calls += 1
        await asyncio.sleep(self.delay)
        return LlmReply(text='慢回答内容', intent_type='CLARIFY')


def _client(ctx):
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def test_heartbeat_arrives_while_llm_is_generating():
    ctx = build_ctx(llm=SlowLlm(delay=0.5), heartbeat_seconds=0.05)
    client = _client(ctx)
    with client.stream(
        'POST', '/assist/chat', json={'message': NON_FAQ_MESSAGE, 'stream': True}, headers=HEADERS
    ) as response:
        assert response.status_code == 200
        body = ''.join(response.iter_text())
    lines = [line for line in body.splitlines() if line]
    keep_alives = [index for index, line in enumerate(lines) if line.startswith(': keep-alive')]
    tokens = [index for index, line in enumerate(lines) if line.startswith('event: token')]
    assert keep_alives, 'LLM 等待期必须发出心跳帧（否则网关会按空闲掐断）'
    assert tokens, '等待结束后仍要下发 token 帧'
    assert keep_alives[0] < tokens[0], '首个心跳必须早于首个 token（证明等待期有帧）'
    events = [line for line in lines if line.startswith('event:')]
    assert events[-1] == 'event: done', '流以 done 帧正常收尾'
    assert ctx.llm.calls == 1


def test_heartbeat_disabled_still_finishes():
    ctx = build_ctx(llm=SlowLlm(delay=0.2), heartbeat_seconds=0)
    client = _client(ctx)
    with client.stream(
        'POST', '/assist/chat', json={'message': NON_FAQ_MESSAGE, 'stream': True}, headers=HEADERS
    ) as response:
        body = ''.join(response.iter_text())
    lines = [line for line in body.splitlines() if line]
    assert not [line for line in lines if line.startswith(': keep-alive')]
    events = [line for line in lines if line.startswith('event:')]
    assert events[-1] == 'event: done'


def test_llm_failure_mid_stream_ends_with_error_frame():
    from assist.port.llm import LlmUnavailable
    from assist.provider.mock_llm import MockLlm

    ctx = build_ctx(llm=MockLlm(raises=LlmUnavailable()), heartbeat_seconds=0.05)
    client = _client(ctx)
    with client.stream(
        'POST', '/assist/chat', json={'message': NON_FAQ_MESSAGE, 'stream': True}, headers=HEADERS
    ) as response:
        body = ''.join(response.iter_text())
    assert 'event: error' in body
    assert '4003' in body
    assert 'event: done' not in body


@pytest.mark.skipif(
    os.environ.get('ASSIST_LONG_STREAM') != '1',
    reason='60s 长流用例需显式开启（ASSIST_LONG_STREAM=1）',
)
def test_sixty_second_stream_is_not_interrupted():
    """任务 5.4 验收项：60s 长流不被中断且正常 done（默认跳过，避免拖慢常规套件）。"""
    duration = float(os.environ.get('ASSIST_LONG_STREAM_SECONDS', '60'))
    ctx = build_ctx(llm=SlowLlm(delay=duration), heartbeat_seconds=2.0)
    client = _client(ctx)
    with client.stream(
        'POST', '/assist/chat', json={'message': NON_FAQ_MESSAGE, 'stream': True}, headers=HEADERS
    ) as response:
        assert response.status_code == 200
        body = ''.join(response.iter_text())
    lines = [line for line in body.splitlines() if line]
    beats = [line for line in lines if line.startswith(': keep-alive')]
    assert len(beats) >= int(duration / 2) - 2, '长流期间应持续发心跳'
    events = [line for line in lines if line.startswith('event:')]
    assert events[-1] == 'event: done', '60s 长流应以 done 收尾'
