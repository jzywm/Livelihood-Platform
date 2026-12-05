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