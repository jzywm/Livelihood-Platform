# W119 修复报告：assist recommend 服务层限流对齐网关 recommend 档

- 任务：W119（总经理派单）
- 范围：只改 `services/assist` 的源码、测试与文档；未改 gateway、PRD/AC/tasks、8.1/P0 证据，未 `git commit`
- 结论：`POST /assist/recommend` 已改走独立账号级令牌桶，缺省与缺失回落均为 60 次/60 秒，不再与 `/assist/chat`、`/assist/guide` 共用 10 次/60 秒通用桶；真实网关 8081 + assist 8082 链路上串行 10 次、随后 4 并发、连续 300 次 recommend 的 429 均为 0；同账号第 11 次 chat 仍由网关 `tier=ai` 拒绝；直连 assist 的 chat 第 11 次仍由服务层返回 429/2004。

## 1. 根因

PRD 33 R6 / AC-21 与 design D6 要求推荐读路径单列配额，不与 AI 档 10 次/分钟冲突；网关 `services/gateway/src/main/resources/application.yml` 已有 recommend 独立档 60 次/60 秒/账号。但修复前：

- `services/assist/src/assist/core/config.py:355` 的通用 `assist.switches.rate_limit_max` 缺省为 10，窗口 60；
- `services/assist/src/assist/api/recommend.py:21` 直接调用 `ctx.limiter.check(identity.account_id)`，而 `guide.py:19` 也使用同一个 `ctx.limiter`；
- 因此同一账号串行 10 次 recommend 后，后续 recommend 会被 assist 服务层按 10/60 拒绝，出现 429/2004。这不是网关 recommend 档造成的。

## 2. 改动位置

| 文件 | 行号 | 改动 |
| --- | --- | --- |
| `services/assist/src/assist/core/config.py` | 358-360 | `DEFAULTS["assist.switches"]` 新增 `recommend_rate_limit_max=60`、`recommend_rate_limit_window_seconds=60`，并注明推荐读路径单列配额 |
| 同上 | 371-372 | 新增常量 `RECOMMEND_RATE_LIMIT_DEFAULT_MAX=60`、`RECOMMEND_RATE_LIMIT_DEFAULT_WINDOW_SECONDS=60` |
| 同上 | 390-411 | 新增 `resolve_recommend_rate_limit()`：缺失/非法逐项回落 60/60，并返回 `recommend_rate_limit_max:missing|invalid` 等问题列表 |
| 同上 | 450-451 | `Settings` 新增 `recommend_rate_limit_max`、`recommend_rate_limit_window_seconds` 字段 |
| 同上 | 533-538 | `load_settings()` 读取 `ASSIST_RECOMMEND_RATE_LIMIT_MAX`、`ASSIST_RECOMMEND_RATE_LIMIT_WINDOW_SECONDS` |
| 同上 | 624-626 | `build_config_store()` 将两项配额播种到 `assist.switches` |
| `services/assist/src/assist/core/ratelimit.py` | 28、231、241、261 | `RedisTokenBucketLimiter` 增加可选 `key_prefix`；缺省仍为 `ratelimit:tb:`，推荐桶使用独立前缀，Redis 键为 `f"{key_prefix}{account_id}"` |
| `services/assist/src/assist/api/deps.py` | 70-87 | 新增 `RECOMMEND_LIMITER_KEY_PREFIX="ratelimit:recommend:tb:"`；`_resolve_recommend_limits()` 解析配额，缺失/非法记 WARN `assist.ratelimit.recommend.fallback`；`_build_account_limiter(..., key_prefix)` 按前缀构造限流器 |
| 同上 | 114、142-144 | `AppContext` 新增必填 `recommend_limiter`、可选 `recommend_limiter_factory` 与 `recommend_rate_limits` |
| 同上 | 146-152、154-172 | `__post_init__` 解析当前推荐配额；`rebuild_derived()` 仅在推荐配额变化时按同一介质重建 limiter，避免无关配置变更重置计数 |
| 同上 | 243-248、298、315-319 | `build_context()` 构造推荐 limiter/工厂；chat 与 guide 继续使用原 `ctx.limiter` |
| `services/assist/src/assist/api/recommend.py` | 21 | 改为 `ctx.recommend_limiter.check(identity.account_id)`；不再使用通用 AI 桶 |
| `services/assist/tests/api/test_recommend_rate_limit.py` | 全文件 | 新增 7 个 API 测试（见 §3） |
| `services/assist/tests/api/conftest.py` | 相关 fixture | 增加推荐配额与 limiter 工厂注入 |
| `services/assist/tests/api/test_gateway_identity.py` | 相关既有用例 | 调整 `test_rate_limited_recommend_returns_2004` 以适配推荐独立桶；未删除用例 |
| `services/assist/tests/unit/test_config.py` | 相关段落 | 新增推荐配额默认值、解析、缺失/非法回落、环境变量读取、`build_config_store` 播种测试 |
| `services/assist/tests/unit/test_ratelimit.py` | 相关段落 | 新增 token bucket 缺省前缀不变、推荐前缀键隔离测试 |
| `services/assist/.env.example` | 25-26 | 新增 `ASSIST_RECOMMEND_RATE_LIMIT_MAX=60`、`ASSIST_RECOMMEND_RATE_LIMIT_WINDOW_SECONDS=60` 及中文说明 |
| `services/assist/README.md` | 48、51、122 | 新增“2.2 账号级限流”说明、配置入口与测试条目 |

