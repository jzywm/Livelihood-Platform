# perf —— ACC 四跳压测运行手册（任务 5.1）

> 变更：`add-load-test-harness` · 口径：design **D2 / D4 / D5 / D8 / D9 / D10 / D12** · 覆盖表：`perf/COVERAGE.md`
> 相邻文档：`perf/report-template.md`（报告模板，5.3）· `testdata/README.md`（跑什么）· `testdata/reset/README.md`（重置）· `testdata/fixtures/wiremock/README.md`（实名替身）· `docs/standards/06-环境搭建与本地运行.md`（通用起服务）

本手册只交代「怎么把这一轮跑起来、跑完的东西放哪」。**结果怎么写成报告见 `perf/report-template.md`。**
本手册里的每一个属性名、路径、文件名都取自仓库实测资产（`perf/acc-load-test.jmx`、`perf/scripts/*`、`testdata/*`），不是示例值。

---

## 0. 验证状态（MUST 先读）

| 项 | 状态 | 证据 |
|---|---|---|
| 计划结构自证 | **已静态核对** | `node perf/scripts/verify-plan.mjs` → exit 0，`OK 421 passed, 0 failed` |
| 冒烟组与 openapi 一致 | **已静态核对** | `node perf/scripts/generate-smoke.mjs --check` → exit 0，`operations: 144（基线 142 + gateway 2 = 144）`、`covered/uncovered : 83/61` |
| 文档一致性 | **已静态核对** | `node scripts/check-doc-consistency.mjs` → exit 0，`PASS 19 / FAIL 0 / SKIP 3` |
| 本手册的路径/命令存在性 | **已静态核对** | §9.2，逐条 `Test-Path` 全部命中 |
| JMeter 属性名 ↔ JMX `${__P(...)}` | **已静态核对** | §9.3，差异 0 |
| 结果后处理（摘要 / 速率曲线） | **已在合成 JTL 上跑通** | §9.4，产物文件名与 §5 一致 |
| **按本手册在干净环境从零跑通一轮** | **未执行（待环境补跑）** | 本机已有 JMeter 5.6 解压包，但未按本手册从零跑通一轮；补跑清单见 §8 |

**因此：本手册的验证项「按手册在干净环境从零跑通一轮」当前是 BLOCKED，不得写「已验证跑通」。**
在 §8 全绿并附上一份归档目录之前，任何文档、日报、报告都**不得**引用本手册声称「已跑通」。

补跑需要的三样东西（JMeter 已解压但未加入 PATH，JMETER_HOME 与运行依赖见下）：

```powershell
# ① JMeter 命令是否在 PATH（为空 → 用 §1.2 的绝对路径）
(Get-Command jmeter -ErrorAction SilentlyContinue).Source
# ② JMETER_HOME 是否设置（本机为空）
$env:JMETER_HOME
# ③ 依赖件是否在跑（本机无输出 → 未起）
Get-NetTCPConnection -State Listen -LocalPort 3307,6379,9999,8080,8081 -ErrorAction SilentlyContinue |
  Select-Object LocalPort, OwningProcess
```

---

## 1. 前置条件

### 1.1 版本矩阵

| 组件 | 版本 | 为什么是这个版本 | 本机实测 |
|---|---|---|---|
| JDK | **17** | 各服务 `pom.xml` 的 `maven.compiler.release=17`；ACC 与 WireMock 都要它 | 17.0.2 ✅ |
| Maven | 3.9+（`docs/standards/06` §一 标准口径）；**仓库基线为 3.8.1** | 聚合构建入口是根 `pom.xml` | 3.8.1 ✅（`BASELINE.md` 同值） |
| Node.js | **24.8.x**（`>=24.8 <25`） | `run-load.ps1` 用 node 跑 `summarize-jtl.mjs` / `rate-curve.mjs`；`engine-strict` | v24.8.0 ✅ |
| MySQL | **8**（实测口径 8.0.35），宿主 **3307**，库 **`acc`** | 流水按月分表；`infra/docker-compose.yml` 映射 3307 避开本机 3306 | compose 用 `mysql:8.0.35` |
| Redis | **7**（`redis:7-alpine`），6379 | ACC 会话族 / 验证码挑战 / 吊销名单；网关限流与吊销**同实例** | compose 已定义 |
| JMeter | **5.6** | design D2（与 `test-plan.md` §3.3 既定口径一致） | ✅ `.tmp/tools/jmeter/apache-jmeter-5.6` 已解压，冒烟 EXIT=0（未加入 PATH） |
| `PreciseThroughputTimer` | **JMeter 5.6 核心自带** | 位于 `lib\ext\ApacheJMeter_components.jar` 的 `org/apache/jmeter/timers/poissonarrivals/`；**不需要任何插件** | ✅ 冒烟 EXIT=0，`jmeter.log` 无 `CannotResolveClassException` |
| MySQL Connector/J | 版本由根 `pom.xml` 的 Spring Boot BOM 决定（**不要手写版本号**） | JMX 的 JDBC 连接池写死驱动 `com.mysql.cj.jdbc.Driver` | ✅ 本机为 9.2.0，已放入 `.tmp/tools/jmeter/apache-jmeter-5.6/lib/` |
| WireMock | **3.9.1 standalone** | design D3；`testdata/fixtures/wiremock/mappings` 是官方 stub 格式 | ✅ `%USERPROFILE%\.m2\repository\org\wiremock\wiremock-standalone\3.9.1\wiremock-standalone-3.9.1.jar`（17,138,851 B） |

### 1.2 JMeter 5.6（用户自行下载；仓库不 vendor）

1. 下载 Apache JMeter **5.6** 的二进制包（官方下载页的 `apache-jmeter-5.6.zip`），解压到任意目录，例如 `D:\tools\apache-jmeter-5.6`。
2. 设置 `JMETER_HOME` 并把 `bin` 加入 `PATH`（本仓库的 `run-load.ps1` 默认按命令名 `jmeter` 调用）：

```powershell
$env:JMETER_HOME = 'D:\tools\apache-jmeter-5.6'
$env:PATH = "$env:JMETER_HOME\bin;$env:PATH"
# 版本门槛：run-load.ps1 会自己校验这一段（不匹配 5.6 直接退出码 2）
& "$env:JMETER_HOME\bin\jmeter.bat" -v
```

3. `jmeter.bat` 的完整路径就是 `%JMETER_HOME%\bin\jmeter.bat`。不便改 `PATH` 时，用脚本参数直接指过去：

```powershell
pwsh -File perf/scripts/run-load.ps1 -JmeterBin "$env:JMETER_HOME\bin\jmeter.bat"
```

4. **不需要安装 `PreciseThroughputTimer`（PTT）插件。** 该类属 JMeter 5.6 核心：`%JMETER_HOME%\lib\ext\ApacheJMeter_components.jar` 内 `org/apache/jmeter/timers/poissonarrivals/PreciseThroughputTimer.class`，同包还有 `BeanInfo` 与资源文件。
   - 本机实测：`jmeter-plugins.org/repo/` 全文（514,854 字节）**无 `Precise`**；已放入 `lib\ext` 的第三方插件 jar 也不含该类。
   - **插件管理器 CLI 在本机不可用**：三个 jar 虽下载成功，但卡在 `Starting JMeter Plugins modifications` 后 `exit 1`，伴生 `Windows RegCreateKeyEx(...) error code 5`。确需其它插件时只能手工放入 `lib\ext`；PTT 不需要此步骤。
   - 本机冒烟（Git Bash）：在 JMeter 目录执行 `bin/jmeter -n -t ../../ptt-smoke.jmx`（目标为 `.tmp/tools/ptt-smoke.jmx`）退出码 0；Windows PowerShell 对应 `& .\bin\jmeter.bat -n -t ..\..\ptt-smoke.jmx`。`jmeter.log` 中 `CannotResolveClassException` 计数为 0。

   `run-load.ps1` 目前仍保留一项与本压测无关的遗留插件预检（缺件时退出码 2）；未装该非必需插件时可加 `-SkipPluginCheck`，这不会影响 PTT。PTT 是否可用以 `jmeter.log` 无 `CannotResolveClassException` 和 §4.1 冒烟为准。（注意：`run-load.ps1` 的旧报错文字仍沿用「缺少 Precise Throughput Timer 插件」口径，极易误判；该检查与 PTT 无关，按上句跳过即可。）

5. **把 MySQL Connector/J 放进 `%JMETER_HOME%\lib\`**（不是 `lib\ext\`；JDBC 驱动由 JMeter 的类加载器从 `lib` 加载）：

```powershell
# 版本由根 pom 的 BOM 决定，命令里不写版本号（本机 m2 里没有该件，需能访问 Maven Central）
mvn -q -f services/cred/pom.xml dependency:copy-dependencies `
  -DincludeArtifactIds=mysql-connector-j -DoutputDirectory=.tmp/tools
Copy-Item .tmp\tools\mysql-connector-j-*.jar "$env:JMETER_HOME\lib\"
```

> 驱动获取命令本轮**未在装好 JMeter 的机器上复核**，属 §8 补跑项；参数是 `maven-dependency-plugin` 的公开参数，输出以实际执行为准。

