# Proposal

## Why

一店一档档案成功态提供「我要投诉」入口，点击进入 `/complaints/new?merchantId=…`，而 S-09 在本期不属 PC 交付面（注册表未进路由树），实测整页落「页面不存在」（2026-12-05 巡页，`docs/qa/PC-缺陷台账.md` BUG-04）。首页同款入口已由 `PC_CONSUMER_OFFSCOPE_ENTRIES` 关闭，详情页漏用同一开关，形成「可见 CTA 直通 404」。

## What Changes

- 详情页「我要投诉」入口改由既有开关 `PC_CONSUMER_OFFSCOPE_ENTRIES`（`features/home/offScopeEntries.ts`）控制：关闭态不渲染该入口，开启态保持原有跳转与 `merchantId` 预填，不改变任何 URL 形态。
- 补充回归测试两条：开关关闭态详情页无投诉入口；开关开启态入口存在且 `href` 仍为 `/complaints/new?merchantId=<编码后的 id>`。
- 非目标：不新增 S-09 / S-10 路由、不改注册表 `delivery`、不改接口与后端、不改首页与助手白名单、不实现投诉表单。

## Capabilities

### New Capabilities

- 无。

### Modified Capabilities

- 无。PC 端 S-02 没有独立主规格；`consumer-home` 中「首页 MUST NOT 出现『我要投诉』入口」的要求只覆盖首页，本变更修的是详情页与同一开关口径不一致的实现缺陷，不新增也不改写任何 Requirement，故声明 `skip_specs: true`。

## Impact

- **代码**：`apps/pc/src/pages/ShopDetailPage.tsx`（入口改为条件渲染）、`apps/pc/src/pages/ShopDetailPage.test.tsx`（补两条用例）。
- **文档**：`docs/qa/PC-缺陷台账.md` 回写 BUG-04 状态（登记「已修」）。
- **依赖 / 契约 / 路由**：不动。开关常量已存在且为 `false`，本变更只把它接到详情页。
- **风险**：开关被改回 `true` 而 S-09 仍未交付时，入口会再次指向 404 —— 与首页同款开关同一取舍，已在注释中写明；真正恢复投诉能力需 S-09 进入交付面后一并打开两处开关。