"""OCR 降级三形态的端到端判据（第 5 组 Task 6 / `tasks.md` 5.5）。

`tasks.md:73` 逐字：实现识别失败与图像模糊的转人工路径（`needsManualReview=true` 或任务降级，
提示重传，**预审流程不因 OCR 失败而阻塞**）；验证：通道失败、图像模糊两类用例通过，
且入驻预审调用方收到明确的降级信号。`spec.md:44`/`:54` 的两句是同一件事：
「识别失败、通道异常或图像不可辨识 ⇒ 转入人工核验并**在适用时**提示重新上传」+
「流程继续流转，不因 OCR 单点失败而阻塞」。

## 四种形态与"唯一可注入的触发方式"（R29 的符号核对后果）

判据的**触发条件必须真能造出来**，故每一档的注入方式都是现核过的：

| 形态 | 触发（唯一可注入） | 期望 |
|---|---|---|
| 图像不可辨识 | `MockFault(kind="empty")` ⇒ 空字段集 | `SUCCEEDED` + 转人工 + 重传提示 |
| 低置信（LOW） | Mock 造不出（地板 `0.70`）⇒ 注入假 `OcrProvider` | `SUCCEEDED` + 转人工 + 重传 |

两条**失败**链路（同一张表的另外两行）走的是 `FAILED`，码必须可分辨：

| 形态 | 触发（唯一可注入） | 期望 |
|---|---|---|
| 通道失败 | `MockFault(kind="error")` ⇒ 抛 `ProviderChannelFailureError` | `FAILED` + `4003` |
| 依赖超时 | `MockFault(kind="timeout")` ⇒ 抛 `ProviderTimeoutError` | `FAILED` + `5002` |

**为什么低置信那一档必须用假通道**：`provider/mock.py:91-92` 的
`_CONFIDENCE_FLOOR = 0.70` 使 Mock 的置信度**恒落在 `[0.70, 0.99]`**，
故障词汇也只有 `timeout` / `error` / `empty` 三档 ⇒ "低置信"在 Mock 上**造不出来**。
**MUST NOT** 为了让 Mock 产出低置信而改它的地板值——那等于改通道契约
（实测过一次：初稿把这一档写成"Mock 返回全部字段 `confidence < 0.7`"，
那条判据**永远等不到自己的输入**，是"恒真假绿"的温床）。

## 三条形态必须互斥（Task 3 已建立的 R3 / R22 / `None` 三分支）

本文件的判据**钉住互斥性**，MUST NOT 把任何两档混成一件：
**空字段集 ≠ 有字段但全缺置信度 ≠ `fields is None`**（三者处置不同：
"让用户重传" / "修通道" / "修通道"）。故主判据同时断言
"图像不可辨识那条**没有**被当失败"，与"低置信那条**也没有**被当失败"。

## 为什么 `max_retries=0`

`core/task_runner.py::_handle_failure` 对**可重试**类型（`OCR.retryable=True`，
`registry.py:167`）的首次失败是 `requeue` + `defer(退避 1s)`，**不写** `error_code`
（那不是"没有失败"，是"重试还没走完"，Task 3 的模块 docstring 已逐字登记）。
本文件要断言的是**终态码**，故驱动参数取 `max_retries=0` ⇒ 首次失败即
`mark_failed`（`task_runner.py:1191`），与 `tests/integration/test_failure_codes_mysql.py`
的 `_run_one_task`（"`max_retries=0` ⇒ 首次失败即终态"）**同一条口径**。
副作用是这一轮**不会**经过退避：本文件因此没有任何等待，也没有可注入的假 `sleep`
（Mock 的 `sleep` 只在 `latency_s > 0` 时才被调用，而本文件不注入延迟）。

## 判别力自证（本组已抓出四条"恒真假绿"）

两条自证的**断言对象都是被测真实现**（从内存编译的真源码里取出的变异体 /
同一个真函数对象），都带**阳性对照** + **"变异生效"断言**，且把退化变异
**固化成常驻测试**（与 `tests/api/test_ocr_pipeline.py` 的 `_mutant_namespace` 同一取向）：
文件从不被写，绝不做"改 `src/` + `finally` 还原"。
"""

from __future__ import annotations

import uuid
from collections.abc import Mapping
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session

from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
from aicore.core.errors import CHANNEL_FAILURE_CODE, AiCoreError
from aicore.core.lease import InMemoryLockStore
from aicore.core.task_runner import RunnerConfig, cpu_pool
from aicore.provider.mock import MockFault, MockOcrProvider, MockScript
from aicore.provider.results import OcrField, ProviderIdentity, ProviderResult
from aicore.repository.base import ShardKey
from aicore.repository.ocr_repo import OcrRepo
from aicore.repository.task_lease_store import SqlTaskLeaseStore
from aicore.service.desensitize import DeclaredRegionDetector, InProcessImageSink
from aicore.service.ocr_match import MatchOutcome, evaluate_match
from aicore.service.ocr_service import (
    _needs_manual_review,
    _suggestions_for,
    _to_contract_fields,
)
from aicore.service.task.confidence import confidence_thresholds
from aicore.service.task.registry import REGISTRY
from tests.api.test_ocr_pipeline import (
    DECLARATION,
    DOC_TYPE,
    IMAGE_KEY_OK,
    JULY,
    TODAY,
    _FakeClock,
    _make_handler,
    _mutant_namespace,
    _new_source,
    _RecordingHandler,
    _RecordingRunner,
)

