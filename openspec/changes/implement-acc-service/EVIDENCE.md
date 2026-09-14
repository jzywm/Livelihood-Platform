# EVIDENCE — implement-acc-service 验证证据清单

> 用途：任务 6.3 —— 为伞变更 `add-m1-core-capabilities` tasks 2.1/2.2 的勾销准备验证证据。
> 生成：2026-09-14 · 控制器汇总（依据 SDD ledger `.superpowers/sdd/tasks/progress.md` 与各节评审报告）。

## 伞变更 2.1（ACC 实名注册与回传回调）验证项

| 验证项 | 证据 |
|---|---|
| `services/acc/docs/openapi.yaml` 16 个接口按契约实现 | `ContractTest`（28 例：path/method/schema/枚举/Envelope 断言）；契约源未改动（唯一可手改源 openapi.yaml v1.1.0） |
| 回调验签 | `HmacSignatureVerifierTest`（篡改/错密钥/畸形签名）+ `CallbackSecurityTest`（坏签名 → 4001 拒收）+ `WireMockChannelTest`（验签篡改 4001）；实现 `infrastructure/crypto/HmacSignatureVerifier`（常数时间比较） |
| 回调幂等 | `RealnameCallbackFlowTest` UT-A06（同 bizId 重放幂等返回原 accountId）、UT-A04（uk_open_id 判重）+ `CallbackSecurityTest`（重放幂等 200） |
| 实名状态机 | `RealnameStatusMachineTest` UT-A01~A03/A09 + `RealnameCallbackFlowTest` UT-A02（SUSPENDED）/A07（pass=false 可重试） |

## 伞变更 2.2（钱包记账与流水查询）验证项

| 验证项 | 证据 |
|---|---|
| 流水只增不改 | 应用层：`WalletFlowMapperTest` 反射断言无 update/delete 方法；库层：`WalletFlowMapperTest` UT-B03/SEC-09（acc_app 对 wallet_flow_* UPDATE/DELETE 均 SQLState 拒绝）；哈希链：`HashChainServiceTest` UT-B02（篡改检出）+ `RedisHashTailStoreTest`（并发链一致） |
| 跨月查询路由正确 | `ShardingRouterTest` UT-B05/B06/B07 + `WalletFlowMapperTest`（落对表）+ `WalletFlowQueryServiceTest`（跨月合并排序不重不漏）+ `FlywayMigrationTest` IT-06（14 张月表） |
| 他人流水查询返回 2002 | `AuthMatrixTest`（A 的 token 查 B 的 flows/bindings → 2002）+ `BindFlowTest` UT-C08（越权解绑 2002）+ `FundsGuardTest` SEC-01（跨账号 ownsResource=false） |
| 纯记账簿无余额 | `WalletFlowQueryServiceTest` UT-B09（返回类型无 balance 反射断言） |

## 全量验证证据

- 测试：`cd services/acc && mvn test` → **253 例，0 fail / 0 error / 0 skipped，EXIT=0**（控制器 2026-09-14 独立复核）。
- 覆盖率门禁：`mvn verify` JaCoCo 检查（BUNDLE 行 ≥80%/分支 ≥75%；com.msz.acc.domain.* 行/分支 ≥90%）——见任务 6.1 执行结果。
- 评审链：S1~S5 五节全部 Spec ✅/Approved（评审报告见 `.superpowers/sdd/tasks/*-review-*.md`，deferred Minor 清单见 ledger）。
- 提交：`git log 9942ac0..HEAD`（S1 077c766 → S5 fix bd0ba39，全部 `[AI] feat/fix(acc|common)` Conventional Commits）。

## 留待伞变更收口的已知项

- 未覆盖/部分覆盖清单见 `services/acc/docs/test-plan.md` §11.2（UT-A08 JOB、E06 限流、IT-07/08、§3/§6/§7 阶段项）。
- deferred Minor 全集见 SDD ledger（S1×4、S2×6、S3×6、S4×5、S5×8，均不阻塞 M1 功能正确性，交整体评审 triage）。
