# Tasks

> 顺序：先补测试把缺陷钉住（红）→ 再改落地判定（绿）→ 再补映射完整性与路由级集成 → 最后门禁。每条都写验证命令，不凭印象勾选。

## 1. 用测试钉住缺陷（先红）

- [x] 1.1 在 `apps/pc/src/pages/LoginPage.test.tsx` 的 `resolveRedirectTarget` 用例组补 `it.each` 组合，期望值**全部写字面量**：`('/', MERCHANT) → '/workspace'`、`('/', REGULATOR) → '/supervise'`、`('/', SUPPLIER) → '/workspace'`、`('/shops/mer_202601001', MERCHANT) → '/shops/mer_202601001'`、`('/manage/products', CONSUMER) → '/'`、`(undefined, null) → '/'`；验证：`npx vitest run apps/pc/src/pages/LoginPage.test.tsx` 红，且**必定红**的是 `('/', MERCHANT)`、`('/', SUPPLIER)` 两条；`('/', REGULATOR)` 与 `('/manage/products', CONSUMER)` 按 design D1 同样属新行为、也会红（共 4 红，见 Ruling R5，原「只红两条」的口径已作废）；`('/shops/mer_202601001', MERCHANT)` 与 `(undefined, null)` 两条必须保持绿。→ 实测 exit 1，`Tests 4 failed | 21 passed (25)`：`(/, MERCHANT)` 期望 `/workspace` 实得 `/`、`(/, REGULATOR)` 期望 `/supervise` 实得 `/`、`(/, SUPPLIER)` 期望 `/workspace` 实得 `/`、`(/manage/products, CONSUMER)` 期望 `/` 实得 `/manage/products`；两条保绿项 ✓；既有 19 条全绿。
- [x] 1.2 在 `apps/pc/src/routes/acceptance.test.tsx` 补路由级用例：从 `/` 被守卫踢到 `/auth/login`（带 `state.from='/'`）→ 以 `MERCHANT` 登录 → 断言 URL 为 `/workspace` 且渲染经营工作台；验证：同文件红，失败原因是落到 `/`。→ 实测 exit 1，`Tests 1 failed | 42 passed (43)`，`Expected "/workspace"` / `Received "/"`，DOM 快照同时出现经营侧栏与消费端首页。

## 2. 改落地判定（转绿）

- [x] 2.1 改 `apps/pc/src/pages/LoginPage.tsx` 的 `resolveRedirectTarget`：`from` 只在「角色集合非空且 `canEnterScope` 认可该来路的命名空间」时胜出，否则用 `loginLandingRoute(role)`；`role === null` 仍退化 `HOME_PATH`。复用 `registry.ts` 已有的 `canEnterScope` 与按路径取命名空间的既有能力，**不新建第二套前缀判断**。同步更新该函数上方注释（现注释写「回跳：守卫写入的来路优先」，与新口径不符）。验证：`npx vitest run apps/pc/src/pages/LoginPage.test.tsx` 转绿。→ 转绿 25/25。实现补充：`registry.ts` **仅新增**导出纯函数 `scopeKeyOfPath(path)`（按注册表条目的 `scope` + 既有 `SCOPE_PREFIX` 取命名空间），未改任何既有导出；consumer 名空间下后台身份改落角色落地页、shared 一律放行、专属前缀按 `canEnterScope` 求交、未登记路径返回 `null` 走角色落地页。**命名空间归属取自注册表 `scope`，实现内无 `startsWith('/shops')` 一类字面判断**（该串仅出现在 `registry.ts:550` 的文档注释里，代码未使用）。
- [x] 2.2 让登录页把当前角色的角色集合传给判定（会话层已有角色集合则直接用；只有主角色时传 `[role]`）。验证：同命令绿，且 1.2 的路由级用例转绿。→ `acceptance.test.tsx` 43/43；`npx vitest run apps/pc/src/routes apps/pc/src/pages/LoginPage.test.tsx apps/pc/src/guards` → 10 files / 266 tests 全绿；`npx tsc -p apps/pc/tsconfig.json --noEmit` exit 0。

