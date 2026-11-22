# Proposal

## Why

PROFILE 目前只有启动类与 `/health`（`services/profile/pom.xml` 仅依赖 `spring-boot-starter-web`，`mvn verify` 中属于「无测试的骨架模块」），而 ASSIST 的 `HttpProfile` 已把内部调用形状写死在 `/internal/profile`（GET 取未成年标识、POST 取权重，`weights_path` 缺省等于 `path`），画像四权（J-07/J-08）在 PDD/ER/openapi 中已有完整契约却没有宿主。仓库同时存在「最小版」与「完整版」两套互相矛盾的 PROFILE 口径，不先收口，实现当天必然再次漂移。

## What Changes

- 把 PROFILE 由「最小版」升级为「完整版」：落地 `services/profile/docs/er.md` 的 7 张画像域表中的 3 张主数据表（`profile` / `profile_auth` / `profile_audit`），以及 `services/profile/docs/openapi.yaml` 11 个前端 operation 中的 9 个（`/profile/me` GET·PUT·DELETE、`/profile/me/opt-out`、`/profile/auth`、`/profile/audit`、`/profile/feeds`、`/profile/guidance`、`/profile/merchants/{merchantId}`）。
- 新增服务端内部读契约 `GET` + `POST /profile/internal/profile`：GET 返回未成年标识与年龄段，POST 返回 `weights[]`；`GET` 与 `POST` 必须同路径，否则 ASSIST 的现有装配（只传 `path`）会打到错误方法。
- 画像标签 AES-256-GCM 加密存储、脱敏输出；四权操作全审计（只增不改、仅本人可见、越权 `2002`）；删除后 `cleanup_deadline = 删除日 + 30 天`。
- 新增决策记录 D33：PROFILE 由 D27「最小版」升级为「完整版」；同步 `docs/architecture/02-架构与服务职责.md`、`docs/adr/03-裁剪说明.md`、`docs/design/05-数据模型与查询方案.md`、`docs/design/13-Agent推荐设计.md`、`docs/90-文件清单.md`、`docs/api/04-接口文档.md` 与 `docs/联调口径/env.md` 的 PROFILE 口径。
- 未成年人标识：ACC 内部实名接口当前只返回脱敏姓名与证件号、没有出生日期，本变更首版返回 `minorFlag=false`、`ageBand=null`（未知，按「未知从严」处理），并登记一条新的 `P-xx` 跟踪 ACC 补字段；不臆造年龄、不改 ACC 契约。
- **BREAKING**：`docs/联调口径/env.md` E-09 与网关文档不再把 PROFILE 描述为「无对外路由」；`/api/v1/profile/**` 的拦截范围在后续页面变更中收窄为 `/profile/internal/**`。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `smart-assistant`: 新增 PROFILE 侧画像档案、四权、数据源授权、审计、加密、内部读取与降级要求；既有「未成年人年龄标识来源」「限流响应与治理指标」两条助手侧要求保持不变。

## Impact

- 代码：`services/profile`（`pom.xml` 依赖、六包骨架、Flyway `V1__profile_schema.sql`、controller / application / domain / repository / pojo / config）。
- 契约：`services/profile/docs/openapi.yaml`（内部契约附录、M2 商铺画像简化口径）、`services/profile/docs/README.md`、`docs/api/04-接口文档.md`（新增 PROFILE 章，前端接口 74→83）。
- 口径：`docs/联调口径/env.md`（`PROFILE_*`、`ASSIST_PROFILE_*`）、`pending.md`（ACC 出生日期缺口）、`contract.md`（ASSIST → PROFILE 内部读）、`changelog.md`。
- 依赖：ACC 内部实名（只读，不加字段）、CRED 商户档案与信用分（`GET /profile/merchants/{merchantId}` 简化版）。
- 不影响 ASSIST 代码；ASSIST 只通过环境变量接入。