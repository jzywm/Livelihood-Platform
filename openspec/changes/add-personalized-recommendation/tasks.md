# Tasks

## 1. 后端计分维度（品类偏好）

- [x] 1.1 在 `services/assist/src/assist/service/ranking.py` 统一使用实际品类码 `CATEGORY_PREF`（现写 `CATEGORY_PREFERENCE` 为未知码，按 W30 核实修正）并补实际映射与系数计算（命中偏好品类系数 >1，未命中为 `1`），`OCCUPATION` / `AGE_FIT` 维持 `None`；补 `PRICE_SENSITIVITY` 缺失映射，新增「品类匹配」计分项。 验证：单测覆盖命中 / 未命中 / 权重为空三态，`pytest services/assist -k ranking` 退出码 0。
- [x] 1.2 排序可复算与多样性上限：同输入同输出，单屏同品类连续占位 ≤3 张。 验证：新增单测给定候选取与权重断言完整顺序，并用同品类 5 条候选断言占位上限。

## 2. 响应契约与降级标记

- [x] 2.1 `POST /assist/recommend` 响应新增 `mode`（`PERSONALIZED` / `GENERAL`）、`degraded`、`insufficient`、`demo`、`personalized` 字段，旧字段不改名不删。 验证：契约测试断言旧字段形态不变、新字段类型正确；`services/assist/docs/openapi.yaml` 同步更新并通过校验。
- [x] 2.2 实现五级降级：画像缺失 / 关闭个性化 / 模型失败 / 候选不足 / 整页回退，各态带对应标记。 验证：每态一条集成测试断言 `mode` 与 `degraded`，`pytest services/assist -k degrade` 退出码 0。

## 3. 候选目录（M1 只用演示替身，真实适配器留 M2）

- [ ] 3.1 **（M2 项，M1 不执行、不计入 M1 完成判定）** 新增 `CatalogPort` 真实实现（http 适配器）并与 `mock_catalog` 并存，由同一开关 `assist.switches.catalog_provider=live` 选择。 验证（M2 执行）：以桩服务起集成测试，断言 `live` 走真实适配、`mock` 走替身。前置：PROD 需新增内部候选读接口并补齐溯源/好评口径，否则 `eligible()` 会把真实候选全部过滤（W30 D1、PRD §7）。
- [x] 3.2 候选来源由既有开关 `assist.switches.catalog_provider=mock|live` 单一出口决定（`provider/mock_catalog.py:166`、`api/deps.py:195`）；M1 只装配 `mock` 替身，响应 `demo=true` 供前端标「演示数据」，切换不改代码。 验证：请求 `POST /assist/recommend` 断言 `demo=true` 且候选来自 `DEMO_ITEMS`；前端按 `demo` 字段渲染「演示数据」标（AC-14）；改动说明写入 `services/assist/README.md`。
- [x] 3.3 演示候选池补齐到 **≥10 条达标商品**（保留既有不达标场景样本），使故障注入与降级路径能真实返回 ≥10 条，支撑 AC-09；新增条目仍带 `demo=true`。 验证：单测断言 `DEMO_ITEMS` 中通过 `eligible()` 的条目 ≥10；故障注入后响应 `candidates` ≥10 且带对应 `degraded` 标记。
  - 证据（2026-12-17）：`mock_catalog.py` 的 `DEMO_ITEMS` 扩至 14 条（食材 13 条 + 酒类 1 条），其中通过 `eligible()` 的达标食材 10 条（原 3 条 + tasks 3.3 新增 7 条）；保留 4 类不达标样本（信用 70、溯源不完整、下架、酒类信用 60）。`tests/unit/test_catalog.py` 断言 `len(DEMO_ITEMS)==14`、`len(eligible(DEMO_ITEMS))>=10` 且等于手工过滤集合；`tests/api/test_recommend_chat_batch2.py` 的 AC-09 超时/额度耗尽/关闭三用例改为使用默认演示池（不再注入 12 条替身），断言 `candidates>=10`、`mode=GENERAL`、`degraded=llm`、`demo=true`、`insufficient=false`、notice 含「通用推荐」。命令：`services/assist/.venv/Scripts/python -m pytest services/assist -o addopts=""` → `664 passed, 23 skipped, 1 warning`，EXIT=0；覆盖率 `--cov=assist` → TOTAL 89%（`mock_catalog.py` 98%、`ranking.py` 98%、`recommend.py` 98%、`chat.py` 96%、`guide.py` 97%）；定向 `-k "catalog or degrade or recommend"` → `86 passed, 601 deselected`，EXIT=0。

