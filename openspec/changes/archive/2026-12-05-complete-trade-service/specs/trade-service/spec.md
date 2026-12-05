# Spec Delta

## ADDED Requirements

### Requirement: 下单收货信息

`OrderCreateRequest` MUST 携带收货人姓名、联系电话与收货地址，缺任一项 MUST 返回 `400 + 1001` 且不落单；`OrderDetail` MUST 回显同一组字段。收货地址 MUST 按 R-03 分级授权：非买家本人 MUST NOT 取得地址与电话。

#### Scenario: 缺收货信息被拒
- **WHEN** 下单请求缺少收货人、电话或地址中的任一项
- **THEN** 返回 `400 + 1001`，订单表不新增行

#### Scenario: 下单落库并回显
- **WHEN** 买家提交完整收货信息并下单成功
- **THEN** 订单详情返回与提交一致的收货人、电话与地址

#### Scenario: 非本人不可见地址
- **WHEN** 非买家账户尝试读取该订单详情
- **THEN** 返回 `403 + 2002`，响应不含地址与电话

### Requirement: 写操作幂等键

`POST /trade/orders/{orderId}/review`、`/cancel`、`/accept` MUST 要求 `Idempotency-Key`，缺失 MUST 返回 `400 + 1001`；同键重放 MUST 返回首次结果、MUST NOT 产生第二次副作用（不得多写一条时间轴事件、不得多写一条评价）。

#### Scenario: 同键重放不重复评价
- **WHEN** 买家以同一 `Idempotency-Key` 连发两次互评
- **THEN** 第二次返回首次结果，该方评价行仍为 1 条

#### Scenario: 缺幂等键被拒
- **WHEN** 取消请求未携带 `Idempotency-Key`
- **THEN** 返回 `400 + 1001`，订单状态不变

#### Scenario: 重放不重复写事件
- **WHEN** 同一 `Idempotency-Key` 的验收请求被重放
- **THEN** 时间轴只新增一条该事件，托管状态只变更一次

### Requirement: 履约时效自动流转

系统 SHALL 在 `PENDING_PAYMENT` 超过 15 分钟后自动置 `CLOSED`，在 `PENDING_ACCEPTANCE` 超过 48h 后自动置 `COMPLETED` 并放款；两个动作 MUST 各写一条时间轴事件、MUST 在多副本下互斥只执行一次、MUST NOT 依赖人工触发。

#### Scenario: 超时未支付自动关单
- **WHEN** 订单停留在 `PENDING_PAYMENT` 超过 15 分钟
- **THEN** 订单自动变 `CLOSED`，时间轴新增一条系统事件

#### Scenario: 超期未验收自动确认
- **WHEN** 订单停留在 `PENDING_ACCEPTANCE` 超过 48h
- **THEN** 订单自动变 `COMPLETED`、托管 `RELEASED`

#### Scenario: 多副本只执行一次
- **WHEN** 两个实例同时扫描到同一过期订单
- **THEN** 该订单只产生一条系统事件，状态只推进一次

#### Scenario: 边界订单不被误伤
- **WHEN** 订单刚创建或刚进入待验收、尚未超过阈值
- **THEN** 自动动作不改变其状态

### Requirement: 卖家账户权威映射

下单 MUST 通过服务端间只读接口按 `supplierId` 解析卖家账户；映射缺失、绑定状态不为 `ACTIVE` 或响应不可解析时 MUST 返回 `504 + 5002` 且不落单。实现 MUST NOT 以字符串截取等方式猜账户号，MUST NOT 默认填 `0`。

#### Scenario: 映射命中可下单
- **WHEN** `supplierId` 在绑定表中为 `ACTIVE`
- **THEN** 订单的卖家账户等于该绑定的账户号，发货鉴权以它为准

#### Scenario: 未绑定 fail-closed
- **WHEN** `supplierId` 无绑定或绑定为 `DISABLED`
- **THEN** 返回 `504 + 5002`，订单表不新增行

