# Design

## Context

- `services/trade` 当前只有 `TradeApplication` + `HealthController`，无 `src/main/resources/db/migration`、无 `.env.example` 之外的任何业务代码；端口 `8087` 已在 `docs/联调口径/env.md` E-09 登记，网关路由已存在但 `ready: false`。
- 契约与库表设计**已完成**，是本变更的唯一输入：`services/trade/docs/openapi.yaml`（19 operation，金额字段为 `type: number`）、`services/trade/docs/er.md`（7 张表口径、`order`/`escrow` 按月分表 + `buyer_id` 分片键、`split_record` 权威在 SETTLE 且本域不落表）。二者冲突以 `openapi.yaml` 为准（`er.md` 自述）。
- 可复用的公共机制都在 `services/_common`：`IdempotencyExecutor`/`RedisIdempotencyStore`、`MonthlyShardingInterceptor` + `ShardingKey`、`SnowflakeIdGenerator`/`WorkerIdRegistry`、`HashChainService`、`Envelope`/`ErrorCode`/`PageResult`。prod 与 cred 已有同款用法可对照。
- 身份与 MFA 由网关注入 `X-User-Id` / `X-User-Role` / `X-User-Mfa`，服务侧校验 `X-User-Mfa == "true"` 对应 `ErrorCode.MFA_REQUIRED = 2003`；prod、cred 的 `TrustedHeaderAuthFilter` 是既有范式。
- 六个出向依赖的地基：PROD 商品读与 CRED `POST /cred/score/events`、PROFILE `POST /profile/internal/events` 均已实现；SETTLE 服务已裁（无进程）；DELIVERY 建单接口与秒杀凭证核销通道**在契约层缺失**。
- 动机与范围见 `proposal.md`；行为契约见 `specs/trade-service/spec.md`、`specs/platform-gateway/spec.md`。

## Goals / Non-Goals

**Goals:**

- 用 9 个公开 operation + 1 个服务端间 operation 把交易闭环跑通到「可演示、可审计、可被 PROD 消费」。
- 把三条跨域缝（分账 / 建配送单 / 秒杀凭证）收敛为**可单点替换的端口**，使后续补契约不改主流程。
- 让「不碰资金」在数据模型上可证：无平台余额表、托管 1:1、费率公开、放款有 MFA、互评有唯一键。

**Non-Goals:**

- 不做退款 / 争议 / 退货 / 上门服务 / 年龄校验 这 6 组、共 9 个 operation（见 `proposal.md`；`P-30` 未决、`/refund` 缺位）。
- 不做「超时未支付自动关单」「验收超时自动确认」两个系统动作：本仓无调度框架，且关单回补正是 `P-30` 的未决点。本期以登记 `P-xx` 收口，不做假定时器。
- 不扣减 PROD 普通库存（`D7`），不新增任何 `openapi.yaml` operation。
- 不做灰度、不做分库（P2 才按域独立库），不做读写分离中间件。

## Decisions

### D1 范围按「9 + 1」落地，而不是全量 19

选**契约已有的 9 个公开 operation + 1 个内部读**，不选全量：`refund`/`dispute`/`return`/`home-service` 六组依赖 SETTLE 反向与 TICKET 复核，这两个服务均已裁或未接，硬做只能造空壳状态机。备选「只做 5 个核心（下单/支付/列表/详情/验收）」会缺时间轴与互评，前端订单页与 PROD 评价聚合都无法收口。

### D2 数据模型落 4 张表，新增 `order_event`

`order` / `escrow` 按月分表，`trade_review` 单表，外加 `order_event`。**`order_event` 是 `er.md` 的漏项**：时间轴要回 `actorRole`、`note`、精确发生时刻，而 `order` 只有 `created_at`/`shipped_at`/`accepted_at` 三个时刻列，派生不出「谁在什么时候做了什么」，也装不下 `note`。备选：① 从状态列硬派生 → 4 条事件里 2 条无 `actorRole`、`note` 永远为空，等于契约打折；② 复用审计日志 → 审计是横向留痕（只增不改、按天归档口径），与订单时间轴的「按订单升序、可对买家展示」语义不同，混用会让 R-03 分级授权变复杂。故独立建表、不分片、`idx_order_time(order_id, occurred_at)`。