## 4. 理由生成与模型串句

- [x] 4.1 理由由后端按真实字段（品类、溯源完整度、信用分、好评率、距离、时效）结构化生成，并带可回溯的 `traceId`。 验证：单测断言每条理由字段值都能在该候选对象上取到；抽样 200 条的脚本纳入集成测试。
  - 证据（2026-12-17）：`tests/unit/test_reason_and_guard.py` 断言理由事实与候选字段可复算、traceId 随字段变化；`tests/api/test_recommend_chat_batch2.py` 抽样 200 条（service 层 `Recommender(limit=200)`）逐条复算。命令：`services/assist/.venv/Scripts/python -m pytest services/assist/tests/unit/test_reason_and_guard.py services/assist/tests/api/test_recommend_chat_batch2.py -q` → 全部通过（EXIT=0）。缺口：M1 演示目录无距离/时效字段，按真实可取字段生成、未编造，已写入 `services/assist/README.md` §4.1/§6。
- [x] 4.2 模型串句实现：每请求最多 1 次调用，超时/失败回退结构化文案。 验证：单测断言调用计数 ≤1 且失败路径文案等于结构化拼接结果；断言首页列表模式调用计数为 0。
  - 证据（2026-12-17）：`test_synthesize_failure_falls_back_to_structured_text`（LlmUnavailable/TimeoutError/空文本）断言回退文案等于 `structured_reasons` 且 `llm.calls==1`；`test_list_mode_uses_zero_llm_calls_and_synthesize_calls_once`、`test_list_mode_never_calls_llm` 断言列表模式 0 次 LLM。

## 5. 对话内推荐

- [x] 5.1 多轮上下文聚合（当前会话最近 3 轮）与槽位映射：品类只能落到真实词表、预算只能落到区间，无法映射返回 CLARIFY 追问。 验证：单测覆盖「三轮收窄成功」与「未知槽位追问」两条路径。
  - 证据（2026-12-17）：`tests/unit/test_slots_and_cache.py` 覆盖真实品类词表、预算固定区间映射、未知购买对象 `unknown`、三轮聚合与最近 3 轮；`tests/api/test_recommend_chat_batch2.py` 覆盖三轮会话收窄成功（候选保留、预算 ≤100、时效提示）与「无人机」未知槽位 CLARIFY（`llm.calls==0`）。
- [x] 5.2 明确意图（如「打开我的订单」）直接下发动作帧、调用计数为 0。 验证：单测断言该请求 `llm_calls == 0` 且返回动作帧类型。
  - 证据（2026-12-17）：`tests/api/test_recommend_chat_batch2.py` 用 consumer 白名单意图「打开我的投诉」断言返回 `NAVIGATE` 动作帧且 `llm.calls==0`，用 merchant 角色的「打开我的订单」断言 `/manage/orders` 动作帧且 0 LLM，并断言 FAQ 不被直接意图覆盖。缺口：白名单 `orders` 仅 merchant/supplier，consumer 无订单路由，不伪造路由。

## 6. 网关配额

- [x] 6.1 在 `services/gateway` 为推荐读路径新增独立限流档（配置项，默认 60 次/分钟/账号），与 AI 对话档解耦。 验证：网关配置测试断言两档互不影响；配置项缺失时回落到默认值并记 WARN。
  - 证据（2026-12-17）：`application.yml:252` 保持 `ai: { capacity: 10, window-seconds: 60 }`，`:253` 新增 `recommend: { capacity: 60, window-seconds: 60 }`；`Tier.java` 仅将 `/api/v1/assist/recommend`（含尾斜杠）划入 `RECOMMEND`，`GatewayProperties.java` 缺失该配置时回落 `DEFAULT_RECOMMEND=60/60` 并记 WARN，`RateLimitFilter.java` 对推荐档按账号限流且不建接口级全局桶。`mvn -pl services/gateway test` 退出码 0，`Tests run: 200, Failures: 0, Errors: 0, Skipped: 0`；其中 `TierTest` 6 通过、`GatewayPropertiesTest.missingRecommendLimitFallsBackToDefaultAndLogsWarn` 通过、`RateLimitFilterTest.recommendTierIsIndependentFromAiTier` 等 3 个推荐档用例通过。
