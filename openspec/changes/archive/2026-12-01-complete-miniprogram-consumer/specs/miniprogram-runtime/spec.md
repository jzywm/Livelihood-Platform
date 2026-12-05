# Spec Delta

## MODIFIED Requirements

### Requirement: 契约导出的演示数据与标注

演示数据 SHALL 只覆盖后端尚未落地的 operation，其字段名、类型与错误码 MUST 由对应 `openapi.yaml` 导出并保持一致，MUST NOT 手写臆造结构。后端已就绪的服务 MUST NOT 再走演示数据，切换 MUST 按 operation 粒度进行，MUST NOT 以整端开关把已就绪的服务一并挡在演示之后。使用演示数据的数据块 MUST 显式标注「演示数据」，且 MUST NOT 被记为联调通过。

#### Scenario: 演示数据与契约一致

- **WHEN** 比对演示数据出参与 `services/{trade,delivery}/docs/openapi.yaml` 的 schema
- **THEN** 字段名与类型一致，不出现契约外的字段

#### Scenario: 演示数据在界面上可辨识

- **WHEN** 打开依赖演示数据的数据块
- **THEN** 界面上存在「演示数据」标注，且该标注不随加载状态被隐藏

#### Scenario: 仅覆盖后端缺口

- **WHEN** 某 operation 的后端已落地
- **THEN** 该 operation 不再命中演示通道，页面直接读取真实接口

#### Scenario: 按 operation 切换

- **WHEN** 同一页面同时依赖已就绪与未就绪的 operation
- **THEN** 已就绪的走真实接口、未就绪的走演示数据，页面代码不改

#### Scenario: 可切换到真实接口

- **WHEN** 未就绪的服务就绪并从演示通道移除
- **THEN** 同一页面无需改页面代码即可读取真实数据

#### Scenario: 不得记为联调通过

- **WHEN** 汇总本端交付状态
- **THEN** 依赖演示数据的数据块被标为未联调，而不是「已联调」