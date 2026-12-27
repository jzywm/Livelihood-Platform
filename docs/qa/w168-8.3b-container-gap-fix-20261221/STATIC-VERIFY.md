# W168 阶段一静态校验证据（2026-12-21）

范围：仅记录 A/B/C 三处编辑后的静态校验与资源只读快照。**未执行**阶段二：未构建镜像、未起/停容器栈、未停/重启宿主 9 个服务、未压测、未开微信开发者工具、未跑 MySQL4j 全量、未跑 mvn test。

工作目录：`C:/soft/progrom/Livelihood-Platform`。

## 1. 改动文件与行号

本轮修改的 4 个文件在当前工作树均为未跟踪文件（`git status --porcelain -- <文件>` 为 `??`，`git ls-files` 查不到），因此不出现在 `git diff --stat` 中；其内容以本文件 §4 的 SHA-256 与下列行号定位。另有 tracked 未提交改动 `services/aicore/pyproject.toml:30/33`（`python-multipart>=0.0.18`，W154 起已在工作树，本轮未改），重建镜像会安装；未改任何 Python/Java 业务代码。

- A 项：
  - `services/aicore/deploy/Dockerfile:36-38`：新增 2 行口径注释；`CMD` 改为先按 UTC 计算 `MONTH=$(date -u +%Y%m)`，再执行 `python -m alembic -c alembic.ini -x shard_month=$MONTH upgrade head`，最后 `exec python -m uvicorn ...`。
  - `scripts/handover/start-demo.mjs:488-493`：`migrateAicore()` 中按 `getUTCFullYear()` / `getUTCMonth()` 计算 `shardMonth`，`spawnSync` 参数新增 `-x shard_month=${shardMonth}`。
  - 镜像缺 `python-multipart` 核对：`services/aicore/pyproject.toml:30/33` 已声明 `"python-multipart>=0.0.18"`，`Dockerfile:14` 安装项目本身；本轮不改 Dockerfile 依赖，阶段二重建 `aicore` 后需 `import multipart` 复核（见 runbook §2.1）。
- B 项：
  - `infra/docker-compose.handover.yml:15-17`：头部说明新增 `trade-month-init` 与“8.3 尚未复走”。
  - `infra/docker-compose.handover.yml:282-297`：新增一次性服务 `trade-month-init`（`mysql:8.0.35`，`MYSQL_PWD: ${MYSQL_ROOT_PASSWORD:?required}`，依赖 `mysql` 与 `trade` 均 healthy，`entrypoint: ["sh","-c"]`，按 UTC 当月执行 `CREATE TABLE IF NOT EXISTS order_${MONTH} LIKE order_202611` 与 `escrow_${MONTH} LIKE escrow_202611`）。
  - `infra/docker-compose.handover.yml:368-369`：`gateway.depends_on` 新增 `trade-month-init: condition: service_completed_successfully`。
  - 未改 `scripts/handover/start-demo.mjs` 的宿主启动/建表路径。
- C 项：
  - `scripts/seed-demo-data.mjs:36-40`：头部新增容器模式说明；`:52` 读取 `CRED_CONTAINER`。
  - `scripts/seed-demo-data.mjs:64-77`：`readCredContainerKey(name)` 在运行期 `docker exec <CRED_CONTAINER> sh -c 'printf %s "$NAME"'` 读取容器内的 `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY`，只在内存 Base64 解码并校验**恰为 32 字节**；错误只含变量名/退出码，不打印值。
  - `scripts/seed-demo-data.mjs:79-80`：容器模式 `CRED_AES_KEY` 取 `CRED_CRYPTO_KEY`、`CRED_HMAC_KEY` 取 `CRED_HMAC_KEY`；非容器模式保持原 `TEST_KEY` / `null`。
  - `scripts/seed-demo-data.mjs:82-99`：`gcmEncrypt(key, domain, label, plain)` 显式传密钥；`encryptAcc` 仍用 `TEST_KEY`，`encryptCred` 用 `CRED_AES_KEY`（输出仍为 `k1:base64(iv):base64(ct+tag)`）。
  - `scripts/seed-demo-data.mjs:101-105`：`licenseNoHashFor` 容器模式为 `HMAC-SHA256(CRED_HMAC_KEY, licenseNo)` 小写 hex；`:167-171` 商户种子传入真实 licenseNo 生成 `licenseNoHash`。非容器模式维持原宿主占位行为。
  - 未改 cred Java 业务代码，未新增 `password`/`password_hash` 列，未改 `.tmp/w156-container-seed.sql`，也未复用其中旧密文。
- 新增文档：
  - `docs/qa/w168-8.3b-container-gap-fix-20261221/RUNBOOK-STAGE2.md`（仅准备，未执行）。
  - 本文件 `docs/qa/w168-8.3b-container-gap-fix-20261221/STATIC-VERIFY.md`。

## 2. 静态校验命令与原始结果

| 命令 | 原始输出/末行 | EXIT |
|---|---|---|
| `node --check scripts/seed-demo-data.mjs` | 无输出；`node_check_seed=0` | 0 |
| `node --check scripts/handover/start-demo.mjs` | 无输出；`node_check_start=0` | 0 |
| `grep -n "202612" services/aicore/deploy/Dockerfile scripts/handover/start-demo.mjs` | 无输出；`grep_202612_exit=1`（无字面量 202612） | 1 |
| `MYSQL_ROOT_PASSWORD=dummy ... docker compose -f infra/docker-compose.handover.yml config -q`（7 个密钥变量均传 `dummy`） | 无输出；`compose_config_exit=0` | 0 |
| `npx --no-install openspec validate --all --strict` | 末两行：`Totals: 34 passed, 0 failed (34 items)`；`openspec_exit=0` | 0 |
| `node scripts/check-doc-consistency.mjs` | 末两行：`PASS 19 / FAIL 0 / SKIP 3`；`doc_consistency_exit=0` | 0 |

