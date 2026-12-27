# Design

## Context

动机见 `proposal.md`「Why」，需求与验收见 `docs/requirements/34-交付打包与压测可视化需求.md`。以下是本设计依赖的当前状态，均为本轮实测：

- 数据归属按「库-per-服务」：`cred` / `delivery` / `prod` / `trade` 各自独立库；`acc` 数据源仍为占位实现；`profile` 间接持有；`gateway`、`assist`、`aicore` **完全没有** JDBC 依赖。Flyway 只在 `acc` / `cred` / `delivery` / `prod` / `profile` / `trade` 六个服务存在，根 `pom.xml` 统一 `flyway.version=10.20.1`。
- `openspec/config.yaml` 事实优先级第 4 项指向的 `docs/design/微服务边界与职责基准.md` **在仓库中不存在**（`docs/design/` 实际只有 05、10、12、13 四份）。本设计的数据归属依据改为「库-per-服务现状 + 各服务 `docs/er.md`」，并已登记为待补文档。
- 小程序端 `apps/miniprogram/package.json` 有 `build:h5`（`uni build`），`vite.config.js` **未设 `base`**，产物内资源为绝对 `/` 前缀，双击即白屏。
- 压测侧已有 `perf/scripts/lib/jtl.mjs`（`readJtl` / `percentile`）与 `summarize-jtl.mjs`（产出 `summary.json` / `summary.md` / 覆盖率表），但**没有** p90、最小值、最大值、分桶时序，也**没有任何入库能力**。
- 本机无 MySQL 客户端驱动：workspace 无 `mysql2` 依赖，`node_modules/mysql2` 不存在。
- Docker Desktop 客户端 29.10.1 已装，但引擎不可驱动（`permission denied ... npipe:////./pipe/dockerDesktopLinuxEngine`，`wsl -l -v` 亦被拒）；`services/acc/deploy/Dockerfile` 因 `COPY services/civic/pom.xml` 而必失败（该目录不存在）。
- 既有能力 `delivery-baseline` 管的是「仓库在干净环境可复现跑通」，本设计管的是「打成一包交出去 + 压测数据可复核」，二者不重叠也不互相替代。

## Goals / Non-Goals

**Goals:**

- 老师拿到 `成果/` 后**不装任何东西**就能看到全部结论：断网双击看板、双击 H5 走八条主线。
- 演示环境可重复：种子幂等、演示登录通道有开关且默认关、有审计。
- 压测数据可复核：轮次与采样点进库，看板每个数字都能追到一条 `SELECT`。
- 交付形态不依赖开发机：一条启动脚本起全套，容器包作为可选附件。
- 一切「已验证」都有本次执行的命令与输出，未验证的如实标注。

**Non-Goals:**

- 不改交易、账户、推荐规则的业务判定（AC-16）；不新增业务功能。
- 不在本机做容量结论：16GB 内存跑 9 服务 + MySQL + Redis + JMeter，只出「本机规模」数据，报告须标注。
- 不做微信真机验收（Q2 已定 H5 为验收对象）；不做在线看板服务（看板是静态文件）。
- 不引入新的关系库引擎（红线「不引入其他关系库引擎」），看板不依赖任何 CDN。
- 不修改 `delivery-baseline` 的既有 Requirement。

## Decisions

**D1 成果目录由生成脚本产出，不手写。**
`成果/` 按 PRD §8 冻结：`01`–`06` 六项 + 根 `README.md`。所有能机器生成的（看板、报告、清单、种子、启动脚本）由脚本产出，只有截图与录屏是人工放入。
备选：手工整理目录 —— 无法在干净 clone 上复现（AC-14 直接失败），否决。

**D2 H5 用相对 base，一次构建期解决。**
在 `apps/miniprogram/vite.config.js` 增加 `base: './'`，使产物以相对路径引用资源；不改任何业务源码。
备选：① 构建后正则改写产物路径 —— 依赖产物内部结构，升级 uni-app 即碎，否决；② 用绝对路径 + 本地静态站 —— 双击即白屏，违背 AC-04，否决。该决策必须在 P0 `fix-miniprogram-uni-runtime` 合入后执行（该目录在 P0 前冻结）。

