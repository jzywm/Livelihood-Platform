# Tasks

## 1. 基线与操作边界

- [x] 1.1 在完全权限的 PowerShell 中记录当前系统、`PATH`、`nvm list`、`node -v`、Docker 容器与卷、仓库工作区状态；验证：输出中能确认现有 Node v26.15.0、既有 Docker 卷和未提交内容，后续安装期间不删除它们。
- [x] 1.2 确认管理员权限、可用网络、`winget`、Git Bash、Docker Desktop 及 Compose 的当前状态；验证：`winget --version`、`bash --version`、`docker compose version` 有输出，若 Docker 未运行则先启动并确认 `docker info` 成功。

## 2. 安装本机工具链

- [x] 2.1 用现有 nvm-windows 安装 Node 24.8.0 并切换使用，不卸载 v26.15.0；验证：新终端中 `node -v` 为 `v24.8.x`，`nvm list` 同时列出 24.8.0 与 26.15.0，切回 26.15.0 再切回 24.8.0 均可成功。
- [x] 2.2 在 Node 24.8.0 下通过 Corepack 启用 pnpm 9.14.0（Corepack 不可用时用 npm 全局安装同版本作为兜底并在结果中说明）；验证：仓库根执行 `pnpm -v` 输出 `9.14.0`，记录实际 `pnpm` 可执行文件来源。
- [x] 2.3 安装 JDK 17 并设置 `JAVA_HOME`，优先使用 winget、版本不可控时改用官方安装包；验证：新终端 `java -version` 显示 17，`$env:JAVA_HOME` 指向该 JDK。
- [x] 2.4 安装 Maven 3.9.x 并确保其使用 JDK 17；验证：新终端 `mvn -v` 显示 Maven 3.9.x 与 Java 17。
- [x] 2.5 安装 Python 3.12.x，确保不落到 WindowsApps 的占位入口；验证：`py -3.12 --version` 或显式解释器路径显示 3.12，`python --version` 的表达与 `docs/standards/06-环境搭建与本地运行.md` 一致。
- [x] 2.6 在当前 Node 24.8.0 的全局 npm 环境安装 `@fission-ai/openspec`；验证：仓库根执行 `openspec --version` 有输出，`openspec context --json` 的 `root.path` 指向 `C:\soft\progrom\Livelihood-Platform`，记录实际版本。
- [x] 2.7 验证 Git Bash 与 Docker Desktop 的既有安装，启动 Docker 引擎并确认可用；验证：`bash --version`、`docker --version`、`docker compose version`、`docker info` 均成功，不重装已有且正常的组件。

## 3. 仓库依赖与本地服务

- [x] 3.1 在 Node 24.8.x 与 pnpm 9.14.0 活动状态下于仓库根执行 `pnpm install`；验证：命令退出码 0，`git diff --exit-code -- package.json pnpm-lock.yaml` 无输出，不产生依赖声明变更。
- [x] 3.2 在 `services/assist` 用 Python 3.12 创建 `.venv` 并安装 `.[dev]`；验证：该 `.venv` 的 Python 为 3.12，关键依赖可导入，`python -m pytest --version` 成功。
- [x] 3.3 在 `services/aicore` 用 Python 3.12 创建独立的 `.venv` 并安装 `.[dev]`；验证：该 `.venv` 的 Python 为 3.12，FastAPI、SQLAlchemy、Pillow 等关键依赖可导入，`python -m pytest --version` 成功。
- [x] 3.4 执行 `docker compose -f infra/docker-compose.yml up -d` 拉起 MySQL 3307 与 Redis 6379；验证：`docker compose ... ps` 显示两个容器为 healthy，MySQL ping 与 Redis PING 成功，且没有删除既有卷。
- [x] 3.5 执行 `git config core.hooksPath .githooks` 启用本地钩子；验证：`git config --get core.hooksPath` 输出 `.githooks`，且 `openspec` 可在同一终端被找到。

## 4. 环境验收

