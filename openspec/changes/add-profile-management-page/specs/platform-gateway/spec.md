# Spec Delta

## MODIFIED Requirements

### Requirement: 已实现服务的路由接入

网关 SHALL 为每个在本仓存在代码模块的服务提供一条显式路由；每条路由 MUST 同时具备原始 Host 保留、`/api/v1/{svc}/**` 到 `/{svc}/**` 的路径改写、按路由命名的熔断实例与路由级超时。超时 MUST 按流量档位分级：内部服务 `1000`ms、交易类 `3000`ms、AI 服务 `5000`ms。路由目标 MUST 可由环境变量覆盖，未覆盖时 MUST 指向该服务在登记表中的端口。运维接口 `/gateway/routes` MUST 反映全部已启用路由及其超时。

#### Scenario: 经网关调用 CIVIC
- **WHEN** 客户端携带有效 JWT 向 `GET /api/v1/civic/posts` 发送请求（CIVIC 已随裁剪移除，本场景保留以证明裁剪在入口生效）
- **THEN** 网关返回 `404 + 3006`，请求不转发到任何实例

#### Scenario: 经网关调用已实现服务
- **WHEN** 客户端携带有效 JWT 向 `GET /api/v1/cred/merchants` 发送请求
- **THEN** 网关转发到 CRED 的 `/cred/merchants`，响应经网关原样返回

#### Scenario: 经网关调用画像前端接口
- **WHEN** 客户端携带有效 JWT 向 `GET /api/v1/profile/me` 发送请求
- **THEN** 网关转发到 PROFILE 的 `/profile/me`，响应经网关原样返回

#### Scenario: AI 路由使用 AI 档超时
- **WHEN** ASSIST 或 AICORE 的下游处理超过 `5000`ms
- **THEN** 网关返回 `504 + 5002`，而不是无限等待

#### Scenario: 路由目标按环境覆盖
- **WHEN** 部署侧设置 `GATEWAY_CRED_URI`、`GATEWAY_ASSIST_URI`、`GATEWAY_AICORE_URI`、`GATEWAY_PROFILE_URI`
- **THEN** 网关按覆盖后的地址转发，未设置时使用登记端口

#### Scenario: 运维接口反映全部路由
- **WHEN** 内网调用 `GET /gateway/routes`
- **THEN** 返回全部已启用路由（acc / cred / assist / aicore / delivery / prod / trade / profile）及各自超时，不含内网明文凭据

### Requirement: 内部接口守卫覆盖全部已接入服务

网关 SHALL 在转发前按入口原始路径做前缀守卫。命中 `gateway.internal-paths` 的请求 MUST 返回 `404 + 3006`，且 MUST NOT 转发到下游。守卫 MUST 覆盖每个已接入服务的内部接口：ACC 的内部接口与实名回调、ASSIST 内部指标、AICORE 的异常识别 / 批量风险扫描 / 习惯汇总、PROFILE 的内部端点（`/profile/internal/**`）、DELIVERY 的内部接口。

#### Scenario: ASSIST 内部指标不可经网关访问
- **WHEN** 客户端请求 `GET /api/v1/assist/internal/metrics`
- **THEN** 网关返回 `404 + 3006`，下游收不到该请求

#### Scenario: AICORE 内部接口不可经网关访问
- **WHEN** 客户端请求 `/api/v1/aicore/kitchen/anomalies`、`/api/v1/aicore/risk/scan` 或 `/api/v1/aicore/habit/summarize`
- **THEN** 网关返回 `404 + 3006`，即使请求携带有效 JWT 也不转发

#### Scenario: PROFILE 与 DELIVERY 内部接口同样被守卫
- **WHEN** 客户端请求 `/api/v1/profile/internal/profile` 或 `/api/v1/delivery/internal/**`
- **THEN** 网关返回 `404 + 3006`，请求不转发

#### Scenario: 画像前端路径不被内部守卫拦截
- **WHEN** 客户端请求 `/api/v1/profile/me`
- **THEN** 请求不命中内部接口守卫，按画像路由转发

#### Scenario: 路径改写不影响守卫判断
- **WHEN** 内部接口请求同时命中路由的路径改写规则
- **THEN** 网关仍按改写前的入口路径判定为内部接口并拒绝