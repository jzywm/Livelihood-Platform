# AI 能力中心服务（aicore）技术文档

> 本文件只承载「代码结构 / 关键链路 / 横切机制 / 非功能 / 运维 / 技术债」这一层判断，事实层一律引用。
> 章节骨架与写作口径的唯一来源是 `docs/standards/14-服务技术文档规范.md`；本服务的补位文档（`README.md` / `er.md` / `openapi.yaml`）不因本文件而失效，也不被本文件替代。

## 1. 文档元信息

### 1.1 服务标识与文档状态

| 项 | 内容 |
|---|---|
| 服务码 | `aicore`（AI 能力中心服务，模块 K，K-01~K-06） |
| 进程形态 | 独立 Python 进程（Python 3.12 + FastAPI + Starlette），不是 JVM 服务 |
| 文档状态 | 已成稿；交付登记状态以 `docs/技术文档索引.md` 为准（随代码变更持续核对；与源码冲突时以源码为准，与契约冲突时以 `openapi.yaml` 为准） |
| 骨架类型 | 按 14 号规范 §3.3 的「Python」竖：**全章齐备**，第 4 章用 `.importlinter` 四条契约替代 Java 侧的 G-01…G-18 |
| 服务码一致性 | 本文件一级标题含服务码 `aicore`，与服务目录 `services/aicore/` 同名 |

