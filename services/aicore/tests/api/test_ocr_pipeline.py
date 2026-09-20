"""OCR 编排处理器端到端用例（第 5 组 Task 3 / 计划 5.3）。

## 这一条链路此前**不存在**

`main.py` 注的是 `handlers={}`、`service/ocr_service.py` 是 1 行空壳，
故「受理落载荷 → 处理器读载荷 → 脱敏 → Mock 通道 → 落 `ocr_result`」在 M1 里
**一次都没有跑通过**。本文件的用例就是把它变成可执行的判据。
两条会自己过期的判据（`tests/api/test_confidence_grading.py::test_m1_has_no_ocr_handler_…`
与 `tests/integration/test_main_assembly.py` 的 `registered_handlers == ()`）
正是为这次接线准备的，本任务按它们的要求补齐。

## 为什么不能只跑 `api_client` 就完事

`env=test` 下组合根**不装配执行器**（`main.py:133`，默认段禁连 Redis 的离线保证），
故执行那一段必须由用例手推一轮。本文件用**真 `TaskRunner`**（真 store / 内存租约 /
真策略表）驱动**真处理器**（`OcrTaskHandler`）。**MUST NOT** 为测试给生产类加
"可替换引擎"入口（工单 §Step 3）。

## 夹具名与工单的两处差异（按现场实测登记）

1. 工单里的 `sandbox: SessionFactory` 在现场叫 **`sandbox_engine: Engine`**
   （`tests/conftest.py`），会话由用例自己开；
2. 工单里的 `handler_runner.run_one()` 在现场必须带 `now=`
   （沙盒只建了 2026-07 / 2026-08 两张月表，而执行器的墙钟是今天）——
   理由见 `RunnerHarness.run_one` 的 docstring，与 `test_ocr_submit.py` 显式传
   `now=JULY` 是**同一条**口径。

## 脱敏在这条链路上的前提（M1 的登记缺口，不是本文件的替身）

图像源 / 落点 / 检测器用的是 `service/desensitize.py` 里 M1 的进程内替身
（`InMemoryImageSource` / `InProcessImageSink` / `DeclaredRegionDetector`），
真实 OSS 与真实人脸检测在 M1 未接入（该模块 docstring 已逐条登记）。
故"这张图有没有敏感区域"在 M1 的形态就是**PNG 里有没有 `tEXt` 声明**
（`aicore_redactions`），本文件用真 PNG 字节构造两种形态。

## 失败断言为什么读"处理器抛出的异常对象"而不是"No. ai_task.error_code"

`OcrTaskHandler` 对 `4003` 是**可重试**类型（注册表 `OCR.retryable=True`），
故执行器拿到 4003 时的正常处置是 **requeue + 退避**（`task_runner.py:1164-1187`），
**不写** `error_code`——那是"重试还没走完"，不是"没有失败"。故"终码"必须从
**处理器抛出的那个异常对象**上读（夹具的 `_RecordingRunner` 就是这么记的），
而"执行器把它落成 FAILED + error_code"另有判据（`test_task_runner.py` /
`test_task_lease_store.py`）。本文件不重复那条，也不假装自己验了它。
"""

from __future__ import annotations

import inspect
import io
import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.core.config import get_settings
from aicore.core.errors import CHANNEL_FAILURE_CODE, AiCoreError
from aicore.core.lease import InMemoryLockStore
from aicore.core.task_runner import (
    ClaimedTask,
    RunnerConfig,
    TaskRunner,
    cpu_pool,
)
from aicore.provider.mock import MockFault, MockOcrProvider, MockScript
from aicore.provider.results import OcrField, ProviderIdentity, ProviderResult
from aicore.repository.base import ShardKey
from aicore.repository.ocr_repo import OcrRepo
from aicore.repository.task_lease_store import SqlTaskLeaseStore
from aicore.service import ocr_service as ocr_service_module
from aicore.service.desensitize import (
    DECLARATION_KEY,
    SINK_KEY_PREFIX,
    DeclaredRegionDetector,
    InMemoryImageSource,
    InProcessImageSink,
)
from aicore.service.ocr_service import OcrTaskHandler, _needs_manual_review
from aicore.service.task.registry import REGISTRY
from tests.conftest import RunnerHarness, SpyOcrProvider

#: 提交用的账号。
ACCOUNT_ID = "acc_ocr_pipeline"

#: 沙盒建了 `ocr_result_202607` 的那个月。**分片月的唯一来源是任务的 `created_at`**（R5），
#: 故这个常量同时是"受理时刻"与"结果落哪张表"的判据。
JULY = datetime(2026, 7, 15, 10, 30, tzinfo=UTC)
SHARD_JULY = ShardKey(account_id=ACCOUNT_ID, created_at=JULY)

#: 处理器用的"今天"（纯函数 MUST NOT 读时钟 ⇒ 由用例给出，R4/工单 §Step 5.6）。
TODAY = date(2026, 7, 15)

DOC_TYPE = "BUSINESS_LICENSE"
DECLARATION = "face:2,2,5,5"

#: 有脱敏声明的那张图（`face:2,2,5,5` 落在 20×20 画布内，与 `test_desensitize.py` 同形状）。
IMAGE_KEY_OK = "cert/oss/2026/07/ok.jpg"
#: **没有**脱敏声明的那张图 ⇒ 脱敏必失败（语义 1：检测不出敏感区域即失败）。
IMAGE_KEY_WITHOUT_DECLARATION = "cert/oss/2026/07/no-declaration.jpg"