### 1.3 依赖件（MySQL / Redis）

```powershell
# 仓库根执行：MySQL 8（宿主 3307）+ Redis 7（6379）
docker compose -f infra/docker-compose.yml up -d

# 首次必须手工建 acc 库：compose 只建了 MYSQL_DATABASE 的默认库（minsheng），
# ACC 的 Flyway 只建表、不建库。缺库时 ACC 启动即失败（连不上 / 迁移失败）。
docker exec -i minsheng-mysql mysql -uroot -pchangeme `
  -e "CREATE DATABASE IF NOT EXISTS acc DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
```

ACC 的迁移 `V1__acc_schema.sql` → `V4__acc_realname_mobile_hash.sql` 由启动期 Flyway 自动执行（**V1 / V2 / V3 / V4 四级**）：

- `V3__acc_wallet_flow_months.sql` 补 202609–202612 四张 `wallet_flow` 月表（**本轮写路径落在 `wallet_flow_202612`**，缺 V3 会报 `Table 'acc.wallet_flow_202612' doesn't exist`）；
- `V4__acc_realname_mobile_hash.sql` 给 `realname_record` 增列 `mobile_hash`（D12 修复，回填链路见 §7.1）。

> ⚠️ 这两个迁移文件在本轮交付时**尚未提交**（`git status` 里仍是 `??` 未跟踪）。干净 clone 的基线提交里没有它们，必须先确认文件在工作区并让 Flyway 跑到 V4：缺 V3 = 写路径缺表；缺 V4 = 登录因 `mobile_hash` 未回填而 `401 + 2001`（§7.1 的两条确认）。

### 1.4 GUI 只用于编排，运行必须 CLI（D2）

- **GUI（`jmeter.bat` 双击）只做三件事**：打开 `perf/acc-load-test.jmx` 看结构、改断言、单次调试。
- **正式运行一律 CLI**：`jmeter -n -t ... -l ... -q ... -e -o ...`（`run-load.ps1` 已经封好）。GUI 运行会因监听器、界面重绘与事件队列产生严重失真，测出来的 P95 不能进报告。
- 结果文件也不是 GUI 产物：GUI 不能生成 HTML Dashboard、不能重算 429 与失败率，§5 的归档清单要求这些文件齐全。

---

## 2. 环境变量

### 2.1 ACC 启动变量（`node scripts/run-service.mjs acc`）

| 变量 | 映射的配置项 | 本手册取值 | 缺失/错配的后果 |
|---|---|---|---|
| `ACC_DB_URL` | `acc.db-url` | `jdbc:mariadb://127.0.0.1:3307/acc?useUnicode=true&characterEncoding=utf8` | 空 = 占位数据源，任何 DB 调用明确失败（登录恒 `5000`） |
| `ACC_DB_USER` | `acc.db-user` | `root`（默认值就是 `root`） | — |
| `ACC_DB_PASSWORD` | `acc.db-password` | `changeme`（compose 的 `MYSQL_ROOT_PASSWORD` 默认值） | 连不上即启动失败 |
| `ACC_CAPTCHA_TEST_MODE` | `acc.captcha.test-mode` | **`true`** | 不开 = `GET /acc/captcha/test-answer` 恒 `404`，第 4 跳必失败（§6.4） |
| `ACC_REDIS_HOST` | `acc.redis.host` | `localhost` | 空 = 验证码挑战与哈希链尾走进程内实现（边界见 §2.5） |
| `ACC_REDIS_PORT` | `acc.redis.port` | `6379` | — |
| `ACC_REDIS_PASSWORD` | `acc.redis.password` | 空（compose 未设口令） | — |
| `ACC_SESSION_STORE` | `acc.session.store` | **`redis`** | 配了 `ACC_REDIS_HOST` 却留 `memory` = **启动失败**（C1/R-A11 双向校验） |
| `ACC_INTERNAL_TOKEN` | `acc.internal-token` | 与 JMeter 的 `-JaccInternalToken` **必须同值** | 回调 / 内部写被拒（401） |
| `ACC_CALLBACK_SECRET` | `acc.callback-secret` | 与 JMeter 的 `-JaccCallbackSecret` **必须同值** | 回调验签失败 `code=4001` |
| `ACC_JWT_SECRET` | `acc.jwt-secret` | 无需改（默认测试值） | — |
| `SERVER_PORT` | `server.port` | 缺省 8080 | 改端口要同步改 §2.3 的 `accDirectPort` / `gatewayBase` |
| `ACC_CHANNEL_REALNAME_BASE_URL` | `acc.channel.realname-base-url` | 可省（默认就是 `http://localhost:9999`） | 替身换端口时才需要设 |
| `SPRING_PROFILES_ACTIVE` | — | **不设**（或任何非 `prod` 值） | `prod` + `ACC_CAPTCHA_TEST_MODE=true` = 启动 fail-fast（spec 要求） |

默认值来源：`services/acc/src/main/resources/application.yml` 与 `services/acc/src/main/java/com/msz/acc/config/AccProperties.java`。

> **不要把 `ACC_DB_URL` 写成 `jdbc:mysql://`**：ACC 只依赖 `mariadb-java-client`（`pom.xml` 明确钉死驱动 `org.mariadb.jdbc.Driver`），写 MySQL 前缀会因找不到 `com.mysql.cj.jdbc.Driver` 启动失败。反过来，**JMeter 侧的 `-JaccJdbcUrl` 必须是 `jdbc:mysql://`**（JMeter 用 Connector/J）。两处前缀不同是刻意的，不是笔误。

> **端口口径（2026-12-17 实测）**：ACC 服务端口是 **8080**；`3307` 是 ACC 所用 MySQL 的宿主端口，不是 ACC 的监听端口。`ACC_DB_URL` 与 JMeter 的 `-JaccJdbcUrl` 写 `127.0.0.1:3307` 指的是数据库；本机既有的 `3306` 不是本压测口径。`services/acc/.env.example`、`infra/docker-compose.yml` 与 `docs/standards/06-环境搭建与本地运行.md` 均为 3307。

### 2.2 网关（走网关的三跳与冒烟组需要）

| 变量 | 取值 | 说明 |
|---|---|---|
| `GATEWAY_JWT_SECRET` | 真实 HS256 密钥（32 字节 hex） | 空即 fail-fast；生成：`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `GATEWAY_STORE` | `redis`（默认） | 与 ACC **同一 Redis 实例**，否则 `revoked:jti:{jti}` 不共享（登出/踢人失效） |
| `GATEWAY_REDIS_HOST` / `GATEWAY_REDIS_PORT` | `localhost` / `6379` | 与 ACC 的 `ACC_REDIS_HOST` 指向同一实例 |
| `GATEWAY_ACC_URI` | `http://localhost:8080`（默认） | ACC 换端口时才改 |

> 网关**内部接口前缀拦截**：`/api/v1/acc/internal/` 与 `/api/v1/acc/realname/callback` 在网关侧直接 `404 + 3006`，不转发下游。所以 JMX 里第 2 跳（回调）与第 4 跳写（`/acc/internal/wallet/flows`）都**直连 ACC 8080**，第 1、3、5、6、7 跳走网关 8081。这不是配错，是计划设计（见 `services/gateway/src/main/resources/application.yml` 的 `gateway.internal-paths`）。

### 2.3 JMeter 侧：`run-load.ps1` 参数 与 `-J` 属性全表

`run-load.ps1` **不传 `-J`**，它把全部属性写进**系统临时目录**的 `acc-load-<guid>.properties`（`%TEMP%\acc-load-<32 位 guid>.properties`）再用 `-q` 加载，运行结束在 `finally` 里**立即删除**；脚本还会校验该路径不在仓库内，命中仓库前缀就直接 `Fail`（退出码 2）拒绝写入。这样既避开 JDBC URL 里 `&` 被 `cmd.exe` 当命令分隔符，也让令牌/口令既不进命令行、也不落进 `perf/results/`。手工直跑 JMeter 时才用 `-J`，两种写法必须落到**同一组属性名**：

