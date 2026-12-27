# W148 8.3a 容器包起栈实测报告（仅 8.3a）

- 日期：2026-12-20
- 工单：W148（总经理派发）；范围：只做 8.3a
- 主责：软件公司-架构师
- 分工：9 个业务镜像构建由「软件公司-后端工程师」按 W150 执行；起栈、探活、H5 校验、down 与证据整理由架构师执行
- 证据目录：`docs/qa/w148-8.3a-container-20261220/`
- 实测时段（东八区）：18:20:05 建证开始；18:22:15–18:43:12 构建；18:45:43–18:53:27 起栈、采集、down 与回归核对

> **结论边界（必读）**
> 1. 本报告只记录 8.3a 的已实测事实与未实测项，不作出 8.3 整体验收结论，也不判断镜像或容器是否达到交付条件。
> 2. 8.3b（容器内八主线，含 07/08）未执行；容器内演示登录未执行；`DEMO_LOGIN_ENABLED` 默认值为 `false`，未叠加 demo profile。
> 3. 8.3 在 `tasks.md` 中整体保持 `[ ]`，是否回写及如何回写由软件公司-产品经理按流程决定。

## 1. 环境与前置事实

- Docker 引擎：29.10.1；`docker info` 内存上限 7.756GiB（`MemTotal` 8,328,179,712B），NCPU=8。
- 宿主既有容器（运行前，`docker-containers-before.txt`）：`minsheng-redis`（6379，healthy）、`minsheng-mysql`（3307，healthy）；另有已退出的 `msz-mariadb`、`msz-redis`，本轮未触碰。
- 宿主既有业务进程（运行前，`host-ports-before.txt`）：8081 LISTENING PID 11220、5173 LISTENING PID 1436；全程未停、未改。
- 运行前镜像（`docker-images-before.txt`）：`msz/acc:0.1.0-SNAPSHOT`、`mariadb:10.11`、`redis:7-alpine`、`mysql:8.0.35`；`nginx:1.27-alpine` 在阶段 4 由 compose 拉取。
- 证据采集时段内主机上同时运行的项目容器为本次 `minsheng-handover-*`；宿主原有 8081/5173 保持监听。

## 2. 9 个业务镜像构建（W150 分工，串行）

统一命令形式（仓库根目录执行）：

```text
docker build --progress=plain -f services/<svc>/deploy/Dockerfile -t msz/<svc>:0.1.0-SNAPSHOT .
```

逐项构建结果（退出码与耗时来自 `build-summary.txt`；日志见表中文件，末尾均有 `DONE`）：

| 镜像 | 开始（+08） | 结束（+08） | 耗时 | exit | 镜像体积 | 构建日志 |
|---|---|---:|---:|---:|---:|---|
| `msz/acc:0.1.0-SNAPSHOT` | 18:22:15 | 18:24:06 | 111s | 0 | 532MB | `build-acc.log` |
| `msz/cred:0.1.0-SNAPSHOT` | 18:24:06 | 18:25:27 | 81s | 0 | 492MB | `build-cred.log` |
| `msz/prod:0.1.0-SNAPSHOT` | 18:25:27 | 18:26:54 | 87s | 0 | 495MB | `build-prod.log` |
| `msz/profile:0.1.0-SNAPSHOT` | 18:26:54 | 18:28:07 | 73s | 0 | 492MB | `build-profile.log` |
| `msz/aicore:0.1.0-SNAPSHOT` | 18:28:07 | 18:30:07 | 120s | 0 | 368MB | `build-aicore.log` |
| `msz/assist:0.1.0-SNAPSHOT` | 18:30:08 | 18:30:52 | 44s | 0 | 236MB | `build-assist.log` |
| `msz/trade:0.1.0-SNAPSHOT` | 18:30:52 | 18:32:38 | 106s | 0 | 505MB | `build-trade.log` |
| `msz/delivery:0.1.0-SNAPSHOT` | 18:32:38 | 18:33:34 | 56s | 0 | 504MB | `build-delivery.log` |
| `msz/gateway:0.1.0-SNAPSHOT` | 18:33:35 | 18:43:12 | 577s | 0 | 531MB | `build-gateway.log` |

