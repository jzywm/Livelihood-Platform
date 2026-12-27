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
