# Tasks: complete-aicore-m1

> 实施顺序依据 `design.md`「Migration Plan」；每个任务的验收方式写在任务描述中。
> 规范依据：`specs/ai-core-service/spec.md`（本变更新增 7 条行为口径）；接口唯一可手改源：`services/aicore/docs/openapi.yaml`（基线 v1.2.0，见 `0.3`）；库表唯一可手改源：`services/aicore/docs/er.md`。
> **任务编号沿用 `implement-aicore-service` 的原编号**（`6.1` … `14.6`）：既有台账 `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/**`、31 份评审记录与取证文件全部按原编号引用，MUST NOT 重排或合并同源任务（否则审计链失效）。第 0 组与本变更新增项使用新号。
> **前置硬约束**：第 0 组未收口，MUST NOT 开工后续任何组；批次之间按 `design.md` Migration Plan 顺序推进，不得跳批。
> 合规标记约定：涉及 R-05/C8（AI 只标记不决策）与 R-07（画像不杀熟）的任务已在描述中显式标注，实现时须在代码注释中同步标注，不得默认略过（`openspec/config.yaml` operations.apply）。
> **现状基线**取自 2026-09-22 的只读盘点（逐项带文件级证据）；凡标「已交付 / 已实现」的条目，本变更只做复核与登记，MUST NOT 重做。

## 0. 事实来源对齐与合并收口（前置）

- [ ] 0.1 把目标分支工作区中**与本变更直接相关的 8 个已跟踪未提交文件**落成可追溯提交（`services/aicore/docs/{openapi.yaml,er.md,README.md,openapi.apifox.json}` + `openspec/changes/implement-aicore-service/{proposal,design,tasks}.md`，含 v1.2.0 的 `POST /aicore/ocr/tasks/{taskId}/corrections`、`6.1`/`8.1` 裁定结论与 `14.6`），并**同时纳入未跟踪的 `AI_DEV_LOG/2026-09-18.md` ~ `2026-09-21.md`**；**另 8 个与本变更无关的已跟踪改动**（`.githooks/*`、`AGENT_MEMORY.md`、`docs/agent-sdlc-standard/**`）MUST NOT 由本任务提交（属用户工作区改动）；验证：提交后 `git status --porcelain --untracked-files=all` 对这 12 个路径为空，`git show --stat` 逐个可对应，且 `AI_DEV_LOG/README.md` 索引指向当日文件
- [ ] 0.2 合并 `feature/aicore-ocr-k01`：先 `git merge --no-commit --no-ff` 试跑，逐处裁定 3 处内容冲突（`openspec/changes/implement-aicore-service/tasks.md`、`services/aicore/docs/README.md`、`services/aicore/docs/er.md`），在合并结果上重跑门禁后再决定提交或 `git merge --abort`；验证：冲突逐处在合并提交里可查（`git log -1 --cc`）、合并结果上默认段/集成段/`ruff check .`/`mypy --strict src`/`lint-imports` 全绿
- [ ] 0.3 契约基线唯一化并逐项复核 `services/aicore/docs/openapi.yaml`：① `paths` 含 3 个 M1 前端接口；② 版本行与 `tasks.md`/`README.md` 的引用一致；③ `x-external-interfaces` 仍含 `/aicore/habit/summarize`；`X-Internal-Token` 在 `securitySchemes` 一项按 **登记项** 处置（2026-09-22 **R-M4**：与「补写进 `securitySchemes`」这句定档**同一措辞**——`securitySchemes` 在本仓 15 个服务的 `openapi.yaml` 中**全为 0**，merge-base `2a9d6dd` / 目标 `1587e5c` / 分支 `f5c70e1` 三处也全为 0 ⇒ **合并没有丢任何东西**，是该定档**从未落地**；证据与处置见 `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md` 的 **R-M4**，头名核对结论见同目录 `contract-appendix-crosscheck.md`）；④ 两档声明（业务路径 `400`、框架解析层 `422`）都在；⑤ 既有 `$ref` 全部可解析。**MUST NOT 以 git 自动合并成功作为依据**（该文件本轮是静默自动合并）；验证：五项逐项留证 + `tests/api/test_ocr_contract.py` 全绿
- [ ] 0.4 统一服务端间接口的引用口径：`/aicore/habit/summarize` 的契约来源是 `x-external-interfaces` 附录（**不搬进 `paths`**），把 `10.1`/`10.4` 的引用指向附录并核对头名与字段；验证：`10.1` 引用的字段与附录逐项比对的记录（见 `contract-appendix-crosscheck.md` 的逐字段表） + `securitySchemes` 头名核对按 **登记项** 处置 （2026-09-22 **R-M4**：现行契约无 `securitySchemes`，头名基线取 `.env.example` + `x-external-interfaces` 描述口径，是否补 scheme 由 `10.3` 前置裁定；结论行见 `contract-appendix-crosscheck.md` 末尾）
- [ ] 0.5 在 `openspec/changes/implement-aicore-service/tasks.md` 登记第 6~14 组转由本变更承接，并保留原编号不删除；验证：该文件第 6~14 组**每组**带一条转承登记行（9 条组级登记覆盖 50 条任务）且指向本变更，`openspec validate --all --strict` 全绿（8 passed / 0 failed）
- [ ] 0.6 处置 `openspec/changes/add-m1-core-capabilities/tasks.md` 组 7 的重复与三处过期口径（`7.7` 的 `openapi.yaml` v1.1.0 → v1.2.0、`7.2`「失败转人工」→ `FAILED` + `4003`、`7.6` 的 `429` → 业务码 `2004`），就地转为引用与验收，不重复实现；验证：全文检索三处旧口径**零未标注残留**（标注形式符合 R55：逐字保留被删原文须显式标注），即 `失败转人工` 1 处（`:65` 承接块内显式标注的引用）、`429` 2 处（`:65` 标注引用 + `:72` 否定句「不是 `429`」）、`v1.1.0` 1 处（`:65` 标注引用的旧口径），且组 7 每条指向本变更的对应任务号
- [ ] 0.7 更正 `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/final-handover.md` 的「冲突预演无冲突」结论：区分「已提交层面无冲突」与「含未提交改动实测 3 冲突 + 1 静默自动合并」，并登记本变更的承接关系；验证：该文件结论与本轮 `git merge-tree` 实测输出一致，更正处带日期与证据来源

