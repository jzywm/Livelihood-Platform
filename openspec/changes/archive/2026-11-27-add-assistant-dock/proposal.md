# Proposal

## Why

ASSIST 后端 M1 已交付 8 个前端 operation（对话 / 跳转 / 推荐 / 导购 / 代做 / 快捷卡 / 反馈 / 清会话），网关也已放行 `/api/v1/assist/**`；但 `apps/pc` 没有 G-10「助手浮窗」的任何组件与调用点，`apps/pc/src/routes/pages.ts` 也没有 G-10 映射。用户在任何页面都看不到「民生小助手」，后端的 FAQ、跳转与快捷卡能力无法被真实使用，M1 的 J1/J2/J5/J15 也就没有可验收的界面。

本变更只补**交付面**：把已有后端接到用户面前，推荐入口默认隐藏（J3 仍留待真实商品数据接入），并顺手修正会让画像联调「假绿」的 `ASSIST_PROFILE_PATH` 缺省值。

## What Changes

- 新增 G-10 助手浮窗 `AssistantDock`：挂在 `RootLayout` 的 `AppShell` 内，所有已登录页面可唤起；登录/注册页不渲染；不占独立路由。
- 新增 `api-client` 的 SSE 通道 `streamAssistChat`：解析 `token` / `action` / `done` / `error` 帧与 keep-alive 注释；流失败回退一次 JSON；复用现有鉴权头与 `X-Request-Id` 约定。
- 对话界面：消息流、输入、发送、停止、打字机渲染、空态/加载/错误；`NAVIGATE` 动作卡二次确认并走注册表白名单，`OPERATE` 步骤卡，`RECOMMEND` / `CLARIFY` 仅标题卡。
- 对齐 `assist.route.whitelist` 的代码缺省与前端注册表 6 条 in-scope 白名单页（M-01/M-22/M-25/R-01/R-02/R-11），让 A 至少有一条真实可跳转链路；消费者投诉页仍走 FAQ + 人工入口。
- 快捷卡：按角色拉取 `GET /assist/quick-actions`，点击发消息或执行操作；会话 `sessionId` 存 `sessionStorage`，30 分钟内刷新可续，登出/清空时删除；`DELETE /assist/session` 清空。
- 反馈：每条助手消息可点「有用 / 没用」，调 `POST /assist/feedback`；不做评论输入。
- 降级：LLM 不可用（4003）给 FAQ 建议 + G-01 人工入口；限流（2004）给等待提示；未登录（2001）跳登录；断流/网络错误给重试。
- 推荐入口默认隐藏；`VITE_ASSIST_RECOMMEND_ENABLED=true` 的演示构建才显示，并带「演示数据」标识，MUST NOT 把演示候选冒充真实商品。
- 补 `apps/pc/src/mocks/handlers/assist.ts`：8 个 operation 的契约形状 handler，供 `VITE_MSW_ENABLED` 与组件测试使用。
- 修正 `services/assist/src/assist/api/deps.py` 的 `ASSIST_PROFILE_PATH` 缺省值（`/internal/profile` → `/profile/internal/profile`），并在配置了 `ASSIST_PROFILE_BASE_URL` 但令牌为空时启动告警。
- 补齐 `services/assist` 的 `dev` extras 依赖 `pyyaml`，使契约测试在干净环境可收集（BASELINE R-2）。
- 补测试：组件/交互测试、SSE 帧解析、白名单反查、MSW 契约解析；不引入 Playwright。
- 文档：在 `docs/frontend/联调切换清单.md` 把助手浮窗从「未接入」改为「已接入」，并注明推荐仍为演示数据。

## Capabilities

### New Capabilities

- `platform-frontend-assistant`: PC 端助手浮窗的交付面行为——全局挂载与角色可见性、流式对话与降级、白名单动作卡与二次确认、快捷卡、会话连续性、反馈、推荐入口默认关闭与演示标识。

### Modified Capabilities

（无。既有 `platform-frontend-routing` 的白名单派生与二次确认口径不变，本变更只在其上做消费。）

## Impact

- 前端：`apps/pc/src/layouts/RootLayout.tsx`、`apps/pc/src/features/assistant/`（新增浮窗组件、状态、取数）、`apps/pc/src/mocks/handlers/assist.ts`（新增）、`apps/pc/src/query/keys.ts`（复用既有 assist 键）。
- 传输层：`packages/api-client/src/endpoints/assist/index.ts`（新增 SSE 通道；既有 7 个 JSON 端点不动）。
- 后端：`services/assist/src/assist/api/deps.py`（仅缺省路径与启动校验；8 个 operation 与网关路由不变）。
- 文档：`docs/frontend/联调切换清单.md`、`services/assist/docs/README.md`（补前端接入与演示数据标注）。
- 不在本变更内：真实商品候选（PROD）、TradePort、购买验证、槽位/滚动摘要/受限 ReAct、K3 图像问答、AICORE K6、OSS WORM 桶、内容安全外部通道、压测。J3 推荐仍不纳入本次验收。