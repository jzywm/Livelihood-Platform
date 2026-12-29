# 本机启动指南（照着抄就能跑）

> 这份文档只解决一件事：**在你自己的机器上把项目跑起来，并且能点开看**。
> 全部命令在仓库根 `C:\soft\progrom\Livelihood-Platform` 的 PowerShell 窗口里执行（除非写明 `cd`）。
> 深度细节（架构、契约、测试口径）不在这里，见 `docs/standards/06-环境搭建与本地运行.md` 与 `docs/README.md`。
> 想用 Docker **一条命令起全栈**（不装 Java / Python，别人拿到源码也能跑）→ 看 [成果/09-源码下载与Docker运行.md](成果/09-源码下载与Docker运行.md)，压缩版见本文 §9「路线 D」。

---

## 0. 先选一条路线

| 路线 | 起什么 | 额外需要 | 首次耗时 | 你能看到什么 |
|---|---|---|---|---|
| **A 只跑前端**（推荐第一次） | Vite dev server + MSW 假数据 | 只要 Node / pnpm | ~1 分钟 | 经营端后台 19 个页面全部可点，接口是本地 mock，**不装 Docker、不起 Java** |
| **B 最小后端链路** | Docker(MySQL+Redis) + ACC + 网关 + 前端 | 再加 Docker Desktop / JDK17 | ~5 分钟 | 前端真打网关，验证码/登录/会话是真的 |
| **C 全量 9 服务** | B + CRED/PROD/TRADE/DELIVERY/PROFILE + AICORE/ASSIST | 再加 Python 3.12 | ~15 分钟+ | 网关 8 条路由全通，探活全绿 |
| **D Docker 一键全栈** | 9 个业务服务 + MySQL + Redis + H5 + 演示实名替身 `realname-demo`（13 个常驻容器 + 一次性 `trade-month-init`） | 只要 Docker Desktop；灌种子要 Node | ~25–30 分钟（仅首次构建） | 完整系统：H5 <http://localhost:5173/>、网关 <http://localhost:8081>；12 容器 healthy 已实测（2026-12-28，当时还没加 realname-demo；之后为 13 个常驻，全量未复测），业务链在 6 容器子集验证；登录页可演示注册（见 09 §12） |

第一次跑请务必先走 **A**，确认前端没问题再往下加。A 跑通不需要 Docker，失败了也容易回退。
想一次看完整系统、或把源码给别人跑，走 **D**（细节在 §9 与 09 文档）。

**最短路径（配置我已经代你放进去了，直接跑这两步）：**

```powershell
pnpm dev:pc
```

然后浏览器打开 **http://localhost:5173/**。

> `apps/pc/.env.local` 已按路线 A 生成好（MSW 打开、代理留空），所以这一步不需要动任何配置文件。
> 如果 `pnpm` 命令本身不可用，用 `corepack pnpm dev:pc` 代替。

---

## 1. 一次性准备（约 1 分钟）

### 1.1 版本要求

| 组件 | 要求 | 查版本 |
|---|---|---|
| Node.js | **24.8.x**（`engine-strict` 开着，版本不符 `pnpm install` 直接拒绝） | `node -v` |
| pnpm | **9.14.0**（`packageManager` 锁定，不要用 npm/yarn 混装） | `pnpm -v` |
| JDK | 17（C 路线才需要） | `java -version` |
| Maven | 3.9.x | `mvn -v` |
| Python | 3.12.x（C 路线才需要） | `python -V` |
| Docker Desktop | Compose v2，进程要在跑 | `docker version` |

> **本机实测（2026-12-14，我在这台机器上逐条查过）**：Node v24.8.0 ✅、JDK 17.0.21 ✅、Maven 3.9.16 ✅、Python 3.12.10 ✅、Docker Desktop 运行中 ✅、`node_modules` 与 8 个服务 jar 均已构建 ✅、两个 Python `.venv` 已存在 ✅。
> 也就是说：**这台机器不需要从零装环境，也不需要重新 `mvn package`**。

### 1.2 三条一次性配置