## 6. 准确率闭环与合规护栏

- [ ] 6.1 纠错回流走**真实 M1 写入口**（`POST /aicore/ocr/tasks/{taskId}/corrections`，MUST NOT 再用测试数据直接插表）：一行一字段、只增不改（同 `taskId` + `fieldName` 重复提交返回 `409` + `3007`）、`aiValue`/`confidence` 由服务端按 `fieldName` 从 `ocr_result` 回填（不可伪造）、`humanValue` 由服务端脱敏后落库、`comment` 不落库；现状：`CorrectionRepo.insert/list_by_task` 已真实，`service/accuracy.py` 为一行 docstring；验证：多字段一次提交产生多行、重复提交被拒且原记录不变、AI 原值不可伪造、真值已脱敏四类用例通过，并断言语料中无原始证件图像与未脱敏值
- [ ] 6.2 实现按 label 与置信度分桶的准确率统计（字段级准确率、低置信误判分析）：**先确认统计载体**（`er.md` 提到 `stat.ai_accuracy_stat`，但 `deploy/sql/ddl/` 与 `repository/models.py` 均无此表；按 `design.md` D5 同原则处置——优先复用既有载体，不足只加列，MUST NOT 新增表）；统计走只读路径，不影响受理；验证：分桶用例通过，桶边界与 `er.md` §7.11 口径逐项对齐（**§7.11 需先逐行核读**）
- [ ] 6.3 实现固定评估集与变更前回归：补上 `is_eval_sample` 的置真路径（现状 `service/task/submit.py` 恒写 `False`）、回归脚本可在评估集上产出变更前后对比、缺对照即判失败；验证：脚本运行产出前后对比、缺对照用例被判失败、`ai_task.is_eval_sample` 存在真实写入路径的断言通过
- [ ] 6.4 实现未标记样本抽样复核：按 1%~5% 从**未被 AI 标记**的样本中随机抽样生成复核任务；验证：抽样比例与来源用例通过（断言抽样样本均来自未标记集合）、抽样任务可进入人工复核队列
- [ ] 6.5 实现「人工复核量 / 总调用量」主指标与准确率副指标的计算与暴露（与 `11.3` 的 `/metrics` 同批接线）；验证：给定固定输入得到确定值的计算用例通过、指标可在 `/metrics` 读到
- [ ] 6.6 验收 R-05「不回流第三方」：结构性断言「Provider 接口签名与各实现均不接受复核结论或纠错语料」+ 断言代码中不存在向外部模型供应商上传纠错语料的调用路径；验证：结构断言用例通过（**故意在 Provider 签名加语料参数即失败**）+ 人工核对 Provider 接口签名的记录

