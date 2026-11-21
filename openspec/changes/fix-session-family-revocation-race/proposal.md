# fix-session-family-revocation-race

## Why

`add-refresh-token-rotation` 最终复评遗留 §10.1(Important):换发轮换以「消费旧 refresh 时的族快照」为基底写回,而写回路径只合并短 token 的 jti、不校验族状态。若登出或重用检测(整族吊销)恰好落在 consume 与 rotate 之间,族会被写回 `ACTIVE` 并换上新 `currentJti`——登出对该条 refresh 失效,攻击者可继续换发、每次续 7 天。A1 修复已把族寿命从 ≈15 分钟恢复到 refresh 有效期(7 天),该窗口因此从「会被短 TTL 自愈」变成持续整个 refresh 有效期。

同一根因还有第二个出口(本轮读码发现,原登记未列):换发的并发重试分支在陈旧族快照上再签一条短 token,该 token 被绑进已吊销族,却永远不会写入网关读取的 `revoked:jti:{jti}` 名单,因而在入口仍可放行最长 15 分钟。修法必须同时封住「族状态被回写」与「已吊销族上继续签发」两个出口,否则登出语义仍不成立。

## What Changes

- **端口契约**:`SessionStore.rotate(...)` 返回 `RotateResult`(`COMMITTED` / `REVOKED`),`SessionStore.bindAccessJti(...)` 返回 `boolean`;两个实现在各自的原子区内判定「族已 `REVOKED` 即拒写 / 拒绑」。
- **业务层**:`RefreshTokenStore.rotate` 透传结果;`SessionFlow.refresh` 收到 `REVOKED` 时**不签发任何令牌**,按 401 + `2001` 拒绝;`issueAccess` 在绑定被拒时不返回 token。
- **防御层**:`FamilyRecord` 的合并语义收紧为「吊销优先」——任何写回路径(含实现漏判)都不会把 `REVOKED` 覆盖回 `ACTIVE`。
- **存储实现**:Redis 侧 Lua 脚本在族键 CAS 写回前判定 `status == REVOKED` 并以哨兵值返回;**跨服务键契约不变**(仍是 `acc:session:` / `acc:refresh:` / `revoked:jti:`,键名、TTL、取值语义一律不动)。
- **BREAKING(内部端口)**:上述两个方法签名变更,所有实现与契约测试同步;网关侧无需改动,其只读 `revoked:jti:` 的口径不受影响。
- **测试**:新增交错用例(登出与轮换在 consume→rotate 窗口内交错 → 换发必须失败且族保持 `REVOKED`),并发重试分支在已吊销族上不签发短 token;原有 410 用例保持全绿。

## Capabilities

### New Capabilities

(无——本次不引入新能力,只收紧既有会话凭据能力的并发语义。)

### Modified Capabilities

- `acc-session`:追加「会话族吊销不可逆」需求——族一旦吊销,其后再完成/落地的轮换与签发一律被拒绝,族状态永不回退为 `ACTIVE`;并明确并发重试不得在已吊销族上签发访问令牌。

## Impact

- **代码**:`services/acc` —— `application/port/SessionStore.java`、新增 `RotateResult`、`infrastructure/auth/session/{InMemorySessionStore,RedisSessionStore,FamilyRecord,RefreshTokenStore}.java`(含 Lua 脚本)、`application/SessionFlow.java`,以及契约测试基类与交错用例。
- **不改动**:网关 `services/gateway`(只读吊销名单,零改动)、`_common`、`openapi.yaml`、数据库结构。
- **验证**:`mvn -f services/acc/pom.xml verify -nsu` 全量绿(本变更前基线 410 用例 0 失败)+ 新增交错用例先 RED 后 GREEN;本轮不复跑真机会话演练(用户裁定)。
- **外部依赖**:无新增依赖;Redis 契约测试沿用现有内嵌 Redis 通道。
