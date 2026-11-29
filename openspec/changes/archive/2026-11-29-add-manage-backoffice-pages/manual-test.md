# 任务 7.2 六页四态验收记录

> 口径：本文件是**自动化断言台账**，不是人工点击记录（design.md D7 最后两条：四态记录落本文件、不虚报手测）。
> 每行给出「页面 / 状态 / 判据（稳定 testid 或文案）/ 覆盖它的测试名 / 结论」，测试名可在仓库内直接定位并复跑。
> 24 行 = 6 页 × 4 态；每格至少一条**页面级**断言（渲染页面本体后的断言，不是只测 features 子组件）。

- 变更：`openspec/changes/add-manage-backoffice-pages`
- 任务：7.2 每页四态验收（加载 / 空 / 错误 / 无权限）
- 复跑命令：`pnpm vitest run apps/pc/src/pages/Manage*Page.test.tsx`（本变更六页；`apps/pc/src/pages` 全目录还含 `ProfilePage`/`RankingsPage`/`Supervise*` 等**其他变更**的页面测试，不属于本变更门禁）
- 补跑时间（2026-11-24）：六页命令在补显式超时后 exit 0；台账结论以该命令为准
- 记录日期：2026-11-23
- 结论汇总：24 / 24 格通过（0 格 N/A 抵充）；无权限格中工作台为本次补齐项（原先 0 条页面级断言）。

## 状态矩阵

| 页面 | 加载 | 空 | 错误 | 无权限 | 本次动作 |
| --- | --- | --- | --- | --- | --- |
| 工作台 M-01 | ✅ | ✅ | ✅ | ✅（新补） | 补页面级加载 / 空 / 无权限，强化错误重试 |
| 商品 M-22 | ✅ | ✅ | ✅ | ✅ | 补骨架断言、错误原因断言 |
| 订单 M-25 | ✅ | ✅ | ✅ | ✅ | 补骨架断言、错误原因断言 |
| 秒杀 M-41 | ✅ | ✅ | ✅ | ✅ | 补骨架断言、错误原因断言 |
| 档案 M-03 | ✅（两区） | ✅（两区） | ✅（两区） | ✅（两区） | 核对，无需补 |
| 证照 M-04 | ✅ | ✅ | ✅ | ✅ | 核对，无需补 |

> 「✅（新补）」= 该格原先没有页面级断言；其余 ✅ 为核对已有用例后确认覆盖。工作台无单一列表，
> 四态按「整页同态 + 单指标降级」落地（design.md D3），见下方「未覆盖项与理由」第 1、2 条。

## 逐页逐态记录

测试名格式：`文件 › describe › it`；省略 `.tsx` 后缀与公共目录 `apps/pc/src/pages/`。

