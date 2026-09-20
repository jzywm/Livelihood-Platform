f732fea feat(aicore): ai_task 增 input_json 载荷，让异步处理器拿到提交入参
 ...256\276\350\256\241\346\226\207\346\241\243.md" |   2 +
 .../aicore/deploy/sql/ddl/10_ai_task.template.sql  |   1 +
 .../6f1c9a4d2b70_add_ai_task_input_json.py         | 146 +++++++++
 services/aicore/docs/README.md                     |   2 +-
 services/aicore/docs/er.md                         |   6 +-
 services/aicore/src/aicore/api/ocr.py              |  50 ++-
 services/aicore/src/aicore/repository/models.py    |   1 +
 services/aicore/src/aicore/service/task/submit.py  |  37 ++-
 services/aicore/tests/api/test_ocr_submit.py       | 108 ++++++-
 services/aicore/tests/api/test_task_poll.py        |  96 ++++++
 .../aicore/tests/integration/test_submit_mysql.py  |  47 +++
 services/aicore/tests/repository/test_migration.py | 337 +++++++++++++++++++--
 services/aicore/tests/unit/test_models.py          |   2 +
 13 files changed, 788 insertions(+), 47 deletions(-)
diff --git "a/docs/design/\344\272\247\345\223\201\350\256\276\350\256\241\346\226\207\346\241\243.md" "b/docs/design/\344\272\247\345\223\201\350\256\276\350\256\241\346\226\207\346\241\243.md"
index 1db5aad..2087ee8 100644
--- "a/docs/design/\344\272\247\345\223\201\350\256\276\350\256\241\346\226\207\346\241\243.md"
+++ "b/docs/design/\344\272\247\345\223\201\350\256\276\350\256\241\346\226\207\346\241\243.md"
@@ -33,20 +33,21 @@
 | v1.10 | 2026-09-10 | **ASSIST 数据库设计说明书交付**：`services/assist/docs/er.md` 按 db-design 技能七章模板产出，口径遵边界基准 v1.2 §2.7「ASSIST 不落业务库」——存储拓扑 Redis（会话 30min TTL/限流/FAQ 热缓存）+ MQ assist.task + 脱敏审计日志（≤30 天，不沉淀原文）+ Nacos 配置（白名单路由/FAQ/快捷卡）；R-06 红线完整落地；§11.1 图清单增补引用；`services/assist/docs/README.md` §5 同步 | 🟡 待评审 |
 | v1.11 | 2026-09-10 | **CIVIC 数据库设计说明书交付**：`services/civic/docs/er.md` 按 db-design 技能七章模板产出——互动域 12 表（suggestion/suggestion_reply/civic_project/project_progress/project_comment/project_comment_reply/forum_post/forum_reply/shop_promotion/shop_review/merchant_post/content_audit_record），共享主库 + civic_ schema 隔离，内容流水类按月分表；M2~M3 设计先行；§11.1 图清单增补引用；`services/civic/docs/README.md` §5 同步 | 🟡 待评审 |
 | v1.12 | 2026-09-10 | **剩余 10 个微服务数据库设计说明书批量交付（并行产出+主控终审）**：SETTLE（结算域 7 表,payroll 按月分表,P2 独立库第一顺位,§4-C07 迁移注明）、CRED（档案域 8 表,credit_score 唯一权威）、EMP（用工域,attendance 按月分表,payroll 已迁结算域）、TICKET（工单域 3 表,按月分表 >18 月归档）、TRACE（溯源域 8 表,trace_event 只增不改长期冷备）、PROD（商品域 3 表,M2）、TRADE（交易域 7 表,buyer_id hash 二级,P2 独立库第二顺位）、DASH（预警看板域 6 表）、PROFILE（画像域 4 表,behavior_event 分表）、DELIVERY（配送域 5 表,M2）——均按 db-design 技能七章模板；§11.1 图清单增补 10 行；10 份 services/*/docs/README.md §5 同步；文档头版本号 v1.3→v1.12 修正 | 🟡 待评审 |
 | v1.13 | 2026-09-10 | **边界基准第二批裁决落地 + API 网关详设**：① 边界基准 §4 冲突清单 C03~C13 全部裁决（11 项决策：C04/C06 判定已满足维持、C08 确立 14 份 openapi.yaml 为接口唯一可手改源、C09 版本引用统一、C11 未成年人保护 7 服务 README 补环节、C12 运营端=DELIVERY+DASH、C13 编号口径——§5.4 标题与 §2.4 EMP 行改「C-01 防童工（规格书 C2）」）；② 高并发 v0.4 新增 §7「API 网关详设」（M1 内嵌 Filter+Nginx → M2 SGW 演进，职责边界/路由/鉴权链/限流/灰度/超时/高可用，TBD-12）；③ §3.1 网关选型行加详设引用；④ §6.4 顶部注补全服务 openapi/er.md 权威口径；⑤ 14 份 README/er.md PDD 引用统一 v1.12；⑥ PROFILE 行为采集确立 MQ `profile.behavior` 口径 | 🟡 待评审 |
 | v1.14 | 2026-09-11 | **网关层拆分为独立微服务 GATEWAY（方案 B）**：① 网关职责全集收敛为**网关服务 GATEWAY**（第 15 服务，`services/gateway/`，M1 后期独立部署；M1 初期内嵌 Filter + Nginx 过渡、独立部署后 Filter 降级为故障兜底）；② §2.4 映射表新增 GATEWAY 行、§3.1 引入时点改「M1 后期」；③ 新增 §5.16 网关服务功能设计（路由/鉴权链/限流/灰度/超时熔断/traceId/Envelope/高可用 + 承载边界 + 与 AI 网关底座 K-02 分层边界）；④ §6.2 补网关承载指针、§6.4 顶部注补 GATEWAY 无业务接口口径；⑤ 高并发升 v0.5（§1 路线图网关独立化 + §7 详设改口径 + ADR-8 + §10 验收）；⑥ 边界基准升 v1.4（15 服务 + §2.15 边界卡 + C14）；⑦ 根 README 服务表 13→15（补 DELIVERY/GATEWAY）；⑧ 部署图 03 增 GATEWAY 双实例 | 🟡 待评审 |
 | v1.15 | 2026-09-11 | **骑手端页面与服务设计（方案 B）+ 车型/大件兼容**：① DELIVERY 骑手端由「后置」调整为 **M2 交付、设计先行**——新增骑手端 3 页（D-01 骑手工作台 / D-02 任务详情双导航 / D-03 车辆与资质，`/rider` 移动优先，页面简洁原则：一屏一主操作、底部单主按钮）；② 新增功能点 **L-07 车型与大件兼容**（E_BIKE 电动车/CAR 汽车，运单货件规格 + 车型要求，派单/接单按车型匹配，汽车承载大件运输）、**L-08 骑手端与实时位置共享**（骑手端位置心跳 → 买家配送中实时查看、送达即切断，R-03 授权可见级；导航经地图开放平台按车型唤起，E_BIKE=骑行/CAR=驾车）——走规格书 §10 变更登记；③ §5.15 页面 8→11 页、关键交互/状态与异常/数据要点同步；④ §6.1 外部接口新增「地图开放平台」；⑤ §11.4 矩阵增骑手端列（五端）；⑥ DELIVERY openapi v1.1.0（前端接口 22→30 个）、er.md v1.1（车型/大件/取货点字段）、IA v1.6（106→109 页）、边界基准 v1.5（C15）、高并发 v0.6（位置上报容量 TBD-13）、骑手端线框 D-01~D-03、L 组用例图与配送时序图 | ✅ 定档（随 v1.0） |
 | v1.16 | 2026-09-15 | **网关服务 GATEWAY 优先级提前：M1 初期交付即接管（方案调整）**：① 里程碑由「M1 后期独立部署（内嵌 Filter + Nginx 过渡）」改为「**M1 初期交付即接管**」，实施顺序提前到业务域之前（与 ACC 并行）；② 信任模型改「**网关为唯一鉴权点**」——ACC 内嵌鉴权 Filter 移除（服务内仅保留 2002 越权校验与内部回调 Token 鉴权），网关在入口**无条件剥离客户端伪造的 X-User-* 身份头**并向下游透传验签身份；③ 兜底口径改「**双实例 + 故障快速失败 503**」，**作废「GATEWAY 故障 → Nginx 直连单体降级」**（无鉴权直连即安全破口）；④ §5.16 同步（演进节奏/高可用/无业务数据/运维接口 openapi 已随交付补齐/错误码增补 2004 请求过于频繁、5003 网关暂不可用）；⑤ 高并发升 v0.7（§1 路线图 + §7 详设 + ADR-8 + §10 验收）、边界基准 C14 追加变更记录、DEVELOPMENT_CONSTRAINTS §1、根 README、部署图 01/02/03、GATEWAY README、ACC README 鉴权口径 | ✅ 定档（用户裁决 2026-09-14/15） |
 | v1.17 | 2026-09-15 | **平台登录态时效定档（双 token）+ 网关令牌策略落地 + 真机联调整改**：① §8.4.1 登录态由「access/refresh 时效【建议初值,评审确认】(如 access 30min + refresh 7d)」改为**定档**——**access 15 分钟**（`Authorization: Bearer`,走业务链路,由网关校验）+ **refresh 7 天**（HttpOnly + Secure + SameSite Cookie,**不经网关业务链路**,仅用于换发短 token）;② 网关落地**校验侧**（design D15）:短 token 须 `alg=HS256`、`sub` 非空白、`exp` 未过期且 ≤ `gateway.auth.access-token-max-ttl`(默认 15m)+`clock-skew`(默认 60s),超长/无 sub 一律 401+2001;③ **换发（refresh）接口尚未实现**（M1 无登录接口,新增属接口清单变更,已登记待评审）;④ **真机双进程联调**（网关 18081 + 真实 ACC 8080 + 真实 MariaDB 33061）发现并修复 ACC 数据层会话语义缺陷（事务永不提交 → 写不落库/读陈旧/持锁阻塞 50s）,新增真实库装配回归测试（ACC 253 用例·网关 139 用例全绿）;⑤ §8.4 风险表「JWT 时效」由【待评审】转已定档;高并发 v0.8 §7 同步 | ✅ 定档（用户裁决 2026-09-15） |
 | v1.18 | 2026-09-15 | **双 token 会话凭据生命周期交付（登录签发 / 换发轮换 / 登出吊销）**：① §6.4.1 ACC 接口清单 **+3 行**（`POST /acc/auth/login` / `/acc/auth/refresh` / `/acc/auth/logout`），前端接口 **16 → 19**；② §8.4.1 登录态段补**端点 + 单次使用轮换 + 会话族重用检测（重放即整族吊销 + 安全审计）+ 5 秒并发宽限 + Cookie 属性（`HttpOnly; Secure; SameSite=Lax; Path=/api/v1/acc/auth`）+ Origin/Referer 校验 + ACC 生产需 Redis 且不降级**；③ §6.2 错误码注（会话三端点失败统一复用 **2001**，不新增码；存储不可用 **503 + 5003**；`_common` 无新增码）；④ §2.8/§3.1/§4.4 存储与依赖：新增会话三键（`acc:session:{familyId}` / `acc:refresh:{jti}` / `revoked:jti:{jti}`）归属与容量口径（≈7 天活跃会话数、数十 MB、禁用易失淘汰），Redis 行标注 ACC 生产需 Redis；⑤ 权威接口源 `services/acc/docs/openapi.yaml` 升 **v1.2.0**（+3 路径 + LoginRequest/SessionView/LogoutResult + Set-Cookie 响应头描述）；⑥ 网关侧增量仅「白名单 login/refresh（logout 不放行）+ Cookie 原样透传 + 吊销名单读取」，**签发不属网关**；高并发 v0.9 §7.3、边界基准 v1.9 §2.1/§2.15、`docs/待评审事项汇总.md` G-07 同步 | ✅ 定档（用户裁决 2026-09-15） |
 | v1.19 | 2026-09-16 | **用户习惯与购买影响因素（长期记忆）归属定档 + 平台不引入 PostgreSQL（用户裁决，方案 2/A 批）**：① **PROFILE 为长期记忆类数据唯一权威存储**——画像域 4→7 表（新增 `profile_habit` 习惯结论 / `profile_habit_factor` 购买影响因素权重十类因素码 / `behavior_daily_agg` 行为日聚合按月分表），§4.1 实体清单、§4.3 数据分级、§4.5 ⑥ 画像域同步；② **AICORE 无状态计算**（`POST /aicore/habit/summarize`，只算不存、不建记忆表），算法迭代不触发数据迁移；③ **平台不引入 PostgreSQL**——§4.4 明确「短期记忆→Redis（会话 30min TTL）、长期记忆→MySQL（PROFILE 画像域）、计算与存储分离」，全平台关系库维持 MySQL 8（信创兼容层口径不变）；④ 合规口径——习惯属 J-07 画像类数据，**不在 R-06「不留跨会话记忆（对话原文）」管辖范围内**（PRD R-06/J4-2 **不需改写**），只存「权重 + 样本量 + 可解释证据」、不存人格推断标签、权重只进排序不进定价；⑤ 已回改：`services/profile/docs/er.md` v1.1（七章齐全、画像域 7 表）、`services/profile/docs/openapi.yaml` v1.1.0（+`GET`/`DELETE /profile/me/habits`）、`services/profile/docs/README.md`、`services/aicore/docs/er.md` v1.2（+`ocr_correction` / 模型血缘 / 权威回写字段 / 准确率闭环 §7.11）、`services/aicore/docs/openapi.yaml` v1.1.0、边界基准 v2.0（§2.11/§2.12/§3/§4.16-C16） | 🟡 待评审 |
+| v1.20 | 2026-09-20 | **AICORE 数据库设计增量：`ai_task.input_json` 入参载荷（K-01 / Q1-A 用户裁定）**：① `services/aicore/docs/er.md` 升 **v1.4**——`ai_task` 新增 `input_json`（`json NULL`，逐字载荷键 `{imageKey, docType, scene}`，**不含任何图像内容**），供异步处理器据此取图与选通道（执行器经 `ClaimedTask` 只给 `task_id`/`type`/`account_id`/`created_at`，无本列则无从知道「处理什么」）；② §6.1 数据字典逐列说明「日志与响应 MUST NOT 回显」、§7.1 写明本列**不是**血缘（血缘归 `model_meta`）；③ `scene` 由「只校验、不落库」改为进载荷（枚举校验保留，非法值仍 `1003`），`services/aicore/docs/README.md` §5 与本节图清单同步；④ 三源（`er.md` ↔ `deploy/sql/ddl/10_ai_task.template.sql` ↔ `repository/models.py`）同一次提交内一致，新增 Alembic 迁移给**已有** `ai_task_YYYYMM` 幂等加列（`information_schema` 先查后加，MUST NOT 重建表，守 §5.6 expand-migrate-contract） | 🟡 待评审 |
 | **v1.0** | 2026-09-11 | **评审通过定档（基线）**：① 用户裁决——**L-04 派单 = 人工派单**（配送非即时、不引入派单算法，回改 §2.4/§5.15/§5.16 关联口径）；**运营主体 = 国有企业**（§10 风险表，解除 M0 阻塞）；② 需求口径定档：A-07 M1 信用分两维权重 = 基础合规 60 + 经营行为 40、J-03 权重 40/30/20/10 + 阈值 ≥80、K-03 置信度 0.9/0.7、图像留存 180/30 天、D2 48h / G1 7 个工作日；③ NFR 阈值初值（TBD-1~13）与 14 份 er.md §5.7 标定项评审通过（★项压测/运行标定）；④ 前端四态三问裁决（分档标签/筛选可恢复/无权限态纳入）；⑤ 规格书 §10 变更 13 项功能点登记（PRD v2.3）；全量裁决清单见 `docs/待评审事项汇总.md` | ✅ **基线** |
 | v1.x | — | 评审基线（评审通过后） | — |

 **读者**：设计/开发/测试/运营/监管;评审对照 `agent-sdlc-standard` G 门禁与规格书 §9 验收标准。

 ---

 ## 1. 设计概述

 ### 1.1 设计目标与原则
@@ -1843,20 +1844,21 @@ AI 网关底座（K-02）是 AICORE 内面向大模型的**应用级网关**（
 所有图独立存放于 `docs/design/diagrams/`,每个文件为 `.md`(内含 Mermaid 代码块),**用 Typora 打开即可直接渲染查看**;文档正文以链接引用,改图只改独立文件。服务级数据库设计文档（ER/分库分表/数据字典/表设计）随各服务 `docs/` 存放（与服务 OpenAPI 同目录、单一来源）,如 ACC 的 `services/acc/docs/er.md`。

 | 图 | 文件 |
 |---|---|
 | 系统上下文图（§2.2） | [01-系统上下文图.md](diagrams/01-系统上下文图.md) |
 | 逻辑架构·分层（§2.3） | [02-逻辑架构-分层.md](diagrams/02-逻辑架构-分层.md) |
 | 部署架构（§2.5） | [03-部署架构.md](diagrams/03-部署架构.md) |
 | 核心实体关系 ER（§4.2） | [04-核心实体关系-ER.md](diagrams/04-核心实体关系-ER.md) |
 | 账户服务 ACC 数据库设计（ER+分库分表+数据字典+表设计,§5.1,服务级） | [er.md](../../services/acc/docs/er.md) |
 | AI 能力中心 AICORE 数据库设计（ER+分库分表+数据字典+表设计,§5.12,服务级） | [er.md](../../services/aicore/docs/er.md) |
+| AI 能力中心 AICORE 数据库设计增量：`ai_task.input_json` 入参载荷（v1.4,§5.12,服务级） | [er.md](../../services/aicore/docs/er.md) |
 | 智能助手 ASSIST 数据库设计（ER+存储落位+数据字典+结构设计,§5.7,服务级） | [er.md](../../services/assist/docs/er.md) |
 | 民生互动 CIVIC 数据库设计（ER+分库分表+数据字典+表设计,§5.13,服务级） | [er.md](../../services/civic/docs/er.md) |
 | 结算服务 SETTLE 数据库设计（ER+分库分表+数据字典+表设计,§5.2,服务级） | [er.md](../../services/settle/docs/er.md) |
 | 信用档案服务 CRED 数据库设计（ER+分库分表+数据字典+表设计,§5.3,服务级） | [er.md](../../services/cred/docs/er.md) |
 | 用工服务 EMP 数据库设计（ER+分库分表+数据字典+表设计,§5.4,服务级） | [er.md](../../services/emp/docs/er.md) |
 | 工单服务 TICKET 数据库设计（ER+分库分表+数据字典+表设计,§5.5,服务级） | [er.md](../../services/ticket/docs/er.md) |
 | 溯源服务 TRACE 数据库设计（ER+分库分表+数据字典+表设计,§5.6,服务级） | [er.md](../../services/trace/docs/er.md) |
 | 商品服务 PROD 数据库设计（ER+分库分表+数据字典+表设计,§5.8,服务级） | [er.md](../../services/prod/docs/er.md) |
 | 交易服务 TRADE 数据库设计（ER+分库分表+数据字典+表设计,§5.9,服务级） | [er.md](../../services/trade/docs/er.md) |
 | 监管看板服务 DASH 数据库设计（ER+分库分表+数据字典+表设计,§5.10,服务级） | [er.md](../../services/dash/docs/er.md) |
diff --git a/services/aicore/deploy/sql/ddl/10_ai_task.template.sql b/services/aicore/deploy/sql/ddl/10_ai_task.template.sql
index 6c1cdd7..1ceaa9f 100644
--- a/services/aicore/deploy/sql/ddl/10_ai_task.template.sql
+++ b/services/aicore/deploy/sql/ddl/10_ai_task.template.sql
@@ -15,20 +15,21 @@
 --
 -- 分片（er.md §5.2）：分片键 account_id + created_at，物理表 ai_task_YYYYMM；
 --   热表保留 12 个月，超期热转冷 OSS（Parquet/压缩）。
 -- 约束（er.md §7.1）：task_id 为业务号（`task_` 前缀 + UUID），Python 侧不参与雪花域。
 -- 库不在此文件内指定：由执行方以 `mysql -D <db>` 指定。

 CREATE TABLE IF NOT EXISTS `{table}` (
     `task_id`        varchar(32)  NOT NULL                  COMMENT '任务号 task_ 前缀 + UUID，轮询 GET /aicore/tasks/{taskId}',
     `account_id`     varchar(32)  NOT NULL                  COMMENT '提交账号，分表键（与 created_at 组合）',
     `idem_key`       varchar(64)  NULL     DEFAULT NULL     COMMENT '幂等键；uk_idem(account_id, idem_key) NULL 豁免（同月表内唯一）',
+    `input_json`     json         NULL     DEFAULT NULL     COMMENT '提交入参载荷：{imageKey, docType, scene}；不含图像内容',
     `type`           enum('OCR','VISION_REVIEW','KITCHEN_ANOMALY','RISK_PREDICT') NOT NULL COMMENT '任务类型（K-02 统一队列）',
     `status`         enum('PROCESSING','SUCCEEDED','FAILED','MANUAL_REVIEW') NOT NULL DEFAULT 'PROCESSING' COMMENT '任务状态机',
     `progress`       int unsigned NOT NULL DEFAULT 0        COMMENT '进度百分比 0~100',
     `error_code`     varchar(16)  NULL     DEFAULT NULL     COMMENT 'FAILED 业务码：4003 通道失败已转人工 / 5002 依赖超时',
     `model_meta`     json         NULL     DEFAULT NULL     COMMENT '模型/Prompt 血缘：{channel, provider, modelVersion, promptVersion, thresholds（high/medium）}',
     `is_eval_sample` tinyint(1)   NOT NULL DEFAULT 0        COMMENT '固定评估集样本标记：模型/Prompt/阈值改动前后的准确率回归基线',
     `created_at`     datetime(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '提交时间，分表键',
     `finished_at`    datetime(3)  NULL     DEFAULT NULL     COMMENT '完成时间（终态时）',
     PRIMARY KEY (`task_id`),
     KEY `idx_account_created` (`account_id`, `created_at`),
diff --git a/services/aicore/deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py b/services/aicore/deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py
new file mode 100644
index 0000000..f20a0e7
--- /dev/null
+++ b/services/aicore/deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py
@@ -0,0 +1,146 @@
+"""add ai_task.input_json
+
+Revision ID: 6f1c9a4d2b70
+Revises: 2523574bd75d
+Create Date: 2026-09-20 11:40:00.000000
+
+## 本迁移为什么长这样（三条硬约束，缺一条就会在生产上出事）
+
+### 1. 目标是**已存在的** `ai_task_YYYYMM`，不是逻辑表 `ai_task`
+
+三张分片表**不进迁移**（`env.py` 的 `include_object` 两个方向都排除它们）：
+物理名带月份，月份是**运行期数据**。故本迁移 MUST NOT 写
+`op.add_column("ai_task", ...)` —— 库里根本没有叫 `ai_task` 的表
+（autogenerate 之所以生不出这条迁移，也是同一个原因：模型侧那张逻辑表被 `include_object` 挡住了）。
+
+于是本迁移的做法是：**查 `information_schema.columns`，找出所有已经存在的
+`ai_task_YYYYMM` 月表**，逐个幂等加列。结构定义仍然只有一处来源
+（`deploy/sql/ddl/10_ai_task.template.sql` 的权威模板，列定义逐字抄自 `er.md` §6.1 v1.4）：
+本文件**只**做"把那一列补到老月份表上"这一件事。
+
+### 2. 幂等：`information_schema` 先查后加，**不做破坏性 DDL**
+
+`ADD COLUMN` 没有 `IF NOT EXISTS`（MySQL 8 至今不支持），所以判存在这件事只能自己做。
+不查就加，第二次跑会以 `ERROR 1060 Duplicate column name` 失败——
+而"升级可以安全复跑"是本项目 `alembic upgrade head` 的既有口径
+（`tests/repository/test_migration.py` 正面钉住它）。
+
+**MUST NOT `DROP` / 重建月表**：月表里有任务行，重建即丢数据；
+且 `er.md` §5.6 的演进路径是 expand-migrate-contract（双写 → 回灌 → 切读 → 收缩），
+禁止破坏性 DDL 直上生产。故本迁移的 `upgrade()` 里**一个 `drop_*` 都没有**
+（由 `tests/repository/test_migration.py` 的
+`test_add_input_json_migration_is_idempotent_by_design` 守住）。
+
+### 3. 列定义逐字对齐 `er.md` §6.1（三源 = er.md ↔ DDL 模板 ↔ `models.py`）
+
+`json NULL DEFAULT NULL`。JSON 列**不带**字符集/排序规则（MySQL 的 JSON 类型是二进制存储，
+写了也会被忽略）——这一点与权威模板里 `model_meta` 的写法一致。
+
+**新月份表由建表流程带列，本迁移对它们是无事可做的 no-op**：`ensure_month_tables` /
+`apply_ddl.py` 渲染的模板已经含 `input_json`（本任务改的就是模板），
+所以"未来的月表"不需要任何迁移。本迁移只服务**已经建出来的月表**（生产上就是这种情况）。
+
+## downgrade 为什么是显式 no-op
+
+`env.py` 默认**拒绝** `alembic downgrade`（`expand-migrate-contract`，spec §2.3）；
+演练要显式 `-x allow_downgrade=1`。真要撤这一列，得先确认没有月份的作业在写它，
+而且撤列会把已落库的载荷一起丢掉——那是**运维决策**，不该由一个可被误敲的
+`downgrade base` 顺手做掉。故这里不提供撤销路径，只留一条可读的提示
+（`downgrade()` 必须存在：`test_migration.py` 把"缺函数"当成失败，防止纸面能力）。
+"""
+
+from __future__ import annotations
+
+from collections.abc import Sequence
+
+import sqlalchemy as sa
+from alembic import op
+
+# Alembic 的版本标识（revision 之间靠它们串成链）。
+revision: str = "6f1c9a4d2b70"
+down_revision: str | None = "2523574bd75d"
+branch_labels: str | Sequence[str] | None = None
+depends_on: str | Sequence[str] | None = None
+
+#: 要补的列（列定义逐字对齐 `er.md` §6.1 v1.4 与 DDL 模板）。
+INPUT_JSON_COLUMN: str = "input_json"
+
+#: 分片表的物理名前缀（月份后缀的判据在 `_user_tables` 里按"6 位数字"精确筛）。
+_SHARDED_TABLE_PREFIX: str = "ai_task_"
+#: 月份后缀的位数（`YYYYMM`）。
+_MONTH_SUFFIX_LENGTH: int = 6
+
+#: 目标库的库名从**当前连接**现取（`DATABASE()`），不写死：演练库是 `aicore_test`、
+#: 生产是 `aicore`，写死会让迁移在"不是那个库"的环境里静默查不到表、从而**什么都没做却报成功**。
+#:
+#: 这里用 `LIKE 'ai_task%'` 而不是 `LIKE 'ai_task\_%'`：后者要依赖 MySQL 的
+#: `NO_BACKSLASH_ESCAPES` 模式（默认下 `\_` 才是字面下划线），换个 sql_mode 语义就变了。
+#: 前缀宽一点没关系——真正的判据在 Python 侧（`ai_task_` + **恰好** 6 位数字 + 全为数字）。
+_FIND_MONTH_TABLES = sa.text(
+    "SELECT table_name FROM information_schema.tables "
+    "WHERE table_schema = DATABASE() "
+    "AND table_name LIKE :prefix"
+)
+
+#: 某张表上是否已有该列。
+_HAS_COLUMN = sa.text(
+    "SELECT COUNT(*) FROM information_schema.columns "
+    "WHERE table_schema = DATABASE() "
+    "AND table_name = :table "
+    "AND column_name = :column"
+)
+
+
+def _user_tables(connection: sa.Connection) -> list[str]:
+    """当前库里形如 `ai_task_YYYYMM` 的表名（按名字排序，结果确定）。
+
+    前缀只作粗筛，**真正的判据在这里**：后缀恰好 6 位且全为数字。
+    只靠 LIKE 的话 `ai_taskx202607` / `ai_task_notes` 这类名字也会被算进来，
+    本迁移就会在它们上面 `ADD COLUMN`（在别人的表上乱加列）。
+    """
+    rows = connection.execute(_FIND_MONTH_TABLES, {"prefix": f"{_SHARDED_TABLE_PREFIX}%"}).scalars()
+    return [
+        name
+        for name in rows
+        if name.startswith(_SHARDED_TABLE_PREFIX)
+        and name[len(_SHARDED_TABLE_PREFIX) :].isdigit()
+        and len(name) - len(_SHARDED_TABLE_PREFIX) == _MONTH_SUFFIX_LENGTH
+    ]
+
+
+def _has_input_json(connection: sa.Connection, table: str) -> bool:
+    """`table` 上是否已经有 `input_json` 列。"""
+    count = connection.execute(
+        _HAS_COLUMN, {"table": table, "column": INPUT_JSON_COLUMN}
+    ).scalar_one()
+    return bool(count)
+
+
+def upgrade() -> None:
+    """给**已经存在**的每个 `ai_task_YYYYMM` 幂等补上 `input_json`。
+
+    两类月表：**已存在**的（本迁移负责）与**将来才建**的（建表模板已含该列，本迁移无事可做）。
+    没有月表时本迁移是空操作——不报错，也不"顺手建一张表"：建表不属迁移职责
+    （物理名依赖月份，由 `sharding.ensure_month_tables` 在运行期现建）。
+    """
+    connection = op.get_bind()
+    # 动态表名进不了参数绑定（标识符不是值），故这里只能拼进 DDL；
+    # 表名**不是**用户输入——它来自 `information_schema` 且已按 `ai_task_` + 6 位数字筛过。
+    month_tables = _user_tables(connection)
+    for table in month_tables:
+        if _has_input_json(connection, table):
+            continue
+        op.add_column(
+            table,
+            sa.Column(INPUT_JSON_COLUMN, sa.JSON(), nullable=True),
+        )
+
+
+def downgrade() -> None:
+    """本迁移**不提供**撤销路径（显式 no-op，理由见模块 docstring）。
+
+    不是"忘了写"：撤掉 `input_json` 会丢掉已落库的提交载荷，而 `env.py` 默认就拒绝
+    `alembic downgrade`。真要在演练库上撤这一列，请显式手写 `ALTER TABLE ... DROP COLUMN`
+    并自行确认没有作业在写它。
+    """
+    return
diff --git a/services/aicore/docs/README.md b/services/aicore/docs/README.md
index 1b10956..545330e 100644
--- a/services/aicore/docs/README.md
+++ b/services/aicore/docs/README.md
@@ -78,13 +78,13 @@
 - **决策边界（C8）**：AI 只标记不决策，置信度分级（高 / 中 / 低），人工确认后处置，全链路审计；不自动处罚；**权威数据回写以 `review_verdict.authority_written` 工程化强制——无人工结论不得回写**。
 - **记忆边界（2026-09-16 增）**：本服务**不持有用户长期记忆、不建记忆表、不存对话原文**；习惯/影响因素由 PROFILE 唯一权威存储（边界基准 v2.0 §4.16-C16）。
 - **可观测**：OCR 通过率、预警准确率作为业务级监控指标（**"未标记样本抽样复核"用于发现漏检**）；SkyWalking Python agent 或 OTel 导出，traceId 与主站透传一致。

 ## 5. 参考文档

 - 《产品需求文档》PRD §2 背景与目标、§3.4 红线、§5.13（K 组）、§7 非功能需求
 - 《产品设计文档》PDD v1.19 §2.4 模块与服务映射、§3 技术选型、§4.4 存储策略、§5.12 AI 能力中心、§6.4.13 接口清单、§7.9 大模型对话合规、§8 非功能设计
 - 《微服务边界与职责基准》v2.0 §2.12（本服务边界卡，含无状态计算职责）、§3（跨服务职责矩阵）、§4.16-C16（习惯归属决策）
 - 接口文档（**唯一可手改源**）：`services/aicore/docs/openapi.yaml` v1.1.0（OpenAPI 3.0.3，前端接口 10 个；异步任务 + 人工复核闭环；公共组件引用 `services/_common/openapi.yaml`，勿复制内联；服务端间接口 3 个见文末 x-external-interfaces 附录——直播帧识别、批量风险扫描、**习惯权重无状态计算 `/aicore/habit/summarize`**）
-- 数据库设计说明书（ER + 分库分表 + 数据字典 + 表设计）：`services/aicore/docs/er.md` v1.2（口径：独立库 `aicore` **9 表**——8 表 + **`ocr_correction`（纠错回流）**；服务自有库原则（边界基准 v2.0 §2.12）；权威数据经事件回写 CRED/DASH；含 §7.11 准确率提升闭环；对齐 openapi.yaml v1.1.0 与《高并发架构演进设计》v1.0 §2/§3）
+- 数据库设计说明书（ER + 分库分表 + 数据字典 + 表设计）：`services/aicore/docs/er.md` v1.4（口径：独立库 `aicore` **9 表**——8 表 + **`ocr_correction`（纠错回流）**；服务自有库原则（边界基准 v2.0 §2.12）；权威数据经事件回写 CRED/DASH；含 §7.11 准确率提升闭环；对齐 openapi.yaml v1.1.0 与《高并发架构演进设计》v1.0 §2/§3；**v1.4 增 `ai_task.input_json`**——承载提交入参载荷 `{imageKey, docType, scene}`，让异步处理器经 `ClaimedTask` 之外拿到「处理什么」；`scene` 由「只校验不落库」改为进载荷；既有月表由 `deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py` 幂等加列）
 - Apifox 导入产物（**自动生成，禁止手改**）：`services/aicore/docs/openapi.apifox.json`
 - 流程时序：`docs/design/diagrams/13-AI视觉合规审核流程-K1.md`；需求专项：`docs/需求调研/核心成果/29-AI能力中心需求.md`
diff --git a/services/aicore/docs/er.md b/services/aicore/docs/er.md
index 1c9f8c6..c13841d 100644
--- a/services/aicore/docs/er.md
+++ b/services/aicore/docs/er.md
@@ -1,19 +1,19 @@
 # AI 能力中心服务（AICORE）数据库设计说明书

 > 内容：**ER 图 + 分库分表方案 + 数据字典 + 表设计说明书**（§1 图 / §2 实体清单 / §3 设计约定 / §4 关系说明 / §5 分库分表 / §6 数据字典 / §7 表设计说明书）。
 > 依据文档：`docs/design/产品设计文档.md` v1.19（§5.12 / §6.4.13 / §8.3.1 / §4.4）、`docs/design/微服务边界与职责基准.md` v2.0（§2.12 / §3 / §4.5 / §4.16-C16）、
 > `docs/design/高并发架构演进设计.md` v1.0（§2.1~§2.6、§3 异步削峰、ADR-7）、`services/aicore/docs/openapi.yaml` v1.1.0（**唯一可手改源**）。
 > 数据域归属：**独立库 `aicore`**（自建，与主站库隔离，M1 起；服务自有库原则，边界基准 v2.0 §2.12）；权威数据（A-02 档案/信用分、A-08 预警）仍在 CRED/DASH，经内部接口事件回写（不复制权威数据）。
 > **技术选型（2026-09-16 定档）**：独立库 `aicore` 维持 **MySQL 8**（与全平台一致，**不引入 PostgreSQL**）；用户习惯与购买影响因素**不由本服务持有**——本服务仅提供 `POST /aicore/habit/summarize` **无状态计算**（只算不存、不建记忆表），权威存储归 PROFILE（`profile_habit` / `profile_habit_factor` / `behavior_daily_agg`，边界基准 v2.0 §2.11/§4.16-C16）；短期会话记忆归 Redis（ASSIST 30 分钟 TTL），与长期习惯分属两条数据线（PDD v1.19 §4.4）。
 > 口径：与 openapi.yaml 冲突时以 openapi.yaml 为准。
-> 版本：v1.3 · 2026-09-19（v1.0「不落业务库」口径；v1.1 按用户拍板方案 A 改为**独立库 `aicore`**；v1.2 新增 **AI 准确率提升闭环结构**——`ocr_correction`（人工复核纠错回流）、`ai_task.model_meta`（模型/Prompt 血缘）、`review_verdict.authority_written/authority_event_id`（C8 人工确认才可写权威数据 + 事件对账），共 9 表；并登记「习惯权重无状态计算、不落库」边界；**v1.3 将 `ai_task.task_id` 定为 `task_` + 创建月 `YYYYMM` + UUID hex（自描述分片月，总长恒 32）**——修掉「上月提交、次月轮询即 404」，详见 §5.4/§7.1）。
+> 版本：v1.4 · 2026-09-20（v1.0「不落业务库」口径；v1.1 按用户拍板方案 A 改为**独立库 `aicore`**；v1.2 新增 **AI 准确率提升闭环结构**——`ocr_correction`（人工复核纠错回流）、`ai_task.model_meta`（模型/Prompt 血缘）、`review_verdict.authority_written/authority_event_id`（C8 人工确认才可写权威数据 + 事件对账），共 9 表；并登记「习惯权重无状态计算、不落库」边界；**v1.3 将 `ai_task.task_id` 定为 `task_` + 创建月 `YYYYMM` + UUID hex（自描述分片月，总长恒 32）**——修掉「上月提交、次月轮询即 404」，详见 §5.4/§7.1；**v1.4 增 `ai_task.input_json`**——承载提交入参载荷 `{imageKey, docType, scene}`，让异步处理器拿到「处理什么」（`ClaimedTask` 只有 task_id/type/account_id/created_at）；`scene` 由「只校验不落库」改为进载荷，详见 §6.1/§7.1）。

 ## 1. ER 图（Mermaid）

 ```mermaid
 erDiagram
     %% AICORE 独立库 aicore（MySQL 8，与主站库隔离）ER 图 · AI 网关底座 + 视觉审核 + 证照 OCR + 图像问答 + 风险预测（K-01~K-06）
     %% 辅助介质：MQ aicore.task（任务队列）/ aicore.conclusion（结论回写）、Redis（任务热态镜像/限流）、OSS（图像仅存对象键）
     %% 权威数据在 CRED（A-02 档案/信用分）/ DASH（A-08 预警），经内部接口事件回写——逻辑关联、非外键

     AI_TASK {
@@ -316,20 +316,21 @@ erDiagram

 > 通用约定：MySQL 8.0，引擎 InnoDB，字符集 utf8mb4；时间 `datetime(3)` 毫秒精度、UTC 存储、输出 Asia/Shanghai；置信度/风险分用 `decimal(3,2)`/`decimal(5,2)`（API 输出 number）；数组/内嵌对象用 JSON 列；本服务无金额字段；不存原始图像/证件明文（识别值仅存脱敏结果，图像仅存 OSS 对象键）；**枚举值与 openapi.yaml `components.schemas` 一一对应**；带 ★ 的值为建议初值、待标定（§5.7）。

 ### 6.1 ai_task（统一异步 AI 任务，按月分表 ai_task_YYYYMM）

 | 字段 | 类型 | 空 | 键 | 默认 | 说明 |
 |---|---|---|---|---|---|
 | task_id | varchar(32) | NO | PK | — | 任务号 `task_` 前缀 + 创建月 `YYYYMM` + UUID hex（**自描述分片月**，见 §5.4），轮询 GET /aicore/tasks/{taskId} |
 | account_id | varchar(32) | NO | — | — | 提交账号，**分表键**（与 created_at 组合） |
 | idem_key | varchar(64) | YES | UK(联合) | NULL | 幂等键；`uk_idem(account_id, idem_key)` NULL 豁免（同月表内唯一） |
+| input_json | JSON | YES | — | NULL | **提交入参载荷（v1.4 增）**：`{imageKey, docType, scene}`，供异步处理器据此取图与选通道；**不含任何图像内容**，日志与响应 MUST NOT 回显 |
 | type | enum('OCR','VISION_REVIEW','KITCHEN_ANOMALY','RISK_PREDICT') | NO | — | — | 任务类型（K-02 统一队列） |
 | status | enum('PROCESSING','SUCCEEDED','FAILED','MANUAL_REVIEW') | NO | — | PROCESSING | 任务状态机 |
 | progress | int UNSIGNED | NO | — | 0 | 进度百分比 0~100 |
 | error_code | varchar(16) | YES | — | NULL | FAILED 业务码：4003 通道失败已转人工 / 5002 依赖超时 |
 | model_meta | JSON | YES | — | NULL | **模型/Prompt 血缘（2026-09-16 增）**：`{channel, provider, modelVersion, promptVersion, thresholds（high/medium）}`；满足 PRD §4「依据什么模型」可追溯 |
 | is_eval_sample | tinyint(1) | NO | — | 0 | **固定评估集样本标记（2026-09-16 增）**：模型/Prompt/阈值改动前后的准确率回归基线 |
 | created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 提交时间，**分表键** |
 | finished_at | datetime(3) | YES | — | NULL | 完成时间（终态时） |

 ### 6.2 ocr_result（证照 OCR 结果，随任务同月分表 ocr_result_YYYYMM）
@@ -461,20 +462,23 @@ erDiagram

 - **用途**：统一任务队列与结果回执（K-02）——OCR/视觉审核/后厨识别/风险预测四类异步任务的公共任务壳。
 - **主键（策略）**：`task_id` varchar(32) 业务号（`task_` 前缀 + **创建月 `YYYYMM`** + UUID hex，**自描述分片月**，见 §5.4）；Python 侧不参与雪花域（高并发 §2.3.2 边界），无时钟回拨风险面。
 - **索引**：PRIMARY KEY(`task_id`)；KEY `idx_account_created`(`account_id`, `created_at`)——分片键剪枝 + 本人任务列表；UNIQUE KEY `uk_idem`(`account_id`, `idem_key`)——NULL 豁免，同月表内幂等（同 imageKey+docType 返回原任务号）；KEY `idx_status_created`(`status`, `created_at`)；**KEY `idx_eval`(`is_eval_sample`, `type`)**——固定评估集回归取样本（2026-09-16 增）。
 - **约束**：状态机 PROCESSING→SUCCEEDED/FAILED/MANUAL_REVIEW；仅本人可查（2002 越权）；按月分表，跨月查询走分表路由、禁跨分片 JOIN。
 - **轮询的月份来源（2026-09-19 定档）**：`GET /aicore/tasks/{taskId}` 从 **`task_id` 内解析创建月**（§5.4），
   故「本月表查不到」**不再**混淆「不存在」与「在上月表里」——上月提交的任务下月仍可轮询，
   且仍然**只查该月一张表**（满足 §5.3 的分片键下推、不跨分片）。
   热表 12 个月内的任务因此始终可查；超过 12 个月转冷归档后按 §5.5 的归档快照回捞（M1 未实现，返回 404）。
 - **血缘（2026-09-16 增）**：`model_meta` 必须随任务落库（通道/供应商/modelVersion/promptVersion/阈值快照）——满足 PRD §4「依据什么模型」可追溯；换模型后历史结论可比、可复盘准确率。
+- **入参载荷（v1.4 增）**：`input_json` 存提交时的原始入参（`imageKey`/`docType`/`scene`）——异步处理器经 `ClaimedTask` 只能拿到
+  `task_id`/`type`/`account_id`/`created_at`，没有本列就无从知道「处理什么」（三路只读取证的 F1）。`imageKey` 是 OSS 对象键、
+  **不是图像内容**，故本表仍满足「不存证件/人脸原始数据」（§7.1 安全条）。本列**不是**血缘（血缘归 `model_meta`），两者分工不同。
 - **评估集（2026-09-16 增）**：`is_eval_sample=true` 的样本构成**固定回归集**，模型/Prompt/阈值改动前后跑同一集对比，避免「无对照的变好了」。
 - **安全**：不存证件/人脸原始数据；result 内容脱敏输出。
 - **生命周期**：热表 12 个月 → 归档 OSS（Parquet/压缩）；审计日志 ≥6 月（WORM）。
 - **接口映射**：GET /aicore/tasks/{taskId}；生产方为各提交接口（POST /aicore/ocr、POST /aicore/vision/reviews 等）。

 ### 7.2 ocr_result（证照 OCR 结果，随任务同月分表）

 - **用途**：证照自动提取字段、比对有效期/类目（K-01），减少 A-01 人工核验量，仅预审、人工核验兜底。
 - **主键（策略）**：`task_id`（= 任务号），与 `ai_task` **同月同分片**，1:1 查询不跨分片。
 - **索引**：PRIMARY KEY(`task_id`)；无需附加索引（仅按任务号访问）。
diff --git a/services/aicore/src/aicore/api/ocr.py b/services/aicore/src/aicore/api/ocr.py
index 6ac2947..9b4a23f 100644
--- a/services/aicore/src/aicore/api/ocr.py
+++ b/services/aicore/src/aicore/api/ocr.py
@@ -26,26 +26,34 @@ RFC 9110 的 `202 Accepted` 定义即「请求已被接受处理，但处理尚
 响应体仍是平台信封。**如实登记的边界**：请求体不是 JSON 对象、字段类型不是字符串这类
 **解析/类型层**失败仍由框架渲染（`422` + `1002`/`1001`）——那是平台全局行为，
 不属本接口能改的范围；本模块只保证本接口声明的必填与枚举不出现 422
 （用例 `test_invalid_doc_type_and_missing_image_key_are_400_not_422` 正面钉住）。

 代价是 `OcrRequest` 的字段注解是 `str | None`（不是 `DocType` 枚举），故 FastAPI 自动生成的
 `/openapi.json` 对这几个字段只显示 `string`。**契约权威仍是 `docs/openapi.yaml`**
 （本项目口径：它是「唯一可手改源」），运行期取值域由下面的 `DocType` / `OcrScene`
 两个 `StrEnum` 单点判定。

-### 3. `scene` 只校验、不落库
+### 3. `scene` 校验后**进载荷**（v1.4 起；此前是"校验后丢弃"）

-`er.md` §6.1 的 `ai_task` **没有** `scene` 列，`ocr_result` 也没有；本任务 MUST NOT 为它新增列
-（会撞 Task 3.6 的三源比对——`er.md` ↔ DDL ↔ `models.py`）。故 `scene` 经枚举校验后**即丢弃**，
-既不进 `ai_task` 也不传给编排（提交编排不消费它）。这是**如实登记的丢弃**，
-不是「透传到某个下游」——本任务没有那个下游。
+`scene` 经 `OcrScene` 枚举校验（非法 → `1003`），然后**逐字进 `ai_task.input_json`**——
+与 `imageKey` / `docType` 一起构成异步处理器唯一能拿到的入参（执行器只给处理器
+`ClaimedTask`：`task_id`/`type`/`account_id`/`created_at`；见 `er.md` §7.1 的「入参载荷」条）。
+
+**这里记一次口径变更，免得后来者按旧注释理解**：在此之前 `er.md` §6.1 的 `ai_task`
+**没有**入参列，故本模块当时的口径是「`scene` 经枚举校验后**即丢弃**、不落库」——
+那条口径在当时是对的（没有列可落），但它随 `input_json` 落地**作废**。
+现状是：`scene` **不单独成列**（表里只有 `input_json` 这一个 JSON 列），
+而是作为载荷的一个键落库；`MUST NOT` 为它新增独立列。
+
+载荷里 `scene` 缺省（未提交该字段）时值为 `None`，**键仍在**——见
+`service/task/submit.py::submit_ocr_task` 的 docstring（键在不在是"载荷完不完整"的信号）。

 ### 4. 同步数据库访问下线程池

 `design.md` L200-204 的并发模型把 MySQL 访问定在**线程池**（同步 SQLAlchemy 会话）：
 路由是 `async def`（I/O 等待型入口在事件循环），但 `submit_ocr_task` 是同步仓储调用
 （本服务不引入 async driver，理由见 `repository/session.py`）。直接调用会把整个事件循环
 卡在一次数据库往返上——那是「并发数不高但 P95 爆表」的典型成因。故用 `run_in_threadpool`
 把「开会话 + 写库 + 写后立即读」整体交给工作线程：会话**在哪个线程创建就在哪个线程用完**
 （sqlite/MySQL 连接都有线程亲和性）。
 """
@@ -103,21 +111,23 @@ class DocType(StrEnum):
     """

     BUSINESS_LICENSE = "BUSINESS_LICENSE"
     PERMIT = "PERMIT"
     INSPECTION_REPORT = "INSPECTION_REPORT"


 class OcrScene(StrEnum):
     """OCR 应用场景（`openapi.yaml` 的 `OcrScene`，L691-695）。

-    取值只用于**校验**：见模块 docstring 第 3 条——`ai_task` 没有该列，本任务不落库。
+    取值的两个用途：① 本路由按它做**枚举校验**（非法 → `1003`）；
+    ② 校验后的值**逐字进 `ai_task.input_json.scene`**（v1.4 起）——
+    见模块 docstring 第 3 条（含"此前是校验后丢弃"这次口径变更的记录）。
     """

     MERCHANT_ONBOARDING = "MERCHANT_ONBOARDING"
     CERT_RENEWAL = "CERT_RENEWAL"
     SUPERVISOR_REVIEW = "SUPERVISOR_REVIEW"


 class OcrRequest(BaseModel):
     """`POST /aicore/ocr` 请求体形状（`openapi.yaml:696-707`）。字段名 MUST 保持 camelCase。

@@ -178,31 +188,36 @@ def require_doc_type(payload: OcrRequest) -> DocType:
         raise ParamError("缺少必填字段 docType（证照类型）", code=PARAM_MISSING_CODE)
     try:
         return DocType(payload.docType)
     except ValueError:
         raise ParamError(
             f"docType 取值非法：只能是 {[member.value for member in DocType]} 之一",
             code=PARAM_VALUE_CODE,
         ) from None


-def validate_scene(payload: OcrRequest) -> None:
-    """`scene` 可选，但给了就必须是枚举值（非法 → `1003`）；**校验通过即丢弃**。
+def validate_scene(payload: OcrRequest) -> str | None:
+    """`scene` 可选，但给了就必须是枚举值（非法 → `1003`）；返回**校验后的值**。

-    丢弃的理由见模块 docstring 第 3 条：`ai_task` / `ocr_result` 都没有该列，
-    本任务 MUST NOT 为它新增列（三源比对会红）。所以这里是「收下并检查、然后不带走」，
-    而不是「透传给下游」——没有下游可传。
+    返回值的用途：把 `scene` 一路交到 `submit_ocr_task`，最终逐字进
+    `ai_task.input_json.scene`（v1.4 起；此前这里是"校验通过即丢弃"，
+    当时 `ai_task` 没有入参列——口径变更的记录见模块 docstring 第 3 条）。
+
+    **返回值取自 `OcrScene(...)` 的成员、而不是原样回传 `payload.scene`**：
+    两者今天等价（枚举取值就是那几个字符串），但"校验"与"取值"取自**同一个表达式**
+    才谈得上"校验过的值"，否则将来枚举加了别名或规范化，这里会静默放行未规范化的输入。
+    `None` 表示没给（可选字段），用于载荷里写 `None`——**不是**"校验失败"。
     """
     if payload.scene is None:
-        return
+        return None
     try:
-        OcrScene(payload.scene)
+        return OcrScene(payload.scene).value
     except ValueError:
         raise ParamError(
             f"scene 取值非法：只能是 {[member.value for member in OcrScene]} 之一",
             code=PARAM_VALUE_CODE,
         ) from None


 @router.post(
     "/ocr",
     status_code=202,
@@ -226,68 +241,75 @@ async def submit_ocr(
       本次请求要落一行 `ai_task`）；
     - `get_now`：**由调用方传入的时刻**——分片月与 `created_at` 都由它现算，
       查幂等与插入共用同一个值（月边界，见 `service/task/submit.py`）；
     - `get_settings`：**只为两个置信度阈值**（Task 4.10）。它们在受理时被冻进
       `ai_task.model_meta.thresholds`（`spec.md:128` 的"**当次**快照"），执行期读回它来分级。
       注意这里**不读** `provider` / 凭据之类的字段——路由只用它做这一件事。

     幂等：`Idempotency-Key` 头显式给了就用它，否则由 `imageKey` + `docType` 派生
     （`er.md:290`「同 imageKey+docType 返回原任务号」）。命中时返回**原任务号**且库行数不增。

+    入参载荷：`imageKey` / `docType` / `scene` 三个键**逐字**（camelCase）进
+    `ai_task.input_json`（v1.4）——执行器只给处理器 `ClaimedTask`，
+    本列是第 5 组的处理器知道"处理什么"的唯一来源。
+
     准入：落库**之前**先过 `assert_submittable`，拿到策略再交给编排——
     任务类型的唯一来源是注册表（`design.md:194`），本端点只声明「提交哪一类」。
     若 `SUBMITTED_TASK_TYPE` 被改成未注册或 M1 未实现的类型，请求会在**受理处**被拒
     （`400` + `1003`），而不是先落一行再让执行器发现没人能处理它。
     """
     image_key = require_image_key(payload)
     doc_type = require_doc_type(payload)
-    validate_scene(payload)
+    scene = validate_scene(payload)
     # 准入判定：未注册 / M1 未实现 → ParamError(1003)（HTTP 400），落在落库之前。
     # 传出的策略也带回类型，故「类型从哪来」在这条路径上只有一个答案。
     policy: TaskPolicy = assert_submittable(SUBMITTED_TASK_TYPE)
     outcome: SubmitOutcome = await run_in_threadpool(
         _submit_in_session,
         factory,
         account_id=account_id,
         image_key=image_key,
         doc_type=doc_type.value,
+        scene=scene,
         idem_key=idempotency_key,
         now=now,
         policy=policy,
         thresholds=confidence_thresholds(
             high=settings.confidence_high,
             medium=settings.confidence_medium,
         ),
     )
     return Envelope[TaskAccepted].ok(TaskAccepted(taskId=outcome.task.task_id, status=PROCESSING))


 def _submit_in_session(
     factory: SessionFactory,
     *,
     account_id: str,
     image_key: str,
     doc_type: str,
+    scene: str | None,
     idem_key: str | None,
     now: datetime,
     policy: TaskPolicy,
     thresholds: Mapping[str, float],
 ) -> SubmitOutcome:
     """在工作线程里开会话并完成提交（**同步**函数，故 MUST 经 `run_in_threadpool` 调用）。

     **为什么不写成 `async def` 再逐句 await**：本服务的数据库访问是同步 SQLAlchemy
     （`repository/session.py` 已定档：同步会话 + 线程池，MUST NOT 引入 async driver），
     故这里的边界就是「整块同步工作交给线程池」，而不是把同步调用拆进 await 链。
     会话的 `with` 也必须在**同一个线程内**闭合：连接有线程亲和性，跨线程用同一条连接
     会直接报错（sqlite 的 `check_same_thread` 就是这么拦的）。
     """
     with factory.write_session() as session:
         return submit_ocr_task(
             session,
             account_id=account_id,
             image_key=image_key,
             doc_type=doc_type,
+            scene=scene,
             idem_key=idem_key,
             now=now,
             policy=policy,
             thresholds=thresholds,
         )
diff --git a/services/aicore/src/aicore/repository/models.py b/services/aicore/src/aicore/repository/models.py
index 4004198..645e321 100644
--- a/services/aicore/src/aicore/repository/models.py
+++ b/services/aicore/src/aicore/repository/models.py
@@ -97,20 +97,21 @@ class Base(DeclarativeBase):


 class AiTask(Base):
     """`ai_task` 统一异步 AI 任务（**按月分表**）。DDL：`10_ai_task.template.sql`。"""

     __tablename__ = "ai_task"

     task_id: Mapped[str] = mapped_column(String(32), primary_key=True)
     account_id: Mapped[str] = mapped_column(String(32), nullable=False)
     idem_key: Mapped[str | None] = mapped_column(String(64), nullable=True)
+    input_json: Mapped[dict[str, Any] | None] = mapped_column(JSON(), nullable=True)
     type: Mapped[str] = mapped_column(
         Enum(
             "OCR",
             "VISION_REVIEW",
             "KITCHEN_ANOMALY",
             "RISK_PREDICT",
             name="ai_task_type",
             native_enum=True,
             validate_strings=True,
             length=15,  # 最长值 KITCHEN_ANOMALY = 15 个字符
diff --git a/services/aicore/src/aicore/service/task/submit.py b/services/aicore/src/aicore/service/task/submit.py
index 0b80fb9..c0c1ec1 100644
--- a/services/aicore/src/aicore/service/task/submit.py
+++ b/services/aicore/src/aicore/service/task/submit.py
@@ -57,21 +57,21 @@
 自造会话——事务边界与「走主库还是从库」都归调用方（路由）决定。
 """

 from __future__ import annotations

 import hashlib
 import logging
 from collections.abc import Mapping
 from dataclasses import dataclass
 from datetime import datetime
-from typing import Final
+from typing import Any, Final

 from sqlalchemy.exc import IntegrityError
 from sqlalchemy.orm import Session

 from aicore.core.config import is_blank
 from aicore.core.errors import (
     PARAM_VALUE_CODE,
     AiCoreError,
     ParamError,
 )
@@ -152,36 +152,50 @@ def compute_idem_key(*, explicit: str | None, image_key: str, doc_type: str) ->
     return digest[:_DERIVED_IDEM_KEY_LENGTH]


 def new_task(
     *,
     account_id: str,
     task_type: str,
     idem_key: str | None,
     now: datetime,
     thresholds: Mapping[str, float],
+    input_payload: Mapping[str, Any],
 ) -> AiTask:
     """按 `er.md` §6.1 L284-298 **逐列**造一条新任务（不落库）。

     逐列口径（`status`/`progress`/`error_code`/`model_meta`/`is_eval_sample`/`finished_at`
     的取值都出自该表，不是实现者的偏好）：

     | 列 | 取值 | 依据 |
     |---|---|---|
     | `task_id` | `new_id("task", at=now)`（32 位业务号，非雪花） | `er.md` §5.4 v1.3 |
     | ↑ 其中**内嵌创建月 `YYYYMM`**，故轮询能自行定位月表（见 `query.py`） | 同上 |
     | `type` | 传入的 `task_type`（受理处从注册表策略里带来） | §6.1 L291 + `design.md:194` |
     | `status` | 固定 `PROCESSING`——**不得由调用方指定** | §6.1 L292 列默认值 |
     | `progress` | `0` | §6.1 L293「0~100」 |
     | `error_code` / `finished_at` | `None`（终态才有值） | §6.1 L294 / L298 |
     | `model_meta` | **只放阈值快照** `{"thresholds": {...}}`（见下） | §6.1 L295 + `spec.md:128` |
     | `is_eval_sample` | `False`：固定评估集样本由取样流程标记，不在提交期决定 | §6.1 L296 |
+    | `input_json` | 传入的 `input_payload`（**按值拷一份**，见下） | §6.1 L290 v1.4 + §7.1 |
+
+    ## `input_json` 是「处理器唯一能拿到的入参」（v1.4）
+
+    执行器把任务交给处理器时只带 `ClaimedTask`（`task_id`/`type`/`account_id`/`created_at`），
+    故**不落本列，第 5 组的处理器就无从知道「处理什么」**（`er.md` §7.1 的「入参载荷」条）。
+    载荷的键名（`imageKey`/`docType`/`scene`）由**受理处**按契约逐字拼好——
+    本函数不做键名映射、也不认识这三个字段：它只负责"把调用方给的载荷原样落库"，
+    这样「载荷长什么样」这件事只有一处定义（`api/ocr.py`），不会在两层各拼一半。
+
+    **按值拷一份**（`dict(input_payload)`）：`AiTask` 要活到 `insert` 之后（写后立即读还要
+    按主键查回），持有调用方那个 Mapping 的引用意味着调用方事后的改动会**悄悄改写**待落库的
+    载荷。拷贝的代价是一次浅拷贝，收益是"落库的值"与"构造时的值"是同一件事。

     ## `model_meta` 在**提交期**就写阈值快照（Task 4.10）

     `spec.md:128` 要的是「**当次**置信度阈值快照」——留痕的意义是"依据什么阈值作出的判定"
     可追溯。提交期是"当次"能被**冻结**的最早时刻，也是 M1 阶段唯一可观测的时刻
     （没有真实 OCR 执行，见 `service/task/confidence.py` 的模块 docstring）。

     另外四个血缘键（`channel` / `provider` / `modelVersion` / `promptVersion`）**要等真正
     调用通道之后才知道**，故这里**只**写 `thresholds` 一个键——第 5 组拿到
     `ProviderResult.identity` 后用 `ProviderIdentity.as_model_meta()` 合并写回。
@@ -190,37 +204,39 @@ def new_task(
     `now` 由**调用方**传入（可注入固定时钟）：测试要能构造跨月边界与固定时间，
     而测试内 MUST NOT 出现任意 sleep（`tests/conftest.py` 文件头）。
     **时区口径**：`er.md` §6 绪定「UTC 存储」，故传 UTC 感知时间；
     naive 值会在 `TaskRepo.insert` / `ShardKey` 处被拒（`ParamError(1002)`），
     因为「猜错时区」的表现是**静默跨月错片**，比抛错危险得多。
     """
     return AiTask(
         task_id=new_id("task", at=now),
         account_id=account_id,
         idem_key=idem_key,
+        input_json=dict(input_payload),
         type=task_type,
         status=PROCESSING,
         progress=0,
         error_code=None,
         model_meta={MODEL_META_THRESHOLDS_KEY: dict(thresholds)},
         is_eval_sample=False,
         created_at=now,
         finished_at=None,
     )


 def submit_ocr_task(
     session: Session,
     *,
     account_id: str,
     image_key: str,
     doc_type: str,
+    scene: str | None,
     idem_key: str | None,
     now: datetime,
     policy: TaskPolicy,
     thresholds: Mapping[str, float],
 ) -> SubmitOutcome:
     """受理一次 OCR 提交：幂等命中即返回既有任务，否则落库并读回。**顺序是硬要求**。

     1. **先查幂等**：`find_by_idem_key` **带 `account_id`**（`uk_idem` 是两列唯一键）——
        只按 `idem_key` 查会让 A 账号的键命中 B 账号的任务；
     2. **命中即返回**（`created=False`）：MUST NOT 新建、MUST NOT 更新既有行任何一列
@@ -229,20 +245,36 @@ def submit_ocr_task(
     3. **未命中**：`new_task` + `TaskRepo.insert`（`created=True`）；
     4. **写后立即读**：紧接着用**同一个 `Session`** 按主键查回（`er.md` §5.5：
        任务提交后立即轮询强制走主库；`repository/base.py` R3：同会话即主库连接）。
        读回的行才是返回值——受理回执因此反映**库里真实的行**，而不是内存里那份「以为写进去了」
        的对象。

     `idem_key` 形参是**显式的头值**（未给为 `None`）；生效键由 `compute_idem_key` 在内部派生
     ——派生规则属 service 关切，api 层只负责把请求头原样带进来，MUST NOT 在路由里重写一遍
     （`image_key` / `doc_type` 也因此不是摆设：它们正是派生分支的输入）。

+    ## 入参载荷逐字落 `input_json`（v1.4，Q1-A）
+
+    本函数是**载荷的唯一构造处**：`{imageKey, docType, scene}` 三个键名**逐字**取自
+    `openapi.yaml` 的 `OcrRequest`（camelCase），值就是本次提交的三个入参。为什么必须落这一列、
+    以及为什么键名不能改写成 snake_case，见 `new_task` 的 docstring（执行器只给处理器
+    `ClaimedTask`，本列是"处理什么"的唯一来源；键名漂移会让处理器静默读到 `None`）。
+
+    幂等命中时**不写**（`created=False`，既有行一列都不动）：`input_json` 是"**首次**提交的
+    入参"快照，与 `model_meta.thresholds` 同性质。第二次提交即便换了 `scene`，返回的也是
+    原任务、原载荷——`spec.md:39-40` 要的正是「返回原任务号，不新建任务、不重复调用模型」，
+    而"改一列"同样属于对既有任务的改动。
+
+    `scene` **可选**（`openapi.yaml` 的 `OcrRequest` 里它不是必填）：`None` 时载荷里
+    `scene` 键的值就是 `None`，**键仍然在**——删掉这个键会让"没给 scene"与"载荷残缺"
+    两种形态在库里长得一样，而处理器只需要读一个值。
+
     `policy` 是**已过准入判定**的任务类型策略（受理处调 `assert_submittable` 的返回值）：
     本函数不重复判定，只取 `policy.task_type` 落库。把「准入」与「使用」分成两步，
     是为了让「未实现类型被拒」只发生在受理处一个地方（两处判定必然漂移）。

     `thresholds` 是**受理时的置信度分级阈值快照**（`confidence_thresholds(...)` 的产物）：
     它被冻进 `ai_task.model_meta.thresholds`（`spec.md:128` 的「**当次**快照」），
     执行期（第 5 组）读回它来分级，而**不是**读当时的全局配置——否则运营一改阈值，
     历史任务的分级依据就会跟着漂移，"留痕"也就无从谈起。
     幂等命中时**不写**（`created=False`，既有行一列都不动）。

@@ -282,20 +314,23 @@ def submit_ocr_task(
             idem_key=effective_key,
         )
         if existing is not None:
             return SubmitOutcome(task=existing, created=False)
     task = new_task(
         account_id=account_id,
         task_type=policy.task_type,
         idem_key=effective_key,
         now=now,
         thresholds=thresholds,
+        # 键名逐字取自 `openapi.yaml` 的 `OcrRequest`（camelCase）：契约名字进库，
+        # 处理器按同一个名字读回（见本函数 docstring 的「入参载荷」一节）。
+        input_payload={"imageKey": image_key, "docType": doc_type, "scene": scene},
     )
     try:
         repo.insert(session, task)
     except IntegrityError:
         if effective_key is None:
             # 没有幂等键就不可能撞 `uk_idem`（NULL 豁免），故这次冲突来自别的约束
             # ⇒ 不吸收，原样上抛（不把别的写失败伪装成幂等命中）。
             raise
         absorbed = _resubmit_after_key_conflict(
             session,
diff --git a/services/aicore/tests/api/test_ocr_submit.py b/services/aicore/tests/api/test_ocr_submit.py
index 0fe96b9..31133f2 100644
--- a/services/aicore/tests/api/test_ocr_submit.py
+++ b/services/aicore/tests/api/test_ocr_submit.py
@@ -23,27 +23,30 @@ import logging
 import sys
 import types
 from collections.abc import Mapping
 from datetime import UTC, datetime
 from pathlib import Path
 from typing import Any

 import pytest
 from fastapi.testclient import TestClient
 from httpx import Response
-from sqlalchemy import Engine, text
+from sqlalchemy import Engine, MetaData, select, text
 from sqlalchemy.exc import IntegrityError
+from sqlalchemy.orm import Session

 from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
 from aicore.api.ocr import IDEMPOTENCY_KEY_HEADER, SUBMITTED_TASK_TYPE, TaskAccepted
 from aicore.core.lease import InMemoryLockStore
 from aicore.core.task_runner import ClaimedTask, RunnerConfig, TaskRunner
+from aicore.repository.base import physical_table
+from aicore.repository.models import AiTask
 from aicore.repository.task_lease_store import SqlTaskLeaseStore
 from aicore.repository.task_repo import TaskRepo
 from aicore.service.task.registry import REGISTRY, assert_submittable
 from aicore.service.task.submit import submit_ocr_task

 PROJECT_ROOT = Path(__file__).resolve().parents[2]
 #: 被变异/被直接驱动的生产模块（Task 4.9 的两条自证与"防御性分支"用例都要读它）。
 SUBMIT_PATH = PROJECT_ROOT / "src" / "aicore" / "service" / "task" / "submit.py"

 ACCOUNT_ID = "acc_ocr_owner"
@@ -86,21 +89,26 @@ def _derived_key(image_key: str, doc_type: str) -> str:

 def _post(
     client: TestClient,
     *,
     user: str | None = ACCOUNT_ID,
     image_key: str | None = IMAGE_KEY,
     doc_type: str | None = DOC_TYPE,
     scene: str | None = None,
     idempotency_key: str | None = None,
 ) -> Response:
-    """发一次提交。**缺省即"字段/头不出现"**（不是送空串），三态才分得清。"""
+    """发一次提交。**缺省即"字段/头不出现"**（不是送空串），三态才分得清。
+
+    `idempotency_key` 不只是为了测幂等：**"非法参数不得落行"这类断言必须带一个新的显式键**，
+    否则第二次提交会因同 `imageKey`+`docType` 命中幂等而"行数不变"——
+    那条断言看起来绿了，实际什么都没验到。
+    """
     payload: dict[str, Any] = {}
     if image_key is not None:
         payload["imageKey"] = image_key
     if doc_type is not None:
         payload["docType"] = doc_type
     if scene is not None:
         payload["scene"] = scene
     headers: dict[str, str] = {}
     if user is not None:
         headers[ACCOUNT_ID_HEADER] = user
@@ -384,43 +392,116 @@ def test_invalid_doc_type_and_missing_image_key_are_400_not_422(
     assert bad_doc_type.json()["code"] == 1003
     assert bad_doc_type.json()["data"] is None

     missing_image_key = _post(api_client, image_key=None)
     assert missing_image_key.status_code == 400
     assert missing_image_key.json()["code"] == 1001

     assert _task_rows(sandbox_engine) == [], "参数不合法的请求 MUST NOT 落任务行"


-def test_scene_is_validated_but_never_persisted(
+def test_scene_is_validated_and_persisted_inside_the_payload(
     api_client: TestClient, sandbox_engine: Engine, clock: _Clock
 ) -> None:
-    """第 16 条的延伸：`scene` 合法值放行、非法值 `1003`，且**始终不落库**。
+    """第 16 条的延伸：`scene` 合法值放行、非法值 `1003`，且**落在 `input_json` 里**。
+
+    ## 本用例在 v1.4 改了口径（改前是 `test_scene_is_validated_but_never_persisted`）
+
+    改前 `ai_task` **没有**入参列，故当时的口径是「`scene` 校验后即丢弃」，用例正面钉的是
+    「列清单里没有 scene」。v1.4 增了 `input_json`（`er.md` §6.1/§7.1）后，丢弃口径作废：
+    载荷里的 `scene` 必须与请求逐字一致——执行器只给处理器 `ClaimedTask`，
+    不落载荷第 5 组就不知道"用什么场景"。

-    依据：`er.md` §6.1 的 `ai_task` 没有 `scene` 列，`ocr_result` 也没有，
-    本任务 MUST NOT 为它新增列（会撞 Task 3.6 的三源比对）。故「列清单里没有 scene」
-    是设计事实，而不是遗漏——这条断言把它变成可核对的证据。
+    ## 两条断言仍然保留（它们是**没变**的那半）
+
+    - `"scene" not in row`：**仍然成立**——`scene` 不是独立列，本变更 MUST NOT 为它加列
+      （唯一的列是 `input_json`；多一列会撞三源比对）。这正是"从丢弃改为进载荷"的边界：
+      进载荷 ≠ 加列。
+    - 非法值 → `400` + `1003` 且不落行：枚举校验 MUST 保留（载荷落的是**校验过**的值）。
+
+    非法分支用一条**新的显式幂等键**发第二次：不带键时同 `imageKey`+`docType` 会命中幂等、
+    行数不变，于是"不得落行"这条断言会**因为幂等**成立而不是因为校验拦住了——
+    那是假绿（`_post` 的 docstring 也点了这件事）。
     """
     accepted = _post(api_client, scene="SUPERVISOR_REVIEW")
-    assert accepted.status_code == 202
+    assert accepted.status_code == 202, f"合法 scene 应放行：{accepted.text[:200]}"
     row = _task_rows(sandbox_engine)[0]
-    assert "scene" not in row, f"ai_task 不应有 scene 列（er.md §6.1），实际列：{sorted(row)}"
+    assert "scene" not in row, (
+        f"ai_task 不应有 scene 独立列（er.md §6.1：唯一的入参列是 input_json），"
+        f"实际列：{sorted(row)}"
+    )
+    assert json.loads(row["input_json"])["scene"] == "SUPERVISOR_REVIEW", (
+        f"scene 应逐字进 input_json 载荷，实际 {row['input_json']!r}"
+    )

-    rejected = _post(api_client, scene="BOGUS_SCENE")
+    rejected = _post(api_client, scene="BOGUS_SCENE", idempotency_key="idem-bogus-scene")
     assert rejected.status_code == 400
     assert rejected.json()["code"] == 1003
-    assert len(_task_rows(sandbox_engine)) == 1, "非法 scene 的请求不得落行"
+    assert len(_task_rows(sandbox_engine)) == 1, (
+        "非法 scene 的请求不得落行（用新幂等键发，排除幂等命中导致的'行数不变'假绿）"
+    )
+
+
+def test_submitted_payload_is_persisted_so_the_handler_can_read_it(
+    api_client: TestClient, sandbox_engine: Engine, clock: _Clock
+) -> None:
+    """受理必须把「要处理什么」落库（Task 1 / Q1-A：`ai_task.input_json`）。
+
+    处理器经 `ClaimedTask` 只拿得到 `task_id`/`type`/`account_id`/`created_at`
+    （`core/task_runner.py` 的 `ClaimedTask`），若受理不落载荷，第 5 组的处理器
+    无从知道 `imageKey`/`docType`/`scene` —— 这条用例就是那个前置的守备。
+
+    **两个键名逐字断言**（`imageKey` / `docType`，camelCase）：载荷键名跟的是**接口契约**
+    （`openapi.yaml` 的 `OcrRequest`），不是 Python 侧的 snake_case 习惯。写成
+    `image_key` 会让第 5 组按 `payload["imageKey"]` 读时拿到 `None`（又一份静默失败）。
+
+    **`input_json` 只经 ORM 读回**（不像本文件其余用例那样走裸 SQL）：它要验的正是
+    「载荷能不能被**处理器**读出来」，而处理器读的也是 ORM 映射；走裸 SQL 还会撞上
+    「JSON 列在裸读下是字符串」那件事（本文件的 `_model_meta_of` 就是为它存在的），
+    会把「类型对不对」这个真实关切淹进"要不要 `json.loads`"里。
+
+    **物理表名必须显式指定**（`AiTask.__table__.to_metadata(..., name=physical_table(...))`）：
+    `AiTask` 的逻辑名是 `ai_task`，而库里只有 `ai_task_YYYYMM`（分片靠 `repository/sharding.py`
+    现算，元数据里 MUST NOT 出现物理名）。直接 `select(AiTask)` 会去查一张**不存在**的逻辑表
+    ——本用例第一次跑就是那么红的（`no such table: ai_task`）。
+    """
+    response = api_client.post(
+        "/aicore/ocr",
+        json={
+            "imageKey": "cert/oss/2026/07/abc123.jpg",
+            "docType": "BUSINESS_LICENSE",
+            "scene": "MERCHANT_ONBOARDING",
+        },
+        headers={ACCOUNT_ID_HEADER: ACCOUNT_ID},
+    )
+    assert response.status_code == 202, f"受理失败：{response.text[:200]}"
+    task_id = response.json()["data"]["taskId"]
+
+    physical = AiTask.__table__.to_metadata(MetaData(), name=physical_table("ai_task", "202607"))
+    with Session(sandbox_engine) as session:
+        row = session.execute(
+            select(physical).where(physical.c.task_id == task_id)
+        ).mappings().one()
+
+    assert row["input_json"] == {
+        "imageKey": "cert/oss/2026/07/abc123.jpg",
+        "docType": "BUSINESS_LICENSE",
+        "scene": "MERCHANT_ONBOARDING",
+    }
+    assert set(row["input_json"]) == {"imageKey", "docType", "scene"}, (
+        f"载荷只允许契约那三个键（MUST NOT 含图像内容/别的内部字段）："
+        f"{sorted(row['input_json'])}"
+    )


 @pytest.mark.parametrize(
-    ("task_type", "expect_in_message"),
-    [
+    ("task_type", "expect_in_message"),    [
         ("VISION_REVIEW", "M1 未实现"),
         ("NOT_A_REGISTERED_TYPE", "未注册"),
     ],
 )
 def test_acceptance_path_really_gates_on_the_registry(
     api_client: TestClient,
     sandbox_engine: Engine,
     clock: _Clock,
     monkeypatch: pytest.MonkeyPatch,
     task_type: str,
@@ -879,17 +960,18 @@ def test_none_idem_key_conflict_is_not_absorbed(

     with (
         pytest.raises(IntegrityError, match="task_id"),
         api_client.app.state.engine_factory.write_session() as session,
     ):
         submit_ocr_task(
             session,
             account_id=ACCOUNT_ID,
             image_key=IMAGE_KEY,
             doc_type=DOC_TYPE,
+            scene=None,
             idem_key="idem-explicit-ignored",
             now=JULY,
             policy=assert_submittable(SUBMITTED_TASK_TYPE),
             thresholds={"high": 0.9, "medium": 0.7},
         )

     assert len(_task_rows(sandbox_engine)) == 1, "失败路径上又落了行"
diff --git a/services/aicore/tests/api/test_task_poll.py b/services/aicore/tests/api/test_task_poll.py
index 52335d1..43addf3 100644
--- a/services/aicore/tests/api/test_task_poll.py
+++ b/services/aicore/tests/api/test_task_poll.py
@@ -12,35 +12,38 @@

 ## 时间

 与 `test_ocr_submit.py` 同口径：沙盒只有 `ai_task_202607` / `ai_task_202608`，
 故统一把时钟钉在 2026-07（`api/deps.py::get_now` 的注入点）。
 """

 from __future__ import annotations

 import ast
+import dataclasses
 from collections.abc import Sequence
 from datetime import UTC, datetime
 from pathlib import Path
 from typing import Any

 import pytest
 import yaml
 from fastapi.testclient import TestClient
 from httpx import Response
 from sqlalchemy import Engine, text

 from aicore.api.deps import ACCOUNT_ID_HEADER, get_now
 from aicore.api.tasks import DECLARED_STATUSES, TaskResult
 from aicore.core import errors as errors_module
 from aicore.core.idgen import new_id
+from aicore.repository.models import AiTask
+from aicore.service.task.query import TaskSnapshot, snapshot_of
 from aicore.service.task.state import ALL_STATUSES

 PROJECT_ROOT = Path(__file__).resolve().parents[2]
 OPENAPI = PROJECT_ROOT / "docs" / "openapi.yaml"
 TASKS_PY = PROJECT_ROOT / "src" / "aicore" / "api" / "tasks.py"
 OCR_PY = PROJECT_ROOT / "src" / "aicore" / "api" / "ocr.py"
 #: 提交编排（Task 4.9 §2.2 的补充判据：它 MUST NOT 自己开会话）。
 SUBMIT_PY = PROJECT_ROOT / "src" / "aicore" / "service" / "task" / "submit.py"

 ACCOUNT_ID = "acc_poll_owner"
@@ -456,20 +459,113 @@ def test_account_id_really_participates_in_the_filter(
     assert denied.json()["code"] == 2002

     allowed = _get(api_client, task_id, user=OTHER_ACCOUNT_ID)
     assert allowed.status_code == 200, (
         f"行确实存在且已属于 {OTHER_ACCOUNT_ID}：若这里 404，说明上面的 2002 其实是「查不到」"
         f"（{allowed.text[:200]}）"
     )
     assert allowed.json()["data"]["taskId"] == task_id


+def test_snapshot_whitelist_excludes_the_new_input_payload_column() -> None:
+    """**输出白名单**：v1.4 新增的 `input_json` MUST NOT 进对外快照（`TaskResult` 里没有它）。
+
+    ## 这条守的是什么（Task 1 的显式约束，不是顺手加的）
+
+    `er.md` §6.1 v1.4 的 `input_json` 落的是**提交入参**（含 `imageKey`）。
+    全局约束（本组计划 §"合规红线"）逐字要求「`imageKey` 是对象键、**不是图像内容**，
+    但仍 **MUST NOT 进日志正文**」（`er.md` §6.1 同款：「日志与响应 MUST NOT 回显」）。
+    而 `service/task/query.py` 的 `snapshot_of` 是**唯一**决定"哪些列能流向响应"的地方
+    （它的 docstring 自称「输出白名单的唯一落点」）。所以这一列一旦被顺手加进快照，
+    `imageKey` 就会出现在 `GET /aicore/tasks/{taskId}` 的响应里——**契约里没有它**，
+    而且它正是"不该外发"的那类值。
+
+    ## 三层断言（缺一层就会被某类实现蒙混过去）
+
+    1. **快照字段集合恰好是白名单**：`dataclasses.fields` 现取，多一个字段即红
+       （只断言"没有 input_json"的话，加个别名如 `payload` 也能过）；
+    2. **`input_json` 不在其中**：正面点名本次新增的那一列；
+    3. **`TaskResult`（api 侧契约模型）里也没有它**：快照白名单与契约形状两层都不放行；
+       契约的权威是 `openapi.yaml`，故顺带现读它的 `properties` 集合比对。
+    """
+    whitelist = tuple(field.name for field in dataclasses.fields(TaskSnapshot))
+    assert whitelist == (
+        "task_id",
+        "task_type",
+        "status",
+        "progress",
+        "error_code",
+        "created_at",
+        "finished_at",
+    ), f"快照字段集合变了（输出白名单 MUST 逐字可审）：{whitelist}"
+    assert "input_json" not in whitelist, (
+        "input_json 进了对外快照：它含 imageKey（对象键），er.md §6.1 v1.4 与全局约束都要求"
+        "「日志与响应 MUST NOT 回显」"
+    )
+
+    # 契约层（现读 openapi.yaml，不抄常量）：TaskResult 的 properties 里没有这一列。
+    openapi_properties = set(_openapi_task_result()["properties"])
+    assert "input_json" not in openapi_properties, (
+        f"openapi 的 TaskResult 里出现了 input_json：{sorted(openapi_properties)}"
+    )
+    assert "input_json" not in TaskResult.model_fields, (
+        f"api 侧的 TaskResult 模型里出现了 input_json：{sorted(TaskResult.model_fields)}"
+    )
+    # 反假绿：快照的字段名必须**真的**来自一行实体的列——不是一份凭空的清单。
+    row = AiTask(
+        task_id=new_id("task", at=JULY),
+        account_id=ACCOUNT_ID,
+        idem_key=None,
+        type="OCR",
+        status="PROCESSING",
+        progress=0,
+        created_at=JULY,
+        input_json={"imageKey": "cert/oss/2026/07/should-not-be-returned.jpg"},
+    )
+    snapshot = snapshot_of(row)
+    assert not hasattr(snapshot, "input_json"), (
+        "快照对象上能读到 input_json：白名单之外的列没有被挡住"
+    )
+    assert whitelist == tuple(field.name for field in dataclasses.fields(type(snapshot))), (
+        "从实体造出来的快照字段集合与白名单不一致"
+    )
+
+
+def test_snapshot_whitelist_guard_discriminates() -> None:
+    """**判别力自证**：把 `input_json` 加进快照，上面的白名单判据**必须变红**。
+
+    做法是**内存里造一个多了字段的快照类**（`dataclasses.make_dataclass`），
+    而不是改 `query.py` 的源码再还原——"改真实文件再还原"一旦被打断就把改动留在工作树里
+    （`tests/repository/test_schema_consistency.py` 的模块 docstring 已把这条列为禁止项）。
+
+    两半都要看：
+
+    1. 变异体上**真的**能读到 `input_json`（前提成立）；
+    2. 用**与上面逐字同一条判据**（字段集合 + 点名）去判它 ⇒ 必须抛，
+       且红在"字段集合变了"那一条上——否则"判据红了"可能只是因为别的原因。
+    """
+    mutant = dataclasses.make_dataclass(
+        "LeakyTaskSnapshot",
+        [(field.name, field.type) for field in dataclasses.fields(TaskSnapshot)]
+        + [("input_json", dict)],
+    )
+    whitelist = tuple(field.name for field in dataclasses.fields(TaskSnapshot))
+    mutant_whitelist = tuple(field.name for field in dataclasses.fields(mutant))
+
+    assert "input_json" in mutant_whitelist, "变异没有生效：本自证的前提不成立"
+    assert mutant_whitelist != whitelist
+    with pytest.raises(AssertionError, match="快照字段集合变了"):
+        assert mutant_whitelist == whitelist, (
+            f"快照字段集合变了（输出白名单 MUST 逐字可审）：{mutant_whitelist}"
+        )
+
+
 def test_response_fields_match_openapi_required_list(
     api_client: TestClient, clock: _Clock
 ) -> None:
     """第 24 条：出参字段集合**从 `openapi.yaml` 现读**比对（不抄常量）。

     三向比对：① 响应体覆盖 openapi 的 `required`；② 响应体没有契约外字段；
     ③ **模型自身**的必填集合恰好等于 openapi 的 `required`（多一个必填也会与契约不符，
     而只比响应体抓不到这件事——响应体里反正都会带上）。
     """
     schema = _openapi_task_result()
diff --git a/services/aicore/tests/integration/test_submit_mysql.py b/services/aicore/tests/integration/test_submit_mysql.py
index 719913e..af890f6 100644
--- a/services/aicore/tests/integration/test_submit_mysql.py
+++ b/services/aicore/tests/integration/test_submit_mysql.py
@@ -234,20 +234,67 @@ def test_real_uk_idem_rejects_the_second_row_and_the_repo_reads_the_first(
             session,
             shard=ShardKey(account_id=ACCOUNT_ID, created_at=DRILL_NOW),
             account_id=ACCOUNT_ID,
             idem_key=idem_key,
         )
     assert found is not None, "冲突之后按 (account_id, idem_key) 竟然读不回第一行"
     assert found.task_id == first_task_id
     assert len(_rows_for_key(mysql_tables, idem_key)) == 1, "真库里应恰好一行"


+# ---------------------------------------------------------------------------
+# ①2 入参载荷真的落进真库的 `input_json`（Task 1 / Q1-A 的真库判据）
+# ---------------------------------------------------------------------------
+def test_submitted_payload_is_persisted_in_real_mysql(
+    mysql_api_client: TestClient, mysql_tables: EngineFactory
+) -> None:
+    """**真库**判据：`input_json` 这一列在真 MySQL 上**能写、能按 camelCase 键读回**。
+
+    ## 它补的是默认段（sqlite 沙盒）补不了的那一段
+
+    沙盒的表是 `models.py` 的复制品，它证明的是"ORM 映射与写入路径对不对"；
+    而**列真的存在、类型真的是 JSON、MySQL 收下了这个头**这三件事只有真库验得了：
+
+    - 生产上 `ai_task_YYYYMM` 是**已存在**的月表，缺列时靠 Task 1 的迁移补
+      （`tests/repository/test_migration.py` 验加列）；本用例验的是**加完之后写入路径真的通**；
+    - 一旦有人只改 `models.py` 而忘了 DDL/迁移，真库这一列不存在时这里会以
+      `Unknown column 'input_json'`（1054）失败——沙盒**永远不会**报这个错。
+
+    键名（`imageKey`/`docType`）逐字断言的理由与 `tests/api/test_ocr_submit.py` 同：
+    写进库的键名就是处理器读的键名，漂移的表现是处理器静默拿到 `None`。
+    """
+    scene = "CERT_RENEWAL"
+    response = mysql_api_client.post(
+        "/aicore/ocr",
+        json={"imageKey": IMAGE_KEY, "docType": DOC_TYPE, "scene": scene},
+        headers={ACCOUNT_ID_HEADER: ACCOUNT_ID},
+    )
+    assert response.status_code == 202, f"受理失败：{response.text[:200]}"
+    task_id = response.json()["data"]["taskId"]
+
+    table = physical_table("ai_task", DRILL_MONTH)
+    with mysql_tables.primary_read_session() as session:
+        row = (
+            session.execute(table.select().where(table.c.task_id == task_id))
+            .mappings()
+            .one()
+        )
+
+    assert row["input_json"] == {"imageKey": IMAGE_KEY, "docType": DOC_TYPE, "scene": scene}, (
+        f"真库里的载荷与请求不一致：{row['input_json']!r}"
+    )
+    assert set(row["input_json"]) == {"imageKey", "docType", "scene"}, (
+        f"载荷只允许契约那三个键（MUST NOT 含图像内容/别的内部字段）："
+        f"{sorted(row['input_json'])}"
+    )
+
+
 # ---------------------------------------------------------------------------
 # ② 真并发：两条独立连接同时提交同键
 # ---------------------------------------------------------------------------
 def test_concurrent_submits_from_two_connections_yield_one_task(
     mysql_api_client: TestClient, mysql_tables: EngineFactory
 ) -> None:
     """**②**：两条**独立连接**同时提交同一键 ⇒ **两个 202 + 同一个 `taskId` + 一行**。

     判据与工单逐字一致：**两个响应都必须成功**（MUST NOT 让其中一个报 5000）、
     **`taskId` 相同**、**库里只有一行**（`spec.md:25`「不重复产生任务与调用费用」）。
diff --git a/services/aicore/tests/repository/test_migration.py b/services/aicore/tests/repository/test_migration.py
index 7e828f1..e867c4e 100644
--- a/services/aicore/tests/repository/test_migration.py
+++ b/services/aicore/tests/repository/test_migration.py
@@ -43,50 +43,72 @@ import configparser
 import os
 import shutil
 import subprocess
 import sys
 import uuid
 from collections.abc import Iterator
 from pathlib import Path
 from typing import Final

 import pytest
-from sqlalchemy import create_engine, inspect
+from sqlalchemy import create_engine, inspect, text
 from sqlalchemy.engine import URL, Connection, Engine

 from aicore.repository.schema import SERVICE_ROOT, diff, from_information_schema
-from aicore.repository.sharding import FIXED_TABLES, SHARDED_TABLE_ORDER, SHARDED_TABLES
+from aicore.repository.sharding import (
+    FIXED_TABLES,
+    SHARDED_TABLE_ORDER,
+    SHARDED_TABLES,
+    ensure_month_tables,
+    physical_table_name,
+)

 #: 迁移目录与配置文件（路径只有这两处定义，其余用例都从这里取）。
 MIGRATION_DIR: Final[Path] = SERVICE_ROOT / "deploy" / "sql" / "migration"
 VERSIONS_DIR: Final[Path] = MIGRATION_DIR / "versions"
 ENV_PY: Final[Path] = MIGRATION_DIR / "env.py"
 README: Final[Path] = MIGRATION_DIR / "README"
 ALEMBIC_INI: Final[Path] = SERVICE_ROOT / "alembic.ini"

 #: 基线迁移**逐字**必须建出的 6 张非分片表（工单要求逐字列出，不靠"看起来像"）。
 EXPECTED_BASELINE_TABLES: Final[tuple[str, ...]] = (
     "vision_review",
     "vision_marker",
     "review_verdict",
     "kitchen_anomaly",
     "risk_predict_result",
     "vision_qa_log",
 )

+#: 基线 revision id（Task 3.5 生成）。**它一旦改名，生产库 `alembic_version` 里的记录
+#: 就再也对不上**，故这里显式钉住，而不是靠"目录里只有一个文件"这种间接证据。
+BASELINE_REVISION: Final[str] = "2523574bd75d"
+
+#: Task 1 的新迁移（`ai_task.input_json` 幂等加列）。按文件名认，避免"取目录里第 N 个文件"。
+ADD_INPUT_JSON_MIGRATION: Final[Path] = VERSIONS_DIR / "6f1c9a4d2b70_add_ai_task_input_json.py"
+
+#: 该迁移要补的列名与类型（逐字对齐 `er.md` §6.1 v1.4 与 DDL 模板）。
+INPUT_JSON_COLUMN: Final[str] = "input_json"
+INPUT_JSON_TYPE: Final[str] = "json"
+
 #: 本用例的演练库（MUST 是 `aicore_test`；产品库 `aicore` 全程不碰）。
 DRILL_DATABASE: Final[str] = "aicore_test"

 #: 分片演练月：**年份与 `test_apply_ddl_mysql.py` 的 2099 错开**，避免两个文件
 #: 在同一进程里共用同一个月份、互相把对方的分片表删掉；月份按进程号取（1~12）。
 DRILL_MONTH: Final[str] = f"2098{os.getpid() % 12 + 1:02d}"

+#: Task 1 的迁移用例（给**已有**月表补 `input_json`）专用的演练月：**刻意用 2097 年**，
+#: 与 `DRILL_MONTH`（2098）和 `test_apply_ddl_mysql.py` 的 2099 都不重叠——
+#: 那条用例会 `ALTER TABLE ... DROP COLUMN` 再交给迁移补回来，绝不能打在共享月份上。
+MIGRATION_MONTH: Final[str] = "209701"
+
 #: 降级守卫用例的目标库名：**故意用不存在的库**，这样即使守卫失效，
 #: 最坏结果也只是"连不上库"而不是"把产品库的表删了"。
 GUARD_PROBE_DATABASE: Final[str] = "aicore_t35_guard_probe"

 #: 删表顺序：先删引用方（子表）再删被引用方，否则 MySQL 3730 拒绝。
 #: 与 `test_apply_ddl_mysql.py` 的清理注释同源（那里是实测踩出来的）。
 DROP_ORDER: Final[tuple[str, ...]] = (
     "vision_marker",
     "review_verdict",
     "kitchen_anomaly",
@@ -139,31 +161,77 @@ def test_alembic_ini_is_ascii_only() -> None:
     `UnicodeDecodeError`，**任何 alembic 命令都跑不起来**——`PYTHONUTF8=1` 也救不了，
     因为 `"locale"` 明确要的是 locale 编码。故这里把"纯 ASCII"钉成不变量：
     中文说明放在 `deploy/sql/migration/README` 与 `env.py`（它们由 Python/Mako 读，UTF-8）。
     """
     data = ALEMBIC_INI.read_bytes()
     bad = [(i, b) for i, b in enumerate(data) if b > 0x7F]
     assert not bad, f"alembic.ini 含非 ASCII 字节（Alembic 会用 locale 编码读它）：{bad[:5]}"
     assert not data.startswith(b"\xef\xbb\xbf"), "alembic.ini MUST NOT 带 BOM"


-def test_versions_dir_has_exactly_one_baseline_revision() -> None:
-    """`versions/` 下**恰好 1 条**迁移，且它是根版本（`down_revision is None`）。"""
+def test_versions_dir_is_a_linear_chain_with_exactly_one_root() -> None:
+    """`versions/` 里的 revision 必须是一条**线性链**，且恰好一个根版本。
+
+    ## 本用例在 Task 1 改了口径（改前是 `..._exactly_one_baseline_revision`）
+
+    改前它断言 `len(files) == 1`——那条断言把"恰好一条基线迁移"钉成了不变量，
+    而**任何**后续迁移都会让它变红。Task 1 增 `ai_task.input_json` 需要一条新迁移
+    （已有月表要幂等加列），于是旧断言必须换成**它真正想守的东西**：
+
+    - 结构真正想守的是「revision 串成一条链、没有孤儿/分叉/环」——`down_revision`
+      写错（拼错的 id、指向不存在的版本、两个版本指向同一个父亲）会让
+      `alembic upgrade head` 要么报错、要么**静默少跑一个版本**；
+    - "基线还在"这件事由**显式常量** `BASELINE_REVISION` 与 `baseline` 文件名钉住，
+      不靠"目录里只有一个文件"这种随时会过期的间接证据。
+
+    **判别力没降级**：旧断言能抓的（少文件、多文件）在这里分别由
+    「根版本必须存在且唯一」与「每个 revision 都必须被链走到」抓住；
+    旧断言抓不到的（两个版本互为前提的环路、`down_revision` 指向不存在的 id）现在也抓得住。
+    """
     files = sorted(VERSIONS_DIR.glob("*.py"))
-    assert len(files) == 1, f"versions/ 下应恰好 1 条基线迁移，实际 {[f.name for f in files]}"
-    baseline = files[0]
-    assert "baseline" in baseline.name, baseline.name
-    tree = ast.parse(baseline.read_text(encoding="utf-8"))
-    revision = _module_constant(tree, "revision")
-    down_revision = _module_constant(tree, "down_revision")
-    assert isinstance(revision, str) and revision, f"revision 必须是非空字符串：{revision!r}"
-    assert down_revision is None, f"基线必须是根版本（down_revision 为 None）：{down_revision!r}"
+    assert len(files) >= 1, "versions/ 下至少要有一条迁移"
+    revisions = [_revision_id(path) for path in files]
+    assert len(revisions) == len(set(revisions)), f"revision id 有重复：{revisions}"
+
+    chain = _revision_chain(files)
+    revision = _revision_id(_baseline_path())
+    assert revision == BASELINE_REVISION, (
+        f"基线 revision 应为 {BASELINE_REVISION}，实际 {revision}——"
+        f"它一旦改名，生产库 alembic_version 里的记录就再也对不上"
+    )
+    roots = [name for name, previous in chain.items() if previous is None]
+    assert roots == [BASELINE_REVISION], (
+        f"根版本应恰好是基线 {BASELINE_REVISION}，实际 {roots}"
+    )
+    assert len(chain) == len(files), f"版本文件与 revision 数量不符：{sorted(chain)}"
+
+
+def test_every_revision_is_reachable_from_the_root() -> None:
+    """链的完整性：从根出发能走到**每一个** revision（否则某个版本永远不会被执行）。"""
+    chain = _revision_chain(sorted(VERSIONS_DIR.glob("*.py")))
+    children: dict[str | None, list[str]] = {}
+    for name, previous in chain.items():
+        children.setdefault(previous, []).append(name)
+    assert all(len(branch) == 1 for branch in children.values()), (
+        f"链出现了分叉（同一个父亲有多个孩子）：{children}"
+    )
+
+    reached: list[str] = []
+    current: str | None = BASELINE_REVISION
+    while current is not None:
+        assert current not in reached, f"链里出现环：{[*reached, current]}"
+        reached.append(current)
+        next_nodes = children.get(current, [])
+        current = next_nodes[0] if next_nodes else None
+    assert sorted(reached) == sorted(chain), (
+        f"从根走不到的版本（永远不会被执行）：{sorted(set(chain) - set(reached))}"
+    )


 def test_env_py_takes_target_metadata_from_base() -> None:
     """`env.py` 的 `target_metadata` 取自 `repository.models.Base`，并开了类型比对。"""
     tree = ast.parse(ENV_PY.read_text(encoding="utf-8"))
     metadata_assign = _module_assign(tree, "target_metadata")
     assert isinstance(metadata_assign, ast.Attribute), "target_metadata 应直接取某个属性"
     assert metadata_assign.attr == "metadata", metadata_assign.attr
     assert isinstance(metadata_assign.value, ast.Name), "target_metadata 的宿主应是 Base"
     assert metadata_assign.value.id == "Base", metadata_assign.value.id
@@ -252,20 +320,98 @@ def test_baseline_creates_exactly_the_six_fixed_tables() -> None:
     created = _op_string_arguments(_baseline_function("upgrade"), "create_table")
     assert created == set(EXPECTED_BASELINE_TABLES), f"实际 {sorted(created)}"
     assert created == set(FIXED_TABLES), (
         f"基线表集合应与 sharding.FIXED_TABLES 一致：基线 {sorted(created)}，"
         f"清单 {sorted(FIXED_TABLES)}"
     )
     assert not created & set(SHARDED_TABLES), f"基线里 MUST NOT 有分片表：{sorted(created)}"
     assert all("_2" not in name for name in created), "基线里 MUST NOT 出现带月份的物理表名"


+def test_add_input_json_migration_is_idempotent_by_design() -> None:
+    """Task 1 的新迁移：**先查 `information_schema` 再 `ADD COLUMN`**，且不含破坏性 DDL。
+
+    ## 它守的是什么
+
+    这一列要加在**已经存在**的 `ai_task_YYYYMM` 上（月表不进迁移，物理名依赖月份），
+    而 MySQL 的 `ADD COLUMN` **没有** `IF NOT EXISTS`。所以"幂等"这件事**只能靠先查后加**：
+
+    - 少了 `information_schema` 那次查询 ⇒ 第二次 `upgrade head` 会以
+      `ERROR 1060 Duplicate column name` 失败（`alembic upgrade head` 可以安全复跑
+      是本项目的既有口径，由 `test_upgrade_on_empty_namespace_then_second_upgrade_is_noop` 钉住）；
+    - `upgrade()` 里出现 `drop_*` ⇒ 违反 `er.md` §5.6 的 expand-migrate-contract
+      （演进禁破坏性 DDL）。
+
+    ## 为什么用 AST 而不是子串
+
+    子串能被注释骗过（本文件自己的 docstring 里就写着 `ADD COLUMN` 与
+    `ERROR 1060 Duplicate column name`）。AST 只认**真正的调用与名字**。
+    同时断言"确实有 `op.add_column`"（正向要求）：只断言"不含 drop"的话，
+    一个 `pass` 的迁移也能过。
+    """
+    assert ADD_INPUT_JSON_MIGRATION.is_file(), f"缺少 {ADD_INPUT_JSON_MIGRATION.name}"
+    tree = ast.parse(ADD_INPUT_JSON_MIGRATION.read_text(encoding="utf-8"))
+    upgrade = _function(tree, "upgrade")
+    _function(tree, "downgrade")  # 正向：缺函数 MUST 失败（不能只有纸面能力）
+
+    calls = _op_attributes(upgrade)
+    destructive = sorted(name for name in calls if name.startswith("drop"))
+    assert not destructive, f"upgrade() 里出现了破坏性操作（er.md §5.6）：{destructive}"
+    assert "add_column" in calls, f"upgrade() 里没有 op.add_column：{sorted(set(calls))}"
+
+    # 查 `information_schema.columns` 这件事必须真的发生（SQL 字面量里要有它），
+    # 且 `upgrade()` **真的调用了**那个查它的助手——两半缺一不可：
+    # 只查"文件里有这句 SQL"的话，一个定义了却从不调用的助手也能让断言变绿。
+    module_texts = [
+        node.value
+        for node in ast.walk(tree)
+        if isinstance(node, ast.Constant) and isinstance(node.value, str)
+    ]
+    assert any("information_schema.columns" in sql for sql in module_texts), (
+        f"迁移里没有查 information_schema.columns 的语句（幂等就无从谈起）：{module_texts}"
+    )
+    called = {
+        node.func.id
+        for node in ast.walk(upgrade)
+        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
+    }
+    assert {"_user_tables", "_has_input_json"} <= called, (
+        f"upgrade() 没有调用「先查后加」的两个助手，幂等的判据不在执行路径上：{sorted(called)}"
+    )
+
+    # 列名与类型逐字对齐 er.md §6.1 v1.4（模型侧由 test_models / 三源比对守住，
+    # 这里守的是"迁移加的正是那一列、且类型是 json"，而不是顺手加了别的东西）。
+    #
+    # **为什么看 `sa.Column(...)` 而不是 `op.add_column(...)` 的第一个实参**：
+    # 表名是**运行期**从 information_schema 查出来的变量，不是字符串字面量，
+    # AST 里根本取不到字面量（那样这条断言会恒为空集）。列名则走
+    # `_module_string_constant` 把 `INPUT_JSON_COLUMN` 这类**模块级名字**解回它的值——
+    # 常量被改名不是重点，"它等于什么"才是。
+    added: set[str] = set()
+    for node in ast.walk(upgrade):
+        if not isinstance(node, ast.Call) or not isinstance(node.func, ast.Attribute):
+            continue
+        if node.func.attr != "Column" or not node.args:
+            continue
+        first = node.args[0]
+        if isinstance(first, ast.Constant) and isinstance(first.value, str):
+            added.add(first.value)
+        elif isinstance(first, ast.Name):
+            resolved = _module_string_constant(tree, first.id)
+            if resolved is not None:
+                added.add(resolved)
+    assert added == {INPUT_JSON_COLUMN}, f"迁移构造的列名异常：{sorted(added)}"
+    assert "sa.JSON()" in ADD_INPUT_JSON_MIGRATION.read_text(encoding="utf-8"), (
+        f"迁移没有构造 JSON 类型的列（er.md §6.1 v1.4 定的是 {INPUT_JSON_TYPE}）"
+    )
+
+
 def test_migration_readme_documents_shard_and_new_migration() -> None:
     """README 必须讲清"分片表由运行时创建"与"新增迁移的正确姿势"。

     **这是弱断言**（子串匹配），只能证明"话写了"，证明不了"话对"；
     真正的强制在 `test_env_py_excludes_shard_tables_and_exposes_shard_hook` 与集成用例里。
     """
     assert README.is_file(), f"缺少 {README}"
     text = README.read_text(encoding="utf-8")
     assert "分片表由运行时创建" in text
     assert "新增迁移的正确姿势" in text
@@ -415,25 +561,129 @@ def test_autogenerate_converges_on_upgraded_db(probe_tmp: Path) -> None:

     generated = sorted((copied / "versions").glob("*_probe.py"))
     assert len(generated) == 1, f"探针迁移应恰好生成 1 个：{generated}"
     probe_tree = ast.parse(generated[0].read_text(encoding="utf-8"))
     probe_upgrade = _function(probe_tree, "upgrade")
     calls = _op_attributes(probe_upgrade)
     assert not calls, (
         "库与模型已经一致，探针迁移里 MUST NOT 有任何 op.* 调用，实际："
         f"{sorted(set(calls))}\n生成物：{generated[0]}"
     )
-    # 真实交付目录不受影响：仍然恰好 1 条基线迁移。
-    assert len(sorted(VERSIONS_DIR.glob("*.py"))) == 1, "临时产物泄漏进了 versions/"
+    # 真实交付目录不受影响：可执行迁移恰好是"基线 + Task 1 的加列迁移"两条。
+    delivery = sorted(path.name for path in VERSIONS_DIR.glob("*.py"))
+    assert delivery == sorted([_baseline_path().name, ADD_INPUT_JSON_MIGRATION.name]), (
+        f"临时产物泄漏进了 versions/（或交付清单少了迁移）：{delivery}"
+    )
     engine.dispose()


+@pytest.mark.integration
+def test_input_json_migration_adds_the_column_to_an_existing_month_table() -> None:
+    """Task 1 的迁移在**真库**上给已有月表补列，且**重复跑是 no-op**。
+
+    ## 为什么必须单独造一张老月表（不能用 `DRILL_MONTH`）
+
+    `upgrade head` 之前的 `-x shard_month=` 钩子建出的月表**已经带** `input_json`
+    （模板被本任务改过），故那条路径验不了"给老表补列"。本用例因此显式走三步：
+
+    1. 用 **baseline 的路径**（`sharding.ensure_month_tables` 渲染的是**当前**模板，
+       所以这里手动删列）把表造成"老形态"：建表 + **删掉 `input_json`**；
+    2. `alembic upgrade head`（`alembic_version` 先回到基线，模拟"库里是旧版本"）；
+    3. 断言列**真的被补上**，且类型是 `json`、允许为 NULL。
+
+    删列只发生在**本用例自建的月表**上（`MIGRATION_MONTH`，与 `DRILL_MONTH`、
+    `test_apply_ddl_mysql.py` 的 2099 都不重叠），收尾无论成败都删表，
+    **MUST NOT** 碰 `aicore_test` 里别人的月表、更不碰 `aicore` 产品库。
+
+    ## 重复跑是 no-op（幂等的真判据）
+
+    第二次 `upgrade head` 必须是**退出码 0**：`ADD COLUMN` 没有 `IF NOT EXISTS`，
+    没先查 `information_schema` 的实现会在第二次撞 `ERROR 1060 Duplicate column name`。
+    故"再跑一次仍然成功、且列定义没被改坏"就是幂等成立的正面证据——
+    这条判据的可观测形式是**退出码 + 列形状**，而不是"实现里写了 if"。
+    """
+    engine = _drill_engine()
+    month_table = physical_table_name("ai_task", MIGRATION_MONTH)
+    try:
+        # 前置：清干净（上一次跑挂了可能留下）并按**当前模板**建表，再删列造成"老形态"。
+        _drop_shard_tables(engine, MIGRATION_MONTH)
+        with engine.begin() as conn:
+            ensure_month_tables(conn, MIGRATION_MONTH)
+            # 造出"老形态"：当前模板已含该列，故显式删掉它。
+            conn.exec_driver_sql(f"ALTER TABLE `{month_table}` DROP COLUMN `{INPUT_JSON_COLUMN}`")
+        assert not _has_input_json_column(engine, month_table), (
+            "前置不成立：老月表上仍然有该列（那下面的绿就是假的）"
+        )
+
+        # 把 alembic_version 钉回基线，模拟"库里是旧版本、待升级"。
+        with engine.begin() as conn:
+            conn.exec_driver_sql("DELETE FROM `alembic_version`")
+            conn.exec_driver_sql(
+                f"INSERT INTO `alembic_version` (version_num) VALUES ('{BASELINE_REVISION}')"
+            )
+
+        first = _run_alembic("upgrade", "head")
+        assert first.returncode == 0, _failure("升级到 head 失败", first)
+        assert _has_input_json_column(engine, month_table), (
+            f"迁移跑完了，但 `{month_table}.{INPUT_JSON_COLUMN}` 仍然不存在"
+            f"（本迁移的目标就是给**已有的**月表补这一列）：\n{first.stdout}"
+        )
+
+        # 列的形状逐项对齐 er.md §6.1 v1.4：json + 允许 NULL。
+        with engine.connect() as conn:
+            shape = conn.execute(
+                text(
+                    "SELECT data_type, is_nullable FROM information_schema.columns "
+                    "WHERE table_schema = DATABASE() AND table_name = :table "
+                    "AND column_name = :column"
+                ),
+                {"table": month_table, "column": INPUT_JSON_COLUMN},
+            ).one()
+        assert shape[0].lower() == INPUT_JSON_TYPE, f"列类型应为 json，实际 {shape[0]!r}"
+        assert shape[1] == "YES", f"列应允许 NULL（er.md §6.1：空=YES），实际 {shape[1]!r}"
+
+        # 幂等：把版本**钉回基线**，于是 Alembic 会**真的再执行一遍**本迁移
+        # （不钉回去的话 `${head}` 已经等于 head，Alembic 什么都不跑，这条断言就空了）。
+        # 列已在表上：没先查 information_schema 的实现会在这一跑撞 ERROR 1060 而退出码非 0。
+        with engine.begin() as conn:
+            conn.exec_driver_sql(
+                f"UPDATE `alembic_version` SET version_num = '{BASELINE_REVISION}'"
+            )
+        second = _run_alembic("upgrade", "head")
+        assert second.returncode == 0, _failure("重跑本迁移失败（幂等不成立）", second)
+        assert _has_input_json_column(engine, month_table)
+    finally:
+        _drop_shard_tables(engine, MIGRATION_MONTH)
+        engine.dispose()
+
+
+def _has_input_json_column(engine: Engine, table: str) -> bool:
+    """`information_schema.columns` 里这张表有没有 `input_json`（唯一事实源）。
+
+    表可能**不存在**（还没建）：那种情况下 `information_schema.columns` 查出来就是 0 行，
+    且两个数据库方言都不会报错——故这里不需要额外"先查表在不在"。
+    """
+    try:
+        with engine.connect() as conn:
+            count = conn.execute(
+                text(
+                    "SELECT COUNT(*) FROM information_schema.columns "
+                    "WHERE table_schema = DATABASE() AND table_name = :table "
+                    "AND column_name = :column"
+                ),
+                {"table": table, "column": INPUT_JSON_COLUMN},
+            ).scalar_one()
+    except Exception:  # pragma: no cover - 只在库不可达时走到
+        return False
+    return bool(count)
+
+
 @pytest.mark.integration
 def test_shard_month_hook_creates_physical_tables() -> None:
     """迁移钩子：`-x shard_month=YYYYMM` 让 `upgrade head` 之后当月分片表也就绪。

     分片表**不在迁移里**（物理名依赖月份），但"升级完当月表就该在"这个能力由
     `env.py` 的 `create_shard_tables_for` 承接，本用例从 CLI 侧正面钉住它。
     """
     engine = _drill_engine()
     _empty_namespace(engine)
     result = _run_alembic("-x", f"shard_month={DRILL_MONTH}", "upgrade", "head")
@@ -608,23 +858,62 @@ def _copytree(src: Path, dest: Path) -> None:
     """复制迁移目录（跳过 `__pycache__`：编译缓存不是迁移脚本）。"""
     shutil.copytree(src, dest, ignore=shutil.ignore_patterns("__pycache__"))


 # ---------------------------------------------------------------------------
 # AST 工具
 # ---------------------------------------------------------------------------


 def _baseline_tree() -> ast.Module:
-    files = sorted(VERSIONS_DIR.glob("*.py"))
-    assert len(files) == 1, f"versions/ 下应恰好 1 条基线迁移，实际 {[f.name for f in files]}"
-    return ast.parse(files[0].read_text(encoding="utf-8"))
+    return ast.parse(_baseline_path().read_text(encoding="utf-8"))
+
+
+def _baseline_path() -> Path:
+    """基线迁移文件（按文件名认，不靠"目录里只有一个文件"）。"""
+    matches = sorted(VERSIONS_DIR.glob("*_baseline_*.py"))
+    assert len(matches) == 1, f"应恰好有一个基线迁移文件，实际 {[p.name for p in matches]}"
+    return matches[0]
+
+
+def _revision_id(path: Path) -> str:
+    """某迁移文件里 `revision` 的取值（非空字符串）。"""
+    value = _module_constant(ast.parse(path.read_text(encoding="utf-8")), "revision")
+    assert isinstance(value, str) and value, f"{path.name} 的 revision 必须是非空字符串"
+    return value
+
+
+def _revision_chain(files: list[Path]) -> dict[str, str | None]:
+    """`{revision: down_revision}`（全部版本文件；`down_revision` 允许 `None`）。
+
+    **自检**（防"解析塌了导致链看起来是空的"）：解出的条目数必须等于文件数，
+    且每个 `down_revision`（非 `None` 时）都必须指向本目录里真实存在的某个 revision。
+    没有后一条的话，一个拼错的 `down_revision` 会让 Alembic 在 upgrade 时报
+    "Can't locate revision"——而那要到连库跑迁移时才暴露。
+    """
+    chain: dict[str, str | None] = {}
+    for path in files:
+        tree = ast.parse(path.read_text(encoding="utf-8"))
+        name = _module_constant(tree, "revision")
+        assert isinstance(name, str) and name, f"{path.name} 的 revision 必须是非空字符串"
+        assert name not in chain, f"{path.name} 与别的文件用了同一个 revision id：{name}"
+        previous = _module_constant(tree, "down_revision")
+        assert previous is None or isinstance(previous, str), (
+            f"{path.name} 的 down_revision 只能是字符串或 None，实际 {previous!r}"
+        )
+        chain[name] = previous
+    for name, previous in chain.items():
+        assert previous is None or previous in chain, (
+            f"{name} 的 down_revision 指向不存在的版本 {previous!r}："
+            f"alembic upgrade 会以 Can't locate revision 失败"
+        )
+    return chain


 def _function(tree: ast.Module, name: str) -> ast.FunctionDef:
     for node in tree.body:
         if isinstance(node, ast.FunctionDef) and node.name == name:
             return node
     raise AssertionError(f"没找到函数 {name}()：正向要求（缺函数 MUST 失败）")


 def _baseline_function(name: str) -> ast.FunctionDef:
@@ -652,20 +941,34 @@ def _module_assign(tree: ast.Module, name: str) -> ast.expr:


 def _literal(node: ast.expr) -> object:
     if isinstance(node, ast.Constant):
         return node.value
     if isinstance(node, ast.List):
         return [_literal(element) for element in node.elts]
     return None


+def _module_string_constant(tree: ast.Module, name: str) -> str | None:
+    """模块级 `NAME: str = "..."` 的取值；不是字符串常量就返回 `None`。
+
+    存在的理由：迁移里 `sa.Column(INPUT_JSON_COLUMN, ...)` 的第一个实参是**名字**而不是
+    字面量，AST 里只能取到 `ast.Name`。断言"列名等于 `input_json`"就得把这个名字解回它的值
+    ——否则那条断言只能退化成"文件里出现过 input_json 这个字符串"（注释也能骗过它）。
+    """
+    try:
+        value = _module_constant(tree, name)
+    except AssertionError:
+        return None
+    return value if isinstance(value, str) else None
+
+
 def _op_attributes(node: ast.AST) -> list[str]:
     """收集子树里全部 `op.<name>(...)` 调用的 `<name>`。"""
     return [
         child.func.attr
         for child in ast.walk(node)
         if isinstance(child, ast.Call)
         and isinstance(child.func, ast.Attribute)
         and isinstance(child.func.value, ast.Name)
         and child.func.value.id == "op"
     ]
diff --git a/services/aicore/tests/unit/test_models.py b/services/aicore/tests/unit/test_models.py
index d618561..5316d21 100644
--- a/services/aicore/tests/unit/test_models.py
+++ b/services/aicore/tests/unit/test_models.py
@@ -69,20 +69,21 @@ EXPECTED_PRIMARY_KEY: dict[type[Base], str] = {

 # ---------------------------------------------------------------------------
 # 逐列清单（列名与顺序照 DDL 正文写死：多一列、少一列、换序都会红）
 # ---------------------------------------------------------------------------
 EXPECTED_COLUMNS: dict[type[Base], tuple[str, ...]] = {
     # 10_ai_task.template.sql
     AiTask: (
         "task_id",
         "account_id",
         "idem_key",
+        "input_json",
         "type",
         "status",
         "progress",
         "error_code",
         "model_meta",
         "is_eval_sample",
         "created_at",
         "finished_at",
     ),
     # 11_ocr_result.template.sql
@@ -181,20 +182,21 @@ EXPECTED_COLUMNS: dict[type[Base], tuple[str, ...]] = {
 }

 # ---------------------------------------------------------------------------
 # 逐列可空性（照 DDL 的 NOT NULL / NULL 写死；这是本文件的核心价值）
 # ---------------------------------------------------------------------------
 EXPECTED_NULLABLE: dict[type[Base], dict[str, bool]] = {
     AiTask: {
         "task_id": False,
         "account_id": False,
         "idem_key": True,
+        "input_json": True,
         "type": False,
         "status": False,
         "progress": False,
         "error_code": True,
         "model_meta": True,
         "is_eval_sample": False,
         "created_at": False,
         "finished_at": True,
     },
     OcrResult: {
# Review package 580e340..f732fea

## Commits


## Stat


## Diff (U10)

```diff

```
