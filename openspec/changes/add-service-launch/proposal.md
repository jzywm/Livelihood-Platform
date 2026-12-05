# Proposal

## Why

本仓的 Java 服务**没有任何可用的启动方式**：`gateway` / `prod` / `trade` 三份 `target/*.jar` 都是普通包（`java -jar` 报 `no main manifest attribute`），三个 `pom.xml` 都没有 `spring-boot-maven-plugin`；`mvn spring-boot:run` 在离线仓库里找不到插件前缀；`docs/standards/06-环境搭建与本地运行.md` 里搜不到任何服务启动说明。后果是联调只能靠某个人在 IDE 里点运行——换机器、换会话就复现不了，`complete-miniprogram-consumer` 的 `6.1–6.3` 正是因此被判「环境缺失」而非「已验证」。

`delivery-baseline` 已经把「依赖可一键启动」写成要求，但只覆盖 MySQL/Redis，没有覆盖**服务进程本身**。本变更补上这一段。

## What Changes

- 在 `pom.xml` 的 `pluginManagement` 内统一声明 `spring-boot-maven-plugin`（含 `repackage` 执行与 `mainClass` 自动探测），各服务 `pom.xml` 只保留一行 `<plugin>` 引用，避免七个模块各写一套版本号。
- 为可启动服务（`gateway`、`prod`、`trade`，以及后续 `acc`/`cred`/`aicore`/`assist`/`profile` 等已实现服务）产出可执行 jar；`mvn -DskipTests package` 后 `java -jar` 可直接拉起。
- 新增根级启动脚本 `scripts/run-service.mjs`：按服务名读取该服务的必需环境变量清单，缺项即在启动前报错并列出缺哪几个（不打印密钥值），再以 `java -jar` 拉起。**BREAKING**：无。
- 把「怎么起依赖、怎么起服务、每个服务要哪些环境变量」写进 `docs/standards/06-环境搭建与本地运行.md`，命令可复制执行。
- 网关的 `GATEWAY_JWT_SECRET` 等必填项在文档与脚本里都列为**启动前置**，缺项时脚本 fail-fast，不再让服务在 `afterPropertiesSet` 里抛出难读的堆栈。

## Capabilities

### New Capabilities

无——本变更不引入新能力域。

### Modified Capabilities

- `delivery-baseline`：新增「服务进程可一条命令启动」要求——构建产物可执行、必需环境变量在启动前校验、启动命令可复制执行，且与既有的「依赖编排一键启动」共同构成可复现的本地运行基线。

## Impact

- **构建**：根 `pom.xml`（`pluginManagement`）、`services/{gateway,prod,trade}/pom.xml`。
- **脚本**：新增 `scripts/run-service.mjs`。
- **文档**：`docs/standards/06-环境搭建与本地运行.md`。
- **不改**：业务代码、接口契约、库表、`apps/**`。产出的可执行 jar 仅在 `target/` 下，不入库。
- **解锁**：`complete-miniprogram-consumer` 归档时留下的 `6.1–6.3` 端到端联调，以及后续任何需要多服务同时运行的工作。