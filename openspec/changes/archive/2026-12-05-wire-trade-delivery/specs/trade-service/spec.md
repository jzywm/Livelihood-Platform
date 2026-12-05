## ADDED Requirements

### Requirement: 坐标齐备时下单必须创建配送单

系统 SHALL 在担保订单创建成功（订单已落库、托管已冻结）后，尝试为订单创建配送单。创建条件为：取货点坐标（PROD 内部读命中且 `pickup_detail` / `pickup_lng` / `pickup_lat` 三项齐备）与收货点坐标（下单请求携带的 `receiverLng` / `receiverLat` 成对出现）**同时**成立。

满足条件时，系统 MUST 调用 DELIVERY 的服务端内部建单接口（口径 `C-20`），并 MUST 携带内部 Token、幂等键（固定为 `trade-delivery:<orderId>`）与建单所需字段（交易单号、买家、卖家 `m_<sellerId>`、骑手账号、取货点、收货点、商品清单）。

调用成功时，系统 MUST 把响应中的配送单号写入订单的 `delivery_order_id`，且同一订单 MUST NOT 写入第二个不同的配送单号。

#### Scenario: 取货点与收货点坐标齐备

- **WHEN** 买家下单且请求带成对的 `receiverLng` / `receiverLat`，同时该商品供应商在 `supplier_binding` 中登记了取货点三字段
- **THEN** 系统在下单成功后调用一次 DELIVERY 内部建单接口，请求头含 `X-Internal-Token` 与 `Idempotency-Key: trade-delivery:<orderId>`
- **AND** 请求体含 `tradeOrderId` / `consumerId` / `merchantId` / `riderAccountId` / `merchantPickup{detail,lng,lat}` / `address{detail,lng,lat}` / `items[{itemId,qty}]`
- **AND** 订单的 `delivery_order_id` 写入返回的配送单号，订单详情可读到该值

#### Scenario: 任一坐标缺失

- **WHEN** 下单请求未带收货坐标，或该供应商未登记取货点坐标（或只登记了部分）
- **THEN** 系统 MUST NOT 调用 DELIVERY 建单接口，MUST NOT 写 `delivery_order_id`
- **AND** 订单仍 MUST 创建成功并返回 `200`，日志 MUST 记一条含缺失原因的可辨识 WARN

#### Scenario: DELIVERY 不可用

- **WHEN** 坐标齐备但 DELIVERY 返回 5xx、读超时、连接失败或响应体不可解析
- **THEN** 订单仍 MUST 创建成功，MUST NOT 回滚订单或托管，MUST NOT 伪造配送单号
- **AND** `delivery_order_id` 保持 `null`，日志 MUST 记一条含订单号与原因的 WARN

### Requirement: 订单详情必须回显配送单号

`OrderDetail` MUST 包含只读字段 `deliveryOrderId`，取订单的 `delivery_order_id`；未创建配送单时 MUST 为 `null`，MUST NOT 用交易单号或其他值替代。该字段与详情同鉴权，仅本单买家可见。

#### Scenario: 已建配送单

- **WHEN** 买家读取自己已创建配送单的订单详情
- **THEN** 响应 `deliveryOrderId` 等于 DELIVERY 返回的配送单号

#### Scenario: 未建配送单

- **WHEN** 买家读取未创建配送单的订单详情
- **THEN** 响应含 `deliveryOrderId` 且值为 `null`，MUST NOT 返回交易单号或空串

### Requirement: 下单收货坐标成对可选

`OrderCreateRequest` MUST 接受两个可选字段 `receiverLng` / `receiverLat`（经度 `-180~180`、纬度 `-90~90`，最多 6 位小数）。两者 MUST 成对出现：只传一个 MUST 返回 `400 + 1002` 且不落单；都不传 MUST 视为合法。

#### Scenario: 只传一个坐标

- **WHEN** 下单请求只带 `receiverLng` 或只带 `receiverLat`
- **THEN** 系统返回 `400 + 1002`，MUST NOT 创建订单

#### Scenario: 坐标越界

- **WHEN** `receiverLng` / `receiverLat` 超出经纬度范围
- **THEN** 系统返回 `400 + 1002`，MUST NOT 创建订单