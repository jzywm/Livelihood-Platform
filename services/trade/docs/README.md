# 交易服务（TRADE · Trade）

> 微服务说明文档 · 依据《产品需求文档》（PRD v2.3）与《产品设计文档》（PDD v1.0（基线））编写
> 本文档用于明确该微服务的**功能与质量基线**，支持后续扩展开发。功能口径以 PDD §5.9 / §6.4.8 为准，需求口径以 PRD §5.10（T 组，T4 担保撮合 + B2C）为准。

## 1. 服务概述

- **服务标识**：`trade`（交易服务）
- **服务定位**：担保交易、货款托管、验收退款、争议仲裁与交易互评，实现「透明交易」闭环。
- **对应模块**：T4 担保撮合 + B2C 购买（T-11 / T-12 / T-14 / T-15 / T-13 / T-16 / T-20）；D-04 退货退款、T-23 上门服务、A-09 禁购下单拦截【均 §5.14】；**F-01 货源发布与司机自由接单（C05 已决策归 TRADE，M2 随交付设计接口）**。
- **里程碑**：M2（设计先行，交付后置）。
- **实现程度（2026-11-30）**：**最小实现**（不再是骨架）——契约 **19 个公开 operation**；**交付面 9 个公开 + 1 个服务端间内部读**（`GET /trade/internal/items/{itemId}/reviews`，内部读不计入 19；review 与内部评价读已随 7.1/7.2 落地）；**未实现 10 个公开 operation**（refund×1、dispute×2、return×3、home-service×3、age-check×1）。**裁剪口径即「9+1 交付、10 个不实现」**：契约保留全量 19，实现面只做本变更范围，未实现的 10 个在文档中一律标「契约有、本期不落」，不写「已交付」。已落 **6 张物理表** = 业务 **4 张**（`order_YYYYMM`/`escrow_YYYYMM` 按月分表 + `trade_review` + `order_event`）+ 基础设施 **2 张**（`scheduled_task_lease` 调度租约 + `trade_write_idempotency` 写操作幂等，**均不分片**）；**收货信息已落**（`order` 三列快照 + 下单必填 + 详情仅买家本人回显）、**写操作幂等键已落**（`/cancel`、`/accept`、`/review` 契约声明 `Idempotency-Key` + 数据库承载，无 Redis 也成立）、**调度已落**（`@Scheduled` + 数据库租约，15 分钟关单 / 48h 自动确认，`TRADE_*` 六项可配，P-35 收口），关闭/超时关单统一走 `StockBackfillPort` 单一出口（默认实现只记日志，机制仍待定 P-30；`StockBackfillOutlet` 的「同一订单只调一次」是 **JVM 内 `ConcurrentHashMap` 去重——仅单进程内有效，重启后同单可再触发，不是全局幂等**，跨进程幂等待 P-30 下沉到幂等表）。网关 `trade` 路由 `ready: true`。`REFUNDING` 为本期**事实终态**（退款链路未交付）。
- **实现载体 / 技术栈**：Java 17 + Spring Boot 3.5（模块化单体；M2 交易 / 结算按域**优先拆分独立部署**）。
- **三端分布**：消费端（担保下单 / 退款）· 经营端（采购 / 收款）· 监管端（交易合规监控 / 资金审计）。
- **未成年人保护环节**：本服务承担「未成年人交易下单拦截（A-09 校验）」；跨服务统一出口见 DASH（A-08 违规入场高频举报聚合）。
- **依赖服务 / 外部依赖**：PROD（商品）、SETTLE（分账）、支付分账通道、CRED（信用联动）。
- **核心状态机**：担保交易（待付款 → 已付款托管 → 已发货在途 → 待验收 48h → 已完成放款 + 互评；分支：拒收退款、争议仲裁、超时自动催发 / 自动确认）。

## 2. 背景条件

- **需求背景（解决什么问题）**：交易信任缺失（货款被骗、图文不符）、资金拖欠（PRD §2.1 问题 1/4）。担保托管让「先钱后货」变得有保障，是 B2B 为主、延伸 B2C 的透明交易核心。
- **前置条件（本服务运行前提）**：
  - 采购方已实名、商品在售、货款可冻结；
  - 分账产品资质已开通（M0 前置，R-14）。
