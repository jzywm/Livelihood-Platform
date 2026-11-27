# Proposal

## Why

`services/prod` 目前只有可启动骨架（`ProdApplication` + `/health` + 端口配置），而 `services/prod/docs/openapi.yaml` v1.2.0 已定义 13 条前端契约路径（16 个 operation），没有一条能真实调用；首页今日推荐（P-12）与选品、上架、收藏/询价链路只能停在 mock 与文档层。按 M2 交付口径把 PROD 做成可用服务，才能让商品状态机、CRED/AICORE 两类出向依赖与自建供应商归属形成闭环，并为 TRADE 下单提供商品来源。

## What Changes

- 在 `services/prod` 按 G-01 允许集合建成七个顶层包（`application` / `config` / `controller` / `domain` / `infrastructure` / `repository` / `pojo`，`pojo` 含 `bo` / `dto` / `entity` / `vo` 四子包），保留 `ProdApplication` 与 `/health`，跑通 G-01…G-18。
- 实现 13 条契约路径 / 16 个 operation：商品上架、选品广场、我的商品、商品详情、审核、下架、供应商主页、采购决策辅助、收藏读写、询价创建与供应商收件箱、今日推荐、秒杀列表/详情/扣库存。字段名、枚举值与错误码逐条对齐 `openapi.yaml`，不另造。
- 商品写路径落地 `item.status` 五值状态机与留痕：上架受理 `REVIEWING`、审核 `APPROVE → LISTED` / `REJECT → DRAFT`（驳回理由复用 `delist_reason`，不新增终态枚举值）、主动下架 `DELISTED`；`FORCE_DELISTED` 只保留枚举与库表约束（C-12 已废弃，本变更不实现强制下架消费）；重复/非法迁移 `3007`，越权 `2002`，对象不存在 `3006`。
- 新增自建 `supplier_binding` 表承载账户与供应商一对一归属：`X-User-Id` 解析出 `supplier_id`，上架、我的商品、询价收件箱、下架与审核均按绑定校验；无绑定或归属不符 `403` + `2002`。绑定由 Flyway 种子或运维脚本登记，不新增 operation、不做首次上架自动绑定。
- 收藏落 `favorite_YYYYMM` 月表（按 `created_at` 的 UTC 月份路由，`account_id` + `created_at` 为分片键），列表以 `account_id` 下推做数据隔离，跨月在应用层按月归并、禁止跨分片 UNION/JOIN/聚合/事务；询价落 `inquiry` 单表，供应商收件箱归属经 `supplier_binding` 解析。
- 四处横切只复用 `services/_common`：traceId 只读取不生成；错误统一经 `ErrorResponse` 输出 `code/message/data/traceId/timestamp` 信封（业务码 + HTTP 状态双轨，依赖读超时 `504` + `5002`）；上架走 `Idempotency-Key` 幂等账本（`prod:item:create:{key}`，TTL 24h，缺键 `1001`、跨场景 `3008`）；审核/下架留痕经 `HashChainService` 哈希链。
- 出向依赖收窄为 2 类：CRED（信用分/信用构成/红黑榜只读，C-10）与 AICORE（图片审核/OCR 异步任务，C-11），均直连并带 `X-Internal-Token`，读超时 `2000`/`3000`，不写对方、不落权威数据副本；依赖超时不整页失败；`traceComplete` 恒 `false`、`trusted` 由 CRED 信用分 `>= 85` 派生；`PROD_DEP_STUB`（缺省 `false`，仅字面量 `true` 启用）与 `@Profile("stub")` 互斥，生产构建物检索不到 stub 标识。C-09/C-12 已废弃（随裁剪移除），本变更不实现 TRACE 客户端与强制下架消费。
- 今日推荐按 `Asia/Shanghai` 自然日、每日 02:00 刷新快照并以快照版本号隔离，响应复用 `MarketPage` / `MarketItem`；交付后前端由 mock 切真实数据（P-12），页面结构不变。
- 秒杀三 operation 按契约实现并真实落库：活动落 `seckill_activity`，活动库存在 `seckill_sku.stock` 独立账本扣减（D22，不动商品库存），Redis 只做预热、原子扣减与 `SETNX` 一人一单，返回 `seckillVoucher` / `orderId` / `remainingStock`；`er.md` 由 3 表补到 6 表（秒杀两表 + `supplier_binding`）并走 `db-design` 七章规范。
- 配置按 E-17~E-21 落值：端口 `8086`（`SERVER_PORT`，不新增 `PROD_SERVER_PORT`）、`PROD_DEP_STUB`、两项 `PROD_*_BASE_URL`、两项 `PROD_*_INTERNAL_TOKEN`、两项 `PROD_*_READ_TIMEOUT_MS`（`2000`/`3000`，CRED/AICORE）；`.env.example` 与 `application.yml` 同源，不落真实密钥。
- 契约与生成物补链：契约无 `operationId`，计数与映射一律按 `method + path`（13 path / 16 operation）；核对 `Idempotency-Key` 已在 `components.parameters` 并由 `POST /prod/items` 引用；重生成 `packages/api-client/src/generated/prod.d.ts`，把 `GET /prod/inquiries` 与 `POST /prod/items/{itemId}/review` 的端点函数补进 `packages/api-client/src/endpoints/prod/`；`test-plan.md` 的 operation/path 计数与 §6.1 映射按 16 / 13 回写，`UT-C05` 的 `503 + 5002` 按 `504 + 5002` 回写。
- 测试按 `services/prod/docs/test-plan.md` 基线补齐：47 个 UT（A14 / B12 / C8 / D5 / E8）、12 个 IT、10 个 SEC，另补秒杀三 operation 的用例映射；覆盖率按 `DEVELOPMENT_CONSTRAINTS.md` 新代码行/函数/分支 ≥80%（核心域 ≥90%）。

