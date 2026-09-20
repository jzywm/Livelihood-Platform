"""OCR 任务编排处理器（计划 5.3，第 5 组实现）。

**本模块是 `REGISTRY["OCR"].handler_ref` 指向的那个位置**（`service/task/registry.py`
的 `handler_ref="service.ocr_service"`）：受理侧只登记「处理器在哪」这个字符串，
把字符串解析成实例是**组合根**的事（`main.py`），注册表 MUST NOT 导入本模块。

## 逐字流程（工单 §Task 3 的九步，MUST NOT 增删语义）

| # | 动作 | 失败口径 |
|---|---|---|
| 1 | `ShardKey(account_id=task.account_id, created_at=task.created_at)` | —— |
| 2 | 按分片键读 `ai_task` 行，取载荷 `{imageKey, docType}` | 行不在 ⇒ `3006`；残缺 ⇒ `1002` |
| 3 | `source.fetch(image_key=…)` 取原图 | 取不到 ⇒ `4003` |
| 4 | `desensitize` 经 `run_cpu_bound(..., executor=cpu_pool)` | `4003`（R2）；**失败时不调通道** |
| 5 | `provider.recognize(..., timeout_s=settings.ai_call_timeout_s)` | 通道异常**不 catch**，冒泡 |
| 6 | 通道字段 → 契约形状（无置信度的剔除） | 有字段但全无置信度 ⇒ `4003`（R3） |
| 7 | `evaluate_match(..., today=clock().date())` | 纯函数（`today` 必填，MUST NOT 读时钟） |
| 8 | `needs_manual_review` = 最弱字段判级为 `None`/`LOW`，或 `category_match is False` | —— |
| 9 | `OcrRepo.insert(...)` 落一行 `ocr_result_YYYYMM` | —— |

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
- **分级阈值取自当前 `Settings`**（`confidence_high` / `confidence_medium`），
  不是受理时冻进 `ai_task.model_meta.thresholds` 的**当次快照**。理由是 M1 的分级
  只影响 `needs_manual_review` 这一个布尔：`HIGH`/`MEDIUM` 之间怎么切都不改变它，
  故快照与当前配置的差异在 M1 **不可观测**。Task 7「分级随输出返回」要落库**档位**时，
  必须改用 `thresholds_snapshot_of(row.model_meta)` 读回当次快照（`spec.md:128`），
  否则历史任务的分级会随运营改配置漂移——该偏离已在任务报告里登记。
"""

from __future__ import annotations

import functools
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
from aicore.service.task.confidence import ConfidenceLevel, classify_confidence

__all__ = ["RETRY_SUGGESTION", "OcrTaskHandler"]

#: 载荷里的两个键（`api/ocr.py::_submit_in_session` 逐字写进去的那几键之一，
#: 键名与 `openapi.yaml` 的 `OcrRequest` 一致）。
_IMAGE_KEY_FIELD: Final = "imageKey"
_DOC_TYPE_FIELD: Final = "docType"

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

        取两个上界里**较大**的那个而不是相加：两段等待是**串行**的，单段各有配置上界，
        故最坏情况由较长的那一段决定；相加等于把"两段都恰好耗尽"当常态，
        会让任务级超时比真实护栏之和还宽，最外层那道护栏就形同虚设。

        两个值都来自 `Settings`（MUST NOT 在本层写死数字）。
        """
        return max(
            float(self._settings.ai_call_timeout_s),
            float(self._settings.desensitize_timeout_s),
        )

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
        image_key, doc_type = await run_in_threadpool(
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
                fields, category_match=match.category_match, settings=self._settings
            ),
            suggestions=list(match.suggestions),
        )

    def _load_payload(self, task_id: str, shard: ShardKey) -> tuple[str, str]:
        """读回该任务的载荷，取出 `(imageKey, docType)`；缺任一项即显式失败。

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
        return image_key, doc_type

    async def _desensitize(self, raw: bytes, *, task_id: str) -> str:
        """脱敏前置：**CPU 活经注入的池**，失败/超时一律 `4003`（R2）。

        `run_cpu_bound` 只收**零参可调用**（`core/task_runner.py:1360` 的签名），
        故参数由 `functools.partial` 绑定——写成位置实参会直接 `TypeError`。

        返回**脱敏后对象的键**，它是交给通道的那一个（原图键 MUST NOT 外发）。
        本方法**不 catch 任何异常**：`desensitize` 的失败已经是带正确码与 reason 的
        `ChannelFailureError`（fail-closed，语义见该模块 docstring），
        在这里再包一层只会把 reason 洗掉、让日志侧失去可分辨性（裁定 R14）。
        """
        outcome = await run_cpu_bound(
            functools.partial(
                desensitize,
                raw,
                task_id=task_id,
                detector=self._detector,
                sink=self._sink,
            ),
            executor=self._cpu_pool,
        )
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


def _needs_manual_review(
    fields: list[dict[str, Any]],
    *,
    category_match: bool,
    settings: Settings,
) -> bool:
    """是否需要转人工核验兜底（`er.md:481` 的队列）——`ocr_result.needs_manual_review`。

    两条判据（都与 `er.md:40`「置信度不足 → 转人工核验兜底」同向）：

    1. **最弱的那条字段**判级为 `None` / `LOW` ⇒ 转人工。取 `min` 而不是通道级
       置信度：一个证照的结论由**最弱的那条字段**支撑，均值会把一条 0.2 的
       关键字段（例如有效期）藏在四条 0.99 后面；
    2. **`category_match is False` ⇒ 转人工**（裁定 Q2-A / R23-2）：M1 拿不到申报类目，
       `evaluate_match` 因此恒返回 `False`，也就是**恒转人工**——这正是"诚实降级"的
       可观测后果，MUST NOT 被读成"比对失败"。类目提示由 matcher 恒追加，
       本模块**不重复加**。

    `classify_confidence` 是三分规则的**唯一**实现处（`service/task/confidence.py`）：
    本函数只做"要不要转人工"这一层语义，MUST NOT 另写一套阈值比较。

    已知偏离：阈值取**当前配置**而非当次快照，理由与代价见模块 docstring 的
    「已知边界」第二条（M1 不可观测；Task 7 落库档位时必须改成读快照）。
    """
    if not category_match:
        return True
    weakest = min(float(field["confidence"]) for field in fields)
    level: ConfidenceLevel | None = classify_confidence(
        weakest,
        high=float(settings.confidence_high),
        medium=float(settings.confidence_medium),
    )
    return level is None or level is ConfidenceLevel.LOW
