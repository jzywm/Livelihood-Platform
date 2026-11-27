# Proposal

## Why

G-08「个人中心·画像管理（四权）」已在 `apps/pc/src/routes/registry.ts` 登记为 M1，但 `apps/pc/src/routes/pages.ts` 没有映射组件，用户只能看到统一占位页；同时网关把 `/api/v1/profile/**` 整段当成内部接口拦截，画像的前端接口在入口不可达。四权没有可用界面，「画像可控、不杀熟」这条红线就无法验收。

## What Changes

- 新增 G-08 画像管理页：查看画像（脱敏标签、来源、授权状态）、修改主动完善、关闭/重新开启个性化、删除画像（二次确认 + 30 天清理提示）。
- 页面内提供六类数据源授权切换（仅 `RESUME` / `BEHAVIOR` / `REVIEW` 可撤回）、习惯与购买影响因素查看/清除、操作审计分页、个性化信息流与使用引导。
- 画像不可用或关闭个性化时，页面如实降级（通用推荐/通用引导、空习惯态），MUST NOT 用本地假数据冒充画像结论。
- `routes/pages.ts` 增加 G-08 懒加载映射；`mocks/handlers/` 按契约形状补齐 PROFILE handlers，供无后端时验收版式与交互。
- 网关新增 `id: profile` 路由（`/api/v1/profile/**` → `:8088/profile/**`，内部服务档超时 `1000`ms），并把内部接口守卫由 `/api/v1/profile/` 收窄为 `/api/v1/profile/internal/`；`/profile/recommend` 等内部路径继续 `404 + 3006`。
- 文档同步：`docs/api/04-接口文档.md` 前端接口数 74→85（含本变更之前的画像接口）、`docs/联调口径/env.md` E-09 的 PROFILE 说明与 `GATEWAY_PROFILE_URI` 登记、`platform-gateway` 规格。

## Capabilities

### New Capabilities

- `platform-frontend-profile`: 画像管理页的四权交互、来源授权、习惯区、审计、个性化开关与降级呈现。

### Modified Capabilities

- `platform-gateway`: 新增 PROFILE 前端路由，并把内部接口守卫范围由「PROFILE 全部路径」收窄为「PROFILE 内部路径」。

## Impact

- 前端：`apps/pc/src/pages/ProfilePage.tsx`（新增）、`apps/pc/src/routes/pages.ts`、`apps/pc/src/features/profile/`、`apps/pc/src/mocks/handlers/profile.ts`、`apps/pc/src/query/keys.ts`（已有 profile 键，直接复用）。
- 网关：`services/gateway/src/main/resources/application.yml`（新增路由 + 收窄 `internal-paths`）、网关路由与内部接口守卫用例。
- 文档：`docs/api/04-接口文档.md`、`docs/联调口径/env.md`、`docs/architecture/02-架构与服务职责.md`（PROFILE 对外接口数 0→11）。
- 依赖：P1 的 9 个接口 + P2 的 2 个习惯接口；网关内部拦截变更只影响 `/profile/**` 的内部路径。