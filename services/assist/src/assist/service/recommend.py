"""推荐编排（tasks 4.2 / 4.3 / 4.5；J-03，B-03）。

服务只做编排与口径收口，排序/理由在 service.ranking（纯函数），取数在 CatalogPort：

1. 权重取配置族 assist.recommend.weights（缺省 40/30/20/10、阈值 80），热更新即时生效；
2. 候选 = 取数端口结果 → eligible（在售 + 信用 ≥ 阈值 + 溯源完整）；
3. 画像权重 = PROFILE 的 weights[]（未授权/未开个性化 → 空 → 等价纯规则排序）；
4. insufficient = **达标候选为 0**（严格口径，不自造数量阈值，不硬凑）；
5. notice 如实提示：候选不足一条话术，强监管品类一条行政许可边界提示；
6. 同品同价：price 原样取自 CatalogItem，本模块不对 price 做任何乘法/偏移。

非竞价与强监管边界（任务 4.5）：对外字段由 to_candidate_dict 白名单收口（无付费置顶、
无虚假销量字段）；农资/医美只做信息推荐 + 溯源核验提示，不替代行政许可。
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from assist.port.catalog import CatalogPort
from assist.port.profile import ProfilePort
from assist.service.ranking import (
    DEFAULT_WEIGHTS,
    eligible,
    rank,
    to_candidate_dict,
)

#: 权重配置键（README §4.3 五族键之一）：改权重即改排序口径，代码不动
CONFIG_KEY = "assist.recommend.weights"

#: 候选不足的如实提示（27 §4.1：不臆断、不硬凑）
INSUFFICIENT_NOTICE = "当前品类符合「放心」标准的在售商品较少，请调整筛选条件"

#: 强监管品类：只做信息撮合 + 溯源核验，不替代行政许可（PRD R-09 / AC-C4）
REGULATED_CATEGORIES = ("农资", "医美")
REGULATION_NOTICE = (
    "农资/医美等强监管品类：平台只提供信息推荐与溯源核验，不替代行政许可，"
    "请以页面资质与许可信息为准。"
)


@dataclass(frozen=True)
class RecommendOutcome:
    """推荐结果（openapi RecommendResult 的 data）：候选、是否不足、如实提示。"""

    candidates: list[dict]
    insufficient: bool
    notice: str | None


def _is_regulated(category: str | None) -> bool:
    if not category:
        return False
    return any(name in category for name in REGULATED_CATEGORIES)


class Recommender:
    """推荐服务：注入取数端口与画像端口（替身由装配层选择，service 不 import provider）。"""

    def __init__(
        self,
        catalog: CatalogPort,
        profile: ProfilePort | None = None,
        config: Any | None = None,
    ) -> None:
        self._catalog = catalog
        self._profile = profile
        self._config = config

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
    ) -> RecommendOutcome:
        weights = self._weights()
        threshold = weights.get("credit_threshold", DEFAULT_WEIGHTS["credit_threshold"])
        found = await self._catalog.candidates(
            category=category,
            keyword=keyword,
            budget_min=budget_min,
            budget_max=budget_max,
            trusted_only=trusted_only,
        )
        pool = eligible(found, threshold=threshold)
        # 画像权重：端口返回的只是系数；未授权/未开个性化时为空 = 纯规则排序
        profile_weights = (
            await self._profile.recommend_weights(account_id) if self._profile is not None else []
        )
        ranked = rank(pool, weights=weights, profile_weights=profile_weights)
        capped = ranked[: max(0, int(limit))] if limit is not None else ranked
        candidates = [to_candidate_dict(entry) for entry in capped]

        insufficient = not pool
        notices: list[str] = []
        if insufficient:
            notices.append(INSUFFICIENT_NOTICE)
        if _is_regulated(category):
            notices.append(REGULATION_NOTICE)
        notice = "；".join(notices) if notices else None
        return RecommendOutcome(candidates=candidates, insufficient=insufficient, notice=notice)
