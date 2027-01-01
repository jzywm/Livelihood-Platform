# 商品服务（PROD）数据库设计说明书

> 内容：**ER 图 + 分库分表方案 + 数据字典 + 表设计说明书**（§1 图 / §2 实体清单 / §3 设计约定 / §4 关系说明 / §5 分库分表 / §6 数据字典 / §7 表设计说明书）。
> 依据文档：`docs/design/产品设计文档.md` v1.0（基线）（§5.8 / §6.4.7 / §8.3.1）、`docs/design/微服务边界与职责基准.md` v1.6（§2.8 / §4.5）、
> `docs/design/高并发架构演进设计.md` v1.0（§2.1~§2.6）、`services/prod/docs/openapi.yaml` v1.3.0（**唯一可手改源**）。
> 数据域归属：**商品域**（§4.5 未单列，随 M2 补充定义）——7 张表（`item` / `sku` / `favorite` / `inquiry` / `seckill_activity` / `seckill_sku` / `supplier_binding`）落共享主库 + `prod_` schema 前缀隔离（Java 域既有路线；主数据与 `sku` 均不分片；秒杀两表不分片）。
> 口径：与 openapi.yaml 冲突时以 openapi.yaml 为准。
> 版本：v1.0 · 2026-09-10（首版：七章齐全；商品域 3 表——商品目录主数据不分片、收藏按月分表、询价工作单不分片；M2 设计先行；§5.7 于 2026-09-11 评审定档）；**v1.1 · 2026-11-24**（秒杀真实落库，表数 3 → 5：补 `seckill_activity` / `seckill_sku` 两表，活动库存独立分配 D22「两套账」、一人一单走 Redis `SETNX` 不建用户购买记录表；枚举与字段逐字对齐 openapi.yaml v1.2.0 的 `SeckillActivityStatus` / `SeckillActivity` / `SeckillOrderRequest` / `SeckillOrderResult`）；**v1.2 · 2026-11-24**（补第 6 表 `supplier_binding`：账户 → 供应商**多对一**（`account_id` PK，一个账户只对应一个供应商；`supplier_id` 普通索引 `idx_supplier_id`，允许同一供应商由多个账户管理），替代已裁剪的 TRACE 供应商归属；C-09 / C-12 已废弃——本变更不实现 TRACE 客户端与 `prod.force_delist` 消费）；**v1.3 · 2026-11-27**（`sku` 表落表：表数 6 → 7，关闭 §5.7 待标定项；本变更 `add-ecommerce-contract`）；**v1.4 · 2026-12-05**（`supplier_binding` 追加取货点三列 `pickup_detail varchar(200)` / `pickup_lng decimal(10,6)` / `pickup_lat decimal(10,6)`，全部可空、无默认值、不回填历史行——「未登记即空、不得占位」，三列齐备才算已登记、部分登记按未登记处理；表数不变 7；配合服务端间只读 `GET /prod/internal/suppliers/{supplierId}/pickup`（口径 C-21）；本变更 `wire-trade-delivery`）；**v1.5 · 2027-01-01**（`supplier_binding` 追加信用主体号权威映射列 `cred_subject_id varchar(64)`，可空、无默认值，由登记方写入，作为「供应商号 `s_*` → CRED 主体号」的唯一权威映射；P-66 定档方案②——`V6__supplier_binding_cred_subject.sql`，解析点读取该列，无映射按无信用分降级，MUST NOT 由账户号推断拼接；表数不变 7）。

## 1. ER 图（Mermaid）

```mermaid
erDiagram
    %% PROD 商品域 ER 图 · 商品上架审核 + 选品广场检索 + 收藏/询价（T-02/T-03/T-04/T-21，M2 设计先行）
    %% 存储：共享主库 + prod_ schema 前缀隔离；favorite 按月分表（account_id+created_at）；item/sku/inquiry/seckill_activity/seckill_sku/supplier_binding 不分片
    %% 供应商归属由本域 supplier_binding 解析（TRACE 已随裁剪移除，C-09 已废弃）；信用分/红黑榜经内部接口只读引用 CRED，不复制；附件仅存 OSS 对象键

    ITEM {
        bigint item_id PK "雪花ID,API输出item_前缀"
        varchar supplier_id "供应商编号,引用supplier_binding.supplier_id(TRACE已裁C-09废弃),无绑定或DISABLED上架403+2002"
        varchar category "品类,首期农资/食材"
        varchar batch_id "关联批次号,原引用TRACE.batch;TRACE已裁(C-09废弃),列保留、不再跨服务校验"
        varchar name "商品名称"
        varchar spec "规格,可选"
        decimal price "价格(元),供应商自主定价R-08,API输出string小数"
        varchar unit "计价单位"
        json image_keys "商品图片OSS对象键"
        json report_keys "检测报告OSS对象键,过期3003拒绝上架"
        enum status "状态机:DRAFT/REVIEWING/LISTED/DELISTED/FORCE_DELISTED"
        datetime reviewed_at "审核时间"
        varchar reviewed_by "审核人,脱敏"
        datetime delisted_at "下架时间,留痕"
        varchar delist_reason "下架原因,留痕"
        datetime created_at "创建时间"
        datetime updated_at "最近更新时间"
    }

    SKU {
        bigint sku_id PK "雪花ID,API输出sku_前缀"
        bigint item_id "所属商品,逻辑关联item非FK,普通索引idx_item_id"
        varchar spec UK "规格名,无规格取空串(对齐seckill_sku.spec),联合唯一键uk_item_spec"
        decimal price "该规格成交价(元),API输出string小数"
        int stock "可售库存(普通库存账本D22),与seckill_sku.stock互不占用"
        int version "乐观锁版本号,stock扣减/回补据此CAS"
        datetime created_at "创建时间"
        datetime updated_at "最近更新时间,价格/库存变更留痕"
    }

    FAVORITE {
        varchar favorite_id PK "收藏号fav_前缀"
        bigint account_id "收藏采购方,分表键(account_id+created_at)"
        enum target_type "收藏对象:ITEM/SUPPLIER"
        varchar target_id "对象ID,只读引用item_id/supplier_id"
        varchar name "对象名称快照,脱敏展示"
        datetime created_at "收藏时间,分表键"
    }

    INQUIRY {
        varchar inquiry_id PK "询价单号inq_前缀"
        bigint account_id "询价采购方,越权校验2002"
        varchar supplier_id "询价供应商,可选"
        varchar item_id "询价商品,可选"
        varchar content "询价内容≤1000"
        varchar quantity "用量,可选"
        varchar budget "预算,可选"
        enum status "PENDING/RESPONDED,回应状态位(D2=A2),默认PENDING"
        datetime responded_at "回应时间,status=RESPONDED时回填"
        datetime created_at "询价时间"
    }

    SECKILL_ACTIVITY {
        varchar activity_id PK "活动编号act_前缀,API字段actId"
        varchar item_id "关联商品,逻辑关联item非FK,商品不存在3006"
        decimal seckill_price "活动价(元),API输出string小数,供应商自主定价R-08"
        int purchase_limit "每人限购件数,账号维度不按设备/IP"
        enum status "UPCOMING/ONGOING/ENDED,与SeckillActivityStatus逐字一致,时间驱动"
        datetime start_at "开抢时间,API startAt"
        datetime end_at "活动结束时间,API endAt"
        datetime created_at "创建时间"
        datetime updated_at "最近更新时间"
    }

    SECKILL_SKU {
        bigint seckill_sku_id PK "雪花ID,仅内部主键,API不输出"
        varchar activity_id UK "所属活动,逻辑关联seckill_activity非FK,联合唯一键"
        varchar spec UK "规格,联合唯一键(activity_id+spec),无规格取空串"
        int stock "活动库存总量(D22独立账本),初始化后不变,不占用sku.stock"
        int sold "已售件数(含待支付),回补时同额回退,余量=stock-sold"
        bigint version "乐观锁版本号,sold累加/回退据此CAS"
        datetime created_at "创建时间"
        datetime updated_at "最近更新时间"
    }

    SUPPLIER_BINDING {
        bigint account_id PK "ACC账户号,与favorite/inquiry.account_id同类型同语义,非雪花"
        varchar supplier_id "供应商编号,s_前缀,多对一(idx_supplier_id普通索引,一供应商可多账户)"
        enum status "ACTIVE/DISABLED,DISABLED视为未绑定,越权按2002"
        datetime created_at "绑定登记时间"
        datetime updated_at "最近更新时间"
        varchar pickup_detail "取货点详址(V4追加,可空,未登记即空不得占位)"
        decimal pickup_lng "取货点经度(decimal(10,6),V4追加,可空,不得用0占位)"
        decimal pickup_lat "取货点纬度(decimal(10,6),V4追加,口径同pickup_lng)"
    }

    ITEM ||--o{ SKU : "按规格拆分(item_id),逻辑关联非FK,uk_item_spec保证一商品一规格一行"
    ITEM ||--o{ FAVORITE : "被收藏(target_type=ITEM),逻辑关联非FK"
    ITEM ||--o{ INQUIRY : "被询价(item_id),逻辑关联非FK"
    ITEM ||--o{ SECKILL_ACTIVITY : "参与秒杀(item_id),逻辑关联非FK"
    SECKILL_ACTIVITY ||--o{ SECKILL_SKU : "活动按规格记账(activity_id),逻辑关联非FK"
    ACCOUNT ||--o| SUPPLIER_BINDING : "账户→供应商多对一(account_id=ACC账户号),逻辑关联非FK"
    SUPPLIER_BINDING }o--o{ ITEM : "supplier_id 逻辑关联(同一供应商可多账户),非FK"
    SUPPLIER_BINDING }o--o{ INQUIRY : "supplier_id 逻辑关联,非FK"
    SUPPLIER_BINDING }o--o{ FAVORITE : "target_id(SUPPLIER类型)引用,非FK"

    %% SECKILL_ACTIVITY / SECKILL_SKU 均不分片；活动库存为独立账本(D22)：只扣 seckill_sku 账本，不动商品库存 sku.stock（商品 SKU 库存已落本域 sku 表，见 §6.8/§7.8）
    %% 秒杀热点不进 DB 并发路径：开抢前预热 Redis prod:seckill:stock:{actId}:{spec} → Lua DECR（<0 则 INCR 回补）→ DB 按 version 乐观锁累加 sold 做最终对账
    %% 一人一单：Redis SETNX prod:seckill:user:{actId}:{accountId}（不入库，不建用户购买记录表）；秒杀凭证 seckillVoucher 一次性，Redis prod:seckill:voucher:{voucher} 交 TRADE 建单核销(C-16)
    %% 回补：TRADE 超时关单触发活动库存回补（机制待定，P-30）；回补只回 seckill_sku 账本

    %% ACCOUNT 为 ACC 权威实体（本图仅作逻辑关联占位，不复制字段）：account_id 与 favorite/inquiry.account_id 同类型同语义
    %% FAVORITE.target_type=SUPPLIER 时 target_id 引用 supplier_binding.supplier_id；INQUIRY.supplier_id / ITEM.supplier_id 同样引用 supplier_binding.supplier_id——均非外键
    %% TRACE 已随裁剪移除（C-09 已废弃）：供应商归属改由本域 supplier_binding 解析，不再经 TRACE 取数
    %% 外部只读引用(经内部接口,非外键):信用分creditScore/红黑榜redblackStatus(NONE/RED/BLACK)/信用构成creditDims/履约率fulfillmentRate → CRED
    %% 溯源码 traceCode 无权威源、不返回（省略/null）；放心标识 trusted 由 CRED 信用分派生（creditScore≥85 为 true，60~84/<60/无信用分均为 false）；批次校验（3006）保留编号、本域不产生（C-09 已废弃）
    %% 检索:选品广场检索(M2)走 MySQL 近似检索(既有索引 idx_category_status);独立检索引擎待量级阈值触发后另立变更(M2 不建);缓存:Redis 热点商品/供应商信用只读缓存(短TTL)
    %% 强制下架:MQ 事件(资质临期/投诉激增)→ item 置 FORCE_DELISTED + 留痕 + 通知,无前端接口
    %% 上架图片审核/OCR 走 AICORE(经内部接口,不落 PROD)
```

