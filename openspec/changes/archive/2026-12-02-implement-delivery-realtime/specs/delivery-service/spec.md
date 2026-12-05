# Spec Delta

## Purpose

让「同城即时配送」在平台上有一条可验证的真实链路：配送单可由交易域内部建单，骑手位置心跳同时更新实时位置与轨迹存证，买家在配送中按 R-03 授权可见、送达即切断，骑手上报取货/送达时受围栏约束，全链路留痕可复核。

## ADDED Requirements

### Requirement: 内部建单与幂等

服务 SHALL 提供 `POST /delivery/internal/orders` 供服务端建单，MUST 校验内部凭证与 `Idempotency-Key` 请求头。同一 `tradeOrderId` 重复提交 MUST 返回首次结果、MUST NOT 产生第二张配送单。取货点与收货点坐标 MUST 必填，缺失 MUST 返回 `400 + 1001` 且不落单。建单后配送单状态 MUST 为 `DELIVERING`，并 MUST 写一条 `STATUS_CHANGE` 系统事件留痕。

#### Scenario: 首次建单成功

- **WHEN** 交易域以合法内部凭证、携带 `Idempotency-Key` 与完整坐标调用建单
- **THEN** 返回配送单号，状态为 `DELIVERING`，事件表新增一条 `STATUS_CHANGE`

#### Scenario: 同一交易单重复建单

- **WHEN** 同一 `tradeOrderId` 以相同或不同 `Idempotency-Key` 再次调用建单
- **THEN** 返回首次的配送单号，配送单总数仍为 1

#### Scenario: 缺坐标被拒绝

- **WHEN** 建单请求缺少取货点或收货点任一经纬度
- **THEN** 返回 `400 + 1001`，不产生配送单

#### Scenario: 缺幂等键被拒绝

- **WHEN** 建单请求未携带 `Idempotency-Key`
- **THEN** 返回 `400 + 1001`，不产生配送单

### Requirement: 骑手位置心跳

`POST /delivery/rider/location` SHALL 刷新 Redis `rider:loc:{rider_id}` 并追加轨迹点。仅当请求者为本单骑手时 MUST 受理，其余 MUST 返回 `403 + 2002`。订单非 `DELIVERING` 时 MUST 返回 `422 + 3007`。同一骑手 1 秒内的重复心跳 MUST 返回 `429 + 2004`，且 MUST NOT 追加轨迹点。

#### Scenario: 心跳刷新实时位置

- **WHEN** 本单骑手在配送中上报经纬度
- **THEN** 买家随后查询实时位置得到该经纬度与新的更新时间

#### Scenario: 非本单骑手上报被拒

- **WHEN** 另一账号对同一订单上报位置
- **THEN** 返回 `403 + 2002`，实时位置不变

#### Scenario: 非配送中订单拒绝心跳

- **WHEN** 订单已达送达或已取消，骑手仍上报位置
- **THEN** 返回 `422 + 3007`，`reason=STATUS_NOT_ALLOWED`

#### Scenario: 心跳超频被限流

- **WHEN** 同一骑手在 1 秒内连续上报两次
- **THEN** 第二次返回 `429 + 2004`，轨迹点数不变

### Requirement: 轨迹存证链

轨迹点 MUST 只增不改：任何接口 MUST NOT 更新或删除已写入的轨迹点。每点哈希 MUST 由前链哈希、本行数据与时间戳经 SHA-256 计算得出，链尾 MUST 落入该订单的链锚点。同一订单的轨迹写入 MUST 串行，使任意时点按链重算 MUST 得到一致结果。

#### Scenario: 连续轨迹点可校验

- **WHEN** 同一订单依次写入两个位置点
- **THEN** 按「前链哈希 + 行数据 + 时间戳」重算两点哈希，与存储值逐一相等

#### Scenario: 并发写入不断链

- **WHEN** 同一订单的两个心跳同时到达
- **THEN** 两点串行入链、链锚点等于最后一点的哈希，重算校验通过

### Requirement: 买家实时位置授权与送达即切断

`GET /delivery/orders/{orderId}/rider-location` MUST 仅对本单买家返回，非本单买家 MUST 返回 `403 + 2002`。订单 MUST 处于 `DELIVERING`，否则 MUST 返回 `422 + 3007` 且 `reason=LOCATION_NOT_VISIBLE`。订单离开 `DELIVERING`（含送达、取消）后 MUST 不再返回任何位置。

