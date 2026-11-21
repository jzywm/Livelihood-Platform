"""AC-M1.11「OCR 结果可追溯」的**真 MySQL** 取证（Task 9 / `tasks.md` 5.8）+ 4.9 的字面判据。

## 本文件证明什么（默认段证明不了的那一段）

`tasks.md:107` 逐字：「任务可追溯至所用通道 / 模型版本 / Prompt 版本 / 阈值快照，且能回溯到
纠错留痕；验证：以一次完整 OCR 任务取证（**任务 → 结果 → 血缘 → 纠错记录**）四段可串联」。

四段的落点与读法：

| 段 | 落点 | 本文件的读法 |
|---|---|---|
| ① 任务 | `ai_task_YYYYMM` | 真路由**写入** + **裸表**读回那一行 |
| ② 结果 | `ocr_result_YYYYMM`（同月同分片） | 生产读路径 `OcrRepo.get_by_id`（带 `ShardKey`，R1） |
| ③ 血缘 | `ai_task.model_meta` | 库行上的**键集合恰好**等于**现读** `er.md` §6.1 的那五个 |
| ④ 纠错记录 | `ocr_correction_YYYYMM` | `CorrectionRepo.insert` + `list_by_task` |

① 的**读法**（2026-09-21 依复审 N-3 更正）：收窄是**写入侧**的事，读侧按 `:311-320` 的自陈
直接读表（不经仓储）。④ 的外键逐字：`fk_ocr_correction_task_<YYYYMM>`（`ON DELETE RESTRICT`）
⇒ "插得进就证明同分片"是**数据库**给的，不是断言给的（见复审 M-6）。

### 🔴 第四段的生产者在 M1 **不存在**（如实登记，MUST NOT 读成已闭环）

`tasks.md:6.1` 的缺口登记已定档：`ocr_correction` 在 `services/aicore/docs/openapi.yaml`
里**没有任何接口**，契约里唯一写"人工复核结论"的是 **M2 的**
`POST /aicore/vision/reviews/{reviewId}/verdict`（`openapi.yaml` 的该 path 响应段；
2026-09-21 依复审 N-1 更正，原引 `:353-356` 是上一个响应的 `schema/example`）
⇒ **M1 的接口清单里没有人工核验结果的写入口**。

故第四段在本文件里是**测试数据驱动**的（与第 4 组 `handlers={}` 同形）：
它证明的是「**四段可串联**（数据模型、外键、查询能力就位）」，
**不**证明「人工核验回流已可用」。若要让它进生产，落点在 `tasks.md:6.1` 的两条分支
（补 M1 写入口 —— 先改契约再改代码；或按"机制 + 结构性断言 + 测试驱动"验收）。

**MUST NOT** 为此私自给 `openapi.yaml` 加接口或响应字段（它是接口唯一可手改源）。

## 为什么是"手推一轮"而不是让 lifespan 的执行器去跑

`main.py` 只在 `env != "test"` 时装配执行器；而 `env="dev"` 装配出来的图像源是
**空的进程内替身**（`InMemoryImageSource()`，注册表为空）⇒ 真实提交必然在取图处 `4003`
（该部署形态由 `main.py` 的 WARNING 明示，裁定 R27）。本文件要的是**一条能跑完的链路**，
故与 `tests/api/test_ocr_pipeline.py` 同一取向：用例自己装**真 `OcrTaskHandler`**，
放进**真 `TaskRunner`** 手动驱动一轮。

**如实登记的边界**：故本文件证明的是「受理（真路由）→ 执行器（真 `execute`）→ 处理器
（真 `handle`）→ 真 MySQL」这条链路，**不是**"组合根装配的执行器在 dev 环境里能跑通"——
后者在没有真实 OSS 取图的 M1 里必然 `4003`（同 `tasks.md` 的既有登记）。

## 数据卫生

本文件用**自己的账号** `ACCOUNT_ID`，前置与收尾各删一次**本月**表里属于它的行
（与 `test_submit_mysql.py` 同口径；**不 DROP 表**——同一天可能有别的进程在用同一张月表）。
"""

from __future__ import annotations

import io
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from sqlalchemy import select

from aicore.api.deps import ACCOUNT_ID_HEADER
from aicore.api.ocr import IDEMPOTENCY_KEY_HEADER
from aicore.core.idgen import new_id
from aicore.core.lease import InMemoryLockStore
from aicore.core.task_runner import RunnerConfig, TaskRunner, cpu_pool
from aicore.provider.mock import MockOcrProvider
from aicore.repository.base import ShardKey, physical_table
from aicore.repository.correction_repo import CorrectionRepo
from aicore.repository.models import OcrCorrection
from aicore.repository.ocr_repo import OcrRepo
from aicore.repository.session import EngineFactory
from aicore.repository.sharding import ensure_month_tables
from aicore.repository.task_lease_store import SqlTaskLeaseStore
from aicore.service import ocr_service as ocr_service_module
from aicore.service.desensitize import (
    DECLARATION_KEY,
    DeclaredRegionDetector,
    InMemoryImageSource,
    InProcessImageSink,
)
from aicore.service.ocr_service import OcrTaskHandler
from aicore.service.task.confidence import (
    MODEL_META_THRESHOLDS_KEY,
    confidence_thresholds,
)
from aicore.service.task.registry import REGISTRY
from tests.conftest import SpyOcrProvider, integration_settings
from tests.support.er_doc import model_meta_keys_from_er_md

pytestmark = pytest.mark.integration

#: 本文件专属账号：清理与断言都按它取范围（MUST NOT 碰别的用例的行）。
ACCOUNT_ID = "acc_it_ocr_pipeline_9"
#: 另一个账号（越权判据的"非持有人"）。
OTHER_ACCOUNT_ID = "acc_it_ocr_pipeline_9_other"

