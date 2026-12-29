# 09 · 源码下载与 Docker 运行

> 适用对象：第一次接触本仓库、想在本机用 Docker 把"民生甄选"演示环境跑起来的人。
>
> 本说明的步骤于 2026-12-28 在 `main` 分支提交 `b61fd52` 上实际执行过；环境为 Windows 10 专业版 10.0.19045、Docker 29.10.1、Docker Compose v5.8.1、16 GiB 内存、Node.js v24.8.0。没有实际执行过的点已在文中标注「未实测」。

## 1. 项目简介

民生甄选是一个面向消费者、商户与监管方的社区生活服务演示平台，仓库包含 H5 前端源码、9 个后端微服务（7 个 Java/Maven 服务 + 2 个 Python 服务）、测试与 `成果/` 交付文档，并提供一套 Docker 编排用于在本机拉起整套演示环境。

## 2. 下载源码

仓库地址：<https://github.com/jzywm/Livelihood-Platform.git>，默认分支 `main`。

```bash
git clone https://github.com/jzywm/Livelihood-Platform.git
cd Livelihood-Platform
git checkout main
git log -1 --oneline
```

本次实测所用提交为 `b61fd52`（`feat(perf): A 轮 3 轮压测补齐（perf_20261228）——报告/看板刷新，07 KPI 填充`）。如果你看到的是更新的提交，Docker 相关文件可能已有变化，以仓库当前内容为准。

与本文相关的目录/文件：

| 路径 | 作用 |
| --- | --- |
| `infra/docker-compose.handover.yml` | 容器交付演示编排：14 个服务（13 个常驻 + 一次性 `trade-month-init`；其中 `realname-demo` 是 2026-12-29 新增的演示实名通道替身，仅本地演示、非生产） |
| `infra/.env.handover.example` | 容器编排的环境变量模板（公开的本地演示占位值） |
| `services/*/deploy/Dockerfile` | 9 个应用镜像的构建文件 |
| `scripts/gen-handover-env.mjs` | 可选：生成 7 个随机演示环境变量到 `infra/.env.handover` |
| `scripts/seed-demo-data.mjs` | 灌入演示种子数据（幂等） |
| `成果/06-启动包/` | 另一条"宿主进程"启动路径（不是容器，两者不可互相代替） |

## 3. 前置条件

| 项目 | 要求 / 本次实测情况 |
| --- | --- |
| Docker Desktop | 已安装并**已启动**，`docker version` 能同时返回 Client 与 Server 版本。本次实测 Docker 29.10.1 / Docker Compose v5.8.1（Windows 10）。Linux/macOS 未实测。 |
| 内存 | 本次为 16 GiB 宿主。建议开始前宿主**空闲内存 ≥ 8 GiB** 再起全栈；可用内存低于 4 GB 时不要构建或起栈。本机同时跑其他重进程时，全栈起栈后空闲内存会明显下降（实测数字见第 5 节与第 10 节）。 |
| 磁盘 | 9 个应用镜像在 `docker images` 里的大小合计约 4.1 GB（列表数值相加，镜像间共享层实际只存一份），另加基础镜像与构建缓存。 |
| 端口 | 宿主 **5173**（H5）与 **8081**（网关）必须空闲；MySQL 3306、Redis 6379 **不映射**到宿主。PowerShell 可用 `Get-NetTCPConnection -LocalPort 5173,8081 -State Listen` 检查，Git Bash 可用 `netstat -ano \| findstr ":5173 :8081"`。 |
| 网络（首次构建） | 需要从 Docker 仓库拉取基础镜像（`mysql:8.0.35`、`redis:7-alpine`、`nginx:1.27-alpine`、`maven:3.9-eclipse-temurin-17`、`eclipse-temurin:17-jre`、`python:3.12-slim`），7 个 Java 服务构建时从 Maven 仓库下载依赖，2 个 Python 服务（aicore、assist）构建时 `pip install` 下载依赖。网络受限时构建会失败或很慢（见第 10 节）。仓库**不提供**预构建镜像包，首次必须本机构建。 |
| Node.js | 种子脚本与 `gen-handover-env.mjs` 用 Node 运行；本次实测 Node.js v24.8.0。版本下限未单独核实。 |
| Docker CLI | 种子脚本会调用 `docker exec`，要求本机 `docker` 命令可用且 daemon 在运行。 |

