"""OCR 采纳（`POST /aicore/ocr/tasks/{taskId}/adopt`）与只读面用例（P-42 / P-48）。

三条判据：

1. **采纳持久化**：`adopted` / `adopted_at` 真的落 `ai_task`（不是进程内状态）；
2. **幂等**：重复采纳返回既有结论，`adopted_at` **不刷新**（契约逐字）；
3. **只读面同源**：`GET /aicore/tasks/{taskId}` 的 `adopted` / `adoptedAt` 与写接口一致，
   未采纳 / 非 OCR 时**缺省**（不是 `false` / `null`）。

任务行直接用仓储写进 sqlite 沙盒（`ai_task_202607`）：本用例验的是采纳与轮询两条路径，
OCR 执行链路的图像源是 M1 进程内替身（`main.py` 的 WARNING），不在本文件重复验证。
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.core.envelope import utc_iso
from aicore.core.idgen import new_id
from aicore.repository.base import ShardKey
from aicore.repository.models import AiTask
from aicore.repository.task_repo import TaskRepo

ACCOUNT_ID = "acc_adopt_owner"
OTHER_ACCOUNT_ID = "acc_adopt_other"

#: 沙盒有表的那个月（`tests/support/db_sandbox.py` 的 `ai_task_202607`）。
JULY = datetime(2026, 7, 15, 10, 30, tzinfo=UTC)
LATER = JULY + timedelta(hours=1)

TASK_MONTH = "202607"


class _Clock:
    """可注入时钟（`api/deps.py::get_now` 的替身）：第二次采纳用一个更晚的时刻。"""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock(api_client: TestClient) -> _Clock:
    holder = _Clock(JULY)
    api_client.app.dependency_overrides[get_now] = holder
    return holder


def _seed_task(
    engine: Engine,
    *,
    task_type: str = "OCR",
    status: str = "SUCCEEDED",
    account_id: str = ACCOUNT_ID,
    adopted: bool = False,
    adopted_at: datetime | None = None,
) -> str:
    """往沙盒月表写一行任务；返回 `task_id`（创建月 = 2026-07）。"""
    task_id = new_id("task", at=JULY)
    entity = AiTask(
        task_id=task_id,
        account_id=account_id,
        idem_key=None,
        input_json={
            "imageKey": "cert/oss/2026/07/adopt-fixture.jpg",
            "docType": "BUSINESS_LICENSE",
        },
        type=task_type,
        status=status,
        progress=100 if status != "PROCESSING" else 0,
        created_at=JULY,
        finished_at=None if status == "PROCESSING" else JULY,
        adopted=adopted,
        adopted_at=adopted_at,
    )
    with Session(engine) as session:
        TaskRepo().insert(session, entity)
        session.commit()
    return task_id


def _row(engine: Engine, task_id: str) -> dict[str, object]:
    """裸 SQL 读回该行（绕过被测代码的读路径）。"""
    with engine.connect() as conn:
        row = conn.execute(
            text(
                f"select task_id, adopted, adopted_at from ai_task_{TASK_MONTH} "
                "where task_id = :task_id"
            ),
            {"task_id": task_id},
        ).mappings().one()
    return dict(row)


def _adopt(client: TestClient, task_id: str, *, user: str = ACCOUNT_ID) -> object:
    return client.post(
        f"/aicore/ocr/tasks/{task_id}/adopt", headers={ACCOUNT_ID_HEADER: user}
    )


def _poll(client: TestClient, task_id: str, *, user: str = ACCOUNT_ID) -> object:
    return client.get(f"/aicore/tasks/{task_id}", headers={ACCOUNT_ID_HEADER: user})


def test_adopt_persists_the_conclusion_and_returns_the_contract_shape(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """第一次采纳：`200 + adopted=true + adoptedAt`，且两列真的落库。"""
    task_id = _seed_task(sandbox_engine)

    response = _adopt(api_client, task_id)

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["code"] == 0, body
    assert body["data"] == {
        "taskId": task_id,
        "adopted": True,
        "adoptedAt": body["data"]["adoptedAt"],
    }
    assert body["data"]["adoptedAt"].endswith("Z"), body["data"]["adoptedAt"]

    row = _row(sandbox_engine, task_id)
    assert int(row["adopted"]) == 1, row
    assert row["adopted_at"] is not None, "adopted=1 但 adopted_at 为空"
    persisted = datetime.fromisoformat(str(row["adopted_at"])).replace(tzinfo=UTC)
    assert utc_iso(persisted) == body["data"]["adoptedAt"], (
        f"响应时间与库里的首次采纳时间不一致：{body['data']['adoptedAt']} vs {persisted}"
    )


def test_repeated_adopt_returns_the_existing_conclusion_without_refreshing_time(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """幂等：第二次采纳（时钟已前进 1 小时）返回**同一个** `adoptedAt`，库内不刷新。"""
    task_id = _seed_task(sandbox_engine)

    first = _adopt(api_client, task_id)
    assert first.status_code == 200, first.text
    first_at = first.json()["data"]["adoptedAt"]

    clock.now = LATER
    second = _adopt(api_client, task_id)

    assert second.status_code == 200, second.text
    assert second.json()["data"]["adoptedAt"] == first_at, (
        "重复采纳刷新了 adoptedAt：契约要求『重复采纳不刷新』"
    )
    row = _row(sandbox_engine, task_id)
    assert utc_iso(
        datetime.fromisoformat(str(row["adopted_at"])).replace(tzinfo=UTC)
    ) == first_at


def test_unadopted_succeeded_task_can_be_adopted_then_re_adopted(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """「未采纳任务再采纳」：先确认初始为未采纳，采纳后再采纳仍返回首次结论。"""
    task_id = _seed_task(sandbox_engine)
    assert int(_row(sandbox_engine, task_id)["adopted"]) == 0

    first = _adopt(api_client, task_id)
    second = _adopt(api_client, task_id)

    assert first.status_code == 200 and second.status_code == 200
    assert first.json()["data"]["adopted"] is True
    assert second.json()["data"] == first.json()["data"]


@pytest.mark.parametrize("status", ["PROCESSING", "FAILED", "MANUAL_REVIEW"])
def test_non_succeeded_task_is_422_with_3007(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock, status: str
) -> None:
    """非 `SUCCEEDED` 一律 `422 + 3007`（契约该档逐字，**不是 409**）。"""
    task_id = _seed_task(sandbox_engine, status=status)

    response = _adopt(api_client, task_id)

    assert response.status_code == 422, response.text
    assert response.json()["code"] == 3007, response.text
    assert int(_row(sandbox_engine, task_id)["adopted"]) == 0, "被拒的采纳不得落库"


def test_non_ocr_task_is_422_with_3007(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    task_id = _seed_task(sandbox_engine, task_type="VISION_REVIEW")

    response = _adopt(api_client, task_id)

    assert response.status_code == 422, response.text
    assert response.json()["code"] == 3007, response.text


def test_cross_account_is_403_with_2002_and_does_not_write(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    task_id = _seed_task(sandbox_engine)

    response = _adopt(api_client, task_id, user=OTHER_ACCOUNT_ID)

    assert response.status_code == 403, response.text
    assert response.json()["code"] == 2002, response.text
    assert int(_row(sandbox_engine, task_id)["adopted"]) == 0, "越权请求不得产生写副作用"


def test_missing_task_is_404_with_3006(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    response = _adopt(api_client, new_id("task", at=JULY))

    assert response.status_code == 404, response.text
    assert response.json()["code"] == 3006, response.text


def test_malformed_task_id_is_400_with_1003(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    response = _adopt(api_client, "t_1")

    assert response.status_code == 400, response.text
    assert response.json()["code"] == 1003, response.text


def test_task_result_exposes_adoption_only_after_it_happens(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """只读面：未采纳时两字段**缺省**；采纳后与写接口同源。"""
    task_id = _seed_task(sandbox_engine)

    before = _poll(api_client, task_id)
    assert before.status_code == 200, before.text
    before_data = before.json()["data"]
    assert "adopted" not in before_data, before_data
    assert "adoptedAt" not in before_data, before_data

    adopted_at = _adopt(api_client, task_id).json()["data"]["adoptedAt"]

    after = _poll(api_client, task_id)
    assert after.status_code == 200, after.text
    after_data = after.json()["data"]
    assert after_data["adopted"] is True
    assert after_data["adoptedAt"] == adopted_at, "只读面与 adopt 写接口不同源"


def test_non_ocr_task_result_never_exposes_adoption(
    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
) -> None:
    """非 OCR 任务不返回采纳字段（即使库里意外有值）。"""
    task_id = _seed_task(
        sandbox_engine,
        task_type="VISION_REVIEW",
        adopted=True,
        adopted_at=JULY,
    )

    response = _poll(api_client, task_id)

    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert "adopted" not in data and "adoptedAt" not in data, data


def test_adopted_row_is_read_back_by_the_repository(
    sandbox_engine: Engine,
) -> None:
    """仓储侧正面证据：采纳后 `get_by_id` 读回的两列与写入值一致。"""
    task_id = _seed_task(sandbox_engine)
    with Session(sandbox_engine) as session:
        TaskRepo().mark_adopted(
            session,
            task_id,
            shard=ShardKey(account_id=ACCOUNT_ID, created_at=JULY),
            adopted_at=JULY,
        )
        session.commit()
        row = TaskRepo().get_by_id(
            session,
            task_id,
            shard=ShardKey(account_id=ACCOUNT_ID, created_at=JULY),
        )
    assert row is not None
    assert row.adopted is True
    assert row.adopted_at is not None
