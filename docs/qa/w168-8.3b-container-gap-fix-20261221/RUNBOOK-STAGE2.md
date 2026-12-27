# W168 阶段二 runbook：8.3b 容器包缺口修复后的重作业复走

状态：**仅准备，未执行**。本文件只描述阶段二步骤，不构成任何“已通过”结论；阶段二必须等软件公司-总经理放行，且确认 W165（4.3 补走）已结束、当前没有其他重资源作业后再执行。按产品经理 2026-12-21 21:24 答复（W167/W172），阶段二采用 A 案：**H5 与 MP 两端都在同一个连续重作业窗口内复走**，两端各完成 03、04、05、06、08，并按角色各建立消费者/经营者两个容器内登录会话（每端 2 个，共 4 个）；01/02/07 依 R6 不重复走查。

关联：W168 / W167 / W172 / W173（8.3b 容器包缺口修复与阶段二口径更新）。本轮阶段一仅编辑与静态校验，阶段二才允许重建镜像、起容器栈、停/启宿主服务、走查。

## 0. 阶段二目标与边界

1. 只重建 `msz/aicore:0.1.0-SNAPSHOT` 镜像（A 项改了 Dockerfile CMD）。
2. 容器栈使用**保留卷**路径验证 B 项：`trade.order_YYYYMM`、`trade.escrow_YYYYMM` 由一次性服务 `trade-month-init` 建出，不依赖空卷首次 init；新卷路径只做启动顺序说明，不作为本轮实测结论。
3. 容器种子改用容器内 `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY` 同源生成（C 项），验证 03/05/06 不再因 AES-256-GCM 解密失败返回 500。
4. **两端复走**：在同一个连续重作业窗口内，按先 H5 后 MP 的顺序，两端各做 03、04、05、06、08，并把消费者（03–06）与经营者（08）两个角色会话分开建立；证据按端分目录、报告分端分段，两端分别给出通过/阻断结论。任一条在任一端仍阻断，8.3 都不判通过，但保留 A/B/C 三处修复事实与阻断证据。
5. **01/02/07 不重复走查**：依 R6，报告写明沿用 W156（W160 回执）两端已通过结论及 W140 登录证据（`docs/qa/w140-captcha-login-20261220/`）的依据。容器内登录会话只用于 03–08 的会话建立/复用，不记作 01 通过，不关闭生产验证码，也不改写 W140/W156 旧证据。
6. **override 边界**：W156 的 A 案（H5 同源 mock-oss）override 仅作为 08 mock-oss 上传链路的窗口期手段，不写入镜像/仓库、随容器销毁；不得拿它掩盖 A/B/C 三处修复，A/B/C 必须以标准容器启动、容器同源种子、容器当月五张表为验证依据。
7. 不顺手修网关 504、不改业务代码、不改需求/spec/tasks、不 commit、不勾 tasks。
8. 本文档不含任何密钥、口令、令牌、env 文件内容；执行期的真实值只在进程环境变量和窗口期 env 文件里出现。

## 1. 作业前闸门与快照（必须先做）

### 1.1 资源与串行闸门

- 依据 `docs/standards/16-多Bot并发与资源使用纪律.md`：
  - R1/R5：同一时刻只允许一个重作业；确认 W165 已结束并有收尾证据、没有其他重作业在跑。阶段二为**一个连续重作业窗口**，H5 与 MP 在同一窗口内顺序执行，期间不得并发其他重作业；若不能确认，停止并回报，不抢通道。
  - R2：容器栈运行期间不保留宿主 9 个业务服务（只允许保留 H5 5173 与网关 8081；本 runbook 采用更严格方案，见 §3）。
  - R3：可用内存低于 4 GiB 不得构建或起栈；低于 2.5 GiB 只允许只读/文档。
  - R4：完成后 10 分钟内 `down` 并记录内存回落；R7：跳过项必须写“未执行 + 原因”。
- 证据目录固定为：共享证据 `docs/qa/w168-8.3b-container-gap-fix-20261221/stage2/shared/`，H5 走查 `stage2/h5/`，MP 走查 `stage2/mp/`，报告 `stage2/REPORT.md`；只写本单新目录，不写旧证据目录。
- 采集快照（输出只写入 `stage2/shared/`）：

```bash
node -e "console.log('utc='+new Date().toISOString()+' freemem_gib='+(require('os').freemem()/1073741824).toFixed(2))"
docker ps -a --format '{{.Names}}\t{{.Status}}\t{{.Ports}}'
docker ps -q | wc -l
git status --porcelain | wc -l
git diff --stat
```

- 记录闸门结论：`freemem >= 4.0 GiB`、W165 已收尾、无其他重作业、无残留 `minsheng-handover-*` 容器（若有，先记录并按 §3 收尾旧栈；不得直接对不明容器 down）。
- 连续窗口执行约定：H5 端走查完成后再切换到 MP 端；切换前记录时间、容器健康与 `freemem`。期间不得插入其他重作业；开发者工具只在阶段二窗口内按 R1 使用。

### 1.2 窗口期 env 文件（只在仓库外，禁止入 git/证据）

- 需要 9 个变量名：`MYSQL_ROOT_PASSWORD`、`HANDOVER_JWT_SECRET`、`HANDOVER_INTERNAL_TOKEN`、`HANDOVER_CALLBACK_SECRET`、`CRED_HMAC_KEY`、`CRED_CRYPTO_KEY`、`PROFILE_CRYPTO_KEY`、`HANDOVER_GATEWAY_PORT`、`HANDOVER_H5_PORT`。
- 建议路径 `C:/Users/Administrator/.w168-handover-8.3b/w168.env`，仅当前 Windows 用户可读；值使用窗口期专用随机值，不复用生产密钥、不写入仓库/脚本/日志/回执。
- 如 W156 保留的窗口期 env 仍存在（`C:/Users/Administrator/.w156-handover-8.3b/w156.env`），可在不打印内容的前提下复制为 `w168.env` 复用；复制后只记录其文件名与校验哈希，不记录内容。
- 本 runbook 只为 18081/15173 窗口准备，env 中设 `HANDOVER_GATEWAY_PORT=18081`、`HANDOVER_H5_PORT=15173`（非密钥）；若改用其他端口，走查地址与 override 需同步调整，并从头重新取证。
- **禁止**：对真实 env 执行并把 `docker compose config` 输出贴进证据（会展开密钥）、对 cred 容器执行 `docker inspect`（会暴露环境变量值）、开启 `set -x`、把 env 文件复制进仓库。

## 2. 镜像准备

### 2.1 只重建 aicore（A 项）

```bash
docker build --progress=plain -f services/aicore/deploy/Dockerfile -t msz/aicore:0.1.0-SNAPSHOT .
```

- 构建前确认 `freemem >= 4 GiB`，宿主 9 个业务服务已停（§3），不是与 W165 并行。
- 构建上下文包含工作树中 `services/aicore/pyproject.toml` 的 `python-multipart>=0.0.18`（W154 起已在工作树，W156 新镜像实测 0.0.37），重建镜像会自动安装；不需要也不允许为它改业务 Python 代码。
- 构建后核对镜像内容（静态与运行时导入两步，输出保存到新证据目录）：

