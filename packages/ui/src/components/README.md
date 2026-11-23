# packages/ui · 组件约定:透传面 / 收窄面

> 本约定是 spec「每个组件必须声明透传面与收窄面」
> (`openspec/changes/add-frontend-shell-components`,tasks 1.1)的落地:
> 进入本包的每个组件 MUST 在文件头声明「哪些属性原样透传给底层组件库、哪些被收窄或改写」,
> 每个收窄面 MUST 有可执行断言;未声明透传面的新组件不得合入(评审口径)。

## 1. 为什么需要这个约定

`apps/docs/03-组件与交互规范.md` §1 承诺「升级 AntD 时只改 `packages/ui`」——该承诺只对
**收窄面**成立:全量透传(`AntXProps` 原样再导出)时,页面写的是底层 props 语义,底层组件库的
大版本变更会直接打穿到全部业务页面。存量组件历史上选择了全量透传(见 §4 技术债登记),
新组件自本约定起一律声明收窄面,存量按登记处理、不回溯修改。

## 2. 组件文件头注释模板

每个新组件的文件头 MUST 包含如下声明(按实际增删,**三段缺一不可**):

```
/**
 * <组件名>(<出处:spec Requirement 名 / tasks 编号>)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:<列出原样透传给底层组件的属性及去向;
 *   自绘展示件写「无——不透传任何底层属性」>;
 * - 收窄:<列出被收窄/改写/固化的属性及默认值与理由,如 maskClosable 固化 false>;
 * - 断言:<每个收窄面对应的用例名,落在同目录 *.test.tsx>。
 */
```

## 3. 断言范式(可复制)

收窄面断言沿用本仓「数据属性 + 可访问名称 + 结构断言」范式(先例:
`apps/pc/src/components/DataStateBoundary.test.tsx` 的 `data-state` 系列):

1. 状态/档位/选中一律暴露 `data-*` 数据属性(如 `data-state` / `data-tone` /
   `data-selected` / `data-verification`),测试据此断言,不依赖样式类名;
2. 用户可感知的名字用 `getByRole` / `getByText` 断言(按钮、链接、标题、导航);
3. 声明类违规在开发期经 `devAssert`(`./devAssert.ts`)打 `console.error`
   并**按降级行为继续渲染**(不抛错、不白屏),用例以 spy 断言违规被检出;
4. 同一容器节点在状态切换时不重建(先例:demo-region 切换四态仍为同一节点)。

`devAssert` 的条件在测试中必须双向覆盖:一次违规(断言触发)、一次合法(断言静默),
否则分支覆盖率会拖低全仓门禁(行/函数/分支 ≥80%)。

## 4. 既有全量透传组件(技术债登记)

| 组件 | 现状 | 处置 |
|---|---|---|
| `Table` / `Modal` / `Empty` / `Spin` | 全量透传 `AntXProps`,签名与底层同源;`TableColumn`(底层列类型)随 `Table` 再导出,是 design.md D1 的逃生舱 | 技术债:首批页面落地后按实际用法收窄;在此之前不回溯修改(变更 design.md D6、apps/docs/03-组件与交互规范.md §1.3)。新页面的表格主路径是下面的 `DataTable` |
| `Pagination` | 已收窄为六个显式 props:`current` / `pageSize` / `total` / `onChange` / `showSizeChanger` / `showTotal`,无 `...rest` | 已符合本约定(变更 `add-backoffice-data-table` · 任务 3.2;断言 `Pagination.test.tsx`) |
| `Form` | `children` 收窄为 `ReactNode`;`onFinish` 第二参数改收 `FormSubmitContext`(携带 `intentKey`),提交缺键抛错中止、组件不补键 | 已符合本约定(任务 3.1 / design.md D5;断言 `Form.test.tsx`) |
| `DataTable` / `columns`(`DataColumn` + 五工厂 + `toAntdColumns`) | 窄列 DSL:页面只声明列语义,不接触底层列类型;`DataTable` 只接 `DataColumn`,不包四态(design.md D3),排序只经 `onSortChange` 表态(D2);`amountColumn` 是 `columns` 的纯再导出 | 已符合本约定(任务 1.1 / 1.2 / 2.1–2.4;断言 `columns.test.tsx`、`DataTable.test.tsx`) |
| `Skeleton` / `StatusBadge` / `Timeline` | 自绘/收窄,令牌直取,违规走降级 | 已符合本约定 |
| 七类容器(`PageContainer`/`AppHeader`/`SideNav`/`Drawer`/`DangerConfirm`/`Feedback`/`Upload`) | 收窄面声明 + 断言,见各自文件头;外壳三件(含 `AppShell`)的完整对照表在 §5 | 本约定的第一批执行者 |
| `PageLayout` / `SectionTitle` | 自绘版式件:版心固定两档常量(`wide` 1200 / `narrow` 440),`title` 固定渲染 `h1`,`children` 原样渲染,不透传任何底层组件属性 | 已符合本约定;与 `PageContainer` 二选一,分工见两处文件头(design.md D7) |
| `Icon` | 自绘图标件:8 枚母题(`check`/`chain`/`scan`/`shield`/`credit`/`trace`/`search`/`arrow`)、24×24 网格、单色描边,`size` 只收 `20`/`16` 两档且必填,`tone` 五档语义色缺省 `default`(= 次要文字色 `colorTextSecondary`),可访问名称与装饰性二选一,不透传 svg 原生属性 | 已符合本约定;页面层取图标的唯一出口,页面 MUST NOT 内联 SVG/`<path d="…">`、MUST NOT 直连第三方图标包(design.md D6) |

