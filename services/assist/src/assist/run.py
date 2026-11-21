"""生产启动入口：uvicorn 不另配 log_config，日志只由 configure_logging 装配。

`uvicorn.run(..., log_config=None)` 会跳过 uvicorn 自带的日志配置，避免与
`assist.core.logging.configure_logging` 形成两套 root handler（任务 10.7）。
容器/发布系统可用 `python -m assist.run`；端口与 host 可用环境变量覆盖。
"""

from __future__ import annotations

import os

import uvicorn

from assist.main import app, start_background, stop_background


def main() -> None:
    start_background(app)
    try:
        uvicorn.run(
            app,
            host=os.getenv("ASSIST_HOST", "0.0.0.0"),
            port=int(os.getenv("ASSIST_PORT", "8000")),
            log_config=None,
        )
    finally:
        stop_background(app)


if __name__ == "__main__":
    main()
