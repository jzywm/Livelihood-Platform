# Tasks

## 1. AICORE 习惯计算（纯函数 + 接口）

- [x] 1.1 实现 `service/habit/engine.py`：90 天滚动窗口、按 账户 × 品类 汇总、十类因素权重归一；验证：纯函数单测覆盖空输入、单品类、多品类三种情形
- [x] 1.2 实现 `service/habit/decay.py`：`0.5 ** (days_ago / 30)` 时间衰减与最小样本量 20 的置信度折减；验证：衰减曲线与阈值边界单测通过
- [x] 1.3 实现 `service/habit/evidence.py`：每条结论生成不超过 3 条结构化证据（时间 / 标的 / 可读说明）；验证：证据条数与字段单测通过
- [x] 1.4 实现 `POST /aicore/habit/summarize`：入参校验、`hab_` / `fac_` 业务号生成、统一信封、内部 Token；验证：接口用例通过，且 AICORE 不新增任何持久化表
- [x] 1.5 与 `services/aicore/docs/openapi.yaml` 的 `x-external-interfaces` 逐字段比对（`habitId` / `factorId` / `factorCode` 十值 / `confidence` / `sampleCount` / `evidence`）；验证：契约解析测试通过

## 2. 长期记忆四表与行为事件入口

- [x] 2.1 新增 `V2__profile_habit_schema.sql`：`behavior_event`、`behavior_daily_agg`（按月分表）、`profile_habit`、`profile_habit_factor` 与各自唯一键 / 索引；验证：schema 测试解析 DDL 并断言表名后缀规则与唯一键
- [x] 2.2 实现 `POST /profile/internal/events`：内部 Token、幂等键 `eventId`、写 `behavior_event` 并按 账户 × 日 × 类型 × 品类 upsert `behavior_daily_agg`；验证：同窗口重复提交只有一行且计数累计
- [x] 2.3 落库前脱敏并拒绝未授权账户：载荷不含对话原文，行为授权为撤回状态的账户写入被拒；验证：两条用例通过
- [x] 2.4 按 `_common` 的 `MonthlyShardingInterceptor` / `ShardingKey` 配置路由（事件按 `created_at`、聚合按 `stat_date`）；验证：路由键与表名后缀纯函数单测通过

## 3. 重算任务与落库

- [x] 3.1 实现日批任务：读窗口内 `behavior_daily_agg` → 调 `POST /aicore/habit/summarize` → 按唯一键覆盖写 `profile_habit` / `profile_habit_factor`；验证：任务用例断言覆盖而非追加、`habit_id` / `factor_id` 原样落库
- [x] 3.2 失败保留上一版：AICORE 超时或 5xx 时不删除既有结论、记录失败指标；验证：失败分支用例通过
- [x] 3.3 任务调度：每日 02:00 增量 + 每周全量，Redis `SETNX` 租约保证单实例执行；验证：租约竞争用例只有一个实例执行，跨日不重复

## 4. 习惯四权与联动

- [x] 4.1 实现 `GET /profile/me/habits`：返回 `habits` / `factors` / `personalized` / `sampleSource` / `updatedAt`，写 `VIEW` 审计；验证：控制器用例断言字段与审计
- [x] 4.2 实现 `DELETE /profile/me/habits`：置 `DELETED` 与 `cleanup_deadline`，写 `DELETE` 审计；验证：清除后列表为空、审计新增一条
- [x] 4.3 联动与未成年人：关闭个性化 → 停止重算、置 `DISABLED`、返回上次结论且 `personalized=false`；删除画像 → 习惯与因素同批置 `DELETED`、期限一致；未成年人返回空列表；验证：三条联动用例通过

## 5. 内部读投影升级

- [x] 5.1 `/profile/internal/profile` 的 `weights[]` 增加 `source=HABIT` 与 `source=HABIT_FACTOR`，按 `weight` 降序、上限 20 条；验证：三类来源同时返回用例通过
- [x] 5.2 关闭个性化后内部读不返回任何来源的历史权重；验证：关闭后空权重用例通过

## 6. 因素码收口（P-04）

- [x] 6.1 在 `services/assist/src/assist/service/ranking.py` 的 `FACTOR_TO_DIMENSION` 补 `DELIVERY → trace`、`PROMO → price`、`CERT → trace`，旧码保留为兼容别名；验证：ASSIST 排序单测断言十码均可映射或归入「只进理由」
- [x] 6.2 关闭 `docs/联调口径/pending.md` 的 `P-04`（状态改「已定」并写实测依据），同步 `changelog.md`；验证：`check-doc-consistency` exit 0，`P-04` 状态为已定

## 7. 契约、文档与验证

- [x] 7.1 `services/profile/docs/openapi.yaml` 保持 11 个前端 operation 不变（本变更实现其中 habits 两个），版本随内部附录升位；同步 `services/profile/docs/README.md`；验证：`check-contract-drift` exit 0
- [x] 7.2 `docs/api/04-接口文档.md` 的 PROFILE 章由 9 个 operation 补到 11 个、总数 83 → 85；验证：章内数与 `openapi.yaml` 一致
- [x] 7.3 `services/aicore/docs/openapi.yaml` 的 `habit/summarize` 从占位改为已实现说明并升版本，同步 `services/aicore/docs/README.md`；验证：契约解析测试与 `check-contract-drift` 通过
- [x] 7.4 登记事件生产方缺口（新 `P-xx`：PROD / TRADE 尚未接 `POST /profile/internal/events`）与 `changelog.md`；验证：`pending.md` 可检索到新编号
- [x] 7.5 验证：`mvn -q -pl services/profile -am verify`、AICORE `pytest`、ASSIST `pytest` 全部 exit 0，并把用例数记录到执行记录
  - 执行记录（2026-11-23）：`mvn -q -pl services/profile -am verify` **exit 0**；此前非静默全量 `mvn -pl services/profile -am test` = **314 tests / 0 failures / 1 skipped**（唯一跳过为 `ProfileRepositoryMysqlTest`，需 `PROFILE_IT_MYSQL`）。
  - AICORE：`pytest tests/api tests/structural tests/repository -m "not integration"` = **516 passed / 11 skipped / 20 deselected，exit 0**；习惯单测（含 lineage tripwire）`pytest tests/unit/test_habit_{engine,decay,evidence,lineage}.py` = **74 passed，exit 0**。
  - ASSIST：`pytest tests/unit tests/structural` = **477 passed / 7 skipped，exit 0**。
  - 门禁：`check-doc-consistency` **PASS 19 / FAIL 0 / SKIP 3**；`check-contract-drift --report` **profile OK 11、aicore OK 11**（delivery 8 条 MISSING 为既有漂移，非本变更）；`check-java-layering --service profile` **violations=0**；`openspec validate --strict` **valid**。
  - 既有环境问题（非本变更）：`services/aicore/tests/unit` 全目录在本机会间歇挂起（根因 `core/task_runner.py::_drain_inflight` 无界 `gather`，属未修改的既有代码），另有 3 条 socket 环境失败（`connect('192.0.2.1', 9)` 在本机成功返回）；两项已由独立诊断确认与本变更无关，故 AICORE 门禁取上表目录集合而非 `tests/unit` 全目录。

## Workflow follow-up

- 归档前确认 `openspec validate --strict` 全绿，并把本变更的 delta 合入 `smart-assistant` 主规格。
- 归档后在 `AI_DEV_LOG/` 当日文件记录收口结论（产出物 + 验证证据）。