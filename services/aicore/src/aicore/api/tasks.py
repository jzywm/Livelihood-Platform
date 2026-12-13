"""任务查询回执（K-02）。Task 4.5。

**契约来源**：`docs/openapi.yaml` 的 `/aicore/tasks/{taskId}` 与 `TaskResult`；
归属口径来自 `spec.md:23-35`（仅本人可查、跨账号 `2002`）。

## 本模块只做三件事（取行与越权判定都不在这里）

1. 从请求头取身份（`api/deps.py::get_account_id`）；
2. 用**主库只读会话**（`primary_read_session()`）经 service 取任务快照；
3. 把快照拼成 `TaskResult` 并塞进平台信封。

「按任务号取行 + 比账号」属 **service**（`service/task/query.py`）：`.importlinter` 契约 1
禁止 `api` 直接依赖 `repository`（`design.md` 禁止项 1：「路由只调 service」），
而 `repository/base.py` 的 R6 也把越权判定定在 service 层。故这里
**MUST NOT** import 任何 `aicore.repository.*`。

## 三项硬口径

1. **会话用 `primary_read_session()`（写后立即读走主库）**：`er.md:252` 逐字
   「关键**写后立即读**（**任务提交后立即轮询**、复核后立即查状态）**强制走主库**，
   避免主从延迟读到旧状态」。轮询正是这句话点名的第一类路径——刚受理的任务若从从库读，
   表现为「受理成功但查询 404」。MUST NOT 用 `read_session()`：`repository/session.py:243-249`
   会在会话被标记为写后立即读时抛 `ParamError(1002)`，那正是本条要拦的形态。
2. **未找到 / 跨账号的区分**：`3006`（HTTP 404）与 `2002`（HTTP 403），判定在 service
   （见 `service/task/query.py` 的模块 docstring：必须先取行、再比账号）。本模块
   **不写任何把行内容带进日志或响应的语句**——跨账号时连 `status`/`progress` 都不给
   （`spec.md:35` 按最严解读），Task 7 起**连 `result` 也不给**。
3. **`result` 按 `type` 渲染（Task 7 / tasks.md 5.6）**：`OcrResult` 的装配在 service
   （`service/task/query.py::load_task_result`），本模块把它 `model_validate` 进下面的
   pydantic 模型。取结果的顺序**必须先归属后结果**：`_load_in_session` 先 `load_owned_task`
   （不存在 → `3006`、越权 → `2002` 并**当场抛**），只有归属过关才去读结果行——
   顺序写反就是一条跨账号泄露通道（越权响应里会出现别人的 `fields`）。
   这条顺序**有常驻判据**：`tests/api/test_task_poll.py` 的
   `test_cross_account_with_a_broken_result_row_is_still_403`（跨账号 + 违约结果行 ⇒ `403`/`2002`，
   MUST NOT 成为泄漏"该任务存在且内部数据异常"的 `500`/`5000` 状态码预言机）
   与其自证 `test_read_order_discriminates_before_ownership`（忠实反转读取顺序 ⇒ 该判据必红）。

## 已知边界（如实登记，MUST NOT 当成已解决）

**`result` 只实现了 `OCR`**：`TaskType` 的另外三个取值（`VISION_REVIEW` /
`KITCHEN_ANOMALY` / `RISK_PREDICT`）在 `service/task/registry.py` 里是
`implemented=False` 的预留位，M1 既没有结果表也没有处理器，故 `load_task_result`
对它们一律返回 `None`（`result: null`）。本模块**没有**为它们造占位结构：
`openapi.yaml` 的 `result` 是四路 `oneOf`，凭空给一个空对象比给 `null` 更容易被前端
当成"有结论"（`TaskResult.result` 的口径是"没有结果就是空"）。这三个类型的形状落地时，
要同时改 `load_task_result` 的映射与这里的结果模型并**现读契约**（见
`tests/api/test_task_poll.py::test_succeeded_ocr_task_returns_the_full_ocr_result_shape`
对 `OcrResult` properties 的比对）。

**查询窗口是「`task_id` 内嵌的创建月」**：`ai_task` 按月分表，而 `taskId` 是
`task_` + 创建月 `YYYYMM` + UUID hex（`er.md` §5.4 L248 定档，v1.3 起月份自描述），
故单凭任务号即可定位月表——**跨月轮询成立**，不需要"当月 + 上月"两次点查。
`now` 因此只作诊断用（见 `service/task/query.py::load_owned_task` 的同名说明）。
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Annotated, Any, Final, Literal, cast

from fastapi import APIRouter, Depends, Path
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from aicore.api.deps import SessionFactory, get_account_id, get_engine_factory, get_now
from aicore.core.envelope import Envelope, utc_iso
from aicore.service.task.query import (
    OCR_TASK_TYPE,
    TaskSnapshot,
    load_owned_task,
    load_task_result,
)
from aicore.service.task.state import (
    FAILED,
    MANUAL_REVIEW,
    PROCESSING,
    SUCCEEDED,
    is_terminal,
)

#: 任务类型取值域（`openapi.yaml` 的 `TaskType`，逐字）。
#: 它是**响应模型**的枚举约束：`ai_task.type` 列在库里也是原生 enum，两层对得上，
#: 才不至于把「库里没有的值」原样发给前端。**任务类型注册表**（哪个类型对应哪个处理器、
#: 结果结构与超时）归 `service/task/registry.py`（Task 4.7），本类型别名只管 API 形状。
type TaskTypeValue = Literal["OCR", "VISION_REVIEW", "KITCHEN_ANOMALY", "RISK_PREDICT"]

#: 状态取值域：**被迫重抄的字符串** + 两道接线。
#:
#: mypy 不接受 `Literal[PROCESSING]`（`Final` 变量不能作 `Literal` 参数），
#: 故 `Literal[...]` 里只能写字面量，`service/task/state.py` 的四个常量因此在这里重抄一遍。
#: 两个方向都接住了，不会静默漂移：
#:
#: - **mypy**：下面的 `DECLARED_STATUSES` 把四个常量赋给 `TaskStatusValue`——
#:   谁改了常量的取值（如 `PROCESSING = "RUNNING"`），那一行立刻报类型错；
#: - **用例**：`tests/api/test_task_poll.py` 断言 `set(DECLARED_STATUSES) == ALL_STATUSES`
#:   —— 谁往 `state.py` 加了第五个状态，用例立刻红。
type TaskStatusValue = Literal["PROCESSING", "SUCCEEDED", "FAILED", "MANUAL_REVIEW"]

#: 本回执承认的全部状态（顺序即 `state.py` 的声明顺序）。
#: 运行期用途是上面那条用例的比对基准；类型上它同时是 mypy 的接线点。
DECLARED_STATUSES: Final[tuple[TaskStatusValue, ...]] = (
    PROCESSING,
    SUCCEEDED,
    FAILED,
    MANUAL_REVIEW,
)

@dataclass(frozen=True, slots=True)
class LoadedTask:
    """一次轮询读到的两样东西：任务快照 + **契约形状的**结果映射（`None` = 没有结果）。

    为什么把两样一起交回，而不是让 api 层分两次调 service：

    - **一次会话**：两张表在同一个月分片里（er.md §5.2），同一次点查窗口读完更省连接，
      也避免"两次调用之间任务被改写"这种窗口（读到的快照与结果必然来自同一次读）；
    - **越权顺序**：结果只在归属判定**通过之后**才可能被读出来（见 `_load_in_session`），
      这个顺序在**一个函数体**里最难看丢——拆成两个公开入口就会出现"谁先调谁后调"
      的自由度，而调错方向是一条泄露通道。

    `result` 的类型是**契约形状的映射**（`Mapping[str, Any] | None`），不是 pydantic 模型：
    service 层 MUST NOT 依赖 api 层的模型（分层契约：依赖方向 api → service）。
    """

    snapshot: TaskSnapshot
    result: Mapping[str, Any] | None


class OcrField(BaseModel):
    """`OcrField`（`openapi.yaml` 的组件，`required: [fieldName, value, confidence]`）。

    **`confidence` 不可空**（`type: number`，`0~1`）：这是本模型存在的理由之一——
    `provider/results.py` 的口径是「`confidence` 为 `None` 时**剔除该字段**，MUST NOT 补 0」
    （补 0 是造假数据），故一个带 `null` 置信度的字段**不该**出现在响应里，
    到了这里就应当被判为违约（pydantic 直接抛 `ValidationError` → 兜底 `5000`），
    MUST NOT 给它一个默认值把问题吞掉。
    """

    fieldName: str  # noqa: N815 —— 平台契约字段名就是 camelCase（同 TaskResult）
    value: str
    confidence: float = Field(ge=0, le=1)


class MatchResult(BaseModel):
    """`MatchResult`（`required: [validity, categoryMatch, summary]`）。

    **口径登记（2026-09-21，全支终审 M-5）**：`suggestions` 的注解是 `list[str] | None`，
    比契约**宽**（`openapi.yaml` 的 `MatchResult.suggestions` 为**非 nullable**）。
    当前**不可达**——`service/ocr_match.py` 恒追加类目文案，`suggestions` 恒非空。
    保留宽注解是为了让「service 未提供该键」这一形态在模型层**可见**（而不是被默认值掩盖）。
    **MUST NOT** 据此认为本字段可以回 `null`（契约的非 nullable 性没有被放宽）。
    """

    validity: Literal["VALID", "EXPIRING", "EXPIRED", "UNKNOWN"]
    categoryMatch: bool  # noqa: N815
    summary: str
    suggestions: list[str] | None = None


class OcrResult(BaseModel):
    """`OcrResult`（`required: [fields, matchResult]`；`needsManualReview` 可选）。

    `needsManualReview` 在契约里是 **boolean**（库里 `needs_manual_review` 是
    `tinyint(1)`）——转换在 **service**（`query.py::_require_bool`）**一处**完成，
    本模型只声明类型：两处各转一次必然漂移，而漂移的表现是
    `"needsManualReview": 1` 这种前端按 boolean 渲染会出错的形状。

    **口径登记（2026-09-21，全支终审 M-5）**：本字段注解 `bool | None` 比契约**宽**
    （`openapi.yaml` 的 `OcrResult.needsManualReview` 为**非 nullable**）。当前**不可达**——
    `query.py::_require_bool` 拒绝非 `bool`。保留宽注解的理由同上
    （让"service 未提供"在模型层可见）；
    **MUST NOT** 据此认为可以回 `null`。
    """

    fields: list[OcrField]
    matchResult: MatchResult  # noqa: N815
    needsManualReview: bool | None = None  # noqa: N815


class TaskResult(BaseModel):
    """轮询回执（`openapi.yaml` 的 `TaskResult`）。字段名 MUST 保持 camelCase。

    三处逐字口径：

    - `progress` 是 `0~100` 的整数（`TaskResult.progress`）；
    - `errorCode` 是 **string**（`TaskResult.errorCode`）——不是数字。`er.md` §6.1 L294 的
      `error_code varchar(16)` 也是字符串列，两层一致才不会出现 `4003` / `"4003"` 两种形状，
      且**只在 `FAILED` 上出现**（见 `_to_result`）；
    - `result` 是 `oneOf` 四个结果结构（`TaskResult.result`），且「`PROCESSING` 时为空，
      `FAILED` 时为空」。Task 7（tasks.md 5.6）落地了 `OCR` 那一支；
      另外三支是 `implemented=False` 的预留位，M1 一律回 `null`（见模块 docstring 的已知边界）。

    必填集合逐字对齐 `TaskResult` 的 `required: [taskId, type, status, createdAt]`：
    其余四个字段在 schema 里是可选的，故在模型里给默认值——契约的可选性是形状的一部分，
    把它们写成必填会与 openapi 的 `required` 列表对不上。
    """

    taskId: str  # noqa: N815 —— 平台契约字段名就是 camelCase（同 core/envelope.py 的 traceId）
    type: TaskTypeValue
    status: TaskStatusValue
    progress: int | None = Field(default=None, ge=0, le=100)
    # 注解就是**具体的** `OcrResult`（mypy 与 openapi 的 `oneOf` 第一支一一对应），
    # 不需要 `SerializeAsAny`——那是给"注解基类、运行期子类"用的，而这里没有子类；
    # 实测 `SerializeAsAny[OcrResult] | None` 与 `OcrResult | None` 的 JSON schema 逐字相同。
    # 与 `None` 联合：openapi 的 `oneOf` 里 `result` 本就是**可选**字段（不在 `required` 里），
    # `PROCESSING` / `FAILED` / 三个预留类型都回 `null`——空值不是"缺字段"，
    # 它是契约明写的取值之一（`TaskResult.result` 逐字）。
    result: OcrResult | None = None
    # `errorCode` **只在 `FAILED` 时有值**（`TaskResult.errorCode` 逐字「FAILED 时的业务码」）。
    # 库列不清空是**刻意的**（`task_lease_store.py::requeue` 的 docstring：重排保留上一次的码，
    # 运维靠「一行 PROCESSING 但 error_code=4003」认出"失败过一次、正在重试"），
    # 故「尝试失败 → 重排 → 重试成功」那行是 `status=SUCCEEDED` + **陈旧** `error_code='4003'`
    # （`task_repo.py:74-75`：`mark_succeeded` 传 `None` 不会清列）。
    # 若这里无条件透出库列，响应就会在 `SUCCEEDED` 上带 `errorCode:"4003"` —— 契约违规，
    # 也违反本文件用例自己的文案（"SUCCEEDED 不得带 errorCode"）。
    # 注意比 `finishedAt` 的 `is_terminal` 更**窄**：只有 `FAILED`；
    # `MANUAL_REVIEW` 即便将来有触发者也不带 `errorCode`（契约只把它挂在 FAILED 上）。
    errorCode: str | None = None  # noqa: N815
    createdAt: str  # noqa: N815
    finishedAt: str | None = None  # noqa: N815
    # P-42 / P-48 的只读面：**可选**，未采纳 / 非 OCR 任务时缺省（按未采纳呈现）。
    # 由路由的 `response_model_exclude_unset=True` 配合 `_to_result` 的「只在已采纳时传值」
    # 实现「缺省」而不是「null」——契约写的是 optional，不是 nullable。
    adopted: bool | None = None
    adoptedAt: str | None = None  # noqa: N815


router = APIRouter(prefix="/aicore", tags=["task"])


@router.get(
    "/tasks/{taskId}",
    response_model=Envelope[TaskResult],
    # **只在「已采纳」时才带上 adopted / adoptedAt**：契约把两者声明为可选，
    # 未采纳 / 非 OCR 任务时缺省。`_to_result` 只在有结论时把这两个键传进模型，
    # 故 exclude_unset 只影响它们；其余可空字段（result / errorCode / finishedAt /
    # progress）在 `_to_result` 里**逐字显式传值**，仍是 `null` 而不是缺键。
    response_model_exclude_unset=True,
    summary="查询异步 AI 任务进度与结果【M1 · K-02】",
)
async def get_task(
    task_id: Annotated[str, Path(alias="taskId")],
    account_id: Annotated[str, Depends(get_account_id)],
    factory: Annotated[SessionFactory, Depends(get_engine_factory)],
    now: Annotated[datetime, Depends(get_now)],
) -> Envelope[TaskResult]:
    """按任务号查进度与结果：**仅限本人**，跨账号 `2002`，不存在 `3006`。

    `task_id` 用 `Path(alias="taskId")` 接住 openapi 的 camelCase 路径参数名
    （Python 参数名保持 snake_case，故不需要 `# noqa: N803`）。

    `now` 一次都没用到：分片月来自 `task_id`（v1.3 起月份自描述，见模块 docstring 的
    「已知边界」），它只是 `load_owned_task` 的既有形参（那里也把它标注为"诊断用"）。
    保留依赖注入是为了不动 `get_now` 这个可替换的时间源（用例靠它钉时钟）。

    `factory` 只用到 `primary_read_session()` —— 本接口是**读**路径，
    但它是「写后立即读」形态（见模块 docstring 第 1 条），故 MUST NOT 用从库会话。
    """
    loaded: LoadedTask = await run_in_threadpool(
        _load_in_session,
        factory,
        task_id=task_id,
        account_id=account_id,
        now=now,
    )
    return Envelope[TaskResult].ok(_to_result(loaded))


def _load_in_session(
    factory: SessionFactory,
    *,
    task_id: str,
    account_id: str,
    now: datetime,
) -> LoadedTask:
    """在工作线程里开**主库只读会话**取快照与结果（同步函数，故经 `run_in_threadpool` 调用）。

    - **主库只读会话**：`er.md:252` 的「任务提交后立即轮询」；
    - **在同一个线程内开与关**：连接有线程亲和性（`sqlite3` 的 `check_same_thread` 会直接拦），
      故 `with` 必须整体在工作线程里闭合；
    - **归属判定与取行都在 service**：本函数只负责「给会话、传参、交回结果」，
      不存在与不存在但非本人两种情况由 `load_owned_task` 抛
      `NotFoundError(3006)` / `ForbiddenError(2002)`，本模块不复制那份判定；
    - **顺序是硬要求（越权红线）**：先 `load_owned_task`（越权**当场抛**，本函数随即退出），
      **再** `load_task_result`。反过来先读结果行的话，越权请求在抛 `2002` 之前
      已经把别人的结果读进了内存，任何一处手滑（日志、异常上下文、将来的重试包装）
      都会把它带出去——`spec.md:35` 要求越权时「不泄露该任务的**任何**结果内容」，
      在结构上不读才是最稳的实现（MUST NOT 依赖"我不会写漏"）。
      **这条顺序是可观测的**（不只是"读进了内存却没带出去"）：`load_task_result` 内部
      对**违约的结果行**会抛 `5000`，所以顺序反过来的话，跨账号请求会因为**别人的**
      脏结果行而拿到 `500`/`5000`——那是"该 taskId 真实存在且内部数据异常"的状态码预言机。
      常驻判据：`tests/api/test_task_poll.py::test_cross_account_with_a_broken_result_row_is_still_403`；
    - **同一会话两张表**：`ai_task` 与 `ocr_result` **同月同分片**（er.md §5.2），
      故这是同分片内的两次点查，不跨分片（§5.3 禁的是跨分片 JOIN/聚合/事务）。

    返回 `LoadedTask`（快照 + 契约形状的结果映射）而不是只返回快照：`result` 的装配
    需要同一会话里的第二张表，拆成两次调用就要把会话与分片键在 api 层拼第二遍。
    """
    with factory.primary_read_session() as session:
        snapshot = load_owned_task(session, task_id=task_id, account_id=account_id, now=now)
        result = load_task_result(session, snapshot)
        return LoadedTask(snapshot=snapshot, result=result)


def _to_result(loaded: LoadedTask) -> TaskResult:
    """快照 + 结果映射 → 回执模型（时间转 UTC ISO 8601）。

    `finishedAt` **只在终态有值**（`TaskResult.finishedAt` 逐字「完成时间
    （SUCCEEDED/FAILED/MANUAL_REVIEW 时）」）：库列在非终态就是 NULL，
    这里再按状态校一次是为了挡住「非终态却写了 `finished_at`」这种脏数据被原样透出——
    那会让前端把「还在跑」的任务渲染成「已完成」。
    终态判定转发 `service/task/state.py::is_terminal`（领域规则只有一处实现，
    MUST NOT 在这里重写一份 `status in {...}`）。

    `errorCode` **只在 `FAILED` 时有值**（`TaskResult.errorCode` 逐字「FAILED 时的业务码」）：
    与 `finishedAt` 同一取向但更窄——`MANUAL_REVIEW` 按契约也不该带它，
    而库列在重排/成功之后**刻意不清**（见 `TaskResult` 的字段注释），
    故这里按状态收口，MUST NOT 无条件透出 `snapshot.error_code`。
    这里取值用的是 `state.py` 的常量（`FAILED`），不是字面量：状态语义仍只有一处实现。

    `result` 由 **service 给出的契约形状映射**渲染（`TaskResult.result`）：
    `load_task_result` 已经把库里的列名翻成契约名（`fields` / `matchResult` /
    `needsManualReview`）并把 `tinyint(1)` 收成 `bool`，故这里用 `OcrResult.model_validate`
    **只做收口校验**，MUST NOT 再映射一遍（两处映射必然漂移，而漂移的表现是
    前端读不到字段）。`None` 原样透出：`PROCESSING` / `FAILED` / 三个预留类型
    与"结果页还没落库"都是 `null`，这也正是契约里 `result` 可空的含义。
    """
    return TaskResult(
        taskId=loaded.snapshot.task_id,
        # cast 的理由：快照交回的是 `str`（列是 varchar / 原生 enum），而回执模型的字段是
        # 字面量类型。**这不是把校验绕过去**——pydantic 仍按字面量集合校验，
        # 库里的值若越出 `TaskType` / `TaskStatus` 枚举，本行会在运行期抛 ValidationError
        # （经兜底处理器成 5000），MUST NOT 换成「值不对就回个默认值」的兜底。
        type=cast("TaskTypeValue", loaded.snapshot.task_type),
        status=cast("TaskStatusValue", loaded.snapshot.status),
        progress=loaded.snapshot.progress,
        result=None if loaded.result is None else OcrResult.model_validate(loaded.result),
        errorCode=(
            loaded.snapshot.error_code if loaded.snapshot.status == FAILED else None
        ),
        createdAt=utc_iso(loaded.snapshot.created_at) or "",
        finishedAt=(
            utc_iso(loaded.snapshot.finished_at)
            if is_terminal(loaded.snapshot.status)
            else None
        ),
        **_adoption_fields(loaded.snapshot),
    )


def _adoption_fields(snapshot: TaskSnapshot) -> dict[str, object]:
    """采纳结论只读面：**只在「OCR 且已采纳」时**返回两个键。

    契约 `TaskResult.adopted` / `adoptedAt` 逐字「可选字段：任务未采纳时缺省
    （按未采纳呈现），非 OCR 任务不返回」。故这里返回**空字典**表达「缺省」，
    而不是 `{"adopted": False}`——后者会让「未采纳」与「老部署没有该能力」在端上分不开。
    """
    if snapshot.task_type != OCR_TASK_TYPE or not snapshot.adopted:
        return {}
    fields: dict[str, object] = {"adopted": True}
    adopted_at = utc_iso(snapshot.adopted_at)
    if adopted_at is not None:
        fields["adoptedAt"] = adopted_at
    return fields