#: 提交用的账号。与本组其它文件各用各的（沙盒每用例一个内存库，账号仍分开以便排障）。
ACCOUNT_ID = "acc_ocr_degrade"

#: 任务在 `2026-07`（沙盒建了 `ocr_result_202607` 的那个月，R5：分片月只从 `created_at` 来）。
SHARD_JULY = ShardKey(account_id=ACCOUNT_ID, created_at=JULY)

#: 429 → 写死的**期望码**（需求原文里的两个码值，不从被测模块 import 常量再断言它——
#: 那是"断言对象是测试自己写的代码"的形态，本组已抓出多条这种恒真假绿）。
CHANNEL_FAILURE_CODE_LITERAL = 4003
DEPENDENCY_TIMEOUT_CODE_LITERAL = 5002

#: R22 / `spec.md` 的**重传提示**（需求原文，刻意写死：不从被测模块 import 常量再断言它）。
RETRY_SUGGESTION_LITERAL = "图像不可辨识，建议重新上传"

#: 低置信那档用的置信度。它落在**配置的中档下界（默认 0.7）之下**，
#: 且期望值是**现算**出来的（见 `_expected_verdicts`），不读被测模块的常量。
LOW_CONFIDENCE = 0.5
#: 高置信那档（阴性对照：不许把"高置信"也塞进人工复核）。
HIGH_CONFIDENCE = 0.99

#: `_suggestions_for` 产出里**只属于降级档**的那条文案（中文原样取自函数签名处的常量值，
#: 但这里是**独立副本**：谁把它改掉，断言就会红，而不是跟着一起改）。
UNAVAILABLE_TEXT = "图像不可辨识，建议重新上传"


class _FixedConfidenceProvider:
    """返回**指定置信度**的单字段 OCR 通道替身（低置信档的输入形态）。

    只实现处理器用到的那一个方法：处理器依赖的是 `provider/base.py` 的 `OcrProvider`
    **结构**（契约 2 的放行面），故"形状够用"的替身在这里是合法输入。
    字段非空是刻意的——空字段集走 R22 的另一条分支（图像不可辨识），
    两档的输入必须能分开，否则本档的判据会与那条重叠。
    """

    name = "degrade-fixed-confidence"
    model_version = "degrade-fixed-confidence-v1"
    prompt_version = "degrade-fixed-confidence-v1"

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


class _DegradeRunner(_RecordingRunner):
    """本文件的记录版执行器（`max_retries=0` ⇒ **首次失败即终态**，见模块 docstring）。"""

    def __init__(
        self,
        *,
        store: SqlTaskLeaseStore,
        locks: InMemoryLockStore,
        handlers: Any,
        policies: Any,
    ) -> None:
        super().__init__(
            store=store,
            locks=locks,
            handlers=handlers,
            policies=policies,
            config=RunnerConfig(lease_ms=30_000, max_retries=0, concurrency_limit=1),
        )


class _DegradeRig:
    """用例自己驱动的真执行器 + 它需要的几个件（**谁创建谁释放**，含 CPU 池）。"""

    def __init__(
        self,
        runner: _DegradeRunner,
        store: SqlTaskLeaseStore,
        locks: InMemoryLockStore,
        pool: Any,
    ) -> None:
        self.runner = runner
        self.store = store
        self.locks = locks
        self.pool = pool

    @property
    def failure(self) -> AiCoreError | None:
        """最近一次 `execute` 里处理器抛出的业务异常。

        **必须读 `_DegradeRunner.failure` 而不是 `_RecordingRunner.failure`**（本轮实测踩过）：
        `_RecordingRunner.execute` 那句 `type(self).failure = thrown` 写的是**实际类型**的属性，
        而 `_DegradeRunner` 是它的子类 ⇒ 属性落在子类的 `__dict__` 里，
        从父类那一侧读**恒为 `None`**（父类自己的 `failure = None` 挡住了继承查找）。
        表现是"执行器日志明明记了 `code=4003`，判据却读到 `None`"——一条会让人
        去怀疑产品代码的假象。故读取点收在这里，与写入点（`type(self)`）**同一个类**。
        """
        return _DegradeRunner.failure

    async def close(self) -> None:
        await self.runner.aclose()
        self.pool.shutdown(wait=False)


def _submit(api_client: TestClient, *, image_key: str = IMAGE_KEY_OK) -> str:
    """提交一个任务（走**真接口**）；返回任务号。"""
    response = api_client.post(
        "/aicore/ocr",
        json={"imageKey": image_key, "docType": DOC_TYPE},
        headers={
            ACCOUNT_ID_HEADER: ACCOUNT_ID,
            "Idempotency-Key": f"idem-degrade-{uuid.uuid4().hex}",
        },
    )
    assert response.status_code == 202, (
        f"受理失败（{response.status_code}）：{response.text[:300]}"
    )
    task_id: str = response.json()["data"]["taskId"]
    return task_id


def _result_row(engine: Engine, task_id: str) -> Any:
    """按分片键读回 `ocr_result_202607` 里那一行（R1：读取必须带分片键）。"""
    with Session(engine) as session:
        return OcrRepo().get_by_id(session, task_id, shard=SHARD_JULY)


