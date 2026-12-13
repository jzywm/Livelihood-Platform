# 信用档案服务（CRED · cred）技术文档

> 本文是 `services/cred` 的技术文档，服务码 `cred`。章节骨架、裁剪规则与写作口径以
> `docs/standards/14-服务技术文档规范.md` 为唯一来源；本文只承载「结构 / 链路 / 机制 / 非功能 / 运维 / 债」
> 这一层判断，契约、库表、端口、基线数字一律引用唯一出处，不在正文复述。
>
> 本文最重要的一条判断写在最前面：**信用分（`credit_score`）的唯一权威写入口径只在本服务**。
> 其他服务要么读接口，要么送评分事件；任何形态的「跨服务直写信用分表」都不被允许。
> 本文在 §1.7（服务定位与边界）与 §8.2 / §8.3（横切机制）各写一次，因为这条边界一旦松动，
> 「信用分」就会同时存在两套算法而无从对账。

## 0. 文档元信息

### 0.1 基本信息

| 项 | 内容 |
|---|---|
| 服务码 | `cred`（与服务目录 `services/cred` 同名，门禁交叉校验此一致） |
| 服务名 | 信用档案服务（Credit） |
| 类型 | `svc` —— 有库 Java 进程（Java 17 + Spring Boot 3.5，模块化单体中的一个域） |
| 端口 | `8085`（口径 `E-09` / `P-27`；原 `8086` 已划归 PROD） |
| 文档状态 | 已交付（首次成稿 2026-12-07），对应 `docs/技术文档索引.md` 的 `cred` 行 |
| 写作依据 | 14 号规范 §二（章节清单）/ §四（裁剪格式）/ §五（禁止事项）/ §六（唯一出处表）/ §七（自检口径） |
| 骨架裁剪 | **无裁剪**：`cred` 属「有库 Java」，14 章 + 附录全章适用，无被裁剪章节 |
| 维护触发 | 包结构、Flyway 迁移、评分事件口径、价目表版本锁、出向端口（ACC / AICORE）替换为真实实现，任一项变化时必须同 PR 更新本文对应章 |

### 0.2 唯一出处表（六行，固定）

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | `services/cred/docs/openapi.yaml` |
| 库表 | `services/cred/docs/er.md` |
| 服务定位与边界 | `services/cred/docs/README.md` |
| 端口与环境变量 | `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

这张表是「本文所有事实从哪来」的溯源入口。本文与该表是**单向依赖**：正文引用表内出处，
不反向定义事实；发现不一致时改本文，不改契约或库表去迁就文档。

### 0.3 与既有文档的引用关系（本文不复制其内容）

本服务目录内**没有** `design.md`、`test-plan.md`、`pojo.md`、`deployment.md`（截至 2026-12-07
只有 `README.md` / `er.md` / `openapi.yaml` 与自动生成的 `openapi.apifox.json`）。因此本文的
「链路」「测试」两章不引用本地设计文档，直接以代码与测试树为准；对象分层口径回指 07 号规范。

| 本文位置 | 引用的既有文档 | 引用的具体节 | 引用方式 |
|---|---|---|---|
| §3 代码结构与分层 | `docs/standards/07-目录结构与命名约定.md` | §2 六包骨架、§6 G-01…G-18 | 只登记规则在本服务的落点，不复述规则条文 |
| §4 领域模型 | `services/cred/docs/er.md` | §3 关键设计约定、§6 数据字典（取值与枚举）、§7 表设计说明书 | 只写概念、状态与不变量，字段与列类型回指该文档 |
| §5 关键链路 | `services/cred/docs/openapi.yaml` | 各 operation 的 `description` 与 `requestBody` | 只写代码当前走向与失败分支，报文结构回指契约 |
| §6 接口契约 | `services/cred/docs/openapi.yaml` | 顶层 `paths` 与文末 `x-external-interfaces` | 只列 operation 与交付状态 |
| §7 数据与存储 | `services/cred/docs/er.md` | §5 分库分表方案、§6 数据字典、§7 表设计说明书 | 只写表名、唯一键要点、事务边界结论 |
| §1 服务定位与边界 | `services/cred/docs/README.md` | §1 服务概述、§2 背景条件、§3 主要功能、§4 非功能性需求要求 | 边界结论以该文档为准，本文只做结构化归纳 |
| §10 配置与部署 | `docs/联调口径/env.md` | `E-09`（端口）、`E-23`~`E-29`（本服务变量）、`E-31`（网关出向） | 只列配置键的语义与缺省行为，取值回指该登记表 |
| §10 本地运行 | `services/cred/DEV_ENV.md`、`services/cred/.env.example` | 全文 | 只写启动顺序与失败口径，命令回指该文件 |
| §9 非功能与容量 | `BASELINE.md` | 平台基线与各服务实测汇总 | 只引用「有无实测」与目标口径，不抄数字 |

### 0.4 阅读路径

- **排障**：§11 可观测与运维 → §8.1 鉴权（401/403 先去过滤器）→ §6.5 错误码 → §5 关键链路。
- **接入联调**：§6 接口契约 → §10 配置与部署（环境变量与启动前提）→ §7 数据与存储（不分片与事务边界）。
- **改代码**：§3 代码结构与分层（G-01…G-18 落点）→ §4 领域模型（状态与不变量）→ §8 横切机制。
- **评审文档**：§0.2 唯一出处表 → 附录 B 自检命令 → §13 技术债与演进。

### 0.5 编号与引用口径

- 本文出现的 `E-` / `P-` / `C-` 编号均来自 `docs/联调口径/`（`env.md` / `pending.md` / `contract.md`）；
  本文**不新增**编号来源。
- 本文出现的 `METHOD /服务/路径` 引用均指向 `services/cred/docs/openapi.yaml` 的**顶层** `paths`；
  服务端间接口（评分事件上报、供应商信用分回写）在契约文末的 `x-external-interfaces` 附录里，
  **不在顶层 paths 内**，本文只写路径、不写「方法 + 空格 + 路径」连写形式，以免被门禁误判为前端 operation。
- 本文**不写**契约版本号、operation 总数、测试用例数、字段类型与表结构；规模一律写「以 `<文件>` 为准」。

---

## 1. 服务定位与边界

### 1.1 一句话定位

`cred` 是平台的**信用事实中枢**：它回答「这家店/这个人/这个供应商可信到什么程度」
（信用分 + 红黑榜），并把这些事实以「一店一档」的形式聚合公示，同时保管商户自主维护的价目表。
它**不是**评分公式的执行者——商户与人员的分数由事件累加、供应商的分数由 TRACE 算好回写，
本服务只做**唯一权威存储 + 唯一写入口 + 脱敏公示**。

以上定位的功能口径以 `services/cred/docs/README.md` §1（服务概述）与 §2（背景条件）为准；
本节把它拆成可被代码验证的「负责 / 不负责」，用于判断一个新需求该不该落在本服务。

### 1.2 本服务负责什么

| # | 职责 | 代码落点 | 对外表现 |
|---|---|---|---|
| 1 | 商户入驻与证照核验建档（A-01） | `application/merchant/MerchantOnboardService`、`MerchantOcrPrecheck` | 一次写 `merchant` + `merchant_archive` + `certificate`，返回 `m_` 前缀商户号 + `PENDING` |
| 2 | 一店一档聚合与公开页（A-02） | `application/merchant/MerchantArchiveQueryService` | `archive` + `priceList` + `commitment` + `ageGate` 四块固定结构，全部脱敏 |
| 3 | 商户档案维护与异常标记（A-03） | `application/merchant/MerchantProfileUpdateService` | 仅本人可改；证照图像更新时清证照类异常标记 |
| 4 | 监管全量档案核验列表 | `application/merchant/MerchantAuditService` | 仅 `REGULATOR`；`certStatus` 由营业执照有效期推导（30 天临期阈值） |
| 5 | 价目表公示与版本留痕（A-04） | `application/merchant/MerchantPriceService` | 只增不改：每次 `PUT` 插一个新版本行，`version` 乐观锁 |
| 6 | 未成年人禁入承诺标注（A-05） | `application/merchant/MerchantCommitmentService` | 仅娱乐/网吧类目可标；`COMMITTED ⇄ REVOKED`，撤销必带原因 |
| 7 | 一人一档与证照核验（A-06） | `application/person/PersonOnboardService`、`PersonArchiveService` | 实名闸门 3001 + 年龄闸门 3010；仅本人/监管可读 |
| 8 | 未成年人禁购标记（A-09，执行在 TRADE） | `application/merchant/MerchantAgeGateService` | 落 `merchant.age_gate_restricted`，本服务只存标记 |
| 9 | 信用分唯一权威存储（A-07） | `application/score/ScoreEventService`、`SupplierScoreService`、`CreditScorePolicy` | 三条写入口（§1.7），其他服务只能读 |
| 10 | 信用分查询（含我的信用分与可申诉扣分） | `application/score/ScoreQueryService`、`ScoreMineService` | 按主体号或登录主体定位，无身份入参 |
| 11 | 红黑榜公示与每日刷新 | `application/score/RedBlackQueryService`、`RedBlackRefreshService` | 阈值 ≥85 红 / <60 黑；每日 02:00 全量刷新，名称脱敏 |

### 1.3 本服务明确不负责什么

| 不负责的事 | 归属 | 边界理由 |
|---|---|---|
| 实名核验、证件 OCR 的真算法 | ACC / AICORE 与第三方 | R-02：证件号只经实名回传，CRED 不自建核验体系（§8.3 / §8.4） |
| 商户/人员信用分的「评分公式」本身 | 各域上报事件（EMP / TRADE / TICKET / AICORE） | CRED 只做 `clamp(旧分 + points)` 的累加，不解释扣分原因 |
| 供应商信用分 T-05 公式 | TRACE（**已裁剪**，口径 `G-2`） | 公式在 TRACE，结果经内部接口回写；TRACE 裁剪后该路径断链（§13 D-04） |
| 下单时的年龄校验 | TRADE | A-09 的执行点在交易侧，CRED 只提供禁购标记 |
| 扣分申诉流程 | TICKET（`D-03` 机制） | 本服务不建第二套申诉，只输出 `appealable=true` 的扣分项 |
| 投诉归集与举报聚合 | TICKET（**已裁剪**） | 本服务只消费「投诉率」快照，不落投诉明细 |
| 预警处置闭环、监管看板 | 不启用 DASH；监管端 4 页复用 CRED + ACC（`docs/architecture/02-架构与服务职责.md` §3） | 本服务只提供只读核验列表，不做「预警 → 核查单 → 归档」 |
| 平台费率公示 | DASH（不启用） | R-07：价目表是**商户**自主维护的价目，与平台费率是两个对象 |
| 资金、订单、履约 | ACC / TRADE / DELIVERY | 与档案域无关 |

### 1.4 上下游

| 方向 | 对象 | 交互方式 | 失败时的口径 |
|---|---|---|---|
| 上游 | 网关（唯一鉴权点） | 透传 `X-User-Id` / `X-User-Role` / `X-User-Mfa` / `X-User-Jti`；`X-Request-Id` | 缺身份头 → 401 + 2001（fail-closed，本服务不自行验 JWT） |
| 上游 | 前端（消费端 / 经营端 / 监管端） | 契约顶层 `paths` 的 operation（§6.2） | 按 §6.5 错误码矩阵返回统一信封 |
| 上游（服务端间） | EMP / TRADE / TICKET / AICORE | 送评分事件（`X-Internal-Token`，口径 `C-13`） | 幂等：同 `source + bizId` 重放返回首次结果；Token 不符 → 401 且不触库 |
| 上游（服务端间） | TRACE（已裁剪） | 回写供应商信用分（`X-Internal-Token`） | 路径保留但**上游不存在**，见 §13 D-04 |
| 下游 | ACC | 读实名结果（实名状态 + 出生日期 + 姓名 + 证件号） | 查询失败按 `UNKNOWN` → 3001 拒绝建档，**不降级**（R-02，§8.3） |
| 下游 | AICORE | 提交证照 OCR 预审，取任务号 | 调用异常只 WARN 放行；商户链路空任务号 → 3003，人员链路不判任务号（§8.4） |
| 下游 | OSS | 校验证照对象键是否存在 | 键不存在 → 3003，不落库（§8.4） |
| 下游 | EMP / TRACE / DASH | 端口已定义，实现全为 stub | 当前不发起真实网络请求（§8.5） |
| 依赖 | MySQL 8（`cred` schema） | MyBatis 手写 `SqlSessionFactory`，DAO 方法持事务 | 未配置 `CRED_DB_URL` → **启动失败**，不提供占位数据源（§10.2） |
| 依赖 | Redis 7（≥6.2） | 幂等存储（`GETDEL`） | 未配置且未开启内存兜底 → **启动失败**（§10.2） |

### 1.5 里程碑边界

- **M1（当前）**：入驻建档、一店一档、档案维护、监管核验、价目表（基础版）、禁入承诺、一人一档、
  信用分查询与红黑榜、评分事件上报、供应商回写接口。
- **M2（契约已声明、能力未尽）**：A-09 禁购标记的执行在 TRADE 侧（本服务只存标记）；
  强实名、维修报价单、后厨直播等完整版随 P1/M2。
- **不做**：预警处置闭环、监管看板、平台费率公示、投诉明细（§1.3）。

### 1.6 平台红线在本服务的落位索引

| 红线 | 含义 | 本文落点 |
|---|---|---|
| R-03 | 数据分级授权：档案脱敏公示，不泄露 L1/L2 | §1.7.4（消费者 vs 监管字段差异）、§8.6（加密/脱敏/日志） |
| R-02 | 实名唯一口径，不降级 | §5.1 闸门顺序、§8.3（ACC 端口与失败口径） |
| R-07 | 价格不因画像差异化：价目表仅展示、平台不代定价 | §4.4（价目表无定价计算）、§13.3（不建议做的事） |
| R-15 | 信用分/红黑榜防刷 | §8.7（限流与缓存现状：缺口）、§13.1 D-06 |

红线条文的原始出处是 PRD §3.4 与 `README.md` §2；本节只做「落在本文哪一章」的索引，不重新定义红线。

### 1.7 信用分唯一权威的写入口径（本服务最硬的一条边界）

`credit_score` 是商户 / 人员 / 供应商信用分的**唯一权威存储**。围绕它只有三条写入路径，
全部在本服务进程内，全部不经过「外部传入最终分」这种形态（供应商回写是唯一例外，且口径受限）：

| # | 写入口 | 入口形态 | 写入口径 | 代码落点 |
|---|---|---|---|---|
| 1 | 评分事件累加 | 服务端间路径 `/cred/score/events` | `score = clamp(旧分 + points, 0, 100)`、`version + 1`、`updated_source = source`；`points < 0` 时向 `deductions` 追加一条 `{reason, points, at, appealable=true}`；**`dims` 不随事件重算** | `ScoreEventService#apply`、`CreditScorePolicy#clamp` |
| 2 | 供应商分整值覆盖 | 服务端间路径 `/cred/score/supplier` | 按 TRACE 报文**原样**覆盖：不夹紧、不按维度反推总分、不补维度；`upsert` 幂等、不新增主体行；`updated_source` 固定 `TRACE`、`deductions` 写空数组 | `SupplierScoreService#writeBack` |
| 3 | 红黑榜刷新 | 每日 02:00 进程内调度 | **只读** `credit_score`、**只写** `redblack`（不写分） | `RedBlackRefreshService#refresh` |

