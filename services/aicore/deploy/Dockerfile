# AI 能力中心 AICORE 镜像（多阶段构建：构建阶段装依赖，运行阶段只带 venv、迁移脚本）
# 构建：docker build -f services/aicore/deploy/Dockerfile -t msz/aicore:0.1.0-SNAPSHOT .
# 运行：启动前执行 Alembic 迁移，再以 uvicorn 启动（端口 8083）
#
# 说明：AICORE 是 Python 服务，按 pyproject.toml 安装；启动前用 Alembic 迁移建表。
# 配置与密钥全部走环境变量（AICORE_*），不 baked 进镜像。

FROM python:3.12-slim AS build
WORKDIR /build
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
COPY services/aicore/pyproject.toml ./pyproject.toml
COPY services/aicore/src ./src
RUN pip install --no-cache-dir .

FROM python:3.12-slim
WORKDIR /app
COPY --from=build /opt/venv /opt/venv
RUN mkdir -p /opt/venv/lib/python3.12/deploy/sql
COPY --from=build /build/src/aicore /opt/venv/lib/python3.12/site-packages/aicore
# alembic.ini 的 script_location 以本文件所在目录为锚点，故保留 deploy/sql/migration 目录结构。
COPY services/aicore/alembic.ini /app/alembic.ini
COPY services/aicore/deploy/sql/migration /app/deploy/sql/migration
# repository/sharding.py 以已安装包路径上三级作为 SERVICE_ROOT，运行期读取 deploy/sql/ddl。
COPY services/aicore/deploy/sql/ddl /opt/venv/lib/python3.12/deploy/sql/ddl
ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    AICORE_APP_NAME=aicore \
    AICORE_ENV=dev \
    AICORE_LOG_LEVEL=INFO \
    AICORE_PROVIDER=mock
EXPOSE 8083
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8083/health', timeout=3)"]
# 月度分片迁移必须携带 -x shard_month=YYYYMM（UTC），与 apply_ddl.py / MonthlyShardingInterceptor 口径一致；
# 在容器启动时计算，不写死月份，确保跨月重建镜像或重启后仍自动创建当月三张分片表。
CMD ["sh", "-c", "MONTH=$(date -u +%Y%m) && python -m alembic -c alembic.ini -x shard_month=$MONTH upgrade head && exec python -m uvicorn aicore.main:app --host 0.0.0.0 --port 8083"]
