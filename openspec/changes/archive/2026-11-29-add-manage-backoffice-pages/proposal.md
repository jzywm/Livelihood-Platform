# Proposal

## Why

经营端 6 页是 PC 后台主线的一半（商户工作台、商品与规格库存、订单处理、秒杀活动配置、档案与价目表、证照上传与 OCR），当前 **0 页交付**。其中档案与价目表、证照 OCR 两组接口（CRED-5/6/7、AI-1→AI-3）已就绪可立即联调；商品库存、订单处理、秒杀配置依赖的 PROD/TRADE 仍是骨架服务，需契约先行（见 `add-prod-trade-contract-gap`）。

## What Changes

- 实现 6 个页面及其特征模块，数据一律经 `@minsheng/api-client` 端点函数取用，服务端分页与排序。
- 每页覆盖加载 / 空 / 错误 / 无权限四态；写操作经意图层携带幂等键。
- 演示数据由 MSW 按 `openapi.yaml` 示例逐字生成；后端就绪后仅需切换环境变量（见 `adopt-antd-backoffice-shell` 的联调切换纪律）。
- 在 `routes/pages.ts` 登记 6 条页面映射（含新增的 M-41）。

## Capabilities

### New Capabilities

- `manage-backoffice`: 经营端后台六个页面的行为契约（工作台概览与待办、商品与规格库存、订单处理、秒杀活动配置、档案与价目表维护、证照上传与 OCR 结果）。

### Modified Capabilities

（无。）

## Impact

- 代码：`apps/pc/src/pages/`（6 个页面）、`apps/pc/src/features/manage/`（新目录）、`apps/pc/src/mocks/handlers/{prod,trade,cred,aicore}.ts`、`routes/pages.ts`。
- 依赖：`add-backoffice-data-table`（表格与表单）、`refactor-pc-route-scope`（M-41 与导航）、`add-prod-trade-contract-gap`（秒杀与订单取消的契约形状）。
- 不在本变更内：PROD/TRADE 的服务实现；13 页之外的经营能力页继续不交付。