IMAGE_KEY = "cert/oss/it/9/traceable.png"
DOC_TYPE = "BUSINESS_LICENSE"
SCENE = "CERT_RENEWAL"
#: 脱敏声明（`service/desensitize.py` 的 M1 进程内替身按它判断"有没有敏感区域"）。
DECLARATION = "face:2,2,5,5"

#: `er.md` 的落点（血缘键集合的**权威来源**，现读；不写绝对路径）。
ER_MD = Path(__file__).resolve().parents[2] / "docs" / "er.md"
#: 契约的落点（`OcrField` / `MatchResult` 的**权威来源**，现读；与上面的 `ER_MD` 同口径）。
OPENAPI = Path(__file__).resolve().parents[2] / "docs" / "openapi.yaml"


def _contract_schema(openapi: Path, name: str) -> dict[str, Any]:
    """现读 `docs/openapi.yaml` 的一个 `components.schemas` 条目（缺文件 / 坏 YAML 时**立刻抛**）。

    边界：本助手**只提供现读**、不声称契约正确性——契约本身的正确性由
    `tests/api/test_ocr_contract.py` 的四条判据承担；这里要的是「段② 的期望值不抄常量」。
    """
    document = yaml.safe_load(openapi.read_text(encoding="utf-8"))
    assert isinstance(document, dict), f"{openapi} 的解析结果不是映射：{type(document).__name__}"
    schema = document["components"]["schemas"][name]
    assert isinstance(schema, dict), f"{openapi} 的 {name} 不是映射：{type(schema).__name__}"
    return schema


def _ocr_field_keys(openapi: Path) -> frozenset[str]:
    """段② 里**必须恰好**存在的契约键（现读 `OcrField.properties`，逐字 camelCase）。"""
    schema = _contract_schema(openapi, "OcrField")
    keys = frozenset(schema["properties"])
    # 自检：`required` 与 `properties` 不一致就说明契约形态变了，本判据的期望值必须重新审。
    required = frozenset(schema["required"])
    assert keys == required, (
        f"{openapi} 的 OcrField：properties={sorted(keys)} 与 required={sorted(required)} "
        f"不一致——契约形态变了，段② 的键集合判据要先人工核对"
    )
    return keys


def _validity_values(openapi: Path) -> frozenset[str]:
    """`ocr_result.validity` 的契约枚举（现读 `MatchResult.properties.validity.enum`）。"""
    schema = _contract_schema(openapi, "MatchResult")
    values = schema["properties"]["validity"]["enum"]
    return frozenset(values)


#: 本月（提交侧用墙钟算分片月，故前置建表/清理按它取范围）。
#: **已知边界（2026-09-21 依复审 N-4 登记并加固）**：分片月有**两个来源** —— 这里的
#: `DRILL_MONTH`（import 期墙钟）与任务号内嵌的月 `_month_of(task_id)`。一次运行若跨过月末
#: 零点（import 在旧月、提交在新月），`mysql_tables` 的前置打的是**旧月**表。加固：
#: ① 读行/计数一律按**任务月**（`_rows_for_idem_key(month=…)`）；② 驱动前按**任务月**
#: 兜底 `_ensure_month_tables(factory, month)`。故判据本身不依赖两处月份相同。
#: **残留（如实登记）**：`mysql_tables` 的**收尾清理**仍只按 `DRILL_MONTH` ⇒ 跨月零点那一次运行
#: 可能在自己的账号下留一行旧月残行。它不影响任何判据（每个用例的幂等键都是随机新值、读行按任务月
#: 且限定自己的账号），故按"已知边界"登记而不是把夹具改成动态月（那会牵动 `mysql_tables` 的签名）。
_RUN_NOW = datetime.now(UTC)
DRILL_MONTH = f"{_RUN_NOW:%Y%m}"

#: 段② 的两组契约期望值：**现读** `openapi.yaml`（2026-09-21 依复审 M-5 改——
#: 此前是抄来的常量，与本文件"血缘键现读 er.md"的口径不一致；契约正确性仍由
#: `tests/api/test_ocr_contract.py` 守，这里只是**不重复抄**）。
_VALIDITY_VALUES = _validity_values(OPENAPI)
_OCR_FIELD_KEYS = _ocr_field_keys(OPENAPI)


# ---------------------------------------------------------------------------
# 夹具
# ---------------------------------------------------------------------------
@pytest.fixture
def mysql_tables(integration_engine_factory: EngineFactory) -> Iterator[EngineFactory]:
    """真 MySQL：确保**本月**三张分片表存在，并清掉本文件自己账号的行（前置 + 收尾各一次）。

    表**不 DROP**（同 `test_submit_mysql.py` / `test_runner_redis.py` 的理由：
    同一天可能有别的进程正在用同一张月表；DDL 是 `CREATE TABLE IF NOT EXISTS`，幂等）。

    跨月零点窗口的**按需保障**见 `_ensure_month_tables()`（驱动前按任务月兜底）
    与 `DRILL_MONTH` 处的边界登记。
    """
    factory = integration_engine_factory
    _ensure_month_tables(factory, DRILL_MONTH)
    _purge_own_rows(factory)
    yield factory
    _purge_own_rows(factory)


def _ensure_month_tables(factory: EngineFactory, month: str) -> None:
    """确保 `month` 的三张分片表存在（幂等；**不删任何行**）。

    **为什么还要按"任务自己那个月"补一次**（2026-09-21 依复审 N-4 加固）：
    分片月只能来自任务自己（`_month_of`），而 `DRILL_MONTH` 是 import 期的墙钟。
    一次运行若跨过月末零点，两者会不同 ⇒ 旧写法只建了旧月表，提交落到新月表时表可能还不存在。
    本助手只建表、**不清行**（清理会把此刻已落库的那条任务行删掉）。
    """
    with factory.write_session() as session:
        ensure_month_tables(session.connection(), month)