其他服务对信用分的合法接触方式只有「读」：`GET /cred/scores/{subjectId}`（按主体取分）、
`GET /cred/redblack`（榜单）、`GET /cred/merchants/{merchantId}`（档案里的分数快照）。
跨服务读口径已在 `docs/联调口径/contract.md` 登记为 `C-10`（PROD → CRED 只读取数）与
`C-15`（PROFILE → CRED 只读取数）。

#### 1.7.1 为什么「只在本服务写」是硬边界而不是风格偏好

- **算法唯一性**：事件累加只有一处实现（`ScoreEventService`），夹紧只有一处实现（`CreditScorePolicy`）。
  如果允许外部直写表，同一主体的分数就会有两套来路，而 `version` 乐观锁只防并发、不防「谁写的」。
- **可追溯性**：每次写入都落 `updated_source`（来源服务）与 `version`，扣分还落 `deductions.at`。
  跨服务直写会让「这个分数怎么来的」永久失去答案。
- **防刷（R-15）**：事件上报是唯一入口，才能在这里做幂等去重（`source + bizId`）与审计留痕。
- **契约层已固化**：`openapi.yaml` 的 `x-external-interfaces` 只声明「上报事件」与「回写供应商分」两个方向，
  没有任何「写商户/人员分数」的通道。

#### 1.7.2 供应商回写为什么是「覆盖」而不是「累加」

供应商分的 T-05 公式（资质 / 履约 / 口碑 / 贡献四维）在 TRACE，CRED 拿到的是一次计算的**结果**，
没有「旧分 + 增量」的语义。所以这条入口**刻意不做三件事**：不夹紧（夹紧是事件累加的口径，不是回写口径）、
不按 `dims` 权重反推总分（那会让 CrED 变成第二个公式实现）、不补默认维度
（四维是 TRACE 的产物，本服务只校验「非空且元素有 name/score」）。
同一供应商重复回写只覆盖分值/维度/`trusted` 并自增 `version`，**不新增主体行**。

#### 1.7.3 红黑榜是「分」的派生视图，不是第二权威

`redblack` 表存的是**榜单快照**（主体、榜别、分数、原因、品类、生效时间），分数由刷新任务从
`credit_score` 抄写。因此：榜单里的分数**不构成权威**，`credit_score` 与 `redblack` 不一致时以
`credit_score` 为准，处置方式是下一次刷新覆盖快照，而不是反写分数。

#### 1.7.4 R-03：一店一档的「消费者视图 vs 监管视图」差异

两条读路径共用同一批脱敏后的快照数据，差异在**范围**与**可筛条件**，不在「谁看到明文」：

| 维度 | 消费端一店一档 | 监管端核验列表 |
|---|---|---|
| operation | `GET /cred/merchants/{merchantId}` | `GET /cred/merchants/audit` |
| 范围 | 单店聚合（archive + 价目 + 承诺 + 禁购） | 辖区全量分页（按行业 / 证照状态 / 关键词筛） |
| 名称 | `MaskingPolicy.maskName` 脱敏（`张*` / `李*华`） | 同口径脱敏，**不因是监管而放宽** |
| 证照号 | 只出脱敏形态（`91130100**********`） | 列表项**不含**证照号，只含 `certStatus` 推导结果 |
| 法人 / 证件号明文 | 不返回（`legal_person` / `license_no_hash` 永不出接口） | 同左 |
| 差异来源 | — | 范围更广 + 证照状态可按 `validTo` 推导筛选 |

**如实登记的缺口**：当前实现**没有**「监管看 L1/L2 明文」的通道，也没有「监管专用解密视图」。
若业务方后续要求监管端原文核验，需要新开操作并同步改契约与本文——现在没有任何代码支持它
（§13 D-05）。这条必须在评审时说清，不能让人误以为「监管角色就能看到明文」。

---

## 2. 架构总览

### 2.1 一段话说清形状

`cred` 是一个**有状态依赖但进程无状态**的 Spring Boot 进程：请求从网关进入后先过一层
「内部 Token 过滤器」（只对两个服务端间端点生效，order 0），再过一层「可信身份头过滤器」
（仅 `dev` profile 注册，order 1），进入 `controller` 做参数解析与视图投影，再由 `application`
的用例编排；数据访问走手写 `SqlSessionFactory` + 8 个注解式 Mapper，**事务边界在 DAO 方法自己手里**
（一方法一 session、跨表写一次 commit）；外部依赖（ACC / AICORE / EMP / TRACE / DASH / OSS）
全部经 `application/port` + `infrastructure/gateway` 的 stub 隔离，当前**不发真实网络请求**。
进程内另有一个 `@Scheduled` 任务，每日 02:00（Asia/Shanghai）全量刷新红黑榜。

### 2.2 进程内组件图

```text
                     +---------------- 网关（唯一鉴权点，本进程之外） ----------------+
                     | 验签 JWT / 注入 X-User-* / X-Request-Id / 限流 / 路由 /api/v1/cred/** |
                     +-----------------------------+---------------------------------+
                                                   | HTTP（直连 8085 亦可，服务间不过网关）
 +-------------------------------------------------v-------------------------------------------------+
 | cred（Spring Boot，可多实例；状态在 MySQL）                                                        |
 |                                                                                                   |
 |  Filter order 0  InternalTokenFilter     /cred/score/events、/cred/score/supplier 的 X-Internal-Token |
 |  Filter order 1  TrustedHeaderAuthFilter /cred/*，仅 dev profile：四头 -> AuthContext              |
 |         |                                                                                         |
 |         v                                                                                         |
 |  controller/    参数解析（CredRequests）、视图投影（*View）、Envelope；GlobalExceptionHandler      |
 |         v                                                                                         |
 |  application/   merchant / person / score 三组用例；port/ 出向端口定义                            |
 |         v                                                                                         |
 |  domain/        model（枚举）+ service（纯策略：分数/维度/脱敏/证照/规则）+ support（异常/业务号）  |
 |         v                                                                                         |
 |  repository/    8 Mapper + 8 DAO（DAO 持事务边界）+ CredDaoSupport（工厂）                         |
 |  infrastructure/ auth（身份过滤器）/ web（内部 Token）/ crypto（AES-GCM + HMAC）/ gateway（stub 适配）|
 |  config/        显式装配（DataSource / Flyway / Redis / IdGen / Idempotency / 过滤器 / 调度）        |
 |  pojo/          bo / dto / entity / vo                                                             |
 +-----+--------------------+---------------------+----------------------+---------------------------+
       |                    |                     |                      |
 +-----v-----+      +-------v-------+     +-------v-------+     +--------v--------+
 | MySQL 8   |      | Redis 7(≥6.2) |     | AICORE / ACC  |     | OSS（仅对象键） |
 | cred schema|      | 幂等记录      |     | 端口 stub     |     | 端口 stub       |
 | 8 张表     |      | GETDEL        |     | 不发网络请求  |     | 只校验键存在    |
 +-----------+      +---------------+     +---------------+     +-----------------+
```

> 图只表达依赖方向，不代表部署数量。`config` 是装配包（G-01 允许集合内的第七个顶层目录），
> 不承载业务逻辑；六包骨架（`controller / application / domain / infrastructure / repository / pojo`）
> 的落点与偏差见 §3。

### 2.3 请求处理链（顺序即语义）

| 顺序 | 组件 | 职责 | 失败时的对外表现 |
|---|---|---|---|
| 1 | `InternalTokenFilter`（order 0，只挂两条内部路径） | 校验 `X-Internal-Token`；期望值为空即一律拒绝（fail-closed） | 401 + 2001，**不进入**下游 FilterChain，不触库 |
| 2 | `TrustedHeaderAuthFilter`（order 1，`/cred/*`，仅 `dev` profile） | 必须有 `X-User-Id`；角色缺失/未知 → 403；把四头装进 `AuthContext` 请求属性 | 401 + 2001 / 403 + 2002 |
| 3 | `controller/` | 业务号前缀解析（`m_` / `p_`）、分页归一、监管角色校验、视图投影、`Envelope` 包装 | 抛 `CredBusinessException`（平台既有码） |
| 4 | `application/` + `domain/` | 用例编排、幂等、夹紧、版本锁、脱敏 | 同上；`GlobalExceptionHandler` 统一映射 HTTP 状态 |
| 5 | `repository/` / `infrastructure/` | MyBatis DAO（方法内 session）、Redis 幂等、stub 端口 | 真实 SQL 失败 → 500 + 5001；其它未受控 → 500 + 5000 |

两条过滤器都显式声明 `DispatcherType.REQUEST`，避免 `FORWARD` / `ERROR` 派发重入导致 Token 校验
被跳过或被执行两次（与 ACC 的同口径裁决一致）。

**生产不注册身份过滤器的含义**：`DevAuthConfiguration` 带 `@Profile("dev")`，生产 profile 下
`TrustedHeaderAuthFilter` 不存在，`X-User-*` 的可信性**完全由网关保证**。因此
「生产环境绕过网关直连 CRED 端口」等于放弃业务级鉴权，属于部署红线（§10.3）。

### 2.4 外部依赖与降级

| 依赖 | 是否可缺省 | 缺省时的行为 | 关联章节 |
|---|---|---|---|
| MySQL | **否** | `cred.db-url` 为空 → 启动期 `IllegalStateException`，不提供占位数据源 | §10.2 |
| Redis | 仅测试可 | 空 URI 且 `allow-in-memory-redis=false` → 启动失败；测试置 `true` 走进程内 Map | §7.6、§10.2 |
| ACC（实名） | 端口可为 stub | 当前**无条件**装配 `StubAccPort`（常量 `VERIFIED`），地址不参与选择；真实实现未落地 | §8.3 |
| AICORE（OCR） | 端口可为 stub | 当前**无条件**装配 `StubAicorePort`（返回占位任务号），地址不参与选择；真实实现未落地 | §8.4 |
| OSS | 端口可为 stub | `StubOssPort` 只按规则判定对象键形态 | §8.4 |
| EMP / TRACE / DASH | 端口可为 stub | `TracePort` / `DashPort` 无调用点；`EmpPort` 有调用点（`PersonArchiveService`，§8.5） | §8.5 |
| 网关 | 否（生产鉴权来源） | 绕过网关即失去身份头校验 | §2.3、§10.3 |

### 2.5 定时任务

| 任务 | 触发 | 行为 | 多副本语义 |
|---|---|---|---|
| 红黑榜全量刷新 | `@Scheduled(cron = "0 0 2 * * *", zone = "Asia/Shanghai")` | 扫 `credit_score` 的榜单候选 → 上榜 upsert / 落榜删除 → 一次 commit | 多副本各自触发一次；结果幂等（`uk(subject_type, subject_id)` upsert + 落榜删除），只多耗连接（§13 D-08） |

cron 与 zone 是 `CredScheduleConfiguration` 的常量（`DAILY_REFRESH_CRON` / `DAILY_REFRESH_ZONE`），
单测以反射断言注解值与常量逐字一致，避免「注解改一处、文档仍是旧值」。

---

## 3. 代码结构与分层

### 3.1 六包骨架 + 装配包

本服务按 07 号规范的**六包骨架**组织，另加一个 `config` 装配包（G-01 的允许集合共七个顶层目录）。

| 顶层包 | 本服务职责 | 关键子包 | 允许依赖（G 规则） |
|---|---|---|---|
| `controller` | HTTP 入站适配：参数读取、分页归一、监管校验、视图投影、统一错误出口 | `controller/support`（`CredRequests`） | 不得 import `repository` / `infrastructure`（G-04）；不得 import `domain/model` / `domain/service` |
| `application` | 用例编排；出向端口定义 | `merchant`、`person`、`score`、`port`、`support` | 不得 import `controller` / `infrastructure`（G-05） |
| `domain` | 纯对象与规则，无框架注解 | `model`（枚举）、`service`（策略）、`support`（异常/业务号） | 不得 import 外层任何包（G-06） |
| `infrastructure` | 端口适配与横切件：身份过滤器、内部 Token、AES-GCM/HMAC、出向 stub | `auth`、`web`、`crypto`、`gateway`、`http`、`redis` | 由外层调用，不被内层依赖 |
| `repository` | MyBatis Mapper 与 DAO（DAO 持事务边界） | —（无子包） | 接口名以 `Mapper` 结尾（G-07）；返回值不得是 `*View` / `*Body`（G-18） |
| `pojo` | 传输/应用/实体/视图四类对象位 | `bo`、`dto`、`entity`、`vo` | 不得 import 外层包（G-12）；无业务实例方法（G-08） |
| `config` | 显式装配全部 Bean 与配置绑定 | —（无子包） | 类必须带 `@Configuration` / `@ConfigurationProperties` / `@Bean`（G-15） |

### 3.2 实际目录（精简到能定位为准）

```text
services/cred/src/main/java/com/msz/cred
├─ CredApplication.java            唯一允许的顶层类文件（G-01）
├─ application/
│   ├─ merchant/                  入驻、档案查询/维护、监管核验、价目表、承诺、禁购、OCR 预审、规则与 JSON 工具
│   ├─ person/                    一人一档建档与点查
│   ├─ score/                     评分事件、供应商回写、分数查询、我的信用分、红黑榜查询与刷新
│   ├─ port/                      AccPort / AicorePort / EmpPort / TracePort / DashPort / OssPort / AuthContext
│   └─ support/                   （预留，当前无实现）
├─ config/                        Cred / Filter / Schedule / Repository / Crypto / DevAuth 六个配置类 + CredProperties
├─ controller/                    6 个控制器 + GlobalExceptionHandler；support/ 放 CredRequests
├─ domain/model/                  枚举：AuditStatus / CertStatus / CertType / CommitmentStatus / ListType / PriceStatus / Role / SubjectType
├─ domain/service/                纯策略：CreditScorePolicy / ScoreDimPolicy / CertificatePolicy / MaskingPolicy
├─ domain/support/                BusinessNo（业务号前缀）+ CredBusinessException
├─ infrastructure/auth/           TrustedHeaderAuthFilter（dev profile）
├─ infrastructure/web/            InternalTokenFilter（两条内部路径）
├─ infrastructure/crypto/         AesGcmCipher / EncryptedStringTypeHandler / FixedKeyProvider / HmacSignature
├─ infrastructure/gateway/        6 个 stub 端口实现（Acc / Aicore / Emp / Trace / Dash / Oss）
├─ infrastructure/http/           DependencyHttpClient（当前无调用方）
├─ infrastructure/redis/          InMemoryStringRedisOps（仅测试兜底）
├─ pojo/{bo,dto,entity,vo}/      应用结果 / 传输入参 / ORM 行载体 / 对外视图
├─ repository/                    8 个 Mapper + 8 个 DAO + CredDaoSupport
└─ resources/                     application.yml、db/migration/V1__cred_schema.sql
```

### 3.3 G-01…G-18 在本服务的落点

规则语义**只在** 07 号规范 §6 定义，本节只登记「这条规则在本服务落到哪个构件、当前是否通过」。
校验命令：`node scripts/check-java-layering.mjs --service cred`。

