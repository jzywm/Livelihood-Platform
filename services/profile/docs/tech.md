# 画像服务（PROFILE · profile）技术文档

> 本文是 `services/profile` 的技术文档，服务码 `profile`。章节骨架、裁剪规则与写作口径以
> `docs/standards/14-服务技术文档规范.md` 为唯一来源；本文只承载「结构 / 链路 / 机制 / 非功能 / 运维 / 债」
> 这一层判断，契约、库表、端口、基线数字一律引用唯一出处，不在正文复述。

## 0. 文档元信息

### 0.1 基本信息

| 项 | 内容 |
|---|---|
| 服务码 | `profile`（与服务目录 `services/profile` 同名，门禁交叉校验此一致） |
| 服务名 | 画像服务（Profile） |
| 类型 | `svc` —— 有库 Java 进程（Java 17 + Spring Boot 3 + MyBatis + MySQL 8，端口 8088） |
| 文档状态 | 已交付（首次成稿 2026-12-07），对应 `docs/技术文档索引.md` 的 `profile` 行；登记表置「已交付」后必须 PASS（见附录 B） |
| 写作依据 | 14 号规范 §二（章节清单）/ §三（有库 Java 全章）/ §四（裁剪格式）/ §五（禁止事项）/ §六（唯一出处表）/ §七（自检口径） |
| 骨架裁剪 | **无裁剪**：`profile` 属「有库 Java」，14 章 + 附录全章适用，无被裁剪章节 |
| 维护触发 | 包结构、表清单与分片口径、Flyway 迁移、operation 交付状态、幂等语义、习惯重算调度、内部/出向接口任一项变化时必须同 PR 更新本文对应章 |

### 0.2 唯一出处表（六行，固定）

| 事实类别 | 唯一出处 |
|---|---|
| 契约 | `services/profile/docs/openapi.yaml` |
| 库表 | `services/profile/docs/er.md` |
| 服务定位与边界 | `services/profile/docs/README.md` |
| 端口与环境变量 | `docs/联调口径/env.md` |
| 基线数字 | `BASELINE.md` |
| 跨服务字段口径 | `docs/联调口径/contract.md` |

这张表是「本文所有事实从哪来」的溯源入口。本文与该表是**单向依赖**：正文引用表内出处，
不反向定义事实；发现不一致时改本文，不改契约或库表去迁就文档。

### 0.3 与既有文档的引用关系（本文不复制其内容）

`services/profile/docs/` 当前只有 `README.md`、`er.md`、`openapi.yaml` 与自动生成的
`openapi.apifox.json`；**没有** `design.md` / `test-plan.md` / `deployment.md` / `pojo.md`。
因此本文的引用面比同类服务窄，内容缺口在 §13 如实登记，不用推测补齐。

| 本文位置 | 引用的既有文档 | 引用的具体节 | 引用方式 |
|---|---|---|---|
| §1 服务定位与边界 | `services/profile/docs/README.md` | §1 服务概述、§2 背景条件、§3 主要功能、§4 非功能性需求要求 | 只做「负责 / 不负责 / 上下游 / 里程碑」的结构化归纳，边界结论以该文档为准 |
| §4 领域模型 / §7 数据与存储 | `services/profile/docs/er.md` | §2 实体清单、§3 关键设计约定、§4 关系说明、§5 分库分表方案、§6 数据字典、§7 表设计说明书 | 只写概念、状态、不变量与存储结论，字段与关系细节回指该文档 |
| §6 接口契约 | `services/profile/docs/openapi.yaml` | 顶层 `paths` 与文末 `x-external-interfaces` 附录 | 只列 operation 与交付状态，字段、schema、示例回指契约 |
| §8 横切机制 | `docs/联调口径/contract.md` | `C-14`（ASSIST → PROFILE 内部读）、`C-15`（PROFILE → CRED）、`C-17`（PROFILE → AICORE） | 只写方向、鉴权与失败语义结论，字段名与取值回指该登记表 |
| §8 / §9 | `docs/design/13-Agent推荐设计.md` | §1 用户画像（宿主、表示、采集与衰减）、§C4 | 只引用画像在推荐链路中的角色与边界，不复述排序算法 |
| §10 配置与部署 | `docs/联调口径/env.md` | `E-32`~`E-42`、端口表 8088 行 | 只列配置键的语义与缺省，取值回指该登记表 |
| §9 非功能与容量 | `BASELINE.md` | 「profile 模块真实库执行记录」与变更基线 | 只引用「有无实测」与执行条件，不搬数字 |
| §12 测试与验收 | `services/profile/src/test/` | 目录与用例类名 | 只写覆盖范围结论，不写用例数 |

### 0.4 阅读路径

阅读路径：排障走 §11 → §8 → §5；接入联调走 §6 → §10 → §7；改代码走 §3 → §4 → §8；
合规评审走 §8.6 → §8.8 → §13 债务表。

### 0.5 编号与引用口径

- 本文出现的 `E-` / `P-` / `C-` 编号均来自 `docs/联调口径/`；本文不新增编号来源。
- 本文出现的 `METHOD /服务/路径` 连写形式一律指向该服务契约**顶层 `paths`**。服务端间接口
  （`/profile/internal/**`）不在顶层 `paths` 内，本文只在表格里**分列**写方法与路径，不写成连写形式，
  以免被门禁误判为前端契约 operation。
- 本文**不写**契约版本号、operation 总数、测试用例数、字段类型与表结构；规模一律写
  「以 `<文件>` 为准」。
- 分层规则号引用口径：`07-目录结构与命名约定.md` 提供目录骨架，G-01…G-18 的**条款文本目前只在**
  `scripts/check-java-layering.mjs` 中落地；本文引用时写「07 目录骨架 + 脚本规则号」，不假装 07 正文
  列过这些编号。

---

## 1. 服务定位与边界

### 1.1 一句话定位

`profile` 是平台的**个人画像与长期记忆的唯一权威存储**：它把实名、履历、行为、评论、购买、主动完善
六类来源收敛成一份可解释的画像，向用户交付「查看 / 修改 / 关闭个性化 / 删除」四权，并把
**用户习惯结论与购买影响因素权重**（长期记忆）持久化后，以「只进排序、不进定价」的方式提供给推荐链路。

功能口径以 `services/profile/docs/README.md` §1 / §2 为准；本节只把它拆成可被代码验证的
「负责 / 不负责」，用于判断一个新需求该不该落在本服务。

### 1.2 本服务负责什么

| # | 职责 | 代码落点 | 对外表现 |
|---|---|---|---|
| 1 | 画像查看、主动完善与个性化开关 | `application/profile/ProfileMeService`、`ProfileViewAssembler` | 脱敏标签、六类来源与授权状态；三项自述可改；`personalized` 切换 `auth_status` |
| 2 | 数据源授权与撤回 | `application/profile/ProfileAuthService` | 六类来源授权状态；仅履历 / 行为 / 评论可切换 |
| 3 | 四权之关闭与删除 | `application/profile/ProfileRightsService`、`HabitLinkage` | 关闭个性化、软删画像 + 30 天清理期限、习惯两表联动 |
| 4 | 操作审计 | `application/profile/ProfileAuditQueryService`、`repository/ProfileAuditDao` | 五类动作留痕、分页倒序、仅本人可见、只增不改 |
| 5 | 行为事件接入与日聚合 | `application/profile/BehaviorEventService` | 服务端间写入口，按账户 × 日 × 类型 × 品类幂等聚合 |
| 6 | 习惯与购买影响因素（长期记忆） | `application/profile/HabitRecompute*`、`HabitRightsService` | 六类习惯 + 十类因素，含权重 / 置信度 / 样本量 / 可解释证据 |
| 7 | 推荐权重输出 | `application/profile/ProfileInternalService`、`InternalWeightProjection` | 内部读返回三源权重（画像标签 / 习惯 / 因素），上限与排序由投影层统一 |
| 8 | 个性化信息流与使用引导 | `application/profile/ProfileFeedService`、`ProfileFeedTemplates` | 模板化内容 + 画像权重叠加，降级时返回角色通用内容 |
| 9 | 商铺画像（只读简化版） | `application/merchant/MerchantProfileService` | 实时读 CRED 档案与信用分，派生特征与风险档，不落库 |
| 10 | 未成年人采集侧与读路径守卫 | `ProfileMinorConfiguration`、`HabitRightsService`、`ProfileFeedService` | 守卫存在但首版标识不可信（§8.8 如实登记） |

### 1.3 本服务明确不负责什么

| 不负责的事 | 归属 | 边界理由 |
|---|---|---|
| 商品定价、折扣、优惠计算 | PROD（定价口径唯一来源） | R-07 / C7：画像与习惯权重**不进入定价链路**，本文 §8.6 给出可验证约束 |
| 推荐排序与推荐理由生成 | ASSIST | 本服务只给权重与中性派生，排序由 ASSIST 与 40/30/20/10 规则合成（叠加不替代） |
| 习惯与影响因素的算法 | AICORE | 本服务只读日聚合、组装请求、落库结论；AICORE 无状态、只算不存（`C-17`） |
| 账户主数据、实名信息、出生日期 | ACC | `account_id` 由网关注入/调用方传入；本服务不复制权威数据、不重新发号 |
| 信用分计算与评分口径 | CRED | 商铺画像只读 CRED `score`，不另立第二套评分（C8 / `C-15`） |
| 行为日志的产生与采集 | PROD / TRADE / 行为日志源 | 本服务只有服务端间写入口，无前端上报接口；真实生产方尚未接入（§13） |
| 对话原文、会话短期记忆 | ASSIST（Redis，30 分钟 TTL） | R-06 管「对话原文」；习惯属 J-07 画像类数据，本服务不存原文（§8.6） |
| 内容审核、商户申诉与执法、数据出境 | AICORE / A-07 / D-03；出境**不做** | 商铺画像只给特征与线索，预警不自动执法；申诉复用既有机制；R-07 最小化与不出境 |

### 1.4 上下游

| 方向 | 对象 | 交互方式 | 失败时的口径 |
|---|---|---|---|
| 上游 | 网关（唯一鉴权点） | 透传 `X-User-Id` / `X-User-Role` / `X-Request-Id`；`/api/v1/profile/**` 转发，`internal/**` 整段拦截 `404 + 3006` | 缺 `X-User-Id` → 401 + 2001（fail-closed） |
| 上游 | ASSIST | 直连调内部读（`C-14`；方法与路径见 §6.4） | 本服务空画像/关闭/删除仍 `200` + 空权重；Token 不符 → 401 + 2001 |
| 上游 | PROD / TRADE / 演示种子 | 直连调内部事件写（契约文末 `x-external-interfaces`） | 未授权 → 422 + 3007；月表窗口外 → 400 + 1003；重复 `eventId` → 200 去重 |
| 上游 | ACC | **不直连**：账户号由网关或调用方传入；未成年标识待身份域提供 | 首版未成年标识恒 `false`（§8.8） |
| 下游 | AICORE | 服务端间 `POST` `/aicore/habit/summarize`（`C-17`），日批触发 | 超时 / 5xx / 响应不合法 → 保留上一版结论，记失败指标；不重试 |
| 下游 | CRED | 直连只读商户档案与信用分（`C-15`） | 商户 404 → 404 + 3006；信用分 404 → `UNKNOWN`；其余 → 500 + 5002 |
| 下游 | ASSIST / DASH | 被调（内部读）或被消费（商铺画像） | 内部读永不因画像缺失而 4xx；DASH 消费侧不在本服务代码内 |
| 存储 | MySQL 8（共享主库，`profile_` 前缀） | MyBatis 手工装配 + Flyway | 数据源未配置即启动失败（§10.2），不静默退化 |
| 存储 | Redis（仅任务租约） | `SET NX EX` + 持有者校验后释放 | 未配置 → 进程内租约 + WARN，仅单副本语义（§8.5） |

### 1.5 里程碑边界

- **M1（当前交付面）**：画像四权、数据源授权、审计、个性化信息流与引导、习惯四权、行为事件入口与
  日聚合、习惯重算（日批 + 周批）、内部读、商铺画像只读简化版。
- **M2（未完成）**：交易数据接入后 `sampleSource=PURCHASE` / `MIXED`；商铺画像完整五类特征聚合读模型
  （Redis / 快照）与 DASH 分级监管消费；可信未成年标识接入后启用采集侧拦截与 `3010`。
- **不做**：价格差异化、画像出境、把画像写成人格推断标签、在前端开行为上报接口。

