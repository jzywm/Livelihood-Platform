# Design: implement-acc-service

## Context

- 动机见 proposal.md；行为契约见 specs/acc-service/spec.md。
- **权威设计已定稿**：`services/acc/docs/design.md` v0.1（分层/包结构/横切机制/D-1 Redis 链尾已拍板）与 `services/acc/docs/test-plan.md` v0.1（测试基线）是本变更的实现依据，本文件不重复其内容，只补「本变更如何落地」的实现级决策。
- **现状**：`services/acc` 已有 pom.xml（Java 17 + JUnit/AssertJ/jqwik）与领域层实现+60 例单元测试（全绿）；controller/application/repository/infrastructure 为空。伞变更 `add-m1-core-capabilities` 的基建任务 1.2~1.6（单体骨架/_common/infra-idgen/分表插件/鉴权限流）尚未启动。
- **约束**：不改动 `openapi.yaml`（唯一可手改源）与 `er.md`；错误码口径对齐 `services/_common/openapi.yaml`；覆盖率门禁行/函数 ≥80%、分支 ≥75%（核心域 ≥90%）。

## Goals / Non-Goals

**Goals:**

- 让 `services/acc` 成为可独立编译、可运行、可测试（TDD 红→绿）的完整服务实现，16+1 接口按契约落地。
- 交付 ACC 运行所需的最小基建（Envelope/错误码、infra-idgen、分表插件、JWT Filter），作为伞变更 1.2~1.6 的先行最小版。

**Non-Goals:**

- 不建全平台单体骨架（伞变更 1.2 收口）；不实现 SETTLE/EMP/NFC；不执行 test-plan §3 压测/§6 安全/§7 韧性（属提测/上线阶段，伞变更 11.x）。

## Decisions

### D1 模块形态：ACC 保持独立 Maven 模块，包名即最终形态

- 决策：本变更在 `services/acc` 独立模块内按 `com.msz.acc` 全包实现；伞变更 1.2 建单体时 ACC 包**原样并入**（切部署单元而非重构）。
- 备选（否决）：先建单体骨架再写 ACC——阻塞本变更，且与伞变更 1.2 撞车。

### D2 实现顺序：由内向外，测试与实现同步

`domain（已绿）→ infrastructure（crypto/idgen/Redis/mq 端口）→ repository + Flyway DDL → application（用例编排）→ controller（16+1 接口）→ internal（下游取数）`。每层按 test-plan.md 用例先行写测试（MockMvc 契约 / Testcontainers DAO），红→绿推进；不一次性铺开全部代码。

### D3 技术栈（引用定档，无新选型）

Spring Boot 3.5 + MyBatis-Plus（参数化查询 + 自定义分表拦截器）+ MySQL 8 + Redis（Lettuce）+ Flyway + JUnit 5 / Testcontainers / WireMock / AssertJ / jqwik；JaCoCo 接入覆盖率门禁。对应 PDD §3 已拍板选型。

### D4 最小基建落点：新建 `services/_common` 共享模块

- 决策：新建 `services/_common` Maven 模块，承载本变更需要的最小公共组件——`Envelope`/`ErrorCode`（1xxx~5xxx 分段常量）、分页与 `Idempotency-Key` 约定、`infra-idgen`（雪花+号段双轨、workerId Redis 租约、时钟回拨三档）、`@ShardingKey` 注解 + 按月路由拦截器；ACC 依赖之。伞变更 1.3/1.4/1.5 在该模块上扩展收口为全平台组件。
- 备选（否决）：组件内联在 ACC 模块——违反「一份实现、全服务共用」契约，收口时要搬移。

### D5 幂等与判重实现（按 design.md S-5/S-6 建议初值）

- `acc_idempotency_record(biz_scene, idempotency_key, response_payload, uk(idempotency_key))`，重复请求返回首次结果（3008）。
- register 判重：`mobile_hash`（HMAC-SHA256 指纹列）+ 回调 `open_id` 双判重；回调 bizId 幂等 + `uk_open_id` 唯一。
- 评审若改口径，仅动配置与单表 DDL，不影响任务分解。

### D6 哈希链并发串行化（design.md D-1 方案 A 落地）

- 实现 `HashTailStore`：Redis key `acc:hash:{accountId}`，写入流水时 Lua 原子「取链尾 → 算 hash → 回写」；落库后由异步核对 JOB 比对；Redis 丢失时从最近月表反查最后一条流水重建链尾。领域层 `HashChainService`（已绿）直接复用。

### D7 鉴权最小版（伞变更 1.6 收口）

- 内嵌 Filter 实现 Bearer JWT 解析（HS256 测试密钥，可配置）、Redis 吊销检查、六方角色声明透传；`funds/audit`、`funds/reconcile`、`wallet/flows/export` 校验 REGULATOR 角色/二次鉴权（403）；其余接口服务内做归属校验（2002）。MFA（2003）仅留错误码与校验点，M1 后期按伞变更接入。

### D8 加密与脱敏

- `AesGcmCipher`：AES-256-GCM，密钥经 `KeyProvider` 接口注入（生产 KMS、测试本地测试凭据，禁写库）；MyBatis TypeHandler 落库前加密/读后解密；controller 出口统一脱敏（复用已绿的 `MaskingPolicy`）；日志脱敏切面。

### D9 测试与验证口径

- 接口层：MockMvc 逐接口契约 + Envelope/错误码矩阵（对齐 test-plan §5）。
- DAO 层：Testcontainers MySQL 8 + Flyway（`wallet_flow_YYYYMM` 12+2 张、唯一索引、库层只读权限），对齐 test-plan §2 数据访问层与 IT-06。
- 集成：WireMock 实名/支付通道桩（成功/验签失败/pass=false/超时/重放），对齐 IT-01/IT-02。
- 每任务完成 = 对应测试红→绿 + `mvn test` 全绿 + JaCoCo 达标。

## Risks / Trade-offs

- [与伞变更 1.2~1.6 的范围重叠漂移] → 本变更交付「最小可用版」并在此登记；伞变更收口时上提组件，tasks 中标注映射关系，避免双方同时改同一文件。
- [D-1 Redis 链尾与 DB 短暂不一致] → 写入以 Lua 原子串行化；异步核对 JOB 比对并告警；丢失重建路径有测试（IT 层）。
- [独立模块 vs 最终单体形态] → 包名 `com.msz.acc` 不变，并入单体只改模块结构不改包；tasks 含「并入单体骨架」的过渡说明（由伞变更 1.2 执行）。
- [测试密钥合规] → 仅测试凭据 + 本地配置，生产 KMS 注入，密钥不落库不落日志（对齐 Agent 治理 SOP）。
- [Maven Central 依赖可用性] → 版本锁定在 pom；如离线则用本地仓库，阻断即报告。

## Migration Plan

- **无存量迁移**：绿场新增。DDL 全部为新建（Flyway 版本化，`acc_` schema 前缀），无破坏性变更。
- **回滚**：模块级 revert（应用无状态）；DB 回滚按 expand-migrate-contract 预留（本变更无表结构破坏性操作）。
- **实施节奏**：D2 顺序逐任务推进，每个任务以测试红→绿为完成标志；完成后在伞变更 tasks 2.1/2.2 勾销验证项。

## Open Questions

无阻塞性问题。`services/acc/docs/design.md` 标注的 S-5/S-6/S-7 建议初值按本设计 D5/D6 实现，评审改口径仅影响局部配置；其余 ★ 阈值项走压测标定流程，不进本变更。