| 规则 | 本服务落点 / 现状 |
|---|---|
| G-01 顶层只允许七包 + 主类 | 七个顶层目录齐备；顶层唯一类文件是 `CredApplication.java` |
| G-02 顶层禁 `service`/`mapper`/`handler`/`interceptor` | 无此类目录；`domain/service` 在 `domain` 之下，不触规则 |
| G-03 `controller/` 根下须是控制器 | 6 个控制器均带 `@RestController`（含 `ScoreEventController` / `SupplierScoreController`）；`GlobalExceptionHandler` 带 `@RestControllerAdvice` |
| G-04 `controller` 不得依赖 `repository`/`infrastructure` | 通过：控制器只依赖 `application` 用例 + `controller/support` + 自身 `pojo/vo` |
| G-05 `application` 不得依赖 `controller`/`infrastructure` | 通过：出向能力经 `application/port` 接口，实现在 `infrastructure/gateway` |
| G-06 `domain` 不得依赖外层 | 通过：`domain/` 无框架注解、无 IO；`ScoreDimPolicy` 刻意不引 Jackson |
| G-07 `repository` 接口以 `Mapper` 结尾 | 8 个 Mapper 全部符合；`*Dao` 与 `CredDaoSupport` 不参与该判定 |
| G-08 `pojo` 无业务实例方法 | 通过；`entity` 的 getter/setter 按 C-1 例外放行 |
| G-09 `Envelope<T>`/`PageResult<T>` 的 T 以 `View` 结尾 | 通过：分页视图（`MerchantPageView` / `MerchantAuditPageView` / `RedBlackPageView`）把分页字段扁平携带在 View 内，不使用 `Envelope<PageResult<...>>` |
| G-10 `@RequestBody` 参数以 `Body`/`Request` 结尾 | 通过：`*Request`（`MerchantOnboardRequest` / `ScoreEventRequest` 等） |
| G-11 `pojo/entity` 类名不得以 View/Body/Result/Summary/Outcome/Item 结尾 | 通过（`Merchant` / `CreditScore` / `RedBlack` 等） |
| G-12 `pojo` 不得依赖外层 | 通过：`bo`/`entity`/`vo` 之间单向引用，不反向 import `application` |
| G-13 全模块简单类名唯一 | 通过 |
| G-14 `@RestController` 方法返回 `Envelope<*View>` 或 `void` | 通过：全部返回 `Envelope<*View>` |
| G-15 `config` 类须带配置注解 | 通过：六个配置类分别带 `@Configuration` / `@ConfigurationProperties` |
| G-16 pom 不出现 lombok / mapstruct / swagger-annotations | 通过：三者均未引入（对象用 `record` 与手写访问器） |
| G-17 包名全小写单数 | 通过：`pojo/bo|dto|entity|vo`、`domain/service` 等在白名单或非复数 |
| G-18 `repository` 方法不得返回 `*View`/`*Body` | 通过：Mapper 只返回实体、计数与实体列表 |

### 3.4 分层现状（机械判定，不是自我评价）

`node scripts/check-java-layering.mjs --service cred` 当前输出：

```text
LAYERING_CHECK services=1 files=188 violations=0 exempted=0 baselineEntries=0
```

三个数字的含义必须分清，否则容易被读成「零违规就等于分层没问题」：

| 字段 | 值 | 含义 |
|---|---|---|
| `violations` | `0` | 未豁免的违规数为零 |
| `exempted` | `0` | **没有任何基线豁免条目被匹配到** |
| `baselineEntries` | `0` | `docs/agent-sdlc-standard/layering-baseline.json` 里**没有** `cred` 的豁免条目 |

因此本服务的结论是**干净的零违规**（而非 ACC 那种「60 条已登记豁免 + violations=0」）。
这条结论会随基线文件变化而失效：若将来为 `cred` 登记了豁免，本章数字必须同 PR 更新，
且**不得**把「exempted>0」继续写成「零违规」。

### 3.5 对象分层

对象「该放在哪个包、叫什么名字」的判定口径在 07 号规范 §6.1（`pojo` 四子包与命名后缀），
本服务**没有** `pojo.md` 这样的本地补充文档。本节只声明三条与本服务结构相关的事实：

1. `pojo/bo` 是「应用层与接入层之间的结果载体」（`*Result`），`pojo/vo` 是「对外的视图」（`*View`）。
   控制器只把 `*Result` 投影成 `*View`，不做业务判断——`MerchantController` 的九个 `to*` 静态方法即全部内容。
2. `pojo/entity` 是 ORM 行载体，与 `er.md` 一表一对应（8 个实体类 + `Encrypted` 密文包装）。
3. 契约新增 schema 时**必须**同 PR 检查是否需要新的 `*Request` / `*View`；本服务没有契约 ↔ Java
   对照表文档，判断依据是 `openapi.yaml` 的 schema 名与 `pojo` 类名的一一对应关系。

### 3.6 一处刻意的「字面量复述」

`controller/support/CredRequests` 把两个常量以**字面量**复述：
`ATTR_AUTH_CONTEXT = "cred.authContext"`（= `TrustedHeaderAuthFilter` 的属性名）与
`REGULATOR_ROLE = "REGULATOR"`（= `Role.REGULATOR.name()`）。

原因：G-04 禁止 `controller` import `infrastructure`，`controller` 也不应 import `domain/model`，
而这两个值恰恰是过滤器与控制器之间**唯一**的约定点。复述由两个单测兜底
（`CredRequestsAuthTest` / `CredRequestsRoleTest` 断言两处逐字一致），任一侧改名即红灯。

---

## 4. 领域模型

> 本章写「概念、状态与不变量」以及它们在代码里的落点；实体字段、列类型、枚举取值、
> 索引定义一律见 `services/cred/docs/er.md` §6（数据字典）与 §7（表设计说明书），本文不复述。

### 4.1 核心概念

| 概念 | 一句话 | 代码落点 | 是否持久化 |
|---|---|---|---|
| 商户 `Merchant` | 一个经营主体的主数据，持实名账户引用、核验状态、禁购标记 | `pojo/entity/Merchant`、`domain/model/AuditStatus` | MySQL `merchant` |
| 一店一档 `MerchantArchive` | 对外公示的档案快照（证照/处罚/抽检/投诉率/好评率/分数快照/异常标记） | `pojo/entity/MerchantArchive` | MySQL `merchant_archive`（1:1 随商户） |
| 价目表版本 `PriceList` | 一次提交的价格快照，**只增不改**，当前公示版本 = `max(version)` | `pojo/entity/PriceList`、`domain/model/PriceStatus` | MySQL `price_list` |
| 禁入承诺 `Commitment` | 娱乐/网吧类目的「未成年人禁入」标注及其撤销留痕 | `pojo/entity/Commitment` | MySQL `commitment`（1:1 复用商户主键） |
| 人员 `Person` | 从业人员的档案（实名回传的姓名/证件号以密文落库） | `pojo/entity/Person` | MySQL `person` |
| 证照 `Certificate` | 商户或人员的证照行（营业执照/许可证/健康证/技能证），只存对象键 | `pojo/entity/Certificate`、`domain/model/CertType` | MySQL `certificate` |
| 信用分 `CreditScore` | 主体维度的分数 + 维度构成 + 扣分明细 + 放心供应商标识 + 版本 | `pojo/entity/CreditScore`、`domain/model/SubjectType` | MySQL `credit_score`（联合主键） |
| 榜单条目 `RedBlack` | 上榜快照：主体、榜别、分数、原因、品类、生效时间 | `pojo/entity/RedBlack`、`domain/model/ListType` | MySQL `redblack` |
| 幂等记录 | 评分事件「首次执行结果」的占位与回放载荷 | `_common` `IdempotencyExecutor` + `RedisIdempotencyStore` | Redis `cred:score:event:{source}:{bizId}`（不入库） |

### 4.2 信用分口径与版本锁

| 关注点 | 口径 | 唯一出处 |
|---|---|---|
| 取值范围 | `[0, 100]`，越界夹紧到边界 | `CreditScorePolicy.clamp` |
| 精度 | `BigDecimal` 承载，不用 `double` / `int`（避免浮点误差与精度丢失） | `CreditScorePolicy` 类注释 |
| 版本 | 每次写入 `version + 1`；既有行带 `expectedVersion` 条件更新，写 0 行 → 3007 | `ScoreEventService#apply` → `CreditScoreDao.saveScore` |
| 来源留痕 | `updated_source` = 事件来源服务 / `TRACE` | `er.md` §6.7 取值表 |
| 维度构成（M1） | 两维：基础合规 `0.6` + 经营行为 `0.4`，权重和为 1（类初始化即校验） | `ScoreDimPolicy` |
| 维度是否随事件重算 | **否**：首次建行按两维写入（分数取总分），后续事件原样保留 | `ScoreEventService#apply` |
| 扣分明细 | 仅 `points < 0` 追加，追加不改写既有条目；`appealable` 恒为 `true` | `ScoreEventService#appendDeduction` |
| 解析失败 | `dims` / `deductions` JSON 解析失败按 **5001** 报错，不静默丢字段 | `ScoreDimPolicy#parseDims` |

一个必须说清的边界：**「分数怎么算」不在本服务**。事件累加只做「旧分 + 增量」，
扣分原因只做字符串留痕（`eventType` 原文），维度分数不参与总分计算。这是「AI 与规则只标记不决策」
在本域的形态：CRED 存的是事实与结果，不是评分方法论。

### 4.3 榜单阈值与红黑榜快照

| 输入分数 | 榜别 | 原因文案（代码常量） |
|---|---|---|
| `>= 85` | `RED` | `信用分≥85 入红榜` |
| `< 60` | `BLACK` | `信用分<60 入黑榜` |
| `[60, 85)` | 落榜（无行） | 删除该主体既有榜单行 |

- 阈值唯一出处是 `CreditScorePolicy#listTypeOf`（`RED_THRESHOLD` / `BLACK_THRESHOLD` 两个常量），
  刷新服务与测试都引用它，不写字面量。
- 边界语义：85 分整进红榜；60 分整**既不进红榜也不进黑榜**。
- 同一主体至多一行（`uk(subject_type, subject_id)`），上榜 upsert、落榜删除，重复刷新不增行。

### 4.4 价目表：版本留痕与「只增不改」

| 关注点 | 口径 | 落点 |
|---|---|---|
| 写入形态 | 每次 `PUT` **插入新版本行**，旧行保持原值可查 | `MerchantPriceService#publish` |
| 当前公示版本 | `max(version)` | `PriceListDao.selectLatest` |
| 并发控制 | `version` 与当前最大值不等 → 3007 且不插行；仓库层再用 `merchant_archive.price_version` 做第二道 WHERE 锁 | `PriceListDao.publishVersion` |
| 状态 | 写入即 `PUBLISHED`；`DRAFT` / `DISPUTED` **无置位路径**（`er.md` §5.7 评审项仍开放） | `MerchantPriceService` 类注释 |
| 价格精度 | `BigDecimal` 存取，JSON 列与 API 输出一律 `toPlainString()` 字符串小数 | `MerchantJson` |
| 平台是否定价 | **否**：本服务不计算任何价格，只存商户提交的价目（R-07） | 全链路无定价代码 |
| 无版本行时 | 回空 `items` + `version = archive.price_version`（默认 0）+ 快照时间，**不**报 3005 | `MerchantPriceService#query` |

### 4.5 状态机

**核验状态**（`merchant` / `person` / `certificate` 共用 `AuditStatus`）：

| 状态 | 含义 | 允许迁移到 |
|---|---|---|
| `PENDING` | 已建档，等待 OCR 预审 + 人工核验 | `APPROVED` / `REJECTED` |
| `APPROVED` | 核验通过，档案可公示 | 终态 |
| `REJECTED` | 核验不通过 | 终态（补正材料后另起建档） |

当前实现只产生 `PENDING`：入驻与建档都写得 `PENDING`，本服务**没有**审核通过的写入端点
（审核属监管侧流程，尚未交付，§13 D-03）。

**证照状态**（`CertStatus`，由有效期推导，不入接口参数）：

| 输入 | 状态 |
|---|---|
| `valid_to` 为空 | `VALID`（无到期日无从判定） |
| `valid_to` 早于当天 | `EXPIRED` |
| 距到期 `<= 30` 天（含当天） | `EXPIRING` |
| 其余 | `VALID` |

30 天阈值是常量（`CertificatePolicy.EXPIRING_DAYS`），`er.md` §5.7 仍标为待标定项；
定档后唯一修改点是该常量。

**承诺状态**（`CommitmentStatus`）：`COMMITTED ⇄ REVOKED`。撤销必带 `reason` 且与状态同一条 UPDATE
落库；没有既有标注时不能「凭空进 REVOKED」（3007）。

**禁购标记**：不是独立状态机，只是 `merchant.age_gate_restricted` 布尔 + 标记时间。
真正的年龄校验在 TRADE 下单侧，本服务只提供事实。

### 4.6 核心不变量

| 编号 | 不变量 | 违反时的表现 | 守它的代码 / 约束 |
|---|---|---|---|
| INV-01 | 一份营业执照（`license_no_hash`）只能入驻一个商户 | 同证多店，档案重复 | `uk_license_no` + `MerchantOnboardService` 先查后拒（3008） |
| INV-02 | 一个 ACC 账户最多一个商户、一个人档案 | 一号多档 | `uk_account`（`merchant` / `person` 各一条） |
| INV-03 | 同一主体同一时刻只有一个信用分行 | 分数分裂 | `credit_score` 联合主键 `(subject_type, subject_id)` |
| INV-04 | 分数永远在 `[0,100]` | 负分或超百分 | `CreditScorePolicy.clamp`（唯一夹紧点） |
| INV-05 | 价目表版本号在单商户内单调递增且不复用 | 覆盖历史、回滚丢失 | `version` 乐观锁 + 只插不改 |
| INV-06 | 同一榜单主体至多一行 | 红黑双榜同时上榜、榜单刷出重复 | `uk(subject_type, subject_id)` upsert + 落榜删除 |
| INV-07 | 评分事件同 `source + bizId` 只生效一次 | 同一投诉被扣两次分 | `IdempotencyExecutor` 键 `cred:score:event:{source}:{bizId}` |
| INV-08 | 公示字段永不含 L1/L2 明文 | 姓名/证件号泄漏 | `MaskingPolicy`（唯一脱敏点）+ 视图字段裁剪 |
| INV-09 | 人员档案仅本人或监管可读 | 越权读到他人档案 | `PersonArchiveService` 的本人/监管判定（2002） |
| INV-10 | 商户写操作仅本人（禁入承诺/禁购标记例外：本人或监管） | 盗改他人档案 | 各用例内 `account_id` 比对 + `REGULATOR` 豁免 |

### 4.7 领域服务（纯策略）

| 领域服务 | 判定什么 | 为什么放领域层 |
|---|---|---|
| `CreditScorePolicy` | 分数夹紧到 `[0,100]`；分数 → 榜别（85/60 阈值） | 阈值与夹紧是业务口径，与存储、HTTP 无关 |
| `ScoreDimPolicy` | M1 两维权重（0.6/0.4）与 `dims` JSON 的读写；解析失败按 5001 | 维度构成是业务口径，且必须只有一处字面量 |
| `CertificatePolicy` | 有效期 → 证照状态（30 天临期阈值） | 判定口径与 DB、调度无关，可穷举测试 |
| `MaskingPolicy` | 姓名、证件号的脱敏形态（`张*` / `李*华` / 前 8 位保留） | R-03 的规则本身，必须唯一 |
| `MerchantRules` | 娱乐/网吧类目判定、证照类异常标记清除 | 类目与标记规则属领域知识 |
| `BusinessNo` | 业务号前缀的格式化与解析（`m_` / `p_`） | 编号形态是对外契约的一部分 |