```bash
docker image inspect msz/aicore:0.1.0-SNAPSHOT --format '{{json .Config.Cmd}}'
docker run --rm --entrypoint python msz/aicore:0.1.0-SNAPSHOT \
  -c "import multipart; print('python-multipart=' + multipart.__version__)"
```

- 期望：`Config.Cmd` 是 `sh -c` 形式，包含 `MONTH=$(date -u +%Y%m)`、`-x shard_month=$MONTH upgrade head` 和 `exec python -m uvicorn ...`；**不得出现字面量 202612**；`python-multipart` 有版本输出且导入不报错。若导入失败，停止并回报 A 项未闭合，不进入起栈。
- B/C 不重建镜像：B 的一次性建表服务使用已在本地的 `mysql:8.0.35`（先 `docker image inspect mysql:8.0.35 --format '{{.Id}}'` 确认；缺失则需要拉取，计入网络/资源审批），不改 trade 镜像；C 只改宿主侧种子脚本，不改 cred 镜像。

## 3. 起栈前停宿主服务（R2，严格方案）

1. 记录当前宿主服务与本机容器（§1.1）。
2. 停止宿主启动包管理的服务（只按本仓库启动包状态停止，不杀外部已有服务）：

```bash
node "成果/06-启动包/stop-demo.mjs"
```

3. 核对 8080–8088、5173 无本仓库启动包监听；18081、15173 无监听：

```powershell
pwsh -NoProfile -Command "Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 8080..8088,5173,18081,15173 } | Select-Object LocalAddress,LocalPort,OwningProcess"
```

4. 记录 `stop-demo.mjs` 输出与服务端口结论。本方案比 R2 允许的“保留 H5 5173 与 gateway 8081”更严格：9 个宿主后端全停。若 `stop-demo.mjs` 因 `depsStarted` 一并停了宿主 `minsheng-mysql`/`minsheng-redis`，如实记录；容器栈使用自己的 MySQL/Redis，不复用宿主容器；收尾由 §8 的 `start-demo.mjs` 恢复。若 H5 5173 或 gateway 8081 仍有非启动包管理的外部进程，不得强杀，记录 PID/归属并按 R2 判断是否允许保留（仅 H5 5173 与 gateway 8081 可留，且容器走查使用 15173/18081，不占用它们）。

## 4. 起容器栈（不依赖 `--wait`）

窗口期只读复用 W156 的 override 与 h5 nginx 配置，**不修改旧证据目录**：

- `docs/qa/w156-8.3b-container-walk-20261221/impl/docker-compose.w156-override.yml`，sha256 `cfcb909698fb6e813ac377a39c81f0d92615d921ce2d8567434b1263e87a32d1`；
- `docs/qa/w156-8.3b-container-walk-20261221/impl/h5-window-nginx.conf`，sha256 `062899bb0c3703fa476189dddbaa1527c53ea3196f3d000b425dbef3e399d20b`。

该 override 仅做四件事：H5 使用窗口期 nginx（响应内 8081→18081 改写、`/aicore/mock-oss/` 同源反代到 aicore:8083）、gateway CORS 增 `http://127.0.0.1:15173`、aicore 注入非密钥 `AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:15173`、放宽慢启动服务 healthcheck 宽限。

**override 使用边界（W172 口径）**：以上 W156 override 与 h5 nginx 配置仅作为 08 mock-oss 上传链路的窗口期手段，只读引用，不写入镜像/仓库、不提交，随容器 `down` 销毁；旧证据目录只读，不修改、不覆盖。不得拿它掩盖 A/B/C 三处修复：A 以 aicore 标准容器启动后自动出现迁移成功日志与三张月表为证，B 以 `trade-month-init` 建出当月两张 trade 表为证，C 以容器同源种子后 03/05/06 解密成功为证。H5 端优先零调整复用上述 override。MP 端是否需要调整上传入口（含仅窗口期新 override 方案）按 §7.4 执行；不得改 W156 文件或旧证据。

```bash
ENV_FILE="C:/Users/Administrator/.w168-handover-8.3b/w168.env"
COMPOSE=(docker compose
  -f infra/docker-compose.handover.yml
  -f "成果/06-启动包/docker-compose.demo.yml"
  -f docs/qa/w156-8.3b-container-walk-20261221/impl/docker-compose.w156-override.yml
  --env-file "$ENV_FILE")
"${COMPOSE[@]}" up -d --no-build
```

注意：

- **不要用 `up --wait` 作为唯一等待手段**：`trade-month-init` 是一次性完成服务，`up --wait` 对已完成服务的处理本轮未实测；改用 `up -d` 后轮询容器状态与退出码。
- 起栈前再次确认 `freemem >= 4 GiB`；起栈后记录 `docker ps`、各服务 health、`trade-month-init` 状态，不并发跑其他重作业。
- 轮询命令（示例）：

```bash
"${COMPOSE[@]}" ps -a
docker inspect --format '{{.State.Status}} exit={{.State.ExitCode}} finished={{.State.FinishedAt}}' minsheng-handover-trade-month-init-1
docker inspect --format '{{.State.Status}} health={{.State.Health.Status}} started={{.State.StartedAt}}' minsheng-handover-gateway-1
```

- 成功门槛：9 个长期业务服务 + mysql + redis + h5 共 12 个容器 Up/healthy；新增的一次性 `trade-month-init` 退出码 0（exited），合计 13 个容器；`gateway` 已启动。状态以 `"${COMPOSE[@]}" ps -a` 实际输出为准。若 `trade-month-init` 非 0、gateway 不健康或任一步出现停止条件，立即执行 §8 收尾，不继续走查。
- B 项启动顺序核对：`trade-month-init` 的 `FinishedAt` 应不晚于 gateway 的 `StartedAt`；`trade-month-init` 日志应含两行当月表名（`docker logs minsheng-handover-trade-month-init-1`，不含密钥）。基础编排 `gateway.depends_on` 已新增 `trade-month-init: condition: service_completed_successfully`，override 不改动该项。
- A 项运行时核对：`docker logs minsheng-handover-aicore-1`（或 `"${COMPOSE[@]}" logs aicore`）中应有 `[alembic] 分片物理表已就绪（委托 ensure_month_tables）：YYYYMM`，且 `YYYYMM` 等于当次 UTC 月；若没有该行，即使月表已存在（可能是 W156 人工建的）也不得判 A 项通过，只能记录“未观察到迁移成功行 + 原因”。

### 4.1 B 项新卷/旧卷说明（核实口径）

