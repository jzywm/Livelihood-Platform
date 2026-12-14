# 商品服务（PROD）能力规范

## Purpose

把商品服务 PROD 从可启动骨架交付为可用服务：以 15 条契约路径（18 个 operation）承载商品上架审核、选品广场、透明详情、收藏询价、今日推荐与秒杀，复用平台公共横切与 CRED/AICORE 两类出向依赖，并以自建绑定表确定供应商归属。

## Requirements

### Requirement: 分层与包结构

PROD MUST 按 07 号规范（`docs/agent-sdlc-standard/docs/07-微服务工程目录分层规范.md`）§6 G-01 的允许集合落位：根级只允许启动类，顶层 MUST 为七个顶层包 `application` / `config` / `controller` / `domain` / `infrastructure` / `repository` / `pojo`，`pojo` 下 MUST 含 `bo` / `dto` / `entity` / `vo` 四子包；依赖方向 MUST 单向（controller → application → domain → pojo，技术实现只由 application 经端口调用），且 MUST NOT 新建顶层 `service` / `mapper` / `handler` / `interceptor` 包。

#### Scenario: 服务启动与健康检查保留

- **WHEN** 以 prod 配置启动 `ProdApplication` 并访问 `/health`
- **THEN** 返回 `code=0` 且标识 `service=prod`，健康检查不依赖业务依赖可用；商品接口在依赖就绪前可独立启动

#### Scenario: 分层结构通过机械校验

- **WHEN** 对 `services/prod` 运行 `scripts/check-java-layering.mjs`
- **THEN** G-01…G-18 全部通过，顶层无 `service` / `mapper` / `handler` / `interceptor` 目录，`pojo` 四子包齐备

#### Scenario: 契约类型与领域类型隔离

- **WHEN** 审阅任一 `@RestController` 的公有返回值
- **THEN** 只出现 `Envelope<*View>` / `PageResult<*View>` / `void`，主键以字符串输出（`itemId` / `favoriteId` / `inquiryId`），MUST NOT 出现 `domain` 类型或 `entity` 直接作为响应

### Requirement: 四处横切

PROD MUST 复用 `services/_common` 的四处横切而不自建：traceId 只读取 `X-Request-Id` 且 MUST NOT 生成；错误响应 MUST 统一经 `ErrorResponse` 输出 `code` / `message` / `data` / `traceId` / `timestamp` 信封，业务码与 HTTP 状态双轨，依赖读超时 MUST 为 `504` + `5002`；上架写路径 MUST 经 `Idempotency-Key` 幂等账本；审核、下架留痕 MUST 经 `HashChainService` 哈希链（强制下架入口随 C-12 废弃，本变更不实现）。

#### Scenario: traceId 合法时原样沿用

- **WHEN** 请求头 `X-Request-Id` 为合法值（1~64 位 `[A-Za-z0-9._-]`）
- **THEN** 响应信封的 `traceId` 与该头一致，MUST NOT 生成新值，并原样向下游透传

#### Scenario: traceId 缺失或非法不拒绝请求

- **WHEN** `X-Request-Id` 缺失、空白或非法
- **THEN** 请求照常处理，响应 `traceId` 为空串，MUST NOT 拒绝请求、MUST NOT 抛异常

#### Scenario: 错误信封与双轨状态码一致

- **WHEN** 业务规则失败（如 `3007`）或依赖读超时
- **THEN** 业务失败返回 HTTP `422` 且 `code=3007`；依赖超时返回 HTTP `504` 且 `code=5002`，`message` 取 `ErrorCode` 默认文案，MUST NOT 退化为 `500` / `5000`

#### Scenario: 幂等账本与存证留痕

- **WHEN** `POST /prod/items` 以同一 `Idempotency-Key` 重放，或审核/下架写入留痕
- **THEN** 重放返回首次 `itemId` 且不新增行（槽位 `prod:item:create:{key}`、TTL 24h；缺键 `1001`、跨场景 `3008`）；留痕以 `genesisHash` 起链、链尾与业务行同临界区写入，并可按 `itemId` 重算校验

### Requirement: 供应商身份与归属

PROD MUST 以自建 `supplier_binding` 表承载账户与供应商的一对一映射：`X-User-Id`（ACC 账户号）经绑定解析出 `supplier_id`，「我的商品」「询价收件箱」「下架」「审核」与上架归属校验 MUST 以该解析结果为准；绑定数据 MUST 由初始化/运维登记提供（Flyway 种子或运维脚本），本变更 MUST NOT 新增绑定类 operation，也 MUST NOT 做「首次上架自动绑定」。

