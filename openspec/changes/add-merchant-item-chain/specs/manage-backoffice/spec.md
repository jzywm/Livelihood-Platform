## ADDED Requirements

### Requirement: 商户入驻页

经营端 SHALL 提供挂 M-02 的商户入驻页 `/manage/onboard`，条目 MUST 同时具备页面组件映射与 `delivery:'in-scope'`，并 MUST 在「经营」分组中与商品管理同级可见。页面 MUST 复用既有抽屉/表单风格，提交成功后 MUST 呈现商户号与「待核验（PENDING）」并给出前往 `/manage/products` 的入口。MUST NOT 把入驻入口指向占位页或以「功能开发中」代替。

#### Scenario: 从经营分组进入入驻页

- **WHEN** 已实名商户账号登录 PC 并展开「经营」分组
- **THEN** 可见「商户入驻」入口，点击直达入驻页本体而非占位页

#### Scenario: 成功后跳转商品管理

- **WHEN** 入驻提交返回 200
- **THEN** 结果态提供「去上架商品」，点击进入 `/manage/products`

#### Scenario: 未实名不可提交

- **WHEN** 账号未完成实名认证
- **THEN** 页面呈现 `3001`「请先完成实名认证」，提交不产生入驻记录

### Requirement: 商品上架表单

商品页 SHALL 提供「上架商品」入口，打开后表单 MUST 严格按 `ItemCreateRequest` 九项采集：`supplierId`（必填，`^s_\w+$`，由 `GET /prod/suppliers/mine` 自动带出并只读置灰）、品类（必填，下拉）、批次号 `batchId`（必填，`^b_(\d{8})(\d{1,10})$`）、名称（必填 ≤100）、规格（≤100）、价格（必填，`^\d+(\.\d{1,2})?$`）、单位（≤20）、图片键数组、检测报告键数组。未取到绑定 MUST 禁用提交并提示。提交成功 MUST 关闭表单、刷新列表并切到「待审核」使新商品可见。

#### Scenario: 未绑定供应商禁用提交

- **WHEN** `GET /prod/suppliers/mine` 返回无绑定
- **THEN** 提交按钮不可用，页面提示当前账号未绑定供应商，不发出 `POST /prod/items`

#### Scenario: 绑定自动带出且只读

- **WHEN** 该账号存在 ACTIVE 绑定
- **THEN** `supplierId` 自动填入且不可编辑，请求体中的值与该绑定一致

#### Scenario: 批号与价格格式拦截

- **WHEN** 批号不匹配 `^b_(\d{8})(\d{1,10})$` 或价格不匹配 `^\d+(\.\d{1,2})?$`
- **THEN** 前端即拦截并提示规则，不发起提交

#### Scenario: 报告过期可读提示

- **WHEN** 提交返回 `3003`
- **THEN** 提示「检测报告已过期，请更换」并保留已填内容

#### Scenario: 上架成功后进入待审核

- **WHEN** 提交返回 200（`status=REVIEWING`）
- **THEN** 表单关闭、列表刷新、状态筛选切到「待审核」，新商品出现在列表中

#### Scenario: 空列表可直达上架

- **WHEN** 当前筛选下没有商品
- **THEN** 呈现「完成商品上架后，可在此按状态筛选、查看规格与批量下架」并提供「上架商品」直达按钮