### 1.6 平台红线在本服务的落位索引

| 红线 / 决策 | 含义 | 本文落点 |
|---|---|---|
| R-07 画像数据合规 | 最小化 + 授权可撤回 + 四权 + 不杀熟 + 未成年不建画像 + 加密 / 脱敏 / 审计 | §4.4 状态机、§7.6 清理、§8.4 加密脱敏、§8.6 专节、§8.8 未成年 |
| C7 不杀熟 | 价格不因画像差异化；权重只进排序 | §8.6（用途边界 + 响应对象无价格字段 + 库内无交易金额列） |
| C8「AI 只标记不决策」 | 算法与评分只产出结论/线索，不做定价与执法决策 | §8.7（含商铺风险档只作线索） |
| R-06 边界声明 | R-06 管**对话原文**；习惯与因素属 J-07 画像类数据，不在其管辖内 | §3.1、§8.4（载荷无自由文本） |

红线条文的原始出处是 PRD §3.4 与 `README.md` §2；本节只做「落在本文哪一章」的索引，不重新定义红线。

---

## 2. 架构总览

### 2.1 一段话说清形状

`profile` 是一个**有库、无状态、可水平复制**的 Spring Boot 进程：请求从网关进入后，前端接口由
`controller` 读取身份头并做越权自检，内部接口先经 order 0 的 `InternalTokenFilter` 校验
`X-Internal-Token`；用例在 `application` 层编排，数据访问经手工装配的 MyBatis `SqlSessionFactory`
落到共享主库；两张按月分表的表由 `_common` 的分表拦截器在 SQL 层改写物理表名；AICORE 与 CRED 两个
外部依赖都由 `infrastructure/client` 的端口适配器隔离，换地址只改环境变量。
进程内另有一个**非 HTTP 入口**：`@Scheduled` 触发的习惯重算批任务，靠 Redis 租约保证「同一账户同一天
只跑一次」。

### 2.2 进程内组件图

```text
        网关（唯一鉴权点）：注入 X-User-* / X-Request-Id；internal/** → 404 + 3006
                              | HTTP
+-----------------------------v------------------------------------------------------+
| profile（Spring Boot，有库，可多实例）                                              |
|  Filter 0  InternalTokenFilter（只守 /profile/internal/*，fail-closed）            |
|  controller/   7 个业务控制器 + Health + GlobalExceptionHandler（信封/脱敏出口）    |
|  application/  profile（四权/习惯/内部读/信息流）、merchant、port、support          |
|  domain/       model（状态枚举）、support（月表路由/窗口/租约键/业务异常）          |
|  repository/   Dao（会话与事务边界）+ 注解 Mapper + 分表注册 + 密文 TypeHandler      |
|  infrastructure/ client（AICORE/CRED/Redis 租约）、crypto、web                     |
|  pojo/ bo|dto|entity|vo        config/ 显式装配        @Scheduled 习惯重算（可关）  |
+----+--------------------------+----------------------------+---------------------+
     |                          |                            |
  MySQL 8（7 表）          Redis（可选，仅租约）          AICORE / CRED（直连）
```

> 图只表达依赖方向，不代表部署数量。`config` 是装配包（07 号目录骨架允许的第七个顶层目录），
> 不承载业务逻辑；六包骨架的落点与偏差见 §3。

### 2.3 请求处理链（顺序即语义）

| 顺序 | 组件 | 职责 | 失败时的对外表现 |
|---|---|---|---|
| 1 | `InternalTokenFilter`（order 0，仅 `/profile/internal/*`，`DispatcherType.REQUEST`） | 校验 `X-Internal-Token`；期望值未配置、头缺失或不匹配一律拒绝 | 401 + 2001，不进入下游链路 |
| 2 | `controller/` | 读 `X-User-Id` 归一账户号、跨账号自检（2002）、参数校验、调应用用例、包 `Envelope` | 对应业务码 + HTTP 状态（§6.5） |
| 3 | `application/` | 用例编排：事务内读 / 写 / 审计；习惯联动；权重投影；降级判定 | 抛 `ProfileBusinessException`（业务码） |
| 4 | `repository/` | MyBatis `SqlSession`；一次 `commit`；分表拦截器改写表名；密文列 TypeHandler | 数据访问失败 → 500 + 5001 |
| 5 | `infrastructure/client/` | AICORE / CRED 的同步 HTTP 调用与失败分类 | 出向失败 → 500 + 5002（商铺画像）或保留上一版（习惯重算） |

**没有独立身份过滤器**：本服务的身份直接来自网关注入的 `X-User-Id`，由 `ProfileIdentity` 在控制器
入口读取并判定；这是当前实现的真实形态，不是遗漏（与 ACC 的 `TrustedHeaderAuthFilter` 不同）。

### 2.4 为什么没有 `@Transactional` 与 `mybatis-spring`

`pom.xml` 只依赖 MyBatis 核心，没有 `mybatis-spring` / `@MapperScan`。`SqlSessionFactory` 由
`ProfileDaoSupport` 手工拼装，事务边界由 DAO 方法自己持有：读用例一方法一 session；跨表写走
`inTransaction`，一次 `commit`，工作体抛异常即回滚。代价是**没有声明式事务**，新增跨表写必须显式走
`inTransaction`，否则退化成多条自动提交。

### 2.5 外部依赖与降级

| 依赖 | 是否可缺省 | 缺省时的行为 | 关联章节 |
|---|---|---|---|
| MySQL | **否** | `PROFILE_DB_URL` 缺省为空；装配层不提供 ACC 那样的占位数据源，数据源是 `@Lazy` 只为装配测试可排除自动配置 | §10.2 |
| Redis | 可（`PROFILE_REDIS_URI` 为空） | 租约退化进程内 + WARN；**多副本会各跑一遍重算** | §8.5、§13 |
| AICORE | 否（仅习惯重算链路） | 失败保留上一版结论，不阻塞画像读写；不自动重试 | §5.6、§9.4 |
| CRED | 否（仅商铺画像链路） | 依赖故障 → 500 + 5002，不伪装成 404、不伪造分数 | §5.7、§6.5 |
| 网关 | 否（身份头来源） | 缺身份头 → 401，本服务不自行解析 JWT | §8.1 |

### 2.6 定时任务（唯一的非 HTTP 入口）

`ProfileHabitScheduleConfiguration` 在 `profile.habit.enabled` 缺省开启时（`E-41`）开启
`@EnableScheduling`，注册两档 `@Scheduled`：

- 每日增量档（档位时刻与时区见 `E-41`，可配）：候选 = 窗口结束日当天有日聚合的账户；
- 每周全量档（同上）：候选 = 整个滚动窗口内有日聚合的账户。

两档送给 AICORE 的窗口相同（由 `profile.habit.window-days` 决定，见 `E-42`），差别只在候选范围；同一账户同一天两档都触发时由租约让
后到者跳过。关闭开关**只关调度**，手动用例与测试仍可直接调 `HabitRecomputeBatch`。

---

## 3. 代码结构与分层

### 3.1 六包骨架 + 装配包

本服务按 07 号规范的**六包骨架**组织，另加一个 `config` 装配包（允许集合共七个顶层目录）。

| 顶层包 | 本服务职责 | 关键子包 | 允许依赖（脚本规则） |
|---|---|---|---|
| `controller` | HTTP 入站适配：身份头、越权自检、信封、错误映射 | `controller/support` | 不得 import `repository` / `infrastructure`（G-04） |
| `application` | 用例编排；端口定义；纯静态投影与判据 | `application/{profile,merchant,port,support}` | 不得 import `controller` / `infrastructure`（G-05） |
| `domain` | 纯领域对象与规则，无框架注解 | `domain/model`、`domain/service`、`domain/support` | 不得 import 外层任何包（G-06） |
| `infrastructure` | 端口适配：AICORE / CRED 客户端、Redis 租约、AES-GCM、内部 Token 过滤 | `client`、`crypto`、`web` | 由外层调用，不被内层依赖 |
| `repository` | DAO（会话 / 事务边界）、注解 Mapper、分表注册、密文 TypeHandler 装配 | —（无子包） | 接口名以 `Mapper` 结尾（G-07）；方法不得返回 `*View`/`*Body`（G-18） |
| `pojo` | 传输 / 应用 / 实体 / 视图四类对象位 | `bo`、`dto`、`entity`、`vo` | 不得 import 外层包（G-12）；无业务实例方法（G-08） |
| `config` | 显式装配全部 Bean、配置绑定 | —（无子包） | 类须带 `@Configuration` / `@ConfigurationProperties` / `@Bean`（G-15） |

### 3.2 实际目录（精简到能定位为准）

```text
services/profile/src/main/java/com/msz/profile
├─ ProfileApplication.java          唯一允许的顶层类文件（G-01）
├─ application/
│  ├─ profile/                      四权、授权、审计、习惯重算、事件写、内部读、信息流与装配/投影
│  ├─ merchant/                     MerchantProfileService / MerchantProfileAssembler
│  ├─ port/                         HabitSummaryPort / CredProfilePort / MinorStatusPort / 租约类型
│  └─ support/                      ProfileIdentity（身份归一）/ ProfileAuditIdSource（雪花号）
├─ config/                          Properties、Filter、Crypto、Repository、Habit、Schedule、Minor、客户端
├─ controller/                      7 个业务控制器 + Health + GlobalExceptionHandler；support/ 请求工具
├─ domain/{model,service,support}/  状态枚举；月表路由 / 重算窗口 / 租约键 / 业务异常（service 为空包）
├─ infrastructure/{client,crypto,web}/  AICORE/CRED/Redis 客户端；AES-GCM 与 TypeHandler；内部 Token 过滤
├─ pojo/{bo,dto,entity,vo}/         应用结果 / 传输入参 / ORM 行载体 / 对外视图
├─ repository/                      Dao（会话与事务边界）+ Mapper + ProfileDaoSupport + 分表注册
└─ resources/                       application.yml、db/migration/V1~V2
```

### 3.3 G-01…G-18 在本服务的落点

规则语义**只在** `scripts/check-java-layering.mjs` 中实现（07 号规范提供目录骨架，正文未列这些编号）。
本节只登记「这条规则在本服务落到哪个构件、当前是否通过」。校验命令：
`node scripts/check-java-layering.mjs --service profile`。

| 规则（脚本号） | 本服务落点 / 现状 |
|---|---|
| G-01 顶层只允许七包 + 主类 | 七个顶层目录齐备；顶层唯一类文件是 `ProfileApplication.java` |
| G-02 顶层禁 `service`/`mapper`/`handler`/`interceptor` | 无此类顶层目录；分表拦截器是 `_common` 的实例，在 `repository/ProfileDaoSupport` 注册 |
| G-03 `controller/` 根下须是控制器 | 7 个业务控制器 + `HealthController` 带 `@RestController`；错误出口带 `@RestControllerAdvice`；`controller/support` 是请求工具位 |
| G-04 `controller` 不得依赖 `repository`/`infrastructure` | 通过：控制器只依赖 `application` 与 `pojo`/`controller/support` |
| G-05 `application` 不得依赖 `controller`/`infrastructure` | 通过：端口定义在 `application/port`，实现由 `config` 注入 |
| G-06 `domain` 不得依赖外层 | 通过：`domain/` 只依赖 JDK 与自身，无框架注解 |
| G-07 `repository` 接口以 `Mapper` 结尾 | 通过：注解式 Mapper 均符合；`*Dao` / `ProfileDaoSupport` 是类，不参与判定 |
| G-08 `pojo` 无业务实例方法 | 通过；`pojo/entity` 的属性访问器按脚本 C-1 口径放行 |
| G-09 `Envelope<T>` / `PageResult<T>` 的 T 以 `View` 结尾 | 通过：控制器出口均以 `*View` 收口（审计分页为嵌套形态） |
| G-10 `@RequestBody` 参数以 `Body`/`Request` 结尾 | 通过：`ProfileUpdateRequest` / `AuthUpdateRequest` / `BehaviorEventBody` / `InternalProfileRequest` |
| G-11 `pojo/entity` 类名不得以 View/Body/Result/Summary/Outcome/Item 结尾 | 通过：实体类名均为业务名词（`Profile` / `ProfileHabit` / `BehaviorDailyAgg` …） |
| G-12 `pojo` 不得依赖外层 | 通过：视图与实体只依赖 JDK 与同包类型 |
| G-13 全模块简单类名唯一 | 通过 |
| G-14 `@RestController` 方法返回 `Envelope<*View>`/`PageResult<*View>`/`void` | 通过：`Envelope<Object>` 属脚本 C-2 的错误出口例外，不在 REST 控制器内 |
| G-15 `config` 类须带配置注解 | 通过：全部 `@Configuration` / `@ConfigurationProperties` |
| G-16 pom 不出现 lombok / mapstruct / swagger-annotations | 通过：三者均未引入 |
| G-17 包名全小写单数 | 通过：`pojo/bo|dto|entity|vo`、`infrastructure/crypto` 等均在白名单或非复数 |
| G-18 `repository` 方法不得返回 `*View`/`*Body` | 通过：Mapper 只返回实体、计数与聚合值 |