### 4.8 领域模型与库表的分工

- 本章只回答「概念之间是什么关系、什么必须永远为真」。
- 表、列、索引、枚举取值、字符集与精度见 `er.md` §6 / §7；实体关系图见 `er.md` §1。
- 三者冲突时的优先级：`openapi.yaml` → `er.md` → PDD → PRD（`er.md` 头部声明的顺序）。
- 本文不复述字段类型：`dims` 是 JSON 列、`score` 是定点小数、`audit_status` 是枚举，
  这三条是**结论**，具体类型见 `er.md`。

---

## 5. 关键链路

> 本章写**代码当前怎么走**与失败分支。契约报文结构回指 `openapi.yaml`，表结构回指 `er.md`。
> 链路只选对本服务判断最关键的六条，覆盖「写档案、读档案、写价目、写分数、刷榜单、建档人员」。

### 5.1 商户入驻（写身份 + 写档案 + 写证照，一次提交）

1. `POST /cred/merchant`：`CredRequests.authContext` 取 `X-User-Id`（缺 → 401 + 2001）。
2. 五项必填校验（`licenseNo` / `licenseImageKey` / `legalPerson` / `scope` / `category`），缺任一 → 1001。
3. **实名闸门**：`AccPort.realnameProfile(accountId)`，`state != VERIFIED`（含 `UNKNOWN`）→ 3001，不落库。
4. **重复入驻闸门**：对 `licenseNo` 算 HMAC-SHA256 指纹（`HmacMerchantLicenseFingerprint`），
   命中既有行 → 3008，不新增行。
5. **OCR 预审闸门**：`MerchantOcrPrecheck` 先判 OSS 对象键是否存在（不存在 → 3003），
   再向 AICORE 提交预审（抛异常只 WARN 放行；返回空任务号 → 3003）。
6. 取雪花号 → 组装 `merchant` + `merchant_archive` + `certificate` 三行 → `MerchantDao.onboard`
   **单 session 一次 commit**（design 口径：三表同生共死）。
7. 返回 `m_` 前缀商户号 + `PENDING`；`ocr_result` 留 NULL（任务号不是 OCR 结果 JSON，写入 JSON 列会 5001）。

失败分支：

| 失败点 | 码 / 状态 | 结果 | 是否可重试 |
|---|---|---|---|
| 缺必填项 | 1001 / 400 | 拒绝，不取号、不落库 | 补齐后可重试 |
| 实名未完成或实名接口不可用 | 3001 / 422 | 拒绝，不落库（**不降级**，R-02） | 实名完成后可重试 |
| 同一营业执照已入驻 | 3008 / 422 | 拒绝，不新增行 | 否（幂等语义） |
| 证照图像不存在 / OCR 无结论 | 3003 / 422 | 拒绝，不落库（退回补传） | 补传后可重试 |
| AICORE 调用异常 | — | 只记 WARN，**继续建档** | 不适用 |
| 唯一键冲突（并发入驻） | 3008 / 422（`DuplicateKeyException` 统一映射） | 拒绝 | 否 |
| 数据访问失败 | 5001 / 500 | 拒绝，事务回滚 | 可重试 |

**这里有一处按口径的取舍必须说明**：`merchant.name` 在库里是必填列，而契约的入驻请求
**不含商户名称**，设计上应由 OCR 或实名回传回填，但两者在 M1 都是 stub。当前实现落
「法人姓名的脱敏形态」（`张*`）并在代码里留了待办：待 AICORE OCR 返回真实证照字段后改为
OCR 提取的商户名称。本文如实登记为 §13 D-02，**不粉饰成「已按设计实现」**。

### 5.2 一店一档聚合读

1. `GET /cred/merchants/{merchantId}`：`m_` 前缀或裸数字 → `BusinessNo` 解析（非法前缀 → 1002）。
2. 查 `merchant`（不存在 → 3006）→ 查 `merchant_archive`（缺失 → 3006，1:1 不变量被破坏时不静默补）。
3. 组四块：`archive`（名称/品类/证照脱敏号+有效期/处罚/抽检/投诉率/好评率/分数快照/异常标记）、
   `priceList`（`max(version)`，无版本行时回空 + `archive.price_version`）、
   `commitment`（从未标注 → `null`，不臆造第三态）、`ageGate`（标记 + 标记时间）。
4. 脱敏硬口径：结果**不含** `legal_person`、`license_no_hash` 与任何明文证件号；
   证照号优先取「写入快照时已脱敏」的 `license_json.licenseNo`，缺失时回落 `MaskingPolicy` 现场脱敏。

已知取舍：契约没有「本人视图」分叉字段，也没有溯源/后厨入口标识，故本接口**不按登录身份
返回不同结构**（口径 `P-20`）。这不是漏实现，是按契约现状的明确取舍。

### 5.3 价目表维护（版本乐观锁）

1. `PUT /cred/merchants/{merchantId}/price`：商户不存在 → 3005；`account_id` 不是本人 → 2002（不触库）。
2. 校验 `items` 非空、每项 `name` 非空、`price >= 0`（负数 → 1003）；`version` 必填（缺 → 1001）。
3. 读 `max(version)`；请求 `version` 与当前最大值不等 → **3007**，不插行。
4. 插入新版本行：`version = current + 1`、`status = PUBLISHED`、`updated_by = accountId`。
   仓库层再用 `merchant_archive.price_version` 做第二道 WHERE 条件——两处不一致时以仓库层锁失败兜底，
   同样 3007、同样不插行。
5. 返回新版本号与条目。

**幂等的诚实说明**：本 operation **不做** `Idempotency-Key` 去重——同键连发两次会产生两个版本行
（口径 `P-60` 已登记）。正确性靠「版本号收敛」：客户端用返回的 `version` 作为下一次提交的基线，
版本不一致即被 3007 拦下。文档**不得**声称「价目表写入已幂等」（`P-60` 明文要求）。

### 5.4 评分事件上报（唯一的分值累加链）

1. 服务端间路径 `/cred/score/events`：`InternalTokenFilter` 先校验 `X-Internal-Token`
   （缺失/不匹配 → 401 + 2001，且**不进入** Controller，不触库）。
2. 六字段必填校验（`source` / `bizId` / `subjectId` / `eventType` / `subjectType` / `points`），缺任一 → 1001；
   `subjectType` 非法 → 1002；`subjectId` 非十进制（可带 `m_`/`p_` 前缀）→ 1002。
3. **幂等抢占**：键 = `cred:score:event:{source}:{bizId}`，经 `IdempotencyExecutor` 执行。
   首次执行写库并把结果序列化成载荷；同键重放**原样返回首次结果**，不再次读库、不再写库。
4. 首次执行：读旧行（无则视为 0 分、版本 0）→ `clamp(旧分 + points)` → `version + 1` →
   `updated_source = source` → `points < 0` 时追加 `deductions` 一条 → 带版本锁写入。
5. 返回写后快照（主体号/类型/分数/版本/时间），调用方不以它为准（`C-13` 约定「CRED 不返回计算结果」
   给上游做业务决策——上游拿到的只是写后快照）。

失败分支：

| 失败点 | 码 | 结果 | 备注 |
|---|---|---|---|
| 内部 Token 缺失/不匹配 | 2001 / 401 | 拒绝，不触库 | 期望值为空时同样一律 401（fail-closed） |
| 六字段缺任一 | 1001 / 400 | 拒绝 | `points` 为 `null` 也算缺 |
| `subjectType` / `subjectId` 非法 | 1002 / 400 | 拒绝 | `points` 可为任意精度，不做量纲校验 |
| 并发写同一主体（版本锁未命中） | 3007 / 422 | 拒绝本次写入 | 上游可重试（同 `bizId` 会命中幂等） |
| `dims` / `deductions` JSON 损坏 | 5001 / 500 | 拒绝 | 不静默丢字段 |
| 幂等载荷解析失败 | 5000 / 500 | 拒绝 | 只在 Redis 里存了非法载荷时出现 |

设计取舍：`dims` **不随事件重算**。事件如何映射到两个维度分数的公式未定档，本服务不自造公式。

### 5.5 红黑榜刷新与公示

**刷新**（每日 02:00）：

1. 按分数带取候选（`>=85` 或 `<60`），避免全表扫描。
2. 逐个判榜别（`CreditScorePolicy.listTypeOf`），组装 upsert 行：分数、榜别、原因文案、
   品类（商户取 `merchant.category`）、生效时间、脱敏名称。
3. 分页扫现有榜单行（页大小 100），不在「合格集合」里的进删除列表。
4. `RedBlackDao.refresh(upserts, removals)` 在一个 session 内先删后写、一次 commit——半成品不落库。

脱敏规则（R-03）：名称取商户/人员档案名的 `MaskingPolicy.maskName` 结果；无档案或供应商
（名称权威在 TRACE）时退化为主体编号的脱敏串，**绝不写 L1/L2 明文**。

**公示**：`GET /cred/redblack` 支持 `type` / `listType` / `category` 组合筛选，`page` / `pageSize`
经公共 `PageResult` 构造器归一（`pageSize` 上限 100，超限夹紧**不报错**）。非法枚举值 → 1002。
不声明时间窗参数（契约无此参数，口径 `P-14`），不返回排队/分流字段（口径 `P-19`）。

### 5.6 一人一档建档与商户档案维护

**人员建档**（`POST /cred/persons`）——三道闸门都在落库之前：

1. 入参校验：`occupation` 非空（1001）、长度不超上限（1003）、证照对象键不得为空。
2. **实名闸门**：`state != VERIFIED` → 3001；回传缺出生日期 / 姓名 / 证件号 → 3001 且不落库。
3. **年龄闸门**：以实名回传的出生日期算周岁，`< 16` → **3010**（防童工联动 `C-01`）。
4. 组装 `person` + 逐张 `certificate`（先健康证、后技能证），`PersonDao.onboard` 单 session 一次 commit。
5. 姓名/证件号取实名回传原值，加密由 `EncryptedStringTypeHandler` 在写库时完成——
   应用层**不手工加密**；输出侧 `id_no` 永不出现在任何响应中。

**档案维护**（`PUT /cred/merchants/{merchantId}`）：

1. 商户不存在 → 3005；非本人 → 2002（不触库）。
2. 至少提交一个更新项（`licenseImageKey` / `permitImageKey` / `scope` / `contact`），全空 → 1001。
3. 证照图像更新走与入驻同一预审口径（不可解析/无结论 → 3003，不落库）。
4. 更新证照时只清**证照类**异常标记（`MerchantRules.clearCertAnomalyTags`），投诉类标记保留。
5. `merchant` + `merchant_archive` + 相关 `certificate` 行在 `MerchantDao.updateProfile` 一次 commit。

已知取舍：`PERMIT` 证照只在既有行上替换对象键，**没有**既有行时不新增（写域边界 + 待裁决）；
`merchant.contact` 是 L2 密文列，落库加密、接口不回显明文。

---

## 6. 接口契约

### 6.1 口径

- 契约的唯一可手改源是 `services/cred/docs/openapi.yaml`；本文只列 operation 与交付状态，
  字段、schema、示例、错误码定义一律回指该文件。**契约版本与总规模以该文件为准，本文不写。**
- 交付状态只有两种：**已交付** = 契约里有该 operation 且代码里有对应控制器落点；
  **未交付** = 契约里有但代码无落点。仅「契约已交付、能力或链路不完整」的项单独标注（§6.3）。
- 服务端间接口（评分事件上报、供应商信用分回写）在契约文末的 `x-external-interfaces` 附录里，
  **不计入前端 operation 台账**，见 §6.4。
- 路径一律写网关对外路径（`/api/v1` 前缀由网关改写，`openapi.yaml` 与本表同口径）。

### 6.2 operation 台账（逐条标注交付状态）

| # | operation | 用途 | 交付状态 |
|---|---|---|---|
| 1 | `POST /cred/merchant` | 商户入驻与证照核验建档（A-01）：实名闸门 + 重复入驻闸门 + OCR 预审 | 已交付 |
| 2 | `GET /cred/merchants` | 找好店列表（A-02）：品类/关键词/信用分下限 + 信用分降序分页 | 已交付 |
| 3 | `GET /cred/merchants/audit` | 监管全量档案核验列表：仅 `REGULATOR`，按行业/证照状态/关键词筛 | 已交付（筛选项有窗口上限，§6.3） |
| 4 | `GET /cred/merchants/{merchantId}` | 一店一档聚合公示（A-02）：archive + priceList + commitment + ageGate | 已交付 |
| 5 | `PUT /cred/merchants/{merchantId}` | 商户档案维护（A-03）：仅本人，证照图像更新触发预审 | 已交付 |
| 6 | `GET /cred/merchants/{merchantId}/price` | 价目表查询（A-04）：当前版本 + 历史版本列表 | 已交付 |
| 7 | `PUT /cred/merchants/{merchantId}/price` | 价目表维护（A-04）：版本乐观锁、只增不改 | 已交付 |
| 8 | `PUT /cred/merchants/{merchantId}/commitment` | 未成年人禁入承诺标注（A-05）：仅娱乐/网吧类目，撤销必带原因 | 已交付 |
| 9 | `PUT /cred/merchants/{merchantId}/age-gate` | 未成年人禁购标记（A-09）：本人或监管可改，只存标记不执行拦截 | 已交付（执行点在 TRADE，§6.3） |
| 10 | `POST /cred/persons` | 一人一档建档（A-06）：实名闸门 + 年龄闸门（<16 → 3010） | 已交付 |
| 11 | `GET /cred/persons/{personId}` | 人员档案（A-06）：仅本人或监管可读，姓名脱敏、无证件号 | 已交付 |
| 12 | `GET /cred/scores/{subjectId}` | 信用分构成查询（A-07）：分数 + 维度 + 更新时间 | 已交付 |
| 13 | `GET /cred/score/mine` | 我的信用分（A-07）：按登录主体定位，含可申诉扣分明细 | 已交付 |
| 14 | `GET /cred/redblack` | 红黑榜公示（A-07）：脱敏榜单，按主体类型/榜别/品类筛 | 已交付 |

判定依据必须可执行：某条 operation 是否交付，看 `controller/` 下是否存在对应映射，而不是
看契约注释或本文措辞。本表所列各条均有控制器落点，对应关系可在
`MerchantController` / `PersonController` / `ScoreController` / `RedBlackController` 逐个核对。

### 6.3 交付差额与「能力不完整」的区别

- **未交付 operation：无，差额为 0。** 契约顶层 `paths` 内每条 operation 都有控制器落点，
  因此技术债章没有「未交付接口」这一类条目（与 trade / delivery 那种「契约大于实现」的服务不同）。
- **能力/链路不完整（不等于未交付）**，四项如实登记：

| # | 项 | 现状 | 为什么不记为「未交付」 | 去向 |
|---|---|---|---|---|
| 1 | A-09 禁购标记的实际拦截 | 本服务只写 `merchant.age_gate_restricted`；下单时的年龄校验在 TRADE | 契约语义就是「打标记」，本服务已完整实现该语义 | 拦截能力随 TRADE 的 age-check 交付 |
| 2 | 供应商信用分回写链路 | 接口存在、可调通；但上游 TRACE 已裁剪，**没有调用方** | 接口本身已交付；断的是上游 | 恢复 TRACE 或改由其他域计算（`G-2`，§13 D-04） |
| 3 | 监管核验的「临期」表达 | 出参只有 `PENDING/APPROVED/REJECTED` 三种核验状态 + 由 `validTo` 推导的 `certStatus`；**没有** `certExpireAt` / `expiringSoon` 这类字段 | 契约里没有这些字段，本服务没有「假成功」 | 契约补字段（`AC-1`，§13 D-11） |
| 4 | 信用总览（监管端） | 只有单主体查询，无总览聚合 | 契约没有聚合 operation | 前端分页并发聚合（`AC-2`，并发 ≤5） |

