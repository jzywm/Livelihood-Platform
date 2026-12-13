"""`GET /aicore/tasks/{taskId}` 契约用例。Task 4.5 §3 的第 18~24 条。

## 造状态为什么必须直接改库

本任务的提交接口只受理 OCR（受理态固定 `PROCESSING`），终态由 Task 4.7 的执行器写入。
要覆盖「终态怎么渲染」，用例只能**绕过接口**把行改成 `SUCCEEDED` / `FAILED`，
或把 `account_id` 改成别人——否则这一组断言永远跑不到终态分支
（本项目反复出现的形态：用例把关键环节替成了桩，于是那一环永远不会有红灯）。

改库用**裸 SQL 打在物理表名上**，而不是经仓储：用被测代码自己的读路径去验它自己的读路径，
同一个缺陷会在两侧同时成立。

## 时间

与 `test_ocr_submit.py` 同口径：沙盒只有 `ai_task_202607` / `ai_task_202608`，
故统一把时钟钉在 2026-07（`api/deps.py::get_now` 的注入点）。
"""

from __future__ import annotations

import ast
import dataclasses
import json
import sys
import types
from collections.abc import Iterator, Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, cast

import pytest
import yaml
from fastapi.testclient import TestClient
from httpx import Response
from pydantic import ValidationError
from sqlalchemy import Engine, MetaData, text
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateTable

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.api.tasks import (
    DECLARED_STATUSES,
    LoadedTask,
    TaskResult,
    _load_in_session,
    _to_result,
)
from aicore.core import errors as errors_module
from aicore.core.errors import AiCoreError
from aicore.core.idgen import new_id
from aicore.repository.models import AiTask, OcrResult
from aicore.service.task import query as query_module
from aicore.service.task.query import TaskSnapshot, load_owned_task, load_task_result, snapshot_of
from aicore.service.task.state import ALL_STATUSES

PROJECT_ROOT = Path(__file__).resolve().parents[2]
OPENAPI = PROJECT_ROOT / "docs" / "openapi.yaml"
TASKS_PY = PROJECT_ROOT / "src" / "aicore" / "api" / "tasks.py"
OCR_PY = PROJECT_ROOT / "src" / "aicore" / "api" / "ocr.py"
#: 提交编排（Task 4.9 §2.2 的补充判据：它 MUST NOT 自己开会话）。
SUBMIT_PY = PROJECT_ROOT / "src" / "aicore" / "service" / "task" / "submit.py"

ACCOUNT_ID = "acc_poll_owner"
OTHER_ACCOUNT_ID = "acc_poll_other"
JULY = datetime(2026, 7, 15, 10, 30, tzinfo=UTC)
#: 「跨月轮询」用例用的**另一个月**：任务在 7 月、轮询时刻在 10 月（相隔 3 个月，跨了季度）。
#: 刻意让沙盒里**没有** `ai_task_202610` 这张表：若实现退回"用 now 算月"，
#: 用例会以 `no such table` 失败（带判定力），而不是"恰好查到 0 行"。
OCTOBER = datetime(2026, 10, 2, 9, 0, tzinfo=UTC)

#: 直接写库时的终态完成时间（**字符串**：裸 `text()` 绑定把 `datetime` 交给 sqlite3 会报
#: `InterfaceError`——驱动只认 str/int/float/bytes/None）。
FINISHED_AT_TEXT = "2026-07-15 10:31:00.000000"
#: 上面那个值按 UTC 渲染出来的契约形状（`_utc_iso` 的口径）。
FINISHED_AT_ISO = "2026-07-15T10:31:00Z"

#: 沙盒里**没有** `ocr_result_202608`（`tests/support/db_sandbox.py` 的 `SANDBOX_TABLES`
#: 只建 `ocr_result_202607`）。Task 7 的「分片一致性」判据需要一张**同结构异月**的结果表：
#: 见 `other_month_result_table` 夹具——它用本模块自己的引擎选项现建现删，
#: **不改共享沙盒**（改 `db_sandbox.py` 会给全仓每个用例多一张表，收益只有本文件一处）。
#:
#: `AUGUST` 是那个月的**业务时间**（落在 `ai_task_202608` / `ocr_result_202608` 上）：
#: 「用查询时刻算月」的变异体正是靠它落到另一张月表上（`test_the_result_shard_month_...`）。
AUGUST = datetime(2026, 8, 10, 9, 0, tzinfo=UTC)

#: 写进 `ocr_result_202607`（= 任务所在月）的那一组值。用例**只经真接口**读，
#: 不经仓储、不经被测模块的映射函数——期望值不抄自被测对象。
JULY_RESULT: dict[str, Any] = {
    "fields": [
        {"fieldName": "统一社会信用代码", "value": "91130100MA07X8K2P1", "confidence": 0.98},
        {"fieldName": "有效期至", "value": "2027-01-01", "confidence": 0.91},
    ],
    "validity": "VALID",
    "category_match": 1,
    "summary": "证照在有效期内，经营范围与申报类目一致（7 月结果页）",
    "suggestions": ["有效期不足 90 天，请人工确认"],
    "needs_manual_review": 1,
}

#: 写进**另一个月**的结果（`_other_month_result_table`）。取值刻意与上面那一组
#: **逐字不同**，且带「8 月」字样：跨月读取的实现会原样把它带出来，判据因此有判别力。
AUGUST_RESULT: dict[str, Any] = {
    "fields": [
        {"fieldName": "统一社会信用代码", "value": "91330100MA2ABCDE9Z", "confidence": 0.42},
    ],
    "validity": "EXPIRED",
    "category_match": 0,
    "summary": "8 月那张结果页的结论（同月读取的实现 MUST NOT 看到它）",
    "suggestions": ["8 月提示"],
    "needs_manual_review": 1,
}

#: **违约**的结果行样本（缺 `OcrField.required` 里的 `confidence`）。
#: `provider/results.py` 的口径是「`confidence` 为 `None` 就剔除该字段，MUST NOT 补 0」，
#: 故这种行**只可能来自脏数据**；`query.py::_ocr_field_to_contract` 会显式抛 `5000`。
#: 两条用例共用它：`test_a_result_row_that_violates_the_contract_fails_loudly`（本人身份
#: ⇒ 必须炸）、`test_cross_account_with_a_broken_result_row_is_still_403`（越权身份
#: ⇒ 仍 `403`）与 `test_read_order_discriminates_before_ownership`（反转顺序 ⇒ 变 `5000`）。
BROKEN_RESULT: dict[str, Any] = {
    **JULY_RESULT,
    "fields": [{"fieldName": "有效期至", "value": "2027-01-01"}],
}

#: 期望的 `result` 形状（**由 `JULY_RESULT` 现推 + 契约现读**）。
#:
#: `categoryMatch` / `needsManualReview` 在 openapi 里是 `boolean`，而 SQLite 的
#: `tinyint(1)` 读回来是 `0/1`——故这两处由**用例自己**做布尔转换。
#: 刻意**不**调用被测模块的映射函数来生成期望值：那样期望值与被测实现同源，
#: 「映射对不对」这条判据就只剩「函数返回了它自己返回的东西」。
#: 字段名逐字取自 `openapi.yaml` 的 `OcrResult` / `OcrField` / `MatchResult`
#: （`fields` / `matchResult` / `needsManualReview` / `fieldName` / `value` /
#: `confidence` / `validity` / `categoryMatch` / `summary` / `suggestions`）。
EXPECTED_JULY_OCR_RESULT: dict[str, Any] = {
    "fields": JULY_RESULT["fields"],
    "matchResult": {
        "validity": JULY_RESULT["validity"],
        "categoryMatch": bool(JULY_RESULT["category_match"]),
        "summary": JULY_RESULT["summary"],
        "suggestions": JULY_RESULT["suggestions"],
    },
    "needsManualReview": bool(JULY_RESULT["needs_manual_review"]),
}


class _Clock:
    """可注入时钟（`api/deps.py::get_now` 的替身）。"""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock(api_client: TestClient) -> _Clock:
    """把路由的时间源钉进沙盒有表的那个月。

    **注意**：v1.3 之后分片月**不再**由 `now` 现算（改由 `task_id` 内嵌的月份决定），
    故本夹具的作用缩小为「让提交接口生成 7 月的 `task_id` 并落进 7 月表」——
    它仍是必要的（`submit.py` 用 `now` 同时算分片与 ID），但**不再是分片月的来源**。
    """
    holder = _Clock(JULY)
    api_client.app.dependency_overrides[get_now] = holder
    return holder


def _submit(client: TestClient, *, user: str = ACCOUNT_ID) -> str:
    """经**真接口**提交一个 OCR 任务，返回任务号（轮询用例的前置条件）。"""
    response = client.post(
        "/aicore/ocr",
        json={"imageKey": "cert/oss/2026/07/poll.jpg", "docType": "PERMIT"},
        headers={ACCOUNT_ID_HEADER: user},
    )
    assert response.status_code == 202, (
        f"前置提交失败（{response.status_code}）：{response.text[:200]}"
    )
    task_id: str = response.json()["data"]["taskId"]
    return task_id


def _get(client: TestClient, task_id: str, *, user: str = ACCOUNT_ID) -> Response:
    return client.get(f"/aicore/tasks/{task_id}", headers={ACCOUNT_ID_HEADER: user})


def _set_task_columns(
    engine: Engine, task_id: str, *, physical_table: str = "ai_task_202607", **values: Any
) -> None:
    """直接改库（不经接口、不经仓储）：造终态与「别人的账号」。

    `physical_table` 可覆盖（异月任务场景）；默认 7 月表，既有用例语义不变。
    """
    assignments = ", ".join(f"{column} = :{column}" for column in values)
    with engine.begin() as conn:
        conn.execute(
            text(f"update {physical_table} set {assignments} where task_id = :task_id"),
            {**values, "task_id": task_id},
        )


# ---------------------------------------------------------------------------
# OCR 结果样本：**裸 SQL 打在物理表名上**（与 `_set_task_columns` 同一条口径）
#
# 为什么不经 `OcrRepo` 写：用被测代码自己的写路径喂它自己的读路径，同一个缺陷会在两侧
# 同时成立（例如"月份算错"这种缺陷——写和读都错到同一张表上，于是用例照绿）。
# 裸 SQL 让"这一行在哪张月表里"变成用例**自己写死的事实**，读错月就必然红。
# ---------------------------------------------------------------------------

#: `ocr_result_202607` 的列名（与 `models.py::OcrResult` 同序，写库用）。
_RESULT_COLUMNS: tuple[str, ...] = (
    "task_id",
    "fields_json",
    "validity",
    "category_match",
    "summary",
    "suggestions_json",
    "needs_manual_review",
)


def _insert_result_row(
    engine: Engine, *, task_id: str, physical_table: str, sample: dict[str, Any]
) -> None:
    """把一条 OCR 结果写进**指定的物理月表**（`ocr_result_YYYYMM`）。

    `physical_table` 是**用例给的**（不是实现算的）：同月/跨月两种场景因此都能被
    构造成用例自己写死的事实。JSON 列用 `json.dumps` 绑成字符串——裸 `text()` 绑定
    只认 str/int/float/bytes/None（与 `FINISHED_AT_TEXT` 同一个坑）。
    """
    with engine.begin() as conn:
        conn.execute(
            text(
                f"insert into {physical_table} "
                f"({', '.join(_RESULT_COLUMNS)}) "
                "values (:task_id, :fields_json, :validity, :category_match, "
                " :summary, :suggestions_json, :needs_manual_review)"
            ),
            {
                "task_id": task_id,
                "fields_json": json.dumps(sample["fields"], ensure_ascii=False),
                "validity": sample["validity"],
                "category_match": sample["category_match"],
                "summary": sample["summary"],
                "suggestions_json": (
                    None
                    if sample.get("suggestions") is None
                    else json.dumps(sample["suggestions"], ensure_ascii=False)
                ),
                "needs_manual_review": sample["needs_manual_review"],
            },
        )


@pytest.fixture
def other_month_result_table(sandbox_engine: Engine) -> Iterator[str]:
    """在沙盒里现建 `ocr_result_202608`（同结构、异月），**返回它的物理表名**；用例结束即 DROP。

    **为什么需要它**：`SANDBOX_TABLES` 只建了 `ocr_result_202607`，故"结果被写进了
    另一张月表、而查询读的是任务那张"这个场景在默认沙盒里**构造不出来**。
    若为此改 `tests/support/db_sandbox.py`，全仓每个用例都会多一张表；
    而本模块只需这一处，故夹具在本模块里现建现删，且**不动生产模型**：
    `OcrResult.__table__.to_metadata(..., name=物理名)` 只读地复制列定义
    （与 `sandbox_copy` 同一手法，少了"抹掉 `CURRENT_TIMESTAMP` 默认值"那一步——
    本表没有时间列）。

    **DROP 在 `finally` 里**：表留在库里会让后续用例的"读不到异月结果"这类断言
    变成靠运气——本夹具的语义是"这张表只在本用例存在"。
    """
    physical = "ocr_result_202608"
    meta = MetaData()
    copy = OcrResult.__table__.to_metadata(meta, name=physical)
    with sandbox_engine.begin() as conn:
        ddl = str(
            CreateTable(copy, include_foreign_key_constraints=[]).compile(dialect=conn.dialect)
        )
        conn.exec_driver_sql(ddl)
    try:
        yield physical
    finally:
        with sandbox_engine.begin() as conn:
            conn.exec_driver_sql(f"drop table if exists {physical}")


def test_poll_finds_a_task_created_in_an_earlier_month(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**本变更的核心证据（`er.md` §5.4 v1.3）**：上月提交的任务，下月仍能轮询到。

    ## 这条用例在修好之前必然红（这就是它的价值）

    改之前，分片月由**当前时刻**现算，于是「本月表查不到」无法区分
    「任务不存在」与「任务在上月的表里」——上月 23:59:59 提交、次月 00:00:01 轮询即 404。
    而逐月试探扫描被 `er.md` §5.3「查询 MUST 携带分片键下推、禁止跨分片」禁止。

    改之后，月份从 `task_id` 自身解析（`task_` + `YYYYMM` + …），故：
    **`now` 落在 10 月，而任务在 7 月——仍能查到，且只查 7 月那一张表。**

    ## 构造方式与"为什么这样构造"

    直接往沙盒的 `ai_task_202607` 插一行（`task_id` 用 `at=JULY` 生成），
    **不**经提交接口：提交接口会用注入时钟的月份生成 `task_id`，
    那样"任务所在月"与"提交时刻"就是同一个值，**构造不出跨月场景**。
    把 `now` 钉在 10 月（`OCTOBER`）后，`_get` 走的仍是真路由。

    **一个刻意的细节**：沙盒里**没有** `ai_task_202610` 这张表，
    故若实现退回"用 now 算月"，本用例会以 `no such table`（500）失败——
    这正是我们要的判定力，而不是"恰好查到 0 行"。

    ## Task 7 起本用例**多带一行结果**

    旧版只断言"查得到这个任务"。Task 7 之后这一步会**再读一张表**
    （`ocr_result`，同样按月分片，月份只来自 `task.created_at`），
    故本用例把它一并覆盖：结果行写在 **7 月表**里，而查询时刻在 **10 月**
    ——`result` 必须拿得到，且只可能来自那张 7 月表。
    """
    task_id = _insert_task_row(
        sandbox_engine,
        account_id=ACCOUNT_ID,
        at=JULY,
        status="SUCCEEDED",
        physical_table="ai_task_202607",
    )
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table="ocr_result_202607",
        sample=JULY_RESULT,
    )

    clock.now = OCTOBER
    response = _get(api_client, task_id)

    assert response.status_code == 200, (
        f"上月创建的任务在次月轮询失败（HTTP {response.status_code}）：{response.text[:300]}\n"
        f"分片月必须从 task_id 里解析（er.md §5.4 v1.3），MUST NOT 用当前时刻现算"
    )
    body = response.json()
    assert body["code"] == 0
    assert body["data"]["taskId"] == task_id
    assert body["data"]["status"] == "SUCCEEDED"
    assert body["data"]["result"] == EXPECTED_JULY_OCR_RESULT, (
        "跨月轮询拿不到结果：`ocr_result` 的分片月 MUST 来自 `task.created_at`（R5），"
        "而查询时刻是 10 月——用 `now` 算月会去查一张 10 月的结果表（沙盒里不存在）"
    )


def test_result_is_read_from_the_same_month_shard_as_the_task(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _Clock,
    other_month_result_table: str,
) -> None:
    """**分片一致性（Task 7 的验收句）**：7 月的任务 + 8 月表里也有同一 `task_id` 的一行
    ⇒ 轮询 MUST 只看见**7 月那一行**。

    ## 这条判据堵的是哪一种实现

    `ocr_result` 的月份**只能**来自该任务的 `created_at`（`sharding.py` S5：结果表没有
    自己的业务时间列）。一个"用当前月算月"的实现在**默认沙盒**里照样能过
    `test_succeeded_ocr_task_returns_the_full_ocr_result_shape`——7 月的数据恰好落在
    7 月表，两张表重合。故这里**故意**造出两张都含该 `task_id` 的结果表（取值逐字不同），
    再让轮询去取：取错月就会拿到 8 月那一行，断言当场红。

    ## 两张表**同时有行**才是强判据

    只写 8 月那张的话，"`result` 为 `None`"就是一条弱判据——一个**根本没实现结果读取**
    的版本（恒 `None`）同样会绿。两张都在，判据就变成"**必须**拿到 7 月那一份"。

    ## 断言（四层，缺一层就有一种实现能蒙过去）

    1. `result` **恰好**等于 7 月那组值（`_assert_result_matches_persisted_row`，
       含"形状恰好相等"+ 现读 `openapi.yaml` 比对键集合）；
    2. `needsManualReview` / `categoryMatch` 是 **boolean**（取错月会把 8 月那行的
       `tinyint` 原样带出，类型判据一并挡住"映射根本没跑"的实现）；
    3. 8 月那组的**特征取值一个都不出现**在整份响应里（字段值 / 结论 / 提示各取一个）——
       "字段名对但值取错了另一张表"这一类，只有取值判据看得见；
    4. 查询时刻（注入时钟）与任务月**不同**，故"用 `now` 算月"的实现必然取错。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )
    # 两张月表各写一行，取值逐字不同（8 月那组带「8 月」字样与另一套字段值）。
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table="ocr_result_202607",
        sample=JULY_RESULT,
    )
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table=other_month_result_table,
        sample=AUGUST_RESULT,
    )

    response = _get(api_client, task_id)

    assert response.status_code == 200, f"轮询失败：{response.text[:300]}"
    data = response.json()["data"]
    assert data["status"] == "SUCCEEDED"
    _assert_result_matches_persisted_row(data["result"], expected=EXPECTED_JULY_OCR_RESULT)

    for leaked in (
        AUGUST_RESULT["fields"][0]["value"],
        AUGUST_RESULT["summary"],
        AUGUST_RESULT["suggestions"][0],
    ):
        assert leaked not in response.text, (
            f"响应里出现了 8 月那张结果表的取值 {leaked!r}：结果被从错误的月表读了出来"
            f"（分片月 MUST 来自 `task.created_at`，R5）"
        )


