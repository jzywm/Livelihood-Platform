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
| 前端单测（全量） | `pnpm test` | 1 | 1533 | 1532 | 0 | 1 | 见红项 R-1；耗时 478s（与其他 agent 并发）。1533 = 2026-11-21 首跑数（**历史来源**，本行未在本轮复测）；前端最新实测见文末「变更基线 · 2026-12-05」（253 文件 / 3156 用例） |
| 前端单测（全量·复核） | `pnpm test` | 0 | 1533 | 1533 | 0 | 0 | 机器空闲后重跑，405s，**全绿**；确认 R-1 为负载偶发。1533 同属 2026-11-21 首跑数（**历史来源**） |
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

## 一·续·5、2026-11-30 · complete-trade-service 第 9 组（文档与口径）门禁复跑

**环境**

| 项 | 值 |
|---|---|
| OS / JDK / Maven / Node | Windows 10.0.26300.9974 / 17.0.2 / 3.8.1 / 24.8.0 |
| MySQL | 用户级 `mysqld` **8.0.35** @ `127.0.0.1:3307`（root 空口令）；**每个用例用各自的库**（`trade_boot` / `trade_order_it` / `trade_it_write_idem` / `trade_lease_it` 等，各自由 Flyway 建到所需版本，故日志里可见 `Successfully applied 4 migrations ... now at version v4`）；**`trade` 库当前只有 V1**，不是本节的用例库；真机冒烟库是 `trade_smoke`（V1~V4、6 表） |
| 本机缺件 | **无 Redis**（TRADE 的 Redis 幂等 fail-open、写操作幂等走 DB `trade_write_idempotency`，故全量用例不依赖 Redis）；无 Docker |
| 执行权限 | **完全权限**（danger-full-access） |
| 本次范围 | 只跑「文档与口径」组的验收门禁 + 三条全量套件复核；**不改任何 `src/**`、`openapi.yaml`、`openspec/**`** |

**结果（全量套件复跑）**

| 模块 | 命令 | 退出码 | 总数 | 通过 | 跳过 | 失败 | 备注 |
|---|---|---|---|---|---|---|---|
| TRADE 全量（真库） | `TRADE_IT_MYSQL=true mvn -B -pl services/trade test -DargLine=-Djdk.attach.allowAttachSelf=true` | **0** | **321** | 321 | 0 | **0** | `BUILD SUCCESS`，耗时 02:21；实跑 **321**（变更说明里的「320」为旧数，本行以实测为准）；含调度新增用例与 `TradeApplicationMysqlTest`（真库 Flyway 建表） |
| PROD 全量 | `mvn -B -pl services/prod -am test -DargLine=-Djdk.attach.allowAttachSelf=true` | **0** | **426** | 426 | **9** | **0** | `BUILD SUCCESS`，耗时 45.4s；reactor = `msz-common` + `prod`；9 跳过 = MySQL 门控用例（如 `MigrationMysqlTest`） |
| PC 订单域 4 文件 | `npx vitest run apps/pc/src/pages/ManageOrdersPage.test.tsx apps/pc/src/features/manage/orders/OrderDetailDrawer.test.tsx apps/pc/src/features/manage/orders/data.test.ts apps/pc/src/mocks/handlers/handlers.test.ts` | **0** | **199** | 199 | 0 | **0** | 4 文件 / 14.71s；含取消/验收幂等键、列表→详情→时间轴、系统动作（超时关单 / 48h 自动确认）徽标断言 |

**结果（文档与口径门禁）**

| 模块 | 命令 | 退出码 | 结果 | 备注 |
|---|---|---|---|---|
| 文档一致性 | `node scripts/check-doc-consistency.mjs` | **0** | PASS 19 / FAIL 0 / SKIP 3 | SKIP = `_common`（非带契约服务）/ 汇总章不存在 / `AI_DEV_LOG`（历史区） |
| 文档状态列 | `node scripts/check-doc-contract-status.mjs` | **0** | PASS 12 / FAIL 0 / 未判定行 78 / 跳过表 10 | 无 STALE、无 MISSING-CONTRACT |
| 页面 operation 引用 | `node scripts/check-doc-operation-refs.mjs` | **0** | PASS 47 / FAIL 0 / SKIP 0 | 仅扫 `apps/miniprogram/docs/**` |
| 契约漂移 | `node scripts/check-contract-drift.mjs` | **0** | PASS 8 / FAIL 0 / SKIP 1 | trade 19/19 个 operation 匹配（缺 operationId 降级为 method+path） |
| Java 分层（trade） | `node scripts/check-java-layering.mjs --service trade` | **0** | `files=129 violations=0 exempted=0 baselineEntries=0` | |
| Java 分层（prod） | `node scripts/check-java-layering.mjs --service prod` | **0** | `files=183 violations=0 exempted=0 baselineEntries=0` | |

**本节产出物**：`services/trade/docs/er.md` **v1.3**（`order` 补收货三列；新增 `scheduled_task_lease` / `trade_write_idempotency` 两章；物理表数 4 → **6**（业务 4 + 基础设施 2）；迁移链 V1→V2→V3→V4 与「先加列后收紧」）、`services/trade/docs/README.md`（裁剪口径 9+1 / 10 个不实现）、`services/trade/.env.example` + `docs/联调口径/env.md`（E-51 六项调度变量）、`docs/联调口径/pending.md`（十条 P 条目回写）、`docs/architecture/02-架构与服务职责.md` §2.9、`docs/90-文件清单.md`。**未执行**：本组不含真机联调（10.2 已由前序组登记于「一·续·4」），也不重复跑 Python 套件。

## 一·续·6、2026-11-30 · complete-trade-service 收口（第 10 组集成验证）

**环境**

| 项 | 值 |
|---|---|
| OS / JDK / Maven / Node | Windows 10.0.26300.9974 / 17.0.2 / 3.8.1 / 24.8.0 |
| MySQL | 用户级 `mysqld` **8.0.35** @ `127.0.0.1:3307`（root 空口令）；TRADE 库由 Flyway V1~V4 建表 |
| 本机缺件 | **无 Redis**（TRADE 的 Redis 幂等 fail-open、写操作幂等走 DB `trade_write_idempotency`；ACC 会话栈因此不可用） |
| PROD 依赖 | **按契约返回的依赖桩代替**（node，`.tmp/smoke/prod-stub.cjs`），提供 `GET /prod/items/{itemId}` 与 `GET /prod/internal/suppliers/{supplierId}/account` |
| TRADE 启动 | `java -cp` 起在 **8087**（pom 无 spring-boot 插件，沿用 profile 的 classpath 启动法）；`TRADE_PAY_TIMEOUT=45s`、`TRADE_ACCEPTANCE_TIMEOUT=60s`、`TRADE_SCAN_INTERVAL_MS=5000`（缩短阈值与扫描间隔以便在冒烟中观察自动流转） |
| 执行权限 | **完全权限**（danger-full-access） |

**结果（门禁，全部 exit 0）**

| 项 | 命令 | 结果 |
|---|---|---|
| TRADE 全量 | `TRADE_IT_MYSQL=true mvn -B -pl services/trade test -DargLine=-Djdk.attach.allowAttachSelf=true` | **323** 用例 / 0 失败 / 0 跳过 |
| PROD 全量 | `mvn -B -pl services/prod -am test -DargLine=-Djdk.attach.allowAttachSelf=true` | **426** 用例 / 0 失败 / 9 跳过 |
| PC | `npx vitest run apps/pc/src/pages/ManageOrdersPage.test.tsx apps/pc/src/features/manage/orders/OrderDetailDrawer.test.tsx apps/pc/src/features/manage/orders/data.test.ts apps/pc/src/mocks/handlers/handlers.test.ts` | 4 文件 / **199** 通过 |
| 分层 | `node scripts/check-java-layering.mjs --service trade` / `--service prod` | `files=129 violations=0` / `files=183 violations=0` |
| 契约漂移 | `node scripts/check-contract-drift.mjs` | PASS 8 / FAIL 0 / SKIP 1 |
| 手写类型 | `node scripts/check-handwritten-api-types.mjs` | 0 命中 |
| 文档一致性 | `check-doc-consistency.mjs` / `check-doc-contract-status.mjs` / `check-doc-operation-refs.mjs` | 全部 exit 0 |
| apifox 产物 | `node .dsh/regen-apifox.cjs trade` / `prod` | 均 `MATCH` |
| OpenSpec | `openspec validate complete-trade-service --strict` | valid |

