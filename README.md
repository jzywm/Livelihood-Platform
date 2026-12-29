# minsheng · 民生甄选（面试展示版）

九服务 monorepo：消费端（小程序）+ 经营/监管端（PC）+ 统一网关。

## 启动

### 方式一：Docker 一键起全栈（推荐）

一次性构建并启动 **9 个业务服务 + MySQL + Redis + H5 + 演示实名通道替身**（13 个常驻容器），外加一个一次性初始化容器 `trade-month-init`：

```bash
cp infra/.env.handover.example infra/.env.handover   # 演示占位值可直接用；也可用 node scripts/gen-handover-env.mjs 生成随机值
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover up -d --build
```

- 起完访问：H5 <http://localhost:5173/>、网关健康检查 <http://localhost:8081/gateway/health>；演示账号 13800001111（CONSUMER）/ 13800002222（MERCHANT）/ 13800003333（REGULATOR）。
- 首次构建 9 个镜像约 25–30 分钟（需联网拉基础镜像与 Maven/pip 依赖）；构建前宿主可用内存需 ≥4 GiB。
- 只想先看 H5/登录，可起 6 容器子集：`docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover up -d --no-deps mysql redis acc cred gateway h5`。
- 健康检查、灌种子、停止与清理、常见问题、已知限制：见 `成果/09-源码下载与Docker运行.md`。
- 实测记录（2026-12-28）：12 个常驻容器全部 healthy、`trade-month-init` 退出 0；业务链在 6 容器子集（mysql/redis/acc/cred/gateway/h5）上验证了首页、网关健康检查、验证码、种子与登录。2026-12-29 新增演示实名通道替身 `realname-demo`（现在 13 个常驻容器 / 13 个 healthcheck，仅本地演示、非生产）与「可演示注册」：登录页注册入口 + 自动实名回传，注册链路在 Docker 子集（mysql/redis/realname-demo/acc/gateway）上实测；13 个常驻容器一起起栈全量 healthy 未复测。Linux/macOS 未实测。

### 方式二：本机开发 / 演示

- **本机开发**：见 [QUICKSTART.md](QUICKSTART.md) 三条路线——A 只跑前端（`pnpm install && pnpm dev:pc`，MSW 假数据）；B 最小后端链路（`docker compose -f infra/docker-compose.yml up -d` 起 MySQL 3307 + Redis 6379，再起 ACC + 网关 + 前端）；C 全量 9 服务（每个 Java 服务一窗一个，按文档设环境变量后 `node scripts/run-service.mjs <服务>`，两个 Python 服务用 uvicorn，最后起网关）。
- **本机演示启动包**：见 [成果/06-启动包/README.md](成果/06-启动包/README.md)——`node "成果/06-启动包/start-demo.mjs"` 用本机已有构建产物起 9 个服务 + H5，`node "成果/06-启动包/stop-demo.mjs"` 回收；不需要构建镜像。

### 校验与单测（不是启动命令）

前提：Node 24 / pnpm 9.14、JDK 17 / Maven 3.8.1、Python 3.12（各服务内 `.venv`，由 uv 提供）、Docker Desktop；且需**完全权限**——受限沙箱下 `vitest` 的 esbuild 子进程与 `mvn` 会 `spawn EPERM`，那是权限假象，不是代码缺陷（`BASELINE.md` 第 16 行）。

```bash
pnpm install                                       # 前端依赖（lockfile 失配时去掉 --frozen-lockfile）
pnpm lint && pnpm typecheck && pnpm test           # 前端：lint / 类型 / 单测
mvn -q verify                                      # Java：8 模块，内嵌 MariaDB，无需先装库
# Python 两侧，各自目录内执行（Windows 用 .venv/Scripts/python，Linux/macOS 用 .venv/bin/python）
(cd services/assist && ./.venv/Scripts/python -m pytest -q)
(cd services/aicore && ./.venv/Scripts/python -m pytest -q --ignore=tests/unit/test_task_runner.py)
```

以上命令跑完即退出，不会把任何服务常驻起来。

## 目录