def test_poll_rejects_a_malformed_task_id(
    api_client: TestClient, clock: _Clock
) -> None:
    """`taskId` 形态非法 → `400` + `1003`，**MUST NOT** 报成 `404`（对象不存在）。

    依据与分工：`service/task/query.py::load_owned_task` 对解不出月份的 `task_id`
    抛 `ParamError(1003)`（枚举或范围非法）——「你给的任务号不是任务号」是**入参格式错误**，
    报 404 会让调用方以为"任务丢了"，从而去重试或告警，而真正该做的是改调用参数。

    这里用旧格式（`task_` + 27 位 hex，**长度也是 32**）作为样例：
    它正是本变更之前的形态，若判据漏了月份段，它会以"长度合法"的方式被放行，
    然后路由到一张用当前月算出来的表——即本变更要修的原始缺陷。
    """
    legacy = "task_" + "9f2e7c1a3b4d5e6f7a8b9cdef01"

    response = _get(api_client, legacy)

    assert response.status_code == 400, (
        f"非法任务号应回 400（入参格式错误），实际 {response.status_code}：{response.text[:200]}"
    )
    assert response.json()["code"] == 1003


def _insert_task_row(
    engine: Engine,
    *,
    account_id: str,
    at: datetime,
    status: str = "PROCESSING",
    physical_table: str = "ai_task_202607",
) -> str:
    """往沙盒的 `ai_task_<at 所在月>` 直接插一行，返回 `task_id`。

    用 `at` 生成 `task_id`（月份内嵌其中）并写进**同一个月**的表——
    这样"行所在月"与"ID 里的月份"一致，正是生产上的不变式
    （`submit.py` 用同一个 `now` 同时算分片与 ID，见 `new_task` 的 docstring）。

    `physical_table` 可覆盖（Task 7 的"异月任务"场景：任务落在 8 月表、`task_id` 的月份
    仍与 `at` 一致——`load_owned_task` 用 `task_id` 定位月表，两者必须对得上，
    否则查的根本不是这张表）。**默认值仍是 7 月表**，既有用例的语义不变。

    终态行**顺带写 `finished_at`**（`openapi.yaml` 的 `TaskResult.finishedAt` 只在终态有值）：
    留 `null` 会让"终态 + `result` 为 `None`"这类断言在**库里根本没有做完整**的行上通过，
    那样判据就与"实现有没有把结果读出来"脱钩了。
    """
    task_id = new_id("task", at=at)
    terminal = status != "PROCESSING"
    with engine.begin() as conn:
        conn.execute(
            text(
                f"insert into {physical_table} "
                "(task_id, account_id, idem_key, type, status, progress, "
                " error_code, model_meta, is_eval_sample, created_at, finished_at) "
                "values (:task_id, :account_id, null, 'OCR', :status, 0, "
                " null, null, 0, :created_at, :finished_at)"
            ),
            {
                "task_id": task_id,
                "account_id": account_id,
                "status": status,
                "created_at": at,
                "finished_at": FINISHED_AT_TEXT if terminal else None,
            },
        )
    return task_id


def _openapi_task_result() -> dict[str, Any]:
    """**现读** `docs/openapi.yaml` 的 `TaskResult`（期望值 MUST NOT 抄成常量）。"""
    schema: dict[str, Any] = _openapi_schema("TaskResult")
    return schema


def _openapi_schema(name: str) -> dict[str, Any]:
    """**现读** `docs/openapi.yaml` 里某个 `components.schemas` 条目的全文。

    Task 7 起本文件要不止一处比对契约形状（`OcrResult` / `OcrField` / `MatchResult`），
    故把"读文档"收成一个入口：契约改一处、本文件的每一处判据同时跟着动。
    **解析结果按次现读、不缓存**——缓存会让"改了文档但进程没重启"这类场景读出旧契约，
    而本文件的判据恰恰是用来钉"契约与实现是否一致"的。
    """
    spec = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    schema: dict[str, Any] = spec["components"]["schemas"][name]
    return schema


def test_processing_task_polls_with_empty_result(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """第 18 条：`PROCESSING` 任务轮询 → `200` + `result` / `errorCode` / `finishedAt` 全空。

    `openapi.yaml` 的 `TaskResult.result` 逐字「PROCESSING 时为空，FAILED 时为空」；
    `progress` 此时是 `0`（提交时写的就是 0），`createdAt` 是受理时刻的 UTC ISO 8601。

    ## 判别力（修复轮 I-1）：**同月结果行是刻意写进去的**

    修复前这条用例喂的任务**没有**结果行，于是判据分不清两件事：
    (a) 实现**按状态**判空（正确）；(b) 实现根本不看状态、只是"查不到行所以恰好是 `None`"。
    把 `query.py` 的状态闸门变异掉之后，判据**照样绿**（评审者实测
    `PROBE existing_processing_test_green_under_mutant=True`）。

    故这里与 `FAILED` 那一档（`_assert_failed_task_reports_error_code`）用**同一手法**：
    往同月结果表里写一行**合法**结果，判据才只在"真的按状态判空"时才绿。
    变异自证见 `test_the_processing_state_gate_discriminates`。
    """
    task_id = _submit(api_client)
    # 刻意留一行结果：`PROCESSING` 时 MUST NOT 把它返回（"结果页还没到"≠"可以给结论"）。
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table="ocr_result_202607",
        sample=JULY_RESULT,
    )

    response = _get(api_client, task_id)

    assert response.status_code == 200, f"轮询失败：{response.text[:200]}"
    assert response.json()["code"] == 0
    data = response.json()["data"]
    assert data["taskId"] == task_id
    assert data["type"] == "OCR"
    assert data["status"] == "PROCESSING"
    assert data["progress"] == 0
    _assert_processing_result_is_empty(data)
    assert data["errorCode"] is None
    assert data["finishedAt"] is None
    assert data["createdAt"] == "2026-07-15T10:30:00Z", (
        f"createdAt 应是注入时刻的 UTC ISO 8601：收到 {data['createdAt']!r}"
    )


@pytest.fixture
def succeeded_ocr_july_task(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> str:
    """造一个「`SUCCEEDED` 的 OCR 任务 + 同月（7 月）的 `ocr_result` 行」，返回任务号。

    三条用例共用（成功态的形状 / 跨账号不泄露 / 映射的判别力自证）：本夹具让它们**同源**
    ——否则自证里的"同一份判据"就变成了一句空话（各造各的数据，判据红了也说明不了什么）。

    任务经**真接口**受理（故 `taskId` / `created_at` / 分片都不由用例猜），
    结果行用**裸 SQL** 写进 `ocr_result_202607`（理由见上方条块注释）。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table="ocr_result_202607",
        sample=JULY_RESULT,
    )
    return task_id


def _read_succeeded_result(api_client: TestClient, task_id: str) -> dict[str, Any]:
    """读某个成功任务的 `data.result`（判据本体与自证都**只经真接口**取这一份）。"""
    response = _get(api_client, task_id)
    assert response.status_code == 200, f"轮询失败：{response.text[:300]}"
    body = response.json()
    assert body["code"] == 0, f"信封码应为 0：{body}"
    result: dict[str, Any] = body["data"]["result"]
    return result


def _assert_result_matches_persisted_row(
    result: dict[str, Any], *, expected: dict[str, Any]
) -> None:
    """**`result` 必须是那一行的契约形状**（判据本体，抽出来是为了让自证喂同一份）。

    逐条对应 `openapi.yaml` 的 `OcrResult` / `OcrField` / `MatchResult`：

    - `fields[].fieldName` / `value` / `confidence` 三件套**逐字**都在（`confidence` 不可空）；
    - `matchResult.validity` / `categoryMatch` / `summary`（+ 可选 `suggestions`）；
    - `needsManualReview` 是 **boolean**（库里是 `tinyint(1)` 的 `0/1`，
      转换只允许有一处实现——本判据因此**只认 `bool`**：`isinstance(True, int)` 为真，
      故顺序上先断类型再比值）。

    最后一层是**形状恰好相等**：多一个字段说明实现把库里的列名（或别的内部字段）漏了出去，
    少一个字段说明契约的 required 没满足。这一条**现读** `openapi.yaml` 的 `OcrResult`
    properties，不抄常量。
    """
    assert result == expected, (
        f"`result` 与那一行（+ 契约形状）不符：\n收到 {result}\n期望 {expected}"
    )
    for field in result["fields"]:
        assert set(field) == set(_openapi_schema("OcrField")["properties"]), (
            f"`fields[]` 的键集合与 openapi 的 OcrField 不一致：{sorted(field)}"
        )
    assert isinstance(result["needsManualReview"], bool), (
        f"`needsManualReview` 必须是 boolean（openapi 的 OcrResult），"
        f"收到 {type(result['needsManualReview']).__name__}"
    )
    assert isinstance(result["matchResult"]["categoryMatch"], bool), (
        f"`categoryMatch` 必须是 boolean（openapi 的 MatchResult），"
        f"收到 {type(result['matchResult']['categoryMatch']).__name__}"
    )
    assert set(result["matchResult"]) <= set(_openapi_schema("MatchResult")["properties"]), (
        f"`matchResult` 出现契约外字段：{sorted(set(result['matchResult']))}"
    )
    assert set(_openapi_schema("OcrResult")["required"]) <= set(result), (
        f"`result` 缺 openapi 声明的必填字段："
        f"{sorted(set(_openapi_schema('OcrResult')['required']) - set(result))}"
    )


def test_succeeded_ocr_task_returns_the_full_ocr_result_shape(
    api_client: TestClient, succeeded_ocr_july_task: str
) -> None:
    """第 19 条（Task 7 改写）：`SUCCEEDED` 的 OCR 任务 → `result` 是**完整的 `OcrResult`**。

    `openapi.yaml` 的 `TaskResult.result` 逐字「`PROCESSING` 时为空，`FAILED` 时为空」——
    反过来说 `SUCCEEDED` 时**必须**有结果；`OcrResult.required: [fields, matchResult]`。

    ## 这条用例此前断言的恰好相反（改写理由）

    改写前它断言 `result is None`，并附一句"`OcrResult` 的装配属 Task 5.6（本任务只做骨架）"
    ——那是 Task 4.5 的边界登记，在 5.6 落地后**必须**变成"结果真的按 `type` 渲染出来"。
    留着旧断言会让本任务的核心交付**没有任何判据**（接口永远回 `None` 也全绿）。

    ## 判别力（为什么"结构对"还不够）

    `fields` / `matchResult` / `needsManualReview` 三处的取值**逐字**来自写库的那一组样本，
    且 `categoryMatch=false` 与 `needsManualReview=true` 是**两个相反方向的布尔**
    （`0` 与 `1`）：把 `tinyint(1)` 原样透出、或把转换写反，都会在这里红。
    形状层还**现读** `openapi.yaml` 比对键集合（见 `_assert_result_matches_persisted_row`）。

    ## `errorCode` 这一条在本用例里**没有判别力**（修复轮 M-1 登记，**不是**缺陷已解决）

    本用例的任务经 `_submit` 受理，`error_code` 列**本来就是 NULL**，
    故下面那句 `assert data["errorCode"] is None` 在**夹具上恒真**
    （评审者实测：库列写成 `'4003'` 时响应照抄 `errorCode='4003'`）。
    真正的判据在 `_assert_error_code_follows_the_contract`（判据本体）与
    `test_error_code_is_null_for_a_succeeded_task_with_a_stale_column_via_http`（走真路由），
    它们种一行 `SUCCEEDED` + **陈旧** `error_code='4003'` 再断言 `errorCode is None`；
    这两条在污染列上才绿，故那句断言留在这里只是"夹具恰好干净"的记录，不是判别力。
    """
    data = _get(api_client, succeeded_ocr_july_task).json()["data"]

    assert data["status"] == "SUCCEEDED"
    assert data["progress"] == 100
    assert data["finishedAt"] == FINISHED_AT_ISO
    assert data["errorCode"] is None, (
        "SUCCEEDED 不得带 errorCode（`openapi.yaml` 的 `TaskResult` 逐字「FAILED 时的业务码」）"
    )

    _assert_result_matches_persisted_row(
        _read_succeeded_result(api_client, succeeded_ocr_july_task),
        expected=EXPECTED_JULY_OCR_RESULT,
    )


def test_a_succeeded_task_without_a_result_row_returns_a_null_result(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """`SUCCEEDED` 但**没有** `ocr_result` 行 → `result is None`（而不是 `5000`）。

    这条守的是"读结果"这一步的失败形态：`OcrRepo.get_by_id` 对不存在的行返回 `None`
    （`repository/base.py` 的 `_select_one`：不存在是正常结果），而 `result` 在
    `TaskResult.required` **之外**（`openapi.yaml` 的 `required` 列表里没有它）。故实现 MUST NOT 把
    "结果页还没落库"报成 5xx——那会让前端把可重试的轮询读成服务故障。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )

    response = _get(api_client, task_id)

    assert response.status_code == 200, f"缺少结果行不该是 5xx：{response.text[:300]}"
    assert response.json()["data"]["result"] is None


def _assert_error_code_follows_the_contract(
    data: dict[str, Any], *, expected_ok: str | None = None
) -> None:
    """**M-1 的判据本体**：`errorCode` **只在 `FAILED` 有值**，其余状态 MUST 是 `None`。

    抽成函数是为了让三条用例喂同一份判据（两个非 `FAILED` 档 + `FAILED` 档走
    `_assert_failed_task_reports_error_code`）：`SUCCEEDED` + 陈旧列（service 层与 HTTP 层各一次）
    与 `FAILED` 的正向对照。

    ## ⚠ 修复轮 2（Task 8 折进）更正的**恒真假绿**（Task 7 复审 Minor1）

    上一版的签名是 `(data, *, status: str)`，正文第一行是

    ```
    expected = data["errorCode"] if status == "FAILED" else None
    assert data["errorCode"] == expected
    ```

    ——`FAILED` 那一档的 `expected` **就是从 `data` 里现取的**，于是
    `{'errorCode': 'THIS_IS_WRONG'}, status='FAILED'` 也能过（评审者探针实测）。
    四个既有调用点又全是 `SUCCEEDED` ⇒ 那条分支**从来没被真话喂过**：
    自证自称"反向对照"却从未用 `FAILED` 调过这条判据本体。

    更正后的形态把"期望值"从**形参**给出（`expected_ok`），判据不再从被测数据里取期望：
    `FAILED` 档传库里的码，非 `FAILED` 档不传（期望即 `None`）。
    反向对照因此可以**真的**把 `FAILED` 响应喂进来 —— 见
    `test_error_code_is_only_for_failed_tasks_discriminates` 的第 ④ 段。

    ## 两个方向都在这一个函数里

    - **非 `FAILED` 且不传 `expected_ok`** ⇒ 要求 `errorCode is None`（M-1 的主判据）；
    - **传了 `expected_ok`**（只该在 `FAILED` 上用）⇒ 要求 `errorCode` 恰好等于它，
      且**必须是 `str`**（`openapi.yaml` 的 `TaskResult.errorCode`；`er.md` §6.1 L294 的列是
      `varchar(16)`）——把数字渲染成 `4003` 是契约违规。

    契约依据：`openapi.yaml` 的 `TaskResult.errorCode` 逐字「**FAILED 时**的业务码」。
    """
    if expected_ok is None:
        assert data["errorCode"] is None, (
            f"非 FAILED 回执透出了 `errorCode={data['errorCode']!r}`——契约只把它挂在"
            f"`FAILED` 上（`openapi.yaml` 的 `TaskResult.errorCode` 逐字「FAILED 时的业务码」）；"
            f"库列在重排/成功之后**刻意不清**（`task_lease_store.requeue` 的 docstring），"
            f"故「透出库列」与「按状态收口」在脏行上必然分得出来"
        )
        return
    # **N-1 的处置（Task 9 收口）：保留在原位，如实登记**。
    # 它排在 `data["errorCode"] == expected_ok` **之后**，而 `expected_ok` 的注解是
    # `str | None` ⇒ 相等成立时 `isinstance(..., str)` 必然为真（**恒真**，无判别力）。
    # 试过一次把它提到相等断言**之前**（让红因落在"类型不符"上）：那会使既有的限定范围自证
    # `test_error_code_is_only_for_failed_tasks_discriminates` 的 `:901`
    # （期望红在"与库里的列值不符"那一条上）改红在类型那一条上 ⇒ 属于**改既有判据**，
    # 收益只是诊断文案。故本轮不改，登记在 5.8 的 Minor 分诊表里（理由即本段）。
    assert data["errorCode"] == expected_ok, (
        f"`errorCode` 与库里的列值不符（收到 {data['errorCode']!r}，期望 {expected_ok!r}）——"
        f"FAILED 档必须把业务码如实透出（`openapi.yaml` 的 `TaskResult.errorCode`）"
    )
    assert isinstance(data["errorCode"], str), (
        f"`errorCode` 必须是字符串（`openapi.yaml` 的 `TaskResult.errorCode`），"
        f"该档收到 {expected_ok!r} 的 {type(data['errorCode']).__name__}"
    )