### 3.4 分层现状与基线豁免（不得掩盖）

`node scripts/check-java-layering.mjs --service profile` 当前输出：

```text
LAYERING_CHECK services=1 files=152 violations=0 exempted=0 baselineEntries=0
```

即**真的是 0 违规、0 条基线豁免**，不是「豁免后看起来为 0」。`docs/agent-sdlc-standard/layering-baseline.json`
中没有 `profile` 条目，新增违规会直接被拦下。脚本内置的 C-1 / C-2 / C-3 是对规则口径的澄清
（entity 访问器、错误出口的 `Envelope<Object>`、`Body|Request` 后缀集合），不计入 violations。

**修订纪律**：不要让新代码照抄「控制器直接读身份头」这一形态去绕开 G-04——身份读取集中在
`ProfileIdentity`，控制器只调它的静态方法；新增控制器若直接 import 存储或基础设施，脚本会报 G-04。

### 3.5 对象分层与契约对照

本服务**没有** `pojo.md`：`dto` 只放入参、`vo` 放全部对外与内部读视图（`Habit*View` 同时是「不输出
生命周期列」的白名单）、`entity` 是 ORM 行载体、`bo` 放应用层内部结果。契约新增 schema 时替代约束是
「新增/改名的 `*View` 同 PR 更新 §6.2 台账与 §4 概念表」。

### 3.6 与「07 号规范正文」的编号差异

`07-目录结构与命名约定.md` 规定目录骨架与命名约定，但 **G-01…G-18 的条款文本目前只存在于
`scripts/check-java-layering.mjs`**。因此本文引用一律写「07 目录骨架 + 脚本规则号」，不声称 07 正文
有条款原文；规则语义以脚本为准，评审以脚本输出的 `violations` / `exempted` / `baselineEntries` 为事实。

---

## 4. 领域模型

> 本章写「概念、状态与不变量」以及它们在代码里的落点；实体字段、列类型、索引定义一律见
> `services/profile/docs/er.md` §6（数据字典）与 §7（表设计说明书），本文不复述。

### 4.1 核心概念

| 概念 | 一句话 | 代码落点 | 是否持久化 |
|---|---|---|---|
| 画像档案 `Profile` | 标签快照、来源快照、个性化开关、自述与生命周期 | `pojo/entity/Profile`、`ProfileMapper` | MySQL `profile` |
| 数据源授权 `ProfileAuth` | 一行一（账户 × 数据源），可撤回、不删行 | `pojo/entity/ProfileAuth`、`ProfileAuthService` | MySQL `profile_auth` |
| 操作审计 `ProfileAudit` | 四权与授权操作的只增不改留痕 | `pojo/entity/ProfileAudit`、`ProfileAuditQueryService` | MySQL `profile_audit` |
| 行为事件 `BehaviorEvent` | 脱敏后的浏览 / 搜索 / 会话事件，只增不改 | `pojo/entity/BehaviorEvent`、`BehaviorEventService` | MySQL `behavior_event_YYYYMM` |
| 行为日聚合 `BehaviorDailyAgg` | 账户 × 日 × 类型 × 品类的预聚合，习惯的唯一输入 | `pojo/entity/BehaviorDailyAgg`、`HabitRecomputeDao` | MySQL `behavior_daily_agg_YYYYMM` |
| 习惯结论 `ProfileHabit` | 六类习惯的权重、置信度、样本量与证据 | `pojo/entity/ProfileHabit`、`HabitRecomputeService` | MySQL `profile_habit` |
| 购买影响因素 `ProfileHabitFactor` | 十类因素码的权重与证据 | `pojo/entity/ProfileHabitFactor` | MySQL `profile_habit_factor` |
| 重算租约 `HabitRecomputeLease` | 「账户 + 运行日」的执行权，防多副本重复跑 | `application/port` + `infrastructure/client` | Redis（可退化进程内，非权威） |
| 个性化开关 | 不是独立实体，落在 `profile.auth_status` | `PersonalizationPolicy` | MySQL `profile` 列 |
| 商铺画像 | 只读聚合视图，不落独立业务表 | `MerchantProfileService` / `MerchantProfileAssembler` | **不持久化** |

### 4.2 画像生命周期与个性化开关

状态集合与迁移由列语义与用例共同定义，非法迁移不靠数据库约束兜底，而靠用例只提供「合法动作」：

| 状态 / 开关 | 含义 | 迁移 |
|---|---|---|
| `status=ACTIVE` | 正常画像 | `DELETE` 画像 → `DELETED`（软删，不物理删） |
| `status=DELETED` | 已删除，持有 `deleted_at` 与 `cleanup_deadline` | 终态；重复删除沿用首次期限，不顺延 30 天 |
| `auth_status=ENABLED` | 个性化开启（列默认） | `POST opt-out` 或 `PUT /profile/me` 传 `personalized=false` → `DISABLED` |
| `auth_status=DISABLED` | 个性化关闭：停止行为采集与权重重算，推荐回退通用规则 | `PUT /profile/me` 传 `personalized=true` → `ENABLED` |

不变量：**关闭与删除都不改标签快照本体**，降级由读侧按状态判空权重。这样「先删数据再补降级」的
不一致不会出现——读路径永远能解释「为什么没有权重」。

### 4.3 授权状态与六类来源

| 来源 | 语义 | 可在 `PUT /profile/auth` 切换 | 无授权行时的默认 |
|---|---|---|---|
| `REALNAME` | 实名（按注册协议） | 否（尝试切换 → 400 + 1003） | 已授权 |
| `RESUME` | 履历（需授权、可撤回） | **是** | 未授权 |
| `BEHAVIOR` | 行为（需授权、可撤回） | **是** | 未授权 |
| `REVIEW` | 评论（需授权、可撤回） | **是** | 未授权 |
| `PURCHASE` | 购买（M2 按交易协议） | 否（尝试切换 → 400 + 1003） | 未授权 |
| `MANUAL` | 主动完善（自愿自述） | 否（通过 `PUT /profile/me` 修改内容） | 已授权 |

读路径的授权判定优先级是**实时授权行 > `profile.sources` 快照 > 协议默认**；这条判定只有一份实现
（`ProfileViewAssembler`），`GET /profile/me`、内部读、信息流 / 引导三处都必须复用它，否则会出现
「撤回后某条链路仍有画像」的不一致。

### 4.4 习惯与影响因素状态机

| 状态 | 含义 | 进入方式 | 允许迁移到 |
|---|---|---|---|
| `ACTIVE` | 正常生效，可被重算覆盖 | 重算写入；`DISABLED` 重新开启 | `DISABLED` / `DELETED` |
| `DISABLED` | 关闭个性化后停用：停止重算、保留上次结论 | 关闭个性化（开关或 `opt-out`） | `ACTIVE`（重新开启）/ `DELETED` |
| `DELETED` | 软删：清除习惯或删除画像 | `DELETE /profile/me/habits`、`DELETE /profile/me` | 终态，不复活 |

两条硬约束：

1. **重算不复活**：`HabitStatus.overwritable` 只认 `ACTIVE`；库里已有 `DISABLED` / `DELETED` 行即使
   本次 AICORE 返回同名结论也不写回。批任务的候选还要先按个性化开关剔除，防止「新建 `ACTIVE` 行」
   绕过这条保护。
2. **期限与画像一致**：删除画像时习惯两表的 `deleted_at` / `cleanup_deadline` 直接复用画像本体本次
   写入的值，不在联动里另取 `now()` 再算 30 天。

### 4.5 重算结局与失败分类

| 结局 / 分类 | 含义 | 是否写库 | 是否计失败 |
|---|---|---|---|
| `SUCCEEDED` | 调通 AICORE 并完成覆盖写（可能 0 条结论） | 是（除非 `isEmpty`） | 否 |
| `SKIPPED_LEASE` / `SKIPPED_NO_DATA` | 租约被占 / 窗口内无聚合，不调 AICORE | 否 | 否 |
| `FAILED` | AICORE 超时 / 5xx / 响应不合法 | 否（保留上一版） | 是 |
| `TIMEOUT` / `UNAVAILABLE` / `INVALID_RESPONSE` | 失败原因三分类（日志与内置计数按它分组） | — | — |

`isEmpty=true`（样本不足）按 `SUCCEEDED` 但**不写任何行**：覆盖写的语义是「把本次结论写成当前结论」，
不是「用空结论覆盖上一版」。

### 4.6 核心不变量

| 编号 | 不变量 | 守它的代码 / 约束 |
|---|---|---|
| INV-01 | 一账户最多一行画像 | `profile` 主键 `account_id` + 建档后回读 |
| INV-02 | 一账户一数据源最多一行授权 | `uk_account_source` + 复用原行 |
| INV-03 | 审计只增不改 | `ProfileAuditDao` 只有 insert / select / count |
| INV-04 | 审计与状态变更同事务 | `ProfileDao.inTransaction` 一次 commit |
| INV-05 | 行为事件按（账户, 调用方事件号）唯一 | `uk_account_source_event` + 命中即返回 |
| INV-06 | 日聚合按（账户, 日, 类型, 品类）唯一 | `uk_agg` + upsert |
| INV-07 | 习惯 / 因素按唯一键覆盖写，不新增重复行 | `uk_account_habit` / `uk_account_factor` |
| INV-08 | 关闭个性化或已删除画像 → 权重为空、`personalized=false`，仍 `200` | `PersonalizationPolicy` + 投影层 `ACTIVE` 过滤 |
| INV-09 | 未授权 / 已撤回来源的标签不进任何读路径 | `ProfileViewAssembler` 唯一过滤点 |
| INV-10 | 权重只进排序、不进定价 | 响应对象无价格字段（结构断言）+ 库内无交易金额列（`behavior_daily_agg.price_sum` 是行为侧浏览价汇总，非交易金额，见 §8.6） |
| INV-11 | 删除的 30 天期限在画像与习惯两表完全一致 | `HabitLinkage.markDeleted` 复用画像值 |
| INV-12 | 月表路由以业务时间字段的 UTC 年月为准，窗口外明确失败 | `MonthlyTableRoute.requireInWindow` → 1003 |
| INV-13 | 行为载荷无自由文本 | DTO 白名单 + 落库前重新组装 payload |

### 4.7 领域模型与库表的分工

- 本文只回答「概念之间是什么关系、什么必须永远为真」。
- 表、列、索引、枚举取值、精度与字符集见 `er.md` §6 / §7；实体关系图见 `er.md` §1。
- 对象位见 §3.1 / §3.5；面向契约的字段名与示例见 `openapi.yaml`。
- 三者冲突时的优先级：`openapi.yaml` → `er.md` → PDD → PRD。

---

## 5. 关键链路

> 本章写**代码当前怎么走**与失败分支。链路覆盖「读画像、改画像、删画像、授权、写事件、算习惯、
> 给推荐」七条；不写实现里没有的时序图。

### 5.1 查看画像与审计

1. 控制器读 `X-User-Id`，`ProfileIdentity.requireAccountId` 归一为 `account_id`；缺头 → 401 + 2001，
   非十进制 → 400 + 1002；若请求带 `accountId` 且指向他人 → 403 + 2002。
2. `ProfileMeService.view` 在**一个** `inTransaction` 内：读 `profile` → 读 `profile_auth` →
   `ProfileViewAssembler.assemble`（脱敏、授权过滤）→ 写一条 `VIEW` 审计。
3. 正常返回才提交；审计写失败整体失败，不返回「看过了但没留痕」。

失败分支：缺身份头 / 非数字 → 401 + 2001 或 400 + 1002（不触库）；指向他人 → 403 + 2002；
标签 JSON 列损坏或审计写失败 → 500 + 5001（整体失败，不返回「看过了但没留痕」的 200）。

### 5.2 主动完善与个性化开关

