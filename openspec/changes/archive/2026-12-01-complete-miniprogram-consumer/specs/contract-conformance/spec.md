# Spec Delta

## ADDED Requirements

### Requirement: 契约补字段与补端点必须向后兼容

契约补充字段时 MUST 声明为可选或带缺省值；补充能力时 MUST 以新增 operation 表达；MUST NOT 借补充之机修改既有字段的必填性、枚举取值、错误码或响应形状。契约修正 MUST 在同一批改动内重生成对应派生类型并运行契约漂移门禁，且退出码为 0。

#### Scenario: 补字段不破坏既有调用方

- **WHEN** 为满足新增页面需要在既有 schema 中补充字段
- **THEN** 该字段在 schema 中为可选或带缺省值，既有调用方不传该字段时行为不变

#### Scenario: 声明的 BREAKING 必须同批落地

- **WHEN** 某次契约补充确需打破兼容（如新增必填写入参）
- **THEN** 该变更 MUST 在 proposal 中显式列为 BREAKING 并写明调用方必须同步的改动；未列为 BREAKING 的补充项 MUST NOT 改变既有 operation 的必填性

#### Scenario: 补能力以新增 operation 表达

- **WHEN** 需要新增一个可被调用的能力
- **THEN** 以新增 operation 的方式加入契约，既有 operation 的路径、方法、必填入参与响应形状保持不变

#### Scenario: 同批重生成与漂移门禁

- **WHEN** 契约文件被修改
- **THEN** 同一批改动内重生成对应派生类型并运行契约漂移门禁，退出码为 0，缺任一项即视为未完成