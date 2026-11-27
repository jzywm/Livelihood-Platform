# Spec Delta

## MODIFIED Requirements

### Requirement: 登录同时签发两种令牌

系统 SHALL 提供免密登录端点，以手机号配合人机验证票据完成认证，成功后同时签发**短效访问令牌**与**长效刷新令牌**。访问令牌 MUST 通过响应体返回。刷新令牌的下发分两端：**Web 端** MUST 仅经 `Set-Cookie` 下发，且 MUST NOT 出现在响应体；**小程序端**因无浏览器 Cookie 语义，SHALL 走独立的登录端点 `POST /acc/auth/miniprogram/login`，刷新令牌与刷新令牌有效期 MUST 经响应体返回（见「小程序端的刷新凭据传递」）。两端刷新令牌 MUST NOT 写入任何日志。登录失败（账户不存在、账户已注销或已冻结、人机验证票据无效或已被消费）MUST 返回 `2001`（未认证／令牌无效），且 MUST NOT 泄露除此之外的内部细节。访问令牌的有效期 MUST NOT 超过 15 分钟。

#### Scenario: 登录成功返回令牌对

- **WHEN** 客户端以有效手机号与有效人机验证票据调用登录端点
- **THEN** 响应体携带访问令牌（有效期至多 15 分钟）与账户身份信息，而刷新令牌经 `Set-Cookie` 下发、绝不出现在响应体中

#### Scenario: 小程序登录经响应体取得刷新令牌

- **WHEN** 小程序以有效手机号与有效人机验证票据调用 `POST /acc/auth/miniprogram/login`
- **THEN** 响应体同时携带访问令牌、刷新令牌与刷新令牌有效期，且响应 MUST NOT 下发刷新令牌 Cookie

#### Scenario: 登录要素无效被拒绝

- **WHEN** 人机验证票据无效、已被消费，或该手机号不存在对应账户
- **THEN** 系统返回 401 与 `2001`，不签发任何令牌

#### Scenario: 已注销或已冻结账户无法登录

- **WHEN** 该手机号对应的账户已注销（`closed_at` 已置位）或处于冻结／暂停状态
- **THEN** 登录被拒绝，返回 401 与 `2001`

### Requirement: 刷新令牌单次使用并轮换

每次换发 SHALL 消费所出示的刷新令牌，并签发**新的访问令牌与新的刷新令牌**（轮换）。已被消费的刷新令牌 MUST 立即失效，且 MUST NOT 再次用于换发。新的刷新令牌下发分两端：**Web 端** MUST 经 `Set-Cookie` 下发并覆盖原值；**小程序端** MUST 经响应体返回，客户端 MUST 以新值覆盖其本地存储的旧值。

#### Scenario: 换发完成令牌轮换

- **WHEN** 客户端以有效且未使用的刷新令牌发起换发
- **THEN** 客户端获得新的访问令牌与经 `Set-Cookie` 下发的新刷新令牌，原刷新令牌不再可用

#### Scenario: 小程序换发返回新刷新令牌

- **WHEN** 小程序以有效且未使用的刷新令牌调用 `POST /acc/auth/miniprogram/refresh`
- **THEN** 响应体返回新的访问令牌与新的刷新令牌，原刷新令牌立即失效，且客户端 MUST 以新刷新令牌覆盖本地旧值

#### Scenario: 已过期或未知刷新令牌被拒绝

- **WHEN** 所出示的刷新令牌已过期、签名无效，或系统无法识别
- **THEN** 系统返回 401 与 `2001`，不签发任何令牌

### Requirement: 刷新令牌传输与 CSRF 防护

**Web 端**的刷新令牌 MUST 存放于 `HttpOnly`、`Secure`、`SameSite` 的 Cookie 中，且其 `Path` MUST 限定于会话端点，使页面脚本 MUST NOT 能够读取；换发端点 MUST 校验请求来源（`Origin`／`Referer`）以防御 CSRF。**小程序端**不存在浏览器 Cookie 语义，其刷新令牌 MUST 只经请求体传递、MUST NOT 写入 Cookie，来源头校验对其不适用——其 CSRF 风险由「刷新令牌不落任何由浏览器自动携带的存储」与「访问令牌不落 Cookie」两条共同消除。两端的一次换发 MUST NOT 产生轮换与签发之外的副作用。两端的访问令牌 MUST NOT 经 Cookie 传输，使业务端点不落入 CSRF 影响范围。

#### Scenario: 跨站来源被拒绝

- **WHEN** Web 端换发请求携带的 `Origin`／`Referer` 不在平台允许的来源之内
- **THEN** 请求被拒绝，不发生任何令牌轮换

#### Scenario: 会话 Cookie 无法被脚本读取

- **WHEN** 检查登录或换发响应的 `Set-Cookie` 属性
- **THEN** 刷新令牌 Cookie 携带 `HttpOnly`、`Secure` 与 `SameSite`，且 `Path` 限定于会话端点

#### Scenario: 小程序端点不下发也不读取会话 Cookie

- **WHEN** 检查小程序登录与换发端点的请求与响应
- **THEN** 响应 MUST NOT 含刷新令牌 `Set-Cookie`，服务端 MUST NOT 从 Cookie 读取刷新令牌

### Requirement: 小程序端的刷新凭据传递

小程序端无法使用浏览器 Cookie 语义（`HttpOnly` 在其运行时无保护意义），系统 SHALL 为小程序提供**两个**独立端点：登录 `POST /acc/auth/miniprogram/login` 与换发 `POST /acc/auth/miniprogram/refresh`。刷新令牌在换发时 MUST 经**请求体**传递、在登录与换发成功时 MUST 经**响应体**下发，客户端须自行持久化并对每次轮换覆盖旧值。两端点 SHALL 复用与 Web 端相同的会话族、单次使用、轮换与重用检测规则；MUST NOT 因端点差异放宽任何令牌有效期（访问令牌 ≤15 分钟、刷新令牌 ≤7 天）。刷新令牌 MUST NOT 写入日志；除这两个端点外，刷新令牌 MUST NOT 出现在任何响应体中。

#### Scenario: 小程序登录取得凭据对

- **WHEN** 小程序以有效手机号与人机验证票据调用小程序登录端点
- **THEN** 响应体返回访问令牌、刷新令牌与刷新令牌有效期，会话族建立成功

#### Scenario: 小程序以请求体换发令牌

- **WHEN** 小程序携带有效刷新令牌调用独立刷新端点
- **THEN** 系统返回新的访问令牌与新的刷新令牌，且原刷新令牌立即失效

#### Scenario: 重放的刷新令牌被拒绝

- **WHEN** 同一个小程序刷新令牌被重复使用
- **THEN** 系统拒绝换发，并使该会话族整体失效

#### Scenario: 端点不改变有效期

- **WHEN** 小程序通过独立端点登录或换发令牌
- **THEN** 新访问令牌有效期不超过 15 分钟、刷新令牌有效期不超过 7 天，与非小程序路径一致

#### Scenario: 刷新令牌不落日志

- **WHEN** 小程序登录与换发端点记录访问日志或异常日志
- **THEN** 日志内容 MUST NOT 含刷新令牌原文或其片段