- 新卷：空 `mysql-data` → `mysql` 容器首次启动执行 `infra/handover-mysql-init.sql` 创建 8 个库（`acc/cred/perf/prod/trade/profile/delivery/aicore`）→ `trade` 启动，Flyway V1–V5 建出 `trade.order_202611`、`trade.escrow_202611` 以及 V2/V4/V5 的列 → trade healthcheck 通过 → `trade-month-init` 启动，按 UTC 当月执行 `CREATE TABLE IF NOT EXISTS order_YYYYMM LIKE order_202611` 与 `escrow_YYYYMM LIKE escrow_202611` → 退出 0 → gateway 启动（再往后 h5）。
- 保留卷（本轮重点）：`order_202611`/`escrow_202611` 与其它历史库已在；`trade-month-init` 每次 `up` 都会运行，`IF NOT EXISTS` 幂等，不依赖首次 init SQL 是否执行过。
- 本轮只实测保留卷路径；新卷路径若要实测，需另建独立 compose 项目和端口、且会占用额外资源，未获总经理放行不做，并在证据中写“新卷路径未实测 + 原因”，不得用旧卷结果冒充新卷实测。
- 宿主 `scripts/handover/start-demo.mjs` 启动路径：W167 未强制覆盖，本单不修改；宿主 `minsheng-mysql` 已有 `order_202612`/`escrow_202612` 时宿主路径不受影响。本单只对容器编排负责。若后续要求宿主路径也自动补建当月表，需另立任务；不得在本单偷偷改 `start-demo.mjs` 的建表语义。

## 5. C 项：容器密钥同源种子

前提：容器栈健康，`trade-month-init` 已退出 0，cred 容器在运行；以下命令只在已关闭回显的 shell 中执行（禁止 `set -x`）。

```bash
set +x
set -a
. "$ENV_FILE"
set +a
export MYSQL_PWD="$MYSQL_ROOT_PASSWORD"
MYSQL_CONTAINER=minsheng-handover-mysql-1 \
CRED_CONTAINER=minsheng-handover-cred-1 \
node scripts/seed-demo-data.mjs --apply
```

- 机制：`CRED_CONTAINER` 非空时，种子脚本运行期通过 `docker exec <cred容器> sh -c 'printf %s "$CRED_CRYPTO_KEY"'` 与 `... "$CRED_HMAC_KEY"` 读取密钥，只在 Node 进程内存中 Base64 解码并校验为 32 字节；不打印、不写文件、不经过命令行参数。CRED 密文改用该容器密钥生成 `k1:base64(iv):base64(ct+tag)`；`license_no_hash` 改用该容器 HMAC-SHA256 生成 64 位小写 hex。ACC 密文仍用原本地测试密钥（与宿主/容器 acc 的本地联调口径一致）；不设置 `CRED_CONTAINER` 时脚本完全保持宿主原行为。
- 密码/密钥传递：`MYSQL_PWD` 通过环境变量传给 docker CLI，种子脚本给 `docker exec` 增加 `-e MYSQL_PWD`（不把值放到 docker 参数表），SQL 通过 stdin 交给容器 mysql 客户端；不生成/不覆盖 `.tmp/w156-container-seed.sql`，不复用旧宿主密钥密文。
- 输出只应包含计数和三个本地演示测试号；不得把 `--sql` 输出保存到文件或证据（`--sql` 会把种子密文打到 stdout，本阶段不需要）。
- 如脚本因容器名/权限/密钥长度失败，错误信息只应含变量名/退出码/MySQL 错误；记录失败并停止，不改密钥、不打印 env、不尝试伪造哈希。

### 5.1 种子校验（优先，失败才用容器侧计数）

```bash
MYSQL_CONTAINER=minsheng-handover-mysql-1 \
CRED_CONTAINER=minsheng-handover-cred-1 \
node scripts/seed-demo-data.mjs --verify
```

- W156 记录宿主 Node 的 `--verify` 曾以 `3221225794` 退出；若本轮复现，必须记录“node --verify 未通过（exit=3221225794）”，不得写成通过。随后可用下面容器侧 SQL 计数作为替代证据，并明确标注“容器侧 SQL 计数，不等同于 node --verify 通过”：

```bash
docker exec -i -e MYSQL_PWD "$MYSQL_CONTAINER" mysql -u root --default-character-set=utf8mb4 -N -B -e "
SELECT 'acc.account', COUNT(*) FROM acc.account;
SELECT 'cred.merchant', COUNT(*) FROM cred.merchant;
SELECT 'cred.approved', COUNT(*) FROM cred.merchant WHERE audit_status='APPROVED';
SELECT 'prod.item', COUNT(*) FROM prod.item;
SELECT 'prod.listed', COUNT(*) FROM prod.item WHERE audit_status='LISTED';
SELECT 'schemas', COUNT(DISTINCT table_schema) FROM information_schema.tables
  WHERE table_schema IN ('acc','cred','perf','prod','trade','profile','delivery','aicore');
"
```

期望（与 W156 的容器种子口径及脚本断言一致）：`acc.account=3`、`cred.merchant>=8`、`approved=8`、`prod.item=1`、`listed=1`、`schemas=8`；若实际不同，停止并记录，不补造数据、不改 cred 业务代码。

### 5.2 C 项解密成功验证

在 03/05/06 页面/接口走查中验证，不额外造数：

- 03 一店一档：`GET /api/v1/cred/merchants/m_2001` 返回 200 且响应 `code=0`（正文含解密后的商户字段）；同时检查 cred 容器日志无 `AES-256-GCM 解密失败`。
- 05 订单/榜单页：`GET /api/v1/cred/redblack?...` 返回 200 且 `code=0`；05 页面不显示“服务暂时不可用/数据库错误”。若进入订单列表，另见 §7 的 04/05 订单验证。
- 06 我的：`GET /api/v1/cred/score/mine` 返回 200 且 `code=0`；`acc/wallet/summary` 与 `acc/wallet/flows` 记录实际状态（W156 存在 504 观察项，不把它记成通过；若仍 504，记“未通过/受限 + 原因”，不归因于 C 项 AES 已修复）。
- 每条失败都要保留 `traceId`、状态码和对应服务日志片段；不把 500/502/504 写成成功。

## 6. 月表存在、形状与时序验证

在容器内执行（`$MYSQL_CONTAINER` 已由 §5 赋值；`MONTH` 必须按 UTC 计算，不能用本地时区）：

```bash
MONTH="$(date -u +%Y%m)"
docker exec -e MYSQL_PWD "$MYSQL_CONTAINER" mysql -u root --default-character-set=utf8mb4 -N -B -e "
SELECT table_schema, table_name FROM information_schema.tables
WHERE (table_schema='trade' AND table_name IN ('order_${MONTH}','escrow_${MONTH}'))
   OR (table_schema='aicore' AND table_name IN ('ai_task_${MONTH}','ocr_result_${MONTH}','ocr_correction_${MONTH}'))
ORDER BY table_schema, table_name;
"
```

期望恰好 5 行：`trade.order_YYYYMM`、`trade.escrow_YYYYMM`、`aicore.ai_task_YYYYMM`、`aicore.ocr_result_YYYYMM`、`aicore.ocr_correction_YYYYMM`。若少于 5 行，停止，不进入 04/05/08。

形状/幂等补充：

