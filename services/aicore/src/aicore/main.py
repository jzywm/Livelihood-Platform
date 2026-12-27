"""AICORE 组合根。

**唯一允许把具体 Provider / repository 实现注入 service 的位置。**
其余各层 MUST NOT 自行构造具体实现（由 `.importlinter` 的 import-linter 契约强制）。

路由路径不含 `/api/v1` 前缀：GATEWAY 已用 RewritePath 去前缀，
故本服务路由与 openapi.yaml 一致，为 `/aicore/**` 与 `/health`。
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from fastapi import FastAPI
from pydantic import ValidationError
from starlette.types import ASGIApp

from aicore import __version__
from aicore.api import habit, health, mock_oss, ocr, tasks
from aicore.core.config import ConfigRejected, get_settings
from aicore.core.errors import register_exception_handlers
from aicore.core.lease import RedisLockStore
from aicore.core.logging import bootstrap_logging, configure_logging, flush_logging
from aicore.core.task_runner import RunnerConfig, TaskRunner, cpu_pool
from aicore.core.trace import TraceIdMiddleware
from aicore.provider.selector import select_providers
from aicore.repository.session import EngineFactory
from aicore.repository.task_lease_store import SqlTaskLeaseStore
from aicore.service.desensitize import (
    DeclaredRegionDetector,
    ImageSource,
    InMemoryImageSource,
    InProcessImageSink,
)
from aicore.service.mock_object_store import MockObjectStore
from aicore.service.ocr_service import OcrTaskHandler
from aicore.service.task.registry import REGISTRY

# stdlib 日志器（与 `core/config.py` / `core/errors.py` 同一写法）：本模块的日志少而关键，
# 且 stdlib 记录会被 root 上的 JSON 处理器收编，schema 与业务日志逐字一致。
_logger = logging.getLogger(__name__)


def _log_runner_death(task: asyncio.Task[None]) -> None:
    """执行器协程结束时的回调：**异常死亡当场记 ERROR**（A2）。

    为什么需要它：`asyncio.create_task` 的异常在没人 retrieve 之前是"沉默"的，
    而 `runner_task` 正常情况下要到关停才被 `await` —— 于是"执行器已死、进程还活着"
    这件事在整个进程存续期间**没有任何日志**（`/health` 也不查依赖）。
    这是最坏的形态：**看起来一切正常，实际一个任务都不会被领**。

    取消（关停）不算死亡，故 `cancelled()` 与无异常两种都直接返回。
    """
    if task.cancelled():
        return
    failure = task.exception()
    if failure is not None:
        _logger.error(
            "任务执行器协程异常退出：进程仍然存活，但**不会再领取任何任务**"
            "（需要重启；请按上方堆栈定位根因）：%s",
            type(failure).__name__,
            exc_info=failure,
        )


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """启动与关闭钩子（第 2 组的收口位置）。

    顺序是硬要求：

    1. **先装引导日志配置**（`bootstrap_logging()`，Task 2.6 修复轮 1）——它不读配置，故能在
       读配置**之前**跑；没有这一步，第 2 步构造 `Settings` 时发出的规则 3 告警会缺少 JSON
       处理器，落成纯文本（进程的第一行日志不合 schema）；
    2. 读配置（`get_settings()`，进程内只解析一次）。失败即**拒绝启动**——先把阻断项清单写进
       一条结构化 ERROR 日志（此刻引导配置已就位，故这一行同样是 JSON），再抛
       `ConfigRejected`，进程起不来本身就是「拒绝启动」。为什么在抛出前还写一条日志：
       uvicorn 的启动失败栈是**框架的** stderr 明文输出，不进本服务的 JSON 管线；拒绝启动
       恰恰是最该被日志采集器看见的事件（否则它只在运维翻 stderr 时才存在）。记录的内容
       `str(exc)` 只含字段名 / 环境变量名 / 阈值数字，**不含任何配置取值**（见 `core/config.py`）；
    3. 按配置装配结构化 JSON 日志（Task 2.6）——配置里的 `log_level` / `app_name` 在此覆盖
       引导配置的默认值（两者共用同一套 schema 与同一份处理器装卸逻辑，故不重复输出）；
    4. `yield`：进程存活期；
    5. 关闭时刷日志处理器（只刷本服务的，不做别的生命周期工作）。

    **必须 `raise ... from None`**：`from exc` 会把 `__cause__` 设成原始 `ValidationError`，
    而 uvicorn 记录 lifespan 启动失败时带 `exc_info`，`str(ValidationError)` 会回显
    （截断后的）`input_value`——那里面含 `mysql_password` 等原始值。异常链因此会成为一条绕过
    「只用 loc/msg」的泄漏通道。完整推理见 `core/config.py` 模块 docstring。
    （引导配置不改变这一点：它只装日志处理器，不碰异常链。）
    上面那条 ERROR 日志同样只记 `str(ConfigRejected)`——它与异常消息同源，故同一份保证覆盖它。

    依赖装配（Task 3.4 起）、任务执行器（第 4 组）与 **OCR 编排处理器（第 5 组 Task 3）**
    都挂在本钩子里：本模块是唯一允许把具体实现注入 service 的位置。

    **第 4 组 T1 补的一道断链（L2，如实登记）**：本钩子此前**从未写 `app.state.settings`**，
    而 `api/deps.py` 的 `get_settings` 正是从 `request.app.state.settings` 取的。
    在此之前本服务没有任何走 `Depends(get_settings)` 的路由，故该断链一直不可见；
    Task 4.5 一加真实路由就会 `AttributeError`（Starlette `State.__getattr__` 缺属性即抛）。
    修法就是把配置挂上去——**位置紧随校验之后、`yield` 之前**，理由有两条：

    1. 校验失败时**不装配**：一个已被拒绝的配置不该出现在 `app.state` 上，
       否则任何拿到 `app` 的代码都能读到一个"看起来可用"的配置对象；
    2. `configure_logging` 之后装配：日志一旦可用，这条装配事实本身就可被观测。
    """
    bootstrap_logging()
    try:
        settings = get_settings()
    except ValidationError as exc:
        rejected = ConfigRejected.from_validation_error(exc)
        # 阻断项清单已是「可直接打印、不含取值」的多行摘要；JSON 渲染会把换行转义，仍是一行。
        _logger.error("%s", rejected)
        raise rejected from None
    configure_logging(settings)
    # L2 修复：`api/deps.py::get_settings` 的取值来源就在这里。MUST 在 yield 之前。
    app.state.settings = settings
    # Task 4.5：本服务第一批需要数据库的路由（`POST /aicore/ocr`、`GET /aicore/tasks/{taskId}`）
    # 经 `api/deps.py::get_engine_factory` 从 `app.state.engine_factory` 取会话工厂。
    # 与 L2 是同一类断链（装配点缺失 → 首个真实路由 AttributeError），故同一批补上。
    #
    # 构造**不连接**数据库（`create_engine` 惰性，见 repository/session.py），
    # 故这一步不会把「配置错」变成启动期的一次网络等待。
    engine_factory = EngineFactory(settings)
    app.state.engine_factory = engine_factory
    # ------------------------------------------------------------------
    # Task 4.7：任务执行器的装配（领取 → 执行 → 终态 / 退避）
    #
    # **`env == "test" 时 MUST NOT 启动执行器**（工单 §2.7 逐字）：本钩子被每个用
    # `TestClient` 的用例触发，启动执行器等于让每个用例都去连一次 Redis；而默认段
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
    cpu_executor: ThreadPoolExecutor | None = None
    if settings.env != "test":
        locks = RedisLockStore(
            host=settings.redis_host,
            port=settings.redis_port,
            db=settings.redis_db,
        )
        # ------------------------------------------------------------------
        # Task 5.3：OCR 编排处理器的装配（**本任务新增的唯一一处装配**）
        #
        # 四件事按顺序发生，每一步的口径都写在下面对应位置：
        #   ① `select_providers(settings)` —— 把 `Settings.provider` 这**一个**字面量
        #      翻译成三个通道槽位。**在此之前本服务从未调用过它**（零调用点：选择器
        #      与它的用例都在，但组合根一直没接线），故"按配置选通道"这句话
        #      在本次改动之前只是一句注释；
        #   ② `cpu_pool(...)` —— 建**唯一一个** CPU 池；
        #   ③ 同一个池同时注入 `TaskRunner(executor=pool)` 与 `OcrTaskHandler(cpu_pool=pool)`；
        #   ④ `handlers={"OCR": handler}` —— 空 mapping 的现状到此结束。
        #
        # **池只建一次，且用现成的工厂**：`cpu_pool` 的线程名带 `CPU_THREAD_PREFIX`，
        # 于是"这次脱敏跑在哪个池里"在日志与用例里是**可判定的**。在组合根另写一份
        # `ThreadPoolExecutor(...)` 会让"哪次脱敏跑在哪个池里"失去可判定性
        # （工单 §Step 3 逐字禁止），故这里 MUST NOT 重复建池方式。
        # ------------------------------------------------------------------
        providers = select_providers(settings)
        cpu_executor = cpu_pool(settings.concurrency_limit)
        # M1 的脱敏三件套（源 / 落点 / 按声明遮盖的检测器）本来都是**进程内替身**：
        # 真实 OSS 取图与真实人脸 / 车牌检测在 M1 未接入（`service/desensitize.py` 的
        # 模块 docstring 逐条登记了这三处缺口）。
        #
        # W154（08 商户 OCR mock 闭环，默认关闭）：仅当 `AICORE_MOCK_OBJECT_STORE_BASE_URL`
        # 显式设置（`core/config.py` 已 fail-closed 校验：非生产 + mock 通道 + http 回环）
        # 时才装配本机 `MockObjectStore`；**同一个实例**既注入上传路由（`app.state`）
        # 又作为 `OcrTaskHandler(source=...)`（`ImageSource.fetch`），故 mock 上传的字节
        # 能被同一进程的任务取到。未启用时**逐字保持**原 `InMemoryImageSource` 空源路径
        # 与 R27 WARNING（`tests/integration/test_main_assembly.py` 的判据不变）。
        # 这是**本机 mock 闭环，不是真实 OSS**：F4 / G-1 仍开。
        mock_store: MockObjectStore | None = None
        source: ImageSource
        if settings.mock_object_store_base_url is not None:
            mock_store = MockObjectStore(base_url=settings.mock_object_store_base_url)
            # 唯一实例：上传路由从这里取（`api/ocr.py` 读请求 app.state），任务处理器
            # 读同一对象；**禁止**上传路由自己 new 一个或执行器另用 InMemoryImageSource。
            app.state.mock_object_store = mock_store
            source = mock_store
            # 启动 INFO + WARNING（W154 要求；MUST NOT 声称
            # 「真实 OSS 已验证」/「图像上传已闭环」）。
            _logger.info(
                "mock 对象存储替身已启用（仅本机、单进程、重启即丢）：uploads 签发与 OCR 取图"
                "共用同一个 MockObjectStore 实例；这是本机 mock 闭环，不是真实 OSS"
            )
            _logger.warning(
                "mock 闭环，不是真实 OSS：真实 OSS 接入前 F4 / G-1 仍开，"
                "MUST NOT 声称「图像上传已闭环」或「真实 OSS 已验证」"
            )
            image_source_label = "MockObjectStore（本机 mock 替身、非真实 OSS、重启即丢）"
        else:
            # **如实登记的后果**：进程内源是空的，故 `provider=mock` 的部署里真实提交的
            # 任务会在"取原图"那一步以 `4003` 失败（`reason=image-source-missing`），
            # 直到 OSS 取图接入。这不影响端到端判据：处理器用例自己登记图像
            # （测试侧持有同一个源实例）。
            source = InMemoryImageSource()
            image_source_label = (
                "InMemoryImageSource（进程内替身、注册表为空：真实提交会在取图处 4003）"
            )
            # **这条 WARNING 是裁定 R27 的可观测性要求，MUST NOT 删**（工单/台账逐字：
            # 「静默不可接受」）：空源不是偶发故障，而是**100% 的确定性失败**——运维若只看到
            # 下面那条"已装配"的 INFO，会以为 OCR 链路可用，实际每一次真实提交都在取图处
            # `4003`。同一条纪律在 `core/config.py` 对「env=test + mock 通道」这种部署形态
            # 事实上就是打 WARNING（先例）。判据：`tests/integration/test_main_assembly.py`
            # 用 `caplog` 断言它存在，并用内存变异（删掉这一条）证明判据会红。
            _logger.warning(
                "图像源是**进程内替身**（InMemoryImageSource，注册表为空）：真实对象存储未接入，"
                "故此刻 OCR 链路必然在取图处失败（4003、reason=image-source-missing）——"
                "真实提交一张图在本部署跑不通，直到 OSS 取图接入（台账 F4 / 裁定 R27）"
            )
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
        )
        runner = TaskRunner(
            store=SqlTaskLeaseStore(engine_factory),
            locks=locks,
            # Task 5.3 起这里是**真处理器**（此前是空 mapping，M1 的事实，工单 §2.8）。
            # 键是 `er.md` §6.1 的 `ai_task.type` 取值，也是注册表里那一行的键
            # （`REGISTRY["OCR"].handler_ref` 指向 `service.ocr_service`）。
            handlers={"OCR": ocr_handler},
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
            # **池由组合根建、也由组合根释放**（谁创建谁释放）：外部传入的池不归执行器关，
            # 见 `TaskRunner.__init__` 的 docstring（`task_runner.py:506-507`）。
            executor=cpu_executor,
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
        # Task 5.3：如实记一条"已注册处理器数量 + 图像源形态 + 通道形态"。
        # 它不再是装饰性日志——`provider=deepseek` / `cloud_vision` 的部署里 OCR 槽位是 `None`
        # （`select_providers` 的选择矩阵），此时领到的 OCR 任务会以 `4003` 显式失败。
        #
        # **R27（修复轮 1）：这条 INFO 之前会误导**。它只打"ocr 通道=已装配"，
        # 而本部署的图像源是**进程内替身（空注册表）**⇒ 通道装配成功**不等于**链路可用：
        # 真实提交必然在取图处 `4003`。故这里必须把"图像源"这一项一并打出来，
        # 与上面那条 WARNING 一起构成可读的部署形态（MUST NOT 只说通道）。
        _logger.info(
            "任务执行器已启动，已注册处理器 %d 个（并发上限 %d、租约 %dms、任务级重试上限 %d、"
            "provider=%s、ocr 通道=%s、图像源=%s）",
            len(runner.registered_handlers),
            settings.concurrency_limit,
            settings.lease_ms,
            settings.max_retries,
            settings.provider,
            "已装配" if providers.ocr is not None else "未提供（该部署下 OCR 任务将以 4003 失败）",
            image_source_label,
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
    # 故这里把 `await` 包起来：死亡原因记 ERROR 后**继续**关停流程。
    # 资源清理不该因为"另一个组件死过"而整体不做。
    # ------------------------------------------------------------------
    if runner_task is not None and runner_stop is not None:
        runner_stop.set()
        try:
            await runner_task
        except asyncio.CancelledError:
            # **已知边界（F8，如实登记，只登记不修）**：走到这里说明 lifespan 自己
            # **被取消**了（关停被中止，例如进程被强杀、`gather` 取消子任务）。
            # `CancelledError` **必须**原样上抛（吞掉它会让取消语义失效），
            # 而下面的 `runner.stop()` / `locks.close()` / `dispose()` / `flush_logging()`
            # 因此**全部被跳过**——执行器自建的 CPU 池、Redis 连接、数据库连接池都不会被释放。
            #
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
        # 释放**执行器自建**的池（外部注入的池不归执行器管，见 TaskRunner.stop 的 docstring）。
        # Task 5.3 起池由**组合根**建（`cpu_pool(...)` 同时注入执行器与处理器），
        # 故这里 `runner.stop()` 是**空操作**，真正的释放由下面的 `cpu_executor.shutdown` 做——
        # 两处口径必须一致：谁创建谁释放（`main.py` 建池那一行的注释与此处是同一个出处）。
        await runner.stop()
    if cpu_executor is not None:
        # `wait=False`：关停不在这里等脱敏线程收尾（在飞任务由 `await runner_task` 收）。
        # 写在 `runner.stop()` **之后**：执行器已经确认退出，此刻不会再有人往池里提交——
        # 反过来的话，一个刚被派发的处理器会在"提交到已关的池"上拿到 `RuntimeError`。
        cpu_executor.shutdown(wait=False)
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
    # 去决定生产装配点怎么写。替身自己的引擎由它自己的夹具释放（tests/conftest.py）。
    engine_factory.dispose()
    flush_logging()


class _TracedFastAPI(FastAPI):
    """把 traceId 中间件包在**整条 ASGI 栈之外**的应用类。

    为什么不用 `app.add_middleware(TraceIdMiddleware)`：Starlette 固定把用户中间件
    插在 ServerErrorMiddleware **之内**（starlette/applications.py 的
    build_middleware_stack：`[ServerErrorMiddleware] + user_middleware + [ExceptionMiddleware]`）。
    未捕获异常由 ServerErrorMiddleware 在最外层渲染成 500，那条路径会失守两处：

    1. 响应头缺 `X-Request-Id`——500 响应的 send 不经过用户中间件；
    2. 注册在 `Exception` 上的处理器（Starlette 会把它提升为 ServerErrorMiddleware 的
       handler）执行时，中间件的 `finally` 已按 token 回滚上下文，信封只能拿到一个
       **新生成**的 traceId，与网关注入值不符（实测：内层路径下响应头缺失、
       信封 traceId = 新生成的 743a…）。

    故在组合根把中间件包在应用之外：异常处理链仍在它的 `try` 之内。
    其余中间件照旧走标准 add_middleware 通道（在 ServerErrorMiddleware 之内）。
    """

    def build_middleware_stack(self) -> ASGIApp:
        return TraceIdMiddleware(super().build_middleware_stack())


def create_app() -> FastAPI:
    """应用工厂。测试与部署共用，保证装配路径唯一。

    纯装配函数：**不读配置**（必填项的拒绝在 lifespan 启动钩子里，见 Task 2.2）。
    """
    app = _TracedFastAPI(
        title="AI 能力中心服务（AICORE）",
        version=__version__,
        lifespan=lifespan,
        docs_url="/docs",
        openapi_url="/openapi.json",
    )
    app.include_router(health.router)
    # Task 4.5：任务提交与轮询回执（`openapi.yaml` 的 `/aicore/ocr` 与 `/aicore/tasks/{taskId}`）。
    # 两个 router 各自带 `prefix="/aicore"`（与 openapi 路径逐字一致，网关已去掉 /api/v1 前缀）。
    app.include_router(ocr.router)
    app.include_router(tasks.router)
    # 习惯与购买影响因素的无状态计算（`tasks.md` 1.4）：服务端间接口（PROFILE → AICORE），
    # 路径与 `openapi.yaml` 的 `x-external-interfaces` 逐字一致，同样自带 `prefix="/aicore"`。
    app.include_router(habit.router)
    # W154：本机 mock 对象存储上传端点（`include_in_schema=False`，不进 OpenAPI / 产品契约）。
    # 装配是纯函数：未启用（test / 默认）时路由仍存在，但处理函数因缺 `app.state.mock_object_store`
    # 直接 404 fail-closed（见 `api/mock_oss.py`）；store 由 lifespan 在显式启用时创建。
    app.include_router(mock_oss.router)
    # W154：scoped CORS 只作用于 `/aicore/mock-oss/` 前缀（不是全局 `CORSMiddleware`）：
    # 允许来源精确为 H5 本机两个 origin，方法 POST/OPTIONS，allow_credentials=false，
    # 无 `*`、不放行 `X-User-Id`；其他路径不出现任何 `Access-Control-Allow-*`。
    app.add_middleware(mock_oss.MockOssCorsMiddleware)
    # 全局异常处理器（Task 2.3）：业务异常 / 框架 HTTPException（路由 404、405 等）/
    # 框架 422 / 未预期异常，四条路径统一映射为平台信封（无体状态按框架契约回无体响应）。
    # 注册只改 app.exception_handlers，不读配置，create_app() 仍是纯装配函数。
    register_exception_handlers(app)
    return app


app = create_app()