| 页面 | 状态 | 判据（稳定 testid / 文案） | 覆盖它的测试名 | 结论 |
| --- | --- | --- | --- | --- |
| 工作台 | 加载 | `manage-dashboard-loading` 文案「正在加载指标数据…」；四张卡 `data-state="loading"`、`aria-busy="true"`、卡内「正在取数…」；页面无空态哨兵 | `ManageDashboardPage.test.tsx › 任务 7.2 页面级四态 › 加载态:四路取数都未返回时页面给加载文案,每张卡也明确在取数,不是空白` | 通过 |
| 工作台 | 空 | `manage-dashboard-empty` 文案「当前没有待处理事项：待发货、待验收与证照临期均为 0。」；三类待办卡均不渲染（无「0 条」空卡），信用分卡照常渲染 | `ManageDashboardPage.test.tsx › 任务 7.2 页面级四态 › 空态:三类待办都为 0 时给明确空态文案,不渲染 0 条空卡`；`ManageDashboardPage.test.tsx › spec Scenario「无待办时不留空壳」 › 计数为 0 的待办整卡不渲染;0 分信用分照常渲染为 0(两种状态可区分)` | 通过 |
| 工作台 | 错误 | `dashboard-metric-pending-shipment[data-state="error"]` 内「服务暂时不可用，请稍后重试」+「重试」按钮；点重试后 loader 第 2 次被调用、卡片转 `success` 并显示新值 | `ManageDashboardPage.test.tsx › 任务 7.2 页面级四态 › 错误态:给出失败原因与重试入口,点重试真的再次发起取数并恢复成功`；单指标降级对照 `ManageDashboardPage.test.tsx › 任务 4.1 指标卡并行取数、各自降级 › 单指标失败只让该卡进入错误态,其余三张指标卡正常渲染数值` | 通过（重试端到端再取数已证） |
| 工作台 | 无权限 | `manage-dashboard-forbidden`（`role="alert"`）文案「当前账号无权查看经营工作台的指标数据，请联系管理员开通权限。」；四卡 `data-state="forbidden"` 且卡内「无权查看」；无带数值的成功态链接、无「重试」按钮 | `ManageDashboardPage.test.tsx › 任务 7.2 页面级四态 › 无权限态:403 / 2002 时说明无权限,不渲染业务数值也不给重试` | 通过（本次补齐） |
| 商品 M-22 | 加载 | `manage-products-list[data-state="loading"]` + `manage-products-list-skeleton`；无 `manage-products-table` | `ManageProductsPage.test.tsx › 列表四态(S-01 同款) › 加载态:四态容器为 loading,骨架可见,不渲染表格` | 通过 |
| 商品 M-22 | 空 | `manage-products-list[data-state="empty"]` + h3「还没有商品」+ 说明「完成商品上架后…」；无表格 | `ManageProductsPage.test.tsx › 列表四态(S-01 同款) › 空态:给出业务空态文案` | 通过 |
| 商品 M-22 | 错误 | h3「商品列表加载失败」+ 服务端 message（同名出现 2 次）+「服务暂时不可用,请稍后重试」+「重试」按钮，点击调用取数层 `retry` 1 次 | `ManageProductsPage.test.tsx › 列表四态(S-01 同款) › 错误态:显示列表错误标题与重试,点击重试调用取数层 retry` | 通过 |
| 商品 M-22 | 无权限 | `manage-products-list[data-state="forbidden"]` + h3「无权限」+ 无权限说明；不渲染 `manage-products-table` | `ManageProductsPage.test.tsx › 列表四态(S-01 同款) › 无权限态:呈现无权限表达,不按有数据渲染` | 通过 |
| 订单 M-25 | 加载 | `orders-list[data-state="loading"]` + `orders-list-skeleton`；无 `orders-table` | `ManageOrdersPage.test.tsx › 列表四态(S-01 同款) › 加载态:四态容器为 loading,骨架可见,不渲染表格` | 通过 |
| 订单 M-25 | 空 | `orders-list[data-state="empty"]` + h3「还没有订单」+「当前筛选下没有订单…」；无表格 | `ManageOrdersPage.test.tsx › 列表四态(S-01 同款) › 空态:给出业务空态文案,不渲染表格` | 通过 |
| 订单 M-25 | 错误 | h3「订单列表加载失败」+ 服务端 message（同名出现 2 次）+「服务暂时不可用,请稍后重试」+「重试」按钮，点击调用取数层 `retry` 1 次 | `ManageOrdersPage.test.tsx › 列表四态(S-01 同款) › 错误态:显示列表错误标题与重试,点击重试调用取数层 retry` | 通过 |
| 订单 M-25 | 无权限 | `orders-list[data-state="forbidden"]` + h3「无权限」+ 说明；不渲染 `orders-table` | `ManageOrdersPage.test.tsx › 列表四态(S-01 同款) › 无权限态:呈现无权限表达,不按有数据渲染` | 通过 |
| 秒杀 M-41 | 加载 | `seckill-list[data-state="loading"]` + `seckill-list-skeleton`；无 `seckill-table` | `ManageSeckillPage.test.tsx › 列表四态(S-01 同款) › 加载态:四态容器为 loading,骨架可见,不渲染表格` | 通过 |
| 秒杀 M-41 | 空 | `seckill-list[data-state="empty"]` + h3「还没有秒杀活动」+ 说明 +「新建第一个秒杀活动」入口 | `ManageSeckillPage.test.tsx › 列表四态(S-01 同款) › 空态:给出业务空态文案与新建入口` | 通过 |
| 秒杀 M-41 | 错误 | h3「活动列表加载失败」+「秒杀活动加载失败」+「服务暂时不可用,请稍后重试」+「重试」按钮，点击调用取数层 `retry` 1 次 | `ManageSeckillPage.test.tsx › 列表四态(S-01 同款) › 错误态:显示列表错误标题与重试,点击重试调用取数层 retry` | 通过 |
| 秒杀 M-41 | 无权限 | `seckill-list[data-state="forbidden"]` + h3「无权限」+ 说明；不渲染 `seckill-table` | `ManageSeckillPage.test.tsx › 列表四态(S-01 同款) › 无权限态:呈现无权限表达,不按有数据渲染` | 通过 |
| 档案 M-03 | 加载 | 档案区 `manage-profile-archive[data-state="loading"]` + `manage-profile-archive-skeleton`；价目表区 `manage-profile-price-list[data-state="loading"]` + `manage-profile-price-list-skeleton`；两区互不阻塞 | `ManageProfilePage.test.tsx › 档案区四态 › 加载:骨架与档案区同容器,价目表不受影响`；`ManageProfilePage.test.tsx › 价目表区四态 › 加载:价目表出自己的骨架,档案区仍可读` | 通过（两区各一条） |
| 档案 M-03 | 空 | 档案区「暂无档案数据」+「该商户尚未建档…」且非 `alert`；价目表区「暂无价目表」+「该商户尚未维护价目表。」 | `ManageProfilePage.test.tsx › 档案区四态 › 空:原位显示「暂无档案数据」,不冒充错误态`；`ManageProfilePage.test.tsx › 价目表区四态 › 空:原位显示「暂无价目表」` | 通过（两区各一条） |
| 档案 M-03 | 错误 | 档案区 `role="alert"` +「档案服务暂时不可用」+「重试」，点击只重取档案；价目表区「价目表服务暂时不可用」+「重试」，点击只重取价目表 | `ManageProfilePage.test.tsx › 档案区四态 › 错误:出失败原因与重试,点击只重取档案`；`ManageProfilePage.test.tsx › 价目表区四态 › 错误:出失败原因与重试,点击只重取价目表` | 通过（两区各一条） |
| 档案 M-03 | 无权限 | 两区各自 `data-state="forbidden"` + h3「无权限」+ 无权限说明；无 `alert`、无「重试」；另一区仍为 `success` | `ManageProfilePage.test.tsx › 档案区四态 › 无权限:出「无权限」说明,不落错误态、不给重试`；`ManageProfilePage.test.tsx › 价目表区四态 › 无权限:出「无权限」说明,档案区不受影响` | 通过（两区各一条） |
| 证照 M-04 | 加载 | `manage-license-archive[data-state="loading"]` + `manage-license-archive-skeleton`；上传区「证照上传」与结果区「OCR 结果」 region 照常可用 | `ManageLicensePage.test.tsx › ManageLicensePage · 当前证照档案页级四态(W2 GAP 1) › 加载态:档案区呈现骨架,上传区照常可用(四态在页面级承载)` | 通过 |
| 证照 M-04 | 空 | `manage-license-archive[data-state="empty"]` +「暂无证照档案」+「该商户尚未上传证照，可先在上传区提交证照图像。」 | `ManageLicensePage.test.tsx › ManageLicensePage · 当前证照档案页级四态(W2 GAP 1) › 空态:该商户尚无证照时呈现明确空态,不是空白` | 通过 |
| 证照 M-04 | 错误 | `manage-license-archive[data-state="error"]` +「证照档案加载失败」+「证照档案服务不可用」+「重试」按钮，点击调用 `retry` 1 次 | `ManageLicensePage.test.tsx › ManageLicensePage · 当前证照档案页级四态(W2 GAP 1) › 错误态:展示失败原因与重试入口,点击调 retry` | 通过 |
| 证照 M-04 | 无权限 | `manage-license-archive[data-state="forbidden"]` +「无权限」+「当前账号无权查看证照档案」；不出现证照号 / 有效期等业务数据 | `ManageLicensePage.test.tsx › ManageLicensePage · 当前证照档案页级四态(W2 GAP 1) › 无权限态:说明无权限且不展示任何证照数据` | 通过 |

