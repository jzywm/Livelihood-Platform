# Tasks

## 1. 脚手架与落位

- [x] 1.1 在 `services/trade/pom.xml` 补齐依赖（`msz-common`、MyBatis-Plus、MySQL 驱动、Flyway、spring-data-redis、wiremock/spring-boot-test），并确认不引入其他关系库引擎；验证 `mvn -q -B -pl services/trade -am compile` 退出码 0。
- [x] 1.2 按 07 号规范建六包骨架 `controller` / `application` / `domain` / `pojo/{bo,dto,entity,vo}` / `repository` / `infrastructure`（每包带 `package-info.java`）；验证 `node scripts/check-java-layering.mjs --service trade` 报告 0 违规。
- [x] 1.3 配 `services/trade/src/main/resources/application.yml`（`SERVER_PORT:8087`、数据源、Redis、`trade.internal-token`、`trade.fee-rate` 单一常量、各出向 base URL 与超时）并补 `services/trade/.env.example`；验证 `SERVER_PORT=8087` 起服务后 `GET /health` 返回 200，且 `Select-String -Path services\trade\.env.example -Pattern '^SERVER_PORT=8087'` 命中。
- [x] 1.4 在 `docs/联调口径/env.md` 登记本服务新增的 `E-xx`（出向地址、内部 Token、读超时、幂等 TTL、实例/worker 标识），并在 `changelog.md` 记一行；验证 `node scripts/check-doc-consistency.mjs` 退出码 0。

## 2. 数据层

- [x] 2.1 写 `V1__trade_schema.sql` 建 `order_YYYYMM` / `escrow_YYYYMM` / `trade_review` / `order_event` 四张表，含 `uk_idem(buyer_id, idem_key)`、`uk_order(escrow.order_id)`、`uk_order_reviewer(order_id, reviewer_id)`、`idx_order_time(order_id, occurred_at)`；验证 Flyway 起服务后 `SHOW TABLES` 恰为 4 张且三条唯一键存在。
- [x] 2.2 接入 `_common` 的 `MonthlyShardingInterceptor` 与 `ShardingKey(buyer_id, created_at)`，实现按月路由；验证三条用例通过：同月落表、跨月分别落表、缺 `created_at` 抛 `400 + 1003`（不落库）。
- [x] 2.3 写实体与 Mapper（`order` / `escrow` / `trade_review` / `order_event`），金额字段一律 `BigDecimal` 存取；验证一条往返用例断言 `decimal(18,2)` 读回值未被转成 `double`。

## 3. 下单与状态机

- [x] 3.1 实现 `POST /trade/orders`：拉取 PROD 商品、算总额（起售价 × qty）、冻结托管、双层幂等（Redis + `uk_idem`）、写首条 `order_event`；验证用例覆盖「缺 `Idempotency-Key` → `400 + 1001`」「同键重放 → `409 + 3008` 且订单数仍为 1」「同键不同商品 → `409 + 3008`」。
- [x] 3.2 实现 `POST .../pay`：`PENDING_PAYMENT → PAID`、`simulated=true`、不要求幂等键、重复支付返回首次 `paidAt`；验证用例覆盖「首次支付」「重复支付 `paid_at` 不变」「`SHIPPED` 支付 → `422 + 3007`」。
- [x] 3.3 实现 `POST .../cancel` 与 `POST .../ship`：仅 `PENDING_PAYMENT` 可取消、仅 `PAID` 可发货，均走条件更新（`WHERE status = 期望旧值`，影响 0 行即 `422 + 3007`）；验证用例覆盖四条非法流转各自 3007 且状态不变。
- [x] 3.4 补并发用例：同一订单 `pay` 与 `cancel` 并发只允许一个成功，另一个 3007，且最终状态与托管状态一致；验证该用例连跑 20 次稳定通过（不靠 `synchronized`）。
- [x] 3.5 实现越权拦截（`X-User-Id`/`X-User-Role` 上下文）：详情/支付/取消仅买家、发货仅卖家、互评仅双方；验证用例覆盖「他人支付 → `403 + 2002` 且响应不含商品名与金额」「买家发货 → `403 + 2002`」。

## 4. 验收、放款与出口桩

