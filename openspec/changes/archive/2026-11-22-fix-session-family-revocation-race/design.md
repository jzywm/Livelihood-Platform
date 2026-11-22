# 设计：会话族吊销不可逆（并发写回与签发）

## Context

见 `proposal.md` — Why。当前实现的形状（本变更要动的三个点）：

1. `RefreshTokenStore.rotate(family, consumedJti)` 以**调用方传入的族快照**为基底构造新记录，并把状态写成字面量 `ACTIVE`（`RefreshTokenStore.java:176`）。
2. 两个存储实现的写回路径（`InMemorySessionStore.java:56`、`RedisSessionStore.java:131`）只把「快照之后被并发绑定的短令牌 jti」合并进来（B11），单值字段 `status` 一律取快照值。
3. `SessionFlow.refresh` 的并发重试分支（`SessionFlow.java:127`）与轮换分支都在消费结果之上签发短令牌，签发前仅调用 `bindAccessJti` 绑定，不校验族状态。

已具备的可复用机制：Redis 侧族键写回已是「读 → 算 → Lua 比较写入」的 CAS 循环；`FamilyRecord` 已有集中合并点；时钟可注入（`LongSupplier`）；两个存储实现共享同一套端口契约测试。

## Goals / Non-Goals

**Goals**

- 族吊销成为**单调**状态：任何陈旧快照写回都无法回退它。
- 已吊销族上**不再签发**任何令牌（含并发重试分支）。
- 跨服务键契约（`acc:session:` / `acc:refresh:` / `revoked:jti:`）与网关侧零改动。

**Non-Goals**

- 不改变并发宽限窗口语义与单次使用语义。
- 不引入跨键事务（不新增「族墓碑」键）。
- 不重写「消费 + 轮换」为单一存储原子操作（见 D4）。
- 不处理 `add-refresh-token-rotation` §10.2（`X-Forwarded-Proto`）与登记回勾。

## Decisions

### D1 · 端口以返回值表达「已吊销」而非抛异常

`SessionStore.rotate(...)` 返回 `RotateResult`（`COMMITTED` / `REVOKED`），`bindAccessJti(...)` 返回 `boolean`。

- **为什么**：吊销是**预期的竞争结果**，不是存储故障。用异常会让调用方难以区分「存储不可用（503 fail-closed）」与「族已吊销（401）」，而这两条路径的错误码完全不同（`5003` vs `2001`）。
- **备选**：① 抛专用 `FamilyRevokedException` —— 与 {@code SessionStoreUnavailableException} 语义混淆，且异常在热路径上是控制流；② 让 `rotate` 返回新的 `FamilyRecord`，调用方自行判空 —— 结果语义不显式，容易漏判。故选返回值。

### D2 · 判定点是存储的原子区，而不是业务层的「读后再判」

- **为什么**：窗口存在于 consume 与 rotate 之间，业务层再读一次族记录只能把窗口缩小到「读与写之间」，仍然开。判定必须在持有族键的那次写入内部完成：InMemory 在 `synchronized (familyLock)` 内、Redis 在 CAS 脚本内。
- **备选**：业务层 rotate 前 `find()` 一次再判 —— 只是窄窗口，不消除；已否决。

### D3 · 吊销优先在 `FamilyRecord` 合并处再兜一层

`mergedWithAccessJtisOf(...)`（或其继任方法）在合并时以「任一方为 `REVOKED` 则结果为 `REVOKED`」为准。

- **为什么**：端口契约靠实现遵守；合并语义是编译期无法绕过的那一层。即使将来新增第三个存储实现漏判，族也不会复活。
- **代价**：合并方法语义从「合并 jti」扩展为「合并 jti + 状态取严」，需在 Javadoc 写明。

### D4 · 不把 consume+rotate 合并成单一原子操作

- **为什么**：正确性与 D2 等价（同一把键、同一 CAS），但会推翻 A1（族寿命只由 refresh 决定）与 B11（并发绑定合并）两轮修复的结构，回归面最大、收益边际最低。本轮选择「最小充分」改法。

### D5 · 拒绝签发，而不是「签发后立刻写吊销名单」

