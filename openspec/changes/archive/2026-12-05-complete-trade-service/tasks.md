# Tasks

> 按裁剪口径（`docs/adr/03-裁剪说明.md` §六 / `D20`）：只收口 **9 个公开 operation + 1 个内部读**，退款 / 退货 / 争议 / 上门服务 / 年龄校验**不做**，也不建那三张表。
> **契约先行**（design **D2**）：第 1 组先把 `openapi.yaml` 改成目标形态，后续各组照着契约实现；第 1 组完成后 `check-contract-drift` 会暂时变红，第 3~7 组落地后转绿，属预期。
> 一次交付，不设阶段开关；每组的用例随组落地，不集中到最后一组。

## 1. 契约先行

- [x] 1.1 在 `services/trade/docs/openapi.yaml` 的 `OrderCreateRequest` 与 `OrderDetail` 补 `receiverName` / `receiverPhone` / `receiverAddress`（前两者进 `required`），并在字段描述标注「R-03：地址仅买家本人可见」；验证 `grep -c "receiverAddress" services/trade/docs/openapi.yaml` ≥2 且 `node -e` 加载 YAML 无语法错误。
- [x] 1.2 在 `services/trade/docs/openapi.yaml` 为 `/review`、`/cancel`、`/accept` 三个 path 声明 `Idempotency-Key` 请求头（引用 `_common` 的既有参数定义），描述写明「同键重放返回首次结果，缺键 `400 + 1001`」；验证 `grep -n "orders/{orderId}/\(review\|cancel\|accept\)" -A 20 services/trade/docs/openapi.yaml | grep -c "Idempotency-Key"` ≥3。
- [x] 1.3 在 `services/trade/docs/openapi.yaml` 修三处描述使其与实现一致：① 订单详情改「仅买家本人」（`P-46`）；② 验收补注「DELIVERY 到货回调缺失期间 `SHIPPED` 直连验收为兼容路径，回调补齐后必须删除」（`P-34`）；③ `split` 改「展示口径：按费率计算的应分金额，执行方随 SETTLE 裁剪移除」（`P-36`/design D9）；验证三处描述命中且 `grep -c "仅买家本人"` ≥1、`grep -c "兼容路径"` ≥1、`grep -c "展示口径"` ≥1。
- [x] 1.4 在 `services/trade/docs/openapi.yaml` 的 `x-external-interfaces` 或对应 path 描述标注「裁剪版不实现」于退款、争议 ×2、退货 ×3、上门服务 ×3、年龄校验（共 10 个 operation），并注明依据 `docs/adr/03-裁剪说明.md` §六；验证 10 个 operation 各自命中「裁剪版不实现」。
- [x] 1.5 在 `services/prod/docs/openapi.yaml` 新增服务端间只读接口 `GET /prod/internal/suppliers/{supplierId}/account`（内部 Token 校验、返回 `accountId` 与 `status`、未绑定或 `DISABLED` 按 `404 + 3006` 或 `status` 表达），登记到 `x-external-interfaces`；验证契约可被 YAML 解析且 `docs/联调口径/contract.md` 新增一条 `C-xx` 登记行。
- [x] 1.6 按新契约重生成 `packages/api-client/src/generated/trade.d.ts`、`prod.d.ts` 与 `src/endpoints/trade/`、`src/endpoints/prod/`（含三个幂等 slug），并同步 `docs/接口文档汇总.md` 的 operation 计数（trade 仍 19、prod +1）；验证 `node scripts/check-contract-drift.mjs` 与 `node scripts/check-handwritten-api-types.mjs` 均退出码 0。

## 2. 数据层

- [x] 2.1 新增 `V2__trade_order_receiver.sql`：对 `order_202611` 加 `receiver_name` / `receiver_phone` / `receiver_address` 三列（`varchar`、`DEFAULT NULL` 先加列），并同步建表模板供后续月表使用；验证 `TRADE_IT_MYSQL=true` 起服务后 `SHOW COLUMNS FROM order_202611` 含三列，且既有订单行不回填、不报错。
- [x] 2.2 在同一或下一支 migration 建 `scheduled_task_lease`（任务名主键、持有者、过期时刻），供 design D4 的数据库租约使用；验证 `SHOW TABLES` 见该表且 `uk`/`pk` 如设计。
- [x] 2.3 补收货三列的实体映射与 DAO 读写，验证一条真库往返用例断言三列按原值读回（含中文地址与超长截断边界）。

## 3. 收货信息

- [x] 3.1 实现下单收货信息校验与落库：三项必填，缺失 `400 + 1001` 且不落单；验证用例覆盖「三项齐全成功」「缺任一 `1001`」「空字符串视为缺失」。
- [x] 3.2 实现详情回显与越权隔离：买家本人可见三项，非买家 `403 + 2002` 且响应不含地址与电话；验证用例覆盖两种主体，并断言序列化后 `receiverAddress` 不出现在非本人响应中。

## 4. 写操作幂等键

- [x] 4.1 为 `/review`、`/cancel`、`/accept` 接入 `Idempotency-Key` 校验（键作用域 `orderId + operation`，缺键 `400 + 1001`，同键重放返回首次结果）；验证用例覆盖「缺键 `1001`」「同键重放返回同一结果」。
- [x] 4.2 验证重放无副作用：同键重放验收后时间轴只多一条事件、托管只变更一次；重放评价后该方评价行仍为 1 条；验证用例连跑 5 次断言计数恒定。

## 5. 履约时效自动流转

