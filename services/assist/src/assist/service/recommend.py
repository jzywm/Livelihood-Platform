"""推荐编排（tasks 4.2 / 4.3 / 4.5；J-03，B-03）。

服务只做编排与口径收口，排序/理由在 service.ranking（纯函数），取数在 CatalogPort：

1. 权重取配置族 assist.recommend.weights（缺省 40/30/20/10、阈值 80），热更新即时生效；
2. 候选 = 取数端口结果 → eligible（在售 + 信用 ≥ 阈值 + 溯源完整）；
3. 画像权重 = PROFILE 的 weights[]（未授权/未开个性化 → 空 → 等价纯规则排序）；
4. insufficient = **达标候选为 0**（严格口径，不自造数量阈值，不硬凑）；
5. notice 如实提示：候选不足一条话术，强监管品类一条行政许可边界提示；
6. 同品同价：price 原样取自 CatalogItem，本模块不对 price 做任何乘法/偏移；
7. mode/degraded/personalized/demo（tasks 2.1 / 3.2）：画像权重为空回退通用排序并标
   `mode=GENERAL`；候选来自演示目录时 `demo=true`，供前端标「演示数据」。

非竞价与强监管边界（任务 4.5）：对外字段由 to_candidate_dict 白名单收口（无付费置顶、
无虚假销量字段）；农资/医美只做信息推荐 + 溯源核验提示，不替代行政许可。
"""

from __future__ import annotations

import json
import time
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from assist.core.http import STATE_OPEN
from assist.core.logging import get_logger, log_event
from assist.core.metrics import counters
from assist.port.catalog import CatalogPort
from assist.port.llm import LlmPort
from assist.port.profile import ProfilePort
from assist.port.llm import LlmUnavailable
from assist.service.llm_guard import LlmCostGuard
from assist.service.metrics_job import LLM_CALLS_TOTAL, RECOMMEND_REQUESTS_TOTAL
from assist.service.profile_cache import ProfileCache
from assist.service.ranking import (
    DEFAULT_WEIGHTS,
    eligible,
    rank,
    to_candidate_dict,
)

_logger = get_logger("assist.service.recommend")

#: 权重配置键（README §4.3 五族键之一）：改权重即改排序口径，代码不动
CONFIG_KEY = "assist.recommend.weights"

#: 候选不足的如实提示（27 §4.1：不臆断、不硬凑）
INSUFFICIENT_NOTICE = "当前品类符合「放心」标准的在售商品较少，请调整筛选条件"

#: 推荐模式（tasks 2.1）：PERSONALIZED = 画像权重参与排序；GENERAL = 纯规则通用排序。
MODE_PERSONALIZED = "PERSONALIZED"
MODE_GENERAL = "GENERAL"

#: 降级来源码（tasks 2.1 的 degraded 字段；只记来源码，不记任何原始画像字段）。
DEGRADED_PROFILE_MISSING = "profile_missing"
DEGRADED_PERSONALIZATION_OFF = "personalization_off"
DEGRADED_LLM = "llm"
DEGRADED_INSUFFICIENT = "insufficient"
DEGRADED_PAGE_FALLBACK = "page_fallback"

#: 整页回退提示（catalog 取数失败时返回结构化降级信号，由前端决定回落 PROD 全局快照/错误态）
PAGE_FALLBACK_NOTICE = "推荐服务暂时不可用，请稍后重试，页面将展示通用推荐"

#: 模型通道不可用/预算耗尽时的通用推荐提示（AC-09：“标「通用推荐」”）
GENERAL_RECOMMENDATION_NOTICE = "当前为通用推荐（模型通道不可用或当日额度已用尽）"

#: 演示候选源标记（与 MockCatalog/SOURCE 一致；真实数据源不得沿用）。
DEMO_SOURCE = "mock"

#: 强监管品类：只做信息撮合 + 溯源核验，不替代行政许可（PRD R-09 / AC-C4）
REGULATED_CATEGORIES = ("农资", "医美")
REGULATION_NOTICE = (
    "农资/医美等强监管品类：平台只提供信息推荐与溯源核验，不替代行政许可，"
    "请以页面资质与许可信息为准。"
)