**结果（真机冒烟，脚本 `.tmp/smoke/smoke.cjs`，15 项全 PASS）**

| 验证点 | 结果 |
|---|---|
| 主链 | 下单（带收货信息）→ 列表 → 详情（买家可见收货地址，卖家 `403 + 2002`）→ 支付 → 发货 → 验收 → 同键重放验收（返回首次结果）→ 互评 → 时间轴（`PENDING_PAYMENT → PAID → SHIPPED → COMPLETED`）→ 取消 → 内部读（`reviewCount` / `positiveRate`） |
| 失败分支 | 缺收货信息 `400 + 1001`、缺幂等键 `400 + 1001`、内部读缺 Token `401` |

**自动流转真机证据**

| 场景 | 观测结果 |
|---|---|
| 过期未支付 | 订单自动 `CLOSED`、托管 `FROZEN → REFUNDED`、事件 `CANCELLED` 且 `actor_role=OPERATOR` |
| 超期待验收 | 订单自动 `COMPLETED`、托管 `RELEASED`、`accepted_at` 落值、事件 `ACCEPTED` 且 `actor_role=OPERATOR` |

**踩坑记录（供后来人）**：`order_202611.created_at` 由应用按 **UTC** 写入；若用 MySQL `NOW()`（本地时钟）改 `shipped_at` 造过期单，与扫描器的 UTC 判定**差 8 小时**，订单永远不会被自动确认——**造数必须用 `UTC_TIMESTAMP()`**。

**已知限制（如实登记，不当作通过）**：PC 整链路浏览器联调**未跑**——登录依赖 ACC 会话栈，而本地无 Redis 且 ACC 无种子账户；PC 侧以 **199 条组件测试 + 上述 API 级真机证据**双证，浏览器腿在同环境恢复 ACC 后补跑。

## 二、红项与归属

| # | 模块 | 现象 | 判定 | 归属 |
|---|---|---|---|---|
| R-1 | 前端 | `RankingsList.test.tsx > 3.2 > 外部改 URL 的 page 后列表跟到该页` 在**全量并发**下 5s 超时；隔离复跑 31/31 通过、该用例 602ms；**机器空闲后第二次全量 1533/1533 全绿**（1533 = 2026-11-21 首跑数，**历史来源**；前端最新实测 253 文件 / 3156 用例见文末「变更基线 · 2026-12-05」） | **负载下的偶发超时**，非产品缺陷（已复核）；但 5s 预算在慢机上偏紧 | 后续：`add-rankings-page` 收尾时把该用例改为显式 `waitFor` 超时。**状态更新 2026-11-26**：已被「一·续·3」的两次全量复跑取代——185 文件 / 2329 用例两跑全绿、无超时失败，R-1 现象未复现；证据见 `openspec/changes/close-pc-frontend-gate-debt/evidence/triage-2026-11-26.md` |
| R-2 | assist | `tests/contract/test_openapi_contract.py` 在干净环境 collection error：`ModuleNotFoundError: No module named 'yaml'`。`pyproject.toml` 的 `dev` extras 未声明 `pyyaml` | **真实依赖缺口**：干净克隆上该文件必然失败 | 后续变更：在 `services/assist/pyproject.toml` 的 `dev` extras 增 `pyyaml`。本次为取数在本地 venv 临时安装，**不代表干净环境通过** |
| R-3 | aicore | `tests/unit/test_task_runner.py` 挂起（>9 分钟无进展）；`faulthandler` 栈停在 `aicore/core/task_runner.py:1260 _drain_inflight`（由 `run_forever` 调用），位置在 `test_missing_handler_does_not_break_the_running_loop` 一带 | **产品代码疑似死等**：`_drain_inflight` 的等待条件可能永不满足 | 后续变更：单独排查 `_drain_inflight` 的退出条件与 stop 信号路径 |
| R-4 | aicore | 除挂起文件外：`test_layering.py` 8 个 error（`import-linter` fixture 起不来）、`test_trace.py` 1 个 error、`test_provider_mock.py` 2 个 failure | 前 9 个 error 更像**环境/依赖缺失**（`import-linter` 未在 venv 生效）；2 个 failure 待定性 | 后续：补齐 `import-linter` 依赖后复跑，再判定 2 个 failure |
| R-5 | gateway | `GatewayRoutingIntegrationTest.internalEndpointsNotReachableThroughGateway` 偶发 503（`accCircuitBreaker` 被同类 `routeTimeout` 用例打开，时序敏感）；把本次新增的 `ready` 行去掉复跑仍失败 | **既有用例隔离性缺陷**，与本次改动无关 | 后续：该用例独立熔断实例或加 `@DirtiesContext` |
| R-6 | profile | **已关闭 2026-11-22 18:04**。首跑 `ProfileRepositoryMysqlTest.everyTableSupportsInsertAndSelect:69` 期望 `["咖啡","徒步"]`、实得 `["咖啡", "徒步"]`：`profile.interests` 是 `JSON` 列，MySQL 规范化输出必带 `", "`，用例用逐字字符串比较因而必然失败（SQL 直查 JSON 列复现同现象）；连接本身正常 | **已关闭 · 用例断言缺陷**，非连接/环境问题、非产品缺陷（产品侧 `ProfileJson.interests(...)` 按 JSON 解析，不受空格影响） | 修复：测试改用 Jackson `readTree` 解析后按元素断言（元素数 2、`咖啡`、`徒步` 的语义保留，未放宽/删除断言）；修复后复跑同一条命令 → `Tests run: 1, Failures: 0, Errors: 0, Skipped: 0`、exit 0、`BUILD SUCCESS`。断言修复属 `src/test/**`，由 G2 执行，本台账仅登记 |

## 三、原工程历史数字（仅存档，不作本仓结论）

- gateway「164 用例 / jacoco 行 94.0% / 分支 84.0%」（2026-09-16，原仓库）
- acc「280 用例」、acc「515 用例」（2026-09-15 / 2026-11-20，原仓库）
- 「`pnpm test` → 119 文件 / 1529 用例」（2026-11-21 原仓库）

本仓首次基线为 **Java 1207 / 前端 1533 / assist 564 / aicore 1489+**（2026-11-21，**历史来源**；前端最新实测见文末「变更基线 · 2026-12-05」），与上述数字**不可直接比较**（服务数量、用例增删、执行范围都变了）。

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

## 变更基线 · implement-delivery-realtime

**日期**：2026-12-02　**范围**：任务 10.2（4 公开 + 1 内部 operation 真实请求冒烟）、任务 10.3（端到端动线）、任务 9.5（本节），以及 P-09 终态文案收尾。**不改任何 `services/**` 实现、`openspec/**` 与 CI 配置。**

**环境**

| 项 | 值 |
|---|---|
| OS | Windows 10 |
| JDK / Maven | 17 / 3.8.1 |
| Node / pnpm | 24.8.0 / 9.14.0 |
| MySQL | **8.0.35** @ `127.0.0.1:3307`（用户 `root`、空口令），库 `delivery`（Flyway V1 已就绪） |
| Redis | **无**（`DELIVERY_REDIS_URI` 留空）→ 进程内实现（`InMemoryStringRedisOps`）兜底，心跳去重与实时位置均为**单进程内存**、重启即丢；属 design R1 的预期行为，非缺陷 |
| 服务启动 | `mvn -q -B -pl services/delivery org.springframework.boot:spring-boot-maven-plugin:3.5.0:run` @ `8084`；`DELIVERY_INTERNAL_TOKEN=demo-internal-token`。根 pom **未声明** `spring-boot-maven-plugin`，故须写全限定坐标 |
| 执行权限 | 完全权限（danger-full-access） |

**门禁（实测数字，exit 全 0）**