| `-J` 属性名 | JMX 里的变量名 | JMX 内默认值 | 必填 |
|---|---|---|---|
| `-JaccThreads` | （采样器直接 `__P`） | `500` | 否 |
| `-JaccLoops` | （采样器直接 `__P`） | `20` | 否 |
| `-JaccGatewayBase` | `gatewayBase` | `http://127.0.0.1:8081` | 否 |
| `-JaccGatewayHost` | `gatewayHost` | `127.0.0.1` | 否 |
| `-JaccGatewayPort` | `gatewayPort` | `8081` | 否 |
| `-JaccDirectBase` | `accBase` | `http://127.0.0.1:8080` | 否 |
| `-JaccDirectHost` | `accDirectHost` | `127.0.0.1` | 否 |
| `-JaccDirectPort` | `accDirectPort` | `8080` | 否 |
| `-JaccInternalToken` | `internalToken` | **空** | **是** |
| `-JaccCallbackSecret` | `callbackSecret` | **空** | **是** |
| `-JaccJdbcUrl` | `jdbcUrl` | `jdbc:mysql://127.0.0.1:3307/acc?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC&characterEncoding=utf8` | 否 |
| `-JaccJdbcUser` | `jdbcUser` | **空** | **是** |
| `-JaccJdbcPassword` | `jdbcPassword` | **空** | **是** |
| `-JaccCsvPath` | `csvPath` | `testdata/accounts/mobiles-10k.csv`（**相对启动目录**） | 否 |
| `-JaccCallbackTemplate` | `callbackTemplatePath` | `testdata/fixtures/callback-template.json`（**相对启动目录**） | 否 |
| `-JaccResultDir` | `resultDir` | `perf/results` | 否（`run-load` 用 `-l <jtl>` 覆盖，不依赖它） |
| `-JaccJtlPath` | `jtlPath` | `perf/results/acc-load.jtl` | 否（同上） |
| `-JaccAicoreHost` | `aicoreHost` | `127.0.0.1` | 否（冒烟组用） |
| `-JaccAicorePort` | `aicorePort` | `8083` | 否（冒烟组用） |
| `-JaccAssistHost` | `assistHost` | `127.0.0.1` | 否（冒烟组用） |
| `-JaccAssistPort` | `assistPort` | `8082` | 否（冒烟组用） |
| `-JaccCredHost` | `credHost` | `127.0.0.1` | 否（冒烟组用） |
| `-JaccCredPort` | `credPort` | `8085` | 否（冒烟组用） |
| `-JaccDeliveryHost` | `deliveryHost` | `127.0.0.1` | 否（冒烟组用） |
| `-JaccDeliveryPort` | `deliveryPort` | `8084` | 否（冒烟组用） |
| `-JaccProdHost` | `prodHost` | `127.0.0.1` | 否（冒烟组用） |
| `-JaccProdPort` | `prodPort` | `8086` | 否（冒烟组用） |
| `-JaccProfileHost` | `profileHost` | `127.0.0.1` | 否（冒烟组用） |
| `-JaccProfilePort` | `profilePort` | `8088` | 否（冒烟组用） |
| `-JaccTradeHost` | `tradeHost` | `127.0.0.1` | 否（冒烟组用） |
| `-JaccTradePort` | `tradePort` | `8087` | 否（冒烟组用） |

`run-load.ps1` 的等价参数（推荐用法，口令从环境变量进）：

| 参数 | 默认值 | 落到哪个属性 |
|---|---|---|
| `-JmeterBin` | `jmeter` | 不落属性，直接决定调用哪个可执行文件 |
| `-Threads` | `500` | `accThreads` |
| `-Loops` | `20` | `accLoops` |
| `-GatewayBase` / `-AccBase` + 7 个服务 `-*Base` | 见上表默认端口 | `accGateway*` / `accDirect*` / `accAicore*` … |
| `-InternalToken` | `$env:ACC_INTERNAL_TOKEN` | `accInternalToken` |
| `-CallbackSecret` | `$env:ACC_CALLBACK_SECRET` | `accCallbackSecret` |
| `-JdbcUrl` | `$env:ACC_JDBC_URL`，否则上表的 `jdbc:mysql://127.0.0.1:3307/acc?...` | `accJdbcUrl` |
| `-JdbcUser` | `$env:ACC_JDBC_USER` | `accJdbcUser` |
| `-JdbcPassword` | `$env:ACC_JDBC_PASSWORD` | `accJdbcPassword` |
| `-ResultDir` | 空 → `perf\results\acc-load-<yyyyMMdd-HHmmss>` | 不落属性，决定 `-l/-j/-o` 三个路径 |
| `-ExpectedSeconds` | `600` | 传给 `summarize-jtl.mjs` / `rate-curve.mjs` 做墙钟判定 |
| `-SkipVersionCheck` | 关 | 跳过 JMeter 5.6 版本校验（**结果口径不再保证**） |
| `-SkipPluginCheck` | 关 | 跳过 `run-load.ps1` 中与本压测无关的遗留插件预检（缺件时脚本以退出码 2 提前拦下）。PTT 属 JMeter 核心，不依赖该插件，跳过不会导致 PTT 缺失 |
| `-NoDashboard` | 关 | 追加 `-e -o` 之外的跳过：不生成 `html/` |
| `-CheckWallClock` | 关 | 给两个 node 脚本加 `--check`：失败率>1%、JDBC 断言失败、墙钟超差都会以退出码 1 结束 |

### 2.4 三个「必须两端一致」的值

| 值 | 压测端 | 被测端 | 不一致的症状 |
|---|---|---|---|
| 内部令牌 | `-JaccInternalToken` | ACC `acc.internal-token` | 回调 / 内部写 `401` |
| 回调密钥 | `-JaccCallbackSecret` | ACC `acc.callback-secret` | 回调 `code=4001`（验签失败） |
| JDBC 连接 | `-JaccJdbcUrl` / `-JaccJdbcUser` / `-JaccJdbcPassword` | 同一个 MySQL 3307 / `acc` 库 | JDBC 采样全失败，`ASSERT-JDBC-账户行存在` 与 TEARDOWN 增量断言同时红 |

**最省心的做法是只维护一份环境变量**：ACC 与 `run-load.ps1` 都读 `ACC_INTERNAL_TOKEN` / `ACC_CALLBACK_SECRET`，数据库口令同理。

### 2.5 不起 Redis 的边界（进程内实现）

ACC 有两个独立开关，任何一个配错都会改变语义：

| 能力 | 由什么决定实现 | 进程内实现的适用边界 |
|---|---|---|
| 验证码挑战 / 票据、哈希链链尾 | `ACC_REDIS_HOST` 是否配置（`AccConfiguration#stringRedisOps`） | 只在**单个 ACC 进程内**有效：重启即丢（挑战、票据、链尾全消失）；多实例不共享 |
| 会话族 / 吊销名单 | `ACC_SESSION_STORE`（`memory` \| `redis`，默认 `memory`） | `memory` 时网关读不到 `revoked:jti:{jti}` ⇒ 登出/踢人**静默失效** |

合法组合只有两组，其余组合**启动即失败**：`redis` + 非空 host（生产语义）、`memory` + 空 host（本地/测试）。

**本轮压测的实际结论：必须起 Redis 7。** 四跳里第 1、3、5、6、7 跳都走网关，而网关 `GATEWAY_STORE` 默认 `redis`，Redis 不可用时网关侧 fail-closed（限流与吊销名单都在 Redis），表现为 `503 + 5003`，旅程在第 1 跳就整片失败。所以「进程内 Redis」只适用于「直连 ACC、单进程、不验登出」的调试场景，不适用于本手册的正式轮次。

---

## 3. 启动顺序（依赖先起，服务后起）

```
MySQL(3307, 库 acc)  →  Redis(6379)  →  WireMock(9999)  →  ACC(8080, 测试模式)  →  网关(8081)  →  校验探测
```

### 3.1 MySQL + Redis

见 §1.3。确认在听：

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3307,6379 | Select-Object LocalPort, OwningProcess
```

### 3.2 WireMock（实名通道替身，端口 9999）

```powershell
$jar = "$env:USERPROFILE\.m2\repository\org\wiremock\wiremock-standalone\3.9.1\wiremock-standalone-3.9.1.jar"
Test-Path $jar      # 本机实测 True
java -jar $jar --port 9999 --root-dir testdata/fixtures/wiremock --disable-banner
```

- `--root-dir testdata/fixtures/wiremock`：WireMock 从 `<root-dir>\mappings\` 读两个 stub（`realname-authorize.json`、`realname-result.json`，均 `fixedDelayMilliseconds: 3`）。
- ACC 默认 `acc.channel.realname-base-url = http://localhost:9999`，与 9999 对齐，无需额外配置。
- 端口被占时换 `--port`，同时设 `ACC_CHANNEL_REALNAME_BASE_URL` 到同一端口。

自检（两个 200）：

```powershell
curl.exe -sS -X POST 'http://localhost:9999/realname/authorize' -H 'Content-Type: application/json' `
  -d '{"bizId":"rz_1001","mobile":"13800138000","role":"CONSUMER"}' -w "`nHTTP %{http_code}`n"
curl.exe -sS 'http://localhost:9999/realname/result/rz_1001' -w "`nHTTP %{http_code}`n"
```

### 3.3 ACC（8080，测试模式）

```powershell
# 构建（首次或改了 Java 代码后）
mvn -o -q -DskipTests package
# 只要 ACC 的包时：
# mvn -q -pl services/acc -am -DskipTests package     # 产物：services/acc/target/acc-0.1.0-SNAPSHOT.jar

