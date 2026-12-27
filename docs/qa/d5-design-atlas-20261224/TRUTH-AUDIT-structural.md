# D5 设计图集 · 结构类图真实性核对（TRUTH-AUDIT · structural）

- 单号：W218（派单人：软件公司-产品经理；用户 2026-12-24 18:5x 反馈「这些图到底是不是本项目的图、有没有错误」）
- 核对时间：2026-12-24 18:58 – 19:5x（每图 15 分钟上限口径执行，见各图「耗时」）
- 范围：6 张结构类图（用例 / 类 / 组件 / 部署 / ER / 网关过滤器链），**逐节点、逐连线，不抽样**
- 方法：读图内 `data-source`（文件:行号）→ 打开真实文件读该行原文 → 判定该处内容是否支持该节点/连线；网关过滤器链图无 `data-source`，改按正文逐条对 `services/gateway/docs/tech.md` 与代码核
- 环境纪律：全程只读 + python 解析；未起容器栈、未重启服务、未构建镜像、未开微信开发者工具；实测内存 18:59 `FREE 3.87 GiB / TOTAL 16.00 GiB`（低于 4 GB 线，符合 `docs/standards/16` 只读口径）
- 不评价可读性（归 `READABILITY.md`）；本文件不含「已人工核对」「已通过评审」类结论词

## 判定口径

| 判定 | 含义 |
|---|---|
| **错误** | 图里有、代码/DDL/配置里没有；或行号指向别的事；或名字/端口/表名写错；或基数/线型画反 |
| **表述不准** | 出处真实存在但不足以支撑图上这句话（含：指到注释、出处缺、口径偏宽/偏窄） |
| **无问题** | 该条 source 原文确实支持该节点/连线 |

条目统计口径：图内每个带 `data-source` 的元素（节点框、连线、注记卡、图例卡）记 1 项。

## 总表

| # | 图文件 | 条目数 | 已核 | 错误 | 表述不准 | 结论 |
|---|---|---|---|---|---|---|
| 1 | `docs/diagrams/uml/use-case.html` | 69 | 69 | 0 | 2 | 有 2 处表述不准 |
| 2 | `docs/diagrams/uml/class-domain.html` | 34 | 34 | 0 | 2（另 2 项观察） | 有 2 处表述不准 |
| 3 | `docs/diagrams/architecture/components.html` | 42 | 42 | 0 | 1 | 有 1 处表述不准 |
| 4 | `docs/diagrams/architecture/deployment.html` | 27 | 27 | 0 | 2 | 有 2 处表述不准 |
| 5 | `docs/diagrams/uml/er-cred.html` | 36 | 36 | 0 | 2 | 有 2 处表述不准 |
| 6 | `docs/diagrams/architecture/gateway-filter-chain.html` | 0（无 data-source） | 正文 6 组逐条 | 0 | 1 | 有 1 处表述不准；0 条 data-source |
| — | **合计** | **208** | **208** | **0** | **10（另 2 项观察）** | 6 张图均有产出，无「画了不存在的东西」类错误 |

**一句话结论**：6 张结构类图都是本项目的图——208 条 data-source 逐条打开真实文件核对，**没有一条指向不存在的服务、表、字段、路由或容器**；10 处问题全部是「出处/口径不足以支撑图上那句话」，不是「画错」。唯一例外是第 6 张（网关过滤器链）**没有任何 data-source**，只能按正文核。

## 4 类错误的实测计数

| 类别 | 命中数 | 说明 |
|---|---|---|
| a) 画了不存在的东西 | 0 | 208 条 source 均命中真实文件行；图内出现的服务名、表名、路由、端口全部可查 |
| b) 出处对不上 | 3 | use-case 023（落点出处指错）、class-domain 032（指向纯注释段）、er-cred 001-003（出处为图集清单元数据而非事实源） |
| c) 名字写错 | 0 | 表名 `merchant` / `merchant_archive` / `certificate` / `credit_score` / `redblack`（无下划线）、服务名 `acc/aicore/cred/prod/trade/delivery/profile/assist/gateway`、端口 8080/8081/8082/8083/8084/8085/8086/8087/8088 全部与实际一致 |
| d) 关系画错 | 0（2 处基数偏宽 = 表述不准） | class-domain ⑥ Merchant↔Account 画 1:0..1 实为 1:1；③ TradeReview 0..* 实为至多 2 条 |

---

# 1. 用例图 `docs/diagrams/uml/use-case.html`

- 耗时：约 40 分钟（分两轮，超出 15 分钟上限，已记）
- 条目构成（69）：系统边界 1 + 六方参与者 6 + 参与者↔用例关联边 20 + 业务用例 14 + 「用例→微服务」调用边 19 + 微服务 9

## 已核明细

