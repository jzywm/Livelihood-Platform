# 基线台账（BASELINE）

> **规则**：只登记**在本仓库实际执行过**的结果。原工程（`D:\progrom`）的历史数字若要引用，必须注明来源，不得与本仓结果混列。
> **读法**：先看「红项与归属」，再看数字——绿的部分不需要解释，红的部分必须能追到人和后续变更。

## 一、2026-11-21 · 第 1 次基线（搬迁后首次）

**环境**

| 项 | 值 |
|---|---|
| OS | Windows 10.0.26300.9974 |
| Node / pnpm | v24.8.0 / 9.14.0 |
| JDK / Maven | 17.0.2 / 3.8.1 |
| Python | 3.12.15（服务内 `.venv`，由 uv 提供） |
| 执行权限 | **完全权限**（受限沙箱下 `vitest` 的 esbuild 子进程与 `mvn` 会 `spawn EPERM`，那是权限假象，不是代码缺陷） |

**结果**

| 模块 | 命令 | 退出码 | 总数 | 通过 | 跳过 | 失败 | 备注 |
|---|---|---|---|---|---|---|---|
| 前端 lint | `pnpm lint` | 0 | — | — | — | — | |
| 前端类型 | `pnpm typecheck` | 0 | — | — | — | — | 4 个 tsconfig 全过 |
| 前端单测（全量） | `pnpm test` | 1 | 1533 | 1532 | 0 | 1 | 见红项 R-1；耗时 478s（与其他 agent 并发） |
| 前端单测（全量·复核） | `pnpm test` | 0 | 1533 | 1533 | 0 | 0 | 机器空闲后重跑，405s，**全绿**；确认 R-1 为负载偶发 |
| 前端单测（隔离复跑） | `npx vitest run apps/pc/src/features/rankings/RankingsList.test.tsx` | 0 | 31 | 31 | 0 | 0 | 同一用例 602ms 通过 |
| Java 全量 | `mvn -q -B verify` | 0 | 1207 | 1204 | 3 | 0 | `_common` 73 / `acc` 497 / `gateway` 169 / `cred` 468；四个骨架模块无测试 |
| assist（Python） | `.venv/Scripts/python -m pytest -q` | 0 | 564 | 541 | 23 | 0 | 契约测试需 `pyyaml`，见红项 R-2 |
| aicore（Python） | 同上，`--ignore=tests/unit/test_task_runner.py` | 1 | 1489 | 1465 | 13 | 2 失败 + 9 错误 | 见红项 R-3、R-4 |

## 一·续、2026-11-22 · profile 模块真实库执行记录（`PROFILE_IT_MYSQL=true`）

**环境**

| 项 | 值 |
|---|---|
| OS / JDK / Maven | Windows 10.0.26300.9974 / 17.0.2 / 3.8.1 |
| MySQL | 用户级 `mysqld` **8.0.35** @ `127.0.0.1:3307`（root 空口令，datadir `D:\minsheng\.tmp\mysql-data`）；库 `profile` 已执行 `services/profile/src/main/resources/db/migration/V1__profile_schema.sql`（`profile` / `profile_auth` / `profile_audit` 3 张表） |
| 备注 | 系统 MySQL 服务（3306）为 STOPPED 且无提权，本次全程用 3307 用户级实例；数据由用例自建自清（跑完 3 表均 0 行） |

**结果**