- [x] 5.1 落地调度骨架：`@Scheduled` 扫描 + `scheduled_task_lease` 数据库租约（抢到才跑、跑完释放、过期可接管），并在启动类或配置装配；验证单测断言「两实例并发只有一个抢到租约」。
- [x] 5.2 实现超时关单：`PENDING_PAYMENT` 超 15 分钟条件更新为 `CLOSED`、写系统事件、调用回补出口；验证真库用例造一条过期订单，断言状态、事件、回补日志各一次。
- [x] 5.3 实现验收超期自动确认：`PENDING_ACCEPTANCE` 超 48h 条件更新为 `COMPLETED`、托管 `RELEASED`、写系统事件、触发 `SplitPort`；验证真库用例断言放款与事件各一次。
- [x] 5.4 验证不误伤与幂等：刚创建 / 刚进待验收的订单不被推进；同一订单被两个实例扫到只推进一次（条件更新影响 0 行即跳过）；验证用例覆盖这两个边界。

## 6. 库存回补出口

- [x] 6.1 定义 `StockBackfillPort` 与默认实现（记「回补待定 P-30」可辨识日志、返回未执行），在取消与超时关单两处接线，并保证同一订单只调用一次；验证用例覆盖「取消触发一次」「取消+关单只调一次」「出口抛异常取消仍成功」。
- [x] 6.2 验证不改库存：下单、支付、取消三次操作前后，PROD 库存读数与响应中的库存字段完全不变，且响应不含「已回补」字样；验证用例断言这三处的响应体与调用次数。

## 7. 卖家账户权威映射

- [x] 7.1 在 `services/prod` 实现 `GET /prod/internal/suppliers/{supplierId}/account`：内部 Token 校验、查 `supplier_binding`、只返回 `ACTIVE` 绑定的 `accountId`；**无绑定行回 `404 + 3006`，有行但 `DISABLED` 回 `200 + status=DISABLED`（保留解绑痕迹，调用方按未绑定 fail-closed）**；验证 PROD 侧用例覆盖「命中」「未绑定 404」「DISABLED 200+status」「缺 Token 401」「多 ACTIVE 取最小 + WARN」。
- [x] 7.2 TRADE 侧把卖家解析换成 `SellerAccountPort` 适配器（调 7.1，超时/5xx/无法解析一律 `504 + 5002`），删除截尾数字换算；验证用例覆盖「映射命中下单成功」「未绑定 `5002` 不落单」「映射服务超时 `5002`」，并断言任何失败路径都不会写入 `seller_id`。

## 8. 端侧

- [x] 8.1 在 `apps/pc` 的「订单处理」页补订单详情与时间轴入口（消费 `trade.getOrders` / `trade.getOrdersEvents`），详情展示收货信息、托管状态与 `split` 展示口径；验证页面用例断言列表→详情→时间轴可达且字段渲染正确。
- [x] 8.2 在详情展示系统动作的差异化文案（超时关单 / 自动确认），并断言非买家视角不渲染收货信息；验证用例覆盖两个视角。

## 9. 文档与口径

- [x] 9.1 更新 `services/trade/docs/er.md`：`order` 表补三列、说明「先加列后收紧」的迁移口径，表数仍为 4（不新建表）；验证七章标题齐全且 `grep -c "receiver_address" services/trade/docs/er.md` ≥1。
- [x] 9.2 更新 `services/trade/docs/README.md` 与 `docs/architecture/02-架构与服务职责.md`：写明裁剪口径（9+1、10 个不实现）、收货信息与幂等键已落、调度与回补出口状态；验证 `node scripts/check-doc-contract-status.mjs` 退出码 0。
- [x] 9.3 回写 `docs/联调口径/pending.md` 的 `P-30`/`P-33`/`P-34`/`P-35`/`P-36`/`P-39`/`P-43`/`P-45`/`P-46`/`P-47` 状态与证据列，并在 `changelog.md` 记一行；验证 `node scripts/check-doc-consistency.mjs` 退出码 0。
- [x] 9.4 在 `BASELINE.md` 新增一节，登记本次门禁结果（日期、环境、用例数、退出码）；验证该节可被 `Select-String -Path BASELINE.md -Pattern "complete-trade-service"` 命中。

## 10. 集成验证

- [x] 10.1 跑全量门禁：`mvn -q -B -pl services/trade -am verify`、`mvn -q -B -pl services/prod -am verify`、`TRADE_IT_MYSQL=true mvn -B -pl services/trade test`、`node scripts/check-java-layering.mjs --service trade`、`node scripts/check-contract-drift.mjs`、`openspec validate complete-trade-service --strict` 全部退出码 0。
- [x] 10.2 对 10 个已交付接口做真实请求冒烟（9 公开 + 1 内部读），每个含一条失败分支；验证 10 条响应码与关键字段记入 `BASELINE.md` 且无 `404`/`501`。
- [x] 10.3 真机联调：`SERVER_PORT=8087` 起 TRADE（PROD 用按契约返回的依赖桩），走通「下单（带收货信息）→ 支付 → 发货 → 验收 → 互评 → 时间轴」；再验证一条过期订单被自动关单（托管 `REFUNDED`）、一条超期待验收订单被自动确认（托管 `RELEASED`）；两类自动动作各断言状态、托管与 `OPERATOR` 事件。PC 侧以组件测试 + 接口真实请求双证；整链路浏览器联调需 ACC 会话栈（本地无 Redis 且 ACC 无种子账户），不跑并在 `BASELINE.md` 如实记录。

## Workflow follow-up

- 归档前把 delta 的 8 条要求合入 `openspec/specs/trade-service/spec.md`，主 spec 的 `## Purpose` 与既有 11 条不得被裁剪口径冲掉。
- 归档时复核 `docs/architecture/02`、`README.md`、`pending.md` 三处的 operation 计数与「不做清单」表述完全一致。
- 归档后回写 `AI_DEV_LOG/` 当日文件（产出物 + 验证证据）。