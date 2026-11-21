# fix-session-family-revocation-race · 任务清单

## 1. 红色用例先行（先 RED，锁定竞态）

- [x] 1.1 交错用例（轮换分支）：装饰器 `SessionStore` 在 `rotate(...)` 进入时触发登出，断言换发 401/2001、不签发、族保持 `REVOKED`；验证：**RED 实证**（旧实现 `SessionFlowTest:468` "Expecting code to raise a throwable"），新实现 GREEN
- [x] 1.2 交错用例（并发重试分支）：装饰器在绑定前触发吊销，断言不签发；验证：**RED 实证**（`:493` 同上），GREEN 后反向保护用例 `liveFamilyConcurrentRetryStillIssuesTokens` 仍绿（未修过头）

## 2. 端口契约与存储实现

- [x] 2.1 `RotateResult`（COMMITTED/REVOKED/ABSENT）+ `rotate` 返回它、`bindAccessJti` 返回 boolean；验证：编译通过、无旧签名残留（`git diff --stat` 10 文件）
- [x] 2.2 `InMemorySessionStore`：族锁内判 `current.revoked()` → REVOKED 且零写入；绑定吊销/缺族返回 false；验证：`InMemorySessionStoreContractTest` 21/0/0
- [x] 2.3 `RedisSessionStore`：ROTATE/CAS_SET 脚本前置判吊销返回 `-1`（终态不重试）；绑定同路径返回布尔；验证：`RedisSessionStoreContractTest` 33/0/0
- [x] 2.4 `FamilyRecord` 合并「吊销优先」+ Javadoc；验证：合并两种组合单测绿

## 3. 业务层

- [x] 3.1 `RefreshTokenStore.rotate` 透传结果、`bindAccessJti` 返回布尔；验证：`SessionFlowTest` 26/0/0
- [x] 3.2 `SessionFlow.refresh` 非 COMMITTED 不签发（401+2001）、`issueAccess` 绑定失败 fail-closed 不返回 token；验证：交错用例 GREEN，正常路径响应不变

## 4. 吊销名单原子化与签发守卫（审计补充 T1/T2）

- [x] 4.1 端口新增 `revokeAll` + `RevocationOutcome(familyFound/revokedNow/revokedJtis)`，实现用**当前**族记录建名单并翻状态；验证：共享契约用例「绑定先完成、吊销后到 → jti 必在名单」双实现绿
- [x] 4.2 `RedisSessionStore` 单个 `REVOKE_ALL_SCRIPT` 完成「CAS → cjson 解码 → 逐条写 `revoked:jti:*` → 置 REVOKED」，`SessionFlow.revokeFamily` 不再自算名单；验证：**真机 Redis 8.0.5 实测**——`revoked:jti:acc_live ttl=900`、`acc_short ttl=60`、已过期 jti 不写、二次调用返回 `-1`、额外 jti `ttl=120`
- [x] 4.3 `rotate` 族键缺失返回 `ABSENT` 且不写；`issue` 存在性守卫（不覆盖既有族）；验证：契约用例绿
- [x] 4.4 `ConcurrentRetry` 先 `store.find` 重读，吊销/缺失 → 补写名单 + 401，杜绝半签发；验证：新用例 `concurrentRetryReReadsFamilyBeforeIssuing` 先 RED 后 GREEN

## 5. 测试与门禁

- [x] 5.1 契约基类共享用例（吊销族拒写/拒绑/名单原子补写/issue 不覆盖/ABSENT），双实现同跑；验证：两套契约测试 GREEN
- [x] 5.2 `mvn -f services/acc/pom.xml verify -nsu`：**Tests run 484, Failures 0, Errors 0, Skipped 7, BUILD SUCCESS**（基线 410 历史值 / 本工作区开工 456 → 484，只增不减）；Skipped 7 = 既有 1 + 新增真实 Redis 用例 6（本机 Windows 连不到 WSL 6379，`Assume` 跳过，脚本语义已用 CLI 真机取证）
  - **I2（评审 2026-11-07）：Lua 脚本在 CI 中未被真实执行**——`FakeRedis` 用 Java 逐脚本重写语义（其 Javadoc 自述），`RedisSessionStoreRealRedisTest` 6 条在本机被 `Assume` 跳过。**故 484 绿不含 Lua 运行时验证**；本轮以 `redis-cli --eval` 真机取证（Redis 8.0.5：`ttl=900/60`、二次调用 `-1`、额外 jti `ttl=120`）替代，CI 必跑列为 §6.3 待办，不得静默计入。
- [x] 5.3 登记回勾：`add-refresh-token-rotation/tasks.md` §10.1 勾选并注明承接（§10.2 不动）——**已完成 2026-11-07**：10.1 勾选 + 追加闭环注记（落地点/T1/证据三件），10.2 未动
- [ ] 5.4 提交门禁：`commit-check`（Conventional Commits + 中文 subject + 无 `[AI]` 前缀）——**待办（提交前须取得用户确认）**

## 6. 未纳入本轮（如实登记）

- [ ] 6.1 真实 Redis 用例在本机的可达性：Windows→WSL 的 `127.0.0.1:6379` 不通，故 6 条断言以 `Assume` 跳过；需 WSL 侧 `bind 0.0.0.0` 或 Windows `portproxy`，或改以环境变量注入端点
- [ ] 6.2 `ADD` 一次真实 Redis 全链路验签（drill 口径）：本轮只用 `redis-cli --eval` 验证脚本语义，未跑 ACC 进程级真机闭环

- [ ] 6.3 **Lua 脚本 CI 覆盖（评审 I2）**：为 `real-redis` 类用例提供 CI profile（容器内 Redis 7/8）使其**必跑**；在此之前交付说明必须标注「Lua 运行时语义由 CLI 取证、CI 未覆盖」
- [x] 6.4 **并发重试 refresh 的 exp 语义（评审 M7，既有行为非本次引入）**：`ConcurrentRetry` 重签的 refresh exp = now+7 天而族不续期，客户端会拿到「看起来 7 天、实际随族失效」的凭据；服务端仍会拒，非安全洞 —— **已修（2026-11-07，评审 M7 收口）**：`RefreshTokenStore.current()` 改为按**族剩余寿命**签 `exp`（族已到期按 1 秒下限），不再套用 refresh 配置有效期；证据：新增 `RefreshTokenStoreTest.currentRefreshTokenDoesNotOutliveFamily` 两条用例（族临界对齐族到期 / 族已过期落 1 秒下限）先 RED（`exp=1760604800` vs 族到期 `1760000060`）后 GREEN，`mvn verify` 由 486 → **488 用例 0 失败**。
- [ ] 6.5 **Redis 部署约束（评审 M9）**：`REVOKE_ALL_SCRIPT` 在 Lua 内拼接未在 `KEYS` 声明的名单键，单实例/主从可用，Cluster 下跨槽会失败（fail-closed 503）；部署必须保持单实例或主从
