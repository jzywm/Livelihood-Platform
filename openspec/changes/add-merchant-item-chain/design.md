# Design

## Context

本变更是对 [PRD 35 商户商品链路与两个审核端需求](../../../docs/requirements/35-商户商品链路与两个审核端需求.md)（31,272 B / 355 行，2026-12-21 用户「签」确认）的规划落地。需求方已就两处硬冲突拍板「扩 audit 接口 + 新增演示号 1005」，本文件只记录**技术决策与取舍**，不重复需求正文。

现状断点（均已按源码核实，非推测）：

1. **小程序没有商品列表页，也没有入口**。`apps/miniprogram/src/constants/quick-entries.ts:98-102` 的 `itemDetail` 为 `available:false` + `unavailableNote:'暂未开放'`；全目录 grep `itemList` **0 命中**，即路径常量与页面都要新建，不能假定已存在。
2. **PC 两端页面缺口**。`apps/pc/src/routes/registry.ts:263` 的 M-02 商户入驻、`:313` 的 R-03 证照核验都**没有 `delivery`**，也没有页面组件映射，直达只会落到唯一占位；`apps/pc/src/pages/ManageProductsPage.tsx`（301 行）只有列表、状态筛选、规格库存抽屉与批量下架，**没有任何上架表单**。
3. **证照待核验列表无数据源**。`MerchantAuditService.audit(industry, certStatus, keyword, page, pageSize, today)`（`services/cred/src/main/java/com/msz/cred/application/merchant/MerchantAuditService.java:69`）读的是 `merchant_archive`（`MerchantArchiveMapper.java:55-57`），该表**没有 `audit_status` / `legal_person` / `created_at` 列**（实体 `MerchantArchive` 12 列全列于 `pojo/entity/MerchantArchive.java:19-45`，只有 `license_json` 与 `updated_at`）；`MerchantAuditItemResult`（`pojo/bo/MerchantAuditItemResult.java:10`）只有 6 个字段。而 `CertStatus`（`domain/model/CertStatus.java:15`）取值为 `VALID / EXPIRING / EXPIRED / UNDER_REVIEW`，**没有 `PENDING`**，传 `PENDING` 走 `parseCertStatus` 非法规避不了 `1003`。
4. **数据其实已经齐了，只差暴露**。`merchant` 表有 `license_no`（L2 密文）、`legal_person`（L1 密文）、`created_at`、`audit_status`，且 `V1__cred_schema.sql:42` 已有 `KEY idx_audit (audit_status, created_at)`；`MerchantMapper.java:108` 已有带状态锁的条件更新 `WHERE merchant_id = #{merchantId} AND audit_status = #{expectedStatus}`。缺的是「按 `audit_status` 的分页查询 + 计数」与 Service/Controller 的一层薄封装。
5. **商品侧接口比预期完整**。`ItemController.java:83` 的 `POST /prod/items/{itemId}/review` **已实现**（读 `X-User-Role`，收 `action`/`reason`），`ItemReadController.java:71/100/119` 已有 `GET /prod/items`、`/mine`、`/{itemId}`。差的是「待审核列表读接口」与「本人供应商绑定读接口」。
6. **绑定的读路径已存在但没出口**。`SupplierBindingResolver.resolve(accountId)` 只认 `ACTIVE`，无行或仅 `DISABLED` → `403 + 2002`，只读不写；但没有把结果暴露给前端，上架表单无法带出 `supplierId`。

本文件引用的既有定档文档（**不重新决策**）：`docs/adr/03-裁剪说明.md` §3.1.2（本期经营/监管页落位）、`openspec/specs/prod-service/spec.md`（供应商归属、商品读接口、状态机）、`openspec/specs/cred-service` 相关 `er.md` §6（`audit_status` 与 `cert_status` 两域）、`openspec/config.yaml` 红线 R-01…R-16。

## Goals / Non-Goals

**Goals:**