def _succeeded_task_with_a_stale_error_code(
    api_client: TestClient, sandbox_engine: Engine
) -> str:
    """种一行 `SUCCEEDED` + **陈旧** `error_code='4003'`（重试成功后库里的真实形态）。

    这正是 `requeue` 不动 `error_code` 之后的遗留：行已经不是失败的，
    但列里还留着上一次失败的码。**MUST NOT** 清理库列来"修"这条用例——
    不清该列是工单 §2.6 的定档口径（运维靠它认出"失败过一次、正在重试"），
    要收口的是**回执**（`_to_result`），不是数据。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine,
        task_id,
        status="SUCCEEDED",
        progress=100,
        error_code="4003",
        finished_at=FINISHED_AT_TEXT,
    )
    return task_id


def test_error_code_is_only_for_failed_tasks(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**M-1 判据（service 层）**：`SUCCEEDED` + 陈旧 `error_code='4003'`
    ⇒ 回执里 `errorCode is None`。

    为什么还要有一条 service 层的：HTTP 那条（
    `test_error_code_is_null_for_a_succeeded_task_with_a_stale_column_via_http`）
    证明的是**整条响应路径**；这一条直接对 `_to_result` 的产物断言，
    于是"状态闸门被去掉"时两条**各自**都会红（红在哪一层是确定的）。

    前提自证：`load_task_result` 对 `SUCCEEDED` 是"尝试读取"，本行没有结果行 ⇒ `None`；
    故本用例的失败**不可能**由"结果读取"引起。
    """
    task_id = _succeeded_task_with_a_stale_error_code(api_client, sandbox_engine)

    loaded = _load_in_session(
        api_client.app.state.engine_factory, task_id=task_id, account_id=ACCOUNT_ID, now=JULY
    )
    assert isinstance(loaded, LoadedTask)

    data = _to_result(loaded).model_dump()
    assert data["status"] == "SUCCEEDED"
    _assert_error_code_follows_the_contract(data)


