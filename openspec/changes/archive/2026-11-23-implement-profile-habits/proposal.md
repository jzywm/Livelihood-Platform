# Proposal

## Why

`profile_habit` / `profile_habit_factor` / `behavior_daily_agg` 是「用户习惯与购买影响因素（长期记忆）」的唯一权威存储（SSOT v2.0 §4.16-C16），但 AICORE 的 `POST /aicore/habit/summarize` 目前只是占位：`services/aicore/src/aicore/api/habit.py` 与 `service/habit/*` 每个文件只有 90~102 字节的「第 10 组实现」docstring；PROFILE 侧的行为聚合层也没有任何写入方。结果是习惯与因素没有数据，画像管理页的「我的习惯」只能永远是空表，J-09 的「按习惯叠加排序」也无从谈起。

## What Changes

- PROFILE 新增服务端内部写入 `POST /profile/internal/events`（非前端上报，不破「行为日志经 MQ」的既有决定）：写 `behavior_event`，并按 账户 × 日 × 行为类型 × 品类 幂等聚合进 `behavior_daily_agg`。
- AICORE 实现 `POST /aicore/habit/summarize`：纯函数引擎 + 90 天滚动窗口 + 时间衰减 + 最小样本量 20，只算不存、不建记忆表。
- PROFILE 侧日批任务调用 AICORE，把结论重算覆盖进 `profile_habit` / `profile_habit_factor`；AICORE 失败时保留上一版结论。
- 新增 `GET` / `DELETE /profile/me/habits`（四权之查看 / 清除）：随画像关闭个性化与删除联动，未成年人返回空。
- 因素码口径收口（`P-04`）：实测冲突不在 PROFILE 与 AICORE——两处契约都已是 `DELIVERY` / `PROMO` / `CERT`；偏离的是 ASSIST 的 `FACTOR_TO_DIMENSION` 用了同义的另一套（`TIMELINESS` / `DISCOUNT` / `QUALIFICATION`）。本变更以 PROFILE 契约为唯一码表，ASSIST 侧补 3 条映射与一条断言，关闭 `P-04`。
- 内部读契约升级：`/profile/internal/profile` 返回的 `weights[]` 增加 `source=HABIT` 与 `source=HABIT_FACTOR` 两类来源，ASSIST 的调用形状不变（它已认这三个枚举值）。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `smart-assistant`: 新增长期记忆要求——行为聚合、AICORE 无状态计算、习惯与因素唯一权威存储、习惯四权、因素码口径、权重只进排序不进定价。

## Impact

- 代码：`services/profile`（4 张表、`POST /profile/internal/events`、日批任务、习惯端点、内部读投影）、`services/aicore`（`api/habit.py`、`service/habit/{engine,decay,evidence}.py` 与测试）、`services/assist`（`service/ranking.py` 补 3 条因素码映射 + 断言）。
- 契约：`services/profile/docs/openapi.yaml`（新增 habits 两个 operation，前端接口 83→85）、`services/aicore/docs/openapi.yaml`（`x-external-interfaces` 的 `habit/summarize` 由占位变为已实现，版本号升位）。
- 口径：`docs/联调口径/pending.md`（`P-04` 关闭、新登记行为事件生产方 `P-xx`）、`changelog.md`。
- 依赖：AICORE（PROFILE → AICORE，内部 Token + 幂等 + 限流）；不新增外部依赖。