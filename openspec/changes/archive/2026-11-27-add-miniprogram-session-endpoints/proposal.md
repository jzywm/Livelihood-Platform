# Proposal

## Why

小程序端要用任何需要登录的页面，就必须先拿到可长期持有的刷新凭据，而当前契约里**一个可用端点都没有**：`services/acc/docs/openapi.yaml` 的 `/acc/auth/login` 与 `/acc/auth/refresh` 都只经 `Set-Cookie` 下发刷新令牌，小程序 `wx.request` 没有浏览器 Cookie 语义（`HttpOnly` 在其运行时无保护意义），因此小程序拿到 access 后 15 分钟即无法续期。

更麻烦的是，`openspec/specs/acc-session/spec.md` 的「小程序端的刷新凭据传递」这条需求**已经存在却从未落地**：`services/acc/src/main/java/com/msz/acc/controller/AuthController.java` 只有 `login` / `refresh` / `logout` 三个映射，契约与 `docs/api/04-接口文档.md` 里也都没有对应 operation——规格要求了，契约、代码、文档三方都没有。而且这条需求的措辞**自相矛盾**：它要求刷新令牌「经请求体传递」，同一句又写「MUST NOT 写入日志或出现在响应体中」；若响应体永不下发刷新令牌，小程序客户端根本无从取得它，单次使用与轮换也就没有起点。

方案本身已有裁决：`docs/adr/11-决策记录.md` **D2「为什么新增端点而不是手动塞 Cookie」**明确选了「新增专用端点、复用 `SessionFlow`」，并自认「这是跨端口径变更，动工前必须在 `docs/联调口径/` 登记一条 `P-xx`」——而该 `P-xx` 至今未登记（同文件 §六「待补充」第一条即是此事）。`apps/miniprogram/docs/01-页面清单与路由.md` §七 也把「refresh token 如何在小程序端承载」标为本套文档**最重要的待确认项**。

所以本变更要做的不是重新论证方案，而是把 D2 从"已裁决"变成"契约、代码、口径三方同时存在且口径一致"。

## What Changes

- `services/acc/docs/openapi.yaml` 新增两个 operation：`POST /acc/auth/miniprogram/login`（小程序登录）与 `POST /acc/auth/miniprogram/refresh`（小程序换发），均 `security: []`；新增 schema `ClientSessionView`（含 `refreshToken` 与 `refreshExpiresIn`），**不复用** `SessionView`——后者的既定描述是「长 token 不在本 schema 内，仅经 `Set-Cookie` 下发」，改它等于对 Web 端做破坏性变更。
- 显式登记**红线例外**：只有这两个小程序端点可在响应体返回刷新令牌；Web 端 `/acc/auth/login`、`/acc/auth/refresh` 仍 MUST NOT 在响应体返回刷新令牌。日志脱敏要求两端一致。
- `services/gateway/src/main/resources/application.yml` 的 `gateway.auth.whitelist` 增加 1 条**路径段前缀** `/api/v1/acc/auth/miniprogram`（覆盖上述两条 operation），不放宽为 `/api/v1/acc/auth/`。
- 修正 `acc-session` 中「小程序端的刷新凭据传递」需求的内在矛盾，并把「登录同时签发两种令牌」「刷新令牌单次使用并轮换」「刷新令牌传输与 CSRF 防护」三条改写为**按端分列**：Web 走 Cookie + 来源校验，小程序走请求体 + 来源校验不适用。
- `docs/api/04-接口文档.md` 与 `docs/联调口径/{pending,env,changelog}.md` 同批回写：补登记 D2 尚未落号的 `P-xx`；登记小程序端的环境变量与 base URL 作用域。
- 重生成 `packages/api-client/src/generated/acc.d.ts` 与 `src/endpoints/acc/` 端点函数，契约漂移门禁覆盖两个新 operation。
- 回写遗留的「待确认」：`apps/miniprogram/docs/01-页面清单与路由.md` §七 第一条、`apps/miniprogram/docs/02-页面接口映射.md` §九 与 §十三 第一条、`docs/adr/11-决策记录.md` §六第一条。
- **非 BREAKING**：Web 端两条既有 operation 的请求/响应语义零改动，`SessionView` 不变，PC 端（`apps/pc`）代码不受影响。

## Capabilities

### New Capabilities

（无。本变更不引入新能力，落地的是 `acc-session` 里一条既有需求。）

### Modified Capabilities

- `acc-session`: 「小程序端的刷新凭据传递」由自相矛盾的表述改写为可实现的二端点口径；「登录同时签发两种令牌」「刷新令牌单次使用并轮换」「刷新令牌传输与 CSRF 防护」三条按 Web / 小程序两端分列，明确刷新令牌在响应体中的唯一合法例外。

## Impact

- 契约：`services/acc/docs/openapi.yaml`（+2 operation、+1 schema、改 1 条描述性红线）。
- 网关：`services/gateway/src/main/resources/application.yml` 白名单 +1 条前缀；配套路由/鉴权用例需断言小程序路径被放行、近似路径不被放行。
- 产物：`packages/api-client/src/generated/acc.d.ts`、`packages/api-client/src/endpoints/acc/index.ts`、`services/acc/docs/openapi.apifox.json`（由仓库生成器重导，禁止手改）。
- 服务端：`services/acc` 的 `AuthController` / `SessionFlow` 需补两条映射（复用既有 `SessionFlow`，不新开会话逻辑）；`services/acc/docs/README.md` 与 `test-plan.md` 的 operation 计数同步。
- 文档，`docs/api/04-接口文档.md`、`docs/联调口径/{pending,env,changelog}.md`、`docs/adr/11-决策记录.md`、`apps/miniprogram/docs/{01,02}`。
- **不涉及** `apps/miniprogram` 的任何代码：本变更只把端点与口径定下来，小程序端的存储、单飞换发与静默刷新由后续小程序变更实现。