## 2. 实体清单

| 实体（表名） | 存储介质 | 说明 |
|---|---|---|
| `item` | 共享主库（prod_ schema，**主数据不分片**） | 商品目录主数据：上架审核 + 选品广场 + 透明详情，承载商品状态机与审核/下架留痕 |
| `sku` | 共享主库（prod_ schema，**不分片**） | 商品**规格 + 普通库存账本**（PRD-4 / D1）：一个商品按规格拆行，`uk_item_spec`(`item_id`, `spec`) 保证「一商品一规格一行」；`stock` 是**普通库存账本**、`seckill_sku.stock` 是**活动库存账本**，两套账**互不占用（D22）**；`item.price` 收窄为起售价 = 该商品最便宜 SKU 的 `price` |
| `favorite` | 共享主库，**按月分表** | 采购方收藏（商品/供应商），衔接询价/担保下单 |
| `inquiry` | 共享主库（**不分片**） | 询价工作单（只撮合、不代定价）：承载回应状态位 `status`（`PENDING` 未回应 / `RESPONDED` 已回应，D2=A2 只做「已回应」、不做双向往来对话）与应答时间 `responded_at` |
| `seckill_activity` | 共享主库（prod_ schema，**不分片**） | 秒杀活动主表（PRD-6/7）：活动编号 + 商品 + 活动价 + 每人限购 + 起止时间 + 状态（时间驱动）；承载秒杀会场列表与活动详情 |
| `seckill_sku` | 共享主库，**不分片** | 活动库存**独立账本**（D22）：`stock` 活动库存 / `sold` 已售 / `version` 乐观锁；按「活动 + 规格」唯一；**不占用商品库存 `sku.stock`**（两套账） |
| `supplier_binding` | 共享主库（prod_ schema，**不分片**） | **账户 → 供应商多对一映射**（主数据）：`account_id`（ACC 账户号，PK，一个账户只对应一个供应商）→ `supplier_id`（普通索引 `idx_supplier_id`，一个供应商可由多个账户管理），`status` `ACTIVE`/`DISABLED`；供应商归属解析链的唯一落点（TRACE 已随裁剪移除，C-09 已废弃）；另承载**取货点主数据三列** `pickup_detail` / `pickup_lng` / `pickup_lat`（V4 迁移追加、全部可空、未登记即空不得占位；`wire-trade-delivery` design D1）；另承载**信用主体号权威映射列** `cred_subject_id`（V6 迁移追加、可空、由登记方写入；P-66 方案②，`add-merchant-item-chain`） |
| ~~商品检索索引~~ **M2 不建** | — | 检索加速由 `item` 既有索引 `idx_category_status` 承载；独立检索引擎待量级阈值（单表 >2000 万行 / >20GB）触发后另立变更 |
| Redis 缓存 | Redis | 选品广场热点商品 / 供应商信用只读缓存（短 TTL），非业务表 |
| Redis 秒杀结构 | Redis | 活动库存预热 `prod:seckill:stock:{actId}:{spec}`、一人一单 `prod:seckill:user:{actId}:{accountId}`（`SETNX`）、一次性凭证 `prod:seckill:voucher:{voucher}`——**均不入库**（键口径与失效策略见 §3、§6.4） |

> 信用分（`credit_score`）、红黑榜（`redblack`）仍为 CRED 权威数据，本服务**只读引用、不建副本表**；**供应商归属改由本域 `supplier_binding` 承载**（TRACE 已随裁剪移除，C-09 已废弃——不建 TRACE 副本表，也不再有 TRACE 客户端）；商品/检测报告图片一律 OSS 前端直传、本服务仅存对象键（不存媒体原文）。
>
> 秒杀两表是**本域自有数据**（D21 秒杀归 PROD 内模块），`supplier_binding` 与 `sku` 同为自有主数据，均不是外部只读引用。openapi.yaml 以「商品库存 `sku.stock`」表述普通库存账本——本变更 `add-ecommerce-contract`（D1）已落 `sku` 表（表数 6 → 7）：`sku.stock`（普通库存账本）与 `seckill_sku.stock`（活动库存账本）是**两套互不占用的账本**（D22）；秒杀两表按用户裁定补入（3 → 5）、供应商绑定表按用户裁定 A 补入（5 → 6）、`sku` 表按本变更 D1 补入（6 → 7），原 §5.7 关于「商品 SKU 库存表的建模与归属」的待标定项已随之关闭。

## 3. 关键设计约定

