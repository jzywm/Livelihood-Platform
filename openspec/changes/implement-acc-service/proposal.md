# Proposal: implement-acc-service

## Why

ACC 是 accounts-funds 域的实名身份底座 + 纯记账簿。服务级设计（`services/acc/docs/design.md` v0.1）与测试基线（`services/acc/docs/test-plan.md` v0.1，含已落地的领域层 60 例单元测试）均已定稿，但服务代码仍是绿场。需要把定档设计落成可编译、可测试、可运行的 ACC 服务代码，以支撑伞变更 `add-m1-core-capabilities` 的 tasks 2.1/2.2 验证项（16 接口契约实现、回调验签与幂等、流水只增不改、跨月路由、越权 2002）。

## What Changes

- 在 `services/acc` 模块内实现 ACC 服务全部层次（controller / application / domain / repository / infrastructure / job / internal），分层与包结构按 `services/acc/docs/design.md` §2.2。
- 按 `services/acc/docs/openapi.yaml` v1.1.0 实现 16 个前端接口 + 1 个外部回调（`POST /acc/realname/callback`），Envelope 与错误码口径对齐 `services/_common/openapi.yaml`。
- 落地红线机制：R-01 纯记账簿（无余额字段）、R-02 实名唯一口径不降级（状态机 + 4001 暂停）、R-04 流水只增不改 + SHA-256 哈希链（D-1 已拍板：Redis 每账户链尾快照）；幂等三件套（`uk_open_id` / `uk_account_channel` / Idempotency-Key）；wallet_flow 按月分表路由（`ShardingKey(account_id, created_at)`）；L1 敏感字段 AES-256-GCM + 脱敏输出；captcha Redis 一次性消费 + 限流。
- 测试按 `services/acc/docs/test-plan.md` 推进：领域层 60 例已绿；本变更补齐接口（MockMvc 契约/错误码矩阵）、DAO（Testcontainers MySQL 分表 DDL/唯一索引/只增不改库层权限）与集成测试，全部红→绿，并接入 JaCoCo 覆盖率门禁（行/函数 ≥80%、分支 ≥75%，核心域 ≥90%）。
- **前置最小基建（范围说明）**：ACC 运行依赖伞变更任务 1.2~1.6 的基建。本变更交付 ACC 所需的**最小可用版**（`_common` Envelope/错误码常量、`infra-idgen` 雪花+号段组件、MyBatis-Plus 分表插件与 `ShardingKey` 注解、JWT 鉴权 Filter），伞变更 1.2~1.6 后续统一收口为全平台组件；两者重叠部分以本变更为实现、伞变更为验收。
- **不做（边界）**：SETTLE 代付执行/欠薪预警/证据出证、EMP 劳务互评、NFC 强实名增强（I-06，M2 仅留 `level` 扩展位）、对外 OAuth2 IdP。

## Capabilities

### New Capabilities

- `acc-service`: 账户服务 ACC——实名注册与第三方回传回调（验签、open_id 幂等、状态机 UNREALNAMED→REALNAMING→REALNAMED/SUSPENDED）、钱包记账流水（纯记账簿、哈希链、按月分表路由）、收款账户绑定（通道校验、一行一(账户,通道)复用）、人机验证（一次性消费）、监管对账与资金审计、账号注销（软关闭留痕）。契约对齐 `services/acc/docs/openapi.yaml` v1.1.0。

### Modified Capabilities

（无。主 specs 当前为空，伞变更 `add-m1-core-capabilities` 的领域级 `account-funds` 增量尚未归档；本变更引入的是 ACC 服务级能力，与其是不同粒度、不同路径。）

## Impact

- **代码**：`services/acc/`（pom.xml 已建；新增 src/main 与 src/test 全量实现）。
- **契约**：不改动 `services/acc/docs/openapi.yaml`（唯一可手改源）；实现与契约冲突时以 openapi.yaml 为准。
- **数据**：不改动 `services/acc/docs/er.md` 表结构；新增 Flyway 分表 DDL（`wallet_flow_YYYYMM` 12+2 张）与幂等记录表落点按 design.md S-5 建议执行。
- **依赖/基建**：`_common`（Envelope/错误码）、`infra-idgen`、MyBatis-Plus 分表插件、Redis、MySQL 8、Flyway；与伞变更 1.2~1.6 重叠按上文口径。
- **下游影响**：为 CRED/EMP/TICKET/TRACE/SETTLE/ASSIST 提供内部接口（`getRealname`/`getAccount`/`recordFlow`，仅内网 + 内部 Token）。
- **测试**：`test-plan.md` §2（单元）、§4（集成）、§5（接口契约）在本变更内完成；§3（压测）/§6（安全）/§7（韧性）属提测/上线阶段，随伞变更 11.x 执行。