def _purge_own_rows(factory: EngineFactory, *, month: str = DRILL_MONTH) -> None:
    """删掉 `month` 月表里属于 `ACCOUNT_ID` 的行（**只碰自己的账号**）。

    `ocr_correction` 有指向同月 `ocr_result` 的外键（`ondelete=RESTRICT`），
    故先删纠错、再删结果、最后删任务。
    """
    with factory.write_session() as session:
        corrections = physical_table("ocr_correction", month)
        results = physical_table("ocr_result", month)
        tasks = physical_table("ai_task", month)
        own_task_ids = [
            row[0]
            for row in session.execute(
                select(tasks.c.task_id).where(tasks.c.account_id == ACCOUNT_ID)
            ).all()
        ]
        if own_task_ids:
            session.execute(
                corrections.delete().where(corrections.c.task_id.in_(own_task_ids))
            )
            session.execute(results.delete().where(results.c.task_id.in_(own_task_ids)))
        session.execute(tasks.delete().where(tasks.c.account_id == ACCOUNT_ID))


@pytest.fixture
def ocr_client(
    mysql_tables: EngineFactory, monkeypatch: pytest.MonkeyPatch
) -> Iterator[TestClient]:
    """经**真组合根 + 真 MySQL** 的 API 客户端（`env="test"` ⇒ 不装配执行器）。

    与 `test_submit_mysql.py::mysql_api_client` 同一手法：`create_app()` + 真 lifespan，
    再把 `app.state.engine_factory` 换成真 MySQL 的工厂——身份依赖、会话装配、
    写后立即读、信封与异常处理四条链路都是真的，只有"引擎指向哪个库"不同。
    """
    from aicore.main import create_app

    settings = integration_settings(env="test")
    monkeypatch.setattr("aicore.main.get_settings", lambda: settings)
    app = create_app()
    with TestClient(app) as client:
        app.state.engine_factory = mysql_tables
        yield client


# ---------------------------------------------------------------------------
# 造图 / 读行 / 驱动一轮
# ---------------------------------------------------------------------------
def _png_with_declared_region(declaration: str) -> bytes:
    """造一张**真 PNG**，并以 `tEXt` 块写入脱敏声明。

    与 `test_desensitize.py` / `test_ocr_pipeline.py` 的造图助手同口径：M1 的检测器
    读的是**文件里的声明**，故"有没有敏感区域"是文件事实，被测实现必须真的解码后读出来。
    """
    from PIL import Image
    from PIL.PngImagePlugin import PngInfo

    image = Image.new("RGB", (20, 20), "white")
    buffer = io.BytesIO()
    pnginfo = PngInfo()
    pnginfo.add_text(DECLARATION_KEY, declaration)
    image.save(buffer, format="PNG", pnginfo=pnginfo)
    return buffer.getvalue()


def _new_source() -> InMemoryImageSource:
    """只登记本文件那一张图的图像源（M1 的进程内替身，逐用例新建）。"""
    source = InMemoryImageSource()
    source.register(image_key=IMAGE_KEY, image=_png_with_declared_region(DECLARATION))
    return source


def _month_of(task_id: str) -> str:
    """`task_id` 内嵌的创建月（`er.md` §5.4：`task_` + `YYYYMM` + UUID hex）。

    分片月**只从任务自己来**：本文件不去猜"现在是几月"（跨月边界跑测试时，
    猜出来的月份会让读行打到一张没有那张表的月表上）。
    """
    month = task_id[len("task_") : len("task_") + 6]
    assert month.isdigit() and month.startswith("20") and len(month) == 6, (
        f"任务号 {task_id!r} 里取不到创建月（er.md §5.4 的形态）：拿到 {month!r}"
    )
    return month


def _scan_now(month: str) -> datetime:
    """`list_claimable(now=...)` 用的时刻：**该月内**的任意时刻（它只用 `now` 现算月份）。"""
    return datetime(int(month[:4]), int(month[4:]), 1, tzinfo=UTC)


def _make_handler(
    *,
    factory: EngineFactory,
    settings: Any,
    provider: Any,
    source: Any,
    sink: Any,
    handler_cls: type[OcrTaskHandler] = OcrTaskHandler,
) -> OcrTaskHandler:
    """按真 `OcrTaskHandler` 的参数表装一个处理器（本文件里唯一的构造点）。

    为什么在测试侧构造而不是从组合根取：`env="test"` 下组合根**不装配**处理器；
    `env="dev"` 装出来的那个图像源是**空替身**（见模块 docstring）⇒ 拿不到能跑完的链路。
    被测的仍是**同一份 `handle()`**（`tests/api/test_ocr_pipeline.py` 同一条口径）。

    `handler_cls` 只服务**判别力自证**：它是同一份真源码的内存变异体
    （`_mutant_ocr_service_module`），不是第二份实现。
    """
    return handler_cls(
        factory=factory,
        provider=provider,
        source=source,
        detector=DeclaredRegionDetector(),
        sink=sink,
        cpu_pool=cpu_pool(max_workers=1),
        settings=settings,
        clock=lambda: datetime.now(UTC),
    )


def _submit(client: TestClient, *, idempotency_key: str | None = None) -> str:
    """提交一个任务并返回任务号（`Idempotency-Key` 显式给或不给）。"""
    headers = {ACCOUNT_ID_HEADER: ACCOUNT_ID}
    if idempotency_key is not None:
        headers[IDEMPOTENCY_KEY_HEADER] = idempotency_key
    response = client.post(
        "/aicore/ocr",
        json={"imageKey": IMAGE_KEY, "docType": DOC_TYPE, "scene": SCENE},
        headers=headers,
    )
    assert response.status_code == 202, (
        f"受理失败（{response.status_code}）：{response.text[:300]}"
    )
    task_id: str = response.json()["data"]["taskId"]
    return task_id