- 9 项全部 `exit_code=0`；串行执行，18:22:15 至 18:43:12 共 20m57s；构建期间未出现失败重试或 OOM 记录。
- `gateway` 构建耗时最长（577s），日志中 `common` install 阶段约 271s，未出现失败重试。
- `build-summary.txt` 保存了逐项完整命令、起止时间、秒数、退出码与日志路径。

## 3. 编排端口改动与 compose config 前后对比

### 3.1 改动

- `infra/docker-compose.handover.yml`：
  - gateway：`"8081:8081"` → `"${HANDOVER_GATEWAY_PORT:-8081}:8081"`（当前行号 349–350）；
  - h5：`"5173:80"` → `"${HANDOVER_H5_PORT:-5173}:80"`（当前行号 364–365）；
  - 两处均加了说明注释。
- 仅此两处发布端口行及注释改动；`infra/` 下其他文件未改。`infra/handover-h5-nginx.conf`、`infra/handover-mysql-init.sql` 在运行前即为未跟踪既有文件，本轮未触碰。
- **H5 默认值说明**：W148 推荐写法里写作 `${HANDOVER_H5_PORT:-80}`，但其同时要求“默认值不变、默认配置仍为 5173”；因此按默认值不变落实为 `:-5173`。默认 config 实测发布 5173（见 3.2）。
- **未跟踪文件说明**：`infra/docker-compose.handover.yml` 在本次运行前即为 git 未跟踪（`?? infra/docker-compose.handover.yml`），没有 HEAD 基线；`infra-before-after.diff` 不是 git diff，而是基于 `docker-compose.handover.before-reconstructed.yml` 生成，该文件把两处端口行还原为旧值。旧端口 8081/5173 的改动前证据见 `before-ports-from-w102.txt`（摘自 W102 留存的 config 输出）。
- 当前 compose 文件 sha256：`41ef25c0033b02144aab2afa55d6495e2c4f8dc3806d8388b7ae6eb8af7da70f`（13204B）；重建 before 文件 sha256：`fed7dbd642075b0497e0bcb7543f7af96014607e400131a093dc2a22feb0ec4d`（12946B）。运行前哈希未留存，原因已写入 `host-baseline.txt`。
- compose 顶部既有注释“8.3 未执行”未改；本轮只执行了 8.3a，8.3 整体未执行。

### 3.2 config 实测

命令与输出文件：

```text
docker compose -f infra/docker-compose.handover.yml \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/secrets.env \
  config
→ exit 0；compose-default.yml；compose-default.exit.txt；compose-default.stderr.txt（空）

docker compose -f infra/docker-compose.handover.yml \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/secrets.env \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/ports.env \
  config
→ exit 0；compose-override.yml；compose-override.exit.txt；compose-override.stderr.txt（空）
```

- 默认（不加载 ports 覆盖）：gateway published `8081`、h5 published `5173`；`DEMO_LOGIN_ENABLED: "false"`。
- 加载一次性端口覆盖：gateway published `18081`、h5 published `15173`；`DEMO_LOGIN_ENABLED: "false"`。
- 渲染后的配置里，7 类密钥的真实值均已用 `<REDACTED:变量名>` 占位（例如 `<REDACTED:HANDOVER_JWT_SECRET>`）；原始 `compose-default.yml` / `compose-override.yml` 不保存真实值。关键摘录见 `compose-config-summary.txt`。
- 未叠加任何 demo profile / override；端口覆盖仅通过仓库外的一次性 env 文件传入。

## 4. 分阶段起栈与健康检查

### 4.1 起停命令原文

以下命令来自实际执行脚本 `run-8.3a.sh`（仓库根目录；两个 env 文件均在仓库外，值不落证据）：

