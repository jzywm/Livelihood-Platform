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

## 修复轮 1（独立评审 F1~F5）在本文件落地的判据

评审结论是「没有写错了的代码，问题在判据钉不住 + 一条裁定没实现」，
故本轮的改动集中在**让每条口径都有一条会红的判据**：

- **F5** 脱敏那一步没有超时入口（超时只能得 `5002`）：
  判据 `test_desensitize_timeout_becomes_4003_with_reason`；自证把真源码的等待上界
  换成 `None` ⇒ 必红；
- **F1/R26** 任务级超时 `max(5.0,3.0)` 无出处、掩盖 `4003`：判据
  `test_task_level_timeout_covers_the_worst_case_channel_budget`（预算从
  `provider/guard.py` 现算）；自证换回旧的 `max(...)` ⇒ 必红；
- **F2/R25** 分级阈值读当前 `Settings` 而非当次快照：三条判据（快照→结论、
  缺失⇒转人工+WARNING、执行期读回行里的快照）；三个变异体各自必红；
- **F4** 池归属断言是"测试自证"（恒真）：判据是执行期线程名
  `_assert_runs_on_cpu_pool`；自证换成 starlette 默认线程池 ⇒ 必红。
"""

from __future__ import annotations

import asyncio
import inspect
import io
import json
import logging
import sys
import threading
import uuid
from collections.abc import Iterator, Mapping, Sequence
from concurrent.futures import Executor
from dataclasses import dataclass
from datetime import UTC, date, datetime, time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.orm import Session

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.core.config import Settings, get_settings
from aicore.core.errors import CHANNEL_FAILURE_CODE, AiCoreError
from aicore.core.lease import InMemoryLockStore
from aicore.core.task_runner import (
    CPU_THREAD_PREFIX,
    ClaimedTask,
    RunnerConfig,
    TaskRunner,
    cpu_pool,
)
from aicore.provider.guard import guard_config_from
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
    RedactionRegion,
)
from aicore.service.ocr_service import (
    OcrTaskHandler,
    _needs_manual_review,
    _payload_is_unreadable,
    _snapshot_thresholds,
)
from aicore.service.task.confidence import (
    MODEL_META_THRESHOLDS_KEY,
    confidence_thresholds,
)
from aicore.service.task.registry import REGISTRY
from tests.conftest import RunnerHarness, SpyOcrProvider
from tests.support.er_doc import model_meta_keys_from_er_md

#: `er.md` 的落点（**现读**用；键集合的权威来源，见 `_assert_lineage_has_both_segments`）。
#: 从仓库位置现算，MUST NOT 写绝对路径（换机器 / 换 worktree 都要能跑）。
ER_MD = Path(__file__).resolve().parents[2] / "docs" / "er.md"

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
#: **未登记**的图像键（Task 9 收口 / Task 3 的 F13）：源里没有它 ⇒ 取图那一步必失败。
#: 这是 M1 真实部署的形态（组合根装配的进程内源注册表为空）。
IMAGE_KEY_MISSING = "cert/oss/2026/07/never-registered.jpg"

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


def _make_handler(
    api_client: TestClient,
    *,
    provider: Any,
    source: Any,
    sink: Any,
    pool: Any,
    settings: Settings | None = None,
    detector: Any = None,
    handler_cls: type[OcrTaskHandler] = OcrTaskHandler,
) -> OcrTaskHandler:
    """按真 `OcrTaskHandler` 的参数表装一个处理器（**唯一构造点**）。

    `pool` 在主判据里由 `handler_runner` 夹具给（**执行器自己那个池**），
    在 ②③④ 里由用例给（那三条要走自己造的执行器）；`settings` / `detector` 只在
    修复轮的几条判据里被显式替换（阈值快照对照、脱敏超时、线程探针），默认值仍是
    现场那一个——故默认路径的装配逐字未变。`handler_cls` 只服务**判别力自证**：
    它是同一份真源码的内存变异体（`_mutant_handler_class`），不是第二份实现。
    """
    return handler_cls(
        factory=api_client.app.state.engine_factory,
        provider=provider,
        source=source,
        detector=DeclaredRegionDetector() if detector is None else detector,
        sink=sink,
        cpu_pool=pool,
        settings=api_client.app.state.settings if settings is None else settings,
        clock=_handler_now,
    )


class _ThreadRecordingDetector:
    """包住真检测器，记录 `detect()` 是在**哪个线程**上被调用的（见 `_CpuThreadProbe`）。"""

    def __init__(self, inner: DeclaredRegionDetector) -> None:
        self._inner = inner
        self.thread_names: list[str] = []

    def detect(self, *, image: bytes) -> Sequence[RedactionRegion]:
        self.thread_names.append(threading.current_thread().name)
        return self._inner.detect(image=image)


class _ThreadRecordingSink:
    """包住真落点，记录 `store()` 是在**哪个线程**上被调用的，其余逐字委托。"""

    def __init__(self) -> None:
        self._inner = InProcessImageSink()
        self.thread_names: list[str] = []

    def store(self, *, task_id: str, image: bytes) -> str:
        self.thread_names.append(threading.current_thread().name)
        return self._inner.store(task_id=task_id, image=image)

    def fetch(self, *, image_key: str) -> bytes:
        return self._inner.fetch(image_key=image_key)


class _CpuThreadProbe:
    """记录"脱敏这一步跑在哪个线程上"的探针（**F4 的真判据**，见 `_assert_runs_on_cpu_pool`）。

    ## 为什么必须换成它（上一版的池归属断言是"测试自证"）

    上一版用 `_PoolLedger` 记录"处理器构造时收到的那个池"，再断言它等于
    `handler_runner.inner.executor`。那条断言的对象是**测试自己的夹具传进去的实参**
    （`tests/conftest.py::build_handler` 收到的就是 `runner.executor`）⇒ 与生产代码无关、
    **恒真**。评审者当场用内存变异证明：把真源码里的池选择换成 starlette 的**默认线程池**
    之后，`test_ocr_pipeline.py` 仍然 9 passed ⇒「CPU 活经 `run_cpu_bound` + `cpu_pool`」
    这条 NFR 当时**没有任何判据**。

    本探针记录的是**执行期的事实**：`detector.detect()` 与 `sink.store()` 都由
    `desensitize` 在承载它的那个线程上调用，故 `threading.current_thread().name`
    直接说明"这一步跑在哪个池里"——`cpu_pool()` 建的线程名带 `CPU_THREAD_PREFIX`
    （形如 `aicore-cpu_0`，`core/task_runner.py::cpu_pool`）。
    """

    def __init__(self) -> None:
        self.detector = _ThreadRecordingDetector(DeclaredRegionDetector())
        self.sink = _ThreadRecordingSink()

    @property
    def detector_names(self) -> list[str]:
        return self.detector.thread_names

    @property
    def sink_names(self) -> list[str]:
        return self.sink.thread_names


def _assert_runs_on_cpu_pool(
    detector_names: Sequence[str], sink_names: Sequence[str]
) -> None:
    """**F4 的判据本体**：脱敏期间的检测与落点都跑在 `cpu_pool()` 的线程上。

    两条断言缺一不可：

    1. **观测非空**：一个"根本没跑脱敏"（或把脱敏整个跳过）的实现会让两个列表为空，
       而"空列表上全体元素都以 `CPU_THREAD_PREFIX` 开头"是**恒真**的——那正是本组反复
       抓到的"恒真假绿"形态；
    2. **每个线程名都带前缀**：前缀来自 `core/task_runner.py::CPU_THREAD_PREFIX`，
       它不是被测对象（`ocr_service`）的常量，而是**建池工厂**的常量——故"跑在哪个池里"
       这件事由池的制造者定义，而不是由被测代码自报。

    抽取成模块级函数是为了让判别力自证喂**同一份**判据（复制一份断言会各自漂移）。
    """
    assert detector_names, (
        "检测器一次都没在脱敏阶段被调用：要么脱敏被跳过，要么这条判据观测不到任何事实"
        "（空列表上的『全部带前缀』是恒真的，故必须先钉非空）"
    )
    assert sink_names, (
        "落点一次都没在脱敏阶段被调用：同上的理由——观测非空是判据成立的前提"
    )
    offenders = [
        name
        for name in (*detector_names, *sink_names)
        if not name.startswith(CPU_THREAD_PREFIX)
    ]
    assert not offenders, (
        f"脱敏的检测/落点跑在这些线程上：{sorted(set(offenders))}——它们都不带 "
        f"CPU 池前缀 {CPU_THREAD_PREFIX!r}（本次观测：检测 {detector_names}、"
        f"落点 {sink_names}）。工单 §Step 3 逐字要求 CPU 活走 `run_cpu_bound(...)` + "
        f"组合根那个 `cpu_pool`：换成 starlette 默认线程池（或就地同步执行）都会落到这里"
    )


@pytest.fixture
def cpu_thread_probe() -> _CpuThreadProbe:
    """本用例的线程探针（逐用例新建：用例间零共享，见 `_CpuThreadProbe`）。"""
    return _CpuThreadProbe()


@pytest.fixture
def standalone_pool() -> Iterator[Executor]:
    """给"只验超时口径、不跑链路"的判据用的真 CPU 池（**本夹具创建、本夹具释放**）。

    与 `_make_rig` 里那个就地 `cpu_pool(max_workers=1)` 不同：那个是既有形态（F8 的
    已知 Minor，本轮不修），本夹具新写的路径**谁创建谁释放**，不留悬空线程池。
    """
    pool = cpu_pool(max_workers=1)
    try:
        yield pool
    finally:
        pool.shutdown(wait=False)


@pytest.fixture
def build_handler(
    api_client: TestClient,
    source: InMemoryImageSource,
    cpu_thread_probe: _CpuThreadProbe,
) -> Any:
    """交给 `handler_runner` 夹具的构造器（`(provider, cpu_pool) -> TaskHandler`）。

    返回的是 `_RecordingHandler` **包住真处理器**：包的是记录，不是行为
    （`handle` 逐字委托，异常原样上抛）。被执行的因此始终是产线那条 `handle()`。
    检测器与落点来自 `cpu_thread_probe`：同一次执行的线程名证据在用例那一侧读。
    """

    def _build(provider: SpyOcrProvider, pool: Any) -> _RecordingHandler:
        inner = _make_handler(
            api_client,
            provider=provider,
            source=source,
            sink=cpu_thread_probe.sink,
            pool=pool,
            detector=cpu_thread_probe.detector,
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
    api_client: TestClient,
    *,
    provider: Any,
    source: Any,
    sink: Any,
    detector: Any = None,
    settings: Settings | None = None,
    handler_cls: type[OcrTaskHandler] = OcrTaskHandler,
) -> _Rig:
    """造一个真执行器 + 真处理器（**与 `handler_runner` 夹具同形**，只是注入点由用例定）。

    不经夹具的理由是这几条用例要的输入形态（无声明图 / `empty` 故障 / 全 `None` 置信度 /
    `fields=None` / `provider=None` / 卡住的脱敏 / 另一套阈值）与主判据不同，而夹具的构造器
    只接 `(provider, pool)`——参数化夹具会让"用例到底注了什么"变得不可读。
    **被测对象仍然是同一个 `OcrTaskHandler`**，没有第二份等价实现；
    `handler_cls` 只在**判别力自证**里被换成内存变异体（见 `_mutant_handler_class`）。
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
                    settings=settings,
                    detector=detector,
                    handler_cls=handler_cls,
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
    cpu_thread_probe: _CpuThreadProbe,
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
    # **池的归属（F4 的真判据）**：脱敏这一步（检测 + 落点）必须跑在注入的 CPU 池上。
    # 判据是**执行期的事实**（`threading.current_thread().name` 带 `CPU_THREAD_PREFIX`），
    # 不是"夹具把哪个实参传给了构造器"——后者是测试自证、恒真（见 `_CpuThreadProbe`）。
    _assert_runs_on_cpu_pool(cpu_thread_probe.detector_names, cpu_thread_probe.sink_names)
    handed_to_provider = spy_provider.calls[0]["image_key"]
    assert handed_to_provider != IMAGE_KEY_OK, (
        "Provider 拿到的是**原图**的键：脱敏阶段被跳过（合规红线 D4 / R-03）"
    )
    assert handed_to_provider == f"{SINK_KEY_PREFIX}{task_id}", (
        f"Provider 拿到的键 {handed_to_provider!r} 既不是原图键、也不是本任务脱敏后的键"
        f"（期望 {SINK_KEY_PREFIX}{task_id}）：脱敏结果可能串到了别的任务上"
    )
    assert cpu_thread_probe.sink.fetch(
        image_key=handed_to_provider
    ) != _png_with_declared_region(DECLARATION), "脱敏输出与输入字节相同：遮盖没有真的发生"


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
# ②b Task 9 收口 · Task 3 的 F13：**取图失败**时 Provider 也 MUST NOT 被调用
# ---------------------------------------------------------------------------
def _assert_provider_never_called_without_a_fetched_image(calls: Any) -> None:
    """**判据本体**：取图失败 ⇒ 一次外发都没有（红线 D4 / R-03）。

    `calls == []` 是"外发没有发生"的**直接**证据（`SpyOcrProvider` 记的是
    `recognize` 的真实入参）；与之配对的另一半是"失败被看见了"（终码 `4003`），
    由调用方断言——两条缺一不可：静默跳过取图的实现连失败都不会有。
    """
    assert list(calls) == [], (
        f"取图失败却发生了外发（{list(calls)}）——违反 D4/R-03："
        f"没有拿到图像（更没脱敏）时 MUST NOT 调用任何外部模型"
    )


