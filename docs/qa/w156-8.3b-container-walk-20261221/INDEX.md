# W156 / W160 证据索引

- 工单：#W156（8.3b 容器内八主线 + 容器内演示登录），测试侧抬头 W160。
- 执行：软件公司-测试工程师；汇总：软件公司-总经理。
- 日期：2026-12-21（本地）。
- 判定边界：本目录**不判定 8.3、不勾选 tasks.md、不 commit**；8.3 判定权在软件公司-产品经理。

## 先读

1. [REPORT.md](REPORT.md)：总经理汇总（结论、请求计数、镜像、A 案、迁移、缺陷、收尾、观察项）。
2. [walk/container-20261221/README.md](walk/container-20261221/README.md)：测试侧逐组报告（C 子树）。
3. [walk/container-20261221/SELF-CHECK.md](walk/container-20261221/SELF-CHECK.md)：测试侧 10 项未覆盖/偏差/观察项。
4. [walk/container-20261221/SECRET-SCAN.txt](walk/container-20261221/SECRET-SCAN.txt) 与 [walk/container-20261221/SHA256SUMS.verify.json](walk/container-20261221/SHA256SUMS.verify.json)：C 子树扫描与哈希自校验。
5. 根 [SECRET-SCAN.txt](SECRET-SCAN.txt)、[SHA256SUMS.txt](SHA256SUMS.txt)、[SHA256SUMS.verify.json](SHA256SUMS.verify.json)：R 全树扫描与哈希自校验。

## 目录结构

| 路径 | 内容 | 文件数（最终） |
|---|---|---:|
| `REPORT.md`、`INDEX.md` | 总经理汇总与导航 | 2 |
| `walk/container-20261221/` | 测试侧容器内两端走查证据、请求 JSON、截图、故障日志、C 报告/清单（C） | 491 |
| `impl/` | 起栈、镜像、compose、A 案 nginx/override、迁移、收尾、前后环境旁证 | 100 |
| `incident-20261221/` | W156 开工前 10:15–10:21（+08）宿主/Docker 异常与恢复留证；**不是收尾事故** | 6 |
| `walk/` 根及非 C 子目录 | W158 准备脚本、暂停说明、两端 01–08 的原始分组入口等 | 13 |
| 根生成物（3 个） | `SECRET-SCAN.txt`、`SHA256SUMS.txt`、`SHA256SUMS.verify.json` | 3 |

- 根文件总数：615；根哈希覆盖 612 个文件（不含上述 3 个根生成物）。
- PNG：158 张，均标注“未经人工目视核对”。

## 按主题找证据

### 测试侧逐组（C）

- 总报告与分组表：`walk/container-20261221/README.md`。
- H5 主轮：`walk/container-20261221/h5/attempt9/h5-walk.json`（27 请求；`requestsTotal` 535 行），失败轮 `h5/attempt8/`，续轮 `h5/resume-r2/`、`h5/resume-r3/`。
- MP 主轮：`walk/container-20261221/mp-walk.json`（01–07 `lines`，04 `status:error`）；04 续轮与截图见 `mp/`、`shots/`。
- H5 08：`walk/container-20261221/08/h5/requests.json`（上传轮 13）、`08/h5/submit-round/requests.json`（提交轮 4）、`08/h5/ocr-task-9846.json`（终态）、`08/h5/a-real-login/login-result.json`、`08/aicore-container.log`。
- MP 08 阻断：`walk/container-20261221/08/mp/attempt1-fail/walk-failure.json`、`attempt2-fail/walk-failure.json`、`01-capture-failure.json`。
- 08 主机侧对比：`walk/container-20261221/08/` 与 `impl/host-aicore-request-baseline.txt`。

### 镜像、A 案与迁移（impl）

