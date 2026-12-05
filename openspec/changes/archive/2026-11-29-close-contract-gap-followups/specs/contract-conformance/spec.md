# Spec Delta

## ADDED Requirements

### Requirement: 一致性门禁接入提交与合入流程

文档状态与契约的机械校验 MUST 在本地提交与 PR 合入两处被调用；只提供脚本而未被任何入口调用 MUST NOT 视为满足。门禁 MUST 只对已登记行判红，未登记的端点只统计、不计入阻断。

#### Scenario: 本地提交被阻断

- **WHEN** 把一条已登记端点的状态列改成与契约不一致并提交
- **THEN** 提交被阻断，并打印差异行

#### Scenario: PR 合入被阻断

- **WHEN** 同类不一致的改动进入 PR
- **THEN** 流水线失败，MUST NOT 以「仅报告」方式放行

#### Scenario: 未登记不误判

- **WHEN** 契约中存在有意不登记到接口文档的端点
- **THEN** 只计入统计，MUST NOT 因此判红

### Requirement: 跨服务字段必须登记口径编号

新增或变更的跨服务字段 MUST 在 `docs/联调口径` 登记条目（编号、方向、语义、失败码）；MUST NOT 只存在于某份变更设计的 Open Questions 中。

#### Scenario: 字段可按编号检索

- **WHEN** 审阅一个跨服务字段
- **THEN** 能按编号查到方向、语义与失败码，并与 `openapi.yaml` 一致

#### Scenario: 未登记视为未完成

- **WHEN** 字段已进契约但未登记口径
- **THEN** 评审 MUST 视为未完成，MUST NOT 以「契约里有」替代登记

### Requirement: 行为承诺必须有机制或待定标记

契约 operation 的描述若承诺了跨服务行为（如库存回补），MUST 同时给出实现机制，或显式标注「机制待定 + 登记编号」；MUST NOT 留下无出处、无机制的承诺。

#### Scenario: 承诺可追溯

- **WHEN** 审阅取消订单的描述
- **THEN** 能追到回补机制的登记编号或实现说明

#### Scenario: 裸承诺被报出

- **WHEN** 契约承诺了跨服务行为且既无机制也无编号
- **THEN** 一致性检查或评审 MUST 报出该条