## 4. 准备环境变量（.env）

在仓库根目录执行：

```bash
cp infra/.env.handover.example infra/.env.handover
```

`infra/.env.handover.example` 是随仓库提交的模板，7 个必填变量已经带上**公开的本地演示占位值**，可以直接使用。文件头写明：仅本地演示、非生产，不要把演示值复制到生产或共享环境；正式使用请自行替换。

7 个必填变量（与 `infra/docker-compose.handover.yml` 文件头的说明一一对应；缺失时 compose 会报 `required` 拒绝启动）：

| 变量 | 用途 | 取值要求 |
| --- | --- | --- |
| `MYSQL_ROOT_PASSWORD` | 容器 MySQL 的 root 口令；MySQL 只在编排网络内，不映射宿主端口 | 示例文件给出演示值。**改过它之后必须删旧数据卷再起（见第 10 节）** |
| `HANDOVER_JWT_SECRET` | ACC 签发、网关验签共用的 HS256 密钥，两处必须同值 | 示例给定长十六进制串 |
| `HANDOVER_INTERNAL_TOKEN` | 服务间内部调用令牌 | 示例给定长十六进制串 |
| `HANDOVER_CALLBACK_SECRET` | 回调签名密钥 | 示例给定长十六进制串 |
| `CRED_HMAC_KEY` | CRED 牌照指纹等 HMAC 密钥 | Base64，**解码后必须恰好 32 字节**，否则 CRED 启动失败 |
| `CRED_CRYPTO_KEY` | CRED 数据落库加密密钥 | Base64，**解码后必须恰好 32 字节** |
| `PROFILE_CRYPTO_KEY` | PROFILE 加密密钥 | Base64，**解码后必须恰好 32 字节** |

可选变量（不填时取默认值，保持演示登录关闭）：`DEMO_LOGIN_ENABLED=false`、`DEMO_LOGIN_CODE=`、`DEMO_LOGIN_MOBILES=`、`HANDOVER_GATEWAY_PORT=8081`、`HANDOVER_H5_PORT=5173`。

如果不想用模板里的固定演示值，可以让脚本生成 7 个随机值：

```bash
node scripts/gen-handover-env.mjs
```

该脚本默认写入 `infra/.env.handover`，不打印任何密钥值；目标文件已存在时不覆盖（退出码 0）；`--force` 重新生成本次**未实测**。`infra/.env.handover` 已被 `.gitignore` 的 `.env.*` 规则忽略，**不要提交**。

## 5. 构建并启动

```bash
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover up -d --build
```

这条命令会先构建 9 个应用镜像（`msz/acc`、`msz/cred`、`msz/prod`、`msz/profile`、`msz/trade`、`msz/delivery`、`msz/aicore`、`msz/assist`、`msz/gateway`，均为 `0.1.0-SNAPSHOT` 标签），再启动 14 个服务：13 个常驻服务（mysql、redis、acc、cred、prod、profile、trade、delivery、aicore、assist、gateway、h5、realname-demo）+ 一次性服务 `trade-month-init`。`trade-month-init` 在 trade 健康后按幂等方式补建当月月表，成功退出 0 之后 gateway 才启动；`realname-demo` 是演示实名通道替身（2026-12-29 新增，仅本地演示、非生产；ACC 通过 `ACC_CHANNEL_REALNAME_BASE_URL=http://realname-demo:9999` 指向它，用于注册演示，详见第 12 节）。编排**没有设置 `restart:` 策略**（默认不自动重启），Docker daemon 重启后需要重新 `up -d`。

### 首次构建耗时

本次在同一台机器上逐个以 `--no-cache` 串行构建 9 个应用镜像的实测耗时：

| 镜像 | 实测耗时 | 构建结束时可用内存 |
| --- | --- | --- |
| acc | 222 s | 5.23 GiB |
| cred | 198 s | 5.14 GiB |
| prod | 189 s | 3.86 GiB |
| profile | 187 s | 4.48 GiB |
| aicore | 106 s | 4.62 GiB |
| assist | 53 s | 4.06 GiB |
| trade | 196 s | 3.88 GiB |
| delivery | 209 s | 3.15 GiB |
| gateway | 166 s（这一项改用 Maven 镜像后才成功，见第 10 节） | 5.4 GiB（构建完成时） |

