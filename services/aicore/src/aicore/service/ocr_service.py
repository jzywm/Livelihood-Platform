"""OCR 任务编排处理器（计划 5.3，第 5 组实现）。

**本模块是 `REGISTRY["OCR"].handler_ref` 指向的那个位置**（`service/task/registry.py`
的 `handler_ref="service.ocr_service"`）：受理侧只登记「处理器在哪」这个字符串，
把字符串解析成实例是**组合根**的事（`main.py`），注册表 MUST NOT 导入本模块。

## 逐字流程（工单 §Task 3 的九步，MUST NOT 增删语义）

| # | 动作 | 失败口径 |
|---|---|---|
| 1 | `ShardKey(account_id=task.account_id, created_at=task.created_at)` | —— |
| 2 | 按分片键读 `ai_task` 行（载荷 + **当次阈值快照**） | 行不在 ⇒ `3006`；残缺 ⇒ `1002` |
| 3 | `source.fetch(image_key=…)` 取原图 | 取不到 ⇒ `4003` |
| 4 | `desensitize` 经 `run_cpu_bound` + 注入池 | 失败**或超时** ⇒ `4003`（R2）；失败不调通道 |
| 5 | `provider.recognize(..., timeout_s=settings.ai_call_timeout_s)` | 通道异常**不 catch**，冒泡 |
| 6 | 通道字段 → 契约形状（无置信度的剔除） | 有字段但全无置信度 ⇒ `4003`（R3） |
| 7 | `evaluate_match(..., today=clock().date())` | 纯函数（`today` 必填，MUST NOT 读时钟） |
| 8 | 最弱字段按**当次快照**判级；或 `category_match` 为假 | 快照缺失 ⇒ 转人工 + WARNING |
| 9 | `OcrRepo.insert(...)` 落一行 `ocr_result_YYYYMM` | —— |

**任务级超时**（`timeout_s()`，执行器用它包住整条 `handle`）取 `Settings.ocr_task_timeout_s`
（裁定 **R26**）：它 MUST 容得下「通道最坏预算 + 脱敏上界」，否则任务级超时会先于通道超时
触发、把 `4003` 掩盖成 `5002`。该约束的判据从 `provider/guard.py` **现算**预算
（`tests/api/test_ocr_pipeline.py`），本模块 MUST NOT 抄一份预算数字。

## 三条裁定的落点（都在本文件里可查）

- **R3**：无置信度的字段**不进** `fields[]`（不是补 0）；**全部**字段都缺置信度
  ⇒ 通道结果不合契约 ⇒ `4003`；
- **R22**：抽取到**空**字段集 **≠ `4003`**。Mock 的 `empty` 故障返回空元组，
  语义是「通道正常返回、但图不可辨识」⇒ 落一行（`SUCCEEDED`）+ `needsManualReview=true`
  + `suggestions` 加「图像不可辨识，建议重新上传」（`spec.md` 的转人工提示重传那一档）。
  **空 = 识别不出（转人工）；有字段但全缺置信度 = 不合契约（4003）**，两者必须分开：
  前者的处置是"让用户重传"，后者是"修通道"；
- **R5**：分片月**只**从 `task.created_at` 来（`ShardKey` 现算），MUST NOT 读墙钟。

## 为什么 MUST NOT import `aicore.provider.errors`

`.importlinter` 契约 2 把 `aicore.provider` **整包**对 `service` 禁止（只放行
`provider.base`）。通道异常因此**不在这里拦**：它们是 `AiCoreError` 的子类
（自带 `4003`/`5002` 映射），冒泡到执行器即可，而 `service` 一行都不必知道供应商的
异常层级。本服务自己抛的 `4003` 一律用 `core/errors.ChannelFailureError`。

## 已知边界（如实登记，MUST NOT 被读成"已经验过"）

- 本模块的"脱敏"用的是 `service/desensitize.py` 的 **M1 进程内替身**（源 / 落点 /
  按声明遮盖的检测器），真实 OSS 与真实人脸检测在 M1 未接入（该模块 docstring 已登记）；
- **脱敏超时只取消"等待"，停不下已经在跑的那个线程**：`asyncio.wait_for` 超时后
  `run_cpu_bound` 那一侧被取消，但 `desensitize` 是**同步**函数、由线程池里的线程承载，
  Python 无法安全强杀线程 ⇒ 那个线程会**跑到结束**（它的产出一律被丢弃：本模块已经
  以 `4003` 失败了）。这不等于"计算被停止了"，也**不**产生无界堆积——CPU 池是有界的
  （`cpu_pool(max_workers=concurrency_limit)`），最坏情况是池里若干线程被卡住的脱敏占着，
  表现为并发额度下降而不是无界增长。同理，通道侧与任务级的超时都有这条边界
  （`core/task_runner.py` 的类 docstring §二之二已逐字登记）；
- **分级阈值取的是当次快照，不是当前配置**（裁定 **R25**，本轮修正）：
  `_load_payload` 用 `thresholds_snapshot_of(row.model_meta)` 读回受理时冻进
  `ai_task.model_meta.thresholds` 的那两个值（`spec.md:128`：血缘须含「当次置信度阈值快照」，
  目的是"同一任务在任何时候复算都得到同一结论"）。快照缺失/残缺时**显式转人工 + WARNING**，
  MUST NOT 静默回落当前配置（那会让留痕不可证伪）。
  **M1 的可观测性边界（如实登记）**：M1 拿不到申报类目 ⇒ `category_match` 恒 `False`
  ⇒ `needs_manual_review` 恒为真，故"换一套阈值会不会改变落库结论"在 M1 的端到端链路上
  **观察不到**。判据因此分两处落地：阈值→结论的因果在函数级（同一输入 + 两套快照 ⇒ 不同结论，
  带内存变异的判别力自证），"读的是行里的快照而不是当前 `Settings`"由
  `_load_payload` 的读回判据钉住（受理用阈值 A、处理器持阈值 B，断言交出的仍是 A）。
"""

