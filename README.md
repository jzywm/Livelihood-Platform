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

- Java 服务：`gateway` / `acc` / `cred` / `prod` / `trade` / `delivery` / `profile`（`services/*`），共享库 `services/_common`；`mvn -q verify` **1207 用例 / 0 失败**（2026-11-21，历史来源；本轮未复测）——该数只覆盖当时的 `_common`·`acc`·`gateway`·`cred` 四个模块，不是当前 7 个 Java 服务的总量。
- Python 服务：`aicore`（`services/aicore`）、`assist`（`services/assist`）；`assist` 564 用例 / 0 失败、`aicore` 1489 用例 / 2 失败 + 9 错误（2026-11-21，历史来源；本轮未复测；红项定性与归属见 `BASELINE.md` §二 R-2~R-4）。
- 前端 `apps/pc`：注册表 **111 条**页面条目（`apps/pc/src/routes/registry.ts`；`registry.test.ts` 锁 `ROUTE_REGISTRY` 111 条、可路由 17 条）+ 2 条基础路由（`INFRA_ROUTES`：`/login`、`/supervise/data-demo`）。PC 交付面 **19 页**（底座 5 + 经营 6 + 监管 5 + 画像 G-08；助手浮层 G-10 与异常页不占 pageId），可路由的 **17 个 pageId 全部有真实组件**（`apps/pc/src/routes/pages.ts` 的 `MAPPED_PAGE_IDS` 17 项），取不到才回落 `apps/pc/src/pages/PagePlaceholder.tsx`；其余 93 条 `out-of-scope` 只保留元数据、直达落「页面不存在」。依据：`docs/adr/03-裁剪说明.md` §3.1、`apps/pc/src/routes/pages.ts` 文件头注释（2026-12-05 复核）。
- 工程件：`infra/docker-compose.yml`（MySQL 3307 + Redis 6379）、`.github/workflows/pr-checks.yml`、`.githooks/pre-commit`、`scripts/check-doc-consistency.mjs`、`scripts/check-contract-drift.mjs`。
- 前端 `pnpm test`：**253 文件 / 3156 用例**，1 例偶发失败（`apps/pc/src/routes/acceptance.test.tsx` 的直达渲染断言，并发负载下 `findByRole('heading')` 超时；隔离复跑 1 文件 / 42 用例全通过）。2026-12-04 与 2026-12-05（commit `c1c7fef`）两次实测总数一致，来源见 `BASELINE.md`「变更基线 · 2026-12-05」与「变更基线 · align-delivery-docs-and-add-distance」。

**prod / trade / delivery / profile 的交付面（2026-12-05 复核）**

- `services/prod`(8086)：契约 18 个 operation 中 **16 个公开已实现** + 2 个服务端内部接口（`services/prod/src/main/java` 逐 controller 计数；契约数见 `services/prod/docs/README.md`）；`services/trade`(8087)：**9 个公开 + 1 个内部读**（`docs/architecture/02-架构与服务职责.md` §2.9）；`services/delivery`(8084)：**4 个公开 + 1 个内部**（同文 §2.7）；`services/profile`(8088)：**11 个公开 + 1 个内部读端点**（同文 §2.10）。四个模块均已实现并有测试，测试规模与最近一次全量结果登记在 `BASELINE.md`。

**小程序端（已交付）**

- `apps/miniprogram`：消费端 **14 页**（P-01~P-14，13 个必备 + 1 个可选 P-08）已实现，4 个常驻 tab + 10 条非 tab 路径，含请求层与会话层；`apps/miniprogram/src/pages.json` 登记 15 条（14 个业务页 + 1 个 `pages/dev/states/index` 四态示例页）。依据：`apps/miniprogram/docs/01-页面清单与路由.md`、`docs/standards/09-测试与验收.md` 演示口径（2026-12-05 复核）。

**端口口径**：ACC 8080 / GATEWAY 8081 / ASSIST 8082 / AICORE 8083 / DELIVERY 8084 / CRED 8085 / PROD 8086 / TRADE 8087 / PROFILE 8088（登记表 `docs/联调口径/env.md` E-09；其中 ASSIST 部署侧需显式 `ASSIST_PORT=8082`，代码缺省 8000）。

**第一次在本机跑起来**：[QUICKSTART.md](QUICKSTART.md)（三条路线：只跑前端 / 最小后端链路 / 全量 9 服务，含探活与故障速查）。

**文档入口**：[docs/README.md](docs/README.md)；台账：[docs/90-文件清单.md](docs/90-文件清单.md)。
