# W305 N-01 回归修复证据（10-fix-n01-v2）

- 基线：`64dfc21`（`origin/main` 同步）；工作区原有未跟踪目录 `09-rewalk2/` 未改动。
- 范围：移除 prod 启动预热、网关按入口路径放宽推荐超时、补测试与文档。
- 未 commit / 未 push / 未勾选 `openspec/changes/*/tasks.md`。
- 本机未启动真实服务栈（可用内存约 4.1 GiB，低于起栈线）；真实缺快照场景的端到端复跑留给测试工程师。

## 1. 根因

依据 W304 复验证据 `../09-rewalk2/REPORT.md`、`logs/prod-warmup-excerpt.log`、`n01-cred-identity-rootcause.txt`：

- `RecommendStartupWarmup` 在 `@PostConstruct`（主线程）调用 CRED。该线程没有入向请求上下文，`ClientHeaders.currentRequest()` 为 `null`，不会带 `X-User-Id` / `X-User-Role`；CRED dev 栈 `TrustedHeaderAuthFilter` 因此返回 `401/2001`。
- prod 的 `CredClient.findCreditProfile` 将所有 4xx（含非 404）按「未解析」降级为 `Optional.empty()`（见 `services/prod/src/main/java/com/msz/prod/infrastructure/client/CredClient.java:103-116`），builder 把 401 当成「无信用分」，生成零入选内容；`RecommendQuery` 在两版快照皆缺时把生成结果写入今日快照（`services/prod/src/main/java/com/msz/prod/application/recommend/RecommendQuery.java:87-118`），得到 `{"version":"20270103","items":[]}`，TTL 172800s。之后所有推荐请求读快照 200，但 0 条。
- W301 在用户请求线程内懒加载时，请求已带身份头，CRED 正常返回；实测 `候选 13 / 入选 13`、生成约 1.8s + 回写约 2.08s ≈ 3.9s。该耗时只差在超过 prod 路由的 1s `metadata.timeout`，此前会得到 504+5002。

即 W305 要处理的两个独立因素：启动预热无身份导致错误内容固化；请求内懒加载本身能在有身份时生成正确内容，但超过 1s 路由超时。只做后者不够（仍会固化空快照），只做前者也不够（首个请求仍 504），本次两者一起修。

## 2. 修法

### 2.1 移除 prod 启动预热

- 删除 `services/prod/src/main/java/com/msz/prod/application/recommend/RecommendStartupWarmup.java`。
- 删除对应测试 `services/prod/src/test/java/com/msz/prod/application/recommend/RecommendStartupWarmupTest.java`。
- 回退 `services/prod/docs/tech.md` 中为该方案新增的两处描述：
  - 定时任务表（现 `:129`）移除 `RecommendStartupWarmup` 与预热说明；
  - 快照段落（现 `:546`）恢复为仅保留每日 02:00 生成、失败保留上一版。
- 没有用伪造用户头、系统账号或绕过鉴权的方式给启动线程补身份。
- 传播与引用检查（在相关源码与文档目录执行）：

```text
$ grep -rn --include='*.java' --include='*.md' 'RecommendStartupWarmup' \
    services/prod/src services/prod/docs services/gateway/src services/gateway/docs || true
DONE
```

无匹配。保留懒加载：两版快照皆缺时仍在请求线程内生成并回写，失败时保留原有降级语义。

### 2.2 网关按入口路径精确覆盖推荐路径超时

不新增路由（保持 8 条、`/gateway/routes` 与熔断实例命名不变），在 `TimeoutFilter` 增加「入口原始路径 → 超时」覆盖表，命中时优先于路由 `metadata.timeout`：

- `services/gateway/src/main/java/com/msz/gateway/config/GatewayProperties.java`
  - `:19-20` 增加第 5 个 record 组件 `List<PathTimeout> pathTimeouts`；
  - `:31-33` 增加 `public record PathTimeout(String path, Long timeoutMs)`；
  - `:39-43` 紧凑构造器把 `null` 归一为空列表并过滤 null 项（保持唯一构造器，避免 `@ConfigurationProperties` 绑定问题）。