def test_error_code_is_null_for_a_succeeded_task_with_a_stale_column_via_http(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**M-1 判据（HTTP 层）**：同一条脏行走**真路由** ⇒ `errorCode is None`。

    评审者的探针（`PROBE succeeded_stale_error_code errorCode='4003'`）走的正是这条路径：
    修复前响应把库列原样透出，而既有那句 `assert data["errorCode"] is None`
    在夹具上恒真（夹具的列本来就是 NULL），于是**没有任何判据**拦得住。
    """
    task_id = _succeeded_task_with_a_stale_error_code(api_client, sandbox_engine)

    response = _get(api_client, task_id)

    assert response.status_code == 200, f"轮询失败：{response.text[:300]}"
    data = response.json()["data"]
    assert data["status"] == "SUCCEEDED"
    assert "4003" not in response.text, (
        f"陈旧 error_code 被透出到了响应体里：{response.text[:300]}"
    )
    _assert_error_code_follows_the_contract(data)


def test_error_code_is_only_for_failed_tasks_discriminates(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**M-1 的判别力自证**：去掉 `_to_result` 的状态闸门 ⇒ 上面两条判据**必红**。

    ## 变异（内存变异，文件从不被写）

    把 `errorCode=` 那处三元表达式换回**无条件透出库列**（修复前的实现）：

    ```
    -        errorCode=(loaded.snapshot.error_code if loaded.snapshot.status == FAILED else None),
    +        errorCode=loaded.snapshot.error_code,
    ```

    ## 三段（缺一段这条自证就又变成"自证自己"）

    ① **变异真的生效**：变异体的 `_to_result` 在 `SUCCEEDED` 上给出 `'4003'`
       ——这是**独立断言**，不是"红了就算数"；
    ② **阳性对照**：真 `_to_result` 对同一份快照给出 `None`，判据本体**不抛**；
    ③ **同一份判据判红**：变异体的输出喂给 `_assert_error_code_follows_the_contract`
       ⇒ 必抛，且红在"非 FAILED 回执透出了 errorCode"那一条上；
    ④ **反向对照（修复轮 2 起是"真的用 FAILED 调一次"）**：造一个**真** `FAILED` 任务
       （库列 `4003`），把它**经真路由**取回的响应喂给**同一份判据本体**
       （`expected_ok="4003"` —— 期望值由用例给出，不再从被测数据里现取）⇒ **不抛**。

    ## ④ 为什么要"真的调一次"（上一版的恒真假绿，修复轮 2 Minor1）

    上一版自证的 ④ 是把 `FAILED` 快照喂给**变异体**、再断言 `errorCode == '4003'`：
    那既没喂判据本体，也没有独立的期望值；而判据本体在当时那个签名下对 `FAILED`
    是**恒真**的（`expected = data["errorCode"] if status == "FAILED" else None` ——
    期望值从被测数据里现取，实测 `{'errorCode': 'THIS_IS_WRONG'}, status='FAILED'` 也能过）。
    修复轮 2 把它改成"真数据 + 判据本体 + 形参给出的期望值"，三段因此都落在
    **同一份真判据**上（本组已抓出多次"自证断言对象是测试自己写的代码"）。
    """
    task_id = _succeeded_task_with_a_stale_error_code(api_client, sandbox_engine)

    with Session(sandbox_engine_of(api_client)) as session:
        snapshot = load_owned_task(session, task_id=task_id, account_id=ACCOUNT_ID, now=JULY)

    # ② 阳性对照：真实现在 SUCCEEDED 上给出 None（判据本体 MUST NOT 抛）。
    production = _to_result(LoadedTask(snapshot=snapshot, result=None)).model_dump()
    _assert_error_code_follows_the_contract(production)

    # 变异：去掉状态闸门（回到修复前那行）。
    mutant = _mutated_tasks_module(
        _ERROR_CODE_ANCHOR, _ERROR_CODE_REPLACEMENT, name="dsh_task7_errorcode"
    )
    mutant_data = mutant._to_result(
        mutant.LoadedTask(snapshot=snapshot, result=None)
    ).model_dump()

    # ① 变异真的生效：变异体把陈旧的 '4003' 原样透出。
    assert mutant_data["errorCode"] == "4003", (
        f"变异没有生效：变异体的 errorCode 是 {mutant_data['errorCode']!r}，"
        f"本自证的前提不成立（库里那一列是陈旧的 '4003'）"
    )

    # ③ 同一份判据 ⇒ 必抛，且红在"非 FAILED 回执透出了 errorCode"那一条上。
    with pytest.raises(AssertionError, match="契约只把它挂在"):
        _assert_error_code_follows_the_contract(mutant_data)

    # ④ 反向对照：**真** FAILED 任务的响应喂给同一份判据本体 ⇒ 不抛。
    failed_task = _submit(api_client)
    _set_task_columns(
        sandbox_engine,
        failed_task,
        status="FAILED",
        error_code="4003",
        finished_at=FINISHED_AT_TEXT,
    )
    failed_data = _get(api_client, failed_task).json()["data"]
    assert failed_data["status"] == "FAILED", (
        f"反向对照的前置不成立：手工置的 FAILED 任务回执是 {failed_data['status']!r}"
    )
    assert failed_data["errorCode"] == "4003", (
        f"反向对照的前置不成立：库列里的 '4003' 没有经真路由透出"
        f"（收到 {failed_data['errorCode']!r}）"
    )
    _assert_error_code_follows_the_contract(failed_data, expected_ok="4003")

    # ④ 的另一半：把**非 FAILED** 的数据配上 FAILED 的期望值 ⇒ 判据本体必红
    # （证明 `expected_ok` 那一支真的有刻度，不是"传了就一律过"）。
    with pytest.raises(AssertionError, match="与库里的列值不符"):
        _assert_error_code_follows_the_contract(production, expected_ok="4003")


def _assert_failed_task_reports_error_code(
    api_client: TestClient, sandbox_engine: Engine, *, error_code: str
) -> None:
    """**判据本体（参数化用）**：造一个 `FAILED` + `error_code=<入参>` 的任务并断言三件事。

    判据本体与"喂哪一档"分开：两档跑的是**逐字同一份断言**
    （若只把断言抄两遍，抄件与真判据各自演化，第二条就与第一条无关了）。

    **修复轮 2（Task 8 折进）**：这里的 `errorCode` 断言改走
    `_assert_error_code_follows_the_contract`
    ——于是"非 `FAILED` 无码 / `FAILED` 有码"这条契约**只有一份实现**，而 `FAILED` 档
    也**真的**喂进了那份判据本体（上一版对 `FAILED` 恒真，见该函数 docstring）。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine,
        task_id,
        status="FAILED",
        error_code=error_code,
        finished_at=FINISHED_AT_TEXT,
    )
    # 刻意留一行结果：失败任务 MUST NOT 把它返回（"有结论"≠"任务成功"）。
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table="ocr_result_202607",
        sample=JULY_RESULT,
    )

    data = _get(api_client, task_id).json()["data"]

    assert data["status"] == "FAILED"
    # `FAILED` 那一档走**同一份判据本体**（修复轮 2 起：把库里的码作为**形参**传进去，
    # 期望值不再从被测数据里现取——上一版那样写对 FAILED 是恒真的，见判据本体的 docstring）。
    _assert_error_code_follows_the_contract(data, expected_ok=error_code)
    assert data["finishedAt"] == FINISHED_AT_ISO
    assert data["result"] is None, "FAILED 时 result 为空（`openapi.yaml` 的 `TaskResult.result`）"


@pytest.mark.parametrize("error_code", ["4003", "5002"])
def test_failed_task_reports_error_code_as_a_string(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock, error_code: str
) -> None:
    """第 20 条（**参数化**）：手工置为 `FAILED` → `errorCode` 是**字符串**，`result` 为空。

    ## 为什么两档都要跑（`4003` 与 `5002`）

    `openapi.yaml` 的 `TaskResult.errorCode` 逐字 `type: string`（`example: "4003"`），而它上游的
    `er.md` §6.1 L294 是 `varchar(16)`；验收句点名的那两个码正是
    **`4003`（通道失败已转人工）** 与 **`5002`（依赖超时）**。
    两档同时覆盖是为了挡住一种"看起来对"的实现：把 `errorCode` 按**数字**渲染
    （`int(row.error_code)`）——只测一档时，若那一档恰好被某种格式化路径"兜"对了，
    判据仍会绿；两档都在 ⇒ 判据读的是**列值本身**的形状，而不是某一个具体码。

    `result` 仍为 `None`（`openapi.yaml` 的 `TaskResult.result` 逐字「`FAILED` 时为空」）：
    即使库里恰好留了一行结果，失败任务也 MUST NOT 把它返回——"有结论"与"任务成功"是两件事。
    """
    _assert_failed_task_reports_error_code(api_client, sandbox_engine, error_code=error_code)


def test_manual_review_carries_no_error_code_but_has_finished_at(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**M-1 的第三档（修复轮 2 / Task 8 折进，Task 7 复审 §Minor3）**：`MANUAL_REVIEW` 的
    `errorCode is None`，而 `finishedAt` **有值**。

    ## 为什么这一档此前没有专属判据（以及为什么现在补上）

    M-1 的收口比 `finishedAt` 的 `is_terminal` **更窄**：只有 `FAILED` 带 `errorCode`，
    `MANUAL_REVIEW` 按契约也不带（`openapi.yaml` 的 `TaskResult.errorCode` 逐字「FAILED
    时的业务码」），而 `TaskResult.finishedAt` 是「SUCCEEDED/FAILED/**MANUAL_REVIEW** 时」）。
    上一轮报告把它登记成"改了行为但没有直接判据"——`MANUAL_REVIEW` 在 M1 **无触发者**
    （`tests/structural/test_no_manual_review_writes.py` 机械守着"没有代码写这个状态"），
    故当时没有现成的造法。

    现在用**现成的裸 SQL 助手**（`_set_task_columns`，与 FAILED/SUCCEEDED 两档同一手法）
    把这一档真切出来——成本极低，而它钉住的是**两条不同宽窄的闸门**：
    若哪次改动把 `errorCode` 的闸门写成 `is_terminal(...)`（"终态就带码"），
    本用例当场红，而 FAILED/SUCCEEDED 两档**都看不出来**。

    ## 契约原文

    - `errorCode`：`openapi.yaml` 的 `TaskResult.errorCode`「FAILED 时」
      ⇒ `MANUAL_REVIEW` 上 MUST 为 `None`；
    - `finishedAt`：`openapi.yaml` 的 `TaskResult.finishedAt`「SUCCEEDED/FAILED/MANUAL_REVIEW 时」
      ⇒ 该档 MUST 有值（与 `errorCode` **相反**）。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine,
        task_id,
        status="MANUAL_REVIEW",
        progress=100,
        error_code="4003",
        finished_at=FINISHED_AT_TEXT,
    )

    data = _get(api_client, task_id).json()["data"]

    assert data["status"] == "MANUAL_REVIEW", (
        f"手工置的 MANUAL_REVIEW 任务回执是 {data['status']!r}"
    )
    # `errorCode`：与 FAILED/SUCCEEDED 两档**同一份判据本体**（库里明明有 '4003'）。
    _assert_error_code_follows_the_contract(data)
    # `finishedAt`：这一档**必须**有值（`is_terminal` 的闸门比 `errorCode` 宽）。
    assert data["finishedAt"] == FINISHED_AT_ISO, (
        f"`MANUAL_REVIEW` 时 `finishedAt` MUST 有值（`openapi.yaml` 的 `TaskResult.finishedAt` 逐字"
        f"「SUCCEEDED/FAILED/MANUAL_REVIEW 时」），实际 {data['finishedAt']!r}——"
        f"它与 `errorCode` 的闸门**宽窄不同**，把两者写成同一个判据就会在这里红"
    )
    # `result`：本档不是 `FAILED`，库里也没有结果行 ⇒ 契约允许 `null`（`result` 非必填）。
    assert data["result"] is None


def test_unknown_task_id_is_404_with_code_3006(
    api_client: TestClient, clock: _Clock
) -> None:
    """第 21 条：不存在的 `taskId` → `404` + `3006`（`openapi.yaml` 的 `'404'` 档）。

    任务号用 `new_id("task", at=...)` 现造：形态合法（前缀 + 月份 + 32 位）但库里必然没有，
    故「404」不是靠畸形输入换来的。
    """
    absent = new_id("task", at=datetime(2026, 7, 15, 10, 30, tzinfo=UTC))

    response = _get(api_client, absent)

    assert response.status_code == 404, f"不存在的任务号应回 404：{response.text[:200]}"
    body = response.json()
    assert body["code"] == 3006
    assert body["data"] is None


def test_cross_account_poll_is_403_and_leaks_nothing(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """第 22 条：跨账号 → `403` + `2002`，且响应体**不含**任何任务内容。

    `spec.md:32-35` 逐字：「返回 `2002` **且不泄露该任务的任何结果内容**」，
    按最严解读处理：连 `status` / `progress` 都不给——能拿到状态就能推断出
    「这个 taskId 真实存在」，而持有人未必有权知道这件事。

    ## Task 4.9 §2.3：判据从"字段名不出现"补严到**取值也不出现**

    第一版只断言两件事：`data is None`、以及八个**字段名**的字符串不在响应体里。
    它挡不住一个"码对但把结果塞进 `data`"的实现——那类响应里字段名照样可能一个都不出现
    （键名换成 `payload` / `detail` 之类），而**业务取值**已经泄露了。
    故现在把判据收到 `_assert_denial_leaks_nothing`：字段集合**恰好**是信封那五个、
    `data` 为 `null`、且**该任务的真实取值一个都不出现**。

    为了让"取值不出现"这条有判别力，先用裸 SQL 把这行改成**有辨识度的终态**
    （`FAILED` / `4003` / `progress=100`）：默认的 `PROCESSING` / `0` 太常见，
    "响应里没有 PROCESSING"这种断言可能因为别的原因成立。
    """
    task_id = _submit(api_client)  # 属于 ACCOUNT_ID
    _set_task_columns(
        sandbox_engine,
        task_id,
        status="FAILED",
        error_code="4003",
        progress=100,
        finished_at=FINISHED_AT_TEXT,
    )

    response = _get(api_client, task_id, user=OTHER_ACCOUNT_ID)

    _assert_denial_leaks_nothing(
        response,
        forbidden_values=(task_id, ACCOUNT_ID, "FAILED", "4003", FINISHED_AT_ISO),
    )


def test_cross_account_poll_does_not_leak_the_ocr_result(
    api_client: TestClient, succeeded_ocr_july_task: str
) -> None:
    """第 22 条的 Task 7 延伸：**跨账号时连 `result` 都不返回**（字段名与取值都不出现）。

    `spec.md:32-35` 逐字「返回 `2002` **且不泄露该任务的任何结果内容**」；本组口径
    按最严解读再收一层（工单 Step 3 逐字）：「`query.py` 的越权判定 MUST NOT 因为多读
    一张表而泄露内容——跨账号时**连 `fields` 都不返回**」。

    ## 为什么这条必须单独存在（判别力在哪）

    Task 7 让轮询**多读一张表**，于是多出一个新的泄露面：只要实现的顺序写反
    （先读 `ocr_result`、再判归属，或者把结果塞进异常上下文/日志），
    响应里就会出现 `fields` / `summary` 这些**只有持有人该看到**的内容。
    既有那条越权用例喂的是 `FAILED` 任务，**没有结果行**——它对这条路径完全无感。

    ## 断言两层

    1. 判据本体 `_assert_denial_leaks_nothing`（与第 22 条**同一份函数**）：
       `403` + `2002` + 字段集合恰好是信封 + `data is null` + 业务取值一个都不出现；
    2. **本任务结果行的特征取值**（`JULY_RESULT` 的 `summary` 与字段值）也 MUST NOT 出现
       ——判据里的 `forbidden_values` 是调用方给的，这一层是 Task 7 新加的泄露面。

    自证见 `test_ownership_guard_discriminates`（内存变异，把归属判定改成恒放行）。
    """
    response = _get(api_client, succeeded_ocr_july_task, user=OTHER_ACCOUNT_ID)

    _assert_denial_leaks_nothing(
        response,
        forbidden_values=(
            succeeded_ocr_july_task,
            ACCOUNT_ID,
            JULY_RESULT["summary"],
            JULY_RESULT["fields"][0]["value"],
            "VALID",
        ),
    )
    assert "fields" not in response.text, (
        f"越权响应里出现了 `fields` 这个键名：跨账号时连字段形状都不该给出"
        f"（spec.md:35 按最严解读）：{response.text[:200]}"
    )


def _july_result_task(engine: Engine, *, sample: dict[str, Any] | None = None) -> str:
    """现造一个 7 月的 `SUCCEEDED` 任务（裸 SQL），可选再写一行结果；返回 `task_id`。

    **为什么不用两次 `_submit`**：提交接口带**幂等**（同一账号 + 同一 `imageKey` +
    同一业务键 ⇒ 同一 `taskId`，`er.md` 的受理口径），故同一用例里连提两次拿到的是**同一个**
    任务号——真探针实测：`first == second`，第二行的结果插入随即撞
    `UNIQUE constraint failed: ocr_result_202607.task_id`。
    自证需要两个**不同**的任务（一个违约行、一个合法行），裸 SQL 现造是这里最直接的办法
    （也让"哪一行在哪张表里"由用例自己写死）。
    """
    task_id = _insert_task_row(
        engine, account_id=ACCOUNT_ID, at=JULY, status="SUCCEEDED", physical_table="ai_task_202607"
    )
    if sample is not None:
        _insert_result_row(
            engine, task_id=task_id, physical_table="ocr_result_202607", sample=sample
        )
    return task_id


def test_cross_account_with_a_broken_result_row_is_still_403(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**修复轮 I-2 的常驻判据**：跨账号 + 目标任务的**违约**结果行 ⇒ `403` / `2002`，
    MUST NOT 是 `500` / `5000`。

    ## 这条钉的是"**先判归属、再读结果**"这个**顺序**（不是判定本身）

    `api/tasks.py::_load_in_session` 的顺序是硬要求，但此前**没有任何判据**能看见它：
    评审者按忠实形态把读取顺序反转后，跨账号 + 违约结果行由冻结态的 `403/2002`
    变成 `500/5000`，文案还把「结果行缺 `confidence`」这件事告诉了**非持有人**，
    而变异在位时全量默认段**仍然 1472 全绿**。

    为什么它违反 `spec.md:32-35`：`403` 与 `500` 的差别本身就是一个**状态码预言机**——
    攻击者据此区分「这个 taskId 不是你的」（403）与「该 taskId **真实存在**、且内部数据异常」
    （500）。后者正是"泄露该任务的任何结果内容"的一种（泄露的是"存在 + 数据状态"）。

    ## 为什么必须在**违约**结果行上才看得见（而不是随便换一行）

    合法结果行反转顺序也不报错（读出来而已），`403` 照旧；**只有违约行**才会让
    `load_task_result` 内部的 `_ocr_field_to_contract` 抛 `5000`，
    从而把"结果读取真的发生在归属判定之前"这件事变成可观测的状态码差异。
    故本用例：A 账号提交任务 → 往该 `task_id` 插一行**违约**的 `ocr_result`
    （`BROKEN_RESULT`，缺 `confidence`）→ 用 `OTHER_ACCOUNT_ID` 请求。

    判据用与第 22 条**同一份** `_assert_denial_leaks_nothing`（不重抄断言），
    并额外点名"MUST NOT 是 5000"与两个契约键名——反转后的响应体正是 `5000` 的文案。

    自证见 `test_read_order_discriminates_before_ownership`（内存变异，忠实反转读取顺序）。
    """
    task_id = _july_result_task(sandbox_engine, sample=BROKEN_RESULT)

    probe = _get(api_client, task_id)
    assert probe.status_code == 500 and probe.json()["code"] == 5000, (
        "前提不成立：这一行没有被判为违约，下面那句断言就与读取顺序无关了"
        f"（本人身份请求收到 {probe.status_code} / {probe.json().get('code')}）"
    )

    response = _get(api_client, task_id, user=OTHER_ACCOUNT_ID)

    assert response.status_code != 500 and response.json()["code"] != 5000, (
        f"跨账号请求因为**别人的**违约结果行变成了内部错误（{response.status_code}）："
        f"这是在归属判定之前读了别人的结果（spec.md:32-35）——先判归属、再读结果是硬顺序"
    )
    _assert_denial_leaks_nothing(
        response,
        forbidden_values=(task_id, ACCOUNT_ID, "confidence"),
    )
    for key in ("fields", "matchResult"):
        assert key not in response.text, (
            f"越权响应里出现了 `{key}` 这个契约键名：跨账号时连结果形状都不该给出"
            f"（spec.md:35 按最严解读）：{response.text[:200]}"
        )


def _assert_denial_leaks_nothing(
    response: Response, *, forbidden_values: Sequence[str]
) -> None:
    """**越权拒绝的判据本体（Task 4.9 §2.3）**：码对 + 只含信封 + 无任何业务内容。

    四条，缺一条都会被某一类"看起来对"的实现蒙混过去：

    | 断言 | 挡住的形态 |
    |---|---|
    | `status_code == 403` | 越权被判成 404（与"不存在"混同，`spec.md:32-35` 要的正是区分） |
    | `code == 2002` | 状态码对但业务码写错（前端按业务码分支） |
    | 字段集合**恰好**是信封那五个 | 顺手多带一个 `detail` / `task` / `result` 字段 |
    | `data is None` | **"码对但把结果塞进 data"**——§2.3 点名要防的那一类 |
    | `forbidden_values` 一个都不出现 | 把状态/结论写进 `message` 或别的字段（字段名判据看不见） |

    抽成函数是为了让判别力自证把**同一个场景**喂给同一条判据
    （见 `test_cross_account_leak_guard_discriminates`）。
    """
    assert response.status_code == 403, f"跨账号应回 403：{response.text[:200]}"
    body = response.json()
    assert body["code"] == 2002, f"业务码应为 2002（无权限/越权）：{body}"
    assert set(body) == {"code", "message", "traceId", "timestamp", "data"}, (
        f"失败响应只允许信封的四个必填字段 + data，实际字段：{sorted(body)}——"
        f"多出来的字段就是一条泄露通道"
    )
    assert body["data"] is None, (
        f"越权响应的 data 必须是 null（spec.md:35 不泄露任何结果内容），实际 {body['data']!r}"
    )
    for value in forbidden_values:
        assert value not in response.text, (
            f"越权响应里出现了该任务的业务取值 {value!r}：{response.text}——"
            f"字段名判据看不见这一种泄露（内容可以藏在 message 或别的字段里）"
        )


def test_cross_account_leak_guard_discriminates(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _Clock,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**§2.3 的判别力自证**：「码对但把结果塞进 `data`」的实现**必须**让判据变红。

    ## 变异（**内存变异，文件从不被写**）

    失败响应的 body 由 `core/errors.py::_error_body(code, message)` 唯一构造
    （它返回 `{code, message, data: None, traceId, timestamp}`）。
    把它换成"顺手把上下文带上"的版本——`data` 里塞该任务的行、`message` 里带状态——
    就得到一个**真的经由应用响应路径**产生的"403 + 2002 + 泄露"响应，
    而不是测试自己拼的一个 dict。

    这正是工单点名的那一类实现（"码对但把结果塞进了 `data`"），
    也正好说明为什么只断言状态码是不够的：**它对这种实现完全无感**。

    ## 断言（两半）

    1. 变异**真的生效**：响应仍是 `403` + `2002`（"码对"），且 `data` 非空
       —— 否则"判据红了"可能只是因为变异把状态码也改坏了；
    2. 同一个场景喂给 `_assert_denial_leaks_nothing`：**必须抛**，
       且红在 `data` 那一条上（不是别的偶然原因）。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine,
        task_id,
        status="FAILED",
        error_code="4003",
        progress=100,
        finished_at=FINISHED_AT_TEXT,
    )

    real_error_body = errors_module._error_body

    def leaky_error_body(code: int, message: str) -> dict[str, Any]:
        body = real_error_body(code, message)
        body["data"] = {
            "taskId": task_id,
            "status": "FAILED",
            "errorCode": "4003",
            "result": {"conclusion": "REJECTED"},
        }
        body["message"] = f"任务 {task_id} 属于账号 {ACCOUNT_ID}，无权访问"
        return body

    monkeypatch.setattr("aicore.core.errors._error_body", leaky_error_body)

    response = _get(api_client, task_id, user=OTHER_ACCOUNT_ID)

    # ① 变异生效：**码还是对的**（这就是"码对但泄露"），只是 data 里多了东西。
    assert response.status_code == 403
    assert response.json()["code"] == 2002
    assert response.json()["data"] is not None, "变异没有生效：本自证的前提不成立"

    # ② 同一份判据必须判红，且红在"data 必须是 null"那一条上。
    with pytest.raises(AssertionError, match="data 必须是 null"):
        _assert_denial_leaks_nothing(
            response,
            forbidden_values=(task_id, ACCOUNT_ID, "FAILED", "4003", FINISHED_AT_ISO),
        )


def test_account_id_really_participates_in_the_filter(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """第 23 条：`account_id` 必须**真的**参与过滤——双向对照。

    做法：① 本人先查得到（证明行在）；② 把行的 `account_id` 直接改成别人的；
    ③ 本人再查 → `2002`；④ **对方**查同一个 taskId → `200`。
    第 ④ 步是关键：它排除「其实查不到」这种解释（若过滤没生效或行被改坏，
    ④ 会 404 而不是 200，于是这条用例就不会以"2002 恰好出现"收场）。
    """
    task_id = _submit(api_client)
    assert _get(api_client, task_id).status_code == 200, "前置：本人的任务本人应查得到"

    _set_task_columns(sandbox_engine, task_id, account_id=OTHER_ACCOUNT_ID)

    denied = _get(api_client, task_id)
    assert denied.status_code == 403, f"行已属于别人，本人查询应 403：{denied.text[:200]}"
    assert denied.json()["code"] == 2002

    allowed = _get(api_client, task_id, user=OTHER_ACCOUNT_ID)
    assert allowed.status_code == 200, (
        f"行确实存在且已属于 {OTHER_ACCOUNT_ID}：若这里 404，说明上面的 2002 其实是「查不到」"
        f"（{allowed.text[:200]}）"
    )
    assert allowed.json()["data"]["taskId"] == task_id


# ---------------------------------------------------------------------------
# 输出白名单判据（Task 1 / v1.4：`input_json` MUST NOT 进对外快照）
#
# 判据**抽成一个函数**，是为了让判别力自证把**同一份**判据喂给变异体
# （`test_snapshot_whitelist_guard_discriminates`）——自证里**重抄**一遍断言是假绿的经典形态：
# 抄件与真判据各自演化，于是"自证绿"与"真判据有没有判别力"是两件无关的事。
# 本项目的既有判例：`tests/api/test_deps.py:160`「判据必须经过被测的那一环」、
# `tests/api/test_confidence_grading.py` 的 `_assert_snapshot_is_frozen`（同一取向）。
# ---------------------------------------------------------------------------

#: 轮询回执快照的**输出白名单**（`er.md` §6.1 v1.4：`input_json` 不在其中）。
#: 逐字写死而不是"从 `TaskSnapshot` 现取"——现取会让"谁顺手加了一列"静默变成新的白名单
#: （那正是 `query.py::snapshot_of` 的 docstring 要防的"谁顺手加了个字段"）。
#:
#: `account_id` 是 **Task 7 加进来的一列**（结果行的分片键要它，见 `query.py` 的
#: `TaskSnapshot` docstring）：它**不是**回执字段——`TaskResult` 的 properties 里没有它
#: （`_openapi_task_result()` 现读比对，见下一条用例），故"进快照"与"进响应"是两件事。
#: 这条判据的作用正是把这个区别钉死：快照多一列必须**显式**改这份清单，
#: 而改的人会被下面"契约层也不放行"那两条断言逼着去看一眼 openapi。
SNAPSHOT_WHITELIST: tuple[str, ...] = (
    "task_id",
    "task_type",
    "status",
    "progress",
    "error_code",
    "created_at",
    "finished_at",
    "account_id",
    # P-42 / P-48：采纳结论只读面（`TaskResult.adopted` / `adoptedAt` 的来源）。
    # 它们进快照是**有意的**：写接口与轮询回执 MUST 同源（`er.md` §6.1 v1.6）。
    "adopted",
    "adopted_at",
)


def _assert_snapshot_whitelist(snapshot_class: type[Any]) -> None:
    """**输出白名单判据本体**：快照类的字段集合必须恰好等于 `SNAPSHOT_WHITELIST`。

    参数收的是**快照类**而不是一行实体，具体的快照类由调用方取（生产取
    `service/task/query.py::TaskSnapshot`，自证取内存编译出的变异模块那一份）——
    这样"判据"与"被测对象从哪来"分开，自证才可能真的打到变异体上。

    两层断言、分开报错：

    1. **字段集合恰好相等**：多一个字段即红（只断言"没有 `input_json`"的话，
       加个别名如 `payload` 也能过）；
    2. **正面点名 `input_json`**：它是本变更新增的那一列，含 `imageKey`（OSS 对象键），
       `er.md` §6.1 v1.4 与全局约束逐字要求「日志与响应 MUST NOT 回显」。
    """
    fields = tuple(field.name for field in dataclasses.fields(snapshot_class))
    assert fields == SNAPSHOT_WHITELIST, (
        f"快照字段集合变了（输出白名单 MUST 逐字可审）：{fields}"
    )
    assert "input_json" not in fields, (
        "input_json 进了对外快照：它含 imageKey（对象键），er.md §6.1 v1.4 与全局约束都要求"
        "「日志与响应 MUST NOT 回显」"
    )


def test_snapshot_whitelist_excludes_the_new_input_payload_column() -> None:
    """**输出白名单**：v1.4 新增的 `input_json` MUST NOT 进对外快照（`TaskResult` 里没有它）。

    ## 这条守的是什么（Task 1 的显式约束，不是顺手加的）

    `er.md` §6.1 v1.4 的 `input_json` 落的是**提交入参**（含 `imageKey`）。
    全局约束（本组计划 §"合规红线"）逐字要求「`imageKey` 是对象键、**不是图像内容**，
    但仍 **MUST NOT 进日志正文**」（`er.md` §6.1 同款：「日志与响应 MUST NOT 回显」）。
    而 `service/task/query.py` 的 `snapshot_of` 是**唯一**决定"哪些列能流向响应"的地方
    （它的 docstring 自称「输出白名单的唯一落点」）。所以这一列一旦被顺手加进快照，
    `imageKey` 就会出现在 `GET /aicore/tasks/{taskId}` 的响应里——**契约里没有它**，
    而且它正是"不该外发"的那类值。

    ## 三层断言（缺一层就会被某类实现蒙混过去）

    1. **快照字段集合恰好是白名单**（`_assert_snapshot_whitelist` 判据本体）；
    2. **`input_json` 不在其中**（同上，正面点名本次新增的那一列）；
    3. **`TaskResult`（api 侧契约模型）里也没有它**：快照白名单与契约形状两层都不放行；
       契约的权威是 `openapi.yaml`，故顺带现读它的 `properties` 集合比对。

    **反假绿**：第 1、3 条断言的对象都**来自被测的那一环**——快照类取真 `TaskSnapshot`、
    契约字段取 `TaskResult.model_fields`，再拿一行**真的带 `input_json`** 的实体过一遍
    `snapshot_of`，证明白名单不是一份"凭空的清单"。
    """
    _assert_snapshot_whitelist(TaskSnapshot)

    # 契约层（现读 openapi.yaml，不抄常量）：TaskResult 的 properties 里没有这一列。
    openapi_properties = set(_openapi_task_result()["properties"])
    assert "input_json" not in openapi_properties, (
        f"openapi 的 TaskResult 里出现了 input_json：{sorted(openapi_properties)}"
    )
    assert "input_json" not in TaskResult.model_fields, (
        f"api 侧的 TaskResult 模型里出现了 input_json：{sorted(TaskResult.model_fields)}"
    )
    # 反假绿：快照的字段名必须**真的**来自一行实体的列——不是一份凭空的清单。
    row = AiTask(
        task_id=new_id("task", at=JULY),
        account_id=ACCOUNT_ID,
        idem_key=None,
        type="OCR",
        status="PROCESSING",
        progress=0,
        created_at=JULY,
        input_json={"imageKey": "cert/oss/2026/07/should-not-be-returned.jpg"},
    )
    snapshot = snapshot_of(row)
    assert not hasattr(snapshot, "input_json"), (
        "快照对象上能读到 input_json：白名单之外的列没有被挡住"
    )
    # 从实体造出来的那一份也必须过同一条判据（"快照类"与"实体造出来的快照"是同一个形状）。
    assert type(snapshot) is TaskSnapshot, f"snapshot_of 返回了别的类型：{type(snapshot)}"
    _assert_snapshot_whitelist(type(snapshot))


#: 变异体模块名（`sys.modules` 里的临时条目，用完即撤；见 `_mutant_query_module`）。
_MUTANT_QUERY_MODULE = "dsh_mutant_task_query"

#: 真 `service/task/query.py` 的路径（Task 7 的各条自证与快照白名单自证都从这里读源码）。
QUERY_PY = PROJECT_ROOT / "src" / "aicore" / "service" / "task" / "query.py"


def _mutation_anchor_and_replacement() -> tuple[str, str]:
    """判别力自证的**变异锚点**：给 `TaskSnapshot` **多加一个字段**。

    ## 锚点为什么选"类定义里的字段"而不是"`snapshot_of` 的构造实参"

    `_assert_snapshot_whitelist` 判的是**快照类的字段集合**（`dataclasses.fields`），
    而字段集合只由类定义决定。第一版锚点插在 `snapshot_of` 的构造实参上
    （`finished_at=task.finished_at,` 之后加一行）——那**打不到判据**
    （实测：变异体的字段集合与生产完全相同，自证的"前提成立"那一步直接失败）。
    这正是"变异必须真的落在判据读的那一处"的实例；如实记在此处以免后人重踩。

    `TaskSnapshot` 是 `slots=True` 的 dataclass，类定义里 `finished_at: datetime | None`
    恰好出现 1 次（`_mutant_query_module` 会自检），变异就是**在它前面插一行**
    `input_json: dict[str, Any] | None` —— 即"谁顺手把新列加进对外快照"这个**真实会犯的错**。
    """
    return (
        "    finished_at: datetime | None\n",
        "    input_json: dict[str, Any] | None\n"
        "    finished_at: datetime | None\n",
    )


def _mutated_query_module(anchor: str, replacement: str, *, name: str) -> Any:
    """把 `service/task/query.py` 在**内存里**改一处（`anchor` → `replacement`），编译出变异模块。

    `anchor` 必须**恰好出现 1 次**（自检）：锚点漂了就必须先修锚点，
    MUST NOT 让它静默变成"什么都没变"（那样自证三段里的第一段就不成立，而人只会看到"红了"）。

    `name` 由调用方给**互不相同**的模块名：三次自证各要一份变异体，共用同一个名字时
    `sys.modules` 里的登记会互相覆盖（先前的模块名已删、后建的又顶上来），
    而"被喂给判据的那一份到底是谁"就变得难以追查。
    """
    source = QUERY_PY.read_text(encoding="utf-8")
    count = source.count(anchor)
    assert count == 1, (
        f"变异锚点在 service/task/query.py 里出现 {count} 次（要求恰好 1 次）：{anchor!r}"
    )
    module = types.ModuleType(name)
    module.__file__ = str(QUERY_PY)
    code = compile(source.replace(anchor, replacement), str(QUERY_PY), "exec")
    sys.modules[name] = module
    try:
        exec(code, module.__dict__)
    finally:
        del sys.modules[name]
    return module


def _mutant_query_module() -> Any:
    """把 `service/task/query.py` 在**内存里**改一处，编译出一个变异模块。

    与 `tests/api/test_ocr_submit.py::_mutant_submit_module` /
    `tests/api/test_confidence_grading.py::_mutant_confidence_module` 同一取向：
    **MUST NOT**「改 `src/` + `finally` 还原」——那条路一旦被打断就把变异体留在工作树里。
    返回**模块**（不是类）：调用方要从它里面取 `TaskSnapshot`，才能保证"被喂给判据的那一份"
    真的是**变异后的产物**。

    `sys.modules` 里临时登记再删除：注解在 `from __future__ import annotations` 下不求值，
    但 `dataclasses` 要能定位模块，登记是它的既有前提（先例同款）。
    """
    anchor, replacement = _mutation_anchor_and_replacement()
    return _mutated_query_module(anchor, replacement, name=_MUTANT_QUERY_MODULE)


# ---------------------------------------------------------------------------
# `api/tasks.py` 的内存变异（修复轮加入）：M-1 的 `errorCode` 状态闸门、I-2 的读取顺序。
#
# 与 `_mutated_query_module` 同一手法，只是换一个源文件与一个模块名：
#   - M-1 的自证**必须**在 api 层做（被收口的就是 `_to_result`）；
#   - I-2 的自证**必须**在路由层做（`_load_in_session` 是那条顺序的唯一书写处），
#     故它还要 `monkeypatch.setattr` 把变异体的 `_load_in_session` 换进 `aicore.api.tasks`
#     ——路由经 `run_in_threadpool(_load_in_session, ...)` 在**模块全局命名空间**里查名字。
# ---------------------------------------------------------------------------

#: 真 `api/tasks.py` 的路径（M-1 与 I-2 的自证从这里读源码）。
TASKS_MODULE_PY = PROJECT_ROOT / "src" / "aicore" / "api" / "tasks.py"


def _mutated_tasks_module(anchor: str, replacement: str, *, name: str) -> Any:
    """把 `api/tasks.py` 在**内存里**改一处（`anchor` → `replacement`），编译出变异模块。

    锚点自检与 `_mutated_query_module` 逐字同一口径：**必须恰好出现 1 次**，
    锚点漂了就以"变异锚点在 api/tasks.py 里出现 N 次"显式失败——
    MUST NOT 静默变成"什么都没变"（那样自证的第一段前提就是假的）。
    """
    source = TASKS_MODULE_PY.read_text(encoding="utf-8")
    count = source.count(anchor)
    assert count == 1, (
        f"变异锚点在 api/tasks.py 里出现 {count} 次（要求恰好 1 次）：{anchor!r}"
    )
    module = types.ModuleType(name)
    module.__file__ = str(TASKS_MODULE_PY)
    code = compile(source.replace(anchor, replacement), str(TASKS_MODULE_PY), "exec")
    sys.modules[name] = module
    try:
        exec(code, module.__dict__)
    finally:
        del sys.modules[name]
    return module


#: 变异锚点（M-1）：`_to_result` 里那个"只在 FAILED 才给 errorCode"的状态闸门。
#: 锚点是那**一行完整的三元表达式**（含缩进）：改前半行会让替换后的代码留下半条语句。
_ERROR_CODE_ANCHOR = (
    "        errorCode=(\n"
    "            loaded.snapshot.error_code if loaded.snapshot.status == FAILED else None\n"
    "        ),\n"
)
#: 替换 = 修复前的实现（**无条件**透出库列）。
_ERROR_CODE_REPLACEMENT = "        errorCode=loaded.snapshot.error_code,\n"


def _reverse_read_order_anchor_and_replacement() -> tuple[str, str]:
    """变异锚点（I-2）：**忠实反转** `_load_in_session` 的读取顺序。

    ## 为什么不是"把两行调换"

    字面调换**不可执行**：`load_task_result(session, snapshot)` 需要 `snapshot`，
    而 `snapshot` 只能由 `load_owned_task` 产出——调换后是
    `UnboundLocalError: cannot access local variable 'snapshot'`（评审者实测）。
    故变异按**忠实语义**实现：先把那个 `task_id` 的行读出来、把结果读出来（**包括它的违约校验**），
    再去判归属。

    ## 为什么"先读"这一步用的是 `TaskSnapshot` 而不是再查一次仓库

    变异模块的代码只能用它**自己命名空间里已有的名字**（实测两次：
    第一版写了 `task_month_of(task_id)`（在 `query.py` 里，`api/tasks.py` 没导入）⇒
    `NameError`；第二版写 `TaskRepo()`（同理，且 `api` 层**禁止**依赖 repository，
    见模块 docstring 第 12-15 行）⇒ 又一个 `NameError`）。
    `TaskSnapshot` 是这个模块**已经导入**的名字，也是"一行 `ai_task` 的读取结果"的类型本身，
    故这里直接按 `task_id` / `account_id` 现拼一个快照，再交给**真**
    `load_task_result` 走一遍结果读取——那个函数逐字来自被变异的模块，不是另写的实现。
    分片月由 `task_id` 里内嵌的 `YYYYMM`（第 6~11 位，`er.md` §5.4 的形态）给出。

    ## 为什么不需要"挑一行脏的"

    合法结果行反转顺序也**不报错**（只是被映射出来），跨账号仍回 `403`——顺序反转因此
    **不可观测**；只有**违约行**会让 `load_task_result` 抛 `5000`，把
    "先读了别人的结果"变成状态码差异（`403` → `500`）。
    故这里对所有任务都走同一条"先读"路径：违约那一档自然红，合法那一档自然绿
    ——**"红在哪一档"完全由数据决定**，不由用例挑。
    """
    anchor = (
        "    with factory.primary_read_session() as session:\n"
        "        snapshot = load_owned_task(session, task_id=task_id,"
        " account_id=account_id, now=now)\n"
        "        result = load_task_result(session, snapshot)\n"
        "        return LoadedTask(snapshot=snapshot, result=result)\n"
    )
    replacement = (
        "    with factory.primary_read_session() as session:\n"
        "        # 「先读别人的结果、再判归属」的忠实形态（读取与它的违约校验都在判定之前）。\n"
        "        probe = TaskSnapshot(\n"
        "            task_id=task_id,\n"
        '            task_type="OCR",\n'
        "            status=SUCCEEDED,\n"
        "            progress=100,\n"
        "            error_code=None,\n"
        "            created_at=datetime.fromisoformat(\n"
        '                f"{task_id[5:9]}-{task_id[9:11]}-01T00:00:00+00:00"\n'
        "            ),\n"
        "            finished_at=None,\n"
        "            account_id=account_id,\n"
        "            adopted=False,\n"
        "            adopted_at=None,\n"
        "        )\n"
        "        load_task_result(session, probe)\n"
        "        snapshot = load_owned_task(session, task_id=task_id,"
        " account_id=account_id, now=now)\n"
        "        result = load_task_result(session, snapshot)\n"
        "        return LoadedTask(snapshot=snapshot, result=result)\n"
    )
    return anchor, replacement


def _mutant_tasks_module_with_reversed_read_order() -> Any:
    """编译出"先读结果、再判归属"的 `api/tasks.py` 变异模块（见 `_reverse_read_order_...`）。"""
    anchor, replacement = _reverse_read_order_anchor_and_replacement()
    return _mutated_tasks_module(anchor, replacement, name="dsh_task7_readorder")


def test_snapshot_whitelist_guard_discriminates() -> None:
    """**判别力自证**：把 `input_json` 加进快照，上面那条判据**必须变红**。

    ## 变异（内存变异，文件从不被写）

    改的是**真源码**：在 `service/task/query.py::snapshot_of` 的构造里插一行
    `input_json=task.input_json,`（"谁顺手把新列加进白名单"这个真实会犯的错），
    编译成变异模块后从里面取 `TaskSnapshot`。判据用的是
    **`_assert_snapshot_whitelist`——与上一条逐字同一份函数**，不是重抄的断言。

    ## 为什么要**阳性对照**（评审点名的形态）

    初版自证是**假绿**：用 `dataclasses.make_dataclass` 凭空造一个多了字段的类，
    再把真判据的断言**抄一遍**喂给它 ⇒ 那句 `assert` 必然抛，于是本用例**永远不会失败**，
    对被测对象零判别力（`tests/api/test_deps.py:160`「判据必须经过被测的那一环」）。

    故这里三段**都必须看**，缺一段就又会变成"自证自己"：

    1. **变异真的生效**：变异体的字段集合比生产多 `input_json`
       （否则"判据红了"可能只是因为变异没打上）；
    2. **阳性对照**：未变异的真 `TaskSnapshot` 喂给同一份判据 **MUST NOT 抛**
       （否则"判据红了"可能只是因为它**一律判红**，那同样是零判别力）；
    3. **同一份判据判红**：变异体喂给同一份判据 ⇒ 必抛，且红在"字段集合变了"那一条上。
    """
    mutant = _mutant_query_module()

    production_fields = tuple(field.name for field in dataclasses.fields(TaskSnapshot))
    mutant_fields = tuple(field.name for field in dataclasses.fields(mutant.TaskSnapshot))

    # ① 变异真的生效。
    assert mutant_fields != production_fields, (
        f"变异没有生效（变异体的字段集合与生产相同：{mutant_fields}）：本自证的前提不成立"
    )
    assert set(mutant_fields) - set(production_fields) == {"input_json"}, (
        f"变异体多出来的字段不是 input_json：{mutant_fields}"
    )

    # ② 阳性对照：未变异的那一份 MUST NOT 被同一条判据判红。
    _assert_snapshot_whitelist(TaskSnapshot)

    # ③ 同一份判据喂给变异体 ⇒ 必须抛，且红在"字段集合变了"那一条上。
    with pytest.raises(AssertionError, match="快照字段集合变了"):
        _assert_snapshot_whitelist(mutant.TaskSnapshot)


def test_response_fields_match_openapi_required_list(
    api_client: TestClient, clock: _Clock
) -> None:
    """第 24 条：出参字段集合**从 `openapi.yaml` 现读**比对（不抄常量）。

    三向比对：① 响应体覆盖 openapi 的 `required`；② 响应体没有契约外字段；
    ③ **模型自身**的必填集合恰好等于 openapi 的 `required`（多一个必填也会与契约不符，
    而只比响应体抓不到这件事——响应体里反正都会带上）。
    """
    schema = _openapi_task_result()
    required = set(schema["required"])
    properties = set(schema["properties"])
    assert required == {"taskId", "type", "status", "createdAt"}, (
        f"openapi 的 required 列表变了（现读结果）：{sorted(required)}"
    )

    task_id = _submit(api_client)
    data = _get(api_client, task_id).json()["data"]

    assert required <= set(data), f"响应体缺 openapi 声明的必填字段：{sorted(required - set(data))}"
    assert set(data) <= properties, f"响应体出现契约外字段：{sorted(set(data) - properties)}"

    model_required = {
        name for name, field in TaskResult.model_fields.items() if field.is_required()
    }
    assert model_required == required, (
        f"模型必填集合 {sorted(model_required)} 与 openapi 的 required {sorted(required)} 不一致"
    )


def test_response_enums_track_openapi_and_the_state_machine() -> None:
    """第 24 条的延伸：`type` / `status` 的取值域与权威来源一致。

    `api/tasks.py` 里的字面量是**被迫重抄**的（mypy 不接受 `Literal[PROCESSING]`），
    故这里用两道比对把抄件钉回权威：

    - `status` ↔ `service/task/state.py` 的四个常量（`ALL_STATUSES`）；
    - `type` ↔ **现读** `openapi.yaml` 的 `TaskType` 枚举。
    """
    schema = TaskResult.model_json_schema()
    defs = schema["$defs"]
    status_enum = set(defs["TaskStatusValue"]["enum"])
    type_enum = set(defs["TaskTypeValue"]["enum"])

    assert status_enum == ALL_STATUSES, (
        f"回执模型的 status 取值域 {sorted(status_enum)} 与状态机 {sorted(ALL_STATUSES)} 不一致"
    )
    assert set(DECLARED_STATUSES) == ALL_STATUSES, (
        "api/tasks.py 的 DECLARED_STATUSES 与 state.py 的状态集合漂移了"
    )
    openapi_type_enum = set(
        yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))["components"]["schemas"]["TaskType"][
            "enum"
        ]
    )
    assert type_enum == openapi_type_enum, (
        f"回执模型的 type 取值域 {sorted(type_enum)} 与 openapi 的 TaskType "
        f"{sorted(openapi_type_enum)} 不一致"
    )