1. `PUT /profile/me`：入参归一去空白；`interests` / `occupation` / `city` 至少一项或 `personalized`
   非空，全缺 → 1001；文本超契约上限 → 1003。
2. 同一事务内：查画像，无行则按默认状态建档并**回读**确认（insert 行数受 `CLIENT_FOUND_ROWS` 影响，
   不能当判据）；有内容则更新三列（`tags` 原样带回，避免一次主动完善清空标签）。
3. 若显式提交 `personalized`：写 `auth_status`，并联动习惯两表（关闭 → `DISABLED`；重新开启 →
   `DISABLED` 恢复 `ACTIVE`，`DELETED` 不复活），同一时间戳。
4. 按语义写一条审计：`personalized=false` → `OPT_OUT`；`true` → `UPDATE`（明细「重新开启个性化」）；
   仅内容修改 → `UPDATE`。

### 5.3 删除画像与清除习惯（联动与 30 天）

**删除画像**：同一事务内「软删画像 + 联动习惯两表 + 写 `DELETE` 审计」。

- `status=DELETED`、`deleted_at=now`、`cleanup_deadline=deleted_at+30 天`；
- 习惯与因素整批置 `DELETED`，期限**复用画像本体**的两个值；
- 重复删除幂等：沿用首次的 `deleted_at` / `cleanup_deadline`，**不顺延** 30 天，但每次仍追加审计。

**清除习惯**：同一事务内把该账户习惯与因素整批置 `DELETED`，`cleanup_deadline=now+30 天`，写一条
`DELETE` 审计；重复调用幂等，返回 `PURGED`。

**当前边界（如实登记）**：代码只**写清理期限**，没有到期清理执行器（没有 JOB、没有物理删除路径），
也没有画像 / 习惯的物理清理接口。这条能力缺口见 §13 D-06。

### 5.4 数据源授权切换

1. `PUT /profile/auth`：校验 `source` 属六类且属可切换三类（`RESUME` / `BEHAVIOR` / `REVIEW`），
   否则 1003（带 `data.details.reason` 说明「不可在此处切换」）；`authorized` 必填，缺 → 1001。
2. 同一事务内：先按协议/自愿语义补齐该账户缺失的六类来源行（不覆盖已有行），再按
   `uk_account_source` 复用原行切换状态；撤回保留 `revoked_at`（重复撤回不漂移），不删行。
3. 写一条 `AUTH` 审计；审计失败整体失败。

读路径随即受实时授权行约束：撤回后该来源的标签不再出现在 `GET /profile/me`、内部读、feeds / guidance
的权重里（INV-09）。

### 5.5 行为事件接入与日聚合（内部写）

1. `InternalTokenFilter` 先校验 `X-Internal-Token`（缺失/错 → 401 + 2001）。
2. `BehaviorEventService.ingest`：必填校验（1001）→ 账户号/事件号/类型/主题键长度与控制字符（1002）
   → `ts` 必须带时区（1002）→ 月表窗口守卫（窗口外 1003）。
3. 授权守卫：读 `profile_auth.BEHAVIOR`；**无行或已撤回都拒绝**（422 + 3007），记 WARN 说明原因，
   不写任何行。
4. 同一事务内：按 `uk_account_source_event` 点查，命中即返回 `received=0, deduplicated=1`（不改计数）；
   未命中则写 `behavior_event`（只增）并按 `uk_agg` upsert `behavior_daily_agg`（计数累加、覆盖原行）。
5. 并发重试撞唯一键：收敛为同一去重结果，**不返回 3008**（与资金类幂等键冲突口径区分）。

脱敏约束在 DTO 与 payload 组装两处同时成立：请求只有账号 / 事件号 / 枚举 / 主题键 / 标的号 / 时间，
没有 `message` / `text` / `content` 一类自由文本；未声明字段在反序列化阶段即 400 + 1002。

### 5.6 习惯重算链路（调度 → AICORE → 覆盖写）

1. `@Scheduled` 算出运行日（`Asia/Shanghai`），交给 `HabitRecomputeBatch`。
2. 候选账户来自 `behavior_daily_agg`：每日档看窗口结束日，全量档看整个窗口；再按
   `PersonalizationPolicy` 剔除关闭个性化 / 已删除画像的账户。
3. 单账户 `HabitRecomputeService.recompute`：
   - 抢「账户 + 运行日」租约，抢不到 → `SKIPPED_LEASE`；
   - 读窗口内日聚合（跨月逐月查询，窗口外年月直接剔除），空 → `SKIPPED_NO_DATA`（不调 AICORE、
     不动上一版）；
   - 调 AICORE，失败 → `FAILED`（不进入写事务，保留上一版，记内置计数 + WARN）；
   - 成功且非空 → 同一事务按唯一键 upsert 习惯与因素；库内非 `ACTIVE` 的行跳过并计数；
   - `finally` 校验持有者后释放租约。
4. 单账户异常不终止整批：记失败并继续下一个账户。

**PROFILE 只存不算**：窗口天数与最小样本量随请求下发，算法、衰减、归一、证据生成都在 AICORE；
`hab_` / `fac_` 业务号由 AICORE 生成，本服务原样落库、不重新发号。

### 5.7 内部读、信息流与商铺画像

**内部读（ASSIST → PROFILE）**：`GET` 与 `POST` 共用 `/profile/internal/profile` 路径。

- GET 只返回未成年标识与年龄段；当前实现恒 `false` / `null`，**不查库**、不返回权重。
- POST 在同一只读事务内读画像与授权，复用 `ProfileViewAssembler` 的授权过滤，再经
  `InternalWeightProjection` 合并三源（画像标签 / 习惯 / 因素）：同来源同码只留权重最大的一条、
  三源不合并、按权重降序、上限 20 条。
- 空画像 / 已删除 / 关闭个性化 → `200` + `weights: []` + `personalized: false`，不返回 4xx/5xx。
- 入参兼容 `accountId` 与 `account_id`（兼容期），两者同时出现且值不同 → 400 + 1002。

**信息流与引导（前端）**：模板来自代码常量（不建内容表、不写审计）；画像权重复用同一份
`authorizedWeights` 派生中性权重；未个性化 / 无标签 / 未成年守卫命中 → 返回角色通用内容并如实标
`personalized=false`。分页在取页前夹紧，不先超量再截断。

**商铺画像**：`MerchantProfileService` 只读 CRED（档案 + 信用分），`MerchantProfileAssembler`
派生 `features[]` 与 `riskLevel`；不落库、不缓存、不重算信用分。CRED 没有卫生 / 溯源字段时
**不编造**特征；信用分缺失 → `UNKNOWN`，不默认 `LOW`。

失败分支：内部读缺 `accountId` → 400 + 1001；两个入参冲突 / 非十进制 → 400 + 1002；请求误带
`X-User-Id` 且指向他人 → 403 + 2002；信息流遇画像列损坏 → 500 + 5001；商铺画像商户号非法 →
400 + 1001 / 1002，CRED 明确 404 → 404 + 3006，CRED 不可用 / 超时 / 响应不合法 → 500 + 5002，
信用分 404 → 200 + `UNKNOWN`（不是错误）。

---

## 6. 接口契约

### 6.1 口径

- 契约的唯一可手改源是 `services/profile/docs/openapi.yaml`；本文只列 operation 与交付状态，
  字段、schema、示例、错误码定义一律回指该文件。**契约版本与总规模以该文件为准，本文不写。**
- 交付状态只有两种：**已交付** = 契约里有该 operation 且 `controller/` 有对应映射；
  **未交付** = 契约里有但代码无落点。仅「契约已交付、能力未完整」的项单独标注（§6.3）。
- 服务端间接口在契约文末的 `x-external-interfaces` 附录里，**不计入前端 operation 台账**，见 §6.4。
- 路径一律写网关对外路径（`/api/v1` 前缀由网关改写，`openapi.yaml` 与本表同口径）。

### 6.2 operation 台账（逐条标注交付状态）

| # | operation | 用途 | 交付状态 |
|---|---|---|---|
| 1 | `GET /profile/me` | 查看本人画像（脱敏标签 + 六类来源与授权状态 + 开关 + 自述） | 已交付 |
| 2 | `PUT /profile/me` | 主动完善画像 / 切换个性化开关 | 已交付 |
| 3 | `DELETE /profile/me` | 删除画像（软删 + 30 天清理期限，幂等） | 已交付 |
| 4 | `POST /profile/me/opt-out` | 关闭个性化（停止采集与重算，幂等） | 已交付 |
| 5 | `PUT /profile/auth` | 数据源授权 / 撤回（仅履历 / 行为 / 评论可切换） | 已交付 |
| 6 | `GET /profile/audit` | 本人操作审计分页（倒序、仅本人可见） | 已交付 |
| 7 | `GET /profile/feeds` | 个性化信息流（画像权重叠加，降级返回角色通用内容） | 已交付 |
| 8 | `GET /profile/guidance` | 个性化使用引导（与信息流同排序口径） | 已交付 |
| 9 | `GET /profile/me/habits` | 查看我的习惯与购买影响因素（四权之查看） | 已交付 |
| 10 | `DELETE /profile/me/habits` | 清除我的习惯与购买影响因素（四权之删除，幂等） | 已交付 |
| 11 | `GET /profile/merchants/{merchantId}` | 商铺画像（特征 + 信用分 + 风险档，只读 CRED） | 已交付（能力 M2 简化版，§6.3） |

每条都能在 `controller/` 找到对应映射：前十条分布在 `ProfileMeController` / `ProfileRightsController` /
`ProfileAuthController` / `ProfileAuditController` / `ProfileFeedController`，最后一条在
`ProfileMerchantController`；判断交付状态看控制器映射，不看契约或注释。

### 6.3 交付差额与「能力占位」的区别

- **未交付 operation：无。** 契约内每条 operation 都有控制器落点，本期差额为 0，因此 §13 没有
  「未交付接口」这一类条目。
- **能力占位**：`GET /profile/merchants/{merchantId}` 的契约标注为 M2 占位，当前实现是**只读简化版**——
  实时读 CRED 档案与信用分、派生特征与风险档，没有五类特征聚合读模型、没有缓存、不落独立业务表，
  卫生 / 溯源两类特征在 CRED 契约里无数据源，`MerchantProfileAssembler` 明确不编造。这类不记为
  「未交付接口」，而记为能力缺口（§13 D-09），因为契约语义（返回可查来源的特征与风险档）在当前
  实现下是**如实返回已有数据**，不是假成功。
- **习惯两条 operation** 曾为占位，现已由 `HabitRightsService` 实现；`DELETE` 幂等、`GET` 在关闭
  个性化后仍返回上次结论并如实标 `personalized=false`。

### 6.4 服务端间接口（不计入前端台账）

| 方法 | 路径 | 方向 | 鉴权 | 说明 |
|---|---|---|---|---|
| `GET` | `/profile/internal/profile` | ASSIST → PROFILE | `X-Internal-Token` | 只返回未成年标识与年龄段；当前恒 `false` / `null`，不查库 |
| `POST` | `/profile/internal/profile` | ASSIST → PROFILE | `X-Internal-Token` | 返回未成年标识、年龄段、三源权重与个性化开关 |
| `POST` | `/profile/internal/events` | PROD / TRADE / 演示种子 → PROFILE | `X-Internal-Token` | 行为事件写入 + 日聚合；幂等键 `eventId` |

这些路径不在网关对外暴露（`/api/v1/profile/internal/**` → `404 + 3006`），也不在契约顶层 `paths` 内；
契约以 `x-external-interfaces` 附录登记。内部读两个方法**必须同路径**（ASSIST 适配器只注入一个路径，
权重接口缺省复用它）。调用方向与失败语义见 `C-14`；事件白名单见 §5.5。

### 6.5 错误码口径

| 码 | 含义 | 典型触发 |
|---|---|---|
| 1001 | 必填参数缺失 | 缺 `source` / `authorized` / `accountId` / 请求体全空 |
| 1002 | 参数格式非法 | 账户号非十进制、`ts` 未带时区、事件字段超长或含控制字符 |
| 1003 | 取值域非法 | 不可切换的数据源、月表窗口外的 `ts`、自述文本超契约上限 |
| 2001 | 认证失败 | 缺 `X-User-Id`、内部 Token 缺失/无效 |
| 2002 | 越权 | 访问他人画像 / 审计 / 习惯；内部读误带不一致的身份头 |
| 3006 | 对象不存在 | 商铺画像的商户不存在（CRED 404） |
| 3007 | 状态不允许该操作 | 行为事件在未授权 / 已撤回 `BEHAVIOR` 时写入 |
| 3008 | 幂等键冲突 | 授权行并发写入的唯一键冲突（行为事件的重复提交**不用**此码） |
| 3010 | 未成年人保护 | **尚未启用**：可信未成年标识未接入（§13 D-04） |
| 5000 / 5001 | 内部错误 / 数据访问失败 | 未受控异常；SQL 失败、JSON 列损坏 |
| 5002 | 依赖超时 / 不可用 | CRED 调不通、超时、5xx 或响应不合法（商铺画像） |