`split_record` 不落表（权威在 SETTLE，`er.md` §6.3 已定）；`dispute`/`return_order`/`home_service` 本期不建，避免为空功能留表。

> 实现回注（2026-11-29，任务 2.1/7.2）：`trade_review` 在 `er.md` 字段之外**增列 `item_id varchar(64)` + `idx_item_created(item_id, created_at)`**——7.2 的内部评价读必须按商品聚合，而 `er.md` §6.6 无 `item_id`，跨月 `order` 表 JOIN 又被 §5.3 禁止，只能冗余商品号；9.1 回写 `er.md` 时同步该列与索引。时间轴的「事件后状态」由 `event_type` 确定性派生（CREATED→PENDING_PAYMENT、PAID→PAID、CANCELLED→CLOSED、SHIPPED→SHIPPED、ACCEPTED→COMPLETED、REJECTED→REFUNDING、REVIEWED→COMPLETED），不增列；`actor_role` 采用 spec 的 ACC 六方角色词表。

### D3 分表与分片键：按月 + `buyer_id`，并显式承认卖家列表的缺陷

`order_YYYYMM` / `escrow_YYYYMM` 用 `_common` 的 `MonthlyShardingInterceptor` + `ShardingKey(buyer_id, created_at)`，与 prod `favorite` 同款，落在 `created_at` 的月份上。备选「不分表」在演示规模够用，但 `er.md` 已把按月分表定档，且分表是「流水类」的既定口径，改口径的成本高于照做。

**已知缺陷（必须写进文档而不是靠评审发现）**：卖家列表没有 `buyer_id`，用不上分片键 —— 只能按 `created_at` 区间逐月查、内存合并后分页。本期月表 ≤ 3 张、单页 ≤ 100，代价可忽略；若将来月表数上去，正解是按 `seller_id` 建二级路由或引入 ES，不在本期。

### D4 幂等域：下单用键，其余用状态机

契约逐条不同，不能一刀切：

| 操作 | 机制 | 重复调用 |
|---|---|---|
| 下单 | `Idempotency-Key`（必填）+ Redis `trade:idem:{key}`(24h) + DB `uk_idem(buyer_id, idem_key)` | `409 + 3008` |
| 支付 | **状态机**（已 `PAID` 视为成功，`paid_at` 不改写） | `200` + 同 `paidAt` |
| 取消 / 发货 / 验收 / 互评 | 状态机 + 唯一键拦截 | `422 + 3007` |

为什么支付不用幂等键：契约明文「本 operation 不要求 `Idempotency-Key`」，且支付是弱网下被重试最多的动作，幂等成功比判红安全（重复取消没有「同一个结果」可言，故契约定为 3007）。为什么下单要双层：Redis 挡并发重放（同一瞬间两次点击），DB 唯一键挡跨进程/跨月重放（Redis 过期后），只留一层都有洞。

> 实现回注（2026-11-29，任务 3.1）：Redis 键实际取 `trade:idem:{buyerId}:{idemKey}`（D4 原文为 `trade:idem:{key}`）。理由：DB 唯一键是 `(buyer_id, idem_key)`，Redis 键不带 buyerId 会让不同买家的同名键互相 409。Redis 不可用时下单降级为「只靠 `uk_idem`」并 WARN，不让下单 500。

### D5 状态流转用条件更新，不用「读-判断-写」

所有流转走 `UPDATE ... WHERE order_id = ? AND status = <期望旧值>`，以影响行数判定成败：0 行即 `3007`。备选「先查再改」在 pay 与 cancel 抢跑时会两个都成功（读到同一旧状态），造成「已支付又已关闭」。这是本服务唯一的并发正确性要点，需专门用例覆盖。

### D6 秒杀凭证核销：由 PROD 提供内部核销接口（裁决 `D-A`）