| 门禁 | 命令 | exit | 用例 |
|---|---|---|---|
| 全量 Maven | `mvn -q -B verify` | 0 | `_common` 79 / `acc` 515（跳过 1）/ `cred` 468（跳过 2）/ `delivery` 150（跳过 40）/ `gateway` 195 / `prod` 426（跳过 9）/ `profile` 314（跳过 1）/ `trade` 325（跳过 51），全部 0 失败 |
| 子集回归 | `mvn -q -B -pl services/_common,services/acc,services/cred verify` | 0 | 1062 用例 0 失败 |
| DELIVERY 真库 | `DELIVERY_IT_MYSQL=true mvn -B -pl services/delivery test` | 0 | 150 用例 / 0 跳过 / 0 失败 |
| 分层 | `node scripts/check-java-layering.mjs --service delivery` | 0 | files=78 violations=0 |
| 契约漂移 | `node scripts/check-contract-drift.mjs` | 0 | PASS 8 / FAIL 0 / SKIP 1 |
| 手写类型 | `node scripts/check-handwritten-api-types.mjs` | 0 | 0 命中 |
| 文档一致性 | `node scripts/check-doc-consistency.mjs` | 0 | PASS 19 / FAIL 0 / SKIP 3 |
| 文档契约状态 | `node scripts/check-doc-contract-status.mjs` | 0 | PASS 12 / FAIL 0 |
| 前端全量 | `pnpm test` | 0 | 252 文件 / 3134 用例 |
| OpenSpec | `openspec validate --all --strict` | 0 | 21/21（本组复跑为 **22/22**、0 失败：`--all` 集合含 `change/complete-trade-service`；差值仅集合项数，非失败） |

**冒烟矩阵（真实 HTTP，`curl -i` 原始响应留证于 `.tmp/fanout/implement-delivery-realtime/smoke/`）**

实测订单：A=`D-121574381506789376`（骑手 20001）、B=`D-121574458971389952`（骑手 20002，送达成功单）、C=`D-121574459764113408`（骑手 20003，围栏失败单）、D=`D-121574718133239808`（骑手 20004，送达前后对照单）、演示单=`D-121574559840206848`。**5 个 operation 的成功与失败分支均未出现 `404` / `501`。**

| operation | 分支 | 请求（方法 + 关键头/体） | HTTP | code | 关键字段 |
|---|---|---|---|---|---|
| `POST /delivery/internal/orders` | 成功 | `X-Internal-Token` + `Idempotency-Key` + 7 个必填项 | **200** | **0** | `data.orderId=D-121574381506789376`、`data.status=DELIVERING` |
| 同上 | 缺幂等键 | 去掉 `Idempotency-Key` | **400** | **1001** | `data=null` |
| 同上 | 错 Token | `X-Internal-Token: wrong-token` | **401** | **2001** | `data=null` |
| 同上 | 同键不同单 | 复用同一 `Idempotency-Key` + 另一 `tradeOrderId` | **409** | **3008** | `data=null` |
| `POST /delivery/rider/location` | 成功 | `X-User-Id: 20001`，`orderId/lng/lat` | **200** | **0** | `acceptedAt=2026-12-02T11:33:36.658Z` |
| 同上 | 非本单骑手 | `X-User-Id: 99999` | **403** | **2002** | `data=null` |
| 同上 | 1 秒内重复 | 同一骑手紧邻第二次（窗口 1s） | **429** | **2004** | `data=null` |
| 同上 | 非 `DELIVERING` | 对已送达单 B 再心跳 | **422** | **3007** | `data.reason=STATUS_NOT_ALLOWED` |
| `GET /delivery/orders/{orderId}/rider-location` | 成功 | 买家 `X-User-Id: 10001` | **200** | **0** | `lng=114.510000`、`lat=38.040000`、`updatedAt=2026-12-02T11:33:36.658Z` |
| 同上 | 非本单买家 | `X-User-Id: 99999` | **403** | **2002** | `data=null` |
| 同上 | 送达后再查 | 对已送达单 B 查询 | **422** | **3007** | `data.reason=LOCATION_NOT_VISIBLE`，**响应不含经纬度** |
| `GET /delivery/orders/{orderId}/track` | 成功 | 买家 `X-User-Id: 10001` | **200** | **0** | `points[]` 每点 `lng/lat/at/hash`（64 位十六进制）、`hash`/`chainHead`/`chainTail`、`hasMore=false` |
| 同上 | 缺 `X-User-Id` | 不带头 | **401** | **2001** | `data=null` |
| 同上 | 非本单买家 | `X-User-Id: 99999` | **403** | **2002** | 响应体仅 `code/message/data=null/traceId/timestamp`，**无 `points`/`hash`/`chainTail` 任何轨迹字段** |
| `POST /delivery/rider/orders/{orderId}/status` | 成功 | 骑手 20002，`{action:DELIVERED}`，最后心跳距送达点 0m | **200** | **0** | `data.status=DELIVERED` |
| 同上 | 围栏外 | 骑手 20003 最后心跳 (114.400000, 38.000000) 距送达点远超 200m | **422** | **3007** | `data.reason=GEOFENCE_FAILED`，**状态不变**（随后买家查询仍 `200`） |
| 同上 | 非本单骑手 | `X-User-Id: 99999` | **403** | **2002** | `data=null` |
| 同上 | 非法动作 | `{action:CANCEL}`（契约枚举外，用例层判定） | **422** | **3007** | `data.reason=STATUS_NOT_ALLOWED` |

**端到端动线（任务 10.3）**

1. 既有脚本一条命令跑完整链路（exit 0）：

   ```bash
   node scripts/delivery-rider-demo.mjs
   ```

   关键输出：`[3/6]` 12 点折线心跳 `#01/12 … #12/12` 全 `200 code=0`；`[4/6]` 送达前买家查询 `200` `lng=114.5186 lat=38.0452`；`[5/6]` 送达 `200 status=DELIVERED`（终点距送达点 0.0m ≤ 围栏 200m）；`[6/6]` 送达后买家查询 `422 code=3007 reason=LOCATION_NOT_VISIBLE`；收尾行 `12 次心跳 + 1 次送达`，订单 `D-121574559840206848`。

2. 紧接脚本用 `curl` 取该单完整轨迹（买家头）：

   ```bash
   curl -i -s "http://127.0.0.1:8084/delivery/orders/D-121574559840206848/track" -H 'X-User-Id: 10001'
   ```

   返回 `200 code=0`：`points` 长度 **12**、`hasMore=false`、每点 64 位十六进制 `hash`；`chainHead=2c60dc2e35ecb9b123c0c0616f5c2da03e308dea6704defebf1e422733779574`、`chainTail=f581a3e5c2f55f8be6e820b332d27e3e7b90db3cc6b5c24f00bdad1eca201af8`（= `hash` = 末点 `hash`）。

3. 链哈希校验（口径同 `_common` 的 `HashChainService`）：`hash_i = SHA-256(prevHash + "|" + orderId + "|" + lng(6 位小数) + "|" + lat(6 位小数) + "|" + epochMillis(at))`，`prevHash` 首点取创世哈希 `SHA-256(""|"GENESIS"|0)`，逐点前推。用 `node -e` 复算（`crypto.createHash('sha256')`）：

   ```bash
   node -e '
   const fs=require("fs"), crypto=require("crypto");
   const raw=fs.readFileSync("B-track.txt","utf8");
   const d=JSON.parse(raw.slice(raw.indexOf("{"))).data;
   const sha=(s)=>crypto.createHash("sha256").update(Buffer.from(s,"utf8")).digest("hex");
   const genesis=sha(""+"|"+"GENESIS"+"|"+0);
   let prev=genesis, ok=true;
   d.points.forEach((p)=>{const exp=sha(prev+"|"+d.orderId+"|"+p.lng.toFixed(6)+"|"+p.lat.toFixed(6)+"|"+Date.parse(p.at));ok=ok&&(exp===p.hash);prev=p.hash;});
   console.log("points="+d.points.length, "chainHeadOK="+(d.chainHead===genesis), "chainTailOK="+(d.chainTail===d.points.at(-1).hash), "ALL_CHAIN_VALID="+ok);
   process.exit(ok?0:1);'
   ```

   结论：`#01…#12` 全部 `MATCH`；`chainHead` = 创世哈希；`chainTail` = 末点 `hash` = `data.hash`；`ALL_CHAIN_VALID=true`。

4. 送达前后对照（另造单 D，纯 `curl`，同一订单）：

   ```bash
   curl -i -s "http://127.0.0.1:8084/delivery/orders/D-121574718133239808/rider-location" -H 'X-User-Id: 10001'   # 送达前
   curl -i -s "http://127.0.0.1:8084/delivery/orders/D-121574718133239808/rider-location" -H 'X-User-Id: 10001'   # 送达后
   ```

   送达前 `200 code=0` 且带 `lng=114.518600/lat=38.045200/updatedAt`；送达后 `422 code=3007 data.reason=LOCATION_NOT_VISIBLE`——「送达前可见 → 送达后切断」成立。

