# Design

## Context

见 `proposal.md - Why`。设计只需要回答三件事：品类为什么能改成枚举、角色切换放在哪一层、以及这两处改动与既有定档口径的冲突怎么处理。

现状约束（读代码后确认）：

- 找好店的品类控件是 `@minsheng/ui` 的 `FilterBar` 的 `text` 形态（`packages/ui/src/components/FilterBar.tsx` 只提供 `text` / `select` 两种），`ShopsFilterBar.tsx` 文件头明确写着「MUST NOT 造『农资 / 生鲜』下拉枚举（design D2；契约没有品类枚举接口）」——本次是**对该决策的反转**，必须有可核对的理由。
- 服务端按 `category = #{category}` 等值过滤（`services/cred/.../MerchantArchiveMapper.java:57`），契约 `category` 只是自由字符串，**没有**品类枚举端点。
- MSW 只承接 acc 的四个端点（**改动前**的现状；本变更补 `GET /acc/me` 后为五个），其余 `bypass`（`apps/pc/src/mocks/handlers/acc.ts:15`、`browser.ts:24`）；登录回包的 `role` 会被 `LoginPage` 直接写进会话（`LoginPage.tsx:354-360`），随后 `/acc/me` 还会再回填一次角色。
- `Account` 契约只有 `accountId` / `role` / `realNameStatus` / `walletStatus` / `mobile?` / `realName?` / `createdAt?` 七个字段，**没有** `merchantId`（P-58 未定档）。
- 令牌按设计只驻内存，刷新必然重新登录（`packages/shared/src/auth.ts` 的既定取舍），与本次目标无关。

## Goals / Non-Goals

**Goals:**

- 让品类筛选只能取到「服务端确实存在的品类」，从源头消灭「半截输入 → 假空态」。
- 让浏览器巡检能在同一次运行里切换消费 / 经营 / 监管三种身份，且切换能力**只存在于 mock 层**。
- 让 `/acc/me` 在 mock 模式下可用，首页账号区不再因 500 降级。

**Non-Goals:**

- 不做品类枚举的契约接口（改契约属后端会话；本次只登记缺口）。
- 不做「刷新保持登录」（令牌驻内存是既有安全取舍，改动它属于认证设计变更）。
- 不补 `merchantId`（P-58 未定档，mock 里造字段会制造假契约）。
- 不改 `@minsheng/ui` 的 `FilterBar`（它已支持 `select`，无需新能力）。

## Decisions

### D1 品类字典登记在 `@minsheng/shared`，作为「本期数据快照」

**选择**：新增 `packages/shared/src/categories.ts`，导出 `SHOP_CATEGORIES`（农资 / 生鲜 / 粮油 / 餐饮 / 家政 / 维修 / 零售，顺序固定）与 `SHOP_CATEGORY_OPTIONS`（首项为空值「全部」），由 `index.ts` 统一导出。

**为什么不是别的**：

- *页面内常量*：小程序端将来也要用同一份品类，两处各写一份必然漂移；shared 是本仓库「跨端常量唯一出口」（`packages/shared/src/index.ts` 文件头）。
- *后端枚举接口*：需要改 `services/cred/docs/openapi.yaml` 并新增端点，超出本变更写域，且会牵动契约版本与生成物重生成。
- *继续用自由文本、只改提示*：等于承认缺陷不修（BUG-02 的实测结论就是用户会输「餐」）。

**代价**：字典是快照，后端新增品类时前端会滞后。缓解见 Risks。

### D2 品类控件复用 `FilterBar` 的 `select`，不新建组件

**选择**：`ShopsFilterBar` 的 `category` 项改为 `type: 'select'`，`options` 取 `SHOP_CATEGORY_OPTIONS`；`handleChange` 仍回传字符串，`useShopsQueryParams.setFilter` 与地址栏序列化一行不改（空值仍表示「不筛」）。

**为什么**：`FilterBar` 已通过 `type: 'select'` 覆盖该形态，页面层只换配置即可；新建下拉组件会绕开组件库的单一出口，违反「页面不直连组件库」（`eslint` 规则）与 `platform-frontend-data-table` 的「列/控件语义由页面自有定义」口径。

