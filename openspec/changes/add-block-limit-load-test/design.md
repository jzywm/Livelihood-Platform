# Design

## Context

见 `proposal.md` 的 Why。现状核实：

- `perf/scripts/prd34-r7.jmx:14-26` 只有 **1 个线程组**，一个循环顺序走 11 个采样项（ACC-captcha、CRED-merchants、PROD-items、TRADE-health、DELIVERY-health、PROFILE-health、GATEWAY-health、STUB-realname、STUB-pay、STUB-llm、STUB-oss）再加 `MYSQL-select-1`、`REDIS-ping`，共 13 个标签；只认 `-Jthreads/-Jramp/-Jduration`，**不能直接按服务拆开**，分块必须新增子集 JMX。
- 现有计划里真正的业务读采样只有 3 个：`ACC-captcha`、`CRED-merchants`、`PROD-items`；`TRADE-health`、`DELIVERY-health`、`PROFILE-health`、`GATEWAY-health` 只是探活。
- 上一轮 A 轮实际以 `-Xmx256m` 启动 7 个 JVM（`成果/02-压测报告.md:216`），7 个 JVM 合计约 1.7 GiB；压测中最低可用内存 1.80 GiB（`成果/02-压测报告.md` §7.4）。
- 本机 16 GiB 内存、8 核 8 线程；DSH NEXT 自身约 5 GiB，是内存大户且不可关闭。

## Goals / Non-Goals

**Goals**

- 7 个服务块（ACC、CRED、PROD、PROFILE、TRADE、DELIVERY、GATEWAY）逐块阶梯加压，给出每块「最高承压档」与「极限点」及判定依据；替身 4 标签单独成块补齐 13 标签覆盖。
- 每块只起 MySQL、Redis、目标服务（网关块加网关），内存消耗显著低于 7 JVM 同起。
- 旧轮次数据、旧 `perf` / `perf_20261228` 库一字节不动；新批次新库。
- 口径可复核，不写「达标 / 稳定通过 / 全绿」。

**Non-Goals**

- AICORE / ASSIST 压测（原 A 轮 7.x 口径未覆盖，现有计划无采样项）。
- 写路径（下单、支付、回调等）。
- 生产容量结论；跨机器/跨数据量的外推。

## 用户拍板（2026-12-28，原话）

- 问题 1「业务覆盖」三选一（① 用现有 13 采样项拆块；② 先给 TRADE/DELIVERY/PROFILE 补业务读采样再测；③ 先①再②），用户回复：**「1.3」** → 选 ③，先按现有采样项拆块，再补 3 个服务的业务读接口重测这 3 块。
- 问题 2「极限判据（错误率 > 1% 或 P95 > 1000 ms 即停、取上一档）」：用户回复 **「2。可以，但是在开始的时候一定要检查一下内存情况，把没用的先关掉再进行压测」**。
- 问题 3「内存硬停线沿用 1.0 GiB」：用户回复 **「3。可以」**。

## Decisions

