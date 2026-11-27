# Tasks

## 1. 应用级视觉基线

- [x] 1.1 新增 `apps/pc/src/styles/base.css`（`body`/`#root`/`box-sizing`/原生 `button` 字体继承/页面底色取 `--color-bg-page`），在 `main.tsx` 引入；验证：dev 下打开任一页面无 8px 白边、无由外边距导致的纵向多余滚动条
- [x] 1.2 删除 `designTokens.fontFamily.sans` 中不存在的 `"Alibaba PuHuiTi 3.0"` 声明，改为系统中文栈并重生成 `tokens.css`；验证：`pnpm --filter @minsheng/ui gen:tokens` 后产物无差异，字体族断言通过
- [x] 1.3 补 favicon（`apps/pc/public/` 与 `index.html`）；验证：构建产物含图标文件，浏览器标签页不显示默认图标〔实施期 Ruling F：`vite.config.ts` 的 `build.copyPublicDir: false`（`public/` 只放 MSW worker、不得进产物）使 `public/favicon.svg` 永远进不了 dist，故图标改放 `apps/pc/src/assets/favicon.svg` 并在 `index.html` 引用，由 Vite emit 成 `./assets/favicon-<hash>.svg`；`public/` 下不留 favicon〕

## 2. 外壳替换

- [x] 2.1 `AppHeader` 内部改为 `Layout.Header` + `Dropdown` + `Badge`，`AppHeaderProps` 签名不变；验证：`AppHeader.test.tsx` 4 例通过，四个既有页面无需改动
- [x] 2.2 `SideNav` 内部改为 `Menu`，外保留 `<nav aria-label>` 并注入 `data-item-key`/`data-selected`/`aria-current`；验证：`SideNav.test.tsx` 4 例通过，导航地标与当前项可被 `getByRole` 命中
- [x] 2.3 `RootLayout` 改为 `Layout/Sider/Header/Content`，删除全高「收起」条，折叠状态仍写 `uiStore`；验证：`RootLayout.test.tsx` 22 例通过，手测折叠后刷新仍保持〔Ruling G：布局容器下沉为 `packages/ui` 的 `AppShell`（页面层禁直连 antd）；Ruling H：`uiStore` 改为仅持久化 `sidebarCollapsed`（localStorage `msz-ui`/v1）〕
- [x] 2.4 按新结构改写 `acceptance.test.tsx` 中顶栏唯一性与场景切换项断言；验证：该文件 7 例通过〔实施期口径修正：该文件实为 9 个静态 `it` 块、参数化展开后 27 例（改前改后同为 27，未增删用例），故「7 例」为计划期的粗略估计；实测 27 passed〕
- [x] 2.5 在 `packages/ui/src/components/README.md` 补 `AppHeader`/`SideNav` 的透传面与收窄面声明；验证：两份声明存在，且每条收窄都有对应用例

## 3. 联调切换准备

- [x] 3.1 `apps/pc/vite.config.ts` 增加 `server.proxy`（`/api/v1` → `VITE_API_BASE_URL` 指向的网关）；验证：基地址指向 `http://localhost:8081/api/v1` 时 dev 请求无 CORS 报错
- [x] 3.2 新建 `docs/frontend/联调切换清单.md`，逐端点列出服务、网关放行、契约缺口与当前数据来源；验证：13 页所用端点全部入表，前置未满足项标注为「仍走联调通道」
- [x] 3.3 把三条联调纪律写入变更 design（mock 取自契约示例、写操作经意图层、页面不读 `DEV`）；验证：design 的 Decisions 与 Risks 两节均可检索到对应条目

## 4. 度量与收口

- [x] 4.1 构建并复测首屏体积，登记新基线（入口 raw / gzip9）；验证：`pnpm build` 通过，体积读数写入切换清单〔Ruling B：根 `package.json` 无 `build` 脚本，等价命令为 `pnpm build:pc`；实测入口 686,704 B raw / 221,742 B gzip9，旧基线 585,552 / 191,857，+101,152 B（+17.3%）/ +29,885 B（+15.6%），超 design 预估 +20~50KB 约一倍，已登记为后续动作〕
- [x] 4.2 跑全量门禁；验证：`pnpm lint` / `pnpm typecheck` / `pnpm test` 三条 exit 0