# minsheng · 民生甄选（面试展示版）

九服务 monorepo：消费端（小程序）+ 经营/监管端（PC）+ 统一网关。

## 五条命令

前提：Node 24 / pnpm 9.14、JDK 17 / Maven 3.8.1、Python 3.12（各服务内 `.venv`，由 uv 提供）、Docker Desktop；且需**完全权限**——受限沙箱下 `vitest` 的 esbuild 子进程与 `mvn` 会 `spawn EPERM`，那是权限假象，不是代码缺陷（`BASELINE.md` 第 16 行）。

```bash
docker compose -f infra/docker-compose.yml up -d   # 依赖：MySQL 3307 + Redis 6379
pnpm install                                       # 前端依赖（lockfile 失配时去掉 --frozen-lockfile）
pnpm lint && pnpm typecheck && pnpm test           # 前端：lint / 类型 / 单测
mvn -q verify                                      # Java：8 模块，内嵌 MariaDB，无需先装库
# Python 两侧，各自目录内执行（Windows 用 .venv/Scripts/python，Linux/macOS 用 .venv/bin/python）
(cd services/assist && ./.venv/Scripts/python -m pytest -q)
(cd services/aicore && ./.venv/Scripts/python -m pytest -q --ignore=tests/unit/test_task_runner.py)
```

## 目录

| 目录 | 职责 |
|---|---|
| `apps/pc` | 经营端 + 监管端后台（React 18 + Vite 5 + TS） |
| `apps/miniprogram` | 消费端（uni-app / Vue 3） |
| `services/` | 9 个可部署进程：gateway / acc / cred / prod / trade / delivery / profile / aicore / assist（`_common` 为库） |
| `packages/` | 前端共享：shared / api-client / ui |
| `docs/` | 架构 / 接口 / 设计 / 规范 / ADR / 契约 / 需求（入口见 `docs/README.md`） |
| `infra/` | 本地依赖编排：`docker-compose.yml`（MySQL 3307 + Redis 6379）；Dockerfile 与 DDL 仍待建 |
| `openspec/` | 规格（config + 6 specs + 2 changes） |

## 当前状态

> 本仓首次基线日期 **2026-11-21**（见 [BASELINE.md](BASELINE.md) 第一节）。`BASELINE.md` 第三节的历史数字来自原仓库，与本仓**不可直接比较**（服务数量、用例增删、执行范围都变了）。

**已落地**

- Java 服务：`gateway` / `acc` / `cred`（`services/gateway`、`services/acc`、`services/cred`），共享库 `services/_common`；`mvn -q verify` 1207 用例 / 0 失败（`BASELINE.md` 第 26 行）。
- Python 服务：`aicore`（`services/aicore`）、`assist`（`services/assist`）；`assist` 564 用例 / 0 失败、`aicore` 1489 用例 / 2 失败 + 9 错误（`BASELINE.md` 第 27–28 行）。
- 前端 `apps/pc`：110 条路由登记（108 条页面路由 + 2 条基础路由，见 `apps/pc/src/routes/registry.ts`），其中 6 个 pageId 有真实组件、其余回落到 `apps/pc/src/pages/PagePlaceholder.tsx`（`apps/pc/src/routes/pages.ts`）。
- 工程件：`infra/docker-compose.yml`（MySQL 3307 + Redis 6379）、`.github/workflows/pr-checks.yml`、`.githooks/pre-commit`、`scripts/check-doc-consistency.mjs`、`scripts/check-contract-drift.mjs`。
- 前端 1533 用例 / 1 失败：`RankingsList.test.tsx` 在并发下 5s 超时，隔离复跑 31/31 通过（`BASELINE.md` 第 24–25 行、红项 R-1）。

**骨架（只有启动类 + `/health`，业务未开始）**

- `services/prod`(8086)、`services/trade`(8087)、`services/delivery`(8084)、`services/profile`(8088)：各只有 `*Application.java` + `controller/HealthController.java`，四个模块无测试（`BASELINE.md` 第 26 行）。

**未开始**

- `apps/miniprogram`：仅脚手架，`apps/miniprogram/src/pages.json` 只登记 `pages/index/index` 一页。

**端口口径**：ACC 8080 / GATEWAY 8081 / ASSIST 8082 / AICORE 8083 / DELIVERY 8084 / CRED 8085 / PROD 8086 / TRADE 8087 / PROFILE 8088（登记表 `docs/联调口径/env.md` E-09；其中 ASSIST 部署侧需显式 `ASSIST_PORT=8082`，代码缺省 8000）。

**文档入口**：[docs/README.md](docs/README.md)；台账：[docs/90-文件清单.md](docs/90-文件清单.md)。