```powershell
# 1) 修复 git 的 dubious ownership（本机 Git 会因此拒绝 status/commit）
git config --global --add safe.directory "C:/soft/progrom/Livelihood-Platform"

# 2) 启用仓库自带的提交门禁
git config core.hooksPath .githooks

# 3) 让 pnpm 按 packageManager 自动切到 9.14.0
corepack enable
pnpm -v      # 期望输出 9.14.0
```

若 `pnpm -v` 不是 9.14.0 或直接报错：先 `node -v` 确认是 24.8.x，再 `corepack prepare pnpm@9.14.0 --activate`。

---

## 2. 路线 A：只跑前端（最快看到界面）

### 2.1 配置前端环境变量（已经配好了，可跳过）

`apps/pc/.env.local` **已经生成好了**，内容就是下面这几行，想确认就打开看一眼：

```powershell
notepad apps\pc\.env.local
```

```ini
# 留空 = 不启用开发代理，页面按同源相对路径取数
VITE_API_BASE_URL=

# 没有后端时用本地 mock（只有字面量 true 才生效）
VITE_MSW_ENABLED=true

VITE_APP_ENV=local
```

如果这个文件丢了，从模板重建，再改开关：

```powershell
Copy-Item .env.example apps\pc\.env.local   # .env.* 已被 .gitignore 忽略，不会提交
# 然后把 VITE_MSW_ENABLED 改成 true、VITE_API_BASE_URL 留空
```

> 开关判据是**字面量 `true`**：留空、写 `false`、写 `True` 都算关闭。
> 这两个变量都是 **Vite 启动期读取**，改完必须重启 dev server 才生效。

### 2.2 起 dev server

```powershell
pnpm install    # 本机 node_modules 已经装好，可跳过；如果报缺包再跑一次（lockfile 失配时去掉 --frozen-lockfile）
pnpm dev:pc
```

看到类似 `VITE v5.x ready in 319 ms` 就成了。

### 2.3 打开浏览器

**http://localhost:5173/** ← 必须是 `localhost`，`127.0.0.1` 打不开（见 §6 坑 1）。

此时后台会加载 mock 数据，路由随便点都不会 500。

### 2.4 停止

窗口里 `Ctrl+C`。

---

## 3. 路线 B：最小后端链路（前端真打网关）

准备四个窗口：①Docker 依赖 ②ACC ③网关 ④前端。

### 3.1 窗口①：起依赖（MySQL 3307 + Redis 6379）

```powershell
docker compose -f infra/docker-compose.yml up -d
docker compose -f infra/docker-compose.yml ps
```

验证两个容器真的活了：

```powershell
docker exec minsheng-redis redis-cli ping                        # 期望 PONG
docker exec minsheng-mysql mysqladmin -uroot -pchangeme ping      # 期望 mysqld is alive
```

> 容器 root 口令缺省是 `changeme`（`infra/docker-compose.yml` 的 `MYSQL_ROOT_PASSWORD`）。
> 宿主端口是 **3307** 不是 3306，故意和本机原生 MySQL 错开。

### 3.2 窗口②：起 ACC（8080）

ACC 不配数据库也能起（走占位数据源），够用来验证网关透传：

```powershell
node scripts/run-service.mjs acc
```

看到 Spring Boot 起来后，另开窗口验一下：

```powershell
Invoke-RestMethod http://127.0.0.1:8080/acc/captcha | ConvertTo-Json -Depth 4
```

期望 `code=0` 且 `data.captchaId` 有值。
**注意 ACC 没有 `/health` 端点**，`/health` 会返回 500 + `code=5000`，那是"没这个映射"，不是没起来。

### 3.3 窗口③：起网关（8081）

```powershell
$env:GATEWAY_JWT_SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$env:GATEWAY_STORE      = "redis"
$env:GATEWAY_REDIS_HOST = "localhost"
$env:GATEWAY_REDIS_PORT = "6379"
node scripts/run-service.mjs gateway
```

网关的 JWT 密钥为空会 **fail-fast 起不来**，所以上面必须先生成。

验证：

```powershell
Invoke-RestMethod http://127.0.0.1:8081/gateway/health | ConvertTo-Json -Depth 4
# 期望 status=UP、redis=up

Invoke-RestMethod http://127.0.0.1:8081/gateway/routes | ConvertTo-Json -Depth 4
# 期望列 8 条路由：acc / assist / aicore / cred / delivery / prod / trade / profile
```

