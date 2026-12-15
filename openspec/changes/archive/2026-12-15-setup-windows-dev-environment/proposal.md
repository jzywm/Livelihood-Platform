# Proposal

## Why

本仓的本地开发工具链由 `.nvmrc`、`package.json`、根 `pom.xml` 与各服务 `pyproject.toml` 锁定版本，当前机器却只有 Node v26.15.0（nvm-windows 下唯一版本），且 Java、Maven、OpenSpec 未进入 PATH；直接按需安装容易出现版本不匹配、覆盖其他项目正在使用的 Node、遗漏依赖服务或把环境问题误判为代码缺陷。先把安装范围和验收口径固定下来，才能让这台 Windows 电脑稳定跑通仓库的安装与基础校验流程。

## What Changes

- 在现有 nvm-windows 中并存安装 Node 24.8.0，并按仓库使用 24.8.x；保留 Node v26.15.0，不卸载或覆盖其他项目可能使用的版本。
- 安装 JDK 17、Maven 3.9.x、Python 3.12.x 与 OpenSpec CLI；确认 Git、Git Bash 和 Docker Desktop 可用，并通过 Corepack 启用 pnpm 9.14.0。
- 按仓库锁文件安装前端依赖，为 `services/assist`、`services/aicore` 分别创建 Python 3.12 虚拟环境并安装 `.[dev]`。
- 启动 `infra/docker-compose.yml` 中的 MySQL 8.0.35（宿主机 3307）与 Redis 7（6379），用 Compose 健康状态和程序级命令确认依赖可用。
- 以 `docs/standards/06-环境搭建与本地运行.md` §一为软件清单来源，执行工具版本、依赖安装与基础编译/测试验收；不修改业务代码、接口、库表、服务配置或密钥。
- 微信开发者工具、uv、RabbitMQ、OSS/MinIO、真实模型凭据与 Nacos 不纳入本次必需安装范围，保留为按需项。

## Capabilities

### New Capabilities

- 无。本变更只准备工作站与本地依赖，不改变平台的运行时行为；`specs` 工件按变更元数据 `skip_specs: true` 跳过，不发明不存在的系统需求。

### Modified Capabilities

- 无。

## Impact

- 影响范围仅限本机 Windows 开发工作站及其安装目录、用户环境变量和 Docker 本地卷；Node、JDK、Python 等尽量采用可并存安装。
- 不改变仓库源码、接口契约、数据库结构、依赖版本声明和任何生产配置；清单变化仍以 `docs/standards/06-环境搭建与本地运行.md` 为准。
- 安装器与部分系统级路径调整需要管理员权限，且应在 DSH 受限沙箱之外执行；安装前记录现有 `PATH`、nvm 版本与 Docker 状态，便于回滚。