#: R22 的固定文案（`spec.md`「图像不可辨识 ⇒ 转人工并提示重传」）。
#:
#: **刻意写成字面量**（需求原文），不从被测模块 import 常量再断言它——
#: 那是"断言对象是测试自己写的代码"的形态，本组已抓出多条这种恒真假绿。
RETRY_SUGGESTION = "图像不可辨识，建议重新上传"


class _FakeClock:
    """`get_now` 的替身：把受理时刻钉进沙盒有表的那个月（`test_ocr_submit.py` 同款）。"""

    def __init__(self, now: datetime) -> None:
        self.now = now

    def __call__(self) -> datetime:
        return self.now


@pytest.fixture
def clock(api_client: TestClient) -> _FakeClock:
    """钉住受理时刻（`app.dependency_overrides[get_now]`，不改生产代码、不 patch 函数）。"""
    holder = _FakeClock(JULY)
    api_client.app.dependency_overrides[get_now] = holder
    return holder


def _handler_now() -> datetime:
    """处理器的时钟：返回**带时区**的 `TODAY`（`clock().date()` 是处理器唯一的取时方式）。"""
    return datetime.combine(TODAY, time.min, tzinfo=UTC)


def _png_with_declared_region(declaration: str | None) -> bytes:
    """造一张真 PNG；`declaration=None` ⇒ 文件里**没有**脱敏声明。

    声明以 PNG 的 `tEXt` 块写入（`PngInfo.add_text`），故"有没有声明"是**文件里的事实**，
    被测实现必须真的解码后读出来——与 `test_desensitize.py` 的造图助手同口径。
    """
    from PIL import Image
    from PIL.PngImagePlugin import PngInfo

    image = Image.new("RGB", (20, 20), "white")
    buffer = io.BytesIO()
    if declaration is None:
        image.save(buffer, format="PNG")
    else:
        pnginfo = PngInfo()
        pnginfo.add_text(DECLARATION_KEY, declaration)
        image.save(buffer, format="PNG", pnginfo=pnginfo)
    return buffer.getvalue()


def _new_source(*, declaration: str | None) -> InMemoryImageSource:
    """造一个只登记一张图的图像源。

    **逐用例新建**（用例自己造，不共享夹具状态）：跨用例共享会让"A 登记的图"
    留在 B 用例里，判据就不再只依赖自己造的事实。
    """
    source = InMemoryImageSource()
    source.register(
        image_key=IMAGE_KEY_OK if declaration is not None else IMAGE_KEY_WITHOUT_DECLARATION,
        image=_png_with_declared_region(declaration),
    )
    return source


@pytest.fixture
def source() -> InMemoryImageSource:
    """主判据用的图像源（那张**有**脱敏声明的图）。"""
    return _new_source(declaration=DECLARATION)


@pytest.fixture
def sink() -> InProcessImageSink:
    """主判据用的进程内落点（用例断言"存进去的确实是脱敏后的字节"）。"""
    return InProcessImageSink()


def _make_handler(
    api_client: TestClient, *, provider: Any, source: Any, sink: Any, pool: Any
) -> OcrTaskHandler:
    """按真 `OcrTaskHandler` 的参数表装一个处理器（**唯一构造点**）。

    `pool` 在主判据里由 `handler_runner` 夹具给（**执行器自己那个池**），
    在 ②③④ 里由用例给（那三条要走自己造的执行器）。
    """
    return OcrTaskHandler(
        factory=api_client.app.state.engine_factory,
        provider=provider,
        source=source,
        detector=DeclaredRegionDetector(),
        sink=sink,
        cpu_pool=pool,
        settings=api_client.app.state.settings,
        clock=_handler_now,
    )


class _PoolLedger:
    """记下"处理器构造时实际收到的那个池"（由 `build_handler` 填、用例判）。

    它让"脱敏跑在执行器的池里"成为**可断言的事实**：`handler_runner` 夹具把
    `runner.executor` 传进构造器，而这里由**用例自己提供的**构造器记下同一个对象。
    """

    def __init__(self) -> None:
        self.received: list[Any] = []


@pytest.fixture
def handler_pool() -> _PoolLedger:
    """本用例的池账本（见 `_PoolLedger`）。"""
    return _PoolLedger()


@pytest.fixture
def build_handler(
    api_client: TestClient,
    source: InMemoryImageSource,
    sink: Any,
    handler_pool: _PoolLedger,
) -> Any:
    """交给 `handler_runner` 夹具的构造器（`(provider, cpu_pool) -> TaskHandler`）。

    返回的是 `_RecordingHandler` **包住真处理器**：包的是记录，不是行为
    （`handle` 逐字委托，异常原样上抛）。被执行的因此始终是产线那条 `handle()`。
    """

    def _build(provider: SpyOcrProvider, pool: Any) -> _RecordingHandler:
        handler_pool.received.append(pool)
        inner = _make_handler(
            api_client, provider=provider, source=source, sink=sink, pool=pool
        )
        return _RecordingHandler(inner)

    return _build