- **为什么**：事后补偿要依赖第二次写入成功，且令牌可能已进入响应；签发前拒绝是唯一无窗口的做法（延续既有「先绑定、后签发」约定：绑定被拒 → 不签发）。

## Risks / Trade-offs

- **[端口签名变更波及面]** → 两处方法签名改动由编译期强制覆盖；契约测试基类同时约束两个实现，任何漏改立刻红。
- **[Redis CAS 循环在「已吊销」分支的退避]** → 已吊销即终态，实现直接返回 `REVOKED`，不再重试；避免把终态当成冲突反复空转。
- **[并发重试误伤]**（把正常多标签页换发判成吊销）→ 交错用例同时保留「未吊销族的并发重试仍放行」场景，防止修过头。
- **[既有 410 用例的期待值变化]** → 只在新增拒绝路径上改变结果；正常运行路径的返回码与响应体不变。

## Migration Plan

- 无数据迁移、无键结构变更：族记录 JSON 字段不变，Redis 里已有的 `REVOKED` 记录在新代码下同样被识别。
- 部署：ACC 单服务滚动发布即可；网关无需同步发布（它只读 `revoked:jti:`）。
- 回滚：回滚到旧版 ACC 即可；期间若族已被吊销，旧代码的既有判定（consume 先读族并判 `revoked`）仍会拒绝，不会出现放行。

## Open Questions

（无——本轮口径已在提案与规格中确定；`X-Forwarded-Proto` 部署复核与登记回勾不属本变更。）

## 审计补充（2026-10-09，只读审计子代理 · 写回点 14 条穷举）

严格义的「陈旧快照覆盖单值字段」除 D1–D3 覆盖的两处外没有第三处（其余写回均以 CAS 重读值或锁内 `find` 值为基底）。但安全义上多出两个出口，按用户裁决纳入本变更：

- **T1 吊销名单派生自陈旧快照**：`SessionFlow.revokeFamily` 先用快照算名单（`SessionFlow.java:190`）再 `markRevoked`（:193），后者虽重读到含新 jti 的当前记录却只写 `status`，新 jti 永不进 `revoked:jti:*` → 并发绑定的短令牌逃过吊销，最长 15 分钟。
- **T2 绑定无吊销门**：`bindAccessJti` 的 mutator 不判 `current.revoked()`（`RedisSessionStore.java:159-162`、`InMemorySessionStore.java:94`）。

### D6 · 吊销名单写入与状态翻转合并为一次原子动作

`SessionStore` 增加「整族吊销」端口方法（取代调用方分别算名单 + `markRevoked`）：实现必须在自身临界区内用**当前**族记录的 `accessJtis` 逐条写 `revoked:jti:*` 并翻转 `status`。

- **为什么**：名单与状态若分两步，两步之间必然有窗口；把两者放进同一临界区才使「吊销 = 令牌不可用」等价成立。
- **Redis 实现**：单个 Lua 脚本内 `cjson` 解码族记录 → 遍历 `accessJtis` 写名单 → `SET` 族记录为 `REVOKED`（同一脚本内完成，天然原子）。
- **备选**：调用方「写名单 → markRevoked → 再补写一次名单」——两次补写之间仍是窗口，且补写失败不可观测；已否决。

### D7 · 签发守卫与三处小洞一并闭合

- `bindAccessJti` 返回 `boolean`，已吊销族返回 `false`；`SessionFlow.issueAccess` 收到 `false` 必须**不返回令牌**（fail-closed），不得静默 `return`。
- `ConcurrentRetry` 分支先 `store.find` 重读族，`revoked` 即按 `Replay` 处置（避免「refresh 给了、短 token 没给」的半签发）。
- `rotate` 在 `current == null`（族键已过期/被清理）时**放弃写入**，不得用快照复活。
- `issue` 增加存在性守卫（键已存在则不覆盖），防止将来出现「族重建」调用点时静默复活已吊销族。

### 审计残留（本轮不修，登记）

- `InMemorySessionStore` 的锁仅进程内，多实例部署无跨实例互斥——该类本就声明只用于测试/演练，不用于真实部署。
