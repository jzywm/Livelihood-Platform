# E-xx · 环境变量 / 端口 / 依赖地址

> 装「跑起来之前必须对齐的配置」。**密钥只登记变量名与注入方式,不写真实值**;模板文件里的占位一律 `your_*` 或 `changeme`,这是唯一允许入库的形态。

## 字段说明

| 字段 | 必填 | 写法 |
|---|---|---|
| 变量名 | 是 | 原样大写;前端必须 `VITE_` 前缀(只有该前缀会注入前端代码) |
| 作用域 | 是 | apps/pc、services/<svc>、全部服务 |
| 必填 | 是 | 必填 / 可选(可选要写缺省行为) |
| 默认 / 示例 | 是 | 模板里的合法占位值;不允许写真实密钥或内网地址 |
| 敏感 | 是 | 密钥 / 否 |
| 状态 | 是 | 待定 / 已定 / 已落地 / 已废弃 |
| 依据 | 是 | `.env.example` 路径或配置文件行号 + 校验命令 |

## 变量登记表

| 编号 | 变量名 | 作用域 | 必填 | 默认 / 示例 | 敏感 | 状态 | 依据 |
|---|---|---|---|---|---|---|---|
| E-01 | `VITE_API_BASE_URL` | apps/pc、apps/miniprogram | 必填 | `https://<gateway-host>/api/v1` ★(含 `/v1` 依赖 P-01 拍板);**小程序端同一变量、同一取值**(变量名不因端而异,2026-11-26 由 `add-miniprogram-session-endpoints` 4.2 把作用域由 `apps/pc` 扩为本行),但必须是**绝对地址**:`wx.request` 无浏览器 origin 语义,不能用同源相对路径,也没有 PC 侧 `apps/pc/vite.config.ts` 的 `server.proxy` 兜底;开发者工具需勾「不校验合法域名」才能直连 `http://localhost:8081/api/v1`(E-09)。小程序登录/换发端点(`POST /acc/auth/miniprogram/login`、`/refresh`)引用处标注 `口径 P-32` | 否 | 待定 ★ | root `.env.example`(现仅覆盖 apps/pc);**`apps/miniprogram` 尚无 `.env.example`**(该端仍是空壳,请求层 `src/api/client.ts` 见 `apps/miniprogram/docs/03-技术选型与目录骨架.md`),模板随请求层建立时按「新增变量怎么做」第 2 条补,缺口见 P-06;校验 `grep -n VITE_API_BASE_URL .env.example` |
| E-02 | `VITE_API_TIMEOUT_MS` | apps/pc | 可选 | 空 = 取 `packages/api-client/src/request.ts` 的 `DEFAULT_TIMEOUT_MS` | 否 | 已定 | root `.env.example`;校验 `grep -n DEFAULT_TIMEOUT_MS packages/api-client/src/request.ts` |
| E-03 | `VITE_MAP_KEY` | apps/pc | 可选 | 空(须按平台策略限制域名;地图 key 由前端持有时不得落服务端) | 否(公开可暴露) | 已定 | root `.env.example`;校验 `grep -n VITE_MAP_KEY .env.example` |
| E-04 | `GATEWAY_ACC_URI` | services/gateway | 必填 | 本机 `http://localhost:8080`;部署 `http://acc:8080` | 否 | 已定 | `services/gateway/src/main/resources/application.yml` 路由 `uri`;校验 `grep -n GATEWAY_ACC_URI services/gateway/src/main/resources/application.yml` |
| E-05 | `GATEWAY_JWT_SECRET` | services/gateway | 必填 | `changeme-placeholder-secret`(生产 KMS 注入,密钥不出网关) | 是 | 已定 | `services/gateway/.env.example`;校验 `grep -n GATEWAY_JWT_SECRET services/gateway/.env.example` |
| E-06 | `GATEWAY_STORE` | services/gateway | 必填 | `redis`(`memory` 仅 M1 无 Redis 时的开发兜底) | 否 | 已定 | `services/gateway/.env.example`;校验 `grep -n GATEWAY_STORE services/gateway/.env.example` |
| E-07 | `AICORE_INTERNAL_TOKEN` | services/aicore | 必填 | `your_internal_token`(服务端间调用头 `X-Internal-Token`,不允许为空) | 是 | 已定 | `services/aicore/.env.example`;校验 `grep -n AICORE_INTERNAL_TOKEN services/aicore/.env.example` |
| E-08 | `ASSIST_INTERNAL_TOKEN` | services/assist | 必填 | `your_internal_token`(同上;`ASSIST_INTERNAL_TOKEN` 为空则内网接口不鉴权,禁止) | 是 | 已定 | `services/assist/.env.example`;校验 `grep -n ASSIST_INTERNAL_TOKEN services/assist/.env.example` |
| E-10 | `CIVIC_ACC_BASE_URL` / `CIVIC_CRED_BASE_URL` / `CIVIC_DASH_BASE_URL` / `CIVIC_TICKET_BASE_URL` | services/civic | 必填 | ACC `http://localhost:8080`(E-09 已实现);CRED `http://localhost:8085` / DASH `http://localhost:8087` / TICKET `http://localhost:8088`(★ 规划端口,见 P-07) | 否 | 已废弃（随裁剪移除,编号保留不复用） | `services/civic/.env.example`;校验 `Select-String -Path services\civic\.env.example -Pattern 'CIVIC_ACC_BASE_URL','CIVIC_CRED_BASE_URL','CIVIC_DASH_BASE_URL','CIVIC_TICKET_BASE_URL'` 应各命中 1(合计 4) |
| E-11 | `CIVIC_ACC_INTERNAL_TOKEN` / `CIVIC_CRED_INTERNAL_TOKEN` / `CIVIC_DASH_INTERNAL_TOKEN` / `CIVIC_TICKET_INTERNAL_TOKEN` | services/civic | 必填 | `your_internal_token`(形态同 E-07/E-08 的 `X-Internal-Token`;值由部署方注入,不入库) | 是 | 已废弃（随裁剪移除,编号保留不复用） | `services/civic/.env.example`;校验 `grep -c INTERNAL_TOKEN services/civic/.env.example` 应 = 4;**待确认人见 P-07** |
| E-12 | `CIVIC_ACC_READ_TIMEOUT_MS` / `CIVIC_CRED_READ_TIMEOUT_MS` / `CIVIC_DASH_READ_TIMEOUT_MS` / `CIVIC_TICKET_READ_TIMEOUT_MS` / `CIVIC_OSS_READ_TIMEOUT_MS` | services/civic | 可选 | `3000` / `2000` / `3000` / `1000` / `3000`(空 = 取上述缺省;**connect 超时是代码常量不入环境变量**:ACC/CRED/DASH/OSS `1000ms`、TICKET `500ms`) | 否 | 已废弃（随裁剪移除,编号保留不复用） | 依据 U4 超时与降级矩阵(`prepare-civic-implementation/scope.md` 表 4)、`implement-civic-service/design.md` D12;校验 `grep -c READ_TIMEOUT_MS services/civic/.env.example` 应 = 5 |
| E-13 | `CIVIC_OSS_ENDPOINT` / `CIVIC_OSS_BUCKET` / `CIVIC_OSS_SIGN_MODE` | services/civic | 必填 | `https://jiazhuangyouwangmin-progrom.oss-cn-beijing.aliyuncs.com` / `jiazhuangyouwangmin-progrom` / `V4`(region 由 endpoint 可得:`oss-cn-beijing`;虚拟主机风格 = `<bucket>.<region>.aliyuncs.com`) | 否 | 已废弃（随裁剪移除,编号保留不复用） | `services/civic/.env.example`;校验 `Select-String -Path services\civic\.env.example -Pattern 'CIVIC_OSS_ENDPOINT','CIVIC_OSS_BUCKET','CIVIC_OSS_SIGN_MODE'` 应各命中 1(合计 3) |
| E-14 | `CIVIC_OSS_ACCESS_KEY_ID` / `CIVIC_OSS_ACCESS_KEY_SECRET` | services/civic | 必填 | `your_access_key_id` / `your_access_key_secret`(OSS 直传凭据,由部署方注入;本服务只存对象键,不代理上传) | 是 | 已废弃（随裁剪移除,编号保留不复用） | `services/civic/.env.example`;校验 `grep -c 'CIVIC_OSS_ACCESS_KEY' services/civic/.env.example` 应 = 2;**待确认人见 P-07**。**附带未决(2026-11-10 登记)**:附件为前端直传,服务端不应把 AK/SK 下发前端 —— 需确认走哪条路:①RAM 子账号 + STS AssumeRole 签发临时凭据(推荐,AK/SK 只留在服务端);②预签名 URL 由服务端生成(前端无需凭据);③AK/SK 直给前端(禁止,等于公开长期密钥)。**另外前端直传必须在桶上配置 CORS(允许 PC 域名 PUT/POST 与 `x-oss-*` 头)**,否则浏览器直传会被预检拦下 —— 这是桶侧配置,不在本仓 |
| E-15 | `SERVER_PORT` | services/civic | 必填 | `8085`(★ 规划端口,已登记进 E-09;CIVIC 不建 `application.yml`,端口只经环境变量,见 C-8=A1) | 否 | 已废弃（随裁剪移除,编号保留不复用） | `services/civic/.env.example`;校验 `grep -n '^SERVER_PORT=' services/civic/.env.example`;**待确认人见 P-08/E-09** |
| E-16 | `VITE_MSW_ENABLED` | apps/pc | 可选 | 空 / 未设置 = **关闭**;只有字面量 `true` 才开启联调通道 | 否 | 已落地 | root `.env.example` + `apps/pc/vite.config.ts`(define `__MSW_ENABLED__`);校验 `grep -c VITE_MSW_ENABLED .env.example` 应 = 1,`grep -c VITE_MSW_ENABLED apps/pc/vite.config.ts` 应 ≥ 1 |
| E-17 | `SERVER_PORT` | services/prod | 必填 | `8086`(已定;与 `services/prod/src/main/resources/application.yml` 的 `${SERVER_PORT:8086}` 及 `services/prod/.env.example` 一致。实现与模板沿用 acc/cred/delivery/profile 同惯例的**无前缀 `SERVER_PORT`**,**不新增前缀变量**(先例 E-32 裁定),故原前缀登记名作废) | 否 | 已落地 | 端口见 E-09;`services/prod/.env.example`、`services/prod/src/main/resources/application.yml`;校验 `Select-String -Path services\prod\.env.example -Pattern '^SERVER_PORT=8086'` 命中 1 |
| E-18 | `PROD_DEP_STUB` | services/prod | 可选 | 空 / 未设置 = **关闭**;只有字面量 `true` 才启用依赖桩(等价 `-Pstub` + `spring.profiles.active=stub` 命令:构建层 `-Pstub`、启动层 `spring.profiles.active=stub` 同时生效,即 `mvn -Pstub spring-boot:run -Dspring-boot.run.profiles=stub`;服务代码不读该键做实现选择) | 否 | 已落地 | 依据 `prepare-prod-implementation/decisions.md` D9=A2(服务内 `@Profile("stub")`,与生产 profile **互斥**,生产构建物检索不到 stub 标识,沿用 E-16 的 `no-mock-in-build` 思路);`services/prod/.env.example`、`services/prod/src/main/resources/application.yml`;校验 `Select-String -Path services\prod\.env.example -Pattern 'PROD_DEP_STUB'` 命中 1 |
| E-19 | `PROD_CRED_BASE_URL` / `PROD_AICORE_BASE_URL` | services/prod | 必填 | CRED `http://localhost:8085`(E-09 已占位)、AICORE `http://localhost:8083`(E-09 已占位);TRACE 随 C-09 废弃,其地址变量不再登记(编号保留不复用) | 否 | 已落地 | 依据 E-09 端口表与 C-10/C-11 的只读取数口径;`services/prod/.env.example`、`services/prod/src/main/resources/application.yml`;校验 `Select-String -Path services\prod\.env.example -Pattern 'PROD_CRED_BASE_URL','PROD_AICORE_BASE_URL'` 各命中 1 |
| E-20 | `PROD_CRED_INTERNAL_TOKEN` / `PROD_AICORE_INTERNAL_TOKEN` | services/prod | 必填 | `your_internal_token`(形态同 E-07/E-08 的 `X-Internal-Token`;值由部署方注入、不入库;模板占位 `changeme`,同属允许形态);TRACE 随 C-09 废弃,其 Token 变量不再登记(编号保留不复用) | 是 | 已落地 | 依据 C-10/C-11 的鉴权列;`services/prod/.env.example`、`services/prod/src/main/resources/application.yml`;校验 `Select-String -Path services\prod\.env.example -Pattern 'PROD_CRED_INTERNAL_TOKEN','PROD_AICORE_INTERNAL_TOKEN'` 各命中 1 |
| E-21 | `PROD_CRED_READ_TIMEOUT_MS` / `PROD_AICORE_READ_TIMEOUT_MS` | services/prod | 可选 | `2000` / `3000`(空 = 取上述缺省;CRED 对齐 E-12 的 CRED 档 2000,AICORE 取服务间同步读超时档 3000;TRACE 随 C-09 废弃,其超时变量不再登记) | 否 | 已落地(值 2026-11-17 父会话裁定;2026-11-26 起代码与模板一致) | 依据「服务间同步读超时统一取 2000~3000 档(对齐 CIVIC E-12 的 ACC/DASH/OSS=3000),参照 CIVIC U4 矩阵(`prepare-civic-implementation/scope.md` 表 4);**AICORE 的审核是异步任务提交**——提交即返 `taskId`、结果靠轮询 `GET /aicore/tasks/{taskId}`,同步等待无需 5s」;`services/prod/.env.example`、`services/prod/src/main/resources/application.yml`;校验 `Select-String -Path services\prod\.env.example -Pattern 'PROD_CRED_READ_TIMEOUT_MS','PROD_AICORE_READ_TIMEOUT_MS'` 各命中 1 |
| E-22 | `PROD_MQ_URI` | services/prod | 不适用(原定必填) | **随 C-12 废弃不适用**:`prod.force_delist` 事件随裁剪移除,PROD 不接 MQ,本变量不再注入;原规划值 `amqp://localhost:5672`、ack 超时 `5000ms`、死信队列 `prod.force_delist.dlq` 一并作废 | 否 | 已废弃(随 C-12 废弃不适用,编号保留不复用) | 依据 C-12(已废弃);校验 `Select-String -Path docs\联调口径\env.md -Pattern 'PROD_MQ_URI'` 命中 1(仅本行,登记为废弃) |

