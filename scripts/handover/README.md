# 06-启动包：环境与复现说明

本目录用于在**本机**拉起演示所需依赖、后端 9 个微服务和 H5 静态站，并回收由本包启动的进程。
所有脚本都从仓库根目录运行；不需要额外安装 npm 依赖。

> 想用 **Docker 一键起全栈**（不依赖本机 jar / venv；9 个服务 + MySQL + Redis + H5 + 演示实名替身 `realname-demo` 共 13 个常驻容器；`realname-demo` 为 2026-12-29 新增，仅本地演示、非生产）→ 见 `成果/09-源码下载与Docker运行.md`（注册演示见其 §12）。本包是「用本机已有构建产物起服务」的演示启动方式。

## 一、已验证的机器规格

以下为生成本说明时实测的机器与工具信息（2026-12-18，Windows）：

| 项目 | 实测值 |
| --- | --- |
| CPU | Intel Xeon Processor (Skylake, IBRS)，8 核 8 线程 |
| 内存 | 约 16 GiB（`TotalVisibleMemorySize=16776672 KB`） |
| C 盘 | 总容量约 120 GiB，剩余约 23.5 GiB |
| 操作系统 | Windows 10（10.0.19045） |
| Node.js | v24.8.0 |
| pnpm | 9.14.0 |
| Java | OpenJDK 17.0.21.1（Temurin） |
| Docker | 29.10.1；Docker Compose v5.8.1 |
| MySQL / Redis | `infra/docker-compose.yml`：宿主机 3307 / 6379 |

## 二、前置条件

1. 已安装 Docker Desktop，且 `docker info` 可用。
2. 仓库根目录已有构建产物：
   - Java：`services/*/target/*-0.1.0-SNAPSHOT.jar`，且必须能由 `java -jar` 直接启动（Spring Boot 可执行包）。
     若启动报“没有主清单属性 / no main manifest attribute”，在仓库根目录执行
     `mvn -q -pl services/<服务名> -am -DskipTests package` 重新打包。
   - Python 虚拟环境：`services/assist/.venv`、`services/aicore/.venv`
   - H5：`06-启动包/h5/index.html`（已交付**单文件产物**，2026-12-29 重建为 584,320 字节、SHA-256 `c6f6c2db…61ce`，含登录页「注册」入口；双击即可打开，无需构建）
3. 在**当前 shell** 中设置 `MYSQL_PWD`（MySQL root 口令；仅从环境继承，不写入任何文件）：

```bash
export MYSQL_PWD='<本机 MySQL root 口令>'
```

4. 若要新启动 `cred` 服务，还需要设置本地联调用的两个密钥环境变量：
   `CRED_HMAC_KEY`、`CRED_CRYPTO_KEY`（均为 32 字节 Base64）。
   若复用 `scripts/seed-demo-data.mjs` 生成的演示数据，这两个密钥必须与该脚本
   `scripts/seed-demo-data.mjs:37-38` 使用的本地测试密钥一致，否则密文无法解密。
   本包不包含密钥值。
5. 若新启动 `acc` 服务，默认 `ACC_CAPTCHA_TEST_MODE=true`（仅本地联调、不写入生产）；生产必须关闭。

> 说明：数据库口令、密钥、令牌均不在 `成果/` 内保存。`start-demo.mjs` 会在
> `.tmp/handover-launch/secrets.json` 生成运行期 JWT / 内部令牌（已被 `.gitignore` 忽略），
> 只用于本机演示；停止或清理 `.tmp` 后失效。

## 三、一键启动

在仓库根目录执行（Git Bash）：

```bash
node "成果/06-启动包/start-demo.mjs"
```

脚本行为：

1. 检查 3307 / 6379；未监听时执行
   `docker compose -f infra/docker-compose.yml up -d mysql redis`（仅当由本脚本启动时记录，停止时一并回收）。
2. 用 `docker exec -e MYSQL_PWD ... minsheng-mysql` 创建缺失库
   `acc/cred/perf/prod/trade/profile/delivery/aicore`（`CREATE DATABASE IF NOT EXISTS`）。
3. 按 `docs/standards/06-环境搭建与本地运行.md` 顺序启动缺失服务：
   `realname-demo（仅本地演示替身）→ acc → cred → prod → profile → aicore → assist → trade → delivery → gateway`，
   再启动 H5 静态站。