def _pin_clock(api_client: TestClient) -> None:
    """把受理时刻钉进沙盒建了表的那个月（`get_now` 的注入点）。

    **刻意用 `app.dependency_overrides` 而不是请求 `test_ocr_pipeline.py` 的 `clock` 夹具**
    （本轮实测踩过：跨文件 import 夹具函数**不会**把它注册进本模块的夹具表，
    pytest 报 `fixture 'clock' not found`——fixture 只有在 conftest 或本模块里定义才可见）。
    这里复用的仍是那条既有注入口径（`_FakeClock` 替身 + `dependency_overrides`），
    **不是**第二份实现，也没有 patch 任何生产函数。
    """
    api_client.app.dependency_overrides[get_now] = _FakeClock(JULY)


async def _run_task(
    api_client: TestClient,
    *,
    provider: Any,
    source: Any,
    sink: Any,
    engine: Engine,
    detector: Any = None,
) -> tuple[str, AiCoreError | None, Any]:
    """受理一个任务 → 真执行器驱动一轮 → 交出 `(task_id, 处理器抛出的异常, 结果行)`。

    **观测非空是判据的前提**：`list_claimable` 为空即断言失败（MUST NOT 静默跳过——
    跳过会让用例变成"什么都没跑"的假绿，与 `test_ocr_pipeline.py::_drive_one` 同口径）。
    """
    pool = cpu_pool(max_workers=1)
    store = SqlTaskLeaseStore(api_client.app.state.engine_factory)
    locks = InMemoryLockStore()
    runner = _DegradeRunner(
        store=store,
        locks=locks,
        handlers={
            "OCR": _RecordingHandler(
                _make_handler(
                    api_client,
                    provider=provider,
                    source=source,
                    sink=sink,
                    pool=pool,
                    detector=DeclaredRegionDetector() if detector is None else detector,
                )
            )
        },
        policies=dict(REGISTRY),
    )
    rig = _DegradeRig(runner=runner, store=store, locks=locks, pool=pool)
    try:
        task_id = _submit(api_client)
        claimable = store.list_claimable(limit=1, now=JULY)
        assert claimable, "沙盒里没有可领取的任务：受理那一步没落行"
        task = claimable[0]
        claim = await locks.acquire(task.task_id, lease_ms=30_000)
        assert claim is not None, f"租约取不到（{task.task_id}）"
        await runner.execute(task, claim=claim)
    finally:
        await rig.close()
    return task_id, rig.failure, _result_row(engine, task_id)


def _error_code(failure: AiCoreError | None) -> str | None:
    """处理器抛出的**终码字符串**（`ai_task.error_code` 列是 `String(16)`，
    执行器写回时就是 `str(error.code)`；取字符串形态少一层"数字还是字符串"的歧义）。"""
    return None if failure is None else str(failure.code)


def _assert_unavailable_becomes_manual_review(
    *,
    failure: AiCoreError | None,
    row: Any,
    label: str,
) -> None:
    """**图像不可辨识那一档的判据本体**（R22 + `spec.md:54`），两档共用同一份断言。

    两条断言缺一不可：

    - `failure is None`：图像不可辨识 **MUST NOT** 判失败——判 `4003` 会把
      "图看不清"混进"通道坏了"的告警口径，两件事的运维动作不同；
    - `needs_manual_review` 为真：识别成功但不可信 ⇒ 进人工兜底队列
      （`er.md:40`/`:481`）。

    抽成函数是为了让**判别力自证**把变异体跑出来的同一行喂给**同一份**判据
    ——复制一份断言会各自漂移，"自证绿"与"真判据有没有判别力"就成了两件无关的事。
    """
    assert failure is None, (
        f"{label}被当成了失败：处理器抛出 {failure!r}——"
        f"`spec.md:54` 要求『转入人工核验并在适用时提示重新上传』，"
        f"`tasks.md:73` 要求『预审流程不因 OCR 失败而阻塞』"
        f"（空 / 低置信 ≠ 通道失败，MUST NOT 判 {CHANNEL_FAILURE_CODE_LITERAL}）"
    )
    assert row is not None, f"{label}没有落结果行：SUCCEEDED 必须写一行 `ocr_result`"
    assert bool(row.needs_manual_review) is True, (
        f"{label}没有进人工兜底队列（`er.md:40`：置信度不足 / 不可辨识 ⇒ 转人工核验兜底）"
    )
    assert UNAVAILABLE_TEXT in (row.suggestions_json or []), (
        f"{label}的 `suggestions` 里缺少重传提示 {UNAVAILABLE_TEXT!r}："
        f"人工端与调用方拿不到『重新上传』这条处置依据。实际 {row.suggestions_json!r}"
    )


def _assert_warning_relation(codes: Mapping[str, str]) -> None:
    """**判据本体**：两条失败链路的业务码**必须不同**且各自正确。

    参数收的是 `标签 → 终码字符串`（而不是两行数据库记录）：这样"终码从哪读"与
    "两码是否可分辨"分开——自证可以把**变异体产生的那份映射**喂给同一份判据。

    `4003` = 「等到了失败」、`5002` = 「没等到响应 / 熔断」——两条都在**公共契约**
    `services/_common/openapi.yaml` 的 `ErrorCode` 枚举段（**不是**本服务 `docs/openapi.yaml`）。
    2026-09-21 写明确：此处原文是裸的 `openapi.yaml:204`/`:208`，而仓库里有两个
    `openapi.yaml`，裸写有歧义。
    `provider/errors.py` 的模块 docstring 逐字要求两者**计数与告警口径不同**，
    故"都写成同一个码"是可分辨性的直接丧失。
    """
    assert codes["channel"] == str(CHANNEL_FAILURE_CODE_LITERAL), (
        f"通道失败的终码应为 {CHANNEL_FAILURE_CODE_LITERAL}，实际 {codes['channel']!r}"
    )
    assert codes["timeout"] == str(DEPENDENCY_TIMEOUT_CODE_LITERAL), (
        f"依赖超时的终码应为 {DEPENDENCY_TIMEOUT_CODE_LITERAL}，实际 {codes['timeout']!r}"
        f"（`spec.md:72`：依赖调用超时 MUST 与通道失败区分标识）"
    )
    assert codes["channel"] != codes["timeout"], (
        f"两条链路的终码被写成了同一个（{codes['channel']!r}）：运维的"
        f"『通道故障视图』与『依赖劣化视图』合并成了一张表"
    )