PROD 已把凭证写成 Redis Hash `prod:seckill:voucher:{voucher}`（字段 `actId`/`itemId`/`quantity`/`issuedAt`，TTL 900s），但契约只承诺「TRADE 建单前必须核销」，**没给核销通道**。选**让 PROD 增一个内部核销接口**（`POST /prod/internal/seckill/vouchers/{voucher}/consume`，内部 Token、`GETDEL` 语义一次性），代价约 40 行 PROD 代码 + 一条 `C-xx` 登记；换掉一条假承诺。

> 实现回注（2026-11-29，任务 8.1）：凭证在 Redis 是 Hash（`prod:seckill:voucher:{voucher}`），Redis 原生 `GETDEL` 只适用于 string 键，故落地为**同一 Lua 脚本内 `HMGET` + `DEL` 的一次 EVAL**，原子取删、与 `GETDEL` 语义等价（用例断言单次 eval、无「先取后删」窗口）；Hash 字段名为 `issued_at`。

备选与为何不选：① TRADE 直接读删 `prod:seckill:voucher:*` —— 跨域读写他人 Redis 键，等于把 PROD 的内部结构变成事实契约，且网关守卫、TTL、竞态全在别人手里；② 只校验 `itemId` 与存在性、一次性靠 TTL —— 900 秒内同一凭证可下两单，秒杀超卖直接发生在 TRADE 这一层。**若 PROD 侧不承接**，降级为 ② 并在 `openapi.yaml` 的 `seckillVoucher` 描述里标注「一次性由 PROD 侧 TTL 兜底」，同时保留 `SeckillVoucherPort` 接口不变 —— 端口化就是为了让这个降级只改一个适配器。

### D7 普通库存不扣减（裁决 `D-B`）

`OrderCreateRequest` 只有 `itemId` + `qty`，**没有 `skuId`**；`er.md` 也把 `item.price` 收窄为「起售价」。这意味着下单是商品级、按起售价成交，扣库存只能「扣某个规格」，会造出「买家没选规格却扣了某规格」的假账。故本期**只读商品、不扣库存**，商品页库存为静态展示，登记 `P-xx`（首次产生真实 `sku.stock` 后必须收口，与 `P-30` 同一条收口线）。备选「按最便宜 SKU 扣」看似合理，但会让库存与真实成交脱钩（多规格商品永远扣同一个规格），比不扣更难解释。

### D8 验收拒绝停在 `REFUNDING`（裁决 `D-C`）

契约把 `AcceptType` 定为三值枚举，收窄成只允许 `ACCEPTED` 会让前端枚举失配、也让「部分拒收」这条 PDD 主叙事消失。故三值都接受：`ACCEPTED` 走放款，`PARTIAL_REJECT`/`FULL_REJECT` 置 `REFUNDING` 并**停在中态**（`/refund` 不在本期），响应如实回 `REFUNDING`，前端展示「退款处理中」。代价：`REFUNDING` 会成为事实终态，需在 `er.md` 与 README 中标注，并由 `P-xx` 承接退款链路。

### D9 建配送单走 `DeliveryPort` 桩（裁决 `D-D`）

`D26` 裁决 TRADE 下单后内部调 DELIVERY 建单，但 `delivery/openapi.yaml` 的 `x-external-interfaces` 里只有 `payments/callback`，**没有** `internal/orders`。按「契约唯一可手改源」，代码不能比契约多一个接口。故：`DeliveryPort` 定义 `createForOrder(orderId, itemId, qty)`，本期注入 `NoopDeliveryPort`（记 `INFO` 日志 + 失败不阻断），并在 `pending.md` 登记契约缺口。备选「先补契约再实现 DELIVERY」正是上一轮的 B 方案，与本期只做 TRADE 的范围冲突。

> 实现回注（2026-11-29，任务 4.1，D-D 缺口）：DELIVERY 到货回调缺失导致 `SHIPPED → PENDING_ACCEPTANCE` 在本期**没有系统动作**可触发，而契约的 `ShipResult.status` 固定 `SHIPPED`、验收又要求「非待验收 → 3007」。裁决：验收接口对 `PENDING_ACCEPTANCE` 与 `SHIPPED` 都受理；`SHIPPED` 时在同一事务内先条件更新 `SHIPPED → PENDING_ACCEPTANCE`、再 `PENDING_ACCEPTANCE → COMPLETED/REFUNDING`，**不跳过链上状态**，响应仍回 `COMPLETED`/`REFUNDING`。DELIVERY 回调补齐后删掉 SHIPPED 兼容分支即可。

