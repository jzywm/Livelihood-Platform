# Spec Delta

## MODIFIED Requirements

### Requirement: 统一路由与双语言转发
网关 SHALL 作为四端客户端的唯一入口，把 `api.example.com/api/v1/{svc}/...` 路由到对应领域服务。已实现并接入网关的服务（ACC、CRED、ASSIST、AICORE）MUST 各有独立路由条目；`/assist/*` 与 `/aicore/*` MUST 转发到 Python 服务，`/acc/*`、`/cred/*` MUST 转发到 Java 服务。仅有骨架代码的服务（PROD、TRADE、DELIVERY、PROFILE）MUST 只暴露健康检查级入口，其路由条目 MUST 标注为未就绪。已被裁剪的服务 MUST NOT 保留路由，命中即返回 `404 + 3006`，请求 MUST NOT 到达任何服务实例。服务端间接口（x-external-interfaces）MUST NOT 经网关对外暴露。

#### Scenario: 业务请求路由到领域服务
- **WHEN** 客户端向 `/api/v1/{svc}/...` 发送请求
- **THEN** 网关匹配路由并转发到目标服务实例，响应经网关返回

#### Scenario: AI 路径路由到 Python 服务
- **WHEN** 客户端向 `/assist/*` 或 `/aicore/*` 发送请求
- **THEN** 网关先鉴权与限流，再转发到 Python 服务；客户端绝不直连 Python 服务

#### Scenario: 内部接口不可从外部到达
- **WHEN** 请求指向服务端间接口（x-external-interfaces）
- **THEN** 网关返回 `404 + 3006`，该请求无法从公网入口到达内部接口

#### Scenario: 未接入的服务前缀被拒绝
- **WHEN** 客户端向已被裁剪、不再接入网关的服务前缀（如 `/api/v1/civic/**`）发送请求
- **THEN** 网关返回 `404 + 3006`，且运维接口的路由清单中不出现该条目

#### Scenario: 骨架服务不视为就绪
- **WHEN** 客户端请求一个只有骨架代码的服务的业务接口（如 `/api/v1/prod/items`）
- **THEN** 该请求可被转发，但其 `404` MUST 被记为「服务未就绪」，不得记为联调通过

### Requirement: 已实现服务的路由接入
网关 SHALL 为每个在本仓存在代码模块的服务提供一条显式路由；每条路由 MUST 同时具备原始 Host 保留、`/api/v1/{svc}/**` 到 `/{svc}/**` 的路径改写、按路由命名的熔断实例与路由级超时。超时 MUST 按流量档位分级：内部服务 `1000`ms、交易类 `3000`ms、AI 服务 `5000`ms。路由目标 MUST 可由环境变量覆盖，未覆盖时 MUST 指向该服务在登记表中的端口。运维接口 `/gateway/routes` MUST 反映全部已启用路由及其超时。

#### Scenario: 经网关调用 CIVIC
- **WHEN** 客户端携带有效 JWT 向 `GET /api/v1/civic/posts` 发送请求（CIVIC 已随裁剪移除，本场景保留以证明裁剪在入口生效）
- **THEN** 网关返回 `404 + 3006`，请求不转发到任何实例

#### Scenario: 经网关调用已实现服务
- **WHEN** 客户端携带有效 JWT 向 `GET /api/v1/cred/merchants` 发送请求
- **THEN** 网关转发到 CRED 的 `/cred/merchants`，响应经网关原样返回

#### Scenario: AI 路由使用 AI 档超时
- **WHEN** ASSIST 或 AICORE 的下游处理超过 `5000`ms
- **THEN** 网关返回 `504 + 5002`，而不是无限等待

#### Scenario: 路由目标按环境覆盖
- **WHEN** 部署侧设置 `GATEWAY_CRED_URI`、`GATEWAY_ASSIST_URI`、`GATEWAY_AICORE_URI`
- **THEN** 网关按覆盖后的地址转发，未设置时使用登记端口

#### Scenario: 运维接口反映全部路由
- **WHEN** 内网调用 `GET /gateway/routes`
- **THEN** 返回全部已启用路由（acc / cred / assist / aicore / delivery / prod / trade）及各自超时，不含内网明文凭据

### Requirement: 路由目标与端口登记一致
各服务的监听端口 MUST 与 `docs/联调口径/env.md` 的 E-09 登记值一致，网关路由目标的缺省值 MUST 取该登记值。端口变更 MUST 在同一次改动内同步四处：登记表、网关路由缺省目标、该服务 `.env.example`、端口说明文档。网关路由目标 MUST NOT 指向网关自身的监听端口。服务代码缺省端口与登记值不一致时（如 ASSIST 代码缺省 `8000`、登记 `8082`），部署侧 MUST 显式设置端口变量；未显式对齐时 MUST NOT 视为联调就绪。

#### Scenario: 缺省端口与登记值不一致
- **WHEN** ASSIST 未设置 `ASSIST_PORT`，以代码缺省 `8000` 启动，而网关路由指向登记值 `8082`
- **THEN** 该链路表现为 `503 + 5002`，不得记为联调通过

#### Scenario: 端口对齐后链路可用
- **WHEN** ASSIST 以 `ASSIST_PORT=8082` 启动且网关路由目标为同一端口
- **THEN** 经网关的 `/api/v1/assist/**` 请求可正常到达并返回

#### Scenario: 路由目标指向网关自身被禁止
- **WHEN** 某条路由的缺省目标端口与网关自身监听端口相同（如网关 `8081` 而 cred 路由指向 `8081`）
- **THEN** 该配置 MUST 被判为缺陷并要求修正，不得以「先跑起来」为由保留

### Requirement: 内部接口守卫覆盖全部已接入服务
网关 SHALL 在转发前按入口原始路径做前缀守卫。命中 `gateway.internal-paths` 的请求 MUST 返回 `404 + 3006`，且 MUST NOT 转发到下游。守卫 MUST 覆盖每个已接入服务的内部接口：ACC 的内部接口与实名回调、ASSIST 内部指标、AICORE 的异常识别 / 批量风险扫描 / 习惯汇总、PROFILE 的全部内部端点、DELIVERY 的内部接口。

#### Scenario: ASSIST 内部指标不可经网关访问
- **WHEN** 客户端请求 `GET /api/v1/assist/internal/metrics`
- **THEN** 网关返回 `404 + 3006`，下游收不到该请求

#### Scenario: AICORE 内部接口不可经网关访问
- **WHEN** 客户端请求 `/api/v1/aicore/kitchen/anomalies`、`/api/v1/aicore/risk/scan` 或 `/api/v1/aicore/habit/summarize`
- **THEN** 网关返回 `404 + 3006`，即使请求携带有效 JWT 也不转发

#### Scenario: PROFILE 与 DELIVERY 内部接口同样被守卫
- **WHEN** 客户端请求 `/api/v1/profile/**` 或 `/api/v1/delivery/internal/**`
- **THEN** 网关返回 `404 + 3006`，请求不转发

#### Scenario: 路径改写不影响守卫判断
- **WHEN** 内部接口请求同时命中路由的路径改写规则
- **THEN** 网关仍按改写前的入口路径判定为内部接口并拒绝