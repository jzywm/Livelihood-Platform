# Proposal

## Why

用户 2026-12-29 提出：「有注册的功能么？如果没有，请尽快完善一个可演示的注册功能」。

现状核实：

- **后端链路已有**：`POST /acc/register`（`services/acc/src/main/java/com/msz/acc/controller/RealnameController.java:54`）→ 建实名业务单 → 调第三方实名通道（`acc.channel.realname-base-url`，缺省 `http://localhost:9999`，`RealnameChannelGateway.java`）→ 第三方回调 `POST /acc/realname/callback` 验签后建户 → `/acc/auth/login`。`perf/acc-load-test.jmx` 的 JOURNEY-01/02/06 曾用 WireMock 实名替身跑通。
- **但演示不了**：消费端只有登录页（`apps/miniprogram/src/pages/` 无注册页，`apps/miniprogram/src/pages.json` 15 条无注册路由）；单文件 H5 `成果/06-启动包/h5/index.html` 内「注册」字样 0 次、无 `/acc/register` 调用；PC 端也没有注册入口；`infra/docker-compose.handover.yml` 没给 ACC 配实名通道地址、也没有 9999 的替身服务，直接调注册接口会返回 4001「实名通道不可用」。

用户 2026-12-29 回复「按推荐走」，即三项拍板：

1. 注册角色固定 **消费者（CONSUMER）**；
2. 提交注册后**演示实名替身自动回传通过**；
3. 注册**走图形验证码**（复用登录页的取图与校验）。

## What Changes

- **消费端登录页增加可演示的注册入口**（同页切换「登录 / 注册」，不新增路由页）：手机号 + 图形验证码 → 提交 `POST /api/v1/acc/register`（经网关，`role: "CONSUMER"`、带 captchaToken）→ 显示「实名认证中」并轮询 `GET /acc/realname/status?bizId=` → 状态 `REALNAMED` 时提示「注册成功」并回到登录（手机号带入）；`SUSPENDED` / 接口错误 / 轮询超时给出提示与重试入口。
- **新增本地演示实名通道替身**（零依赖 Node 脚本）：接收 `POST /realname/authorize`，按 ACC 回调契约（`X-Internal-Token` + HMAC-SHA256 签名、timestamp ±300s、nonce 8–64）自动回传 `POST /acc/realname/callback`；同时提供 `GET /realname/result/{bizId}`。只随演示编排 / 06 本机演示启动包启用，文档与启动日志标明「仅本地演示、非生产」；不启用真实第三方，**生产仍只走真实第三方实名（R-02 不降级）**。
- **编排与启动包**：`infra/docker-compose.handover.yml` 新增 `realname-demo` 服务并给 ACC 设 `ACC_CHANNEL_REALNAME_BASE_URL`；`infra/.env.handover.example` 如需新变量补注释（演示占位值）；`scripts/handover/start-demo.mjs` / `stop-demo.mjs`（06 本机启动包）起停 9999 替身。
- **重建单文件 H5**：`apps/miniprogram` 重新构建，替换 `成果/06-启动包/h5/index.html`，记录新字节数与 SHA-256。
- **文档同步**：09 / 10 / 06 README / 成果 README / 构建模板 / 根 README 更新容器数量、H5 记录与「注册演示」步骤。
- **不引入**：PC 端注册、微信真机注册、真实第三方实名对接、注册角色选择、对 `POST /acc/register` / 回调 / 登录业务逻辑与 openapi 契约的修改。

## Capabilities

### New Capabilities

- `consumer-register`: 消费端可演示的注册闭环——登录页注册入口、手机号 + 图形验证码、实名中等待与轮询、注册成功后回登录、新账号可登录、演示实名替身仅本地演示可用、交付物与文档同步。

### Modified Capabilities

- 无：登录闭环、会话、实名回传的既有契约不变。

## Impact

- **前端**：`apps/miniprogram` 登录页与新增注册逻辑、单测；重建 `成果/06-启动包/h5/index.html`。
- **后端 / 编排**：新增演示实名替身脚本与 compose 服务（常驻容器 12 → 13）；ACC 仅新增环境变量配置，不改 Java 业务代码与 openapi。
- **启动包**：`scripts/handover/start-demo.mjs` / `stop-demo.mjs` 与 `成果/06-启动包/` 同步。
- **文档**：`成果/09-源码下载与Docker运行.md`、`成果/10-老师电脑部署指南.md`、`成果/06-启动包/README.md`、`成果/README.md`、`scripts/build-handover-package.mjs`、根 `README.md`。
- **数据**：注册会写入 acc 新账户 / 实名记录（演示数据），不改种子脚本与既有种子账号；A 轮、分块压测数据与旧 perf 库不动。
- **不涉及**：生产部署、真实第三方实名通道、契约变更。