- [x] 4.1 实现 `POST .../accept`：仅 `PENDING_ACCEPTANCE`、`X-User-Mfa` 非 `true` → `403 + 2003`；`ACCEPTED` 置 `COMPLETED` + 托管 `RELEASED` 并调用 `SplitPort`；验证用例覆盖「带 MFA 验收通过」「无 MFA 被拦且状态不变」。
- [x] 4.2 实现拒绝分支 `PARTIAL_REJECT`/`FULL_REJECT` → `REFUNDING` 并停在中态；验证用例断言状态为 `REFUNDING`、托管不变、且再次验收仍 3007。
- [x] 4.3 定义 `SplitPort` 与 `DeliveryPort` 接口并注入桩实现（记日志、返回「未执行」、不阻断主流程）；验证用例断言桩异常时下单与验收仍返回成功，且日志含 `回补待定 P-30` / `分账未执行` / `配送单未建` 三类可辨识文本。

## 5. 跨域接线

- [x] 5.1 实现 PROD 商品读客户端（`GET /prod/items/{itemId}`，读超时 2000ms）：不存在 → `404 + 3006`，超时/5xx/连不上 → `504 + 5002`（fail-closed）；验证 WireMock 用例覆盖三种状态码。
- [x] 5.2 实现 CRED 评分事件客户端（`POST /cred/score/events`，`source=TRADE`、`bizId=reviewId`）与失败降级；验证用例断言 CRED 返回 5xx 时互评仍成功、日志记录上报失败、互评行未被回滚。
- [x] 5.3 实现 PROFILE 行为事件客户端（`POST /profile/internal/events`），在下单/支付/验收三处各发一条（幂等键取业务单号）；验证用例断言三条事件幂等键互不相同、PROFILE 超时时三个接口仍返回成功。

## 6. 查询面

- [x] 6.1 实现 `GET /trade/orders`：按角色过滤（买家按 `buyer_id`、卖家按 `seller_id` 跨月合并）、`status` 筛、分页；验证用例覆盖「买家只见自己」「卖家跨两个月表合并分页正确」「非法 `status` → `400 + 1003`」。
- [x] 6.2 实现 `GET /trade/orders/{orderId}`：聚合 `{order, escrow, split}`，`split` 按契约形状回 `status=PENDING` 与计算后的 `goodsAmount`/`feeAmount`；验证用例断言三块字段齐全且金额为数值型。
- [x] 6.3 实现 `GET /trade/orders/{orderId}/events`：按 `occurredAt` 升序、含 `actorRole` 与可空 `note`、无事件回空数组；验证用例覆盖「4 条事件升序」「空数组 `200`」「无关账户 `403 + 2002`」。

## 7. 互评与评价内部读

- [x] 7.1 实现 `POST .../review`：仅 `COMPLETED`、双方各一次（`uk_order_reviewer`）、重复 3007；验证用例覆盖「首次成功」「同方第二次 3007」「未完成订单 3007」。
- [x] 7.2 实现 `GET /trade/internal/items/{itemId}/reviews`：`X-Internal-Token` 校验、`reviewCount`/`positiveRate`（0~1 四位小数字符串）/分页列表、无评价回空聚合；验证用例覆盖「有效 Token 返回聚合」「缺 Token → 401」「无评价 `reviewCount=0`」，并用一条 schema 断言证明与 PROD `ItemReviewPage` 字段名/类型逐一一致。
- [x] 7.3 验证该内部路径经网关不可达：`GET /api/v1/trade/internal/items/{id}/reviews` 返回 `404 + 3006`（网关 `internal-paths` 已含 `/api/v1/trade/internal/`），并以网关集成测试用例固化。

## 8. 秒杀凭证核销