- **R-08 轻资产原则**：只做撮合——不代下单、不代定价、无包赚承诺；`item.price` 由供应商自主定价，平台不改写；排序非竞价、价格透明。
- **R-09 强监管品类仅信息撮合**：`item.category` 首期仅农资/食材（其余随扩展），强监管品类仅信息展示、不替代行政许可。
- **规格与起售价不变量（单写路径，D1）**：`item.price` **恒等于**其最便宜 SKU 的 `price`（即「起售价」），`item.spec` 收窄为「默认规格名」（仅单 SKU 商品读取）；上架与规格维护**成组写入** `item` + `sku`，读接口（详情/列表/PRD-4）的价格与库存**只从 `sku` 取**，绝不从 `item.price` 反推规格价格；该不变量由一条一致性用例断言，防止两处口径漂移。
- **两套库存账互不占用（D22）**：`sku.stock` 是**普通库存账本**（可售库存）、`seckill_sku.stock` 是**活动库存账本**（活动分配量，只由秒杀链路按 `sold` 增减）；两者**互不占用、互不回补**——活动售罄不清空 `sku.stock`、不影响商品页可见性与正常售价售卖，`sku.stock` 为 0 也不阻断活动库存售卖；回补机制仍未裁决（`docs/联调口径/pending.md` P-30），本版不拍板。
- **无竞价广告/隐性扣费（P-01）**：选品广场/决策辅助排序非竞价（信用/溯源/价格/履约客观排序），无广告位、无隐性扣费。
- **状态机**：商品 `DRAFT → REVIEWING → LISTED ⇄ DELISTED`；审核驳回 `REVIEWING → DRAFT`（退回草稿供修改后重新提交，**不新增终态枚举值**，D1）；异常（资质临期/投诉激增）平台事件触发 `FORCE_DELISTED`——全程留痕。
- **询价状态机**：`PENDING → RESPONDED`（与 `InquiryStatus` 逐字一致，默认 `PENDING`）；**只有供应商应答才迁移**，迁移同时回填 `responded_at`；采购方不可改、无已读/撤回等中间态——D2 = A2 只做「已回应」位，不做双向往来对话（对话延至 M3）。收件箱按 `supplier_id`（取自鉴权上下文，不接收客户端传参）隔离并可 `status` 筛选。
- **幂等**：上架走接口级 `Idempotency-Key`（重复提交返回原商品号）；重复收藏 → 3007（`uk_account_target` 幂等键）；重复下架 → 3007；秒杀重复抢购由「**一人一单**」Redis `SETNX` 承担（同账号同活动第二次 → 3007），**不复用 `Idempotency-Key`**（扣库存与 TRADE 建单是两步、不引入跨服务幂等键）。
- **越权（2002）**：我的商品列表/下架仅本人供应商商品；收藏/询价仅本人可查——所有查询强制携带 `account_id` 下推（越权校验 + 分片键剪枝）。
- **只读引用（权威单一来源）**：信用分/红黑榜/信用构成/履约率仍经内部接口取 **CRED** 权威数据，**不复制、不落库**；`trusted`（放心标识）改为**由 CRED 信用分派生**——`creditScore ≥ 85` → `true`，`60~84` / `< 60` / 无信用分（CRED `404 + 3006`）→ `false`，不阻断列表与详情；`traceCode`（溯源码）无权威源，**不返回**（省略/null）。
- **供应商归属（本域唯一解析链）**：`X-User-Id` → `supplier_binding.supplier_id`（`status=ACTIVE`）；上架、我的商品、下架、审核、询价收件箱**一律走此链**解析归属；请求体/参数里的 `supplierId` 只做一致性自检，不一致 → 403 + 2002；无绑定行或 `DISABLED` → 上架 403 + 2002（`DISABLED` 视为未绑定）；**绑定行由初始化/运维登记提供**（Flyway 种子或运维脚本），本变更不新增绑定类 operation（供应商入驻原属 TRACE，已随裁剪移除，C-09 已废弃）。
- **加密与脱敏**：本服务无 L1 高敏感字段落库（不含实名/手机号/证件）；供应商名脱敏展示（如 XX农资）；审核人 `reviewed_by` 脱敏；附件仅存 OSS 对象键。
- **审计**：上架审核/下架留痕（`reviewed_at`/`reviewed_by`/`delisted_at`/`delist_reason`）；审计日志 ≥6 个月（WORM/哈希链）；强制下架事件留痕。
- **分布式 ID**：`item_id` 雪花 ID（`infra-idgen`），`favorite_id`/`inquiry_id` 业务号（`fav_`/`inq_` 前缀），`activity_id` 业务号（`act_` 前缀，对齐 openapi `actId` 示例 `act_20261111001`），`seckill_sku_id` 雪花 ID（仅内部主键），`sku_id` 雪花 ID（API 输出 `sku_` 前缀）；workerId Redis INCR + 租约；**时钟回拨三档预案**适用（见 §5.4）。
- **分表**：`favorite` 按月分表（`account_id` + `created_at`）；`item`（主数据）/`sku`（规格库存主数据）/`inquiry`（工作单）不分片（详见 §5）。
- **秒杀活动库存独立分配（D22，两套账）**：活动库存走 `seckill_sku.stock` 独立账本，**不占用商品库存 `sku.stock`**；活动售罄不影响商品详情页可见性、不影响正常售价售卖；回补只回活动账本，不回调商品库存（对齐 openapi.yaml 三个秒杀 operation 与 `SeckillDeductStatus` / `SeckillOrderResult` 的描述口径）。
- **秒杀不超卖**：开抢前把 `seckill_sku.stock - sold` 预热到 Redis `prod:seckill:stock:{actId}:{spec}`；Lua 原子 `DECR` 后判 <0 即 `INCR` 回补并返回售罄；DB 只做**最终对账**（`UPDATE seckill_sku SET sold = sold ± ?, version = version + 1 WHERE seckill_sku_id = ? AND version = ?`），Redis 与 DB 不一致时以 DB 的 `stock - sold` 重建预热值并告警。
- **秒杀一人一单（Redis `SETNX`，不建用户购买记录表）**：键 `prod:seckill:user:{actId}:{accountId}`，`SET NX` 原子占位（值记首单凭证号/件数）；**失效策略三条**——① TTL = 活动 `end_at` 剩余秒数（活动结束即失效，不跨活动复用）；② 取消/超时关单回补时按回补机制（待定，`docs/联调口径/pending.md` P-30）显式 `DEL` 该键，允许该账号再抢；③ Redis 丢键/重启时以「`purchase_limit` + `seckill_sku.sold` 记账」兜底并 P1 告警；**Redis 不可用即拒绝服务、不静默降级为无限购**。**明确不建 `seckill_user_record` 等用户购买记录表**：一人一单是活动期内的短时并发约束，不是画像类长期数据（J-07 画像类数据不落本域），长期留痕由 TRADE `order` 与 `seckill_sku.sold` 承担；不建表同时避免在 PROD 沉淀用户维度购买行为（数据最小化）。
- **秒杀凭证（一次性，不入库）**：`seckillVoucher` 落 Redis `prod:seckill:voucher:{voucher}`（记 `actId` / `itemId` / 件数 / 签发时间），交 TRADE 建单时核销（C-16：一次性 + 未过期 + 与 `itemId` 匹配，失败 3007 + HTTP 422）；TTL 与订单待支付窗口对齐，初值见 §5.7。
- **秒杀状态机**：`UPCOMING → ONGOING → ENDED`（与 `SeckillActivityStatus` 逐字一致），**由 `start_at` / `end_at` 与 `serverTime` 驱动**，无前端改状态接口；仅 `ONGOING` 可下单，已结束仍可查详情。

## 4. 关系说明

| 关系 | 基数 | 说明 |
|---|---|---|
| ITEM — FAVORITE | 1 : N | 商品被收藏（`target_type=ITEM` 时，`target_id` 逻辑关联，非外键） |
| ITEM — SKU | 1 : N | 商品按规格拆分普通库存账本（`sku.item_id` 逻辑关联 `item.item_id`，非外键；`uk_item_spec`(`item_id`, `spec`) 保证一商品一规格一行；`item.price` = 本关系下最便宜 SKU 的 `price`） |
| ITEM — INQUIRY | 1 : N | 商品被询价（`item_id` 逻辑关联，非外键） |
| ACCOUNT — SUPPLIER_BINDING | 1 : 0..1 | 账户 → 供应商**多对一**：一个账户至多一条绑定（`account_id` 为 ACC 账户号、PK），同一供应商可由**多个账户**管理；逻辑关联非外键；`status=DISABLED` 视为未绑定，越权按 2002 |
| SUPPLIER_BINDING — ITEM / INQUIRY / FAVORITE(SUPPLIER) | M : N | `item.supplier_id`、`inquiry.supplier_id`、`favorite.target_id`（`target_type=SUPPLIER` 时）均经 `supplier_id` 引用绑定行；同一 `supplier_id` 可对应多条绑定行（多账户），故为 M:N（逻辑关联非外键） |
| ITEM — TRACE.batch | N : 1 | ~~关联批次 `batch_id` 逻辑关联（批次不存在 → 3006）~~ **已废弃（C-09）**：TRACE 已随裁剪移除，`batch_id` 列保留**存量值**、服务侧不做存在性校验；**`3006` 保留编号、本域不产生** |
| ITEM — CRED（信用分/红黑榜） | 逻辑关联 | 查询期聚合 `creditScore`/`redblackStatus`/`reviewRate`，只读引用不落库；**`trusted`（放心标识）由 `creditScore` 派生**（≥85 → `true`，其余 → `false`） |
| FAVORITE — ITEM/SUPPLIER | M : N | `target_type + target_id` 多态引用（非外键） |
| ITEM — SECKILL_ACTIVITY | 1 : N | 商品参与秒杀活动（`seckill_activity.item_id` 逻辑关联 `item`，非外键；同一商品可分多场活动） |
| SECKILL_ACTIVITY — SECKILL_SKU | 1 : N | 活动下按「活动 + 规格」拆分活动库存账本（`activity_id` 逻辑关联，非外键；无规格活动 `spec` 取空串） |
| SECKILL_SKU — TRADE.order | 1 : N | 活动库存扣减对应 TRADE 订单（经 `seckillVoucher` 逻辑关联，非外键）；超时关单回补由 TRADE 触发（机制待定，P-30） |
| SECKILL 库存预热 / 一人一单 / 凭证（Redis） | 独立 | 不入库的 Redis 结构，键口径见 §6.4；一人一单 `SETNX`，**不建用户购买记录表**（§3） |

---

## 5. 分库分表方案

> 平台级策略以《高并发架构演进设计》v1.0 §2.1~§2.6 为准，本节做「平台策略 → PROD 商品域」的落地映射。高并发 §2.2 未单列 PROD 表的分表方案，本域按平台规则自定：**主数据不分片、只增流水类按月分表、工作单不分片**。

### 5.1 分库与隔离

| 阶段 | 平台形态 | PROD 落位 |
|---|---|---|
| P1 地基期（M1） | 模块化单体共享主库（MySQL 8，主从读写分离） | PROD 为 M2 交付（设计先行），占位期不建表；M2 交付时表落共享主库，**以 `prod_` schema 前缀隔离**（对齐高并发 §6 优化点① 硬边界：禁跨域直连读表） |
| P2 服务化期（M2） | 交易/结算独立库，其余域共享主库 | **PROD 全程留在共享主库**（非交易/结算域），不独立成库；商品量级触发阈值后再评估（§5.7） |
| 容灾 | 两地三中心：同城双活 + 异地灾备 | RPO≤15min / RTO≤30min（主库容灾标准；PROD 可用性 L2 ≥99.9%，选品检索属 L2） |

