# 网关服务镜像(多阶段构建:构建阶段用 Maven,运行阶段用精简 JRE)
# 构建:docker build -f services/gateway/deploy/Dockerfile -t msz/gateway:0.1.0-SNAPSHOT .
# 运行:java -jar gateway.jar(可执行 fat jar,端口 8081)

FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /build
# 根聚合 POM 是全部模块的 parent（relativePath=../../pom.xml）：
# ① 必须拷入，否则模块构建报 Non-resolvable parent POM；
# ② 还必须 `mvn -N install` 把它装进本地仓库，否则解析 com.msz:common
#    的 POM 时会找不到它的 parent（msz-platform:pom）。
# 注：本镜像只构建 _common + gateway，故只需这两个模块的 POM（acc 的 POM 一并拷入仅为父 POM 解析留位）；
#     已裁剪 / 仓内不存在的模块目录不得出现在 COPY 列表——路径不存在会让构建直接失败（2026-11-21 清理）。
COPY pom.xml pom.xml
COPY services/_common/pom.xml services/_common/pom.xml
COPY services/acc/pom.xml services/acc/pom.xml
COPY services/gateway/pom.xml services/gateway/pom.xml
RUN --mount=type=cache,target=/root/.m2 mvn -q -N install
# 先装公共组件(网关依赖 com.msz:common),再打网关包；测试不参与镜像构建（与 ACC 等 Dockerfile 一致，
# 同时避免下载 _common 的 test 范围依赖 mariaDB4j-db-linux64，约 120MB 的大包）
COPY services/_common/src services/_common/src
RUN --mount=type=cache,target=/root/.m2 mvn -q -f services/_common/pom.xml install -Dmaven.test.skip=true
COPY services/gateway/src services/gateway/src
RUN --mount=type=cache,target=/root/.m2 mvn -q -f services/gateway/pom.xml package -Dmaven.test.skip=true

FROM eclipse-temurin:17-jre
LABEL org.opencontainers.image.title="gateway" \
      org.opencontainers.image.description="民生甄选 · 网关服务 GATEWAY(平台唯一统一入口与唯一鉴权点)"
WORKDIR /app
COPY --from=build /build/services/gateway/target/gateway-*.jar /app/gateway.jar
# 无状态服务:配置与密钥全部走环境变量(KMS / GATEWAY_JWT_SECRET),不 baked 进镜像
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75 -XX:+UseG1GC"
EXPOSE 8081
# 健康检查:依赖不可用时 /gateway/health 返回 503,容器编排据此摘除实例
HEALTHCHECK --interval=10s --timeout=3s --retries=3 \
  CMD ["sh", "-c", "wget -q -O- http://127.0.0.1:8081/gateway/health >/dev/null || exit 1"]
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/gateway.jar"]
