# Tasks

> 顺序：先字典（被页面与测试依赖）→ 再改页面（TDD）→ 再补 mock 身份 → 最后用新身份巡页并回写台账。每一步的验证写在任务里，不凭印象勾选。

## 1. 品类字典（shared）

- [x] 1.1 新增 `packages/shared/src/categories.ts`：`SHOP_CATEGORIES`（农资 / 生鲜 / 粮油 / 餐饮 / 家政 / 维修 / 零售，顺序固定）与 `SHOP_CATEGORY_OPTIONS`（首项空值「全部」）；文件头写明「本期为 CRED 现有品类快照，后端新增品类须同步本表，长期解法是契约枚举接口（P-64）」；验证：文件存在且 `grep -c "'农资'" packages/shared/src/categories.ts` = 1。→ 实测 = 1（G1；W1 验收者自跑复核 exit 0）。
- [x] 1.2 从 `packages/shared/src/index.ts` 统一导出，并补 `categories.test.ts`（七项顺序、无重复、选项首项值为空串且标签为「全部」）；验证：`npx vitest run packages/shared/src/categories.test.ts` 全绿。→ 6/6 通过（W1 验收者自跑 exit 0）。

## 2. 找好店品类改枚举下拉（TDD）

- [x] 2.1 先改测试到红：`ShopsFilterBar.test.tsx` 断言品类是 `combobox`、选项 = 「全部」+ 七个字典项、选中值回显；`ShopsPage.test.tsx` 的品类筛选改按 `select` 触发；验证：`npx vitest run apps/pc/src/features/shops/ShopsFilterBar.test.tsx apps/pc/src/pages/ShopsPage.test.tsx` 红，且失败原因是「品类仍是 textbox」。→ 红证据：2 files / 4 failed，`expected 'INPUT' to be 'SELECT'`（`ShopsFilterBar.test.tsx:52`）。注意：首版期望值由 `SHOP_CATEGORIES.map` 派生，被 W2 验收判为自证循环（阻断），G4b 已改为测试内硬编码 8 条字面量（`:65-74`）；W2 复验 PASS（增项/删项/换序三种字典变动均会红）。
- [x] 2.2 改 `ShopsFilterBar.tsx`：`category` 项改 `type: 'select'` + `options: SHOP_CATEGORY_OPTIONS`，删除为文本框补 placeholder 的 `useEffect` 与 `rootRef`；验证：同命令转绿。→ 转绿 2 files / 38 tests；`grep rootRef|CATEGORY_PLACEHOLDER` 0 命中；文件头旧禁令已改写为新口径；W2 复验 PASS。
- [x] 2.3 核对空态与地址栏语义不变：选「餐饮」无数据仍落「这个品类暂时还没有商户」，`?category=餐饮` 仍写回、清除后参数消失；验证：`npx vitest run apps/pc/src/features/shops/ShopsEmptyState.test.tsx apps/pc/src/features/shops/useShopsQueryParams.test.tsx` 全绿。→ 59/59 通过；G4b 按原文把空态用例改回「餐饮」并补「清除后回到成功态、列表真渲染出商户」一条；浏览器侧实测见 4.1 的 S-01。W2 复验 PASS。

## 3. mock 身份切换与 `/acc/me`

- [x] 3.1 在 `apps/pc/src/mocks/handlers/acc.ts` 加 `ROLE_BY_MOBILE`（`13800001111 → CONSUMER`、`13800002222 → MERCHANT`、`13800003333 → REGULATOR`，其余回落 `CONSUMER`）与模块级 `currentAccount`；登录回包的 `role` 按号码取；验证：`apps/pc/src/mocks/handlers/handlers.test.ts` 新增三号段 + 未知号码四条用例全绿。→ 158/158 通过（G2；W1 验收者自跑 exit 0）。
- [x] 3.2 新增 `GET /acc/me` handler：返回 `accountId` / `role` / `realNameStatus` / `walletStatus` / `mobile` / `realName` / `createdAt`（**不含** `merchantId`），`role` 与登录一致；验证：同文件新增用例断言字段集合与角色一致性，且断言响应体无 `merchantId`。→ 158/158 通过；浏览器实测 `GET /api/v1/acc/me` 由 500 转 200 JSON（W1 验收者复核 exit 0）。
- [x] 3.3 手工核对三种身份：`apps/pc` 下 `$env:VITE_MSW_ENABLED='true'; pnpm dev --port 5174`，分别用三个号码登录，侧栏分别出现消费端三组 / 经营端分组 / 监管端分组；验证：记录三次登录后的侧栏分组名与首屏 URL。→ 实测（2026-12-07，5174）：13800001111 → `/`，分组「找好店 / 红黑榜 / 我的画像」；13800002222 → `/`（**消费端首页**），分组「工作台（经营工作台）/ 经营（商品上架管理、订单管理、秒杀活动配置、我的店铺·档案维护、证照上传 OCR 预审）」；13800003333 → `/supervise`，分组「工作台（监管工作台）/ 监管（全量档案核验、资金流水审计、信用总览、红黑榜管理）」。新发现：经营身份落 `/` 而非 `/workspace`，已登记 BUG-07。

