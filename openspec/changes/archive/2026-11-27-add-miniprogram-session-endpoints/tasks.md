# Tasks

## 1. 契约：小程序会话端点

- [x] 1.1 在 `services/acc/docs/openapi.yaml` 新增 `POST /acc/auth/miniprogram/login` 与 `POST /acc/auth/miniprogram/refresh` 两个 operation：均 `tags: [session]`、`security: []`；login 复用 `LoginRequest` 请求体，refresh 请求体为新 schema `RefreshBody`（`refreshToken: string`，必填）；两者的 `200` 响应均为 `Envelope<ClientSessionView>`，`401`（统一 `2001`）、`429`（`2004`）、`503`（`5003`）响应与既有两条会话端点同口径。验证：`(Select-String -Path services\acc\docs\openapi.yaml -Pattern '/acc/auth/miniprogram/login','/acc/auth/miniprogram/refresh').Count` = 2；`node scripts/check-contract-drift.mjs` 输出含 `acc OK`。
- [x] 1.2 新增 schema `ClientSessionView`：`allOf` 引用 `SessionView` 并追加必填 `refreshToken`（string）与 `refreshExpiresIn`（integer，`example: 604800`）；`description` 必须写明「刷新令牌仅在本 schema 所属的两个小程序端点出现，是 `SessionView` 之外唯一例外，且 MUST NOT 写入任何日志」。同批给 `SessionView.description` 补一句「小程序端见 `ClientSessionView`」，不删原句。验证：`Select-String -Path services\acc\docs\openapi.yaml -Pattern 'ClientSessionView'` 命中 ≥3（schema 定义 + 两处响应引用）；该 schema 的 `required` 行含 `refreshToken` 与 `refreshExpiresIn`。
- [x] 1.3 用仓库生成器重导 apifox 产物并重生成前端类型：`node .dsh/regen-apifox.cjs acc --write`、`node packages/api-client/scripts/gen-types.mjs`（或仓库既有等价命令）。验证：`node .dsh/regen-apifox.cjs acc` 输出 `MATCH`；`Select-String -Path packages\api-client\src\generated\acc.d.ts -Pattern 'miniprogram'` 命中 ≥2。

## 2. 网关：放行小程序会话路径

- [x] 2.1 在 `services/gateway/src/main/resources/application.yml` 的 `gateway.auth.whitelist` 增加一条路径段前缀 `/api/v1/acc/auth/miniprogram`，并在该块注释里补一行说明「小程序登录/换发同为无短 token 的必经入口，按前缀一次覆盖两条子路径」。验证：`(Select-String -Path services\gateway\src\main\resources\application.yml -Pattern '/api/v1/acc/auth/miniprogram').Count` = 1；`Select-String -Pattern 'whitelist:' -Context 0,8` 的输出中该条位于 `whitelist` 段内。
- [x] 2.2 补网关用例：小程序两条路径无 token 可达（不被 401 拦），且 `/api/v1/acc/auth/miniprogramX` 仍被拦（401 + `2001`，路径段边界成立的负向断言）；并断言新前缀未被放宽成 `/api/v1/acc/auth/` 式宽放行（`/api/v1/acc/auth/other`、`/api/v1/acc/login` 等非会话路径仍被拦）。注：`/api/v1/acc/auth/login/miniprogram` 命中既有 `/api/v1/acc/auth/login` 白名单前缀而被放行，属段边界前缀的既定语义，不作为负向断言（见 `design.md` D4 裁决注）。验证：`mvn -o -f services/gateway/pom.xml test -Dtest=JwtAuthFilter*` 通过（失败时贴 `Tests run` 行）。

## 3. 服务端：复用 SessionFlow 落地两条映射

