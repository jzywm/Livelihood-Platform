# 设计图集事实与出处纠正台账（D5）

> 来源：`TRUTH-AUDIT-structural.md`（W218，结构类 6 张，208 条 data-source 全核）、`TRUTH-AUDIT-behavioral.md`（W219，行为类 6 张）。
> 定位：这些是**事实/出处**问题，不是版式问题。必须在各自图的清晰度改造批次里一并改掉，不许留到"以后再说"。
> 定级口径：`错误 = 画了不存在的东西 / 关系方向反`；`表述不准 = 名字或出处对不上，但图上没有凭空造实体`。

## 一、已确认无需改动的部分

- 结构类 208 条 data-source 逐一打开真实文件核对，**错误 0**：没有画不存在的服务、表、字段、端口。
- 表名、列名（merchant / merchant_archive / certificate / credit_score / redblack 五张表逐列对 DDL）一致。
- 端口 8080–8088 与各服务 `application.yml`、`成果/06-启动包/start-demo.mjs` 一致。
- 关系方向（1:1 / 1:N）无方向画反的情形。

## 二、待纠正清单

| 编号 | 图 | 类型 | 问题 | 处置批次 |
|---|---|---|---|---|
| U-1 | use-case | 出处错 | 023 落点出处指 `use-mine.ts:143`，实际落点在 `merchant-entry.ts:14` | W238 已改（2026-12-26） |
| U-2 | use-case | 名字错 | 035 标签含「订单详情」，但 `pages.json:76` 只有 `pages/order/list`，全仓无 `order/detail` 页 | W238 已改（2026-12-26） |
| C-1 | class-domain | 关系画错 | 006 Merchant↔Account 画 `1:0..1`；DDL `V1__cred_schema.sql:25,39` 是 NOT NULL + `uk_account`，实为 Account 端 `1` / Merchant 端 `0..1`（一账户一商户，账户可以不是商户） | W224 已改（2026-12-25），实测 57,903 B / `508A7D44…` |
| C-2 | class-domain | 出处错 | 032 Order↔OrderEvent 出处 `V1__trade_schema.sql:118-137` 整段是 `--` 注释，不含基数定义；真实依据 `:125` 索引注释 + `:127-138` `CREATE TABLE order_event` + `:137` 非唯一索引 `idx_order_time` | W224 已改（2026-12-25），`118-137` 命中 0 |
| P-1 | components | 表述不准 | 网关框把路由级 `1 PreserveHostHeader / 2 RewritePath / 3 CircuitBreaker` 与全局过滤链并列成线性链，未标「路由级」；`services/gateway/docs/tech.md:213` 明写它是路由级、包住 5/10/100 | W242 已改（2026-12-26） |
| D-1 | deployment | 表述不准 | 「12 个服务」未注口径：compose 实为 13 个 service 键（12 个有 healthcheck，另 1 个是 `trade-month-init` 一次性容器） | W220（本批） |
| D-2 | deployment | 出处缺 | 「9 个镜像构建通过」「12 个容器 healthy」是 W156 历史实测，图内 data-source 未指向 `docs/qa/w156-8.3b-container-walk-20261221/REPORT.md:12,23,38-39` | W220（本批） |
| E-1 | er-cred | 名字错 | `trace.supplier` 行写「逻辑引用 TRACE 供应商」，但本仓无 `trace` 服务（只有 acc aicore assist cred delivery gateway prod profile trade），无 `supplier` 表；实物是 `services/prod/.../V1__prod_schema.sql:129 supplier_binding`。`cred V1:152` 原文是设计注释 | W238 已改（2026-12-26） |
| E-2 | er-cred | 出处错 | 001–003 标题类出处全指 `scripts/build-diagram-atlas.mjs:131-138`（图集清单元数据），不是事实源 | W238 已改（2026-12-26） |
| G-1 | gateway-filter-chain | 缺出处 + 静默省略 | 全图 **0 条 data-source**；且省略了 `-10 TraceIdFilter`（实测 6 个 GlobalFilter ORDER 为 -20 / -10 / 0 / 5 / 10 / 100）与路由级 1/2/3，图内无「已省略」字样 | W221（单张收进图集） |

## 二·补、行为类待纠正清单（W219 · 2026-12-24 19:40 补入，7 条）

> 来源 `TRUTH-AUDIT-behavioral.md`（39,536 B）：6 张行为类图、191 项核对对象、305 条 data-source，**错误 0、表述不准 7 处**。
> 判定口径与结构类一致：画了代码里不存在的东西 / 调用顺序颠倒 / 把读侧派生画成写入路径 = 错误；真实分支或参与者漏画、出处指向注释或只引一半 = 表述不准。

