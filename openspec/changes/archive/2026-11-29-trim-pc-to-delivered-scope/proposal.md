# Proposal

## Why

PC 端实际交付面只有 18 条路由（19 页），但注册表 111 条里 92 条「非 PC 承载」仍被消费点引用：消费端侧栏 7 项有 6 项、首页 10 个可点位置有 7 个指向这些路径，点下去要么落在裸的「由小程序端承载」页，要么完全没有响应（「查真伪」的扫码回调从未接线）。首页因此看起来做完了却处处是死路。同时 `docs/adr/03-裁剪说明.md` §3.2 早已要求下线的两张卡（依赖已裁的 TRACE / TICKET 域）仍在渲染，首页的四个快捷入口里有三个指向已裁服务，本就不可能有落地页。

## What Changes

- **范围锁定**：PC 端交付面 = 19 页（消费端底座 5 + 经营 6 + 监管 5 + 画像例外 G-08 + 助手浮层 G-10 + 异常页三态）。注册表 92 条「非 PC 承载」条目**保留不删**，但消费点归零。
- **摘除 10 处消费点**：首页「我要投诉 / 热线 / 查真伪」三个入口、今日提醒条、放心供应商卡、优质小店卡、推荐商品卡的跳转、消费端侧栏 6 项死链、「由小程序端承载」兜底分支、`/orders` 的结算占位映射、一店一档页的店铺动态卡（`ShopPosts`，请求已删除的 CIVIC 服务）。
- **BREAKING**：`consumer-home` 的「四个快捷入口」「今日提醒条」「三张榜单卡」「推荐卡可跳转」四条契约被改写 —— 快捷入口由 4 个（其中 3 个依赖已裁服务）改为 3 个真实可达入口（找好店 / 红黑榜 / 我的画像）。
- **消费端侧栏只列 PC 交付面内的页面**：摘掉 6 组只有死链的分组，补入红黑榜、画像管理两个已有页面入口，使侧栏不再是「一行菜单 + 六行死路」。
- **兜底语义收敛**：直达非 PC 承载路径不再呈现承载说明，统一落「页面不存在」。
- **运营 / 骑手角色的落地路由改指 `/`**：两条端在 PC 端零页面，摘除前缀树后原落地路由会直接落 404。
- **异常页（403 / 404 / 无权限）按正式状态页重做**：不再是裸 `section` + 浏览器默认标题与链接。
- **代码以开关常量下线，不删除**：所有下线点用开关常量 + 条件渲染保留代码，改开关即恢复；不写大段注释，避免 ESLint 未使用变量与类型检查变红。

## Capabilities

### New Capabilities

（无新增能力。）

### Modified Capabilities

- `consumer-home`：快捷入口由 4 项改为 3 项真实可达入口；「今日提醒条」整条移除；「优质小店榜单」由三卡改为一卡；「今日推荐商品」卡片不再跳转非 PC 目标；「首页数据区四态表达」随数据区收缩。
- `platform-frontend-routing`：移除「非 PC 承载路径呈现承载说明」；新增「消费端侧边导航只列 PC 交付面内页面」；「登录按主角色落地」补运营 / 骑手落在 `/` 的口径。

## Impact

- `apps/pc/src/features/home/`：`QuickEntries`、`TodayReminder`、`TrustedSuppliersCard`、`RecommendedShopsCard`、`RecommendedProducts`
- `apps/pc/src/pages/`：`HomePage.tsx`、`placeholders.tsx`
- `apps/pc/src/routes/`：`registry.ts`（消费端导航过滤 + 导航补录）、`paths.ts`、`pages.ts`
- `packages/shared/src/status.ts`：`ROLE_HOME_ROUTE` 的 `OPERATOR` / `WORKER` 取值
- 约 10 个测试文件：`QuickEntries` / `TodayReminder` / `TrustedSuppliersCard` / `RecommendedShopsCard` / `RecommendedProducts` / `RootLayout` / `access` / `router` 等
- 规范：`openspec/specs/consumer-home`、`openspec/specs/platform-frontend-routing`
- 文档：`docs/adr/03-裁剪说明.md` §3.2 的「删卡」条目由「要求」改为「已执行」