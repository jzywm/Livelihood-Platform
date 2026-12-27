# D5 设计图集 · 行为类图真实性核对（TRUTH-AUDIT · behavioral）

- 单号：W219（派单人：软件公司-产品经理；用户 2026-12-24 18:5x 反馈「这些图到底是不是本项目的图、有没有错误」）
- 核对人：软件公司-后端工程师（6 张行为类图均非本人绘制，独立性成立）
- 核对时间：2026-12-24 19:00 – 19:43（6 张图顺序处理，每张按 15 分钟上限执行，均在时限内完成并进入下一张）
- 范围：6 张行为类图（4 张时序图 + 1 张活动图 + 1 张状态机图），**逐节点、逐连线、逐消息、逐迁移，不抽样**
- 方法：展开图内 `data-source`（文件:行号）→ 用只读 `awk`/`grep` 打开真实文件的该行段 → 判定该处原文是否支持该节点/消息/分支/迁移；时序图逐个核对 `alt`／失败分支与代码分支，状态机图另对图下 grep 清单跑全量 `git grep` 复核
- 环境纪律：全程只读（`grep`/`awk`/`git grep`/`git status`）；**未起容器栈、未重启服务、未构建、未压测、未开微信开发者工具**
- 边界：**未修改任何图、代码、PRD、specs、tasks，未勾选 tasks，未 commit**；本文件不使用评审结论类词，只陈述图上说法与仓库事实是否一致；不评价可读性（归 `READABILITY.md`）
- 本文件为 W219 唯一新增文件（同目录其余文件由其他角色产出，不在本单范围）

## 判定口径与计数口径

| 判定 | 含义（行为类图） |
|---|---|
| **错误** | 图里画了代码里不存在的东西；调用顺序与代码执行顺序不符；状态迁移画反/把读侧派生画成写入路径；行号指向不存在的行或别的事 |
| **表述不准** | 图上的说法/范围与代码事实有出入但主体真实：出处不足以支撑整句（指向注释、只引了其中一半）、真实参与者/分支漏画（含注里已提但主图未画）、分支简化 |
| **无问题** | 该条 `data-source` 原文确实支持图上该消息/分支/迁移 |

- 时序图「节点数」= 参与者生命线 + 消息条数；「已核」= 参与者 + 消息逐条核对，并附带核对 `alt` 条件与脚注口径。
- 活动图「节点数」= 流程节点 39（起点 2、b 系列 6、判定 d 系列 11、dtimeout 1、操作 s 系列 3、失败 8、返回 r 系列 8，按图内 id 归类）+ 步骤摘要框 9 + 注释/图例 7 = 55；另连线 46 条。**边与节点分开计数**。
- 状态机图「节点数」= 状态 9；另迁移边 10 条（含 1 条初始边、1 条互评自环、2 条定时器虚线边）。**状态与边分开计数**。
- 总表「已核」按（节点/消息/连线/迁移）逐项计；图内 `data-source` 总数为 305 条（同一消息的箭头与文字标签各带一条，归并到同一事实行核对）。

## 总表

| # | 图文件 | 节点数（口径见上） | 已核 | data-source | 错误 | 表述不准 | 结论 |
|---|---|---|---|---|---|---|---|
| 1 | `docs/diagrams/uml/sequence-login.html` | 18（参与者 5 + 消息 13） | 18/18 | 33 | 0 | 2 | 0 错误；2 处表述不准（M4 出处对不上、alt 缺 503 分支） |
| 2 | `docs/diagrams/uml/sequence-order-pay.html` | 21（参与者 5 + 消息 16） | 21/21 | 42 | 0 | 4 | 0 错误；4 处表述不准（PROD 漏画、秒杀凭证分支漏画、已 PAID 早返回未画、M2 的 RewritePath 出处不全） |
| 3 | `docs/diagrams/uml/sequence-merchant-audit.html` | 17（参与者 5 + 消息 12） | 17/17 | 52 | 0 | 1 | 0 错误；1 处表述不准（M9 一条出处指向文件头注释） |
| 4 | `docs/diagrams/uml/sequence-assist.html` | 15（参与者 3 + 消息 12） | 15/15 | 47 | 0 | 0 | 0 错误；0 表述不准（另 1 项观察，不计入问题） |
| 5 | `docs/diagrams/uml/activity-order.html` | 55 节点 + 46 连线 | 101/101 | 97 | 0 | 0 | 0 错误；0 表述不准 |
| 6 | `docs/diagrams/uml/state-order.html` | 9 状态 + 10 迁移边 | 19/19 | 34 | 0 | 0 | 0 错误；0 表述不准（状态可达性、读侧/写入分离、grep 清单均与代码一致） |
| — | **合计** | **核对对象 191 项** | **191/191** | **305** | **0** | **7** | 6 张均有产出；未发现「画了不存在的参与者/调用/状态迁移」类错误；7 处全部为表述不准 |

**结论说明**：6 张行为类图均为本项目当前代码的图，图内出现的参与者、消息、路由、状态、迁移边与定时器入口都能在仓库中定位到真实代码行。7 处表述不准集中在两类：**真实分支/参与者漏画或简化（4 处，其中 3 处脚注已提、1 处全图未提秒杀凭证分支）**、**出处不完整或指向注释（3 处）**。没有发现调用顺序颠倒、把读侧派生画成写入路径、或灰色不可达状态被画成可达迁移的情况。

## 全部问题清单（7 条）