1. 用**最小契约面**（3 个新接口 + 1 个扩展接口）让三块前端（小程序列表、PC 入驻与上架、两个审核页）都有真实可判定的数据源。
2. 让「证照待核验 → 通过/驳回」与「商品待审核 → 通过/驳回」两条状态迁移在**并发下也只有一次生效**，且失败码可判定。
3. 让演示链路可复现：补 1 行供应商绑定、新增 1 个演示账号，均幂等、均可单行回退，**不改既有业务数据行**。
4. 不破坏任何既有契约与既有页面：新增字段一律非必填，新增端点只增不改。

**Non-Goals:**

- 不打通 `merchant_id` ↔ `supplier_id`（入驻即自动建绑定）——本期边界，仍只由种子/运维登记写入。
- 不新增 `certStatus` 枚举值、不改变 `certStatus` 的证照有效性语义，不做 `PENDING → certStatus` 映射。
- 不接入真实 OSS 与真实视觉检测（F4 / G-1 仍开），只复用 W154 的 mock 通道。
- 不做真机验收、不做性能与容量结论（8.1/8.3 口径不受本变更影响）。
- 不动 PC 首页推荐流（`consumer-home` 已定「详情由小程序承载」）、不做个性化排序（R-07）。

## Decisions

### D1 契约面：三新增一扩展，不建表、不改既有字段语义

**选择**：新增 `GET /prod/suppliers/mine`、`GET /prod/items/review`、`POST /cred/merchants/{merchantId}/review`；扩展 `GET /cred/merchants/audit`（加可选 `auditStatus` 参数 + 响应补 4 字段）。无 DDL 变更。

**为什么选它**：

- 三处都是**纯读侧缺口或已有能力的一层薄封装**。商品审核动作（`ItemController.java:83`）与证照条件更新（`MerchantMapper.java:108`）都已存在，重建一套只会制造第二条真相。
- `GET /prod/items/review` 不能复用 `GET /prod/items`：广场读接口按 `LISTED` 过滤（`MarketSearchQuery.java:33`）、按 `P-01` 非竞价口径设计、且不校验审核角色；复用会把未上架商品暴露给任意角色，直接违反越权分层。
- 扩展而非新建 audit 端点：既有端点已有 `Page` / `PageSize` / `industry` / `certStatus` / `keyword` 五个维度，新建专用端点会让筛选能力与分页口径出现两套（见 D2）。

**备选与否决**：

- 前端直查 `GET /prod/items` 再按状态过滤 → 越权泄漏 + 分页失效，否。
- 为「待审核」单独建一张 `item_review` 表 → 与既有状态机重复，且 `item.status` 已是唯一真相，否。
- 只给前端读库/直连 MySQL → 绕过网关鉴权，否。

### D2 证照待核验列表：扩 `GET /cred/merchants/audit`，而不是新建接口或直插假数据

**选择**：`auditStatus` 存在时，查询改走 `merchant` 表（新增 Mapper 方法：按 `audit_status` 分页 + 计数，命中既有 `idx_audit`），解密后经 `MaskingPolicy` 输出脱敏值；`auditStatus` 缺省时保持现路径（`merchant_archive`）**原样不变**，两条路径共用一个投影 record。

**为什么选它**（四条证据，均为实测）：

1. `CertStatus` 四值无 `PENDING`，`parseCertStatus` 非法值直接 `1003`——所以「用现有 `certStatus` 参数表达核验状态」在类型层面就不成立（`CertStatus.java:15`、`MerchantAuditService.java:71`）。
2. `merchant_archive` **没有** `audit_status` / `legal_person` / 明文执照号 / `created_at`，无法在现查询上加过滤或加字段（`MerchantArchive.java:19-45`、`MerchantArchiveMapper.java:55-74`）。
3. `merchant` 表四列齐全且 `idx_audit (audit_status, created_at)` 已在 DDL 中，按核验状态分页是**索引已就绪**的查询（`V1__cred_schema.sql:42`）。
4. 脱敏有唯一出处 `MaskingPolicy.maskCredentialNo` / `maskName`（`domain/service/MaskingPolicy.java:36/61`），`MerchantArchiveQueryService.java:79-86` 已示范「快照缺失时回落 `merchant.license_no` 脱敏」的写法——不需要新造遮蔽规则。

**为什么不分叉到新端点**：既有端点的 `industry` / `keyword` / 分页语义与监管端筛选栏一一对应；新建端点等于把同一张列表的筛选能力复制两份，后续每加一个维度要改两处。

