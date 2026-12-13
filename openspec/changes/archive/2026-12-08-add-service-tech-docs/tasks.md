# Tasks

## 1. 规范、登记表与门禁（先立空态，证明不误伤）

- [x] 1.1 编写 `docs/standards/14-服务技术文档规范.md`：定义 14 章与附录的章节名清单、按服务类型（有库 Java / 无库网关 / Python / 依赖库）的裁剪规则、禁止事项（不得抄字段类型、表结构、契约版本号、用例数）、自检口径与门禁判红口径，并写明「改章节名必须同批更新门禁常量」。验证：文件存在，且门禁实现里引用的章节名能在该文件中逐一检索到（`Select-String` 命中 15 项，即 14 章 + 附录）。
- [x] 1.2 新建 `docs/技术文档索引.md`：表列为服务码 / 类型 / 文档路径 / 状态 / 最近核对 commit，共 10 行（9 个可部署服务 + `_common`），状态全部为「未交付」。验证：表格数据行数 = 10，且不含指向 `tech.md` 的链接（避免死链）。
- [x] 1.3 编写 `scripts/check-service-tech-docs.mjs`（零第三方依赖，只读，支持 `--root` / `--json` / `--report`）：解析索引表；对「已交付」的进程型服务校验文档存在、章节齐备、每章非空或含 `裁剪说明` 标记、附录自检命令引用的脚本路径存在、`METHOD /服务/路径` 引用可在对应 `openapi.yaml` 的 `paths` 解析；对类型为 `lib` 的 `_common` 改为校验五节机制（信封 / 幂等 / ID / 分片 / 缓存）；未交付项只统计。退出码 0 / 1 / 2，索引文档缺失按环境错误 exit 2。验证：`node scripts/check-service-tech-docs.mjs` 退出码 0，输出「未交付 10」。
- [x] 1.4 门禁自测：在 `.tmp/tech-docs-selftest/` 下构造三份样本——缺章、空章、悬空路径，各自配一份最小 `openapi.yaml` 与索引表；用 `--root` 指向样本目录分别运行。验证：三份各自 exit 1 且报出对应差异（缺章名 / 空章名 / 无法解析的路径），删除样本后正式目录仍 exit 0。
- [x] 1.5 接入既有入口：在 `.githooks/pre-commit` 的 doc 门禁行之后加一行 `run node scripts/check-service-tech-docs.mjs`；在 `.github/workflows/pr-checks.yml` 的既有检查步骤内加同一行。验证：两处 `grep` 均命中一行调用，且 CI 文件的 `jobs:` 数量与步骤分组结构未变（未新增 job 或 stage）。

## 2. 基准范例：acc（建立写作口径）

- [x] 2.1 编写 `services/acc/docs/tech.md`：14 章 + 附录。重点覆盖 Java 六包骨架与 G-01…G-18 的分层落点、双 token 与会话族吊销链路、钱包记账幂等、Flyway `V1`–`V4` 迁移与「无库可启动」的回退设计、Redis 未配置时回退进程内实现。第 4/5/12 章引用既有 `design.md`、`test-plan.md`、`pojo.md`，不复制其内容。验证：`node scripts/check-service-tech-docs.mjs` 对 acc 通过；`Select-String` 抽查无字段类型表格、无契约版本号硬编码。
- [x] 2.2 在 `docs/技术文档索引.md` 将 acc 置为「已交付」并填入实际路径。验证：重跑门禁 exit 0 且输出中出现 acc 的通过行。
- [x] 2.3 以 acc 为范例回写 `docs/standards/14-服务技术文档规范.md` 的「范例」小节（指向 `services/acc/docs/tech.md`），并把范例中体现的口径（引用不复制、裁剪说明写法、未交付清单格式）补进规范。验证：规范中的范例链接路径存在（`Test-Path` 命中）。

## 3. 极端裁剪分支：gateway

- [x] 3.1 编写 `services/gateway/docs/tech.md`：领域模型与数据存储两章以 `> 裁剪说明：` 标注（服务不持有关系库）并给出替代读法；加强路由与转发（8 条路由与 `ready` 状态）、JWT 鉴权链为唯一鉴权点、三级限流、超时与熔断、traceId 注入透传、以及它是唯一引入 actuator 与 micrometer 的服务。验证：门禁对 gateway 通过，且两处裁剪章节含 `裁剪说明` 标记。
- [x] 3.2 索引将 gateway 置「已交付」。验证：门禁 exit 0，输出含 gateway 通过行。

## 4. 异构语言分支：aicore 与 assist

