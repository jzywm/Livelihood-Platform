# 助手服务（ASSIST · Assistant）

> 微服务说明文档 · 依据《产品需求文档》（PRD v2.3）与《产品设计文档》（PDD v1.0（基线））编写
> 本文档用于明确该微服务的**功能与质量基线**，支持后续扩展开发。功能口径以 PDD §5.7 / §6.4.12 为准，需求口径以 PRD §5.12（J 组，J-01~J-13）与 `27-智能助手Agent需求.md` 为准。

## 1. 服务概述

- **服务标识**：`assist`（助手服务）
- **服务定位**：三端复用的**智能助手侧边栏**，执行「脱敏 → 意图 → 动作」，平台硬护栏强制。
- **对应模块**：J 智能助手（J1~J6 / J13 / J15，J-01~J-06 / J-13 / J-15）。
- **里程碑**：M1 交付。
- **实现载体 / 技术栈**：**独立 Python 服务**（Python 3.12 + FastAPI，服务内显式编排；httpx / Pydantic / uvicorn/gunicorn），经统一鉴权 / 内部接口取数、**不直连主站数据库**。编排为服务内显式链路（脱敏 → 意图 → FAQ/LLM → 内容安全 → 动作），**未引入 LangChain 自由工具 / 函数调用**（R-05/C8）。
- **三端分布**：消费端（深度：指导 / 跳转 / 推荐）· 经营端（基础问答）· 监管端（基础问答）。
- **未成年人保护环节**：本服务承担「内容年龄限制（未成年人场景额外敏感词与年龄限制）」；跨服务统一出口见 DASH（A-08 违规入场高频举报聚合）。
- **依赖服务 / 外部依赖**：ACC / CRED / TRACE（内部接口取数）、PROFILE（推荐画像输出）、LLM（DeepSeek 开放平台）。
- **核心状态机**：智能助手对话（会话 30 分钟 TTL 自动清空；兜底 FAQ → 人工入口 G1；合规脱敏前置、不出域、内容安全、非竞价推荐、理由透明）。

## 2. 背景条件

- **需求背景（解决什么问题）**：三端共同痛点「不会使用这个工具」（使用门槛高、上手成本高、求助无门）与「不知道挑选哪一个对象」（选择困难）（PRD §4.0）。助手用自然语言降低使用门槛，把「翻多级菜单」变成「一句话直达」。
- **前置条件（本服务运行前提）**：
  - 用户已登录，助手侧边栏常驻可见；脱敏前置；
  - 仅依赖平台流程与文档，不编造事实。
- **平台红线约束（本服务需强落地）**：
  - R-06 对话数据合规——脱敏前置、数据不出域、不沉淀原文、日志 ≤30 天、内容安全（AC-C6）；
  - R-05 / C8 AI 只标记不决策——不开放 LangChain 自由工具 / 函数调用；
  - 非竞价推荐、排序不因画像差异化（不杀熟）。
- **里程碑边界**：M1 消费端深度 + 三端基础；ASSIST 与 AICORE 为平台 Agent/AI 侧唯一 Python 承载，**独立部署单元 + 独立流水线环节**（同在 monorepo，与 AICORE 同构）。原「独立仓库 + 独立 CI/CD」表述 2026-11-08 更正——拆仓会破坏 openapi 的 `../../_common` 相对引用与仓库级门禁（commit-check / CODEOWNERS），而「独立」的真实诉求是独立进程部署与舱壁隔离（见本文 §4.2）。

## 3. 主要功能

### 3.1 使用指导（分角色 FAQ + 步骤引导）

分角色知识库 + 步骤式引导，答案绑定平台流程与文档、不编造，标注「以页面为准」。

### 3.2 页面跳转（意图导航）

自然语言 → 平台内部页面直达，仅白名单路由、跳转前二次确认、不对接外链、越权页面 2002 拦截。

### 3.3 对话内商品推荐（透明理由）