def _form_inputs() -> tuple[MatchOutcome, MatchOutcome]:
    """三档形态共用的两个 `MatchOutcome`（同一个**真纯函数**产出，不在用例里手拼）。

    手拼 `MatchOutcome` 会让"字段载荷与判定结论一致"这件事失去前提
    （例如空字段集本该是 `UNKNOWN` + 无有效期字段）。这里让真 `evaluate_match` 现算。
    """
    snapshot_fields = [
        {"fieldName": "有效期至", "value": "2027-01-01", "confidence": LOW_CONFIDENCE}
    ]
    empty = evaluate_match([], doc_type=DOC_TYPE, expiring_days=30, today=TODAY)
    with_field = evaluate_match(
        snapshot_fields, doc_type=DOC_TYPE, expiring_days=30, today=TODAY
    )
    return empty, with_field


def _expected_verdicts(
    thresholds: Mapping[str, float],
) -> tuple[bool, bool, bool]:
    """三格切片的**期望真值**——**从 `settings` 现算**，MUST NOT 读被测模块的常量。

    三格刻意都落在**同一条 `category_match=True`** 上（排除 Q2-A 那条恒真判据的遮挡）：

    | 切片 | 输入 | 期望 `needs_manual_review` |
    |---|---|---|
    | 低置信 | `confidence=0.5`（< 中档下界） | 真（LOW ⇒ 转人工） |
    | 中置信 | 中档下界（既不 < 也不 ≥ 高档下界） | 假（MEDIUM ⇒ 不转） |
    | 高置信 | `0.99`（≥ 高档下界） | 假（HIGH ⇒ 不转） |

    **中置信那格是刻意的**：只看 HIGH 的话，一个把 `MEDIUM` 也判成转人工的实现照样全绿。
    阈值从**真 `Settings`** 现读（期望值不抄成常量），故"阈值可配"这件事也一并被钉住。
    """
    high = float(thresholds["high"])
    medium = float(thresholds["medium"])
    assert 0.0 <= medium <= high <= 1.0, (
        f"阈值快照不在 [0,1] 内或次序颠倒：{dict(thresholds)}"
    )
    assert medium > LOW_CONFIDENCE, (
        f"低置信切片 {LOW_CONFIDENCE} 不小于中档下界 {medium}："
        f"本判据的前提不成立（它必须落在 LOW 档）"
    )
    assert high <= HIGH_CONFIDENCE, (
        f"高置信切片 {HIGH_CONFIDENCE} 未达高档下界 {high}：本判据的前提不成立"
    )
    return (True, False, False)


def _verdicts(impl: Any, thresholds: Mapping[str, float]) -> tuple[bool, ...]:
    """把三格切片喂给某个 `_needs_manual_review` 实现，返回三格的判决。

    **三格都传 `category_match=True`**：M1 的 `category_match` 恒 `False`（Q2-A）
    ⇒ 那一条**恒置位**、会把置信度那一条完全遮住（Task 3 的判别力自证就是被这一点
    真红过一次）。故只有在这一格上，"转不转人工"才**只**由置信度决定。
    """
    medium = float(thresholds["medium"])
    high = float(thresholds["high"])
    confidences = (LOW_CONFIDENCE, (medium + high) / 2, HIGH_CONFIDENCE)
    return tuple(
        bool(
            impl(
                [
                    {
                        "fieldName": "有效期至",
                        "value": "2027-01-01",
                        "confidence": confidence,
                    }
                ],
                category_match=True,
                thresholds=thresholds,
            )
        )
        for confidence in confidences
    )


