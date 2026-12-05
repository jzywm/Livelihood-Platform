# Design

## Context

裁剪口径（`docs/adr/03-裁剪说明.md` §六）与 **D20** 定了 TRADE 的交付面：**9 个公开 operation + 1 个服务端间内部读**，退款 / 退货 / 争议 / 上门服务 / 年龄校验不做。本设计只处理这 9+1 的收口，不重新设计交易域。

影响方案的四条实测事实：

- **PROD 没有 `sku` / `stock` 表**（`V1__prod_schema.sql` 只有 `item` / `inquiry` / `seckill_activity` / `seckill_sku` / `supplier_binding`）→ 普通库存扣减在数据源上就不存在。
- **PROD 已有 `supplier_binding`**（`V3__supplier_binding_seed.sql`，`account_id` 主键、`supplier_id`、`status`）→ 卖家账户权威映射具备落地条件，只缺一个服务端间只读接口。
- **DELIVERY 是骨架**（3 个源文件、仅 `HealthController`、无 migration）→ 配送建单与到货回调无实现方，两跳验收兼容必须保留。
- **本机无 Redis**（`127.0.0.1:6379` 不可连），MySQL 8.0.35 在 `3307` → 多副本互斥不能依赖 Redis。

## Goals / Non-Goals

**Goals:**

- 契约先行：先把「要改成什么」写进 `openapi.yaml`，再让代码去追契约，杜绝代码与契约各说一套。
- 把 5 处「假实现」变成「真实现或如实声明」：收货信息、幂等键、超时流转、回补出口、卖家映射。
- 让 9+1 个接口在契约层面自洽：详情权限、`split` 语义、验收前置条件都不再含糊。
- 每个改动都能被一条命令验证（用例或门禁）。

**Non-Goals:**

- 不实现退款、退货、争议、上门服务、年龄校验（裁剪口径）。
- 不新建 `dispute` / `return_order` / `home_service` 表。
- 不扣减普通库存、不回补秒杀活动库存（无账本、无回补接口，机制仍待 `P-30` 裁决）。
- 不执行真实分账（SETTLE 已裁），不实做配送建单（DELIVERY 是骨架）。
- 不引入 Redis / MQ / 新调度组件。

## Decisions

### D1 交付面锁定为 9+1，不做清单写进契约

10 个未实现的 operation 在契约里保留，但在描述与 `x-external-interfaces` 标注「裁剪版不实现」。理由：删 path 会让 `packages/api-client` 的 19 个函数失去类型来源、也会让归档后的 `openspec/specs/trade-service` 与契约对不上；标注则是唯一既能保住契约完整性、又不误导下游的做法。

### D2 契约先行的固定顺序

```
① openapi.yaml（trade + prod）      ← 本变更第一组任务
② packages/api-client 类型再生 + check-contract-drift
③ 代码（TRADE 为主，PROD 一个内部读）
④ 文档与口径表（er.md / README / architecture / pending / changelog / BASELINE）
```

理由：`openapi.yaml` 是唯一可手改源，代码不得比它多一个接口。若先改代码再补契约，就会出现「代码已上线、契约还在旧口径」的漂移窗口——本仓库已有 `check-contract-drift.mjs` 正是为堵这个窗口，但门禁只能查形状、查不出语义。备选「先写代码、最后一次补契约」被否：漂移窗口内所有联调方都会照旧契约实现。

### D3 收货信息：`order_YYYYMM` 加三列，随月表模板生效

`receiver_name` / `receiver_phone` / `receiver_address` 加到 `order_YYYYMM`，由新增 migration 对当月表 `ALTER`，并更新建表模板供后续月表使用。理由：订单是月分表，收货信息属于订单快照，不能放独立表（跨月 JOIN 被 §5.3 禁止）；也不放 `escrow`（托管只记钱）。`receiver_address` 输出时按 R-03 脱敏，只有买家本人可见。备选「收货信息放 DELIVERY」被否：DELIVERY 是骨架，且送达点必须在订单上才有审计意义。

### D4 调度：单进程 `@Scheduled` + 数据库租约，不依赖 Redis

扫描任务按分钟粒度跑，取任务前先抢一张 `scheduled_task_lease` 表的行（`INSERT ... ON DUPLICATE KEY UPDATE` 带过期时间），抢到才执行，执行完释放。理由：本机与 CI 都没有 Redis，若用 `SETNX` 租约，门禁跑不起来、只能靠 mock 自证。DB 租约与「条件更新推进状态」组合起来，重复执行最多是多一次无副作用扫描。备选 Redis 租约（需要外部依赖）、XXL-JOB（新增部署组件）均被否。

### D5 卖家映射：新增 PROD 内部读，TRADE 只做适配器

`GET /prod/internal/suppliers/{supplierId}/account`（内部 Token）返回 `accountId` / `status`；`status != ACTIVE` 视同未绑定。TRADE 侧保留一个 `SellerAccountPort`，实现从「截尾数字」换成「调它」。理由：映射权威在 PROD 的 `supplier_binding`，TRADE 不能读别人的库；`DISABLED` 必须当未绑定处理（er.md §7.7 的「解绑留痕、不删行」口径）。备选「ACC 建 supplier_binding」被否：ACC 无该表，且 PROD 已经有现成数据。

