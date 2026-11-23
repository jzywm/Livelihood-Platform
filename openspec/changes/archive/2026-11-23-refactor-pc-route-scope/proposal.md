# Proposal

## Why

PC 端定位已收缩为经营端 + 监管端后台 13 页（D31），但注册表仍全量挂载 109 条，102 个占位页可被直达；侧栏 7 组全是消费端入口，一个后台的侧边栏点进去是「找好店 / 投诉 / 热线」；助手白名单 6 条里只剩 1 条落在交付面上；mock 登录只回 `CONSUMER`，`/workspace` 与 `/supervise` 根本进不去。不先收敛路由面，后面的页面会被「能点到空页」和「进不去后台」两头夹住。

## What Changes

- 注册表条目新增「交付归属」三态（PC 主线 / 技术底座 / 非 PC 承载），路由树只挂载前两态。
- 非 PC 承载的已登记路径不再挂路由，由兜底页读取注册表呈现「该能力由小程序端承载」的说明，而非裸 404。
- 侧边导航按后台能力重建为 4 组；后台角色不再看到消费端 / 共享能力分组。
- 助手跳转白名单改为从「PC 交付面 ∩ 当前用户可进入」派生。
- 注册表新增 M-41（秒杀活动配置）与 R-22（红黑榜查询）两条条目。
- 演示身份：本地可回填 `MERCHANT` / `REGULATOR` 进入后台，角色仍只来自服务端回传或既有会话层，页面不做角色判定。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `platform-frontend-routing`: 新增交付归属维度、非 PC 承载路径的呈现口径、后台导航分组口径、白名单派生范围与演示身份回填要求。

## Impact

- 代码：`apps/pc/src/routes/registry.ts`（+2 条、+1 字段）、`router.tsx`、`pages/placeholders.tsx`（承载说明页）、`layouts/RootLayout.tsx`（导航）、`features/assistant/whitelist.ts`、`stores/sessionStore.ts`。
- 测试：`registry.test.ts`（含 109 行对齐表与计数断言）、`registered.test.ts`、`router.test.tsx`、`acceptance.test.tsx`、`access.test.tsx`、`whitelist.test.ts`、`RootLayout.test.tsx`。
- 影响面：路由可达集合由 108 条收敛为 16 条（11 条有路由的后台页 + 5 底座；D31 的 13 页里 G-01 复用底座、G-10 为无路由浮层、异常页由框架兜底承担，计数口径见 design D7），占位页从 102 条降为 0 条（仅作兜底保留）。