| # | 图文件名 | 消息/迁移标识 | 图里怎么写 | 真实文件与行号 | 原文摘录 | 判定 |
|---|---|---|---|---|---|---|
| P1 | `docs/diagrams/uml/sequence-login.html` | M4（Redis → acc） | `OK（已写入）`；data-source 为 `RedisSessionStore.java:365-369` | 图引 `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RedisSessionStore.java:365-369` 实为 key 拼接辅助方法；真实写入在 `:59-63`（`ISSUE_SCRIPT`），由 `:172-176` 调用并返回 | 365 `return FAMILY_KEY_PREFIX + familyId;`；368-369 `return REFRESH_KEY_PREFIX + jti;`；59-63 `"if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end;"`、`"redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2]);"`；173 `Object result = call(ISSUE_SCRIPT, ...` | **表述不准**（出处对不上：指向 `familyKey()`/`refreshKey()`，未指向写入） |
| P2 | `docs/diagrams/uml/sequence-login.html` | alt（鉴权分支） | `[Bearer 验签通过 · jti 未吊销]` / `[else · 鉴权失败]`（401+2001），无 503+5003 分支 | `services/gateway/src/main/java/com/msz/gateway/filter/JwtAuthFilter.java:110`、`:120-122` | 110 `.onErrorResume(GatewayUnavailableException.class, e -> unavailable(exchange));`；122 `return responses.write(exchange, HttpStatus.SERVICE_UNAVAILABLE, ErrorCode.GATEWAY_UNAVAILABLE);` | **表述不准**（真实分支漏画；图脚注第 231 行已提「Redis 不可用 → 503+5003」，主图 alt 未画） |
| P3 | `docs/diagrams/uml/sequence-order-pay.html` | 参与者（M1–M16 全图） | 图头「小程序 → gateway → trade → Redis → MySQL」，只有 5 条生命线，无 PROD | `services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java:349`、`:356` | 349 `ProdItemInfo item = prodItemPort.fetch(itemId);`；356 `long sellerId = sellerAccountPort.resolveAccountId(item.sellerId());` | **表述不准**（参与者与两次 PROD 调用漏画；图脚注第 230 行已提「doCreate 读取 PROD 商品并校验在售、解析卖家账户」） |
| P4 | `docs/diagrams/uml/sequence-order-pay.html` | M5 / M6（`doCreate`） | 直接画「同事务 INSERT order+escrow+event」；全图无「凭证/秒杀」字样 | `services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java:346-348`、`:352-354` | 346-348 `if (seckillVoucher != null) { requireNoExistingIdemOrder(buyerId, idemKey); }`；352-354 `if (seckillVoucher != null) { consumeSeckillVoucher(seckillVoucher, itemId); }` | **表述不准**（代码真实分支漏画，图与注均未提） |
| P5 | `docs/diagrams/uml/sequence-order-pay.html` | M13 / M14（`pay`） | M13 直接画条件更新 `PENDING_PAYMENT→PAID`；「已 PAID 幂等返回」只在脚注第 222 行与 M14 注（第 178 行）出现 | `services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java:521-523` | 521-523 `if (STATUS_PAID.equals(order.getStatus())) { return paidView(order); }` | **表述不准**（分支简化：提前返回分支未画，注中已提） |
| P6 | `docs/diagrams/uml/sequence-order-pay.html` | M2（gateway → trade） | `验签 · 注入 X-User-* · RewritePath`；data-source 只有 `JwtAuthFilter.java:86-106` | `services/gateway/src/main/java/com/msz/gateway/filter/JwtAuthFilter.java:86-106` 只做身份头剥离/注入；`RewritePath` 实际在 `services/gateway/src/main/resources/application.yml:200-206`（`206`） | yml 206 `- RewritePath=/api/v1/(?<segment>.*), /$\{segment}`；JwtAuthFilter 86-106 无路径改写 | **表述不准**（出处不全：消息第三段没有指向真实配置行） |
| P7 | `docs/diagrams/uml/sequence-merchant-audit.html` | M9（GET 审核列表 Bearer） | `GET 审核列表（Bearer）`；data-source 中客户端一条为 `apps/pc/src/features/supervise/archives/data.ts:7` | `apps/pc/src/features/supervise/archives/data.ts:7` 是文件头注释，不是发起请求的代码；同条消息的 `MerchantController.java:137-153`、`application.yml:146-152` 可支撑服务端处理 | data.ts 第 7 行：`- 列表端点: CRED-3 GET /cred/merchants/audit, 出参 MerchantAuditPage`（文件头注释） | **表述不准**（出处指向注释；服务端两条出处真实有效） |

## 逐图核对

### 1. `docs/diagrams/uml/sequence-login.html` 登录鉴权时序图

**核了 13 条消息 / 5 个参与者（18 个节点）/ 33 条 data-source；发现 0 处错误、2 处表述不准。**

参与者：小程序 / H5、gateway、acc、Redis、cred（5 条生命线逐一核对，均真实存在）。