| E-23 | `CRED_DB_URL` / `CRED_DB_USER` / `CRED_DB_PASSWORD` | services/cred | 必填 | 本地 Docker MySQL 8.0.35（映射 3307，避免与本机 3306 冲突）：`jdbc:mysql://localhost:3307/cred?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC` / `cred` / `your_db_password` | 是（密码） | 待定 ★ | 依据 `prepare-cred-dev-env` 决策 D1/D8 与 `services/cred/src/main/java/com/msz/cred/config/CredProperties.java`；真实值由用户/部署方注入，不入库；校验 `Select-String -Path services\cred\.env.example -Pattern 'CRED_DB_URL'` 命中 1 |
| E-24 | `CRED_REDIS_URI` | services/cred | 必填 | `redis://:your_redis_password@localhost:6379/0`（本地 Docker Redis 7；CRED 的 `GETDEL` 要求 ≥6.2） | 是（密码） | 待定 ★ | 依据 `prepare-cred-dev-env` 决策 D2 与 `services/_common/.../RedisIdempotencyStore.release` 的 GETDEL；校验 `Select-String -Path services\cred\.env.example -Pattern 'CRED_REDIS_URI'` 命中 1 |
| E-25 | `CRED_ACC_BASE_URL` / `CRED_AICORE_BASE_URL` / `CRED_EMP_BASE_URL` / `CRED_TRACE_BASE_URL` / `CRED_DASH_BASE_URL` / `CRED_*_READ_TIMEOUT_MS` | services/cred | 必填（地址可空=stub）/ 可选（超时） | ACC `http://localhost:8080`；其余 `(待补充：本地 stub，不填)`；超时 `3000` / `3000` / `2000` / `2000` / `3000` | 否 | 待定 ★ | 依据 `prepare-cred-dev-env` D4/D6 与 `CredProperties`；地址为空走端口 stub；校验 `Select-String -Path services\cred\.env.example -Pattern 'CRED_.*_BASE_URL'` 命中 5 |
| E-26 | `CRED_INTERNAL_TOKEN` | services/cred | 必填 | `your_internal_token`（头名 `X-Internal-Token`，服务端间共享） | 是 | 待定 ★ | 依据 `prepare-cred-dev-env` D10；校验 `Select-String -Path services\cred\.env.example -Pattern 'CRED_INTERNAL_TOKEN'` 命中 1 |
| E-27 | `CRED_OSS_ENDPOINT` / `CRED_OSS_BUCKET` / `CRED_OSS_SIGN_MODE` / `CRED_OSS_ACCESS_KEY_ID` / `CRED_OSS_ACCESS_KEY_SECRET` | services/cred | 可选（stub） | 空 / 空 / `V4` / `your_access_key_id` / `your_access_key_secret` | 是（AK/SK） | 待定 ★ | 依据 `prepare-cred-dev-env` D6；本阶段只存对象键，不接真实桶；校验 `Select-String -Path services\cred\.env.example -Pattern 'CRED_OSS_'` 命中 5 |
| E-28 | `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY` | services/cred | 必填 | `your_crypto_key` / `your_hmac_key`（32 字节 Base64；本地 `.env.local` 注入） | 是 | 待定 ★ | 依据 `prepare-cred-dev-env` D9；校验 `Select-String -Path services\cred\.env.example -Pattern 'CRED_CRYPTO_KEY','CRED_HMAC_KEY'` 各命中 1 |
| E-29 | `CRED_INSTANCE_ID` / `CRED_WORKER_ID` / `CRED_IDEMPOTENCY_TTL` / `CRED_ALLOW_IN_MEMORY_REDIS` | services/cred | 可选 | `cred-local` / `1` / `24h` / `false`（仅测试置 `true`） | 否 | 已定 | 依据 `prepare-cred-dev-env` D2/D3；`SERVER_PORT=8085`(见 E-09 与 P-27)；校验 `Select-String -Path services\cred\.env.example -Pattern 'CRED_INSTANCE_ID'` 命中 1 |
| E-30 | `EMP_SERVER_PORT` / `EMP_ACC_BASE_URL` / `EMP_CRED_BASE_URL` / `EMP_SETTLE_BASE_URL` / `EMP_INTERNAL_TOKEN` | services/emp | 必填（端口、Token）/ 必填（地址可空=stub） | `8090`（★ 规划值，8080~8089 已占用）/ ACC `http://localhost:8080` / CRED `http://localhost:8085`（E-09 已占位）/ SETTLE `http://localhost:8084`（E-09 已占位）/ `your_internal_token`（头名 `X-Internal-Token`） | 是（Token） | 已废弃（随裁剪移除,编号保留不复用） | 依据 `prepare-emp-implementation` design D6 与 `services/emp/docs/design.md` §6；`services/emp` 目前只有 `docs/` 契约、**无代码模块与 `.env.example`**，模板随 `implement-emp-service` 建后回填；校验 `Select-String -Path docs\联调口径\env.md -Pattern 'EMP_SERVER_PORT'` 命中 1 |
| E-31 | `GATEWAY_CRED_URI` / `GATEWAY_ASSIST_URI` / `GATEWAY_AICORE_URI` / `GATEWAY_DELIVERY_URI` / `GATEWAY_PROD_URI` / `GATEWAY_TRADE_URI` / `GATEWAY_PROFILE_URI` | services/gateway | 必填（部署按环境覆盖；缺省值已写入 `application.yml`） | CRED `http://cred:8085`、ASSIST `http://assist:8082`、AICORE `http://aicore:8083`、DELIVERY `http://delivery:8084`、PROD `http://prod:8086`、TRADE `http://trade:8087`、PROFILE `http://profile:8088`（与 E-09 端口登记一致；本地直连可覆盖为 `http://localhost:<port>`） | 否 | 已定（2026-11-21 网关路由接入；civic 已随裁剪移除，2026-11-21 改 cred；**2026-11-23 增 PROFILE**，见变更 `add-profile-management-page` 任务 6.3） | 依据 `enable-gateway-routes-for-implemented-services`、`establish-runnable-baseline`（删 civic、cred 8085）与 `add-profile-management-page` design **D7**（`id: profile` 路由：`Path=/api/v1/profile/**` 改写为 `/{segment}/**`、目标 `${GATEWAY_PROFILE_URI:http://localhost:8088}`、超时 1000ms、熔断 `profileCircuitBreaker`；同批把 `internal-paths` 收窄为 `/api/v1/profile/internal/`）；校验 `Select-String -Path services\gateway\.env.example -Pattern 'GATEWAY_CRED_URI','GATEWAY_ASSIST_URI','GATEWAY_AICORE_URI','GATEWAY_PROFILE_URI'` 各命中 1 |
| E-32 | `SERVER_PORT` | services/profile | 必填 | `8088`（E-09 已占位；`application.yml` 缺省 `${SERVER_PORT:8088}`。任务 8.4 写作 `PROFILE_SERVER_PORT`，实现与模板沿用 acc/cred/delivery/prod/trade 同惯例的 `SERVER_PORT`，**不新增前缀变量**） | 否 | 已定 | `services/profile/.env.example`、`services/profile/src/main/resources/application.yml`；校验 `Select-String -Path services\profile\.env.example -Pattern '^SERVER_PORT=8088'` 命中 1 |
| E-33 | `PROFILE_DB_URL` / `PROFILE_DB_USER` / `PROFILE_DB_PASSWORD` | services/profile | 必填 | 本地 Docker MySQL 8.0.35（宿主 3307，避免与本机 3306 冲突）：`jdbc:mysql://localhost:3307/profile?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC` / `profile` / `your_db_password`；三项缺省为空，未注入即启动失败（与 CRED E-23 同口径，不静默退化） | 是（密码） | 待定 ★ | 依据 `services/profile/src/main/resources/application.yml` 数据源 `${PROFILE_DB_URL:}`/`${PROFILE_DB_USER:}`/`${PROFILE_DB_PASSWORD:}` 与 `ProfileProperties`；真实值由用户/部署方注入、不入库；校验 `Select-String -Path services\profile\.env.example -Pattern 'PROFILE_DB_URL','PROFILE_DB_USER','PROFILE_DB_PASSWORD'` 各命中 1 |
| E-34 | `PROFILE_CRYPTO_KEY` | services/profile | 必填 | `your_crypto_key`（画像标签 AES-256-GCM 密钥，32 字节 Base64；开发期环境变量注入、生产走 KMS；为空即 fail-fast，不落明文、不静默降级） | 是 | 待定 ★ | 依据 design **D3** 与 `ProfileProperties`（`profile.crypto-key` ← 本变量）、`services/profile/.env.example`；校验 `Select-String -Path services\profile\.env.example -Pattern 'PROFILE_CRYPTO_KEY'` 命中 1 |
| E-35 | `PROFILE_INTERNAL_TOKEN` | services/profile | 必填 | `your_internal_token`（头名 `X-Internal-Token`，只守卫 `/profile/internal/**`；形态同 E-07/E-08，值由部署方注入、不入库；为空即 fail-closed `401`，禁止免鉴权放行） | 是 | 待定 ★ | 依据 design **D4** 与 `ProfileProperties`（`profile.internal-token` ← 本变量）；校验 `Select-String -Path services\profile\.env.example -Pattern 'PROFILE_INTERNAL_TOKEN'` 命中 1 |
| E-36 | `ASSIST_PROFILE_BASE_URL` / `ASSIST_PROFILE_PATH` | services/assist | 路径可选（部署建议显式设置）/ 地址可选（地址空 = 不启用 HTTP 适配器、回退 `MockProfile`） | 路径 **代码缺省已是 `/profile/internal/profile`**（2026-11-24 修正；`services/assist/.env.example:29` 亦登记同值，显式注入仍优先）；**部署仍建议显式设置 `ASSIST_PROFILE_PATH`，便于审计与回滚**；地址 `ASSIST_PROFILE_BASE_URL` 缺省 = 空（**为空时走 `MockProfile`**，不能算「已联调」）；联调地址填 `http://localhost:8088`（PROFILE，E-09/E-32） | 否 | 待定 ★ | 依据 `services/assist/src/assist/api/deps.py` 的 `_build_profile_port` 与 `provider/http_profile.py`（`weights_path` 缺省等于 `path`）；★ **路径事实（2026-11-24 复核）**：`deps.py` 的 `PROFILE_INTERNAL_PATH` 为 `/profile/internal/profile`（`:60`），未注入 `ASSIST_PROFILE_PATH` 时按该缺省走（`:145`），**不再回退旧的 `/internal/profile`**，与 C-14/design D4 一致；**`services/assist/.env.example` 已登记本两项**（`ASSIST_PROFILE_BASE_URL` 在 `:27`、`ASSIST_PROFILE_PATH=/profile/internal/profile` 在 `:29`，2026-11-22）；校验 `Select-String -Path services\assist\src\assist\api\deps.py -Pattern 'ASSIST_PROFILE_BASE_URL','ASSIST_PROFILE_PATH'` 各命中 1 |
| E-37 | `PROFILE_CRED_BASE_URL` | services/profile | 可选 | `http://localhost:8085`（PROFILE → CRED 出向基址，用于 `GET /profile/merchants/{merchantId}` 读 CRED 档案/信用分；缺省即代码缺省，与 E-09/P-27 的 CRED 端口一致；内部 Token 复用 `PROFILE_INTERNAL_TOKEN`，见 E-35） | 否 | 已定 | 依据 `services/profile/src/main/java/com/msz/profile/config/ProfileCredClientConfiguration.java`（`${PROFILE_CRED_BASE_URL:http://localhost:8085}`；读/连接超时 2000ms 为代码常量，不另开变量）；校验 `Select-String -Path services\profile\.env.example -Pattern 'PROFILE_CRED_BASE_URL'` 命中 1 |

