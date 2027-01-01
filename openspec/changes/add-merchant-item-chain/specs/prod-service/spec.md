## MODIFIED Requirements

### Requirement: 供应商身份与归属

PROD MUST 以自建 `supplier_binding` 表承载账户与供应商的一对一映射：`X-User-Id`（ACC 账户号）经绑定解析出 `supplier_id`，「我的商品」「询价收件箱」「下架」「审核」与上架归属校验 MUST 以该解析结果为准；绑定数据 MUST 由初始化/运维登记提供（Flyway 种子或运维脚本），本变更 MUST NOT 新增**写绑定类** operation，只读查询自身绑定的 operation MUST 允许且 MUST 只读不写；也 MUST NOT 做「首次上架自动绑定」。

#### Scenario: 我的商品按绑定隔离

- **WHEN** 供应商以 `X-User-Id` 查询 `GET /prod/items/mine`
- **THEN** 先经 `supplier_binding` 解析出 `supplier_id`，只返回该 `supplier_id` 的商品，不返回他人商品

#### Scenario: 只读查询自身绑定

- **WHEN** 供应商以 `X-User-Id` 查询 `GET /prod/suppliers/mine`
- **THEN** 经 `supplier_binding` 解析出本人 `supplier_id` 并返回，存在 ACTIVE 绑定返回 200 `{supplierId}`，无绑定或仅 DISABLED 返回 HTTP `403` + `2002`；该接口 MUST 只读，MUST NOT 因查询而新建或改写绑定行

#### Scenario: 上架归属校验

- **WHEN** 提交 `POST /prod/items`，请求体 `supplierId` 在 `supplier_binding` 查无，或已入驻但不是本账号绑定的供应商，或该账号无绑定
- **THEN** 查无该 `supplier_id` 返回 HTTP `422` + `3005`（目标不存在）；已入驻但归属不符或无绑定返回 HTTP `403` + `2002`（身份与目标不一致）；两类均不落库，`supplierId` 与绑定一致时才进入后续校验

#### Scenario: 询价收件箱按绑定隔离

- **WHEN** 供应商查询 `GET /prod/inquiries`
- **THEN** `supplier_id` 只取 `supplier_binding` 由 `X-User-Id` 解析的结果，MUST NOT 接收客户端传入的 `supplierId`，只返回该供应商收到的询价

#### Scenario: 下架与审核归属校验

- **WHEN** 对商品执行 `POST /prod/items/{itemId}/delist` 或 `POST /prod/items/{itemId}/review`
- **THEN** 仅允许操作绑定供应商名下的商品，他人商品返回 HTTP `403` + `2002`；审核另按审核角色校验

#### Scenario: 绑定一对一与登记来源

- **WHEN** 同一 `account_id` 重复登记，或账号从未登记却尝试上架
- **THEN** `account_id` 唯一键保证不产生第二行；未登记账号不自动建行、按 `403` + `2002` 拒绝上架；绑定仅由种子/运维脚本写入，不提供前端写绑定 operation

### Requirement: 商品目录读接口

PROD MUST 与 `openapi.yaml` 一致提供商品目录读接口（`GET /prod/items`、`/prod/items/mine`、`/prod/items/{itemId}`、`GET /prod/items/review`、`GET /prod/suppliers/{supplierId}`、`GET /prod/suppliers/mine`、`POST /prod/assist`），价格 MUST 以字符串小数输出、按 `decimal(18,2)` 比较，MUST NOT 代定价或自营（R-08）；`traceComplete` MUST 恒为 `false`（C-09 已废弃），`trusted` MUST 由 CRED 信用分派生（≥85 为 `true`，其余为 `false`），`qualifications` 无数据源时返回 `[]`，`traceCode` / `riskNotice` 无数据源时省略（不以 `null` 占位），`batchId` 取 `item` 存量且不校验存在性。

#### Scenario: 选品广场分页与筛选排序

- **WHEN** 携带 `page` / `pageSize` / `category` / `creditMin` / `traceFull` / `priceMin` / `priceMax` / `sortBy` / `sortOrder` / `keyword` 查询，并可选携带 `lng` / `lat`
- **THEN** 返回 `MarketPage`（元素 `MarketItem`），`pageSize` 夹紧不超过 `100`，`sortBy` 只接受 `CREDIT` / `TRACE` / `PRICE` / `PRAISE`，排序非竞价（P-01）；`traceFull=true` 按 `traceComplete` 恒 `false` 处理；有 `lng` / `lat` 时按契约以距离升序，无坐标时回默认排序；MUST NOT 新增契约外响应字段（`distanceKm` 只出现在 `/prod/assist` 的候选）

