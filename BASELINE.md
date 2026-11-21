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

## 二、红项与归属

| # | 模块 | 现象 | 判定 | 归属 |
|---|---|---|---|---|
| R-1 | 前端 | `RankingsList.test.tsx > 3.2 > 外部改 URL 的 page 后列表跟到该页` 在**全量并发**下 5s 超时；隔离复跑 31/31 通过、该用例 602ms；**机器空闲后第二次全量 1533/1533 全绿** | **负载下的偶发超时**，非产品缺陷（已复核）；但 5s 预算在慢机上偏紧 | 后续：`add-rankings-page` 收尾时把该用例改为显式 `waitFor` 超时 |
| R-2 | assist | `tests/contract/test_openapi_contract.py` 在干净环境 collection error：`ModuleNotFoundError: No module named 'yaml'`。`pyproject.toml` 的 `dev` extras 未声明 `pyyaml` | **真实依赖缺口**：干净克隆上该文件必然失败 | 后续变更：在 `services/assist/pyproject.toml` 的 `dev` extras 增 `pyyaml`。本次为取数在本地 venv 临时安装，**不代表干净环境通过** |
| R-3 | aicore | `tests/unit/test_task_runner.py` 挂起（>9 分钟无进展）；`faulthandler` 栈停在 `aicore/core/task_runner.py:1260 _drain_inflight`（由 `run_forever` 调用），位置在 `test_missing_handler_does_not_break_the_running_loop` 一带 | **产品代码疑似死等**：`_drain_inflight` 的等待条件可能永不满足 | 后续变更：单独排查 `_drain_inflight` 的退出条件与 stop 信号路径 |
| R-4 | aicore | 除挂起文件外：`test_layering.py` 8 个 error（`import-linter` fixture 起不来）、`test_trace.py` 1 个 error、`test_provider_mock.py` 2 个 failure | 前 9 个 error 更像**环境/依赖缺失**（`import-linter` 未在 venv 生效）；2 个 failure 待定性 | 后续：补齐 `import-linter` 依赖后复跑，再判定 2 个 failure |
| R-5 | gateway | `GatewayRoutingIntegrationTest.internalEndpointsNotReachableThroughGateway` 偶发 503（`accCircuitBreaker` 被同类 `routeTimeout` 用例打开，时序敏感）；把本次新增的 `ready` 行去掉复跑仍失败 | **既有用例隔离性缺陷**，与本次改动无关 | 后续：该用例独立熔断实例或加 `@DirtiesContext` |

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