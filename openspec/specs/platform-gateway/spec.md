# 平台网关能力规范

## Purpose
定义平台 API 网关（GATEWAY）：全部客户端流量的唯一统一入口，承载路由转发、统一鉴权链、网关级限流、超时/熔断降级、traceId 注入、统一 Envelope 与运维接口。它是平台唯一的鉴权点，业务越权校验仍留在各服务内部。

## Requirements

### Requirement: 统一路由与双语言转发
网关 SHALL 作为四端客户端的唯一入口，把 `api.example.com/api/v1/{svc}/...` 路由到对应领域服务。已实现并接入网关的服务（ACC、CRED、ASSIST、AICORE、PROD、TRADE、PROFILE、DELIVERY）MUST 各有独立路由条目；`/assist/*` 与 `/aicore/*` MUST 转发到 Python 服务，其余 MUST 转发到 Java 服务。已实现服务的路由条目 MUST 标注为就绪（`ready: true`）；任一服务的交付面由骨架变为已实现时，其 `ready` 位 MUST 在该次改动内翻为 `true`，并同批更新运维接口与路由清单的既有断言。已被裁剪的服务 MUST NOT 保留路由，命中即返回 `404 + 3006`，请求 MUST NOT 到达任何服务实例。服务端间接口（x-external-interfaces）MUST NOT 经网关对外暴露。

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
- **WHEN** 客户端请求仍只有骨架代码的业务服务（本仓当前已无此类服务；DELIVERY 曾属此类，`implement-delivery-realtime` 后其就绪位已翻为 `true`）
- **THEN** 该请求可被转发，但其结果 MUST 记为「服务未就绪」，不得记为联调通过

#### Scenario: 交付面落地后服务视为就绪
- **WHEN** 客户端请求 DELIVERY 已落地的业务接口，如 `GET /api/v1/delivery/orders/{orderId}/track`
- **THEN** 该路由条目的就绪标记为真（`ready: true`），`GET /gateway/routes` 中的 `delivery` 条目反映该就绪位，且其结果可以记为联调通过

#### Scenario: 交易服务就绪后路由可用
- **WHEN** 客户端携带有效 JWT 向 `GET /api/v1/trade/orders` 发送请求
- **THEN** 网关转发到 TRADE 的 `/trade/orders`，且 `GET /gateway/routes` 中该条目的就绪标记为真

### Requirement: 统一鉴权链
网关 SHALL 在转发前校验 Bearer JWT（签名与有效期）并检查 Redis 吊销名单。白名单公开路径（如 captcha、register、status）MUST 无需令牌即可放行。签名失败、过期或已吊销 MUST 返回 401 与错误码 2001。签名密钥 MUST 由 KMS 注入，且 MUST NOT 离开网关。校验通过后网关 MUST 向下游服务透传已认证身份，业务级越权校验（2002）MUST 在服务内部执行，而非在网关。

#### Scenario: 有效令牌通过并透传身份
- **WHEN** 请求携带有效且未被吊销的 JWT
- **THEN** 网关校验通过、携带已认证身份转发请求，服务自行执行 2002 越权校验

#### Scenario: 无效或已吊销令牌被拒绝
- **WHEN** 受保护路径上的请求携带缺失、格式错误、已过期或已吊销的 JWT
- **THEN** 网关返回 401 与错误码 2001，请求不会到达服务

#### Scenario: 白名单公开路径无需令牌即可通过
- **WHEN** 请求指向白名单公开路径（captcha / register / status）
- **THEN** 网关不做 JWT 校验直接转发

### Requirement: 访问令牌策略（双 token 会话）
网关 SHALL 在业务链路上只接受短期访问令牌。令牌 MUST 携带 `alg=HS256`、非空白 `sub`，且 `exp` 既未过期、也未超过配置的访问令牌最大有效期（`gateway.auth.access-token-max-ttl`，默认 15 分钟）加上有界时钟容差（`gateway.auth.clock-skew`，默认 60 秒）。违反上述任一项的令牌 MUST 以 401 与错误码 2001 拒绝。长期刷新令牌（7 天，存于 HttpOnly + Secure + SameSite Cookie）MUST NOT 在业务链路上被接受，MUST NOT 被网关解析或信任；它仅用于换取新的访问令牌。访问令牌的吊销 MUST 通过 Redis 吊销名单持续生效。

