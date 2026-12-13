# 账户服务（ACC · acc）技术文档

> 本文是 `services/acc` 的技术文档，服务码 `acc`。章节骨架、裁剪规则与写作口径以
> `docs/standards/14-服务技术文档规范.md` 为唯一来源；本文只承载「结构 / 链路 / 机制 / 非功能 / 运维 / 债」
> 这一层判断，契约、库表、端口、基线数字一律引用唯一出处，不在正文复述。

## 0. 文档元信息

### 0.1 基本信息

| 项 | 内容 |
|---|---|
| 服务码 | `acc`（与服务目录 `services/acc` 同名，门禁交叉校验此一致） |
| 服务名 | 账户服务（Account） |
| 类型 | `svc` —— 有库 Java 进程（Java 17 + Spring Boot 3，模块化单体中的一个域） |
| 文档状态 | 已成稿；交付登记状态以 `docs/技术文档索引.md` 为准（首次成稿 2026-12-07） |
| 写作依据 | 14 号规范 §二（章节清单）/ §四（裁剪格式）/ §五（禁止事项）/ §六（唯一出处表）/ §七（自检口径） |
| 骨架裁剪 | **无裁剪**：`acc` 属「有库 Java」，14 章 + 附录全章适用，无被裁剪章节 |
| 维护触发 | 包结构、会话存储、Flyway 迁移、幂等语义、部署组合任一项变化时必须同 PR 更新本文对应章 |

### 0.2 唯一出处表（六行，固定）

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | `services/acc/docs/openapi.yaml` |
| 库表 | `services/acc/docs/er.md` |
| 服务定位与边界 | `services/acc/docs/README.md` |
| 端口与环境变量 | `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

这张表是「本文所有事实从哪来」的溯源入口。本文与该表是**单向依赖**：正文引用表内出处，
不反向定义事实；发现不一致时改本文，不改契约或库表去迁就文档。

### 0.3 与既有文档的引用关系（本文不复制其内容）

| 本文位置 | 引用的既有文档 | 引用的具体节 | 引用方式 |
|---|---|---|---|
| §3 代码结构与分层 | `services/acc/docs/pojo.md` | §0 位置口径修订、§1 五个对象位、§3 命名规则 R1–R5、§5 契约 ↔ Java 对照表 | 只说明「本服务的对象分层按该文档判定」，不复述对象位与规则条文 |
| §4 领域模型 | `services/acc/docs/design.md` | §2.2 分层与包结构、§3 功能模块设计、§6 关键决策记录 | 只引用决策编号（D-1 / D-2 / S-5~S-7）与结论，不复述设计论证 |
| §5 关键链路 | `services/acc/docs/design.md` | §3.1 实名注册与回传、§3.2 钱包记账、§3.3 收款账户绑定、§3.5 监管对账 | 只写代码当前的实现路径与失败分支，时序细节回指该文档 |
| §12 测试与验收 | `services/acc/docs/test-plan.md` | §1 范围与策略、§2 单元测试、§3 高并发、§4 集成、§5 契约、§6 安全、§7 韧性、§8 数据与 Mock、§9 执行计划 | 只写「覆盖了什么 / 没覆盖什么」的结论，用例清单与数量回指该文档与测试报告 |
| §6 接口契约 | `services/acc/docs/openapi.yaml` | 顶层 `paths` 与 `x-external-interfaces` 附录 | 只列 operation 与交付状态，字段与 schema 回指契约 |
| §7 数据与存储 | `services/acc/docs/er.md` | §2 实体清单、§3 关键设计约定、§5 分库分表方案、§6 数据字典 | 只写表名、分片键、索引要点、事务边界结论，字段明细回指该文档 |
| §1 服务定位与边界 | `services/acc/docs/README.md` | §1 服务概述、§2 背景条件、§3 主要功能、§4 非功能性需求要求、§6 已知限制 | 边界结论以该文档为准，本文只做「负责 / 不负责 / 上下游」的结构化归纳 |
| §10 配置与部署 | `docs/联调口径/env.md` | `E-56` ~ `E-59`、端口表 `8080` 行 | 只列配置键的语义与合法组合，取值回指该登记表 |
| §9 非功能与容量 | `BASELINE.md` | 平台基线与各服务实测汇总 | 只引用「有无实测」与目标口径，不抄数字 |

### 0.4 阅读路径

- **排障**：§11 可观测与运维 → §8 横切机制「会话存储」/「幂等键语义」 → §5 关键链路。
- **接入联调**：§6 接口契约 → §10 配置与部署（启动组合 + 端口/变量出处） → §7 数据与存储（分表与事务边界）。
- **改代码**：§3 代码结构与分层（G-01…G-18 落点） → §4 领域模型（不变量） → §8 横切机制。
- **评审文档**：§0.2 唯一出处表 → 附录 B 自检命令 → §13 技术债与演进。

### 0.5 编号与引用口径

- 本文出现的 `E-` / `P-` / `C-` 编号均来自 `docs/联调口径/`；本文不新增编号来源。
- 本文出现的 `METHOD /服务/路径` 引用均指向 `services/acc/docs/openapi.yaml` 顶层 `paths`；
  服务端间接口（回调、内部接口）不在顶层 `paths` 内，本文只写路径、不写「方法 + 空格 + 路径」连写形式，
  以免被门禁误判为前端契约 operation。
- 本文**不写**契约版本号、operation 总数、测试用例数、字段类型与表结构；规模一律写
  「以 `<文件>` 为准」。

---

## 1. 服务定位与边界

### 1.1 一句话定位

`acc` 是平台的**实名身份底座 + 纯记账簿 + 会话凭据签发方**：它回答「这个人是否可信」
（实名状态）与「这笔钱发生过没有」（只增不改的记账流水），并把「这次请求代表谁」以双 token
的形式交给网关校验。

以上定位的功能口径以 `services/acc/docs/README.md` §1（服务概述）与 §2（背景条件）为准；
本节只把它拆成可被代码验证的「负责 / 不负责」，用于判断一个新需求该不该落在本服务。

### 1.2 本服务负责什么

| # | 职责 | 代码落点 | 对外表现 |
|---|---|---|---|
| 1 | 实名注册与人机验证 | `application/RegisterFlow`、`infrastructure/captcha` | 注册入口下发第三方授权地址；人机验证挑战一次性消费 |
| 2 | 第三方实名回传与状态机推进 | `application/RealnameCallbackFlow`、`domain/service/RealnameStatusMachine` | 回调验签 + 幂等建户；状态只能按显式转移表推进 |
| 3 | 平台账户主数据 | `pojo/entity/AccountEntity`、`repository/AccountMapper` | 六方角色、实名状态、钱包状态、软关闭留痕 |
| 4 | 钱包记账与流水查询 | `application/RecordFlowService`、`application/WalletFlowQueryService` | 只增不改的流水、按月分表查询、哈希链存证 |
| 5 | 收款账户绑定 | `application/BindFlow`、`infrastructure/gateway/PaymentChannelGateway` | 通道户名校验 + 幂等绑定 / 更换 / 解绑 |
| 6 | 会话凭据签发与吊销 | `application/SessionFlow`、`infrastructure/auth/session` | 双 token、单次使用轮换、重用检测整族吊销、登出写网关吊销名单 |
| 7 | 监管对账与资金审计视图 | `application/ReconcileFlow`、`application/FundsAuditService` | 平台流水 vs 通道账单核对；审计视图只读 |
| 8 | 对下游的实名/账户内部读取 | `controller/InternalController` | 内网专用，网关不暴露，不在前端契约台账内 |

### 1.3 本服务明确不负责什么

| 不负责的事 | 归属 | 边界理由 |
|---|---|---|
| 资金划拨、代付、分账、担保交易 | 支付通道 + 结算域（SETTLE） | R-01：ACC 只记账不碰钱，见 §4.4 |
| 二清（二次清算、资金池、代收代付资金归集） | **不做**，任何形态都不进本服务 | 同上；`wallet_flow` 不是资金池，无余额字段 |
| 信用分计算与评级 | CRED | ACC 只提供实名与流水事实，不产出分数 |
| 用工 / 劳务互评 | EMP | README §1 明确 I-02 不在本服务 |
| 商品、订单、履约 | PROD / TRADE / DELIVERY | 与身份、记账无关 |
| 开放平台 OAuth2 IdP | M3 候选，当前不做 | README §2 里程碑边界 |
| 证件 OCR、人脸活体算法 | ASSIST / AICORE 与第三方 | ACC 只消费第三方回传结果，不自建核验体系（R-02） |
| 商品/服务类内容审核 | AICORE | 与账户域无关 |

### 1.4 上下游

| 方向 | 对象 | 交互方式 | 失败时的口径 |
|---|---|---|---|
| 上游 | 网关（唯一鉴权点） | 透传 `X-User-*` 身份头、`X-Request-Id`；读取 `revoked:jti:*` 吊销名单 | 缺身份头 → 401 + 2001（fail-closed） |
| 上游 | 微信 / 支付宝实名回传 | 服务端回调（验签 + 时间戳窗口 + nonce 去重） | 通道不可用 → 暂停流程并明示，不降级（R-02） |
| 上游 | 持牌支付通道 | 绑定户名校验、账单拉取 | 超时 / 失败 → 4002 可重试，不落半成品 |
| 下游 | CRED / EMP / TICKET / TRACE / ASSIST | 内部接口读取实名与账户 | 内网 + 内部 Token；不可用时调用方自行降级，ACC 不感知 |
| 依赖 | MySQL（`acc` schema） | MyBatis + 请求级会话 | 未配置 DB 时进程可启动，触库即明确失败（§7.5） |
| 依赖 | Redis | 会话族 / refresh 映射 / 吊销名单 / 验证码挑战 / 哈希链尾快照 | 未配置 → 进程内兜底（仅单实例语义）；生产必须配且与网关同实例（§7.6） |

### 1.5 里程碑边界

- **M1（当前）**：实名、钱包记账、收款绑定、双 token 会话、监管对账与审计、账号注销。
- **M2（预留，接口已占位）**：I-06 强实名增强（NFC 读证 + 人脸活体），
  `POST /acc/realname/nfc` 当前只做契约与前置校验，返回 `BASE` 不真正增强（§6.3）。
- **不做**：对外 OAuth2 IdP（开放平台为 M3 候选）。

### 1.6 平台红线在本服务的落位索引

| 红线 | 含义 | 本文落点 |
|---|---|---|
| R-01 | 记账与支付分离，不沉淀资金、不做二清 | §4.4（领域约束）、§8.9（横切兜底） |
| R-02 | 实名唯一口径，不降级 | §4.2 状态机（SUSPENDED 分支）、§5.1 失败分支 |
| R-03 | 数据分级授权 | §8.5 加密、指纹与脱敏 |
| R-04 | 流水只增不改 + 时间戳 + 哈希，可出证 | §4.5 不变量、§7.4 库层权限、§5.4 哈希链 |

红线条文的原始出处是 PRD §3.4 与 README §2；本节只做「落在本文哪一章」的索引，
不重新定义红线。

---

## 2. 架构总览

### 2.1 一段话说清形状

`acc` 是一个**无状态 Spring Boot 进程**：请求从网关进入后依次经过两个 Servlet Filter
（order 1 的身份头校验、order 2 的请求级事务边界），进入 `controller` 做参数校验与出口脱敏，
再由 `application` 的 Flow 编排用例；能落库的部分经 `repository` 的 Mapper 走「请求级会话」，
能落 Redis 的部分经 `application/port` 的实现走端口；第三方能力（实名、支付、账单）
全部由 `infrastructure/gateway` 下面的端口适配器隔离，换通道不改领域代码。
进程本身不持有业务状态——会话在 Redis，数据在 MySQL，因此可以水平复制；但**吊销名单必须与网关同实例**，
这是本服务唯一一条「部署拓扑即功能」的约束。

### 2.2 进程内组件图

```text
                       +------------------ 网关（唯一鉴权点，本进程之外） -------------------+
|  验签 JWT / 读 revoked:jti:* / 注入 X-User-* / X-Request-Id          |
+-------------------------------+------------------------------------+
                                | HTTP