#### Scenario: 我的商品按绑定隔离

- **WHEN** 供应商以 `X-User-Id` 查询 `GET /prod/items/mine`
- **THEN** 先经 `supplier_binding` 解析出 `supplier_id`，只返回该 `supplier_id` 的商品，不返回他人商品

#### Scenario: 上架归属校验

- **WHEN** 提交 `POST /prod/items`，请求体 `supplierId` 在 `supplier_binding` 查无，或已入驻但不是本账号绑定的供应商，或该账号无绑定
- **THEN** 查无该 `supplier_id` 返回 HTTP `422` + `3005`（目标不存在）；已入驻但归属不符或无绑定返回 HTTP `403` + `2002`（身份与目标不一致）；两类均不落库，`supplierId` 与绑定一致时才进入后续校验

#### Scenario: 询价收件箱按绑定隔离

- **WHEN** 供应商查询 `GET /prod/inquiries`
- **THEN** `supplier_id` 只取 `supplier_binding` 由 `X-User-Id` 解析的结果，MUST NOT 接收客户端传入的 `supplierId`，只返回该供应商收到的询价

#### Scenario: 下架与审核归属校验

- **WHEN** 对商品执行 `POST /prod/items/{itemId}/delist` 或 `POST /prod/items/{itemId}/review`
- **THEN** 仅允许操作绑定供应商名下的商品，他人商品返回 HTTP `403` + `2002`；审核另按审核角色校验

#### Scenario: 绑定一对一与登记来源

- **WHEN** 同一 `account_id` 重复登记，或账号从未登记却尝试上架
- **THEN** `account_id` 唯一键保证不产生第二行；未登记账号不自动建行、按 `403` + `2002` 拒绝上架；绑定仅由种子/运维脚本写入，不提供前端 operation

### Requirement: 商品目录读接口

PROD MUST 与 `openapi.yaml` 一致提供商品目录读接口（`GET /prod/items`、`/prod/items/mine`、`/prod/items/{itemId}`、`GET /prod/suppliers/{supplierId}`、`POST /prod/assist`），价格 MUST 以字符串小数输出、按 `decimal(18,2)` 比较，MUST NOT 代定价或自营（R-08）；`traceComplete` MUST 恒为 `false`（C-09 已废弃），`trusted` MUST 由 CRED 信用分派生（≥85 为 `true`，其余为 `false`），`qualifications` 无数据源时返回 `[]`，`traceCode` / `riskNotice` 无数据源时省略（不以 `null` 占位），`batchId` 取 `item` 存量且不校验存在性。

#### Scenario: 选品广场分页与筛选排序

- **WHEN** 携带 `page` / `pageSize` / `category` / `creditMin` / `traceFull` / `priceMin` / `priceMax` / `sortBy` / `sortOrder` / `keyword` 查询，并可选携带 `lng` / `lat`
- **THEN** 返回 `MarketPage`（元素 `MarketItem`），`pageSize` 夹紧不超过 `100`，`sortBy` 只接受 `CREDIT` / `TRACE` / `PRICE` / `PRAISE`，排序非竞价（P-01）；`traceFull=true` 按 `traceComplete` 恒 `false` 处理；有 `lng` / `lat` 时按契约以距离升序，无坐标时回默认排序；MUST NOT 新增契约外响应字段（`distanceKm` 只出现在 `/prod/assist` 的候选）

#### Scenario: 我的商品与越权拦截

- **WHEN** 供应商查询 `GET /prod/items/mine`，`status` 取值 `DRAFT` / `REVIEWING` / `LISTED` / `DELISTED` / `FORCE_DELISTED`
- **THEN** 只返回 `supplier_binding` 解析出的本人 `supplier_id` 名下商品，状态按枚举筛选；伪造他人 `supplierId` MUST 返回 `2002`（HTTP `403`）

#### Scenario: 商品详情聚合与一屏可查

- **WHEN** 查询存在的 `itemId`
- **THEN** 返回 `item` + `supplierProfile`，含 `batchId`（`item` 表存量值，不校验存在性）/ `reportKeys` / `creditScore`；`traceCode` / `riskNotice` 无数据源，省略（不返回 `null` 占位），核心信息一屏可查（R-11）；商品不存在 MUST 返回 HTTP `404` + `3006`

#### Scenario: 供应商主页与采购决策辅助