合计约 1526 秒（约 25 分钟）的构建时间，还未算起栈。**首次构建请预留 25–30 分钟以上**；网络慢时会更久。构建过程中可用内存会随其他程序波动，本次最低到过 3.15 GiB（见上表），若宿主可用内存不足 4 GiB 请不要构建。

同一台机器上有层缓存时再次执行 `up -d --build`：本次 12:43:27 开始，在约 300 秒时被操作工具超时中断（**退出码未取得**）；中断后查看，9 个镜像均已重新构建完成，12 个常驻容器全部 `(healthy)`、`trade-month-init` 为 `Exited (0)`。随后 12:53:21 执行不带 `--build` 的 `up -d`，177 秒后命令返回，exit code 0。

### 只想先起一个最小子集（可选）

如果机器内存紧张或只想快速看 H5/网关/登录，可以只起 6 个容器（实测 92 秒全部 healthy，可用内存 5.69 → 3.71 GiB）：

```bash
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover up -d --no-deps mysql redis acc cred gateway h5
```

子集里没有 prod/profile/trade/delivery/aicore/assist，相关业务页面与下单等链路不可用（未验证）。`--no-deps` 不按依赖顺序启动，只有这 6 个服务被选择。

> 注意：这 6 个服务里 `acc`、`cred`、`gateway` 用的是本机构建的 `msz/*` 镜像，**干净机器上要先按上一节执行过 `--build`（或先 `docker compose ... build`）才有镜像**，否则会因找不到镜像而失败；`mysql`、`redis`、`h5` 用官方镜像、不需要构建。

## 6. 等待健康检查

```bash
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover ps
docker ps -a --filter "name=minsheng-handover"
```

期望状态：

- 13 个常驻容器显示 `Up ... (healthy)`（mysql、redis、acc、cred、prod、profile、trade、delivery、aicore、assist、gateway、h5、realname-demo 各有一个 healthcheck，编排里共 13 个 healthcheck）；
- 一次性容器 `minsheng-handover-trade-month-init-1` 状态为 `Exited (0)`。它不在运行列表里，要用 `docker compose ... ps -a` 或 `docker ps -a` 查看。

实测用时：子集 6 个容器 92 秒全部 healthy；全栈起栈（不构建）`up -d` 177 秒返回，exit code 0；12:48:43 用 `docker ps` 观察到 12 个常驻容器全部 `(healthy)`，`docker ps -a` 中 `trade-month-init-1` 为 `Exited (0)`。

（以上是 2026-12-28 的实测，当时还没有 `realname-demo`。2026-12-29 新增 `realname-demo` 后为 13 个常驻容器 / 13 个 healthcheck：`docker compose ... config -q` exit 0、`config --services` 显示 14 个服务；该服务在与 mysql、redis、acc、gateway 组成的子集里实测 healthy，**13 个常驻容器一起起栈全量 healthy 本轮未复测**。）

如果某容器长时间不是 healthy，先看日志：

```bash
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover logs --tail=100 <服务名>
```

常见原因见第 10 节。

## 7. 灌演示数据

MySQL 不映射宿主端口，种子脚本通过 `docker exec` 在容器内执行。等 mysql 与 cred 容器 healthy 后，在仓库根目录执行（Git Bash 写法）：

```bash
export MYSQL_PWD='<infra/.env.handover 里 MYSQL_ROOT_PASSWORD 的值>'
export MYSQL_CONTAINER=minsheng-handover-mysql-1
export CRED_CONTAINER=minsheng-handover-cred-1
node scripts/seed-demo-data.mjs --apply
node scripts/seed-demo-data.mjs --verify
```

