# Design

## Context

动机见 proposal.md「Why」。本设计只记录影响实现方式的事实与约束：

- `services/profile` 目前只有 `ProfileApplication` + `HealthController`，`pom.xml` 仅依赖 `spring-boot-starter-web`，无 Flyway / MyBatis / Redis，`mvn verify` 中无测试。
- 兄弟服务 CRED 已给出可复用的工程范式：`common` + `mybatis` + `flyway-core` / `flyway-mysql` + `spring-boot-starter-jdbc` + `mysql-connector-j` + `lettuce-core` + `spring-boot-starter-test`；加密用 `AesGcmCipher` + `EncryptedStringTypeHandler` + `KeyProvider`；真实库集成用例默认 `@Disabled`，靠环境变量启用。
- ASSIST 的 `HttpProfile`（`services/assist/src/assist/provider/http_profile.py`）已把调用形状写死：`minor_profile` 走 GET、`recommend_weights` 走 POST，`weights_path` 缺省等于 `path`；`api/deps.py` 的 `_build_profile_port` 只注入 `path`。
- ACC 内部实名 `GET /acc/internal/realname/{accountId}` 只返回 `accountId` / `realNameStatus` / 脱敏 `realName` / 脱敏 `idNo`，没有出生日期。
- 网关当前把 `/api/v1/profile/` 整段列入 `gateway.internal-paths`；本变更不开路由，路由在 P3 开放。
- 契约与库表的唯一可手改源：`services/profile/docs/openapi.yaml` v1.2.0、`services/profile/docs/er.md` v1.1。

## Goals / Non-Goals

**Goals:**

- 3 张主数据表、9 个前端 operation、1 个内部读契约（GET + POST）在本变更内闭环。
- 四权、数据源授权、审计、标签加密、删除后 30 天清理期限均可验收。
- ASSIST 只通过环境变量接入，不改代码。
- 文档与口径一次收口，含 D33 反向决策。

**Non-Goals:**

- 行为事件、习惯与因素四表、AICORE 计算（P2）。
- G-08 页面与网关路由开放（P3）。
- ACC 补出生日期（另登记 `P-xx`）。
- 商铺画像五类特征完整版（只做 CRED 派生简化版）。
- 审计 WORM / 哈希链与 6 个月后的冷归档。

## Decisions

### D1 复用 CRED 的工程范式，不引入第二套 ORM

选 `common` + `mybatis` + `flyway` + `jdbc` + `mysql-connector-j` + `lettuce-core` 的组合，Mapper 用注解 SQL；不引 MyBatis-Plus。

理由：同仓已有可跑通的范式（CRED 468 个用例），`check-java-layering` 与测试结构都按这一套识别；全仓没有 MyBatis-Plus 的实际使用，引入会让两个 ORM 并存。备选：MyBatis-Plus（配置文档提到但仓内未用）、Spring Data JPA（与全仓不一致）。

### D2 先落 3 张主数据表，字段以 er.md 为准

- `profile`：`account_id` 主键，`tags` / `sources` JSON，`auth_status`，`interests` / `occupation` / `city`，`status` / `deleted_at` / `cleanup_deadline`，`created_at` / `updated_at`。
- `profile_auth`：`auth_id` 雪花主键，`uk_account_source(account_id, source_type)`。
- `profile_audit`：`audit_id` 雪花主键，`idx_account_created(account_id, created_at)`，只增不改。

理由：`er.md` 是库表唯一可手改源；3 张表足以支撑四权与审计，习惯四表留给 P2，避免把算法与存储塞进同一变更。备选：一次落 7 表（会把 P2 的验收拖进 P1）；`profile_tag` 单表 JSON（D27 最小版，已被本变更取代）。

### D3 加密下沉到 TypeHandler，密钥来自环境

`tags` 用 `EncryptedStringTypeHandler`（AES-256-GCM）；开发期 `FixedKeyProvider` 读 `PROFILE_CRYPTO_KEY`，生产走 KMS。查询只按 `account_id`，密文不参与检索。

理由：与 CRED 同款，业务代码不接触加解密。备选：提升到 `_common`（要改 CRED 的 5 个类与 468 个用例，本期不做，登记为后续统一项）；应用层手工加解密（容易漏字段）。

### D4 内部读契约：一个路径，两个方法

- `GET /profile/internal/profile?accountId=...` → `{ minorFlag, ageBand }`
- `POST /profile/internal/profile`，body `{ accountId }` → `{ minorFlag, ageBand, weights[], personalized }`
- `weights[]` 元素：`{ factorCode, weight, source, confidence, sampleSize, evidence }`；`evidence` 为字符串。
- 空画像：`200` + `weights: []` + `minorFlag=false` + `ageBand=null`；不返回 4xx/5xx。
- 鉴权：`X-Internal-Token`；网关不暴露。

理由：ASSIST 的 `_build_profile_port` 只传 `path`、`weights_path` 缺省等于它，GET/POST 同路径是零代码接入的唯一形状；`/profile/internal/**` 符合「服务自身路径以 `/{svc}` 开头」的约定（`docs/api/04-接口文档.md` §1.1），网关一条前缀即可守卫。备选：`/profile/recommend`（要改 ASSIST 适配器与 `deps.py`）；根路径 `/internal/profile`（不满足服务前缀约定）。

### D5 四权状态机与审计写入点