另有一项跨端约定要写清：**监管端红黑榜管理降级为只读**（`AC-3`，已定 `D1`）——契约只有读 operation，
没有写榜单的通道，本服务也不提供人工调榜的入口。

### 6.4 服务端间接口（不计入前端台账）

| 路径 | 方法 | 方向 | 鉴权 | 说明 |
|---|---|---|---|---|
| `/cred/score/events` | `POST` | EMP / TRADE / TICKET / AICORE → CRED | `X-Internal-Token`（fail-closed） | 评分事件上报；键 `source + bizId` 幂等；报文六字段全必填（口径 `C-13`） |
| `/cred/score/supplier` | `POST` | TRACE → CRED | `X-Internal-Token`（fail-closed） | 供应商信用分整值回写；upsert 覆盖、不新增主体行 |

这两条路径**不在网关对外暴露**，契约里以 `x-external-interfaces` 附录登记，前端永不调用。
它们不走 `TrustedHeaderAuthFilter`：调用方（EMP / TRADE / TICKET / AICORE / TRACE）没有 `X-User-*`
身份头，若在这两条路径上再做身份判定，会把合法回写误判成 401。过滤器方向在代码里是显式的：
`TrustedHeaderAuthFilter` 对这两条路径 `shouldNotFilter=true`（跳过身份头校验），
`InternalTokenFilter` 恰**只对这两条路径**生效（`InternalTokenFilter.java:35-37`），也是 `C-13` 与
`P-50` 两轮联调问题的根因所在：
**内部 Token 只做服务间鉴权，不能替代身份头；反之两条内部路径也不接受身份头当作鉴权**。

### 6.5 错误码口径

本文只列本服务实际抛出的码与触发场景；码的定义、HTTP 映射总表以
`docs/联调口径/contract.md` 与 `services/_common` 的 `ErrorCode` 为准，**不新增错误码**。

| 码 | HTTP | 含义 | 本服务的典型触发 |
|---|---|---|---|
| 1001 | 400 | 必填参数缺失 | 入驻五项缺一、`version` 缺失、`items` 缺失、事件六字段缺一 |
| 1002 | 400 | 参数格式非法 | 业务号前缀/数值非法、`subjectType` 非法、`type`/`listType` 枚举非法、账户号非十进制 |
| 1003 | 400 | 取值域非法 | `occupation` 超长、`price` 为负、`certStatus` 非法枚举 |
| 2001 | 401 | 认证失败 | 缺 `X-User-Id`；内部 Token 缺失/不匹配；鉴权上下文缺失 |
| 2002 | 403 | 越权 | 非本人改档案/价目表/承诺/禁购；非监管读核验列表或他人人员档案 |
| 3001 | 422 | 实名未完成 | 入驻与人员建档的实名闸门；实名回传缺出生日期/姓名/证件号 |
| 3003 | 422 | 证照/预审失败 | OSS 对象键不存在、OCR 未返回结论 |
| 3005 | 422 | 商户未入驻 | 档案维护、价目表写入、承诺/禁购写入的商户不存在 |
| 3006 | 404 | 对象不存在 | 一店一档不存在、人员档案不存在、信用分无对应主体 |
| 3007 | 422 | 状态/版本冲突 | 价目表版本不一致；承诺状态迁移不成立；信用分版本锁未命中 |
| 3008 | 422 | 幂等键冲突 | 同一营业执照重复入驻；唯一键冲突（`DuplicateKeyException` 统一映射） |
| 3010 | 422 | 未成年人保护拦截 | 人员建档年龄 < 16（防童工） |
| 5000 | 500 | 内部错误 | 未受控异常；幂等载荷解析失败 |
| 5001 | 500 | 数据访问失败 | SQL/数据访问异常；`dims`/`deductions` JSON 损坏 |

统一出口是 `GlobalExceptionHandler`：1xxx → 400、2001 → 401、2xxx 其余 → 403、3006 → 404、
其余 3xxx → 422、4xxx → 502、5xxx → 500。异常 message 只进日志，响应 message 取默认文案，
响应体只有统一信封的五个键——这条是防止内部标识外泄的硬约束。

### 6.6 契约维护约定

- `openapi.yaml` 是唯一可手改源；`openapi.apifox.json` 是自动生成产物（**禁止手改**）。
- 契约增删 operation → 同 PR 更新 §6.2 台账；服务端间接口变化 → 同 PR 更新 §6.4 与
  `docs/联调口径/contract.md` 的对应条目（`C-10` / `C-13` / `C-15`）。
- 能力从「不完整」转真实（例如补上 `certExpireAt`）→ 同 PR 改 §6.3 的状态并删除 §13 对应债务。
- 本文**不得**声称「价目表/档案写入已幂等」：`P-60` 已登记这两条 `PUT` 不消费 `Idempotency-Key`。

---

## 7. 数据与存储

> 本章只写**介质划分、分片结论、唯一键要点、事务边界、迁移脚本**。
> 表结构、字段、列类型、字符集、精度、枚举取值见 `services/cred/docs/er.md` §5（分库分表方案）
> 与 §6 / §7（数据字典与表设计说明书），本文不复述。

### 7.1 介质划分

| 介质 | 存什么 | 是否权威数据 | 丢了会怎样 |
|---|---|---|---|
| MySQL 8（`cred` schema） | 8 张业务表：`merchant`、`merchant_archive`、`price_list`、`commitment`、`person`、`certificate`、`credit_score`、`redblack` | **是** | 档案与信用分事实丢失，不可重建 |
| Redis 7（≥6.2） | 评分事件幂等记录（`cred:score:event:{source}:{bizId}`，TTL 由 `cred.idempotency-ttl` 决定） | 否（去重态） | 幂等窗口失效：同一 `bizId` 可能被二次计分；库内数据不受影响 |
| 进程内内存 | `allow-in-memory-redis=true` 时的幂等存储兜底 | 否 | 进程重启即丢；**仅测试**允许，多实例下幂等失效 |
| OSS（外部） | 证照/图像原文 | 否（本服务只存对象键） | 图像丢失 → OCR 预审失败 3003，档案仍在 |

**证照原文不落本服务**：`certificate.file_url` / `merchant_archive.license_json` 只保留对象键与
脱敏后的元数据，媒体原文在 OSS。这条与 R-03（不泄露 L1/L2）同源，也避免了「库里有图像」的合规风险。

### 7.2 分片与分库结论

| 结论 | 内容 |
|---|---|
| 分库 | **不分库**：M1 与各域同库，以 `cred` schema 隔离；M2 起交易/结算独立，**CRED 全程留在共享主库** |
| 分表 | **8 张表全部不分片、无分片键、无按月路由** |
| 理由 | 8 表都是主数据 / 档案 / 公示 / 榜单快照，没有「只增流水」类表；行数受商户与从业人员规模约束 |
| 查询下推 | 无分片键可下推，列表查询靠 `er.md` 登记的索引 + 条件（品类/分数/状态） |
| 越界风险 | 无「跨分片 JOIN / 聚合 / 事务」问题（没有分片）；但**没有归档通道**，`certificate` 是唯一可能先撞阈值的候选表 |

这条结论来自 `er.md` §5.2（平台级策略对 CRED 的落地映射），不是本文的推断。
任何「给 CRED 加月表」的想法都要先改 `er.md` §5 并回写本节。

### 7.3 唯一键与索引要点（只列结论，不列字段类型）

| 表 | 唯一键 / 主键 | 关键索引 | 它守住了什么 |
|---|---|---|---|
| `merchant` | PK `merchant_id`；`uk_account(account_id)`；`uk_license_no(license_no_hash)` | `idx_category`、`idx_audit(audit_status, created_at)` | 一账户一商户、一证一商户（入驻幂等键） |
| `merchant_archive` | PK `merchant_id`（1:1 复用） | `idx_credit(credit_score)`、`idx_complaint(complaint_rate)` | 一店一档唯一；找好店按分数排序可下推 |
| `price_list` | PK `price_list_id`；`uk_merchant_version(merchant_id, version)` | `idx_merchant_created(merchant_id, created_at)` | 版本号不重复（并发插入的第二道锁） |
| `commitment` | PK `merchant_id`（1:1 复用） | `idx_status(status)` | 一商户一条承诺 |
| `person` | PK `person_id`；`uk_account(account_id)` | `idx_audit`、`idx_occupation` | 一账户一人档 |
| `certificate` | PK `certificate_id` | `idx_subject(subject_type, subject_id)`、`idx_expire(cert_status, valid_to)`、`idx_type` | 按主体取证照、按临期扫描 |
| `credit_score` | PK `(subject_type, subject_id)` | `idx_score(score)`、`idx_updated(updated_at)` | 一主体一行；榜单候选按分数带扫描 |
| `redblack` | PK `redblack_id`；`uk_subject(subject_type, subject_id)` | `idx_list(list_type, effective_at)`、`idx_category` | 一主体至多一行（上榜 upsert / 落榜删除的判定基础） |

三条要点：

1. **`credit_score` 没有自增主键**，联合主键就是业务主键——这让「同一主体两行分数」在库层不可能发生。
2. **`redblack` 的主键是雪花号，唯一性靠 `uk_subject`**——所以上榜用 upsert 而不是「先删后插」，
   避免刷新过程中出现主体空窗。
3. `price_list` 的 `uk_merchant_version` 与 `merchant_archive.price_version` 是**两层**并发保护：
   应用层先比 `max(version)`，仓库层再用 archive 的版本做 WHERE 条件。

### 7.4 事务边界

- **粒度：DAO 方法级**，不是请求级。每个 DAO 方法 `openSession()` → 执行 → `commit()` → `close()`
  （`try-with-resources`）；读用例也是「一方法一 session」。
- **跨表写一次 commit**：入驻（`merchant` + `merchant_archive` + `certificate`）、档案维护
  （`merchant` + `merchant_archive` + 若干 `certificate`）、人员建档（`person` + 若干 `certificate`）、
  榜单刷新（先删后写）都在**同一个方法内只开一个 session、只在末尾 commit 一次**。
  中途抛异常时不提交即回滚，不留「有商户无档案」的半成品。
- **不引 `mybatis-spring`**：没有 `@Transactional`、没有事务管理器、没有 `@MapperScan`。
  代价是「跨 DAO 方法的原子性」需要显式合并成一个 DAO 方法；收益是事务边界一眼可见，
  也不会出现「Spring 代理没生效导致部分提交」这类隐性问题。
- **缓存作用域**：`LocalCacheScope.STATEMENT` 关闭会话级一级缓存，每次查询都真实读库，
  避免同一 `SqlSession` 内「先读后写仍读到旧快照」。
- **写 0 行的翻译**：条件更新未命中 → 3007；幂等插入未命中 → 3008（`CredDaoSupport.requireRowsAffected`），
  统一在仓库层翻译，不让每个用例各写一遍。

### 7.5 Flyway 迁移

| 脚本 | 用途 | 关键点 |
|---|---|---|
| `V1__cred_schema.sql` | 一次建出 8 张表（含主键、唯一键、索引） | 表名/列名/枚举取值逐字对齐 `er.md` §6；`merchant_archive` / `commitment` 引用 `merchant`，故 `merchant` 先建；**不建 database、不建用户、不含 DML** |

运维约束：

1. **已执行的迁移不可改**：Flyway 固化校验和，补表只能新增版本（当前只有 `V1`，下一个版本从 `V2` 起）。
2. **公共号段表不由 CRED 建**：`id_allocator` 一类公共表由 `_common` 的脚本统一创建，本文件禁止重复定义。
3. **迁移失败即启动失败**：`Flyway` Bean 带 `initMethod = "migrate"`，真库形态下不做「迁移失败但继续启动」的降级。
4. `baselineOnMigrate(true)` + `baselineVersion("0")`：公共层可能先于 CRED 落库，对非空 schema 做 baseline，
   避免「Found non-empty schema(s) cred but no schema history table」导致启动失败。

### 7.6 Redis 与幂等存储

| 关注点 | 现状 |
|---|---|
| 键空间 | `cred:score:event:{source}:{bizId}`（幂等记录：占位 + 首次结果载荷） |
| TTL | 由 `cred.idempotency-ttl` 决定（环境变量 `CRED_IDEMPOTENCY_TTL`，口径 `E-29`） |
| 客户端 | `_common` 的 `RedisIdempotencyStore` + `LettuceStringRedisOps`（不引 `spring-boot-starter-data-redis`） |
| 版本要求 | Redis ≥ 6.2（幂等释放依赖 `GETDEL`，口径 `E-24`） |
| 未配置时 | `cred.redis-uri` 为空且 `allow-in-memory-redis=false` → **启动失败**；测试置 `true` 走进程内 Map（多实例语义不成立） |
| 故障时 | 幂等抢占失败 → 请求失败（不「跳过幂等直接写库」） |

---

## 8. 横切机制

> 本章写跨用例的共性机制：鉴权、幂等、出向调用与降级、加密脱敏、缓存限流、注入防护、红线兜底。
> 事务与 Redis 的**配置面**见 §7.4 / §7.6，本章只讲机制语义与边界。

### 8.1 鉴权与身份注入

- **网关是生产环境的唯一鉴权点**：业务请求进 CRED 时不验签，只信任网关写入的四个身份头。
  网关侧应剥离客户端伪造的 `X-User-*`（这是网关的职责，不在本服务代码内）。
- **`dev` profile 才注册 `TrustedHeaderAuthFilter`**：本地/测试下由它校验「必有 `X-User-Id`、
  角色必须是已知枚举」，并把四头装进 `AuthContext` 请求属性。生产 profile 下该过滤器不存在。
- **fail-closed**：`CredRequests.authContext` 拿不到属性或 `accountId` 空白 → 401 + 2001，
  不做「匿名降级」。角色缺失/未知 → 403 + 2002。
- **监管判定**：`CredRequests.requireRegulator` 只认 `REGULATOR`；**不是**「OPERATOR 也能看」。
  与 `docs/architecture/02` §3.4 的「监管复用 OPERATOR」并存时要注意：那份登记说的是
  **PC 路由守卫的口径**，本服务判的是业务角色名 `REGULATOR`——两者不一致时以契约为准。
- **服务端间接口反过来**：两条内部路径既不要求 `X-User-*`，也不接受它当鉴权；只认 `X-Internal-Token`。
- **敏感操作的二次鉴权**：本服务**没有** MFA 门（`X-User-Mfa` 被读入 `AuthContext` 但无语义消费）。
  导出、批量核验这类「本该二次鉴权」的能力当前不存在，故无缺口可登记。

### 8.2 幂等（三类语义，不可混用）

