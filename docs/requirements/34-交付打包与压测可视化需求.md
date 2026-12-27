# 模块 J8 · 交作业交付包（H5 可点验收 + 压测入库 + 可视化成果）

> 状态：四项已由用户拍板（2026-12-17 19:29，原话「1.③ 2.① 3.② 4.可以，这样就行」，见 §3.4）。**已签字**（2026-12-17 20:13，用户原话「PRD 34 需求签字，17 条验收标准按原文通过」，17 条 AC 按 §6 原文通过）。签字后已交总经理排期。
> 依据：`docs/design/10-部署与运维说明.md`、`docs/standards/06-环境搭建与本地运行.md`、`perf/README.md`、`openspec/changes/add-peak-hour-simulation/`、`docs/qa/MP-缺陷台账.md`
> 与 33 号文档的关系：33 号定义「推荐功能做什么」；本文定义「怎么把平台打成老师能打开的作业包、压测数据怎么入库、成果怎么可视化」。两者文件面重叠处（`apps/miniprogram/`）以 33 号 M1 的验收链为前置，本文不抢跑。
> 2026-12-17 起稿：事实均以当前工作区实测为准，逐条给路径与行号。
> 2026-12-17 更正：初稿曾写「仓库内一个 Dockerfile 都没有」，该结论**错误**（检索用了 `-Depth 2`，文件实位于第 3 层 `services/*/deploy/`）。实测已有 `services/acc/deploy/Dockerfile`、`services/gateway/deploy/Dockerfile` 两个多阶段构建文件，以及 `services/gateway/deploy/docker-compose.yml`、`docker-compose.tls.yml` 两份编排。真实缺口是**其余 7 个服务无 Dockerfile + 无统一编排**，且 **acc 的 Dockerfile 引用了不存在的 `services/civic/pom.xml`，按现状构建必失败**。§2、§7、§7.1、R7 已按此重写。

## 1. 一句话需求

把平台打成一个老师拿过去**不用装环境就能打开**的作业包：小程序端全部按钮与接口都能真跑通，跑一轮**真实压测**、数据写进数据库，再从库里生成**可视化图表**，成果统一放在根目录 `成果/`。

## 2. 现状基线（先摆事实，含实测）

| 现状 | 事实来源 |
|---|---|
| 小程序是 uni-app，**有 H5 构建脚本** `"build:h5": "uni build"` | `apps/miniprogram/package.json:9` |
| H5 产物**尚未构建过**：`apps/miniprogram/dist/build/h5` 不存在 | 实测 `Test-Path` → False |
| 小程序注册路由 **15 条**，`src/pages` 下 16 个目录（`_shell` 为壳）；有 tabBar | `apps/miniprogram/src/pages.json`（`"path"` 15 处、`tabBar` 在 94 行）、实测目录清单 |
| 运行态服务 **9 个**（8 Java + 2 Python 中含 assist/aicore，`_common` 为共享库不计服务），端口 **8080–8088** 唯一出处 E-09 | `docs/联调口径/env.md` E-09、`docs/90-文件清单.md:30-31`、`scripts/run-service.mjs:27-65` |
| **9 个服务里只有 2 个有 Dockerfile**：`acc`、`gateway`，均为多阶段构建（Maven 构建 → `eclipse-temurin:17-jre` 运行 + healthcheck） | `services/acc/deploy/Dockerfile`、`services/gateway/deploy/Dockerfile`（实测已读全文） |
| **其余 7 个服务无 Dockerfile**：prod / trade / profile / delivery / cred / assist / aicore | 实测 `Get-ChildItem services -Recurse -Depth 3 -Filter "Dockerfile*"` → 仅 2 个 |
| acc 的 Dockerfile **按现状构建必然失败**：其中 `COPY services/civic/pom.xml services/civic/pom.xml`，而 `services/civic` 目录不存在 | `services/acc/deploy/Dockerfile`、实测 `Test-Path "services\civic"` → False |
| acc 头注自述 **M1 已知限制**：`AccConfiguration` 的 DataSource 仍是占位实现，容器内未接真实数据库，触库路径（注册/流水/绑定/`/acc/me`）都会明确失败。**该注释与 `perf/README.md`「ACC 走真实 MySQL 3307」口径冲突，实施前必须核实，不得直接采信** | `services/acc/deploy/Dockerfile` 头部注释 |
| 编排有三份，但**没有一份覆盖 9 个服务**：① `infra/docker-compose.yml` 只有依赖件 MySQL 8.0.35（宿主 3307）+ Redis 7（6379）+ adminer（optional profile，8089）；② `services/gateway/deploy/docker-compose.yml` 含 Redis + MariaDB + ACC + 网关双实例；③ `services/gateway/deploy/docker-compose.tls.yml` | 实测文件清单、`docs/design/10-部署与运维说明.md:13,25` |
| 单服务启动器只覆盖 **7 个 Java 服务**（gateway/prod/trade/profile/delivery/acc/cred）；assist/aicore 走手工 `uvicorn --port 8082/8083` | `scripts/run-service.mjs:27-65`、`docs/standards/06-环境搭建与本地运行.md:135,140` |
| 压测资产已有：`perf/acc-load-test.jmx`、`run-load.ps1`、`summarize-jtl.mjs`、`COVERAGE.md`、`report-template.md` | `perf/` 实测清单 |
| **Apache JMeter 5.6 本机未安装**：`jmeter` 命令不存在、`JMETER_HOME` 为空、常见安装路径为空；仓库不 vendor | 实测、`perf/README.md:56`（原文「用户自行下载；仓库不 vendor」） |
| JMeter 需装 jpgc-casutg 插件，否则计划启动即 `CannotResolveClassException` | `perf/README.md:74-84` |
| 已具备、无需下载：Java 17、Maven 3.9.16、MySQL Connector/J 9.2.0（`.m2`）、WireMock 3.9.1（`.m2`） | 实测 |
| 压测结果目前只落 JTL/HTML 文件，**没有任何入库表** | `perf/README.md` §5 归档清单 |
| 全域压测变更 `add-peak-hour-simulation` **0/23 项**（7 服务 + MySQL + Redis + 4 替身、约 10.5G 内存、约 54 万行） | `openspec/changes/add-peak-hour-simulation/tasks.md` |
| 本机 **内存 16GB**、C 盘**剩余 25GB** | 实测 `Win32_ComputerSystem.TotalPhysicalMemory`、`Get-PSDrive C` |
| 数据库**未种子化**：`cred.merchant` 0 条、`redblack` 计数 0；`acc.account` 仅 1 条且无可用登录号码；验证码图片缺失 | 架构师 W30/8.1 现场核实结论、`AI_DEV_LOG/2026-12-17.md` |
| 根目录**无** `成果/` 目录 | 实测 `Test-Path "成果"` → False |
| 门户索引把 8080/8085/8082/8083 标为 ACC/CRED/ASSIST/AICORE，网关接入 8 条路由 | `docs/README.md:40,54` |