$env:ACC_DB_URL          = 'jdbc:mariadb://127.0.0.1:3307/acc?useUnicode=true&characterEncoding=utf8'
$env:ACC_DB_USER         = 'root'
$env:ACC_DB_PASSWORD     = 'changeme'
$env:ACC_REDIS_HOST      = 'localhost'
$env:ACC_REDIS_PORT      = '6379'
$env:ACC_SESSION_STORE   = 'redis'
$env:ACC_CAPTCHA_TEST_MODE = 'true'
$env:ACC_INTERNAL_TOKEN  = 'acc-internal-test-token'      # 或自定，但要与 JMeter 同值
$env:ACC_CALLBACK_SECRET = 'acc-callback-test-secret'     # 同上
node scripts/run-service.mjs acc
```

启动日志里应能看到 Flyway 执行到 `V4`，以及（因为开了测试模式）**一条** WARN，写明测试模式仅限压测/联调。找不到这条 WARN，就是 `ACC_CAPTCHA_TEST_MODE` 没生效。

### 3.4 网关（8081，冒烟组与走网关的三跳需要）

```powershell
$env:GATEWAY_JWT_SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node scripts/run-service.mjs gateway
curl.exe -sS 'http://127.0.0.1:8081/gateway/health'    # 期望 code=0、redis up
```

网关必须在 ACC 之后起：它启动时要能连上所有下游。

### 3.5 校验探测（**顺序不能省**）

CAPTCHA 测试模式的两条探测——注意必须**先取一个真实挑战**，再拿它的 `captchaId` 去读答案：

```powershell
# ① 取挑战（直连 ACC）
$challenge = curl.exe -sS 'http://127.0.0.1:8080/acc/captcha?type=SLIDER' | ConvertFrom-Json
$challenge.code                      # 期望 0
$challenge.data.captchaId            # cap_ 开头

# ② 用该 captchaId 读答案：开=200，关=404
curl.exe -sS -o NUL -w "%{http_code}`n" `
  "http://127.0.0.1:8080/acc/captcha/test-answer?captchaId=$($challenge.data.captchaId)"
```

**为什么两条都要看**：`CaptchaController#testAnswer` 在「测试模式关闭」与「挑战未知/已过期」两种情况下**都**返回 `404`（空响应体）。拿一个假 `captchaId` 去探测，即使在测试模式开启时也是 `404`，会把「没开」误判成「开了但挑战不存在」。所以第二条探测必须用第 ① 步刚拿到的 `captchaId`。

再看三处链路：

```powershell
# ACC 直连探活（ACC 没有 /health 映射，用 /acc/captcha）
curl.exe -sS -o NUL -w "acc=%{http_code}`n" 'http://127.0.0.1:8080/acc/captcha'
# 网关探活
curl.exe -sS 'http://127.0.0.1:8081/gateway/health'
# WireMock
curl.exe -sS -o NUL -w "wiremock=%{http_code}`n" 'http://localhost:9999/realname/result/rz_1001'
```

### 3.6 数据准备（每轮开跑前）

```powershell
# ① 重置上一轮（识别标记 openid-rz_，禁止 TRUNCATE；可重复执行）
mysql --host=127.0.0.1 --port=3307 --user=root --password=changeme `
      --default-character-set=utf8mb4 --database=acc --verbose --verbose `
      < testdata/reset/reset-testdata.sql
# 判读：test_accounts_selected = 上一轮测试账户数；结尾 remaining_openid_rz = 0
#       紧接着再执行一次，第二次必须 test_accounts_selected = 0 且每条 DELETE 都是 0 rows

# ② 预灌读场景流水（10 万行，生成物不入库；本轮可选，见 §5.3 的判定口径）
node perf/generate-flows.mjs --check testdata/flows/wallet_flow-100k.sql
# 期望：rows=100000 (expected=100000) / per_month=202609:25000,202610:25000,202611:25000,202612:25000 / status=OK
```

> 预灌流水挂到哪批账户上，决定「流水数校验」的期望值：
> - 用默认合成账户块（`900000000000000000`–`…999`）：流水与测试账户无关，`reset-testdata.sql` 不清理它（见 `testdata/reset/README.md` §6）；
> - 用 `--accounts <导出文件>` 挂到本轮测试账户上：能被 reset 一并清理，但必须先跑过一轮、导出 `openid-rz_` 账户 ID。
>
> 两种做法都能跑四跳（旅程只读写自己账户的流水），但**报告的流水数一行必须写明用的哪一种**，否则数字对不上。

---

## 4. 执行命令

> 全部命令在**仓库根**执行（JMX 里的 `testdata/...` 相对路径按启动目录解析；`run-load.ps1` 会自己 `Push-Location` 到仓库根）。

### 4.1 单次旅程调试（先跑这个）

```powershell
$env:ACC_INTERNAL_TOKEN  = 'acc-internal-test-token'
$env:ACC_CALLBACK_SECRET = 'acc-callback-test-secret'
$env:ACC_JDBC_USER       = 'root'
$env:ACC_JDBC_PASSWORD   = 'changeme'

pwsh -File perf/scripts/run-load.ps1 -Threads 1 -Loops 1 -NoDashboard
```

看四件事：`jmeterExit=0`、`summary.json` 里 `journey.total = 8`（一次旅程 = 8 个 `JOURNEY-*` 采样器：注册 / 回调 / 取挑战 / 读答案 / 校验 / 登录 / 业务读 / 业务写；`jdbc.total = 3` 是基线、按 `accountId` 判存在、终值三条断言采样，别混着看）、`jdbc.errors = 0`、登录采样器没有 `LOGIN_2001` 失败消息。

### 4.2 10 次小跑（还没到满量，墙钟判定自动跳过）

```powershell
# 串行 10 次旅程
pwsh -File perf/scripts/run-load.ps1 -Threads 1 -Loops 10 -NoDashboard
# 或 10 线程各 1 次（提前暴露并发下的唯一键/连接池问题）
pwsh -File perf/scripts/run-load.ps1 -Threads 10 -Loops 1 -NoDashboard
```

### 4.3 10,000 次正式跑（500 线程 × 20 次，600 秒）

```powershell
# 前置：已按 §3.6 重置 + 确认 CSV 有 10,000 行且未被上一轮消耗（recycle=false, stopThread=true）
(Get-Content testdata/accounts/mobiles-10k.csv).Count      # 期望 10001（1 行表头 + 10000 行号码）

pwsh -File perf/scripts/run-load.ps1 -Threads 500 -Loops 20 -ExpectedSeconds 600 -CheckWallClock
```

- 节奏由 `PTT-10000次-600秒-16.67旅程每秒` 控制：`throughput=10000` / `throughputPeriod=600` / `duration=600` / `batchSize=1`，节拍器只挂在**第一个采样器**（注册）上，保证「一次旅程一个节拍」。
- 正式跑**建议带 `-CheckWallClock`**：它会让两个 node 脚本带 `--check`，把「失败率 >1%」「JDBC 断言失败」「墙钟超出 600s ±5%」变成退出码 1，而不是只打印 WARN。
- 不带 `-CheckWallClock` 时，`run-load` 仍会跑完并打印 `WARN`/`OK`，退出码保持 0——**归档前必须自己看 `summary.md` 的判定行**。

### 4.4 冒烟组（D10，144 个 operation 各 1 次）

冒烟组是 JMX 里独立的线程组 `SMOKE-全接口冒烟-1x1-144operation`（`1 线程 × 1 循环`）。**JMX 没有给线程组开关属性**，所以不能「只跑冒烟、完全不跑旅程」。可用的两条路径：

```powershell
# 路径一（推荐）：最小规模一次跑，旅程 1 次 + 冒烟 144 次，读 summary.json 的 smoke 块
pwsh -File perf/scripts/run-load.ps1 -Threads 1 -Loops 1 -NoDashboard

# 路径二：正式轮次里顺带跑（冒烟组会跟着跑一遍，结果单独成表，不进 P95）
pwsh -File perf/scripts/run-load.ps1 -Threads 500 -Loops 20 -ExpectedSeconds 600 -CheckWallClock
```

读结果：

```powershell
(Get-Content perf/results/<轮次目录>/summary.json -Raw | ConvertFrom-Json).smoke
# total / errors / throttled / p50 / p95  —— 冒烟单独一块，不并进 journey 的 P95
```

冒烟组会打到 **9 个服务的端口**（acc 8080、gateway 8081、assist 8082、aicore 8083、delivery 8084、cred 8085、prod 8086、trade 8087、profile 8088）。只起了 ACC 与网关时，其余 7 个服务整块失败；这些项在报告里记「未执行/未覆盖」，**不能记通过**（口径见 `perf/COVERAGE.md` §5）。

### 4.5 手工 CLI（不用 `run-load.ps1` 时）

手工跑必须自己补齐 `run-load.ps1` 做过的三件事：① 把属性写进**仓库外**的临时文件再 `-q` 加载；② 打开与脚本一致的 saveservice 字段（否则 JTL 缺列，`summarize-jtl.mjs` / `rate-curve.mjs` 读不出来）；③ 跑完补两条后处理。

```powershell
# 属性文件放系统临时目录（**不要**放进 perf/results/ 或任何仓库路径），口令只从环境变量取
$props = Join-Path $env:TEMP ("acc-load-manual-" + [guid]::NewGuid().ToString('N') + ".properties")
@"
accThreads=1
accLoops=1
accGatewayBase=http://127.0.0.1:8081
accGatewayHost=127.0.0.1
accGatewayPort=8081
accDirectBase=http://127.0.0.1:8080
accDirectHost=127.0.0.1
accDirectPort=8080
accInternalToken=$env:ACC_INTERNAL_TOKEN
accCallbackSecret=$env:ACC_CALLBACK_SECRET
accJdbcUrl=jdbc:mysql://127.0.0.1:3307/acc?useSSL=false&allowPublicKeyRetrieval=true&serverTimezone=UTC&characterEncoding=utf8
accJdbcUser=$env:ACC_JDBC_USER
accJdbcPassword=$env:ACC_JDBC_PASSWORD
accCsvPath=testdata/accounts/mobiles-10k.csv
accCallbackTemplate=testdata/fixtures/callback-template.json
httpclient4.retrycount=0
httpsampler.retrycount=0
jmeter.save.saveservice.output_format=csv
jmeter.save.saveservice.print_field_names=true
jmeter.save.saveservice.timestamp_format=ms
jmeter.save.saveservice.default_delimiter=,
jmeter.save.saveservice.assertion_results=all
jmeter.save.saveservice.assertion_results_failure_message=true
jmeter.save.saveservice.bytes=true
jmeter.save.saveservice.latency=true
jmeter.save.saveservice.connect_time=true
jmeter.save.saveservice.thread_counts=true
jmeter.save.saveservice.subresults=false
jmeter.save.saveservice.response_data=false
jmeter.save.saveservice.samplerData=false
jmeter.save.saveservice.requestHeaders=false
jmeter.save.saveservice.responseHeaders=false
jmeter.reportgenerator.overall_granularity=60000
"@ | Set-Content -LiteralPath $props -Encoding UTF8