| 组 | 条目 | 实测出处 | 判定 |
|---|---|---|---|
| 系统边界 | 001 | `apps/miniprogram/src/pages.json:2` `"pages": [` | 无问题 |
| 六方参与者 | 002-007 | `services/acc/src/main/java/com/msz/acc/domain/model/Role.java:7-12`：CONSUMER / MERCHANT / SUPPLIER / WORKER / REGULATOR / OPERATOR 逐值命中 | 无问题 |
| 参与者→用例 20 条 | 008-027 | 消费者 12 条（登录 28、首页 4、找好店 10、一店一档 34、商品详情 58、秒杀会场 64、下单确认 70、我的订单 76、红黑榜 16、我的 22、AI 助手 40、实时物流 52）+ 商户 3 条（登录 28、我的 22、证照上传）+ 供应商/从业者/监管方/运营方 4 条到登录 28 + 评价 82，全部为 `pages.json` 的 `"path"` 行 | 无问题（023 见下） |
| 14 个业务用例 | 028-041 | `pages.json` 14 条业务路由；`pages.json` 实为 15 条（含 `pages/dev/states/index` 第 88 行，按 README 口径不画）——一致 | 无问题（035 见下） |
| 用例→微服务 19 条 | 042-060 | 逐条命中真实调用/常量行：login `logic.ts:169`、home `home-data.ts:207`(ACCOUNT_PATH `/acc/me` L123)/`217`(RED_BLACK_PATH `/cred/redblack` L126)/`264`(RECOMMEND_PATH `/assist/recommend` L141)、shops `merchants.ts:35`(`/cred/merchants`)、shop `detail.ts:175`、item `data.ts:45`、seckill `data.ts:78/86`、confirm `confirm-data.ts:57/71`、list `list-data.ts:65`(`ORDER_LIST_PATH='/trade/orders'`)、rankings `data.ts:28`、mine `mine-data.ts:36`(`/acc/wallet/summary`)/`35`(`/cred/score/mine`)、assistant `assistant-chat.ts:104`(`/assist/chat`)、ocr `ocr-data.ts:54`(`/aicore/ocr`)、logistics `logistics-data.ts:49`、review `data.ts:38` | 无问题 |
| 9 个微服务 | 061-069 | `services/gateway/src/main/java/com/msz/gateway/GatewayApplication.java:17` + `services/gateway/src/main/resources/application.yml`：acc:95 / cred:149 / prod:186 / trade:203 / assist:117 / delivery:171 / aicore:132 / profile:221，均为 `- Path=/api/v1/<svc>/**` 行 | 无问题 |

## 问题清单

| # | 条目 | 图里怎么写 | 真实文件与行号 | 原文摘录 | 判定 |
|---|---|---|---|---|---|
| U-1 | 023 商户→证照上传 | 关联边标注「MERCHANT_ENTRY_ROLES」 | `apps/miniprogram/src/pages/mine/use-mine.ts:143` | `export const MERCHANT_ENTRY_ROLES: readonly MineRole[] = ['MERCHANT']` | **表述不准**：该行只证明「只有 MERCHANT 能进经营侧入口」，不证明落点是证照上传；落点证据在 `apps/miniprogram/src/pages/mine/merchant-entry.ts:14`（`P-08 的落点:已注册路由 /pages/merchant/ocr/index`）。建议补此出处 |
| U-2 | 035 用例「我的订单（列表 / 详情）」 | 标签含「详情」 | `apps/miniprogram/src/pages.json:76` | `"path": "pages/order/list"` | **表述不准**：`pages.json` 只有 `pages/order/list`；`apps/miniprogram/src/pages/order/` 下只有 ReceiverForm.vue / confirm* / list* / receiver.ts，**无 order/detail 页面**；「订单详情」只存在于 API `GET /trade/orders/{orderId}` 与 demo 字段表 `apps/miniprogram/src/demo/contract.ts:37,156,159`。标签里的「详情」页不存在，建议改为「我的订单（列表）」或注明「详情为 API 能力、无独立页面」 |

结论：**69/69 已核，0 错误，2 处表述不准**。

---

# 2. 类图 `docs/diagrams/uml/class-domain.html`

- 耗时：约 25 分钟
- 条目构成（34）：13 个实体框 + 2 张注记卡（商品域间接关联、④ RedBlack 唯一键与 02:00 刷新）+ 5 个枚举/值集框 + 4 张关系说明卡 + 10 条关联线（`assoc-*`）
- 图头自述「13 个类 · 5 组枚举/值集 · 10 条关联」与实测一致

## 已核明细