下游没起的服务，路由表里照样有条目，只是请求过去会被拒绝 —— 这是预期的。

### 3.4 窗口④：前端改指网关

```powershell
notepad apps\pc\.env.local
```

```ini
VITE_API_BASE_URL=http://localhost:8081/api/v1
VITE_MSW_ENABLED=
```

然后重启前端：

```powershell
pnpm dev:pc
```

打开 **http://localhost:5173/**。此时页面请求经 Vite 代理转发到 `http://localhost:8081/api/v1/**`，再由网关分发给下游。

> 代理把 Host 保留为 `localhost:5173`（`changeOrigin: false`），这是为了让 ACC 的会话来源校验通过；**不要自己改这条规则**，否则登录会莫名 401。

---

## 4. 路线 C：全量 9 服务

在 B 的基础上，把剩下 6 个后端补上。**每个服务一个独立窗口**（同一个窗口里连起多个服务会串端口）。

### 4.1 建库（一次性）

ACC 的表由 Flyway 自建，但**其余服务的库需要先手工建**：

```powershell
docker exec -i minsheng-mysql mysql -uroot -pchangeme -e "CREATE DATABASE IF NOT EXISTS cred DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE DATABASE IF NOT EXISTS prod DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE DATABASE IF NOT EXISTS trade DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE DATABASE IF NOT EXISTS delivery DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE DATABASE IF NOT EXISTS profile DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE DATABASE IF NOT EXISTS acc DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; CREATE DATABASE IF NOT EXISTS aicore DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
```

一键生成两个 32 字节 Base64 密钥（CRED / PROFILE 都要，缺了这两个服务起不来）：

```powershell
$k1 = node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
$k2 = node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
"CRED_CRYPTO_KEY / PROFILE_CRYPTO_KEY = $k1"
"CRED_HMAC_KEY                        = $k2"
```

### 4.2 各服务启动命令（一窗一个）

**ACC（8080，真库模式 —— 登录要用）**

```powershell
$env:ACC_DB_URL       = "jdbc:mariadb://127.0.0.1:3307/acc?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC"
$env:ACC_DB_USER      = "root"
$env:ACC_DB_PASSWORD  = "changeme"
$env:ACC_REDIS_HOST   = "localhost"
$env:ACC_REDIS_PORT   = "6379"
$env:ACC_SESSION_STORE = "redis"
node scripts/run-service.mjs acc
```

> URL **必须** `jdbc:mariadb://` 前缀（ACC 只带 MariaDB 驱动，写成 `jdbc:mysql://` 会起不来）。
> 启动期 Flyway 会建表；连不上库就启动失败，不会悄悄退回占位形态。
> 本机 Redis 没设密码，所以 `ACC_REDIS_PASSWORD` 要留空（模板里写的 `changeme` 是占位）。

**CRED（8085）**

```powershell
$env:CRED_DB_URL       = "jdbc:mysql://127.0.0.1:3307/cred?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC"
$env:CRED_DB_USER      = "root"
$env:CRED_DB_PASSWORD  = "changeme"
$env:CRED_REDIS_URI    = "redis://localhost:6379/0"
$env:CRED_CRYPTO_KEY   = "<上面生成的 32 字节 Base64>"
$env:CRED_HMAC_KEY     = "<同类型另一条>"
node scripts/run-service.mjs cred
```

**PROD（8086）**

```powershell
$env:PROD_DB_URL      = "jdbc:mysql://127.0.0.1:3307/prod?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true"
$env:PROD_DB_PASSWORD = "changeme"
node scripts/run-service.mjs prod
```

**PROFILE（8088）**

```powershell
$env:PROFILE_DB_URL      = "jdbc:mysql://127.0.0.1:3307/profile?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC"
$env:PROFILE_DB_USER     = "root"
$env:PROFILE_DB_PASSWORD = "changeme"
$env:PROFILE_CRYPTO_KEY  = "<32 字节 Base64>"
node scripts/run-service.mjs profile
```

**TRADE（8087）**

```powershell
$env:TRADE_DB_URL      = "jdbc:mysql://127.0.0.1:3307/trade?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true"
$env:TRADE_DB_PASSWORD = "changeme"
$env:TRADE_REDIS_URI   = "redis://localhost:6379/0"
node scripts/run-service.mjs trade
```

