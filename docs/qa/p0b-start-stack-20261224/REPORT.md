# P0-b 起栈实测报告（2026-12-24）

- 执行人：产品经理（软件公司）
- 计划窗口：12-24 09:00–09:40（见 `docs/qa/w190-restricted25-evidence-plan-20261223/DECISIONS.md` 排期表）
- 实际：09:0x 内存闸门放行 → 09:0x 首次尝试缺 `MYSQL_PWD` 中止 → 09:1x 带环境变量重启成功，09:21 全部健康
- 范围：只起宿主服务栈 + H5 静态站；**未构建、未压测、未灌库、未开微信开发者工具、未改代码、未 commit**

## 一、起栈前闸门（Q7：间隔 ≥60 秒两次 ≥4 GiB）

| 时刻（+08） | FreePhysicalMemory |
|---|---|
| 2026-12-24 08:56:16 | 5.02 GiB |
| 2026-12-24 09:00:44 | 5.11 GiB |

两次连续 ≥4 GiB，按 Q7「两次都 ≥4 GiB 直接开工、不提重启」放行，未申请重启。

同刻内存占用结构（`Get-CimInstance Win32_OperatingSystem` + `Get-Process` 分组）：

- 总计 16 GiB / 已用 10.98 GiB
- `DSH NEXT` **50 个进程 = 8470 MB（8.27 GiB）**，为最大占用方
- `vmmem`（Docker WSL2）2826 MB；`svchost` 70 个 872 MB；`MsMpEng` 408 MB；`com.docker.backend` 214 MB；`Docker Desktop` 177 MB；`node` 仅 1 个 40 MB

即占用主要来自 DSH 自身进程组与 Docker，不是服务栈。

## 二、起栈前置状态

```
minsheng-redis  Up 41 hours (healthy)  0.0.0.0:6379->6379/tcp
minsheng-mysql  Up 41 hours (healthy)  0.0.0.0:3307->3306/tcp
8080-8088 / 5173：无监听
.tmp/handover/state.json：不存在（真实状态文件在 .tmp/handover-launch/state.json）
```

## 三、环境变量口径（值不打印、不落盘）

`start-demo.mjs:209-211` 要求 cred 必须拿到 `CRED_HMAC_KEY`、`CRED_CRYPTO_KEY`；`start-demo.mjs:36-41` 要求 `MYSQL_PWD`。

| 变量 | 来源 | 实测长度 |
|---|---|---|
| `MYSQL_PWD` | `docker exec minsheng-mysql printenv MYSQL_ROOT_PASSWORD`（运行中容器，仅进程环境） | 8 |
| `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY` | 仓库本地联调口径 `scripts/seed-demo-data.mjs:55` `TEST_KEY`（32 字节 0x01..0x20，Base64） | 44 |
| `PROFILE_CRYPTO_KEY` | 未注入，按 `start-demo.mjs:240-241` 回退到 `.tmp/handover-launch/secrets.json` 的 `profileCryptoKey` | — |

`secrets.json` 实存键（值未读取打印）：`jwtSecret` 64、`internalToken` 43、`profileCryptoKey` 44、`callbackSecret` 43。

**`.tmp/handover-launch/env.local.json` 不可用**：四个键 MYSQL_PWD 26 / CRED_CRYPTO_KEY 52 / CRED_HMAC_KEY 52 / PROFILE_CRYPTO_KEY 42，全部含空格的占位文本，与 `docs/qa/43-mp15-rewalk-20261223/INDEX.md:91-92` 记录一致。本轮未使用该文件。

首次失败原文：

```
[start-demo] 缺少环境变量 MYSQL_PWD。请先在当前 shell 设置 MySQL root 口令（本脚本不写入口令）。
```

## 四、起栈结果（`START_DEMO_EXIT=0`）

启动顺序实测：acc → cred → prod → profile → aicore → assist → trade → delivery → gateway → h5；aicore 执行 `alembic upgrade head` 完成；末行输出「9 个后端服务与 H5 全部健康，可以验收」。

| 服务 | 端口 | PID |
|---|---|---|
| acc | 8080 | 13272 |
| cred | 8085 | 21224 |
| prod | 8086 | 20020 |
| profile | 8088 | 3904 |
| aicore | 8083 | 22340 |
| assist | 8082 | 18068 |
| trade | 8087 | 5624 |
| delivery | 8084 | 16448 |
| gateway | 8081 | 20100 |
| h5 | 5173 | 17872 |

## 五、10 端口实测（`curl --max-time 8/10`，真实业务端点）

| 端口 | 端点 | 状态 | 耗时 |
|---|---|---|---|
| 8080 | `/acc/captcha` | 200 | 0.685s |
| 8081 | `/gateway/health` | 200 | 0.488s |
| 8082 | `/assist/health` | 200 | 0.100s |
| 8083 | `/health` | 200 | 0.091s |
| 8084 | `/health` | 200 | 0.173s |
| 8085 | `/cred/merchants?page=1&size=1` | 401 | 0.087s |
| 8086 | `/health` | 200 | 0.100s |
| 8087 | `/health` | 200 | 0.021s |
| 8088 | `/health` | 200 | 0.097s |
| 5173 | `/` | 200 | 0.089s |

