# Tasks

## 1. 摘消费点（开关常量 + 条件渲染）

- [x] 1.1 新增下线开关常量文件（如 `apps/pc/src/features/home/offScopeEntries.ts`），导出 `PC_CONSUMER_OFFSCOPE_ENTRIES = false` 并在文件头写明「false = 消费端非 PC 入口全部下线；改 true 即整组恢复」，供首页与兜底页共用。**裁决 R-11**：执行侧栏过滤不随本开关——「消费端侧栏只列 PC 交付面内页面」是路由不变量（`platform-frontend-routing` 要求恒成立），改 true 也不应让 6 条死链回到菜单，故侧栏由 `isRoutableEntry` 无条件过滤（见 1.7 / R-10），1.1 原文的「侧栏共用」口径作废。验证：`pnpm --filter @minsheng/pc exec tsc --noEmit` 通过；该常量被 §1.2~§1.6 与 §1.8 引用（`Select-String -Pattern 'PC_CONSUMER_OFFSCOPE_ENTRIES'` 命中 ≥ 6 处，按代码行计、不含文件头注释）。
- [x] 1.2 `QuickEntries` 改为三个真实入口（`/shops`、`/rankings`、`/me/profile`），网格由四列改三列；原「查真伪（扫码）/ 我要投诉 / 热线」三项保留代码并挂在开关之后。验证：`QuickEntries.test.tsx` 断言三个入口可点且分别落三个路径，并断言「查真伪」「我要投诉」「热线」在开关关闭时不存在。
- [x] 1.3 首页下线三个数据区：`TodayReminder` 整块、`TrustedSuppliersCard` 整卡、`RecommendedShopsCard` 整卡（均挂在开关之后）；三卡网格改单卡布局。验证：`HomePage.test.tsx` / `router.test.tsx` 同步分区地标断言（`今日提醒` 分区与三卡网格不再渲染，`优质小店榜单` 分区只剩红黑榜卡），测试全绿。
- [x] 1.4 `RecommendedProducts` 摘掉卡片外层 `<Link>`（保留卡片的展示内容与 `data-testid`），开关打开时恢复跳转。验证：`RecommendedProducts.test.tsx` 断言点击商品卡后 `location.pathname` 不变。
- [x] 1.5 `placeholders.tsx` 的「该能力由小程序端承载」分支挂开关，关闭时直达 `out-of-scope` 路径与未登记路径同语义落「页面不存在」；`outOfScopeRoute` 保留不删。验证：`access.test.tsx` 断言直达 `/inspections` 呈现「页面不存在」而非承载说明。
- [x] 1.6 `routes/pages.ts` 的 `'S-21': CheckoutPage` 映射挂开关，关闭时 `/orders` 落「页面不存在」。验证：dev 下访问 `/orders` 呈现 404 态；`pages.test.tsx` 对应断言更新。
- [x] 1.7 `registry.ts` 的 `legacyNavGroups` 增加 `isRoutableEntry(entry)` 过滤（交付归属 ∈ {PC 主线, 技术底座}）。**裁决 R-10**：原文写的是 `isPcDelivered`（只认 `in-scope`），照原文做会把 `base` 的找好店 S-01 与红黑榜 S-04 一并摘掉，与 `platform-frontend-routing` 规范「PC 主线**或**技术底座」及 4.4「侧栏 3 项」直接冲突，故以规范为准；后台分支仍用 `isPcDelivered`（底座不进后台四组）。验证：`registry.test.ts` 新增断言——消费角色取 `navGroupsFor([CONSUMER])` 时结果不含 6 条 `out-of-scope` 条目（S-07 / S-10 / S-13 / S-17 / S-22 / S-23）。
- [x] 1.8 `ShopPosts`（店铺动态）整卡下线并挂同一开关：`/shops/:id` 不再渲染动态区、不再请求已删除的 `GET /civic/posts`（`services/civic` 目录不存在、网关 8 条路由无 civic，dev 仅靠 mock 应答；ADR §3.2 点名要删，原任务表漏项）。验证：`ShopDetailPage.test.tsx` 断言开关关闭时动态区不渲染且 `civic.listPosts` 未被调用；`pnpm --filter @minsheng/pc exec tsc --noEmit` 通过。
- [x] 1.9 首页「今日推荐商品」卡片流补「演示数据」标记：ADR §3.2 对 `RecommendedProducts` 的保留口径是「保留 + 数据仍走 mock，需标演示数据」，原任务只做了「去跳转」。验证：`RecommendedProducts.test.tsx` 断言成功态卡片流带「演示数据」标识；`Select-String -Path apps\pc\src\features\home\RecommendedProducts.tsx -Pattern '演示数据'` 命中 ≥ 1。

## 2. 导航与登录落地