# ---------------------------------------------------------------------------
# ① 图像模糊 / 不可辨识 / 低置信 ⇒ 转人工，MUST NOT 判失败
# ---------------------------------------------------------------------------
async def test_blurry_low_confidence_goes_to_manual_review_not_failed(
    api_client: TestClient,
    sandbox_engine: Engine,
) -> None:
    """图像模糊 = 识别成功但不可信 ⇒ 转人工兜底，MUST NOT 判失败（`tasks.md`:73）。

    两种"不可信"的成因**各自**跑一条完整链路（受理 → 真执行器 → 真处理器 → 真落库），
    判据对象是**库里的那一行**，不是某个替身的返回值：

    | 成因 | 输入 | 为什么不能用另一种注入方式 |
    |---|---|---|
    | 图像不可辨识 | `MockFault(kind="empty")`（抽到空字段集） | Mock 没有"低置信"这一档（R29） |
    | 低置信 | 假 `OcrProvider`（`confidence=0.5`，字段非空） | Mock 的置信度地板是 `0.70` |

    两档都必须落 `SUCCEEDED` + `needsManualReview=true` + 重传提示：`spec.md:54`
    逐字「转入人工核验，并在适用时提示重新上传」，`tasks.md:73` 逐字「预审流程
    **不因 OCR 失败而阻塞**」。把它们判成 `4003` 会让"图看不清"与"通道坏了"
    混成一个告警口径（`provider/errors.py` 的模块 docstring：两者计数与处置不同）。
    """
    _pin_clock(api_client)
    _, empty_failure, empty_row = await _run_task(
        api_client,
        provider=MockOcrProvider(script=MockScript(fault=MockFault(kind="empty"))),
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        engine=sandbox_engine,
    )
    _assert_unavailable_becomes_manual_review(
        failure=empty_failure, row=empty_row, label="图像不可辨识（空字段集）"
    )
    assert empty_row.fields_json == [], (
        f"空字段集应落空列表（通道确实什么都没识别出），实际 {empty_row.fields_json!r}"
    )

    _, low_failure, low_row = await _run_task(
        api_client,
        provider=_FixedConfidenceProvider(LOW_CONFIDENCE),
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        engine=sandbox_engine,
    )
    _assert_unavailable_becomes_manual_review(
        failure=low_failure, row=low_row, label=f"低置信（{LOW_CONFIDENCE}）"
    )
    assert [field["confidence"] for field in low_row.fields_json] == [LOW_CONFIDENCE], (
        f"低置信那档的置信度没有随输出落库：{low_row.fields_json!r}——"
        f"分级就没有可核的依据（`spec.md:58`：分级随 AI 输出一并返回）"
    )


# ---------------------------------------------------------------------------
# ② 通道失败与依赖超时：两个码必须可分辨
# ---------------------------------------------------------------------------
async def test_channel_failure_and_dependency_timeout_are_distinguishable(
    api_client: TestClient,
    sandbox_engine: Engine,
) -> None:
    """两条链路的 `errorCode` 必须不同（`4003` vs `5002`）。

    ## 两种故障都由**真 Mock 通道**注入，且都经**真执行器**（`max_retries=0` ⇒ 首次即终态）

    `MockFault(kind="error")` ⇒ `ProviderChannelFailureError`（`4003`）；
    `MockFault(kind="timeout")` ⇒ `ProviderTimeoutError`（`5002`）。两条都是通道层
    **真实抛出**的异常，处理器不 catch（`ocr_service.py` 的模块 docstring §「为什么
    MUST NOT import `aicore.provider.errors`」），执行器取的是异常自带的 `AiCoreError.code`
    （`task_runner.py:1196`，**MUST NOT 由执行器猜**）。

    ## 为什么从"处理器抛出的那个异常"读码

    `OCR` 是**可重试**类型，故执行器对 `4003` 的正常处置是 requeue + 退避、**不写**
    `error_code`。本文件用 `max_retries=0` 让它**立即终态**，但**仍不**把"库里的
    `error_code` 列"当判据——那一位由 Task 4.11 的真库集成用例承担
    （`tests/integration/test_failure_codes_mysql.py::test_two_failure_codes_land_separately_on_the_real_db`
    断言 `status='FAILED'` + 两码分别落库 + `GROUP BY` 分组计数）。本文件不重复那条，
    也不假装自己验了它（**如实的语义边界**）。
    """
    _pin_clock(api_client)
    _, error_failure, error_row = await _run_task(
        api_client,
        provider=MockOcrProvider(script=MockScript(fault=MockFault(kind="error"))),
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        engine=sandbox_engine,
    )
    _, timeout_failure, timeout_row = await _run_task(
        api_client,
        provider=MockOcrProvider(script=MockScript(fault=MockFault(kind="timeout"))),
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        engine=sandbox_engine,
    )

    _assert_warning_relation(
        {
            "channel": str(_error_code(error_failure)),
            "timeout": str(_error_code(timeout_failure)),
        }
    )
    # 两条都是**失败**（不是"降级成转人工"）：`errorCode` 只在 FAILED 上有意义。
    assert error_failure is not None and timeout_failure is not None, (
        "两条故障都应由处理器抛出 `AiCoreError`（带通道自带的业务码），"
        f"实际通道失败={error_failure!r}、依赖超时={timeout_failure!r}"
    )
    assert error_failure.code == CHANNEL_FAILURE_CODE, (
        f"通道失败的码应为 {CHANNEL_FAILURE_CODE}（`ChannelFailureError`），"
        f"实际 {error_failure.code}——处理器 MUST NOT 改写通道抛出的码"
    )
    # 失败时**没有**结果行（不落一行"看起来有判定"的假结论）。
    assert error_row is None and timeout_row is None, (
        f"失败却落了 `ocr_result` 行：{error_row!r} / {timeout_row!r}"
        f"（FAILED 的任务不能带一份结果）"
    )


