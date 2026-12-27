# 助手服务 ASSIST 镜像（多阶段构建：构建阶段装依赖，运行阶段只带 venv 与已安装包）
# 构建：docker build -f services/assist/deploy/Dockerfile -t msz/assist:0.1.0-SNAPSHOT .
# 运行：python -m assist.run（端口由 ASSIST_PORT 指定，默认 8082）
#
# 说明：ASSIST 是 Python 服务，按 pyproject.toml 安装；词表已通过 package-data 打进包。
# 配置与密钥全部走环境变量（ASSIST_*），不 baked 进镜像。

FROM python:3.12-slim AS build
WORKDIR /build
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
COPY services/assist/pyproject.toml ./pyproject.toml
COPY services/assist/src ./src
RUN pip install --no-cache-dir .

FROM python:3.12-slim
WORKDIR /app
COPY --from=build /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ASSIST_HOST=0.0.0.0 \
    ASSIST_PORT=8082
EXPOSE 8082
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8082/assist/health', timeout=3)"]
CMD ["python", "-m", "assist.run"]