@dataclass(frozen=True)
class RecommendOutcome:
    """推荐结果（openapi RecommendResult 的 data）。

    - candidates / insufficient / notice：既有字段，不改名不删；
    - mode：PERSONALIZED（画像权重参与排序）/ GENERAL（回退纯规则通用排序）；
    - degraded：降级来源码；未降级为 None；
    - demo：候选来自演示目录（MockCatalog）时为 True，前端据此标「演示数据」；
    - personalized：是否启用了个性化（与 mode == PERSONALIZED 一致）。
    """

    candidates: list[dict]
    insufficient: bool
    notice: str | None
    mode: str = MODE_GENERAL
    degraded: str | None = None
    demo: bool = False
    personalized: bool = False


def _is_regulated(category: str | None) -> bool:
    if not category:
        return False
    return any(name in category for name in REGULATED_CATEGORIES)


@dataclass(frozen=True)
class SynthesisOutcome:
    """模型串句结果（tasks 4.2）：text 为最终文案，used_llm 表示是否成功调用模型。"""

    text: str
    used_llm: bool
    degraded: str | None = None


def structured_reasons(candidate: Mapping[str, Any]) -> str:
    """结构化回退文案：候选真实理由按原顺序以中文分号拼接。"""
    reasons = candidate.get("reasons") or []
    return "；".join(str(reason) for reason in reasons)


