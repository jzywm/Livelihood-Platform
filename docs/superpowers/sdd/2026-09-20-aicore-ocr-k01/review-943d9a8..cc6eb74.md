# Review package 943d9a8..cc6eb74

## Commits

cc6eb74 feat(aicore): 落地 OCR 编排处理器并接上执行器（脱敏前置失败即拒外发）

## Stat

 services/aicore/src/aicore/core/task_runner.py     |  17 +-
 services/aicore/src/aicore/main.py                 |  85 +-
 services/aicore/src/aicore/service/ocr_service.py  | 427 ++++++++-
 .../aicore/tests/api/test_confidence_grading.py    |  45 +-
 services/aicore/tests/api/test_ocr_pipeline.py     | 979 +++++++++++++++++++++
 services/aicore/tests/conftest.py                  | 269 ++++++
 .../aicore/tests/integration/test_main_assembly.py | 148 +++-
 7 files changed, 1923 insertions(+), 47 deletions(-)

## Diff

```diff
diff --git a/services/aicore/src/aicore/core/task_runner.py b/services/aicore/src/aicore/core/task_runner.py
index 0dae3f9..c58a89e 100644
--- a/services/aicore/src/aicore/core/task_runner.py
+++ b/services/aicore/src/aicore/core/task_runner.py
@@ -84,22 +84,24 @@

 注册表（`service/task/registry.py`）给的是 `handler_ref` **字符串位置**，
 **由组合根 `main.py` 解析**：`importlib.import_module(module)` + `getattr(module, attr)`
 → 构造实例 → 以 `Mapping[str, TaskHandler]` 注入本类。
 本模块 MUST NOT import 或 `getattr` 任何具体处理器模块（契约 4：`core` 不得依赖业务层）；
 Task 5.x 交付真实处理器后，组合根多解析一条即可，**本模块零改动**——
 这正是 `design.md:194` 要的「新增一个处理器文件 + 一行注册」的可演进性。

 ### 处理器缺失不是「跳过」，是**装配缺失**（MUST 显式失败）

-M1 的现实是 `handlers` 为空 mapping（`service/ocr_service.py` 仍是空壳，
-见 `task-4.7-brief.md` §2.8）。执行器遇到「没有对应 handler」的任务时：
+**第 5 组 Task 3 起 `handlers` 里已经有 `OCR` 的真处理器**（组合根注入，
+`service/ocr_service.py`）；但"某个类型没有处理器"这条路仍然**可达且必须保留**——
+例如 M2/M3 的预留类型（`VISION_REVIEW` / `KITCHEN_ANOMALY` / `RISK_PREDICT`）
+已登记策略却还没有实现。执行器遇到「没有对应 handler」的任务时：

 - 记 **ERROR** 日志（`design.md:194` 逐字「未注册的类型必须显式失败（而非静默忽略），
   避免告警丢失」的同向取向）；
 - **按失败分流处理**，`error_code` 取 `5000`（`INTERNAL_ERROR_CODE`，内部错误）：
   这是**装配缺失**，既不是通道失败（`4003`）也不是依赖超时（`5002`），
   用那两码会把运维引向「去查通道」，而真正要修的是组合根没解析出处理器；
 - **MUST NOT 静默跳过**（跳过会让任务永远停在 `PROCESSING`，且没有任何告警）；
 - **MUST NOT 让它崩掉整个循环**（一个无法处理的任务不该中断本实例上的其它任务）。

 ## 四、`TaskStore` 是**同步**的，边界在调用点（`run_in_threadpool`）
@@ -270,22 +272,22 @@ SUCCEEDED_PROGRESS: Final = 100

 #: `run_cpu_bound` 返回类型与 `_invoke` 的共用类型变量说明：`_invoke` 用 PEP 695 的
 #: 类型参数语法（`def _invoke[U](...)`，ruff UP047 要求），故这里不需要模块级 `TypeVar`。


 class HandlerNotResolvedError(AiCoreError):
     """任务类型**没有可用处理器**（业务码 `5000`，内部错误）。

     两种成因共用本类（排障要看得出该修哪一处，故 `reason` 由调用方渲染）：

-    - 类型在注册表里、但组合根没把它解析成实例（M1 的现状：`handlers={}`）
-      → 修的是 `main.py` 的装配；
+    - 类型在注册表里、但组合根没把它解析成实例（第 5 组 Task 3 起 `OCR` 已解析；
+      M2/M3 的预留类型仍属这一档）→ 修的是 `main.py` 的装配；
     - 类型**不在注册表**里（库里有一行执行器不认识的类型）
       → 修的是注册表或发布流程。

     ## 为什么是 `5000` 而不是 `1003` / `4003` / `5002`

     `get_policy` 对未注册类型抛 `ParamError(1003)`（枚举或范围非法）——那是**请求参数**语义，
     对的是「调用方提交了一个不存在的类型」。而执行器读到的 `task_type` 来自**库里已落行的
     数据**：此刻不认识它说明「注册表与库不一致」，是**服务端装配/发布问题**，
     不是某次请求的参数问题；把服务端缺陷报成 `1003` 会把排障方向指向调用方。
     同理不能用 `4003`（大模型/视觉 API 失败）——本层一次通道调用都没发出，
@@ -1033,23 +1035,24 @@ class TaskRunner:
         而不是抛出 `get_policy` 那种 `1003`（那是**请求参数**语义，对着的是
         「调用方提交了不存在的类型」；而执行器读到的是**库里已落行的数据**，
         此刻不认识它说明「注册表与库不一致」→ 服务端装配问题）。
         """
         return self._policies.get(task_type)

     def _unresolved_handler_error(self, claimed: ClaimedTask) -> AiCoreError:
         """构造「没有可用处理器」的错误（**先记一条 ERROR 日志**，绝不静默跳过）。

         消息里的成因提示是**条件式**的：只有确认过策略映射（`_policy_for` 取到了策略）
-        才说「注册表里有、是组合根没解析出来」。M1 的 `handlers={}` 下取不到策略，
-        故只能如实说「本实例没有为它解析出处理器」——MUST NOT 反过来断言
-        「这个类型不在注册表里」，那是一句没有依据的话（会误导排障方向）。
+        才说「注册表里有、是组合根没解析出来」。取不到策略时（例如库里有一行
+        执行器不认识的类型），只能如实说「本实例没有为它解析出处理器」——
+        MUST NOT 反过来断言「这个类型不在注册表里」，那是一句没有依据的话
+        （会误导排障方向）。
         """
         known_in_registry = self._policy_for(claimed.task_type) is not None
         reason = (
             "该类型已有策略声明（任务类型策略注册表里有它），但本实例没有为它解析出处理器"
             "（见 core/task_runner.py 模块 docstring §三）"
             if known_in_registry
             else "本实例没有为它解析出处理器（组合根注入的 handlers 里没有这个类型；"
             "M1 的 handlers 为空，见 task-4.7-brief.md §2.8）"
         )
         _logger.error(
diff --git a/services/aicore/src/aicore/main.py b/services/aicore/src/aicore/main.py
index 1c7e107..09a6a2b 100644
--- a/services/aicore/src/aicore/main.py
+++ b/services/aicore/src/aicore/main.py
@@ -5,36 +5,45 @@

 路由路径不含 `/api/v1` 前缀：GATEWAY 已用 RewritePath 去前缀，
 故本服务路由与 openapi.yaml 一致，为 `/aicore/**` 与 `/health`。
 """

 from __future__ import annotations

 import asyncio
 import logging
 from collections.abc import AsyncIterator
+from concurrent.futures import ThreadPoolExecutor
 from contextlib import asynccontextmanager
+from datetime import UTC, datetime

 from fastapi import FastAPI
 from pydantic import ValidationError
 from starlette.types import ASGIApp

 from aicore import __version__
 from aicore.api import health, ocr, tasks
 from aicore.core.config import ConfigRejected, get_settings
 from aicore.core.errors import register_exception_handlers
 from aicore.core.lease import RedisLockStore
 from aicore.core.logging import bootstrap_logging, configure_logging, flush_logging
-from aicore.core.task_runner import RunnerConfig, TaskRunner
+from aicore.core.task_runner import RunnerConfig, TaskRunner, cpu_pool
 from aicore.core.trace import TraceIdMiddleware
+from aicore.provider.selector import select_providers
 from aicore.repository.session import EngineFactory
 from aicore.repository.task_lease_store import SqlTaskLeaseStore
+from aicore.service.desensitize import (
+    DeclaredRegionDetector,
+    InMemoryImageSource,
+    InProcessImageSink,
+)
+from aicore.service.ocr_service import OcrTaskHandler
 from aicore.service.task.registry import REGISTRY

 # stdlib 日志器（与 `core/config.py` / `core/errors.py` 同一写法）：本模块的日志少而关键，
 # 且 stdlib 记录会被 root 上的 JSON 处理器收编，schema 与业务日志逐字一致。
 _logger = logging.getLogger(__name__)


 def _log_runner_death(task: asyncio.Task[None]) -> None:
     """执行器协程结束时的回调：**异常死亡当场记 ERROR**（A2）。

@@ -77,21 +86,22 @@ async def lifespan(app: FastAPI) -> AsyncIterator[None]:
     4. `yield`：进程存活期；
     5. 关闭时刷日志处理器（只刷本服务的，不做别的生命周期工作）。

     **必须 `raise ... from None`**：`from exc` 会把 `__cause__` 设成原始 `ValidationError`，
     而 uvicorn 记录 lifespan 启动失败时带 `exc_info`，`str(ValidationError)` 会回显
     （截断后的）`input_value`——那里面含 `mysql_password` 等原始值。异常链因此会成为一条绕过
     「只用 loc/msg」的泄漏通道。完整推理见 `core/config.py` 模块 docstring。
     （引导配置不改变这一点：它只装日志处理器，不碰异常链。）
     上面那条 ERROR 日志同样只记 `str(ConfigRejected)`——它与异常消息同源，故同一份保证覆盖它。

-    依赖装配（Task 3.4 起）与任务执行器（第 4 组）仍将挂在这里；本任务只做配置与日志。
+    依赖装配（Task 3.4 起）、任务执行器（第 4 组）与 **OCR 编排处理器（第 5 组 Task 3）**
+    都挂在本钩子里：本模块是唯一允许把具体实现注入 service 的位置。

     **第 4 组 T1 补的一道断链（L2，如实登记）**：本钩子此前**从未写 `app.state.settings`**，
     而 `api/deps.py` 的 `get_settings` 正是从 `request.app.state.settings` 取的。
     在此之前本服务没有任何走 `Depends(get_settings)` 的路由，故该断链一直不可见；
     Task 4.5 一加真实路由就会 `AttributeError`（Starlette `State.__getattr__` 缺属性即抛）。
     修法就是把配置挂上去——**位置紧随校验之后、`yield` 之前**，理由有两条：

     1. 校验失败时**不装配**：一个已被拒绝的配置不该出现在 `app.state` 上，
        否则任何拿到 `app` 的代码都能读到一个"看起来可用"的配置对象；
     2. `configure_logging` 之后装配：日志一旦可用，这条装配事实本身就可被观测。
@@ -123,64 +133,109 @@ async def lifespan(app: FastAPI) -> AsyncIterator[None]:
     # （离线）MUST NOT 连 Redis（`design.md:282` 的离线保证）。真实 Redis 只在
     # `@pytest.mark.integration` 段用。
     #
     # 判据用 `settings.env != "test"`（而不是「有没有配 redis_host」那类推断）：
     # `env` 是**显式的部署形态声明**，推断出来的判据会在「本机恰好有个 Redis」时静默失效。
     # ------------------------------------------------------------------
     runner: TaskRunner | None = None
     runner_stop: asyncio.Event | None = None
     runner_task: asyncio.Task[None] | None = None
     locks: RedisLockStore | None = None
+    cpu_executor: ThreadPoolExecutor | None = None
     if settings.env != "test":
         locks = RedisLockStore(
             host=settings.redis_host,
             port=settings.redis_port,
             db=settings.redis_db,
         )
+        # ------------------------------------------------------------------
+        # Task 5.3：OCR 编排处理器的装配（**本任务新增的唯一一处装配**）
+        #
+        # 四件事按顺序发生，每一步的口径都写在下面对应位置：
+        #   ① `select_providers(settings)` —— 把 `Settings.provider` 这**一个**字面量
+        #      翻译成三个通道槽位。**在此之前本服务从未调用过它**（零调用点：选择器
+        #      与它的用例都在，但组合根一直没接线），故"按配置选通道"这句话
+        #      在本次改动之前只是一句注释；
+        #   ② `cpu_pool(...)` —— 建**唯一一个** CPU 池；
+        #   ③ 同一个池同时注入 `TaskRunner(executor=pool)` 与 `OcrTaskHandler(cpu_pool=pool)`；
+        #   ④ `handlers={"OCR": handler}` —— 空 mapping 的现状到此结束。
+        #
+        # **池只建一次，且用现成的工厂**：`cpu_pool` 的线程名带 `CPU_THREAD_PREFIX`，
+        # 于是"这次脱敏跑在哪个池里"在日志与用例里是**可判定的**。在组合根另写一份
+        # `ThreadPoolExecutor(...)` 会让"哪次脱敏跑在哪个池里"失去可判定性
+        # （工单 §Step 3 逐字禁止），故这里 MUST NOT 重复建池方式。
+        # ------------------------------------------------------------------
+        providers = select_providers(settings)
+        cpu_executor = cpu_pool(settings.concurrency_limit)
+        # M1 的脱敏三件套（源 / 落点 / 按声明遮盖的检测器）都是**进程内替身**：
+        # 真实 OSS 取图与真实人脸 / 车牌检测在 M1 未接入（`service/desensitize.py` 的
+        # 模块 docstring 逐条登记了这三处缺口）。**如实登记的后果**：进程内源是空的，
+        # 故 `provider=mock` 的部署里真实提交的任务会在"取原图"那一步以 `4003` 失败
+        # （`reason=image-source-missing`），直到 OSS 取图接入。
+        # 这不影响端到端判据：处理器用例自己登记图像（测试侧持有同一个源实例）。
+        source = InMemoryImageSource()
+        sink = InProcessImageSink()
+        ocr_handler = OcrTaskHandler(
+            factory=engine_factory,
+            provider=providers.ocr,
+            source=source,
+            detector=DeclaredRegionDetector(),
+            sink=sink,
+            cpu_pool=cpu_executor,
+            settings=settings,
+            clock=lambda: datetime.now(UTC),
+        )
         runner = TaskRunner(
             store=SqlTaskLeaseStore(engine_factory),
             locks=locks,
-            # **空 mapping 是 M1 的事实，MUST NOT 用假处理器填满它**（工单 §2.8）：
-            # `service/ocr_service.py` 此刻仍是空壳，注册表的 `handler_ref` 只是**字符串位置**。
-            # 执行器遇到「没有对应处理器」的任务会**显式失败**（ERROR + `5000`），
-            # 而不是静默跳过——故空映射是**可观测的现状**，不是被藏起来的缺口。
-            handlers={},
+            # Task 5.3 起这里是**真处理器**（此前是空 mapping，M1 的事实，工单 §2.8）。
+            # 键是 `er.md` §6.1 的 `ai_task.type` 取值，也是注册表里那一行的键
+            # （`REGISTRY["OCR"].handler_ref` 指向 `service.ocr_service`）。
+            handlers={"OCR": ocr_handler},
             # 策略映射由**组合根**注入（这是唯一允许跨层装配的位置）：
             # `core/task_runner.py` MUST NOT import `aicore.service`（契约 4），
             # 故它把 `TaskPolicy` 声明成只含 `retryable` / `task_type` 的结构化 Protocol，
             # 注册表的 dataclass 实例**结构上**就满足它，无需适配器。
             # `dict(REGISTRY)`：`REGISTRY` 是 `MappingProxyType`（运行期只读），
             # 注入一份普通 dict 副本即可——只读性由注册表侧保证，组合根无需再包一层。
             policies=dict(REGISTRY),
             config=RunnerConfig(
                 lease_ms=settings.lease_ms,
                 max_retries=settings.max_retries,
                 concurrency_limit=settings.concurrency_limit,
             ),
+            # **池由组合根建、也由组合根释放**（谁创建谁释放）：外部传入的池不归执行器关，
+            # 见 `TaskRunner.__init__` 的 docstring（`task_runner.py:506-507`）。
+            executor=cpu_executor,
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
-        # 如实记一条：M1 的处理器数量是 0。这不是"启动成功"的装饰性日志——
-        # 运维看到它就知道「此刻领到的任务都会因装配缺失而 FAILED（5000）」。
+        # Task 5.3：如实记一条"已注册处理器数量"。它不再是装饰性日志——
+        # `provider=deepseek` / `cloud_vision` 的部署里 OCR 槽位是 `None`
+        # （`select_providers` 的选择矩阵），此时领到的 OCR 任务会以 `4003` 显式失败。
+        # 把通道形态与处理器数量一起记下来，运维才能从一行日志判断"这个部署能处理什么"。
         _logger.info(
-            "任务执行器已启动，已注册处理器 %d 个（并发上限 %d、租约 %dms、任务级重试上限 %d）",
+            "任务执行器已启动，已注册处理器 %d 个（并发上限 %d、租约 %dms、任务级重试上限 %d、"
+            "provider=%s、ocr 通道=%s）",
             len(runner.registered_handlers),
             settings.concurrency_limit,
             settings.lease_ms,
             settings.max_retries,
+            settings.provider,
+            "已装配" if providers.ocr is not None else "未提供（该部署下 OCR 任务将以 4003 失败）",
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
@@ -201,22 +256,30 @@ async def lifespan(app: FastAPI) -> AsyncIterator[None]:
             # 为什么不在这里"记一条日志再继续清理"：那样等于在取消路径上继续 await
             # 一串清理动作，而取消的语义恰恰是"尽快停"。且**树内没有生产者**触发这条路
             # （uvicorn 正常关停走的是 `stop.set()` 那条分支）。故按"已知边界"登记：
             # 读到本行的人应当知道"关停被中止时清理不会跑完"，而不是以为它跑完了。
             raise
         except Exception:
             # 死亡本身已由 done-callback 记过一条；这里是"关停时又看到一次"，
             # 仍然记下来（两条日志的上下文不同：一条是死亡当场、一条是关停收尾）。
             _logger.error("任务执行器在关停前已异常退出：继续执行关停清理", exc_info=True)
     if runner is not None:
-        # 释放自建的 CPU 池（外部注入的池不归执行器管，见 TaskRunner.stop 的 docstring）。
+        # 释放**执行器自建**的池（外部注入的池不归执行器管，见 TaskRunner.stop 的 docstring）。
+        # Task 5.3 起池由**组合根**建（`cpu_pool(...)` 同时注入执行器与处理器），
+        # 故这里 `runner.stop()` 是**空操作**，真正的释放由下面的 `cpu_executor.shutdown` 做——
+        # 两处口径必须一致：谁创建谁释放（`main.py` 建池那一行的注释与此处是同一个出处）。
         await runner.stop()
+    if cpu_executor is not None:
+        # `wait=False`：关停不在这里等脱敏线程收尾（在飞任务由 `await runner_task` 收）。
+        # 写在 `runner.stop()` **之后**：执行器已经确认退出，此刻不会再有人往池里提交——
+        # 反过来的话，一个刚被派发的处理器会在"提交到已关的池"上拿到 `RuntimeError`。
+        cpu_executor.shutdown(wait=False)
     if locks is not None:
         await locks.close()
     # 关闭时释放连接池。**释放的是本钩子自己装配的那个对象（局部引用）**，而不是重新从
     # `app.state` 取：`app.state.engine_factory` 是**可被替换**的装配点（测试夹具就按约定
     # 把 sqlite 沙盒替身注入到同一位置，见 tests/conftest.py::api_client），
     # 而「释放自己创建的资源」是本钩子唯一能保证的事。
     # 实测（starlette 1.6.0）：lifespan 关闭期抛出的异常会被
     # `TestClient` 的 `portal.call(self.wait_shutdown)` 原样抛回 `with` 块之外，
     # 把每个用例变成 ERROR；沙盒替身没有 `dispose()`，若写成
     # `app.state.engine_factory.dispose()` 会 AttributeError —— 那等于用一个测试替身的形状
diff --git a/services/aicore/src/aicore/service/ocr_service.py b/services/aicore/src/aicore/service/ocr_service.py
index f13b5b5..b070a53 100644
--- a/services/aicore/src/aicore/service/ocr_service.py
+++ b/services/aicore/src/aicore/service/ocr_service.py
@@ -1 +1,426 @@
-"""OCR 任务编排。第 4 组实现。"""
+"""OCR 任务编排处理器（计划 5.3，第 5 组实现）。
+
+**本模块是 `REGISTRY["OCR"].handler_ref` 指向的那个位置**（`service/task/registry.py`
+的 `handler_ref="service.ocr_service"`）：受理侧只登记「处理器在哪」这个字符串，
+把字符串解析成实例是**组合根**的事（`main.py`），注册表 MUST NOT 导入本模块。
+
+## 逐字流程（工单 §Task 3 的九步，MUST NOT 增删语义）
+
+| # | 动作 | 失败口径 |
+|---|---|---|
+| 1 | `ShardKey(account_id=task.account_id, created_at=task.created_at)` | —— |
+| 2 | 按分片键读 `ai_task` 行，取载荷 `{imageKey, docType}` | 行不在 ⇒ `3006`；残缺 ⇒ `1002` |
+| 3 | `source.fetch(image_key=…)` 取原图 | 取不到 ⇒ `4003` |
+| 4 | `desensitize` 经 `run_cpu_bound(..., executor=cpu_pool)` | `4003`（R2）；**失败时不调通道** |
+| 5 | `provider.recognize(..., timeout_s=settings.ai_call_timeout_s)` | 通道异常**不 catch**，冒泡 |
+| 6 | 通道字段 → 契约形状（无置信度的剔除） | 有字段但全无置信度 ⇒ `4003`（R3） |
+| 7 | `evaluate_match(..., today=clock().date())` | 纯函数（`today` 必填，MUST NOT 读时钟） |
+| 8 | `needs_manual_review` = 最弱字段判级为 `None`/`LOW`，或 `category_match is False` | —— |
+| 9 | `OcrRepo.insert(...)` 落一行 `ocr_result_YYYYMM` | —— |
+
+## 三条裁定的落点（都在本文件里可查）
+
+- **R3**：无置信度的字段**不进** `fields[]`（不是补 0）；**全部**字段都缺置信度
+  ⇒ 通道结果不合契约 ⇒ `4003`；
+- **R22**：抽取到**空**字段集 **≠ `4003`**。Mock 的 `empty` 故障返回空元组，
+  语义是「通道正常返回、但图不可辨识」⇒ 落一行（`SUCCEEDED`）+ `needsManualReview=true`
+  + `suggestions` 加「图像不可辨识，建议重新上传」（`spec.md` 的转人工提示重传那一档）。
+  **空 = 识别不出（转人工）；有字段但全缺置信度 = 不合契约（4003）**，两者必须分开：
+  前者的处置是"让用户重传"，后者是"修通道"；
+- **R5**：分片月**只**从 `task.created_at` 来（`ShardKey` 现算），MUST NOT 读墙钟。
+
+## 为什么 MUST NOT import `aicore.provider.errors`
+
+`.importlinter` 契约 2 把 `aicore.provider` **整包**对 `service` 禁止（只放行
+`provider.base`）。通道异常因此**不在这里拦**：它们是 `AiCoreError` 的子类
+（自带 `4003`/`5002` 映射），冒泡到执行器即可，而 `service` 一行都不必知道供应商的
+异常层级。本服务自己抛的 `4003` 一律用 `core/errors.ChannelFailureError`。
+
+## 已知边界（如实登记，MUST NOT 被读成"已经验过"）
+
+- 本模块的"脱敏"用的是 `service/desensitize.py` 的 **M1 进程内替身**（源 / 落点 /
+  按声明遮盖的检测器），真实 OSS 与真实人脸检测在 M1 未接入（该模块 docstring 已登记）；
+- **分级阈值取自当前 `Settings`**（`confidence_high` / `confidence_medium`），
+  不是受理时冻进 `ai_task.model_meta.thresholds` 的**当次快照**。理由是 M1 的分级
+  只影响 `needs_manual_review` 这一个布尔：`HIGH`/`MEDIUM` 之间怎么切都不改变它，
+  故快照与当前配置的差异在 M1 **不可观测**。Task 7「分级随输出返回」要落库**档位**时，
+  必须改用 `thresholds_snapshot_of(row.model_meta)` 读回当次快照（`spec.md:128`），
+  否则历史任务的分级会随运营改配置漂移——该偏离已在任务报告里登记。
+"""
+
+from __future__ import annotations
+
+import functools
+from collections.abc import Mapping, Sequence
+from concurrent.futures import Executor
+from datetime import datetime
+from typing import Any, Final, Protocol
+
+from starlette.concurrency import run_in_threadpool
+
+from aicore.api.deps import SessionFactory
+from aicore.core.config import Settings
+from aicore.core.errors import (
+    PARAM_FORMAT_CODE,
+    ChannelFailureError,
+    NotFoundError,
+    ParamError,
+)
+from aicore.core.task_runner import ClaimedTask, run_cpu_bound
+from aicore.provider.base import OcrProvider
+from aicore.repository.base import ShardKey
+from aicore.repository.models import OcrResult
+from aicore.repository.ocr_repo import OcrRepo
+from aicore.repository.task_repo import TaskRepo
+from aicore.service.desensitize import (
+    ImageSink,
+    ImageSource,
+    RedactionDetector,
+    desensitize,
+)
+from aicore.service.ocr_match import MatchOutcome, evaluate_match
+from aicore.service.task.confidence import ConfidenceLevel, classify_confidence
+
+__all__ = ["RETRY_SUGGESTION", "OcrTaskHandler"]
+
+#: 载荷里的两个键（`api/ocr.py::_submit_in_session` 逐字写进去的那几键之一，
+#: 键名与 `openapi.yaml` 的 `OcrRequest` 一致）。
+_IMAGE_KEY_FIELD: Final = "imageKey"
+_DOC_TYPE_FIELD: Final = "docType"
+
+#: R22 的固定文案：抽取到**空**字段集时追加的建议（`spec.md`「图像不可辨识 ⇒ 转人工
+#: 并提示重传」）。类目那条提示由 `evaluate_match` 恒追加，本模块 MUST NOT 重复加。
+RETRY_SUGGESTION: Final = "图像不可辨识，建议重新上传"
+
+
+class Clock(Protocol):
+    """取「今天」的可注入时钟（`today` 是 `evaluate_match` 的必填参数）。
+
+    为什么可注入而不是直接 `datetime.now(UTC)`：`evaluate_match` 是**纯函数**，
+    它 MUST NOT 读时钟（`ocr_match.py` §五）——那条约束只有在调用方**把今天传进去**
+    时才成立。传"现在"就等于把时钟读进纯函数的下游，`EXPIRING` / `EXPIRED` 的判定
+    会随"哪天跑的"漂移，而这类不可复现正是本项目反复踩过的形态。
+    """
+
+    def __call__(self) -> datetime: ...
+
+
+class OcrTaskHandler:
+    """`OCR` 任务类型的处理器：脱敏前置 → 通道识别 → 有效期/类目比对 → 落结果。
+
+    构造参数全部由**组合根**注入（`main.py`，唯一允许装配具体实现的位置）：
+    通道来自 `select_providers(config).ocr`，池是执行器在用的那个 `cpu_pool`。
+
+    `provider` 允许是 `None`（**本部署不提供该通道**，见 `selector.py` 的选择矩阵）；
+    此时 `handle` 以 `4003` 显式失败，MUST NOT 静默跳过、MUST NOT 回落 mock。
+
+    **本类没有任何"给测试看"的字段**（工单 §Step 3 逐字禁止"为测试给生产类加可替换
+    引擎入口"）：测试侧的调用记录器在它**外面**（一个包住真通道的代理），
+    故被测的始终是这一份 `handle()`。
+    """
+
+    def __init__(
+        self,
+        *,
+        factory: SessionFactory,
+        provider: OcrProvider | None,
+        source: ImageSource,
+        detector: RedactionDetector,
+        sink: ImageSink,
+        cpu_pool: Executor,
+        settings: Settings,
+        clock: Clock,
+    ) -> None:
+        self._factory = factory
+        self._provider = provider
+        self._source = source
+        self._detector = detector
+        self._sink = sink
+        self._cpu_pool = cpu_pool
+        self._settings = settings
+        self._clock = clock
+        self._ocr_repo = OcrRepo()
+        self._task_repo = TaskRepo()
+
+    def timeout_s(self) -> float:
+        """本处理器声明的**任务级**超时（`TaskHandler` Protocol 的**方法**，不是属性）。
+
+        取两个上界里**较大**的那个而不是相加：两段等待是**串行**的，单段各有配置上界，
+        故最坏情况由较长的那一段决定；相加等于把"两段都恰好耗尽"当常态，
+        会让任务级超时比真实护栏之和还宽，最外层那道护栏就形同虚设。
+
+        两个值都来自 `Settings`（MUST NOT 在本层写死数字）。
+        """
+        return max(
+            float(self._settings.ai_call_timeout_s),
+            float(self._settings.desensitize_timeout_s),
+        )
+
+    async def handle(self, task: ClaimedTask) -> None:
+        """执行一个 OCR 任务。成功即正常返回；失败一律抛 `AiCoreError`（带业务码）。
+
+        ## 为什么两处数据库访问经 `run_in_threadpool`
+
+        `design.md` L200-206 把「MySQL 访问」定在**线程池**（同步 SQLAlchemy），
+        而「图像解码、脱敏、哈希」定在**另一个**池（`run_cpu_bound`）——两类必须分开。
+        本方法是 `async` 而仓储调用是**同步**的：直接在事件循环里调它们，
+        一次 `SELECT` 就会卡住同一实例上所有任务的受理与轮询
+        （表现为"并发数不高但 P95 爆表"）。故两处库访问都经 `run_in_threadpool`
+        （与 `api/ocr.py` 同一条口径）；脱敏那一段显式走注入的 `self._cpu_pool`。
+
+        ## 副作用与顺序
+
+        唯一的副作用是**写一行 `ocr_result_YYYYMM`**（分片月来自 `task.created_at`）。
+        本方法 MUST NOT 写中间进度、MUST NOT 写 `MANUAL_REVIEW`——终态写回是执行器的
+        职责（后者另有机械判据：`tests/structural/test_no_manual_review_writes.py`）。
+        """
+        shard = ShardKey(account_id=task.account_id, created_at=task.created_at)
+        image_key, doc_type = await run_in_threadpool(
+            self._load_payload, task.task_id, shard
+        )
+
+        raw = self._source.fetch(image_key=image_key)
+        desensitized_key = await self._desensitize(raw, task_id=task.task_id)
+
+        provider = self._provider
+        if provider is None:
+            raise ChannelFailureError(
+                f"本部署未启用 OCR 通道（provider={self._settings.provider!r} 的选择矩阵里"
+                f" OCR 槽位为 None）：无法执行该任务"
+            )
+
+        # **通道异常不 catch**：`provider/errors.py` 的异常继承 `AiCoreError`，
+        # 自带 `4003`/`5002` 映射，冒泡给执行器即可（契约 2 禁止 service 认识它们）。
+        result = await provider.recognize(
+            image_key=desensitized_key,
+            doc_type=doc_type,
+            timeout_s=float(self._settings.ai_call_timeout_s),
+        )
+
+        fields = _to_contract_fields(result.fields)
+        if result.fields is None:
+            # `provider/base.py::OcrProvider.recognize` 逐字：「识别证照，返回
+            # `ProviderResult.fields`（`tuple[OcrField, ...]`）」，且该模块要求
+            # 「失败 MUST 抛异常，**MUST NOT 返回空结果**」。故"成功但没给字段载荷"
+            # 是本层不认识的一种返回：按不合契约拒绝，MUST NOT 私自把它降级成
+            # "图不可辨识 ⇒ 转人工"（降级会让"通道没按契约实现"永远不可见，
+            # 而那是要修通道、不是让用户重传）。
+            #
+            # 与下面的 R22 分支严格互斥：空元组是通道**明确说了**"什么都没识别出"
+            # （转人工 + 提示重传），`None` 是通道**没说这句话**。
+            raise ChannelFailureError(
+                "OCR 通道未返回字段载荷（fields=None）：结果不合契约"
+                "（base.py 要求成功时给 tuple[OcrField, ...]、失败时抛异常；"
+                "本层 MUST NOT 把它当成『图不可辨识』降级成转人工）"
+            )
+        if result.fields and not fields:
+            # R3 的另一半：**通道给了字段，但一条都没留下** ⇒ 全部缺置信度
+            # ⇒ 通道结果不合契约 ⇒ 4003。
+            #
+            # **判据是"载荷非空"而不是"载荷不是 None"**（本轮修正，起因记在任务报告）：
+            # `is not None` 会把**空元组**（R22 的"图不可辨识"）也吞进这一档，
+            # 于是一条本该"落行 + 转人工"的路径变成 `4003`——两档的处置不同
+            # （前者让用户重传，后者要修通道），混在一起就再也分不出来。
+            raise ChannelFailureError(
+                "OCR 通道返回的字段全部缺少置信度：结果不合契约"
+                "（confidence 必须由通道给出，MUST NOT 由本层补 0——补 0 是造假数据）"
+            )
+
+        match = evaluate_match(
+            fields,
+            doc_type=doc_type,
+            expiring_days=int(self._settings.cert_expiring_days),
+            today=self._clock().date(),
+        )
+        if not fields:
+            # R22：通道成功返回但**一个字段都没识别出** ⇒ 不是通道失败，
+            # 而是"图不可辨识 ⇒ 转人工 + 提示重传"（`spec.md`）。
+            # `suggestions` 在 matcher 的产出之后**追加**重传提示（顺序：先规则提示、
+            # 后本次的空结果提示），并恒带 Q2-A 的类目降级说明。
+            await self._store(
+                task=task,
+                shard=shard,
+                fields_json=[],
+                match=match,
+                needs_manual_review=True,
+                suggestions=[*match.suggestions, RETRY_SUGGESTION],
+            )
+            return
+
+        await self._store(
+            task=task,
+            shard=shard,
+            fields_json=fields,
+            match=match,
+            needs_manual_review=_needs_manual_review(
+                fields, category_match=match.category_match, settings=self._settings
+            ),
+            suggestions=list(match.suggestions),
+        )
+
+    def _load_payload(self, task_id: str, shard: ShardKey) -> tuple[str, str]:
+        """读回该任务的载荷，取出 `(imageKey, docType)`；缺任一项即显式失败。
+
+        ## 两种失败必须分开（处置动作不同）
+
+        - **行不在**（`get_by_id` 返回 `None`）⇒ `NotFoundError`（`3006`）：
+          受理与执行用的是**同一个**分片键，查不到说明这一行不存在（被删 / 月份错）；
+          这是"对象不存在"，不是"参数写错"；
+        - **行在、载荷残缺** ⇒ `ParamError(1002)`（工单 §Step 2 的裁定）：
+          载荷是**本服务受理侧自己写的**（`api/ocr.py` 逐字写那三个键），
+          它的残缺是**内部缺陷**，MUST NOT 静默跳过——静默跳过会让"写载荷那一侧
+          改了键名"这件事永远以"任务莫名失败"的形态出现，根因没人看得见。
+
+        `scene` **刻意不读**：M1 的比对不用它（`ocr_match.py` §三：没有申报类目就没法
+        比对），读了不用会让人以为它在参与判定。它留在载荷里是**受理契约**的一部分。
+        """
+        with self._factory.primary_read_session() as session:
+            row = self._task_repo.get_by_id(session, task_id, shard=shard)
+            if row is None:
+                raise NotFoundError(
+                    f"任务 {task_id} 在分片 {shard.month} 里查不到：受理落库与执行读取"
+                    f"用的是同一个分片键，查不到说明这一行不存在（被删 / 落到了别的月表）"
+                )
+            payload = row.input_json
+
+        if not isinstance(payload, Mapping):
+            raise ParamError(
+                f"任务 {task_id} 的载荷不是对象（{type(payload).__name__}）："
+                f"受理侧写入的 input_json 必须是 JSON 对象",
+                code=PARAM_FORMAT_CODE,
+            )
+        image_key = payload.get(_IMAGE_KEY_FIELD)
+        doc_type = payload.get(_DOC_TYPE_FIELD)
+        if not isinstance(image_key, str) or not image_key:
+            raise ParamError(
+                f"任务 {task_id} 的载荷缺少 {_IMAGE_KEY_FIELD}：受理与执行的契约不一致"
+                f"（载荷由本服务受理侧写入，缺键是内部缺陷，MUST NOT 静默跳过）",
+                code=PARAM_FORMAT_CODE,
+            )
+        if not isinstance(doc_type, str) or not doc_type:
+            raise ParamError(
+                f"任务 {task_id} 的载荷缺少 {_DOC_TYPE_FIELD}：受理与执行的契约不一致"
+                f"（载荷由本服务受理侧写入，缺键是内部缺陷，MUST NOT 静默跳过）",
+                code=PARAM_FORMAT_CODE,
+            )
+        return image_key, doc_type
+
+    async def _desensitize(self, raw: bytes, *, task_id: str) -> str:
+        """脱敏前置：**CPU 活经注入的池**，失败/超时一律 `4003`（R2）。
+
+        `run_cpu_bound` 只收**零参可调用**（`core/task_runner.py:1360` 的签名），
+        故参数由 `functools.partial` 绑定——写成位置实参会直接 `TypeError`。
+
+        返回**脱敏后对象的键**，它是交给通道的那一个（原图键 MUST NOT 外发）。
+        本方法**不 catch 任何异常**：`desensitize` 的失败已经是带正确码与 reason 的
+        `ChannelFailureError`（fail-closed，语义见该模块 docstring），
+        在这里再包一层只会把 reason 洗掉、让日志侧失去可分辨性（裁定 R14）。
+        """
+        outcome = await run_cpu_bound(
+            functools.partial(
+                desensitize,
+                raw,
+                task_id=task_id,
+                detector=self._detector,
+                sink=self._sink,
+            ),
+            executor=self._cpu_pool,
+        )
+        return outcome.image_key
+
+    async def _store(
+        self,
+        *,
+        task: ClaimedTask,
+        shard: ShardKey,
+        fields_json: list[dict[str, Any]],
+        match: MatchOutcome,
+        needs_manual_review: bool,
+        suggestions: list[str],
+    ) -> None:
+        """落一行 `ocr_result_YYYYMM`（写路径经线程池，理由见 `handle` 的 docstring）。
+
+        `validity` / `summary` / `category_match` 从 `match`（`MatchOutcome`）**逐字映射**，
+        不在本层重新判定：判定只有一个出处（`service/ocr_match.py` 的规则表），
+        在这里再算一次等于造出第二份会漂移的口径。
+        """
+        entity = OcrResult(
+            task_id=task.task_id,
+            fields_json=fields_json,
+            validity=match.validity,
+            category_match=match.category_match,
+            summary=match.summary,
+            suggestions_json=suggestions,
+            needs_manual_review=needs_manual_review,
+        )
+        await run_in_threadpool(self._insert_result, entity, shard)
+
+    def _insert_result(self, entity: OcrResult, shard: ShardKey) -> None:
+        """把结果实体写进 `ocr_result_<月>`（**同步**函数，由调用方交给线程池）。"""
+        with self._factory.write_session() as session:
+            self._ocr_repo.insert(session, entity, shard=shard)
+
+
+def _to_contract_fields(
+    fields: Sequence[Any] | None,
+) -> list[dict[str, Any]]:
+    """通道字段 → **契约形状**（`fieldName` / `value` / `confidence`），按 R3 剔空置信度。
+
+    - **R3**：`confidence is None` 的字段**不进**结果。MUST NOT 补 0——
+      `provider/results.py` 逐字"补 0 是造假数据"：它会让下游把"通道没给"读成
+      "极低置信度"，进而误触人工复核并污染按置信度排序的统计；
+    - "有字段但**全部**被剔除"与"本来就没有字段"是**两件事**，由调用方用
+      `result.fields` 是否**非空**区分（本函数只回列表；调用方手里就有那份原始序列，
+      再让它多返回一个布尔只会多一个会漂移的副本）。**判据 MUST 是"非空"**：
+      写成"不是 None"会把空元组（R22 的转人工那一档）吞进"不合契约"里，
+      两档的处置就再也分不出来（R22：转人工 + 提示重传；R3：修通道）。
+
+    **键名逐字用 camelCase**（`fieldName` 而非 `field_name`）：它是跨服务契约
+    （`openapi.yaml` 的 `OcrField`），落库后前端直接消费；改名的代价是端上读不到字段。
+    """
+    if fields is None:
+        return []
+    return [
+        {
+            "fieldName": item.fieldName,
+            "value": item.value,
+            "confidence": float(item.confidence),
+        }
+        for item in fields
+        if item.confidence is not None
+    ]
+
+
+def _needs_manual_review(
+    fields: list[dict[str, Any]],
+    *,
+    category_match: bool,
+    settings: Settings,
+) -> bool:
+    """是否需要转人工核验兜底（`er.md:481` 的队列）——`ocr_result.needs_manual_review`。
+
+    两条判据（都与 `er.md:40`「置信度不足 → 转人工核验兜底」同向）：
+
+    1. **最弱的那条字段**判级为 `None` / `LOW` ⇒ 转人工。取 `min` 而不是通道级
+       置信度：一个证照的结论由**最弱的那条字段**支撑，均值会把一条 0.2 的
+       关键字段（例如有效期）藏在四条 0.99 后面；
+    2. **`category_match is False` ⇒ 转人工**（裁定 Q2-A / R23-2）：M1 拿不到申报类目，
+       `evaluate_match` 因此恒返回 `False`，也就是**恒转人工**——这正是"诚实降级"的
+       可观测后果，MUST NOT 被读成"比对失败"。类目提示由 matcher 恒追加，
+       本模块**不重复加**。
+
+    `classify_confidence` 是三分规则的**唯一**实现处（`service/task/confidence.py`）：
+    本函数只做"要不要转人工"这一层语义，MUST NOT 另写一套阈值比较。
+
+    已知偏离：阈值取**当前配置**而非当次快照，理由与代价见模块 docstring 的
+    「已知边界」第二条（M1 不可观测；Task 7 落库档位时必须改成读快照）。
+    """
+    if not category_match:
+        return True
+    weakest = min(float(field["confidence"]) for field in fields)
+    level: ConfidenceLevel | None = classify_confidence(
+        weakest,
+        high=float(settings.confidence_high),
+        medium=float(settings.confidence_medium),
+    )
+    return level is None or level is ConfidenceLevel.LOW
diff --git a/services/aicore/tests/api/test_confidence_grading.py b/services/aicore/tests/api/test_confidence_grading.py
index 38f409d..24fcc36 100644
--- a/services/aicore/tests/api/test_confidence_grading.py
+++ b/services/aicore/tests/api/test_confidence_grading.py
@@ -303,32 +303,35 @@ def test_snapshot_guard_discriminates(
     produced = _frozen_snapshot_reader(sandbox_engine)
     assert live_reader(task_a) == TUNED_THRESHOLDS, "变异没有生效：本自证的前提不成立"
     assert produced(task_a) == BASELINE_THRESHOLDS, "生产读法竟然也读了当前配置：前提不成立"

     # ② 同一份判据喂给变异体的读法 ⇒ **必红**（旧任务的快照"跟着变了"）。
     with pytest.raises(AssertionError, match="当次快照"):
         _assert_snapshot_is_frozen(live_reader, task_id=task_a, expected=BASELINE_THRESHOLDS)


 # ---------------------------------------------------------------------------
-# M1 边界：端到端**没有**验（如实登记成一条会自己过期的判据）
+# 第 5 组 Task 3 补齐的两条端到端判据（那条"会自己过期"的登记到此作废）
+#
+# 本文件原先最后一条用例是
+# `test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet`：它读 `main.py` 源码
+# 断言 `handlers={}` **仍在**，并在第 5 组接线后变红，提示必须补：
+#   ① 端到端断言 `ocr_result.needs_manual_review`；
+#   ② 端到端断言分级随输出返回。
+# 本任务接线（`main.py` 的 `handlers={"OCR": ocr_handler}`）后它按设计变红，
+# 故把判据补到**驱动执行那一侧**的文件里并删掉那条登记：
+#
+#   ① `test_ocr_pipeline.py::test_low_confidence_field_turns_into_manual_review_end_to_end`
+#      —— 真的受理 → 真执行器 → 真处理器 → 真落库，读 `ocr_result.needs_manual_review`；
+#   ② `test_ocr_pipeline.py::test_output_carries_confidence_and_manual_review_is_always_set`
+#      —— 端到端断言 `confidence` 随输出返回（`fields_json` 每条字段都带它）。
+#      （两份文件的路径都是 `tests/api/`，上面两行只是相对本行的简写。）
+#
+# 两条判据放在那个文件里而不是这里：驱动"真的执行一轮"的夹具与助手都在那边，
+# 放到这里就要复制一份（复制出来的第二份迟早与第一份漂移）；而本文件的判据对象
+# （阈值快照）在**受理**阶段就写完了，与执行器无关，两者不必同处一文件。
+#
+# 关于 ② 在 M1 兑现到哪一步（如实登记，MUST NOT 被读成"分级字段已经在响应里"）：
+# `openapi.yaml` 的 `OcrResult` **没有**分级字段，`er.md:63` 的 `confidence_level`
+# 列在 M2 的 `VISION_REVIEW` 表上（M1 不为它加列——加列会撞 Task 3.6 的三源比对）。
+# 故"分级随输出返回"在 M1 = 「分级所依据的 `confidence` 随输出一并返回」。
 # ---------------------------------------------------------------------------
-def test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet() -> None:
-    """**M1 边界**：受理路径**没有** OCR 处理器 ⇒ 分级尚未端到端。
-
-    这条不是"测试一个不存在的东西"，而是把工单要求的**如实登记**变成一条**会自己过期**的判据：
-
-    - 今天：`main.py` 注的是 `handlers={}`（M1 的事实，Task 4.7 的 §2.8）⇒
-      "通道 → 落库 `needs_manual_review` → 轮询返回分级"这条端到端链路**不存在**；
-    - 第 5 组注入真实 OCR 处理器之后，这条会**自动变红**，提示必须补：
-      ① 端到端断言 `ocr_result.needs_manual_review`；② 端到端断言分级随输出返回。
-
-    这样"待第 5 组补"就不是报告里的一句注释，而是一个到点会响的提醒。
-    """
-    main_source = (Path(__file__).resolve().parents[2] / "src" / "aicore" / "main.py").read_text(
-        encoding="utf-8"
-    )
-    assert "handlers={}" in main_source, (
-        "main.py 不再注入空 handlers ⇒ M1 的 OCR 执行可能已经落地："
-        "请补两条端到端判据（① ocr_result.needs_manual_review ② 分级随输出返回），"
-        "并删掉本用例与报告里的『待第 5 组补』"
-    )
diff --git a/services/aicore/tests/api/test_ocr_pipeline.py b/services/aicore/tests/api/test_ocr_pipeline.py
new file mode 100644
index 0000000..cdd80a7
--- /dev/null
+++ b/services/aicore/tests/api/test_ocr_pipeline.py
@@ -0,0 +1,979 @@
+"""OCR 编排处理器端到端用例（第 5 组 Task 3 / 计划 5.3）。
+
+## 这一条链路此前**不存在**
+
+`main.py` 注的是 `handlers={}`、`service/ocr_service.py` 是 1 行空壳，
+故「受理落载荷 → 处理器读载荷 → 脱敏 → Mock 通道 → 落 `ocr_result`」在 M1 里
+**一次都没有跑通过**。本文件的用例就是把它变成可执行的判据。
+两条会自己过期的判据（`tests/api/test_confidence_grading.py::test_m1_has_no_ocr_handler_…`
+与 `tests/integration/test_main_assembly.py` 的 `registered_handlers == ()`）
+正是为这次接线准备的，本任务按它们的要求补齐。
+
+## 为什么不能只跑 `api_client` 就完事
+
+`env=test` 下组合根**不装配执行器**（`main.py:133`，默认段禁连 Redis 的离线保证），
+故执行那一段必须由用例手推一轮。本文件用**真 `TaskRunner`**（真 store / 内存租约 /
+真策略表）驱动**真处理器**（`OcrTaskHandler`）。**MUST NOT** 为测试给生产类加
+"可替换引擎"入口（工单 §Step 3）。
+
+## 夹具名与工单的两处差异（按现场实测登记）
+
+1. 工单里的 `sandbox: SessionFactory` 在现场叫 **`sandbox_engine: Engine`**
+   （`tests/conftest.py`），会话由用例自己开；
+2. 工单里的 `handler_runner.run_one()` 在现场必须带 `now=`
+   （沙盒只建了 2026-07 / 2026-08 两张月表，而执行器的墙钟是今天）——
+   理由见 `RunnerHarness.run_one` 的 docstring，与 `test_ocr_submit.py` 显式传
+   `now=JULY` 是**同一条**口径。
+
+## 脱敏在这条链路上的前提（M1 的登记缺口，不是本文件的替身）
+
+图像源 / 落点 / 检测器用的是 `service/desensitize.py` 里 M1 的进程内替身
+（`InMemoryImageSource` / `InProcessImageSink` / `DeclaredRegionDetector`），
+真实 OSS 与真实人脸检测在 M1 未接入（该模块 docstring 已逐条登记）。
+故"这张图有没有敏感区域"在 M1 的形态就是**PNG 里有没有 `tEXt` 声明**
+（`aicore_redactions`），本文件用真 PNG 字节构造两种形态。
+
+## 失败断言为什么读"处理器抛出的异常对象"而不是"No. ai_task.error_code"
+
+`OcrTaskHandler` 对 `4003` 是**可重试**类型（注册表 `OCR.retryable=True`），
+故执行器拿到 4003 时的正常处置是 **requeue + 退避**（`task_runner.py:1164-1187`），
+**不写** `error_code`——那是"重试还没走完"，不是"没有失败"。故"终码"必须从
+**处理器抛出的那个异常对象**上读（夹具的 `_RecordingRunner` 就是这么记的），
+而"执行器把它落成 FAILED + error_code"另有判据（`test_task_runner.py` /
+`test_task_lease_store.py`）。本文件不重复那条，也不假装自己验了它。
+"""
+
+from __future__ import annotations
+
+import inspect
+import io
+import uuid
+from dataclasses import dataclass
+from datetime import UTC, date, datetime, time
+from typing import Any
+
+import pytest
+from fastapi.testclient import TestClient
+from sqlalchemy import Engine, text
+from sqlalchemy.orm import Session
+
+from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
+from aicore.core.config import get_settings
+from aicore.core.errors import CHANNEL_FAILURE_CODE, AiCoreError
+from aicore.core.lease import InMemoryLockStore
+from aicore.core.task_runner import (
+    ClaimedTask,
+    RunnerConfig,
+    TaskRunner,
+    cpu_pool,
+)
+from aicore.provider.mock import MockFault, MockOcrProvider, MockScript
+from aicore.provider.results import OcrField, ProviderIdentity, ProviderResult
+from aicore.repository.base import ShardKey
+from aicore.repository.ocr_repo import OcrRepo
+from aicore.repository.task_lease_store import SqlTaskLeaseStore
+from aicore.service import ocr_service as ocr_service_module
+from aicore.service.desensitize import (
+    DECLARATION_KEY,
+    SINK_KEY_PREFIX,
+    DeclaredRegionDetector,
+    InMemoryImageSource,
+    InProcessImageSink,
+)
+from aicore.service.ocr_service import OcrTaskHandler, _needs_manual_review
+from aicore.service.task.registry import REGISTRY
+from tests.conftest import RunnerHarness, SpyOcrProvider
+
+#: 提交用的账号。
+ACCOUNT_ID = "acc_ocr_pipeline"
+
+#: 沙盒建了 `ocr_result_202607` 的那个月。**分片月的唯一来源是任务的 `created_at`**（R5），
+#: 故这个常量同时是"受理时刻"与"结果落哪张表"的判据。
+JULY = datetime(2026, 7, 15, 10, 30, tzinfo=UTC)
+SHARD_JULY = ShardKey(account_id=ACCOUNT_ID, created_at=JULY)
+
+#: 处理器用的"今天"（纯函数 MUST NOT 读时钟 ⇒ 由用例给出，R4/工单 §Step 5.6）。
+TODAY = date(2026, 7, 15)
+
+DOC_TYPE = "BUSINESS_LICENSE"
+DECLARATION = "face:2,2,5,5"
+
+#: 有脱敏声明的那张图（`face:2,2,5,5` 落在 20×20 画布内，与 `test_desensitize.py` 同形状）。
+IMAGE_KEY_OK = "cert/oss/2026/07/ok.jpg"
+#: **没有**脱敏声明的那张图 ⇒ 脱敏必失败（语义 1：检测不出敏感区域即失败）。
+IMAGE_KEY_WITHOUT_DECLARATION = "cert/oss/2026/07/no-declaration.jpg"
+
+#: R22 的固定文案（`spec.md`「图像不可辨识 ⇒ 转人工并提示重传」）。
+#:
+#: **刻意写成字面量**（需求原文），不从被测模块 import 常量再断言它——
+#: 那是"断言对象是测试自己写的代码"的形态，本组已抓出多条这种恒真假绿。
+RETRY_SUGGESTION = "图像不可辨识，建议重新上传"
+
+
+class _FakeClock:
+    """`get_now` 的替身：把受理时刻钉进沙盒有表的那个月（`test_ocr_submit.py` 同款）。"""
+
+    def __init__(self, now: datetime) -> None:
+        self.now = now
+
+    def __call__(self) -> datetime:
+        return self.now
+
+
+@pytest.fixture
+def clock(api_client: TestClient) -> _FakeClock:
+    """钉住受理时刻（`app.dependency_overrides[get_now]`，不改生产代码、不 patch 函数）。"""
+    holder = _FakeClock(JULY)
+    api_client.app.dependency_overrides[get_now] = holder
+    return holder
+
+
+def _handler_now() -> datetime:
+    """处理器的时钟：返回**带时区**的 `TODAY`（`clock().date()` 是处理器唯一的取时方式）。"""
+    return datetime.combine(TODAY, time.min, tzinfo=UTC)
+
+
+def _png_with_declared_region(declaration: str | None) -> bytes:
+    """造一张真 PNG；`declaration=None` ⇒ 文件里**没有**脱敏声明。
+
+    声明以 PNG 的 `tEXt` 块写入（`PngInfo.add_text`），故"有没有声明"是**文件里的事实**，
+    被测实现必须真的解码后读出来——与 `test_desensitize.py` 的造图助手同口径。
+    """
+    from PIL import Image
+    from PIL.PngImagePlugin import PngInfo
+
+    image = Image.new("RGB", (20, 20), "white")
+    buffer = io.BytesIO()
+    if declaration is None:
+        image.save(buffer, format="PNG")
+    else:
+        pnginfo = PngInfo()
+        pnginfo.add_text(DECLARATION_KEY, declaration)
+        image.save(buffer, format="PNG", pnginfo=pnginfo)
+    return buffer.getvalue()
+
+
+def _new_source(*, declaration: str | None) -> InMemoryImageSource:
+    """造一个只登记一张图的图像源。
+
+    **逐用例新建**（用例自己造，不共享夹具状态）：跨用例共享会让"A 登记的图"
+    留在 B 用例里，判据就不再只依赖自己造的事实。
+    """
+    source = InMemoryImageSource()
+    source.register(
+        image_key=IMAGE_KEY_OK if declaration is not None else IMAGE_KEY_WITHOUT_DECLARATION,
+        image=_png_with_declared_region(declaration),
+    )
+    return source
+
+
+@pytest.fixture
+def source() -> InMemoryImageSource:
+    """主判据用的图像源（那张**有**脱敏声明的图）。"""
+    return _new_source(declaration=DECLARATION)
+
+
+@pytest.fixture
+def sink() -> InProcessImageSink:
+    """主判据用的进程内落点（用例断言"存进去的确实是脱敏后的字节"）。"""
+    return InProcessImageSink()
+
+
+def _make_handler(
+    api_client: TestClient, *, provider: Any, source: Any, sink: Any, pool: Any
+) -> OcrTaskHandler:
+    """按真 `OcrTaskHandler` 的参数表装一个处理器（**唯一构造点**）。
+
+    `pool` 在主判据里由 `handler_runner` 夹具给（**执行器自己那个池**），
+    在 ②③④ 里由用例给（那三条要走自己造的执行器）。
+    """
+    return OcrTaskHandler(
+        factory=api_client.app.state.engine_factory,
+        provider=provider,
+        source=source,
+        detector=DeclaredRegionDetector(),
+        sink=sink,
+        cpu_pool=pool,
+        settings=api_client.app.state.settings,
+        clock=_handler_now,
+    )
+
+
+class _PoolLedger:
+    """记下"处理器构造时实际收到的那个池"（由 `build_handler` 填、用例判）。
+
+    它让"脱敏跑在执行器的池里"成为**可断言的事实**：`handler_runner` 夹具把
+    `runner.executor` 传进构造器，而这里由**用例自己提供的**构造器记下同一个对象。
+    """
+
+    def __init__(self) -> None:
+        self.received: list[Any] = []
+
+
+@pytest.fixture
+def handler_pool() -> _PoolLedger:
+    """本用例的池账本（见 `_PoolLedger`）。"""
+    return _PoolLedger()
+
+
+@pytest.fixture
+def build_handler(
+    api_client: TestClient,
+    source: InMemoryImageSource,
+    sink: Any,
+    handler_pool: _PoolLedger,
+) -> Any:
+    """交给 `handler_runner` 夹具的构造器（`(provider, cpu_pool) -> TaskHandler`）。
+
+    返回的是 `_RecordingHandler` **包住真处理器**：包的是记录，不是行为
+    （`handle` 逐字委托，异常原样上抛）。被执行的因此始终是产线那条 `handle()`。
+    """
+
+    def _build(provider: SpyOcrProvider, pool: Any) -> _RecordingHandler:
+        handler_pool.received.append(pool)
+        inner = _make_handler(
+            api_client, provider=provider, source=source, sink=sink, pool=pool
+        )
+        return _RecordingHandler(inner)
+
+    return _build
+
+
+class _RecordingHandler:
+    """包住真 `OcrTaskHandler` 的**记录代理**（不改行为：`handle` 逐字委托）。
+
+    ## 为什么必须有它（而不是让夹具直接看执行器的异常）
+
+    `TaskRunner.execute` 的契约是「处理器失败 → 分流成终态，**不重新抛出**」
+    （`task_runner.py:632-669`），故用例拿不到那个 `AiCoreError`。
+    而工单要断言的**终码**（`4003`）只存在于处理器抛出的那个对象上。
+
+    记录点因此放在**紧贴真处理器**的位置：`handle` 里 `try/except AiCoreError`
+    记下对象再 `raise`（**原样上抛，不吞不改**）。于是：
+
+    - 记录的是真处理器真正抛出的对象（不是替身自己编的值）；
+    - 执行器看到的行为逐字不变（同一个异常、同一个时刻）。
+
+    `timeout_s()` 与其它成员一律透传给真处理器，故任务级超时的声明也还是产线那一份。
+    """
+
+    def __init__(self, inner: OcrTaskHandler) -> None:
+        self._inner = inner
+        #: 最近一次 `handle` 抛出的业务异常（`None` = 没抛过）。
+        self.last_exception: AiCoreError | None = None
+
+    def __getattr__(self, item: str) -> Any:
+        return getattr(self._inner, item)
+
+    async def handle(self, task: ClaimedTask) -> None:
+        try:
+            await self._inner.handle(task)
+        except AiCoreError as exc:
+            self.last_exception = exc
+            raise
+
+
+
+class _RecordingRunner(TaskRunner):
+    """记录「处理器抛出的那个异常对象」的真执行器（**只加记录，不改被测行为**）。
+
+    ## 为什么记录点必须在这里
+
+    `execute` 的契约是「处理器失败 → 分流成终态，**不重新抛出**」
+    （`task_runner.py:632-669`），故外面那一层拿不到异常对象。
+    而工单要断言的是**终码**（`4003`），它只存在于处理器抛出的那个对象上
+    （`AiCoreError.code`）。故在 `super().execute()` 之后从处理器实例上抄回来：
+    记的是**处理器真正抛出**的对象，处理器也仍是产线那个类。
+
+    语义边界（如实登记）：它证明「处理器抛了 4003」，**不**证明
+    「执行器把它落成了 FAILED + error_code='4003'」——后者另有判据，本文件不重复。
+    """
+
+    #: 最近一次 `execute` 里处理器抛出的业务异常（`None` = 成功 / 被兜底改写）。
+    failure: AiCoreError | None = None
+
+    def reset(self) -> None:
+        """清空记录（模块级可变状态必须逐用例清，否则会读到上一轮的残留值）。"""
+        type(self).failure = None
+
+    async def execute(self, claimed: ClaimedTask, *, claim: Any = None) -> None:
+        self.reset()
+        await super().execute(claimed, claim=claim)
+        thrown = getattr(self._handlers.get(claimed.task_type), "last_exception", None)
+        if isinstance(thrown, AiCoreError):
+            type(self).failure = thrown
+
+
+@dataclass
+class _Rig:
+    """用例自己驱动的执行器 + 它需要的三个件（逐用例新建，用完 `close()`）。"""
+
+    runner: _RecordingRunner
+    store: SqlTaskLeaseStore
+    locks: InMemoryLockStore
+
+    async def close(self) -> None:
+        await self.runner.aclose()
+
+
+def _make_rig(
+    api_client: TestClient, *, provider: Any, source: Any, sink: Any
+) -> _Rig:
+    """造一个真执行器 + 真处理器（**与 `handler_runner` 夹具同形**，只是注入点由用例定）。
+
+    不经夹具的理由是这几条用例要的输入形态（无声明图 / `empty` 故障 / 全 `None` 置信度 /
+    `fields=None` / `provider=None`）与主判据不同，而夹具的构造器只接 `(provider, pool)`
+    ——参数化夹具会让"用例到底注了什么"变得不可读。
+    **被测对象仍然是同一个 `OcrTaskHandler`**，没有第二份等价实现。
+    """
+    store = SqlTaskLeaseStore(api_client.app.state.engine_factory)
+    locks = InMemoryLockStore()
+    runner = _RecordingRunner(
+        store=store,
+        locks=locks,
+        handlers={
+            "OCR": _RecordingHandler(
+                _make_handler(
+                    api_client,
+                    provider=provider,
+                    source=source,
+                    sink=sink,
+                    pool=cpu_pool(max_workers=1),
+                )
+            )
+        },
+        policies=dict(REGISTRY),
+        config=RunnerConfig(lease_ms=30_000, max_retries=3, concurrency_limit=1),
+    )
+    return _Rig(runner=runner, store=store, locks=locks)
+
+
+async def _drive_one(rig: _Rig) -> None:
+    """领一轮并执行（无任务即断言失败——静默跳过会让用例变成假绿）。"""
+    claimable = rig.store.list_claimable(limit=1, now=JULY)
+    assert claimable, "沙盒里没有可领取的任务：受理那一步没落行"
+    task = claimable[0]
+    claim = await rig.locks.acquire(task.task_id, lease_ms=30_000)
+    assert claim is not None, f"租约取不到（{task.task_id}）"
+    await rig.runner.execute(task, claim=claim)
+
+
+def _submit(api_client: TestClient, *, image_key: str, doc_type: str = DOC_TYPE) -> str:
+    """提交一个任务并返回任务号（每次用**新的显式幂等键**，避免幂等命中）。"""
+    response = api_client.post(
+        "/aicore/ocr",
+        json={"imageKey": image_key, "docType": doc_type},
+        headers={
+            ACCOUNT_ID_HEADER: ACCOUNT_ID,
+            "Idempotency-Key": f"idem-ocr-{uuid.uuid4().hex}",
+        },
+    )
+    assert response.status_code == 202, f"提交失败（{response.status_code}）：{response.text[:300]}"
+    task_id: str = response.json()["data"]["taskId"]
+    return task_id
+
+
+def _result_row(engine: Engine, task_id: str) -> Any:
+    """按分片键读回 `ocr_result_202607` 里那一行（R1：读取必须带分片键）。"""
+    with Session(engine) as session:
+        return OcrRepo().get_by_id(session, task_id, shard=SHARD_JULY)
+
+
+def _task_status(engine: Engine, task_id: str) -> tuple[str, str | None]:
+    """读 `ai_task_202607` 的 `(status, error_code)`（原始列，不经仓储的收窄）。"""
+    with Session(engine) as session:
+        row = session.execute(
+            text("SELECT status, error_code FROM ai_task_202607 WHERE task_id = :tid"),
+            {"tid": task_id},
+        ).one()
+    return str(row[0]), (None if row[1] is None else str(row[1]))
+
+
+# ---------------------------------------------------------------------------
+# ① 主判据：一条链路走通（受理 → 执行器 → 处理器 → 脱敏 → 通道 → 落库）
+# ---------------------------------------------------------------------------
+async def test_pipeline_writes_one_ocr_result_row_with_desensitized_values(
+    api_client: TestClient,
+    sandbox_engine: Engine,
+    clock: _FakeClock,
+    handler_runner: RunnerHarness,
+    spy_provider: SpyOcrProvider,
+    sink: InProcessImageSink,
+    handler_pool: _PoolLedger,
+) -> None:
+    """受理落载荷 → 处理器读载荷 → 脱敏 → Mock 通道 → 落 `ocr_result`。
+
+    四条"形状"断言各自对应一条契约：`fields_json` 非空（`required`）、
+    每条字段含 `confidence` 键（openapi 的 `OcrField`）、`needs_manual_review` 是布尔列、
+    `validity` 在四值枚举内。
+
+    **判别力在本用例的后半段**（脱敏真的发生了）：上面四条在"处理器把**原图键**
+    直接发给通道"的实现上**照样成立**，而那正是合规红线 D4 / R-03 要禁的事。
+    故必须断言"通道拿到的不是原图键、而是本任务脱敏后的键"。
+    """
+    task_id = _submit(api_client, image_key=IMAGE_KEY_OK)
+
+    await handler_runner.run_one(now=JULY)
+
+    result = _result_row(sandbox_engine, task_id)
+    assert result is not None, (
+        "`ocr_result_202607` 里没有这一行：处理器没有写回，或写到了别的月表"
+        "（分片月只能来自 task.created_at，R5）"
+    )
+    assert result.fields_json, "fields 不能为空（契约 required）"
+    assert all("confidence" in field for field in result.fields_json), (
+        f"字段缺少 `confidence` 键：{result.fields_json[:2]}"
+        f"（键名是跨服务契约，逐字取自 openapi 的 OcrField）"
+    )
+    assert result.needs_manual_review in (0, 1)
+    assert result.validity in {"VALID", "EXPIRING", "EXPIRED", "UNKNOWN"}
+
+    assert len(spy_provider.calls) == 1, (
+        f"Provider 被调用了 {len(spy_provider.calls)} 次：本用例只受理了一个任务"
+    )
+    # **池的归属**：处理器必须拿**执行器自己那个池**（`runner.executor`），而不是自建一个
+    # ——两个池会让"这次脱敏跑在哪个池里"失去可判定性（工单 §Step 3 逐字禁止）。
+    # `handler_pool` 记下的是"处理器构造时实际收到的那一个"，故这条断言判的是
+    # 夹具与执行的**同一份事实**。
+    assert handler_pool.received == [handler_runner.inner.executor], (
+        f"处理器拿到的池不是执行器那一个（收到 {handler_pool.received!r}、"
+        f"runner.executor={handler_runner.inner.executor!r}）"
+    )
+    handed_to_provider = spy_provider.calls[0]["image_key"]
+    assert handed_to_provider != IMAGE_KEY_OK, (
+        "Provider 拿到的是**原图**的键：脱敏阶段被跳过（合规红线 D4 / R-03）"
+    )
+    assert handed_to_provider == f"{SINK_KEY_PREFIX}{task_id}", (
+        f"Provider 拿到的键 {handed_to_provider!r} 既不是原图键、也不是本任务脱敏后的键"
+        f"（期望 {SINK_KEY_PREFIX}{task_id}）：脱敏结果可能串到了别的任务上"
+    )
+    assert sink.fetch(image_key=handed_to_provider) != _png_with_declared_region(DECLARATION), (
+        "脱敏输出与输入字节相同：遮盖没有真的发生"
+    )
+
+
+# ---------------------------------------------------------------------------
+# ② 5.1 的验收句逐字：脱敏失败时 Provider **未被调用**
+# ---------------------------------------------------------------------------
+async def test_provider_is_never_called_when_desensitization_fails(
+    api_client: TestClient,
+    sandbox_engine: Engine,
+    clock: _FakeClock,
+) -> None:
+    """**脱敏失败时 Provider 未被调用**（`tasks.md:61` 的验收句，红线 D4 / R-03）。
+
+    这张图没有脱敏声明 ⇒ `desensitize` 按语义 1 抛 `ChannelFailureError`（`4003`）。
+    两条断言缺一不可：`calls == []` 是"外发没有发生"，`code == 4003` 是"失败被看见了"
+    ——一个"静默跳过脱敏"的实现连失败都不会有，于是第二条会红。
+
+    ## 为什么"没有声明"就是脱敏失败（而不是跳过）
+
+    `desensitize` 的语义 1 逐字：「检测不出敏感区域 ⇒ 失败，MUST NOT 当成没有敏感信息放行」。
+    把"没检测到"当"干净"正是 R-03 最危险的失效形态。
+    """
+    source = _new_source(declaration=None)
+    provider = SpyOcrProvider(MockOcrProvider())
+    rig = _make_rig(
+        api_client, provider=provider, source=source, sink=InProcessImageSink()
+    )
+    try:
+        task_id = _submit(api_client, image_key=IMAGE_KEY_WITHOUT_DECLARATION)
+        await _drive_one(rig)
+    finally:
+        await rig.close()
+
+    assert provider.calls == [], (
+        f"脱敏失败却调用了 Provider（{provider.calls}）——违反 D4/R-03："
+        f"未完成脱敏的图像 MUST NOT 外发"
+    )
+    failure = _RecordingRunner.failure
+    assert failure is not None, (
+        "脱敏失败时处理器没有抛出任何 `AiCoreError`：失败被静默吞掉了"
+        "（红线被违反时运维必须看得见）"
+    )
+    assert failure.code == CHANNEL_FAILURE_CODE, (
+        f"脱敏失败的终码应为 {CHANNEL_FAILURE_CODE}（裁定 R2），实际 {failure.code}"
+    )
+    # 可重试类型的第一次失败**不落 error_code**（requeue + 退避，`task_runner.py:1164-1187`），
+    # 故这里钉的是"库没被写坏"：状态回到 `PROCESSING`（等重试）、`error_code` 仍为空。
+    # 真正的"终态码"由上面的 `failure.code` 承担——两者判的是**两件事**（见模块 docstring）。
+    status, error_code = _task_status(sandbox_engine, task_id)
+    assert (status, error_code) == ("PROCESSING", None), (
+        f"第一次 4003 应 requeue（status=PROCESSING、error_code 为空），"
+        f"实际 {(status, error_code)}：写坏了库会让重试链路失去判据"
+    )
+
+
+# ---------------------------------------------------------------------------
+# ③ 裁定 R22：**空字段集 ≠ 4003**（识别不出 ⇒ 转人工 + 落行）
+# ---------------------------------------------------------------------------
+async def test_empty_fields_are_success_with_manual_review_not_channel_failure(
+    api_client: TestClient,
+    sandbox_engine: Engine,
+    clock: _FakeClock,
+) -> None:
+    """裁定 R22 逐字：**空字段集 ≠ 4003**。
+
+    Mock 的 `empty` 故障返回**空字段元组**（`provider/mock.py`），语义是「通道正常返回、
+    但图不可辨识」（白图 / 模板未命中）。处置是落一行 `needsManualReview=true` +
+    建议重传，**不是** `4003`：
+
+    - 判 `4003` 会把"图看不清"混进"通道坏了"的告警口径，两件事的运维动作不同；
+    - 而**有字段但全缺置信度**才是不合契约（R3，见 ④）——那是通道没按契约返回。
+
+    两者必须分开，故本条只钉前者。
+    """
+    source = _new_source(declaration=DECLARATION)
+    provider = MockOcrProvider(script=MockScript(fault=MockFault(kind="empty")))
+    rig = _make_rig(api_client, provider=provider, source=source, sink=InProcessImageSink())
+    try:
+        task_id = _submit(api_client, image_key=IMAGE_KEY_OK)
+        await _drive_one(rig)
+    finally:
+        await rig.close()
+
+    assert _RecordingRunner.failure is None, (
+        f"空字段集被当成了失败：处理器抛出 {_RecordingRunner.failure!r}"
+        f"（R22：识别不出 ⇒ 落行 + 转人工，不是通道失败）"
+    )
+    result = _result_row(sandbox_engine, task_id)
+    assert result is not None, "空字段集没有落结果行（R22 要求 SUCCEEDED + 转人工）"
+    assert result.fields_json == [], f"空字段集应落空列表，实际 {result.fields_json!r}"
+    assert result.needs_manual_review in (1, True), (
+        "识别不出（空字段集）⇒ MUST 转人工复核"
+        "（spec.md「图像不可辨识 ⇒ 转人工并提示重传」）"
+    )
+    assert RETRY_SUGGESTION in (result.suggestions_json or []), (
+        f"suggestions 里缺少固定文案 {RETRY_SUGGESTION!r}：人工端拿不到『重传』这条处置依据。"
+        f"实际 {result.suggestions_json!r}"
+    )
+    # Q2-A：类目比对恒降级（`category_match` 恒 False）⇒ 也必须转人工。
+    assert result.category_match in (0, False)
+
+
+# ---------------------------------------------------------------------------
+# ④ 裁定 R3：**有字段但全缺置信度** ⇒ 不合契约 ⇒ 4003
+# ---------------------------------------------------------------------------
+class _NoConfidenceProvider:
+    """返回**有字段但 `confidence` 全为 `None`** 的 OCR 通道替身（R3 的输入形态）。
+
+    只实现处理器用到的那一个方法：处理器依赖的是 `provider/base.py` 的 `OcrProvider`
+    **结构**（契约 2 的放行面），故"形状够用"的替身在这里是合法输入。
+    `confidence=None` 而**不是** `0.0`：`provider/results.py` 逐字"补 0 是造假数据"。
+    """
+
+    name = "no-confidence"
+    model_version = "no-confidence-v1"
+    prompt_version = "no-confidence-v1"
+
+    async def recognize(
+        self, *, image_key: str, doc_type: str, timeout_s: float
+    ) -> ProviderResult:
+        return ProviderResult(
+            identity=ProviderIdentity(
+                channel="OCR",
+                provider=self.name,
+                model_version=self.model_version,
+                prompt_version=self.prompt_version,
+            ),
+            fields=(OcrField(fieldName="有效期至", value="2027-01-01", confidence=None),),
+            confidence=None,
+        )
+
+
+async def test_fields_without_confidence_fail_the_contract(
+    api_client: TestClient,
+    clock: _FakeClock,
+) -> None:
+    """R3 的另一半：字段**全缺置信度** ⇒ 通道结果不合契约 ⇒ `4003`。
+
+    与 ③ 严格对照——同样的"没有可用置信度"的表象，成因不同、处置不同：
+
+    | 形态 | 处置 |
+    |---|---|
+    | 空字段集（图不可辨识） | 落行 + 转人工 + 建议重传（R22） |
+    | 有字段但全缺置信度（通道不合契约） | `4003` |
+
+    本条的替身把 `confidence` 置 `None`。故它也顺带证明处理器**没有**把 `None`
+    补成 `0.0` 再判成"低置信度"——那会走成 ③ 的转人工分支，把契约违规静默吞掉。
+    """
+    source = _new_source(declaration=DECLARATION)
+    rig = _make_rig(
+        api_client,
+        provider=_NoConfidenceProvider(),
+        source=source,
+        sink=InProcessImageSink(),
+    )
+    try:
+        _submit(api_client, image_key=IMAGE_KEY_OK)
+        await _drive_one(rig)
+    finally:
+        await rig.close()
+
+    failure = _RecordingRunner.failure
+    assert failure is not None, (
+        "字段全缺置信度时处理器没有抛错：不合契约的结果被当成成功放行了"
+        "（下游会拿到一份『看起来有判定』的假结论）"
+    )
+    assert failure.code == CHANNEL_FAILURE_CODE, (
+        f"通道结果不合契约应以 {CHANNEL_FAILURE_CODE} 失败（裁定 R3），实际 {failure.code}"
+    )
+
+
+class _NoFieldsPayloadProvider:
+    """**成功返回但不给 `fields` 载荷**的 OCR 通道替身（`fields=None`）。
+
+    `provider/base.py` 的 `OcrProvider.recognize` 逐字：「识别证照，返回
+    `ProviderResult.fields`（`tuple[OcrField, ...]`）」，且该模块 docstring 写着
+    「失败 MUST 抛 `provider/errors.py` 的异常，**MUST NOT 返回空结果**」。
+    故"成功但没给字段载荷"是本层不认识的一种形态：它既不是"识别不出"（那是空元组，
+    R22 的转人工），也不是通道失败（那该抛异常）。
+
+    ## 为什么必须有这一档（它是 R3 判据判别力的来源）
+
+    R3 的守卫若写成「序列非空但全缺置信度」（`if result.fields and not fields:`），
+    在**空元组**这一格上与 R22 的分支**语义重叠**，而后写的分支会把它遮住——
+    那个 `raise` 于是**不可达**，且没有任何用例看得见。本替身就是那一格：
+    只有把判据写成 `is not None`，它才会落进 R3 而不是被静默降级成"转人工"。
+    """
+
+    name = "no-fields-payload"
+    model_version = "no-fields-payload-v1"
+    prompt_version = "no-fields-payload-v1"
+
+    async def recognize(
+        self, *, image_key: str, doc_type: str, timeout_s: float
+    ) -> ProviderResult:
+        return ProviderResult(
+            identity=ProviderIdentity(
+                channel="OCR",
+                provider=self.name,
+                model_version=self.model_version,
+                prompt_version=self.prompt_version,
+            ),
+            fields=None,
+            confidence=None,
+        )
+
+
+async def test_success_without_fields_payload_fails_the_contract(
+    api_client: TestClient,
+    clock: _FakeClock,
+) -> None:
+    """通道**成功返回但没有 `fields` 载荷** ⇒ 不合契约 ⇒ `4003`（R3 的边界那一格）。
+
+    与 ③（空元组 ⇒ 转人工）严格对照：同样是"没有可用字段"，**形态不同、处置不同**。
+    空元组是"通道正常说了：什么都没识别出"（转人工 + 提示重传）；
+    `fields=None` 是"通道没说这句话"——`base.py` 要求它要么给载荷、要么抛异常，
+    故本层按不合契约拒绝，MUST NOT 私自把它降级成"转人工"
+    （降级会让"通道实现没按契约返回"这件事永远不可见）。
+    """
+    source = _new_source(declaration=DECLARATION)
+    rig = _make_rig(
+        api_client,
+        provider=_NoFieldsPayloadProvider(),
+        source=source,
+        sink=InProcessImageSink(),
+    )
+    try:
+        _submit(api_client, image_key=IMAGE_KEY_OK)
+        await _drive_one(rig)
+    finally:
+        await rig.close()
+
+    failure = _RecordingRunner.failure
+    assert failure is not None, (
+        "通道没给 `fields` 载荷却被当成成功处理了：不合契约的返回被静默降级成"
+        "「转人工」——那会让『通道实现没按契约返回』永远不可见"
+    )
+    assert failure.code == CHANNEL_FAILURE_CODE, (
+        f"`fields=None` 应以 {CHANNEL_FAILURE_CODE} 失败（R3 的边界那一格），"
+        f"实际 {failure.code}"
+    )
+
+
+async def test_missing_ocr_channel_fails_explicitly_with_4003(
+    api_client: TestClient,
+    clock: _FakeClock,
+) -> None:
+    """**本部署不提供 OCR 通道**（`provider=deepseek` / `cloud_vision` 的部署形态）
+    ⇒ 处理器以 `4003` **显式失败**。
+
+    `select_providers` 的选择矩阵里未选中的槽位是 `None`，且那边逐字
+    「MUST NOT 回落到 mock」——故 `None` 必须**显式失败**：静默跳过会让任务停在
+    `PROCESSING` 且没有任何告警；而拿 `AttributeError` 去撞会变成 `5000`
+    （"内部错误"），把"这个部署不提供该通道"这条**部署事实**说成了缺陷。
+
+    判据读的是**处理器抛出的那个异常对象**（`_RecordingRunner.failure`）：
+    `4003` 的成因有多档（脱敏失败 / 通道不可用 / 结果不合契约），本条钉的是
+    "通道不可用"那一档——故失败发生在**脱敏成功之后**（本用例的图有声明，
+    脱敏一定过），把"取图/脱敏失败"那条路径排除掉。
+    """
+    source = _new_source(declaration=DECLARATION)
+    rig = _make_rig(
+        api_client,
+        provider=None,
+        source=source,
+        sink=InProcessImageSink(),
+    )
+    try:
+        _submit(api_client, image_key=IMAGE_KEY_OK)
+        await _drive_one(rig)
+    finally:
+        await rig.close()
+
+    failure = _RecordingRunner.failure
+    assert failure is not None, (
+        "本部署没有 OCR 通道，处理器却什么都没抛：任务会停在 PROCESSING 且没有告警"
+        "（`selector.py` 逐字：调用方拿到 None **必须**报 4003 转人工或拒绝）"
+    )
+    assert failure.code == CHANNEL_FAILURE_CODE, (
+        f"通道不可用应以 {CHANNEL_FAILURE_CODE} 失败（『大模型或视觉 API 失败』那一档），"
+        f"实际 {failure.code}（`5000` 会把部署事实说成内部缺陷；不抛则任务静默卡住）"
+    )
+
+
+# ---------------------------------------------------------------------------
+# ⑤ 会自己过期的判据补完：端到端断言 `needs_manual_review` 与"分级随输出返回"
+#
+# `tests/api/test_confidence_grading.py` 里原有一条
+# `test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet`，它读 `main.py` 源码
+# 断言 `handlers={}` 仍在，并要求第 5 组接线后**补两条端到端判据**：
+#   ① 端到端断言 `ocr_result.needs_manual_review`；
+#   ② 端到端断言分级随输出返回。
+# 本任务接线后那条判据按设计变红，故它已被删掉，判据落到这里。
+# ---------------------------------------------------------------------------
+class _FixedConfidenceProvider:
+    """返回**指定置信度**的单字段 OCR 通道替身（端到端分级的输入）。
+
+    只实现处理器用到的那一个方法（`OcrProvider` 是**结构**子类型，契约 2 的放行面），
+    故"形状够用"的替身在这里是合法输入，而不是绕过被测逻辑。
+    """
+
+    name = "fixed-confidence"
+    model_version = "fixed-confidence-v1"
+    prompt_version = "fixed-confidence-v1"
+
+    def __init__(self, confidence: float) -> None:
+        self._confidence = confidence
+
+    async def recognize(
+        self, *, image_key: str, doc_type: str, timeout_s: float
+    ) -> ProviderResult:
+        return ProviderResult(
+            identity=ProviderIdentity(
+                channel="OCR",
+                provider=self.name,
+                model_version=self.model_version,
+                prompt_version=self.prompt_version,
+            ),
+            fields=(
+                OcrField(
+                    fieldName="有效期至",
+                    value="2027-01-01",
+                    confidence=self._confidence,
+                ),
+            ),
+            confidence=self._confidence,
+        )
+
+
+async def _pipeline_row(
+    api_client: TestClient, engine: Engine, *, confidence: float
+) -> Any:
+    """跑一条完整的"受理 → 执行 → 落库"，返回那一行。
+
+    每档都新受理一个任务（幂等键是新的）：复用同一个任务会让第二次执行读到
+    **上一次**的结果行，"档位跟着置信度走"这条判据就变成"读到了一份旧数据"。
+    """
+    rig = _make_rig(
+        api_client,
+        provider=_FixedConfidenceProvider(confidence),
+        source=_new_source(declaration=DECLARATION),
+        sink=InProcessImageSink(),
+    )
+    try:
+        task_id = _submit(api_client, image_key=IMAGE_KEY_OK)
+        await _drive_one(rig)
+    finally:
+        await rig.close()
+    assert _RecordingRunner.failure is None, (
+        f"置信度 {confidence} 的通道结果被处理器判失败：{_RecordingRunner.failure!r}"
+    )
+    row = _result_row(engine, task_id)
+    assert row is not None, f"置信度 {confidence} 的结果没有落库"
+    return row
+
+
+async def test_low_confidence_field_turns_into_manual_review_end_to_end(
+    api_client: TestClient,
+    sandbox_engine: Engine,
+    clock: _FakeClock,
+) -> None:
+    """**最低那一档**：字段置信度 `0.5`（< `confidence_medium`）⇒ `needs_manual_review=1`。
+
+    端到端（受理 → 真执行器 → 真处理器 → 真落库），判据对象是**库里的那一列**，
+    不是某个替身的返回值。
+
+    ## 为什么"低置信度 ⇒ 转人工"在 M1 **单独判不出来**
+
+    同一个用例里 `category_match` 恒为 False（Q2-A），那一条**本身**就置位了兜底
+    ——故本条的绿灯**可能**来自类目那条判据，而不是置信度那条。这不是缺陷，
+    而是"两条判据取或"的必然结果；判别力的举证因此移到
+    `test_needs_manual_review_judgment_has_discriminating_power`（内存变异，两半各打掉一次）。
+    本用例的价值在另一处：它证明**置信度确实走到了落库的那一列**上
+    （一个忽略 `fields`、只看 `category_match` 的实现会在这里露馅吗？——不会，
+    所以本条**不被当作**分级链路的唯一证据，如实登记这个边界）。
+    """
+    row = await _pipeline_row(api_client, sandbox_engine, confidence=0.5)
+    assert [f["confidence"] for f in row.fields_json] == [0.5]
+    assert bool(row.needs_manual_review) is True, (
+        "低置信度结论没有进人工兜底队列（er.md:40/345：置信度不足 ⇒ 转人工核验兜底）"
+    )
+    assert row.summary, "`summary` 非空是列约束（er.md §7.2）"
+
+
+async def test_output_carries_confidence_and_manual_review_is_always_set(
+    api_client: TestClient,
+    sandbox_engine: Engine,
+    clock: _FakeClock,
+) -> None:
+    """**① + ②**：`ocr_result.needs_manual_review` 端到端有真值，`confidence` 随输出返回。
+
+    ## 这条判据此前**不存在**（会自己过期的登记）
+
+    `test_confidence_grading.py` 的 `test_m1_has_no_ocr_handler_…` 读 `main.py` 源码
+    断言 `handlers={}` 仍在，并要求接线后补两条端到端判据——本任务接线后它变红，
+    判据落到这里（那条登记已删）。
+
+    ## `needs_manual_review` 的**真值**为什么在两档上都是 `1`（这不是失效）
+
+    两条判据取**或**（`service/ocr_service.py::_needs_manual_review`）：
+
+    1. 最弱字段的置信度判级为 `None`/`LOW`；
+    2. `category_match is False`（裁定 Q2-A）。
+
+    而 M1 **拿不到申报类目** ⇒ `evaluate_match` 恒返回 `category_match=False`
+    ⇒ **恒转人工**。这正是"诚实降级"的可观测后果（`ocr_match.py` §三），
+    MUST NOT 被读成"判定失败"、MUST NOT 被"优化"成 `False`。
+    故本用例钉的不是"1 和 0"（那会与 Q2-A 直接冲突），而是：
+
+    - `confidence` **真的随输出返回**（两档各是各的值，不是同一个常量）；
+    - `category_match` **恒为 0/False**（Q2-A 的落库后果）；
+    - `needs_manual_review` 为真（兜底生效）；
+    - `summary` 非空（`er.md` §7.2 的列非空约束 + 人工端要能读到结论）。
+
+    分级随输出返回那一半（②）在 M1 就兑现到"分级所依据的 `confidence` 随输出返回"：
+    `openapi.yaml` 的 `OcrResult` **没有**分级字段，`er.md:63` 的 `confidence_level`
+    列在 M2 的 `VISION_REVIEW` 表上——M1 不为它加列（加列会撞 Task 3.6 的三源比对）。
+    """
+    settings = api_client.app.state.settings
+    low = 0.5
+    high = 0.99
+    assert low < settings.confidence_medium <= settings.confidence_high <= high, (
+        f"两档取值没有分列阈值两侧（low={low} high={high} "
+        f"medium={settings.confidence_medium} high_threshold={settings.confidence_high}）："
+        f"判据的前提不成立"
+    )
+
+    low_row = await _pipeline_row(api_client, sandbox_engine, confidence=low)
+    high_row = await _pipeline_row(api_client, sandbox_engine, confidence=high)
+
+    assert [f["confidence"] for f in low_row.fields_json] == [low]
+    assert [f["confidence"] for f in high_row.fields_json] == [high]
+    assert all("confidence" in field for field in high_row.fields_json), (
+        "`confidence` 没有随输出返回：分级就没有可核的依据（spec.md:58 要求分级随输出返回）"
+    )
+    assert bool(low_row.needs_manual_review) is True
+    assert bool(high_row.needs_manual_review) is True, (
+        "Q2-A：M1 拿不到申报类目 ⇒ `category_match` 恒 False ⇒ 恒转人工。"
+        "若这里为 False，说明处理器漏掉了类目这条判据（或把它当成了 True）"
+    )
+    assert low_row.category_match in (0, False) and high_row.category_match in (0, False), (
+        "`category_match` 应为 False（Q2-A：MUST NOT 冒充比对结果）"
+    )
+    assert low_row.summary and high_row.summary, "`summary` 非空是列约束（er.md §7.2）"
+
+
+def test_needs_manual_review_judgment_has_discriminating_power() -> None:
+    """**判别力自证**：`_needs_manual_review` 的**两条判据各自**都能被判红。
+
+    ## 为什么需要它（上一版是真红过的）
+
+    上一版 ⑤ 想用"LOW ⇒ 1、HIGH ⇒ 0"来判分级跟着置信度走——**那是错的**：
+    M1 下 `category_match` 恒 False（Q2-A）⇒ 恒转人工，HIGH 档也是 `True`。
+    本自证第一次运行也证明了这一点：把"低置信度"那条判据打掉之后，
+    在 `category_match=False` 下结果**仍是** `(True, True)`——两条判据取或，
+    一条恒真就把另一条**完全遮住**。
+
+    故判据必须**分别**在两条判据各自可观测的输入下判：
+
+    | 输入 | 被测判据 | 真值 |
+    |---|---|---|
+    | `category_match=True` + `confidence=0.5` | 低置信度 | `True` |
+    | `category_match=True` + `confidence=0.99` | 低置信度（不触发） | `False` |
+    | `category_match=False` + `confidence=0.99` | 类目降级 | `True` |
+
+    这三格合起来才把两条判据**都**钉住。断言对象是**被测的真实现**
+    （同一个函数对象 + `inspect.getsource` 取的**真源码**做内存变异），
+    阳性对照是三格的真值——都由本用例当场算出，不读被测模块的常量。
+    """
+
+    settings = get_settings()
+    cases: tuple[tuple[bool, float], ...] = ((True, 0.5), (True, 0.99), (False, 0.99))
+    expected = (True, False, True)
+
+    def verdicts(impl: Any) -> tuple[bool, ...]:
+        return tuple(
+            bool(
+                impl(
+                    [{"fieldName": "有效期至", "value": "2027-01-01", "confidence": confidence}],
+                    category_match=category_match,
+                    settings=settings,
+                )
+            )
+            for category_match, confidence in cases
+        )
+
+    original = verdicts(_needs_manual_review)
+    assert original == expected, (
+        f"阳性对照不成立：原实现在 {cases} 上给出 {original}（期望 {expected}）——"
+        f"三格分别对应『低置信度转人工』『高置信度不转』『类目降级转人工』"
+    )
+
+    source = inspect.getsource(_needs_manual_review)
+    category_anchor = "if not category_match:"
+    assert category_anchor in source, (
+        f"变异锚点 {category_anchor!r} 不在真源码里（源码已改形？）：{source}"
+    )
+
+    mutants = {
+        # 去掉"类目降级"那条：第三格（category_match=False + 高置信度）必须变成 False。
+        "去掉类目降级判据": source.replace(
+            category_anchor + "\n        return True", category_anchor + "\n        pass"
+        ),
+        # 去掉"低置信度"那条：第一格（category_match=True + 0.5）必须变成 False。
+        # **只在这一格才看得见**——另两格里它被别的判据遮住（见 docstring）。
+        "去掉低置信度判据": source.replace(
+            "return level is None or level is ConfidenceLevel.LOW", "return False"
+        ),
+    }
+    #: 每个变异体**在哪一格**上与原实现分道扬镳（第 3 格 / 第 1 格）。
+    expected_for_mutant = {
+        "去掉类目降级判据": (True, False, False),
+        "去掉低置信度判据": (False, False, True),
+    }
+    for label, mutated in mutants.items():
+        assert mutated != source, f"变异没有真的改到源码（{label}）：自证的前提不成立"
+        namespace: dict[str, Any] = dict(vars(ocr_service_module))
+        exec(compile(mutated, "<mutant>", "exec"), namespace)
+        mutant = namespace[_needs_manual_review.__name__]
+        assert mutant is not _needs_manual_review, f"变异体与原函数是同一个对象（{label}）"
+        produced = verdicts(mutant)
+        assert produced != original, (
+            f"{label} 之后三格给出 {produced}，与真值 {original} 无法区分：本判据没有判别力"
+        )
+        assert produced == expected_for_mutant[label], (
+            f"{label} 的期望是 {expected_for_mutant[label]}，实际 {produced}"
+            f"（若变了，说明变异没落在它该落的那一格上）"
+        )
diff --git a/services/aicore/tests/conftest.py b/services/aicore/tests/conftest.py
index 22db341..6f520d4 100644
--- a/services/aicore/tests/conftest.py
+++ b/services/aicore/tests/conftest.py
@@ -4,20 +4,21 @@
 """

 from __future__ import annotations

 import inspect
 import os
 import socket
 import uuid
 from collections.abc import AsyncIterator, Iterator
 from contextlib import contextmanager
+from datetime import datetime
 from pathlib import Path
 from typing import TYPE_CHECKING, Any

 import pytest
 from dotenv import dotenv_values
 from fastapi import FastAPI
 from sqlalchemy import text
 from sqlalchemy.engine import Engine
 from sqlalchemy.orm import Session

@@ -144,21 +145,26 @@ if not os.environ.get("DSH_IT_MYSQL_PASSWORD"):
 _INTEGRATION_REDIS_DEFAULTS: dict[str, str] = {
     "DSH_IT_REDIS_HOST": "127.0.0.1",
     "DSH_IT_REDIS_PORT": "6379",
     "DSH_IT_REDIS_DB": "0",
 }

 for _key, _value in _INTEGRATION_REDIS_DEFAULTS.items():
     os.environ.setdefault(_key, _value)

 # 必须在上面注入之后导入：pytest 导入本模块时即完成注入，测试模块随后才 import aicore。
+from aicore.core.errors import AiCoreError  # noqa: E402
+from aicore.core.lease import InMemoryLockStore  # noqa: E402
+from aicore.core.task_runner import ClaimedTask, RunnerConfig, TaskRunner  # noqa: E402
 from aicore.main import create_app  # noqa: E402
+from aicore.repository.task_lease_store import SqlTaskLeaseStore  # noqa: E402
+from aicore.service.task.registry import REGISTRY  # noqa: E402

 if TYPE_CHECKING:
     from fastapi.testclient import TestClient


 @pytest.fixture(scope="session")
 def anyio_backend() -> str:
     return "asyncio"


@@ -360,20 +366,29 @@ class _SandboxSessionFactory:
     def write_session(self) -> Iterator[Session]:
         with Session(self._engine) as session:
             yield session
             session.commit()

     @contextmanager
     def primary_read_session(self) -> Iterator[Session]:
         with Session(self._engine) as session:
             yield session

+    def dispose(self) -> None:
+        """释放引擎：**由组合根在关停期对"自己装配的那个对象"调用**（`main.py` 的关停块）。
+
+        与 `EngineFactory.dispose()` 同名同义。实现为空是因为**引擎的生命周期归本夹具**：
+        `sandbox_engine` 夹具在 `finally` 里 `engine.dispose()`（与组合根"谁创建谁释放"
+        同一条口径）。若写成 `self._engine.dispose()`，关停期会把夹具还没读完的内存库
+        提前关掉，表现为"用例尾部随机关闭"。
+        """
+

 @pytest.fixture
 def sandbox_engine() -> Iterator[Engine]:
     """沙盒引擎（每用例一个内存库，用例间零共享）。"""
     engine = build_sqlite_engine()
     try:
         yield engine
     finally:
         engine.dispose()

@@ -387,20 +402,274 @@ def api_client(sandbox_engine: Engine) -> Iterator[TestClient]:
     反过来（先注入）会在 lifespan 里被真装配覆盖掉，而真装配指向 MySQL。
     """
     from fastapi.testclient import TestClient

     app = create_app()
     with TestClient(app) as client:
         app.state.engine_factory = _SandboxSessionFactory(sandbox_engine)
         yield client


+# ---------------------------------------------------------------------------
+# 处理器用例的口子：`handler_runner` + `spy_provider`（第 5 组 Task 3）
+#
+# ## 为什么必须另起一个夹具，而不是复用 `api_client`
+#
+# `main.py:133` 的判据是 `settings.env != "test"` 才装配执行器——**`env=test` 下
+# 组合根里根本没有执行器**（默认段 MUST NOT 连 Redis，见 `design.md:282`）。
+# 故「受理 → 执行器 → 处理器 → 落库」这条链路在接口用例里**不会被自动驱动**：
+# 受理走 `api_client`，执行那一段必须由用例自己手推一轮。
+#
+# 本夹具就是那个「手推一轮」：**真实的 `TaskRunner`**（`store` = 真 `SqlTaskLeaseStore`
+# 指向沙盒引擎、`locks` = `InMemoryLockStore`、`policies` = 真注册表），
+# 处理器由调用方注入**真实现**。`run_one()` 里的三步等价于 `run_forever` 的一轮：
+#
+# 1. `store.list_claimable(limit=1, now=task.created_at)` —— **显式传 `now`**：
+#    沙盒只建了 `2026-07` / `2026-08` 两张月表，而执行器的墙钟是今天
+#    （`TaskRunner` 刻意**没有** `clock` 形参，理由见 `task_runner.py:515-529`），
+#    直接用 `run_once()` 会去扫一张不存在的月表。故 `now` 取**那个任务自己的
+#    `created_at`**——分片月的唯一来源就是它（`ShardKey` 口径），不是"凑一个能跑的值"；
+# 2. `locks.acquire(...)` —— 真租约（内存实现，不碰 Redis）；取不到即断言失败，
+#    MUST NOT 静默跳过（跳过会让用例变成"什么都没跑"的假绿）；
+# 3. `runner.execute(...)` —— 真执行：`begin_attempt` / 心跳 / 任务级超时 / 失败分流
+#    全都真的在跑。于是「处理器抛 4003」这件事真的会走到执行器的失败分流上。
+#
+# **异常不上抛**：`execute` 按契约把处理器抛出的 `AiCoreError` 分流成终态，
+# 不重新抛出；故夹具把异常记在 `last_ai_core_error` 上供断言，
+# 并把 `error_code` 以**字符串**形态记在 `last_error_code` 上
+# （`ai_task.error_code` 列是 `String(16)`，`mark_failed` 传的就是字符串——
+#  用 `"4003"` 断言与落库口径逐字一致，比 `4003` 少一层"数字还是字符串"的歧义）。
+#
+# ## 为什么替身只做 `spy_provider`，不做 sink / source / detector
+#
+# 后三者**已有生产的进程内替身**（`service/desensitize.py` 的 `InMemoryImageSource` /
+# `InProcessImageSink` / `DeclaredRegionDetector`，M1 的登记缺口的正是它们），
+# 用例直接实例化即可，不需要 conftest 再包一层。
+# `spy_provider` 不同：它要的是「**调用记录**」，而生产 Mock 只暴露 `call_count`
+# （计数拿不到"用的是哪个 imageKey、docType"这两个断言对象）。
+# **MUST NOT** 为测试给生产类加"可替换引擎"入口（工单 §Step 3 逐字），故 spy 写在测试侧。
+# ---------------------------------------------------------------------------
+
+
+class RunnerHarness:
+    """可在测试里手动驱动一轮的**真**执行器（见上方注释块的三步与两条口径）。
+
+    `run_one(now=...)` 的 `now` 由**用例**给：它必须落在沙盒建了 `ocr_result_YYYYMM`
+    的那个月（`2026-07`），而用例正是"把时钟钉进那个月"的人（`get_now` 的替身）。
+    沙盒的 `2026-07` / `2026-08` 与执行器的墙钟（今天）不一致是**沙盒的缩水**，
+    不是被测行为——故这个形参是"把测试现场对齐"，不是"给生产逻辑开后门"
+    （`TaskRunner` 本身仍然没有 `clock` 形参，A9 的裁定未被触碰）。
+    """
+
+    def __init__(self, *, runner: TaskRunner, store: Any, locks: Any) -> None:
+        self._runner = runner
+        self._store = store
+        self._locks = locks
+
+    @property
+    def inner(self) -> TaskRunner:
+        """夹具持有的真执行器（用例断言"注入的池"与"声明的超时"时用它）。"""
+        return self._runner
+
+    @property
+    def last_error_code(self) -> str | None:
+        """最近一次驱动里处理器抛出的**业务码字符串**（`None` = 没抛 / 没失败）。
+
+        形态是 `str`（`"4003"`）而不是 `int`：`ai_task.error_code` 列是 `String(16)`，
+        执行器写回时也是 `str(code)`（`task_runner.py::_handle_failure`），
+        字符串口径与落库口径逐字一致，少一层"数字还是字符串"的歧义。
+
+        取值来源：记录版执行器 `_CodeRecordingRunner.failure`（见那个类的 docstring）。
+        """
+        failure = _CodeRecordingRunner.failure
+        return None if failure is None else str(failure.code)
+
+    async def run_one(self, *, now: datetime) -> None:
+        """领一轮并执行（无任务即断言失败——静默跳过会让用例变成假绿）。"""
+        claimable = self._store.list_claimable(limit=1, now=now)
+        assert claimable, (
+            f"沙盒里没有可领取的任务（窗口 now={now.isoformat()}）：受理那一步没落行，"
+            f"或用例给的 `now` 与沙盒建表的月份不一致"
+        )
+        task = claimable[0]
+        claim = await self._locks.acquire(task.task_id, lease_ms=self._runner.config.lease_ms)
+        assert claim is not None, f"租约取不到（{task.task_id}）：本夹具无法继续驱动"
+        # 处理器抛出的业务码由 `handler_runner` 夹具装的记录版执行器捕获（见该夹具）。
+        await self._runner.execute(task, claim=claim)
+
+
+class _CodeRecordingRunner(TaskRunner):
+    """记录「处理器抛出的业务码」的真执行器（**只加记录，不改被测行为**）。
+
+    ## 为什么记录点必须在这里，而不是在处理器外面包一层
+
+    工单 §Step 3 要的断言是 `handler_runner.last_error_code == "4003"`，而
+    `execute` 的契约是「处理器失败 → 分流成终态，**不重新抛出**」
+    （`task_runner.py:632-669`），故外面那一层**拿不到异常对象**。
+
+    唯一同时满足"记到真值"与"处理器仍是真实现"的位置，是执行器把
+    `handler_task.result()` 的异常取出来的那一处。故覆盖 `execute`：
+    交给 `super()` 跑完（行为逐字不变），事后把处理器代理上的
+    `last_exception`（**处理器自己抛出并捕获的那个对象**）抄到本执行器的实例上。
+
+    **这条记录的语义边界（如实登记）**：它证明的是「处理器抛了 4003」，
+    **不**证明「执行器把它落成了 FAILED + `error_code='4003'`」——后者的判据在
+    `tests/unit/test_task_runner.py` 与 `test_task_lease_store.py`，本条用例不重复。
+
+    `handler.last_exception` 是**用例侧处理器代理**（`tests/api/test_ocr_pipeline.py`
+    的 `_RecordingHandler`）暴露的属性，不是生产类的测试后门：生产 `OcrTaskHandler`
+    里没有任何"给测试看"的字段，`getattr(..., None)` 对没有该属性的处理器是**空操作**
+    （例如别的用例注入的计数处理器），故它不会假装"记到了"什么。
+    """
+
+    #: 最近一次 `execute` 里处理器抛出的业务异常（`None` = 成功、或被兜底改写）。
+    failure: AiCoreError | None = None
+
+    def reset(self) -> None:
+        """逐用例清空记录（模块级可变状态必须逐用例清，否则断言会读到上一轮的残留值）。"""
+        type(self).failure = None
+
+    async def execute(self, claimed: ClaimedTask, *, claim: Any = None) -> None:
+        self.reset()
+        await super().execute(claimed, claim=claim)
+        failure = getattr(self._handlers.get(claimed.task_type), "last_exception", None)
+        if isinstance(failure, AiCoreError):
+            type(self).failure = failure
+
+
+#: 夹具建的 CPU 池线程数。取一个小值即可：本夹具一个用例只驱动一轮，池容量不是判据；
+#: **它的作用恰恰是"处理器必须把脱敏活交到注入的池里"**——处理器若自己另建一个池，
+#: 用例就能从线程名（`cpu_pool` 的 `CPU_THREAD_PREFIX`）看出来。
+_HARNESS_POOL_WORKERS = 2
+
+
+class SpyOcrProvider:
+    """记录 `recognize` 入参的 OCR 通道替身（**其余逐字委托**给被包住的真实现）。
+
+    ## 为什么只能靠"记录"来判定"Provider 被调用了没有"
+
+    `provider/base.py` 的通道没有统一的可观测面（生产 Mock 只有 `call_count`），
+    而工单 §Step 1 的第二条用例要断言的正是「**脱敏失败时 Provider 未被调用**」
+    ——那是合规红线 D4 / R-03 的验收句。故这里把入参记下来：
+    `calls == []` 就是"一次都没发出去"的直接证据，`calls == [该 imageKey]`
+    就是"发出去了、而且用的是脱敏后的键"。
+
+    `name` / `model_version` / `prompt_version` / `model_meta` 用 `__getattr__`
+    **透传**给被包住的真实现：替身只是加了一层记录，MUST NOT 变成"另一份通道实现"
+    （另一份实现会让"血缘字段对不对"这件事没人验）。
+    """
+
+    def __init__(self, inner: Any) -> None:
+        self._inner = inner
+        #: 每次 `recognize` 的入参快照（`image_key` / `doc_type` / `timeout_s`）。
+        self.calls: list[dict[str, Any]] = []
+
+    def __getattr__(self, item: str) -> Any:
+        return getattr(self._inner, item)
+
+    async def recognize(
+        self, *, image_key: str, doc_type: str, timeout_s: float
+    ) -> Any:
+        """记一次调用再原样委托（**不 catch、不改写返回值**）。"""
+        self.calls.append(
+            {"image_key": image_key, "doc_type": doc_type, "timeout_s": timeout_s}
+        )
+        return await self._inner.recognize(
+            image_key=image_key, doc_type=doc_type, timeout_s=timeout_s
+        )
+
+
+@pytest.fixture
+async def handler_runner(
+    api_client: Any,
+    build_handler: Any,
+    spy_provider: Any,
+) -> AsyncIterator[RunnerHarness]:
+    """把**真处理器**放进一个可在测试里手动驱动一轮的真执行器。
+
+    三个依赖的来源与理由：
+
+    - `api_client`：要的是它**已经跑过 lifespan** 的 app——`app.state.settings`
+      与 `app.state.engine_factory`（沙盒替身）都在那里。夹具顺序由 pytest 保证；
+    - `spy_provider`：被执行器驱动的是**同一个** provider 实例，故用例对它的
+      `calls` 断言与处理器真正发出的调用是**同一份事实**。用两个实例会让
+      "调用记录"与"实际调用"变成两件事（那是本组抓过的"自证断言对象是测试自己"的形态）；
+    - `build_handler`：**由测试文件注入的构造器**（一个 `Callable[..., TaskHandler]`）。
+      conftest 不 import 测试模块的处理器工厂，测试模块也不 import conftest 的夹具体，
+      方向是单向的：conftest 只知道"给我一个处理器，我把它装进真执行器"。
+      于是**被测的是产线那条 `handle()`**，不是夹具里另写的一份等价物。
+
+    ## 池的归属（与组合根同一条口径）
+
+    池**先由执行器自建**（`executor` 缺省即 `cpu_pool(config.concurrency_limit)`），
+    再取出来交给处理器：`runner.executor` 是公开属性（`task_runner.py:551`）。
+    于是"执行器与处理器共用同一个池"这件事在夹具里就是**同一个对象**，
+    而释放走 `runner.aclose()`（自建的池由它释放）——
+    既不用手改私有标志（`_owned_executor`），也不必在夹具里再写一份关停顺序
+    （组合根那条由 `test_main_assembly.py` 守）。
+
+    记录版执行器 `_CodeRecordingRunner` 与真执行器逐字同行为（只多一行抄写异常），
+    故 `last_error_code` 记的是处理器**真正抛出**的业务码。
+    """
+    factory = api_client.app.state.engine_factory
+    store = SqlTaskLeaseStore(factory)
+    locks = InMemoryLockStore()
+    runner = _CodeRecordingRunner(
+        store=store,
+        locks=locks,
+        handlers={},
+        policies=dict(REGISTRY),
+        config=RunnerConfig(
+            lease_ms=30_000,
+            max_retries=3,
+            concurrency_limit=_HARNESS_POOL_WORKERS,
+        ),
+    )
+    # 处理器与执行器共用**同一个**池对象（两个池会让"这次脱敏跑在哪个池里"失去可判定性）。
+    # 先建执行器再填处理器：`handlers` 的构造参数**必须**在这里是空的，因为处理器要拿到
+    # `runner.executor` 那个**由执行器自己建的**池（`cpu_pool(config.concurrency_limit)`）
+    # 才能构造——在夹具里另调一次 `cpu_pool(...)` 会造出两个池，
+    # 于是「处理器用的是哪个池」既不是执行器那个、也不可判定（工单 §Step 3 逐字禁止）。
+    # 故这一处是**刻意的**私有赋值：`TaskRunner` 没有"构造后注册处理器"的公开方法
+    # （生产上不需要：组合根在构造时就注好了），为一次性测试装配给它加一个方法
+    # 等于给生产类开一个只为用例存在的入口，工单明确禁止。
+    runner._handlers["OCR"] = build_handler(spy_provider, runner.executor)
+    try:
+        yield RunnerHarness(runner=runner, store=store, locks=locks)
+    finally:
+        await runner.aclose()
+
+
+@pytest.fixture
+def spy_provider(api_client: Any) -> Iterator[Any]:
+    """记录 `recognize` 调用的 OCR 通道替身（**包住生产 Mock**，不是另写一个实现）。
+
+    包装而不是另写：另写一个"只记录、随便返回点东西"的替身会让被测路径失去
+    `provider=mock` 的真实产出（字段名、置信度区间、脱敏值形态全都不一样），
+    于是"字段映射对不对"这件事就没人验了。故这里只拦一次调用、记下入参，
+    其余逐字委托给**真 Mock**（它也是 `select_providers(mock)` 选出来的那个实现）。
+
+    `select_providers` 是**组合根那条真实的选路**（本任务要接上的那根线）：
+    替身不在选路之外自造，而是把选路的结果包一层，故用例同时证明
+    「`provider=mock` 真的选出 OCR 通道」与「处理器用的就是它」。
+    """
+    from aicore.provider.selector import select_providers
+
+    settings = api_client.app.state.settings
+    providers = select_providers(settings)
+    assert providers.ocr is not None, (
+        "provider=mock 的部署应选出 OCR 通道（selector 的第一行）："
+        "选不出来则本夹具无法构造，也说明选择矩阵被判据否证"
+    )
+    yield SpyOcrProvider(providers.ocr)
+
+
 # ---------------------------------------------------------------------------
 # 真实 Redis 的集成夹具（Task 4.7）
 #
 # ## 三条纪律（工单 §3.6）
 #
 # ① **每个用例换一个 key 前缀**（`aicore:test:<uuid>:`）：聚合门禁里同一台 Redis 上
 #    可能同时跑着别的用例/别人手工起的键，固定前缀会让"A 的用例清掉了 B 的键"，
 #    表现为随机的偶发失败；
 # ② **用例结束清理自己的键**，且 **MUST NOT `FLUSHDB`**——那会清掉同机其它测试的状态
 #    （与 MySQL 侧"只 DROP 自己建的演练月分片表，MUST NOT DROP DATABASE"逐字同款）；
diff --git a/services/aicore/tests/integration/test_main_assembly.py b/services/aicore/tests/integration/test_main_assembly.py
index d2ad57c..df0b4bf 100644
--- a/services/aicore/tests/integration/test_main_assembly.py
+++ b/services/aicore/tests/integration/test_main_assembly.py
@@ -425,51 +425,60 @@ def test_lifespan_does_not_assemble_the_runner_in_test_env(

     assert _EVENTS == ["dispose", "flush_logging"], (
         f"env=test 的关停序列应为 ['dispose', 'flush_logging']（只有连接池释放 + 刷日志），"
         f"实际 {_EVENTS}"
     )


 def test_lifespan_assembles_and_stops_in_order_outside_test_env(
     monkeypatch: pytest.MonkeyPatch,
 ) -> None:
-    """②③④⑥ `env="dev"` 时装配、注入空 handler / 整张策略表 / 从 `Settings` 取值，
+    """②③④⑥ `env="dev"` 时装配、注入真 OCR handler / 整张策略表 / 从 `Settings` 取值，
     并按**固定顺序**关停。

     ② 装配点挂上且非 `None`；
-    ③ `handlers={}`（M1 的事实，工单 §2.8）+ `policies=dict(REGISTRY)`（组合根注入）；
+    ③ `handlers={"OCR": …}`（第 5 组 Task 3 起；此前是空 mapping）+
+      `policies=dict(REGISTRY)`（组合根注入）；
     ⑥ **`RunnerConfig` 的三个值来自 `Settings`**（F12(b)：此前把 `lease_ms` 与
       `max_retries` 在装配处对调也 4 passed）；取值**两两不同**，故"装配反了"可被判红；
     ④ 关停顺序：
       `stop.set() → await runner_task（真的等它退出）→ runner.stop()`
       `→ locks.close() → dispose() → flush_logging()`
       ——由事件序列**逐项**钉住。`run_forever.end` 出现在 `runner.stop` **之前**，
       是"等到了执行器退出"的证据（退出需要多轮让出，见 `_RecordingRunner`）。
+
+    **Task 5.3 起组合根多建一个 CPU 池**（`cpu_pool(concurrency_limit)`，同时注入执行器
+    与处理器）：它的释放写在关停块里 `runner.stop()` 之后（谁创建谁释放），
+    但**不进** `_EVENTS`——事件序列是"关停顺序"的判据，而池的**创建方式与注入点**
+    由同文件的 `test_cpu_pool_is_built_once_and_shared_with_both_sides` 用源码级判据守
+    （在事件序列里加一项会让 F7 的顺序判据整体偏移，那不是本任务该付的代价）。
     """
     # 三个值**两两不同**，且都与 `Settings` 的默认值不同：任何一处装反都会被看见。
     settings = _assembly_settings(env="dev", lease_ms=1234, max_retries=7, concurrency_limit=3)
     with _lifespan_app(monkeypatch, env="dev", settings=settings) as (app, client):
         # **发一条真请求来推进事件循环**：`asyncio.create_task(run_forever(...))` 只是**排期**，
         # 被排的协程不保证在 `TestClient.__enter__` 返回前就跑过。
         # 不推进就断言 `_EVENTS` 会变成"偶发为空"的时序赌注（本用例第一版就有这个隐患）。
         # `/health` 不碰库、不碰 Redis，是这里最便宜的推进手段。
         assert client.get("/health").status_code == 200
         runner = app.state.task_runner
         assert runner is not None, "env=dev 时必须装配执行器并挂到 app.state.task_runner"
         assert isinstance(runner, _RecordingRunner), (
             f"装配出来的不是组合根里那一行构造的类：{type(runner).__name__}"
         )
-        # ③ handlers={}：M1 的现状（`service/ocr_service.py` 仍是空壳）
-        assert runner.registered_handlers == (), (
-            f"装配时注入了处理器 {runner.registered_handlers}：M1 的注册表此刻解析不出任何处理器，"
-            f"MUST NOT 用假处理器填满它（工单 §2.8）"
-        )
+        # ③ handlers={"OCR": …}：第 5 组 Task 3 起组合根注入**真处理器**
+        # （此前是空 mapping，M1 的事实，工单 §2.8 的登记）。判据取**键集合恰好**是
+        # `{"OCR"}`：多一个键（例如顺手给 M2 的预留类型塞个假处理器）会在这里红，
+        # 少一个键（处理器又变回空 mapping）同样会红。
+        # `assert_ocr_handlers` 是**判据本体**，判别力自证（`test_ocr_handler_guard_…`）
+        # 把变异体喂给**同一份**判据——自证若复制一份断言，两边会各自漂移。
+        assert_ocr_handlers(runner.registered_handlers)
         # ③ policies=dict(REGISTRY)：键集合必须**恰好**等于注册表
         assert set(runner.registered_policy_types) == set(REGISTRY), (
             f"注入的策略表与注册表不一致："
             f"{sorted(runner.registered_policy_types)} vs {sorted(REGISTRY)}"
         )
         # ⑥ 配置逐项来自 Settings（F12(b)）
         assert runner.config.lease_ms == settings.lease_ms == 1234, (
             f"装配进去的 lease_ms 是 {runner.config.lease_ms}，Settings 里是 {settings.lease_ms}"
         )
         assert runner.config.max_retries == settings.max_retries == 7, (
@@ -487,20 +496,145 @@ def test_lifespan_assembles_and_stops_in_order_outside_test_env(
         )
         assert app.state.engine_factory is not None
         # 装配完成后：只有执行器起来了，清理都还没发生
         assert _EVENTS == ["run_forever.start"], (
             f"关停清理在启动阶段就跑了？实际 {_EVENTS}"
         )

     _assert_shutdown_order(_EVENTS)


+def test_cpu_pool_is_built_once_and_shared_with_both_sides() -> None:
+    """**Task 5.3 的接线判据**：CPU 池**只建一次**，且**同一个池**同时给执行器与处理器。
+
+    ## 它挡的是什么（工单 §Step 3 逐字禁止的那件事）
+
+    组合根若另写一份 `ThreadPoolExecutor(...)`，就会有两个池，"这次脱敏跑在哪个池里"
+    从此**不可判定**——而 `cpu_pool` 的存在理由恰恰是可判定性（线程名带
+    `CPU_THREAD_PREFIX`，`task_runner.py:1343`）。故判据有三条：
+
+    1. 组合根**恰好**调用一次 `cpu_pool(...)`（多一次 = 有第二个池；
+       零次 = 池不是按这个工厂建的）；
+    2. 那次调用的结果同时出现在 `TaskRunner(executor=…)` 与
+       `OcrTaskHandler(cpu_pool=…)` 两个关键字上（关键字名是硬要求：
+       `TaskRunner` 收 `executor`，处理器收 `cpu_pool`——工单 §Step 3 点破了这两个名字）；
+    3. 源码里**没有**裸 `ThreadPoolExecutor(...)` 调用（导入与类型注解不算）。
+
+    **判别力自证在同一个用例内**：把 `cpu_pool(settings.concurrency_limit)` 在内存里
+    换成 `ThreadPoolExecutor(max_workers=settings.concurrency_limit)`（文件从不被写，
+    与 F7 用同一个 `_mutant_main` 手法），同一份判据**必须报第 3 条**。
+    """
+    source = MAIN_PATH.read_text(encoding="utf-8")
+    tree = ast.parse(source)
+
+    def pool_violations(root: ast.AST) -> list[tuple[int, str]]:
+        found: list[tuple[int, str]] = []
+        for node in ast.walk(root):
+            if isinstance(node, ast.Call):
+                func = node.func
+                name = func.id if isinstance(func, ast.Name) else None
+                if name == "cpu_pool":
+                    found.append((node.lineno, "cpu_pool"))
+                if name == "ThreadPoolExecutor":
+                    found.append((node.lineno, "bare-executor"))
+        return found
+
+    violations = pool_violations(tree)
+    pool_calls = [line for line, kind in violations if kind == "cpu_pool"]
+    bare_calls = [line for line, kind in violations if kind == "bare-executor"]
+    assert len(pool_calls) == 1, (
+        f"组合根应当**恰好**调用一次 `cpu_pool(...)`，实际 {pool_calls}："
+        f"多一次意味着出现了第二个 CPU 池（脱敏跑在哪个池里不再可判定）；"
+        f"零次意味着池不是按 `core/task_runner.py` 的工厂建的"
+    )
+    assert not bare_calls, (
+        f"组合根里出现了裸 `ThreadPoolExecutor(...)`（第 {bare_calls} 行）："
+        f"工单 §Step 3 明确 MUST NOT 在组合根另写一份建池方式——"
+        f"两份建池会让『这次脱敏跑在哪个池里』失去可判定性"
+    )
+
+    def pool_keywords(func_name: str) -> list[str | None]:
+        for node in ast.walk(tree):
+            if (
+                isinstance(node, ast.Call)
+                and isinstance(node.func, ast.Name)
+                and node.func.id == func_name
+            ):
+                return [kw.arg for kw in node.keywords]
+        raise AssertionError(f"main.py 里没有调用 {func_name}(...)：装配点不见了")
+
+    assert "executor" in pool_keywords("TaskRunner"), (
+        f"`TaskRunner(...)` 的关键字里没有 `executor`（实际 {pool_keywords('TaskRunner')}）："
+        f"池没交给执行器，它就会自建一个（`task_runner.py:499` 的缺省行为）"
+    )
+    assert "cpu_pool" in pool_keywords("OcrTaskHandler"), (
+        f"`OcrTaskHandler(...)` 的关键字里没有 `cpu_pool`"
+        f"（实际 {pool_keywords('OcrTaskHandler')}）：处理器会拿不到那个池"
+    )
+
+    # 判别力自证：同一个池工厂被换成裸构造器 ⇒ 判据必须报第 3 条。
+    anchor = "cpu_pool(settings.concurrency_limit)"
+    assert anchor in source, f"变异锚点 {anchor!r} 不在 main.py 里：自证的前提不成立"
+    mutated = ast.parse(
+        source.replace(anchor, "ThreadPoolExecutor(max_workers=settings.concurrency_limit)")
+    )
+    mutant_violations = pool_violations(mutated)
+    assert any(kind == "bare-executor" for _line, kind in mutant_violations), (
+        f"把池工厂换成裸构造器之后判据仍然全绿（{mutant_violations}）："
+        f"说明这条判据对『组合根另建一个池』没有判别力"
+    )
+
+
+def assert_ocr_handlers(registered: Sequence[str]) -> None:
+    """**判据本体**：组合根注入的处理器键集合**恰好**是 `{"OCR"}`。
+
+    两个方向都要判，两种错法的处置完全不同：
+
+    - **少了 `OCR`**（回到空 mapping）⇒ 真任务会因装配缺失而 FAILED（`5000`），
+      而"一个处理器都没注册"这件事只在启动日志里出现过一次；
+    - **多了别的键** ⇒ 给 `REGISTRY` 里 M1/M2 未实现的类型塞了处理器
+      （工单 §2.8 逐字 MUST NOT：假处理器会让"该类型不该在这个部署跑"变成静默成功）。
+    """
+    assert set(registered) == {"OCR"}, (
+        f"组合根注入的处理器键集合应为 {{'OCR'}}，实际 {registered}："
+        f"空 mapping 意味着 OCR 任务会因装配缺失而 FAILED（5000）；"
+        f"多出来的键意味着给未实现的类型塞了处理器（工单 §2.8 MUST NOT）"
+    )
+
+
+def test_ocr_handler_guard_discriminates() -> None:
+    """**判别力自证**：同一份 `assert_ocr_handlers` 喂给三种形态，只有真形态通过。
+
+    | 喂进去的 | 期望 |
+    |---|---|
+    | `["OCR"]`（今天组合根的事实） | 通过 |
+    | `[]`（接线之前的形态） | `AssertionError` |
+    | `["OCR", "VISION_REVIEW"]`（顺手给预留类型塞假处理器） | `AssertionError` |
+
+    ## 为什么必须做这一步（本组的老毛病）
+
+    "会自己过期"的那条判据原文是 `runner.registered_handlers == ()`。把它改成
+    `set(...) == {"OCR"}` 只是**换了期望值**——没有证据说明新判据真的能判红。
+    本自证就是那份证据：断言对象是**判据本体**（真源码里的同一个函数），
+    阳性对照是"真形态通过"。
+    """
+    assert_ocr_handlers(["OCR"])  # 阳性对照：不得抛错
+
+    for bogus, why in (
+        ([], "接线之前/之后又变回空 mapping"),
+        (["OCR", "VISION_REVIEW"], "给未实现的预留类型塞了处理器"),
+    ):
+        with pytest.raises(AssertionError, match="处理器键集合"):
+            assert_ocr_handlers(bogus)
+        assert bogus != ["OCR"], f"自证的前提不成立（{why}）"
+
+
 def _assert_shutdown_order(events: Sequence[str]) -> None:
     """**关停顺序的判据本体**（生产用例与 F7 的变异体自证**共用同一份**）。

     顺序是硬要求（工单 §2.7）：先 `stop.set()`、**等执行器真的退出**，再关 Redis，
     最后释放连接池与刷日志。反过来的话，在跑任务的续期会失败——那会被执行器判成
     「租约已失去」而**主动放弃**（`design.md:208` 的语义），表现为一串"无故放弃"的告警，
     而真正的原因是我们先拔了 Redis。

     `run_forever.end` 的位置是**F7 的关键**：它必须在 `runner.stop` **之前**出现，
     否则说明关停块并没有等执行器退出（`await runner_task` 被换成了"让出一次"之类）。

```