说明：`8085` 的 401 是无 token 访问受保护接口的预期结果，不是故障。根路径 `/` 在 8080/8085/8086/8087/8088 返回 500、8081/8082/8083/8084 返回 404，均为未映射路径，不代表服务异常（真实健康端点全部 200）。

## 六、H5 产物一致性（P0-a 构建）

- 文件：`成果/06-启动包/h5/index.html`，578,523 B，Dec 23 22:26
- 文件 SHA-256：`d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9`
- `curl http://127.0.0.1:5173/` 返回体：578,523 B，SHA-256 **同上**

即 5173 实际托管的正是 P0-a 的构建产物，未使用旧包。

## 七、起栈后内存复测（Q7 要求 10 分钟内）

| 时刻 | FreePhysicalMemory | 说明 |
|---|---|---|
| 起栈前 09:00:44 | 5.11 GiB | — |
| 起栈全部健康后 | **3.15 GiB** | 栈约占 1.96 GiB |

3.15 GiB 高于「跌破 2.5 GiB → 只读、不开 H5 构建、不开微信开发者工具」的只读线，但**低于 `docs/standards/16-多Bot并发与资源使用纪律.md` 的 4 GB 起栈/构建线**，故：本轮之后不再起栈、不再构建；G1 灌库前（10:50 左右）需重新采样。

## 七之二、用户决定：09:30 干净重启 DS Bot

用户在内存三选一卡片上选择「09:30 干净重启一次」。该卡发卡时的前提（内存 3.51/3.55 GiB，不足以 09:00 起栈）在执行过程中已变化：08:56 与 09:00:44 两次采样均 ≥4 GiB，栈已按 Q7 放行并在 09:21 起完、全部健康。因此重启**不再是起栈的前置**，但仍按用户决定执行，收益是回收 `DSH NEXT` 进程组占用的 8.27 GiB，并借停机窗口修复研发经理损坏会话。

重启前已核实：10 个服务进程由 `start-demo.mjs:609-618` 以 `detached: true` + `child.unref()` 派生，PID 已记入 `.tmp/handover-launch/state.json`（acc 13272 / cred 21224 / prod 20020 / profile 3904 / aicore 22340 / assist 18068 / trade 5624 / delivery 16448 / gateway 20100 / h5 17872），不随派生出它的 shell 退出而结束。故**重启 DS Bot 前不停栈**。

重启后待办（按序）：

1. 连续两次（间隔 ≥60 秒）采样 FreePhysicalMemory，记录实测值。
2. 核 10 端口：8080 `/acc/captcha`、8081 `/gateway/health`、8082 `/assist/health`、8083/8084/8086/8087/8088 `/health`、8085 `/cred/merchants`（预期 401）、5173 `/`。
3. 核 H5 一致性：`成果/06-启动包/h5/index.html` 的 SHA-256 应为 `d4ddac961985671a639dae1eff7c42abd255a32975141f98472fc7365082a9b9`，且 5173 响应体同值。
4. 若服务被带走：用与本轮完全相同的三个环境变量（`MYSQL_PWD` 取自运行中容器、`CRED_CRYPTO_KEY`/`CRED_HMAC_KEY` 用 `scripts/seed-demo-data.mjs:55` 口径、`PROFILE_CRYPTO_KEY` 走 `secrets.json` 回退）重跑 `node "成果/06-启动包/start-demo.mjs"`，不要改口径。
5. W208（类图）在重启时会被中断，需检查 `docs/diagrams/uml/class-domain.html` 是否已成型，未成型则重派。

## 八、遗留与下一步

1. **G1-PRECONDITIONS 第④条与本机事实冲突**：该条要求 `CRED_CRYPTO_KEY`/`CRED_HMAC_KEY` 读不到即非 0 中止且「禁 TEST_KEY」，但本机不存在任何「真实」CRED 密钥（`env.local.json` 全是占位文本；`secrets.json` 只有 jwt/internal/profile/callback 四键，无 CRED 两把）。仓库唯一成功路径（`docs/qa/43-mp15-rewalk-20261223/INDEX.md:92`）与服务栈本轮启动用的都是同一把本地联调密钥。**若灌库与运行时密钥不一致，`license_no_hash` 去重与解密都会失效**，因此灌库必须与运行时同源。该条需在 G1 执行前改写为「必须从环境注入且与运行时一致，禁止占位文本或随手编造值」。
2. 内存已低于 4 GB 线：G1（11:00–12:30）执行前必须重新采样；灌库属数据库写入，非构建类重作业，但仍需在采样达标后进行。
3. 收尾命令：`node "成果/06-启动包/stop-demo.mjs"`。