**D3 演示登录通道放在 `acc`，开关 + 审计。**
新增独立开关（默认 `false`），开启时接受以演示账号标识换取令牌的通道；令牌仍走既有签发与吊销链路，审计记录账号、时间与来源，不落明文口令。种子脚本插入演示账号与八条主线所需数据。
备选：① 写死一个万能验证码 —— 会污染生产验证码校验路径，且容易被误带到生产，否决；② 演示环境直接关闭验证码与鉴权 —— 违反 AC-17，否决；③ 在网关做旁路 —— 绕过 `acc` 的会话族与吊销语义，否决。

**D4 压测数据落独立库 `perf`，由 `gateway` 承载迁移与只读查询。**
`gateway` 是压测流量的入口，perf 数据与其同生命周期，且它当前没有任何业务表，加两张表不产生归属冲突；根 `pom.xml` 已统一管理 Flyway 版本，直接复用。`gateway` 现有迁移目录不存在，故为 `V1` 起。
备选：① 新建 `services/perf` —— 多一个常驻 JVM（约 300MB）与一个镜像，16GB 机器上压测时内存不够，且交付面变大，否决；② 挂 `trade` 或 `prod` —— 会把运维数据混进业务库，违背库-per-服务，且业务方备份/回滚粒度被污染，否决；③ 手工建表 —— 违背需求「通过既有迁移机制建表」，干净环境无法自动复现，否决；④ 用 Flyway 容器跑迁移 —— 需要额外镜像，离线交付不成立，否决。
**必须缓解的风险**：给网关加数据源会让单一入口在 DB 不可用时启动失败。取值：连接池 `initialization-fail-timeout=-1`（懒带起，DB 不可用不阻断启动）、`spring.flyway.connect-retries` 有限重试、编排中 `depends_on` 依赖健康后再起网关；并安排一条**真实验证**：断开 MySQL 后网关其余路由仍返回 200，只有 perf 接口 503。验证不通过则该决策退回「新建 `services/perf`」。

**D5 JTL 解析用 Node 复用既有库，产出幂等 SQL，不引入 Node 数据库驱动。**
新增 `perf/scripts/load-perf-run.mjs`：复用 `perf/scripts/lib/jtl.mjs` 的 `readJtl` / `percentile`，按「label × 1 分钟时间桶」聚合出样本数、平均值、P50/P90/P95/P99、最小/最大、错误数、错误率、TPS，生成带唯一键与 `ON DUPLICATE KEY UPDATE` 的 `.sql` 文件，由 MySQL 客户端执行一次。幂等由唯一键保证，SQL 与 JTL 一并留在 `成果/02-原始数据/`。
备选：① 装 `mysql2` 直连 —— 新增运行时依赖且口令进进程环境，否决；② 写 HTTP 导入接口 —— 服务端要解析 JTL，破坏「网关只做读」的边界，否决；③ 用 Java 重写解析器 —— 与既有 Node 工具重复，工作量翻倍，否决；④ 直接 `LOAD DATA` —— 幂等与口径控制更麻烦，否决。

**D6 看板在构建期从库导出，单文件内联。**
`perf/scripts/build-dashboard.mjs` 执行固定 `SELECT`（每图一条），把结果以 JSON 内联进模板，echarts 5.5.1 内联，输出 `成果/01-可视化看板.html`（≤ 8MB、零外部请求）。取数 SQL 同时写入报告附录。
备选：① 看板运行时 `fetch` 接口 —— 断网即空，否决；② CDN 引 echarts —— AC-10 明确禁止外部请求，否决；③ 手工把数字贴进 HTML —— AC-11 要求可追溯，否决。

**D7 容器包：修 2 份、补 7 份、统一一份编排。**
`services/acc/deploy/Dockerfile` 去掉 `services/civic` 的 COPY；`prod` / `trade` / `profile` / `delivery` / `cred` / `assist` / `aicore` 各补多阶段 Dockerfile；编排落在 `infra/` 下新文件（依赖 + 9 服务 + H5 静态站 + healthcheck + 启动顺序）。既有三份编排（`infra/docker-compose.yml`、`services/gateway/deploy/docker-compose.yml`、`docker-compose.tls.yml`）只作参照，不直接交付。
备选：直接交付既有编排 —— 分散、版本不一致、缺 7 个镜像，PRD 已明确否决。

**D8 未实测一律标注。**
容器引擎本机不可驱动时，容器包按「文件齐备、未实测」记入 README 与本变更 tasks；`acc` 的 `DataSource` 占位语义与压测 README 中「ACC 走真实 MySQL」的冲突按代码事实登记（R-D6），不写「已验证」。

