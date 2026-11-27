# 契约一致性能力规范

## Purpose
让「代码实现」与「接口契约」之间的差异可被系统查出、按统一口径处置，并把派生文档的一致性从人工纪律变成提交即校验的门禁，使同一件事在仓库里只有一个说法。

## Requirements

### Requirement: 契约是唯一事实源
当代码实现与 `services/<svc>/docs/openapi.yaml` 冲突时，系统 SHALL 以契约为准修改代码；只有在契约自身存在错误时，才允许修改契约，且 MUST 在同一批改动内重生成对应 `packages/api-client/src/generated/<svc>.d.ts` 并运行 `scripts/check-contract-drift.mjs` 且退出码为 0。

#### Scenario: 代码与契约冲突时改代码

- **WHEN** 审计发现某 operation 的路径、方法、参数或响应与代码实现不一致，且契约本身无误
- **THEN** 修改代码使其符合契约，契约文件在该次改动中保持不变

#### Scenario: 契约自身有错时同批重生成

- **WHEN** 审计判定冲突源于契约写错（如字段名不存在、枚举值编造）
- **THEN** 修正契约、重生成对应 `*.d.ts`、跑漂移门禁，三者必须在同一批改动内完成；缺任一项即视为未完成

### Requirement: 三层审计口径
审计 SHALL 覆盖三层并各给出可比对证据：路由层（operation 与请求映射一一对应）、字段层（字段名、必填性、类型、枚举值与 schema 逐字一致）、错误码层（抛出的业务码与响应体内的业务码取值均在 `_common` 枚举内，HTTP 状态码与契约声明一致）。某层因所用语言无可静态比对的类型系统而无法执行时，MUST 在结论中登记为已知盲区并写明所缺层；只做一层且未登记盲区 MUST NOT 视为审计完成。

#### Scenario: 三层都有可比对证据

- **WHEN** 复核者检视任一服务的审计记录
- **THEN** 路由、字段、错误码三层各有一份逐项比对结果，每项标注「一致 / 不一致 / 契约未声明」三种状态之一

#### Scenario: 缺层且未登记即未完成

- **WHEN** 某服务的审计记录只覆盖路由层，且未把其余层登记为已知盲区
- **THEN** 该服务的审计结论记为「未完成」，不得用于关闭对应任务

#### Scenario: 盲区须显式登记

- **WHEN** 某服务因所用语言缺可静态比对的类型系统而无法执行字段层
- **THEN** 结论中必须写明「字段层不核」及其原因与后续弥补方式；该服务既不算通过也不算失败，单独归入「已登记盲区」

### Requirement: 端点分类后计数
计数 SHALL 按四类分别进行：公开业务接口、服务端间内部接口（`/internal/*`）、第三方回调（`x-external-interfaces`）、运维接口。跨类直接相加得出的数量差 MUST NOT 被记为冲突。

#### Scenario: 分类避免假阳性

- **WHEN** 某服务的请求映射数大于契约 `paths` 的 operation 数
- **THEN** 先按四类拆分再比对；若差额全部落在内部接口、回调或运维接口，则判定为「一致」，不记冲突

#### Scenario: 分类不清时不许下结论

- **WHEN** 某个映射无法归入四类之一
- **THEN** 该条记为「待归类」并进入差异清单，MUST NOT 默认为一致或冲突

### Requirement: 差异清单与处置留痕
每份审计 SHALL 产出差异清单，逐条写明：所在服务与 operation、冲突类别（路由/字段/错误码）、契约侧内容、代码侧内容、处置方式（改代码 / 改契约 / 契约未声明待补 / 待归类）与责任方。处置完成后 MUST 复核并标注关闭方式。

#### Scenario: 每条差异都有归属

- **WHEN** 复核者查阅差异清单
- **THEN** 每条都含冲突类别、两侧内容与处置方式，无一条只有「有问题」而无归属

#### Scenario: 关闭须有证据

- **WHEN** 一条差异被标为已关闭
- **THEN** 该条附有可执行证据（命令与退出码，或可检索的提交/文件位置），不得仅写「已修复」

### Requirement: 派生文档一致性可机器校验
系统 SHALL 提供 `scripts/check-doc-consistency.mjs`，至少校验四项：① 各服务 `README.md` 声明的契约版本等于该服务 `openapi.yaml` 的 `info.version`；② 声明的接口数等于 operation 数；③ `docs/接口文档汇总.md` 中该服务的接口小节数等于 operation 数；④ `docs/联调口径/` 中被引用的 `E-`/`P-`/`C-` 编号在登记表中存在。任一不符 MUST 以非零退出码报出具体文件与差异。

#### Scenario: 版本漂移被检出

- **WHEN** 某服务 `README.md` 声明的版本与 `openapi.yaml` 的 `info.version` 不同
- **THEN** 脚本以非零退出码退出，并输出「文件 / 声明值 / 实际值」三栏

#### Scenario: 编号引用有据可查

- **WHEN** 某文档引用了登记表中不存在的 `E-`/`P-`/`C-` 编号
- **THEN** 脚本报出该编号与引用位置，退出码非零

### Requirement: 门禁接入并在提交时阻断
一致性校验 SHALL 接入 `.githooks/pre-commit` 与 CI 既有检查步骤，且 MUST NOT 新增重复的流水线阶段。校验失败时 MUST 阻断提交或合并，MUST NOT 以告警形式放行。

#### Scenario: 本地提交被阻断

- **WHEN** 提交内容使派生文档与契约不一致
- **THEN** pre-commit 失败并打印差异，提交不成立

#### Scenario: CI 与本地同口径

- **WHEN** 本地钩子被绕过（`--no-verify`）而推送
- **THEN** CI 的同一校验同样判红，合并被阻断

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