class _RecordingHandler:
    """包住真 `OcrTaskHandler` 的**记录代理**（不改行为：`handle` 逐字委托）。

    ## 为什么必须有它（而不是让夹具直接看执行器的异常）

    `TaskRunner.execute` 的契约是「处理器失败 → 分流成终态，**不重新抛出**」
    （`task_runner.py:632-669`），故用例拿不到那个 `AiCoreError`。
    而工单要断言的**终码**（`4003`）只存在于处理器抛出的那个对象上。

    记录点因此放在**紧贴真处理器**的位置：`handle` 里 `try/except AiCoreError`
    记下对象再 `raise`（**原样上抛，不吞不改**）。于是：

    - 记录的是真处理器真正抛出的对象（不是替身自己编的值）；
    - 执行器看到的行为逐字不变（同一个异常、同一个时刻）。

    `timeout_s()` 与其它成员一律透传给真处理器，故任务级超时的声明也还是产线那一份。
    """

    def __init__(self, inner: OcrTaskHandler) -> None:
        self._inner = inner
        #: 最近一次 `handle` 抛出的业务异常（`None` = 没抛过）。
        self.last_exception: AiCoreError | None = None

    def __getattr__(self, item: str) -> Any:
        return getattr(self._inner, item)

    async def handle(self, task: ClaimedTask) -> None:
        try:
            await self._inner.handle(task)
        except AiCoreError as exc:
            self.last_exception = exc
            raise



class _RecordingRunner(TaskRunner):
    """记录「处理器抛出的那个异常对象」的真执行器（**只加记录，不改被测行为**）。

    ## 为什么记录点必须在这里

    `execute` 的契约是「处理器失败 → 分流成终态，**不重新抛出**」
    （`task_runner.py:632-669`），故外面那一层拿不到异常对象。
    而工单要断言的是**终码**（`4003`），它只存在于处理器抛出的那个对象上
    （`AiCoreError.code`）。故在 `super().execute()` 之后从处理器实例上抄回来：
    记的是**处理器真正抛出**的对象，处理器也仍是产线那个类。

    语义边界（如实登记）：它证明「处理器抛了 4003」，**不**证明
    「执行器把它落成了 FAILED + error_code='4003'」——后者另有判据，本文件不重复。
    """

    #: 最近一次 `execute` 里处理器抛出的业务异常（`None` = 成功 / 被兜底改写）。
    failure: AiCoreError | None = None

    def reset(self) -> None:
        """清空记录（模块级可变状态必须逐用例清，否则会读到上一轮的残留值）。"""
        type(self).failure = None

    async def execute(self, claimed: ClaimedTask, *, claim: Any = None) -> None:
        self.reset()
        await super().execute(claimed, claim=claim)
        thrown = getattr(self._handlers.get(claimed.task_type), "last_exception", None)
        if isinstance(thrown, AiCoreError):
            type(self).failure = thrown


@dataclass
class _Rig:
    """用例自己驱动的执行器 + 它需要的三个件（逐用例新建，用完 `close()`）。"""

    runner: _RecordingRunner
    store: SqlTaskLeaseStore
    locks: InMemoryLockStore

    async def close(self) -> None:
        await self.runner.aclose()


def _make_rig(
    api_client: TestClient, *, provider: Any, source: Any, sink: Any
) -> _Rig:
    """造一个真执行器 + 真处理器（**与 `handler_runner` 夹具同形**，只是注入点由用例定）。

    不经夹具的理由是这几条用例要的输入形态（无声明图 / `empty` 故障 / 全 `None` 置信度 /
    `fields=None` / `provider=None`）与主判据不同，而夹具的构造器只接 `(provider, pool)`
    ——参数化夹具会让"用例到底注了什么"变得不可读。
    **被测对象仍然是同一个 `OcrTaskHandler`**，没有第二份等价实现。
    """
    store = SqlTaskLeaseStore(api_client.app.state.engine_factory)
    locks = InMemoryLockStore()
    runner = _RecordingRunner(
        store=store,
        locks=locks,
        handlers={
            "OCR": _RecordingHandler(
                _make_handler(
                    api_client,
                    provider=provider,
                    source=source,
                    sink=sink,
                    pool=cpu_pool(max_workers=1),
                )
            )
        },
        policies=dict(REGISTRY),
        config=RunnerConfig(lease_ms=30_000, max_retries=3, concurrency_limit=1),
    )
    return _Rig(runner=runner, store=store, locks=locks)


async def _drive_one(rig: _Rig) -> None:
    """领一轮并执行（无任务即断言失败——静默跳过会让用例变成假绿）。"""
    claimable = rig.store.list_claimable(limit=1, now=JULY)
    assert claimable, "沙盒里没有可领取的任务：受理那一步没落行"
    task = claimable[0]
    claim = await rig.locks.acquire(task.task_id, lease_ms=30_000)
    assert claim is not None, f"租约取不到（{task.task_id}）"
    await rig.runner.execute(task, claim=claim)


def _submit(api_client: TestClient, *, image_key: str, doc_type: str = DOC_TYPE) -> str:
    """提交一个任务并返回任务号（每次用**新的显式幂等键**，避免幂等命中）。"""
    response = api_client.post(
        "/aicore/ocr",
        json={"imageKey": image_key, "docType": doc_type},
        headers={
            ACCOUNT_ID_HEADER: ACCOUNT_ID,
            "Idempotency-Key": f"idem-ocr-{uuid.uuid4().hex}",
        },
    )
    assert response.status_code == 202, f"提交失败（{response.status_code}）：{response.text[:300]}"
    task_id: str = response.json()["data"]["taskId"]
    return task_id


def _result_row(engine: Engine, task_id: str) -> Any:
    """按分片键读回 `ocr_result_202607` 里那一行（R1：读取必须带分片键）。"""
    with Session(engine) as session:
        return OcrRepo().get_by_id(session, task_id, shard=SHARD_JULY)


def _task_status(engine: Engine, task_id: str) -> tuple[str, str | None]:
    """读 `ai_task_202607` 的 `(status, error_code)`（原始列，不经仓储的收窄）。"""
    with Session(engine) as session:
        row = session.execute(
            text("SELECT status, error_code FROM ai_task_202607 WHERE task_id = :tid"),
            {"tid": task_id},
        ).one()
    return str(row[0]), (None if row[1] is None else str(row[1]))


