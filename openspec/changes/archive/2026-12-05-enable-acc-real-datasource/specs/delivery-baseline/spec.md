# Spec Delta

## ADDED Requirements

### Requirement: 数据源按配置在占位与真库之间切换

`acc` 的数据源 SHALL 由配置决定：`acc.db-url` 为空时 MUST 使用占位实现并保持「任何 DB 调用明确失败」的既有语义；非空时 MUST 使用真实连接池，并在启动期由迁移建表，迁移失败 MUST fail-fast 而非降级为占位。两种形态的切换 MUST 只靠配置，MUST NOT 需要改代码或重新打包。

#### Scenario: 未配置库时保持占位

- **WHEN** 启动时未提供 `acc.db-url`
- **THEN** 服务以占位数据源启动成功，涉及 DB 的调用按既有语义明确失败

#### Scenario: 配置真库时迁移建表

- **WHEN** 提供 `acc.db-url` 且库可连
- **THEN** 启动期执行 `db/migration` 建表，服务就绪后账户相关读写可用

#### Scenario: 真库不可达即启动失败

- **WHEN** 提供了 `acc.db-url` 但连接失败或迁移失败
- **THEN** 启动以非零退出并给出可读原因，MUST NOT 静默退回占位数据源