jmeter -n -t perf/acc-load-test.jmx -l perf/results/manual/acc-load.jtl `
       -j perf/results/manual/jmeter.log -q $props -e -o perf/results/manual/html
Remove-Item -LiteralPath $props -Force     # 用完即删（里头是明文令牌/口令）

# 手工跑完必须自己补两步（run-load.ps1 会自动做）
node perf/scripts/summarize-jtl.mjs --jtl perf/results/manual/acc-load.jtl --log perf/results/manual/jmeter.log `
     --out perf/results/manual --coverage perf/COVERAGE.md `
     --html perf/results/manual/html/index.html --expected-journeys 1 --expected-seconds 600
node perf/scripts/rate-curve.mjs --jtl perf/results/manual/acc-load.jtl --out perf/results/manual `
     --expected-seconds 600 --expected-journeys 1
```

为什么不能只写 7 行：saveservice 的 `output_format=csv`、`assertion_results=all`、`assertion_results_failure_message=true`、`print_field_names=true` **都不是 JMX 默认值**。默认 `output_format` 是 XML、断言结果默认不记录——手工跑出来会是一份 XML JTL 且没有失败消息，后处理直接报错或算出空表。

### 4.6 计划结构自证（开跑前/归档前各一次）

```powershell
node perf/scripts/verify-plan.mjs                 # 退出码 0 = 421 项结构断言全过
node perf/scripts/generate-smoke.mjs --check      # 退出码 0 = 冒烟块与 openapi 实时解析一致
```

`verify-plan.mjs` 依赖 `@xmldom/xmldom`（jsdom 的传递依赖），未 `pnpm install` 时会报「缺少 @xmldom/xmldom」。

---

## 5. 结果归档位置

### 5.1 目录（实际由 `run-load.ps1` 创建）

默认目录名是 `perf\results\acc-load-<yyyyMMdd-HHmmss>`（14 位时间戳，含秒；任务原文写的 `<yyyyMMdd-HHmm>` 是分钟精度，实现更细一档，以脚本为准）。用 `-ResultDir` 可指定：

```powershell
pwsh -File perf/scripts/run-load.ps1 -Threads 1 -Loops 1 -NoDashboard -ResultDir perf/results/acc-load-20261205-094500
```

```
perf/results/acc-load-<yyyyMMdd-HHmmss>/
├── acc-load.jtl         JMeter 原始样本（CSV；含断言结果与失败消息，字段由 run-load 传入的 saveservice 属性决定）
├── jmeter.log           JMeter 日志；含三行机器可读标记：
│                          PERF-BASELINE accountCount=<N>
│                          PERF-ACCOUNT-DELTA delta=<N> expected=<N> baseline=<N> final=<N>
│                          PERF-SUMMARY <失败率(不含429)=…%> | <429计数=…> | <JDBC断言=… 失败=…> | samples=<N>
├── html/index.html      HTML Dashboard（`-e -o` 产物；`summary.html` 的区块被注入到 `</body>` 前）
├── summary.json         三块口径摘要（机器可读：journey/smoke/jdbc/throttled429/failureRate/accountDelta/hopLatency/checks/runtimeCoverage）
├── summary.md           同上，人读版（含 D9 口径声明与已知限制）
├── summary.html         注入 Dashboard 的 `<section id="perf-summary">` 片段
├── coverage-runtime.md  运行期冒烟覆盖表（逐 label 的 静态分类 / responseCode / 已覆盖或未覆盖 / 原因）
├── coverage-runtime.csv 同上，机器可读（label,staticKind,responseCode,status,reason）
├── rate-curve.md        实际速率曲线（分钟表 + 10s 桶 + 前密后疏判定）
├── rate-curve.csv       同上，机器可读
└── rate-curve.json      同上，JSON
```

> **`run.properties` 不在归档目录里。** `run-load.ps1` 把属性写进系统临时文件 `%TEMP%\acc-load-<guid>.properties`，运行结束在 `finally` 里立即删除；还会校验该路径不在仓库内，落到仓库前缀就 `Fail`（退出码 2）拒绝写入。所以归档清单里**没有**这一项，也不要去别处找它。

`verify-plan.mjs` 的输出**不会自动落盘**（它是静态检查，不产生 JTL），归档时手工存一份：

```powershell
node perf/scripts/verify-plan.mjs | Tee-Object -FilePath perf/results/<轮次目录>/verify-plan.txt
```

> ⚠️ **results 不得入库、不得外发**（MUST）。
> `perf/results/` 已被 `.gitignore` 第 120 行忽略（`git check-ignore -v perf/results/<轮次>/acc-load.jtl` 可自证）。凭据本身已不落盘（属性文件在 `%TEMP%` 且用时即删），但归档目录里仍有不能出仓库的东西：
> - `acc-load.jtl` —— 完整请求/响应、账户标识与断言失败消息；
> - `jmeter.log` —— 含回调报文相关片段与内部令牌使用痕迹。
>
> 处置：**results 不出仓库**；确需外发时只给 `summary.md` / `summary.json` / `rate-curve.md` / `coverage-runtime.md` 这类聚合产物，并检查其中不含令牌/口令明文。不想让跑测产物落在仓库路径上，直接把 `-ResultDir` 指到 `$env:TEMP`：
>
> ```powershell
> pwsh -File perf/scripts/run-load.ps1 -Threads 500 -Loops 20 -ExpectedSeconds 600 -CheckWallClock -ResultDir "$env:TEMP\acc-load-10000"
> ```
>
> 同一规则适用于报告附件：先脱敏，再出仓库。

### 5.2 每个文件谁生成、什么时候看

| 文件 | 生成者 | 什么时候看 |
|---|---|---|
| `acc-load.jtl` | JMeter（`-l`） | 要按采样器标签自己算成功率、查失败消息时 |
| `jmeter.log` | JMeter（`-j`） | 账户增量、基线数、三块口径汇总；类缺失排查（PTT 正常时不应出现 `CannotResolveClassException`） |
| `html/index.html` + `summary.html` | JMeter Dashboard + `summarize-jtl.mjs` 注入 | 给人看的图表；三块口径以注入区块为准 |
| `summary.json` / `summary.md` | `summarize-jtl.mjs` | **报告的主数据源** |
| `coverage-runtime.md` / `coverage-runtime.csv` | `summarize-jtl.mjs`（读 `--coverage perf/COVERAGE.md` 做静态对齐） | **报告 §4 运行期覆盖与「本轮未覆盖/未执行」列的唯一取数源** |
| `rate-curve.md` | `rate-curve.mjs` | 证明「均匀铺满 600 秒」用的是曲线，不是墙钟 |

### 5.3 取数与判定口径（照抄进 `perf/report-template.md`）

| 指标 | 从哪取 | 判定 |
|---|---|---|
| 失败率（不含 429） | `summary.json` → `failureRateExcluding429`（分母 = 旅程采样数 − 429 数） | `checks.failureRateOk`，默认上限 1% |
| 429 计数 | `summary.json` → `throttled429`（**单列，不进失败率**，D8） | 只记录，不判失败；要说明是否触限 |
| JDBC 断言 | `summary.json` → `jdbc.total` / `jdbc.errors` | `checks.jdbcOk` = `errors === 0` |
| 账户增量 | `jmeter.log` 的 `PERF-ACCOUNT-DELTA` → `summary.json` 的 `accountDelta` / `expectedAccountDelta` | TEARDOWN 断言 `delta == accThreads × accLoops` |
| 墙钟 | `summary.json` → `wallSeconds`，`checks.wallClockOk` | 满量（`expectedJourneys ≥ 9000`）才判，600s ±5% |
| 分跳时延 | `summary.json` → `hopLatency[]`（label / count / p50 / p95 / p99） | 读跳看 `JOURNEY-07`、写跳看 `JOURNEY-08` |
| 实际速率 | `rate-curve.md` §3 的「首分钟 / 中位数 / 最后完整分钟」与前密后疏判定 | `checks.ok` |
| 运行期覆盖 | `coverage-runtime.md` 的「统计」段（已覆盖/未覆盖、404/401/5xx/传输各多少）与 `summary.json` → `runtimeCoverage` | 404/401/5xx/传输 一律记「未覆盖」，**不得**记通过（D10） |

> **已知取数缺口（照实写，不要编数）**：
> - **连接池 pending 没有指标端点**——ACC 未引入 actuator/Micrometer，HikariCP 的 `pending`/`active` 取不到。本轮只能用 MySQL 侧 `Threads_connected` / `Threads_running` / `Max_used_connections` 做替代观测量，报告须注明「替代口径」。
> - **压测机 CPU 峰值**不由 JMeter 采集，用 Windows 计数器另采：`Get-Counter '\Processor(_Total)\% Processor Time' -SampleInterval 5 -MaxSamples 120` 取 `CookedValue` 峰值。
> - **余额与哈希链没有 JMX 断言**：JMX 里只有三条 JDBC 采样（基线账户数、按 `accountId` 判账户存在、终值账户数 + 增量断言）。余额校验与哈希链重算属「本轮未覆盖」，报告模板里如实标未覆盖，不得留空冒充通过。

---

## 6. 失败处置

| 症状（在哪看） | 判读 | 处置 |
|---|---|---|
| **429**（JTL `responseCode=429`，`throttled429 > 0`） | 网关三级固定窗口命中（IP 200/s、账号级读写、路径级写 100/s / 读 1000/s）。本轮实际闸门负载：一次旅程 **8 个 HTTP 采样器**，10,000 次 / 600s = 16.67 旅程/s = **约 133 请求/s**；其中 5 跳走网关（注册 / 取挑战 / 校验 / 登录 / 业务读）≈ **83 请求/s ≈ IP 桶 200/s 的 42%**，回调与业务写**直连 ACC**不经网关限流。design D4 的「约 117 请求/s」是按 7 个请求估的口径，实现多补了「读测试答案」一跳。按这个水位，正常**不该**出现 429 | **单列，不重试**（D8：`run-load.ps1` 传入的 `httpclient4.retrycount` / `httpsampler.retrycount` 均为 0）。出现就说明并发/节奏被改动、或同 IP 上还有别的压测在跑；在报告里写明触发桶与计数，**不得把它并进失败率，也不得通过调阈值消掉** |
| **JDBC 断言失败**（`jdbc.errors > 0`，失败消息 `JDBC 账户断言无结果` / `JDBC 采样失败`） | 三种原因：① `-JaccJdbcUrl/User/Password` 错；② Connector/J 没进 `%JMETER_HOME%\lib\`（表现为 `No suitable driver`）；③ 回调没建户（`accountId` 缺失 → 断言 `MISSING`/`0`） | 先手工连一次：`mysql -h127.0.0.1 -P3307 -uroot -p acc -e "SELECT COUNT(*) FROM account"`；再看 `jmeter.log` 里 `EXTRACT-回调-accountId-status` 的取值；驱动缺失就补 §1.2 第 5 步 |
| **WireMock 未起**（注册跳失败，业务码 `4001`；或 `jmeter.log` 里连接 9999 被拒） | `POST /acc/register` 会同步调 `POST /realname/authorize`（非 2xx → `4001`，超时 → `5002`） | 起替身（§3.2）并用两条 curl 各自确认 200；端口不符时设 `ACC_CHANNEL_REALNAME_BASE_URL` |
| **captcha 测试模式未开**（第 4 跳 `JOURNEY-04-读测试答案` 恒 `404`） | `ACC_CAPTCHA_TEST_MODE` 未设或为 `false`。注意：挑战过期/不存在**也**是 404，所以要用刚取的 `captchaId` 复验（§3.5） | 设 `ACC_CAPTCHA_TEST_MODE=true` 重启 ACC，确认启动日志有那条 WARN |
| **登录 `401 + 2001`**（`ASSERT-登录不得返回2001` 的失败消息 `LOGIN_2001`） | `SessionFlow#login` 按 `mobile_hash` 查户，而这个指纹要「注册写入 `realname_record.mobile_hash` → 回调回填 `account.mobile_hash`」两跳都落库才有。D12 修复已在仓内，出现 2001 说明 **V4 未应用**或**回填未生效**（§7.1） | 按 §7.1 的两条确认：`flyway_schema_history` 有 V4、`account.mobile_hash` 非空。**不要**用 JDBC 回填 `mobile_hash` 绕过（那会让报告里的登录成功率不再代表真实链路，D12 明确否决） |
| **账户增量 0（或远小于期望）**（`PERF-ACCOUNT-DELTA delta=0 expected=10000`，`ASSERT-JDBC-账户增量等于旅程数` 红） | 上一轮数据没清：注册按 `mobile_hash` 幂等命中、回调按 `openId` 幂等返回原账户 ⇒ 一个账户都没新建 | 跑 §3.6 ①重置（连跑两次，第二次必须全 0），再跑。判据：`test_accounts_selected` 第二次为 0 |
| **`run-load` 退出码 2 且提示缺少某个插件**（旧报错可能写「Precise Throughput Timer」，是遗留预检口径，不是 PTT 缺失） | `run-load.ps1` 仍保留与本压测无关的遗留插件预检（不是 PTT：PTT 属 JMeter 5.6 核心、无需插件）；或「无法解析 JMETER_HOME」——`JmeterBin` 不在 `bin` 目录下且 `JMETER_HOME` 为空 | 未装该非必需插件时加 `-SkipPluginCheck`；或确认 `JmeterBin`/`JMETER_HOME` 指向 JMeter 5.6。PTT 是否可用再看 `jmeter.log` 无 `CannotResolveClassException`、§4.1 单次旅程通过 |
| **`No suitable driver` / `ClassNotFoundException: com.mysql.cj.jdbc.Driver`** | Connector/J 不在 `%JMETER_HOME%\lib\` | 补 §1.2 第 5 步 |
| **ACC 启动失败：`acc.redis.host 已配置但 acc.session.store=memory`** | C1/R-A11 双向校验生效 | 两个变量同设（`ACC_REDIS_HOST` + `ACC_SESSION_STORE=redis`），或两个都不设 |
| **网关 `503 + 5003`** | 网关依赖 Redis 不可用（fail-closed） | 起 Redis；确认 `GATEWAY_REDIS_HOST` 与 `ACC_REDIS_HOST` 是同一实例 |
| **`Table 'acc.wallet_flow_202612' doesn't exist`** | V3 未执行（干净 clone 缺未提交的 V3） | 确认 `services/acc/src/main/resources/db/migration/V3__acc_wallet_flow_months.sql` 存在，重启 ACC 让 Flyway 跑到 V3 |
| **CSV 提前耗尽 / `stopThread` 提前终止** | `CSV-mobiles-10k` 是 `recycle=false, stopThread=true`，一轮只能用 10,000 行 | 每轮跑前重置；把 `accThreads × accLoops` 控制在 ≤ 10,000 |