async def _drive_one_round(
    factory: EngineFactory, handler: OcrTaskHandler, *, task_id: str
) -> None:
    """用**真 `TaskRunner`** 把**指定那一条**任务执行一轮。

    不调 `runner.run_once()`：那会领当月表里**第一条** `PROCESSING` 的行
    （可能是别的用例/别的进程留下的），而本文件要判的就是"这一条"。
    取出自己那一条之后的 `acquire` + `execute` 与执行器内部的顺序逐字相同
    （`claim_once` = `list_claimable` + 逐个 `acquire`）。

    `max_retries=0`：处理器一旦失败就落终态（而不是 requeue + 退避），
    于是判据失败时现场是"结果行不存在 + 任务 FAILED"，而不是"等下一轮重试"。
    """
    store = SqlTaskLeaseStore(factory)
    locks = InMemoryLockStore()
    runner = TaskRunner(
        store=store,
        locks=locks,
        handlers={"OCR": handler},
        policies=dict(REGISTRY),
        config=RunnerConfig(lease_ms=30_000, max_retries=0, concurrency_limit=1),
    )
    try:
        month = _month_of(task_id)
        # 按**任务自己那个月**兜底建表（**不清理**：此刻本用例的任务行就在这个月表里，
        # 清理会把刚要驱动的行删掉）。跨月零点窗口下 `mysql_tables` 的前置打的是 import 期
        # 那个月，这一步保证提交实际落到的月表一定存在（2026-09-21 依复审 N-4）。
        _ensure_month_tables(factory, month)
        claimable = store.list_claimable(limit=50, now=_scan_now(month))
        claimed = next((task for task in claimable if task.task_id == task_id), None)
        assert claimed is not None, (
            f"没有领到 {task_id}（可领取：{[t.task_id for t in claimable]}）："
            f"受理那一步没落行，或它已经被执行过"
        )
        claim = await locks.acquire(task_id, lease_ms=runner.config.lease_ms)
        assert claim is not None, f"租约取不到（{task_id}）：本夹具无法继续驱动"
        await runner.execute(claimed, claim=claim)
    finally:
        await runner.aclose()


def _task_row(factory: EngineFactory, task_id: str) -> dict[str, Any]:
    """按 `task_id` 内嵌的月份读 `ai_task_<month>` 那一行（**裸表**，不经仓储的收窄）。"""
    table = physical_table("ai_task", _month_of(task_id))
    with factory.primary_read_session() as session:
        row = (
            session.execute(table.select().where(table.c.task_id == task_id))
            .mappings()
            .first()
        )
    assert row is not None, f"`ai_task_{_month_of(task_id)}` 里没有 {task_id}"
    return dict(row)


def _shard_of(task_row: dict[str, Any]) -> ShardKey:
    """从**库行**算分片键：MySQL 的 `DATETIME(3)` 读回来是 naive，按 `er.md` §6 补 UTC。

    **为什么要补而不是直接传**：`ShardKey` 明确拒绝 naive datetime
    （`sharding.py::shard_month_of` naive 分支：猜时区会静默跨月错片）。本文件读的是**真库**的行，
    而 `er.md` §6 的通用约定逐字是「UTC 存储」⇒ 补上 UTC 是**读回侧的既定口径**，不是猜。
    """
    created_at = task_row["created_at"]
    assert isinstance(created_at, datetime), (
        f"`created_at` 不是 datetime（{type(created_at).__name__}）：本助手的前提不成立"
    )
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=UTC)
    return ShardKey(account_id=ACCOUNT_ID, created_at=created_at)


def _result_row(factory: EngineFactory, task_id: str) -> Any:
    """按分片键读回 `ocr_result_<month>` 那一行（**生产读路径**：`OcrRepo.get_by_id`）。"""
    shard = _shard_of(_task_row(factory, task_id))
    with factory.primary_read_session() as session:
        return OcrRepo().get_by_id(session, task_id, shard=shard)


def _result_task_ids(
    factory: EngineFactory, month: str, task_ids: list[str]
) -> list[str]:
    """`ocr_result_<month>` 里命中这批任务号的行（裸 SQL，用于"只有一行"的计数判据）。"""
    if not task_ids:
        return []
    table = physical_table("ocr_result", month)
    with factory.primary_read_session() as session:
        rows = session.execute(
            select(table.c.task_id).where(table.c.task_id.in_(task_ids))
        ).all()
    return [row[0] for row in rows]


def _rows_for_idem_key(
    factory: EngineFactory, idem_key: str, *, month: str
) -> list[dict[str, Any]]:
    """按 `(account_id, idem_key)` 读回 `month` 月表的行（**新会话**：走连接池的另一条连接）。

    **`month` 由调用方按任务号现算**（`_month_of`），MUST NOT 用 `DRILL_MONTH`：
    分片月只能来自任务自己，用 import 期的墙钟会在跨月零点窗口读到**另一张表**
    （2026-09-21 依复审 N-4）。
    """
    table = physical_table("ai_task", month)
    with factory.primary_read_session() as session:
        rows = (
            session.execute(
                table.select().where(
                    table.c.account_id == ACCOUNT_ID, table.c.idem_key == idem_key
                )
            )
            .mappings()
            .all()
        )
    return [dict(row) for row in rows]