## 3. 补完整性防线

- [x] 3.1 在 `apps/pc/src/routes/acceptance.test.tsx`（或 `apps/pc/src/shared-usage.test.ts` 既有落地断言旁）补映射完整性用例：遍历 `Role` 全部取值，断言 `loginLandingRoute(role)` 与硬编码表一致（`CONSUMER`/`OPERATOR`/`WORKER` → `/`、`MERCHANT`/`SUPPLIER` → `/workspace`、`REGULATOR` → `/supervise`），且每条落地路径都在注册表内可达；验证：`npx vitest run apps/pc/src/routes apps/pc/src/shared-usage.test.ts` 全绿。→ 落在 `shared-usage.test.ts:119-148`（`LANDING_BY_ROLE` 六条字面量表 × 遍历 `Role`，另加键集合与注册表可达性两条）；11/11 通过；`routes` 239 全绿。反证：把期望表 `MERCHANT` 写成 `/` 时，红在「实现 vs 字面量」那一行，证明期望未从实现推导。
- [x] 3.2 顺手确认登录回包是否稳定携带 `role`：在 mock 与 `ACC-06` 契约两侧核对字段；若不稳定，**登记缺口**（按 P 编号进 `docs/联调口径/pending.md`）而不是在本变更里猜，并把结论写进 `docs/qa/PC-缺陷台账.md` BUG-07 行。→ **稳定，不登记 P 条目**：mock `apps/pc/src/mocks/handlers/acc.ts:258-267` 按手机号取 `role` 且未知号码回落 `CONSUMER`（恒为六方角色之一）；契约 `services/acc/docs/openapi.yaml:1210` 的 `SessionView.required` 含 `role`、生成类型 `acc.d.ts:1548` 必填；结论已写入台账 BUG-07 的「3.2 核对」行。
- [x] 3.3 **落地表未登记角色必须自身退化并留记录**（spec 场景 8 的「留记录」原先没有实现，由 3.1 暴露）：`loginLandingRoute(role)` 对表内未登记的取值 MUST 返回 `/` 并留下一条开发期可见的记录，MUST NOT 返回 `undefined`（现状会让 `navigate(undefined)`）；`resolveRedirectTarget` 不得把 `undefined` 传给路由。同步把 `LoginPage.test.tsx` 里「未登记角色」用例改为钉住函数自身的退化与记录，而不是只靠调用方的 `isRole` 收窄；验证：`npx vitest run apps/pc/src/pages/LoginPage.test.tsx apps/pc/src/shared-usage.test.ts apps/pc/src/routes` 全绿，且 `npx tsc -p apps/pc/tsconfig.json --noEmit` exit 0。→ 函数侧完成：`registry.ts` 新增 `FALLBACK_LANDING_ROUTE` 与 DEV 包裹的 `warnUnregisteredLandingRole`（沿用 `import.meta.env.DEV` + `console.warn`，生产摇掉；六个正常取值零日志）；`LoginPage.test.tsx` 29/29、`shared-usage.test.ts` 11/11、`routes` 228/228、`tsc` exit 0。**验收者指出仍有一段没闭环**（真实登录链路里 `isRole` 先把非法角色收窄成 `null`，到不了函数兜底，故 DEV 记录不触发）→ 见 3.4。
- [x] 3.4 把 3.3 的「留记录」补到**真实登录链路**上，并给两条防御分支补回归锁：① `LoginPage` 在 `isRole` 收窄掉非法角色时 MUST 留一条 DEV 记录（与 `registry.ts` 的兜底记录不得重复刷屏，同一次登录至多一条）；② 补两条用例——「来路为未登记路径（如 `/nonexistent-page`）+ `MERCHANT`」MUST 落 `/workspace`（保守拒绝）、「`role` 非空但 `roles` 为空」MUST 落该角色落地页（不得因集合空而误判无权）；验证：`npx vitest run apps/pc/src/pages/LoginPage.test.tsx apps/pc/src/routes` 全绿。→ 完成：`LoginPage.tsx:272-279` 新增 `warnUnregisteredSessionRole`（`import.meta.env.DEV` + `console.warn`，与 `main.tsx`/`mocks/browser.ts` 同款），`:427` 在 `isRole` 收窄后触发，落地行为未变；`LoginPage.test.tsx` 由 29 → 32 条（未登记来路 `'/nonexistent-page'`+`MERCHANT` → `'/workspace'`；`role=MERCHANT, roles=[]` → `'/workspace'`；真实链路 DEV 记录恰一条）。验收者复验 PASS：`LoginPage.test.tsx` 32/32、`routes` 228/228、`shared-usage.test.ts` 11/11、`tsc` exit 0；并核实「同一次登录至多一条」的不变量（`role===null` 早退在 `:307-310`、`loginLandingRoute` 在 `:312`，故 `registry` 的兜底 warn 在同一次登录中不可达），生产静默为静态结论（DEV 段被摇掉）。