#### Scenario: 配送中买家可见

- **WHEN** 本单买家在订单 `DELIVERING` 时查询实时位置
- **THEN** 返回骑手当前经纬度与更新时间

#### Scenario: 非本单买家不可见

- **WHEN** 其他账号查询他人订单的实时位置
- **THEN** 返回 `403 + 2002`，响应不含经纬度

#### Scenario: 送达后立即切断

- **WHEN** 订单被置为 `DELIVERED` 后买家再次查询实时位置
- **THEN** 返回 `422 + 3007` 且 `reason=LOCATION_NOT_VISIBLE`，不返回最后一次位置

#### Scenario: 取消后不可见

- **WHEN** 订单被取消后查询实时位置
- **THEN** 返回 `422 + 3007`，不返回位置

### Requirement: 轨迹查询与分段

`GET /delivery/orders/{orderId}/track` SHALL 返回按时间排序的轨迹点、每点哈希与链哈希，并支持 `cursor` 与 `limit` 分段。轨迹定位 MUST 由服务端依据订单创建时间完成，MUST NOT 接受客户端传入的时间或月份参数。非本单买家 MUST 返回 `403 + 2002`。无轨迹时 MUST 返回空点集而非错误。

#### Scenario: 分段返回轨迹

- **WHEN** 骑手已上报 3 个点、请求 `limit=2`
- **THEN** 首次返回 2 个点且 `hasMore=true`，用返回的 `nextCursor` 可取得第 3 个点

#### Scenario: 无轨迹返回空集

- **WHEN** 订单尚无任何轨迹点
- **THEN** 返回 `200`，`points` 为空数组

#### Scenario: 非本单买家拒绝查询轨迹

- **WHEN** 其他账号查询他人订单轨迹
- **THEN** 返回 `403 + 2002`

### Requirement: 取货与送达上报的围栏校验

`POST /delivery/rider/orders/{orderId}/status` MUST 仅接受本单骑手，其余 MUST 返回 `403 + 2002`。`PICKUP` 与 `DELIVERED` MUST 校验骑手最近位置与取货点、送达点的距离在阈值内；超出阈值 MUST 返回 `422 + 3007` 且 `reason=GEOFENCE_FAILED`，且 MUST NOT 改变订单状态。`DELIVERED` 成功后订单 MUST 进入 `DELIVERED` 并 MUST 写一条 `RIDER_DELIVER` 事件。

#### Scenario: 围栏内送达成功

- **WHEN** 本单骑手在送达点阈值范围内上报 `DELIVERED`
- **THEN** 返回 `200`，订单状态为 `DELIVERED`，事件表新增一条 `RIDER_DELIVER`

#### Scenario: 围栏外上报被拒

- **WHEN** 骑手距送达点超出阈值仍上报 `DELIVERED`
- **THEN** 返回 `422 + 3007` 且 `reason=GEOFENCE_FAILED`，订单状态保持 `DELIVERING`

#### Scenario: 非本单骑手上报被拒

- **WHEN** 另一账号对本单上报 `PICKUP`
- **THEN** 返回 `403 + 2002`，订单状态不变

### Requirement: 本期交付面与未实现口径

本期 MUST 只交付 4 个公开接口（`POST /delivery/rider/location`、`GET /delivery/orders/{orderId}/rider-location`、`GET /delivery/orders/{orderId}/track`、`POST /delivery/rider/orders/{orderId}/status`）与 1 个内部接口（`POST /delivery/internal/orders`）。其余 operation MUST NOT 被记为已交付或已联调；SSE 推送、轨迹抽稀、按月分表 MUST 在契约与文档中显式标注为未实现。调用未交付 operation MUST 返回其未实现语义，MUST NOT 伪造成功响应。

#### Scenario: 未交付接口不伪造成功

- **WHEN** 调用本期未交付的 operation（如报价、商家接单）
- **THEN** 返回未实现语义（`404`/`501`），不返回业务数据

#### Scenario: 三处文档口径一致

- **WHEN** 复核 `services/delivery/docs/README.md`、`docs/api/04-接口文档.md` §七、`docs/architecture/02` §2.7
- **THEN** 三处对「4 公开 + 1 内部、其余未交付」的表述一致，且不再出现「38 个已交付」类陈述