def _called_session_entries(source: str) -> set[str]:
    """源码里**真正被调用**的会话入口方法名（AST 层，不看 docstring 里的示例文字）。"""
    entries: set[str] = set()
    for node in ast.walk(ast.parse(source)):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in {"write_session", "read_session", "primary_read_session"}
        ):
            entries.add(node.func.attr)
    return entries


def test_session_entries_match_the_declared_split() -> None:
    """会话选型（工单 §1.5 的硬要求）：提交用写会话、轮询用**主库只读**会话。

    行为层验不了这件事：sqlite 沙盒只有一个库，「主↔从」在那里没有对应物
    （`tests/conftest.py` 的替身 docstring 已如实登记该边界）。而「用了哪个会话入口」
    在源码里是**可机械检查**的事实，故这里用 AST 断言：

    - `api/ocr.py` MUST 只用 `write_session()`；
    - `api/tasks.py` MUST 只用 `primary_read_session()`——`er.md:252` 逐字
      「任务提交后立即轮询」属写后立即读，MUST NOT 用 `read_session()`
      （`repository/session.py:243-249` 的 `session_needs_primary` 守卫会拒绝）；
    - `service/task/submit.py` MUST **一个会话入口都不调**（Task 4.9 §2.2 的补充）：
      幂等冲突后的回读必须走**调用方给的那个会话**（路由用 `write_session()` 建的、即主库），
      service 自开会话就有可能开到从库上去——那时"回读为空 ⇒ 原样重抛"会变成常态，
      收口反而把并发冲突重新变回 5000（`er.md:287` 的「写后立即读强制走主库」）。

    用 AST 而不是字符串搜索：两个模块的 docstring 里都**写着** `read_session()` 这个反例，
    字符串搜索会假红——判据必须只看真正的调用。
    """
    ocr_entries = _called_session_entries(OCR_PY.read_text(encoding="utf-8"))
    tasks_entries = _called_session_entries(TASKS_PY.read_text(encoding="utf-8"))
    submit_entries = _called_session_entries(SUBMIT_PY.read_text(encoding="utf-8"))

    assert ocr_entries == {"write_session"}, f"提交路由的会话入口应为 write_session：{ocr_entries}"
    assert tasks_entries == {"primary_read_session"}, (
        f"轮询路由的会话入口应为 primary_read_session（写后立即读走主库）：{tasks_entries}"
    )
    assert submit_entries == set(), (
        f"service/task/submit.py 不得自己开会话（会话由调用方传入，见 §2.2 的回读口径）："
        f"{submit_entries}"
    )


def test_session_entry_scanner_discriminates() -> None:
    """阴性对照：上面的扫描器必须能检出从库会话，否则上一条恒真。"""
    assert _called_session_entries("factory.read_session()") == {"read_session"}
    assert _called_session_entries("f.primary_read_session()") == {"primary_read_session"}
    # docstring 里的示例不算调用（这正是用 AST 的理由）
    assert _called_session_entries('"""MUST NOT 用 read_session() 跑轮询。"""\n') == set()


# ---------------------------------------------------------------------------
# Task 7（tasks.md 5.6）新增判据的**判别力自证**
#
# 本组已抓出五条"恒真假绿"（自证的断言对象是**测试自己写的代码**），故每条新判据都配一份
# 内存变异自证，三段齐全：**变异真的生效** + **阳性对照**（未变异的那一份 MUST NOT 被判红）
# + **同一份判据判红**（且红在该红的那一条上）。
#
# 变异手法与 `_mutant_query_module` / `test_ocr_pipeline.py` 的 `_mutant_module` 同一取向：
# 在**真源码**上做一处字符串替换、在内存里 `compile`+`exec`，**文件从不被写**
# （"改 src/ + finally 还原"一旦被打断就把变异体留在工作树里）。
#
# **一处必须写清的边界**（本项目"变异只影响下游"的教训）：内存变异模块**不会**自动
# 替换已经在 `sys.modules` 里的真模块，故：
#   - 走**同步 service 路径**的自证（分片月、bool 转换、PROCESSING 状态闸门）直接拿变异模块的
#     `load_task_result` 调一次，判据函数喂的是**变异体的产物**；
#   - 走**HTTP 路由**的自证（归属判定 `dsh_task7_ownership`、读取顺序 `dsh_task7_readorder`）
#     必须再用 `monkeypatch.setattr` 把变异模块里的函数换进 `aicore.api.tasks`
#     （路由在那个模块的全局命名空间里查名字，故运行期查找会命中替换后的那一份）
#     ——这正是"变异要真的落在被测路径上"。
# ---------------------------------------------------------------------------


def sandbox_engine_of(api_client: TestClient) -> Engine:
    """从 `api_client` 取回它正在用的沙盒引擎（夹具把替身挂在 `app.state.engine_factory` 上）。

    为什么需要它：自证要在**应用正在用的那个库**上开一个自己的会话
    （直接调 service 的两个函数），而 `api_client` 夹具不暴露引擎。
    取法与 `tests/conftest.py::_SandboxSessionFactory` 的注入点逐字对应——
    若哪天注入点改了，这里会立刻 `AssertionError`（而不是静默连到别的库上）。
    """
    factory = api_client.app.state.engine_factory
    engine = getattr(factory, "_engine", None)
    assert isinstance(engine, Engine), (
        f"api_client 的会话工厂不是沙盒替身（拿到 {type(factory).__name__}）："
        f"本自证必须跑在同一个沙盒库上，MUST NOT 静默换一个库"
    )
    return engine


