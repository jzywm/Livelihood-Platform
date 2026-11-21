"""PROFILE 出向端口：未成年人标识 / 年龄段（主 spec R1）与画像·习惯权重（PROFILE v1.2.0）。"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

#: 权重来源（对应 PROFILE v1.2.0 的 source 枚举）
WEIGHT_SOURCES = ("PROFILE_TAG", "HABIT", "HABIT_FACTOR")


@dataclass(frozen=True)
class MinorProfile:
    """未成年标识；age_band 为未获授权或缺失时的 None。"""

    minor: bool
    age_band: str | None = None


@dataclass(frozen=True)
class ProfileWeight:
    """一条叠加权重：weight 为系数（1 表示中性），只影响排序、不影响价格。"""

    factor_code: str
    weight: float = 1.0
    source: str = "PROFILE_TAG"
    confidence: float | None = None
    sample_size: int | None = None
    evidence: str | None = None


class ProfilePort(Protocol):
    async def minor_profile(self, account_id: str) -> MinorProfile: ...

    async def recommend_weights(self, account_id: str) -> list[ProfileWeight]: ...