- 容器名以 `docker ps --format '{{.Names}}'` 的实际输出为准；编排 `name:` 固定为 `minsheng-handover`，本次容器名为 `minsheng-handover-mysql-1`、`minsheng-handover-cred-1`。
- 口令只经环境变量 `MYSQL_PWD` 传入，不要写进命令行参数或文件。
- `CRED_CONTAINER` 非空时，脚本会用 `docker exec` 从运行中的 cred 容器读取 `CRED_HMAC_KEY`、`CRED_CRYPTO_KEY`，只在当前 Node 进程内存中使用，不打印、不写文件；这样灌进去的密文与运行期同源。所以本机需要能执行 `docker` 命令。
- 实测（2026-12-28 13:02–13:03，子集 6 容器运行中）：`--apply` 与 `--verify` 均 exit code 0。执行前各表计数为 0；执行后：`cred.merchant=8`、`cred.merchant_archive=8`、`cred.price_list=8`、`cred.person=1`、`cred.credit_score=9`、`cred.redblack=3`、`acc.account=3`、ACC 可用账号 3、种子可用测试号 3、`prod.item=1`、`prod.sku=2`。再次 `--verify` 数字不变（幂等 UPSERT）。
- 种子脚本不写订单、托管、配送单、钱包流水等运行期数据，页面里这些数据为空属正常。

## 8. 访问与演示账号

| 入口 | 地址 | 本次实测 |
| --- | --- | --- |
| H5 页面 | <http://localhost:5173/> | HTTP `200`，578,523 字节，0.45 s（返回 `成果/06-启动包/h5/` 的单文件静态站；2026-12-28 实测值。2026-12-29 重建后为 584,320 字节，见第 12 节） |
| 网关健康检查 | <http://localhost:8081/gateway/health> | HTTP `200`，65 字节：`{"status":"UP","redis":"up","version":"dev","instanceId":"local"}` |
| 验证码接口 | <http://localhost:8081/api/v1/acc/captcha?type=IMAGE> | HTTP `200`，4445 字节，返回 `captchaId` 与 `data:image/png;base64,...` |

演示账号（由种子脚本登记，三个号均「已实名」、ACTIVE）：

| 手机号 | 角色 | account_id |
| --- | --- | --- |
| 13800001111 | CONSUMER | 1001 |
| 13800002222 | MERCHANT | 1002 |
| 13800003333 | REGULATOR | 1003 |

### 登录流程（实测）

基础编排里 `ACC_CAPTCHA_TEST_MODE: "true"`，正常登录走「手机号 + 图形验证码」：先取验证码，再用 `captchaId + code` 换 `verifyToken`，最后用 `mobile + captchaToken` 调登录。测试模式下验证码答案可直接查询；下面这段 Node 程序是本次实际跑通的调用顺序（2026-12-28 13:04–13:05，子集 6 容器，使用 13800001111）：

```bash
node - <<'JS'
const base='http://localhost:8081/api/v1';
const j=async r=>{const t=await r.text();try{return JSON.parse(t)}catch{return t}};
(async()=>{
 const c=await j(await fetch(base+'/acc/captcha?type=IMAGE'));
 const id=c.data.captchaId;
 const a=await j(await fetch(base+'/acc/captcha/test-answer?captchaId='+id));
 console.log('answer:', JSON.stringify(a.data));
 const v=await j(await fetch(base+'/acc/captcha/verify',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({captchaId:id,code:a.data.answer})}));
 console.log('verify:', JSON.stringify(v));
 const token=v.data?.verifyToken;
 if(token){
  const lr=await fetch(base+'/acc/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({mobile:'13800001111',captchaToken:token})});
  const l=await j(lr);
  console.log('login http', lr.status, 'code', l.code, 'user keys', l.data?Object.keys(l.data):l.message);
  console.log('set-cookie:', lr.headers.get('set-cookie')?'yes':(lr.headers.getSetCookie?lr.headers.getSetCookie().length:0));
 }
})().catch(e=>{console.error('ERR',e);process.exit(1)});
JS
```

本次输出要点：`answer` 返回 `captchaId/type/answer`；`verify` 返回 `{"success":true,"verifyToken":"ct_..."}`；登录返回 `login http 200 code 0 user keys [ 'accessToken', 'tokenType', 'expiresIn', 'accountId', 'role', 'mfa' ]`、`set-cookie: yes`。登录请求体的字段名是 `captchaToken`（不是 `code`）。`test-answer` 只在测试模式开启时可用，关闭时返回 404。

在浏览器里打开 <http://localhost:5173/> 后，按页面登录入口输入上述手机号并按页面提示填写图形验证码；本次 H5 页面登录交互未做浏览器自动化点击验证（接口链路已按上面实测）。

