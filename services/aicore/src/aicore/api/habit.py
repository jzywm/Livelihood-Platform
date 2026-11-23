"""习惯与购买影响因素的无状态计算接口（服务端间，PROFILE → AICORE）。`tasks.md` 1.4。

**契约来源**：`docs/openapi.yaml` 的 `x-external-interfaces.endpoints` 里
`POST /aicore/habit/summarize` 那一条（请求 / 响应字段、`hab_` / `fac_` 业务号、十类因素码、
错误码）。契约是接口的**唯一可手改源**，本模块不新增字段、不改字段名；逐字段比对由
`tests/api/test_habit_contract.py` 现读那份 YAML 完成。

## 本接口只做四件事

1. **内部 Token 校验**（`X-Internal-Token`）：缺失 / 不符 → `2001` / HTTP 401。
   本接口不在前端暴露（契约逐字「前端永远不调用此接口」）；
2. **入参校验**：字段缺失 / 类型错走框架校验路径（HTTP 422 + `1xxx` 平台信封，
   `core/errors.py` 统一出口）；本接口自己声明的规则（窗口起始日不得晚于结束日、
   计算参数非法）走 `ParamError(1003)` / HTTP 400。**两条路径都不得 500**；
3. **调纯函数计算**：90 天滚动窗口、`0.5 ** (days_ago / 30)` 时间衰减、最小样本量 20 的
   置信度折减、十类因素权重归一，全部由 `service/habit/{engine,decay,evidence}.py` 提供。
   本模块 MUST NOT 重新实现其中任何一条公式（`design.md` D3；R4 防两套算法分叉）；
4. **生成业务号 + 回平台信封**：`habitId` = `hab_` + UUID、`factorId` = `fac_` + UUID，
   由 `core/idgen.py` 的 `new_id` 统一发号（总长恒 32，与 `er.md` §5.4 的 `varchar(32)` 一致）；
   PROFILE 原样落库、不重新发号（`design.md` D4）。

## 只算不存（spec「AICORE 不落库」/ R1）

本模块**不 import** `aicore.repository.*`、不取数据库会话、不写文件、不新增任何表或迁移；
计算过程无 IO。这条不是注释承诺，而是有判据的：`tests/api/test_habit_summarize.py` 在
一次真请求前后用挂在引擎上的 SQL 记录器断言**一条语句都没有发生**（并另有一条正例证明
记录器有刻度），另有一条静态断言本模块没有任何通往持久化的依赖。

## 两处口径来自契约，不是本模块自定

- **样本不足回空数组**：契约 `isEmpty` 逐字「true → habits/factors 为空数组，不硬凑」，
  故 `summarize()` 给出的低置信度结论在 `isEmpty=true` 时**不投影**为响应条目。
  置信度折减本身仍由 `decay.confidence` 提供（其曲线有独立单测），本模块**不重算**；
- **十类因素码固定**：`PRICE` / `CREDIT` / `TRACE` / `REVIEW` / `DELIVERY` / `BRAND` /
  `PROMO` / `SPEC` / `FRESHNESS` / `CERT`，码表外的码由 engine 忽略（只进理由不计分）。

## 证据条目只输出契约声明的字段（如实登记的取舍）

`service/habit/evidence.py` 的 `Evidence` 有三项：时间 / 标的 / 可读说明。契约在**两侧声明不同**：

- `habits[].evidence[]`：`summary`（必填）+ `occurredAt`（可选，`format: date-time`）；
- `factors[].evidence[]`：**只有** `summary`。

故响应拆成两个模型（`HabitEvidenceItem` / `FactorEvidenceItem`），各按自己那一侧的契约投影；
「标的」留在 `summary` 的可读说明里（`evidence.py` 生成的句子本就含品类）。JSON Schema 默认允许
额外属性，但消费方无从依赖未声明的字段，多输出一个键只会让「以契约为准」这句话失效。

## 内部 Token 校验为何落在这里（已知边界）

`core/security.py` 目前仍是单行 docstring 占位（"第 4 组实现"），全仓没有可复用的内部 Token
校验实现，而本组写域不含该文件。故校验以本模块的 `require_internal_token` 依赖落地
（`settings.internal_token` + `secrets.compare_digest`，恒定时间比较）。
`core/security.py` 落地后应把这段判定收敛过去，MUST NOT 长期并存两份。
"""

from __future__ import annotations