- **WHEN** 查询 `GET /prod/suppliers/{supplierId}` 或提交 `POST /prod/assist`
- **THEN** 主页返回 `supplierProfile` / `creditDims` / `qualifications` / `items`；`qualifications` 返回空数组 `[]`（C-09 已废弃，无权威数据源），不报错、不阻断详情或列表；信用与信用构成只读 CRED，供应商归属读 `supplier_binding`，`supplierId` 在 `supplier_binding` 查无时返回 HTTP `404` + `3006`；`trusted` 按 `creditScore >= 85` 派生，`60~84` / `<60` / 无信用分（CRED `404` + `3006`）均为 `false` 且不影响列表与详情返回；决策辅助候选须在售、信用分 ≥ `80` 且溯源完整，`trustOnly=true` 只留放心供应商，候选不足时 `insufficient=true` 并给 `notice`，MUST NOT 硬凑或代定价（R-08）

### Requirement: 商品写接口与状态机

`item.status` MUST 保持五值 `DRAFT` / `REVIEWING` / `LISTED` / `DELISTED` / `FORCE_DELISTED`；允许迁移仅 `DRAFT → REVIEWING → LISTED` 与 `LISTED ⇄ DELISTED`、审核驳回 `REVIEWING → DRAFT`；`FORCE_DELISTED` 只保留枚举值与库表约束（平台事件入口随 C-12 废弃，本变更 MUST NOT 实现该迁移）。上架受理 MUST 返回 `REVIEWING`，审核与下架 MUST 留痕，非法或重复迁移 MUST 返回 `3007`；`3006` 的「批次不存在」分支保留编号但本服务 MUST NOT 产生（无批次校验数据源）。

#### Scenario: 上架受理与前置校验

- **WHEN** `POST /prod/items` 通过校验
- **THEN** 返回 `itemId`（`item_` 前缀）+ `status=REVIEWING`；批号格式非法 `1002`、检测报告过期 `3003`、供应商未入驻 HTTP `422` + `3005`（`supplier_binding` 查无该 `supplier_id`），失败均不落库；「批次不存在」`3006` 保留编号但本服务不产生（`batchId` 直接取请求存量、不做存在性校验）

#### Scenario: 审核通过进入已上架

- **WHEN** 审核人对 `REVIEWING` 商品执行 `action=APPROVE`
- **THEN** 状态变为 `LISTED`，回填 `reviewedAt` / `reviewedBy`（脱敏），留痕一条，响应 `ReviewResult` 字段齐全

#### Scenario: 审核驳回不新增终态

- **WHEN** 执行 `action=REJECT` 且 `reason` 为 1~255 字
- **THEN** 状态退回 `DRAFT`，驳回理由写入 `delist_reason` 列并按商品号可追溯；`reason` 缺失或超长 `1002`，商品不在 `REVIEWING` `3007`，越权 `2002`；MUST NOT 新增 `REJECTED` 等第六个枚举值

#### Scenario: 主动下架与留痕

- **WHEN** 供应商对本人 `LISTED` 商品执行 `POST /prod/items/{itemId}/delist`
- **THEN** 状态变为 `DELISTED`，写 `delisted_at` 与下架原因并留痕，返回 `itemId` / `status` / `delistedAt`；重复下架 `3007`，他人商品 `2002`，MUST NOT 物理删除

### Requirement: 收藏与月分表

`favorite` MUST 按 `created_at` 的 UTC 月份落 `favorite_YYYYMM` 月表（分片键 `account_id` + `created_at`）；`GET /prod/favorites` MUST 以 `account_id` 下推做数据隔离（R-03），跨月查询 MUST 在应用层按月归并，MUST NOT 生成跨月 UNION、跨分片 JOIN/聚合/事务；同月重复收藏 MUST 返回 `3007`。

#### Scenario: 收藏写入与重复判定

- **WHEN** 提交 `POST /prod/favorites`，`targetType` 取 `ITEM` 或 `SUPPLIER`
- **THEN** 按 `createdAt` 的 UTC 月份写入对应 `favorite_YYYYMM`，返回 `favoriteId`（`fav_` 前缀）；同月重复收藏 `3007`；仅 `ITEM` 类型的收藏对象不存在返回 `3006`，`SUPPLIER` 类型不校验存在性（C-09 裁剪）

#### Scenario: 我的收藏列表数据隔离与跨月归并

