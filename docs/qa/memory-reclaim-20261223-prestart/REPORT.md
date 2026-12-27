# W191 停服腾内存实测报告

- 执行：软件公司-总经理
- 日期：2026-12-23 21:15–21:48（+08:00）
- 授权：用户 2026-12-23 20:5x 在问题卡选择「先不重启，先试停服务腾内存」；产品经理 W191 工单。
- 范围：只停 `成果/06-启动包` 管理的 9 个宿主服务并采样；**未重启、未构建、未起栈、未开微信开发者工具、未压测、未灌库、未改代码/配置/台账、未 commit**。密钥未打印、未写入任何证据文件。

## 一句话结论

**停服后连续两次采样 6.1183 / 6.1578 GiB，已到 4 GiB 构建线以上**（21:40:22 / 21:41:29，间隔 67 秒）。**这个数字不等于停服回收**：同一窗口内产品经理并行清理了浏览器抓取 worker 残留（21:2x，实测 0.2865 → 5.1612 GiB，约 +4.87 GiB）；停服动作直接涉及的 9 个服务工作集合计约 1.63 GiB（java 7 个 1,509 MB + python 4 个 128 MB）；其余为其他会话结束/系统波动，未单独测。DSH NEXT 从 230 个进程 13,746 MB 降到 58 个进程 6,648 MB（−172 个进程），与 PM 清理的 86 对（86 个本体 + 86 个包装层）数量吻合，**主体是 PM 清理，不是会话自然结束**。按本轮判据（≥4 GiB 两次）判定为**够**；明天是否申请重启按 W192 条件触发，见文末。

## 分阶段内存表

| 阶段 | 时间（+08） | 采样 | freemem（GiB） | 说明 |
|---|---|---|---|---|
| 开工基线 | 21:18:04 | 1 次 | **0.2806** | `01-baseline-mem.txt`；total 15.9995 GiB；uptime since 12-22 15:49:58 |
| **PM 并行清理（不计入停服）** | 21:2x | 前后各 1 次 | **0.2865 → 5.1612** | 产品经理实测 +4.87 GiB，清理 86 个超龄 `cdp-cast-worker.mjs` 本体；证据在 `.tmp/probe/`，详见下节 |
| 停 9 个宿主服务后 | 21:40:22 | 第 1 次 | **6.1183** | `07-after-stop-mem.txt`，间隔 67 秒 |
| 停服后确认 | 21:41:29 | 第 2 次 | **6.1578** | 同上；8080–8088、5173 均无监听 |
| 写报告前复核 | 21:48:06 | 1 次 | **6.0130** | `10-after-aggregate.txt` |
| 停容器后 | — | 未执行 | — | 停服后已 ≥4 GiB，按 W191 顺序**未执行** `docker stop` |
| 退 Docker Desktop 后 | — | 未执行 | — | 同上，**未退出 Docker Desktop**；vmmem 仍在 2,822 MB |

> 只停工单要求的 9 个宿主服务；没有停 `minsheng-mysql`、`minsheng-redis`，没有 `docker rm`、`docker compose down`、删卷、drop 库。

## 停掉的服务、PID 与端口

执行命令：`node "成果/06-启动包/stop-demo.mjs"`（21:37:33–21:37:53，exit 0，全部 9 个端口确认释放，日志 `06-stop-demo.log`）。

| 服务 | 端口 | state.json 记录 PID（父/启动器） | 实际监听 PID（子进程） | 进程名 | 结果 |
|---|---|---|---|---|---|
| acc | 8080 | 6424 | 6424 | java | 已停，端口释放 |
| gateway | 8081 | 2004 | 2004 | java | 已停，端口释放 |
| assist | 8082 | 14296 | 4180 | python | 已停，端口释放 |
| aicore | 8083 | 8368 | 11864 | python | 已停，端口释放 |
| delivery | 8084 | 17480 | 17480 | java | 已停，端口释放 |
| cred | 8085 | 10280 | 10280 | java | 已停，端口释放 |
| prod | 8086 | 8876 | 8876 | java | 已停，端口释放 |
| trade | 8087 | 15656 | 15656 | java | 已停，端口释放 |
| profile | 8088 | 17500 | 17500 | java | 已停，端口释放 |

- 7 个 Java 服务：state.json 记录 PID 与实际监听 PID **完全一致**。
- assist / aicore：state.json 记录的 14296 / 8368 是 `.venv\Scripts\python.exe` 启动器，实际监听的是它们各自 1 秒后拉起的系统 Python 子进程 4180 / 11864（`04-python-tree.txt` 已确认父进程关系）。`stop-demo` 使用 `taskkill /PID <记录PID> /T /F`，按进程树回收，两个端口均已释放；因此**不属于「与记录不符的强停」**，是记录 PID 为父进程的正常情况。PM 20:41 看到的 4180 / 11864 即这两个子进程。
- 5173：停前、停后均无监听（H5 本来未起）。
- 停后复核：java=0、python=0；`state.json` 已由 stop-demo 正常删除（`09-after-processes.txt`）。