| 模块 | 命令 | 退出码 | 总数 | 通过 | 跳过 | 失败 | 备注 |
|---|---|---|---|---|---|---|---|
| profile（默认口径） | `mvn -q -B -pl services/profile -am test` | 0 | 130 | 129 | 1 | 0 | 跳过 1 = `ProfileRepositoryMysqlTest`（`@EnabledIfEnvironmentVariable(PROFILE_IT_MYSQL)`，未设环境变量）；同 reactor 的 `msz-common` 73 个用例亦全绿 |
| profile（真实库） | `PROFILE_IT_MYSQL=true mvn -B -pl services/profile -am test -Dtest=ProfileRepositoryMysqlTest -Dsurefire.failIfNoSpecifiedTests=false` | 0 | 1 | 1 | 0 | 0 | **首跑 18:02 → 1/1 失败**（`Tests run: 1, Failures: 1, Errors: 0, Skipped: 0`、`BUILD FAILURE`、exit 1，断言缺陷见 R-6；连接正常，3307/profile 连不上不会走到断言）；**修复后复跑 18:04 → 1/1 通过**（`Tests run: 1, Failures: 0, Errors: 0, Skipped: 0`、`BUILD SUCCESS`、exit 0）。两跑命令原文与连接参数完全相同，仅测试断言由 G2 改为 Jackson `readTree` 比较 |

**跳过项**：默认口径下 `services/profile` 跳过 1 个用例（`ProfileRepositoryMysqlTest.everyTableSupportsInsertAndSelect`，需 `PROFILE_IT_MYSQL=true`）；本次已显式启用，即上表第 2 行，该行首跑与修复后复跑均无跳过项（`Skipped: 0`）。

## 一·续·2、2026-11-22 · profile ⇄ ASSIST 真机联调（implement-profile-core 任务 9.2）

**环境**

| 项 | 值 |
|---|---|
| OS / JDK / Maven / Node | Windows 10.0.26300.9974 / 17.0.2 / 3.8.1 / 24.8.0 |
| MySQL | 用户级 `mysqld` **8.0.35** @ `127.0.0.1:3307`（root 空口令）；联调前 `drop database profile; create database profile`，3 张表由 **Flyway** 重建（G9 手工灌过 V1，不重置会与 Flyway 冲突） |
| PROFILE | **java classpath 启动**（`pom.xml` 无 `spring-boot-maven-plugin`，故不 `spring-boot:run`、不改 pom）：`java -cp "services/profile/target/classes;<deps>" com.msz.profile.ProfileApplication`，`SERVER_PORT=8088`、`PROFILE_CRYPTO_KEY` 用固定 32 字节 Base64 测试值、`PROFILE_INTERNAL_TOKEN=it-token` |
| ASSIST | `services/assist/.venv/Scripts/python.exe -m uvicorn assist.main:app --port 8082`（未改代码）；`ASSIST_PROFILE_BASE_URL=http://127.0.0.1:8088`、`ASSIST_PROFILE_PATH=/profile/internal/profile`、`ASSIST_INTERNAL_TOKEN=it-token`（与 PROFILE 同值） |
| 备注 | 本机 **无 Redis**：`/assist/health` 为 `degraded`（sessions=false）；`/assist/recommend` 在**有候选**品类上会因会话索引（`redis://127.0.0.1:6379/3`）抛错返回 500，属既有环境缺件（异常点在内部读**之后**，与 PROFILE 契约无关） |

**结果**

| 验证点 | 操作 | 结果 |
|---|---|---|
| 内部读被调用 | `POST /assist/recommend {"category":"酒类"}`（无候选，不触达会话索引）→ 200 | PROFILE access log `POST /profile/internal/profile 200`；ASSIST 日志 `HTTP Request: POST http://127.0.0.1:8088/profile/internal/profile "HTTP/1.1 200"` + `assist.dependency.ok` |
| 同上（带候选） | `POST /assist/guide {"query":"食材","answers":{"purpose":"食材"}}` → 200，comparisons 3 条 | 同上，再一次 `POST /profile/internal/profile 200` |
| 不再用 `MockProfile` | 同一环境变量装配 + 停掉 PROFILE 后再打一次 `/assist/guide` | 装配侧 `type(ctx.profile).__name__ == "HttpProfile"`；停 PROFILE 后仍 200，且日志 `WARNING assist.port.profile.weights_degraded path=/profile/internal/profile code=5002`（`MockProfile` 不出网，故不可能产生该事件） |
| 画像开启 | `POST /profile/internal/profile {"accountId":"9001"}` | 200，`weights` 1 条（`factorCode=PRICE_SENSITIVITY`、`source=PROFILE_TAG`）、`personalized=true` |
| 画像关闭 | `POST /profile/me/opt-out`（`X-User-Id: 9001`）→ 200 `{"status":"DISABLED"}`，再内部读 | 200，`{"weights":[],"personalized":false}`（审计 `OPT_OUT` 1 条） |
| 收尾 | 停 java/uvicorn | 8082/8088 无 LISTENING、无残留进程；MySQL 3307 保留 |