**已知缺口与偏差**

- `er.md` §6.3 的 `delivery_track` **无 `seq` / `prev_hash` 列**：链序由 `(at, track_id)` 稳定游标表达，客户端不持时间/月份参数（design R20）。
- **405 未在契约声明**：地址存在但方法不匹配时实现为 `405 + 3006`（R24），契约只列 404/500/503，属登记缺口而非实现漂移。
- `riderName` **本期不返回**（design D3：本期不建 `rider_profile`，骑手身份只认 `delivery_order.rider_account_id`），契约字段保留为可选。
- **SSE / 轨迹抽稀 / 按月分表 / `rider_profile` / `delivery_alert` 本期未实现**（开关与后续设计保留；前端按 5s 短轮询兜底）。
- 金额两列（`total_amount` / `delivery_fee`）为**占位 `0.00`**：本期 DELIVERY 不计算、不结算（红线 R-01 / R4，`P-02` 待定）。
- 根 pom **未声明 `spring-boot-maven-plugin`**：起服务必须写全限定坐标（`org.springframework.boot:spring-boot-maven-plugin:3.5.0:run`），否则 `mvn spring-boot:run` 找不到前缀。
- **跨变更修复（本变更收口时做出，1 行、测试支撑）**：`services/trade` 的 `OrderAutoFlowSchedulerTest` 因 `InMemoryTradeDb` 缺省月表**硬编码 `2026-11`** 而随日历腐烂，改为 `YearMonth.now(ZoneOffset.UTC)`。

## 变更基线 · align-delivery-docs-and-add-distance

**日期**：2026-12-04　**范围**：文档对齐（第 1 组）、契约 v1.4.0 与派生重生成（第 2 组）、服务端距离（第 3 组）、P-09 距离展示（第 4 组）、集成验证（第 5 组：5.2 冒烟 / 5.3 演示已过，5.1 全量门禁见下表红项）。**不改 `services/prod`、`services/acc` 的既有实现**。

**环境**

| 项 | 值 |
|---|---|
| OS | Windows 10 |
| JDK / Maven | 17.0.2 / 3.8.1 |
| Node / pnpm | 24.8.0 / 9.14.0 |
| MySQL | 8.0.35 @ `127.0.0.1:3306`（用户 `root`）；库 `delivery` 本次新建，Flyway V1 启动时自动建表 |
| MariaDB | 10.x @ `127.0.0.1:3308`（用户 `root`、口令 `changeme`，库 `acc`）——ACC 真库用例的 `ACC_DB_URL` 指向此处 |
| Redis | **无**（`DELIVERY_REDIS_URI` 留空）→ 进程内实现兜底，属 design R1 的预期行为 |
| 服务启动 | `java -jar services/delivery/target/delivery-0.1.0-SNAPSHOT.jar` @ `8084`；`DELIVERY_INTERNAL_TOKEN=demo-internal-token`；`SERVER_PORT=8084`、`DELIVERY_DB_URL` 指向 3306 的 `delivery` 库 |
| 执行权限 | 完全权限（danger-full-access） |

**门禁（2026-12-04 实测）**

| 门禁 | 命令 | exit | 用例 / 结果 |
|---|---|---|---|
| 分层 | `node scripts/check-java-layering.mjs --service delivery` | 0 | files=79 violations=0 exempted=0 |
| 契约漂移 | `node scripts/check-contract-drift.mjs` | 0 | PASS 8 / FAIL 0 / SKIP 1（delivery 38 个 operation 两侧一致） |
| 手写类型 | `node scripts/check-handwritten-api-types.mjs` | 0 | 0 命中（353 个生成符号、243 个对象型 schema） |
| 文档一致性 | `node scripts/check-doc-consistency.mjs` | 0 | PASS 19 / FAIL 0 / SKIP 3 |
| 文档契约状态 | `node scripts/check-doc-contract-status.mjs` | 0 | PASS 12 / FAIL 0（未判定行 79、跳过表 11） |
| OpenSpec | `openspec validate --all --strict` | 0 | 26 passed / 0 failed |
| delivery 模块 | `mvn -q -B -pl services/delivery -am test` | 0 | 154 用例 / 0 失败 / 40 跳过 |
| 前端 · 小程序包 | `pnpm --filter @minsheng/miniprogram test` | 0 | 65 文件 / 743 用例 |
| 前端 · 物流与契约 | `pnpm --filter @minsheng/miniprogram exec vitest run src/pages/logistics src/demo/contract.spec.ts` | 0 | 7 文件 / 90 用例 |
| 全量 Maven | `mvn -q -B verify`（带 `ACC_DB_URL` 指向 3308 的 `acc` 库） | **1** | `acc` 523 例 0 失败；**`prod` 426 例 1 失败**：`ItemDetailTest.detailAggregatesItemAndSupplierProfile` 期望 `creditScore=92.0`、实际 `0.0`，单测定向复跑仍失败（确定性）。归属：`services/prod/{ItemDetailQuery,CredClient,OutboundClientConfiguration}.java` 的 mtime 为 2026-12-04 16:30–16:31，早于本变更开工（16:43），属仓库既有未提交改动；本变更未触碰 `services/prod/**` 任何代码 |
| 全量前端 | `pnpm test` | **1** | 253 文件 / 3156 用例，**1 例偶发失败**：`apps/pc/src/routes/acceptance.test.tsx` 的 CONSUMER `/shops` 渲染断言；定向复跑该用例 2/2 通过。另一次全量跑为 2 例失败且失败用例不同（`/` 与 `/shops`），判为并发负载下的偶发，非本次变更引入（该文件与消费端 PC 页面均未被本变更改动） |

**冒烟（真实 HTTP，`8084`）**

1. 端到端演示（任务 5.3，一条命令跑完心跳 → 送达），exit 0：

   ```bash
   node scripts/delivery-rider-demo.mjs
   ```

   关键输出：`#01/12 距收货点 949 m` → `#02 860` → `#03 770` → `#04 682` → `#05 595` → `#06 509` → `#07 423` → `#08 338` → `#09 253` → `#10 169` → `#11 84` → `#12 0 m`；收尾行「12 次心跳 + 1 次送达 + 距离随心跳收敛」；`[4/6]` 送达前查询 `200 code=0 distanceMeters=0 dropoff=裕华区 XX 路 88 号`；`[6/6]` 送达后 `422 code=3007 reason=LOCATION_NOT_VISIBLE`。

2. 送达后与越权两条原始响应（任务 5.2，订单 `D-122307064109203456`）：

   ```bash
   curl -i -s "http://127.0.0.1:8084/delivery/orders/D-122307064109203456/rider-location" -H 'X-User-Id: 10001'
   curl -i -s "http://127.0.0.1:8084/delivery/orders/D-122307064109203456/rider-location" -H 'X-User-Id: 99999'
   ```

   第一条：`HTTP/1.1 422`，body `{"code":3007,"message":"状态不允许该操作","data":{"reason":"LOCATION_NOT_VISIBLE"}}`——**响应体不含 `lng` / `lat` / `dropoff` / `distanceMeters`**。
   第二条：`HTTP/1.1 403`，`{"code":2002,"message":"无权限 / 越权","data":null}`——非本单买家拿不到收货点与距离。

**已知缺口与偏差**

- 5.1 的两条红均为**既有状态**（`prod` 的未提交改动 + PC 消费端路由用例在并发下的偶发），本变更八类门禁中的六类（分层 / 契约漂移 / 手写类型 / 文档一致性 / 文档契约状态 / OpenSpec）与 delivery 模块、小程序包全绿。
- `mvn -q -B verify` 在 `acc` 上依赖 `ACC_DB_URL`（`enable-acc-real-datasource` 的既有前置：不配即占位数据源、DB 调用明确失败）；本机用 3308 的 MariaDB 满足。
- 距离为**球面直线估算**（Haversine + `Math.round` 到米），不是路径规划距离；页面与文档均标「直线估算」，不承诺准确 ETA。
- `distanceMeters` / `dropoff` 均可选；收货坐标或 `address_detail` 为空时整组为 `null`（不抛 500），页面整行不渲染。

## 变更基线 · 2026-12-05 · 前端全量复跑（`verify-frontend-e2e-acceptance` 任务 4.4 取数）

