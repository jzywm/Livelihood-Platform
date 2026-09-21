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
from sqlalchemy import Engine, MetaData, text
from sqlalchemy.orm import Session
from sqlalchemy.schema import CreateTable

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.api.tasks import DECLARED_STATUSES, TaskResult
from aicore.core import errors as errors_module
from aicore.core.errors import AiCoreError
from aicore.core.idgen import new_id
from aicore.repository.models import AiTask, OcrResult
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

    终态行**顺带写 `finished_at`**（`finished_at` 只在终态有值，`openapi.yaml:824`）：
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

    `openapi.yaml:806` 逐字「PROCESSING 时为空，FAILED 时为空」；
    `progress` 此时是 `0`（提交时写的就是 0），`createdAt` 是受理时刻的 UTC ISO 8601。
    """
    task_id = _submit(api_client)

    response = _get(api_client, task_id)

    assert response.status_code == 200, f"轮询失败：{response.text[:200]}"
    assert response.json()["code"] == 0
    data = response.json()["data"]
    assert data["taskId"] == task_id
    assert data["type"] == "OCR"
    assert data["status"] == "PROCESSING"
    assert data["progress"] == 0
    assert data["result"] is None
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

    `openapi.yaml:806` 逐字「`PROCESSING` 时为空，`FAILED` 时为空」——反过来说
    `SUCCEEDED` 时**必须**有结果；`OcrResult.required: [fields, matchResult]`（L750-753）。

    ## 这条用例此前断言的恰好相反（改写理由）

    改写前它断言 `result is None`，并附一句"`OcrResult` 的装配属 Task 5.6（本任务只做骨架）"
    ——那是 Task 4.5 的边界登记，在 5.6 落地后**必须**变成"结果真的按 `type` 渲染出来"。
    留着旧断言会让本任务的核心交付**没有任何判据**（接口永远回 `None` 也全绿）。

    ## 判别力（为什么"结构对"还不够）

    `fields` / `matchResult` / `needsManualReview` 三处的取值**逐字**来自写库的那一组样本，
    且 `categoryMatch=false` 与 `needsManualReview=true` 是**两个相反方向的布尔**
    （`0` 与 `1`）：把 `tinyint(1)` 原样透出、或把转换写反，都会在这里红。
    形状层还**现读** `openapi.yaml` 比对键集合（见 `_assert_result_matches_persisted_row`）。
    """
    data = _get(api_client, succeeded_ocr_july_task).json()["data"]

    assert data["status"] == "SUCCEEDED"
    assert data["progress"] == 100
    assert data["finishedAt"] == FINISHED_AT_ISO
    assert data["errorCode"] is None, "SUCCEEDED 不得带 errorCode"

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
    `TaskResult.required` **之外**（`openapi.yaml:789`）。故实现 MUST NOT 把
    "结果页还没落库"报成 5xx——那会让前端把可重试的轮询读成服务故障。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )

    response = _get(api_client, task_id)

    assert response.status_code == 200, f"缺少结果行不该是 5xx：{response.text[:300]}"
    assert response.json()["data"]["result"] is None


def _assert_failed_task_reports_error_code(
    api_client: TestClient, sandbox_engine: Engine, *, error_code: str
) -> None:
    """**判据本体（参数化用）**：造一个 `FAILED` + `error_code=<入参>` 的任务并断言三件事。

    判据本体与"喂哪一档"分开：两档跑的是**逐字同一份断言**
    （若只把断言抄两遍，抄件与真判据各自演化，第二条就与第一条无关了）。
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
    assert data["errorCode"] == error_code, (
        f"errorCode 与库里的列值不符（收到 {data['errorCode']!r}，库里是 {error_code!r}）"
    )
    assert isinstance(data["errorCode"], str), (
        f"errorCode 必须是字符串（openapi.yaml:813），该档收到 {error_code} 的 "
        f"{type(data['errorCode']).__name__}"
    )
    assert data["finishedAt"] == FINISHED_AT_ISO
    assert data["result"] is None, "FAILED 时 result 为空（openapi.yaml:806）"


@pytest.mark.parametrize("error_code", ["4003", "5002"])
def test_failed_task_reports_error_code_as_a_string(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock, error_code: str
) -> None:
    """第 20 条（**参数化**）：手工置为 `FAILED` → `errorCode` 是**字符串**，`result` 为空。

    ## 为什么两档都要跑（`4003` 与 `5002`）

    `openapi.yaml:813` 逐字 `type: string`（`example: "4003"`），而它上游的
    `er.md` §6.1 L294 是 `varchar(16)`；验收句点名的那两个码正是
    **`4003`（通道失败已转人工）** 与 **`5002`（依赖超时）**。
    两档同时覆盖是为了挡住一种"看起来对"的实现：把 `errorCode` 按**数字**渲染
    （`int(row.error_code)`）——只测一档时，若那一档恰好被某种格式化路径"兜"对了，
    判据仍会绿；两档都在 ⇒ 判据读的是**列值本身**的形状，而不是某一个具体码。

    `result` 仍为 `None`（`openapi.yaml:806` 逐字「`FAILED` 时为空」）：即使库里恰好留了
    一行结果，失败任务也 MUST NOT 把它返回——"有结论"与"任务成功"是两件事。
    """
    _assert_failed_task_reports_error_code(api_client, sandbox_engine, error_code=error_code)


def test_unknown_task_id_is_404_with_code_3006(
    api_client: TestClient, clock: _Clock
) -> None:
    """第 21 条：不存在的 `taskId` → `404` + `3006`（`openapi.yaml:140-141`）。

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