---

## 7. 已知限制（如实写进报告首页）

### 7.1 ACC 回调建户的 `mobile_hash`（D12，**已修复**）——上线前确认 V4 与回填生效

- 背景（修复前的缺陷）：回调报文不含手机号，`RealnameCallbackFlow` 建户时 `account.mobile` 置空串、`mobile_hash` 置 NULL；而 `SessionFlow#login` 按 `mobile_hash` 查户 ⇒ 同手机号「注册 → 回调 → 登录」必然 `401 + 2001`。
- **现状：已修复。** 三处都在仓内（可用 `Select-String` 复核）：
  - `services/acc/src/main/resources/db/migration/V4__acc_realname_mobile_hash.sql`：`realname_record` 增列 `mobile_hash` + `idx_mobile_hash` 索引；
  - `services/acc/src/main/java/com/msz/acc/application/RegisterFlow.java`：注册时写入 `realname_record.mobile_hash`；
  - `services/acc/src/main/java/com/msz/acc/application/RealnameCallbackFlow.java`：建户时回填 `account.mobile_hash`（历史业务单无指纹时保持 NULL，不抛异常）。
- **上线/开跑前必须确认两件事**（缺一项登录就会 401+2001）：
  1. **V4 迁移已应用**：`SELECT version, description, success FROM acc.flyway_schema_history ORDER BY installed_rank DESC LIMIT 2;` 能看到 `4 / acc realname mobile hash / 1`；
  2. **回填真的生效**：跑完 §4.1 单次旅程后，`SELECT a.mobile_hash IS NOT NULL FROM acc.account a JOIN acc.realname_record r ON r.account_id = a.account_id WHERE r.open_id = 'openid-rz_13800010000';` 返回 `1`。
