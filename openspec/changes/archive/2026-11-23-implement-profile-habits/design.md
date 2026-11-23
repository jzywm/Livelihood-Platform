# Design

## Context

动机见 proposal.md「Why」。影响实现方式的事实：

- `services/profile/docs/er.md` v1.1 已定 4 张长期记忆表：`behavior_event`、`behavior_daily_agg`（均按月分表，分片键 `account_id + event_type`）、`profile_habit`、`profile_habit_factor`（不分片，`hab_` / `fac_` 业务号由 AICORE 产出）。
- `services/aicore/src/aicore/api/habit.py` 与 `service/habit/{engine,decay,evidence}.py` 目前只有 90~102 字节的占位 docstring；`POST /aicore/habit/summarize` 只存在于 `services/aicore/docs/openapi.yaml` 的 `x-external-interfaces`。
- AICORE 契约的出参已含 `habitId` / `factorId`（`hab_` / `fac_` 前缀）、`weight`、`confidence`、`sampleCount`、`evidence`，因素码为 `PRICE` / `CREDIT` / `TRACE` / `REVIEW` / `DELIVERY` / `BRAND` / `PROMO` / `SPEC` / `FRESHNESS` / `CERT`。
- ASSIST 的 `service/ranking.py` 的 `FACTOR_TO_DIMENSION` 只认 `TIMELINESS` / `DISCOUNT` / `QUALIFICATION`，与上述三码同义但不同名；未识别码只进理由、不计分。
- `_common` 已有 `MonthlyShardingInterceptor` 与 `ShardingKey`，分表路由不需要新写机制。
- P1 已落 `profile`、`profile_auth`、`profile_audit` 与内部读契约；本变更在其上扩展。

## Goals / Non-Goals

**Goals:**

- 4 张长期记忆表落地，行为事件可写入、可日聚合。
- AICORE `habit/summarize` 由占位变为可用的纯函数实现，PROFILE 负责落库与重算。
- 习惯与因素四权（查看 / 清除）可用，随画像关闭 / 删除联动。
- 因素码全链路一套，`P-04` 关闭。

**Non-Goals:**

- 真实前端埋点与真实 MQ 生产方（本期用内部事件入口 + 演示种子）。
- 习惯算法升级为自建小模型（纯统计起步）。
- 行为数据入 ES / 冷归档（`er.md` 的归档方案本期只保留表结构）。
- 购买样本接入（`sampleSource=PURCHASE` 属 M2）。

## Decisions

### D1 表与分表沿用 `_common` 既有机制

- `behavior_event` / `behavior_daily_agg` 按月分表，路由键 `created_at` / `stat_date`，分片键 `account_id + event_type`。
- `profile_habit` / `profile_habit_factor` 不分片，唯一键 `uk_account_habit(account_id, habit_type, topic_key)` / `uk_account_factor(account_id, factor_code)`。

理由：`er.md` §5 已定，`_common` 的分表拦截器可直接复用。备选：都不分表（行为表会迅速膨胀到亿级）；改用独立库（违反「PROFILE 全程留共享主库」）。

### D2 行为事件走服务端内部入口，不开前端上报

新增 `POST /profile/internal/events`（内部 Token，幂等键 `eventId`），写 `behavior_event` 并按 账户 × 日 × 类型 × 品类 幂等 upsert `behavior_daily_agg`。

理由：2026-09-10 已定「无前端上报接口」，行为日志经服务端采集；当前没有 MQ 生产方，内部入口让 PROD / TRADE / 演示种子都能先接上，未来换成 MQ 消费只是调用方变化。备选：前端 beacon（破既有决定，且需要新的反作弊与合规评估）；只等 MQ（现在没有生产方，链路永远空转）。

### D3 AICORE 只算不存，PROFILE 只存不算

- AICORE 侧实现纯函数：90 天滚动窗口、时间衰减 `0.5 ** (days_ago / 30)`、最小样本量 20、十类因素码映射，无 IO、无 DB。
- PROFILE 侧日批任务读 `behavior_daily_agg`，调 `POST /aicore/habit/summarize`，把结论 upsert 进 `profile_habit` / `profile_habit_factor`。

理由：SSOT v2.0 §4.16-C16 已定「PROFILE 唯一权威存储 + AICORE 无状态计算」；算法迭代不触发数据迁移。备选：在 PROFILE Java 内计算（违背 C16，且两套算法会分叉）；AICORE 落库（出现两份真相）。

### D4 业务号由 AICORE 生成，PROFILE 原样落库

`habitId` / `factorId` 使用 `hab_` / `fac_` + UUID，PROFILE 不重新发号；重算按唯一键覆盖原行，不追加历史。

理由：`er.md` §5.4 已定跨语言 ID 边界（Python 侧不参与雪花域）；覆盖写保证「当前结论」语义。备选：PROFILE 用雪花重新发号（破坏契约与跨语言边界）；保留历史版本（查询与四权都变复杂，无收益）。

### D5 因素码以画像契约为唯一码表

