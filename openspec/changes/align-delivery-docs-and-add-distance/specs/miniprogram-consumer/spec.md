# Spec Delta

## REMOVED Requirements

### Requirement: 实时物流页

**Reason**: 旧条款「后端尚未落地期间 SHALL 由演示数据提供」与场景「依赖未落地时标注演示」已随 P-09 改打真实接口失效；保留会让主 spec 继续承诺一条不存在的演示通道，与当前实现和 `apps/miniprogram/docs` 的口径冲突。

**Migration**: 由本变更新增的「实时物流页（真实接口与距离）」替代：页面改调 `GET /delivery/orders/{orderId}/track` 与 `GET /delivery/orders/{orderId}/rider-location`；配送服务不可用时呈现错误/不可用态，MUST NOT 回退到演示数据。

## ADDED Requirements

### Requirement: 实时物流页（真实接口与距离）

实时物流页 SHALL 以地图组件展示骑手当前位置、收货点与历史轨迹：进入时 MUST 一次拉取该订单的历史轨迹点并绘出，位置更新 MUST 通过移动既有标记（平移）呈现，MUST NOT 重建地图或清空已绘轨迹。页面 MUST 展示骑手到收货点的直线距离，并标注为估算。订单送达后 MUST 展示「配送完成，位置已停止共享」，且 MUST NOT 再展示骑手位置、收货点或距离。位置流中断 MUST 保留最后位置并显示「更新于 x 秒前」，MUST NOT 清空地图。轮询 MUST 随页面显示与隐藏启停。页面 MUST 使用真实接口取数，MUST NOT 使用演示数据。

#### Scenario: 历史轨迹一次拉全

- **WHEN** 用户首次进入某订单的物流页
- **THEN** 页面拉取一次历史轨迹并绘出，后续轮询只追加新位置点

#### Scenario: 平移更新不重建

- **WHEN** 轮询收到新的骑手位置
- **THEN** 既有标记被移动到新坐标，地图实例与已绘轨迹点保持不变

#### Scenario: 收货点与距离展示

- **WHEN** 用户进入配送中的订单物流页
- **THEN** 地图同时呈现骑手与收货点两个标记，并显示两者之间的直线距离且标注为估算

#### Scenario: 距离随轮询更新

- **WHEN** 轮询收到新的骑手位置
- **THEN** 距离文案随新坐标更新，地图实例与已绘轨迹不重建

#### Scenario: 送达即切断

- **WHEN** 订单状态变为送达
- **THEN** 展示位置已停止共享的提示、停止位置请求，并移除收货点标记、连线与距离文案

#### Scenario: 断流不清空

- **WHEN** 位置请求连续失败
- **THEN** 保留最后位置并显示「更新于 x 秒前」

#### Scenario: 随页面生命周期启停

- **WHEN** 页面切到后台再回到前台
- **THEN** 后台期间停止轮询，回到前台后恢复

#### Scenario: 真实接口取数

- **WHEN** 用户进入物流页
- **THEN** 页面调用 `GET /delivery/orders/{orderId}/track` 与 `GET /delivery/orders/{orderId}/rider-location`，MUST NOT 出现演示数据标注或演示通道