## 5. 外壳三件:`AppHeader` / `SideNav` / `AppShell`

外壳三件是 antd 后台布局件(`Layout` / `Layout.Header` / `Layout.Sider` / `Layout.Content` /
`Dropdown` / `Badge` / `Menu`)在 `packages/ui` 内的二次封装(变更 `adopt-antd-backoffice-shell`,
design.md D1/D2/D3/D9-1)。**对外签名仍是自有的 `AppHeaderProps` / `SideNavProps` /
`AppShellProps`**,antd 的类型与子组件属性一处都不进入签名;页面只经本包导出面取用。

各条收窄都遵循同一条前提:**页面层没有外观覆盖通道**。尺寸、底色、边框、字号全部由封装层从设计
令牌取值——`AppHeader` 的入口按钮与根节点 `style`(`AppHeader.tsx:84-115`,字号 `token.fontSize`、
行高 `designTokens.lineHeight.body`),`SideNav` 的容器与菜单(`SideNav.tsx:120-137`,字体由
`UiThemeProvider` 的 `ConfigProvider` 主题统一注入,`packages/ui/src/index.tsx:27-35`);
`className` / `style` / `theme` 都不在 props 里,需要区分实例时用 `testId`(断言定位),
`SideNav` 另有 `ariaLabel`(可访问名称),不要指望传样式类绕过封装。
外壳件的结构类名(`.ant-layout-header` / `.ant-dropdown-trigger` / `.ant-badge-count` / `li[role=menuitem]`)
只作**结构锚点**,不作行为断言(与 §3「不依赖样式类名」同一口径),也不保证跨 antd 大版本稳定。

### 5.1 `AppHeader`(顶栏)

#### 5.1.1 透传面:调用方能传、语义原样保留

| # | 透传面 | 怎么用 | 出处 |
|---|---|---|---|
| P1 | `testId` | 落到根 `Layout.Header` 的 `data-testid`,缺省 `app-header` | `AppHeader.tsx:76`、`:104`;`AppHeader.test.tsx:40` |
| P2 | `brand` / `search` / `account` 三个 `ReactNode` 槽 | 节点原样渲染,各包一层定位容器(`data-header-brand` / `data-header-search` / `data-header-account`);封装层不改写槽内容本身(个人中心槽的 `ant-dropdown-trigger` 由 `Dropdown` 注入在包裹层,见 N4) | `AppHeader.tsx:116-123`、`:157-161`、`:206-215`;`AppHeader.test.tsx:77`、`:45`、`:102-104` |
| P3 | `onScan` / `onOpenFeeDisclosure` / `onOpenMessages` / `onScopeChange` 四个回调 | 传函数即渲染入口,不传即整块不渲染;点击原样回调,`onScopeChange` 回调被点项的 `key` | `AppHeader.tsx:43`、`:47`、`:49`、`:53`、`:137`、`:167`、`:175`、`:186`;`AppHeader.test.tsx:43-44`、`:112-114` |
| P4 | `<header>` 地标(banner)与 antd 结构类名 | `getByRole('banner')` 照常可命中;`.ant-layout-header` / `.ant-dropdown-trigger` / `.ant-badge-count` 可作结构断言锚点 | `AppHeader.tsx:103`、`:200`、`:210`;`AppHeader.test.tsx:37-39`、`:55`、`:104` |