- [x] 3.1 在 `services/acc/src/main/java/com/msz/acc/controller/AuthController.java` 增加 `@PostMapping("/acc/auth/miniprogram/login")` 与 `@PostMapping("/acc/auth/miniprogram/refresh")`，两条均调用既有 `SessionFlow` 的登录/换发用例（不新开会话逻辑、不改 `SessionFlow` 的轮换与重用检测实现），返回 `Envelope<ClientSessionView>`；响应 MUST NOT 写 `Set-Cookie`。验证：`mvn -o -f services/acc/pom.xml test -Dtest=AuthControllerMiniprogramTest` 通过，且用例中断言 `Set-Cookie` 头不存在（失败时贴 `Tests run` 行）。
- [x] 3.2 把 `refreshToken` 加入 `services/acc` 既有日志脱敏键集合，使两条新端点的访问日志与异常日志都不出现令牌原文或其片段。验证：`mvn -o -f services/acc/pom.xml test -Dtest=SessionLogRedactionTest` 通过，该用例写入一条含令牌的日志并断言输出中无令牌原文（失败时贴 `Tests run` 行）。
- [x] 3.3 补「单次使用与轮换在小程序端点同样生效」用例：同一 `refreshToken` 连续调用两次换发，第二次在 5 秒宽限窗口**之外**返回 `401 + 2001` 并触发整族吊销；窗口**之内**返回可用令牌且不吊销。验证：`mvn -o -f services/acc/pom.xml test -Dtest=MiniprogramRefreshRotationTest` 通过（失败时贴 `Tests run` 行）。
- [x] 3.4 补「小程序端点不放宽有效期」用例：断言返回的 `expiresIn` = 900、`refreshExpiresIn` = 604800。验证：同上测试类的有效期断言全部通过；`Select-String -Path services\acc\docs\README.md -Pattern 'miniprogram'` 命中 ≥1（README 的接口计数与新增 operation 同步）。

## 4. 口径登记与遗留项回写

- [x] 4.1 在 `docs/联调口径/pending.md` 登记 `P-xx`（取下一个未占用编号）：标题写「小程序会话凭据承载（D2 落号）」，内容写明本条闭合 `docs/adr/11-决策记录.md` §六 第一条遗留，默认取值即本变更的两个端点路径与 `ClientSessionView` 形状，状态标「已定（本变更 `add-miniprogram-session-endpoints`）」。验证：`Select-String -Path docs\联调口径\pending.md -Pattern 'add-miniprogram-session-endpoints'` 命中 ≥1，且 `node scripts/check-doc-consistency.mjs` 退出码 0。
- [x] 4.2 在 `docs/联调口径/env.md` 登记小程序端环境变量（`VITE_API_BASE_URL` 作用域由 `apps/pc` 扩为 `apps/pc` + `apps/miniprogram`，或新增 `E-xx` 并入 `changelog.md` 追加一条），并在 `docs/联调口径/changelog.md` 按「日期 / 编号 / 变更 / 影响面 / 确认人」追加本变更登记。验证：`node scripts/check-doc-consistency.mjs` 退出码 0（该项校验联调口径里被引用的 `E-`/`P-`/`C-` 编号都存在）。
- [x] 4.3 回写 `docs/adr/11-决策记录.md` §六：把第一条「待补充：D2 的 `P-xx` 编号」改为已登记并指向 4.1 的编号；在 §五「变更日志」追加一行本变更。验证：`Select-String -Path docs\adr\11-决策记录.md -Pattern '待补充：D2 的'` = 0。
- [x] 4.4 回写 `docs/api/04-接口文档.md`：在 ACC 章节补两条 operation 行（标注「本期新增（契约已定）」），并同步接口总数声明；同时把 `apps/miniprogram/docs/` 下所有出现「待确认：refresh token 如何在小程序端承载」的位置改为「已定：走 `/acc/auth/miniprogram/{login,refresh}`，见 `P-32`」（实际位置：`02-页面接口映射.md` §十三 第 1 条与 §二 第 21 行的失效指向、`01-页面清单与路由.md` §七 第 2 条；该条目原先写的「§七 第一条 / §九」经核对不准确）。验证：`node scripts/check-doc-contract-status.mjs` 输出 `FAIL 0`；`Select-String -Path apps\miniprogram\docs\01-页面清单与路由.md -Pattern '最重要的待确认项'` = 0。

## 5. 规格与集成校验

- [x] 5.1 确认 delta 已消除 base spec 的内在矛盾：`openspec/specs/acc-session/spec.md` 的「小程序端的刷新凭据传递」仍写着「MUST NOT … 出现在响应体中」，本变更 delta 已将其改写为「登录与换发成功时 MUST 经响应体下发，除这两端点外不得出现在任何响应体」；本任务只做一致性核对，不改 base spec（归档时才合并）。验证：`openspec validate add-miniprogram-session-endpoints --strict` 退出码 0。
- [x] 5.2 端到端人工验证（需 ACC + GATEWAY 起在本机 8080 / 8081）：用有效手机号与人机验证票据 `POST /api/v1/acc/auth/miniprogram/login` 拿到 `accessToken` + `refreshToken`，再用 `refreshToken` `POST /api/v1/acc/auth/miniprogram/refresh` 拿到新对，并确认旧 `refreshToken` 立即不可用。验证：逐条执行并贴出两次响应体的关键字段（令牌内容打码）；确认第一次响应头无 `Set-Cookie`。
  - 执行记录（2026-11-27）：用 `services/acc/deploy/drill` 真机联调桩（ACC 8080 + 网关 18081 + 真实 MariaDB + Redis 8.0.5 @6390）跑 `miniprogram-drill.ps1`，**16 项断言全 PASS**；取证目录 `.tmp/fanout/add-miniprogram-session-endpoints/drill-evidence-final/`（summary + 每步请求/响应/头，令牌已打码）。
  - 该演练暴露并修复了一个单测盲区：`AccConfiguration.NO_AUTH_PATHS` 缺小程序前缀，导致两条端点被服务内路径匹配器拦成 401（仅真机可见，MockMvc 不过该白名单）。