| 类型 | 键 | 落点 | 重复时的行为 | 失败时的行为 |
|---|---|---|---|---|
| 评分事件幂等 | `source + bizId` | Redis `cred:score:event:{source}:{bizId}` + `IdempotencyExecutor` | 返回**首次执行结果**（不重算、不二次写库） | 占位随失败释放，同键可重试 |
| 入驻幂等 | 营业执照的 HMAC 指纹 | `merchant.uk_license_no` + 应用层先查 | 3008，不新增行 | 不落半成品（三表同一 session） |
| 价目表并发 | `version`（客户端传入） | `price_list.uk_merchant_version` + `merchant_archive.price_version` | 3007，不插行 | 不插半行 |

评分事件幂等的五条硬语义：

1. **键由「来源 + 来源业务单号」构成**，不由 CRED 生成——服务端生成等于每次请求都是新键，
   幂等形同虚设。
2. **首次结果要能回放**：存的是写后快照（JSON 载荷），不是「已执行」布尔值。
3. **同键不重算**：重放不读库、不重算 `clamp`、不再追加 `deductions`。
4. **失败即释放**：执行抛异常时占位不保留，避免「键被占死、业务没成功」。
5. **并发同键只有一个赢家**，输家拿第一次结果或失败重试。

**必须如实写出的两个幂等缺口**：

- `PUT /cred/merchants/{merchantId}` 与 `PUT /cred/merchants/{merchantId}/price` **不消费**
  `Idempotency-Key`（`grep` 契约 0 命中，口径 `P-60` 已登记）。同键连发两次会产生两条留痕/两个版本行。
  正确性靠「覆盖写 + 版本号收敛」，不靠幂等键。文档与前端**不得**假设这两条可安全重放。
- `redblack` 刷新是「全量重算 + upsert」，天然幂等，但**没有分布式锁**：多副本各自跑一次（§13 D-08）。

### 8.3 与 ACC 的调用方向与失败降级（显式小节）

**调用方向：CRED → ACC（出向，只读），没有反向调用。**

| 项 | 内容 |
|---|---|
| 谁调谁 | CRED 调用 ACC 读实名结果；ACC **从不**调用 CRED 的实名相关接口 |
| 端口定义 | `application/port/AccPort`（`realnameProfile(accountId)` → `RealnameProfile`） |
| 消费点一 | 商户入驻的实名闸门（§5.1 第 3 步）：未实名 → 3001，不落库 |
| 消费点二 | 人员建档的实名闸门与年龄闸门（§5.6）：缺出生日期/姓名/证件号 → 3001；年龄 <16 → 3010 |
| 地址与超时 | `cred.acc-base-url`（`CRED_ACC_BASE_URL`，口径 `E-25`）；读超时 `cred.acc-read-timeout-ms`（缺省 3000ms） |
| 当前实现 | **`StubAccPort`**：对任意账户返回 `VERIFIED` + 固定出生日期 + 固定姓名/证件号，**不发起网络请求** |
| 真实实现状态 | **待补充**：仓库内没有 `AccPort` 的 HTTP 实现，也没有它的调用代码（`DependencyHttpClient` 已备好超时与 base URL 口径，但当前无调用方） |

**失败降级规则（口径来自端口契约，不来自实现猜测）**：

| 场景 | `AccPort` 契约规定 | CRED 的处理 | 是否降级 |
|---|---|---|---|
| 账户不存在 | 返回 `UNKNOWN` | 与 `INCOMPLETE` 同等处理 → 3001 拒绝建档 | **不降级**（R-02） |
| ACC 查询失败/超时 | 返回 `UNKNOWN`（不抛异常） | 同上 → 3001 | **不降级** |
| 返回 `VERIFIED` 但缺出生日期 | 契约未禁止 | 人员建档 → 3001（无法判年龄，不凭空拦截也不放行） | 不降级 |
| 返回 `VERIFIED` 但缺姓名/证件号 | 契约未禁止 | 人员建档 → 3001（不臆造字段） | 不降级 |

为什么必须**不降级**：R-02 要求实名唯一口径。若 ACC 不可用时「先放行、事后再补」，
就等于让未实名的商户进了档案域，而这个洞在事后无法回填（档案已公示）。
所以本服务宁可在实名依赖抖动时拒绝入驻，也不做「人工核验降级」。

**幂等与超时**：出向只读，**不做重试**（重试会放大 ACC 压力且对 3001 的判定无帮助）；
当前无熔断、无本地缓存。真实实现接入时这三项（重试策略 / 熔断阈值 / 实名结果短缓存）
**待补充**——仓库内没有相应代码，本文不写估计值。

### 8.4 与 AICORE 的调用方向与失败降级（显式小节）

**调用方向：CRED → AICORE（出向，提交 OCR 预审任务），没有反向调用。**

| 项 | 内容 |
|---|---|
| 谁调谁 | CRED 向 AICORE 提交证照 OCR 预审、拿预审任务标识；AICORE 不回调 CRED |
| 端口定义 | `application/port/AicorePort`（`submitOcr(imageKey, docType)` → 任务标识） |
| 消费点一 | 商户入驻的 OCR 预审闸门（`MerchantOcrPrecheck`），`docType=LICENSE` |
| 消费点二 | 人员建档的证照提交（`docType=HEALTH_CERT` / `SKILL_CERT`） |
| 地址与超时 | `cred.aicore-base-url`（`CRED_AICORE_BASE_URL`，口径 `E-25`）；读超时缺省 3000ms |
| 当前实现 | **`StubAicorePort`**：返回 `stub-ocr:{docType}:{imageKey}` 占位串，**不发起网络请求** |
| 真实实现状态 | **待补充**：无 HTTP 实现、无任务轮询、无结果回写 |

**失败降级规则（商户建档与人员建档口径不同，按链路分列）**：

| 分支 | 商户建档（`MerchantOcrPrecheck`） | 人员建档（`PersonOnboardService`） | 是否阻断建档 |
|---|---|---|---|
| 图像对象键不可解析 | `OssPort.exists` 为 false → 3003，退回补传，不落库 | **无此分支**：`PersonOnboardService` 不依赖 `OssPort`，不校验对象键是否存在；只在入参层拒绝空对象键（1001） | 商户链路阻断；人员链路不适用 |
| AICORE 返回空任务号 | 返回 `null` / 空白 → 3003（「预审无结论」），不落库 | **无此分支**：不判任务号，空任务号不抛 3003 | 商户链路阻断；人员链路不阻断 |
| AICORE 调用抛出异常 | 只记 WARN，返回空串，**继续建档** | `try/catch` 后只记 WARN，**继续建档** | 两条链路都不阻断 |

两条链路的差异必须按链路读：`MerchantOcrPrecheck` 才是「对象键存在 + 空任务号 → 3003」的闸门；
人员建档的 `submitOcr` 只做「提交 + 异常兜底」，既没有 `OssPort` 依赖，也不因空任务号失败。

第三分支（异常）的口径值得单独说明：OCR 在本服务是「预审 + 人工核验兜底」，**AI 只标记不决策**。
把「依赖挂了」表达成「预审不通过」（3003）会让商户莫名被拒，且无法与「证照真的不合格」区分；
因此代码选择「异常放行、留给人工核验」。这与 3003 的语义严格区分：
3003 只表达「预审结论为不通过」，不表达「依赖不可用」。

**结果不入库**：`certificate.ocr_result` 当前**恒为 NULL**。原因很具体——stub 返回的是任务号字符串，
不是 OCR 结果 JSON，写进 JSON 列会在真实 MySQL 上触发 5001。真实 OCR 结果契约定档后再写入
（§13 D-09）。**不要**把「提交了任务」误读成「有了 OCR 结论」。

**幂等与超时**：OCR 提交是**重复可提交**的（每张证照一次），不做幂等键；失败重试策略与
结果轮询**待补充**（无真实实现）。

### 8.5 其他出向端口（当前全部为 stub）

| 端口 | 预期用途 | 当前实现 | 有调用点吗 |
|---|---|---|---|
| `EmpPort` | 读从业履历（权威在 EMP） | `StubEmpPort` | **是**（`PersonArchiveService` 的 `employmentHistory` 调用，`PersonArchiveService.java:123`；stub 返回空列表） |
| `TracePort` | 供应商联动（资质/履约） | `StubTracePort` | 否（TRACE 已裁剪，`G-2`） |
| `DashPort` | 异常标记每日推送（预警聚合） | `StubDashPort` | 否（DASH 不启用，§1.3） |
| `OssPort` | 校验证照对象键 | `StubOssPort`（按规则判定形态） | **是**（`MerchantOcrPrecheck`） |

这四条中 `TracePort` / `DashPort` 两条没有调用点；`OssPort` 与 `EmpPort` 都有调用点
（`EmpPort` 见 `PersonArchiveService` 的 `employmentHistory`）。没有调用点的读法应是「端口已定义、
能力未接入」，不是「已实现」。
评审时若看到 `StubDashPort` 就推断「CRED 会推预警」，那是误读。

### 8.6 加密、脱敏与日志（R-03）

| 机制 | 落点 | 规则 |
|---|---|---|
| 字段加密 | `AesGcmCipher` + `EncryptedStringTypeHandler` | L1/L2 敏感列（法人姓名、证件号、联系方式）AES-256-GCM 存密文；密钥经 `KeyProvider` 注入 |
| 等值检索 | `HmacSignature` + `license_no_hash` 列 | 营业执照用 HMAC-SHA256 指纹做等值查询（防重复入驻），指纹不出接口 |
| 出口脱敏 | `MaskingPolicy` | 姓名（`张*` / `李*华` / 四字名 `欧**娜`）、证件号（保留前 8 位）；空值不造空串 |
| 日志 | SLF4J，异常只进日志 | 明文证件号、密文密钥、内部 Token 永不进日志；日志只记业务号与错误类型 |
| 密钥缺失 | `CryptoConfiguration` | 启动期 fail-closed：`CRED_CRYPTO_KEY` / `CRED_HMAC_KEY` 缺失即启动失败（R-03 禁止明文降级） |

一个实现细节值得写进文档：`EncryptedStringTypeHandler` 以 `CharSequence` 为 javaType 注册，
**刻意不覆盖 `String` 的默认 handler**——否则全库字符串都会被加密，包括不需要加密的枚举码与业务号。

### 8.7 缓存与限流现状（缺口，不得虚构）

- **应用级缓存：无。** 没有 Caffeine、没有 Redis 结果缓存、没有从库路由。
  `README.md` §4.2 与 `er.md` §3 提到的「一店一档 / 红黑榜 / 网红店多级缓存、空值缓存防穿透、
  随机 TTL + 互斥重建」是**设计目标**，当前**一行缓存代码都没有**。
- **限流：无。** 本服务没有接口级限流器（无令牌桶、无计数器）；流量治理由网关限流档位承担。
- **热点压力**：一店一档聚合是「4 次单表查询 + JSON 解析」的实时拼装，每次请求都打库；
  榜单读取是单表分页。批量导流场景下的表现**未实测**（§9.2）。
- 这两条在评审时的正确写法是「缺口 + 当前替代（网关限流 + 直读库）」，不是「已具备」。

### 8.8 注入防护与分页夹紧

- **SQL 注入面**：全部走 MyBatis `#{}` 参数绑定；动态表名**不存在**（没有分片表），
  因此不需要 ACC 那种表名白名单拦截器。
- **LIKE 元字符**：关键词检索前由 `MerchantSupport.likePattern` 转义，避免用户输入把 `%`/`_`
  当通配符造成全表扫描。
- **分页夹紧**：唯一出口是公共 `PageResult` 构造器（经 `CredRequests.normalizePage` 调用）：
  `page <= 0` → 1、`pageSize` 上限 100 且**超限夹紧不报错**、`pageSize <= 0` → 默认值。
  服务内**不二次夹紧**（`MerchantAuditService` / `RedBlackQueryService` 都只做 offset 换算）。
- **offset 溢出**：offset 一律用 `long` 计算；超出 DAO 入参 `int` 范围时不查分页、直接回空页
  （`total` 仍取同条件 count）。理由：`page` 已归一为 ≥1，越界只意味着翻过末尾，
  而 `int` 溢出会变成负 offset → SQL 语法错 → 500。

### 8.9 R-02 / R-03 / R-07 的横切兜底

| 层 | 兜底手段 | 能拦住什么 |
|---|---|---|
| 输入侧 | 入驻/建档请求体**不含证件号与照片**（契约里没有这些字段） | 「顺手收集证件号」的越界设计 |
| 加密层 | `EncryptedStringTypeHandler` 在写库时加密，应用层不手工加密 | 忘记加密导致明文入库 |
| 出口侧 | `MaskingPolicy` 单一实现 + 视图字段裁剪 | 各控制器各写一套脱敏、脱漏 |
| 结构化 | `merchant_archive` 是公示快照，`legal_person` / `license_no_hash` 不在任何 View 里 | 公示页「顺手带出」明文 |
| 权限 | 本人/监管判定在各用例内部（2002） | 水平越权改档案 |
| 价格 | 价目表只存商户提交的条目，无定价计算代码 | 平台代定价（R-07） |

这六层的关系是「越往下越难绕过」，而不是「有一层就够了」。

---

## 9. 非功能与容量

### 9.1 目标口径（引用，不复述数字）

- 平台通用基线与本服务专项要求见 `services/cred/docs/README.md` §4.1 / §4.2；
  其中本服务的可用性等级为 **L2**（≥99.9%）。
- 基线数字（构建、测试规模、覆盖率等）见 `BASELINE.md`；本文不搬数字。
- 端口与环境变量的权威取值见 `docs/联调口径/env.md`。

### 9.2 实测结论：待补充

仓库内**没有** `cred` 的压测报告或线上实测记录（吞吐、P95/P99、连接池水位、Redis 命令耗时均无）。
因此本文不给任何性能数字——按 14 号规范 §五 第 6 条，无实测就写「待补充」，不填估计值。

已确认的事实（是设计事实，不是性能数字）：

- 一店一档聚合是「4 次单表查询 + JSON 解析」的实时拼装，无缓存（§8.7）。
- 找好店列表按信用分排序，排序字段有索引（`merchant_archive.idx_credit`），但**没有**分页深翻优化。
- 严格依赖 MySQL 与 Redis 同时可用（两者缺一即启动失败），单点风险见 §9.5。

### 9.3 容量结论

| 维度 | 结论 | 依据 |
|---|---|---|
| 水平扩展 | 进程无状态，可多实例；状态全在 MySQL / Redis | §2.1 |
| 多实例副作用 | 红黑榜刷新会在每个副本各跑一次（幂等但重复做功） | §2.5、§13 D-08 |
| 分表 | 无分表、无归档通道，`certificate` 是唯一可能先撞阈值的候选表 | §7.2 |
| 连接占用 | 每个 DAO 方法各占一条连接；请求内多次 DAO 调用 = 多次开合 | §7.4 |
| 大字段 | 无大字段、无二进制列；证照原文在 OSS，本服务只存键 | §7.1 |
| 榜单规模 | 榜单是「满足阈值的主体」快照，量级与主体数同阶；刷新时全量扫现有榜单行（分页 100） | §5.5 |

### 9.4 超时、重试与幂等预算

| 环节 | 超时 | 重试策略 |
|---|---|---|
| ACC 实名读 | 端口级读超时（缺省 3000ms，`cred.acc-read-timeout-ms`） | **不重试**；失败按 `UNKNOWN` → 3001 拒绝（R-02） |
| AICORE OCR 提交 | 端口级读超时（缺省 3000ms） | 提交失败只 WARN 放行；**不自动重试** |
| OSS 键校验 | 由端口实现决定（当前 stub 无网络） | 不重试；键不存在即 3003 |
| 评分事件写库 | 无显式超时（由连接池与驱动决定） | 上游可凭同一 `source + bizId` 重试（幂等） |
| 数据库 | 连接池默认 | 不自动重试写操作；由调用方凭幂等键重试 |
| Redis（幂等） | 客户端默认 | 不重试：幂等抢占失败即请求失败 |