| E-38 | `PROFILE_AICORE_BASE_URL` / `PROFILE_AICORE_READ_TIMEOUT_MS` | services/profile | 可选 | 地址 `http://localhost:8083`（AICORE 端口见 E-09，与 `GATEWAY_AICORE_URI` 同值）；超时 `3000`（毫秒，**连接与读超时取同一值**，对齐 E-21 的 AICORE 3000 档；空 = 取代码缺省） | 否 | 已落地 | 依据 `services/profile/src/main/java/com/msz/profile/config/ProfileAicoreClientConfiguration.java:33`（`${PROFILE_AICORE_BASE_URL:http://localhost:8083}`）、`:39`（`${PROFILE_AICORE_READ_TIMEOUT_MS:3000}`）、`:50-51`（连接/读超时同值）；内部 Token 复用 `PROFILE_INTERNAL_TOKEN`（E-35），**不另开变量**，未配置时不发该头（AICORE 回 401、PROFILE 记失败，不静默放行）；被调 `POST /aicore/habit/summarize`（`AicoreHabitClient.SUMMARIZE_PATH`）；校验 `grep -c PROFILE_AICORE services/profile/src/main/java/com/msz/profile/config/ProfileAicoreClientConfiguration.java` 应 = 4 |
| E-39 | `PROFILE_REDIS_URI` | services/profile | 可选（**生产多副本必填**） | 空 = 租约退化为进程内实现并打 WARN（**只有单副本具备「同一账户同一天只跑一次」语义**，多副本会各跑一遍）；示例 `redis://:your_redis_password@localhost:6379/0`（本地 Docker Redis，复用 E-24 的 6379） | 是（密码） | 已落地 | 依据 `services/profile/src/main/java/com/msz/profile/config/ProfileHabitConfiguration.java:38`（`${PROFILE_REDIS_URI:}`）与 `:55-62`（空则 `InProcessHabitRecomputeLease` + WARN，**不静默当多副本安全**）；`RedisHabitRecomputeLease` 只用 `SET key owner NX EX ttl` + 持有者校验后释放，**无 GETDEL 依赖**，故不要求 E-24 的 Redis ≥6.2；校验 `grep -c PROFILE_REDIS_URI services/profile/src/main/java/com/msz/profile/config/ProfileHabitConfiguration.java` 应 = 3 |
| E-40 | `PROFILE_INSTANCE_ID` | services/profile | 可选（多副本必须互不相同） | `profile-local`（租约持有者标识：写入 Redis 租约值、释放前校验持有者；多副本同名会让「后到者跳过」误判，每副本须唯一，建议主机名 / Pod 名 / 序号） | 否 | 已落地 | 依据 `services/profile/src/main/java/com/msz/profile/config/ProfileHabitConfiguration.java:41`（`${PROFILE_INSTANCE_ID:profile-local}`）与 `:71`（注入 `HabitRecomputeService` 的 `instanceId`）；校验 `grep -c PROFILE_INSTANCE_ID services/profile/src/main/java/com/msz/profile/config/ProfileHabitConfiguration.java` 应 = 1 |
| E-41 | `PROFILE_HABIT_ENABLED` / `PROFILE_HABIT_DAILY_CRON` / `PROFILE_HABIT_WEEKLY_CRON` / `PROFILE_HABIT_ZONE` | services/profile | 可选 | `true` / `0 0 2 * * *` / `0 0 2 * * 0` / `Asia/Shanghai`（缺省逐字等于 design D7「每日 02:00 增量 + 每周日 02:00 全量」；cron 为 Spring 六段式「秒 分 时 日 月 周」；`enabled=false` **只关调度**，手动用例与测试仍可直接调 `HabitRecomputeBatch`） | 否 | 已落地 | 依据 `services/profile/src/main/resources/application.yml:36,41,42,43`（四个 `${}` 占位）与 `ProfileHabitScheduleConfiguration.java:34`（`@ConditionalOnProperty` `matchIfMissing=true`）、`:64`/`:73`（`@Scheduled` 读 `daily-cron`/`weekly-cron`/`zone`）；校验 `grep -c 'PROFILE_HABIT_ENABLED\|PROFILE_HABIT_DAILY_CRON\|PROFILE_HABIT_WEEKLY_CRON\|PROFILE_HABIT_ZONE' services/profile/src/main/resources/application.yml` 应 = 4 |
| E-42 | `PROFILE_HABIT_WINDOW_DAYS` / `PROFILE_HABIT_MIN_SAMPLE_COUNT` / `PROFILE_HABIT_LEASE_TTL_SECONDS` / `PROFILE_HABIT_INCREMENTAL_LOOKBACK_DAYS` | services/profile | 可选 | `90` / `20` / `3600` / `1`（滚动窗口 90 天与最小样本 20 **只随请求下发给 AICORE**，算法口径只在 AICORE、PROFILE 只存不算；租约 TTL 3600 秒，远超单账户重算耗时、崩溃后自动释放；lookback `1` = 每日增量只看窗口结束日当天有行为聚合的账户） | 否 | 已落地 | 依据 `application.yml:38,39,45,48` 与 `ProfileHabitProperties.java:24,27,39,45`（绑定前缀 `profile.habit`）；同前缀的 `lease-key-prefix`（`profile:habit:recompute`）是**代码常量、无 `${}` 占位**，不占环境变量编号；校验 `grep -c 'PROFILE_HABIT_WINDOW_DAYS\|PROFILE_HABIT_MIN_SAMPLE_COUNT\|PROFILE_HABIT_LEASE_TTL_SECONDS\|PROFILE_HABIT_INCREMENTAL_LOOKBACK_DAYS' services/profile/src/main/resources/application.yml` 应 = 4 |