### 5.2 PROD 分片矩阵

| 表 | 分片方式 | 分片键 | 表命名 | 归档策略 | 里程碑 |
|---|---|---|---|---|---|
| `item` | **不分片**（主数据/商品目录，行数有限 + 状态强一致更新） | — | `item` | 不归档、不物理删除（下架=置状态留痕） | M2 起 |
| `sku` | **不分片**（主数据：行数 = 商品数 × 规格数，单品规格数有限、量级远低于阈值；按 `item_id` 普通索引点查 + 强一致扣减） | — | `sku` | 不归档、不物理删除（随 `item` 保留；商品下架不删 SKU 行） | M2 起 |
| `favorite` | **按月分表**（只增流水类） | `account_id` + `created_at` | `favorite_YYYYMM` | >12 月热转冷 OSS（Parquet/压缩），保留热表 12 个月 | M2 起 |
| `inquiry` | 不分片（工作单类，行数可控） | — | `inquiry` | 按审计要求保留（≥6 个月，WORM/哈希链留痕） | M2 起 |
| `seckill_activity` | **不分片**（活动主数据：行数 = 活动场次，按品类×档期可控；状态由时间驱动、强一致更新） | — | `seckill_activity` | 不归档、不物理删除（历史活动留痕供复盘与审计） | M2 起 |
| `seckill_sku` | **不分片**（活动库存账本：行数 = 活动数 × 规格数，量级远低于 2000 万行阈值；**热点压在 Redis**——预热 + Lua 原子扣减，DB 只做最终对账，分表解决不了热点） | — | `seckill_sku` | 随活动保留（≥6 个月审计），冷活动随 `seckill_activity` 一并归档 | M2 起 |
| `supplier_binding` | **不分片**（主数据：一行一供应商、行数 = 入驻供应商量级，有限；按 `account_id` 点查 + 强一致更新） | — | `supplier_binding` | 不归档、不物理删除（解绑置 `DISABLED` 留痕） | M2 起 |

> **分片阈值**（平台级建议初值，压测/数据增长标定）：单表 >2000 万行 或 >20GB 触发再分；`favorite` 按月分表天然可控，冷数据到点即归档，避免单表膨胀到亿级。

### 5.3 分表路由规则（favorite）

- **路由层**：M1 用 MyBatis-Plus 自定义分表插件（拦截按月路由）+ 统一 `ShardingKey` 注解；M2 分库后评估 ShardingSphere-Proxy（业务零改造）。
- **写入**：按 `created_at` 月份路由到 `favorite_YYYYMM`，`ShardingKey(account_id, created_at)` 显式声明。
- **查询**：我的收藏列表（GET /prod/favorites）**必须携带 `account_id` 下推**（水平越权校验 + 分片键剪枝）；跨月查询禁 SQL UNION 全表扫描，聚合走异步/从库。
- **禁止跨分片 JOIN / 聚合 / 事务**：收藏列表与商品/供应商信息的拼接在应用层完成（经内部接口取权威数据），不进 OLTP 主库跨分片聚合。

### 5.4 分布式 ID 与主键策略

| 表 | 主键 | 生成方式 | 说明 |
|---|---|---|---|
| `item.item_id` | bigint 雪花 ID | 统一组件 `infra-idgen` | API 输出字符串带 `item_` 前缀（防 JS 大数精度 + 可读；TRADE 下单商品来源引用） |
| `sku.sku_id` | bigint 雪花 ID | 统一组件 `infra-idgen` | API 输出字符串带 `sku_` 前缀（`SkuView.skuId`，防 JS 大数精度）；规格行不对 TRADE 发业务号，秒杀链路按 `(item_id, spec)` 定位（D2） |
| `favorite.favorite_id` | varchar(32) 业务号 | 业务号 `fav_` 前缀 | 收藏号凭据（重复收藏/查询凭据） |
| `inquiry.inquiry_id` | varchar(32) 业务号 | 业务号 `inq_` 前缀 | 询价单号凭据 |
| `seckill_activity.activity_id` | varchar(32) 业务号 | 业务号 `act_` 前缀 | 活动编号凭据（API `actId`，对齐 openapi 示例 `act_20261111001`） |
| `seckill_sku.seckill_sku_id` | bigint 雪花 ID | 统一组件 `infra-idgen` | **仅内部主键、API 不输出**（活动库存对外只经 `actId` + 规格表达，不发业务号） |
| `supplier_binding.account_id` | bigint UNSIGNED | **取自 ACC 账户号，本服务不发号** | 与 `favorite.account_id` / `inquiry.account_id` 同类型同语义；作 PK 保证「一个账户只对应一个供应商」（**多对一**，一个供应商可由多个账户管理）；不适用雪花/业务号前缀（账户号由 ACC 权威） |
| 引用外部 ID（`batch_id` 等） | 由源服务生成 | `b_` 前缀 | 只读引用、不重新发号；**`supplier_id` 已改由本域 `supplier_binding` 登记**（`s_` 前缀，见上表行），不再由外部服务生成 |

- workerId：Redis `INCR` 分配 + 实例重启复用（租约），撞车 → 拒绝发号 + P0 告警。
- **时钟回拨三档预案**（《高并发架构演进设计》§2.3.1~§2.3.4）对本服务生效（写库 Java 域）：L1 轻微回拨（≤5s）退避等待 → L2 超预算**自动切号段模式兜底**（`id_allocator` 表 DB 自增，不依赖时钟）→ L3 号段不可用**拒绝发号 + 快速失败**（幂等键/状态机兜底）；Prometheus 指标 + Alertmanager 分级告警 + NTP 治理。L2 号段兜底期间主键不含时间戳，分表路由仍以业务字段 `created_at` 为准，业务无感。

### 5.5 读写分离与冷热归档

- **读写分离**：主库写、从库读（读是写 3 倍以上）；读请求经 `@ReadOnly` 注解路由到从库；「写后立即读」（上架/下架后立即查状态、收藏后立即查列表）**强制走主库**，避免主从延迟读到旧状态。
- **秒杀余量的读路径**：活动余量（`remainingStock`）与已抢比例（`soldRatio`）取 **Redis 预热值**（扣减后即时反映），不读从库、也不读主库；`seckill_sku` 的 `sold` 是异步落账的**最终对账值**，只在会场列表兜底、对账与审计时读，避免把主从延迟暴露成「已抢比例回退」。
- **检索**：选品广场检索（M2）走 **MySQL 近似检索**（`item` 既有索引 `idx_category_status`，分类/信用/溯源完整/价格/关键词筛选排序）；独立检索引擎待量级阈值（单表 >2000 万行 / >20GB）触发后另立变更（**M2 不建**，D4）；公示类供应商信用/红黑榜数据走 CRED「版本化快照」读，PROD 侧只读缓存短 TTL（`trusted` 由 CRED `creditScore` 派生：≥85 → `true`、其余 → `false`；`traceComplete` 随 TRACE 裁剪无权威源，筛选位保留）。
- **冷热归档**：`favorite` >12 月热转冷 OSS（Parquet/压缩），查询走归档快照；`item` 主数据不归档（下架留痕不删行）。
- **审计**：上架审核/下架/强制下架操作审计日志 ≥6 月（WORM/哈希链）。

### 5.6 演进步骤（expand-migrate-contract）

> 任何表结构/分表规则变更按「扩展 → 迁移 → 收缩」执行，禁止破坏性 DDL 直上生产（对齐高并发 §2.6）：
> ① **双写**：新表上线，旧表 + 新表双写（幂等）→ ② **回灌**：历史数据按分片键回灌新表，校验一致性 → ③ **切读**：读流量切新表，旧表降级只读 → ④ **收缩**：观察稳定后下线旧表。

### 5.7 待标定项
> ✅ 2026-09-11 评审定档:共性项(分片阈值 2000 万行/20GB、回拨窗口 W=5s/step=1000、热表 12 个月)已评审通过;带 ★ 项初值已定、压测/运行标定;本表待决项裁决与遗留见 [docs/待评审事项汇总.md](/docs/待评审事项汇总.md) 顶部「⭐ 定档记录(2026-09-11)」与 §6 数据库待标定项。

