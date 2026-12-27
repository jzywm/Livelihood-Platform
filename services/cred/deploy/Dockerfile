# 授信/商户服务 CRED 镜像（多阶段构建：构建阶段用 Maven，运行阶段用精简 JRE）
# 构建：docker build -f services/cred/deploy/Dockerfile -t msz/cred:0.1.0-SNAPSHOT .
# 运行：java -jar /app/cred.jar（端口 8085）
#
# 说明：CRED 的 pom 已接 spring-boot-maven-plugin，产物是可执行 fat jar，
# 因此按 gateway 的 fat jar 范式构建（不要照抄 ACC 的 classes + lib 方式）。
# 配置与密钥全部走环境变量（CRED_* / CRED_HMAC_KEY / CRED_CRYPTO_KEY 等），不 baked 进镜像。

FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /build
# 根聚合 POM 是各模块的 parent（relativePath=../../pom.xml）：
# ① 必须拷入，否则模块构建报 Non-resolvable parent POM；
# ② 还必须 `mvn -N install` 把它装进本地仓库，否则解析 com.msz:common
#    的 POM 时会找不到它的 parent（msz-platform:pom）。
# 只 COPY 当前服务需要的模块；仓内不存在的模块目录不得出现在 COPY 列表。
COPY pom.xml pom.xml
COPY services/_common/pom.xml services/_common/pom.xml
COPY services/cred/pom.xml services/cred/pom.xml
RUN --mount=type=cache,target=/root/.m2 mvn -q -N install
# 先装公共组件（CRED 依赖 com.msz:common），再打 CRED 包（测试不参与镜像构建）
COPY services/_common/src services/_common/src
RUN --mount=type=cache,target=/root/.m2 mvn -q -f services/_common/pom.xml install -DskipTests
COPY services/cred/src services/cred/src
RUN --mount=type=cache,target=/root/.m2 mvn -q -f services/cred/pom.xml package -DskipTests

FROM eclipse-temurin:17-jre
LABEL org.opencontainers.image.title="cred" \
      org.opencontainers.image.description="民生甄选 · 授信/商户服务 CRED"
WORKDIR /app
COPY --from=build /build/services/cred/target/cred-*.jar /app/cred.jar
# 无状态服务：配置与密钥全部走环境变量，不 baked 进镜像
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75 -XX:+UseG1GC"
EXPOSE 8085
# 健康检查：未登录访问商户列表返回 401、已登录返回 200，两者都说明进程与鉴权链路可用
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD ["sh", "-c", "wget -q -S -O /dev/null 'http://127.0.0.1:8085/cred/merchants?page=1&size=1' 2>&1 | grep -qE 'HTTP/1[.][01] (200|401)'"]
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/cred.jar"]
