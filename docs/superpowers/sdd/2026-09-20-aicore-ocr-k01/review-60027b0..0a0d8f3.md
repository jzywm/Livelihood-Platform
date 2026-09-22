# Review package 60027b0..0a0d8f3

## Commits

0a0d8f3 fix(aicore): OCR 修复轮 1 收口四条判据并落地 R25~R27（脱敏超时⇒4003、任务级超时独立定档）

## Stat

 services/aicore/.env.example                       |   7 +
 services/aicore/src/aicore/core/config.py          |  17 +
 services/aicore/src/aicore/main.py                 |  24 +-
 services/aicore/src/aicore/service/ocr_service.py  | 214 +++--
 .../aicore/src/aicore/service/task/registry.py     |  69 +-
 services/aicore/tests/api/test_ocr_pipeline.py     | 880 ++++++++++++++++++++-
 services/aicore/tests/conftest.py                  |   9 +-
 .../aicore/tests/integration/test_main_assembly.py | 127 +++
 services/aicore/tests/unit/test_config.py          |  41 +
 services/aicore/tests/unit/test_task_registry.py   |  72 +-
 10 files changed, 1339 insertions(+), 121 deletions(-)

## Diff

```diff
diff --git a/services/aicore/.env.example b/services/aicore/.env.example
index 1823894..d6fe5e2 100644
--- a/services/aicore/.env.example
+++ b/services/aicore/.env.example
@@ -42,20 +42,27 @@ AICORE_DEEPSEEK_API_KEY=your_deepseek_api_key
 AICORE_AI_CALL_TIMEOUT_S=5.0
 AICORE_PROVIDER_MAX_RETRIES=5
 AICORE_CIRCUIT_ERROR_RATIO=0.5
 AICORE_CIRCUIT_COOLDOWN_S=10.0

 # 图像脱敏前置阶段（计划 5.1，Task 2）的等待上界：**文档未规定数字**，故为可标定项
 # （与上面四项同档：有默认值、可覆盖）。脱敏是本地 CPU 活，量级与 AI 超时同档但更短。
 # 它由调用方（处理器）传给 run_cpu_bound 作等待上界；本阶段自身不判超时（裁定 R2）。
 AICORE_DESENSITIZE_TIMEOUT_S=3.0

+# OCR 任务的**任务级**超时（裁定 R26，修复轮 1）：它 MUST 严格大于「通道最坏预算
+# （provider/guard.py：重试上限 + 1 次尝试 × AI 超时 + 指数退避合计，默认 ≈ 61s）
+# + 脱敏等待上界」，否则任务级超时会先于通道超时触发，把 4003 掩盖成 5002
+# （tasks.md 4.11 要求二者可分辨）。此前的 5.0s 是从 AI 调用超时借来的，已收口。
+# 该约束由 tests/api/test_ocr_pipeline.py 从 provider/guard.py 现算后断言。
+AICORE_OCR_TASK_TIMEOUT_S=90.0
+
 # 服务端间内部凭据（请求头 X-Internal-Token，不允许为空）
 AICORE_INTERNAL_TOKEN=your_internal_token

 # 配额与预算护栏（**必填**：缺失即拒绝启动，刻意不给默认值）
 AICORE_DAILY_QUOTA_PER_ACCOUNT=1000
 AICORE_DAILY_BUDGET_TOTAL=100000
 # 预算阈值（占总额比例：0 < alert < 1，0 < degrade ≤ 1 且 degrade ≥ alert）
 AICORE_BUDGET_ALERT_RATIO=0.8
 AICORE_BUDGET_DEGRADE_RATIO=1.0

diff --git a/services/aicore/src/aicore/core/config.py b/services/aicore/src/aicore/core/config.py
index 4709cfc..6d67982 100644
--- a/services/aicore/src/aicore/core/config.py
+++ b/services/aicore/src/aicore/core/config.py
@@ -402,20 +402,37 @@ class Settings(BaseSettings):
     **文档未规定数字** ⇒ 登记为**可标定项**（与上面四项护栏同档：有默认值、可覆盖）。
     取值依据：脱敏是**本地 CPU 活**（解码 + 遮盖 + 重绘），量级与 `ai_call_timeout_s`（5.0）
     同档但更短——它不含任何网络往返，只是本地像素操作。

     **本字段不是"本阶段自己判超时"**：`service/desensitize.py::desensitize` 是纯同步函数，
     超时由调用方（Task 3 的处理器）把它交给 `run_cpu_bound` 时作为等待上界使用；
     裁定 R2：超时与失败的终码同为 `4003`（与 4.3 的「通道超时 = `5002`」不冲突——
     那条管通道调用，本阶段是本地前置，超时瞬间没有依赖调用发生）。
     """

+    ocr_task_timeout_s: float = Field(default=90.0, gt=0)
+    """OCR 任务的**任务级**超时（秒）——`OcrTaskHandler.timeout_s()` 的唯一取值来源。
+
+    出处：控制者裁定 **R26**（Task 3 修复轮）。此前任务级超时是从**单次调用**超时
+    `ai_call_timeout_s` 借来的 `max(5.0, 3.0) = 5.0s`（`service/task/registry.py` 的
+    「超时口径」一节逐字登记过这笔借用），而通道的**最坏预算**（`provider/guard.py`：
+    `provider_max_retries + 1` 次尝试 × 单次上界 + 指数退避合计）默认已 ≈ 61s ⇒
+    任务级超时**先于**通道超时触发，把可分辨的「通道失败（`4003`）」变成「任务超时
+    （`5002`）」；`tasks.md` 4.11「按 `error_code` 分别计数」的全部意义就在二者的可分辨性上。
+
+    取值口径：MUST 严格大于「通道最坏预算 + `desensitize_timeout_s`」。该约束由
+    `tests/api/test_ocr_pipeline.py` 的判据**从 `provider/guard.py` 现算**并断言
+    （MUST NOT 在本文件里再抄一份预算数字——同一个数字两处出处必然漂移）。
+    默认值 90.0 的依据见 R26：≥ 61s（通道最坏）+ 3s（脱敏上界）+ 余量。
+    与其余护栏同档：**有默认值、可覆盖、可标定**（★）。
+    """
+
     # ---- 内部凭据与配额 / 预算护栏（阈值类必填）----
     internal_token: str = Field(min_length=1)
     daily_quota_per_account: int = Field(ge=1)
     daily_budget_total: int = Field(ge=1)
     budget_alert_ratio: float = Field(default=0.8, gt=0, lt=1)
     budget_degrade_ratio: float = Field(default=1.0, gt=0, le=1)
     concurrency_limit: int = Field(default=4, ge=1)
     lease_ms: int = Field(default=30000, ge=1)
     max_retries: int = Field(default=3, ge=0)

diff --git a/services/aicore/src/aicore/main.py b/services/aicore/src/aicore/main.py
index 09a6a2b..59379a2 100644
--- a/services/aicore/src/aicore/main.py
+++ b/services/aicore/src/aicore/main.py
@@ -166,20 +166,31 @@ async def lifespan(app: FastAPI) -> AsyncIterator[None]:
         # ------------------------------------------------------------------
         providers = select_providers(settings)
         cpu_executor = cpu_pool(settings.concurrency_limit)
         # M1 的脱敏三件套（源 / 落点 / 按声明遮盖的检测器）都是**进程内替身**：
         # 真实 OSS 取图与真实人脸 / 车牌检测在 M1 未接入（`service/desensitize.py` 的
         # 模块 docstring 逐条登记了这三处缺口）。**如实登记的后果**：进程内源是空的，
         # 故 `provider=mock` 的部署里真实提交的任务会在"取原图"那一步以 `4003` 失败
         # （`reason=image-source-missing`），直到 OSS 取图接入。
         # 这不影响端到端判据：处理器用例自己登记图像（测试侧持有同一个源实例）。
         source = InMemoryImageSource()
+        # **这条 WARNING 是裁定 R27 的可观测性要求，MUST NOT 删**（工单/台账逐字：
+        # 「静默不可接受」）：空源不是偶发故障，而是**100% 的确定性失败**——运维若只看到
+        # 下面那条"已装配"的 INFO，会以为 OCR 链路可用，实际每一次真实提交都在取图处
+        # `4003`。同一条纪律在 `core/config.py` 对「env=test + mock 通道」这种部署形态
+        # 事实上就是打 WARNING（先例）。判据：`tests/integration/test_main_assembly.py`
+        # 用 `caplog` 断言它存在，并用内存变异（删掉这一条）证明判据会红。
+        _logger.warning(
+            "图像源是**进程内替身**（InMemoryImageSource，注册表为空）：真实对象存储未接入，"
+            "故此刻 OCR 链路必然在取图处失败（4003、reason=image-source-missing）——"
+            "真实提交一张图在本部署跑不通，直到 OSS 取图接入（台账 F4 / 裁定 R27）"
+        )
         sink = InProcessImageSink()
         ocr_handler = OcrTaskHandler(
             factory=engine_factory,
             provider=providers.ocr,
             source=source,
             detector=DeclaredRegionDetector(),
             sink=sink,
             cpu_pool=cpu_executor,
             settings=settings,
             clock=lambda: datetime.now(UTC),
@@ -209,33 +220,38 @@ async def lifespan(app: FastAPI) -> AsyncIterator[None]:
         )
         # 执行器协程与停止事件都挂在 `app.state` 上：关停时要能 set 并 await 它。
         runner_stop = asyncio.Event()
         runner_task = asyncio.create_task(runner.run_forever(stop=runner_stop))
         # **执行器异常死亡必须有日志（A2）**：`create_task` 的异常只在有人 retrieve 它时才出现，
         # 而 `run_forever` 正常情况下要到关停才被 await——于是"执行器死了"这件事在进程存活期间
         # **一行日志都没有**（`/health` 也不查依赖）。加一个 done-callback，把死亡
         # **当场**记成 ERROR。与 `TaskRunner._track._settle` 同一取向。
         runner_task.add_done_callback(_log_runner_death)
         app.state.task_runner = runner
-        # Task 5.3：如实记一条"已注册处理器数量"。它不再是装饰性日志——
-        # `provider=deepseek` / `cloud_vision` 的部署里 OCR 槽位是 `None`
+        # Task 5.3：如实记一条"已注册处理器数量 + 图像源形态 + 通道形态"。
+        # 它不再是装饰性日志——`provider=deepseek` / `cloud_vision` 的部署里 OCR 槽位是 `None`
         # （`select_providers` 的选择矩阵），此时领到的 OCR 任务会以 `4003` 显式失败。
-        # 把通道形态与处理器数量一起记下来，运维才能从一行日志判断"这个部署能处理什么"。
+        #
+        # **R27（修复轮 1）：这条 INFO 之前会误导**。它只打"ocr 通道=已装配"，
+        # 而本部署的图像源是**进程内替身（空注册表）**⇒ 通道装配成功**不等于**链路可用：
+        # 真实提交必然在取图处 `4003`。故这里必须把"图像源"这一项一并打出来，
+        # 与上面那条 WARNING 一起构成可读的部署形态（MUST NOT 只说通道）。
         _logger.info(
             "任务执行器已启动，已注册处理器 %d 个（并发上限 %d、租约 %dms、任务级重试上限 %d、"
-            "provider=%s、ocr 通道=%s）",
+            "provider=%s、ocr 通道=%s、图像源=%s）",
             len(runner.registered_handlers),
             settings.concurrency_limit,
             settings.lease_ms,
             settings.max_retries,
             settings.provider,
             "已装配" if providers.ocr is not None else "未提供（该部署下 OCR 任务将以 4003 失败）",
+            "InMemoryImageSource（进程内替身、注册表为空：真实提交会在取图处 4003）",
         )
     yield
     # ------------------------------------------------------------------
     # 关闭（**顺序是硬要求**：工单 §2.7）——先 set stop、await 执行器退出，**再**关 Redis。
     # 反过来的话，在跑任务的续期会失败——那会被执行器判成「租约已失去」而**主动放弃**
     # （`design.md:208` 的语义），表现为一串"无故放弃"的告警，而真正的原因是我们先拔了 Redis。
     #
     # **每一步都必须执行到（A2）**：第一版是裸 `await runner_task`，一旦执行器已经异常死亡，
     # 那句会把死亡原因抛出去，于是 `runner.stop()` / `locks.close()` / `dispose()` /
     # `flush_logging()` **全部被跳过**（实测：关停块里执行到的清理步骤 = []）。
diff --git a/services/aicore/src/aicore/service/ocr_service.py b/services/aicore/src/aicore/service/ocr_service.py
index b070a53..d545823 100644
--- a/services/aicore/src/aicore/service/ocr_service.py
+++ b/services/aicore/src/aicore/service/ocr_service.py
@@ -2,29 +2,34 @@

 **本模块是 `REGISTRY["OCR"].handler_ref` 指向的那个位置**（`service/task/registry.py`
 的 `handler_ref="service.ocr_service"`）：受理侧只登记「处理器在哪」这个字符串，
 把字符串解析成实例是**组合根**的事（`main.py`），注册表 MUST NOT 导入本模块。

 ## 逐字流程（工单 §Task 3 的九步，MUST NOT 增删语义）

 | # | 动作 | 失败口径 |
 |---|---|---|
 | 1 | `ShardKey(account_id=task.account_id, created_at=task.created_at)` | —— |
-| 2 | 按分片键读 `ai_task` 行，取载荷 `{imageKey, docType}` | 行不在 ⇒ `3006`；残缺 ⇒ `1002` |
+| 2 | 按分片键读 `ai_task` 行（载荷 + **当次阈值快照**） | 行不在 ⇒ `3006`；残缺 ⇒ `1002` |
 | 3 | `source.fetch(image_key=…)` 取原图 | 取不到 ⇒ `4003` |
-| 4 | `desensitize` 经 `run_cpu_bound(..., executor=cpu_pool)` | `4003`（R2）；**失败时不调通道** |
+| 4 | `desensitize` 经 `run_cpu_bound` + 注入池 | 失败**或超时** ⇒ `4003`（R2）；失败不调通道 |
 | 5 | `provider.recognize(..., timeout_s=settings.ai_call_timeout_s)` | 通道异常**不 catch**，冒泡 |
 | 6 | 通道字段 → 契约形状（无置信度的剔除） | 有字段但全无置信度 ⇒ `4003`（R3） |
 | 7 | `evaluate_match(..., today=clock().date())` | 纯函数（`today` 必填，MUST NOT 读时钟） |
-| 8 | `needs_manual_review` = 最弱字段判级为 `None`/`LOW`，或 `category_match is False` | —— |
+| 8 | 最弱字段按**当次快照**判级；或 `category_match` 为假 | 快照缺失 ⇒ 转人工 + WARNING |
 | 9 | `OcrRepo.insert(...)` 落一行 `ocr_result_YYYYMM` | —— |

+**任务级超时**（`timeout_s()`，执行器用它包住整条 `handle`）取 `Settings.ocr_task_timeout_s`
+（裁定 **R26**）：它 MUST 容得下「通道最坏预算 + 脱敏上界」，否则任务级超时会先于通道超时
+触发、把 `4003` 掩盖成 `5002`。该约束的判据从 `provider/guard.py` **现算**预算
+（`tests/api/test_ocr_pipeline.py`），本模块 MUST NOT 抄一份预算数字。
+
 ## 三条裁定的落点（都在本文件里可查）

 - **R3**：无置信度的字段**不进** `fields[]`（不是补 0）；**全部**字段都缺置信度
   ⇒ 通道结果不合契约 ⇒ `4003`；
 - **R22**：抽取到**空**字段集 **≠ `4003`**。Mock 的 `empty` 故障返回空元组，
   语义是「通道正常返回、但图不可辨识」⇒ 落一行（`SUCCEEDED`）+ `needsManualReview=true`
   + `suggestions` 加「图像不可辨识，建议重新上传」（`spec.md` 的转人工提示重传那一档）。
   **空 = 识别不出（转人工）；有字段但全缺置信度 = 不合契约（4003）**，两者必须分开：
   前者的处置是"让用户重传"，后者是"修通道"；
 - **R5**：分片月**只**从 `task.created_at` 来（`ShardKey` 现算），MUST NOT 读墙钟。
@@ -33,31 +38,44 @@

 `.importlinter` 契约 2 把 `aicore.provider` **整包**对 `service` 禁止（只放行
 `provider.base`）。通道异常因此**不在这里拦**：它们是 `AiCoreError` 的子类
 （自带 `4003`/`5002` 映射），冒泡到执行器即可，而 `service` 一行都不必知道供应商的
 异常层级。本服务自己抛的 `4003` 一律用 `core/errors.ChannelFailureError`。

 ## 已知边界（如实登记，MUST NOT 被读成"已经验过"）

 - 本模块的"脱敏"用的是 `service/desensitize.py` 的 **M1 进程内替身**（源 / 落点 /
   按声明遮盖的检测器），真实 OSS 与真实人脸检测在 M1 未接入（该模块 docstring 已登记）；
-- **分级阈值取自当前 `Settings`**（`confidence_high` / `confidence_medium`），
-  不是受理时冻进 `ai_task.model_meta.thresholds` 的**当次快照**。理由是 M1 的分级
-  只影响 `needs_manual_review` 这一个布尔：`HIGH`/`MEDIUM` 之间怎么切都不改变它，
-  故快照与当前配置的差异在 M1 **不可观测**。Task 7「分级随输出返回」要落库**档位**时，
-  必须改用 `thresholds_snapshot_of(row.model_meta)` 读回当次快照（`spec.md:128`），
-  否则历史任务的分级会随运营改配置漂移——该偏离已在任务报告里登记。
+- **脱敏超时只取消"等待"，停不下已经在跑的那个线程**：`asyncio.wait_for` 超时后
+  `run_cpu_bound` 那一侧被取消，但 `desensitize` 是**同步**函数、由线程池里的线程承载，
+  Python 无法安全强杀线程 ⇒ 那个线程会**跑到结束**（它的产出一律被丢弃：本模块已经
+  以 `4003` 失败了）。这不等于"计算被停止了"，也**不**产生无界堆积——CPU 池是有界的
+  （`cpu_pool(max_workers=concurrency_limit)`），最坏情况是池里若干线程被卡住的脱敏占着，
+  表现为并发额度下降而不是无界增长。同理，通道侧与任务级的超时都有这条边界
+  （`core/task_runner.py` 的类 docstring §二之二已逐字登记）；
+- **分级阈值取的是当次快照，不是当前配置**（裁定 **R25**，本轮修正）：
+  `_load_payload` 用 `thresholds_snapshot_of(row.model_meta)` 读回受理时冻进
+  `ai_task.model_meta.thresholds` 的那两个值（`spec.md:128`：血缘须含「当次置信度阈值快照」，
+  目的是"同一任务在任何时候复算都得到同一结论"）。快照缺失/残缺时**显式转人工 + WARNING**，
+  MUST NOT 静默回落当前配置（那会让留痕不可证伪）。
+  **M1 的可观测性边界（如实登记）**：M1 拿不到申报类目 ⇒ `category_match` 恒 `False`
+  ⇒ `needs_manual_review` 恒为真，故"换一套阈值会不会改变落库结论"在 M1 的端到端链路上
+  **观察不到**。判据因此分两处落地：阈值→结论的因果在函数级（同一输入 + 两套快照 ⇒ 不同结论，
+  带内存变异的判别力自证），"读的是行里的快照而不是当前 `Settings`"由
+  `_load_payload` 的读回判据钉住（受理用阈值 A、处理器持阈值 B，断言交出的仍是 A）。
 """

 from __future__ import annotations

+import asyncio
 import functools
+import logging
 from collections.abc import Mapping, Sequence
 from concurrent.futures import Executor
 from datetime import datetime
 from typing import Any, Final, Protocol

 from starlette.concurrency import run_in_threadpool

 from aicore.api.deps import SessionFactory
 from aicore.core.config import Settings
 from aicore.core.errors import (
@@ -72,29 +90,44 @@ from aicore.repository.base import ShardKey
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
-from aicore.service.task.confidence import ConfidenceLevel, classify_confidence
+from aicore.service.task.confidence import (
+    THRESHOLD_HIGH_KEY,
+    THRESHOLD_MEDIUM_KEY,
+    ConfidenceLevel,
+    classify_confidence,
+    thresholds_snapshot_of,
+)

 __all__ = ["RETRY_SUGGESTION", "OcrTaskHandler"]

+#: 业务日志器（与 `core/config.py` / `main.py` 同一写法：stdlib，被 root 上的 JSON 处理器收编）。
+#: 本模块只记两类**必须可见**的事实：① 阈值快照缺失（R25：MUST NOT 静默回落当前配置）；
+#: ② 脱敏等待超界（R2/R14：同码 `4003` 的成因要在日志层面可分辨）。两者都不含图像内容、
+#: 不含 `image_key`（合规红线：对象键同样不进日志正文）。
+_logger = logging.getLogger(__name__)
+
 #: 载荷里的两个键（`api/ocr.py::_submit_in_session` 逐字写进去的那几键之一，
 #: 键名与 `openapi.yaml` 的 `OcrRequest` 一致）。
 _IMAGE_KEY_FIELD: Final = "imageKey"
 _DOC_TYPE_FIELD: Final = "docType"

+#: 脱敏等待超界的 `reason`（结构化字段；裁定 R14：同码 `4003` 的成因必须在日志层面可分辨）。
+_DESENSITIZE_TIMEOUT_REASON: Final = "desensitize-timeout"
+
 #: R22 的固定文案：抽取到**空**字段集时追加的建议（`spec.md`「图像不可辨识 ⇒ 转人工
 #: 并提示重传」）。类目那条提示由 `evaluate_match` 恒追加，本模块 MUST NOT 重复加。
 RETRY_SUGGESTION: Final = "图像不可辨识，建议重新上传"


 class Clock(Protocol):
     """取「今天」的可注入时钟（`today` 是 `evaluate_match` 的必填参数）。

     为什么可注入而不是直接 `datetime.now(UTC)`：`evaluate_match` 是**纯函数**，
     它 MUST NOT 读时钟（`ocr_match.py` §五）——那条约束只有在调用方**把今天传进去**
@@ -138,51 +171,56 @@ class OcrTaskHandler:
         self._sink = sink
         self._cpu_pool = cpu_pool
         self._settings = settings
         self._clock = clock
         self._ocr_repo = OcrRepo()
         self._task_repo = TaskRepo()

     def timeout_s(self) -> float:
         """本处理器声明的**任务级**超时（`TaskHandler` Protocol 的**方法**，不是属性）。

-        取两个上界里**较大**的那个而不是相加：两段等待是**串行**的，单段各有配置上界，
-        故最坏情况由较长的那一段决定；相加等于把"两段都恰好耗尽"当常态，
-        会让任务级超时比真实护栏之和还宽，最外层那道护栏就形同虚设。
+        取 `Settings.ocr_task_timeout_s`（裁定 **R26**）：它是**独立定档**的任务级超时，
+        不再是从单次调用超时 `ai_call_timeout_s` 借来的值。为什么必须独立定档：

-        两个值都来自 `Settings`（MUST NOT 在本层写死数字）。
+        - `handle` 要串行经过「脱敏（本地 CPU，上界 `desensitize_timeout_s`）」与
+          「通道调用（含护栏重试，最坏预算 ≈ `(provider_max_retries + 1) × ai_call_timeout_s`
+          + 指数退避合计）」两段；
+        - 旧口径 `max(ai_call_timeout_s, desensitize_timeout_s) = 5.0s` **小于**通道最坏预算，
+          于是任务级超时**先于**通道超时触发 ⇒ 运维只能看到 `5002`（任务超时），
+          看不到通道自己的 `4003`——而 `tasks.md` 4.11「按 `error_code` 分别计数」的全部
+          意义就是让二者可分辨。
+
+        该值与预算的关系由判据**现算**（`tests/api/test_ocr_pipeline.py` 从
+        `provider/guard.py` 读护栏参数），本方法 MUST NOT 抄一份预算数字。
         """
-        return max(
-            float(self._settings.ai_call_timeout_s),
-            float(self._settings.desensitize_timeout_s),
-        )
+        return float(self._settings.ocr_task_timeout_s)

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
-        image_key, doc_type = await run_in_threadpool(
+        image_key, doc_type, thresholds = await run_in_threadpool(
             self._load_payload, task.task_id, shard
         )

         raw = self._source.fetch(image_key=image_key)
         desensitized_key = await self._desensitize(raw, task_id=task.task_id)

         provider = self._provider
         if provider is None:
             raise ChannelFailureError(
                 f"本部署未启用 OCR 通道（provider={self._settings.provider!r} 的选择矩阵里"
@@ -246,27 +284,41 @@ class OcrTaskHandler:
                 suggestions=[*match.suggestions, RETRY_SUGGESTION],
             )
             return

         await self._store(
             task=task,
             shard=shard,
             fields_json=fields,
             match=match,
             needs_manual_review=_needs_manual_review(
-                fields, category_match=match.category_match, settings=self._settings
+                fields, category_match=match.category_match, thresholds=thresholds
             ),
             suggestions=list(match.suggestions),
         )

-    def _load_payload(self, task_id: str, shard: ShardKey) -> tuple[str, str]:
-        """读回该任务的载荷，取出 `(imageKey, docType)`；缺任一项即显式失败。
+    def _load_payload(
+        self, task_id: str, shard: ShardKey
+    ) -> tuple[str, str, dict[str, float] | None]:
+        """读回该任务的载荷与**当次阈值快照**：`(imageKey, docType, thresholds)`。
+
+        ## 为什么阈值快照也在这里读（裁定 R25）
+
+        `spec.md:128` 要求血缘含「**当次**置信度阈值快照」，其目的逐字是
+        「同一任务在任何时候复算都得到同一结论」。快照在受理时已经被冻进
+        `ai_task.model_meta.thresholds`（`api/ocr.py` 用 `confidence_thresholds` 写入），
+        读法也是现成的（`confidence.thresholds_snapshot_of`）——**缺的正是执行期读回它**。
+        本方法手里就有那一行，故顺手把快照带出去，交给 `_needs_manual_review` 判级；
+        MUST NOT 改读当前 `Settings`（那会让运营改阈值**追溯性地**改变历史结论的含义）。
+
+        取不到（`model_meta` 为空 / 没有 `thresholds` 键）时返回 `None`——**如实交给**
+        调用方按 `er.md:40` 转人工兜底，MUST NOT 在这里回落到当前配置。

         ## 两种失败必须分开（处置动作不同）

         - **行不在**（`get_by_id` 返回 `None`）⇒ `NotFoundError`（`3006`）：
           受理与执行用的是**同一个**分片键，查不到说明这一行不存在（被删 / 月份错）；
           这是"对象不存在"，不是"参数写错"；
         - **行在、载荷残缺** ⇒ `ParamError(1002)`（工单 §Step 2 的裁定）：
           载荷是**本服务受理侧自己写的**（`api/ocr.py` 逐字写那三个键），
           它的残缺是**内部缺陷**，MUST NOT 静默跳过——静默跳过会让"写载荷那一侧
           改了键名"这件事永远以"任务莫名失败"的形态出现，根因没人看得见。
@@ -275,20 +327,21 @@ class OcrTaskHandler:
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
+            thresholds = thresholds_snapshot_of(row.model_meta)

         if not isinstance(payload, Mapping):
             raise ParamError(
                 f"任务 {task_id} 的载荷不是对象（{type(payload).__name__}）："
                 f"受理侧写入的 input_json 必须是 JSON 对象",
                 code=PARAM_FORMAT_CODE,
             )
         image_key = payload.get(_IMAGE_KEY_FIELD)
         doc_type = payload.get(_DOC_TYPE_FIELD)
         if not isinstance(image_key, str) or not image_key:
@@ -296,43 +349,77 @@ class OcrTaskHandler:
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
-        return image_key, doc_type
+        return image_key, doc_type, thresholds

     async def _desensitize(self, raw: bytes, *, task_id: str) -> str:
         """脱敏前置：**CPU 活经注入的池**，失败/超时一律 `4003`（R2）。

         `run_cpu_bound` 只收**零参可调用**（`core/task_runner.py:1360` 的签名），
         故参数由 `functools.partial` 绑定——写成位置实参会直接 `TypeError`。

-        返回**脱敏后对象的键**，它是交给通道的那一个（原图键 MUST NOT 外发）。
-        本方法**不 catch 任何异常**：`desensitize` 的失败已经是带正确码与 reason 的
-        `ChannelFailureError`（fail-closed，语义见该模块 docstring），
-        在这里再包一层只会把 reason 洗掉、让日志侧失去可分辨性（裁定 R14）。
+        ## 等待上界（本轮修正：F5）
+
+        这一 await 由 `asyncio.wait_for` 按 `Settings.desensitize_timeout_s` 收口；
+        超界即抛 `ChannelFailureError(reason="desensitize-timeout")`（`4003`，裁定 R2 的
+        后半句逐字要求「失败**/超时** ⇒ `4003`」）。此前这里没有任何超时入口，
+        只有任务级的 `timeout_s()`——那意味着脱敏卡死只能得到 `5002`（任务超时），
+        而 `4003` 与 `5002` 的运维处置不同（前者"这次识别没成"，后者"依赖超时/挂了"），
+        必须可分辨。
+
+        **不 catch `desensitize` 自己的失败**：它已经是带正确码与 reason 的
+        `ChannelFailureError`（fail-closed，语义见该模块 docstring），再包一层只会把
+        reason 洗掉、让日志侧失去可分辨性（裁定 R14）。这里只接住**等待超界**。
+
+        ## 诚实边界（MUST NOT 被读成"超时后计算已停止"）
+
+        `asyncio.wait_for` 取消的是**被等待的那个协程**（`run_cpu_bound`），而真正的
+        `desensitize` 跑在线程池的线程上——**Python 无法安全强杀线程**，那个线程会继续
+        跑到结束，只是它的产出被丢弃（本方法已经以 `4003` 失败）。故：
+        超时**不**意味着"CPU 活已经停下"，它意味着"我们不再等它、并且已经拒绝外发"。
+        为什么这不产生无界堆积：CPU 池是有界的（`cpu_pool(max_workers=concurrency_limit)`），
+        最坏情况是并发额度被卡住的脱敏暂时占着。这条边界与通道侧、任务级超时同源
+        （`core/task_runner.py` 的类 docstring §二之二已逐字登记）。
         """
-        outcome = await run_cpu_bound(
-            functools.partial(
-                desensitize,
-                raw,
-                task_id=task_id,
-                detector=self._detector,
-                sink=self._sink,
-            ),
-            executor=self._cpu_pool,
-        )
+        bound_s = float(self._settings.desensitize_timeout_s)
+        try:
+            outcome = await asyncio.wait_for(
+                run_cpu_bound(
+                    functools.partial(
+                        desensitize,
+                        raw,
+                        task_id=task_id,
+                        detector=self._detector,
+                        sink=self._sink,
+                    ),
+                    executor=self._cpu_pool,
+                ),
+                timeout=bound_s,
+            )
+        except TimeoutError as exc:
+            # `reason` 既进结构化字段、也进消息（同 `desensitize._fail` 的取舍）：
+            # 万一某个部署的采集只按文本匹配，成因同样读得出来。图像内容与 `image_key`
+            # 一律不进日志（合规红线）。
+            _logger.error(
+                "图像脱敏前置阶段超时（等待上界 %.3fs），拒绝外发（reason=%s）",
+                bound_s,
+                _DESENSITIZE_TIMEOUT_REASON,
+                extra={"reason": _DESENSITIZE_TIMEOUT_REASON},
+            )
+            raise ChannelFailureError(reason=_DESENSITIZE_TIMEOUT_REASON) from exc
         return outcome.image_key

     async def _store(
         self,
         *,
         task: ClaimedTask,
         shard: ShardKey,
         fields_json: list[dict[str, Any]],
         match: MatchOutcome,
         needs_manual_review: bool,
@@ -384,43 +471,80 @@ def _to_contract_fields(
         {
             "fieldName": item.fieldName,
             "value": item.value,
             "confidence": float(item.confidence),
         }
         for item in fields
         if item.confidence is not None
     ]


+def _snapshot_thresholds(
+    thresholds: Mapping[str, float] | None,
+) -> tuple[float, float] | None:
+    """从**当次阈值快照**里取 `(high, medium)`；缺失 / 残缺一律返回 `None`。
+
+    **返回 `None` 而不是回落到当前 `Settings`**（裁定 R25，这是本函数存在的全部理由）：
+    快照缺失时若悄悄读当前配置，「根据什么阈值作出的判定」这条留痕就变成**不可证伪**的
+    ——一个没有快照的历史任务会用今天的阈值被解释，而现场看不到任何异常。
+    故把"没有当次快照"如实交给调用方，由它显式转人工 + WARNING。
+
+    这与 `confidence.thresholds_snapshot_of`（缺失返回 `None`、不回落）以及
+    `provider/results.py` 对 `confidence=None` 的口径同构：**"没有这个值"与
+    "这个值是某个默认值"是两件事**，不许互相顶替。
+    """
+    if not isinstance(thresholds, Mapping):
+        return None
+    try:
+        return (
+            float(thresholds[THRESHOLD_HIGH_KEY]),
+            float(thresholds[THRESHOLD_MEDIUM_KEY]),
+        )
+    except (KeyError, TypeError, ValueError):
+        return None
+
+
 def _needs_manual_review(
     fields: list[dict[str, Any]],
     *,
     category_match: bool,
-    settings: Settings,
+    thresholds: Mapping[str, float] | None,
 ) -> bool:
     """是否需要转人工核验兜底（`er.md:481` 的队列）——`ocr_result.needs_manual_review`。

-    两条判据（都与 `er.md:40`「置信度不足 → 转人工核验兜底」同向）：
+    三条判据（都与 `er.md:40`「置信度不足 → 转人工核验兜底」同向）：

     1. **最弱的那条字段**判级为 `None` / `LOW` ⇒ 转人工。取 `min` 而不是通道级
        置信度：一个证照的结论由**最弱的那条字段**支撑，均值会把一条 0.2 的
        关键字段（例如有效期）藏在四条 0.99 后面；
     2. **`category_match is False` ⇒ 转人工**（裁定 Q2-A / R23-2）：M1 拿不到申报类目，
        `evaluate_match` 因此恒返回 `False`，也就是**恒转人工**——这正是"诚实降级"的
        可观测后果，MUST NOT 被读成"比对失败"。类目提示由 matcher 恒追加，
-       本模块**不重复加**。
+       本模块**不重复加**；
+    3. **当次阈值快照缺失 / 残缺 ⇒ 转人工**（裁定 R25）：没有快照就无法复算当次分级，
+       按 `er.md:40` 兜底走人工，并记一条 WARNING。MUST NOT 静默回落当前配置
+       （那会让留痕不可证伪，见 `_snapshot_thresholds`）。
+
+    判级用的是**当次快照**（`thresholds`，来自受理时冻进 `ai_task.model_meta.thresholds`
+    的那两个值），不是当前 `Settings`——`spec.md:128` 的目的逐字是"同一任务在任何时候
+    复算都得到同一结论"，读当前配置会让运营改阈值**追溯性地**改变历史结论的含义。

     `classify_confidence` 是三分规则的**唯一**实现处（`service/task/confidence.py`）：
     本函数只做"要不要转人工"这一层语义，MUST NOT 另写一套阈值比较。
-
-    已知偏离：阈值取**当前配置**而非当次快照，理由与代价见模块 docstring 的
-    「已知边界」第二条（M1 不可观测；Task 7 落库档位时必须改成读快照）。
     """
     if not category_match:
         return True
+    resolved = _snapshot_thresholds(thresholds)
+    if resolved is None:
+        _logger.warning(
+            "任务的置信度阈值快照缺失（ai_task.model_meta.thresholds）：无法复算当次分级，"
+            "按 er.md:40 转人工兜底。MUST NOT 静默回落当前配置——那会让判定依据不可追溯"
+        )
+        return True
+    high, medium = resolved
     weakest = min(float(field["confidence"]) for field in fields)
     level: ConfidenceLevel | None = classify_confidence(
         weakest,
-        high=float(settings.confidence_high),
-        medium=float(settings.confidence_medium),
+        high=high,
+        medium=medium,
     )
     return level is None or level is ConfidenceLevel.LOW
diff --git a/services/aicore/src/aicore/service/task/registry.py b/services/aicore/src/aicore/service/task/registry.py
index 67e5ecd..fb7b91d 100644
--- a/services/aicore/src/aicore/service/task/registry.py
+++ b/services/aicore/src/aicore/service/task/registry.py
@@ -36,28 +36,35 @@ MQ」的替换点，越少人动越好。**未注册的类型必须显式失败*
   —— 文档改了而本表没跟上时会立刻变红。

 ## 为什么预留位的 `handler_ref` 是 `<reserved>` 而不是某个模块路径

 design.md:190-192 对三个未实现类型只写「**预留注册位**」，**没有给处理器文件**
 （design.md:136-140 的目录树里也**没有** `vision_review.py` 之类）。凭空写一个
 `service.vision_review` 会造出一个「看起来能 import、实际不存在」的位置：执行器若据此做
 导入探测，M1 就会得到一个假的「注册表与实现不一致」。故预留位用**显式的非模块哨兵**
 `<reserved>` 标出「此处尚无位置」，让「已登记但无处理器」一眼可辨。

-## 超时口径：借来的值，如实标注
-
-`timeout_s` 取 `Settings.ai_call_timeout_s`（Task 4.3；字段出处见 `core/config.py:360-368`，
-默认 5.0s）。这是**从调用级超时借用**的值，不是独立定档的任务超时：`ai_call_timeout_s` 是
-**单次模型调用**的超时，而任务级超时理论上应 ≥ 一次调用（含重试）—— 但 `design.md` 与
-`er.md` 都**没有给任务级超时数值**。凭空造一个「任务级超时」数字等于自造第三口径
-（违反自约束 C2/C7）；借用一个**有出处**的值并显式标注它是借用，比造一个没出处的值诚实。
-**风险已登记**：Task 4.7 实现执行器时若发现借用值不合适，需要回来改这里。
+## 超时口径：已实现类型**独立定档**，预留位仍在借用
+
+`timeout_s` 的**权威取值一律经 `get_policy` 现读 `Settings`**，按任务类型取不同字段
+（映射见 `_TIMEOUT_FIELD_BY_TYPE`）：
+
+- **`OCR`（M1 唯一已实现类型）取 `Settings.ocr_task_timeout_s`**（裁定 **R26**，Task 3 修复轮）。
+  此前它与预留位一样借用 `Settings.ai_call_timeout_s`（单次模型调用超时，默认 5.0s），
+  并在本文件逐字登记过「风险已登记：实现执行器时若发现借用值不合适，需要回来改这里」——
+  **现在正是那一刻**：通道最坏预算（`provider/guard.py`：`provider_max_retries + 1` 次尝试
+  × 单次上界 + 指数退避，默认 ≈ 61s）远大于 5.0s，于是任务级超时会先于通道超时触发，
+  把可分辨的「通道失败（`4003`）」掩盖成「任务超时（`5002`）」，`tasks.md` 4.11 因此失义。
+  该登记至此**收口**：OCR 不再借用，改取独立定档的字段。
+- **三个预留位继续借用 `Settings.ai_call_timeout_s`**：它们的 `implemented=False`、
+  处理器位置是 `<reserved>`，M1 既跑不到、也没有独立口径可定档。借用一个**有出处**的值
+  并显式标注它是借用，仍然比凭空造一个没出处的数字诚实（与 4.6 的原裁定一致）。

 由该口径派生出两条读法，两者都 MUST 遵守：

 - `REGISTRY` 是**模块级常量声明表**（用例要对整张表断言，故 MUST NOT 在 `get_policy`
   里现算）；
 - 超时**权威取值一律经 `get_policy` 现读 `Settings`**，MUST NOT 冻结成模块级常量——故
   `get_policy` 每次调用都用现读值覆盖行里的快照，`REGISTRY[…].timeout_s` 本身不是权威值
   （详见 `_BORROWED_TIMEOUT_S` 的注释）。

 ## 本模块 MUST NOT 导入处理器本体
@@ -93,53 +100,77 @@ class TaskPolicy:
     """

     task_type: str
     result_schema: str  # 结果结构名，逐字取自 openapi.yaml 的 components.schemas
     timeout_s: float
     retryable: bool
     handler_ref: str  # 处理器所在的模块与属性（本任务只登记「在哪」，不导入它）
     implemented: bool  # M1 是否已实现


-#: 注册表**行内** `timeout_s` 的快照值：配置默认值（**不是**硬编码数字，也**不是**导入期读环境）。
+#: `REGISTRY` 行内 `timeout_s` 的**借用值**快照：配置默认值（**不是**硬编码数字，
+#: 也**不是**导入期读环境）。它只服务**预留位**（`implemented=False`）——M1 唯一已实现
+#: 类型 `OCR` 取独立定档的 `Settings.ocr_task_timeout_s`（`_OCR_TASK_TIMEOUT_S`，裁定 R26）。
 #:
 #: 为什么不是 `get_settings().ai_call_timeout_s`：那会让「import 本模块」变成一次配置解析，
 #: 配置写错时将在 **import 期**抛 `ValidationError`，绕过 `core/config.py` 的启动期
 #: `ConfigRejected` 路径（Task 2.6 的 lifespan 才有机会把它渲染成运维可读的阻断项清单）。
 #: 注册表是纯声明，不该让任何 import 它的人被本机配置绑架。
 #:
 #: 为什么不是写 `5.0`：那会把同一个数字变成两处出处（`core/config.py:360` 与本文件），
 #: 改了一处忘另一处时，「借来的值」会静默变成自造的值。故从模型字段元数据读默认。
 #:
 #: **代价（如实登记，MUST NOT 被当成"权威值"）**：环境变量覆盖了
 #: `AICORE_AI_CALL_TIMEOUT_S` 时，`REGISTRY[…].timeout_s` 与**实际生效值不同**。
 #: 故直接读表只应用于结构断言（键集合 / 结果结构 / 可否重试 / 是否已实现）；
 #: **取超时一律走 `get_policy`**——它每次现读 `Settings`，见模块 docstring 的「超时口径」。
 _BORROWED_TIMEOUT_S: Final[float] = float(Settings.model_fields["ai_call_timeout_s"].default)

+#: `OCR` 行内 `timeout_s` 的**独立定档值**快照：`Settings.ocr_task_timeout_s` 的配置默认值。
+#:
+#: 与 `_BORROWED_TIMEOUT_S` 同一种取法（从模型字段元数据读默认，不写第二处数字），
+#: 但语义不同：这是**已实现类型自己的**任务级超时，不再是从调用级超时借来的值（裁定 R26）。
+_OCR_TASK_TIMEOUT_S: Final[float] = float(
+    Settings.model_fields["ocr_task_timeout_s"].default
+)
+
+#: 任务类型 → **任务级超时的配置字段名**（`get_policy` 现读它）。
+#:
+#: 只有**已实现**类型在这里登记：M1 只有 `OCR`，它取独立定档的 `ocr_task_timeout_s`。
+#: 未登记的类型（三个预留位）继续借用 `_DEFAULT_TIMEOUT_FIELD`。这张表因此同时是
+#: 「哪些类型已有独立口径」的唯一出处——`tests/unit/test_task_registry.py` 断言它的键集合
+#: **恰好**等于 `implemented=True` 的那些类型，于是「新实现一个类型却忘了给它定超时」
+#: 会当场变红，而不是静默继续借用调用级超时。
+_TIMEOUT_FIELD_BY_TYPE: Final[Mapping[str, str]] = MappingProxyType(
+    {"OCR": "ocr_task_timeout_s"}
+)
+
+#: 未登记独立字段的类型（预留位）借用的配置字段。
+_DEFAULT_TIMEOUT_FIELD: Final = "ai_call_timeout_s"
+
 #: 预留注册位的 `handler_ref` 哨兵：**显式表示「此处尚无处理器位置」**（见模块 docstring）。
 #: 取值刻意不是合法模块名（含 `<` `>`），使「预留」与「已实现」在日志与断言输出里一眼可辨。
 _RESERVED_HANDLER_REF: Final = "<reserved>"

 #: 任务类型 → 策略。**模块级常量**（用例要对整张表断言，MUST NOT 在 `get_policy` 里现算）。
 #:
 #: 用 `MappingProxyType` 而不是裸 dict：`Final[Mapping[…]]` 只挡得住 mypy，运行期
 #: `REGISTRY["X"] = …` 照样能改裸 dict。注册表是共享常量，就地改会污染所有调用方，
 #: 故把它做成运行期也只读的视图（写入抛 `TypeError`）。
 #:
 #: 行内 `timeout_s` 是 `_BORROWED_TIMEOUT_S` 快照，**不是权威值**；权威超时经 `get_policy` 现读。
 REGISTRY: Final[Mapping[str, TaskPolicy]] = MappingProxyType(
     {
         "OCR": TaskPolicy(
             task_type="OCR",
             result_schema="OcrResult",
-            timeout_s=_BORROWED_TIMEOUT_S,
+            timeout_s=_OCR_TASK_TIMEOUT_S,
             retryable=True,
             handler_ref="service.ocr_service",
             implemented=True,
         ),
         "VISION_REVIEW": TaskPolicy(
             task_type="VISION_REVIEW",
             result_schema="VisionReviewResult",
             timeout_s=_BORROWED_TIMEOUT_S,
             retryable=True,
             handler_ref=_RESERVED_HANDLER_REF,
@@ -158,58 +189,64 @@ REGISTRY: Final[Mapping[str, TaskPolicy]] = MappingProxyType(
             result_schema="RiskPredictResult",
             timeout_s=_BORROWED_TIMEOUT_S,
             retryable=False,
             handler_ref=_RESERVED_HANDLER_REF,
             implemented=False,
         ),
     }
 )


-def _resolve_timeout_s(settings: Settings | None) -> float:
+def _resolve_timeout_s(task_type: str, settings: Settings | None) -> float:
     """现读超时口径：显式注入的 `Settings` 优先，否则取进程内唯一配置。

+    **按任务类型取字段**（映射见 `_TIMEOUT_FIELD_BY_TYPE`）：`OCR` 取独立定档的
+    `ocr_task_timeout_s`（裁定 R26），预留位继续借用 `ai_call_timeout_s`。
+
     **每次调用都读**（`get_settings()` 本身有 `lru_cache`，故这是"读缓存"而非"每次重建"）：
     把结果缓到模块级常量里会让「改配置 → 重启」之外的任何标定手段失效，
     而 `core/config.py:356-359` 明确这几项护栏参数是"要从配置侧能调"的。
     """
     resolved = get_settings() if settings is None else settings
-    return resolved.ai_call_timeout_s
+    field = _TIMEOUT_FIELD_BY_TYPE.get(task_type, _DEFAULT_TIMEOUT_FIELD)
+    return float(getattr(resolved, field))


 def get_policy(task_type: str, *, settings: Settings | None = None) -> TaskPolicy:
     """取某任务类型的策略；**未注册类型显式失败**，不回落默认策略。

     `settings` 是**超时口径的注入点**（keyword-only，默认 `None` = 现读进程配置）：
-    任务级超时是借来的值（见模块 docstring），Task 4.7 的执行器要按部署形态复核/标定它，
-    测试要能证明"这个值确实随配置变、不是被冻结的常量"——两条都要求可注入。
+    已实现类型（`OCR`）取独立定档的 `ocr_task_timeout_s`，预留位仍是借来的
+    `ai_call_timeout_s`（见模块 docstring 的「超时口径」）。执行器与测试都要能
+    证明"这个值确实随配置变、不是被冻结的常量"——故必须可注入。

     失败口径（`design.md:194`「未注册的类型必须显式失败（而非静默忽略），避免告警丢失」）：

     - 抛 `ParamError(code=1003)`（枚举或范围非法）—— 这是「请求里的枚举值不在合法范围内」，
       正是 `1003` 的定义；
     - **MUST NOT** 返回 `None`、**MUST NOT** 回落成某个默认策略：前者让调用方必须处理
       "没有策略"这一分支（迟早被 `or DEFAULT` 抹平），后者会把未知类型的任务按
       `OCR` 的处理器跑掉——两条都会让告警静默丢失；
     - 消息里**带上出错的那个类型**：告警要能定位，不能只说"类型非法"。

     `MUST NOT 用 3006/3007`：`3006` 是「对象不存在」（针对已存在的资源），`3007` 是
     「状态不允许该操作」（针对资源状态），两者都不是"参数取值越界"。
     """
     if task_type not in REGISTRY:
         raise ParamError(
             f"未注册的任务类型 {task_type!r}：合法取值为 {sorted(REGISTRY)}。"
             f"未注册类型必须显式失败而非静默忽略，否则告警会丢失（design.md:194）",
             code=PARAM_VALUE_CODE,
         )
-    # 用行声明 + **现读**的超时：行里那份 timeout_s 只是配置默认值快照（见 _BORROWED_TIMEOUT_S）。
-    return replace(REGISTRY[task_type], timeout_s=_resolve_timeout_s(settings))
+    # 用行声明 + **现读**的超时：行里那份 timeout_s 只是配置默认值快照（见 `_BORROWED_TIMEOUT_S`
+    # 与 `_OCR_TASK_TIMEOUT_S`），且**按任务类型**取字段（OCR 独立定档，预留位借用）。
+    return replace(REGISTRY[task_type], timeout_s=_resolve_timeout_s(task_type, settings))


 def registered_types() -> frozenset[str]:
     """已注册的任务类型集合（恒等于 `REGISTRY` 的键集合）。"""
     return frozenset(REGISTRY)


 def assert_submittable(task_type: str, *, settings: Settings | None = None) -> TaskPolicy:
     """提交前的准入判定：未注册 → `1003`；已注册但 M1 未实现 → `1003`（消息不同）。

diff --git a/services/aicore/tests/api/test_ocr_pipeline.py b/services/aicore/tests/api/test_ocr_pipeline.py
index cdd80a7..c2758ed 100644
--- a/services/aicore/tests/api/test_ocr_pipeline.py
+++ b/services/aicore/tests/api/test_ocr_pipeline.py
@@ -34,60 +34,89 @@
 （`aicore_redactions`），本文件用真 PNG 字节构造两种形态。

 ## 失败断言为什么读"处理器抛出的异常对象"而不是"No. ai_task.error_code"

 `OcrTaskHandler` 对 `4003` 是**可重试**类型（注册表 `OCR.retryable=True`），
 故执行器拿到 4003 时的正常处置是 **requeue + 退避**（`task_runner.py:1164-1187`），
 **不写** `error_code`——那是"重试还没走完"，不是"没有失败"。故"终码"必须从
 **处理器抛出的那个异常对象**上读（夹具的 `_RecordingRunner` 就是这么记的），
 而"执行器把它落成 FAILED + error_code"另有判据（`test_task_runner.py` /
 `test_task_lease_store.py`）。本文件不重复那条，也不假装自己验了它。
+
+## 修复轮 1（独立评审 F1~F5）在本文件落地的判据
+
+评审结论是「没有写错了的代码，问题在判据钉不住 + 一条裁定没实现」，
+故本轮的改动集中在**让每条口径都有一条会红的判据**：
+
+- **F5** 脱敏那一步没有超时入口（超时只能得 `5002`）：
+  判据 `test_desensitize_timeout_becomes_4003_with_reason`；自证把真源码的等待上界
+  换成 `None` ⇒ 必红；
+- **F1/R26** 任务级超时 `max(5.0,3.0)` 无出处、掩盖 `4003`：判据
+  `test_task_level_timeout_covers_the_worst_case_channel_budget`（预算从
+  `provider/guard.py` 现算）；自证换回旧的 `max(...)` ⇒ 必红；
+- **F2/R25** 分级阈值读当前 `Settings` 而非当次快照：三条判据（快照→结论、
+  缺失⇒转人工+WARNING、执行期读回行里的快照）；三个变异体各自必红；
+- **F4** 池归属断言是"测试自证"（恒真）：判据是执行期线程名
+  `_assert_runs_on_cpu_pool`；自证换成 starlette 默认线程池 ⇒ 必红。
 """

 from __future__ import annotations

+import asyncio
 import inspect
 import io
+import logging
+import threading
 import uuid
+from collections.abc import Iterator, Mapping, Sequence
+from concurrent.futures import Executor
 from dataclasses import dataclass
 from datetime import UTC, date, datetime, time
 from typing import Any

 import pytest
 from fastapi.testclient import TestClient
 from sqlalchemy import Engine, text
 from sqlalchemy.orm import Session

 from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
-from aicore.core.config import get_settings
+from aicore.core.config import Settings, get_settings
 from aicore.core.errors import CHANNEL_FAILURE_CODE, AiCoreError
 from aicore.core.lease import InMemoryLockStore
 from aicore.core.task_runner import (
+    CPU_THREAD_PREFIX,
     ClaimedTask,
     RunnerConfig,
     TaskRunner,
     cpu_pool,
 )
+from aicore.provider.guard import guard_config_from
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
+    RedactionRegion,
+)
+from aicore.service.ocr_service import (
+    OcrTaskHandler,
+    _needs_manual_review,
+    _snapshot_thresholds,
 )
-from aicore.service.ocr_service import OcrTaskHandler, _needs_manual_review
+from aicore.service.task.confidence import confidence_thresholds
 from aicore.service.task.registry import REGISTRY
 from tests.conftest import RunnerHarness, SpyOcrProvider

 #: 提交用的账号。
 ACCOUNT_ID = "acc_ocr_pipeline"

 #: 沙盒建了 `ocr_result_202607` 的那个月。**分片月的唯一来源是任务的 `created_at`**（R5），
 #: 故这个常量同时是"受理时刻"与"结果落哪张表"的判据。
 JULY = datetime(2026, 7, 15, 10, 30, tzinfo=UTC)
 SHARD_JULY = ShardKey(account_id=ACCOUNT_ID, created_at=JULY)
@@ -166,80 +195,186 @@ def _new_source(*, declaration: str | None) -> InMemoryImageSource:
     )
     return source


 @pytest.fixture
 def source() -> InMemoryImageSource:
     """主判据用的图像源（那张**有**脱敏声明的图）。"""
     return _new_source(declaration=DECLARATION)


-@pytest.fixture
-def sink() -> InProcessImageSink:
-    """主判据用的进程内落点（用例断言"存进去的确实是脱敏后的字节"）。"""
-    return InProcessImageSink()
-
-
 def _make_handler(
-    api_client: TestClient, *, provider: Any, source: Any, sink: Any, pool: Any
+    api_client: TestClient,
+    *,
+    provider: Any,
+    source: Any,
+    sink: Any,
+    pool: Any,
+    settings: Settings | None = None,
+    detector: Any = None,
+    handler_cls: type[OcrTaskHandler] = OcrTaskHandler,
 ) -> OcrTaskHandler:
     """按真 `OcrTaskHandler` 的参数表装一个处理器（**唯一构造点**）。

     `pool` 在主判据里由 `handler_runner` 夹具给（**执行器自己那个池**），
-    在 ②③④ 里由用例给（那三条要走自己造的执行器）。
+    在 ②③④ 里由用例给（那三条要走自己造的执行器）；`settings` / `detector` 只在
+    修复轮的几条判据里被显式替换（阈值快照对照、脱敏超时、线程探针），默认值仍是
+    现场那一个——故默认路径的装配逐字未变。`handler_cls` 只服务**判别力自证**：
+    它是同一份真源码的内存变异体（`_mutant_handler_class`），不是第二份实现。
     """
-    return OcrTaskHandler(
+    return handler_cls(
         factory=api_client.app.state.engine_factory,
         provider=provider,
         source=source,
-        detector=DeclaredRegionDetector(),
+        detector=DeclaredRegionDetector() if detector is None else detector,
         sink=sink,
         cpu_pool=pool,
-        settings=api_client.app.state.settings,
+        settings=api_client.app.state.settings if settings is None else settings,
         clock=_handler_now,
     )


-class _PoolLedger:
-    """记下"处理器构造时实际收到的那个池"（由 `build_handler` 填、用例判）。
+class _ThreadRecordingDetector:
+    """包住真检测器，记录 `detect()` 是在**哪个线程**上被调用的（见 `_CpuThreadProbe`）。"""
+
+    def __init__(self, inner: DeclaredRegionDetector) -> None:
+        self._inner = inner
+        self.thread_names: list[str] = []
+
+    def detect(self, *, image: bytes) -> Sequence[RedactionRegion]:
+        self.thread_names.append(threading.current_thread().name)
+        return self._inner.detect(image=image)
+
+
+class _ThreadRecordingSink:
+    """包住真落点，记录 `store()` 是在**哪个线程**上被调用的，其余逐字委托。"""
+
+    def __init__(self) -> None:
+        self._inner = InProcessImageSink()
+        self.thread_names: list[str] = []
+
+    def store(self, *, task_id: str, image: bytes) -> str:
+        self.thread_names.append(threading.current_thread().name)
+        return self._inner.store(task_id=task_id, image=image)
+
+    def fetch(self, *, image_key: str) -> bytes:
+        return self._inner.fetch(image_key=image_key)
+
+
+class _CpuThreadProbe:
+    """记录"脱敏这一步跑在哪个线程上"的探针（**F4 的真判据**，见 `_assert_runs_on_cpu_pool`）。

-    它让"脱敏跑在执行器的池里"成为**可断言的事实**：`handler_runner` 夹具把
-    `runner.executor` 传进构造器，而这里由**用例自己提供的**构造器记下同一个对象。
+    ## 为什么必须换成它（上一版的池归属断言是"测试自证"）
+
+    上一版用 `_PoolLedger` 记录"处理器构造时收到的那个池"，再断言它等于
+    `handler_runner.inner.executor`。那条断言的对象是**测试自己的夹具传进去的实参**
+    （`tests/conftest.py::build_handler` 收到的就是 `runner.executor`）⇒ 与生产代码无关、
+    **恒真**。评审者当场用内存变异证明：把真源码里的池选择换成 starlette 的**默认线程池**
+    之后，`test_ocr_pipeline.py` 仍然 9 passed ⇒「CPU 活经 `run_cpu_bound` + `cpu_pool`」
+    这条 NFR 当时**没有任何判据**。
+
+    本探针记录的是**执行期的事实**：`detector.detect()` 与 `sink.store()` 都由
+    `desensitize` 在承载它的那个线程上调用，故 `threading.current_thread().name`
+    直接说明"这一步跑在哪个池里"——`cpu_pool()` 建的线程名带 `CPU_THREAD_PREFIX`
+    （形如 `aicore-cpu_0`，`core/task_runner.py::cpu_pool`）。
     """

     def __init__(self) -> None:
-        self.received: list[Any] = []
+        self.detector = _ThreadRecordingDetector(DeclaredRegionDetector())
+        self.sink = _ThreadRecordingSink()
+
+    @property
+    def detector_names(self) -> list[str]:
+        return self.detector.thread_names
+
+    @property
+    def sink_names(self) -> list[str]:
+        return self.sink.thread_names
+
+
+def _assert_runs_on_cpu_pool(
+    detector_names: Sequence[str], sink_names: Sequence[str]
+) -> None:
+    """**F4 的判据本体**：脱敏期间的检测与落点都跑在 `cpu_pool()` 的线程上。
+
+    两条断言缺一不可：
+
+    1. **观测非空**：一个"根本没跑脱敏"（或把脱敏整个跳过）的实现会让两个列表为空，
+       而"空列表上全体元素都以 `CPU_THREAD_PREFIX` 开头"是**恒真**的——那正是本组反复
+       抓到的"恒真假绿"形态；
+    2. **每个线程名都带前缀**：前缀来自 `core/task_runner.py::CPU_THREAD_PREFIX`，
+       它不是被测对象（`ocr_service`）的常量，而是**建池工厂**的常量——故"跑在哪个池里"
+       这件事由池的制造者定义，而不是由被测代码自报。
+
+    抽取成模块级函数是为了让判别力自证喂**同一份**判据（复制一份断言会各自漂移）。
+    """
+    assert detector_names, (
+        "检测器一次都没在脱敏阶段被调用：要么脱敏被跳过，要么这条判据观测不到任何事实"
+        "（空列表上的『全部带前缀』是恒真的，故必须先钉非空）"
+    )
+    assert sink_names, (
+        "落点一次都没在脱敏阶段被调用：同上的理由——观测非空是判据成立的前提"
+    )
+    offenders = [
+        name
+        for name in (*detector_names, *sink_names)
+        if not name.startswith(CPU_THREAD_PREFIX)
+    ]
+    assert not offenders, (
+        f"脱敏的检测/落点跑在这些线程上：{sorted(set(offenders))}——它们都不带 "
+        f"CPU 池前缀 {CPU_THREAD_PREFIX!r}（本次观测：检测 {detector_names}、"
+        f"落点 {sink_names}）。工单 §Step 3 逐字要求 CPU 活走 `run_cpu_bound(...)` + "
+        f"组合根那个 `cpu_pool`：换成 starlette 默认线程池（或就地同步执行）都会落到这里"
+    )
+
+
+@pytest.fixture
+def cpu_thread_probe() -> _CpuThreadProbe:
+    """本用例的线程探针（逐用例新建：用例间零共享，见 `_CpuThreadProbe`）。"""
+    return _CpuThreadProbe()


 @pytest.fixture
-def handler_pool() -> _PoolLedger:
-    """本用例的池账本（见 `_PoolLedger`）。"""
-    return _PoolLedger()
+def standalone_pool() -> Iterator[Executor]:
+    """给"只验超时口径、不跑链路"的判据用的真 CPU 池（**本夹具创建、本夹具释放**）。
+
+    与 `_make_rig` 里那个就地 `cpu_pool(max_workers=1)` 不同：那个是既有形态（F8 的
+    已知 Minor，本轮不修），本夹具新写的路径**谁创建谁释放**，不留悬空线程池。
+    """
+    pool = cpu_pool(max_workers=1)
+    try:
+        yield pool
+    finally:
+        pool.shutdown(wait=False)


 @pytest.fixture
 def build_handler(
     api_client: TestClient,
     source: InMemoryImageSource,
-    sink: Any,
-    handler_pool: _PoolLedger,
+    cpu_thread_probe: _CpuThreadProbe,
 ) -> Any:
     """交给 `handler_runner` 夹具的构造器（`(provider, cpu_pool) -> TaskHandler`）。

     返回的是 `_RecordingHandler` **包住真处理器**：包的是记录，不是行为
     （`handle` 逐字委托，异常原样上抛）。被执行的因此始终是产线那条 `handle()`。
+    检测器与落点来自 `cpu_thread_probe`：同一次执行的线程名证据在用例那一侧读。
     """

     def _build(provider: SpyOcrProvider, pool: Any) -> _RecordingHandler:
-        handler_pool.received.append(pool)
         inner = _make_handler(
-            api_client, provider=provider, source=source, sink=sink, pool=pool
+            api_client,
+            provider=provider,
+            source=source,
+            sink=cpu_thread_probe.sink,
+            pool=pool,
+            detector=cpu_thread_probe.detector,
         )
         return _RecordingHandler(inner)

     return _build


 class _RecordingHandler:
     """包住真 `OcrTaskHandler` 的**记录代理**（不改行为：`handle` 逐字委托）。

     ## 为什么必须有它（而不是让夹具直接看执行器的异常）
@@ -310,42 +445,53 @@ class _Rig:

     runner: _RecordingRunner
     store: SqlTaskLeaseStore
     locks: InMemoryLockStore

     async def close(self) -> None:
         await self.runner.aclose()


 def _make_rig(
-    api_client: TestClient, *, provider: Any, source: Any, sink: Any
+    api_client: TestClient,
+    *,
+    provider: Any,
+    source: Any,
+    sink: Any,
+    detector: Any = None,
+    settings: Settings | None = None,
+    handler_cls: type[OcrTaskHandler] = OcrTaskHandler,
 ) -> _Rig:
     """造一个真执行器 + 真处理器（**与 `handler_runner` 夹具同形**，只是注入点由用例定）。

     不经夹具的理由是这几条用例要的输入形态（无声明图 / `empty` 故障 / 全 `None` 置信度 /
-    `fields=None` / `provider=None`）与主判据不同，而夹具的构造器只接 `(provider, pool)`
-    ——参数化夹具会让"用例到底注了什么"变得不可读。
-    **被测对象仍然是同一个 `OcrTaskHandler`**，没有第二份等价实现。
+    `fields=None` / `provider=None` / 卡住的脱敏 / 另一套阈值）与主判据不同，而夹具的构造器
+    只接 `(provider, pool)`——参数化夹具会让"用例到底注了什么"变得不可读。
+    **被测对象仍然是同一个 `OcrTaskHandler`**，没有第二份等价实现；
+    `handler_cls` 只在**判别力自证**里被换成内存变异体（见 `_mutant_handler_class`）。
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
+                    settings=settings,
+                    detector=detector,
+                    handler_cls=handler_cls,
                 )
             )
         },
         policies=dict(REGISTRY),
         config=RunnerConfig(lease_ms=30_000, max_retries=3, concurrency_limit=1),
     )
     return _Rig(runner=runner, store=store, locks=locks)


 async def _drive_one(rig: _Rig) -> None:
@@ -391,22 +537,21 @@ def _task_status(engine: Engine, task_id: str) -> tuple[str, str | None]:

 # ---------------------------------------------------------------------------
 # ① 主判据：一条链路走通（受理 → 执行器 → 处理器 → 脱敏 → 通道 → 落库）
 # ---------------------------------------------------------------------------
 async def test_pipeline_writes_one_ocr_result_row_with_desensitized_values(
     api_client: TestClient,
     sandbox_engine: Engine,
     clock: _FakeClock,
     handler_runner: RunnerHarness,
     spy_provider: SpyOcrProvider,
-    sink: InProcessImageSink,
-    handler_pool: _PoolLedger,
+    cpu_thread_probe: _CpuThreadProbe,
 ) -> None:
     """受理落载荷 → 处理器读载荷 → 脱敏 → Mock 通道 → 落 `ocr_result`。

     四条"形状"断言各自对应一条契约：`fields_json` 非空（`required`）、
     每条字段含 `confidence` 键（openapi 的 `OcrField`）、`needs_manual_review` 是布尔列、
     `validity` 在四值枚举内。

     **判别力在本用例的后半段**（脱敏真的发生了）：上面四条在"处理器把**原图键**
     直接发给通道"的实现上**照样成立**，而那正是合规红线 D4 / R-03 要禁的事。
     故必须断言"通道拿到的不是原图键、而是本任务脱敏后的键"。
@@ -424,39 +569,35 @@ async def test_pipeline_writes_one_ocr_result_row_with_desensitized_values(
     assert all("confidence" in field for field in result.fields_json), (
         f"字段缺少 `confidence` 键：{result.fields_json[:2]}"
         f"（键名是跨服务契约，逐字取自 openapi 的 OcrField）"
     )
     assert result.needs_manual_review in (0, 1)
     assert result.validity in {"VALID", "EXPIRING", "EXPIRED", "UNKNOWN"}

     assert len(spy_provider.calls) == 1, (
         f"Provider 被调用了 {len(spy_provider.calls)} 次：本用例只受理了一个任务"
     )
-    # **池的归属**：处理器必须拿**执行器自己那个池**（`runner.executor`），而不是自建一个
-    # ——两个池会让"这次脱敏跑在哪个池里"失去可判定性（工单 §Step 3 逐字禁止）。
-    # `handler_pool` 记下的是"处理器构造时实际收到的那一个"，故这条断言判的是
-    # 夹具与执行的**同一份事实**。
-    assert handler_pool.received == [handler_runner.inner.executor], (
-        f"处理器拿到的池不是执行器那一个（收到 {handler_pool.received!r}、"
-        f"runner.executor={handler_runner.inner.executor!r}）"
-    )
+    # **池的归属（F4 的真判据）**：脱敏这一步（检测 + 落点）必须跑在注入的 CPU 池上。
+    # 判据是**执行期的事实**（`threading.current_thread().name` 带 `CPU_THREAD_PREFIX`），
+    # 不是"夹具把哪个实参传给了构造器"——后者是测试自证、恒真（见 `_CpuThreadProbe`）。
+    _assert_runs_on_cpu_pool(cpu_thread_probe.detector_names, cpu_thread_probe.sink_names)
     handed_to_provider = spy_provider.calls[0]["image_key"]
     assert handed_to_provider != IMAGE_KEY_OK, (
         "Provider 拿到的是**原图**的键：脱敏阶段被跳过（合规红线 D4 / R-03）"
     )
     assert handed_to_provider == f"{SINK_KEY_PREFIX}{task_id}", (
         f"Provider 拿到的键 {handed_to_provider!r} 既不是原图键、也不是本任务脱敏后的键"
         f"（期望 {SINK_KEY_PREFIX}{task_id}）：脱敏结果可能串到了别的任务上"
     )
-    assert sink.fetch(image_key=handed_to_provider) != _png_with_declared_region(DECLARATION), (
-        "脱敏输出与输入字节相同：遮盖没有真的发生"
-    )
+    assert cpu_thread_probe.sink.fetch(
+        image_key=handed_to_provider
+    ) != _png_with_declared_region(DECLARATION), "脱敏输出与输入字节相同：遮盖没有真的发生"


 # ---------------------------------------------------------------------------
 # ② 5.1 的验收句逐字：脱敏失败时 Provider **未被调用**
 # ---------------------------------------------------------------------------
 async def test_provider_is_never_called_when_desensitization_fails(
     api_client: TestClient,
     sandbox_engine: Engine,
     clock: _FakeClock,
 ) -> None:
@@ -910,33 +1051,43 @@ def test_needs_manual_review_judgment_has_discriminating_power() -> None:

     | 输入 | 被测判据 | 真值 |
     |---|---|---|
     | `category_match=True` + `confidence=0.5` | 低置信度 | `True` |
     | `category_match=True` + `confidence=0.99` | 低置信度（不触发） | `False` |
     | `category_match=False` + `confidence=0.99` | 类目降级 | `True` |

     这三格合起来才把两条判据**都**钉住。断言对象是**被测的真实现**
     （同一个函数对象 + `inspect.getsource` 取的**真源码**做内存变异），
     阳性对照是三格的真值——都由本用例当场算出，不读被测模块的常量。
+
+    ## 修复轮 1（R25）之后本用例的输入
+
+    第三个参数由 `settings` 换成**当次阈值快照** `thresholds`（`{high, medium}`）。
+    三格的语义不变（本用例给的快照就是现场配置的那两个值），故期望值逐字不变——
+    但"阈值从哪来"这件事已经改由 `test_manual_review_follows_the_task_snapshot_…`
+    与 `test_handler_carries_the_frozen_snapshot_…` 两条判据承担。
     """

     settings = get_settings()
+    thresholds = confidence_thresholds(
+        high=float(settings.confidence_high), medium=float(settings.confidence_medium)
+    )
     cases: tuple[tuple[bool, float], ...] = ((True, 0.5), (True, 0.99), (False, 0.99))
     expected = (True, False, True)

     def verdicts(impl: Any) -> tuple[bool, ...]:
         return tuple(
             bool(
                 impl(
                     [{"fieldName": "有效期至", "value": "2027-01-01", "confidence": confidence}],
                     category_match=category_match,
-                    settings=settings,
+                    thresholds=thresholds,
                 )
             )
             for category_match, confidence in cases
         )

     original = verdicts(_needs_manual_review)
     assert original == expected, (
         f"阳性对照不成立：原实现在 {cases} 上给出 {original}（期望 {expected}）——"
         f"三格分别对应『低置信度转人工』『高置信度不转』『类目降级转人工』"
     )
@@ -970,10 +1121,653 @@ def test_needs_manual_review_judgment_has_discriminating_power() -> None:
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
+
+
+# ---------------------------------------------------------------------------
+# ⑥ 修复轮 1 的共用件：内存变异助手
+# ---------------------------------------------------------------------------
+def _mutant_namespace(
+    mutations: Sequence[tuple[Any, tuple[tuple[str, str], ...]]],
+    *,
+    extra_names: Mapping[str, Any] | None = None,
+) -> dict[str, Any]:
+    """把若干**真函数/真类**的源码在内存里改若干处，exec 进同一个命名空间后返回它。
+
+    **为什么返回命名空间而不是单个对象**：一次退化常常要同时打掉两处，而变异体之间
+    必须**互相引用**才算真的那次退化——例如"快照缺失时的处置"依赖"读快照"那个辅助函数，
+    分别 exec 会让变异体各自拿到**原实现**，于是"变异没生效"却看起来是全绿的。
+    共用同一个 `globals` 才复现真实退化。
+
+    `extra_names` 只为补**变异体新引入的名字**（例如它改读 `get_settings()`）；
+    真实现从不需要它们——那是"变异体多出来的依赖"，故在这里显式登记、不污染生产路径。
+
+    与 `test_main_assembly.py::_mutant_main` / `test_task_runner.py::_mutant_runner_class`
+    同一取向：MUST NOT「改 `src/` + `finally` 还原」——那条路一旦被打断就把变异体留在
+    工作树里。每条锚点都断言"在真源码里**恰好**出现 1 次"，否则自证的前提不成立。
+    """
+    namespace: dict[str, Any] = dict(vars(ocr_service_module))
+    namespace["__name__"] = "dsh_mutant_ocr_service"
+    if extra_names is not None:
+        namespace.update(extra_names)
+    for target, patches in mutations:
+        source = inspect.getsource(target)
+        for anchor, replacement in patches:
+            count = source.count(anchor)
+            assert count == 1, (
+                f"变异锚点在 {target.__name__} 的真源码里出现 {count} 次（要求恰好 1 次）："
+                f"{anchor!r}——锚点漂了就必须先修锚点，MUST NOT 让它静默变成『什么都没变』"
+            )
+            source = source.replace(anchor, replacement)
+        exec(
+            compile("from __future__ import annotations\n" + source, "<mutant>", "exec"),
+            namespace,
+        )
+        assert namespace[target.__name__] is not target, (
+            f"{target.__name__} 的变异体与原对象还是同一个：自证的前提不成立"
+        )
+    return namespace
+
+
+# ---------------------------------------------------------------------------
+# ⑦ 修复轮 1 · F4：池归属的**真判据**（线程名）与它的退化变异
+# ---------------------------------------------------------------------------
+async def test_pool_attribution_criterion_discriminates(
+    api_client: TestClient, clock: _FakeClock
+) -> None:
+    """**F4 的判别力自证**：把真源码的池选择换成 starlette 默认线程池 ⇒ 判据必须红。
+
+    评审者的原始探针（`%TEMP%` 里的 pytest 插件）就是这么做的：把 `_desensitize` 改走
+    `starlette.concurrency.run_in_threadpool`（= 进程共享的默认线程池，工单 §Step 3
+    逐字禁止的形态），`test_ocr_pipeline.py` 当时仍然 **9 passed** ⇒ 池归属没有判据。
+    本条用**内存变异**复现同一个退化，并断言判据 `_assert_runs_on_cpu_pool` 会红。
+
+    三段缺一不可：
+
+    1. **前提自证**：`CPU_THREAD_PREFIX` 描述的确实是 `cpu_pool()` 建出来的线程名
+       （真工厂现跑一次）——否则"名字带前缀"这条判据可能从头就是错的；
+    2. **阴性对照**：判据对不带前缀的线程名必须抛错（排除"恒真断言"）；
+    3. **退化变异**：变异体那一轮确实跑完了脱敏（观测非空），但判据仍然红
+       ——红的成因只能是"池不对"。
+    """
+    pool = cpu_pool(max_workers=1)
+    try:
+        real_name = await asyncio.get_running_loop().run_in_executor(
+            pool, lambda: threading.current_thread().name
+        )
+    finally:
+        pool.shutdown(wait=False)
+    assert real_name.startswith(CPU_THREAD_PREFIX), (
+        f"`cpu_pool()` 建出来的线程名是 {real_name!r}，不带 {CPU_THREAD_PREFIX!r}："
+        f"本判据的前提（前缀描述 CPU 池）不成立"
+    )
+
+    with pytest.raises(AssertionError, match="CPU 池前缀"):
+        _assert_runs_on_cpu_pool(["MainThread"], ["MainThread"])
+
+    mutant = _mutant_namespace(
+        [
+            (
+                OcrTaskHandler,
+                (
+                    (
+                        "                run_cpu_bound(\n",
+                        "                run_in_threadpool(\n",
+                    ),
+                    ("                    executor=self._cpu_pool,\n", ""),
+                ),
+            )
+        ]
+    )[OcrTaskHandler.__name__]
+
+    probe = _CpuThreadProbe()
+    rig = _make_rig(
+        api_client,
+        provider=SpyOcrProvider(MockOcrProvider()),
+        source=_new_source(declaration=DECLARATION),
+        sink=probe.sink,
+        detector=probe.detector,
+        handler_cls=mutant,
+    )
+    try:
+        _submit(api_client, image_key=IMAGE_KEY_OK)
+        await _drive_one(rig)
+    finally:
+        await rig.close()
+
+    assert probe.detector_names and probe.sink_names, (
+        f"变异体那一轮没有观测到脱敏执行（检测 {probe.detector_names}、"
+        f"落点 {probe.sink_names}）：红的原因就不是「池不对」，本自证不成立"
+    )
+    with pytest.raises(AssertionError, match="CPU 池前缀"):
+        _assert_runs_on_cpu_pool(probe.detector_names, probe.sink_names)
+
+
+# ---------------------------------------------------------------------------
+# ⑧ 修复轮 1 · F5：脱敏那一步的**显式等待上界**（超时 ⇒ 4003，不是 5002）
+# ---------------------------------------------------------------------------
+#: 注入给处理器的脱敏等待上界（秒）。取小值是为了让判据**有界**：真实现必须在它到点时
+#: 就放弃等待，而不是等下面那个卡住的检测器自己放开。
+_DESENSITIZE_TIMEOUT_S = 0.05
+
+#: 卡住那一步的自带上界（秒）。它**不是**"测试等一下再断言"，而是"这一步很慢"的模拟：
+#: 上界一到，检测器正常返回，故 MUST NOT 留下永远卡住的线程（CPU 池是有界的）。
+_BLOCK_S = 0.3
+
+#: 脱敏超时的 `reason` 字面量（裁定 R2 的"失败/超时 ⇒ 4003"在成因层面的判别依据）。
+#: **刻意写成字面量**，不从被测模块 import 常量再断言它——那是"断言对象是测试自己写的
+#: 代码"的形态，本组已抓出多条这种恒真假绿（`RETRY_SUGGESTION` 同款处理）。
+DESENSITIZE_TIMEOUT_REASON = "desensitize-timeout"
+
+
+class _HangingDetector:
+    """`detect()` 阻塞到一个**有上界的**等待（模拟"卡住的 CPU 活"）。
+
+    为什么不用 `time.sleep` / `asyncio.sleep`：本组纪律是测试里 MUST NOT 有任意 sleep；
+    这里的等待有**硬上界**（`block_s`），一到就正常返回一个合法遮盖区域，让下游能走到底。
+    它模拟的是"这一步很慢"，不是"测试等一下再断言"。
+    """
+
+    def __init__(self, *, block_s: float) -> None:
+        self._block_s = block_s
+        self.release = threading.Event()
+
+    def detect(self, *, image: bytes) -> tuple[RedactionRegion, ...]:
+        self.release.wait(timeout=self._block_s)
+        return (RedactionRegion(kind="face", x=2, y=2, width=5, height=5),)
+
+
+def _assert_desensitize_timeout_is_4003(
+    failure: AiCoreError | None, provider_calls: Sequence[Any]
+) -> None:
+    """**F5 的判据本体**：脱敏等待超界 ⇒ `4003`（reason 可分辨）且**没有外发**。
+
+    三条断言对应三件事：
+
+    1. **未外发**（D4 / R-03）：超时后 MUST NOT 调通道——"没完成脱敏就外发"是红线；
+    2. **失败被看见**：一个"超时后继续跑/静默吞掉"的实现连异常都没有；
+    3. **码与成因可分辨**：`4003`（不是任务级的 `5002`），且 `reason` 是脱敏超时那一档
+       ——裁定 R14 要求同码不同因在日志/字段层面分得出来。
+    """
+    assert provider_calls == [], (
+        f"脱敏超时却调用了 Provider（{list(provider_calls)}）——违反 D4/R-03："
+        f"未完成脱敏的图像 MUST NOT 外发"
+    )
+    assert failure is not None, (
+        "脱敏卡住时处理器没有抛出任何 `AiCoreError`：超时被静默吞掉了"
+        "（那种实现会把『这一次没成』说成『正常完成』）"
+    )
+    assert failure.code == CHANNEL_FAILURE_CODE, (
+        f"脱敏超时的终码应为 {CHANNEL_FAILURE_CODE}（裁定 R2 的『失败/超时一律 4003』），"
+        f"实际 {failure.code}——`5002` 说明超时是任务级护栏给的，脱敏那一步没有自己的上界"
+    )
+    assert getattr(failure, "reason", None) == DESENSITIZE_TIMEOUT_REASON, (
+        f"脱敏超时的 reason 应为 {DESENSITIZE_TIMEOUT_REASON!r}，"
+        f"实际 {getattr(failure, 'reason', None)!r}：同码 4003 的成因必须可分辨（R14）"
+    )
+
+
+async def _drive_with_hanging_desensitize(
+    api_client: TestClient, *, handler_cls: type[OcrTaskHandler] = OcrTaskHandler
+) -> tuple[AiCoreError | None, SpyOcrProvider]:
+    """跑一条完整链路，其中"脱敏"这一步会被卡住 `_BLOCK_S`（上界见 `_HangingDetector`）。
+
+    注入的 `desensitize_timeout_s` 刻意**远小于**卡住时长，于是"有没有等待上界"这件事
+    直接决定这一轮的结局：有上界 ⇒ `4003`（超时那条）；没有 ⇒ 等到卡住的那一步自己放开。
+    """
+    assert _DESENSITIZE_TIMEOUT_S < _BLOCK_S, (
+        f"判据前提不成立：注入的上界 {_DESENSITIZE_TIMEOUT_S}s 不小于卡住时长 {_BLOCK_S}s"
+    )
+    detector = _HangingDetector(block_s=_BLOCK_S)
+    provider = SpyOcrProvider(MockOcrProvider())
+    settings = api_client.app.state.settings.model_copy(
+        update={"desensitize_timeout_s": _DESENSITIZE_TIMEOUT_S}
+    )
+    rig = _make_rig(
+        api_client,
+        provider=provider,
+        source=_new_source(declaration=DECLARATION),
+        sink=InProcessImageSink(),
+        detector=detector,
+        settings=settings,
+        handler_cls=handler_cls,
+    )
+    try:
+        _submit(api_client, image_key=IMAGE_KEY_OK)
+        await _drive_one(rig)
+    finally:
+        # 让被卡住的线程收尾：判据已经断言完"我们不再等它"，但 MUST NOT 留一个永远卡住的
+        # 线程（池有界，卡住会一直占着并发额度）。
+        detector.release.set()
+        await rig.close()
+    return _RecordingRunner.failure, provider
+
+
+async def test_desensitize_timeout_becomes_4003_with_reason(
+    api_client: TestClient, clock: _FakeClock
+) -> None:
+    """**F5**：脱敏那一步由 `asyncio.wait_for` 按 `Settings.desensitize_timeout_s` 收口，
+    超界 ⇒ `4003`（`reason=desensitize-timeout`），**不是**任务级的 `5002`。
+
+    修复前的形态（评审实测）：`run_cpu_bound` 的签名里**没有** timeout 参数，
+    `desensitize_timeout_s` 只被 `timeout_s()` 的 `max()` 吃掉 ⇒ 代码里那句
+    "失败/超时一律 `4003`" **不成立**：脱敏卡死只能等任务级超时，运维看到的是 `5002`。
+
+    ## 诚实边界（本条**不**证明的事）
+
+    超时只取消"等待"：`desensitize` 跑在线程池的线程上，Python 无法安全强杀线程，
+    那个线程会跑到结束（产出一律被丢弃）。本判据钉的是"我们不再等它、并且已经拒绝外发"，
+    MUST NOT 被读成"超时后计算已停止"（实现侧的 docstring 与本文件都逐字登记了这条）。
+    """
+    failure, provider = await _drive_with_hanging_desensitize(api_client)
+
+    _assert_desensitize_timeout_is_4003(failure, provider.calls)
+
+
+async def test_desensitize_timeout_criterion_discriminates(
+    api_client: TestClient, clock: _FakeClock
+) -> None:
+    """**F5 的判别力自证**：把真源码的等待上界换成 `None`（= 没有上界）⇒ 判据必须红。
+
+    变异体是同一个真实现的退化版本（文件从不被写）：它照样把脱敏放到注入的池里、
+    照样能跑通全链路 ⇒ 它会在卡住的那一步自己放开之后**成功**。于是"超时 ⇒ 4003"
+    这条判据不可能再被满足——这正是修复前那个形态。
+    """
+    mutant = _mutant_namespace(
+        [
+            (
+                OcrTaskHandler,
+                (("                timeout=bound_s,\n", "                timeout=None,\n"),),
+            )
+        ]
+    )[OcrTaskHandler.__name__]
+
+    failure, provider = await _drive_with_hanging_desensitize(api_client, handler_cls=mutant)
+
+    assert provider.calls, (
+        "变异体（没有等待上界）那一轮没有调用 Provider：那说明红的原因不是"
+        "「上界被拿掉」，本自证不成立"
+    )
+    # 判据的第一条（未外发）会先响——"没有上界 ⇒ 等到脱敏跑完 ⇒ 原图之外的东西被外发"
+    # 正是 F5 最重的后果。故 match 同时接受判据的两种失败形态，但**必须**是这两条之一
+    # （不接受"因为别的原因抛错"）。
+    with pytest.raises(AssertionError, match=r"脱敏超时却调用了 Provider|没有抛出任何"):
+        _assert_desensitize_timeout_is_4003(failure, provider.calls)
+
+
+# ---------------------------------------------------------------------------
+# ⑨ 修复轮 1 · F1/R26：任务级超时必须有出处（容得下通道最坏预算 + 脱敏上界）
+# ---------------------------------------------------------------------------
+def _worst_case_channel_budget_s(settings: Settings) -> float:
+    """通道的**最坏预算**（秒）——**从 `provider/guard.py` 现算**，MUST NOT 抄数字。
+
+    预算 = `（重试上限 + 1）` 次尝试 × 单次上界 + 退避合计：
+
+    - 尝试次数与单次上界取 `guard_config_from(settings)`（重试上限来自 `Settings`，
+      单次上界就是 `ai_call_timeout_s`——三个通道实现都逐字 `min(声明值, 它)`）；
+    - 退避序列的**基数与公比不在 `Settings` 里**（`guard_config_from` 的 docstring 逐字：
+      它们是平台已定档的序列，不是部署决策），故从 `GuardConfig` 的**字段默认值**读——
+      仍然不是"把 1s/2s/4s… 抄进测试"。
+
+    期望值一旦抄成常量，`provider/guard.py` 改了重试节奏而这里不跟，判据就会**静默失效**；
+    现算的代价是多 import 一次护栏，收益是"谁改了护栏，谁的那条判据会一起动"。
+    """
+    config = guard_config_from(settings)
+    attempts = config.max_retries + 1
+    backoff = sum(
+        config.backoff_base_s * config.backoff_factor ** (n - 1)
+        for n in range(1, config.max_retries + 1)
+    )
+    return attempts * config.timeout_s + backoff
+
+
+def _assert_task_timeout_covers_channel_budget(timeout_s: float, settings: Settings) -> None:
+    """**F1/R26 的判据本体**：任务级超时 > 通道最坏预算 + 脱敏等待上界。
+
+    为什么必须是**严格大于**：任务级超时是执行器包住整条 `handle` 的那道护栏；
+    一旦它先到点，执行器给的是 `5002`（任务超时），而通道自己的 `4003` **永远没机会**
+    吐出到 `error_code` 上——`tasks.md` 4.11「按 `error_code` 分别计数」的全部意义
+    （把"通道失败"与"依赖超时"分开）就此落空。
+    """
+    budget = _worst_case_channel_budget_s(settings)
+    required = budget + float(settings.desensitize_timeout_s)
+    assert timeout_s > required, (
+        f"任务级超时 {timeout_s}s 不大于「通道最坏预算 {budget}s + 脱敏上界 "
+        f"{settings.desensitize_timeout_s}s = {required}s」：超时会先于通道失败触发，"
+        f"把可分辨的 4003 掩盖成 5002（裁定 R26）"
+    )
+
+
+def test_task_level_timeout_covers_the_worst_case_channel_budget(
+    api_client: TestClient,
+    clock: _FakeClock,
+    source: InMemoryImageSource,
+    standalone_pool: Executor,
+) -> None:
+    """**F1/R26**：`timeout_s()` 取独立定档的 `ocr_task_timeout_s`，且容得下最坏预算。
+
+    修复前的形态：`max(ai_call_timeout_s, desensitize_timeout_s) = 5.0s`，而通道最坏
+    ≈ 61s ⇒ 任何"会被重试"的通道失败都要 ≥31s 才吐出自己的码，任务级 5s 必然先响。
+    这条判据把"借来的值"变成**有出处的约束**：预算从 `provider/guard.py` 现算。
+
+    同时钉住"它随配置变、不是被冻结的常量"：换一个 `ocr_task_timeout_s` 必须立刻反映出来。
+    """
+    settings = api_client.app.state.settings
+    handler = _make_handler(
+        api_client,
+        provider=None,
+        source=source,
+        sink=InProcessImageSink(),
+        pool=standalone_pool,
+    )
+    _assert_task_timeout_covers_channel_budget(handler.timeout_s(), settings)
+
+    other_value = float(settings.ocr_task_timeout_s) + 30.0
+    other = settings.model_copy(update={"ocr_task_timeout_s": other_value})
+    other_handler = _make_handler(
+        api_client,
+        provider=None,
+        source=source,
+        sink=InProcessImageSink(),
+        pool=standalone_pool,
+        settings=other,
+    )
+    assert other_handler.timeout_s() == other_value, (
+        f"换了 `ocr_task_timeout_s={other_value}` 之后 `timeout_s()` 仍是 "
+        f"{other_handler.timeout_s()}：它没有被现读（冻结常量或读了别的字段）"
+    )
+    assert other_handler.timeout_s() != handler.timeout_s()
+
+
+def test_task_level_timeout_criterion_discriminates(
+    api_client: TestClient,
+    clock: _FakeClock,
+    source: InMemoryImageSource,
+    standalone_pool: Executor,
+) -> None:
+    """**F1 的判别力自证**：把 `timeout_s()` 换回旧的 `max(ai_call_…, desensitize_…)`
+    ⇒ 判据必须红（这正是修复前那个"借来的值"）。
+
+    阳性对照在同一个用例里：真实现先通过同一份判据 ⇒ 排除"判据一律抛错"。
+    """
+    settings = api_client.app.state.settings
+    good = _make_handler(
+        api_client,
+        provider=None,
+        source=source,
+        sink=InProcessImageSink(),
+        pool=standalone_pool,
+    )
+    _assert_task_timeout_covers_channel_budget(good.timeout_s(), settings)
+
+    mutant = _mutant_namespace(
+        [
+            (
+                OcrTaskHandler,
+                (
+                    (
+                        "        return float(self._settings.ocr_task_timeout_s)",
+                        "        return max(float(self._settings.ai_call_timeout_s), "
+                        "float(self._settings.desensitize_timeout_s))",
+                    ),
+                ),
+            )
+        ]
+    )[OcrTaskHandler.__name__]
+    bad = _make_handler(
+        api_client,
+        provider=None,
+        source=source,
+        sink=InProcessImageSink(),
+        pool=standalone_pool,
+        handler_cls=mutant,
+    )
+    borrowed = max(
+        float(settings.ai_call_timeout_s), float(settings.desensitize_timeout_s)
+    )
+    assert bad.timeout_s() == borrowed, (
+        f"变异体的 `timeout_s()` 是 {bad.timeout_s()}（期望旧的借用值 {borrowed}）："
+        f"变异没有落在它该落的那一行上，本自证不成立"
+    )
+    with pytest.raises(AssertionError, match="通道最坏预算"):
+        _assert_task_timeout_covers_channel_budget(bad.timeout_s(), settings)
+
+
+# ---------------------------------------------------------------------------
+# ⑩ 修复轮 1 · F2/R25：分级阈值取**当次快照**，不取当前 Settings
+# ---------------------------------------------------------------------------
+#: 两套刻意不同的阈值快照（同一份输入在它们之下必须给出**不同**结论）。
+#: 用 `confidence_thresholds` 造（受理侧冻结快照用的就是它）——键名不是测试自己编的。
+_SNAPSHOT_LOW_BAR = confidence_thresholds(high=0.4, medium=0.3)
+_SNAPSHOT_HIGH_BAR = confidence_thresholds(high=0.9, medium=0.7)
+
+#: 三格共用的字段（置信度 0.5：在两套快照里分别判成 HIGH 与 LOW）。
+_PROBE_FIELDS: list[dict[str, Any]] = [
+    {"fieldName": "有效期至", "value": "2027-01-01", "confidence": 0.5}
+]
+
+
+def _assert_snapshot_drives_the_verdict(with_low_bar: bool, with_high_bar: bool) -> None:
+    """**R25 的判据本体**：同一份输入 + 两套当次阈值快照 ⇒ 结论**跟着快照走**。
+
+    这是"读当次快照"在函数层面的可判定形态：一个忽略 `thresholds` 而读当前配置的实现
+    在两次调用上会给出**同一个**结果，于是本条必红（判别力自证见下一条用例）。
+    """
+    assert with_low_bar is False, (
+        "高阈值快照（0.4/0.3）下 0.5 应判 HIGH ⇒ 不转人工，实际转了："
+        "阈值不是从当次快照来的（或三分的边界被改了）"
+    )
+    assert with_high_bar is True, (
+        "高阈值快照（0.9/0.7）下 0.5 应判 LOW ⇒ 转人工，实际没转："
+        "阈值不是从当次快照来的（或三分的边界被改了）"
+    )
+
+
+def _assert_missing_snapshot_is_manual_review(verdict: bool) -> None:
+    """**R25 缺失分支的判据本体**：快照缺失 ⇒ 转人工（「没有依据」不等于「不需要人工」）。
+
+    日志那一半（WARNING 必须存在）由用例用 `caplog` 判——它需要 pytest 的夹具，
+    故不塞进这个纯函数判据里。
+    """
+    assert verdict is True, (
+        "快照缺失时没有转人工（er.md:40 的兜底）：分级依据缺失 MUST NOT 被当成"
+        "「不需要人工」"
+    )
+
+
+def test_manual_review_follows_the_task_snapshot_not_current_settings() -> None:
+    """**R25**：分级阈值取自**当次快照**（`ai_task.model_meta.thresholds`），不是当前配置。
+
+    `spec.md:128` 要求血缘含「**当次**置信度阈值快照」，目的逐字是"同一任务在任何时候
+    复算都得到同一结论"；读当前配置会让运营改阈值**追溯性地**改变历史结论的含义。
+
+    ## M1 的可观测性边界（如实登记）
+
+    M1 拿不到申报类目 ⇒ `category_match` 恒 `False` ⇒ `needs_manual_review` 恒为真，
+    故这条因果在**端到端链路上观察不到**。本判据因此在函数级判：同一份输入 + 两套快照
+    ⇒ 不同结论（`category_match=True` 把类目那条恒真判据让开），并附退化变异。
+    """
+    with_low = _needs_manual_review(
+        _PROBE_FIELDS, category_match=True, thresholds=_SNAPSHOT_LOW_BAR
+    )
+    with_high = _needs_manual_review(
+        _PROBE_FIELDS, category_match=True, thresholds=_SNAPSHOT_HIGH_BAR
+    )
+    _assert_snapshot_drives_the_verdict(with_low, with_high)
+    assert with_low != with_high, (
+        "两套快照在同一份输入上给出了同一个结论：本判据没有判别力（前提不成立）"
+    )
+
+    # 退化变异：忽略当次快照、改读当前 Settings ⇒ 两套快照必然给出同一个结论 ⇒ 必红。
+    mutant = _mutant_namespace(
+        [
+            (
+                _needs_manual_review,
+                (
+                    (
+                        "    resolved = _snapshot_thresholds(thresholds)",
+                        "    resolved = (float(get_settings().confidence_high), "
+                        "float(get_settings().confidence_medium))",
+                    ),
+                ),
+            )
+        ],
+        extra_names={"get_settings": get_settings},
+    )[_needs_manual_review.__name__]
+    mutant_low = mutant(_PROBE_FIELDS, category_match=True, thresholds=_SNAPSHOT_LOW_BAR)
+    mutant_high = mutant(_PROBE_FIELDS, category_match=True, thresholds=_SNAPSHOT_HIGH_BAR)
+    assert mutant_low == mutant_high, (
+        f"变异体（读当前 Settings）在两套快照上给出了不同结论"
+        f"（{mutant_low}/{mutant_high}）：那说明红的原因不是「没读快照」，本自证不成立"
+    )
+    with pytest.raises(AssertionError, match="当次快照"):
+        _assert_snapshot_drives_the_verdict(mutant_low, mutant_high)
+
+
+def test_missing_thresholds_snapshot_turns_into_manual_review_with_a_warning(
+    caplog: pytest.LogCaptureFixture,
+) -> None:
+    """**R25 的另一半**：快照缺失 ⇒ **显式**转人工 + 一条 WARNING，MUST NOT 静默回落。
+
+    一个"缺失就读当前配置"的实现会让留痕**不可证伪**：没有快照的历史任务用今天的阈值
+    被解释，而现场看不到任何异常（本项目反复出现的"静默漂移"）。故处置是可见的：
+    按 `er.md:40` 兜底转人工 + 日志里一条 WARNING。
+
+    判据读的是**真的日志记录**（`caplog`），不是"某个函数返回了 True"——
+    一个"返回 True 但没有留下任何信号"的实现会在这里红。
+    """
+    fields = [{"fieldName": "有效期至", "value": "2027-01-01", "confidence": 0.99}]
+    with caplog.at_level(logging.WARNING, logger="aicore.service.ocr_service"):
+        verdict = _needs_manual_review(fields, category_match=True, thresholds=None)
+
+    _assert_missing_snapshot_is_manual_review(verdict)
+    assert any(
+        record.name == "aicore.service.ocr_service" and "阈值快照缺失" in record.getMessage()
+        for record in caplog.records
+    ), (
+        f"快照缺失时没有留下 WARNING：{[r.getMessage()[:60] for r in caplog.records]}——"
+        f"静默回落过的实现现场没有任何信号（裁定 R25 要求不许静默）"
+    )
+
+    # 退化变异：缺失时悄悄回落到当前配置 ⇒ 0.99 会判成 HIGH ⇒ 不再转人工 ⇒ 必红。
+    mutant_namespace = _mutant_namespace(
+        [
+            (
+                _snapshot_thresholds,
+                (
+                    (
+                        "    if not isinstance(thresholds, Mapping):\n        return None\n",
+                        "    if not isinstance(thresholds, Mapping):\n"
+                        "        _fallback = get_settings()\n"
+                        "        return (float(_fallback.confidence_high), "
+                        "float(_fallback.confidence_medium))\n",
+                    ),
+                ),
+            ),
+            (_needs_manual_review, ()),
+        ],
+        extra_names={"get_settings": get_settings},
+    )
+    mutant = mutant_namespace[_needs_manual_review.__name__]
+    missing_verdict = mutant(fields, category_match=True, thresholds=None)
+    assert missing_verdict is False, (
+        f"变异体（缺失时回落当前配置）给出 {missing_verdict!r}（期望不转人工）："
+        f"那说明红的成因不是「静默回落」，本自证不成立"
+    )
+    with pytest.raises(AssertionError, match="没有转人工"):
+        _assert_missing_snapshot_is_manual_review(missing_verdict)
+
+
+def _assert_loaded_frozen_snapshot(
+    loaded: tuple[str, str, dict[str, float] | None], *, frozen: Mapping[str, float]
+) -> None:
+    """**R25 的第三格判据本体**：处理器交出的是**行里那份**当次快照。
+
+    `_load_payload` 是"执行期读回快照"的唯一可观测接缝（判决本身在 M1 恒为真，
+    见 `test_manual_review_follows_the_task_snapshot_…` 的边界登记）。
+    """
+    _image_key, _doc_type, thresholds = loaded
+    assert thresholds == dict(frozen), (
+        f"执行期读回的阈值快照是 {thresholds!r}，而受理时冻进 "
+        f"`ai_task.model_meta.thresholds` 的是 {dict(frozen)!r}："
+        f"分级阈值必须取**当次快照**（spec.md:128），MUST NOT 读当前 Settings"
+    )
+
+
+async def test_handler_carries_the_frozen_snapshot_into_the_judgment(
+    api_client: TestClient,
+    clock: _FakeClock,
+    standalone_pool: Executor,
+) -> None:
+    """**R25 的端到端一半**：受理用阈值 A、处理器手上是阈值 B，读回的必须是 **A**。
+
+    ## 为什么判在 `_load_payload` 上（而不是"落库结论"）
+
+    M1 的 `category_match` 恒 `False` ⇒ `needs_manual_review` 恒为真 ⇒
+    "换一套阈值会不会改变落库结论"在端到端链路上**观察不到**（同上一条的边界登记）。
+    故这里判的是**快照的来源**：受理时用现场 `Settings`（A）冻结，处理器却拿到另一套
+    `Settings`（B），此时 `_load_payload` 交出的仍是 A ⇒ 证明它读的是行里的快照。
+
+    退化变异：把 `thresholds_snapshot_of(row.model_meta)` 换成当前 `Settings` 的两个值
+    ⇒ 交出的变成 B ⇒ 同一份判据必红。
+    """
+    frozen_settings = api_client.app.state.settings
+    frozen = confidence_thresholds(
+        high=float(frozen_settings.confidence_high),
+        medium=float(frozen_settings.confidence_medium),
+    )
+    current = frozen_settings.model_copy(
+        update={"confidence_high": 0.2, "confidence_medium": 0.1}
+    )
+    current_thresholds = confidence_thresholds(high=0.2, medium=0.1)
+    assert dict(frozen) != current_thresholds, (
+        "判据前提不成立：受理用的阈值与处理器手上的那套相同，本判据无判别力"
+    )
+
+    task_id = _submit(api_client, image_key=IMAGE_KEY_OK)
+    handler = _make_handler(
+        api_client,
+        provider=None,
+        source=_new_source(declaration=DECLARATION),
+        sink=InProcessImageSink(),
+        pool=standalone_pool,
+        settings=current,
+    )
+    _assert_loaded_frozen_snapshot(handler._load_payload(task_id, SHARD_JULY), frozen=frozen)
+
+    mutant = _mutant_namespace(
+        [
+            (
+                OcrTaskHandler,
+                (
+                    (
+                        "            thresholds = thresholds_snapshot_of(row.model_meta)",
+                        "            thresholds = {'high': self._settings.confidence_high, "
+                        "'medium': self._settings.confidence_medium}",
+                    ),
+                ),
+            )
+        ]
+    )[OcrTaskHandler.__name__]
+    mutant_handler = _make_handler(
+        api_client,
+        provider=None,
+        source=_new_source(declaration=DECLARATION),
+        sink=InProcessImageSink(),
+        pool=standalone_pool,
+        settings=current,
+        handler_cls=mutant,
+    )
+    mutant_loaded = mutant_handler._load_payload(task_id, SHARD_JULY)
+    assert mutant_loaded[2] == current_thresholds, (
+        f"变异体读回的是 {mutant_loaded[2]!r}（期望处理器手上的当前配置 "
+        f"{current_thresholds!r}）：变异没有落在它该落的那一行上，本自证不成立"
+    )
+    with pytest.raises(AssertionError, match="当次快照"):
+        _assert_loaded_frozen_snapshot(mutant_loaded, frozen=frozen)
diff --git a/services/aicore/tests/conftest.py b/services/aicore/tests/conftest.py
index 6f520d4..1199237 100644
--- a/services/aicore/tests/conftest.py
+++ b/services/aicore/tests/conftest.py
@@ -460,21 +460,28 @@ class RunnerHarness:
     （`TaskRunner` 本身仍然没有 `clock` 形参，A9 的裁定未被触碰）。
     """

     def __init__(self, *, runner: TaskRunner, store: Any, locks: Any) -> None:
         self._runner = runner
         self._store = store
         self._locks = locks

     @property
     def inner(self) -> TaskRunner:
-        """夹具持有的真执行器（用例断言"注入的池"与"声明的超时"时用它）。"""
+        """夹具持有的真执行器（排障用：夹具的行为等价于 `run_forever` 的一轮）。
+
+        **F4（Task 3 修复轮 1）之后用例不再用它断言池的归属**：上一版断言
+        `handler_pool.received == [handler_runner.inner.executor]`，那是"测试自证、恒真"
+        （两侧都是夹具自己传的实参）。池归属改由**执行期的事实**判——
+        `tests/api/test_ocr_pipeline.py::_CpuThreadProbe` 记录脱敏那一步的
+        `threading.current_thread().name`，断言它带 `CPU_THREAD_PREFIX`。
+        """
         return self._runner

     @property
     def last_error_code(self) -> str | None:
         """最近一次驱动里处理器抛出的**业务码字符串**（`None` = 没抛 / 没失败）。

         形态是 `str`（`"4003"`）而不是 `int`：`ai_task.error_code` 列是 `String(16)`，
         执行器写回时也是 `str(code)`（`task_runner.py::_handle_failure`），
         字符串口径与落库口径逐字一致，少一层"数字还是字符串"的歧义。

diff --git a/services/aicore/tests/integration/test_main_assembly.py b/services/aicore/tests/integration/test_main_assembly.py
index df0b4bf..13fbe35 100644
--- a/services/aicore/tests/integration/test_main_assembly.py
+++ b/services/aicore/tests/integration/test_main_assembly.py
@@ -364,20 +364,147 @@ def _synthetic_record(message: str, *, level: int = logging.ERROR) -> logging.Lo
         name="aicore.main",
         level=level,
         pathname=str(MAIN_PATH),
         lineno=0,
         msg=message,
         args=(),
         exc_info=None,
     )


+# ---------------------------------------------------------------------------
+# R27（Task 3 修复轮 1）：空图像源 MUST 有 WARNING，且启动 INFO MUST 说清图像源形态
+# ---------------------------------------------------------------------------
+#: `main.py` 装配 `InMemoryImageSource()`（空注册表）之后那条 WARNING 的**独有子串**。
+#:
+#: **必须独有**（F6 的教训：与别处共用的子串等于没有判据）：R27 还要求把原来那条
+#: "ocr 通道=已装配"的 INFO **改准**，改准之后 INFO 里同样出现"进程内替身"字样——
+#: 拿它当子串的话，"把 WARNING 降成 INFO"这个退化照样能被满足。
+_IMAGE_SOURCE_WARNING_SUBSTRING = "真实对象存储未接入"
+
+#: 启动 INFO 里 MUST 出现的那两项（R27：只说"ocr 通道=已装配"会把空源部署说成可用）。
+_INFO_IMAGE_SOURCE_MARKERS = ("图像源=", "进程内替身")
+
+#: 变异模块（`_mutant_main` 造出来的那个）里 `__name__` 的取值——它的日志器名字随之而来。
+_MUTANT_MAIN_LOGGER = "dsh_mutant_main"
+
+
+def _main_log_indexes(
+    records: Sequence[logging.LogRecord], *, level: int, substring: str
+) -> list[int]:
+    """`main` 组合根在**指定级别**上、含指定子串的记录下标（真模块与变异模块都算）。"""
+    return [
+        index
+        for index, record in enumerate(records)
+        if record.name in {"aicore.main", _MUTANT_MAIN_LOGGER}
+        and record.levelno == level
+        and substring in record.getMessage()
+    ]
+
+
+def _assert_image_source_is_flagged(records: Sequence[logging.LogRecord]) -> None:
+    """**R27 的判据本体**：装配进程内替身图像源时 MUST 有一条 **WARNING**（不许静默）。
+
+    R27 逐字：「组合根启动时对『图像源是进程内替身、真实对象存储未接入』记一条 WARNING
+    （不许静默），使运维一眼看到『此刻的 OCR 链路必然在取图处 4003』，而不是当成偶发故障」。
+
+    判据两条一起：**级别是 WARNING**（不是 INFO/DEBUG——那等于没人看得见）且**子串独有**。
+    """
+    hits = _main_log_indexes(
+        records, level=logging.WARNING, substring=_IMAGE_SOURCE_WARNING_SUBSTRING
+    )
+    assert hits, (
+        f"装配 `InMemoryImageSource()`（注册表为空）时没有任何 WARNING（独有子串 "
+        f"{_IMAGE_SOURCE_WARNING_SUBSTRING!r}）：静默不可接受（裁定 R27）——"
+        f"空源不是偶发故障而是 100% 的确定性失败，运维看到『通道已装配』会以为链路可用。"
+        f"实际记录：{[(r.levelname, r.getMessage()[:70]) for r in records]}"
+    )
+
+
+def _assert_info_names_the_image_source(records: Sequence[logging.LogRecord]) -> None:
+    """**R27 的另一半**：启动 INFO MUST 把图像源形态一并说清（原来只说通道，误导）。
+
+    这条钉的是"可读性缺陷"而不是"缺日志"：R27 点破了原 INFO 打"ocr 通道=已装配"，
+    而本部署的图像源是空替身 ⇒ 通道装配成功**不等于**链路可用。
+    """
+    hits = _main_log_indexes(
+        records, level=logging.INFO, substring="任务执行器已启动"
+    )
+    assert hits, "启动 INFO 不存在：本判据失去对象（启动日志被删了？）"
+    message = records[hits[0]].getMessage()
+    for marker in _INFO_IMAGE_SOURCE_MARKERS:
+        assert marker in message, (
+            f"启动 INFO 里没有 {marker!r}：{message!r}——只说『ocr 通道=已装配』会把"
+            f"空源部署说成可用（裁定 R27 要求把这条 INFO 改准）"
+        )
+
+
+def test_empty_in_memory_image_source_is_flagged_on_startup(
+    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
+) -> None:
+    """**R27**：`env=dev` 装配空图像源 ⇒ 一条 WARNING + 一条说清图像源的 INFO。
+
+    评审实测（修复前）：`main.py` 全文只有 3×error + 1×info、**零 WARNING**，
+    而那条 INFO 会打出"ocr 通道=已装配"——运维据此认为 OCR 链路可用，
+    实际每一次真实提交都在 `source.fetch` 处 `4003`。
+    """
+    with (
+        caplog.at_level(logging.INFO),
+        _lifespan_app(monkeypatch, env="dev") as (_app, client),
+    ):
+        # 推进事件循环：装配发生在 lifespan 里，`/health` 是最便宜的推进手段。
+        assert client.get("/health").status_code == 200
+
+    _assert_image_source_is_flagged(caplog.records)
+    _assert_info_names_the_image_source(caplog.records)
+
+
+def test_image_source_warning_criterion_discriminates(
+    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
+) -> None:
+    """**R27 的判别力自证**：把那条 WARNING 降级成 INFO ⇒ 同一份判据**必须变红**。
+
+    内存变异（**文件从不被写**）：只把那一次调用的级别从 `warning` 改成 `info`，
+    消息与位置逐字不变——这正是"顺手降级"的退化形态（代码里那行还在，人读代码时看不出
+    问题，但采集侧按级别过滤之后就什么都不剩了）。
+
+    两段一起断言：① 判据变红且红的是"没有任何 WARNING"；② 那条记录**确实存在**
+    （只是级别错了）——排除"因为什么都没跑到"这种红。
+    """
+    with (
+        caplog.at_level(logging.INFO),
+        _mutant_main(
+            (
+                '        _logger.warning(\n            "图像源是**进程内替身**',
+                '        _logger.info(\n            "图像源是**进程内替身**',
+            )
+        ) as mutant,
+        _lifespan_app(monkeypatch, env="dev", mutant=mutant) as (_app, client),
+    ):
+        assert client.get("/health").status_code == 200
+
+    emitted = [
+        record
+        for record in caplog.records
+        if _IMAGE_SOURCE_WARNING_SUBSTRING in record.getMessage()
+    ]
+    assert emitted, (
+        "变异体连这条记录都没有：那说明红的原因不是「级别被降级」，本自证不成立"
+    )
+    assert all(record.levelno == logging.INFO for record in emitted), (
+        f"变异体的那条记录级别不是 INFO（{[(r.levelname) for r in emitted]}）："
+        f"变异没有落在它该落的那一行上"
+    )
+    with pytest.raises(AssertionError, match="没有任何 WARNING"):
+        _assert_image_source_is_flagged(caplog.records)
+
+
 def test_death_log_criterion_discriminates() -> None:
     """**F6 的判别力自证**：只含"关停收尾"那条日志的序列，喂给同一助手**必须判红**。

     这正是复核者用来证明"断言是空的"那个实验的离线版本：删掉
     `add_done_callback(_log_runner_death)` 之后，记录序列里**只剩**关停收尾那一行
     （因为 `main.py` 的关停块自己也会记一条）。第一版的断言用共享子串 `"异常退出"`，
     于是它照样通过。

     本用例断言两件事：
     1. 合成序列（只有关停收尾）⇒ 助手抛 `AssertionError`（**能判红**）；
diff --git a/services/aicore/tests/unit/test_config.py b/services/aicore/tests/unit/test_config.py
index 17ae33b..7c01ced 100644
--- a/services/aicore/tests/unit/test_config.py
+++ b/services/aicore/tests/unit/test_config.py
@@ -70,20 +70,23 @@ EXPECTED_FIELDS = frozenset(
         "circuit_error_ratio",
         "circuit_cooldown_s",
         # Task 4.10 的置信度分级两项（`er.md:301` 已定档 0.9 / 0.7，可配）。
         "confidence_high",
         "confidence_medium",
         # Task 2（计划 5.1）的脱敏等待上界：文档未规定数字，故与 4.3 的四项护栏同档
         # （有默认值、可覆盖、可标定）。
         "desensitize_timeout_s",
         # 计划 5.4（Task 4）的证照有效期预警阈值：裁定 R4 定档初值 30 天，可配。
         "cert_expiring_days",
+        # Task 3 修复轮 1（裁定 R26）的 OCR 任务级超时：独立定档（默认 90.0s，可覆盖），
+        # 取代"从 `ai_call_timeout_s` 借用"的旧口径——后者小于通道最坏预算，会掩盖 4003。
+        "ocr_task_timeout_s",
     }
 )

 # 必填字段：MUST NOT 给默认值（硬规则 1）。
 # 连接池两项（Task 3.4）在列：容量是**部署决策**，给默认值等于替运维做决定，
 # 且「以为配了其实没配」会表现为连接耗尽——故与其它必填项同一档。
 # 只读地址两项**刻意不在列**：它们是可选能力（None = 没有独立从库），
 # 若定为必填，任何单实例环境都得把主库地址再写一遍——那是形式主义而非安全。
 REQUIRED_FIELDS = (
     "mysql_host",
@@ -248,20 +251,53 @@ def test_defaults_are_applied_when_only_required_values_given(
     assert settings.budget_alert_ratio == 0.8
     assert settings.budget_degrade_ratio == 1.0
     assert settings.concurrency_limit == 4
     assert settings.lease_ms == 30000
     assert settings.max_retries == 3
     # Task 4.10：置信度分级阈值走 `er.md:301` 的已定档值（0.9 / 0.7）。
     assert settings.confidence_high == 0.9
     assert settings.confidence_medium == 0.7
     # 计划 5.4（Task 4）：证照有效期预警窗口的定档初值 30 天（裁定 R4）。
     assert settings.cert_expiring_days == 30
+    # Task 3 修复轮 1（裁定 R26）：OCR 任务级超时的定档初值 90.0s。
+    assert settings.ocr_task_timeout_s == 90.0
+
+
+def test_ocr_task_timeout_setting_is_registered_and_positive(
+    monkeypatch: pytest.MonkeyPatch,
+) -> None:
+    """裁定 R26 的新配置项 `ocr_task_timeout_s`：默认 90.0、可覆盖、非正取值被拒。
+
+    判据取**构造行为**（`Settings(...)` 真的抛 `ValidationError`）而不是读 `Field(gt=0)`
+    那行字：把 `gt=0` 删掉时，只有行为判据会红（与 `desensitize_timeout_s` 同一取向）。
+
+    **它为什么必须存在**：此前任务级超时是从单次调用超时借来的 `max(5.0, 3.0)`，
+    小于通道最坏预算（默认 ≈ 61s）⇒ 任务级超时先响、`4003` 被 `5002` 掩盖。
+    "这个值与最坏预算的关系"由 `tests/api/test_ocr_pipeline.py` 的判据从
+    `provider/guard.py` 现算后断言；本条只钉"旋钮存在、默认值有出处、非法取值被拒"。
+    """
+    field = Settings.model_fields["ocr_task_timeout_s"]
+    assert field.default == 90.0, (
+        f"默认值应为 90.0（R26：≥ 通道最坏预算 61s + 脱敏上界 3s + 余量），实际 {field.default}"
+    )
+    assert not field.is_required(), "可标定项必须有默认值，否则每个部署都被迫写一个数"
+
+    assert build_settings(monkeypatch, ocr_task_timeout_s=0.0001).ocr_task_timeout_s == 0.0001, (
+        "合法取值必须可覆盖默认值"
+    )
+    for bad in (0, -1.0):
+        with pytest.raises(ValidationError) as excinfo:
+            build_settings(monkeypatch, ocr_task_timeout_s=bad)
+        assert [err["loc"] for err in excinfo.value.errors()] == [("ocr_task_timeout_s",)], (
+            f"{bad!r} 必须是**字段级**错误并点名该字段：0 或负数等于关掉/立刻超时，"
+            f"正常任务会被全部判超时（5002）"
+        )


 def test_cert_expiring_days_is_configurable_and_rejects_negative_values(
     monkeypatch: pytest.MonkeyPatch,
 ) -> None:
     """计划 5.4 的预警阈值：可从环境覆盖、`0` 合法（关掉提前预警）、负值字段级拒绝。

     为什么要专门守负值：`ocr_match.evaluate_match` 是纯函数、不读配置，
     配置层是**唯一**能拦住「预警带为负」的地方。漏拦的后果不是报错而是
     一段没有意义的窗口（负带为空），而运营以为自己配了「提前 N 天预警」。
@@ -435,20 +471,23 @@ INVALID_BOUNDS: tuple[tuple[str, object], ...] = (
     ("budget_alert_ratio", 0),
     ("budget_alert_ratio", 1.5),
     ("budget_degrade_ratio", 0),
     ("budget_degrade_ratio", 1.5),
     ("concurrency_limit", 0),
     ("lease_ms", 0),
     ("max_retries", -1),
     # Task 2（计划 5.1）：脱敏等待上界 `gt=0` —— 0 与负数都必须被字段级拒绝。
     ("desensitize_timeout_s", 0),
     ("desensitize_timeout_s", -1.0),
+    # Task 3 修复轮 1（裁定 R26）：任务级超时同样 `gt=0` —— 0 等价于"立刻超时"。
+    ("ocr_task_timeout_s", 0),
+    ("ocr_task_timeout_s", -1.0),
     ("internal_token", ""),
 )


 @pytest.mark.parametrize(("field", "value"), INVALID_BOUNDS)
 def test_invalid_bound_values_are_rejected(
     monkeypatch: pytest.MonkeyPatch, field: str, value: object
 ) -> None:
     """越界值必须在字段级被拒绝，且错误 loc 指向该字段。"""
     with pytest.raises(ValidationError) as excinfo:
@@ -474,20 +513,22 @@ VALID_BOUNDS: tuple[tuple[str, object], ...] = (
     ("daily_quota_per_account", 1),
     ("daily_budget_total", 1),
     ("budget_alert_ratio", 0.0001),
     ("budget_alert_ratio", 0.9999),
     ("budget_degrade_ratio", 1.0),
     ("concurrency_limit", 1),
     ("lease_ms", 1),
     ("max_retries", 0),
     # 严格大于 0：最小的合法取值（`gt` 而非 `ge`，故 0 不在合法侧、由上面的用例守着）。
     ("desensitize_timeout_s", 0.0001),
+    # 同上：R26 的任务级超时也是 `gt`，故 0 不在合法侧。
+    ("ocr_task_timeout_s", 0.0001),
     ("internal_token", "x"),
 )


 @pytest.mark.parametrize(("field", "value"), VALID_BOUNDS)
 def test_boundary_values_are_accepted(
     monkeypatch: pytest.MonkeyPatch, field: str, value: object
 ) -> None:
     """边界值必须被接受——防止把 `ge`/`le` 写成 `gt`/`lt` 这类「偏严」错误。

diff --git a/services/aicore/tests/unit/test_task_registry.py b/services/aicore/tests/unit/test_task_registry.py
index 5cb208d..4bb9470 100644
--- a/services/aicore/tests/unit/test_task_registry.py
+++ b/services/aicore/tests/unit/test_task_registry.py
@@ -42,20 +42,21 @@ import sys
 from collections.abc import Mapping
 from dataclasses import FrozenInstanceError, is_dataclass
 from pathlib import Path

 import pytest
 import yaml

 from aicore.core.config import Settings, get_settings
 from aicore.core.errors import PARAM_VALUE_CODE, ParamError
 from aicore.service.task.registry import (
+    _TIMEOUT_FIELD_BY_TYPE,
     REGISTRY,
     TaskPolicy,
     assert_submittable,
     get_policy,
     registered_types,
 )

 PROJECT_ROOT = Path(__file__).resolve().parents[2]
 DOCS = PROJECT_ROOT / "docs"
 SRC = PROJECT_ROOT / "src" / "aicore"
@@ -443,29 +444,35 @@ def test_openapi_schema_parser_is_discriminating() -> None:
         parse_openapi_schema_names("openapi: 3.0.0\n")


 # ---------------------------------------------------------------------------
 # §4.4-4.6 get_policy
 # ---------------------------------------------------------------------------


 @pytest.mark.parametrize("task_type", sorted(REGISTRY))
 def test_get_policy_returns_the_registered_policy(task_type: str) -> None:
-    """§4.4 `get_policy` 对四个已注册类型各返回对应策略（非超时字段逐条等于表项）。"""
+    """§4.4 `get_policy` 对四个已注册类型各返回对应策略（非超时字段逐条等于表项）。
+
+    `timeout_s` **按类型分别断言**（Task 3 修复轮 1 / 裁定 R26）：已实现类型取独立定档的
+    `ocr_task_timeout_s`，预留位仍借用 `ai_call_timeout_s`——逐条见
+    `test_timeout_s_is_read_live_from_settings_not_a_frozen_constant`。
+    """
     policy = get_policy(task_type)
     declared = REGISTRY[task_type]
     assert policy.task_type == task_type
     assert policy.result_schema == declared.result_schema
     assert policy.retryable is declared.retryable
     assert policy.implemented is declared.implemented
     assert policy.handler_ref == declared.handler_ref
-    assert policy.timeout_s == get_settings().ai_call_timeout_s
+    expected_field = _TIMEOUT_FIELD_BY_TYPE.get(task_type, "ai_call_timeout_s")
+    assert policy.timeout_s == getattr(get_settings(), expected_field)


 @pytest.mark.parametrize("task_type", ["NOPE", "ocr", "vision_review"])
 def test_get_policy_unknown_type_raises_1003_naming_the_type(task_type: str) -> None:
     """§4.5 未注册类型 → `ParamError`，`code == 1003`，且消息里**含**该类型。

     刻意带上大小写不同的 `ocr` / `vision_review`：enum 是大小写敏感的封闭集合，
     「顺手 lower() 一下再查表」那种归一化回落必须同样失败。
     """
     with pytest.raises(ParamError) as excinfo:
@@ -550,43 +557,84 @@ def test_registered_types_equals_registry_keys() -> None:


 # ---------------------------------------------------------------------------
 # §4.11 超时现读
 # ---------------------------------------------------------------------------


 def test_timeout_s_is_read_live_from_settings_not_a_frozen_constant() -> None:
     """§4.11 `timeout_s` 从 `Settings` **现读**，不是被冻结的模块常量。

-    `timeout_s` 是**从调用级超时借用**的值，不是独立定档的任务超时（出处与取舍见
-    `registry.py` 模块 docstring：任务级超时理论上应 ≥ 一次调用（含重试），但 design.md
-    与 er.md 都没给该数值，故借用一个有出处的值并显式标注它是借用）。
+    ## Task 3 修复轮 1（裁定 R26）后的口径
+
+    - **`OCR`（M1 唯一已实现类型）取独立定档的 `ocr_task_timeout_s`**：它自己的任务级
+      超时，不再是从单次调用超时借来的值（借用值默认 5.0s < 通道最坏预算 ≈ 61s ⇒
+      会先于通道失败触发，把可分辨的 `4003` 掩盖成 `5002`）；
+    - **三个预留位继续借用 `ai_call_timeout_s`**：它们没有处理器、没有独立口径可定档。

     判别力：两个注入值刻意不同（`X1 != X2`）。若 `timeout_s` 是冻结常量，两次取值必然相同，
     而同一个值不可能同时等于 `X1` 与 `X2`——故这组断言不可能恒真。
     """
     default = float(Settings.model_fields["ai_call_timeout_s"].default)
     first_value = default + 1.5
     second_value = default + 3.75
     assert first_value != second_value

-    first = get_policy("OCR", settings=Settings(ai_call_timeout_s=first_value))
-    second = get_policy("OCR", settings=Settings(ai_call_timeout_s=second_value))
-    assert first.timeout_s == first_value
-    assert second.timeout_s == second_value
+    ocr_default = float(Settings.model_fields["ocr_task_timeout_s"].default)
+    ocr_first = ocr_default + 11.0
+    ocr_second = ocr_default + 22.0
+    assert ocr_first != ocr_second
+
+    # ① 已实现类型：现读 `ocr_task_timeout_s`
+    first = get_policy("OCR", settings=Settings(ocr_task_timeout_s=ocr_first))
+    second = get_policy("OCR", settings=Settings(ocr_task_timeout_s=ocr_second))
+    assert first.timeout_s == ocr_first
+    assert second.timeout_s == ocr_second
     assert first.timeout_s != second.timeout_s
+    assert get_policy("OCR").timeout_s == get_settings().ocr_task_timeout_s

-    # 默认路径（不注入）同样现读进程配置，而不是回落到行内快照
-    assert get_policy("OCR").timeout_s == get_settings().ai_call_timeout_s
-    for task_type in sorted(REGISTRY):
+    # ② 预留位：仍借用 `ai_call_timeout_s`，且同样**现读**
+    reserved = sorted(name for name, policy in REGISTRY.items() if not policy.implemented)
+    assert len(reserved) == 3, f"预留注册位应有 3 个，实际 {reserved}"
+    for task_type in reserved:
         injected = Settings(ai_call_timeout_s=first_value)
         assert get_policy(task_type, settings=injected).timeout_s == first_value
+        changed = Settings(ai_call_timeout_s=second_value)
+        assert get_policy(task_type, settings=changed).timeout_s == second_value
+
+
+def test_every_implemented_type_has_its_own_task_timeout_field() -> None:
+    """**裁定 R26 的收口判据**：已实现类型必须各有独立定档的任务级超时字段。
+
+    这张表（`_TIMEOUT_FIELD_BY_TYPE`）是"哪些类型已经有独立口径"的唯一出处：
+    新实现一个类型却忘了给它定超时，就会静默继续借用**调用级**超时（默认 5.0s < 通道
+    最坏预算）——那正是本轮修掉的那个失效形态。故本判据要求两边**恰好相等**：
+
+    - 键集合 == `implemented=True` 的类型集合；
+    - 每个键指向的字段确实存在于 `Settings`（拼错字段名会在这里红，而不是运行期
+      `getattr` 抛 `AttributeError`）。
+    """
+    implemented = {name for name, policy in REGISTRY.items() if policy.implemented}
+    assert set(_TIMEOUT_FIELD_BY_TYPE) == implemented, (
+        f"独立超时字段表与已实现类型不一致：表里 {sorted(_TIMEOUT_FIELD_BY_TYPE)}、"
+        f"已实现 {sorted(implemented)}——新实现的类型必须显式定档自己的任务级超时"
+    )
+    for task_type, field_name in _TIMEOUT_FIELD_BY_TYPE.items():
+        assert field_name in Settings.model_fields, (
+            f"{task_type} 指向的配置字段 {field_name!r} 不存在于 Settings："
+            f"现读时会 AttributeError（而那是运行期才炸的）"
+        )
+        declared = float(Settings.model_fields[field_name].default)
+        assert REGISTRY[task_type].timeout_s == declared, (
+            f"行内快照 {REGISTRY[task_type].timeout_s} 与字段默认值 {declared} 不一致："
+            f"行内值必须从字段元数据读默认（MUST NOT 写第二处数字）"
+        )


 # ---------------------------------------------------------------------------
 # §4.12 frozen dataclass / 注册表只读
 # ---------------------------------------------------------------------------


 def test_task_policy_is_frozen_and_slotted() -> None:
     """§4.12 `TaskPolicy` 是 frozen dataclass：就地改写抛 `FrozenInstanceError`。


```
