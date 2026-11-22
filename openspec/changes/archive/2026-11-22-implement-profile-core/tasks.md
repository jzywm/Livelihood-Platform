# Tasks

## 1. 依赖、分层骨架与本地可启动

- [x] 1.1 在 `services/profile/pom.xml` 补齐 `common`、`mybatis`、`flyway-core`、`flyway-mysql`、`spring-boot-starter-jdbc`、`mysql-connector-j`、`lettuce-core`、`spring-boot-starter-test` 依赖；验证：`mvn -q -pl services/profile -am compile` exit 0
- [x] 1.2 按 07 号规范建立 `controller` / `application` / `domain` / `repository` / `pojo` / `config` 六包骨架与 `application.yml`（端口 8088、数据源、Flyway、内部 Token、加密密钥占位）；验证：`node scripts/check-java-layering.mjs` exit 0，应用能在无外部库时完成上下文装配
- [x] 1.3 复用 `_common` 的 `Envelope`、`ErrorCode`、`PageResult`、`infra-idgen`，并补齐 `GlobalExceptionHandler` 与 `InternalTokenFilter`；验证：统一信封与 2001 / 2002 / 3006 的控制器用例通过

## 2. 库表、加密与实体映射

- [x] 2.1 新增 `V1__profile_schema.sql`：`profile`、`profile_auth`、`profile_audit` 三表与 `uk_account_source`、`idx_account_created`；验证：schema 测试解析 DDL 并断言表 / 主键 / 唯一键齐全
- [x] 2.2 按 CRED 同款实现 `AesGcmCipher`、`EncryptedStringTypeHandler`、`FixedKeyProvider`（`PROFILE_CRYPTO_KEY` 注入）；验证：加解密 roundtrip 用例与篡改密文失败用例通过
- [x] 2.3 建立 `Profile`、`ProfileAuth`、`ProfileAudit` 实体与 Mapper（注解 SQL），`tags` / `sources` 走加密 TypeHandler；验证：实体字段与 `er.md` §6.1~§6.3 逐字段比对用例通过

## 3. 画像查看与主动完善

- [x] 3.1 实现 `GET /profile/me`：返回脱敏标签、六类来源与授权状态、个性化开关、更新时间，并写 `VIEW` 审计；验证：控制器用例断言响应无明文、审计新增一条
- [x] 3.2 实现 `PUT /profile/me`：只接受兴趣 / 职业 / 城市，写入后返回最新视图并写 `UPDATE` 审计；验证：修改后立即可查用例通过
- [x] 3.3 补齐越权与未登录分支：跨账号 `2002`、未登录 `2001`；验证：两条控制器用例通过

## 4. 四权：关闭个性化与删除画像

- [x] 4.1 实现 `POST /profile/me/opt-out`：`auth_status` 切到 `DISABLED`、写 `OPT_OUT` 审计、内部读立即返回空权重；验证：状态与权重联动用例通过
- [x] 4.2 实现 `DELETE /profile/me`：软删 `status=DELETED`、写 `deleted_at` 与 `cleanup_deadline=+30 天`、写 `DELETE` 审计；验证：删除后状态与期限断言用例通过
- [x] 4.3 验证删除 / 关闭后推荐降级：内部读返回空权重且 `minorFlag` / `ageBand` 仍按未知返回；验证：降级用例断言 200 与空权重，不返回 5xx

## 5. 数据源授权与审计查询

- [x] 5.1 实现 `PUT /profile/auth`：六类来源落库、仅 `RESUME` / `BEHAVIOR` / `REVIEW` 可切换、`uk_account_source` 幂等复用、写 `AUTH` 审计；验证：重复提交只有一行、不可切换来源被拒两条用例通过
- [x] 5.2 实现 `GET /profile/audit`：分页、按 `created_at` 倒序、仅本人可读、越权 `2002`；验证：分页与越权用例通过，并断言审计表无 UPDATE / DELETE 路径

## 6. 内部读契约（GET + POST 同路径）