**DELIVERY（8084）**

```powershell
$env:DELIVERY_DB_URL      = "jdbc:mysql://127.0.0.1:3307/delivery?useUnicode=true&characterEncoding=utf8&serverTimezone=UTC&useSSL=false&allowPublicKeyRetrieval=true"
$env:DELIVERY_DB_PASSWORD = "changeme"
node scripts/run-service.mjs delivery
```

**AICORE（8083，Python）** —— 缺任何一项都会拒绝启动：

```powershell
cd services\aicore
$env:AICORE_MYSQL_HOST   = "127.0.0.1"
$env:AICORE_MYSQL_PORT   = "3307"
$env:AICORE_MYSQL_USER   = "root"
$env:AICORE_MYSQL_PASSWORD = "changeme"
$env:AICORE_MYSQL_DATABASE = "aicore"
$env:AICORE_MYSQL_POOL_SIZE = "5"
$env:AICORE_MYSQL_MAX_OVERFLOW = "10"
$env:AICORE_REDIS_HOST   = "127.0.0.1"
$env:AICORE_PROVIDER     = "mock"
$env:AICORE_INTERNAL_TOKEN = "changeme"
$env:AICORE_DAILY_QUOTA_PER_ACCOUNT = "1000"
$env:AICORE_DAILY_BUDGET_TOTAL = "100000"
.\.venv\Scripts\python.exe -m uvicorn aicore.main:app --port 8083
```

**ASSIST（8082，Python）** —— 有 mock provider，无 API Key 也能跑：

```powershell
cd services\assist
$env:ASSIST_PORT = "8082"
$env:ASSIST_REDIS_URL = "redis://127.0.0.1:6379/3"
$env:ASSIST_NACOS_ENABLED = "false"
.\.venv\Scripts\python.exe -m uvicorn assist.main:app --port 8082
```

> 两个 Python `.venv` 本机已存在。若换机器：`python -m venv .venv` 然后 `.\.venv\Scripts\pip install -e ".[dev]"`。
> 端口必须显式给（ASSIST 代码缺省是 8000，不是 8082）。

**最后再起网关**（它要能连上所有下游）：

```powershell
$env:GATEWAY_JWT_SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$env:GATEWAY_REDIS_HOST = "localhost"
node scripts/run-service.mjs gateway
```

### 4.3 一把梭探活（复制整段跑）

```powershell
$checks = [ordered]@{
  'ACC      8080' = 'http://127.0.0.1:8080/acc/captcha'
  'GATEWAY  8081' = 'http://127.0.0.1:8081/gateway/health'
  'ASSIST   8082' = 'http://127.0.0.1:8082/assist/health'
  'AICORE   8083' = 'http://127.0.0.1:8083/health'
  'DELIVERY 8084' = 'http://127.0.0.1:8084/health'
  'CRED     8085' = 'http://127.0.0.1:8085/cred/merchants/audit'
  'PROD     8086' = 'http://127.0.0.1:8086/health'
  'TRADE    8087' = 'http://127.0.0.1:8087/health'
  'PROFILE  8088' = 'http://127.0.0.1:8088/health'
  'PC       5173' = 'http://localhost:5173/'
}
foreach ($k in $checks.Keys) {
  $code = curl.exe -s -o NUL -w "%{http_code}" --max-time 3 $checks[$k]
  "{0,-16} {1}" -f $k, $code
}
```

**期望输出**（`CRED` 那行是 401 才是对的）：

```text
ACC      8080     200
GATEWAY  8081     200
ASSIST   8082     200
AICORE   8083     200
DELIVERY 8084     200
CRED     8085     401
PROD     8086     200
TRADE    8087     200
PROFILE  8088     200
PC       5173     200
```

状态码怎么读：

| 码 | 含义 |
|---|---|
| `200` | 就绪 |
| `401` | 活着，且鉴权生效（CRED 的公开查询端点就应该是 401） |
| `404` | 无此路由 / 无此控制器（`code=3006`） |
| `500` + `code=5000` | **这个服务没有 `/health` 映射**（ACC、CRED），不是没起来 |
| `502` / `503` | 下游没起 |
| `000` | 连不上（端口没监听 / 用错了 `127.0.0.1` 还是 `localhost`） |

