> 本文件是新项目的入口索引：说明这套文档是什么、怎么读、边界在哪。适用对象：你本人、面试官、以及任何第一次接触本仓库的人。

# 民生甄选 · 小程序版（面试展示裁剪版）

## 0. 仓库与命名（必读）

- **仓库根 = `D:\minsheng`**，前端在 `apps/pc`（React 18 + Vite + TS）与 `apps/miniprogram`（uni-app / Vue 3），后端在 `services/*`。
- 历史文档里的 **`miniprogrom`（少一个 `a`）与 `mobile/` 是旧目录名**，本仓已不存在：小程序端代码在 `apps/miniprogram/`，文档在 `apps/miniprogram/docs/`。正文统一写「小程序端」，不再沿用旧拼写。
- 本文与同目录下的 01~13 只描述**裁剪后的形态**；源材料（原工程 PRD/PDD/用例图）在 `docs/_source/`，只作依据、不作必读。

## 1. 这是什么

一句话：**把原「民生甄选」试点工程裁剪成「9 个后端服务 + 1 个 PC 后台（经营/监管）+ 1 个小程序消费端」的可演示版本，并补齐这套只描述裁剪后形态的项目文档。**

原工程（`D:\progrom`）的问题不是代码不行，而是**形态混乱**：16 个业务域里 8 个零代码、29% 的文件是文档、根目录 81 个条目里 59 个是临时产物。本套文档只描述裁剪后的形态，不复述原工程的完整设计。

## 2. 为什么单独一套文档

| 原因 | 说明 |
|---|---|
| 原文档不可直接读 | 720 篇 Markdown / 16.7 万行，其中 67% 集中在 `docs/`，且包含已废弃服务的承诺 |
| 原文档含已裁掉的内容 | 8 个零代码域、被裁的前端卡片、已废弃的网关放行口径，混在里面会误导实现 |
| 小程序端与后台是新增的 | 原工程只有 PC 端（React）；小程序 14 页、PC 后台 19 页的页面与接口映射没有现成文档 |

## 3. 30 秒架构

```
+-------------------------------------------------------------+
|  小程序端（消费端主入口·14 页）                                 |
|  登录 / 首页 / 找好店 / 一店一档 / 红黑榜 / 我的 / 订单 / 助手 …   |
+----------------------------+--------------------------------+
                             | HTTPS  /api/v1/{svc}/**
+----------------------------v--------------------------------+
|  GATEWAY (8081)  唯一入口 · 唯一鉴权点                          |
|  JWT(HS256) + Redis 吊销 / IP·账号·接口三级限流 / 入口净化        |
|  traceId 注入透传 / 统一 Envelope / 超时与熔断                  |
+------+---------------+---------------+---------------------+
       |               |               |
+------v------+ +------v------+ +------v---------------------+
| ACC (8080)  | | CRED (8085) | | ASSIST (8082)  AICORE (8083) |
| 实名·会话族  | | 信用分·红黑榜 | | 对话/导航/推荐   OCR/置信度    |
| 钱包·幂等    | | 档案·价目表  | | (Python)        (Python)     |
| 对账         | | 评分事件     | |                              |
+------+-------+ +------+------+ +------------------------------+
       |                |
+------v----------------v--------------------------------------+
|  MySQL/MariaDB（按服务分库，流水按月分表） + Redis（会话/限流）    |
+--------------------------------------------------------------+
   _common：分片路由 / ID 生成 / 幂等 / 统一信封（依赖库，不起进程）
```

> 上图为消费端主链路。另有四个 Java 服务不在图中：**PROD(8086) 商品 / TRADE(8087) 订单 / DELIVERY(8084) 配送 / PROFILE(8088) 画像**——它们支撑"商品→秒杀→订单→配送→评价→推荐"的电商闭环（见 [02](architecture/02-架构与服务职责.md) §二、§六）。
>
> **网关已接入 8 条路由**：`acc / assist / aicore / cred / delivery / prod / trade / profile`；8 条全部 `ready: true`（`delivery` 本期已落地 4 公开 + 1 内部 operation，38 个公开契约中其余 34 个未交付；SSE / 抽稀 / 分表本期未实现）。端口唯一出处是 `docs/联调口径/env.md` 的 **E-09**。