# ---------------------------------------------------------------------------
# ① 主判据：一条链路走通（受理 → 执行器 → 处理器 → 脱敏 → 通道 → 落库）
# ---------------------------------------------------------------------------
async def test_pipeline_writes_one_ocr_result_row_with_desensitized_values(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
    handler_runner: RunnerHarness,
    spy_provider: SpyOcrProvider,
    sink: InProcessImageSink,
    handler_pool: _PoolLedger,
) -> None:
    """受理落载荷 → 处理器读载荷 → 脱敏 → Mock 通道 → 落 `ocr_result`。

    四条"形状"断言各自对应一条契约：`fields_json` 非空（`required`）、
    每条字段含 `confidence` 键（openapi 的 `OcrField`）、`needs_manual_review` 是布尔列、
    `validity` 在四值枚举内。

    **判别力在本用例的后半段**（脱敏真的发生了）：上面四条在"处理器把**原图键**
    直接发给通道"的实现上**照样成立**，而那正是合规红线 D4 / R-03 要禁的事。
    故必须断言"通道拿到的不是原图键、而是本任务脱敏后的键"。
    """
    task_id = _submit(api_client, image_key=IMAGE_KEY_OK)

    await handler_runner.run_one(now=JULY)

    result = _result_row(sandbox_engine, task_id)
    assert result is not None, (
        "`ocr_result_202607` 里没有这一行：处理器没有写回，或写到了别的月表"
        "（分片月只能来自 task.created_at，R5）"
    )
    assert result.fields_json, "fields 不能为空（契约 required）"
    assert all("confidence" in field for field in result.fields_json), (
        f"字段缺少 `confidence` 键：{result.fields_json[:2]}"
        f"（键名是跨服务契约，逐字取自 openapi 的 OcrField）"
    )
    assert result.needs_manual_review in (0, 1)
    assert result.validity in {"VALID", "EXPIRING", "EXPIRED", "UNKNOWN"}

    assert len(spy_provider.calls) == 1, (
        f"Provider 被调用了 {len(spy_provider.calls)} 次：本用例只受理了一个任务"
    )
    # **池的归属**：处理器必须拿**执行器自己那个池**（`runner.executor`），而不是自建一个
    # ——两个池会让"这次脱敏跑在哪个池里"失去可判定性（工单 §Step 3 逐字禁止）。
    # `handler_pool` 记下的是"处理器构造时实际收到的那一个"，故这条断言判的是
    # 夹具与执行的**同一份事实**。
    assert handler_pool.received == [handler_runner.inner.executor], (
        f"处理器拿到的池不是执行器那一个（收到 {handler_pool.received!r}、"
        f"runner.executor={handler_runner.inner.executor!r}）"
    )
    handed_to_provider = spy_provider.calls[0]["image_key"]
    assert handed_to_provider != IMAGE_KEY_OK, (
        "Provider 拿到的是**原图**的键：脱敏阶段被跳过（合规红线 D4 / R-03）"
    )
    assert handed_to_provider == f"{SINK_KEY_PREFIX}{task_id}", (
        f"Provider 拿到的键 {handed_to_provider!r} 既不是原图键、也不是本任务脱敏后的键"
        f"（期望 {SINK_KEY_PREFIX}{task_id}）：脱敏结果可能串到了别的任务上"
    )
    assert sink.fetch(image_key=handed_to_provider) != _png_with_declared_region(DECLARATION), (
        "脱敏输出与输入字节相同：遮盖没有真的发生"
    )


# ---------------------------------------------------------------------------
# ② 5.1 的验收句逐字：脱敏失败时 Provider **未被调用**
# ---------------------------------------------------------------------------
async def test_provider_is_never_called_when_desensitization_fails(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
) -> None:
    """**脱敏失败时 Provider 未被调用**（`tasks.md:61` 的验收句，红线 D4 / R-03）。

    这张图没有脱敏声明 ⇒ `desensitize` 按语义 1 抛 `ChannelFailureError`（`4003`）。
    两条断言缺一不可：`calls == []` 是"外发没有发生"，`code == 4003` 是"失败被看见了"
    ——一个"静默跳过脱敏"的实现连失败都不会有，于是第二条会红。

    ## 为什么"没有声明"就是脱敏失败（而不是跳过）

    `desensitize` 的语义 1 逐字：「检测不出敏感区域 ⇒ 失败，MUST NOT 当成没有敏感信息放行」。
    把"没检测到"当"干净"正是 R-03 最危险的失效形态。
    """
    source = _new_source(declaration=None)
    provider = SpyOcrProvider(MockOcrProvider())
    rig = _make_rig(
        api_client, provider=provider, source=source, sink=InProcessImageSink()
    )
    try:
        task_id = _submit(api_client, image_key=IMAGE_KEY_WITHOUT_DECLARATION)
        await _drive_one(rig)
    finally:
        await rig.close()

    assert provider.calls == [], (
        f"脱敏失败却调用了 Provider（{provider.calls}）——违反 D4/R-03："
        f"未完成脱敏的图像 MUST NOT 外发"
    )
    failure = _RecordingRunner.failure
    assert failure is not None, (
        "脱敏失败时处理器没有抛出任何 `AiCoreError`：失败被静默吞掉了"
        "（红线被违反时运维必须看得见）"
    )
    assert failure.code == CHANNEL_FAILURE_CODE, (
        f"脱敏失败的终码应为 {CHANNEL_FAILURE_CODE}（裁定 R2），实际 {failure.code}"
    )
    # 可重试类型的第一次失败**不落 error_code**（requeue + 退避，`task_runner.py:1164-1187`），
    # 故这里钉的是"库没被写坏"：状态回到 `PROCESSING`（等重试）、`error_code` 仍为空。
    # 真正的"终态码"由上面的 `failure.code` 承担——两者判的是**两件事**（见模块 docstring）。
    status, error_code = _task_status(sandbox_engine, task_id)
    assert (status, error_code) == ("PROCESSING", None), (
        f"第一次 4003 应 requeue（status=PROCESSING、error_code 为空），"
        f"实际 {(status, error_code)}：写坏了库会让重试链路失去判据"
    )