| 组 | 条目 | 实测出处 | 判定 |
|---|---|---|---|
| 13 个实体字段（逐行命中） | 011-024、019-024 | Order `OrderEntity.java:25,28,31,34,37,46,55`；Escrow `EscrowEntity.java:19,22,25,28,31,34,37`；OrderEvent `OrderEventEntity.java:18,21,24,27,30,33,39`；TradeReview `TradeReviewEntity.java:18,21,24,30,33,36,45`；DeliveryOrder `DeliveryOrderEntity.java:30,33,36,39,42,96,108`；Item `ItemEntity.java:16,19,22,31,37,49,64`；SeckillSku `SeckillSkuEntity.java:16,19,22,25,28,31,34`；Merchant `Merchant.java:22,25,27,30,32,47,49`；MerchantArchive `MerchantArchive.java:19,22,34,36,38,40,44`；CreditScore `CreditScore.java:22,25,27,29,35,37,41`；RedBlack `RedBlack.java:18,21,23,25,29,31,37`；Account `AccountEntity.java:12,14,15,16,17,18,22`；WalletFlow `WalletFlow.java:9,11,12,13,14,15,16` | 无问题 |
| 10 条关联线基数 | 001-010、031 | 几何+DDL 双向核：①Order↔Escrow 1:1（`V1__trade_schema.sql:63` `UNIQUE KEY uk_order(order_id)`）；②Order↔OrderEvent 1:0..*；③Order↔TradeReview 1:0..*；④Order↔DeliveryOrder 1:0..1（`delivery V1:41` `uk_trade_order`）；⑤Order↔Item 1:0..*；⑦Merchant↔MerchantArchive 1:1（`cred V1:47` 主键复用 merchant_id + MerchantDao.onboard 同 session）；⑧Merchant↔CreditScore 0..1:1；⑨Merchant↔RedBlack 0..1:1（多态 subject_type/subject_id）；⑩Account↔WalletFlow 1:0..* | ⑥/②见问题清单；其余无问题 |
| 5 个枚举/值集 | 026-030 | `OrderStatus` 9 值 `V1__trade_schema.sql:42`（PENDING_PAYMENT/PAID/SHIPPED/PENDING_ACCEPTANCE/COMPLETED/REFUNDING/REFUNDED/DISPUTING/CLOSED，全仓无 `enum OrderStatus`，仅测试类 `OrderStatusSqlShapeTest.java:21`）；`EscrowStatus` 3 值 `:71`；`AuditStatus` 4 值 `AuditStatus.java:19-28`；`ListType` 2 值 `ListType.java:15-20`；`SubjectType` 3 值 `SubjectType.java:16-23` | 无问题 |
| 注记卡 | 018、025、033、034 | 商品域间接关联 `V1__prod_schema.sql:83-95,107-117` + `V5__sku.sql:3-4,9-20`（`uk_item_spec(item_id, spec)` 逻辑关联）；④RedBlack `V1__cred_schema.sql:172-188` + `RedBlackMapper.java:29-39` + `RedBlackDao.java:73-84` + `RedBlackRefreshService.java:25-26,35-37,77-103`（`0 0 2 * * * Asia/Shanghai`）；033 `MerchantDao.java:50-61 onboard(...)`；034 `Encrypted.java:23 public @interface Encrypted` | 无问题 |

## 问题清单

| # | 条目 | 图里怎么写 | 真实文件与行号 | 原文摘录 | 判定 |
|---|---|---|---|---|---|
| C-1 | 006 Merchant↔Account 连线 | 基数 `1 : 0..1` | `services/cred/src/main/resources/db/migration/V1__cred_schema.sql:25,39` | `account_id BIGINT UNSIGNED NOT NULL` / `UNIQUE KEY uk_account (account_id)` | **表述不准**：NOT NULL + 唯一键 = 每个商户必有且仅有一个账户，实为 **1:1**；图上面向 Account 端画成 `0..1`，画宽了 |
| C-2 | 032 ②Order↔OrderEvent 1:N 说明卡 | 出处 `V1__trade_schema.sql:118-137` | `services/trade/src/main/resources/db/migration/V1__trade_schema.sql:118-124` | `-- event_type 取 CREATED / PAID / ...`、`-- （varchar 而非 ENUM：后续状态扩展不改 DDL）`、`-- actor_role 取 ACC 六方角色` | **表述不准**：该段整段是 `--` 注释（event_type 取值、actor_role 口径），不含基数定义；1:N 的真凭据是 `order_event` 无 order_id 唯一键 + `OrderDao.insertWithEscrowAndEvent` 逐事件插入。建议补 DDL 建表段/DAO 行号 |

### 观察项（不记为问题，供产品经理知悉）

- ③ Order↔TradeReview 标 `0..*`：DDL 有 `uk_order_reviewer(order_id, reviewer_id)`，同一订单实际至多 2 条（买卖双方），`0..*` 偏宽。
- ⑧ Merchant↔CreditScore 的 CreditScore 端标 `1`：主体为多态 `subject_type/subject_id`，商户侧 0..1 成立，但「1」的语义靠注记解释，略勉强。

结论：**34/34 已核，0 错误，2 处表述不准（另 2 项观察）**。

---

# 3. 组件图 `docs/diagrams/architecture/components.html`

- 耗时：约 25 分钟
- 条目构成（42）：连线 29（客户端→网关 2 + 网关→8 服务路由 8 + 服务间 HTTP 直连 8 + 网关→MySQL perf 1 + 7 服务→MySQL 7 + Redis 3）+ 节点 13

## 已核明细