# ---------------------------------------------------------------------------
# ① 主判据：AC-M1.11 的四段串联（真 MySQL、真分月表）
# ---------------------------------------------------------------------------
def _assert_four_segments_are_chained(
    factory: EngineFactory,
    task_id: str,
    *,
    frozen: dict[str, Any],
    identity: dict[str, Any],
    documented_keys: set[str],
) -> dict[str, Any]:
    """**AC-M1.11 的判据本体**：四段由 `task_id` 串起来，各段都从**库里**读回。

    每一条断言的消息都以 `段①/②/③/④` 开头——判别力自证要靠这个标记证明
    "红在该红的那一段上"（而不是别的断言先炸）。

    返回读到的四段事实（供用例打印成取证记录）。
    """
    # ---- 段① 任务 ----
    task_row = _task_row(factory, task_id)
    assert task_row["type"] == "OCR", f"段① 任务类型不是 OCR：{task_row['type']!r}"
    assert task_row["status"] == "SUCCEEDED", (
        f"段① 任务没有走到终态（status={task_row['status']!r}、"
        f"error_code={task_row['error_code']!r}）：执行那一段没跑通"
    )
    assert task_row["progress"] == 100 and task_row["finished_at"] is not None, (
        f"段① 终态应带 progress=100 与 finished_at：{task_row}"
    )
    assert task_row["input_json"] == {
        "imageKey": IMAGE_KEY,
        "docType": DOC_TYPE,
        "scene": SCENE,
    }, f"段① 受理载荷与请求不一致：{task_row['input_json']!r}"
    assert task_row["model_meta"] is not None, "段① 受理期没有冻结阈值快照"
    assert task_row["model_meta"].get(MODEL_META_THRESHOLDS_KEY) == frozen[
        MODEL_META_THRESHOLDS_KEY
    ], (
        f"段① 阈值快照不是受理期冻的那一份："
        f"{task_row['model_meta'].get(MODEL_META_THRESHOLDS_KEY)!r} != "
        f"{frozen[MODEL_META_THRESHOLDS_KEY]!r}"
    )
    shard = _shard_of(task_row)
    assert shard.month == _month_of(task_id), (
        f"段① 分片月与任务号内嵌的月份不一致：{shard.month} != {_month_of(task_id)}"
    )

    # ---- 段② 结果（同月同分片，走生产读路径） ----
    result = _result_row(factory, task_id)
    assert result is not None, (
        f"段② `ocr_result_{shard.month}` 里没有 {task_id} 的结果行："
        f"处理器没有写回，或写到了别的月表（分片月只能来自 task.created_at）"
    )
    assert result.fields_json, (
        f"段② `fields_json` 不能为空（契约 required）：{result.fields_json!r}"
    )
    for field in result.fields_json:
        assert set(field) == _OCR_FIELD_KEYS, (
            f"段② 字段键集合不是契约的 {sorted(_OCR_FIELD_KEYS)}：{field!r}"
            f"（键名是跨服务契约，逐字取自 openapi 的 OcrField）"
        )
    assert result.validity in _VALIDITY_VALUES, (
        f"段② `validity` 不在契约枚举里：{result.validity!r}"
    )
    # Q2-A：M1 拿不到申报类目 ⇒ `category_match` 诚实降级为假（不是"比对后不匹配"）。
    assert result.category_match in (False, 0), (
        f"段② `category_match` 应为假（Q2-A 的诚实降级）：{result.category_match!r}"
    )
    assert result.needs_manual_review in (True, False, 0, 1), (
        f"段② `needs_manual_review` 不是布尔列：{result.needs_manual_review!r}"
    )

    # ---- 段③ 血缘（库行上的键集合**恰好**等于 er.md §6.1，现读） ----
    model_meta = task_row["model_meta"]
    assert set(model_meta) == documented_keys, (
        f"段③ `ai_task.model_meta` 的键集合是 {sorted(model_meta)}，"
        f"而 er.md §6.1 记的是 {sorted(documented_keys)}——键集合必须**恰好**相等"
    )
    for key, expected in identity.items():
        if key == MODEL_META_THRESHOLDS_KEY:
            continue
        assert model_meta.get(key) == expected, (
            f"段③ `model_meta[{key!r}]` 是 {model_meta.get(key)!r}，"
            f"期望这次调用的通道身份 {expected!r}（执行期那一段没写回）"
        )
    assert model_meta[MODEL_META_THRESHOLDS_KEY] == frozen[MODEL_META_THRESHOLDS_KEY], (
        f"段③ 执行期把受理期冻的阈值快照覆盖掉了："
        f"{model_meta[MODEL_META_THRESHOLDS_KEY]!r} != {frozen[MODEL_META_THRESHOLDS_KEY]!r}"
    )

    # ---- 段④ 纠错记录（**测试数据驱动**：M1 无生产写入口，见模块 docstring / tasks.md:6.1） ----
    correction_id = new_id("cor")
    entity = OcrCorrection(
        correction_id=correction_id,
        task_id=task_id,
        field_name="validUntil",
        ai_value=result.fields_json[0]["value"],
        human_value="2030-12-31",
        confidence=Decimal("0.72"),
        corrected_by="王*员",
        corrected_at=datetime.now(UTC),
    )
    with factory.write_session() as session:
        # 这张表有一条指向**同月** `ocr_result_YYYYMM` 的物理外键
        # （`fk_ocr_correction_task_<YYYYMM>`，`ON DELETE RESTRICT`）⇒ 插得进就证明同分片。
        # 复审的变异实测：换成另一枚 task_id ⇒ 直接 `IntegrityError 1452`（同分片由 DB 强制）。
        CorrectionRepo().insert(session, entity, shard=shard)

    with factory.primary_read_session() as session:
        corrections = CorrectionRepo().list_by_task(
            session, task_id, shard=shard, limit=10, offset=0
        )
    assert [row.correction_id for row in corrections] == [correction_id], (
        f"段④ 按 `task_id` 读不回刚写的那条纠错留痕：{[r.correction_id for r in corrections]}"
    )
    # **四段由 task_id 串起来**——这就是 AC 的判据本体（不是四段各自存在）。
    assert {corrections[0].task_id, result.task_id, task_row["task_id"], task_id} == {task_id}, (
        f"段④ 四段的 task_id 不一致：correction={corrections[0].task_id!r}、"
        f"result={result.task_id!r}、task={task_row['task_id']!r}、受理={task_id!r}"
    )

    return {
        "段① 任务": {
            "task_id": task_row["task_id"],
            "type": task_row["type"],
            "status": task_row["status"],
            "progress": task_row["progress"],
            "physical_table": physical_table("ai_task", shard.month).name,
        },
        "段② 结果": {
            "task_id": result.task_id,
            "physical_table": physical_table("ocr_result", shard.month).name,
            "fields_json": result.fields_json,
            "validity": result.validity,
            "category_match": bool(result.category_match),
            "needs_manual_review": bool(result.needs_manual_review),
            "suggestions_json": result.suggestions_json,
        },
        "段③ 血缘": {
            "model_meta": model_meta,
            "documented_keys": sorted(documented_keys),
        },
        "段④ 纠错记录": [
            {
                "correction_id": row.correction_id,
                "task_id": row.task_id,
                "field_name": row.field_name,
                "ai_value": row.ai_value,
                "human_value": row.human_value,
                "confidence": str(row.confidence),
                "corrected_by": row.corrected_by,
                "physical_table": physical_table("ocr_correction", shard.month).name,
            }
            for row in corrections
        ],
    }