# ---------------------------------------------------------------------------
# ③ 5.5 的「不阻塞」：上一个任务失败后，新提交仍被受理
# ---------------------------------------------------------------------------
async def test_a_failed_task_does_not_block_new_submissions(
    api_client: TestClient,
    sandbox_engine: Engine,
) -> None:
    """`tasks.md:73` 的「预审流程不因 OCR 失败而阻塞」：上一个任务失败后，新提交仍 `202`。

    ## 与 Task 4.11 的集成用例分工（不重复）

    `test_failure_codes_mysql.py::test_channel_downtime_does_not_block_new_submissions`
    在**真 MySQL** 上验同一条口径；本条的沙盒形态仍值得写，因为它把两件事放进
    **同一条链路**：① OCR 任务真的跑到了终态失败（不是"假定通道坏了"）；
    ② 紧接着的新提交没有被那个失败状态挡住。

    ## 两步（第一步是"上一个任务真的失败了"的证据）

    1. 通道 `error` 故障 + `max_retries=0` ⇒ 任务真的 `FAILED(4003)`
       （处理器抛出带 `4003` 的异常 = 该行已被执行器 `mark_failed`）；
    2. 同一账号紧接着提交新任务 ⇒ `202` + 新 `taskId` + 库里确实多一行 `PROCESSING`。

    ## M1 的边界（如实登记）

    受理路径**不查询通道健康状态**（`api/ocr.py` 只写 `ai_task` 一行），故本条证明的是
    "受理链路不被上一次失败阻塞"，**不**证明"端到端在通道宕机期间仍能完成识别"——
    后者本来就不该成立（识别的前提是通道可用），M1 的降级动作是**转人工**。
    """
    _pin_clock(api_client)
    first_task_id, failure, _ = await _run_task(
        api_client,
        provider=MockOcrProvider(script=MockScript(fault=MockFault(kind="error"))),
        source=_new_source(declaration=DECLARATION),
        sink=InProcessImageSink(),
        engine=sandbox_engine,
    )
    assert failure is not None and failure.code == CHANNEL_FAILURE_CODE, (
        f"前置不成立：上一个任务没有以 {CHANNEL_FAILURE_CODE} 失败（{failure!r}）——"
        f'那样本条就退化成"通道没事时受理还能用"，对 5.5 零判别力'
    )

    new_task_id = _submit(api_client)
    assert new_task_id not in {None, ""}, "新提交没有拿到任务号"
    assert new_task_id != first_task_id, (
        f"新提交拿到的是上一个（已失败的）任务号 {new_task_id}：幂等键复用了"
        f"（本用例每次都用新的显式幂等键，故这只能是受理侧的问题）"
    )
    new_row = _result_row(sandbox_engine, new_task_id)
    assert new_row is None, "新任务还没执行，不该有结果行（本用例只验受理）"


# ---------------------------------------------------------------------------
# ④ 判别力自证 A：`_suggestions_for` 的降级文案
# ---------------------------------------------------------------------------
def test_suggestions_for_criterion_discriminates() -> None:
    """**判别力自证 A**：把真源码里那句"追加降级文案"打掉 ⇒ 判据必须红。

    三段缺一不可（本组已抓出四条"恒真假绿"，判据的对象必须是**被测真实现**）：

    1. **阳性对照**：真 `_suggestions_for` 的三格真值由本用例当场算出，且与期望一致
       ——排除"判据一律判红"；
    2. **变异真的生效**：变异体与原函数**不是同一个对象**，且锚点在真源码里**恰好 1 次**
       （`_mutant_namespace` 自检）；三格产出与原实现**可分辨**；
    3. **同一份判据判红**：喂给变异体那三格 ⇒ 必抛（红因是"缺重传提示"）。

    变异体是**同一份真源码**的内存退化版（文件从不被写），退化的正是"谁顺手把
    `suggestions` 精简成规则提示"这个真实会犯的错。
    """
    empty_match, field_match = _form_inputs()
    thresholds = confidence_thresholds(high=0.9, medium=0.7)
    cases: tuple[tuple[list[dict[str, Any]], MatchOutcome, bool], ...] = (
        ([], empty_match, True),
        (
            [
                {
                    "fieldName": "有效期至",
                    "value": "2027-01-01",
                    "confidence": LOW_CONFIDENCE,
                }
            ],
            field_match,
            True,
        ),
        (
            [
                {
                    "fieldName": "有效期至",
                    "value": "2027-01-01",
                    "confidence": HIGH_CONFIDENCE,
                }
            ],
            field_match,
            False,
        ),
    )

    def produced(impl: Any) -> tuple[tuple[str, ...], ...]:
        return tuple(
            tuple(impl(fields, match=match, thresholds=thresholds))
            for fields, match, _ in cases
        )

    originals = produced(_suggestions_for)
    # **期望不手抄**：每格都是"matcher 的原文 + （转人工时）降级提示"，
    # 其中 matcher 的原文由同一个匹配器**现算**（手抄一份会在规则表变动时静默失效）。
    expected = tuple(
        (
            *match.suggestions,
            *((UNAVAILABLE_TEXT,) if manual else ()),
        )
        for _, match, manual in cases
    )
    assert originals == expected, (
        f"阳性对照不成立：真实现在三格上给出 {originals}（期望 {expected}）。"
        f"三格依次是『空字段集（不可辨识）』『有字段但低置信』『有字段且高置信』"
    )
    # 前提自证：三格**必须真的分列**（否则"三格都对"这条判据可能只是同一格的复读）。
    assert len(set(originals)) == 3, (
        f"三格产出没有两两可分（{originals}）：'转人工'这条判据在三格上都一样，"
        f"它就没有判别力"
    )
    assert originals[0][-1] == UNAVAILABLE_TEXT
    assert originals[2][-1] != UNAVAILABLE_TEXT

    # **变异打在 `_suggestions_for` 自己身上**（把"图能不能辨认"的判据换成一句恒真的
    # "字段非空就算不可读"）：复现的正是本轮实测抓到的那个退化——Q2-A 的类目降级
    # （`category_match` 恒假）也会触发重传提示，于是**每一次正常识别都被要求重拍**。
    #
    # **为什么不去变异 `_payload_is_unreadable`**（本轮实测踩过，如实登记）：
    # `_mutant_namespace` 只把**被变异的那一个**函数 exec 进命名空间，而函数体里的模块
    # 全局名在那份命名空间里仍指向**原实现**（实测：变异体三格产出与原实现逐字相同）
    # ⇒ 自证会变成"变异体与原实现无从分辨"。故变异必须**自包含在同一函数体内**。
    mutants = _mutant_namespace(
        [
            (
                _suggestions_for,
                (
                    (
                        "    if _payload_is_unreadable(fields, thresholds=thresholds):\n",
                        "    if fields:\n",
                    ),
                ),
            )
        ]
    )
    degraded_suggestions_for = mutants[_suggestions_for.__name__]
    assert degraded_suggestions_for is not _suggestions_for, (
        "变异体与原函数是同一个对象：自证的前提不成立"
    )
    degraded = tuple(
        tuple(degraded_suggestions_for(fields, match=match, thresholds=thresholds))
        for fields, match, _ in cases
    )
    assert degraded != originals, (
        f"变异没有生效（变异体三格仍是 {degraded}）：自证的前提不成立"
    )
    assert originals[2] == expected[2] and degraded[2] != expected[2], (
        f"变异体在高置信那格没变（原 {originals[2]} / 变异 {degraded[2]}）："
        f"本自证的前提不成立（该退化正是『凡有字段都提示重传』）"
    )
    # **同一份判据**喂给变异体那一格 ⇒ 必抛，且红因是"缺重传提示"。
    with pytest.raises(AssertionError, match="缺少重传提示"):
        _assert_unavailable_becomes_manual_review(
            failure=None,
            row=_StubRow(needs_manual_review=True, suggestions_json=degraded[0]),
            label="图像不可辨识（空字段集）",
        )