### 固定演示码登录（可选，仅演示；本次未实测）

`DEMO_LOGIN_ENABLED` 默认 `false`，基础编排**不写死**固定演示码与演示号码。需要固定演示码登录时，按 `成果/06-启动包/docker-compose.demo.yml` 里的说明，在 `up` 时显式再叠加一个 `-f 成果/06-启动包/docker-compose.demo.yml`，才会启用 `POST /api/v1/acc/auth/demo-login`。该文件内的固定演示码与号码只用于演示，本说明不复述。**本次没有叠加该 profile，`demo-login` 端点未实测。**

## 9. 停止与清理

停止但保留数据：

```bash
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover down
```

本次实测结果：容器与网络 `minsheng-handover_default` 被移除；数据卷 `minsheng-handover_mysql-data`、`minsheng-handover_redis-data` 保留（里面已有灌好的种子数据，下次 `up -d` 可直接使用）。

连同数据卷一起清理（重置演示数据、或改了 `MYSQL_ROOT_PASSWORD` 后必须这样做）：

```bash
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover down -v
```

本次实测执行过一次 `down -v`（用来删除由旧口令初始化的旧卷，之后冷启动成功）。

停止 Docker Desktop（不使用时释放内存与端口）：

```bash
docker desktop stop
```

本次收尾实测：`down` 后 `netstat -ano | findstr "LISTENING"` 无 5173/8081 监听；`docker desktop stop` 后 `docker version` 报 `failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`（daemon 已停）；空闲内存从 `down` 前的 3.95 GiB 回到 7.92 GiB（16 GiB 宿主，另有其他程序占用；没有 `vmmem` 进程）。

另：本机资源纪律要求"起栈/构建前可用内存不得低于 4 GB、作业完成后 10 分钟内收尾"。本次每次 `down` 都记录了内存实测值；你操作时也建议用完即停。

## 10. 常见问题

**1）首次构建很慢 / 一直停在 Building。** 仓库不附带预构建镜像，9 个镜像都要本机从源码构建；本次实测逐个 `--no-cache` 构建合计约 25 分钟（见第 5 节表），首次 `up -d --build` 还要加起栈时间。网络慢时更久。构建过程中不要中断 Docker Desktop；若被中断，重新执行同一命令会复用已生成的层与构建缓存。内存/时间有限时可先起第 5 节的最小 6 容器子集。另外，本次在 Git Bash 中执行构建脚本时出现过 `bash.exe: warning: could not find /tmp, please create!` 提示，未影响镜像构建结果。

**2）Maven 依赖下载失败。** 本次构建环境的 `repo.maven.apache.org` 经本机代理访问不通（`curl` 5 秒超时，报错出现过 `Non-resolvable import POM: ... spring-boot-dependencies:pom:3.5.0 (absent) ... Remote host terminated the handshake`，以及下载测试依赖 `ch.vorburger.mariaDB4j:mariaDB4j-db-linux64:jar:10.2.11 (test)` 时 `Premature end of Content-Length delimited message body`）。处理办法：确认本机能访问 Maven 仓库（必要时配置代理）；或临时为构建提供一份指向可用 Maven 镜像的 `settings.xml`。本次 gateway 就是在构建时临时指向 `maven.aliyun.com` 镜像后才构建成功（166 秒），该临时配置没有入库，构建后已删除；仓库默认 Dockerfile 仍从 Maven Central 下载。已做的减负：gateway 的 Dockerfile 改为复用 Maven 依赖缓存层（cache mount）并使用 `-Dmaven.test.skip=true`，避免下载 `_common` 测试范围的 `mariaDB4j-db-linux64`（约 120 MB）。如果 gateway 或其他服务构建卡在 Maven 下载，先查网络与镜像源再重试。

**3）端口 5173 / 8081 被占用。** 报错通常形如 `Bind for 0.0.0.0:5173 failed: port is already allocated` / `ports are not available`。可在 `infra/.env.handover` 中改 `HANDOVER_GATEWAY_PORT`、`HANDOVER_H5_PORT` 换宿主端口（`docker compose config` 本次可见端口映射随变量变化；**改端口后实际起栈本次未实测**）。注意：网关 CORS 默认只允许 `http://127.0.0.1:5173,http://localhost:5173`（见 `services/gateway/src/main/resources/application.yml` 的 `GATEWAY_CORS_ALLOWED_ORIGINS`），本编排当前没有给 gateway 传这个变量；如果把 H5 端口改成别的值，还需要让网关允许新的来源，否则浏览器跨域请求可能被拒（改端口 + 改 CORS 的组合本次未实测）。

