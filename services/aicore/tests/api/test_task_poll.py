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
import sys
import types
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import Engine, text

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.api.tasks import DECLARED_STATUSES, TaskResult
from aicore.core import errors as errors_module
from aicore.core.idgen import new_id
from aicore.repository.models import AiTask
from aicore.service.task.query import TaskSnapshot, snapshot_of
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


def _set_task_columns(engine: Engine, task_id: str, **values: Any) -> None:
    """直接改库（不经接口、不经仓储）：造终态与「别人的账号」。"""
    assignments = ", ".join(f"{column} = :{column}" for column in values)
    with engine.begin() as conn:
        conn.execute(
            text(f"update ai_task_202607 set {assignments} where task_id = :task_id"),
            {**values, "task_id": task_id},
        )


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
    """
    task_id = _insert_task_row(sandbox_engine, account_id=ACCOUNT_ID, at=JULY)

    clock.now = OCTOBER
    response = _get(api_client, task_id)

    assert response.status_code == 200, (
        f"上月创建的任务在次月轮询失败（HTTP {response.status_code}）：{response.text[:300]}\n"
        f"分片月必须从 task_id 里解析（er.md §5.4 v1.3），MUST NOT 用当前时刻现算"
    )
    body = response.json()
    assert body["code"] == 0
    assert body["data"]["taskId"] == task_id
    assert body["data"]["status"] == "PROCESSING"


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
    engine: Engine, *, account_id: str, at: datetime, status: str = "PROCESSING"
) -> str:
    """往沙盒的 `ai_task_<at 所在月>` 直接插一行，返回 `task_id`。

    用 `at` 生成 `task_id`（月份内嵌其中）并写进**同一个月**的表——
    这样"行所在月"与"ID 里的月份"一致，正是生产上的不变式
    （`submit.py` 用同一个 `now` 同时算分片与 ID，见 `new_task` 的 docstring）。
    """
    task_id = new_id("task", at=at)
    with engine.begin() as conn:
        conn.execute(
            text(
                "insert into ai_task_202607 "
                "(task_id, account_id, idem_key, type, status, progress, "
                " error_code, model_meta, is_eval_sample, created_at, finished_at) "
                "values (:task_id, :account_id, null, 'OCR', :status, 0, "
                " null, null, 0, :created_at, null)"
            ),
            {"task_id": task_id, "account_id": account_id, "status": status, "created_at": at},
        )
    return task_id


def _openapi_task_result() -> dict[str, Any]:
    """**现读** `docs/openapi.yaml` 的 `TaskResult`（期望值 MUST NOT 抄成常量）。"""
    spec = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    schema: dict[str, Any] = spec["components"]["schemas"]["TaskResult"]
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


def test_succeeded_task_reports_progress_and_finished_at(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """第 19 条：手工置为 `SUCCEEDED` 的任务 → `progress=100`、`finishedAt` 非空。

    终态由 Task 4.7 的执行器写入，这里直接改库构造（见模块 docstring）。
    `result` 仍为 `None`：`OcrResult` 的装配归 Task 5.6（本任务只做回执骨架）。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine, task_id, status="SUCCEEDED", progress=100, finished_at=FINISHED_AT_TEXT
    )

    data = _get(api_client, task_id).json()["data"]

    assert data["status"] == "SUCCEEDED"
    assert data["progress"] == 100
    assert data["finishedAt"] == FINISHED_AT_ISO
    assert data["result"] is None, "OcrResult 的装配属 Task 5.6：本任务边界内 result 为空"
    assert data["errorCode"] is None, "SUCCEEDED 不得带 errorCode"


def test_failed_task_reports_error_code_as_a_string(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """第 20 条：手工置为 `FAILED` 且 `error_code='4003'` → `errorCode == "4003"`（**字符串**）。

    `openapi.yaml:813` 逐字 `type: string`；`er.md` §6.1 L294 的列也是 `varchar(16)`。
    两层都是字符串，故 MUST NOT 出现 `4003`（数字）——数字形状会让前端按码表查不到。
    """
    task_id = _submit(api_client)
    _set_task_columns(
        sandbox_engine,
        task_id,
        status="FAILED",
        error_code="4003",
        finished_at=FINISHED_AT_TEXT,
    )

    data = _get(api_client, task_id).json()["data"]

    assert data["status"] == "FAILED"
    assert data["errorCode"] == "4003"
    assert isinstance(data["errorCode"], str), "errorCode 必须是字符串（openapi.yaml:813）"
    assert data["finishedAt"] == FINISHED_AT_ISO
    assert data["result"] is None, "FAILED 时 result 为空（openapi.yaml:806）"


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
SNAPSHOT_WHITELIST: tuple[str, ...] = (
    "task_id",
    "task_type",
    "status",
    "progress",
    "error_code",
    "created_at",
    "finished_at",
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
    query_path = PROJECT_ROOT / "src" / "aicore" / "service" / "task" / "query.py"
    source = query_path.read_text(encoding="utf-8")
    anchor, replacement = _mutation_anchor_and_replacement()
    count = source.count(anchor)
    assert count == 1, (
        f"变异锚点在 service/task/query.py 里出现 {count} 次（要求恰好 1 次）：{anchor!r}——"
        f"锚点漂了就必须先修锚点，MUST NOT 让它静默变成'什么都没变'"
    )
    module = types.ModuleType(_MUTANT_QUERY_MODULE)
    module.__file__ = str(query_path)
    code = compile(source.replace(anchor, replacement), str(query_path), "exec")
    sys.modules[_MUTANT_QUERY_MODULE] = module
    try:
        exec(code, module.__dict__)
    finally:
        del sys.modules[_MUTANT_QUERY_MODULE]
    return module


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
