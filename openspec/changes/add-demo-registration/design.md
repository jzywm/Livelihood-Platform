# Design

## Context

见 `proposal.md` 的 Why。关键现状（附出处）：

- ACC 注册只调一个外部 HTTP 通道：`RegisterFlow.register` → `RealnameChannelPort.requestAuthorization`（`RealnameChannelGateway`：`POST {baseUrl}/realname/authorize`，baseUrl 来自 `acc.channel.realname-base-url`，缺省 `http://localhost:9999`）；通道失败 → 4001，超时 → 5002，不降级。
- 回调 `POST /acc/realname/callback` 要求 `X-Internal-Token` 头 + 报文 `sign`；规范化签名串 `bizId|openId|name|idNo|pass|timestamp|nonce`，HMAC-SHA256 小写 hex，secret=`acc.callback-secret`；timestamp ±300s；nonce 8–64 字符（可执行说明见 `perf/sign-callback.mjs`）。
- 登录页（`apps/miniprogram/src/pages/login/`）已有手机号 + 图形验证码两步流程（`/acc/captcha` → `/acc/captcha/verify` 换 ticket → `/acc/auth/login`），并有 demo 会话入口（仅演示开关时）。
- 小程序路由注册表 `apps/miniprogram/src/router/routes.ts` 的 `PAGE_ROUTES` 锁 14 条、`pages.json` 15 条，且有一批计数断言与页面清单文档；网关白名单已含 `/api/v1/acc/register` 与 `/api/v1/acc/realname/status`。

## Goals / Non-Goals

**Goals**

- 在消费者 H5（单文件与 `apps/miniprogram` 源码）上能演示：打开登录页 → 注册 → 自动实名 → 提示成功 → 回登录 → 用新手机号登录进首页。
- 演示实名替身只在本地演示编排 / 06 启动包使用，不碰 ACC 业务逻辑与契约。
- 旧账号登录、旧数据、既有测试与校验不回归。

**Non-Goals**

- PC 端注册、微信真机注册、角色选择（只有消费者）、真实第三方实名对接。
- 自动登录（注册成功后走既有登录链路）。
- 生产环境变更（生产仍 MUST 只经真实第三方实名，R-02）。

## Decisions

- **D1 注册入口放在登录页内（同页切换「登录 / 注册」）**：不改 14 页页面清单、`pages.json`、路由注册表与一批计数断言，且直接复用登录页的图形验证码取图/校验逻辑。不选新增 `pages/register` 路由页：会牵动路由注册表、`pages.json`、可达性/计数测试和页面清单文档，代价大且非演示必需。
- **D2 复用既有接口与契约**：`/acc/captcha`、`/acc/captcha/verify`、`/acc/register`、`/acc/realname/status`、`/acc/auth/login`；不改后端 Java 业务代码、不改 `openapi.yaml`、不新增业务接口。
- **D3 演示实名替身用独立 Node 脚本（零依赖）**：实现 `POST /realname/authorize`（返回 200 后异步按回调契约签名回传 ACC）与 `GET /realname/result/{bizId}`；通过环境变量注入 `ACC_BASE_URL`、`ACC_INTERNAL_TOKEN`、`ACC_CALLBACK_SECRET`。不选在 ACC 内加 demo controller：会把演示后门带进业务服务、改动业务代码与鉴权面。
- **D4 替身的启用范围**：只在 `infra/docker-compose.handover.yml` 与 `成果/06-启动包` 本机演示启动时运行；ACC 仅新增 `ACC_CHANNEL_REALNAME_BASE_URL` 环境变量（Docker 指向替身服务名；本机演示缺省 `http://localhost:9999`）；未配置时 ACC 原行为不变（通道不可用仍 4001）。文档与启动日志必须写「仅本地演示、非生产」。
- **D5 注册成功后回登录、不自动登录**：REALNAMED 后提示注册成功并切回登录视图、手机号预填；用户按既有登录流程（取验证码 → verify → login）登录。不新增会话口径。
- **D6 轮询**：提交后显示「实名认证中」，按 bizId 轮询 `/acc/realname/status`（约 1 秒一次、上限约 20 秒）；`REALNAMED` → 成功；`SUSPENDED`、接口错误或超时 → 失败提示 + 重试。节奏可按实现微调，但必须满足验收。
- **D7 单文件 H5 重建**：`pnpm --filter @minsheng/miniprogram build:h5` → 复制 `apps/miniprogram/dist/build/h5/index.html` → `成果/06-启动包/h5/index.html`；同步更新 06 README、成果 README、09、10 中记录的 H5 字节数 / SHA-256（旧记录已过时，以新产物实测为准）与常驻容器数（12 → 13，healthcheck 数同步）。
- **D8 验证**：前端新增注册逻辑/页面单测；根 `pnpm lint && pnpm typecheck && pnpm test`；在演示栈子集（mysql、redis、acc、gateway、realname-demo、h5）上做 API 级「注册 → 自动回调 → status=REALNAMED → 登录」链路与 H5 产物检查；`check-doc-consistency`、`openspec validate --all --strict` 通过；浏览器页面点击若不能自动化，用单测 + 接口等价验证并如实标注。
- **D9 数据**：注册会写入 acc 新账户/实名记录（演示数据），不改种子脚本与种子账号；A 轮/分块压测数据、旧 perf 库不动。