## 4. 常用命令（详见 [06-环境搭建与本地运行.md](standards/06-环境搭建与本地运行.md)）

```powershell
pnpm install                 # 前端依赖（首次不要加 --frozen-lockfile）
pnpm test                    # 前端单测（2026-12-05 实测，commit c1c7fef：253 文件 / 3156 用例）
pnpm dev:pc                  # PC 后台（Vite，默认 5173）
pnpm dev:mp                  # 小程序端（uni-app H5）
mvn -q verify                # Java 侧：内嵌 MariaDB，无需先装数据库
pytest                       # Python 侧（aicore / assist，各自目录内）
docker compose -f infra/docker-compose.yml up -d   # 起依赖：MySQL 8(3307) / Redis 7(6379)

# Docker 一键起全栈（12 个常驻容器 + H5；2026-12-28 实测，详见 成果/09-源码下载与Docker运行.md）
cp infra/.env.handover.example infra/.env.handover
docker compose -f infra/docker-compose.handover.yml --env-file infra/.env.handover up -d --build
```

> 上面的 `pnpm lint/typecheck/test`、`mvn -q verify`、`pytest` 是**校验与单测**（跑完即退出），不是启动命令。启动只有两种：**Docker 一键全栈**（上一条 compose + `成果/09-源码下载与Docker运行.md`）或**本机分步启动**（`QUICKSTART.md`：`pnpm dev:pc` + `node scripts/run-service.mjs <服务>` + Python uvicorn）。

## 5. 文档导航

> 9 个可部署服务 + `_common` 依赖库的**技术文档已全部交付**，路径统一为 `services/<svc>/docs/tech.md`，骨架与写作口径见 [14-服务技术文档规范.md](standards/14-服务技术文档规范.md)，交付状态登记见 [技术文档索引.md](技术文档索引.md)。表中服务行只给入口，逐章内容以各文件为准。