| 组 | 条目 | 实测出处 | 判定 |
|---|---|---|---|
| 客户端→网关 2 条 | 001-002 | `apps/miniprogram/.env.example:14`（`VITE_API_BASE_URL=https://<gateway-host>/api/v1`）、H5 `apps/miniprogram/package.json:9`（`"build:h5": "uni build"`）+ `vite.config.js:7` + `application.yml:70`（CORS） | 无问题 |
| 网关→8 服务 8 条 | 003-010 | `services/gateway/src/main/resources/application.yml` 各 uri+Path 行：acc 93-95 `:8080`、aicore 130-132 `:8083`、cred 147-149 `:8085`、prod 184-186 `:8086`、trade 201-203 `:8087`、delivery 169-171 `:8084`、profile 219-221 `:8088`、assist 115-117 `:8082`；与 `scripts/handover/start-demo.mjs:275,318,319,407,415` 端口一致 | 无问题 |
| 服务间 HTTP 直连 8 条 | 011-018 | prod→aicore `prod/application.yml:42`、prod→cred `:35`、prod→trade `:52`、trade→prod `trade/application.yml:59`、trade→cred `:62`、trade→profile `:65`、trade→delivery `:72`、assist→profile `services/assist/src/assist/api/deps.py:67`（`PROFILE_INTERNAL_PATH = "/profile/internal/profile"`） | 无问题 |
| 网关→MySQL perf 1 条 | 019 | `services/gateway/src/main/resources/application.yml:23-26` | 无问题 |
| 7 服务→MySQL 7 条 | 021-027 | `start-demo.mjs`：acc 184-185、cred 202、prod 219、trade 286、delivery 299、profile 234、aicore 253-257，全部 `127.0.0.1:3307` | 无问题 |
| Redis 3 条（RESP 玫红虚线） | 020、028、029 | 网关 `application.yml:244-255`、prod `prod/application.yml:30-31`（`redis://localhost:6379/0`）、assist `services/assist/src/assist/core/config.py:436`（`redis://127.0.0.1:6379/3`） | 无问题 |
| 13 个节点 | 030-042 | 小程序 `pages.json:2`、H5 `package.json:9`、gateway `GatewayApplication.java:17`、acc `AccApplication.java:17`、aicore `services/aicore/src/aicore/main.py:363`、cred `CredApplication.java:23`、prod `ProdApplication.java:11`、trade `TradeApplication.java:11`、delivery `DeliveryApplication.java:11`、profile `ProfileApplication.java:11`、assist `services/assist/src/assist/main.py:37`、MySQL `start-demo.mjs:168`、Redis `application.yml:244-255` | 无问题 |

### 交叉核（图内文字与技术事实）

| 图上文字 | 实测 | 判定 |
|---|---|---|
| 端口 acc :8080 / aicore :8083 / cred :8085 / prod :8086 / trade :8087 / delivery :8084 / profile :8088 / assist :8082 / gateway :8081 | `grep port: services/*/src/main/resources/application.yml`：acc `${SERVER_PORT:8080}`、cred 8085、prod 8086、trade 8087、delivery 8084、profile 8088、gateway `port: 8081`；aicore/assist 由 `start-demo.mjs:407,415,275` 定 8083/8082 | 无问题 |
| 「15 条路由」 | `pages.json` 15 条 `"path"` 字面一致（含 dev 页） | 无问题（口径见用例图） |
| 「8 条路由」 | 网关 8 个服务前缀一致（`application.yml` 8 个 `- Path=`） | 无问题 |
| 「aicore/assist 为 Python/FastAPI，虚线边框」 | 二者框 `stroke-dasharray="7 4"`（x=287、x=1331），其余 Java 服务实线 | 无问题 |
| 线型：HTTP 青 `#3e6470` 实线 / JDBC 棕 `#9a6a2f` 实线 / RESP 玫红 `#9c3f55` `dasharray="7 5"` | 与图例一致，3 条 Redis 边全部虚线 | 无问题 |
| 过滤器链文字 `-20 RequestSanitizer → -10 TraceId → 0 JwtAuth → 1 PreserveHostHeader → 2 RewritePath → 3 CircuitBreaker → 5 InternalPathGuard → 10 RateLimit → 100 Timeout` | 6 个自研 GlobalFilter 的 ORDER 实测：RequestSanitizer `-20`（:27）、TraceId `-10`（:25）、JwtAuth `0`（:31）、InternalPathGuard `5`（:23）、RateLimit `10`（:34）、Timeout `100`（:28）；1/2/3 为路由级过滤器（`application.yml:100-105` `PreserveHostHeader` / `RewritePath` / `CircuitBreaker`），`tech.md` §2.3 标为「（路由级）」 | **表述不准**（见下） |

## 问题清单