- `auth_status`：`ENABLED ↔ DISABLED`；关闭后 `weights` 为空、停止采集与重算。
- `status`：`ACTIVE → DELETED`；`cleanup_deadline = deleted_at + 30 天`；软删不物理删。
- 审计写入点：`GET /profile/me`（VIEW）、`PUT /profile/me`（UPDATE）、`PUT /profile/auth`（AUTH）、`POST /profile/me/opt-out`（OPT_OUT）、`DELETE /profile/me`（DELETE）。
- 审计与状态变更同事务写入。

理由：`er.md` §6.1 / §6.3 已定；同事务避免「操作成功但无审计」。备选：物理删除（破坏留痕与 30 天口径）；关闭个性化另建表（多一张表，无收益）。

### D6 feeds / guidance 用模板而非新表

信息流与使用引导按「角色 + 画像权重」从代码内模板排序生成，`personalized` 如实反映是否用了画像。

理由：J-10 / J-11 的内容源未定义（TICKET / DASH 已裁），新增内容表会造第二份真相；模板可测、可降级。备选：新增 `profile_feed_item` 表（需要运营维护与内容审核，超出本期）；返回 501（页面不可用）。

### D7 商铺画像只做 CRED 派生简化版

调用 CRED 的 `GET /cred/merchants/{id}` 与 `GET /cred/scores/{subjectId}`（内部 Token），聚合为特征数组；`riskLevel` 按信用分阈值派生（HIGH < 60 / MEDIUM 60~79 / LOW ≥ 80），信用分不落库、不另算。

理由：TRACE 已裁，五类特征中的卫生 / 溯源无源；信用分唯一权威在 CRED（C8）。备选：返回 501（契约有但页面不可用）；自建评分（违反 C8）。

### D8 未成年人标识首版返回未知

首版统一返回 `minorFlag=false`、`ageBand=null`，直到 ACC 内部实名提供出生日期。

理由：ACC 四字段契约无出生日期，脱敏证件号推不出年龄；`smart-assistant` 已定「未知从严」只对敏感品类加严；不臆造年龄、不改 ACC 契约。备选：ACC 同批补 `birthDate`（跨服务变更，另登记 `P-xx`）；用户自述（主动完善无年龄字段且不可信）。

### D9 契约与文档一次收口

- `openapi.yaml`：内部附录由 `/profile/recommend` 改为 `/profile/internal/profile`，补 M2 商铺画像简化说明，版本 v1.2.0 → v1.3.0。
- `docs/api/04-接口文档.md`：新增 PROFILE 章（9 个 operation），前端接口总数 74 → 83。
- `docs/联调口径/env.md`：E-09 的 PROFILE 说明由「无对外路由」改为「内部端点 + 前端接口（P3 开放路由）」；新增 `PROFILE_*` 与 `ASSIST_PROFILE_*` 登记。
- `docs/adr/11-决策记录.md`：新增 D33；同步 `02-架构`、`03-裁剪`、`05-数据模型`、`13-Agent推荐设计`、`90-文件清单`。

理由：本变更的起点就是两套口径并存；不在同一变更里改，代码完成当天就漂移。备选：只改代码不改文档（`check-doc-consistency` 会红，下个会话重蹈覆辙）。

### D10 测试分层与门禁

- 纯单元：domain 策略、加密、脱敏、状态机。
- Schema：解析 Flyway SQL 的 `*_schema.sql` 结构断言，不连库。
- 应用层：Service 用 Mapper 替身；Controller 用 MockMvc。
- 真实库：与 CRED 同款 `@Disabled` + `PROFILE_IT_MYSQL=true` 启用，连本地 3307。
- 门禁：`mvn -pl services/profile verify`、`check-java-layering`、`check-doc-consistency`、`check-contract-drift`。

理由：保证无外部服务环境下也能绿，真实库用例在基线时手工启用。

## Risks / Trade-offs

- [复制 CRED 的加密实现，出现两份] → 本期接受，两份都由同一组测试覆盖，并在任务里登记「后续提升到 `_common`」。
- [ASSIST 未配环境变量时仍走 MockProfile，联调可能被误判为通过] → 增一条联调用例：配置 `ASSIST_PROFILE_BASE_URL` 后 `minor_profile` 不再返回 mock 值。
- [D33 反向决策面 9 处，容易漏] → tasks 按文件逐条列，收尾跑 `check-doc-consistency`。
- [真实库集成用例默认跳过] → 在 `BASELINE.md` 追加一次手工执行记录。
- [加密后无法按标签检索] → 明确只按 `account_id` 查询，统计走后续的脱敏聚合。

## Migration Plan

- 新服务无存量：Flyway `V1__profile_schema.sql` 建 3 表，开发期可直接 drop 重来。
- 上线顺序：先部署 PROFILE（内部端点 + 前端端点），再配 ASSIST 环境变量，最后由 P3 开放网关路由。
- 回滚：清空 `ASSIST_PROFILE_BASE_URL` 即回到 MockProfile；PROFILE 停服不影响规则排序与价格。

## Open Questions

- 审计 6 个月后的归档介质（WORM / 哈希链）本期不做，是否另立变更？
- feeds / guidance 的模板内容由谁维护（代码常量 vs 配置中心）？本期代码常量，Nacos 化留给后续。
- ACC 出生日期何时补？已登记 `P-xx`，不阻塞本变更。