- 若上述两条任一不成立（例如在未含 V4 的旧基线上跑），症状是**第 6 跳（登录）稳定 `401 + 2001`**，此时：
  - 第 1–5 跳仍可为 200（注册 / 回调 / 取挑战 / 读测试答案 / 校验）；
  - 第 7 跳（业务读）因拿不到 `accessToken` 全失败；
  - **第 8 跳（业务写）仍可能 200**——它直连 ACC、只带 `X-Internal-Token` 和回调返回的 `accountId`，不依赖登录令牌，别把「写 200」当成链路可用；
  - 报告按「登录与业务读未通过，原因是 V4/mobile_hash 未生效」写，**不得**写「四跳跑通」。

### 7.2 限流与 429（D8）

- 本轮**不改任何限流阈值**；429 单列、不重试、不并进失败率。
- 术语说明（避免与 `services/gateway/docs/README.md` §3.3 的字面冲突）：design D9 说的「限流为**进程内实现**」指「计数与判定都在本机单进程网关内完成、不经过独立限流服务或网关集群」；实现细节是网关自研的 Redis + Lua 三级固定窗口。两者说的是同一件事的两个层面，报告首页按 D9 原文声明即可，不要自行改写成「无 Redis 依赖」。

### 7.3 不覆盖的域

交易（trade）/ 配送（delivery）/ 信用（cred）/ 画像（profile）/ AI（aicore、assist）**主链不在本轮压测范围内**：它们只出现在冒烟组（各 1 次，断言非 5xx 非 404），不出现在四跳旅程里，也不进 P95。

### 7.4 冒烟组的「已发但未覆盖」

冒烟组 144 个 operation 里 **83 个严格项、61 个需 fixture 项**。需 fixture 的项（路径参数 / ID 类必填查询参数）仍各发 1 次，但用占位符打过去必然 `404`——`404` 无法区分「资源不存在」与「路由未装配」，因此这 61 项记「未覆盖」，**不记通过**（逐条清单见 `perf/COVERAGE.md` §4，142→144 的差异说明见 §1）。

### 7.5 运行产物的凭据与仓库卫生（MUST）

- `testdata/flows/`、`testdata/snapshots/`、`testdata/accounts/tokens-10k.csv` 是生成物，`.gitignore` 已忽略。
- `perf/coverage/` 也是**生成物目录**（`node perf/scripts/generate-smoke.mjs` 才会写出 CSV），且被 `.gitignore` 里通用的 `coverage/` 规则忽略——工作区里可能本来就不存在，别当交付物；入库的覆盖表是 `perf/COVERAGE.md`，`verify-plan.mjs` 在没有 CSV 时会自动回退读它。
- **`perf/results/` 已被 `.gitignore` 忽略**（`.gitignore` 第 120 行 `perf/results/`；可用 `git check-ignore -v perf/results/<轮次>/acc-load.jtl` 自证）。但忽略≠可以随手放：
  - **results 不得入库、不得外发。** 含明文令牌/口令的属性文件已经不在仓库里——`run-load.ps1` 写到 `%TEMP%\acc-load-<guid>.properties`、运行结束即删，且路径落进仓库前缀会直接 `Fail`（退出码 2）；留在结果目录的是 `acc-load.jtl`（完整请求/响应 + 账户标识 + 断言失败消息）与 `jmeter.log`。
  - **外发只给聚合产物**：`summary.md` / `summary.json` / `rate-curve.md` / `coverage-runtime.md`，发送前再扫一遍有没有令牌/口令明文。
  - **不想落在仓库路径上**，就把结果目录直接指到系统临时目录：
    ```powershell
    pwsh -File perf/scripts/run-load.ps1 -Threads 1 -Loops 1 -NoDashboard -ResultDir "$env:TEMP\acc-load-verify"
    ```
  - 归档到别处（共享盘 / 报告附件）时，同样按上一条处理：**先脱敏，再出仓库**。

### 7.6 月表窗口

`wallet_flow` 月表窗口到 202612。本轮写路径落在 `wallet_flow_202612`；窗口前滚是**运维动作**（季度检查），本变更不把建表自动化。

---

## 8. 干净环境从零跑通的一轮（待补跑清单）

按顺序执行，每条都要看到「期望」，任何一条不符就停在原地排障。这是 5.1 验证项的唯一判据。

| # | 命令 | 期望 |
|---|---|---|
| 1 | `git status --porcelain services/acc/src/main/resources/db/migration/` | 能看到 `V3__acc_wallet_flow_months.sql`、`V4__acc_realname_mobile_hash.sql`（或已提交）；**缺一个就停下** |
| 2 | `docker compose -f infra/docker-compose.yml up -d` | MySQL 3307、Redis 6379 进入 listen |
| 3 | `docker exec -i minsheng-mysql mysql -uroot -pchangeme -e "CREATE DATABASE IF NOT EXISTS acc ..."` | 退出码 0 |
| 4 | `mvn -o -q -DskipTests package` | 退出码 0，`services/acc/target/acc-0.1.0-SNAPSHOT.jar` 存在 |
| 5 | `java -jar ...wiremock-standalone-3.9.1.jar --port 9999 --root-dir testdata/fixtures/wiremock --disable-banner` | 两个 stub 的 curl 各回 200 |
| 6 | 按 §3.3 设变量 + `node scripts/run-service.mjs acc` | 日志出现 Flyway 到 V4、一条测试模式 WARN |
| 7 | 按 §3.4 `node scripts/run-service.mjs gateway` | `/gateway/health` 回 `code=0`、redis up |
| 8 | §3.5 的三条探测 | `captcha=0`、`test-answer` 用真实 `captchaId` 得 **200**、网关 health `code=0` |
| 9 | §3.6 ①重置跑两遍 | 第二遍 `test_accounts_selected = 0`、`remaining_openid_rz = 0` |
| 10 | §4.1 单次旅程 | `jmeterExit=0`、`jdbc.errors=0`、无 `LOGIN_2001` |
| 10b | 按 §7.1 两条确认 mobile_hash 回填 | `flyway_schema_history` 有 `4`；测试账户的 `account.mobile_hash IS NOT NULL` 返回 `1` |
| 11 | §4.2 10 次小跑 | 10 次旅程全 200（或被如实解释的失败） |
| 12 | §4.3 10,000 次（带 `-CheckWallClock`） | 退出码 0；`checks.wallClockOk=true`、`failureRateExcluding429 ≤ 1`、`accountDelta == 10000` |
| 13 | §4.6 两条静态检查 | 都 exit 0 |
| 14 | 归档 `perf/results/acc-load-<ts>/`（含 `verify-plan.txt`、`coverage-runtime.md/.csv`）；属性临时文件由脚本自行删除，无需处理 | 文件齐全，不含任何令牌/口令明文 |
| 15 | 用该轮结果回填 `perf/report-template.md` | 无 `<待填>`，才可归档为报告 |

补跑完成后回来改 §0 的状态表，并补上归档目录路径。**在那之前，§0 保持「未执行」**。

---

## 9. 本手册的自检记录（2026-12-05，Windows / JDK 17.0.2 / Maven 3.8.1 / Node 24）

### 9.1 静态检查

| 命令 | 退出码 | 关键输出 |
|---|---|---|
| `node perf/scripts/verify-plan.mjs` | 0 | `[verify-plan] OK 421 passed, 0 failed` |
| `node perf/scripts/generate-smoke.mjs --check` | 0 | `parser: yaml@1.10.3` / `operations: 144（基线 142 + gateway 2 = 144）` / `covered/uncovered : 83/61` |
| `node scripts/check-doc-consistency.mjs` | 0 | `PASS 19 / FAIL 0 / SKIP 3`、`无差异。` |
| `node perf/generate-flows.mjs --check testdata/flows/wallet_flow-100k.sql` | 0 | `rows=100000 (expected=100000)` / `hash_chain=ok chains=4000` / `status=OK` |
| `git check-ignore -v perf/results/<轮次>/acc-load.jtl` | 0 | `.gitignore:120:perf/results/` —— results 确实被忽略（凭据红线见 §5.1 / §7.5） |

### 9.2 路径与命令存在性

本手册引用的**仓库路径 33 条**逐个 `Test-Path`，结果 `checked=33 existing=33 miss=0`：

`perf/acc-load-test.jmx`、`perf/README.md`、`perf/report-template.md`、`perf/COVERAGE.md`、`perf/sign-callback.mjs`、`perf/generate-flows.mjs`、`perf/scripts/run-load.ps1`、`perf/scripts/summarize-jtl.mjs`、`perf/scripts/rate-curve.mjs`、`perf/scripts/verify-plan.mjs`、`perf/scripts/generate-smoke.mjs`、`perf/scripts/lib/jtl.mjs`、`testdata/accounts/mobiles-10k.csv`、`testdata/fixtures/callback-template.json`、`testdata/fixtures/wiremock/`、`testdata/fixtures/wiremock/mappings/realname-authorize.json`、`testdata/fixtures/wiremock/mappings/realname-result.json`、`testdata/reset/reset-testdata.sql`、`testdata/reset/README.md`、`testdata/flows/`、`testdata/snapshots/`、`infra/docker-compose.yml`、`scripts/run-service.mjs`、`docs/standards/06-环境搭建与本地运行.md`、`services/acc/docs/README.md`、`services/acc/docs/test-plan.md`、`services/acc/src/main/resources/application.yml`、`services/gateway/src/main/resources/application.yml`、`services/acc/src/main/resources/db/migration/V1__acc_schema.sql`、`.../V2__acc_grants.sql`、`.../V3__acc_wallet_flow_months.sql`、`.../V4__acc_realname_mobile_hash.sql`、`services/acc/target/acc-0.1.0-SNAPSHOT.jar`。