### D10 分账出口 `SplitPort` 桩，详情 `split` 回 `PENDING`

SETTLE 已随裁剪移除，`POST /settle/split/execute` 没有接收方。`SplitPort` 本期只记日志并返回「未执行」，`GET /trade/orders/{orderId}` 的 `split` 字段按契约形状回 `status=PENDING` + `goodsAmount/feeAmount` 计算值（金额可算，执行不可）。备选「干脆不返回 `split`」会让 `OrderDetailResult` 缺字段，与契约形状不符。

> 实现回注（2026-11-29，任务 6.2）：`split` 金额口径定为 `feeAmount = round(total_amount × fee_rate, 2)`、`goodsAmount = total_amount − feeAmount`（均 `BigDecimal`、`HALF_UP`），`status` 恒 `PENDING`，`splitId` 不返回（权威在 SETTLE）。

### D11 跨域调用的失败语义分两类，不搞统一降级

| 依赖 | 失败语义 | 理由 |
|---|---|---|
| PROD 商品读 | **fail-closed**：`504 + 5002` | 拿不到价格就不能下单，造一个 0 元订单更糟 |
| CRED 评分事件 | best-effort（回滚？不） | 互评是既成事实，信用分可后补；`P-25` 已定「重复 `bizId` 按幂等、不二次计分」 |
| PROFILE 行为事件 | best-effort | 埋点失败不能影响成交（`P-29` 默认值即「以内部入口为唯一来源、失败不阻断」） |
| DELIVERY 建单 | best-effort（桩） | 契约未声明，不能让它挡住交易 |
| 分账 | best-effort（桩） | 同上 |

超时统一取服务间同步读档 `2000`ms（对齐 E-21 的 CRED 档），连接超时 `1000`ms（代码常量不入环境变量，沿用既有惯例）。

> 实现回注（2026-11-29，任务 3.1/3.2）：PROFILE 事件 `eventId`（幂等键）取 `{orderNo}:{eventType}`——同一订单三个动作天然不同键，满足「三条事件幂等键互不相同」；`paidAt` 由首条 `PAID` 事件的 `occurred_at` 派生（`order` 表按 er.md §6.1 无 `paid_at` 列，不擅自加列）。
>
> 实现回注（任务 3.1）：PROD `supplierId` 为 `s_` 前缀供应商号、`order.seller_id` 为 bigint ACC 账户号，本期取尾部十进制数字作临时映射，无法解析即 fail-closed `5002`；正式映射待 ACC supplier_binding（P-39 登记）。

### D12 身份与 MFA 走网关注入头，跨域转发放行

服务侧统一用 `X-User-Id` / `X-User-Role` / `X-User-Mfa` 构造调用上下文（`TrustedHeaderAuthFilter` 同款）；验收的 MFA 判定只认 `X-User-Mfa == "true"`，缺失即 `403 + 2003`（fail-closed）。内部评价读走 `X-Internal-Token`，与 `X-User-*` 互不替代；网关 `internal-paths` 已含 `/api/v1/trade/internal/`，无需新增守卫。

> 实现回注（2026-11-29，任务 7.3/8.1/9.3）：`internal-paths` 另已登记 `/api/v1/prod/internal/`（8.1 新增的内部核销路径，C-18），命中即 `404 + 3006`；服务侧 `401 + 2001` 仅作兜底。

### D13 金额按契约的 `number` 输出，冲突登记而不改契约

`er.md` 说「API 输出字符串小数」，`openapi.yaml` 是 `type: number`；`er.md` 自述冲突以 openapi 为准，故实现按 `number`，DB 侧 `decimal(18,2)` 不做 `double` 中转（用 `BigDecimal` 取值、序列化为 `number`）。这与 `P-02`（`delivery` 金额类型）是同一病根，实现期把 `P-02` 扩展为「全平台金额类型口径」一次裁决，本期不单方改契约。

### D14 代码结构按 07 号规范六包 + `pojo` 四子包