- `SHOW CREATE TABLE trade.order_${MONTH}` 与 `SHOW CREATE TABLE trade.order_202611` 对比列清单（V2/V4/V5 的列应继承）；`escrow_${MONTH}` 同理对比 `escrow_202611`。只记录列名与索引名，不记录任何数据。
- 重复执行一次 `"${COMPOSE[@]}" up -d --no-build` 或单独再跑 `trade-month-init` 后再次查 5 行，验证 `IF NOT EXISTS` 幂等；该动作不是重作业，但须确保仍有 `freemem >= 4 GiB`，若内存不足则记录未执行。
- 时序：`trade-month-init` 的 `State.ExitCode=0` 且 `State.FinishedAt <= gateway.State.StartedAt`；`trade-month-init` 日志显示两张表名；gateway 健康。

### 6.1 与宿主库隔离验证

1. 端口证据：`docker port minsheng-handover-mysql-1` 应为空（mysql/redis 不映射宿主端口）；编排文件中这两个服务没有 `ports`。`docker ps` 中容器 mysql 的 PORTS 列不应有宿主映射。
2. 服务器身份：容器内执行

```bash
docker exec -e MYSQL_PWD "$MYSQL_CONTAINER" mysql -u root -N -B -e "SELECT @@server_uuid, @@hostname, @@port;"
```

   记录容器 `server_uuid`/`hostname`。宿主库若可用现有只读凭据（走 127.0.0.1:3307 或 `docker exec minsheng-mysql mysql -h 127.0.0.1 -P 3306 ...`，口令只经环境变量，不打印），再查同一组值，期望 UUID/hostname 与容器不同。若宿主凭据不可用或宿主库已随 R2 停止，明确写“宿主 UUID 比对未执行 + 原因”，不得用容器查询冒充宿主查询。
3. 不混用：容器内业务库连接串指向 compose 服务名 `mysql:3306`（含口令的连接串不得打印）；宿主服务若恢复，使用宿主 3307/宿主 env，与容器库无关。将容器侧种子计数与宿主侧查询分开记录，明确标注对象是“容器”还是“宿主”。

## 7. 8.3b 复走：H5 与 MP 两端 ×（03、04、05、06、08）+ 每端两个角色容器内登录会话

按产品经理 2026-12-21 21:24 答复（W167/W172）与 `docs/standards/16-多Bot并发与资源使用纪律.md` R6：

- 本轮只走查两端 × 03、04、05、06、08；01/02/07 依 R6 不重复走查。报告必须写明沿用 W156（W160 回执）两端已通过结论及 W140 登录证据（`docs/qa/w140-captcha-login-20261220/INDEX.md` 等）作为依据；不重跑 01/02/07，不改写 W140/W156 旧证据。
- 每端为消费者/经营者各建一个容器内登录会话（每端 2 个，共 4 个），只用于建立/复用 03–08 会话；不得重解验证码、不得重跑 01 页面登录、不得调用 `/acc/captcha/test-answer`、不得关闭生产验证码。该会话不记作 01 通过，也不替代 W140 的已通过结论。
- 证据按端分目录：共享证据写入 `stage2/shared/`；H5 走查写入 `stage2/h5/`；MP 走查写入 `stage2/mp/`；报告写入 `stage2/REPORT.md`，分 H5 / MP 两段并分别给出通过/阻断结论。任一条在任一端仍阻断，8.3 都不得判通过，但必须保留 A/B/C 三处修复事实与阻断证据。
- 两端在同一个连续重作业窗口内按 **H5 → MP** 顺序执行；期间不得并发其他重作业；切换端前记录时间、容器健康与 `freemem`。开发者工具只在阶段二窗口内按 R1 使用，不打开其它重作业。
- **产品经理 2026-12-21 追加口径（W174）**：① 每端每角色的会话结论只写“容器内登录建立会话（demo-login）+ /acc/me 返回 acc_xxxx”，禁止写“登录链通过”，demo-login 仅用于建立会话、不据此判 01 通过；② 新增 `stage2/h5/session-requests.log` 与 `stage2/mp/session-requests.log`，demo-login、`/acc/me`、前端 refresh（如有）均须每请求一行并给出 `grep -n` 实测行号；③ 每端 08 必须在 `acc_1002`/`MERCHANT` 会话下，附 `/acc/me` 的账号、角色、HTTP 状态、时间与 `grep -n` 行号，并同时具备前端 `getPrimaryRole()` 回填证据，refresh 失败仅 `/acc/me` 200 不得判 08 通过；④ 上述要求与原有“demo-login 不记 01 通过”“MP 08 的 OCR/`grep -n` 硬要求”叠加，不冲突。

### 7.1 环境、入口与只读复用

- H5：`http://127.0.0.1:15173/`（容器 nginx，响应内 API 地址改写为 18081）；网关：`http://127.0.0.1:18081/`；aicore 不发布宿主端口，通过 H5 同源 `/aicore/mock-oss/` 反代。MP 按 W156 流程使用开发者工具（automator 端点 `ws://127.0.0.1:9420`），API 指向 `http://127.0.0.1:18081/api/v1`；构建/连接方式只读复用 W156，临时产物放 `.tmp/w168/`。
- 只从宿主访问 15173/18081；不访问 8081/5173 的宿主服务。
- 走查脚本/截图/请求清单只写本单 `stage2/shared/`、`stage2/h5/`、`stage2/mp/` 新目录；W156 的 H5/MP 脚本与流程仅**只读复用**或复制到 `.tmp/w168/` 后改输出路径，不得写回、不得覆盖 W156/W165 旧证据、`成果/` 交付物或 `.tmp/w156`。浏览器/开发者工具临时用户目录放 `.tmp/w168/`，结束清理。
- `docs/qa/w156-8.3b-container-walk-20261221/` 与 `docs/qa/w140-captcha-login-20261220/` 均只读引用；前者为 01/02/07 已通过结论及 08 旧流程依据，后者为 01 登录已通过依据。下文 W156 脚本路径均相对 W156 根目录（`walk/container-20261221/...`）。

### 7.2 容器内登录会话（每端按角色各建一个会话，R6）