+-------------------------------v------------------------------------+
| acc（Spring Boot，无状态，可多实例）                                |
|                                                                    |
|  Filter order 1  TrustedHeaderAuthFilter    身份头 -> AuthContext   |
|  Filter order 2  TransactionBoundaryFilter  请求级事务边界 + 关会话  |
|         |                                                          |
|         v                                                          |
|  controller/      参数校验、越权、MFA、脱敏出口、Envelope           |
|         v                                                          |
|  application/     用例编排 + port/ 端口定义 + support/ 指纹         |
|         v                                                          |
|  domain/          纯对象与规则（状态机 / 分片路由 / 金额 / 脱敏）    |
|         v                                                          |
|  repository/      Mapper + 请求级会话 + 表名守卫                    |
|  infrastructure/  auth.session / captcha / crypto / gateway /       |
|                   redis / tx / web / logging                        |
|  pojo/            bo / dto / entity / vo                            |
|  config/          显式装配（AccConfiguration / AccProperties）      |
+--------+---------------------+----------------------+--------------+
         |                     |                      |
    +----v----+          +-----v-----+         +------v------+
    | MySQL   |          |  Redis    |         | 第三方通道   |
    | acc     |          | 会话/吊销  |         | 实名/支付/账单|
    +---------+          +-----------+         +-------------+