| 目录 | 职责 |
|---|---|
| `apps/pc` | 经营端 + 监管端后台（React 18 + Vite 5 + TS） |
| `apps/miniprogram` | 消费端（uni-app / Vue 3） |
| `services/` | 9 个可部署进程：gateway / acc / cred / prod / trade / delivery / profile / aicore / assist（`_common` 为库） |
| `packages/` | 前端共享：shared / api-client / ui |
| `docs/` | 架构 / 接口 / 设计 / 规范 / ADR / 契约 / 需求（入口见 `docs/README.md`） |
| `infra/` | 本地编排：`docker-compose.yml`（MySQL 3307 + Redis 6379）；`docker-compose.handover.yml`（Docker 一键全栈，见 `成果/09`）；各服务 Dockerfile 在 `services/*/deploy/Dockerfile` |
| `openspec/` | 规格（config + 6 specs + 2 changes） |
| `成果/` | 交付物：可视化看板、压测报告与原始数据、设计图集、启动包、交付文档（入口 `成果/README.md`） |

## 当前状态

> 本仓首次基线日期 **2026-11-21**（见 [BASELINE.md](BASELINE.md) 第一节）。`BASELINE.md` 第三节的历史数字来自原仓库，与本仓**不可直接比较**（服务数量、用例增删、执行范围都变了）。

**最新状态（2026-12-28）**

- **Docker 一键全栈已实测**：9 个业务镜像按当前源码重建（`--no-cache`，合计约 25 分 26 秒），`infra/docker-compose.handover.yml` 起 12 个常驻容器全部 healthy + `trade-month-init` 退出 0；业务链（首页、网关健康检查、验证码、种子、登录）在 6 容器子集上跑通。首次构建需联网下载依赖；镜像不随仓库分发，需本机 `--build`。
- **可演示的注册（2026-12-29 新增）**：H5 登录页带「注册」入口（同页切换，固定注册消费者）；新增 `realname-demo` 演示实名通道替身（仅本地演示、非生产，ACC 通过 `ACC_CHANNEL_REALNAME_BASE_URL` 指向它）；`成果/09` §12、`成果/10` §8.1 有演示步骤。注册→自动实名回传→登录链路在 Docker 子集上实测；只改演示编排与前端页面，未改 `POST /acc/register`、回调与登录业务逻辑/契约。
- **A 轮压测（缩减规模：4/6/8 并发 × 60/90/120 秒）**：3 轮共 9648 样本、0 错误；TPS 峰值 48.268、P95 51 ms、P99 91 ms、错误率 0.00%（口径见 `成果/02-压测报告.md`；170 req/s × 20 分钟与 D8 堆上限未执行，非全域容量结论）。
- **设计图集**：[成果/08-设计图集/](成果/08-设计图集/) 13 张图（HTML + SVG）；StarUML 源码 `.mdj` 已交付 **13/13**（与 13 张 HTML 图一一对应，见 `docs/diagrams/README.md`）。
- **交付物**：看板 `成果/01-可视化看板.html`、压测报告 `成果/02-压测报告.md`、启动包 `成果/06-启动包/`、成果展示 `成果/07-成果展示.html`、部署指南 `成果/09` / `成果/10`、提示词与设计模式 `成果/11-提示词与设计模式.md`、总览 `成果/README.md`。

**已落地（历史基线：2026-11-21 / 2026-12-05，未复测项照原文标注）**

