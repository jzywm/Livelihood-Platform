# 网关服务（GATEWAY · gateway）技术文档

> 本文是 `services/gateway` 的技术文档，服务码 `gateway`。章节骨架、裁剪规则与写作口径以
> `docs/standards/14-服务技术文档规范.md` 为唯一来源；本文只承载「结构 / 链路 / 机制 / 非功能 / 运维 / 债」
> 这一层判断，契约、库表、端口、基线数字一律引用唯一出处，不在正文复述。
>
> 本服务是 9 个可部署进程里唯一**不持有关系库**、也是唯一**引入 actuator 与 micrometer** 的服务，
> 因此本文是骨架裁剪分支的样板：§4 / §7 保留标题但只写「裁剪说明 + 替代读法」，§6 标题仍是「接口契约」、
> 正文换成网关侧等价内容（运维 operation 的交付状态 + 路由转发口径）。

## 0. 文档元信息

### 0.1 基本信息

| 项 | 内容 |
|---|---|
| 服务码 | `gateway`（与服务目录 `services/gateway` 同名，门禁交叉校验此一致） |
| 服务名 | 网关服务（Gateway） |
| 类型 | `svc` —— **无库网关**：Java 17 + Spring Boot 3.5 + Spring Cloud Gateway（WebFlux），无业务库、无状态、双实例 |
| 文档状态 | 已成稿；交付登记状态以 `docs/技术文档索引.md` 为准（首次成稿 2026-12-07） |
| 写作依据 | 14 号规范 §二（章节清单）/ §3.2（无库网关裁剪）/ §四（裁剪格式）/ §五（禁止事项）/ §六（唯一出处表）/ §七（自检口径） |
| 骨架裁剪 | **两章裁剪**：§4 领域模型、§7 数据与存储（本服务不持有关系库，无领域持久化对象）；其余 12 章 + 附录全章适用 |
| 维护触发 | 路由表（增删 / 改目标 / 改 `ready`）、过滤器顺序、鉴权白名单、限流档位、超时与熔断参数、令牌策略、运维接口、依赖清单任一项变化，必须同 PR 更新本文对应章 |