# ---------------------------------------------------------------------------
# ③ 裁定 R22：**空字段集 ≠ 4003**（识别不出 ⇒ 转人工 + 落行）
# ---------------------------------------------------------------------------
async def test_empty_fields_are_success_with_manual_review_not_channel_failure(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
) -> None:
    """裁定 R22 逐字：**空字段集 ≠ 4003**。

    Mock 的 `empty` 故障返回**空字段元组**（`provider/mock.py`），语义是「通道正常返回、
    但图不可辨识」（白图 / 模板未命中）。处置是落一行 `needsManualReview=true` +
    建议重传，**不是** `4003`：

    - 判 `4003` 会把"图看不清"混进"通道坏了"的告警口径，两件事的运维动作不同；
    - 而**有字段但全缺置信度**才是不合契约（R3，见 ④）——那是通道没按契约返回。

    两者必须分开，故本条只钉前者。
    """
    source = _new_source(declaration=DECLARATION)
    provider = MockOcrProvider(script=MockScript(fault=MockFault(kind="empty")))
    rig = _make_rig(api_client, provider=provider, source=source, sink=InProcessImageSink())
    try:
        task_id = _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(rig)
    finally:
        await rig.close()

    assert _RecordingRunner.failure is None, (
        f"空字段集被当成了失败：处理器抛出 {_RecordingRunner.failure!r}"
        f"（R22：识别不出 ⇒ 落行 + 转人工，不是通道失败）"
    )
    result = _result_row(sandbox_engine, task_id)
    assert result is not None, "空字段集没有落结果行（R22 要求 SUCCEEDED + 转人工）"
    assert result.fields_json == [], f"空字段集应落空列表，实际 {result.fields_json!r}"
    assert result.needs_manual_review in (1, True), (
        "识别不出（空字段集）⇒ MUST 转人工复核"
        "（spec.md「图像不可辨识 ⇒ 转人工并提示重传」）"
    )
    assert RETRY_SUGGESTION in (result.suggestions_json or []), (
        f"suggestions 里缺少固定文案 {RETRY_SUGGESTION!r}：人工端拿不到『重传』这条处置依据。"
        f"实际 {result.suggestions_json!r}"
    )
    # Q2-A：类目比对恒降级（`category_match` 恒 False）⇒ 也必须转人工。
    assert result.category_match in (0, False)


# ---------------------------------------------------------------------------
# ④ 裁定 R3：**有字段但全缺置信度** ⇒ 不合契约 ⇒ 4003
# ---------------------------------------------------------------------------
class _NoConfidenceProvider:
    """返回**有字段但 `confidence` 全为 `None`** 的 OCR 通道替身（R3 的输入形态）。

    只实现处理器用到的那一个方法：处理器依赖的是 `provider/base.py` 的 `OcrProvider`
    **结构**（契约 2 的放行面），故"形状够用"的替身在这里是合法输入。
    `confidence=None` 而**不是** `0.0`：`provider/results.py` 逐字"补 0 是造假数据"。
    """

    name = "no-confidence"
    model_version = "no-confidence-v1"
    prompt_version = "no-confidence-v1"

    async def recognize(
        self, *, image_key: str, doc_type: str, timeout_s: float
    ) -> ProviderResult:
        return ProviderResult(
            identity=ProviderIdentity(
                channel="OCR",
                provider=self.name,
                model_version=self.model_version,
                prompt_version=self.prompt_version,
            ),
            fields=(OcrField(fieldName="有效期至", value="2027-01-01", confidence=None),),
            confidence=None,
        )


async def test_fields_without_confidence_fail_the_contract(
    api_client: TestClient,
    clock: _FakeClock,
) -> None:
    """R3 的另一半：字段**全缺置信度** ⇒ 通道结果不合契约 ⇒ `4003`。

    与 ③ 严格对照——同样的"没有可用置信度"的表象，成因不同、处置不同：

    | 形态 | 处置 |
    |---|---|
    | 空字段集（图不可辨识） | 落行 + 转人工 + 建议重传（R22） |
    | 有字段但全缺置信度（通道不合契约） | `4003` |

    本条的替身把 `confidence` 置 `None`。故它也顺带证明处理器**没有**把 `None`
    补成 `0.0` 再判成"低置信度"——那会走成 ③ 的转人工分支，把契约违规静默吞掉。
    """
    source = _new_source(declaration=DECLARATION)
    rig = _make_rig(
        api_client,
        provider=_NoConfidenceProvider(),
        source=source,
        sink=InProcessImageSink(),
    )
    try:
        _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(rig)
    finally:
        await rig.close()

    failure = _RecordingRunner.failure
    assert failure is not None, (
        "字段全缺置信度时处理器没有抛错：不合契约的结果被当成成功放行了"
        "（下游会拿到一份『看起来有判定』的假结论）"
    )
    assert failure.code == CHANNEL_FAILURE_CODE, (
        f"通道结果不合契约应以 {CHANNEL_FAILURE_CODE} 失败（裁定 R3），实际 {failure.code}"
    )