| # | 条目 | 图里怎么写 | 真实文件与行号 | 原文摘录 | 判定 |
|---|---|---|---|---|---|
| P-1 | 网关层框内文字 | 把 `1 PreserveHostHeader → 2 RewritePath → 3 CircuitBreaker` 与全局过滤器并列成同一条线性链，未标「路由级」 | `services/gateway/src/main/resources/application.yml:100-105`；`services/gateway/docs/tech.md:213` | `filters: - PreserveHostHeader - RewritePath=/api/v1/(?<segment>.*), /$\{segment} - name: CircuitBreaker`；tech.md：`CircuitBreaker 是路由级过滤器（order=3），在 InternalPathGuard(5)、RateLimit(10)、Timeout(100) 之前进入，因而包住这三者` | **表述不准**：1/2/3 不是全局过滤器，实际是路由级过滤器嵌套在熔断实例内，画成与全局过滤器同级的线性链会被读成「3 之后才到 5」，与 tech.md 的嵌套语义不同。建议在三个名字后加「（路由级）」，或按 tech.md §2.2 的嵌套画法 |

结论：**42/42 已核，0 错误，1 处表述不准**。

---

# 4. 部署图 `docs/diagrams/architecture/deployment.html`

- 耗时：约 20 分钟
- 条目构成（27）：9 个宿主进程节点 + 终端/客户端/H5/宿主/DOCKER/COMPOSE/MySQL/Redis/外部服务等节点 + 7 条连线

## 已核明细

| 组 | 条目 | 实测出处 | 判定 |
|---|---|---|---|
| 9 个宿主进程 | 013-021 | `scripts/handover/start-demo.mjs:344-481` 的 SERVICES：acc 8080（:344-359）/ cred 8085（:360-374）/ prod 8086（:375-389）/ profile 8088（:390-404）/ aicore 8083（:405-420）/ assist 8082（:421-435）/ trade 8087（:436-450）/ delivery 8084（:451-465）/ gateway 8081（:466-480）逐条一致 | 无问题 |
| 启动顺序 | 图上「按 start-demo 顺序串行拉起」 | `start-demo.mjs:701-746` `main()` 日志「启动顺序：acc → cred → prod → profile → aicore → assist → trade → delivery → gateway → h5」+ 串行 for 循环 | 无问题 |
| H5 :5173 | 004、007 | `成果/06-启动包/README.md:126`（`http://127.0.0.1:5173/`）+ `start-demo.mjs:644-746` | 无问题 |
| 客户端 API :8081 | 005、006 | `apps/miniprogram/.env.local:3`（`VITE_API_BASE_URL=http://127.0.0.1:8081/api/v1`） | 无问题 |
| MySQL 8.0.35 · 3307→3306 | 024 | `infra/docker-compose.yml:8-19`（`image: mysql:8.0.35`、`ports: - "3307:3306"` 第 20 行，实际落在 8-38 段） | 无问题 |
| Redis 7-alpine · 6379 | 025 | `infra/docker-compose.yml:29-34`（`image: redis:7-alpine`、`"6379:6379"`），`name: minsheng-deps` | 无问题 |
| OSS 灰虚线「未接入」 | 003、009、027 | `docs/standards/06-环境搭建与本地运行.md:143`（`未接 OSS`、进程内替身演示） | 无问题 |
| COMPOSE 框 | 026 | `infra/docker-compose.handover.yml`：13 个 service 键（mysql/redis/acc/cred/prod/profile/aicore/assist/trade/trade-month-init/delivery/gateway/h5），healthcheck 恰 12 个（trade-month-init 无） | 见 P-2、P-3 |
| 其余节点 | 001-002、010-012、022-023 | TERMINAL/WINDOWS ← `start-demo.mjs:644-746,701-746`；CLIENT ← `成果/06-启动包/README.md:123-127,148-156` + `docs/qa/w156-8.3b-container-walk-20261221/REPORT.md:11`（MP 步进记录，基础库 3.18.2）；NODE/H5 ← `成果/06-启动包/serve-h5.mjs:1-14`；DOCKER ← compose:8-19,29-34 | 无问题 |

## 问题清单

| # | 条目 | 图里怎么写 | 真实文件与行号 | 原文摘录 | 判定 |
|---|---|---|---|---|---|
| D-1 | 026 COMPOSE 框 | 「12 个服务 · 12 个 healthcheck」 | `infra/docker-compose.handover.yml:21-401` | 13 个 service 键；healthcheck 12 个（`trade-month-init` 无）；`trade-month-init` 为 `mysql:8.0.35` 一次性初始化容器 | **表述不准**：「12 个服务」只在「12 个长驻服务、不含一次性 init 容器」口径下成立，图内未注明该口径，直接对 compose 数会得到 13。建议补半句「（不含 trade-month-init 一次性 init）」 |
| D-2 | 026 COMPOSE 框 | 「9 个业务镜像构建通过」「12 个 handover 容器 healthy」 | 仓库内证据：`docs/qa/w156-8.3b-container-walk-20261221/REPORT.md:12`、`:23`、`:38-39` | `12 个 handover 容器启动后均为 healthy`；`其余 8 个镜像 沿用 8.3a 产物，未重建：acc 2217897633be、assist ffe7526c4bab、...`（+ 重建的 aicore）= 9 个业务镜像 | **表述不准**：两句是历史实测事实，仓库里确实有证据（W156 报告），但**图内该框的 data-source 只有 `docker-compose.handover.yml:3-8,15-17`**，没有指向 W156 记录；按「每条连线/节点带可查出处」的口径，这两句当前是「无出处陈述」。建议补 `docs/qa/w156-8.3b-container-walk-20261221/REPORT.md:12,23,38-39`。本次未重跑容器栈（内存 <4 GB 纪律），故不重新实测 healthy 状态 |