### 1.2 唯一出处表（六行）

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | `services/aicore/docs/openapi.yaml` |
| 库表 | `services/aicore/docs/er.md` |
| 服务定位与边界 | `services/aicore/docs/README.md` |
| 端口与环境变量 | `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

正文与本表是**单向依赖**：本文件只引用表内出处，不反向定义事实。契约的版本、规模、字段与错误码一律以 `services/aicore/docs/openapi.yaml` 为准；表名、列、索引与分表规则一律以 `services/aicore/docs/er.md` 为准。本文件因此**刻意不写**：契约版本号、operation 的规模数字、测试用例的数量、任何表结构或字段类型。

### 1.3 被裁剪章节汇总

**本文件没有被裁剪的章节**——本服务是 Python 进程，且自持独立库 `aicore`，14 章全部有实体内容。为避免读者按 Java 服务的读法误读，另有两处**换口径而非裁剪**，在此显式声明：

| 位置 | 处理 | 原因 | 替代读法 |
|---|---|---|---|
| 第 4 章 代码结构与分层 | 不套 Java 六包（`controller / application / domain / infrastructure / repository / pojo`）与 G-01…G-18，改以 `services/aicore/.importlinter` 的四条 `forbidden` 契约叙述 | 本服务是非 Java 进程，没有 Spring 分层注解与包扫描，G-01…G-18 的判据在这里无落点 | 见 §4.2 逐条读四条契约；校验用 `lint-imports`（§4.5） |
| 第 7 章 接口契约 | 除契约 `paths:` 下的前端 operation 外，**增列**服务端间接口小节 | 本服务有 3 条不经网关的内部接口，它们登记在契约的 `x-external-interfaces` 而非 `paths:`；不列会让「已交付」结论失真 | 见 §7.4；可解析性判据只认 `paths:`（§附录 B 已注明该边界） |

另有两章按服务现状**如实登记缺口**，不属于裁剪：第 12 章写「指标缺失」（本服务未引入指标组件），第 10 章写「容量结论待补充」（仓库内无本服务实测压测记录）。

### 1.4 本文的出现约定

- 「已交付」= 源码里存在可执行的路由与实现（可用启动后的 `/openapi.json` 复核）；「未交付」= 契约已定、源码无实现。
- 链路编号（如 S1 / C-1）只在本文件内自用，不构成第二套编号来源；跨服务编号仍是 `docs/联调口径/` 的 `E-` / `P-` / `C-`。
- 所有 `METHOD /服务/路径` 形式的引用都能在 `services/aicore/docs/openapi.yaml` 的顶层 `paths:` 解析；`x-external-interfaces` 里的路径不写成方法连写形式（§7.4 有说明）。

## 2. 服务定位与边界

### 2.1 负责什么

本服务是平台的 **AI 网关底座 + 视觉合规审核 + 证照 OCR + 图像问答 + 风险预测**，对上游提供「异步任务的受理、执行、回执」这条统一管线，对下游把模型调用收敛到可替换的通道 Protocol 上。

| 能力 | 里程碑 | 现状（以源码为准） |
|---|---|---|
| 统一异步任务（提交 / 领取 / 执行 / 回执） | M1 | 已交付：`ai_task` 为唯一事实源，Redis 租约 + MySQL 双写回 |
| 证照 OCR 自动核验（K-01） | M1 | 已交付：提交、直传凭证签发、任务轮询、结论采纳四条链路 |
| 证照图像直传凭证 | M1 | 已交付；**默认**签发为占位域名（真实 OSS 未接入、F4 / G-1 仍开）；已增加本地 mock 对象存储替身（本机 mock 闭环，默认关闭，`AICORE_MOCK_OBJECT_STORE_BASE_URL` 启用，见 §9.6） |
| 视觉合规审核工作台（K-03） | M2 | **未交付**：任务类型 `VISION_REVIEW` 只有注册表预留位，无处理器、无路由 |
| 图像问答（K-04） | M2 | **未交付**：无路由、无处理器 |
| 后厨直播异常识别（K-05） | M2/M3 | **未交付**：`KITCHEN_ANOMALY` 为预留位 |
| 风险预测预警（K-06） | M3 | **未交付**：`RISK_PREDICT` 为预留位，`risk_predict_result` 为占位表 |
| 习惯与购买影响因素计算 | M1 | 已交付：服务端间无状态纯函数，只算不存 |

### 2.2 明确不负责什么

- **不做任何处置决策**：执法、处罚、公示、下架一律由人工确认后由业务域执行（平台红线 R-05 / C8）。本服务的输出只是「标记 + 置信度 + 建议」，`vision_marker.suggestion` 的语义是建议而非指令。
- **不持有用户长期记忆**：习惯与购买影响因素由 PROFILE 唯一权威存储；本服务不建记忆表、不存对话原文、不落任何用户长期画像（见 `er.md` §2 的「习惯权重计算通道」一行）。
- **不存原始图像**：库内只有 OSS 对象键；脱敏后的图像也不落本服务库。
- **不复制权威数据**：信用分与档案权威在 CRED，预警权威在 DASH；本服务只经事件回写，不写对方的表。
- **不承担网关职责**：验签、剥离伪造身份头、终端限流都在 GATEWAY；本服务只信任网关注入的 `X-User-Id`。

### 2.3 上下游

| 方向 | 对方 | 通道 | 说明 |
|---|---|---|---|
| 上游（终端） | 小程序 / 管理端 → **GATEWAY** → 本服务 | HTTP，`/api/v1/aicore/**` 去前缀后转发 | 客户端不直连本服务 |
| 上游（服务端间） | PROFILE | 内部 HTTP + `X-Internal-Token` | 习惯计算，不经网关 |
| 上游（服务端间） | 直播流服务 / TRACE 类调用方 | 内部 HTTP | 帧识别提交（契约已定，未交付） |
| 下游 | 云视觉 API / 云 OCR / DeepSeek | 出向 HTTPS，经通道护栏 | 密钥经 KMS / 环境变量注入，不入库不入日志 |
| 下游 | OSS | 对象键引用 | **未接入**：M1 是进程内替身；已增加本地 mock 对象存储替身（本机 mock 闭环，默认关闭），真实 OSS 未接入、G-1 仍开 |
| 下游 | CRED / DASH | 事件回写（MQ） | **未接入**：`port/cred.py` / `port/dash.py` / `port/events.py` 仍是占位 |
| 存储 | MySQL 8 独立库 `aicore`、独立 Redis | —— | 见第 8 章 |

### 2.4 平台红线在本服务的落位

| 红线 | 落位 | 判据位置 |
|---|---|---|
| R-05 / C8「AI 只标记不决策」 | 置信度分级只影响**人工复核的排序**，不产生「免人工」字段；权威数据回写以 `review_verdict.authority_written` 强制「无人工结论不得置位」 | §5.4、§9.8；`src/aicore/service/task/confidence.py`、`service/verdict.py` |
| R-03 数据分级授权 | 图像脱敏前置（去人脸 / 车牌）后才外发；脱敏失败或超时**拒绝外发** | §9.6；`src/aicore/service/desensitize.py` |
| 云视觉不用于训练 / 复核不回流第三方 | 纠错回流语料只存脱敏字段值；准确率闭环全部在平台内 | `er.md` §7.11 |

## 3. 架构总览

### 3.1 进程内形状

```
                       ┌──────────────────────────── GATEWAY（唯一鉴权点）────────────────────────────┐
                       │  /api/v1/aicore/**  →  RewritePath 去前缀  →  /aicore/**                    │
                       └───────────────────────────────────┬──────────────────────────────────────────┘
                                                           │ X-User-Id（验签后的 sub）
┌──────────────────────────────────────────────────────────▼───────────────────────────────────────────┐
│ aicore 进程（uvicorn 单进程，asyncio）                                                                │
│                                                                                                      │
│  api/            health · ocr · tasks · habit          ← 只做「取身份 → 调 service → 拼信封」         │
│    │                                                                                                 │
│  service/        ocr_service · ocr_upload · ocr_match · task/{submit,query,adopt,state,confidence,   │
│    │             registry} · habit/{engine,decay,evidence} · desensitize                             │
│    │                                                                                                 │
│    ├──► provider/base.py（三个 Protocol：TextProvider / VisionProvider / OcrProvider）              │
│    │        ▲ 实现在 provider/{mock,deepseek,cloud_vision,cloud_ocr,selector,guard,_http}            │
│    ├──► repository/（sync SQLAlchemy：task_repo / ocr_repo / correction_repo / verdict_repo /        │
│    │        task_lease_store / sharding / schema / session / models）                                │
│    └──► port/（cred · dash · events —— 对外事件端口的占位）                                          │
│                                                                                                      │
│  core/           config · errors · envelope · trace · logging · idgen · lease · task_runner          │
│                  （横切层：不依赖任何业务层，可被任何层安全 import）                                  │
│                                                                                                      │
│  main.py        组合根：唯一允许把具体 Provider / repository 注入 service 的位置                      │
└──────────┬──────────────────────────┬─────────────────────────────┬──────────────────────────────────┘
           │                          │                             │
      MySQL 8（独立库 aicore）     Redis（租约 / 退避 / 计数）    出向 HTTPS（云视觉 / 云 OCR / DeepSeek）
```

一段话概括：**入站适配只到 `api/`，业务编排全在 `service/`，外部模型被关在 `provider/base.py` 的三个 Protocol 后面，持久化被关在 `repository/` 后面，横切能力（配置、错误码、信封、traceId、日志、发号、租约、执行器）在 `core/`**；把具体实现接起来的唯一位置是 `main.py` 的 `lifespan`。这个形状不是文档约定，而是 `.importlinter` 四条契约 + `tests/structural/` 的 AST 扫描共同强制的结果（§4）。

### 3.2 外部依赖与失败姿态

| 依赖 | 用途 | 不可用时的姿态 |
|---|---|---|
| MySQL 8（独立库 `aicore`） | 任务事实源、结果、纠错、审核、结论 | 提交与轮询直接失败（无法降级）：`5000`；不做内存兜底 |
| Redis | 租约锁、退避键、尝试计数 | 执行器无法领取任务（`env != "test"` 时启动就装配）；进程仍存活，`/health` 仍 200 |
| 云视觉 / 云 OCR / DeepSeek | 通道调用 | 通道异常冒泡为 `4003`（等到了失败）或 `5002`（没等到响应），任务转人工复核队列，AI 标记缺席不阻塞流转 |
| OSS | 取原图 / 存脱敏图 | **M1 未接入**：默认是进程内空源，真实提交在取图处 `4003`（`reason=image-source-missing`），启动即有 WARNING；已增加本地 mock 对象存储替身（本机 mock 闭环，默认关闭、仅 dev/test + `provider=mock` + http 回环、单进程、重启即丢；真实 OSS 未接入、G-1 仍开） |
| MQ | 任务队列 / 结论回写 | **未接入**：任务是 Redis 租约 + MySQL 轮询，不依赖 MQ |

### 3.3 组合根做了什么（`src/aicore/main.py`）

启动顺序是硬要求：① 装引导日志（早于读配置）→ ② 读配置（失败即拒绝启动，只记字段名与原因，不记取值）→ ③ 按配置装正式日志 → ④ 挂 `app.state.settings` 与 `app.state.engine_factory` → ⑤（非 `test` 环境）装配 Redis 租约、通道选择器、CPU 池、OCR 处理器、任务执行器并起协程 → ⑥ `yield`。

关停顺序同样是硬要求：先 `stop.set()` 让执行器停止领取 → `await` 在飞任务跑完 → 关 CPU 池 → 关 Redis → `dispose()` 引擎 → 刷日志。反过来（先关 Redis）会让在飞任务的续期失败，被执行器判成「租约已失去」而主动放弃，表现为一串「无故放弃」告警。

## 4. 代码结构与分层

### 4.1 目录与职责

| 目录 | 职责 | 不该出现的东西 |
|---|---|---|
| `src/aicore/api/` | FastAPI 路由、请求/响应模型、身份依赖（`deps.py`） | 直接 import `repository` / `provider`（契约 1）；业务规则 |
| `src/aicore/service/` | 业务编排、纯函数规则（有效期比对、置信度分级、习惯计算）、脱敏 | import 具体通道实现（契约 2）；自开数据库会话 |
| `src/aicore/provider/` | 三个通道的 Protocol（`base.py`）、具体实现、选择器、护栏、返回结构 | import `service` / `api`（契约 3） |
| `src/aicore/repository/` | 仓储、分表路由、模型、会话与连接池、结构比对底座 | import `service`（契约 3）；`commit()`（事务边界归调用方） |
| `src/aicore/port/` | 对外事件端口的 Protocol 形状（`cred` / `dash` / `events`） | 依赖任何业务层 |
| `src/aicore/core/` | 配置、错误码、信封、traceId、日志、发号、租约、执行器 | 依赖任何业务层（契约 4） |
| `src/aicore/main.py` | 组合根：唯一装配点 | 业务规则 |
| `deploy/sql/ddl/` | 纯 SQL DDL（**结构定义的唯一权威**） | 运行期逻辑 |
| `deploy/sql/migration/` | alembic 迁移（`env.py` + `versions/`） | 手写 DDL 的第二份副本 |
| `tests/` | `unit` / `api` / `repository` / `structural` / `integration` / `support` | 生产代码 |

### 4.2 四条分层契约（逐条）

规则文件：`services/aicore/.importlinter`（`root_package = aicore`，四条 `type = forbidden` 契约）。允许方向是 **`api → service → {provider.base, repository, port}`**，`core` 在旁路、可被任何层 import，`main.py` 是唯一跨层装配点。

| # | 契约名（文件内逐字） | 源 → 禁止 | 关键取舍 |
|---|---|---|---|
| 1 | `api 层不得直接依赖 repository / provider` | `aicore.api` → `aicore.repository`、`aicore.provider` | `allow_indirect_imports = true`：只禁**直接**依赖。设计原文禁止的是「直接导入」，而 `api → service → repository` 正是要放行的路径；用默认 `false` 会把架构本身钉成红灯 |
| 2 | `service 层只可与 provider.base 交互，不得依赖具体通道实现` | `aicore.service` → `aicore.provider` 整包 + 5 个具体实现模块 | 放行表达式仅 `aicore.service.** -> aicore.provider.base`；**未开** `allow_indirect_imports`（中间隔一层也照样违规）；`unmatched_ignore_imports_alerting = warn` |
| 3 | `repository / provider / port 不得反向依赖 service` | 三包 → `aicore.service` | **未开** `allow_indirect_imports`：封的是「反向依赖」这件事本身，多跳一样算 |
| 4 | `core 不得依赖任何业务层` | `aicore.core` → `api` / `service` / `provider` / `repository` / `port` | **未开** `allow_indirect_imports`：只要存在 `core → … → 业务层` 的链路，`core` 就会被拖进依赖环 |

三条**被放开的间接路径**及其代价（写进契约注释的实测结论，不是推断）：

- 契约 1 放开后，`api` 可以经 `service` **间接触碰** `repository` / `provider`。兜底是另外三条契约：`api → service → repository → provider.deepseek` 仍被契约 2 判 BROKEN；`core → api → service` 被契约 4 判 BROKEN；`repository → provider → service` 被契约 3 判 BROKEN。唯一保留的形态 `api → service → provider.base` 是设计明示合法的（只依赖 Protocol），也正是 `api` 取模型的正常路径。
- 契约 2 把 `aicore.provider` **整包**列入禁止，而不只列 5 个实现模块：门面 `provider/__init__.py` 若再导出非 `aicore.provider.*` 的符号（例如 `from aicore.port.x import …`），只枚举实现模块就会漏掉这条边。
- 契约 2 的放行表达式必须写 `aicore.service.**`（递归通配）；写 `aicore.service` 只精确匹配该模块自身、不覆盖子模块，是一条**永远失效**的放行声明。

**为什么 Python 服务不用 G-01…G-18**：那 18 条判据锚定 Spring 的六包骨架与注解扫描（控制器只能在 `controller`、`@Transactional` 只能在应用层等），本服务没有这些结构。四条 `forbidden` 契约表达的是同一件事——**依赖方向**——但判据是模块级 import 图，可直接机械校验。

### 4.3 每条契约在代码里的落点（举例）

| 契约 | 落点实例 | 说明 |
|---|---|---|
| 1 | `api/tasks.py` 只 import `service.task.query`，不 import 任何 `repository.*` | 轮询要按任务号取行再比账号；这段逻辑一旦写进路由，`api → repository` 当场 BROKEN |
| 1 | `api/deps.py` 就地定义 `SessionFactory` Protocol，而不是 import `repository.session.EngineFactory` | **返回类型注解也算依赖**；用 Protocol 还顺带让测试能注入替身 |
| 2 | `service/task/confidence.py` 只吃 `float \| None`，不 import `provider/results.py` | 三分逻辑与通道形态无关，换供应商不影响它 |
| 2 | `service/ocr_service.py` 不 import `provider/errors.py` | 通道异常是 `AiCoreError` 子类，自带 `4003` / `5002` 映射，冒泡到执行器即可 |
| 3 | `repository/task_lease_store.py` 就地声明三个状态字面量，不从 `service/task/state.py` 导入 | 不导入不等于不校验：一致性由用例现读 `er.md` 与 `state.py` 后逐字比对 |
| 4 | `core/task_runner.py` 不 import 任何处理器模块，handler / policy 由组合根注入 | 新增任务类型 = 加一行注册，`core` 零改动 |
| 4 | `core/lease.py` 与 `provider/guard.py` 各自声明同形的 `StepClock` | 复用会让 `core → provider` 成立，契约 4 当场 BROKEN；结构子类型让两者仍可互操作 |

### 4.4 `main.py` 的豁免地位

组合根是**唯一**允许同时 import `service` / `provider` / `repository` 的文件：它把 `select_providers(settings)` 选出的通道、`EngineFactory`、`SqlTaskLeaseStore`、`OcrTaskHandler` 装配进 `TaskRunner`。四条契约都不以 `main` 为源模块，这是刻意的——装配点若也被约束，就没人能把实现接起来了。代价是「跨层装配」这件事只能在一个文件里发生，这也是它的可读性优势。

### 4.5 校验方式

```bash
# 在 services/aicore 下，用本服务 venv 的控制台脚本（python -m 入口会静默 exit 0）
.venv/Scripts/lint-imports.exe --config .importlinter --no-cache
```

预期：`4 kept, 0 broken`（四条契约全 KEPT）。另有两层不可绕过的补充判据：`tests/structural/` 的源码 AST 扫描（如 `test_source_guards.py` 对「脱敏异常不得被吞」的强制），以及 `tests/unit/test_task_registry.py` 对「`core` 不得出现逐任务类型分支」的 AST 断言。

## 5. 领域模型

### 5.1 核心概念与代码落点

| 概念 | 语义 | 代码落点 |
|---|---|---|
| 任务（`ai_task`） | **唯一事实源**：谁提交、什么类型、什么状态、进度、失败码、模型血缘、入参载荷、是否采纳 | `repository/models.py`、`repository/task_repo.py` |
| 任务类型 | `OCR` / `VISION_REVIEW` / `KITCHEN_ANOMALY` / `RISK_PREDICT` 四值封闭集合，只有 `OCR` 已实现 | `service/task/registry.py`（注册表是唯一来源） |
| 任务状态 | `PROCESSING → SUCCEEDED / FAILED / MANUAL_REVIEW`，三个终态不可再转移 | `service/task/state.py`（纯函数、无 IO） |
| 租约（Lease） | 多实例下「同一任务只被一个实例处理」的分布式锁；尝试计数与退避键也在 Redis | `core/lease.py`、`repository/task_lease_store.py` |
| 领取（Claim） | 扫描可领取任务 → 抢锁 → 写 `PROCESSING` → 起处理器与心跳 | `core/task_runner.py` |
| OCR 结果 | 结构化字段（值已脱敏、含字段级置信度）+ 有效期判定 + 类目比对 + 一句结论 + 人工提示 | `repository/models.py`（`ocr_result`）、`service/ocr_match.py` |
| 纠错回流 | 人工对单个字段的「AI 原值 vs 人工修正值」，只增不改 | `repository/correction_repo.py`（**无生产调用方**） |
| 视觉审核 | 审核记录（1）→ 疑似标记（N）→ 人工结论（0..1），结论决定是否回写权威数据 | `repository/verdict_repo.py`（**无生产调用方**） |
| 置信度分级 | 高 ≥0.9 / 中 0.7~0.9 / 低 <0.7；只用于**排序**与「是否转人工兜底」 | `service/task/confidence.py` |
| 风险预测结果 | 商户风险分 + 等级 + 因子 + 建议，M3 占位 | `repository/models.py`（`risk_predict_result`） |
| 习惯结论 | 无状态计算的产物（`hab_` / `fac_` 业务号 + 权重 + 置信度 + 证据），本服务不落库 | `service/habit/`、`api/habit.py` |
| 通道血缘 | 通道 + 供应商 + 模型版本 + Prompt 版本 + **当次阈值快照** | `provider/results.py`、`ai_task.model_meta` |

### 5.2 不变量（每条都能在代码里指到判据）

| # | 不变量 | 为什么 | 判据落点 |
|---|---|---|---|
| I-1 | 只有 `PROCESSING` 是转移起点；终态→终态、终态→`PROCESSING`、同状态自转移一律拒绝（`3007`） | 改写终态是篡改证据；重开会让同一个 `taskId` 先后有两个结论 | `state.py::ALLOWED_TRANSITIONS`，用例现读 `er.md` 后比对 |
| I-2 | 未知状态取值报 `1003`，不报 `3007` | 「你给了一个不存在的状态」与「服务端状态冲突」排障方向不同 | `state.py::_require_known` |
| I-3 | 置信度 `None` **不判级**且转人工；**不得**补 0 判成 `LOW` | 补 0 是造假数据，会污染按置信度排序与统计 | `confidence.py`、`provider/results.py::OcrField.confidence` |
| I-4 | 置信度**不得**被用作跳过人工确认的依据；`ConfidenceVerdict` 只有两个字段 | C8：AI 只标记不决策；字段集合判据用来拦「哪天有人加个 `skip_review`」 | `confidence.py`，用例断言字段恰好两个 |
| I-5 | 无人工复核结论不得置 `authority_written` | C8 工程化：权威数据回写必须有人的结论 | `er.md` §3、`tests/structural/test_source_guards.py`（AST 扫描保证不存在绕过分支） |
| I-6 | 脱敏失败 / 超时 / 检测不到敏感区域 ⇒ 拒绝外发 | 「没检测到」不等于「干净」，这是 R-03 最危险的失效形态 | `desensitize.py` 的 fail-closed 三条，AST 禁止吞异常 |
| I-7 | 任务结果与任务**同月同分片**；查询必须带分片键下推；禁止跨分片 JOIN / 聚合 / 事务 | 单月一次点查，避免全表扫描与跨片事务 | `repository/sharding.py`、`repository/base.py` |
| I-8 | 分片月只从业务字段算：`ai_task` 取 `task_id` 内嵌创建月，`ocr_result` / `ocr_correction` 取该任务行 `created_at` 并**交叉断言** | 两处都能算月份就等于给「静默跨月错片」留了第二个入口 | `core/idgen.py::task_month_of`、`service/task/query.py` |
| I-9 | `review_verdict` 每条审核记录至多一条结论、只增不改；`ocr_correction` 只增不改 | 结论与纠错都是证据，可改就等于不可审计 | `repository/base.py` R4 / R5 |
| I-10 | 任务仅本人可查；**先取行再比账号** | 顺序反了会把「是别人的」与「不存在」压成同一个 404，且越权响应可能带出别人的结果 | `service/task/query.py`、`api/tasks.py` |

### 5.3 状态机

```
                 ┌──────────────┐
   提交 ────────►│  PROCESSING  │ ──► SUCCEEDED（有结果行）
                 └──────┬───────┘ ──► FAILED（error_code 此时才有值）
                        │          ──► MANUAL_REVIEW（通道失败 / 置信度不足 ⇒ 转人工兜底）
                        │
   视觉审核（M2，未交付）：AI_PROCESSING → PENDING → CONFIRMED / REFERRED / REJECTED / ARCHIVED
   后厨异常（M2/M3，未交付）：PENDING → CONFIRMED / REJECTED / ARCHIVED
```

状态取值与契约的 `TaskStatus` 枚举逐字一致；落库列是 MySQL 原生 `enum`，写错值由库直接拒绝——这不是「靠约定对齐」，而是一条不可绕过的门禁。

### 5.4 R-05 / C8 在模型层的落位

- **输出侧**：视觉审核的产物是 `vision_marker`（标签 + 置信度 + 位置框 + 建议），**没有**「处置动作」字段；风险预测的产物是风险分 / 等级 / 因子 / 建议，同样没有处置动作。
- **决策侧**：唯一能表达处置的是 `review_verdict.action`（人工结论）与 `authority_written`（是否已回写）。二者都只由人工复核链路的写入口产生；`service/verdict.py` 目前仍是占位文件，但它的存在让 `tests/structural/test_source_guards.py` 从第一天起就能对「不存在绕过人工结论的回写分支」做 AST 扫描。
- **排序侧**：置信度只影响「先看哪条」——`needs_manual_review` 的含义是「转人工核验**兜底**队列」，不是「需要人看」；所有输出都进人工端，只是排序不同。

## 6. 关键链路

五条主链路 + 一条统一的失败分流。每条都给出「正常路径 / 失败与降级分支」，因为本服务的失败分支比正常路径更能决定它的形态。

### 6.1 S1 提交受理（`POST /aicore/ocr`）

```
客户端 → GATEWAY（验签、剥离伪造头、AI 档限流）→ 本服务 api/ocr.py
  ① 取身份 X-User-Id（缺失 → 401 + 2001，不回落匿名）
  ② 本接口自己声明的必填 / 枚举校验 → 400 + 1001 / 1003（不走框架 422）
  ③ 派生幂等键：给了 Idempotency-Key 就原样用；没给就 sha256(imageKey \x00 docType) 前 32 hex
  ④ 同一 now 算出分片月，查幂等键 → 命中则直接返回原任务号（不新建、不重复调模型）
  ⑤ 落 ai_task（PROCESSING，progress=0，input_json = {imageKey, docType, scene}，model_meta.thresholds 冻结当次阈值）
  ⑥ 同一会话写后立即读回 → 拼回执 → 202 + Envelope[TaskAccepted]
```

失败与边界：

- 幂等键长度超过列宽 → `1003`，**不静默截断**（截断会把两次独立提交判成幂等命中）。
- 跨月瞬间用**同一个 `now`** 查幂等与插入：各算一次「当前时间」会造出重复任务。
- 载荷里 `scene` 未提交时值为 `null` 但**键仍在**——「键在不在」是载荷是否完整的信号。
- 契约成功码是 `202`（受理语义）；实现与契约由一条「现读契约比对路由 `status_code`」的用例钉住。

### 6.2 S2 领取与租约（任务 Lease）

```
run_forever 循环：
  ① 先拿信号量（concurrency_limit）——不是领了再排队，否则租约在排队期间空转
  ② claim_once：
       store.list_claimable(limit, now)  ← 只扫当月表，按 (status, created_at) 索引
       逐个 locks.acquire()             ← Redis Lua：SET NX PX + INCR 尝试计数，一次原子完成
       第一个成功即返回；acquire 返回 None（别人持有 / 退避中）就试下一个，不重试同一个
  ③ store.begin_attempt() → 写 PROCESSING + progress=1（必须在起心跳之前）
  ④ 起处理器协程 + 起心跳协程（间隔 = lease_ms / 3，留两个完整窗口）
  ⑤ asyncio.wait({handler, heartbeat}, FIRST_COMPLETED)
```

三条分支的处置：

| 先结束的 | 处置 |
|---|---|
| 处理器成功 | `mark_succeeded(progress=100, finished_at)` **然后** `locks.release()`——顺序反了会给别的实例留一个「重复调用付费通道」的窗口 |
| 处理器失败 | 可重试且 `attempt <= max_retries` → `requeue` + `defer(1s·2^(n-1))` + `release`；否则 `mark_failed(error_code=异常自带的业务码)` |
| 心跳先结束（租约丢失） | **取消处理器协程**，不写终态、释放交给自然过期 |

**租约丢失时「放弃执行」的准确含义（不可夸大）**：处理器协程真的被取消、出向异步调用随取消中断；但已经交给线程的 CPU 工作**收不回来**、已经发出的同步调用**停不下来**。故只能承诺「不再等它、不再写终态、不再叠加后续工作」，不能承诺「已回滚外部副作用」。

**为什么租约必须用 Lua**：裸 `SET NX PX` 不能同时把尝试计数 +1，而超额判据是「领取次数 > `max_retries`」（`ai_task` 没有 attempts 列）；`SET XX PX` 又不校验 owner，任何实例都能续期别人的租约——那正是要防的「两个实例同时处理同一任务」。退避是**第三个键**（独立于租约、带 `PX`），故不需要给 `ai_task` 加列。

**领取与执行不得各自领一次**：「第几次尝试」来自 `TaskClaim.attempt`；执行时重新领取会拿到**新的** attempt，把「第 4 次该转人工」错算成「第 1 次该退避」，表现为无限重试。

### 6.3 S3 OCR 执行九步

| # | 动作 | 失败口径 |
|---|---|---|
| 1 | 按 `ShardKey(account_id, created_at)` 定位任务月表 | 行不在 ⇒ `3006`；行残缺 ⇒ `1002` |
| 2 | 读载荷与**当次阈值快照** | 快照缺失 / 残缺 ⇒ 转人工 + WARNING，**不回落当前配置**（否则留痕不可证伪） |
| 3 | 取原图（图像源） | 取不到 ⇒ `4003`，`reason=image-source-missing` |
| 4 | 脱敏：经 `run_cpu_bound` + 注入的 CPU 池 | 失败**或超时** ⇒ `4003`；失败时**不调通道** |
| 5 | 通道识别（带 `timeout_s`） | 通道异常**不 catch**，冒泡为 `4003` / `5002` |
| 6 | 通道字段 → 契约形状（无置信度的字段剔除） | 有字段但**全无**置信度 ⇒ `4003`（通道结果不合契约） |
| 7 | 有效期与类目比对（纯函数，`today` 必填） | 解析不出日期 ⇒ `UNKNOWN`，不改判为有效 |
| 8 | 最弱字段按当次快照判级；`category_match` 为假即置 `needs_manual_review` | —— |
| 9 | 落 `ocr_result_YYYYMM`（同一写会话），合并写回 `model_meta` 血缘 | 写回 0 行（分片月打错）⇒ `5000`，MUST NOT 当成写成功 |

两条容易被读错的语义，写在这里以免后人改错：

- **「空字段集」≠「通道失败」**：空 = 通道正常返回但图不可辨识 ⇒ 落一行 `SUCCEEDED` + `needsManualReview=true` + 建议重传；有字段但全缺置信度 = 不合契约 ⇒ `4003`。前者的处置是「让用户重传」，后者是「修通道」。
- **「转人工」与「图读不出来」是两件事**：M1 拿不到申报类目 ⇒ `category_match` 恒假 ⇒ `needs_manual_review` 恒真；若因此就提示重传，每次正常识别都会被要求重拍。

### 6.4 S4 轮询回执（`GET /aicore/tasks/{taskId}`）

```
api/tasks.py：取 X-User-Id → 用 primary_read_session()（写后立即读走主库）
   → service/task/query.py::load_owned_task
        ① 由 task_id 内嵌的创建月定位月表（不读墙钟）——跨月轮询因此成立
        ② 取行：不存在 ⇒ 3006
        ③ 比账号：不是本人 ⇒ 2002（先取行再比账号）
   → 归属过关后才读结果行 → 映射成契约形状 → Envelope[TaskResult]
```

- **必须走主库**：刚受理的任务若从从库读，表现为「受理成功但查询 404」；`read_session()` 一旦拿到被标记为「写后立即读」的会话会直接抛 `1002`，把静默故障变成明确失败。
- **只回白名单字段**：快照只装回执需要的列，`idem_key` / `model_meta` / `is_eval_sample` / `input_json` 根本不进快照；`account_id` 进快照只为构造分片键，`api` 侧逐字显式列字段，它到不了响应。
- **`result` 只实现了 `OCR`**：另外三个任务类型没有结果表也没有处理器，一律 `result: null`——不造占位结构，因为空对象更容易被前端当成「有结论」。

### 6.5 S5 习惯与购买影响因素（服务端间，只算不存）

```
PROFILE --(X-Internal-Token)--> api/habit.py
  ① 内部 Token 恒定时间比较：缺失 / 不符 ⇒ 401 + 2001
  ② 入参校验：框架层字段错误走 422 + 1xxx；本接口自己的规则（窗口起始晚于结束等）走 400 + 1003
  ③ 调纯函数引擎：90 天滚动窗口（含首尾）、0.5**(daysAgo/30) 时间衰减、最小样本量 20 的置信度折减、十类因素码归一
  ④ 发业务号 hab_ / fac_（总长恒 32）→ 回平台信封
```

- **一条数据库语句都不该发生**：用例在一次真请求前后用挂在引擎上的 SQL 记录器断言「零语句」，并另有一条正例证明记录器有刻度。
- **样本不足回空数组**：`isEmpty=true` 时低置信结论不投影成响应条目（不硬凑）。
- **证据只输出契约声明的字段**：习惯证据有 `summary` + `occurredAt`，因素证据只有 `summary`——两侧契约不同，故响应拆成两个模型。
- **已知边界**：内部 Token 校验目前落在路由依赖里（`core/security.py` 仍是占位），后续应收敛过去，不宜长期两份。

### 6.6 统一的失败分流

| 触发 | 业务码 / HTTP | 任务最终状态 | 运维动作 |
|---|---|---|---|
| 通道返回失败（含 4xx、5xx、429、熔断打开） | `4003` / 502 | `FAILED`（可重试时先退避重试） | 查通道与凭据；`reason` 字段区分成因 |
| 通道没等到响应（超时） | `5002` / 504 | 同上 | 查依赖延迟与 `ai_call_timeout_s` 档 |
| 脱敏失败 / 超时 / 取不到原图 | `4003` / 502 | `FAILED` 或转人工 | 查 `reason`（6 种取值）与图像源形态 |
| 处理器缺失（M2/M3 预留类型） | `5000` / 500 | `FAILED` | 装配缺失，不是通道问题——去查组合根 |
| 数据库写回 0 行 | `5000` / 500 | 不写终态（失败可见） | 分片月或任务号错 |
| 配置非法 | 拒绝启动 | —— | 启动日志里的阻断项清单（只含字段名与原因） |

## 7. 接口契约

### 7.1 本章口径

- **契约规模一律以 `services/aicore/docs/openapi.yaml` 为准**，本文件不复述版本号与 operation 总数。
- 交付结论：**已交付 5 条，未交付 11 条**。差额的成因与去向见 §7.3 与第 14 章。
- 「已交付」的判据是源码里存在可执行的路由（`/openapi.json` 可复核），不是「契约里写了」。
- 表中方法一列、路径一列分列书写；正文中的连写路径引用均可在契约顶层 `paths:` 解析。

### 7.2 已交付（5 条）

| 方法 | 路径 | 用途 | 状态 |
|---|---|---|---|
| POST | `/aicore/ocr` | 提交证照 OCR 核验任务（异步，返回 `taskId`） | 已交付（`api/ocr.py`） |
| POST | `/aicore/ocr/uploads` | 申请证照图像直传凭证（返回对象键与上传地址） | 已交付（`service/ocr_upload.py`；默认上传地址为占位域名，真实 OSS 未接入；启用 `AICORE_MOCK_OBJECT_STORE_BASE_URL` 时指向本机 mock 端点，仅本机 mock 闭环） |
| POST | `/aicore/ocr/tasks/{taskId}/adopt` | 采纳 / 确认 OCR 核验结果（持久化到 `ai_task.adopted`） | 已交付（`service/task/adopt.py`） |
| GET | `/aicore/tasks/{taskId}` | 查询异步任务进度与结果 | 已交付（`api/tasks.py`） |
| POST（服务端间） | `/aicore/habit/summarize` | 习惯与购买影响因素无状态计算（PROFILE → AICORE） | 已交付（`api/habit.py`；契约登记在 `x-external-interfaces`，不在 `paths:`） |

正文可复核的连写引用：`POST /aicore/ocr` 返回 `202` + `TaskAccepted`；`GET /aicore/tasks/{taskId}` 返回 `TaskResult`，`result` 按任务类型渲染，当前只有 `OCR` 有形状。

### 7.3 未交付（11 条）

| 方法 | 路径 | 用途 | 状态 / 未交付原因 |
|---|---|---|---|
| POST | `/aicore/ocr/tasks/{taskId}/corrections` | 提交证照 OCR 字段级人工核验纠错（准确率闭环入口） | 未交付：无路由、无生产调用方；`correction_repo` 与表已就绪 |
| POST | `/aicore/vision/reviews` | 提交视觉合规审核任务（M2 · K-03） | 未交付：`VISION_REVIEW` 只有注册表预留位，无处理器、无路由 |
| GET | `/aicore/vision/reviews` | 视觉审核工作台列表（M2） | 未交付：同上 |
| GET | `/aicore/vision/reviews/{reviewId}` | 视觉审核详情（疑似标记列表，M2） | 未交付：同上 |
| POST | `/aicore/vision/reviews/{reviewId}/verdict` | 提交人工复核结论（M2，C8 的决策入口） | 未交付：同上；`verdict_repo` 与表已就绪 |
| POST | `/aicore/vision/qa` | 图像问答（M2 · K-04） | 未交付：无路由、无处理器 |
| GET | `/aicore/kitchen/anomalies` | 后厨直播异常标记列表（M2/M3 · K-05） | 未交付：`KITCHEN_ANOMALY` 为预留位 |
| GET | `/aicore/risk/merchants` | 风险商户预测列表（M3 · K-06 占位） | 未交付：`RISK_PREDICT` 为预留位，`risk_predict_result` 为占位表 |
| POST | `/aicore/risk/predict` | 单商户风险预测（M3 · K-06 占位） | 未交付：同上 |
| POST（服务端间） | `/aicore/kitchen/anomalies` | 直播帧异常识别任务提交（服务端间，需商户已授权） | 未交付：契约登记在 `x-external-interfaces`，无路由 |
| POST（服务端间） | `/aicore/risk/scan` | 批量风险扫描触发（服务端间，M3） | 未交付：契约登记在 `x-external-interfaces`，无路由 |

### 7.4 服务端间接口（不经网关）

契约把 3 条内部接口登记在 `x-external-interfaces`，并在 `description` 里逐字写明「前端勿调，不在上方 paths 中」。网关对内部路径命中即回 `404 + 3006`，故这 3 条只能由服务端直连。

**operation 口径以 §7.2 / §7.3 为准，本节不重复计数**：下面三行只是索引——这 3 条 operation 已在 §7.2 / §7.3 逐条列出，本节再整列一遍路径会让读者把同一批 operation 机械相加（重复计入这 3 条），因此本节只补「行号索引 + 调用方 + 鉴权方式」三列，不再重复列 operation 路径。

| 行号索引（`services/aicore/docs/openapi.yaml` 登记行 / §7.2、§7.3 对应行） | 调用方 | 鉴权方式 |
|---|---|---|
| L1664 / §7.3 第 10 行（服务端间异常识别） | 直播流服务 / TRACE 类调用方 | `X-Internal-Token` + 幂等 + 限流 |
| L1741 / §7.3 第 11 行（服务端间批量扫描） | DASH / 定时任务 | `X-Internal-Token` |
| L1812 / §7.2 第 5 行（服务端间习惯计算） | PROFILE | `X-Internal-Token`（E-07），不接受终端令牌 |

交付状态同样回指 §7.2 / §7.3 对应行（习惯计算一条已交付，异常识别与批量扫描两条未交付），本节不另立状态列，避免出现第二份会过期的台账。行号为当前契约文件的实际登记行，契约变动时同 PR 校准。

**可解析性边界（如实登记）**：门禁对 operation 路径的校验只认契约顶层 `paths:`，`x-external-interfaces` 里的路径不在其中。故本文件对这三条只在 §7.2 / §7.3 写「方法」与「路径」两列分列的表格（§7.4 只给行号索引），不写成方法连写形式——否则门禁会把一条**真实存在**的登记判成悬空路径。这是门禁的已知盲区（`scripts/check-service-tech-docs.mjs` 头部登记），不是本文件的取巧。

### 7.5 差额的去向

未交付的 11 条按能力聚成四组，去向写在第 14 章：**视觉审核 4 条**（M2）、**图像问答 1 条**（M2）、**后厨异常 2 条**（M2/M3）、**风险 3 条**（M3）、**OCR 纠错 1 条**（M1 结构已就绪、缺写入口）。这 11 条的共同点是：数据模型与任务类型枚举**都已定**，缺的是路由 + 处理器 + 结果映射三段。

## 8. 数据与存储

### 8.1 介质划分

| 介质 | 承载什么 | 关键结论 |
|---|---|---|
| MySQL 8（独立库 `aicore`） | 任务、OCR 结果、纠错、视觉审核、标记、结论、后厨异常、风险结果、问答留痕 | 服务自有库：与主站库逻辑/物理隔离；权威数据仍在 CRED / DASH，本服务只经事件回写，不复制 |
| Redis（独立实例） | 租约锁、退避键、尝试计数 | 三类键都是**执行侧瞬态**，不进事实源；`ai_task` 因此没有 attempts 列 |
| OSS | 图像对象键所指的字节 | **仅存对象键**；原始图像不落本服务库；M1 对象存储未接入 |
| MQ（RabbitMQ） | 任务队列 / 结论回写 | **未接入**：契约与 `er.md` 有登记，源码零 MQ 客户端 |
| PROFILE | 习惯与因素的权威存储 | 本服务**只算不存、不建记忆表** |

物理表共 9 张（3 张按月分片 + 6 张固定名），表名、列、索引、约束与数据字典一律见 `services/aicore/docs/er.md` §1 / §6 / §7，本文件不抄。

### 8.2 分表与路由（结论）

- **分片表只有 3 张**：`ai_task`（按月）、`ocr_result`（随任务同月，1:1）、`ocr_correction`（随任务同月，1:N）。其余 6 张固定名不分片，阈值触发再分（平台建议初值见 `er.md` §5.2）。
- **分片键**：`ShardingKey(account_id, created_at)`；物理表名由 `created_at` 的月份现算，`account_id` 不参与分片（只用于归属过滤）。
- **三条路由禁令**：查询必须带分片键下推（缺失直接抛错，不退化为全表扫描）；禁止跨分片 JOIN / 聚合 / 事务；`ai_task` 用 `task_id` 内嵌的创建月定位，结果表用该任务行的 `created_at`，两者**交叉断言**，不一致按脏数据显式失败（`5000`）。
- **为什么 `task_id` 带月份**：轮询入参只有任务号，若任务号不含月份，「本月表查不到」就无法区分「不存在」与「在上月的表里」——表现为上月最后一秒提交、次月第一秒轮询即 404。加月份后仍满足「单月一次查询、不跨分片」，且不需要额外索引或映射表。
- **时区**：`aware` 时间先转 UTC 再取 `%Y%m`；`naive` 时间直接抛错，不猜它是 UTC 还是本地时间（猜错就是静默跨月错片）。
- **冷热**：热表保留 12 个月，超期转冷到 OSS（归档查询走快照），审计与对账按需回捞。

### 8.3 事务边界

| 场景 | 结论 |
|---|---|
| 单表写 | 一表一事务，`commit` 归调用方（路由层），仓储层**不 commit**、不触两阶段提交 |
| 同分片跨表（如结果 + 任务血缘） | 可合并进同一事务（同月同分片，不跨片） |
| 跨分片 | 拆成多次独立事务 + 幂等补偿，**不引入分布式事务** |
| 写后立即读 | 提交后轮询、复核后查状态一律走主库；`read_session()` 收到带「写后立即读」标记的会话会抛 `1002` |
| 权威回写 | 本地事务落 `review_verdict` 后发事件（同一 `authority_event_id` 作消费幂等键与每日对账依据） |

### 8.4 迁移与结构一致性

- **迁移工具是 alembic**（不是 Flyway，也不是 Liquibase）：`services/aicore/alembic.ini` + `deploy/sql/migration/env.py` + `versions/`。迁移只做「加列 / 建索引」这类可回滚的增量，不写破坏性 DDL。
- **结构权威是纯 SQL DDL**：`deploy/sql/ddl/*.template.sql` 是结构定义的唯一来源，`scripts/apply_ddl.py` 负责渲染与建表；分表模板用 `{table}` / `{month}` 占位符，渲染实现只有一份（`repository/sharding.py`），脚本与运行期共用——两份渲染必然漂移，而漂移的表现是「脚本建的表与运行期建的表不是同一个结构」。
- **四源比对**：`repository/schema.py` 把 DDL、`er.md` §6 数据字典、SQLAlchemy 元数据、`information_schema` 归一成同一形状后比对，入口是 `scripts/compare_schema.py`。归一化必须双向都做——四个源会把同一列的类型写成不同的大小写、括号内空格与分离的类型名/长度，不压到同一规范形就会造出假性不等，而假性不等的下一步通常是「有人把这条检查关掉」。

## 9. 横切机制

### 9.1 身份与鉴权

- **网关是唯一鉴权点**：验签后剥离客户端伪造头，再写入身份头。本服务只认 `X-User-Id`（验签后的 `sub`）。
- **fail-closed**：缺失 / 空串 / 纯空白 ⇒ `401 + 2001`；**不回落匿名或默认账号**（否则每个未鉴权请求都会替某个真实账号造任务）。
- **服务端间**：`X-Internal-Token` + 恒定时间比较；不接受终端用户令牌（否则内部接口就成了绕过网关的后门）。
- 本服务**没有** JWT 解析、会话、角色判定——那些在网关与 ACC。

### 9.2 统一信封与错误码

- 信封四必填 `code` / `message` / `traceId` / `timestamp` 加可选 `data`；成功码是 **`0`**（前端按 `code === 0` 判成功），HTTP 的 `200` 不出现于 `code`。
- 落地方式是**逐路由 `response_model`**，不用全局包装中间件——中间件会把 `/health` 一并包住，存活探针判定立刻失效。
- 错误码与 HTTP 状态**严格分离**：`code` 只放业务码（如限流是 `2004` 而 HTTP 是 `429`）。业务码只能取自 `_common/openapi.yaml` 的 `ErrorCode` 枚举，本服务只用其中 10 个。
- 四条路径统一收编：业务异常 → 对应状态 + 信封；框架校验（`422`）→ `1xxx`；框架 `HTTPException`（含路由 404 / 405、`HTTPBearer` 抛的 401 / 403）→ 按状态映射；未预期异常 → `500 + 5000`，堆栈只进日志。
- **响应不回显用户输入**：`message` 只取平台固定文案，pydantic 的 `msg` / `loc` 只进日志，且只取 `type` / `loc`（`msg` 在自定义校验器抛错时会带上用户输入，是一条 PII 泄漏通道）。

### 9.3 幂等

| 场景 | 机制 | 边界 |
|---|---|---|
| OCR 提交 | `Idempotency-Key` 原样用；缺省派 `sha256(imageKey \x00 docType)` 前 32 hex；`uk_idem(account_id, idem_key)` 联合唯一 | 唯一键是**同月表内**唯一，跨月不幂等是设计而非缺陷；换账号同图 = 不同任务 |
| 采纳 | 「任务 + 采纳结论」天然唯一；重复采纳返回既有结论，**不刷新** `adopted_at` | 不需要幂等键 |
| 结论事件回写 | `authority_event_id` 作消费方幂等键 + 每日对账依据 | **未落地**：`port/events.py` 仍是占位 |
| 内部接口 | 契约要求「内部 Token + 幂等 + 限流」 | 按接口区分：`habit/summarize`（服务端间习惯计算）**已交付**，见 §7.2 第 5 行；服务端间异常识别、服务端间批量扫描两条**未交付**，见 §7.3 第 10、11 行——未交付的这两条幂等实现不存在 |

派生键的两条硬约束：长度超列宽报 `1003` 而**不截断**；派生值**不得**返回 `None`（`uk_idem` 是 NULL 豁免的唯一键，返回 `None` 会让幂等直接失效）。

### 9.4 traceId 透传

- 请求头固定是 `X-Request-Id`（不是 `X-Trace-Id`）。缺失或非法时自行生成 16 位小写 hex，并在日志字段 `traceIdSource` 标 `generated`；网关注入的标 `propagated`——少了这个标记，「网关没注入」会被本地生成的 id 掩盖。
- 跨线程池**必须显式传递上下文**：新线程的 Context 是空的，traceId 会静默丢失。
- 中间件包在整条 ASGI 栈**之外**（覆盖 `build_middleware_stack`）：Starlette 固定把用户中间件放在 `ServerErrorMiddleware` 之内，放内层会导致 500 丢 `X-Request-Id` 回显头、异常处理器读到新生成的 traceId。代价是覆盖了框架内部约定方法，故 `starlette` 依赖刻意加上界 `<2`。

### 9.5 结构化日志

- structlog 只做收集与渲染，落地仍走 stdlib：既有的 `logging.getLogger(...)` 不改一行就获得同一 schema，不会出现第二套字段口径。
- 必含字段逐字对齐 PDD：`time` / `level` / `app` / `service` / `module` / `traceId` / `spanId` / `uid` / `bizType` / `opCode` / `code` / `message`。**`spanId` 恒为空**——本服务不接 SkyWalking / OTel agent，字段只为 schema 完整而输出，不假装有埋点。
- 两道兜底：`uid` 一律脱敏（保留首 3 末 4）；密钥类**字段名**的取值一律替换为 `***`。
- 中文以 `\uXXXX` 转义：非 UTF-8 代码页的控制台会把裸中文按 GBK 编码，UTF-8 采集器读到非法字节序列会整行丢弃。
- 输出到 stderr；级别设在 `aicore` 命名空间而不是 root（root 会连带打开 httpx 的 INFO，把带 query 的完整 URL 写进日志）。
- 两段式装配（引导 + 正式）是为了让进程的**第一行**日志也合 schema：读配置本身就会写日志，那一刻正式配置还不存在。

### 9.6 图像脱敏（R-03 的落点）

- 位置：通道调用**之前**，`service/desensitize.py`；失败或有任何一个环节缺失都**拒绝外发**，代码里不存在「异常后继续执行」的分支（由 AST 扫描强制）。
- 三条 fail-closed：检测不出敏感区域 ⇒ 失败（「没检测到」不等于「干净」）；源缺失 / 解码失败 / 重绘失败 ⇒ 失败；超时 ⇒ 失败（超时由调用方用等待上界判定，本函数自己不做线程级强杀）。
- 不可逆：遮盖用不透明纯黑矩形，输出画布是新建的、保存时清空元数据，故原图声明与 EXIF 结构性地进不了输出；不留原图字节、不把 `imageKey` 写进日志正文、不落库。
- **M1 是替身**：源 / 落点 / 检测器都是进程内实现，「按声明遮盖」；真实人脸 / 车牌检测与真实对象存储在 M1 **未接入**，因此「真实图像一定能被检出敏感区域」这件事在 M1 未被证明。
- **本地 mock 对象存储替身（W154，本机 mock 闭环，默认关闭）**：`AICORE_MOCK_OBJECT_STORE_BASE_URL` 未配置时（None）完全保持原状——`uploadUrl` 仍为占位域名、取图源仍为 `InMemoryImageSource`。显式启用时（仅 `env != prod`、`provider=mock`、`http` 回环基址且不带 path/query/fragment，否则启动 fail-closed）在 `main.py` 创建唯一 `MockObjectStore` 实例，同时注入 `OcrTaskHandler(source=store)` 与 mock 上传路由；`POST /aicore/ocr/uploads` 的 `uploadUrl` 改为指向本机 mock 上传路由（`POST`，路径 `/aicore/mock-oss/{imageKey:path}`；进程内内存存储、HMAC-SHA256 签名、TTL 600s、10 MiB 上限、不落盘不写库，重启即丢；单进程约束，不起多 worker）。该端点**不进 `openapi.yaml`**、不要求 JWT/`X-User-Id`（签名即授权），只在本机路径上带 scoped CORS（仅 `http://127.0.0.1:5173` / `http://localhost:5173`，POST/OPTIONS，`allow_credentials=false`，不放行 `X-User-Id`）。**边界**：这是本机 mock 闭环，**不是真实 OSS**，真实 OSS 未接入、F4 / G-1 仍开；真实视觉检测未接入，脱敏检测器仅认带 `aicore_redactions` 声明的专用 PNG（普通照片仍 `4003 redaction-declaration-missing`）；`MockOcrProvider` 仍按 `imageKey+docType` 哈希造字段、不读图像字节，**识别结果为 mock 哈希模拟值，非真实识别**；仅本机口径，非真机/真云通道。

### 9.7 通道护栏：超时 / 重试 / 熔断

| 输入形态 | 归类 | 业务码 | 是否重试 |
|---|---|---|---|
| `asyncio` 超时 / `httpx.TimeoutException` | 通道超时 | `5002` | 是 |
| `httpx.TransportError`、5xx、429 | 通道失败 | `4003` | 是 |
| 4xx（429 除外） | 通道失败 | `4003` | **否**（重发只会把一次计费放大成六次） |
| 通道自己归一后的失败（如响应畸形） | 原样上抛 | 原码 | 否 |
| `ValueError` / `TypeError` 等编程错误 | 原样上抛 | —— | 否（且不计入熔断窗口——熔断的输入只能是「通道的表现」，不能是「我方的 bug」） |

- 熔断窗口：最小样本数不足则永不熔断（否则首次抖动即熔断，把瞬时故障放大成可用性事故）；错误率**严格大于**阈值才打开；半开只放行**一次**探测，探测在飞期间其余调用继续被拒。
- 熔断状态是**进程内**内存结构，多实例部署时每实例各自计；跨实例的全局熔断属网关侧职责，本模块不重复实现。
- 任务级超时独立定档，且必须容得下「通道最坏预算 + 脱敏上界」，否则任务级超时会先于通道超时触发，把可分辨的 `4003` 掩盖成 `5002`。
- 通道选择**不回落 mock**：选不中的槽位是 `None`，调用方必须自己决定（报 `4003` 转人工）。生产上给视觉槽位塞 mock 等于用假数据伪造 AI 结论并进入人工复核。

### 9.8 C8 人工确认的工程化

- 只有人工结论能置 `authority_written`；置位后才允许经事件回写 CRED / DASH。
- `service/verdict.py` 目前是占位，但结构红线从第一天起生效：`tests/structural/test_source_guards.py` 用 AST 扫描保证「不存在绕过人工结论的回写分支」，需要吞异常的 `except` 必须显式写 `# ai-allow-swallow: <理由>`。
- 数据侧的对账兜底：`authority_event_id` 既是消费幂等键，也是每日对账依据（对账实现目前未落地）。

### 9.9 限流、配额与预算（如实登记缺口）

| 机制 | 现状 |
|---|---|
| 网关侧终端限流 | 已存在：AI 档限流在 GATEWAY 承接，本服务不重复实现 |
| 服务内按账号令牌桶 | **未实现**：`core/ratelimit.py` 仍是单行占位 |
| 单账号日配额 / 全局日预算 / 成本归因 | **未实现**：`core/budget.py` 仍是单行占位；配置字段已存在且参与启动校验，但无运行时执行点 |
| 内部接口限流 | **未实现**（`habit/summarize` 已交付但无令牌桶实现；`kitchen/anomalies`、`risk/scan` 两条未交付） |

这一组缺口在第 12 章与第 14 章重复登记，因为它的可观测后果（成本失控时没有任何指标与告警）比它的实现缺口更值得先看。

### 9.10 缓存

本服务**没有业务缓存**。Redis 只承载三类执行侧键（租约 / 退避 / 尝试计数），生命周期由 `PX` 决定，不做应用侧过期表——两份时间源必然漂移，而漂移的表现恰好是「两个实例都认为自己是 owner」。限流令牌桶（若将来落地）会复用同一 Redis 实例，但那是另一类键，不与租约混用。

## 10. 非功能与容量

### 10.1 超时矩阵（取值的权威出处是配置与 `docs/联调口径/env.md`）

| 层 | 超时 | 语义 |
|---|---|---|
| 网关 → 本服务 | 路由超时（AI 档） | 超过即由网关回退，本服务侧无感 |
| 单次通道调用 | `ai_call_timeout_s` | 「没等到响应」⇒ `5002`；不是任务级超时 |
| 通道最坏预算 | 重试上限 + 1 次尝试 × 单次上界 + 指数退避 | 由护栏现算，不写死在文档里 |
| 脱敏等待 | `desensitize_timeout_s` | 超时 ⇒ `4003`（本地前置，不是通道失败） |
| 任务级 | `ocr_task_timeout_s` | 必须容得下「通道最坏预算 + 脱敏上界」；否则 `4003` 会被掩盖成 `5002` |

### 10.2 并发模型

- **单进程 asyncio** + 两类线程池分离：MySQL 同步访问走 anyio 的工作线程（`run_in_threadpool`），图像解码 / 脱敏 / 哈希走**显式注入的 CPU 池**。混在一个池里时，一次图像解码会占住 MySQL 查询要用的线程。
- **CPU 池只建一次**，由组合根创建、组合根释放（谁创建谁释放）。`run_cpu_bound` 的 `executor` 必须显式传入、没有默认值——为了让「谁在用哪个池」在每个调用点都看得见。
- **背压**：先拿信号量再领取任务；领了再排队会让租约在排队期间空转，表现为「领了但没跑」，最终被回收重做。
- **实例内并发度**由信号量封顶（`concurrency_limit`），与租约数无关；**跨实例**的重复处理由租约防。
- **关停**：`stop` 只止住新领取，在飞任务跑完才退出——直接取消会制造一批「有租约、不确定有没有写完外部副作用」的任务，它们会被回收并重放。

### 10.3 容量结论

**待补充**：仓库内没有本服务的实测压测记录，故本文件不给出 QPS、P99 或并发上限的实测值，也不给出估计值。可引用的只有设计侧事实与平台级基线：平台 API 与 AI 类同步接口的性能基线见 `BASELINE.md`；分片阈值与冷热归档策略见 `er.md` §5.2 / §5.5；本服务的并发上限与池大小是**部署决策**（配置必填、无默认），取值以 `docs/联调口径/env.md` 与部署参数为准。

### 10.4 可用性与降级

| 场景 | 行为 |
|---|---|
| 云视觉 / OCR / DeepSeek 不可用 | 任务转人工复核队列原样流转；AI 标记缺席不阻塞业务 |
| 通道超时 | `5002`，按可重试策略退避；超过上限置 `FAILED` |
| 图像取不到（默认 M1 空源时必然；启用本机 mock 替身后，未上传、签名失效或重启丢失同样如此） | `4003` + `reason=image-source-missing`，不静默造结论 |
| Redis 不可用 | 执行器领不到任务（进程存活、`/health` 仍 200）——这是已知形态，排障需看日志而非探针 |
| 数据库不可用 | 提交与轮询直接失败，不做内存兜底 |

**舱壁**：独立 Python 进程部署，与主站 JVM 资源天然隔离；CPU 密集活只占 CPU 池，不占事件循环。

## 11. 配置与部署

### 11.1 配置来源

- 环境变量前缀 `AICORE_`，由 pydantic-settings 解析；模板是 `services/aicore/.env.example`（**字段与模板一一对应**，由用例强制），编号与取值口径以 `docs/联调口径/env.md` 为准（如内部凭据是 E-07）。
- 两条硬取向：**必填项一律不给默认值**（默认值会把配置错误隐藏到运行时）；**`extra="forbid"`**（写了不存在的配置项要报错，而不是「以为配了其实没配」）。
- 密钥（DeepSeek / 云视觉）经 KMS 或环境变量注入，不入库、不入日志；启动拒绝信息只取字段名与原因，**不打印任何取值**（`ValidationError` 的 `input` 会带上其它字段的原始值，含数据库口令，故生成诊断时只取 `loc` / `msg`）。

### 11.2 启动校验（四条规则 + 两条额外约束）

| 规则 | 判定 | 承担者 |
|---|---|---|
| `env=prod` 且 `provider=mock` | 拒绝启动 | 跨字段校验 |
| 真实通道被选中但密钥为空 | 拒绝启动 | 跨字段校验（`cloud_vision` / `cloud_ocr` 尚无密钥字段 ⇒ 打一条「未覆盖」告警，不静默） |
| `dev` / `test` 降级 `mock` | 放行 + 告警 | 跨字段校验 |
| 必填项缺失 | 拒绝启动、不兜默认值 | 字段级校验 |
| 只读地址只认「不配置」 | 空串 / 纯空白按「配了但配错」拒绝；回落只认 `None` | 字段级校验器 |
| 置信度阈值顺序 | 中档阈值不得高于高档，反序拒绝启动 | 跨字段校验 |

配置项分组（具体字段与默认值见 `.env.example`，此处只给分组与必填性）：应用与日志（可选）· MySQL 连接与池（必填）· 只读地址（可空）· Redis（必填 host）· 通道与密钥（必填 provider）· 通道护栏四项（有默认值、可覆盖）· 脱敏与任务级超时 · 内部凭据（必填、不允许为空）· 配额与预算（必填，但**运行时无执行点**，见 §9.9）· 并发 / 租约 / 重试 · 置信度阈值 · 证照临期天数 · 本地 mock 对象存储替身开关 `AICORE_MOCK_OBJECT_STORE_BASE_URL`（可选、默认关闭；仅本机 mock 闭环，非真实 OSS；启用条件 fail-closed，见 §9.6）。

### 11.3 端口与入口

- 服务监听端口 **8083**（登记值见 `docs/联调口径/env.md` 的 E-09；仓库内无代码缺省，由部署 / 启动参数显式指定）。
- 终端入口统一是 `api.example.com/api/v1/aicore/**`，经 GATEWAY 验签 / 限流后转发到 `/aicore/**`；**本服务的路由不带 `/api/v1` 前缀**（网关已去前缀），与契约逐字一致。
- 内部路径不经网关（网关对内部路径命中即 `404 + 3006`）：习惯计算、帧识别提交、批量风险扫描三条。

### 11.4 部署形态

- 单进程 uvicorn + 若干实例；无状态（会话、租约、计数都在 Redis / MySQL），可水平扩。
- 启动依赖：配置合法 > MySQL 可达（首条语句才建连接，`create_engine` 惰性）> Redis 可达（`env != "test"` 时装配执行器）。
- 迁移在发布流程中单独执行 alembic，不随进程启动自动跑。
- 本服务**没有** `deployment.md`：部署侧的权威描述是 `docs/联调口径/env.md`（端口 / 变量 / 编号）与 `README.md` §4.3（网关接入与端口），本文件不另立一份。

## 12. 可观测与运维

### 12.1 指标：缺失（如实登记）

**本服务未引入任何指标组件**：`pyproject.toml` 里没有 prometheus / OpenTelemetry / micrometer 类依赖，源码里没有 `/metrics` 端点，`/health` 只做进程存活（**没有** `/health/ready`，不检查 MySQL / Redis / 通道可达性）。因此：

- 本文件**不描述任何监控面板、指标名或告警规则**——它们不存在。
- `README.md` §4.2 写的「OCR 通过率 / 预警准确率作为业务级监控指标」是**目标态**，M1 没有落地，不得读成既成事实。

### 12.2 当前替代手段

| 手段 | 能回答什么 |
|---|---|
| 结构化 JSON 日志（12 字段 + `traceIdSource`） | 一次请求的完整路径；按 `traceId` 串起「网关 → 本服务 → 通道」 |
| 结构化 `reason` 字段 | 同为 `4003` 的六种成因可分辨（脱敏声明缺失 / 图像不可解码 / 图像源缺失 / 声明非法 / 区域非法 / 脱敏结果缺失） |
| 启动装配日志 | 已注册处理器数量、并发上限、租约、通道形态、**图像源形态**——「通道装配成功」不等于「链路可用」 |
| 执行器死亡 ERROR 日志 | 「执行器已死、进程还活着」这一最坏形态；没有它，进程存续期间一行日志都不会有 |
| 业务码分布（人工按日志聚合） | `4003` 与 `5002` 分别计数（失败码已落 `ai_task.error_code`） |

### 12.3 排障路径（现象 → 先看什么）

| 现象 | 先查 |
|---|---|
| 提交返回 `4003` 且 `reason=image-source-missing` | 默认是 M1 图像源进程内空源；启用本机 mock 对象存储替身时还可能是未上传/签名失效/重启丢失。不是通道故障；真实 OSS 仍未接入，等 OSS 接入 |
| 提交返回 `4003`，`reason=redaction-declaration-missing` | 图像里没有声明敏感区域 ⇒ 按 fail-closed 拒绝外发；查检测器形态 |
| 同一任务反复失败 | 看 `ai_task.error_code` 与 `model_meta`：区分「通道失败」与「任务超时」 |
| 任务停在 `PROCESSING` 不动 | 查执行器是否存活（启动日志 + 死亡 ERROR）、Redis 是否可达、`attempt` 是否已超上限 |
| 日志串不起来 | 看 `traceIdSource`：`generated` 说明网关没注入 `X-Request-Id`，问题在网关而不是本服务 |
| 进程起不来 | 看启动那条 ERROR 的结构化阻断项清单（字段名 + 原因，不含取值） |
| 严格按时间点复现不了 | 任务级结论取的是任务行里的**阈值快照**，不是当前配置——换配置不会改历史结论 |

### 12.4 运维动作

重启即恢复（无本地状态）；扩容只影响并发度，不影响正确性（租约保证不重复处理）；`/health` 只能证明进程活着，**不能证明依赖可用**——这是当前探针的已知边界。

## 13. 测试与验收

### 13.1 测试分层

| 层 | 目录 | 覆盖什么 |
|---|---|---|
| 单元 | `tests/unit/` | 纯函数与横切件：置信度分级、有效期比对、状态机、发号、信封、错误码映射、日志 schema、配置校验、通道选择器、护栏 |
| 接口 | `tests/api/` | 路由行为：受理、轮询、采纳、习惯计算、契约一致性、降级分支 |
| 仓储 | `tests/repository/` | 分表路由、四源结构比对、仓储约束（只增不改、写回 0 行） |
| 结构 | `tests/structural/` | 源码 AST 扫描：脱敏不得吞异常、注册表不得逐类型分支、`core` 依赖面、pytest 配置承诺 |
| 集成 | `tests/integration/` | 需要真实 MySQL / Redis 的端到端用例，**默认不执行**（`addopts` 已带 `-m "not integration"`） |

### 13.2 判据形态（本服务的测试取向）

- **现读权威文档再比对**：状态机三元组、注册表键集合、`result_schema` 名字、网关操作路径都从 `er.md` / `openapi.yaml` 现读后比对，期望值不抄成常量（抄进测试就只剩「抄得对不对」）。
- **判别力自证**：关键判据配一条「忠实反转实现 ⇒ 该判据必红」的用例，证明它不是在空转。
- **契约与实现漂移的机械判据**：如「契约该 path 的成功码 == 路由对象的 `status_code`」这类用例，才是防漂移的落点。
- **不写用例数**：数量以测试报告为准，本文件不复述（14 号规范 §五 第 3 条）。覆盖率下限取自 `pyproject.toml` 的配置，不在此重述。

### 13.3 验收口径

本文件的验收是「结构与引用可机验」而非「内容质量达标」：章节齐备、每章非空、附录自检命令引用的脚本真实存在、`METHOD /服务/路径` 可解析（见附录 B）。内容质量由评审清单承担，不设字数阈值。

### 13.4 已知验证盲区（如实登记）

- 只读从库：本机只有一个 MySQL 实例，读写分离是「地址可配」，主从延迟与从库一致性**未验证**。
- 真实图像脱敏：M1 用「按声明遮盖」的替身，真实人脸 / 车牌检测**未接入**，故「真实图像一定能被检出」未被证明。
- 真实 OSS 直传：`uploadUrl` 默认是占位域名，只能验「签发字段与契约一致」，不能验「字节真的到了 OSS」。启用本地 mock 对象存储替身后可验「本机 mock 上传 → 取图 → mock 识别 → 任务 SUCCEEDED」的 mock 闭环（mock-only 端点不进 openapi），但**仍不是真实 OSS**，F4 / G-1 仍开。
- mock 识别与真实视觉检测：`MockOcrProvider` 只按 `imageKey+docType` 哈希造字段、不读图像字节，识别结果是 mock 哈希模拟值，**非真实识别**；真实人脸 / 车牌检测未接入，脱敏仅认带 `aicore_redactions` 声明的专用 PNG。
- 指标与告警：无组件、无判据。

## 14. 技术债与演进

### 14.1 未交付 operation 的去向（11 条）

| 组 | 条数 | 缺什么 | 去向 |
|---|---|---|---|
| 视觉审核（K-03） | 4 | 路由 + 处理器 + 结果映射（表与 `verdict_repo` 已就绪） | M2：`VISION_REVIEW` 从预留位转实现 |
| 图像问答（K-04） | 1 | 路由 + 处理 + 留痕写入（`vision_qa_log` 已就绪） | M2 |
| 后厨异常（K-05） | 2 | 路由 + 处理器（复用复核流） | M2/M3 |
| 风险（K-06） | 3 | 自建模型通道 + 路由 + 结果表落库 | M3 |
| OCR 纠错（K-01 闭环） | 1 | 写入口（表与仓储已就绪，无生产调用方） | M1 收尾 |

### 14.2 能力缺口清单

| # | 缺口 | 后果 | 去向 |
|---|---|---|---|
| G-1 | 真实对象存储未接入（取图 / 直传 / 脱敏落点都是替身） | 默认路径真实提交在取图处 `4003`；已增加本地 mock 对象存储替身只补「本机 mock 闭环」的字节通路，**不关闭 G-1** | 接 OSS 后替换三个替身实现，路由与契约字段不动 |
| G-2 | 真实人脸 / 车牌检测未接入 | R-03 的检测能力未被证明 | 接检测器 |
| G-3 | 指标与就绪探针缺失（无 `/metrics`、无 `/health/ready`） | 容量与故障只能靠日志人工聚合 | 引入指标组件并扩就绪检查 |
| G-4 | 服务内限流 / 配额 / 预算无执行点 | 成本失控时无护栏、无告警 | `core/ratelimit.py` / `core/budget.py` 落地 |
| G-5 | MQ 未接入（任务队列与结论回写） | 结论回写链路不通，CRED / DASH 收不到事件 | 接 MQ + `port/{cred,dash,events}.py` |
| G-6 | 准确率闭环未端到端：纠错无写入口、评估集标记恒假 | 「阈值 / Prompt 调优」只有结构没有闭环 | 补纠错写入口 + 评估集置真接口 |
| G-7 | 视觉 / 风险业务逻辑未实现 | 四类任务类型只有一类能跑 | 按 14.1 里程碑推进 |
| G-8 | 只读从库未验证 | 读写分离只是「地址可配」 | 有真实从库后补延迟与一致性判据 |
| G-9 | `core/security.py` 仍是占位，内部 Token 校验落在路由里 | 两处口径将来可能分叉 | 收敛到 `core/security.py` |
| G-10 | `spanId` 恒空、无分布式追踪 | 跨服务链路只能靠 `traceId` 人工串 | 平台级接 OTel |

### 14.3 演进顺序建议

先补 G-1 / G-2（否则 M1 的 OCR 链路在真实环境跑不通），再补 G-6（闭环的最后一段），然后 G-5 + G-4（成本与回写护栏），最后按里程碑推进 G-7。G-3 建议与 G-4 同批做：预算护栏没有指标就是「配了但看不见」。

## 附录

### A. 术语

| 术语 | 含义 | 出处 |
|---|---|---|
| 任务（`ai_task`） | 异步 AI 任务的唯一事实源，按月分表 | `er.md` §6.1 |
| 领取 / 租约（Claim / Lease） | Redis 原子锁 + 心跳续期，保证同一任务只被一个实例处理 | `core/lease.py` |
| 退避（Defer） | 失败后延迟重试的独立键，不占租约、不给事实源加列 | `core/lease.py` |
| 尝试计数（`attempt`） | 领取次数，落 Redis（`ai_task` 无 attempts 列） | `core/lease.py` |
| 血缘（`model_meta`） | 通道 + 供应商 + 模型版本 + Prompt 版本 + 当次阈值快照 | `er.md` §6.1 |
| 阈值快照 | 受理时冻结进任务的置信度阈值，执行期只用它判级 | `service/task/confidence.py` |
| C8 / R-05 | 平台红线「AI 只标记不决策」 | `README.md` §2 |
| R-03 | 数据分级授权：图像脱敏前置 | `README.md` §2 |
| 服务端间接口 | 不经网关的内部接口，登记在契约 `x-external-interfaces` | `openapi.yaml` 同名字段 |
| 组合根 | `main.py`，唯一允许跨层装配的地方 | `main.py` 模块 docstring |
| 现读比对 | 测试从权威文档现读期望值再比对，不抄成常量 | `tests/` 的既有写法 |

### B. 自检命令

在仓库根执行（PowerShell 5.1 下读中文请带 `-Encoding utf8`）。每条都可直接复制；预期结果写「退出码 + 一句可核对的输出特征」。

| 校验目的 | 命令 | 预期结果 |
|---|---|---|
| 章节完整性 + 裁剪标记 + 自检脚本路径 + 路径可解析 | `node scripts/check-service-tech-docs.mjs` | 退出码 0；输出含本服务（`aicore`）的通过行，不出现本文件的缺章 / 空章 |
| 同上，机器可读 | `node scripts/check-service-tech-docs.mjs --json` | 退出码 0；JSON 内 `problems` 为空即通过 |
| `E-` / `P-` / `C-` 编号全仓可解析 | `node scripts/check-doc-consistency.mjs` | 退出码 0；PASS 计数含本文件 |
| 契约与文档状态一致 | `node scripts/check-doc-contract-status.mjs` | 退出码 0 |
| 契约 ↔ 产物漂移（只报告） | `node scripts/check-contract-drift.mjs --report` | 退出码 0；已知落后项逐条打印 |
| 文档内 operation 引用（小程序侧范围） | `node scripts/check-doc-operation-refs.mjs` | 退出码 0（本服务不在该脚本的扫描范围内，此条只证明全仓入口未被本文件破坏） |
| 四条分层契约 | 在 `services/aicore` 下：`.venv/Scripts/lint-imports.exe --config .importlinter --no-cache` | 退出码 0；输出 `Contracts: 4 kept, 0 broken` |
| 契约与实现漂移的定向判据 | 在 `services/aicore` 下：`.venv/Scripts/python.exe -m pytest tests/api -q -p no:cacheprovider` | 退出码 0；小结行显示全部 passed |
| 分层与红线的源码判据 | 在 `services/aicore` 下：`.venv/Scripts/python.exe -m pytest tests/structural -q -p no:cacheprovider` | 退出码 0；AST 扫描全过 |
| 结构三源比对（DDL / `er.md` / SQLAlchemy 元数据） | 在 `services/aicore` 下：`.venv/Scripts/python.exe scripts/compare_schema.py` | 退出码 0；无差异行 |
| 变更与规范自检 | `openspec validate --all --strict` | 退出码 0 |

**使用边界（如实登记）**：① 门禁只对登记表内「已交付」的服务判红；`docs/技术文档索引.md` 的 `aicore` 行已为「已交付」，上表前两行因此对本文件逐次生效——实跑输出 `aicore(进程型): 章节 15/15 · 自检命令 5/5 · 路径引用 4/4`，汇总 `PASS 410 / FAIL 0 / SKIP 2`，退出码 0。② `lint-imports` 必须用本服务 venv 的控制台脚本：`python -m importlinter.cli lint-imports` 会**静默 exit 0 什么都不做**。若该控制台脚本被执行策略拦下（本机实测过一次），等效入口是 `.venv/Scripts/python.exe -c "import sys; sys.argv=['lint-imports','--config','.importlinter','--no-cache']; from importlinter.cli import lint_imports_command; sys.exit(lint_imports_command())"`，预期输出同为 `Contracts: 4 kept, 0 broken`（本条已实测，64 files / 145 dependencies）。③ 门禁对 operation 路径只认契约顶层 `paths:`，`x-external-interfaces` 里的路径不在校验范围（本文件 §7.4 因此改用分列表格）。

#### 人工核对（契约与库表一致性）

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 表数量与表名 | `services/aicore/docs/er.md` 实体清单 | 逐表一一对应，无增无减 |
| 分片键与分表策略 | `services/aicore/docs/er.md` 的分库分表方案节 | 分片键与「哪些表按月」结论一致 |
| 事务边界与幂等键 | `services/aicore/docs/er.md` 的关键设计约定节 + 本文件对应章 | 表述互相引用且无矛盾 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### C. 章节骨架对照

本文件的 15 个 H2 与 `docs/standards/14-服务技术文档规范.md` §二 逐字对应：文档元信息 / 服务定位与边界 / 架构总览 / 代码结构与分层 / 领域模型 / 关键链路 / 接口契约 / 数据与存储 / 横切机制 / 非功能与容量 / 配置与部署 / 可观测与运维 / 测试与验收 / 技术债与演进 / 附录。相对顺序固定，跨服务可逐章对照；章内 `###` 小节可自由增删，不影响骨架判定。