## 7. 跨服务出向端口与事件适配（整组从零）

- [ ] 7.1 定义出向端口 Protocol（`port/cred.py` 的 `CredPort.write_authority`、`port/dash.py` 的 `DashPort.report_alert`，载荷与幂等键 `authority_event_id` 按既有 `design.md` 端口表）；现状：`port/{cred,dash,events}.py` 各一行 docstring、零符号；验证：Protocol 契约用例通过 + `service/` 仅依赖 Protocol 的分层断言通过
- [ ] 7.2 实现端口 fake 实现与组合根注入（测试用 fake、生产用 HTTP 实现；现状 `main.py` 未注入任何 port）；验证：同一套 service 用例在 fake 与真实实现下均通过、`service/` 不感知传输方式、组合根注入切换用例通过
- [ ] 7.3 实现发送可靠性：指数退避重试（**上限 5 次**，对齐 `docs/design/高并发架构演进设计.md` 的 1s→2s→4s）、重试耗尽写死信记录并告警（**不静默丢弃**）；死信载体按 `design.md` D5（复用既有载体、优先 `review_verdict`，不足**只加列**，MUST NOT 新增表；需加列时先加载 `db-design` 技能改 `er.md` 再改代码）；验证：退避序列用例、重试耗尽产生死信与告警用例通过，且死信可枚举
- [ ] 7.4 实现每日对账：按 `authority_written=true` 与消费方回执比对，差异可发现、可补发、可告警（对账周期=每日，对齐 `docs/design/高并发架构演进设计.md` TBD-11）；验证：构造差异数据后对账能检出并告警的用例、补发路径幂等用例通过（重复补发不产生二次写入）

## 8. C8 工程化强制（AI 只标记不决策）

- [ ] 8.1 实现权威回写前置条件（**M1 落地形态按 2026-09-20 裁定 (b)**）：交付「无条件即拒的回写守门」（无人工复核结论行时 MUST NOT 置位 `authority_written`，默认 `false`）+ 结构性断言「AI 产出路径无权威回写调用」；`review_verdict` 的生产链路如实登记留 M2；现状：三列与 `VerdictRepo.insert_verdict` 已在，`authority_written` 全仓无置位代码；验证：无人工结论时回写被拒用例通过 + 结构断言通过；**MUST NOT** 把「用例通过」读成「生产链路已被触发」【C8】
- [ ] 8.2 实现回写事件与幂等（写 `authority_written=true` / `authority_event_id` / `authority_written_at`，事件标识供消费方幂等处理）；验证：重复消费同一事件不产生二次写入用例通过；范围注记：「人工复核确认后触发回写」的端到端留 M2
- [ ] 8.3 断言回写只由「人工复核结论落地」触发（MUST NOT 由 AI 产出直接触发；`authority_written` 状态转移是唯一入口）；验证：结构性断言通过，且故意从 AI 产出路径调用回写即失败【C8】
- [ ] 8.4 断言系统不自动执行执法 / 处罚 / 公示动作（AI 输出仅产生标记与建议，无任何自动处置出口）；验证：结构性断言 + 接口清单核对（AICORE 无处置类写接口）通过【C8】

