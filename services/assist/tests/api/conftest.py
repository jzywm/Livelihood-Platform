"""API 层测试装配：用替身实现替换外部依赖，装配真实 FastAPI 应用。"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from assist.api.deps import AppContext, build_context
from assist.core.config import build_config_store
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
    heartbeat_seconds: float = 0.01,
    config_source=None,
    internal_token: str = "test-internal-token",
) -> AppContext:
    base = build_context(
        {"ASSIST_LLM_TIMEOUT_SECONDS": "1", "ASSIST_INTERNAL_TOKEN": internal_token},
        config_source=config_source,
    )
    config = build_config_store(base.settings)
    faq = FaqLibrary.from_config(config)
    llm_impl = llm if llm is not None else MockLlm(reply=LlmReply(text="这是来自模型的回答。", intent_type="CLARIFY"))
    profile_impl = profile if profile is not None else MockProfile()
    catalog_impl = catalog if catalog is not None else MockCatalog()
    navigator = Navigator(config)
    recommender = Recommender(catalog_impl, profile=profile_impl, config=config)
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