## 4. 台账回写与门禁

- [x] 4.1 回写 `docs/qa/PC-缺陷台账.md` 的 BUG-07：状态改「已修」，现象行补根因（「来路优先于角色落地，`from='/'` 把经营身份带回消费端首页」），并注明「无权深链落角色首页」是有意的行为变化；验证：该行同时出现「根因」「已修」与承接变更名。→ 已回写：新增「根因（2026-12-07 排查）」行（明确「映射层没错、缺陷在 `resolveRedirectTarget` 让 `from` 无条件优先」，并更正原先「疑似只对 `REGULATOR` 分支」的错误判断）、「建议」行改为命名空间三类判定、状态行改 **已修** 并列出验证计数与「有权深链仍回跳 / 无权深链落角色首页」的行为变化说明。
- [x] 4.2 `pnpm lint` 与 `pnpm typecheck`；验证：两条命令 exit 0。→ `pnpm lint` exit 0、`pnpm typecheck` exit 0（3.4 定稿后实跑；日志 `.tmp/fanout/fix-merchant-login-landing/{lint,typecheck}.log`）。G3 先前提示的「工作区 CRLF vs `endOfLine: lf`」未构成失败：`pnpm lint` 不跑 prettier，`eslint` 通过。
- [x] 4.3 `npx vitest run apps/pc/src/pages/LoginPage.test.tsx apps/pc/src/routes/acceptance.test.tsx apps/pc/src/shared-usage.test.ts` 与 `pnpm test`；验证：目标文件全绿，全量除 `BASELINE.md` 已登记的 `acceptance.test.tsx` 并发偶发外全绿（该文件在本变更里被改动，偶发判定需附隔离复跑结果）。→ 目标文件 `3 files / 86 tests` 全绿，exit 0；全量 `pnpm test` **`Test Files 255 passed (255)` / `Tests 3203 passed (3203)`，exit 0** —— 本轮全量**没有**出现已登记的 `acceptance.test.tsx` 并发偶发（该文件在目标文件跑里也是绿），故无需附隔离复跑。
- [x] 4.4 `openspec validate fix-merchant-login-landing --strict`；验证：exit 0。→ `Change 'fix-merchant-login-landing' is valid`，exit 0。

## Workflow follow-up

- 归档前确认 BUG-07 已回写，且 `openspec validate --all --strict` 全绿。
- `role` 已确认稳定（3.2），无需后续变更承接。
- 「来路优先 → 可进入才优先」这一口径若后续影响助手深链跳转（`/assistant` 白名单），由那条变更自行引用本变更的 D1，不在此预置。
- 验收者提示「场景 2（角色集合无序）的『记录该退化』在主规格里有原文、本变更未新增缺口」——属既有口径债，不在本变更扩大范围。