- [x] 5.3 门禁全跑：`node scripts/check-contract-drift.mjs`、`node scripts/check-doc-consistency.mjs`、`node scripts/check-doc-contract-status.mjs`、`node scripts/check-handwritten-api-types.mjs` 四条命令逐条执行并贴输出；`mvn -o -f services/acc/pom.xml verify` 与 `mvn -o -f services/gateway/pom.xml verify` 通过（失败时贴 `Tests run` 行）。
  - 2026-11-27 首轮实测：`check-doc-consistency` → 0（PASS 19 / FAIL 0）；`check-doc-contract-status` → 0（PASS 10 / FAIL 0）；`check-contract-drift` → 1，但 `acc OK 21 个 operation`，唯一 FAIL 为 **delivery 既有漂移**（`services/delivery` 在本变更中零改动）；`check-handwritten-api-types` → 1，两处命中均在 `apps/pc`（本变更零触碰）；`mvn -f services/acc/pom.xml verify` → **533 tests / 0 failure / BUILD SUCCESS**；`mvn -f services/gateway/pom.xml verify` → **178 tests / 1 failure**：`GatewayOpsControllerTest.configuredRoutesExposeReadyFlag`（`"prod"=true (expected: false)`）。
  - 三处红逐一核对后确认**均不由本变更引入**（delivery 两份文档自 bootstrap 提交 `be95375` 后零改动；`registry.gate.test.ts` 的 `Binding` 与 acc 生成声明 `Binding` 在 HEAD 已同时存在；`OverviewSection.tsx` 为工作区未跟踪新文件；`prod ready` 的 flip 正是 `implement-prod-service` 任务 12.4 的改动，其未同步该断言）。经用户裁决「全部修到绿」后同批修复：
    1. `node .dsh/regen-apifox.cjs delivery --write` 重导 delivery 派生物 → `delivery: MATCH`；
    2. `apps/pc/src/routes/registry.gate.test.ts` 本地辅助类型 `Binding` → `IdentifierBinding`（与 ACC 钱包绑定 schema 重名的误报，语义无关）；`apps/pc/src/features/profile/sections/OverviewSection.tsx` 草稿字段 `interests` → `interestsText`（界面文本形态，与 `ProfileUpdateRequest.interests: string[]` 明确区分，均在注释中写明理由）；
    3. `GatewayOpsControllerTest` 的 `prod` 断言改 `true` 并把 javadoc 口径同步为「delivery/trade 未就绪」。
  - 2026-11-27 复跑（全绿）：`check-contract-drift` → **0**（PASS 8 / FAIL 0 / SKIP 1，`acc OK 21 个 operation`）；`check-doc-consistency` → **0**（PASS 19 / FAIL 0）；`check-doc-contract-status` → **0**（PASS 10 / FAIL 0）；`check-handwritten-api-types` → **0**（结果：0 命中）；`mvn -f services/acc/pom.xml verify` → **533 tests / 0 failure / 0 error**、BUILD SUCCESS；`mvn -f services/gateway/pom.xml verify` → **178 tests / 0 failure / 0 error**、BUILD SUCCESS。
  - 修复影响面复核：`pnpm run typecheck` 退出 0；`vitest run registry.gate.test.ts OverviewSection.test.tsx` → **17 tests 全通过**（含「修改主动完善」提交 `PUT /profile/me` 的用例）。

## Workflow follow-up

- 评审通过后归档本变更，并把 delta 合并进 `openspec/specs/acc-session/spec.md`。
- 归档后确认该 spec 的「小程序端的刷新凭据传递」不再含「MUST NOT 出现在响应体中」的旧表述。