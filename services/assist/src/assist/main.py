"""ASSIST 应用装配：路由、trace 中间件、统一异常 → Envelope。"""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from assist import __version__
from assist.api import chat as chat_api
from assist.api import feedback as feedback_api
from assist.api import guide as guide_api
from assist.api import health as health_api
from assist.api import metrics as metrics_api
from assist.api import navigate as navigate_api
from assist.api import prometheus as prometheus_api
from assist.api import operate as operate_api
from assist.api import quick_actions as quick_actions_api
from assist.api import recommend as recommend_api
from assist.api import session as session_api
from assist.api.deps import AppContext, build_context
from assist.core.config import load_settings
from assist.core.envelope import fail
from assist.core.errors import AssistError
from assist.core.logging import configure_logging, get_logger, log_event
from assist.core.nacos import build_nacos_watcher
from assist.core.metrics import RedisCounters, configure_counters
from assist.core.trace import bind_trace_id, get_or_create
from assist.queue.rabbitmq import RabbitMqPublisher, build_consumer
from assist.service.metrics_job import MetricsJob
from assist.service.metrics_scheduler import MetricsScheduler
from assist.service.task_handlers import build_handlers

logger = get_logger("assist.api")


def create_app(ctx: AppContext | None = None) -> FastAPI:
    # tasks.md 1.3 / design.md「Risks」：日志必须先于 build_context 装配。profile 端口的装配
    # 日志（`assist.profile_port.ready` / `…missing_internal_token`）是在 build_context →
    # `_build_profile_port` 内发出的；若等装配完成再 configure_logging，真实启动时 INFO 会因
    # root 尚未挂 JSON handler 而丢失，WARNING 只能走 lastResort 的裸消息（丢 event 与 path 字段），
    # 「启动日志可见最终路径与适配器」就不成立。
    # 未注入 ctx 时先按环境装载一次 settings 仅供配置日志；build_context 内部会再装载一次
    # （load_settings 只是对环境变量的纯读取，不做 I/O，也不会抛异常）。
    # configure_logging 幂等：重复调用只更新级别，不会重复挂 handler。
    bootstrap = ctx.settings if ctx is not None else load_settings()
    configure_logging(bootstrap.log_level, audit_sink=bootstrap.audit_log_path or None)
    context = ctx if ctx is not None else build_context()
    app = FastAPI(title="民生甄选 · 助手服务 ASSIST", version=__version__)
    app.state.ctx = context

    @app.middleware("http")
    async def trace_middleware(request: Request, call_next):
        trace_id = get_or_create(request.headers.get("X-Trace-Id"))
        bind_trace_id(trace_id)
        response = await call_next(request)
        response.headers["X-Trace-Id"] = trace_id
        return response

    @app.exception_handler(AssistError)
    async def handle_assist_error(request: Request, exc: AssistError):
        from assist.core.trace import current_trace_id

        log_event(logger, "assist_error", code=exc.code, message=exc.message, path=request.url.path)
        return JSONResponse(status_code=exc.http_status, content=exc.to_envelope(current_trace_id()))

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(request: Request, exc: RequestValidationError):
        from assist.core.trace import current_trace_id

        return JSONResponse(status_code=400, content=fail(1001, "参数缺失或格式错误", current_trace_id()))

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception):
        from assist.core.trace import current_trace_id

        log_event(logger, "unhandled_error", level="ERROR", message="内部错误")
        return JSONResponse(status_code=500, content=fail(5000, "内部错误", current_trace_id()))

    app.include_router(health_api.router)
    app.include_router(chat_api.router)
    app.include_router(session_api.router)
    app.include_router(feedback_api.router)
    app.include_router(navigate_api.router)
    app.include_router(operate_api.router)
    app.include_router(quick_actions_api.router)
    app.include_router(recommend_api.router)
    app.include_router(guide_api.router)
    app.include_router(metrics_api.router)
    app.include_router(prometheus_api.router)
    return app


def start_background(app: FastAPI) -> None:
    """启动生产后台件：Nacos 监听、RabbitMQ 消费、日指标调度。

    只在 `assist.run` 的真实启动路径调用；测试用 `create_app(ctx)` 不启动线程，
    避免「导入 main 就写 Redis / 建线程」。
    """

    context: AppContext = app.state.ctx
    settings = context.settings

    # 任务 10.3：多副本计数聚合（生产启动才切 Redis；测试/单机保持进程内）
    if settings.redis_url:
        configure_counters(RedisCounters(settings.redis_url))

    # 任务 10.1：Nacos 监听（启动先拉一次，再按 interval 轮询；失败保留上一版）
    if settings.nacos_enabled and context.watcher is None:
        base_url = settings.nacos_server
        if "://" not in base_url:
            base_url = f"http://{base_url}"
        nacos_watcher = build_nacos_watcher(
            context.config,
            context,
            base_url=base_url,
            namespace=settings.nacos_namespace,
            group=settings.nacos_group,
            interval_seconds=settings.nacos_interval_seconds,
        )
        nacos_watcher.run_once()
        nacos_watcher.start()
        app.state.nacos_watcher = nacos_watcher

    # 任务 10.4：RabbitMQ 非交互消费（未配置 URL 则不启动，保持单进程可用）
    if settings.rabbitmq_url:
        task_consumer = build_consumer(
            settings,
            build_handlers(
                safety=context.safety,
                metrics_job=MetricsJob(context.metrics_store),
                feedback=context.feedback,
            ),
        )
        if task_consumer is not None:
            task_consumer.start()
            app.state.task_consumer = task_consumer
        # 评价提交后投递 feedback_reflux，由同一消费者回流（不投对话文本）
        context.feedback.on_submit = RabbitMqPublisher(settings.rabbitmq_url).publish_feedback

    # 任务 10.3：日聚合调度（进程内按 UTC 日切，多副本同日覆盖写幂等）
    scheduler = MetricsScheduler(MetricsJob(context.metrics_store))
    scheduler.start()
    app.state.metrics_scheduler = scheduler


def stop_background(app: FastAPI) -> None:
    """停止后台件；可重复调用。"""

    for name in ("metrics_scheduler", "task_consumer", "nacos_watcher"):
        worker = getattr(app.state, name, None)
        if worker is not None:
            worker.stop()


app = create_app()