| 项 | 建议初值 | 裁决方式 |
|---|---|---|
| 分片阈值 | 单表 >2000 万行 / >20GB | 评审 + 数据增长标定 |
| 回拨容忍窗口 W / 号段步长 | W=5s、step=1000 | 评审 + 压测标定（TBD-10） |
| 热表保留月数 | 12 个月 | 评审 |
| 收藏跨月重复检测 | 同月唯一索引 + 近 12 月热表查询 / Redis Set | 评审 + 运行标定 |
| 选品广场「信用分 ≥ 阈值」收敛值（采购决策辅助） | ✅ 已定（2026-09-11）：≥80（同 J-03 候选阈值定档） | 已定档 |
| `item.price` API 输出口径 | ✅ 已定（2026-09-11）：string 小数（openapi 已同步回改，防浮点误差，对齐平台口径） | 已定档 |
| 检索索引策略（M2） | MySQL 近似检索（`item` 既有索引）；独立检索引擎待量级阈值触发后另立变更（M2 不建） | 评审 + 压测 |
| 秒杀凭证 `seckillVoucher` TTL | ★ 15 分钟（与订单待支付窗口对齐） | **待定**：归属 PROD + TRADE 双方，随回补机制（P-30）定档后联合标定 |
| 秒杀活动库存回补机制（TRADE 关单 → PROD 回补） | **待定**（三条候选：事件驱动 / 内部 HTTP 同步 / 对账补偿，见 `docs/联调口径/pending.md` P-30） | 由 PROD 会话 + TRADE 会话裁决，用户拍板后回写 C-16 与本表 |
| Redis 活动余量与 `seckill_sku.sold` 对账周期 | ★ 60s（差额入对账告警，不自动回灌以免越权改库存） | 评审 + 压测标定 |
| 商品 SKU 库存表 `sku`（`sku.stock`）的建模与归属（秒杀 D22 的另一本账） | ✅ 已裁决（本变更 `add-ecommerce-contract`）：落 `sku` 表，列与索引见 §6/§7 | 已裁决（D1）：`sku` 落共享主库、**不分片**；`sku.stock`（普通库存账本）与 `seckill_sku.stock`（活动库存账本）两套账**互不占用（D22）**，回补机制仍待定（P-30） |

---

## 6. 数据字典

> 通用约定：MySQL 8.0，引擎 InnoDB，字符集 utf8mb4；时间 `datetime(3)` 毫秒精度、UTC 存储、输出 Asia/Shanghai；金额 `decimal(18,2)` 存储、API 输出字符串小数（防浮点误差；openapi 价格字段已同步为 string，2026-09-11 终审回改）；数组/内嵌对象用 JSON 列；**枚举值与 openapi.yaml `components.schemas` 一一对应**；附件一律仅存 OSS 对象键；带 ★ 的值为建议初值、待标定（§5.7）。

### 6.1 item（商品目录主数据，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| item_id | bigint UNSIGNED | NO | PK | — | 雪花 ID（`infra-idgen`）；API 输出 `item_` 前缀字符串 |
| supplier_id | varchar(32) | NO | — | — | 供应商编号（引用 `supplier_binding.supplier_id`）；契约 `3005`「供应商未入驻」——语义即「`supplier_binding` 查无该 `supplier_id`」（上架与 `GET /prod/suppliers/{supplierId}`）；无绑定或 `DISABLED` 上架 → 403 + 2002 |
| category | varchar(50) | NO | — | — | 品类（首期农资/食材；强监管品类仅信息撮合 R-09） |
| batch_id | varchar(32) | NO | — | — | 关联批次号（原引用 TRACE.batch）；**TRACE 已随裁剪移除（C-09 废弃）**，列保留存量值、不再跨服务校验；契约 `3006`「批次不存在」**保留编号、本域不产生** |
| name | varchar(100) | NO | — | — | 商品名称 |
| spec | varchar(100) | YES | — | NULL | 规格（可选） |
| price | decimal(18,2) | NO | — | — | 价格（元）；供应商自主定价（R-08 不代定价）；API 输出 string 小数（openapi 已为 string） |
| unit | varchar(20) | NO | — | — | 计价单位 |
| image_keys | JSON | YES | — | NULL | 商品图片 OSS 对象键（仅存键，不存媒体原文） |
| report_keys | JSON | YES | — | NULL | 检测报告 OSS 对象键；报告过期 → 3003 拒绝上架 |
| status | enum('DRAFT','REVIEWING','LISTED','DELISTED','FORCE_DELISTED') | NO | — | DRAFT | 商品状态机：草稿 → 待审核 → 已上架 ⇄ 下架；异常强制下架；审核驳回退回草稿（`REVIEWING → DRAFT`，D1 定案：不新增枚举值） |
| reviewed_at | datetime(3) | YES | — | NULL | 审核时间（REVIEWING → LISTED 时回填） |
| reviewed_by | varchar(64) | YES | — | NULL | 审核人（脱敏展示） |
| delisted_at | datetime(3) | YES | — | NULL | 下架时间（主动/强制下架留痕） |
| delist_reason | varchar(255) | YES | — | NULL | 下架原因（资质临期/投诉激增/主动下架，留痕）；**审核驳回时复用本列记录驳回理由**（D1：以 `status=DRAFT` 与下架原因区分，不新增列） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 创建时间（上架受理） |
| updated_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 最近更新时间（状态机迁移） |

### 6.2 favorite（收藏，按月分表 favorite_YYYYMM）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| favorite_id | varchar(32) | NO | PK | — | 收藏号 `fav_` 前缀 |
| account_id | bigint UNSIGNED | NO | — | — | 收藏采购方（鉴权），**分表键**（与 created_at 组合） |
| target_type | enum('ITEM','SUPPLIER') | NO | — | — | 收藏对象类型 |
| target_id | varchar(64) | NO | — | — | 收藏对象编号（`item_id` / `supplier_binding.supplier_id`；`SUPPLIER` 类型经供应商归属链校验存在性） |
| name | varchar(100) | YES | — | NULL | 收藏对象名称快照（脱敏展示；权威在 item/CRED） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 收藏时间，**分表键** |

> 幂等：UNIQUE KEY `uk_account_target`(`account_id`, `target_type`, `target_id`)——同月表内重复收藏 → 3007；跨月重复检测见 §5.7★。

### 6.3 inquiry（询价工作单，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| inquiry_id | varchar(32) | NO | PK | — | 询价单号 `inq_` 前缀 |
| account_id | bigint UNSIGNED | NO | — | — | 询价采购方（鉴权），越权校验 2002 |
| supplier_id | varchar(32) | YES | — | NULL | 询价供应商（引用 `supplier_binding.supplier_id`；收件箱按供应商归属链隔离，与 `item_id` 二选一或同时） |
| item_id | varchar(32) | YES | — | NULL | 询价商品（可选） |
| content | varchar(1000) | NO | — | — | 询价内容（只撮合不代定价 R-08） |
| quantity | varchar(100) | YES | — | NULL | 用量（可选） |
| budget | varchar(100) | YES | — | NULL | 预算（可选） |
| status | enum('PENDING','RESPONDED') | NO | — | PENDING | 回应状态位（与 `InquiryStatus` 逐字一致；D2=A2 只做「已回应」，不做双向往来对话）：未回应 → 已回应，仅供应商应答可迁移 |
| responded_at | datetime(3) | YES | — | NULL | 应答时间（`status=RESPONDED` 时回填，对应 `InquiryItem.respondedAt`；`PENDING` 为 NULL） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 询价时间 |

### 6.4 辅助结构（ES / Redis / MQ）

| 结构 | 类型 | 说明 |
|---|---|---|
| ~~商品检索索引~~ **M2 不建** | — | 检索加速由 `item` 既有索引承载（选品广场检索：分类/信用/溯源完整/价格/关键词）；独立检索引擎待量级阈值触发后另立变更 |
| Redis 缓存 | Redis | 选品广场热点商品 / 供应商信用只读缓存（短 TTL 30s~30min，版本化）；非业务表 |
| MQ `prod.force_delist` | RabbitMQ | 强制下架事件（资质临期/投诉激增，平台事件触发）→ PROD 消费 → `item` 置 FORCE_DELISTED + 留痕 + 通知，无前端接口。**本变更不实现**（C-12 已废弃，不建消费者/不连 broker）；行与路由键保留以便将来恢复，`prod:force_delist:{eventId}` 幂等键口径同此 |
| Redis 秒杀库存预热 | Redis | `prod:seckill:stock:{actId}:{spec}` → 余量整数；开抢前以 `seckill_sku.stock - sold` 预热；Lua 原子 `DECR`，判 <0 则 `INCR` 回补；售罄保持 0 不再回补 |
| Redis 秒杀一人一单 | Redis | `prod:seckill:user:{actId}:{accountId}` → `SET NX` 占位（不建用户购买记录表）；TTL = 活动 `end_at` 剩余秒数；回补时 `DEL` 允许再抢；丢键以限购 + `sold` 兜底并 P1 告警 |
| Redis 秒杀凭证 | Redis | `prod:seckill:voucher:{voucher}` → Hash(`actId` / `itemId` / `quantity` / `issued_at`)；**一次性核销**（TRADE 建单，C-16 三元校验：一次性 / 未过期 / 与 `itemId` 匹配）；TTL 见 §5.7 |

> 键空间口径：秒杀三类键统一带 **`prod:` 前缀**，与既有 `prod:item:create:{key}`（D8 上架幂等槽位）、`prod:force_delist:{eventId}`（强制下架消费幂等）、`prod:recommend:snapshot:{yyyyMMdd}`（今日推荐快照，写一次不可覆盖）一致——多服务共用同一 Redis 实例时，避免与其它域的 `seckill:*` 键空间互相抢占。