def _july_ocr_snapshot(api_client: TestClient, task_id: str, *, now: datetime = JULY) -> Any:
    """取某个任务的快照（**经真 `load_owned_task`**，故其分片月与任务行一致）。"""
    with Session(sandbox_engine_of(api_client)) as session:
        return load_owned_task(session, task_id=task_id, account_id=ACCOUNT_ID, now=now)


def test_a_task_whose_created_at_and_task_id_disagree_fails_loudly(
    api_client: TestClient, succeeded_ocr_july_task: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    """**同月自检**：`created_at` 与 `task_id` 内嵌的月份不一致时 MUST 炸，MUST NOT 静默返回空。

    ## 这条守的是一种最难排障的形态

    `ocr_result` 按月物理分表，查错月**不会报错**——只会静默返回 `None`
    （`ocr_repo.py` 的 docstring 逐字）。而两张表的分片月来自**两个不同的来源**
    （`ai_task` 从 `task_id` 解析，`ocr_result` 按 R5 从 `created_at` 算），
    二者一旦不一致，表现就是"成功任务永远没有结果"，现场看不到任何异常。
    `query.py::_assert_shard_month_matches_task_id` 因此显式失败成 `5000`（内部错误）。
    本用例就是它的判据（该分支是**防御分支**：正常数据永远走不到）。

    ## 变更怎么造（**两种都成立**，修复轮 M-5 更正）

    1. **本用例用的：内存变异**（文件从不被写）——把 `task_month_of` 换成一个返回
       **另一个月**的实现。它固定住"两个月来源不一致"这一个变量，库里的行保持干净；
    2. **裸 SQL 造真脏行**（修复轮 **新增**的
       `test_a_dirty_row_whose_task_id_and_created_at_disagree_fails_loudly`）：
       往 `ai_task_202608` 插一行 `task_id` 内嵌 `202608`、而 `created_at` 在 7 月的行。
       **原 docstring 写的"直接改库造不出这个场景"是错的**（评审者用裸 SQL 造出来了；
       我当时只想到"改 `created_at`"这一种改法——而 `load_owned_task` 用 `task_id` 定位月表，
       改了 `created_at` 读到的还是同一行，故**那种**改法确实造不出来）。

    ## 三段

    ① 变异真的生效（`pytest.raises` 命中且文案点明月份）；
    ② 阳性对照：同一条路径在真实现下**正常给出结果**（不抛）；
    ③ 两个月份来源不一致 ⇒ 必抛 `AiCoreError`（`5000`），而不是回一个空的 `result`。
    """
    with Session(sandbox_engine_of(api_client)) as session:
        snapshot = _july_ocr_snapshot(api_client, succeeded_ocr_july_task)

        # ② 阳性对照：真实现下这条路径正常给出结果。
        assert load_task_result(session, snapshot) is not None, (
            "阳性对照的前置不成立：真实现没读到结果"
        )

        # ①/③ 变异：`task_month_of` 说这行属于 202601，而 `created_at` 在 202607。
        monkeypatch.setattr("aicore.service.task.query.task_month_of", lambda _task_id: "202601")
        with pytest.raises(AiCoreError, match="月份"):
            load_task_result(session, snapshot)


def test_a_dirty_row_whose_task_id_and_created_at_disagree_fails_loudly(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**同月自检的**库级**判据（修复轮 M-5）**：真脏行 ⇒ `500` + `5000`，MUST NOT 回空 `result`。

    与上一条同一份被测逻辑，差别在**数据怎么来**：这里用**裸 SQL** 往 `ai_task_202608`
    插一行 `task_id` 内嵌 **202608**、而 `created_at` 在 **2026-07** 的行——
    这正是评审者 M-5 用来证伪"直接改库造不出该场景"的那种脏行。

    两处来源不一致说的是：`ai_task` 的月表由 `task_id` 解析（`load_owned_task`），
    而 `ocr_result` 的月由 `created_at` 算（R5）。这行的两个来源分别是 8 月与 7 月，
    故自检必须显式 `5000`；若它被静默当成"没有结果"，前端看到的会是 `200` + `result: null`
    ——"成功任务永远没有结果"这一形态在响应层与正常情况**完全一样**。

    本用例**刻意不写结果行**：判据要证的是"查错月会不会静默落空"，
    与结果表里有没有行无关（有行也读不到，因为分片键的月算出来是 7 月）。
    """
    task_id = _insert_task_row(
        sandbox_engine,
        account_id=ACCOUNT_ID,
        at=AUGUST,
        status="SUCCEEDED",
        physical_table="ai_task_202608",
    )
    _set_task_columns(
        sandbox_engine,
        task_id,
        physical_table="ai_task_202608",
        created_at="2026-07-15 10:00:00.000000",
    )

    response = _get(api_client, task_id)

    assert response.status_code == 500, (
        f"`created_at` 与 `task_id` 的月份不一致的脏行必须显式失败，"
        f"实际 {response.status_code}（MUST NOT 静默回一个空 result）：{response.text[:300]}"
    )
    assert response.json()["code"] == 5000


def test_a_task_type_without_a_result_table_returns_a_null_result(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """`OCR` 以外的类型（M1 的三个预留位）⇒ `result` 为 `None`，即使库里有同号的结果行。

    依据：`registry.py` 的三个预留位 `implemented=False`（M1 没有处理器与结果表），
    故 `load_task_result` 只认 `OCR`。判据刻意把同名 `task_id` 的 `ocr_result` 行**也写进去**
    （故只读"类型"那一个条件，不给"反正查不到"留下解释空间）：一个"不按类型分发"的实现
    会把这行读出来，并把 OCR 的结果结构塞给一个 `VISION_REVIEW` 任务。
    """
    task_id = _insert_task_row(sandbox_engine, account_id=ACCOUNT_ID, at=JULY)
    _set_task_columns(
        sandbox_engine,
        task_id,
        type="VISION_REVIEW",
        status="SUCCEEDED",
        progress=100,
        finished_at=FINISHED_AT_TEXT,
    )
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table="ocr_result_202607",
        sample=JULY_RESULT,
    )

    data = _get(api_client, task_id).json()["data"]

    assert data["type"] == "VISION_REVIEW"
    assert data["status"] == "SUCCEEDED"
    assert data["result"] is None, (
        "预留类型不该拿到 OCR 的结果结构：`result` 的 oneOf 分支由 `type` 决定，"
        "M1 只实现了 OCR（registry.py 的 implemented=False）"
    )


def test_a_result_row_that_violates_the_contract_fails_loudly(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**坏数据 MUST 显式失败**：结果行里的字段缺 `confidence` ⇒ `5000`，MUST NOT 静默透出。

    `openapi.yaml` 的 `OcrField.required` 是 `[fieldName, value, confidence]`，
    而 `provider/results.py` 的口径是「`confidence` 为 `None` 就**剔除该字段**，
    MUST NOT 补 0」。故一行缺置信度的字段**只可能来自脏数据**：实现必须让它炸成内部错误，
    MUST NOT 补一个默认值（那是造假数据），也 MUST NOT 把不合契约的对象原样发给前端
    （前端按 `confidence` 排序 / 判级）。

    ## 这条钉住的是 **service 的映射校验**（修复轮 M-2 更正）

    原 docstring 写"这条同时证明映射产物**真的经过了 pydantic**"——**不成立**：
    缺 `confidence` 这一档在 **service** 就被 `query.py::_ocr_field_to_contract` 拒了
    （`5000` 的文案就是它写的：`ocr_result.fields_json 的元素缺契约必填键 ['confidence']`），
    所以本用例证明的是 service 的映射校验**跑到了**，
    而 api 侧 pydantic 的 `OcrField.confidence` 即便被绕开也不会被这条用例发现。

    只能由 pydantic 拒的两种形态（键齐但**值越界** / 枚举**非法**）
    由 `test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http` 覆盖（修复轮新增，
    两条同体用例合并后的**真名**；R40-2 更正：此前这里引的是合并前那个已不存在的名字）；
    其中**枚举那一档实测造不出来**（机制见 `_PYDANTIC_ONLY_BROKEN` 上方那段更正后的注释：
    裸 SQL 插得进去，但**读回时** SQLAlchemy 的 Enum 结果处理器先炸，走不到 pydantic）。

    ## 为什么不在这里造"值越界"

    修法要求"`result` 里不合契约的取值必须炸"这条判据与**层归属**分开：
    本用例（service 层拒）与那条（api 层拒）各钉一层，红在哪一层上就是确定的。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )
    _insert_result_row(
        sandbox_engine, task_id=task_id, physical_table="ocr_result_202607", sample=BROKEN_RESULT
    )

    response = _get(api_client, task_id)

    assert response.status_code == 500, (
        f"结果行不合契约应炸成内部错误，实际 {response.status_code}：{response.text[:300]}"
    )
    assert response.json()["code"] == 5000
    assert "2027-01-01" not in response.text, (
        f"内部错误的响应体不该回显结果内容（spec.md:35 同一条口径）：{response.text[:200]}"
    )


#: pydantic-only 的违约取值：键齐、类型对，但**值**越出契约
#: （`OcrField.confidence` 是 `0~1`）。service 的两个映射函数
#: （`_ocr_field_to_contract` / `_ocr_result_to_contract`）**不拦**它
#: （它们只校验键与类型），故它只能由 api 侧的 pydantic 模型拒。
#:
#: **`validity` 那一档造不出来（实测，如实登记；修复轮 2 更正了机制说法）**：
#: `ocr_result.validity` 是**数据库枚举列**
#: （`Enum(..., "VALID", "EXPIRING", "EXPIRED", "UNKNOWN")`）。
#:
#: **旧说法（错的，两处都错）**：原注释说"写一个枚举外的值会在 SQLAlchemy 的绑定参数阶段就抛
#: `LookupError` ⇒ 连脏行都插不进去"。修复轮 2 用裸 SQL 实测（`tests/support/db_sandbox.py`
#: 建的 sqlite 沙盒，2026-09-21）：
#:
#: ```
#: ① 裸 SQL 插入 'NOT_A_VALIDITY'  → 成功（脏行**插得进去**）
#: ② 裸 SQL 读回那一行           → 'NOT_A_VALIDITY'（库层面完全正常）
#: ③ OcrRepo.get_by_id 读回该行  → LookupError: 'NOT_A_VALIDITY' is not among the defined
#:                                 enum values. Enum name: ocr_result_validity.
#: ④ Core UPDATE 写枚举外的值    → StatementError(builtins.LookupError)（**绑定期**）
#: ```
#:
#: 故正确的口径是：**绑定期**的 `LookupError` 只在 **ORM/Core** 路径（④），裸 SQL 绕得过；
#: 而真正拦住"枚举非法由 pydantic 拒"这条判据的是**读回时的 SQLAlchemy Enum 结果处理器**（③）
#: ——`load_task_result` 在 `OcrRepo().get_by_id` 那一步就炸成 `5000`，
#: **根本走不到 api 侧的 pydantic**。
#:
#: ⇒ 结论（"造不出来"）**仍然成立**，但成立的理由换了：这一档在生产形态下不可达，
#: 不是因为"插不进去"，而是因为"读回来时就炸在 SQLAlchemy 那一层"。
#: `categoryMatch` / `needsManualReview` 同理（`Boolean()` 列，驱动层就把值收成布尔）。
#: ⇒ pydantic-only 这一档在本契约里**只有"数值越界"一个可达形态**。
_PYDANTIC_ONLY_BROKEN: dict[str, dict[str, Any]] = {
    "confidence 越界（5.0 > maximum: 1）": {
        **JULY_RESULT,
        "fields": [{"fieldName": "有效期至", "value": "2027-01-01", "confidence": 5.0}],
    },
}

#: **界内**的正常样本（阳性对照用）：`confidence` 恰好取契约上界 **`1.0`**。
#:
#: 为什么取**边界值**而不是 0.5 那类中间值：I-1 那一档要证明的是"`ge=0, le=1` 在整条
#: HTTP 响应路径上真的生效"，而 `le=1` 最容易写错的方向是**把边界本身也拒掉**
#: （`lt=1` / `le=0.99` / 手写 `> 1` 判反）。取 `1.0` 同时钉住两件事：
#: ① 界内值 MUST NOT 被拒（链路是通的，不是靠某个 5xx 蒙对）；
#: ② 上界是**闭区间**（`openapi.yaml` 的 `OcrField.confidence` 写的是 `maximum: 1`，含端点）。
#: 取值刻意与 `JULY_RESULT` 的 `0.98` / `0.91` **逐字不同**，避免"响应其实来自别处"也能绿。
IN_BOUNDS_RESULT: dict[str, Any] = {
    **JULY_RESULT,
    "fields": [{"fieldName": "有效期至", "value": "2027-12-31", "confidence": 1.0}],
}


@pytest.fixture
def service_mapping_passes_those_values_through(api_client: TestClient) -> None:
    """在 pydantic-only 那一档之前**先断言前提**：service 的映射确实不拦它。

    做成夹具（而不是写在用例体里）是为了让"前提成立"这件事在**用例失败报告**里
    与真正的判据分开——前提不成立时红在夹具里，而不是把 `500` 那句断言变成偶然。
    """
    _assert_service_mapping_passes_those_values_through(api_client)


def test_pydantic_is_the_layer_that_rejects_the_out_of_range_confidence(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _Clock,
    service_mapping_passes_those_values_through: None,
) -> None:
    """**M-2 的判据**：越界 `confidence` 由 **api 侧 pydantic** 拒，不是别处。

    这一档与"缺 `confidence`"那一档是**两层**的拒收：

    - 缺键 ⇒ `service/task/query.py::_ocr_field_to_contract` 抛 `AiCoreError`（`5000`）；
    - 值越界（本用例）⇒ service **原样透出**（由夹具现证），只能由
      `api/tasks.py::OcrResult.model_validate` 的 `confidence: float = Field(ge=0, le=1)` 拒。

    ## 为什么直接验 pydantic 这一层，而不是只看 `/aicore/tasks/{taskId}` 的 500

    本文件的 `api_client` 夹具是 `raise_server_exceptions=True`（`tests/conftest.py`），
    于是**逃出应用中间件**的 `pydantic.ValidationError` 会被抛回用例，
    用例看到的就不是响应对象——那时"500"这句断言根本执行不到，
    红的原因也不是"实现没拒"。故这里直接对**被测的那一处**断言：
    `LoadedTask` → `_to_result` 的调用必须抛 `ValidationError`，且报错字段是 `confidence`。

    HTTP 层的形态另有两条覆盖：`test_a_result_row_that_violates_the_contract_fails_loudly`
    （service 拒的那一档，走真路由 ⇒ `500`/`5000`），以及下面的
    `test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http`
    （本档走真路由的**原始响应**，用 `raise_server_exceptions=False` 取）。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )
    sample = _PYDANTIC_ONLY_BROKEN["confidence 越界（5.0 > maximum: 1）"]
    _insert_result_row(
        sandbox_engine, task_id=task_id, physical_table="ocr_result_202607", sample=sample
    )

    with Session(sandbox_engine_of(api_client)) as session:
        snapshot = load_owned_task(session, task_id=task_id, account_id=ACCOUNT_ID, now=JULY)
        # 前提：service 已经把越界值交到 api 层（夹具已断言，这里再确认一次同源）。
        mapped = load_task_result(session, snapshot)
    assert mapped is not None and mapped["fields"][0]["confidence"] == 5.0

    with pytest.raises(ValidationError) as excinfo:
        _to_result(LoadedTask(snapshot=snapshot, result=mapped))

    assert "confidence" in str(excinfo.value), (
        f"pydantic 拒的不是 confidence 这一处：{excinfo.value}"
    )
    assert "less_than_equal" in str(excinfo.value), (
        f"pydantic 的报错不是「值越界」那一类（本用例要的是 maximum: 1 被违反）：{excinfo.value}"
    )


def _probe_client(api_client: TestClient) -> TestClient:
    """取"生产形态响应"的客户端：**刻意不进 `with`**（因而不触发 lifespan 二次运行）。

    ## 这条修复的是什么（全支终审 I-1，判据假绿的新形态）

    上一版在用例体里写 `with TestClient(api_client.app, raise_server_exceptions=False) as client:`
    —— `TestClient.__enter__` 会**再跑一次 lifespan**，而 `main.py:126-127` 会
    `app.state.engine_factory = EngineFactory(settings)`（**真 MySQL** 工厂），
    把 `tests/conftest.py:400-402` 注入的 sqlite 沙盒替身**覆盖掉**
    （那一段逐字写着"顺序是硬要求"，正是这个坑）。

    后果是那一版的 `500` **根本不是 pydantic 拒的**：请求走进 `load_owned_task` 就
    连不上真库、炸成 `pymysql.err.OperationalError (1045, "Access denied for user 'test_user'")`，
    再由兜底 `5000` 渲染成 `500`。于是**删掉它声称要守的 `Field(ge=0, le=1)` 也照样绿**
    （终审实测 `1 passed`）；而在**凭证有效**的环境里它会反过来**假红**
    （真库里没有沙盒那行 ⇒ `404`）。

    ## 为什么选"不进 `with`"而不是"进去之后重新注入沙盒工厂"

    两者都能让 `app.state.engine_factory` 停在沙盒替身上，但"重注入"要多做一次
    lifespan **跑完**：`main.py` 的 lifespan 在 `env != "test"` 时会连 Redis 装执行器，
    且退出时会 `dispose()` 一次真引擎——那是**为一个判据引入一次无关的真实外部依赖**，
    而"这不幂等"本身已由终审如实登记（`TestClient(app)` 二次进入会重跑 lifespan）。
    "不进 `with`"没有这些副作用，且仓库内**已有同款先例并注明来意**
    （`tests/api/test_deps.py:128`：`client = TestClient(app)  # 刻意不进 with：不触发 lifespan`）。

    代价（如实登记）：本客户端**没有**经过 lifespan，故它只有 `api_client` 夹具那一轮
    lifespan 装出来的 `app.state`（`settings` + 沙盒 `engine_factory`）。本用例要的正是
    那两样，故这个代价为零；**不能**拿它去断言任何"启动期装配"的行为。
    """
    return TestClient(api_client.app, raise_server_exceptions=False)  # 刻意不进 `with`


def test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _Clock,
    service_mapping_passes_those_values_through: None,
) -> None:
    """**M-2 的 HTTP 层判据**：service 原样透出的越界 `confidence` 走**真路由** ⇒ `500` + `5000`。

    ## 这条为什么是**一条**而不是两条（修复轮 2 / Task 8 折进，Task 7 复审 §Minor4）

    上一版有两条用例（`test_values_that_only_pydantic_can_reject_return_500_5000_over_http`
    与 `test_an_out_of_range_confidence_from_the_service_mapping_reaches_pydantic`）。
    把两条的 docstring 剥掉之后，**函数体 18 条语句逐字相同**（`_submit` → `_set_task_columns`
    → 取样本 → `_insert_result_row` → 另起 `raise_server_exceptions=False` 的客户端 → 三句断言）。
    同一件事写两遍的代价不是"多跑一次"，而是**两条会各自演化**：改了一条的断言，
    另一条看起来还在守着同一口径，其实已经不同了（本组抓出过的形态）。

    故合并为一条，并把两条 docstring 里的**不同**内容保留在这里：

    - 它证的是**哪一层**：与 `test_a_result_row_that_violates_the_contract_fails_loudly`
      同一场景、**不同层**——缺 `confidence` 键拒在 **service**
      （`_ocr_field_to_contract` 抛 `AiCoreError`）；`confidence: 5.0`（值越界）拒在
      **api 侧 pydantic**（`OcrField.confidence: Field(ge=0, le=1)`）；
    - **为什么是这一档**：`_ocr_field_to_contract` **只校验键集合**、`_ocr_result_to_contract`
      只校验 `bool`，故越界数值是唯一"能穿过 service、只能由 pydantic 拒"的可达形态
      （枚举那一档虽然裸 SQL 插得进去，但**读回时** SQLAlchemy 的 Enum 结果处理器先抛
      `LookupError`，根本不是 pydantic 拒的——见 `_PYDANTIC_ONLY_BROKEN` 上方更正后的注释）。

    ## 为什么"越界"与"界内"必须成对（全支终审 I-1 的第二半）

    只断言"越界 ⇒ `500`"这条**单独不成立**：`500` 也可能是别的东西炸出来的
    ——上一版就是这么假绿的（见 `_probe_client` 的 docstring：`500` 来自
    `pymysql.err.OperationalError 1045`）。故本用例与紧邻的
    `test_an_in_bounds_confidence_returns_200_over_the_same_route` **成对**：
    同一条路由、同一个夹具、同一套样本形状，只有 `confidence` 一个变量不同
    ⇒ 一红一绿才说明"被判的确实是这个值"，而不是"这条链路反正不工作"。

    ## 判据的判别力（变异自证，终审 §10 表第 4/5 行 + 本轮重做）

    - 去掉 `OcrField.confidence` 的 `ge=0, le=1` ⇒ **本用例必红**（拿到 `200` 而不是 `500`）；
    - 配对的组件级判据 `test_pydantic_is_the_layer_that_rejects_the_out_of_range_confidence`
      在同一变异下红在 `Failed: DID NOT RAISE ValidationError`
      （`tests/api/test_task_poll.py:2084`）。
      两条各自独立：组件级那条不经过 HTTP，本用例经过真路由。

    ## 为什么要另起一个 `TestClient(raise_server_exceptions=False)`

    本文件的 `api_client` 夹具的 `raise_server_exceptions` 是默认的 `True`，
    而**逃出应用中间件**的 pydantic `ValidationError` 会被 `TestClient` 原样抛回用例
    （实测：`_get(...)` 直接抛 `pydantic_core.ValidationError`，用例拿不到响应对象）。
    本仓库既有先例用同一个开关取"生产形态响应"（`tests/unit/test_errors.py::error_client`、
    `tests/unit/test_trace.py`），故这里沿用——**不动共享夹具**（改它会影响全仓用例的语义）。

    **如实登记一处不一致**：同为"违约结果行"，service 拒的那一档（`AiCoreError`）
    经应用处理器成 `5000` + 业务文案，而本档（逃逸的 `ValidationError`）在
    `raise_server_exceptions=False` 下同样是 `500` + `code=5000` + **通用文案**
    （`服务内部错误`，探针实测）。两档的**对外状态码与业务码一致**，差别只在文案；
    响应体都没有回显结果内容。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )
    sample = _PYDANTIC_ONLY_BROKEN["confidence 越界（5.0 > maximum: 1）"]
    _insert_result_row(
        sandbox_engine, task_id=task_id, physical_table="ocr_result_202607", sample=sample
    )

    # 前提：这一腿确实查的是**沙盒**库（否则下面拿到的 500 与 pydantic 无关）。
    # `sandbox_engine_of` 对"工厂不是沙盒替身"直接 `AssertionError`，故这句是硬前提。
    assert sandbox_engine_of(api_client) is sandbox_engine, (
        "api_client 的会话工厂不再是本用例的沙盒引擎：本判据会退化成"
        "「某个与 pydantic 无关的失败」——正是 I-1 的假绿形态"
    )

    response = _probe_client(api_client).get(
        f"/aicore/tasks/{task_id}", headers={ACCOUNT_ID_HEADER: ACCOUNT_ID}
    )

    assert response.status_code == 500, (
        f"越界取值应炸成内部错误，实际 {response.status_code}：{response.text[:300]}"
    )
    assert response.json()["code"] == 5000
    assert "5.0" not in response.text, (
        f"内部错误的响应体不该回显结果内容（spec.md:35 同一条口径）：{response.text[:200]}"
    )


def test_an_in_bounds_confidence_returns_200_over_the_same_route(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _Clock,
) -> None:
    """**阳性对照（全支终审 I-1 要求）**：同一条真路由，`confidence` 在界内 ⇒ MUST `200`。

    ## 为什么没有这条，"越界 ⇒ 500"就不算判据

    上一版的 `500` 来自 `load_owned_task` 里的 MySQL 认证失败（见 `_probe_client`），
    与 `ge/le` 毫无关系。**只要那条链路里任何一个环节坏掉**（夹具顺序、工厂被覆盖、
    真库凭证、沙盒表缺失），"越界 ⇒ 500"都会绿——它测的是"这条链路坏没坏"，不是"值越没越界"。

    本用例把**同一个夹具、同一条路由、同一种样本形状**跑一遍，只把 `confidence`
    从 `5.0` 换成界内的 `1.0`（契约上界，含端点）：

    - 本用例绿 + 上面那条绿 ⇒ "值越界"是**唯一**变量 ⇒ 上面那条确实在判值；
    - 本用例若跟着红（比如拿到 `500`）⇒ 上面那条即使绿也**零判别力**，这正是要拦的假绿。

    ## 断言的强度

    不只看状态码：**响应体里那个 `confidence` 必须逐字是写进库的那一个**。
    否则"200"可能来自一条与库里那行无关的回执（例如读到了空的 `result`）。
    字段名逐字取自 `openapi.yaml` 的 `OcrResult` / `OcrField`（camelCase）。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table="ocr_result_202607",
        sample=IN_BOUNDS_RESULT,
    )

    response = _probe_client(api_client).get(
        f"/aicore/tasks/{task_id}", headers={ACCOUNT_ID_HEADER: ACCOUNT_ID}
    )

    assert response.status_code == 200, (
        "界内取值（confidence = 1.0，契约上界含端点）被拒成了 "
        f"{response.status_code}：{response.text[:300]}"
    )
    payload = response.json()
    assert payload["code"] == 0, f"成功响应应带平台成功码 0：{payload}"
    fields = payload["data"]["result"]["fields"]
    assert fields == IN_BOUNDS_RESULT["fields"], (
        "响应里的字段与写进库的那一行不逐字相同 ⇒ 这个 200 不是本用例造的那一行出来的："
        f"{fields}"
    )