## 9. 成本三层护栏

- [ ] 9.1 实现单账号日配额（Redis 计数、超限返回业务码 `2004` 且与 HTTP 状态码 `429` 并存不混用、接近配额有可用量提示、跨日自动重置）；现状：`core/ratelimit.py` 一行 docstring，错误码链已在（`RATE_LIMITED_CODE=2004`）；验证：第 N 次通过、第 N+1 次 `2004`、跨日自动重置三类用例通过
- [ ] 9.2 实现全局日预算（80% 告警不降级、100% 降级为人工复核路径并告警）；验证：两个阈值的行为用例通过、降级后不再调用外部模型
- [ ] 9.3 实现按调用方成本归因（记录调用方与用量，可按周期出账）；验证：多调用方混合流量下归因结果可核对的用例通过
- [ ] 9.4 实现「网关限流 vs 域内成本护栏」职责分离：终端账号受网关档位限制（`Tier.AI` 10 次/分/账号），习惯计算等**服务端间接口不计入账号级档位**、按调用方服务身份单独归因；现状：网关侧档位分类已在（`Tier.java` / `TierTest.java`），AICORE 侧从零；验证：终端账号请求与服务端间请求分别计档的用例通过

## 10. 习惯与购买影响因素无状态计算（整组从零）

- [ ] 10.1 实现 `POST /aicore/habit/summarize` 契约（按 `services/aicore/docs/openapi.yaml` 的 **`x-external-interfaces` 附录**：入参 `accountId` / `periodStart` / `periodEnd` / `behaviorDailyAgg[]` 与可选 `sampleSource` / `windowDays` / `minSampleCount`；出参含 `habits[]` / `factors[]` / `isEmpty` / `sampleSource` / `windowDays` / `modelMeta` / `computedAt`）；验证：契约字段逐项比对记录 + OpenAPI 结构校验用例通过
- [ ] 10.2 实现该接口的同步语义（**不落 `ai_task`、无副作用、无进度语义**，与终端异步接口边界不混用，按既有 `design.md`「接口分类与任务契约」）；前置：`12.6` 的判据改写 MUST 与本条同批；验证：调用后 `ai_task` 数据量不增长的断言用例通过、响应结构无任务字段用例通过
- [ ] 10.3 实现内部 Token 鉴权（服务端间独立凭据，请求头 **`X-Internal-Token`**，**不接受终端用户令牌**，拒绝时业务码 `2001`；头名须与 `openapi.yaml` 的 securityScheme 一致）【**前置裁定（2026-09-22，R-M4）**：现行契约**没有** `securitySchemes` 段（全仓 15 个服务的 `openapi.yaml` 都没有；`services/_common/openapi.yaml:14` 只有终端 `bearerAuth`），故本条开工前 MUST 先裁定「在 aicore 契约补一个内部凭据 scheme」还是「以 `.env.example` + `x-external-interfaces` 的描述为准」，并**先改契约再改代码**（先提高契约版本行与组件，再实现鉴权读取）】；现状：`core/security.py` 一行 docstring、`config.internal_token` 无消费方；验证：内部凭据通过、终端 JWT 被拒（`2001`）两类用例通过，并断言该路径未出现在面向终端的接口清单中
- [ ] 10.4 实现计算纯函数（`service/habit/{engine,decay,evidence}.py`：滚动窗口 90 天可覆盖、时序衰减新证据权重高于旧证据；**无任何 IO 与写库路径**）；验证：纯函数用例通过（同输入同输出、无 IO），并对函数做「不调用 repository」的结构性断言
- [ ] 10.5 实现六类习惯与十类因素码的权重计算与可解释证据（`CATEGORY_PREF` / `PRICE_BAND` / `TIME_WINDOW` / `FREQUENCY` / `SUPPLIER_TRUST` / `CHANNEL`；`PRICE` / `CREDIT` / `TRACE` / `REVIEW` / `DELIVERY` / `BRAND` / `PROMO` / `SPEC` / `FRESHNESS` / `CERT`；证据为可读说明且不含对话原文）；验证：枚举与契约一致比对通过、每类习惯与因素至少一条计算用例通过、证据文本不含对话原文
- [ ] 10.6 实现样本不足如实返回（低于 `minSampleCount`（默认 20）或入参为空 → `isEmpty=true` 与空数组，**不报错、不硬凑、不输出低置信度伪结论**）；验证：空数组、样本量 19、样本量 20 三类边界用例通过
- [ ] 10.7 实现幂等（同 `accountId` + `periodEnd`，口径见 `design.md` D6）与服务端间限流；验证：重复请求返回一致结论用例通过（断言无副作用累积）、服务端间限流用例通过
- [ ] 10.8 实现异常区分（越权账号 `2002`、依赖超时 `5002`）与 `sampleSource` 如实回传（M1 无交易数据 → `BEHAVIOR`）；验证：`2002` / `5002` 分别断言用例与 `sampleSource` 回传用例通过
- [ ] 10.9 验收「只算不存」：断言本服务**未建立任何用户长期记忆表**、不持久化画像 / 行为聚合入参 / 对话原文；现状：`tests/unit/test_habit_lineage.py` 的静态扫描不是本条口径，须按本条重写；验证：库表清单核对用例通过（9 表中无习惯表）+ 全量调用后库内数据量不增长的断言通过
- [ ] 10.10 验收「算法迭代不触发数据迁移」：将算法的 `modelVersion` 从统计版切换为新版本后，下游用户数据无需迁移、接口契约不变；验证：切换算法版本的回归用例通过（同一入参两版本各自可算、契约字段不变）【SSOT v2.0 §4.16-C16】
- [ ] 10.11 验收 R-07「权重不进定价」【R-07/C7】：断言同一商品在两个权重差异极大的画像下最终价格字段完全一致，且排序链路不引用价格字段；验证：同品同价用例通过 + 排序链路「不引用价格字段」结构性断言通过
- [ ] 10.12 断言输出不含人格推断标签（仅权重 / 样本量 / 可解释证据）；验证：输出结构断言用例通过（`habits[]` / `factors[]` 字段白名单校验，出现白名单外字段即失败）
- [ ] 10.13 与 PROFILE 侧联调习惯计算链路（PROFILE 以 `behavior_daily_agg` 日聚合调用 → 本服务返回结论 → PROFILE 落 `profile_habit` / `profile_habit_factor`；重算覆盖幂等；**计算失败 / 超时保留上一版结论、不阻塞画像读写**；对端任务 `add-m1-core-capabilities` `6.9`）；验证：端到端联调用例通过，含失败保留上一版的分支