---

## 5. 可选：登录一次（把 ACC 真链路走通）

前置：ACC 已按 §4.2 用**真库**启动，且 Redis 在跑。

### 5.1 造一个账户（注册走实名通道，本机不可用，只能种子）

```powershell
# 生成 SQL（用 cmd /c 包一层：PowerShell 的 > 会写成 UTF-16，mysql 读不了）
New-Item -ItemType Directory -Force .tmp | Out-Null
cmd /c "node scripts/seed-acc-account.mjs 13800001111 1001 > .tmp\seed.sql"

# 灌进库
cmd /c "docker exec -i minsheng-mysql mysql -uroot -pchangeme acc < .tmp\seed.sql"
```

### 5.2 四步登录链

```powershell
# 1) 取验证挑战
$cap  = Invoke-RestMethod "http://127.0.0.1:8080/acc/captcha"
$capId = $cap.data.captchaId

# 2) 拿答案（二选一）
#    a. 开了 ACC_CAPTCHA_TEST_MODE=true 时，接口直接告诉你答案
$ans  = (Invoke-RestMethod "http://127.0.0.1:8080/acc/captcha/test-answer?captchaId=$capId").data.answer
#    b. 没开测试模式时，从 Redis 取：值是 "SLIDER:<偏移量>"
# $ans  = (docker exec minsheng-redis redis-cli GET "acc:captcha:$capId") -split ':'

$offset = [int]($ans -split ':')[-1]

# 3) 换一次性票据（verifyToken，5 分钟、一次性）
$verify = Invoke-RestMethod -Method Post "http://127.0.0.1:8080/acc/captcha/verify" `
  -ContentType 'application/json' `
  -Body (@{ captchaId = $capId; offsetX = $offset } | ConvertTo-Json)
$verify.data.success        # 期望 True

# 4) 登录（小程序端端点，token 全走响应体，最适合命令行验）
$session = Invoke-RestMethod -Method Post "http://127.0.0.1:8080/acc/auth/miniprogram/login" `
  -ContentType 'application/json' `
  -Body (@{ mobile = '13800001111'; captchaToken = $verify.data.verifyToken } | ConvertTo-Json)
$session.data.accountId     # 期望 acc_1001
$session.data.accessToken   # 有值即成功
```

> 答案存在 Redis，键是 `acc:captcha:<captchaId>`，取一次即失效（`GETDEL`）。**不要把答案写进任何文件**。
> 想在浏览器里登录而不是命令行：前端指网关（§3.4），在登录页输 `13800001111`，滑块拖到答案位置（容差 ±5px）。

---

## 6. 故障速查（这几条我本机都撞过或核对过）

| 症状 | 原因 / 处置 |
|---|---|
| **`http://127.0.0.1:5173/` 打开返回 000 / 打不开** | PC dev server 只监听 IPv6 回环。改用 `http://localhost:5173/` |
| 页面接口全红、全是 mock 或全是 404 | `.env.local` 里的 `VITE_API_BASE_URL` / `VITE_MSW_ENABLED` 改完**没重启** dev server。Vite 只在启动期读环境变量 |
| `pnpm -v` 不是 9.14.0 / `pnpm install` 报 engine 不支持 | 先 `corepack enable`；仍不对就 `corepack prepare pnpm@9.14.0 --activate`。**不要**换成本机全局 pnpm 11 硬装。若 `pnpm` 命令本身不可用，把命令里的 `pnpm` 直接换成 `corepack pnpm`（本机实测 `corepack pnpm -v` = 9.14.0，可直接用） |
| `pnpm test --coverage` 报 `Unknown option: 'coverage'` | pnpm 9 把 `test` 变成内置命令了。用 `pnpm run test --coverage` 或 `pnpm test:coverage` |
| `node scripts/run-service.mjs xxx` 说「找不到可执行包」 | jar 没构建：`mvn -o -q -DskipTests package`（本机 8 个 jar 已存在，通常不会遇到） |
| 说「缺少必需环境变量（N 项）」 | 脚本会逐行列出变量名（不打印取值）。按 §4.2 补齐即可；`--dry-run` 只校验不启动 |
| ACC 起不来：`Cannot load driver class` / 连接异常 | `ACC_DB_URL` 前缀必须是 `jdbc:mariadb://`，不能是 `jdbc:mysql://` |
| 报 `Access denied for user 'root'@'localhost'` | 本机另有原生 mysqld 占了 127.0.0.1:3307，Docker 只能绑 0.0.0.0:3307，应用连到了原生实例。停掉原生实例，或改用 3308 映射 |
| `GET /acc/health` 或 `/cred/health` 回 500 + `code=5000` | 这两个服务**没有 `/health` 映射**，属正常。按 §4.3 的表用各自探活地址 |
| PowerShell 里 `<` 重定向报错 | PowerShell 不支持 `<`。用 `cmd /c "mysql ... < seed.sql"` 或 `docker exec -i` |
| 起了两个服务后端口串了 | 同一个窗口残留了上一个的 `SERVER_PORT`。**一服务一窗口**，或每次显式设 `SERVER_PORT` |
| 到处 401 | 网关只认短 token。登录/验证码类端点在白名单里，业务端点需要 `Authorization: Bearer <accessToken>` |
| `git` 报 `detected dubious ownership` | `git config --global --add safe.directory "C:/soft/progrom/Livelihood-Platform"` |
| 受限沙箱里 `vite` / `vitest` 报 `spawn EPERM`、`mvn` 起不来 | 权限问题不是代码问题。请在普通（完全权限）终端里跑，不要放在受限沙箱里 |

