# Spec Delta

## ADDED Requirements

### Requirement: 页面文档引用的 operation 必须有契约来源

页面前端文档（`apps/miniprogram/docs/**`；PC 端当前无 `docs/` 目录，暂不在覆盖范围，见 design D7）中出现的每个 `METHOD /服务/路径` 引用，MUST 能在对应 `services/<svc>/docs/openapi.yaml` 中找到来源。系统 SHALL 提供 `scripts/check-doc-operation-refs.mjs` 做该校验，并在引用缺失时以非零退出码报出「文档位置 / 引用 / 缺失的契约路径」三项。既有 `scripts/check-doc-contract-status.mjs` 只校验状态列的 A、B 两向（契约已有但文档标「契约无」／文档标「已定」但契约没有），**两侧都自认缺失**的引用不在其覆盖内，故 MUST 由本项独立校验。

#### Scenario: 引用与契约一致时通过

- **WHEN** 页面文档引用的每个 operation 都能在对应服务的 `openapi.yaml` 的 `paths` 中找到相同方法与路径
- **THEN** 脚本退出码为 0，不输出差异

#### Scenario: 引用契约不存在的 operation 被阻断

- **WHEN** 页面文档引用了某个在 `paths` 中零命中的路径或方法（例如文档写 `GET /prod/items/{itemId}/skus` 而契约无此路径）
- **THEN** 脚本输出该引用的文档位置、引用原文与缺失的契约路径，退出码非零，提交被阻断

#### Scenario: 契约缺口必须先入契约

- **WHEN** 某页面所需 operation 尚未写入契约，而页面文档已先行引用
- **THEN** 该次改动 MUST 被判为未完成：必须先把 operation 补进契约并重生成派生类型，页面文档方可引用；MUST NOT 以「先写文档、后补契约」的方式通过校验

### Requirement: 新增 operation 与派生类型必须同批落地且跨服务形状一致

本变更新增的 3 个公开 operation（PRD-4 / PRD-5 / TRD-7）与服务端间通道 MUST 先写入对应 `services/<svc>/docs/openapi.yaml`，再由生成器重生成 `openapi.apifox.json` 与 `packages/api-client/src/generated/*.d.ts`；两处派生 MUST NOT 手改。`services/prod` 与 `services/trade` 的同名 schema MUST 逐字一致。契约变更牵动数据模型时 MUST 同批回写数据模型文档并留「已改判」痕迹。

#### Scenario: 契约与派生同批一致时通过

- **WHEN** 契约新增 operation 后，`openapi.apifox.json` 与 `generated/{prod,trade}.d.ts` 均由生成器重生成
- **THEN** `node scripts/check-contract-drift.mjs` 退出码为 0，且 `prod` 与 `trade` 的 operation 计数在契约与派生物两侧相等

#### Scenario: 派生未重生成被阻断

- **WHEN** 契约已新增 operation，而派生 `openapi.apifox.json` 仍是旧版本
- **THEN** 漂移门禁输出 `MISSING <METHOD> <path>` 并以非零退出码阻断，该次改动 MUST NOT 视为完成

#### Scenario: 跨服务同名 schema 形状漂移被判定为缺陷

- **WHEN** `services/prod` 与 `services/trade` 的 `ItemReviewPage` / `ItemReviewView` 在字段名、类型或必填性上任一处不一致（含 `rating` 的 1~5 边界、`positiveRate` 的 string 小数口径、`SkuView.price` 与 `item.price` 同为 string 小数）
- **THEN** 该次改动 MUST 被判为未完成：按 PROD 侧形状同步 TRADE 侧，MUST NOT 让消费方在服务端二次映射或补字段

#### Scenario: 内部通道不得进公开 paths

- **WHEN** 新增服务端间通道 `GET /trade/internal/items/{itemId}/reviews`
- **THEN** 该条目 MUST 只出现在 `x-external-interfaces.endpoints` 内，公开 `paths` 下 `/trade/internal/` 命中 MUST 为 0，且网关 `gateway.internal-paths` 命中该前缀即返回 `404 + 3006`

#### Scenario: 契约改判必须留痕

- **WHEN** 契约变更要求推翻既有已写死的设计（例如 `implement-prod-service` 设计里「不建 `sku` 表」）
- **THEN** MUST 在同批回写数据模型文档，并在被推翻的变更工件里留下「已改判」及依据出处，MUST NOT 静默补表或只改实现不改工件