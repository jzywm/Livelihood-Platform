"""Prometheus 文本格式指标（任务 6.4 的「指标可在 Prometheus 端点抓到」）。

运维专用端点：**不写入 openapi.yaml**（网关不路由、契约测试按白名单放行），只暴露进程内脱敏计数。
"""

from __future__ import annotations

from fastapi import APIRouter
from fastapi.responses import PlainTextResponse

from assist.core.metrics import counters
from assist.service.metrics_job import llm_calls_per_request

router = APIRouter(tags=["ops"])


@router.get("/metrics", response_class=PlainTextResponse)
async def prometheus_metrics() -> PlainTextResponse:
    lines: list[str] = []
    for name, value in sorted(counters().snapshot().items()):
        metric = "assist_" + name.replace(".", "_").replace("-", "_")
        lines.append(f"# TYPE {metric} counter")
        lines.append(f"{metric} {value}")
    ratio = llm_calls_per_request()
    lines.append("# TYPE assist_llm_calls_per_request gauge")
    lines.append(f"assist_llm_calls_per_request {ratio}")
    return PlainTextResponse("\n".join(lines) + "\n")
