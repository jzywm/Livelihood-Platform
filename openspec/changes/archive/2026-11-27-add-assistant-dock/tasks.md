# Tasks

## 1. 传输层、白名单与后端缺省路径

- [x] 1.1 在 `packages/api-client/src/endpoints/assist/index.ts` 新增 `streamAssistChat` 与 SSE 帧解析函数，处理 `token` / `action` / `done` / `error` 与注释帧；复用 `request.ts` 的 `resolveAuthToken` 与 `newRequestId`（唯一实现，不另建第二令牌源），并更新文件头「SSE 未实现」的过期说明。验证：新增单测覆盖四类帧、keep-alive、半帧分片与 `AbortSignal`；`pnpm vitest run packages/api-client/src/endpoints/assist` 通过。
- [x] 1.2 在 `apps/pc/src/features/assistant/whitelist.ts` 新增 `findAssistantTarget(path, roles)`，复用 `toPathPattern`；`isAssistantTarget` 改为委托。验证：单测覆盖模板路径、具体路径、查询串/哈希、外部链接、越权与未命中；`pnpm vitest run apps/pc/src/features/assistant/whitelist.test.ts` 通过。
- [x] 1.3 修正 `services/assist/src/assist/api/deps.py` 的 `ASSIST_PROFILE_PATH` 缺省为 `/profile/internal/profile`，并在 `ASSIST_PROFILE_BASE_URL` 非空且内部令牌为空时启动告警。验证：新增/更新 pytest 用例断言缺省路径与告警；`services/assist/.venv/Scripts/python -m pytest tests/unit/test_config.py -q` 通过。
- [x] 1.4 在 `services/assist/pyproject.toml` 的 `dev` extras 补 `pyyaml`，使契约测试在干净环境可收集（BASELINE R-2）。验证：`services/assist/.venv/Scripts/python -m pytest tests/contract --collect-only -q` 不再报 `ModuleNotFoundError: yaml`。
- [x] 1.5 对齐 `services/assist/src/assist/core/config.py` 的 `assist.route.whitelist` 缺省路由与 `apps/pc/src/routes/registry.ts` 中 `assistantWhitelist=true` 且 `delivery='in-scope'` 的页面（M-01 `/workspace`、M-22 `/manage/products`、M-25 `/manage/orders`、R-01 `/supervise`、R-02 `/supervise/archives`、R-11 `/supervise/funds`），新增对应意图键与角色；验证：`pytest tests/unit/test_config.py tests/unit/test_navigate.py -q` 通过，且每个 route 能被前端 `findAssistantTarget(route, role)` 命中（由 G5 用例覆盖）。

## 2. 浮窗骨架与挂载

- [x] 2.1 新建 `apps/pc/src/features/assistant/AssistantDock.tsx`：右侧入口按钮、展开/收起、标题、关闭、Escape 关闭、焦点回到入口、`role="complementary"` 与可读 aria-label。验证：组件测试断言入口、展开、Escape、焦点返回与 aria 属性。
- [x] 2.2 在 `apps/pc/src/layouts/RootLayout.tsx` 的 `AppShell` 内挂载 `<AssistantDock />`；`roles.length === 0` 或 `pathname` 以 `/auth` 开头时不渲染。验证：`RootLayout.test.tsx` 新增三例（已登录可见、未登录不可见、登录页不可见）。
- [x] 2.3 实现浮窗布局与响应式：桌面固定右侧 380px、窄屏全宽抽屉；补欢迎语、空态与接口失败态。验证：组件测试断言桌面/窄屏分支与空态、错误态；浏览器手验记录一张窄屏截图。
- [x] 2.4 移除 `HomePage` 旧「问一问」挂载（`features/home/AssistantDock`）及其测试，避免与全局 `features/assistant/AssistantDock` 在首页重复出现两个入口；验证：首页 DOM 只出现一个助手入口，`pnpm vitest run apps/pc/src/pages/HomePage.test.tsx` 与 typecheck 通过。

## 3. 流式对话

- [x] 3.1 新建对话状态 reducer（消息、流式状态、错误、重试）与发送/停止/重试动作。验证：reducer 单测覆盖发送、token 追加、done、error、stop、retry。
- [x] 3.2 接入 `streamAssistChat`：`stream: true`，按 `token` 追加、`done` 用完整 `reply` 校正、`action` 收集、`error` 转 UI 状态。验证：用可控 `ReadableStream` fixture 的组件测试断言逐段渲染与最终文本。
- [x] 3.3 流失败回退一次 JSON `assist.chat`（`stream: false`），成功则补全同一条消息；再失败进入错误态。验证：两条组件测试（断流后回退成功、回退也失败）。
- [x] 3.4 纯文本渲染与可访问性：保留换行、不解析 HTML/Markdown、链接不自动可点击；发送中禁止重复提交，`aria-live` 播报新增文本。验证：组件测试注入 `<script>` 与 `**bold**` 字符串断言按文本呈现；断言 disabled、abort 调用与 aria-live 节点。