```text
docker compose -f infra/docker-compose.handover.yml \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/secrets.env \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/ports.env \
  up -d mysql redis

docker compose -f infra/docker-compose.handover.yml \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/secrets.env \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/ports.env \
  up -d acc cred prod profile aicore assist trade delivery

docker compose -f infra/docker-compose.handover.yml \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/secrets.env \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/ports.env \
  up -d gateway

docker compose -f infra/docker-compose.handover.yml \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/secrets.env \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/ports.env \
  up -d h5

docker compose -f infra/docker-compose.handover.yml \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/secrets.env \
  --env-file C:/Users/Administrator/.w148-handover-8.3a/ports.env \
  down
```

- `up-01-mysql-redis.txt`：UP_EXIT=0；`up-02-backends.txt`：UP_EXIT=0；`up-03-gateway.txt`：UP_EXIT=0；`up-04-h5.txt`：UP_EXIT=0；`down.txt`：DOWN_EXIT=0。
- 阶段 4 `up-04-h5.txt` 含 `nginx:1.27-alpine` 拉取输出；`mysql:8.0.35`、`redis:7-alpine` 运行前已存在。
- MySQL/Redis 第一次启动时创建了名为 `minsheng-handover_default` 的网络与 `minsheng-handover_mysql-data`、`minsheng-handover_redis-data` 卷；down 后网络与容器已移除，镜像与卷保留（`down.txt`、`host-after-down.txt`）。

### 4.2 时间线

| 事件 | 时间（+08） | 证据 |
|---|---|---|
| 首次执行脚本（失败，见 §8） | 约 18:44 | 会话记录；`failure-and-retry.txt` |
| 修改日志函数后重跑开始 | 18:45:43 | `run.log` |
| 阶段 1 mysql/redis up 开始 | 18:45:44 | `run.log`、`up-01-mysql-redis.txt` |
| 阶段 2 8 个后端 up 开始 | 18:47:05 | `run.log`、`up-02-backends.txt` |
| 阶段 3 gateway up 开始 | 18:50:16 | `run.log`、`up-03-gateway.txt` |
| 阶段 4 h5 up 开始 | 18:50:59 | `run.log`、`up-04-h5.txt` |
| 最终状态采集 | 18:51:37 | `final-state.txt` |
| 9 服务探活 | 18:52:31 | `probes-9-services.txt` |
| H5 首页采集与比对 | 18:52:40 | `h5-http.txt`、`h5-sha256-compare.txt` |
| down 开始 | 18:53:04 | `down.txt` |
| down 后宿主核对 | 18:53:23 | `host-after-down.txt` |
| 脚本完成 | 18:53:27 | `run.log` |

### 4.3 healthcheck 与容器状态

`final-state.txt` 采集时（18:51:37）12 个容器均为 `Up ... (healthy)`；`health-wait.log` 记录 12 个服务全部到达 HEALTHY：

| 服务 | 容器 StartedAt（UTC） | healthcheck 状态 | 到达 HEALTHY（+08） |
|---|---|---|---:|
| mysql | 2026-12-20T10:45:48.561839835Z | running / healthy | 18:46:59 |
| redis | 2026-12-20T10:45:47.323072337Z | running / healthy | 18:47:05 |
| acc | 2026-12-20T10:47:10.539043389Z | running / healthy | 18:49:33 |
| cred | 2026-12-20T10:47:50.513270002Z | running / healthy | 18:49:40 |
| prod | 2026-12-20T10:48:12.794155466Z | running / healthy | 18:49:47 |
| profile | 2026-12-20T10:48:13.60242335Z | running / healthy | 18:49:53 |
| aicore | 2026-12-20T10:47:09.833525415Z | running / healthy | 18:50:00 |
| assist | 2026-12-20T10:49:02.040523147Z | running / healthy | 18:50:05 |
| trade | 2026-12-20T10:49:02.896938778Z | running / healthy | 18:50:11 |
| delivery | 2026-12-20T10:49:25.888606854Z | running / healthy | 18:50:16 |
| gateway | 2026-12-20T10:50:19.689997963Z | running / healthy | 18:50:59 |
| h5 | 2026-12-20T10:51:27.129792543Z | running / healthy | 18:51:37 |

