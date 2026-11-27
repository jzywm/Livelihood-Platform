# Design

## Context

动机见 `proposal.md` —— Why。这里只列实现该变更所必需的事实与约束：

- `services/acc/docs/openapi.yaml` 现状：`/acc/auth/login`（`acc/openapi.yaml:208`）与 `/acc/auth/refresh`（`:267`）都把刷新令牌放在 `Set-Cookie` 里，响应体 schema `SessionView`（`:1078`）自带一句「长 token（refresh）不在本 schema 内，仅经 `Set-Cookie` 下发」。
- `SessionView` 必填字段：`accessToken` / `tokenType` / `expiresIn` / `accountId` / `role`；可选 `mfa`。access 固定 900 秒，refresh 7 天（`Max-Age=604800`）。
- 轮换语义已由归档变更 `2026-11-22-add-refresh-token-rotation` 落地在 `SessionFlow` 内：单次使用、轮换、重放整族吊销、并发换发 5 秒宽限窗口。`services/acc/src/main/java/com/msz/acc/controller/AuthController.java` 只有 `login` / `refresh` / `logout` 三个映射，**没有任何小程序端点**。
- 网关约束：`gateway.auth.whitelist`（`application.yml:211-216`）按「改写前原始路径 + 路径段边界」匹配，当前 4 条；`access-token-max-ttl` 硬校验 `≤15m`（`:223`），所以「把 access 调长」不是可选项。网关**不解析 Cookie**，只认 `Authorization: Bearer`。
- CSRF 防护现状：refresh 端点校验 `Origin`/`Referer` 对 `acc.session.allowed-origins`；不带来源头时放行（非浏览器客户端）。
- 规格现状：`openspec/specs/acc-session/spec.md` 的「小程序端的刷新凭据传递」要求经请求体传 refresh，同一句又写「MUST NOT … 出现在响应体中」——两端无法同时成立。

## Goals / Non-Goals

**Goals**

- 让小程序在只持有 access 的情况下能续期 7 天，且续期路径与 Web 端共享同一套会话族、轮换与重用检测。
- 让「刷新令牌出现在响应体」这件事有一处**具名例外**，而不是散落在实现里。
- 让 PC 端契约与代码零回归。

**Non-Goals**

- 不做小程序端的存储、单飞换发与静默重登（属后续小程序变更）。
- 不做设备指纹绑定、不做刷新令牌加密存储。
- 不改 `logout`，不改 `SessionView`，不改 Web 端两条 operation。
- 不做 `wx.login` → `openid` 绑定（见 Open Questions）。

## Decisions

### D1 新增两个独立 path，而非在同一路径上按客户端分支

选定：`POST /acc/auth/miniprogram/login`、`POST /acc/auth/miniprogram/refresh`。

| 方案 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| 新 path + 新 schema | PC 契约零改动；可对小程序单独限流/审计；白名单可按前缀精确放行；将来加设备绑定只影响这两个端点 | 多 2 个 operation、多 1 个 schema | **选定** |
| 同路径双承载（有 Cookie 用 Cookie，无则读 body） | operation 数不变 | 改既有 refresh 语义，牵动 253 个 ACC 用例与「Web 端 refresh 不出响应体」这条既有红线；Cookie 与 body 同时出现时优先级要额外定 | 否决 |
| 同路径 + `X-Client` 头分流 | 表面改动最小 | 隐式分支，排障与熔断都不可观测 | 否决 |

命名取 `/miniprogram/` 而非 `/mp/`：与 `manifest.json` 的 `mp-weixin` 相比虽更长，但路径是给人读的，`miniprogram` 无歧义。`:208` 的 `/acc/auth/login` 相邻，读起来是「auth 域下的小程序子域」，与 `/acc/wallet/{flows,summary}` 的层级写法一致。

### D2 新 schema `ClientSessionView`，不复用 `SessionView`

`SessionView` 的描述本身就是一条契约承诺（refresh 不出现在该 schema 内）。给它加 `refreshToken` 等于对 Web 端做破坏性变更，且会让「Web 端是否可能误返回 refresh」变成一个无法靠类型区分的问题。

`ClientSessionView` = `SessionView` 全部字段 + `refreshToken`（string，必填）+ `refreshExpiresIn`（integer，必填，固定 604800）。保留 `accessToken` / `expiresIn`（900）以便小程序直接复用 PC 的会话处理逻辑形状。

### D3 红线例外只开在响应体这一处，且日志脱敏两端一致

例外内容：**仅** `POST /acc/auth/miniprogram/{login,refresh}` 的成功响应体可含刷新令牌；Web 两条 operation 仍 MUST NOT。写入位置：

- 两个新 operation 的 `description`；
- `ClientSessionView` 的 `description`（说明这是唯一例外，且禁入日志）；
- `acc-session` 的「小程序端的刷新凭据传递」需求（已在本变更的 delta 内）。

日志侧不新增机制：沿用 `services/acc` 既有的脱敏口径，把 `refreshToken` 加入脱敏键集合即可；验收靠一条「日志不含令牌原文」的用例（见 `tasks.md`）。

