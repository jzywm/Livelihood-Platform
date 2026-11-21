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
| `Table` / `Modal` / `Pagination` / `Empty` / `Spin` | 全量透传 `AntXProps`,签名与底层同源 | 技术债:首批页面落地后按实际用法收窄;在此之前不回溯修改(变更 design.md D6、apps/docs/03-组件与交互规范.md §1.3) |
| `Form` | children 已显式收窄为 ReactNode,其余 props 与底层同源 | 部分收窄,不计入全量透传技术债 |
| `Skeleton` / `StatusBadge` / `Timeline` | 自绘/收窄,令牌直取,违规走降级 | 已符合本约定 |
| 七类容器(`PageContainer`/`AppHeader`/`SideNav`/`Drawer`/`DangerConfirm`/`Feedback`/`Upload`) | 收窄面声明 + 断言,见各自文件头 | 本约定的第一批执行者 |
| `PageLayout` / `SectionTitle` | 自绘版式件:版心固定两档常量(`wide` 1200 / `narrow` 440),`title` 固定渲染 `h1`,`children` 原样渲染,不透传任何底层组件属性 | 已符合本约定;与 `PageContainer` 二选一,分工见两处文件头(design.md D7) |
| `Icon` | 自绘图标件:8 枚母题(`check`/`chain`/`scan`/`shield`/`credit`/`trace`/`search`/`arrow`)、24×24 网格、单色描边,`size` 只收 `20`/`16` 两档且必填,`tone` 五档语义色缺省 `default`(= 次要文字色 `colorTextSecondary`),可访问名称与装饰性二选一,不透传 svg 原生属性 | 已符合本约定;页面层取图标的唯一出口,页面 MUST NOT 内联 SVG/`<path d="…">`、MUST NOT 直连第三方图标包(design.md D6) |
