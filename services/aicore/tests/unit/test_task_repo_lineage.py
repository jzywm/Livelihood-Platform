"""`ai_task.model_meta` 的**两段血缘**：写入通道与只写一列（Task 8 / `tasks.md` 5.7）。

## 权威依据

- `er.md:331`（数据字典）：`model_meta | JSON | {channel, provider, modelVersion,
  promptVersion, thresholds（high/medium）}`——**五个键**，`thresholds` 是其中一员；
- `er.md:27` / `:167` / `:471`：血缘 = 通道 + 供应商 + `modelVersion` + `promptVersion` +
  **阈值快照**，随任务落库、可复盘；
- `er.md:40` + `spec.md:128`：置信度分级取「**当次**阈值快照」，故 `thresholds` 一旦被写坏，
  当次分级就复算不出来（`ocr_service._needs_manual_review` 的判据 3 ⇒ 转人工 + WARNING）；
- `er.md:474`：`input_json`（载荷）**不是**血缘，血缘归 `model_meta`。

## 血缘分两段写（本模块钉的就是"第二段 MUST NOT 覆盖第一段"）

| 段 | 写者 | 内容 | 依据 |
|---|---|---|---|
| 一（受理） | `service/task/submit.py:219` | **只有** 阈值快照 `{high, medium}` | 冻住的最早时刻 |
| 二（执行） | `service/ocr_service.py` | 通道身份四键 | 调通道之后才知道 |

**两段的落点必须是同一列**，而第二段**只允许更新这一列**：`status` / `progress` /
`finished_at` 归执行器的写回通道（`task_repo.py:69-76` 的列集合），血缘写回若顺手带上它们，
就会与执行器抢写同一行（"任务还没跑完就被写成终态"这类故障的形态）。

## 为什么"剔除 `thresholds` 再合并"这半步是本任务的核心（**勘误，覆盖计划散文**）

计划（`task-brief` §Interfaces 的合并语义）逐字写的是
`model_meta = {**existing_thresholds_snapshot, **provider_identity_meta}`。**照抄会打爆既有绿灯**：

- `ProviderIdentity.as_model_meta()`（`provider/results.py:118-132`）**无条件**返回五个键，
  **含 `"thresholds": dict(self.thresholds)`**（`:131`）；
- 而 `cloud_ocr._identity()`（`provider/cloud_ocr.py:199-206`）**不传 `thresholds`**
  ⇒ 实际返回 `"thresholds": {}`（`cloud_vision` / `deepseek` / `mock` 同理）；
- 于是 naive 合并会用 `{}` **覆盖掉**受理期冻结的 `{"high": …, "medium": …}`
  ⇒ `confidence.thresholds_snapshot_of` 读不到值
  ⇒ `_needs_manual_review` 走 R25「快照缺失 ⇒ 转人工 + WARNING」的分支。

**正确语义（逐字依文档）**：`service/task/confidence.py:133-135`——`confidence_thresholds`
是快照键名的**唯一**产出点，执行期只用 `thresholds_snapshot_of` **读回来**；
`provider/cloud_ocr.py:45`——「`thresholds` 取空 dict：**阈值所有者是 Task 4.10**」。
⇒ **`thresholds` 由受理期独占；执行期写回 MUST 剔除该键**。

本模块把这条钉在**数据库里的那一行**上（`test_the_second_segment_merges_into_the_row_...`），
不靠"合并表达式看起来对不对"。
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from aicore.core.errors import NotFoundError
from aicore.repository.base import ShardKey
from aicore.repository.models import AiTask
from aicore.repository.task_repo import TaskRepo, model_meta_update_statement
from aicore.service.task.confidence import (
    MODEL_META_THRESHOLDS_KEY,
    confidence_thresholds,
)
from aicore.service.task.query import load_model_meta

#: 受理时刻（沙盒建了 `ai_task_202607` 的那个月）。
JULY = datetime(2026, 7, 15, 10, 30, tzinfo=UTC)

ACCOUNT_ID = "acc_lineage_repo"
#: 合法任务号（`er.md` §5.4 v1.3：`task_` + 6 位创建月 + **21 位**小写 hex，总长 32）。
TASK_ID = "task_202607" + "0" * 21

SHARD = ShardKey(account_id=ACCOUNT_ID, created_at=JULY)

#: 受理期冻结的**那一份 `model_meta`**（`submit.py:219` 写入的形态：只有 `thresholds` 一个键）。
#:
#: 刻意不是 `Settings` 的现场值：现场值一变，"读的是不是这一份"就分不出来了。
#: 里层的两个阈值同样手工给（`confidence_thresholds(high=0.86, medium=0.66)` 的产物）。
FROZEN_THRESHOLDS: dict[str, Any] = {
    MODEL_META_THRESHOLDS_KEY: confidence_thresholds(high=0.86, medium=0.66)
}

#: 第二段的"执行期身份"（五个键齐全，其中 `thresholds={}` 就是真实通道实现给出的那一个）。
#:
#: 刻意手工写这五个键而**不**调 `ProviderIdentity.as_model_meta()`：本模块的判据要能
#: 独立断言"写进去的到底是哪几个键"，若用被测侧的渲染器造输入，键名就变成"自证自己"。
#: `test_the_identity_keys_are_exactly_the_five_of_er_6_1` 单独把这份清单与真渲染器对上。
EXECUTION_IDENTITY: dict[str, Any] = {
    "channel": "OCR",
    "provider": "mock",
    "modelVersion": "mock-ocr-v1",
    "promptVersion": "mock-prompt-v1",
    #: **真实通道实现给出的形态**（`cloud_ocr.py:45`：「阈值所有者是 Task 4.10」⇒ 空 dict）。
    #: 合并语义若照抄计划散文，这一个 `{}` 就会把上面那份快照覆盖掉。
    "thresholds": {},
}

#: `er.md` §6.1 的五个键 → 本模块判据的期望值（**逐字对照表**，现算，不依赖渲染器）。
_EXPECTED_AFTER_MERGE: dict[str, Any] = {
    "channel": EXECUTION_IDENTITY["channel"],
    "provider": EXECUTION_IDENTITY["provider"],
    "modelVersion": EXECUTION_IDENTITY["modelVersion"],
    "promptVersion": EXECUTION_IDENTITY["promptVersion"],
    # 关键：**受理期那一份**（`{"thresholds": {high, medium}}`），不是执行期送来的 `{}`。
    MODEL_META_THRESHOLDS_KEY: dict(FROZEN_THRESHOLDS[MODEL_META_THRESHOLDS_KEY]),
}


def _insert_task(engine: Engine, *, model_meta: dict[str, Any] | None) -> None:
    """裸 SQL 插一行 `ai_task_202607`（**不经仓储的写路径**）。

    为什么不经 `TaskRepo.insert`：用被测实现自己的写路径喂它自己的读路径，同一个缺陷会在
    两侧同时成立（例如"列名拼错"这种——写和读都错到同一处，用例照绿）。裸 SQL 让
    "这一行里到底是什么"变成用例自己写死的事实（与 `test_task_poll.py` 同一口径）。
    """
    with engine.begin() as conn:
        conn.execute(
            text(
                "insert into ai_task_202607 "
                "(task_id, account_id, input_json, type, status, progress, error_code, "
                " model_meta, is_eval_sample, created_at, finished_at) "
                "values (:task_id, :account_id, '{}', 'OCR', 'PROCESSING', 0, NULL, "
                " :model_meta, 0, '2026-07-15 10:30:00.000000', NULL)"
            ),
            {
                "task_id": TASK_ID,
                "account_id": ACCOUNT_ID,
                "model_meta": (
                    None if model_meta is None else _json(model_meta)
                ),
            },
        )


def _json(value: dict[str, Any]) -> str:
    """JSON 列用字符串绑定（裸 `text()` 的绑定只认 str/int/float/bytes/None）。"""
    return json.dumps(value, ensure_ascii=False)


def _raw_row(engine: Engine) -> dict[str, Any]:
    """**裸 SQL** 读回整行（不经仓储的读路径 —— 与 `_insert_task` 同一条口径）。"""
    with engine.begin() as conn:
        row = (
            conn.execute(
                text("select * from ai_task_202607 where task_id = :tid"),
                {"tid": TASK_ID},
            )
            .mappings()
            .one()
        )
    return dict(row)


def _raw_model_meta(engine: Engine) -> Any:
    """库里 `model_meta` 那一列的值（**JSON 列经裸 SQL 读回是字符串，故这里显式解析**）。

    `ai_task.model_meta` 是 `JSON()` 列（`models.py:141`）。经面 `text()` 的裸 SQL **不带
    SQLAlchemy 的类型信息**，驱动把 `json.dumps` 写进去的那串原文原样交回来——
    这是裸 SQL 的一处已知口径，不是"列里存的是字符串"（经 `Table` 的 Core 语句读回时，
    `JSON` 类型处理器会把它反序列化成对象）。判据要断言的"三个键在不在、值等不等"因此
    必须先按 JSON 解析一次；写进去的也是 `json.dumps` 之后的字符串（`_json`）。
    """
    raw = _raw_row(engine)["model_meta"]
    if raw is None or isinstance(raw, Mapping):
        return raw
    return json.loads(raw)


def _assert_two_segments_merged(model_meta: Any) -> None:
    """**判据本体**：`model_meta` 五个键齐全，且 `thresholds` 是**受理期那一份**。

    抽成函数是为了让"自证"喂的是**同一份判据**（重抄一份断言会让抄件与真判据各自演化，
    第二条就与第一条无关了）。
    """
    assert isinstance(model_meta, Mapping), (
        f"`ai_task.model_meta` 不是 JSON 对象（收到 {type(model_meta).__name__}）："
        f"er.md:331 规定它是 `{{channel, provider, modelVersion, promptVersion, thresholds}}`"
    )
    assert set(model_meta) == set(_EXPECTED_AFTER_MERGE), (
        f"血缘键集合是 {sorted(model_meta)}，er.md:331 要求恰好 "
        f"{sorted(_EXPECTED_AFTER_MERGE)}（缺键与多键都不合格）"
    )
    assert dict(model_meta[MODEL_META_THRESHOLDS_KEY]) == dict(
        FROZEN_THRESHOLDS[MODEL_META_THRESHOLDS_KEY]
    ), (
        f"`model_meta.thresholds` 是 {model_meta[MODEL_META_THRESHOLDS_KEY]!r}，"
        f"而受理期冻结的是 {dict(FROZEN_THRESHOLDS[MODEL_META_THRESHOLDS_KEY])!r}——"
        f"阈值快照被执行期的通道身份覆盖了。"
        f"`provider/results.py:131` 的 `as_model_meta()` **无条件**返回 `thresholds`（真实通道"
        f"实现不传它 ⇒ 空 dict），故执行期写回 MUST 剔除该键（阈值所有者是受理期，"
        f"见 service/task/confidence.py:133-135 与 provider/cloud_ocr.py:45）"
    )
    for key, expected in _EXPECTED_AFTER_MERGE.items():
        assert model_meta[key] == expected, (
            f"`model_meta[{key!r}]` 是 {model_meta[key]!r}，期望 {expected!r}（er.md:331）"
        )


def _assert_untouched_columns(row: Mapping[str, Any]) -> None:
    """**判据本体**：血缘写回 MUST NOT 触碰执行器那三列（+ `error_code`）。

    `task_repo.py:69-76` 的列集合（`status` / `progress` / `finished_at`）归执行器的写回通道；
    血缘是另一条通道，两者共用一行，故"只更新一列"是结构约束，不是风格偏好。
    """
    assert row["status"] == "PROCESSING", (
        f"血缘写回把 `status` 改成了 {row['status']!r}——那三列归执行器的写回通道"
        f"（task_repo.py:69-76），血缘 MUST NOT 与它抢写"
    )
    assert row["progress"] == 0, f"血缘写回把 `progress` 改成了 {row['progress']!r}"
    assert row["finished_at"] is None, (
        f"血缘写回把 `finished_at` 改成了 {row['finished_at']!r}——那会让一个还在跑的任务"
        f"看起来已经结束"
    )
    assert row["error_code"] is None, "血缘写回不该碰 `error_code`"


# ---------------------------------------------------------------------------
# ① 语句层：`model_meta_update_statement` 的 SET 列集合**恰好一列**
# ---------------------------------------------------------------------------


def _set_columns_of(sql: str) -> list[str]:
    """从编译好的 `UPDATE` 语句里取 `SET` 的列名列表（**读的是要执行的 SQL 本身**）。

    为什么解析 SQL 文本而不是读 `Update._values` / `compiled.params`：后者是 SQLAlchemy
    的内部结构（`compiled.params` 还会把 `WHERE` 的绑定参数混进来，用"排除 task_id"
    去凑既不精确、也会随方言变化）。编译后的 SQL 是本层**真正交给数据库的那句话**，
    判据读它与"实现怎么写"无关——手写 `text("update … set status=…")` 那种形态也照样红。
    """
    _set, _, tail = sql.partition(" SET ")
    assert tail, f"编译出来的语句没有 SET 子句（UPDATE 的形态变了）：{sql}"
    set_clause, _, _where = tail.partition(" WHERE ")
    return [item.split("=")[0].strip() for item in set_clause.split(",")]


def test_the_update_statement_sets_exactly_the_model_meta_column() -> None:
    """`update_model_meta` 的语句 `SET` 列集合恰好是 `{model_meta}`。

    ## 为什么断言的是**语句对象**而不是方法体

    "只更新一列"是一条**可以被机械检查**的约束，故与 `status_update_statement` 同一手法：
    把语句留成一个纯函数接缝（输入月份与目标值、输出语句，没有会话、没有副作用），
    用例直接读它编译出的 SQL。读方法体（`inspect.getsource` + 字符串匹配）会把
    "注释里提了一句 `status`"也算进去，判据就不再只判行为。
    """
    statement = model_meta_update_statement(
        "202607", TASK_ID, model_meta=dict(_EXPECTED_AFTER_MERGE)
    )
    set_columns = _set_columns_of(str(statement.compile()))

    assert set_columns == ["model_meta"], (
        f"血缘写回的 SET 列集合是 {set_columns}，要求恰好 ['model_meta']："
        f"`status`/`progress`/`finished_at`/`error_code` 归执行器的写回通道，"
        f"血缘 MUST NOT 与它抢写（task_repo.py:69-76 的列集合不动）"
    )


def test_the_set_column_reader_discriminates() -> None:
    """**判据本体的判别力**：`SET` 列读取器在一句"多写了两列"的 SQL 上必须读出三列。

    没有这一条，`_set_columns_of` 一旦退化成"永远返回 `['model_meta']`"（或解析失败却
    静默返回空列表 + 上面那条的期望值也跟着改），上面那条断言就是恒真的。
    这里喂它一句**手写的多列 UPDATE**（本层真实禁止的形态）现证它有刻度。
    """
    assert _set_columns_of(
        "UPDATE ai_task_202607 SET model_meta=:m, status=:s, progress=:p WHERE task_id=:t"
    ) == ["model_meta", "status", "progress"]
    assert _set_columns_of("UPDATE ai_task_202607 SET project=x WHERE task_id=:t") == [
        "project"
    ]


def test_the_update_statement_targets_exactly_one_row() -> None:
    """语句的 `WHERE` **只用主键 `task_id`**（分片表内路由键，`task_repo.py` R1 口径）。

    ## 判据为什么不是 `compiled.count("task_id") >= 2`（Task 9 收口 / Task 8 的 Nit N-4）

    那个写法太弱：`WHERE task_id = :t AND status = 'PROCESSING'` 里有**两个** `task_id`
    （列名 + 表限定名各一次）却照样满足它，而那样的语句更新的就**不是一行**了
    （与用例名宣称的 exactly one row 相反）。现在直接切出 `WHERE` 子句并判它
    **只有一个等值条件**——多带任何一个非主键条件都会在这里红。
    """
    compiled = str(
        model_meta_update_statement(
            "202607", TASK_ID, model_meta=dict(_EXPECTED_AFTER_MERGE)
        ).compile()
    )
    assert "ai_task_202607" in compiled, f"语句没打在物理月表上：{compiled}"
    where_clause = compiled.split("WHERE", 1)[-1]
    assert "task_id" in where_clause, (
        f"语句的 WHERE 里没有 `task_id`（那就不是一行级更新）：{compiled}"
    )
    assert where_clause.count("=") == 1, (
        f"语句的 WHERE 带了不止一个等值条件：{where_clause!r}——"
        f"分片表内按主键定位 MUST 只有一个条件（多一个条件就可能更新 0 行或误判）"
    )
    assert "status" not in where_clause and "account_id" not in where_clause, (
        f"语句的 WHERE 里出现了主键以外的列（一行级更新的口径被放宽了）：{where_clause!r}"
    )


def test_the_identity_keys_are_exactly_the_five_of_er_6_1() -> None:
    """上面那份手写身份清单 MUST 与**真渲染器**逐键同形（`provider/results.py:118-132`）。

    本模块的判据刻意手工写那五个键（见 `EXECUTION_IDENTITY` 的注释），故这里补一条
    "手工清单 == 真渲染器产物"的比对：`as_model_meta()` 哪天多了/少了一个键，
    本模块的判据会以"键集合不符"红掉，而不是继续拿一份过时的期望值判绿。
    """
    from aicore.provider.results import ProviderIdentity

    rendered = ProviderIdentity(
        channel=EXECUTION_IDENTITY["channel"],
        provider=EXECUTION_IDENTITY["provider"],
        model_version=EXECUTION_IDENTITY["modelVersion"],
        prompt_version=EXECUTION_IDENTITY["promptVersion"],
    ).as_model_meta()
    assert set(rendered) == set(EXECUTION_IDENTITY), (
        f"`ProviderIdentity.as_model_meta()` 的键集合是 {sorted(rendered)}，"
        f"与 er.md:331 的五个键 {sorted(EXECUTION_IDENTITY)} 不一致"
    )
    assert rendered[MODEL_META_THRESHOLDS_KEY] == {}, (
        f"不传 `thresholds` 时 `as_model_meta()` 给出的是 "
        f"{rendered[MODEL_META_THRESHOLDS_KEY]!r}（本节的前提是空 dict）："
        f"这一条是「执行期 MUST 剔除该键」的事实来源（provider/cloud_ocr.py:45）"
    )


# ---------------------------------------------------------------------------
# ② 写路径：第二段合并进**库里的那一行**（"MUST NOT 覆盖第一段"的落点）
# ---------------------------------------------------------------------------


def test_the_second_segment_merges_into_the_row_without_losing_the_first(
    sandbox_engine: Engine,
) -> None:
    """受理期只写 `thresholds`，执行期合并通道身份 ⇒ 库里那一行**五个键齐全**。

    这是验收句「`ai_task.model_meta` 记录通道 / 供应商 / `modelVersion` / `promptVersion` /
    阈值快照」（`tasks.md:75`，`er.md:331`）在**库层面**的落点：判据读的是裸 SQL 取回的
    JSON 列，不是方法返回值。
    """
    _insert_task(sandbox_engine, model_meta=dict(FROZEN_THRESHOLDS))

    with Session(sandbox_engine) as session:
        TaskRepo().update_model_meta(
            session,
            TASK_ID,
            shard=SHARD,
            model_meta={**_EXPECTED_AFTER_MERGE},
        )
        session.commit()

    _assert_two_segments_merged(_raw_model_meta(sandbox_engine))
    _assert_untouched_columns(_raw_row(sandbox_engine))


def test_a_stale_in_memory_snapshot_never_overwrites_the_row(
    sandbox_engine: Engine,
) -> None:
    """**"第二段只带通道身份"这个调用约定 MUST 成立**，否则第一段会被静默抹掉。

    ## 这条守的是"分两段"这个设计的**接口约定**

    `update_model_meta` 的能力是"写 `model_meta` 这一列"（**整列替换**，不是"往库里 merge"）——
    这正是 `task_repo.py:52-53` 逐字警告 `session.merge(row)` 的那条：合并语义若放在内存里、
    写回整列，就必须由**调用方**先读出当前值再合并，否则写回的是旧快照。

    判据：库里是受理期那一份（A），调用方手里的"内存快照"是另一份（B，且缺 `thresholds`）
    ⇒ 写回后库里必须是 B 的**通道身份**部分，而 `thresholds` 那一键**根本没有**出现
    （不是 `None`、不是空 dict——"写坏"与"没写"在库层面必须可分辨）。

    执行期那条真正的合并由 `test_ocr_pipeline.py` 的端到端判据钉住；本条钉的是
    "整列替换 + 由调用方负责带全两段"这个契约本身。
    """
    _insert_task(sandbox_engine, model_meta=dict(FROZEN_THRESHOLDS))
    stale = {"channel": "OCR", "provider": "mock", "modelVersion": "v0", "promptVersion": "p0"}

    with Session(sandbox_engine) as session:
        TaskRepo().update_model_meta(session, TASK_ID, shard=SHARD, model_meta=dict(stale))
        session.commit()

    written = _raw_model_meta(sandbox_engine)
    assert written == stale, (
        f"库里是 {written!r}，期望恰好是调用方交来的那一份 {stale!r}——"
        f"`update_model_meta` MUST 是「整列替换」（合并语义归调用方，"
        f"task_repo.py:52-53 禁止用旧快照覆盖库里的现状）"
    )
    assert MODEL_META_THRESHOLDS_KEY not in written, (
        f"调用方没带 `thresholds` 时库里却出现了它：{written!r}——"
        f"那说明实现偷偷合并了旧值，写回的内容不再等于调用方交来的那份"
    )


def test_the_lineage_write_leaves_the_executor_columns_alone(sandbox_engine: Engine) -> None:
    """血缘写回后，**库里那一行**的四列逐字未变（`status`/`progress`/`finished_at`/`error_code`）。

    语句层的 SET 列集合由上一条钉住；这一条钉的是**真实执行过 SQL 之后**的列值——
    "语句只写一列"与"执行后其它列没变"是两件事（触发器、`ON UPDATE` 列、手写 SQL 都能
    让前者成立而后者不成立）。
    """
    _insert_task(sandbox_engine, model_meta=dict(FROZEN_THRESHOLDS))

    with Session(sandbox_engine) as session:
        TaskRepo().update_model_meta(
            session,
            TASK_ID,
            shard=SHARD,
            model_meta=dict(_EXPECTED_AFTER_MERGE),
        )
        session.commit()

    _assert_untouched_columns(_raw_row(sandbox_engine))


def test_a_missing_row_is_reported_by_rowcount_not_silently_ignored(
    sandbox_engine: Engine,
) -> None:
    """行不存在时 `update_model_meta` 返回 `0`（`update_status` 的同一条口径）。

    为什么在这里重复 `update_status` 的口径：血缘写回是**第二个**打在同一张月表上的
    写通道，运维要能从返回值判断"这一行到底在不在"（分片打错月 / 任务号拼错）。
    返回 `None` 或吞掉会让"写成功"的判断变成错的（`task_repo.py:160-162`）。
    """
    with Session(sandbox_engine) as session:
        affected = TaskRepo().update_model_meta(
            session,
            "task_202607" + "f" * 21,
            shard=SHARD,
            model_meta=dict(_EXPECTED_AFTER_MERGE),
        )
    assert affected == 0, f"不存在的行返回 {affected!r}，期望 0（匹配行数口径）"


def test_the_recorder_sees_the_write_of_the_measured_method(sandbox_engine: Engine) -> None:
    """**记录器的判别力**：真的一次 `update_model_meta` 发出的 `UPDATE` 必须被记到。

    本模块有一处断言是"血缘写回之后那一行**没被碰**的那几列"。而"没被碰"与
    "记录/观测手段根本没接上"在结果上长得一样。故先用一次**真的**调用证明
    "被测方法发出的语句看得见、且确实打在 7 月那一张表上"，再去谈别的列有没有被改。
    """
    _insert_task(sandbox_engine, model_meta=dict(FROZEN_THRESHOLDS))
    recorded: list[str] = []

    def _record(
        conn: Any, cursor: Any, statement: str, parameters: Any, context: Any, executemany: bool
    ) -> None:
        if "ai_task" in statement:
            recorded.append(statement)

    event.listen(sandbox_engine, "before_cursor_execute", _record)
    try:
        with Session(sandbox_engine) as session:
            TaskRepo().update_model_meta(
                session,
                TASK_ID,
                shard=SHARD,
                model_meta={**dict(FROZEN_THRESHOLDS), **EXECUTION_IDENTITY},
            )
            session.commit()
    finally:
        event.remove(sandbox_engine, "before_cursor_execute", _record)

    assert any(statement.lstrip().lower().startswith("update") for statement in recorded), (
        f"记录器没有看见 `update_model_meta` 发出的 UPDATE：{[s[:80] for s in recorded]}"
    )
    assert all("ai_task_202607" in statement for statement in recorded), (
        f"写到了别的月表上：{recorded}——分片月必须由分片键现算（R5）"
    )


# ---------------------------------------------------------------------------
# ③ 判别力自证：把合并语义换成计划散文里的 naive 版 ⇒ 同一份判据**必红**
# ---------------------------------------------------------------------------
#: 执行期那条合并的**源码锚点**（`service/ocr_service.py`）。
#:
#: 锚点是"剔除 `thresholds`"这一步本身；它一旦从源码里消失，`_mutated_ocr_service` 的
#: `count == 1` 自检会以"锚点出现 N 次"显式失败，MUST NOT 静默变成"什么都没变"
#: （那样自证的第一段前提就是假的）。
_LINEAGE_MERGE_MUTANT: tuple[str, str] = (
    "    identity_meta.pop(MODEL_META_THRESHOLDS_KEY, None)\n",
    "    # 变异：不剔除 —— `as_model_meta()` 的 `thresholds: {}` 直接覆盖受理期快照。\n",
)

#: 真 `service/ocr_service.py` 的路径（自证从这里读源码）。
OCR_SERVICE_PY = (
    Path(__file__).resolve().parents[2] / "src" / "aicore" / "service" / "ocr_service.py"
)


def _mutated_ocr_service() -> Any:
    """把 `service/ocr_service.py` 在**内存里**改一处（文件从不被写），编译出变异模块。

    手法与 `test_task_poll.py::_mutated_tasks_module` / `test_ocr_pipeline.py::_mutant_namespace`
    逐字同一取向：读真源码 → 断言锚点恰好出现 1 次 → `compile`+`exec` 进一个临时模块名
    （`finally` 里从 `sys.modules` 摘掉，MUST NOT 让变异体留在进程里）。
    """
    import sys
    import types

    anchor, replacement = _LINEAGE_MERGE_MUTANT
    source = OCR_SERVICE_PY.read_text(encoding="utf-8")
    count = source.count(anchor)
    assert count == 1, (
        f"变异锚点在 service/ocr_service.py 里出现 {count} 次（要求恰好 1 次）：{anchor!r}——"
        f"锚点漂了就必须显式失败，MUST NOT 静默变成「什么都没变」"
    )
    name = "dsh_task8_lineage_mutant"
    module = types.ModuleType(name)
    module.__file__ = str(OCR_SERVICE_PY)
    code = compile(source.replace(anchor, replacement), str(OCR_SERVICE_PY), "exec")
    sys.modules[name] = module
    try:
        exec(code, module.__dict__)
    finally:
        del sys.modules[name]
    return module


def test_the_merge_semantics_self_proof() -> None:
    """**判别力自证**：不剔除 `thresholds` ⇒ 第二段用 `{}` 覆盖第一段，判据**必红**。

    ## 三段（缺一段这条自证就又变成"自证自己"）

    ① **变异真的生效**（独立断言，不是"红了就算数"）：变异体的产物与真实现的产物
       **不同**，且它的 `thresholds` 恰好是 `{}`（`as_model_meta()` 不传 thresholds 时的取值）；
    ② **阳性对照**：真实现（剔除该键）的产物喂给 `_assert_two_segments_merged`
       **MUST NOT 抛**；
    ③ **同一份判据判红**：naive 合并（不剔除）的产物喂给同一份判据 ⇒ 必抛，
       且红在"阈值快照被执行期的通道身份覆盖"那一条上。

    ## 为什么"变异真的生效"不能只靠"判据红了"

    `_assert_two_segments_merged` 同时查键集合与键值。若变异没打上（锚点漂了、替换串没生效），
    产物与真实现一模一样 ⇒ 判据**不会红** ⇒ 本自证变成一句空话。故第 ① 段用一个
    **独立于判据**的断言把"变异产物与真产物不同"这件事钉住。
    """
    from aicore.service.ocr_service import _merge_model_meta as real_merge

    existing = dict(FROZEN_THRESHOLDS)

    # ② 阳性对照：真实现保留受理期快照（同一份判据 MUST NOT 抛）。
    production = real_merge(existing, EXECUTION_IDENTITY)
    _assert_two_segments_merged(production)

    # ① 变异真的生效：变异体产出的 `thresholds` 不再是受理期那一份。
    mutant_module = _mutated_ocr_service()
    mutated = mutant_module._merge_model_meta(existing, EXECUTION_IDENTITY)
    assert mutated != production, (
        f"变异没有生效：变异体与真实现给出同一份 model_meta（{mutated!r}）——"
        f"本自证的前提不成立（判据没红也就说明不了任何事）"
    )
    assert mutated[MODEL_META_THRESHOLDS_KEY] == {}, (
        f"变异体的 `thresholds` 是 {mutated[MODEL_META_THRESHOLDS_KEY]!r}，期望 `{{}}`"
        f"（`as_model_meta()` 不传 thresholds 时的取值）：变异没落在该落的那一步上"
    )

    # ③ 同一份判据 ⇒ 必抛，且红在"阈值快照被覆盖"那一条上。
    with pytest.raises(AssertionError, match="阈值快照被执行期的通道身份覆盖"):
        _assert_two_segments_merged(mutated)

    # ④ 反向对照：变异体在**没有**受理期快照时仍写得出那五个键（判据不是"一律判红"）。
    empty_existing = mutant_module._merge_model_meta({}, EXECUTION_IDENTITY)
    assert set(empty_existing) == set(EXECUTION_IDENTITY), (
        f"变异体在空起点上给不出五个键（{sorted(empty_existing)}）：那说明本判据只是"
        f"「一律判红」，而不是按「快照有没有被覆盖」收口"
    )


# ---------------------------------------------------------------------------
# ④ 查询侧（Q3-A：契约 `TaskResult` 无血缘字段 ⇒ 只加"血缘可查"的只读入口）
# ---------------------------------------------------------------------------


def test_load_model_meta_reads_the_lineage_back_by_task_id(
    sandbox_engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`load_model_meta(session, task_id=…)` 必须**带分片键**读回 `ai_task` 那一行。

    ## 它为什么是"只读入口"而不是"响应字段"（裁定 Q3-A）

    `tasks.md:76-82` 登记：契约 `TaskResult`（`openapi.yaml:808-849`）**没有任何血缘字段**，
    裁定**不改契约** ⇒ 「并随任务查询返回」记为**部分满足**；M1 的落地形态是
    「血缘写进 `ai_task.model_meta` + 按任务号从库查回」。本函数就是那个"查回"的入口，
    且**只有它**——`api/tasks.py` 的响应模型一行都不改（该文件由
    `tests/api/test_task_poll.py::test_response_fields_match_openapi_required_list` 现读契约守着）。

    ## 为什么断言的是"交给仓储的实参"而不是返回值

    `api` 层禁依赖 `repository`（`.importlinter` 契约 1），故这条链路的读法**只能**经
    service；本条钉住 service 交下去的 `task_id` 与**分片键**。分片键错一项（月份算错 /
    账号取错）在真库上表现为"查不到"，而查不到与"这一行没有血缘"在下游是同一个 `None`
    ——那正是最难排障的形态，故这里逐项断言实参。
    """
    _insert_task(sandbox_engine, model_meta=dict(FROZEN_THRESHOLDS))
    captured: dict[str, Any] = {}

    real_get_by_id = TaskRepo.get_by_id

    def _spy(self: TaskRepo, session: Session, task_id: str, *, shard: ShardKey) -> AiTask | None:
        captured["task_id"] = task_id
        captured["shard"] = shard
        return real_get_by_id(self, session, task_id, shard=shard)

    monkeypatch.setattr(TaskRepo, "get_by_id", _spy)

    with Session(sandbox_engine) as session:
        meta = load_model_meta(session, task_id=TASK_ID, account_id=ACCOUNT_ID)

    assert captured["task_id"] == TASK_ID, f"交给仓储的 task_id 是 {captured['task_id']!r}"
    shard = captured["shard"]
    assert shard.account_id == ACCOUNT_ID, (
        f"分片键的账号是 {shard.account_id!r}：分片表按账号过滤（R6），取错就查不到"
    )
    assert shard.month == "202607", (
        f"分片月是 {shard.month!r}，期望 task_id 内嵌的创建月 202607（er.md §5.4 v1.3）："
        f"MUST NOT 用查询时刻现算"
    )
    assert meta == dict(FROZEN_THRESHOLDS), (
        f"读回的血缘是 {meta!r}，期望库里那一份 {dict(FROZEN_THRESHOLDS)!r}"
    )