原则：**能安全重试的只有带幂等键的写操作**（目前只有评分事件）。
实名、OCR、价目表（无幂等键）三条一律不自动重试，把决定权交回调用方。

### 9.5 可用性与容灾

- L2 目标与容灾口径（同城双活 + 异地灾备、RPO/RTO）见 `README.md` §4；本文不重复。
- 单点风险按影响排序：**MySQL**（服务直接启动失败）> **Redis**（启动失败或幂等失效）>
  **ACC**（入驻/建档全链路被 3001 挡住）> **AICORE**（仅预审分支，异常放行）。
- 降级策略是「**不降级到不安全实现**」：库不可用就启动失败，实名不可用就拒绝入驻，
  宁可不可用也不产出「未实名但已公示」的档案。

---

## 10. 配置与部署

### 10.1 配置项（键名 + 语义，取值回指唯一出处）

| 配置键 | 环境变量 | 语义 | 缺省语义 |
|---|---|---|---|
| `server.port` | `SERVER_PORT` | 监听端口 | `8085`（口径 `E-09` / `P-27`） |
| `cred.db-url` / `db-user` / `db-password` | `CRED_DB_URL` / `CRED_DB_USER` / `CRED_DB_PASSWORD` | 数据源；**空即启动失败** | 见 `E-23` |
| `cred.redis-uri` | `CRED_REDIS_URI` | Redis 连接（≥6.2，`GETDEL`） | 见 `E-24`；空且未开兜底即启动失败 |
| `cred.allow-in-memory-redis` | `CRED_ALLOW_IN_MEMORY_REDIS` | 是否允许进程内幂等兜底 | `false`（仅测试置 `true`，`E-29`） |
| `cred.instance-id` / `cred.worker-id` | `CRED_INSTANCE_ID` / `CRED_WORKER_ID` | 实例标识与雪花 workerId（多副本必须互不相同） | 见 `E-29` |
| `cred.idempotency-ttl` | `CRED_IDEMPOTENCY_TTL` | 幂等记录保留时长 | 见 `E-29` |
| `cred.internal-token` | `CRED_INTERNAL_TOKEN` | 服务端间 `X-Internal-Token`；**空则两条内部路径一律 401** | 见 `E-26`（必填） |
| `cred.crypto-key` | `CRED_CRYPTO_KEY` | AES-256-GCM 密钥（32 字节 Base64）；**空即启动失败** | 见 `E-28`（必填） |
| `cred.hmac-key` | `CRED_HMAC_KEY` | HMAC-SHA256 指纹密钥；**空即启动失败** | 见 `E-28`（必填） |
| `cred.acc-base-url` / `acc-read-timeout-ms` | `CRED_ACC_BASE_URL` / `CRED_ACC_READ_TIMEOUT_MS` | ACC 出向地址与读超时 | 见 `E-25`；当前实现**无条件**装配 `StubAccPort`，地址不参与选择 |
| `cred.aicore-base-url` / `aicore-read-timeout-ms` | `CRED_AICORE_BASE_URL` / `CRED_AICORE_READ_TIMEOUT_MS` | AICORE 出向地址与读超时 | 见 `E-25`；当前实现**无条件**装配 `StubAicorePort`，地址不参与选择 |
| `cred.emp-*` / `trace-*` / `dash-*` | `CRED_EMP_*` / `CRED_TRACE_*` / `CRED_DASH_*` | 其余出向（`TracePort` / `DashPort` 当前无调用点；`EmpPort` 有调用点，§8.5） | 见 `E-25`；当前实现**无条件**装配 stub，地址不参与选择 |
| `cred.oss-*` | `CRED_OSS_*` | OSS 端点/桶/AK/SK（本阶段只校验键） | 见 `E-27`（stub） |
| `spring.profiles.active` | `SPRING_PROFILES_ACTIVE` | `dev` 时注册身份头过滤器 | 生产不设 `dev` |
| 网关侧 | `GATEWAY_CRED_URI` | 网关到 CRED 的转发目标 | 见 `E-31` |

环境变量的完整语义、取值示例与校验命令见 `docs/联调口径/env.md` 的 `E-23` ~ `E-29`；
本文只维护「键 → 作用 → 缺省行为」，不复制取值。

### 10.2 启动依赖与顺序（fail-closed，没有占位数据源）

| 阶段 | 失败条件 | 结果 |
|---|---|---|
| 1. 配置绑定（`CredProperties`） | 绑定非法 | 启动失败 |
| 2. 数据源（`CredConfiguration#dataSource`） | `cred.db-url` 为空 | **启动失败**（`IllegalStateException`，明确写「不允许占位数据源」） |
| 3. Flyway（`@Bean(initMethod="migrate")`） | 连不上库 / 迁移失败 | **启动失败** |
| 4. Redis（`stringRedisOps`） | URI 为空且 `allow-in-memory-redis=false` | **启动失败**（不允许静默退化为进程内） |
| 5. 密钥（`CryptoConfiguration`） | `crypto-key` / `hmac-key` 为空 | **启动失败**（R-03 禁止明文降级） |
| 6. 过滤器（`InternalTokenFilter`，order 0） | 期望 Token 为空 | **启动成功但两条内部路径一律 401**（fail-closed，不是放行） |
| 7. 身份过滤器（order 1） | 非 `dev` profile | 不注册（生产由网关负责） |
| 8. 调度（`@EnableScheduling`） | — | 启动成功，02:00 触发榜单刷新 |
| 9. Web 容器 | 端口占用 | 启动失败 |

这里的取舍与 ACC 相反：**没有「无库可启动」形态**。理由是本服务的核心价值是持久化档案，
一个「起来了但读不到任何档案」的进程没有诊断价值，反而会掩盖部署错误。

### 10.3 部署形态

- **构建**：`mvn -f services/cred/pom.xml verify -nsu`；产物由 `spring-boot-maven-plugin` 打包。
- **配置注入**：全部走环境变量（部署方注入），密钥不入镜像、不入仓库。
- **部署红线**：
  1. 必须能拿到网关注入的 `X-User-*`——**不要**把 CRED 端口直接暴露给公网或前端绕过网关；
  2. Redis 必须 ≥6.2（`GETDEL`），否则幂等释放路径不可用；
  3. 多副本时 `CRED_WORKER_ID` 必须互不相同，否则雪花号可能冲突；
  4. `CRED_INTERNAL_TOKEN` 必须与各调用方（EMP / TRADE / TICKET / AICORE / TRACE）的入向值**同值**，
     任一不等即 401。
- **探活现状**：本服务**没有** `/health` 端点（见 §11.1）。`BASELINE.md` 登记的探活口径是
  「带信任头的读端点」——裸请求 401 + 2001 本身即可证明「进程 + 鉴权」在生效。

### 10.4 部署组合矩阵

| `CRED_DB_URL` | `CRED_REDIS_URI` | `CRED_ALLOW_IN_MEMORY_REDIS` | 结果 | 适用 |
|---|---|---|---|---|
| 非空 | 非空 | `false` | 启动（真库 + 真 Redis） | 生产、联调 |
| 非空 | 空 | `true` | 启动（真库 + 进程内幂等） | **仅单测**，多实例幂等失效 |
| 空 | 任意 | 任意 | **启动失败** | — |
| 非空 | 空 | `false` | **启动失败** | — |
| 非空 | 空 | `true` 但缺 `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY` | **启动失败**（密钥 fail-closed） | — |

### 10.5 本地运行

1. 复制 `services/cred/.env.example` 为 `.env.local` 并填 `CRED_DB_URL` / `CRED_REDIS_URI` /
   两个密钥 / `CRED_INTERNAL_TOKEN`（**四项缺一即启动失败**）。
2. 本地依赖 MySQL 映射 `3307`（避免与本机 `3306` 冲突）、Redis 无密码可直接用
   `redis://localhost:6379/0`；环境准备细节见 `services/cred/DEV_ENV.md`。
3. `SPRING_PROFILES_ACTIVE=dev` 才会注册身份头过滤器；联调时按需带
   `X-User-Id` / `X-User-Role`（服务端间接口则带 `X-Internal-Token`）。
4. 出向 stub 是**无条件**装配的，地址不参与选择：入驻不会真的校验实名、OCR 不会真的识别——这在本地是可接受的，
   但**不能**据此判断「实名/OCR 链路已通」（§8.3 / §8.4）。

---

## 11. 可观测与运维

### 11.1 指标：缺失（如实登记）

`cred` **未引入** actuator、micrometer 或任何指标注册表（`pom.xml` 无相关依赖）。因此：

- **没有** `/actuator/*` 端点，没有 Prometheus 指标，没有 Grafana 面板，没有告警规则。
- **没有** `/health` 或 `/health/ready` 端点（`BASELINE.md` 已登记：裸请求 `/health` 返回 500 + 5000，
  属服务现状而非缺陷）。
- 本文**不描述**任何面板名、指标名、告警阈值或截图——它们不存在。
- 全仓唯一引入 actuator 与 micrometer 的服务是网关；CRED 的可观测性目前全部落在日志与 traceId 上。

这条是能力缺口，已登记为 §13 D-01。它意味着「评分事件幂等冲突率」「版本锁冲突率」
「榜单单次刷新耗时」这些本该告警的信号，现在只能靠事后翻日志。

### 11.2 日志：当前唯一的一等公民

| 维度 | 现状 |
|---|---|
| 框架 | SLF4J（Spring Boot 默认 Logback 配置） |
| 关键日志点 | 入驻受理（商户号 + 核验状态 + OCR 任务号）、榜单刷新完成（上榜/改榜条数）、AICORE 预审失败（WARN）、档案维护跳过证照行（WARN） |
| 错误日志 | `GlobalExceptionHandler` 统一记：5xx 记 error + 异常类型与堆栈，4xx 记 warn + 类型与 message |
| 脱敏 | 明文证件号、密钥、内部 Token 不进日志；日志只承载业务号与错误类型 |
| 审计 | **没有**独立审计 logger，也没有 WORM/哈希链存证（`er.md` §3 的「全链路审计日志 ≥6 个月」是目标，不是现状，§13 D-01） |

### 11.3 traceId 透传

- **生成职责唯一归网关**；CRED 只读取请求头 `X-Request-Id`，缺失或非法时返回空串，**不自行生成**
  （两个生成点会产生「谁先生效」的歧义，破坏全链路串链）。
- 每个响应的 `Envelope` 都回填该 traceId；前端报障时可直接拿它串日志。
- 过滤器层写的错误信封（401 + 2001 / 403 + 2002）同样带 traceId——它们不经过 Controller，
  但仍用同一个 `TraceId.read`。

### 11.4 人工排障路径（当前唯一可行的路径）

1. **看响应信封**：业务码 + traceId。401 看身份头/内部 Token，403 看角色，2002 看越权对象，
   3001 看实名，3003 看证照/OCR，3006 看对象是否存在，3007 看版本/状态冲突，3008 看重复入驻。
2. **拿 traceId 去网关 access log**：确认请求是否到达 CRED、是否被网关拦下（鉴权/限流/路由）。
3. **在 CRED 日志里按 traceId 或业务号检索**：确认走到了哪一步、抛了什么。
4. **库侧核对**：`merchant` 是否有行、`merchant_archive` 是否 1:1 存在、`credit_score` 的
   `version` / `updated_source` 是否符合预期、`price_list` 的 `max(version)` 是否为客户端基线。
5. **Redis 核对**（幂等类问题）：`cred:score:event:{source}:{bizId}` 是否存在、TTL 是否合理。
6. **探活**：`GET /cred/merchants` 带 `X-User-Id` / `X-User-Role` → 200 + `code=0` 证明
   「进程 + 鉴权 + 数据库」三段通；裸请求 401 + 2001 证明鉴权在生效。

### 11.5 告警与仪表盘：无

没有告警通道、没有仪表盘、没有 SLO 看板。当前替代是「人盯日志 + 定时任务日志」。
这条与 §11.1 同源，不重复登记债务。

### 11.6 运维动作清单

| 场景 | 动作 | 风险提示 |
|---|---|---|
| 新增表结构 | 新增 Flyway 版本（`V2` 起），**不改已执行的 V1** | 改 V1 会让所有环境的校验和失配、启动失败 |
| Redis 故障 | 恢复实例；确认 `CRED_INTERNAL_TOKEN` 未变 | 故障期间评分事件无法幂等，请求直接失败 |
| 密钥轮换 | 同批更新 `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY` 与部署方 | 换加密密钥会让**既有密文无法解密**（需先做数据迁移方案） |
| 内部 Token 轮换 | 与全部调用方同批更新 | 不同值 → 调用方 401，评分事件全部失败 |
| 榜单刷新异常 | 查 02:00 的日志（上一行「红黑榜每日刷新完成」） | 刷新失败不影响读，榜单停在上一版快照 |
| 多副本扩缩容 | 保证 `CRED_WORKER_ID` 唯一 | 重复 workerId → 雪花号冲突 |

---

## 12. 测试与验收

> 本服务**没有** `test-plan.md`。本章只写「覆盖了什么 / 没覆盖什么」的结论；
> 用例规模、覆盖率与执行结果以 `BASELINE.md` 与测试报告为准，**不写用例数**。

### 12.1 覆盖范围结论

测试树按层组织（`services/cred/src/test/java/com/msz/cred/` 下的包名即分层）：

| 层（包） | 覆盖 | 缺口 |
|---|---|---|
| `domain` | 分数夹紧与榜单阈值、两维权重与 `dims` JSON 读写、证照状态推导、脱敏规则、业务号前缀解析 | — |
| `application` | 入驻闸门顺序、档案查询/维护、价目表版本锁、承诺状态机、禁购标记、评分事件幂等与扣分追加、供应商回写、人员建档年龄分支 | 出向端口全为桩，**真实 ACC/AICORE 交互未覆盖**（§8.3 / §8.4） |
| `controller` | 参数解析、分页归一、监管校验、错误码映射、traceId 透传、视图投影 | — |
| `repository` | 8 个 Mapper 的 SQL 与 DAO 事务语义（会话开合、0 行翻译） | 真实库场景见下条 |
| `schema` | 迁移脚本 DDL 与 `er.md` 的一致性（表/键/索引） | — |
| `contract` | 契约 schema 与实现字段的对照 | 服务端间接口只在 `x-external-interfaces`，契约测试需单独覆盖 |
| `security` | 脱敏与越权回归（R-03 / 2002） | 无 MFA 类场景（本服务无 MFA 门） |
| `structure` | 分层结构断言（包边界、命名后缀） | 与 `check-java-layering.mjs` 重叠，属双保险 |
| `infrastructure` | 加密/指纹/两个过滤器/内存 Redis 兜底 | — |
| `config` | 装配断言（Bean 存在、`SqlSessionFactory` 注册 8 个 Mapper） | — |
| `pojo` | 实体映射与视图投影的字段完整性 | — |

### 12.2 真实依赖边界（拦什么、缺什么）