- [x] 2.1 注册表给 S-04（红黑榜 `/rankings`）与 G-08（画像管理 `/me/profile`）补 `nav` 字段（消费端分组），`delivery` 与其余字段一字不动。验证：dev 下消费角色侧栏出现这两个入口且均可点通；`registry.test.ts` / `RootLayout.test.tsx` 的菜单断言同步。
- [x] 2.2 `packages/shared/src/status.ts` 的 `ROLE_HOME_ROUTE` 把 `OPERATOR`、`WORKER` 改指 `'/'`，并在注释里写明「两条端本期 PC 零页面」。验证：`packages/shared/src/status.test.ts` 断言两个角色落地为 `/`；`pnpm --filter @minsheng/shared exec tsc --noEmit` 通过。
- [x] 2.3 `router.tsx` 的 `PREFIX_TREES` 摘除 `ops` / `rider` 两项（挂开关保留代码）；`RiderLayout.tsx` / `OpsLayout.tsx` 保留文件不删。验证：dev 下 `/ops`、`/rider` 落「页面不存在」；`router.test.tsx` 补两条断言。

## 3. 异常页重做

- [x] 3.1 `ForbiddenPage` 改为居中结果卡（`@minsheng/ui` 的 `Empty` 或 `PageLayout + Empty` 组合），保留 `aria-label="无权限态"` 与 `data-testid="forbidden-back"`。验证：`access.test.tsx` / `RequireAuth.test.tsx` 既有断言不改仍通过；dev 下 `/supervise`（消费角色）呈现居中状态页。
- [x] 3.2 `NotFoundPage` 同款重做，保留「页面不存在」语义与 `data-testid`。验证：dev 下访问任意未登记路径呈现居中状态页；`router.test.tsx` 断言不变。
- [x] 3.3 `RouteFallback` 由纯文本改为 `@minsheng/ui` 的骨架/加载件（与最终内容同构）。验证：`router.test.tsx` 的懒加载回退断言调整为按 `role="status"` 定位。

> **执行记录（2026-11-27，1.1~3.3 共 15 条）**
>
> - 分工：15 条切成 11 个实现组（G0~G13）并发落地，`G6` 承担 1.3/1.5/2.3/3.1~3.3 六条（同批文件），`G2` 承担 1.4+1.9（同文件）。
> - 独立验收：3 支只读验收者与实现者不同 agent，各自重跑命令、核对写域白名单后给 **PASS**——`V1`（1.1/1.2/1.4/1.6/1.9）、`V2`（1.7/1.8/2.1/2.2）、`V3`（1.3/1.5/2.3/3.1/3.2/3.3），共 18 条非阻断 GAP 全部登记于本文件与下方收口表。
> - 全量门禁（冻结后单跑）：`pnpm lint` exit 0；`pnpm typecheck` exit 0（4 个 tsconfig）；`pnpm test` exit 0（**185 文件 / 2346 用例**，196.56 s）；`openspec validate --all --strict` exit 0；`git diff --check` exit 0。
> - 裁决留痕：R-4（开关常量显式 `: boolean`）、R-6（`scopeOfRole` 改显式映射，落地与能力域拆开）、R-7（打开态不要求自动化用例）、R-9（两入口副标题定稿）、R-10（消费端侧栏判据 `isRoutableEntry`）、R-11（侧栏不随开关）、R-12（运营/骑手见「我的画像」属已知取舍）、R-13（后台侧栏能力域优先于分组名），均已回写 design.md。
> - 全量门禁捞到一条逐组验收看不见的公共回归：`LoginPage.test.tsx` 两条 `OPERATOR → /ops` 落地断言（该文件不在任何写域），由 `G11` 修复后复跑转绿。

## 4. 文档与收尾

- [x] 4.1 `docs/adr/03-裁剪说明.md` §3.2 的「删卡」四行标注「已执行（本变更）」：`RecommendedProducts` 保留但去跳转并标「演示数据」、`TrustedSuppliersCard` 下线、`TodayReminder` 下线、`ShopPosts`（商户动态）下线；§3.2 关于 Ops / Rider 布局的结论按 2.3 回写。验证：`Select-String -Path docs/adr/03-裁剪说明.md -Pattern '已执行' -Encoding UTF8` 命中 ≥ 4。
      **✅ 已完成（2026-11-27）**：`grep -c '已执行' docs/adr/03-裁剪说明.md` → **6**（≥4）；四行均带「已执行（trim-pc-to-delivered-scope，2026-11-27）」；布局行改为「只保留 Manage / Supervise，Ops 与 Rider 两棵前缀树已摘、布局文件保留不挂路由」，并在行内与表下备注双重留痕「本条修订 D31/D17 原结论」；`git diff --stat` 仅该文件，§3.1 与其余小节零改动。
