# Proposal

## Why

用户要把这套平台**打包发给老师**，老师在自己的电脑上能直接打开看到东西，而不是"到我机器上跑一遍"；同时要把压测跑出来的数据**真正存进数据库**，再用它生成可视化图表。现在这两件事都不成立：没有面向交付的成果目录，没有压测入库表，也没有任何可离线打开的图表页；已有的 `Dockerfile` 与 `perf/README.md` 里还写着会把人带偏的错误结论（详见 §9.1 与 R-D6）。这一轮不把这些补齐，交付物就只能停在"我这边能跑"。

## What Changes

- 新增根目录 `成果/`，按冻结结构产出六项（README、可视化看板、压测报告及其原始数据、测试截图、演示录屏、需求与设计文档、启动包）。`成果/` MUST 能脱离开发环境独立看懂。
- 为小程序端产出**零安装 H5 包**：`build:h5` 产物用相对路径引用资源，断网双击 `index.html` 即可打开，不需要微信开发者工具、不需要装任何运行时。
- 新增**演示数据种子**与**演示登录通道**：种子幂等，可反复执行；登录通道由开关控制，默认关闭，生产配置中不存在或为 false，每次使用留审计记录。
- 新增**压测数据入库**：`perf_run`（轮次）与 `perf_metric`（采样点）两张表，走既有迁移机制建表；JTL 解析器幂等导入，同一轮次重复导入不产生重复行。
- 新增**单文件离线看板**：echarts 内联，体积 ≤ 8MB，断网可开、零外部请求，含 6 组图；所有数字由数据库 `SELECT` 导出，取数 SQL 写进报告附录，**不接受手填**。
- 新增**压测报告**与原始数据目录：结论、指标、附录（每张图的 SQL），并保留 JTL、JMeter HTML Dashboard 与导出 CSV。
- 新增**启动包**：启动 / 停止 / 种子脚本；另附**可选的 Docker 一键包**（依赖件 + 9 服务 + H5 静态站，带 healthcheck 与启动顺序）。
- 更正 `perf/README.md` 中关于 `PreciseThroughputTimer` 必须装插件的错误结论（实测属 JMeter 核心），并修掉 `services/acc/deploy/Dockerfile` 对不存在的 `services/civic/pom.xml` 的 COPY。
- 小程序端所有按钮与接口**逐条可用**为验收口径：以静态提取的清单条数为准，任何人不得把"常用路径能走"当成"全部可用"。

## Capabilities

### New Capabilities

- `handover-package`: 交付成果包能力。规定 `成果/` 的冻结结构、零安装 H5 包的构建与离线打开判定、演示种子与演示登录通道的默认关闭与审计、启动包与可选 Docker 一键包的交付口径，以及"未实测不得写成已验证"的声明纪律。
- `perf-insight`: 压测数据入库与可视化能力。规定 `perf_run` / `perf_metric` 的语义与建表方式、JTL 幂等导入、单文件离线看板的体积与零外部请求约束、6 组图的内容、数据必须由 SQL 导出的来源可追溯要求，以及报告与库的一致性判定。

### Modified Capabilities

- `acc-session`: 新增演示登录通道的需求——开关存在且默认关闭、生产配置中不得出现开启态、每次演示登录必须留可审计记录；既有会话凭据行为不变。

## Impact

- 前端：`apps/miniprogram/`（H5 构建配置、资源相对路径），受 P0 `fix-miniprogram-uni-runtime` 排期约束。
- 后端：`services/acc`（演示登录通道、审计）、承载入库表的服务与其迁移脚本；`services/gateway` 若承载看板取数接口。
- 部署：`services/*/deploy/`（7 个服务新增 Dockerfile，2 个既有需修）、`infra/`（统一 compose）。
- 压测与文档：`perf/`（README 更正、JTL 解析复用）、`docs/requirements/34-交付打包与压测可视化需求.md`。
- 新增交付物：根目录 `成果/`（六项 + README）。
- 数据：新增 `perf_run` / `perf_metric` 两张表，不改动既有业务表结构。
- 环境依赖：JMeter 5.6（已就位并校验）、echarts 5.5.1（已就位）、Docker Desktop（本机已装，引擎需用户启动）。