## 11. 可观测性与健康检查

- [ ] 11.1 实现 `/health`（进程存活）与 `/health/ready`（依赖就绪：MySQL / Redis / Provider 可达性）分离；现状：`/health` 已真实、`/health/ready` 不存在；验证：依赖正常时就绪返回 200、断开依赖后就绪返回非 200 且存活仍为 200 的用例通过
- [ ] 11.2 实现日志脱敏保障（**确保日志不含原始图像与未脱敏证件字段**）；现状：现仅有按键名后缀脱敏密钥的机制，不管证件字段；验证：敏感信息泄露扫描用例通过（构造含证件号的输入，断言日志中不出现明文）
- [ ] 11.3 暴露 Prometheus 指标（OCR 通过率、任务成功率、任务耗时分布、人工复核量 / 总调用量、配额与预算水位、**任务队列深度**）；前置：`12.7` 的判据改写 MUST 与本条同批（现有判据在 `/metrics` 缺席时会自跳过）；验证：`/metrics` 端点可抓取、各指标在触发一次真实任务后数值按预期变化、队列深度指标随积压上升
- [ ] 11.4 实现 traceId 联调验证（从 GATEWAY 注入的请求头接收并透传至下游调用与全部日志）；现状：接收 / 生成 / 透传已真实实现，缺与网关的串联取证；验证：一次请求的网关日志与本服务日志可按同一 traceId 串联（联调用例）