未改动 `services/assist/src/assist/api/guide.py` 与 `services/assist/src/assist/service/chat.py` 的限流逻辑；两者仍走 `ctx.limiter`（10/60）。gateway 源码与配置未改。

## 3. 单元/API 测试与覆盖率

执行命令（工作目录 `services/assist`）：

```bash
.venv/Scripts/python.exe -m pytest --cov=assist --cov-report=term-missing --cov-report=xml:../../.tmp/assist-recommend-quota-fix/coverage.xml > ../../.tmp/assist-recommend-quota-fix/pytest-full.log 2>&1
```

结果（`pytest-full.log` 末尾）：

```text
TOTAL                                      3800    399    888     80    88%
Coverage XML written to file ../../.tmp/assist-recommend-quota-fix/coverage.xml
691 passed, 23 skipped, 1 warning in 113.78s (0:01:53)
```

- 退出码 `EXIT=0`；coverage.xml 总 `line-rate="0.895"`。
- 与派单给出的历史基线约 `664 passed / 23 skipped` 相比，本次全量为 `691 passed / 23 skipped`（多 27）。当前工作区同时存在此前/并行 W 任务对 recommend/ranking/chat 等模块的测试改动，因此这 27 个不是 W119 单独新增；W119 直接新增/调整的测试包括：`test_recommend_rate_limit.py` 7 个新用例、`test_config.py` 7 个新测试函数、`test_ratelimit.py` 2 个新测试函数，以及 `test_gateway_identity.py` 中 1 个既有用例的适配。未删除既有测试。
- 关键覆盖：`api/deps.py` 99%（唯一未覆盖行 150 为既有 `llm_guard` 缺省构造分支）、`api/recommend.py` 100%、`core/config.py` 99%、`core/ratelimit.py` 81%（未覆盖为既有 Redis 连接/异常分支）、`service/chat.py` 95%。新增的推荐配额解析、WARN、独立桶装配、热更新与推荐检查逻辑行均有测试覆盖。

W119 新增 API 测试（`services/assist/tests/api/test_recommend_rate_limit.py`）：

1. `test_recommend_eleventh_request_is_not_rate_limited`
2. `test_four_concurrent_recommends_after_ten_are_not_rate_limited`
3. `test_guide_eleventh_request_still_rate_limited`
4. `test_missing_recommend_switches_falls_back_to_sixty_and_warns`
5. `test_recommend_rate_limit_hot_reload_takes_effect`
6. `test_build_account_limiter_without_redis_uses_fixed_window`
7. `test_app_context_resolves_recommend_limits_when_not_supplied`

## 4. 只重启 assist 8082

- 旧进程（`.tmp/assist-recommend-quota-fix/state-before.json`、`assist-old-processes.txt`）：父 PID `19104`，uvicorn 子 PID `1784`；`startedAt` `2026-12-18T02:48:29.927Z`。
- 新进程（`assist-process-after.txt`）：父 PID `23748`、子 PID `10244`（监听 8082）；`startedAt` `2026-12-18T19:14:29.521Z`，本地启动时间 `2026/12/19 03:14:29`。
- 重启方式：执行 `.tmp/assist-recommend-quota-fix/restart-assist.ps1`（PowerShell；仅停止并按原参数重新拉起 assist，未重启其他服务）。
- 重启后健康检查（`health-after-restart.txt`，独立直连）：