`aria-*` 不在透传面:根节点不接受调用方给的 `aria-label`;可访问名称由封装层按槽位语义生成
(场景切换的 `<nav aria-label="场景切换">`、消息入口的 `aria-label`,`AppHeader.tsx:127`、`:98`、`:188`)。

#### 5.1.2 收窄面:刻意关闭的 antd 能力

| # | 收窄项 | 为什么 | 对应用例(断言) |
|---|---|---|---|
| N1 | 场景切换只由 `scopes` + `currentScope` 一对受控数据驱动:少于两项时切换器**整块不渲染**(外部无法强制打开,`onScopeChange` 传了也不出现);当前项改写为 `data-current="true"` 与 `aria-current="true"`,其余项不带 | IA「场景切换仅多角色账号下呈现」,单角色出现切换器是无意义的假入口 | 「单角色不渲染场景切换…」——`navigation`/「场景切换」为 `null`(`AppHeader.test.tsx:42`);「多场景渲染切换器…」——`:106-109` |
| N2 | `unreadCount` 被改写:只经消息按钮的 `aria-label` 表达(`消息，N 条未读`,`AppHeader.tsx:98`);`Badge` 外层 `aria-hidden="true"`;`overflowCount` 固定 99(显示 `99+`)、未读为 0 不渲染角标 | 角标数字不进可访问名称,避免读屏把「3」与名称重复播报;封顶不撑破角标 | 「未读数角标可达可访问名称:角标并入按钮名称,本身对读屏隐藏;封顶显示 99+」——`:53` 按全角名称命中、`:55-59` `.ant-badge-count` + `aria-hidden`、`:63-65` unread=0 无角标、`:68-71` 120 → `99+` |
| N3 | 任一槽位/回调缺省即**整块不渲染**(不是渲染后隐藏):无按钮、无切换器、无搜索、无个人中心,连 `Dropdown` 触发体都不挂载 | 不留空壳按钮/空下拉;槽位缺省即「无此能力」 | 「槽位缺省不渲染空壳:只给品牌时顶栏无按钮、无切换器、无搜索与个人中心」——`:80-85` |
| N4 | 槽位只收 `ReactNode`,不接 antd 子组件属性;`account` 仅作为 `Dropdown` 的触发体(Dropdown 只注入 `ant-dropdown-trigger` 类名,触发体内容仍是调用方节点) | design.md D2「对外 props 不变」,且避免 antd 语义散到业务层 | 「多场景渲染切换器:当前场景带 data-current,点击其他场景回调其 key」——`:102-104` |
| N5 | 账号下拉固化为 `Dropdown trigger={['click']} placement="bottomRight"` 且菜单项为空(`menu={{ items: [] }}`):`AppHeaderProps` 里没有账号菜单字段,封装层不臆造文案与交互 | 不造假入口;账号菜单契约确定后再接线 | 「账号菜单项恒空、开合不崩:有 account 时触发体存在,点击、聚焦与悬停都不出菜单项」——`:133-136` 触发体存在且 `data-header-account` 带 `ant-dropdown-trigger`、`:139` 交互前 `queryAllByRole('menuitem')` 为 0、`:142-146` click 不抛错且仍为 0(并断言无 `.ant-dropdown-menu-item`)、`:149-152` focus 不抛错仍为 0、`:155-158` mouseEnter 不展开(触发方式固定为 click) |
| N6 | 根节点固定为 `Layout.Header`,尺寸/底色/边框/行高/字号由封装层固化(56px、白底、1px 下边框、`token.fontSize`);`className` / `style` / `theme` / `prefixCls` 不开放 | spec「应用级视觉基线由上游统一提供」:13 页共享同一基线,不允许逐页覆盖出「骨架 antd、内容老样子」的割裂 | 「页面不得覆写外观:className / style / theme / prefixCls 不在 AppHeaderProps 里,类型层拒绝编译」——`:166-173` 四处 `@ts-expect-error` 反例(`className`/`style`/`theme`/`prefixCls`,约束一旦放宽,该指令会以「未使用」反过来让 `pnpm typecheck` 失败)、`:175-176` 运行期只校验类型层(四个反例均不可赋值);另「单角色…」`:37-40` 验证根节点固定为 `header.ant-layout-header`、`testId` 是唯一可传的定位钩子并落在 `data-testid` |