## 12. 测试架构与离线策略

- [ ] 12.1 复核并登记测试夹具现状（**已交付**：`tests/conftest.py` 888 行 / 13 个夹具；本组只补「时间相关用例（跨月 / 租约 / 对账）稳定」的复核结论与离线口径引用）；验证：夹具清单与既有 `design.md` 测试架构逐项对齐 + 时间相关用例稳定通过的记录
- [ ] 12.2 复核并登记分层测试结构（**已交付**：unit 564 / api 122 / repository 182 / integration 44 + structural 22，与既有 `design.md` 测试分层表逐层对应）；验证：四层各有实际用例且可分别执行的命令与结果留证
- [ ] 12.3 复核并登记集成测试标记（**已交付**：`pyproject.toml` 默认排除 integration，11 个文件使用 `@pytest.mark.integration`）；验证：`pytest`（默认）不跑集成用例、`pytest -m integration` 可单独执行
- [ ] 12.4 复核离线可跑取证（**机制已交付**：会话级零 socket 守卫 + 源码级互补守卫；已有取证文件）；验证：在无密钥、无外部中间件环境下执行前四层测试全绿的取证记录（按本轮最终树重取）
- [ ] 12.5 补齐结构性断言专项集缺失的两项（**现状 3/5**：分层依赖规则、习惯计算不调 repository、输出字段白名单已有；缺 Provider 不接收纠错语料、AI 产出路径无权威回写调用——与 `6.6` / `8.1` 同批）；验证：五项断言用例齐备且均可独立执行，故意破坏任一项即失败
- [ ] 12.6 改写 `tests/unit/test_habit_lineage.py` 的**自失效判据**（现断言「习惯模块尚未实现」，`10.2` 落地即自动变红），改为落地后仍成立的「习惯包不写 `ai_task`」正向判据；**MUST 与 `10.2` 同批、先改判据再落地**；验证：改写后的判据在「未实现」与「已实现」两种状态下都有判别力，并有一条变异自证
- [ ] 12.7 改写 `tests/unit/test_envelope.py` 的**自跳过判据**（现有用例在 `/metrics` 缺席时 `pytest.skip`，使「没有 `/metrics`」永远不被发现）；**MUST 与 `11.3` 同批**；验证：`/metrics` 缺失时判据判红而非跳过，存在时按各指标变化断言

## 13. 网关接入与端到端

- [ ] 13.1 放开 GATEWAY `id: aicore` 路由（`/api/v1/aicore/**` → AICORE，`RewritePath` 去前缀，超时 5000ms；现状该段在 `services/gateway/src/main/resources/application.yml` 被整段注释）并补路由用例；验证：`services/gateway` 路由测试通过、经网关访问 `POST /api/v1/aicore/ocr` 可正确去前缀落到 `/aicore/ocr`
- [ ] 13.2 核对 AI 限流档位与内部调用计档（终端 `Tier.AI` 10 次/分/账号；习惯计算等内部调用不计入该档位，按调用方身份单独归因）；现状：网关侧档位已在、AICORE 侧从零（与 `9.4` 互补）；验证：终端调用触发业务码 `2004`（网关档位）的用例与内部调用不受该档位限制的用例同时通过
- [ ] 13.3 端到端联调（网关 → AICORE → Provider(Mock) → MySQL，覆盖 OCR 提交与轮询、习惯计算、越权 `2002`、通道失败 `4003` 四条链路）；前置：`14.6` 的交付物与第 10 组落地；验证：四链路端到端用例通过并留存 traceId 串链证据
- [ ] 13.4 实测 AI 类响应耗时（NFR：AI 类同步 P95 ≤3s，按异步任务设计）；验证：压测或批量调用记录 P95 数据，异步受理接口 P95 ≤3s，超标则记录瓶颈与整改项