4. 端口已监听的服务会被视为“外部已在运行”并跳过，**不杀、不重启**。
5. 等待每个新启动服务健康检查通过后，打印状态表；只有 9 个业务后端服务、演示实名替身与 H5 全部就绪时，
   才会打印“可以验收”。
6. 进程与日志记录在 `.tmp/handover-launch/`：`state.json`、`secrets.json`、`logs/`、`tmp/`。
   所有子进程强制使用 `TMP=TEMP=TMPDIR=.tmp/handover-launch/tmp`，避免调用方（终端/CI）的
   临时目录被清理后，Tomcat 启动时报 `Unable to create tempDir` / `NoSuchFileException`。

常用环境变量（可选）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HANDOVER_HEALTH_TIMEOUT_MS` | `240000` | 单个服务健康检查超时（首次 Flyway 迁移可能超过 90 秒） |
| `H5_PORT` | `5173` | H5 静态站端口 |
| `MYSQL_CONTAINER` | `minsheng-mysql` | Docker 容器名 |
| `HANDOVER_STATE_DIR` | `<仓库>/.tmp/handover-launch` | 状态与日志目录 |

## 四、健康检查口径

| 服务 | 端口 | 检查 |
| --- | --- | --- |
| acc | 8080 | `GET /acc/captcha` 返回 200 |
| cred | 8085 | `GET /cred/merchants?page=1&size=1` 返回 200/401（无 `/health`，按公开查询端点探活） |
| prod | 8086 | `GET /health` 返回 200 |
| profile | 8088 | `GET /health` 返回 200 |
| aicore | 8083 | `GET /health` 返回 200 |
| assist | 8082 | `GET /assist/health` 返回 200 |
| trade | 8087 | `GET /health` 返回 200 |
| delivery | 8084 | `GET /health` 返回 200 |
| gateway | 8081 | `GET /gateway/health` 返回 200 |
| realname-demo | 9999 | `GET /health` 返回 200（仅本地演示、非生产；监听 `127.0.0.1`） |
| h5 | 5173 | `GET /` 返回 200（仅 `h5/index.html` 存在时） |

> **演示实名通道替身（仅本地演示、非生产）**：`start-demo.mjs` 会额外启动
> `demo-realname-channel.mjs`（同目录副本；仓库里唯一源文件为 `scripts/demo-realname-channel.mjs`），
> 模拟 ACC 注册依赖的第三方实名通道：受理 `POST /realname/authorize` 后自动按回调契约签名回传
> ACC 的 `/acc/realname/callback`，另提供 `GET /realname/result/{bizId}` 供回查。
> 它不是真实第三方实名，只能用于本地演示注册链路；不启动替身（或未指向替身）时，
> ACC 注册仍按既有口径返回通道不可用（4001）。
> 替身与 ACC 使用同一份内部令牌与回调签名密钥（由 `start-demo.mjs` 经环境变量注入，不打印、不写入 `成果/`），
> 并与 ACC 缺省实名通道基址 `http://localhost:9999` 对齐，无需额外配置；停止时由 `stop-demo.mjs`
> 按 `state.json` 中记录的 PID 一并回收。

## 五、停止

```bash
node "成果/06-启动包/stop-demo.mjs"
```

停止脚本只回收 `state.json` 中由本包启动的进程（Windows 使用 `taskkill /PID ... /T /F`），
并确认对应端口释放。先前已存在的外部服务（例如本机已有的 ACC/CRED/GATEWAY）不会被停止。
如果 MySQL/Redis 是由本包启动的，停止脚本会执行
`docker compose -f infra/docker-compose.yml stop mysql redis`；数据卷保留。

## 六、种子数据

```bash
# 写入/更新演示数据（幂等 UPSERT）
node "成果/06-启动包/seed-demo.mjs"

# 只读校验
node "成果/06-启动包/seed-demo.mjs" --verify
```

种子脚本是对 `scripts/seed-demo-data.mjs` 的薄封装，**不复制**其内容进 `成果/`，
避免把本地测试密钥带进交付包。`MYSQL_PWD` 必需，口令不写入任何文件、不打印。

## 七、H5 静态站（已交付单文件产物）

