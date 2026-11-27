# Design

## Context

见 `proposal.md` 的 Why。当前事实：

- ASSIST 后端 8 个前端 operation 已交付，`POST /assist/chat` 同时支持 JSON 与 SSE；网关 `id: assist` 已放行 `/api/v1/assist/**`，5s 超时、AI 档 10 次/分/账号。
- `apps/pc` 已有 G-10 的注册表条目（`path: null`，非独立路由）与 `features/assistant/whitelist.ts`，但没有浮窗组件、没有消息流、没有调用点；`apps/pc/src/mocks/handlers/` 没有 assist handler。
- `packages/api-client` 的 assist 端点模块只实现 7 个 JSON operation；文件头明确标注 SSE 流式模式未实现，`request()` 只解 JSON 信封。
- `services/assist/src/assist/api/deps.py` 的 `ASSIST_PROFILE_PATH` 缺省是 `/internal/profile`，与契约 `/profile/internal/profile` 不一致；部署必须显式覆盖，否则静默回退 `MockProfile`。
- `RootLayout` 是全局外壳，持有角色集合与路由环境，是浮窗唯一的合理挂载点。

## Goals / Non-Goals

**Goals:**

- 用最小新增面把已有后端接到用户面前：一个全局浮窗、一个 SSE 通道、一套动作卡与快捷卡、一个反馈入口。
- 让 J1/J2/J5/J15 在 PC 端可被真实点击与验收；J3 推荐保持默认关闭，不制造「已接入真实商品」的错觉。
- 保持白名单、二次确认、会话 TTL、脱敏与内容安全等既有口径不变，只做消费。

**Non-Goals:**

- 不接 PROD 真实候选、不新增 TradePort、不做购买验证。
- 不做槽位、滚动摘要、受限 ReAct、工具调用。
- 不做 K3 图像问答、AICORE K6 路由、多模态内容安全。
- 不做 OSS WORM 桶、内容安全外部通道、压测与生产放量。
- 不抽 `packages/assistant`：当前只有 PC 一个消费方，先放应用层，等小程序端开工再抽。

## Decisions

### D1 挂载点：`RootLayout` 内固定定位浮窗，不新增路由

在 `RootLayout` 的 `AppShell` 子节点里渲染 `<AssistantDock />`，用 `position: fixed` 贴右侧；`roles.length === 0` 或 `pathname` 命中 `/auth/*` 时不渲染。

- 同时移除 `HomePage` 里旧的 `features/home/AssistantDock`「问一问」挂载：它只是首页局部占位，全局浮窗接管后继续保留会在首页出现两个重叠入口（浏览器手验发现）。旧组件与其测试一并删除，避免死代码。
- 为什么不用独立路由：IA:197 明确 G-10「非独立路由」，独立路由会与主内容抢层级，也会破坏既有 110 条路由登记与一致性测试。
- 为什么不逐页挂载：会出现 N 份实例、N 份会话状态，且新页面容易漏挂。
- 为什么不用 `createPortal(document.body)`：浮窗需要 `useNavigate`、角色 store 与路由上下文；留在 `RootLayout` 内即可拿到，且不破坏 `AppShell` 的地标结构。
- 备选：挂在 `AppShell` 增加 overlay 槽位。需要改 `@minsheng/ui` 的公共组件契约，收益不足，暂不采用。

### D2 SSE 通道：在 `api-client` 新增 `streamAssistChat`，用 `fetch` + `ReadableStream`

新增 `streamAssistChat(body, { signal, onEvent })`，逐帧解析 `event:` / `data:`，处理注释帧（keep-alive）与 `token` / `action` / `done` / `error` 四类事件；鉴权头复用 `request.ts` 的 `resolveAuthToken`（与 `setAuthTokenProvider` 同一来源），链路头复用 `newRequestId` 生成规则；401 交给既有 `sessionExpiredHandler`。

- 为什么不用 `EventSource`：它只能 GET、不能带请求体与自定义鉴权头，而 `POST /assist/chat` 需要 body 与身份头。
- 为什么不用 axios：浏览器端 axios 不能直接暴露 `ReadableStream` 的增量读取；用 `fetch` 更直接。
- 为什么仍放在 `api-client`：鉴权、traceId、错误映射的单一出口在 `request.ts`，在页面里另写一套 fetch 会分叉；SSE 是传输层能力，不是某个页面的私事。
- 失败策略：流在 `done` 前断开或返回非 2xx，回退一次 `assist.chat`（`stream=false`）；仍失败则展示可重试与人工入口。回退只做一次，避免放大延迟。
- 备选：在 `features/assistant` 内直接写 fetch。实现更快，但会把鉴权/错误口径复制到页面层，后续小程序端无法复用，否掉。