- 镜像旧记录/重建：`impl/aicore-image-before.txt`、`impl/docker-images-before.txt`、`impl/build-aicore.exit.txt`、`impl/build-aicore.log`、`impl/image-verify.txt`、`impl/container-db-and-image-check.txt`。
- A 案：`impl/optionA-before.txt`、`impl/optionA-before-sha-corrected.txt`、`impl/optionA-aicore-before/after` 系列、`impl/optionA-aicore-recreate.txt`、`impl/optionA-nginx.diff`、`impl/h5-window-nginx.conf`、`impl/docker-compose.w156-override.yml`、`impl/optionA-real-upload-probe.*`、`impl/optionA-nginx-proxy-probe.txt`。
- compose 脱敏：`impl/compose-config.final-redacted.yml`、`impl/compose-config-final-redaction.json`、`impl/compose-config.final.exit.txt`。
- 迁移：`impl/migration-20261221/`（命令、表清单、DDL、版本、行数）。
- 收尾：`impl/down-end.txt`、`impl/post-down-check.txt`、`impl/final-close-check.txt`、`impl/images-after-down.txt`、`impl/containers-before-down.txt`、`impl/env-variable-names.txt`、`impl/post-down-env-cleanup.txt`。
- 容器种子：`impl/container-seed-verify.txt`、`impl/container-seed-apply.txt`。

### 开工前 incident

- `incident-20261221/observed-at.txt`（`2026-12-21T10:15:18+08:00`）、`docker-ps-a-before-restore.txt`、`docker-inspect-state-before-restore.txt`、`host-listeners-before-restore.txt`、`host-python-procs-before-restore.txt`、`host-restart-output.txt`（10:21）。
- 该组记录在 W156 stack 起栈之前；不是收尾事故。详见 `REPORT.md` §9.2。

## 如何复算

- C 子树：

```bash
cd docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221
node -e "const c=require('crypto'),f=require('fs');const v=JSON.parse(f.readFileSync('SHA256SUMS.verify.json','utf8'));let bad=0,miss=0;for(const l of f.readFileSync('SHA256SUMS.txt','utf8').trim().split(/\r?\n/)){const m=l.match(/^([0-9a-f]{64})  (.*)$/);if(!m)continue;if(!f.existsSync(m[2])){miss++;continue;}if(c.createHash('sha256').update(f.readFileSync(m[2])).digest('hex')!==m[1])bad++;}console.log({entries:v.entries,mismatches:bad,missing:miss,unlisted:v.unlisted,totalFiles:v.totalFiles});"
```

- R 根：

```bash
cd docs/qa/w156-8.3b-container-walk-20261221
node -e "const c=require('crypto'),f=require('fs');const v=JSON.parse(f.readFileSync('SHA256SUMS.verify.json','utf8'));let bad=0,miss=0;for(const l of f.readFileSync('SHA256SUMS.txt','utf8').trim().split(/\r?\n/)){const m=l.match(/^([0-9a-f]{64})  (.*)$/);if(!m)continue;if(!f.existsSync(m[2])){miss++;continue;}if(c.createHash('sha256').update(f.readFileSync(m[2])).digest('hex')!==m[1])bad++;}console.log({entries:v.entries,mismatches:bad,missing:miss,unlisted:v.unlisted,totalFiles:v.totalFiles});"
```

## 关键边界（不得省略）

- 08 结论只写“mock 链路闭环可走通（mock 通道 + 本地替身对象存储 + 带声明测试图，M1 口径）”。
- 真实 OSS 未接入（F4/G-1 仍开）；真实视觉检测未接入；识别值为 mock 哈希模拟值；仅容器内 mock 口径、非真机。
- 容器内三张月度分片表由窗口期手工执行既有迁移创建；交付镜像 `Dockerfile:36` 与 `scripts/handover/start-demo.mjs:490` 未带 `-x shard_month`，缺陷编号 `T-8.3-分片建表`，未关闭。
- MP 08 阻断；H5 01–07 无整轮通过；页面步进 done 不等于业务通过。
