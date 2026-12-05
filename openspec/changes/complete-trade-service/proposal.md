# Proposal

## Why

上一版提案把 TRADE 剩余工作按「全量 19 个 operation」编排，与裁剪口径冲突：`docs/adr/03-裁剪说明.md` §六明确写「trade 的 16 个里只落 9 个（退款 / 争议 / 退货 / 上门服务 / 年龄校验等不做）」，`docs/adr/11-决策记录.md` **D20** 也只认「6 个沿用 + 3 个新增」。因此本次按裁剪口径重排：**不做那 10 个 operation**，而是把裁剪版真正要求的那 9+1 个接口做实、把它们的桩与口径债收干净。

当前已交付面的真实缺口（不是"没写代码"，而是"写了但不是真的"或"和契约对不上"）：

- 下单**不采集收货信息**，而 `D26` 要求交付环节要送达买家 → 订单没有送达点；
- `/review`、`/cancel`、`/accept` **未声明幂等键**，超时重放可能双写事件或双评价（`P-43`）；
- 订单停在 `PENDING_PAYMENT` / `PENDING_ACCEPTANCE` **永不自动流转**，而 `D20` 的秒杀链路依赖「待支付态 + 超时关单」（`P-35`）；
- 取消/关单的**回补只打日志**，出口不统一（`P-30`）；
- 卖家账户靠**截 `supplierId` 尾部数字**临时换算（`P-39`），而 PROD 已有权威表 `supplier_binding`（`V3__supplier_binding_seed.sql`）却没用上；
- 详情/`split`/验收的描述与实现各说一套（`P-46`、`P-34`、`P-36`）；
- PC「订单处理」页**没有详情与时间轴入口**（`getOrdersEvents` 至今没有页面消费者）。

## What Changes

**总原则：契约先行。** 任何行为变更先改 `services/*/docs/openapi.yaml`（唯一可手改源），再改代码，最后回写文档与口径表；代码不得比契约多一个接口。

### 一、契约先行（先做，不做完不动代码）

- `services/trade/docs/openapi.yaml`：
  - `OrderCreateRequest` / `OrderDetail` 补收货人、联系电话、收货地址（`P-45`）；
  - `/review`、`/cancel`、`/accept` 三个写操作声明 `Idempotency-Key`（`P-43`）；
  - 订单详情描述改为「仅买家本人」，与 `OrderAccess` 实现对齐（`P-46`）；
  - `split` 描述改为「分账执行方随 SETTLE 裁剪移除，本域只做展示口径」（不再暗示真实分账）；
  - 验收描述补注「DELIVERY 到货回调缺失期间，`SHIPPED` 直连验收为兼容路径」（`P-34` 如实入契约）；
  - 对裁剪明确不实现的 operation（退款 / 争议 ×2 / 退货 ×3 / 上门服务 ×3 / 年龄校验）在 `x-external-interfaces` 或描述中标「裁剪版不实现」，避免下游误以为可用。
- `services/prod/docs/openapi.yaml`：新增服务端间只读接口 `GET /prod/internal/suppliers/{supplierId}/account`（内部 Token；返回 `accountId` 与 `status`，`DISABLED` 视同未绑定），供 TRADE 解析卖家账户（`P-39`）。

### 二、后端（只动 TRADE，外加 PROD 一个内部读）

- **收货信息**：`order_YYYYMM` 加三列（新增 migration，含未来月表口径）→ 下单校验并落库 → 详情回显 → 非本人 `MUST NOT` 输出（R-03）。
- **写操作幂等键**：`/review`、`/cancel`、`/accept` 校验 `Idempotency-Key`，同键重放返回首次结果，缺键 `400 + 1001`。
- **履约时效**：引入调度，`PENDING_PAYMENT` 超 15 分钟自动 `CLOSED`、`PENDING_ACCEPTANCE` 超 48h 自动 `COMPLETED` 并放款；多副本用**数据库租约**互斥（本机无 Redis，不引入该依赖）。
- **回补出口**：取消/关单的回补收敛为 `StockBackfillPort` 单一出口 + 幂等（回补机制本身仍按 `P-30` 待定，出口先落地，默认实现只记可辨识日志）。
- **卖家账户映射**：TRADE 改为查上面新增的 PROD 内部读；映射缺失 / `DISABLED` / 无法解析一律 fail-closed `504 + 5002`，MUST NOT 退回截尾数字。
- **不做的边界（如实声明，不偷偷留桩）**：普通库存不扣减（PROD 无 `sku`/`stock` 表）、秒杀活动库存不回补（PROD 无回补接口）、分账不执行（SETTLE 已裁）、配送建单不实做（DELIVERY 仅 3 个文件、无 `delivery_order` 表）。这四项的现有桩与兼容路径**保持原样并写入契约注释**，不删除也不美化。

### 三、端侧与文档

- PC「订单处理」页补订单详情与时间轴入口（消费 `trade.getOrders` / `trade.getOrdersEvents`），展示托管与 `split` 展示状态。
- `er.md`（`order` 加三列）、`README.md`、`docs/architecture/02`（补齐裁剪口径说明）、`docs/联调口径/pending.md`（`P-30`/`P-33`/`P-34`/`P-35`/`P-36`/`P-39`/`P-43`/`P-45`/`P-46`/`P-47` 回写状态与证据）、`changelog.md`、`BASELINE.md`。

## Capabilities

### New Capabilities

无——本变更不新增能力域。

### Modified Capabilities

- `trade-service`：新增「下单收货信息」「写操作幂等键」「履约时效自动流转」「卖家账户权威映射」「库存回补单一出口」「普通库存不扣减（裁剪口径）」六条要求；改写「取消与库存回补待办」与「订单状态机与非法流转拦截」两条。（退款 / 退货 / 争议 / 上门服务 / 年龄校验按裁剪口径**不进入**本变更。）

## Impact

- **服务**：`services/trade`（主体）、`services/prod`（仅新增一个内部只读接口，不改既有行为）。
- **契约**：`services/trade/docs/openapi.yaml`、`services/prod/docs/openapi.yaml`；`packages/api-client/src/generated/{trade,prod}.d.ts` 与 `src/endpoints/trade/` 需重新生成。
- **库表**：TRADE 新增一个 migration（`order_YYYYMM` 加收货三列）；**不新建** `dispute` / `return_order` / `home_service`。PROD 表结构不变（`supplier_binding` 已存在）。
- **端侧**：`apps/pc` 订单处理页；小程序端不动（其订单/评价页已有）。
- **明确不受影响**：ACC 会话链路、PROD 评价写入以外的域、DELIVERY（保持骨架，不因本变更新增实现）、既有 9 个公开 operation 的响应形状。
- **BREAKING**：下单新增必填收货信息（既有下单用法需补字段）；`/review`、`/cancel`、`/accept` 缺 `Idempotency-Key` 将从「可用」变为 `400 + 1001`。