# Design

## Context

动机与缺口见 `proposal.md`「Why」；行为契约见 `specs/platform-frontend-session-bootstrap/spec.md`。只补充决定实现形态的现状与约束：

- 令牌事实源是 `packages/shared/src/auth.ts` 的模块级内存单例（`token` / `roles` / `primaryRole` / `expiresAt`），全仓库不落任何浏览器可读存储；`apps/pc/src/stores/sessionStore.ts` 只镜像它，给 React 用。
- 换发只存在于 `packages/api-client/src/request.ts`：`refreshPromise` 私有单飞 + `refreshedToken` 覆盖 provider，唯一触发点是「业务请求已返回 `401 + 2001`」，且 `refreshSession` 未导出。该实现刻意「换发失败不重试」，直接上抛并调用失效处理。
- `apps/pc/src/routes/SessionBridge.tsx` 在 Router 内、`AppRoutes` 之前，注册 `setAuthTokenProvider` 与 `setSessionExpiredHandler`（后者清会话 + 跳登录页）。它不产生任何启动期请求。
- 服务端契约已具备且不改：`POST /acc/auth/refresh` 凭据只经 `HttpOnly` Cookie，返回 `SessionView`（`accessToken` / `expiresIn` / `accountId` / `role`）；轮换、单次使用、重用检测见主 spec `acc-session`。
- 桌面壳（`apps/pc/electron/`）只暴露 `window.desktop = { platform }`，`contextIsolation` 开启；承载固定 `http://127.0.0.1:17321/`，接口经同源转发（`connect-src 'self'` 不受影响）；打包态与 PC Web 使用**同一份** `dist` 产物，因此不能靠构建期开关区分运行时。
- 实测结论（`docs/frontend/桌面客户端说明.md` §5.2）：正常退出重启后 Cookie 仍在且 `refresh` / `/me` 均 200；`taskkill /F` 强杀会丢 Cookie（Chromium 未刷盘），属平台已知行为，不在本设计范围内修补。

## Goals / Non-Goals

**Goals:**

- 启动时用一次性静默换票把「凭据层的持久」兑现成「页面层的持久」，落地路由完全复用既有角色单一映射。
- 保证三条路径（有票成功 / 无票 / 票失效）在页面表现上互不污染：不闪登录页、不重试、不把用户留在半登录态。
- 让换发入口在全仓库仍然只有一份实现，且启动引导与并发 401 换发共用同一个在途请求。
- 后端不可达时不拖慢首屏：引导有明确超时上限并按异常路径放行到登录页。

**Non-Goals:**

- 不改服务端，不新增端点，不调 `acc.session.*` 配置，不碰 Cookie 属性（`Secure` / `SameSite` / `Path`）。
- 不改 `platform-frontend-routing` 的角色落地映射与来路优先级语义，只是消费它。
- 不做「访问令牌到期前的定时预换发」（proactive renewal），本期仍由 `401 + 2001` 触发请求内换发。
- 不做 PC Web 的多标签页会话协调；浏览器直开行为保持现状（详见 D2）。
- 不处理 `taskkill /F` 导致的 Cookie 丢失（平台行为，文档已登记）。

## Decisions

### D1 引导门挂在 Router 内、`AppRoutes` 外层，而不是守卫内或 `main.tsx` 里

```mermaid
flowchart TD
  A[进程启动 · 载入入口页] --> B{桌面运行时?}
  B -- 否 --> Z[渲染路由树 · 现状不变]
  B -- 是 --> C{本地存在会话提示标记?}
  C -- 否 --> D[结论: 无凭据]
  C -- 是 --> E[单飞 POST /acc/auth/refresh · 3s 上限]
  E -- 200 SessionView --> F[恢复会话/角色 · 按主角色落地]
  E -- 401+2001 --> G[清标记+清会话 · 结论: 凭据失效]
  E -- 超时/网络/异常 --> H[结论: 续期异常 · 放行登录页]
  D --> I[渲染路由树 · 落登录页]
  G --> I
  H --> I
  F --> J[渲染路由树 · 落工作台或保留深链]
```