- **平台红线约束（本服务需强落地）**：
  - R-01 不碰货款 = 不二清——货款托管于持牌机构（非平台账户），平台仅收服务费（成交额 0.5%~1% 分品类，费率公开）；
  - R-15 防刷单防作弊——同 IP / 设备高频、价格异常拦截；履约异常处置；
  - R-03 数据分级授权——争议仲裁结果脱敏公示。
- **里程碑边界**：M2 交付；农资 + 食材先行，B2C 购买链路与 B2B 选品采购链路同核设计。

## 3. 主要功能

> **实现口径（2026-11-30）**：本节是**功能基线**（契约与 PDD 口径）。契约 **19 个公开 operation**，**交付面 9 个公开 + 1 个服务端间内部读**（内部读**不计入 19**；**review 与内部评价读已随 7.1/7.2 落地**）：下单、模拟支付、列表、详情、取消、发货、验收、互评、时间轴 + 单品评价内部读。**未实现 10 个公开 operation**：refund×1、dispute×2、return×3、home-service×3、age-check×1（**裁剪口径：契约保留、本期不实现**）；货款托管**无真实通道**（`escrow` 只落表，`SplitPort`/`DeliveryPort` 为桩，见 P-34）；拒收后停在 `REFUNDING`（事实终态，见 §1）；**「超时未支付自动关单」与「验收超期自动确认」已交付**（§3.5、P-35），**「超时未发货自动催发」仍未实现**；库存回补只有**单一可替换出口**（`StockBackfillPort` + 默认实现只记日志），回补机制仍待定（P-30）；该出口的「同一订单只调一次」为 **JVM 内 `ConcurrentHashMap` 去重（单进程内），跨进程 / 重启后的幂等由 P-30 定档时下沉到幂等表**。

### 3.1 担保交易与货款托管

下单后货款托管于持牌机构，平台仅收服务费、不碰货款（不二清）；携带幂等键提交，重复下单 3008 幂等返回。

### 3.2 到货验收与拒收退款

收货后 48h 验收期，支持确认 / 部分 / 全额拒收；验收通过放款 + 互评，拒收退款，超期自动确认；生鲜 / 农资验收期可差异化配置。

### 3.3 争议仲裁与结果公示

验收 / 货款争议进入存证仲裁，平台给出结论并脱敏公示，计入双方信用。

### 3.4 交易互评与信用联动

交易完成双方互评，更新供应商 / 商户信用分（T-05 / A-07）；恶意差评走 D-03 申诉。

### 3.5 履约异常处置与防刷单风控

**超时未支付自动关单（15 分钟）与验收超期自动确认（48h）已交付**（2026-11-30，P-35 收口）：Spring `@Scheduled`（`fixedDelay`）+ `scheduled_task_lease` 数据库租约做多副本互斥，阈值与频率六项可配（`TRADE_PAY_TIMEOUT` / `TRADE_ACCEPTANCE_TIMEOUT` / `TRADE_SCAN_INTERVAL_MS` / `TRADE_SCAN_INITIAL_DELAY_MS` / `TRADE_SCAN_BATCH_SIZE` / `TRADE_SCAN_LEASE_TTL`），系统事件 `actor_role=OPERATOR`；关单与托管释放、自动确认与放款均在同一事务内，状态推进走条件更新、0 行即跳过。**仍未实现**：超时未发货自动催发、同 IP / 设备高频与价格异常的风控拦截留痕（R-15 口径，无前端接口）。

## 4. 非功能性需求要求

### 4.1 全平台通用基线（所有服务共同遵守）

- **规模**：覆盖 ≈840 万；注册 ≥600 万、MAU ≥200 万、商户/机构 ≥10 万、DAU 峰值 ≈120 万。
- **性能**：核心读首屏 P95 ≤2s；核心写 P95 ≤3s；API P95 ≤500ms / P99 ≤1s。
- **可用性分级 SLO**：L1 ≥99.95% / L2 ≥99.9% / L3 ≥99.5%。
- **容灾**：同城双活 + 异地灾备，RPO ≤15min、RTO ≤30min（L1）。
- **安全**：等保三级 + OWASP ASVS L2；TLS 1.2+；密钥 KMS/HSM。
- **数据**：交易流水按月分表；审计日志 ≥6 个月；存证只增不改。

### 4.2 本服务专项要求