from __future__ import annotations

import asyncio
import functools
import logging
from collections.abc import Mapping, Sequence
from concurrent.futures import Executor
from datetime import datetime
from typing import Any, Final, Protocol

from starlette.concurrency import run_in_threadpool

from aicore.api.deps import SessionFactory
from aicore.core.config import Settings
from aicore.core.errors import (
    PARAM_FORMAT_CODE,
    ChannelFailureError,
    NotFoundError,
    ParamError,
)
from aicore.core.task_runner import ClaimedTask, run_cpu_bound
from aicore.provider.base import OcrProvider
from aicore.repository.base import ShardKey
from aicore.repository.models import OcrResult
from aicore.repository.ocr_repo import OcrRepo
from aicore.repository.task_repo import TaskRepo
from aicore.service.desensitize import (
    ImageSink,
    ImageSource,
    RedactionDetector,
    desensitize,
)
from aicore.service.ocr_match import MatchOutcome, evaluate_match
from aicore.service.task.confidence import (
    THRESHOLD_HIGH_KEY,
    THRESHOLD_MEDIUM_KEY,
    ConfidenceLevel,
    classify_confidence,
    thresholds_snapshot_of,
)

__all__ = ["RETRY_SUGGESTION", "OcrTaskHandler"]

#: 业务日志器（与 `core/config.py` / `main.py` 同一写法：stdlib，被 root 上的 JSON 处理器收编）。
#: 本模块只记两类**必须可见**的事实：① 阈值快照缺失（R25：MUST NOT 静默回落当前配置）；
#: ② 脱敏等待超界（R2/R14：同码 `4003` 的成因要在日志层面可分辨）。两者都不含图像内容、
#: 不含 `image_key`（合规红线：对象键同样不进日志正文）。
_logger = logging.getLogger(__name__)

#: 载荷里的两个键（`api/ocr.py::_submit_in_session` 逐字写进去的那几键之一，
#: 键名与 `openapi.yaml` 的 `OcrRequest` 一致）。
_IMAGE_KEY_FIELD: Final = "imageKey"
_DOC_TYPE_FIELD: Final = "docType"

#: 脱敏等待超界的 `reason`（结构化字段；裁定 R14：同码 `4003` 的成因必须在日志层面可分辨）。
_DESENSITIZE_TIMEOUT_REASON: Final = "desensitize-timeout"

#: R22 的固定文案：抽取到**空**字段集时追加的建议（`spec.md`「图像不可辨识 ⇒ 转人工
#: 并提示重传」）。类目那条提示由 `evaluate_match` 恒追加，本模块 MUST NOT 重复加。
RETRY_SUGGESTION: Final = "图像不可辨识，建议重新上传"


