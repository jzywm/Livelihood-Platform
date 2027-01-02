# W302 / N-01：冷启动首个推荐请求 504+5002 修复（prod 启动预热）

- 日期：2027-01-03（Asia/Shanghai）；基线 commit `165d1a6`；未 commit/push、未勾 `tasks.md`。
- 问题来源：`docs/qa/merchant-item-chain-20270101/07-rewalk/REPORT.md` N-01 / §4.1、`AC-判定表.md` AC-02。
- 本次改动：仅 prod（新增启动预热组件与 6 条单测、更新 prod 技术文档 2 处）；**未改 gateway**，因此未跑 `services/gateway test`。

## 1. 根因判断

**结论：不是启动竞态，而是「两版快照皆缺时首次同步生成耗时超过网关 prod 路由 1000ms 超时」。**

按 `07-rewalk` 原始日志核对时间线（均为实测日志时间，未做推断）：

| 事件 | 时间（+08:00） | 证据 |
| --- | --- | --- |
| prod 启动完成（早于本次请求约 17 分钟，服务已就绪） | 22:10:27.009 | `../../07-rewalk/logs/prod.log:30`（`Started ProdApplication`）；`Tomcat started` 22:10:26.726（`:29`） |
| 首个经网关推荐请求开始 | 22:27:26.728 | `../../07-rewalk/requests/ac02-coldstart-504-requests.log:105-108`（`GET .../prod/items/recommended?page=1&pageSize=10`） |
| 网关返回 504+5002（客户端观测 durationMs=1288） | 22:27:27.825 | 同上 L105-108；`../../07-rewalk/logs/gateway.log:39`（`网关路由超时 ... 504/5002`） |
| prod 完成推荐快照生成（候选行=13、入选=13） | 22:27:28.530 | `../../07-rewalk/logs/prod.log:34`（请求开始后约 1.80s） |
| prod 完成 `setNx` 回写快照（行数=13） | 22:27:28.810 | `../../07-rewalk/logs/prod.log:35`（请求开始后约 2.08s） |

- 请求已到达 prod 并被处理（prod 日志有生成/回写记录），网关先于 prod 生成完成返回 504；随后连续经网关请求 200（`07-rewalk/REPORT.md` §4.1，0.678s/0.202s/0.197s）。因此排除「启动竞态/网关未就绪/请求未到达 prod」。
- 直接原因在 `RecommendQuery.resolveSnapshot()`：今日键缺失 → 昨日键缺失 → 同步调用 `RecommendSnapshotBuilder.build(version)` 现场生成（一次 DB 候选查询 + 每个供应商一次 CRED 读分）并 `setNx` 回写；本次总耗时约 1.8s 生成 + 0.28s 序列化/回写，超过 `services/gateway/src/main/resources/application.yml` 中 prod 路由 `metadata.timeout: 1000`，网关超时先生效。
- 说明两点口径：
  1. PM 任务描述中的「约 3 秒」与 `gateway.log` 22:27:25.526 那条 504 不是同一请求：该条对应 `cred/redblack`（`requests/ac02-coldstart-504-requests.log:84-87`），22:27:24.532 的 503 对应 `assist/recommend`（`:89-92`）。就推荐首个请求而言，可核实的生成完成耗时约 1.8s、回写完成约 2.08s（仍超过 1s，结论不变）。
  2. 日志只能确认总耗时，无法进一步拆分 DB 查询、CRED 读分、Redis 读写各自的耗时；「首次连接/初始化开销占比较大」属于推断，未单独实测。

## 2. 修法：方案 A（prod 启动预热），不动网关

**取舍**：采用任务给出的方案 A。方案 B（网关为 `/api/v1/prod/items/recommended` 单独加一条 timeout=5000 的更具体路由）需要新增第 9 条路由、改动路由/熔断配置口径并同步 gateway 测试与配置说明，等于给「内部服务 1s / trade 3s / assist·aicore 5s」超时档引入端点级例外；而 N-01 的直接原因是冷启动一次性慢生成，稳态请求约 200ms。预热把这次一次性生成提前到启动阶段，网关 1s 超时与熔断命名保持不变，因此选择改动面更小的 A。若后续验收要求「即使预热失败也必须首请求 200」，可再评估 B（本次未实现）。

**实现**（新增 `RecommendStartupWarmup`）：

- `services/prod/src/main/java/com/msz/prod/application/recommend/RecommendStartupWarmup.java`
  - L30 `RecommendStartupWarmup`（`@Component`）
  - L57-58 `@PostConstruct public void warmUpOnStartup()`：Bean 初始化阶段同步执行，位于内置 Tomcat 对外接受请求之前
  - L65 今日快照已存在 → 直接跳过（不重复生成、不覆盖）
  - L69 今日缺失但昨日存在 → 跳过（保持「00:00~02:00 回退昨日」版本口径，不把今日批次提前到 02:00 之前生效）
  - L75 两版皆缺 → `task.generateFor(today)`：复用 `RecommendSnapshotTask` 的同一生成器、`setNx` 写一次、TTL 2 天、失败保留上一版并记 ERROR 的口径
  - L83 `catch (RuntimeException e)`：预检读 Redis 失败等异常只记 WARN、不阻断启动
- `services/prod/src/test/java/com/msz/prod/application/recommend/RecommendStartupWarmupTest.java`（6 条用例）
  - L67 冷启动两版皆缺：预热写入今日快照；首请求只读今日键、不再写 Redis、不再读 CRED
  - L93 今日已存在：预热跳过，不重新生成、不覆盖内容与 TTL
  - L110 昨日可回退（00:00~02:00）：预热跳过、不提前生成今日批次
  - L137 预热生成失败（CRED 异常）：不抛出、不阻断启动，首请求仍走懒加载兜底
  - L158 预检时 Redis 不可读：不抛出、不阻断启动
  - L170 `@PostConstruct` 注解 + `@Component` 断言，并用 `AnnotationConfigApplicationContext` refresh 实测触发预热并写入今日快照