- [x] 6.2 压测：单账号连续 300 次推荐请求无 429，同账号 1 分钟内第 11 次 AI 对话仍按 10 次/分钟档限流。 验证：压测脚本输出记录进 `docs/qa/`，429 计数为 0（推荐路径）。
  - 证据（2026-12-17）：`python services/gateway/scripts/m1-recommend-quota-load.py --report "docs/qa/2026-12-17-M1-推荐读路径配额压测.md"` 退出码 0；经真实网关、`gateway.store=memory`、本地 ASSIST 桩（口径见报告）连续 300 次推荐全部 HTTP 200/code 0、429 计数 0，时间窗 09:29:08.722Z→09:34:22.677Z 跨度 313.95 秒（平均 57.33 次/分钟）；同账号随后 11 次 AI 对话前 10 次 HTTP 200、第 11 次 HTTP 429/code 2004，网关日志 `tier=ai uri=/api/v1/assist/chat`；下游桩命中推荐 300 次、AI 10 次。报告原始记录见 `docs/qa/2026-12-17-M1-推荐读路径配额压测.md`。
  - 证据（2026-12-20 复核，登记缺口、不改勾选状态）：本项原证据于 2026-12-17 用**本地 ASSIST 桩**取得（`gateway.store=memory`，桩命中推荐 300 次、AI 10 次，响应含 "stub":"m1-quota-load"），**桩不等同真实 ASSIST 服务**，属证据缺口。2026-12-19 #W119 在真实服务上实测：10 次串行 `POST /api/v1/assist/recommend` 全 200 后即触发 **429/2004**，根因是 `services/assist/src/assist/core/config.py:355` 的 `rate_limit_max=10`/60s 与网关 recommend 60/min 不一致（W119 报告 §4.3/§5 明确「本轮未修」）。故「真实服务单账号连续 300 次无 429」目前**无 `docs/qa` 可引用证据**；总经理口径引用的「314 次全 200、429=0」原始记录待补（已在 #W130 请总经理给出路径，或确认是否临时调高 `rate_limit_max`）。在证据补齐前，6.2 的 `[x]` 只代表「网关 recommend 60/min 档与 AI 10/min 档解耦已验」，**不代表端到端 300 次无 429 已验**，也不得据此写「推荐配额已达标」。
  - 证据（2026-12-20 12:40 重判，依据 #W130 指示登记；缺口关闭）：真实链路证据已登记 `docs/qa/assist-recommend-real-chain-20261218/`（源 runId `20261218193228-5329`，平台编号 **W118**，架构师报告自题 W119，编号冲突已在 INDEX §2 注明）。真实运行的 gateway 8081 + assist 8082，**未使用 ASSIST 桩、未另起临时网关**：串行 10 + 并发 4 + 串行 300，合计 **314 次 `POST /api/v1/assist/recommend` 全 HTTP 200 / code 0，429=0、2004=0**；300 次段跨度 314.001s、平均 57.32 次/分钟、60s 分桶 `[58,57,57,57,57,14]`，各桶 429 均为 0；同账号 11 次 `/api/v1/assist/chat` 前 10 次 200、第 11 次 429/2004，拒绝层为**网关 `tier=ai`**（`RateLimitFilter` WARN 1 条），assist 访问日志该账号 `recommend_access=314`、`chat_access=10`、`service_rate_limit_main=0`。**机制必须一并读**：该修复是给推荐读路径**新增独立配额** `recommend_rate_limit_max=60` / `recommend_rate_limit_window_seconds=60`（`services/assist/src/assist/core/config.py:358-360、390-411、450-451`），**没有调高通用 `rate_limit_max=10`**（`:355` 仍为 10/60，直连 assist 时 chat 第 11 次仍由服务层拒绝）；实测 57.32 次/分钟低于推荐档 60 次/分钟，故 0 个 429 属**设计内**，**不得引申**为「推荐路径无限流」「并发无上限」「NFR 达标」。**重判结论**：6.2 的「网关 recommend 60/min 档与 AI 10/min 档解耦、服务层推荐独立 60/60 档在真实链路上可用、314 次全 200」**已验**，`[x]` 勾选维持；仍不能证明「任意速率/长时间无 429」，也不构成容量结论。