### 5.2 `SideNav`(侧边导航)

#### 5.2.1 透传面:调用方能传、语义原样保留

| # | 透传面 | 怎么用 | 出处 |
|---|---|---|---|
| P1 | `groups` | 分组 → antd `Menu` 的 `type:'group'` 项:分组 `label` 作标题、`data-group-key` 落在分组容器上;条目只取 `{ key, label }` | `SideNav.tsx:93-113`;`SideNav.test.tsx:50-55` |
| P2 | `selectedKey` | 受控选中:落到 `selectedKeys`;选中项同时带 `aria-current="page"` 与 `data-selected="true"` | `SideNav.tsx:100-107`、`:133`;`SideNav.test.tsx:33-35`(未选中项不冒充:`:39-41`) |
| P3 | `collapsed` | 落到 `inlineCollapsed` 与根节点 `data-collapsed="true"`;菜单项文字视觉隐藏、可访问名称保留 | `SideNav.tsx:104`、`:119`、`:132`;`SideNav.test.tsx:48`、`:57-58` |
| P4 | `onSelect` | 点击菜单项回调被点项的 `key`(**字符串**,不是 antd 的 `MenuInfo` 事件对象) | `SideNav.tsx:135`;`SideNav.test.tsx:66-67` |
| P5 | `ariaLabel` | `<nav aria-label>`,缺省「侧边导航」,可由装配层按角色改称 | `SideNav.tsx:87`、`:117`;`SideNav.test.tsx:29`、`:79-80` |
| P6 | `testId` | 落到 `<nav>` 的 `data-testid`,缺省 `side-nav` | `SideNav.tsx:88`、`:118`;装配层断言按 `role=navigation` + 名称取(本件单测未用 `testId`) |
| P7 | `<nav>` 地标与 `menuitem` 角色 | 菜单项仍是 `li[role=menuitem]`,可按可访问名称命中(读屏与测试同一条路径) | `SideNav.tsx:116-138`;`SideNav.test.tsx:32`、`:57` |

#### 5.2.2 收窄面:刻意关闭的 antd 能力