结论：**能用的底子有（H5 构建脚本、JMeter 计划、服务启动器、MySQL/Redis 编排），缺的是四件**——① 老师能打开的 H5 产物与一键启动；② 演示环境种子与登录通道（否则「所有按钮都能用」一步都走不通）；③ 压测结果入库；④ 从库生成的可视化成果。

## 3. 范围

### 3.1 本变更范围内（M1）

| 编号 | 能力 | 落点 |
|---|---|---|
| R1 | 演示环境种子与演示登录通道 | MySQL 种子脚本 + ACC 演示通道；**只在本地/演示包生效，生产默认关闭** |
| R2 | H5 打包与一键启动 | `apps/miniprogram` H5 构建产物 + 启动脚本（起 MySQL/Redis/9 服务/静态站） |
| R3 | 全流程可点验收（按钮/接口清单逐条打勾） | H5 版 15 条路由、tabBar 全部入口、`src/request` 全部接口调用点 |
| R4 | 压测执行与**数据入库** | JMeter 全域轮次 + 新增 `perf_run` / `perf_metric` 表 + JTL 解析入库 |
| R5 | 可视化看板（单文件 HTML，读库导出） | `成果/01-可视化看板.html`，含 6 组图 |
| R6 | 成果目录与交付说明 | 根目录 `成果/`（§8 结构）+ `README.md`（三分钟看懂） |
| R7 | Docker 一键包（**可选**，用户选 ③ 的「可亲手点」那条路） | 9 个服务 Dockerfile + `compose` 编排 + 老师端启动脚本 |

### 3.2 本变更不做

- **不做微信真机交付**（用户 2026-12-17 选 Q2 ①）：小程序包不发给老师；微信开发者工具冒烟沿用 P0 `fix-miniprogram-uni-runtime` 8.1，不在本文重复立项。
- **不在老师机器上跑压测**（用户选 Q3 ②）：压测只在本机跑，老师拿结果与看板。
- **不改业务语义**：不加功能、不改推荐/交易/账户规则；除种子与交付物外不改业务代码（必要缺陷修复按缺陷台账单独走单）。
- **不做生产部署**：Docker 包定位是「本地演示一键起」，不是生产编排（无 TLS、无外网暴露、无高可用）。
- **不做在线实时看板**：看板是构建期从库里导出的静态 HTML，不带后台服务。

### 3.3 关键假设（随签字一并确认）

- A1 「老师能直接打开」= **浏览器打开 H5 版**；微信小程序包不属交付物（技术上不可双击直开）。
- A2 看板**不联网**：图表库内联进 HTML，断网可开，双击即看。
- A3 压测规模按 Q3 ② 的全域方案（7 服务 + 依赖件 + 4 替身），本机 16GB 内存按 §7.1 R-D2 处置（分轮跑）。
- A4 演示登录通道**不是后门**：开关默认关、仅在演示包中显式开启、每次使用留审计日志、生产配置 MUST NOT 携带。
- A5 交付包按 Q1 ③ 混合：`成果/` 主体零安装可看；Docker 包为可选附件，老师不想装也能完整看成果。
- A6 本文工作量粗估 **18–26 人日**（种子 2–3、H5+启动 3–4、全流程验收 3–4、压测入库 3–4、看板 2–3、Docker 包 8–12，可并行压缩至 3–4 周）；待架构师复核。

