# Spec Delta

## MODIFIED Requirements

### Requirement: 买家实时位置授权与送达即切断

`GET /delivery/orders/{orderId}/rider-location` MUST 仅对本单买家返回，非本单买家 MUST 返回 `403 + 2002`。订单 MUST 处于 `DELIVERING`，否则 MUST 返回 `422 + 3007` 且 `reason=LOCATION_NOT_VISIBLE`。配送中响应 MUST 同时返回骑手经纬度、收货点 `dropoff{detail,lng,lat}` 与骑手到收货点的直线距离 `distanceMeters`（整数米，Haversine）；订单离开 `DELIVERING`（含送达、取消）后 MUST 不再返回任何位置、收货点或距离。

#### Scenario: 配送中买家可见

- **WHEN** 本单买家在订单 `DELIVERING` 时查询实时位置
- **THEN** 返回骑手当前经纬度、更新时间、收货点与 `distanceMeters`，且 `distanceMeters` 与按两点经纬度重算的 Haversine 距离相差不超过 1 米

#### Scenario: 距离为零

- **WHEN** 骑手位置与收货点经纬度相同
- **THEN** 返回 `distanceMeters=0`，不返回错误

#### Scenario: 非本单买家不可见

- **WHEN** 其他账号查询他人订单的实时位置
- **THEN** 返回 `403 + 2002`，响应不含经纬度、收货点或距离

#### Scenario: 送达后立即切断

- **WHEN** 订单被置为 `DELIVERED` 后买家再次查询实时位置
- **THEN** 返回 `422 + 3007` 且 `reason=LOCATION_NOT_VISIBLE`，响应不含最后一次位置、收货点或距离

#### Scenario: 取消后不可见

- **WHEN** 订单被取消后查询实时位置
- **THEN** 返回 `422 + 3007`，不返回位置、收货点或距离