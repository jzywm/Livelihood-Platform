# Design

## Context

外壳现状：`RootLayout`（170 行）手写 flex 三栏并带一条 43×1592px 的全高「收起」按钮；`AppHeader`（213 行）与 `SideNav`（155 行）全部用内联 `style` 对象渲染，全仓只有 1 个 CSS 文件且只定义变量（`var(--*)` 消费 0 处）。设计令牌已定档（色彩/字号/间距/圆角/阴影），antd 主题映射也已就绪，但只有登录页用上了「浅底 + 白卡 + 阴影」。13 个后台页面将建立在这套外壳上。`apps/docs/` 目录在本仓不存在，视觉规范文档缺失，代码注释里的引用已悬空。

## Goals / Non-Goals

**Goals:**
- 让外壳具备产品级观感：无白边、有页面底色与层次、交互有 hover/focus 反馈。
- 把导航、顶栏、布局的呈现交给成熟的后台布局件，减少自绘面积。
- 保持既有语义与约束：导航仍由注册表派生、未登录不渲染导航、窄屏可用。
- 让「关掉联调通道即真联调」可执行、可核对。

**Non-Goals:**
- 不更换组件库（仍为 Ant Design 5），不引入 CSS-in-JS 方案或 Tailwind。
- 不改五个既有页面的业务逻辑与其测试意图。
- 不做暗色主题、不做多语言。
- 不实现 13 个页面本体。

## Decisions

### D1 外壳改用 antd `Layout/Sider/Menu/Header`

自绘外壳的根问题是内联样式写不出伪类与媒体查询，继续打磨只能靠堆 `onMouseEnter`。antd 的后台布局自带折叠、选中态、密度与键盘可达性，观感与后续 13 页的表格密度天然一致。
备选：继续自绘并补一层 CSS 文件（否决：仍要自己实现折叠/焦点/密度，工作量大且与表格风格割裂）。

### D2 封装留在 `packages/ui`，对外 props 不变

页面层禁止直连 antd（`eslint.config.mjs` 的 `no-restricted-imports`），所以 `AppHeader`/`SideNav` 只在内部替换实现，`AppHeaderProps`/`SideNavProps` 签名保持不变——四个既有页面零改动。
备选：页面直接引 antd（否决：击穿组件库唯一入口，13 页会把 antd 语义散到业务层）。

### D3 保留 `<nav>` 地标与自有 `data-*` 语义

antd `Menu` 渲染 `ul[role=menu]`，不是导航地标；选中态只有 class，没有 `aria-current`。因此在 `Menu` 外包一层 `<nav aria-label>`，并在菜单项 label 内注入 `data-item-key`/`data-selected`/`aria-current`。
备选：完全依赖 antd 语义（否决：读屏导航地标丢失，且现有 15 处 `getByRole('navigation')` 断言全红）。

### D4 全局基线用一份极小 CSS，不用 CSS-in-JS

`body`/`#root`/`box-sizing`/按钮字体继承/页面底色这五条是**文档级**规则，放在 `apps/pc/src/styles/base.css` 一处引入即可；样式优先级也最低，不会压过 antd。
备选：用 antd `App` 组件的样式或 `ConfigProvider` 的 token（否决：两者都不管 `body` 外边距与原生按钮字体）。

### D5 折叠由 `Sider` 的 trigger 承担，`uiStore` 只做持久化

删除全高「收起」条；折叠入口回到侧栏底部（antd 原生位置），折叠状态仍写入 `uiStore` 以保持刷新后一致。
备选：保留顶栏折叠按钮（保留亦可，但需再维护一套按钮样式；本期从简）。

### D6 联调切换只认环境变量，页面不读 `DEV`

接口基地址只来自 `VITE_API_BASE_URL`，联调通道只由 `VITE_MSW_ENABLED` + 构建期常量控制。开发态指向网关时经 vite `server.proxy` 同源转发，避免 CORS 与 Cookie 语义问题。
备选：页面内用 `import.meta.env.DEV` 分流（否决：`vite dev` 下恒真，后端就绪后仍返回占位数据——现有首页 5 个数据区正是这个问题）。

**实施期补充（三条裁决，2026-11-22）**：