### 3.4 决策记录（用户原话）

| 编号 | 问题 | 用户答复（2026-12-17 19:29 原话） | 落地 |
|---|---|---|---|
| Q1 | 交付形态：① 零安装包 / ② Docker 一键包 / ③ 混合 | **`1.③`** | R2+R6 为主，R7 为可选附件（A5） |
| Q2 | 「所有按钮都能用」的验收对象：① H5 / ② 微信真机 | **`2.①`** | 验收对象是 H5（A1）；真机五项留在 P0 |
| Q3 | 压测呈现：① 老师机器可承受规模 / ② 全域只在我这跑 | **`3.②`** | 全域压测本机跑；数据仍入库 + 看板（R4/R5）；代价见 R-D2 |
| Q4 | `成果/` 目录结构 | **`4.可以，这样就行`** | 按 §8 冻结结构 |
| Q5 | 是否允许下载依赖 | **`同意下载这四项`**（JMeter 5.6 / jpgc-casutg 插件 / Docker Desktop / echarts） | 已在执行；下载清单与用途登记在 §9 |

## 4. 需求详述

### R1 演示环境种子与演示登录通道

MUST 提供可重复执行的种子脚本，覆盖：`cred.merchant` ≥ 8 条（含 ≥1 条有价目表）、红黑榜计数 ≥ 1 条可展示记录、`acc.account` ≥ 3 个可用测试号（含 ≥1 个已实名）。种子 MUST 幂等（重复执行不产生重复行，以唯一键或 `INSERT ... ON DUPLICATE KEY UPDATE` 实现）。

演示登录通道 MUST 满足：开关默认关（`DEMO_LOGIN_ENABLED=false`）；开启后仅接受种子脚本登记的固定号码；验证码走固定码旁路，MUST NOT 关闭生产环境的验证码校验；每次演示登录 MUST 写审计日志（`demo_login` 标记）。

MUST NOT 在种子中写入真实个人信息；测试号 MUST 使用保留段号码或明显的演示前缀。

验收：AC-01、AC-02、AC-17。

### R2 H5 打包与一键启动

MUST 能一条命令产出 H5 静态站（`build:h5`），产物 MUST 使用**相对路径**引用资源，使 `index.html` 可从任意目录双击打开（不得依赖绝对 `/` 前缀、不得依赖 CDN）。

MUST 提供一键启动脚本：依次起 MySQL(3307)、Redis(6379)、9 个服务(8080–8088)、H5 静态站，并对每个服务做健康检查（全部通过才打印「可以验收」）。脚本 MUST 幂等（重复执行不重复起进程）且 MUST 有停止脚本。

MUST 说明并处理跨域：H5 站与网关不同源时，走网关 CORS 白名单或本地反向代理，MUST NOT 靠关闭浏览器安全策略解决。

验收：AC-03、AC-04、AC-15。

### R3 全流程可点验收（按钮/接口清单）

MUST 产出机器可生成的清单：从 `pages.json` 的 15 条路由与 `src/request` 全部接口调用点静态提取「页面 × 交互项 × 接口」三元组，落 `成果/03-测试截图/inventory.md`。

清单 MUST 覆盖提取结果 100%，MUST NOT 人工删减条目；凡预期为 4xx 的业务分支（如未登录访问订单）MUST 在清单中标注「预期码」与理由，除此之外 MUST NOT 出现 4xx/5xx。

八条主线 MUST 逐条留证（截图 + 接口日志）：登录 → 首页 → 一店一档（商户详情 + 价目表）→ 下单 → 订单列表/详情 → 红黑榜 → 我的 → AI 助手（对话 + 推荐卡）→ 商户 OCR（上传 + 识别结果）。

AI 助手线 MUST 覆盖 `/assist/chat`、`/assist/recommend` 与动作帧三类调用；商户 OCR 线 MUST 覆盖 `/aicore/ocr`、`/aicore/ocr/uploads`。两条线在本机演示环境 MUST 走 `aicore` 的 `mock` 通道（`dev/test` 允许，`prod` 拒绝），真实云通道不作为交付验收对象。

验收：AC-05、AC-06、AC-15。

### R4 压测执行与数据入库

MUST 新增入库表（名字可定，语义不得减）：`perf_run`（轮次：场景名、开始/结束时间、并发、时长、目标环境、结论）与 `perf_metric`（采样点：轮次外键、时间戳、事务/接口名、样本数、平均、P50/P90/P95/P99、最小、最大、错误数、错误率、TPS）。表 MUST 通过既有的迁移机制建（Java 服务侧 Flyway；Python 服务侧按其既有迁移方式），MUST NOT 靠手工建表交付。

MUST 提供 JTL → 入库的解析器，可与既有 `perf/scripts/summarize-jtl.mjs` 复用；入库 MUST 幂等（同一轮次重复导入不产生重复行）。

