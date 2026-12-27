"""API 层测试装配：用替身实现替换外部依赖，装配真实 FastAPI 应用。"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from assist.api.deps import AppContext, build_context
from assist.core.config import build_config_store, resolve_recommend_rate_limit
from assist.core.config_source import ConfigWatcher
from assist.core.content_safety import ContentSafety
from assist.core.desensitize import Desensitizer
from assist.core.metrics import MetricsStore
from assist.core.ratelimit import FixedWindowLimiter, RateLimiter
from assist.core.session import MemorySessionStore
from assist.main import create_app
from assist.port.llm import LlmReply
from assist.provider.mock_catalog import MockCatalog
from assist.provider.mock_llm import MockLlm
from assist.provider.mock_profile import MockProfile
from assist.service.faq import FaqLibrary
from assist.service.feedback import FeedbackService
from assist.service.guide import Guide
from assist.service.intent import IntentClassifier
from assist.service.llm_guard import LlmCostGuard
from assist.service.navigate import Navigator
from assist.service.operate import Operator
from assist.service.quick_actions import QuickActionCatalog
from assist.service.recommend import Recommender

IDENTITY_HEADERS = {
    "X-User-Id": "u-1001",
    "X-User-Role": "consumer",
    "X-User-Mfa": "false",
}


def build_ctx(
    *,
    llm=None,
    profile=None,
    catalog=None,
    rate_limit_max: int = 10,
    recommend_rate_limit_max: int = 60,
    recommend_rate_limit_window_seconds: int = 60,
    recommend_clock=None,
    heartbeat_seconds: float = 0.01,
    config_source=None,
    internal_token: str = "test-internal-token",
    llm_guard=None,
) -> AppContext:
    base = build_context(
        {"ASSIST_LLM_TIMEOUT_SECONDS": "1", "ASSIST_INTERNAL_TOKEN": internal_token},
        config_source=config_source,
    )
    config = build_config_store(base.settings)
    switches = config.get("assist.switches", {}) or {}
    switches["recommend_rate_limit_max"] = recommend_rate_limit_max
    switches["recommend_rate_limit_window_seconds"] = recommend_rate_limit_window_seconds
    config.reload({"assist.switches": switches})
    recommend_max, recommend_window, _ = resolve_recommend_rate_limit(
        config.get("assist.switches", {}) or {}
    )
    faq = FaqLibrary.from_config(config)
    llm_impl = llm if llm is not None else MockLlm(reply=LlmReply(text="这是来自模型的回答。", intent_type="CLARIFY"))
    profile_impl = profile if profile is not None else MockProfile()
    catalog_impl = catalog if catalog is not None else MockCatalog()
    navigator = Navigator(config)
    guard = llm_guard if llm_guard is not None else LlmCostGuard(config=config)
    recommender = Recommender(
        catalog_impl,
        profile=profile_impl,
        config=config,
        llm=llm_impl,
        llm_guard=guard,
    )
    quick_actions = QuickActionCatalog(
        config,
        resolvers={
            "navigate": set(navigator.intents()),
            "faq": set(faq.keys()),
            "chat": {"recommend"},
        },
    )
    ctx = AppContext(
        settings=base.settings,
        config=config,
        sessions=MemorySessionStore(),
        limiter=RateLimiter(FixedWindowLimiter(rate_limit_max, 60)),
        recommend_limiter=RateLimiter(
            FixedWindowLimiter(
                recommend_rate_limit_max,
                recommend_rate_limit_window_seconds,
                clock=recommend_clock,
            )
        ),
        desensitizer=Desensitizer(),
        faq=faq,
        intent=IntentClassifier(faq, llm_impl),
        safety=ContentSafety.from_config(config),
        profile=profile_impl,
        llm=llm_impl,
        feedback=FeedbackService(Desensitizer()),
        navigator=navigator,
        operator=Operator(navigator),
        quick_actions=quick_actions,
        catalog=catalog_impl,
        recommender=recommender,
        guide_service=Guide(recommender),
        metrics_store=MetricsStore(),
        heartbeat_seconds=heartbeat_seconds,
        llm_guard=guard,
        recommend_limiter_factory=lambda max_requests, window_seconds: RateLimiter(
            FixedWindowLimiter(max_requests, window_seconds, clock=recommend_clock)
        ),
        recommend_rate_limits=(recommend_max, recommend_window),
    )
    if config_source is not None:
        ctx.watcher = ConfigWatcher(store=ctx.config, source=config_source, context=ctx)
        ctx.watcher.apply()
    return ctx


@pytest.fixture
def ctx() -> AppContext:
    return build_ctx()


@pytest.fixture
def client(ctx: AppContext) -> TestClient:
    return TestClient(create_app(ctx))
