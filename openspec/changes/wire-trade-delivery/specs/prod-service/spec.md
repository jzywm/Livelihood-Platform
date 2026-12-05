## ADDED Requirements

### Requirement: 供应商绑定承载取货点坐标

`supplier_binding` MUST 提供取货点主数据三列：`pickup_detail`（`varchar(200)`）、`pickup_lng`（`decimal(10,6)`）、`pickup_lat`（`decimal(10,6)`），三列 MUST 允许 `NULL`（未登记即空，MUST NOT 用 `0` 或默认坐标占位）。登记由初始化/运维提供，本服务 MUST NOT 自动生成或推断坐标。

#### Scenario: 已登记取货点

- **WHEN** 运维为某供应商绑定行登记了三个字段
- **THEN** 内部读接口返回该三字段，且经纬度与登记值逐字一致

#### Scenario: 未登记取货点

- **WHEN** 供应商绑定行存在但三列为 `NULL`
- **THEN** 绑定本身 MUST 仍然有效（供应商归属解析不受影响），内部读接口返回 `pickup: null`

### Requirement: 服务端内部读返回供应商取货点

系统 SHALL 提供服务端间只读接口 `GET /prod/internal/suppliers/{supplierId}/pickup`，鉴权 MUST 使用 `X-Internal-Token`（缺失或无效返回 `401 + 2001`）。该路径 MUST NOT 进入公开 `paths`、MUST NOT 经网关暴露。

响应 MUST 为：`supplierId`、`status`（`ACTIVE` / `DISABLED`）、`pickup`（三项齐备时为对象，未登记时为 `null`）。`supplierId` 未绑定时 MUST 返回 `404 + 3006`，MUST NOT 用空对象表达。

#### Scenario: 读取已登记坐标

- **WHEN** TRADE 携带正确内部 Token 读取已登记取货点的供应商
- **THEN** 返回 `200`，`pickup` 含 `detail` / `lng` / `lat`

#### Scenario: 供应商未绑定

- **WHEN** 读取一个 `supplier_binding` 中不存在的供应商号
- **THEN** 返回 `404 + 3006`

#### Scenario: 缺少内部 Token

- **WHEN** 请求不带 `X-Internal-Token` 或值不正确
- **THEN** 返回 `401 + 2001`，MUST NOT 返回任何取货点字段