1. **代理前缀由基地址路径段派生，不做 rewrite**：入口 nginx 是 `location /api/`（不重写路径），网关谓词要求 `/api/v1/<svc>/**`；base 写 `.../api` 则前缀就是 `/api`，写 `.../api/v1` 则前缀是 `/api/v1`。rebase 时由 base 决定，代理层不替页面补 `/v1`。
2. **`changeOrigin: false`**：网关启用了 `PreserveHostHeader`，ACC 的 R-A15 同源校验比较 `Origin` 与请求自身 `Host`；dev 下两者都是 `http://localhost:5173`（或 `--port` 指定端口），改成 `true` 会让 Host 变成 `localhost:8081`，refresh/logout 会被判成跨源 401。代价：直连带 `server_name` 的入口时需改 `true` 并补 `X-Forwarded-*`（已写进 `vite.config.ts` 注释）。
3. **dev 态把绝对基地址收敛为路径段**：任务只写「增加 `server.proxy`」，但 base 是 `http://localhost:8081/api/v1` 这类绝对地址时，浏览器会直连网关、绕开代理并触发 CORS——这正是任务验收「基地址指向网关时 dev 请求无 CORS 报错」要否掉的状态。因此仅在 `serve`（dev）态把注入的 `VITE_API_BASE_URL` 收敛为路径段（如 `/api/v1`），请求回到 dev server 自身 origin 再被代理接管；**构建期不改**（Electron `file://` 仍用绝对地址），页面与 `api-client` 一行不动，仍只经环境变量切换。
4. `/api` 与 `/api/v1` 的统一属 `docs/联调口径/pending.md` 的 P-01（状态待定，归口「用户 / 前端+网关会话」），**不在本变更内拍板**；本变更只保证代理机制对两种写法都成立。

### D7 字体不引入 webfont，删除不存在的字体声明

`"Alibaba PuHuiTi 3.0"` 在本仓没有任何分发文件，声明只会永久回落到系统字体。本期改为系统中文栈（`PingFang SC`/`Microsoft YaHei`），并把数字栈保留给金额与编号。
备选：打包普惠体（否决：体积与授权成本，且与「面试演示」目标不匹配）。

### D8 联调三条纪律（后续提案与 13 个页面统一引用）

联调切换的失败模式几乎都出在三个地方：mock 自拟字段、写操作各页自己拼请求、页面偷读 `DEV` 分流。三条纪律作为跨变更口径固定下来：

1. **mock 取自契约示例**：mock 响应体一律照抄 `services/*/docs/openapi.yaml` 的 schema 示例（`example`/字段默认值），不得自拟字段名、枚举值或错误码；契约变动的顺序是「先改 `openapi.yaml`，再改 mock」。
2. **写操作经意图层**：页面不得直接拼请求体与幂等键，写操作统一经 `useIntentKey`/`intentStorage` 的意图层产出幂等键与意图序号，避免刷新、重试、双击造成的重复提交。
3. **页面不读 `DEV`**：页面层禁止出现 `import.meta.env.DEV` 分流数据来源；数据来源只由 `VITE_API_BASE_URL` 与 `VITE_MSW_ENABLED` 决定（与 D6 同一口径，D6 管「怎么切」，本条管「不许在页面里切」）。

备选：由各页自行判断环境与数据来源（否决：`vite dev` 下 `DEV` 恒真，后端就绪后仍返回占位数据——首页 5 个数据区正是这个问题）。

### D9 布局容器下沉到 `packages/ui`，折叠态改为持久化（实施期新增范围）

实施 2.3 时发现两处工件与实现互相矛盾，按「改工件、不改实现方向」处理（2026-11-22）：

1. **`Layout/Sider/Content` 不可能出现在 `RootLayout` 里**：`eslint.config.mjs` 的 `no-restricted-imports` 对 `apps/pc/**` 与 `packages/*/src/**` 同时生效——页面层不得直连 antd（D2），而 tasks 2.3 要求 `RootLayout` 直接用 antd 布局件，两者无法同时成立。**裁决**：在 `packages/ui` 新增并导出 `AppShell`（内部用 antd `Layout/Sider/Content`，折叠入口用 `Sider` 原生 trigger，宽度沿用旧 `SideNav` 的 200/64），`RootLayout` 只负责装配 `AppShell` + `AppHeader` + `SideNav` + 路由出口。这样 D1 的呈现与 D2 的封装边界同时成立。
2. **「折叠后刷新仍保持」与既有 store 契约冲突**：`apps/pc/src/stores/uiStore.ts` 原注释明写「不持久化到浏览器存储（刷新回到默认值是可接受的取舍）」，tasks 2.3 的验收却要求刷新仍保持。**裁决**：把 `sidebarCollapsed` 纳入 `persist`（`partialize` 只落这一项，`workbenchTitle` 不落盘；key `msz-ui`，version 1），并同步改掉 store 注释，使其不再与实现相反。