**4）内存不足 / 起栈后机器很卡。** 本次 16 GiB 宿主在其他程序占用约 4.5–5.4 GB 时实测：构建阶段可用内存最低到过 3.15 GiB（见第 5 节）；全栈 12 个常驻容器起栈后可用内存跌到 1.71–1.88 GiB（两次启动都是 12 个常驻 healthy，但低于本机"可用 < 2.5 GiB 立即停"的纪律，所以按纪律 `down` 并停了 Docker Desktop，没有在内存达标的前提下维持全栈运行）；只起 6 容器子集时可用内存 3.71–4.18 GiB。建议：起栈前关闭浏览器、IDE 等大进程，给 Docker Desktop 留足内存；先起子集；或换内存更大的机器。容器级内存分布（`docker stats`）本次没有采集到。

**5）MySQL 报 `Access denied for user 'root'@'172.19.0.5' (using password: YES)`。** 已有数据卷里的 root 口令与当前 `.env` 的 `MYSQL_ROOT_PASSWORD` 不一致（旧卷是按旧口令初始化的；MySQL 的初始化只在空卷时执行）。处理：`docker compose ... down -v` 删除数据卷后重新 `up -d`（会重新初始化并清空已灌数据），或把 `.env` 改回旧口令。本次实测遇到过（2026-12-20 遗留的旧卷），`down -v` 后冷启动正常。

**6）Windows 换行 / 路径。** 本次全程在 Windows 10 的 Git Bash 中执行；git 提示 `LF will be replaced by CRLF` 只是本地换行转换提示，不影响 Node 脚本运行。PowerShell/cmd 的完整流程本次未实测：在 PowerShell 中设置环境变量要写成 `$env:MYSQL_PWD='...'`、`$env:MYSQL_CONTAINER='...'`、`$env:CRED_CONTAINER='...'`。若在 Git Bash 里发现路径被自动改写导致命令异常，可临时 `export MSYS_NO_PATHCONV=1`（本次命令没有用到，未实测）。容器名/项目名以 `docker ps` 实际输出为准。

**7）改了 `.env` 不生效。** 重新执行 `up -d`，compose 会按新变量重建相关容器（本次没有专门实测"改 `.env` 后重建"这一步）；但 MySQL 初始化脚本只在空卷时执行，改 `MYSQL_ROOT_PASSWORD` 必须按第 9 节 `down -v` 清卷，见上一条。

## 11. 已知限制

- **演示用的 `.env` 不是生产配置。** `infra/.env.handover.example` 里的 7 个值是公开的本地演示占位值，只用于本机演示；不得复制到生产或共享环境。生成/复制出的 `infra/.env.handover` 被 `.gitignore` 忽略，密钥不入库。
- **没有预构建镜像包（tar）**：`clone` 后必须在本机从源码构建；仓库没有随附可直接 `docker load` 的镜像包，也不能跳过首次 Maven/pip 依赖下载。
- **容器包与宿主包是两条路径。** 容器方式是 `infra/docker-compose.handover.yml`（14 个服务 = 13 个常驻容器 + 一次性 `trade-month-init`；9 个应用镜像由当前源码构建；13 个 healthcheck）；`成果/06-启动包/` 的脚本走本机 Maven 产物 + Node/npm 启动 9 个服务与静态 H5，不是容器，两者不能互相代替。
- **全栈内存敏感性：** 全栈 12 个常驻容器两次启动均观察到 healthy（2026-12-28，当时还没有 `realname-demo`），但本次宿主因其他程序占用，起栈后可用内存跌到 1.71–1.88 GiB，按资源纪律立即 `down`；因此**没有在内存达标的前提下连续运行全栈做业务链路走查**。HTTP、种子与登录实测是在 6 容器子集（mysql、redis、acc、cred、gateway、h5）上完成的。
- **只验证了少量接口与页面入口：** 本次实测的是 H5 首页 HTTP 200、网关 `/gateway/health` 200、ACC 验证码接口 200、验证码校验与 ACC 登录接口 200、种子 apply/verify。没有在容器环境逐页走查全部业务页面与下单/支付/配送/审核等链路，也没有验证 `trade-month-init` 建出的月表内容（只看到它退出码 0）。
- **固定演示码登录（`/api/v1/acc/auth/demo-login`）** 需要显式叠加 `成果/06-启动包/docker-compose.demo.yml`；本次没有叠加，端点未实测。H5 页面内的登录点击交互未做浏览器自动化验证。
- **其他未实测项：** Linux/macOS 起栈；改 `HANDOVER_GATEWAY_PORT`/`HANDOVER_H5_PORT` 后起栈；`scripts/gen-handover-env.mjs --force`；`docker stats` 容器级内存；`restart:` 未配置时的 daemon 重启行为；H5 端口变化后的 CORS 组合；13 个常驻容器（含 2026-12-29 新增的 `realname-demo`）一起起栈全量 healthy。
- **构建网络依赖：** 首次构建需要访问 Docker 镜像仓库、Maven 仓库（7 个 Java 服务）和 PyPI（aicore、assist）；本次 gateway 因 Maven Central 不通临时改用 `maven.aliyun.com` 镜像才完成，临时配置未入库。
- 本说明记录的是 2026-12-28 在提交 `b61fd52` 上的实测过程与结果，健康检查只能说明进程/端口/服务探活与上述接口可用，不等于全部业务链路已验收。