#: 真 `service/task/query.py` 的路径（三次 Task 7 自证与快照白名单自证都从这里读源码）。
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
# 本组已抓出四条"恒真假绿"（自证的断言对象是**测试自己写的代码**），故每条新判据都配一份
# 内存变异自证，三段齐全：**变异真的生效** + **阳性对照**（未变异的那一份 MUST NOT 被判红）
# + **同一份判据判红**（且红在该红的那一条上）。
#
# 变异手法与 `_mutant_query_module` / `test_ocr_pipeline.py` 的 `_mutant_module` 同一取向：
# 在**真源码**上做一处字符串替换、在内存里 `compile`+`exec`，**文件从不被写**
# （"改 src/ + finally 还原"一旦被打断就把变异体留在工作树里）。
#
# **一处必须写清的边界**（本项目"变异只影响下游"的教训）：内存变异模块**不会**自动
# 替换已经在 `sys.modules` 里的真模块，故：
#   - 走**同步 service 路径**的自证（分片月、bool 转换）直接拿变异模块的 `load_task_result`
#     调一次，判据函数喂的是**变异体的产物**；
#   - 走**HTTP 路由**的自证（归属判定）必须再用 `monkeypatch.setattr` 把变异模块里的
#     `load_owned_task` 换进 `aicore.api.tasks`（路由在那个模块的全局命名空间里查名字，
#     故运行期查找会命中替换后的那一份）——这正是"变异要真的落在被测路径上"。
# ---------------------------------------------------------------------------

#: 变异体的模块名（`sys.modules` 里的临时条目，用完即撤）。
_MUTANT_QUERY_MODULE_TASK7 = "dsh_task7_mutant_query"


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

    ## 变异怎么造（内存变异，文件从不被写）

    直接改库造不出这个场景：`load_owned_task` 也用 `task_id` 定位月表，
    改 `created_at` 之后读到的还是同一行（月份由 `task_id` 决定）。
    故把 `task_month_of` 换成一个返回**另一个月**的实现——这正是"脏数据"在自检那一步的样子。

    三段：① 变异真的生效（`pytest.raises` 命中且文案点明月份）；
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

    ## 这条同时钉住"结果真的进了 pydantic"

    `OcrResult.confidence: float`（必填）在 **api 层**还有同一道约束，故 `5000` 这个结果
    说明映射产物**真的经过了响应模型**：一个"service 返回什么就原样发什么"的实现会回
    `200` + 缺键的对象（那是契约违规，却会一路绿灯）。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )
    broken = {**JULY_RESULT, "fields": [{"fieldName": "有效期至", "value": "2027-01-01"}]}
    _insert_result_row(
        sandbox_engine, task_id=task_id, physical_table="ocr_result_202607", sample=broken
    )

    response = _get(api_client, task_id)

    assert response.status_code == 500, (
        f"结果行不合契约应炸成内部错误，实际 {response.status_code}：{response.text[:300]}"
    )
    assert response.json()["code"] == 5000
    assert "2027-01-01" not in response.text, (
        f"内部错误的响应体不该回显结果内容（spec.md:35 同一条口径）：{response.text[:200]}"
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
