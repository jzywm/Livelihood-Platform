# Tasks

> 两个备选已在 proposal 之外由本变更裁决（不单独立 design）：① 插件版本集中在根 `pom.xml` 的 `pluginManagement`，而非七个模块各写一份——避免版本漂移；② 服务启动用 `scripts/run-service.mjs` 而不是扩 `infra/docker-compose.yml`——服务代码在宿主上热改，容器化会引入镜像重建与端口映射两处额外摩擦。

## 1. 构建产出可执行包

- [x] 1.1 根 `pom.xml` 的 `<build><pluginManagement>` 内声明 `org.springframework.boot:spring-boot-maven-plugin`（`repackage` 执行、`mainClass` 留空由插件自动探测），版本与 Spring Boot 依赖管理一致。验证：`mvn -o -q -DskipTests package` 退出码 0，且 `mvn -o help:effective-pom -pl services/prod` 的输出含该插件。
- [x] 1.2 七个可启动服务（`acc`、`cred`、`delivery`、`gateway`、`prod`、`profile`、`trade`）的 `pom.xml` 各加一行 `<plugin>` 引用（不写版本号），使 `repackage` 生效。验证：`mvn -o -q -DskipTests package` 后，各自的 `target/*.jar` 含 `BOOT-INF/classes` 且 `META-INF/MANIFEST.MF` 有 `Main-Class: org.springframework.boot.loader.launch.JarLauncher`。
- [x] 1.3 逐个验证可执行性：对每个服务的 jar 执行 `java -jar <jar> --help`（或带一个必然 fail-fast 的缺参环境）确认不再报 `no main manifest attribute`。验证：七个 jar 全部不再出现该报错；至少 `gateway` 在缺 `GATEWAY_JWT_SECRET` 时以可读信息退出。

## 2. 启动脚本与前置校验

- [x] 2.1 新增 `scripts/run-service.mjs`：用法 `node scripts/run-service.mjs <service>`；内置每个服务的必需环境变量清单（`gateway`: `GATEWAY_JWT_SECRET`；`prod`/`trade`: `*_DB_URL`、`*_DB_PASSWORD`，`trade` 另需 `TRADE_REDIS_URI`），缺项时一次性列出全部缺失名并以非零码退出，**不打印变量取值**。验证：`node scripts/run-service.mjs gateway` 在无环境变量时非零退出并列出 `GATEWAY_JWT_SECRET`；补上后能启动并监听 8081。
- [x] 2.2 脚本接受 `--dry-run`：只做前置校验并打印将要执行的 `java -jar` 命令（jar 路径与端口），不真正拉起进程。验证：`node scripts/run-service.mjs trade --dry-run` 输出命令且退出码 0，进程表中无新增 java。
- [x] 2.3 脚本为缺 jar 的情况给出「先构建」的提示而不是 `ENOENT` 堆栈。验证：删除某服务 `target/*.jar` 后运行脚本，输出提示含 `mvn -DskipTests package` 且退出码非 0。

## 3. 运行文档

- [x] 3.1 `docs/standards/06-环境搭建与本地运行.md` 新增「起依赖 → 构建 → 起服务」三节，命令可复制执行，并列出每个服务的端口与必需环境变量。验证：按文档从干净状态（`target/` 已删）逐条执行，服务全部就绪；文档中的端口与 `docs/联调口径/env.md` E-09 一致。
- [x] 3.2 文档写明「缺环境变量时的报错长什么样」与「网关密钥从哪来」，避免下次又在 `afterPropertiesSet` 里读堆栈。验证：文档含 `GATEWAY_JWT_SECRET` 的取值方式与失败示例输出各一处。

## 4. 端到端演练（解锁小程序联调）

- [x] 4.1 按新文档从零拉起 `mysql` + `redis` + `prod` + `trade` + `gateway`，用 `curl` 验证：网关 `/api/v1/prod/items/recommended` 与 `/health` 返回契约信封（非 502/404）。验证：两条 curl 的 `code` 字段为 0 或业务码，`traceId` 非空；`netstat` 显示 8081/8086/8087 监听。
- [x] 4.2 回填 `complete-miniprogram-consumer`（已归档）的 `6.1–6.3` 前置条件说明：在 `apps/miniprogram/docs/05-交付记录.md` 的「未完成」条目下补一行「服务启动路径已具备，见 `docs/standards/06`」，不改其余结论。验证：`docs/05` 该条目含指向 06 文档的引用，且仍保留「未联调」结论。

## 5. 门禁

- [x] 5.1 `mvn -o -q -DskipTests package` 全模块通过；`node scripts/check-java-layering.mjs` 与本次改动前一致（无新增 violation）。验证：两条命令退出码符合预期，layering 的 violations 计数不增加。
- [x] 5.2 `pnpm lint`、`pnpm typecheck`、`openspec validate add-service-launch --strict`、`git diff --check` 均退出码 0。验证：四条命令逐条实跑并记录。

## 6. acc / cred 运行配置（2026-12-02 追加）

- [x] 6.1 新增 `services/acc/src/main/resources/application.yml`：端口 `${SERVER_PORT:8080}`、`spring.application.name`、`acc.redis.*`；**不覆盖** `internal-token` / `callback-secret` / `jwt-secret`（写空值会把类内本地缺省覆盖成空串，实测导致 HMAC 验签器以 `Empty key` 启动失败）。验证：`mvn -o -q -pl services/acc -DskipTests package` → 0；`node scripts/run-service.mjs acc` 启动日志含 `Started AccApplication`、8080 监听。
- [x] 6.2 新增 `services/cred/src/main/resources/application.yml`：端口 `${SERVER_PORT:8085}`、`cred.db-url/user/password`、`cred.redis-uri`、`allow-in-memory-redis`、`internal-token`、`crypto-key`、`hmac-key`、出向地址，密钥项全部走 `${ENV:}` 且不设缺省（缺失即 fail-closed）。验证：`CRED_HMAC_KEY`/`CRED_CRYPTO_KEY` 用 32 字节 Base64 注入后启动，日志含 `Started CredApplication`、8085 监听。
- [x] 6.3 `scripts/run-service.mjs` 支持 acc / cred：移除 `notRunnable`，`acc` 无必需变量、`cred` 必需 `CRED_HMAC_KEY` 与 `CRED_CRYPTO_KEY`。验证：`node scripts/run-service.mjs cred` 缺密钥时列名退出；补齐后正常启动。
- [x] 6.4 回填文档与交付记录：`docs/standards/06` §3.5 表格把 acc/cred 从「暂不可启动」改为可启动并补探活口径；`apps/miniprogram/docs/05` 更正上一版「acc/cred 无法启动」的结论。验证：06 文档含 `/acc/captcha` 探活示例与「无 `/health` 映射」说明；05 中不再出现「acc/cred 仍缺 application.yml 无法启动」。
- [x] 6.5 端到端验证：网关 → ACC 走通。验证：`curl http://127.0.0.1:8081/api/v1/acc/captcha` 返回 `code=0` 且 `traceId` 非空（首次冷启动 504，二次 200，已记录为已知现象）。

## Workflow follow-up

- **已知缺口**：`acc` 的数据源仍是 `PlaceholderDataSource`、`cred` 的 `crypto-key` 等密钥必须由部署方注入；两者都**没有 `/health` 映射**，探活要用真实端点（已在 `docs/standards/06` §3.5 写明）。
- 归档时把 delta 合入 `delivery-baseline` 主 spec，并在 `AI_DEV_LOG/` 当日文件记录收口结论。