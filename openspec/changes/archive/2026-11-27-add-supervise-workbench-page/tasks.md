# Tasks

## 1. 取数层与四卡口径

- [x] 1.1 新建 `apps/pc/src/features/supervise/workbench/data.ts`：四个 loader（`cred.listMerchantsAudit` / `cred.listMerchants` / `acc.listFundsAudit` / `cred.listRedblack`）一律用 `page=1&pageSize=1` 读 `total`，配套 query key 与 `useWorkbenchMetrics()`；验证：单测用 `vi.mock` 断言四路的端点与参数逐字一致、四条查询各自独立（一个失败不取消其余），且参数里 `pageSize` 恒为 1。
- [x] 1.2 新建 `apps/pc/src/features/supervise/workbench/metricModel.ts`：按 design.md D3 表登记四张卡（键、名称、口径说明、下钻路径与筛选参数）；验证：单测断言四张卡的端点 / 参数 / 下钻路径与 D3 表逐条一致，下钻路径由 `routes/paths.ts` 的常量派生，页面内无路径字面量。

## 2. 页面与四态

- [x] 2.1 新建 `apps/pc/src/pages/SuperviseWorkbenchPage.tsx`：`PageLayout` + 四卡网格，每卡渲染计数、口径说明与下钻链接，唯一 `h1` 为「监管工作台」；验证：组件测试断言四卡标题、计数、说明与 `href` 均在场。
- [x] 2.2 单卡降级与重试：任一卡失败只把该卡换成「失败原因 + 重试」，其余卡照常渲染，重试只重取该卡；验证：一卡 loader 抛错 → 其余三卡计数仍在 + 该卡重试按钮出现；点重试后断言仅该 loader 被再次调用（调用计数）。
- [x] 2.3 页面级无权限与加载 / 空态：四路均 403 / 2002 时呈现无权限结论 + 返回入口；取数中呈现加载说明；四卡计数全为 0 时呈现「没有待处理事项」而不是四个「0」空壳；验证：三条组件测试分别断言无权限文案与返回链接、加载文案、空态文案。
- [x] 2.4 只读边界断言：页面不渲染任何写操作按钮（处置 / 下发核查单 / 调整榜单），也不渲染预警列表；验证：组件测试断言页面内不存在对应按钮与区域，且在 design.md D3 全量渲染下成立。

## 3. 路由登记与下钻落地

- [x] 3.1 在 `apps/pc/src/routes/pages.ts` 登记 `R-01` 映射（懒加载独立 chunk），并同步 `routes/pages.test.tsx` 与 `routes/acceptance.test.tsx` 中「`/supervise` 仍由占位承接」的断言为「直达页面本体」；验证：`pnpm vitest run apps/pc/src/routes` 通过，`/supervise` 渲染中不出现 `page-placeholder` 与「里程碑」文案。
- [x] 3.2 `SuperviseArchivesPage` 增加「地址栏参数 → 初始筛选」：首次渲染读 `?certStatus=`，合法值作为证照状态初值，筛选变化仍写回地址栏；非法值按未筛选处理；验证：新增用例从 `?certStatus=EXPIRING` 直接进入，断言下拉为 `EXPIRING` 且请求参数含该值；`?certStatus=BOGUS` 断言按未筛选渲染；既有档案核验用例全绿。
- [x] 3.3 `SuperviseFundsPage` 增加同样的一次性读取 `?reconcileStatus=`（`PENDING` / `RECONCILED` / `DIFF`），非法值按未筛选处理；验证：新增两条用例（合法值选中并进请求、非法值忽略），既有资金审计用例全绿。
- [x] 3.4 打通下钻端到端：点击「证照临期」卡后地址栏为 `/supervise/archives?certStatus=EXPIRING`，点击「资金待对账」后为 `/supervise/funds?reconcileStatus=PENDING`；验证：`MemoryRouter` 集成用例断言跳转后的 pathname + search，并断言落地页筛选状态与卡片参数一致。

## 4. Mock 与文档

- [x] 4.1 核对 `apps/pc/src/mocks/handlers/cred.ts` 与 `acc.ts` 在 `pageSize=1` 场景返回正确 `total`（CRED-3 的 `certStatus`、ACC-17 的 `reconcileStatus` 过滤生效）；验证：`mocks/handlers/handlers.test.ts` 新增四条用例（每卡一条），断言过滤后的 `total` 与 `list.length === 1`。
- [x] 4.2 更新 `docs/frontend/联调切换清单.md` 中与监管端页面本体已交付相关的过期表述（§3 第 7–10 行、§8 依赖表、§6-⑦「异常页」），**不触碰助手浮层 4 行**（归 `add-assistant-dock` 6.3）；验证：`node scripts/check-doc-consistency.mjs` exit 0，且 `git diff` 中不出现助手行改动。

## 5. 集成验收

- [x] 5.1 前端门禁：`pnpm lint`、`pnpm typecheck`、`pnpm test` 三条 exit 0（若命中 `BASELINE.md` 已登记的负载型偶发项，隔离复跑并记录，不据此判红）；验证：逐条命令与退出码记录。
- [x] 5.2 浏览器手验：以监管身份登录 → 落地 `/supervise` 见四卡与计数 → 点「证照临期」→ R-02 筛选为 `EXPIRING` 且地址栏保留参数 → 返回工作台点「资金待对账」→ R-11 筛选为 `PENDING`；验证：手验记录含两次跳转的地址栏与截图。

## Workflow follow-up

- 评审通过后归档本变更，把 delta 合入主 spec `openspec/specs/supervise-workbench/spec.md`，并把归档生成的英文 H1 改为中文标题。
- 归档后在 `AI_DEV_LOG/` 当日文件记录产出物与验证证据。
- 归档时确认 `add-supervise-pages` 的门禁任务（5.3）与 `close-pc-frontend-gate-debt` 的复跑证据可互相引用，避免同一红灯被两处重复登记。