## 未覆盖项与理由

1. **工作台没有「整页错误态」这一形态（不是未覆盖，是口径不同）**：四路指标来自不同服务，design.md D3
   明确「任一失败只让对应指标卡进入错误态，不阻塞整页」。因此错误行以「失败指标卡的页面级断言」为口径，
   并且该用例证明了点重试会第二次调用 loader、卡片回到成功态（端到端再取数），而不是只断言按钮存在。
   若强行造「整页错误」会与 D3 的独立降级相反，故不实现。
2. **工作台空态不是「列表空数据」**：spec Scenario「无待办时不留空壳」要求计数为 0 的待办整卡不渲染，
   MUST NOT 显示 0 条空卡。因此空态以页面级 `manage-dashboard-empty` 文案为判据，另用
   「计数为 0 的待办整卡不渲染;0 分信用分照常渲染为 0」证明「未渲染」与「渲染了但为 0」可区分。
   加载、空、无权限三个页面级 testid 各自独立（`manage-dashboard-loading` / `-empty` / `-forbidden`），
   不存在同一 testid 既表示加载又表示空态的情况。
3. **「重试真的再请求」的证明分级**：工作台以注入 loader 的实际调用次数做了端到端证明；其余五页的页面级
   用例断言「重试按钮 → 取数层 `retry` 被调用」，`retry → refetch` 由查询层用例
   `apps/pc/src/query/useApiQuery.test.tsx › useApiQuery · 四态映射(任务 4.1) › 重试:错误态点重试后重新取数并转成功`
   覆盖（分页查询的 `retry` 是同一 `refetch` 实现，见 `apps/pc/src/query/useApiPagedQuery.ts`）。
   五页的取数 hook 在页面用例里是模块替身，这是分层替身的证明边界，故如实写明，不把「retry 被调用」写成
   「已发出第二次网络请求」。