- Java 服务：`gateway` / `acc` / `cred` / `prod` / `trade` / `delivery` / `profile`（`services/*`），共享库 `services/_common`；`mvn -q verify` **1207 用例 / 0 失败**（2026-11-21，历史来源；本轮未复测）——该数只覆盖当时的 `_common`·`acc`·`gateway`·`cred` 四个模块，不是当前 7 个 Java 服务的总量。
- Python 服务：`aicore`（`services/aicore`）、`assist`（`services/assist`）；`assist` 564 用例 / 0 失败、`aicore` 1489 用例 / 2 失败 + 9 错误（2026-11-21，历史来源；本轮未复测；红项定性与归属见 `BASELINE.md` §二 R-2~R-4）。
- 前端 `apps/pc`：注册表 **111 条**页面条目（`apps/pc/src/routes/registry.ts`；`registry.test.ts` 锁 `ROUTE_REGISTRY` 111 条、可路由 17 条）+ 2 条基础路由（`INFRA_ROUTES`：`/login`、`/supervise/data-demo`）。PC 交付面 **19 页**（底座 5 + 经营 6 + 监管 5 + 画像 G-08；助手浮层 G-10 与异常页不占 pageId），可路由的 **17 个 pageId 全部有真实组件**（`apps/pc/src/routes/pages.ts` 的 `MAPPED_PAGE_IDS` 17 项），取不到才回落 `apps/pc/src/pages/PagePlaceholder.tsx`；其余 93 条 `out-of-scope` 只保留元数据、直达落「页面不存在」。依据：`docs/adr/03-裁剪说明.md` §3.1、`apps/pc/src/routes/pages.ts` 文件头注释（2026-12-05 复核）。
- 工程件：`infra/docker-compose.yml`（MySQL 3307 + Redis 6379）、`infra/docker-compose.handover.yml`（Docker 一键全栈）、`infra/.env.handover.example`、`scripts/gen-handover-env.mjs`、`.github/workflows/pr-checks.yml`、`.githooks/pre-commit`、`scripts/check-doc-consistency.mjs`、`scripts/check-contract-drift.mjs`。
- 前端 `pnpm test`：**253 文件 / 3156 用例**，1 例偶发失败（`apps/pc/src/routes/acceptance.test.tsx` 的直达渲染断言，并发负载下 `findByRole('heading')` 超时；隔离复跑 1 文件 / 42 用例全通过）。2026-12-04 与 2026-12-05（commit `c1c7fef`）两次实测总数一致，来源见 `BASELINE.md`「变更基线 · 2026-12-05」与「变更基线 · align-delivery-docs-and-add-distance」。

**prod / trade / delivery / profile 的交付面（2026-12-05 复核）**

- `services/prod`(8086)：契约 18 个 operation 中 **16 个公开已实现** + 2 个服务端内部接口（`services/prod/src/main/java` 逐 controller 计数；契约数见 `services/prod/docs/README.md`）；`services/trade`(8087)：**9 个公开 + 1 个内部读**（`docs/architecture/02-架构与服务职责.md` §2.9）；`services/delivery`(8084)：**4 个公开 + 1 个内部**（同文 §2.7）；`services/profile`(8088)：**11 个公开 + 1 个内部读端点**（同文 §2.10）。四个模块均已实现并有测试，测试规模与最近一次全量结果登记在 `BASELINE.md`。

**小程序端（已交付）**

- `apps/miniprogram`：消费端 **14 页**（P-01~P-14，13 个必备 + 1 个可选 P-08）已实现，4 个常驻 tab + 10 条非 tab 路径，含请求层与会话层；`apps/miniprogram/src/pages.json` 登记 15 条（14 个业务页 + 1 个 `pages/dev/states/index` 四态示例页）。依据：`apps/miniprogram/docs/01-页面清单与路由.md`、`docs/standards/09-测试与验收.md` 演示口径（2026-12-05 复核）。

**端口口径**：ACC 8080 / GATEWAY 8081 / ASSIST 8082 / AICORE 8083 / DELIVERY 8084 / CRED 8085 / PROD 8086 / TRADE 8087 / PROFILE 8088（登记表 `docs/联调口径/env.md` E-09；其中 ASSIST 部署侧需显式 `ASSIST_PORT=8082`，代码缺省 8000）。

**第一次在本机跑起来**：Docker 一键全栈见 [成果/09-源码下载与Docker运行.md](成果/09-源码下载与Docker运行.md)；**给老师的完整流程（下载源码 → 部署 → 访问）见 [成果/10-老师电脑部署指南.md](成果/10-老师电脑部署指南.md)**；本机开发见 [QUICKSTART.md](QUICKSTART.md)（只跑前端 / 最小后端链路 / 全量 9 服务 / Docker 一键全栈四条路线，含探活与故障速查）；本机演示启动包见 [成果/06-启动包/README.md](成果/06-启动包/README.md)。

**文档入口**：[docs/README.md](docs/README.md)；交付物总览：[成果/README.md](成果/README.md)；台账：[docs/90-文件清单.md](docs/90-文件清单.md)。