**日期**：2026-12-05（commit `c1c7fef`，只读跑，未改源码/配置）　**范围**：只跑前端全量 `pnpm test` 与失败文件的隔离复跑，用于把根 `README.md` 与本节 §一 / §二 / §三 的「1533」等旧口径按当前实测改写或标「历史来源」；未跑 Java / Python。

**环境**

| 项 | 值 |
|---|---|
| OS | Windows 11（`10.0.26300`） |
| Node / pnpm | v24.8.0 / 9.14.0 |
| 执行权限 | 完全权限（danger-full-access） |
| 备注 | 同机另有文档类任务并行（写域不重叠、不改测试面）；本节是**追加行**，不覆盖 §一 的 2026-11-21 历史行 |

**结果**

| 模块 | 命令 | 退出码 | 文件 | 总数 | 通过 | 失败 | 备注 |
|---|---|---|---|---|---|---|---|
| 前端全量 | `pnpm test` | **1** | 253 | **3156** | 3155 | **1** | `Test Files 1 failed / 252 passed`；耗时 **857.01 s**；唯一失败在 `apps/pc/src/routes/acceptance.test.tsx:525`（`expectReachable` 的 `findByRole('heading')` 超时），与「变更基线 · align-delivery-docs-and-add-distance」2026-12-04 登记的偶发签名相同（该次也记 253 文件 / 3156 用例） |
| 失败文件隔离复跑 | `npx vitest run apps/pc/src/routes/acceptance.test.tsx` | **0** | 1 | 42 | 42 | 0 | 耗时 124.13 s，全通过；确认全量里的 1 例是并发负载下的偶发（非产品缺陷，与 R-1 同类） |

**口径（本轮结论）**：前端全量**当前实测 = 253 文件 / 3156 用例**（2026-12-04 与 2026-12-05 两次独立跑，文件数与用例数一致）。旧用例数 1533 只属 2026-11-21 首跑（**历史来源**），已在 §一 / §二 R-1 / §三 对应行标注并指向本节；根 `README.md` 中三处过时口径（pageId 组件覆盖数、小程序交付状态、用例数）同批按实测改写。

## 变更基线 · 2026-12-05 · 前端端到端验收（`verify-frontend-e2e-acceptance` 任务 4.3 台账）

**日期 / 基线**：2026-12-05（Asia/Shanghai），HEAD `c1c7fef`，工作区含同变更其他任务的未提交文档改动。**范围**：登记本轮验收的**环境、依赖端口、服务探活、两端结论计数、门禁退出码**；本节只追加、不改上节（4.4）与历史行。取证明细分别在 `docs/frontend/端到端验收手册.md`（命令与服务矩阵）、`apps/miniprogram/docs/04-逐页点验清单.md`（14 页 + 8 项人工）、`docs/frontend/联调切换清单.md` §4.1–§4.4（PC 36 行）；本节只汇总数字与退出码，**未执行**项一律显式写「未执行」。

**环境（工具链）**

| 项 | 值 |
|---|---|
| OS | Windows 10.0.26300（Windows 11，`10.0.26300` 内核版本号口径） |
| Node / pnpm | 24.8.0 / 9.14.0 |
| JDK | 17.0.2 |
| Docker | 29.6.2（Docker Desktop） |
| 服务编排 | 9 个服务 = 7 个 Java（`scripts/run-service.mjs` 起，端口按 `docs/联调口径/env.md` E-09）+ 2 个 Python（各自目录 `.venv` 起 uvicorn） |
| 前端 dev | PC `http://localhost:5173`（Vite；`127.0.0.1` 被解析为 `::1`，探活与浏览器一律用 `localhost`） |

**Docker 依赖（`infra/docker-compose.yml`）**

| 容器 | 镜像 / 版本 | 宿主端口 → 容器 | 凭据 | 库 / 用途 | 健康 |
|---|---|---|---|---|---|
| `minsheng-mysql` | MySQL 8.0.35 | 3307 → 3306 | root / changeme | 库 `acc` / `cred` / `prod` / `trade` / `profile` / `delivery` / `aicore`（7 个） | healthy |
| `minsheng-redis` | Redis 7 | 6379 → 6379 | 无 | ACC 会话（`ACC_SESSION_STORE=redis`）、秒杀凭证、DELIVERY 骑手位置 | healthy |

**服务探活（9 服务 + PC dev，2026-12-05 本机实测）**

| 服务 | 端口 | 探活口径 | 本轮结果 |
|---|---|---|---|
| ACC | 8080 | `GET /acc/captcha` | 200 + `code=0` |
| GATEWAY | 8081 | `GET /gateway/health` | 200 `{"status":"UP","redis":"up"}`（启动完成前曾短暂 503） |
| ASSIST | 8082 | `GET /assist/health` | 200 + `code=0`（sessions / config 均 true） |
| AICORE | 8083 | `GET /health` | 200 `{"status":"ok"}` |
| DELIVERY | 8084 | `GET /health` | 200 + `code=0` |
| CRED | 8085 | **无 `/health`**（`GET /health` = 500 + 5000 属预期）；改 `GET /cred/merchants` 带 `X-Internal-Token` + `X-User-Id:1001` + `X-User-Role:ADMIN` | 200 + `code=0`（裸请求 401 + 2001，证明鉴权在生效） |
| PROD | 8086 | `GET /health` | 200 + `code=0`（**公开读另判**：`/prod/items*` 经网关 504 + 5002，见 P-50） |
| TRADE | 8087 | `GET /health` | 200 + `code=0` |
| PROFILE | 8088 | `GET /health` | 200 + `code=0` |
| PC dev | 5173 | `http://localhost:5173` | 200（`127.0.0.1` 绑定为 `::1`，须用 `localhost`） |

探活口径的三条判读：GATEWAY 的 503 只出现在启动完成前，就绪后即 200，不计缺陷；CRED 无 `/health` 是服务现状，500 + 5000 属预期，故用带信任头的读端点证明「进程 + 鉴权 + DB」三段都通；PROD `/health` 绿**不等于**商品公开读通——`/prod/items*` 的 504 + 5002 是 PROD→CRED 出向未转发身份头（P-50），两者分开记。

**本轮环境处置（照此可复现）**

1. AICORE 初次起时库空：`alembic -c alembic.ini upgrade head` + `scripts/apply_ddl.py` 补齐 9 张业务表与月度分表 `ai_task_202612`。补齐后 OCR 主链路通：`POST /aicore/ocr` → 202 + `code=0`、`GET /aicore/tasks/{id}` → 200 + `code=0`；`uploads` / `adopt` / `corrections` 仍 404 + 3006（P-42 未收敛，故 P-42 不关闭）。
2. ACC 种子账户：`node scripts/seed-acc-account.mjs 13800001111 1001` 导入 3307 的 `acc` 库；登录链（取码 → verify → miniprogram/login）`code=0` 且 `accessToken` / `refreshToken` 均存在，同票重放 401 + 2001，重新取码可再次登录。
3. 为让 PC 经营 / 监管页面过权限，本地库另建 MERCHANT `13800002222`（`acc.account 100001` 改绑）与 REGULATOR `990001`（`13900001111`）；原 100001 行的备份在 `.tmp/acceptance/account-100001-backup.tsv`（**仅本地库，不入库、不进版本控制**）。

**小程序 14 页结论计数**

| 结论 | 页数 | 页面（括号内为阻塞登记号，非页号） |
|---|---|---|
| 已联调（HTTP 等价） | **6** | P-01、P-03、P-04、P-05、P-06、P-13 |
| 被缺口阻塞 | **8** | P-02（P-50）、P-07（P-57）、P-08（P-42）、P-09（**P-61** 入口形态）、P-10（P-50/P-52/P-53）、P-11（P-50）、P-12（P-50/P-59）、P-14（P-59/P-53） |
| 需真机补 | **0** | —（14 页层面无；真机项按「项」计入下表 8 项人工的 2 项） |
| 自动化通过（未联调） | **0** | — |

行校验：6 + 8 + 0 + 0 = 14。口径：`已联调` = 数据路径经网关打到真实服务并有状态码 + 业务码记录（HTTP 等价），**不含**工具内点击与页面文本（工具会话未取得页面文本，见 04 清单 §七）；不写「整页无遗留问题」。
混合页脚注：**P-13 按「已联调」计**（读 200，写被 P-59 阻塞）；**P-09 按「被缺口阻塞」计**（配送单号 `200 / code=0`，但端侧传交易单号 → `404 + 3006`，依据 `口径 P-61`，见 `docs/联调口径/pending.md`）。