## 14. 工程门禁与验收

- [ ] 14.1 单测覆盖率达标复核与归档（门禁 ≥80%，排除项仅组合根 `main.py` 与 `provider/` 真实通道骨架；**现状已达标 96.74%**）；验证：`pytest --cov` 报告覆盖率 ≥80%、排除项与既有 `design.md` 口径一致，报告归档
- [ ] 14.2 红线合规自检清单逐项取证（R-03 图像脱敏前置、R-05 不回流第三方 + AI 只标记不决策、R-07 权重不进定价、C8 无人工结论不回写；**现状 1/4，仅 R-03 有对应用例**）；验证：四项各附用例名与执行输出，形成自检记录
- [ ] 14.3 提交前走 commit-check 门禁（本次改动含代码与配置，须完整过 D 组安全与 E 组测试检查）；验证：commit-check 各清单项全部通过、无阻断项，并把该次运行结果留证（仓库内现无该产物）
- [ ] 14.4 文档口径同步（**落点须校正**）：AICORE `README.md` 的成本护栏「登记待落地」**实际只在 §4.2**（原任务把 §3.2 也列入属落点笔误），改为「已落地」；§3.2.1 的两条注记（`correction_repo.py` 无生产调用方、`is_eval_sample` 恒 `False`）在 `6.1`/`6.3` 落地后一并更新；PDD §6.4.13 路径 `/vision/review` → `/vision/reviews`、`/kitchen/anomaly` → `/kitchen/anomalies`；SSOT §2.12 按 2026-09-22 裁定**新增**一行落地状态标注（现文无「接口已可用 / 待落地」字样，故是新增而非修改）；验证：三处文档改后全文检索无残留旧口径、`openspec validate --all --strict` 全绿
- [ ] 14.5 记录 `AI_DEV_LOG/` 当日文件（按「需求/问题 → 方案/动作 → 产出物 → 验证」四要素，附复刻要点）；注：`2026-09-18` ~ `2026-09-21` 的日志由 `0.1` 先行入库，本条只做当日增量；验证：日志文件含本次产出物清单与验证证据（覆盖率报告、端到端用例输出、红线自检记录、离线可跑取证）
- [ ] 14.6 交付容器化载体 `services/aicore/deploy/Dockerfile`（多阶段构建、非 root 用户、`HEALTHCHECK` 指向 `GET /health`；**MUST 在 `13.3` 之前或同批交付**，它是端到端联调与部署的前置）；验证：镜像可构建成功、容器以非 root 身份运行、`HEALTHCHECK` 生效（`docker inspect` 可见健康状态）、容器内 `GET /health` 返回 200

## 15. 遗留清单处置与范围登记