**D9 H5 跨域走网关 CORS 白名单；演示登录用独立 compose override 显式开启。**
3.3 选型「CORS 白名单」：在 `services/gateway/src/main/resources/application.yml` 的 `spring.cloud.gateway.server.webflux.globalcors` 显式列出来源（默认 `http://127.0.0.1:5173`、`http://localhost:5173`，可用 `GATEWAY_CORS_ALLOWED_ORIGINS` 覆盖，不用 `*`），只列 api-client 实际发送的请求头；预检 `OPTIONS` 由网关按白名单应答，不进入业务服务，带令牌的真实请求仍经网关鉴权，网关仍是唯一鉴权点；不改 H5 与业务 Java 代码。备选：本地反向代理（在 `serve-h5.mjs`/nginx 加 `/api` 转发，并把 H5 接口基址改为同源相对路径）——要改 H5 运行期配置与交付静态服务器，跨 3.1/3.2 范围，且本机与容器两套都要维护，否决。
演示 profile：固定演示码与号码只写进 `成果/06-启动包/docker-compose.demo.yml`（文件内标注「仅演示」），以第二份 `-f` 显式 opt-in；基础编排 `infra/docker-compose.handover.yml` 保持 `DEMO_LOGIN_ENABLED=false` 默认 + `DEMO_LOGIN_CODE`/`DEMO_LOGIN_MOBILES` 空值，由环境变量注入。备选：写进基础编排或 `成果/README.md`——会让默认启动或交付文档带上固定口令，违背 #W98 裁决，否决。

## Risks / Trade-offs

- **网关新增数据源可能拖垮入口** → 懒加载 + 有限重试 + 编排顺序 + 「断库后其余路由仍 200」的真实验证；不通过则退回独立服务方案。
- **H5 构建受 P0 阻塞** → 排在 `fix-miniprogram-uni-runtime` 合入之后；本轮只写任务不抢改 `apps/miniprogram/`。
- **内存与磁盘双紧**（16GB / C 盘 25GB）→ 压测按场景单轮、缩小并发，报告标注「缩减规模」；容器包镜像若超磁盘，按 PRD R-D1 降级回零安装包并重新走用户签字。
- **容器引擎不可用** → 容器包标未实测；零安装包与看板不受影响。
- **JTL 口径与 JMeter HTML 报告不一致**（429 与冒烟单列、失败率不含 429）→ 沿用 `perf/` 既有口径，并在报告与看板各图注明口径来源，避免两处数字互相打架。
- **演示种子与演示通道被误用** → 开关默认关、生产配置检索为证（AC-17）；固定演示码/号码只出现在 `成果/06-启动包/docker-compose.demo.yml`（标「仅演示」，须显式叠加第二个 `-f` 才启用），基础编排保持 `DEMO_LOGIN_ENABLED=false`。
- **与 `delivery-baseline` 语义相邻** → 分工写进 README：`delivery-baseline` 管「本仓能不能跑通」，`handover-package` 管「打成一包交出去能不能看」。

## Migration Plan

1. 建表：`gateway` 迁移目录新增 `V1__perf_run_and_metric.sql`（`perf_run` 唯一键 `(run_id)`，`perf_metric` 唯一键 `(run_id, label, bucket_start)`），随服务启动执行；重复执行不产生重复行。
2. 种子：`成果/06-启动包/seed.sql` + 执行脚本，幂等；上行前先跑一次断言（`cred.merchant` ≥ 8、可用测试号 ≥ 3）。
3. 压测：按场景单轮跑，产出 JTL → `load-perf-run.mjs` 生成 SQL → 执行 → 断言行数与 JTL 采样点误差 ≤ 1%。
4. 看板：`build-dashboard.mjs` 导出 JSON + 内联 echarts → `成果/01-可视化看板.html`；同时把取数 SQL 写进 `02-压测报告.md`。
5. 回滚：删两表不影响任何业务表；演示通道只需把开关置 `false`；H5 `base` 改回不影响小程序构建。

## Open Questions

- 看板是否需要「多轮对比」视图（当前按单轮 + 轮次下拉即可满足 AC）。若不改需求可留到交付后。
- 压测报告是否并入 `docs/` 长期维护，还是只留在 `成果/` 内。两者都不影响 specs 与任务切分。
