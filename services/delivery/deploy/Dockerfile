# 履约服务 DELIVERY 镜像（多阶段构建：构建阶段用 Maven，运行阶段用精简 JRE）
# 构建：docker build -f services/delivery/deploy/Dockerfile -t msz/delivery:0.1.0-SNAPSHOT .
# 运行：java -jar /app/delivery.jar（端口 8084）
#
# 说明：DELIVERY 的 pom 已接 spring-boot-maven-plugin，产物是可执行 fat jar，
# 因此按 gateway 的 fat jar 范式构建（不要照抄 ACC 的 classes + lib 方式）。
# 配置与密钥全部走环境变量（DELIVERY_* 等），不 baked 进镜像。

FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /build
COPY pom.xml pom.xml
COPY services/_common/pom.xml services/_common/pom.xml
COPY services/delivery/pom.xml services/delivery/pom.xml
RUN --mount=type=cache,target=/root/.m2 mvn -q -N install
COPY services/_common/src services/_common/src
RUN --mount=type=cache,target=/root/.m2 mvn -q -f services/_common/pom.xml install -DskipTests
COPY services/delivery/src services/delivery/src
RUN --mount=type=cache,target=/root/.m2 mvn -q -f services/delivery/pom.xml package -DskipTests

FROM eclipse-temurin:17-jre
LABEL org.opencontainers.image.title="delivery" \
      org.opencontainers.image.description="民生甄选 · 履约服务 DELIVERY"
WORKDIR /app
COPY --from=build /build/services/delivery/target/delivery-*.jar /app/delivery.jar
ENV JAVA_OPTS="-XX:MaxRAMPercentage=75 -XX:+UseG1GC"
EXPOSE 8084
HEALTHCHECK --interval=10s --timeout=3s --retries=5 \
  CMD ["sh", "-c", "wget -q -O- http://127.0.0.1:8084/health >/dev/null || exit 1"]
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/delivery.jar"]