- 选：`<SessionBridge /><SessionGate><AppRoutes /></SessionGate>`。理由：`SessionBridge` 先注册 provider 与失效处理，引导期间的 401 不会变成「未注册处理器的空转」；引导门在 Router 内才能读到 `location` 以保留深链。
- 备选 A（否决）：在 `main.tsx` 里 `await bootstrap()` 再 `createRoot().render()`。白屏期完全没有 React 语义、无法渲染引导态，且首屏与引导耦合，异常时只能整页失败。
- 备选 B（否决）：在 `RequireAuth` 里加 `booting` 第三分支。会把「启动时序」灌进守卫职责，守卫被 20+ 个挂点复用，改一处等于放大到全树；而且非受保护路由（登录页）仍会先渲染，闪登录页的问题并未解决。
- 结果：已登录用户从启动到工作台只多一次同源请求；未登录用户路径与现状完全一致。

### D2 只在桌面运行时启用，用 preload 暴露的 `window.desktop` 作为运行时探针

- 选：以 `window.desktop !== undefined` 判定桌面运行时（`apps/pc/electron/preload.cjs` 已注入，`contextIsolation` 开启，页面脚本无法伪造）。
- 备选 A（否决）：用 `env` / 构建期变量开两份产物。与 `platform-frontend-desktop-shell`「同一构建产物」口径冲突，且 dev 与打包态会分叉。
- 备选 B（否决）：用 `origin` 端口判定（`127.0.0.1:17321`）。dev 期是 5173，端口变化即静默失活；而「静默失活」正是最难发现的一类缺陷。
- 关键理由（不只是洁癖）：刷新令牌是**单次使用 + 轮换 + 重用检测**。浏览器多标签页各自启动续期时，后到的标签会重放已被轮换的凭据，服务端判定重用即**整族吊销**，用户被踢出登录。桌面客户端是单实例（`requestSingleInstanceLock`），没有这个并发面；浏览器有。因此 web 不启用不是保守，而是避免把 web 登出风险引进来。
- 代价：`window.desktop` 一旦被后续改动移除，引导会静默不启用。缓解：单测锁死探针读取 + `docs/frontend/桌面客户端说明.md` 登记该依赖。

### D3 「无票」用非敏感提示标记判定，而不是靠读 Cookie 或无条件打一次 401

页面脚本读不到 `HttpOnly` Cookie，所以「有没有票」在渲染层无法直接观测。三条路：

- 选：登录成功与续期成功时写一个**布尔提示标记**（仅 `'1'`，写入 `localStorage`，键名 `minsheng.desktop.session-hint`），登出与凭据失效时清除；启动时标记不存在即判「无凭据」，不发请求。标记不含任何令牌、账户号或角色，不属于凭据。
- 备选 A（否决）：无条件打一次 `refresh`，以 `401 + 2001` 当「无票」。后果是每次全新安装/登出后启动都在服务端留一条 401，污染鉴权失败监控口径；且与 spec「无凭据 MUST NOT 发起续期请求」直接冲突。
- 备选 B（否决）：新增服务端「会话探测」端点。为一个纯前端时序问题改服务端接口，且探测端点本身也会成为枚举面。
- 失配自愈：标记在而 Cookie 已失效 → 换发被拒 → 清标记 + 清会话 + 落登录页（D4 的「凭据失效」路径）；标记丢而在 Cookie 有效 → 少恢复一次，用户重新登录，无副作用。两个方向都不会把用户卡死。

### D4 换发入口收敛到 `packages/api-client` 的一个受控函数，返回结论而不是抛异常