- **禁止项**：不重解验证码、不重跑 01 页面登录、不调用 `/acc/captcha/test-answer`、不关闭或绕过生产验证码、不使用关闭验证码或页面验证码重试类方案。不得把本地假会话当真实会话用于 03–08：MP 的 `demo.access.*`（`accountId=acc_demo`，见 `apps/miniprogram/src/pages/login/demo-session.ts`）与 H5 `loginAsDemo` 的占位 `demo-access-token` 一律禁止写入存储或发往后端。只允许经 18081 `POST /api/v1/acc/auth/demo-login`（仅窗口期演示 profile）取真实会话，或复用与本次 env 同源、未过期的 W156 真实登录态；该会话只用于 03–08，不记作 01 通过，不替代 W140/W156（W160 回执）的 01 结论。
- **窗口 env 来源**：`DEMO_LOGIN_ENABLED`、`DEMO_LOGIN_CODE`、`DEMO_LOGIN_MOBILES` 来自窗口期演示 profile `成果/06-启动包/docker-compose.demo.yml`（分别见 L26、L27、L28）；当前演示值由 compose 注入，`infra/docker-compose.handover.yml` 默认 `DEMO_LOGIN_ENABLED=false`（`services/acc/.env.example:23`、`services/acc/README.md:48` 默认 false）。`DEMO_LOGIN_CODE` 不得写入 runbook、命令行回显、脚本、日志、证据或提交；脚本运行时从窗口期配置读取（复用 W156 `walk/container-20261221/env/demo-login.mjs` 的方法，只记 `demoCodeSource`/行号/长度/sha256 前 16）。`DEMO_LOGIN_ENABLED` 等窗口开关不进入镜像、仓库或旧证据；演示 profile 仅本窗口期有效，结束随 `down`（不加 `-v`）销毁。白名单仅 `13800001111,13800002222,13800003333`，非白名单号不得尝试。
- **建立流程（两端相同；每端每角色一个会话）**：
  1. `POST http://127.0.0.1:18081/api/v1/acc/auth/demo-login`，body 只含白名单 mobile 与运行时读取的演示码；记录 HTTP 状态、`accountId`、`role`、`expiresIn`、token 长度，不记 token。`accessToken` 只取响应体；不要假定 refresh 也在 body（W156 `impl/container-demo-login-smoke.json` 实测 `refreshInBody:false`）。
  2. `refresh_token` 只在内存中从响应 `Set-Cookie` 解析（cookie 名默认 `refresh_token`，属性为 `HttpOnly; Secure; SameSite=…; Path=/api/v1/acc/auth; Max-Age=…`）；不打印、不落盘。证据只记 cookie 名、属性是否齐全、`Max-Age` 数值或“缺失”、`Set-Cookie` 条数，不记 cookie 值。
  3. 收到响应即算两个绝对过期毫秒：`access-expires-at = now + expiresIn*1000`；`refresh-expires-at = now + Max-Age*1000`。`Max-Age` 缺失时按 7 天并记录“Max-Age 缺失，按 7 天”；不得把猜测写成实测。若会话经 refresh 预实测，`refresh-expires-at` 改用换发响应 `refreshExpiresIn` 或新 `Set-Cookie` 的 `Max-Age`（同源），并记录来源。
  4. MP 用 automator 的 `wx.setStorageSync` 写四键（`apps/miniprogram/src/session/index.ts:48` 实测）：`msz.miniprogram.session.access-token`、`msz.miniprogram.session.refresh-token`、`msz.miniprogram.session.access-expires-at`、`msz.miniprogram.session.refresh-expires-at`。H5 使用同一组四键写入浏览器 localStorage（依据 W156 `08/h5/attempt1-token-inject-role-missing` 的四键写入后已能携带真实 access token 访问 `/acc/me` 等接口）。过期时间写数值毫秒，令牌写字符串；**不得把令牌 `JSON.stringify` 成带引号字符串**（`readTokenStorage` 对带引号/JSON 残片按无会话）。
  5. 以该 accessToken 调 `GET http://127.0.0.1:18081/api/v1/acc/me`（H5 由页面请求层或浏览器同源，MP 由 automator/开发者工具请求），校验 HTTP 200 且 `accountId`/`role` 与下列映射一致。校验失败或 401 即阻断本会话，不得继续该角色走查，不得改用假 token、占位会话或页面验证码补。
  6. 一个角色会话只在本次窗口内保留；切角色前先删除四键并确认旧会话不再发请求，再按上述流程建立新角色会话。会话若在 access 有效期内无法完成该角色全部走查，记录“会话过期/受限 + 原因”；不得无限重登制造重复会话。
  7. 窗口结束：两端删除四键并调用前端 `clearSession`（若可用），清理浏览器 localStorage、开发者工具/浏览器临时用户目录，容器 `down`（不加 `-v`）销毁窗口期 env；不得留下可用会话。
- **登录证据（脱敏，固定字段与措辞）**：每端每角色会话单独记一行，至少列 `端`、`角色`、`mobile`、`accountId`、`role`、`会话建立时间`、`expiresIn`、access token 长度、`Set-Cookie` 名称/属性/`Max-Age`（缺失按 7 天并注明）、四键写入结果、`/acc/me` 的 HTTP 状态与时间、demo-login/`/acc/me`/refresh 的 `session-requests.log` 行号。每端每角色会话结论只写“**容器内登录建立会话（demo-login）+ /acc/me 返回 acc_xxxx**”；**禁止写“登录链通过”**。demo-login 只是会话建立手段，不据此判 01 通过，01 仍只引用 W156/W140。禁止 token、cookie 值、`Authorization`、演示码、验证码、完整请求体；证据分别写入 `stage2/h5/`、`stage2/mp/`。
- **会话请求日志（新增，与 `mp-requests.log` 分开）**：`stage2/h5/session-requests.log` 与 `stage2/mp/session-requests.log` 每请求一行纯文本，至少含“序号\t时间(ISO)\t方法\torigin+pathname\tHTTP 状态或 FAIL\t类型”，**不记 token、cookie、演示码、body、验证码**。会话建立脚本对每端每角色的 `POST /api/v1/acc/auth/demo-login`、`GET /api/v1/acc/me`、为角色回填执行的前端 refresh（如有）各追加一行；若先做直连 refresh 预实测，也追加一行并标 `direct-pretest`，不得冒充前端 refresh。报告会话表按“端 × 角色”逐行给出：**会话建立时间、账号（accountId）、角色、demo-login 的 `grep -n` 物理行号、`/acc/me` 的 `grep -n` 物理行号、refresh（如有）的 `grep -n` 物理行号**；会话建立时间取该 demo-login 日志行的实测时间（脚本固定取请求发起或完成并在报告中注明，不得估填，不得与日志时间不一致）。行号必须用 `grep -n` 实测，不得用 JSON 字段、数组下标、时间戳或日志内序号冒充；H5 与 MP 的日志、行号不得互用。参考命令：`grep -nE '[[:space:]]+POST[[:space:]]+[^[:space:]]*/api/v1/acc/auth/demo-login([[:space:]]|$)' stage2/<端>/session-requests.log`、`grep -nE '[[:space:]]+GET[[:space:]]+[^[:space:]]*/api/v1/acc/me([[:space:]]|$)' stage2/<端>/session-requests.log`、`grep -nE '[[:space:]]+POST[[:space:]]+[^[:space:]]*/api/v1/acc/auth/miniprogram/refresh([[:space:]]|$)' stage2/<端>/session-requests.log`；每项给出命中行，无命中写“无命中+原因”。
- **账号角色映射（写死；每个角色会话各算一次“容器内登录会话”）**：
  - MP 03–06：`13800001111` → `acc_1001` / `CONSUMER`。依据：W156 `walk/container-20261221/mp-walk.json`（`account=13800001111`，MP 01–07 走查）与 W156 `impl/container-demo-login-smoke.json`（该号 demo-login 为 `acc_1001`/`CONSUMER`）。
  - MP 08：`13800002222` → `acc_1002` / `MERCHANT`。依据：W156 `walk/container-20261221/scripts-archive/mp-08-walk.mjs` 页面登录用 `13800002222`；`apps/miniprogram/src/pages/mine/use-mine.ts:143/162-163` 仅 `MERCHANT` 显示商户 OCR 入口（`acc_1001` 看不到入口）；角色值由 W156 `impl/container-demo-login-smoke.json` 实测。
  - H5 03–06：`13800001111` → `acc_1001` / `CONSUMER`。依据：W156 `walk/container-20261221/h5/attempt6/h5-walk.json`、`attempt9/h5-walk.json` 的 `account=13800001111`；角色由同一 `impl/container-demo-login-smoke.json` 确认。
  - H5 08：`13800002222` → `acc_1002` / `MERCHANT`。依据：W156 `walk/container-20261221/h5/08-walk.mjs`、`h5/08-capture.mjs` 页面登录用 `13800002222`；角色由同一 `impl/container-demo-login-smoke.json` 确认。
  - 因此每端需要两个角色会话：消费者（03–06）与经营者（08）；共 4 个容器内登录会话（H5 2 + MP 2）。不得用 H5 会话代替 MP 会话，不得用消费者会话代替经营者会话，也不得泛化为不区分角色的演示号复用。PM 2026-12-21 已书面确认按 A（两端 × 两个角色会话、共 4 个会话），不采用单账号口径。