class _StubRow:
    """把"一行 `ocr_result`"的两个被读字段喂给判据本体的最小载体（**只服务自证**）。

    自证里的那一行来自**变异体编译出的纯函数产出**（不是库里的行），故造不了 ORM 实体；
    判据本体只读 `needs_manual_review` / `suggestions_json` 两个属性，
    这里就只给这两个——多给一个字段就等于把"判据读了什么"变成猜测。
    """

    def __init__(self, *, needs_manual_review: bool, suggestions_json: list[str]) -> None:
        self.needs_manual_review = needs_manual_review
        self.suggestions_json = suggestions_json


def test_suggestions_for_does_not_duplicate_rule_suggestions() -> None:
    """**降级文案是"追加"，不是"替换"**：规则提示与 Q2-A 文案都 MUST 保留。

    一个把 `suggestions` 整份重写成"请重新上传"的实现也能满足"含重传提示"，
    但它会**吃掉** matcher 的规则提示（"有效期不足 N 天"）与 Q2-A 的降级说明
    ——人工端因此读不到"为什么转人工"。本用例用一个**带规则提示**的 `MatchOutcome`
    （真 `evaluate_match` 在 `EXPIRING` 档的产出）钉住这一点。
    """
    expiring_fields = [
        {"fieldName": "有效期至", "value": "2026-07-20", "confidence": LOW_CONFIDENCE}
    ]
    expiring = evaluate_match(
        expiring_fields, doc_type=DOC_TYPE, expiring_days=30, today=TODAY
    )
    assert len(expiring.suggestions) == 2, (
        f"本用例的前提不成立：`EXPIRING` 档的规则文案应恰好 1 条 + Q2-A 1 条，"
        f"实际 {expiring.suggestions!r}"
    )
    thresholds = confidence_thresholds(high=0.9, medium=0.7)

    suggestions = _suggestions_for(
        expiring_fields, match=expiring, thresholds=thresholds
    )

    assert list(expiring.suggestions) == suggestions[: len(expiring.suggestions)], (
        f"降级文案吃掉了 matcher 的规则提示：{suggestions!r} 的前 {len(expiring.suggestions)} 条"
        f"应逐字等于 {expiring.suggestions!r}"
    )
    assert suggestions[-1] == UNAVAILABLE_TEXT, (
        f"降级文案应**追加在最后**（人工端按顺序读），实际 {suggestions!r}"
    )


def test_suggestions_for_keeps_the_three_branches_mutually_exclusive() -> None:
    """**R22 的重传提示 MUST NOT 加到"不合契约"那一档上**（Task 3 的 R3 三分支互斥）。

    | 输入 | 处置 | `suggestions` 里的重传提示 |
    |---|---|---|
    | 空字段集（通道正常、图不可辨识） | 落行 + 转人工（R22） | **有**（让用户重传） |
    | 有字段但**全缺置信度** | `4003`（R3：通道不合契约） | **无**——那是"修通道"，不是"让用户重传" |

    第二档由 `handle` 的 `result.fields and not fields` 守卫拦成 `4003`，
    **到不了** `_suggestions_for`（Task 3 已有 `test_fields_without_confidence_fail_the_contract`
    钉住那条守卫）。故本用例钉的是**跨模块的那条接口保证**：

    1. `_to_contract_fields` 是 R3 的落点，它**逐字**剔掉 `confidence is None` 的字段
       ——故 `_needs_manual_review` 拿到的载荷里**不可能**有 `None`（否则 `min()` 会
       `TypeError`，那是"通道契约被改"的响警报，MUST NOT 用"补 0"或"当成 LOW"掩盖）；
    2. 在它之后的那份载荷上（只剩带置信度的那条），`_suggestions_for` 给出的
       **只有 matcher 的原文**——一个"有字段就补一句重传提示"的实现会在这里红。
    """
    payload = [
        {"fieldName": "有效期至", "value": "2027-01-01", "confidence": None},
        {"fieldName": "名称", "value": "示例市示例商贸有限公司", "confidence": HIGH_CONFIDENCE},
    ]
    thresholds = confidence_thresholds(high=0.9, medium=0.7)

    kept = _to_contract_fields(
        [
            _OcrFieldLike(field["fieldName"], field["value"], field["confidence"])
            for field in payload
        ]
    )
    assert [field["fieldName"] for field in kept] == ["名称"], (
        f"R3 的落点没有剔掉 `confidence=None` 的字段：{kept!r}——"
        f"`provider/results.py` 逐字『补 0 是造假数据』，故它 MUST NOT 进结果集"
    )

    match = evaluate_match(kept, doc_type=DOC_TYPE, expiring_days=30, today=TODAY)
    assert (
        _needs_manual_review(kept, category_match=True, thresholds=thresholds) is False
    ), "剔除之后只剩高置信字段 ⇒ 不该转人工（否则本用例的第二段断言没有对象）"
    suggestions = _suggestions_for(kept, match=match, thresholds=thresholds)

    assert suggestions == list(match.suggestions), (
        f"**高置信且可比对**的那一档给出了额外建议：{suggestions!r} ≠ matcher 原文 "
        f"{list(match.suggestions)!r}——多出来的那句话会让每次正常识别都被要求重拍"
    )
    assert UNAVAILABLE_TEXT not in suggestions