- 选：在 `request.ts` 内导出 `renewSession(options?: { timeoutMs?: number }): Promise<SessionRenewResult>`，其中 `SessionRenewResult = { outcome: SessionRenewOutcome; session: RenewedSession | null }`、`SessionRenewOutcome = 'renewed' | 'rejected' | 'error'`；内部**复用现有 `refreshPromise` 单飞**，成功时照旧写 `refreshedToken`。渲染层只判结论，不 `catch`。
- 为什么结论里还要带 `session`：续期成功后要一次性回填令牌、账户号与角色（D5），而 `refreshedToken` 是不导出的模块内状态；把换发响应体一并交回，既避免渲染层再发一次 `/acc/me`，也不把令牌读取口子开在包外——`session` 只在 `renewed` 时非 null，且不写入任何浏览器可读存储。
- 备选 A（否决）：渲染层自己 `fetch('/acc/auth/refresh')`。会产生第二份换发实现，两套 Cookie 语义、两套错误口径；且与 401 触发的在途换发并发时**双发轮换**，正是 D2 里说的整族吊销触发器。
- 备选 B（否决）：让 `renewSession` 抛错由渲染层分类。`ApiError.kind` 的分档会泄漏到 UI 层，且容易出现「catch 住就当无票」的误判。
- 「不重试」不变：`renewSession` 只发一次，失败即返回结论，不做退避与循环；401 路径的既有语义（换发失败即上抛原错误 + 通知失效）保持原样，只是与启动引导共享同一个 promise。
- 超时：默认沿用 `config.timeoutMs`（15s），**启动引导显式传 3000ms**（`RequestOptions.timeoutMs` 已支持）。理由：首屏可接受的白屏上限是 3s 量级，15s 会让「后端挂了」表现为「客户端卡死」。

### D5 恢复会话走 `sessionStore` 的既有登录入口，不直接写 shared；也不额外拉 `/acc/me`

- 选：`useSessionStore.getState().login({ token, userId: accountId, roles: [role], primaryRole: role })`——它已负责写 shared auth、镜像角色、账号切换清理意图记录。
- 理由：`roleLoading` 的语义是 `roles.length === 0`，给到单角色即为 `false`，守卫不必再等 `/acc/me`；`SessionView.role` 与 `/acc/me` 的 `role` 同源（同一会话族签发），不拉 `/me` 可省一次往返，首屏更快。
- 备选 A（否决）：只调 `shared.setSession`。React 侧不重渲染，引导完成后守卫仍读到旧的 `authenticated`，出现「数据恢复了但页面不动」。
- 备选 B（否决）：恢复后再拉 `/acc/me` 校准。多一次往返，且当前 `/acc/me` 不返回多角色集合（`roles` 仍是单值角色），校准不出额外信息；等多角色是真实需求时再单独提案。

### D6 落地复用既有「来路 + 角色落地」解析，不新增第二套规则

- 选：续期成功后在引导门内做一次判定：当前路径为入口 `/` 或登录页时，按 `loginLandingRoute(role)` 导航（`replace: true`）；当前路径是已可进入的深链（如共享能力域 `/shops/...`）时保留不动，交给守卫放行。
- 理由：`LoginPage` 的 `resolveRedirectTarget` 已经把「来路是否属于本角色可进入的命名空间」的语义收敛过一遍（`scopeKeyOfPath` / `canEnterScope`）。引导只是没有 `state.from` 的那一版同一语义，复用同一批判定函数即可，**不复制判断**。
- 备选（否决）：一律 `navigate(landingRoute, { replace: true })`。会丢掉桌面端深链（例如审计侧从任务栏固定入口的状态恢复场景），与 spec 的「来路优先」场景冲突。

### D7 引导态渲染最小启动骨架，不做登录页占位

- 选：引导未决期间渲染一个无文案、无 spinner 闪烁的最小容器（沿用页面底色），并保证高度撑满，避免「白屏 → 登录页 → 工作台」三次闪动。
- 备选（否决）：渲染登录页骨架再跳走——正是要消除的闪动；渲染全屏 loading + 文案——未登录首次启动本来就不会进引导态，写了文案反而多一次无意义曝光。
- 上限：引导态存在时间受 D4 的 3s 超时约束，超时即按「续期异常」放行。