## `docker ps -a` 前后状态

**停前**（`05-docker-ps-before.txt`，21:35:51）：

```
msz-mariadb|mariadb:10.11|Exited (128) 6 days ago
msz-redis|redis:7-alpine|Exited (0) 6 days ago
minsheng-redis|redis:7-alpine|Up 29 hours (healthy)|0.0.0.0:6379->6379/tcp
minsheng-mysql|mysql:8.0.35|Up 29 hours (healthy)|0.0.0.0:3307->3306/tcp
```

**停后**（`08-docker-ps-after.txt`，21:44:34）：

```
msz-mariadb|mariadb:10.11|Exited (128) 6 days ago
msz-redis|redis:7-alpine|Exited (0) 6 days ago
minsheng-redis|redis:7-alpine|Up 29 hours (healthy)|0.0.0.0:6379->6379/tcp
minsheng-mysql|mysql:8.0.35|Up 29 hours (healthy)|0.0.0.0:3307->3306/tcp
```

前后一致：`minsheng-mysql` 与 `minsheng-redis` **未被停止**，仍为 Up/healthy；未创建或删除任何容器、卷。

## 回收来源核对（重要）

| 项 | 停前（21:21:29） | 停后（21:48:06） | 变化 |
|---|---|---|---|
| java | 7 个，1,509 MB | 0 | −1,509 MB |
| python | 4 个，128 MB | 0 | −128 MB |
| DSH NEXT | 230 个，13,746 MB | 58 个，6,648 MB | **−172 个进程、−7,098 MB；与 PM 清理的 86 对抓取 worker 数量吻合，不计入停服回收** |
| vmmem | 1 个，2,819 MB | 1 个，2,822 MB | 基本不变 |
| freemem | 0.2806 GiB | 6.0130 GiB | +5.73 GiB |

### PM 并行清理（单列，不计入停服回收）

- 产品经理 21:2x 实测：DSH 有 207–220 个 `DSH NEXT.exe` 子进程，其中约 198 个是成对的 `runner.js` + `cdp-cast-worker.mjs`（浏览器截图/录屏抓取 worker），创建时间集中在今天 16:00–21:00 的 MP 走查时段，合计约 11.5 GiB，属未被回收的残留。
- 产品经理用 `Stop-Process -Force` 只结束了其中存在超过 60 分钟的 86 个 `cdp-cast-worker.mjs` 本体（不含 `runner.js` 包装层、`host.js` / Electron 主进程 / renderer / gpu / connector），包装层随父进程一起退出；杀前 `freemem` 0.2865 GiB，15 秒后 **5.1612 GiB**，实测回收约 **4.87 GiB**；清理后 cast 相关剩 38 个（包装层为主）。
- 证据（产品经理留存）：`.tmp/probe/kill-cast-workers.ps1`、`.tmp/probe/kill-cast-workers.log`、`.tmp/probe/kill-targets.json`、`.tmp/probe/remain.txt`。
- 时间关系：本报告停服前基线 21:18:04（0.2806 GiB）在 PM 清理之前；停服后两次采样 21:40:22 / 21:41:29（6.1183 / 6.1578 GiB）在 PM 清理之后，因此其中包含 PM 的 +4.87 GiB。**6.1 GiB 不能全部记在停服头上。**

### 三个数分列

1. **停服直接涉及约 1.63 GiB（工作集口径）**：9 个服务停前 java 7 个 1,509 MB + python 4 个 128 MB，与产品经理 20:41 预估 1.6 GiB 一致；这是停服动作涉及的内存量上限。以 PM 清理后 5.1612 GiB 与停服后 6.1183 GiB 的窗口实差看是 +0.9571 GiB，该窗口内另有其他进程波动，故停服实际贡献记为「约 0.96–1.63 GiB」。
2. **PM 并行清理约 4.87 GiB**：有清理前后实测（0.2865 → 5.1612 GiB），单列，不计入停服。
3. **其余**：为其他会话结束/系统波动，未单独测；因前两项按上限相加 6.5 GiB 已大于实测总增量 5.84 GiB，故不再用「其余来自会话自然结束」作解释。DSH 进程数 230→58 的变化主体是 PM 清理的 86 对 worker。

## P0 恢复步骤与命令