错误码的完整定义、HTTP 状态映射与跨服务字段口径以 `openapi.yaml` 与 `docs/联调口径/contract.md` 为准；
本服务不新增错误码，`GlobalExceptionHandler` 只引用 `_common` 的 `ErrorCode` 常量。

### 6.6 契约维护约定

- `openapi.yaml` 是唯一可手改源；`openapi.apifox.json` 是自动生成产物（禁止手改）。
- 契约增删 operation → 同 PR 更新 §6.2 台账；能力从占位转真实 → 同 PR 改交付状态与 §13 债务表。
- 内部接口的字段与错误语义改动必须同批更新 `docs/联调口径/contract.md` 的 `C-14` / `C-15` / `C-17`。
- 兼容字段 `account_id` 在 `C-14` 兼容期结束前不得移除；移除时必须同批改契约、ASSIST 适配器与本节。

---

## 7. 数据与存储

> 本章只写**介质划分、分片键、索引要点、事务边界、迁移脚本名与用途**。
> 表结构、字段、列类型、字符集、精度、枚举取值见 `services/profile/docs/er.md` §5（分库分表方案）
> 与 §6 / §7（数据字典与表设计说明书），本文不复述。

### 7.1 介质划分

| 介质 | 存什么 | 是否权威数据 | 丢了会怎样 |
|---|---|---|---|
| MySQL 8（共享主库，`profile_` schema 前缀隔离） | 画像、授权、审计、行为事件与日聚合、习惯与影响因素 | 是 | 画像与长期记忆丢失，不可重建 |
| Redis | **只有**习惯重算租约（`profile:habit:recompute:<accountId>:<yyyyMMdd>`） | 否 | 租约失效 → 后到者不再跳过，可能重复重算（结论幂等，不产生重复行） |
| 进程内内存 | 未配 Redis 时的租约兜底；`HabitRecomputeMetrics` 失败计数 | 否 | 进程重启即丢；租约只保单副本 |

本服务**没有**应用级业务缓存，也不承接短期会话记忆（属 ASSIST 的 Redis，30 分钟 TTL）。

### 7.2 七张表的分布与分片矩阵

| 表 | 分组 | 分片方式 | 分片键 | 索引用途（索引名与字段细节见 `er.md` §7） |
|---|---|---|---|---|
| `profile` | 主数据 | 不分片 | — | 主键即账户（1:1 账户，不重新发号） |
| `profile_auth` | 主数据 | 不分片 | — | 唯一约束支撑「账户 × 数据源」幂等复用 |
| `profile_audit` | 主数据 | 不分片 | — | 主键 + 支撑本人审计倒序分页的索引 |
| `behavior_event` | 习惯 / 行为 | **按月分表** `behavior_event_YYYYMM` | `account_id` + `event_type` | 唯一约束支撑调用方幂等；索引支撑分片剪枝与聚合查询 |
| `behavior_daily_agg` | 习惯 / 行为 | **按月分表** `behavior_daily_agg_YYYYMM` | `account_id` + `event_type` | 唯一约束支撑同窗口覆盖；索引支撑滚动窗口读取 |
| `profile_habit` | 习惯 / 行为 | 不分片 | — | 唯一约束支撑重算覆盖；索引分别支撑可见性过滤与推荐排序 |
| `profile_habit_factor` | 习惯 / 行为 | 不分片 | — | 唯一约束支撑重算覆盖；索引支撑权重读取 |

**分片口径逐表确认（不得按经验推断）**：只有 `behavior_event` 与 `behavior_daily_agg` 按月分表；
`profile_habit` / `profile_habit_factor` 虽承载长期记忆，但**不分片**（`er.md` §5.2 记为「不分片主数据」）。
分组口径（主数据 3 + 习惯/行为 4）与分片口径不同，**分片结论一律以 `er.md` §5.2 为准**。

分表的三条硬结论：

1. **路由以业务时间字段为准**：`behavior_event` 按 `created_at`、`behavior_daily_agg` 按 `stat_date`
   的 UTC 年月路由，不依赖雪花 ID 内嵌时间戳。
2. **查询必须下推 `account_id`**：既做水平越权校验，也做分片剪枝；跨月读取逐月发查询后合并，
   禁止跨分片 JOIN / 聚合 / 事务。
3. **唯一键是「单表唯一」**：`uk_account_source_event` 只在一张月表内生效；跨月重复提交由应用层
   按同一 `created_at` 命中对应月表判断（同一事件号跨月重放属调用方错误，当前无全局兜底）。

### 7.3 事务边界

| 事务边界 | 覆盖操作 | 说明 |
|---|---|---|
| `ProfileDao.inTransaction` | 画像读 + 审计写；主动完善 + 开关 + 习惯联动 + 审计；关闭 / 删除 + 习惯联动 + 审计；授权补齐 + 切换 + 审计；内部读的画像 + 授权 | 一次 `SqlSession`、一次 `commit`；工作体抛异常即回滚 |
| `BehaviorEventDao.inTransaction` | 幂等点查 + 写事件 + upsert 日聚合 | 两张月表同事务；命中去重则不写 |
| `HabitRecomputeDao.inWriteTransaction` | 习惯与因素覆盖写 | 同一事务；失败分支不进入该事务 |
| 读用例（单表点查 / 分页） | 审计分页、窗口读取 | 每方法一个 session，`commit` 后关闭 |

原则：**审计与状态变更必须同事务**；**跨月表不做事务**；**不触库的请求不占连接**（会话在首次执行
语句时才取连接）。

### 7.4 Flyway 迁移脚本

| 脚本 | 用途 | 关键点 |
|---|---|---|
| `V1__profile_schema.sql` | 建 3 张主数据表：`profile` / `profile_auth` / `profile_audit` | 三表均不分片；`tags` / `sources` 以 JSON 字符串承载密文；审计只建 insert 路径所需索引 |
| `V2__profile_habit_schema.sql` | 建 4 张习惯 / 行为表 + 两张月表各 14 个月克隆（`202512`~`202701`） | 首月完整建表、其余 `CREATE TABLE ... LIKE`；文件头声明机器可读窗口 `SHARD_WINDOW=202512..202701`；习惯两表不分片 |

三条运维约束：

1. **已执行的迁移不可改**：Flyway 固化校验和，补月表只能新增版本（下一个版本号由后续变更占用）。
2. **本服务的迁移只含 DDL**：不建库、不建用户、不授权，因此**库层权限兜底尚未落地**（§13 D-07）。
3. **迁移失败即启动失败**：`spring.flyway.enabled=true`，启动期迁移失败不会被吞掉。

### 7.5 月表窗口与路由

- **窗口**：`202512`~`202701`（闭区间），两张月表各 14 张物理表，覆盖跨年边界 `202612 → 202701`。
- **窗口守卫**：写入前由 `MonthlyTableRoute.requireInWindow` 校验，窗口外返回 400 + 1003，
  **不静默路由到不存在的物理表**；跨月读取用 `monthsInWindow` 枚举窗口内年月，窗口外年月直接剔除。
- **窗口不会自动增长**：到期不补迁移，新事件写入会直接失败。这是**已知的时间炸弹**（§13 D-03）。
- **路由实现**：`_common` 的 `MonthlyShardingInterceptor` 两个实例分别注册 `behavior_event`
  （`createdAt`）与 `behavior_daily_agg`（`statDate`）；`MonthlyTableRoute` 是同口径的可单测纯函数。

### 7.6 删除、清理与归档

| 动作 | 当前实现 | 缺口 |
|---|---|---|
| 删除画像 / 清除习惯 | 软删 + `deleted_at` + `cleanup_deadline=+30 天`，习惯两表联动 | **没有到期清理执行器**，到期后数据仍在（D-06） |
| 审计保留 | `profile_audit` 只增不改，索引支撑 ≥6 个月留痕 | 没有 WORM / 哈希链，也没有归档任务（D-07） |
| 行为事件归档 | 设计为脱敏后入 ES、>12 月转冷存储 | **未实现**，月表到期后只靠窗口守卫拒绝新写入（D-08） |
| 习惯表归档 | 设计为全量留热表 | 与设计一致，无缺口 |

### 7.7 字段与索引的引用纪律

字段名、类型、默认值、枚举取值、索引名一律以 `er.md` §6 / §7 为准；本文只出现表名、分片键与索引的
**用途**。新增列 / 索引必须同 PR 更新 `er.md` 与 Flyway；禁止给 `profile.tags` / `profile.sources`
建 JSON 路径索引（整列密文，检索一律走 `account_id`）。

---

## 8. 横切机制

> 本章写跨用例的共性机制：鉴权、幂等、事务、加密脱敏、缓存与限流、R-07 合规、C8 决策边界、未成年
> 保护、审计。事务的**配置面**见 §7.3，本章只讲机制语义与边界。

### 8.1 鉴权与身份注入

- **网关是唯一鉴权点**：前端请求进 PROFILE 时不验签短 token，只信任网关注入的 `X-User-Id` /
  `X-User-Role` / `X-Request-Id`；生产网关会剥离客户端伪造的 `X-User-*`。
- **fail-closed**：缺 `X-User-Id` → 401 + 2001；账户号非十进制 → 400 + 1002；跨账号自检失败 →
  403 + 2002。不做「匿名查画像」的降级。
- **内部端点独立鉴权**：`InternalTokenFilter` 只守 `/profile/internal/*`（order 0，
  `DispatcherType.REQUEST`），期望值未配置也一律 401。
- **服务端间出向**：AICORE / CRED 复用 `PROFILE_INTERNAL_TOKEN`；调 CRED 时还**原样转发**调用方的
  `X-User-Id` / `X-User-Role`（`C-15`）。网关 `internal-paths` 是第二道防线。

### 8.2 幂等（六类落点，语义不同，不可混用）

| 类型 | 键 / 落点 | 重复时的行为 | 失败时的行为 |
|---|---|---|---|
| 画像建档 | 主键 `profile.account_id` + 建档后回读 | 复用原行，不新增 | 回读不到 → 5001 |
| 数据源授权 | `profile_auth.uk_account_source` | 复用原行；撤回沿用首次 `revoked_at`，不删行 | 并发撞唯一键 → 422 + 3008；审计仍每次追加 |
| 行为事件 | `behavior_event.uk_account_source_event` | 返回 `received=0, deduplicated=1`，不新增行、不累加计数 | **不返回 3008**；并发撞键同样收敛为去重结果 |
| 日聚合 | `behavior_daily_agg.uk_agg` | 同窗口覆盖原行，计数为累计值 | 不追加新行 |
| 习惯 / 因素 | `uk_account_habit` / `uk_account_factor` | 覆盖原行，行数不变；`DELETED` 不复活 | 写事务整体回滚 |
| 四权关闭 / 删除 | 状态幂等 + 期限不顺延 | 重复关闭仍 200；重复删除沿用首次期限，仍追加审计 | 审计失败整体失败 |

两层幂等的边界要说清：**请求幂等**（唯一键 / 去重）防重复提交；**业务幂等**（覆盖写、状态机终态）
防重复执行产生不同结果。行为事件把幂等放在 DB 层而不是 Redis，是为了避免「缓存去重成功、库写失败」
的双写不一致。

### 8.3 事务与连接

见 §7.3。补充三条纪律：

- 禁止在 `application` 层手写 `commit` / `rollback`——边界只在 DAO 方法一处，否则会出现部分提交。
- 禁止在 `domain` 层访问数据源（G-06 已机械拦截）。
- 新增跨表写必须走 `inTransaction`；直接调多个单表 DAO 方法等于多条自动提交，审计与状态会脱节。

### 8.4 加密、脱敏与日志

