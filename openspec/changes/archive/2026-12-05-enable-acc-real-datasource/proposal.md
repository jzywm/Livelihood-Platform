# Proposal

## Why

`services/acc` 的数据源是写死的 `PlaceholderDataSource`——按设计「任何 DB 调用即明确失败」。后果是整条端到端链路断在登录这一步：`POST /acc/auth/miniprogram/login` 查不到账户，恒返回 `5000`；而下发的访问令牌是所有页面级联调的前提。`complete-miniprogram-consumer` 的 `6.1–6.3` 因此只能验到「网关 + 鉴权 + 契约信封」这一层，走不到页面。

`acc` 侧其实已经具备条件：`V1__acc_schema.sql` 与 `V2__acc_grants.sql` 在仓库里，`flyway-core`/`flyway-mysql` 也已在依赖中，缺的只是把数据源从占位换成真库的接线。

## What Changes

- `AccProperties` 增 `dbUrl` / `dbUser` / `dbPassword` 三项（默认为空）。
- `AccConfiguration.accDataSource()` 改为按配置分叉：`acc.db-url` 为空时仍返回 `PlaceholderDataSource`（保持 M1 原语义与既有单测），非空时返回真实连接池（Hikari，随 Spring Boot 提供），并交由 Flyway 在启动期执行 `db/migration`。
- `services/acc/src/main/resources/application.yml` 增 `acc.db-*` 三项，端口与 Redis 配置不变。
- 新增 `docs/standards/06` 的说明：`acc` 的两种运行形态（无库=占位、有库=真连）与切换方式。
- **不引入**：账户种子数据、业务数据种子、任何 ACL/权限变更。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `delivery-baseline`：新增「数据源可在占位与真库之间按配置切换」要求——真库形态下 MUST 由迁移建表、失败即 fail-fast；占位形态 MUST 保持「DB 调用明确失败」的既有语义。

## Impact

- **代码**：`services/acc/src/main/java/com/msz/acc/config/{AccProperties,AccConfiguration}.java`、`services/acc/src/main/resources/application.yml`。
- **文档**：`docs/standards/06-环境搭建与本地运行.md`。
- **不涉及**：契约、库表结构（迁移已存在）、其他服务、前端。
- **解锁**：ACC 登录链路 → 小程序页面级联调（`6.1–6.3`）。