class Clock(Protocol):
    """取「今天」的可注入时钟（`today` 是 `evaluate_match` 的必填参数）。

    为什么可注入而不是直接 `datetime.now(UTC)`：`evaluate_match` 是**纯函数**，
    它 MUST NOT 读时钟（`ocr_match.py` §五）——那条约束只有在调用方**把今天传进去**
    时才成立。传"现在"就等于把时钟读进纯函数的下游，`EXPIRING` / `EXPIRED` 的判定
    会随"哪天跑的"漂移，而这类不可复现正是本项目反复踩过的形态。
    """

    def __call__(self) -> datetime: ...


class OcrTaskHandler:
    """`OCR` 任务类型的处理器：脱敏前置 → 通道识别 → 有效期/类目比对 → 落结果。

    构造参数全部由**组合根**注入（`main.py`，唯一允许装配具体实现的位置）：
    通道来自 `select_providers(config).ocr`，池是执行器在用的那个 `cpu_pool`。

    `provider` 允许是 `None`（**本部署不提供该通道**，见 `selector.py` 的选择矩阵）；
    此时 `handle` 以 `4003` 显式失败，MUST NOT 静默跳过、MUST NOT 回落 mock。

    **本类没有任何"给测试看"的字段**（工单 §Step 3 逐字禁止"为测试给生产类加可替换
    引擎入口"）：测试侧的调用记录器在它**外面**（一个包住真通道的代理），
    故被测的始终是这一份 `handle()`。
    """

    def __init__(
        self,
        *,
        factory: SessionFactory,
        provider: OcrProvider | None,
        source: ImageSource,
        detector: RedactionDetector,
        sink: ImageSink,
        cpu_pool: Executor,
        settings: Settings,
        clock: Clock,
    ) -> None:
        self._factory = factory
        self._provider = provider
        self._source = source
        self._detector = detector
        self._sink = sink
        self._cpu_pool = cpu_pool
        self._settings = settings
        self._clock = clock
        self._ocr_repo = OcrRepo()
        self._task_repo = TaskRepo()

    def timeout_s(self) -> float:
        """本处理器声明的**任务级**超时（`TaskHandler` Protocol 的**方法**，不是属性）。

        取 `Settings.ocr_task_timeout_s`（裁定 **R26**）：它是**独立定档**的任务级超时，
        不再是从单次调用超时 `ai_call_timeout_s` 借来的值。为什么必须独立定档：

        - `handle` 要串行经过「脱敏（本地 CPU，上界 `desensitize_timeout_s`）」与
          「通道调用（含护栏重试，最坏预算 ≈ `(provider_max_retries + 1) × ai_call_timeout_s`
          + 指数退避合计）」两段；
        - 旧口径 `max(ai_call_timeout_s, desensitize_timeout_s) = 5.0s` **小于**通道最坏预算，
          于是任务级超时**先于**通道超时触发 ⇒ 运维只能看到 `5002`（任务超时），
          看不到通道自己的 `4003`——而 `tasks.md` 4.11「按 `error_code` 分别计数」的全部
          意义就是让二者可分辨。

        该值与预算的关系由判据**现算**（`tests/api/test_ocr_pipeline.py` 从
        `provider/guard.py` 读护栏参数），本方法 MUST NOT 抄一份预算数字。
        """
        return float(self._settings.ocr_task_timeout_s)

    async def handle(self, task: ClaimedTask) -> None:
        """执行一个 OCR 任务。成功即正常返回；失败一律抛 `AiCoreError`（带业务码）。

        ## 为什么两处数据库访问经 `run_in_threadpool`

        `design.md` L200-206 把「MySQL 访问」定在**线程池**（同步 SQLAlchemy），
        而「图像解码、脱敏、哈希」定在**另一个**池（`run_cpu_bound`）——两类必须分开。
        本方法是 `async` 而仓储调用是**同步**的：直接在事件循环里调它们，
        一次 `SELECT` 就会卡住同一实例上所有任务的受理与轮询
        （表现为"并发数不高但 P95 爆表"）。故两处库访问都经 `run_in_threadpool`
        （与 `api/ocr.py` 同一条口径）；脱敏那一段显式走注入的 `self._cpu_pool`。

        ## 副作用与顺序

        唯一的副作用是**写一行 `ocr_result_YYYYMM`**（分片月来自 `task.created_at`）。
        本方法 MUST NOT 写中间进度、MUST NOT 写 `MANUAL_REVIEW`——终态写回是执行器的
        职责（后者另有机械判据：`tests/structural/test_no_manual_review_writes.py`）。
        """
        shard = ShardKey(account_id=task.account_id, created_at=task.created_at)
        image_key, doc_type, thresholds = await run_in_threadpool(
            self._load_payload, task.task_id, shard
        )

        raw = self._source.fetch(image_key=image_key)
        desensitized_key = await self._desensitize(raw, task_id=task.task_id)

        provider = self._provider
        if provider is None:
            raise ChannelFailureError(
                f"本部署未启用 OCR 通道（provider={self._settings.provider!r} 的选择矩阵里"
                f" OCR 槽位为 None）：无法执行该任务"
            )

        # **通道异常不 catch**：`provider/errors.py` 的异常继承 `AiCoreError`，
        # 自带 `4003`/`5002` 映射，冒泡给执行器即可（契约 2 禁止 service 认识它们）。
        result = await provider.recognize(
            image_key=desensitized_key,
            doc_type=doc_type,
            timeout_s=float(self._settings.ai_call_timeout_s),
        )

        fields = _to_contract_fields(result.fields)
        if result.fields is None:
            # `provider/base.py::OcrProvider.recognize` 逐字：「识别证照，返回
            # `ProviderResult.fields`（`tuple[OcrField, ...]`）」，且该模块要求
            # 「失败 MUST 抛异常，**MUST NOT 返回空结果**」。故"成功但没给字段载荷"
            # 是本层不认识的一种返回：按不合契约拒绝，MUST NOT 私自把它降级成
            # "图不可辨识 ⇒ 转人工"（降级会让"通道没按契约实现"永远不可见，
            # 而那是要修通道、不是让用户重传）。
            #
            # 与下面的 R22 分支严格互斥：空元组是通道**明确说了**"什么都没识别出"
            # （转人工 + 提示重传），`None` 是通道**没说这句话**。
            raise ChannelFailureError(
                "OCR 通道未返回字段载荷（fields=None）：结果不合契约"
                "（base.py 要求成功时给 tuple[OcrField, ...]、失败时抛异常；"
                "本层 MUST NOT 把它当成『图不可辨识』降级成转人工）"
            )
        if result.fields and not fields:
            # R3 的另一半：**通道给了字段，但一条都没留下** ⇒ 全部缺置信度
            # ⇒ 通道结果不合契约 ⇒ 4003。
            #
            # **判据是"载荷非空"而不是"载荷不是 None"**（本轮修正，起因记在任务报告）：
            # `is not None` 会把**空元组**（R22 的"图不可辨识"）也吞进这一档，
            # 于是一条本该"落行 + 转人工"的路径变成 `4003`——两档的处置不同
            # （前者让用户重传，后者要修通道），混在一起就再也分不出来。
            raise ChannelFailureError(
                "OCR 通道返回的字段全部缺少置信度：结果不合契约"
                "（confidence 必须由通道给出，MUST NOT 由本层补 0——补 0 是造假数据）"
            )

        match = evaluate_match(
            fields,
            doc_type=doc_type,
            expiring_days=int(self._settings.cert_expiring_days),
            today=self._clock().date(),
        )
        if not fields:
            # R22：通道成功返回但**一个字段都没识别出** ⇒ 不是通道失败，
            # 而是"图不可辨识 ⇒ 转人工 + 提示重传"（`spec.md`）。
            # `suggestions` 在 matcher 的产出之后**追加**重传提示（顺序：先规则提示、
            # 后本次的空结果提示），并恒带 Q2-A 的类目降级说明。
            await self._store(
                task=task,
                shard=shard,
                fields_json=[],
                match=match,
                needs_manual_review=True,
                suggestions=[*match.suggestions, RETRY_SUGGESTION],
            )
            return

        await self._store(
            task=task,
            shard=shard,
            fields_json=fields,
            match=match,
            needs_manual_review=_needs_manual_review(
                fields, category_match=match.category_match, thresholds=thresholds
            ),
            suggestions=list(match.suggestions),
        )

    def _load_payload(
        self, task_id: str, shard: ShardKey
    ) -> tuple[str, str, dict[str, float] | None]:
        """读回该任务的载荷与**当次阈值快照**：`(imageKey, docType, thresholds)`。

        ## 为什么阈值快照也在这里读（裁定 R25）

        `spec.md:128` 要求血缘含「**当次**置信度阈值快照」，其目的逐字是
        「同一任务在任何时候复算都得到同一结论」。快照在受理时已经被冻进
        `ai_task.model_meta.thresholds`（`api/ocr.py` 用 `confidence_thresholds` 写入），
        读法也是现成的（`confidence.thresholds_snapshot_of`）——**缺的正是执行期读回它**。
        本方法手里就有那一行，故顺手把快照带出去，交给 `_needs_manual_review` 判级；
        MUST NOT 改读当前 `Settings`（那会让运营改阈值**追溯性地**改变历史结论的含义）。

        取不到（`model_meta` 为空 / 没有 `thresholds` 键）时返回 `None`——**如实交给**
        调用方按 `er.md:40` 转人工兜底，MUST NOT 在这里回落到当前配置。

        ## 两种失败必须分开（处置动作不同）

        - **行不在**（`get_by_id` 返回 `None`）⇒ `NotFoundError`（`3006`）：
          受理与执行用的是**同一个**分片键，查不到说明这一行不存在（被删 / 月份错）；
          这是"对象不存在"，不是"参数写错"；
        - **行在、载荷残缺** ⇒ `ParamError(1002)`（工单 §Step 2 的裁定）：
          载荷是**本服务受理侧自己写的**（`api/ocr.py` 逐字写那三个键），
          它的残缺是**内部缺陷**，MUST NOT 静默跳过——静默跳过会让"写载荷那一侧
          改了键名"这件事永远以"任务莫名失败"的形态出现，根因没人看得见。

        `scene` **刻意不读**：M1 的比对不用它（`ocr_match.py` §三：没有申报类目就没法
        比对），读了不用会让人以为它在参与判定。它留在载荷里是**受理契约**的一部分。
        """
        with self._factory.primary_read_session() as session:
            row = self._task_repo.get_by_id(session, task_id, shard=shard)
            if row is None:
                raise NotFoundError(
                    f"任务 {task_id} 在分片 {shard.month} 里查不到：受理落库与执行读取"
                    f"用的是同一个分片键，查不到说明这一行不存在（被删 / 落到了别的月表）"
                )
            payload = row.input_json
            thresholds = thresholds_snapshot_of(row.model_meta)

        if not isinstance(payload, Mapping):
            raise ParamError(
                f"任务 {task_id} 的载荷不是对象（{type(payload).__name__}）："
                f"受理侧写入的 input_json 必须是 JSON 对象",
                code=PARAM_FORMAT_CODE,
            )
        image_key = payload.get(_IMAGE_KEY_FIELD)
        doc_type = payload.get(_DOC_TYPE_FIELD)
        if not isinstance(image_key, str) or not image_key:
            raise ParamError(
                f"任务 {task_id} 的载荷缺少 {_IMAGE_KEY_FIELD}：受理与执行的契约不一致"
                f"（载荷由本服务受理侧写入，缺键是内部缺陷，MUST NOT 静默跳过）",
                code=PARAM_FORMAT_CODE,
            )
        if not isinstance(doc_type, str) or not doc_type:
            raise ParamError(
                f"任务 {task_id} 的载荷缺少 {_DOC_TYPE_FIELD}：受理与执行的契约不一致"
                f"（载荷由本服务受理侧写入，缺键是内部缺陷，MUST NOT 静默跳过）",
                code=PARAM_FORMAT_CODE,
            )
        return image_key, doc_type, thresholds

    async def _desensitize(self, raw: bytes, *, task_id: str) -> str:
        """脱敏前置：**CPU 活经注入的池**，失败/超时一律 `4003`（R2）。

        `run_cpu_bound` 只收**零参可调用**（`core/task_runner.py:1360` 的签名），
        故参数由 `functools.partial` 绑定——写成位置实参会直接 `TypeError`。

        ## 等待上界（本轮修正：F5）

        这一 await 由 `asyncio.wait_for` 按 `Settings.desensitize_timeout_s` 收口；
        超界即抛 `ChannelFailureError(reason="desensitize-timeout")`（`4003`，裁定 R2 的
        后半句逐字要求「失败**/超时** ⇒ `4003`」）。此前这里没有任何超时入口，
        只有任务级的 `timeout_s()`——那意味着脱敏卡死只能得到 `5002`（任务超时），
        而 `4003` 与 `5002` 的运维处置不同（前者"这次识别没成"，后者"依赖超时/挂了"），
        必须可分辨。

        **不 catch `desensitize` 自己的失败**：它已经是带正确码与 reason 的
        `ChannelFailureError`（fail-closed，语义见该模块 docstring），再包一层只会把
        reason 洗掉、让日志侧失去可分辨性（裁定 R14）。这里只接住**等待超界**。

        ## 诚实边界（MUST NOT 被读成"超时后计算已停止"）

        `asyncio.wait_for` 取消的是**被等待的那个协程**（`run_cpu_bound`），而真正的
        `desensitize` 跑在线程池的线程上——**Python 无法安全强杀线程**，那个线程会继续
        跑到结束，只是它的产出被丢弃（本方法已经以 `4003` 失败）。故：
        超时**不**意味着"CPU 活已经停下"，它意味着"我们不再等它、并且已经拒绝外发"。
        为什么这不产生无界堆积：CPU 池是有界的（`cpu_pool(max_workers=concurrency_limit)`），
        最坏情况是并发额度被卡住的脱敏暂时占着。这条边界与通道侧、任务级超时同源
        （`core/task_runner.py` 的类 docstring §二之二已逐字登记）。
        """
        bound_s = float(self._settings.desensitize_timeout_s)
        try:
            outcome = await asyncio.wait_for(
                run_cpu_bound(
                    functools.partial(
                        desensitize,
                        raw,
                        task_id=task_id,
                        detector=self._detector,
                        sink=self._sink,
                    ),
                    executor=self._cpu_pool,
                ),
                timeout=bound_s,
            )
        except TimeoutError as exc:
            # `reason` 既进结构化字段、也进消息（同 `desensitize._fail` 的取舍）：
            # 万一某个部署的采集只按文本匹配，成因同样读得出来。图像内容与 `image_key`
            # 一律不进日志（合规红线）。
            _logger.error(
                "图像脱敏前置阶段超时（等待上界 %.3fs），拒绝外发（reason=%s）",
                bound_s,
                _DESENSITIZE_TIMEOUT_REASON,
                extra={"reason": _DESENSITIZE_TIMEOUT_REASON},
            )
            raise ChannelFailureError(reason=_DESENSITIZE_TIMEOUT_REASON) from exc
        return outcome.image_key

    async def _store(
        self,
        *,
        task: ClaimedTask,
        shard: ShardKey,
        fields_json: list[dict[str, Any]],
        match: MatchOutcome,
        needs_manual_review: bool,
        suggestions: list[str],
    ) -> None:
        """落一行 `ocr_result_YYYYMM`（写路径经线程池，理由见 `handle` 的 docstring）。

        `validity` / `summary` / `category_match` 从 `match`（`MatchOutcome`）**逐字映射**，
        不在本层重新判定：判定只有一个出处（`service/ocr_match.py` 的规则表），
        在这里再算一次等于造出第二份会漂移的口径。
        """
        entity = OcrResult(
            task_id=task.task_id,
            fields_json=fields_json,
            validity=match.validity,
            category_match=match.category_match,
            summary=match.summary,
            suggestions_json=suggestions,
            needs_manual_review=needs_manual_review,
        )
        await run_in_threadpool(self._insert_result, entity, shard)

    def _insert_result(self, entity: OcrResult, shard: ShardKey) -> None:
        """把结果实体写进 `ocr_result_<月>`（**同步**函数，由调用方交给线程池）。"""
        with self._factory.write_session() as session:
            self._ocr_repo.insert(session, entity, shard=shard)


