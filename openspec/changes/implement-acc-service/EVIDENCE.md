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

- 测试：`cd services/acc && mvn verify` → **288 例，0 fail / 0 error / 0 skipped，EXIT=0，BUILD SUCCESS**（控制器独立复核；acc 模块 surefire 口径，`services/_common` 另有独立 20 例）。
- 覆盖率门禁：JaCoCo check「All coverage checks have been met」——BUNDLE 行 ≥80%（实测 88%+）、分支 ≥75%、com.msz.acc.domain.* 行/分支 ≥90%（任务 6.1）。
- 评审链：S1~S5 任务级评审全 Approve + **最终整体评审（ec612ddc）With fixes → 修复波 5 项（I-4/I-5/I-6/I-7/S2-⑤）已修复并复评审**（deferred 29 项 triage 见 ledger）。
- 提交：`git log 9942ac0..HEAD`（S1 077c766 → 修复波 3c5608d，全部 `[AI] feat/fix/build/test/docs/chore` Conventional Commits）。

## 留待伞变更收口的已知项

- **计划方裁决项（I-2/I-3，同一 schema 决策）**：注册 role 建户恒 CONSUMER、mobile_hash 判重死路径——er.md 冻结于本变更，建议伞变更升 er.md v1.2 + V3 迁移（realname_record 增 role/mobile/mobile_hash 列并回填），本分支豁免。
- **伞变更装配/发布验收项**：I-1 事务边界（Spring TX 装配）、I-8 装配三件套（WorkerIdRegistry 租约/MyBatis-Spring/Lettuce）、I-9 月表滚动预建+授权流程（2026-08 前上线即可）、I-4 的 Redis 吊销替代 Noop、E06 限流 429。
- 未覆盖/部分覆盖清单见 `services/acc/docs/test-plan.md` §11.2（UT-A08 JOB、E06 限流、IT-07/08、§3/§6/§7 阶段项）。
- deferred Minor 全集（29 项，最终评审 triage：merge 前必修 3 项已随修复波 3c5608d 解决，余 26 项可延后）见 SDD ledger `.superpowers/sdd/tasks/progress.md`。
