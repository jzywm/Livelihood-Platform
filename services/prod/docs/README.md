# 商品服务（PROD · Product）

> 微服务说明文档 · 依据《产品需求文档》（PRD v2.3）与《产品设计文档》（PDD v1.0（基线））编写
> 本文档用于明确该微服务的**功能与质量基线**，支持后续扩展开发。功能口径以 PDD §5.8 / §6.4.7 为准，需求口径以 PRD §5.10（T 组，T1 选品广场）为准。

## 1. 服务概述

- **服务标识**：`prod`（商品服务）
- **服务定位**：商品上架审核、选品广场检索与商品透明详情，支撑「全产业选品透明」。
- **对应模块**：T1 选品广场（T-02 / T-03 / T-04 / T-21 采购决策辅助）。
- **里程碑**：M2（设计先行，交付后置）。
- **实现载体 / 技术栈**：Java 17 + Spring Boot 3.5（模块化单体）。
- **三端分布**：消费端（选品）· 经营端（采购 / 上架）· 监管端（交易合规监控）。
- **依赖服务 / 外部依赖**：TRACE（批次 / 资质关联）、CRED（供应商信用）、AICORE（图像 / OCR）。
- **核心状态机**：商品（草稿 → 待审核 → 已上架 ⇄ 下架；异常强制下架；审核驳回退回草稿，不新增终态值）。

## 2. 背景条件

- **需求背景（解决什么问题）**：采购方「不知道进什么货、选哪家供应商」（经营端 #8），供应商「好货无人知」（经营端 #6）。选品广场把供应商信用 / 溯源 / 价格集中展示，降低选品决策成本。
- **前置条件（本服务运行前提）**：
  - 供应商已入驻，关联批次与检测报告齐全。
- **平台红线约束（本服务需强落地）**：
  - R-08 轻资产原则——只做撮合，**不代下单、不代定价、无包赚承诺**；
  - R-09 强监管品类仅信息撮合，不替代行政许可；
  - 无竞价广告 / 隐性扣费（P-01）。
- **里程碑边界**：M2 交付；商品资质临期 / 投诉激增强制下架。

## 3. 主要功能

### 3.1 商品上架审核与批次关联

商品关联资质 / 批号 / 检测报告上架，平台校验后审核，全程留痕；资质 / 报告过期拒绝上架（3003），异常强制下架并通知。

### 3.2 跨行业选品广场

按行业 / 品类组织商品浏览，支持信用 / 溯源完整 / 价格 / 距地筛选，衔接担保下单（T-11）。

### 3.3 商品透明详情页与供应商主页

详情页聚合来源 / 批次 / 检测 / 信用 / 价格 / 溯源码；供应商主页聚合资质与信用构成；资质临期展示风险提示，投诉入口关联 D-02。

### 3.4 采购决策辅助

采购需求描述 → 候选收敛 → 供应商横向对比 → 收藏 / 询价，只做撮合不代下单、排序非竞价、价格透明。

## 4. 非功能性需求要求

### 4.1 全平台通用基线（所有服务共同遵守）

- **规模**：覆盖 ≈840 万；注册 ≥600 万、MAU ≥200 万、商户/机构 ≥10 万、DAU 峰值 ≈120 万。
- **性能**：核心读首屏 P95 ≤2s；核心写 P95 ≤3s；API P95 ≤500ms / P99 ≤1s。
- **可用性分级 SLO**：L1 ≥99.95% / L2 ≥99.9% / L3 ≥99.5%。
- **容灾**：同城双活 + 异地灾备，RPO ≤15min、RTO ≤30min（L1）。
- **安全**：等保三级 + OWASP ASVS L2；TLS 1.2+；密钥 KMS/HSM。
- **数据**：审计日志 ≥6 个月；存证只增不改。

### 4.2 本服务专项要求

- **可用性等级：L2（≥99.9%）**——选品检索属 L2 覆盖对象。
- **检索性能**：检索走 **MySQL 近似检索**（`item` 既有索引 `idx_category_status`），不建独立检索引擎；待量级阈值（单表 >2000 万行 / >20GB）触发后另立变更（M2 不建，D4）。
- **UX 基线**：商品上架录入 ≤1 分钟（扫码 / 拍照 + OCR）；商品透明信息一步可查。
- **合规**：强监管品类仅信息撮合；资质临期 / 投诉激增强制下架；排序非竞价、价格透明（R-08/R-09/P-01）。

## 5. 参考文档