```text
$ curl -sS -m 5 http://127.0.0.1:8082/assist/health
{"code":0,"message":"ok","data":{"status":"ok","service":"assist","version":"0.1.0","dependencies":{"sessions":true,"config":true}},"traceId":"474fb48f41024cb9","timestamp":"2026-12-18T19:56:38Z"}
HTTP 200
```

- 其余服务未执行重启。`ports-after.txt` 显示 8080-8088 监听进程：8080=8232、8081=1800、8082=10244、8083=14244、8084=3740、8085=14216、8086=20676、8087=10580、8088=20492。注：8082 的 10244 与 8083 的 14244 是各自常驻父进程派生的 uvicorn 子进程；`state.json` 中只更新了 assist 条目，其余服务条目与 `state-before.json` 一致（例如 aicore 父 PID 仍为 21812）。

## 5. 真实网关 + assist 链路验证

### 5.1 环境与脚本

- 真实运行中的 gateway：`127.0.0.1:8081`，监听 PID `1800`。
- 真实运行中的 assist：`127.0.0.1:8082`，新启动的监听 PID `10244`。
- 测试账号：`w119-quota-20261218193228-5329`；JWT 在脚本内存中用本地测试密钥签发，未打印、未写入报告。
- 请求头带 `X-Forwarded-For: 10.119.0.1`，走真实网关鉴权、网关限流与真实 assist。
- 执行脚本：`node .tmp/assist-recommend-quota-fix/real-chain-quota-check.mjs`。

### 5.2 请求与 429 计数（`real-requests.jsonl`、`real-chain-summary.json`）

| 阶段 | 请求数 | HTTP 200 | HTTP 429 | 业务 code 0 | 业务 code 2004 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 串行 recommend 10 次 | 10 | 10 | 0 | 10 | 0 |
| 10 次后并发 recommend 4 次 | 4 | 4 | 0 | 4 | 0 |
| 连续 recommend 300 次 | 300 | 300 | 0 | 300 | 0 |
| 同账号 chat 第 1-11 次 | 11 | 10 | 1 | 10 | 1 |
| **合计** | **325** | **324** | **1** | **324** | **1** |

- recommend 全部阶段（10 + 4 + 300 = 314 次）429 计数 **0**、2004 计数 **0**。
- chat 第 11 次为 429/2004，响应 traceId `w119-real-20261218193228-5329-chat-10`；该 429 是网关层拒绝，不是 assist 服务层拒绝（见 §5.4）。
- `real-chain-summary.json` 的 `pass` 全部为 `true`，`allPass: true`。

### 5.3 300 次 recommend 时间窗与分桶

- 300 次首次 `2026-12-18T19:33:30.922Z`，末次 `2026-12-18T19:38:44.923Z`。
- 跨度 `314.001s`（约 5.23 分钟），平均 `57.32 次/分钟`，平均间隔约 1.05 秒。
- 60 秒分桶计数：`[58, 57, 57, 57, 57, 14]`；每个桶 429 均为 0。
- 为避免前 14 次 recommend（10 串行 + 4 并发）消耗网关 60/60 固定窗口，脚本在 300 次阶段前等待至首请求 +62 秒再开始（`real-chain-summary.json` 记录了 `idleSecondsBefore300`/`planned300StartAt`）；未修改网关或限流配置。

### 5.4 chat 第 11 次的拒绝层归属

- 网关日志（`gateway-rate-limit-main-account.txt`）明确记录：

```text
2026-12-19T03:38:53.420+08:00  WARN 1800 ... RateLimitFilter : 网关级限流拒绝 uri=/api/v1/assist/chat tier=ai sub=w119-quota-20261218193228-5329 ip=10.119.0.1
```

- 账号在 assist 访问日志窗口 `2026-12-18T19:32:27.916Z..2026-12-18T19:38:55.328Z` 内：`recommend_access=314`、`chat_access=10`、`chat_200=10`、`chat_429=0`、`service_rate_limit_main=0`（`assist-access-counts.txt`）。即 chat 第 11 次被网关拒绝，只有 10 次进入 assist。
- `gateway-recommend-reject-main-account.txt` 为 0 字节，`recommendRejectLineCountForAccount=0`：网关 recommend 档未拒绝该账号。
- `assist-service-rate-limit-main-account.txt` 为 0 字节，`serviceRateLimitLineCountForAccount=0`：assist 服务层未拒绝该账号的 recommend。
- 因此：chat 第 11 次的 429/2004 属于 gateway `tier=ai`（10 次/分钟）；推荐读路径由真实运行的 assist 及新的独立推荐桶受理，未触发服务层 10/60 桶。