| 消息 | 图里怎么写 | 真实出处 | 结果 |
|---|---|---|---|
| M1 | 小程序/H5 → gateway `POST /api/v1/acc/auth/login` | `services/acc/src/main/java/com/msz/acc/controller/AuthController.java:95-101` | 无问题（95 `@PostMapping("/acc/auth/login")`，98 `sessionFlow.login(...)`，99 写 refresh Set-Cookie） |
| M2 | 白名单放行 · 转发 acc | `services/gateway/src/main/java/com/msz/gateway/filter/JwtAuthFilter.java:57-59` | 无问题（57 取原始路径，58 白名单前缀匹配，59 `chain.filter(exchange)` 放行） |
| M3 | 写会话族与 refresh | `services/acc/src/main/java/com/msz/acc/application/SessionFlow.java:126` | 无问题（`refreshTokenStore.issueNewFamily(accountId, role, false)`；注释在 125 说明存储不可用抛 503） |
| M4 | Redis → acc `OK（已写入）` | 图引 `RedisSessionStore.java:365-369` | **表述不准（P1）**：365-369 是 `familyKey()`/`refreshKey()`；写入是 59-63 的 `ISSUE_SCRIPT`，经 173 `call(ISSUE_SCRIPT, ...)`、176 `written(result)` 执行 |
| M5 | 200 · accessToken | `AuthController.java:98-100` | 无问题（98 执行登录、99 Set-Cookie、100 `Envelope.ok(viewMapper.toView(outcome))`） |
| M6 | 200 登录响应 | `services/gateway/src/main/resources/application.yml:92-102` | 无问题（acc 路由，92-102） |
| M7 | 带 Bearer 访问受保护接口 | `services/cred/src/main/java/com/msz/cred/controller/MerchantController.java:137` | 无问题（`@GetMapping("/cred/merchants/audit")`） |
| M8 | `EXISTS revoked:jti:{jti}` | `services/gateway/src/main/java/com/msz/gateway/auth/RedisRevocationStore.java:23-27` | 无问题（27 `redis.exists(KEY_PREFIX + jti)`） |
| M9 | 未吊销（0/1） | 同上 `RedisRevocationStore.java:23-27` | 无问题（`Mono<Boolean>` 的 exists 返回值） |
| M10 | 注入 X-User-* 后转发 | `JwtAuthFilter.java:86-106` | 无问题（90-93 先剥离伪造头，95-104 注入 sub/role/mfa/jti，106 转发） |
| M11 | 200（仅 REGULATOR 放行） | `services/cred/src/main/java/com/msz/cred/controller/support/CredRequests.java:147-152` | 无问题（147 `requireRegulator`，149-151 非 REGULATOR 抛 2002/403） |
| M12 | 200 响应返回客户端 | `application.yml:146-152` | 无问题（cred 路由，146-152） |
| M13 | 401 + 2001 鉴权失败 | `JwtAuthFilter.java:113-116` | 无问题（113 注释「401+2001」，116 `responses.write(... UNAUTHORIZED ...)`） |

- **alt 分支**：图上只有「验签通过 · jti 未吊销」与「else · 鉴权失败 401+2001」两路；代码另有 `GatewayUnavailableException → 503+5003`（`JwtAuthFilter.java:110,120-122`），脚注第 231 行列了「Redis 不可用 → 503+5003」，但主图未画 → **表述不准（P2）**。
- **脚注/索引**：第 204-208 行登录口径（验证码两步、双 token、白名单）与代码一致；第 231 行失败细分与代码一致。
- **耗时判断**：本图在本轮上限内完成。

### 2. `docs/diagrams/uml/sequence-order-pay.html` 下单支付时序图

**核了 16 条消息 / 5 个参与者（21 个节点）/ 42 条 data-source；发现 0 处错误、4 处表述不准。**

参与者：小程序、gateway、trade、Redis、MySQL（5 条生命线）；代码还依赖 PROD（商品读取/核销、卖家账户解析），图中无 PROD 生命线与调用箭头 → 见 P3。

| 消息 | 图里怎么写 | 真实出处 | 结果 |
|---|---|---|---|
| M1 | 小程序 → gateway `POST /api/v1/trade/orders · 幂等键` | `services/trade/src/main/java/com/msz/trade/controller/OrderCommandController.java:54-55,84-91` | 无问题（`@PostMapping` + `Idempotency-Key` 头，84-91 调 `orderCommandService.create`） |
| M2 | gateway → trade `验签 · 注入 X-User-* · RewritePath` | `JwtAuthFilter.java:86-106` | **表述不准（P6）**：验签与注入有出处，RewritePath 实际在 `application.yml:206` |
| M3 | trade → Redis `SET NX trade:idem:{buyerId}:{idemKey}` | `services/trade/src/main/java/com/msz/trade/infrastructure/idempotency/RedisOrderIdempotencyGuard.java:12-14,51-59` | 无问题（键前缀/24h TTL 在 12-14，51-59 `tryClaim`） |
| M4 | Redis → trade `true（首次）/ false（已占用）` | `RedisOrderIdempotencyGuard.java:51-59` | 无问题（`Boolean` 返回，调用方按 true/false 分支） |
| M5 | 同事务 INSERT order(PENDING_PAYMENT)+escrow(FROZEN)+event(CREATED) | `OrderCommandService.java:399`；`OrderDao.java:91-106` | 无问题（399 `orderDao.insertWithEscrowAndEvent(...)`，DAO 同一 SqlSession 三表插入并提交；**秒杀凭证前置分支未画，见 P4**） |
| M6 | 提交成功（3 行）；uk_idem 命中整批回滚 | `OrderDao.java:91-106` | 无问题（同 session 插入后 commit；重复键整会话不提交） |
| M7 | trade → gateway `200 {orderId, escrowStatus=FROZEN}` | `OrderCommandService.java:414-419` | 无问题（419 `return new OrderSubmitView(orderNo, ESCROW_FROZEN)`） |
| M8 | gateway → 小程序 `200 下单结果（escrowStatus=FROZEN）` | `OrderCommandController.java:84-91` | 无问题（`Envelope.ok(...)` 返回） |
| M9 | trade → gateway `409 + 3008 同键重复/冲突` | `OrderCommandService.java:324-327,406-408` | 无问题（324-326 `tryClaim` 失败抛 `idempotencyConflict`；306-308/406-409 在 catch 中按 3008 处理） |
| M10 | gateway → 小程序 `409 + 3008 冲突响应` | `services/trade/src/main/java/com/msz/trade/controller/support/GlobalExceptionHandler.java:142-143` | 无问题（`IDEMPOTENCY_CONFLICT → 409`） |
| M11 | 小程序 → gateway `POST /api/v1/trade/orders/{orderId}/pay` | `OrderCommandController.java:95-104` | 无问题（`@PostMapping(.../pay)`） |
| M12 | gateway → trade `验签 · 注入 X-User-* · 转发 trade` | `JwtAuthFilter.java:86-106` | 无问题 |
| M13 | trade → MySQL `条件更新 PENDING_PAYMENT→PAID + INSERT order_event(PAID) 同事务` | `OrderCommandService.java:525-526` | 无问题（`updateStatusWithEvent(orderId, PENDING_PAYMENT, PAID, ..., event(...))`）；**已 PAID 提前返回分支未画，见 P5** |
| M14 | MySQL → trade `rows=1（0 行则回读已 PAID 幂等 / 否则 3007）` | `OrderCommandService.java:527-533` | 无问题（527 `if (rows == 0)`，528 回读，529-530 已 PAID 幂等，532 否则 3007） |
| M15 | trade → gateway `200 {status=PAID, paidAt, simulated=true}` | `OrderCommandService.java:534-541` | 无问题（534 `publishPaid`，536 返回 `PayView`） |
| M16 | gateway → 小程序 `200 支付结果（首次 paidAt）` | `OrderCommandService.java:536-541` | 无问题（`PayView` 返回 body） |

