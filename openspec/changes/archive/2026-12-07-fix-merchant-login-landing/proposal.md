# Proposal

## Why

2026-12-07 的 PC 巡页（`docs/qa/PC-缺陷台账.md` BUG-07）确认：用经营身份（`13800002222`）登录后，地址栏停在 `/`、主内容区渲染的是**消费端首页**（页内搜索、快捷入口「找好店 / 红黑榜 / 我的画像」、优质小店榜单、今日推荐商品），而左侧侧栏已经是经营分组；用监管身份（`13800003333`）登录则正确落在 `/supervise`。

排查后确认**映射层是对的**：`@minsheng/shared` 的 `ROLE_HOME_ROUTE` 六个角色齐全（`MERCHANT` / `SUPPLIER` → `/workspace`），`status.test.ts` 用硬编码期望值锁住了这六条，注册表也导出了 `loginLandingRoute(role)`。缺陷在**登录 → 落地的这一段链路**：`LoginPage` 先用 `resolveRedirectTarget(location.state, role)`，而该函数**优先采用守卫写入的 `from`**，`role === null` 时又退化为 `/`。于是「从 `/` 被守卫踢到登录页」这种最常见的入口，登录成功后会被 `from='/'` 带回消费端首页，角色的正确落地页根本没机会生效。

`platform-frontend-routing` 主规格已要求「登录落地 MUST 使用『角色 → 落地路由』的单一映射，MUST 覆盖全部角色取值」，但没有把「守卫写入的来路与角色落地谁优先」写清，实现因此留下了这个缺口。

## What Changes

- **明确落地优先级**：角色落地映射是默认值；守卫写入的来路只在「当前角色可进入该来路」时胜出，MUST NOT 让 `from='/'` 把经营 / 监管身份带回消费端首页。
- **补齐映射完整性约束**：落地表的六条取值 MUST 全部有场景覆盖；表内未登记的角色 MUST 退化为 `/` 并留下可解释记录，MUST NOT 猜测。
- **补回归测试**：以「守卫把用户从 `/` 踢到登录页」为入口，断言经营身份登录后 URL 为 `/workspace`、监管身份为 `/supervise`；再补一条「真实深链 `/shops/:id` 登录后仍回到该深链」，防止修复把回跳能力砍掉。
- **非目标**：不改 `ROLE_HOME_ROUTE` 的取值（它已正确且有硬编码单测）、不改路由注册表结构、不改守卫的角色判定、不改 token 驻内存的既有取舍（刷新仍重新登录）、不给 `/ops` 与 `/rider` 做落地页（本期 PC 端零页面，仍按规格落 `/`）、不动 mock 的号码→角色映射（上一条变更已落地）。

## Capabilities

### New Capabilities

- 无。

### Modified Capabilities

- `platform-frontend-routing`: 在「登录按主角色落地，落地路由由角色到路由的单一映射决定」这条 Requirement 下写实六角色映射取值，并新增「守卫来路与角色落地的优先级」约束（来路可进入才胜出）；其余 Requirement 不动。

## Impact

- **代码**：`apps/pc/src/pages/LoginPage.tsx` 的 `resolveRedirectTarget`（来路与落地的优先级）与其测试 `LoginPage.test.tsx`；`apps/pc/src/routes/acceptance.test.tsx` 里已有的 `loginLandingRoute` 断言可能需补路由级用例。`packages/shared/src/status.ts` 的 `ROLE_HOME_ROUTE` **不改**。
- **文档**：`docs/qa/PC-缺陷台账.md` 的 BUG-07 状态行（修好后回写根因）。
- **数据 / 契约 / 依赖**：均不动。
- **风险**：把「来路优先」改成「角色可进入才用来路」会收紧深链回跳 —— 若某深链本就属于角色无权访问，改后用户会落到自己的落地页而不是无权限态；需在测试里同时钉住「有权深链仍回跳」与「无权深链不再把人带进消费端首页」两条，避免修一个坏一个。