`h5/` 是 PRD 34 的 3.x 交付物：**单个 `index.html`（2026-12-29 重建：584,320 字节、SHA-256 `c6f6c2db…61ce`，含登录页「注册」入口；旧记录 577,772 字节 / `0ee9b5fc…3998` 为早期产物）**，
JS/CSS 已全部内联，无 `assets/` 目录、无外部静态子资源，**可直接双击打开**（Chrome 默认安全策略下验证通过，
未使用 `--allow-file-access-from-files` 等放宽参数；断网双击首屏可渲染、无 404、无白屏，错误态与重试入口可见；该断网验证的证据对应早期产物，2026-12-29 重建的新单文件未重跑断网双击）。

- `start-demo.mjs` 检测到 `h5/index.html` 后会在 `http://127.0.0.1:5173/` 托管该目录，供在线演示；
- 也可把 `h5/index.html` 单独拷给评审方，双击即可，不依赖 5173 与本机后端；
- 证据：`docs/qa/prd34-3.2-offline-20261218b/`（3.2 离线口径 A，验收官独立复核）、
  `03-测试截图/PRD34-3.2-AC04-断网双击首屏-W113.png`；方法为等价验证（不可用代理模拟断网），**非人工拔网线双击**。

## 八、已实测与未实测（如实标注）

- 已在本机实际执行：生成脚本（含 01/02/03/04 保留探测）、启动脚本幂等复跑（不重复起进程）、
  停止脚本（只回收本包 PID、外部已有服务不动）、停止后再启动、种子 `--verify` 与两次 `--apply`
  （行数不变，口令未写入日志）。执行记录：`.tmp/handover-build-keep.log`、
  `.tmp/handover-start-idem.log`、`.tmp/handover-stop-1.log`、`.tmp/handover-start-4.log`、
  `.tmp/handover-seed-apply-1.log`、`.tmp/handover-seed-apply-2.log`。
- 本机 2026-12-18 曾发现网关 jar 被重建为无 `Main-Class` 的普通 jar，表现为
  `java -jar` 立即退出；已按“前置条件”重新打包为可执行 jar。若当前 8081 被外部进程占用且
  健康检查不通过，启动脚本会跳过该外部进程、打印“未就绪”，不会杀进程也不会打印“可以验收”。
- 未实测：干净 clone 重建（9.3）、全域压测结论（7.x 仅为缩减规模）、演示录屏（04 为空）、9.5 脱敏检查（未勾选）。
- 容器包起栈已实测（2026-12-28）：`infra/docker-compose.handover.yml` 9 镜像按当前源码重建、12 常驻容器 healthy、trade-month-init 退出 0；步骤与内存记录见 `成果/09-源码下载与Docker运行.md`。2026-12-29 新增 `realname-demo` 演示实名通道替身（仅本地演示、非生产）：编排现为 14 个服务 / 13 个常驻容器 / 13 个 healthcheck，该服务已在子集实测 healthy，13 个常驻一起起栈全量 healthy 未复测。
- 已实测：3.1/3.2/3.3（H5 单文件产物；3.3 跨域已在真实成品页复测，见第九节）、`03-测试截图/` 现有 2 张测试截图。
- 本说明中的服务健康检查只证明进程与端口可用，不等于所有业务链路验收通过。

## 九、H5 与网关跨域（CORS 白名单）

- 选型：**CORS 白名单**，落在 `services/gateway/src/main/resources/application.yml` 的
  `spring.cloud.gateway.server.webflux.globalcors`。不使用 `*`，只白名单本机 H5 来源
  （默认 `http://127.0.0.1:5173`、`http://localhost:5173`，可用 `GATEWAY_CORS_ALLOWED_ORIGINS`
  以逗号分隔覆盖后重启网关）；`allowedHeaders` 只列 api-client 实际发送的请求头
  （`Authorization`、`Content-Type`、`Accept`、`X-Request-Id`、`Idempotency-Key`），
  并向浏览器暴露 `X-Request-Id`（`Access-Control-Expose-Headers`）。
- 本地联调时 H5 的接口基址来自 `apps/miniprogram/.env.local` 的
  `VITE_API_BASE_URL=http://127.0.0.1:8081/api/v1`，即浏览器从 5173 直接跨域调用网关 8081；
  预检 `OPTIONS` 由网关按白名单应答，不进入业务服务，带令牌的真实请求仍过网关鉴权（网关仍是唯一鉴权点）。