import secrets
from datetime import UTC, date, datetime, time
from enum import StrEnum
from typing import Annotated, Any, Final, Literal

from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel, Field, StringConstraints

from aicore.api.deps import get_now, get_settings
from aicore.core.config import Settings
from aicore.core.envelope import Envelope
from aicore.core.errors import PARAM_VALUE_CODE, ParamError, UnauthorizedError
from aicore.core.idgen import new_id
from aicore.service.habit import (
    DEFAULT_WINDOW_DAYS,
    FACTOR_CODES,
    MIN_SAMPLE_COUNT,
    BehaviorDailyAgg,
    Evidence,
    HabitSummary,
    summarize,
)

#: 内部 Token 请求头（契约「服务端间鉴权（内部 Token）」）。
#: 与 `api/deps.py` 的账号头常量同一取向：头名集中一处，MUST NOT 在各处散写字面量。
INTERNAL_TOKEN_HEADER: Final = "X-Internal-Token"

#: 请求缺省样本来源：契约「样本来源诚信标记（缺省 BEHAVIOR）」。
#: M1 无交易数据时必须如实标 `BEHAVIOR`（spec「无交易期样本来源如实标注」）。
DEFAULT_SAMPLE_SOURCE: Final = "BEHAVIOR"

#: 窗口天数的防御上限（10 年）。
#: 契约只写 `format: int32`（约 21 亿）；而 `periodEnd` 往回减 21 亿天会让日期运算溢出
#: （`OverflowError` → 500），违反「窗口非法不得 500」。10 年窗口已远超 90 天的业务口径，
#: 故在入参处收紧到可算范围，超限按 `1003`（枚举或范围非法）拒绝。
MAX_WINDOW_DAYS: Final = 3650

#: 业务号生成的 kind（`core/idgen.py` 的前缀表）：`hab_` / `fac_`。
HABIT_ID_KIND: Final = "habit"
FACTOR_ID_KIND: Final = "factor"

#: 衰减半衰期（天）：`design.md` D3 的 `0.5 ** (days_ago / 30)`。
#: 只在**回执血缘** `modelMeta` 里写这个数；真正的衰减计算仍只由
#: `service/habit/decay.py::decay_weight` 完成，本模块不重算公式（R4）。
DECAY_HALF_LIFE_DAYS: Final = 30

#: 样本来源取值域（契约 `sampleSource.enum`）。
SampleSource = Literal["BEHAVIOR", "PURCHASE", "MIXED"]


class HabitType(StrEnum):
    """习惯类型（契约 `habitType.enum`，逐值一致）。

    **本期只返回 `CATEGORY_PREF`**（父 agent 裁定 / G1 交接口径）：事件入参只有
    「账户 × 日 × 类型 × 品类」，没有 timeWindow / channel / supplier 之类字段，
    其余五类算不出来——**不硬凑、也不为此新增事件字段**。这五类待事件字段扩充后
    再启用（G1 已登记为 `P-29`），届时只改计算侧，不动本枚举的取值域。
    出现六值之外的 `habit_type` 时本模型会校验失败（契约与实现一起漂移要当场暴露）。
    """

    CATEGORY_PREF = "CATEGORY_PREF"
    PRICE_BAND = "PRICE_BAND"
    TIME_WINDOW = "TIME_WINDOW"
    FREQUENCY = "FREQUENCY"
    SUPPLIER_TRUST = "SUPPLIER_TRUST"
    CHANNEL = "CHANNEL"


class FactorCode(StrEnum):
    """十类因素码（契约 `factorCode.enum`，逐值一致）。

    **码表的算法侧单源是 `service/habit/engine.py` 的 `FACTOR_CODES`**：本枚举只是响应模型的
    取值域（让 `factorCode` 在 OpenAPI/校验层也是枚举，而不是任意字符串）。两边一旦漂移，
    `tests/api/test_habit_contract.py` 会同时比对「契约枚举 / 本枚举 / `FACTOR_CODES`」三方，
    立刻红——故这里不另立同义码（spec「因素码唯一口径」）。
    """

    PRICE = "PRICE"
    CREDIT = "CREDIT"
    TRACE = "TRACE"
    REVIEW = "REVIEW"
    DELIVERY = "DELIVERY"
    BRAND = "BRAND"
    PROMO = "PROMO"
    SPEC = "SPEC"
    FRESHNESS = "FRESHNESS"
    CERT = "CERT"