> 本轮容器未停，Docker Desktop 未退。若 P0 前没有重启，第 1、2 步可跳过（容器已在运行）。若 12-24 按 W192 触发条件执行了重启，则按下面完整执行。

1. **起 Docker 依赖**（仅当容器未运行时；不重建、不删卷）：

   ```
   docker start minsheng-mysql minsheng-redis
   docker ps --format "{{.Names}} {{.Status}} {{.Ports}}"
   ```

   Docker Desktop 若未运行，先启动 Docker Desktop，等引擎就绪再执行上面两条。
2. **设置环境变量**（只走进程环境，不打印、不写文件）：`MYSQL_PWD`、`CRED_HMAC_KEY`、`CRED_CRYPTO_KEY`。
3. **起宿主栈**（仓库根目录）：

   ```
   node "成果/06-启动包/start-demo.mjs"
   ```

   起 9 个服务（8080–8088）；H5 5173 仅当 `h5/index.html` 存在才起。若 H5 服务路径解析失败，按 W184 记录用 `node "成果/06-启动包/serve-h5.mjs"` 补位，并在回执写明。
4. **验收**：10 个端口健康（acc `/acc/captcha`、gateway `/gateway/health`、cred `/cred/merchants?page=1&size=1`、prod/profile/aicore/trade/delivery `/health`、assist `/assist/health`、h5 `/`）；起栈后 10 分钟内再采一次内存并报产品经理；按 W192，12-24 08:45 连采两次（间隔 ≥60 秒）均 ≥4 GiB 直接开工，<4 GiB 或持续下滑则报 PM 走 09:30 重启窗口；起栈后跌破 2.5 GiB 只读线时不开 H5 构建、不开微信开发者工具，立刻报 PM。

## 给产品经理的结论与提醒

1. 本轮判据：**停服后两次采样 6.1183 / 6.1578 GiB，够 4 GiB 构建线**；无需停容器、无需退 Docker Desktop。
2. 这个 6.1 GiB **不是稳定余量**：按三个数分列（停服工作集约 1.63 GiB、PM 清理实测 4.87 GiB、其余未单独测），其中停服部分明天不会自动回来，DSH 之前能涨到 230 个进程。W184 历史数据是重启后基线 10.7–11.0 GiB、起栈后剩 5.8 GiB，说明 9 服务+栈本身要吃掉约 4.9 GiB；按今天 6.0 GiB 起栈，预计起栈后约 1–2 GiB，**不足以再开工具或做重构建**。
3. **重启按 W192 条件触发，不预先申请**：12-24 08:45 连采两次 `freemem`（间隔 ≥60 秒），两次都 ≥4 GiB 就直接开工、不提重启；若 <4 GiB 或清理后仍持续下滑，立刻报 PM，由 PM 在 08:50 前向用户要 09:30 重启窗口，P0 顺延不超过 1 小时。GM 不自行向用户问重启，也不停在等人批准上不动。**这是硬触发，不是「已申请待批」，也不是无条件「不需要重启」。**
4. 停服只回收 start-demo 记录的 9 个 PID 树，无其他 Bot 作业被中断的证据；DSH 进程减少（230→58）主体为 PM 清理的 86 对抓取 worker，不是停服，也不是会话自然结束。
5. 栈现在停着，P0 用本报告那 4 步、`start-demo` 一次起回 9 个服务，不零散手起单个服务；起栈后 10 分钟内把内存实测发 PM。
6. 12-25 09:00–15:00 MP 走查收尾按 `docs/standards/16-*` R8：关 tab、跑一次 `scripts/cleanup-dsh-browser-workers.mjs` 演练，超龄 ≥20 个或 ≥2 GiB 才 `--apply`，回执写清理前后数量与 freemem。
7. 本轮未做任何禁止事项：未 `docker compose down -v`、未删卷、未 drop、未 `docker rm`、未重启、未构建、未起栈、未开工具、未压测、未灌库、未动 W185 台账与 inventory；密钥未落到证据。

## 证据文件清单

- `01-baseline-mem.txt`：开工基线内存
- `02-baseline-ports-processes.txt`：9 端口 PID/进程名 + 进程聚合
- `03-pid-verify.txt`：11 个 PID 的命令行与创建时间
- `04-python-tree.txt`：assist/aicore 父子进程关系
- `05-docker-ps-before.txt`：停前容器状态
- `06-stop-demo.log`：stop-demo 输出（exit 0）
- `07-after-stop-mem.txt`：停后两次采样（间隔 67 秒）+ 端口/进程复核
- `08-docker-ps-after.txt`：停后容器状态
- `09-after-processes.txt`：java/python 计数、state.json 状态
- `10-after-aggregate.txt`：写报告前复核内存与进程聚合