### 0.2 唯一出处表（六行，固定）

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | `services/gateway/docs/openapi.yaml` |
| 库表 | 不适用，见裁剪说明（本服务不持有关系库，无 `services/gateway/docs/er.md`） |
| 服务定位与边界 | `services/gateway/docs/README.md` |
| 端口与环境变量 | `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

这张表是「本文所有事实从哪来」的溯源入口。本文与它是**单向依赖**：正文引用表内出处，不反向定义事实；
发现不一致时改本文，不改契约、不改配置去迁就文档。第二行写「不适用」的理由在 §7.1——**网关没有表**，
所以「库表」这一类事实在本服务上不存在，而不是「暂时没写」。

### 0.3 被裁剪章节汇总（两章，逐条声明）

| 章 | 章节名 | 裁剪原因 | 章内标记 | 替代读法 |
|---|---|---|---|---|
| §4 | 领域模型 | 不持有关系库，无领域持久化对象；代码中不存在 `domain/` / `model/` 包，没有实体、状态机、聚合根 | 章首 `> 裁剪说明：…` | §8 横切机制（规则约束的落点）、§5 关键链路（状态变化发生在下游或 Redis） |
| §7 | 数据与存储 | 无表、无分片、无事务边界；仅持有 Redis 上的短生命周期状态（吊销标记与限流计数） | 章首 `> 裁剪说明：…` | §7.2 键规范、§10.4 Redis 拓扑红线、§11.2 `/gateway/health` 的 `redis` 状态 |

两章都**保留标题**：跨服务逐章对照是这套骨架的主要价值，删标题会让读者不知道「别的服务有这一章、
这个服务为什么没有」（14 号规范 §四）。

### 0.4 与既有文档的引用关系（本文不复制其内容）

| 本文位置 | 引用的既有文档 | 引用的具体节 | 引用方式 |
|---|---|---|---|
| §1 | `services/gateway/docs/README.md` | §1 服务概述、§2 背景条件、§3 主要功能、§4 非功能要求、§5 职责边界 | 只做「承载 / 不承载 / 上下游」归纳，边界结论以该文档为准 |
| §2 / §6 | `services/gateway/src/main/resources/application.yml` | 路由段、`gateway.internal-paths`、`gateway.auth.whitelist`、`gateway.rate-limit`、`resilience4j.*` | 路由、拦截前缀、阈值为唯一事实源；本文只列结论与语义 |
| §6 | `services/gateway/docs/openapi.yaml` | 顶层 `paths`、`info.description` 的路径说明、根级扩展 `x-gateway-errors` | 只列 operation 与交付状态，字段与 schema 回指契约 |
| §8 | `docs/联调口径/contract.md` | `C-01`（全部前端 → GATEWAY → 任一服务的身份头与错误码口径） | 只引用编号与结论，不复制字段表 |
| §10 | `docs/联调口径/env.md`、`services/gateway/.env.example`、`services/gateway/deploy/README.md` | `E-04` / `E-05` / `E-06` / `E-31` / `E-09`、部署形态与切换步骤 | 只列配置键语义，取值回指登记表 |
| §11 | `services/gateway/deploy/README.md` | §5 监控与告警（目标口径）、§6 已知约束 | 只写「现状有什么、缺什么」，不把目标口径当现状 |
| §12 | `BASELINE.md` | 基线台账（日期 / 环境 / 门槛 / 退出码） | 只写有无实测与门槛口径 |
| §13 | `services/gateway/docs/README.md` §2 | 里程碑边界（M1 初期 / M1 后期 / M2） | 只引用里程碑结论 |

### 0.5 阅读路径

- **排障**：§11 可观测与运维（日志事件 + traceId）→ §5.3 失败分支判定顺序 → §8 横切机制。
- **联调接入**：§6 接口契约（转发口径 + 路由交付状态）→ §10 配置与部署（启动组合 + 变量出处）→ §2.5 路径重写与内部拦截。
- **改代码**：§3 代码结构与分层（分层契约 + 装配点）→ §8 横切机制（每个过滤器的语义）→ §5 关键链路。
- **评审文档**：§0.2 唯一出处表 → 附录 B 自检命令 → §13 技术债与演进。

### 0.6 编号与引用口径

- 本文的 `E-` / `C-` 编号均来自 `docs/联调口径/`，不新增编号来源；配置值（超时 / 容量 / 窗口 / 熔断阈值）
  是**机制事实**而非「数字台账」，一律写从配置源码读出的定档值，实测值标「待补充」。
- **路径写法**：只对网关自身运维接口写「方法 + 空格 + 路径」连写——它们在
  `services/gateway/docs/openapi.yaml` 顶层 `paths` 内可解析。业务路径（`/api/v1/**`）、内部接口路径、
  actuator 路径一律只写路径本身、不写方法连写：这些不在网关契约 `paths` 里，写成连写会被门禁按
  「前端契约 operation」比对而误报（这也是契约不逐条声明业务路径的同一个理由，§6.1）。
- 本文**不写**契约版本号、operation 总数、测试用例数、字段类型与表结构；规模一律写「以 `<文件>` 为准」。

---

## 1. 服务定位与边界

### 1.1 一句话定位

`gateway` 是平台的**唯一统一入口 + 唯一鉴权点**：它回答三个问题——「这个请求能不能进来」「它代表谁」
「它还能打多快」，然后把请求按前缀转发给 8 个已实现服务。它**不做任何业务判定**。
功能口径以 `services/gateway/docs/README.md` §1 / §2 为准，本节只把它拆成可被代码验证的边界。

### 1.2 本服务承载什么（转述 README §5「承载」列）

| # | 承载职责 | 代码落点 | 对外表现 |
|---|---|---|---|
| 1 | 入口净化（剥离伪造身份头 + 路径规范化） | `filter/RequestSanitizerFilter`、`filter/RequestPaths` | 伪造 `X-User-*` 被删；路径混淆 `404 + 3006` |
| 2 | 统一鉴权（JWT 验签 + Redis 吊销校验） | `filter/JwtAuthFilter`、`auth/JwtVerifier`、`auth/RevocationStore` | 验签通过才注入四头；失败 `401 + 2001` |
| 3 | 网关级限流（IP / 账号 / 接口三级） | `filter/RateLimitFilter`、`ratelimit/Tier`、`ratelimit/RedisLuaRateLimiter` | 超限 `429 + 2004`；依赖不可用 `503 + 5003` |
| 4 | 路由转发与路径重写 | `application.yml` 路由段 | `/api/v1/{svc}/**` 重写为 `/{svc}/**` |
| 5 | 超时与熔断 / 降级 | `filter/TimeoutFilter`、`ops/GatewayFallbackController` | 超时 `504 + 5002`；熔断 `503 + 5002` + `X-Gateway-Fallback: true` |
| 6 | traceId 注入与透传 | `filter/TraceIdFilter` | 请求与响应头 `X-Request-Id` 同源 |
| 7 | 统一 Envelope 封装 | `error/EnvelopeResponses`、`error/GatewayErrorWebExceptionHandler` | 错误体统一为 `_common` 的 Envelope |
| 8 | 运维接口 | `ops/GatewayOpsController` | `/gateway/health`（供 LB 摘除）、`/gateway/routes` |
| 9 | 内部接口不可达 | `filter/InternalPathGuardFilter` + `gateway.internal-paths` | 命中前缀即 `404 + 3006`，不转发 |

补充：TLS 终结在 **Nginx 侧**，不属本进程；网关仅接受入口 Nginx 访问，客户端 IP 取 `X-Forwarded-For` 链尾
（是否信任由 `gateway.rate-limit.trust-forwarded-for` 控制，§8.3）。

### 1.3 本服务明确不承载什么（转述 README §5「不承载」列并给出归属）

| 不承载的事 | 归属 | 边界理由 |
|---|---|---|
| 业务权限细粒度校验（水平 / 垂直越权 `2002`） | 各业务服务内 | 越权判定依赖业务数据归属，网关无数据、也不该读业务库；网关只保证「身份是真的」 |
| 资金幂等（`Idempotency-Key`） | TRADE / 各写侧服务 | 幂等键语义与业务单号、去重窗口绑定，正确性不能依赖入口层 |
| 业务状态机（订单 / 配送 / 实名等） | 各业务服务 | 网关无状态，不持有业务状态 |
| BFF 协议聚合 | 不做 | 聚合会把协议适配变成入口层的业务逻辑；边界一开口，网关就退化成单体 |
| AI 模型路由 / 任务队列 / 置信度分级 | AICORE（K-02 AI 网关底座） | AICORE 是面向大模型的应用级网关（Python 侧），GATEWAY 是面向全部流量的接入层网关 |
| 支付 / 实名通道网关 | ACC `infrastructure/gateway/*` | 六边形架构的端口适配器，属域内出向适配，不是接入层 |
| 数据分级授权的**判定** | 各业务服务（R-03） | 见 §1.5：网关是 R-03 的入口执行点，不是判定点 |
| 客户端 Cookie 的解析与鉴权 | 不做 | 网关只认 `Authorization: Bearer`；Cookie 原样透传、不读不写不解析（§8.2） |

### 1.4 上下游

| 方向 | 对象 | 交互方式 | 失败口径 |
|---|---|---|---|
| 上游 | 入口 Nginx | 终结 TLS、按 header / cookie / IP / 百分比分流；透传原始 Host 与 XFF | 网关全挂 → 入口 503（**不提供「Nginx 直连单体」降级**：唯一鉴权点无鉴权直连即安全破口） |
| 上游 | 云 WAF / 高防 | DDoS / SQLi / XSS 前置拦截 | 云侧负责，网关不重复实现 |
| 上游 | 四端（消费 / 经营 / 监管 / 运营） | 一律经 `/api/v1/{svc}/**` 入口 | 未接入前缀 `404 + 3006`，不到任何实例 |
| 下游 | 8 个已实现服务 | 路由转发（`PreserveHostHeader` + `RewritePath` + 按路由命名的 `CircuitBreaker`） | 超时 `504 + 5002`；连接失败 / 熔断 `503 + 5002`；下游 4xx 原样透传 |
| 下游 | Redis（吊销名单 + 限流计数） | 命令超时 `2000ms`、连接超时 `1000ms`；键规范 §7.2 | **必需**：不可用即 fail-closed `503 + 5003`；`/gateway/health` 转 `503 + status=DOWN` |
| 旁路 | ACC（令牌签发 / 吊销写入方） | **不直连**：共享同一 Redis 实例的 `revoked:jti:{jti}`，ACC 写、网关只读 | 两侧不同实例 → 登出 / 踢人静默失效（部署红线，§10.4） |
| 旁路 | Prometheus / LB / 运维 | 抓 `/actuator/prometheus`；探 `/gateway/health`、`/gateway/routes` | 抓取失败不影响业务链路；运维接口非内网来源 `404 + 3006` |

### 1.5 R-03 数据分级授权在本服务的落位（入口职责，不替代业务判定）

| # | 入口约束 | 落点 | 为什么必须在网关 |
|---|---|---|---|
| 1 | **密钥不出网关**：JWT 签名密钥 env / KMS 注入，只在网关内验签，不下发任何业务服务 | `gateway.auth.jwt-secret`（`E-05`）；REDIS 模式为空即启动失败 | 密钥下发后，任何一个服务被攻破都能伪造全平台身份 |
| 2 | **伪造身份头无条件剥离**：客户端自带的 `X-User-*` 在链最前端删除，身份只能由验签结果写入 | `RequestSanitizerFilter`（order -20）+ `JwtAuthFilter` 注入前二次删除 | 服务内只信任这些头；不剥离即任何人可自称任意用户 |
| 3 | **敏感读不经公网入口**：服务端间接口（内部 Token）在网关不可达 | `gateway.internal-paths` 十条 + `InternalPathGuardFilter`（order 5） | 内部接口的授权模型是「服务间信任」，不适合暴露给四端 |
| 4 | **凭据暴露面收敛**：只认短 token（`Authorization: Bearer`），长 token 存 Cookie 且不经网关业务链路 | `JwtVerifier`、`JwtAuthFilter` | 网关读 Cookie 会把「会话」变成入口层职责，并放大 XSS / CSRF 面 |

**明确划界**：网关**不判断**「这个人能不能看这条数据」。分级授权的可见性判定依赖业务数据（如配送位置送达即切断、
人员档案仅本人或监管可读），只能在服务内做，越权统一 `403 + 2002`。让网关代判等于把业务规则塞进入口层，
且无法感知数据归属的实时变化。两条防线分开：**网关守「身份不被冒充」，服务守「数据不被越权直读」**。

### 1.6 里程碑边界

| 阶段 | 网关形态 | 本文对应章 |
|---|---|---|
| M1 初期（当前） | 交付即接管：静态路由、双实例、R4J 网关级熔断、Redis 吊销 + Lua 限流 | §2 / §8 / §10 |
| M1 后期 | Nacos 服务发现 + 配置热更新（当前为静态配置 + env 覆盖） | §10.1 / §13.2 |
| M2 | 多实例全量 + Sentinel 链路级熔断 + K8s 金丝雀（当前 `metadata.weight` 仅预留） | §8.7 / §13.2 |

未接入的服务前缀（如 `settle`，`application.yml` 内仅注释保留位）**不配路由**，命中即 `404 + 3006`——
这是「不留半开路由」的口径，不是配置遗漏。

---

## 2. 架构总览

### 2.1 一段话说清形状

四端流量经入口 Nginx 终结 TLS 后进入网关（WebFlux，无状态，双实例）。网关内部是一条**顺序即语义**的全局过滤器链：
入口净化 → traceId → JWT 鉴权 → 路由过滤器（`PreserveHostHeader` → `RewritePath` → `CircuitBreaker`）→ 内部路径守卫 → 限流 → 超时 → `NettyRoutingFilter`
转发到下游服务。`CircuitBreaker` 位于 `InternalPathGuard`/`RateLimit`/`Timeout` 外层，`TimeoutFilter` 的 `TimeoutException` 由熔断 fallback 接走。旁挂四类非请求链路组件：Redis（吊销名单与限流计数，**必需**）、actuator（`health` / `prometheus`）、
运维 Controller（`/gateway/**`，仅内网）、熔断回退端点（`/gateway-fallback`，仅内部 forward）。
业务路径 `/api/v1/**` 不逐条进契约 `paths`，错误形态由契约根级扩展 `x-gateway-errors` 统一声明（§6.4）。

### 2.2 进程内组件图

```text
 四端 ── HTTPS ──▶ 入口 Nginx（TLS 终结 / 灰度分流 / 追加 XFF）
                        │
┌───────────────────────▼───── gateway :8081（无状态 · 双实例）──────────────────────────────┐
│ 全局过滤器（order 即语义）                                                                  │
│  -20 RequestSanitizer   剥离 X-User-* / 路径规范化（混淆即 404）                            │
│  -10 TraceId            X-Request-Id 采纳或生成；落盘原始入口路径                           │
│    0 JwtAuth            白名单段边界 → HS256 验签 → 吊销查询 → 注入四头                     │
│    1 PreserveHostHeader 路由过滤器：保留原始 Host                                           │
│    2 RewritePath        路由过滤器：/api/v1/{svc}/** → /{svc}/**                           │
│    3 CircuitBreaker     路由过滤器：按路由熔断，fallbackUri=forward:/gateway-fallback        │
│    5 InternalPathGuard  internal-paths 命中即 404（不转发）                                 │
│   10 RateLimit          IP → 账号 → 接口 三级固定窗口                                       │
│  100 Timeout            gateway.path-timeouts 优先，否则 metadata.timeout 施加下游超时       │
│  MAX NettyRoutingFilter 转发到下游（TimeoutException 由上游 CircuitBreaker fallback 接走）  │
├──────────────┬────────────────────────┬───────────────────────────────────────────────────┤
│ 错误出口     │ 运维与回退端点         │ 存储与观测                                         │
│ 异常兜底 →   │ /gateway/health        │ Redis：revoked:jti:* / rl:*                        │
│  Envelope    │ /gateway/routes        │ actuator：health / prometheus                      │
│ 短路写出     │ /gateway-fallback      │ （无自定义业务指标，见 §11.3）                     │
└──────────────┴───────────┬────────────┴───────────────────────────────────────────────────┘
                           │
   acc:8080 · cred:8085 · prod:8086 · trade:8087 · delivery:8084 · profile:8088 · assist:8082 · aicore:8083
```

### 2.3 过滤器链（顺序即语义，测试锁定）

| order | 过滤器 | 做什么 | 短路条件 | 短路响应 |
|---|---|---|---|---|
| -20 | `RequestSanitizerFilter` | ① 无条件删除客户端 `X-User-Id/Role/Mfa/Jti`（含白名单路径与未命中路由的请求）；② 路径规范化 | 含 `//`、`./`、`../`、编码斜杠 / 非法百分号编码、非 `/` 开头 | `404 + 3006` |
| -10 | `TraceIdFilter` | 采纳合法 `X-Request-Id`（`[A-Za-z0-9._-]{1,64}`）或 UUID 生成；请求与响应头回写；落盘原始路径 | 无（不短路） | — |
| 0 | `JwtAuthFilter` | 白名单段边界 → `Authorization: Bearer` → HS256 验签（含令牌策略）→ 查 `revoked:jti:{jti}` → 删旧头并注入四头 | 缺 Bearer / 验签失败 / 过期 / 已吊销 | `401 + 2001`；吊销存储不可用 `503 + 5003` |
| 1（路由级） | `PreserveHostHeader` | 保留客户端 / 入口传来的原始 Host（SCG 缺省会改成下游内网地址） | 无 | — |
| 2（路由级） | `RewritePath` | `/api/v1/{svc}/**` → `/{svc}/**` | 无 | — |
| 3（路由级） | `CircuitBreaker` | 按路由命名的 R4J 实例；打开时转 `fallbackUri`；包住 `InternalPathGuard(5)`/`RateLimit(10)`/`Timeout(100)`/`NettyRouting` | 熔断打开 / 调用失败 | `503 + 5002` + `X-Gateway-Fallback: true`（超时例外见下） |
| 5 | `InternalPathGuardFilter` | 命中 `gateway.internal-paths` 任一前缀（改写前原始路径、段边界） | 命中 | `404 + 3006` |
| 10 | `RateLimitFilter` | 定档位（AI / FUNDS / WRITE / READ）→ IP 桶必查 → 有身份加账号桶 → 非 AI 档加接口桶 | 任一级桶超限 | `429 + 2004`；存储不可用 `503 + 5003` |
| 100 | `TimeoutFilter` | 先读 `gateway.path-timeouts`（改写前原始路径精确匹配，命中优先），否则读路由 `metadata.timeout` 施加 `.timeout(...)`；非法值（非数字 / ≤0）回退缺省 | 超时 | `504 + 5002`（冒泡与 fallback 两条链路同口径） |

三条与顺序相关的硬约束（改动时最容易踩）：**净化必须早于鉴权**（否则白名单请求可带伪造身份直达服务）；
**限流必须晚于鉴权**（账号桶的键是已验签的 `X-User-Id`）；**内部守卫必须早于限流**（内部前缀应在限流之前 404，
避免被当作普通流量计入接口桶）。

**CircuitBreaker 的嵌套（2026-12-19 W123 订正）**：`CircuitBreaker` 是路由级过滤器（order=3），在 `InternalPathGuard(5)`、`RateLimit(10)`、`Timeout(100)` 之前进入，因而包住这三者；`TimeoutFilter` 的 `TimeoutException` 会被它接走并转到 `fallbackUri`，由 `GatewayFallbackController` 的超时分支写出 `504 + 5002`（无 `X-Gateway-Fallback` 头，日志为「网关路由超时」WARN），不会冒泡到 `GatewayErrorWebExceptionHandler`。8 条业务路由都配置了 `CircuitBreaker`；异常处理器里的 `504 + 5002` 映射仅作兜底。只有熔断打开或非超时调用失败才走 `503 + 5002` 并带 `X-Gateway-Fallback`。

### 2.4 八条路由与转发

来源：`application.yml` 的 `spring.cloud.gateway.server.webflux.routes`。**8 条全部 `metadata.ready: true`**
（截至 2026-12-01，`delivery` 由骨架期翻为 `true`），即路由指向的都是已实现服务，业务 404 不再按「服务未就绪」解释。

| # | 路由 id | 谓词 | 语言域 | 目标（env 覆盖键 → 缺省） | `timeout` | 熔断实例 | `ready` | 交付状态 |
|---|---|---|---|---|---|---|---|---|
| 1 | `acc` | `Path=/api/v1/acc/**` | Java | `GATEWAY_ACC_URI` → `http://localhost:8080` | `1000`ms | `accCircuitBreaker` | `true` | 已实现 |
| 2 | `assist` | `Path=/api/v1/assist/**` | Python | `GATEWAY_ASSIST_URI` → `http://localhost:8082` | `5000`ms | `assistCircuitBreaker` | `true` | 已实现（AI 档） |
| 3 | `aicore` | `Path=/api/v1/aicore/**` | Python | `GATEWAY_AICORE_URI` → `http://localhost:8083` | `5000`ms | `aicoreCircuitBreaker` | `true` | 已实现（AI 档） |
| 4 | `cred` | `Path=/api/v1/cred/**` | Java | `GATEWAY_CRED_URI` → `http://localhost:8085` | `1000`ms | `credCircuitBreaker` | `true` | 已实现 |
| 5 | `delivery` | `Path=/api/v1/delivery/**` | Java | `GATEWAY_DELIVERY_URI` → `http://localhost:8084` | `1000`ms | `deliveryCircuitBreaker` | `true` | 已实现（内部端点仍被守卫） |
| 6 | `prod` | `Path=/api/v1/prod/**` | Java | `GATEWAY_PROD_URI` → `http://localhost:8086` | `1000`ms | `prodCircuitBreaker` | `true` | 已实现 |
| 7 | `trade` | `Path=/api/v1/trade/**` | Java | `GATEWAY_TRADE_URI` → `http://localhost:8087` | `3000`ms | `tradeCircuitBreaker` | `true` | 已实现（交易档） |
| 8 | `profile` | `Path=/api/v1/profile/**` | Java | `GATEWAY_PROFILE_URI` → `http://localhost:8088` | `1000`ms | `profileCircuitBreaker` | `true` | 已实现（内部端点仍被守卫） |

三条共同形状（8 条一致，无例外）：① 过滤器三件套 `PreserveHostHeader` + `RewritePath` + `CircuitBreaker`；
② 超时按档位——内部服务 `1000`ms（acc / cred / delivery / prod / profile）、交易 `3000`ms（trade）、
AI `5000`ms（assist / aicore），档位是业务容忍度而非技术上限；③ **熔断实例按路由命名**，任一后端劣化只打开
自己那一个实例，不会放大成全路由熔断——新增路由必须自带独占实例名，否则会与既有路由共享失败统计。

**路径级超时覆盖（2027-01-03 W305）**：`gateway.path-timeouts` 提供按「规范化后的入口原始路径」精确覆盖的
例外表，命中时优先于路由 `metadata.timeout`；当前仅 `/api/v1/prod/items/recommended` 覆盖为 `5000`ms，
覆盖推荐快照冷启动现场生成与回写（W301 实测约 1.8s + 2.08s），`prod` 路由其余路径仍按 `1000`ms。
覆盖只改变超时取值：路由仍 8 条且 `/gateway/routes` 继续报告路由 `metadata.timeout`，熔断实例按路由命名、
超时 `504 + 5002` / 熔断 `503 + 5002 + X-Gateway-Fallback: true` 口径不变。

`ready` 的语义与出口：由 `GET /gateway/routes` 原样暴露（`GatewayOpsController#readyOf`）。配置未声明时按
「已就绪」处理（向后兼容），显式 `false` 才视为未就绪。当前 8 条均 `true`，所以业务 404 只能解释为
对象不存在（`3006`），不能再解释为「服务未就绪」。

### 2.5 路径重写与内部路径拦截

**重写规则**（8 条同一份）：`RewritePath=/api/v1/(?<segment>.*), /$\{segment}`，即 `/api/v1/trade/orders` →
下游收到 `/trade/orders`。服务内真实路径**没有** `/api/v1` 前缀——这也是各服务契约写 `/acc/...`、前端写
`/api/v1/acc/...` 的原因。

**原始入口路径必须落盘**：`TraceIdFilter`（order -10，链最前端）把改写前路径写入 `gateway.originalPath`，
后续所有「按路径判断」的组件（白名单、内部守卫、限流分级、接口桶 key）都读它（`RequestPaths#of`）。
若某个组件改读 `request.getPath()`，一旦 `RewritePath` 先执行，判断就基于改写后的路径而失效——
这是本服务最容易写出的隐性缺陷。

**内部接口前缀（网关不可达）**，`gateway.internal-paths` 十条，按「改写前原始路径 + 段边界」匹配：

| 服务 | 拦截前缀 | 服务 | 拦截前缀 |
|---|---|---|---|
| ACC | `/api/v1/acc/internal/` | AICORE | `/api/v1/aicore/risk/scan` |
| ACC | `/api/v1/acc/realname/callback` | AICORE | `/api/v1/aicore/habit/summarize` |
| ASSIST | `/api/v1/assist/internal/` | PROFILE | `/api/v1/profile/internal/` |
| AICORE | `/api/v1/aicore/kitchen/anomalies` | DELIVERY | `/api/v1/delivery/internal/` |
| TRADE | `/api/v1/trade/internal/` | PROD | `/api/v1/prod/internal/` |

口径三条：① 命中即 `404 + 3006`、**不转发**，下游收不到请求（服务侧内部 Token 校验只是兜底）；
② 用 `404` 而非 `403`，避免暴露内部接口存在性；③ SCG 路由谓词不支持 negate，「内部前缀不可达」只能由显式
守卫实现，不能靠路由排除。

### 2.6 外部依赖与降级

| 依赖 | 是否必需 | 不可用时的行为 | 依据 |
|---|---|---|---|
| Redis（吊销 + 限流） | **必需**（`store=redis`） | 鉴权 / 限流 fail-closed `503 + 5003`，绝不静默放行；`/gateway/health` `503` + `status=DOWN` 供 LB 摘除 | `JwtAuthFilter` / `RateLimitFilter` 的 `onErrorResume`；`GatewayOpsController#health` |
| 下游 8 服务 | 必需（按路由） | 超时 `504 + 5002`；连接失败 / 熔断 `503 + 5002`（回退分支带 `X-Gateway-Fallback: true`） | `TimeoutFilter`、`GatewayFallbackController`、`GatewayErrorWebExceptionHandler` |
| JWT 签名密钥 | **必需**（REDIS 模式） | 缺失即**启动失败**（fail-fast） | `GatewayProperties#validate` |
| Nacos | 可选（M1 后期） | 当前未接入：路由为静态配置 + env 覆盖 | `application.yml` 路由段 |
| actuator / micrometer | 可选（旁路） | 抓取失败不影响业务链路 | `management.endpoints.web.exposure.include` |

设计取向一句话：**网关的依赖只有两种处理——fail-closed 快速失败，或按契约返回明确错误码；
不存在「依赖挂了就放行」的分支**。这是「唯一鉴权点」的必然结果。

---

## 3. 代码结构与分层

### 3.1 包骨架（7 个包 + 资源）

| 包 / 目录 | 职责 | 关键类 |
|---|---|---|
| `com.msz.gateway` | 进程入口 | `GatewayApplication` |
| `config` | 配置绑定、装配、启动校验 | `GatewayProperties`、`GatewayOpsProperties`、`GatewayConfiguration`（全部 `@Bean` + 手写 Redis 客户端） |
| `filter` | 全局过滤器与路径工具 | `RequestSanitizerFilter`、`TraceIdFilter`、`JwtAuthFilter`、`InternalPathGuardFilter`、`RateLimitFilter`、`TimeoutFilter`、`RequestPaths` |
| `auth` | 验签与吊销 | `JwtVerifier`（手写 HS256，不引 JWT 库）、`ClaimsJson`、`RevocationStore`(+Redis/InMemory) |
| `ratelimit` | 限流分级与实现 | `Tier`（AI > FUNDS > WRITE > READ）、`RateLimiter`(+RedisLua/InMemory) |
| `redis` | Redis 访问抽象 | `GatewayRedisOps`、`LettuceGatewayRedisOps` |
| `error` | 统一错误输出 | `EnvelopeResponses`、`GatewayErrorWebExceptionHandler`、三个异常类型 |
| `ops` | 运维与回退端点 | `GatewayOpsController`、`GatewayFallbackController`、`Networks` |
| `src/main/resources` | 配置与脚本 | `application.yml`、`lua/rate-limit.lua` |

### 3.2 实际目录（精简到能定位为准）

```text
services/gateway/
├── pom.xml                 # 依赖与构建（actuator / micrometer / resilience4j / redis-reactive）
├── .env.example            # 环境变量模板（取值口径见 docs/联调口径/env.md）
├── deploy/                 # Dockerfile / docker-compose / nginx 反代与 TLS 示例 / 部署手册 / 下游桩
├── docs/                   # README.md / openapi.yaml / tech.md（本文）
└── src/
    ├── main/java/com/msz/gateway/{GatewayApplication,config,filter,auth,ratelimit,redis,error,ops}
    ├── main/resources/{application.yml,lua/rate-limit.lua}
    └── test/java/com/msz/gateway/     # 单元 + 集成（wiremock 桩下游）
```

### 3.3 分层契约（网关侧四条，替代六包骨架）

网关不是六边形业务服务：没有领域数据、没有持久化、没有入站适配器与 repository，**套六包会产出空包**。
本服务的分层不按包清单判，而按依赖方向判（可用 import 逐条核对）：

| # | 契约 | 现状 | 核对方式 |
|---|---|---|---|
| 1 | `filter` 只依赖 `config` / `auth` / `ratelimit` / `error` / `redis`，**不依赖 `ops`** | 符合 | `filter/*` 的 import 清单 |
| 2 | `config` 是唯一装配点：过滤器 / 存储 / 限流器全部由 `@Bean` 产出，`filter` 内不 `new` 依赖 | 符合 | `GatewayConfiguration` 的 `@Bean` 清单 |
| 3 | `auth` / `ratelimit` / `redis` 互不依赖，只被 `filter` / `config` 使用 | 符合 | 三包 import 清单 |
| 4 | `ops` 只依赖 `config` / `redis` / `error`，**唯一例外**是 `filter` 的静态方法 `TraceIdFilter.resolve` | 符合（例外已登记） | `ops/*` 的 import 清单 |

第 4 条的例外不掩盖：`GatewayOpsController` 与 `GatewayFallbackController` 都调 `TraceIdFilter.resolve(exchange)`。
这是**有意**的反向引用——traceId 的读取口径只允许一份，否则错误响应与成功响应会出现两套生成规则。
新增反向引用必须在评审时给出同类理由，否则按违反契约处理。

### 3.4 07 号规范：`gateway` 是「接入层特例」

```text
[skip] services/gateway: 07 号 §5 第 7 条 + §7.2 —— 接入层特例,只跑 G-16 / G-17
LAYERING_CHECK services=1 files=31 violations=0 exempted=0 baselineEntries=0
```

| 规则 | 要求 | 本服务结论 |
|---|---|---|
| G-16 | `pom.xml` 不出现 lombok / mapstruct / swagger-annotations | 通过：依赖只有 `common`、SCG WebFlux、redis-reactive、resilience4j、actuator、micrometer + 测试依赖；对象用 `record` 与手写访问器 |
| G-17 | 包名全小写单数 | 通过：`config` / `filter` / `auth` / `ratelimit` / `redis` / `error` / `ops` |

这条特例的意义：**规则不适用时必须显式跳过，而不是让门禁静默放过**。若哪天网关被误套六包，
校验器会报缺包，而不是「看起来没违规」。

### 3.5 装配点的两个已知陷阱（写在代码注释里的实测结论）

1. **`@ConfigurationProperties` 记录绑定只允许唯一构造器**。给嵌套记录（如 `GatewayProperties.Auth`）再加一个
   构造器，Spring 会找不到绑定入口，实测 `gateway.auth` 绑定为 `null`，导致一批上下文用例同时变红。
   需要默认值时用**静态工厂**（`Auth.of(...)`）；`Auth` 的紧凑构造器还会把 `null` 归一为默认令牌策略，
   避免「未配置 = 无上限」这种更危险的默认。
2. **Redis 自动装配被显式排除 5 项**（`RedisAutoConfiguration` / `RedisReactiveAutoConfiguration` /
   `RedisReactiveHealthContributorAutoConfiguration` / `RedisRepositoriesAutoConfiguration` /
   `GatewayRedisAutoConfiguration`），连接工厂与反应式模板按 `gateway.store=redis` 条件自建。
   理由：memory 模式不应尝试连 Redis；SCG 自带的 Redis 限流装配要求名为 `redisTemplate` 的 Bean，
   而本服务限流是自研 Lua 实现（§7.2），不共用那套装配。

---

## 4. 领域模型

> 裁剪说明：本服务不持有关系库，无领域持久化对象，故本章不设领域模型内容（依据 14 号规范 §3.2 对「无库网关」的裁剪口径）。
> 替代读法：网关的规则约束见 §8 横切机制（入口净化 / 鉴权链 / 三级限流 / 超时与熔断）；状态变化要么发生在下游服务，
> 要么是 Redis 上的短生命周期标记，见 §7.2 与 §5。

### 4.1 为什么这一章对本服务不适用

网关是**纯横切进程**：代码里不存在 `domain/`、`model/`、`entity/`、`repository/`，也没有实体、聚合根、
状态机或领域服务。它不做「对象的一生」，只做「请求的一生」，而请求的一生由过滤器链的顺序和返回码定义
（§2.3 / §5），不构成领域模型。

一句话划界：**领域模型回答「业务对象是什么、允许怎么变」；网关回答「请求能不能过、以谁的身份过、过得多快」。**
把后者写成前者，会产出「Route 实体」「Tier 聚合根」这类名不副实的建模，反而掩盖真正需要维护的约束
（顺序、白名单、档位、超时）。

### 4.2 网关自有的横切概念（**均非持久化**，只用于统一说法）

| 概念 | 含义 | 代码落点 | 持久化 |
|---|---|---|---|
| 路由（Route） | 谓词 + 目标 + 过滤器 + `metadata`（`timeout` / `weight` / `ready`） | `application.yml` | 否（启动装配，运行期只读） |
| 过滤器链 | 顺序即语义的全局拦截链 | `filter/*`（order 常量） | 否 |
| 限流档位（Tier） | `AI` > `FUNDS` > `WRITE` > `READ`，由「改写前路径 + 方法」派生 | `ratelimit/Tier` | 否 |
| 吊销标记 | `jti` 级吊销，命中即拒绝 | `auth/RevocationStore` | 是，Redis 短 TTL（§7.2） |
| 就绪标记 | 路由所指服务是否已实现 | `metadata.ready` | 否 |
| 统一信封 | `code` / `message` / `traceId` / `timestamp` | `_common` + `error/EnvelopeResponses` | 否 |
| 回退出口 | 熔断打开 / 超时的降级终点 | `ops/GatewayFallbackController` | 否 |

这张表的用途不是建模，而是**消除同义词**：文档里出现「档位」就是 `Tier`，出现「就绪」就是 `metadata.ready`，
出现「回退」就是 `/gateway-fallback`。

### 4.3 本服务的不变量（可被测试逐条验证）

本章虽被裁剪，但「不变量」这一层仍然存在，只是它约束的是**请求的处理顺序与失败形态**：

| # | 不变量 | 为什么必须成立 | 验证点（测试类） |
|---|---|---|---|
| 1 | 入口净化先于一切：客户端身份头在鉴权前已被删除 | 否则白名单路径可携带伪造身份直达服务 | `RequestSanitizerFilterTest` |
| 2 | 身份只能由验签结果写入：`sub` 非空白才注入 `X-User-Id` | 否则下游收到空身份，鉴权点失守 | `JwtAuthFilterTest` / `JwtVerifierTest` |
| 3 | 鉴权先于限流：账号级桶只对已验签身份生效 | 否则未认证流量可按受害者账号打爆其桶 | `FilterOrderTest` |
| 4 | 客户端错误短路写出、不抛异常 | 否则熔断会把 401/404/429 计成下游失败并转成 5xx | `EnvelopeResponsesTest` / `ErrorMappingTest` |
| 5 | 失败不泄露细节：`401` 不区分「签名错 / 过期 / 已吊销」 | 区分即给攻击者探测信号（细节只进日志 `reason`） | `JwtAuthFilterEdgeTest` |
| 6 | 依赖不可用 fail-closed | 唯一鉴权点不允许「Redis 挂了就放行」 | `GatewayRedisModeIntegrationTest` |
| 7 | 超时与熔断共用业务码 `5002`，靠状态码分流（`504` / `503`） | 客户端据状态码区分「通道慢」与「通道挂」 | `TimeoutFilterTest` / `GatewayFallbackControllerTest` |

---

## 5. 关键链路

本服务没有业务链路，只有五条请求链路。每条都写清「正常路径 + 失败分支」，因为网关的价值恰在失败分支上。

### 5.1 登录与会话链路（网关段）

只写网关参与的部分；签发与轮换归 ACC（见 `docs/architecture/02-架构与服务职责.md` §五 登录链路）。

```text
客户端                 网关（gateway）                       ACC                   Redis
  │  /api/v1/acc/captcha          │                          │                      │
  │ ────────────────────────────▶ │ 白名单命中 → 仅 IP 限流   │                      │
  │                               │ ───────────────────────▶ │ 写票据（一次性）      │
  │  /api/v1/acc/auth/login       │                          │                      │
  │ ────────────────────────────▶ │ 白名单命中 → 仅 IP 限流   │ 校验票据 + 签双 token │
  │ ◀── access（Bearer）+ refresh（Cookie，网关不解析） ───── │ 写会话族              │
  │  受保护请求（Authorization: Bearer）                      │                      │
  │ ────────────────────────────▶ │ 验签 → 查 revoked:jti:*   │ ──────────────────▶ │
  │                               │ 注入 X-User-* → 转发下游   │                      │
```

| 步 | 请求类型 | 网关动作 | 失败分支 |
|---|---|---|---|
| 1 | 人机验证 / 注册 / 实名状态（白名单） | 跳过验签，**仍做入口净化 + IP 限流** | 超速 `429 + 2004`；路径混淆 `404 + 3006` |
| 2 | 登录 / 换发 / 小程序会话（白名单） | 段边界匹配放行；**登出不在白名单**（需有效短 token） | 同上 |
| 3 | 受保护业务请求 | 取 Bearer → 验签 → 吊销查询 → 注入四头 → 限流 → 转发 | 见 §5.3 |
| 4 | 换发（客户端持 Cookie） | 网关**不读不写不解析** Cookie，头原样透传 | 仅带 Cookie 无 Bearer 访问受保护路径 → `401 + 2001`（Cookie 不构成认证） |

令牌策略（网关只认短 token）：

| 项 | 口径 | 落点 |
|---|---|---|
| 签名算法 | 必须 `HS256`，`alg` 不符即拒（防算法混淆） | `JwtVerifier` |
| 有效期 | `exp` 必须存在；过期判定**严格不留容差**；`exp` 不得超过上限 + 容差（缺省 15 分钟 + 60 秒） | `gateway.auth.access-token-max-ttl` / `clock-skew` |
| 身份 | `sub` 必须存在且非空白 | `JwtVerifier` |
| 吊销 | 命中 `revoked:jti:{jti}` 即拒；该键由 ACC 写、网关只读 | `RedisRevocationStore` |
| 长 token | HttpOnly + Secure + SameSite Cookie，**不经网关业务链路**，只用于换发 | 网关不解析 Cookie |

白名单是**段边界匹配**：`/api/v1/acc/register` 命中，`/api/v1/acc/registerAny` 不命中；
`/api/v1/acc/auth/login` 命中，`/api/v1/acc/auth/loginAny` 不命中。若退化成 `startsWith`，
一个形似路径就能蹭到免鉴权——这是本链路最便宜的攻击面。

### 5.2 受保护业务请求（正常路径）

| 步 | 组件 | 动作 | 失败时 |
|---|---|---|---|
| 1 | 入口 Nginx | TLS 终结、追加 `X-Forwarded-For` 链尾 | 前置故障，流量不达网关 |
| 2 | `RequestSanitizerFilter` | 删除客户端 `X-User-*`；路径规范化 | `404 + 3006` |
| 3 | `TraceIdFilter` | 采纳或生成 traceId；回写响应头；落盘原始路径 | — |
| 4 | `JwtAuthFilter` | 验签 → 吊销查询 → 注入四头 | `401 + 2001`；Redis 不可用 `503 + 5003` |
| 5 | `InternalPathGuardFilter` | 内部前缀命中即拦 | `404 + 3006` |
| 6 | `RateLimitFilter` | IP → 账号 → 接口三级（AI 档只到账号级） | `429 + 2004`；Redis 不可用 `503 + 5003` |
| 7 | 路由 + `TimeoutFilter` | 重写路径、保留 Host、施加超时、进熔断实例 | 超时 `504 + 5002`；熔断 / 连接失败 `503 + 5002` |
| 8 | 下游服务 | 用 `X-User-*` 做业务判定与越权校验（`2002`） | 下游 4xx / 5xx 原样透传（5xx 由错误处理器归类） |

第 8 步是边界的关键：**网关把身份交给服务，服务用它做判定**。网关不知道也不需要知道「这条订单是不是你的」。

### 5.3 失败与降级分支（判定顺序即优先级）

| # | 触发 | 判定点 | HTTP | 业务码 | 到下游 | 计熔断 |
|---|---|---|---|---|---|---|
| 1 | 路径混淆（`//`、`./`、`../`、编码斜杠、非法百分号） | `RequestSanitizerFilter` | `404` | `3006` | 否 | 否（短路写出） |
| 2 | 内部接口前缀 | `InternalPathGuardFilter` | `404` | `3006` | 否 | 否 |
| 3 | 未配路由的前缀（如 `settle`） | 路由匹配失败 | `404` | `3006` | 否（无路由可去） | 否 |
| 4 | 缺 Bearer / 验签失败 / 过期 / 已吊销 / 缺 `sub` | `JwtAuthFilter` | `401` | `2001` | 否 | 否 |
| 5 | 吊销名单 / 限流存储不可用 | `JwtAuthFilter` / `RateLimitFilter` | `503` | `5003` | 否 | 否（自己写出） |
| 6 | 任一级限流桶超限 | `RateLimitFilter` | `429` | `2004` | 否 | 否 |
| 7 | 下游等待超过路由超时 | `TimeoutFilter` → 冒泡或 fallback | `504` | `5002` | 是 | 是（下游失败） |
| 8 | 熔断打开 / 无可用实例 / 连接失败 | `CircuitBreaker` → fallback | `503` | `5002` | 是或快速失败 | 是 |
| 9 | 下游返回 4xx | 下游自身 | 原状态码 | 下游业务码 | 是 | **否**（网关不把下游 4xx 当故障） |
| 10 | 未知异常 | `GatewayErrorWebExceptionHandler` | `500` | `5000` | 视情况 | 否 |

顺序为什么这样排：**能在入口判定的绝不发给下游**（1–6），更便宜且不污染下游；只有「已经发出请求」之后的失败
（7–8）才进熔断统计。这也就解释了第 4/6 行为什么要「短路写出」而不是抛异常——抛异常会被 `CircuitBreaker`
视为下游失败并转成 fallback，把 401 报成 503。

### 5.4 熔断与超时的两条出口（同业务码、不同状态码）

```text
                     ┌─ 异常冒泡 ──▶ GatewayErrorWebExceptionHandler ──▶ 504 + 5002（不带降级头）
 TimeoutFilter 超时 ─┤
                     └─ 先被 CircuitBreaker 捕获 ──▶ forward:/gateway-fallback ──▶ 504 + 5002（不带降级头）

 CircuitBreaker 打开 / 无实例 / 连接失败 ──▶ forward:/gateway-fallback ──▶ 503 + 5002 + X-Gateway-Fallback: true
```

四条设计要点：① **同一个「什么算超时」判据**——错误处理器与回退端点共用
`GatewayErrorWebExceptionHandler#isTimeout`（判 `TimeoutException`），避免两条链路各写一套而漂移；
② **回退端点必须区分两种失败**——它从 `ServerWebExchangeUtils.CIRCUITBREAKER_EXECUTION_EXCEPTION_ATTR` 取
熔断捕获的原始异常，取不到即说明不是网关内部 forward，直接 `404 + 3006`（外部直访不得伪造「降级」响应）；
③ **降级标记头只在真降级时出现**——`X-Gateway-Fallback: true` 只加在 `503`（通道挂）上，`504`（通道慢）不带，
否则运维无法用该头区分两类告警；④ **fallback 不走路由**，由 Controller 直接处理，不在 `paths` 也不对外可达（§6.5）。

### 5.5 依赖不可用：fail-closed 链路

```text
请求 ──▶ JwtAuthFilter ──▶ Redis 查 revoked:jti:{jti}
                             ├─ 正常 ──▶ 继续（未命中吊销）
                             └─ 超时 / 连接失败 ──▶ GatewayUnavailableException ──▶ 503 + 5003（自己写出）

/gateway/health ──▶ Redis PING（上限 500ms）──▶ 失败 ──▶ HTTP 503 + status=DOWN ──▶ LB 摘除该实例
```

两个容易误解的点：① 网关**不缓存**吊销结论——吊销的时效性比一次 Redis 查询的成本重要；
② 摘除是**实例级**的（`/gateway/health` 503），不是「把某个路由摘掉」，因为 Redis 是所有路由的共用依赖。

### 5.6 运维与排障链路

| 场景 | 动作 | 预期 |
|---|---|---|
| 实例存活判定 | LB 探 `/gateway/health` | `200` + `status=UP` + `redis=up`；Redis 故障 → `503` + `status=DOWN` 并被摘除 |
| 开发无 Redis | `gateway.store=memory` | `200` + `redis=memory`（内存兜底，仅开发 / 测试，§7.4） |
| 核对路由与就绪 | 运维探 `/gateway/routes` | 8 条路由的 `id` / `order` / `uri`（脱敏）/ `predicates` / `timeout` / `weight` / `ready` |
| 非内网来源探测运维接口 | 任意来源探 `/gateway/**` | `404 + 3006`（不暴露接口存在性） |
| 定位单次请求 | 拿响应头 `X-Request-Id` 串日志 | 网关与下游共享同一 traceId（客户端可传入，须匹配 `[A-Za-z0-9._-]{1,64}`） |

### 5.7 链路与契约的交界

业务路径的错误形态**不在契约 `paths` 里逐条声明**，而由根级扩展 `x-gateway-errors` 统一给出
（每项同时含 `status` 与 `code`，供脚本断言）。原因：OpenAPI 3.0 没有「任意路径」的标准表达，硬造通配 path
会污染生成物与各服务契约台账。分工是：**本文写「什么情况下返回什么」（§5.3 判定顺序），契约写「错误响应的形状」**
（`status` + `code` + Envelope），两边都不复制对方的字段表。

---

## 6. 接口契约

### 6.1 本章口径：标题不变，正文换成网关侧等价内容

网关**没有前端业务接口**：业务路径 `/api/v1/{svc}/**` 由 `RewritePath` 动态转发，OpenAPI 3.0 没有「任意路径」的
标准表达，硬造通配 path 会污染生成物与各服务契约台账（契约 `info.description` 已写明）。因此本章按 14 号规范
§3.2「同一章名下换口径」处理，写三件事：网关自身 operation 的清单与交付状态（§6.2）、转发口径（§6.3）、
错误形态（§6.4）。**标题保持「接口契约」不改名**——改成「路由与限流」会让门禁按缺章报红，且跨服务无法逐章对照。

### 6.2 网关自身的 operation 清单（逐条标注交付状态）

来源：`services/gateway/docs/openapi.yaml` 顶层 `paths`。两条都是运维接口，均只在内网可达。

| # | operationId | 方法与路径 | 用途 | 交付状态 | 契约位置 |
|---|---|---|---|---|---|
| 1 | `gatewayHealth` | GET /gateway/health | 实例存活 + Redis 依赖连通性；`503` 供 LB 摘除实例 | **已交付**（`GatewayOpsController#health`） | 顶层 `paths` |
| 2 | `gatewayRoutes` | GET /gateway/routes | 路由表摘要：`id` / `order` / `uri`（脱敏）/ `predicates` / `timeout` / `weight` / `ready` | **已交付**（`GatewayOpsController#routes`） | 顶层 `paths` |

三条边界说明：① 两条均 `security: []`（不参与业务鉴权），访问控制改由来源网段判定，非内网来源 `404 + 3006`——
**用 404 而不是 403**，避免暴露接口存在性；② 成功与降级响应体沿用裸 schema（`HealthResult` / `RouteListResult`），
错误响应（含非内网来源 404）走 `_common` 的 Envelope——「成功裸 schema / 错误 Envelope」是**有意**的：运维脚本按
字段取值比按信封解包更稳，而错误路径必须与平台统一错误口径一致；③ `/gateway-fallback` **不在契约里**（只接受熔断
内部 forward，外部直访 `404 + 3006`），业务路径也不在契约里（§6.1）。

### 6.3 转发口径（前端路径 → 下游形态）

8 条路由的完整形状见 §2.4；这里给「契约视角」的对照：前端契约写 `/api/v1/{svc}/...`，下游服务契约写
`/{svc}/...`，中间差的这一段由网关补齐。

| 前端路径形态 | 重写后（下游收到） | 目标 | 路由超时 | `ready` | 交付状态 |
|---|---|---|---|---|---|
| `/api/v1/acc/**` | `/acc/**` | acc | `1000`ms | `true` | 已交付 |
| `/api/v1/assist/**` | `/assist/**` | assist | `5000`ms | `true` | 已交付（AI 档） |
| `/api/v1/aicore/**` | `/aicore/**` | aicore | `5000`ms | `true` | 已交付（AI 档） |
| `/api/v1/cred/**` | `/cred/**` | cred | `1000`ms | `true` | 已交付 |
| `/api/v1/delivery/**` | `/delivery/**` | delivery | `1000`ms | `true` | 已交付（内部端点不可达） |
| `/api/v1/prod/**` | `/prod/**` | prod | `1000`ms | `true` | 已交付 |
| `/api/v1/trade/**` | `/trade/**` | trade | `3000`ms | `true` | 已交付（交易档） |
| `/api/v1/profile/**` | `/profile/**` | profile | `1000`ms | `true` | 已交付（内部端点不可达） |

三条契约层补充：**路径参数与查询串原样透传**（`/api/v1/trade/orders/{orderId}` → `/trade/orders/{orderId}`，
网关不改参数、不校验业务 ID 形态）；**请求体原样透传**（字段级校验是服务侧契约的职责）；
**未接入前缀不配路由**（`/api/v1/settle/**` 当前无路由，`application.yml` 内为注释保留位，命中 `404 + 3006`，
不经任何实例——所以它不构成「契约已声明但网关未接」的缺口，而是服务本身未启用）。

**路径级超时例外**：上表「路由超时」是路由 `metadata.timeout`；`/api/v1/prod/items/recommended` 另由
`gateway.path-timeouts` 覆盖为 `5000`ms，该路径所在 `prod` 路由的其它路径仍为 `1000`ms。

### 6.4 错误形态矩阵（业务路径，`x-gateway-errors` 口径）

| HTTP | 业务码 | 触发 | `X-Gateway-Fallback` |
|---|---|---|---|
| `401` | `2001` | 缺 Bearer / 验签失败 / 过期 / 有效期超上限 / 已吊销 / 缺 `sub` | 否 |
| `404` | `3006` | 路由不存在 / 内部接口前缀 / 路径混淆 / 回退端点被直访 / 运维接口非内网来源 | 否 |
| `429` | `2004` | 任一级限流桶超限 | 否 |
| `504` | `5002` | 下游等待超时（异常冒泡与熔断 fallback 两条链路同口径） | 否（这是「通道慢」） |
| `503` | `5002` | 熔断打开 / 无可用实例 / 连接失败 | 是（`true`） |
| `503` | `5003` | 网关自身依赖不可用（Redis 吊销名单或限流存储 fail-closed） | 否 |
| `500` | `5000` | 未知异常兜底；框架 `ResponseStatusException` 的 4xx 归 `5000`、5xx 归 `5002` | 否 |

业务码取值必须落在 `_common` 的 `GatewayErrorCode` 内（本文不复述其定义，避免与公共契约出现第二套口径）。
**`2002`（越权）不由网关产生**——它来自下游服务，网关原样透传；把它算进网关错误矩阵是常见的口径混淆。

### 6.5 运维接口与回退端点的访问控制

| 端点 | 谁能访问 | 拒绝方式 | 说明 |
|---|---|---|---|
| `/gateway/health` | 内网来源（缺省回环 + `10/8` + `172.16/12` + `192.168/16`） | `404 + 3006`（Envelope） | 供 LB 摘除实例；`503` 表示依赖 DOWN |
| `/gateway/routes` | 同上 | 同上 | 运维核对路由与 `ready`；`uri` 账号口令一律脱敏 |
| `/gateway-fallback` | **仅网关内部 forward** | `404 + 3006` | 判据：不携带熔断异常属性即视为外部直访 |
| `/actuator/health`、`/actuator/prometheus` | 由部署网络决定（**网关不拦**） | 无 | 已知缺口：网段白名单只作用于 `GatewayOpsController`，actuator 由 Spring Boot 端点链路直接响应（§11.7 / §13.1 G-5） |

最后一行必须写清，否则会被误解成「网关自己保护了 actuator」：生产口径依赖「入口 Nginx 不暴露 `/actuator` 前缀」
这条网络层约束（§10.4）。

### 6.6 契约与实现的一致性核对

| 核对项 | 结论 | 怎么核对 |
|---|---|---|
| 契约 `paths` 内 operation 均有实现 | 是（= `GatewayOpsController` 的两个 `@GetMapping`） | 对读契约与控制器 |
| 契约未声明的对外端点 | 仅 `/gateway-fallback`（内部 forward 专用，故意不收录） | `GatewayFallbackController#PATH` |
| 路由表与路径口径 | 一致：`/api/v1/{svc}/**`，8 条 | `application.yml` vs §2.4 |
| 错误码与 `_common` 一致 | 一致：只用 `GatewayErrorCode` 内的取值 | `error/*` 的 `ErrorCode` 引用 |

---

## 7. 数据与存储

> 裁剪说明：本服务不持有关系库，无表、无分片、无跨库事务，故本章不设存储设计内容（依据 14 号规范 §3.2 对「无库网关」的裁剪口径）。
> 替代读法：网关确实**读写** Redis（吊销名单与限流计数），键规范与生命周期见 §7.2、事务边界见 §7.3；Redis 拓扑与连接参数见 §10；
> `/gateway/health` 的 `redis` 字段是这套状态的唯一对外观测面（§11.2）。

### 7.1 结论：无关系库，也没有「待补的表」

- 无业务库、无 ORM、无迁移脚本、无 `docs/er.md`（`services/gateway/docs/` 下只有 `README.md` / `openapi.yaml` / 本文）。
- 无业务数据落盘：不存订单、不存用户、不存流水；读写的对象只有两类短生命周期标记（吊销、限流计数）。
- 所以「库表 → 不适用，见裁剪说明」是**结构性结论**，不是「暂未编写」。若将来引入任何持久化，必须同时补
  `docs/er.md` 与本文 §7，而不是只改本文。

### 7.2 网关实际持有的非关系状态（Redis 键规范）

| 键形态 | 语义 | 写入方 | 读取方 | 生命周期 |
|---|---|---|---|---|
| `revoked:jti:{jti}` | 某个短 token 已被吊销 | **ACC**（登出 / 刷新重用检测） | 网关（`RedisRevocationStore`） | 由写入方设为该短 token 的**剩余有效期**，到期自动消失 |
| `rl:ip:{ip}` | IP 级固定窗口计数 | 网关 | 网关 | 窗口 `1s` |
| `rl:acc:{tier}:{sub}` | 账号级固定窗口计数（按档位分桶） | 网关 | 网关 | 读 / 写 / 资金 `1s`，AI `60s` |
| `rl:api:{tier}:{method}:{svcPath}` | 接口级固定窗口计数 | 网关 | 网关 | 同上；**AI 档不写此键** |

四条键设计结论：① **写方与读方分离**——`revoked:*` 只由 ACC 写、网关只读，网关不删不改不续期（它没有语义去判断
「该不该解封」），因此两侧必须同一 Redis 实例（§10.4），否则登出 / 踢人静默失效；② **接口桶路径段必须归一**——
`svcPath` 剥离 `/api/v1/{svc}` 前缀，并把纯数字 / UUID / 长十六进制段归一为 `{id}`，不归一则 `/acc/orders/1..N`
各自成桶，换个 ID 就绕过接口级限流；③ **AI 档有意只到账号级**——阈值 `10/min/账号`，若再加「全局接口桶」，
多账号正常流量会互相挤占，把「按账号强限」变成「按接口误伤」；④ **计数键不设长 TTL**——窗口计数依赖固定窗口
过期自然回收，不额外做清理任务（清理任务本身会成为新故障点）。

### 7.3 事务边界

| 场景 | 边界 | 说明 |
|---|---|---|
| 限流「读计数 + 判超限 + 自增」 | **单条 Lua 脚本内原子完成**（`lua/rate-limit.lua`，`EVAL`） | 三次往返会引入竞态：高并发下会「都读到未超限、都放行」而超发。原子性是正确性前提，不是优化 |
| 三级桶判定 | **跨桶无事务**：IP → 账号 → 接口依次判定，任一失败即拒 | 三级桶是「与」关系，不需跨键原子；部分桶已计数而请求被拒是**可接受的**（宁可少放行） |
| 吊销查询 | 单键读，无事务 | 网关不缓存结论（时效性优先于一次 RTT） |
| 网关自身 | 无本地事务、无状态 | 重启后唯一残留是 Redis 短 TTL 键，且都能自愈 |

一句话：**网关只有「单键原子」这一种一致性诉求**——这也是它不需要关系库的根本原因。

### 7.4 `memory` 模式的边界（开发兜底，不是降级方案）

| 项 | `store=redis`（生产） | `store=memory`（开发 / 测试） |
|---|---|---|
| 吊销名单 | `RedisRevocationStore`（跨实例共享） | `InMemoryRevocationStore`（进程内，重启即失、**多实例不共享**） |
| 限流计数 | `RedisLuaRateLimiter`（共享 + 原子） | `InMemoryRateLimiter`（进程内） |
| `/gateway/health` 的 `redis` | `up` / `down` | `memory`（整体仍 `UP`） |
| JWT 密钥校验 | **必需**，为空即启动失败 | 允许为空（仅开发 / 测试） |

风险必须写明：memory 模式在**多实例**下让吊销与限流各自为政（实例 A 不知道实例 B 的吊销），
只能出现在「单实例 + 开发」组合里。把它当生产降级方案，等于把唯一鉴权点的吊销能力关掉。

### 7.5 替代读法小结

想了解「网关存了什么」，按三处读即可、不需要翻库表：**§7.2 键规范**（有什么、谁写谁读、活多久）→
**§10.4 Redis 拓扑红线**（部署必须满足什么）→ **§11.2 `/gateway/health`**（运行时怎么观测）。

---

## 8. 横切机制

### 8.1 入口净化（`RequestSanitizerFilter`，order -20）

| 动作 | 规则 | 结果 |
|---|---|---|
| 剥离伪造身份头 | **无条件**删除 `X-User-Id` / `X-User-Role` / `X-User-Mfa` / `X-User-Jti`——不看是否白名单、不看是否命中路由 | 删除后继续（不报错） |
| 路径规范化 | 拒绝：非 `/` 开头；中间空段（`//`）；`.` / `..` 段；百分号解码后含 `/` 或 `\`；非法 / 不完整百分号编码 | `404 + 3006` |
| 尾部斜杠 | 归一（`/acc/me/` 与 `/acc/me` 同义） | 继续 |

为什么「无条件」是硬要求：白名单路径（注册、登录）不验签，若净化只在验签分支里做，客户端就能在注册请求上带
`X-User-Id` 直达服务；未命中路由的请求同理（服务侧可能被直连）。

### 8.2 统一鉴权链（唯一鉴权点）

```text
① TLS 终结（Nginx） → ② 云 WAF → ③ 入口净化 → ④ 验签（HS256 硬校验 alg）
   → ⑤ 吊销查询 revoked:jti:{jti} → ⑥ 注入 X-User-Id/Role/Mfa/Jti → ⑦ 服务内越权校验（2002）
```

| 环节 | 规则 | 失败口径 |
|---|---|---|
| 白名单 | 按**改写前原始路径 + 段边界**匹配；白名单请求同样过净化与 IP 限流，**不获限流豁免** | — |
| 令牌 | 只认 `Authorization: Bearer`；Cookie 原样透传、**不读不写不解析** | 仅带 Cookie → `401 + 2001` |
| 验签 | HS256；`alg` 必须 `HS256`；`exp` 存在且严格未过期；`exp ≤ now + maxTtl + skew`；`sub` 非空非空白 | `401 + 2001` |
| 吊销 | `jti` 存在则查 `revoked:jti:{jti}`，命中即拒 | `401 + 2001`（日志记 `reason=Token 已吊销`） |
| 注入 | 先删旧头再写新头（纵深防御）；`X-User-Mfa` 恒写（缺省 `false`） | — |
| 依赖故障 | 吊销存储不可用 | `503 + 5003`（自己写出，不让异常冒泡） |

白名单条目（`gateway.auth.whitelist`）：人机验证 `/api/v1/acc/captcha`、注册 `/api/v1/acc/register`、
实名状态 `/api/v1/acc/realname/status`、登录 `/api/v1/acc/auth/login`、换发 `/api/v1/acc/auth/refresh`、
小程序会话 `/api/v1/acc/auth/miniprogram`。**登出刻意不在白名单**：登出需有效短 token 或有效长 token Cookie 才能执行，
白名单化只会削弱保护——这条是评审最常被质疑的取舍，理由是「登出本身不是无凭据操作」。

### 8.3 三级限流（`RateLimitFilter`，order 10）

| 档位 | 判定条件（按**改写前**路径 + 方法） | 说明 |
|---|---|---|
| `AI` | 路径以 `/api/v1/assist` 或 `/api/v1/aicore` 开头 | 优先级最高；**只做 IP + 账号级**，不做接口级 |
| `FUNDS` | 路径以 `/api/v1/settle` 或 `/api/v1/acc/funds` 开头 | 资金链路独立桶，不被其他流量挤占 |
| `WRITE` | 方法为 `POST` / `PUT` / `PATCH` / `DELETE` | — |
| `READ` | 其余 | 缺省档 |

| 级 | 键 | 容量 / 窗口 | 生效条件 |
|---|---|---|---|
| IP | `rl:ip:{ip}` | `200` / `1s` | **所有请求**（含白名单、含未鉴权） |
| 账号 | `rl:acc:{tier}:{sub}` | 读 `1000`/`1s`、写 `100`/`1s`、AI `10`/`60s`、资金 `100`/`1s` | 仅当已注入 `X-User-Id`（验签通过） |
| 接口 | `rl:api:{tier}:{method}:{svcPath}` | 同档位容量 | 有身份头且**非 AI 档** |

三条实现口径：① **客户端 IP 的信任边界**——`trust-forwarded-for=true`（缺省）时取 `X-Forwarded-For` **最右侧**
一段（入口 Nginx 把真实地址追加到链尾，客户端伪造条目只留在左侧），网关可被内网直连的场景必须置 `false`
（改用 TCP 对端地址），否则伪造 XFF 即可绕过 IP 限流；② **默认方向是「少放行」**——任一级超限即拒整体请求，
不存在「某一级降级为只记日志」的分支；③ **限流顺序在鉴权之后**——账号桶的键依赖已验签身份，提前会让未认证流量
按别人账号消耗配额。

### 8.4 超时与熔断

| 机制 | 参数 / 落点 | 值 | 失败形态 |
|---|---|---|---|
| 路由级超时 | `metadata.timeout`（每路由） | 内部服务 `1000`ms / 交易 `3000`ms / AI `5000`ms | `504 + 5002` |
| 路径级超时覆盖 | `gateway.path-timeouts`（入口原始路径精确匹配，命中优先） | 当前仅 `/api/v1/prod/items/recommended` = `5000`ms | `504 + 5002` |
| 超时缺省 | `GatewayProperties.DEFAULT_TIMEOUT_MS` | `1000`ms | 同上 |
| 非法超时值 | 路由 metadata 非数字 / `0` / 负数 → 回退缺省（打 WARN）；路径覆盖项路径非法或超时非正数 → 忽略该项（打 WARN） | 回退 `1000`ms / 继续走路由档位 | 同上 |
| 熔断窗口 | `slidingWindowType` / `slidingWindowSize` | `TIME_BASED` / `10`（秒） | — |
| 熔断阈值 | `failureRateThreshold` | `50`（%） | 打开 |
| 最小调用数 | `minimumNumberOfCalls` | `4`（必须显式配置：R4J 缺省 100，低流量下将永不熔断） | — |
| 打开驻留 | `waitDurationInOpenState` | `12s` | 期间快速失败 |
| 半开试探 | `permittedNumberOfCallsInHalfOpenState` | `5` | 试探失败即重新打开 |
| 健康指示器 | `registerHealthIndicator` | `false`（熔断状态不进 `/actuator/health`） | — |

三条语义约束：**客户端错误不参与熔断统计**（`401` / `404` / `429` 由过滤器直接写出响应，不抛异常；否则「有人扫路径」
就能把熔断打开）；**超时与熔断共用业务码但状态码不同**（`504` vs `503`，客户端与运维据状态码区分「通道慢」与「通道挂」）；
**熔断实例必须按路由命名**（8 条各一个，共用实例会让一个慢后端拖垮全部路由）。

### 8.5 traceId 注入与透传（`TraceIdFilter`，order -10）

| 项 | 口径 |
|---|---|
| 头名 | `X-Request-Id`（读取口径复用 `_common` 的 `TraceId#HEADER_NAME`，与 ACC 同源） |
| 采纳条件 | 客户端值必须匹配 `[A-Za-z0-9._-]{1,64}`；不合规 → UUID 重新生成（防日志 / 链路投毒） |
| 生成职责 | **唯一生成点在本服务**（缺失或非法时才生成）；下游只沿用不生成 |
| 回写 | 请求头注入 + 响应头回写（含错误响应与熔断回退响应） |
| 唯一读取口径 | `TraceIdFilter#resolve(exchange)`；错误写出器、回退端点、运维接口 404 都调它（§3.3 第 4 条例外） |
| 跨协议 | MQ header 透传约定留给 SkyWalking / OTel 侧（本服务未接入 APM，§13.1 G-4） |

### 8.6 统一 Envelope 与错误码

| 场景 | 谁写响应 | 响应体 |
|---|---|---|
| 过滤器可判定的客户端错误（`401` / `404` / `429`） | `EnvelopeResponses`（短路写出，不抛异常） | `_common` 的 Envelope |
| 其余异常（超时 / 连接失败 / 依赖不可用 / 未知） | `GatewayErrorWebExceptionHandler`（order -1，替代默认 whitelabel） | 同上 |
| 熔断回退 | `GatewayFallbackController` | 同上（`ErrorResponse.of` 构造） |
| 运维接口成功 / 降级 | `GatewayOpsController` | 裸 schema（`HealthResult` / `RouteListResult`） |
| 运维接口错误（含非内网来源） | `GatewayOpsController` | `_common` 的 Envelope |

构造入口统一走 `_common` 的 `ErrorResponse`（不各写一份硬编码 JSON），序列化失败兜底也走公共实现。
**响应体形状不在本文复述**，见 `services/_common/openapi.yaml` 与 `docs/联调口径/contract.md` 的 `C-01`。

### 8.7 灰度分流（现状与缺口）

| 阶段 | 机制 | 现状 |
|---|---|---|
| M1 初期 | 入口 Nginx 按 header / cookie / IP / 百分比分流 | 已在入口侧；网关不参与 |
| 网关侧 | `metadata.weight`（8 条均为 `100`） | **仅键位预留**：只是元数据，未接入权重路由 / `Weight` 谓词 |
| M2 | K8s 金丝雀（5%~10% 起步，指标劣化自动切回） | 未开始 |

必须写清：`metadata.weight` 存在会让人误以为「网关已支持按权重灰度」。实际是键位预留，灰度决策在入口层——
把它当已实现能力去设计灰度方案会落空（§13.1 G-6）。

### 8.8 网关不承载的横切（明确回指）

| 横切 | 归属 | 回指 |
|---|---|---|
| 幂等（`Idempotency-Key`） | 各写侧服务 | 网关不做去重、不缓存响应 |
| 事务与一致性 | 各业务服务 | 网关无本地事务（§7.3） |
| 数据脱敏与分级 | 各业务服务（R-03 判定） | §1.5 划界 |
| 审计留痕 | 各业务服务 + 平台审计 | 网关只记安全事件日志（§11.4），不承担业务审计 |
| 响应缓存 | 各业务服务 | 网关不缓存下游响应——缓存会让「唯一鉴权点」变成「唯一越权缓存点」 |

---

## 9. 非功能与容量

### 9.1 定档参数总表（读自 `application.yml` 与代码常量，不是估计值）

| 类别 | 参数 | 定档值 | 落点 |
|---|---|---|---|
| 超时 | 内部服务档 / 交易档 / AI 档 | `1000` / `3000` / `5000` ms | `metadata.timeout` |
| 超时 | 路径级覆盖 | `/api/v1/prod/items/recommended` = `5000`ms（其它路径不覆盖） | `gateway.path-timeouts` |
| 超时 | 缺省与非法值回退 | `1000`ms | `GatewayProperties.DEFAULT_TIMEOUT_MS` |
| 限流 | IP / 账号读 / 账号写 / 账号 AI / 资金 | `200`/`1s`、`1000`/`1s`、`100`/`1s`、`10`/`60s`、`100`/`1s` | `gateway.rate-limit.*` |
| 熔断 | 窗口 / 阈值 / 最小调用 / 打开驻留 / 半开试探 | `10s` / `50%` / `4` / `12s` / `5` | `resilience4j.circuitbreaker.configs.default` |
| 令牌 | 短 token 上限 / 时钟容差 | `15m` / `60s` | `gateway.auth.*` |
| Redis | 命令超时 / 连接超时 | `2000`ms / `1000`ms | `spring.data.redis.*` |
| 运维 | Redis PING 上限 | `500`ms | `GatewayOpsController.PING_TIMEOUT` |

这些是**配置事实**，改动必须同 PR 更新本表与 §8.3 / §8.4。表中没有任何一项是实测值。

### 9.2 线程与并发模型

| 项 | 结论 | 影响 |
|---|---|---|
| 运行时 | WebFlux（Reactor + Netty），事件循环线程 | 处理器内**不得**阻塞（JDBC、`Thread.sleep`、同步 HTTP）；一处阻塞会拖慢同一 event loop 上的所有请求 |
| 现状 | 过滤器链内只有 Redis 反应式调用与内存判定，无阻塞点 | 符合；新增过滤器若需外部调用必须用反应式客户端 |
| Redis 客户端 | Lettuce（共享连接 + 反应式模板） | 连接数少，但每次鉴权 / 限流都有网络往返（§9.5） |
| 进程状态 | 无状态：无本地会话、无本地缓存、不写文件（除日志） | 可水平扩实例、可随意重启 |
| 实例数 | 双实例起步（M1），M2 多实例全量 | 单实例故障由 LB 摘除，不靠「Nginx 直连单体」降级（§1.4） |

### 9.3 可用性目标与冗余

| 项 | 口径 | 出处 |
|---|---|---|
| 可用性等级 | L1（目标 ≥99.95%），靠双实例冗余 + 快速摘除达成 | `services/gateway/docs/README.md` §4.2 |
| 单实例故障 | LB 探 `/gateway/health` 失败 → 摘除，另一实例承接 | §5.6 |
| 全部实例不可用 | 入口快速失败 `503`，**不提供无鉴权降级路径** | `README.md` §3.7 |
| 容灾 | 同城双活 + 异地灾备（平台基线） | `README.md` §4.1 |

「不降级」是**安全取舍而非可用性缺陷**：可用性靠冗余与快速失败，不靠放弃鉴权。这条口径必须在评审时说明，
否则会被误读为「网关没有降级方案」。

### 9.4 容量结论：待补充

- **待补充**：仓库内没有网关链路的吞吐 / 延迟实测记录（`BASELINE.md` 记的是构建与测试基线，不是压测结果）。
  按 14 号规范 §五 第 6 条，此处不填估计值。
- 可确定的只是**结构性结论**（不依赖实测）：① 无状态，容量随实例数线性扩展；② 每受保护请求固定成本 =
  一次 Redis 吊销查询 + 至多三次限流计数（`EVAL`）；③ AI 档只有两次计数（无接口桶）；④ 白名单请求只有一次 IP 计数。
- 压测入口已具备（`deploy/downstream-stub.cjs` + `deploy/docker-compose.yml` 可构造「有入口、有下游」的完整链路），
  但**目前没有据此产出的报告**。

### 9.5 已知的性能敏感点（结论级，不含数字）

| # | 敏感点 | 为什么敏感 | 缓解现状 |
|---|---|---|---|
| 1 | 每请求同步查吊销名单 | 所有受保护请求多一次 Redis RTT | 无缓存（有意：吊销时效优先），依赖 Redis 低延迟 |
| 2 | 三级限流最多三次 `EVAL` | 高并发下 Redis 成为热点 | 单脚本原子完成（避免三次往返 + 竞态）；资金独立桶避免被挤占 |
| 3 | AI 档 5s 超时 | 慢请求长期占用连接 | 由熔断按路由隔离，不让 AI 拖垮 Java 域 |
| 4 | 超时判定在过滤器内 | 超时后要确保资源释放 | Reactor `.timeout(...)` 自带取消语义；下游失败交给熔断统计 |

### 9.6 基线数字的出处

本文不写任何基线数字（覆盖率、用例数、构建耗时）。质量门槛与最近一次执行记录一律读 `BASELINE.md`；
构建期硬门槛写在 `pom.xml`（行 ≥80%、分支 ≥75%），本文只引用门槛口径（§12.4）。

---

## 10. 配置与部署

### 10.1 配置键分组（只写语义与约束；取值见 §9.1 与登记表）

| 分组 | 键 | 语义 | 约束 |
|---|---|---|---|
| 运行 | `server.port` | 监听端口 | `8081`（`E-09` 端口分配表） |
| 存储模式 | `gateway.store` | `redis`（生产）/ `memory`（开发兜底） | 生产必须 `redis`；`memory` 多实例失去吊销共享（§7.4） |
| 鉴权 | `gateway.auth.jwt-secret` | HS256 签名密钥 | `E-05`；env / KMS 注入，**密钥不出网关**；REDIS 模式为空即启动失败 |
| 鉴权 | `gateway.auth.access-token-max-ttl` / `clock-skew` | 令牌有效期上限 / 时钟容差 | 容差**只放宽上限**，过期判定仍严格 |
| 鉴权 | `gateway.auth.whitelist` | 免鉴权前缀（段边界匹配） | §8.2 六条；登出不在其中 |
| 拦截 | `gateway.internal-paths` | 内部接口前缀 | §2.5 十条；新增内部接口必须同 PR 登记 |
| 限流 | `gateway.rate-limit.{ip,read,write,ai,funds}` | 五档容量 / 窗口 | §9.1 |
| 限流 | `gateway.rate-limit.trust-forwarded-for` | 是否信任 XFF 链尾 | 只有可信代理前置时 `true`；内网可直连场景必须 `false` |
| 路由 | `spring.cloud.gateway.server.webflux.routes` | 8 条路由（含 `metadata.timeout/weight/ready`） | 目标由 `GATEWAY_*_URI` 逐条覆盖 |
| 超时 | `gateway.path-timeouts` | 入口路径精确覆盖列表（每项 `path` + `timeout-ms`） | 命中优先于路由 `metadata.timeout`；当前仅推荐路径 `5000`ms；非法项 WARN 忽略 |
| 熔断 | `resilience4j.circuitbreaker.configs.default.*` | R4J 参数 | `minimumNumberOfCalls` 必须显式配置 |
| Redis | `spring.data.redis.{host,port,username,password,timeout,connect-timeout}` | 连接与超时 | 必须与 ACC 指向**同一实例** |
| 运维 | `gateway.ops.allowed-networks` | 运维接口允许的来源网段 | 留空 = 不限制（由网络层保证）；缺省为回环 + 私有网段 |
| 观测 | `management.endpoints.web.exposure.include` | 暴露的 actuator 端点 | 当前 `health,prometheus` |
| 观测 | `management.endpoint.health.show-details` | 健康明细 | `never`（不对外暴露依赖明细） |
| 标识 | `gateway.version` / `gateway.instance-id` | `/gateway/health` 回显 | 双实例部署时用于区分实例 |

### 10.2 环境变量与唯一出处

| 变量（语义） | 登记 | 说明 |
|---|---|---|
| `GATEWAY_ACC_URI` | `E-04` | acc 路由目标；缺省指向本机 `8080` |
| `GATEWAY_JWT_SECRET` | `E-05` | 签名密钥；生产 KMS 注入 |
| `GATEWAY_STORE` | `E-06` | 存储模式；生产 `redis` |
| `GATEWAY_CRED_URI` / `_ASSIST_URI` / `_AICORE_URI` / `_DELIVERY_URI` / `_PROD_URI` / `_TRADE_URI` / `_PROFILE_URI` | `E-31` | 其余 7 条路由目标 |
| 端口 `8081`、Redis `6379` | `E-09` | 端口分配表；`18081` 只是双进程演练的第二实例，**不是缺省端口** |

本文不抄变量的具体取值（地址、密钥占位、端口组合），一律以 `docs/联调口径/env.md` 与
`services/gateway/.env.example` 为准。意义很实际：换环境时只改一处，文档不会成为第三个会过期的口径来源。

### 10.3 启动校验与 fail-fast

| 校验 | 行为 | 为什么 fail-fast |
|---|---|---|
| REDIS 模式 + `jwt-secret` 为空 | 抛 `IllegalStateException`，**拒绝启动** | 「无密钥也能起」会表现为「所有请求 401」，比起不来更难排查，也更危险（有人可能顺手关掉鉴权） |
| 限流 Lua 脚本缺失 | 抛 `IllegalStateException`（`lua/rate-limit.lua` 读不到） | 没有脚本就没有原子限流，不能静默降级成内存计数 |
| 路由 `metadata.timeout` 非法 | 运行期回退 `1000`ms 并打 WARN | 不让一个配置错误导致某路由全量立即超时（可用性优先，但留痕） |

§3.5 的「记录绑定只允许唯一构造器」在这里再强调一次：它不是风格问题，而是「配置改了但不生效」的典型来源。

### 10.4 部署形态与启动顺序

| 项 | 结论 | 依据 |
|---|---|---|
| 产物 | 可执行 fat jar（`repackage`，主类 `GatewayApplication`） | `pom.xml` |
| 容器化 | `deploy/Dockerfile` + `deploy/docker-compose.yml`（含 Nginx 入口与 Redis） | `deploy/` |
| TLS 入口 | `deploy/nginx-gateway*.conf.example` / `docker-compose.tls.yml`（自签证书仅演练，不入库） | `deploy/README.md` §7 |
| 实例数 | 双实例起步，Nginx upstream 指向两实例 | `README.md` §3.7 |
| 启动顺序 | Redis → 网关 → 下游各服务 | 网关启动不依赖下游可达（静态路由），但 REDIS 模式下**依赖 Redis** 才能正常鉴权 / 限流 |
| 网络前提 | 网关仅接受入口 Nginx 访问；`/gateway/**` 与 `/actuator/**` 不对外暴露 | `README.md` §2 |
| **Redis 拓扑红线** | 网关与 ACC 必须指向**同一 Redis 实例**，ACC 侧生产必须 `acc.session.store=redis` | `deploy/README.md` §7.5 |

最后一条是**部署级红线**：两侧不同实例时，登出与「刷新重用整族吊销」都不会被网关看到，表现为「登出后旧 token
仍可用」——这是安全缺陷，不是配置不一致的小问题。

### 10.5 上线切换与回滚

| 阶段 | 动作 | 判据 |
|---|---|---|
| 切换前 | 按 `deploy/README.md` §3 验证清单逐项取证（鉴权 / 白名单 / 内部接口 / 路径混淆 / 限流 / 熔断 / 改写 / 运维接口） | 全绿才切 |
| 切换 | 入口 Nginx upstream 指向网关实例（一次性切换，不设双码过渡） | `C-01` 的统一信封口径要求一次性切换 |
| 回滚 | 无状态、无迁移：换回上一版 jar 并把入口指回；**没有数据回滚动作** | `deploy/README.md` §4 |
| 回滚残留 | Redis 上的限流计数与吊销标记自然过期（短 TTL），无需清理 | §7.2 |

---

## 11. 可观测与运维

### 11.1 本服务是唯一引入 actuator 与 micrometer 的服务

| 依赖 | 位置 | 作用 |
|---|---|---|
| `spring-boot-starter-actuator` | `services/gateway/pom.xml` 依赖段 | 提供 `/actuator/health` 与端点暴露机制 |
| `micrometer-registry-prometheus` | 同上 | 把 micrometer 指标以 Prometheus 文本格式暴露在 `/actuator/prometheus` |

这两个依赖**只在本服务的 `pom.xml` 里出现**：其余 8 个服务没有 actuator，因此它们的可观测章写的是「指标缺失 +
日志 / traceId 排障路径」，而本章可以写「有哪些端点、哪些指标族」——这是本服务与其余服务在可观测章上的**写法差异**
（14 号规范 §3.2 要求写明），避免读者以为 9 个服务都长这样。

### 11.2 端点清单（实际暴露的）

| 端点 | 用途 | 返回 | 谁用 |
|---|---|---|---|
| `/actuator/health` | 框架级健康检查 | `status`（`show-details: never`，不暴露依赖明细） | 容器 / K8s 探针 |
| `/actuator/prometheus` | Prometheus 抓取入口 | 指标文本（格式由 micrometer 决定） | Prometheus |
| `/gateway/health` | **业务级**健康检查（含 Redis 依赖状态） | `status` / `redis`（`up` / `down` / `memory`）/ `version` / `instanceId` | LB 摘除实例 |
| `/gateway/routes` | 路由表摘要 | 每条路由的 `id` / `order` / `uri`（脱敏）/ `predicates` / `timeout` / `weight` / `ready` | 运维核对 |

两个 health 的分工必须说清：`/actuator/health` 回答「进程活着吗」（框架级），`/gateway/health` 回答「这个实例
现在能不能接流量」（依赖级，Redis 不可用就 503 让 LB 摘除）。两者都 `200` 才是「能接」。

### 11.3 指标族：实际存在的与未实现的

必须分开写，否则会重演「文档写了面板、运维找不到指标」的老问题：

| 类别 | 现状 | 依据 |
|---|---|---|
| JVM / 进程 / 系统类指标 | **实际存在**：Actuator + micrometer 自动装配提供（内存、GC、线程、CPU 等），抓 `/actuator/prometheus` 即可见 | `pom.xml` 两依赖 + 端点暴露配置 |
| HTTP 服务器请求计时 | **实际存在**：由框架观测自动提供；标签集以抓取结果实际输出为准 | 同上 |
| 按路由的 QPS / P95 / 错误率 | **未实现（G-1）**：`src/main` 无任何 `MeterRegistry` / `Counter` / `Timer` 调用，不存在「按路由」维度的自定义指标 | `src/main` 检索结果 |
| 限流拒绝次数 | **未实现（G-1）**：只有 WARN 日志（`网关级限流拒绝 uri= tier= sub= ip=`），没有计数器 | `RateLimitFilter` |
| 熔断状态指标 | **未实现（G-2）**：`registerHealthIndicator: false`，且未引入 R4J 的 micrometer 绑定；熔断事件只有 WARN 日志 | `application.yml`、`GatewayFallbackController` |
| 告警规则 | **未配置（G-3）**：仓库内无 Prometheus 规则 / Alertmanager 配置；`deploy/README.md` §5 写的是「建议对 401 率 / 429 次数 / 503 / 504 设告警」，属目标口径 | 仓库内无对应文件 |
| 监控面板 / 截图 | **不存在**（本文不描述、不附图） | — |

一句话结论：**指标通道是通的（唯一通的），业务维度的指标是缺的**。两件事必须同时说——只写前者会让读者以为
「按路由 QPS 已经在看板上」，只写后者会掩盖「这是全平台唯一有指标端点的服务」这一事实。

### 11.4 日志事件清单

| 事件 | 级别 | 关键字段 | 代码位置 |
|---|---|---|---|
| 鉴权失败 | `WARN` | `uri`、`reason`（缺 Bearer / 验签失败或已过期 / Token 已吊销 / 缺 `sub`） | `JwtAuthFilter` |
| 吊销名单不可用 | `ERROR` | `uri` | `JwtAuthFilter` |
| 网关级限流拒绝 | `WARN` | `uri`、`tier`、`sub`、`ip` | `RateLimitFilter` |
| 限流存储不可用 | `ERROR` | `uri` | `RateLimitFilter` |
| 内部接口经网关访问被拒 | `WARN` | `uri` | `InternalPathGuardFilter` |
| 路由超时 / 熔断降级 | `WARN` | 固定文案（504+5002 / 503+5002） | `GatewayFallbackController` |
| 路由超时配置非法 | `WARN` | 路由 id、非法值、回退值 | `TimeoutFilter` |
| 运维接口拒绝非内网来源 | `WARN` | `ip`、`path` | `GatewayOpsController` |

日志口径三条：① **不记录 token 原文、不记录 Cookie**；② `401` 只记 `reason`，对外文案统一「未授权」；
③ 所有事件都携带 traceId（§11.5）。

### 11.5 traceId 排障路径

```text
客户端/入口 ── X-Request-Id ──▶ 网关（采纳或生成，回写响应头）
                                 ├─▶ 下游服务（同一头透传，服务日志沿用）
                                 └─▶ 网关自身日志（鉴权失败 / 限流 / 内部拦截 / 超时 / 熔断）
```

三步定位：① **拿 traceId**——取响应头 `X-Request-Id`；若无（连接层失败），按时间窗 + `uri` 在网关日志里找。
② **判「谁拒的」**——`鉴权失败 reason=…` → §8.2；`网关级限流拒绝 tier=…` → §8.3；`内部接口经网关访问被拒` → §2.5；
`路由超时` / `熔断降级` → §5.4。③ **判「是不是网关的问题」**——`503 + 5002`（带降级头）= 下游挂；
`504 + 5002` = 下游慢；`503 + 5003` = 网关的 Redis 挂了；`401 + 2001` = 令牌问题（先看 `reason`）；
`404 + 3006` = 路径 / 路由 / 内部前缀问题。这张对应表就是 §6.4，运维不必记两套。

### 11.6 运维操作手册（四件事）

| 操作 | 怎么做 | 判据 / 注意 |
|---|---|---|
| 摘除故障实例 | 让 `/gateway/health` 返回 503（Redis 不可用会自动如此），或直接在 LB 摘 | 不要用「全部重启」代替摘除：唯一入口全停即全站不可用 |
| 核对接入就绪 | 读 `/gateway/routes` 的 `ready` 与 `timeout` | 8 条均应为 `true`；某条变 `false` 说明配置回退到骨架期 |
| 核对转发目标 | 读 `/gateway/routes` 的 `uri`（已脱敏） | 账号口令不会输出；若 `uri` 指向网关自身端口即为配置错误 |
| 判定降级 vs 超时 | 看 HTTP 状态码与 `X-Gateway-Fallback` 头 | `503` + 头 = 熔断 / 无实例；`504` 无头 = 超时（§5.4） |

### 11.7 缺口与替代手段

| 能力 | 现状 | 替代手段 | 去向 |
|---|---|---|---|
| 按路由业务指标 | 缺失 | 用 `uri` 维度的框架 HTTP 指标近似 + 日志统计 | G-1 |
| 限流拒绝计数 | 缺失 | WARN 日志按 `tier` / `ip` 聚合 | G-1 |
| 熔断状态观测 | 缺失 | WARN 日志 + `X-Gateway-Fallback` 头计数 | G-2 |
| 告警规则 | 未配置 | 人工按 §6.4 的错误码分布巡检 | G-3 |
| 链路追踪（APM） | 未接入（pom 无 APM 依赖） | traceId 头 + 日志串链 | G-4 |
| actuator 的网段保护 | 无（网关不拦） | 入口 Nginx 不暴露 `/actuator` 前缀 | G-5 |

---

## 12. 测试与验收

### 12.1 测试分层

| 层 | 覆盖对象 | 代表测试类 | 依赖 |
|---|---|---|---|
| 单元 | 验签与令牌策略、claims 解析、限流分档与桶、路径规范化与段边界、错误映射、过滤器顺序、配置绑定、网段判定、URI 脱敏 | `JwtVerifierTest`、`ClaimsJsonTest`、`TierTest`、`RequestPathsTest`、`ErrorMappingTest`、`FilterOrderTest`、`GatewayPropertiesTest`、`NetworksTest` | 无 |
| 组件（Reactor） | 过滤器在真实 `ServerWebExchange` 上的行为：净化、traceId、鉴权、内部守卫、限流、超时 | `RequestSanitizerFilterTest`、`TraceIdFilterTest`、`JwtAuthFilterTest`、`InternalPathGuardFilterTest`、`RateLimitFilterTest`、`TimeoutFilterTest` | 无 |
| 集成（进程内） | 真实路由表 + 真实过滤器链 + wiremock 桩下游：改写、四头透传、401 / 404 / 504、按路由熔断实例、`/gateway/routes` 的 8 条与 `ready` | `GatewayImplementedServiceRoutesIntegrationTest`、`GatewayCircuitBreakerIntegrationTest`、`GatewayPreserveHostIntegrationTest`、`GatewayRouteTargetPortTest` | wiremock（测试依赖） |
| 存储模式 | `store=redis` 下的吊销与限流路径（含 fail-closed） | `GatewayRedisModeIntegrationTest`、`RedisLuaRateLimiterTest`、`LettuceGatewayRedisOpsTest` | Redis（或桩） |
| 运维端点 | `/gateway/health`（含 Redis DOWN → 503）、`/gateway/routes`、非内网来源 404、回退端点直访 404 | `GatewayOpsControllerTest`、`GatewayOpsControllerEdgeTest`、`GatewayFallbackControllerTest` | 无 |

### 12.2 覆盖范围结论（不写用例数）

- **已被测试锁定的契约型约束**：过滤器顺序、令牌策略四条校验、路径混淆变体全部 404、白名单段边界、
  8 条路由的改写与四头透传、按路由熔断实例与 504/503 分流、`/gateway/routes` 的 `ready` 读取。
- **为什么必须锁定**：它们都是「改一行配置就静默失效」的约束（顺序、白名单、熔断实例名、超时档位），
  没有用例就会以「功能看起来正常、安全边界已经破了」的形式回归。
- 测试数量、覆盖率与最近执行日期**不在本文**：以 `BASELINE.md` 台账为准。

### 12.3 未覆盖 / 弱覆盖（如实登记）

| 项 | 现状 | 风险 |
|---|---|---|
| 真实下游进程的端到端 | 集成测试用 wiremock 桩；真机联调记录见 `deploy/README.md` 与 `services/acc/deploy/drill/README.md`，不是自动化用例 | 桩与真实服务差异（Host 校验、超时行为）只能靠演练发现 |
| 多实例一致性 | 无自动化用例（需两实例 + 共享 Redis） | 「吊销跨实例生效」只能靠部署演练验证 |
| 压测 / 容量 | 无（§9.4） | 阈值是定档初值，未经标定 |
| 灰度权重 / Nacos | 无（机制未接入，§8.7） | — |

### 12.4 验收命令与门槛

| 目的 | 命令 | 预期 |
|---|---|---|
| 构建 + 单测 + 覆盖率门槛 | `mvn -f services/gateway/pom.xml verify` | 退出码 0；jacoco 行 ≥80% / 分支 ≥75%（实际值见 `BASELINE.md`） |
| 分层校验（接入层特例） | `node scripts/check-java-layering.mjs --service gateway` | 退出码 0；输出含 `violations=0` 与 `[skip] … 接入层特例` |
| 本文结构校验 | `node scripts/check-service-tech-docs.mjs` | 退出码 0；`gateway` 行章节齐备、自检命令与路径引用无 FAIL |

质量基线不写在本文：`BASELINE.md` 记每次执行的日期、OS、JDK、Maven、权限级别、用例数、退出码；门槛由 `pom.xml`
强制，**不达标即构建失败**——「覆盖率是否达标」不需要文档声明，跑一次 `verify` 即可判定。

---

## 13. 技术债与演进

### 13.1 缺口登记（按影响面排，不按发现顺序）

| # | 缺口 | 影响 | 去向 / 建议 |
|---|---|---|---|
| G-1 | **无自定义业务指标**：`src/main` 无 `MeterRegistry` 调用，「按路由 QPS / P95 / 错误率」与「限流拒绝次数」都没有计数器 | 只能用 `uri` 维度框架指标近似；限流只能靠日志聚合，无法设阈值告警 | 在 `RateLimitFilter` / `GatewayFallbackController` 打点（维度 route / tier / outcome），同批更新 §11.3 |
| G-2 | **熔断状态不可观测**：`registerHealthIndicator: false`，未引 R4J micrometer 绑定 | 熔断打开只能从 `X-Gateway-Fallback` 头与 WARN 日志间接发现 | 接入 `resilience4j-micrometer` 或在 fallback 端点计数 |
| G-3 | **告警规则未配置**：仓库内无 Prometheus 规则 / Alertmanager 配置 | 401 率突增、429 突增、503/504 无人自动告警 | 把 `deploy/README.md` §5 的「建议」落成规则文件并登记 |
| G-4 | **未接入 APM / 链路追踪**：pom 无 SkyWalking / OTel 依赖 | 跨服务排障只能靠 traceId 手工串日志；MQ 链路 traceId 透传未实现 | 选定 APM 后接入，并在 §8.5 补 MQ 头透传口径 |
| G-5 | **actuator 无网段保护**：`gateway.ops.allowed-networks` 只作用于 `ops/GatewayOpsController` | 若入口暴露 `/actuator`，指标与健康明细对外可见 | 入口侧不暴露该前缀（当前口径）；后续可加一条 actuator 守卫 Filter |
| G-6 | **灰度仅键位预留**：`metadata.weight` 8 条均为 `100`，未接权重路由 | 无法在网关侧按比例灰度 | M1 后期随 Nacos 一起做；期间不要在设计中假定「网关支持权重」 |
| G-7 | **静态路由，改目标需重启**：无 Nacos / 配置热更新 | 切换下游地址要重启（双实例可滚动，仍是运维动作） | M1 后期接 Nacos 服务发现 + 配置热更新 |
| G-8 | **Sentinel 未接入**：只有 R4J 网关级熔断，无链路级 / 热点参数限流 | 细粒度保护缺失 | M2 接入；届时 §8.3 / §8.4 要写清两套机制的优先级 |
| G-9 | **`settle` 路由为注释保留位**：无 `id: settle` | `/api/v1/settle/**` 命中 404（当前是**正确行为**，服务未启用） | 结算域启用时同批加路由 + 熔断实例 + `ready`，更新 §2.4 / §6.3 |
| G-10 | **`.env.example` 注释与现状不一致**：注释仍写「已实现 5 条 / 骨架 3 条」，而配置 8 条均 `ready: true` | 新人按注释判断就绪状态会出错 | 修注释（属该文件维护方），或直接以 `/gateway/routes` 的 `ready` 为准 |
| G-11 | **`deploy/README.md` 熔断实例清单陈旧**：写「当前 7 个」，缺 `profileCircuitBreaker` | 按该清单核对会误判 `profile` 路由没熔断 | 修该文档清单；本文 §2.4 是 8 条口径 |
| G-12 | **`memory` 模式易被误当生产方案**：多实例下吊销与限流各自为政 | 生产误配 `GATEWAY_STORE=memory` 会让登出 / 踢人静默失效 | 部署清单已要求 `redis`；建议启动日志显式打印 store 模式（当前未打印） |

### 13.2 演进路线（里程碑与本文的对应改动）

| 里程碑 | 变化 | 本文需同批更新 |
|---|---|---|
| M1 后期 | Nacos 服务发现 + 配置热更新 | §2.4（目标来源）、§10.1 / §10.4、G-7 关闭 |
| M1 后期 | 结算域启用（`settle` 路由） | §2.4（第 9 条）、§6.3、G-9 关闭 |
| M2 | Sentinel 链路级熔断 / 热点参数限流 | §8.3 / §8.4（两套机制分工）、G-8 |
| M2 | 多实例全量 + K8s 金丝雀 | §9.2 / §9.3、§8.7 |
| 任一时刻 | 新增路由 / 内部接口 | §2.4 / §6.3（**且必须新增独占熔断实例名**）、§2.5 十条清单 |
| 任一时刻 | 接入指标打点 / APM | §11.3 / §11.5，G-1 / G-2 / G-4 关闭 |

### 13.3 本文自身的维护债

- §2.4 路由表、§9.1 参数表与 `application.yml` 是**同一事实的两种表达**，配置改动必须同 PR 更新，否则下一个
  读文档的人会按过期档位设计容量。门禁能校验章节齐备与引用可解析，**校验不了数字是否同步**——这道关只能靠评审
  （14 号规范 §五 的禁止事项正是为此存在）。
- §5 的链路图是 ASCII，随过滤器链变化需同步；若将来要投屏演示，再考虑独立图产物（不影响本文口径）。

---

## 附录

### A. 术语表

| 术语 | 含义（本文口径） |
|---|---|
| 网关 / GATEWAY | 本服务：平台唯一统一入口与唯一鉴权点 |
| 路由（Route） | 谓词 + 目标 + 过滤器 + `metadata` 的配置单元；本服务 8 条，全部 `ready: true` |
| 谓词（Predicate） | 路由匹配条件；本服务只用 `Path=/api/v1/{svc}/**` |
| 过滤器链 | 全局过滤器按 order 组成的链；**顺序即语义**，由测试锁定 |
| 入口净化 | 剥离客户端伪造 `X-User-*` + 路径规范化（混淆即 404） |
| 短 token（access） | 走 `Authorization: Bearer` 的访问令牌，网关验签；上限 15 分钟 + 60 秒容差 |
| 长 token（refresh） | 存 HttpOnly Cookie 的换发令牌，**不经网关业务链路**，网关不解析 Cookie |
| 吊销名单 | Redis 键 `revoked:jti:{jti}`；ACC 写、网关只读 |
| jti | 令牌唯一标识；吊销以 `jti` 为单位 |
| 档位（Tier） | `AI` > `FUNDS` > `WRITE` > `READ`，由「改写前路径 + 方法」派生 |
| 固定窗口计数 | 限流算法：窗口内计数达容量即拒；本服务用 Redis + Lua 原子实现 |
| 熔断（R4J） | Resilience4j 网关级熔断，按路由命名实例；打开后快速失败到回退端点 |
| 回退端点 | `/gateway-fallback`，只接受熔断 `fallbackUri` 的内部 forward |
| fail-closed | 依赖不可用时拒绝请求（`503 + 5003`），绝不静默放行 |
| `ready` | 路由就绪标记，`/gateway/routes` 原样暴露；未声明按已就绪处理 |
| 内部接口 | 服务端间接口（`X-Internal-Token`），在网关不可达（`404 + 3006`） |
| Envelope | 统一响应信封（`code` / `message` / `data` / `traceId` / `timestamp`），成功码为 `0` |
| `X-Gateway-Fallback` | 降级标记头：仅 `503 + 5002`（熔断 / 无实例）带，`504` 不带 |
| traceId | 请求级追踪标识，头名 `X-Request-Id`；唯一生成点在本服务 |
| 原始入口路径 | `RewritePath` 之前的路径，落盘在 `gateway.originalPath`；白名单 / 限流分级 / 内部守卫都读它 |

### B. 自检命令

全部为仓库内已存在、可直接执行的命令；预期写「退出码 + 一句可核对的输出特征」。**本节命令的「应通过」
前提是该服务已在索引表 `docs/技术文档索引.md` 登记为已交付**：B-1 及以下门禁命令只对状态为「已交付」的行判红，
未登记时按 design D5 / D8 只统计不判红——此时的非零退出码不构成「实现有问题」的证据。

| # | 校验目的 | 命令 | 预期结果 |
|---|---|---|---|
| B-1 | 本文结构完整性（14 章 + 附录、每章非空或含裁剪标记、自检命令引用脚本存在、路径引用可解析） | `node scripts/check-service-tech-docs.mjs` | 退出码 0；逐服务行含 `gateway`，章节计数为满、`路径引用` 无 FAIL |
| B-2 | 同上，机器可读 | `node scripts/check-service-tech-docs.mjs --json` | 退出码 0；JSON 的 `problems` 中不含 `services/gateway/docs/tech.md` |
| B-3 | 章节实际匹配明细（人工核对骨架是否被挪动） | `node scripts/check-service-tech-docs.mjs --verbose` | 退出码 0；打印 `gateway` 的 15 条 H2 行号与原文 |
| B-4 | `E-` / `C-` 编号有效性（全仓 `.md` 扫描，含本文） | `node scripts/check-doc-consistency.mjs` | 退出码 0；`PASS` 计数包含本文件 |
| B-5 | 契约与文档状态一致性 | `node scripts/check-doc-contract-status.mjs` | 退出码 0；无 `MISSING-CONTRACT` / `STALE` |
| B-6 | 契约 ↔ 产物漂移（只报告） | `node scripts/check-contract-drift.mjs --report` | 退出码 0；`FAIL 0`，已知落后项逐条打印 |
| B-7 | Java 分层（接入层特例只跑 G-16 / G-17） | `node scripts/check-java-layering.mjs --service gateway` | 退出码 0；输出含 `violations=0` 与 `[skip] … 接入层特例` |
| B-8 | 构建 + 单测 + 覆盖率门槛 | `mvn -f services/gateway/pom.xml verify` | 退出码 0；jacoco 达门槛（行 ≥80% / 分支 ≥75%） |
| B-9 | 本文两处裁剪标记存在 | `Select-String -Path services\gateway\docs\tech.md -Pattern '裁剪说明' -Encoding utf8` | 命中 ≥2 处（§4、§7 章首） |

PowerShell 环境说明：本机是 Windows PowerShell 5.1，读中文文件必须带 `-Encoding utf8`，否则中文匹配会漏。
bash / 容器内把 B-9 换成 `grep -c '裁剪说明' services/gateway/docs/tech.md`（预期 ≥2）。

#### 人工核对（契约与库表一致性）

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 表数量与表名 | 不适用 | 本服务不持有关系库；技术文档 §7 已用裁剪说明声明无库 |
| 分片键与分表策略 | 不适用 | 本服务不持有关系库；技术文档 §7 已用裁剪说明声明无库 |
| 事务边界与幂等键 | 不适用 | 本服务不持有关系库；技术文档 §7 已用裁剪说明声明无库 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### C. 事实核对清单（引用前先确认路径存在）

| 被引用的路径 | 用途 | 核对方式 |
|---|---|---|
| `services/gateway/docs/README.md` | 定位与边界、里程碑、非功能目标的唯一出处 | `Test-Path` |
| `services/gateway/docs/openapi.yaml` | 两个运维 operation 与错误形态口径 | `Test-Path` |
| `services/gateway/src/main/resources/application.yml` | 路由表、白名单、内部前缀、限流与熔断参数的唯一事实源 | `Test-Path` |
| `services/gateway/pom.xml` | actuator / micrometer / resilience4j / redis-reactive 依赖与 jacoco 门槛 | `Test-Path` |
| `services/gateway/.env.example`、`services/gateway/deploy/README.md` | 变量模板、部署形态与切换回滚 | `Test-Path` |
| `docs/联调口径/env.md` / `docs/联调口径/contract.md` | `E-04` / `E-05` / `E-06` / `E-31` / `E-09` / `C-01` | `Select-String` 命中 |
| `docs/standards/14-服务技术文档规范.md`、`BASELINE.md` | 骨架唯一来源、基线台账 | `Test-Path` |

### D. 维护约定

1. **改配置必改本文**：§2.4 / §9.1 / §10.1 与 `application.yml` 是同一事实的两种表达，必须同 PR。
2. **增删章节名必须三处同批**：14 号规范 §二、`scripts/check-service-tech-docs.mjs` 的章节常量、本文件（§九 硬条款）。
3. **新增过滤器必须回答三个问题**：order 多少、读 `RequestPaths` 还是请求路径、失败时短路写出还是抛异常（§2.3 / §5.3）。
4. **新增路由必须自带独占熔断实例名与 `metadata.timeout`**，并更新 §2.4 / §6.3。
5. **缺口登记不得删除**：G-x 关闭时保留编号并标注「已关闭 + 时间 + 证据」，不重排、不复用编号。