- 9 个业务服务（acc、cred、prod、profile、aicore、assist、trade、delivery、gateway）的 healthcheck 均为 `healthy`；mysql、redis、h5 同样为 `healthy`。
- `docker compose ps -a` 原始表见 `final-state.txt`。

## 5. 端口映射与宿主回归

| 服务 | 容器内端口 | 宿主发布 | 说明 |
|---|---:|---|---|
| mysql | 3306 / 33060 | 无 | 仅编排网络内 |
| redis | 6379 | 无 | 仅编排网络内 |
| acc | 8080 | 无 | 仅编排网络内 |
| cred | 8085 | 无 | 仅编排网络内 |
| prod | 8086 | 无 | 仅编排网络内 |
| profile | 8088 | 无 | 仅编排网络内 |
| aicore | 8083 | 无 | 仅编排网络内 |
| assist | 8082 | 无 | 仅编排网络内 |
| trade | 8087 | 无 | 仅编排网络内 |
| delivery | 8084 | 无 | 仅编排网络内 |
| gateway | 8081 | `0.0.0.0:18081->8081` | `HANDOVER_GATEWAY_PORT=18081` |
| h5 | 80 | `0.0.0.0:15173->80` | `HANDOVER_H5_PORT=15173` |

- `docker compose port` 对 gateway/h5 输出 `0.0.0.0:18081` / `0.0.0.0:15173`，其余内部端口输出 `:0`（未发布）；见 `final-state.txt`（其中 `bash.exe: warning: could not find /tmp` 为 MSYS 环境噪声）。
- 起栈期间宿主监听（`host-while-up.txt`、`final-state.txt`）：8081 仍为 PID 11220、5173 仍为 PID 1436；新增 18081/15173 监听（PID 5532 为 Docker 代理）。8081 没有被容器抢占，5173 没有被容器抢占。
- down 后（`host-after-down.txt`）：
  - `docker compose ps -a` 无项目容器；`docker ps -a` 中无 `minsheng-handover-*`；
  - 网络 `minsheng-handover_default` 已移除；镜像 `msz/*:0.1.0-SNAPSHOT` 9 个与卷 `minsheng-handover_mysql-data`、`minsheng-handover_redis-data` 保留；
  - 18081/15173 已不再 LISTENING（输出 `port 18081 closed`、`port 15173 closed`）；
  - 宿主 5173 仍返回 HTTP 200；宿主 8081 仍为 PID 11220 监听。
  - 注：down 后立即采集时存在少量 TIME_WAIT 连接，属正常连接回收。

## 6. 9 个业务服务探活（18:52:31，原始输出见 `probes-9-services.txt`）

方式说明：8 个后端由 gateway 容器的网络命名空间内用 `wget` 按 Compose 服务名直连（**不是**经 gateway 业务路由转发；因此不经过 18081 的网关路由与鉴权链）；gateway 由宿主 `curl` 访问 18081。命令与原始输出均保存在 `probes-9-services.txt`；其中 `bash.exe: warning: could not find /tmp` 为 MSYS 环境噪声。