class Recommender:
    """推荐服务：注入取数端口与画像端口（替身由装配层选择，service 不 import provider）。"""

    def __init__(
        self,
        catalog: CatalogPort,
        profile: ProfilePort | None = None,
        config: Any | None = None,
        llm: LlmPort | None = None,
        profile_cache: ProfileCache | None = None,
        llm_guard: LlmCostGuard | None = None,
    ) -> None:
        self._catalog = catalog
        self._profile = profile
        self._config = config
        self._llm = llm
        self._profile_cache = profile_cache or ProfileCache()
        self._llm_guard = llm_guard or LlmCostGuard(config=config)

    def _llm_available(self) -> bool:
        """模型通道是否可用（tasks 2.2 模型失败降级）。

        判定只看状态、不触发 LLM 调用（首页列表模式 0 次 LLM）：
        1. `assist.switches.llm_enabled=false`：显式故障注入/关闭模型通道；
        2. LLM 自带熔断器处于 open：真实调用已连续失败，本请求不再尝试。

        `llm=None` 时仅按开关判定（兼容无 LLM 的直接构造与既有单测）。
        """
        if self._config is not None:
            switches = self._config.get("assist.switches", None)
            if isinstance(switches, Mapping) and not bool(switches.get("llm_enabled", True)):
                return False
        breaker = getattr(self._llm, "breaker", None) if self._llm is not None else None
        if breaker is not None and getattr(breaker, "state", None) == STATE_OPEN:
            return False
        # 日调用额度已用尽：不再调用模型（AC-09 预算耗尽降级）
        if self._llm_guard.exhausted():
            return False
        return True

    def invalidate_profile(self, account_id: str) -> None:
        """显式失效画像缓存（供 PROFILE 删除画像后的接线调用）。"""
        self._profile_cache.invalidate(account_id)

    def _log_trace(
        self,
        *,
        path: str,
        timings: dict[str, float],
        outcome: RecommendOutcome,
        started: float,
    ) -> None:
        """每个推荐请求一条三问日志：路径 / 各步耗时 / 是否降级（AC-18）。"""
        timings = dict(timings)
        timings["totalMs"] = round((time.perf_counter() - started) * 1000, 3)
        log_event(
            _logger,
            "assist.recommend.trace",
            path=path,
            timings=timings,
            degraded=outcome.degraded,
            mode=outcome.mode,
            llmCalls=0,
            candidates=len(outcome.candidates),
            demo=outcome.demo,
        )

    def _page_fallback(self, *, path: str = "list", timings: dict[str, float] | None = None, started: float | None = None) -> RecommendOutcome:
        """catalog 取数失败：返回可识别的结构化降级信号，不让推荐请求 500。

        M1 不接 PROD、也没有 PROD 全局快照来源，因此这里**不伪造候选**：候选为空、
        `degraded=page_fallback`，由前端按 design D4 回落 PROD 全局快照/错误态。
        """
        outcome = RecommendOutcome(
            candidates=[],
            insufficient=True,
            notice=PAGE_FALLBACK_NOTICE,
            mode=MODE_GENERAL,
            degraded=DEGRADED_PAGE_FALLBACK,
            demo=getattr(self._catalog, "source", None) == DEMO_SOURCE,
            personalized=False,
        )
        log_event(
            _logger,
            "assist.recommend.degraded",
            level="WARNING",
            mode=outcome.mode,
            degraded=outcome.degraded,
            insufficient=outcome.insufficient,
            demo=outcome.demo,
        )
        if started is not None:
            self._log_trace(
                path=path,
                timings=timings or {},
                outcome=outcome,
                started=started,
            )
        return outcome

    def _weights(self) -> dict[str, float]:
        """配置权重；配置源缺失或键不全/类型异常时按缺省值兜底（坏配置不拖垮推荐）。"""
        raw: Mapping[str, Any] = DEFAULT_WEIGHTS
        if self._config is not None:
            configured = self._config.get(CONFIG_KEY, DEFAULT_WEIGHTS)
            if isinstance(configured, Mapping):
                raw = configured
        merged = dict(DEFAULT_WEIGHTS)
        for key, value in raw.items():
            if key in merged:
                try:
                    merged[key] = float(value)
                except (TypeError, ValueError):
                    continue
        return merged

    async def recommend(
        self,
        account_id: str,
        *,
        category: str | None = None,
        keyword: str | None = None,
        budget_min: float | None = None,
        budget_max: float | None = None,
        trusted_only: bool = False,
        limit: int = 10,
        path: str = "list",
    ) -> RecommendOutcome:
        started = time.perf_counter()
        timings: dict[str, float] = {}
        counters().inc(RECOMMEND_REQUESTS_TOTAL)
        weights = self._weights()
        threshold = weights.get("credit_threshold", DEFAULT_WEIGHTS["credit_threshold"])
        catalog_started = time.perf_counter()
        try:
            found = await self._catalog.candidates(
                category=category,
                keyword=keyword,
                budget_min=budget_min,
                budget_max=budget_max,
                trusted_only=trusted_only,
            )
        except Exception as exc:  # noqa: BLE001 - 取数失败必须回退，不允许整页白屏
            # 只记异常类型，不记请求原文/候选内容
            log_event(
                _logger,
                "assist.recommend.catalog_failed",
                level="ERROR",
                error=type(exc).__name__,
            )
            timings["catalogMs"] = round((time.perf_counter() - catalog_started) * 1000, 3)
            return self._page_fallback(path=path, timings=timings, started=started)
        timings["catalogMs"] = round((time.perf_counter() - catalog_started) * 1000, 3)
        pool = eligible(found, threshold=threshold)
        # 模型不可用时直接回退通用规则：不取画像（避免应用画像后仍标 GENERAL 的自相矛盾）
        llm_available = self._llm_available()
        # 画像权重：端口返回的只是系数；未授权/未开个性化时为空 = 纯规则排序。
        # 缓存 10 分钟（9.1）：命中缓存不再访问 PROFILE，每请求读取 ≤1 次。
        profile_started = time.perf_counter()
        profile_weights: list = []
        if llm_available and self._profile is not None:
            cached = self._profile_cache.get(account_id)
            if cached is None:
                cached = list(await self._profile.recommend_weights(account_id) or [])
                self._profile_cache.set(account_id, cached)
            profile_weights = cached
        timings["profileMs"] = round((time.perf_counter() - profile_started) * 1000, 3)
        rank_started = time.perf_counter()
        ranked = rank(pool, weights=weights, profile_weights=profile_weights)
        capped = ranked[: max(0, int(limit))] if limit is not None else ranked
        candidates = [to_candidate_dict(entry) for entry in capped]

        insufficient = not pool
        notices: list[str] = []
        if insufficient:
            notices.append(INSUFFICIENT_NOTICE)
        if _is_regulated(category):
            notices.append(REGULATION_NOTICE)
        if not llm_available:
            notices.append(GENERAL_RECOMMENDATION_NOTICE)
        notice = "；".join(notices) if notices else None

        # 模型失败优先标 llm：它会让本请求强制回落通用规则，需对调用方可辨别。
        if not llm_available:
            mode = MODE_GENERAL
            degraded: str | None = DEGRADED_LLM
        # 画像权重为空 = 回退通用规则排序：如实标注 mode=GENERAL 与 personalized=False
        elif profile_weights:
            mode = MODE_PERSONALIZED
            degraded = None
        else:
            mode = MODE_GENERAL
            degraded = (
                DEGRADED_PROFILE_MISSING
                if self._profile is None
                else DEGRADED_PERSONALIZATION_OFF
            )
        if insufficient:
            # 候选不足本身也是一种降级路径；仅在无画像降级来源时标注，避免覆盖更具体的原因
            degraded = degraded or DEGRADED_INSUFFICIENT
        demo = getattr(self._catalog, "source", None) == DEMO_SOURCE
        outcome = RecommendOutcome(
            candidates=candidates,
            insufficient=insufficient,
            notice=notice,
            mode=mode,
            degraded=degraded,
            demo=demo,
            personalized=(mode == MODE_PERSONALIZED),
        )
        if outcome.degraded is not None:
            log_event(
                _logger,
                "assist.recommend.degraded",
                level="WARNING",
                mode=outcome.mode,
                degraded=outcome.degraded,
                insufficient=outcome.insufficient,
                demo=outcome.demo,
            )
        timings["rankMs"] = round((time.perf_counter() - rank_started) * 1000, 3)
        self._log_trace(path=path, timings=timings, outcome=outcome, started=started)
        return outcome

    async def synthesize(
        self,
        candidates: list[dict],
        *,
        role: str | None = None,
        endpoint: str | None = None,
    ) -> SynthesisOutcome:
        """模型串句（4.2）：最多调用 LLM 一次；失败/超时/额度耗尽回退结构化拼接。

        只把候选已有结构化理由交给模型串句，不传用户身份、不新增事实；列表模式不调用本方法。
        """
        if not candidates:
            return SynthesisOutcome(text="", used_llm=False, degraded=None)
        fallback = structured_reasons(candidates[0])
        if not self._llm_available() or self._llm is None:
            return SynthesisOutcome(text=fallback, used_llm=False, degraded=DEGRADED_LLM)
        if not self._llm_guard.try_acquire(
            "recommend.synthesize", role=role, endpoint=endpoint
        ):
            return SynthesisOutcome(text=fallback, used_llm=False, degraded=DEGRADED_LLM)
        counters().inc(LLM_CALLS_TOTAL)
        payload = {
            "name": candidates[0].get("name"),
            "reasons": list(candidates[0].get("reasons") or []),
        }
        messages = [
            {
                "role": "system",
                "content": (
                    "你是平台导购助手。只能把下面给定的结构化理由串成通顺的一句话，"
                    "不得新增、删除或改写事实，不得给出价格、信用结论或推荐清单，"
                    "不使用用户身份信息。"
                ),
            },
            {
                "role": "user",
                "content": json.dumps(payload, ensure_ascii=False),
            },
        ]
        try:
            reply = await self._llm.complete(messages=messages, timeout_seconds=3.0)
        except LlmUnavailable:
            return SynthesisOutcome(text=fallback, used_llm=False, degraded=DEGRADED_LLM)
        except Exception:  # noqa: BLE001 - 模型任何异常都必须回退结构化文案
            return SynthesisOutcome(text=fallback, used_llm=False, degraded=DEGRADED_LLM)
        text = (getattr(reply, "text", "") or "").strip()
        if not text:
            return SynthesisOutcome(text=fallback, used_llm=False, degraded=DEGRADED_LLM)
        return SynthesisOutcome(text=text, used_llm=True, degraded=None)