## 7. 一店一档价目表守护（不做个性化，防止被顺手改）

- [x] 7.1 断言一店一档（P-04）价目表条目顺序与 `GET /cred/merchants/{merchantId}/price` 返回顺序一致，不引入任何排序改写。 验证：页面组件测试用乱序桩数据断言渲染顺序等于入参顺序；`apps/miniprogram/src/pages/shop` 内检索无排序/权重相关新增代码。
  - 证据（2026-12-17，总经理独立复跑）：`pnpm --filter @minsheng/miniprogram test` → `Test Files 69 passed (69)`、`Tests 879 passed (879)`、EXIT=0；定向 `src/pages/home/home-data.spec.ts src/pages/home/home-board.spec.ts src/pages/shop/detail.spec.ts` → `3 passed (3)`、`75 passed (75)`、EXIT=0；`detail.spec.ts` 乱序桩（土鸡蛋 30 / 自采蔬菜 8 / 农药(除草剂) 15.5）断言渲染名字序列等于入参顺序；`apps/miniprogram/src/pages/shop` 无排序/权重新增代码。
- [x] 7.2 PRD §3.2 与 `design.md` D4b 已记录该决定，且 `specs/miniprogram-consumer/spec.md` 只对首页推荐位提要求。 验证：三处文本比对一致，`npx openspec validate add-personalized-recommendation --strict` 退出码 0。
  - 证据（2026-12-17，总经理复核）：PRD §3.2 含「一店一档价目表不做个性化排序」；`design.md` 含 `D4b 一店一档价目表保持商户原顺序（不作为个性化落点）`；`specs/miniprogram-consumer/spec.md` 仅一条「首页为你推荐商品流」要求且写明「一店一档价目表 MUST NOT 因画像改变条目顺序」；`npx openspec validate add-personalized-recommendation --strict` → `Change 'add-personalized-recommendation' is valid`、EXIT=0。

## 8. 小程序首页「为你推荐」

- [x] 8.1 首页新增「为你推荐」卡片流，支持加载 / 空 / 错误 / 候选不足四态。 验证：组件测试逐态断言可见文案，且账户区与红黑榜区在错误态仍渲染。
  - 证据（2026-12-17，总经理独立复跑）：小程序 `home-data.spec.ts`/`home-board.spec.ts` 逐态断言「正在加载推荐」「暂无推荐内容」「推荐加载失败」与候选不足（`notice` 或「当前没有符合条件的推荐」），错误态账户区与红黑榜区仍渲染；`pnpm --filter @minsheng/miniprogram test` → `69 passed (69)`、`879 passed (879)`、EXIT=0；`pnpm --filter @minsheng/miniprogram exec tsc --noEmit` EXIT=0。
- [ ] 8.2 演示候选时每卡带「演示数据」标；未登录显示通用结果与「完善画像」引导。 验证：组件测试两态各一条 + 真机前开发者工具截图。
- [x] 8.3 推荐接口 5xx / 超时时该区显示错误态与重试，不阻塞其他区块；关闭个性化后即时回退（无需重启会话）。 验证：用例注入 5xx 与超时，断言其他区块仍渲染；开关切换后下一次请求响应 `mode=GENERAL`。
  - 证据（2026-12-17，总经理独立复跑）：`home-data.spec.ts` 覆盖 5xx、超时、网络失败只将推荐区置错误态、其他区块就绪、重试只重发推荐请求、`page_fallback` 走 `notice`/兜底文案，以及同一数据区连续两次请求 `PERSONALIZED`→`GENERAL` 无需重启；`home-board.spec.ts` 覆盖错误态其他区块仍渲染与超时文案；全量小程序测试 `879 passed (879)`、EXIT=0。
- [ ] 8.4 PC 助手浮窗收到 `RECOMMEND` 动作后调用 `POST /assist/recommend` 并渲染候选、结构化理由、演示标与 `mode`；与小程序首页同账号同条件 `mode`/排序口径一致（AC-17）。 验证：PC 组件测试断言调用与渲染；双端响应比对记录。