- `services/gateway/src/main/java/com/msz/gateway/filter/TimeoutFilter.java`
  - `:40-46` 保留无参构造，新增 `TimeoutFilter(GatewayProperties)`；`:55-78` 构造时用 `RequestPaths.canonicalize` 规范化路径，非法路径或 `timeoutMs == null/<=0` 打 WARN 忽略，重复路径采用后者并打 WARN，最终存入不可变 `Map`；
  - `:89-96` `timeoutMillis` 先用 `RequestPaths.of(exchange)` 的规范化入口原始路径查覆盖表（查询串不参与，且发生在 `RewritePath` 之后仍取原始路径），未命中才回落原路由 `metadata.timeout` 逻辑。
- `services/gateway/src/main/java/com/msz/gateway/config/GatewayConfiguration.java:77-81`：`timeoutFilter` 改为传入 `GatewayProperties`。
- `services/gateway/src/main/resources/application.yml:278-284`：在 `gateway.internal-paths` 末尾之后、`gateway.auth` 之前配置唯一覆盖项 `/api/v1/prod/items/recommended` → `5000`ms。路由表未改，prod 路由 `metadata.timeout: 1000` 未改，其它路由/路径仍走原值；熔断、降级与 `504 + 5002` / `503 + 5002 + X-Gateway-Fallback: true` 口径未改。
- 7 个既有测试文件中 10 处 `new GatewayProperties(...)` 构造点补第 5 参 `List.of()`：
  - `services/gateway/src/test/java/com/msz/gateway/config/GatewayPropertiesTest.java`（2 处）
  - `services/gateway/src/test/java/com/msz/gateway/config/GatewayPropertiesValidationTest.java`（3 处）
  - `services/gateway/src/test/java/com/msz/gateway/filter/FilterOrderTest.java`（1 处）
  - `services/gateway/src/test/java/com/msz/gateway/filter/InternalPathGuardFilterTest.java`（1 处）
  - `services/gateway/src/test/java/com/msz/gateway/filter/RateLimitFilterTest.java`（1 处）
  - `services/gateway/src/test/java/com/msz/gateway/ops/GatewayOpsControllerEdgeTest.java`（1 处）
  - `services/gateway/src/test/java/com/msz/gateway/ops/GatewayOpsControllerTest.java`（1 处）

### 2.3 测试与文档

- `services/gateway/src/test/java/com/msz/gateway/config/GatewayPropertiesTest.java:113,127`：绑定 `path-timeouts` 列表；缺省时为空白列表。
- `services/gateway/src/test/java/com/msz/gateway/filter/TimeoutFilterTest.java:118,132,147,162`：
  - 推荐路径在路由 metadata=1000ms、覆盖=5000ms、下游 1200ms、带查询串时通过（200）；
  - 其它 prod 路径在路由 metadata=1000ms、下游 1200ms 时仍 504+5002；
  - 路径重写后仍按原始入口路径命中覆盖；
  - 非法路径/0 超时/null 路径被忽略并回落路由超时。
- `services/gateway/src/test/java/com/msz/gateway/GatewayRoutingIntegrationTest.java:160`：经真实网关过滤器链 + WireMock，推荐路径下游延迟 1500ms 时返回 200 并验证下游收到请求，同时 `/api/v1/prod/items/other`（同样延迟 1500ms）返回 504+5002；路由表仍 8 条、既有断言未放宽。
- 文档同步：
  - `services/gateway/docs/README.md:72,117,178`（档位说明、§3.5 路径级超时覆盖、配置键）；
  - `services/gateway/docs/tech.md:183,207,236-241,578-579,738,806,878`（过滤器链、顺序表、§2.4、§6.3、§8.4、§9.1、§10.1）；
  - `services/gateway/deploy/README.md:14`（部署路由摘要）。
- `services/gateway/docs/openapi.yaml` 未改：`GET /gateway/routes` 仍报告路由 `metadata.timeout`，本次没有增删路由。

### 2.4 回退方式

本次改动未提交，直接用 `git diff` 核对后还原对应文件即可；如已提交，回退时需同时恢复上述两个被删的 prod 预热类及其测试、`services/prod/docs/tech.md` 的两段说明，并移除网关 `path-timeouts` 配置、`TimeoutFilter`/`GatewayProperties` 相关代码及各测试构造点的第 5 参。回退网关覆盖后，请求内懒加载仍成立，但冷启动首请求会回到 1s 超时下 504 的旧行为。

## 3. 为什么冷启动首个请求预期会 200（推理，不是实测）

以下为基于代码路径与 W301 实测数据的推理，**本次未起真实服务栈，未在真实缺快照场景复跑**：