压测 MUST 由 JMeter CLI 执行（MUST NOT 用 GUI 跑正式轮次），并按全域方案覆盖 7 服务 + 依赖件 + 4 替身。结果 MUST 同时保留：入库表 + JTL 原始文件 + JMeter HTML Dashboard。

验收：AC-07、AC-08、AC-09、AC-16。

### R5 可视化看板

MUST 产出单文件 HTML（`成果/01-可视化看板.html`），图表库内联，**断网可开、双击可开**，体积 ≤ 8MB，MUST NOT 发起任何外部网络请求。

MUST 至少含 6 组图：① 并发-响应时间曲线（P50/P95/P99）；② TPS 曲线；③ 错误率曲线；④ 接口 P95 排名（横向条形）；⑤ 事务耗时分布（直方图或箱线）；⑥ 成功率/错误类型占比（饼或堆叠）。

看板数据 MUST 来自数据库导出（构建时 `SELECT` → 内联 JSON），MUST NOT 手填数字；每张图的取数 SQL MUST 写进 `成果/02-压测报告.md` 附录，供任何人复核。

验收：AC-10、AC-11、AC-12。

### R6 成果目录与交付说明

MUST 按 §8 冻结结构产出根目录 `成果/`，MUST 有 `README.md` 说明「三分钟怎么看」（打开哪个文件、每个目录是什么、看板怎么读）。MUST 附一份「环境与复现说明」，写明跑这套东西需要的机器规格与命令。

`成果/` MUST NOT 含密钥、令牌、真实手机号、数据库口令；演示用口令 MUST 在 README 中标注「仅演示」。

验收：AC-12、AC-14。

### R7 Docker 一键包（可选附件）

现状是 **2 个已有、7 个待补**：`acc`、`gateway` 已有 Dockerfile 可作模板（同为多阶段 + `eclipse-temurin:17-jre` + healthcheck），但范式不同——`gateway` 产物是 fat jar，`acc` 走 `classes + lib` 的 classpath 方式。新补的 7 个 MUST 按各自 pom 是否接 `spring-boot-maven-plugin` 选范式，MUST NOT 一律照抄 acc。

R7 动工第一步 MUST 先修 `acc` 的 Dockerfile（删除对不存在的 `services/civic/pom.xml` 的 COPY 或补该模块），并实测两个既有镜像能否 `docker build` 成功，结论写进实施记录。MUST NOT 把「已有 Dockerfile」当成「已有可用镜像」。

随后 MUST 为其余 7 个服务各产 Dockerfile（多阶段构建，产物不含源码与构建缓存），并提供**一份统一 `compose`**（依赖件 + 9 服务 + H5 静态站），MUST 有 healthcheck 与启动顺序（依赖先起）。既有三份编排可作参照，MUST NOT 直接交付其中任一份当终态。

老师端 MUST 只需装 Docker Desktop 并双击一个启动脚本；MUST 在 README 写明最低机器规格与镜像总大小。

镜像 MUST NOT 内置种子数据以外的真实数据；演示口令 MUST 显式写在 compose 的演示 profile 中。

验收：AC-13、AC-14。

## 5. 明确不做（红线级否决）

| 方案 | 否决理由 |
|---|---|
| 把微信小程序包直接交给老师「双击打开」 | 技术不可行：需开发者工具 + AppID + 体验成员；交付即失败 |
| 为让演示跑通而关闭生产验证码/鉴权 | 安全红线；演示通道必须开关默认关且留痕 |
| 看板用 CDN 引用图表库 | 老师机器可能断网/内网；断网打不开等于没交付 |
| 手填压测数字进报告或看板 | 无法复核；MUST 由库导出，SQL 附录可查 |
| 用 GUI 跑正式压测轮次 | 监听器失真，P95 不可信（`perf/README.md:118-119` 已定档） |
| 为交付包改业务逻辑或放宽验收标准 | 交作业不得动产品语义；缺陷按台账单独走单 |
| 把「所有按钮都能用」解释成「常用路径能走」 | 用户原话是全部按钮与接口；口径不得缩小 |

## 6. 验收标准（逐条可判定）