## E-16 · 无后端服务的联调开关(口径)

> 9 个服务(`settle / cred / emp / ticket / trace / prod / trade / dash / delivery`)无后端实现,
> 前端按契约联调只能靠拦截器(openspec `add-frontend-api-layer` 任务 5.1–5.3)。

- **开关位置**:`apps/pc/.env.local` 写 `VITE_MSW_ENABLED=true`;未写或写成别的值 = 关闭。
  关闭时请求照常直连网关,开发期行为与生产一致。
- **生效时机**:仅 `vite`(dev,`command === 'serve'`)且开关为 `true` 时启动;
  `vite build` 一律按关闭处理,**即使构建机上误留该变量也不会把 mock 打进产物**。
  产物自检由 `apps/pc/vite.config.ts` 的 `minsheng:no-mock-in-build` 兜底(命中指纹即构建失败)。
- **拦截点**:Service Worker 层(`apps/pc/public/mockServiceWorker.js`),不是 axios adapter;
  未命中的请求 `onUnhandledRequest: 'bypass'`,acc / civic 等已有后端的请求直连网关。
- **四态验证**:浏览器控制台执行 `mswMock.scenario('empty')` / `'error'` / `'slow'` / `'success'`
  (`slow` = 加载中,`error` = 5000 业务错误,`empty` = 空集合,`success` = 缺省)。
  场景存 `localStorage['msw.scenario']`,刷新后仍生效,**不是**环境变量,故不占新的 E 编号。