def _to_contract_fields(
    fields: Sequence[Any] | None,
) -> list[dict[str, Any]]:
    """通道字段 → **契约形状**（`fieldName` / `value` / `confidence`），按 R3 剔空置信度。

    - **R3**：`confidence is None` 的字段**不进**结果。MUST NOT 补 0——
      `provider/results.py` 逐字"补 0 是造假数据"：它会让下游把"通道没给"读成
      "极低置信度"，进而误触人工复核并污染按置信度排序的统计；
    - "有字段但**全部**被剔除"与"本来就没有字段"是**两件事**，由调用方用
      `result.fields` 是否**非空**区分（本函数只回列表；调用方手里就有那份原始序列，
      再让它多返回一个布尔只会多一个会漂移的副本）。**判据 MUST 是"非空"**：
      写成"不是 None"会把空元组（R22 的转人工那一档）吞进"不合契约"里，
      两档的处置就再也分不出来（R22：转人工 + 提示重传；R3：修通道）。

    **键名逐字用 camelCase**（`fieldName` 而非 `field_name`）：它是跨服务契约
    （`openapi.yaml` 的 `OcrField`），落库后前端直接消费；改名的代价是端上读不到字段。
    """
    if fields is None:
        return []
    return [
        {
            "fieldName": item.fieldName,
            "value": item.value,
            "confidence": float(item.confidence),
        }
        for item in fields
        if item.confidence is not None
    ]