- **D1 分块而非 7 服务同起**：每块只起 1 个目标服务 JVM（网关块多 1 个网关 JVM），相比 7 JVM（约 1.7 GiB）可省约 1.2 GiB，且单块能把并发推到更高档。不选全量同起，因为上一轮最低只剩 1.80 GiB 无法加压。
- **D2 新增子集 JMX 与运行脚本，不改旧计划**：旧 `prd34-r7.jmx`、`run-r7-rounds.mjs` 与旧 runId 是已交付证据，`run-r7-rounds.mjs` 本身有拒绝覆盖历史 runId 的保护；新块用新 runId 前缀 `prd34-r7-block-<块>-20261218-20261228b`、新批次后缀 `20261228b`、新库 `perf_block_20261228`。不选直接改旧 JMX，因为会破坏历史可复现性。
- **D3 判定对象与判据**：每块取该块**主采样项**（ACC-captcha / CRED-merchants / PROD-items / TRADE 业务读 / DELIVERY 业务读 / PROFILE 业务读 / 网关转发请求；替身块取 4 标签聚合；第一阶段 TRADE/DELIVERY/PROFILE 主采样项仍是 `/health`，标注「仅探活」）。错误率 = 主采样项计入错误数 ÷ 样本数；P95 = 主采样项 P95（按 nearest-rank 从 JTL 直算）。判据：计入错误率 > 1% 或 P95 > 1000 ms 或健康检查失败/超时 → 该档为极限点，取上一档为最高承压；若 4 并发档已达极限点，最高承压记「未取得（4 并发即不达标）」。到 128 仍全过则继续倍增，直到判出极限或内存硬线。
- **D4 服务堆按 design D8 目标值**（gateway 256m、acc/cred/prod/profile/trade/delivery 各 384m，`perf/scripts/run-r7-rounds.mjs:46`），JMeter 保持 `-Xmx1024m`。不沿用上一轮的 256m，因为分块后内存有余量、且设计值更能代表程序配置；报告须写明与 A 轮 256m 不可直接比较。
- **D5 内存纪律**：开工前 `.tmp/memprobe/mem.ps1` 原版输出贴回执，清点并关闭无用进程（孤儿 headless Chrome、旧 cast worker、Clash Verge WebView、DSH browser worker 等，先演练后实际清理；不杀其它 Bot 的 host/renderer/connector、不批量杀 DSH）。硬停线 1.0 GiB：任一采样 < 1.0 立即停 JMeter，不重试、不调低；每块开工/收尾采内存；作业完成 10 分钟内停栈、停容器、退 Docker 并给内存实测。
- **D6 串行与干扰控制**：同一时刻只跑一个重作业；开工前确认 StarUML 验证 W281 等已收尾；Docker 只起 MySQL/Redis；报告注明 JMeter 与被测服务同机（8 核）竞争 CPU，极限点可能来自 CPU/压测器而非服务。
- **D7 第二阶段取样**：为 TRADE / DELIVERY / PROFILE 各补 1 个只读业务接口采样（从已交付 openapi 与现有种子数据中选能命中的；缺数据先幂等补种子）；若某服务找不到可用的只读业务接口/数据，如实写「未取得（原因）」。`/health` 的结果只作探活，不进「最高承压」结论或强制标注。
- **D8 口径**：结果是「本机 16 GiB、同机 JMeter 与被测服务、单服务块、D8 堆、本地替身/种子数据」的实测上限，不是生产容量结论；不得写「NFR 达标 / 稳定通过 / 全绿」。
- **D9 报告生成**：`成果/02-压测报告.md` 与 `成果/01-可视化看板.html` 由 `perf/scripts/build-dashboard.mjs`（或同口径脚本）生成，新增「分块极限承压」一节；旧图 1–6 的数字与数据不动。

## 验收标准（逐条可判定）

- **AC-B1 块清单**：8 块（ACC/CRED/PROD/PROFILE/TRADE/DELIVERY/GATEWAY/替身）各有：主采样标签、runId、JTL 路径、`round.json`（并发、时长、样本数、错误率、P95、P99、TPS、主采样标签、内存 FREE）。
- **AC-B2 阶梯**：每块从 4 并发起，按 4/8/16/32/64/128 逐档执行；每档 ramp 5s、≥60s；128 仍全过继续倍增。每档有 JTL + 汇总行。
- **AC-B3 判极限**：每块给出「最高承压档」与「极限点档（或未判出）」及判定依据（错误率、P95、健康失败/超时），判据与 D3 一致。
- **AC-B4 内存**：每块开工/收尾 `mem.ps1` 原文；全过程 FREE 不低于 1.0 GiB（记录最小值）；开工前清理记录（关了哪些进程、前后 FREE）。
- **AC-B5 业务读取证**：第二阶段 TRADE/DELIVERY/PROFILE 各至少 1 个业务读采样项及其阶梯结果（或写明未取得的证据/原因）；`/health` 结果标注「仅探活」。
- **AC-B6 数据隔离**：旧 `perf`、`perf_20261228` 与旧 12-18/12-28 文件字节未变（哈希对照清单）；新库 `perf_block_20261228` 入库 `perf_run` / `perf_metric` 行数自洽。
- **AC-B7 交付物**：`成果/02-压测报告.md` 新增「分块极限承压」一节（口径、每块最高承压档与极限点表、内存值、未测项）；`成果/01-可视化看板.html` 同步；每块「最高承压档」「极限点档」有 JMeter HTML 图形化报告（`dashboard/index.html`）。
- **AC-B8 收尾**：停栈、停容器、退 Docker，端口全释放，`java.exe` 无残留，收尾 FREE 实测；仓库根临时文件只在 `.tmp/` 且清理。
- **AC-B9 校验**：`check-doc-consistency` PASS、`openspec validate --all --strict` 通过（由 PM 复核并执行）。

## Risks

- DSH 自身约 5 GiB 无法关闭；16 GiB 下即便单块也可能触发 1.0 GiB 硬线 → 按硬线停手并如实记录。
- 同机 CPU 竞争：极限点可能来自 JMeter/CPU，报告须注明「同机施压」。
- 第二阶段业务读接口依赖种子数据；缺数据先补种子，补不了的如实标「未取得」。
- 高并发下 JMeter 线程数增加可能需调堆（1024m → 1536m），须在内存预算内并记录。

## Migration Plan

无（只新增压测计划、脚本、数据与报告，不改系统实现）。

## Open Questions

- 第二阶段 3 个服务的代表业务读接口具体选哪个：由测试工程师按 `services/*/docs/openapi.yaml` 与现有种子数据先提候选并写进回执，PM 确认后执行；若首选取数不到数据，选次选并注明。