代价：新增一个公共组件与配套用例（`AppShell.test.tsx`，避免拉低 80% 覆盖率门槛）；`uiStore` 契约由「不持久化」改为「仅折叠态持久化」，属行为变更，已在本文档与 tasks 的验收口径中对齐。

## Risks / Trade-offs

- [内联样式优先级高于 antd 主题] → 同一批清掉页面里的排版内联样式，只保留布局属性；否则会出现「骨架变 antd、内容还是老样子」的割裂。
- [换 DOM 结构导致约 37 个用例红] → D3 的 `data-*` 注入 + 保留 `<nav>` 可让大部分断言原样通过；逐文件改写而非整批重写。
- [首屏体积增长] → `Menu/Layout` 为增量，预估 +20~50KB raw；以构建复测为准并登记新基线，超阈值则改为按需引入。
- [`@ant-design/icons` 为新增依赖] → 只允许从 `packages/ui` 内部按需引入；页面层仍禁直连。
- [视觉规范文档缺失，改完无依据] → 本变更的 spec 与 design 即作为新的视觉基线文档，归档时同步补 `docs/` 索引。
- [mock 与契约漂移（D8-1）] → mock 必须取自 `openapi.yaml` 示例；缺口逐端点登记在 `docs/frontend/联调切换清单.md`，契约一改先改 openapi 再改 mock，评审以「mock 字段能否在 openapi 中找到出处」为准。
- [写操作重复提交、幂等键散落各页（D8-2）] → 写操作统一经意图层；页面自行拼请求体视为违规，评审按 D8-2 拦截，重复提交由意图层幂等键兜底。
- [页面偷读 `DEV` 造成「切换开关形同虚设」（D8-3）] → 与 D6 同源风险；源码扫描（`registry.gate.test.ts` 一类门禁）应把 `import.meta.env.DEV` 直读纳入扫描面，切换清单里标注每页实际数据来源以便复核。
- [新公共组件 `AppShell` 引入一层封装（D9-1）] → 页面层拿到的是「已装好的外壳」而非裸 antd；代价是布局参数的扩展要改公共包，收益是 D2 的边界不被击穿、13 个后台页装配一致。评审以「页面层是否出现 antd 直连」为准。
- [`uiStore` 由不持久化改为折叠态持久化（D9-2）] → 刷新后折叠态与登出前一致，但浏览器存储里多一个 `msz-ui` 键；只落 `sidebarCollapsed`，`workbenchTitle` 仍随会话重置，避免把工作台标题变成跨会话脏值。
- [折叠态 64px 侧栏放不下分组标题] → antd `Menu` 折叠默认宽度 80px，`Sider` 折叠宽度是 64px（`SideNav` 以 `width:100%` 跟随），分组标题在 64px 里被 `textEllipsis` 截断、视觉上基本不可读。可访问性未退化（折叠态名称仍可被读屏取到），视觉上接受现状；若要修，优先级是「折叠态隐藏分组标题」或「折叠宽度放宽到 80」。**不在本变更内修**，登记为视觉基线已知折衷。
- [外壳的受控折叠与可选回调] → `AppShell` 的 `onCollapse` 为可选，不传时点 trigger 是静默空操作（antd 仅在未传 `collapsed` 时自管）。装配层 `RootLayout` 恒传 `onCollapse`，但公共件被别处误用时不会报错；后续可在 `AppShell` 加 dev 断言。

## Migration Plan

1. 先落 D4/D7（基线 + 字体），此时无结构变化，测试应全绿；
2. 再落 D1/D2/D3/D5（外壳替换），逐文件改写测试；
3. 最后落 D6（proxy + 切换清单），不触碰页面代码。
   回滚：D4/D7 回退新增的 CSS 与字体声明；D1~D5 回退 `RootLayout`/`AppHeader`/`SideNav` 三个文件即可恢复原状。

## Open Questions

- ~~导航图标采用 `@ant-design/icons` 还是扩充自绘集？~~ **已决议（2026-11-22，实施期）**：本期**不新增** `@ant-design/icons` 依赖——本机 npm registry 不可达、`packages/ui/node_modules` 未链接该包，且依赖与 lockfile 变动超出本变更任务写域；导航项用纯文本，确需图形时用 `packages/ui/src/icons/index.tsx` 既有自绘集。代价：导航观感弱于 proposal 描述的图标方案，可在后续变更补装（不影响 spec 与任务拆分）。
- 暗色主题是否进入路线图？（本期不做，不影响本变更）