| # | 收窄项 | 为什么 | 对应用例(断言) |
|---|---|---|---|
| S1 | 菜单数据只经 `groups`;不收 `Menu` 的 `items` / `mode` / `theme` / `selectedKeys` / `onClick` / `inlineCollapsed`;`onSelect` 收 `(key: string)` 而非 antd 事件对象 | design.md D2 对外签名不变 +「装配与展示分离」:组件不读路由、不读角色,只接数据与回调 | 「点击菜单项回调其 key;未提供 onSelect 时不报错」——`:66-67` `toHaveBeenCalledWith('/supervise')`(纯字符串键,证明不是 antd 的 `MenuInfo`) |
| S2 | 选中态只有一路受控(`selectedKey`),不开放 `defaultSelectedKeys` / 多选;antd 只有 class 选中态,故由封装层补 `aria-current="page"` / `data-selected` / `data-item-key` | design.md D3:antd 选中态读屏不可感知,`getByRole('navigation')` 类断言会全红 | 「导航地标可被 getByRole 命中,当前项带 aria-current="page" 与 data-item-key/data-selected」——`:33-35`、`:39-41` |
| S3 | 折叠只经 `collapsed` 布尔;不开放宽度、`trigger`、`inlineCollapsed`。折叠时 label 走 1×1 视觉隐藏(`clip`,`SideNav.tsx:25-35`),分组标题与 `data-group-key` 不丢 | spec「折叠态 MUST 保留分组标题与菜单项的可访问名称」:文字隐藏但名称可读 | 「折叠态 data-collapsed 标记、分组标题与菜单项可访问名称保留,data-group-key 不丢」——`:48`、`:50-55`、`:57-58` |
| S4 | 导航地标由外层 `<nav aria-label>` 提供(`ul[role=menu]` 不构成 navigation 地标);名称只能经 `ariaLabel` 覆盖,不能传任意 `aria-*` | design.md D3:保留地标是读屏导航的前提,`aria-label` 是唯一命名入口 | 「导航地标可被 getByRole 命中…」——`:29`;「ariaLabel 可覆盖为其他可访问名称(装配层按角色命名)」——`:79-80` |
| S5 | 宽度与折叠入口不属本件:宽度由 `AppShell` 的 `Layout.Sider` 承担(展开 200 / 折叠 64),折叠入口是 Sider 原生 trigger 里的原生按钮(`data-testid="{shellTestId}-sider-trigger"`);本件只铺满容器,只收 `collapsed` 布尔 | design.md D5/D9-2:折叠入口回到侧栏底部,`uiStore` 只做持久化;`SideNav` 不自持宽度、不持有 trigger | 「折叠态持久到 store」(`apps/pc/src/layouts/RootLayout.test.tsx:201`)——`:211` 点 `app-shell-sider-trigger`、`:213` store 置 true、`:214-215` `SideNav` 根节点落 `data-collapsed`;入口位置与名称见「栏地标不被吞掉…」(`AppShell.test.tsx:49`)——`:59-63` |

### 5.3 `AppShell`(后台外壳容器)

`Layout` / `Layout.Sider` / `Layout.Content` 的装配下沉到本包(design.md D9-1):`apps/pc` 禁直连 antd,
而 tasks 2.3 要求外壳由 antd 布局件承载——唯一同时成立的写法,就是布局件留在封装层、装配层只传槽位。
顶栏、侧栏、内容三个槽原样渲染是本件存在的意义;宽度、折叠入口、底色与留白则全部收走。

#### 5.3.1 透传面

| # | 透传面 | 怎么用 | 出处 |
|---|---|---|---|
| P1 | `header` | 槽位节点原样渲染,位于横向区之上(纵向 `Layout` 内先顶栏、后 `hasSider` 横向区) | `AppShell.tsx:32`、`:58-59`;`AppShell.test.tsx:36-40` |
| P2 | `sider` | 槽位内容原样放进 `Layout.Sider`;`SideNav` 的 `<nav>` 地标不被替换、不被吞掉 | `AppShell.tsx:34`、`:62-94`;`AppShell.test.tsx:49-56` |
| P3 | `children` | 原样放进 `Layout.Content`(渲染 `<main>`,主地标由外壳唯一提供) | `AppShell.tsx:36`、`:96-104`;`AppShell.test.tsx:42-46` |
| P4 | `collapsed` | 受控折叠态:默认 `false`(展开 200px),`true` 时 64px,且 trigger 名称翻转为「展开侧边导航」 | `AppShell.tsx:38`、`:49`、`:67`、`:77`;`AppShell.test.tsx:66-82` |
| P5 | `onCollapse` | 只回调 Sider 算出的**目标态**,本件不自行改折叠态 | `AppShell.tsx:40`、`:68`;`AppShell.test.tsx:85-97` |
| P6 | `testId` | 落在**根 `Layout`** 的 `data-testid`(缺省 `app-shell`);折叠按钮派生 `{testId}-sider-trigger`,同在根层,可直接整棵外壳断言 | `AppShell.tsx:42`、`:51`、`:58`、`:76`;`AppShell.test.tsx:33`、`:59` |

#### 5.3.2 收窄面

