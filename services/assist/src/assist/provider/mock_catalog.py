"""候选端口替身：M1 演示数据（design G4；验收证据须标注「以演示数据演示」）。

演示数据必须覆盖 tasks 4.1 的四个场景，否则排序与 insufficient 无法在无商品域时验收：

1. 食材 10 条达标（信用 83~92、溯源完整、在售）：用于 40/30/20/10 排序断言与 AC-09 的
   ≥10 条演示候选；
2. 信用 70 一条：被「信用分 ≥ 80」阈值过滤；
3. 溯源不完整一条：被「溯源链完整」过滤；
4. 下架一条：被「在售」过滤；
5. 酒类仅一条信用 60：该品类全部不达标，用于 insufficient 断言。

达标商品中既保留原 3 条（信用 92 / 88 / 85），也包含信用 70、溯源不完整、下架、酒类
四类不达标样本；新增的 7 条均为演示用食材（tasks 3.3），仍由 SOURCE = "mock" 统一标注。

**演示数据可区分**：SOURCE = "mock" 是标注点，验收记录与日志据此标注「以演示数据演示」；
真实数据源实现不得沿用该标记，否则演示数据与真实候选不可区分（违反主 spec 该需求）。

关键词是**弱过滤**：演示数据只有 14 条（其中达标 10 条），口语化关键词（如「食堂」）
命中不了就硬过滤成空，故不命中时不做关键词过滤；真实数据源应严格过滤。
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import Any

from assist.port.catalog import CatalogItem, CatalogPort

#: 数据源标记（演示数据必须可区分）
SOURCE = "mock"

#: 候选源开关：挂在既有 assist.switches 族下，不新增第六族键（deploy 侧改配置即可切源）。
#: 族名/字段名分开，是为了既能按全名写进运维文档，又能按族读取（ConfigStore 按族取）。
_SWITCH_FAMILY = "assist.switches"
_SWITCH_FIELD = "catalog_provider"
PROVIDER_SWITCH_KEY = f"{_SWITCH_FAMILY}.{_SWITCH_FIELD}"
PROVIDER_NAME = "mock"

#: 「只看放心供应商」（T-06 动态标识）在 M1 的取数口径：信用分 ≥ 90
TRUSTED_CREDIT_THRESHOLD = 90.0

DEMO_ITEMS: tuple[CatalogItem, ...] = (
    CatalogItem(
        item_id="item_food_rice_001",
        name="五常大米 5kg",
        category="食材",
        price=59.9,
        credit_score=92.0,
        trace_complete=True,
        review_rate=0.96,
    ),
    CatalogItem(
        item_id="item_food_oil_002",
        name="非转基因食用油 5L",
        category="食材",
        price=79.0,
        credit_score=88.0,
        trace_complete=True,
        review_rate=0.94,
    ),
    CatalogItem(
        item_id="item_flour_003",
        name="高筋面粉 10kg",
        category="食材",
        price=45.0,
        credit_score=85.0,
        trace_complete=True,
        review_rate=0.90,
    ),
    CatalogItem(
        item_id="item_food_low_004",
        name="临期低价食用油 5L",
        category="食材",
        price=39.9,
        credit_score=70.0,
        trace_complete=True,
        review_rate=0.88,
    ),
    CatalogItem(
        item_id="item_food_broken_005",
        name="散装山货礼盒",
        category="食材",
        price=69.0,
        credit_score=90.0,
        trace_complete=False,
        review_rate=0.86,
    ),
    CatalogItem(
        item_id="item_food_off_006",
        name="试销下架杂粮礼盒",
        category="食材",
        price=75.0,
        credit_score=95.0,
        trace_complete=True,
        review_rate=0.92,
        on_sale=False,
    ),
    CatalogItem(
        item_id="item_wine_007",
        name="本地黄酒 500ml",
        category="酒类",
        price=128.0,
        credit_score=60.0,
        trace_complete=True,
        review_rate=0.80,
    ),
    # 以下 7 条为 tasks 3.3 扩容的演示用达标食材（无品牌/供应商，仅用于演示数据口径）；
    # 全部在售、溯源完整、信用分 ≥80，使默认演示池通过 eligible() 的候选恰好 10 条。
    CatalogItem(
        item_id="item_food_egg_008",
        name="恒温鲜鸡蛋 30 枚",
        category="食材",
        price=35.8,
        credit_score=91.0,
        trace_complete=True,
        review_rate=0.93,
    ),
    CatalogItem(
        item_id="item_food_noodle_009",
        name="原味挂面 5kg",
        category="食材",
        price=32.0,
        credit_score=87.0,
        trace_complete=True,
        review_rate=0.89,
    ),
    CatalogItem(
        item_id="item_food_soy_010",
        name="酿造生抽 1.8L",
        category="食材",
        price=26.9,
        credit_score=84.0,
        trace_complete=True,
        review_rate=0.91,
    ),
    CatalogItem(
        item_id="item_food_mushroom_011",
        name="干香菇 500g",
        category="食材",
        price=42.5,
        credit_score=90.0,
        trace_complete=True,
        review_rate=0.95,
    ),
    CatalogItem(
        item_id="item_food_milk_012",
        name="纯牛奶 250ml×24",
        category="食材",
        price=74.9,
        credit_score=89.0,
        trace_complete=True,
        review_rate=0.93,
    ),
    CatalogItem(
        item_id="item_food_longrice_013",
        name="东北长粒香米 10kg",
        category="食材",
        price=88.0,
        credit_score=86.0,
        trace_complete=True,
        review_rate=0.92,
    ),
    CatalogItem(
        item_id="item_food_beans_014",
        name="干黄豆 2.5kg",
        category="食材",
        price=38.0,
        credit_score=83.0,
        trace_complete=True,
        review_rate=0.87,
    ),
)

_TOKEN_SPLIT = re.compile(r"[\s,，、/|]+")


def _tokens(keyword: str) -> list[str]:
    return [token for token in _TOKEN_SPLIT.split(keyword.strip()) if token]


class MockCatalog:
    """候选端口替身：内置演示数据，calls 为调用计数（便于断言取数次数）。"""

    #: 演示数据标记（实例属性同名，便于验收/日志读取）
    source = SOURCE

    def __init__(self, items: Iterable[CatalogItem] | None = None) -> None:
        self._items: tuple[CatalogItem, ...] = tuple(DEMO_ITEMS if items is None else items)
        self.calls = 0

    @property
    def items(self) -> list[CatalogItem]:
        """演示数据副本（诊断用）。"""
        return list(self._items)

    async def candidates(
        self,
        *,
        category: str | None = None,
        keyword: str | None = None,
        budget_min: float | None = None,
        budget_max: float | None = None,
        trusted_only: bool = False,
    ) -> list[CatalogItem]:
        self.calls += 1
        items = list(self._items)
        if category:
            items = [item for item in items if item.category == category]
        items = self._filter_keyword(items, keyword)
        if budget_min is not None:
            items = [item for item in items if item.price >= budget_min]
        if budget_max is not None:
            items = [item for item in items if item.price <= budget_max]
        if trusted_only:
            items = [item for item in items if item.credit_score >= TRUSTED_CREDIT_THRESHOLD]
        # 返回副本：调用方（服务层/测试）改返回值不能改到取数实现内部状态
        return items

    @staticmethod
    def _filter_keyword(items: list[CatalogItem], keyword: str | None) -> list[CatalogItem]:
        tokens = _tokens(keyword) if keyword else []
        if not tokens:
            return items
        hit = [
            item
            for item in items
            if any(token in item.name or (item.category and token in item.category) for token in tokens)
        ]
        # 演示数据覆盖有限：不命中时不做硬过滤，否则演示必空（真实源实现应严格过滤）
        return hit or items


def build_catalog(config: Any | None = None, *, live: CatalogPort | None = None) -> CatalogPort:
    """按配置开关选择候选源（design G4）：assist.switches.catalog_provider = mock|live。

    config 只要鸭子类型的 get(key, default)。缺省 mock（M1 演示数据）；配成 live 但装配层
    未注入实现时**显式失败**，而不是拿演示数据冒充真实候选（主 spec 要求两者可区分）。
    未知取值一律回退 mock：拼错一个值不该让推荐整条路径起不来。
    """
    value = PROVIDER_NAME
    if config is not None:
        switches = config.get(_SWITCH_FAMILY, {}) or {}
        if isinstance(switches, Mapping):
            value = str(switches.get(_SWITCH_FIELD, PROVIDER_NAME)).strip().lower()
    if value == "live":
        if live is None:
            raise NotImplementedError(
                "live 候选源尚未接入：请注入 CatalogPort 实现后再切源（design G4，M2 PROD 落地）"
            )
        return live
    return MockCatalog()
