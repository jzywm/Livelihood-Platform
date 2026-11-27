# Design

## Context

`routes/registry.ts:302` 已登记 `R-01 /supervise`（`delivery: 'in-scope'`、`requiredRoles: [REGULATOR]`、`nav: 工作台/监管工作台`），路由树按 `delivery` 挂载它，但 `routes/pages.ts` 没有 `R-01` 键，`getPageComponent('R-01')` 返回 `null`，路由回落到 `pages/PagePlaceholder`。验收脚本把这一现状固化成断言（`acceptance.test.tsx:349`「页面本体尚未交付，仍由唯一占位承接」），所以本变更必须同时改页面与那条断言。

可复用的既有资产：

- 页面壳：`@minsheng/ui` 的 `PageLayout` / `SectionTitle` / `FilterBar` / `DataTable`，与四页监管页同一套；四态容器是 `components/DataStateBoundary`。
- 经营端先例：`pages/ManageDashboardPage.tsx` + `features/manage/dashboard/`（四张指标卡、单卡降级、`?status=` 下钻），结构可照搬，但组件不可直接复用（见 D6）。
- 契约（唯一可手改源 `services/*/docs/openapi.yaml`，类型取 `packages/api-client/src/generated`）：
  - CRED-3 `GET /cred/merchants/audit`：query 有 `page` / `pageSize` / `industry` / `certStatus` / `keyword`，返回 `MerchantAuditPage`（`total` 必填）。
  - CRED-2 `GET /cred/merchants`：`page` / `pageSize`。
  - ACC-17 `GET /acc/funds/audit`：`page` / `pageSize` / `from` / `to` / `reconcileStatus`（`PENDING` / `RECONCILED` / `DIFF`）。
  - CRED-14 `GET /cred/redblack`：`page` / `pageSize` / `type` / `listType` / `category`。
  - `PageResult.total` 为必填字段，`pageSize=1` 即可读到总数——这是 M-01 已用的 `COUNT_PAGE` 手法。
- 现状约束：`SuperviseArchivesPage` 的证照状态筛选是页面内 `useState`，不读地址栏；`SuperviseFundsPage` 同理。故下钻要落到「同一筛选」就必须补一次地址栏初始化（D4）。

DASH 已裁（`docs/adr/ADR-001-不启用DASH.md`）：监管端定位是「看 + 核验」，没有预警接口可用，也没有处置闭环可做。这是本页只读边界的定档依据，不是本设计新做的裁剪。

## Goals / Non-Goals

**Goals:**

- R-01 渲染页面本体，占位不再出现在 `/supervise`。
- 四张卡片的计数能在落地页被复现（同端点、同参数、同 `total`）。
- 单卡失败不拖垮整页；四路全无权限时给页面级结论而不是四个空壳。
- 卡片与落地页的筛选口径一致，地址栏是可回溯的唯一来源。

**Non-Goals:**

- 不做预警聚合、不做处置闭环、不做分级监管（ADR-001）。
- 不新增统计端点，不扩展 CRED / ACC 契约。
- 不改 `routes/registry.ts`（条目已存在、字段无需变更），也不改路由树生成逻辑。
- 不做「最近核验记录」一类时间线（见 Open Questions）。
- 不改四个子页的取数逻辑与四态实现，只给 R-02 / R-11 补地址栏初始化。

## Decisions

### D1 页面落在 `pages/` + `features/supervise/workbench/`，与经营工作台同构

`SuperviseWorkbenchPage.tsx` 只做装配（页面壳 + 四卡网格 + 页级四态），取数、卡片、口径映射放 `features/supervise/workbench/`。备选：把四张卡直接写在页面里（少两个文件，但四路取数与降级逻辑会挤进渲染层，无法单测）；或塞进 `features/supervise/shared/`（那是跨页共享件目录，工作台是自身有取数的页面域）。取同构方案是因为 M-01 已用同一分层，评审与后续维护成本最低。

### D2 计数用 `pageSize=1` 读 `total`，不新增 `summary` 端点

`PageResult.total` 是契约必填字段，`page=1&pageSize=1` 的响应体就带全量总数，四张卡因此零新增接口。备选：新增 `GET /cred/supervise/summary` 或 `GET /supervise/summary`（一次请求拿四个数，省三次 RTT）——否决，理由是它把「监管聚合」变成 CRED/ACC 或一个不存在的新服务的新职责，与 ADR-001 第 5 条（CRED 边界不能扩）直接冲突；且契约唯一可手改源是 `services/*/docs/openapi.yaml`，为四张卡改契约会让服务端与网关一起漂移。代价是四条并发小请求，可接受（都是主键分页查询）。

### D3 四张卡的口径（逐卡定档）

| 卡名 | 落地页 | 端点 | 参数 | 计数含义 |
|---|---|---|---|---|
| 证照临期 | R-02 `/supervise/archives` | CRED-3 `cred.listMerchantsAudit` | `page=1,pageSize=1,certStatus=EXPIRING` | 临期证照的档案数 |
| 受信主体 | R-04 `/supervise/credit` | CRED-2 `cred.listMerchants` | `page=1,pageSize=1` | 信用总览可聚合的主体数 |
| 资金待对账 | R-11 `/supervise/funds` | ACC-17 `acc.listFundsAudit` | `page=1,pageSize=1,reconcileStatus=PENDING` | 待对账流水条数 |
| 榜单条目 | R-22 `/supervise/rankings` | CRED-14 `cred.listRedblack` | `page=1,pageSize=1` | 红黑榜条目总数 |