- [x] 4.2 在 `AI_DEV_LOG/2026-11-26.md` 记录本次收口（需求 → 动作 → 产出物 → 验证），并在 `AI_DEV_LOG/README.md` 索引补一行。验证：文件存在且含「trim-pc-to-delivered-scope」。
      **✅ 已完成（2026-11-27）**：`AI_DEV_LOG/2026-11-26.md` 落地 133 行（四要素 + 13 条裁决摘要 + dev 点验「10 条已验 / 3 条未验」+ 文末「已知未验证项」与替代证据），`grep -c 'trim-pc-to-delivered-scope'` → **8**；`AI_DEV_LOG/README.md` 索引追加 1 行（`+6/-0`，既有行零改动）。**注意**：`AI_DEV_LOG/*` 被 `.gitignore:109` 忽略（ADR §四 既定策略「全量本地 + 3 篇入库」），故该日志只存本地盘、不入库；索引行入库。
- [x] 4.3 全量门禁：`openspec validate trim-pc-to-delivered-scope --strict` 通过；`pnpm typecheck` 通过；`pnpm test` 全绿；`pnpm lint` 无未使用变量告警。**裁决 R-14**：原文写的 `pnpm -r exec tsc --noEmit` 在本仓必然失败——`apps/miniprogram` 是 uni-app 工程、没有 tsconfig，递归执行会以 `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL` 退出（实测 exit 1，报错点即 miniprogram）。仓库注册的类型门禁是根 `package.json` 的 `pnpm typecheck`（覆盖 `apps/pc` 与 4 个 packages），本条以它为准；小程序端的类型由自身构建链保证，不在本次门禁口径内。
      **✅ 已完成（2026-11-27，冻结后单跑）**：`pnpm lint` exit 0；`pnpm typecheck` exit 0；`pnpm test` exit 0（**185 文件 / 2346 用例**，196.56 s）；`openspec validate --all --strict` exit 0（18 items / 0 failed）；`git diff --check` exit 0。全程无 `skip` / `only`。
- [x] 4.4 dev 逐屏点验清单（一次性走完）：消费角色——侧栏 3 项（找好店 / 红黑榜 / 我的画像）全可达、首页 3 个快捷入口全可达、首页无「今日提醒」与两张已裁卡、推荐卡点击不跳转、`/shops/:id` 无店铺动态区且不请求 civic、`/inspections` 落 404、`/orders` 落 404；经营与监管角色——侧栏分组不变、`/supervise` 与 `/workspace` 正常；异常页——未登录重定向、无权限居中态、未登记路径 404 态。验证：以上 11 条逐条截图或控制台证据记入 4.2 的日志。
      **✅ 已完成（2026-11-27，dev 实操 11/11 条）**：
      - 消费角色（`CONSUMER` 登录）：侧栏恰好 3 项且**全部点通**——找好店→`/shops`（14 家商户、分页正常）、红黑榜→`/rankings`（`GET /cred/redblack` 200）、我的画像→`/me/profile`（`/profile/me`、`/habits`、`/audit`、`/feeds`、`/guidance` 五个接口全 200）；首页快捷入口 3 个且带 R-9 副标题；首页无「今日提醒」分区；榜单分区只剩红黑榜一卡；推荐流顶部有 `演示数据` 徽标；点击推荐卡后 URL 仍为 `/`。
      - 一店一档：`/shops/:id` 加载了 `ShopPosts.tsx` 与 `data/posts.ts` **模块**（代码保留、未物理删除）但网络无 `/civic/posts` 请求（关闭态不取数）。
      - 异常页：`/inspections`、`/orders` 落居中「页面不存在」；未登录访问受守卫路由被重定向到 `/auth/login`；未登记路径 `/nope-xyz` 落同一「页面不存在」组件。
      - 经营 / 监管：`loginAsDemo('REGULATOR')` → `/supervise` 渲染监管工作台（KPI：证照临期 1 / 受信主体 14 / 资金待对账 2 / 榜单条目 13），侧栏「工作台 + 监管」分组；`loginAsDemo('MERCHANT')` → `/workspace` 渲染经营工作台（待发货 1 单 / 待验收 1 单 / 信用分 88），侧栏「工作台 + 经营」五项分组。
      - 无权限态：`CONSUMER` 会话下访问 `/supervise` 渲染居中「无权限态」（`aria-label="无权限态"`、h1「无权限」、`Empty` 卡 + 「返回首页」链接），侧栏仍是消费端三项。
      - **方法留痕（可复现）**：会话只存内存、`token` 不落盘，整页导航必丢登录态，故用 `javascript:` URL 执行 `history.pushState(...) + PopStateEvent('popstate')` 做 SPA 导航，并用 `(await import('/src/stores/index.ts')).useSessionStore.getState().loginAsDemo(role)` 注入演示身份——两者都不改仓库代码、不新增文件。