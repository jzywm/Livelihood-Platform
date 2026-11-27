# Tasks

## 1. 页面骨架与路由接入

- [x] 1.1 新增 `apps/pc/src/pages/ProfilePage.tsx` 与 `features/profile/` 取数 / 交互目录，在 `routes/pages.ts` 增加 `G-08` 懒加载映射（独立 chunk）；验证：`pnpm test apps/pc/src/routes/pages.test.tsx` 通过，G-08 不再渲染占位
- [x] 1.2 页面准入：未登录引导登录、非消费端角色展示无权限并给返回入口；验证：`routes/access.test.tsx` 与新增 G-08 用例通过
- [x] 1.3 页面结构落五个分区（概览 / 数据源授权 / 我的习惯 / 操作审计 / 信息流与引导），窄屏单列、宽屏两列；验证：页面快照或版式用例断言五个分区标题存在

## 2. 四权交互

- [x] 2.1 概览区：展示脱敏标签、来源与授权状态、个性化开关、更新时间；验证：页面用例断言渲染字段与「最近更新」文案
- [x] 2.2 关闭 / 开启个性化：调用 `POST /profile/me/opt-out` 后失效 `profile.listMe` 并提示「推荐回退通用规则、价格不变」；验证：交互用例断言请求与提示
- [x] 2.3 删除画像：二次确认弹窗展示 30 天清理期限，确认后调用 `DELETE /profile/me` 并跳转或刷新；取消时不发请求；验证：两条交互用例通过
- [x] 2.4 修改主动完善：兴趣 / 职业 / 城市可编辑并提交 `PUT /profile/me`，成功后重取；验证：交互用例断言提交体与重取

## 3. 授权、习惯、审计与信息流

- [x] 3.1 数据源授权区：六类来源，仅履历 / 行为 / 评论可切换，实名 / 购买 / 主动完善只读并说明依据；验证：切换与只读两类用例通过
- [x] 3.2 我的习惯区：六类习惯 + 十类因素，可展开样本量 / 置信度 / 证据；无数据时显示空态并说明原因；不展示人格推断标签；验证：展开与空态两条用例通过
- [x] 3.3 清除习惯：二次确认后调用 `DELETE /profile/me/habits` 并重取，提示已清除；验证：交互用例通过
- [x] 3.4 操作审计区：分页展示操作类型、时间与明细，翻页保持筛选条件；验证：分页用例通过
- [x] 3.5 信息流与引导区：渲染 `GET /profile/feeds` 与 `GET /profile/guidance`，关闭个性化时显示通用标识；验证：个性化与通用两种状态用例通过

## 4. 降级与错误态

- [x] 4.1 每个分区独立错误态与重试，画像接口失败时其余分区仍可用；验证：错误态用例断言重试按钮存在且不出现伪造画像数据
- [x] 4.2 习惯服务降级时展示「暂时无法获取」而非空态，避免把失败误读为「没有习惯」；验证：降级用例通过

## 5. MSW 契约形状

- [x] 5.1 新增 `apps/pc/src/mocks/handlers/profile.ts`，覆盖页面用到的 9 个 operation，字段与 `services/profile/docs/openapi.yaml` 一致，仅在 `VITE_MSW_ENABLED` 打开时启用；验证：`mocks/handlers/handlers.test.ts` 与契约解析测试通过
- [x] 5.2 测试复用同一份 handler，不另写页面内假数据；验证：全局检索 `pages/ProfilePage.tsx` 与 `features/profile/` 无硬编码画像结论

## 6. 网关路由与内部守卫

- [x] 6.1 在 `services/gateway/src/main/resources/application.yml` 新增 `id: profile` 路由（`/api/v1/profile/**` → `${GATEWAY_PROFILE_URI:http://localhost:8088}`，改写 `/api/v1/{svc}/**` → `/{svc}/**`，超时 `1000`ms，熔断 `profileCircuitBreaker`），并把 `internal-paths` 由 `/api/v1/profile/` 收窄为 `/api/v1/profile/internal/`；验证：`GatewayRoutingIntegrationTest` 路由用例通过
- [x] 6.2 更新既有「内部接口不可经网关访问」用例：`/api/v1/profile/internal/profile` 返回 `404 + 3006`，`/api/v1/profile/me` 正常转发；验证：两条网关用例通过
- [x] 6.3 登记 `GATEWAY_PROFILE_URI` 到 `services/gateway/.env.example` 与 `docs/联调口径/env.md`；验证：`grep` 命中且 `check-doc-consistency` exit 0