- **alt 框**：第 106 行 data-source `OrderCommandService.java:324` 对应 `if (!idempotencyGuard.tryClaim(...))`；else 标签第 109/111 行 data-source `OrderCommandService.java:324-329,406-409`，与代码两处冲突路径一致。
- **脚注**：第 222 行支付分支（已 PAID 幂等/其余 3007/非买家 403）、第 230 行 PROD 与托管初始化、第 231 行模拟支付、第 233 行回滚失败分支，均与代码一致；**秒杀凭证/同键预查（346-354）在图中完全未提，见 P4**。
- **未画参与者**：PROD 的读取（349 `prodItemPort.fetch`）、核销（353 `consumeSeckillVoucher`）与卖家账户解析（356 `sellerAccountPort.resolveAccountId`）均在 `doCreate` 主链上，图里没有对应生命线/箭头；图脚注 230 已经自述「doCreate 读取 PROD 商品并校验在售、解析卖家账户」→ **表述不准（P3）**。

### 3. `docs/diagrams/uml/sequence-merchant-audit.html` 商户/证照审核时序图

**核了 12 条消息 / 5 个参与者（17 个节点）/ 52 条 data-source；发现 0 处错误、1 处表述不准。**

参与者：商户端 / 监管方、gateway、cred、外部端口（Stub，合并 ACC/OSS/AICORE）、MySQL（5 条生命线；第 278 行说明因「生命线 ≤ 5 条」合并，与代码装配一致）。

| 消息 | 图里怎么写 | 真实出处 | 结果 |
|---|---|---|---|
| M1 | 商户端 → gateway `POST /api/v1/cred/merchant` | `MerchantController.java:107-115`、`application.yml:146-152` | 无问题（入驻提交端点 + cred 路由） |
| M2 | 验签注入 X-User-Id 后转发 | `JwtAuthFilter.java:86-106` | 无问题 |
| M3 | «stub» ACC/OSS/AICORE 校验 | `MerchantOnboardService.java:91,104`、`MerchantOcrPrecheck.java:52,57`、`CredConfiguration.java:113-142` | 无问题（91/104 调端口，52/57 OCR 预审，113-142 装配 Stub 实现） |
| M4 | «stub» 返回固定桩值 | `StubAccPort.java:19-21`、`StubOssPort.java:11-13`、`StubAicorePort.java:12-13` | 无问题（三个 Stub 的固定返回值） |
| M5 | INSERT merchant/merchant_archive/certificate · PENDING | `MerchantOnboardService.java:109-112`、`MerchantDao.java:50-61` | 无问题（建档三表同一事务，PENDING） |
| M6 | OK（commit） | `MerchantDao.java:56-60` | 无问题（`session.commit()`） |
| M7 | 200 {merchantId, auditStatus:PENDING} | `MerchantController.java:107-115`、`MerchantOnboardService.java:115-116` | 无问题 |
| M8 | 200 PENDING（回包） | `application.yml:146-152` | 无问题（cred 路由） |
| M9 | 商户端/监管方 `GET 审核列表（Bearer）` | `MerchantController.java:137-153`、`application.yml:146-152`、`apps/pc/src/features/supervise/archives/data.ts:7` | **表述不准（P7）**：前端那条出处指向文件头注释 |
| M10 | gateway 注入 `X-User-Role=REGULATOR` | `JwtAuthFilter.java:86-106` | 无问题（98-100 注入角色头） |
| M11 | cred → gateway `200 审核列表` | `CredRequests.java:147-152`、`MerchantController.java:144-153` | 无问题（144 `requireRegulator`，146-153 查询并返回 `Envelope.ok`） |
| M12 | gateway → 客户端 `200 审核列表` | `application.yml:146-152` | 无问题 |

- **alt 1（角色闸门，第 103-110 行）**：401+2001 出处 `JwtAuthFilter.java:63-80`（缺 Bearer 63-66、验签失败 71-74、吊销 78-81）+ `ErrorCode.java:21`；403+2002 出处 `CredRequests.java:147-152` + `ErrorCode.java:22`。401 分支全部核对成立。
- **alt 2（审核动作，第 115-124 行）**：图上明确写「仅契约 · 服务端未实现 · 不画调用箭头」。实核 `services/cred/docs/openapi.yaml:190-252`，第 193 行「线框 R-03【M2 · 契约先行】」，第 198 行原文「本批仅落文档与契约，服务端实现属后续批次。」；`MerchantController.java:107-214` 的映射只有 POST `/cred/merchant`、GET `/cred/merchants`、GET `/cred/merchants/audit`、GET/PUT `/{merchantId}`、PUT price、commitment、age-gate，**没有** `/review`。图上「review 未实现」属实；契约失败分支 404+3006 / 422+3007 / 403+2002 / 1002 与 openapi 第 196-197 行一致。
- **脚注**：第 122-124 行「档案在 M5 入驻时已写入、不存在审核通过后再写档案的第二步」与 `MerchantOnboardService`/`MerchantDao` 一致；第 187-188 行「audit_status = PENDING 是字段状态，非队列表」与迁移 `V1__cred_schema.sql:33` 一致。