### 6.5 seckill_activity（秒杀活动主表，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| activity_id | varchar(32) | NO | PK | — | 活动编号（业务号 `act_` 前缀）；API 字段 `actId`，示例 `act_20261111001` |
| item_id | varchar(32) | NO | — | — | 关联商品（存 `item_` 前缀字符串，逻辑关联 `item.item_id`，与 `inquiry.item_id` 同口径）；商品不存在 → 3006 |
| seckill_price | decimal(18,2) | NO | — | — | 秒杀价（元）；供应商自主定价、平台不代定价（R-08）；API `seckillPrice` 输出 string 小数 |
| purchase_limit | int UNSIGNED | NO | — | 1 | 每人每活动限购件数（API `purchaseLimit`，账号维度、不按设备/IP；≥1，含未支付已扣件数） |
| status | enum('UPCOMING','ONGOING','ENDED') | NO | — | UPCOMING | 活动状态（与 `SeckillActivityStatus` **逐字一致**）：预告 → 进行中 → 已结束；由 `start_at` / `end_at` 驱动，无前端改状态接口；仅 `ONGOING` 可下单 |
| start_at | datetime(3) | NO | — | — | 开抢时间（API `startAt`；与响应 `serverTime` 配合算倒计时，避免本地时钟漂移） |
| end_at | datetime(3) | NO | — | — | 活动结束时间（API `endAt`） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 创建时间 |
| updated_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 最近更新时间（状态/价格/限购变更留痕） |

> **不设 `total_stock` / `remaining_stock` 冗余列**：API `totalStock` = 该活动全部 `seckill_sku.stock` 之和，`remainingStock` = Σ(`stock` - `sold`)，`soldRatio` = 1 - `remainingStock` / `totalStock`（对齐 `SeckillActivity` 的描述公式）——两套账只认 `seckill_sku`，活动表不复制库存值，避免两份口径漂移。求和范围在单活动内（两表均不分片，无跨分片聚合）。

### 6.6 seckill_sku（活动库存独立账本，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| seckill_sku_id | bigint UNSIGNED | NO | PK | — | 雪花 ID（`infra-idgen`）；**仅内部主键，API 不输出** |
| activity_id | varchar(32) | NO | UK | — | 所属活动（逻辑关联 `seckill_activity.activity_id`，非外键）；联合唯一键第 1 列 |
| spec | varchar(100) | NO | UK | '' | 规格（对齐 `item.spec` / `ItemDetail.spec`）；无规格活动取**空串**而非 NULL，避免唯一索引 NULL 豁免产生重复行；联合唯一键第 2 列 |
| stock | int UNSIGNED | NO | — | 0 | **活动库存总量**（D22 独立账本）：活动分配量，初始化后不变、活动进行中不可改；与商品库存 `sku.stock` 分开记账、互不占用 |
| sold | int UNSIGNED | NO | — | 0 | 已售件数（含未支付已扣件数；取消/超时关单回补时同额回退）；**活动余量 = `stock` - `sold`** |
| version | bigint UNSIGNED | NO | — | 0 | 乐观锁版本号：`sold` 增减一律 `WHERE version = ?` 且 `version = version + 1`，冲突即重读重算（并发扣减热点在 Redis，库层只做最终对账） |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 创建时间 |
| updated_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 最近更新时间 |

> 唯一键：UNIQUE KEY `uk_activity_spec`(`activity_id`, `spec`)——「一活动一规格一行」，重复配置 → 3007。应用层保证 `sold ≤ stock`；`sold` 只能由扣减/回补两条路径改写，**不接受人工改库存**（活动进行中）。

### 6.7 supplier_binding（账户 → 供应商绑定，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| account_id | bigint UNSIGNED | NO | PK | — | ACC 账户号（与 `favorite.account_id` / `inquiry.account_id` 同类型同语义）；账户号由 ACC 权威、本服务不发号 |
| supplier_id | varchar(32) | NO | — | — | 供应商编号（`s_` 前缀，与 `item.supplier_id` / `inquiry.supplier_id` 同宽度）；**普通索引 `idx_supplier_id`（不唯一）**——同一供应商可由多个账户管理（交接/多运营），解析方向永远 `account → supplier` |
| status | enum('ACTIVE','DISABLED') | NO | — | ACTIVE | 绑定状态：`DISABLED` 视为未绑定（越权按 2002）；解绑置 `DISABLED` 留痕、不删行 |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 绑定登记时间（由初始化/运维登记写入，无前端写接口） |
| updated_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 最近更新时间（状态变更留痕） |
| pickup_detail | varchar(200) | YES | — | NULL | **取货点详址**（经营地址）。V4 迁移追加（`V4__supplier_binding_pickup.sql`）；**未登记即空**，MUST NOT 用空串/占位文本冒充 |
| pickup_lng | decimal(10,6) | YES | — | NULL | **取货点经度**（6 位小数）。V4 迁移追加；**未登记即空**，MUST NOT 用 `0` 或默认坐标占位（空值与「经度 0」严格区分） |
| pickup_lat | decimal(10,6) | YES | — | NULL | **取货点纬度**（6 位小数）。V4 迁移追加；口径同 `pickup_lng` |
| cred_subject_id | varchar(64) | YES | — | NULL | **信用主体号权威映射**（CRED 认可的主体号，如 `m_2004`）。V6 迁移追加（`V6__supplier_binding_cred_subject.sql`，P-66 定档方案②）；由**登记方**（Flyway 种子/初始化/运维脚本）写入，是「供应商号 `s_*` → CRED 主体号」的**唯一权威映射**；`NULL`/空白表示无映射，解析点 `CredSubjectResolver` 按无信用分降级（fail-closed），**MUST NOT** 由账户号推断或拼接主体号 |

> **取货点三列（V4 迁移追加）**：`pickup_detail` / `pickup_lng` / `pickup_lat` 三列**全部可空、无默认值、不回填历史行**——「未登记即空，不得占位」（`wire-trade-delivery` design D1）。口径逐条：① 空值与「坐标为 `0`」严格区分，MUST NOT 用 `0` / 空串 / 默认坐标冒充已登记；② 三列**齐备**才算已登记，**部分登记按未登记处理**（内部读返回 `pickup=null`），应用层判定、不在 DDL 兜底；③ 登记由初始化/运维提供（运维脚本），本服务 MUST NOT 自动生成、推断或地理编码坐标；④ 本表不因此新增索引（内部读按已有 `idx_supplier_id` 走），也不新增绑定类 operation。

> **信用主体号权威映射列（V6 迁移追加，P-66 方案②）**：`cred_subject_id` 可空、无默认值，由登记方写入。口径逐条：① 这是「供应商号 `s_*` → CRED 主体号」的**唯一权威映射**，解析点只读该列（`supplier_binding.status=ACTIVE` 的绑定行中第一条非空值）；② **MUST NOT** 由账户号推断拼接（如 `"m_" + accountId`）或截取供应商号尾部数字冒充主体号；③ 有 ACTIVE 绑定且 `cred_subject_id` 非空 → 按该主体号向 CRED 取信用分，推荐快照 / 详情 / 选品等调用面据此取分；④ 无 ACTIVE 绑定、或所有绑定行该列为 `NULL`/空白 → 保持 `UNRESOLVED`，按「无信用分」降级（`creditScore=0` / `trusted=false`），不伪造分数；⑤ 演示种子回填：仅 `(account_id=1002, supplier_id='s_0001', status='ACTIVE') → 'm_2004'`（`cred.merchant 2004`），迁移与种子脚本均幂等且不改其他行；⑥ 不新增索引，保持既有 `PRIMARY KEY(account_id)` + `idx_supplier_id`。

> 键与索引：PK(`account_id`) + 普通二级索引 `idx_supplier_id`(`supplier_id`)，**不再建其他索引**——「按账户取供应商」走 PK 点查、「按供应商列账户」走 `idx_supplier_id` 索引扫描；`supplier_id` **不唯一**（同一供应商可由多个账户管理，交接/多运营无需改历史行）。绑定行只由初始化/运维登记（Flyway 种子或运维脚本）产生。

### 6.8 sku（商品规格与普通库存账本，不分片）

| 字段 | 类型 | 空 | 键 | 默认 | 说明 |
|---|---|---|---|---|---|
| sku_id | bigint UNSIGNED | NO | PK | — | 雪花 ID（`infra-idgen`）；API 输出 `sku_` 前缀字符串（`SkuView.skuId`，防 JS 大数精度） |
| item_id | bigint UNSIGNED | NO | — | — | 所属商品（逻辑关联 `item.item_id`，非外键；与 `item.item_id` 同类型同语义）；**普通索引 `idx_item_id`**——PRD-4 按商品取规格列表（不分页） |
| spec | varchar(100) | NO | UK | '' | 规格名；**无规格取空串**（对齐 `seckill_sku.spec` 的既有约定，不用 NULL，避免唯一索引 NULL 豁免产生重复行）；联合唯一键 `uk_item_spec` 第 2 列 |
| price | decimal(18,2) | NO | — | — | 该规格成交价（元）；供应商自主定价、平台不改写（R-08）；API 输出 string 小数（`SkuView.price`）；`item.price` = 同商品最便宜 SKU 的本列值 |
| stock | int UNSIGNED | NO | — | 0 | **可售库存（普通库存账本，D22）**：与 `seckill_sku.stock`（活动库存账本）**互不占用、互不回补**；回补机制待定（P-30） |
| version | int UNSIGNED | NO | — | 0 | 乐观锁版本号（CAS 机制同 `seckill_sku`，类型按本表体量取 int UNSIGNED）：`stock` 增减一律 `WHERE version = ?` 且 `version = version + 1`，冲突即重读重算 |
| created_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 创建时间（公共审计列，对齐本域其余 6 表的约定） |
| updated_at | datetime(3) | NO | — | CURRENT_TIMESTAMP(3) | 最近更新时间（价格 / 库存变更留痕） |