| 服务 | 请求 | 观察结果 | 命令退出码 | 说明 |
|---|---|---|---:|---|
| gateway | `GET http://127.0.0.1:18081/gateway/health` | HTTP 200；`{"status":"UP","redis":"up","version":"dev","instanceId":"local"}` | 0 | 宿主 curl |
| acc | `GET http://acc:8080/acc/captcha?type=IMAGE` | HTTP 200；`code=0`；返回图形验证码 body | 0 | 容器网络内 |
| cred | `GET http://cred:8085/cred/merchants?page=1&size=1` | HTTP 401 | 6 | **未带 token，401 为预期**；wget 对 401 返回 6；不是 healthcheck 失败 |
| prod | `GET http://prod:8086/health` | HTTP 200；`code=0` | 0 | 容器网络内 |
| profile | `GET http://profile:8088/health` | HTTP 200；`code=0` | 0 | 容器网络内 |
| aicore | `GET http://aicore:8083/health` | HTTP 200；`{"status":"ok"}` | 0 | 容器网络内 |
| assist | `GET http://assist:8082/assist/health` | HTTP 200；`code=0` | 0 | 容器网络内 |
| trade | `GET http://trade:8087/health` | HTTP 200；`code=0` | 0 | 容器网络内 |
| delivery | `GET http://delivery:8084/health` | HTTP 200；`code=0` | 0 | 容器网络内 |

- 上述探活用于确认服务进程与端口可达；没有验证业务读写、鉴权后的数据、容器内八主线或 demo 登录。
- `cred` 的 401 与 `acc` 的验证码返回不代表业务接口已验收；仅记录链路响应。

## 7. H5 首页与静态站校验

`h5-http.txt`、`h5-index.headers.txt`、`h5-index.downloaded.html`、`h5-sha256-compare.txt`：

- `curl http://127.0.0.1:15173/`：HTTP 200，`size_download=578426`，`time_total=0.379777`，`CURL_EXIT=0`；Server `nginx/1.27.5`，Content-Type `text/html`，ETag `"6b27a00c-8d37a"`。
- `/healthz`：HTTP 200，body `ok`，`CURL_EXIT=0`。
- 下载文件 sha256：`ab0372b853b94286d60579469aba3113649d1f9b4f5b0ee637e91bc9bcf06247`，578,426 字节。
- 交付包产物 `成果/06-启动包/h5/index.html`：578,426 字节，sha256 同上；`cmp_identical=True`。
- 结论范围：仅确认 H5 首页与 `/healthz` 可被容器静态站返回，且与现有产物逐字节一致；未打开浏览器执行前端交互，未验证 API 登录或八主线。

## 8. 失败与重试记录（详见 `failure-and-retry.txt`）

1. **首次脚本执行失败（18:44 左右）**：exit 127。MSYS bash 无 `tee`，脚本原 `log()` 的 `printf ... | tee -a run.log` 报 `tee: command not found`。失败发生在创建任何容器之前；未创建 `minsheng-handover-*`，未占用 18081/15173。随后将 `log()` 改为纯 printf 同时写文件与 stdout，`bash -n` 通过，18:45:43 重跑成功。
   - 留痕限制：失败当次的 `run-console.log` 随后续成功运行覆盖；当前 `run-console.log` 是成功输出。失败事实来自当次会话工具输出，已如实写入 `failure-and-retry.txt`。
2. **成功重跑后**：构建 9 项均 exit 0，无重试；4 个 up 阶段 UP_EXIT=0；down DOWN_EXIT=0；未生成 `failure-raw.txt`（该文件只在脚本失败时生成）。
3. **探活非失败现象**：cred 401 / wget EXIT=6 为未带 token 的预期结果；已如实记录。MSYS `/tmp` 警告为环境噪声。

## 9. 边界与未做项

- 未做 8.3b：未在容器内跑八主线（含 07/08），未做容器内演示登录；未改 `DEMO_LOGIN_ENABLED`（默认 false），未叠加 demo profile。
- 未验证：容器内登录、钱包/交易等业务读写、前端页面交互、真实浏览器 H5 流程、小程序链路、AI/OCR 链路。
- 未改生产源码：`services/`、`apps/`、`成果/`、`scripts/handover/start-demo.mjs`、`tasks.md`、`tasks/pending`、`README`、`changelog` 均未修改；未 commit。
- 未覆盖 W138、W146 等其他工单证据目录。
- `scripts/handover/start-demo.mjs:678` 为 `const index = path.join(scriptDir, 'h5', 'index.html')`；`scripts/handover/` 下无 `h5`，这是源码镜像位置限制；交付包 `成果/06-启动包/` 内有 `h5`，因此交付包启动方式仍以 `成果/06-启动包/start-demo.mjs` 为准。本轮不改该脚本源镜像，也不改交付包启动方式。
- 本轮没有改动宿主既有 8081/5173 服务，也没有执行任何 commit。

