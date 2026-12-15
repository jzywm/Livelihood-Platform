# Design

## Context

动机见 `proposal.md`。实现约束来自仓库和这台机器的现状：

- 仓库清单以 `docs/standards/06-环境搭建与本地运行.md` §一为准。Node / pnpm 由 `.nvmrc`、`.npmrc`、`package.json` 锁定；JDK / Maven 由根 `pom.xml` 约束；Python 由两个服务的 `pyproject.toml` 约束；OpenSpec 由 CI 与 `.githooks/pre-commit` 要求。
- 2026-12-14 只读盘点：系统为 Windows 10（10.0.19045）AMD64，PowerShell 为 5.1；nvm-windows 位于 `C:\Users\Administrator\AppData\Local\nvm`，其中只有 v26.15.0；Git 与 Git Bash 位于 `C:\soft\Git`；Docker Desktop 已安装；`java`、`mvn`、`openspec` 未进入 PATH，`python` 当前只是 WindowsApps 入口。
- 安装发生在仓库之外，需要管理员权限；DSH 的 workspace-write 沙箱会拦截安装器与用户目录写入，实施阶段必须在完全权限下执行。
- 本机已有 nvm-windows、Git、Docker Desktop，因此不重复安装这三个大件；Docker 守护进程和 Compose 可用性仍需验证。

## Goals / Non-Goals

**Goals:**

- 在一台既有 Windows 开发机上建立可验证、可回滚的本地工具链，满足仓库的版本锁定。
- 保留其他项目可能依赖的 Node v26.15.0，不删除用户已有版本与 Docker 数据卷。
- 安装完成后能用一条可复现的验证集证明：工具版本正确、前端依赖已安装、两个 Python 环境可用、Docker 依赖健康、仓库能进入编译 / 测试阶段。

**Non-Goals:**

- 不启动或联调全部业务服务，不创建 MySQL 业务库、`.env.local`、密钥或第三方账号配置。
- 不安装微信开发者工具、uv、RabbitMQ、MinIO/OSS、Nacos，不配置 DeepSeek / 视觉 / OCR 真实凭据。
- 不修改仓库源码、接口契约、库表、依赖版本声明或生产部署配置；不修复既有测试基线的业务缺陷。

## Decisions

### D1：Node 用 nvm-windows 并存，不覆盖已有版本

安装 Node 24.8.0，保留 v26.15.0；进入本仓时切换到 24.8.0。nvm-windows 的切换是机器级符号链接，不是每个终端独立生效；需要时再切回 26.15.0，并在收工时说明当前活动版本。选择 nvm 是因为它已安装且仓库有 `.nvmrc`；备选是用 Node 官方 MSI 直接覆盖默认 Node（会破坏其他项目）或只放一份便携解压包（npm 全局工具和 PATH 接线更脆弱）。

### D2：pnpm 通过 Corepack 启用，不另装第二套包管理器

在 Node 24.8.0 下执行 `corepack enable`，由仓库 `packageManager` 启用 pnpm 9.14.0；验证 `pnpm -v` 恰好为 9.14.0。备选是 `npm install -g pnpm@9.14.0`，只在当前 Node 不提供 Corepack 时作为兜底，并在结果中注明；不使用 DSH 自带的运行时 pnpm 作为验收证据，因为它不保证与仓库锁定的版本一致。

### D3：JDK、Maven、Python 优先用 winget，官方安装包兜底

本机 winget 已在 PATH。JDK 选 17、Maven 选 3.9.x、Python 选 3.12.x；winget 能安装就使用它，不能安装或版本不符时改用官方安装包。备选是手工下载安装器，流程可复现性较差；备选是 Docker 容器编译，但会改变项目文档规定的本机开发方式，因此不使用。安装后以实际命令输出验收，不把 winget 的包名当作版本证据。

### D4：两个 Python 服务各建独立 `.venv`，基线不引入 uv

用 Python 3.12 的 `venv` 分别创建 `.venv`，执行 `pip install -e ".[dev]"`。两份环境不能合并，因为 `assist` 与 `aicore` 的依赖下限、测试配置和分层工具都独立。备选是安装 uv 提速；仓库没有 `uv.lock`，环境手册也以 venv + pip 为标准路径，所以 uv 留在按需项，不阻塞本次验收。