### 4. `docs/diagrams/uml/sequence-assist.html` AI 助手动作帧时序图

**核了 12 条消息 / 3 个参与者（15 个节点）/ 47 条 data-source；发现 0 处错误、0 处表述不准。**

参与者：小程序助手页、gateway、assist（FastAPI）（3 条生命线）。

| 消息 | 图里怎么写 | 真实出处 | 结果 |
|---|---|---|---|
| M1 | 助手页 → gateway `POST /api/v1/assist/chat {message, sessionId?, stream:false}` | `apps/miniprogram/src/pages/assistant/assistant-chat.ts:103-107`、`apps/miniprogram/.env.example:14`、`application.yml:114-120` | 无问题（103-107 `requestChat` 发 `/assist/chat`，body 附 `stream:false`；env 为 gateway 基址；114-120 assist 路由 + RewritePath） |
| M2 | 验签注入 X-User-* 后转发 | `application.yml:114-120`、`JwtAuthFilter.java:86-106` | 无问题 |
| M3 | `build_actions`：`Navigator.resolve` 读白名单；3006/2002 被捕获 → actions=None | `service/chat.py:143-175,300-309`、`service/navigate.py:77-91`、`core/config.py:102`；失败捕获 `service/chat.py:162-167`、`service/navigate.py:9-13` | 无问题（162-167 `except AssistError: return None`，300-309 为另一处直连意图入口也遵守同白名单） |
| M4 | assist → gateway `200 ChatReply：actions=[{type:NAVIGATE, route, needConfirm, title}]` | `api/chat.py:115-119`、`service/chat.py:79-94,168-175,355-359` | 无问题 |
| M5 | gateway → 助手页 `200 ChatReply`（actions 落到助手消息） | `application.yml:114-120`、`assistant-chat.ts:151-168` | 无问题（165 `actions: reply.actions ?? []`） |
| M6 | 客户端 `executeActionFrame`：非 NAVIGATE → ignored；带 route → 直接用 | `action-frame.ts:151-166` | 无问题（156 非 NAVIGATE → ignored；160-166 带 route 直接用） |
| M7 | 缺 route 且 intent 非空 → `POST /api/v1/assist/navigate {intent}` | `action-frame.ts:167-181`、`navigation-deps.ts:19-24` | 无问题（167-181 缺 route 调 `deps.resolveRoute(intent)`；19-24 发 `/assist/navigate`） |
| M8 | gateway 转发 `/assist/navigate` | `application.yml:114-120` | 无问题（assist 路由 + RewritePath；120） |
| M9 | assist `Navigator.resolve(intent, role)`；未映射 404+3006 / 角色不在 roles 403+2002 | `api/navigate.py:18-49`、`service/navigate.py:77-91`、`core/errors.py:62-64,80-83` | 无问题（18 路由、27 调 resolve；62-64/80-83 定义 2002/3006 错误码） |
| M10 | assist → gateway `200 {route, needConfirm, confirmText, title}` / 404+3006 / 403+2002 | `api/navigate.py:41-48`、`core/errors.py:62-64,80-83` | 无问题（返回字段一致） |
| M11 | 200 / 错误：2002→forbidden；3006 或 404→not-found | `action-frame.ts:127-143,167-181` | 无问题（135-136 2002→forbidden，138-139 3006/404→not-found） |
| M12 | `resolveRouteAlias('/wallet'→'/pages/mine/index')` → `isNavigableRoute` → needConfirm → navigateTo（tab 页 switchTab） | `action-frame.ts:24-27,110-118,187-204`、`router/routes.ts:43`、`navigation-deps.ts:38-44` | 无问题（24 别名表、27 resolveRouteAlias、43 `mine: '/pages/mine/index'`、38-44 无 query 且 tab → switchTab） |

- **alt 1（动作帧取 route）**：第 116-124 行，带 route 直接用 / 缺 route 才调 `/assist/navigate`；`action-frame.ts:160-184` 一致（182-184 两者皆无 → notFound）。
- **alt 2（客户端校验与确认）**：第 146-156 行，别名/`isNavigableRoute`/needConfirm/navigateTo 与 `action-frame.ts:110-118,192-204`、`navigation-deps.ts:38-44` 一致；带 query 的 `/wallet?x=1` 不命中别名、按 fail closed 拒绝（`action-frame.ts:14-30` 注释 19-27 明确只处理不带 query 的精确路径），图上第 155 行已如实写明。
- **失败分支脚注**：未登录 401+2001；限流 429+2004（`service/chat.py:270`）；message/intent 为空 400+1001（`api/chat.py:101-105`、`errors.py:44-47`）；LLM 失败 502+4003（`service/chat.py:132-136`、`errors.py:86-88`）；均与代码一致。`deps.py:67,198-221` 是 PROFILE 端口而非 AICORE，脚注第 191 行口径成立。
- **观察（不计入问题）**：M3 的出处含 `service/chat.py:300-309`，该段属另一条直连意图入口，范围偏宽但与图意不冲突，判定无问题。

### 5. `docs/diagrams/uml/activity-order.html` 下单主流程活动图

**核了 55 个节点 + 46 条连线（101 项）/ 97 条 data-source；发现 0 处错误、0 处表述不准。**

图内无 `data-label`，以 `id="ao-…"` 为标识：流程节点 39（起点 `ao-start`/`ao-start-pay` 2、`ao-b1`–`ao-b6` 6、判定 `ao-d1`–`ao-d10accepted` 11、`ao-dtimeout` 1、操作 `ao-s1`–`ao-s3` 3、失败 `ao-fail-*` 8、返回 `ao-r1`–`ao-r8` 8）+ 步骤摘要框 `ao-l1`–`ao-l9` 9 + 注释/图例 7（`ao-dashed-*` 3、`ao-pay-note`、`ao-role-note`、`ao-seckill-note`、`ao-legend`）；连线 `ao-e-*` 46 条。逐条核对如下（按来源分组）：