- **写四键不会自动回填角色（08 商户入口依赖，必须在报告中处理）**：`apps/miniprogram/src/session/index.ts` 只有 `saveSession` 写四键并调用 `applySessionRole(view.role)`（L199–216）；`readSession` 只读四键、不回填角色（L144–158），所以直接写四键后 `getPrimaryRole()` 仍为 `null`。`apps/miniprogram/src/pages/mine/use-mine.ts:143/162-163/169` 只认 `getPrimaryRole()`，因此仅四键 + `/acc/me` 成功后，08 商户 OCR 入口仍隐藏；W156 H5 `08/h5/attempt1-token-inject-role-missing` 已实测证明。
  - 08 之前必须经**前端请求层**发生一次成功换发，让 `saveSession` 回填 `MERCHANT`。阶段二先实测 MP 的 `POST /acc/auth/miniprogram/refresh`（body `{refreshToken}`；H5 同端复用同一会话模块，登录请求实测为 `POST /acc/auth/miniprogram/login`，refresh 路径同为 `index.ts:258`）：若 200 且带 `accessToken`/`refreshToken`/`role`，说明 refresh 可用。注意服务端 refresh 单次消费并轮换（`services/acc/src/main/java/com/msz/acc/application/SessionFlow.java:159`），**预实测会作废原 refresh_token，必须用响应返回的新令牌对覆盖四键**（并同步刷新过期毫秒）。
  - 直接 HTTP 预实测/直接调 refresh 不经过前端 `saveSession`，不会回填内存角色；必须再由前端请求层成功静默换发一次。不得造假；如要触发真实换发，可采用下列做法：① 等待当前 access 自然过期（`access-expires-at`，最多 15 分钟）后打开/请求受保护页面，由真实 401 触发真实 refresh（推荐，不引入任何占位令牌）；② 仅在总负责人书面同意、且证据中明确标注时，才可用受控 401 触发（不得使用 `demo.access.*`/`acc_demo`/`demo-access-token`，占位值不得用于任何成功请求）。refresh 失败、被 401/2001 拒绝或会话过期，按“08 阻断/受限 + 原因”记录，不得再用页面验证码登录、假 token 或直接注入角色绕过。
  - 若 08 商户入口不可见且无法完成真实换发，即使 03–06 通过，8.3 仍不得判通过；H5 与 MP 均须分别记录四键写入后角色状态、是否完成换发及 `/acc/me` 结果。
- **身份与入口可见性两个证据都要**：`GET /acc/me` 200 只证明当前会话身份为 `acc_1002`/`MERCHANT`；08 商户 OCR 入口还依赖前端 `getPrimaryRole()` 已由前端请求层成功 refresh 回填 `MERCHANT`。二者缺一不可；refresh 失败时即使 `/acc/me` 返回 200，也不得判 08 通过。

### 7.3 验收标准（两端 × 分组）

| 组 | H5 操作与必须观察到 | MP 操作与必须观察到 | 不能写成通过的情况 |
|---|---|---|---|
| 03 一店一档 | 从商户列表进入 `m_2001` 详情（或按 W156 路径）；页面显示店铺编号等详情；`GET /cred/merchants/m_2001` 200、`code=0`；cred 日志无 AES 解密失败 | 按 W156 路径进入一店一档详情；页面显示详情，详情接口 200、`code=0`；cred 日志无 AES 解密失败 | 列表 200 但详情 500/504；仅页面步进 done；用 H5 结果代替 MP |
| 04 下单 | 使用种子商品 `9001`/已有演示数据走确认订单流程；页面解析到订单号并进入后续页；订单写入 `trade.order_YYYYMM`（行数增加）；如流程写托管则 `trade.escrow_YYYYMM` 有对应行；无缺表/超时错误 | 按 W156 `walk/container-20261221/mp/04-resume.mjs` 流程，以本端会话走确认订单；**必须解析到订单号并进入后续页**；订单写入 `trade.order_YYYYMM`，如写托管则 `trade.escrow_YYYYMM` 有对应行；不得复现 W156 的“未解析到订单号” | “未解析到订单号”；只写库但页面失败；用 W156 旧订单冒充新订单 |
| 05 订单/榜单 | 在 05 页面查看榜单与订单（按页面实际入口）；`GET /cred/redblack?...` 200、`code=0`；订单列表能查到 04 新建订单；页面无“服务暂时不可用/数据库错误” | 按 W156 路径查看 05 榜单与我/商户订单；`GET /cred/redblack?...` 200、`code=0`；订单列表能查到 04 新建订单；页面无不可用/数据库错误 | 仅接口 200 但页面空；把 504 记为通过；把 W156 红黑榜通过当作订单也通过 |
| 06 我的 | 进入 06 我的页；`GET /cred/score/mine` 200、`code=0`，页面显示信用分/商户入口；`acc/wallet/summary`、`acc/wallet/flows` 记录实际状态 | 按 W156 路径进入 06 我的页；`GET /cred/score/mine` 200、`code=0`，页面显示信用分/商户入口；`acc/wallet/summary`、`acc/wallet/flows` 记录实际状态 | score/mine 仍 500；把 W156 的 504 忽略；只看到页面步进 done |
| 08 证照 OCR | W156 选项 A 路径：`POST /aicore/ocr/uploads` 200 → 直传 `/aicore/mock-oss/...` 200 → `POST /api/v1/aicore/ocr` 恰一次（200/202）→ `GET /api/v1/aicore/tasks/{id}` 至终态；记录请求序号/日志行号、HTTP 状态与 traceId/taskId（响应有则记）；分片表可写；只验证 M1 mock 链路；**08 前及 08 证据须附本端当前会话 `GET /acc/me` 的 HTTP 200、`accountId=acc_1002`、`role=MERCHANT`、时间、`stage2/h5/session-requests.log` 的 `grep -n` 物理行号** | 按 W156 `walk/container-20261221/scripts-archive/mp-08-walk.mjs` 流程从商户 OCR 页选图，完成 uploads → 直传 → `POST /aicore/ocr` 三步；脚本必须同步生成 `stage2/mp/mp-requests.log`（每请求一行纯文本）。报告必须用 `grep -n` 在该日志中实测物理行号，分别给出 `/aicore/ocr/uploads`、直传路径、`/aicore/ocr`、`/tasks/{id}` 的命中行与状态，并落到：**实际是否发出 `POST /aicore/ocr`、该请求的 `grep -n` 物理行号、HTTP 状态码、可用 traceId/任务号**；同时记录 uploads/direct 状态与次数并保留三步顺序；**08 前及 08 证据须附本端当前会话 `GET /acc/me` 的 HTTP 200、`accountId=acc_1002`、`role=MERCHANT`、时间、`stage2/mp/session-requests.log` 的 `grep -n` 物理行号，并证明前端 `getPrimaryRole()` 已由成功 refresh 回填** | 把 mock OSS + 异步受理写成“OCR 识别通过/真实视觉检测已接入”；无任务记录却写通过；MP 只写页面现象而无 OCR 请求证据；未发 OCR 却写通过；用 JSON 字段、数组下标、时间戳或日志内序号冒充 `grep -n` 物理行号；用 H5 结果代替 MP；缺 `acc_1002`/`MERCHANT` 的 `/acc/me` 200 证据或 refresh 未回填仍写通过；改用其他账号绕过或改 `use-mine.ts` 可见性判断 |