---

## 7. 停止与清理

```powershell
# 业务服务：各自窗口 Ctrl+C

# 依赖容器
docker compose -f infra/docker-compose.yml down        # 停容器，保留数据卷
docker compose -f infra/docker-compose.yml down -v     # 连数据一起删（下次启动库是空的，需重新建库+种子）

# 看库表（可选，起 adminer 后 http://localhost:8089，server 填 mysql）
docker compose -f infra/docker-compose.yml --profile optional up -d
```

脏文件清理：`apps/pc/.env.local`（保留，属本地配置）、`.tmp/seed.sql`（用完删，别提交）。

---

## 8. 想跑测试基线（不是"跑起来"，是"跑门禁"）

```powershell
pnpm lint && pnpm typecheck && pnpm test    # 前端：预期 253 文件 / 3156 用例
mvn -q verify                               # Java：8 模块，内嵌 MariaDB，不用先装库
cd services\assist;  .\.venv\Scripts\pytest -q
cd services\aicore;  .\.venv\Scripts\pytest -q --ignore=tests/unit/test_task_runner.py
```

`pnpm test` 有一个已知偶发失败（`apps/pc/src/routes/acceptance.test.tsx` 的直达渲染断言，并发负载下超时），隔离复跑全绿；aicore 有已知红项，定性和归属登记在 `BASELINE.md` 第二节。**没跑过的数字不要当结论**，跑完记到 `BASELINE.md`。

---

## 9. 路线 D：Docker 一键全栈（推荐给别人 / 干净机器）

不需要本机 JDK / Maven / Python，也不需要事先 `mvn package`；只要 Docker Desktop 在跑（灌种子脚本额外要 Node）。完整步骤、常见问题与未实测项见 [成果/09-源码下载与Docker运行.md](成果/09-源码下载与Docker运行.md)，这里是压缩版。

**① 准备 `.env` → ② 构建并启动**（Git Bash 写法；PowerShell 把 `cp` 换成 `Copy-Item`）：

```bash
cp infra/.env.handover.example infra/.env.handover   # 演示占位值可直接用；也可 node scripts/gen-handover-env.mjs 生成随机值
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover up -d --build
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover ps -a   # 等 13 个常驻容器 healthy + trade-month-init Exited (0)
```

**③ 访问**：H5 <http://localhost:5173/>、网关健康检查 <http://localhost:8081/gateway/health>；演示账号 13800001111（CONSUMER）/ 13800002222（MERCHANT）/ 13800003333（REGULATOR）。

**④ 灌种子**（基础编排里 MySQL 不映射宿主端口，种子脚本用 `docker exec`；`MYSQL_PWD` 取 `infra/.env.handover` 里的 `MYSQL_ROOT_PASSWORD`）：

