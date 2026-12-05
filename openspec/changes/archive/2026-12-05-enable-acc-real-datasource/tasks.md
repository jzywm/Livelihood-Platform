# Tasks

> design 按条件跳过：本变更只有一个技术取舍（连接池用 Spring Boot 的 `DataSourceBuilder`，而非自建 Hikari），已由 delta spec 的三个 Scenario 约束住，无需单独立档。

## 1. 配置与装配

- [x] 1.1 `AccProperties` 增 `dbUrl` / `dbUser` / `dbPassword` 三项（默认空串）与 getter/setter，沿用现有 Javadoc 风格。验证：`mvn -o -q -pl services/acc -DskipTests package` 退出码 0。
- [x] 1.2 `AccConfiguration.accDataSource()` 改为按 `acc.db-url` 分叉：为空仍返回 `PlaceholderDataSource`；非空用 `DataSourceBuilder` 建连接池（`driver-class-name` 不写死，由 URL 推断），`dbUser`/`dbPassword` 透传。验证：单测覆盖「空 URL → 占位」与「有 URL → 非占位」两种分支。
- [x] 1.3 `services/acc/src/main/resources/application.yml` 增 `acc.db-url` / `acc.db-user` / `acc.db-password`（映射 `ACC_DB_*`），注释写明两种形态。验证：`grep -c 'ACC_DB_' services/acc/src/main/resources/application.yml` 命中 3。

## 2. 行为验证

- [x] 2.1 占位形态不回归：不提供 `ACC_DB_URL` 启动，服务就绪且涉及 DB 的调用仍按既有语义失败。验证：`Started AccApplication` 出现在日志；`mvn -o -q -pl services/acc test` 退出码 0（既有内嵌 MariaDB 用例不受影响）。
- [x] 2.2 真库形态可用：提供 `ACC_DB_URL`（指到本机容器库），启动期 Flyway 建表成功，账号相关端点可读。验证：日志含迁移成功；`curl` 取验证码与登录不再返回 `5000`。
- [x] 2.3 真库不可达即失败：把 `ACC_DB_URL` 指向不可用端口启动。验证：进程非零退出且日志给出连接失败原因，**不出现** `Started AccApplication`。

## 3. 文档与门禁

- [x] 3.1 `docs/standards/06` §3.5 补「acc 的两种运行形态」：无库=占位（DB 调用明确失败）、有库=真连（Flyway 建表），给出切换命令。验证：文档含 `ACC_DB_URL` 示例与两种形态的差异说明。
- [x] 3.2 `pnpm lint`、`pnpm typecheck`、`node scripts/check-java-layering.mjs`（violations 不新增）、`openspec validate enable-acc-real-datasource --strict`、`git diff --check` 均退出码 0。验证：逐条实跑并记录。