| # | 收窄项 | 为什么 | 对应用例(断言) |
|---|---|---|---|
| A1 | 宽度固定 200 / 64,不开放 `width` / `collapsedWidth` | 令牌层无宽度档,沿用改造前常量(`UI设计规范.md:179`);逐页改宽会破坏折叠语义 | `AppShell.tsx:27-28`、`:69-70`;「折叠态受控…」`AppShell.test.tsx:66-83`——`:69-71` 展开 200px、`:75-76` 折叠 64px |
| A2 | 不开放 `className` / `style` / `theme`:底色、内容区留白(`space['6']`)、侧栏 `theme="light"` 由本件固化 | 应用级视觉基线由上游统一提供,页面层没有外观覆盖通道 | 类型层:`AppShell.tsx:30-43` 接口里没有这三个字段(由 `pnpm typecheck` 兜底);结构对照:`AppShell.test.tsx:34`(`ant-layout`)、`:44-45`(`MAIN` + `ant-layout-content`)、`:54`(`aside.ant-layout-sider`) |
| A3 | 不读路由 / 角色 / 登录态:侧栏是否出现只看 `sider` 是否传入,缺省即整块不渲染(连折叠控件一起) | 「装配与展示分离」+ spec「未登录不渲染后台导航」:登录态判断属装配层 | `AppShell.tsx:13-16`、`:62`;「侧栏槽缺省…」`AppShell.test.tsx:99-110`——`:106-107` 无 sider/trigger、`:108-109` 顶栏与 `main` 仍在 |
| A4 | 不持有折叠态(无内部 state):点击只让调用方回写,宽度不因点击而变 | 折叠态的唯一事实源是调用方(应用层 `uiStore`,D5/D9-2) | `AppShell.tsx:49-50`、`:68`;「trigger 只回调目标态…」`AppShell.test.tsx:85-97`——`:91` 点击、`:93-94` 回调 `true`、`:96` 宽度仍 200px |
| A5 | 内容区固定 `Layout.Content` → `<main>`,侧栏固定 `theme="light"` | 主地标须由外壳唯一提供(design.md D3);浅底沿用改造前 `token.colorBgContainer` | `AppShell.tsx:65`、`:96-104`;「header/sider/children 三槽…」`AppShell.test.tsx:42-46`(`MAIN` + `ant-layout-content`)、`:54`(`aside.ant-layout-sider`) |
| A6 | 折叠入口固定为 `Sider` 原生 trigger 内的原生 `<button>`:位置(侧栏底部)、文案(收起/展开)、可访问名称(收起/展开侧边导航)全部固化 | D5:删掉贯穿全高的「收起」条,入口回到侧栏底部;不给调用方换 trigger 的口子 | `AppShell.tsx:53-55`、`:73-91`;「栏地标不被吞掉…」`AppShell.test.tsx:49-64`——`:59-63` 触发体在 `aside` 内且名称/文案正确;`:79-82` 折叠后名称反转 |

### 5.4 硬规:页面层不得直连 antd

页面层(以及 `packages/ui` 之外的公共包)MUST 只从 `@minsheng/ui` 的导出面取组件与类型,MUST NOT
`import ... from 'antd'`、`'antd/*'`、`'@ant-design/*'` 或其子路径:

- **规则位置**:`eslint.config.mjs:19-28` 用 `no-restricted-imports` 的 `patterns` 封住 `antd` /
  `antd/*` / `@ant-design/*` / `@ant-design/**`,提示语指向本包(`eslint.config.mjs:13-14`);
- **作用域**:页面层与除封装层外的公共包——规则 1 的 `files` 与 `rules` 在
  `eslint.config.mjs:112-113`(块边界 `:110-114`);`packages/ui` 作为二次封装层
  豁免直连 antd,但另受三禁令——不得依赖路由、不得导入角色常量、不得相对路径引用 `apps/*`
  (`eslint.config.mjs:44-50`、`:120-125`);
- **效果**:antd 能力只能以本包导出面的形态对外——`AppHeader` 十一个 props、`SideNav` 六个 props、
  `AppShell` 六个 props(`packages/ui/src/index.tsx:66-71`),底层 `Layout` / `Layout.Header` /
  `Layout.Sider` / `Layout.Content` / `Dropdown` / `Badge` / `Menu` 的其余属性
  页面拿不到,这就是 §5.1~§5.3 收窄面的由来;
- **令牌替代路径**:需要主题令牌时用 `useThemeToken()`(`packages/ui/src/index.tsx:118-120`),
  页面 MUST NOT 自行包 `ConfigProvider`(令牌唯一注入点是 `UiThemeProvider`,`index.tsx:27-35`)。