| 机制 | 落点 | 规则 |
|---|---|---|
| 字段加密 | `AesGcmCipher` + `EncryptedStringTypeHandler` | `profile.tags` / `profile.sources` 为 L1 高敏感，AES-256-GCM 整列密文；密钥经 `PROFILE_CRYPTO_KEY` 注入，缺失或非法**启动即失败**，拒绝降级为明文 |
| 权重明文 | `profile_habit.weight` / `profile_habit_factor.weight` | 只存权重 / 计数 / 证据指针、无自由文本，且权重须参与 SQL 排序（密文无法排序）；若 PIA 要求更严，可只加密 `evidence`（`er.md` §3 的既定口径） |
| 出口脱敏 | `ProfileViewAssembler` / 各 `*View` | 标签值空白归一；形如密文的值一律置 `null`，绝不回显密文；视图不含 `accountId`；习惯视图不输出 `status` / `deleted_at` / `cleanup_deadline` |
| 载荷脱敏 | `BehaviorEventService` | 落库前**重新组装** payload，只放事件类型 / 主题键 / 标的号 / 时间；DTO 无自由文本字段，未声明字段直接 400 + 1002 |
| 日志脱敏 | 各用例的 WARN / INFO | 只记账户号、事件号、失败原因、模式、窗口；不记内部 Token、密文、证据原文、会话内容 |
| 审计快照 | `profile_audit.snapshot` | **当前未写入**（只写 `action` / `detail`）；前后快照能力未落地（§13 D-07） |

### 8.5 缓存、限流与租约（缺口，不得虚构）

- **缓存**：本服务**没有**应用级缓存（无 Caffeine、无 Redis 结果缓存、无从库路由）。`er.md` 提到的
  「商铺画像快照 / Redis 读模型」是 M2 目标，未落地（§13 D-09）。
- **限流**：本服务**没有**接口级限流器。防刷与流量治理由网关的限流档位承担；本服务不自称有应用层限流。
- **租约**：Redis 在本服务的唯一用途是习惯重算租约，键形态 `profile:habit:recompute:<accountId>:<yyyyMMdd>`，
  `SET NX EX` + TTL（由 `profile.habit.lease-ttl-seconds` 决定，见 `E-42`）+ **校验持有者后释放**，只依赖 `SET NX EX`，不要求 `GETDEL`。
  未配 `PROFILE_REDIS_URI` 时退化进程内实现并打 WARN——**多副本会各跑一遍**，不是「等价于分布式租约」。
- 这三条在评审时的正确写法是「缺口 + 当前替代」，不是「已具备」。

### 8.6 R-07 画像合规与不杀熟（平台红线落地）

R-07 在本服务不是一句口号，而是可以被代码、结构与断言验证的约束。分四层写清。

**（1）画像标签与权重的用途边界**

| 用途 | 是否允许 | 约束落点 |
|---|---|---|
| 推荐排序的**叠加**权重（增权 / 降权 / 中性） | 允许 | 内部读只返回 `weights[]`；ASSIST 与 40/30/20/10 规则合成，叠加不替代 |
| 推荐理由的依据标注 | 允许（须可解释） | `evidence` 只给结构化摘要，不含原文与个人信息 |
| 信息流 / 使用引导的排序 | 允许 | 复用同一份授权过滤后的中性权重 |
| **定价、折扣、优惠、差别定价** | **禁止** | 库内 7 张表无**交易**金额列（`behavior_daily_agg.price_sum` 是行为侧浏览价汇总，定点小数、精度见 `er.md` §6.5，非交易金额）；画像 / 信息流 / 引导 / 习惯视图无 `price` / `amount` / `discount` 字段（`ProfileNoPricingFieldsTest` 结构断言） |
| 对外输出人格推断标签（如「价格敏感型」） | **禁止** | 只存「权重 + 样本量 + 可解释证据」，不建人格标签列、不放自由文本 |
| 未成年人行为 / 购买画像 | **禁止** | 采集侧与读路径守卫（§8.8；可信标识未接入是缺口，不是「允许」） |
| 数据出境 | **禁止** | 无出境链路；共享主库 + 内部直连 |

**（2）对外输出的最小必要字段**

- `GET /profile/me`：只返回脱敏标签、六类来源与授权状态、个性化开关、三项自述、更新时间；
  **不返回 `accountId`**，不返回密文原文。
- 内部读 GET：只返回未成年标识与年龄段两个字段；内部读 POST：只返回 `weights[]` + 开关 +
  这两个字段，**权重上限 20 条**，无值给 `null`（不编造 0 / 1）。
- 习惯四权：只返回习惯 / 因素的类型、主题键、权重、置信度、样本量、证据摘要；不返回生命周期列与账户号。
- 行为事件：只收账号 / 事件号 / 枚举 / 主题键 / 标的号 / 时间；**没有**任何自由文本字段，
  对话原文在本服务无落点。
- 审计：只返回动作、明细、时间与审计号。

**（3）合规约束落在哪一层**

| 层 | 约束 | 代码证据 |
|---|---|---|
| 采集侧 | 未授权 / 已撤回行为拒绝写入（3007）；载荷白名单 + 重组装；窗口守卫 | `BehaviorEventService` |
| 存储 | 标签与来源整列 AES-256-GCM；无交易金额列、无人格标签列 | `AesGcmCipher`；`er.md` §6 |
| 读路径 / 出向 | 授权过滤只有一份实现；只输出最小必要字段；出向不携带价格信号 | `ProfileViewAssembler` / `ProfileInternalService` |
| 开关 | 关闭 / 已删除 → 权重为空、仍 200 | `PersonalizationPolicy` + 投影层 |
| 批任务 | 关闭 / 删除的账户不进候选；非 `ACTIVE` 行不被覆盖 | `HabitRecomputeBatch` / `HabitRecomputeService` |
| 审计 / 删除 | 全留痕、只增不改、同事务；软删 + 30 天期限 | `ProfileAuditDao` / `HabitLinkage` |

**（4）降级也必须不杀熟**

推荐 / 画像不可用时的降级路径是「回退通用规则排序」，**不是**「按画像调整价格」：`personalized=false`
时权重为空、信息流返回角色通用内容；降级只改变排序来源，不改变任何价格口径。价格由 PROD 的定价
口径唯一提供，本服务没有价格字段可以影响它。

**与 R-06 的边界**：R-06 管**对话原文**；习惯与因素属 J-07 画像类数据，按 R-07 执行，不在 R-06 管辖内。
本服务不存原文（载荷与日聚合脱敏、证据只存摘要），两条红线不冲突。

### 8.7 C8「AI 只标记不决策」

本服务适用 C8，落地方式是**把 AI 的产出限制在「结论 / 线索」层**：

| 场景 | AI / 外部算法产出 | 本服务做什么 | 不做什么 |
|---|---|---|---|
| 习惯与购买影响因素 | AICORE 计算权重、置信度、证据 | 原样落库、覆盖写、按 `ACTIVE` 过滤后输出 | 不本地算权重、不用默认值伪造、不据此定价 |
| 商铺画像风险档 | CRED 信用分 | 按阈值派生 `HIGH` / `MEDIUM` / `LOW` / `UNKNOWN` | 不自行算分、不默认 `LOW`、不自动执法；只给线索 |
| 推荐排序 | ASSIST 合成排序 | 只给权重与证据 | 不替 ASSIST 决策、不改变规则排序的相对次序（权重 1 = 中性） |

判断口径：**AI 只能标记（权重、风险档、证据），决策（定价、执法、赔付、排序最终结果）不在本服务**。
任何「让 PROFILE 根据画像直接改价 / 封禁 / 自动处置」的需求都应被拒绝，而不是排期。

### 8.8 未成年人保护的代码落点与当前缺口

**已存在的守卫**（不是口号）：

- `MinorStatusPort` 在习惯四权读路径上：返回 `true` 时习惯与因素列表为空且不报错；
- `ProfileFeedService.personalizationAllowed`：`minorFlag=true` 时关闭个性化，无论有没有权重；
- `BehaviorEventService` 预留 `3010` 采集侧拦截分支。

**当前缺口（必须如实说）**：

- `MinorStatusPort` 的装配是**恒 `false`** 的默认实现，启动时打一条 INFO 声明「未成年人闸门当前不可用」；
  身份域（ACC）没有出生日期 / 监护关系，本服务不臆造年龄。
- 事件写入的 `3010` **尚未启用**：拿不到可信标识，代码注释明确「待身份域提供后启用」。
- 因此当前的真实保护是「不为任何账户建可识别未成年画像」这一结构性约束（没有年龄字段、没有年龄推断），
  而不是「已识别未成年人并拦截」。这条能力缺口见 §13 D-04，不得写成已具备。

### 8.9 审计与可出证

- **写入点**：查看 / 修改 / 授权 / 关闭 / 删除五类动作，四权与授权用例各写一条；内部读与信息流
  **不写**审计（避免高频推荐把审计表写爆）。
- **事务性与只增不改**：审计与状态变更同事务，审计失败整体失败；`ProfileAuditDao` 只有
  insert / selectPage / count，没有 UPDATE / DELETE 方法。
- **可见性**：仅本人可见，分页倒序（`created_at DESC`，同刻用 `audit_id DESC` 稳定）。
- **存证强度不足**：没有 WORM / 哈希链，库层也没有回收 UPDATE / DELETE 权限（迁移只含 DDL），
  `snapshot` 列未写入。按 `er.md` 的「≥6 个月 + WORM/哈希链」目标，这几项都是缺口（§13 D-07）。

---

## 9. 非功能与容量

### 9.1 目标口径（引用，不复述数字）

- 平台通用基线与本服务专项要求见 `services/profile/docs/README.md` §4.1 / §4.2；其中本服务可用性
  等级为 **L2**，推荐 / 画像不可用 → 回退通用规则排序。
- 基线数字（构建、测试规模、覆盖率等）见 `BASELINE.md`；本文不搬数字。
- 端口与环境变量的权威取值见 `docs/联调口径/env.md`（本服务 `E-32`~`E-42`）。

### 9.2 实测结论：待补充

仓库内没有 `profile` 的压测报告或线上实测记录（吞吐、P95/P99、连接池水位、AICORE 耗时、日批时长
均无），故按 14 号规范 §五 第 6 条写「待补充」，不填估计值。`BASELINE.md` 的 profile 真实库执行记录
（`PROFILE_IT_MYSQL=true`，只覆盖 V1 三表主数据读写）是功能验证，不是性能结论。

### 9.3 容量结论

| 维度 | 结论 | 依据 |
|---|---|---|
| 水平扩展 | 进程无状态，可多实例；**多副本必须配 Redis 租约**，否则重算会重复跑 | §2.1、§8.5 |
| 月表窗口 | 两张月表各 14 个月（`202512`~`202701`）；窗口不自动增长，到期需补迁移 | §7.5 |
| 行为数据量 | 日聚合把习惯计算的搬运量按「账户 × 日 × 类型 × 品类」收敛；具体倍率与日均量以 `er.md` 与基线文档为准，本文不搬 | `er.md` §2 |
| 习惯行数 | 1 账户习惯 ≤ 数十行、因素 ≤ 十行；全量留热表，不做冷归档 | §7.6 |
| 权重响应 | 上限 20 条、按权重降序；截断先砍最小权重 | §5.7 |
| 分页 | 审计与信息流在**取页前**夹紧到平台上限，不先超量再截断 | §5.7 |
| 连接占用 | 不触库的请求不占连接；触库请求按会话各占一条 | §7.3 |

### 9.4 超时、重试与幂等预算

| 环节 | 超时 | 重试策略 |
|---|---|---|
| 网关 → 本服务 | 网关路由档位（`E-31` 的 profile 路由超时） | 网关侧决定；本服务不感知 |
| 本服务 → AICORE | 连接与读超时同值，见 `E-38` | **不自动重试**：失败保留上一版，下一轮批任务自然重试 |
| 本服务 → CRED | 连接与读超时固定同值，见 `E-37` | 不重试；失败映射 5002，由调用方决定是否重试 |
| 本服务 → MySQL | Spring Boot 默认连接池与驱动超时（未显式调参） | 不自动重试写操作；由调用方凭业务幂等重试 |
| 习惯重算租约 | TTL 见 `E-42` | 抢不到即跳过；释放前校验持有者 |
| 内部读 / 事件写 | 无额外超时包装 | 调用方超时；事件写幂等可安全重试 |

原则：**能安全重试的只有带幂等键的写操作**（行为事件）；习惯重算失败不重试、不伪造结论；商铺画像
依赖失败不伪装成 404。

### 9.5 可用性与容灾