#### Scenario: 有效期过长的令牌被拒绝
- **WHEN** 已签名令牌签名有效，但 `exp` 远超访问令牌最大有效期（例如 1 小时，或把 7 天的刷新令牌当作 Bearer 令牌出示）
- **THEN** 网关以 401 与错误码 2001 拒绝，因为密钥泄露的影响面被最大有效期所限定

#### Scenario: 不含身份的令牌被拒绝
- **WHEN** 已签名令牌省略 `sub` 或携带空白 `sub`
- **THEN** 网关以 401 与错误码 2001 拒绝，而不是把空身份透传到下游

#### Scenario: 最大有效期与容差可按环境配置
- **WHEN** 部署侧覆盖 `gateway.auth.access-token-max-ttl` / `gateway.auth.clock-skew`
- **THEN** 网关按覆盖后的取值执行；未配置时适用默认值（15 分钟 + 60 秒）

#### Scenario: 时钟容差绝不延长已过期令牌
- **WHEN** 令牌的 `exp` 已过去，但仍在配置的时钟容差之内
- **THEN** 网关仍按过期拒绝，因为容差只放宽上界检查

### Requirement: 网关级限流
网关 SHALL 以 Redis + Lua 固定窗口计数器执行 IP / 账号 / 接口三级限流（原子 INCR + 过期；严格令牌桶语义保留给 M2 的 Sentinel 阶段）。接口级 key 中的路径变量 MUST 做聚合，使更换对象 id 无法绕过限流。超限请求 MUST 返回 429（网关降级时为 503）并给出友好提示。AI 链路 MUST 按账号强限（10 次/分钟初值），资金链路保护 MUST 优先级最高。

#### Scenario: 超限请求被拒绝
- **WHEN** 某个 IP、账号或接口超过其限额
- **THEN** 网关返回 429 与友好提示，请求不会到达服务

#### Scenario: AI 链路按账号强限
- **WHEN** 某账号在一分钟内超过 10 次 AI 请求
- **THEN** 网关在该窗口重置前拒绝该账号的后续 AI 请求

#### Scenario: 路径变量无法绕过接口级限流
- **WHEN** 调用方在同一路径模板上把请求分散到大量对象 id（例如 `/acc/orders/1`、`/acc/orders/2`……）
- **THEN** 它们共享同一个接口级桶，调用方被按单一桶同样限流

#### Scenario: Redis 不可用即快速失败（fail-closed）
- **WHEN** 限流存储（Redis）不可用
- **THEN** 网关以 503 快速失败，绝不静默放行流量

### Requirement: 超时与熔断的状态码分离
网关 SHALL 按路由施加分级超时（内部 1s / 第三方支付 3s / AI 5s 初值）。下游超时 MUST 返回 `504` 与业务码 `5002`；下游持续失败致熔断打开、或无可用实例时 MUST 以 `503` 与业务码 `5002` 快速失败；网关自身依赖（吊销名单与限流存储）不可用 MUST 返回 `503` 与业务码 `5003`。三类响应 MUST 都带 traceId 与友好提示，且 MUST NOT 破坏业务状态。恢复后熔断 MUST 允许半开探测。

#### Scenario: 下游超时返回 504
- **WHEN** 下游服务超过其路由超时
- **THEN** 网关返回 `504` 与业务码 `5002`，调用方可据此与「服务不可用」区分

#### Scenario: 熔断打开与恢复
- **WHEN** 下游服务持续失败、熔断打开
- **THEN** 请求以 `503` 与业务码 `5002` 快速失败；服务恢复后，半开探测重新放行流量

#### Scenario: 网关自身依赖不可用仍为 503 与 5003
- **WHEN** Redis 吊销名单或限流存储不可用，网关按 fail-closed 处理
- **THEN** 网关返回 `503` 与业务码 `5003`，与下游超时的 `504 + 5002` 明确区分

