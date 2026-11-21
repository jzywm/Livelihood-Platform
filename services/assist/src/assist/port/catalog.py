"""推荐候选取数端口（design G4；主 spec「推荐候选取数端口与演示数据标注」）。

端口契约固定：入参为品类/关键词/预算/trustedOnly，出参为候选条目（er.md §6.5 字段），
M2 接 PROD 只加实现、不改对外契约（切换数据源不改请求/响应字段）。取数实现不得在
service 里被写死——排序与理由是 ASSIST 的职责，取数是可替换的。

本模块只描述契约，不含任何实现，也不 import service/provider（分层：port → core）。
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class CatalogItem:
    """一条候选商品（er.md §6.5）。price 为平台公示价，对所有人同价（不杀熟、不参与画像改写）。

    on_sale 是「在售」标记：下架商品不进入推荐候选（tasks 4.2 的第一道过滤）。
    """

    item_id: str
    name: str
    category: str | None
    price: float
    credit_score: float
    trace_complete: bool
    review_rate: float
    on_sale: bool = True


class CatalogPort(Protocol):
    """候选取数端口：只取数，不做达标过滤、不做排序（那两件事在 service 层，可被断言）。"""

    async def candidates(
        self,
        *,
        category: str | None = None,
        keyword: str | None = None,
        budget_min: float | None = None,
        budget_max: float | None = None,
        trusted_only: bool = False,
    ) -> list[CatalogItem]: ...


#: design G4 文档里的端口名（CandidateProvider）；实现上以 CatalogPort 为准，此处保留别名，
#: 避免「文档说一个名、代码写另一个名」。
CandidateProvider = CatalogPort
