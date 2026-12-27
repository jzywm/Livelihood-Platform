## ADDED Requirements

### Requirement: 商品待审核列表与审核动作

监管端 SHALL 提供商品审核页 `/supervise/items/review`，条目 MUST 同时具备页面组件映射与 `delivery:'in-scope'`；数据源 MUST 为 `GET /prod/items/review`，只回 `status=REVIEWING`，按页展示 `itemId` / `name` / `category` / `price` / `unit` / `createdAt`，空态 MUST 呈现「暂无待审核商品」。行内 MUST 提供「通过」「驳回」：通过提交 `{action:'APPROVE'}` 后状态变 `LISTED`；驳回 MUST 必填理由（≤255 字）并提交 `{action:'REJECT', reason}`，状态退回 `DRAFT`；理由为空或超长 MUST 前端拦截且服务端返回 `1002`。审核动作 MUST 只对监管角色可见可调，越权 MUST 返回 `403 + 2002`。

#### Scenario: 列表只含待审核

- **WHEN** 打开商品审核页
- **THEN** 列表只出现 `REVIEWING` 商品，已上架与已下架商品不出现

#### Scenario: 审核通过进入已上架

- **WHEN** 对某行点击「通过」
- **THEN** 提交 `{action:'APPROVE'}` 获 200，该商品状态变为 `LISTED` 并在列表中移除或标灰

#### Scenario: 驳回必须填理由

- **WHEN** 点击「驳回」但理由为空或超过 255 字
- **THEN** 前端拦截并提示，不发起请求；若绕过前端则服务端返回 `1002`

#### Scenario: 非监管角色不可见不可调

- **WHEN** 非监管角色尝试进入该页或直接调用该接口
- **THEN** 页面不渲染入口，接口返回 `403 + 2002`

#### Scenario: 空态文案

- **WHEN** 当前没有待审核商品
- **THEN** 呈现「暂无待审核商品」，不呈现空白表格

### Requirement: 证照待核验列表

监管端 SHALL 提供证照核验页 `/supervise/archives/review`，条目 MUST 同时具备页面组件映射与 `delivery:'in-scope'`；数据源 MUST 为 `GET /cred/merchants/audit?auditStatus=PENDING`，每行 MUST 带 `merchantId` / `licenseNo`（脱敏）/ `legalPerson`（脱敏）/ 品类 / 提交时间，并 MUST 复用既有证照状态徽章组件。页面 MUST NOT 展示未脱敏的执照号与法人，空态 MUST 呈现可辨识的「暂无待核验证照」而非空白表格。

#### Scenario: 只列待核验商户

- **WHEN** 打开证照核验页
- **THEN** 只出现 `auditStatus=PENDING` 的商户，已通过或已驳回的不出现

#### Scenario: 执照号与法人已脱敏

- **WHEN** 审阅任意一行
- **THEN** 执照号与法人呈脱敏形式（如 `91130100*****`、`张*`），页面文本中不含完整值

#### Scenario: 空态文案

- **WHEN** 没有待核验商户
- **THEN** 呈现「暂无待核验证照」，不呈现空白表格

### Requirement: 证照核验动作与状态迁移

证照核验 MUST 调 `POST /cred/merchants/{merchantId}/review`：通过 `{action:'APPROVE'}` 后转 `APPROVED`，驳回 `{action:'REJECT', reason}`（必填 ≤255）后转 `REJECTED`。只允许 `PENDING → APPROVED/REJECTED`；非 PENDING MUST 返回 `422 + 3007`，商户不存在 MUST 返回 `404 + 3006`，越权 MUST 返回 `403 + 2002`，理由为空或超长 MUST 返回 `1002`。成功后该行 MUST 从待核验列表移除或标为已处理，MUST NOT 保持可再次核验。

#### Scenario: 核验通过

- **WHEN** 对某行点击「通过」
- **THEN** 提交 200，该商户 `auditStatus` 变为 `APPROVED`，行从待核验列表移除

#### Scenario: 驳回必须填理由

- **WHEN** 点击「驳回」但理由为空或超过 255 字
- **THEN** 前端拦截；绕过前端时服务端返回 `1002` 且状态不变

#### Scenario: 非待核验状态不可再审

- **WHEN** 对非 `PENDING` 的商户执行核验
- **THEN** 返回 `422 + 3007`，状态不变

#### Scenario: 越权不可调用

- **WHEN** 非监管角色直接调用核验接口
- **THEN** 返回 `403 + 2002`，不产生任何状态变更

## MODIFIED Requirements

### Requirement: 全量档案核验列表

核验页 SHALL 按行业、证照状态与关键词筛选并分页；证照临期或过期 MUST 以状态徽章呈现，异常 MUST 以标签附带；行点击 SHALL 打开档案抽屉。既有 `certStatus` 筛选表示证照有效性，与核验状态是两个维度，MUST NOT 混用；核验状态筛选 MUST 由独立参数承载。

#### Scenario: 临期证照可辨识

- **WHEN** 某商户证照状态为临期
- **THEN** 该行以临期语义徽章呈现，并附异常标签

#### Scenario: 筛选组合生效

- **WHEN** 同时选择行业与证照状态
- **THEN** 两个条件同时生效，页码重置为第一页

### Requirement: 监管越权分层与整页拦截分离

监管角色进入上述六页 MUST 放行；单条或单区域数据受限时 MUST 只在该区域呈现受限表达，MUST NOT 将整页替换为无权限态；服务端拒绝 MUST 被如实呈现，MUST NOT 由前端拦截替代。

#### Scenario: 单条受限不整页拦截

- **WHEN** 某条流水因数据分级不可见
- **THEN** 页面其余内容正常渲染，该条呈现受限表达

#### Scenario: 服务端拒绝可追溯

- **WHEN** 服务端返回无权限
- **THEN** 呈现可追溯的拒绝原因与 traceId，MUST NOT 静默吞掉