4. **商品「库存为 0 可辨识」Scenario 为 N/A**：`ItemListItem` 无任何 `sku/stock` 字段，`ItemDetail` 同样无库存
   （design.md D8 裁决，task 5.1 未勾选，缺口登记在 tasks.md「已知契约缺口」）。页面统一标注
   「库存信息暂不可用（契约未提供）」；该 Scenario 不属于四态验收范围，不用任何测试充抵。
5. **401（`unauthenticated`）不单独成「无权限」态**：四态验收按父 agent 口径取 403 / 业务码 2002；
   401 在 `DataStateBoundary` 里落错误态（提示「登录状态已失效」），不与「无权限」混为一谈。
6. **「商户编号未就绪 / 非法」分支不是四态之一**：档案页、证照页、工作台证照卡各自有用例证明该分支不发请求、
   不永久 loading（如 `ManageProfilePage.test.tsx › 页面壳 › 没有当前商户编号时不调用查询 hook…`、
   `ManageLicensePage.test.tsx › … › 商户编号缺失时显示未就绪,且不挂载档案 / 上传 / 结果区`、
   `ManageDashboardPage.test.tsx › 证照指标的前置条件… › merchantId 为空时证照卡显示不可用说明…`）。
   它们不占四态行，也不被算作某一态的覆盖。
7. **业务 Scenario 与写操作不占四态行**：秒杀时间重叠 / 进行中不可改库存 / `PROD_WRITE_ENABLED=false` 写说明、
   订单状态决定动作与 3007、价目表生效范围、OCR 低置信与轮询超时等，均由各自页面用例覆盖，
   但它们是 spec Scenario，不是本任务的四态口径，故不进 24 行台账。
8. **档案页两区合并计数**：档案区与价目表区各有独立四态，台账每行列出两区测试名（共 8 条用例覆盖 4 行），
   不存在「只测一个区就代表整页」的情况。
9. **五个列表页的「同一容器 + `data-state`」是仓库 S-01 既有四态约定，不是「同一 testid 兼表加载与空」**：
   商品 / 订单 / 秒杀 / 档案 / 证照的列表区域容器 testid（如 `manage-products-list`）在四态间不换，
   但加载态另有独立骨架 testid（`manage-products-list-skeleton`）且读屏文案为「加载中」，
   空态渲染独立业务文案（「还没有商品」等）且 `data-state="empty"`。断言层面由
   `data-state` 与独立骨架 testid 双向区分：加载用例断言骨架存在，空态用例断言空态业务文案存在；
   同一 testid 不会既渲染骨架又渲染空态文案。工作台没有统一列表容器，因此本次为它新增了三个
   互不相同的页面级 testid（`manage-dashboard-loading` / `-empty` / `-forbidden`），不共用。