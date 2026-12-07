# Design

## Context

见 `proposal.md - Why`。设计需要回答三件事：缺陷到底在哪一层、修在哪一层、以及怎么保证不把「深链回跳」修坏。

排查结论（读代码后确认，非推测）：

- **映射层正确**：`packages/shared/src/status.ts` 的 `ROLE_HOME_ROUTE` 六角色齐全（`CONSUMER`/`OPERATOR`/`WORKER` → `/`、`MERCHANT`/`SUPPLIER` → `/workspace`、`REGULATOR` → `/supervise`），`packages/shared/src/status.test.ts:191-197` 用**硬编码**期望值逐条锁住，不走推导。
- **注册表出口正确**：`apps/pc/src/routes/registry.ts:495` 的 `loginLandingRoute(role)` 直接返回 `ROLE_HOME_ROUTE[role]`，`apps/pc/src/routes/acceptance.test.tsx:914` 已断言 `loginLandingRoute(Role.REGULATOR) === '/supervise'`。
- **缺陷在登录页的落地选择**：`apps/pc/src/pages/LoginPage.tsx:259-263` 的 `resolveRedirectTarget(state, role)` **先看 `state.from`**，只有 `from` 无效时才回落 `loginLandingRoute(role)`，且 `role === null` 时退化为 `HOME_PATH`。当用户从 `/` 被守卫踢到登录页（最常见入口），`from === '/'`，于是经营身份登录后被带回消费端首页——角色的正确落地页从未被读到。
- **为什么监管身份看起来是对的**：本次巡页中监管身份的登录入口是 `/auth/login` 直接重载（无 `state.from`），走的是 `loginLandingRoute` 分支；这与「监管被特殊照顾」的猜测无关，是入口差异。

## Goals / Non-Goals

**Goals:**

- 让「角色 → 落地路由」在**任何入口**下都生效：从 `/` 被踢到登录页也好、从深链被踢也好，经营身份都落 `/workspace`。
- 保留深链回跳：本角色可进入的来路（如 `/shops/:id` 这类只判登录的共享域）登录后仍然回到原处。
- 让「漏一个角色」「来路优先级被改坏」在单测层直接红。

**Non-Goals:**

- 不改 `ROLE_HOME_ROUTE` 的取值（已正确且有硬编码单测）。
- 不改路由注册表结构、`canEnterScope` 的角色判定、`RequireAuth` 的守卫语义。
- 不做「刷新保持登录」（令牌驻内存是既有取舍）。
- 不改 mock 的号码 → 角色映射（`unblock-pc-crawl-and-fix-category-filter` 已落地）。

## Decisions

### D1 落地判定改成「角色优先、来路有条件胜出」

`resolveRedirectTarget` 的判断顺序改为：

1. 若 `from` 是合法站内路径 **且** 当前角色可进入该来路的命名空间 → 用它（深链回跳保持）；
2. 否则用 `loginLandingRoute(role)`；
3. `role === null` 时用 `HOME_PATH`（既有退化，不变）。

「可进入」复用注册表已有的 `canEnterScope(roles, scope)`（`registry.ts:505`）与按路径取命名空间的既有能力，**不新建第二套前缀判断**——否则又是一份要同步的映射。

理由：`from` 表达的是「用户原本想去哪」，角色映射表达的是「这个身份的家在哪」。前者在越权时毫无意义（把人送回别人的首页比落空更糟），后者恒定有效，所以顺序必须是「先看能不能去，再决定去哪」。

代价：无权深链不再呈现「落地后无权限态」，而是直接落到自己的落地页。这是行为变化，必须在测试里写明（见 Risks 第 2 条）。

### D2 不用「白名单列出哪些 from 允许」

不采用「`from === '/'` 时特殊处理」这种打补丁方案：它只修好本次观测到的那一个入口，`/rankings`、`/me/profile` 等消费端路径同样会把经营身份带回去。以「命名空间是否可进入」为判据，才能一次覆盖全部消费端路径。

### D3 测试分三层，期望值全部硬编码

1. **纯函数层**（`LoginPage.test.tsx` 既有 `resolveRedirectTarget` 用例位）：以 `it.each` 覆盖 `(from, role)` 组合 ——
   - `('/', MERCHANT)` → `/workspace`（本次缺陷的回归锚点）；
   - `('/', REGULATOR)` → `/supervise`；
   - `('/shops/mer_202601001', MERCHANT)` → 原深链（回跳不被砍）；
   - `('/manage/products', CONSUMER)` → `/`（无权深链落角色首页）；
   - `(undefined, null)` → `/`（既有退化不变）。
2. **映射完整性层**：遍历 `Role` 的全部取值，断言 `loginLandingRoute(role)` 落在 `{/, /workspace, /supervise}` 且与硬编码表一致 —— 新增角色漏登记时直接红。
3. **路由级集成**（`routes/acceptance.test.tsx` 既有风格）：从 `/` 被守卫踢到登录页 → 以经营身份登录 → 断言 URL 为 `/workspace`。

期望值一律写字面量，**不从 `ROLE_HOME_ROUTE` 或 `loginLandingRoute` 推导**——这是本仓库已经踩过的坑（`ShopsFilterBar.test.tsx` 曾因「期望与实现同源」被判阻断）。

### D4 不改共享包的取值，只改消费方

`ROLE_HOME_ROUTE` 是六角色单一事实源，本次不动它；`loginLandingRoute` 也不加参数。改动集中在 `LoginPage.tsx` 的 `resolveRedirectTarget`，把「来路是否可进入」的判定传进去（角色集合由会话层提供）。

## Risks / Trade-offs

1. **收紧深链回跳的语义**：改后「无权深链」不再停在无权限态而落到自己的首页。缓解：D3 第 1 层同时钉住「有权深链仍回跳」与「无权深链落角色首页」；台账 BUG-07 行注明这是有意的行为变化。
2. **角色未回填时的竞态**：`role === null` 仍退化到 `/`。若某次登录回包缺 `role`，经营身份仍会落 `/` —— 这是「不猜角色」的既定口径（规格「角色集合无序时不自行挑选主角色」），不在本变更修。缓解：在任务里要求顺手确认登录回包的 `role` 是否稳定非空，若不是则单开问题登记，不要在本变更里改配额。
3. **`canEnterScope` 的入参是角色集合**：登录瞬间只有主角色，没有完整集合时不能拿它当「无权」证据（规格「角色加载期间不做否定判定」）。缓解：仅在角色集合非空时做来路判定，集合为空则退回角色落地页 —— 两害相权取「落到自己的家」。

## Migration Plan

无数据迁移。纯前端行为修正，可随页面发布；回滚 = 还原 `resolveRedirectTarget` 的判定顺序（一处函数）。

## Open Questions

- 登录回包是否稳定携带 `role`（`ACC-06` 契约里有，但 mock 与真实后端可能不同）——由实现阶段实测确认；若不稳定，登记缺口而不是在本变更里猜。