- 以 `services/profile/docs/openapi.yaml` 的十码为准（`DELIVERY` / `PROMO` / `CERT` 等）。
- ASSIST 的 `FACTOR_TO_DIMENSION` 补 3 条：`DELIVERY → trace`、`PROMO → price`、`CERT → trace`；保留旧码作为兼容别名不报错。

理由：PROFILE 与 AICORE 两处契约已一致，偏离的是消费侧；契约是接口唯一可手改源。备选：反向改 PROFILE / AICORE 枚举（要动两份契约与 AICORE 实现，收益为零）；只在 PROFILE 出口做映射（产生两套码，正是 `P-04` 要消除的）。

### D6 内部读投影：按来源分别返回，不重复叠加

`weights[]` 从 `profile_habit`（`source=HABIT`）与 `profile_habit_factor`（`source=HABIT_FACTOR`）投影，按 `weight` 降序、上限 20 条；ASSIST 按 `source` 去重。

理由：ASSIST 的 `ProfileWeight.source` 已认三个枚举；上限避免一次返回数百条拖慢排序。备选：在 PROFILE 侧直接合成系数（会把排序逻辑搬到画像域，违反「规则排序在 ASSIST」）。

### D7 重算任务：每日增量 + 每周全量，单实例执行

- 每日 02:00 增量、每周日全量；任务用 Redis `SETNX` 租约保证多副本只跑一个。
- 计算失败保留上一版结论，任务记失败指标，不阻塞画像读写。

理由：`er.md` §5.7 已定频次初值；租约避免多副本重复写。备选：只做每日全量（成本高）；只做增量（漂移无法纠正）。

### D8 习惯四权与联动

- `GET /profile/me/habits` 返回 `habits` / `factors` / `personalized` / `sampleSource` / `updatedAt`，并写 `VIEW` 审计。
- `DELETE /profile/me/habits` 置 `DELETED` + `cleanup_deadline`，写 `DELETE` 审计。
- 关闭个性化：停重算、置 `DISABLED`、返回上次结论且 `personalized=false`；删除画像：联动 `DELETED`，同 30 天期限；未成年人：返回空列表。

理由：`er.md` §3 / §7.6 / §7.7 已定状态机与联动口径。备选：物理删除（破坏审计与 30 天口径）。

### D9 测试与门禁

- AICORE：纯函数单测覆盖衰减、窗口、最小样本、十码映射；契约测试比对 `openapi` 字段。
- PROFILE：schema 测试解析 `V2` DDL；Service 用 Mapper 替身测幂等与联动；真实库用例与 CRED 同款默认跳过。
- ASSIST：补一条排序单测，断言十码都能映射或明确「只进理由」。

## Risks / Trade-offs

- [没有真实事件生产方，习惯长期为空] → 内部入口 + 演示种子脚本，页面与文档如实标注「演示数据」；登记 `P-xx` 跟踪 PROD / TRADE 接入。
- [按月分表在单测里难覆盖] → 路由键与表名后缀做纯函数单测，真实库用例手工启用。
- [AICORE 与 PROFILE 契约漂移] → 两侧都加契约解析测试，字段名逐项比对。
- [每日任务与周任务重叠] → 租约键按「账户 + 日期」维度，重叠时后到者跳过。
- [十码之外的历史码] → 消费侧保留兼容别名，不报错，只进理由。

## Migration Plan

- Flyway `V2__profile_habit_schema.sql` 建 4 表；无历史数据，不需要回灌。
- 上线顺序：先部署 AICORE（`habit/summarize`），再部署 PROFILE（事件入口 + 任务 + 端点）。
- 回滚：关停重算任务即冻结结论；`profile_habit` / `profile_habit_factor` 保留只读，画像其余功能不受影响。

## Open Questions

- `behavior_event` 保留 12 个月、`behavior_daily_agg` 13 个月的热转冷归档，本期只留表结构，是否另立变更？
- 每周全量重算在数据量上来后是否需要改为按账户分片跑？本期按单批处理。
- PROD / TRADE 何时接 `POST /profile/internal/events`？已登记 `P-xx`，不阻塞本变更。

## Decisions recorded during apply（2026-11-22 ~ 2026-11-23）

实现期新增/收敛的裁决，均已在代码与测试中落地；此处登记是为了归档后仍能追溯「为什么是这么写的」。