#### Scenario: 我的商品与越权拦截

- **WHEN** 供应商查询 `GET /prod/items/mine`，`status` 取值 `DRAFT` / `REVIEWING` / `LISTED` / `DELISTED` / `FORCE_DELISTED`
- **THEN** 只返回 `supplier_binding` 解析出的本人 `supplier_id` 名下商品，状态按枚举筛选；伪造他人 `supplierId` MUST 返回 `2002`（HTTP `403`）

#### Scenario: 待审核商品只由审核角色读

- **WHEN** 审核角色查询 `GET /prod/items/review`
- **THEN** 只返回 `status=REVIEWING` 的商品并按 `page` / `pageSize` 分页，条目含 `itemId` / `name` / `category` / `price` / `unit` / `createdAt`；非审核角色 MUST 返回 HTTP `403` + `2002`，MUST NOT 借该接口读到非 `REVIEWING` 商品

#### Scenario: 商品详情聚合与一屏可查

- **WHEN** 查询存在的 `itemId`
- **THEN** 返回 `item` + `supplierProfile`，含 `batchId`（`item` 表存量值，不校验存在性）/ `reportKeys` / `creditScore`；`traceCode` / `riskNotice` 无数据源，省略（不返回 `null` 占位），核心信息一屏可查（R-11）；商品不存在 MUST 返回 HTTP `404` + `3006`

#### Scenario: 供应商主页与采购决策辅助

- **WHEN** 查询 `GET /prod/suppliers/{supplierId}` 或提交 `POST /prod/assist`
- **THEN** 主页返回 `supplierProfile` / `creditDims` / `qualifications` / `items`；`qualifications` 返回空数组 `[]`（C-09 已废弃，无权威数据源），不报错、不阻断详情或列表；信用与信用构成只读 CRED，供应商归属读 `supplier_binding`，`supplierId` 在 `supplier_binding` 查无时返回 HTTP `404` + `3006`；`trusted` 按 `creditScore >= 85` 派生，`60~84` / `<60` / 无信用分（CRED `404` + `3006`）均为 `false` 且不影响列表与详情返回；决策辅助候选须在售、信用分 ≥ `80` 且溯源完整，`trustOnly=true` 只留放心供应商，候选不足时 `insufficient=true` 并给 `notice`，MUST NOT 硬凑或代定价（R-08）

## ADDED Requirements

### Requirement: 信用主体号权威映射

PROD 向 CRED 读取供应商信用分时，MUST 以 `prod.supplier_binding.cred_subject_id` 作为「供应商号 `s_*` → CRED 信用主体号」的唯一权威映射（P-66 方案②，由登记方写入）；MUST NOT 由账户号推断拼接或截取供应商号冒充主体号。解析点 `CredSubjectResolver` 对 `s_` 前缀取该供应商 ACTIVE 绑定行第一条非空 `cred_subject_id` 返回 `RESOLVED` 与该主体号，各调用面统一据此取分；无映射时保持 `UNRESOLVED` 并按无信用分降级，不伪造分数。

#### Scenario: 有映射时推荐含该商品

- **WHEN** 某供应商存在 `status='ACTIVE'` 的 `supplier_binding` 行且其 `cred_subject_id` 非空（如演示种子 `(account_id=1002, supplier_id='s_0001', status='ACTIVE') → cred_subject_id='m_2004'`），且 CRED 对应该主体号有信用分
- **THEN** `CredSubjectResolver.resolve(supplierId)` 返回 `RESOLVED` 并带有该 `cred_subject_id`，调用面按该主体号（如 `m_2004`）向 CRED 取信用分；推荐快照生成时该供应商名下在售商品按取得的分数参与筛选并入选快照（如 `creditScore=92.0`）与详情展示

#### Scenario: 无映射按无信用分降级

- **WHEN** 某供应商没有 `status='ACTIVE'` 的绑定行，或其所有 ACTIVE 绑定行的 `cred_subject_id` 为 `NULL`/空白（或仅有 `DISABLED` 绑定行带映射）
- **THEN** `CredSubjectResolver.resolve(supplierId)` 保持 `UNRESOLVED` 且 `subjectId` 为空，系统 MUST NOT 推断或拼接主体号、MUST NOT 向 CRED 发起信用分请求；该供应商的商品按「无信用分」降级（`creditScore=0` / `trusted=false`，推荐快照中因不满足信用分门槛而不入选），并记录一条含供应商号的 WARN 日志