### D3 浮窗状态：组件内状态 + `sessionStorage` 只存 `sessionId`

消息列表、输入、流式状态、动作卡都在 `AssistantDock` 内用 `useReducer` 管理；`sessionId` 存 `sessionStorage`（键 `assist.sessionId`，带时间戳，30 分钟过期），不存对话原文；登出、清空会话、切换账号时删除。

- 为什么不用全局 store：浮窗只有一个实例，跨页面保持靠组件不卸载 + `sessionStorage`；放进 `uiStore` 会让 UI 状态与业务会话耦合。
- 为什么不用 `localStorage`：多标签页共享会串会话，登出后残留也不符合「不留跨会话记忆」的口径；`sessionStorage` 随标签页关闭而消失。
- 后端行为：`get_or_create` 在会话过期时会用传入的 `session_id` 新建空会话，不会报错；若 id 属于其他账号则返回 2002，前端按未授权处理并清本地 id。
- 备选：无持久化，刷新即新会话。实现最简单但体验差，且用户误以为丢消息；不采用。

### D4 白名单反查：在 `whitelist.ts` 增加 `findAssistantTarget`

把现有 `toPathPattern` 的编译逻辑复用到新纯函数 `findAssistantTarget(path, roles): RouteEntry | null`；`isAssistantTarget` 改为 `findAssistantTarget(...) !== null`；`confirmAssistantJump` 保持不变。

- 为什么需要：后端动作卡只给 `route` 与 `title`，前端要拿到 `RouteEntry` 才能复用 `confirmAssistantJump` 的唯一确认实现，并显示注册表里的页面名；现有 `isAssistantTarget` 只返回布尔，拿不到条目。
- 为什么不信任后端 `title` 直接弹确认：确认文案与目标页必须来自注册表，后端 title 只用于卡片展示；否则白名单与「单一事实源」形同虚设。
- 为什么不复制一份路径匹配：会与注册表漂移；必须复用 `toPathPattern` 与 `assistantWhitelistFor`。
- 备选：把后端 `route` 映射成 pageId 再查表。需要后端额外下发 pageId，契约要改；否掉。

### D5 推荐开关：构建期 `VITE_ASSIST_RECOMMEND_ENABLED`，默认 false

浮窗在开关关闭时不渲染推荐入口，也不主动调用 `POST /assist/recommend`；开关打开时显示入口，并在入口与结果旁持续展示「演示数据」。

- 为什么用构建期开关：当前没有公开的运行时配置端点；Nacos 配置只在后端，前端拿不到；为一个入口新增配置接口不划算。
- 为什么默认 false：M1 的推荐候选是 `MockCatalog` 的 7 条演示数据，`catalog_provider=live` 会直接失败；默认展示会把演示误读为真实接入，违反主 spec 的「演示数据必须可区分」。
- 代价：演示构建与生产构建是两份产物，需要在发布说明里写清；后续接 PROD 后应改成运行时开关。
- 备选：后端 `assist.switches` 增加 `recommend_ui_enabled` 并由某个公开接口下发。需要新接口与网关放行，超出 A 的范围；否掉。

### D6 渲染与安全：纯文本 + `white-space: pre-wrap`，不渲染 Markdown/HTML

回复按纯文本渲染，保留换行；链接不自动可点击；`citations` 只作为来源标签展示。

- 为什么：内容安全的第一道闸在后端，前端再引入 Markdown/HTML 渲染会新增 XSS 面；助手回复也不需要富文本。
- 备选：Markdown 渲染 + sanitize。多一个依赖与一条攻击面，收益不足；否掉。

### D7 错误映射：业务码 → 用户可行动状态

`2001` 跳登录；`2004` 显示「请求过于频繁，请稍后再试」；`4003` 显示 FAQ 建议 + G-01 人工入口；`5000`/网络/断流显示重试；其余业务错误显示通用失败文案。界面不展示原始 code、堆栈或上游地址。

- 为什么：用户只需要「下一步做什么」，排障信息留在日志与 traceId。
- 备选：直接展示后端 message。会把内部依赖名与错误码暴露给用户，否掉。

### D8 测试：Vitest + Testing Library + MSW，不引入 Playwright

组件与交互用 Vitest + Testing Library；网络用 MSW 的 8 个 assist handler；SSE 用可控的 `ReadableStream` fixture 测帧解析与断流回退；浏览器手验补一条验收记录。

- 为什么：仓库当前没有 Playwright/Cypress 配置，A 的目标是快速形成可点击的交付面；引入 e2e 框架会新增 CI 依赖与不稳定源。
- 代价：跨浏览器与真实网关的回归覆盖不足；用一条手验记录补足，后续 W5 再评估 Playwright。
- 备选：现在就上 Playwright。工期 +2~3 人日且要改 CI；A 阶段不采用。

