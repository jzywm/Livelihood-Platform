# Tasks

## 1. 注册表交付归属

- [x] 1.1 为 `RouteEntry` 增加 `delivery: 'in-scope' | 'base' | 'out-of-scope'`，并按 D31 给 109 条赋值（10 主线 / 5 底座 / 94 非 PC 承载；连 1.2 新增的 M-41、R-22，主线共 12 条）；验证：`registry.test.ts` 的逐条断言与计数断言更新后通过
- [x] 1.2 新增 M-41（秒杀活动配置，`/manage/seckill`）与 R-22（红黑榜管理，`/supervise/rankings`），并同步 `IA_SECTION_3`；验证：条目数变为 111，`path` 唯一性断言通过
- [x] 1.3 更新 `registered.test.ts` 的路径集合；验证：可路由条目为 16 条（11 条有 path 的主线 + 5 条底座；G-10 助手浮层无独立路由），基础设施路由仍为 2 条

## 2. 路由收敛

- [x] 2.1 `router.tsx` 只挂载 `in-scope` 与 `base` 条目；验证：`router.test.tsx` 通过，非 PC 承载路径不再渲染页面本体
- [x] 2.2 `NotFoundPage` 读取注册表：命中已登记的非 PC 承载路径时渲染「由小程序端承载」说明与返回入口；验证：`/market` 显示说明、随机路径仍显示页面不存在
- [x] 2.3 更新 `acceptance.test.tsx` 与 `access.test.tsx` 的路由面断言；验证：两文件全部用例通过

## 3. 导航与白名单

- [x] 3.1 为 11 条有路由的主线条目（in-scope 12 条中 G-10 无独立路由）分配「工作台 / 经营 / 监管 / 公共」四组导航并排序；验证：`RootLayout.test.tsx` 的分组断言按角色通过
- [x] 3.2 白名单改为「PC 主线 ∩ 可进入」，并在主线条目上重标注可跳转项；验证：`whitelist.test.ts` 通过，后台角色白名单不含底座页面

## 4. 演示身份

- [x] 4.1 会话层支持注入 `MERCHANT` / `REGULATOR`（联调通道 `/acc/me` 或演示登录），守卫保持生效；验证：两种身份分别落到 `/workspace` 与 `/supervise`，跨角色访问仍被拒绝
- [x] 4.2 跑全量门禁；验证：`pnpm lint` / `pnpm typecheck` / `pnpm test` 三条 exit 0