1. 删除 `RecommendStartupWarmup` 后，启动阶段不再有脱离请求上下文的 CRED 调用，也不会提前写入空快照；进程启动后不会因预热 401 固化错误内容。
2. 冷启动后首个经网关的 `GET /api/v1/prod/items/recommended?page=1&pageSize=10` 经 JWT 鉴权进入 prod 请求线程。此时已有 `X-User-Id` / `X-User-Role`（及 trace 等头），`CredClient` 不再因缺少身份头收到 401，CRED 可正常返回信用分。
3. 今日、昨日快照都缺时，`RecommendQuery.resolveSnapshot` 在请求内调用 `RecommendSnapshotBuilder` 生成，再以 `setNx` 回写（W301 在用户请求内懒加载实测约为 1.8s + 2.08s ≈ 3.9s，候选 13/入选 13）。
4. 该请求命中网关 `gateway.path-timeouts` 的 `/api/v1/prod/items/recommended` → 5000ms 覆盖，5000ms 大于约 3.9s 的实测耗时，因此预期在超时前完成并返回 HTTP 200；随后的请求命中已写入的快照，不再触发现场生成，按既有读路径返回 200。
5. 该结论的测试支撑仅是：单元测试验证覆盖优先级与非法项回落，集成测试用 1500ms 的 WireMock 下游证明该路径在路由 metadata=1000ms 下仍能通过、同路由其它路径仍 504。它不是对真实 prod+CRED+Redis 的实测。

未验证/残余风险：
- 未在真实缺快照的全栈环境执行首个请求，不能确认实际生成+回写耗时一定小于 5s；若 CRED 更慢或 DB/Redis 抖动，仍可能 504。
- 未验证 W305 改动后真实启动日志、真实首个请求响应体条数、后续请求是否稳定命中快照；这些留给测试工程师复验。
- 未启动服务栈（内存约束），未做压测，也未验证生产 CRED 实际响应。

## 4. 第 4 点评估：是否避免写入「入选=0 且 CRED 全部失败/401」的空快照

**结论：本次不实现空快照保护，仅说明理由与后续建议。**

- 现状：`CredClient.findCreditProfile` 对 404 及所有其它 4xx 都返回 `Optional.empty()`（`CredClient.java:103-116`）；builder 无法区分「该主体无信用分记录」「主体号解析不出（未发 CRED 请求）」与「CRED 401/403 认证失败」。类注释第 47 行写明「其余 HTTP 错误（4xx 非 404 / 5xx）→ ReadFailureException」，但当前代码实际把非 404 4xx 也降级为 empty，这是既有实现与注释的偏差。
- 现有契约测试锁定了两类合法空快照：
  - `services/prod/src/test/java/com/msz/prod/application/recommend/RecommendQueryTest.java:165-192`：两版皆缺 + 供应商号无权威主体号 → 不向 CRED 发请求，生成合法空快照并 `setNx` 回写（否则每次请求都要重新生成）；
  - `services/prod/src/test/java/com/msz/prod/application/recommend/RecommendSnapshotTest.java:98-121`：所有供应商都降级为无信用分时，空快照仍是合法结果。
- 同时 `services/prod/src/test/java/com/msz/prod/infrastructure/client/CredClientTest.java:218-241` 明确锁定 400/403 等 4xx 按未解析降级、不折 5002。若在 `RecommendSnapshotBuilder`/`RecommendSnapshotTask` 笼统加「入选=0 就不写快照」，会破坏上述合法空快照语义，并造成无权威映射的请求反复走 DB/CRED 生成路径；而如果只按「入选=0 且至少一次 CRED 失败」拦截，又需要先把 401/403 从普通 4xx 降级中拆出并向 builder 传递可区分的结果（依赖/认证故障 vs 无记录），属于跨读取路径的契约与可观测性变更，需产品/架构拍板，不适合本次低成本修补一并完成。
- 这次通过删除启动预热去掉了触发源（无身份线程调用 CRED），因此不会再因该路径固化空快照。但残余风险仍在：若运行期 CRED 认证配置错误、令牌失效或 CRED 对全部请求返回 401/403，当前实现仍可能把零入选结果写成快照。建议后续单独立项：让 `CredClient` 将 401/403/认证配置错误与「无记录/主体号非法」区分（至少可观测告警），再由产品/架构决定「整次生成未取得任何有效信用分且存在认证失败」时是否禁止写快照；不要笼统拦截合法的零候选空快照。

## 5. 测试与校验（真实输出）