### D8 引导结论的记录沿用「开发期可见」的既有风格

- 选：`import.meta.env.DEV` 下 `console.info('[session-bootstrap]', outcome)`，生产态不打印；结论码四值（`restored` / `no-credential` / `expired` / `unavailable`）与 spec 的四类结论（恢复成功 / 无凭据 / 凭据失效 / 续期异常）一一对应，不含令牌、账户号或 Cookie 头（R-06 脱敏与日志保留口径）。实现见 `apps/pc/src/lib/sessionBootstrap.ts` 的 `SessionBootstrapOutcome`；`unavailable` 同时覆盖超时与传输异常两条路径。
- 备选（否决）：接入远端日志上报。渲染层无既有点位，且该信息只在排障时有价值，不值得为它新增一条上报通道。

## Risks / Trade-offs

- [启动引导与 401 换发并发导致双发轮换 → 服务端重用检测整族吊销] → 二者共用同一个 `refreshPromise`；`renewSession` 不另开请求路径（D4）。
- [`window.desktop` 探针被后续改动移除后引导静默不启用] → 单测锁死探针读取；文档登记该依赖；五连冒烟第 4 项作为端到端兜底。
- [提示标记与真实 Cookie 失配] → 两个方向均自愈（有标记无票 → 清标记落登录页；无标记有票 → 重新登录），两条路径都有单测（D3）。
- [后端不可达时首屏被拖 15s] → 引导请求 3s 上限 + 异常路径放行到登录页（D4/D7）。
- [弱网下换发成功但落地前又被业务请求 401] → 无额外风险：`refreshedToken` 已在模块内，同一单飞 promise 复用；仍不循环重试。
- [引导成功的角色与用户预期不符（多角色用户只拿到单一 role）] → 与登录路径同源同值，不是本次引入的偏差；多角色是独立需求（D5，Open Question）。
- [引导态被误当成「应用卡住」] → 3s 上限 + 落地后立即有内容；不引入前端计时器显示的进度提示（避免新文案与无障碍负担）。
- [桌面端 `taskkill /F` 后 Cookie 丢失，用户看到登录页] → 平台行为，已在 `docs/frontend/桌面客户端说明.md` §5.2 登记；本变更不试图绕过。

## Migration Plan

无数据迁移、无服务端变更、无破坏性接口改动；回滚只需移除引导门的挂载（其余模块可保留但不再被调用），页面立即回到变更前的「启动即登录页」行为。

落地顺序（与 `tasks.md` 对应）：

1. `packages/api-client`：导出 `renewSession` 与结论类型，复用单飞；补齐单测（含「与 401 路径并发只发一次」）。
2. `apps/pc/src` 新增启动引导模块与提示标记读写；补单测覆盖四类结论。
3. 挂载引导门；`sessionStore` 暴露启动恢复所需的最小写入路径（不新增重复的会话写入口）。
4. 端到端验证：打包态 `win-unpacked` 下「正常退出 → 重启 → 落在主角色工作台」，并复跑五连冒烟，随后回勾 `add-electron-desktop-packaging` 的 3.3 与 5.1。
5. 文档：`docs/frontend/桌面客户端说明.md` §5.2 改写为落地结论；在 `AI_DEV_LOG/` 当日文件记录收口。

## Open Questions

- 引导态是否需要正式视觉稿（当前仅最小底色容器，无文案）？若后续统一首屏骨架体系，可在不改本 spec 的前提下替换。
- 多角色用户启动时是否需要拉 `/acc/me` 对齐角色集合？当前 `/acc/me` 的 `role` 为单值，与 `refresh` 同源；等多角色成为真实需求时再单独立项。