### Requirement: traceId 注入与统一 Envelope
网关 SHALL 在缺失时注入 `X-Request-Id`、向下游透传，并把响应包装为使用平台错误码（2001/429/503）的统一 Envelope。网关自身产生的错误 MUST 使用与服务一致的 Envelope 与错误码约定。

#### Scenario: 请求 id 被注入并透传
- **WHEN** 请求到达时未携带 X-Request-Id
- **THEN** 网关生成一个并注入请求与响应，全链路以同一 trace id 记录日志

#### Scenario: 网关错误使用统一 Envelope
- **WHEN** 网关自身拒绝请求（401/429/503）
- **THEN** 错误响应使用统一 Envelope，并携带对应的平台错误码与 traceId

### Requirement: 灰度发布路由
网关 SHALL 支持灰度分流。M1 初期的灰度分流由 Nginx 承担（按 header/cookie/IP/百分比）；自 M1 后期起，网关 MUST 支持按路由权重分流，K8s 金丝雀（5%~10% 起步、指标劣化自动回滚）保留给 M2。

#### Scenario: 灰度流量到达预期版本
- **WHEN** 配置了灰度标记（header/cookie/IP/百分比）或路由权重
- **THEN** 命中的流量被转发到灰度目标版本，其余流量保持在稳定版本

### Requirement: 运维接口
网关 SHALL 暴露用于健康检查与路由状态查询的运维接口，并在自己的 openapi.yaml 中描述。运维接口 MUST 仅允许来自白名单内部网段（网络白名单，默认 loopback + 私网网段），且 MUST 由网关自身直接提供，而不是经其路由过滤器代理。网关 MUST 无业务数据库：Redis 仅存放 JWT 黑名单（短 TTL）与限流计数，路由/限流配置一律外置。

#### Scenario: 查询健康与路由状态
- **WHEN** 运维人员从允许的内部网段查询网关健康或路由状态接口
- **THEN** 网关返回自身存活状态与当前路由表，且不含任何业务数据

#### Scenario: 白名单网段之外的调用者被拒绝
- **WHEN** 从 `gateway.ops.allowed-networks` 之外的来源调用运维接口
- **THEN** 网关返回 404，既不暴露健康载荷也不暴露路由表

#### Scenario: 不健康实例上报 DOWN
- **WHEN** 网关的 Redis 依赖不可达
- **THEN** 健康接口返回 HTTP 503 与状态 DOWN，以便负载均衡摘除该实例

### Requirement: 高可用与快速失败兜底
网关 MUST 无状态运行且至少两个实例，并自动摘除故障实例。由于网关是唯一鉴权点，当已无健康网关实例时，入口 MUST 以 503 快速失败，而不得绕过网关直连各服务。

#### Scenario: 故障实例被摘除，流量继续
- **WHEN** 其中一个网关实例故障
- **THEN** 其余实例继续提供服务，故障实例被移出实例池

#### Scenario: 无健康网关时快速失败
- **WHEN** 已无健康网关实例
- **THEN** 入口快速返回 503，而不是把客户端在无鉴权的情况下直连到各服务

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

### Requirement: 新接入服务的鉴权与限流边界
新接入服务的全部客户端接口 MUST 要求 Bearer JWT，MUST NOT 加入白名单，除非其契约明确声明为公开路径。校验通过后网关 MUST 只透传 `X-User-Id`、`X-User-Role`、`X-User-Mfa`、`X-User-Jti` 四个身份头。`/api/v1/assist` 与 `/api/v1/aicore` MUST 落 AI 限流档（10 次/分钟/账号），`/api/v1/civic` MUST 按 HTTP 方法落读/写档；超限 MUST 返回 `429 + 2004`。

#### Scenario: 未认证访问新接入服务被拒绝
- **WHEN** 请求 `GET /api/v1/civic/posts` 未携带 Bearer JWT
- **THEN** 网关返回 `401 + 2001`，请求不会到达 CIVIC

