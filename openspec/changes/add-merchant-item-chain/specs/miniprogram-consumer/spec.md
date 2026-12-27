## ADDED Requirements

### Requirement: 商品列表页

小程序商品列表页 SHALL 以 `GET /prod/items/recommended` 为首屏数据源，固定 `page=1&pageSize=10`，卡片 MUST 展示名称、起售价（字符串原样）、单位、信用分与脱敏供应商名。品类筛选 MUST 限定「农资」「食材」「全部」三值，切品类 MUST 重置到第一页。触底 MUST 请求下一页且 MUST NOT 出现重复项。`traceComplete` 恒为 `false`，溯源 MUST 一律呈现「溯源暂不可用」，MUST NOT 呈现为已溯源。无数据 MUST 呈现「该品类暂无商品」空态而非空白。

#### Scenario: 首屏十条与卡片字段

- **WHEN** 打开商品列表页
- **THEN** 发出 `page=1&pageSize=10` 请求，返回有数据时按契约渲染名称、起售价、单位、信用分、脱敏供应商名

#### Scenario: 触底加载不重复

- **WHEN** 滚动到列表底部触发加载下一页
- **THEN** 以 `page=2` 追加请求，新项追加在末尾，同一 `itemId` 不出现两次

#### Scenario: 切换品类重置页码

- **WHEN** 把品类从「全部」改为「食材」
- **THEN** 以该品类的最新条件从第一页重新请求，旧列表被替换而不是追加

#### Scenario: 溯源一律不可用

- **WHEN** 某商品返回 `traceComplete=false`
- **THEN** 该卡片显示「溯源暂不可用」，不显示溯源完整、可追溯等结论

#### Scenario: 空态文案

- **WHEN** 某品类返回 0 条
- **THEN** 呈现「该品类暂无商品」，不呈现空白页或错误态

#### Scenario: 进入商品详情

- **WHEN** 点击某个商品卡片
- **THEN** 以页面栈打开商品详情页并携带该商品的 `itemId`

## MODIFIED Requirements

### Requirement: 页面互达

小程序 15 个页面 MUST 全部可由页内入口到达，MUST NOT 存在只能直开 URL 才能进入的页面。列表项、摘要卡与快捷入口 MUST 跳转到已注册路由并携带契约要求的参数，MUST NOT 猜测路径；不可进入的入口 MUST 置为不可点，MUST NOT 以点击后弹错代替。

#### Scenario: 从列表进入一店一档

- **WHEN** 用户在找好店列表或红黑榜条目上点击一家店
- **THEN** 以页面栈打开该店的一店一档页并带上 `merchantId`，返回后回到原列表与原有筛选

#### Scenario: 从我的进入订单

- **WHEN** 用户在「我的」页点击订单入口
- **THEN** 打开我的订单页，而非停留在占位或提示该功能未开放

#### Scenario: 从订单进入物流

- **WHEN** 用户在某笔订单上点击物流入口
- **THEN** 打开实时物流页并带上该订单的 `orderId`

#### Scenario: 从首页进入商品列表

- **WHEN** 用户在首页快捷入口点击「商品详情」
- **THEN** 打开商品列表页，该入口为可点态，不再呈现置灰或「暂未开放」

#### Scenario: 不可进入的入口不可点

- **WHEN** 某入口对应的页面在当前角色或状态下不可用
- **THEN** 该入口呈不可点态，点击不发起跳转也不弹出错误