- **可用性等级：L1（≥99.95%）**——担保交易 / 货款托管为核心链路，是 L1 停机预算与容灾覆盖对象。
- **资金一致性红线**：货款托管于持牌机构（非平台账户）；幂等键 + 超时状态机；无重复扣款 / 重复入账；每日对账 JOB 补差（与 SETTLE 联动）。
- **性能**：交易表 / 流水按月分表；M2 交易按域独立库 + 独立部署（写吞吐优先拆分）。
- **安全**：敏感操作（放款 / 退款 / 申诉）强制 MFA；防刷单风控（同 IP / 设备高频、价格异常拦截）。
- **可观测**：履约超时率、对账差异作为业务级监控指标。

## 5. 参考文档

- 《产品需求文档》PRD §2 背景与目标、§3.4 红线、§5.10（T 组）、§7 非功能需求
- 《产品设计文档》PDD §2.4 模块与服务映射、§5.9 交易服务、§6.4.8 接口清单、§8 非功能设计
- 接口文档（**唯一可手改源**）：`services/trade/docs/openapi.yaml`（OpenAPI 3.0.3，前端接口 19 个（按 operation 计）；公共组件引用 `services/_common/openapi.yaml`，勿复制内联；支付回调等服务端间接口见文末 x-external-interfaces 附录）
- **契约版本**：v1.2.0（2026-11-30 升版：`OrderCreateRequest` 补 `receiverName` / `receiverPhone` / `receiverAddress`（**三项均 `required`**，缺任一项 `400 + 1001` 且不落单）、`OrderDetail` 回显同三项（响应侧可选，历史行可空）；`/review`、`/cancel`、`/accept` 补 `Idempotency-Key` —— 三处均为 `$ref` 到 `../../_common/openapi.yaml#/components/parameters/IdempotencyKey`（`services/trade/docs/openapi.yaml:252` / `:397` / `:759`），描述写明「**必填**——同键重放返回首次结果；缺键 `400 + 1001`」；**本文件没有、也不需要新增「可选幂等键」参数组件**（早前误写的「可选幂等键参数组件」为笔误，已按实测更正，见 `docs/联调口径/pending.md` P-43）；以上均纯增量）；**接口数**：19 个（按 operation 计，不含 x-external-interfaces 附录；19 个均为**公开** operation）；**交付面 9 个公开 + 1 个服务端间内部读**（内部读不计入 19；review 与内部评价读已随 7.1/7.2 落地），**未实现 10 个公开 operation**（refund×1、dispute×2、return×3、home-service×3、age-check×1）
- 数据库设计说明书（ER + 分库分表 + 数据字典 + 表设计）：`services/trade/docs/er.md`（**v1.3**；交易域设计 **8 表**——`order`/`escrow`/`dispute`/`return_order`/`trade_review`/`home_service`/`order_event` + `split_record`〔逻辑标注，权威在 SETTLE〕，另 Redis 辅助结构；**物理表 6 张** = 业务 4（`order_YYYYMM`/`escrow_YYYYMM` 按月分表 + `trade_review` + `order_event`）+ 基础设施 2（`scheduled_task_lease`/`trade_write_idempotency`，**均不分片**）；`order` 含收货三列快照（V2，可空、仅买家本人可见）；`trade_review` 含冗余 `item_id` + `idx_item_created`；`order_event` 不分片、只增不改；`split_record` 已按 §4-C07 迁 SETTLE ⑨ 结算域、本服务只触发不落表；迁移链 V1→V2→V3→V4 与「先加列后收紧」见其 §5.6；P2 独立库第二顺位）
- 库表结构（**唯一 DDL 事实**，列/索引以它为准）：`services/trade/src/main/resources/db/migration/` 的 `V1__trade_schema.sql` ~ `V4__trade_order_receiver_all_months.sql`（V1 建 4 张业务表、只建当月月表；V2 `order_202611` 加收货三列 + 建 `scheduled_task_lease`；V3 建 `trade_write_idempotency`；V4 对已存在 `order_YYYYMM` 逐表补齐三列、**不建月表**；未来月表用 `CREATE TABLE ... LIKE order_202611` 或同款动态补齐脚本；运行期无自动 DDL）
- Apifox 导入产物（**自动生成，禁止手改**）：`services/trade/docs/openapi.apifox.json`
- 流程时序：`docs/design/diagrams/10-B2C购买流程.md`、`docs/design/diagrams/11-B2B选品采购撮合流程-T4.md`
