# Tasks

> 顺序：先补测试把缺陷钉住（红）→ 再改落地判定（绿）→ 再补映射完整性与路由级集成 → 最后门禁。每条都写验证命令，不凭印象勾选。

## 1. 用测试钉住缺陷（先红）

- [ ] 1.1 在 `apps/pc/src/pages/LoginPage.test.tsx` 的 `resolveRedirectTarget` 用例组补 `it.each` 组合，期望值**全部写字面量**：`('/', MERCHANT) → '/workspace'`、`('/', REGULATOR) → '/supervise'`、`('/', SUPPLIER) → '/workspace'`、`('/shops/mer_202601001', MERCHANT) → '/shops/mer_202601001'`、`('/manage/products', CONSUMER) → '/'`、`(undefined, null) → '/'`；验证：`npx vitest run apps/pc/src/pages/LoginPage.test.tsx` 红，且失败只出在 `('/', MERCHANT)` 与 `('/', SUPPLIER)` 两条（其余是既有行为，应当已经绿）。
- [ ] 1.2 在 `apps/pc/src/routes/acceptance.test.tsx` 补路由级用例：从 `/` 被守卫踢到 `/auth/login`（带 `state.from='/'`）→ 以 `MERCHANT` 登录 → 断言 URL 为 `/workspace` 且渲染经营工作台；验证：同文件红，失败原因是落到 `/`。

## 2. 改落地判定（转绿）

- [ ] 2.1 改 `apps/pc/src/pages/LoginPage.tsx` 的 `resolveRedirectTarget`：`from` 只在「角色集合非空且 `canEnterScope` 认可该来路的命名空间」时胜出，否则用 `loginLandingRoute(role)`；`role === null` 仍退化 `HOME_PATH`。复用 `registry.ts` 已有的 `canEnterScope` 与按路径取命名空间的既有能力，**不新建第二套前缀判断**。同步更新该函数上方注释（现注释写「回跳：守卫写入的来路优先」，与新口径不符）。验证：`npx vitest run apps/pc/src/pages/LoginPage.test.tsx` 转绿。
- [ ] 2.2 让登录页把当前角色的角色集合传给判定（会话层已有角色集合则直接用；只有主角色时传 `[role]`）。验证：同命令绿，且 1.2 的路由级用例转绿。

## 3. 补完整性防线

- [ ] 3.1 在 `apps/pc/src/routes/acceptance.test.tsx`（或 `apps/pc/src/shared-usage.test.ts` 既有落地断言旁）补映射完整性用例：遍历 `Role` 全部取值，断言 `loginLandingRoute(role)` 与硬编码表一致（`CONSUMER`/`OPERATOR`/`WORKER` → `/`、`MERCHANT`/`SUPPLIER` → `/workspace`、`REGULATOR` → `/supervise`），且每条落地路径都在注册表内可达；验证：`npx vitest run apps/pc/src/routes apps/pc/src/shared-usage.test.ts` 全绿。
- [ ] 3.2 顺手确认登录回包是否稳定携带 `role`：在 mock 与 `ACC-06` 契约两侧核对字段；若不稳定，**登记缺口**（按 P 编号进 `docs/联调口径/pending.md`）而不是在本变更里猜，并把结论写进 `docs/qa/PC-缺陷台账.md` BUG-07 行。

## 4. 台账回写与门禁

- [ ] 4.1 回写 `docs/qa/PC-缺陷台账.md` 的 BUG-07：状态改「已修」，现象行补根因（「来路优先于角色落地，`from='/'` 把经营身份带回消费端首页」），并注明「无权深链落角色首页」是有意的行为变化；验证：该行同时出现「根因」「已修」与承接变更名。
- [ ] 4.2 `pnpm lint` 与 `pnpm typecheck`；验证：两条命令 exit 0。
- [ ] 4.3 `npx vitest run apps/pc/src/pages/LoginPage.test.tsx apps/pc/src/routes/acceptance.test.tsx apps/pc/src/shared-usage.test.ts` 与 `pnpm test`；验证：目标文件全绿，全量除 `BASELINE.md` 已登记的 `acceptance.test.tsx` 并发偶发外全绿（该文件在本变更里被改动，偶发判定需附隔离复跑结果）。
- [ ] 4.4 `openspec validate fix-merchant-login-landing --strict`；验证：exit 0。

## Workflow follow-up

- 归档前确认 BUG-07 已回写，且 `openspec validate --all --strict` 全绿。
- 若 3.2 查出 `role` 不稳定，按 P 条目单开后续变更，不在本变更扩大范围。
- 「来路优先 → 可进入才优先」这一口径若后续影响助手深链跳转（`/assistant` 白名单），由那条变更自行引用本变更的 D1，不在此预置。