class PriceBand(StrEnum):
    """当日价格带（契约 `behaviorDailyAgg[].priceBand.enum`）。"""

    LOW = "LOW"
    MID = "MID"
    HIGH = "HIGH"


class BehaviorDailyAggInput(BaseModel):
    """一条行为日聚合入参（对应 PROFILE 的 `behavior_daily_agg` 一行，已脱敏、不含对话原文）。

    字段名 MUST 保持 camelCase（契约字段名）。**不设** `extra="forbid"`：契约未声明
    `additionalProperties: false`，收紧多余字段属于改契约。

    `eventCount` 的 `ge=0` 不是风格约束：engine 的 `BehaviorDailyAgg` 对负数**抛 `ValueError`**，
    不在这里拦就会变成 500（R5「类型错不得不 500」）。

    `factorSnapshot` 声明为任意 JSON 值（契约 `additionalProperties: true`）：非数值 / 非正数 /
    未知码由 engine 统一忽略（不报错），本模型 MUST NOT 提前改变那一口径。
    """

    statDate: date  # noqa: N815
    eventType: str  # noqa: N815
    eventCount: int = Field(ge=0)  # noqa: N815
    categoryCode: str | None = None  # noqa: N815
    dwellSeconds: int = 0  # noqa: N815
    priceBand: PriceBand | None = None  # noqa: N815
    factorSnapshot: dict[str, Any] = Field(default_factory=dict)  # noqa: N815


class HabitSummarizeRequest(BaseModel):
    """`POST /aicore/habit/summarize` 请求体（契约 requestBody 的 schema）。

    必填四项与契约 `required: [accountId, periodStart, periodEnd, behaviorDailyAgg]` 一致；
    可选三项取契约缺省值（`sampleSource=BEHAVIOR`、`windowDays=90`、`minSampleCount=20`）。

    `accountId` 用 `StringConstraints(strip_whitespace=True, min_length=1)`：空串 / 纯空白都
    按「账户 id 为空」拒绝（R5）。**不静默 strip 后当有效值**——去掉空白后为空即非法。
    """

    accountId: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]  # noqa: N815
    periodStart: date  # noqa: N815
    periodEnd: date  # noqa: N815
    behaviorDailyAgg: list[BehaviorDailyAggInput]  # noqa: N815
    sampleSource: SampleSource = DEFAULT_SAMPLE_SOURCE  # noqa: N815
    windowDays: int = Field(default=DEFAULT_WINDOW_DAYS, ge=1, le=MAX_WINDOW_DAYS)  # noqa: N815
    minSampleCount: int = Field(default=MIN_SAMPLE_COUNT, ge=1)  # noqa: N815


class HabitEvidenceItem(BaseModel):
    """习惯结论的一条证据（契约 `habits[].evidence[]`：`summary` 必填、`occurredAt` 可选）。

    时间取统计日（`service/habit/evidence.py` 的 `occurred_at` 是 `date`），按 UTC 零点输出
    `date-time`——契约声明的是 `format: date-time`，直接发 `2026-09-15`（date）会与格式不符。
    """

    summary: str
    occurredAt: datetime | None = None  # noqa: N815


class FactorEvidenceItem(BaseModel):
    """因素结论的一条证据（契约 `factors[].evidence[]`：**只有** `summary`）。

    契约在因素侧**没有**声明 `occurredAt`，故这个模型不带它——多输出一个未声明的键，消费方
    无从依赖，只会让「以契约为准」这句话失效（habit 侧的同一个字段由 `HabitEvidenceItem` 承载）。
    """

    summary: str


class HabitItem(BaseModel):
    """一条习惯结论（契约 `habits[]`）。

    契约的 `required` 是六项（`habitId` / `habitType` / `topicKey` / `weight` / `confidence` /
    `sampleCount`），本模型全部输出；可选的 `topicLabel` 不输出——引擎只产出 `topic_key`，
    没有可回传的中文标签，凭空造一个属于改契约。`evidence` 在契约里可选，但本接口**总是**给出
    （每条结论不超过 3 条，`tasks.md` 1.3）。
    """

    habitId: str  # noqa: N815
    habitType: HabitType  # noqa: N815
    topicKey: str  # noqa: N815
    weight: float = Field(ge=0, le=1)
    confidence: float = Field(ge=0, le=1)
    sampleCount: int  # noqa: N815
    evidence: list[HabitEvidenceItem]