- **08 会话前置硬条件（两端）**：08 提交前用当前 08 会话实际调用 `GET /acc/me`，必须 HTTP 200 且 `accountId=acc_1002`、`role=MERCHANT`；同时前端 `getPrimaryRole()` 已由成功 refresh 回填。`/acc/me` 的 `grep -n` 行号与 refresh（如有）的 `grep -n` 行号都附入 08 证据；任一缺失、`/acc/me` 不是该账号/角色或 refresh 未回填，08 结论无效并按阻断记录。不得改用其他账号绕过、不得改 `use-mine.ts` 可见性判断；`/acc/me` 200 不能替代 refresh 回填证据。
- 08 每端只做一次 OCR 提交（避免重复消耗/产生多条任务），不得为补截图重复发 OCR；上传或登录阶段失败、尚未发 OCR 时，按阻断记录，不反复重试。H5 与 MP 的上传/提交/任务证据各自落盘，不得互替。
- 03/04/05/06/08 每端的页面证据、请求清单、结论放对应端目录；报告分 H5 / MP 两段，分别给出每项通过/阻断/未执行结论。
- 01/02/07 不列入本轮验收表，报告结论只引用 W156（W160 回执）已通过结论及 W140 登录证据；W156 中 03/04/05/06 的历史阻断与 08 结果只作对照，不作为本轮通过依据。
- 网关 504（保留观察）：W168 不单列修复；每次 504 记录时间、URL、trace、对应 gateway 日志字节数。若复现空日志，如实记录为观察项，不阻塞本轮对 A/B/C 三处修复的结论，也不写成“网关已修复”。

### 7.4 08 证据要求（两端）与上传入口（仅窗口期方案）

- **证据硬要求**：MP 08 结果不能只写页面现象。除了 `stage2/mp/` 的 `walk.json` 之外，必须由走查脚本同步生成**每请求一行**的纯文本日志 `stage2/mp/mp-requests.log`，并由报告记录：① 是否实际发出 `POST /aicore/ocr`（方法、URL path、次数；只允许一次提交）；② 该请求在 `stage2/mp/mp-requests.log` 中由 `grep -n` 实测的物理行号；③ HTTP 状态码；④ 响应有 `traceId`/`taskId` 时一并记录（没有则写“响应未提供/未取得”）；⑤ uploads `POST /aicore/ocr/uploads` → 直传 `/aicore/mock-oss/...` → `POST /aicore/ocr` 三步及各自状态/次数。未发 OCR 时写“未发出 + 卡点/原因”。不得用 JSON 字段、数组下标、时间戳或日志内 `seq` 冒充物理行号。⑥ **每端 08 前及 08 证据必须附本端当前会话 `GET /acc/me` 的 HTTP 200、`accountId=acc_1002`、`role=MERCHANT`、时间、对应本端 `session-requests.log` 的 `grep -n` 物理行号**；且前端 `getPrimaryRole()` 已由成功 refresh 回填的证据（refresh 的 `grep -n` 行号）同样必备。`/acc/me` 只证明身份，不能替代 refresh 回填；refresh 失败仅 `/acc/me` 200 不得判 08 通过；不满足即 08 阻断，不得换号或改 `use-mine.ts`。
- **一行一请求日志的生成口径**：W156 现有 `walk/container-20261221/scripts-archive/mp-08-walk.mjs` 的 `installProbe()`（L53–77 包装 `wx.request`/`wx.uploadFile`）只写 `walk.json`/`requests.json`；阶段二把该脚本复制到 `.tmp/w168/` 后修改，在请求开始处分配递增序号，在成功/失败/超时收尾回调中向 `stage2/mp/mp-requests.log` **追加一行**，至少含“序号\t时间(ISO)\t方法\torigin+pathname\tHTTP 状态或 FAIL\t类型”，例如 `<seq>\t2026-12-21T14:30:00.000Z\tPOST\thttp://127.0.0.1:18081/api/v1/aicore/ocr\t200\trequest`。只记 `new URL(url).origin + pathname`，**不记 query/签名、header、body、token、cookie、验证码**；无回调的待收尾请求补记 `NO_CALLBACK`；日志文件不得有 token 或请求体。输出只写 `stage2/mp/` 新目录，不覆盖 W156/W165 旧证据。
- **`grep -n` 实测口径**：报告必须贴出命令与命中行，按以下四类分别核验（命中行号取 `grep -n` 打印的行号，不取日志内序号）：
  - `grep -nE '^[0-9]+[[:space:]]+[^[:space:]]+[[:space:]]+POST[[:space:]]+[^[:space:]]*/aicore/ocr/uploads[[:space:]]' stage2/mp/mp-requests.log`
  - `grep -nE '^[0-9]+[[:space:]]+[^[:space:]]+[[:space:]]+(POST|PUT)[[:space:]]+[^[:space:]]*/aicore/mock-oss/' stage2/mp/mp-requests.log`
  - `grep -nE '^[0-9]+[[:space:]]+[^[:space:]]+[[:space:]]+POST[[:space:]]+[^[:space:]]*/api/v1/aicore/ocr[[:space:]]' stage2/mp/mp-requests.log`
  - `grep -nE '^[0-9]+[[:space:]]+[^[:space:]]+[[:space:]]+GET[[:space:]]+[^[:space:]]*/api/v1/aicore/tasks/' stage2/mp/mp-requests.log`
  - 以上任一类 `grep` 无命中时，报告写“命令 + 无命中 + 原因”，不得用别的字段补造行号；若直传由 `wx.uploadFile` 发出，URL path 取其 `uploadFile` 目标 origin+pathname。