- [x] 4.1 新开一个 PowerShell，按顺序验证 `node`、`pnpm`、`java`、`mvn`、Python 3.12、`openspec`、`docker compose`、`git` 与 `bash` 的版本和来源；验证：全部命令可用，Node 为 24.8.x、pnpm 为 9.14.0、JDK 为 17、Maven 为 3.9.x、Python 为 3.12，且 `nvm list` 仍保留 Node v26.15.0。
- [x] 4.2 在仓库根执行 `mvn -q -DskipTests test-compile` 验证 Java 编译与测试依赖可解析；验证：命令退出码 0。
- [x] 4.3 运行一次仓库基线命令并记录原始结果：`pnpm test`、`mvn -q verify`、两个 Python 服务各自的 pytest；验证：三项均实际启动并产出结果，环境导致的失败修复并复跑，仓库既有失败按模块与用例登记为基线问题而非安装失败。
- [x] 4.4 检查安装过程没有改写仓库业务文件、接口契约、密钥或生产配置；验证：`git status --short` 中仅出现本次规划文件及此前已存在的清单文档变更，无意外新增的 `.env*` 或源码修改，并把实际安装结果与异常登记到变更记录或执行答复中。

## Workflow follow-up

- 环境验收完成后按 `/openspec-archive-change` 归档本变更；归档前确认没有因安装操作引入的仓库代码或配置变更。
- 微信开发者工具、uv、RabbitMQ、对象存储与真实模型凭据不属于本变更；确有需要时另开按需变更。

## 执行记录（2026-12-14）

- 工具链：Node v24.8.0（nvm 保留 v26.15.0）、pnpm 9.14.0（Corepack）、Temurin JDK 17.0.21.1、Maven 3.9.16、Python 3.12.10、OpenSpec 2.4.1、Docker 29.10.1 / Compose 5.8.1。
- Docker：重启后 WSL2 生效；因 Docker Hub 直连不可达，向 `C:\Users\Administrator\.docker\daemon.json` 增加 `registry-mirrors`（备份为同目录 `.bak-20261214`）；MySQL 8.0.35 healthy（3307）、Redis 7 healthy（6379），MySQL ping 与 Redis PONG 成功，卷 `minsheng-deps_mysql-data`、`minsheng-deps_redis-data` 新建且未删除既有数据。
- PATH 修正：重启后 `C:\Windows\System32\bash.exe` 抢先于 Git Bash，已将 `C:\soft\Git\bin` 前移到系统 PATH 首位（备份 `.tmp/machine-path-before-gitbash.txt`），使 `bash --version` 命中 Git Bash 5.3.20。
- 前端基线：`pnpm test` 通过，257 个测试文件、3298 个用例全部通过（日志 `.tmp/baseline-pnpm-test.log`，已忽略）。
- Java 基线：`mvn -q verify` 退出码 0，surefire 汇总 2552 tests / 0 failures / 0 errors / 105 skipped。首次失败为 DSH 继承 8.3 短路径 `%TEMP%` 导致内嵌 MariaDB 无法创建临时表；将 `TEMP`/`TMP` 指向 `.tmp/mariadb-temp` 后复跑通过，未改仓库代码。
- assist 基线：617 个用例，594 passed、23 skipped，pytest 退出码 0。
- aicore 基线：收集 1754 个用例；完整 `-q` 运行到 93% 后卡住超过 20 分钟，期间记录 10 个失败。该 10 项单独复跑全部通过，属于套件顺序/状态干扰；`test_task_runner.py` 在 `-q` 下出现过 23 个用例后卡住，但 `-vv` 下 53/53 用 4.33 秒通过。失败项：`tests/repository/test_ddl_matches_er.py::test_openapi_enum_values_match_spot_check[schemas.KitchenAnomalyStatus.enum]`；`tests/repository/test_sharding.py` 的 fixed_tables（vision_qa_log、vision_review）与 malformed_month_string（2026-01、20261、2026010、2026ab）共 6 项；`tests/unit/test_provider_base_contract.py::test_implementation_declares_the_three_identity_members` 的 MockOcrProvider.recognize、DeepSeekTextProvider.complete、CloudVisionProvider.analyze 共 3 项。按 D6 登记为仓库测试基线问题，非安装失败。
- 仓库完整性：安装后 `git status --short` 仅保留既有清单文档修改与 `openspec/changes/setup-windows-dev-environment/`；未新增 `.env*`、源码、接口契约或依赖声明变更。测试产生的 `services/aicore/tmp*` 与 `services/assist/pytest-of-Administrator/` 已清理。
