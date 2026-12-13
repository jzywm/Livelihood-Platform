# Proposal

## Why

9 个可部署服务的文档覆盖极不均衡：`design.md` 只有 acc 与 prod 各一份，`test-plan.md` 同样只有这两份，`deployment.md` 只有 assist 一份，可观测性组件（actuator / micrometer）只有 gateway 引入。README 讲「这个服务管什么」，`er.md` 讲「库表长什么样」，`openapi.yaml` 讲「接口长什么样」，但**没有人讲「代码怎么分层、关键链路怎么走、幂等与鉴权这些横切机制落在哪、坏了怎么修」**——新人接手、评审提问、面试讲设计时，只能临时读 1369 个 Java 类与 262 个 Python 模块。

现在适合补这一层，原因是事实底座已经稳定：9 个服务的契约 operation 数与 `er.md` 已由门禁锁住（`check-doc-consistency.mjs` 当前 `PASS 19 / FAIL 0`），裁剪后的服务形态已定档（trade 9/19、delivery 4/38 这类「真短板」也已如实登记）。此时写技术文档不会被下一轮改造推翻，反而能把「哪些是空壳」固化下来。

## What Changes

- 为 9 个可部署服务各产出一份 `services/<svc>/docs/tech.md`，统一本章节骨架；`_common` 因为是依赖库不是进程，单独产出一份「机制库文档」，不套用进程骨架。
- 统一骨架为 14 章：文档元信息 / 服务定位与边界 / 架构总览 / 代码结构与分层 / 领域模型 / 关键链路 / 接口契约 / 数据与存储 / 横切机制 / 非功能与容量 / 配置与部署 / 可观测与运维 / 测试与验收 / 技术债与演进，外加术语与自检附录。
- 按服务类型裁剪同一骨架：gateway 无库，跳过领域模型与存储两章、加强路由与鉴权；aicore / assist 的「代码结构与分层」章以**各自 `.importlinter` 实际生效的契约**替代 Java 侧的 G-01…G-18（已核实：aicore 4 条、assist 2 条且无 repository 层，条数以各服务配置为准，不预设）；trade / delivery / prod 必须在接口契约章逐条列出「契约有、实现无」的未交付 operation。
- 新增一份规范文档 `docs/standards/14-服务技术文档规范.md`，作为骨架章节名、裁剪规则、禁止事项与自检口径的**唯一来源**；门禁脚本的章节常量 MUST 在该文档中定义并被脚本引用，避免「文档一套标题、脚本一套常量」的第二套定义。
- 确立事实引用纪律：技术文档正文 **MUST NOT** 复述契约版本号、接口数、用例数、表结构、字段类型这些已有唯一出处的数字，只写「结论 + 引用位置」。理由是这些数字已分别由 `openapi.yaml`、`er.md`、`BASELINE.md` 持有且已被门禁守卫，再抄一遍只会制造第二个必然过期的说法。
- 每份文档附「自检命令」小节，列出读者可自行重跑的门禁命令与预期结果，使文档的正确性可被验证而不是被相信。
- 新增门禁 `scripts/check-service-tech-docs.mjs`，校验三件事：已登记为「已交付」的服务存在 `tech.md`、必需章节齐全、文档内引用的 `E-`/`P-`/`C-` 编号与 operation 路径可在既有登记表与契约中解析。门禁**沿用既有「只对已登记行判红、未交付项只统计不阻断」的口径**，避免 9 份文档未写完就把全仓提交卡死。
- 把新门禁挂到既有 `.githooks/pre-commit` 与 CI 既有检查步骤上，**MUST NOT 新增重复的流水线阶段**。
- 回写索引与导航：`docs/README.md` §5 文档导航、`docs/90-文件清单.md` §二 services 表各补一列指向 `tech.md`。

**BREAKING**：无。本变更只新增文档与一个门禁脚本，不修改任何 `openapi.yaml`、`er.md`、`README.md` 的既有断言锚点，也不改代码行为。

## Capabilities

### New Capabilities

- `service-tech-docs`: 每个可部署服务都有一份结构统一、事实可追溯、可被机械校验的技术文档；文档只持有「结构、链路、机制、运维、债」这一层判断，数字与契约一律引用唯一出处。

### Modified Capabilities

无。`contract-conformance` 管的是契约与派生文档（README / 接口文档）之间的一致性断言，本变更不改其任何 REQUIREMENT；新技术文档接入门禁只是新增校验项，不改变既有四类断言的语义与判定。

## Impact

- **新增文件**：`services/{gateway,acc,cred,prod,trade,delivery,profile,aicore,assist}/docs/tech.md` 共 9 份，`services/_common/docs/tech.md` 1 份，`scripts/check-service-tech-docs.mjs` 1 个，`docs/技术文档索引.md`（登记表）1 份，`docs/standards/14-服务技术文档规范.md`（骨架与写作口径唯一来源）1 份。
- **修改文件**：`docs/README.md`（文档导航表）、`docs/90-文件清单.md`（services 索引表）、`.githooks/pre-commit` 与 `.github/workflows/pr-checks.yml`（各加一行调用）。
- **不触碰**：所有 `services/*/docs/openapi.yaml`、`services/*/docs/er.md`、`services/*/docs/README.md` 的既有声明值；`packages/api-client/src/generated/*`、`services/*/db/migration/*`；任何运行时代码。
- **门禁影响**：新脚本与既有 `check-doc-consistency.mjs`、`check-doc-operation-refs.mjs` 共用同一套 `docs/联调口径/` 登记表口径，不新增第二套编号来源。
- **写作量**：按每份 40–60 KB 估算，总量 400–450 KB；按服务分派可并行，互不依赖。
- **可观测性限制**：只有 gateway 引入 actuator 与 micrometer，其余 8 个服务的「可观测与运维」章只能如实写「日志字段 + traceId 透传 + 人工排障路径」，指标部分标注为缺口，不得虚构监控面板。