**小程序 8 项人工结论计数（`04-逐页点验清单` §四）**

| 结论 | 项数 | 项 |
|---|---|---|
| 未完成（**未执行**） | **3** | ① P-02 断网入口；② P-01 验证码展示与「重新获取」/「换一张」（服务端侧取码 → verify → login 已验，端侧按钮未点）；③ P-04 → P-10 → P-12 页面栈前进 / 返回（工具自动化只到 `currentPage` 读取，`text` 提取 60s 超时） |
| 部分完成 | **0** | —（原「部分完成 1」的 P-01 验证码项已按 04 清单 §四并入「未完成」） |
| 需真机补（**未执行**） | **2** | 软键盘遮挡与长列表滚动；P-09 真机地图（层级 / 标记平移 / 断流计时） |
| 被缺口阻塞 | **3** | P-08 OCR 选图上传（P-42）；P-12 模拟支付标注（P-50）；P-13 → P-14 评价回显（P-53 + P-59） |

行校验：3 + 0 + 2 + 3 = 8。三项「未完成」与两项「需真机」本轮**均未执行**，未勾成通过。

**PC 36 行结论计数（`联调切换清单` §4.1–§4.3）**

| 端 | 行数 | 已联调 | 被缺口阻塞 | 需真机补 | 不适用 |
|---|---|---|---|---|---|
| 经营端（6 页） | 19 | 12 | 7 | 0 | 0 |
| 监管端（4 页） | 6 | 4 | 2 | 0 | 0 |
| 公共（3 页） | 11 | 2 | 8 | 0 | 1 |
| **合计** | **36** | **18** | **17** | **0** | **1** |

反查：列和 18 + 17 + 0 + 1 = 36；分端 19 + 6 + 11 = 36；经营 12 + 7 + 0 + 0 = 19；监管 4 + 2 + 0 + 0 = 6；公共 2 + 8 + 0 + 1 = 11。

- 经营阻塞 7：`GET /prod/items`、`GET /prod/items/{itemId}`、秒杀列表、秒杀详情（P-50，504 + 5002）；`GET /prod/items/{itemId}/skus`（P-52，500 + 5000）；`POST /prod/items/{itemId}/delist`（P-51，500 + 5000）；`POST /trade/orders/{orderId}/accept`（P-59，403 + 2003，MFA 无样本）。
- 经营需真机 0：`accept` 已按手册口径改判「被缺口阻塞（P-59）」——`403 + 2003` 是样本 / 二次鉴权限制，不属「需真机补」专属的软键盘 / 真机地图类。
- 监管阻塞 2：`GET /acc/funds/audit`（P-55，504 + 5002）、`POST /acc/funds/reconcile`（P-56，502 + 4002）。
- 公共阻塞 8：`GET /acc/captcha`（P-40，响应无 image / backgroundImage）+ 助手 7 个 operation（P-57，403 + 2002）。
- 公共不适用 1：异常页（框架内静态渲染，不取数），不属于四档。
- 已联调 18 = 经营 12 + 监管 4 + 公共 2（`POST /acc/captcha/verify`、`POST /acc/auth/login`）。

**门禁退出码（2026-12-05，HEAD `c1c7fef`）**

| 门禁 | 命令 | 退出码 | 统计 | 来源 |
|---|---|---|---|---|
| OpenSpec | `openspec validate --all --strict` | 0 | 27 passed / 0 failed | 4.4 组实跑；本节未复跑 |
| 文档一致性 | `node scripts/check-doc-consistency.mjs` | 0 | PASS 19 / FAIL 0 / SKIP 3 | 4.4 组实跑；本节写入前复跑同值 |
| 文档契约状态 | `node scripts/check-doc-contract-status.mjs` | 0 | PASS 12 / FAIL 0 | 4.4 组实跑；本节未复跑 |
| 文档接口引用 | `node scripts/check-doc-operation-refs.mjs` | 0 | PASS 66 / FAIL 0 | 4.4 组实跑；本节未复跑 |
| 前端 lint | `pnpm lint` | 0 | — | 4.4 组实跑；本节未复跑 |
| 前端全量单测 | `pnpm test`（vitest） | **1** | 253 文件 / 3156 用例（3155 通过 / 1 失败）；1 例并发负载下偶发超时，位置 `apps/pc/src/routes/acceptance.test.tsx:525` | 4.4 组实跑；明细见上节「前端全量复跑」 |
| 失败文件隔离复跑 | `npx vitest run apps/pc/src/routes/acceptance.test.tsx` | 0 | 42 / 42 通过 | 4.4 组实跑 |
| 小程序定向单测 | `pnpm -F @minsheng/miniprogram exec vitest run src/pages/seckill` | 0 | 5 文件 / 38 用例 | 4.4 组实跑 |

全量单测 exit 1 的唯一原因是上表那一例偶发（隔离复跑 42/42 全过），与 R-1 同类，不计为回归；其余 7 条门禁均 exit 0。

**本轮未执行（显式标注，不省略）**

| 项 | 状态 |
|---|---|
| Java 全量 `mvn -q -B verify` | **未执行**（本轮不跑 Java） |
| Python 全量（assist / aicore pytest） | **未执行** |
| 小程序全量 `pnpm -F @minsheng/miniprogram test` | **未执行**（只跑上表定向 5 文件 / 38 用例） |
| `pnpm typecheck` | **未执行** |
| 真机项（软键盘、真机地图） | **未执行**（本轮无真机） |
| 小程序 8 项人工中「未完成」3 项（断网入口、验证码「换一张」、页面栈前进 / 返回） | **未执行**（工具自动化只到 `currentPage` 读取） |
| 工具内页面点验（页面文本、验证码「换一张」、页面栈点击链） | **未执行**（工具会话未取得页面文本 / 点击链超时） |

**本轮缺口与口径**：P-50~P-62 共 13 条已登记进 `docs/联调口径/pending.md`（含 SKU P-52、评价聚合 P-53、秒杀写 P-54、资金窗 P-55、对账通道 P-56、助手角色大小写 P-57、merchantId P-58、跨端样本 P-59、CRED 幂等 P-60；P-61 为 P-09 物流入口把**交易单号**当配送单号传 → `404 + 3006`；P-62 为 PROD 秒杀扣减闸门 `ValueOutput.set(long)` 内部异常，此前误归 P-50）；P-42 复核未收敛（表补齐、OCR 主链路已通，但 `uploads` / `adopt` / `corrections` 仍 404 + 3006），故不关闭。两端所有计数按四档口径登记，未出现把多档合并写成「通过」的行。

## 变更基线 · 2026-12-05 全量 verify（收口复核）

**日期**：2026-12-05　**范围**：HEAD 全量 `mvn -B verify`。**不改任何 `src/**`**；前端与 Python 本轮未跑（见末段）。

**环境**

| 项 | 值 |
|---|---|
| OS | Windows 11 Home China（`10.0.26300`） |
| JDK / Maven | 17.0.2 / 3.8.1 |
| 依赖件 | MySQL 3307 / Redis 6379（本机 Docker，验收会话所起） |
| 前置处理 | 8080–8088 被 6 个验收遗留服务（acc/gateway/cred/prod/trade/profile 打包 jar）占用；先全部停止。`RealDbAssemblyTest` 因 8080 被占曾 1 error，停服后复跑通过 |
| 执行权限 | 完全权限（danger-full-access） |

**结果（`BUILD SUCCESS`，exit 0，约 9.5 min）**

| 模块 | 总数 | 通过 | 跳过 | 失败 |
|---|---|---|---|---|
| msz-common | 79 | 79 | 0 | 0 |
| acc | 555 | 555 | 2 | 0 |
| gateway | 195 | 195 | 0 | 0 |
| cred | 468 | 468 | 2 | 0 |
| prod | 426 | 426 | 9 | 0 |
| trade | 325 | 325 | 51 | 0 |
| delivery | 154 | 154 | 40 | 0 |
| profile | 314 | 314 | 1 | 0 |
| **合计** | **2516** | **2516** | **105** | **0** |

跳过项均为真库门控（`*_IT_MYSQL` 未设），不是失败。