**备选与否决**：

- 新建 `GET /cred/merchants/reviews` 专用端点 → 两套筛选/分页口径，否。
- 演示数据直插一条 `PENDING` 商户行 → 伪数据，绕开 `MerchantOnboardService`，验收会变成验假数据，否。
- R5 本期不做 → 用户 2026-12-21 13:14「做」已明确两个审核页都做，否。

**实现约束**（写进 tasks 而非 spec）：新字段在 openapi 中**非必填**（不破坏既有消费方），但 `auditStatus=PENDING` 场景 MUST 全部返回；两路径用同一 `MerchantAuditItemResult` 投影，MUST NOT 让前端感知数据源差异。

### D3 `certStatus` 与 `auditStatus` 是两个域，禁止互相映射

**选择**：`certStatus` 继续表示证照有效性（有效/临期/过期/审核中）；`auditStatus` 表示入驻核验状态（`PENDING/APPROVED/REJECTED`）。前端两个筛选各自独立，MUST NOT 用一个的值去推另一个。

**为什么**：`er.md` 已把两列分属两个枚举（`AuditStatus` 注释明确 `certificate.audit_status` 另有 `EXPIRED` 值，`domain/model/AuditStatus.java:9-27`）；把 `UNDER_REVIEW` 当 `PENDING` 会让「证照有效但在核验」与「核验未开始」混为一谈，直接导致误放行或误驳回。

**备选**：给 `CertStatus` 加 `PENDING` 值 → 改既有枚举语义、波及 4 个既有调用点与契约枚举，否。

### D4 供应商身份：新增只读 `GET /prod/suppliers/mine`，仍不做入驻即绑定

**选择**：新端点直接复用 `SupplierBindingResolver.resolve(accountId)`，有 `ACTIVE` 绑定返回 `{supplierId}`，否则 `403 + 2002`，只读不写。

**为什么选它**：上架表单必须带出**本人**的 `supplierId`，否则 `POST /prod/items` 的归属校验（PRD 35 §4 R3-3 的 `2002`）必然失败；而绑定行的写入路径本期仍是种子/运维（PRD 35 §7），所以只能提供只读出口。

**备选与否决**：

- 前端硬填 `s_0001` → 等于让前端伪造归属，且换账号即错，否。
- 从 `GET /prod/items/mine` 反推 → 新供应商没有商品时反推不出，且会随商品清空而丢失身份，否。
- 入驻成功即自动建绑定 → 改业务语义（`prod-service` spec 明确禁止自动绑定），超出本变更范围，否。

### D5 演示数据：新增账号 1005 + 补一行绑定，都不碰既有行

**选择**：`acc.account` 新增 `1005 / MERCHANT / REALNAMED`；`prod.supplier_binding` 补 `(1002, s_0001, ACTIVE)`，幂等 `ON DUPLICATE KEY UPDATE account_id = account_id`。

**为什么不用 1002 提交新执照号**：`V1__cred_schema.sql:39` 的 `uk_account` 让一个账号只能有一个商户，1002 已挂 2004，`MerchantOnboardService` 只校验 `selectByLicenseNoHash`（→`3008`）**没有账户重复校验**，所以 1002 再提交只会撞唯一键，**永远产生不了 `PENDING` 行**——R5 的待核验列表就永远空。

**为什么补 1002 的绑定而不改 1002 其他数据**：新增账号是数据增量，补一行绑定也是数据增量；既有 8 行 `cred.merchant`、既有 4 行绑定（含 `100004 DISABLED` 解绑留痕样本）一律不动，保证可单行回退。

**备选与否决**：直插一条 `PENDING` 商户行（伪数据，否）；复用 1001/1003（身份角色不符，否）；把 2004 改回 `PENDING`（改既有数据、破坏 AC-34「旧证据不变」，否）。

### D6 幂等：前端照带 `Idempotency-Key`，真实幂等由唯一键兜底