## 9. 可观测与文档

- [ ] 9.1 每个推荐请求输出三问日志字段（路径、各步耗时、是否降级）与 `llm_calls_per_request` 指标，画像读取 ≤1 次/请求并缓存 10 分钟；PROFILE 删除画像时失效缓存或推荐侧校验删除标记，删除后推荐不得使用旧画像（AC-15）。 验证：日志抽样测试断言字段齐全；缓存测试断言 10 分钟内不重复读画像；删除后请求断言不再使用旧画像。
  - 部分证据（2026-12-17，**未勾选**）：`tests/api/test_recommend_chat_batch2.py::test_recommend_trace_log_fields_and_no_sensitive_data` 断言 `assist.recommend.trace` 的 path/timings/degraded/mode/llmCalls/candidates/demo 且无敏感字段；`test_llm_calls_per_request_metric_and_prometheus_gauge` 断言 `/metrics` gauge；`test_profile_cache_one_read_per_account_and_invalidate_after_delete` 断言 10 分钟内只读 1 次、显式失效后不再用旧权重；`tests/unit/test_outbound_ports.py::test_http_profile_ignores_weights_when_personalized_marker_is_false` 断言读取到 `personalized=false` 时丢弃权重。**缺口**：PROFILE 内部读仅有 `personalized=false` 标记，无 `deletedAt`/版本号/删除事件，10 分钟缓存命中期间 ASSIST 无法主动感知删除，AC-15 未完全闭环；需 PROFILE 侧配合（未改 PROFILE 契约）。
- [ ] 9.2 更新 `docs/design/13-Agent推荐设计.md` 的记录（新增品类偏好计分维度、配额档、Q4 ① 落点收窄）与 `docs/requirements/33-个性化推荐与AI辅助推荐需求.md` 的依赖状态。 验证：两文件 diff 只涉及上述条目，文内路径可打开。
- [x] 9.3 ASSIST 侧 LLM 成本轻量护栏：LLM 日调用计数、日阈值告警与超限降级、调用方归因（AICORE 统一护栏另立项，不在本变更，PRD §7 依赖表）。 验证：单测断言计数累加与阈值触发后该路径降级；日志含调用方归因字段且可按天汇总。
  - 证据（2026-12-17）：`tests/unit/test_reason_and_guard.py` 覆盖默认 1000/配置覆盖/非法回退、按调用方计数与日桶、超额 WARNING `assist.llm.quota_exceeded`（不含敏感字段）、`daily_summary`；`tests/api/test_recommend_chat_batch2.py` 的 AC-09 用例（tasks 3.3 补齐后改用默认演示池 14 条、达标 10 条，不再注入 12 条替身）覆盖超时/额度耗尽/关闭，仍返回 ≥10 条并标「通用推荐」、`degraded=llm`、`demo=true`。配置项 `assist.switches.llm_daily_call_limit` 默认 1000，已写入 `services/assist/README.md` §9.3。

## 10. 集成验收

- [ ] 10.1 端到端脚本覆盖：两画像账号顺序不同、同商品同价、关闭个性化回退、助理三轮出卡且理由可回溯、一店一档价目表顺序未被改写。 验证：脚本一次跑通并输出逐条断言结果。
- [ ] 10.2 弱网（3G 限速）首屏骨架 ≤2s，推荐区不阻塞。 验证：开发者工具网络限速下录屏或时间戳截图。
- [ ] 10.3 按 PRD §6 的 M1 生效 20 条逐条勾选并附证据（命令输出、截图、指标截图）；AC-05（未成年）挂起至 M2，验收表该行 MUST 标「挂起·M2」、MUST NOT 标通过。 验证：20 条全部有证据链接，缺一条即不通过。

## Workflow follow-up

- 归档本变更前，确认 `docs/requirements/33-个性化推荐与AI辅助推荐需求.md` 已获用户文字签字。
- 归档后复核 `miniprogram-consumer` 与 `smart-assistant` 主规格已吸收本次 delta。
- 3.1 是 M2 项（真实候选适配器，PRD §7 依赖表已列 M2 前置），归档本变更时不因 3.1 未勾选而判未完成；AC-09 的「≥10 条」由 3.3 演示池补齐实现，**验收标准本身不降标**。