- 《产品需求文档》PRD §2 背景与目标、§3.4 红线、§5.10（T 组）、§7 非功能需求
- 《产品设计文档》PDD §2.4 模块与服务映射、§5.8 商品服务、§6.4.7 接口清单、§8 非功能设计
- 《微服务边界与职责基准》SSOT v1.6 §2.8（商品服务边界卡）；《高并发架构演进设计》v1.0 §2（分库分表/分布式 ID 平台策略）
- 接口文档（**唯一可手改源**）：`services/prod/docs/openapi.yaml`（OpenAPI 3.0.3，v1.5.0，前端接口 20 个；公共组件引用 `services/_common/openapi.yaml`，勿复制内联；数据源与强制下架事件见文末 x-external-interfaces 附录）；**服务端间进向接口（`x-external-interfaces` 的 `endpoints`）现为 3 条**：① `POST /prod/internal/seckill/vouchers/{voucher}/consume`（秒杀凭证核销，**C-18**）、② `GET /prod/internal/suppliers/{supplierId}/account`（卖家账户权威映射读，**C-19**）、③ `GET /prod/internal/suppliers/{supplierId}/pickup`（供应商取货点读取，**C-21**，2026-12-05 新增，只读）；三条均不进公开 `paths`、不计入 20 个公开 operation，经网关 `/api/v1/prod/internal/**` 恒 `404 + 3006`
- **契约版本**：v1.5.0（2026-12-21 升版：新增只读 `GET /prod/suppliers/mine`、`GET /prod/items/review` 两个公开 operation，公开 operation 18 → 20，纯增量；此前 2026-11-30 升版：秒杀扣减补可选 `Idempotency-Key` 请求头——本文件 `components.parameters.SeckillIdempotencyKey`，`required: false`，键作用域 `actId + accountId`、重放同键 MUST NOT 二次扣减；与上架受理去重的 `Idempotency-Key` 分开定义，纯增量）；**接口数**：20 个（按 operation 计，不含 x-external-interfaces 附录）；**2026-12-05 `wire-trade-delivery` 只动服务端间面与表列**——`x-external-interfaces` 新增第 3 条取货点内部读（C-21）、`supplier_binding` 追加取货点三列（V4 迁移），**公开 operation 数与 `info.version` 均不变（当时仍 18 个 / 1.4.0）**
- **PROD-11 的 M1 例外说明**：20 个前端接口中除 PROD-11 外均为 M2 占位，唯 `GET /prod/items/recommended`（PROD-11）按 2026-11-16 用户裁决纳入首页 G-03 的 M1 范围——**契约先行、前端按本契约 mock，服务端实现仍随 M2 交付**（交付后前端只切数据源、页面结构不变）；该例外不改变本服务「M2 交付」的里程碑口径。
- 数据库设计说明书（ER + 分库分表 + 数据字典 + 表设计）：`services/prod/docs/er.md`（商品域 **7 表**——`item` / `sku` / `favorite` / `inquiry` / `seckill_activity` / `seckill_sku` / `supplier_binding`，M2 设计先行；秒杀两表按 **D22 活动库存独立分配**落独立账本 `seckill_sku.stock`、均不分片，一人一单走 Redis `SETNX` **不建用户购买记录表**；`supplier_binding` 为**账户 → 供应商多对一绑定**（`account_id` PK + 普通索引 `idx_supplier_id`，`ACTIVE`/`DISABLED`）、不分片，供应商归属按 `X-User-Id → supplier_binding.supplier_id` 解析，替代已裁剪的 TRACE 归属（**C-09 已废弃**，`prod.force_delist` 消费 **C-12 已废弃**、本变更不实现）；**`supplier_binding` 追加取货点三列** `pickup_detail varchar(200)` / `pickup_lng decimal(10,6)` / `pickup_lat decimal(10,6)`（**V4 迁移追加、三列全部可空、先加列不回填**，「未登记即空、不得占位」，三列齐备才算已登记、部分登记按未登记处理；口径 **C-21 / D1**，配合服务端间只读 `GET /prod/internal/suppliers/{supplierId}/pickup`）；`favorite` 按月分表；商品库存**已裁决落 `sku` 表**（列与索引见 er.md §6/§7；er.md §5.7 待标定项已裁决落表）；对齐 openapi.yaml v1.5.0、er.md v1.4 与《高并发架构演进设计》v1.0 §2）
- Apifox 导入产物（**自动生成，禁止手改**）：`services/prod/docs/openapi.apifox.json`