**测试数据说明**：P1 无公开写 `tags` 的 API（标签由 P2 行为计算落库），故 account 9001 的标签由临时脚本用 PROFILE 自己的
`AesGcmCipher` 加密后直接 INSERT（`source=MANUAL`，按协议默认已授权）；读取路径与生产完全一致（TypeHandler 解密 → 授权过滤 → 中性权重）。
详细命令日志见 `.tmp/fanout/implement-profile-core/G12.log`（未提交）。

## 一·续·3、2026-11-26 · 前端门禁复跑与失败分诊（`close-pc-frontend-gate-debt`）

**环境**

| 项 | 值 |
|---|---|
| OS | Windows 11 Home China（`10.0.26300`） |
| Node / pnpm | v24.8.0 / 9.14.0 |
| JDK / Maven / Python | **本节不适用**：本次只跑前端门禁（`pnpm lint` / `pnpm typecheck` / `pnpm test`），未执行 Java 或 Python 用例，故不登记其版本 |
| 执行权限 | **完全权限**（danger-full-access）；受限沙箱下 `vitest` 在加载 `vitest.config.ts` 阶段即 `spawn EPERM`、0 条用例执行，属第 16 行同一权限假象 |
| 备注 | 机器空闲，无其他重负载任务并发；数据只覆盖前端 `pnpm test` / `pnpm lint` / `pnpm typecheck`，不含 Java / Python |

**结果**

| 模块 | 命令 | 退出码 | 总数 | 通过 | 跳过 | 失败 | 备注 |
|---|---|---|---|---|---|---|---|
| 前端单测（全量·第 1 次） | `pnpm test` | **0** | 2329 | 2329 | 0 | **0** | 185 文件；耗时 **687.87 s**；`Unhandled Error` 0 |
| 前端单测（全量·第 2 次） | `pnpm test` | **0** | 2329 | 2329 | 0 | **0** | 185 文件；耗时 **740.28 s**；总数与第 1 次完全一致，无漏跑/跳过 |
| 前端单测（隔离复跑·旧 5 文件之 4） | `npx vitest run apps/pc/src/pages/ProfilePage.test.tsx apps/pc/src/pages/RankingsPage.test.tsx apps/pc/src/features/profile/sections/SourceSection.test.tsx apps/pc/src/features/shops/data/merchants.test.ts` | **0** | 37 | 37 | 0 | 0 | 耗时 79.66 s |
| 前端单测（隔离复跑·`assist/sse`） | `npx vitest run packages/api-client/src/endpoints/assist/sse.test.ts` | **0** | 23 | 23 | 0 | 0 | 耗时 3.77 s（首条隔离命令中该文件路径误写为 `apps/api-client/…`，未匹配到，故单独重跑，如实登记） |

**失败分诊（2026-11-26）**

失败数为 0，按「失败数非 0 时才要求逐条分诊」的口径，本轮**分诊表为空**——没有失败条目需要归类，不是「未判」。2026-11-24 20:15 的旧记录（2159 通过 / 2165，6 条失败：`ProfilePage`、`RankingsPage`、`profile/SourceSection`、`shops/merchants`、`assist/sse` 与并发负载型超时）**已被本次两次复跑取代**：该 6 条涉及的文件本次全部通过，旧记录所点名的 `assist/sse` base URL 一项本次无失败；旧记录当时未按台账格式登记（只留在 `add-manage-backoffice-pages` 7.3 的引注与本变更 `proposal.md` 中），故本台账无可删除的对应历史行，此处以本段作为其取代说明。