所有命令在仓库根 `C:\soft\progrom\Livelihood-Platform` 执行，日志保存在本目录。

| 项目 | 命令 | 实测结果 | 退出码 | 证据 |
|---|---|---|---|---|
| gateway 定向（过程中） | `mvn -f pom.xml -pl services/gateway test -o -Dtest='GatewayRoutingIntegrationTest' -DfailIfNoTests=false` | `Tests run: 8, Failures: 0, Errors: 0, Skipped: 0`，`BUILD SUCCESS` | 0 |（最终全量日志已包含该类）|
| gateway 全量 | `mvn -f pom.xml -pl services/gateway test -o` | `Tests run: 243, Failures: 0, Errors: 0, Skipped: 0`，`BUILD SUCCESS`；其中 `GatewayRoutingIntegrationTest` 8 用例、`TimeoutFilterTest` 7 用例、`GatewayPropertiesTest` 9 用例 | 0 | `gateway-full.log`（末行 `MVN_EXIT=0`）|
| prod 全量 | `mvn -f pom.xml -pl services/prod test -o` | `Tests run: 492, Failures: 0, Errors: 0, Skipped: 9`，`BUILD SUCCESS` | 0 | `prod-full.log`（末行 `MVN_EXIT=0`）|
| OpenSpec 严格校验 | `npx --no-install openspec validate --all --strict` | `Totals: 36 passed, 0 failed (36 items)` | 0 | `openspec-validate.log` |
| 文档一致性 | `node scripts/check-doc-consistency.mjs` | `PASS 19 / FAIL 0 / SKIP 3`（服务 10 个；`_common` 无 README/openapi 跳过、汇总章不存在跳过、AI_DEV_LOG 历史日志跳过） | 0 | `doc-consistency.log` |
| 空白检查 | `git diff --check` | 无输出 | 0 | 本次命令输出 |

说明：gateway 全量首次运行曾因外层命令执行窗口到点被停止，日志当时已显示 `BUILD SUCCESS`；为保留可核对的退出码，已在后台完整重跑一次，`gateway-full.log` 为带 `MVN_EXIT=0` 的最终重跑日志。未修改 `09-rewalk2/` 原有内容。

## 6. 本次改动文件清单

代码与配置：
- `services/prod/src/main/java/com/msz/prod/application/recommend/RecommendStartupWarmup.java`（删除）
- `services/prod/src/test/java/com/msz/prod/application/recommend/RecommendStartupWarmupTest.java`（删除）
- `services/gateway/src/main/java/com/msz/gateway/config/GatewayProperties.java`
- `services/gateway/src/main/java/com/msz/gateway/config/GatewayConfiguration.java`
- `services/gateway/src/main/java/com/msz/gateway/filter/TimeoutFilter.java`
- `services/gateway/src/main/resources/application.yml`
- `services/gateway/src/test/java/com/msz/gateway/GatewayRoutingIntegrationTest.java`
- `services/gateway/src/test/java/com/msz/gateway/config/GatewayPropertiesTest.java`
- `services/gateway/src/test/java/com/msz/gateway/config/GatewayPropertiesValidationTest.java`
- `services/gateway/src/test/java/com/msz/gateway/filter/FilterOrderTest.java`
- `services/gateway/src/test/java/com/msz/gateway/filter/InternalPathGuardFilterTest.java`
- `services/gateway/src/test/java/com/msz/gateway/filter/RateLimitFilterTest.java`
- `services/gateway/src/test/java/com/msz/gateway/filter/TimeoutFilterTest.java`
- `services/gateway/src/test/java/com/msz/gateway/ops/GatewayOpsControllerEdgeTest.java`
- `services/gateway/src/test/java/com/msz/gateway/ops/GatewayOpsControllerTest.java`

文档：
- `services/prod/docs/tech.md`
- `services/gateway/docs/README.md`
- `services/gateway/docs/tech.md`
- `services/gateway/deploy/README.md`

证据：
- `docs/qa/merchant-item-chain-20270101/10-fix-n01-v2/README.md`
- `docs/qa/merchant-item-chain-20270101/10-fix-n01-v2/gateway-full.log`
- `docs/qa/merchant-item-chain-20270101/10-fix-n01-v2/prod-full.log`
- `docs/qa/merchant-item-chain-20270101/10-fix-n01-v2/openspec-validate.log`
- `docs/qa/merchant-item-chain-20270101/10-fix-n01-v2/doc-consistency.log`