- [ ] 15.1 在 `tests/api/test_ocr_contract.py` 的新自证用例上加**显式形状前提断言**（它现依赖真契约 `'400'` 带 `$ref`，形状若变会 `KeyError` 而非判据红，属脆弱性）；验证：把真契约的 `'400'` 改成内联对象后，判据给出明确失败信息而不是 `KeyError`
- [ ] 15.2 复核 helper 命名 `_effective_declaration_identity` 是否需要重命名；验证：重命名（或判定不改）在台账中留一句结论与理由
- [ ] 15.3 补齐三种 `$ref` 形态的覆盖（① 一边 `$ref` 一边内联目标内容；② `$ref` 包 `allOf`；③ 同目标不同写法只比字符串；另 `$ref` 带兄弟键在 3.0.3 判红正确、升 3.1 会假红）；需**真解引用** `services/_common/openapi.yaml`；验证：三种形态各有判据，且每条判据有变异自证（破坏后判红）
- [ ] 15.4 在 `service/task/query.py` 出口加自检并补一条判据（现多写一个 `OcrField` 键时判据看不到——pydantic 静默丢弃）；验证：故意多写一个键即判红（**涉 `src/`**）
- [ ] 15.5 跨层重复实现收敛（同一规则多处实现：naive→UTC 归一 ×3、`level is None or LOW` ×3、`Validity` 四值两份声明）；验证：收敛后全量用例仍绿，且收敛前后的调用点对比留证
- [ ] 15.6 把 `MatchResult.validity` 四值的两处声明收敛为一处 import（与 `15.5` 同批）；验证：全仓检索该四值只剩一处声明
- [ ] 15.7 补 `TaskAccepted.taskId` 的 `maxLength: 32` 比对判据（现从未被比对，但该长度是分片月自描述口径的一部分）；验证：把契约改成 31 即判红
- [ ] 15.8 历史报告（`n3-contract-codes-report.md` 等）的算术与措辞偏差按既有纪律**只登记映射表**，不逐条改写历史记录；验证：映射表落在 `final-handover.md` 或本变更台账，历史报告保持原样
- [ ] 15.9 符号化 `tests/` 中指向 `er.md` / PDD / `design.md` 的行号引用（当前未失效，但同属会腐坏的一类）；验证：与 `tests/` 的下一次改动同批完成，改后全量用例绿
- [ ] 15.10 引入 OpenAPI 3.0.3 语义级校验器后补跑（现只做过 `$ref` 结构解析，全仓无语义级校验脚本）；验证：校验器可运行且结果留证；**未引入时如实登记为未做**，MUST NOT 以结构解析替代
- [ ] 15.11 用外部工具重生成 `services/aicore/docs/openapi.apifox.json` 以消除 drift（1 → 3，成功码 + `422` + `400`）；**MUST NOT 手改**该产物；验证：用本机 `.dsh/regen-apifox.cjs`（仓内未提交；`.dsh/` 被 gitignore）`--write` 重生成后，再以**同脚本 dry-run** 报 `MATCH`（现 baseline 为 `DIFF`，差分处 `"200"` vs `"202"`），并逐项核对与 `openapi.yaml` 的差异留证
- [ ] 15.12 逐轮核对各轮一次性变异探针是否已固化为常驻用例（现仅 N-3 做过固化，`env.py` 三半已是常驻，其余未逐轮复核），未固化的补齐；验证：逐轮核对表 + 补齐后的用例在破坏实现时确实判红
- [ ] 15.13 关闭 `deploy/Dockerfile` 缺口登记（由 `14.6` 承接，且它是第 13 组的前置而非第 14 组的收尾项）；验证：`14.6` 交付后在本项登记关闭，并在原缺口登记行标注已承接
- [ ] 15.14 登记 `/aicore/vision/reviews` 仍声明 `'200'`（**M2 的**路径）：M2 落地时把响应码判据改为「每个已实现 path 一条」；验证：本变更内只登记不动 M2 契约，登记行含明确触发条件
- [ ] 15.15 关闭 `ocr_correction` 在 M1 无生产写入口的登记（由 `0.3` 的契约落地与 `6.1` 的真实写入口承接）；验证：`6.1` 用真接口写入的用例通过后关闭该登记
- [ ] 15.16 登记「M1 图像脱敏为进程内替身（`InMemoryImageSource` / `InProcessImageSink` + `DeclaredRegionDetector`），真实检测器与对象存储未接入」为 **M1 范围外**（2026-09-22 裁定），落点：`services/aicore/docs/README.md` §4 与本清单；验证：README 有该范围外登记行，且 `5.1` 的三条红线用例（脱敏失败即拒绝外发、超时拒绝、Provider 未被调用）仍全绿