| 区域 | 图内标识/说法 | 真实出处（已读） | 结果 |
|---|---|---|---|
| 路由守卫步骤 ① | `createAuthGuard` 只检查登录态 `hasSession()`，不校验角色；`role=CONSUMER` 仅事件语义 | `apps/miniprogram/src/router/guard.ts:165-182`（170-178 只判 `requiresAuth` 与 `hasSession`；181-182 `hasSession = readSession() != null`）；`apps/miniprogram/src/pages/login/demo-session.ts:28-36` | 无问题 |
| 入参校验 ② | `Idempotency-Key` / itemId / qty / 收货三项 / 坐标成对；400+1001/1002 | `OrderCommandService.java:309-326`（310 取幂等键，311-322 校验） | 无问题 |
| 幂等占槽 ③ | `SET NX trade:idem:{buyerId}:{idemKey}`，TTL 24h；Redis 不可用 fail-open；409+3008 保留槽位、其余失败释放 | `RedisOrderIdempotencyGuard.java:10-19`（键/TTL/fail-open）；`OrderCommandService.java:330-338`（非 3008 失败才 release）；`:406-408` uk_idem → 3008 | 无问题 |
| 秒杀分支（③→④ 之间） | 带 `seckillVoucher` 先查 DB 同键、PROD 读取在售校验、PROD 原子核销、失败 3007/5002、凭证不可回滚仅 WARN | `OrderCommandService.java:346-362`（346-348 同键预查、349 fetch、350 `requireOnSale`、352-354 consume、356 resolveAccountId）；`:456-464`（`requireNoExistingIdemOrder`）；`:466-498`（核销）；`:399-404`（凭证不可回滚 WARN）；`SeckillVoucherConsumeFlow.java:17-38`；`SeckillOrderFlow.java:118-139`；`:1153-1165`（`requireOnSale`） | 无问题 |
| 下单事务 ④ | order PENDING_PAYMENT + escrow FROZEN + event CREATED 同一 SqlSession；失败整批回滚 | `OrderCommandService.java:399-419`（399 调 insertWithEscrowAndEvent，419 返回 `ESCROW_FROZEN`）；`OrderDao.java:91-104`（三表插入 + commit） | 无问题 |
| 后置旁路（事务提交后） | PROFILE 事件 / 建配送单 best-effort，失败仅 WARN 不回滚 | `OrderCommandService.java:413-419`（414 `publishProfile`、415 注释「失败只记 WARN、不回滚订单」、416 `deliveryWiring.afterOrderCreated`） | 无问题 |
| 支付 | `/pay` 条件更新、已 PAID 幂等、返回首次 paidAt | `OrderCommandController.java:95-110`；`OrderCommandService.java:515-541`（521-523 已 PAID 幂等；525-526 更新；527-533 回读/3007；534 `publishPaid`；536 返回 `PayView`） | 无问题 |
| 发货 | `/ship`、重复发货 0 行 → 3007 | `OrderCommandController.java:134-140`；`OrderCommandService.java:667-687` | 无问题 |
| 验收（两跳） | SHIPPED 发起先 SHIPPED→PENDING_ACCEPTANCE 再按结果→COMPLETED/REFUNDING；第一跳 0 行返回 0、第二跳 0 行不提交；托管仅通过时 RELEASED | `OrderCommandService.java:739-750,785-822`；`OrderDao.java:240-310`（279-286 第一跳 0 行返回 0；287-293 第二跳 0 行不 commit；294-300 托管 0 行 `IllegalStateException`；302 commit；`acceptWithEvent` 的 `escrowTargetStatus` 仅在通过时为 RELEASED） | 无问题 |
| 待验收扫描/超时关单 | `@Scheduled(fixedDelay 60s, initialDelay 60s)`、租约 `trade.order-auto-flow`、逐月表扫描、PENDING_PAYMENT/created_at<=now-15m、PENDING_ACCEPTANCE/COALESCE(shipped_at,created_at)<=now-48h、100 行/轮 | `OrderAutoFlowScheduler.java:39,60-108`（39 租约名，70-71 调度注解，89-103 runOnce 租约、94 UTC now、95 service.runOnce、100-101 释放）；`OrderAutoFlowService.java:125-246`（133-159 扫描，180-204 关单，225-245 确认）；`OrderAutoFlowPolicy.java:25-35,55-77`（28-29 15m、31-32 48h、34-35 100 行、63-64 payDeadline、74-75 acceptanceDeadline）；`OrderMapper.java:250-287`（262-266 待支付 SQL、282-285 待验收 SQL） | 无问题 |
| 超时关单/自动确认分支 | 第一跳/第二跳失败、库存回补单一出口 `TRIGGER_TIMEOUT_CLOSE` | `OrderAutoFlowService.java:180-204`（186 条件更新、194-197 0 行跳过、200 `backfillOnce(orderId, TRIGGER_TIMEOUT_CLOSE)`）；`:225-245`（230 `acceptWithEvent`、241 `executeSplit`） | 无问题 |
| 库存回补口径 | 库存回补未执行，Noop 实现记录「回补待定 P-30」 | `NoopStockBackfillPort`（33 行日志「回补待定 P-30」）；`StockBackfillResult.java:6-7`（当前唯一合法结果 executed=false）；`OrderCommandService.java:646-647` 经单一出口触发 | 无问题 |
| 认证头口径 | 服务内只信任网关注入 `X-User-Id/X-User-Role/X-User-Mfa`，角色不参与写放行 | `services/trade/src/main/java/com/msz/trade/config/TrustedHeaderAuthFilter.java:1-40`（14-21 注释） | 无问题 |