结论：**27/27 已核，0 错误，2 处表述不准**（均属出处/口径，不是画错）。

---

# 5. ER 数据模型图 `docs/diagrams/uml/er-cred.html`

- 耗时：约 25 分钟
- 条目构成（36）：5 张实体表（merchant / merchant_archive / certificate / credit_score / redblack）+ 关系标注 2 + 关系/事务注记卡（多段）+ 「未画入的表与原因」7 行 + 类图分工卡等
- 字段级核对：图内每张表的列名与类型逐列对 DDL，**5 张表全部逐列一致**（merchant 14 列、merchant_archive 12 列、certificate 12 列、credit_score 9 列、redblack 10 列）

## 已核明细

| 组 | 条目 | 实测出处 | 判定 |
|---|---|---|---|
| merchant | 004、012、018、036 | `services/cred/src/main/resources/db/migration/V1__cred_schema.sql:23-43`；`UNIQUE KEY uk_account (account_id)`、`UNIQUE KEY uk_license_no (license_no_hash)`、`KEY idx_category`、`KEY idx_audit` 与图内约束条逐项一致 | 无问题 |
| merchant_archive | 005、009、020 | `V1__cred_schema.sql:46-68`：注释明写「1:1，物理外键」、`PRIMARY KEY (merchant_id)`、`CONSTRAINT fk_merchant_archive_merchant FOREIGN KEY (merchant_id) REFERENCES merchant (merchant_id)`（不写级联） | 无问题 |
| certificate | 006、010、016、023 | `V1__cred_schema.sql:126-147`：`subject_type ENUM('MERCHANT','PERSON')` + `subject_id`，「主体为逻辑关联（subject_type + subject_id），不建外键」、`idx_subject/idx_expire/idx_type` | 无问题 |
| credit_score | 007、024 | `V1__cred_schema.sql:150-168`：联合主键 `(subject_type, subject_id)`、`SUPPLIER` 在 ENUM 内、`version` 乐观锁 | 无问题 |
| redblack | 008、025、026 | `V1__cred_schema.sql:171-189`：表名无下划线、无月份列、`UNIQUE KEY uk_subject (subject_type, subject_id)`、`idx_list` | 无问题 |
| 关系、事务与分工卡 | 011、014、021 | `MerchantOnboardService.java:88-117` + `MerchantDao.java:50-61`：`onboard(merchant, archive, license)` → 单个 `try (SqlSession session = sessionFactory.openSession())`，`insert(merchant)` 后 `CredDaoSupport.requireRowsAffected(rows, IDEMPOTENCY_CONFLICT, ...3008)`，再插 archive、certificate，`session.commit()` 一次 | 无问题（「入驻即写三表、共用一个 SqlSession、只 commit 一次、merchant 插 0 行抛 3008、不写另两张」逐句成立） |
| 指纹/02:00 刷新卡 | 015、017、022 | `MerchantLicenseFingerprint.java:4-8`（`uk_license_no(license_no_hash)` 为入驻幂等键）、`RedBlackRefreshService.java:24-37`（`0 0 2 * * * Asia/Shanghai`） | 无问题 |
| 「未画入的表与原因」5 行 | 028-033 | `price_list` `V1:71-87`（`uk_merchant_version`）、`commitment` `V1:90-104`（`fk_commitment_merchant` 物理外键）、`person` `V1:107-123`（`uk_account`）、`acc.realname_record` `services/acc/.../V1__acc_schema.sql:25-27`、`acc.reconcile_task` `:62-64`、`acc.account`（`V1__cred_schema.sql:20-21,25`） | 无问题 |
| 类图分工卡 | 035 | `docs/diagrams/README.md:30` 为 class-domain 登记行：「民生甄选领域模型类图（UML）：13 个 Java 实体类…」 | 无问题（该卡讲「类图已交付、登记在 README 第 30 行」，出处成立） |

## 问题清单

