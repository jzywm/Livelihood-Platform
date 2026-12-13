# 助手服务（assist）技术文档

> 读者：维护 ASSIST 的后端、前端、测试与运维同学。本文只承载「结构 / 链路 / 机制 / 非功能 / 运维 / 债」这一层判断；契约、库表、端口、基线数字一律引用唯一出处，不在此处复制。写作口径以 `docs/standards/14-服务技术文档规范.md` 为准。

## 1. 文档元信息

### 1.1 服务码与文档状态

| 项 | 内容 |
|---|---|
| 服务码 | `assist`（助手服务，三端复用的智能助手侧边栏） |
| 服务类型 | Python 进程（非 Java），按 14 号规范 §三 走「Python」分支：全章齐备，第 4 章以 `.importlinter` 替代 G-01…G-18 |
| 实现载体 | Python 3.12 + FastAPI + httpx / Pydantic + uvicorn；依赖 `redis`、`pika`，见 `services/assist/pyproject.toml` |
| 里程碑 | M1（消费端深度 + 三端基础问答） |
| 文档状态 | 已按当前工作区源码核对；后续代码变更后需重新核对本文与唯一出处 |
| 事实核对方式 | 逐条读源码与同服务既有文档；数字不进正文，只给结论 + 引用位置 |

### 1.2 唯一出处表

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | `services/assist/docs/openapi.yaml` |
| 库表 | `services/assist/docs/er.md` |
| 服务定位与边界 | `services/assist/docs/README.md` |
| 端口与环境变量 | `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

正文与上表是**单向依赖**：正文引用出处，不反向定义事实。读者若发现正文与出处冲突，以出处为准并修改本文。

### 1.3 裁剪汇总

本期**没有章节被裁剪**（14 章 + 附录全章齐备）。理由分两层：

- 14 号规范 §三 对 Python 服务的要求是「全章齐备」，只有「无库网关」才允许跳过「领域模型」「数据与存储」两章；
- ASSIST 虽然不持有关系库，但第 5 章有真实领域概念与不变量（会话、意图、白名单条目、推荐候选），第 8 章有真实的存储落位结论（Redis / 审计日志 / Nacos / MQ），两章都有实质内容，不适用「无内容可写」的裁剪前提。

因此本文不存在「保留标题 + 裁剪说明」的章节；若未来把会话迁出 Redis 或取消审计通道，再按 14 号规范 §四 补裁剪声明，并同步本章。

### 1.4 与既有文档的关系

ASSIST 的既有文档已经覆盖事实层，本文不重写、不合并、不替代它们：

| 既有文档 | 本文如何使用 |
|---|---|
| `services/assist/docs/README.md` | §2 定位与边界、§11 配置族、§12 可观测口径的上游；功能与质量基线以它为准 |
| `services/assist/docs/er.md` | §8 存储结论的上游；表、字段、键设计一律指向它，本文不抄字段类型 |
| `services/assist/docs/openapi.yaml` | §7 operation 清单与交付状态的上游；请求/响应字段以它为准 |
| `services/assist/docs/deployment.md` | §11 部署形态与外部依赖细节的唯一出处；本文只给结论 + 引用节名 |
| `services/assist/docs/faq-knowledge-base.md` | §5、§6 中 FAQ 规则与分角色口径的上游 |
| `services/assist/docs/content-safety-lexicon.md` | §9 内容安全词库与维护流程的上游 |
| `services/assist/docs/acceptance-m1.md` | §13 验收证据对照的上游 |
| `docs/standards/14-服务技术文档规范.md` | 本文的章节名、裁剪规则、禁止事项与自检口径的唯一来源 |

### 1.5 阅读约定

- 文中出现的「已交付 / 未交付」只描述**本服务 operation 的实现状态**，不替代契约文件里的字段与示例。
- 文中「待补充」是如实登记：仓库内没有该项实测记录或实现依据时，不填估计值。
- 代码位置一律写到包与文件，例如 `src/assist/service/chat.py`；行号会漂移，不写行号。
- 外部依赖只给结论与引用节名，队列名、键前缀、保留期等细节以 `deployment.md` / `er.md` 为准。

## 2. 服务定位与边界

### 2.1 一句话定位

ASSIST 是三端复用的**智能助手侧边栏**：把自然语言请求收敛成「脱敏 → 意图 → 动作」的服务内显式链路，输出 FAQ 答案、白名单页面跳转、带透明理由的商品推荐、澄清式导购与安全操作步骤卡，并在平台硬护栏（脱敏前置、白名单路由、内容安全、非竞价、审计留痕）之内执行。

### 2.2 本服务负责什么

| 能力 | 说明 | 主要落点 |
|---|---|---|
| SSE 对话 | 单一对话入口，支持 JSON 与 SSE 双模式；FAQ 命中优先，未命中走 LLM；输出强制 disclaimer | `src/assist/api/chat.py`、`src/assist/service/chat.py` |
| 会话上下文 | 会话新建 / 续用 / 30 分钟滑动 TTL 清空 / 显式清空；多轮指代只取最近上下文 | `src/assist/core/session.py`、`src/assist/api/session.py` |
| 意图导航 | 自然语言意图键 → 白名单路由；跳转前二次确认；未映射与越权分别拒绝 | `src/assist/service/navigate.py`、`src/assist/api/navigate.py` |
| 对话内推荐 | 规则分排序 + 画像系数叠加 + 透明理由；非竞价、不改价格 | `src/assist/service/recommend.py`、`src/assist/service/ranking.py` |
| 澄清式导购 | 模板化追问 → 收敛候选 → 不超过 5 条带理由对比 | `src/assist/service/guide.py` |
| 一键代做 | 白名单内的安全操作给「跳转 + 高亮」，其余只给步骤卡 | `src/assist/service/operate.py` |
| 快捷操作卡 | 按登录角色下发；死链在启动与热更新后校验并留痕 | `src/assist/service/quick_actions.py` |
| 回答评价 | 有用 / 没用；意见先脱敏再落库，评价回流只落审计事件 | `src/assist/service/feedback.py` |
| 治理指标 | 意图命中率 / 跳转成功率 / 推荐采纳率的日聚合（脱敏、无个体明细） | `src/assist/service/metrics_job.py`、`src/assist/core/metrics.py` |
| 内容安全 | 本地词表 + 可选外部通道；未成年场景加严；命中后替换回答并撤销动作卡 | `src/assist/core/content_safety.py` |

### 2.3 本服务明确不负责什么

| 不负责的事项 | 归口 |
|---|---|
| 商品主数据、价格、库存、上下架 | PROD（M2）；M1 推荐候选来自演示数据源 |
| 供应商信用分、放心供应商标识 | CRED |
| 溯源链完整度的真值与扫码验真 | TRACE |
| 实名信息、年龄段、画像标签与习惯权重的生产 | PROFILE / AICORE |
| 登录、令牌签发、角色权威值 | ACC；ASSIST 只信任网关注入的身份头 |
| 页面路由表与前端二次确认交互 | `apps/pc`；ASSIST 只按白名单下发 `route` |
| 投诉 / 工单的落库与流转 | TICKET；ASSIST 只给人工入口指引 |
| 内容安全外部审核服务的建设 | 本服务只有可选端口，M1 以本地词库为主 |
| 对话原文的持久化 | 任何介质都不沉淀原文（R-06） |

### 2.4 上下游与依赖

- **入向**：客户端不直连 ASSIST，统一经 GATEWAY；网关完成验签、AI 档限流与身份头剥离后转发到 `/assist/**`。端口、网关路由与 `PreserveHostHeader` 口径见 `services/assist/docs/README.md` §4.4 与 `docs/联调口径/env.md` E-09。
- **出向（已接线）**：PROFILE 内部读（未成年标识 / 年龄段 / 画像权重，地址为空时回退替身）、DeepSeek 开放平台（API Key 为空时回退替身）、配置中心 Nacos、独立 Redis、RabbitMQ（未配置 URL 时不启动消费者）。
- **出向（仅有端口、未接线）**：ACC / CRED / TRACE / TICKET 的适配器类已在 `src/assist/port/` 写好，但装配层未实例化，也没有对应的环境变量；详见 §14 技术债。
- **平台级依赖**：审计 WORM 通道（写失败应告警）、日志采集与保留策略由部署侧承接，见 `services/assist/docs/deployment.md` §5。

### 2.5 平台红线在本服务的落点

| 红线 | 本文落点 | 实现落点 |
|---|---|---|
| R-06 对话脱敏、不出域、日志 ≤30 天 | §9.2 脱敏与不出域、§9.3 日志保留 | `core/desensitize.py`、`core/logging.py`、`core/session.py`、`core/metrics.py`、`core/feedback_store.py` |
| R-05 / C8 AI 只标记不决策 | §6.3 推荐链路、§9.6 内容安全 | `service/chat.py`（拦截后替换回答并撤销动作卡）、`service/intent.py`（只分类，不执行工具） |
| 非竞价推荐、不杀熟 | §6.3、§9.6 | `service/ranking.py`（`price` 只读透出，权重不改价）、`service/recommend.py`（无付费置顶字段） |
| 未成年保护 | §9.6 | `core/content_safety.py`（敏感品类 + 年龄标识加严） |

## 3. 架构总览

### 3.1 整体形状

```mermaid
graph LR
  C[客户端 / 三端侧边栏] --> G[GATEWAY<br/>验签 · AI 档限流 · 身份头]
  G -->|/assist/**| A[ASSIST<br/>FastAPI · Python 3.12]
  A --> S[service 编排层]
  S --> P[port 端口层]
  P --> CORE[core 横切层]
  S --> PR[provider 实现]
  PR --> LLM[DeepSeek 开放平台]
  PR --> PROF[PROFILE 内部读]
  A --> R[(独立 Redis<br/>会话 · 限流 · 指标 · 反馈)]
  A --> N[Nacos<br/>五族配置]
  A --> MQ[RabbitMQ<br/>非交互任务]
  A --> W[审计 WORM<br/>180 天]
  A --> OPS[运维端点<br/>健康 / 指标文本]
```

一段话概括：请求从网关进入 FastAPI 的 `api` 层，`api` 只做参数与身份解析，把业务交给 `service`；`service` 通过 `port` 协议取数与调用模型，具体实现由 `provider` 注入；`core` 提供脱敏、日志、会话、限流、指标、配置、trace、错误信封等横切能力。外部依赖全部可降级：Redis 缺失退化为进程内实现（仅单机），Nacos 缺失用内置基线，RabbitMQ 缺失不启动消费者，LLM Key 缺失用替身，PROFILE 地址缺失用替身。

### 3.2 进程内组件

| 包 | 职责 | 关键文件 |
|---|---|---|
| `api` | 路由、依赖注入、身份头解析、SSE 帧包装、统一异常 → Envelope | `main.py`、`api/deps.py`、`api/chat.py` |
| `service` | 业务编排：对话、意图、FAQ、导航、代做、推荐、排序、导购、快捷卡、评价、指标任务 | `service/chat.py`、`service/ranking.py`、`service/guide.py` |
| `port` | 出向端口协议与 HTTP 适配器，`service` 只依赖协议 | `port/profile.py`、`port/llm.py`、`port/catalog.py` |
| `provider` | 端口的具体实现：DeepSeek、HTTP 画像、内存替身、演示候选 | `provider/deepseek.py`、`provider/http_profile.py`、`provider/mock_catalog.py` |
| `core` | 横切基础件：配置、脱敏、日志、会话、限流、指标、内容安全、trace、错误 | `core/config.py`、`core/desensitize.py`、`core/logging.py` |
| `queue` | RabbitMQ 发布/消费、重试与 DLQ | `queue/rabbitmq.py`、`queue/consumer.py` |
| `data` | 随包基线词库（JSON），生产由配置覆盖 | `data/content_safety_terms.json` |
| `run.py` | 生产启动入口：先起后台件，再以 `log_config=None` 启 uvicorn | `run.py` |

### 3.3 外部依赖与失败姿态

| 依赖 | 用途 | 不可用时的姿态 |
|---|---|---|
| GATEWAY | 身份头、限流、路由 | 客户端无法直达；服务本身不校验令牌，只信任四个身份头 |
| 独立 Redis | 会话、账号会话索引、限流、指标、反馈 | 未配置 URL 时退化为进程内实现（仅单机）；配置后不可用则相关链路报错或降级，健康检查转 `degraded` |
| Nacos | 五族配置热更新 | 保留上一版；首次启动用内置基线；读取失败不抛 500 |
| RabbitMQ | 非交互任务与评价回流 | 未配置 URL 不启动消费者；投递失败不回滚已落库的评价 |
| 审计 WORM | 安全事件与配置变更留痕 | 应用只认 `ASSIST_AUDIT_LOG_PATH`；写失败目前不进入健康判定（缺口见 §12、§14） |
| PROFILE | 未成年标识、年龄段、画像权重 | 地址为空用替身；HTTP 失败时按「无画像」降级（空权重、`minorFlag=false`），不阻断对话 |
| DeepSeek | 生成回答与意图 | 失败/超时回退 FAQ + 人工入口，返回 `4003`；不纯 AI 硬答 |

细节（拓扑、队列、Nacos 组、WORM 桶、Redis 持久化）以 `services/assist/docs/deployment.md` §1–§6 为准，本文不复述。

## 4. 代码结构与分层

### 4.1 目录与包职责

```text
services/assist/
├── .importlinter                     # 分层契约（本章 §4.2）
├── pyproject.toml                    # Python 3.12 / fastapi / redis / pika
├── .env.example                      # 环境变量模板（值不进本文）
├── docs/                             # README / er / openapi / deployment / 本文
├── src/assist/
│   ├── api/                          # 入站适配：路由 + 依赖解析
│   ├── service/                      # 业务编排与纯函数排序
│   ├── port/                         # 出向协议 + HTTP 适配器
│   ├── provider/                     # 端口实现（真实 / 替身）
│   ├── core/                         # 横切基础件
│   ├── queue/                        # 异步任务
│   ├── data/                         # 随包 JSON 基线
│   ├── main.py                       # 应用装配
│   └── run.py                        # 生产启动
└── tests/                            # unit / api / contract / integration / structural / perf
```

包职责的边界不是按文件数划分，而是按**依赖方向**划分：`api` 认识 HTTP，`service` 认识业务，`port` 只认识协议，`provider` 只认识外部系统，`core` 不认识业务。装配只发生在 `api/deps.py` 的 `build_context()` 与 `main.py` 的 `create_app()` 两处。

### 4.2 分层契约：`.importlinter`

`services/assist/.importlinter` 当前声明两条契约，是本章的权威依据：

| 契约名（文件内原文） | 类型 | 约束 |
|---|---|---|
| 分层契约：api → service → port → core | `layers` | 依赖只能由外向内单向；`api` 不得依赖比 `port` 更内层以外的反向路径，`core` 不得依赖 `service` / `port` / `api` |
| service 不得直接依赖 provider（只能依赖 port 抽象） | `forbidden` | `assist.service` 的任何模块不得 import `assist.provider` |

契约覆盖的模块是 `assist.api / assist.service / assist.port / assist.core`；`provider`、`queue`、`data` 不在 `layers` 清单内，因此不受该契约约束。`service` 侧的关键约束靠第二条 `forbidden` 兜住——这也是「替身可注入」的结构性前提：`service` 只认 `port` 协议，换真实实现不改业务代码。

### 4.3 与 aicore 4 条分层契约的对照

14 号规范 §3.3 的口径是「以各服务 `.importlinter` 实际生效的契约条数为准，不预设条数」，并分服务写明 aicore 4 条、assist 2 条。因此本节**以 aicore 的 4 条契约作参照对照**——选它当参照不是要拿 assist 去凑成 aicore 的形状（规范明令不得照搬），而是这 4 条恰好覆盖「api / service / 反向依赖 / core」四个方向，便于把 assist 的真实差异标出来。ASSIST 的实际落地与这 4 条的对应关系如下（差异如实登记，不按参照措辞美化）：

| aicore 契约参照 | ASSIST 现状 | 结论 |
|---|---|---|
| `api` 不得直连 `repository` 与 `provider` | 本服务**没有 repository 层**；`api/deps.py` 直接 import 了 `provider.deepseek` / `provider.http_profile` / `provider.mock_llm` / `provider.mock_profile` / `provider.mock_catalog` 来完成装配 | **部分符合**：没有 repository 可直连；`api → provider` 发生在唯一装配点，属于组合根职责，但 `.importlinter` 未禁止该方向 |
| `service` 只与 `provider.base` 交互 | 本服务没有 `provider.base`，等价物是 `port/*.py` 的 `Protocol`；`service` 不 import `provider`，由构造参数注入协议实现 | **符合**：`forbidden` 契约 + `tests/structural/test_layering.py` 双重兜底 |
| 反向依赖禁止 | `layers` 契约保证 `core` 不依赖 `service` / `port` / `api`；`port` 不依赖 `service` / `api` | **符合**：`core` 的 import 清单只有标准库与 `core.*` |
| `core` 独立 | `core` 不 import 业务包；但 `core/config.py` 承载了五族配置的**键名与基线值**，属于「平台配置事实」而非业务编排 | **符合**：`core` 依赖方向独立，配置键名集中一处是刻意设计（避免各模块自拼字符串） |

`provider` 与 `queue` 不在契约清单内，是当前分层模型的已知边界：`provider` 需要 import `port` 才能实现协议，`queue` 需要 import `service` 才能分发任务，强行纳入 `layers` 会把「组合根」与「消息入口」误判为违规。该边界登记在 §14 技术债第 5 条。

### 4.4 第二道守卫：结构测试

`.importlinter` 需要额外安装 `import-linter` 才能运行；仓库同时提供零额外依赖的 AST 检查 `tests/structural/test_layering.py`，规则表为 `core / port / service / provider` 四层的禁止 import 集合，跑 pytest 即可复核。它的判定比 `.importlinter` 更细（`provider` 也被纳入），但同样不禁止 `api → provider`。

### 4.5 跨层装配的唯一入口

`build_context()`（`src/assist/api/deps.py`）是唯一的组合根：它按「core 基础件 → port/provider 实现 → service 编排」的顺序装配 `AppContext`，并允许测试整体替换。`create_app()` 只做路由注册、trace 中间件、异常处理器与后台件启动，不持有业务判断。新增依赖时如果绕过 `build_context()` 直接在各处 new 实例，会同时破坏可测试性与分层契约——这是评审必查项。

### 4.6 本章校验命令

| 目的 | 命令 | 预期 |
|---|---|---|
| 分层契约（需 import-linter） | `.venv/Scripts/lint-imports.exe --config .importlinter --no-cache`（工作目录 `services/assist`） | 退出码 0，`Contracts: 2 kept, 0 broken` |
| 同上，`.exe` 被 Application Control 拦时的等价回退（本机实测走这条） | `.venv/Scripts/python.exe -c "import sys; from importlinter.cli import lint_imports_command as c; sys.argv=['lint-imports','--config','.importlinter','--no-cache']; c()"`（工作目录 `services/assist`） | 退出码 0，`Contracts: 2 kept, 0 broken` |
| 结构测试 | `services/assist/.venv/Scripts/python -m pytest tests/structural/test_layering.py -q` | 退出码 0 |
| 契约文件存在 | `Test-Path services/assist/.importlinter` | `True` |

入口口径（实测，不是推测）：`python -m importlinter` **不可用**——该包没有 `__main__`，实测 exit 1 并报
`No module named importlinter.__main__`，故本节不再给这条写法。`lint-imports.exe` 在本机被 Application Control
拦下（`Program 'lint-imports.exe' failed to run: An Application Control policy has blocked this file`）；
第二行的回退命令调用的是同一个 `lint_imports_command`，输出与退出码同源，本机实测 exit 0。结论句按工具的实际
输出口径写：`Contracts: 2 kept, 0 broken`。

## 5. 领域模型

### 5.1 核心概念

| 概念 | 含义 | 代码落点 | 是否持久化 |
|---|---|---|---|
| `Identity` | 一次请求的调用方：账号、角色、MFA、令牌标识 | `core/security.py` | 否 |
| `Session` | 一段对话上下文：账号、角色、最近轮次、最近动作 | `core/session.py` | Redis，30 分钟滑动 TTL |
| `Turn` | 一条 `user` / `assistant` 消息，只存脱敏后文本 | `core/session.py` | 随会话 |
| `IntentResult` | 意图键、意图类型（FAQ / NAVIGATE / RECOMMEND / CLARIFY / OPERATE / FALLBACK）、FAQ 命中 | `service/intent.py` | 否 |
| `FaqRule` | 分角色 FAQ 条目：匹配模式、答案、可见角色、引用来源 | `service/faq.py` | Nacos 配置 + 文档 |
| `WhitelistEntry` | 白名单条目：`route`、`roles`、`need_confirm`、确认文案、标题，以及可选的一键代做标记 | `core/config.py` 基线 + `service/navigate.py` 读取 | Nacos 配置 |
| `ChatAction` | 动作卡：NAVIGATE / RECOMMEND / CLARIFY / OPERATE | `service/chat.py` | 随消息（不入库） |
| `CatalogItem` / `Candidate` | 候选商品与排序结果：价格、信用分、溯源标记、好评率、理由 | `port/catalog.py`、`service/ranking.py` | 否，请求级 |
| `ProfileWeight` | 画像因素码与系数（1 为中性） | `port/profile.py` | 否，来自 PROFILE |
| `FeedbackRecord` | 评价：消息号、账号、有用性、脱敏意见 | `service/feedback.py` | Redis，30 天 |
| `TaskMessage` | 非交互任务消息：类型、业务键、`attempts` | `queue/consumer.py` | RabbitMQ |

### 5.2 会话的生命周期

会话是 ASSIST 唯一的「有状态」领域对象，状态迁移只有四条边：

```text
(无) --get_or_create--> active --每次活动续期--> active
active --空闲 ≥ 30 分钟--> 过期删除（下次读取视作不存在）
active --收到清空请求--> 删除（返回 CLEARED）
active --账号不匹配--> 403 + 2002（不泄露会话存在性以外的信息）
```

不变量：

1. **只存脱敏后文本**。`append_turn` 收到的 `content` 必须已经过 `Desensitizer.run()`；`service/chat.py` 在写会话前完成脱敏，历史与当前消息都取脱敏结果。
2. **不留跨会话记忆**。过期即删除；没有「长期记忆」或「用户画像回写」路径。
3. **归属校验先于清空**。清空时账号不匹配返回 2002，不能靠「会话是否存在」的差异探测他人会话。
4. **只保留最近上下文**。`turns` 上限 20 条、送 LLM 的历史上限 10 轮，超出即截断。

### 5.3 意图与动作

- 意图分类只做**标记**：输出意图键与类型，不执行任何工具、不做函数调用、不写业务系统。这是 R-05 / C8「AI 只标记不决策」在领域层的含义。
- 动作卡由服务端按意图生成，且生成时机在**内容安全之后**：被拦截的回答不再附带跳转或代做入口。
- `NAVIGATE` 的 `route`、`need_confirm`、标题一律取自白名单配置；`RECOMMEND` / `CLARIFY` 只下发 `type + title`；`OPERATE` 只有安全操作（`auto_execute` 为真）才带 `route` 与高亮锚点。
- 未映射（3006）与越权（2002）在对话链路里**静默吞掉**：对话照常返回，只是不给动作卡；在独立导航接口里则按错误码返回。

### 5.4 推荐候选的不变量

| 不变量 | 含义 | 校验点 |
|---|---|---|
| 达标候选三条件 | 在售 + 溯源完整 + 信用分 ≥ 阈值（配置缺省 80） | `service/ranking.py::eligible` |
| 权重可配、总和不必为 100 | 四维权重从配置族读取，缺键回退缺省；未知键忽略 | `service/recommend.py::_weights` |
| 画像只叠加、不替代 | 因素码映射到四维系数相乘；全 1 时排序与纯规则完全一致 | `service/ranking.py::rank` |
| 价格只读 | `price` 原样透出，任何权重都不做乘法或偏移 | `service/ranking.py::to_candidate_dict` |
| 候选不足如实说 | 达标候选为 0 时 `insufficient=true` 并给固定话术，不自造数量阈值 | `service/recommend.py` |
| 强监管品类只做信息推荐 | 农资 / 医美附加「不替代行政许可」提示 | `service/recommend.py` |

### 5.5 配置即模型

白名单、快捷卡、FAQ 规则、推荐权重、开关五族都是**配置驱动的领域数据**，不是代码常量：

- 白名单的 `route` 不在代码里硬编码，只能从 `assist.route.whitelist` 取；每次 `resolve` 重新读配置，因此运营新增条目无需重启。
- 快捷卡按角色过滤，角色不在条目内即不下发；启动与热更新后各做一次死链校验并留痕。
- FAQ 条目带可见角色与可定位来源；答案长度与来源合法性在装载时校验，坏条目被丢弃而不是让服务启动失败。
- 推荐权重的缺省值是 40 / 30 / 20 / 10 与阈值 80；配置坏值时回退缺省，坏配置不拖垮推荐。

### 5.6 概念到代码的落点（便于改代码时定位）

| 想改什么 | 改哪里 | 不要改哪里 |
|---|---|---|
| 对话编排顺序 | `service/chat.py::handle_chat` | 不要在 `api/chat.py` 里加业务判断 |
| SSE 帧格式 | `api/chat.py::_sse` / `_stream_while_waiting` | 不要在前端契约里另立帧名 |
| 白名单解析与越权 | `service/navigate.py::Navigator.resolve` | 不要在 `api/navigate.py` 拼路径 |
| 排序与理由 | `service/ranking.py`（纯函数） | 不要在 API 层改分数或价格 |
| 脱敏规则 | `core/desensitize.py` | 不要在调用点临时写正则 |
| 日志字段与脱敏键 | `core/logging.py` | 不要用 print 或自建 logger |
| 会话 TTL / 上限 | `core/session.py` 常量 | 不要在各调用点写死 1800 |
| 配置键名 | `core/config.py::CONFIG_KEYS` | 不要在其他模块自拼键名 |

本章不含表结构与字段类型：ASSIST 无 MySQL 表，Redis 键与审计日志字段见 `services/assist/docs/er.md` §5–§7。

## 6. 关键链路

本章给 5 条主链路：对话（含 SSE）、导航白名单、推荐、澄清式导购、评价回流与异步任务。每条都写失败与降级分支；不写请求/响应字段（属契约）。

### 6.1 SSE 对话链路

**入口**：`POST /assist/chat`，`stream` 为真走 SSE，否则返回 JSON 信封。

```text
客户端 → 网关(验签/限流/身份头) → api/chat.py
  1) 校验 message 非空 → 空则 400 + 1001
  2) 身份头解析 → 缺 X-User-Id 为 401 + 2001；角色不在五角色内为 403 + 2002
  3) 服务层限流 → 429 + 2004（与网关 AI 档同阈值）
  4) 脱敏前置 → 得到脱敏文本与命中计数（原文不出本函数）
  5) 取/建会话 → 追加 user 轮（只写脱敏文本）→ 记录账号最近会话
  6) 意图分类（FAQ 优先）→ 命中则直接用规则答案
  7) 未命中且 LLM 可用 → 组装历史 + 本轮脱敏文本 → 调模型（超时受配置约束）
  8) 内容安全（未成年标识来自 PROFILE）→ 命中则替换为拦截话术并清空引用
  9) 生成动作卡（拦截后不生成）→ 追加 assistant 轮 → 登记 messageId 供评价
 10) SSE 侧：先开流发首字节 → 等待期按心跳间隔发注释帧 → 结果按 3 片发 token 帧
     → 逐条发 action 帧 → 发 done 帧（完整结果）→ 结束
```

失败与降级：

| 分支 | 行为 |
|---|---|
| LLM 不可用 / 超时 | 抛 `4003` + `data.fallback=FAQ` + FAQ 键与人工入口；JSON 模式为 502，SSE 模式为 `event: error` 帧且 HTTP 保持 200 |
| 内容安全命中 | 回答替换为固定拦截话术，`blocked=true`，引用清空，动作卡不生成 |
| PROFILE 失败 | 按「无画像」降级：`minorFlag=false`、权重为空；对话不阻断，未成年人只在敏感品类上按未知年龄加严 |
| Redis 不可用（已配置） | 会话读写失败会向调用方抛错；健康检查转 `degraded`；不会静默伪造会话 |
| 客户端中途断开 | StreamingResponse 随断开结束；没有「服务端续传」语义 |

**如实说明（重要）**：当前 `token` 帧不是模型逐 token 流出，而是**整段回答生成后按 3 片切分下发**。它解决的是「首个字节不被网关空闲超时掐断」与前端流式渲染形态，不等于真流式生成。该差异登记在 §14 技术债第 1 条。

### 6.2 导航白名单链路

**入口**：对话里的 `NAVIGATE` 动作卡，或独立接口 `POST /assist/navigate`。

```text
意图键 + 角色
  → Navigator.entry(intent)               # 每次读配置，热更新即时生效
  → 无条目 或 条目缺 route → 404 + 3006（不拼接、不猜测路径）
  → 角色不在 roles 内        → 403 + 2002（越权先于跳转）
  → 返回 route / needConfirm / confirmText / title
  → 若存在账号最近会话，把本次动作写入 last_action（供下一轮「这个 / 就它」）
```

硬约束：

- `route` 只来自 `assist.route.whitelist`；代码里没有页面路径字面量，也不对接外链。
- 跳转前二次确认由前端执行，`needConfirm` 缺省为真；服务端只下发口径，不替前端弹窗。
- 对话链路对 3006 / 2002 **静默降级**（不给卡，对话照常），独立接口按错误码返回；两条路径复用同一 `Navigator`，避免「两套语义」。
- 一键代做复用同一白名单：`auto_execute` 为真才允许「跳转 + 高亮」，否则只给步骤卡；`params` 在 M1 不参与判定也不回显。

### 6.3 推荐链路（含 R-05 / C8 边界）

**入口**：`POST /assist/recommend`；对话里的 `RECOMMEND` 动作卡只下发标题，真正取数由前端按需调用。

```text
请求条件（品类 / 关键词 / 预算 / 只选放心供应商 / 条数）
  → 读权重配置（缺省 40/30/20/10、信用阈值 80；坏值回退）
  → CatalogPort 取候选（M1 为演示数据源）
  → eligible：在售 + 溯源完整 + 信用分 ≥ 阈值
  → PROFILE 取画像权重（未授权 / 未开个性化 → 空 → 等价纯规则排序）
  → 四维归一 + 系数叠加 + 加权求和 → 分数降序、同分按商品号升序
  → 生成透明中文理由（信用 / 溯源 / 价格相对位置 / 好评率 / 画像依据）
  → 截断到请求条数 → 白名单字段收口 → 返回候选、是否不足、提示
```

**R-05 / C8「AI 只标记不决策」在此链路的落点**：

- 排序是**确定性规则函数**，不调用 LLM，不存在「模型决定给谁流量」。
- 画像只提供系数，且系数为 1 时与纯规则排序一致；因素码只影响四个可解释维度，码表外的码只进理由、不计分。
- 价格由候选源原样透出，任何权重都不改写价格；输出字段里没有付费置顶、竞价排名或虚假销量。
- 监管看板只读脱敏聚合，不读个体推荐明细。

失败与降级：

| 分支 | 行为 |
|---|---|
| 候选源不可用 | 按「取不到就是没有」处理，返回空候选并给出如实提示；不编造候选 |
| PROFILE 失败 | 画像权重为空，退化为纯规则排序；对话与推荐都不阻断 |
| 候选为 0 | `insufficient=true` + 固定话术；不自造数量阈值、不硬凑 |
| 强监管品类 | 追加「只做信息推荐与溯源核验，不替代行政许可」提示 |
| M1 数据边界 | 候选为演示数据，**不得对外宣称真实商品数据已接入**；真实 PROD 数据在 M2 |

### 6.4 澄清式导购链路

**入口**：`POST /assist/guide`。

- 无 `answers` 或全部为空 → 返回三条模板化追问（用途 / 预算 / 给谁用，均可跳过），不出候选，不臆断需求。
- 有 `answers` → 以用途与接收人拼关键词、预算取上限数字，复用 `Recommender` 收敛候选，输出不超过 5 条带理由的对比。
- 排序、达标条件、价格只读等不变量与 §6.3 完全一致，不重复实现第二套排序。
- 失败姿态：候选不足时仍返回对比列表（可能为空）与提示，不返回 5xx；画像失败退化为纯规则。

### 6.5 评价回流与异步任务链路

**入口**：`POST /assist/feedback`；异步侧由 RabbitMQ 消费者承接。

```text
评价提交
  → 校验 messageId 与 useful 类型（缺参 400 + 1001）
  → 归属校验（消息不存在或非本人 → 404 + 3006，先于长度校验，防探测）
  → 意见长度上限校验（超限 400 + 1003）
  → 意见脱敏后落 Redis（30 天 TTL）；库里没有原文字段
  → 落库成功后触发回流钩子：投递 MQ 消息（投递失败不回滚、不让用户看到 500）
  → 消费者只落一条**不含评价文本**的审计事件；知识库写入接口尚未提供
```

异步任务消费语义（细节以 `services/assist/docs/deployment.md` §3 为准）：

- 消费端按业务键查重，重复消息不重复执行；`prefetch` 有上限，避免单实例吃满。
- 重试由消息体 `attempts` 推进：不 nack 原消息，而是 ack 后重投 `attempts+1` 的副本，保证计数不丢；达到上限转 DLQ，毒消息直接 DLQ、不占重试额度。
- 未配置 RabbitMQ URL 时不启动消费者，服务仍可单进程运行；DLQ 告警属部署侧义务，当前仓库没有告警规则（§12 缺口）。

## 7. 接口契约

> 本章只列 **operation 清单与交付状态**，不复制请求/响应字段、示例与错误体。字段、枚举、示例与契约规模一律以 `services/assist/docs/openapi.yaml` 为准；契约里的公开 operation 全部在此逐条登记。

### 7.1 交付状态总览

本服务对外（经网关）的 operation 全部已实现并注册路由；不存在「契约有、代码无」的未交付 operation。需要区分的是**实现完成度**与**数据/联调完成度**：`recommend` 与 `guide` 的接口已交付，但 M1 的候选来自演示数据源，真实商品数据在 M2 接入（见 §14）。因此本章状态列写「已交付」，备注列写清数据边界，不用「已交付」掩盖数据缺口。

### 7.2 operation 台账

| # | operation | 用途 | 交付状态 | 备注 |
|---|---|---|---|---|
| 1 | `POST /assist/chat` | 助手对话；`stream=true` 走 SSE，否则 JSON 信封 | 已交付 | FAQ 命中不触达 LLM；LLM 失败回退 FAQ + 人工入口 |
| 2 | `DELETE /assist/session` | 清空当前账号的会话上下文 | 已交付 | 无会话时 404 + 3006；跨实例定位依赖 Redis 会话索引 |
| 3 | `POST /assist/navigate` | 意图 → 白名单页面跳转（含二次确认口径） | 已交付 | 未映射 3006、越权 2002；不对接外链 |
| 4 | `POST /assist/recommend` | 对话内商品推荐（透明理由、非竞价） | 已交付 | M1 候选为演示数据；真实商品数据 M2 |
| 5 | `POST /assist/guide` | 澄清式导购：追问 → 不超过 5 条对比 | 已交付 | 复用推荐排序；无 `answers` 时只返回追问 |
| 6 | `POST /assist/operate` | 一键代做：安全操作给跳转与高亮，其余给步骤卡 | 已交付 | 复用白名单；`params` 在 M1 不参与判定 |
| 7 | `GET /assist/quick-actions` | 按登录角色下发快捷操作卡 | 已交付 | 角色不可用不下发；死链校验后剔除 |
| 8 | `POST /assist/feedback` | 回答有用性评价 | 已交付 | 意见先脱敏后落库；回流只落审计事件 |

### 7.3 非契约端点（不进 `openapi.yaml` 的 `paths`）

以下端点属于运维 / 内部面，**不在公开契约内**，因此不列交付状态，也不应被前端调用：

| 端点 | 用途 | 访问控制 |
|---|---|---|
| `/assist/health`（GET） | 健康检查：会话存储与配置源探活，返回 `ok` / `degraded` | 无身份头要求；部署与网关就绪探针使用 |
| `/metrics`（GET） | Prometheus 文本格式的进程内计数器快照 | 运维专用，不写契约；网关不路由 |
| `/assist/internal/metrics`（GET） | 日聚合治理指标（意图命中率 / 跳转成功率 / 推荐采纳率 / 样本量） | 内部 Token（`X-Internal-Token`）；网关 `internal-paths` 命中即 404 + 3006 |

### 7.4 统一约定

- **信封**：成功为 `code=0` + `data` + `traceId` + `timestamp`；失败为业务码 + 消息 + `traceId`，HTTP 状态按错误类型映射。
- **错误码**：`1001` 参数缺失/格式错误（400）、`1003` 超出范围（400）、`2001` 未认证（401）、`2002` 越权（403）、`2004` 限流（429）、`3006` 对象不存在（404）、`4003` 大模型失败（502）、`5002` 依赖超时/不可用（503）、`5000` 内部错误（500）。
- **身份**：只信任网关注入的 `X-User-Id` / `X-User-Role` / `X-User-Mfa` / `X-User-Jti`；角色在服务入口统一小写归一（口径 P-57），归一后仍不认识的角色照样 2002，不当成消费者放行。
- **SSE 帧**：`event` 取 `token` / `action` / `done` / `error`，`data` 为 JSON；等待期发以冒号开头的注释帧保活；错误帧内 HTTP 状态保持 200，错误码在 `data.code`。
- **契约规模**：本文不写 operation 总数与契约版本号，任何规模问题以 `services/assist/docs/openapi.yaml` 为准；前端调用面以 `packages/api-client` 的生成产物为准。

## 8. 数据与存储

### 8.1 结论：不落业务库

ASSIST **不持有关系库**，没有 MySQL 表、没有分库分表、没有雪花 ID。持久化只有四种介质：独立 Redis、脱敏审计日志、Nacos 配置、RabbitMQ 队列。该结论的上游是 `services/assist/docs/er.md` §5.1–§5.2 与 §7.8；本文只复述结论与边界，不抄字段与键设计。

### 8.2 介质落位

| 数据 | 介质 | 生命周期 | 说明 |
|---|---|---|---|
| 会话上下文 | 独立 Redis（AOF） | 30 分钟滑动 TTL | 只存脱敏后文本；显式清空即删除 |
| 账号 → 最近会话索引 | 独立 Redis | 30 分钟 | 支持「不带 sessionId 的清空」与多轮指代定位 |
| 限流计数 | 独立 Redis 令牌桶（无 Redis 时为进程内固定窗口） | 滚动窗口 | 按账号，阈值与网关同档 |
| 治理指标日聚合 | 独立 Redis | 30 天 TTL | 只存 5 个聚合字段，无个体明细 |
| 评价记录 | 独立 Redis | 30 天 TTL | 意见已脱敏；消息登记与按日记录都带 TTL |
| 对话留痕 | 脱敏审计日志 | ≤30 天（R-06） | 保留期由日志采集与生命周期策略落实，见 §9.3 |
| 安全审计事件 | 应用 append-only 文件 → 日志 agent → WORM | 180 天 | 不含对话正文；当前实际写入：FAQ / 快捷卡配置校验与死链、评价回流（不含文本）、异步任务事件、异步内容安全抽检。同步对话的内容安全命中、限流、越权尚未写审计事件（§14 第 9 条） |
| 五族配置 | Nacos | 随版本发布 | 热更新、变更留痕 old/new；缺失时用内置基线 |
| 非交互任务 | RabbitMQ | 消息级 | 重试与 DLQ；不承载对话原文 |

Redis 键前缀、WORM 桶与队列名的细节以 `services/assist/docs/deployment.md` §1 / §3 / §5 / §6 为准，本文不复制。

### 8.3 一致性与事务边界

- **没有跨介质事务**。会话、指标、评价各自是单介质操作；不存在「Redis 写成功但日志写失败要回滚」的设计。
- **会话是读-改-写**。Redis 实现每次活动整条写回并重置 TTL；并发同会话请求可能后写覆盖先写，但会话是「最近上下文」而非账本，允许该语义。
- **评价先落库、再投递回流**。投递失败不回滚已落库记录，也不改变接口响应；重试由 MQ 与 `records()` 兜底。这是刻意的「主链路不被旁路失败拖垮」。
- **指标按 UTC 日切覆盖写**。同一日重复聚合即覆盖，不追加；多副本写同一日键是幂等的。
- **配置热更新按族整体替换**。同值推送不留痕；未知键忽略；不做深合并（否则「删掉一个意图」永远不生效）。

### 8.4 数据边界

- 不复制权威数据：信用分、溯源、实名、画像都来自上游，ASSIST 只读引用，不落自有存储。
- 不沉淀原文：用户输入原文只在内存活到脱敏完成，不进日志、不进 MQ 载荷、不进 Redis。
- 不出个体明细：对外只出日聚合比例与样本量；监管看板读到的也是聚合值。
- 表、字段、键设计与生命周期若有变更，先改 `services/assist/docs/er.md`，再回改本文结论。

## 9. 横切机制

本章是 ASSIST 的平台红线落点，按「鉴权 → 脱敏 → 日志保留 → 内容安全 → 限流 → 幂等 → 配置 → 错误与 trace → 缓存」排列。

### 9.1 鉴权与角色收口

- **入口唯一**：客户端不直连，身份只信任网关注入的四个头；客户端自带的同名头在网关入口即被剥离。
- **两段校验**：缺 `X-User-Id` → 401 + 2001；角色不在 `consumer / merchant / supplier / worker / regulator` 五值内 → 403 + 2002。角色大小写归一在服务入口做一次（口径 P-57），白名单不放宽。
- **内部接口**：`/assist/internal/*` 用 `X-Internal-Token` 校验，比较用常量时间；未配置或为空一律拒绝，不允许「空 Token 即放行」。
- **越权先于业务**：会话清空、导航、代做都先校验归属或角色，再执行业务动作；错误信息不区分「不存在」与「无权限」之外的额外细节。
- **不签发令牌**：ASSIST 不做登录、不刷新令牌、不解析 JWT；令牌生命周期归 ACC。

### 9.2 对话脱敏与数据不出域（R-06）

**脱敏发生在哪一层**：不在网关，也不在前端，而在 **service 编排层调用 core 组件** 的位置——

| 位置 | 做什么 | 证据 |
|---|---|---|
| `service/chat.py` | 调 LLM 与写会话之前先 `ctx.desensitizer.run(message)`；后续只用返回的 `text` | `handle_chat` 中 `sanitized` 变量贯穿会话与模型调用 |
| `service/feedback.py` | 评价意见先脱敏再构造记录，记录里没有原文字段 | `safe_comment` 写入 `FeedbackRecord` |
| `core/desensitize.py` | 正则 + 实体识别：身份证 → 银行卡 → 手机号 → 邮箱 → 姓名 → 地址 → 追加敏感词，逐类替换为占位符 | `Desensitizer.run` 的固定顺序 |
| `core/logging.py` | 二层兜底：敏感键（message / comment / text / content / phone / idcard / bankcard 等）的字符串值整值替换为 `***` | `SENSITIVE_KEYS` + `_masked` |

**为什么原文不出域**：

1. `DesensitizeResult` 刻意**没有 original 字段**，只有脱敏文本与命中计数——结果对象即使被打日志也不会带出原文。
2. LLM 只收到 `messages`（system + 历史 + 本轮脱敏文本），请求体没有用户标识、没有原文、没有工具调用；API Key 只从环境变量/KMS 注入，不入库不入日志。
3. 会话只写脱敏文本；MQ 回流消息不带评价文本；审计事件不带对话正文。
4. 出向只有服务端发起的 HTTPS 调用，浏览器/小程序不直连模型；不存在「前端拿密钥直连」的旁路。

**已知边界**：脱敏是文本层规则，不做身份证校验位算法与手机号归属地核实，形似即脱；地址识别宁可漏判无特征词的地址，也不把订单号误吞。外部内容安全通道默认关闭，开启后只送待检文本，不送身份信息。该边界不影响「原文不在本服务落盘」这条硬约束。

### 9.3 日志保留与 30 天期限（R-06）

平台红线要求「对话日志 ≤30 天」，本服务把它拆成**三档留痕**，每档的介质与期限不同：

| 档 | 内容 | 介质 | 期限 | 由谁保证 |
|---|---|---|---|---|
| ① 原文 | 用户输入原文 | 仅进程内存，存活到脱敏完成 | 不落盘 | 代码：`Desensitizer` 结果不含原文；结构测试禁止源码写文件 |
| ② 脱敏对话留痕 | 脱敏后的会话轮次、评价意见、指标聚合 | Redis（会话/评价/指标）+ 业务 JSON 日志 | 会话 30 分钟；评价与指标 30 天；业务日志 ≤30 天 | 代码保证 Redis TTL 与日志脱敏；**日志 30 天保留由部署侧日志采集与生命周期策略落实** |
| ③ 安全审计事件 | 异步内容安全抽检、FAQ / 快捷卡配置校验、评价回流、任务事件 | 独立审计通道 → append-only 文件 → WORM | 180 天 | 代码保证分通道与不含正文；WORM 保留由部署侧对象锁落实。同步链路的内容安全命中、限流、越权尚未落此通道（§14 第 9 条） |

**必须说清的两件事**：

1. **代码里没有日志文件清理器**。`core/logging.py` 只负责格式、脱敏与分通道；它不按天切割、不删除旧日志。业务日志的「≤30 天」是**部署侧承诺**（采集、轮转、生命周期），仓库内没有可执行的清理实现。因此本项在 §12 登记为「保留期依赖外部策略」，并在 §14 列为待收口项。
2. **代码能自证的是别的三件事**：原文不进结果对象；敏感键在日志行里被替换为 `***`；Redis 上的评价与指标键带 30 天 TTL。结构测试 `tests/structural/test_compliance.py` 对这三件事有可执行断言（不写用例数）。

**期限口径的统一来源**：会话 TTL 1800 秒、指标窗口 30 天、评价 TTL 30 天、审计 180 天，分别落在 `core/session.py`、`core/metrics.py`、`core/feedback_store.py` 与 `deployment.md` §5。任何一处改动都要同步 `er.md` §5.6 与本文，不允许只改代码。

### 9.4 内容安全与「AI 只标记不决策」

- **双闸**：本地词表始终生效；外部通道是可选第二闸，开启后故障只降级为本地词表，不阻断普通问答。
- **未成年加严**：`minor=true` 全量加严；年龄未知时只对敏感品类（娱乐 / 网吧 / 医美 / 酒类）加严，其余照常。年龄标识来自 PROFILE，ASSIST 不新增实名字段。
- **拦截即撤动作**：命中后回答替换为固定话术、引用清空、动作卡不生成；被拦截的内容不会附带跳转或代做入口。
- **只标记不决策**：意图分类只输出标签；没有 LangChain 自由工具、没有函数调用、没有「模型自己下单/改价/放行」的路径。推荐排序是确定性规则函数；内容安全是词表匹配；两者都不把决策权交给模型。
- **词库治理**：本地词库随包发布，生产由配置覆盖；分类、匹配口径、维护与发布会签见 `services/assist/docs/content-safety-lexicon.md`。

### 9.5 限流

- **双层**：网关 AI 档与服务内限流同阈值（按账号，滚动窗口）；服务层拒绝返回 429 + 2004，并在日志里标明是哪一层拒的。
- **实现**：有 Redis 时用令牌桶（Lua 脚本保证原子），无 Redis 时退化为进程内固定窗口（仅单机语义）。
- **范围**：对话、推荐、导购共用同一账号额度；导航与快捷卡不额外限流。
- **失败姿态**：Redis 不可用时按本地窗口继续判定，不因限流组件故障把请求全部放行或全部拒绝。

### 9.6 幂等

| 场景 | 幂等键 | 语义 |
|---|---|---|
| 异步任务消费 | 消息业务键（消息号 / 会话号） | 重复投递不重复执行；重试用 `attempts` 推进，不靠 nack 重投 |
| 评价提交 | `messageId` + 账号归属 | 同一消息可多次评价，但每次都要过归属校验；不做「一人一评」去重 |
| 指标日聚合 | UTC 日期 | 同日覆盖写，多副本重复聚合结果一致 |
| 配置热更新 | 配置族 | 同值推送不留痕；整族替换，重复应用结果一致 |
| 会话清空 | 账号最近会话 | 已清空再清空返回 3006，不产生副作用 |

### 9.7 配置热更新与灰度

- 五族配置由 Nacos 下发，服务端按固定间隔轮询；首次启动先拉一次，失败保留上一版，进程内始终有内置基线兜底。
- 一次推送按**族**整体替换，不做深合并；未知键忽略；同值不留痕。
- 变更留痕记录 old/new 并进入审计通道；配置缺失/坏 JSON 不抛 500，保留上一版。
- 热更新后重建 FAQ、意图分类器与快捷卡解析器，并重跑一次死链校验；白名单与推荐权重每次请求现读，无需重建。

### 9.8 统一信封、错误码与 traceId

- 所有 HTTP 响应走统一信封；异常处理器把 `AssistError`、参数校验错误与未捕获异常分别映射为业务码，未捕获异常只回 `5000`，不泄露堆栈。
- `traceId` 从 `X-Trace-Id` 复用（合法则沿用，否则新建 16 位 hex），写入响应头与每一行日志；出向调用透传同一 traceId，便于跨服务串联。
- 日志固定四字段 `ts / level / event / traceId`，其余业务字段按登记顺序追加；时间统一 UTC ISO8601，避免多时区排障歧义。

### 9.9 缓存

- **没有独立业务缓存层**。五族配置在进程内保存当前版本（深拷贝交还调用方），热更新整体替换；FAQ 规则随配置重建，不做二级缓存。
- Redis 的键都带 TTL 或滚动窗口：会话 30 分钟、评价与指标 30 天、限流窗口按配置。没有「永不过期」的键。
- 缓存击穿/雪崩不在本服务的设计面上：配置读取是内存操作，Redis 键按账号或按日分散，没有热点大键。
- 缓存一致性靠「单一写入口」：会话只经 `SessionStore` 写、配置只经 `ConfigStore.reload` 写，其他模块拿不到可变引用。

## 10. 非功能与容量

### 10.1 时间与数量约束（配置或代码常量）

| 项 | 取值 | 落点 |
|---|---|---|
| 会话空闲 TTL | 30 分钟（1800 秒） | `core/session.py::SESSION_TTL_SECONDS` |
| 会话保留轮次 | 最近 20 条（user + assistant 合计） | `core/session.py::MAX_TURNS` |
| 送入模型的历史 | 最近 10 轮 | `service/chat.py::MAX_HISTORY_TURNS` |
| 模型调用超时 | 由 `ASSIST_LLM_TIMEOUT_SECONDS` 指定，代码缺省 3 秒 | `core/config.py`、`provider/deepseek.py` |
| 出向 HTTP 缺省超时 | 3 秒 | `core/http.py::DEFAULT_TIMEOUT_SECONDS` |
| SSE 心跳间隔 | 缺省 10 秒（可注入） | `api/deps.py::heartbeat_seconds` |
| SSE token 分片 | 整段回答按 3 片下发 | `api/chat.py` |
| 推荐对比上限 | 5 条 | `service/guide.py::MAX_COMPARISONS` |
| 评价意见长度 | 上限 500 字 | `service/feedback.py::MAX_COMMENT_LENGTH` |
| 单账号限流 | 与网关 AI 档同阈值（缺省 10 次 / 60 秒） | `core/config.py` |
| 异步消费并发 | `prefetch` 上限，见部署文档 | `queue/rabbitmq.py` |

### 10.2 并发模型

- **单进程 asyncio**：FastAPI + uvicorn 单 worker，业务链路以 `async` 为主；CPU 型工作只有规则排序与词表匹配，均为请求内小计算。
- **横向扩展靠副本 + 共享介质**：会话、账号索引、限流、指标、评价都在独立 Redis 上；多副本共用同一实例即可保持一致语义。计数器的多副本聚合由 Redis Hash 承担。
- **后台件**：Nacos 轮询、RabbitMQ 消费、日聚合调度在 `run.py` 的启动路径启停；测试装配不启动线程，避免「导入即建连接」。
- **舱壁**：ASSIST 是独立进程，与主站 JVM 资源隔离；AI 队列与非交互任务队列和资金链路物理隔离（队列规划见 `er.md` §5.3）。

### 10.3 可用性与降级

| 依赖故障 | 用户可见结果 |
|---|---|
| LLM 不可用 / 超时 | 对话回退 FAQ 规则库 + 人工入口（4003）；FAQ 命中时完全不受影响 |
| PROFILE 不可用 | 按无画像处理：权重为空、未成年标识缺省；对话与推荐继续 |
| Redis 不可用 | 已配置时相关读写报错，健康检查 `degraded`；未配置时用进程内实现（仅单机） |
| Nacos 不可用 | 保留上一版配置；首次启动用内置基线 |
| RabbitMQ 不可用 | 对话与推荐不受影响；评价回流投递失败只记日志 |
| 内容安全外部通道故障 | 降级为本地词表，普通问答不阻断 |

健康检查的口径：会话存储与配置源都可读为 `ok`，任一不可用为 `degraded`（HTTP 仍 200，由探针读 `data.status`）。审计通道可写性目前**未**纳入健康判定，见 §12 缺口。

### 10.4 性能与容量结论

- **实测数字：待补充**。仓库内没有 ASSIST 链路的压测报告；`tests/perf/test_load_smoke.py` 是本机并发冒烟，不构成容量结论。
- **规划目标不是实测值**：产品基线（AI 类同步 P95 等）见 `services/assist/docs/README.md` §4.1 与 `BASELINE.md`；本文不把目标值写成现状。
- **可确定的定性结论**：FAQ 命中路径不触达模型，是低成本兜底；SSE 先开流可避免网关空闲超时；限流在网关与服务双层生效；推荐是纯内存排序，不引入额外 IO。
- 容量标定（副本数、Redis 规格、队列积压阈值）待压测与试运行，登记在 §14 与 `er.md` §5.7。

## 11. 配置与部署

### 11.1 配置来源

| 类别 | 来源 | 本文写法 |
|---|---|---|
| 进程参数 | 环境变量（`ASSIST_*`） | 只列键名与作用，值以 `docs/联调口径/env.md` 与 `services/assist/.env.example` 为准 |
| 业务配置 | Nacos 五族键 | 只列族名与影响面，内容以 `README.md` §4.3 与 `deployment.md` §4 为准 |
| 密钥 | KMS / 环境变量注入 | 不入库、不入日志、不写 Nacos；本文不出现任何密钥值 |
| 端口 | `ASSIST_PORT`（E-09 登记为 8082） | 代码缺省 8000 仅用于本地直调；部署必须显式设为登记值，否则网关路由指向空端口，表现为 503 + 5002 |

五族业务配置：`assist.route.whitelist`（白名单路由）、`assist.quick-actions`（快捷卡）、`assist.faq.rules`（FAQ 规则库）、`assist.recommend.weights`（推荐权重与阈值）、`assist.switches`（降级与护栏开关）。改哪一族影响哪条链路，见 `README.md` §4.3 的「变更影响」列。

### 11.2 启动依赖与顺序

```text
python -m assist.run
  → load_settings（非法值回退缺省，不因一个坏阈值启动失败）
  → configure_logging（先于装配，保证装配日志可见；审计通道独立）
  → build_context（Redis / Nacos / MQ / LLM / PROFILE 全部可缺省）
  → start_background（Redis 计数器 → Nacos 监听 → MQ 消费 → 日聚合调度）
  → uvicorn.run(log_config=None)（避免与自有 JSON handler 双份日志）
```

- Redis 未配置：会话、限流、指标、评价退化为进程内实现，仅单机可用。
- Nacos 未启用：使用内置基线；启用后首次拉取失败也不阻断启动。
- RabbitMQ 未配置：不启动消费者，服务仍可处理同步请求。
- LLM Key 为空：使用替身实现，便于本机与 CI 无外网运行。
- PROFILE 地址为空：使用替身，**不能算已联调**（口径 E-36）。

### 11.3 部署形态

- 独立部署单元、独立进程，与主站 Java 服务资源隔离；同 monorepo，但与 AICORE 同构为 Python 侧两个进程。
- 生产入口固定为 `python -m assist.run`；容器/发布系统只注入环境变量与挂载审计路径。
- 健康探针读 `/assist/health` 的 `data.status`；就绪判定还应结合网关路由与端口（见 `deployment.md` §8）。

### 11.4 外部依赖口径（只给结论 + 引用）

| 组件 | 结论 | 细节出处 |
|---|---|---|
| RabbitMQ | 单节点、独立 vhost、独立队列与 DLQ；重试按 `attempts` 推进，超限进 DLQ | `services/assist/docs/deployment.md` §3 |
| Nacos | 命名空间 `assist`、独立 group、开鉴权、按间隔轮询、变更留痕 | 同文件 §4 |
| 审计 WORM | 应用写 append-only 文件 → 日志 agent → 对象锁；保留 180 天；不含对话正文 | 同文件 §5 |
| Redis | 独立实例（不与主站共用）、AOF、独立持久卷；键按业务前缀隔离 | 同文件 §6 |
| 本地开发 | Docker Compose 形态的 Redis / RabbitMQ / Nacos | 同文件 §7 |

**不要在本服务文档里维护第二套部署参数**：队列参数、桶策略、证书路径与生命周期策略的变更只改 `deployment.md`，本文只在结论变化时同步一句。

## 12. 可观测与运维

### 12.1 日志

- **格式**：单行 JSON，固定四字段 `ts / level / event / traceId`，其余字段为结构化业务字段；时间 UTC ISO8601。
- **脱敏**：敏感键整值替换为 `***`；日志行不出现手机号、身份证、银行卡、姓名、地址、消息正文与评价正文。
- **分通道**：业务日志与安全审计日志是两个 logger、两个 handler，审计通道不向业务通道传播。
- **输出**：业务日志到 stdout；审计日志到 `ASSIST_AUDIT_LOG_PATH`（生产指向 WORM 挂载点），未配置时到 stderr。
- **缺口**：代码不做日志轮转与 30 天清理；保留期由部署侧采集与生命周期策略保证（§9.3）。

### 12.2 Trace

- 入向复用合法 `X-Trace-Id`，否则新建 16 位 hex；响应头回写同一值。
- 同一请求的 API 日志与出向调用日志共享 traceId，可按 traceId 串联一次对话的取数、模型调用与错误。
- **缺口**：未接入 OpenTelemetry / SkyWalking 导出，没有 span、没有调用链拓扑；traceId 只在本服务日志内可查（README §4.2 亦承认「导出待接」）。

### 12.3 指标

**指标采集组件：缺失**。`pyproject.toml` 未引入 prometheus-client、OpenTelemetry 或其他指标 SDK，仓库内没有采集 agent 配置、没有面板定义、没有告警规则。当前替代手段有三项：

| 手段 | 内容 | 访问方式 | 局限 |
|---|---|---|---|
| 自研文本端点 | 进程内计数器快照，Prometheus 文本格式（`assist_*` 计数器） | `/metrics`（GET，运维专用，不写契约） | 只是计数器，无直方图/分位数；进程重启归零（生产由 Redis 计数器替换后按日分桶） |
| 日聚合指标 | 意图命中率 / 跳转成功率 / 推荐采纳率 / 样本量，按 UTC 日聚合，只出脱敏聚合 | `/assist/internal/metrics`（GET，内部 Token） | 只有日粒度；依赖日聚合调度与 Redis 30 天 TTL |
| 健康检查 | 会话存储与配置源探活，`ok` / `degraded` | `/assist/health`（GET） | 不覆盖 LLM、MQ、审计通道可写性 |

**明确不写的东西**：没有「监控面板」「告警规则」「P99 曲线」「QPS 看板」可写；任何此类描述都是虚构。业务侧目前靠日志 + traceId + 日聚合指标排障。

### 12.4 运维排障路径

1. **先看健康**：`/assist/health` 的 `dependencies.sessions` / `dependencies.config`；`degraded` 时优先查 Redis 与 Nacos。
2. **再按 traceId 查日志**：网关响应头拿 `X-Trace-Id`，在业务日志中过滤该值，按 `event` 看链路停在哪一步（脱敏、意图、模型、内容安全、动作卡）。
3. **按错误码定位**：

| 现象 | 可能原因 | 处置 |
|---|---|---|
| 503 + 5002 | 网关指向的端口无服务（常见于未设 8082） | 核对 `ASSIST_PORT` 与网关路由 |
| 401 + 2001 | 缺 `X-User-Id` 或内部 Token 不匹配 | 核对网关身份头与 `ASSIST_INTERNAL_TOKEN` 两侧同值 |
| 403 + 2002 | 角色不在五值内或越权页面 | 核对角色大小写归一（P-57）与白名单 `roles` |
| 429 + 2004 | 服务层或网关限流 | 核对账号额度与两层阈值 |
| 404 + 3006 | 意图未映射 / 会话不存在 / 消息不存在 | 核对白名单条目与 `sessionId` / `messageId` |
| 502 + 4003 | LLM 失败或超时 | 看 LLM 日志与超时配置；确认 FAQ 兜底是否命中 |
| 对话有回答但无动作卡 | 内容安全拦截或意图未映射 | 看业务日志的拦截与意图字段；同步拦截目前不单独写审计事件（§14 第 9 条） |
| 审计文件无新增 | `ASSIST_AUDIT_LOG_PATH` 不可写或未配置 | 当前不会自动告警，需人工抽查（缺口） |

4. **MQ 积压**：看队列深度与 DLQ；毒消息直接进 DLQ，重试超限也进 DLQ，按消息业务键排查幂等与下游。

### 12.5 可观测缺口登记

| 缺口 | 影响 | 当前替代 | 去向 |
|---|---|---|---|
| 无指标 SDK / 无采集 agent | 没有标准指标管道与直方图 | 自研文本端点 + Redis 日聚合 | §14 第 3 条 |
| 无面板 | 无法可视化趋势 | 读日聚合接口 | §14 第 3 条 |
| 无告警规则 | 故障靠用户或巡检发现 | 健康探针 + 日志检索 | §14 第 3 条 |
| 无 OTel / 调用链导出 | 跨服务定位靠 traceId 手工串 | traceId 透传 | §14 第 3 条 |
| 审计写失败不告警 | 合规留痕可能静默中断 | 人工抽查审计文件 | §14 第 7 条 |
| 日志 30 天保留无代码清理 | 保留期依赖部署策略 | 采集侧生命周期 | §14 第 4 条 |
| 同步红线事件未写审计通道 | 内容安全命中 / 限流 / 越权在业务日志可见，但不在 WORM 审计中 | 业务 JSON 日志 + traceId | §14 第 9 条 |

## 13. 测试与验收

### 13.1 测试分层

| 层 | 目录 | 覆盖的范围结论 |
|---|---|---|
| 单元 | `tests/unit` | 脱敏规则、内容安全、FAQ 装载与校验、排序与推荐、导购、导航与代做、配置与热更新、日志脱敏、错误码、HTTP 客户端 |
| 接口 | `tests/api` | 对话 JSON/SSE、动作卡、多轮指代、会话与评价、健康、网关身份、SSE 等待期心跳、配置热更新 |
| 契约 | `tests/contract` | 以 `docs/openapi.yaml` 为源校验路由与 schema 的一致性；依赖 `pyyaml` |
| 集成 | `tests/integration` | 双实例限流、Redis 会话/指标、跨实例会话清空、RabbitMQ 消费、Nacos 实连（无外部依赖时按条件跳过） |
| 结构 | `tests/structural` | 分层依赖（AST）与 R-06 硬不变量（敏感键、TTL、分通道、禁止写文件、聚合字段集合） |
| 性能 | `tests/perf` | 本机并发冒烟，**不是压测报告**，不产出容量结论 |

### 13.2 覆盖范围结论

- **规则与编排的主路径有测试**：脱敏前置、FAQ 优先、内容安全拦截后替换、白名单越权与未映射、推荐达标过滤与透明理由、导购追问与对比、评价归属校验。
- **结构性约束有可执行断言**：分层方向、敏感键覆盖、会话 TTL、指标窗口、审计通道独立、源码无落盘写调用、日聚合字段集合。
- **外部依赖的真机联调不完整**：ACC / CRED / TRACE / TICKET 未接线，PROFILE 默认替身、真实联调需显式配置；RabbitMQ、Nacos、Redis 的集成用例在无外部环境时按条件跳过。
- **不写用例数**：数量与通过率以测试报告与 `BASELINE.md` 为准，本文不复述。

### 13.3 验收口径

| 验收项 | 证据 | 状态 |
|---|---|---|
| AC-M1.6 智能助手跑通 | `services/assist/docs/acceptance-m1.md` 的用例映射 | 已交付（推荐以演示数据演示） |
| AC-C6 对话数据合规 | 同文件 + `tests/structural/test_compliance.py` | 代码侧断言通过；日志 30 天保留依赖部署策略 |
| M1 未闭环项 | 同文件第三节 | 真实商品数据未接入、Apifox 产物待重生成、网关 5 秒超时语义待外部答复、白名单真实 `route` 待前端路由表落地 |
| 压测 | 无 | 待补充 |

### 13.4 复核命令

| 目的 | 命令 | 预期 |
|---|---|---|
| 全量测试 | `services/assist/.venv/Scripts/python -m pytest -q`（工作目录 `services/assist`） | 退出码 0；干净环境需先装 `dev` extras（含 `pyyaml`，见 `BASELINE.md` 红项 R-2） |
| 结构不变量 | `services/assist/.venv/Scripts/python -m pytest tests/structural -q` | 退出码 0 |
| 契约测试 | `services/assist/.venv/Scripts/python -m pytest tests/contract -q` | 退出码 0（缺 `pyyaml` 会收集失败，属已知依赖缺口） |
| 本机并发冒烟 | `services/assist/.venv/Scripts/python -m pytest tests/perf -q` | 退出码 0；结果不作为容量结论 |

## 14. 技术债与演进

按「影响面 × 是否阻断合规」排序；每条都给出证据与去向，不写空泛的「后续优化」。

### 14.1 SSE 是「形态流式」，不是「生成流式」

- **现状**：`api/chat.py` 先等待 `handle_chat` 完成（含 LLM 调用），再把整段回答按 3 片发 `token` 帧。首个字节靠「先开流 + 心跳」保证，但用户看到的增量不是模型逐 token 产出。
- **影响**：长回答的首字延迟仍等于整段生成时间；前端无法做真正的打字机中断。
- **去向**：接入模型流式接口后，把 `_stream_while_waiting` 改为边生成边转发；帧格式不变，前端无需改契约。

### 14.2 外部取数端口未接线，推荐使用演示数据

- **现状**：`port/acc.py`、`port/cred.py`、`port/trace_data.py`、`port/ticket.py` 有 HTTP 适配器，但 `build_context()` 未实例化，也没有对应环境变量；推荐候选来自 `provider/mock_catalog.py`。
- **影响**：信用分、溯源完整度、商品主数据都不是真实值；`recommend` / `guide` 的接口可用但数据不可对外宣称真实。
- **去向**：M2 接入 PROD 商品与 CRED / TRACE 内部读；接线时只改组合根与配置，不改 service 与契约。验收时必须显式断言「真实数据源已启用」，不能靠 200 响应判绿。

### 14.3 指标能力只有自研端点

- **现状**：无 prometheus-client / OTel，无采集 agent、面板与告警；`/metrics` 是手写文本端点，`/assist/internal/metrics` 是日聚合读口。
- **影响**：没有标准指标管道、没有分位数、没有故障告警；容量与 SLO 无法用指标证明。
- **去向**：先接标准指标 SDK 与采集，再补面板与告警；在接入前，§12 的「指标缺失」保持如实登记，不得写成已有能力。

### 14.4 日志 30 天保留没有代码内实现

- **现状**：代码只做脱敏、分通道与 Redis TTL；业务日志的轮转与 30 天清理依赖部署侧采集与生命周期策略。
- **影响**：若部署侧策略缺失或配置错误，日志可能超期留存，直接触碰 R-06；仓库内没有任何检查能发现这一点。
- **去向**：把「日志保留 ≤30 天」纳入部署验收清单（采集侧保留策略可核验），或在采集侧加可执行的保留断言；本文与 `er.md` §5.6 只描述事实，不假装代码已保证。

### 14.5 `.importlinter` 只有两条契约，且 `api → provider` 未被禁止

- **现状**：14 号规范 §3.3 的参照按服务各异（aicore 4 条 / assist 2 条），本服务以 `.importlinter` 实际 2 条为准；实际文件是「layers + service 禁 provider」两条，`api/deps.py` 直接 import provider，`provider` / `queue` 不在分层清单内。
- **影响**：组合根之外的代码若模仿 `api → provider`，契约不会报红；分层守卫弱于规范表述。
- **去向**：补 `api` 禁止直连 `provider` 的契约（组合根可显式豁免或用 `provider` 工厂隔离），并把 `queue` 的依赖方向写进契约或注释；同批更新本节与 `.importlinter`。

### 14.6 评价回流只到审计事件，知识库写入未实现

- **现状**：评价落 Redis 后投递 MQ，消费者只落一条不含评价文本的审计事件；知识库写入接口待运营提供。
- **影响**：评价数据没有闭环到 FAQ 迭代，「有用/没用」目前只用于指标分子。
- **去向**：运营提供知识库写入接口后，在消费者侧新增 handler；在此之前不得宣称「评价已驱动知识库迭代」。

### 14.7 审计通道可写性未纳入健康判定

- **现状**：`/assist/health` 只探会话与配置；审计文件不可写时仍返回 `ok`。
- **影响**：合规留痕可能静默中断，探针发现不了。
- **去向**：把审计 sink 可写性纳入 `degraded` 判定（`deployment.md` §5 已建议）；上线前至少加一条人工抽查。

### 14.8 其他待收口项

| 项 | 现状 | 去向 |
|---|---|---|
| 内部指标端点不在公开契约 `paths` | 位于 `x-external-interfaces`，前端不可调用 | 保持现状；若 DASH 需要正式契约，另开变更 |
| 导购的 `role` 参数未参与判定 | `Guide.guide` 接收 `role` 但未用于加严 | 未成年加严接入导购时使用，或在注释中明确保留原因 |
| Apifox 产物未重生成 | 阻塞于本机无生成脚本（E-11） | 由契约维护方在具备脚本的环境重生成，禁止手改 |
| 容量标定缺失 | 无压测报告 | 压测后回填 §10.4 与 `er.md` §5.7 |

### 14.9 同步链路的红线事件尚未落审计通道

- **现状**：审计通道目前只在异步内容安全抽检、FAQ / 快捷卡配置校验、评价回流与任务事件上使用；同步对话里的内容安全命中、限流（429 + 2004）、越权（2002）只进业务 JSON 日志，**没有**写 WORM 审计事件。配置变更的留痕保存在 `ConfigStore.changes()` 的内存列表里，也没有落到审计通道。
- **影响**：R-06 的「安全审计事件走 WORM」在同步链路上只完成了一半——日志里查得到，审计介质里查不到；配置变更留痕随进程重启丢失。
- **去向**：在内容安全拦截、限流拒绝、越权拒绝与配置热更新四处各补一条审计事件（字段与现有审计行一致、不含正文），并把 `ConfigStore.changes()` 的变更写入审计通道；完成后同步删除本节与 §12.5 对应行。

## 15. 附录

### 15.1 术语表

| 术语 | 含义 |
|---|---|
| ASSIST | 助手服务，本文档描述的对象；三端侧边栏的 Python 后端 |
| SSE | Server-Sent Events；本服务用 `text/event-stream` 下发 `token` / `action` / `done` / `error` 帧 |
| 脱敏 | 把身份证、银行卡、手机号、邮箱、姓名、地址等替换为占位符；本服务在写会话与调模型之前执行 |
| 数据不出域 | 用户原文不落任何持久化介质，模型调用只发脱敏文本，密钥只在服务端 |
| R-06 | 平台红线：对话脱敏、不出域、不沉淀原文、日志 ≤30 天、内容安全 |
| R-05 / C8 | 平台红线：AI 只标记不决策；不开放自由工具 / 函数调用 |
| 白名单路由 | 意图键 → 平台内页面路径的配置表；代码不硬编码路径，不对接外链 |
| 二次确认 | 跳转前由前端弹出确认；服务端下发 `needConfirm` 与确认文案 |
| 达标候选 | 在售 + 溯源完整 + 信用分 ≥ 阈值的候选；三者缺一不可 |
| 画像系数 | PROFILE 返回的因素权重；乘在四个可解释维度上，1 为中性 |
| 非竞价 | 排序不接受付费影响；没有付费置顶、没有因画像改价 |
| 留痕三档 | 原文不落盘 / 脱敏文本 ≤30 天 / 安全审计 180 天且不含正文 |
| WORM | Write Once Read Many；审计事件的不可篡改留存介质 |
| DLQ | 死信队列；重试超限或毒消息的落点 |
| 降级 | 依赖不可用时回退到可用路径（FAQ、空画像、本地词表、内置配置） |
| 内部 Token | 服务间内部接口的共享凭证，经 `X-Internal-Token` 传递 |

### 15.2 自检命令

以下命令均在仓库根目录 `D:\minsheng` 执行（标注工作目录的除外）。Windows PowerShell 5.1 读取中文文件请带 `-Encoding utf8`。

| 校验目的 | 命令 | 预期结果 |
|---|---|---|
| 技术文档门禁（章节完整性、裁剪标记、自检脚本路径、operation 路径可解析） | `node scripts/check-service-tech-docs.mjs` | 退出码 0；输出含 `assist` 的通过行：`assist(进程型): 章节 15/15 · 自检命令 4/4 · 路径引用 13/13` |
| 同上，机器可读 | `node scripts/check-service-tech-docs.mjs --json` | 退出码 0；JSON 内本服务无 `problems`，`summary.delivered` 为 10、`undeliveredServices` 为空数组 |
| `E-` / `P-` / `C-` 编号有效性（全仓 `.md` 扫描） | `node scripts/check-doc-consistency.mjs` | 退出码 0，PASS 计数含本文件 |
| 契约与文档状态一致性 | `node scripts/check-doc-contract-status.mjs` | 退出码 0 |
| 契约 ↔ 产物漂移（只报告） | `node scripts/check-contract-drift.mjs --report` | 退出码 0，已知落后项逐条打印 |
| 本文 H2 数应为 15 | `(Select-String -Path 'services/assist/docs/tech.md' -Pattern '^## ' -Encoding utf8).Count` | `15` |
| 不得出现版本号字面量（用通用版本号正则，不写死具体版本号——写死会随契约升版退化成恒真断言） | `(Select-String -Path 'services/assist/docs/tech.md' -Pattern 'v?\d+\.\d+\.\d+' -Encoding utf8).Count` | `0` |
| 脱敏与日志期限成节 | `(Select-String -Path 'services/assist/docs/tech.md' -Pattern '脱敏|30 天' -Encoding utf8).Count` | 大于 0，且 §9.2 / §9.3 各有小节标题 |
| 分层结构测试 | `services/assist/.venv/Scripts/python -m pytest tests/structural/test_layering.py -q` | 退出码 0（工作目录 `services/assist`） |
| 合规结构断言 | `services/assist/.venv/Scripts/python -m pytest tests/structural/test_compliance.py -q` | 退出码 0（工作目录 `services/assist`） |
| 契约与实现逐条一致（校验 `openapi.yaml` 的每条 operation 都有实现落点，反之实现也不越出契约） | `python -m pytest tests/contract -q` | 退出码 0，`passed`（工作目录 `services/assist`） |

#### 人工核对（契约与库表一致性）

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 表数量与表名 | `services/assist/docs/er.md` 实体清单 | 逐表一一对应，无增无减 |
| 分片键与分表策略 | `services/assist/docs/er.md` 的存储落位方案（分库分表视角：不落业务库）节 | 分片键与「哪些表按月」结论一致 |
| 事务边界与幂等键 | `services/assist/docs/er.md` 的关键设计约定节 + 本文件对应章 | 表述互相引用且无矛盾 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### 15.3 本文的维护规则

1. 事实层数字与字段改动，先改唯一出处（契约 / `er.md` / `env.md` / `BASELINE.md`），再回改本文的结论句；不得为迁就本文改出处。
2. 章节名与顺序不得改动；确需改动时同批更新 `docs/standards/14-服务技术文档规范.md` §二、门禁脚本常量与全部已交付文档的 H2，否则门禁会假绿或误伤。
3. 能力新增或缺口收口后，同步修改 §12 缺口登记与 §14 技术债；已收口条目删除，不留「历史台账」。
4. 每次交付前重跑 §15.2 的命令，把退出码作为文档可信度的一部分，而不是口头声明。