- **WHEN** 查询 `GET /prod/favorites`（`page` / `pageSize` / `targetType`）
- **THEN** 只返回本人 `account_id` 的收藏行（他人收藏零返回，R-03），跨月按单表查询逐月归并分页与 `total`，抓取的 SQL MUST NOT 出现 `UNION` 或跨分片 `JOIN`

#### Scenario: 跨月重复收藏去重

- **WHEN** 同一 `account_id` + `targetType` + `targetId` 在相邻两个月再次收藏
- **THEN** 按「当月 + 上月」两张热表各一次单表查询命中并返回 `3007`，MUST NOT 以跨月 UNION 或全表扫描判定；收藏号 MUST 由全局唯一号源生成，跨月不重复

### Requirement: 询价工作单

`POST /prod/inquiries` MUST 创建 `inq_` 前缀询价单（`content` 必填且不超过 1000 字，`supplierId` / `itemId` 二选一或同时），对象不存在 MUST 返回 `3006`；`GET /prod/inquiries` MUST 是供应商只读收件箱，收件箱归属 MUST 经 `supplier_binding` 由 `X-User-Id` 解析且 MUST NOT 接收客户端传入的 `supplierId`，`status` 取 `PENDING` / `RESPONDED`，且 MUST NOT 提供双向往来对话写入口。

#### Scenario: 创建询价

- **WHEN** 提交合法 `content`（可带 `supplierId` / `itemId` / `quantity` / `budget`）
- **THEN** 返回 `inquiryId`（`inq_` 前缀）+ `status=PENDING`，落 `inquiry` 单表；被询价对象不存在 `3006`；`content` 超过 1000 字被参数校验拒绝（HTTP `400`）且不落库

#### Scenario: 供应商收件箱只读隔离

- **WHEN** 供应商查询 `GET /prod/inquiries`（`page` / `pageSize` / `status`）
- **THEN** `supplier_id` 只取 `supplier_binding` 由 `X-User-Id` 解析的结果，仅返回本人收到的询价并可按 `PENDING` / `RESPONDED` 筛选；客户端传入的 `supplierId` 不参与过滤；越权按 HTTP `403` 处理；不提供回应写接口

### Requirement: 今日推荐

`GET /prod/items/recommended` MUST 复用 `MarketPage` / `MarketItem` 形状而不建第二套 schema，按非竞价、信用加权排序（P-01），MUST NOT 做基于行为画像的个性化（R-07）；推荐快照 MUST 每日 02:00（`Asia/Shanghai`）刷新并以快照版本号隔离自然日；交付后 MUST 由真实数据替换前端 mock（P-12），页面结构不变。

#### Scenario: 推荐卡片流结构与筛选

- **WHEN** 携带 `page` / `pageSize` / `category` 查询今日推荐
- **THEN** 返回 `MarketPage`，元素字段与选品广场同构（`creditScore` / `traceComplete` 可供前端渲染透明理由标签），MUST NOT 返回契约外字段

#### Scenario: 快照刷新与跨日隔离

- **WHEN** 到达每日 02:00（`Asia/Shanghai`）或请求跨自然日边界
- **THEN** 生成当日快照并以快照版本号区分，同一次请求只读同一版本，缓存键含版本号，MUST NOT 跨日混批

#### Scenario: 由 mock 切真实数据

- **WHEN** 服务端交付后前端把首页数据源由 mock 切到真实接口
- **THEN** 响应形状与 mock 一致、页面结构不变（P-12 收口）；数据不足时返回可渲染的合法 `MarketPage`，MUST NOT 报 `500` 或降级为契约外结构

### Requirement: 出向依赖

CRED / AICORE 两类出向依赖 MUST 经内部接口直连并携带 `X-Internal-Token`：CRED 只读取数，AICORE 只做异步审核任务提交与结果轮询；两者 MUST NOT 被写入、MUST NOT 落权威数据副本；读超时 MUST 取 `PROD_CRED_READ_TIMEOUT_MS` / `PROD_AICORE_READ_TIMEOUT_MS` = `2000` / `3000`，超时 MUST 返回 HTTP `504` + `5002` 且 MUST NOT 整页失败；TRACE 已随 C-09 废弃，本服务不接该依赖；`PROD_DEP_STUB` 缺省 `false`、仅字面量 `true` 启用且与 `@Profile("stub")` 互斥，生产构建物 MUST 检索不到 stub 标识。向 CRED 索取信用分前 MUST 先解析出 CRED 认可的主体号；解析不出时 MUST 按「无信用分」降级，MUST NOT 把本域供应商号原样送去、也 MUST NOT 因此让读接口整体失败。