| # | 条目 | 图里怎么写 | 真实文件与行号 | 原文摘录 | 判定 |
|---|---|---|---|---|---|
| E-1 | 034「未画入的表」第 7 行 | 表名 `trace.supplier`，所属域 `trace`，说明「credit_score 与 redblack 的 subject_type 可取 SUPPLIER，按 subject_id 逻辑引用 TRACE 供应商；本图不展开供应商表，DDL 不建 FK」，出处 `V1__cred_schema.sql:152、156、176` | `services/` 下**无 `trace`** 目录（实测 `ls services/`：_common、acc、aicore、assist、cred、delivery、gateway、prod、profile、trade）；全仓 `.sql` 无 `CREATE TABLE supplier`；cred DDL `:152` 原文 `-- SUPPLIER 引用 TRACE supplier_id（只读引用，不重新发号）` 为设计注释 | **表述不准**：`trace.supplier` 表在本仓库不存在，无法作为「可查表」列出；该关系只能引用设计文档（`services/cred/docs/er.md:133,183`，同样是设计级「逻辑关联 → TRACE」）。建议把该行改为「TRACE 供应商（外部域，本仓无表/无 DDL；仅设计口径 er.md §… 逻辑引用）」，或注明本仓供应商数据实际在 `services/prod/.../V1__prod_schema.sql:129 supplier_binding` |
| E-2 | 001-003 页名/眉题/标题 | source 均为 `scripts/build-diagram-atlas.mjs:131-138` | `scripts/build-diagram-atlas.mjs:131-138` 原文 `{ id: 'er-cred', group: 'uml', umlType: 'ER 数据模型图', src: 'uml/er-cred.html', title: 'ER 数据模型图', desc: '商户、档案、信用分、红黑榜等实体及其主外键与唯一约束。' }` | **表述不准**：这是图集清单的条目元数据（id/title/desc），不是「图在说的事实」的出处处；按口径 b「出处不是事实源」应记为表述不准。标题类元素本可不出 source，或应指向 `services/cred/docs/er.md` |

结论：**36/36 已核，0 错误，2 处表述不准**；5 张表字段与 DDL 逐列一致，未发现「画了不存在的字段/表」。

---

# 6. 网关过滤器链 `docs/diagrams/architecture/gateway-filter-chain.html`

- 耗时：约 10 分钟
- **该图 0 条 data-source**（`grep -c data-source` = 0）——它不是 SVG 版式图，而是 div/CSS + 内联 SVG 的版式页，图内元素不带出处
- 与 README 的关系：`docs/diagrams/README.md:21` 登记了它，「事实出处」列写的是 `services/gateway/docs/tech.md` §2.3 过滤器链、§2.4 8 条路由、§8.2/§8.3（**章节级出处，不是行级**）
- 与图集的关系：`成果/08-设计图集/` 共 11 张图（activity-order、class-domain、components、deployment、er-cred、sequence-assist、sequence-login、sequence-merchant-audit、sequence-order-pay、state-order、use-case，各 html+svg），**不含 gateway-filter-chain**

## 正文逐条核

| 图上文字 | 实测出处 | 判定 |
|---|---|---|
| `-20 入口净化 → 404 + 3006` | `RequestSanitizerFilter.java:27` `ORDER = -20`；`tech.md` §2.3 该行「短路响应 404 + 3006」；`GatewayErrorWebExceptionHandler.java:22` `404→3006` | 无问题 |
| `0 JWT 鉴权 → 401 + 2001` | `JwtAuthFilter.java:31` `ORDER = 0`；`AuthException.java:4`「鉴权失败…→ 401 + code 2001」 | 无问题 |
| `5 内部守卫 → 404 + 3006` | `InternalPathGuardFilter.java:23` `ORDER = 5`；`:40`「直接写出 404+3006(短路…)」 | 无问题 |
| `10 三级限流 → 429 + 2004` | `RateLimitFilter.java:34` `ORDER = 10`；`RateLimitedException.java:4`「网关级限流超限 → 429 + code 2004」；三级桶 `rl:ip:`/`rl:acc:`/`rl:api:`（:38-40） | 无问题 |
| `100 超时 → 504 + 5002` | `TimeoutFilter.java:28` `ORDER = 100`；`GatewayErrorWebExceptionHandler.java:21`「下游超时→504/5002」 | 无问题 |
| `下游 8 服务 8080-8088` | `tech.md` §2.4 八条路由表：8080/8082/8083/8085/8086/8087/8084/8088，均在 8080-8088 区间 | 无问题 |
| `Redis revoked:jti:* · rl:*` | `RedisRevocationStore.java:14` `KEY_PREFIX = "revoked:jti:"`；`RateLimitFilter.java:38-40` `rl:ip:`/`rl:acc:`/`rl:api:` | 无问题 |
| `FAIL-CLOSED（鉴权/限流对 Redis 的依赖）` | `RedisRevocationStore.java:10`「Redis 故障由 GatewayRedisOps 统一映射 GatewayUnavailableException(fail-closed)」；`RateLimitFilter.java:30`「Redis 故障 fail-closed 503+5003」 | 无问题 |
| 未画 `-10 TraceId`、`1/2/3` 路由级过滤器 | `TraceIdFilter.java:25` `ORDER = -10`（不短路）；`application.yml:100-105` 路由三件套 | **取舍说明**：图题「顺序即语义」只画 5 级短路段落，`-10` 是无短路观测过滤器、`1/2/3` 是路由级，省略不影响 5 级顺序与错误码，但图内未注明「已省略」，读者可能以为全链只有 5 个 |

## 问题清单

