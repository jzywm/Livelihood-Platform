# Spec Delta

## Purpose

担保交易与履约能力：让「先钱后货」在平台上成为可审计的订单闭环——下单即托管、验收才放款、全程留时间轴与互评，而平台始终不碰货款（R-01）。它同时是 PROD 评价只读聚合与 PROFILE 交易行为事件的唯一权威写入方。

## ADDED Requirements

### Requirement: 担保下单与货款托管

系统 SHALL 在买家下单时创建担保订单，并把订单总额 100% 记入托管（`FROZEN`）；平台 MUST NOT 沉淀资金、MUST NOT 存在平台资金余额字段（R-01）。订单 MUST 记录服务费率，费率 MUST 落在 0.5%~1% 且按品类公开（`P-01`）。下单 MUST 返回订单号与托管状态。

#### Scenario: 下单成功进入待支付
- **WHEN** 已实名买家对在售商品提交 `itemId` 与 `qty`
- **THEN** 订单状态为 `PENDING_PAYMENT`、托管状态为 `FROZEN`，总额等于起售价乘以数量

#### Scenario: 平台不留存资金
- **WHEN** 任一订单详情被读取
- **THEN** 响应中没有平台账户余额或平台收款凭证，只有托管单号与渠道交易号

#### Scenario: 费率按品类公开
- **WHEN** 不同品类的订单被分别创建
- **THEN** 返回的费率均落在 0.5%~1%，且同品类取值一致

### Requirement: 下单幂等

`POST /trade/orders` MUST 要求 `Idempotency-Key` 请求头；同一买家同一键重复提交 MUST 返回 `409 + 3008`，MUST NOT 产生第二张订单、MUST NOT 重复冻结托管。同一键被不同商品或数量复用时 MUST 按冲突处理，MUST NOT 静默返回原单。

#### Scenario: 同键重放不产生第二单
- **WHEN** 买家以同一 `Idempotency-Key` 连发两次完全相同的下单请求
- **THEN** 第二次返回 `409 + 3008`，该买家的订单总数仍为 1

#### Scenario: 缺少幂等键被拒
- **WHEN** 下单请求未携带 `Idempotency-Key`
- **THEN** 返回 `400 + 1001`，不写入任何订单行

#### Scenario: 同键不同意图
- **WHEN** 同一 `Idempotency-Key` 被用于不同商品的下单
- **THEN** 返回 `409 + 3008`，原订单不被覆盖

### Requirement: 订单状态机与非法流转拦截

订单状态 MUST 只沿 `PENDING_PAYMENT` → `PAID` → `SHIPPED` → `PENDING_ACCEPTANCE` → `COMPLETED` 前进；取消只允许 `PENDING_PAYMENT` → `CLOSED`；拒绝验收进入 `REFUNDING`。不在允许集合内的流转 MUST 返回 `422 + 3007`，且 MUST NOT 修改任何数据行。

#### Scenario: 未支付不可发货
- **WHEN** 卖家对 `PENDING_PAYMENT` 订单发起发货
- **THEN** 返回 `422 + 3007`，订单状态不变

#### Scenario: 重复取消被拒
- **WHEN** 买家对已 `CLOSED` 的订单再次取消
- **THEN** 返回 `422 + 3007`，状态仍为 `CLOSED`

#### Scenario: 重复互评被拒
- **WHEN** 同一方对同一订单第二次提交互评
- **THEN** 返回 `422 + 3007`，该订单该方的互评行仍为 1 条

### Requirement: 买卖双方权限边界

订单详情、支付、取消 MUST 仅买家本人可操作；发货 MUST 仅卖家本人可操作；验收 MUST 仅买家本人可操作；互评 MUST 仅交易双方各一次。非本人调用 MUST 返回 `403 + 2002`，且响应 MUST NOT 含商品名、金额等业务字段（R-03）。监管角色只读，MUST NOT 进入任何写操作的放行名单。

#### Scenario: 他人不可支付
- **WHEN** 非买家账户对他人的订单发起支付
- **THEN** 返回 `403 + 2002`，响应体不含商品名与金额

#### Scenario: 买家不可发货
- **WHEN** 买家对本人订单发起发货
- **THEN** 返回 `403 + 2002`，订单状态不变

### Requirement: 模拟支付

支付 SHALL 为模拟实现：MUST NOT 接第三方支付通道、MUST NOT 产生真实资金流转，响应 MUST 固定 `simulated=true`。该接口 MUST NOT 要求 `Idempotency-Key`；已 `PAID` 订单重复支付 MUST 幂等成功并返回首次 `paidAt`，MUST NOT 改写时间。其余非 `PENDING_PAYMENT` 状态 MUST 返回 `422 + 3007`。

#### Scenario: 支付成功
- **WHEN** 买家对 `PENDING_PAYMENT` 订单发起支付
- **THEN** 状态变为 `PAID`，返回 `simulated=true` 与首次 `paidAt`

#### Scenario: 重复支付幂等
- **WHEN** 已 `PAID` 的订单再次支付
- **THEN** 返回与首次相同的 `paidAt`，托管状态仍为 `FROZEN`

#### Scenario: 已发货不可支付
- **WHEN** 对 `SHIPPED` 订单发起支付
- **THEN** 返回 `422 + 3007`

### Requirement: 取消与库存回补待办