| 编号 | 图 | 类型 | 问题 | 处置批次 |
|---|---|---|---|---|
| P1 | sequence-login | 出处错 | M4 `OK（已写入）` 的 data-source 指 `RedisSessionStore.java:365-369`，那两行是 `familyKey()` / `refreshKey()` 拼接辅助方法；真实写入在 `:59-63` 的 `ISSUE_SCRIPT`（含 `redis.call('SET', ...)`），由 `:172-176` 调用 | W227 已改（2026-12-26） |
| P2 | sequence-login | 分支漏画 | alt 只有 `[验签通过 · jti 未吊销]` / `[else 鉴权失败 401+2001]`，缺 Redis 不可用 → **503+5003** 的 fail-closed 分支；真实出处 `JwtAuthFilter.java:110`、`:120-122`。图脚注第 231 行已提，主图未画 | W227 已改（2026-12-26） |
| P3 | sequence-order-pay | 参与者漏画 | 全图只有 5 条生命线（小程序 / gateway / trade / Redis / MySQL），**无 PROD**；`OrderCommandService.java:349` `prodItemPort.fetch(itemId)`、`:356` `sellerAccountPort.resolveAccountId(...)` 两次真实调用未画 | W227 已改（2026-12-26） |
| P4 | sequence-order-pay | 分支漏画 | `doCreate` 只画同事务 INSERT order+escrow+event，缺秒杀凭证分支：`OrderCommandService.java:346-348` 幂等单校验、`:352-354` `consumeSeckillVoucher`；图与注均未提 | W227 已改（2026-12-26） |
| P5 | sequence-order-pay | 分支简化 | `pay` 的「已 PAID 幂等返回」只在脚注第 222 行与 M14 注出现，主链未画；出处 `OrderCommandService.java:521-523` `if (STATUS_PAID.equals(order.getStatus())) { return paidView(order); }` | W227 已改（2026-12-26） |
| P6 | sequence-order-pay | 出处不全 | M2 消息写「验签 · 注入 X-User-* · RewritePath」，但 data-source 只有 `JwtAuthFilter.java:86-106`（不做路径改写）；`RewritePath` 实在 `services/gateway/src/main/resources/application.yml:200-206`（`:206`） | W227 已改（2026-12-26） |
| P7 | sequence-merchant-audit | 出处错 | M9 客户端出处 `apps/pc/src/features/supervise/archives/data.ts:7` 是文件头注释，不是发起请求的代码；同消息服务端两条出处（`MerchantController.java:137-153`、`application.yml:146-152`）真实有效 | W235 已改（2026-12-26），data.ts:107-117 |

**两类合计**：12 张图（结构 6 + 行为 6）累计 **错误 0**、表述不准 **17 处**（结构 10 + 行为 7）。没有一处是「画了不存在的服务 / 表 / 接口 / 字段 / 状态迁移」，也没有发现调用顺序颠倒或不可达状态被画成可达迁移。

## 三、纠正纪律

1. 只改名字、出处、基数标注、缺失项的显式声明；**不许顺手换成自己更喜欢的口径**，也不许删掉难画的节点来"消除"问题。
2. 每条纠正都要在回执里给出：改前原文 → 改后原文 → 依据文件与行号。
3. 改完必须重跑 `self_check.py` + `verify_geometry.py`，并给改前/改后 R-01~R-08 实测数字。
4. 同一批里如果发现新的事实问题，追加到本台账，不要在回执里一句「已一并修正」带过。
5. 本台账由产品经理维护，执行方只允许追加行，不允许改已定级的结论。

## 四、W218 明确「未核/不可核」的 4 项（不写成通过）

| 项 | 原因 |
|---|---|
| deployment「12 容器 healthy」当前状态 | 按资源纪律未起栈、未跑 `docker ps`，只引 W156 2026-12-21 历史记录 |
| 「9 个镜像构建通过」当场复验 | 同上，证据为 W156 §2.1 |
| 图内 SVG 视觉渲染（文字裁切 / 连线压字） | 核对方无图像判定能力，归 `READABILITY.md` 的脚本判定口径 |
| use-case 14 用例 vs `pages.json` 15 路由的取舍 | 属口径决定，已按 `docs/diagrams/README.md:22` 核，不评对错 |

## 五、gateway-filter-chain 的去留（产品经理已定）

**结论：收进 `成果/08-设计图集/`，作为结构类第 6 张。**

理由与实测：
- 正文逐条对代码**全部成立**：`-20` 404+3006、`0` 401+2001、`5` 404+3006、`10` 429+2004、`100` 504+5002；Redis `revoked:jti:*` / `rl:ip|acc|api:*` 与 fail-closed 503+5003 均对得上。
- 它是本项目的真实图，不是外来件；`docs/diagrams/README.md:21` 已登记。
- 结构上完全可出 SVG：`export_svg.py` 实跑 exit=0，导出 15,007 B；`self_check.py` exit=0；`verify_geometry.py` 0 finding；`viewBox="0 140 960 400"`。
- `成果/07-成果展示.html` 的 9 个锚点**不含** `gateway-filter-chain`，补入不破坏既有锚点契约；`scripts/build-diagram-atlas.mjs` 的清单是数组，追加一项即可，`index.html` 由脚本生成，无需手改。
- 现状「既不在图集、又只有章节级出处」是交付包里唯一像漏项的地方，必须收口。

收进前必须满足（W221 验收线）：G-1 全部纠正、R-06 图例、R-07 顶部一句话、R-01 最小字号 ≥ 11px、data-source 覆盖每个节点与每条连线。