按规则排序推荐商品（信用 40% + 溯源 30% + 价格 20% + 好评 10%）并输出透明理由，非竞价、不杀熟、无付费置顶；叠加 PROFILE 的授权画像**与习惯 / 购买影响因素权重**（J-09 叠加不替代，**价格与画像无关**，2026-09-16 增）。

### 3.4 澄清式导购

模糊意图经模板化追问后输出 ≤5 个带理由对比，不臆断需求、可一键跳选品 / 详情。

### 3.5 会话上下文与人工兜底

会话内指代理解，30 分钟超时清空、不留跨会话记忆；无法识别走 FAQ → 人工入口（G1），不纯 AI 硬答。

### 3.6 内容安全与幻觉管控

输出过内容安全过滤与事实校验，防幻觉、标注「平台助手生成，请以页面信息为准」；未成年人场景额外敏感词与年龄限制。

## 4. 非功能性需求要求

### 4.1 全平台通用基线（所有服务共同遵守）

- **规模**：覆盖 ≈840 万；注册 ≥600 万、MAU ≥200 万、商户/机构 ≥10 万、DAU 峰值 ≈120 万。
- **性能**：API P95 ≤500ms / P99 ≤1s；**AI 类同步 P95 ≤3s**（按异步任务设计）。
- **可用性分级 SLO**：L1 ≥99.95% / L2 ≥99.9% / L3 ≥99.5%。
- **容灾**：同城双活 + 异地灾备，RPO ≤15min、RTO ≤30min（L1）。
- **安全**：等保三级 + OWASP ASVS L2；TLS 1.2+；密钥 KMS/HSM。

### 4.2 本服务专项要求

- **可用性 / 降级**：LLM 不可用 → 回退 FAQ 规则库 + 人工入口（G1），不纯 AI 硬答；LLM 健康检查恢复。
- **性能 / 成本**：交互链路同步、非交互任务异步化（RabbitMQ `assist.task` + 重试/DLQ）；FAQ 规则库命中优先（高频兜底，降时延降成本）；对话流式输出；Redis 令牌桶按账号限流（防滥用）。
- **隔离与舱壁**：Python 侧 asyncio 异步并发 + 独立进程部署，与主站 JVM 资源天然隔离；第三方调用超时 / 重试 / 熔断护栏由 Sentinel 网关或自研限速器承接。
- **数据合规（R-06）**：脱敏前置（正则 + 实体识别）；数据不出域；不沉淀原文；对话日志 ≤30 天脱敏自动清理；内容安全过滤。**留痕三档（2026-11-08 固化）**：① 用户输入**原文绝不落盘**（仅在内存存活到脱敏完成，不进日志、不进 MQ 载荷）；② **脱敏后文本**可进对话留痕（≤30 天自动清理）；③ 安全审计事件（内容安全命中 / 限流 / 越权 / 配置变更）走 WORM 通道，且**不含对话内容**。
- **安全护栏**：编排为服务内显式链路（未引入 LangChain 工具调用），平台硬约束（脱敏前置 → 白名单路由 → FAQ 规则 → 内容安全 → 非竞价 → 审计日志）在编排之外强制执行，不开放自由工具 / 函数调用；密钥经 KMS/环境变量注入，不入库不入日志。
- **可观测**：业务指标 = 意图命中率 / 跳转成功率 / 推荐采纳率（脱敏）；运维专用 `GET /metrics` 暴露 Prometheus 文本指标，traceId 与主站透传一致（OTel/SkyWalking 导出待接，见 tasks 10.x）。

### 4.3 配置键清单（Nacos 配置中心，M1 即引入）

> 依据：PDD §3.1（Nacos **M1 即引入**，2026-11-08 回改）、`er.md` §5.5。统一入配置中心，热更新、灰度可回滚、变更留痕（审计）。