### D10 白名单缺省路由：A 阶段只对齐前端 6 条 in-scope 页面

A 验收要求至少有一条真实可跳转链路。`assist.route.whitelist` 的代码缺省仍是旧路径（`/complain/create`、`/credit/detail` 等），与 `apps/pc` 注册表的 `assistantWhitelist` 页不一致；前端 `findAssistantTarget` 会全部拒绝。A 阶段只在后端缺省里新增/对齐 6 条：M-01 `/workspace`、M-22 `/manage/products`、M-25 `/manage/orders`、R-01 `/supervise`、R-02 `/supervise/archives`、R-11 `/supervise/funds`，并标注角色。

- 为什么不改注册表把 S-09 `/complaints/new` 拉进白名单：IA 的白名单是「PC 主线 ∩ 可进入」，S-09 属 shared/out-of-scope；为演示改路由归属会破坏 `platform-frontend-routing` 的口径与既有 110 条登记测试。消费者「我要投诉」在 A 继续走 FAQ + 人工入口，不承诺跳转。
- 为什么不绕过前端白名单直接跳：违反「白名单由注册表派生」与「越权 2002」的硬约束。
- 为什么不保持旧路径：旧路径没有一条能通过前端白名单，J2 动作卡会全部变成「目标不可达」，A 的交付面等于没有跳转。
- 代价：E-13 的「真实 route 取值」从 A 起只覆盖 6 条 in-scope 页面，其余仍待前端路由表/运营配置补齐；在 README 与联调清单里写明。

### D9 代码位置：先 `apps/pc/src/features/assistant/`，不抽 `packages/assistant`

浮窗组件、状态、SSE 消费、动作卡渲染都放应用层 feature；`packages/api-client` 只加传输能力。

- 为什么：浮窗依赖 `useNavigate`、`usePermissionStore`、`RootLayout` 与注册表，这些是应用层上下文；现在只有 PC 一个消费方，抽包会产生大量适配 props。
- 什么时候抽：小程序端开始接助手时，再把纯展示与协议层抽到 `packages/assistant`；届时以两个真实消费方为准。
- 备选：按 PDD 直接建 `packages/assistant`。会拖慢 A 且没有第二个消费方验证抽象；否掉。

## Risks / Trade-offs

- [SSE 被网关/开发代理缓冲] → 后端已发首字节与 10s 心跳，响应头带 `X-Accel-Buffering: no`；A 验收必须过 Vite 代理与网关两条链路；失败回退 JSON。
- [网关 5s 超时按整条流计时] → 既有 E-12 结论是「首字节」语义；若网关实现不一致，流会被掐断。A 用回退 JSON 兜底，并把该现象记入联调清单，不在前端硬扛。
- [`sessionStorage` 在隐私模式/禁用时不可用] → 捕获异常，退回内存态；刷新即新会话，功能不崩。
- [演示构建与生产构建漂移] → 推荐开关只影响入口，不影响其他能力；发布说明与界面「演示数据」标识双重提示。
- [`window.confirm` 体验粗糙] → A 先保证功能与安全，后续换设计化 Modal 不改 spec；确认逻辑仍走 `confirmAssistantJump`。
- [profile 缺省路径修正影响既有部署] → 显式设置 `ASSIST_PROFILE_PATH` 的部署不受影响；未设置的部署原先就是错的（会静默 MockProfile），修正后行为更正确；启动日志打印最终路径与是否启用 HTTP 适配器。
- [浮窗遮挡内容] → 默认收起为右侧入口按钮；展开宽度 380px，支持 Esc 关闭；小屏改为全宽抽屉，后续用真实页面验收调整。

## Migration Plan

1. 先合 `api-client` 的 SSE 通道与 `whitelist.ts` 的反查函数，均为新增导出，不改变既有调用。
2. 合浮窗与 MSW handler；`VITE_ASSIST_RECOMMEND_ENABLED` 缺省 false，生产构建不显示推荐入口。
3. 合 `deps.py` 缺省路径修正；部署侧若已显式设置 `ASSIST_PROFILE_PATH`，行为不变；未设置则从错误旧路径改为契约路径，并在启动日志可见。
4. 回滚：前端回滚到上一构建即可整体撤下浮窗；后端路径修正可用环境变量覆盖回旧值，无需回滚代码。
5. 灰度：浮窗没有服务端开关，按构建发布；建议先在演示环境完成手验，再合入主分支。

## Open Questions

- 演示构建的发布方式（同一产物的独立环境变量构建，还是单独 demo 流水线）留待发布时定；不影响本变更的 spec、方案与任务拆分。
- 设计化的二次确认弹窗视觉稿留待 UI 评审；不影响确认逻辑与白名单判定，后续替换 `window.confirm` 即可。