分诊与证据明细：`openspec/changes/close-pc-frontend-gate-debt/evidence/triage-2026-11-26.md`、`evidence/failures-2026-11-26.md`。

## 一·续·4、2026-11-30 · TRADE 最小实现门禁与真机联调（`implement-trade-service` 任务 10.1 / 10.2）

**环境**

| 项 | 值 |
|---|---|
| OS / JDK / Maven / Node | Windows 10.0.26300.9974 / 17.0.2 / 3.8.1 / 24.8.0 |
| MySQL | 用户级 `mysqld` **8.0.35** @ `127.0.0.1:3307`（root 空口令，datadir `D:\minsheng\.tmp\mysql-data`）；TRADE 库 `trade` 由 Flyway `V1__trade_schema.sql` 建 4 张表（`order_202611` / `escrow_202611` / `trade_review` / `order_event`） |
| 本机缺件 | **无 Redis**、无 Docker；TRADE 的 Redis 幂等为 fail-open（DB `uk_idem` 兜底），ACC 会话存储不可用 |
| TRADE 启动 | `java -cp "services/trade/target/classes;<deps>" com.msz.trade.TradeApplication`（pom 无 spring-boot 插件，沿用 profile 的 classpath 启动法），`SERVER_PORT=8087`、`TRADE_DB_URL` 指 3307、`TRADE_PROD_BASE_URL=http://127.0.0.1:8086` |

**结果（10.1 全量门禁）**

| 模块 | 命令 | 退出码 | 总数 | 通过 | 跳过 | 失败 | 备注 |
|---|---|---|---|---|---|---|---|
| TRADE 全量 | `mvn -q -B -pl services/trade -am verify` | 0 | 239 | 239 | 30 | 0 | 30 跳过 = `TRADE_IT_MYSQL` 门控；`-am` 同 reactor 的 `msz-common` 亦绿 |
| PROD 全量（8.1 改动） | `mvn -q -B -pl services/prod -am verify` | 0 | 413 | 413 | 5 | 0 | **首跑 exit 1**：`jacoco:check` 对 `SeckillVoucherConsumeFlow` 判 LINE 83.3% / BRANCH 61.5%（<90%）；补 12 例 Flow 单测后复跑 line/branch/method 均 100%，**exit 0** |
| TRADE 真库门控 | `TRADE_IT_MYSQL=true mvn -B -pl services/trade test` | 0 | 239 | 239 | 0 | 0 | 跨月/分表/金额/并发/验收真库用例全跑 |
| Java 落位 | `node scripts/check-java-layering.mjs --service trade` | 0 | — | — | — | — | `files=106 violations=0 exempted=0 baselineEntries=0` |
| 契约漂移 | `node scripts/check-contract-drift.mjs` | 0 | — | — | — | — | PASS 8 / FAIL 0 / SKIP 1；trade 19/19 |
| 文档一致性 | `node scripts/check-doc-consistency.mjs` | 0 | — | — | — | — | PASS 19 / FAIL 0 / SKIP 3 |
| OpenSpec | `openspec validate implement-trade-service --strict`；`openspec validate --changes --strict` | 0 | — | — | — | — | `Change 'implement-trade-service' is valid`；changes 2 passed / 0 failed |

**结果（10.2 真机联调）**