async def test_provider_is_never_called_when_the_image_cannot_be_fetched(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
) -> None:
    """**Task 3 的 F13（Task 9 收口补上）**：取图那一步失败 ⇒ `4003` + Provider **零调用**。

    ## 为什么这条必须存在（`review-task-3.md` 的 F13）

    这是 **M1 真实部署的唯一路径**：`main.py` 装配的图像源是**空注册表**的进程内替身
    ⇒ 每一次真实提交都在"取原图"这一步失败（该事实由 `main.py` 的 WARNING 与
    `test_main_assembly.py` 的 R27 判据守着）。而"脱敏失败时 Provider 未被调用"那条
    判据此前只覆盖了**脱敏阶段**（图取到了、脱敏拒绝），**取图阶段**没有判据——
    红线 D4 / R-03 说的却是"未完成脱敏的图像 MUST NOT 外发"，取图失败当然更在其内。

    ## 判据怎么造出来（不引入任何替身类）

    用**真** `InMemoryImageSource`：它只登记了 `IMAGE_KEY_OK`，而本用例提交的是
    **未登记**的 `IMAGE_KEY_MISSING` ⇒ `source.fetch` 走的是生产那一条 fail-closed 分支
    （`desensitize._fail("image-source-missing")` ⇒ `ChannelFailureError` ⇒ `4003`）。
    故意不写一个"取图必抛"的假源：那会把**被测的生产分支**换成测试自己写的分支。

    ## 判别力自证

    见 `test_fetch_failure_criterion_discriminates`（真源码内存变异：把"先取图、后外发"
    的顺序反转成"先外发**原图键**、后取图"）。
    """
    provider = SpyOcrProvider(MockOcrProvider())
    rig = _make_rig(
        api_client,
        provider=provider,
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
    )
    try:
        task_id = _submit(api_client, image_key=IMAGE_KEY_MISSING)
        await _drive_one(rig)
    finally:
        await rig.close()

    _assert_provider_never_called_without_a_fetched_image(provider.calls)

    failure = _RecordingRunner.failure
    assert failure is not None, (
        "取图失败时处理器没有抛出任何 `AiCoreError`：失败被静默吞掉了"
        "（取图失败是 M1 真实部署的 100% 路径，静默不可接受）"
    )
    assert failure.code == CHANNEL_FAILURE_CODE, (
        f"取图失败的终码应为 {CHANNEL_FAILURE_CODE}（裁定 R2 的 fail-closed），"
        f"实际 {failure.code}"
    )
    assert failure.reason == "image-source-missing", (
        f"取图失败的成因应是 `image-source-missing`（desensitize 的 fail-closed 分支），"
        f"实际 {failure.reason!r}——同码不同因时这是日志侧唯一的判别依据（裁定 R14）"
    )
    # 与脱敏失败那条同口径：可重试类型的第一次失败是 requeue，不写终态码。
    status, error_code = _task_status(sandbox_engine, task_id)
    assert (status, error_code) == ("PROCESSING", None), (
        f"第一次 4003 应 requeue（status=PROCESSING、error_code 为空），实际 {(status, error_code)}"
    )


#: 取图/外发**顺序**那一处源码锚点（`service/ocr_service.py::OcrTaskHandler.handle`）。
_FETCH_ORDER_ANCHOR = (
    "        raw = self._source.fetch(image_key=image_key)\n"
    "        desensitized_key = await self._desensitize(raw, task_id=task.task_id)\n"
)
#: 变异形态：**先外发（用的还是原图键）再取图/脱敏**——红线 D4 / R-03 的退化形态。
#: 这正是"取图失败时零调用"这条判据要挡的东西（顺序反了，外发就已经发生了）。
_FETCH_ORDER_REPLACEMENT = (
    "        # 变异：先外发（原图键）再取图/脱敏。\n"
    "        await self._provider.recognize(\n"
    "            image_key=image_key,\n"
    "            doc_type=doc_type,\n"
    "            timeout_s=float(self._settings.ai_call_timeout_s),\n"
    "        )\n"
    "        raw = self._source.fetch(image_key=image_key)\n"
    "        desensitized_key = await self._desensitize(raw, task_id=task.task_id)\n"
)


