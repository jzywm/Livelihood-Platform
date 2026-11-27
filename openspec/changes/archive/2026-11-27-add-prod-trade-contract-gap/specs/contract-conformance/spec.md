# Spec Delta

## ADDED Requirements

### Requirement: 缺口端点先入契约再被前端引用

前端引用的每个端点 MUST 已在对应服务的 `openapi.yaml` 中定义；文档标注「契约无」的端点 MUST 先补契约并重生成类型产物，之后才允许被页面、联调场景或端点函数引用。

#### Scenario: 引用未定义端点被阻断

- **WHEN** 前端端点函数引用契约中不存在的路径
- **THEN** 类型检查或契约漂移门禁失败，MUST NOT 通过合入

#### Scenario: 契约补齐后可引用

- **WHEN** 缺口端点写入 `openapi.yaml` 并重生成类型产物
- **THEN** 端点函数可用，契约漂移门禁通过

### Requirement: 新增契约操作必须登记来源与状态

新增 operation MUST 在接口文档中登记来源（沿用 / 本期新增）与状态；文档状态与 `openapi.yaml` 不一致时 MUST 被一致性检查检出。

#### Scenario: 状态列与契约一致

- **WHEN** 某端点在契约中已定义但文档仍标注「契约无」
- **THEN** 一致性检查报出该差异并阻断

#### Scenario: 新增操作有出处

- **WHEN** 审阅新增 operation
- **THEN** 每个都能追到接口文档条目与决策记录编号