# Proposal

## Why

商户从入驻到上架、消费者从首页进商品详情、监管把「待审核商品」与「待核验证照」审完，这条链路目前每一段都断：

- 小程序首页「商品与秒杀」区的「商品详情」入口是置灰态（`apps/miniprogram/src/pages/home/quick-entries.ts:98-102`、`HomeBoard.vue:27`），点不进去；商品详情页本身已存在，但没有任何可点入口（`apps/miniprogram/src/router/reachability.spec.ts:344-352` 把 P-10 列为唯一允许暂缺入口的页）。
- PC 端没有商户入驻页：`registry.ts:263` 的 M-02 连 `delivery` 都没声明，页面组件也不存在。
- PC 端没有商品上架表单：`ManageProductsPage.tsx` 只有列表、状态筛选、规格库存抽屉与批量下架；全仓 `ItemCreate` / `上架商品` 零命中。
- 监管端两个审核都没有页面：`registry.ts:313` 的 R-03 同样无 `delivery`，商品审核页根本不存在。
- 后端缺三处口子：PROD 没有任何接口能列 `REVIEWING` 商品（`MarketSearchQuery.java:33` 只取 `LISTED`）、前端拿不到自己绑定的 `supplierId`；CRED 的商户核验写接口不存在（`MerchantMapper.updateAuditStatus` 有定义，全仓无调用者）。
- 演示数据也缺：`prod.supplier_binding` 里没有任何账号同时「能登录」+「有 ACTIVE 绑定」，上架提交必得 `403 + 2002`（`V3__supplier_binding_seed.sql` 四行绑定对应账号在 `acc.account` 中不存在）。

用户 2026-12-21 13:14 文字「做」确认四块全做（商户注册、商户上架、商品详情入口、两个审核端），14:59 文字「签」通过需求（`docs/requirements/35-商户商品链路与两个审核端需求.md`），15:57 就两处实施前查出的硬冲突选定「扩展 audit 接口 + 新增演示号 1005」。本 change 只做规划工件，不进入 apply。

## What Changes

按 PRD 35 §4 的 R1–R6 落成六个规格增量，另记两处经用户批准的偏差：

**R1 消费者侧入口与列表**
- 新增小程序商品列表页 `items`（`pages/item/list.vue`），数据源 `GET /prod/items/recommended`，固定 `pageSize=10`、品类限「农资/食材/全部」、`traceComplete` 恒 `false` 一律显示「溯源暂不可用」。
- 首页快捷入口「商品详情」由置灰改为可点击，跳到商品列表页；同步改 `HomeBoard.vue:27` 文案与 `reachability.spec.ts` 的 P-10 例外。
- 商品详情页数据流不动，只接列表传来的 `itemId`。

**R2 商户入驻（PC / 经营端）**
- 新增 `ManageOnboardPage`，挂 M-02 `/manage/onboard`，字段严格按 `MerchantOnboardRequest` 六项，**不得**出现商户名称、手机号、联系方式。
- 上传走三步：`POST /aicore/ocr/uploads` → 直传 `uploadUrl` → `imageKey` 原样回填；当前仍是 W154 mock 通道，真实 OSS 未接入。
- 提交 `POST /cred/merchant`，成功显示商户号与「待核验（PENDING）」；错误码 `1002/3001/3003/3008` 必须给可读中文。

**R3 商品上架（PC / 经营端）**
- `ManageProductsPage` 增「上架商品」入口与表单（九字段，严格按 `ItemCreateRequest`），`supplierId` 由 `GET /prod/suppliers/mine` 带出并置灰，未绑定则禁用提交。
- 提交 `POST /prod/items` 带 `Idempotency-Key`，返回 `{itemId, status:'REVIEWING'}`；成功刷新列表并切到「待审核」。
- 演示数据前置：`prod.supplier_binding` 补一行 `(1002, s_0001, ACTIVE)`，幂等、不删既有四行。

**R4 商品审核端（PC / 监管）**
- 新增 `SuperviseItemReviewPage` `/supervise/items/review`，数据源 `GET /prod/items/review`（仅 `REVIEWING`）。
- 行内「通过」`{action:'APPROVE'}` → `LISTED`；「驳回」必填理由 ≤255 → `DRAFT`；仅监管角色可见可调。

**R5 证照人工核验端（PC / 监管）**
- 新增 `SuperviseCertReviewPage` `/supervise/archives/review`，数据源 `GET /cred/merchants/audit?auditStatus=PENDING`。
- 通过 `POST /cred/merchants/{merchantId}/review {action:'APPROVE'}` → `APPROVED`；驳回 `{action:'REJECT', reason}` → `REJECTED`；只允许 `PENDING → APPROVED/REJECTED`，非 PENDING `422 + 3007`。