| 配置键 | 内容 | 变更影响 |
|---|---|---|
| `assist.route.whitelist` | 意图键 → `route` + 允许角色 + `needConfirm` + 确认文案（白名单，不对外链） | 跳转可达范围；越权仍返回 2002 |
| `assist.quick-actions` | 快捷操作卡（按登录角色下发，角色不可用不下发） | 侧边栏卡片集合 |
| `assist.faq.rules` | 分角色 FAQ 规则库（匹配模式 / 答案 / 可见角色 / 引用来源，见 `faq-knowledge-base.md`） | 命中率与 LLM 降级能力 |
| `assist.recommend.weights` | 推荐权重（信用 40 / 溯源 30 / 价格 20 / 好评 10）与候选阈值（信用分 ≥80） | 排序结果（非竞价、不改价格） |
| `assist.switches` | 降级与护栏开关（LLM 可用性、内容安全强度、未成年人敏感品类集合、限流阈值） | 降级链路与合规强度 |

> `route` 取值以 `apps/pc` 路由表为准、由配置下发，**不在代码内硬编码**（2026-11-08 固化，见 `er.md` §3 白名单路由约定）。

### 4.4 网关入口与端口（2026-11-21 接入）

- 客户端**不直连** ASSIST：统一入口 `api.example.com/api/v1/assist/**`，经 GATEWAY 验签/限流（AI 档 10 次/分钟/账号）后转发到 `/assist/**`；路由启用 `PreserveHostHeader` 保留原始 Host（对 FastAPI 无行为影响，保持与 ACC 同口径）。
- 监听端口由 `ASSIST_PORT` 指定；**E-09 登记值为 `8082`**，代码缺省 `8000` 仅用于本地直接调试。部署与联调 MUST 显式设 `ASSIST_PORT=8082`，否则网关路由指向空端口，表现为 `503 + 5002`。
- 身份只信任网关注入的 `X-User-Id` / `X-User-Role` / `X-User-Mfa` / `X-User-Jti`（缺 `X-User-Id` → `401 + 2001`）；客户端自带的同名头在网关入口即被剥离。
- 内部接口 `/assist/internal/*`（当前仅 `GET /assist/internal/metrics`，内部 Token 鉴权）**不经网关**：网关 `gateway.internal-paths` 命中即 `404 + 3006`。

### 4.5 前端接入（G-10 助手浮窗，2026-11-24）

- **浮窗入口**：`apps/pc/src/features/assistant/AssistantDock.tsx`；挂载点为 `apps/pc/src/layouts/RootLayout.tsx` 的 `AppShell` 内容槽，已登录且不在 `/auth/*` 时渲染，`position: fixed` 贴右侧，**不占独立路由**（design D1）。
- **调用面**：`packages/api-client` 的 8 个前端 operation —— `chat` / `navigate` / `recommend` / `guide` / `operate` / `listQuickActions` / `createFeedback` / `removeSession`。
- **流式与回退**：`POST /assist/chat` 走 SSE 通道 `streamAssistChat`（处理 `token` / `action` / `done` / `error` 帧与 keep-alive 注释帧，支持 `AbortSignal` 停止）；断流或非 2xx **只回退一次** JSON（`stream=false`）补全同一条消息，再失败进入错误态（design D2）。
- **动作卡与二次确认**：`NAVIGATE` 先用注册表白名单反查 `findAssistantTarget(route, roles)`，命中后再走 `confirmAssistantJump` 二次确认；`OPERATE` 展示步骤卡，仅安全操作给确认跳转；`RECOMMEND` / `CLARIFY` 为标题卡。越权、外链与未命中一律不跳。
- **快捷卡**：打开浮窗时按登录角色拉 `GET /assist/quick-actions`，点击按意图发消息或调 `operate`，结果进入同一消息流。
- **会话连续性**：`sessionId` 存 `sessionStorage`（键 `assist.sessionId`，30 分钟过期，只存 id 不存对话原文）；登出 / 清空时删除本地 id 并调 `DELETE /assist/session`。
- **反馈**：每条助手消息可提交「有用 / 没用」（`POST /assist/feedback`），不做评论输入。
- **白名单缺省**：`assist.route.whitelist` 的代码缺省已对齐前端 6 条 in-scope 页面 —— M-01 `/workspace`、M-22 `/manage/products`、M-25 `/manage/orders`、R-01 `/supervise`、R-02 `/supervise/archives`、R-11 `/supervise/funds`；消费者投诉页仍走 FAQ + 人工入口（G-01），不承诺跳转（design D10）。
- **推荐入口与演示数据**：构建期开关 `VITE_ASSIST_RECOMMEND_ENABLED` **默认 false**；只有显式 `true` 的**演示构建**才显示推荐入口，且入口与结果旁持续标注「**演示数据**」。候选仍是 `MockCatalog` 的 14 条演示数据（其中 10 条达标），**J3 推荐未接真实商品数据**，默认构建不显示入口也不主动调 `POST /assist/recommend`（design D5）；MUST NOT 把演示候选冒充真实商品。
- **联调口径对齐**：以上状态与 `docs/frontend/联调切换清单.md` §0.2 / §3 / §4.3 的 `已接入`（`mock handler`）一致；`ASSIST_PROFILE_PATH` 缺省路径与部署建议见 `docs/联调口径/env.md` E-36 与 `services/assist/.env.example`。

