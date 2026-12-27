"""应用上下文与依赖装配（各横切能力的唯一组装点）。

组装顺序遵循 design.md G1：core 基础件 → port/provider 实现 → service 编排。
所有依赖都可被测试替换（见 tests/api 的 fixtures）。
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any, Callable, Mapping

from fastapi import Request

from assist.core.config import (
    ConfigStore,
    Settings,
    build_config_store,
    load_settings,
    resolve_recommend_rate_limit,
)
import os

from assist.core.config_source import ConfigSource, ConfigWatcher
from assist.core.feedback_store import RedisFeedbackStore
from assist.core.http import InternalHttpClient
from assist.core.logging import get_logger, log_event
from assist.provider.deepseek import DeepSeekLlm
from assist.provider.http_profile import HttpProfile
from assist.core.metrics import MetricsStore, RedisMetricsBackend
from assist.core.content_safety import ContentSafety
from assist.core.desensitize import Desensitizer
from assist.core.ratelimit import (
    FixedWindowLimiter,
    RateLimiter,
    RedisTokenBucketLimiter,
)
from assist.core.security import Identity, identity_from_headers
from assist.core.session import (
    MemorySessionIndex,
    SessionIndex,
    SessionStore,
    build_session_index,
    build_session_store,
)
from assist.port.llm import LlmPort
from assist.port.profile import ProfilePort
from assist.provider.mock_llm import MockLlm
from assist.provider.mock_profile import MockProfile
from assist.port.catalog import CatalogPort
from assist.provider.mock_catalog import build_catalog
from assist.service.faq import FaqLibrary
from assist.service.feedback import FeedbackService
from assist.service.guide import Guide
from assist.service.llm_guard import LlmCostGuard
from assist.service.intent import IntentClassifier
from assist.service.navigate import Navigator
from assist.service.operate import Operator
from assist.service.quick_actions import QuickActionCatalog
from assist.service.ranking import DEFAULT_WEIGHTS
from assist.service.recommend import Recommender

_logger = get_logger("assist.api.deps")

#: PROFILE 内部读缺省路径（C-14 / E-36：GET 取未成年标识、POST 取权重，同一路径）。
#: 显式注入 `ASSIST_PROFILE_PATH` 仍优先——部署已配的值不被代码缺省覆盖。
PROFILE_INTERNAL_PATH = "/profile/internal/profile"

#: 推荐读路径的 Redis 令牌桶键前缀：与通用 AI 档（`ratelimit:tb:`）隔离计数。
RECOMMEND_LIMITER_KEY_PREFIX = "ratelimit:recommend:tb:"


def _resolve_recommend_limits(config: ConfigStore) -> tuple[int, int]:
    """读取推荐配额；缺失/非法回退 60/60 并记 WARNING（PRD 33 R6 / AC-21）。"""
    switches = config.get("assist.switches", {}) or {}
    max_requests, window_seconds, issues = resolve_recommend_rate_limit(switches)
    if issues:
        log_event(
            _logger,
            "assist.ratelimit.recommend.fallback",
            level="WARNING",
            issues=",".join(issues),
            max_requests=max_requests,
            window_seconds=window_seconds,
        )
    return max_requests, window_seconds


def _build_account_limiter(
    max_requests: int, window_seconds: int, settings: Settings, *, key_prefix: str
) -> RateLimiter:
    """按配置构造账号级限流器：有 Redis 走共享令牌桶，否则进程内固定窗口。"""
    if settings.redis_url:
        impl = RedisTokenBucketLimiter(
            max_requests,
            window_seconds,
            settings.redis_url,
            key_prefix=key_prefix,
        )
    else:
        impl = FixedWindowLimiter(max_requests, window_seconds)
    return RateLimiter(impl)


@dataclass
class AppContext:
    """一次进程生命周期内共享的依赖集合。"""

    settings: Settings
    config: ConfigStore
    sessions: SessionStore
    limiter: RateLimiter
    #: 推荐读路径独立账号桶（60/60），不与 chat/guide 的 AI 档 10/60 共用
    recommend_limiter: RateLimiter
    desensitizer: Desensitizer
    faq: FaqLibrary
    intent: IntentClassifier
    safety: ContentSafety
    profile: ProfilePort
    llm: LlmPort | None
    feedback: FeedbackService
    #: 组 3：白名单跳转 / 一键代做 / 快捷卡（均每次读配置，热更新即时生效）
    navigator: Navigator
    operator: Operator
    quick_actions: QuickActionCatalog
    #: 组 4：候选端口 + 推荐与导购（画像权重由 PROFILE 返回，排序在本服务合成）
    catalog: CatalogPort
    recommender: Recommender
    guide_service: Guide
    #: 组 6：日聚合指标存储（内存后端；生产由 Redis 后端实现替换）+ 非交互任务消费者
    metrics_store: MetricsStore
    #: 账号 → 最近一次会话号（DELETE /assist/session 无 sessionId 参数时定位会话）
    latest_sessions: SessionIndex | None = None
    #: SSE 心跳间隔（秒）；测试注入极小值以避免等待
    heartbeat_seconds: float = 10.0
    clock: Callable[[], float] = time.time
    #: 配置源监听器（Nacos 客户端或本地文件源），apply() 后触发 rebuild_derived()
    watcher: ConfigWatcher | None = None
    #: LLM 日调用护栏（PRD L156 / AC-09）；未注入时按 config 自建，保证 chat 与推荐共用配额
    llm_guard: LlmCostGuard | None = None
    #: 推荐配额热更新：阈值变化时按同一介质重建限流器（测试可注入进程内实现）
    recommend_limiter_factory: Callable[[int, int], RateLimiter] | None = None
    #: 当前生效的推荐配额 (max, window_seconds)，用于避免无关配置变更重置计数
    recommend_rate_limits: tuple[int, int] | None = None

    def __post_init__(self) -> None:
        if self.latest_sessions is None:
            self.latest_sessions = MemorySessionIndex()
        if self.llm_guard is None:
            self.llm_guard = LlmCostGuard(config=self.config)
        if self.recommend_rate_limits is None:
            self.recommend_rate_limits = _resolve_recommend_limits(self.config)

    def rebuild_derived(self) -> None:
        """配置热更新后重建依赖配置的组件（FAQ / 意图 / 快捷卡 / 推荐配额）。"""
        self.faq = FaqLibrary.from_config(self.config)
        self.intent = IntentClassifier(self.faq, self.llm)
        self.quick_actions = QuickActionCatalog(
            self.config, resolvers=self.quick_action_resolvers()
        )
        self.quick_actions.invalid()  # 配置热更新后重新做一次死链校验并留痕
        limits = _resolve_recommend_limits(self.config)
        if limits != self.recommend_rate_limits:
            factory = self.recommend_limiter_factory
            self.recommend_limiter = (
                factory(*limits)
                if factory is not None
                else _build_account_limiter(
                    limits[0], limits[1], self.settings, key_prefix=RECOMMEND_LIMITER_KEY_PREFIX
                )
            )
            self.recommend_rate_limits = limits

    def quick_action_resolvers(self) -> dict[str, set[str]]:
        """快捷卡可解析意图集合：白名单 + FAQ 条目键 + 对话侧通用意图。"""
        return {
            "navigate": set(self.navigator.intents()),
            "faq": set(self.faq.keys()),
            "chat": {"recommend"},
        }

    def llm_enabled(self) -> bool:
        switches = self.config.get("assist.switches", {}) or {}
        return bool(switches.get("llm_enabled", True))

    def minor_categories(self) -> list[str]:
        switches = self.config.get("assist.switches", {}) or {}
        return list(switches.get("minor_categories", []))


def _env(env: Mapping[str, str] | None, key: str) -> str:
    """优先用显式传入的映射，其次系统环境（部署注入）。"""
    if env is not None and key in env:
        return str(env[key])
    return os.environ.get(key, "")


def _build_profile_port(settings: Settings, env: Mapping[str, str] | None) -> ProfilePort:
    """PROFILE 端口：有内部地址则走 HTTP，否则用替身。

    路径口径以 C-14 / E-36 为准（`GET` / `POST` 同为 `/profile/internal/profile`）：
    显式注入的 `ASSIST_PROFILE_PATH` 优先，未注入才用契约路径，不再回退旧的 `/internal/profile`。
    启动时留一条装配日志（最终路径与是否启用 HTTP 适配器，design.md「Risks」）；地址已配但
    内部令牌为空时告警——此时内部读必然被 PROFILE 判 401，链路会静默降级成"没有画像"。
    """
    base_url = _env(env, "ASSIST_PROFILE_BASE_URL")
    if not base_url:
        log_event(_logger, "assist.profile_port.ready", adapter="mock", path=None)
        return MockProfile()
    path = _env(env, "ASSIST_PROFILE_PATH") or PROFILE_INTERNAL_PATH
    if not settings.internal_token:
        # 只报事实，不打印令牌（本就是空值）；口令类字段一律不进日志（core/logging 的脱敏约定）
        log_event(
            _logger,
            "assist.profile_port.missing_internal_token",
            level="WARNING",
            path=path,
        )
    log_event(_logger, "assist.profile_port.ready", adapter="http", path=path)
    client = InternalHttpClient(base_url, internal_token=settings.internal_token)
    return HttpProfile(client, path=path)


def _build_feedback_store(settings: Settings):
    """反馈存储：配置了 Redis 即落 Redis（30 天 TTL）；为空则退回内存（单机/单测）。"""

    return RedisFeedbackStore(settings.redis_url) if settings.redis_url else None


def build_context(env: Mapping[str, str] | None = None, config_source: ConfigSource | None = None) -> AppContext:
    """按缺省配置装配上下文；测试可整体替换，也可注入配置源以启用热更新。"""
    settings = load_settings(env)
    config = build_config_store(settings)
    sessions = build_session_store(settings)
    limiter_impl = (
        RedisTokenBucketLimiter(
            settings.rate_limit_max, settings.rate_limit_window_seconds, settings.redis_url
        )
        if settings.redis_url
        else FixedWindowLimiter(settings.rate_limit_max, settings.rate_limit_window_seconds)
    )
    limiter = RateLimiter(limiter_impl)
    recommend_max, recommend_window = _resolve_recommend_limits(config)
    recommend_limiter = _build_account_limiter(
        recommend_max,
        recommend_window,
        settings,
        key_prefix=RECOMMEND_LIMITER_KEY_PREFIX,
    )
    desensitizer = Desensitizer()
    faq = FaqLibrary.from_config(config)
    # LLM 通道：配置了 api_key（KMS/环境变量注入）才启真实 DeepSeek 通道，否则用替身（本机/CI 无外网）
    llm: LlmPort = (
        DeepSeekLlm(
            settings.llm_base_url,
            settings.llm_api_key,
            settings.llm_model,
            timeout=settings.llm_timeout_seconds,
        )
        if settings.llm_api_key
        else MockLlm()
    )
    intent = IntentClassifier(faq, llm)
    safety = ContentSafety.from_config(config)
    # PROFILE 通道：配置了内部接口地址才走 HTTP 端口（路径缺省取 C-14 契约值，部署可显式覆盖）
    profile: ProfilePort = _build_profile_port(settings, env)
    # 候选源由 build_catalog 单一出口决定：开关挂在既有 switches 族下（assist.switches.catalog_provider，
    # 不新增第六族键）；live 未注入实现时显式失败，绝不拿演示数据冒充真实候选。
    catalog: CatalogPort = build_catalog(config)
    navigator = Navigator(config)
    llm_guard = LlmCostGuard(config=config)
    recommender = Recommender(
        catalog,
        profile=profile,
        config=config,
        llm=llm,
        llm_guard=llm_guard,
    )
    metrics_store = (
        MetricsStore(RedisMetricsBackend(settings.redis_url))
        if settings.redis_url
        else MetricsStore()
    )
    quick_actions = QuickActionCatalog(
        config,
        resolvers={
            "navigate": set(navigator.intents()),
            "faq": set(faq.keys()),
            "chat": {"recommend"},
        },
    )
    quick_actions.invalid()  # 任务 9.6：启动即做死链校验，坏卡留痕且不下发
    context = AppContext(
        settings=settings,
        config=config,
        sessions=sessions,
        limiter=limiter,
        recommend_limiter=recommend_limiter,
        desensitizer=desensitizer,
        faq=faq,
        intent=intent,
        safety=safety,
        profile=profile,
        llm=llm,
        feedback=FeedbackService(desensitizer, store=_build_feedback_store(settings)),
        navigator=navigator,
        operator=Operator(navigator),
        quick_actions=quick_actions,
        catalog=catalog,
        recommender=recommender,
        guide_service=Guide(recommender),
        metrics_store=metrics_store,
        latest_sessions=build_session_index(settings),
        llm_guard=llm_guard,
        recommend_limiter_factory=lambda max_requests, window_seconds: _build_account_limiter(
            max_requests,
            window_seconds,
            settings,
            key_prefix=RECOMMEND_LIMITER_KEY_PREFIX,
        ),
        recommend_rate_limits=(recommend_max, recommend_window),
    )
    if config_source is not None:
        context.watcher = ConfigWatcher(store=config, source=config_source, context=context)
        context.watcher.apply()
    return context


def get_ctx(request: Request) -> AppContext:
    return request.app.state.ctx


def get_identity(request: Request) -> Identity:
    return identity_from_headers(dict(request.headers))