> 2026-11-30 裁决细化（与已合并契约对齐）：「未绑定」与「已解绑」在 HTTP 上**分开表达**——无绑定行回 `404 + 3006`；有行但 `status=DISABLED` 回 `200 + status=DISABLED`（保留解绑痕迹）。「视同未绑定」是**调用方语义**：TRADE 对两者一律 fail-closed `504 + 5002`。依据 `docs/联调口径/contract.md` **C-19** 与 er.md §7.7。

### D6 幂等键：显式键，作用域 `orderId + operation`

三个写操作复用 `_common/idempotency`，键值拼 `orderId:operation`。理由：`/accept` 与 `/cancel` 本身有状态机幂等，但**时间轴事件**不是幂等的——重放会多写事件；`/review` 虽有唯一键兜底，重放会走异常分支返回 `3007` 而非首次结果。显式键能同时解决「返回首次结果」和「不重复写事件」。备选「只靠状态机天然幂等」被否，理由同上。

### D7 库存：不扣减 + 回补只留出口

普通库存无账本（D 事实一条），秒杀活动库存在 PROD 侧由抢购扣减、TRADE 无回补接口。因此：下单不碰库存；取消/关单的回补收敛为 `StockBackfillPort`，默认实现记「回补待定 P-30」并返回未执行，且对外幂等。理由：在没有账本和回补接口的前提下写「扣减」只能造假日志；把出口先立起来，机制定档时只换实现。备选「先扣秒杀活动库存」被否：PROD 的两套账口径（D22）明确活动库存只在抢购链路扣，TRADE 插一手会双扣。

### D8 配送与两跳兼容保持原样，但写进契约

DELIVERY 是骨架，`internal/orders` 不存在。因此 `NoopDeliveryPort` 保留，`SHIPPED → PENDING_ACCEPTANCE → COMPLETED` 的两跳兼容**不删除**，并在验收 operation 的描述里写明「到货回调缺失期间的兼容路径 + 补齐后必须删除」。理由：删除兼容会让「已发货」订单永远无法验收（没有任何动作能推进到待验收），是功能性倒退；而隐瞒兼容则让契约与实现再次分叉。备选「等 DELIVERY 做完再合并」被否：那等于本变更不交付验收链路。

### D9 `split` 改为展示口径

SETTLE 已裁，没有分账执行方。契约把 `split` 描述从「验收通过后 SETTLE 执行」改为「展示口径：本域按费率计算的应分金额，执行方随裁剪移除」，代码侧 `split.status` 维持 `PENDING` 并保持可扩展。理由：现在契约暗示有真实分账，是明确的失实描述；改成展示口径后，前端和评审都不会误判已分账。

## Risks / Trade-offs

- [下单新增必填收货信息属 BREAKING] → 契约与 `api-client` 同批改；PC/小程序下单入口同步补字段；集成测试补一条「缺字段 `1001`」用例。
- [三写操作要求幂等键属 BREAKING] → 契约同批声明 + `api-client` 的幂等表补三个 slug；联调方按 `400 + 1001` 快速定位。
- [48h 自动确认会替买家放款] → 这是契约既定语义；加监控指标（自动确认笔数 / 金额），并在时间轴事件里标明「系统自动确认」以便事后追溯。
- [DB 租约在极端并发下可能双执行] → 状态推进走条件更新，双执行只会让后一次影响 0 行并静默退出；用例覆盖「两实例同扫」。
- [卖家映射改成远端调用，下单多一次 RTT] → 加本地短缓存（秒级）+ 超时 fail-closed；映射失败宁可拒单也不猜账户。
- [裁剪口径下 `REFUNDING` 仍是终态] → 在 README 与 `pending.md` 如实标注，MUST NOT 在 UI 上显示「退款中」后让用户等一个不会到来的退款；前端按「售后处理中（裁剪版无自动退款）」文案。
- [契约里保留 10 个不实现的 operation] → 描述标「裁剪版不实现」，并在 `docs/architecture/02` 的 TRADE 段落保持一致的计数。

## Migration Plan

1. **契约批**（第 1 组）：先改两个 `openapi.yaml`，再跑 `check-contract-drift` 与类型再生；此时代码尚未改，漂移门禁会红——这是预期状态，第 3 组完成后转绿。
2. **数据批**：新增 migration `ALTER order_YYYYMM` 加三列；**回滚**方式为 `DROP COLUMN`（三列均为可空新增列，先加列后收紧，兼容滚动发布）。
3. **代码批**：收货信息 → 幂等键 → 调度与自动流转 → 回补出口 → 卖家映射，按依赖顺序；每批自带用例。
4. **端侧与文档批**：PC 详情页；文档与口径表回写。
5. **收口**：`mvn -pl services/trade -am verify`、`TRADE_IT_MYSQL=true`、`mvn -pl services/prod -am verify`、分层/漂移/`openspec validate --strict` 全绿，结果登记 `BASELINE.md`。

## Open Questions

- 48h 自动确认是否要在 DELIVERY 上线后改为「签收回调 + 48h」双条件？当前按契约单条件实现，DELIVERY 交付后再评估。
- 秒杀活动库存回补（`P-30`）机制三选一仍未定；本变更只留出口，定档后替换实现即可。
- PC 详情页是否要展示「系统自动关单 / 自动确认」的差异化文案？先按同一套事件渲染，文案待产品确认。