## 12. 注册演示（可演示注册，2026-12-29 新增）

H5 登录页现在带「注册」入口（同页切换「登录 / 注册」，源码在 `apps/miniprogram/src/pages/login/`；单文件 H5 交付物已由新源码重建）。演示步骤：

1. 打开 <http://localhost:5173/> → 进入登录页，点「注册」；
2. 填一个**全新的 11 位手机号**（不在种子里的号，例如 139 开头的演示号）+ 图形验证码，点注册；
3. 页面显示「实名认证中」并自动轮询状态；演示实名通道替身（`realname-demo` 容器）收到 ACC 的 `/realname/authorize` 后，按回调契约自动回传 `/acc/realname/callback`，状态变为 `REALNAMED` 后页面提示「注册成功」并回到登录视图（手机号已预填）；
4. 按正常流程取图形验证码并登录，即进入首页。同一手机号重复注册会幂等返回同一账户（不重复建户）。

- 只支持注册**消费者（CONSUMER）**角色（本期口径）；PC 端注册、微信真机注册未做。
- **实名替身仅本地演示、非生产**：它模拟第三方实名回传，不是真实实名对接；生产仍只走真实第三方通道（R-02，不降级）。替身由 `realname-demo` 服务（`node:24-alpine` 镜像 + 挂载 `scripts/demo-realname-channel.mjs`；首次起栈需要拉取该镜像）提供，只在 `infra/docker-compose.handover.yml` 与 06 本机演示启动包中启用；ACC 只通过环境变量 `ACC_CHANNEL_REALNAME_BASE_URL` 指向它（未配置时 ACC 仍按既有口径返回 4001）。替身启动日志与脚本注释都写明「仅本地演示、非生产（非真实第三方实名）」。
- 2026-12-29 实测（Docker 子集：mysql、redis、realname-demo、acc、gateway；`ACC_CAPTCHA_TEST_MODE=true`）：全新手机号 13912345678 走通「取图形验证码 → test-answer → verify → register（CONSUMER）→ 替身自动回调（第 1 次尝试即被 ACC 受理）→ status=REALNAMED（accountId=acc_131320640723488768）→ login 200（accessToken）」；同号重复注册返回同一账户；种子账号 13800001111 登录仍 200；不带令牌访问 `/api/v1/acc/profile` 返回 401；日志未见密钥/令牌原文。
- 未实测：13 个常驻容器一起起栈全量 healthy（本轮只起了上述 5 个容器）；H5 页面内点注册的浏览器自动化（前端单测 + 产物字符串检查，见 `apps/miniprogram/src/pages/login/` 的 spec）；`start-demo.mjs` 全量宿主 10 进程（宿主缺 aicore/assist jar 且未起宿主 3307/6379，替身条目用同款 spawn 方式实测启停通过）。