为什么不把「待核验档案（`auditStatus=PENDING`）」做成卡：CRED-3 的 query 只声明 `industry` / `certStatus` / `keyword`，`auditStatus` 只是条目字段、服务端筛不了，只能翻页统计——那就违反「计数必须与落地页同口径」，也等于臆造查询参数。为什么 R-04 用受信主体数而不是平均信用分：CRED 无聚合接口（AC-2 明确由前端分页并发聚合），工作台为一张卡跑聚合不划算；主体数是 `total` 直读，且它就是 R-04 的列表口径。

### D4 下钻带参，R-02 / R-11 补「地址栏 → 初始筛选」

卡片链接写 `/supervise/archives?certStatus=EXPIRING`、`/supervise/funds?reconcileStatus=PENDING`；两个落地页在首次渲染时用 `useSearchParams()` 读一次并作为筛选初值，之后筛选变化仍写回地址栏。备选：链接不带参数，用户进页自行筛（不用改任何页面，但「2 条临期」点进去看到全量列表，卡片数字与落地结果对不上，用户会当成数据错误）；或只在工作台侧记住筛选、用 state 传递（路由跳转会丢 state，刷新即失效）。补地址栏读取与 M-01 的 `?status=` 先例一致，也让监管四页的「地址栏是唯一来源」口径统一。

### D5 不改注册表，只加 `pages.ts` 映射

`R-01` 条目已经是 `in-scope` + `assistantWhitelist: true`，改它会影响助手白名单与注册表一致性用例（`registry.test.ts` 已把 R-01 计入 in-scope 白名单）。备选：把 R-01 改成 `out-of-scope` 让 `/supervise` 不挂路由（省一个页面，但监管身份登录后就没有落地页，且与 `platform-frontend-routing` 的「监管身份登录落地监管工作台」冲突）。故只加映射。

### D6 卡片组件在 `features/supervise/workbench/` 自建，不跨域 import 经营端卡片

M-01 的 `DashboardMetricCard` 位于 `features/manage/dashboard/`，属于经营域私有件。直接 import 会让监管端依赖经营端 feature，域边界失效（后续任一侧重构都会牵连）。备选：现在就把它提升到 `components/` 共享（更 DRY，但会同时改动 M-01 的既有测试与 import 面，属于本变更之外的收拾）。取自建：两份结构相似但各自可演进的卡片，等出现第三个工作台再提取。

### D7 全 0 空态：留卡给入口，另加结论提示（不替换四卡）

tasks 2.3 要求「四卡计数全为 0 时呈现『没有待处理事项』而不是四个『0』空壳」，而 spec「四页入口概览」要求页面呈现四张带下钻链接的入口卡。两者在「全 0」这一刻冲突：若空态整体替换四卡，监管端在本页就失去了通往 R-02/R-04/R-11/R-22 的**唯一入口**（侧边导航之外没有第二处聚合入口）。

取「提示条 + 四卡照常」：全 0 时在网格上方渲染「没有待处理事项」结论条，四卡仍渲染计数 `0`、口径说明与下钻链接。理由：结论由提示条承担（不是让用户自己数四个 0 才知道没事），入口由四卡承担（R-11「核心信息一屏可查」要求入口不因数据为 0 而消失）。备选：全 0 时把四卡换成四个纯文本链接（省视觉噪音，但卡片结构有两套、测试要覆盖两套布局）；或严格按 tasks 只渲染空态（最省事，但等于数据一清零就把四个页面从工作台的入口里摘掉）。单卡为 0 而其余非 0 时不得触发空态——该卡照常显示 `0`，为此补一条回归用例。

页级无权限的「返回入口」落点沿用 `ROLE_HOME_ROUTE[role]`（与 `DataStateBoundary` 既有口径一致），但**文案随落点变化**：落点是 `/supervise` 自身以外时写「返回工作台」，落到消费端根 `/` 时写「返回首页」，避免「返回工作台」指向首页这种文案与落点不符。

## Risks / Trade-offs

- **四路并发请求放大首屏等待** → 四个 query 并行发起，各自独立四态；不串行、不聚合等待，任一慢只影响自己那张卡。
- **`total` 与列表首屏可能瞬时不一致**（两次请求之间数据变动）→ 接受；卡片不缓存计数，每次进入工作台重新取数，刷新即校正。
- **改 `SuperviseArchivesPage` / `SuperviseFundsPage` 的初始化会碰到 `add-supervise-pages` 的既有用例**（该变更仍在进行中，工作区有并发编辑）→ 只加「首次读地址栏」分支，不改既有筛选/分页行为；先跑这两个页面的现有用例再改，改动后在变更说明里记录新增用例。
- **`acceptance.test.tsx` 对 `/supervise` 的期望必须同步改**（现在断言占位文案在场）→ 与页面映射同一任务内完成，避免中间态测试红。
- **计数口径可能被评审质疑**（尤其 R-04 用主体数）→ D3 表已写明每卡的口径与合同依据，评审若改口径只换参数、不动结构。

## Migration Plan

- 无数据迁移、无契约变更、无环境变量。
- 上线顺序无约束：`pages.ts` 加 `R-01` 映射即生效，回滚只需删掉该映射，页面自动回落占位（`PagePlaceholder` 保留）。
- 与 `add-supervise-pages` 的归档顺序无关：本变更只碰 R-01 与两页的地址栏初始化，不触碰该变更的 spec delta（`supervise-console`）。

## Open Questions

- 监管工作台是否要加「最近核验记录」时间线：需要 CRED 侧带时间的核验流水，当前契约没有，先不做；若产品要求，另立变更补契约。
- R-04 卡片是否应改为「黑榜主体数」（更贴监管动作）：属于口径调整，换参数即可，可在实现评审时定。
- 四张卡是否需要统一「截至 HH:mm」时间标注：当前不标，若评审要求刷新时效可见，再加一个轻量时间展示。