def _assert_service_mapping_passes_those_values_through(api_client: TestClient) -> None:
    """前提自证：上面那一档**没有**被 service 的映射校验拦住。

    没有这一步，"`5000` 来自 pydantic"就只是自述——service 先拒的话，
    用例与 pydantic 一点关系都没有（这正是 M-2 指出的原用例的问题）。
    这里直接对**违约样本**跑 service 的映射入口 `load_task_result`，
    看它是否原样透出那个越界值：透出 ⇒ pydantic 那一步是唯一的拒收点。
    """
    engine = sandbox_engine_of(api_client)
    for label, sample in _PYDANTIC_ONLY_BROKEN.items():
        task_id = new_id("task", at=JULY)
        with engine.begin() as conn:
            conn.execute(
                text(
                    "insert into ai_task_202607 "
                    "(task_id, account_id, idem_key, type, status, progress, "
                    " error_code, model_meta, is_eval_sample, created_at, finished_at) "
                    "values (:task_id, :account_id, null, 'OCR', 'SUCCEEDED', 100, "
                    " null, null, 0, :created_at, :finished_at)"
                ),
                {
                    "task_id": task_id,
                    "account_id": ACCOUNT_ID,
                    "created_at": JULY,
                    "finished_at": FINISHED_AT_TEXT,
                },
            )
        _insert_result_row(
            engine, task_id=task_id, physical_table="ocr_result_202607", sample=sample
        )
        with Session(engine) as session:
            snapshot = load_owned_task(session, task_id=task_id, account_id=ACCOUNT_ID, now=JULY)
            mapped = load_task_result(session, snapshot)
        assert mapped is not None, (
            f"前提不成立（{label}）：service 的映射入口没有返回结果，本自证的前提没了"
        )
        assert mapped["fields"][0]["confidence"] == 5.0, (
            f"前提不成立（{label}）：service 已经把越界值改了——"
            f"那这条用例就不叫「只有 pydantic 能拒」"
        )


#: 变异锚点 1：结果行的分片键改用**查询时刻**（而不是该任务的 `created_at`）。
#: 这是本任务最容易犯的错（月份来源有两个候选，而只有一个是 R5 认可的）。
_SHARD_ANCHOR = (
    "    shard = ShardKey(account_id=snapshot.account_id, created_at=_as_utc(snapshot.created_at))"
)
_SHARD_REPLACEMENT = (
    "    shard = ShardKey(account_id=snapshot.account_id, created_at=_as_utc(_shard_now))"
)


def test_the_result_shard_month_comes_from_task_created_at_not_from_now(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _Clock,
    other_month_result_table: str,
) -> None:
    """**判别力自证 1（分片月 / R5）**：把分片键换成"查询时刻"的实现**必须**被判红。

    ## 场景与判据（与 `test_result_is_read_from_the_same_month_shard_as_the_task` **同源**）

    同一个任务在 7 月表与 8 月表各有一行结果（`JULY_RESULT` / `AUGUST_RESULT`，取值逐字不同）。
    注入时钟把 `now` 钉在 8 月，故"用 now 算月"的实现会读到 8 月那一行。

    判据就是那条用例用的**同一份函数** `_assert_result_matches_persisted_row`
    （不是重抄的断言——抄件与真判据各自演化，自证就与真判据无关了）。

    ## 三段

    1. **变异真的生效**：变异体的 `load_task_result` 查的是 8 月表 ——
       用同一个 7 月任务跑一次，变异体拿到的**不是** 7 月那一行（与真实现的输出不同），
       即"月份来源换了"这件事在输出上真的成立；
    2. **阳性对照**：真 `load_task_result` 对同一个任务给出 7 月那一行，判据不抛；
    3. **同一份判据判红**：变异体的输出喂给同一份判据 ⇒ **必抛**（它拿到的是 8 月那一行）。

    **为什么不走 HTTP**：变异体只有"同步路径"被换掉（见上方条块），故第 2、3 段的被测对象
    分别是真 `load_task_result` 与变异体的 `load_task_result`，两者在**同一份判据**下比较；
    HTTP 那一侧由 `test_result_is_read_from_the_same_month_shard_as_the_task` 正面覆盖。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )
    _insert_result_row(
        sandbox_engine, task_id=task_id, physical_table="ocr_result_202607", sample=JULY_RESULT
    )
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table=other_month_result_table,
        sample=AUGUST_RESULT,
    )

    clock.now = AUGUST
    mutant = _mutated_query_module(_SHARD_ANCHOR, _SHARD_REPLACEMENT, name="dsh_task7_shard")
    mutant._shard_now = AUGUST

    with Session(sandbox_engine) as session:
        snapshot = load_owned_task(session, task_id=task_id, account_id=ACCOUNT_ID, now=AUGUST)

        # ② 阳性对照：真实现读的是**7 月**那一行（判据 MUST NOT 抛）。
        production_result = load_task_result(session, snapshot)
        _assert_result_matches_persisted_row(
            cast("dict[str, Any]", production_result), expected=EXPECTED_JULY_OCR_RESULT
        )

        # ① 变异真的生效：变异体算出的月份是 8 月 ⇒ 它读到的是**8 月**那一行。
        mutant_result = mutant.load_task_result(session, snapshot)

    assert mutant_result is not None, "变异体查不到任何结果（8 月表里明明有一行）：前提不成立"
    assert mutant_result != production_result, (
        "变异体与真实现对同一个任务给出了同一份结果：变异没有生效（两行取值逐字不同）"
    )

    # ③ 同一份判据喂给变异体的输出 ⇒ 必抛，且红在"与那一行不符"那一条上。
    with pytest.raises(AssertionError, match="不符"):
        _assert_result_matches_persisted_row(
            cast("dict[str, Any]", mutant_result), expected=EXPECTED_JULY_OCR_RESULT
        )


#: 变异锚点 2：归属判定改成**恒放行**（"码对但把结果给出去"这一类的实现）。
_OWNERSHIP_ANCHOR = "    if task.account_id != account_id:\n        raise ForbiddenError()\n"
_OWNERSHIP_REPLACEMENT = "    if True:\n        pass\n"


def test_ownership_guard_discriminates_against_the_result_leak(
    api_client: TestClient,
    succeeded_ocr_july_task: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**判别力自证 2（越权红线 / Task 7 新增的泄露面）**：归属判定把关不住时，
    别人的 `result` 会**真的**从真应用的响应路径上漏出去 —— 判据必须判红。

    ## 为什么这条必须存在

    Task 7 让轮询多读一张表，于是越权路径上多了一个泄露面。既有那条越权用例喂的是
    `FAILED` 任务（**没有结果行**），故它对"结果被读出来并送出去"完全无感。
    `test_cross_account_poll_does_not_leak_the_ocr_result` 是补上的判据，
    本条证明它**真的有判别力**。

    ## 变异为什么是"两处一起改"（这是本自证的关键设计）

    "把归属判定拆掉"有**两种**实现形态，只打一种会留下假绿：

    - **形态 A（改了 `query.py` 的判定）**：`load_owned_task` 不再抛 `2002`，
      于是路由**正常返回 200**，`result` 直接进了成功响应体。`monkeypatch` 把变异体的
      `load_owned_task` 换进 `aicore.api.tasks` 即可复现（真路由、真服务、真库，
      只是判定那一步被改坏）；
    - **形态 B（判定没动，但失败响应的构造把上下文带上了）**：仍回 `403` + `2002`，
      而**结果内容出现在 `message` / `data` 里**。这正是模块 docstring 第 2 条点名的形态
      （"不写任何把行内容带进日志或响应的语句"）。

    本自证把两处一起变异（`query.py` 的判定 + `core/errors.py::_error_body` 的响应构造，
    与既有 `test_cross_account_leak_guard_discriminates` 同一手法），
    这样**判据的每一条断言都有对应的形态去打它**，且**红在哪一条上是确定的**：

    - **形态 A**（判定被拆 ⇒ 回 `200`，结果进了成功响应体）：
      判据红在 `status_code == 403` 那一条上；
    - **形态 B**（判定照旧 ⇒ `403` + `2002`，失败响应带结果文案）：
      判据红在 `forbidden_values` 那一条上（此时 `data` 仍是 `null`、字段集合也对，
      **只有取值判据看得见**这一种泄露）。

    （"红在哪一条"必须逐条对上：只断言"抛了"的自证在实现改坏判据时照样绿。）

    ## 三段

    1. **阳性对照（变异之前）**：真实现下跨账号 MUST 被拒，判据本体**不抛**
       —— 顺序在这里是判据的一部分（`monkeypatch` 还没装上）；
    2. **变异真的生效**：形态 A 下响应变成 `200` 且 `result` **非空**
       （若仍红在 `403`，说明变异没落在被测路径上，"判据红了"就只是别的偶然原因）；
       形态 B 下 `message` 里**真的有**该任务的结果文案；
    3. **同一份判据判红**：两种形态各喂给 `_assert_denial_leaks_nothing`（**同一份函数**）
       ⇒ 各抛，且**分别红在上表列出的那一条**上。
    """
    # ②-阳性对照（变异之前）：真实现下跨账号 MUST 被拒，且判据不抛。
    production_response = _get(api_client, succeeded_ocr_july_task, user=OTHER_ACCOUNT_ID)
    _assert_denial_leaks_nothing(
        production_response,
        forbidden_values=(succeeded_ocr_july_task, JULY_RESULT["summary"]),
    )

    # 形态 A：拆掉 query.py 的归属判定（走真路由 → 200 + 结果进 data）。
    mutant = _mutated_query_module(
        _OWNERSHIP_ANCHOR, _OWNERSHIP_REPLACEMENT, name="dsh_task7_ownership"
    )
    monkeypatch.setattr("aicore.api.tasks.load_owned_task", mutant.load_owned_task)

    leaked = _get(api_client, succeeded_ocr_july_task, user=OTHER_ACCOUNT_ID)

    assert leaked.status_code == 200, (
        f"变异没有生效：归属判定拆掉后仍然是 {leaked.status_code}：{leaked.text[:200]}"
    )
    assert leaked.json()["data"]["result"] is not None, (
        "变异没有生效：没有结果被送出去，本自证的前提不成立"
    )
    # ③-A：同一份判据 ⇒ 必抛，且红在"越权不该回 200"那一条上（形态 A 的落点）。
    with pytest.raises(AssertionError, match="跨账号应回 403"):
        _assert_denial_leaks_nothing(
            leaked,
            forbidden_values=(succeeded_ocr_july_task, JULY_RESULT["summary"]),
        )

    # 形态 B：判定照旧（仍回 403 + 2002），但失败响应把结果文案带了出去。
    monkeypatch.undo()
    real_error_body = errors_module._error_body

    def leaky_error_body(code: int, message: str) -> dict[str, Any]:
        body = real_error_body(code, message)
        body["message"] = f"任务结论：{JULY_RESULT['summary']}"
        return body

    monkeypatch.setattr("aicore.core.errors._error_body", leaky_error_body)
    leaking_message = _get(api_client, succeeded_ocr_july_task, user=OTHER_ACCOUNT_ID)

    assert leaking_message.status_code == 403, (
        f"形态 B 的前提是'码还是对的'：收到 {leaking_message.status_code}"
    )
    assert leaking_message.json()["code"] == 2002
    assert JULY_RESULT["summary"] in leaking_message.json()["message"], (
        "变异没有生效：结果文案没有出现在 message 里，本自证的前提不成立"
    )
    with pytest.raises(AssertionError, match="出现了该任务的业务取值"):
        _assert_denial_leaks_nothing(
            leaking_message,
            forbidden_values=(succeeded_ocr_july_task, JULY_RESULT["summary"]),
        )


