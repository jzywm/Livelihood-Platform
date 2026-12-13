# Proposal

## Why

2026-12-07 的小程序页面级巡检（`docs/qa/MP-缺陷台账.md`）用真实浏览器逐页取证，确认了 18 条缺陷：其中 1 条是 spec 与 design 的硬冲突（首页「商品详情」入口必落缺参页），3 条是跨页口径不一致（时间、空态、缺参），其余集中在错误态/文案、重复请求、翻页与切月竞态。另有 8 个后端缺口（`P-42/50/52/53/57/59/61/62`）使 P-04/07/08/09/10/11/12 只能验到错误态。

这些缺陷已在台账里登记并部分钉成 `it.fails` 回归用例；本变更把它们一次性修掉，让 14 页从「部分可验」回到「正常态可验」，并把页面行为口径写回 spec。

## What Changes

- **页面行为（14 条）**
  - 入口：首页「商品详情」入口在产品列表交付前置灰并标注「暂未开放」，不再可点进缺参页（BUG-001，需给「页面互达」补例外）。
  - 口径：全端时间统一按 `Asia/Shanghai` 展示（BUG-009）；错误态/空态按场景给文案，不再复用「换个筛选条件」（BUG-007/008/010/011/012/013）。
  - 校验：红黑榜品类 `maxlength=50` 并就地提示（BUG-004）；找好店非法 `minScore` 就地提示并阻止筛选（BUG-005）。
  - 生命周期与并发：登录页取码与校验各只发一次（BUG-002/014）；找好店加载更多失败保留列表（BUG-015）；切筛选/切月丢弃旧响应（BUG-016/017）。
  - 评价：成功页去掉「本期未联调」，405 映射为「评价通道暂不可用」（BUG-006/012）。
- **后端缺口（8 个 P 编号，按既有 spec 修复实现，不新增需求）**
  - `P-50` PROD→CRED 出向转发 `X-User-Id`/`X-User-Role`；`P-52` SKU、`P-53` 评价列表接口落地；`P-57` 网关角色大小写；`P-59` 取消/确认收货样本与 MFA 口径；`P-61` 订单详情回显 `deliveryOrderId` 并由页面用它进物流；`P-62` 秒杀扣减闸门解码；`P-42` AICORE OCR `uploads`/`adopt` 落地。
- **数据与验证**：补可复跑的种子（至少 1 商品 + SKU + 评价、可取消订单、可评价订单），把台账「部分」7 页补成「已验」；`it.fails` 钉逐条转正。
- **契约**：本变更不新增接口字段；`deliveryOrderId` 已在 `services/trade/docs/openapi.yaml` 与 trade-service 的「订单详情必须回显配送单号」中定义，属于实现补齐。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `miniprogram-consumer`：修改「页面互达」「首页内容面」「找好店列表与筛选」「一店一档档案页」「红黑榜公示页」「我的页」「评价页」「下单确认页」「登录页闭环」；新增「时间展示口径」「列表并发与增量失败」两条跨页要求。

## Impact

- 前端：`apps/miniprogram/src/pages/**`（登录、首页、找好店、一店一档、红黑榜、我的、订单、评价、下单确认、物流入口）。
- 后端：`services/prod`（身份头、SKU/评价只读）、`services/cred`（角色/数据）、`services/gateway`（角色大小写、熔断）、`services/trade`（评价端点、`deliveryOrderId` 回显、取消/验收）、`services/delivery`（按配送单号查询/回退）、`services/aicore`（OCR 上传与采纳）、`services/assist`（角色）。
- 数据：本地种子脚本与 `.tmp/mp-audit/` 复跑脚本（不入库）。
- 文档：`docs/qa/MP-缺陷台账.md` 状态回写、`apps/miniprogram/docs/06-巡页手册.md` 复跑结论；涉及契约的改动需同步 `docs/联调口径/` 与对应 `services/*/docs/openapi.yaml`。
- 风险：`P-50/P-57/P-62` 属跨服务链路，修复后需按台账重新跑「部分」7 页；`P-42` 需要 AICORE 环境与模型 mock。