- 本图 97 条 data-source 均已打开或归并到同一事实行核对；图头「只读仓库、未跑 W190 脚本」与图内口径一致。
- **节点/边完整性**：`grep -o 'id="ao-…"'` 实测 55 个非边 id、46 条 `ao-e-*` 边，与图上呈现一致；未发现画了代码里没有的判定/失败分支。

### 6. `docs/diagrams/uml/state-order.html` 订单状态机图

**核了 9 个状态 + 10 条迁移边（19 项）/ 34 条 data-source；发现 0 处错误、0 处表述不准；另复核图下 grep 清单 24 行。**

| 状态 / 迁移边 | 图里怎么写 | 真实出处 | 结果 |
|---|---|---|---|
| 状态 · PENDING_PAYMENT | 初始 · 创建订单；默认值 | `V1__trade_schema.sql:42-43`（`ENUM(...9 值...) NOT NULL DEFAULT 'PENDING_PAYMENT'`）；`OrderCommandService.java:374`（`setStatus(STATUS_PENDING_PAYMENT)`）、`:386-399`（托管 FROZEN+事件 CREATED 同事务） | 无问题 |
| 状态 · PAID | 支付成功 · 已 PAID 幂等 | `OrderCommandController.java:101-105`；`OrderCommandService.java:515-537`（521-523、525-526、527-533） | 无问题 |
| 状态 · SHIPPED | 发货；没有 DELIVERY 回调，故 SHIPPED 也受理验收 | `OrderCommandController.java:134-140`；`OrderCommandService.java:667-687`（条件更新 674-676，重复发货 0 行按 3007）；`OrderDao.java:247-254`；`OrderCommandService.java:697-700` | 无问题（`OrderCommandController.java:45-49` 的 3007 注释也在） |
| 状态 · PENDING_ACCEPTANCE | 验收第 1 跳；中间态不单独提交 | `OrderCommandService.java:739-750,785-790`；`OrderDao.java:279-286` | 无问题 |
| 状态 · COMPLETED | 验收通过 / 定时器 B；互评状态不变 | `OrderCommandService.java:811-815`；`OrderDao.java:287-302`；`OrderAutoFlowService.java:230-231`；`ReviewCommandService.java:156-158` | 无问题 |
| 状态 · REFUNDING | 验收拒绝后停驻中态；托管保持 FROZEN；无退出实现；再验收 3007 | `OrderCommandService.java:791`（目标 REFUNDING）、`:788-790`（非两态 3007）、`:709`（注释「停在中态」）、`:816-820`（拒绝分支不调分账）；`OrderDao.java:256-259`（`escrowTargetStatus` 可空）、`:287-302` | 无问题 |
| 状态 · CLOSED | 手动取消 / 定时器 A；终态无退出 | `OrderCommandController.java:116-124`；`OrderCommandService.java:623-650`（630 条件更新、642-643 0 行 3007）；`OrderDao.java:181-201`（193 托管 FROZEN→REFUNDED）；`OrderAutoFlowService.java:180-204`；`OrderMapper.java:262-266`；`OrderAutoFlowPolicy.java:28-29,58-64` | 无问题 |
| 状态 · REFUNDED | 仅枚举 · 无写入路径 | `V1__trade_schema.sql:42`（订单 ENUM 值）；`OrderQueryService.java:70`（读侧白名单）；`V1__trade_schema.sql:71` 是 escrow 表枚举，不是订单状态 | 无问题（全量 grep 见下） |
| 状态 · DISPUTING | 仅枚举 · 无写入路径 | `V1__trade_schema.sql:42`；`OrderQueryService.java:70`；无写入代码 | 无问题（全量 grep 见下） |
| 初始边（圆点→PENDING_PAYMENT） | 创建 | `OrderCommandService.java:374,386-399`；`V1__trade_schema.sql:42-43` | 无问题 |
| 边 · PENDING_PAYMENT→PAID | 支付 `POST /pay` | `OrderCommandController.java:101-105`；`OrderCommandService.java:515-537` | 无问题 |
| 边 · PAID→SHIPPED | 发货 `POST /ship` | `OrderCommandController.java:134-140`；`OrderCommandService.java:667-687` | 无问题 |
| 边 · SHIPPED→PENDING_ACCEPTANCE | 验收第 1 跳 | `OrderCommandService.java:787`；`OrderDao.java:279-286` | 无问题 |
| 边 · PENDING_ACCEPTANCE→COMPLETED（实线） | 验收通过 | `OrderCommandService.java:811-815`；`OrderDao.java:287-302` | 无问题 |
| 边 · PENDING_ACCEPTANCE→COMPLETED（虚线） | 定时器 B · 48h | `OrderAutoFlowService.java:225-245`；`OrderMapper.java:282-285` | 无问题（230-231 一次从 PENDING_ACCEPTANCE 到 COMPLETED，`fromShipped=false`） |
| 边 · PENDING_ACCEPTANCE→REFUNDING | 验收拒绝 | `OrderCommandService.java:791,816-820`；`OrderDao.java:287-302` | 无问题 |
| 边 · PENDING_PAYMENT→CLOSED（实线） | 手动取消 | `OrderCommandService.java:623-650`；`OrderDao.java:181-201` | 无问题 |
| 边 · PENDING_PAYMENT→CLOSED（虚线） | 定时器 A · 15m | `OrderAutoFlowService.java:180-204`；`OrderMapper.java:262-266` | 无问题 |
| 边 · COMPLETED 自环 | 互评 · 状态不变 | `OrderCommandController.java:179-189`；`ReviewCommandService.java:156-158,160-187`（156-158 仅 COMPLETED，160-187 组装后 177 `tradeReviewDao.insert(review)`，235-240 是向 CRED 上报评分）；`TradeReviewDao.java:28-36`（只 `TradeReviewMapper.insert`） | 无问题 |