- **数据边界**:契约形状数据集只允许放 `apps/pc/src/mocks/**`,MUST NOT 写进页面组件
  (design.md D6 硬约束)。列表响应含 `PageResult` 的 `list/total/page/pageSize`。

## E-09 · 端口分配

> 端口是**跨会话最容易撞车**的配置:新服务起之前先在这里占位,再改代码。本组按「一个作用域一张表」合并登记,不逐端口拆行。

| 端口 | 用途 | 现状 | 依据 |
|---|---|---|---|
| 8080 | ACC | 已实现 | `GATEWAY_ACC_URI` 缺省 `http://localhost:8080` |
| 8081 | GATEWAY | 已实现(**`18081` 仅双进程演练的第二实例,不是缺省**) | `services/gateway/src/main/resources/application.yml` `server.port: 8081` |
| 8082 | ASSIST | 网关路由已启用(2026-11-21;部署侧需显式 `ASSIST_PORT=8082`,代码缺省 8000) | gateway `application.yml` 路由 `assist`;`services/assist/.env.example` |
| 8083 | AICORE | 网关路由已启用(2026-11-21) | gateway `application.yml` 路由 `aicore` |
| 8084 | DELIVERY | 网关路由已启用(**骨架·业务未落地**) | gateway `application.yml` 路由 `delivery` |
| 8085 | **CRED** | 已实现(2026-11-21 起;原 `8086` 让给 PROD,见 P-27) | `services/cred/.env.example` `SERVER_PORT=8085` |
| 8086 | **PROD** | 网关路由已启用(`ready: true`,2026-11-26 起;服务已落地,`SERVER_PORT` 8086) | `services/prod/src/main/resources/application.yml`(E-17)、gateway `application.yml` 路由 `prod`(E-31 的 `GATEWAY_PROD_URI`) |
| 8087 | TRADE | 网关路由已启用(**骨架·业务未落地**,超时 3000ms) | gateway `application.yml` 路由 `trade` |
| 8088 | PROFILE | 内部端点 + 前端接口（网关路由已随 P3 变更 `add-profile-management-page` 开放：前端路径 `/api/v1/profile/**` 经网关可达，`internal-paths` 由整段 `/api/v1/profile/` 收窄为 `/api/v1/profile/internal/`，内部路径仍 `404 + 3006`） | gateway `application.yml` 路由 `profile` 与 `gateway.internal-paths`、E-31 的 `GATEWAY_PROFILE_URI`;`services/profile/src/main/resources/application.yml`(E-32) |
| 9000 | OSS 模拟(MinIO 兼容) | ★ 规划值(**不是本仓服务**;开发期自起,生产为云 OSS endpoint) | P-07 / E-13 |
| 6379 | Redis | 已实现 | `GATEWAY_REDIS_PORT` / `AICORE_REDIS_PORT` 缺省 |
| 3307 | MySQL 8(宿主映射) | 本机既存 3306,故 compose 映射 3307 | `infra/docker-compose.yml` |

## 新增变量怎么做

1. 取下一个 `E-xx`,**先建行再写代码**;
2. 同一次改动内写进对应 `.env.example`(模板是唯一允许入库的环境文件);
3. 敏感项只登记名与注入方式(KMS / 环境变量),不登记值;
4. 前端变量必须 `VITE_` 前缀(PC 与移动端都是 Vite,同一规则),后端不得读取 `VITE_*`;
5. 同步 `README.md` §5 索引 + `changelog.md`。

## 三条硬约束

- **不留无主的默认值**:给默认值等于替运维做部署决策;容量类、密钥类变量宁可留空并 fail-fast,也不给默认值。
- **空串 ≠ 未配置**:需要「不配置才回退」的开关,整行删掉,不要写 `VAR=`(空串通常会被判定为配置错误)。
- **模板与字段一一对应**:有测试会逐字比对模板与配置字段,漏一行模板即不可用。

## 密钥的登记口径

密钥类变量只登记**变量名 + 注入方式**,不登记值:`生产由 KMS 注入 / 开发用环境变量` 是部署侧的事,登记表与代码都不区分这两条路径,代码只读同名环境变量。模板里的占位一律 `your_*` 或 `changeme`。