class _NoFieldsPayloadProvider:
    """**成功返回但不给 `fields` 载荷**的 OCR 通道替身（`fields=None`）。

    `provider/base.py` 的 `OcrProvider.recognize` 逐字：「识别证照，返回
    `ProviderResult.fields`（`tuple[OcrField, ...]`）」，且该模块 docstring 写着
    「失败 MUST 抛 `provider/errors.py` 的异常，**MUST NOT 返回空结果**」。
    故"成功但没给字段载荷"是本层不认识的一种形态：它既不是"识别不出"（那是空元组，
    R22 的转人工），也不是通道失败（那该抛异常）。

    ## 为什么必须有这一档（它是 R3 判据判别力的来源）

    R3 的守卫若写成「序列非空但全缺置信度」（`if result.fields and not fields:`），
    在**空元组**这一格上与 R22 的分支**语义重叠**，而后写的分支会把它遮住——
    那个 `raise` 于是**不可达**，且没有任何用例看得见。本替身就是那一格：
    只有把判据写成 `is not None`，它才会落进 R3 而不是被静默降级成"转人工"。
    """

    name = "no-fields-payload"
    model_version = "no-fields-payload-v1"
    prompt_version = "no-fields-payload-v1"

    async def recognize(
        self, *, image_key: str, doc_type: str, timeout_s: float
    ) -> ProviderResult:
        return ProviderResult(
            identity=ProviderIdentity(
                channel="OCR",
                provider=self.name,
                model_version=self.model_version,
                prompt_version=self.prompt_version,
            ),
            fields=None,
            confidence=None,
        )


async def test_success_without_fields_payload_fails_the_contract(
    api_client: TestClient,
    clock: _FakeClock,
) -> None:
    """通道**成功返回但没有 `fields` 载荷** ⇒ 不合契约 ⇒ `4003`（R3 的边界那一格）。

    与 ③（空元组 ⇒ 转人工）严格对照：同样是"没有可用字段"，**形态不同、处置不同**。
    空元组是"通道正常说了：什么都没识别出"（转人工 + 提示重传）；
    `fields=None` 是"通道没说这句话"——`base.py` 要求它要么给载荷、要么抛异常，
    故本层按不合契约拒绝，MUST NOT 私自把它降级成"转人工"
    （降级会让"通道实现没按契约返回"这件事永远不可见）。
    """
    source = _new_source(declaration=DECLARATION)
    rig = _make_rig(
        api_client,
        provider=_NoFieldsPayloadProvider(),
        source=source,
        sink=InProcessImageSink(),
    )
    try:
        _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(rig)
    finally:
        await rig.close()

    failure = _RecordingRunner.failure
    assert failure is not None, (
        "通道没给 `fields` 载荷却被当成成功处理了：不合契约的返回被静默降级成"
        "「转人工」——那会让『通道实现没按契约返回』永远不可见"
    )
    assert failure.code == CHANNEL_FAILURE_CODE, (
        f"`fields=None` 应以 {CHANNEL_FAILURE_CODE} 失败（R3 的边界那一格），"
        f"实际 {failure.code}"
    )


async def test_missing_ocr_channel_fails_explicitly_with_4003(
    api_client: TestClient,
    clock: _FakeClock,
) -> None:
    """**本部署不提供 OCR 通道**（`provider=deepseek` / `cloud_vision` 的部署形态）
    ⇒ 处理器以 `4003` **显式失败**。

    `select_providers` 的选择矩阵里未选中的槽位是 `None`，且那边逐字
    「MUST NOT 回落到 mock」——故 `None` 必须**显式失败**：静默跳过会让任务停在
    `PROCESSING` 且没有任何告警；而拿 `AttributeError` 去撞会变成 `5000`
    （"内部错误"），把"这个部署不提供该通道"这条**部署事实**说成了缺陷。

    判据读的是**处理器抛出的那个异常对象**（`_RecordingRunner.failure`）：
    `4003` 的成因有多档（脱敏失败 / 通道不可用 / 结果不合契约），本条钉的是
    "通道不可用"那一档——故失败发生在**脱敏成功之后**（本用例的图有声明，
    脱敏一定过），把"取图/脱敏失败"那条路径排除掉。
    """
    source = _new_source(declaration=DECLARATION)
    rig = _make_rig(
        api_client,
        provider=None,
        source=source,
        sink=InProcessImageSink(),
    )
    try:
        _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(rig)
    finally:
        await rig.close()

    failure = _RecordingRunner.failure
    assert failure is not None, (
        "本部署没有 OCR 通道，处理器却什么都没抛：任务会停在 PROCESSING 且没有告警"
        "（`selector.py` 逐字：调用方拿到 None **必须**报 4003 转人工或拒绝）"
    )
    assert failure.code == CHANNEL_FAILURE_CODE, (
        f"通道不可用应以 {CHANNEL_FAILURE_CODE} 失败（『大模型或视觉 API 失败』那一档），"
        f"实际 {failure.code}（`5000` 会把部署事实说成内部缺陷；不抛则任务静默卡住）"
    )