| 编号 | 判定内容 | 判定方式 |
|---|---|---|
| AC-01 | 种子脚本幂等且可重复：执行两次后 `cred.merchant` ≥ 8、`acc.account` 可用测试号 ≥ 3，行数不变 | 连续执行两次，比对 `SELECT COUNT(*)`；`git diff` 无数据文件残留 |
| AC-02 | 演示登录可拿到有效令牌：3 个测试号各登录一次，均返回 200 且拿到可访问 `/acc/profile` 的 token | 登录脚本 + 受保护接口 200 |
| AC-03 | H5 构建成功且产物完整：`build:h5` 退出码 0，产物含 `index.html` 与资源目录，无绝对路径引用 | 构建退出码 + 产物内 `grep -c 'src="/'` 为 0 |
| AC-04 | 零安装可打开：断网状态下双击产物 `index.html`，首屏渲染成功、无 404、无白屏 | 断网 + devtools Network 面板全 200/无失败请求 + 截图 |
| AC-05 | 按钮/接口清单覆盖 100%：清单行数 = 静态提取条目数，每条有实测结果，除标注的预期业务码外无 4xx/5xx | 生成脚本输出条数 vs 清单行数；逐条结果统计 |
| AC-06 | 八条主线全通：登录→首页→一店一档→下单→订单→红黑榜→我的→AI 助手（对话+推荐卡）→商户 OCR（上传+结果），逐条截图 + 接口日志齐全；AI 两条线走 `aicore` mock 通道 | 按清单逐条走查，缺一条即不通过；AI 两项须在 Network 面板看到 `/assist/chat`、`/assist/recommend`、`/aicore/ocr` 实际请求 |
| AC-07 | 压测数据入库：`perf_run` 行数 = 实际压测轮次；`perf_metric` 行数 = JTL 采样点数（误差 ≤1%） | `SELECT COUNT(*)` 与 JTL 行数比对 |
| AC-08 | 全域压测跑完且有报告：覆盖 7 服务 + 4 替身，P50/P90/P95/P99、错误率、TPS 齐全；错误率 ≤1%（业务预期 4xx 除外） | JMeter HTML Dashboard + 入库表 |
| AC-09 | 库与报告一致：随机抽 5 个指标（含 P95、错误率、TPS）与 JMeter 报告同值（误差 ≤0.5%） | 抽样比对，差异逐条记录 |
| AC-10 | 看板单文件离线可开：体积 ≤8MB，断网双击可开，devtools Network 无外部请求 | 断网实测 + 体积统计 + 请求面板 |
| AC-11 | 图表与库一致：6 组图各抽 1 个数据点与库中数值比对一致；取数 SQL 在报告附录可查 | 抽样比对 + SQL 复核 |
| AC-12 | 成果结构齐全：`成果/` 按 §8 六项 + README 齐全，README 三分钟能看懂（他人按 README 独立打开成功） | 目录树核对 + 一名非项目成员照 README 操作成功 |
| AC-13 | Docker 一键包可用：`compose up` 后 9 服务 healthcheck 全绿，浏览器走通八条主线 | `compose ps` 状态 + 全流程走查 |
| AC-14 | 可复现：干净 clone + `成果/06-启动包` 能重建（种子、压测、看板生成脚本全部入库） | 干净目录按 README 重建一次 |
| AC-15 | H5 与微信开发者工具行为一致：八条主线两端结果一致；差异项 MUST 在清单登记并说明原因 | 两端对照表 |
| AC-16 | 不污染业务：`git diff` 中业务代码（交易/账户/推荐规则）零改动，改动仅限种子、交付物、压测与看板 | `git diff --stat` 审查 + 评审签字 |
| AC-17 | 演示通道安全：开关默认关；生产配置文件中 `DEMO_LOGIN_ENABLED` 不存在或为 false；每次演示登录有审计日志 | 配置检索 + 审计表查询 |

### 6.1 AC-04 口径澄清（2026-12-18 19:14，用户选择 A）

用户在 A/B 两案中明确回复「A」，据此只澄清 AC-04 的**判定方法**，§6 表格原文不改写、判定内容不降：

- **判定内容不变**：断网状态下双击产物 `index.html`，首屏 MUST 渲染成功，MUST NOT 出现静态资源 404、MUST NOT 白屏。
- **方法列口径**：断网时页面按设计发起的后端业务请求（`/api/v1/**`）**失败属预期**，不计为「失败请求」缺陷；判据改为下列五条同时成立：
  1. 静态资源（HTML/JS/CSS/字体/图片）请求全部成功，且 404 计数为 0；
  2. 无被拒预检：OPTIONS 返回 4xx 或被浏览器拦截的计数为 0；
  3. 无 CORS 失败：控制台无 CORS 错误、页面未捕获到 CORS 异常；
  4. 无未捕获运行时异常：`noRuntimeExceptions=true`、未处理 Promise 拒绝计数为 0；
  5. 有可见错误态与重试入口，不得白屏或静默失败。
- **断网方式**：允许用 CDP `Network.emulateNetworkConditions({offline:true})` 或指向不可达代理做**等价验证**；证据 MUST 写明「等价验证、非人工双击、非物理断网」。截图只作留存证据，因本团队在册模型均不接受图像输入，MUST NOT 写「截图已目视核对」，证据面为 JSON/文本断言。
- **不适用本条口径的条目**：AC-03（产物相对路径）、AC-10（看板零外部请求）按原文判定。
- 本条只澄清 AC-04 方法列，不改变 17 条 AC 的数量与其余判据；B 案（按字面「Network 零失败」改实现）未采纳。

## 7. 依赖与缺口

