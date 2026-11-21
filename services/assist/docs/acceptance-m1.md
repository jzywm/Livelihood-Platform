# ASSIST · M1 验收证据对照（AC-M1.6 / AC-C6）

> 依据：`docs/需求调研/核心成果/产品需求文档.md` §8.3 `AC-M1.6`、§8.6 `AC-C6`；`openspec/changes/implement-assist-service/tasks.md` 任务 8.4。
> 证据来源：`services/assist/tests/**` 的实际运行结果（命令与结果见 tasks.md 的「执行记录」）。
> **重要标注**：M1 推荐候选由**演示数据**供给（`assist.switches.catalog_provider=mock`，`MockCatalog.SOURCE="mock"`），商品域 PROD 为 M2；本文件中涉及推荐的数据**一律以演示数据演示**，不得对外宣称真实商品数据已接入。

## 一、AC-M1.6 智能助手跑通

| 验收项（原文） | 实现落点 | 证据（用例） |
|---|---|---|
| 使用指导（分角色 FAQ + 步骤引导） | `service/faq.py`（`DEFAULT_RULES` 3 条，答案含「以页面为准」+ 来源）；`api/chat.py` FAQ 优先分支 | `tests/api/test_chat.py::test_faq_hit_answers_without_calling_llm`；`tests/unit/test_faq.py`（11） |
| 页面跳转（白名单 + 二次确认） | `service/navigate.py`（`route` 只来自配置）；`api/navigate.py` | `tests/unit/test_navigate.py`（9）；`tests/api/test_assist_actions.py::test_navigate_whitelisted_intent` / `::test_navigate_unknown_intent_returns_3006` / `::test_navigate_cross_role_returns_2002` |
| 商品推荐（透明理由，**演示数据**） | `service/recommend.py` + `service/ranking.py` + `provider/mock_catalog.py` | `tests/unit/test_ranking.py::test_reasons_are_transparent_chinese`；`tests/api/test_assist_recommend.py::test_recommend_returns_eligible_candidates_with_reasons` |
| 脱敏与内容安全验证 | `core/desensitize.py`（前置脱敏）；`core/content_safety.py`（含未成年加严）；`service/chat.py` 拦截替换 | `tests/unit/test_desensitize.py`（27）；`tests/unit/test_content_safety.py`（9）；`tests/api/test_chat.py::test_blocked_output_is_replaced` / `::test_minor_account_is_strict` |

## 二、AC-C6 对话数据合规

| 验收项（原文） | 实现落点 | 证据 |
|---|---|---|
| 脱敏前置 | 调 LLM 前先 `Desensitizer.run()`，会话只存脱敏文本 | `tests/unit/test_desensitize.py`；`service/chat.py`（`sanitized` 才进会话与 LLM） |
| 数据不出域 | LLM 通道由服务端收敛、密钥仅环境变量注入 | `tests/unit/test_deepseek.py::test_source_has_no_environ_read`（结构性）；`provider/deepseek.py`（构造参数注入） |
| 日志 ≤30 天脱敏留存、不沉淀原文 | 留痕三档（原文不落盘／脱敏文本 ≤30 天／审计走 WORM）；`METRIC_WINDOW_DAYS=30` | `tests/structural/test_compliance.py`（三档、TTL 1800、窗口 30、无写文件调用） |
| 内容安全过滤 | 本地词表 + 外部通道开关 + 未成年敏感品类加严 | `tests/unit/test_content_safety.py`（含「未知年龄+敏感品类→strict」「未知年龄+非敏感→照常」） |
| 治理指标脱敏聚合（R2） | `service/metrics_job.py` + `api/metrics.py`（内部 Token） | `tests/unit/test_metrics_job.py`；`tests/unit/test_metrics.py::test_daily_metrics_has_only_aggregate_fields` |

## 三、未闭环项（不得计入验收通过）

| 项 | 状态 | 说明 |
|---|---|---|
| 真实商品数据接入 | 未接入 | PROD 为 M2；M1 以演示数据演示（本文顶部标注） |
| J-15（悬浮卡 + 一键代做）需求条目 | `J-15(缺口)` | 基线 `add-m1-core-capabilities` 的 12 条需求中无此条目，按 PDD §5.14.9 / `32-功能列表` 实现，需求补写归该变更 |
| E-11 apifox 产物重生成 | 阻塞 | 本机无生成脚本（`README.md:81` 禁止手改） |
| E-12 网关 5s 超时语义 | 待外部答复 | GATEWAY 侧 TBD-12；仅存证据留待结论 |
| E-13 白名单 `route` 真实取值 | 待外部 | `apps/pc` 路由表未落地，现取配置基线 |
| 规划峰值 1.5x 压测（AC-NFR-7） | 本机不可执行 | 仅交付本机并发冒烟（`tests/perf/test_load_smoke.py`，非压测报告） |