取消 SHALL 把 `PENDING_PAYMENT` 订单置为 `CLOSED` 并释放托管；响应 MUST NOT 包含回补结果或剩余库存。库存回补机制尚未裁决（口径 `P-30`），实现 MUST 把回补收敛为单一可替换出口，MUST NOT 在取消主链路内记录「已回补」。

#### Scenario: 取消成功
- **WHEN** 买家取消 `PENDING_PAYMENT` 订单
- **THEN** 订单状态为 `CLOSED`，响应中不含任何库存数字

#### Scenario: 回补未落地可辨识
- **WHEN** 取消触发回补出口
- **THEN** 系统记录「回补待定 P-30」日志，且取消请求仍返回成功

### Requirement: 到货验收与放款

验收 SHALL 只接受 `ACCEPTED` / `PARTIAL_REJECT` / `FULL_REJECT`。`ACCEPTED` MUST 置订单 `COMPLETED`、托管 `RELEASED`，并触发分账；验收属放款类敏感操作，`X-User-Mfa` 不为 `true` 时 MUST 返回 `403 + 2003`。拒绝验收 MUST 置 `REFUNDING` 并停在中态（退款 operation 不在本期交付面）。

#### Scenario: 验收通过放款
- **WHEN** 买家携带 `X-User-Mfa: true` 对 `PENDING_ACCEPTANCE` 订单提交 `ACCEPTED`
- **THEN** 订单变 `COMPLETED`，托管变 `RELEASED`

#### Scenario: 无 MFA 被拦
- **WHEN** 请求缺少 `X-User-Mfa` 或取值不为 `true`
- **THEN** 返回 `403 + 2003`，订单与托管状态均不变

#### Scenario: 拒绝验收停在退款中
- **WHEN** 买家提交 `FULL_REJECT`
- **THEN** 订单状态为 `REFUNDING`，且不再继续向前流转

### Requirement: 交易互评与信用联动

互评 SHALL 仅在 `COMPLETED` 订单上允许，买卖双方各一次。互评成功后 MUST 向 CRED 上报评分事件（`source=TRADE`、`bizId` 取互评号）；上报失败 MUST NOT 回滚互评、MUST NOT 使接口返回 `5xx`，只记失败指标（口径 `P-25`）。

#### Scenario: 互评成功并上报
- **WHEN** 买家对 `COMPLETED` 订单提交 1~5 星互评
- **THEN** 返回互评号，并产生一条 `source=TRADE` 的评分事件

#### Scenario: CRED 不可用不阻断
- **WHEN** CRED 超时或返回 `5xx`
- **THEN** 互评仍成功返回，日志记录上报失败

#### Scenario: 未完成订单不可互评
- **WHEN** 对 `PENDING_ACCEPTANCE` 订单提交互评
- **THEN** 返回 `422 + 3007`

### Requirement: 订单时间轴

时间轴 SHALL 按 `occurredAt` 升序返回该订单全部状态事件，每条 MUST 含订单号、事件后状态、操作者角色（沿用 ACC 六方角色 `CONSUMER`/`MERCHANT`/`SUPPLIER`/`WORKER`/`REGULATOR`/`OPERATOR`）与发生时刻，`note` 可空。无事件时 MUST 返回空数组而非 `404`。非交易双方与监管 MUST 返回 `403 + 2002`。

#### Scenario: 时间轴按时刻升序
- **WHEN** 一条走完下单、支付、发货、验收的订单被查询
- **THEN** 返回 4 条事件，且 `occurredAt` 单调递增

#### Scenario: 无事件返回空数组
- **WHEN** 查询一条从未产生状态事件的历史订单
- **THEN** `events` 为空数组且 HTTP 状态为 `200`

#### Scenario: 无关账户不可读
- **WHEN** 与订单无关的账户查询该时间轴
- **THEN** 返回 `403 + 2002`

### Requirement: 单商品评价内部读通道

系统 SHALL 提供服务端间只读接口 `GET /trade/internal/items/{itemId}/reviews`，鉴权 MUST 使用 `X-Internal-Token`（缺失或无效返回 `401`），该路径 MUST NOT 经网关对外可达。响应 MUST 与 PROD 的 `ItemReviewPage` 同形；商品无评价或读取失败时 MUST 返回空聚合（`reviewCount=0`），MUST NOT 返回 `4xx`/`5xx`（口径 `D5`）。

#### Scenario: 内部读成功
- **WHEN** PROD 携带有效内部 Token 查询有评价的商品
- **THEN** 返回 `reviewCount`、`positiveRate` 与分页评价列表

#### Scenario: 无评价返回空聚合
- **WHEN** 查询的商品没有任何评价
- **THEN** 返回 `200` 且 `reviewCount=0`

#### Scenario: 缺 Token 被拒
- **WHEN** 请求未携带 `X-Internal-Token`
- **THEN** 返回 `401`，不返回任何评价内容

### Requirement: 交易行为事件上报

下单、支付、验收成功 SHALL 各向 PROFILE 上报一条行为事件（幂等键取业务单号），载荷 MUST 只含账户标识、行为类型、商品与品类标识、发生时刻，MUST NOT 含实名、地址、备注原文（R-03/R-06）。上报失败 MUST NOT 阻断交易主流程（口径 `P-29`）。

#### Scenario: 三条事件各上报一次
- **WHEN** 一条订单走完下单、支付、验收
- **THEN** PROFILE 侧收到 3 条事件，且三条幂等键互不相同

#### Scenario: 上报失败不阻断
- **WHEN** PROFILE 接口超时
- **THEN** 下单、支付、验收仍各自返回成功，日志记录降级