## 4. 动作卡与白名单跳转

- [x] 4.1 把 SSE `action` 帧与 JSON `actions` 统一成动作卡列表，渲染 NAVIGATE / OPERATE / RECOMMEND / CLARIFY 四种类型。验证：组件测试断言四种卡片的标题与按钮。
- [x] 4.2 NAVIGATE：用 `findAssistantTarget(route, roles)` 取条目，调 `confirmAssistantJump`（注入自定义 confirm）后再 `navigate`。验证：确认跳转、取消不跳、越权不跳、外部链接不跳四例。
- [x] 4.3 OPERATE：展示步骤卡；仅 `auto_execute` 且目标命中的动作卡显示跳转按钮，跳转前同样二次确认。验证：两例（安全操作可跳、非安全操作只给步骤）。
- [x] 4.4 RECOMMEND / CLARIFY：仅标题卡；推荐开关关闭时不渲染推荐卡，开启时显示「演示数据」标识。验证：开关两态组件测试与标识文案断言。

## 5. 快捷卡、会话连续性与反馈

- [x] 5.1 接入 `assist.listQuickActions`：打开浮窗时按当前角色拉取，角色变化后重取。验证：MSW/组件测试断言请求次数与角色切换后的卡片变化。
- [x] 5.2 点击快捷卡：按意图发消息或调 `assist.operate`，结果进入同一消息流。验证：两例组件测试（对话型、代做型）。
- [x] 5.3 会话连续性：`done` 后把 `sessionId` 写入 `sessionStorage`（带时间戳，30 分钟过期）；刷新后优先复用；登出/清空时删除并调 `assist.removeSession`。验证：组件测试用假时钟覆盖 30 分钟内/外、清空、登出四例。
- [x] 5.4 反馈：每条助手消息渲染「有用/没用」，提交 `assist.createFeedback({ messageId, useful })`；成功置为已反馈，失败保留可重试。验证：两例组件测试。
- [x] 5.5 错误映射：2001 跳登录、2004 限流提示、4003 FAQ + G-01 人工入口、5000/网络/断流重试。验证：参数化组件测试覆盖五类，断言不出现原始 code 或堆栈。

## 6. MSW、文档与契约收口

- [x] 6.1 新建 `apps/pc/src/mocks/handlers/assist.ts`：8 个 operation 的契约形状响应，含 chat 的 JSON 与 SSE 两种模式。验证：`mocks/handlers/handlers.test.ts` 新增用例，字段与 `services/assist/docs/openapi.yaml` 对齐。
- [x] 6.2 组件与 handler 共用同一份 fixture，不在页面内硬编码回复或候选。验证：全局检索 `apps/pc/src/features/assistant` 无手写 `reply` / `candidates` 常量。
- [x] 6.3 更新 `docs/frontend/联调切换清单.md`：G-10 从「未接入」改为「已接入」，注明推荐仍为演示数据。验证：`node scripts/check-doc-consistency.mjs` exit 0。
- [x] 6.4 更新 `services/assist/docs/README.md`：补前端接入路径、浮窗入口、`VITE_ASSIST_RECOMMEND_ENABLED` 与演示数据标注。验证：与 `docs/frontend/联调切换清单.md` 口径一致，`node scripts/check-doc-consistency.mjs` exit 0。

## 7. 集成验收

- [x] 7.1 前端门禁：`pnpm lint`、`pnpm typecheck` 必须 exit 0；`pnpm test` 全绿，若命中 BASELINE R-1（RankingsList 并发超时）则隔离复跑并记录，不作为本变更失败。验证：逐条命令与退出码记录。
- [x] 7.2 后端门禁：`services/assist/.venv/Scripts/python -m pytest -q` exit 0。验证：命令与结果记录（含 23 个跳过项的说明）。
- [x] 7.3 浏览器手验主链路：登录 → 任意页唤起 → 问「怎么投诉」→ FAQ + 引用 → 说「我要投诉」→ 消费端按 D10 只给 FAQ/不可直达提示（不承诺跳转）→ 快捷卡 → 反馈 → 清空会话；merchant/regulator 的白名单跳转由 ActionCards 组件测试覆盖。验证：验收记录含截图/日志与失败项。
- [x] 7.4 降级与开关手验：关掉 LLM、断网、限流三种状态，确认 FAQ 建议、人工入口、重试均出现且不暴露内部错误；默认构建不出现推荐入口，演示构建出现且带「演示数据」。验证：默认/演示两次构建已手验（演示构建截图见浏览器记录）；降级三态由 `AssistantDock.test.tsx` 的「错误映射五类」用例覆盖（2001/2004/4003/5000/网络），未再手工断网。

## Workflow follow-up

- 评审通过后归档本变更，并把 delta 合入 `openspec/specs/platform-frontend-assistant/spec.md`。
- 在 `AI_DEV_LOG/` 当日文件记录本次交付的产出物与验证证据。