class FactorItem(BaseModel):
    """一类因素的结论（契约 `factors[]`）：权重 + 置信度 + 样本量 + 证据，**不含人格标签**。

    证据用 `FactorEvidenceItem`（只有 `summary`）：契约在因素侧没有 `occurredAt`。
    """

    factorId: str  # noqa: N815
    factorCode: FactorCode  # noqa: N815
    weight: float = Field(ge=0, le=1)
    confidence: float = Field(ge=0, le=1)
    sampleCount: int  # noqa: N815
    evidence: list[FactorEvidenceItem]


class HabitSummaryResult(BaseModel):
    """`POST /aicore/habit/summarize` 成功响应体的 `data` 段（契约 200.data）。

    契约 `required: [accountId, habits, factors, sampleSource, computedAt]`；`isEmpty` /
    `windowDays` / `modelMeta` 为契约声明的可选字段，本接口**总是**给出前两个——
    它们是「这一次到底按什么口径算的」的追溯依据，缺了调用方无法判断空数组是"没数据"
    还是"样本不足"。

    `modelMeta` 只记**算法血缘**（算法版本 / 窗口天数 / 最小样本量 / 半衰期），
    MUST NOT 写 `ai_task`（`tests/unit/test_habit_lineage.py` 的验收句）。
    """

    accountId: str  # noqa: N815
    habits: list[HabitItem]
    factors: list[FactorItem]
    sampleSource: SampleSource  # noqa: N815
    computedAt: datetime  # noqa: N815
    isEmpty: bool  # noqa: N815
    windowDays: int  # noqa: N815
    modelMeta: dict[str, Any] = Field(default_factory=dict)  # noqa: N815


router = APIRouter(prefix="/aicore", tags=["habit"])


def require_internal_token(
    settings: Annotated[Settings, Depends(get_settings)],
    token: Annotated[str | None, Header(alias=INTERNAL_TOKEN_HEADER)] = None,
) -> None:
    """内部 Token 校验（fail-closed）：缺失 / 不符一律 `2001` / HTTP 401。

    三条口径：

    1. **不区分"没带"与"带错了"**：两种情况的处置动作相同（`core/errors.py` 对 `2001` 的
       同一条理由：面向调用方不回显判定细节）；
    2. **恒定时间比较**（`secrets.compare_digest`）：逐字节比较会让"前缀对了多少位"通过耗时
       泄漏出去；两边先编码成 bytes，避免非 ASCII 头值让 `compare_digest` 抛 `TypeError`
       （那会变成 500，而它其实是"凭据无效"）；
    3. **MUST NOT 回落到"没配 Token 就放行"**：`internal_token` 是 `Settings` 的必填项
       （`min_length=1`），配置缺失在启动期即被拒——本函数因此不需要（也不允许）写兜底分支。
    """
    if token is None or not secrets.compare_digest(
        token.encode("utf-8"), settings.internal_token.encode("utf-8")
    ):
        raise UnauthorizedError()


@router.post(
    "/habit/summarize",
    response_model=Envelope[HabitSummaryResult],
    dependencies=[Depends(require_internal_token)],
    summary="习惯与购买影响因素计算（服务端间，PROFILE → AICORE）",
)
async def summarize_habit(
    payload: HabitSummarizeRequest,
    now: Annotated[datetime, Depends(get_now)],
) -> Envelope[HabitSummaryResult]:
    """执行一次无状态习惯汇总，返回契约形状的信封。

    处理顺序（每一步的理由都写在对应位置）：

    1. **窗口合法性**：`periodStart > periodEnd` 属"参数写错"，按 `1003`（枚举或范围非法）
       回 400——它是业务规则，不是解析失败，故不走框架的 422 路径；
    2. **纯函数计算**：把入参映射成 engine 的 `BehaviorDailyAgg` 后交给 `summarize`。
       窗口截断（更早的 `periodStart` 按滚动窗口收窄）也在 engine 里，本模块不重算；
    3. **投影响应**：`isEmpty` 为真时按契约回空数组；否则逐条生成业务号与证据。
       业务号在**每次调用**时新发（`design.md` D4：AICORE 发号、PROFILE 原样落库），
       故重算拿到的是新号，覆盖语义由 PROFILE 的唯一键负责，不在本接口。
    """
    if payload.periodStart > payload.periodEnd:
        raise ParamError("统计窗口起始日不得晚于结束日", code=PARAM_VALUE_CODE)

    rows = tuple(
        BehaviorDailyAgg(
            stat_date=item.statDate,
            event_type=item.eventType,
            event_count=item.eventCount,
            category_code=item.categoryCode,
            dwell_seconds=item.dwellSeconds,
            price_band=item.priceBand.value if item.priceBand is not None else None,
            factor_snapshot=dict(item.factorSnapshot),
        )
        for item in payload.behaviorDailyAgg
    )
    try:
        summary = summarize(
            payload.accountId,
            rows,
            period_end=payload.periodEnd,
            period_start=payload.periodStart,
            window_days=payload.windowDays,
            min_sample_count=payload.minSampleCount,
            sample_source=payload.sampleSource,
        )
    except ValueError as exc:
        # engine 的 `ValueError` 全部是**调用方参数**问题（窗口 / 样本量 / 样本来源 / 账号），
        # 其 docstring 逐条列出；在接口边界收成 `1003`，MUST NOT 让它们变成 500（R5）。
        # 异常原文不进响应体：`ParamError` 的文案走平台文案表（`core/errors.py` 的口径）。
        raise ParamError(code=PARAM_VALUE_CODE) from exc

    return Envelope[HabitSummaryResult].ok(
        _to_result(summary, computed_at=now, min_sample_count=payload.minSampleCount)
    )