- L2 目标与容灾口径（同城双活 + 异地灾备、RPO/RTO）见 `README.md` §4；本文不重复。
- 本服务侧的单点风险按影响排序：MySQL（画像与长期记忆不可用）> 网关（身份头来源）> AICORE（仅习惯
  重算停摆）> CRED（仅商铺画像）。
- 降级策略是「**退化到通用规则**」而不是「降级到不安全实现」：画像 / 习惯不可用时推荐回退通用排序，
  但**不因降级做差异化定价**（C7 不杀熟不变）。
- 习惯结论丢失的最坏后果 = 推荐退化为通用规则，属可接受降级，不单独提级。

---

## 10. 配置与部署

### 10.1 配置项（键名 + 语义，取值回指唯一出处）

| 配置键 | 环境变量 | 语义 | 缺省语义 |
|---|---|---|---|
| `server.port` | `SERVER_PORT` | 监听端口 | 见 `E-32` |
| `spring.datasource.url` / `username` / `password` | `PROFILE_DB_URL` / `PROFILE_DB_USER` / `PROFILE_DB_PASSWORD` | 真实数据源；**空 = 启动期迁移失败** | 空（`E-33`） |
| `spring.flyway.enabled` / `locations` / `baseline-on-migrate` | — | 迁移开关、脚本位置、非空 schema 兼容 | 开启；`classpath:db/migration`；baseline 版本 0 |
| `profile.internal-token` | `PROFILE_INTERNAL_TOKEN` | 内部接口 `X-Internal-Token`；同时用于出向 AICORE / CRED | 空 → 内部接口全部 401（`E-35`） |
| `profile.crypto-key` | `PROFILE_CRYPTO_KEY` | 画像标签 AES-256-GCM 密钥（32 字节 Base64） | 空 → **启动失败**（`E-34`） |
| `profile.habit.enabled` | `PROFILE_HABIT_ENABLED` | 习惯重算调度总开关 | 见 `E-41`（缺省开启） |
| `profile.habit.daily-cron` / `weekly-cron` / `zone` | `PROFILE_HABIT_DAILY_CRON` / `PROFILE_HABIT_WEEKLY_CRON` / `PROFILE_HABIT_ZONE` | 两档 cron 与时区（Spring 六段式） | 见 `E-41` |
| `profile.habit.window-days` / `min-sample-count` | `PROFILE_HABIT_WINDOW_DAYS` / `PROFILE_HABIT_MIN_SAMPLE_COUNT` | 滚动窗口与最小样本，随请求下发给 AICORE | 见 `E-42` |
| `profile.habit.lease-ttl-seconds` / `lease-key-prefix` | `PROFILE_HABIT_LEASE_TTL_SECONDS` / — | 租约 TTL 与键前缀 | 见 `E-42` |
| `profile.habit.incremental-lookback-days` | `PROFILE_HABIT_INCREMENTAL_LOOKBACK_DAYS` | 每日增量候选回看天数 | 见 `E-42` |
| `PROFILE_CRED_BASE_URL` | 同名 | CRED 基址 | 见 `E-37` |
| `PROFILE_AICORE_BASE_URL` / `PROFILE_AICORE_READ_TIMEOUT_MS` | 同名 | AICORE 基址与读 / 连超时 | 见 `E-38` |
| `PROFILE_REDIS_URI` | 同名 | 租约存储；空 = 进程内兜底 | 空（生产多副本必填，`E-39`） |
| `PROFILE_INSTANCE_ID` | 同名 | 租约持有者标识；多副本必须唯一 | 见 `E-40` |

环境变量的完整语义、取值示例与校验命令见 `docs/联调口径/env.md`；本文只维护「键 → 作用 → 缺省语义」，
不复制取值。

### 10.2 启动组合矩阵

| `PROFILE_DB_URL` | `PROFILE_CRYPTO_KEY` | `PROFILE_REDIS_URI` | 启动结果 | 适用 |
|---|---|---|---|---|
| 空 | 任意 | 任意 | **启动失败**：Flyway 迁移取连接失败（不静默退化） | — |
| 非空 | 空 / 非法 | 任意 | **启动失败**：加密装配抛异常，拒绝标签降级为明文 | — |
| 非空 | 合法 | 空 | 启动；租约进程内 + WARN（**仅单副本**） | 本地开发、单测、单副本演练 |
| 非空 | 合法 | 非空 | 启动；租约 Redis（多副本安全） | 生产、压测 |
| 任意 | 任意 | 任意，但 `PROFILE_INTERNAL_TOKEN` 空 | 启动；**内部接口全部 401**（fail-closed） | 仅本地调试前端接口 |

`profile.habit.enabled=false` 只关闭调度，不改变上面任何一行；数据源与密钥没有「先上线再说」的
宽松组合。

### 10.3 启动依赖与顺序

1. 配置绑定（`ProfileProperties` / `ProfileHabitProperties`）→ 非法绑定值在 Bean 之前失败。
2. 加密装配：密钥缺失或非 32 字节 Base64 → 启动失败。
3. 数据源 + Flyway：迁移失败即启动失败；MyBatis 工厂构建期**不取连接**（首次执行语句才取）。
4. 习惯重算装配：有 Redis → Redis 租约；无 → 进程内租约 + WARN；随后注册两档 `@Scheduled`。
5. 内部 Token 过滤器注册（order 0）→ Web 容器起监听 → `/health` 可访问。

### 10.4 部署形态

- **构建产物**：`spring-boot-maven-plugin` 已配置 `mainClass`，可产出可执行 Spring Boot jar；
  仓库内**没有**本服务的 Dockerfile / `deploy/` 目录，部署件形态**待补充**（§13 D-11）。
- **健康检查**：`/health` 端点（`GET`）返回 `Envelope<HealthView>`，不触库、不校验身份，可用于存活探针；
  它**不是**就绪探针（不检查数据库 / AICORE）。
- **配置注入**：数据源、密钥、内部 Token 全部走环境变量（生产经 KMS / 部署方注入），不 baked 进镜像。
- **网关侧**：profile 路由的转发目标、超时与熔断档位在网关配置与 `E-31` 登记，属网关责任；
  本服务只保证内部路径不被前端触达（网关 `internal-paths` + 服务侧 Token 双防线）。
- **多副本红线**：必须配 `PROFILE_REDIS_URI` 且 `PROFILE_INSTANCE_ID` 互不相同，否则重算会重复跑；
  配了 Redis 却复用同一实例标识，会让「后到者跳过」误判。

### 10.5 本地运行

起 MySQL 8 并让 Flyway 执行 V1 / V2；注入数据源三项、`PROFILE_CRYPTO_KEY`（32 字节 Base64）与
`PROFILE_INTERNAL_TOKEN`（不注入密钥会启动失败，这是预期行为）；不配 `PROFILE_REDIS_URI` 可跑通
全部前端接口。真实库集成测试需置 `PROFILE_IT_MYSQL=true`。命令细节见
`docs/standards/06-环境搭建与本地运行.md` 与 `services/profile/.env.example`。

---

## 11. 可观测与运维

### 11.1 指标：缺失（如实登记）

`profile` **未引入** actuator、micrometer 或任何指标注册表（`pom.xml` 无相关依赖）。因此：

- **没有** `/actuator/*` 端点，没有 Prometheus 指标，没有 Grafana 面板，没有告警规则。
- 本文**不描述**任何面板名、指标名、告警阈值或截图——它们不存在。
- 网关是唯一引入 actuator 与 micrometer 的服务；本服务的可观测性目前全部落在日志与 traceId 上。
- 唯一的「计数器」是 `HabitRecomputeMetrics`：进程内按失败原因分组累加，**不对外暴露**、不落盘，
  只在同进程内可读（主要供测试断言与调度日志）。它不是指标系统，不能替代 Prometheus。

这条是能力缺口，已登记为 §13 D-01：没有指标意味着「AICORE 失败率」「事件去重率」「租约竞争次数」
「画像删除清理到期量」这些本该告警的信号，现在只能事后翻日志。

### 11.2 日志：当前唯一的一等公民

| 维度 | 现状 |
|---|---|
| 框架 | SLF4J + Spring Boot 默认 Logback，按类名 logger 输出 |
| 关键事件 | 事件写被拒（WARN，带原因）；重算失败（WARN，带账户 / 模式 / 原因）；批次汇总（INFO）；租约竞争（INFO）；未配 Redis（WARN）；未成年端口默认实现（INFO）；错误映射（4xx WARN / 5xx ERROR） |
| 字段纪律 | 只记账户号、事件号、模式、窗口、失败原因；不记内部 Token、密文、证据原文、对话内容 |
| 审计 | **不在日志里**：审计落 `profile_audit` 表，按本人查询；没有独立的审计 logger |
| 启动告警 | 未配 Redis 一条 WARN；未成年端口默认实现一条 INFO；没有「测试模式」类开关 |

### 11.3 traceId 透传

- **生成职责唯一归网关**；本服务只读取请求头 `X-Request-Id`，缺失或非法时返回空串，**不自行生成**
  （两个生成点会产生「谁先生效」的歧义，破坏全链路串链）。
- 每个成功响应的 `Envelope` 与每个错误信封都回填该 traceId；内部 Token 过滤器的 401 信封同样回填。
- 本服务内部不新建 traceId，也不改写它。

### 11.4 人工排障路径（当前唯一可行的路径）

1. **看响应信封**：业务码 + traceId。2001 看身份头 / 内部 Token；2002 看越权参数；3007 看行为授权；
   1003 看月表窗口或数据源枚举；5001 看库与 JSON 列；5002 看 CRED。
2. **拿 traceId 去网关 access log**：确认请求是否到达本服务、是否被网关拦下（鉴权 / 限流 / 路由 /
   `internal-paths` 的 404）。
3. **在本服务日志里按 traceId 或账户号检索**：定位到具体用例与失败分支。
4. **库侧 / Redis 侧核对**：月表是否存在（窗口内、名字 `_YYYYMM` 对得上）、`profile_audit` 是否有
   对应动作、习惯行是否 `ACTIVE`；重算类问题看 `profile:habit:recompute:<accountId>:<yyyyMMdd>`
   是否存在与 TTL，未配 Redis 则走进程内租约。
5. **出向核对**：AICORE / CRED 的 base URL 与内部 Token 是否与对端一致；不一致表现为 401 或 5002，
   而不是「数据为空」。

### 11.5 告警与仪表盘：无

没有告警通道、没有仪表盘、没有 SLO 看板；替代是「人盯日志 + 真实库集成测试 + 批次汇总日志」，
与 §11.1 同源，不重复登记债务。

### 11.6 运维动作清单

| 场景 | 动作 | 风险提示 |
|---|---|---|
| 月表窗口将到期 | 新增迁移，按 `CREATE TABLE ... LIKE` 补后续月表，并同步窗口常量与 schema 测试 | 漏补 → 新事件写入 400 + 1003 |
| AICORE / CRED 不可用 | 看批任务失败日志与内置计数；CRED 故障按 5002 暴露给前端 | 失败期间上一版结论保留；不伪造分数 |
| Redis 故障 / 未配置 | 租约退化进程内；多副本期间可能重复重算 | 结论覆盖写幂等，不产生重复行，但会放大 AICORE 调用量 |
| 密钥轮换 | 同批更新 `PROFILE_CRYPTO_KEY` 与已有密文的可解密性 | 换密钥前必须先做密文重加密迁移 |
| 迁移失败 | 修复 DDL 或连接后重启；**不要跳过迁移** | 跳过会留下半套表 |

---

## 12. 测试与验收

> 本服务**没有** `test-plan.md`。本章以 `services/profile/src/test/` 的实际分层与类名为输入，
> 只写「覆盖了什么 / 没覆盖什么」的结论，**不写用例数**，规模以测试报告与 `BASELINE.md` 为准。

### 12.1 分层

纯规则（`domain/support`）、应用用例（`application/profile`）、控制器 / 契约（`controller`）、
仓储与 SQL（`repository`，含真实 MySQL 条件测试）、Schema（`schema`）、基础设施（`infrastructure`，
含加密、租约、出向客户端）六层各有对应测试；具体类名不再逐一列举。

### 12.2 覆盖范围结论