`controller` / `application` / `domain` / `pojo/{bo,dto,entity,vo}` / `repository` / `infrastructure`，与 prod、cred 同构，`node scripts/check-java-layering.mjs --service trade` 作为落位门禁。异常出口统一 `GlobalExceptionHandler` 把业务码映射成 HTTP 状态（`3007→422`、`3008→409`、`2002→403`、`2003→403`、`3006→404`、`5002→504`、`5003→503`），与既有服务逐字一致，避免同码不同状态。

### D15 `3008` 响应体按契约示例返回 `data: null`

契约描述写「返回原订单」、示例却是 `data: null`。选示例口径（`409 + 3008 + data: null`）：前端 `request.ts` 已把 `3008` 归为 `idempotency-conflict` 并**明确不重试、不读 `data`**，返回原单不会被任何人消费，反而多一次「重放时反序列化旧订单」的路径与泄露面。差异写进 Risks 与 `pending.md`，不改契约。

## Risks / Trade-offs

- **卖家列表跨月扫描** → 本期月表 ≤3 张可接受；`er.md`/README 写明限制与正解（`seller_id` 二级路由或 ES），并加一条「月表数 >3 时告警」的待办。
- **秒杀凭证核销依赖 PROD 改动**（`D6`）→ 若 PROD 不承接，降级为「只校验 `itemId` + TTL 兜底」，只改 `SeckillVoucherPort` 适配器；**降级前必须在 `openapi.yaml` 的 `seckillVoucher` 描述留痕**，否则 900 秒内可下两单的超卖风险无人知。
- **取消不回补库存**（`P-30`）→ 演示口径必须说「取消释放托管但库存不回补，回补机制待裁」，代码里 `回补待定 P-30` 日志 + `pending.md` 双留痕，禁止写成「已回补」。
- **`REFUNDING` 成为事实终态**（`D8`）→ `er.md`/README 标注；前端只展示不驱动；退款链路由后续变更承接。
- **金额类型 `number` 与 `er.md` 冲突**（`D13`）→ 实现跟契约，`P-02` 扩为全平台口径，一次裁决后回写两处。
- **`3008` 语义与描述不一致**（`D15`）→ 选对前端无害的一侧并在 `pending.md` 记录，等契约下一次升版一并修描述。
- **pay 与 cancel 抢跑**（`D5`）→ 条件更新 + 影响行数判定，必须有一条并发用例；仅靠 `synchronized` 在多实例下会失效，故不用锁而用条件更新。
- **`er.md` 漏 `order_event`**（`D2`）→ 实现期按 `db-design` 七章补表、回写表数与 §6/§7，属本变更交付物之一，不得只建 DDL 不改文档。

## Migration Plan

1. **DDL 先行**：`V1__trade_schema.sql` 建 4 张表（本期不预建未来月表，由分表插件按 `created_at` 落地；与 `favorite` 的「预建 12 个月」不同 —— 交易月表按月自然产生，预算月表反而藏 bug）。
2. **服务上线**：端口仍 `8087`，`ready: false` 期间可部署（路由可达但标记未就绪，符合网关规格）；先在本地用 `SERVER_PORT=8087` 起，跑通 `mvn -pl services/trade -am verify`。
3. **翻转就绪**：同一提交内改 `services/gateway/src/main/resources/application.yml` 的 `ready: true` 并同步本变更的 `platform-gateway` delta；**顺序上必须先能启动再翻标记**，否则运维接口给出假就绪。
4. **回滚**：把 `ready` 翻回 `false` 并停进程即可；表与数据保留（无破坏性 DDL、无跨服务写入）。
5. **前端切换**：不属于本变更；关闭 `VITE_MSW_ENABLED` 后 `features/manage/{dashboard,orders}` 即取真实数据，联调中发现的问题按 `P-xx` 登记。

## Open Questions

- 服务费率的分品类取值表（`0.5%~1%` 区间内按品类定档）尚未定档：本期按契约区间取常量 `0.01` 并集中在单一配置项，定档后只改一处、不改契约。
- `positiveRate` 的统计窗口（全量还是近 N 条）契约未写：本期按全量已评条目计算，口径如需改为滑动窗口，属 PROD 展示侧调参，不影响本服务表结构。