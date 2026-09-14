# Tasks: implement-acc-service

> 顺序按 design.md D2（由内向外）；每任务完成标志 = 对应测试红→绿 + `mvn test` 全绿。测试口径对齐 `services/acc/docs/test-plan.md`。

## 1. 基础组件（services/_common 最小版，伞变更 1.3~1.5 收口）

- [x] 1.1 新建 `services/_common` Maven 模块（Java 17），落地 Envelope、ErrorCode 分段常量（0/1xxx/2xxx/3xxx/4xxx/5xxx）、分页与 Idempotency-Key 约定；验证：错误码值与 `services/_common/openapi.yaml` 一致、ACC 依赖编译通过、常量表单测全绿
- [x] 1.2 实现 infra-idgen：雪花+号段双轨、workerId Redis INCR 租约、时钟回拨三档（L1≤5s 退避 / L2 切号段 / L3 拒绝发号+告警钩子）；验证：UT-F03~F07 口径单测红→绿（批量唯一性、三档行为、workerId 撞车拒绝）
- [x] 1.3 实现 `@ShardingKey` 注解 + MyBatis-Plus 按月路由拦截器（路由以业务字段 created_at 为准）；验证：结合已绿的 ShardingRouter 的拦截器单测通过（UT-B05~B07 口径）

## 2. ACC 基础设施层

- [x] 2.1 实现 AesGcmCipher（AES-256-GCM）+ KeyProvider（生产 KMS 接口 / 测试本地测试凭据）+ 加解密 TypeHandler；验证：UT-F01 口径单测（round-trip、密文不含明文、轮换兼容）
- [x] 2.2 实现 HashTailStore：Redis `acc:hash:{accountId}` Lua 原子「取链尾→算 hash→回写」+ 异步核对 + Redis 丢失从最近月表反查重建；验证：并发写链尾一致性与重建用例通过（对齐 design.md D-1 方案 A）
- [x] 2.3 实现鉴权 Filter 最小版（Bearer JWT 解析/Redis 吊销/六方角色透传）+ 日志脱敏切面；验证：无 token 2001、越权 2002、非监管访问 funds 403、日志无明文 L1 字段用例通过

## 3. 数据层（Flyway DDL + Mapper）

- [x] 3.1 Flyway DDL：account / realname_record / wallet_binding / reconcile_task / acc_idempotency_record + wallet_flow_YYYYMM 12+2 张月表，`acc_` schema 前缀，索引与唯一键按 er.md §6/§7；验证：IT-06 口径（DDL 就绪、跨月路由真实落对表）
- [x] 3.2 实现 Mapper/DAO：ShardingKey account_id 强制下推、uk_open_id / uk_account_channel / uk_channel_order_no（NULL 豁免）、wallet_flow 应用账号无 UPDATE/DELETE 权限；验证：Testcontainers DAO 测试通过（UT-B03/B08 口径：唯一键冲突被拒、NULL 多行共存、库层拒绝写）
- [x] 3.3 实现幂等记录组件（acc_idempotency_record + uk(idempotency_key)，重复返回首次结果 3008）；验证：UT-C07/D04 口径用例通过

## 4. 应用层（用例编排）

- [x] 4.1 RegisterFlow：captchaToken 一次性校验、mobile_hash 判重（S-6）、建 realname_record(REALNAMING)、调通道授权；验证：register 正反用例（幂等命中返回 accountId、captchaToken 失效）
- [x] 4.2 RealnameCallbackFlow：验签+时间戳窗口+nonce、bizId 幂等、uk_open_id 判重、状态机迁移（RealnameStatusMachine 复用）、pass=false 失败路径、建户回填 account_id/callback_at；验证：WireMock 回调桩（成功/验签篡改/重放/pass=false/通道不可用）用例通过（UT-A04~A07、IT-01/IT-02 口径）
- [x] 4.3 WalletFlowQueryService：from/to 跨月逐表分页合并排序、无日期默认 12 月热表、summary 聚合（无余额字段）；验证：UT-B06/B07/B09 口径 + IT-03（SETTLE recordFlow → summary 一致）
- [x] 4.4 BindFlow：实名校验 3001/3002、PaymentChannelPort 通道校验（失败/超时 4002 可重试）、复用原行幂等、解绑置 UNBOUND；验证：UT-C01~C06 口径 + WireMock 通道桩用例
- [x] 4.5 ReconcileFlow：Idempotency-Key、异步核对（从库/不压 OLTP）、finish DONE/DIFF + 3009；验证：UT-D01~D03/D05 口径用例
- [x] 4.6 CloseFlow：无进行中业务校验、closed_at/close_reason 软关闭留痕；验证：UT-F08 口径用例（不物理删除、注销后访问被拒）

## 5. 接口层（16+1 契约）

- [x] 5.1 实现 16 个前端接口 controller（captcha/realname/wallet/binding/funds/account），Envelope + 参数校验（1001/1002/1003）+ 脱敏出口；验证：MockMvc 逐接口契约测试，schema/枚举/必填与 openapi.yaml v1.1.0 一致（test-plan §5.2）
- [x] 5.2 错误码矩阵与鉴权矩阵：2001/2002/2003/3001/3002/3006/3008/3009/4001/4002/5000/5001/5002 逐码 + 六方角色/监管二次鉴权；验证：test-plan §5.5 矩阵全通过
- [x] 5.3 回调接口（POST /acc/realname/callback）仅内网 + 验签 + 幂等，网关不暴露；验证：外部调用被拒、验签失败拒收用例
- [x] 5.4 internal 接口：getRealname(accountId)/getAccount(accountId)/recordFlow（内部 Token）；验证：内部 Token 鉴权 + IT-03 记账链路用例

## 6. 测试与门禁收口

- [ ] 6.1 接入 JaCoCo 覆盖率门禁；验证：行/函数 ≥80%、分支 ≥75%（实名/记账/绑定核心域 ≥90%），`mvn verify` 达标
- [ ] 6.2 test-plan 映射核对：本变更已覆盖用例 ID 全绿，未覆盖项（E 组、F03~F09 部分、§3/§6/§7）在 test-plan.md 标注登记；验证：映射表更新且 `mvn test` 全绿无跳过
- [ ] 6.3 伞变更勾销准备：登记 `add-m1-core-capabilities` tasks 2.1/2.2 验证证据清单；验证：证据清单（测试报告/契约核对/越权用例）齐备