| 缺口 | 归属 | 状态 |
|---|---|---|
| 演示种子与登录通道 | 后端（ACC/CRED）+ 测试 | **未做**，是本变更 R1 的主体 |
| H5 构建产物 | 小程序端 | **未构建**；受 P0 `fix-miniprogram-uni-runtime` 合入前置约束（不得在 P0 合入前改该目录） |
| 9 服务容器化（Dockerfile） | 架构师 + 后端 | **2 个已有（acc 构建会失败、gateway 可用），7 个待补**，且需一份统一 compose；是本变更 R7 的主体 |
| 压测入库表 | 后端（选一个服务承载，建议 gateway 或独立 `perf` schema） | **未做** |
| 全域压测变更 | `add-peak-hour-simulation` | **0/23 项**，总经理排 P2 最后 |
| JMeter 5.6 | 本机环境 | **已下载、已解压、已跑通**（见 §9），SHA512 校验一致 |
| `PreciseThroughputTimer` | JMeter **核心自带**（非插件） | 已实测可用（§9.1），**不需要装插件** |
| echarts | 看板构建期依赖 | **已下载**（见 §9） |
| Docker Desktop | 本机环境 | **本机已装**（客户端 29.10.1），引擎未起（R-D7），无需下载 |

### 7.1 风险登记

- **R-D1 磁盘不足（高）**：C 盘剩余 **25GB**；Docker 镜像（9 服务基础镜像 + 构建缓存通常翻倍）+ 压测数据 + 成果包预计需 **30–40GB**。处置：先清理磁盘或扩盘；若无法扩容，Q1 ③ 的 Docker 部分降级为 ①（只交零安装成果），**降级须重新走用户签字**。
- **R-D2 内存紧张（中）**：本机 16GB vs 全域方案约 10.5GB。处置：分轮跑（先核心链路、再全域），或时长 20 分钟缩到 10 分钟；仍 OOM 则记录实际内存上限并据实缩小规模，**但 MUST NOT 把缩小后的结果当作全域结论**。
- **R-D3 演示通道被误用于生产（高）**：开关默认关 + 生产配置检索为证（AC-17）；演示口令只在 `成果/` 内出现。
- **R-D4 排期依赖 P0（中）**：`apps/miniprogram/` 在 P0 合入前不改；H5 构建属该目录，故 R2 必须在 P0 之后启动。
- **R-D5 验收口径风险（中）**：「所有按钮都能用」若在实施中被解释为「主流程能走」，等于缩小范围。处置：AC-05 以静态提取条数为准，任何人不得删减清单条目。
- **R-D6 既有 Dockerfile 不可信（高）**：`acc` 的 Dockerfile 引用了不存在的 `services/civic/pom.xml`，按现状构建必失败；头注还声明「ACC 的 DataSource 是占位实现、容器内触库路径都会失败」，与 `perf/README.md` 的真实 MySQL 口径冲突。处置：R7 第一步 MUST 先实测两个既有镜像 `docker build`，结论写进实施记录；MUST NOT 把「已有 Dockerfile」当成「已有可交付镜像」。
- **R-D7 Docker 引擎不可用（高）**：客户端已装（29.10.1），但 `docker info` 报 `permission denied ... dockerDesktopLinuxEngine`，`wsl -l -v` 报 `Wsl/E_ACCESS_DENIED`。即**当前会话无权限驱动容器引擎**。处置：R7 开工前需用户启动 Docker Desktop 并以有权限的会话执行；若引擎始终不可用，AC-13（Docker 一键包可用）无法验证，R7 只能交付「文件齐备、未实测」，**此状态 MUST 在交付说明中如实标注，不得写成「已验证」**。

## 8. `成果/` 目录结构（Q4 已冻结）

```
成果/
├─ README.md                      # 三分钟看懂：打开哪个文件、每个目录是什么
├─ 01-可视化看板.html              # 单文件，断网双击即开，6 组图
├─ 02-压测报告.md                  # 结论 + 指标 + 附录（每张图的取数 SQL）
│  └─ 02-原始数据/                 # JTL、HTML Dashboard、导出 CSV
├─ 03-测试截图/                    # 八条主线截图 + inventory.md（按钮/接口清单）
├─ 04-演示录屏/                    # 全流程录屏（系统自带录屏工具即可）
├─ 05-需求与设计文档/               # 本 PRD + openspec 四件套
└─ 06-启动包/                      # 启动/停止脚本、种子脚本、Docker compose（若 R7）
```

## 9. 下载清单与用途（用户 2026-12-17「同意下载这四项」）

| 依赖 | 用途 | 体积 | 落地位置 | 现状（2026-12-17 19:45 实测） |
|---|---|---|---|---|
| Apache JMeter 5.6 | 压测执行 | 89.96MB | `.tmp\tools\jmeter\apache-jmeter-5.6\` | **已完成**；SHA512 `c9887eb8…59e` 与 Apache 公布值**一致** |
| jmeter-plugins-manager 2.0 + cmdrunner 2.3 | 插件安装器 | 0.44MB + 10KB | JMeter `lib/ext/`、`lib/` | 已就位，但**本机跑不通**（见 §9.1），实际不需要 |
| jpgc-casutg 3.1.1（Custom Thread Groups） | 并发/阶梯/到达率线程组，**非交付必需** | 72KB | JMeter `lib/ext/` | 已手工放入；**它不提供 `PreciseThroughputTimer`**（见 §9.1） |
| echarts 5.5.1 | 看板图表库（内联进 HTML） | 0.98MB | `.tmp\downloads\echarts.min.js` | **已完成** |
| MySQL Connector/J 9.2.0 | JMeter JDBC 取样 | 已在本机 | 已复制到 JMeter `lib/`（**不是 `lib/ext/`**，按 `perf/README.md:118-119`） | **已完成** |
| Docker Desktop | 构建 9 服务镜像（R7） | — | — | **无需下载**：本机已装客户端 **29.10.1**（`%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe`）；但引擎未连通（`docker info` → `permission denied ... npipe:////./pipe/dockerDesktopLinuxEngine`），实施时需先启动 Docker Desktop。591MB 安装包下载已中止 |

