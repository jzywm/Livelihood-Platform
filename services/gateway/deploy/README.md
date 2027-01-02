# 网关服务 GATEWAY · 部署与切换手册

> 口径:PDD v1.16 §5.16 / 高并发 v0.7 §7 / `services/gateway/docs/README.md`。
> 网关是平台**唯一统一入口与唯一鉴权点**,M1 初期**交付即接管**;不提供「Nginx 直连应用」降级路径。

## 1. 部署形态

| 项 | 值 |
|---|---|
| 运行物 | `gateway-0.1.0-SNAPSHOT.jar`(可执行 fat jar,`mvn -f services/gateway/pom.xml verify` 产出) |
| 运行时 | Java 17(JRE 即可) |
| 实例数 | **双实例起步**(A/B),无状态、可水平扩展 |
| 端口 | `8081`(业务入口 + 运维接口;运维接口另有网段白名单) |
| 路由 | **8 条**(唯一权威源 `src/main/resources/application.yml`):已实现 `acc` / `assist` / `aicore` / `cred` / `profile`;骨架·业务未落地 `delivery` / `prod` / `trade`;PROFILE 对外暴露 `/api/v1/profile/**`(env `GATEWAY_PROFILE_URI`,缺省 `http://localhost:8088`),内部端点 `/api/v1/profile/internal/**` 仍由 `gateway.internal-paths` 拦截 = 404+3006。超时档位:内部服务 `1s`(acc/cred/delivery/prod/profile)、交易 `3s`(trade)、AI `5s`(assist/aicore);`gateway.path-timeouts` 仅把推荐入口 `/api/v1/prod/items/recommended` 覆盖为 `5s`(冷启动),其它 prod 路径仍 `1s`。新增路由必须同时补本表、`.env.example`、`application.yml` 与熔断实例名 |
| 依赖 | **Redis(必需)** — JWT 吊销名单 + 限流计数;不可用时入口 fail-closed 503。**该 Redis 必须与 ACC 的会话存储同一实例**(`revoked:jti:{jti}` = ACC 写、网关读,2026-09-16 双 token 会话增量)。**该实例必须禁用易失淘汰**(`maxmemory-policy noeviction`;会话族/refresh/吊销键全部带 TTL,`allkeys-lru` 与 `volatile-*` 都会淘汰它们)。**perf 库(可选但生产必需)** — 压测数据独立库 `perf`,由 Flyway `V1__perf_run_and_metric.sql` 自动建 `perf_run`/`perf_metric`;不可用时网关仍可启动且业务路由正常,仅 `GET /gateway/perf/runs` 返回 **503 + 5003**(design D4) |
| 密钥 | `GATEWAY_JWT_SECRET`(env / KMS 注入;**密钥不出网关**);与 ACC 的 `acc.jwt-secret` **同值**(否则 acc 签发的短 token 一律验签失败) |
| 配置 | `gateway.*`(白名单/内部路径/限流初值/运维网段/**令牌策略** `auth.access-token-max-ttl` + `auth.clock-skew`)、`spring.cloud.gateway.server.webflux.routes`(路由 **8 条**:已实现 `acc`/`assist`/`aicore`/`cred`/`profile` + **骨架·业务未落地** `delivery`/`prod`/`trade`;8 条均带 `PreserveHostHeader` 过滤器 = 保留原始 Host,R-A16)、`resilience4j.circuitbreaker.configs.default.*`(熔断) |
| 入口 | Nginx(LB + TLS 终结 + `/gateway/**` 不对外) → 网关双实例 |
| 容器 | `deploy/Dockerfile`(多阶段构建)、`deploy/docker-compose.yml`(本地一键起:redis + mariadb + **acc** + 网关双实例 + nginx)、`deploy/nginx-gateway.conf.example`(入口样例) |

### 环境变量(生产)

```
GATEWAY_STORE=redis
GATEWAY_JWT_SECRET=<KMS 注入,勿明文入库>   # 与 ACC acc.jwt-secret 同值
GATEWAY_ACCESS_TOKEN_MAX_TTL=15m            # 短 token(access)有效期上限,超长 token 一律 401+2001
GATEWAY_CLOCK_SKEW=60s                     # 时钟容差(只放宽有效期上限判定,不放宽过期判定)
GATEWAY_PERF_ENABLED=true                  # false=关闭 perf 数据源与只读接口(测试/无库环境);缺省 true
GATEWAY_PERF_DB_URL=jdbc:mysql://mariadb:3306/perf?createDatabaseIfNotExist=true&useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC&characterEncoding=utf8
                                           # 压测库连接串(默认本机 127.0.0.1:3307/perf);生产指向独立 perf 库
GATEWAY_PERF_DB_USERNAME=<perf 账号>       # 生产用 KMS 注入的独立账号;仓库不落口令/账号明文
GATEWAY_PERF_DB_PASSWORD=<KMS 注入>        # 仅环境变量注入,禁止入库
GATEWAY_REDIS_HOST / GATEWAY_REDIS_PORT / GATEWAY_REDIS_USERNAME / GATEWAY_REDIS_PASSWORD
                                           # 必须与 ACC 的 acc.redis.host/port 指向同一实例(吊销名单共享)
GATEWAY_ACC_URI=http://acc:8080            # 各域路由目标(逐个环境覆盖)
GATEWAY_CRED_URI=http://cred:8085          # CRED 路由目标(登记端口 8085,内部服务档 1s;不得回指网关 8081)
GATEWAY_ASSIST_URI=http://assist:8082      # ASSIST 路由目标(2026-11-21 接入,AI 档 5s)
GATEWAY_AICORE_URI=http://aicore:8083      # AICORE 路由目标(2026-11-21 接入,AI 档 5s)
GATEWAY_DELIVERY_URI=http://delivery:8084  # 骨架·业务未落地(仅 /health,内部服务档 1s)
GATEWAY_PROD_URI=http://prod:8086          # 骨架·业务未落地(仅 /health,内部服务档 1s)
GATEWAY_TRADE_URI=http://trade:8087        # 骨架·业务未落地(仅 /health,交易档 3s)
GATEWAY_INSTANCE_ID=gateway-a              # 双实例区分
GATEWAY_VERSION=0.1.0-SNAPSHOT
GATEWAY_TRUST_XFF=true                     # 仅当入口只有可信代理时保持 true
```

### 压测数据源(`perf`,2026-12-17 / 任务 5.1、5.2)

- 连接池:由 `PerfDatabaseConfiguration` 按 `gateway.perf.enabled` 条件装配;`initialization-fail-timeout=-1`
  (懒带起,DB 不可用不阻断启动)、`connection-timeout=3000`、`maximum-pool-size=5`、`minimum-idle=0`;
  Boot 默认 `DataSourceAutoConfiguration` 已排除,避免无 perf 配置时连接默认库。
- 迁移:`spring.flyway.connect-retries=3`、`connect-retries-interval=2s`,迁移失败只记 WARN/ERROR,
  不阻断网关启动;空库启动时自动建库(连接串 `createDatabaseIfNotExist=true`)并执行
  `classpath:db/migration/V1__perf_run_and_metric.sql`。迁移只由网关执行,生产用具备 DDL 权限的账号;
  只读查询可用同一数据源,后续可拆成只读账号。
- 编排:`deploy/docker-compose.yml` 的 `gateway-a`/`gateway-b` 均 `depends_on: mariadb(service_healthy)`,
  并注入 `GATEWAY_PERF_DB_*`(默认指向本编排 MariaDB 的 `perf` 库);本地 compose 的默认口令仅演示用,
  生产必须替换为 KMS 注入的独立账号。
- 验证口径:断开 MySQL 后重启网关,`/gateway/perf/runs` 返回 503 + 5003,其余 `/api/v1/**` 业务路由仍返回 200;
  详见 `docs/qa/2026-12-17-PRD34-压测数据入库验证.md`。`GET /gateway/perf/runs` 仅内网运维可达,
  对外入口 Nginx 不暴露 `/gateway/**`。

### 对端(ACC)必须同时满足的部署前提(2026-09-16 会话增量)

| ACC 配置 | 生产取值 | 不满足的后果 |
|---|---|---|
| `acc.session.store` | **`redis`** | 默认 `memory` 只允许测试/演练;生产取 memory 时会话族与吊销名单只在进程内,**登出/踢人静默失效**;两方向错配都启动 fail-fast(`redis` 缺 host、`memory` 却配了 host) |
| `acc.redis.host` / `acc.redis.port` | 与网关同一 Redis 实例 | 取 `redis` 而缺 `host` → **启动 fail-fast**(`IllegalStateException`,裁定 R-A8);指向别的实例 → 吊销名单不共享 |
| `acc.session.allowed-origins` | 默认留空即可（**同源放行**，裁定 R-A15；默认链路已由 **R-A16** 闭合）；**跨源前端**（前端 origin ≠ 入口 origin）时才填前端入口 origin（逗号分隔） | 漏配的后果只发生在「来源 ≠ ACC 看到的请求自身来源」时:浏览器发起的换发/仅凭 Cookie 登出被来源校验拒为 **401 + 2001**（登录可用、换发不可用）。**网关已保留原始 Host（R-A16）**：acc 路由启用 SCG 的 `PreserveHostHeader` 过滤器,入口按常规 `proxy_set_header Host $host` 透传即可,ACC 由 `Host` 推断出浏览器看到的 host ⇒ 同源默认放行在默认拓扑下**自动生效**,本项无需为本拓扑维护。**若链路中另有入口代理,建议同时 `proxy_set_header X-Forwarded-Host $host;`**（`nginx-gateway.conf.example` 已给出该行,作双保险）；**HTTPS 入口（TLS 在入口终结）仍需透传 `X-Forwarded-Proto $scheme`**——scheme 不能由 `Host` 推断（样例已含该行）。历史发现（R-A16 之前）:SCG 默认把 Host 改写成 ACC 内网地址且不转发原始 Host,该拓扑下必须二选一——① 列出前端入口 origin,② 让入口设置 `X-Forwarded-Host $host`；该约束**已由网关保留 Host 解决** |
| `acc.session.cookie-secure` | `true`(HTTPS 入口) | 明文链路下发长 token;置 `false` 时 ACC 启动打 WARN(仅本地/测试) |
| Redis 淘汰策略 | **`noeviction`**(禁用易失淘汰) | `allkeys-lru`/`volatile-*` 会淘汰 `revoked:jti:*` 与会话族键 → 登出后 token 又能用(**静默 fail-open**),refresh 也会提前失效 |
| `acc.jwt-secret` | 与 `GATEWAY_JWT_SECRET` 同值 | 短 token 验签失败 |

> 会话端点白名单与 Cookie 透传口径见 `services/gateway/docs/README.md` §3.2;
> 一键起的 compose 已把上述 ACC 依赖与环境变量写成 `acc` 服务的 `depends_on: redis(healthy)` + `environment`。

## 2. 上线切换步骤(首次接管)

> 前置:ACC(或首个域服务)已部署;Redis 就绪;Nginx 配置可回滚。

1. **预检**:`java -jar gateway.jar --gateway.store=redis ...` 起 A 实例,验证 `/gateway/health` 返回 `{"status":"UP","redis":"up"}`;
2. **灰度接入**:Nginx 新增 upstream 指向网关 A(保留原直连应用 upstream);将**1 个低风险接口**(如 `/api/v1/acc/me`)按路径切到网关,观察 5~10 分钟:401 比例、P95、错误率、限流次数;
3. **双实例**:起 B 实例,Nginx upstream 同时挂 A/B(健康检查自动摘除);
4. **全量切换**:`/api/v1/**` 全部指向网关;**保持应用侧原直连入口不变**(过渡期双通道并存),观察 1 个工作日;
5. **收敛**:确认无回退需求后,下线应用侧的直连入口(仅保留内网调用);
6. **域服务接入**:已实现域(ACC / CRED / ASSIST / AICORE / PROFILE)的路由已于 2026-11-21 接入(PROFILE 于 2026-11-23 追加);后续新增域按变更新建后在各环境加入路由(各自命名熔断实例),不再各自实现鉴权 Filter;骨架服务(DELIVERY / PROD / TRADE)只有 `/health`,**业务未落地**,其路由上的业务 `404` 记为「服务未就绪」,不得记为联调通过。**PROFILE 已接入对外路由**:11 个前端 operation、内部读 `GET` + `POST /profile/internal/profile`、3 张主数据表;前端路径 `/api/v1/profile/**` 经网关转发到 `:8088`(env `GATEWAY_PROFILE_URI`,缺省 `http://localhost:8088`),内部端点 `/api/v1/profile/internal/**` 仍由 `gateway.internal-paths` 守卫(`404 + 3006`),内部读由 ASSIST 直连、不经网关。

> 说明:ACC 侧内嵌鉴权 Filter 的移除(任务组 10)在网关接管稳定后执行;在移除前,网关透传身份头的同时**保留原始 `Authorization` 头**,ACC 内嵌 Filter 仍可工作(过渡期双鉴权并存,双保险)。

## 3. 验证清单(接管前必须全绿)

| # | 用例 | 期望 |
|---|---|---|
| 1 | 无 token 访问受保护接口 | 401 + 2001 |
| 2 | 合法 token 访问 | 200/业务响应;下游收到 `X-User-Id/Role/Mfa/Jti` |
| 3 | 伪造身份头 + 合法 token | 下游只见到验签身份(伪造头被剥离) |
| 4 | 白名单接口(`/api/v1/acc/captcha`)无 token | 放行(直连下游),且不携带任何 `X-User-*` |
| 5 | 路径混淆(`/api/v1/acc/./internal/x`、`//`、`%2e`) | 404 + 3006 |
| 6 | 内部接口(`/api/v1/acc/internal/**`、`/acc/realname/callback`) | 404(不可达) |
| 7 | 超限请求(AI 路径 10/min/账号) | 429 + 2004 |
| 8 | 下游超时(>路由 1s) | 504 + 5002 |
| 9 | 下游连续失败(≥4 次/失败率 ≥50%) | 熔断打开 → 503 + 5002 且带 `X-Gateway-Fallback`;恢复后半开放行 |
| 10 | **Redis 停机** | `/gateway/health` 503 DOWN;业务请求 503 + 5003(fail-closed,不静默放行) |
| 11 | 停掉一个网关实例 | 流量自动切至剩余实例,无中断 |
| 12 | 停掉全部网关实例 | 入口快速失败 503(不直连应用) |
| 13 | 运维接口非内网来源访问 | 404 |
| 14 | 超长有效期 token(如 1 小时)/ 无 `sub` 的 token | 401 + 2001(网关只认短 token;`sub` 必填) |
| 15 | **会话换发链路(2026-09-16 增量,真机实测见 `services/acc/deploy/drill/README.md` §3.1)** | — |
| 15.1 | 无 token `POST /api/v1/acc/auth/login`(白名单) | 放行直达 ACC;200 且响应体**只有短 token**,`Set-Cookie` 带 `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/acc/auth` |
| 15.2 | 短 token 访问 `/api/v1/acc/me` | 200(网关验签 + 透传身份头) |
| 15.3 | 带 refresh Cookie `POST /api/v1/acc/auth/refresh` | 200 + 新短 token + 新 `Set-Cookie`(Cookie 原样透传,网关不解析) |
| 15.4 | 重放已轮换的旧 refresh(超出 5s 并发宽限窗口) | 401 + 2001,且**整族吊销**——随后原短 token 访问业务接口 → 401(`鉴权失败 reason=Token 已吊销`,证明网关从 Redis 读到吊销名单) |
| 15.5 | `POST /api/v1/acc/auth/logout`(带短 token) | 200 + 清 Cookie(`Max-Age=0`);随后该短 token → 401;**logout 不在白名单**,无 token 时 401 |
| 15.6 | 会话端点限流 | 不获豁免(落 WRITE 档),超限 429 + 2004 且下游零调用 |
| 15.7 | **R-A16 默认链路来源校验**:入口只透传 `Host`(如 `Host: api.example.com`)、浏览器同源 `Origin`(**不带任何** `X-Forwarded-*`)经网关换发 | 200 + 新 Cookie(ACC 由保留的 `Host` 推断出同源);同一形态 + `Origin: https://evil.example` → 401 + 2001 且**不轮换**(真机取证见 `services/acc/deploy/drill/README.md` §3.1 的 3.10/3.11/3.12) |
| 16 | **路由条数与骨架标注**(2026-11-21 收敛、2026-11-23 追加 `profile`) | `GET /gateway/routes`(仅内网来源)返回 **8 条**路由(acc / assist / aicore / cred / delivery / prod / trade / profile)及各自超时;骨架三条(delivery / prod / trade)标注「骨架·业务未落地」;条数须与 `application.yml` 的 `- id:` 计数一致——`Select-String -Path services\gateway\docs\README.md -Pattern '^\s*- id: '` 与 `Select-String -Path services\gateway\src\main\resources\application.yml -Pattern '^\s*- id: '` 的 Count 均为 8 |

## 4. 回滚

- **切换前**:改 Nginx upstream 指回原入口(分钟级);
- **全量后**:同样以 Nginx upstream 回退即可(网关无状态,回退不影响数据);
- **注意**:回滚期间若应用侧直连入口已下线,需同步恢复(第 5 步之前不要下线直连入口)。

## 5. 监控与告警

- 指标:每路由 QPS / P95 / 错误率 / 限流次数(`/actuator/prometheus`);建议对 401 率、429 次数、503(5002/5003) + 504(5002) 计数设告警;
- 日志:鉴权失败(401)、限流(429)、内部接口拦截(404)、Redis 不可用(5003)、熔断降级(5002)均有结构化日志输出;
- 健康:`/gateway/health` 供 LB 摘除;Redis 不可用 → DOWN(503)。

## 6. 已知约束 / 待办

- 路由目标 M1 初期为静态配置(改配置需重启或走配置刷新);Nacos 服务发现与配置热更新在 M1 后期;
- 吊销名单写入方 = **ACC(已落地,2026-09-16)**:登出/重用检测写 `SET revoked:jti:{jti} 1 EX <剩余有效期>`,
  网关只读;两侧**必须同一 Redis 实例**(口径见 §1 与 `services/gateway/docs/README.md` §3.2);
- 限流初值为定档初值(★压测标定):IP 200/s、读 1000/s、写 100/s、AI 10/min、资金 100/s;
- 熔断实例按路由命名(当前 7 个:`accCircuitBreaker` / `credCircuitBreaker` / `assistCircuitBreaker` / `aicoreCircuitBreaker` / `deliveryCircuitBreaker` / `prodCircuitBreaker` / `tradeCircuitBreaker`),新增路由须各自命名;
- **换发(refresh)链路已落地(2026-09-16)**:长 token 存 **HttpOnly + Secure + SameSite Cookie**、**7 天**,
  只经 `POST /api/v1/acc/auth/refresh` 换短 token、**不经网关业务链路**(网关不解析 Cookie);
  网关侧白名单 +2(`/api/v1/acc/auth/login`、`/api/v1/acc/auth/refresh`,**不含 logout**)。
  真机闭环(登录/换发/重放整族吊销/登出)实测见 `services/acc/deploy/drill/README.md` §3.1 与本文件 §3 第 15 组;
- **ACC 容器化未闭环(M1 已知限制)**:`services/acc/deploy/Dockerfile` 可产出镜像(classes + 运行期依赖),
  但 ACC 的 `AccConfiguration` 仍是**占位 DataSource**,容器内触库路径不可用——真实数据源注入落地前,
  compose 中的 `acc` 服务只用于固化**部署拓扑与配置口径**(Redis 依赖 + 会话存储环境变量),**不是**联调路径;
  真机联调走 `services/acc/deploy/drill`(真实 ACC 进程 + 真实 MariaDB + 内嵌真实 Redis);
- **已实机验证（2026-11-21，Docker Desktop 29.6.2）**：`docker compose -f services/gateway/deploy/docker-compose.yml up -d --no-build` 起 6 个容器；`/gateway/health` 200、ACC captcha 200、nginx 入口 200、无 token 401+2001；宿主 80 被占用时用 `NGINX_PORT=8088`。

## 7. HTTPS 入口（TLS 终结）与 Redis 拓扑约束（2026-11-22）

### 7.1 为什么必须有这条入口

ACC 的换发端点用 `X-Forwarded-Proto` 推断「浏览器看到的来源」，再与 `Origin` 比对做同源判定。
TLS 在入口终结时，ACC 收到的是明文 http；若入口没把真实 scheme 传下去，ACC 会算成 `http://<host>`，
与浏览器 `https://<host>` 不同源 → 换发被自己拒绝（401 + 2001）。**明文 80 端口下 `$scheme` 恒为
http，跑多少遍都验证不到 https 那一支**，所以必须有真实的 TLS 入口，不能只靠直连 ACC 的模拟。

### 7.2 配置结构（避免两份配置漂移）

| 文件 | 作用 |
|---|---|
| `nginx-gateway-proxy.conf.example` | **代理体**（`/gateway/` 404、`/api/` 转发、Host/真实 IP/X-Forwarded-* 透传、超时、快速失败）——两条入口共用 |
| `nginx-gateway.conf.example` | 明文入口，`listen 80` + `include` 代理体 |
| `nginx-gateway-tls.conf.example` | HTTPS 入口，`listen 443 ssl` + 证书 + `include` 同一代理体 |
| `docker-compose.tls.yml` | 覆盖层：挂载 `deploy/tls` 与 TLS server 块、发布 443 |

代理体只有一份，是因为两条入口的差异只应存在于 `listen` 与证书；复制两份迟早出现
「HTTPS 那条忘了透传 X-Forwarded-Proto」——这正是任务 10.2 要防的形态。

### 7.3 生成自签证书（证书与私钥不入库）

`deploy/tls/` 已在 `.gitignore` 中整体忽略。用任意 OpenSSL 3.x 生成：

```bash
openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
  -subj "/CN=api.example.com" \
  -addext "subjectAltName=DNS:api.example.com,DNS:localhost,IP:127.0.0.1" \
  -keyout services/gateway/deploy/tls/server.key -out services/gateway/deploy/tls/server.crt
```

Windows 上若 `openssl` 不在 PATH，可用 Miniconda 自带的（需显式指定配置，否则会去找
`C:\Program Files\Common Files\ssl\openssl.cnf` 而失败）：

```powershell
$env:OPENSSL_CONF='D:\soft\Miniconda\Library\ssl\openssl.cnf'
D:\soft\Miniconda\Library\bin\openssl.exe req -x509 -nodes -newkey rsa:2048 -days 365 `
  -subj "/CN=api.example.com" -addext "subjectAltName=DNS:api.example.com,DNS:localhost,IP:127.0.0.1" `
  -keyout services/gateway/deploy/tls/server.key -out services/gateway/deploy/tls/server.crt
```

### 7.4 起 TLS 入口并取证

```powershell
docker compose -f services/gateway/deploy/docker-compose.yml `
               -f services/gateway/deploy/docker-compose.tls.yml up -d

# 网关与 ACC 按 services/acc/deploy/drill/README.md 起好后（TLS 入口指向网关 18081）
powershell -NoProfile -ExecutionPolicy Bypass -File services/acc/deploy/drill/tls-entry-drill.ps1 `
    -TlsBase https://127.0.0.1:8443 -HostHeader api.example.com `
    -RedisContainer msz-drill-redis -EvidenceDir D:\minsheng\.tmp\tls-evidence
```

判据是 **`10.2-e`：同源 https 换发 200 且真轮换**。若入口漏传 `X-Forwarded-Proto`，该项必为 401，
不要把它解释成「ACC 配置问题」——先查入口那一跳。2026-11-22 实测：7/7 全绿（证据
`tls-entry-summary.txt`，含 a–g 七项）。

### 7.5 Redis 拓扑约束（任务 6.5，部署红线）

ACC 的整族吊销脚本 `REVOKE_ALL_SCRIPT` 在 **Lua 内部**按族记录逐条拼接
`revoked:jti:{jti}` 键名——这些键**没有声明在 `KEYS` 里**，因此：

- **允许**：单实例、主从（replica）——脚本语义正确，吊销名单与网关共享同一份；
- **禁止**：Redis Cluster——脚本访问的键会落在不同 slot，跨槽执行直接报错；由于是 fail-closed，
  表现为整族吊销 **503 + 5003**，即「登出/踢人失效」，而不是静默放行；
- 若将来必须上 Cluster，需先改脚本设计（例如按 slot 前缀分键 + 客户端侧聚合），**不能**只调配置绕过。

同时，该实例**必须禁用易失淘汰**（`maxmemory-policy noeviction`）：`revoked:jti:*` 被提前淘汰
等于登出后 token 又能用（静默 fail-open）。