#### Scenario: 信用主体号在单一解析点确定

- **WHEN** 任一读接口需要展示某个供应商的信用分
- **THEN** 该供应商号 MUST 经同一个解析点换算为 CRED 认可的主体号，六个调用面（商品详情、选品广场、供应商档案、决策辅助、秒杀列表、秒杀详情）MUST NOT 各自实现换算；解析结果 MUST 为三种之一 —— `已解析`（送出主体号）、`未解析`（本域无权威映射）、`无档案`（CRED 明确无该主体记录）；`已解析` 之外的两态 MUST 按「无信用分」呈现，且 MUST 打一条含供应商号的 WARN

#### Scenario: CRED 只读与信用缺失降级

- **WHEN** 取信用分、信用构成与红黑榜
- **THEN** 使用源字段 `score` / `dims`，PROD 侧映射为 `creditScore` / `creditDims`；`redblackStatus` **由信用分阈值派生**（`creditScore ≥ 85` → `RED`、`< 60` → `BLACK`、其余或无信用分 → `NONE`）——`GET /cred/redblack` 契约只有分页榜单（`page`/`pageSize`/`type`/`listType`/`category`，**没有按主体查询的参数**），无法按 `subjectId` 取单条，故不在 PROD 侧调用它，阈值与 CRED 公示口径（红榜 ≥85 / 黑榜 <60）一致；CRED `404` + `3006`（该主体无信用分）时标签置「无信用分」、`creditScore` 取保守值 `0`、`trusted` 为 `false`，MUST NOT 伪造分数、MUST NOT 阻断列表或整页；CRED 超时 / 熔断返回 `504` + `5002` 整体失败（`creditScore` 为契约必填、无 `null` 位置，不降级），MUST NOT 静默置 `0` 冒充「无信用分」

#### Scenario: 依赖返回不可用的请求形态

- **WHEN** 读 CRED 返回 `400` + `1002`（主体号形态非法）或其他非 `404` / 非超时的错误
- **THEN** MUST NOT 折成 `504` + `5002`，MUST 按 `未解析` 降级（`creditScore` 取 `0`、`trusted` 为 `false`）并记 WARN 暴露该供应商号——`504` 语义保留给真正的超时与熔断，MUST NOT 把上游拒绝伪装成依赖不可用

#### Scenario: 解析口径未被证明时的边界

- **WHEN** 「本域供应商号 → CRED 主体号」的换算规则尚未由 CRED 侧书面确认
- **THEN** 该映射 MUST 按 `未解析` 处理（fail-closed），MUST NOT 用「账户号加前缀」「供应商号尾部数字截取」一类推断拼接冒充权威映射；待 CRED 定档后放开，并须有单测锁定换算值

#### Scenario: AICORE 图片审核与只标记不决策

- **WHEN** 提交 `POST /aicore/vision/reviews` 或 `POST /aicore/ocr`
- **THEN** 视觉审核受理码为 `200` 并返回 `taskId`，结果经 `GET /aicore/tasks/{taskId}` 轮询 `VisionReviewResult`（该 schema 无 `status` 字段）；AI 只输出疑似标记与置信度，MUST NOT 直接改写商品终态（R-05/C8）；通道失败返回 HTTP `502` + `4003` 并转人工复核，超时 `504` + `5002`

#### Scenario: 依赖桩边界与契约一致

- **WHEN** `PROD_DEP_STUB` 未设置、空串或 `false`，或设为字面量 `true`
- **THEN** 前者走真实依赖、后者启用 `@Profile("stub")` 桩；桩与生产 profile 互斥，生产构建物与配置中 stub 标识命中数为 `0`；桩返回 MUST 与 `openapi.yaml` 的字段名、嵌套与必填性一致

### Requirement: 秒杀、配置与契约补链

秒杀三 operation MUST 与契约一致：`GET /prod/seckill/activities`、`GET /prod/seckill/activities/{actId}`、`POST /prod/seckill/activities/{actId}/order`；活动与活动库存 MUST 真实落 `seckill_activity` / `seckill_sku` 两表，活动状态取 `UPCOMING` / `ONGOING` / `ENDED`，活动库存 `seckill_sku.stock` 独立分配（D22，只扣活动账本、不动商品库存）。配置 MUST 按 E-17~E-22 落值，契约、生成物与测试基线 MUST 保持同一口径。

