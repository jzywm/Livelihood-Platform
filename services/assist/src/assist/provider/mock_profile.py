"""PROFILE 端口替身：未成年人标识 + 画像/习惯权重（排序在 ASSIST 合成）。"""

from __future__ import annotations

from assist.port.profile import MinorProfile, ProfileWeight


class MockProfile:
    def __init__(
        self,
        mapping: dict[str, MinorProfile] | None = None,
        weights: dict[str, list[ProfileWeight]] | None = None,
    ) -> None:
        self._mapping = dict(mapping or {})
        self._weights = dict(weights or {})
        self.requests: list[str] = []
        self.weight_requests: list[str] = []

    async def minor_profile(self, account_id: str) -> MinorProfile:
        self.requests.append(account_id)
        # 未知账号 = 标识缺失（而非「非未成年」）：下游据此仅对敏感品类加严
        return self._mapping.get(account_id, MinorProfile(minor=False, age_band=None))

    async def recommend_weights(self, account_id: str) -> list[ProfileWeight]:
        self.weight_requests.append(account_id)
        # 未授权/未开个性化/样本不足 → 空权重（等价于纯规则排序）
        return list(self._weights.get(account_id, []))