| 防线 | 拦住的问题 | 现状 |
|---|---|---|
| `CredRepositoryMysqlTest`（真实 MySQL 集成） | 「写不落库」「跨表不原子」「密文列读写不一致」 | **默认 `@Disabled`**：需要本地 `3307` 的 `cred` 库；默认跳过的原因写在类注释里（spec 要求「不依赖外部服务也能通过」）。这意味着**默认 CI 不验证真实库行为** |
| `CredSchemaSqlTest` | 迁移 DDL 与 `er.md` 漂移 | 生效（纯文本比对，不需库） |
| `CredApiContractTest` / `CredContractTest` | 契约字段与实现的对照 | 生效 |
| `MaskingAndAuthorizationRegressionTest` | 脱敏回归与越权回归 | 生效 |
| 幂等语义测试 | 同 `source + bizId` 重放不二次计分 | 生效（内存 Redis 兜底） |

设计原则：**能挡真实缺陷的是真实依赖测试**。本服务最容易被「单测全绿」掩盖的三件事是
（a）跨表写是否真原子、（b）密文列是否真能读回、（c）Redis `GETDEL` 的真实行为——
它们都在 `@Disabled` 的那个类里。这属于**已知缺口**（§13 D-12），不是「没这个问题」。

### 12.3 验收命令

```powershell
mvn -f services/cred/pom.xml verify -nsu
node scripts/check-java-layering.mjs --service cred
```

预期：`mvn verify` BUILD SUCCESS（用例规模见 `BASELINE.md`；默认跳过真实 MySQL 集成测试）；
分层校验 exit 0，输出 `violations=0 exempted=0`。

### 12.4 未覆盖项（登记，不当作已覆盖）

- **真实 MySQL 的跨表原子性与密文读写**：默认跳过（§12.2）。
- **ACC / AICORE 的真实交互**：端口是 stub，没有 HTTP 客户端，「实名超时后拒绝入驻」这类
  行为只在桩层面被验证。
- **性能与容量**：无压测（§9.2）。
- **并发**：版本锁与幂等键的并发语义只在单进程内验证，多副本下的抢占未演练。
- **定时任务**：刷新逻辑被单测覆盖，但「02:00 真的触发」只由注解常量断言保证，无端到端演练。
- **限流 / 缓存**：本服务没有这两项能力，因此没有对应测试（§8.7）。

---

## 13. 技术债与演进

### 13.1 债务表

| # | 缺口 | 影响 | 去向 |
|---|---|---|---|
| D-01 | 无指标 / 无告警 / 无 `/health` / 无独立审计日志（无 actuator、micrometer） | 幂等冲突率、版本锁冲突率、刷榜耗时均不可观测；登入类问题只能事后翻日志 | 待排期：引入 actuator + micrometer（或统一由网关采集）；审计日志随 M1 合规要求补齐 |
| D-02 | 商户名称来源是「法人姓名的脱敏形态」（`张*`） | 消费端看到的店名不是真实店名，一店一档可读性受损 | AICORE OCR 返回真实证照字段后改为 OCR 提取的名称（代码已留单点待办） |
| D-03 | 核验状态机**没有审批端点**：`MerchantDao.updateAuditStatus` 已实现，但无 HTTP 入口 | 所有档案永久停在 `PENDING`，监管侧无法在系统内完成核验 | 补监管核验 operation + 契约（与 `AC-1` 同批） |
| D-04 | 供应商信用分回写**断链**：TRACE 已裁剪，无调用方 | 供应商分只能等外部回写，否则永远缺行 | 恢复 TRACE 或改由其他域计算（`G-2`）；当前口径是「供应商分只读展示，标注计算域未纳入本版」 |
| D-05 | 监管端**没有** L1/L2 明文通道 | 「监管核验」只能看脱敏值，无法在系统内做原文比对 | 若业务确需，需新开 operation + 解密视图 + 审计留痕（涉及 R-03 评审） |
| D-06 | 无应用级缓存、无限流 | 热点档案每次请求都打库；流量治理完全依赖网关 | 按 `README.md` §4.2 的目标做多级缓存（本地 + Redis，空值缓存/随机 TTL/互斥重建） |
| D-07 | `price_list` 的 `DRAFT` / `DISPUTED` **无置位路径**；两条 `PUT` **无幂等键** | 价格公示状态机只实现了「已公示」一态；网络重试可能产生两个版本行 | 状态机定档后加迁移与 operation；幂等键按 `P-60` 二选一收口（声明并落去重，或明确写进契约「覆盖写、靠版本收敛」） |
| D-08 | 红黑榜刷新无分布式锁 | 多副本各自跑一次：结果幂等但重复做功，日志重复 | 引入数据库租约或调度平台（参考 TRADE 的 `scheduled_task_lease` 做法） |
| D-09 | ACC / AICORE / EMP / TRACE / DASH 端口**全为 stub**；`ocr_result` 恒为 NULL | 实名与 OCR 未真实联通；`certificate.ocr_result` 无内容 | 真实客户端接入时保持端口签名不变，补超时/重试/熔断（§8.3 / §8.4 的「待补充」项） |
| D-10 | 监管核验的 `certStatus` 筛选在应用层过滤，窗口上限 1000 行 | 窗口外的匹配行会漏计 | 在 `MerchantArchiveMapper` 增加带 `valid_to` 条件的审计分页查询（推荐），或接受上限并登记 |
| D-11 | `AC-1`：出参缺 `certExpireAt` / `expiringSoon` | 监管端「临期/过期」无法直接表达，只能由前端按 `certStatus` 猜 | 契约补字段（`docs/architecture/02` §3.1 已定 `AC-1`） |
| D-12 | 真实 MySQL 集成测试默认 `@Disabled` | 默认 CI 不验证跨表原子性与密文读写 | 收口阶段以 `CRED_IT_MYSQL=true` 启用，或接内嵌数据库 |
| D-13 | 无归档通道；`certificate` 可能先撞分片阈值 | 单表增长后只能靠加索引硬扛 | 先监控行数（当前连指标都没有，见 D-01），再评估归档或按主体分片 |

### 13.2 演进方向

- **监管核验闭环**：补审批 operation（D-03）→ 补 `certExpireAt` / `expiringSoon`（D-11）→
  监管端「核验 + 临期」两个页面即可完整落地（`docs/architecture/02` §3 的复用结论）。
- **出向依赖真实化**：ACC / AICORE 客户端按现有端口签名替换 stub（D-09），
  同步补超时、重试上限与失败口径，并把 §8.3 / §8.4 的「待补充」逐条填实。
- **缓存与限流**：一店一档与榜单按 `README.md` §4.2 的目标做多级缓存（D-06）；
  限流继续由网关承担，本服务不重复实现。
- **榜单刷新去重**：多副本场景引入租约（D-08），避免重复做功。
- **表结构演进**：一律走 expand-migrate-contract，禁止破坏性 DDL 直上生产；已执行的迁移不改。

### 13.3 不建议做的事

| 想法 | 为什么不做 |
|---|---|
| 让其他服务直写 `credit_score` 表 | 直接破坏「信用分唯一权威」边界（§1.7）：分数会有两套来路，`version` 也挡不住「谁写的」 |
| 在 CRED 里实现评分公式（把 `points` 换成「综合评分算法」） | 公式属各域与 TRACE；CRED 只做累加与存储，自造公式会让「分数怎么来的」失去唯一解释 |
| 给价目表加定价/推荐价 | 违反 R-07（平台不代定价），价目表只存商户提交的条目 |
| 用「监管角色」当明文通行证 | 破坏 R-03；当前实现**没有**明文通道是刻意的（D-05 要走评审，不是加个 `if`） |
| 为了消 3001 而在实名依赖抖动时放行入驻 | 违反 R-02，且事后无法回填（档案已公示） |
| 在本文补一个性能数字「让文档好看」 | 无实测即估计值，评审必返工（14 号规范 §五 第 6 条） |

---

## 附录

### 附录 A 术语

| 术语 | 含义 |
|---|---|
| 一店一档 | 单商户的公示档案聚合：证照 + 处罚 + 抽检 + 投诉率 + 好评率 + 分数快照 + 异常标记 |
| 一人一档 | 从业人员的档案：实名回传的姓名/证件号（密文）+ 职业 + 证照 + 核验状态 |
| 信用分唯一权威 | `credit_score` 是商户/人员/供应商分数的唯一存储与唯一写入口（§1.7） |
| 评分事件 | 外部服务上报的分值变动报文，键为 `source + bizId`，语义是「旧分 + 增量」 |
| 供应商回写 | TRACE 算好供应商分后整值覆盖写入，与事件累加是两条不同口径 |
| 红黑榜 | 按分数阈值（≥85 红 / <60 黑）生成的主体榜单快照，名称脱敏 |
| 榜单快照 | `redblack` 表里的行：主体、榜别、分数、原因、品类、生效时间 |
| 落榜 | 分数落在 `[60, 85)`，刷新时删除该主体既有榜单行 |
| 异常标记 | `merchant_archive.anomaly_tags`：证照临期/年检/投诉激增等标签 |
| 临期 | 证照距到期 ≤ 30 天（`CertificatePolicy.EXPIRING_DAYS`，`er.md` §5.7 仍待标定） |
| 版本留痕 | 价目表每次提交插一个新版本行，旧行不改，当前版本 = `max(version)` |
| 版本乐观锁 | 客户端传入基线 `version`，与当前最大值不符即 3007 |
| 禁入承诺 | 娱乐/网吧类目的「未成年人禁入」标注，`COMMITTED ⇄ REVOKED` |
| 禁购标记 | `merchant.age_gate_restricted`；执行在下单侧（TRADE），本服务只存事实 |
| 内部 Token | `X-Internal-Token`，服务端间调用凭据；与 `X-User-*` 身份头**互不替代** |
| 脱敏 | `MaskingPolicy`：姓名保留首尾、证件号保留前 8 位，其余打星 |
| 指纹 | 营业执照的 HMAC-SHA256 值，用于等值查重（防重复入驻），不出接口 |
| 业务号前缀 | `m_`（商户）/ `p_`（人员）；只用于路由解析，主体类型以 `subject_type` 为准 |
| 裁剪说明 | 被裁剪章节的显式声明标记（本文无裁剪项） |

### 附录 B 自检命令

| 校验目的 | 命令 | 预期结果 |
|---|---|---|
| 章节完整性 + 裁剪标记 + 自检脚本存在 + 路径可解析 | `node scripts/check-service-tech-docs.mjs` | exit 0；登记表置「已交付」后必须 PASS（该条件已成立）；输出含 `cred(进程型): 章节 15/15 · 自检命令 5/5 · 路径引用 28/28` |
| 同上，机器可读明细 | `node scripts/check-service-tech-docs.mjs --json` | exit 0；JSON 顶层 `problems` 为空即通过（该输出**没有** `violations` 字段；`summary.delivered=10`、`summary.undeliveredServices=[]`） |
| 同上，打印实际匹配到的章节与行号 | `node scripts/check-service-tech-docs.mjs --verbose` | exit 0；打印各**已交付**服务的章节明细，其中含 `cred(进程型): 章节 15/15 · 自检命令 5/5 · 路径引用 28/28` |
| `E-`/`P-`/`C-` 编号有效性（全仓 `.md` 扫描） | `node scripts/check-doc-consistency.mjs` | exit 0；`PASS` 计数含本文件（本文件引用的编号均已在 `docs/联调口径/` 登记） |
| 契约与文档状态一致性 | `node scripts/check-doc-contract-status.mjs` | exit 0 |
| 契约 ↔ 产物漂移（只报告） | `node scripts/check-contract-drift.mjs --report` | exit 0；已知落后项逐条打印 |
| Java 分层（G-01…G-18） | `node scripts/check-java-layering.mjs --service cred` | exit 0；输出 `LAYERING_CHECK services=1 files=188 violations=0 exempted=0 baselineEntries=0` |
| 服务构建与测试 | `mvn -f services/cred/pom.xml verify -nsu` | BUILD SUCCESS（用例规模见 `BASELINE.md`） |

抽查本文是否违反 14 号规范 §五 的禁止事项（四条都应为 0 命中）：

```powershell
# 不得出现版本号字面量（通用三段式，不写死任何具体版本）。
# 排除 `#### 1.7.x` 小节标题与 `§1.7.x` 引用后应为 0。
(Select-String -Path 'services/cred/docs/tech.md' -Pattern '(?<!§)(?<!#### )v?\d+\.\d+\.\d+').Count
(Select-String -Path 'services/cred/docs/tech.md' -Pattern '共\s*\d+\s*个\s*operation').Count  # operation 总数断言：应为 0
(Select-String -Path 'services/cred/docs/tech.md' -Pattern 'VARCHAR\(\d+\)').Count       # 字段类型：应为 0
(Select-String -Path 'services/cred/docs/tech.md' -Pattern 'NOT\s+NULL').Count           # 列约束：应为 0
```

骨架自检（本文自己的口径，不依赖登记表状态）：

```powershell
(Select-String -Path 'services/cred/docs/tech.md' -Pattern '^## ').Count   # 应为 15（14 章 + 附录）
```

#### 人工核对（契约与库表一致性）

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 表数量与表名 | `services/cred/docs/er.md` 实体清单 | 逐表一一对应，无增无减 |
| 分片键与分表策略 | `services/cred/docs/er.md` 的分库分表方案节 | 分片键与「哪些表按月」结论一致 |
| 事务边界与幂等键 | `services/cred/docs/er.md` 的关键设计约定节 + 本文件对应章 | 表述互相引用且无矛盾 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### 附录 C 文档维护约定

1. 本文与唯一出处表是单向依赖：正文只引用，不定义事实；事实冲突时改本文。
2. 契约增删 operation → 同 PR 更新 §6.2 台账；服务端间接口变化 → 同 PR 更新 §6.4 与
   `docs/联调口径/contract.md` 的 `C-10` / `C-13` / `C-15`。
3. 分层校验输出变化（`violations` / `exempted` / `baselineEntries` 任一非 0）→ 同 PR 更新 §3.4，
   **不得**把带豁免的状态写成「零违规」。
4. 出向端口从 stub 换成真实实现 → 同 PR 填实 §8.3 / §8.4 的「待补充」项（重试、熔断、缓存），
   并删除 §13 D-09。
5. Flyway 新增迁移 → 同 PR 更新 §7.5；表或唯一键变化 → 同 PR 更新 §7.3 并核对 `er.md`。
6. 新增指标或告警 → 同 PR 删除 §11.1 的「缺失」结论并补实际能力，**不得**提前写「已具备」。
7. 章名如需变更：按 14 号规范 §九，同批改规范、门禁常量与本文 H2，缺一处即假绿。

### 附录 D 本文与规范条款的对应

| 14 号规范条款 | 本文落点 |
|---|---|
| §二 14 章 + 附录 | 全文（`## 0` ~ `## 13` + `## 附录`） |
| §三 有库 Java 全章 | 无裁剪章节；§3 写六包落点，§4 / §7 写领域与存储结论 |
| §四 裁剪说明格式 | 不适用（无裁剪），§0.1 已声明「无裁剪」 |
| §五 禁止事项 | 全文不写版本号 / operation 总数 / 用例数 / 字段类型；§9.2 无实测写「待补充」；§11.1 指标缺失如实登记 |
| §六 唯一出处表 | §0.2（六行逐字） |
| §七 自检口径 | 附录 B |
| §八 门禁判红口径 | 附录 B 第一行命令 + §0.1 服务码一致性 |