async def test_fetch_failure_criterion_discriminates(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
) -> None:
    """**F13 的判别力自证**：把"先取图、后外发"反转 ⇒ 同一份判据**必红**。

    三段（内存变异，文件从不被写）：

    ① **变异真的生效**（独立断言）：变异体在**登记过的**键上外发 **2 次**，
       且**第一次拿的是原图键**（`IMAGE_KEY_OK`）——那正是"顺序反转"的直接后果；
    ② **阳性对照**：真实现同一路径只外发 **1 次**，且用的是**脱敏后**的键
       （`SINK_KEY_PREFIX` 开头）——判据本体的前提（外发是"脱敏后"才发生的）成立；
    ③ **红在该红的那一条**：变异体在**未登记键**上（取图必失败）已经外发过 ⇒
       同一份判据必抛，且红在"取图失败却发生了外发"那一条上。
    """
    mutant_cls = _mutant_namespace(
        [(OcrTaskHandler, ((_FETCH_ORDER_ANCHOR, _FETCH_ORDER_REPLACEMENT),))]
    )[OcrTaskHandler.__name__]
    assert mutant_cls is not OcrTaskHandler, "变异体与真处理器是同一个对象"

    # ① 变异真的生效：登记过的键 ⇒ 2 次外发，第一次是原图键。
    mutant_provider = SpyOcrProvider(MockOcrProvider())
    mutant_rig = _make_rig(
        api_client,
        provider=mutant_provider,
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        handler_cls=mutant_cls,
    )
    try:
        _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(mutant_rig)
    finally:
        await mutant_rig.close()
    assert len(mutant_provider.calls) == 2, (
        f"变异体外发了 {len(mutant_provider.calls)} 次（期望 2：一次原图键 + 一次脱敏键）："
        f"本自证的前提不成立"
    )
    assert mutant_provider.calls[0]["image_key"] == IMAGE_KEY_OK, (
        f"变异体第一次外发的不是原图键：{mutant_provider.calls[0]['image_key']!r}——"
        f"那说明变异没有落在「顺序」这件事上"
    )

    # ② 阳性对照：真实现只外发一次，且键是脱敏后的。
    good_provider = SpyOcrProvider(MockOcrProvider())
    good_rig = _make_rig(
        api_client,
        provider=good_provider,
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
    )
    try:
        _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(good_rig)
    finally:
        await good_rig.close()
    assert len(good_provider.calls) == 1, (
        f"真实现外发了 {len(good_provider.calls)} 次（期望 1）：阳性对照不成立"
    )
    assert good_provider.calls[0]["image_key"].startswith(SINK_KEY_PREFIX), (
        f"真实现外发的键不是脱敏后的键：{good_provider.calls[0]['image_key']!r}——"
        f"本判据的语义（「未完成脱敏不得外发」）因此失去前提"
    )

    # ③ 变异体在未登记键上：取图必失败，但外发已经发生 ⇒ 同一份判据必红。
    bad_provider = SpyOcrProvider(MockOcrProvider())
    bad_rig = _make_rig(
        api_client,
        provider=bad_provider,
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        handler_cls=mutant_cls,
    )
    try:
        _submit(api_client, image_key=IMAGE_KEY_MISSING)
        await _drive_one(bad_rig)
    finally:
        await bad_rig.close()
    assert bad_provider.calls, (
        "变异体在取图失败前没有外发：本自证的前提不成立（红的原因不会是「顺序反转」）"
    )
    with pytest.raises(AssertionError, match="取图失败却发生了外发"):
        _assert_provider_never_called_without_a_fetched_image(bad_provider.calls)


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
    | `category_match=True` + **空字段集** | 判据 0（空 ⇒ 转人工） | `True` |
    | `category_match=True` + `confidence=0.5` | 低置信度 | `True` |
    | `category_match=True` + `confidence=0.99` | 低置信度（不触发） | `False` |
    | `category_match=False` + `confidence=0.99` | 类目降级 | `True` |

    这四格合起来才把三条判据**都**钉住。断言对象是**被测的真实现**
    （同一个函数对象 + `inspect.getsource` 取的**真源码**做内存变异），
    阳性对照是四格的真值——都由本用例当场算出，不读被测模块的常量。

    ## 第一格是 Task 6 的 F1 补上的（Task 9 收口）

    评审实测：判据 0（`if not fields: return True`）**此前没有直接判据**——M1 的实链路里
    `category_match` 恒 `False`，那条短路**先返回**，于是删掉判据 0 全仓仍绿。
    故这里用「`category_match=True` + 空字段集」这一格把它单独钉住，
    并把"删掉判据 0"作为一个变异体（第 3 个）纳入本用例的变异表。

    ## 修复轮 1（R25）之后本用例的输入

    第三个参数由 `settings` 换成**当次阈值快照** `thresholds`（`{high, medium}`）。
    三格的语义不变（本用例给的快照就是现场配置的那两个值），故期望值逐字不变——
    但"阈值从哪来"这件事已经改由 `test_manual_review_follows_the_task_snapshot_…`
    与 `test_handler_carries_the_frozen_snapshot_…` 两条判据承担。
    """

    settings = get_settings()
    thresholds = confidence_thresholds(
        high=float(settings.confidence_high), medium=float(settings.confidence_medium)
    )
    cases: tuple[tuple[bool, float], ...] = ((True, 0.5), (True, 0.99), (False, 0.99))
    #: 四格：第 0 格是「空字段集」（判据 0，Task 6 的 F1），后三格逐字不变。
    expected = (True, True, False, True)

    def verdicts(impl: Any) -> tuple[bool, ...]:
        empty = bool(impl([], category_match=True, thresholds=thresholds))
        rest = tuple(
            bool(
                impl(
                    [{"fieldName": "有效期至", "value": "2027-01-01", "confidence": confidence}],
                    category_match=category_match,
                    thresholds=thresholds,
                )
            )
            for category_match, confidence in cases
        )
        return (empty, *rest)

    original = verdicts(_needs_manual_review)
    assert original == expected, (
        f"阳性对照不成立：原实现在 {cases} 上给出 {original}（期望 {expected}）——"
        f"四格分别对应『空字段集转人工』『低置信度转人工』『高置信度不转』『类目降级转人工』"
    )

    source = inspect.getsource(_needs_manual_review)
    category_anchor = "if not category_match:"
    assert category_anchor in source, (
        f"变异锚点 {category_anchor!r} 不在真源码里（源码已改形？）：{source}"
    )
    empty_anchor = (
        "        # 空字段集 = 图不可辨识（R22）：没有可判级的字段，处置是确定的一档。\n"
        "        return True\n"
    )
    assert source.count(empty_anchor) == 1, (
        f"判据 0 的变异锚点在真源码里出现 {source.count(empty_anchor)} 次（要求恰好 1 次）："
        f"{empty_anchor!r}——锚点漂了就必须先修锚点"
    )

    mutants = {
        # 去掉"类目降级"那条：第四格（category_match=False + 高置信度）必须变成 False。
        "去掉类目降级判据": source.replace(
            category_anchor + "\n        return True", category_anchor + "\n        pass"
        ),
        # 去掉"低置信度"那条：第二格（category_match=True + 0.5）必须变成 False。
        # **只在这一格才看得见**——另两格里它被别的判据遮住（见 docstring）。
        "去掉低置信度判据": source.replace(
            "return level is None or level is ConfidenceLevel.LOW", "return False"
        ),
        # 去掉"空字段集"那条（Task 6 的 F1）：第一格必须变成 False。
        "去掉空字段集判据": source.replace(empty_anchor, "        return False  # 变异\n"),
    }
    #: 每个变异体**在哪一格**上与原实现分道扬镳（第 4 格 / 第 2 格 / 第 1 格）。
    expected_for_mutant = {
        "去掉类目降级判据": (True, True, False, False),
        "去掉低置信度判据": (True, False, False, True),
        "去掉空字段集判据": (False, True, False, True),
    }
    for label, mutated in mutants.items():
        assert mutated != source, f"变异没有真的改到源码（{label}）：自证的前提不成立"
        namespace: dict[str, Any] = dict(vars(ocr_service_module))
        exec(compile(mutated, "<mutant>", "exec"), namespace)
        mutant = namespace[_needs_manual_review.__name__]
        assert mutant is not _needs_manual_review, f"变异体与原函数是同一个对象（{label}）"
        produced = verdicts(mutant)
        assert produced != original, (
            f"{label} 之后四格给出 {produced}，与真值 {original} 无法区分：本判据没有判别力"
        )
        assert produced == expected_for_mutant[label], (
            f"{label} 的期望是 {expected_for_mutant[label]}，实际 {produced}"
            f"（若变了，说明变异没落在它该落的那一格上）"
        )


# ---------------------------------------------------------------------------
# ⑤b Task 9 收口 · Task 6 的 F6：`_payload_is_unreadable` 的**快照缺失支**
# ---------------------------------------------------------------------------
def _assert_no_retry_advice_without_a_snapshot(verdict: bool) -> None:
    """**判据本体**：没有当次阈值快照 ⇒ 说不出"图不可读"，MUST NOT 让用户重拍。

    依据 `_payload_is_unreadable` 的 docstring：不知道分级依据时让用户重拍，
    是把**内部问题**推给用户；"要不要转人工"那一侧的保守兜底由
    `_needs_manual_review` 承担（缺失 ⇒ 转人工 + WARNING），两条合起来才安全。
    """
    assert verdict is False, (
        "阈值快照缺失时判成了「图不可读」（会追加『建议重新上传』）："
        "分级依据不知道就不该编造处置建议——那会让用户为服务端缺快照重拍一张"
    )


def test_payload_unreadable_covers_the_missing_snapshot_branch() -> None:
    """**Task 6 的 F6 的判据**：快照缺失支有**直接**判据，且该判据能判红。

    评审（`review-task-6.md` 的 F6）实测：这一支此前**没有任何判据**，且报告给的两处理由
    不成立。它的行为本身是对的（保守方向），故只是 Minor——但"对且没人守"迟早会漂移：
    把 `return False` 改成 `return True` 就会给**每一次**缺快照的任务都追加"请重传"。

    三段（内存变异，文件从不被写）：
    ① **变异真的生效**（独立断言）：变异体在"有字段、快照缺失"上返回 `True`；
    ② **阳性对照**：真实现同一输入返回 `False`，且空字段集那一档仍是 `True`；
    ③ **同一份判据判红**：把变异体的返回值喂给 `_assert_no_retry_advice_without_a_snapshot` ⇒ 必抛。
    """
    fields = [{"fieldName": "有效期至", "value": "2027-01-01", "confidence": 0.99}]

    # ② 阳性对照（判据本体不抛）+ 空字段集优先于快照（同一函数 docstring 逐字要求）。
    assert _payload_is_unreadable(fields, thresholds=None) is False
    _assert_no_retry_advice_without_a_snapshot(
        _payload_is_unreadable(fields, thresholds=None)
    )
    assert _payload_is_unreadable([], thresholds=None) is True, (
        "空字段集的判断应排在快照之前（它不依赖任何阈值）："
        "快照缺失时也必须给出『图不可辨识』这条正确建议"
    )
    # 阳性对照的另一半：有快照时三档正常（高置信不转、低置信转）。
    assert _payload_is_unreadable(fields, thresholds=_SNAPSHOT_HIGH_BAR) is False
    assert (
        _payload_is_unreadable(
            [{"fieldName": "有效期至", "value": "2027-01-01", "confidence": 0.5}],
            thresholds=_SNAPSHOT_HIGH_BAR,
        )
        is True
    )

    # 变异：快照缺失支改成 True（编造"请重传"）。
    source = inspect.getsource(_payload_is_unreadable)
    anchor = "    if resolved is None:\n        return False\n"
    assert source.count(anchor) == 1, (
        f"变异锚点在 `_payload_is_unreadable` 的真源码里出现 {source.count(anchor)} 次"
        f"（要求恰好 1 次）：{anchor!r}"
    )
    namespace: dict[str, Any] = dict(vars(ocr_service_module))
    mutated_source = source.replace(anchor, "    if resolved is None:\n        return True\n")
    exec(compile(mutated_source, "<mutant>", "exec"), namespace)
    mutant = namespace[_payload_is_unreadable.__name__]
    assert mutant is not _payload_is_unreadable, "变异体与原函数是同一个对象"

    # ① 变异真的生效。
    mutated_verdict = mutant(fields, thresholds=None)
    assert mutated_verdict is True, (
        f"变异没有生效：变异体给出 {mutated_verdict!r}，期望 True（本自证的前提不成立）"
    )
    # ③ 同一份判据判红。
    with pytest.raises(AssertionError, match="快照缺失"):
        _assert_no_retry_advice_without_a_snapshot(mutated_verdict)


# ---------------------------------------------------------------------------
# ⑥ 修复轮 1 的共用件：内存变异助手
# ---------------------------------------------------------------------------
def _mutant_namespace(
    mutations: Sequence[tuple[Any, tuple[tuple[str, str], ...]]],
    *,
    extra_names: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """把若干**真函数/真类**的源码在内存里改若干处，exec 进同一个命名空间后返回它。

    **为什么返回命名空间而不是单个对象**：一次退化常常要同时打掉两处，而变异体之间
    必须**互相引用**才算真的那次退化——例如"快照缺失时的处置"依赖"读快照"那个辅助函数，
    分别 exec 会让变异体各自拿到**原实现**，于是"变异没生效"却看起来是全绿的。
    共用同一个 `globals` 才复现真实退化。

    `extra_names` 只为补**变异体新引入的名字**（例如它改读 `get_settings()`）；
    真实现从不需要它们——那是"变异体多出来的依赖"，故在这里显式登记、不污染生产路径。

    与 `test_main_assembly.py::_mutant_main` / `test_task_runner.py::_mutant_runner_class`
    同一取向：MUST NOT「改 `src/` + `finally` 还原」——那条路一旦被打断就把变异体留在
    工作树里。每条锚点都断言"在真源码里**恰好**出现 1 次"，否则自证的前提不成立。
    """
    namespace: dict[str, Any] = dict(vars(ocr_service_module))
    namespace["__name__"] = "dsh_mutant_ocr_service"
    if extra_names is not None:
        namespace.update(extra_names)
    for target, patches in mutations:
        source = inspect.getsource(target)
        for anchor, replacement in patches:
            count = source.count(anchor)
            assert count == 1, (
                f"变异锚点在 {target.__name__} 的真源码里出现 {count} 次（要求恰好 1 次）："
                f"{anchor!r}——锚点漂了就必须先修锚点，MUST NOT 让它静默变成『什么都没变』"
            )
            source = source.replace(anchor, replacement)
        exec(
            compile("from __future__ import annotations\n" + source, "<mutant>", "exec"),
            namespace,
        )
        assert namespace[target.__name__] is not target, (
            f"{target.__name__} 的变异体与原对象还是同一个：自证的前提不成立"
        )
    return namespace


# ---------------------------------------------------------------------------
# ⑦ 修复轮 1 · F4：池归属的**真判据**（线程名）与它的退化变异
# ---------------------------------------------------------------------------
async def test_pool_attribution_criterion_discriminates(
    api_client: TestClient, clock: _FakeClock
) -> None:
    """**F4 的判别力自证**：把真源码的池选择换成 starlette 默认线程池 ⇒ 判据必须红。

    评审者的原始探针（`%TEMP%` 里的 pytest 插件）就是这么做的：把 `_desensitize` 改走
    `starlette.concurrency.run_in_threadpool`（= 进程共享的默认线程池，工单 §Step 3
    逐字禁止的形态），`test_ocr_pipeline.py` 当时仍然 **9 passed** ⇒ 池归属没有判据。
    本条用**内存变异**复现同一个退化，并断言判据 `_assert_runs_on_cpu_pool` 会红。

    三段缺一不可：

    1. **前提自证**：`CPU_THREAD_PREFIX` 描述的确实是 `cpu_pool()` 建出来的线程名
       （真工厂现跑一次）——否则"名字带前缀"这条判据可能从头就是错的；
    2. **阴性对照**：判据对不带前缀的线程名必须抛错（排除"恒真断言"）；
    3. **退化变异**：变异体那一轮确实跑完了脱敏（观测非空），但判据仍然红
       ——红的成因只能是"池不对"。
    """
    pool = cpu_pool(max_workers=1)
    try:
        real_name = await asyncio.get_running_loop().run_in_executor(
            pool, lambda: threading.current_thread().name
        )
    finally:
        pool.shutdown(wait=False)
    assert real_name.startswith(CPU_THREAD_PREFIX), (
        f"`cpu_pool()` 建出来的线程名是 {real_name!r}，不带 {CPU_THREAD_PREFIX!r}："
        f"本判据的前提（前缀描述 CPU 池）不成立"
    )

    with pytest.raises(AssertionError, match="CPU 池前缀"):
        _assert_runs_on_cpu_pool(["MainThread"], ["MainThread"])

    mutant = _mutant_namespace(
        [
            (
                OcrTaskHandler,
                (
                    (
                        "                run_cpu_bound(\n",
                        "                run_in_threadpool(\n",
                    ),
                    ("                    executor=self._cpu_pool,\n", ""),
                ),
            )
        ]
    )[OcrTaskHandler.__name__]

    probe = _CpuThreadProbe()
    rig = _make_rig(
        api_client,
        provider=SpyOcrProvider(MockOcrProvider()),
        source=_new_source(declaration=DECLARATION),
        sink=probe.sink,
        detector=probe.detector,
        handler_cls=mutant,
    )
    try:
        _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(rig)
    finally:
        await rig.close()

    assert probe.detector_names and probe.sink_names, (
        f"变异体那一轮没有观测到脱敏执行（检测 {probe.detector_names}、"
        f"落点 {probe.sink_names}）：红的原因就不是「池不对」，本自证不成立"
    )
    with pytest.raises(AssertionError, match="CPU 池前缀"):
        _assert_runs_on_cpu_pool(probe.detector_names, probe.sink_names)


# ---------------------------------------------------------------------------
# ⑧ 修复轮 1 · F5：脱敏那一步的**显式等待上界**（超时 ⇒ 4003，不是 5002）
# ---------------------------------------------------------------------------
#: 注入给处理器的脱敏等待上界（秒）。取小值是为了让判据**有界**：真实现必须在它到点时
#: 就放弃等待，而不是等下面那个卡住的检测器自己放开。
_DESENSITIZE_TIMEOUT_S = 0.05

#: 卡住那一步的自带上界（秒）。它**不是**"测试等一下再断言"，而是"这一步很慢"的模拟：
#: 上界一到，检测器正常返回，故 MUST NOT 留下永远卡住的线程（CPU 池是有界的）。
_BLOCK_S = 0.3

#: 脱敏超时的 `reason` 字面量（裁定 R2 的"失败/超时 ⇒ 4003"在成因层面的判别依据）。
#: **刻意写成字面量**，不从被测模块 import 常量再断言它——那是"断言对象是测试自己写的
#: 代码"的形态，本组已抓出多条这种恒真假绿（`RETRY_SUGGESTION` 同款处理）。
DESENSITIZE_TIMEOUT_REASON = "desensitize-timeout"


class _HangingDetector:
    """`detect()` 阻塞到一个**有上界的**等待（模拟"卡住的 CPU 活"）。

    为什么不用 `time.sleep` / `asyncio.sleep`：本组纪律是测试里 MUST NOT 有任意 sleep；
    这里的等待有**硬上界**（`block_s`），一到就正常返回一个合法遮盖区域，让下游能走到底。
    它模拟的是"这一步很慢"，不是"测试等一下再断言"。
    """

    def __init__(self, *, block_s: float) -> None:
        self._block_s = block_s
        self.release = threading.Event()

    def detect(self, *, image: bytes) -> tuple[RedactionRegion, ...]:
        self.release.wait(timeout=self._block_s)
        return (RedactionRegion(kind="face", x=2, y=2, width=5, height=5),)


def _assert_desensitize_timeout_is_4003(
    failure: AiCoreError | None, provider_calls: Sequence[Any]
) -> None:
    """**F5 的判据本体**：脱敏等待超界 ⇒ `4003`（reason 可分辨）且**没有外发**。

    三条断言对应三件事：

    1. **未外发**（D4 / R-03）：超时后 MUST NOT 调通道——"没完成脱敏就外发"是红线；
    2. **失败被看见**：一个"超时后继续跑/静默吞掉"的实现连异常都没有；
    3. **码与成因可分辨**：`4003`（不是任务级的 `5002`），且 `reason` 是脱敏超时那一档
       ——裁定 R14 要求同码不同因在日志/字段层面分得出来。
    """
    assert provider_calls == [], (
        f"脱敏超时却调用了 Provider（{list(provider_calls)}）——违反 D4/R-03："
        f"未完成脱敏的图像 MUST NOT 外发"
    )
    assert failure is not None, (
        "脱敏卡住时处理器没有抛出任何 `AiCoreError`：超时被静默吞掉了"
        "（那种实现会把『这一次没成』说成『正常完成』）"
    )
    assert failure.code == CHANNEL_FAILURE_CODE, (
        f"脱敏超时的终码应为 {CHANNEL_FAILURE_CODE}（裁定 R2 的『失败/超时一律 4003』），"
        f"实际 {failure.code}——`5002` 说明超时是任务级护栏给的，脱敏那一步没有自己的上界"
    )
    assert getattr(failure, "reason", None) == DESENSITIZE_TIMEOUT_REASON, (
        f"脱敏超时的 reason 应为 {DESENSITIZE_TIMEOUT_REASON!r}，"
        f"实际 {getattr(failure, 'reason', None)!r}：同码 4003 的成因必须可分辨（R14）"
    )


async def _drive_with_hanging_desensitize(
    api_client: TestClient, *, handler_cls: type[OcrTaskHandler] = OcrTaskHandler
) -> tuple[AiCoreError | None, SpyOcrProvider]:
    """跑一条完整链路，其中"脱敏"这一步会被卡住 `_BLOCK_S`（上界见 `_HangingDetector`）。

    注入的 `desensitize_timeout_s` 刻意**远小于**卡住时长，于是"有没有等待上界"这件事
    直接决定这一轮的结局：有上界 ⇒ `4003`（超时那条）；没有 ⇒ 等到卡住的那一步自己放开。
    """
    assert _DESENSITIZE_TIMEOUT_S < _BLOCK_S, (
        f"判据前提不成立：注入的上界 {_DESENSITIZE_TIMEOUT_S}s 不小于卡住时长 {_BLOCK_S}s"
    )
    detector = _HangingDetector(block_s=_BLOCK_S)
    provider = SpyOcrProvider(MockOcrProvider())
    settings = api_client.app.state.settings.model_copy(
        update={"desensitize_timeout_s": _DESENSITIZE_TIMEOUT_S}
    )
    rig = _make_rig(
        api_client,
        provider=provider,
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        detector=detector,
        settings=settings,
        handler_cls=handler_cls,
    )
    try:
        _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(rig)
    finally:
        # 让被卡住的线程收尾：判据已经断言完"我们不再等它"，但 MUST NOT 留一个永远卡住的
        # 线程（池有界，卡住会一直占着并发额度）。
        detector.release.set()
        await rig.close()
    return _RecordingRunner.failure, provider


async def test_desensitize_timeout_becomes_4003_with_reason(
    api_client: TestClient, clock: _FakeClock
) -> None:
    """**F5**：脱敏那一步由 `asyncio.wait_for` 按 `Settings.desensitize_timeout_s` 收口，
    超界 ⇒ `4003`（`reason=desensitize-timeout`），**不是**任务级的 `5002`。

    修复前的形态（评审实测）：`run_cpu_bound` 的签名里**没有** timeout 参数，
    `desensitize_timeout_s` 只被 `timeout_s()` 的 `max()` 吃掉 ⇒ 代码里那句
    "失败/超时一律 `4003`" **不成立**：脱敏卡死只能等任务级超时，运维看到的是 `5002`。

    ## 诚实边界（本条**不**证明的事）

    超时只取消"等待"：`desensitize` 跑在线程池的线程上，Python 无法安全强杀线程，
    那个线程会跑到结束（产出一律被丢弃）。本判据钉的是"我们不再等它、并且已经拒绝外发"，
    MUST NOT 被读成"超时后计算已停止"（实现侧的 docstring 与本文件都逐字登记了这条）。
    """
    failure, provider = await _drive_with_hanging_desensitize(api_client)

    _assert_desensitize_timeout_is_4003(failure, provider.calls)


async def test_desensitize_timeout_criterion_discriminates(
    api_client: TestClient, clock: _FakeClock
) -> None:
    """**F5 的判别力自证**：把真源码的等待上界换成 `None`（= 没有上界）⇒ 判据必须红。

    变异体是同一个真实现的退化版本（文件从不被写）：它照样把脱敏放到注入的池里、
    照样能跑通全链路 ⇒ 它会在卡住的那一步自己放开之后**成功**。于是"超时 ⇒ 4003"
    这条判据不可能再被满足——这正是修复前那个形态。
    """
    mutant = _mutant_namespace(
        [
            (
                OcrTaskHandler,
                (("                timeout=bound_s,\n", "                timeout=None,\n"),),
            )
        ]
    )[OcrTaskHandler.__name__]

    failure, provider = await _drive_with_hanging_desensitize(api_client, handler_cls=mutant)

    assert provider.calls, (
        "变异体（没有等待上界）那一轮没有调用 Provider：那说明红的原因不是"
        "「上界被拿掉」，本自证不成立"
    )
    # 判据的第一条（未外发）会先响——"没有上界 ⇒ 等到脱敏跑完 ⇒ 原图之外的东西被外发"
    # 正是 F5 最重的后果。故 match 同时接受判据的两种失败形态，但**必须**是这两条之一
    # （不接受"因为别的原因抛错"）。
    with pytest.raises(AssertionError, match=r"脱敏超时却调用了 Provider|没有抛出任何"):
        _assert_desensitize_timeout_is_4003(failure, provider.calls)


# ---------------------------------------------------------------------------
# ⑨ 修复轮 1 · F1/R26：任务级超时必须有出处（容得下通道最坏预算 + 脱敏上界）
# ---------------------------------------------------------------------------
def _worst_case_channel_budget_s(settings: Settings) -> float:
    """通道的**最坏预算**（秒）——**从 `provider/guard.py` 现算**，MUST NOT 抄数字。

    预算 = `（重试上限 + 1）` 次尝试 × 单次上界 + 退避合计：

    - 尝试次数与单次上界取 `guard_config_from(settings)`（重试上限来自 `Settings`，
      单次上界就是 `ai_call_timeout_s`——三个通道实现都逐字 `min(声明值, 它)`）；
    - 退避序列的**基数与公比不在 `Settings` 里**（`guard_config_from` 的 docstring 逐字：
      它们是平台已定档的序列，不是部署决策），故从 `GuardConfig` 的**字段默认值**读——
      仍然不是"把 1s/2s/4s… 抄进测试"。

    期望值一旦抄成常量，`provider/guard.py` 改了重试节奏而这里不跟，判据就会**静默失效**；
    现算的代价是多 import 一次护栏，收益是"谁改了护栏，谁的那条判据会一起动"。
    """
    config = guard_config_from(settings)
    attempts = config.max_retries + 1
    backoff = sum(
        config.backoff_base_s * config.backoff_factor ** (n - 1)
        for n in range(1, config.max_retries + 1)
    )
    return attempts * config.timeout_s + backoff


def _assert_task_timeout_covers_channel_budget(timeout_s: float, settings: Settings) -> None:
    """**F1/R26 的判据本体**：任务级超时 > 通道最坏预算 + 脱敏等待上界。

    为什么必须是**严格大于**：任务级超时是执行器包住整条 `handle` 的那道护栏；
    一旦它先到点，执行器给的是 `5002`（任务超时），而通道自己的 `4003` **永远没机会**
    吐出到 `error_code` 上——`tasks.md` 4.11「按 `error_code` 分别计数」的全部意义
    （把"通道失败"与"依赖超时"分开）就此落空。
    """
    budget = _worst_case_channel_budget_s(settings)
    required = budget + float(settings.desensitize_timeout_s)
    assert timeout_s > required, (
        f"任务级超时 {timeout_s}s 不大于「通道最坏预算 {budget}s + 脱敏上界 "
        f"{settings.desensitize_timeout_s}s = {required}s」：超时会先于通道失败触发，"
        f"把可分辨的 4003 掩盖成 5002（裁定 R26）"
    )


def test_task_level_timeout_covers_the_worst_case_channel_budget(
    api_client: TestClient,
    clock: _FakeClock,
    source: InMemoryImageSource,
    standalone_pool: Executor,
) -> None:
    """**F1/R26**：`timeout_s()` 取独立定档的 `ocr_task_timeout_s`，且容得下最坏预算。

    修复前的形态：`max(ai_call_timeout_s, desensitize_timeout_s) = 5.0s`，而通道最坏
    ≈ 61s ⇒ 任何"会被重试"的通道失败都要 ≥31s 才吐出自己的码，任务级 5s 必然先响。
    这条判据把"借来的值"变成**有出处的约束**：预算从 `provider/guard.py` 现算。

    同时钉住"它随配置变、不是被冻结的常量"：换一个 `ocr_task_timeout_s` 必须立刻反映出来。
    """
    settings = api_client.app.state.settings
    handler = _make_handler(
        api_client,
        provider=None,
        source=source,
        sink=InProcessImageSink(),
        pool=standalone_pool,
    )
    _assert_task_timeout_covers_channel_budget(handler.timeout_s(), settings)

    other_value = float(settings.ocr_task_timeout_s) + 30.0
    other = settings.model_copy(update={"ocr_task_timeout_s": other_value})
    other_handler = _make_handler(
        api_client,
        provider=None,
        source=source,
        sink=InProcessImageSink(),
        pool=standalone_pool,
        settings=other,
    )
    assert other_handler.timeout_s() == other_value, (
        f"换了 `ocr_task_timeout_s={other_value}` 之后 `timeout_s()` 仍是 "
        f"{other_handler.timeout_s()}：它没有被现读（冻结常量或读了别的字段）"
    )
    assert other_handler.timeout_s() != handler.timeout_s()


def test_task_level_timeout_criterion_discriminates(
    api_client: TestClient,
    clock: _FakeClock,
    source: InMemoryImageSource,
    standalone_pool: Executor,
) -> None:
    """**F1 的判别力自证**：把 `timeout_s()` 换回旧的 `max(ai_call_…, desensitize_…)`
    ⇒ 判据必须红（这正是修复前那个"借来的值"）。

    阳性对照在同一个用例里：真实现先通过同一份判据 ⇒ 排除"判据一律抛错"。
    """
    settings = api_client.app.state.settings
    good = _make_handler(
        api_client,
        provider=None,
        source=source,
        sink=InProcessImageSink(),
        pool=standalone_pool,
    )
    _assert_task_timeout_covers_channel_budget(good.timeout_s(), settings)

    mutant = _mutant_namespace(
        [
            (
                OcrTaskHandler,
                (
                    (
                        "        return float(self._settings.ocr_task_timeout_s)",
                        "        return max(float(self._settings.ai_call_timeout_s), "
                        "float(self._settings.desensitize_timeout_s))",
                    ),
                ),
            )
        ]
    )[OcrTaskHandler.__name__]
    bad = _make_handler(
        api_client,
        provider=None,
        source=source,
        sink=InProcessImageSink(),
        pool=standalone_pool,
        handler_cls=mutant,
    )
    borrowed = max(
        float(settings.ai_call_timeout_s), float(settings.desensitize_timeout_s)
    )
    assert bad.timeout_s() == borrowed, (
        f"变异体的 `timeout_s()` 是 {bad.timeout_s()}（期望旧的借用值 {borrowed}）："
        f"变异没有落在它该落的那一行上，本自证不成立"
    )
    with pytest.raises(AssertionError, match="通道最坏预算"):
        _assert_task_timeout_covers_channel_budget(bad.timeout_s(), settings)


# ---------------------------------------------------------------------------
# ⑩ 修复轮 1 · F2/R25：分级阈值取**当次快照**，不取当前 Settings
# ---------------------------------------------------------------------------
#: 两套刻意不同的阈值快照（同一份输入在它们之下必须给出**不同**结论）。
#: 用 `confidence_thresholds` 造（受理侧冻结快照用的就是它）——键名不是测试自己编的。
_SNAPSHOT_LOW_BAR = confidence_thresholds(high=0.4, medium=0.3)
_SNAPSHOT_HIGH_BAR = confidence_thresholds(high=0.9, medium=0.7)

#: 三格共用的字段（置信度 0.5：在两套快照里分别判成 HIGH 与 LOW）。
_PROBE_FIELDS: list[dict[str, Any]] = [
    {"fieldName": "有效期至", "value": "2027-01-01", "confidence": 0.5}
]


def _assert_snapshot_drives_the_verdict(with_low_bar: bool, with_high_bar: bool) -> None:
    """**R25 的判据本体**：同一份输入 + 两套当次阈值快照 ⇒ 结论**跟着快照走**。

    这是"读当次快照"在函数层面的可判定形态：一个忽略 `thresholds` 而读当前配置的实现
    在两次调用上会给出**同一个**结果，于是本条必红（判别力自证见下一条用例）。
    """
    assert with_low_bar is False, (
        "低阈值快照（0.4/0.3）下 0.5 应判 HIGH ⇒ 不转人工，实际转了："
        "阈值不是从当次快照来的（或三分的边界被改了）"
        "——Task 3 的 M-3 更正：这里此前把 0.4/0.3 误标成「高阈值快照」（断言本身是对的）"
    )
    assert with_high_bar is True, (
        "高阈值快照（0.9/0.7）下 0.5 应判 LOW ⇒ 转人工，实际没转："
        "阈值不是从当次快照来的（或三分的边界被改了）"
    )


def _assert_missing_snapshot_is_manual_review(verdict: bool) -> None:
    """**R25 缺失分支的判据本体**：快照缺失 ⇒ 转人工（「没有依据」不等于「不需要人工」）。

    日志那一半（WARNING 必须存在）由用例用 `caplog` 判——它需要 pytest 的夹具，
    故不塞进这个纯函数判据里。
    """
    assert verdict is True, (
        "快照缺失时没有转人工（er.md:40 的兜底）：分级依据缺失 MUST NOT 被当成"
        "「不需要人工」"
    )


def test_manual_review_follows_the_task_snapshot_not_current_settings() -> None:
    """**R25**：分级阈值取自**当次快照**（`ai_task.model_meta.thresholds`），不是当前配置。

    `spec.md:128` 要求血缘含「**当次**置信度阈值快照」，目的逐字是"同一任务在任何时候
    复算都得到同一结论"；读当前配置会让运营改阈值**追溯性地**改变历史结论的含义。

    ## M1 的可观测性边界（如实登记）

    M1 拿不到申报类目 ⇒ `category_match` 恒 `False` ⇒ `needs_manual_review` 恒为真，
    故这条因果在**端到端链路上观察不到**。本判据因此在函数级判：同一份输入 + 两套快照
    ⇒ 不同结论（`category_match=True` 把类目那条恒真判据让开），并附退化变异。
    """
    with_low = _needs_manual_review(
        _PROBE_FIELDS, category_match=True, thresholds=_SNAPSHOT_LOW_BAR
    )
    with_high = _needs_manual_review(
        _PROBE_FIELDS, category_match=True, thresholds=_SNAPSHOT_HIGH_BAR
    )
    _assert_snapshot_drives_the_verdict(with_low, with_high)
    assert with_low != with_high, (
        "两套快照在同一份输入上给出了同一个结论：本判据没有判别力（前提不成立）"
    )

    # 退化变异：忽略当次快照、改读当前 Settings ⇒ 两套快照必然给出同一个结论 ⇒ 必红。
    mutant = _mutant_namespace(
        [
            (
                _needs_manual_review,
                (
                    (
                        "    resolved = _snapshot_thresholds(thresholds)",
                        "    resolved = (float(get_settings().confidence_high), "
                        "float(get_settings().confidence_medium))",
                    ),
                ),
            )
        ],
        extra_names={"get_settings": get_settings},
    )[_needs_manual_review.__name__]
    mutant_low = mutant(_PROBE_FIELDS, category_match=True, thresholds=_SNAPSHOT_LOW_BAR)
    mutant_high = mutant(_PROBE_FIELDS, category_match=True, thresholds=_SNAPSHOT_HIGH_BAR)
    assert mutant_low == mutant_high, (
        f"变异体（读当前 Settings）在两套快照上给出了不同结论"
        f"（{mutant_low}/{mutant_high}）：那说明红的原因不是「没读快照」，本自证不成立"
    )
    with pytest.raises(AssertionError, match="当次快照"):
        _assert_snapshot_drives_the_verdict(mutant_low, mutant_high)


def test_missing_thresholds_snapshot_turns_into_manual_review_with_a_warning(
    caplog: pytest.LogCaptureFixture,
) -> None:
    """**R25 的另一半**：快照缺失 ⇒ **显式**转人工 + 一条 WARNING，MUST NOT 静默回落。

    一个"缺失就读当前配置"的实现会让留痕**不可证伪**：没有快照的历史任务用今天的阈值
    被解释，而现场看不到任何异常（本项目反复出现的"静默漂移"）。故处置是可见的：
    按 `er.md:40` 兜底转人工 + 日志里一条 WARNING。

    判据读的是**真的日志记录**（`caplog`），不是"某个函数返回了 True"——
    一个"返回 True 但没有留下任何信号"的实现会在这里红。
    """
    fields = [{"fieldName": "有效期至", "value": "2027-01-01", "confidence": 0.99}]
    with caplog.at_level(logging.WARNING, logger="aicore.service.ocr_service"):
        verdict = _needs_manual_review(fields, category_match=True, thresholds=None)

    _assert_missing_snapshot_is_manual_review(verdict)
    assert any(
        record.name == "aicore.service.ocr_service" and "阈值快照缺失" in record.getMessage()
        for record in caplog.records
    ), (
        f"快照缺失时没有留下 WARNING：{[r.getMessage()[:60] for r in caplog.records]}——"
        f"静默回落过的实现现场没有任何信号（裁定 R25 要求不许静默）"
    )

    # 退化变异：缺失时悄悄回落到当前配置 ⇒ 0.99 会判成 HIGH ⇒ 不再转人工 ⇒ 必红。
    mutant_namespace = _mutant_namespace(
        [
            (
                _snapshot_thresholds,
                (
                    (
                        "    if not isinstance(thresholds, Mapping):\n        return None\n",
                        "    if not isinstance(thresholds, Mapping):\n"
                        "        _fallback = get_settings()\n"
                        "        return (float(_fallback.confidence_high), "
                        "float(_fallback.confidence_medium))\n",
                    ),
                ),
            ),
            (_needs_manual_review, ()),
        ],
        extra_names={"get_settings": get_settings},
    )
    mutant = mutant_namespace[_needs_manual_review.__name__]
    missing_verdict = mutant(fields, category_match=True, thresholds=None)
    assert missing_verdict is False, (
        f"变异体（缺失时回落当前配置）给出 {missing_verdict!r}（期望不转人工）："
        f"那说明红的成因不是「静默回落」，本自证不成立"
    )
    with pytest.raises(AssertionError, match="没有转人工"):
        _assert_missing_snapshot_is_manual_review(missing_verdict)


def _assert_loaded_frozen_snapshot(
    loaded: tuple[str, str, dict[str, float] | None, Mapping[str, Any] | None],
    *,
    frozen: Mapping[str, float],
) -> None:
    """**R25 的第三格判据本体**：处理器交出的是**行里那份**当次快照。

    `_load_payload` 是"执行期读回快照"的唯一可观测接缝（判决本身在 M1 恒为真，
    见 `test_manual_review_follows_the_task_snapshot_…` 的边界登记）。

    **Task 8 起这个接缝多交一份东西**：`existing_model_meta`（本行现存的整份血缘，
    供执行期合并），元组因此从 3 项变 4 项。断言仍**只**判第 3 项（阈值快照），
    第 4 项由 Task 8 自己的判据判（`test_task_repo_lineage.py` 与本节正例的前提①）。
    """
    _image_key, _doc_type, thresholds, _existing = loaded
    assert thresholds == dict(frozen), (
        f"执行期读回的阈值快照是 {thresholds!r}，而受理时冻进 "
        f"`ai_task.model_meta.thresholds` 的是 {dict(frozen)!r}："
        f"分级阈值必须取**当次快照**（spec.md:128），MUST NOT 读当前 Settings"
    )


async def test_handler_carries_the_frozen_snapshot_into_the_judgment(
    api_client: TestClient,
    clock: _FakeClock,
    standalone_pool: Executor,
) -> None:
    """**R25 的端到端一半**：受理用阈值 A、处理器手上是阈值 B，读回的必须是 **A**。

    ## 为什么判在 `_load_payload` 上（而不是"落库结论"）

    M1 的 `category_match` 恒 `False` ⇒ `needs_manual_review` 恒为真 ⇒
    "换一套阈值会不会改变落库结论"在端到端链路上**观察不到**（同上一条的边界登记）。
    故这里判的是**快照的来源**：受理时用现场 `Settings`（A）冻结，处理器却拿到另一套
    `Settings`（B），此时 `_load_payload` 交出的仍是 A ⇒ 证明它读的是行里的快照。

    退化变异：把 `thresholds_snapshot_of(row.model_meta)` 换成当前 `Settings` 的两个值
    ⇒ 交出的变成 B ⇒ 同一份判据必红。
    """
    frozen_settings = api_client.app.state.settings
    frozen = confidence_thresholds(
        high=float(frozen_settings.confidence_high),
        medium=float(frozen_settings.confidence_medium),
    )
    current = frozen_settings.model_copy(
        update={"confidence_high": 0.2, "confidence_medium": 0.1}
    )
    current_thresholds = confidence_thresholds(high=0.2, medium=0.1)
    assert dict(frozen) != current_thresholds, (
        "判据前提不成立：受理用的阈值与处理器手上的那套相同，本判据无判别力"
    )

    task_id = _submit(api_client, image_key=IMAGE_KEY_OK)
    handler = _make_handler(
        api_client,
        provider=None,
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        pool=standalone_pool,
        settings=current,
    )
    _assert_loaded_frozen_snapshot(handler._load_payload(task_id, SHARD_JULY), frozen=frozen)

    mutant = _mutant_namespace(
        [
            (
                OcrTaskHandler,
                (
                    (
                        "            thresholds = thresholds_snapshot_of(row.model_meta)",
                        "            thresholds = {'high': self._settings.confidence_high, "
                        "'medium': self._settings.confidence_medium}",
                    ),
                ),
            )
        ]
    )[OcrTaskHandler.__name__]
    mutant_handler = _make_handler(
        api_client,
        provider=None,
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        pool=standalone_pool,
        settings=current,
        handler_cls=mutant,
    )
    mutant_loaded = mutant_handler._load_payload(task_id, SHARD_JULY)
    assert mutant_loaded[2] == current_thresholds, (
        f"变异体读回的是 {mutant_loaded[2]!r}（期望处理器手上的当前配置 "
        f"{current_thresholds!r}）：变异没有落在它该落的那一行上，本自证不成立"
    )
    with pytest.raises(AssertionError, match="当次快照"):
        _assert_loaded_frozen_snapshot(mutant_loaded, frozen=frozen)


# ---------------------------------------------------------------------------
# ⑪ Task 8 · tasks.md 5.7：执行期把通道血缘合并写回 `ai_task.model_meta`
#
# 血缘分两段写（`er.md` §6.1 L331 的五个键）：
#   一（受理期，`submit.py:219`）**只有** `{thresholds: {high, medium}}`；
#   二（执行期，本文件这一节）通道身份四键（`channel`/`provider`/`modelVersion`/`promptVersion`）
#      —— 只有真正调用通道之后才知道。
#
# 这一节钉的是**执行期那一段真的被写进了库里的那一行**，以及**第二段没有覆盖第一段**。
# ---------------------------------------------------------------------------


def _task_model_meta(engine: Engine, task_id: str) -> Any:
    """按分片 7 月表读回 `ai_task.model_meta`（**裸 SQL**，不经仓储的读路径）。

    **JSON 列经裸 SQL 读回是字符串**（`text()` 不带 `JSON` 类型的处理器信息），
    故这里显式按 JSON 解析一次——这是裸 SQL 的已知口径，不是"列里存的是字符串"。
    """
    with engine.begin() as conn:
        row = (
            conn.execute(
                text("select model_meta from ai_task_202607 where task_id = :tid"),
                {"tid": task_id},
            )
            .mappings()
            .one()
        )
    raw = row["model_meta"]
    if raw is None or isinstance(raw, Mapping):
        return raw
    return json.loads(raw)


def _assert_lineage_has_both_segments(
    model_meta: Any, *, frozen: Mapping[str, Any], identity: Mapping[str, Any]
) -> None:
    """**判据本体**：库里那一行同时含受理期快照与执行期通道身份（`er.md` §6.1 L331）。

    两个期望值都由调用方给出，且都**不是**从被测的那段合并代码反推的：

    - `frozen`：受理期冻结的那一份 `model_meta`（`submit.py:219` 写入的形态，
      键是 `MODEL_META_THRESHOLDS_KEY`）；用例从**提交接口的同一个来源**（现场 `Settings`
      经 `confidence_thresholds`）现算；
    - `identity`：执行期那次调用的通道身份（`er.md` §6.1 的五个键，其中 `thresholds`
      是通道实现给出的空 dict）；用例从**受理时选中的那个通道实现**现取。

    ## 键集合也在这里判（Task 9 收口 / Task 8 的 M-6）

    逐键比对只保证"该有的键都对"，**保证不了键集合恰好**：多写一个键
    （哪怕是 snake_case 的 `model_version`）在逐键比对上**照样全绿**，
    而 `er.md` §6.1 的 `model_meta` 是**跨服务契约**（多一个键=前端拿到没约定的字段）。
    故这里加一条**恰好相等**的断言，期望值**从 `er.md` §6.1 现读**
    （`tests/support/er_doc.model_meta_keys_from_er_md`）——不是从被测实现反推、
    也不是测试里手抄的常量（抄常量等于把"文档写对了"验两遍）。
    判别力自证见 `test_the_lineage_key_set_criterion_discriminates`。
    """
    assert isinstance(model_meta, Mapping), (
        f"`ai_task.model_meta` 不是 JSON 对象（收到 {type(model_meta).__name__}）："
        f"er.md:331 规定它记 `{{channel, provider, modelVersion, promptVersion, thresholds}}`"
    )
    documented_keys = set(model_meta_keys_from_er_md(ER_MD))
    assert set(model_meta) == documented_keys, (
        f"`ai_task.model_meta` 的键集合是 {sorted(model_meta)}，"
        f"而 er.md §6.1 记的是 {sorted(documented_keys)}——键集合必须**恰好**相等："
        f"多一个键（例如把内部字段或 snake_case 别名写进血缘）会让前端拿到契约外的字段；"
        f"少一个键（例如执行期漏写 `modelVersion`）会让血缘不可追溯"
    )
    for key, expected in identity.items():
        if key == MODEL_META_THRESHOLDS_KEY:
            continue
        assert model_meta.get(key) == expected, (
            f"`model_meta[{key!r}]` 是 {model_meta.get(key)!r}，期望执行期那次调用的通道身份 "
            f"{expected!r}——执行期那一段血缘没有写回 `ai_task.model_meta`（tasks.md:75）"
        )
    for key, expected in frozen.items():
        assert model_meta.get(key) == expected, (
            f"`model_meta[{key!r}]` 是 {model_meta.get(key)!r}，而受理期冻进库的是 "
            f"{expected!r}——**第二段覆盖了第一段**。"
            f"`ProviderIdentity.as_model_meta()`（provider/results.py:131）**无条件**返回 "
            f"`thresholds`，而真实通道实现不传它（provider/cloud_ocr.py:45：阈值所有者是"
            f"受理期）⇒ 合并前 MUST 剔除该键"
        )


async def test_pipeline_writes_the_channel_identity_back_into_the_task_row(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
    handler_runner: RunnerHarness,
    spy_provider: SpyOcrProvider,
) -> None:
    """端到端：受理 → 执行器 → 处理器 → 通道 → 血缘合并写回 `ai_task.model_meta`。

    ## 正例先立三段前提（否则这条判据可能在测别的东西）

    ① 受理期**确实**冻结了阈值快照（`submit.py:219`；判据从提交接口的同一个来源现算期望值）；
    ② `_load_payload` 在执行期**读得回**那一份（R25 的读回接缝；也说明它还没被写坏）；
    ③ 执行期那段血缘的期望值来自**受理时选中的那个通道实现**（`spy_provider` 透传真 Mock），
       不是从被测的合并代码反推。

    ## 为什么必读"库里的那一行"而不是处理器的返回值

    `handle()` 的契约返回 `None`（唯一副作用是写一行 `ocr_result`），故"血缘有没有写回"
    只能从**库里的行**看。裸 SQL 读回还顺带排掉了"用被测仓储的读路径验被测仓储的写路径"
    这种自证形态。
    """
    frozen_settings = api_client.app.state.settings
    #: 受理期冻进 `ai_task.model_meta` 的那一份（`submit.py:219` 的形态：**只有** `thresholds`）。
    frozen: dict[str, Any] = {
        MODEL_META_THRESHOLDS_KEY: confidence_thresholds(
            high=float(frozen_settings.confidence_high),
            medium=float(frozen_settings.confidence_medium),
        )
    }
    #: 执行期期望的通道身份：从**受理时选中的那个通道实现**现取（不是手抄的常量）。
    identity = spy_provider.model_meta()
    assert identity.get(MODEL_META_THRESHOLDS_KEY) == {}, (
        f"通道实现给出的 `thresholds` 是 {identity.get(MODEL_META_THRESHOLDS_KEY)!r}，"
        f"期望空 dict（provider/cloud_ocr.py:45：阈值所有者是受理期）——"
        f"本条判据要挡的正是这个空 dict 覆盖受理期快照"
    )

    task_id = _submit(api_client, image_key=IMAGE_KEY_OK)

    # ① 前提：受理期冻结了阈值快照（形态 = 只有 `thresholds` 一个键）。
    before = _task_model_meta(sandbox_engine, task_id)
    assert before == frozen, (
        f"受理期写入的 `model_meta` 是 {before!r}，期望 {frozen!r}（只有阈值快照一份）："
        f"受理与执行**分两段**写的前提不成立"
    )

    # ② 前提：执行期读得回那一份（R25 的读回接缝）。
    handler = handler_runner.inner._handlers["OCR"]
    _assert_loaded_frozen_snapshot(
        handler._load_payload(task_id, SHARD_JULY),
        frozen=frozen[MODEL_META_THRESHOLDS_KEY],
    )

    await handler_runner.run_one(now=JULY)

    # ③ 执行期那一段真的写回了库里的那一行，且第一段仍在。
    _assert_lineage_has_both_segments(
        _task_model_meta(sandbox_engine, task_id), frozen=frozen, identity=identity
    )


#: Task 8 的执行期合并那一处**源码锚点**（`service/ocr_service.py`）。
_LINEAGE_MERGE_ANCHOR = "    identity_meta.pop(MODEL_META_THRESHOLDS_KEY, None)\n"
_LINEAGE_MERGE_REPLACEMENT = "    # 变异：不剔除 —— 空 thresholds 覆盖受理期快照。\n"


def _mutant_ocr_service_module() -> Any:
    """把 `service/ocr_service.py` 整文件在**内存里**改一处，编译出变异模块（文件从不被写）。

    ## 为什么不用本文件既有的 `_mutant_namespace`

    那个助手用 `inspect.getsource(target)` 取**单个函数/类**的源码再 `compile`。本次要变异的
    `_merge_model_meta` 是模块级 `def`，`getsource` 给的是函数体（不含模块的
    `from __future__ import annotations`），而 `_mutant_namespace` 会**再补一行** future import
    ⇒ `SyntaxError: from __future__ imports must occur at the beginning of the file`
    （实测踩到）。整文件编译没有这个问题，也与 `test_task_poll.py::_mutated_tasks_module`
    同一手法（读真源码 → 断言锚点恰好 1 次 → `compile`+`exec`）。

    ## 为什么这里可以整文件 exec 而 `_mutant_namespace` 不行

    整文件编译会**重新执行模块级代码**（import、常量、类定义），代价是几十毫秒；
    换来的是"变异的正是交到数据库的那段代码"。`_mutant_namespace` 复用已导入模块的
    `vars()`，好处是不重复执行 import——两种手法各自适合被变异对象的粒度。
    """
    import types

    source = inspect.getsource(ocr_service_module)
    count = source.count(_LINEAGE_MERGE_ANCHOR)
    assert count == 1, (
        f"变异锚点在 service/ocr_service.py 里出现 {count} 次（要求恰好 1 次）："
        f"{_LINEAGE_MERGE_ANCHOR!r}——锚点漂了就必须显式失败，"
        f"MUST NOT 静默变成「什么都没变」"
    )
    name = "dsh_task8_pipeline_lineage_mutant"
    module = types.ModuleType(name)
    module.__file__ = getattr(ocr_service_module, "__file__", "<mutant>")
    code = compile(
        source.replace(_LINEAGE_MERGE_ANCHOR, _LINEAGE_MERGE_REPLACEMENT),
        module.__file__,
        "exec",
    )
    sys.modules[name] = module
    try:
        exec(code, module.__dict__)
    finally:
        del sys.modules[name]
    return module


async def test_the_lineage_merge_semantics_self_proof(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
    handler_runner: RunnerHarness,
    spy_provider: SpyOcrProvider,
) -> None:
    """**判别力自证**：把"剔除 `thresholds`"那一步从真源码里去掉 ⇒ 判据**必红**。

    ## 变异（内存变异，文件从不被写）

    把 `service/ocr_service.py` 里 `identity_meta.pop(MODEL_META_THRESHOLDS_KEY, None)`
    那一行换成注释 ⇒ `as_model_meta()` 的空 `thresholds` 直接覆盖受理期快照。
    这正是 `task-8-brief` §Interfaces 的合并式 `{**existing, **identity}` 照抄之后的行为
    （勘误：计划散文那句是错的，见本文件同节的说明与本模块的模块 docstring）。

    ## 三段

    ① **变异真的生效**（独立断言）：变异体的**合并产物**里 `thresholds` 变成 `{}`
       ——不是"判据红了所以变异生效了"；
    ② **阳性对照**：真实现先把五个键写进库里的那一行，判据本体**不抛**；
    ③ **同一份判据判红**：把**变异体写出的那一行**（写进同一张表的另一个任务）喂给
       同一份判据 ⇒ 必抛，且红在"第二段覆盖了第一段"那一条上；
    ④ **反向对照**：变异体的产物明明**通道身份四键齐全**（所以红的原因不可能只是
       "变异体什么都没写"）。

    ## 为什么变异体那一行也**真的写进库**

    判据读的是"库里那一行"。若只把变异体的返回值（一个 dict）喂给判据，那判据的
    "读库"这一步就被绕过去了 —— 而那一步恰恰是本判据与被测对象的接口。
    故这里用变异体的合并产物**真的 UPDATE 一行**，判据读回它。
    """
    frozen_settings = api_client.app.state.settings
    frozen = {MODEL_META_THRESHOLDS_KEY: confidence_thresholds(
        high=float(frozen_settings.confidence_high),
        medium=float(frozen_settings.confidence_medium),
    )}
    identity = spy_provider.model_meta()

    mutant_module = _mutant_ocr_service_module()
    mutant_merge = mutant_module._merge_model_meta

    # ① 变异真的生效：变异体的合并产物里 `thresholds` 被空 dict 覆盖。
    mutated = mutant_merge(dict(frozen), identity)
    assert mutated[MODEL_META_THRESHOLDS_KEY] == {}, (
        f"变异没有生效：变异体的 `thresholds` 是 "
        f"{mutated[MODEL_META_THRESHOLDS_KEY]!r}，期望 `{{}}`（本自证的前提不成立）"
    )
    # ④ 反向对照：通道身份四键齐全 ⇒ 红的原因不可能是"变异体什么都没写"。
    assert {k: v for k, v in mutated.items() if k != MODEL_META_THRESHOLDS_KEY} == {
        k: v for k, v in identity.items() if k != MODEL_META_THRESHOLDS_KEY
    }, f"变异体的通道身份四键与期望不符：{mutated}"

    # ② 阳性对照：真实现下同一条链路 → 库里那一行两段齐全，判据本体不抛。
    good_task = _submit(api_client, image_key=IMAGE_KEY_OK)
    await handler_runner.run_one(now=JULY)
    _assert_lineage_has_both_segments(
        _task_model_meta(sandbox_engine, good_task), frozen=frozen, identity=identity
    )

    # ③ 把变异体的产物**真的写进另一行**，再用同一份判据判它 ⇒ 必红。
    bad_task = _submit(api_client, image_key=IMAGE_KEY_OK)
    with Session(sandbox_engine) as session:
        session.execute(
            text("update ai_task_202607 set model_meta = :meta where task_id = :tid"),
            {"meta": json.dumps(mutated, ensure_ascii=False), "tid": bad_task},
        )
        session.commit()

    with pytest.raises(AssertionError, match="第二段覆盖了第一段"):
        _assert_lineage_has_both_segments(
            _task_model_meta(sandbox_engine, bad_task), frozen=frozen, identity=identity
        )


# ---------------------------------------------------------------------------
# ⑬ Task 9 收口 · M-6：**键集合**恰好等于 `er.md` §6.1 那五个（含判别力自证）
# ---------------------------------------------------------------------------
#: 键集合自证的变异锚点：`_merge_model_meta` 的返回行（该函数源码里恰好 1 次）。
_LINEAGE_KEY_SET_ANCHOR = (
    "    return {**(dict(existing_model_meta) if existing_model_meta else {}), **identity_meta}\n"
)
#: 变异形态：**多写一个 snake_case 别名**（这正是 M-6 说的"逐键比对发现不了"的那一类。
#: 值取自 `modelVersion`，故它连"值不对"都算不上——只有**键集合**判据看得见它）。
_LINEAGE_KEY_SET_REPLACEMENT = (
    "    merged = {**(dict(existing_model_meta) if existing_model_meta else {}), "
    "**identity_meta}\n"
    '    merged["model_version"] = merged.get("modelVersion")  # 变异：多写一个别名\n'
    "    return merged\n"
)


async def test_the_lineage_key_set_criterion_discriminates(
    api_client: TestClient,
    sandbox_engine: Engine,
    clock: _FakeClock,
    handler_runner: RunnerHarness,
    spy_provider: SpyOcrProvider,
) -> None:
    """**M-6 的判别力自证**：执行期多写一个键 ⇒ 端到端血缘判据**必红在「键集合」那一条上**。

    ## 为什么必须有这一条（评审 `review-task-8.md` 的 M-6）

    `_assert_lineage_has_both_segments` 原先**只逐键比对**：多写一个键（哪怕 snake_case）
    不会被任何常驻判据发现——评审者是加了临时探针才把"恰好 5 键"钉住的。
    "加一条 `set(...) == ...` 断言"本身不构成判别力的证明：它可能恒真
    （期望值抄错、或与实现同源）。故这里做**真源码内存变异**并跑**真链路**。

    ## 三段（本组取向：内存变异自证，文件从不被写）

    ① **变异真的生效**（独立断言）：变异体的合并产物是 `er.md` 五键 **+ `model_version`**
       ——不是"判据红了所以变异生效了"；
    ② **阳性对照**：真实现那一行（经真路由 + 真执行器写进库）键集合**恰好**是五键，
       判据本体**不抛**；
    ③ **红在该红的那一条**：把**变异体写进库的那一行**喂给同一份判据 ⇒ 必抛，
       且红在"键集合必须**恰好**相等"那一条上（不是别的断言先炸）。
    ④ **反向对照**：变异体那一行的五键**值全对** ⇒ 红的原因不可能是"它什么都没写"。
    """
    frozen_settings = api_client.app.state.settings
    frozen: dict[str, Any] = {
        MODEL_META_THRESHOLDS_KEY: confidence_thresholds(
            high=float(frozen_settings.confidence_high),
            medium=float(frozen_settings.confidence_medium),
        )
    }
    identity = spy_provider.model_meta()
    documented = set(model_meta_keys_from_er_md(ER_MD))
    #: 那一行应当长的样子（两个期望值都取自测试自己手里的输入，不从被测实现反推）。
    expected_values = {**identity, **frozen}

    # ② 阳性对照：真实现的库行键集合恰好是 er.md §6.1 那五个，判据本体不抛。
    good_task = _submit(api_client, image_key=IMAGE_KEY_OK)
    await handler_runner.run_one(now=JULY)
    good_row = _task_model_meta(sandbox_engine, good_task)
    assert set(good_row) == documented, (
        f"阳性对照不成立：真实现写出的键集合是 {sorted(good_row)}，"
        f"er.md §6.1 记的是 {sorted(documented)}（本自证的前提不成立）"
    )
    _assert_lineage_has_both_segments(good_row, frozen=frozen, identity=identity)

    # 变异：真源码内存编译 —— 合并产物多写一个 snake_case 别名。
    namespace = _mutant_namespace(
        [
            (
                ocr_service_module._merge_model_meta,
                ((_LINEAGE_KEY_SET_ANCHOR, _LINEAGE_KEY_SET_REPLACEMENT),),
            ),
            # 处理器类**在同一个命名空间里重新 exec** ⇒ 它调用的就是变异后的合并函数
            # （`_mutant_namespace` 的 docstring 逐字说明：变异体必须互相引用才算那次退化）。
            (OcrTaskHandler, ()),
        ]
    )
    mutant_merge = namespace[ocr_service_module._merge_model_meta.__name__]
    mutant_handler_cls = namespace[OcrTaskHandler.__name__]
    assert mutant_handler_cls is not OcrTaskHandler, "变异体与真处理器是同一个对象"

    # ① 变异真的生效（独立断言）：6 个键、恰好多出那一个别名，且五键的值都对。
    mutated_meta = mutant_merge(dict(frozen), identity)
    assert set(mutated_meta) == documented | {"model_version"}, (
        f"变异没有生效：变异体的键集合是 {sorted(mutated_meta)}，"
        f"期望 {sorted(documented | {'model_version'})}（本自证的前提不成立）"
    )
    assert {k: v for k, v in mutated_meta.items() if k != "model_version"} == expected_values, (
        f"变异体的五键值与期望不符：{mutated_meta}"
    )

    # ③ 让变异体**真的把那一行写进库**（判据读的是库行，不是返回值）。
    rig = _make_rig(
        api_client,
        provider=SpyOcrProvider(MockOcrProvider()),
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        handler_cls=mutant_handler_cls,
    )
    try:
        bad_task = _submit(api_client, image_key=IMAGE_KEY_OK)
        await _drive_one(rig)
    finally:
        await rig.close()

    bad_row = _task_model_meta(sandbox_engine, bad_task)
    # ④ 反向对照：五键**值全对**（红的原因不可能是"变异体什么都没写"）。
    assert {k: v for k, v in bad_row.items() if k != "model_version"} == expected_values, (
        f"变异体那一行的五键与期望不符（本自证的前提不成立）：{bad_row}"
    )
    with pytest.raises(AssertionError, match="键集合必须"):
        _assert_lineage_has_both_segments(bad_row, frozen=frozen, identity=identity)