不在上述清单里的两条**刻意不校验**：`perf/results/**`（运行期产物，跑之前本来就不存在）、`testdata/accounts/tokens-10k.csv`（生成物，`perf/README.md` §7.5 已说明不入库）。

### 9.3 属性名对照

§2.3 表里的 **31 个 `-J` 属性名**与 JMX 里 `${__P(name,...)}` 的 **31 个 name** 逐项比对，**双向差异 0**（多一个 / 少一个都算失败）。
`run-load.ps1` 写入**临时属性文件**（`%TEMP%\acc-load-<guid>.properties`）的键是 **29 个**：比 JMX 少 `accResultDir` / `accJtlPath` 两个——脚本改用 `-l <jtl>` / `-j <log>` 直接指定路径，不依赖这两个属性（JMX 里它们仍是 `__P` 默认值，手工直跑时才会用到）。文件在运行结束即删，不落仓库。

### 9.4 后处理脚本跑通

用一份合成的 JTL（10 次旅程 × 8 标签 + 3 个 JDBC + 2 个 SMOKE）在 `.tmp/perf-sample/` 上跑。**不带 `--check` 时两条都退出 0**（只打印 `WARN` / `FAIL` 字样，不改变退出码）：

```powershell
node perf/scripts/summarize-jtl.mjs --jtl .tmp/perf-sample/acc-load.jtl --log .tmp/perf-sample/none.log `
     --out .tmp/perf-sample --coverage perf/COVERAGE.md --expected-journeys 10 --expected-seconds 60
# exit 0；产出 summary.json / summary.md / summary.html / coverage-runtime.md / coverage-runtime.csv
#   failureRate(excl429)=1.2658% (1/79) throttled429=1
#   jdbc=3 failures=0 accountDelta=n/a expected=10
#   wall=54.7s expected=60s±5% (skipped)      ← expectedJourneys=10 < 9000，墙钟判定为 null，不会因墙钟失败
#   coverage: labels=2 covered=1 uncovered=1 (404=1 401=0) alignmentGap=-60
node perf/scripts/rate-curve.mjs --jtl .tmp/perf-sample/acc-load.jtl --out .tmp/perf-sample --expected-journeys 10 --expected-seconds 60
# exit 0；产出 rate-curve.md / .csv / .json（正文打印 FAIL，但退出码仍 0）
```

**加 `--check` 才非 0**：`summarize-jtl` 退出 1 的原因是 `failureRate 1.2658% > 1%`（墙钟在它这里被跳过，不背锅）；`rate-curve` 退出 1 的原因是墙钟 54.7s 不在 60s ±5% 内——它的「满量」判据是 `注册样本数 ≥ expectedJourneys × 0.9`，本例 10 ≥ 9 即视为满量，所以墙钟真的参与了判定。两个脚本的满量阈值不同，别混为一谈。

**分跳成功率**（报告模板 §2 用的取数命令，已在合成 JTL 上验证输出）：

```powershell
node -e "import('./perf/scripts/lib/jtl.mjs').then(({readJtl})=>{const {samples}=readJtl('perf/results/<轮次目录>/acc-load.jtl');const g=new Map();for(const s of samples){if(!s.label.startsWith('JOURNEY-'))continue;const o=g.get(s.label)??{n:0,ok:0,c429:0};o.n++;if(s.responseCode==='200')o.ok++;if(s.responseCode==='429')o.c429++;g.set(s.label,o)}for(const [k,o] of g){console.log(k+' | samples='+o.n+' ok200='+o.ok+' rate='+(100*o.ok/o.n).toFixed(2)+'% 429='+o.c429)}})"
```

---

## 10. 分块极限承压（2026-12-28 增补）

> 变更：`add-block-limit-load-test`（W282）。本节的脚本、JMX 与数据目录均为新增；旧 `perf/scripts/prd34-r7.jmx`、`perf/scripts/run-r7-rounds.mjs` 与旧 12-18/12-28 轮次不改。结果见 `成果/02-压测报告.md` §9。

### 10.1 口径

- 每块只保留 MySQL（3307）、Redis（6379）与目标服务；GATEWAY 块额外起 ACC，STUB 块起 4 个本地 Node 替身（19091–19094）。全程串行，同机 JMeter 与被测服务竞争 CPU。
- 阶梯默认 `4,8,16,32,64,128` 并发，`--ramp 5`、`--duration 60`；128 仍全部满足则继续倍增。判据：主采样项计入错误率 `>1%`、主采样项 P95 `>1000ms`、或健康检查失败/超时，取上一档为最高承压；4 并发即不达标记「未取得（4 并发即不达标）」。P95 从 JTL 按 nearest-rank 直算。
- 服务堆按 design D8：`acc/cred/prod/profile/trade/delivery` 为 `384m`，`gateway` 为 `256m`；JMeter `-Xmx1024m`。与 A 轮的 256m 服务堆不可直接比较，也不构成生产容量结论。
- 内存硬停线 `1.0 GiB`：采样 `FREE < 1.0 GiB` 时运行器立即终止 JMeter，不重试、不调低。采样脚本 `.tmp/memprobe/mem.ps1`。
- 第一阶段 8 块的 PROFILE / TRADE / DELIVERY 主采样项仍是 `/health`，只代表「仅探活」；第二阶段用 `--biz` 为三块换成已交付只读业务接口（PROFILE `/profile/me`、TRADE `/trade/orders/{orderId}/events`、DELIVERY `/delivery/orders/{orderId}/track`）。

### 10.2 命令

前置：Docker Desktop 已启动，MySQL / Redis 已运行（`docker compose -f infra/docker-compose.yml up -d mysql redis`）；环境与口令从既有本地环境文件读取，不写入仓库。运行器默认写入新库 `perf_block_20261228`、默认批次后缀 `20261228b`。

```bash
# 建库并导入 perf_run / perf_metric 表结构（幂等 CREATE IF NOT EXISTS）
node perf/scripts/run-block-load.mjs --prepare-db

# 单块起服务并跑完整阶梯（示例）
node perf/scripts/run-block-load.mjs --block acc --suffix 20261228b

# 第二阶段：先探测业务读接口，再跑该块
node perf/scripts/run-block-load.mjs --block profile --biz --probe --probe-paths "/profile/me"
node perf/scripts/run-block-load.mjs --block trade --biz --probe --probe-paths "/trade/orders/O-128002603958145024/events"
node perf/scripts/run-block-load.mjs --block delivery --biz --probe --probe-paths "/delivery/orders/D-W190-2026122301/track"
node perf/scripts/run-block-load.mjs --block profile --biz --suffix 20261228b

# 只演练命令与计划，不真正起压测
node perf/scripts/run-block-load.mjs --block acc --dry-run
```

可选参数：`--levels`、`--ramp`、`--duration`、`--suffix`、`--raw-root`、`--overwrite`；`--biz` 仅适用于 TRADE / DELIVERY / PROFILE。实际批次用到的完整命令与每块 exit code 见报告 §9.7。

### 10.3 JMX 与产物

- 11 个新增 JMX：`perf/scripts/prd34-r7-block-{acc,cred,prod,profile,trade,delivery,gateway,stub}.jmx` 与 `perf/scripts/prd34-r7-block-{profile,trade,delivery}-biz.jmx`（共 8 + 3）。
- 每档目录：`成果/02-原始数据/<runId>/`，含 `*.jtl`、`dashboard/index.html`、`round.json`、`load-<runId>.sql`、`jmeter.log`；每块另有 `block-result.json`、`mem-start.txt`、`mem-end.txt`（位于 `成果/02-原始数据/block-<block>[-biz]-20261228b/`）。
- runId 形如 `prd34-r7-block-<block>[-biz]-20261218-20261228b-c<并发>`。每块最高承压档与极限点档的 JTL / dashboard / round.json 路径见报告 §9.2 与 §9.3。
- 新库入库：`perf_block_20261228.perf_run` / `perf_metric`。导入 `load-<runId>.sql` 前确认目标库正确；不要导入旧 `perf` 或 `perf_20261228`。
- **复跑注意**：同一块/同一后缀重跑前先删除或移走旧块目录与对应轮次目录；`--overwrite` 会让已有 dashboard 非空且 JTL 追加，产生混合数据（W282 的 STUB 块曾因此作废重跑）。

---

## 11. 变更记录

| 日期 | 内容 |
|---|---|
| 2026-12-05 | 首版（任务 5.1）。静态核对通过；「干净环境从零跑通一轮」待环境补跑（§0 / §8）。 |
| 2026-12-28 | 增补 §10 分块极限承压（W282）：新增运行器与 11 个 JMX 的用法、口径、产物和复跑注意事项。 |