# ---------------------------------------------------------------------------
# ⑤ 会自己过期的判据补完：端到端断言 `needs_manual_review` 与"分级随输出返回"
#
# `tests/api/test_confidence_grading.py` 里原有一条
# `test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet`，它读 `main.py` 源码
# 断言 `handlers={}` 仍在，并要求第 5 组接线后**补两条端到端判据**：
#   ① 端到端断言 `ocr_result.needs_manual_review`；
#   ② 端到端断言分级随输出返回。
# 本任务接线后那条判据按设计变红，故它已被删掉，判据落到这里。
# ---------------------------------------------------------------------------
class _FixedConfidenceProvider:
    """返回**指定置信度**的单字段 OCR 通道替身（端到端分级的输入）。

    只实现处理器用到的那一个方法（`OcrProvider` 是**结构**子类型，契约 2 的放行面），
    故"形状够用"的替身在这里是合法输入，而不是绕过被测逻辑。
    """

    name = "fixed-confidence"
    model_version = "fixed-confidence-v1"
    prompt_version = "fixed-confidence-v1"

    def __init__(self, confidence: float) -> None:
        self._confidence = confidence

    async def recognize(
        self, *, image_key: str, doc_type: str, timeout_s: float
    ) -> ProviderResult:
        return ProviderResult(
            identity=ProviderIdentity(
                channel="OCR",
                provider=self.name,
                model_version=self.model_version,
                prompt_version=self.prompt_version,
            ),
            fields=(
                OcrField(
                    fieldName="有效期至",
                    value="2027-01-01",
                    confidence=self._confidence,
                ),
            ),
            confidence=self._confidence,
        )


async def _pipeline_row(
    api_client: TestClient, engine: Engine, *, confidence: float
) -> Any:
    """跑一条完整的"受理 → 执行 → 落库"，返回那一行。

    每档都新受理一个任务（幂等键是新的）：复用同一个任务会让第二次执行读到
    **上一次**的结果行，"档位跟着置信度走"这条判据就变成"读到了一份旧数据"。
    """
    rig = _make_rig(
        api_client,
        provider=_FixedConfidenceProvider(confidence),
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
    )
    try:
        task_id = _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(rig)
    finally:
        await rig.close()
    assert _RecordingRunner.failure is None, (
        f"置信度 {confidence} 的通道结果被处理器判失败：{_RecordingRunner.failure!r}"
    )
    row = _result_row(engine, task_id)
    assert row is not None, f"置信度 {confidence} 的结果没有落库"
    return row


async def test_low_confidence_field_turns_into_manual_review_end_to_end(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
) -> None:
    """**最低那一档**：字段置信度 `0.5`（< `confidence_medium`）⇒ `needs_manual_review=1`。

    端到端（受理 → 真执行器 → 真处理器 → 真落库），判据对象是**库里的那一列**，
    不是某个替身的返回值。

    ## 为什么"低置信度 ⇒ 转人工"在 M1 **单独判不出来**

    同一个用例里 `category_match` 恒为 False（Q2-A），那一条**本身**就置位了兜底
    ——故本条的绿灯**可能**来自类目那条判据，而不是置信度那条。这不是缺陷，
    而是"两条判据取或"的必然结果；判别力的举证因此移到
    `test_needs_manual_review_judgment_has_discriminating_power`（内存变异，两半各打掉一次）。
    本用例的价值在另一处：它证明**置信度确实走到了落库的那一列**上
    （一个忽略 `fields`、只看 `category_match` 的实现会在这里露馅吗？——不会，
    所以本条**不被当作**分级链路的唯一证据，如实登记这个边界）。
    """
    row = await _pipeline_row(api_client, sandbox_engine, confidence=0.5)
    assert [f["confidence"] for f in row.fields_json] == [0.5]
    assert bool(row.needs_manual_review) is True, (
        "低置信度结论没有进人工兜底队列（er.md:40/345：置信度不足 ⇒ 转人工核验兜底）"
    )
    assert row.summary, "`summary` 非空是列约束（er.md §7.2）"


async def test_output_carries_confidence_and_manual_review_is_always_set(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
) -> None:
    """**① + ②**：`ocr_result.needs_manual_review` 端到端有真值，`confidence` 随输出返回。

    ## 这条判据此前**不存在**（会自己过期的登记）

    `test_confidence_grading.py` 的 `test_m1_has_no_ocr_handler_…` 读 `main.py` 源码
    断言 `handlers={}` 仍在，并要求接线后补两条端到端判据——本任务接线后它变红，
    判据落到这里（那条登记已删）。

    ## `needs_manual_review` 的**真值**为什么在两档上都是 `1`（这不是失效）

    两条判据取**或**（`service/ocr_service.py::_needs_manual_review`）：

    1. 最弱字段的置信度判级为 `None`/`LOW`；
    2. `category_match is False`（裁定 Q2-A）。

    而 M1 **拿不到申报类目** ⇒ `evaluate_match` 恒返回 `category_match=False`
    ⇒ **恒转人工**。这正是"诚实降级"的可观测后果（`ocr_match.py` §三），
    MUST NOT 被读成"判定失败"、MUST NOT 被"优化"成 `False`。
    故本用例钉的不是"1 和 0"（那会与 Q2-A 直接冲突），而是：

    - `confidence` **真的随输出返回**（两档各是各的值，不是同一个常量）；
    - `category_match` **恒为 0/False**（Q2-A 的落库后果）；
    - `needs_manual_review` 为真（兜底生效）；
    - `summary` 非空（`er.md` §7.2 的列非空约束 + 人工端要能读到结论）。

    分级随输出返回那一半（②）在 M1 就兑现到"分级所依据的 `confidence` 随输出返回"：
    `openapi.yaml` 的 `OcrResult` **没有**分级字段，`er.md:63` 的 `confidence_level`
    列在 M2 的 `VISION_REVIEW` 表上——M1 不为它加列（加列会撞 Task 3.6 的三源比对）。
    """
    settings = api_client.app.state.settings
    low = 0.5
    high = 0.99
    assert low < settings.confidence_medium <= settings.confidence_high <= high, (
        f"两档取值没有分列阈值两侧（low={low} high={high} "
        f"medium={settings.confidence_medium} high_threshold={settings.confidence_high}）："
        f"判据的前提不成立"
    )

    low_row = await _pipeline_row(api_client, sandbox_engine, confidence=low)
    high_row = await _pipeline_row(api_client, sandbox_engine, confidence=high)

    assert [f["confidence"] for f in low_row.fields_json] == [low]
    assert [f["confidence"] for f in high_row.fields_json] == [high]
    assert all("confidence" in field for field in high_row.fields_json), (
        "`confidence` 没有随输出返回：分级就没有可核的依据（spec.md:58 要求分级随输出返回）"
    )
    assert bool(low_row.needs_manual_review) is True
    assert bool(high_row.needs_manual_review) is True, (
        "Q2-A：M1 拿不到申报类目 ⇒ `category_match` 恒 False ⇒ 恒转人工。"
        "若这里为 False，说明处理器漏掉了类目这条判据（或把它当成了 True）"
    )
    assert low_row.category_match in (0, False) and high_row.category_match in (0, False), (
        "`category_match` 应为 False（Q2-A：MUST NOT 冒充比对结果）"
    )
    assert low_row.summary and high_row.summary, "`summary` 非空是列约束（er.md §7.2）"