| 范围 | 覆盖 | 缺口 |
|---|---|---|
| 画像四权与审计同事务 | 是（含「审计失败整体失败」分支） | 无真实库并发审计用例 |
| 授权撤回后的读路径过滤 | 是（读 / 内部读 / 信息流复用同一装配） | 无跨服务联调断言 |
| 习惯重算 | 是（租约、无数据、失败保留、非 `ACTIVE` 不覆盖、样本不足不写） | 无真实 AICORE 端到端；无多副本租约演练 |
| 行为事件 | 是（去重、未授权拒绝、白名单、窗口守卫、聚合 upsert） | 无真实生产方联调 |
| 加密与脱敏 | 是（加解密往返、密文不回显、日志不落敏感值） | 密钥轮换迁移未覆盖 |
| 商铺画像 | 是（404 / 超时 / 信用分缺失 / 商户号格式） | 无真实 CRED 联调；无 M2 聚合读模型 |
| 真实库 | 主数据三表 insert / select（条件开启） | 月表与习惯两表的真实库用例未覆盖 |

### 12.3 验收命令

```powershell
mvn -f services/profile/pom.xml verify -nsu
node scripts/check-java-layering.mjs --service profile
node scripts/check-service-tech-docs.mjs
```

预期：`mvn verify` 全绿（用例规模见 `BASELINE.md` / 测试报告）；分层校验 exit 0 且
`violations=0 exempted=0 baselineEntries=0`；技术文档门禁在登记表置「已交付」后必须 PASS（附录 B）。
真实库集成测试需额外置 `PROFILE_IT_MYSQL=true` 并准备本机 MySQL。

### 12.4 未覆盖项（登记，不当作已覆盖）

- **性能**：无压测（§9.2）。
- **多副本 + 真实 Redis 的租约并发**：只有单进程语义的用例，没有跨进程演练。
- **AICORE 端到端**：只按契约桩响应断言失败分类，没有真实计算链路。
- **真实事件生产方**：PROD / TRADE 尚未接内部事件写（§13 D-05）。
- **到期清理 / WORM / 归档**：能力未实现，因此没有对应测试（D-06~D-08）。
- **未成年可信标识**：端口恒 `false`，`3010` 分支未启用（D-04）。

---

## 13. 技术债与演进

### 13.1 债务表

| # | 缺口 | 影响 | 去向 |
|---|---|---|---|
| D-01 | 无指标 / 无告警（未引入 actuator、micrometer） | 失败率、去重率、租约竞争无法观测 | 引入指标栈或平台侧采集 |
| D-02 | 无限流器、无应用级缓存、无从库路由 | 防刷靠网关；商铺画像每次实时读 CRED | 与网关限流档位对齐后评估 |
| D-03 | 月表窗口 `202701` 到期，需人工补迁移 | 漏补 → 新事件写入 400 + 1003 | 到期前补迁移 + 同步窗口常量与测试 |
| D-04 | 未成年标识不可信（端口恒 `false`、`3010` 未启用） | 只能靠「不建年龄字段 / 不推断」的结构性约束 | 身份域提供标识后替换端口并启用 `3010` |
| D-05 | 无真实行为事件生产方 | 重算输入只靠演示种子（P-29 未闭环） | PROD / TRADE 接入或改 MQ 消费 |
| D-06 | 30 天清理只写期限，没有执行器 | 数据实际长期保留，与 R-07 承诺不符 | 增加到期清理任务 |
| D-07 | 审计存证不足（无 WORM / 哈希链 / 库权限 / 快照） | 高权限可改写，出证强度不足 | 补库权限 + 哈希链 + 快照 |
| D-08 | 行为事件冷热归档（ES / OSS）未实现 | 月表到期后无历史检索通道 | 随数据量落地归档管道 |
| D-09 | 商铺画像为实时只读简化版（无五类特征聚合读模型 / 缓存；卫生 / 溯源无源；申诉未接） | M2 分级监管消费与申诉体验不完整 | M2 聚合读模型 + 复用 A-07 / D-03 |
| D-10 | M2 购买样本未接入（`sampleSource` 只有 `BEHAVIOR`） | 浏览低价可能被误当真实购买习惯 | TRADE 接入后升 `PURCHASE` / `MIXED` |
| D-11 | 部署件缺失（无 Dockerfile / `deploy/`） | 部署形态无法自证 | 随部署基线补齐 |
| D-12 | 文档缺口（无 design / test-plan / deployment / pojo） | 对象位、测试范围、部署细节只能回指代码 | 需要时按 14 号规范补，不与本文合并 |
| D-13 | 兼容字段 `account_id` 长期存在 | 两套入参名增加契约与调用方负担 | `C-14` 兼容期结束后移除 |
| D-14 | 未配 Redis 时租约退化进程内 | 多副本重复重算，放大 AICORE 调用量 | 生产强制配 Redis + 唯一实例标识 |

### 13.2 未交付 operation：无

契约内每条 operation 都有控制器落点（§6.2），本期差额为 0，因此没有「未交付接口」条目。
能力层面的不完整（商铺画像 M2 简化版、未成年守卫、清理执行器）登记在 §13.1 与 §8.8，不伪装成
「未交付接口」，也不把「契约有、能力弱」写成「已完整」。

### 13.3 不建议做的事

| 想法 | 为什么不做 |
|---|---|
| 给画像加人格推断标签（「价格敏感型」等） | 违反 R-07 最小化与可解释；只存权重 + 样本量 + 证据 |
| 把画像 / 习惯权重接进定价或优惠 | 直接违反 R-07 / C7 不杀熟；价格唯一来源是 PROD |
| 给画像 / 信息流视图加 `price` / `amount` / `discount` 字段 | 结构断言会失败；这是「画像不进定价链路」的接口层保证 |
| 前端直连 `/profile/internal/**`，或在控制器里直接查库 / 判授权 | 绕过服务端间鉴权与 G-04；越权与授权过滤必须在一处 |
| 用本地默认值伪造习惯结论，或为「先上线」把密钥 / 数据源做成可空启动 | 违反 C8 与「失败保留上一版」；标签会退化明文、迁移会半套 |
| 在本文写性能数字「让文档好看」 | 无实测即估计值，评审必返工（14 号规范 §五 第 6 条） |

---

## 附录

### 附录 A 术语

| 术语 | 含义 |
|---|---|
| 画像（Profile） | 标签快照 + 来源授权快照 + 主动完善 + 个性化开关的载体，1:1 账户 |
| 四权 | 查看 / 修改 / 关闭个性化 / 删除；画像与习惯都适用 |
| 六类来源 | 实名 / 履历 / 行为 / 评论 / 购买 / 主动完善；仅履历 / 行为 / 评论可撤回 |
| 长期记忆 | 习惯结论与购买影响因素；唯一权威存储在本服务，AICORE 只算不存 |
| 三源权重 | `PROFILE_TAG`（画像标签）/ `HABIT`（习惯）/ `HABIT_FACTOR`（因素）；不合并、同源同码只留最大 |
| 覆盖写 | 按唯一键 upsert：同账户重算多次行数不变，不保留多版本 |
| 租约 | 「账户 + 运行日」维度的执行权，Redis `SET NX EX` 或进程内兜底 |
| 月表窗口 | 两张月表已建的物理表月份区间（`202512`~`202701`），窗口外明确失败 |
| 不杀熟 | 价格不因画像差异化；画像与习惯权重只进排序、不进定价 |
| C8 | 「AI 只标记不决策」：算法只产出权重 / 风险档 / 线索，不做定价与执法决策 |

### 附录 B 自检命令

| 校验目的 | 命令 | 预期结果 |
|---|---|---|
| 章节完整性 + 裁剪标记 + 路径可解析 | `node scripts/check-service-tech-docs.mjs` | exit 0；登记表置「已交付」后必须 PASS（该条件已成立）；输出含 `profile(进程型): 章节 15/15 · 自检命令 5/5 · 路径引用 23/23` |
| 同上，机器可读明细 | `node scripts/check-service-tech-docs.mjs --json` | exit 0；JSON 顶层 `problems` 为空即通过（该输出**没有** `violations` 字段；`summary.delivered=10`、`summary.undeliveredServices=[]`） |
| `E-`/`P-`/`C-` 编号有效性（全仓 `.md` 扫描） | `node scripts/check-doc-consistency.mjs` | exit 0；PASS 计数含本文件 |
| 契约与文档状态一致性 | `node scripts/check-doc-contract-status.mjs` | exit 0 |
| 契约 ↔ 产物漂移（只报告） | `node scripts/check-contract-drift.mjs --report` | exit 0；已知落后项逐条打印 |
| Java 分层（G-01…G-18） | `node scripts/check-java-layering.mjs --service profile` | exit 0；`LAYERING_CHECK ... violations=0 exempted=0 baselineEntries=0` |
| 服务构建与测试 | `mvn -f services/profile/pom.xml verify -nsu` | BUILD SUCCESS |
| 真实库集成测试（可选） | `$env:PROFILE_IT_MYSQL='true'; mvn -f services/profile/pom.xml test -nsu` | 需本机 3307 已执行 V1 / V2；条件不满足时该类用例跳过，不算通过 |

抽查本文是否违反禁止事项（四条都应为 0 命中）：

```powershell
# 不得出现版本号字面量（通用三段式，不写死任何具体版本）。
# 排除 `#### x.y.z` 小节标题与 `§x.y.z` 引用后应为 0。
(Select-String -Path 'services/profile/docs/tech.md' -Pattern '(?<!§)(?<!#### )v?\d+\.\d+\.\d+').Count
(Select-String -Path 'services/profile/docs/tech.md' -Pattern '共\s*\d+\s*个\s*operation').Count
(Select-String -Path 'services/profile/docs/tech.md' -Pattern '^\|\s*字段名\s*\|').Count
# 字段类型字面量（varchar / char / decimal / int 等类型名后紧跟括号）：应为 0。
(Select-String -Path 'services/profile/docs/tech.md' -Pattern '(?i)\b(varchar|char|decimal|numeric|bigint|int|smallint|datetime|timestamp|text|blob)\s*\(').Count
```

结构自检（应为 15 个 H2、`不杀熟` 命中 > 0）：

```powershell
(Select-String -Path 'services/profile/docs/tech.md' -Pattern '^## ').Count
(Select-String -Path 'services/profile/docs/tech.md' -Pattern '不杀熟').Count
```

#### 人工核对（契约与库表一致性）

| 核对对象 | 对照文件 | 判定标准 |
|---|---|---|
| 表数量与表名 | `services/profile/docs/er.md` 实体清单 | 逐表一一对应，无增无减 |
| 分片键与分表策略 | `services/profile/docs/er.md` 的分库分表方案节 | 分片键与「哪些表按月」结论一致 |
| 事务边界与幂等键 | `services/profile/docs/er.md` 的关键设计约定节 + 本文件对应章 | 表述互相引用且无矛盾 |

本类核对**无机械脚本**（全仓不存在 `er.md` ↔ `tech.md` 校验器），由评审按上表人工比对；不得编造脚本命令。

### 附录 C 文档维护约定

1. 本文与唯一出处表是单向依赖：正文只引用，不定义事实。契约增删 operation → 同 PR 更新 §6.2 台账；
   交付状态变化（例如商铺画像从简化版转完整版）→ 同 PR 改 §6.3 与 §13 债务表。
2. Flyway 新增迁移 / 月表窗口变化 → 同 PR 更新 §7.4、§7.5 与 D-03；数据源与密钥组合变化 → 同 PR
   更新 §10.2；分层豁免变化 → 同 PR 更新 §3.4（数字必须与脚本输出一致）。
3. 新增指标或告警 → 同 PR 删除 §11.1 的「缺失」结论并补实际能力，不得提前写「已具备」；
   章名如需变更：按 14 号规范 §九，同批改规范、门禁常量与本文 H2，缺一处即假绿。

### 附录 D 本文与规范条款的对应

| 14 号规范条款 | 本文落点 |
|---|---|
| §二 14 章 + 附录 | 全文（`## 0` ~ `## 13` + `## 附录`） |
| §三 有库 Java 全章 | 无裁剪章节；§3 写六包落点，§4 写领域概念与不变量，§7 写存储结论 |
| §四 裁剪说明格式 | 不适用（无裁剪），§0.1 已声明「无裁剪」 |
| §五 禁止事项 | 全文不写版本号 / operation 总数 / 用例数 / 字段类型；§9.2 无实测写「待补充」；§11 不描述不存在的面板与告警 |
| §六 唯一出处表 | §0.2（六行逐字） |
| §七 自检口径 | 附录 B（章节完整性 / 编号有效性 / 契约与库表一致性三类） |
| §八 门禁判红口径 | 附录 B 第一行命令 + §0.1 服务码一致性 |
| §九 改章节名同批更新 | 附录 C 第 6 条 |