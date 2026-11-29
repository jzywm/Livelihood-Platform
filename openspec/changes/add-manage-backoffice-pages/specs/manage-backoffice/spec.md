# Spec Delta

## Purpose

规定经营端后台六个页面的行为契约：商户工作台概览与待办、商品与规格库存、订单处理、秒杀活动配置、档案与价目表维护、证照上传与 OCR 结果，使经营端成为一个可逐页验收的完整后台。

## ADDED Requirements

### Requirement: 商户工作台概览与待办

工作台 SHALL 展示待办与关键指标（待发货、待验收、证照临期、信用分），每项指标 MUST 可追溯到对应列表页；待办项 MUST 可点击进入对应处理页。

#### Scenario: 指标可下钻

- **WHEN** 用户点击「待发货」指标
- **THEN** 跳转到订单处理页并带上对应状态筛选

#### Scenario: 无待办时不留空壳

- **WHEN** 某类待办为 0
- **THEN** 该待办项不渲染，MUST NOT 显示为 0 条的空卡

### Requirement: 商品与规格库存管理

商品页 SHALL 支持按状态筛选、查看规格与库存，并支持批量下架；下架 MUST 为写操作，MUST 在提交前二次确认并说明影响。

#### Scenario: 批量下架二次确认

- **WHEN** 选中多个商品并点击批量下架
- **THEN** 先呈现影响说明与确认，确认后才提交

#### Scenario: 库存为 0 可辨识

- **WHEN** 某规格库存为 0
- **THEN** 以明确状态呈现售罄，MUST NOT 显示为空白

> **D8 注记（2026-11-23 经用户确认；2026-11-29 补正并经用户确认）**：`ItemListItem` 与 `ItemDetail` 都不含库存字段，但 PROD 另有 `GET /prod/items/{itemId}/skus`（`SkuList` / `SkuView{skuId,spec,price,stock,available}`，见 `services/prod/docs/openapi.yaml:1062-1101`）。本变更据该端点实现本 Scenario 与「查看规格与库存」：详情抽屉打开时按商品取一次 SKU（列表不逐行请求、不设库存列），`available === false` 呈现「售罄」且不留空白，`stock` 只作数字展示（`available` 由服务端派生，前端 MUST NOT 自行计算）；SKU 列表为空时呈现「该商品暂无规格」。

### Requirement: 订单处理

订单页 SHALL 支持按状态筛选，并对当前状态呈现允许的动作（发货、验收、取消）；不允许的动作 MUST NOT 出现或 MUST 为禁用态并说明原因。取消 MUST 仅对未支付订单可用，重复提交 MUST NOT 产生第二次状态迁移（TRADE 契约的取消端点不接受幂等键，以状态机 `3007` 兜底，客户端以意图键防连点）。

#### Scenario: 状态决定动作

- **WHEN** 订单处于未支付状态
- **THEN** 只呈现取消动作，发货与验收不可用

#### Scenario: 重复提交不产生第二次状态迁移

- **WHEN** 用户取消一笔未支付订单并重复提交（重复点击或重放请求）
- **THEN** 订单只发生一次 `PENDING_PAYMENT → CLOSED` 迁移，第二次提交被服务端以 `3007` 拒绝，页面 MUST NOT 呈现重复的「取消成功」

### Requirement: 秒杀活动配置

秒杀页 SHALL 展示活动列表与进行状态，支持新建与编辑库存、限购与时间区间；时间区间与既有活动重叠时 MUST 提示冲突并阻止提交。

#### Scenario: 时间重叠被拒绝

- **WHEN** 新建活动的时间区间与既有活动重叠
- **THEN** 提交前提示冲突，MUST NOT 静默覆盖

#### Scenario: 进行中活动不可改库存

- **WHEN** 活动已开始
- **THEN** 库存字段不可编辑，并说明原因

### Requirement: 档案与价目表维护

档案页 SHALL 在单页维护商户档案与价目表；保存 MUST 携带幂等键，价目表改动 MUST 说明生效范围与对公示页的影响。

#### Scenario: 保存后公示同步

- **WHEN** 保存价目表
- **THEN** 提示该改动将反映到一店一档公示页，且保存结果可核对

#### Scenario: 未改动不提交

- **WHEN** 用户未修改任何字段就点击保存
- **THEN** 不发起写请求

### Requirement: 证照上传与 OCR 结果

证照页 SHALL 支持上传证照并展示 OCR 结果与置信度；低置信结果 MUST 提示人工复核，MUST NOT 自动判定通过。

#### Scenario: 低置信提示复核

- **WHEN** OCR 返回的置信度低于阈值
- **THEN** 页面提示需人工复核，且不显示「已通过」

#### Scenario: 上传失败可重试

- **WHEN** 上传失败
- **THEN** 呈现失败原因与重试入口，已填字段不丢失