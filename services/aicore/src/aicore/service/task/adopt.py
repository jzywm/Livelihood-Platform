"""OCR 采纳/确认的持久化（P-42 缺口② / P-48 裁决）。

## 数据模型（父 agent 已裁决，照此实现）

采纳结论落在 `ai_task` 的两个新列上：

- `adopted` `tinyint(1) NOT NULL DEFAULT 0`；
- `adopted_at` `datetime(3) NULL`（UTC，首次采纳时间）。

**没有新建采纳表**：任务与采纳是 1:1，`task_id` 主键天然保证唯一；
另建表会造出第二份「哪个 taskId 被采纳」的事实源，还要处理与月表同分片的问题。
列落在 `ai_task` 上，跨月轮询、分片路由、越权判定全部沿用既有那一套。

## 幂等语义（契约 `POST /aicore/ocr/tasks/{taskId}/adopt`）

1. 同一 `taskId` 重复采纳返回**既有结论**；
2. **不刷新 `adopted_at`**，不产生第二次时间轴/审计副作用；
3. 不要求幂等键（服务端以「任务 + 采纳结论」唯一）。

实现手法是「先读行 → 若已采纳直接返回 → 否则 `WHERE adopted = 0` 更新 → 写后重读」：
`WHERE adopted = 0` 让并发重复采纳只有一次能改到行，重读则让两个请求都拿到**同一个**
`adopted_at`（而不是各自手里的 `now`）。

## 状态口径（逐字对齐契约）

- 任务不存在 → `404 + 3006`（`load_owned_task`）；
- 跨账号 → `403 + 2002`（`load_owned_task`；**先判归属再判状态**，与轮询同一条顺序，
  避免用状态码预言「该任务存在」）；
- 非 OCR 任务 / 任务仍在处理 / 已失败 → `422 + 3007`（`AdoptStateError`）。
  **注意不是 409**：契约该档逐字写 `422`，而 `corrections` 的冲突档才是 `409`。

## 为什么先 `load_owned_task`

归属判定、`task_id` 形态校验、分片月解析都在 `service/task/query.py` 里（唯一实现），
本模块 MUST NOT 复制一份。它返回的快照同时带 `adopted` / `adopted_at`，故「是否已采纳」
也只读一次库。

## 已知边界（如实登记）

`load_owned_task` 用的是调用方给的会话；本函数要求调用方传**写会话**
（`write_session()`），因为紧接着的 `mark_adopted` 要落库。路由层负责开会话与线程池，
本模块不碰引擎（`repository/base.py` 的 R3）。
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy.orm import Session

from aicore.core.errors import AdoptStateError, AiCoreError
from aicore.repository.base import ShardKey
from aicore.repository.task_repo import TaskRepo
from aicore.service.task.query import OCR_TASK_TYPE, TaskSnapshot, load_owned_task
from aicore.service.task.state import SUCCEEDED


@dataclass(frozen=True, slots=True)
class AdoptedTask:
    """一次采纳的结论（service → api 的 DTO）。`adopted_at` 恒非空。"""

    task_id: str
    adopted_at: datetime


def adopt_ocr_task(
    session: Session,
    *,
    task_id: str,
    account_id: str,
    now: datetime,
) -> AdoptedTask:
    """采纳一个 `SUCCEEDED` 的 OCR 任务，返回**首次采纳时间**。

    `now` 是 `adopted_at` 的写入值（由路由的 `get_now` 注入，测试可钉时钟）；
    已采纳时它**不被使用**——返回的是库里那个既有时间。
    """
    snapshot = load_owned_task(session, task_id=task_id, account_id=account_id, now=now)
    _assert_adoptable(snapshot)

    if snapshot.adopted:
        return _existing(snapshot)

    shard = _shard_of(snapshot)
    TaskRepo().mark_adopted(session, task_id, shard=shard, adopted_at=now)

    # **写后重读**（而不是直接回 `now`）：并发两次采纳时只有一次能匹配
    # `WHERE adopted = 0`，两个请求都重读才能拿到同一个 `adopted_at`。
    row = TaskRepo().get_by_id(session, task_id, shard=shard)
    if row is None:  # pragma: no cover - 读与写之间被删才会到达
        raise AiCoreError(
            f"采纳写回后重读不到任务 {task_id}：`load_owned_task` 刚读过这一行，"
            f"它在这期间被删了——MUST NOT 把「没有结论」当成采纳成功"
        )
    if not row.adopted or row.adopted_at is None:
        # 数据自相矛盾（`adopted=1` 但时间列为 NULL）：显式失败，不猜一个时间。
        raise AiCoreError(
            f"任务 {task_id} 的采纳列自相矛盾（adopted={row.adopted!r}、"
            f"adopted_at={row.adopted_at!r}）：p-48 的列约束是两者同时写"
        )
    return AdoptedTask(task_id=task_id, adopted_at=_as_utc(row.adopted_at))


def _assert_adoptable(snapshot: TaskSnapshot) -> None:
    """只有「本人 + OCR + SUCCEEDED」可采纳；其余是状态冲突（`422 + 3007`）。

    归属已由 `load_owned_task` 判过（不存在/越权先抛），故这里只剩状态与类型。
    """
    if snapshot.task_type != OCR_TASK_TYPE:
        raise AdoptStateError(
            "只有 OCR 任务可以采纳（该任务的 type 不是 OCR），当前状态不允许该操作"
        )
    if snapshot.status != SUCCEEDED:
        raise AdoptStateError(
            f"只有识别成功（{SUCCEEDED}）的 OCR 任务可以采纳，"
            f"当前状态为 {snapshot.status}，不允许该操作"
        )


def _existing(snapshot: TaskSnapshot) -> AdoptedTask:
    """已采纳 → 返回既有结论（**MUST NOT 刷新时间**）。"""
    if snapshot.adopted_at is None:
        raise AiCoreError(
            f"任务 {snapshot.task_id} 已标记采纳但 adopted_at 为空："
            f"p-48 的列约束是两者同时写，MUST NOT 猜一个时间"
        )
    return AdoptedTask(task_id=snapshot.task_id, adopted_at=_as_utc(snapshot.adopted_at))


def _shard_of(snapshot: TaskSnapshot) -> ShardKey:
    """用任务自己的 `created_at` 构造分片键（naive 按 UTC 解释，`er.md` §6）。"""
    return ShardKey(account_id=snapshot.account_id, created_at=_as_utc(snapshot.created_at))


def _as_utc(value: datetime) -> datetime:
    """库里的时间 → 带 UTC 时区（naive 按 UTC 解释；与 `query.py::_as_utc` 同口径）。

    不复用 `query.py` 的私有函数：本模块只服务采纳这一条路径，而 `query.py` 那个
    还承担「结果行分片月」的上下文；复制 3 行比跨模块引用私有名更可审。
    """
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)