def test_needs_manual_review_judgment_has_discriminating_power() -> None:
    """**判别力自证**：`_needs_manual_review` 的**两条判据各自**都能被判红。

    ## 为什么需要它（上一版是真红过的）

    上一版 ⑤ 想用"LOW ⇒ 1、HIGH ⇒ 0"来判分级跟着置信度走——**那是错的**：
    M1 下 `category_match` 恒 False（Q2-A）⇒ 恒转人工，HIGH 档也是 `True`。
    本自证第一次运行也证明了这一点：把"低置信度"那条判据打掉之后，
    在 `category_match=False` 下结果**仍是** `(True, True)`——两条判据取或，
    一条恒真就把另一条**完全遮住**。

    故判据必须**分别**在两条判据各自可观测的输入下判：

    | 输入 | 被测判据 | 真值 |
    |---|---|---|
    | `category_match=True` + `confidence=0.5` | 低置信度 | `True` |
    | `category_match=True` + `confidence=0.99` | 低置信度（不触发） | `False` |
    | `category_match=False` + `confidence=0.99` | 类目降级 | `True` |

    这三格合起来才把两条判据**都**钉住。断言对象是**被测的真实现**
    （同一个函数对象 + `inspect.getsource` 取的**真源码**做内存变异），
    阳性对照是三格的真值——都由本用例当场算出，不读被测模块的常量。
    """

    settings = get_settings()
    cases: tuple[tuple[bool, float], ...] = ((True, 0.5), (True, 0.99), (False, 0.99))
    expected = (True, False, True)

    def verdicts(impl: Any) -> tuple[bool, ...]:
        return tuple(
            bool(
                impl(
                    [{"fieldName": "有效期至", "value": "2027-01-01", "confidence": confidence}],
                    category_match=category_match,
                    settings=settings,
                )
            )
            for category_match, confidence in cases
        )

    original = verdicts(_needs_manual_review)
    assert original == expected, (
        f"阳性对照不成立：原实现在 {cases} 上给出 {original}（期望 {expected}）——"
        f"三格分别对应『低置信度转人工』『高置信度不转』『类目降级转人工』"
    )

    source = inspect.getsource(_needs_manual_review)
    category_anchor = "if not category_match:"
    assert category_anchor in source, (
        f"变异锚点 {category_anchor!r} 不在真源码里（源码已改形？）：{source}"
    )

    mutants = {
        # 去掉"类目降级"那条：第三格（category_match=False + 高置信度）必须变成 False。
        "去掉类目降级判据": source.replace(
            category_anchor + "\n        return True", category_anchor + "\n        pass"
        ),
        # 去掉"低置信度"那条：第一格（category_match=True + 0.5）必须变成 False。
        # **只在这一格才看得见**——另两格里它被别的判据遮住（见 docstring）。
        "去掉低置信度判据": source.replace(
            "return level is None or level is ConfidenceLevel.LOW", "return False"
        ),
    }
    #: 每个变异体**在哪一格**上与原实现分道扬镳（第 3 格 / 第 1 格）。
    expected_for_mutant = {
        "去掉类目降级判据": (True, False, False),
        "去掉低置信度判据": (False, False, True),
    }
    for label, mutated in mutants.items():
        assert mutated != source, f"变异没有真的改到源码（{label}）：自证的前提不成立"
        namespace: dict[str, Any] = dict(vars(ocr_service_module))
        exec(compile(mutated, "<mutant>", "exec"), namespace)
        mutant = namespace[_needs_manual_review.__name__]
        assert mutant is not _needs_manual_review, f"变异体与原函数是同一个对象（{label}）"
        produced = verdicts(mutant)
        assert produced != original, (
            f"{label} 之后三格给出 {produced}，与真值 {original} 无法区分：本判据没有判别力"
        )
        assert produced == expected_for_mutant[label], (
            f"{label} 的期望是 {expected_for_mutant[label]}，实际 {produced}"
            f"（若变了，说明变异没落在它该落的那一格上）"
        )
