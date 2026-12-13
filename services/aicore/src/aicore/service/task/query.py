"""任务读取与归属判定（K-02 轮询的 service 侧）。Task 4.5。

## 为什么这里必须存在一个 service 函数（而不是让路由直接查仓储）

`.importlinter` 契约 1 逐字：**「api 层不得直接依赖 repository / provider」**
（`design.md` 禁止项 1：「api/ MUST NOT **直接导入** repository/ 或 provider/
——路由只调 service」）。
轮询要按任务号取一行、再比账号，若这段逻辑写在 `api/tasks.py` 里，就必须 import
`repository.base` / `repository.models` / `repository.task_repo` —— 契约当场 BROKEN
（实测：`aicore.api.tasks -> aicore.repository.base / .models / .task_repo` 三条边）。

**「越权判定属 service 层」不是本模块的发明**：`repository/base.py` 的 R6 逐字写着
「跨账号越权（`2002`）的判定属 **service** 层，但本层**只提供带账号过滤的入口**」。
故本模块是这句话的落点，`api/tasks.py` 只做「取快照 → 拼回执」。

## 为什么返回快照（DTO）而不是 ORM 实体

`TaskSnapshot` 只装**回执需要的列**，不是 `AiTask` 的复本：

- **依赖面**：api 层拿到的类型来自 service，故 `api → repository` 这条边在结构上不存在
  （用实体就得在 api 侧 import `AiTask` 做类型注解，注解也算依赖）；
- **输出白名单**：`idem_key`、`model_meta`、`is_eval_sample`、`input_json` 这些内部列
  **根本不进快照**，于是「哪些列可能出现在响应里」是一份可审的清单，
  而不是「谁顺手加了个字段」（跨账号泄露的红线因此多一道结构性保险）；
- **`account_id` 是 Task 7 加进来的例外，且只服务分片键**：它**不是**回执字段
  （`TaskResult` 里没有它），进快照的唯一用途是给 `load_task_result` 构造
  `ShardKey(account_id, created_at)`——分片键的两个分量都得由服务端认定的事实给出。
  它到不了响应：`api/tasks.py::_to_result` **逐字显式列字段**（不 `dict(snapshot)`），
  且 `tests/api/test_task_poll.py` 的字段集合判据（`SNAPSHOT_WHITELIST`）已同步收紧。

## 结果行（`ocr_result`）为什么也在这里映射（Task 7 / tasks.md 5.6）

轮询回执的 `result` 要按 `ai_task.type` 取对应结果结构（`TaskResult.result`）。取行这一步
**只能落在 service**：`.importlinter` 契约 1 禁止 `api` import `repository`，
而 `OcrRepo` 在 repository 层。故本模块多一个公开入口 `load_task_result(...)`：
它把结果行映射成**契约形状的映射**（camelCase 键，与 `openapi.yaml` 的
`OcrResult` / `OcrField` / `MatchResult` 逐字同形），由 `api/tasks.py` 用 pydantic
`model_validate` 收口成响应模型。

两条口径写在这里，MUST NOT 在 api 侧再写一份：

1. **`tinyint(1)` → `boolean`**：库里 `category_match` / `needs_manual_review` 是
   `Boolean()`（MySQL `tinyint(1)`），驱动按 `bool` 返回，但**契约要的是 JSON boolean**；
2. **`fields_json` / `suggestions_json` 的键名**：入库时就已是 camelCase
   （`service/ocr_service.py::_to_contract_fields` 按契约名写），故本层**原样透出**，
   MUST NOT 再翻译一次（两处翻译必然漂移）。

**月份怎么来（R5）**：`ocr_result` 没有自己的业务时间列，分片月**只能是该任务的
`created_at`**（`sharding.py` S5 / `ocr_repo.py` 的模块 docstring 逐字）。
故这里从快照的 `created_at` 现算 `ShardKey`——它同时也是 `load_owned_task` 定位
`ai_task` 月表的依据，两张表因此必然同月；**MUST NOT 用查询时刻（`now`）**。

## 分片月怎么来（`er.md` §5.4 v1.3，2026-09-19 定档）

`task_id` **自描述创建月**（`task_` + `YYYYMM` + UUID hex，总长恒 32），故本模块用
`idgen.task_month_of(task_id)` 定位物理表，**MUST NOT 用当前时刻现算分片月**。

改用月份自描述之前，查询窗口被钉在"本月"，后果是**上月 23:59:59 提交的任务，
次月 00:00:01 轮询即 404**——而逐月试探扫描被 `er.md` §5.3
「查询 MUST 携带分片键下推、禁止跨分片」直接禁止。
`YYYYMM` 是**创建时由 `created_at` 冻结进字符串的业务标签**，此后不再从时钟推导，
故不构成"依赖内嵌时间戳"（那条禁的是雪花式毫秒时间戳，见 `er.md` §5.4 的口径澄清）。

判定顺序：**先取行**（不存在 → `3006`），**再比账号**（不是本人 → `2002`）。
不能反过来「带本人账号查」：分片只按月份切，别人的任务与本人**在同一张月表**里，
带账号过滤会把「是别人的」与「不存在」压成同一个 `None`，于是越权只能报成 404，
调用方无法区分「任务号写错」与「任务不是你的」——`spec.md:32-35` 要的正是后者报 `2002`。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any, Final

from sqlalchemy.orm import Session

from aicore.core.errors import (
    PARAM_VALUE_CODE,
    AiCoreError,
    ForbiddenError,
    NotFoundError,
    ParamError,
)
from aicore.core.idgen import ID_PREFIX_LENGTHS, MAX_ID_LENGTH, task_month_of
from aicore.repository.base import ShardKey
from aicore.repository.models import AiTask, OcrResult
from aicore.repository.ocr_repo import OcrRepo
from aicore.repository.task_repo import TaskRepo
from aicore.service.task.state import FAILED, is_terminal

#: OCR 任务类型（`openapi.yaml` 的 `TaskType` 之一，也是 `service/task/registry.py`
#: 当前唯一 `implemented=True` 的类型）。用常量而不是散落的字面量：
#: 「哪种类型的结果怎么映射」是一张表，见 `_RESULT_READERS`。
OCR_TASK_TYPE: Final = "OCR"

#: `ocr_result` → 契约形状时**逐字**用到的键名（`openapi.yaml` 的 `OcrResult` /
#: `OcrField` / `MatchResult`）。列一份常量而不是散在 `dict` 字面量里：
#: 它们是**跨服务契约名**（改了端上就读不到），集中一处才好审。
_FIELDS_KEY: Final = "fields"
_MATCH_RESULT_KEY: Final = "matchResult"
_NEEDS_MANUAL_REVIEW_KEY: Final = "needsManualReview"
_FIELD_NAME_KEY: Final = "fieldName"
_CONFIDENCE_KEY: Final = "confidence"
_VALIDITY_KEY: Final = "validity"
_CATEGORY_MATCH_KEY: Final = "categoryMatch"
_SUMMARY_KEY: Final = "summary"
_SUGGESTIONS_KEY: Final = "suggestions"

#: `OcrField` 的**必填键集合**（`openapi.yaml` 的 `OcrField.required`）。
#: 缺一个就说明结果行不是本服务写进去的形态——契约不允许 `confidence` 为空
#: （`provider/results.py` 的口径：补 0 是造假数据），故这里**显式失败**而不是补默认值。
_OCR_FIELD_REQUIRED: Final[frozenset[str]] = frozenset(
    {_FIELD_NAME_KEY, "value", _CONFIDENCE_KEY}
)


@dataclass(frozen=True, slots=True)
class TaskSnapshot:
    """轮询回执所需的任务快照（service → api 的 DTO，见模块 docstring 的输出白名单）。

    字段名用 snake_case（Python 侧口径）；camelCase 是 **api 层**的契约形状，
    由 `api/tasks.py` 的 pydantic 模型负责，两层的命名约定不在中间层混淆。

    ## `account_id` 为什么在快照里（Task 7 新增，**它 MUST NOT 出现在响应里**）

    它不是回执字段（`TaskResult` 里没有它），而是 `load_task_result` 构造
    `ShardKey(account_id, created_at)` 要用——分片键的两个分量都必须由**服务端认定的**
    事实给出，不能从请求头再取一次（那样会多一个"四处取值"的漂移点）。
    输出白名单因此仍然成立：`api/tasks.py::_to_result` 逐字显式列字段，
    不 `dict(snapshot)`，故这一列在结构上到不了响应；
    `tests/api/test_task_poll.py::test_snapshot_whitelist_excludes_the_new_input_payload_column`
    的字段集合判据已按本次新增同步（`SNAPSHOT_WHITELIST`），谁再顺手加一列都会红。
    """

    task_id: str
    task_type: str
    status: str
    progress: int
    error_code: str | None
    created_at: datetime
    finished_at: datetime | None
    account_id: str
    # P-42 / P-48：采纳结论只读面。`adopted_at` 只在 `adopted=True` 时有意义；
    # 两者都由 `api/tasks.py::_to_result` 按「OCR 且已采纳」决定是否进响应，
    # 快照里保留是为了让「已采纳」这件事只有一个读取来源（与 adopt 写接口同源）。
    adopted: bool
    adopted_at: datetime | None


def snapshot_of(task: AiTask) -> TaskSnapshot:
    """实体 → 快照（**输出白名单的唯一落点**：只有这里列出的列能流向响应）。

    单独成一个函数而不是写在 `load_owned_task` 里：它是「哪些列可以外发」这条规则的
    唯一实现处，测试可以直接对着一行实体断言快照的字段集合（加字段即失败）。
    """
    return TaskSnapshot(
        task_id=task.task_id,
        task_type=task.type,
        status=task.status,
        progress=task.progress,
        error_code=task.error_code,
        created_at=task.created_at,
        finished_at=task.finished_at,
        account_id=task.account_id,
        # `Boolean()` 列驱动读回 `bool`；用 `bool(...)` 收口只在 **None**（未赋值的
        # 测试实体）时把「没有这个结论」安全地当作未采纳——它与库默认值 0 同义。
        adopted=bool(task.adopted),
        adopted_at=task.adopted_at,
    )


def load_owned_task(
    session: Session,
    *,
    task_id: str,
    account_id: str,
    now: datetime,
) -> TaskSnapshot:
    """按任务号取行并判定归属，返回快照。

    - 行不存在 → `NotFoundError`（`3006`，HTTP 404）；
    - 行存在但不是本人提交 → `ForbiddenError`（`2002`，HTTP 403），且**不做任何别的动作**：
      MUST NOT 把行内容写进日志或异常文案（`spec.md:35`：不泄露该任务的任何结果内容）。

    ## 分片月从 `task_id` 解析（`er.md` §5.4 v1.3，2026-09-19）

    **`task_id` 自描述创建月**（`task_` + `YYYYMM` + UUID hex），故这里用
    `idgen.task_month_of(task_id)` 得出的月份去定位物理表，
    **MUST NOT 用 `now` 当分片键的 `created_at`**——那样查询窗口被钉在"本月"，
    表现为**上月 23:59:59 提交的任务，次月 00:00:01 轮询即 404**；
    而逐月试探扫描被 `er.md` §5.3「查询 MUST 携带分片键下推、禁止跨分片」直接禁止。

    `now` 参数因此**只作诊断/未来扩展用**（当前实现不依赖它定位分片）——
    保留形参是为了不动调用方签名；若你认为该删，MUST 在报告里说明。

    `task_id` 形态非法时抛 `ParamError(1003)`：它是**入参格式错误**，
    不是"任务不存在"（`3006`）——把它报成 404 会让调用方以为任务丢了。

    `session` 由调用方给出（路由传进来的是 `primary_read_session()`：**写后立即读走主库**，
    `er.md:252` 点名的「任务提交后立即轮询」正是这条路径）；本层 MUST NOT 自开引擎或会话
    （`repository/base.py` R3）。
    """
    try:
        month = task_month_of(task_id)
    except ValueError:
        raise ParamError(
            f"任务号形态非法：期望 `task_` + 6 位创建月（YYYYMM）+ "
            f"{ID_PREFIX_LENGTHS['task']} 位小写 hex，总长 {MAX_ID_LENGTH}"
            f"（er.md §5.4）",
            code=PARAM_VALUE_CODE,
        ) from None
    # 分片键的 `created_at` 只需**落在目标月内**即可定位到同一张物理表（`ShardKey` 只用它算月）。
    # 用该月 1 日 00:00 UTC 构造：月份来自 task_id，不是"当前时间"，故跨月轮询成立。
    at = datetime(int(month[:4]), int(month[4:]), 1, tzinfo=UTC)
    task = TaskRepo().get_by_id(
        session,
        task_id,
        shard=ShardKey(account_id=account_id, created_at=at),
    )
    if task is None:
        raise NotFoundError()
    if task.account_id != account_id:
        raise ForbiddenError()
    return snapshot_of(task)


def load_model_meta(
    session: Session, *, task_id: str, account_id: str
) -> Mapping[str, Any] | None:
    """按任务号读回 `ai_task.model_meta`（**血缘可查**的只读入口，Task 8 / `tasks.md` 5.7）。

    ## 为什么是"只读入口"而不是"响应字段"（裁定 **Q3-A**，`tasks.md:76-82` 已登记）

    验收句（`tasks.md:75`）的后半句是「血缘 …**并随任务查询返回**」。契约
    `TaskResult`（`openapi.yaml` 的同名 schema）**没有任何血缘字段**，控制者 2026-09-21 裁定
    **不改契约** ⇒ 「并随任务查询返回」记为**部分满足**；M1 的落地形态是

    > 血缘写入 `ai_task.model_meta` + **按任务号从库查回**。

    本函数就是那个"查回"的入口，且**只有它**：`api/tasks.py` 的响应模型一行都不改
    （该文件的字段集合由
    `tests/api/test_task_poll.py::test_response_fields_match_openapi_required_list`
    现读 `openapi.yaml` 守着——私自加 `modelMeta` 会当场红）。

    ## 分片月从 `task_id` 解析（与 `load_owned_task` 同一条口径）

    `task_id` 自描述创建月（`er.md` §5.4 v1.3），故这里用 `task_month_of` 定位月表，
    **MUST NOT 用查询时刻现算**（那会让"上月提交、次月查询"落空，且逐月试探被 §5.3 禁止）。
    `account_id` 由调用方给出：它是分片键的另一个分量，也是"仅本人可查"的唯一来源
    （`repository/base.py` 的 R6：本层只提供带账号过滤的入口）。

    ## 三种"没有"必须分开

    - **行不在** ⇒ `NotFoundError(3006)`。这与 `None` 是**两件事**：`None` 在本函数的
      语义里只能是"行在、但 `model_meta` 是 NULL"（受理后、执行前就是这个形态，
      `er.md:331` 允许该列为 NULL）；把"任务号写错"也压成 `None`，调用方就再也分不出
      "任务不存在"与"血缘还没写"；
    - **行在、`model_meta` 为 NULL** ⇒ `None`（**如实交回**，MUST NOT 回落某个默认结构
      ——那会让"从没写过血缘"看起来像"血缘已经记好了"，与
      `confidence.thresholds_snapshot_of` 对缺失的口径同构）；
    - **`task_id` 形态非法** ⇒ `ParamError(1003)`，由 `task_month_of` 的 `ValueError` 转来
      （与 `load_owned_task` 同一口径：入参格式错误不是"任务不存在"）。

    ## 本函数**不做**归属判定（越权红线）

    它不抛 `2002`：调用方 MUST 先经 `load_owned_task` 判归属，再调本函数。
    理由与 `load_task_result` 逐字相同（见该函数 docstring）——`service/task/query.py`
    把"判定归属"与"读内容"分成两个入口，是为了让 `api/tasks.py` 的顺序（先判归属、
    再读内容）可以在一处写清楚、并被判据钉住（`test_read_order_discriminates_before_ownership`
    与 `test_cross_account_with_a_broken_result_row_is_still_403`）。
    **M1 的已知边界（如实登记）**：本函数今天**没有** HTTP 调用方（契约无血缘字段），
    故"越权时会不会被调用"这条链路由既有那条顺序判据守着，本函数不重复实现它。
    """
    try:
        month = task_month_of(task_id)
    except ValueError:
        raise ParamError(
            f"任务号形态非法：期望 `task_` + 6 位创建月（YYYYMM）+ "
            f"{ID_PREFIX_LENGTHS['task']} 位小写 hex，总长 {MAX_ID_LENGTH}"
            f"（er.md §5.4）",
            code=PARAM_VALUE_CODE,
        ) from None
    # 分片键的 `created_at` 只需落在目标月内（`ShardKey` 只用它算月），故用该月 1 日 00:00 UTC。
    at = datetime(int(month[:4]), int(month[4:]), 1, tzinfo=UTC)
    row = TaskRepo().get_by_id(
        session,
        task_id,
        shard=ShardKey(account_id=account_id, created_at=at),
    )
    if row is None:
        raise NotFoundError(
            f"任务 {task_id} 在分片 {month} 里查不到：`task_id` 自描述创建月，"
            f"查不到说明这一行不存在（被删 / 任务号拼错）"
        )
    if row.model_meta is None:
        return None
    return dict(row.model_meta)


def load_task_result(session: Session, snapshot: TaskSnapshot) -> Mapping[str, Any] | None:
    """按任务类型取结果行 → **契约形状的映射**（`None` = 本次不该/没有结果）。

    **调用前提（越权红线）**：`snapshot` MUST 已经过 `load_owned_task` 的归属判定。
    本函数**不做**归属判定，也**不回显**任何内容——它只在"这行确实是调用方的"之后
    才可能被调用。原因见 `api/tasks.py::_load_in_session`：先判归属、再读结果，
    顺序写反就是一条跨账号泄露通道（`spec.md:35` 要求越权时**连结果内容都不给**）。

    ## 什么时候返回 `None`

    - **非终态（`PROCESSING`）**：`TaskResult.result` 逐字「PROCESSING 时为空」——
      此时结果页还没写；
    - **`FAILED`**：同上逐字「FAILED 时为空」——失败任务 MUST NOT 带结论
      （"有结论"≠"任务成功"）；
    - **任务类型不是 `OCR`**：`registry.py` 的三个预留位 M1 没有结果表
      （`implemented=False`）；
    - **`SUCCEEDED` / `MANUAL_REVIEW` 但没有结果行**：结果页还没落库；`result` 不在
      `TaskResult.required` 里，故回 `null` 而不是 5xx。

    终态判定转发 `state.py::is_terminal`（领域规则只有一处实现）。
    本函数**不 import** `state.py` 的常量来区分是哪一个终态：契约只把 `PROCESSING` /
    `FAILED` 列为空，故判据写成"是否可能已有结果"，`SUCCEEDED` / `MANUAL_REVIEW`
    一视同仁地**尝试读取**——库里没有行就自然是 `None`，不需要在这里再造一份状态表。

    ## 分片月（R5）

    `ShardKey` 的 `created_at` **取该任务自己的 `created_at`**（`snapshot.created_at`）：
    `ocr_result` 没有业务时间列，这是它月份的唯一来源（`sharding.py` S5）。
    **MUST NOT 用查询时刻**——那会让 7 月提交、10 月轮询的任务去查 10 月的结果表。
    这里顺带断言它与 `task_id` 内嵌的创建月一致（`er.md` §5.4 v1.3：`task_id` 自描述月份），
    不一致说明这行 `ai_task` 是脏数据，宁可显式失败也不去猜哪一份是对的。
    """
    if not is_terminal(snapshot.status) or snapshot.status == FAILED:
        return None
    if snapshot.task_type != OCR_TASK_TYPE:
        return None
    shard = ShardKey(account_id=snapshot.account_id, created_at=_as_utc(snapshot.created_at))
    _assert_shard_month_matches_task_id(snapshot)
    row = OcrRepo().get_by_id(session, snapshot.task_id, shard=shard)
    if row is None:
        return None
    return _ocr_result_to_contract(row)


def _as_utc(value: datetime) -> datetime:
    """库里的时间 → **带 UTC 时区**的时间（naive 按 UTC 解释；aware 先归一到 UTC）。

    ## 为什么必须有这一步（实测踩到，不是防御性编程）

    MySQL `DATETIME` 不存时区（`models.py` 偏差 2 明确不写 `timezone=True`），
    驱动读回来的是 **naive** `datetime`；sqlite 沙盒同理。而 `ShardKey` 的构造期校验
    借 `sharding.shard_month_of`，对 naive 值**直接抛 `ParamError(1002)`**（那条守卫是
    `er.md` §5.4 的硬要求：naive 值既可能是 UTC 也可能是本地时间，猜错就静默跨月错片）。

    于是"直接用 `task.created_at` 当分片键"在真实形态下**必然 400**——本任务的第一版实现
    就是这么写的，三个用例当场红在 `分片键 created_at 必须带时区` 上。

    ## 为什么按 UTC 解释是**约定**而不是猜测

    `er.md` §6 通用约定是「**UTC 存储**」，故 naive 值就是 UTC（只是驱动不带时区信息）。
    这与 `api/tasks.py::_utc_iso` 对同一列的处置**逐字同一条口径**（那里也是
    naive → `replace(tzinfo=UTC)`；它不 import 本函数，因为它还要处理 `None`）。
    两处若漂移，表现是"响应里的时间与分片月按不同时区解释"——那正是最难的错片形态。
    """
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


def _assert_shard_month_matches_task_id(snapshot: TaskSnapshot) -> None:
    """自检：结果行的分片月（来自 `created_at`）必须等于 `task_id` 内嵌的创建月。

    **为什么要断言**：`ocr_result_YYYYMM` 是按月物理分表，查错月**不会报错**，只会静默
    返回 `None`（`ocr_repo.py` 的 docstring 逐字）。而 `ai_task` 的分片月由
    `load_owned_task` 从 `task_id` 解析、`ocr_result` 的分片月按 R5 从 `created_at` 算
    ——两个来源**必须指向同一个月**，否则这次读取永远落空（表现为"成功任务没有结果"，
    最难的排障形态之一）。脏数据（`created_at` 与 `task_id` 的月份不一致）应该在
    自检处炸成 `5000`，MUST NOT 被静默地当成"没有结果"。

    月份比较用 `ShardKey.month`（内部转发 `sharding.shard_month_of`）而不是自己
    `strftime`：时区归一的口径只有一处（`sharding.py` 是唯一实现）。
    """
    try:
        from_task_id = task_month_of(snapshot.task_id)
    except ValueError:
        # `task_id` 形态非法在 `load_owned_task` 里已经抛过 `1003`；
        # 能走到这里说明快照被别处构造过，属内部错误。
        raise AiCoreError(
            "任务快照的 task_id 形态非法：无法与结果行的分片月比对（er.md §5.4）"
        ) from None
    by_created_at = ShardKey(
        account_id=snapshot.account_id, created_at=_as_utc(snapshot.created_at)
    ).month
    if by_created_at != from_task_id:
        raise AiCoreError(
            "任务行的 created_at 与 task_id 内嵌的创建月不一致：结果表按月分片，"
            "两者的月份必须相同（er.md §5.4 v1.3），否则结果查询会静默落空"
        )


def _ocr_result_to_contract(row: OcrResult) -> Mapping[str, Any]:
    """`ocr_result` 行 → **契约形状的映射**（camelCase；api 侧再进 pydantic）。

    逐字对齐 `openapi.yaml` 的 `OcrResult` / `OcrField` / `MatchResult`：

    - `fields_json` 里的键名**入库时**就已经是 camelCase
      （`service/ocr_service.py::_to_contract_fields` 按契约名写），故这里原样透出；
    - `category_match` / `needs_manual_review` 是 `Boolean()` 列，这里**再断言一次
      必须是 `bool`**（`_require_bool`）：契约要的是 JSON boolean，而"某天换了列类型/
      换了个驱动读回 `0/1`"会让响应静默变成 `1`——那是**契约违规**而不是小瑕疵
      （前端按 boolean 渲染）。**不做任何转换**（`bool(...)` 与 `bool(int(...))` 都不做）：
      两者都会把"读回来的是别的东西"变成某个**看起来合法**的真假值，
      而本条要拦的正是这种静默转换（第一版实现曾写成 `cast("bool", value)`，
      它把校验整个绕过去了——见报告 §7.2）；不是 `bool` 就抛 `5000`；
    - `suggestions_json` 为 `None` 时**不落键**（契约里它是可选字段）：
      落一个 `"suggestions": null` 会让"没有建议"与"没这一项"在下游分不开，
      而契约的可选性是形状的一部分（与 `TaskResult` 其余可选字段同一条口径）。

    结果行形态不合契约（`fields_json` 缺 `confidence`、元素不是映射等）时抛
    `AiCoreError`（`5000`，内部错误）：那是**本服务写进去的数据**不合格，
    报成 400 会把服务端的脏数据说成调用方参数错（`core/errors.py` 的码值语义）。
    """
    fields = row.fields_json
    if not isinstance(fields, Sequence) or isinstance(fields, (str, bytes)):
        raise AiCoreError(
            f"ocr_result.fields_json 不是数组（收到 {type(fields).__name__}）："
            f"契约的 OcrResult.fields 是数组"
        )
    contract: dict[str, Any] = {
        _FIELDS_KEY: [_ocr_field_to_contract(item) for item in fields],
        _MATCH_RESULT_KEY: {
            _VALIDITY_KEY: row.validity,
            _CATEGORY_MATCH_KEY: _require_bool(row.category_match, column="category_match"),
            _SUMMARY_KEY: row.summary,
        },
        _NEEDS_MANUAL_REVIEW_KEY: _require_bool(
            row.needs_manual_review, column="needs_manual_review"
        ),
    }
    if row.suggestions_json is not None:
        contract[_MATCH_RESULT_KEY][_SUGGESTIONS_KEY] = list(row.suggestions_json)
    return contract


def _ocr_field_to_contract(item: Any) -> Mapping[str, Any]:
    """`fields_json` 的一个元素 → 契约的 `OcrField`（必填三件套 `fieldName`/`value`/`confidence`）。

    元素形态由 `service/ocr_service.py::_to_contract_fields` 决定（那次落库就已是契约名），
    故这里只做**校验 + 原样透出**：缺键即抛（见调用方 docstring 的码值理由），
    **MUST NOT** 补一个默认 `confidence`——`provider/results.py` 逐字「补 0 是造假数据」。
    """
    if not isinstance(item, Mapping):
        raise AiCoreError(
            f"ocr_result.fields_json 的元素不是对象（收到 {type(item).__name__}）："
            f"契约的 OcrField 是对象"
        )
    missing = _OCR_FIELD_REQUIRED - set(item)
    if missing:
        raise AiCoreError(
            f"ocr_result.fields_json 的元素缺契约必填键 {sorted(missing)}："
            f"OcrField.required 是 {sorted(_OCR_FIELD_REQUIRED)}（openapi.yaml）"
        )
    # mypy 看不到 `missing` 检查对键存在性的影响，故显式取值一次（KeyError 已不可能）。
    return {
        _FIELD_NAME_KEY: item[_FIELD_NAME_KEY],
        "value": item["value"],
        _CONFIDENCE_KEY: item[_CONFIDENCE_KEY],
    }


def _require_bool(value: Any, *, column: str) -> bool:
    """`Boolean()` 列的值 → `bool`；不是布尔就抛 `5000`（契约要 JSON boolean）。

    **不做 `bool(value)` 转换**：`bool("0")` 是 `True`、`bool(0)` 是 `False`
    ——"静默转成某个真假"正是本条要拦的形态（它是契约违规，不是可容错的小差异）。
    `isinstance` 收窄之后直接返回 `value`（mypy 认这个收窄，故不需要 `cast`）。
    """
    if not isinstance(value, bool):
        raise AiCoreError(
            f"ocr_result.{column} 读回来不是布尔（收到 {type(value).__name__}）："
            f"契约的 OcrResult / MatchResult 该字段是 boolean"
        )
    return value