- `services/prod/docs/tech.md`
  - L129：代码结构表「定时任务」行补 `RecommendStartupWarmup` 与启动预热说明
  - L546：运维动作「快照」补启动预热、跳过条件、失败不阻断与懒加载兜底说明

**为什么冷启动首请求会 200（推断，未经真实服务栈复跑）**：

1. 两版皆缺时，`@PostConstruct` 在启动期先完成一次与懒加载完全相同口径的生成并写入 `prod:recommend:snapshot:{今日}`（本次实测生成约 1.8s，发生在启动阶段而非用户请求阶段）。
2. 首个经网关请求到达时今日键已存在，`RecommendQuery.resolveSnapshot()` 走 `store.read(今日版本)` 直接命中，只做一次 Redis 读 + 内存过滤/分页；`07-rewalk` 中快照回写后的稳态经网关请求实测 0.202s/0.197s，低于 prod 路由 1000ms 超时，因此预期返回 200 而不是 504。
3. 若启动时预热失败（CRED/Redis 不可用），`RecommendSnapshotTask` 记 ERROR / 本组件记 WARN，启动继续；首个请求仍按原懒加载路径兜底，行为与修复前一致。

**影响面 / 回退**：

- 影响面：仅 prod 启动阶段在两版快照皆缺时多一次生成（一次 DB 候选查询 + 每个供应商一次 CRED 读 + 一次 Redis `setNx`），启动完成时间相应增加该次生成耗时（本次环境日志约 2.08s）；API、响应结构、快照键/TTL/版本语义、02:00 定时任务、网关路由/超时/熔断均不变；已有快照或可回退昨日时不执行生成。
- 回退：删除 `RecommendStartupWarmup.java` 及其测试（或移除 `@Component`），还原 `services/prod/docs/tech.md` 两处说明即可；无需数据迁移、无配置键变更。回退后冷启动仍走原懒加载路径。

## 3. 实测命令与结果

均在仓库根 `C:\soft\progrom\Livelihood-Platform` 执行，日志文件在本目录：

1. 编译：`mvn -f pom.xml -pl services/prod -am test-compile -o -q` → `EXIT=0`（`-q` 无输出）。
2. 定向单测：`mvn -f pom.xml -pl services/prod test -o -Dtest=RecommendStartupWarmupTest -DfailIfNoTests=false` → `EXIT=0`，`Tests run: 6, Failures: 0, Errors: 0, Skipped: 0`，`BUILD SUCCESS`（`prod-warmup-targeted.log`）。
3. 全量 prod 单测：`mvn -f pom.xml -pl services/prod test -o` → `EXIT=0`，`Tests run: 498, Failures: 0, Errors: 0, Skipped: 9`，`BUILD SUCCESS`（`prod-mvn-test.log`；对比 `06-fix-backend/prod-mvn-test.log` 的 492/0/0/9，本次 +6 即新增预热用例）。
4. `npx --no-install openspec validate --all --strict` → `EXIT=0`，`Totals: 36 passed, 0 failed (36 items)`（`openspec-validate.log`）。
5. `node scripts/check-doc-consistency.mjs` → `EXIT=0`，`无差异。`，`PASS 19 / FAIL 0 / SKIP 3`（`doc-consistency.log`）。

补充：未改 gateway，`services/gateway test` 未执行（无需执行）；未起真实服务栈。`git-status.txt` 中 `apps/pc/**` 修改与 `08-fix-n02-frontend/`、`07-rewalk/` 为并行 Bot / 既有证据目录，本次未触碰。

## 4. 未实测 / 推断项（如实列出）

- **未启动真实服务栈复跑**（W302 明确不启动，当前可用内存 <4 GiB）：没有「重启真实 prod + Redis 冷空 + 经网关请求」的端到端实测结果；「首个经网关请求返回 200」是由单测（预热后首请求只读今日键、无生成/无 CRED 调用）与 07 稳态耗时（约 0.2s）推断的预期，不写「已复验」。
- **预热本身在真实 prod 的耗时、启动时长增量未实测**：按 07 日志的生成+回写约 2.08s 估算启动会多约 2 秒；真实环境 DB/CRED 延迟不同，增量可能不同。
- **「在 Tomcat 对外监听端口之前完成」属于 Spring 生命周期的推断**：预热依赖 `RecommendSnapshotTask` → `RecommendSnapshotBuilder` → `SqlSessionFactory` → DataSource/Flyway，单测只证明 context refresh 会触发 `@PostConstruct` 并写入快照，未在真实 prod 启动日志中观测预热日志与 Tomcat 端口的先后。
- **预热失败后的首请求不保证 200**：若启动时 CRED/Redis 不可用导致预热失败，或依赖在首请求时才恢复，首请求仍走懒加载；若首次生成耗时仍 >1s，仍可能 504（与修复前相同）。本次未增加重试。
- 未验证多实例同时启动并发预热场景（`setNx` 与 `RecommendSnapshotTask` 现有「写一次不覆盖」逻辑复用，未新增并发测试）；未验证真实 Redis/MySQL 数据下预热内容与 `07-rewalk` 的 13 条快照逐条一致。
- 单测日志中中文 ERROR 文本因 Windows 控制台编码显示为乱码（不影响 `Tests run` 统计）。