#### Scenario: 映射服务不可用
- **WHEN** 映射接口超时或返回 `5xx`
- **THEN** 返回 `504 + 5002`，不落单、不猜账户号

### Requirement: 库存回补单一出口

取消与超时关单的回补 MUST 经单一可替换出口执行，且 MUST 幂等：同一订单 MUST NOT 二次回补。回补机制尚未定档（口径 `P-30`），默认实现 MUST 只记录可辨识日志并返回「未执行」，取消与关单请求 MUST 仍返回成功；响应 MUST NOT 包含回补结果或剩余库存数字。

#### Scenario: 取消触发出口且不阻断
- **WHEN** 买家取消 `PENDING_PAYMENT` 订单
- **THEN** 取消成功，出口记录一条可辨识的回补日志

#### Scenario: 回补幂等
- **WHEN** 取消与超时关单对同一订单先后触发回补
- **THEN** 出口只被调用一次，不产生第二次回补

#### Scenario: 出口异常不影响取消
- **WHEN** 回补出口抛异常
- **THEN** 取消仍返回成功，订单状态仍为 `CLOSED`

### Requirement: 普通库存不扣减

普通商品库存账本（`sku.stock`）尚不存在，下单与支付 MUST NOT 改变任何库存数字；接口与文档 MUST NOT 声称「已扣库存 / 已回补」。该口径 MUST 在首次产生真实 `sku.stock` 时收口（`P-33`）。

#### Scenario: 下单不改库存
- **WHEN** 买家对同一商品连续下单两次
- **THEN** 商品可用库存展示值与下单前一致

#### Scenario: 取消不声称回补
- **WHEN** 买家取消订单
- **THEN** 响应中不含任何库存数字或「已回补」字样

## MODIFIED Requirements

### Requirement: 订单状态机与非法流转拦截

订单状态 MUST 只沿 `PENDING_PAYMENT` → `PAID` → `SHIPPED` → `PENDING_ACCEPTANCE` → `COMPLETED` 前进；取消只允许 `PENDING_PAYMENT` → `CLOSED`；拒绝验收进入 `REFUNDING`（裁剪版无退款链路，该状态为事实终态）。系统动作 MUST 允许 `PENDING_PAYMENT → CLOSED`（超时 15 分钟）与 `PENDING_ACCEPTANCE → COMPLETED`（超期 48h）。不在允许集合内的流转 MUST 返回 `422 + 3007`，且 MUST NOT 修改任何数据行。

#### Scenario: 未支付不可发货
- **WHEN** 卖家对 `PENDING_PAYMENT` 订单发起发货
- **THEN** 返回 `422 + 3007`，订单状态不变

#### Scenario: 重复取消被拒
- **WHEN** 买家对已 `CLOSED` 的订单再次取消
- **THEN** 返回 `422 + 3007`，状态仍为 `CLOSED`

#### Scenario: 重复互评被拒
- **WHEN** 同一方对同一订单第二次提交互评
- **THEN** 返回 `422 + 3007`，该订单该方的互评行仍为 1 条

#### Scenario: 系统动作不受人工鉴权约束
- **WHEN** 超时关单或超期自动确认由系统触发
- **THEN** 无需任何用户身份头即可推进状态，且事件操作者角色为系统

### Requirement: 取消与库存回补待办

取消 SHALL 把 `PENDING_PAYMENT` 订单置为 `CLOSED` 并写时间轴事件；回补 MUST 经单一出口异步执行且 MUST 幂等（口径 `P-30`）。响应 MUST NOT 包含回补结果或剩余库存。

#### Scenario: 取消成功
- **WHEN** 买家取消 `PENDING_PAYMENT` 订单
- **THEN** 订单状态为 `CLOSED`，响应中不含任何库存数字

#### Scenario: 回补未落地可辨识
- **WHEN** 取消触发回补出口
- **THEN** 系统记录「回补待定 P-30」日志，且取消请求仍返回成功