class _OcrFieldLike:
    """`provider/results.py::OcrField` 的形状替身（**只服务本文件的跨模块判据**）。

    `service/` 层按契约 2 **不得 import `provider.results`**，而 `_to_contract_fields`
    吃的是"有 `fieldName` / `value` / `confidence` 三个属性的对象"（它逐字读这三个名字）。
    故这里给一个同形状的替身——**不是**第二份通道实现，只是把"R3 的落点读哪三个属性"
    这件事变成可执行的判据。
    """

    def __init__(self, field_name: str, value: str, confidence: float | None) -> None:
        self.fieldName = field_name
        self.value = value
        self.confidence = confidence


# ---------------------------------------------------------------------------
# ⑤ 判别力自证 B：`_needs_manual_review` 的阈值判定（低置信 ⇒ 转人工）
# ---------------------------------------------------------------------------
def _assert_threshold_verdicts(observed: tuple[bool, ...], expected: tuple[bool, ...]) -> None:
    """**判据本体（B）**：三格阈值切片的判决必须逐格等于期望。

    抽成函数是自证的前提：自证要把**变异体**那一轮的三格判决喂给**同一份**判据
    （`with pytest.raises(match="阈值判定与期望不符")`）。写成裸
    `assert _verdicts(mutant, …) == expected` 时，红因是 pytest 的重写断言消息
    （`assert (False, …) == (True, …)`），**读不出**"是哪条口径被破坏了"
    ——本轮实测踩过这一点，故把口径话放进判据本体。
    """
    assert observed == expected, (
        f"阈值判定与期望不符：三格依次是『低置信转人工』『中置信不转』『高置信不转』，"
        f"期望 {expected}，实际 {observed}"
    )


def test_manual_review_threshold_criterion_discriminates() -> None:
    """**判别力自证 B**：把真源码里"低置信 ⇒ 转人工"那一条打掉 ⇒ 判据必须红。

    ## 三格**都在 `category_match=True`** 上（这是本自证的关键）

    M1 的 `category_match` 恒 `False`（Q2-A），那一条**恒置位**、会把置信度那条完全
    遮住——Task 3 的判别力自证就是被这一点**真红过一次**（记录在
    `test_ocr_pipeline.py::test_needs_manual_review_judgment_has_discriminating_power`）。
    故三格都传 `category_match=True`，让"转不转人工"**只**由置信度决定。

    ## 期望值从**真 `Settings`** 现算（`settings` 的阈值只有在用例里被注入的参数）

    三格取：低置信 `0.5`、中档区间中点、高置信 `0.99`。中点那格是刻意的：
    只看 `HIGH` 的话，一个把 `MEDIUM` 也判成转人工的实现照样全绿。
    """
    from aicore.core.config import get_settings

    settings = get_settings()
    thresholds = confidence_thresholds(
        high=float(settings.confidence_high), medium=float(settings.confidence_medium)
    )
    expected = _expected_verdicts(thresholds)

    original = _verdicts(_needs_manual_review, thresholds)
    _assert_threshold_verdicts(original, expected)

    mutants = _mutant_namespace(
        [
            (
                _needs_manual_review,
                (
                    (
                        "return level is None or level is ConfidenceLevel.LOW",
                        "return False",
                    ),
                ),
            )
        ]
    )
    mutant = mutants[_needs_manual_review.__name__]
    assert mutant is not _needs_manual_review, "变异体与原函数是同一个对象：自证的前提不成立"
    degraded = _verdicts(mutant, thresholds)
    assert degraded != original, (
        f"变异没有生效（变异体三格仍是 {degraded}）：本自证的前提不成立"
    )
    assert degraded[0] is False, (
        f"变异体在低置信那格仍给出 {degraded[0]}：本自证的前提不成立"
        f"（它必须恰好在那一格上分道扬镳）"
    )
    # **同一份判据**喂给变异体：第一格必须判红，且红因就是那句可读的口径话。
    with pytest.raises(AssertionError, match="阈值判定与期望不符"):
        _assert_threshold_verdicts(degraded, expected)