## Capabilities

### New Capabilities

- `prod-service`: 商品服务 PROD 的可执行行为契约——商品目录读写与状态机、供应商身份绑定、收藏（按月分表）、询价、今日推荐、秒杀，以及 traceId/统一错误/幂等/存证四处横切与 CRED/AICORE 两类出向依赖；覆盖 13 条契约路径 / 16 个 operation 与 6 张表（`item` / `favorite` / `inquiry` / `supplier_binding` + 秒杀两表）。

### Modified Capabilities

（无。本变更不改变既有能力的 spec 级行为；`contract-conformance` 等既有能力只被本变更的实现结果消费，不新增/修改其 Requirement。）

## Impact

- 代码：`services/prod` 由骨架扩为完整模块（七个顶层包 + `pojo` 四子包、商品/收藏/询价/秒杀/`supplier_binding` Mapper、月表插件装配、CRED/AICORE 客户端、定时快照、发号与存证适配）；越权判定 `2002` 的来源由 TRACE 供应商归属改为 `supplier_binding` 解析；不新增绑定类 operation；不改其他服务。
- 契约：`services/prod/docs/openapi.yaml` v1.2.0 语义不变（`Idempotency-Key` 已在 `components.parameters` 并被 `POST /prod/items` 引用）；该契约无 `operationId`，本变更的接口计数与覆盖映射一律按 `method + path`（13 path / 16 operation）；C-09 裁剪后的降级口径（`traceComplete` 恒 `false`、`qualifications` 空数组、`traceCode`/`riskNotice` 省略、`batchId` 取存量且批次 `3006` 不产生、`3005` 收紧为 `supplier_binding` 查无：上架 `422` + `3005`、`GET /prod/suppliers` 查无按契约 `404` + `3006`）随字段注释同批回写；实现如发现契约与口径不一致，先改契约（唯一可手改源）再改码。
- 数据：`services/prod/docs/er.md` 由 3 表补到 6 表（新增 `seckill_activity` / `seckill_sku` / `supplier_binding`；`seckill_sku.stock` 为 D22 独立库存账本，`supplier_binding.account_id` 唯一），按 `db-design` 七章规范回写并同步 §5 分片矩阵与 §7 表设计；`item.supplier_id` / `favorite.target_id` / `inquiry.supplier_id` 的归属引用改为 `supplier_binding.supplier_id`（TRACE 已裁剪）；`supplier_binding` 的种子数据随迁移或运维脚本交付。
- 生成物：`packages/api-client/src/generated/prod.d.ts` 重生成；`packages/api-client/src/endpoints/prod/index.ts` 由 14 个 operation 函数补齐到 16 个（按 `method + path` 计数）；`services/prod/docs/openapi.apifox.json` 如契约变动则重导出。
- 测试：`services/prod/docs/test-plan.md` 的计数与 §6.1 operation 映射按 16 个 operation / 13 条 path 回写（现记 13 / 10，秒杀 3 个 operation 未入映射），`UT-C05` 的 `503 + 5002` 按 `504 + 5002` 回写；新增 UT/IT/SEC 与契约漂移、分层门禁；`services/prod/docs/design.md` 中「11 个 operation」「驳回路径不存在」「`Idempotency-Key` 未声明」等过期表述同批回写。
- 联调口径：P-12 由「待定（保持 mock）」改「已落地」并回写 C-08；P-16 网关 `/api/v1/prod/**` 路由启用并回写目标端口 `8089` → `8086`；E-17 登记名 `PROD_SERVER_PORT` 回写为 `SERVER_PORT`（值 `8086`）；P-17 的真实地址/Token 由部署方注入后关闭；E-18 在代码落地后状态改「已落地」，E-19/E-20 的两项模板行随代码落地、真值仍受 P-17 约束，E-21 保持「已定」；C-09/C-12 与 E-19/E-20/E-21 的 TRACE 项、E-22 的 MQ 项属登记表遗留，由收尾任务清理；`.env.example` 补 `PROD_DEP_STUB` 一行。
- 不涉及：不改前端页面与其他服务；不实现 TRACE 客户端、`prod.force_delist` 消费与任何绑定类 operation；不引入 ES（M2 检索走 MySQL 近似检索）；不做询价双向往来对话（只到收件箱 + `RESPONDED` 状态位）；不物理删除 `item` 行。