- **可达性结论**：7 个实线可达状态（PENDING_PAYMENT/PAID/SHIPPED/PENDING_ACCEPTANCE/COMPLETED/REFUNDING/CLOSED）+ 2 个仅枚举（REFUNDED/DISPUTING），与图内 `9 STATES · 7 REACHABLE · 2 ENUM-ONLY` 及代码一致。
- **读侧/写入分离**：`OrderQueryService.java:309-323` 的 `statusAfter` 确有 `REJECTED→REFUNDING`、`REVIEWED→COMPLETED`（320），但它是事件投影读侧逻辑；图只把 `REVIEWED` 作为读侧映射说明，并明确「代码没有写 order_event 的 REVIEWED 事件」——实核 trade 内 `REVIEWED` 仅出现在 `OrderQueryService.java:320`、`OrderEventEntity.java:26`（注释）、`OrderEventView.java:10`（注释）、`V1__trade_schema.sql:118,123,130`（注释/DDL 注释），无写入；图未把读侧派生画成迁移边。**成立，0 问题**。
- **图下 03 grep 全量清单**：实跑 `git grep -n -E 'REFUNDED' -- services/trade/src/main/java services/trade/src/main/resources/db/migration` 为 **21 行**，`DISPUTING` 为 **3 行**，与图上清单行数一致；逐行比对：REFUNDED 21 行 = `OrderAutoFlowService.java` 8 行（29、47、84、166、171、172、185、203）+ `OrderCommandService.java` 3 行（115、619、629）+ `OrderDao.java` 2 行（165、193）+ `OrderQueryService.java:70` + `EscrowDao.java:55` + `EscrowEntity.java:30` + `EscrowInfoView.java:15` + `EscrowMapper.java:56` + `V1__trade_schema.sql` 2 行（42、71）+ `V2__trade_order_receiver.sql:74`；DISPUTING 3 行 = `OrderQueryService.java:70`、`V1__trade_schema.sql:42`、`V2__trade_order_receiver.sql:74`。清单无误。
- **两跳口径**：`OrderDao.java:279-286` 第一跳 0 行返回 0 且未提交（`return 0;` 在 `if (first == 0)` 内），`:287-293` 第二跳 0 行不 commit，`:294-300` 托管 0 行抛 `IllegalStateException`（整个会话回滚），`:302` 统一 `commit()`；图注「第一跳 0 行即返回，第二跳 0 行则第一跳一起回滚；中间态不单独提交」成立。
- **定时器入口**：`OrderAutoFlowScheduler.java:39`（租约名 `trade.order-auto-flow`）、`:70-71`（`@Scheduled(fixedDelayString=..., initialDelayString=...)` 60s）、`:89-90`（拿租约）、`:94-95`（UTC now 传入 `runOnce`）、`:100-101`（finally release）；`OrderAutoFlowPolicy` 的 15m/48h/100 行（28-29、31-32、34-35）与 `OrderMapper.java:262-266,282-285` 的扫描 SQL（待支付 `created_at <= deadline`、待验收 `COALESCE(shipped_at, created_at) <= deadline`）一致；图上两条定时器边均为虚线，与「定时器自动」图例一致。
- **未画入项**：`OrderDao.java:247-254` 明确无 DELIVERY 回调；无离开 REFUNDING 的 UPDATE；无 DISPUTING 写入/仲裁接口；托管状态机独立——图下说明与代码一致。

## 未核完说明

无。6 张图均逐项核完，无「未核完」项。

## 复现命令（只读）

```bash
# 数据规模与结构
for f in sequence-login sequence-order-pay sequence-merchant-audit sequence-assist activity-order state-order; do
  echo "$f lines=$(wc -l < docs/diagrams/uml/$f.html) data-source=$(grep -o 'data-source=' docs/diagrams/uml/$f.html | wc -l)"
done
grep -o 'id="ao-[a-z0-9-]*"' docs/diagrams/uml/activity-order.html | sort -u | awk -F'"' '{print $2}'   # 55 非边 id + 46 边

# P1：M4 出处指向 key 拼接，写入在 ISSUE_SCRIPT
awk 'NR>=364 && NR<=370 {printf "%d\t%s\n", NR, $0}' services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RedisSessionStore.java
awk 'NR>=59 && NR<=63 {printf "%d\t%s\n", NR, $0}' services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RedisSessionStore.java
awk 'NR>=172 && NR<=176 {printf "%d\t%s\n", NR, $0}' services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RedisSessionStore.java

# P2：503+5003 分支
awk 'NR>=109 && NR<=122 {printf "%d\t%s\n", NR, $0}' services/gateway/src/main/java/com/msz/gateway/filter/JwtAuthFilter.java

# P3/P4/P5：PROD、秒杀凭证、已 PAID 提前返回
awk 'NR>=346 && NR<=356 {printf "%d\t%s\n", NR, $0}' services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java
awk 'NR>=521 && NR<=523 {printf "%d\t%s\n", NR, $0}' services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java

# P6：trade 路由 RewritePath
grep -n -E 'id: trade|RewritePath' services/gateway/src/main/resources/application.yml | sed -n '1,40p'

# P7：data.ts 第 7 行是文件头注释
awk 'NR>=1 && NR<=8 {printf "%d\t%s\n", NR, $0}' apps/pc/src/features/supervise/archives/data.ts

# state-order：全量 grep 清单
git grep -n -E 'REFUNDED' -- services/trade/src/main/java services/trade/src/main/resources/db/migration | wc -l   # 21
git grep -n -E 'DISPUTING' -- services/trade/src/main/java services/trade/src/main/resources/db/migration | wc -l  # 3
git grep -n 'REVIEWED' -- services/trade/src/main/java services/trade/src/main/resources | wc -l

# 只读确认唯一新增文件
git status --short
```

> 本文件由软件公司-后端工程师按 W219 派单产出；**未修改任何图、代码、PRD、specs、tasks，未 commit**。判定只到「图上的说法与仓库事实是否一致」，不替代产品/用户对图的选择与验收。