## 7. 文档收口

- [x] 7.1 `docs/api/04-接口文档.md` 前端接口总数 85 与 PROFILE 章一致；`docs/architecture/02-架构与服务职责.md` 的 PROFILE 对外接口由 0 改为 11；`docs/adr/11-决策记录.md` D33 补「G-08 消费端页面例外」；验证：`check-doc-consistency` exit 0
- [x] 7.2 `docs/design/13-Agent推荐设计.md` 中仍把 PROFILE 描述为「最小版」的段落一并修正；验证：全文检索「最小 PROFILE」无现行口径命中

## 8. 集成检查

- [x] 8.1 前端门禁：`pnpm lint`、`pnpm typecheck`、`pnpm test` 全部 exit 0；验证：逐条命令与退出码记录
      **✅ 已完成（2026-11-27）**：`pnpm lint` → exit 0；`pnpm typecheck` → exit 0（4 个 tsconfig）；`pnpm test` → exit 0（Test Files 185 passed / Tests 2332 passed，276.46 s）。
- [x] 8.2 真机联调（PROFILE + 网关 + PC）：登录后进入 `/me/profile` 完成查看、关闭个性化、撤回行为授权、删除画像；网关直连 `/api/v1/profile/internal/profile` 返回 `404 + 3006`；验证：联调记录含请求 / 响应与截图或日志
      **✅ 已完成（2026-11-27，取代同日 R-2 的「环境未就绪」裁决——环境已就绪并实测通过）**：MySQL 8.0.35:3307 + PROFILE 8088 + 网关 18081（`GATEWAY_STORE=memory`）+ Vite 5173（`VITE_MSW_ENABLED=false`）；`run-drill.ps1` exit 0，断言 **30/30 PASS**。查看（六类来源齐）、关闭个性化（`DISABLED`）、重新开启（`PUT /me`，D4a）、撤回行为授权（`revoked_at` 落库、撤回后再写事件 422/3007）、删除画像（`cleanupDays=30`、DB `status=DELETED`）、审计/信息流/引导/习惯四读接口 200 全部通过；网关 `/api/v1/profile/internal/profile` → `404 + 3006`，直连 PROFILE 同路径带 `X-Internal-Token` → 200（证明是网关守卫而非服务未实现）；PC 页面 h1「个人中心·画像管理（四权）」+ 五个分区标题、无 `role=alert` 错误态、五条画像接口全 200、无 `[MSW]`。证据：`.tmp/fanout/add-profile-management-page/drill/`（`summary.md`、`assertions.txt`、逐条请求/响应、`09-profile-page-top.png`、`09-profile-page-habits-feeds.png`）。已知偏差：网关 memory 兜底（未验 redis store，本变更不涉及）、`PROFILE_HABIT_ENABLED=false`、页面联调时 Vite 代理对缺 `Authorization` 的 `/profile/*` 补同一 Bearer（StrictMode 下 `AssistantDock` 清理 401 触发全局登出的既有问题，范围外）。
      **⏳ 待跟进（不阻断本变更）**：软删语义——`DELETE /profile/me` 只置 `status=DELETED`，`auth_status` 仍 `ENABLED`，故删除后 `GET /me` 报「个性化已开启」而 `feeds/guidance/habits` 为 `personalized=false`，页面呈现「开关开启 + 信息流通用」并存（契约 `GET /me` 未暴露 status 字段）。按本变更 Non-Goals「不改后端接口与表结构」不在本变更内修，建议另开变更收口（证据：`drill/06-me-after-delete.response.txt`、`drill/07-feeds.response.txt`、`drill/08-db-state-after-delete.txt`）。

## Workflow follow-up

- 归档前确认 `openspec validate --strict` 全绿，并把本变更的两份 delta 分别合入 `platform-frontend-profile`（新建）与 `platform-gateway`。
- 归档后在 `AI_DEV_LOG/` 当日文件记录收口结论（产出物 + 验证证据）。