已具备无需下载：Java 17、Maven 3.9.16、MySQL Connector/J 9.2.0、WireMock 3.9.1。

**下载源实测（供后续复现）**：`dlcdn.apache.org` 已不含 5.6（HTTP 404）；`archive.apache.org` 仅 ~20KB/s（94MB 需 2.6 小时，已弃用）；`mirrors.huaweicloud.com` **8.6MB/s**（2.2 秒完成）。npm 资源走 `registry.npmmirror.com`（937KB/s）。`desktop.docker.com` 在本机 `ECONNRESET` 与 `HTTP` 均不通，恰好也不需要。

### 9.1 `PreciseThroughputTimer` 来源更正（**推翻 `perf/README.md` 的结论**）

`perf/README.md:52`、`:74`、`:579` 与 `perf/acc-load-test.jmx:369` 的注释都称该计时器由 `jpgc-casutg` 插件提供、不装会报 `CannotResolveClassException`。**实测与源码均证明此说法错误**：

- 该类属于 JMeter **核心**：`org/apache/jmeter/timers/poissonarrivals/PreciseThroughputTimer.class` 就在 `lib/ext/ApacheJMeter_components.jar` 内（同包还有 `BeanInfo` 与 `_zh_CN` 资源）。
- 逐个扫描 `jpgc-casutg` 3.1.1 / 2.8 / 2.6、`jmeter-plugins-cmn-jmeter` 0.7 与 0.8、`jmeter-plugins-tst` 2.2 / 2.3，**均不含** `PreciseThroughputTimer`；`jpgc-casutg` 提供的只有 `ConcurrencyThreadGroup`、`ArrivalsThreadGroup` 等线程组。
- 冒烟实测：用只含 `PreciseThroughputTimer` 的最小计划跑 `jmeter -n -t`，**EXIT=0**，`jmeter.log` 中 **零** `CannotResolveClassException`；`summary` 行正常输出。

结论：`perf/acc-load-test.jmx` **无需改动**（JMX 标签 `testclass="PreciseThroughputTimer"` 按短类名解析，指向核心类）；`perf/README.md` 上述三处 MUST 在实施阶段更正，AC-07/AC-08 的验收链条不因此减项。

另记一条环境事实：插件管理器 CLI 在本机**不可用**——三个 jar 均下载成功，但卡在 `Starting JMeter Plugins modifications` 后 `exit 1`，伴生 `Windows RegCreateKeyEx(...) error code 5`（当前会话不能写 `Software\JavaSoft\Prefs`）。故插件一律改为手工放入 `lib/ext`，与插件管理器效果等价；此项 MUST NOT 阻塞交付。

**R-D6（补记，2026-12-17 实测；编号沿用 §7.1）** `services/acc/deploy/Dockerfile:11-13` 的头注仍称“AccConfiguration 的 DataSource 仍是占位实现，容器内未接真实数据库，注册/流水/绑定//acc/me 都会明确失败”，与 `perf/README.md` 的压测口径冲突：

- `perf/README.md:125`：只有 `ACC_DB_URL` 为空才是占位数据源；`perf/README.md:282` 的压测启动口径注入 `jdbc:mariadb://127.0.0.1:3307/acc?...`（§3.3 手工启动 ACC）。
- 代码 `services/acc/src/main/java/com/msz/acc/config/AccConfiguration.java:166-179`：`acc.db-url` 为空才返回 `PlaceholderDataSource`，非空返回真实连接池并由 Flyway 建表。`services/acc/deploy/Dockerfile` 未设置 `ACC_DB_URL`，因此按该 Dockerfile 默认启动时，注册/登录/流水/绑定/`/acc/me` 等触库路径会明确失败；但注入 `ACC_DB_URL` 后容器内同样走真实库。即“容器没有真实 DataSource”只对默认启动成立，不是镜像代码限制。
- 结论：压测按 README §3.3 手工启动（已注入 `ACC_DB_URL`）时不会因占位失败；按 Dockerfile 默认启动时触库路径会明确失败，不能据此判压测通过。R7 交付前 MUST 更正 `services/acc/deploy/Dockerfile:11-13` 头注，并在启动脚本/编排中显式说明 `ACC_DB_URL` 为空/非空两种形态；本任务只登记，不改 Dockerfile。

**1.3 依赖锁定（2026-12-17 复核）**

