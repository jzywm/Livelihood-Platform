# Tasks

## 1. 摘消费点（开关常量 + 条件渲染）

- [ ] 1.1 新增下线开关常量文件（如 `apps/pc/src/features/home/offScopeEntries.ts`），导出 `PC_CONSUMER_OFFSCOPE_ENTRIES = false` 并在文件头写明「false = 消费端非 PC 入口全部下线；改 true 即整组恢复」，供首页、侧栏、兜底页共用。验证：`pnpm --filter @minsheng/pc exec tsc --noEmit` 通过；该常量被 §1.2~§1.7 引用（`Select-String -Pattern 'PC_CONSUMER_OFFSCOPE_ENTRIES'` 命中 ≥ 6 处）。
- [ ] 1.2 `QuickEntries` 改为三个真实入口（`/shops`、`/rankings`、`/me/profile`），网格由四列改三列；原「查真伪（扫码）/ 我要投诉 / 热线」三项保留代码并挂在开关之后。验证：`QuickEntries.test.tsx` 断言三个入口可点且分别落三个路径，并断言「查真伪」「我要投诉」「热线」在开关关闭时不存在。
- [ ] 1.3 首页下线三个数据区：`TodayReminder` 整块、`TrustedSuppliersCard` 整卡、`RecommendedShopsCard` 整卡（均挂在开关之后）；三卡网格改单卡布局。验证：`HomePage.test.tsx` / `router.test.tsx` 同步分区地标断言（`今日提醒` 分区与三卡网格不再渲染，`优质小店榜单` 分区只剩红黑榜卡），测试全绿。
- [ ] 1.4 `RecommendedProducts` 摘掉卡片外层 `<Link>`（保留卡片的展示内容与 `data-testid`），开关打开时恢复跳转。验证：`RecommendedProducts.test.tsx` 断言点击商品卡后 `location.pathname` 不变。
- [ ] 1.5 `placeholders.tsx` 的「该能力由小程序端承载」分支挂开关，关闭时直达 `out-of-scope` 路径与未登记路径同语义落「页面不存在」；`outOfScopeRoute` 保留不删。验证：`access.test.tsx` 断言直达 `/inspections` 呈现「页面不存在」而非承载说明。
- [ ] 1.6 `routes/pages.ts` 的 `'S-21': CheckoutPage` 映射挂开关，关闭时 `/orders` 落「页面不存在」。验证：dev 下访问 `/orders` 呈现 404 态；`pages.test.tsx` 对应断言更新。
- [ ] 1.7 `registry.ts` 的 `legacyNavGroups` 增加 `isPcDelivered(entry)` 过滤，与后台分支同源。验证：`registry.test.ts` 新增断言——消费角色取 `navGroupsFor([CONSUMER])` 时结果不含 6 条 `out-of-scope` 条目（S-07 / S-10 / S-13 / S-17 / S-22 / S-23）。
- [ ] 1.8 `ShopPosts`（店铺动态）整卡下线并挂同一开关：`/shops/:id` 不再渲染动态区、不再请求已删除的 `GET /civic/posts`（`services/civic` 目录不存在、网关 8 条路由无 civic，dev 仅靠 mock 应答；ADR §3.2 点名要删，原任务表漏项）。验证：`ShopDetailPage.test.tsx` 断言开关关闭时动态区不渲染且 `civic.listPosts` 未被调用；`pnpm --filter @minsheng/pc exec tsc --noEmit` 通过。
- [ ] 1.9 首页「今日推荐商品」卡片流补「演示数据」标记：ADR §3.2 对 `RecommendedProducts` 的保留口径是「保留 + 数据仍走 mock，需标演示数据」，原任务只做了「去跳转」。验证：`RecommendedProducts.test.tsx` 断言成功态卡片流带「演示数据」标识；`Select-String -Path apps\pc\src\features\home\RecommendedProducts.tsx -Pattern '演示数据'` 命中 ≥ 1。

## 2. 导航与登录落地

- [ ] 2.1 注册表给 S-04（红黑榜 `/rankings`）与 G-08（画像管理 `/me/profile`）补 `nav` 字段（消费端分组），`delivery` 与其余字段一字不动。验证：dev 下消费角色侧栏出现这两个入口且均可点通；`registry.test.ts` / `RootLayout.test.tsx` 的菜单断言同步。
- [ ] 2.2 `packages/shared/src/status.ts` 的 `ROLE_HOME_ROUTE` 把 `OPERATOR`、`WORKER` 改指 `'/'`，并在注释里写明「两条端本期 PC 零页面」。验证：`packages/shared/src/status.test.ts` 断言两个角色落地为 `/`；`pnpm --filter @minsheng/shared exec tsc --noEmit` 通过。
- [ ] 2.3 `router.tsx` 的 `PREFIX_TREES` 摘除 `ops` / `rider` 两项（挂开关保留代码）；`RiderLayout.tsx` / `OpsLayout.tsx` 保留文件不删。验证：dev 下 `/ops`、`/rider` 落「页面不存在」；`router.test.tsx` 补两条断言。

## 3. 异常页重做

- [ ] 3.1 `ForbiddenPage` 改为居中结果卡（`@minsheng/ui` 的 `Empty` 或 `PageLayout + Empty` 组合），保留 `aria-label="无权限态"` 与 `data-testid="forbidden-back"`。验证：`access.test.tsx` / `RequireAuth.test.tsx` 既有断言不改仍通过；dev 下 `/supervise`（消费角色）呈现居中状态页。
- [ ] 3.2 `NotFoundPage` 同款重做，保留「页面不存在」语义与 `data-testid`。验证：dev 下访问任意未登记路径呈现居中状态页；`router.test.tsx` 断言不变。
- [ ] 3.3 `RouteFallback` 由纯文本改为 `@minsheng/ui` 的骨架/加载件（与最终内容同构）。验证：`router.test.tsx` 的懒加载回退断言调整为按 `role="status"` 定位。

## 4. 文档与收尾

- [ ] 4.1 `docs/adr/03-裁剪说明.md` §3.2 的「删卡」四行标注「已执行（本变更）」：`RecommendedProducts` 保留但去跳转并标「演示数据」、`TrustedSuppliersCard` 下线、`TodayReminder` 下线、`ShopPosts`（商户动态）下线；§3.2 关于 Ops / Rider 布局的结论按 2.3 回写。验证：`Select-String -Path docs/adr/03-裁剪说明.md -Pattern '已执行' -Encoding UTF8` 命中 ≥ 4。
- [ ] 4.2 在 `AI_DEV_LOG/2026-11-26.md` 记录本次收口（需求 → 动作 → 产出物 → 验证），并在 `AI_DEV_LOG/README.md` 索引补一行。验证：文件存在且含「trim-pc-to-delivered-scope」。
- [ ] 4.3 全量门禁：`openspec validate trim-pc-to-delivered-scope --strict` 通过；`pnpm -r exec tsc --noEmit` 通过；`pnpm test` 全绿；`pnpm lint` 无未使用变量告警。
- [ ] 4.4 dev 逐屏点验清单（一次性走完）：消费角色——侧栏 3 项（找好店 / 红黑榜 / 我的画像）全可达、首页 3 个快捷入口全可达、首页无「今日提醒」与两张已裁卡、推荐卡点击不跳转、`/shops/:id` 无店铺动态区且不请求 civic、`/inspections` 落 404、`/orders` 落 404；经营与监管角色——侧栏分组不变、`/supervise` 与 `/workspace` 正常；异常页——未登录重定向、无权限居中态、未登记路径 404 态。验证：以上 10 条逐条截图或控制台证据记入 4.2 的日志。