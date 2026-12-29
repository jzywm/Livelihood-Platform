# Spec Delta

## Purpose

规定消费端「可演示的注册」能力：在登录页提供注册入口，以手机号 + 图形人机验证发起实名注册，经演示实名通道回传完成实名，注册成功后回到登录并可用新账号登录。该能力只用于本地演示环境；生产实名仍以真实第三方回传为准（R-02）。

## ADDED Requirements

### Requirement: 登录页提供注册入口

消费端登录页 SHALL 提供「注册」入口；用户点击后 MUST 能进入注册表单（同页切换或独立视图均可）。新增入口 MUST NOT 移除或破坏既有登录方式。

#### Scenario: 登录页可见注册入口

- **WHEN** 用户打开单文件 H5 的登录页
- **THEN** 页面上可见「注册」入口，点击后显示注册表单

#### Scenario: 既有登录保持不变

- **WHEN** 用户按既有「手机号 + 图形验证码」流程登录
- **THEN** 仍能登录成功并进入首页

### Requirement: 注册表单采集手机号与图形人机验证

注册表单 SHALL 采集手机号与图形人机验证答案。手机号 MUST 按 11 位手机号格式校验；提交注册前 MUST 先调用 `POST /acc/captcha/verify` 换取一次性 captchaToken；注册请求 MUST 为 `POST /acc/register`，请求体 MUST 带 `mobile`、`role: "CONSUMER"` 与 `captchaToken`。角色固定为消费者，本期 MUST NOT 提供其他角色选项。

#### Scenario: 手机号格式非法

- **WHEN** 输入不符合 11 位格式的手机号并提交
- **THEN** 页面提示手机号格式错误，且不发起注册请求

#### Scenario: 提交注册

- **WHEN** 输入合法手机号与正确图形验证码并提交
- **THEN** 页面先换取 captchaToken，再以 `{mobile, role: "CONSUMER", captchaToken}` 调用 `/api/v1/acc/register`，随后进入「实名认证中」状态

### Requirement: 注册等待与结果展示

提交注册后，页面 MUST 展示「实名认证中」并按 bizId 轮询 `GET /acc/realname/status`。状态变为 `REALNAMED` 时，页面 MUST 展示「注册成功」并返回登录视图且预填该手机号；状态为 `SUSPENDED`、接口报错或轮询超时时，页面 MUST 展示失败提示与重试入口，MUST NOT 显示「注册成功」。

#### Scenario: 演示实名自动通过

- **WHEN** 演示实名替身完成回传，状态查询返回 `REALNAMED`
- **THEN** 页面显示「注册成功」并回到登录视图，手机号已预填为新号

#### Scenario: 实名未完成或超时

- **WHEN** 轮询超时仍未变为 `REALNAMED`，或状态返回 `SUSPENDED`
- **THEN** 页面显示失败提示和重试入口，不显示「注册成功」

### Requirement: 新账号可登录且重复注册幂等

注册完成（`REALNAMED`）后，新账号 SHALL 能按既有「手机号 + 图形验证码」流程登录成功并进入首页。同一已实名手机号再次提交注册时，系统 MUST 幂等返回同一账户，MUST NOT 产生重复账户。

#### Scenario: 新账号登录

- **WHEN** 用户用刚注册的手机号完成 取验证码 → verify → login
- **THEN** 登录成功并返回 accessToken，页面进入首页

#### Scenario: 重复注册

- **WHEN** 同一已实名手机号再次提交注册
- **THEN** 返回原账户（accountId 一致、状态 `REALNAMED`），不新增账户

### Requirement: 演示实名通道替身仅本地演示可用

演示用实名通道替身 SHALL 只随本地演示编排或 06 本机演示启动包启用，并 MUST 在文档与启动日志中标明「仅本地演示、非生产」。生产部署 MUST NOT 启用该替身；真实实名 MUST 只经第三方回传（R-02），MUST NOT 采用人工证件核验降级。该替身 MUST NOT 修改 ACC 的注册、实名、回调验签与登录业务逻辑及 openapi 契约。

#### Scenario: 替身接通注册

- **WHEN** 演示编排运行中，用户提交注册
- **THEN** 替身收到 `/realname/authorize`，按 ACC 回调契约签名回传 `/acc/realname/callback`，账户被建立并可查询到 `REALNAMED`

#### Scenario: 未启用替身时行为不变

- **WHEN** 演示编排未启用替身、实名通道不可用
- **THEN** 注册接口仍按既有口径返回 4001「实名通道不可用」，不降级

### Requirement: 交付物与文档同步

单文件 H5 交付物 `成果/06-启动包/h5/index.html` MUST 由改动后的 `apps/miniprogram` 源码重新构建并替换，且 MUST 记录新字节数与 SHA-256。09、10、06 README、成果 README 与根 README 中的注册演示步骤、常驻容器数量与 H5 记录 MUST 同步更新。

#### Scenario: 单文件 H5 含注册能力

- **WHEN** 检查重建后的 `成果/06-启动包/h5/index.html`
- **THEN** 文件包含注册入口与注册调用代码，且文档登记的大小、SHA-256 与文件一致