## 4. 巡页补全与台账回写

- [x] 4.1 消费端逐页走查（G-01 / G-03 / G-08 / S-01 / S-02 / S-04）：每页首屏、输入、清空、翻页、刷新、后退六个动作，记录 console error 与 4xx/5xx；验证：`docs/qa/PC-缺陷台账.md` 覆盖表对应行有结论。→ 6 页全部有结论；S-01 实测下拉「餐饮」→ `category=%E9%A4%90%E9%A5%AE` 200、选「全部」参数消失、翻页 `page=2` 200；S-02 确认投诉入口已不在动作行；刷新与后退的执行边界已在台账「动作矩阵」注明。
- [x] 4.2 经营端 6 页（M-01 / M-03 / M-04 / M-22 / M-25 / M-41）与监管端 5 页（R-01 / R-02 / R-04 / R-11 / R-22）逐页走查，P-58 导致的「商户编号未就绪」按降级记录、不判通过；验证：覆盖表 11 行由「未巡」改为有结论。→ 11 页全部有结论；全部端点 200、无 error 级 console；证照页实测落「商户编号未就绪…」降级（P-58），按降级不判通过。
- [x] 4.3 回写缺陷台账：18 页覆盖表、BUG-02（已修：品类改枚举）、BUG-05（部分：`/acc/me` 已 mock，刷新掉线仍属设计）、BUG-06（已修：角色切换），新发现缺陷按 BUG-07 起编号追加；验证：台账内三个编号状态行都指向本变更。→ 已回写：覆盖表 17 页有结论 + S-21 仍不可达（附原因）；BUG-02 / 05 / 06 状态行均指向本变更；新增 **BUG-07**（经营身份落地 `/`）与**观察-03**（演示商户 15 条 vs 页面 14 家）；并在「动作矩阵」注明刷新 / 后退的工具边界，避免被读成「已通过」。
- [x] 4.4 在 `docs/联调口径/pending.md` 登记 **P-64**「品类无枚举接口，前端字典为快照」：现象、默认取值（沿用 shared 字典）、影响面、校验命令（`grep -c "'农资'" packages/shared/src/categories.ts`）；验证：`node scripts/check-doc-consistency.mjs` exit 0。→ exit 0（PASS 19 / FAIL 0）；另按 W1 验收 GAPS 补正 P-21 现状措辞与 changelog（追加行，不改写）。

## 5. 门禁

- [x] 5.1 `pnpm lint` 与 `pnpm typecheck`；验证：两条命令 exit 0。→ 改测试后**复跑**：`lint exit 0`、`typecheck exit 0`（首轮在 2.x 定稿前跑过一次，同样 exit 0；日志见 `.tmp/fanout/unblock-pc-crawl-and-fix-category-filter/{lint,lint2,typecheck,typecheck2}.log`）。
- [x] 5.2 目标测试 + 全量：`npx vitest run packages/shared/src/categories.test.ts apps/pc/src/features/shops apps/pc/src/pages/ShopsPage.test.tsx apps/pc/src/mocks/handlers/handlers.test.ts` 与 `pnpm test`；验证：目标文件全绿，全量除 `BASELINE.md` 已登记的 `acceptance.test.tsx` 并发偶发外全绿。→ 目标文件全绿（`features/shops` 108、`ShopsPage` + `ShopsFilterBar` 38、`handlers.test` 158、`categories.test` 6）。全量两次：第一次（机器上有并发 agent + dev server）`Test Files 8 failed | 246 passed`、`Tests 3174`，失败全为 5s/20s/30s/120s **超时**，8 个文件隔离复跑 **8/8 通过**（`.tmp/.../retry-8files.log`）；第二次（空闲）`Test Files 1 failed | 253 passed`、`Tests 1 failed | 3173 passed`，唯一失败 = `acceptance.test.tsx > 6.1 > CONSUMER 直达 /shops 渲染 找好店`（该文件耗时 388s），**与 `BASELINE.md:405` 已登记的偶发签名完全一致**；隔离复跑 `acceptance.test.tsx` → 42/42 通过。结论：全量除已登记偶发外全绿。
- [x] 5.3 `openspec validate unblock-pc-crawl-and-fix-category-filter --strict`；验证：exit 0。→ `Change 'unblock-pc-crawl-and-fix-category-filter' is valid`，exit 0。注意 `openspec validate --all --strict` 当前为 25 passed / 1 failed，失败项是**另一个会话**新建的 `audit-miniprogram-pages`（非本变更），故「归档前 `--all --strict` 全绿」需等它补齐。

## Workflow follow-up

- 归档前确认台账 BUG-02 / 05 / 06 状态与覆盖表已回写，且 `openspec validate --all --strict` 全绿。
- 品类枚举接口（P-64）由后端会话定档后，删除 shared 的字典快照并改走契约接口；本变更不预置该动作。
- 若后续恢复 `shared-shops-list` 主规格，把「品类为枚举」写成 Requirement（当前无该能力，故本变更 skip_specs）。