**选择**：入驻与上架两个提交都带 `Idempotency-Key`。prod 侧有幂等账本（`services/prod/docs/openapi.yaml:52`），cred 侧**没有**（`IdempotencyExecutor` 只服务 `ScoreEventService`，`POST /cred/merchant` 的 openapi 无该头），因此 cred 的重复提交由 `uk_license_no`（`V1__cred_schema.sql:40`）+ `3008` 兜底。

**为什么**：不改 cred 的幂等基础设施（需要新表 + 迁移，属独立变更），同时保证用户重复点提交不会产生第二行——结果仍然可判定（`3008`），符合 AC-13。

**备选**：为 cred 新建幂等表 → 超范围，否；前端只做按钮禁用 → 断网重试仍会重复，否。

### D7 上传通道：复用 W154 mock 三步，不改守卫、不宣称真实 OSS

**选择**：`POST /aicore/ocr/uploads` 取 `{imageKey, uploadUrl}` → 直传 → `imageKey` 原样回填。W154 的 loopback 守卫（`services/aicore/src/aicore/core/config.py:743-759`）作为已批准方案 A 的组成部分**不改**。

**为什么**：改守卫要连带改测试、重跑 W154 证据，且解决不了浏览器解析容器服务名的问题（8.3b 已实测）；本变更只需要「有可用的对象键回流」，真实 OSS 接入是 F4 / G-1 的独立跟踪项。

**边界**（交付物与证据必须逐字带上）：mock 通道 + 本地替身对象存储、真实 OSS 未接入（F4 / G-1 仍开）、真实视觉检测未接入、识别值为 mock 哈希模拟值、不做准确性评价。

### D8 审核动作：条件更新保证一次生效

**选择**：证照核验复用 `MerchantMapper.java:108` 的条件更新（`WHERE audit_status = 'PENDING'`，0 行 → `3007`）；商品核验走既有 `ItemReviewFlow` 状态机（只 `REVIEWING` 可审）。

**为什么**：两个审核员同时点「通过」时，「先查后写」会让后到者覆盖先到者（同一单据被审两次、时间戳与审核人被改写）；把期望状态写进 `WHERE` 后，后到者命中 0 行，天然只生效一次，且错误码可判定。

**备选**：应用层加分布式锁 → 引入 Redis 依赖与超时处理，收益低于数据库条件更新，否。

### D9 前端交付面：两处补挂 + 一个新编号，两件必须齐

**选择**：M-02（`registry.ts:263`）与 R-03（`:313`）补 `delivery:'in-scope'` **并**落地页面组件映射；商品审核页新编号 **R-23**（path `/supervise/items/review`）。

**为什么用 R-23**：监管组既有编号止于 `R-22`（`:333`，D31 新增），`R-08` 已删除并入 `R-07`（`:317` 注释与编号断档），复用空号会让历史文档的 `R-08` 指错对象；经营段已到 `M-41`，商品审核属监管域，不复用 M 段。补挂必须「组件 + `delivery`」两件齐，这是 `platform-frontend-routing` spec 已有的硬约束，只补其一会让直达落到占位却显示「已交付」。

**备选**：复用 R-03 页内加 Tab → 两个列表的权限与分页口径不同（证照按诚信库、商品按商品状态机），塞进一页会让越权边界模糊，否。

### D10 小程序列表页：页面、路径常量、`pages.json` 三者都要新建

**选择**：新增 `apps/miniprogram/src/pages/item/list.vue`；新增 `PAGE_PATHS.itemList` 常量与 `pages.json` 条目；`quick-entries.ts:98-102` 改 `available:true` + `path: PAGE_PATHS.itemList`；同步改 `HomeBoard.vue:27` 文案与 `router/reachability.spec.ts:344-352` 的 P-10 例外。

**为什么强调「必须新建」**：grep `itemList` 全仓 **0 命中**，任何「常量已存在、只需改值」的假设都会让任务在第 1 步就失败；且 `reachability.spec.ts` 的页面清单是硬编码的 14 页事实，不改成 15 页会让既有测试拦下新增页面（spec 已改为 15 页）。`detail.vue` 的数据流不动，只接 `itemId`，避免把「入口缺失」与「详情页缺陷」两件事混在一起。

### D11 读接口路径歧义：`/prod/items/review` 与 `/{itemId}` 同前缀

