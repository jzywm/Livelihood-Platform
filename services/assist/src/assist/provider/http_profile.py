"""PROFILE 出向端口适配器：未成年人标识（主 spec R1）与画像·习惯权重（design G5 ②）。

契约（tasks.md 5.1）：内部 Token + traceId + 超时/熔断/**降级不抛**——本适配器是推荐链路的
可选项，取不到就是"没有画像"，绝不能因此让整次推荐失败：

- 未成年标识缺失 → `MinorProfile(minor=False, age_band=None)`。注意这**不等于**"已确认非未成年"：
  `age_band` 为 None 即标识缺失，未成年敏感品类的加严由内容安全层按此判据处理（主 spec R1）。
- 权重缺失/为空 → 空列表，等价于纯规则排序（权重是**系数**，1 为中性，design G5）。
- 单条权重坏数据（缺 factor_code、weight 非数字）→ 跳过该条，不整条链路炸掉。

## 路径两个、字段两套（都待确认）

- `path`：未成年标识取数入口。
- `weights_path`：画像权重入口（design G5 写的是 PROFILE 的 recommend 接口，与标识入口不同）；
  缺省复用 `path`，因为装配层完全可以只配一个聚合入口。
- 字段名同时认 camelCase 与 snake_case（`minorFlag`/`minor`、`ageBand`/`age_band`、
  `factorCode`/`factor_code`）：上游命名未在文档中钉死，硬套一种写法会静默丢数据。

（待确认：PROFILE 内部接口路径与字段名——docs 只有对外契约
（services/profile/docs/openapi.yaml v1.2.0 的 /profile/recommend 返回 weights[] + minorFlag/ageBand），
服务间内部接口未定义；故两个路径都由装配层注入。）
"""

from __future__ import annotations

from typing import Any

from assist.core.errors import AssistError
from assist.core.http import (
    InternalHttpClient,
    coerce_bool,
    coerce_number,
    resolve_path,
    unwrap_envelope,
)
from assist.core.logging import get_logger, log_event
from assist.port.profile import MinorProfile, ProfileWeight

_logger = get_logger("assist.provider.http_profile")

#: 未成年标识字段候选名（camelCase 为 PROFILE v1.2.0 写法）
_MINOR_KEYS = ("minorFlag", "minor", "minor_flag")
_AGE_BAND_KEYS = ("ageBand", "age_band")
#: 权重字段候选名
_WEIGHTS_KEYS = ("weights",)
_FACTOR_KEYS = ("factor_code", "factorCode")
_SAMPLE_SIZE_KEYS = ("sample_size", "sampleSize")

#: 权重缺省系数（1 = 中性，不改变规则排序）
NEUTRAL_WEIGHT = 1.0
#: 权重缺省来源（PROFILE v1.2.0 的 source 枚举首项）
DEFAULT_SOURCE = "PROFILE_TAG"


class HttpProfile:
    """经内部 HTTP 接口取画像；任何取值失败都回退缺省，不向编排层抛异常。

    `path` 与 `weights_path` 都由装配层给出（模块内无业务路径字面量）；权重入口支持
    `{account_id}` 模板，否则 account_id 走查询参数/POST 体。
    """

    def __init__(
        self, client: InternalHttpClient, path: str, *, weights_path: str | None = None
    ) -> None:
        self._client = client
        self._path = path
        self._weights_path = weights_path or path

    async def minor_profile(self, account_id: str) -> MinorProfile:
        path, params = resolve_path(self._path, account_id=account_id)
        try:
            payload = await self._client.get_json(path, params=params or None)
        except AssistError as exc:
            log_event(
                _logger,
                "assist.port.profile.degraded",
                level="WARNING",
                path=path,
                code=getattr(exc, "code", None),
            )
            return MinorProfile(minor=False, age_band=None)
        return self._to_minor_profile(unwrap_envelope(payload))

    async def recommend_weights(self, account_id: str) -> list[ProfileWeight]:
        path, params = resolve_path(self._weights_path, account_id=account_id)
        try:
            payload = await self._client.post_json(
                path, payload=dict(params) if params else {"account_id": account_id}
            )
        except AssistError as exc:
            log_event(
                _logger,
                "assist.port.profile.weights_degraded",
                level="WARNING",
                path=path,
                code=getattr(exc, "code", None),
            )
            return []
        data = unwrap_envelope(payload)
        # PROFILE 内部读把「已删除 / 关闭个性化」统一投影为 personalized=false；
        # 这是现有契约里唯一的删除/关闭标记（无 deletedAt 时间戳），读到时不得再用权重。
        if isinstance(data, dict) and data.get("personalized") is False:
            return []
        return self._to_weights(data)

    @staticmethod
    def _to_minor_profile(data: dict) -> MinorProfile:
        """字段缺失 → age_band 为 None（标识缺失），minor 只在明确 true 时为真。"""

        minor = coerce_bool(_first(data, _MINOR_KEYS))
        age_band = _first(data, _AGE_BAND_KEYS)
        return MinorProfile(
            minor=bool(minor),
            age_band=str(age_band) if isinstance(age_band, (str, int)) else None,
        )

    @staticmethod
    def _to_weights(data: dict) -> list[ProfileWeight]:
        raw = _first(data, _WEIGHTS_KEYS)
        if not isinstance(raw, list):
            return []
        weights: list[ProfileWeight] = []
        for entry in raw:
            if not isinstance(entry, dict):
                continue
            factor_code = _first(entry, _FACTOR_KEYS)
            if not isinstance(factor_code, str) or not factor_code:
                continue
            weight = coerce_number(entry.get("weight"))
            source = entry.get("source")
            sample_size = coerce_number(_first(entry, _SAMPLE_SIZE_KEYS))
            weights.append(
                ProfileWeight(
                    factor_code=factor_code,
                    weight=NEUTRAL_WEIGHT if weight is None else weight,
                    source=source if isinstance(source, str) and source else DEFAULT_SOURCE,
                    confidence=coerce_number(entry.get("confidence")),
                    sample_size=int(sample_size) if sample_size is not None else None,
                    evidence=entry.get("evidence") if isinstance(entry.get("evidence"), str) else None,
                )
            )
        return weights


def _first(data: dict, keys: tuple[str, ...]) -> Any:
    """按候选名依次取第一个非 None 值（命名差异容错）。"""

    for key in keys:
        value = data.get(key)
        if value is not None:
            return value
    return None