def test_load_model_meta_is_none_when_the_column_is_null(sandbox_engine: Engine) -> None:
    """`model_meta` 为 NULL ⇒ 返回 `None`（**"没有血缘"与"血缘是某个默认值"是两件事**）。

    `provider/results.py` 对 `confidence=None` 与 `confidence.thresholds_snapshot_of` 的
    口径同构：取不到就如实交回 `None`，MUST NOT 回落到某个默认结构——那会让
    "这一行从没写过血缘"看起来像"血缘已经记好了"。
    """
    _insert_task(sandbox_engine, model_meta=None)

    with Session(sandbox_engine) as session:
        meta = load_model_meta(session, task_id=TASK_ID, account_id=ACCOUNT_ID)

    assert meta is None, f"`model_meta` 为 NULL 时读回 {meta!r}，期望 None"


def test_load_model_meta_raises_not_found_for_an_absent_row(sandbox_engine: Engine) -> None:
    """任务号对应不到行 ⇒ `NotFoundError(3006)`（与 `_load_payload` 同一口径的"对象不存在"）。

    MUST NOT 返回 `None`：`None` 在这条链路上已经表达"行在、但这行没有血缘"
    （上一条用例），两件事混成一个值之后，"任务号写错"会被读成"血缘还没写"。
    """
    with Session(sandbox_engine) as session, pytest.raises(NotFoundError) as excinfo:
        load_model_meta(session, task_id="task_202607" + "a" * 21, account_id=ACCOUNT_ID)
    assert excinfo.value.code == 3006, f"业务码是 {excinfo.value.code!r}，期望 3006"