| 验证点 | 操作 | 结果 |
|---|---|---|
| 关 MSW 起 PC | `VITE_MSW_ENABLED=false VITE_API_BASE_URL=http://127.0.0.1:8090/api/v1 pnpm --filter @minsheng/pc dev --port 5173` | PC 起在 `http://localhost:5173`；无 mocks chunk，登录/列表均走真实 HTTP |
| 经营端登录 | 手机号 + 图形码（本地 ACC 登录桩，仅验证通路）→ 角色 `MERCHANT` | 落地 `/workspace`，侧栏显示「经营工作台 / 订单管理」 |
| 商户工作台 | 打开 `/workspace` | 「待发货：1 单」「待验收：1 单」均为真实 TRADE 列表计数（与库内 `PAID`/`PENDING_ACCEPTANCE` 一致） |
| 订单处理列表 | 打开 `/manage/orders` | 5 张真实订单（`CLOSED`/`PENDING_PAYMENT`/`SHIPPED`/`PAID`/`COMPLETED`），金额 51.20 / 64.00 / 12.80 / 38.40 / 25.60 与库一致 |
| 发货动作 | 对 `PAID` 单 `O-120783742087204864` 点「发货」 | 200，列表状态变「已发货」，提示「订单 … 已发货」；库 `shipped_at` 有值 |
| 验收动作 | 对 `PENDING_ACCEPTANCE` 单 `O-120783742582132736` 点「验收」 | 200，列表状态变「已完成」，提示「订单 … 已验收」；库 `status=COMPLETED`、`accepted_at` 有值 |
| 详情（真实 API） | `GET /trade/orders/O-120783742582132736` | `order.status=COMPLETED`、`escrow.status=RELEASED`、`split={goodsAmount:12.67,feeAmount:0.13,status:PENDING}`，金额为 number |
| 时间轴（真实 API） | `GET /trade/orders/O-120783742582132736/events` | 4 条按 `occurredAt` 升序：`PENDING_PAYMENT`(CONSUMER) → `PAID`(CONSUMER) → `SHIPPED`(MERCHANT, note 物流单号) → `COMPLETED`(CONSUMER) |
| 截图 | 4 张（工作台 / 订单列表 / 发货成功 / 验收成功） | 已随会话展示；截图对应时间 2026-11-30 15:11–15:15 |

**已知限制（如实登记，不当作通过）**：PC 的「订单处理」页只实现了列表 + 取消/发货/验收，**没有详情与时间轴入口**（`ManageOrdersPage.tsx` 未消费 `trade.getOrders` / `trade.getOrdersEvents`），故 10.2 的详情/时间轴以**真实 TRADE API** 验证而非页面点击；这属前端未交付项，非 TRADE 服务缺陷（`apps/pc` 不在本变更交付面）。本地 ACC 登录桩与身份注入代理仅用于绕开「无 Redis → ACC 会话不可用」，**未改产品代码**。

## 二、红项与归属