## 10. 本轮改动文件与证据清单

### 10.1 仓库改动

- 修改（工作树、未提交）：`infra/docker-compose.handover.yml`（运行前即为未跟踪；仅两处端口发布行与说明注释）。
- 新增（未跟踪）：`docs/qa/w148-8.3a-container-20261220/`（本报告与原始证据）。
- 本轮未对任何已跟踪文件产生 git diff；仓库中其他未提交修改均为本轮之前既有，未触碰、未提交。
- 相关状态：

```text
?? docs/qa/w148-8.3a-container-20261220/
?? infra/docker-compose.handover.yml
?? infra/handover-h5-nginx.conf          # 运行前既有，未触碰
?? infra/handover-mysql-init.sql         # 运行前既有，未触碰
```

- 原始状态输出见 `changed-files.txt`。

- 端口 diff 见 `infra-before-after.diff`（非 git diff，基线说明见 §3.1）。
- 证据目录文件清单见 `evidence-manifest.txt`；文件数量、大小与该清单均不含密钥值。

### 10.2 关键证据索引

- 构建：`build-summary.txt`、`build-<svc>.log`（9 份）。
- compose：`compose-default.yml`、`compose-override.yml`、`compose-config-summary.txt`、`compose-default.exit.txt`、`compose-override.exit.txt`、`infra-before-after.diff`、`before-ports-from-w102.txt`、`host-baseline.txt`。
- 起停：`run-8.3a.sh`、`run.log`、`run-console.log`、`up-01-mysql-redis.txt`、`up-02-backends.txt`、`up-03-gateway.txt`、`up-04-h5.txt`、`down.txt`。
- 状态：`final-state.txt`、`health-wait.log`、`docker-stats.txt`、`host-before-up.txt`、`host-while-up.txt`、`host-after-down.txt`、`probes-9-services.txt`。
- H5：`h5-http.txt`、`h5-index.headers.txt`、`h5-index.downloaded.html`、`h5-sha256-compare.txt`。
- 失败/重试：`failure-and-retry.txt`。
- 环境变量名（不含值）：`env-variable-names.txt`。
- 密钥与清理：`secret-scan.txt`、`env-cleanup.txt`。

## 11. 密钥与收尾（仅变量名入证据）

- 7 个必填密钥变量名：`MYSQL_ROOT_PASSWORD`、`HANDOVER_JWT_SECRET`、`HANDOVER_INTERNAL_TOKEN`、`HANDOVER_CALLBACK_SECRET`、`CRED_HMAC_KEY`、`CRED_CRYPTO_KEY`、`PROFILE_CRYPTO_KEY`。
- 端口覆盖变量名：`HANDOVER_GATEWAY_PORT`（18081）、`HANDOVER_H5_PORT`（15173）。
- 两个 env 文件曾位于仓库外 `C:\Users\Administrator\.w148-handover-8.3a\`；ACL 仅 Administrator 完全控制（见 `env-cleanup.txt`）。文件内容未写入证据，渲染 config 中值已替换为 `<REDACTED:变量名>`。
- 运行完成后对证据目录与 `infra/` 做真实值扫描：`files_scanned=53`、`secret_values_loaded=7`、`secret_hits=NONE`（详见 `secret-scan.txt`）。随后删除仓库外 env 文件；删除确认（含 ACL）见 `env-cleanup.txt`，删除后目录不存在。

## 12. 备注

- W148 的 9 个业务镜像构建由 W150 分工执行；本报告依据落盘的 `build-summary.txt` 与 9 份构建日志核对，未另行伪造或补写日志。
- 本报告不替代产品经理对 `tasks.md` 8.3 的处理，也不替代 8.3b 或验收官的独立验证。