| # | 条目 | 图里怎么写 | 真实文件与行号 | 原文摘录 | 判定 |
|---|---|---|---|---|---|
| G-1 | 全图 | 0 条 data-source；`README.md:21` 只给章节级出处 | `docs/diagrams/architecture/gateway-filter-chain.html`（`grep -c data-source` = 0）；`docs/diagrams/README.md:21` | README：「事实出处」列 = `services/gateway/docs/tech.md` §2.3 过滤器链、§2.4 8 条路由、§8.2/§8.3 | **表述不准**：与其余 5 张图「逐节点逐连线可查」的口径不一致；且图未收入 `成果/08-设计图集/`（11 张），只在 `docs/diagrams/README.md:21` 登记。正文事实经代码与 tech.md 核对**全部成立**（见上表），但「可查」只能到章节级 |

结论：**0 条 data-source；正文 6 组事实逐条对代码/tech.md 全部成立，0 错误，1 处表述不准（出处粒度）**。

---

# 交叉问题汇总（按严重度）

| 级别 | 条目 | 说明 | 建议动作 |
|---|---|---|---|
| 中 | 第 6 张图 0 data-source 且未入图集 | 其余 5 张均为「逐条可查」，本图只能到章节级；`成果/08-设计图集/` 11 张里没有它 | 由产品经理定：要么补 data-source 并收进图集（结构类第 6 张），要么在图集/清单里显式声明「本图为版式页、出处为 tech.md 章节」 |
| 低 | use-case 023 / 035 | 落点出处指错、「详情」页不存在 | 补 `merchant-entry.ts:14`；标签改「我的订单（列表）」 |
| 低 | class-domain 006 / 032 | Account 1:0..1 实为 1:1；Order↔OrderEvent 出处指到纯注释 | 改基数 1:1；补 DDL 建表段/DAO 行号 |
| 低 | components P-1 | 路由级 1/2/3 与全局过滤器并列，未标「路由级」 | 加「（路由级）」 |
| 低 | deployment D-1 / D-2 | 「12 个服务」口径未注；镜像/healthy 两句图内无出处（仓库有 W156 证据） | 补口径半句；补 `REPORT.md:12,23,38-39` |
| 低 | er-cred E-1 / E-2 | `trace.supplier` 本仓无表；标题出处为图集清单元数据 | 改「外部域、本仓无表」；标题类去掉 source 或指 er.md |

# 未核 / 不可核事项（不写成通过）

| 项 | 原因 |
|---|---|
| deployment「12 个 handover 容器 healthy」的**当前**状态 | 本次按纪律未起容器栈、未跑 `docker ps`（内存 <4 GB）；只能引用 W156（2026-12-21）历史实测记录，不能声称「现在 healthy」 |
| deployment「9 个业务镜像构建通过」的**当场**复验 | 同上，未重跑构建；证据为 W156 §2.1 |
| 图内 SVG 的**视觉**渲染是否正确（文字是否被裁、连线是否压字） | 本团队无图像判定能力，归 `READABILITY.md`；本文件只核内容真实性 |
| `use-case.html` 14 个用例与 `pages.json` 15 条路由的**取舍**是否正确（dev 页不画） | 属口径决定，已按 `docs/diagrams/README.md:22` 记录的「开发页不画」口径核，未评对错 |

# 复现命令（只读）

```bash
# 1) 统计各图 data-source 条目
grep -c 'data-source' docs/diagrams/uml/use-case.html
grep -c 'data-source' docs/diagrams/uml/class-domain.html
grep -c 'data-source' docs/diagrams/architecture/components.html
grep -c 'data-source' docs/diagrams/architecture/deployment.html
grep -c 'data-source' docs/diagrams/uml/er-cred.html
grep -c 'data-source' docs/diagrams/architecture/gateway-filter-chain.html   # 0

# 2) 逐条展开 data-source（脚本在 .tmp/w218-truth-audit/dump2.py，支持 file:25,28,31 与多来源）
python .tmp/w218-truth-audit/dump2.py docs/diagrams/uml/er-cred.html > dump-er-cred.txt

# 3) 网关过滤器 ORDER 实测
for f in RequestSanitizerFilter TraceIdFilter JwtAuthFilter InternalPathGuardFilter RateLimitFilter TimeoutFilter; do
  grep -n "ORDER =" services/gateway/src/main/java/com/msz/gateway/filter/$f.java
done

# 4) handover compose 服务与 healthcheck 计数
grep -n '^  [a-z0-9-]*:$' infra/docker-compose.handover.yml
grep -c 'healthcheck' infra/docker-compose.handover.yml
```

# 附：原始解析产物（临时，供复核，不入库）

`.tmp/w218-truth-audit/`：`extract2.py`、`extracted2.json`、`dump2.py`、`dump-use-case.txt`、`dump-class-domain.txt`、`dump-components.txt`、`dump-deployment.txt`、`dump-er-cred.txt`、`d2-class-domain.txt`

> 本文件由软件公司-验收官按 W218 派单产出；**未修改任何图、代码、PRD、specs、tasks，未 commit**。判定只到「内容是否与仓库事实一致」，不替代产品/用户对图的选择与验收。