**未执行**：`pnpm test` 全量（验收会话已跑 253 文件 / 3156 用例，1 例并发偶发、隔离复跑 42/42 通过）、`pnpm typecheck`、Python pytest（assist / aicore）。

## 变更基线 · 2026-12-05 · wire-trade-delivery（G4 · 契约产物 + 文档回写 + 门禁）

**日期**：2026-12-05　**范围**：`wire-trade-delivery` 第 4 / 5 组（任务 4.1 契约产物重生成、4.2 文档回写、5.1–5.3 门禁与基线）。**不改任何 `src/**` 代码**、不改 `openspec/**` 工件与 `tasks.md`；前端与 Python 本轮未跑（见末段）。

**环境**

| 项 | 值 |
|---|---|
| OS | Windows 11 Home China（`10.0.26300`） |
| JDK / Maven | 17.0.2 / 3.8.1 |
| 依赖件 | MySQL 3307 / Redis 6379（本机 Docker，已在监听） |
| 端口 | 8082 / 8083 / 8084 有历史会话遗留服务在监听；trade / prod 用例走 `RANDOM_PORT`，未冲突 |
| 执行权限 | 完全权限（danger-full-access） |

**结果（`mvn -B -pl services/trade,services/prod -am test`，`BUILD SUCCESS`，exit 0，约 3.5 min）**

| 模块 | 总数 | 通过 | 跳过 | 失败 |
|---|---|---|---|---|
| msz-common（`-am` 依赖） | 79 | 79 | 0 | 0 |
| prod | 437 | 437 | 9 | 0 |
| trade | 344 | 344 | 51 | 0 |
| **合计** | **860** | **860** | **60** | **0** |

跳过项均为真库门控（`*_IT_MYSQL` / `TRADE_IT_MYSQL` 未设）与真机项，不是失败。同轮另跑 `mvn -q -B -pl services/trade,services/prod -am verify` 复核 `verify` 阶段（打包与后续插件；`-q` 不打汇总行，以 **exit 0** 为准）。

**门禁（逐条实跑，全部 exit 0）**

| 门禁 | 命令 | 退出码 | 关键输出 |
|---|---|---|---|
| 契约漂移 | `node scripts/check-contract-drift.mjs` | 0 | `PASS 8 / FAIL 0 / SKIP 1`（9 份契约无 FAIL；`SKIP gateway 无 apifox 产物` 为脚本既定口径，非失败）；trade 19/19、prod 18/18 个 operation 两侧一致 |
| 文档一致性 | `node scripts/check-doc-consistency.mjs` | 0 | `PASS 19 / FAIL 0 / SKIP 3`（`无差异。`；trade README v1.5.0 = openapi 1.5.0、接口数 19；prod README v1.4.0 = openapi 1.4.0、接口数 18） |
| 文档契约状态 | `node scripts/check-doc-contract-status.mjs` | 0 | `PASS 12 / FAIL 0 / 未判定行 79 / 跳过表 11`（`无差异。`） |
| 文档 operation 引用 | `node scripts/check-doc-operation-refs.mjs` | 0 | `PASS 116 / FAIL 0 / SKIP 0`（prod 25/25、trade 16/16 命中） |
| 手写类型 | `node scripts/check-handwritten-api-types.mjs` | 0 | 15 份生成声明参与比对，`结果:0 命中` |
| Java 分层 | `node scripts/check-java-layering.mjs` | 0 | `LAYERING_CHECK services=10 files=938 violations=0 exempted=60 baselineEntries=23` |
| OpenSpec（本变更） | `openspec validate wire-trade-delivery --strict` | 0 | `Change 'wire-trade-delivery' is valid` |
| OpenSpec（全仓） | `openspec validate --all --strict` | 0 | `Totals: 25 passed, 0 failed (25 items)` |

**契约产物**

| 产物 | 结果 |
|---|---|
| `services/trade/docs/openapi.yaml` | `info.version` 1.2.0 → **1.5.0**（Ruling 目标值；纯增字段：`receiverLng` / `receiverLat` 成对可选、`deliveryOrderId` 只读，公开 operation 仍 19 个） |
| `packages/api-client/src/generated/trade.d.ts` | 重生成，88804 B（含 `receiverLng` / `receiverLat` / `deliveryOrderId`） |
| `packages/api-client/src/generated/prod.d.ts` | 重生成，字节不变（prod 公开 `paths` 未变，仅内部附录与表列变化） |
| `services/trade/docs/openapi.apifox.json` | 由 `.dsh/regen-apifox.cjs trade --write` 重导出，416253 B |
| `services/prod/docs/openapi.apifox.json` | `.dsh/regen-apifox.cjs prod` 复核 = `MATCH`（G2 已重导出，395225 B） |

**未执行（如实登记）**

- **Python**：`assist` / `aicore` 的 pytest 未跑（本变更不触 Python 服务）。
- **前端全量**：`pnpm test` / `pnpm typecheck` 未跑（本变更只改生成类型与文档，未改前端源码）。
- **真机联调**：未做真机 / 真实 DELIVERY 端到端（前端地图选点未交付，TRADE 侧仅 API 直传坐标可验证；取货点三列登记责任见 `P-63`）。

**父会话收口复核（2026-12-05 · G5 之后的全量 verify）**

- `mvn -B verify` → **BUILD SUCCESS**，8 模块 **2556 用例 / 0 失败 / 105 跳过**：`_common` 79 / `acc` 555（跳 2）/ `gateway` 195 / `cred` 468（跳 2）/ `prod` 437（跳 9）/ `trade` 354（跳 51）/ `delivery` 154（跳 40）/ `profile` 314（跳 1）。
- 与本文件上一小节的差异：trade **344 → 354**（G5 补 10 例：地址超长 1、空串/null 坐标 2、C-21 客户端 5、V5 迁移 2），其余模块数字不变。
- `check-doc-consistency`（PASS 19）/ `check-doc-contract-status`（PASS 12）/ `openspec validate --all --strict`（25/25）同批复跑均 exit 0。
- 空串坐标口径（G5 裁决）：Jackson 2.19 把 `""` 强转为 `null`，服务层收不到空串，故 `""` 成对等价「未携带」→ `200` 且不建单；契约只声明「可选/成对」，未声明空串语义，按已记录行为处理，不改绑定层。

## 变更基线 · 2026-12-13 · close-backlog-and-fix-cred-subject-id（A 组落盘后的干净树基线）

**日期**：2026-12-13　**范围**：本变更任务 2.1 —— 在 A 组七个提交落盘后的**干净工作区**上复跑前端全量门禁，建立「哪些红是新的」基线事实。**未改任何 `services/**` 实现、`openspec/**` 工件与 CI 配置**（本小节只追加台账）。

**提交基线**（A 组，工作区已干净）

| 提交 | 内容 | 规模 |
|---|---|---|
| `d4f094d` | `fix(miniprogram)` 小程序端侧 + `fix-miniprogram-page-defects` 工件 | 68 文件 / +4267 −440 |
| `564b24d` | `feat(prod)` SKU / 评价只读聚合 + `V5__sku.sql` | 27 文件 / +1268 −29 |
| `399a848` | `feat(aicore)` OCR 上传与采纳端点 | 18 文件 / +1172 −36 |
| `e8f382a` | `docs(tech)` 十个服务技术文档 + 门禁脚本 | 17 文件 / +10509 −16 |
| `6d56396` | `chore(qa)` 口径台账与缺陷清单回写 | 17 文件 / +1648 −18 |
| `914fc01` | `feat(prod,common,assist)` 出向身份头 + Redis 整数解码 | 21 文件 / +485 −56 |
| `214e2cc` | `feat(shared)` 分钟级时间格式化 + `.gitignore` 补 `/resume/` | 3 文件 / +65 −0 |

**前端全量门禁（干净树复跑）**

| 命令 | 退出码 | 计数 |
|---|---|---|
| `pnpm lint` | **0** | eslint 无输出 |
| `pnpm typecheck` | **0** | 5 个 tsconfig 全部通过（pc / shared / api-client / ui / miniprogram） |
| `pnpm test` | **1** | Test Files **1 failed / 256 passed（257）**；Tests **1 failed / 3297 passed（3298）**；Duration 971.40s |
| `pnpm --filter @minsheng/miniprogram test` | **0** | Test Files **68 passed（68）**；Tests **842 passed（842）** |

**红项（现象 / 判定 / 归属）**