#### Scenario: 秒杀活动列表与详情

- **WHEN** 查询活动列表（`status` 缺省返回进行中 + 预告）或活动详情
- **THEN** 活动读 `seckill_activity` 表：列表按进行中在前、同状态按 `startAt` 升序，列表元素为 `SeckillActivity` 形状（其内嵌 `item` 字段复用 `MarketItem`，不得把活动元素直接当成 `MarketItem`）；详情返回 `serverTime` / `soldRatio` / `purchaseLimit` / `myPurchasedQuantity`，`ENDED` 仍可查但不可下单；活动不存在 `404` + `3006`

#### Scenario: 扣活动库存与限购

- **WHEN** 活动为 `ONGOING`、`quantity` 为不小于 1 的整数且未超账号维度限购
- **THEN** 在 `seckill_sku.stock` 活动账本上扣减，Redis 预热 + 原子扣减与 `SETNX` 保证每账号每活动一单，返回 `seckillVoucher` / `orderId` / `remainingStock`（`deductStatus=DEDUCTED`），商品库存不变；活动非 `ONGOING`、售罄或超限购 `3007`，`quantity` 非法 `1002`，活动不存在 `3006`

#### Scenario: 环境变量与端口口径

- **WHEN** 以缺省配置启动或检查 `.env.example` 与 `application.yml`
- **THEN** 端口为 `8086`（`SERVER_PORT` 可覆盖）、两项读超时为 `2000` / `3000`（CRED / AICORE）、`PROD_DEP_STUB` 缺省 `false`；变量名与 E-17~E-21 的回写后口径一致，模板不含真实密钥

#### Scenario: 契约与生成物保持同步

- **WHEN** 契约新增或修改 path、参数或 schema，或核对端点函数覆盖
- **THEN** `prod.d.ts` 重生成且端点函数与 16 个 operation 一一对应（含 `GET /prod/inquiries` 与 `POST /prod/items/{itemId}/review`）；`openapi.yaml` 的 `MarketItem.traceComplete` 注释 MUST 标注「C-09 已废弃」；`check-contract-drift.mjs` 输出中 `prod OK 16 个 operation` 行成立（整体退出码受 `delivery` 既存漂移影响，不作为本变更判据）；`test-plan.md` 的 operation/path 计数与 §6.1 映射回写为契约实况

### Requirement: 供应商绑定承载取货点坐标

`supplier_binding` MUST 提供取货点主数据三列：`pickup_detail`（`varchar(200)`）、`pickup_lng`（`decimal(10,6)`）、`pickup_lat`（`decimal(10,6)`），三列 MUST 允许 `NULL`（未登记即空，MUST NOT 用 `0` 或默认坐标占位）。登记由初始化/运维提供，本服务 MUST NOT 自动生成或推断坐标。

#### Scenario: 已登记取货点

- **WHEN** 运维为某供应商绑定行登记了三个字段
- **THEN** 内部读接口返回该三字段，且经纬度与登记值逐字一致

#### Scenario: 未登记取货点

- **WHEN** 供应商绑定行存在但三列为 `NULL`
- **THEN** 绑定本身 MUST 仍然有效（供应商归属解析不受影响），内部读接口返回 `pickup: null`

### Requirement: 服务端内部读返回供应商取货点

系统 SHALL 提供服务端间只读接口 `GET /prod/internal/suppliers/{supplierId}/pickup`，鉴权 MUST 使用 `X-Internal-Token`（缺失或无效返回 `401 + 2001`）。该路径 MUST NOT 进入公开 `paths`、MUST NOT 经网关暴露。

响应 MUST 为：`supplierId`、`status`（`ACTIVE` / `DISABLED`）、`pickup`（三项齐备时为对象，未登记时为 `null`）。`supplierId` 未绑定时 MUST 返回 `404 + 3006`，MUST NOT 用空对象表达。

#### Scenario: 读取已登记坐标

- **WHEN** TRADE 携带正确内部 Token 读取已登记取货点的供应商
- **THEN** 返回 `200`，`pickup` 含 `detail` / `lng` / `lat`

#### Scenario: 供应商未绑定

- **WHEN** 读取一个 `supplier_binding` 中不存在的供应商号
- **THEN** 返回 `404 + 3006`

#### Scenario: 缺少内部 Token

- **WHEN** 请求不带 `X-Internal-Token` 或值不正确
- **THEN** 返回 `401 + 2001`，MUST NOT 返回任何取货点字段