**R6 后端补口（3 个新接口 + 1 个既有接口扩展）**
- `GET /prod/suppliers/mine`：走 `SupplierBindingResolver.resolve(accountId)`，有 ACTIVE → `{supplierId}`，无 → `403 + 2002`，只读不写绑定。
- `GET /prod/items/review`：只回 `REVIEWING`、分页、仅审核角色，越权 `403 + 2002`。
- `POST /cred/merchants/{merchantId}/review`：复用 `MerchantDao.updateAuditStatus` 条件更新，0 行 → `3007`；`REJECT` 时 `reason` 必填 ≤255（缺失 `1002`）；仅审核角色；不存在 `3006`；不新增枚举值。
- `GET /cred/merchants/audit` **扩展**：新增可选参数 `auditStatus`（`PENDING/APPROVED/REJECTED/EXPIRED`，非法 `1002`），响应项补 `auditStatus` / `licenseNo`（脱敏）/ `legalPerson`（脱敏）/ `submittedAt`；不改既有 `certStatus` / `industry` / `keyword` 语义，不新建表。
- 四条都同步进各自 `services/<svc>/docs/openapi.yaml` 与 `er.md`。

**两处经用户批准的偏差（2026-12-21 15:57，PRD §8.1）**
1. 原 PRD 写的 `certStatus=PENDING` 不可实现：`CertStatus` 只有 `VALID/EXPIRING/EXPIRED/UNDER_REVIEW`，传 `PENDING` 直接 `1003`；且 `MerchantAuditItemResult` 缺 4 个字段、`MerchantDao` 无按 `audit_status` 的列表查询。故改为扩展既有 `GET /cred/merchants/audit`，R6 由三处变四处。
2. 原 PRD 想用 1002 提交新执照号产生 PENDING 商户，但 `V1__cred_schema.sql:39` 有 `UNIQUE KEY uk_account (account_id)`（一账户一商户），1002 已挂在商户 2004 上，必撞唯一键。故改为新增演示账号 1005（`MERCHANT` / `REALNAMED`），仅用于 R2 入驻与 R5 待核验数据，不动 1001/1002/1003 任何字段，不动 `cred.merchant` 既有 8 行。

**明确不做**：不做商品列表的距离与排序控件；不做下单、购物车、支付、评价提交；不加商户名称/联系方式字段；不改 `ItemStatus` / `AuditStatus` 枚举值；不接真实 OSS、不换 mock 视觉检测；不做真机验证；不碰 4.2 / 4.3 已交付证据与任何旧任务复选框。

## Capabilities

### New Capabilities

- `merchant-onboarding`: 商户入驻的表单契约、证照上传三步回流与提交结果（`PENDING` 起点与 `3001/3003/3008` 拒绝分支），以及「一账户一商户」约束下的演示账号口径。

### Modified Capabilities

- `miniprogram-consumer`: 新增商品列表页（分页、品类、溯源不可用、空态）；「页面互达」由 14 页扩到 15 页并去掉 P-10 的唯一暂缺例外。
- `manage-backoffice`: 新增商户入驻页与商品上架表单两个要求（字段、上传、提交成功态、错误映射）。
- `supervise-console`: 新增商品待审核列表与审核动作、证照待核验列表与核验动作；「全量档案核验列表」补「证照有效性 vs 核验状态」两个维度不得混用。
- `prod-service`: 「供应商身份与归属」允许新增只读的自身绑定查询（仍禁止写绑定）；「商品目录读接口」增加 `GET /prod/items/review` 并明确其只回 `REVIEWING`、仅审核角色。
- `platform-frontend-routing`: 「注册表条目声明交付归属」补「补挂到交付面的条目 MUST 同时具备组件映射与 `delivery`，不得只补其一」。

## Impact

- 代码：`apps/miniprogram/src/pages/item/list.vue`（新）、`pages/home/quick-entries.ts`、`pages/home/HomeBoard.vue`、`router/reachability.spec.ts`；`apps/pc/src/pages/ManageOnboardPage.tsx`（新）、`ManageProductsPage.tsx`、`SuperviseItemReviewPage.tsx`（新）、`SuperviseCertReviewPage.tsx`（新）、`routes/registry.ts`（M-02、R-03 与新增条目）；`services/prod`（`ItemReadController`、`SupplierController`、`SupplierBindingResolver` 复用）；`services/cred`（`MerchantController`、`MerchantAuditService`、`MerchantDao` 复用、契约与投影）。
- 接口：新增 3 条、扩展 1 条（见 What Changes），四条同步 `openapi.yaml` 与 `er.md`。
- 数据：`prod.supplier_binding` 补一行 `(1002, s_0001, ACTIVE)`；`acc.account` 新增演示号 1005（`MERCHANT` / `REALNAMED`）。两处均幂等、不删既有行、不改既有行语义。
- 文档：PRD 35（已落盘并补记 §8.1）、两个审核端与两端页面的规格增量、`design.md`、`tasks.md`。
- 测试：新增用例覆盖新接口与新页面的关键分支（各服务既有覆盖率门槛，新代码 ≥80%）；两端（H5 + 微信开发者工具）复走并落 `docs/qa/<新目录>/` 证据。
- 不影响：4.2 / 4.3 已交付证据、旧 `docs/qa/` 目录哈希、既有 9 个服务的运行实例与 5173 交付 H5、`ItemStatus` / `AuditStatus` 枚举、`merchant_id` 与 `supplier_id` 两套实体不打通的关系。