- 已实测（2026-12-18 15:29–15:40，网关 8081 应用新配置后）：
  - curl：允许来源预检 `OPTIONS /api/v1/acc/auth/login` → 200，含
    `Access-Control-Allow-Origin: http://127.0.0.1:5173`、`Access-Control-Allow-Credentials: true`；
    允许来源 `GET /api/v1/acc/captcha` → 200 且带 ACAO；非白名单来源 `http://evil.example` 预检 → 403 且无 ACAO；
    无令牌 `GET /api/v1/acc/profile` → 401 且仍带 ACAO（鉴权未被绕过）。
  - 浏览器：本机 Chrome（headless，CDP）打开 `http://127.0.0.1:5173/` 上的**临时来源页**
    （该次核验在 3.x 交付之前，用的是临时页而非成品页），页面按 api-client 的请求头发起 2 次跨域 GET：
    Network 记录 `OPTIONS` 2 次均 200、0 次被拒（无 403、无 CORS 错误、无失败预检），
    实际响应为 captcha 200（带 ACAO）与 profile 401（带 ACAO，鉴权仍生效）。
  - 证据目录：`.tmp/w102-cors/`（`preflight-allowed.txt`、`preflight-evil.txt`、`actual-get-allowed.txt`、
    `actual-401-protected.txt`、`browser-check.log`、`browser-network.json`、`browser-fetch-result.json`、`browser-page.png`）。
  - 真实 H5 构建产物核对（2026-12-18 15:50）：3.1 刚产出的 `apps/miniprogram/dist/build/h5`（15:46）
    在 5173 加载。H5 页面自身加载期间未发出任何 8081 业务请求，页面显示「网络连接失败」等文案
    （该页面层缺口后由 W103/W106 修复，已不是当前状态）；为核验跨域链路，在该 H5 页面上下文用页面 `fetch`
    带 api-client 头发起 2 次跨域 GET：`OPTIONS /api/v1/acc/captcha` 与 `/api/v1/acc/profile` 均 200、
    被拒 0 次，实际 captcha 200 / profile 401，Network 无 CORS 错误。此为页面上下文手写请求，
    不代表 H5 业务流程通过。证据 `.tmp/w102-cors/h5-check-load.log`、`h5-network-after-load.json`、
    `h5-home.png`、`h5-origin-fetch.log`、`h5-origin-fetch-result.json`。
  - 已复测（3.x 交付后）：最终单文件产物在 5173 在线加载时，网关侧 `OPTIONS=4` 全 200、`rejectedOptions=0`、
    `corsFailures=0`、`runtimeExceptions=0`，业务响应均带 `access-control-allow-origin`；与 W106 的
    「5 条非预检 + 4 条 OPTIONS 全 200」不冲突（差异只在多一次 hash 导航与浏览器自动 favicon 请求）。
    证据：`docs/qa/prd34-3.2-offline-20261218b/PRD34-3.2-online-result.json` 与验收官 #W114 独立实测。

## 十、容器演示 profile（仅演示、须显式 opt-in）

- 基础编排 `infra/docker-compose.handover.yml` 保持 `DEMO_LOGIN_ENABLED=false` 默认值，
  `DEMO_LOGIN_CODE`/`DEMO_LOGIN_MOBILES` 为空、只作环境变量 opt-in 入口，不写死演示口令或号码。
- 交付演练需要开启固定演示码登录时，**显式叠加** `成果/06-启动包/docker-compose.demo.yml`（文件内标注「仅演示」）。
  固定演示码与演示号码**只写在该文件内**，本说明不复述：

```bash
docker compose \
  -f infra/docker-compose.handover.yml \
  -f "成果/06-启动包/docker-compose.demo.yml" \
  --env-file <你的环境变量文件> up -d
```

- 不叠加该文件时演示登录保持关闭（默认启动方式）；生产 profile（`prod*`）下开启会使 ACC 启动失败。
  卸载该 profile：去掉第 2 个 `-f` 重新 `up -d`。
- 已校验（2026-12-18）：`docker compose config` 基础编排退出码 0（`DEMO_LOGIN_ENABLED: "false"`、
  `DEMO_LOGIN_CODE: ""`、`DEMO_LOGIN_MOBILES: ""`）；叠加演示 profile 后退出码 0 且三项被覆盖、项目名仍为
  `minsheng-handover`（输出比对见 `.tmp/w102-demo/`）。容器包起栈已实测（2026-12-28，见 `成果/09-源码下载与Docker运行.md`）。