def _to_result(
    summary: HabitSummary, *, computed_at: datetime, min_sample_count: int
) -> HabitSummaryResult:
    """把引擎的无状态结果投影成契约响应（**不重算任何权重/置信度**）。

    `summary.habits` / `summary.factors` 里的 `weight` / `confidence` / `sample_count` 原样搬运；
    本函数只负责三件事：发业务号、映射证据、按 `isEmpty` 决定是否投影为空数组。
    """
    if summary.is_empty:
        # 契约逐字「isEmpty（true → habits/factors 为空数组，不硬凑）」。
        habits: list[HabitItem] = []
        factors: list[FactorItem] = []
    else:
        habits = [
            HabitItem(
                habitId=new_id(HABIT_ID_KIND),
                habitType=HabitType(conclusion.habit_type),
                topicKey=conclusion.topic_key,
                weight=conclusion.weight,
                confidence=conclusion.confidence,
                sampleCount=conclusion.sample_count,
                evidence=_to_habit_evidence(conclusion.evidence),
            )
            for conclusion in summary.habits
        ]
        factors = [
            FactorItem(
                factorId=new_id(FACTOR_ID_KIND),
                factorCode=FactorCode(factor.factor_code),
                weight=factor.weight,
                confidence=factor.confidence,
                sampleCount=factor.sample_count,
                evidence=_to_factor_evidence(factor.evidence),
            )
            for factor in summary.factors
        ]

    return HabitSummaryResult(
        accountId=summary.account_id,
        habits=habits,
        factors=factors,
        sampleSource=summary.sample_source,
        computedAt=computed_at,
        isEmpty=summary.is_empty,
        windowDays=summary.window_days,
        modelMeta=_model_meta(summary, min_sample_count=min_sample_count),
    )


def _to_habit_evidence(evidence: tuple[Evidence, ...]) -> list[HabitEvidenceItem]:
    """习惯结论的证据投影：`summary` 原样、`occurred_at`（date）按 UTC 零点转 `date-time`。"""
    return [
        HabitEvidenceItem(
            summary=item.summary,
            occurredAt=datetime.combine(item.occurred_at, time.min, tzinfo=UTC),
        )
        for item in evidence
    ]


def _to_factor_evidence(evidence: tuple[Evidence, ...]) -> list[FactorEvidenceItem]:
    """因素结论的证据投影：契约在因素侧只声明 `summary`，故只给这一项。"""
    return [FactorEvidenceItem(summary=item.summary) for item in evidence]


def _model_meta(summary: HabitSummary, *, min_sample_count: int) -> dict[str, Any]:
    """算法血缘快照（契约 `modelMeta`，`additionalProperties: true`）。

    只记**这一次计算按什么口径跑的**：算法标识与版本、实际窗口天数、最小样本量、衰减半衰期、
    十类因素码。它不写 `ai_task`、不入库——AICORE 只算不存（R1）。
    """
    return {
        "algorithm": "habit-summary",
        "algorithmVersion": "1.0.0",
        "windowDays": summary.window_days,
        "minSampleCount": min_sample_count,
        "decayHalfLifeDays": DECAY_HALF_LIFE_DAYS,
        "factorCodes": list(FACTOR_CODES),
    }