- **R-01 事件幂等落 DB，不放 Redis**：`behavior_event` 增 `source_event_id VARCHAR(64) NOT NULL` + `UNIQUE KEY uk_account_source_event(account_id, source_event_id)`（`er.md` v1.2 已同步）。重试同 `eventId` 返回 `200` + `deduplicated=1`，行为表不新增、聚合不累加。Redis 仅用于任务租约。**代价**：唯一键是「每张月表一条」，跨月重放会被视作新事件，调用方须沿用同一 `ts`。
- **R-02 错误码 → HTTP 状态沿用平台矩阵**：`3xxx → 422`（先例：EMP `422 + 3010`、C-16 `422 + 3007`），不为 `3007` 特例开 `403`；契约与实现均按 `422`。
- **R-03 「未授权」口径收紧**：`profile_auth` **无** `BEHAVIOR` 授权行 = 未授权 → 拒绝（`422 + 3007`，原因「未授权（无 BEHAVIOR 授权记录）」）；已撤回 → 同码，原因「行为授权已撤回」。与读路径「BEHAVIOR 默认未授权」一致。
- **R-04 未成年人**：本服务拿不到可信未成年标识，`3010` 标注为「待身份域提供后启用」；四权侧用**可注入端口**，默认 `false`，单测用替身覆盖「未成年 → 空列表」。
- **R-05 置信度曲线**：`min(1, n/20)`，`n < 20` 再 ×0.5（19 → 0.475、20 → 1.0）。阈值处陡降是有意为之（阈值边界即语义边界），不额外平滑。
- **R-06 90 天窗口含首尾**：`start = period_end − 89 天`（含首尾正好 90 天）；`period_start` 更早则截断、更晚则窗口变窄。
- **R-07 归一化数值兜底**：先按最大权重同比例缩放再求和，非有限值按 0；空输入/全零 → 十码全 0（不除零、不返回 NaN）。
- **R-08 证据口径**：排除 `stat_date > reference_date` 的未来行（纵深防御），最多 3 条；`subject` 仅内部使用，不投影到契约未声明的响应字段。
- **R-09 habitType 只返回 `CATEGORY_PREF`**：events 入参无 `timeWindow`/`channel`/`supplier` 等字段，算不出其余五类；**不硬凑**，待事件字段扩充（随 `P-29`）。
- **R-10 业务号格式**：`hab_` / `fac_` + 28 位小写 hex = 总长 32，对齐 `er.md` §5.4 的 `varchar(32)` 与 `core/idgen.py` 既有长度不变式（既有 6 类 ID 的长度断言未动）。
- **R-11 内部 Token 校验位置**：`services/aicore/src/aicore/core/security.py` 属其它变更的占位，本变更不实现；`X-Internal-Token` 校验落在 `api/habit.py` 的路由依赖，模块 docstring 登记「待收敛」。
- **R-12 月表窗口**：两表各 14 张 `_YYYYMM`（202512~202701，首月完整建表 + `LIKE` 克隆，唯一键/索引随模板复制）；窗口外写入 → `400 + 1003`（`details.reason` 说明「需新增月表迁移」），不静默落错表。
- **R-13 事件契约的异常输入**：`additionalProperties: false` 语义是**拒绝**（`400 + 1002`）而非剥离——`message`/`text`/`content` 一类字段一旦出现即失败；`eventType` **不给 `enum`**（`er.md` §5.7 列为待标定，编码值随 `P-29` 由生产方接入时收口）。
- **R-14 文档计数口径**：前端 operation `85`、内部接口 `6`（profile `×2`）；`docs/adr/11-决策记录.md` 的 `74→83` 是 D33 的历史陈述，**不回改**（改了等于伪造历史）。
- **R-15 既有 tripwire 用例的演进**：`tests/unit/test_habit_lineage.py::test_habit_summarize_lineage_is_not_written_to_ai_task` 原本断言 `api/habit.py` 为空壳；按该用例自身 docstring 的指示，改为「对真路由发一次真请求」，**保留**「不写 `ai_task`、不落任何持久化」的断言（由 1.4 组连带修改）。
- **R-16 `HABIT` 权重的投影粒度**：`profile_habit` 按 **`habit_type` 聚合**，同类型多主题（`topic_key`）只投影**权重最大**的一条，`topicKey` 进 `evidence` 作可解释摘要，**不按主题逐条展开**。理由：上限 20 条的资源要留给三类来源；同一 `factorCode` 重复出现会被 ASSIST 当叠加（与 D6「不重复叠加」冲突）。
- **R-17 契约描述里的习惯码拼写以 `er.md` 的 `HabitType` 为准**：`CATEGORY_PREF` / `TIME_WINDOW` 等；`weights[].factorCode` 描述里旧的 `CATEGORY_PREFERENCE` / `TIME_SLOT` 与 `TIMELINESS` / `DISCOUNT` / `QUALIFICATION` 同属过期写法，一并修正（只改描述，不改枚举与字段）。

## Open Questions（实现期新增，留给后续变更）

- **过期习惯结论如何退场**：90 天窗口滚出后 AICORE 不再返回该品类，而 `profile_habit` 的 `ACTIVE` 行仍留在库中，会继续进入内部读的 `weights[]` 并占用 20 条上限。用 `DISABLED` 表示「过期」会与 4.3「关闭个性化 → 全部 `DISABLED`」冲突（重新开启个性化会把过期行一并复活），故本期**不处理**；候选方案：新增 `EXPIRED` 状态，或在投影层按 `updated_at` 过滤。需与状态机一并设计。
- **新四表的真实库用例**：`ProfileRepositoryMysqlTest` 目前只覆盖 V1 三表且默认跳过；本期四表与事件/聚合 upsert 只有 DDL 解析测试与替身 DAO 覆盖，真实 MySQL 执行级验证待补（`PROFILE_IT_MYSQL` 开启后应扩到新表）。
- **`2.3` 拒绝原因的可观测性**：拒绝原因当前只落 WARN 日志，未做计数或日志断言；若后续要做「拒绝量」看板，需要独立的 `rejected` 计数。