def _snapshot_thresholds(
    thresholds: Mapping[str, float] | None,
) -> tuple[float, float] | None:
    """从**当次阈值快照**里取 `(high, medium)`；缺失 / 残缺一律返回 `None`。

    **返回 `None` 而不是回落到当前 `Settings`**（裁定 R25，这是本函数存在的全部理由）：
    快照缺失时若悄悄读当前配置，「根据什么阈值作出的判定」这条留痕就变成**不可证伪**的
    ——一个没有快照的历史任务会用今天的阈值被解释，而现场看不到任何异常。
    故把"没有当次快照"如实交给调用方，由它显式转人工 + WARNING。

    这与 `confidence.thresholds_snapshot_of`（缺失返回 `None`、不回落）以及
    `provider/results.py` 对 `confidence=None` 的口径同构：**"没有这个值"与
    "这个值是某个默认值"是两件事**，不许互相顶替。
    """
    if not isinstance(thresholds, Mapping):
        return None
    try:
        return (
            float(thresholds[THRESHOLD_HIGH_KEY]),
            float(thresholds[THRESHOLD_MEDIUM_KEY]),
        )
    except (KeyError, TypeError, ValueError):
        return None


def _needs_manual_review(
    fields: list[dict[str, Any]],
    *,
    category_match: bool,
    thresholds: Mapping[str, float] | None,
) -> bool:
    """是否需要转人工核验兜底（`er.md:481` 的队列）——`ocr_result.needs_manual_review`。

    三条判据（都与 `er.md:40`「置信度不足 → 转人工核验兜底」同向）：

    1. **最弱的那条字段**判级为 `None` / `LOW` ⇒ 转人工。取 `min` 而不是通道级
       置信度：一个证照的结论由**最弱的那条字段**支撑，均值会把一条 0.2 的
       关键字段（例如有效期）藏在四条 0.99 后面；
    2. **`category_match is False` ⇒ 转人工**（裁定 Q2-A / R23-2）：M1 拿不到申报类目，
       `evaluate_match` 因此恒返回 `False`，也就是**恒转人工**——这正是"诚实降级"的
       可观测后果，MUST NOT 被读成"比对失败"。类目提示由 matcher 恒追加，
       本模块**不重复加**；
    3. **当次阈值快照缺失 / 残缺 ⇒ 转人工**（裁定 R25）：没有快照就无法复算当次分级，
       按 `er.md:40` 兜底走人工，并记一条 WARNING。MUST NOT 静默回落当前配置
       （那会让留痕不可证伪，见 `_snapshot_thresholds`）。

    判级用的是**当次快照**（`thresholds`，来自受理时冻进 `ai_task.model_meta.thresholds`
    的那两个值），不是当前 `Settings`——`spec.md:128` 的目的逐字是"同一任务在任何时候
    复算都得到同一结论"，读当前配置会让运营改阈值**追溯性地**改变历史结论的含义。

    `classify_confidence` 是三分规则的**唯一**实现处（`service/task/confidence.py`）：
    本函数只做"要不要转人工"这一层语义，MUST NOT 另写一套阈值比较。
    """
    if not category_match:
        return True
    resolved = _snapshot_thresholds(thresholds)
    if resolved is None:
        _logger.warning(
            "任务的置信度阈值快照缺失（ai_task.model_meta.thresholds）：无法复算当次分级，"
            "按 er.md:40 转人工兜底。MUST NOT 静默回落当前配置——那会让判定依据不可追溯"
        )
        return True
    high, medium = resolved
    weakest = min(float(field["confidence"]) for field in fields)
    level: ConfidenceLevel | None = classify_confidence(
        weakest,
        high=high,
        medium=medium,
    )
    return level is None or level is ConfidenceLevel.LOW