- [x] 6.1 实现 `GET /profile/internal/profile` 与 `POST /profile/internal/profile`：内部 Token 鉴权、`accountId` 入参、返回 `minorFlag` / `ageBand` / `weights[]` / `personalized`；验证：两个方法的控制器用例通过
- [x] 6.2 对齐 ASSIST 解析：字段用 camelCase、`evidence` 为字符串、`weights` 上限 20 条、空画像返回 `200` + 空数组；验证：契约用例逐字段比对 `openapi.yaml` 附录，`evidence` 非字符串时被拒绝
- [x] 6.3 增加「内部路径不经网关」的服务级断言：`/profile/internal/**` 路由前缀与前端 `/profile/**` 分离；验证：路由映射用例通过（网关拦截由 P3 落地）

## 7. 个性化信息流、使用引导与商铺画像简化版

- [x] 7.1 实现 `GET /profile/feeds` 与 `GET /profile/guidance`：模板按角色 + 画像权重排序、关闭个性化返回通用内容且 `personalized=false`、分页夹紧上限；验证：三条用例（含分页超限）通过
- [x] 7.2 实现 `GET /profile/merchants/{merchantId}`：内部调 CRED 取档案与信用分、聚合特征数组、按阈值派生 `riskLevel`、未知商户 `404`；验证：桩端口用例覆盖正常 / 信用分缺失 / 未知商户三种情况，并断言未落库信用分

## 8. 契约、口径与文档收口

- [x] 8.1 在 `docs/adr/11-决策记录.md` 新增 D33（PROFILE 由最小版升级为完整版，含 G-08 例外），并同步 `docs/architecture/02-架构与服务职责.md`、`docs/adr/03-裁剪说明.md`、`docs/design/05-数据模型与查询方案.md`、`docs/design/13-Agent推荐设计.md`、`docs/90-文件清单.md` 的「最小版 / 2 表 / 无对外接口」表述；验证：全文检索「最小 PROFILE」「profile_tag」不再出现于现行口径，`check-doc-consistency` exit 0
- [x] 8.2 改 `services/profile/docs/openapi.yaml` 内部附录：`/profile/recommend` → `/profile/internal/profile`（GET + POST），版本 v1.2.0 → v1.3.0；同步 `services/profile/docs/README.md` 契约版本；验证：`node scripts/check-contract-drift.mjs` exit 0
- [x] 8.3 在 `docs/api/04-接口文档.md` 新增 PROFILE 章（9 个 operation）并把总数 74 → 83；验证：`check-doc-consistency` exit 0，章内 operation 数与 `openapi.yaml` 一致
- [x] 8.4 登记 `docs/联调口径/env.md`（`PROFILE_SERVER_PORT` / `PROFILE_DB_*` / `PROFILE_CRYPTO_KEY` / `PROFILE_INTERNAL_TOKEN` / `ASSIST_PROFILE_BASE_URL` / `ASSIST_PROFILE_PATH`）、`contract.md`（ASSIST → PROFILE 内部读）、`pending.md`（ACC 出生日期缺口，新 `P-xx`）与 `changelog.md`；验证：`docs/联调口径` 内编号可检索、`.env.example` 同步、`check-doc-consistency` exit 0
- [x] 8.5 在 `BASELINE.md` 追加一次 `services/profile` 的真实库执行记录（`PROFILE_IT_MYSQL=true`），并注明跳过项；验证：记录含命令、用例数、退出码

## 9. 集成检查

- [x] 9.1 `mvn -q -pl services/profile -am verify` 全绿；验证：退出码 0，用例数记录到 tasks 执行记录
- [x] 9.2 真机联调：启动 PROFILE 与 ASSIST，设置 `ASSIST_PROFILE_BASE_URL` / `ASSIST_PROFILE_PATH`，断言 ASSIST 不再使用 `MockProfile`；验证：一次推荐请求的日志显示内部读被调用，且画像关闭时权重为空
- [x] 9.3 门禁收尾：`check-java-layering`、`check-doc-consistency`、`check-contract-drift`、`pnpm lint` / `pnpm typecheck` 全部 exit 0；验证：逐条命令与退出码记录

## Workflow follow-up

- 归档前确认 `openspec validate --strict` 全绿，并把本变更的 delta 合入 `smart-assistant` 主规格。
- 归档后在 `AI_DEV_LOG/` 当日文件记录收口结论（产出物 + 验证证据）。