- **JMeter 5.6**：安装包 `.tmp/downloads/apache-jmeter-5.6.zip`（94,329,380 字节）；`certutil -hashfile .tmp/downloads/apache-jmeter-5.6.zip SHA512` 重算值为 `c9887eb821ae7381b8d1f90aca93560bb6c8c5294ad7e9c615dbed0e2bd5556afdb68134a63c9aa07f4a54d07fb6281930a68f98e1f9359a79af70d99ccbe59e`，与同目录 `.sha512` 文件一致；解压目录 `.tmp/tools/jmeter/apache-jmeter-5.6`；最小 PTT 计划冒烟 `EXIT=0`、`jmeter.log` 无 `CannotResolveClassException`。
- **echarts 5.5.1**：`.tmp/downloads/echarts.min.js`，1,030,855 字节；文件尾含 `t.version="5.5.1"`；SHA512 为 `45a6ad53acd80a34c8c86c2b055b14cef6e4a59abf102c5ada862843ed7aaa1403097f71414100b26e37ee7ffa4cd4deb3de1f94753872bfaeafdf4528ce55a2`。
- **Docker**：客户端 `docker --version` → `Docker version 29.10.1, build c48360f`；引擎 `docker info --format '{{.ServerVersion}} {{.OperatingSystem}}'` → `29.10.1 Docker Desktop`（EXIT=0）；`docker compose version` → `Docker Compose version v5.8.1`。

## 10. 自检

- [x] 每条需求都有对应验收编号（R1→AC-01/02/17；R2→AC-03/04/15；R3→AC-05/06/15；R4→AC-07/08/09/16；R5→AC-10/11/12；R6→AC-12/14；R7→AC-13/14）
- [x] 每条验收标准都有可执行判定方式（命令、SQL、面板、抽样比对）
- [x] 事实均带路径与行号，未凭记忆
- [x] 范围外的四类（真机交付、老师机器压测、业务改动、生产部署）已显式排除
- [x] 四项用户拍板已落成决策记录（§3.4），未自行解释扩大
- [x] 风险登记覆盖本机可验证的两个硬约束（磁盘、内存）
- [x] 与 33 号文档的边界已写明（推荐功能归 33，交付形态归本文）

## 11. 变更记录

| # | 日期 | 变更 | 备注 |
|---|---|---|---|
| 1 | 2026-12-17 | 初稿 | 依据用户 Q1 ③ / Q2 ① / Q3 ② / Q4 同意；含 17 条验收标准；待签字 |
| 2 | 2026-12-17 | 更正 Dockerfile 事实 | 原「一个 Dockerfile 都没有」作废，改为「2 个已有（acc 引用了不存在的 `services/civic` 必失败、gateway 可用）、7 个待补、三份编排无一致命覆盖」；新增 R-D6 风险与 R7 动工前置步骤 |
| 3 | 2026-12-17 | 更正压测计时器来源 | 新增 §9.1：`PreciseThroughputTimer` 属 JMeter 核心（`ApacheJMeter_components.jar`），**不需要 jpgc-casutg 插件**；`perf/README.md:52/74/579` 的「必须装插件」结论作废，列入实施阶段待修；已用 `jmeter -n` 冒烟证明 EXIT=0、无 `CannotResolveClassException` |
| 4 | 2026-12-17 | 补齐依赖实测状态与新增风险 | §7 依赖表、§9 下载表改为实测口径（JMeter 已解压跑通、SHA512 一致；Docker Desktop 本机已装 29.10.1 无需下载，591MB 下载已中止）；新增 R-D7（`docker info` 权限拒绝、`wsl -l -v` E_ACCESS_DENIED，R7 未实测不得写「已验证」） |
| 5 | 2026-12-17 20:13 | **需求签字** | 用户原话「PRD 34 需求签字，17 条验收标准按原文通过」，17 条 AC 全数按 §6 原文通过，无修改；状态行已由「尚未签字」改为「已签字」；签字后交总经理排优先级 |
| 6 | 2026-12-17 20:19 | **AC-06 由六条主线扩为八条主线** | 用户原话「A」。新增「AI 助手（对话 + 推荐卡）」与「商户 OCR（上传 + 识别结果）」两条，同步改 R3 正文、AC-06 / AC-13 / AC-15、§8 成果树注释；并写明两条线本机走 `aicore` 的 `mock` 通道（`dev`/`test` 允许、`prod` 拒绝），真实云通道不作为交付验收对象。AC 条数仍为 17 条，仅 AC-06 / AC-13 / AC-15 的覆盖范围扩大 |
| 7 | 2026-12-18 19:14 | **AC-04 口径澄清（用户选 A，不降判定内容）** | 用户原话「A」。断网下业务请求失败属预期，方法列判据改为五条同时成立：静态资源全成功且无 404、无被拒预检、无 CORS 失败、无未捕获运行时异常、错误态与重试入口可见；`index.html` 首屏成功、无 404、无白屏的判定内容不变。允许 CDP/不可达代理做等价验证，证据须写明「非人工双击、非物理断网」，截图不作目视核对依据。AC-03 / AC-10 不适用本条口径。落地位置：本文件 §6.1 |