## 验收标准（逐条可判定）

- **AC-R1 注册入口**：单文件 H5 与源码登录页可见「注册」入口，点击后显示注册表单；既有登录入口/流程不受影响。
- **AC-R2 表单与验证码**：手机号按 11 位格式校验（非法提示、不发请求）；图形验证码取图/换图/校验可用，verify 成功后才提交注册。
- **AC-R3 注册链路**：全新手机号走通 取验证码 → verify → `POST /api/v1/acc/register`（`role:"CONSUMER"`）→ 演示替身自动回传 → `GET /api/v1/acc/realname/status` 返回 `REALNAMED` 且带 `accountId`；同一手机号再次注册幂等返回同一账户。
- **AC-R4 新账号登录**：新手机号按既有登录流程（captcha → verify → login）登录成功并返回 accessToken；页面登录后回到首页（可用单测/等价验证）。
- **AC-R5 状态展示**：提交后显示「实名认证中」；成功显示「注册成功」并回登录、手机号预填；`SUSPENDED`/错误/超时不显示成功，给出提示与重试。
- **AC-R6 替身边界**：替身只在演示编排/06 启动包启用，文档与日志标明仅演示；未启用时注册仍按既有口径返回 4001；ACC 注册/回调/登录业务代码与 openapi 未改。
- **AC-R7 交付物**：单文件 H5 由新源码重建并替换 `成果/06-启动包/h5/index.html`，记录新字节数/SHA-256；09、10、06 README、成果 README、根 README 已同步（容器数量、注册演示步骤、H5 记录）。
- **AC-R8 回归与校验**：既有种子账号登录不受影响；`pnpm lint`、`pnpm typecheck`、`pnpm test` 通过或如实记录既有偶发失败；`check-doc-consistency` PASS、`openspec validate --all --strict` 通过；旧压测数据与旧 perf 库未动。
- **AC-R9 如实标注**：微信真机、Linux/macOS 等未测项照实写明，不写「已验收/全绿」类结论词。

## Risks

- 演示替身不是真实第三方实名：只能用于本地演示，不能据此宣称「实名对接完成」。
- H5 单文件重建受 pnpm 依赖/构建环境差异影响，需以新产物实测字节/SHA 为准并核对页面内容。
- 轮询时序依赖替身回调速度；替身失败时页面必须能重试，不能停在「实名中」。
- 新增常驻容器会让全栈内存再多一点（16 GiB 机器原本已紧张），演示时建议起子集（mysql、redis、acc、gateway、realname-demo、h5）。

## Migration Plan

无（只新增演示用替身服务、登录页注册视图与重建 H5；无数据迁移）。

## Open Questions

- 无（三项范围已由用户 2026-12-29「按推荐走」确认）。