### D5：复用 Docker Desktop 与 Compose 镜像，不装第二套 MySQL / Redis

使用 `infra/docker-compose.yml` 拉取 `mysql:8.0.35` 与 `redis:7-alpine`，保留已有卷，只做 `up -d` 和健康检查。备选是本机原生安装 MySQL / Redis：会引入端口（3306 与 3307）、版本与初始化差异，且不是仓库规定的启动方式。若 Docker 守护进程未启动，先启动 Docker Desktop 并确认 WSL2 / Compose 可用；不执行 `down -v` 或删除已有容器数据。

### D6：环境验收与仓库基线分开记录

环境验收必须覆盖工具版本、`pnpm install` 退出码、两个 Python 环境的导入 / 测试收集、`mvn -q -DskipTests compile`、Compose 容器健康状态，以及新 shell 中 PATH 持久生效。随后可执行全量 `pnpm test`、`mvn -q verify` 和两个服务的 pytest 作为基线记录；既有业务失败只登记，不算环境安装失败，安装导致的导入、启动或依赖缺失才在本变更内修复。备选是只检查 `--version`，无法证明项目能用；备选是要求全量测试全绿，会把无关代码缺陷混进本机配置变更。

### D7：OpenSpec CLI 安装到 Node 24 的全局环境

在本仓使用的 Node 24.8.0 下通过 npm 安装 `@fission-ai/openspec`，确保 `openspec` 可被 pre-commit 直接调用；记录实际版本，并验证本变更的严格校验与 `openspec context --json`。备选是只在仓库 `.tmp` 安装，虽然不污染系统，但钩子不会自动找到它且仓库已忽略该目录。仓库未锁定 OpenSpec 版本，故不假设某个固定小版本；若后续 CI 版本漂移导致校验行为变化，单独处理，不在本次固化。

## Risks / Trade-offs

- [切换 Node 会暂时影响其他 Node 26 项目] → 保留 v26.15.0 不删除；进入本仓显式切到 24.8.0，收工或切换项目时切回 26.15.0，并在操作记录中写明活动版本。
- [winget 安装后当前 PowerShell 的 PATH 未刷新] → 每步安装后重开终端验证；以绝对路径或新 shell 的输出为准，不把“命令找不到”直接归因于安装失败。
- [Docker Desktop 已安装但守护进程 / WSL2 未就绪] → 先验证 `docker compose version`、WSL2 和虚拟化状态；只启动现有 Docker Desktop，不擅自升级 Windows 或重装 WSL。
- [3307 / 6379 端口被既有原生服务占用] → 用 Compose 健康检查与 `docker exec` 确认命中容器；按环境手册处理冲突，不删除本机原生服务。
- [npm 全局安装的 OpenSpec 只在当前 Node 版本可见] → 在 Node 24.8.0 下安装并验收；切到 Node 26 后若需使用 OpenSpec，单独在 26 下安装或切回 24，不把它当作本仓运行时依赖。
- [受限沙箱、网络或管理员审批导致安装中断] → 在完全权限的终端执行；先记录当前状态，安装失败时只回滚本次新增项，不触碰 Node 26、已有容器卷或其他项目文件。
- [全量测试存在仓库既有红项] → 环境验收与基线测试结果分开记录，避免把既有缺陷误算成装机失败，也避免为了环境变更修改业务代码。

## Migration Plan

1. 实施前记录：当前 PATH、`nvm list` / 默认版本、Docker 容器与卷、仓库工作区状态；确认不改动已有 Node v26.15.0 与应用数据。
2. 安装 Node 24.8.0（并存）、JDK 17、Maven 3.9.x、Python 3.12.x，启用 pnpm 与 OpenSpec；验证版本后再安装仓库级依赖。
3. 起 Compose 依赖，安装前端与两个 Python 环境，执行环境验收，最后按需追加全量基线测试。
4. 回滚：切回 Node 26.15.0；卸载本次新装的 JDK / Maven / Python 和新增 Node 24 版本；删除本次新建的两个 `.venv`；停止容器但不删除卷。不得卸载原有 Node 26、Git、Docker Desktop，也不得清理用户已有数据卷。

## Open Questions

无。需要按需选择的微信开发者工具、uv、真实模型凭据等已明确排除在本次范围之外，可在后续单独提出变更。