**连带清理**：`ShopsFilterBar` 里为文本框补 placeholder 的 `useEffect` DOM 赋值（`rootRef` + `querySelector`）随文本框一起删除——这是旧形态的临时手段，留着就是死代码。

### D3 角色切换只落在 MSW：手机号段 → 角色，外加一个模块级「当前账户」

**选择**：`mocks/handlers/acc.ts` 内维护 `ROLE_BY_MOBILE`（`13800001111 → CONSUMER`、`13800002222 → MERCHANT`、`13800003333 → REGULATOR`，其余号码仍按 `CONSUMER`）与模块级 `currentAccount`（登录时写入，`/acc/me` 读取）。手机号只用于演示身份选择，不进入任何生产代码路径。

**为什么不是别的**：

- *App 里加 `?asRole=` 或 dev 开关*：会让生产代码里长期存在一个「改角色」的入口，需要额外的构建期裁剪与守卫，风险大于收益。
- *改 `loginAsDemo` 暴露 UI*：`sessionStore.loginAsDemo` 是会话层 API，没有 UI 入口是设计选择（注释写明「无 UI 入口」），为巡页给它加按钮等于把演示后门产品化。
- *mock 层方案*：`mocks/**` 只在 `import.meta.env.DEV && __MSW_ENABLED__` 时被动态 import（`main.tsx:52`、`vite.config.ts` 的 `define`），生产构建里整段被摇掉；角色映射天然不可能上线。

### D4 `/acc/me` 由 MSW 承接，只回契约七字段

**选择**：新增 `GET /acc/me` handler，返回 `accountId` / `role` / `realNameStatus` / `walletStatus` / `mobile` / `realName` / `createdAt`，`role` 取 `currentAccount.role`，**不**新增 `merchantId`。

**为什么**：`useAccountProfile` 会用 `/acc/me` 回填 `userId` 与角色集合（`useAccountProfile.ts:109-130`），不 mock 它时无网关环境必然 500、首页账号区降级、每次巡页都带两条错误噪音；而 `merchantId` 不在契约里（P-58），mock 造字段会让后续联调误以为字段已存在。

### D5 巡页只走应用内导航，不把「刷新」当验收项

**选择**：角色切换后通过侧边栏 / 页面内链接逐页走查；刷新与直接深链不作为本变更的验收动作，台账里继续标注「刷新掉线（令牌驻内存，既有权衡）」。

**为什么**：令牌不落浏览器存储是 06 §2 的 MUST；为了巡页给 mock 加「刷新保持会话」会制造一条与生产不一致的通道，掩盖真实约束。

## Risks / Trade-offs

- **字典与后端数据漂移** → 单测锁定字典内容与顺序；`pending.md` 登记「品类枚举接口」缺口（带默认取值）；页面文案不承诺「全部品类」，只承诺「选择品类」。
- **mock 角色映射被误用为权限旁路** → 映射只存在于 `apps/pc/src/mocks/**`，生产构建通过 `__MSW_ENABLED__` 摇树剔除；`sessionStore` 不改、不加任何演示入口。
- **`/acc/me` mock 掩盖真实 401 / 降级分支** → handler 只覆盖成功态；401 与角色回填失败分支继续由 `useAccountProfile.test.tsx` 与 `handlers.test.ts` 的既有用例覆盖，不删这些用例。
- **品类改下拉后，后端存在但字典没有的品类不可达** → 这是本设计接受的取舍；台账与 `pending.md` 写明「字典为快照」，并把「新增品类需同步 shared」写进 shared 文件头。

## Migration Plan

无部署动作、无数据迁移。回滚 = 回退本变更涉及的三处：shared 的字典文件与导出、`ShopsFilterBar` 的控件定义、`mocks/handlers/acc.ts` 的角色映射与 `/acc/me`；三者互不依赖，可单独回退。

## Open Questions

无。品类枚举接口的归属已在 `pending.md` 登记，不阻塞本变更。