- [x] 4.1 编写 `services/aicore/docs/tech.md`：代码结构与分层章以 `.importlinter` 的四条契约替代 G-01…G-18（api 不直连 repository/provider、service 只与 provider.base 交互、反向依赖禁止、core 独立）；覆盖 OCR、视觉审核、风险、任务 Lease；接口契约章列出与契约 operation 数的差额。验证：门禁对 aicore 通过；分层章引用的 `.importlinter` 路径存在。
- [x] 4.2 编写 `services/assist/docs/tech.md`：覆盖 SSE 对话、导航白名单、推荐链路、对话脱敏不出域与日志 ≤30 天（R-06）、引用既有 `deployment.md`（RabbitMQ / Nacos / WORM / Redis）。验证：门禁对 assist 通过；脱敏与日志期限在「横切机制」章成节出现。
- [x] 4.3 索引将 aicore 与 assist 置「已交付」。验证：门禁 exit 0，输出含两者通过行。

## 5. 短板服务：trade 与 delivery（未交付清单必须逐条）

- [x] 5.1 编写 `services/trade/docs/tech.md`：接口契约章按「已交付 / 未交付」分组，未交付逐条列出（refund×1、dispute×2、return×3、home-service×3、age-check×1）；数据章覆盖 6 张物理表（4 张业务按月分表 + 2 张基础设施表不分片）、收货信息、写操作幂等键与调度落点。验证：门禁通过；未交付条目数为 10，与契约 operation 数与交付数的差额一致（用 `node scripts/check-service-tech-docs.mjs --json` 或契约 operation 统计复核）。
- [x] 5.2 编写 `services/delivery/docs/tech.md`：未交付逐条覆盖 34 条，并显式写明 SSE、抽稀、分表、`rider_profile`、`delivery_alert` 本期未实现。验证：门禁通过；未交付条目数为 34；未实现能力五项在技术债章各有一行。
- [x] 5.3 索引将 trade 与 delivery 置「已交付」。验证：门禁 exit 0，输出含两者通过行。

## 6. 其余服务：prod、cred、profile

- [x] 6.1 编写 `services/prod/docs/tech.md`：覆盖 18 条契约与未交付的 `GET .../skus`、`GET .../reviews` 两项；引用既有 `design.md`（分层与四处横切、`favorite` 月表、发号）与 `test-plan.md`；数据章引用 `er.md` 的 7 表不复制表结构。验证：门禁通过；未交付条目数为 2。
- [x] 6.2 编写 `services/cred/docs/tech.md`：覆盖信用分唯一权威的写入口径、一店一档、红黑榜、价目表；横切机制章写明与 acc、aicore 的调用方向与失败降级。验证：门禁通过。
- [x] 6.3 编写 `services/profile/docs/tech.md`：覆盖 7 张表（3 主数据 + 4 习惯/行为）、11 条 operation、内部读与事件写；横切机制章写明 R-07 画像合规不杀熟的落地约束。验证：门禁通过。
- [x] 6.4 索引将 prod、cred、profile 置「已交付」。验证：门禁 exit 0，输出含三者通过行。

## 7. 依赖库：`_common` 机制库文档

- [x] 7.1 编写 `services/_common/docs/tech.md`：按机制库形态组织（信封 / 幂等 / ID 生成 / 分片路由 / Redis 机制五节），不套 14 章骨架；每节写明被哪些服务引用与不一致时的排查方式；索引表中该行类型记为 `lib`。验证：门禁按 `lib` 规则对 `_common` 通过；五节标题可在文件中逐节检索到。
- [x] 7.2 索引将 `_common` 置「已交付」。验证：门禁 exit 0，输出含 `_common` 通过行。

## 8. 索引回写与总检

- [x] 8.1 回写仓库入口：`docs/README.md` §5 文档导航增加 9 个服务与 `_common` 的技术文档入口；`docs/90-文件清单.md` §二 services 表增加指向各服务 `tech.md` 的一列。验证：两条入口对每个已交付服务都能定位到实际存在的文件（`Test-Path` 逐个命中），且无指向不存在文件的链接。
- [ ] 8.2 全量门禁总检：依次运行 `node scripts/check-service-tech-docs.mjs`、`node scripts/check-doc-consistency.mjs`、`node scripts/check-doc-operation-refs.mjs`、`node scripts/check-doc-contract-status.mjs`、`node scripts/check-java-layering.mjs`、`mvn -q verify`、`openspec validate --all --strict`。验证：全部退出码为 0，且 `check-doc-consistency.mjs` 的 PASS / FAIL / SKIP 汇总与变更前一致（新增文档只增加被扫描文件数，不新增差异）。
- [x] 8.3 禁止内容抽查：对 10 份文档分别检索契约版本号、字段类型声明、用例总数等禁止硬编码内容，以及 `METHOD /服务/路径` 引用是否全部可解析。验证：抽查无命中；若命中，命中处必须是「结论 + 引用位置」形式而非硬编码事实。

## Workflow follow-up

- 全部任务勾选并取得门禁全绿证据后，按项目归档要求执行归档。
- 归档时把 delta 合入主 spec，并把新主 spec 的英文一级标题手工改为中文标题，改写 `## Purpose` 占位符。
- 归档后在 `AI_DEV_LOG/` 当日文件记录本次收口结论（产出物 + 验证证据）。