#### Scenario: AI 路径按账号强限
- **WHEN** 同一账号在一分钟内第 11 次请求 `/api/v1/assist/chat` 或 `/api/v1/aicore/ocr`
- **THEN** 网关返回 `429 + 2004`，请求不会到达下游

#### Scenario: 客户端伪造身份头被剥离
- **WHEN** 请求自带 `X-User-Id` 等身份头并经网关转发
- **THEN** 下游只收到网关按验签结果写入的身份头，客户端自带的同名头不生效

### Requirement: 下游服务接入网关的义务
已接入网关的下游服务 MUST 只信任网关注入的身份头，MUST NOT 自行解析客户端令牌，也 MUST NOT 信任客户端自带的身份头。缺少可信身份头时，受保护端点 MUST fail-closed 返回 `401 + 2001`。内部接口 MUST 使用内部凭据鉴权，且 MUST 只允许内网调用。

#### Scenario: 缺少可信身份头即拒绝
- **WHEN** 下游服务收到缺少 `X-User-Id` 的受保护端点请求
- **THEN** 服务返回 `401 + 2001`，不按匿名或默认身份放行

#### Scenario: 内部接口拒绝终端令牌
- **WHEN** 调用方用终端用户 Bearer 令牌调用内部接口
- **THEN** 服务以内部凭据缺失或无效拒绝，不把终端身份当作内部身份

### Requirement: 会话端点在入口处的可达性

网关 SHALL 允许 **登录** 与 **换发** 端点在**无有效访问令牌**的情况下通过入口（它们是在手中没有访问令牌时获取凭据的唯一途径），但 MUST NOT 因此放宽任何其他路径。**登出**端点 MUST 保持受保护（需要有效访问令牌），且 MUST NOT 加入白名单。会话端点的匹配 MUST 遵循**路径段边界**，因此形似路径如 `/api/v1/acc/auth/loginAny` MUST NOT 被放行。

#### Scenario: 登录与换发在无访问令牌时可达

- **WHEN** 一个不带访问令牌的请求指向登录端点或换发端点
- **THEN** 网关将其转发至下游服务

#### Scenario: 登出保持受保护

- **WHEN** 一个不带有效访问令牌的请求指向登出端点
- **THEN** 网关返回 401 与 `2001`，该请求不会到达下游服务

#### Scenario: 形似路径不得蹭用白名单

- **WHEN** 一个不带访问令牌的请求指向诸如 `/api/v1/acc/auth/loginAny` 或 `/api/v1/acc/auth/login/../me` 的路径
- **THEN** 网关不将其视为白名单路径，并按鉴权规则或路径规范化规则予以拒绝

### Requirement: 会话 Cookie 原样透传网关

网关 SHALL 将与会话端点相关的 `Cookie` 请求头与 `Set-Cookie` 响应头原样透传，且 MUST NOT 解析、改写或剥离刷新令牌 Cookie。网关 MUST NOT 基于 Cookie 作出任何鉴权判定（鉴权仅使用 `Authorization: Bearer` 中的访问令牌）。网关 MUST NOT 记录 Cookie 原文。

#### Scenario: 换发响应携带 Set-Cookie 回传

- **WHEN** 下游服务在换发响应上设置 `Set-Cookie`
- **THEN** 客户端收到该 `Set-Cookie`，其属性未被网关改动

#### Scenario: 仅有 Cookie 不构成鉴权

- **WHEN** 一个请求携带有效的刷新令牌 Cookie，但没有 `Authorization: Bearer` 头
- **THEN** 网关将其视为未认证（在受保护路径上返回 401 与 `2001`）

### Requirement: 会话端点仍受网关限流约束

登录与换发端点 SHALL 受网关级 IP 限流约束，且 MUST NOT 被加入任何限流豁免名单。被限流的请求 MUST 返回 429 与 `2004`，并 MUST NOT 到达下游服务。

#### Scenario: 反复登录尝试触发限流

- **WHEN** 单一来源 IP 在登录端点或换发端点上超出其限流窗口
- **THEN** 网关返回 429 与 `2004`，下游服务始终不会收到该请求