- [x] 8.1 在 `services/prod` 增内部核销接口 `POST /prod/internal/seckill/vouchers/{voucher}/consume`（内部 Token 校验、`GETDEL` 一次性、返回 `actId`/`itemId`/`quantity`，无效或已用 → `3007`），并在 `docs/联调口径/contract.md` 登记新的 `C-xx` 口径；验证 PROD 侧用例覆盖「首次核销成功」「二次核销 3007」「缺 Token 401」。
- [x] 8.2 在 TRADE 侧定义 `SeckillVoucherPort` 并实现 `POST /trade/orders` 的三性校验（一次性 / 未过期 / 与 `itemId` 匹配，失败 `422 + 3007`）；验证用例覆盖三种失败各自 3007，且普通下单（不带 `seckillVoucher`）行为不变。
- [x] 8.3 若 PROD 侧不承接 8.1：把 `SeckillVoucherPort` 降级为「只校验 `itemId` + TTL 兜底」，并在 `services/trade/docs/openapi.yaml` 的 `seckillVoucher` 描述与 `pending.md` 双留痕；验证降级后 8.2 的一次性用例明确标记为待补，不得静默通过。
  - 结论：**不适用**——8.1 已由 PROD 承接并验收通过（C-18、E-50、网关 `/api/v1/prod/internal/` 命中即 `404+3006` 均已闭环），未走降级路径，openapi/pending 未做降级留痕。

## 9. 文档与口径收尾

- [x] 9.1 按 `db-design` 七章在 `services/trade/docs/er.md` 补 `order_event` 表（表数 7→8，含 §1 ER 图、§2 实体清单、§6 数据字典、§7 表设计说明书），并同步 `services/trade/docs/README.md` 的表数、operation 计数与实现程度表述；验证 `Select-String -Path services\trade\docs\er.md -Pattern 'order_event'` 命中 ≥1 且七章标题齐全。
- [x] 9.2 在 `docs/联调口径/pending.md` 新增 `P-xx`：普通库存不扣减（`D7`）、DELIVERY 建单契约缺口（`D9`）、超时关单与验收自动确认两个系统动作未做、退款链路未交付（`REFUNDING` 为事实终态）、卖家列表跨月扫描限制；每条给出默认取值与校验命令，并在 `README.md` 索引与 `changelog.md` 各加一行；验证 `node scripts/check-doc-consistency.mjs` 退出码 0。
- [x] 9.3 把 `services/gateway/src/main/resources/application.yml` 的 `id: trade` 就绪标记翻为 `true` 并更新注释；验证 `GET /gateway/routes`（内网来源）中 trade 条目 `ready=true`，且网关对 `/api/v1/trade/orders` 的转发用例通过。
- [x] 9.4 更新 `docs/architecture/02-架构与服务职责.md` 与 `docs/90-文件清单.md` 中 TRADE 的实现程度（骨架 → 最小实现）与 operation 计数；验证 `node scripts/check-doc-contract-status.mjs` 退出码 0。

## 10. 集成验证

- [x] 10.1 跑全量后端门禁：`mvn -q -B -pl services/trade -am verify`、`mvn -q -B -pl services/prod -am verify`（8.1 改动）、`node scripts/check-java-layering.mjs --service trade`、`node scripts/check-contract-drift.mjs`、`openspec validate --strict` 全部退出码 0，并把结果登记到 `BASELINE.md` 新一节（日期 + 环境 + 用例数 + 退出码）。
- [x] 10.2 真机联调：`SERVER_PORT=8087` 起 TRADE、关闭 `VITE_MSW_ENABLED` 起 PC，用经营端身份打开「订单处理」与「商户工作台」，验证列表/详情/时间轴取到真实数据、发货与验收两个动作可完成并在时间轴留下对应事件（截图或日志作为证据）。
  - 执行记录：TRADE 8087 + MySQL 3307 + PC 5173（MSW 关闭）已跑通；经营端 2001 登录后「商户工作台」显示真实待发货/待验收计数，「订单处理」列表 5 单真实数据；UI 发货 `O-120783742087204864`、验收 `O-120783742582132736` 均成功。**详情/时间轴**以真实 API 验证（`GET .../orders/{id}` 返回 `COMPLETED + RELEASED + split`；`GET .../events` 返回 4 条升序事件），因为 PC 订单处理页未实现详情/时间轴入口（前端未交付项，见 BASELINE「已知限制」）。证据见 `BASELINE.md` §一·续·4。

## Workflow follow-up

- 本变更的 `platform-gateway` delta 需在归档时合入主规格，并复核「骨架服务」只剩 DELIVERY。
- 归档后回写 `AI_DEV_LOG/` 当日文件（产出物 + 验证证据）。
- 8.3 降级路径未走（8.1 已承接），归档前无需确认「一次性由 TTL 兜底」口径。