async def test_ocr_task_is_traceable_across_four_segments(
    ocr_client: TestClient, mysql_tables: EngineFactory
) -> None:
    """**AC-M1.11**：一次完整 OCR 任务，四段（任务 → 结果 → 血缘 → 纠错记录）可串联。

    链路（每一步都是**真**的）：受理（真路由 → 真 MySQL）→ 执行器（真 `execute`）→
    处理器（真 `handle`：读载荷 → 脱敏 → Mock 通道 → 落库 + 血缘写回）。

    前提先立（否则这条判据可能在测别的东西）：

    1. 受理期**确实**冻结了阈值快照 —— 期望值从提交接口的**同一个来源**
       （现场 `Settings` 经 `confidence_thresholds`）现算，不从被测实现反推；
    2. 执行期那次调用的通道身份来自**真 Mock 通道的 `model_meta()`**（`spy_provider` 透传）；
    3. 血缘的键集合来自**现读 `er.md` §6.1**（`tests/support/er_doc.py`），不是手抄的常量。

    第四段的边界见模块 docstring（M1 无人工核验写入口 ⇒ 测试数据驱动，MUST NOT 读成闭环）。
    """
    settings = ocr_client.app.state.settings
    frozen = {
        MODEL_META_THRESHOLDS_KEY: confidence_thresholds(
            high=float(settings.confidence_high),
            medium=float(settings.confidence_medium),
        )
    }
    provider = SpyOcrProvider(MockOcrProvider())
    identity = provider.model_meta()
    documented_keys = set(model_meta_keys_from_er_md(ER_MD))
    handler = _make_handler(
        factory=mysql_tables,
        settings=settings,
        provider=provider,
        source=_new_source(),
        sink=InProcessImageSink(),
    )

    task_id = _submit(ocr_client, idempotency_key=f"it-trace-{uuid.uuid4().hex}")
    await _drive_one_round(mysql_tables, handler, task_id=task_id)

    facts = _assert_four_segments_are_chained(
        mysql_tables,
        task_id,
        frozen=frozen,
        identity=identity,
        documented_keys=documented_keys,
    )
    # 取证记录（`pytest -s` 时可见，也是 evidence 文件里那段原始输出的来源）。
    print("\n=== AC-M1.11 四段取证（真 MySQL）===")
    for segment, payload in facts.items():
        print(f"{segment}: {payload}")
    assert provider.call_count == 1, (
        f"这次任务真的调用了通道 {provider.call_count} 次（期望 1）："
        f"四段取证的前提是「一次完整 OCR 任务」"
    )