> 键与索引：UNIQUE KEY `uk_item_spec`(`item_id`, `spec`)——「一商品一规格一行」，既保证规格不重复，也让秒杀活动凭 `(item_id, spec)` **唯一定位**被秒杀的 SKU（D2，故 `seckill_sku` 无需新增 `sku_id` 列）；KEY `idx_item_id`(`item_id`)——商品详情 / PRD-4 规格列表取值（列表不分页，无排序代价）。**两套库存账**：本表 `stock` 是普通库存账本，活动库存账本在 `seckill_sku.stock`，互不占用（D22）。

---

## 7. 表设计说明书

### 7.1 item（商品目录主数据，不分片）

- **用途**：商品上架审核（T-02）/ 选品广场检索（T-03）/ 商品透明详情（T-04）核心主数据——承载商品状态机与审核/下架留痕。
- **主键（策略）**：`item_id` bigint 雪花 ID（`infra-idgen`），API 输出 `item_` 前缀字符串；TRADE 下单商品来源引用。
- **索引**：PRIMARY KEY(`item_id`)；KEY `idx_supplier_status`(`supplier_id`, `status`, `created_at`)——我的商品列表（本人供应商 + 状态筛选）；KEY `idx_category_status`(`category`, `status`)——选品广场 MySQL 回退检索；KEY `idx_status_updated`(`status`, `updated_at`)——审核队列/监管列表。
- **约束**：状态机 `DRAFT → REVIEWING → LISTED ⇄ DELISTED`，异常 `FORCE_DELISTED`（平台事件触发）；资质/报告过期 → 3003 拒绝上架；**供应商归属按 `X-User-Id → supplier_binding.supplier_id`（`status=ACTIVE`）解析**——无绑定行或 `DISABLED` → 403 + 2002，请求体 `supplierId` 与归属不一致 → 403 + 2002；**契约 `3005`「供应商未入驻」语义收紧为「`supplier_binding` 查无该 `supplier_id`」**（用于上架时 `supplierId` 不存在，以及 `GET /prod/suppliers/{supplierId}`）；**契约 `3006`「批次不存在」保留编号、本域不产生**——C-09 裁剪后无批次校验数据源，服务侧不可达，`batch_id` 列保留存量值、不做存在性校验；上架接口级 `Idempotency-Key`；下架仅本人商品（2002）；下架=置状态留痕、不物理删除。
- **安全**：附件仅存 OSS 对象键；审核人 `reviewed_by` 脱敏；无 L1 高敏感字段（不含实名/手机号/证件）；供应商名/信用分等只读引用不落库。
- **生命周期**：主数据不分片、不归档、不物理删除（下架置状态留痕）；审计日志 ≥6 月（WORM/哈希链）。
- **接口映射**：POST /prod/items（上架）、GET /prod/items（广场检索）、GET /prod/items/mine（我的商品）、GET /prod/items/{itemId}（详情）、POST /prod/items/{itemId}/delist（下架）。
- **详情返回口径（TRACE 裁剪后）**：`ItemDetail.traceCode` **不返回**（省略/null，无权威源）；`ItemDetail.batchId` 返回 `item.batch_id` **存量值**、不再校验存在性（`3006` 本域不产生）。

### 7.2 favorite（收藏，按月分表）

- **用途**：采购方收藏商品/供应商（T-21 收藏/询价），收藏后可衔接询价/担保下单。
- **主键（策略）**：`favorite_id` varchar(32) 业务号（`fav_` 前缀），收藏号凭据；分表路由以业务字段 `created_at` 为准。
- **索引**：PRIMARY KEY(`favorite_id`)；KEY `idx_account_created`(`account_id`, `created_at`)——我的收藏列表 + **分片键剪枝**；UNIQUE KEY `uk_account_target`(`account_id`, `target_type`, `target_id`)——重复收藏 3007 幂等键（同月表内）。
- **约束**：对象不存在 → 3006（`SUPPLIER` 类型的供应商存在性以 `supplier_binding` 是否 `ACTIVE` 判定）；重复收藏 → 3007；仅本人收藏可查（2002）；`target_type` 枚举 ITEM/SUPPLIER；按月分表禁跨分片 JOIN/聚合。
- **安全**：`name` 为脱敏快照（权威在 item/CRED）；无高敏感字段。
- **生命周期**：按月分表 `favorite_YYYYMM`；>12 月热转冷 OSS（Parquet/压缩），保留热表 12 个月。
- **接口映射**：POST /prod/favorites（收藏）、GET /prod/favorites（我的收藏列表）。

### 7.3 inquiry（询价工作单，不分片）

- **用途**：采购方向供应商询价（T-21），内容 + 用量/预算（可选），供应商经营端在收件箱回应（M2 页面）；`status` 承载「是否已回应」状态位（D2=A2），只撮合不代定价（R-08）。
- **主键（策略）**：`inquiry_id` varchar(32) 业务号（`inq_` 前缀），询价单号凭据。
- **索引**：PRIMARY KEY(`inquiry_id`)；KEY `idx_account_created`(`account_id`, `created_at`)——本人询价列表（后续列表接口预留）；KEY `idx_supplier_status`(`supplier_id`, `status`, `created_at`)——供应商询价收件箱（按 `status` 筛选 `PENDING`/`RESPONDED`，经营端回应）。
- **约束**：状态机 `PENDING → RESPONDED`——**只有供应商应答才迁移**，迁移同时回填 `responded_at`；采购方不可改状态，无已读/撤回中间态（D2=A2，不做双向往来对话，对话延至 M3）；收件箱按供应商归属链（`X-User-Id → supplier_binding.supplier_id`）隔离、不接收客户端传参（防越权读他人收件箱）；对象不存在 → 3006；仅本人可查（2002）；只撮合不代定价（R-08）；工作单类不分片。
- **安全**：`content` 为采购需求描述（≤1000），无高敏感字段。
- **生命周期**：不分片；审计要求保留 ≥6 月（WORM/哈希链）。
- **接口映射**：POST /prod/inquiries（询价，落 `PENDING`）、GET /prod/inquiries（供应商收件箱，按 `status` 筛选，返回 `InquiryItem.status` / `respondedAt`）。

### 7.4 出方向依赖（跨服务，逻辑关联）

- **数据源（本域自建，替代 TRACE）**：`supplier_binding` 提供**账户 → 供应商多对一**映射，是供应商归属的唯一解析落点——**TRACE 已随裁剪移除（C-09 已废弃）**，原经 TRACE 的「供应商入驻 / 批次 / 溯源码 / 放心标识」依赖一并移除。
- **数据源（只读引用）**：CRED（供应商信用分 `creditScore` 权威、红黑榜 `redblackStatus`（NONE/RED/BLACK）、信用构成 `creditDims`、履约率 `fulfillmentRate`）；**`SupplierProfile.trusted`（放心标识）由 CRED 信用分派生**——`creditScore ≥ 85` → `true`，`60~84` / `< 60` / 无信用分（CRED `404 + 3006`）→ `false`，不阻断列表与详情（该字段为 `SupplierProfile` 必填，缺值不得省略）；**`traceCode`（溯源码）无权威源 → 不返回**（省略/null）；**`qualifications`（资质）无权威源 → 返回空数组 `[]`**，不报错。`redblackStatus` 为 PROD 侧派生口径（`NONE` = CRED 无该主体榜单记录）；CRED 权威字段为 `RedBlackItem.listType`（`RED`/`BLACK`），映射在 PROD 侧完成（口径 `C-10`）。
- **图片审核/OCR**：AICORE（商品图片审核，经内部接口，不落 PROD）。
- **强制下架事件**：MQ `prod.force_delist`（资质临期/投诉激增 → `item` 置 FORCE_DELISTED + 留痕 + 通知，无前端接口）；**本变更不实现**（C-12 已废弃，不建消费者、不连 broker，行与路由键保留以便恢复）；投诉入口走 TICKET（D-02 关联溯源码）。
- **被依赖**：TRADE（普通下单商品来源 `item`）；**秒杀链路**——TRADE 建单可核销 PROD 签发的 `seckillVoucher`（C-16：一次性 / 未过期 / 与 `itemId` 匹配），超时关单触发活动库存回补（机制待定，`docs/联调口径/pending.md` P-30；回补只回 `seckill_sku` 账本，不回调商品库存）。
- **附件**：OSS 前端直传后回传对象键（`image_keys`/`report_keys`），本服务不存媒体原文。

### 7.5 seckill_activity（秒杀活动主表，不分片）