### 5.5 直连 assist chat 对照（服务层行为未回归）

为确认 assist 自身的 chat 10/60 未被误改，另用独立账号 `w119-direct-chat-20261218194938-e3b9` 直连 `http://127.0.0.1:8082/assist/chat` 发 11 次：

- 脚本：`node .tmp/assist-recommend-quota-fix/direct-assist-chat-check.mjs`
- 结果（`direct-assist-chat-summary.json`）：`pass=true`，HTTP `200×10 + 429×1`，业务 code `0×10 + 2004×1`。
- assist 服务层日志出现 `"layer": "service"` 拒绝记录 1 条，访问日志 429 记录 1 条（`direct-assist-new-chunk.txt` 等）。
- 结论：直连时 chat 第 11 次仍为服务层 10/60 拒绝；经网关时提前由网关 AI 档拒绝，属于预期叠加保护。

### 5.6 证据生成方式说明

- 原始 325 条请求全部由 `real-chain-quota-check.mjs` 写入 `real-requests.jsonl`（每行包含 phase、requestId、时间、HTTP 状态、业务 code、原始响应）。
- 该脚本前台执行受工具 300 秒上限截断，但 Node 子进程继续运行并完成了全部 325 条请求；因连接被截断未及写出总结。随后用 `summarize-real-chain.mjs` 仅从 `real-requests.jsonl` 与真实网关/assist 日志重建 `real-chain-summary.json`（未修改原始请求记录，`allPass=true`）。
- 300 次阶段本身跨度 314 秒，超过工具前台 300 秒上限，这是采用后台/独立进程完成并在之后重建 summary 的原因。

## 6. 与 PRD 33 tasks 6.2 当时证据的区别

- PRD 33 tasks 6.2 的 300 次推荐证据使用 **ASSIST 桩**（仅验证网关 recommend 档），请求未到达真实 assist 服务层，因此没有暴露 `recommend` 被 assist 通用 10/60 桶拒绝的问题。
- 本次证据使用 **真实运行的 gateway 8081 + 真实 assist 8082**，经过鉴权、网关限流与 assist 服务层 `recommend_limiter`；保留 325 行原始 JSONL、网关/assist 原始日志窗口及重建 summary。
- `services/gateway/scripts/m1-recommend-quota-load.py` 是此前阶段针对网关档的压测脚本；本次使用 `.tmp/assist-recommend-quota-fix/real-chain-quota-check.mjs` 适配真实链路，覆盖 10 串行 + 4 并发 + 300 连续 recommend + 同账号第 11 次 chat，并额外记录推荐/服务层/网关层拒绝日志归属。

## 7. 未改动范围与约束

- 只改 `services/assist`；未改 gateway 源码、gateway 配置、PRD、AC、tasks、8.1/P0 证据；未执行 `git commit`。
- 未重启或替换其余 8 个后端服务；未启动临时网关或替换 ASSIST 桩。
- 未把 `jwtSecret`、口令等密钥写入证据或本报告。
- 工作区中 gateway 及其他 assist 模块存在此前/并行任务的未提交改动；W119 实际编辑仅限 §2 列出的文件与测试。

## 8. 证据文件索引（`.tmp/assist-recommend-quota-fix/`）

- `REPORT.md`：本报告
- `pytest-full.log`、`coverage.xml`：全量测试与覆盖率
- `state-before.json`、`assist-old-processes.txt`、`assist-process-after.txt`、`ports-after.txt`、`health-after-restart.txt`：重启前后状态与健康检查
- `real-chain-quota-check.mjs`、`summarize-real-chain.mjs`、`real-requests.jsonl`、`real-chain-summary.json`：真实链路原始请求与汇总
- `gateway-rate-limit-main-account.txt`、`gateway-recommend-reject-main-account.txt`、`assist-service-rate-limit-main-account.txt`、`assist-access-counts.txt`、`gateway-run-window.log`、`assist-run-window.log`：拒绝层归属与访问计数
- `direct-assist-chat-check.mjs`、`direct-assist-chat.jsonl`、`direct-assist-chat-summary.json`、`direct-assist-new-chunk.txt`：直连 assist chat 对照
- `restart-assist.ps1`、`restart-assist-result.txt`：assist 单服务重启脚本与输出