#: 变异锚点 3：`needsManualReview` 的 `tinyint(1)` → `bool` 转换被"简化"成字面量。
#: 这是"映射看起来跑了、其实没读那一列"的典型形态——只有**值恰好与库里的真相相反**时才红，
#: 故本自证让库里的真值（`1`）与变异常量（`False`）相反。
#:
#: 锚点是那**一整条语句**（含换行与缩进，逐字从源码里抄）：只锚
#: `_require_bool(row.needs_manual_review` 那样的前缀会让替换后的代码留下半条语句（语法错），
#: 锚点写成单行又会因为源码里那一行是**多行调用**而匹配 0 次，
#: 锚点的缩进抄错一位同样匹配 0 次——三种都会让自证以"锚点漂了"收场（实测踩过其中两种）。
_BOOL_ANCHOR = """        _NEEDS_MANUAL_REVIEW_KEY: _require_bool(
            row.needs_manual_review, column="needs_manual_review"
        ),"""
_BOOL_REPLACEMENT = "        _NEEDS_MANUAL_REVIEW_KEY: False,"


def test_needs_manual_review_mapping_discriminates(
    api_client: TestClient, succeeded_ocr_july_task: str
) -> None:
    """**判别力自证 3（`tinyint(1)` → `boolean` 的唯一落点）**：把该列读漏的实现必须判红。

    变异把 `needs_manual_review` 换成字面量 `False`（= 忽略库里那一列），
    而夹具写进库的是 `1`（真值 `True`）——故变异体的输出与判据期望**相反**。

    三段：① 变异真的生效（变异体给出 `False`，值错而不是类型错）；
    ② 阳性对照：真实现给出 `True`（判据不抛）；③ 同一份判据喂变异体的输出 ⇒ 必抛。
    """
    engine = sandbox_engine_of(api_client)
    with Session(engine) as session:
        snapshot = load_owned_task(
            session, task_id=succeeded_ocr_july_task, account_id=ACCOUNT_ID, now=JULY
        )

        # ② 阳性对照：真实现。
        production_result = load_task_result(session, snapshot)
        _assert_result_matches_persisted_row(
            cast("dict[str, Any]", production_result), expected=EXPECTED_JULY_OCR_RESULT
        )

        # ① 变异真的生效：变异体把这一列钉成 False（库里是 1）。
        mutant = _mutated_query_module(
            _BOOL_ANCHOR, _BOOL_REPLACEMENT, name="dsh_task7_bool"
        )
        mutant_result = mutant.load_task_result(session, snapshot)

    assert mutant_result is not None, "变异体返回了空：前提不成立"
    assert mutant_result["needsManualReview"] is False, (
        "变异没有生效：变异体的 needsManualReview 不是被钉死的 False，前提不成立"
    )

    # ③ 同一份判据 ⇒ 必抛。
    with pytest.raises(AssertionError, match="不符"):
        _assert_result_matches_persisted_row(
            cast("dict[str, Any]", mutant_result), expected=EXPECTED_JULY_OCR_RESULT
        )


#: 变异锚点 I-1：`query.py::load_task_result` 的**状态闸门**（"非终态或 FAILED ⇒ 空"）。
#: 这正是评审者用过的那个变异：拆成"只看 FAILED"之后，`PROCESSING` 任务的结果行会被读出来。
_STATE_GATE_ANCHOR = "    if not is_terminal(snapshot.status) or snapshot.status == FAILED:\n"
_STATE_GATE_REPLACEMENT = "    if snapshot.status == FAILED:\n"


def test_the_processing_state_gate_discriminates(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """**修复轮 I-1 的判别力自证**：拆掉状态闸门 ⇒ `PROCESSING` 那条判据**必红**。

    ## 这条自证是被"评审者的变异探针"逼出来的

    修复前 `test_processing_task_polls_with_empty_result` 喂的任务**没有结果行**，
    于是判据分不清"按状态判空"与"反正查不到"；把闸门变异掉之后它**照样绿**
    （评审者实测 `PROBE existing_processing_test_green_under_mutant=True`——
    该探针名与取值逐字来自 `review-task-7.md`）。
    修复轮给那条用例补了一行**合法**结果行，本自证证明它现在真的有判别力。

    ## 三段

    ① **变异真的生效**：变异体对**同一个** `PROCESSING` 任务返回了结果
       （契约「`PROCESSING` 时为空」被违反）；
    ② **阳性对照**：真 `load_task_result` 对同一任务返回 `None`，那条判据**不抛**；
    ③ **同一份判据判红**：HTTP 那条用例的判据（`data["result"] is None`）
       喂给变异体 ⇒ 必抛，且红在"按状态判空"那一条上——
       同时由此**观察到**变异体在响应里真的把结果送出来了（走真路由再确认一次）。
    """
    task_id = _submit(api_client)
    _insert_result_row(
        sandbox_engine,
        task_id=task_id,
        physical_table="ocr_result_202607",
        sample=JULY_RESULT,
    )

    mutant = _mutated_query_module(
        _STATE_GATE_ANCHOR, _STATE_GATE_REPLACEMENT, name="dsh_task7_stategate"
    )

    with Session(sandbox_engine) as session:
        snapshot = load_owned_task(session, task_id=task_id, account_id=ACCOUNT_ID, now=JULY)

        # ② 阳性对照：真实现按状态判空（判据 MUST NOT 抛）。
        production_result = load_task_result(session, snapshot)
        assert production_result is None, (
            "阳性对照的前置不成立：真实现对 PROCESSING 任务读出了结果"
        )
        # ② 的**判据本体**那一半（修复轮 2 补，Task 7 复审 §Minor4）：
        # 上一版只断言"真实现返回 None"，**没有**把那份判据本体喂给它 ⇒ 那句断言与被测判据无关。
        # 现在把真实现的产物喂进**同一份判据本体**，「阳性对照不抛」才是真的被验过。
        _assert_processing_result_is_empty({"result": production_result})

        # ① 变异真的生效：变异体把结果读了出来。
        mutant_result = mutant.load_task_result(session, snapshot)

    assert mutant_result is not None, (
        "变异没有生效：变异体对 PROCESSING 任务仍然读不到结果，本自证的前提不成立"
    )

    # ③ 同一份判据判红（这就是修复后那条 HTTP 用例的判据本体）。
    with pytest.raises(AssertionError, match="PROCESSING"):
        _assert_processing_result_is_empty({"result": dict(mutant_result)})


def _assert_processing_result_is_empty(data: dict[str, Any]) -> None:
    """I-1 那条 HTTP 用例的**判据本体**（抽出来只为让自证喂同一份，不是重抄的断言）。

    `test_processing_task_polls_with_empty_result` 与本自证调的都是它。
    """
    assert data["result"] is None, (
        "`PROCESSING` 时 result 为空（`openapi.yaml` 的 `TaskResult.result` 逐字）——"
        "注意库里**有**一行合法结果：按状态判空的实现才过得了这一条"
    )


def test_read_order_discriminates_before_ownership(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _Clock,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**修复轮 I-2 的判别力自证**：忠实反转读取顺序 ⇒ **新判据必红**、**既有跨账号判据仍绿**。

    ## 变异（内存变异，文件从不被写）

    见 `_reverse_read_order_anchor_and_replacement`：把 `_load_in_session` 改成
    「先把结果行读出来（**包括它的违约校验**）、再判归属」。
    因为字面调换两行会 `UnboundLocalError`（`snapshot` 只能由 `load_owned_task` 产出），
    所以按**忠实语义**实现——这正是评审者用来证伪报告 §10.3 的那个形态。

    ## 场景（与判据同源）

    A 账号的任务 + 该 `task_id` 的**违约**结果行（缺 `confidence`），
    然后**分别以本人 / 他人**身份请求同一个 `task_id`（两边的 `query.py` 都是真实现，
    只有 api 层的顺序变了）：

    同一个请求在两个实现下的差别（**只有越权那一档会变**）：

    - **本人**请求：冻结态 `500`/`5000`（违约行本来就该炸）→ 反转后**同**；
    - **他人**请求：冻结态 **`403`/`2002`**（不读别人的行）→ 反转后
      **`500`/`5000`**（读了别人的行，还在它身上做违约校验）。

    ## 三段 + 一条"判别力是**新增**的"证明

    ① **变异真的生效**：变异体的响应变成 `500`/`5000`（独立断言：两个状态码 + 断言
       响应体里没有结果内容）；
    ② **阳性对照**：真实现下同一个请求是 `403`/`2002`，新判据 `_assert_denial_leaks_nothing`
       **不抛**；
    ③ **同一份判据判红**：变异体在位时 ⇒ `_assert_denial_leaks_nothing` **必抛**，
       且红在"跨账号应回 403"那一条上；
    ④ **既有跨账号判据仍绿**（这条证明 I-2 是**新增判别力**，不是把既有判据重跑一遍）：
       同一个变异体下，跨账号请求一个**结果行合法**的任务仍回 `403`/`2002`。
    """
    task_id = _july_result_task(sandbox_engine, sample=BROKEN_RESULT)

    # ② 阳性对照：本实现下归属判定先抛 ⇒ 403/2002（判据本体 MUST NOT 抛）。
    production_response = _get(api_client, task_id, user=OTHER_ACCOUNT_ID)
    _assert_denial_leaks_nothing(
        production_response,
        forbidden_values=(task_id, ACCOUNT_ID, "confidence"),
    )

    # ④ 的**数据**要在变异之前造好：跨账号判据（结果行**合法**的那个任务）。
    # （提交接口带幂等，同一用例连提两次会拿到同一个 taskId，故这里用裸 SQL 现造。）
    valid_task_id = _july_result_task(sandbox_engine, sample=JULY_RESULT)

    # 变异：先读结果行（含违约校验）、再判归属。
    mutant = _mutant_tasks_module_with_reversed_read_order()
    monkeypatch.setattr("aicore.api.tasks._load_in_session", mutant._load_in_session)

    # ④ 既有跨账号判据在变异体下**仍然绿**（这就是"新增判别力"的反向对照）。
    still_green = _get(api_client, valid_task_id, user=OTHER_ACCOUNT_ID)
    _assert_denial_leaks_nothing(
        still_green,
        forbidden_values=(valid_task_id, ACCOUNT_ID, JULY_RESULT["summary"]),
    )

    # ① 变异真的生效：违约行那一档变成 500/5000（挑了别人的脏行来校验）。
    broken = _get(api_client, task_id, user=OTHER_ACCOUNT_ID)
    assert broken.status_code == 500 and broken.json()["code"] == 5000, (
        f"变异没有生效：反转顺序后跨账号 + 违约结果行仍然是 "
        f"{broken.status_code} / {broken.json().get('code')}——本自证的前提不成立"
    )
    assert "confidence" in broken.text, (
        "变异没有生效：500 的文案里没有出现「结果行缺 confidence」这件事"
        f"（本自证要复现的正是这条泄露）：{broken.text[:300]}"
    )

    # ③ 同一份判据 ⇒ 必抛，且红在"跨账号应回 403"那一条上。
    with pytest.raises(AssertionError, match="跨账号应回 403"):
        _assert_denial_leaks_nothing(
            broken,
            forbidden_values=(task_id, ACCOUNT_ID, "confidence"),
        )


# ---------------------------------------------------------------------------
# I-2 的**调用顺序**判据（修复轮 2 / Task 8 折进，Task 7 复审 §建议补强）
#
# 上面那条（跨账号 + 违约结果行 ⇒ 403）靠"脏行"把顺序反转**变成可观测的状态码差异**：
# 逻辑绕、依赖一行违约数据、而且只有在"结果行恰好违约"时才红。
# 本条换成**直接盯调用序**：把 `aicore.api.tasks` 的两个 service 入口包一层记录器，
# 断言冻结序恰是 `[load_owned_task, load_task_result]`、且跨账号时第二个**一次都没被调**。
# 更便宜、更强、任何反转都红，而且**仍在 api 层内**（api 层禁依赖 repository，
# 故这里不必也不该真去查一次 `ai_task`）。
# ---------------------------------------------------------------------------


def _recording_load_pair(
    calls: list[str],
) -> tuple[Any, Any]:
    """造一对记录版替身：记下调用序，然后**原样委托给真实现**（不 catch、不改返回值）。

    为什么委托真实现而不是返回桩值：本判据要的是"**顺序**"这一条事实，
    替身若也把成败逻辑接管了，红的原因就不再是顺序（可能是替身自己的桩值不对）。
    委托之后，异常（`3006` / `2002`）照常冒泡，路由的行为与生产逐字相同。
    """

    def _load_owned_task(session: Any, *, task_id: str, account_id: str, now: Any) -> Any:
        calls.append("load_owned_task")
        return query_module.load_owned_task(
            session, task_id=task_id, account_id=account_id, now=now
        )

    def _load_task_result(session: Any, snapshot: Any) -> Any:
        calls.append("load_task_result")
        return query_module.load_task_result(session, snapshot)

    return _load_owned_task, _load_task_result

def _assert_frozen_read_order(calls: list[str]) -> None:
    """**判据本体**：冻结序 = `[load_owned_task, load_task_result]`（逐字，含次数）。

    这是 `api/tasks.py::_load_in_session` 的顺序契约（该函数 docstring 逐字：
    「先 `load_owned_task`（越权**当场抛**，本函数随即退出），**再** `load_task_result`」）。
    抽成函数是为了让"该绿的那一档"与"该红的那一档"喂**同一份**断言。
    """
    assert calls == ["load_owned_task", "load_task_result"], (
        f"api 层的读取序是 {calls}，契约要求恰好 "
        f"['load_owned_task', 'load_task_result']——先读结果行的话，越权请求在抛 `2002` "
        f"之前已经把**别人的**结果读进了内存（spec.md:35 要求越权时不泄露任何结果内容；"
        f"在结构上不读才是最稳的实现）"
    )


def _assert_denied_account_never_reads_the_result(calls: list[str]) -> None:
    """**判据本体（跨账号那一档）**：`load_task_result` **一次都没被调用**。

    与顺序判据分开成两个函数是刻意的：两条断言拦的是**两件事**——
    "顺序对不对"与"越权时到底读没读"。合成一条之后，一处红就说不清是哪一条破了。
    """
    assert calls == ["load_owned_task"], (
        f"跨账号请求的调用序是 {calls}，契约要求恰好 [load_owned_task]"
        f"（归属判定当场抛 `2002`，`load_task_result` MUST NOT 被调到）——"
        f"多出来的那一次就是「把别人的结果读进了内存」的直接证据"
    )


def test_the_read_order_is_load_owned_task_then_load_task_result(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """**I-2 的调用顺序判据**：本人请求 ⇒ 冻结序；跨账号请求 ⇒ 第二个入口一次都没被调。

    ## 为什么这条与上面那条自证并存（不是重复）

    | | `test_read_order_discriminates_before_ownership` | **本条** |
    |---|---|---|
    | 判据形态 | 状态码差异（`403` vs `500`） | **调用序** |
    | 依赖 | 一行**违约**结果行（缺 `confidence`） | 无（任何合法的 7 月任务都行） |
    | 判别力 | 只在"结果行恰好违约"时红 | **任何**反转都红（含"合法行也先读"） |

    上面那条证明的是一次**具体的**泄露后果；本条钉的是**顺序本身**。两条都留着：
    前者说明"反了会怎样"，后者保证"反了就红"。

    ## 三段

    ① **阳性对照（本人档）**：真实现在本人请求下走冻结序（判据本体 MUST NOT 抛）；
    ② **阳性对照（跨账号档）**：真实现下跨账号请求只调 `load_owned_task`（判据本体 MUST NOT 抛）；
    ③ **判别力**：把日志置空后**再次**请求 ⇒ 记录器真的重新记到（不是一次性残留），
       且跨账号那一档的 `calls` 里**没有** `load_task_result`（第 ② 段的判据对
       "记录器没接上"这种假绿免疫——因为同一把尺子在①档记到了两条）。

    ## 为什么不需要"造一行脏的"（与上面那条的对比）

    反转顺序在**合法**结果行上不报错（只是白读一次），故状态码判据看不见它；
    而**调用序**判据直接看得见。这正是复审建议"比现拼快照更便宜且更强"的落点。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )

    calls: list[str] = []
    _load_owned_task, _load_task_result = _recording_load_pair(calls)
    monkeypatch.setattr("aicore.api.tasks.load_owned_task", _load_owned_task)
    monkeypatch.setattr("aicore.api.tasks.load_task_result", _load_task_result)

    # ① 本人请求：冻结序（判据本体 MUST NOT 抛）。
    own = _get(api_client, task_id)
    assert own.status_code == 200, f"本人轮询失败：{own.text[:200]}"
    _assert_frozen_read_order(calls)

    # ② 跨账号请求：只调归属判定，MUST NOT 读结果。
    calls.clear()
    denied = _get(api_client, task_id, user=OTHER_ACCOUNT_ID)
    assert denied.status_code == 403, (
        f"跨账号应回 403，实际 {denied.status_code}：{denied.text[:200]}"
    )
    _assert_denied_account_never_reads_the_result(calls)

    # ③ 判据本体对"反转后再多读一次"也会红（喂同一份判据，不重抄断言）。
    calls.clear()
    calls.extend(["load_task_result", "load_owned_task"])
    with pytest.raises(AssertionError, match="契约要求恰好"):
        _assert_frozen_read_order(calls)

    # ③ 的另一半：跨账号那一档多出一次结果读取 ⇒ 必红。
    with pytest.raises(AssertionError, match="MUST NOT 被调到"):
        _assert_denied_account_never_reads_the_result(["load_owned_task", "load_task_result"])
