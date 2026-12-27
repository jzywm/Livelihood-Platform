# Spec Delta

## MODIFIED Requirements

### Requirement: 页面互达

小程序页面 MUST 全部可由页内入口到达，MUST NOT 存在只能直开 URL 才能进入的页面；`pages` 冻结 15 页（含 `pages/dev/states/index`），剔除该页后的 14 页为路由可达口径。登录页 MUST 已注册（`pages.json` 含该路径、三件套齐备、不在 `tabBar.list`、`app.json` 无 `entryPagePath` 字段）；`pages[0] === login` MUST NOT 再作判据，「首屏是否登录页」MUST NOT 再列为待用户裁决。未登录进入受保护页时 MUST 落到登录页，该运行时行为 MUST 由 D 层冒烟证明。商品详情页 MUST 可由首页快捷入口进入：入口可点、落点 URL 正确、目标页已注册三者 MUST 同时成立，并携带契约要求的参数。既有「置灰 + 商品详情暂未开放、点击不跳转」的收口 MUST NOT 再作为通过证据；详情接口与 `itemId` 入参未就绪时 MUST 标为未修。列表项、摘要卡与快捷入口 MUST 跳转到已注册路由并携带契约参数，MUST NOT 猜测路径。

#### Scenario: 从列表进入一店一档
- **WHEN** 用户在找好店列表或红黑榜条目上点击一家店
- **THEN** 以页面栈打开该店的一店一档页并带上 `merchantId`，返回后回到原列表与原有筛选

#### Scenario: 从我的进入订单
- **WHEN** 用户在「我的」页点击订单入口
- **THEN** 打开我的订单页，而非停留在占位或提示该功能未开放

#### Scenario: 从订单进入物流
- **WHEN** 用户在某笔订单上点击物流入口
- **THEN** 打开实时物流页并带上该订单的 `deliveryOrderId`

#### Scenario: 不可进入的入口不可点
- **WHEN** 列表项或快捷入口指向的页面尚未具备进入条件（未注册、参数缺失或接口未就绪）
- **THEN** 该入口 MUST NOT 渲染为可点击，或以明确未开放态呈现，MUST NOT 无响应或跳向猜测路径

#### Scenario: 登录页已注册且未登录可达
- **WHEN** 未登录状态直接进入任一受保护页面
- **THEN** 登录页 MUST 在 `pages` 中注册、三件套齐备、不在 `tabBar.list`、`app.json` 无 `entryPagePath` 字段；页面栈 MUST 落到登录页

#### Scenario: 首屏顺序不参与判定
- **WHEN** 登录页不在 `pages` 数组首位（`pages.json:4`=home、`:28`=login）
- **THEN** 该项 MUST 判 `pass`，MUST NOT 以 `pages[0] === login` 判失败，MUST NOT 就「首屏是否登录页」请用户裁决

#### Scenario: 快捷入口能跳到
- **WHEN** 首页「商品详情」快捷入口可点并触发跳转
- **THEN** 落点 MUST 是已注册的商品详情路由且携带契约要求的 `itemId`，三者缺一 MUST NOT 判为已修

#### Scenario: 置灰不再算修复
- **WHEN** 快捷入口仍为置灰 + 「商品详情暂未开放」且点击不跳转
- **THEN** 该缺陷 MUST 记为未修，置灰状态 MUST NOT 作为通过证据