**选择**：`/review` 声明在 `ItemReadController` 的 `/{itemId}` **之前**并加注释，同时补一条单测断言 `GET /prod/items/review` 不落到详情处理。

**为什么**：Spring MVC 字面量优先于模板匹配，运行期通常正确，但这条依赖是隐式的；一旦有人调换方法顺序或给 `{itemId}` 加正则约束，`review` 就可能被当成商品号解析成 `404/3006`，症状极难定位。

## Risks / Trade-offs

- **数据源分叉**：同一端点带/不带 `auditStatus` 走两张表，字段完备性不同（`merchant_archive` 侧缺 4 字段）。缓解：同一投影 record、新字段非必填、前端只在 `PENDING` 列表使用新字段；不为「补齐 archive 侧」做 DDL 变更。
- **既有内存扫描缺口**：`certStatus` 过滤走 `CERT_STATUS_SCAN_LIMIT` 内存扫描（`MerchantAuditService.java:90-101`），数据量增大后会漏项。本变更**不改**该行为（避免混入无关回归），作为遗留项记录。
- **演示账号是数据增量**：重放种子需幂等，否则唯一键会报错。缓解：两条前置均用 `ON DUPLICATE KEY` 语义。
- **mock 存储重启即丢**：证据必须在同一窗口内采完，报告中不得出现「真实 OSS 已验证」。
- **PC 端首次引入两处表单**：校验、样式、错误映射都要从零写，工作量集中在 `ManageOnboardPage` 与上架抽屉；任务拆分按「先可用、再齐全」两步，避免一次交付过大。
- **新增字段非必填的代价**：消费方可能忽略新字段；用 AC-26 逐字段判定（缺字段或未脱敏即不通过）来兜住。
- **审核动作绕过前端**：拦截只在服务端算数（`1002` / `2002` / `3007`），前端拦截只是体验，验收必须以服务端响应为准。

## Migration Plan

无 DDL 变更，全部为增量。执行顺序：

1. **数据前置（幂等、可单行回退）**：补 `prod.supplier_binding (1002, s_0001, ACTIVE)`；新增 `acc.account 1005`（`MERCHANT / REALNAMED`）。不动既有 8 行商户与 4 行绑定。
2. **契约先行**：`services/cred/docs/openapi.yaml` 加 `auditStatus` 参数与 4 个响应字段、加 `/cred/merchants/{merchantId}/review`；`services/prod/docs/openapi.yaml` 加 `/prod/suppliers/mine`、`/prod/items/review`；同步 `er.md` 说明。校验 `openspec validate --all --strict`。
3. **后端实现**：cred 2 处（audit 扩展、review 动作）、prod 2 处（suppliers/mine、items/review）。单测 + 新增代码覆盖率 ≥80%。
4. **前端**：小程序 1 页 + 常量 + `pages.json` + 入口 + 可达性用例；PC 入驻页、上架表单、两个审核页 + 注册表补挂。
5. **两端走查与证据**：小程序（开发者工具 + automator）与 PC 两端各一套证据 + `SHA256SUMS`，最后跑 `check-doc-consistency`。

**回滚**：接口全部为新增或可选参数，前端删除路由条目即不可达；数据只增两行，删除单行即回退，不影响既有行；无 DDL，无需降级脚本。

## Open Questions

1. **1005 演示账号的落地载体**：扩展 `scripts/seed-demo-data.mjs`，还是独立幂等脚本/`V*.sql`？两种都满足「不改既有行」，申请实现时按现有种子脚本风格就近选择。
2. **品类取值口径**：`category` 在种子与 `merchant` 行里已见中文值（如「餐饮」），但小程序筛选固定「农资/食材/全部」——实现时需按 `prod` 侧真实存储值核对一次，不得凭 PRD 文案假定。
3. **商品审核页的侧栏归属**：编入「监管」组、顺序号与是否加 `assistantWhitelist`，建议与 R-02 同级处理；若与导航规范冲突，以导航规范为准。
4. **`GET /prod/items/review` 的排序**：PRD 未固定，建议 `createdAt` 升序（先提先审）；实现时若无异议即按此落地。