补充（compose 渲染核对，dummy 值，非真实 env）：

- `docker compose ... config` 输出的 `trade-month-init.command` 保留了 `$$(date -u +%Y%m)`、`$${MONTH}`（Compose 的转义写法，运行时交给 `sh` 为 `$`）；`entrypoint: [sh, -c]`、`image: mysql:8.0.35`、`depends_on mysql/trade: service_healthy` 均存在。
- `gateway.depends_on` 渲染出 `trade-month-init: condition: service_completed_successfully`。
- 本轮未改 Python 文件，故未做 Python 语法检查；未新增 JS 文件，只改了 2 个既有 JS 文件并已 `node --check`。

## 3. git 状态与资源快照（只读命令）

| 时点 | 命令/来源 | 结果 |
|---|---|---|
| 作业下发基线（2026-12-21 20:37，W168 消息实测） | `os.freemem()`、`docker ps`、`git status --porcelain` | freemem 2.79GB；docker ps 4 个（运行 2 个）；status 262 行 |
| 阶段一静态作业后（2026-12-21 21:18–21:19 +08:00） | 以下命令实测 | `git status --porcelain \| wc -l` = **263**；`git diff --stat` 末行 = `162 files changed, 6734 insertions(+), 685 deletions(-)`；`docker ps -q \| wc -l` = **2** |
| 作业后 freemem | `node -e "console.log('freemem_gib='+(require('os').freemem()/1073741824).toFixed(2))"` | 只读校验期间多次采样：21:18:27Z `2.79` GiB、21:19:55Z `2.60` GiB、21:22:13Z `0.87` GiB、21:22:32Z `1.61` GiB；同期运行容器始终为 2 个，本单未执行任何重作业，波动来自其他作业占用 |
| 作业后 `docker ps -a` | `docker ps -a --format '{{.Names}}\t{{.Status}}\t{{.CreatedAt}}'` | `msz-mariadb` Exited (128) 4 天前；`msz-redis` Exited (0) 4 天前；`minsheng-redis` Up 11 小时 (healthy)；`minsheng-mysql` Up 11 小时 (healthy) |

说明：

1. status 由 262 增至 263，增量是新增的未跟踪目录 `docs/qa/w168-8.3b-container-gap-fix-20261221/`（Git 把未跟踪目录计为 1 行）；4 个被修改的 A/B/C 文件原本就是未跟踪文件，其编辑不改变 `git status` 行数，也不进入 `git diff --stat`。`git diff --stat` 仍为 `162 files changed, 6734 insertions(+), 685 deletions(-)`。未 `git add`、未 commit。
2. 容器数前后均为 2 个运行容器（`minsheng-redis`、`minsheng-mysql`）；`docker ps -a` 另含 2 个 4 天前已退出的旧容器 `msz-mariadb`、`msz-redis`，与本轮无关。
3. 未执行 `docker build` / `docker compose up` / `docker compose down` / 容器 restart / `stop-demo.mjs` / `start-demo.mjs`。`msz/aicore:0.1.0-SNAPSHOT` 镜像 `Created=2026-12-20T21:12:21.302603177Z`（早于本任务，未重建）。
4. 未跑 `mvn test`、Node 单测、MySQL4j 全量、压测，未开微信开发者工具。

## 4. 改动文件 SHA-256（阶段一结束时）

```text
f40d4c8fcd828055b70f89bf8d34245f60c89ebe7e96a335fb2d8049d27dbedb  services/aicore/deploy/Dockerfile
8c8a9a16c4d82fa7f7f7de1a55439e1f39094ef13f06c53bd10ad25068ecc266  scripts/handover/start-demo.mjs
dd9566073e8cd296a610e76b6aa3a00a36839123a67b14473d95828ffe7d7fa4  infra/docker-compose.handover.yml
56a6a41057924d5641908fe95efcfdeb45195aded9f6fe0c32540152bb669bd7  scripts/seed-demo-data.mjs
2c18f89744c1b317162dfa20dc165f48c88b4592ab89b3c64e2a27c7f1a5f527  docs/qa/w168-8.3b-container-gap-fix-20261221/RUNBOOK-STAGE2.md
```

阶段二 runbook 引用的 W156 只读 override 与 nginx 配置哈希已复核一致：

```text
cfcb909698fb6e813ac377a39c81f0d92615d921ce2d8567434b1263e87a32d1  docs/qa/w156-8.3b-container-walk-20261221/impl/docker-compose.w156-override.yml
062899bb0c3703fa476189dddbaa1527c53ea3196f3d000b425dbef3e399d20b  docs/qa/w156-8.3b-container-walk-20261221/impl/h5-window-nginx.conf
```

## 5. 未执行声明（R7）

- 镜像重建、`python-multipart` 容器内导入实测：未执行（阶段二）。
- 容器起栈、保留卷/新卷月表实测、容器种子与 `--verify`、03/05/06 解密验证、04/05 订单、08 上传：未执行（阶段二，待总经理放行）。
- 未判定 8.3 通过，未代产品经理勾选任何 tasks，未 commit。