```

> 图只表达依赖方向，不代表部署数量。`config` 是装配包（G-01 允许集合内的第七个顶层目录），
> 不承载业务逻辑；六包骨架（`controller / application / domain / infrastructure / repository / pojo`）
> 的落点与偏差见 §3。

### 2.3 请求处理链（顺序即语义）

| 顺序 | 组件 | 职责 | 失败时的对外表现 |
|---|---|---|---|
| 1 | `TrustedHeaderAuthFilter`（order 1，`/acc/*`） | 受保护路径必须有合法 `X-User-Id`；把四个身份头装进 `AuthContext`；白名单路径直接放行 | 401 + 2001 |
| 2 | `TransactionBoundaryFilter`（order 2，`/acc/*`） | 标记请求级作用域（不预先取连接）；正常返回提交、未捕获异常回滚、错误 Envelope 回滚、`finally` 关闭会话并归还连接 | 由 `GlobalExceptionHandler` 统一成错误信封 |
| 3 | `controller/` | 参数校验（1001/1002/1003）、水平越权（2002）、敏感操作二次鉴权（2003）、出口脱敏、`Envelope` 包装 | 对应业务码 + HTTP 状态 |
| 4 | `application/` + `domain/` | 用例编排与规则判定；领域层不依赖框架 | 抛 `AccBusinessException`（业务码） |
| 5 | `repository/` / `infrastructure/` | 数据访问与外部适配 | 数据源不可用 → `UnsupportedOperationException`；会话存储不可用 → 503 + 5003 |

两个 Filter 都显式声明 `DispatcherType.REQUEST`（不依赖 Spring Boot「是 `OncePerRequestFilter` 就给全部派发类型」
的启发式），因为一次 `FORWARD` / `ERROR` 派发重入会让外层请求的事务被顶替、连接泄漏。

### 2.4 为什么事务边界是「自己写的 Filter」而不是 `@Transactional`

本服务的数据访问不是 Spring 托管的事务模板，而是 MyBatis `SqlSession` + 自建 `RequestSqlSessionHolder`：
Mapper Bean 是**事务感知动态代理**，每次调用转发到「当前请求会话」上的真实 Mapper。
这样做的直接后果是——一个请求内的全部数据访问天然落在同一会话/连接上，跨表写入具备原子性，
而**不触库的请求完全不占用连接**（会话在首次真正访问数据库时才惰性开启）。
`@Transactional` 管不到这条链路，所以边界必须由 Filter 显式承担。

历史教训（不得删除的口径）：早期实现用长驻会话 + `autoCommit=false` + 事务永不提交，真实库下出现
「接口返 200 但数据没落库」「读陈旧」「持锁阻塞外部写入」三类故障；当前实现是那次修复的最终形态。
完整事故记录与回归防线见 README §6「数据层会话语义」与 §12.2。

### 2.5 外部依赖与降级

| 依赖 | 是否可缺省 | 缺省时的行为 | 关联章节 |
|---|---|---|---|
| MySQL | 可（`acc.db-url` 为空） | 进程可启动，任何触库路径明确失败 | §7.5 |
| Redis | 可（`acc.session.store=memory` + 空 host） | 会话落进程内、验证码/链尾落内存；**登出/踢人只在单实例内有效** | §7.6、§8.6 |
| 实名通道 | 否（R-02 不降级） | 暂停注册并明示，不静默降级 | §5.1 |
| 支付通道 | 否（仅绑定链路） | 4002 可重试，不落半成品 | §5.6 |
| 账单源 | 否（仅对账链路） | 对账任务失败可重试，不影响记账主链路 | §5.6 |
| 网关 | 否（身份头来源） | 缺身份头即 401，ACC 不自行解析 JWT | §8.1 |

---

## 3. 代码结构与分层

### 3.1 六包骨架 + 装配包

本服务按 07 号规范的**六包骨架**组织，另加一个 `config` 装配包（G-01 的允许集合共七个顶层目录）。

| 顶层包 | 本服务职责 | 关键子包 | 允许依赖（G 规则） |
|---|---|---|---|
| `controller` | HTTP 入站适配：参数校验、身份上下文、出口脱敏与信封 | `controller/support` | 不得 import `repository` / `infrastructure`（G-04） |
| `application` | 用例编排；端口定义 | `application/port`、`application/support` | 不得 import `controller` / `infrastructure`（G-05） |
| `domain` | 纯领域对象与规则，无框架注解 | `domain/model`、`domain/service`、`domain/support` | 不得 import 外层任何包（G-06） |
| `infrastructure` | 端口适配：会话、验证码、加解密、通道、Redis、事务、Web、日志 | `auth/session`、`captcha`、`crypto`、`gateway`、`logging`、`redis`、`tx`、`web` | 由外层调用，不被内层依赖 |
| `repository` | MyBatis Mapper 与数据访问支撑 | —（无子包） | 接口名以 `Mapper` 结尾（G-07）；返回值不得是 `*View` / `*Body`（G-18） |
| `pojo` | 传输/应用/实体/视图四类对象位 | `bo`、`dto`、`entity`、`vo` | 不得 import 外层包（G-12）；无业务实例方法（G-08） |
| `config` | 显式装配全部 Bean、配置绑定 | —（无子包） | 类必须带 `@Configuration` / `@ConfigurationProperties` / `@Bean`（G-15） |

### 3.2 实际目录（精简到能定位为准）

```text
services/acc/src/main/java/com/msz/acc
├─ AccApplication.java              唯一允许的顶层类文件（G-01）
├─ application/                     *Flow / *Service 用例编排；port/ 端口定义；support/ 指纹
├─ config/                          AccConfiguration（全部 Bean 显式装配）、AccProperties
├─ controller/                      8 个控制器 + GlobalExceptionHandler + SessionCookie；support/ 共用件
├─ domain/model/                    状态与取值域枚举（Role、RealNameStatus、FlowType、Channel …）
├─ domain/service/                  状态机、分片路由、金额、脱敏、绑定生命周期、对账判定
├─ domain/support/                  AccBusinessException
├─ infrastructure/auth/             AuthContext、JwtCodec、OriginValidator、TrustedHeaderAuthFilter、FundsGuard
├─ infrastructure/auth/session/     会话族记录、refresh 映射、两种 SessionStore 实现、轮换/消费结果类型
├─ infrastructure/captcha|crypto|logging/   验证码服务与测试模式守卫；AES-GCM 与指纹；日志掩码
├─ infrastructure/gateway/          通道端口适配（实名 / 支付 / 账单）与 HTTP 客户端
├─ infrastructure/redis/            StringRedisOps 两种实现、链尾存储与验链
├─ infrastructure/tx/               事务感知 Mapper 代理、请求级事务边界 Filter
├─ infrastructure/web/              TraceIds（只读网关透传的 traceId）
├─ pojo/{bo,dto,entity,vo}/         应用结果 / 传输入参 / ORM 行载体 / 对外视图（判定见 pojo.md）
├─ repository/                      6 个 Mapper + DaoSupport、请求级会话持有器、表名守卫、幂等存储
└─ resources/                       application.yml、db/migration/V1~V4
```

### 3.3 G-01…G-18 在本服务的落点

规则语义**只在** 07 号规范 §6 定义，本节只登记「这条规则在本服务落到哪个构件、当前是否通过」。
校验命令：`node scripts/check-java-layering.mjs --service acc`。

| 规则 | 本服务落点 / 现状 |
|---|---|
| G-01 顶层只允许七包 + 主类 | 七个顶层目录齐备；顶层唯一类文件是 `AccApplication.java` |
| G-02 顶层禁 `service`/`mapper`/`handler`/`interceptor` | 无此类目录；MyBatis 拦截器放在 `repository/TableNameGuardInterceptor` |
| G-03 `controller/` 根下须是控制器 | 8 个控制器均带 `@RestController`；`GlobalExceptionHandler` 带 `@RestControllerAdvice`；`SessionCookie` 是 Cookie 构造工具，落在 controller 根属历史结构，已被基线豁免（§3.4） |
| G-04 `controller` 不得依赖 `repository`/`infrastructure` | 当前有 38 处豁免，集中在 `AuthContext` / `TraceIds` / Mapper 直用；属已知偏差（§3.4） |
| G-05 `application` 不得依赖 `controller`/`infrastructure` | 当前有 11 处豁免，集中在 `SessionFlow` 对 `auth.session` 类型的直接使用；属已知偏差（§3.4） |
| G-06 `domain` 不得依赖外层 | 无违规：`domain/` 是纯对象与规则，无框架注解 |
| G-07 `repository` 接口以 `Mapper` 结尾 | 6 个 Mapper 全部符合；支撑类（`DaoSupport` / `JdbcIdempotencyStore` / `RequestSqlSessionHolder` / 拦截器）不参与该判定 |
| G-08 `pojo` 无业务实例方法 | 通过；`entity` 的 getter/setter 按 C-1 例外放行 |
| G-09 `Envelope<T>`/`PageResult<T>` 的 T 以 `View` 结尾 | 7 处豁免（内部页对象 `WalletFlow` / `AuditItem`、登出结果、网关直出的 `Object`），见 §3.4 |
| G-10 `@RequestBody` 参数以 `Body`/`Request` 结尾 | 通过（`*Body` 与 `*Request` 混用，规则本身允许两个后缀） |
| G-11 `pojo/entity` 类名不得以 View/Body/Result/Summary/Outcome/Item 结尾 | 通过（`AccountEntity` 等均不以禁用后缀结尾） |
| G-12 `pojo` 不得依赖外层 | 1 处豁免：`FundsAuditFlowView` 引用 `application.FundsAuditService.AuditItem` |
| G-13 全模块简单类名唯一 | 通过 |
| G-14 `@RestController` 方法返回 `Envelope<*View>`/`PageResult<*View>`/`void` | 2 处豁免：登出返回 `Envelope<LogoutResult>`、导出返回 `ResponseEntity<byte[]>` |
| G-15 `config` 类须带配置注解 | 通过：`AccConfiguration`（`@Configuration`）、`AccProperties`（`@ConfigurationProperties`） |
| G-16 pom 不出现 lombok / mapstruct / swagger-annotations | 通过：三者均未引入（对象分层靠 `record` 与手写访问器） |
| G-17 包名全小写单数 | 通过：`pojo/bo|dto|entity|vo`、`infrastructure/redis` 等均在白名单或非复数 |
| G-18 `repository` 方法不得返回 `*View`/`*Body` | 通过：Mapper 只返回实体与计数 |

### 3.4 分层现状与基线豁免（不得掩盖）

`node scripts/check-java-layering.mjs --service acc` 当前 **exit 0**，但输出同时打印
`violations=0 exempted=60 baselineEntries=23`：即机械判定为「无未豁免违规」，而不是「零违规」。
豁免清单在 `docs/agent-sdlc-standard/layering-baseline.json`，60 条按规则分布为：

| 规则 | 豁免条数 | 典型位置 | 性质 |
|---|---|---|---|
| G-04 | 38 | 控制器直接用 `AuthContext` / `TraceIds` / `AccountMapper`；`controller/support` 用 `FundsGuard` | 结构债：身份上下文与 traceId 是横切数据，当前缺少「controller 可依赖的抽象」 |
| G-05 | 11 | `SessionFlow` 直接引用 `infrastructure/auth/session` 的 `FamilyRecord` / `RotateResult` 等类型 | 结构债：会话端口类型仍定义在基础设施层，未上提到 `application/port` |
| G-09 | 7 | 内部页对象 `WalletFlow`、`AuditItem`；`LogoutResult`；网关过滤器直出的 `Envelope<Object>` | 口径债：内部对象直接出现在 `PageResult` 泛型里 |
| G-12 | 1 | `FundsAuditFlowView` 引用应用层 `AuditItem` | 视图层反向依赖应用层 |
| G-14 | 2 | 登出返回 `LogoutResult`、导出返回 `ResponseEntity<byte[]>` | 导出天然不是 `Envelope` |
| G-03 | 1 | `controller/SessionCookie` 不是控制器 | 位置债 |
| 合计 | 60 | — | 见 §13 债务表 D-07 |

**为什么如实写出来**：`violations=0` 很容易被读成「分层完全合规」。真正的现状是「规则已生效、
历史违规被登记豁免、新增违规会被拦下」。读者评估「改这个包是否安全」时，需要知道
反方向依赖已经存在——照抄现有写法会继续累积豁免，而不是通过校验。缩小豁免清单是 §13 的债务项，
不是本文能顺手完成的事。

### 3.5 对象分层与契约对照

对象「该放在哪个包、叫什么名字」的判定口径**不在本文**：见 `services/acc/docs/pojo.md`
§0（位置口径修订）、§1（五个对象位）、§3（命名规则 R1–R5）、§5（契约 ↔ Java 对照表）。
本节只声明三条与本服务结构相关的事实：

1. 物理位置已按 `pojo/{bo,dto,entity,vo}` 顶层化，`domain/model` 不再承载 ORM 行载体（`pojo.md` §0）。
2. 控制器不再逐字段拼响应，映射集中在 `*View.of(...)` 静态工厂与 `SessionViewAssembler`（`pojo.md` §4）。
3. 契约新增 schema 必须同 PR 更新 `pojo.md` §5，否则 R4 锚点校验与对照表会失真（`pojo.md` §7）。

### 3.6 与 `design.md` §2.2 的差异

`services/acc/docs/design.md` §2.2 画的是设计稿的分层（`controller/captcha`、`controller/realname` 等
按业务分子包，另有 `job/`、`internal/`、`infrastructure/idgen`、`infrastructure/mq`）。
实际落地与之的差异如下，阅读设计稿时需以本节为准：

| 设计稿 | 实际 | 原因 |
|---|---|---|
| `controller/<业务>/` 子包 | 按功能一个控制器类，`support/` 放共用件 | 控制器数量少，再分子包只增加跳转成本 |
| `job/` 定时任务包 | 不存在；对账由接口触发同步执行（`InlineReconcileExecutor`） | M1 未引入调度器；超时重查 JOB 未落地（§13 D-05） |
| `internal/` 包 | `controller/InternalController` | 内部接口也是 HTTP 入站适配，与控制器同层 |
| `infrastructure/idgen` 客户端 | 直接用 `_common` 的 `SnowflakeIdGenerator`，号段源 L3 快速失败 | M1 无号段依赖部署 |
| `infrastructure/mq` | 不存在 | D-2 已拍板：流水写入走域接口调用，MQ 留 M2 |
| `repository/` 用 MyBatis-Plus | 手写 MyBatis Mapper + 自建分表路由与表名守卫 | 未引入 MyBatis-Plus 依赖；分表逻辑在 `domain/service/ShardingRouter` |

---

## 4. 领域模型

> 本章写「概念、状态与不变量」以及它们在代码里的落点；实体字段、列类型、索引定义一律见
> `services/acc/docs/er.md` §6（数据字典）与 §7（表设计说明书），本文不复述。
> 设计论证与决策编号（D-1 / D-2 / S-5~S-7）见 `services/acc/docs/design.md` §3 与 §6。

### 4.1 核心概念

| 概念 | 一句话 | 代码落点 | 是否持久化 |
|---|---|---|---|
| 账户 `Account` | 平台内「一个人」的身份载体，持六方角色、实名状态、钱包状态 | `pojo/entity/AccountEntity`、`domain/model/Role` | MySQL `account` |
| 实名业务单 `RealnameRecord` | 一次实名发起的凭据，承载状态机与回调留痕 | `pojo/entity/RealnameRecord` | MySQL `realname_record` |
| 记账流水 `WalletFlow` | 一笔资金**事实**的记录，不是余额 | `pojo/entity/WalletFlow`、`domain/model/FlowType` | MySQL `wallet_flow_YYYYMM`（按月） |
| 收款绑定 `WalletBinding` | 账户与持牌通道收款账号的绑定关系 | `pojo/entity/WalletBinding` | MySQL `wallet_binding` |
| 对账任务 `ReconcileTask` | 一次「平台流水 vs 通道账单」核对的执行记录 | `pojo/entity/ReconcileTask` | MySQL `reconcile_task` |
| 人机验证挑战 `CaptchaChallenge` | 一次性挑战 + 一次性票据，答案只在服务端 | `infrastructure/captcha/CaptchaService` | Redis `acc:captcha:*`（不入库） |
| 会话族 `SessionFamily` | 一次登录派生出的整族凭据（短 token + 轮换链） | `infrastructure/auth/session/FamilyRecord` | Redis `acc:session:{familyId}` |
| 幂等记录 `IdempotencyRecord` | 资金类 / 绑定类写操作的首次执行结果占位 | `_common` 的 `IdempotencyStore` + `repository/JdbcIdempotencyStore` | MySQL `acc_idempotency_record` |

### 4.2 实名状态机

状态集合与转移由 `domain/service/RealnameStatusMachine` 的**显式转移表**定义，非法转移抛业务异常
（3007 口径）。状态语义：

| 状态 | 含义 | 允许迁移到 |
|---|---|---|
| `UNREALNAMED` | 初始，未发起实名 | `REALNAMING` |
| `REALNAMING` | 已发起第三方回传，等待回调 | `REALNAMED` / `SUSPENDED` |
| `REALNAMED` | 实名完成，可全功能 | 长期有效；I-06 增强只改 `level`，不改状态 |
| `SUSPENDED` | 第三方不可用或校验失败 | 重试路径回到 `REALNAMING` |

与红线的关系：`SUSPENDED` 是 R-02 的落地形态——第三方不可用时流程**暂停并明示**，
不接受「人工证件核验」之类的降级路径。`level`（BASE / ENHANCED）是能力等级，不是状态，
NFC 增强不改基础回传路径。

### 4.3 会话族状态

| 状态 | 含义 | 迁移 |
|---|---|---|
| `ACTIVE` | 族有效，短 token 可绑定、refresh 可轮换 | 轮换后仍 `ACTIVE`；登出或重用检测 → `REVOKED` |
| `REVOKED` | 整族失效，族内全部短 token 进网关吊销名单 | 终态，不可逆（`rotate` / `bindAccessJti` 写入前会判该状态，命中即不写任何键） |

不变量：**吊销不可逆**。这是会话链最容易被并发打破的一条——「读到 ACTIVE 快照」与「写回」之间若发生登出，
朴素实现会把族写回 `ACTIVE` 并续期，等于凭空复活 7 天凭据。实现上用 Lua 脚本把
「判吊销 + CAS 校验 + 写入」放在同一次 `EVAL` 内（§8.4）。

### 4.4 R-01：不沉淀资金 / 不做二清——实现约束

R-01 在本服务不是一句口号，而是六条可被代码与库权限验证的约束：

| # | 约束 | 落点 / 证据 |
|---|---|---|
| 1 | **没有余额字段**：钱包汇总由流水聚合计算，不存在可直接改写的「余额」列 | `application/WalletFlowQueryService#summary` 返回的是聚合结果；`er.md` §3 明确「不设资金余额字段」 |
| 2 | **流水即事实**：`wallet_flow` 只增不改，应用层无 UPDATE/DELETE 方法 | `repository/WalletFlowMapper` 只有 insert 与 select |
| 3 | **库层兜底**：应用账号对月表只授 `SELECT, INSERT`，无 `UPDATE`/`DELETE` | `db/migration/V2__acc_grants.sql`、`V3` 对新月表同口径 |
| 4 | **资金不经本服务**：ACC 不调用任何「转账 / 代付 / 分账」出款接口；支付通道端口只做户名校验与账单拉取 | `application/port/PaymentChannelPort`、`ChannelStatementSource` |
| 5 | **不做二清**：不存在「平台归集资金池 → 再向下游清算」的模型；对账只比对不调账 | `application/ReconcileFlow` 产出 `DONE` / `DIFF` 结论，不改流水、不改余额 |
| 6 | **收款账号归属持牌通道**：绑定只保存通道返回的绑定凭据，ACC 不持有可划款的密钥 | `application/BindFlow` + `infrastructure/gateway/PaymentChannelGateway` |

这条红线的完整横切兜底（权限、审计、存证）见 §8.9；业务口径见 README §2。
**任何「给钱包加余额字段」「在 ACC 内发起出款」的需求都直接违反 R-01，应拒绝而不是排期。**

### 4.5 核心不变量

| 编号 | 不变量 | 违反时的表现 | 守它的代码 |
|---|---|---|---|
| INV-01 | 一个手机号指纹最多对应一个账户 | 重复建户，登录查到两行 | `account.uk_mobile_hash` + `RealnameCallbackFlow` 按指纹复用 |
| INV-02 | 一个 `open_id` 最多对应一条实名业务单 | 重复回调产生第二张单 | `realname_record.uk_open_id` |
| INV-03 | 同一账户 + 同一通道最多一条有效绑定 | 重复绑定产生多行 | `wallet_binding.uk_account_channel` + `BindFlow` 复用原行 |
| INV-04 | 流水哈希链按账户串行、跨月连续 | 验链断开、无法出证 | `RedisHashTailStore` 的 Lua CAS + `_common` 的 `HashChainService` |
| INV-05 | 同账户同通道交易号只记一次账 | 重复入账 | `RecordFlowService` 当月 + 前月查重 |
| INV-06 | 资金类写操作的 `Idempotency-Key` 同键只执行一次 | 重复扣款/重复记账 | `_common` `IdempotencyExecutor` + `acc_idempotency_record.uk(idempotency_key)` |
| INV-07 | 幂等占位与业务写入同生共死 | 失败后同键永久不可重试 | 请求级事务边界（占位随回滚释放） |
| INV-08 | 查询必须携带 `account_id` 下推 | 水平越权读到他人流水 | `ControllerSupport.accountIdOf` + 分片键剪枝 + 2002 |
| INV-09 | 会话族吊销后不可复活 | 已登出的 token 又能用 | `RedisSessionStore` 的 Lua 前置判吊销 + CAS |
| INV-10 | 已注销账户不可登录、不可访问 | 注销形同虚设 | `SessionFlow` 查 `closedAt` + `requireActiveAccount` |

### 4.6 领域服务

| 领域服务 | 判定什么 | 为什么放领域层 |
|---|---|---|
| `RealnameStatusMachine` | 实名状态能否从 A 到 B | 纯规则，无 IO，测试可穷举 |
| `ShardingRouter` | 某时间点 / 区间命中哪些月表 | 分表规则是领域知识（热表 12 个月），不是 DAO 细节 |
| `AmountPolicy` | 金额格式与取值域是否合法 | 记账语义约束，与通道无关 |
| `MaskingPolicy` | 姓名 / 证件号 / 手机号如何脱敏输出 | 数据分级（R-03）的规则本身 |
| `BindingLifecycle` | 绑定状态迁移是否合法 | 绑定是领域概念，不是表字段 |
| `ReconcileDecision` | 对账差额如何判定为 `DONE` / `DIFF` | 判定口径与通道实现无关 |

### 4.7 领域模型与库表的分工

- 本文只回答「概念之间是什么关系、什么必须永远为真」。
- 表、列、索引、枚举取值、字符集与精度见 `er.md` §6 / §7；实体关系图见 `er.md` §1。
- 对象位（哪个类型放 `pojo` 的哪个子包、命名后缀）见 `pojo.md`。
- 三者冲突时的优先级：`openapi.yaml` → `er.md` → PDD → PRD（`design.md` §0 声明的顺序）。

---

## 5. 关键链路

> 本章写**代码当前怎么走**与失败分支；完整时序图、设计论证与备选方案见
> `services/acc/docs/design.md` §3（功能模块设计），本文不复述其时序图。
> 链路只选对本服务判断最关键的六条，覆盖「写身份、写凭据、写账、读账、绑卡、对账」。

### 5.1 注册 → 实名回传 → 建户

1. `POST /acc/register`：校验 `mobile` / `role`；`captchaToken` 可选（传了就必须一次性消费成功）；
   以 HMAC-SHA256 算手机号指纹，先按指纹查已实名账户（命中即复用，不重复建户）。
2. 未命中则写 `realname_record`（`REALNAMING`，`account_id` 为空，同时写入 `mobile_hash`），
   返回 `bizId` + 第三方授权地址 + 当前实名状态。
3. 第三方完成核验后回调 `/acc/realname/callback`：内部 Token 校验 → 必填字段校验 →
   HMAC 验签 → 时间戳窗口（±300s）→ nonce 长度与去重 → **受理即返 200**（不在同步链路里等建户结果）。
4. 处理侧：`bizId` 幂等 → `open_id` 判重（命中返回原账户）→ 按 `mobile_hash` 复用账户并回填
   `account.mobile_hash` → 建户并置 `REALNAMED`、回填 `callback_at`。
5. 前端轮询 `GET /acc/realname/status?bizId=` 拿最终状态（未登录可轮询）。

失败分支：

| 失败点 | 代码 | 结果 | 是否可重试 |
|---|---|---|---|
| 手机号 / 角色缺失或非法 | 1001 / 1003 | 拒绝，不写业务单 | 修正后可重试 |
| 人机验证票据无效或已消费 | 2001 | 拒绝（不暴露票据状态） | 重新取挑战后可重试 |
| 回调时间戳超窗 / nonce 非法 | 1003 | 拒绝，不建户 | 修正时钟 / nonce 后重试 |
| 回调验签失败 | 4001 | 拒绝，不建户 | 校验密钥后重试 |
| 业务单不存在 | 3006 | 拒绝 | 否 |
| 回传信息与实名不符 | 3002 | 业务单留痕，可重试 | 是 |
| 第三方通道不可用 | 4001 口径 | 状态置 `SUSPENDED` 并明示，**不降级**（R-02） | 通道恢复后重试 |
| 重复 `open_id` | — | 幂等返回原账户 | 幂等 |

关键取舍：`register` 入参**不含证件号**（证件号只能由第三方回传），这是 R-02 的输入侧约束；
回调是「受理即返」，因此建户失败不能让第三方感知为超时，失败必须靠重试与状态轮询收敛。

### 5.2 双 token 签发与换发轮换

1. `POST /acc/auth/login`：手机号格式校验 → **先消费人机验证票据**（一次性，无论后续是否成功）→
   按手机号指纹查账户 → 校验未注销、未冻结 → 建会话族 → 签发短 token（`Authorization: Bearer`）
   与长 token（refresh）。
2. Web 端长 token **只**经 `Set-Cookie` 下发（`HttpOnly; Secure; SameSite; Path=/api/v1/acc/auth`），
   响应体只含短 token；小程序端无 Cookie 语义，改用响应体承载（`POST /acc/auth/miniprogram/login`），
   两端的会话族、单次使用、轮换、重用检测完全同源。
3. `POST /acc/auth/refresh`：来源校验（同源默认放行，跨源才查允许列表）→ 消费旧 refresh
   （Lua `EXISTS+DEL` 原子，恰有一个调用拿到 1）→ 校验族状态 → 写新 refresh、删旧、把新短 token 的
   `jti` 绑定进族 → 返回新短 token（Web 端同时刷新 Cookie）。
4. **重用检测**：已轮换的旧 refresh 再次出现，且超出 5s 并发宽限窗口 → 判泄露 →
   族置 `REVOKED` + 族内未过期短 token 逐个进 `revoked:jti:{jti}` + 写审计事件
   `SESSION_REFRESH_REPLAY`。

失败与降级：

| 情形 | 结果 |
|---|---|
| 票据无效 / 账户不存在 / 已注销 / 已冻结 | 统一 401 + 2001（不区分原因，避免枚举） |
| refresh 过期 / 已消费 / 非本族 | 401 + 2001 |
| 旧 refresh 在宽限窗口内重放 | 视为并发重试，放行一次（不吊销） |
| 旧 refresh 在窗口外重放 | 401 + 2001 + **整族吊销** |
| 会话存储不可用 | 503 + 5003，**不签发任何 token**（fail-closed） |
| 跨源且不在允许列表 | 拒绝；给不出请求自身来源时按跨站处置（fail-closed） |

长 token 原文不进日志、Web 端不进响应体；审计日志只记族 ID / 账户 ID / jti / 剩余 TTL。

### 5.3 登出与整族吊销

1. `POST /acc/auth/logout`（幂等）：解析凭据（Bearer 必须是 `typ=access`；无 Bearer 时用 Cookie 里的 refresh）。
2. 按 refresh 映射找到族 → 族置 `REVOKED` → 族内未过期短 token 逐个写 `revoked:jti:{jti}`
   （TTL = 该 token 剩余有效期）→ 清 Cookie（`Max-Age=0`）→ 写审计事件 `SESSION_LOGOUT`。
3. 重复登出、无有效凭据登出：不抛异常、不产生新键，仍以 200 返回幂等结果。

边界：`revoked:jti:*` 是**跨服务契约**（ACC 写、网关读），两侧必须同一 Redis 实例；
写入失败时整个操作失败并返回 503 + 5003，绝不「本地登出成功但网关仍放行」。
网关白名单放行 login / refresh，**不含 logout**——登出必须带有效凭据。

### 5.4 钱包记账写入（R-01 / R-04 主链路）

1. 调用方（M1 为结算域的域接口调用，不经前端）提交记账请求：账户、类型、方向、金额、通道交易号、
   业务类型、资金发生时间。
2. 金额规则校验（`AmountPolicy`）。
3. 幂等查重：以通道交易号为键，扫**当月 + 前月**两张月表；命中即返回原流水（不重复记账）。
4. 哈希链：把行数据拼成稳定串，经 `HashTailStore` 的 Lua CAS 取链尾 → 算新 hash → 原子回写链尾
   （`acc:hash:{accountId}`）。链尾丢失时从最近月表反查最后一条流水重建。
5. 路由到 `wallet_flow_YYYYMM`（按资金发生时间，UTC 月份）并 INSERT；表名经白名单校验
   （`^wallet_flow_\d{6}$`）后插值，防注入。
6. 返回流水（含 hash），调用方失败可带同一交易号重试（幂等）。

失败分支：金额非法 → 1003；重复交易号 → 返回首次结果（幂等，不新增行）；
哈希链 CAS 冲突 → 有界重试，耗尽则 fail-closed（不写半条链）；月表不存在 → 写入失败
（运维补表，见 §7.7）；数据源不可用 → 明确失败，不静默丢弃。

### 5.5 流水查询、汇总与导出

- **分页查询** `GET /acc/wallet/flows`：`account_id` 从身份头取（不接受客户端传），先校验账户可用，
  再按 `from`/`to` 命中 1..N 张月表；无日期默认近 12 个月热表。逐表取数后在内存合并、
  按发生时间倒序、再切页；越权访问他账户 → 2002。
- **汇总** `GET /acc/wallet/summary`：同样遍历热表，按方向与类型累加，返回聚合结果——
  **没有余额字段**，汇总每次由流水算出（R-01 的直接体现）。
- **导出** `GET /acc/wallet/flows/export`：要求 `X-User-Mfa=true`（否则 2003）；按 100 条/页
  拉取，上限 10000 行，用 POI 生成 xlsx 直接回字节流。

已知代价（不是缺陷，是当前实现的事实）：汇总与导出都是「全量取数后内存聚合」，随单账户流水增长
线性变慢；没有应用级缓存，也没有从库路由。实测数字仓库内没有，见 §9.2。

### 5.6 收款绑定与监管对账

**绑定**：实名校验（未实名 3001 / 与实名不符 3002）→ 通道户名校验（失败/超时 4002 可重试）→
同账户同通道已有行则复用并置 `BOUND`（幂等返回原 `bindingId`）→ 资金类幂等键（`Idempotency-Key`）
重复提交返回首次结果（3008）。解绑置 `UNBOUND` **不删行**；更换 = 先校验后替换，沿用同一幂等键。

**对账**：`POST /acc/funds/reconcile` 以 `Idempotency-Key` 幂等触发 → 写 `reconcile_task`（`RUNNING`）→
同步拉通道账单、按日期范围比对平台流水（`InlineReconcileExecutor`）→ 差额为 0 置 `DONE`，
差额非 0 置 `DIFF`。**对账只出结论，不改流水、不改余额**（R-01 第 5 条约束）。
M1 没有调度器与分布式锁，对账由接口同步触发；超时重查 JOB 未落地（§13 D-05）。

---

## 6. 接口契约

### 6.1 口径

- 契约的唯一可手改源是 `services/acc/docs/openapi.yaml`；本文只列 operation 与交付状态，
  字段、schema、示例、错误码定义一律回指该文件。**契约版本与总规模以该文件为准，本文不写。**
- 交付状态只有两种：**已交付** = 契约里有该 operation 且代码里有对应控制器落点；
  **未交付** = 契约里有但代码无落点。仅「契约已交付、能力未完整」的项单独标注（§6.3）。
- 服务端间接口（实名回调、内部读接口）在契约文末的 `x-external-interfaces` 附录里，
  **不计入前端 operation 台账**，见 §6.4。
- 路径一律写网关对外路径（`/api/v1` 前缀由网关改写，`openapi.yaml` 与本表同口径）。

### 6.2 operation 台账（逐条标注交付状态）

| # | operation | 用途 | 交付状态 |
|---|---|---|---|
| 1 | `GET /acc/captcha` | 下发人机验证挑战（默认滑块，可降级图形） | 已交付 |
| 2 | `POST /acc/captcha/verify` | 校验挑战并下发一次性票据 | 已交付 |
| 3 | `POST /acc/register` | 注册（实名入口，触发第三方授权回传） | 已交付 |
| 4 | `GET /acc/realname/status` | 轮询实名状态机结果 | 已交付 |
| 5 | `POST /acc/realname/nfc` | 强实名增强（I-06，M2） | 已交付（能力 M2 占位，§6.3） |
| 6 | `POST /acc/auth/login` | Web 免密登录，签发双 token | 已交付 |
| 7 | `POST /acc/auth/refresh` | Cookie 换发 token 对（单次使用 + 轮换） | 已交付 |
| 8 | `POST /acc/auth/logout` | 吊销当前会话族（幂等） | 已交付 |
| 9 | `POST /acc/auth/miniprogram/login` | 小程序登录，refresh 经响应体下发 | 已交付 |
| 10 | `POST /acc/auth/miniprogram/refresh` | 小程序换发（refresh 经请求体） | 已交付 |
| 11 | `GET /acc/me` | 当前用户 + 角色 + 实名状态（脱敏） | 已交付 |
| 12 | `GET /acc/wallet/flows` | 本人流水分页查询（按月分表路由） | 已交付 |
| 13 | `GET /acc/wallet/summary` | 记账簿汇总（入 / 出 / 分类合计） | 已交付 |
| 14 | `GET /acc/wallet/flows/export` | 导出流水 Excel 账单（需 MFA） | 已交付 |
| 15 | `POST /acc/wallet/bind` | 绑定收款账户（持牌通道，幂等） | 已交付 |
| 16 | `GET /acc/wallet/bindings` | 查询绑定列表 | 已交付 |
| 17 | `PUT /acc/wallet/bindings/{bindingId}` | 更换绑定 | 已交付 |
| 18 | `DELETE /acc/wallet/bindings/{bindingId}` | 解绑（置 `UNBOUND`，不删行） | 已交付 |
| 19 | `GET /acc/funds/audit` | 监管端资金审计视图（全量 + 对账视图） | 已交付 |
| 20 | `POST /acc/funds/reconcile` | 触发资金对账（幂等） | 已交付 |
| 21 | `POST /acc/account/close` | 账号注销（软关闭，二次确认） | 已交付 |

### 6.3 交付差额与「能力占位」的区别

- **未交付 operation：无。** 契约内每条 operation 都有控制器落点，本期差额为 0，
  因此技术债章没有「未交付接口」这一类条目（与 trade / delivery 那种「契约大于实现」的服务不同）。
- **能力占位**：`POST /acc/realname/nfc` 契约已交付、接口可调通，但 M2 能力未实现——
  当前只校验入参、要求账户已基础实名，返回 `realNameLevel=BASE`，**不真正做 NFC 读证与人脸活体**。
  这一类不记为「未交付接口」，而记为能力缺口（§13 D-08），因为契约语义本身（返回增强等级）
  在当前实现下是「如实返回 BASE」而不是「假成功」。
- 交付状态的口径必须能被执行验证：判断某条 operation 是否交付，看 `controller/` 下是否有对应映射，
  而不是看文档或契约里的注释。

### 6.4 服务端间接口（不计入前端台账）

| 接口路径 | 方向 | 鉴权 | 说明 |
|---|---|---|---|
| `/acc/realname/callback` | 第三方 → ACC | 内部 Token + HMAC 验签 + 时间戳窗口 + nonce | 实名回传，受理即返 |
| `/acc/internal/realname/{accountId}` | 下游 → ACC | 内网 + 内部 Token | 读实名状态（脱敏） |
| `/acc/internal/account/{accountId}` | 下游 → ACC | 内网 + 内部 Token | 读账户基础信息 |
| `/acc/internal/wallet/flows` | SETTLE → ACC | 内网 + 内部 Token | 记账写入（M1 域接口调用） |

这些路径不在网关对外暴露，也不在契约顶层 `paths` 内。契约登记范围以 `services/acc/docs/openapi.yaml` 的
`x-external-interfaces.endpoints` 实有内容为准：**仅回调** `/acc/realname/callback` 已登记在该附录；三条
`/acc/internal/*`（`/acc/internal/realname/{accountId}`、`/acc/internal/account/{accountId}`、
`/acc/internal/wallet/flows`）**尚未进契约**，属契约缺口——三条实现均在 `controller/InternalController`，
缺口登记见 §13.1 D-12。内部接口的调用方与用途以 `design.md` §5（内部接口与事件）为准。

### 6.5 错误码口径

| 码 | 含义 | 典型触发 |
|---|---|---|
| 1001 | 必填参数缺失 | 缺 `mobile` / `bizId` / `idCard` |
| 1002 | 参数格式非法 | 非法日期、类型转换失败 |
| 1003 | 取值域非法 | 角色枚举、流水类型、回调时间戳 / nonce |
| 2001 | 认证失败（不区分原因） | 票据无效、账户不存在、token 失效、重用检测 |
| 2002 | 水平/垂直越权 | 访问他人流水、非监管角色读审计 |
| 2003 | 敏感操作未二次鉴权 | 导出账单缺 MFA |
| 3001 / 3002 | 实名未完成 / 实名不匹配 | 绑定、NFC 前置校验 |
| 3006 / 3007 | 业务单不存在 / 非法状态迁移 | 轮询、重复回调 |
| 3008 | 幂等键冲突或首次执行未完成 | 资金类重复提交 |
| 3009 | 对账存在差额 | 对账任务 `DIFF` |
| 4001 / 4002 | 通道调用失败 / 通道户名不一致 | 实名、绑定链路 |
| 5003 | 会话存储不可用 | Redis 故障或拓扑错误（503） |

错误码的完整定义、HTTP 状态映射与跨服务字段口径以 `services/acc/docs/openapi.yaml` 与
`docs/联调口径/contract.md` 为准。

### 6.6 契约维护约定

- `openapi.yaml` 是唯一可手改源；`openapi.apifox.json` 是自动生成产物（禁止手改）。
- 契约变更必须同 PR 更新 `pojo.md` §5 的契约 ↔ Java 对照表，否则对象锚点会失真。
- 本文的 operation 台账在契约增删 operation 时必须同 PR 更新；交付状态变化（例如 NFC 真正落地）
  同样要回到本表把「能力占位」改成「已交付」。

---

## 7. 数据与存储

> 本章只写**介质划分、分片键、索引要点、事务边界、迁移脚本名与用途**。
> 表结构、字段、列类型、字符集、精度、枚举取值见 `services/acc/docs/er.md` §5（分库分表方案）
> 与 §6 / §7（数据字典与表设计说明书），本文不复述。

### 7.1 介质划分

| 介质 | 存什么 | 是否权威数据 | 丢了会怎样 |
|---|---|---|---|
| MySQL `acc` schema | `account`、`realname_record`、`wallet_flow_*`、`wallet_binding`、`reconcile_task`、`acc_idempotency_record` | 是 | 身份与记账事实丢失，不可重建 |
| Redis | 会话族、refresh 映射、吊销名单、验证码挑战与票据、每账户哈希链尾快照 | 否（会话/临时态） | 会话全部失效（需重登）；**吊销名单丢失 = 登出静默失效**；链尾丢失可从最近月表反查重建 |
| 进程内内存 | 未配 Redis 时的会话/验证码/链尾兜底 | 否 | 进程重启即丢；仅单实例语义 |

`wallet_flow` 是唯一的按月分表对象；其余五张表不分片。**本服务不设会话业务表**——
会话族与吊销名单全在 Redis，`er.md` 不新增实体。

### 7.2 分片与索引要点

| 表 | 分片方式 | 分片键 | 索引要点（不列字段类型） |
|---|---|---|---|
| `account` | 不分片 | — | 主键 `account_id`；唯一键 `uk_mobile_hash`（手机号指纹唯一，一户一号） |
| `realname_record` | 不分片 | — | 主键 `biz_id`；唯一键 `uk_open_id`（回传幂等）；`idx_account_id`、`idx_status`、`idx_mobile_hash` |
| `wallet_flow_YYYYMM` | **按月分表**（当前 18 张，202507–202612） | `account_id` + `created_at` | 主键 `flow_id`；唯一键 `uk_channel_order_no`（**仅单表内生效**）；`idx_account_created(account_id, created_at)` 支撑「本人 + 时间范围」下推 |
| `wallet_binding` | 不分片 | — | 主键 `binding_id`；唯一键 `uk_account_channel(account_id, channel)`（一账户一通道一行）；`idx_account_id` |
| `reconcile_task` | 不分片 | — | 主键 `reconcile_id`；`idx_status_created(status, created_at)` 支撑待办扫描 |
| `acc_idempotency_record` | 不分片 | — | 主键 `id`；唯一键 `uk_idempotency_key`（幂等槽位） |

分表规则的三条硬结论：

1. **路由以业务字段为准**：按资金发生时间（UTC 月份）路由，不依赖 ID 内嵌时间戳。
2. **查询必须下推 `account_id`**：既做水平越权校验，也做分片剪枝；跨月逐表分页后内存合并，
   禁止跨分片 JOIN / 聚合 / 事务。
3. **唯一键是「单表唯一」**：`uk_channel_order_no` 只在一张月表内生效，跨月重复由应用层
   「当月 + 前月」查重兜底——这是当前实现的真实边界（§13 D-06）。

### 7.3 事务边界

- **粒度**：请求级。`TransactionBoundaryFilter`（order 2）在进入时只标记作用域，
  首次触库才惰性 `openSession(false)`；正常返回提交、未捕获异常（含受检）回滚、
  `GlobalExceptionHandler` 置位的 rollbackOnly 标记同样回滚、`finally` 关闭会话归还连接。
- **同一请求同一会话**：Mapper Bean 是事务感知代理，每次调用转发到当前请求会话上的真实 Mapper，
  因此跨表写入（例如回调里「更新业务单 + 建户 + 回填指纹」）具备原子性。
- **非 Web 调用**（测试夹具、脚本、将来的定时任务）：退化为「单次自动提交会话 + 调用后关闭」。
- **不跨分片**：不设计跨月表事务；对账与审计的跨月汇总不进 OLTP 主库事务。
- **幂等槽位随事务释放**：动作抛异常时占位随回滚消失，同一幂等键可立即重试（INV-07）。

### 7.4 Flyway 迁移脚本（V1–V4）

| 脚本 | 用途 | 关键点 |
|---|---|---|
| `V1__acc_schema.sql` | 建库 + 建表 + 14 张月表（202507–202608） | 表名用 `er.md` 裸表名；首月建结构、其余以 `CREATE TABLE ... LIKE` 保证同构 |
| `V2__acc_grants.sql` | 建最小权限应用账号 `acc_app` 并授权 | 主数据表 `SELECT/INSERT/UPDATE`；**月表只 `SELECT/INSERT`**——库层落实「只增不改」（R-04） |
| `V3__acc_wallet_flow_months.sql` | 月表窗口前滚 202609–202612（4 张） | 只 `LIKE` 首月表，不改既有表；同文件补 `GRANT`；文内写明「季度人工前滚清单」 |
| `V4__acc_realname_mobile_hash.sql` | `realname_record` 增列 `mobile_hash` + 普通索引 | 与 `account.mobile_hash` 同构；**不建唯一键**（同一手机号可有多条业务单，唯一性只在账户侧） |

三条运维约束：

1. **已执行的迁移不可改**：Flyway 固化了校验和，补表只能新增版本（V3 的注释里明确写了这一点，
   且 V4 已被 D12 占用，下一轮月表前滚用 V5）。
2. **补表必须同批补权限**：只 `CREATE TABLE` 不 `GRANT`，`acc_app` 对新月表无权限，写入直接失败。
3. **迁移失败即启动失败**：真库形态下不做「迁移失败但继续启动」的降级（§7.5）。

### 7.5 「无库可启动」的回退设计

这是本服务最容易被误解的机制，必须分三种状态说清：

| 状态 | 触发条件 | 行为 |
|---|---|---|
| **无库形态** | `acc.db-url` 为空（默认） | 装配 `PlaceholderDataSource`：工厂与 Mapper 创建都不触连，**任何真正的 DB 调用**抛 `UnsupportedOperationException`，错误信息明确写「未配置真实数据源」。进程、Bean、Filter、Redis 兜底全部正常启动 |
| **真库形态** | `acc.db-url` 非空 | 建真实连接池（驱动固定 MariaDB，URL 必须 `jdbc:mariadb://`），并由 `accFlyway` 在启动期执行 `db/migration`；连不上或迁移失败 → **启动失败** |
| **半配置形态** | `acc.db-url` 非空但填了 `jdbc:mysql://` | 找不到 `com.mysql.cj.jdbc.Driver` → 启动失败（属配置错误，不是回退场景） |

为什么必须排除 Flyway 自动配置：占位数据源的 `getConnection()` 必抛，而 Flyway 自动配置
「只要看到 DataSource Bean 就会在启动期迁移」——不排除的话，无库形态连 Spring 上下文都起不来
（曾导致大量 `@SpringBootTest` 全红）。因此 `application.yml` 显式
`spring.autoconfigure.exclude: FlywayAutoConfiguration`，迁移改由带
`@ConditionalOnExpression("'${acc.db-url:}'.length() > 0")` 的 `accFlyway` Bean 承担，
`initMethod = "migrate"` 保住「迁移失败即启动失败」的口径。

这条设计的价值：**开发与单测不需要数据库**，而生产不会因为「迁移失败但进程起来了」留下半张表。
代价：无库形态下任何触库路径都是 500，本地联调必须显式配 `acc.db-url`（真机桩见 §10.5）。

### 7.6 Redis 未配置时的进程内回退

| 关注点 | 未配 Redis（`acc.redis.host` 为空） | 配了 Redis |
|---|---|---|
| 端口实现 | `InMemoryStringRedisOps`（单进程 Map） | `AccLettuceStringRedisOps`（Lettuce，可选 AUTH，有界超时） |
| 会话存储 | 只能 `acc.session.store=memory` → `InMemorySessionStore` | 必须 `acc.session.store=redis` → `RedisSessionStore`（Lua 原子 + fail-closed） |
| 验证码 | 挑战与票据落进程内 Map，一次性语义只在单进程成立 | 落 Redis，`EXISTS+DEL` / `GETDEL` 原子消费 |
| 哈希链尾 | 进程内链尾，重启后从最近月表反查重建 | Redis Lua CAS 回写，天然跨实例 |
| 登出 / 踢人 | **只在当前进程内有效**，多实例部署下失效 | 与网关共享 `revoked:jti:*`，全局生效 |

**双向 fail-fast**（两个方向都拦，避免静默降级）：

| `acc.session.store` | `acc.redis.host` | 结果 |
|---|---|---|
| `redis` | 非空 | 合法（生产） |
| `redis` | 空 | **启动失败**：会话族无法与网关共享，登出/踢人必然失效 |
| `memory` | 空 | 合法（本地 / 单测） |
| `memory`（含默认） | 非空 | **启动失败**：配了 Redis 却仍走内存 = 登出/踢人静默失效（安全洞） |
| 其它取值 | 任意 | **启动失败**：拼错不放行 |

为什么第二个方向也要拦：只有单向校验时，「配了 host 但漏设 `store=redis`」会照常启动并静默走内存，
安全后果与不配 Redis 完全相同，但没有任何日志能发现。两个方向对称后，合法组合只有两个，
配置错误在启动期暴露，而不是在「用户投诉登出没生效」时暴露。

### 7.7 月表窗口的运维约束

- 当前窗口覆盖到 202612（18 张）。**窗口不会自动增长**：到期不补表，写入会落到不存在的月表直接失败。
- 补表流程写在 V3 的注释里：对照首月表确认结构未漂移 → `CREATE TABLE ... LIKE` → 同文件补 `GRANT` →
  同步测试基线的月表清单与迁移版本 → 全绿后上线；责任人是 ACC 域值班开发 + DBA 复核。
- 这是**已知的时间炸弹**（按季度到期），不是「以后再说」的优化项，已登记为 §13 D-04。

---

## 8. 横切机制

> 本章写跨用例的共性机制：鉴权、幂等、事务、会话存储、加密脱敏、限流与缓存、注入防护、红线兜底。
> 事务与 Redis 回退的**配置面**见 §7.3 / §7.6，本章只讲机制语义与边界。

### 8.1 鉴权与身份注入

- **网关是唯一鉴权点**：业务请求进 ACC 时不验签短 token，只信任网关写入的四个身份头：
  `X-User-Id`（账户 ID）、`X-User-Role`（六方角色）、`X-User-Mfa`（敏感操作二次鉴权）、
  `X-User-Jti`（审计用）。网关侧有 `RequestSanitizerFilter` 剥离客户端伪造的 `X-User-*`。
- **fail-closed**：受保护路径缺 `X-User-Id` 直接 401 + 2001，不做「匿名降级」。
- **白名单**按**路径段边界**匹配（`AuthPathMatcher`），`/acc/auth/loginAny` 这类近似路径不得放行；
  白名单包含 captcha、register、实名状态、回调、内部接口、login、refresh、小程序两端点，
  **不含 logout**（登出必须带有效凭据）。
- **敏感操作**：导出账单要求 `X-User-Mfa=true`（否则 2003）；监管审计要求监管角色 + 二次鉴权
  （`FundsGuard`）。
- ACC 保留 `JwtCodec` 与 `AccessTokenIssuer`：前者用于**签发**，也只有**登出**一处会用它验签——
  登出必须拿到短 token 的 `jti` 才能写吊销名单，因此要求 `Authorization: Bearer` 且 `typ=access`；
  非 access（把 refresh 当 Bearer）按「无短 token」处置，回落到 Cookie 兜底路径，避免写 7 天的冗余吊销键。

### 8.2 幂等键语义（三类，语义不同，不可混用）

| 类型 | 键 | 落点 | 重复时的行为 | 失败时的行为 |
|---|---|---|---|---|
| 实名回传幂等 | 第三方 `open_id` | `realname_record.uk_open_id` | 返回原账户，不建第二户 | 业务单留痕，可重试 |
| 绑定幂等 | `account_id + channel` | `wallet_binding.uk_account_channel` | 复用原行并置 `BOUND`，返回原 `bindingId` | 不落半成品 |
| 资金类幂等 | 调用方传入的 `Idempotency-Key` | `acc_idempotency_record.uk_idempotency_key` + `_common` `IdempotencyExecutor` | 返回**首次执行结果** | 占位随事务回滚释放，同键可立即重试 |

资金类幂等的六条硬语义：

1. **键由调用方生成**，服务端不代生成。服务端生成等于「每次请求都是新键」，幂等形同虚设。
2. **同键同场景**：`Idempotency-Key` 的作用域是「场景 + 键」，同一键跨场景复用属调用方错误。
3. **缺键即拒**：资金类写操作缺 `Idempotency-Key` → 1001，不做「无键也放行」的便利分支。
4. **首次结果要能回放**：存的是首次执行的结果快照，不是「已执行」布尔值——调用方重试拿到的是同一结果。
5. **占位与业务写入同生共死**：占位在请求级事务内，业务失败则占位回滚，不会出现「键被占死、
   业务没成功、重试永远 3008」。
6. **并发同键只有一个赢家**：靠唯一索引裁决，输家按「首次未完成」返回 3008 并让调用方稍后重试，
   不允许两个请求同时执行同一笔资金操作。

另一层幂等（交易号级）：`RecordFlowService` 以通道交易号扫「当月 + 前月」查重，
这是**业务幂等**，与上面的「请求幂等」互补——前者防重复入账，后者防重复提交。
两者的边界要说清：交易号级查重没有跨月唯一键兜底（§7.2），资金类链路的正确性最终依赖
「请求幂等键 + 交易号查重」两层同时成立。

### 8.3 事务与连接

见 §7.3（粒度、会话、非 Web 降级、不跨分片）。补充三条纪律：

- 禁止在 `application` 层手写 `commit/rollback`——边界只有 Filter 一处，否则会出现「部分提交」。
- 禁止在 `domain` 层访问数据源（G-06 已机械拦截）。
- 请求级会话**重入即拒绝**：`RequestSqlSessionHolder.beginRequest()` 对重入抛异常，
  防止 `FORWARD` / `ERROR` 派发把外层会话顶掉造成连接泄漏。

### 8.4 会话存储机制（键空间、TTL、原子性）

| 键 | 值 | TTL | 谁读 |
|---|---|---|---|
| `acc:session:{familyId}` | 族记录（扁平 JSON：状态、refresh 到期、族内已绑定短 token 的 jti 列表） | 族剩余有效期（≤ refresh 有效期） | ACC |
| `acc:refresh:{jti}` | `familyId` | 该 refresh 剩余有效期 | ACC |
| `revoked:jti:{jti}` | `1` | 该短 token 剩余有效期 | **网关**、ACC |
| `acc:captcha:{id}` / `acc:captcha:token:{id}` | 挑战 / 票据 | 分钟级（挑战 5 分钟量级） | ACC |
| `acc:hash:{accountId}` | 链尾 hash | 长期（丢失可重建） | ACC |

原子性靠 Lua 脚本，不靠「先读后写」：

| 脚本 | 保证什么 |
|---|---|
| 建族脚本 | 族键与 refresh 映射**同时生效**或同时不生效，不产生孤儿凭据；族键已存在则拒绝覆盖（防止把已吊销族重建为 ACTIVE） |
| 单次使用脚本 | refresh 的「存在即删除」原子完成，并发下恰有一个调用拿到 1 |
| 轮换脚本 | 首行判族是否已 `REVOKED`（终态直接返回），再做 CAS 快照比对，最后写新 refresh + 删旧 |
| 吊销脚本 | 在**一次 EVAL 内**解码族记录、逐条写 `revoked:jti:*`、把族置 `REVOKED` |
| CAS 写脚本 | 族记录的读-改-写不丢并发绑定（冲突重试有上限，耗尽 fail-closed） |

TTL 只由「族到期时刻」决定，**不能被短 token 的到期时刻污染**：早期实现把短 token 到期时刻写进了
族记录的到期字段，导致 7 天的族与轮换标记 15 分钟就消失，重放检测退化成「未知 token」。
当前实现由端口契约（两实现同跑）与真机演练双重守住。

### 8.5 加密、指纹、脱敏与日志

| 机制 | 落点 | 规则 |
|---|---|---|
| 字段加密 | `AesGcmCipher` + `EncryptedStringTypeHandler` | L1 敏感字段（姓名、证件号、收款账号）用 AES-256-GCM 存密文；密钥经 `KeyProvider` 注入（当前为固定测试密钥，生产走 KMS） |
| 等值检索 | `HmacFingerprint` | 手机号用 HMAC-SHA256 指纹列做等值查询，指纹列不出接口 |
| 出口脱敏 | `MaskingPolicy` + 各 `*View` | 姓名、证件号、手机号在控制器出口统一脱敏（如手机号中间四位） |
| 日志脱敏 | `LogMasker` | 日志统一过掩码；token 原文、Cookie 值、身份证号永不进日志 |
| 审计日志 | logger `acc.session.audit` | 只记族 ID / 账户 ID / jti / 剩余 TTL / 事件名 |

密钥现实：`application.yml` **刻意不为三个密钥写 `${}` 占位**——写了会把代码里的可运行缺省值
覆盖成空串，HMAC 验签器会以 `Empty key` 启动失败（实测事故）。生产靠环境变量覆盖，
且**不得带测试值上线**（§10.1）。

### 8.6 会话存储的拓扑约束与失败语义

| 约束 | 原因 | 违反后果 |
|---|---|---|
| 必须单实例或主从，**不能直接上 Cluster** | 整族吊销脚本在 Lua 内部按族记录拼 `revoked:jti:*` 键名，这些键未声明在 `KEYS` 里，Cluster 下跨 slot 失败 | 因 fail-closed 表现为整族吊销 503 + 5003（登出/踢人失效，不会静默放行） |
| `maxmemory-policy` 必须 `noeviction` | 会话键、续期标记、吊销键全带 TTL；`volatile-*` 同样会淘汰它们 | `revoked:jti:*` 被淘汰 = 登出静默失效（fail-open） |
| 必须与网关**同一实例** | 吊销名单是跨服务契约（ACC 写、网关读） | 两侧各读各的，登出/踢人失效 |
| 存储不可用即失败 | 绝不签发无法吊销的 token | 登录/换发/登出 503 + 5003，快速失败 |

生产为 Redis 7；内嵌演练环境为 Redis 5.0，`GETDEL`（6.2 引入）不可用时会静默回落到进程内
内存实现——单进程演练结论仍成立，但**不能证明多实例下的原子性**（§13 D-03）。

### 8.7 限流与缓存现状（缺口，不得虚构）

- **限流**：ACC 进程内**没有**接口级限流器（无令牌桶、无计数器）。防爆破与流量治理由网关的
  限流档位承担；本服务不自称有应用层限流。`design.md` 里提到的「Redis+Lua 令牌桶」是设计目标，
  尚未落地，已登记为 §13 D-02。
- **缓存**：本服务**没有**应用级缓存层（无 Caffeine、无 Redis 结果缓存、无从库路由）。
  汇总与导出每次实时算，代价见 §5.5。`design.md` 的「summary 走从库 + 短 TTL 快照缓存」
  同样只是目标（§13 D-02）。
- 这两条在评审时的正确写法是「缺口 + 当前替代」，不是「已具备」。

### 8.8 表名注入防护

分表把表名塞进了 SQL 插值（`${tableName}`），这是本服务唯一的动态 SQL 面。
防线是 `TableNameGuardInterceptor`：在 `Executor#query` 执行前从参数取 `tableName`，
按 `^wallet_flow_\d{6}$` 校验，非法直接抛异常——**不依赖调用方自己记得校验**。
分表的其他入口（写入、计数、全量扫描）走同一白名单。

### 8.9 R-01 / R-04 的横切兜底

| 层 | 兜底手段 | 能拦住什么 |
|---|---|---|
| 应用层 | `WalletFlowMapper` 只有 insert / select；无更新删除方法 | 手滑写出 UPDATE |
| 库权限 | `acc_app` 对月表只有 `SELECT, INSERT` | 绕过应用层的直接 UPDATE / DELETE |
| 结构 | 无余额字段、无资金池表 | 「加个余额字段顺手改」这类需求无处落 |
| 存证 | 哈希链 + 时间戳 + 通道交易号 | 事后篡改可被验链发现 |
| 对账 | 只出 `DONE` / `DIFF` 结论，不调账 | 「对不上就改流水」的错误修复路径 |

这五层的关系是「越往下越难绕过」，而不是「有一层就够了」。评审 R-01 时看的是五层是否同时成立，
任何一层被拿掉都要在 §13 登记。

---

## 9. 非功能与容量

### 9.1 目标口径（引用，不复述数字）

- 平台通用基线与本服务专项要求见 `services/acc/docs/README.md` §4.1 / §4.2；
  其中本服务的可用性等级为 **L1**（实名属核心链路）。
- 基线数字（构建、测试规模、覆盖率等）见 `BASELINE.md`；本文不搬数字。
- 端口与环境变量的权威取值见 `docs/联调口径/env.md`。

### 9.2 实测结论：待补充

仓库内**没有** `acc` 的压测报告或线上实测记录（吞吐、P95/P99、连接池水位、Redis 命令耗时均无）。
因此本文不给任何性能数字——按 14 号规范 §五 第 6 条，无实测就写「待补充」，不填估计值。

已确认的事实（不是性能数字，是设计事实）：

- 第三方实名通道在回调链路上是异步/受理即返，不计入同步预算；超时由 `HttpChannelClient`
  的连接超时（3s）与请求级超时控制。
- 流水查询与汇总的代价与「命中月表数 × 账户流水条数」线性相关；默认窗口为 12 个月热表。
- 导出上限 10000 行，按 100 条/页拉取后在内存生成 xlsx。

### 9.3 容量结论

| 维度 | 结论 | 依据 |
|---|---|---|
| 水平扩展 | 进程无状态，可多实例；前提是 Redis 与网关同实例（否则吊销失效） | §2.1、§8.6 |
| 分表窗口 | 当前覆盖 18 个月；窗口不自动增长，按季度人工前滚 | §7.7 |
| 单账户流水增长 | 线性影响查询/汇总/导出耗时；无缓存、无归档查询通道 | §5.5、§8.7 |
| 连接占用 | 不触库的请求不占连接；触库请求按请求级会话各占一条 | §7.3 |
| 大字段 | 无大字段、无文件存储；导出在内存生成，受 10000 行上限约束 | §5.5 |

### 9.4 超时、重试与幂等预算

| 环节 | 超时 | 重试策略 |
|---|---|---|
| 实名通道（回调反查 / 授权申请） | 连接 3s + 请求级超时 | 通道不可用 → 暂停并明示（R-02），不自动降级 |
| 支付通道户名校验 | 请求级超时（由调用方传入） | 4002 可重试，不落半成品 |
| 账单拉取（对账） | 请求级超时 | 任务失败可重试（幂等键保护） |
| 会话存储（Redis） | 端口级有界超时（秒级） | **不重试**：失败即 503 + 5003（fail-closed） |
| 哈希链 CAS | — | 有界重试，耗尽 fail-closed |
| 数据库 | 连接池默认 | 不自动重试写操作；由调用方凭幂等键重试 |

原则：**能安全重试的只有带幂等键的写操作**；会话与链尾这类「重试可能造成状态漂移」的路径一律
fail-closed，把决定权交回调用方。

### 9.5 可用性与容灾

- L1 目标与容灾口径（同城双活 + 异地灾备、RPO/RTO）见 README §4；本文不重复。
- 本服务侧的单点风险按影响排序：Redis（会话/吊销全失效）> MySQL（身份与记账不可用）>
  第三方实名通道（注册链路暂停）> 支付通道（仅绑定受影响）。
- 降级策略是「**不降级**」而不是「降级到不安全实现」：会话存储不可用就 503，实名通道不可用就暂停，
  绝不退回进程内兜底去签发无法吊销的 token。

---

## 10. 配置与部署

### 10.1 配置项（键名 + 语义，取值回指唯一出处）

| 配置键 | 环境变量 | 语义 | 缺省语义 |
|---|---|---|---|
| `server.port` | `SERVER_PORT` | 监听端口 | 以 `docs/联调口径/env.md` 端口表为准 |
| `acc.db-url` | `ACC_DB_URL` | 真实数据源；**空 = 占位数据源** | 空（无库可启动） |
| `acc.db-user` / `acc.db-password` | `ACC_DB_USER` / `ACC_DB_PASSWORD` | 数据源账号口令 | 见 `E-57` |
| `acc.redis.host` / `port` / `password` | `ACC_REDIS_HOST` / `ACC_REDIS_PORT` / `ACC_REDIS_PASSWORD` | Redis 连接；**空 host = 进程内兜底** | 见 `E-58` |
| `acc.session.store` | `ACC_SESSION_STORE` | `memory` \| `redis`，显式择实现 | `memory`（仅本地/单测合法） |
| `acc.session.access-token-ttl-seconds` | — | 短 token 有效期，夹紧到 `[60, 900]` | 配置越界即 WARN 并按边界签发 |
| `acc.session.refresh-token-ttl-seconds` | — | refresh 有效期 | 见 `AccProperties` |
| `acc.session.rotation-grace-seconds` | — | 轮换并发宽限窗口 | 见 `AccProperties` |
| `acc.session.cookie-secure` / `cookie-name` / `cookie-same-site` / `allowed-origins` | — | Cookie 属性与跨源允许列表 | `cookie-secure=false` 启动 WARN；同源默认放行 |
| `acc.internal-token` | `ACC_INTERNAL_TOKEN` | 内部接口 `X-Internal-Token` | 代码内有**测试缺省值**，生产必须覆盖 |
| `acc.callback-secret` | `ACC_CALLBACK_SECRET` | 回调 HMAC 验签密钥 | 同上 |
| `acc.jwt-secret` | `ACC_JWT_SECRET` | JWT HS256 签发密钥（短 token 与 refresh 共用） | 同上；**必须与网关验签密钥同值** |
| `acc.captcha.test-mode` | `ACC_CAPTCHA_TEST_MODE` | 人机验证测试模式 | `false`；生产 profile 下开启即启动失败 |
| `acc.channel.*-base-url` | — | 实名 / 支付 / 账单通道基址 | M1 为本地占位，测试经 WireMock 注入 |

环境变量的完整语义、取值示例与校验命令见 `docs/联调口径/env.md` 的 `E-56` ~ `E-59`；
本文只维护「键 → 作用 → 缺省语义」，不复制取值。

### 10.2 启动组合矩阵（合法组合只有两个）

| `acc.db-url` | `acc.session.store` | `acc.redis.host` | 启动结果 | 适用 |
|---|---|---|---|---|
| 空 | `memory` | 空 | 启动，无库 + 进程内会话 | 本地开发、单测 |
| 非空 | `memory` | 空 | 启动，真库 + 进程内会话 | 本地真库联调（**仅单实例**） |
| 非空 | `redis` | 非空 | 启动，真库 + 共享会话 | 生产、压测 |
| 空 | `redis` | 非空 | 启动，无库 + 共享会话 | 不推荐（会话可用但业务不可用） |
| 任意 | `memory` | 非空 | **启动失败**（C1 反向校验） | — |
| 任意 | `redis` | 空 | **启动失败**（缺 host） | — |
| 任意 | 其它值 | 任意 | **启动失败**（非法取值） | — |

### 10.3 启动依赖与顺序

1. 配置绑定（`AccProperties`）→ 可能在任何 Bean 之前失败（非法 `store`、非法组合）。
2. 密钥装配：三个密钥必须有值，否则 HMAC 验签器以 `Empty key` 失败。
3. 数据源：空 → 占位；非空 → 连接池 + Flyway（迁移失败即失败）。
4. Redis 端口与会话存储：按 §10.2 组合择实现。
5. 人机验证测试模式守卫：生产 profile 下开启即失败；非生产开启打一条 WARN。
6. `cookie-secure=false` 打一条 WARN（不 fail-fast，避免打断本地 HTTP 演练）。
7. Web 容器起监听 → 健康检查可访问。

### 10.4 部署形态

- **镜像**：多阶段构建（Maven 构建 → JRE 运行），产物是「`classes` + 运行期依赖目录」，
  以 `java -cp` 启动（`pom` 未接 `spring-boot-maven-plugin`，**不是可执行 fat jar**）。
- **健康检查**：`HEALTHCHECK` 请求人机验证挑战端点（白名单、不触库），能反映进程存活。
- **配置注入**：会话与密钥全部走环境变量（生产经 KMS / 部署方注入），不 baked 进镜像。
- **部署红线**：Redis 单实例/主从 + `noeviction` + 与网关同实例；`ACC_SESSION_STORE=redis`；
  `ACC_JWT_SECRET` 与网关同值。违反任一条的后果见 §8.6。
- **真机桩**：`services/acc/deploy/drill/`（嵌入式 MariaDB + 内嵌真实 Redis + 真实 ACC 进程 +
  会话断言脚本），仅用于演练，**不参与构建**。

### 10.5 本地运行

1. 不配任何变量：进程可启动（无库 + 内存会话），可跑通人机验证与会话链路。
2. 要联调业务：配 `ACC_DB_URL`（必须 `jdbc:mariadb://` 前缀），启动时自动迁移。
3. 要联调双 token 的跨进程语义：`ACC_SESSION_STORE=redis` + `ACC_REDIS_HOST`，且 Redis 与网关同一实例。
4. 命令与环境细节见 `docs/standards/06-环境搭建与本地运行.md` 与 `deploy/drill/README.md`。

---

## 11. 可观测与运维

### 11.1 指标：缺失（如实登记）

`acc` **未引入** actuator、micrometer 或任何指标注册表（`pom.xml` 无相关依赖）。因此：

- **没有** `/actuator/*` 端点，没有 Prometheus 指标，没有 Grafana 面板，没有告警规则。
- 本文**不描述**任何面板名、指标名、告警阈值或截图——它们不存在。
- 网关是唯一引入 actuator 与 micrometer 的服务；ACC 的可观测性目前全部落在日志与 traceId 上。

这条是能力缺口，已登记为 §13 D-01，不是「以后补个面板」的装饰项：没有指标意味着
「会话存储失败率」「幂等冲突率」「哈希链验链失败数」这些本该告警的信号，现在只能靠事后翻日志。

### 11.2 日志：当前唯一的一等公民

| 维度 | 现状 |
|---|---|
| 框架 | SLF4J（`slf4j-api`），Spring Boot 默认 Logback 配置 |
| 脱敏 | `LogMasker` 统一掩码；token 原文、Cookie 值、证件号不落日志 |
| 审计事件 | 独立 logger `acc.session.audit`，事件名 `SESSION_REFRESH_REPLAY`（重用检测触发的整族吊销）与 `SESSION_LOGOUT`（登出吊销） |
| 关键字段 | 会话族 ID、账户 ID、jti、剩余 TTL、通道错误原因、业务码 |
| 启动告警 | 未配 Redis 一条 WARN；`cookie-secure=false` 一条 WARN；短 token TTL 越界一条 WARN；测试模式开启一条 WARN |

### 11.3 traceId 透传

- **生成职责唯一归网关**；ACC 只读取请求头 `X-Request-Id`，缺失或非法时返回空串，**不自行生成**
  （两个生成点会产生「谁先生效」的歧义，破坏全链路串链）。
- 每个响应的 `Envelope` 都回填该 traceId，前端报障时可直接拿它串日志。
- ACC 内部不新建 traceId，也不改写它。

### 11.4 人工排障路径（当前唯一可行的路径）

1. **看响应信封**：业务码 + traceId。2001 看凭据链，2002 看越权，2003 看 MFA，3008 看幂等键，
   5003 看会话存储。
2. **拿 traceId 去网关 access log**：确认请求是否到达 ACC、是否被网关拦下（鉴权/限流/路由）。
3. **在 ACC 日志里按 traceId 或账户 ID / 族 ID 检索**：确认走到了哪一步、抛了什么。
4. **Redis 键核对**（会话类问题）：`acc:session:*` / `acc:refresh:*` / `revoked:jti:*` 是否存在、
   TTL 是否合理；`revoked:jti:*` 缺失 = 网关仍会放行。
5. **库侧核对**（记账类问题）：确认月表存在、`acc_app` 有权限、流水的 hash 与上一条能串上。

### 11.5 告警与仪表盘：无

没有告警通道、没有仪表盘、没有 SLO 看板。当前的替代是「人盯日志 + 真机演练脚本」
（`session-drill.ps1` 的断言输出可作为会话链路的健康快照）。这条与 §11.1 同源，不重复登记债务。

### 11.6 运维动作清单

| 场景 | 动作 | 风险提示 |
|---|---|---|
| 每季度末 | 补 `wallet_flow` 月表 + 补 `GRANT`（新增 Flyway 版本） | 漏补 → 写入落到不存在的表直接失败 |
| Redis 故障 | 恢复实例；确认 `revoked:jti:*` 与网关同源 | 故障期间登录/换发/登出快速失败，用户需重试 |
| 升级 Redis | 保持 ≥ 6.2（`GETDEL`）；保持 `noeviction`；不要上 Cluster | 上 Cluster 前必须先改整族吊销脚本设计 |
| 密钥轮换 | 同批更新 ACC 与网关的 JWT 密钥 | 不同值 → 网关验签全失败（全站 401） |
| 迁移失败 | 修复 DDL 或连接后重启；**不要跳过迁移** | 跳过迁移会留下半张表 |
| 会话演练 | 跑 `deploy/drill/session-drill.ps1` | 需要真实 Redis + 真实库 |

---

## 12. 测试与验收

> 测试分层、用例矩阵、数据准备与 Mock 规范见 `services/acc/docs/test-plan.md` §2–§8；
> 执行计划与门禁见 §9。本章只写「覆盖了什么 / 没覆盖什么」的结论，**不写用例数**，
> 规模以 `BASELINE.md` 与测试报告为准。

### 12.1 覆盖范围结论

| 层 | 覆盖 | 缺口 |
|---|---|---|
| 单元测试 | 实名状态机、幂等规则、金额/脱敏、分表路由、会话轮换与重用、对账判定 | 无 |
| 契约测试 | 12 章口径的字段/枚举与 `openapi.yaml` 对照 | 回调与内部接口不在契约顶层，靠装配测试覆盖 |
| 装配测试 | 真实 Spring 上下文 + 真实 Tomcat + 真实 HTTP；会话存储 2×2 组合 + 非法取值 | 无 |
| 真实库测试 | 跨表回滚、并发隔离、提交可见性、幂等槽位释放、连接释放、写后读 | 依赖本机 MariaDB（mariaDB4j） |
| 真实 Redis 测试 | Lua 脚本语义（建族/单次使用/轮换标记/吊销 TTL）、CAS 冲突重试 | 内嵌 Redis 为 5.0，`GETDEL` 不可用 |
| 真机演练 | 双 token 全链路断言、TLS 入口同源换发、库侧写后读 | 需要 Redis + 库，非 CI 默认路径 |

### 12.2 真实依赖防线（拦什么）

| 防线 | 拦住的问题 |
|---|---|
| `RealDbAssemblyTest` | 「写不落库」「读陈旧」两类真实库装配缺陷（历史上真实发生过） |
| `SessionStoreAssemblyTest` | 会话存储组合错误：缺 host、配了 host 却走 memory、非法取值 |
| 端口契约测试（两实现同跑） | `InMemorySessionStore` 与 `RedisSessionStore` 语义漂移；族键寿命被短 token 污染 |
| `RedisSessionStoreRealRedisTest` | 真实 Lua 行为（假客户端回放期望语义，挡不住真实脚本错误） |
| `session-drill.ps1` | 跨进程：登录/换发/重放/登出/REDIS 键 TTL 的端到端断言 |
| `tls-entry-drill.ps1` | HTTPS 入口下同源判定与 `X-Forwarded-*` 生效 |

设计原则：**能挡真实缺陷的是真实依赖测试**。会话存储的单测用「回放期望语义」的假客户端，
真实 Lua 必须由真实 Redis 用例或真机演练覆盖——这条教训来自一次真实故障（脚本返回值类型错误，
单测全绿、真机登录 503）。

### 12.3 验收命令

```powershell
mvn -f services/acc/pom.xml verify -nsu
node scripts/check-java-layering.mjs --service acc
powershell -File services/acc/deploy/drill/session-drill.ps1
```

预期：`mvn verify` 全绿（用例规模见 `BASELINE.md`）；分层校验 exit 0；
演练脚本断言全绿（需要 Redis 与真实库，缺依赖时会跳过或失败，按脚本自身输出判读）。

### 12.4 未覆盖项（登记，不当作已覆盖）

- **多实例 + 真实 Redis 的并发吊销**：只有单进程演练；Cluster 语义未演练（也不支持）。
- **内嵌 Redis 5.0 下的验证码一次性消费**：`GETDEL` 缺失时静默回落内存，Redis 侧原子性未被真正演练。
- **性能**：无压测（§9.2）。
- **限流**：ACC 内无限流器，因此没有对应测试。
- **NFC 真能力**：M2 未实现，只有占位分支的测试。

---

## 13. 技术债与演进

### 13.1 债务表

| # | 缺口 | 影响 | 去向 |
|---|---|---|---|
| D-01 | 无指标 / 无告警（无 actuator、micrometer） | 会话存储失败率、幂等冲突率、验链失败数无法观测，只能事后翻日志 | 待排期：引入 actuator + micrometer 或统一由网关采集 |
| D-02 | 无限流器、无应用级缓存、无从库路由 | 防爆破与热点聚合全靠网关与数据库硬扛；汇总/导出随流水增长线性变慢 | 与网关限流档位对齐后评估；缓存方案见 `design.md` S-7 |
| D-03 | 内嵌 Redis 5.0（缺 `GETDEL`） | 验证码一次性消费在演练环境静默回落内存，多实例原子性未被证明 | 升 `embedded-redis` 至内含 ≥6.2 的版本 |
| D-04 | 月表窗口 202612 到期，需人工前滚 | 漏补 → 写入直接失败（时间炸弹） | 按季度补 Flyway 版本 + `GRANT`（§7.7 清单） |
| D-05 | 无调度器：对账同步执行，超时重查 JOB 未落地 | 对账耗时进入请求链路；实名卡在 `REALNAMING` 时缺少自动收敛 | M2 引入调度与分布式锁（`design.md` §2.3 的 JOB 设计） |
| D-06 | 交易号唯一键只在单表内生效 | 跨月重复投递同一交易号（且发生时间跨月）可能重复记账 | 应用层已做「当月 + 前月」查重；彻底修复需全局幂等键或独立索引表 |
| D-07 | 分层基线豁免 60 条（G-04 38 / G-05 11 / G-09 7 / G-12 1 / G-14 2 / G-03 1） | 反向依赖已存在，照抄现有写法会继续累积豁免 | 逐项收敛：身份上下文抽象、会话端口类型上提、内部页对象改 View |
| D-08 | I-06 强实名未实现（NFC 占位返回 BASE） | 契约已交付但能力未达 M2 语义 | M2 落地 NFC 读证 + 人脸活体，人脸模板不出域 |
| D-09 | Redis Cluster 不支持 | 整族吊销脚本在 Cluster 下跨 slot 失败 | 上 Cluster 前先改脚本设计（键声明进 `KEYS` 或改哈希标签） |
| D-10 | 镜像未注入 `ACC_DB_URL`，注释仍写「未接真实数据库」 | 镜像只用于拓扑验证，不能直接跑业务 | 部署件补 `ACC_DB_URL` 注入并同步注释 |
| D-11 | 汇总/导出全量内存聚合，导出上限 10000 行 | 大账户体验与内存占用劣化 | 归档查询通道 + 流式导出（M2 归档落地后评估） |
| D-12 | 三条服务端间接口未进契约：`/acc/internal/realname/{accountId}`、`/acc/internal/account/{accountId}`、`/acc/internal/wallet/flows`（实现见 `controller/InternalController`），`x-external-interfaces.endpoints` 只登记了 `/acc/realname/callback` | 下游联调无契约可依，只能读实现；契约与实现之间存在事实差额，且无门禁可查 | 另立变更，在 `services/acc/docs/openapi.yaml` 的 `x-external-interfaces` 补登记这三条（本文只登记缺口，不改契约） |

### 13.2 演进方向（引用 `design.md` §8）

- **M2 拆分**：结算域独立部署后，流水写入从域接口调用切为 MQ 事件（D-2 已预留契约不变）。
- **I-06 强实名**：NFC + 人脸活体，只改 `level`，基础回传路径不变。
- **分库**：交易/结算独立库后，ACC 仍留共享主库，不迁移。
- **归档**：`wallet_flow` 超过 12 个月热转冷 OSS，哈希链跨归档连续；归档落地后 D-11 才有解。
- **表结构演进**：一律走 expand-migrate-contract，禁止破坏性 DDL 直上生产。

### 13.3 不建议做的事

| 想法 | 为什么不做 |
|---|---|
| 给钱包加余额字段 | 直接违反 R-01；余额应由流水聚合或由结算域持有 |
| 在 ACC 内发起代付/分账 | 同上，资金动作属通道与结算域 |
| 用进程内会话兜底「先上线再说」 | 登出/踢人静默失效，安全洞（§7.6 已用启动失败拦住） |
| 为了消除豁免而放宽 G 规则 | 规则唯一来源是 07 号规范；正确做法是改代码或走基线评审 |
| 在本文写性能数字「让文档好看」 | 无实测即估计值，评审必返工（14 号规范 §五 第 6 条） |

---

## 附录

### 附录 A 术语

| 术语 | 含义 |
|---|---|
| 双 token | 短 token（access，走 `Authorization: Bearer`）+ 长 token（refresh，仅用于换发） |
| 会话族（family） | 一次登录派生出的整族凭据；轮换只延长族，重用检测整族吊销 |
| jti | token 的唯一标识；吊销名单以 `revoked:jti:{jti}` 为键 |
| 轮换（rotate） | 换发时消费旧 refresh、签发新 refresh，并把新短 token 的 jti 绑定进族 |
| 宽限窗口 | 允许旧 refresh 在极短时间内被并发重试而不判泄露的秒级窗口 |
| 整族吊销 | 族置 `REVOKED` + 族内未过期短 token 全部进网关吊销名单，不可逆 |
| 幂等键 | 调用方生成、服务端去重的请求标识；资金类写操作必填 |
| 幂等占位 | 首次执行的记录；随请求级事务提交或回滚，失败不留死键 |
| 链尾快照 | Redis 中每账户最后一条流水的 hash，用于串行化哈希链 |
| 占位数据源 | `acc.db-url` 为空时的 DataSource：可装配、任何真连接即失败 |
| 进程内兜底 | 未配 Redis 时的单进程实现，只保证单实例语义 |
| 软关闭 | 账号注销只写关闭时间与原因，不做物理删除 |
| 分片键 | `wallet_flow` 的 `account_id + created_at`，决定路由与查询下推 |
| 裁剪说明 | 被裁剪章节的显式声明标记（本章无裁剪项） |

### 附录 B 自检命令

| 校验目的 | 命令 | 预期结果 |
|---|---|---|
| 章节完整性 + 裁剪标记 + 路径可解析 | `node scripts/check-service-tech-docs.mjs` | exit 0；输出含 `acc` 的通过信息（登记表置「已交付」后生效） |
| 同上，机器可读 | `node scripts/check-service-tech-docs.mjs --json` | exit 0；JSON 内 `problems` 为空即通过 |
| `E-`/`P-`/`C-` 编号有效性（全仓 `.md` 扫描） | `node scripts/check-doc-consistency.mjs` | exit 0；PASS 计数含本文件 |
| 契约与文档状态一致性 | `node scripts/check-doc-contract-status.mjs` | exit 0 |
| 契约 ↔ 产物漂移（只报告） | `node scripts/check-contract-drift.mjs --report` | exit 0；已知落后项逐条打印 |
| Java 分层（G-01…G-18） | `node scripts/check-java-layering.mjs --service acc` | exit 0；`violations=0`（`exempted` 为已登记基线豁免） |
| 服务构建与测试 | `mvn -f services/acc/pom.xml verify -nsu` | BUILD SUCCESS |
| 会话链路真机演练 | `powershell -File services/acc/deploy/drill/session-drill.ps1` | 断言全绿（需真实 Redis + 库） |

抽查本文是否违反禁止事项（三条都应为 0 命中）。第一条判的是「不得出现版本号字面量」，因此用通用版本号
正则而不是某个具体版本号——写死具体版本号既把版本搬进了文档，也会在契约升版后退化成恒真断言：

```powershell
(Select-String -Path 'services/acc/docs/tech.md' -Pattern 'v?\d+\.\d+\.\d+' -Encoding utf8).Count
(Select-String -Path 'services/acc/docs/tech.md' -Pattern '共\s*\d+\s*个\s*operation').Count
(Select-String -Path 'services/acc/docs/tech.md' -Pattern '^\|\s*字段名\s*\|').Count
```

#### 人工核对（契约与库表一致性）

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 表数量与表名 | `services/acc/docs/er.md` 实体清单 | 逐表一一对应，无增无减 |
| 分片键与分表策略 | `services/acc/docs/er.md` 的分库分表方案节 | 分片键与「哪些表按月」结论一致 |
| 事务边界与幂等键 | `services/acc/docs/er.md` 的关键设计约定节 + 本文件对应章 | 表述互相引用且无矛盾 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### 附录 C 文档维护约定

1. 本文与唯一出处表是单向依赖：正文只引用，不定义事实。
2. 契约增删 operation → 同 PR 更新 §6.2 台账；能力从占位转真实 → 同 PR 改「交付状态」与 §13 债务表。
3. Flyway 新增迁移 → 同 PR 更新 §7.4 表；月表窗口变化 → 同 PR 更新 §7.7 与 D-04。
4. 分层豁免数量变化 → 同 PR 更新 §3.4（数字必须与 `check-java-layering.mjs` 输出一致）。
5. 新增指标或告警 → 同 PR 删除 §11.1 的「缺失」结论并补实际能力，不得提前写「已具备」。
6. 章名如需变更：按 14 号规范 §九，同批改规范、门禁常量与本文 H2，缺一处即假绿。

### 附录 D 本文与规范条款的对应

| 14 号规范条款 | 本文落点 |
|---|---|
| §二 14 章 + 附录 | 全文（`## 0` ~ `## 13` + `## 附录`） |
| §三 有库 Java 全章 | 无裁剪章节；§3 写六包落点，§4/§7 写领域与存储结论 |
| §四 裁剪说明格式 | 不适用（无裁剪），元信息章 §0.1 已声明「无裁剪」 |
| §五 禁止事项 | 全文不写版本号 / operation 总数 / 用例数 / 字段类型；§9.2 无实测写「待补充」 |
| §六 唯一出处表 | §0.2（六行逐字） |
| §七 自检口径 | 附录 B |
| §八 门禁判红口径 | 附录 B 第一行命令 + §0.1 服务码一致性 |