| # | 模块 | 现象 | 判定 | 归属 |
|---|---|---|---|---|
| R-1 | 前端 | `RankingsList.test.tsx > 3.2 > 外部改 URL 的 page 后列表跟到该页` 在**全量并发**下 5s 超时；隔离复跑 31/31 通过、该用例 602ms；**机器空闲后第二次全量 1533/1533 全绿** | **负载下的偶发超时**，非产品缺陷（已复核）；但 5s 预算在慢机上偏紧 | 后续：`add-rankings-page` 收尾时把该用例改为显式 `waitFor` 超时。**状态更新 2026-11-26**：已被「一·续·3」的两次全量复跑取代——185 文件 / 2329 用例两跑全绿、无超时失败，R-1 现象未复现；证据见 `openspec/changes/close-pc-frontend-gate-debt/evidence/triage-2026-11-26.md` |
| R-2 | assist | `tests/contract/test_openapi_contract.py` 在干净环境 collection error：`ModuleNotFoundError: No module named 'yaml'`。`pyproject.toml` 的 `dev` extras 未声明 `pyyaml` | **真实依赖缺口**：干净克隆上该文件必然失败 | 后续变更：在 `services/assist/pyproject.toml` 的 `dev` extras 增 `pyyaml`。本次为取数在本地 venv 临时安装，**不代表干净环境通过** |
| R-3 | aicore | `tests/unit/test_task_runner.py` 挂起（>9 分钟无进展）；`faulthandler` 栈停在 `aicore/core/task_runner.py:1260 _drain_inflight`（由 `run_forever` 调用），位置在 `test_missing_handler_does_not_break_the_running_loop` 一带 | **产品代码疑似死等**：`_drain_inflight` 的等待条件可能永不满足 | 后续变更：单独排查 `_drain_inflight` 的退出条件与 stop 信号路径 |
| R-4 | aicore | 除挂起文件外：`test_layering.py` 8 个 error（`import-linter` fixture 起不来）、`test_trace.py` 1 个 error、`test_provider_mock.py` 2 个 failure | 前 9 个 error 更像**环境/依赖缺失**（`import-linter` 未在 venv 生效）；2 个 failure 待定性 | 后续：补齐 `import-linter` 依赖后复跑，再判定 2 个 failure |
| R-5 | gateway | `GatewayRoutingIntegrationTest.internalEndpointsNotReachableThroughGateway` 偶发 503（`accCircuitBreaker` 被同类 `routeTimeout` 用例打开，时序敏感）；把本次新增的 `ready` 行去掉复跑仍失败 | **既有用例隔离性缺陷**，与本次改动无关 | 后续：该用例独立熔断实例或加 `@DirtiesContext` |
| R-6 | profile | **已关闭 2026-11-22 18:04**。首跑 `ProfileRepositoryMysqlTest.everyTableSupportsInsertAndSelect:69` 期望 `["咖啡","徒步"]`、实得 `["咖啡", "徒步"]`：`profile.interests` 是 `JSON` 列，MySQL 规范化输出必带 `", "`，用例用逐字字符串比较因而必然失败（SQL 直查 JSON 列复现同现象）；连接本身正常 | **已关闭 · 用例断言缺陷**，非连接/环境问题、非产品缺陷（产品侧 `ProfileJson.interests(...)` 按 JSON 解析，不受空格影响） | 修复：测试改用 Jackson `readTree` 解析后按元素断言（元素数 2、`咖啡`、`徒步` 的语义保留，未放宽/删除断言）；修复后复跑同一条命令 → `Tests run: 1, Failures: 0, Errors: 0, Skipped: 0`、exit 0、`BUILD SUCCESS`。断言修复属 `src/test/**`，由 G2 执行，本台账仅登记 |

## 三、原工程历史数字（仅存档，不作本仓结论）

- gateway「164 用例 / jacoco 行 94.0% / 分支 84.0%」（2026-09-16，原仓库）
- acc「280 用例」、acc「515 用例」（2026-09-15 / 2026-11-20，原仓库）
- 「`pnpm test` → 119 文件 / 1529 用例」（2026-11-21 原仓库）

本仓首次基线为 **Java 1207 / 前端 1533 / assist 564 / aicore 1489+**，与上述数字**不可直接比较**（服务数量、用例增删、执行范围都变了）。

## 四、复现命令

```powershell
# 依赖
docker compose -f infra/docker-compose.yml up -d
pnpm install --frozen-lockfile

# 前端
pnpm lint; pnpm typecheck; pnpm test

# Java
mvn -q -B verify

# Python（各自目录内）
cd services/assist; ./.venv/Scripts/python -m pytest -q
cd services/aicore; ./.venv/Scripts/python -m pytest -q --ignore=tests/unit/test_task_runner.py
```

## 五、维护约定

1. 每次基线追加**日期 + 环境**，不覆盖历史行；
2. 红项必须写「现象 / 判定 / 归属」，判不出归属的写「待登记」，不得留空；
3. 数字与文档冲突时，以本台账 + 当次命令输出为准，文档随台账改。