| 文件 | 读它解决什么问题 |
|---|---|
| [docs/01-项目介绍.md](architecture/01-项目介绍.md) | 为什么开这个项目 / 架构 / 要完成的任务 / 项目基本信息 |
| [docs/02-架构与服务职责.md](architecture/02-架构与服务职责.md) | 9 个服务各自管什么、不管什么、关键机制怎么落 |
| [docs/03-裁剪说明.md](adr/03-裁剪说明.md) | 逐项说明删了什么、为什么删、删了影响谁 |
| [docs/04-接口文档.md](api/04-接口文档.md) | 逐服务接口总表：方法 / 路径 / 用途 / 实现状态 / 契约出处 |
| [docs/05-数据模型与查询方案.md](design/05-数据模型与查询方案.md) | 七个数据域的实体、分片键、索引与查询约束 |
| [docs/06-环境搭建与本地运行.md](standards/06-环境搭建与本地运行.md) | 从零跑起来：版本、端口、依赖、启动顺序 |
| [docs/07-目录结构与命名约定.md](standards/07-目录结构与命名约定.md) | 代码该放哪、叫什么、不许放哪 |
| [docs/08-开发规范与门禁.md](standards/08-开发规范与门禁.md) | 分层规范、提交规范、哪些门禁自动拦 |
| [docs/09-测试与验收.md](standards/09-测试与验收.md) | 每个服务怎么测、多少用例、验收命令 |
| [docs/15-图形化表达与出图约定.md](standards/15-图形化表达与出图约定.md) | 技术问题要用图说清时选哪个技能（archify / diagram-design / visual-explainer）、产物放哪、怎么自检 |
| [docs/10-部署与运维说明.md](design/10-部署与运维说明.md) | 部署形态、环境变量、健康检查、降级 |
| [docs/12-实时物流方案.md](design/12-实时物流方案.md) | 实时位置与轨迹：3 个契约接口、存储、小程序地图实现 |
| [docs/13-Agent推荐设计.md](design/13-Agent推荐设计.md) | 推荐链路：画像 / 商品画像 / 匹配 / 上下文 / ReAct / 工具 / 评估 |
| [docs/11-决策记录.md](adr/11-决策记录.md) | 已定的 33 条决策 + 被否决的选项与理由 + ADR-001 |
| [90-文件清单.md](90-文件清单.md) | 目录树 + 入口级文件索引 |
| [docs/diagrams/README.md](diagrams/README.md) | 图形产物（架构图 / 评审页）清单与自检命令 |
| [apps/miniprogram/docs/01-页面清单与路由.md](../apps/miniprogram/docs/01-页面清单与路由.md) | 小程序有哪些页、路由怎么定、角色怎么隔离 |
| [apps/miniprogram/docs/02-页面接口映射.md](../apps/miniprogram/docs/02-页面接口映射.md) | 每个页面调哪些接口、字段从哪来 |
| [apps/miniprogram/docs/03-技术选型与目录骨架.md](../apps/miniprogram/docs/03-技术选型与目录骨架.md) | 用什么框架（uni-app）、目录怎么摆 |
| [docs/frontend/联调切换清单.md](frontend/联调切换清单.md) | PC 后台从 MSW 切到真接口的逐页清单与判定口径 |
| [docs/frontend/桌面客户端说明.md](frontend/桌面客户端说明.md) | 桌面端（Electron）怎么跑、怎么配后端、怎么出安装包；承载端口/日志位置/故障排查/CSP 口径 |
| [services/acc/docs/tech.md](../services/acc/docs/tech.md) | `acc` 技术文档：账号 / 实名 / 会话族 / 钱包记账的分层、链路与契约台账（14 号规范 §十一 的基准范例） |
| [services/gateway/docs/tech.md](../services/gateway/docs/tech.md) | `gateway` 技术文档：唯一入口的路由、鉴权、限流、超时熔断与 operation 台账（无库服务的裁剪写法） |
| [services/cred/docs/tech.md](../services/cred/docs/tech.md) | `cred` 技术文档：信用分、一店一档、红黑榜与价目表的机制与边界 |
| [services/prod/docs/tech.md](../services/prod/docs/tech.md) | `prod` 技术文档：商品 / SKU / 评价域的结构、链路与 operation 交付台账 |
| [services/trade/docs/tech.md](../services/trade/docs/tech.md) | `trade` 技术文档：订单与托管的状态机、分表与事务边界、交付差额清单与去向 |
| [services/delivery/docs/tech.md](../services/delivery/docs/tech.md) | `delivery` 技术文档：配送单生命周期、位置与轨迹、交付差额登记与去向 |
| [services/profile/docs/tech.md](../services/profile/docs/tech.md) | `profile` 技术文档：画像 7 表的存储结论、习惯/行为采集链路与内部读接口 |
| [services/aicore/docs/tech.md](../services/aicore/docs/tech.md) | `aicore` 技术文档：OCR / 视觉审核 / 任务 Lease，第 4 章按 `.importlinter` 契约写分层 |
| [services/assist/docs/tech.md](../services/assist/docs/tech.md) | `assist` 技术文档：SSE 对话、导航白名单与推荐，分层契约与 aicore 不同（无 repository 层） |
| [services/_common/docs/tech.md](../services/_common/docs/tech.md) | `_common` 机制文档（lib 形态）：信封 / 幂等 / ID 生成 / 分片路由 / Redis 机制五节 |

## 6. 事实边界（本套文档的自我约束）

1. **只写有出处的东西**。接口来自 `services/*/docs/openapi.yaml`，机制来自各服务 `docs/README.md` 与源码，裁剪依据来自实测的代码/文件计数。
2. **真值优先级**：代码与契约 > `openspec/specs/` > `docs/联调口径/`（E/C/P 登记表）> 本套叙述性文档。叙述与前三者冲突时，改叙述，不改事实。
3. **不臆造数字**。用例数、文件数、接口数一律可指向 `BASELINE.md` 的一行或一条可重跑命令；未实测的写「待补充」，不写估计值。
4. **过期即改**。2026-11-30 已按裁剪后的实现全量核对一轮：删除了「已裁服务仍在承诺」「骨架服务被写成已落地」「端口/路由/页面数自相矛盾」等表述；后续任何实现变更都必须同批回写本套文档与 `04`。
