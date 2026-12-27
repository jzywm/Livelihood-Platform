"""tasks 2.2：五级降级的 HTTP 集成测试（每态断言 mode 与 degraded）。

五级：画像缺失 / 关闭个性化 / 模型失败 / 候选不足 / 整页回退。
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from assist.core.http import CircuitBreaker
from assist.main import create_app
from assist.port.profile import ProfileWeight
from assist.provider.mock_llm import MockLlm
from assist.provider.mock_profile import MockProfile
from assist.service.recommend import (
    DEGRADED_INSUFFICIENT,
    DEGRADED_LLM,
    DEGRADED_PAGE_FALLBACK,
    DEGRADED_PERSONALIZATION_OFF,
    DEGRADED_PROFILE_MISSING,
    MODE_GENERAL,
    MODE_PERSONALIZED,
    PAGE_FALLBACK_NOTICE,
    Recommender,
)

from tests.api.conftest import build_ctx

HEADERS = {"X-User-Id": "u-4001", "X-User-Role": "consumer", "X-User-Mfa": "false"}
PROFILE_WEIGHTS = {
    "u-4001": [ProfileWeight(factor_code="CREDIT", weight=1.5, evidence="信用优先")]
}


class _OpenBreakerLlm(MockLlm):
    """模型连续失败、熔断已打开：推荐请求不得再触达 LLM。"""

    def __init__(self) -> None:
        super().__init__()
        self.breaker = CircuitBreaker()
        for _ in range(self.breaker.threshold):
            self.breaker.record_failure()


class _ExplodingCatalog:
    """候选源整体故障：catalog.candidates 抛异常，验证整页回退标记。"""

    source = "live"

    async def candidates(self, **kwargs):  # noqa: ANN001, ANN003
        raise RuntimeError("catalog unavailable")


def _client(ctx) -> TestClient:  # noqa: ANN001
    return TestClient(create_app(ctx), raise_server_exceptions=False)


def _recommend(client: TestClient, **payload) -> dict:
    response = client.post("/assist/recommend", json=payload, headers=HEADERS)
    assert response.status_code == 200
    body = response.json()
    assert body["code"] == 0
    return body["data"]


def test_degrade_profile_missing_uses_general_mode():
    ctx = build_ctx()
    # 画像端口缺失（不是返回空权重），服务应回退纯规则并标 profile_missing。
    ctx.recommender = Recommender(ctx.catalog, config=ctx.config, llm=ctx.llm)
    data = _recommend(_client(ctx), category="食材")
    assert data["mode"] == MODE_GENERAL
    assert data["degraded"] == DEGRADED_PROFILE_MISSING
    assert data["personalized"] is False
    assert data["candidates"]


def test_degrade_personalization_off_returns_general_mode():
    # 默认替身画像返回空权重（关闭个性化/未授权），mode=GENERAL 且不出现画像依据。
    data = _recommend(_client(build_ctx()), category="食材")
    assert data["mode"] == MODE_GENERAL
    assert data["degraded"] == DEGRADED_PERSONALIZATION_OFF
    assert data["personalized"] is False
    assert data["candidates"]
    assert not any("画像依据" in reason for c in data["candidates"] for reason in c["reasons"])


def test_degrade_model_failure_falls_back_to_general_even_with_profile():
    # 路径一：LLM 熔断已打开（真实连续失败后的状态）。
    ctx = build_ctx(profile=MockProfile(weights=PROFILE_WEIGHTS), llm=_OpenBreakerLlm())
    data = _recommend(_client(ctx), category="食材")
    assert data["mode"] == MODE_GENERAL
    assert data["degraded"] == DEGRADED_LLM
    assert data["personalized"] is False
    assert data["candidates"], "模型失败仍应返回规则排序的结构化候选"

    # 路径二：既有开关 assist.switches.llm_enabled=false（故障注入/关闭模型通道）。
    ctx = build_ctx(profile=MockProfile(weights=PROFILE_WEIGHTS))
    ctx.config.reload({"assist.switches": {"llm_enabled": False}})
    data = _recommend(_client(ctx), category="食材")
    assert data["mode"] == MODE_GENERAL
    assert data["degraded"] == DEGRADED_LLM
    assert data["personalized"] is False
    assert data["candidates"]


def test_degrade_insufficient_candidates_with_profile_marks_insufficient():
    # 有可用画像权重但候选池为空：保留 PERSONALIZED，并用 degraded=insufficient 标明降级路径。
    ctx = build_ctx(profile=MockProfile(weights=PROFILE_WEIGHTS))
    data = _recommend(_client(ctx), category="酒类")
    assert data["mode"] == MODE_PERSONALIZED
    assert data["degraded"] == DEGRADED_INSUFFICIENT
    assert data["insufficient"] is True
    assert data["candidates"] == []
    assert data["notice"]


def test_degrade_page_fallback_returns_structured_signal():
    # catalog 取数整体失败：不 500、不白屏；返回 GENERAL/page_fallback 供前端回落 PROD 全局快照。
    ctx = build_ctx(catalog=_ExplodingCatalog())
    data = _recommend(_client(ctx), category="食材")
    assert data["mode"] == MODE_GENERAL
    assert data["degraded"] == DEGRADED_PAGE_FALLBACK
    assert data["personalized"] is False
    assert data["candidates"] == []
    assert data["insufficient"] is True
    assert data["notice"] == PAGE_FALLBACK_NOTICE
    assert data["demo"] is False