- 若 MP 08 在登录阶段就阻断（如 W156 的 `timeout: mine after login`），按阻断保留 `walk-failure.json`/截图/请求日志，不重跑 01、不反复重试 OCR；MP 端 03–08 按“未执行/阻断 + 原因”记录（若登录会话未建立）。
- **上传入口零调整优先**：复用 W156 override 的 `AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:15173` 与 H5 同源 `/aicore/mock-oss/` 反代；先确认开发者工具侧可访问 18081/15173，记录主机名、域名校验设置与实测结果。W156 未验证 MP 对 15173 的直传可达性，本轮必须实测并留证。
- **仅窗口期调整方案**（只有零调整实测被阻断时才用）：不得改镜像、仓库、A/B/C、W156 override/nginx、旧证据或 `成果/`；把 W156 override 与 h5 nginx 配置复制到 `.tmp/w168/window/`，只调整非密钥的 mock-oss 上传入口（优先仍用 15173 同源；如必须新增宿主端口，先回报总经理确认资源与端口），生成新的窗口期 override/nginx 文件；将其 SHA256 与脱敏差异记录到 `stage2/shared/`，文件不提交、不进镜像，随容器 `down` 销毁。若调整后仍无法完成 uploads→直传→OCR，记阻断，不重复提交 OCR、不现场改动业务代码或生产配置。

### 7.5 报告口径与分工建议（本轮不执行）

- 报告写 `stage2/REPORT.md`，分“H5”“MP”两段，每段逐项列两个角色容器内登录会话、角色回填情况与 03/04/05/06/08，分别给“通过/阻断/未执行”及证据；MP 08 必须附 `stage2/mp/mp-requests.log` 的 `grep -n` 命令与实测命中行。01/02/07 只引用 W156（W160 回执）与 W140，不写成本轮重跑通过。结论必须写：任一条在任一端阻断，8.3 不判通过；A/B/C 修复事实与阻断证据同时保留。
- 报告必须附“会话表（端 × 角色）”：每端每角色一行，列 `端`、`角色`、`mobile`、`accountId`、`role`、`会话建立时间`、`getPrimaryRole()`/入口回填状态，以及 `stage2/h5/session-requests.log` 或 `stage2/mp/session-requests.log` 中 demo-login、`/acc/me`、refresh（如有）的 `grep -n` 实测行号；08 行另附 `/acc/me` 的 HTTP 200、`acc_1002`/`MERCHANT`、时间与行号。H5 与 MP 的日志、行号不得互用。
- 报告开头声明：本轮为阶段二容器复走，不代替 PM 判定、不勾 tasks、不 commit；MP 若未执行或阻断，逐条写原因；所有未执行项按 R7 写“未执行 + 原因”。
- 分工建议：走查由测试侧统一执行（H5 与 MP 同窗口顺序），后端侧不并行起栈、不并行操作开发者工具；若测试侧需要后端支持，采用交接单：后端完成构建/起栈/种子/月表验证后交给测试侧，测试侧完成两端走查后交回，后端按 §8 收尾；执行期间只保留一个重作业所有者，避免双人同时操作。若由测试侧统一执行构建/起栈，须按其资源闸门与 §8 执行，并在回执中注明执行人。**现在不执行。**

## 8. 收尾（提前写入计划，触发即执行）

### 8.1 停止条件（任一满足立即停）

1. 容器 OOM（`docker events`/`docker inspect` 显示 OOMKilled、exit 137 等）。
2. 任一关键探活连续失败 2 次（gateway、trade、cred、aicore、acc、prod、profile、assist、delivery）。
3. 容器 CPU 持续 >90% 达 5 分钟（`docker stats --no-stream` 采样，记录时间与容器）。
4. `trade-month-init` 非 0 退出、gateway 超过等待窗口未健康、或宿主 `freemem` 持续下降至危险水平。
5. 发现密钥/令牌进入日志或证据，或任何步骤可能写入宿主库/宿主服务。

触发停止时：保存最小必要现场（状态、退出码、相关日志片段、时间；不含密钥），按 §8.2 收尾，向总经理回报失败事实与原因；不重复重试同一重作业。

### 8.2 固定收尾顺序

```bash
"${COMPOSE[@]}" down
```

- 使用 `down`，**不加 `-v`**，保留 `mysql-data` 卷供 B 项保留卷路径延续；确认 `docker ps -a` 无 `minsheng-handover-*`、15173/18081 无监听。
- 收尾必须在连续窗口作业完成后 10 分钟内完成（两端走查完成或触发 §8.1 停止）；记录 `freemem`（down 后回落值）与 `docker ps -q | wc -l`。R4 期望内存回落 ≥6 GiB；若未达到，如实记录，不伪造。
- 恢复宿主启动包：

```bash
node "成果/06-启动包/start-demo.mjs"
```

  核对 9 个宿主服务与 H5 健康（以脚本状态为准），记录恢复后的端口/PID/内存；若恢复失败，记录失败事实并升级，不宣称已恢复。
- 窗口期 env 文件不进仓库；如后续不再复走，按管理员要求清理；`.tmp/w168/` 临时浏览器/脚本文件按需清理，但不要触碰 W156 旧证据目录与 `.tmp/w156`。
- 若 MP 08 使用了 §7.4 的仅窗口期 override/nginx，确认其临时文件未写入仓库/镜像、已按计划随 `down` 销毁，并在 `stage2/shared/` 记录文件 SHA256 与脱敏差异；不得回写 W156 文件。
- 证据自检：只扫描本单新目录，确认没有 env 值、Bearer/JWT、演示码、真实密钥、口令；不要对 `.tmp` 做全仓扫描。`docs/qa/w168-8.3b-container-gap-fix-20261221/` 之外仅保留 A/B/C 三处源码修复，不做无关改动。

## 9. 阶段二回执应附证据

1. §1 作业前快照、§3 stop-demo 输出与端口快照、§4 起栈/健康/时序/日志、§5 种子与校验输出（脱敏）、§6 五张月表与隔离证据、§7 H5 与 MP 两端 ×（03/04/05/06/08）请求/页面/会话结论（分端目录，含每端两个角色会话与角色回填记录）、MP 08 `stage2/mp/mp-requests.log` 的 `grep -n` 命令与命中行、01/02/07 的 W156（W160 回执）与 W140 引用依据、§8 收尾与资源快照。
2. 未执行项（新卷实测、宿主 UUID 比对、节点/脚本类验证、某端未执行项等）逐条写“未执行/未通过/阻断 + 原因”；MP 端若阻断不得默认写成“未执行”，须写清阻断点与证据。01/02/07 写“按 R6 未重复走查，沿用 W156/W160 与 W140”。
3. 报告分 H5 / MP 两段，分别给出通过/阻断/未执行结论；任一条在任一端仍阻断，8.3 不判通过，但保留 A/B/C 三处修复事实与阻断证据。
4. 不自行判定 8.3 通过，不代产品经理勾选 tasks，不 commit；由总经理按证据决定是否通过 8.3b 及是否提交。
