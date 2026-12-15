# Proposal

## Why

桌面客户端重启后，`refresh_token` 已作为 `Secure + HttpOnly + SameSite=Lax` Cookie 正常落盘并可用（`docs/frontend/桌面客户端说明.md` §5.2 已实测：重启后 `refresh` 200、`/me` 200），但页面仍停在 `/auth/login`——渲染层的会话是内存态单例（`packages/shared/src/auth.ts`），全新进程启动时必然为空，`RequireAuth` 因此直接判为未登录；`packages/api-client/src/request.ts` 的换发只会在「请求先被 401 拒绝」后被动触发，启动期没有任何主动换票入口，且 `refreshSession` 未导出。

后果是两个判据卡死：`add-electron-desktop-packaging` 的任务 3.3「回环地址下会话跨重启可落地」与 5.1 五连冒烟第 4 项「重启后会话保持」均未勾选（该变更 20/22、明确「不归档、等新变更落地后回勾」），`platform-frontend-desktop-shell` 的 Requirement「会话凭据跨进程重启保持」场景「重启后会话仍在」在页面层不成立。凭据层已经成立、只差渲染层这一段引导，属于典型「不做等于白做」的缺口，故现在补齐。

## What Changes

- 新增渲染层「启动会话引导」：客户端启动时、路由守卫做任何判定之前，先发起**一次**静默换票（`POST /acc/auth/refresh`，凭据只经 `HttpOnly` Cookie 传递，不读不写任何浏览器可读存储），成功即恢复会话并按主角色落地；换票期间不渲染登录页、不丢深链。
- 三条路径行为明确：**有票且成功** → 恢复会话 + 回填角色与账户号 + 按角色落地路由；**无票**（未登录过、Cookie 已被清理）→ 不发生任何换票失败噪音，直接按现有规则进登录页；**票失效/被吊销** → 清掉失效凭据（含角色镜像）后进登录页，不重试、不循环。
- 启动换票失败不得阻断可用能力：本地演示身份入口（`loginAsDemo`）与登录页 MUST 仍可进入，与 `platform-frontend-desktop-shell`「本地演示能力仍可进入」的兜底口径一致。
- 换发入口收敛：由 `packages/api-client` 提供一个受控的、可复用的启动换票入口，替换目前「只有 401 才能触发」的唯一路径；同一时刻只发一次（单飞），且 MUST NOT 与服务端「刷新令牌单次使用 + 轮换 + 重用检测」冲突（重用检测会整族吊销，重放代价是用户被强制登出）。
- 引导结果可观测：开发期可见一条结论记录（恢复成功 / 无票 / 票失效 / 换发异常），便于按日志定位而无需加临时打印。
- 非破坏性：PC Web（浏览器直开 5173/预览）行为不变，静默续期只在桌面运行时启用；服务端零改动（`acc-session` 既有 Requirement 已覆盖轮换、单次使用与 Cookie 语义）。

## Capabilities

### New Capabilities
- `platform-frontend-session-bootstrap`: 渲染层的启动会话引导——进程启动时的静默续期时机与顺序、成功/无票/票失效三条路径的判定、落地路由复用角色单一映射、失败不阻断登录与本地演示、单飞与不重试约束、凭据不进页面可读存储。

### Modified Capabilities
（无。`platform-frontend-routing` 的角色落地映射、`acc-session` 的换发与轮换契约本次均不改写，启动引导按既有契约消费它们。）

## Impact

- 渲染层：`apps/pc/src/App.tsx`（启动引导挂载点）、`apps/pc/src/routes/SessionBridge.tsx`（现有 provider / 失效处理的注册时机）、`apps/pc/src/stores/sessionStore.ts`（启动恢复的会话回填入口）、`apps/pc/src/guards/RequireAuth.tsx`（引导未决期间不得被判为未登录）、新增启动引导模块及其单测。
- 传输层：`packages/api-client/src/request.ts`（导出受控换票入口，保持「换发失败不重试」口径）、对应单测。
- 契约消费：`POST /acc/auth/refresh`（返回 `SessionView`：`accessToken` / `expiresIn` / `accountId` / `role`），角色落地复用 `loginLandingRoute`；服务端与 `services/acc/docs/openapi.yaml` 不变。
- 文档与收口：`docs/frontend/桌面客户端说明.md` §5.2 由「本期未接通」改为落地结论；`openspec/changes/add-electron-desktop-packaging/tasks.md` 的 3.3 与 5.1（含五连冒烟第 4 项）在本变更验证通过后回勾，该变更方可归档。
- 兼容性：不涉及安装包、承载端口、CSP 与接口基址；不改变未登录用户第一次使用的路径与耗时上限（引导只在持有 Cookie 时才有一次网络往返）。