- **用途**：秒杀会场（P-11）的活动主数据——承载 PRD-6 活动列表（进行中 / 预告）与 PRD-7 活动详情（倒计时 / 已抢比例 / 每人限购）；活动价与限购在这里定义，库存不在本表（库存归 `seckill_sku` 独立账本，D22）。
- **主键（策略）**：`activity_id` varchar(32) 业务号（`act_` 前缀），沿用 §5.4 业务号策略、不另建发号器；对齐 openapi 路径参数 `actId` 与示例 `act_20261111001`。
- **索引**：PRIMARY KEY(`activity_id`)；KEY `idx_status_start`(`status`, `start_at`)——会场列表默认排序「进行中在前、预告在后，同状态按开抢时间升序」（P-01 非竞价排序）；KEY `idx_item_created`(`item_id`, `created_at`)——商品维度秒杀历史（详情页「本商品在秒」预留）。
- **约束**：活动不存在 → 3006（404）；非 `ONGOING` 下单 → 3007；`purchase_limit ≥ 1`；`end_at > start_at`（配置期校验）；**状态只由时间驱动**，无前端改状态接口；活动进行中不可改 `stock`（库存列在 `seckill_sku`，改动走库存表并受同一约束）；历史活动不物理删除。
- **安全**：无 L1 高敏感字段（不含实名/手机号/证件）；活动价由供应商自主定价，平台不改写（R-08）；不存在用户维度数据，无需脱敏。
- **生命周期**：不分片、不归档；`ENDED` 后仍可查详情（openapi 明示「活动已结束仍可查详情」）；随活动报表保留，审计 ≥6 个月。
- **接口映射**：GET /prod/seckill/activities（列表，`status` 可筛，缺省进行中 + 预告）、GET /prod/seckill/activities/{actId}（详情，返回 `SeckillActivityDetailResult.activity`）、POST /prod/seckill/activities/{actId}/order（下单入口，实际扣减在 `seckill_sku`）。

### 7.6 seckill_sku（活动库存独立账本，不分片）

- **用途**：秒杀活动库存的**独立账本**（D22 两套账）：`stock` 是活动分配量、`sold` 是已售件数，二者只服务秒杀链路；**与商品库存 `sku.stock` 无任何共享或联动**，活动售罄不清空商品库存、不影响商品页可见性与正常售价售卖。
- **主键（策略）**：`seckill_sku_id` bigint 雪花 ID（`infra-idgen`），仅内部主键、API 不输出；并发控制用 `version` 乐观锁，不用主键或行锁排队（热点压 Redis）。
- **索引**：PRIMARY KEY(`seckill_sku_id`)；UNIQUE KEY `uk_activity_spec`(`activity_id`, `spec`)——「一活动一规格一行」，重复配置 → 3007；活动维度求和（`totalStock` / `remainingStock`）走该唯一键的最左前缀，无需另建索引。
- **约束**：`sold ≤ stock`（应用层保证，扣减/回补两条路径之外禁止改写）；`stock` 初始化后不变、活动进行中不可改；扣减在 Redis Lua 原子完成（`DECR` 判 <0 回补），DB 侧按 `version` 乐观锁落 `sold` 做**最终对账**；跨活动不复用行；两表均不分片，故无跨分片事务/聚合。
- **安全**：无高敏感字段；不存用户标识——**一人一单不落表**（Redis `SETNX`，见 §3），本表不承担用户维度数据，避免画像类数据沉淀（J-07）。
- **生命周期**：不分片；随活动保留 ≥6 个月审计；冷活动随 `seckill_activity` 归档，不物理删除（`sold` 是活动成效与对账依据）。
- **接口映射**：GET /prod/seckill/activities（`totalStock` = Σ`stock`、`remainingStock` = Σ(`stock`-`sold`)、`soldRatio`）、GET /prod/seckill/activities/{actId}（同上 + `myPurchasedQuantity` 取 Redis 一人一单记录件数）、POST /prod/seckill/activities/{actId}/order（扣减 → `SeckillOrderResult{deductStatus=DEDUCTED, remainingStock, seckillVoucher}`）。

### 7.7 supplier_binding（账户 → 供应商绑定，不分片）

- **用途**：**账户 → 供应商多对一**绑定（主数据），是供应商归属解析链的唯一落点——替代已裁剪的 TRACE 供应商归属（**C-09 已废弃**）。网关只注入 `X-User-Id/Role/Mfa/Jti`、全仓无 `X-Supplier-Id`，故归属必须由本域落表解析。
- **主键（策略）**：`account_id` bigint UNSIGNED 直接作 PK——**取自 ACC 账户号，本服务不发号**（不适用雪花 / 业务号前缀，与 `favorite.account_id` / `inquiry.account_id` 同类型同语义）；PK 保证「一个账户只对应一个供应商」，解析方向永远 `account → supplier`。
- **索引**：PRIMARY KEY(`account_id`)；普通二级索引 `idx_supplier_id`(`supplier_id`)——**不唯一**，允许同一供应商由多个账户管理（交接、多运营），避免种子数据/离职交接时改历史行；不再建其他索引。
- **约束**：`status` 仅 `ACTIVE` / `DISABLED`，`DISABLED` 视为未绑定（越权按 2002）；解绑置 `DISABLED` 留痕、不删行；请求体/参数里的 `supplierId` 只做一致性自检，与归属链不一致 → 403 + 2002；**无绑定行或 `DISABLED` 上架 → 403 + 2002**；**绑定行由初始化/运维登记提供**（Flyway 种子或运维脚本），**本变更不新增绑定类 operation**（供应商入驻原属 TRACE，已裁剪）。
- **安全**：无 L1 高敏感字段（仅账户号 + 供应商编号 + 取货点详址（经营地址）/经纬度）；不复制供应商名称/资质（原属 TRACE，已裁剪，不在本表留副本）。
- **取货点（V4 迁移追加，`wire-trade-delivery` design D1）**：`pickup_detail varchar(200) NULL` / `pickup_lng decimal(10,6) NULL` / `pickup_lat decimal(10,6) NULL` 三列承载供应商取货点主数据，**全部可空、无默认值、不回填**——未登记即空、不得占位；三列齐备才算已登记，**部分登记按未登记处理**（内部读给 `pickup=null`，不拼半个取货点）；坐标只由运维登记，本服务不生成、不推断、不做地址地理编码。为什么放在本表：取货点天然属于供应商主数据，而本表已是「账户 → 供应商」的唯一权威映射（放 TRADE 会造出第二份供应商主数据）。
- **接口映射**：无直接前端接口（无绑定类 operation）；被 `POST /prod/items`（上架）、`GET /prod/items/mine`（我的商品）、`POST /prod/items/{itemId}/delist`（下架）、`POST /prod/items/{itemId}/review`（审核）、`GET /prod/inquiries`（询价收件箱）经归属解析链间接使用；服务端间另有 `GET /prod/internal/suppliers/{supplierId}/account`（C-19，卖家账户，只读）与 `GET /prod/internal/suppliers/{supplierId}/pickup`（C-21，取货点，只读）——两者均登记在 `services/prod/docs/openapi.yaml` 的 `x-external-interfaces`，**不进公开 `paths`**、不计入公开 operation 计数，`X-Internal-Token` 鉴权（缺/错 `401 + 2001`），查无绑定行 `404 + 3006`。

### 7.8 sku（商品规格与普通库存账本，不分片）

- **用途**：商品**多规格 + 普通库存账本**（PRD-4 `GET /prod/items/{itemId}/skus`）：一个商品按规格拆行，承载规格级价格与可售库存；`item.price` 收窄为**起售价**、`item.spec` 收窄为**默认规格名**（D1）。
- **主键（策略）**：`sku_id` bigint 雪花 ID（`infra-idgen`），API 输出 `sku_` 前缀字符串（与 `item_id` 同口径：防 JS 大数精度 + 可读）。
- **索引**：PRIMARY KEY(`sku_id`)；UNIQUE KEY `uk_item_spec`(`item_id`, `spec`)——「一商品一规格一行」，重复规格按既有幂等口径拒绝（同 `uk_activity_spec` 的 3007），并作为 D2「秒杀按 `(item_id, spec)` 定位 SKU」的唯一入口；KEY `idx_item_id`(`item_id`)——商品详情 / PRD-4 规格列表（**不分页**，单品规格数有限）。
- **约束**：`stock` 减到 0 即不可售（`available = stock > 0` 由服务端派生，不让前端自算）；`stock` 增减一律 `WHERE version = ?` 乐观锁（CAS 机制同 `seckill_sku`；类型按本表体量取 `int UNSIGNED`，不改 `seckill_sku.version` 的 bigint）；`spec` 非空、无规格取空串；**不变量——`item.price` 恒等于本表该商品最便宜 SKU 的 `price`**（上架/规格维护成组写入 `item` + `sku`，读接口只从 `sku` 取，一条一致性用例断言）；`created_at` / `updated_at` 为公共审计列（`datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)`：创建时间 / 最近更新时间，价格与库存变更留痕，写法与 `seckill_sku` / `supplier_binding` 同款）；本表**不设状态列**，商品下架不删 SKU 行。
- **安全**：无 L1 高敏感字段（仅规格名 / 价格 / 库存）；不存用户维度数据（J-07 画像类数据不落本域）。
- **生命周期**：不分片、不归档、不物理删除（随 `item` 保留）；`sku.stock` 的扣减与回补机制随 P-30 收口，**本变更不裁决回补方案**。
- **接口映射**：GET /prod/items/{itemId}/skus（PRD-4 规格列表，返回 `SkuView{skuId, spec, price, stock, available}`）；间接被 POST /prod/seckill/activities/{actId}/order 经 `(item_id, spec)` 定位引用（D2，**只扣 `seckill_sku` 账本、不占用 `sku.stock`**，D22）。

---

*文档结束 · 与 `services/prod/docs/openapi.yaml`（唯一可手改源）、《高并发架构演进设计》v1.0 §2、《产品设计文档》v1.0（基线） §5.8/§6.4.7、《微服务边界与职责基准》v1.6 §2.8 同步维护。*