# ---------------------------------------------------------------------------
# ② 字面判据：同键重提 ⇒ 不多任务、不多结果、不多一次 Provider 调用（4.9 / 5.1）
# ---------------------------------------------------------------------------
async def test_duplicate_submit_does_not_create_a_second_task_or_result(
    ocr_client: TestClient, mysql_tables: EngineFactory
) -> None:
    """`tasks.md` 4.9 的**字面**判据：「断言 **Provider 调用次数**不增加」。

    ## 它补的是哪一条（`tasks.md:51` 的缓期登记）

    4.9 的原文判据一直**没有落点**：M1 的受理路径根本不调 Provider，而验收句要的是
    "幂等重提时**真 Provider 调用计数**不增加"。本组处理器落地后可以真判了——
    但仓库里至今只有**等价形态**（`test_ocr_submit.py` 数的是**处理器**调用次数、
    `test_ocr_pipeline.py` 数的是**单任务**的通道次数）⇒ 本任务在这里补真
    （`tasks.md:51` 的"第 5 组处理器落地后 MUST 补"）。

    ## 判据（四条，缺一条就会被"吸收掉但答错"的实现蒙混过去）

    1. 第二次提交返回**原任务号**；
    2. 库里同键**只有一行** `ai_task`；
    3. `ocr_result_<month>` 里本用例的任务**只有一行结果**；
    4. **真通道调用计数 == 1**（第二次提交 + 一轮执行之后）——
       真实世界里每一次调用都是一笔费用。

    另加**阳性对照（尺子有刻度）**：换一个幂等键的第三次提交**确实**会新建一行
    ——否则"只有一行"可能只是"提交根本没写库"。
    """
    idem_key = f"it-idem-{uuid.uuid4().hex}"
    provider = SpyOcrProvider(MockOcrProvider())
    handler = _make_handler(
        factory=mysql_tables,
        settings=ocr_client.app.state.settings,
        provider=provider,
        source=_new_source(),
        sink=InProcessImageSink(),
    )

    first = _submit(ocr_client, idempotency_key=idem_key)
    # 前提：受理路径**一次都没调过**通道（这正是"字面判据没有落点"的原因——
    # 故"计数不增加"必须在**执行**之后才有意义）。
    assert provider.call_count == 0 and provider.calls == [], (
        f"受理就调用了通道（{provider.calls}）：受理与执行是两件事，"
        f"那说明本判据的落点变了（先复核受理路径）"
    )

    second = _submit(ocr_client, idempotency_key=idem_key)
    assert second == first, (
        f"同键重提返回了新任务号（{second!r} != {first!r}）：幂等失效"
    )
    rows = _rows_for_idem_key(mysql_tables, idem_key, month=_month_of(first))
    assert [row["task_id"] for row in rows] == [first], (
        f"同键重提在真库里留下了 {len(rows)} 行：{[r['task_id'] for r in rows]}"
    )

    await _drive_one_round(mysql_tables, handler, task_id=first)

    month = _month_of(first)
    assert _result_task_ids(mysql_tables, month, [first]) == [first], (
        f"结果表里本任务的行不是恰好一行：{_result_task_ids(mysql_tables, month, [first])}"
    )
    assert provider.call_count == 1, (
        f"真通道被调用了 {provider.call_count} 次（期望 1）："
        f"「幂等重提 ⇒ Provider 调用次数不增加」不成立——"
        f"每一次多出来的调用在真实世界里都是一笔费用（tasks.md:49-51）"
    )

    # ---- 阳性对照：换一个幂等键 ⇒ **确实**会新建一行（"只有一行"不是因为没写库） ----
    other_key = f"it-idem-other-{uuid.uuid4().hex}"
    third = _submit(ocr_client, idempotency_key=other_key)
    assert third != first, "换了幂等键却返回了同一个任务号（幂等键没有参与判定）"
    other_rows = _rows_for_idem_key(mysql_tables, other_key, month=_month_of(third))
    assert [row["task_id"] for row in other_rows] == [third], (
        f"换键的提交没有新建一行（{other_rows}）：本条判据的阳性对照不成立"
    )
    # 第三次提交也**没有**触发通道调用（受理不调通道）⇒ 计数仍是 1。
    assert provider.call_count == 1, (
        f"新键的那次提交把通道计数推到了 {provider.call_count}："
        f"受理路径不该发生外部调用"
    )


# ---------------------------------------------------------------------------
# ③ 越权：非持有人读同一个任务 ⇒ 403 / 2002，且不泄露结果内容
# ---------------------------------------------------------------------------
async def test_a_task_result_is_not_readable_by_another_account(
    ocr_client: TestClient, mysql_tables: EngineFactory
) -> None:
    """真 MySQL 上的越权判据：`spec.md:32-35`「返回 `2002` 且不泄露该任务的任何结果内容」。

    默认段（sqlite 沙盒）已有两条同口径判据（`test_task_poll.py`），本文件补的是
    **真库**这一段：确认那条归属判定在真 MySQL 的读路径上同样成立
    （沙盒的表是 `models.py` 的复制品，两者在"行到底读不读得到"上并非同源）。

    两半缺一不可：

    - **非持有人** ⇒ `403` + `2002`，且响应体里不出现结果字段的**取值**；
    - **持有人**（阳性对照）⇒ `200` + `code=0` —— 否则"一律 403"的实现也能满足上面那条。
    """
    provider = SpyOcrProvider(MockOcrProvider())
    handler = _make_handler(
        factory=mysql_tables,
        settings=ocr_client.app.state.settings,
        provider=provider,
        source=_new_source(),
        sink=InProcessImageSink(),
    )
    task_id = _submit(ocr_client, idempotency_key=f"it-owned-{uuid.uuid4().hex}")
    await _drive_one_round(mysql_tables, handler, task_id=task_id)

    result = _result_row(mysql_tables, task_id)
    assert result is not None, "前置不成立：任务没有结果行（越权判据失去对象）"
    sensitive_value = str(result.fields_json[0]["value"])
    assert sensitive_value, "前置不成立：结果字段的值是空的"

    owner = ocr_client.get(
        f"/aicore/tasks/{task_id}", headers={ACCOUNT_ID_HEADER: ACCOUNT_ID}
    )
    assert owner.status_code == 200 and owner.json()["code"] == 0, (
        f"持有人读自己的任务应 200/0（阳性对照），实际 {owner.status_code}：{owner.text[:200]}"
    )

    denied = ocr_client.get(
        f"/aicore/tasks/{task_id}", headers={ACCOUNT_ID_HEADER: OTHER_ACCOUNT_ID}
    )
    assert denied.status_code == 403, (
        f"跨账号应回 403（spec.md:32-35 要的正是与「不存在」区分开），"
        f"实际 {denied.status_code}：{denied.text[:200]}"
    )
    assert denied.json()["code"] == 2002, (
        f"跨账号的业务码应为 2002，实际 {denied.json().get('code')!r}"
    )
    assert sensitive_value not in denied.text, (
        f"越权响应里出现了结果字段的取值（{sensitive_value!r}）：{denied.text[:300]}"
    )


# ---------------------------------------------------------------------------
# ④ 主判据的判别力自证（真源码内存变异 + 真库）
# ---------------------------------------------------------------------------
#: 变异锚点：`service/ocr_service.py` 里"执行期通道身份合并写回"的那一行。
_LINEAGE_WRITEBACK_ANCHOR = (
    "    return {**(dict(existing_model_meta) if existing_model_meta else {}), **identity_meta}\n"
)
#: 变异形态：**执行期那一段完全不写回**（只保留受理期的阈值快照）。
#: 这正是"血缘缺四键"的真实退化形态（写回语句在、但内容只有第一段）。
_LINEAGE_WRITEBACK_MUTANT = (
    "    return dict(existing_model_meta) if existing_model_meta else {}  # 变异：执行期不写回\n"
)