| 现象 | 判定 | 归属 |
|---|---|---|
| `pnpm test` 单条失败：`apps/pc/src/routes/acceptance.test.tsx > 6.1 消费端(CONSUMER):根命名空间可达 > CONSUMER 直达 /shops 渲染 找好店`，`Unable to find role="heading" and name "找好店"` | **非本变更引入的抖动**。依据三条：① `git log d4f094d~1..HEAD -- apps/pc` **零提交**，本变更七个提交均未触碰 PC 端；② 该用例**单跑通过**（`pnpm vitest run ... -t "CONSUMER 直达 /shops 渲染 找好店"` → 1 passed）；③ 全量跑时该文件 `43 tests | 1 failed`、且该文件耗时 **399403ms**（异常长），属 jsdom + msw 在 257 文件并发下的超时抖动 | `verify-frontend-e2e-acceptance` / PC 前端（既有），**不阻断本变更**；登记为后续变更的抖动治理项，本变更不在此修 |
| AICORE 全量套件：`tests/unit/test_provider_mock.py` 2 失败（socket 自检把事件循环 self-pipe 误判为违规）+ `tests/unit/test_trace.py` 1 错误（全量运行时序污染，单跑通过） | **既有基线红项**。依据：把本次 aicore 改动**全部 stash** 后复跑，**同样这 3 项依旧失败**；三个文件均未被本变更触碰（`git log` 溯源到 bootstrap 提交 `be95375`） | AICORE 测试环境（既有），修复另立待办；本变更新增的 24 个 OCR 用例**全绿** |

**未执行（如实登记）**

- **`mvn -B verify` 全量**：本小节仅复跑前端三条（任务 2.1 的验收面）；Java 全量 `verify` 留到任务 4.1 收口时执行。
- **Python pytest 全量**：同上，AICORE 侧的红项已在上表登记，`assist` 未跑。
- **真机 / 微信开发者工具点验**：不在本变更范围（见 tasks.md「Workflow follow-up」的遗留清单）。

## 变更基线 · 2026-12-14 · close-backlog-and-fix-cred-subject-id（任务 2.3 / 4.1 全量门禁）

**日期**：2026-12-14　**范围**：任务 2.3（补齐 `align-delivery-docs-and-add-distance` 5.1 的全量门禁）与任务 4.1（本变更收口的全量门禁）。**未为让门禁变绿而修改任何实现**（D6）。

**逐条命令与退出码**

| 命令 | 退出码 | 结果 |
|---|---|---|
| `mvn -B verify -pl services/cred,services/prod,services/trade,services/delivery,services/profile -am` | **0** | **BUILD SUCCESS**，6 模块 **1844 用例 / 0 失败 / 104 跳过**：`_common` 81 / `cred` 468（跳 3）/ `prod` **473**（跳 9）/ `trade` 354（跳 51）/ `delivery` 154（跳 40）/ `profile` 314（跳 1） |
| `mvn -B verify`（全量，含 gateway） | **1** | gateway 模块 **1 失败 + 2 错误**，其后模块 SKIPPED；根因见下表「红项」，**非本变更引入** |
| `node scripts/check-java-layering.mjs --service delivery` | **0** | `LAYERING_CHECK services=1 files=79 violations=0 exempted=0 baselineEntries=0` |
| `node scripts/check-contract-drift.mjs` | **0** | `PASS 8 / FAIL 0 / SKIP 1` |
| `node scripts/check-handwritten-api-types.mjs` | **0** | `0 命中 —— 业务源码无手写同名字面量类型，也无同形复制 DTO` |
| `node scripts/check-doc-consistency.mjs` | **0** | `PASS 19 / FAIL 0 / SKIP 3`，输出「无差异」 |
| `node scripts/check-doc-contract-status.mjs` | **0** | `PASS 12 / FAIL 0 / 未判定行 79 / 跳过表 11`，输出「无差异」 |
| `node scripts/check-service-tech-docs.mjs` | **0** | `PASS 410 / FAIL 0 / SKIP 2` |
| `node scripts/check-doc-operation-refs.mjs` | **0** | `PASS 113 / FAIL 0 / SKIP 0` |
| `pnpm lint` | **0** | eslint 无输出 |
| `pnpm typecheck` | **0** | 5 个 tsconfig 全部通过 |
| `pnpm test` | **1** | Test Files **1 failed / 256 passed（257）**、Tests **1 failed / 3297 passed（3298）**；唯一失败见下表「红项」 |
| `openspec validate --all --strict` | **0** | `Totals: 28 passed, 0 failed (28 items)` |

**红项（现象 / 判定 / 归属）**

| 现象 | 判定 | 归属 |
|---|---|---|
| `mvn -B verify` 中 gateway 模块 3 项失败：`GatewayApplicationTest.contextLoadsAndHealthIsUp`（阻塞读 5s 超时）、`GatewayCircuitBreakerIntegrationTest.opensAfterConsecutiveFailuresThenRecoversHalfOpen`（期望 200 实得 504）、`GatewayRedisModeIntegrationTest.healthReportsDownWhenRedisUnreachable`（阻塞读超时） | **环境缺失，非本变更引入**。三条同源：gateway 运行时依赖 **Redis**，本机 6379 未监听且未安装 redis/memurai、无 docker。佐证：本变更对 `services/gateway` 的改动**只有新增 `docs/tech.md`**（`git diff 85dbfa3..HEAD --stat -- services/gateway` 仅该文件），零代码改动 | 环境（gateway 集成测试），需具备 Redis 的环境复跑；**不阻断本变更**——其余 6 模块 `verify` 全绿 |
| `pnpm test` 单条失败：`apps/pc/src/routes/acceptance.test.tsx > 6.1 消费端(CONSUMER) > CONSUMER 直达 /shops 渲染 找好店` | **既有并发抖动，非本变更引入**（与 2026-12-13 基线同一条）。佐证：该用例**单跑通过**；`apps/pc` 在本变更多个提交中零改动；该文件全量跑耗时异常长 | `verify-frontend-e2e-acceptance` / PC 前端（既有），登记为抖动治理项 |
| AICORE 全量套件 2 失败 + 1 错误（`test_provider_mock.py` socket 自检、`test_trace.py` 时序污染） | **既有基线红项**（stash 本次改动后同样复现，三文件未被触碰） | AICORE（既有）；本变更新增 24 个 OCR 用例全绿 |

**未执行（如实登记）**

- **`mvn -B verify` 中的 gateway 模块**：因上述 Redis 缺失未通过，未计入「全绿」；其余 6 模块已单独跑通并计入上表。
- **Python 全量**：`assist` 未跑；`aicore` 已跑（红项见上表）。
- **真机 / 微信开发者工具点验**：不在本变更范围。
- **真实链路端到端（本变更任务 3.6）**：~~本机无 Redis，起不了 PROD 与网关，记「未取证」并保持未勾。~~ **2026-12-14 18:20 已补跑并取证（更正上句）**：用户指出本机 Docker 环境可用后，先启动 Docker Desktop，再 `docker compose -f infra/docker-compose.yml up -d mysql redis`（两者均 healthy、Redis `PING`→`PONG`），起 CRED（8085）与 PROD（8086，Flyway `now at version v5`）。`GET http://localhost:8086/prod/seckill/activities?page=1&pageSize=20&status=ENDED` → **HTTP 200 + `code=0`**、`creditScore: 0.0`；PROD 日志 WARN 一条含 `supplierId=s_0001`（`CredSubjectResolver`），全日志 `504` = 0、`5002` = 0。**附**：档期内的唯一活动 `act9001` 为 `ENDED`，故默认查询返回空列表属正确行为（缺省只返回进行中 + 预告）。
      - **gateway 红项已复跑转绿（2026-12-14 18:35 更正）**：Redis 就绪后先 `mvn -B -pl services/gateway test` → **exit 0，195 用例 / 0 失败**（原 3 项红确属环境缺失，非代码问题）；再跑**全量 `mvn -B verify` → BUILD SUCCESS**，8 模块 **2594 用例 / 0 失败 / 105 跳过**：`_common` 81 / `acc` 555（跳 2）/ `gateway` **195** / `cred` 468（跳 2）/ `prod` 473（跳 9）/ `trade` 354（跳 51）/ `delivery` 154（跳 40）/ `profile` 314（跳 1）。**本节上表「mvn -B verify 含 gateway 时 exit 1」与未执行项中的 gateway 一条，均已被本条取代**。