### D4 网关白名单加 1 条路径段前缀，不加两条精确项

`:206-207` 的注释说明匹配是「改写前原始路径 + 路径段边界」，所以 `/api/v1/acc/auth/loginAny` 这类近似路径不会被放行。基于同一机制，`/api/v1/acc/auth/miniprogram` 作为前缀可一次覆盖 `login` 与 `refresh` 两条子路径，且不会放行 `/api/v1/acc/auth/miniprogramX`。

否决「加两条精确项」：将来给小程序端点加第三个（例如设备绑定）时又要动一次白名单，而它同属「无短 token 时的必经入口」，安全性质相同（`:204` 的既定理由）。

**裁决注（2026-11-26，apply 阶段）**：`tasks.md` 2.2 原定的负向断言「`/api/v1/acc/auth/login/miniprogram` 仍被拦」与实际不符——该路径命中既有白名单项 `/api/v1/acc/auth/login` 的段边界前缀，按既有语义本就被放行（实测 200，非 401），与本次新增前缀无关；要拦它必须把 `login` 收紧为精确匹配，会改变既有登录族行为，超出本变更范围，且 spec 中无对应 Scenario。据此把 2.2 的负向断言改为两条：`/api/v1/acc/auth/miniprogramX` 被拦（段边界成立），以及新前缀未被放宽成 `/api/v1/acc/auth/` 式宽放行（`/api/v1/acc/auth/other`、`/api/v1/acc/login` 仍被拦）。spec 与实现方向不变。

### D5 `logout` 不新增小程序变体

小程序持有有效 access 时，`POST /acc/auth/logout` 走 `Authorization: Bearer` 即可吊销整族，无需 refresh。access 已过期时，客户端先调小程序 refresh 拿新 access、再登出——这不引入新契约，且避免「登出既接受 Cookie 又接受 body」的第三种承载形态。

代价：access 过期 + refresh 也失效时，小程序只能本地清凭据（服务端族本来也已失效，语义等价）。

### D6 不做设备绑定，但把它写成反悔条件

小程序本地存储（`uni.setStorageSync`）是应用沙箱内明文，越狱设备可读。演示级接受，理由与 D2 一致：真正的加固是设备指纹 + 首次绑定校验，属另一个变更。

**反悔条件**：若后续要求「刷新令牌泄露不可跨设备复用」，则在两个小程序端点加 `deviceId`，登录时绑定、换发时校验，网页端不受影响——这正是选独立 path（D1）换来的可回滚性。

### D7 修正 base spec 的矛盾表述而非绕开它

`openspec/specs/acc-session/spec.md` 那句话无法实现。本变更的 delta 把它重写为：「请求体传递（换发时）+ 响应体下发（登录与换发成功时）+ 除这两端点外不得出现在任何响应体」。这不是放宽安全口径，而是把一条写错的规格改成能落地的表述；Web 端的「不出现在响应体」约束原样保留。

## Risks / Trade-offs

- [刷新令牌落小程序本地存储，越狱设备可读] → 演示级接受；反悔条件与加固路径见 D6，不影响 PC 与契约形状。
- [小程序多页面同时 401 会并发换发，可能被重用检测判为泄露而吊销整族] → 服务端已有 5 秒宽限窗口（`acc-session` 的「并发重试不受影响」需求）；客户端侧仍 MUST 做单飞换发（socket 化的一次性 Promise），不得各页自己调 refresh。该约束写入 `tasks.md`，由后续小程序变更实现。
- [新端点在白名单内，会获得与原登录/refresh 同等的「无 token 可达」面] → 这是登录类端点的固有性质；不复用更宽的 `/api/v1/acc/auth/` 前缀，且网关 `POST` 落 WRITE 限流档（429 + `2004`），无额外放宽。
- [本变更只定契约，端点未实现前小程序仍登录不了] → 交付顺序上把实现任务排在契约任务之后、同属本变更；契约先行只为让小程序 mock 与实现共享同一形状。
- [ACC operation 计数变化会牵动 `README.md` / `test-plan.md` / `04-接口文档.md` 三处声明] → 列入 `tasks.md` 的收尾组，靠 `check-doc-consistency.mjs` 与 `check-doc-contract-status.mjs` 兜底。

## Migration Plan

无需数据迁移。Web 端不受影响。

回滚顺序（从外到内）：① 从 `gateway.auth.whitelist` 删 `/api/v1/acc/auth/miniprogram`（两条端点立刻不可达）；② 从 `acc/openapi.yaml` 删两个 operation 与 `ClientSessionView`；③ 重生成 `acc.d.ts` 与 apifox 产物。三步任一完成都不会留下「文档说有、实际没有」的状态。

## Open Questions

- 小程序是否需要 `wx.login` 换 `openid` 并与现有账户绑定（`apps/miniprogram/docs/01` §七 第二条）。这是账户侧的独立议题，不影响本变更的端点形状与规格；可留到小程序登录页实现时再定。