def _mutant_ocr_service_module() -> Any:
    """把 `service/ocr_service.py` 整文件在内存里改一处，编译出变异模块（文件从不被写）。

    与 `tests/api/test_ocr_pipeline.py::_mutant_ocr_service_module` 同一手法，
    只是**变异的锚点不同**：那边去掉"剔除 `thresholds`"（空 dict 覆盖第一段），
    这边让**执行期那一段整体不写回**——本文件要判的是"四段里的第三段"，
    故退化形态取"第三段整段缺失"。

    **MUST NOT**「改 `src/` + `finally` 还原」：那条路一旦被打断就把变异体留在工作树里。
    """
    import types

    path = Path(ocr_service_module.__file__)
    source = path.read_text(encoding="utf-8")
    count = source.count(_LINEAGE_WRITEBACK_ANCHOR)
    assert count == 1, (
        f"变异锚点在 {path.name} 里出现 {count} 次（要求恰好 1 次）："
        f"{_LINEAGE_WRITEBACK_ANCHOR!r}——锚点漂了就必须先显式失败，"
        f"MUST NOT 静默变成「什么都没变」"
    )
    module = types.ModuleType("dsh_it_ocr_pipeline_lineage_mutant")
    module.__file__ = str(path)
    exec(  # 自证固定手法：变异体来自本次读入的真源码
        compile(
            source.replace(_LINEAGE_WRITEBACK_ANCHOR, _LINEAGE_WRITEBACK_MUTANT),
            str(path),
            "exec",
        ),
        module.__dict__,
    )
    return module


async def test_the_four_segment_criterion_discriminates(
    ocr_client: TestClient, mysql_tables: EngineFactory
) -> None:
    """**判别力自证**：执行期血缘不写回 ⇒ 同一份四段判据**必红在段③**。

    ## 三段（本组取向：内存变异自证，文件从不被写）

    ① **变异真的生效**（独立断言）：变异体的合并产物**只剩**受理期的 `thresholds`
       ——不是"判据红了所以变异生效了"；
    ② **阳性对照**：真实现跑完一次完整任务 ⇒ 四段齐全，判据本体**不抛**；
    ③ **红在该红的那一条**：变异体跑出的那一行喂给**同一份判据** ⇒ 必抛，
       且消息里的段标记是 `段③`（血缘）——不是段①/②/④先炸。
    """
    settings = ocr_client.app.state.settings
    frozen = {
        MODEL_META_THRESHOLDS_KEY: confidence_thresholds(
            high=float(settings.confidence_high),
            medium=float(settings.confidence_medium),
        )
    }
    provider = SpyOcrProvider(MockOcrProvider())
    identity = provider.model_meta()
    documented_keys = set(model_meta_keys_from_er_md(ER_MD))

    mutant_module = _mutant_ocr_service_module()
    # ① 变异真的生效：合并产物只剩受理期那一份。
    mutated_meta = mutant_module._merge_model_meta(dict(frozen), identity)
    assert set(mutated_meta) == {MODEL_META_THRESHOLDS_KEY}, (
        f"变异没有生效：变异体的合并产物是 {sorted(mutated_meta)}，"
        f"期望只有 {[MODEL_META_THRESHOLDS_KEY]}（本自证的前提不成立）"
    )

    # ② 阳性对照：真实现下四段齐全，判据本体不抛。
    good_task = _submit(ocr_client, idempotency_key=f"it-disc-good-{uuid.uuid4().hex}")
    await _drive_one_round(
        mysql_tables,
        _make_handler(
            factory=mysql_tables,
            settings=settings,
            provider=provider,
            source=_new_source(),
            sink=InProcessImageSink(),
        ),
        task_id=good_task,
    )
    _assert_four_segments_are_chained(
        mysql_tables,
        good_task,
        frozen=frozen,
        identity=identity,
        documented_keys=documented_keys,
    )

    # ③ 变异体跑一遍**真链路**，把它的库行喂给同一份判据 ⇒ 必红在段③。
    #    用变异模块的 `OcrTaskHandler`（同一份真源码 + 一处内存变异）：
    #    `_store` 里的 `_merge_model_meta` 是**模块级全局查找**，
    #    故这个类调用的就是变异后的合并函数。
    bad_task = _submit(ocr_client, idempotency_key=f"it-disc-bad-{uuid.uuid4().hex}")
    await _drive_one_round(
        mysql_tables,
        _make_handler(
            factory=mysql_tables,
            settings=settings,
            provider=SpyOcrProvider(MockOcrProvider()),
            source=_new_source(),
            sink=InProcessImageSink(),
            handler_cls=mutant_module.OcrTaskHandler,
        ),
        task_id=bad_task,
    )
    # ④ 反向对照：那一行的**段①/② 都在**（红的原因不可能是"任务没跑通"）。
    bad_row = _task_row(mysql_tables, bad_task)
    assert bad_row["status"] == "SUCCEEDED", (
        f"变异体那一行不是终态成功（{bad_row['status']!r}）："
        f"红的原因就不是「段③缺四键」，本自证不成立"
    )
    assert _result_row(mysql_tables, bad_task) is not None, (
        "变异体那一行没有结果（段②）——本自证要的是「只有段③缺」"
    )
    with pytest.raises(AssertionError, match="段③"):
        _assert_four_segments_are_chained(
            mysql_tables,
            bad_task,
            frozen=frozen,
            identity=identity,
            documented_keys=documented_keys,
        )