## 5. 参考文档

- 《产品需求文档》PRD §2 背景与目标、§3.4 红线、§5.12（J 组）、§7 非功能需求
- 《产品设计文档》PDD §2.4 模块与服务映射、§3 技术选型、§5.7 助手服务、§6.4.12 接口清单、§7.4 大模型对话合规、§8 非功能设计
- 接口文档（**唯一可手改源**）：`services/assist/docs/openapi.yaml`（OpenAPI 3.0.3，前端接口 8 个；chat 双模式 SSE/JSON；公共组件引用 `services/_common/openapi.yaml`，勿复制内联；出方向依赖见文末 x-external-interfaces 附录）
- **契约版本**：v1.3.0；**接口数**：8 个（按 operation 计，不含 x-external-interfaces 附录）
- 数据库设计说明书（ER + 存储落位 + 数据字典 + 结构设计）：`services/assist/docs/er.md`（口径：不落业务库（边界基准 v1.6 §2.7）；会话 30min TTL、脱敏日志 ≤30 天、不沉淀原文；对齐 openapi.yaml v1.3.0 与《高并发架构演进设计》v1.0 §2/§3）
- Apifox 导入产物（**自动生成，禁止手改**）：`services/assist/docs/openapi.apifox.json`
- 流程时序：`docs/design/diagrams/09-智能助手对话流程-J.md`；需求专项：`docs/需求调研/核心成果/27-智能助手Agent需求.md`
- FAQ 分角色知识库（内容资产与发布流程）：`services/assist/docs/faq-knowledge-base.md`（Owner / 会签 / 角色口径 / 条目模板 / 来源映射 / 校验规则 / 发布与评审；运行时配置键 `assist.faq.rules`）
- 内容安全本地词库（M1 基线，待合规会签）：`services/assist/docs/content-safety-lexicon.md`（分类 / 匹配口径 / 维护发布 / 外部通道建议；运行时随包 JSON + `assist.switches.content_safety_terms` 覆盖）
- 部署与生产化口径：`services/assist/docs/deployment.md`（Redis 独立实例 / RabbitMQ 单节点 vhost `/assist` / Nacos `ASSIST_GROUP` / 审计 WORM 180 天）
- M1 遗留事项收口决策（2026-11-10）：`services/assist/docs/decisions/2026-11-10-m1-closeout.md`（WORM 选型、6 条外部阻塞处置、词库会签、切组/单节点/独立 Redis、归档策略）
