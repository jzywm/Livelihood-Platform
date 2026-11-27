# Proposal

## Why

PC 端已定位为经营端 + 监管端后台（`docs/adr/11-决策记录.md` D31），但现有外壳仍是手写 flex 加内联样式：没有全局样式基线（`body` 8px 白边、按钮不继承字体、页面无底色）、没有 hover/focus 过渡（内联样式写不出伪类）、33 个 UI 组件里图标与强调色从未使用，侧栏还留有一条 43×1592px 的全高「收起」竖条。13 个后台页面都长在这套外壳上，先修外壳才能避免 13 页各自重复踩坑。

## What Changes

- 补应用级视觉基线：`body`/`#root`/`box-sizing` 重置、页面底色取令牌、原生 `button` 继承字体、favicon；字体声明与运行环境对齐（不加载未分发的普惠体）。
- `AppHeader`/`SideNav` 内部改为 Ant Design 5 的 `Layout.Header`/`Sider`/`Menu`，**对外 props 签名保持不变**，四个既有页面零改动。
- `RootLayout` 改为 `Layout + Sider + Header + Content`，删除全高「收起」条；保留「未登录不渲染导航」与 `<nav>` 地标。
- 联调切换准备：vite dev 增加同源代理（`VITE_API_BASE_URL` 指向网关时无跨域）；交付《真联调切换清单》；把三条联调纪律写入 design 供后续提案引用。
- **BREAKING**：侧栏与顶栏的 DOM 结构与折叠交互变化（折叠改由 `Sider` 承担，侧栏项由 `button` 变 `Menu` 项），依赖 `data-selected`/`data-group-key`/`aria-current` 的断言需按新结构重写。

## Capabilities

### New Capabilities

- `platform-frontend-backoffice-shell`: 后台外壳的应用级视觉基线、`Layout/Sider/Menu/Header` 装配、导航地标与选中态可达性、以及「联调通道关闭后页面仅经网关取数」的切换口径。

### Modified Capabilities

（无。`platform-frontend-routing` 的导航派生要求不变，本变更只更换呈现层。）

## Impact

- 代码：`packages/ui/src/components/AppHeader.tsx`、`SideNav.tsx`、`packages/ui/src/index.tsx`、`apps/pc/src/layouts/RootLayout.tsx`、新增 `apps/pc/src/styles/`（全局基线）；`apps/pc/vite.config.ts`（dev proxy）。
- 测试：`AppHeader.test.tsx`（4 例）、`SideNav.test.tsx`（4 例）、`RootLayout.test.tsx`（22 例）、`acceptance.test.tsx`（7 例）需按新结构改写；`registry.gate.test.ts` 的源码扫描口径不变。
- 依赖：`@ant-design/icons`（导航图标，按需引入）原计划新增为 `packages/ui` 依赖；**实施期决议本期不引入**（本机 registry 不可达，导航项改用文本/自绘图标，见 design 的 Open Questions 决议），后续变更可补装。
- 度量：首屏入口基线 585,552 B raw / 191,857 B gzip9（2026-11-20 第七轮），本变更后必须复测并登记。
- 不在本变更内：13 个后台页面本体（见 `add-manage-backoffice-pages` / `add-supervise-pages`）。