```bash
export MYSQL_PWD='<infra/.env.handover 里的 MYSQL_ROOT_PASSWORD>'
export MYSQL_CONTAINER=minsheng-handover-mysql-1
export CRED_CONTAINER=minsheng-handover-cred-1
node scripts/seed-demo-data.mjs --apply && node scripts/seed-demo-data.mjs --verify
```

**⑤ 停止**：`docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover down`（`down -v` 会连数据卷一起删）。

注意：
- 首次构建 9 个应用镜像约 25–30 分钟，起栈前宿主空闲内存要 ≥4 GiB；实测全栈起来后只剩 1.7–1.9 GiB，内存紧张时先起 6 容器子集：`docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover up -d --no-deps mysql redis acc cred gateway h5`（子集里没有 prod/profile/trade/delivery/aicore/assist，相关页面不可用）。
- 镜像不随仓库分发，首次必须 `--build` 本机构建（要联网拉基础镜像与 Maven/pip 依赖）。
- 实测记录（2026-12-28）：12 个常驻容器 healthy、`trade-month-init` 退出 0；子集（mysql/redis/acc/cred/gateway/h5）上首页、网关健康检查、验证码、种子、登录均通过。2026-12-29 新增演示实名通道替身 `realname-demo`（仅本地演示、非生产）与「注册演示」：全新手机号「取验证码 → verify → register → 自动实名回传 → REALNAMED → 登录」在 Docker 子集（mysql、redis、realname-demo、acc、gateway）实测通过；现在为 13 个常驻容器 / 13 个 healthcheck，全量 13 个一起 healthy 未复测。全栈业务逐页走查、Linux/macOS、改端口等未实测（见 09 文档第 11 节）。

---

## 附录：本机验证状态（2026-12-14）

我（DSH Agent）在这台机器上能做的验证与结果，方便你判断哪一步可能出问题：

| 环节 | 状态 | 说明 |
|---|---|---|
| 版本探测（node/java/mvn/python/docker） | ✅ 已实测 | Node 24.8.0、JDK 17.0.21、Maven 3.9.16、Python 3.12.10、Docker Desktop 在跑 |
| 产物就位（`node_modules`、8 个 jar、2 个 `.venv`、MSW worker 脚本） | ✅ 已实测 | 不需要重新 install / package |
| `node scripts/run-service.mjs acc --dry-run` | ✅ 实测通过 | 输出「前置校验通过」，jar 路径与端口 8080 正确 |
| `node scripts/run-service.mjs cred --dry-run` | ✅ 实测通过 | 正确报出缺 `CRED_HMAC_KEY` / `CRED_CRYPTO_KEY` 两项 |
| `pnpm dev:pc`（路线 A 那条命令） | ✅ 实测启动成功 | 放开权限后跑通：`VITE v5.4.21 ready in 3344 ms`、`➜ Local: http://localhost:5173/`，`apps/pc/.env.local` 已按路线 A 生成好 |
| PC dev server 的监听地址 | ✅ 实测 | 只监听 IPv6 回环：`http://127.0.0.1:5173/` 连不上，`http://localhost:5173/` 可以（§6 坑 1 就是这条） |
| `docker compose up` / `mvn` / `java -jar` | ⚠️ 沙箱拒绝执行 | 沙箱禁止执行这些二进制（`curl`/`java`/`mvn`/`docker` 全被拒）。请在你自己的终端里跑 |

结论：**路线 A 已经实测跑通**（我在这台机器上起过 `pnpm dev:pc`，服务正常监听 5173）。路线 B/C 里要起容器与 Java 进程的步骤被沙箱拦住了，需要你在自己的终端里执行；命令本身按本机实际路径、端口、环境变量名写成，`run-service.mjs` 的前置校验也已实测。若在某一步卡住，把报错贴回来，我按报错改文档。

**2026-12-28 补充**：上面「沙箱拦住」的状态已解除——本机实际起过容器栈与 Java 服务（压测 6 服务 + 网关 18081 + 4 替身；Docker 全栈 12 常驻容器 healthy + `trade-month-init` 退出 0，业务链在 6 容器子集验证），见 `成果/02-压测报告.md` 与 `成果/09-源码下载与Docker运行.md`。全栈 12 容器的业务链路逐页走查未做（内存不足），Linux/macOS 未实测。
