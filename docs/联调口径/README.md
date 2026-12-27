# 跨会话联调口径登记处

> **一句话**:凡是「还没做成、又必须和别人对齐」的东西——接口地址、环境变量、字段名与类型、错误码、枚举、端口、依赖地址——都登记在这里。任何 agent / 会话涉及这些内容时,**一律按本登记处的口径设计,不得自行拍值**。

## 1. 这个目录解决什么问题

- 同一个值,A 会话写 `/api`、B 会话写 `/api/v1`,联调当天才发现对不上;
- 未定档的值散落在代码注释、聊天记录、评审台账里,下个会话把同一件事重新发现一遍;
- 结论没有出处,改一处漏三处。

**与 `docs/待评审事项汇总.md` 的分工**:那边是「等人拍板的需求/设计评审台账」;这里是「已定与未定的**联调口径**唯一出处」,两边互相引用、不互相复制。

## 2. 文件与编号

| 文件 | 编号 | 装什么 |
|---|---|---|
| `README.md` | — | 索引、状态看板、使用方式(本文件) |
| `pending.md` | `P-xx` | 未完成 / 待确认 / 待联调事项,含**默认取值** |
| `contract.md` | `C-xx` | 接口契约:方法 + 路径、鉴权、字段、错误码、枚举 |
| `env.md` | `E-xx` | 环境变量、端口、依赖地址 |
| `changelog.md` | — | 每次口径变更一行,只追加 |

编号规则:`P-01`、`C-01`、`E-01` 两位序号,**一经分配不复用**;废弃只改状态,不删行。

## 3. 状态

| 状态 | 含义 | 约束 |
|---|---|---|
| `待定` | 口径未确认,但已有「默认取值」在跑 | **必须**写清待确认人与里程碑;默认值必须标 ★ |
| `已定` | 人已确认,值定档,尚未落地 | 落地后改 `已落地` |
| `已落地` | 代码 / 文档与登记表一致 | 长期保持 |
| `已废弃` | 不再使用 | 保留行,可追溯 |

## 4. 三个动作(与 `integration-contract` 技能一致)

**① 设计前——先读**
读本文件 §5 索引 → 命中 `C/E` 条目:直接用它的值,不再二次判断;命中 `P` 条目:用它的**默认取值**,并在引用处标注 `口径 P-xx`。

**② 缺就登记——不许静默发明**
要用的值在任何条目里都没有 → 先在 `pending.md` 建一行 `P-xx`(状态 `待定`、默认取值标 ★、写清影响面与待确认人),**再**按默认值实现。5 行的成本,换下个会话不返工。

**③ 收尾回写**
`待定 → 已定 → 已落地` 改状态;新增环境变量必须同时写进对应 `.env.example`;改字段 / 错误码同步 `C` 条目;`changelog.md` 追一行(日期 / 编号 / 变更 / 影响面 / 确认人)。

**冲突时**:代码、openapi、`.env.example` 是实现,**本登记表是口径**。发现不一致 → 以登记表为准修正;若登记表本身错 → 先改登记表,再同步所有引用处,一条 `changelog` 记完全部影响面。**禁止两处并存**。

## 5. 索引看板

| 编号 | 一句话 | 状态 | 影响面 | 更新 |
|---|---|---|---|---|
| P-01 | 前端 API base 是否含 `/v1`:`.env.example` 写 `/api`,网关谓词要 `/api/v1/**` | 待定 ★ | root `.env.example`、apps/pc 全部请求、ACC 刷新 Cookie | 2026-11-11 |
| P-02 | 金额字段类型:CRED 价目表 `price` 已统一为 string 小数;TRADE/SETTLE 仍待定 | 已裁决/生效（CRED 价目表 `price` = string 小数,2026-12-17;TRADE/SETTLE 仍待定） | `services/cred/docs/openapi.yaml`、`packages/api-client/src/generated/cred.d.ts`、CRED 价目接口、前端金额组件、TRADE/SETTLE 对账（delivery 半条随 `/delivery/quote` 裁剪作废） | 2026-12-17 |
| P-03 | AICORE OCR 成功码:`202`(openapi 权威) vs `200`(Apifox 产物) | 待定 ★ | aicore openapi、前端 OCR 分支 | 2026-11-11 |
| P-04 | 习惯因素码:PROFILE 与 AICORE 各 10 值,3 个码不一致 | 已定 | profile/aicore openapi、画像页 | 2026-11-11 |
| P-05 | 网关未启用 delivery 路由(前端调报价会 404/502) | 已收口 | gateway 配置、apps/pc 报价入口 | 2026-11-11 |
| P-06 | `apps/miniprogram` 模板已建(2026-11-29);`services/delivery` 模板已存在(2026-11-21 入库),两处均已收口 | 已落地 | root `.env.example`、apps/miniprogram、services/delivery | 2026-11-29 |
| C-01 | 前端 → 网关 → 各服务的统一入口与错误信封 | 已定 | 全部前端、全部服务 | 2026-11-11 |
| C-02 | PC → DELIVERY 报价 `POST /api/v1/delivery/quote` | 已定 | apps/pc、delivery、gateway 路由 | 2026-11-11 |
| E-01 | `VITE_API_BASE_URL`(前端唯一入口地址;作用域 2026-11-26 由 `apps/pc` 扩至 `apps/pc` + `apps/miniprogram`,小程序须绝对地址;2026-11-29 起两端各有独立模板) | 待定 ★ | apps/pc、apps/miniprogram | 2026-11-29 |
| E-02 | `VITE_API_TIMEOUT_MS`(前端请求超时) | 已定 | apps/pc | 2026-11-11 |
| E-03 | `VITE_MAP_KEY`(地图 key,只在前端) | 已定 | apps/pc | 2026-11-11 |
| E-04 | `GATEWAY_ACC_URI`(网关转发 ACC 的地址) | 已定 | services/gateway | 2026-11-11 |
| E-05 | `GATEWAY_JWT_SECRET`(网关签名密钥) | 已定 | services/gateway | 2026-11-11 |
| E-06 | `GATEWAY_STORE`(网关会话存储模式) | 已定 | services/gateway | 2026-11-11 |
| E-07 | `AICORE_INTERNAL_TOKEN`(内部调用鉴权) | 已定 | services/aicore | 2026-11-11 |
| E-08 | `ASSIST_INTERNAL_TOKEN`(内部调用鉴权) | 已定 | services/assist | 2026-11-11 |
| E-09 | 端口分配表(8080~8089 / 9000 / 6379 / 3306;8086 PROD 网关路由已启用 `ready: true`) | 已定 | 全部服务 | 2026-11-26 |
| P-07 | CIVIC 五项出向依赖(ACC/CRED/DASH/TICKET/OSS)的真实值未提供,现用模拟值 | 已废弃（随裁剪移除,编号保留不复用） | `services/civic/.env.example`、civic design D12、scope 表 4、EVIDENCE §8 | 2026-11-10 |
| P-08 | civic 路由随服务裁剪移除(原「网关未启用 civic 路由」已失效) | 已废弃（2026-11-21：civic 随裁剪移除，路由已删） | gateway 配置、全部 CIVIC 调用方 | 2026-11-21 |
| C-03 | CIVIC → ACC 只读(实名状态/账号归属) | 已废弃（随裁剪移除,编号保留不复用） | services/civic、services/acc | 2026-11-10 |
| C-04 | CIVIC → CRED 信用分(榜单加权) | 已废弃（随裁剪移除,编号保留不复用） | services/civic、services/cred | 2026-11-10 |
| C-05 | CIVIC → DASH 事件上报 | 已废弃（随裁剪移除,编号保留不复用） | services/civic、services/dash | 2026-11-10 |
| C-06 | CIVIC → TICKET 恶意点评申诉(与 civic design「只跳转」冲突待定) | 已废弃（随裁剪移除,编号保留不复用） | services/civic、services/ticket | 2026-11-10 |
| C-07 | PC → OSS 直传,CIVIC 只存对象键 | 已废弃（随裁剪移除,编号保留不复用） | apps/pc、services/civic、OSS | 2026-11-10 |
| E-10 | `CIVIC_*_BASE_URL`(四项出向依赖地址) | 已废弃（随裁剪移除,编号保留不复用） | services/civic | 2026-11-10 |
| E-11 | `CIVIC_*_INTERNAL_TOKEN`(四项内部 Token) | 已废弃（随裁剪移除,编号保留不复用） | services/civic | 2026-11-10 |
| E-12 | `CIVIC_*_READ_TIMEOUT_MS`(五项读取超时,已按 U4 定档) | 已废弃（随裁剪移除,编号保留不复用） | services/civic | 2026-11-10 |
| E-13 | `CIVIC_OSS_ENDPOINT` / `_BUCKET` / `_SIGN_MODE` | 已废弃（随裁剪移除,编号保留不复用） | services/civic | 2026-11-10 |
| E-14 | `CIVIC_OSS_ACCESS_KEY_ID` / `_SECRET` | 已废弃（随裁剪移除,编号保留不复用） | services/civic | 2026-11-10 |
| E-15 | `SERVER_PORT`(CIVIC 占 8085) | 已废弃（随裁剪移除,编号保留不复用） | services/civic | 2026-11-10 |
| E-16 | `VITE_MSW_ENABLED`(9 个无后端服务的联调开关,默认关) | 已落地 | apps/pc、root `.env.example` | 2026-11-17 |
| E-17 | `SERVER_PORT`(PROD 服务端口 8086;沿用 acc/cred/delivery/profile 的无前缀惯例) | 已落地 | services/prod、E-09 端口表、P-16 转发地址 | 2026-11-26 |
| E-18 | `PROD_DEP_STUB`(PROD 依赖桩开关,缺省 `false`;等价 `-Pstub` + `spring.profiles.active=stub`) | 已落地 | services/prod(与生产 profile 互斥) | 2026-11-26 |
| E-19 | `PROD_CRED_BASE_URL` / `PROD_AICORE_BASE_URL`(CRED `http://localhost:8085` / AICORE `http://localhost:8083`;TRACE 随 C-09 废弃) | 已落地 | services/prod、C-10 / C-11 | 2026-11-26 |
| E-20 | `PROD_CRED_INTERNAL_TOKEN` / `PROD_AICORE_INTERNAL_TOKEN`(`X-Internal-Token`;TRACE 随 C-09 废弃) | 已落地 | services/prod | 2026-11-26 |
| E-21 | `PROD_CRED_READ_TIMEOUT_MS` / `PROD_AICORE_READ_TIMEOUT_MS`(CRED `2000` / AICORE `3000`;TRACE 随 C-09 废弃) | 已落地 | services/prod | 2026-11-26 |
| E-22 | `PROD_MQ_URI`(随 C-12 废弃不适用;编号保留不复用) | 已废弃(随 C-12 废弃不适用) | services/prod、MQ、DASH/TICKET | 2026-11-26 |
| P-09 | `openapi.apifox.json` 无本地生成工具,契约改动后只能等平台重导出 | 待定 ★ | 全部 `services/*/docs/openapi.apifox.json`、`implement-civic-service` 1.1/8.4 | 2026-11-10 |
| P-10 | cred 路由已启用（2026-11-21）；trace/ticket 随裁剪废弃(prod 已拆至 P-16) | 部分收口（2026-11-21：`cred` 路由已启用；`trace`/`ticket` 随裁剪废弃） | gateway 配置、apps/pc 首页、3 服务调用方 | 2026-11-17 |
| P-11 | CIVIC-17 后端 M3 未实现,首页 mock 先行(用户裁决 #1) | 待定 ★ | apps/pc 首页、services/civic | 2026-11-16 |
| P-12 | PROD-11 今日推荐已落地(`GET /prod/items/recommended`,契约 C-08;每日 `02:00` `Asia/Shanghai` 快照) | 已落地 | apps/pc 首页、services/prod、C-08 调用方 | 2026-11-26 |
| P-13 | 首页榜单卡跳转目标页 S-19/S-23 未交付(用户裁决 #5);路由已于 2026-11-19 登记(M2/M3)并落统一占位页,目标页本体待交付 | 已定(路由已落地) ★ | apps/pc 首页、路由注册表 | 2026-11-19 |
| P-14 | CRED-14 无「本周」筛选参数,红黑榜卡文案口径 | 待定(CRED 侧已按契约现有字段实现,契约缺口待升版) ★ | apps/pc 首页、services/cred | 2026-11-21 |
| P-15 | ACC-09 `role` 单值 vs 一人多角色(roles/primaryRole 待补) | 待定 ★ | apps/pc 首页、routing 变更、services/acc | 2026-11-16 |
| P-16 | 网关 `prod` 路由已启用(`http://localhost:8086`,`ready: true`) | 已落地 | gateway 配置、apps/pc 首页、services/prod(C-08 调用方) | 2026-11-26 |
| P-17 | PROD 两项出向依赖(CRED / AICORE)真实地址与内部 Token 未提供,现用本地缺省值与占位(TRACE / MQ 随 C-09 / C-12 废弃,出范围) | 待定 ★ | services/prod、E-19 / E-20 / E-21、C-10 / C-11 | 2026-11-26 |
| P-18 | CRED-02 找好店缺在售商品/位置距离/排序参数(参数表与 description 自相矛盾) | 待定(CRED 侧已按契约现有字段实现,契约缺口待升版) ★ | apps/pc S-01、services/cred(CRED-02)、`mocks/handlers/cred.ts` | 2026-11-21 |
| P-19 | CRED-14 红黑榜缺实时排队/降权分流字段 | 待定(CRED 侧已按契约现有字段实现,契约缺口待升版) ★ | apps/pc S-04、services/cred(CRED-14) | 2026-11-21 |
| P-20 | CRED-04 一店一档缺溯源/后厨入口标识与商户本人身份字段 | 待定(CRED 侧已按契约现有字段实现,契约缺口待升版) ★ | apps/pc S-02、services/cred(CRED-04) | 2026-11-21 |
| P-21 | `category` 无枚举字典,前端只能自持码表:S-01 找好店取 `@minsheng/shared` 码表下拉(空值=全部不筛,口径 P-64),S-04 红黑榜仍自由文本原样透传(口径 P-21)(CRED-02 / CRED-14) | 待定(CRED 侧已按契约现有字段实现,契约缺口待升版) ★ | apps/pc S-01/S-04 品类筛选、services/cred | 2026-11-21 |
| P-22 | civic 随裁剪移除，路由已删（原「未开放路由」已失效）,`/civic/posts` 动态流只走 MSW(与 P-08 并存,**不挂 P-10**) | 已废弃（2026-11-21：随 P-08 一并失效，civic 服务与路由均已移除） | gateway 配置、apps/pc S-02、`mocks/handlers/civic.ts` | 2026-11-21 |
| C-08 | PC → PROD 今日推荐 `GET /api/v1/prod/items/recommended`(契约已定,依赖 P-16/P-12) | 已定 | apps/pc、services/prod、gateway 路由 | 2026-11-16 |
| C-09 | PROD → TRACE 只读取数(供应商信用档案 + 溯源码全链时间轴,直连不经网关) | 已废弃（随裁剪移除,编号保留不复用） | services/prod、services/trace | 2026-11-17 |
| C-10 | PROD → CRED 只读取数(信用分 / 红黑榜,推荐与榜单信用加权的唯一权威输入) | 待定 ★ | services/prod、services/cred | 2026-11-17 |
| C-11 | PROD → AICORE 出向异步任务(图片合规审核 / 报告 OCR,受理返 taskId 后轮询取结果) | 待定 ★ | services/prod、services/aicore | 2026-11-17 |
| C-12 | 事件 `prod.force_delist`:DASH / TICKET 生产 → PROD 唯一消费(强制下架,6 字段事件体三方同签) | 已废弃（随裁剪移除,编号保留不复用） | services/dash、services/ticket、services/prod、MQ | 2026-11-17 |

| E-23 | `CRED_DB_URL` / `CRED_DB_USER` / `CRED_DB_PASSWORD`（CRED 本地 MySQL） | 待定 ★ | services/cred/.env.example、CredProperties | 2026-11-21 |
| E-24 | `CRED_REDIS_URI`（CRED 本地 Redis ≥6.2） | 待定 ★ | services/cred/.env.example、CredProperties | 2026-11-21 |
| E-25 | `CRED_*_BASE_URL` / `CRED_*_READ_TIMEOUT_MS`（ACC/AICORE/EMP/TRACE/DASH） | 待定 ★ | services/cred/.env.example、端口 stub | 2026-11-21 |
| E-26 | `CRED_INTERNAL_TOKEN`（`X-Internal-Token` 共享值） | 待定 ★ | services/cred/.env.example、InternalTokenFilter | 2026-11-21 |
| E-27 | `CRED_OSS_*`（对象键 stub，不接真实桶） | 待定 ★ | services/cred/.env.example、StubOssPort | 2026-11-21 |
| E-28 | `CRED_CRYPTO_KEY` / `CRED_HMAC_KEY`（L1/L2 加密与指纹） | 待定 ★ | services/cred/.env.example、CredProperties | 2026-11-21 |
| E-29 | `CRED_INSTANCE_ID` / `CRED_WORKER_ID` / `CRED_IDEMPOTENCY_TTL` / `CRED_ALLOW_IN_MEMORY_REDIS` | 已定 | services/cred/.env.example、CredProperties | 2026-11-21 |
| E-30 | `EMP_SERVER_PORT` / `EMP_ACC_BASE_URL` / `EMP_CRED_BASE_URL` / `EMP_SETTLE_BASE_URL` / `EMP_INTERNAL_TOKEN`（EMP 服务变量组） | 已废弃（随裁剪移除,编号保留不复用） | services/emp | 2026-11-21（2026-11-29 索引补登） |
| E-31 | `GATEWAY_CRED_URI` / `GATEWAY_ASSIST_URI` / `GATEWAY_AICORE_URI` / `GATEWAY_DELIVERY_URI` / `GATEWAY_PROD_URI` / `GATEWAY_TRADE_URI` / `GATEWAY_PROFILE_URI`(网关各路由目标;`profile` 2026-11-23 增) | 已定 | services/gateway、E-09 端口表 | 2026-11-23 |
| P-23 | CRED 本地 MySQL/Redis 真实值缺失；用户选定 Docker 但本机未安装 | 已定(本地 Docker) | services/cred/.env.example、E-23~E-29、DEV_ENV.md | 2026-11-21 |
| P-24 | CRED 人员档案不开放「雇主视角」:`GET /cred/persons/{personId}` 仅本人或 `REGULATOR` 可读(design D14,EMP 雇佣关系接口定档后另开变更) | 已定(D14:仅本人 + `REGULATOR`) | apps/pc 人员档案页、services/cred(CRED-10/CRED-11 鉴权分支)、EMP 雇佣关系契约 | 2026-11-21 |
| P-25 | EMP 开工前置三项:① 网关未开放 EMP 路由 ② apifox 产物重打包 ③ 与 CRED 的评分事件契约 | 已废弃（随裁剪移除,编号保留不复用） | gateway 配置、`services/emp/docs/openapi.apifox.json`、`docs/联调口径/contract.md` C-13、EMP + CRED 契约 | 2026-11-21 |
| P-26 | EMP 年龄核验所需的出生日期/未成年标记在 ACC 内部接口缺失(`RealnameStatusView` 无 birthDate、键为 accountId) | 已废弃（随裁剪移除,编号保留不复用） | services/acc 内部接口、services/emp `HttpAccClient`、C-01 红线 | 2026-11-21 |
| P-27 | CRED 端口 `8086 → 8085` 迁移(`8086` 归 PROD;网关维持 `8081`,`18081` 仅演练) | 已定 | `services/cred/.env.example`、gateway `cred` 路由缺省目标、`docs/architecture/02-架构与服务职责.md`、`docs/standards/06-环境搭建与本地运行.md`、`services/cred/docs/README.md`、`services/cred/DEV_ENV.md` | 2026-11-21 |
| E-32 | `SERVER_PORT`(PROFILE 端口 8088;实现与模板沿用无前缀惯例) | 已定 | services/profile、E-09 端口表 | 2026-11-22 |
| E-33 | `PROFILE_DB_URL` / `PROFILE_DB_USER` / `PROFILE_DB_PASSWORD`(PROFILE 本地 MySQL,宿主 3307) | 待定 ★ | services/profile/.env.example、ProfileProperties | 2026-11-22 |
| E-34 | `PROFILE_CRYPTO_KEY`(画像标签 AES-256-GCM 密钥,开发环境变量/生产 KMS) | 待定 ★ | services/profile/.env.example、ProfileProperties | 2026-11-22 |
| E-35 | `PROFILE_INTERNAL_TOKEN`(`X-Internal-Token` 共享值,只守卫 `/profile/internal/**`) | 待定 ★ | services/profile/.env.example、ProfileProperties | 2026-11-22 |
| E-36 | `ASSIST_PROFILE_BASE_URL` / `ASSIST_PROFILE_PATH`(ASSIST → PROFILE 内部读地址与路径;`ASSIST_PROFILE_PATH` 必填 `/profile/internal/profile`,留空会落到代码缺省 `/internal/profile`;`ASSIST_PROFILE_BASE_URL` 缺省空 = MockProfile) | 待定 ★ | services/assist、C-14 | 2026-11-22 |
| E-37 | `PROFILE_CRED_BASE_URL`(PROFILE → CRED 出向基址,缺省 `http://localhost:8085`;内部 Token 复用 `PROFILE_INTERNAL_TOKEN`) | 已定 | services/profile/.env.example、ProfileCredClientConfiguration | 2026-11-22 |
| C-14 | ASSIST → PROFILE 内部读(GET 取未成年标识/年龄段、POST 取权重;同路径 `/profile/internal/profile`,不经网关) | 已定 | services/profile、services/assist | 2026-11-22 |
| C-15 | PROFILE → CRED 出向只读(商户档案 + 信用分,直连;内部 Token + 转发身份头;商户 404→3006、信用分 404→UNKNOWN、其余 5002) | 已定 | services/profile、services/cred、E-37 | 2026-11-22 |
| P-28 | ACC 内部实名无出生日期 → PROFILE 首版 `minorFlag=false` / `ageBand=null`(未知从严) | 待定 ★ | services/acc 内部接口、services/profile(C-14)、ASSIST 未成年人限制 | 2026-11-22 |
| P-29 | 事件生产方缺口:**TRADE 已接入** `POST /profile/internal/events`(下单/支付/验收三处各发一条,`eventType` 三值待定档)、**PROD 待接** | 部分接入(TRADE 已接入;PROD 待接) | services/prod、services/trade、习惯与因素链路(`implement-profile-habits` D2) | 2026-11-29 |
| C-16 | PROD → TRADE 秒杀凭证 `OrderCreateRequest.seckillVoucher`(可选;一次性 / 未过期 / 与 `itemId` 匹配;失败 422 + 3007) | 已定 | services/prod、services/trade、P-30 | 2026-11-22 |
| P-30 | 取消 / 超时关单的库存回补机制待定(责任方 PROD + TRADE;候选:事件 / 内部 HTTP / 对账补偿) | 待定 ★（`add-ecommerce-contract`：**首次产生真实 `sku.stock` 后必须收口**；回补方案仍未定） | services/trade(取消与超时关单)、services/prod(活动库存账本)、C-16 | 2026-11-27 |
| — | `contract.md` 新增两条**归属口径行**(编号列 `—`,不占 `C-xx`):① `sku` 表归 **PROD**(商品域自有主数据;共享主库 + `prod_` schema 前缀、不分片;表数 **6 → 7**;`uk_item_spec`;`sku.stock` 与 `seckill_sku.stock` 两套账;DDL 归后续实施变更);② 评价内部读 `GET /trade/internal/items/{itemId}/reviews`(写入归 TRADE、PROD 只做只读聚合;`X-Internal-Token`;网关命中 `/api/v1/trade/internal/` 即 `404 + 3006`) | 已定(待落地) | `docs/联调口径/contract.md` 登记表末两行、`services/prod/docs/er.md`、`services/trade/docs/openapi.yaml`、P-30 | 2026-11-27 |

| E-38 | `PROFILE_AICORE_BASE_URL` / `PROFILE_AICORE_READ_TIMEOUT_MS`(习惯计算出向:地址 8083、超时 3000) | 已落地 | services/profile、PROFILE → AICORE 调用链 | 2026-11-23 |
| E-39 | `PROFILE_REDIS_URI`(习惯重算租约;未配 = 进程内 + WARN,**生产多副本必须注入**) | 已落地 | services/profile、Redis、多副本部署 | 2026-11-23 |
| E-40 | `PROFILE_INSTANCE_ID`(租约持有者标识,多副本须互不相同;缺省 `profile-local`) | 已落地 | services/profile | 2026-11-23 |
| E-41 | `PROFILE_HABIT_ENABLED` / `_DAILY_CRON` / `_WEEKLY_CRON` / `_ZONE`(调度开关与跑批时点) | 已落地 | services/profile、习惯重算调度 | 2026-11-23 |
| E-42 | `PROFILE_HABIT_WINDOW_DAYS` / `_MIN_SAMPLE_COUNT` / `_LEASE_TTL_SECONDS` / `_INCREMENTAL_LOOKBACK_DAYS`(窗口 90 / 样本 20 / 租约 3600 / 回看 1) | 已落地 | services/profile、AICORE 请求参数 | 2026-11-23 |
| C-17 | PROFILE → AICORE 习惯计算 `POST /aicore/habit/summarize`(日批重算触发;AICORE 只算不存,失败保留上一版结论、不用本地默认值伪造) | 已定 | services/profile、services/aicore、E-38 | 2026-11-23 |
| C-18 | TRADE → PROD 秒杀凭证核销 `POST /prod/internal/seckill/vouchers/{voucher}/consume`（一次性、3007、401） | 已落地 | services/trade、services/prod | 2026-11-29 |

| P-31 | PROFILE 习惯侧拿不到可信未成年标识:事件采集侧 `3010` 与「未成年人返回空列表」运行时**默认不启用**(`MinorStatusPort` 恒 `false`,仅单测替身覆盖),不猜年龄 | 待定 ★ | services/profile(`application/port/MinorStatusPort`、`config/ProfileMinorConfiguration`、事件入口 `3010` 分支、`GET /profile/me/habits` 空列表分支)、ACC 内部实名接口(已由 P-28 跟踪同一缺口) | 2026-11-23 |
| P-32 | 小程序会话凭据承载(D2 落号):新增小程序专用登录/换发端点,刷新令牌登录与换发时经响应体下发、换发时经请求体传递(闭合 `docs/adr/11-决策记录.md` §六 第一条遗留) | 已定(本变更 `add-miniprogram-session-endpoints`) | `services/acc/docs/openapi.yaml`(+2 operation、+1 schema `ClientSessionView`)、`services/gateway` 的 `gateway.auth.whitelist`(+1 路径段前缀 `/api/v1/acc/auth/miniprogram`)、`packages/api-client` 生成物与 `acc` 端点封装、`services/acc/docs/openapi.apifox.json`(重导不手改)、`apps/miniprogram/docs/01-页面清单与路由.md` §七 与 `02-页面接口映射.md` §九/§十三、`docs/adr/11-决策记录.md` §六(编号回填) | 2026-11-26 |

| E-43 | `TRADE_PROD_BASE_URL` / `TRADE_CRED_BASE_URL` / `TRADE_PROFILE_BASE_URL`（TRADE 三项出向基址，缺省 `8086` / `8085` / `8088`，直连不经网关） | 待定 ★ | services/trade、E-09 端口表 | 2026-11-29 |
| E-44 | `TRADE_INTERNAL_TOKEN`（`X-Internal-Token`：守卫 `/trade/internal/**`，并复用于出向 CRED / PROFILE） | 待定 ★ | services/trade、C-13 / C-14 | 2026-11-29 |
| E-45 | `TRADE_*_READ_TIMEOUT_MS`（仅 PROD / CRED / PROFILE 三项，读超时 `2000`；连接超时 `1000` 为代码常量不入环境变量；DELIVERY / SETTLE 两组不登记） | 已落地 | services/trade、design D11 | 2026-11-29 |
| E-46 | `TRADE_IDEMPOTENCY_TTL`（下单幂等 `24h`：`trade:idem:{key}` + DB `uk_idem` 双层） | 已落地 | services/trade、design D4 | 2026-11-29 |
| E-47 | `TRADE_INSTANCE_ID` / `TRADE_WORKER_ID`（实例标识与雪花 worker 号，缺省 `trade-local` / `1`） | 已落地 | services/trade | 2026-11-29 |
| E-48 | `TRADE_DB_URL` / `TRADE_DB_USER` / `TRADE_DB_PASSWORD` / `TRADE_REDIS_URI` / `TRADE_FEE_RATE`（数据源三项 + Redis + 费率常量；模板取本机 `3307`，yml 缺省 `3306` 为平台惯例兜底，**不是两份口径**） | 待定 ★ | services/trade、E-09、E-23 / E-24 | 2026-11-29 |
| E-49 | `VITE_MP_DEMO_ENABLED`(小程序演示数据通道:只有字面量 `true` 启用、未设置 = 关闭,生产构建必须空 / `false`,演示数据不得记为联调通过) | 已落地(模板 2026-11-29 建;消费方 `src/demo/**` 已随任务 1.6 落地,2026-11-30 回写) | apps/miniprogram、design D3 / 任务 1.6 | 2026-11-30 |
| E-50 | `PROD_INTERNAL_TOKEN`（PROD 入向内部 Token，守卫 `/prod/internal/**`；须与 TRADE 的 `TRADE_INTERNAL_TOKEN` 同值，C-18） | 待定 ★ | services/prod、E-44、C-18 | 2026-11-29 |
| P-33 | 普通库存不扣减：下单只读商品、按起售价成交，`sku.stock` 不因下单/取消改变（design D7） | 待定 ★ | services/trade、services/prod、P-30 | 2026-11-29 |
| P-34 | DELIVERY 建单契约缺口：`POST /delivery/internal/orders` 未声明，`DeliveryPort` 走 `NoopDeliveryPort` 桩（design D9） | 部分收口（建单已通；到货回调仍缺，两跳验收兼容保留） | services/trade、services/delivery openapi | 2026-12-05 |
| P-35 | 超时未支付自动关单、验收超期自动确认两个系统动作未做（无调度框架） | 待定 ★ | services/trade、P-30 | 2026-11-29 |
| P-36 | 退款链路未交付：`REFUNDING` 为事实终态，`/refund` 不在本期（design D8） | 待定 ★ | services/trade、SETTLE（已裁） | 2026-11-29 |
| P-37 | 卖家列表无分片键可用：只能按 `created_at` 逐月扫描、内存合并分页（design D3） | 待定 ★ | services/trade、`er.md`、PC 商户订单页 | 2026-11-29 |
| P-38 | TRADE → CRED 互评评分事件 `points` 量纲：`rating>=4 → +5`、`=3 → 0`、`<=2 → -5`，待 CRED 定档（同 P-25③ ±5） | 待定 ★ | services/trade、services/cred、C-13、P-25 | 2026-11-29 |
| P-39 | 卖家账户映射缺口：PROD `supplierId`(`s_` 前缀）→ `order.seller_id`(bigint ACC 账户号) 无权威映射，临时取尾部数字、解析失败下单 `504 + 5002` | 待定 ★ | services/trade、services/prod、services/acc、P-34 | 2026-11-29 |
| P-40 | ACC `CaptchaChallenge` 补**可选** `image`（仅 `IMAGE`，与 `backgroundImage` 按 `type` 互斥）；端侧优先读 `image`，缺省回退 `backgroundImage`；**2026-12-20 W140 已实现出图、W141 复走 01 功能通过**：IMAGE 下发 120×44 PNG base64，SLIDER 下发 320×160 背景 + 50×50 拼块，真人手动登录可用；两条限制：读图为执行 Bot 转写非自然人目视、SLIDER 仅接口与解码未测拖动 | 已落地（W140 修复、W141 复走 01 功能通过，附两条限制） | acc openapi、小程序登录页 | 2026-11-30（2026-12-20 复走） |
| P-41 | CRED `MerchantArchive` / `MerchantDetail` 各补**可选** `realNameStatus`（`UNREALNAMED` / `REALNAMING` / `REALNAMED`）与 `desensitized`（boolean，脱敏由服务端完成、端侧只读标记） | 已定（契约已改，后端实现待排期） | cred openapi、小程序一店一档 | 2026-11-30 |
| P-42 | AICORE OCR 补 `POST /aicore/ocr/uploads` 与 `POST /aicore/ocr/tasks/{taskId}/adopt`；`TaskResult` 补**可选** `adopted` / `adoptedAt` 只读面（持久化模型见 P-48） | 已落地（全链路受 **M1 图像源替身** 限制，SUCCEEDED 段为夹具验证；真实提交仍 `4003`） | aicore openapi、小程序证照页、PC M-04 | 2026-12-07 |
| P-43 | TRADE `review` / `cancel` / `accept` 声明**必填** `Idempotency-Key`（`$ref` 到 `_common`）；服务端去重由 `trade_write_idempotency` 承载，无 Redis 也成立 | 已落地 | trade openapi、小程序评价页与订单页 | 2026-11-30 |
| P-44 | PROD 秒杀扣减声明**可选** `Idempotency-Key`（`SeckillIdempotencyKey`，同键重放返回同一凭证）；服务端尚未消费该头 | 已定（契约已改，后端实现待排期） | prod openapi、小程序秒杀页 | 2026-11-30 |
| P-45 | TRADE 建单 `required` 五项含 `receiverName` / `receiverPhone` / `receiverAddress`；`OrderDetail` 同三字段**可选**回显，非本人不输出 | 已落地 | trade openapi、小程序下单确认/订单页 | 2026-11-30 |
| P-46 | 订单详情**仅买家本人**（非本人 `403 + 2002`）；契约描述已改为该口径，时间轴仍为「交易双方/监管」 | 已收口 | services/trade、P-34 | 2026-11-30 |
| P-47 | 秒杀凭证「先核销后报错」不可回滚：先 `consume`（C-18 原子取删）再校验/落库，失败则凭证已消失；本期接受该窗口、只写 WARN、不做补偿 | 待定 ★ | services/trade、services/prod、C-18、design D6 | 2026-11-30 |
| P-48 | AICORE OCR `adopt` 的持久化数据模型：表名与唯一键（是否 `task_id` 唯一）、是否随 OCR 任务月表分片、`adopted_at` 时区与可空性、采纳人留痕与保留期 | 已定档（2026-12-07：采纳结论落 `ai_task.adopted` / `adopted_at` 两列，`er.md` v1.6） | aicore openapi、aicore `er.md`（v1.6 已补采纳两列）、小程序证照页、P-42 | 2026-12-07 |
| E-52 | `DELIVERY_DB_URL` / `DELIVERY_DB_USER` / `DELIVERY_DB_PASSWORD`（DELIVERY 数据源三项；真库取 `127.0.0.1:3307`，与 TRADE 同口径） | 待定 ★ | services/delivery、E-09 / E-48 | 2026-11-30 |
| E-53 | `DELIVERY_REDIS_URI`（骑手位置 + 心跳去重；**可选：缺省走内存兜底，生产必填**） | 待定 ★ | services/delivery、E-24 / E-39 | 2026-11-30 |
| E-54 | `DELIVERY_INTERNAL_TOKEN`（`X-Internal-Token`，守卫 `/delivery/internal/**`） | 待定 ★ | services/delivery、C-01 | 2026-11-30 |
| E-55 | `DELIVERY_GEOFENCE_RADIUS_M` / `_HEARTBEAT_DEDUPE_SECONDS` / `_RIDER_LOC_TTL_SECONDS`（围栏 200m / 去重 1s / 位置 TTL 60s） | 已定 | services/delivery、design D14 | 2026-11-30 |

| E-56 | `ACC_CAPTCHA_TEST_MODE`（人机验证测试模式开关，**默认关**；五条约束：默认关 / 关闭即 404（非 403）/ 生产 `prod*` fail-fast / 开启恰一条 WARN / **不削弱验证链路**（挑战真实校验、票据一次性）；仅压测网络内启用，端点不入 openapi；design D1 / spec `acc-session`） | 已落地 | services/acc、P-49、design D1 | 2026-12-05 |
| E-57 | `ACC_DB_URL` / `ACC_DB_USER` / `ACC_DB_PASSWORD`（ACC 数据源三项；空 = M1 占位数据源，压测须 `jdbc:mariadb://` 前缀 + 3307） | 已落地 | services/acc、E-09（3307）、P-49 | 2026-12-05 |
| E-58 | `ACC_SESSION_STORE` / `ACC_REDIS_HOST` / `ACC_REDIS_PORT` / `ACC_REDIS_PASSWORD`（会话存储；缺省 `memory` 单实例兜底，生产 / 压测走 `redis`） | 已落地 | services/acc、E-24 / E-39、P-49 | 2026-12-05 |
| E-59 | `ACC_INTERNAL_TOKEN` / `ACC_CALLBACK_SECRET` / `ACC_JWT_SECRET`（内部 Token / 回调签名 / 令牌签名；生产必注入，模板 `changeme`） | 已落地 | services/acc、P-49、design D5 | 2026-12-05 |
| P-49 | ACC 作用域环境变量从未进联调口径（含新增 `ACC_CAPTCHA_TEST_MODE`）；本次补登 E-56~E-59，`services/acc/.env.example` 同批补 5 行（`ACC_DB_*` + `ACC_REDIS_PASSWORD` + `ACC_CAPTCHA_TEST_MODE`） | 已落地（5 行与 E-56~E-59 一致；`ACC_REALNAME_AUTHORIZE_URL_TEMPLATE` 的键名 / 绑定性未作结论） | services/acc、E-56~E-59、`application.yml`、`.env.example` | 2026-12-05 |

| P-50 | PROD → CRED 出向未转发 `X-User-Id` / `X-User-Role`,商品列表 / 详情 / 秒杀经网关全 `504 + 5002` | 已落地（2026-12-07：出向统一转发身份头，不逐调用点手拼） | services/prod(`CredClient` / `ClientHeaders`)、services/cred、C-10 / C-15、apps/pc 经营端、apps/miniprogram | 2026-12-07 |
| P-51 | `POST /prod/items/{itemId}/delist` 对已存在商品回 `500 + 5000`;PC 批量下架发的 `DELETE` 同路径不在契约 | 待定 | services/prod(delist 用例与存证链尾)、prod openapi、PC 经营端商品管理页 | 2026-12-05 |
| P-52 | PRD-4 `GET /prod/items/{itemId}/skus` 契约已定、服务未实现(`500 + 5000`) | 已落地（2026-12-07：`V5__sku.sql` 建 `prod.sku` + 只读实现） | services/prod、prod openapi / er.md(`sku` 表)、小程序商品详情、PC 规格库存页 | 2026-12-07 |
| P-53 | PRD-5 `GET /prod/items/{itemId}/reviews` 评价只读聚合契约已定、服务未实现 | 已落地（2026-12-07：经 TRADE 内部读通道只读聚合） | services/prod、services/trade(内部读)、小程序 P-14 评价区、`contract.md` 评价归属行 | 2026-12-07 |
| P-54 | 秒杀活动**写端点**未落契约、服务端无实现(「保存活动」页面无写请求) | 待定 | prod openapi 秒杀段、`SeckillController`、PC 秒杀活动管理页、P-44 / P-30 | 2026-12-05 |
| P-55 | ACC `GET /acc/funds/audit` 无缺省时间窗,不带 `from` / `to` 全量扫 → 网关 `504 + 5002` | 待定 | services/acc(funds/audit)、acc openapi、PC 监管端资金审计页、C-01 | 2026-12-05 |
| P-56 | ACC `POST /acc/funds/reconcile` 走桩通道 → `502 + 4002`(通道地址 / 凭据未登记) | 待定 | services/acc(reconcile / 通道流水来源)、`env.md`、PC 监管端对账页 | 2026-12-05 |
| P-57 | 网关透传大写角色、ASSIST 只认小写 → 助手 7 个 operation 经网关全 `403 + 2002` | 已落地（2026-12-07：归一放在 ASSIST 入口，网关未改） | services/gateway、services/assist(`core/security.py` 角色码表)、PC 助手 dock、小程序助手 | 2026-12-07 |
| P-58 | ACC-09 `GET /acc/me` 不下发 `merchantId` → 证照卡「商户编号未就绪」/ 档案页空态(F 与 L 合并) | 待定 | acc openapi `SessionView`、services/acc、services/cred(映射方案)、PC 工作台与档案页、小程序商户页 | 2026-12-05 |
| P-59 | 跨端验收样本不足:`accept` 需 MFA(`403 + 2003`)、`cancel` 需 `PENDING_PAYMENT` 样本(`422 + 3007`) | 已落地（样本口径，2026-12-07：两条样本由本地种子提供，闸门未绕） | 验收种子 / 脚本、PC 商户订单页、小程序订单与评价页、ACC MFA、P-43 / P-35 | 2026-12-07 |
| P-60 | CRED-5 / CRED-7 幂等头未落契约、服务端不消费 `Idempotency-Key`(同键两次均 `200 + code=0`) | 待定 | cred openapi(CRED-5 / CRED-7)、services/cred 写入口、PC 档案与价目表页、P-43 | 2026-12-05 |
| P-61 | P-09 物流入口:小程序 P-13 传**交易单号**给 DELIVERY `track` / `rider-location`,而契约只认**配送单号** → `404 + 3006`(配送单号 `D-VERIFY-001` → `200 + code=0`) | 已落地（2026-12-07：`OrderDetail.deliveryOrderId` 已回显并被小程序 P-13 入口接入；中期 `?tradeOrderId=` 反查未做） | services/trade(订单详情 `deliveryOrderId`)、services/delivery(`track` 反查 `?tradeOrderId=`)、trade / delivery openapi、小程序 P-09 与 P-13 | 2026-12-07 |
| P-62 | PROD 秒杀扣减闸门内部异常:秒杀扣减 `POST /prod/seckill/activities/{actId}/order` 恒 `504 + 5002`,失败在 PROD 内部 `SeckillStockGate` 抛 `java.lang.UnsupportedOperationException: ValueOutput does not support set(long)`(此前误归 P-50) | 已落地（2026-12-07：共享 Redis 运维类按整数解码，参考 ACC 先例） | services/prod(`SeckillStockGate`)、services/_common(`LettuceStringRedisOps.eval` 的 `ScriptOutputType.VALUE`)、小程序 P-11 / P-12 秒杀两步、PC 秒杀页、P-50(误归来源) | 2026-12-07 |
| C-20 | TRADE → DELIVERY 内部建单 `POST /delivery/internal/orders`（`X-Internal-Token` 两侧同值（E-44 / E-54）+ `Idempotency-Key = trade-delivery:<orderId>`；缺/错 Token `401 + 2001`、参数/坐标 `400 + 1001/1002`、同键不同单 `409 + 3008`、依赖不可用 `504 + 5002`；`uk_trade_order` 第二道保险） | 已定 | services/trade、services/delivery、E-44 / E-54 / E-60 / E-61、P-63 | 2026-12-05 |
| C-21 | TRADE → PROD 取货点坐标权威读 `GET /prod/internal/suppliers/{supplierId}/pickup`（`status` `ACTIVE`/`DISABLED`，`pickup{detail,lng,lat}` **或 `null`**；未绑定 `404 + 3006`、已绑定未登记坐标 `200 + pickup=null`） | 已落地 | services/prod、services/trade、E-50 / E-44、P-63 | 2026-12-05 |
| E-60 | `TRADE_DELIVERY_BASE_URL` / `TRADE_DELIVERY_READ_TIMEOUT_MS`（DELIVERY 出向直连 `http://localhost:8084` / 读超时 `2000`；连接 `1000` 为代码常量；E-43 / E-45 的「只有三项」为桩期判断，DELIVERY 另立本行） | 待定 ★ | services/trade、C-20、E-09 / E-43 / E-45 | 2026-12-05 |
| E-61 | `TRADE_DELIVERY_RIDER_ACCOUNT_ID`（演示骑手 `20001`，同 `scripts/delivery-rider-demo.mjs`；接入真实派单后改由派单结果决定） | 待定 ★ | services/trade、C-20、design D5 | 2026-12-05 |
| P-63 | 取货点坐标登记责任：PROD `supplier_binding` 三列由运维 / 种子登记，**未登记 = 不建配送单（不造假坐标）**；里程碑 = 首次需要真实配送单前 | 待定 | services/prod、services/trade、C-21、E-60 / E-61、运维 / 种子登记方 | 2026-12-05 |
| P-64 | 品类无枚举接口，前端字典（`SHOP_CATEGORIES` 七项：农资 / 生鲜 / 粮油 / 餐饮 / 家政 / 维修 / 零售）为 CRED 现有品类的**客户端快照**；新增 / 改名品类须同步 `packages/shared/src/categories.ts`（同源契约缺口见 P-21） | 待定 | `packages/shared/src/categories.ts` 与 `index.ts`、apps/pc 找好店品类筛选、cred openapi（CRED-02 / CRED-14 的 `category`）、P-21 | 2026-12-07 |
| P-65 | PROD → CRED 读信用分的 `subjectId` 口径错误：PROD 以**供应商号** `s_0001` 调 CRED 信用分回 `400 参数格式错误` → PROD 折 `5002` → 网关 `504`，P-11 秒杀会场读不到信用分（关联 BUG-022，与已落地的 P-50 不同根因） | **已降级为无信用分（fail-closed），权威映射待 P-66**（2026-12-14） | `services/prod`（秒杀会场 / 详情组装里的 CRED 调用与 `subjectId` 取值）、`services/cred`（信用分读受理口径）、C-10、小程序 P-11 / P-12、`docs/qa/MP-缺陷台账.md` BUG-022、P-39 / P-50 | 2026-12-07 |
| E-62 | `PROD_TRADE_BASE_URL`（PROD → TRADE 只读聚合直连地址，缺省 `http://127.0.0.1:8087`，服务间直连不经网关） | 已落地 | services/prod、P-53、E-09 / E-43 | 2026-12-07 |
| E-63 | `PROD_TRADE_READ_TIMEOUT_MS`（读超时 `800`ms，在网关 `prod` 路由 1000ms 之下留 200ms 余量） | 已落地 | services/prod、P-53、E-21 | 2026-12-07 |
| P-66 | PROD 如何权威取得 CRED 信用主体号：`"m_" + accountId` 的拼接规则**未被证明**等于 CRED `merchant_id`（后者是入驻时 `infra-idgen` 的雪花号，`account_id` 只是 `uk_account`），三条候选（CRED 反查 / `supplier_binding` 增列 / 入驻缓存）**待定**；`SUPPLIER` 主体类型是否才是 PROD 的取值类型**并入本条**；默认 ★ **未取证前一律 fail-closed**，不原样送供应商号、不用推断拼接，降级为「无信用分」+ 含供应商号 WARN | 待定 | `services/prod`（`ItemDetailQuery.toCredSubjectId` 唯一换算点 + 六个调用面、`supplier_binding`）、`services/cred`（反查契约 / `SUPPLIER` 受理口径）、C-10、小程序 P-11 / P-12、BUG-022、P-65 | 2026-12-13 |
| P-67 | 小程序 AI 助手**对话内推荐卡未使用服务端 `ChatReply.recommendations`**（服务端 `/assist/chat` 已回 5 条候选、契约 `services/assist/docs/openapi.yaml:463` 已声明；H5 `recommendCards=0`、MP `recommendCardCount=0`）；原「差异 D-1」改判为功能缺陷，修复归前端 | 待定（缺陷已判定，修复单待排期） | `apps/miniprogram/src/pages/assistant/assistant-chat.ts`、`action-frame.ts`、`成果/06-启动包/h5/index.html`、`services/assist/docs/openapi.yaml`、小程序消费者 spec、4.2 的 07 组 | 2026-12-20 |
| P-68 | 商户 OCR 演示链路 **mock 上传 → `/aicore/ocr` → 识别结果闭环缺口**（两端 uploads 均 200，随后 `oss.example.com` DNS 失败、`/aicore/ocr` 0 次；aicore `InMemoryImageSource` 注册表为空、`PLACEHOLDER_OSS_BASE` 不可达；同源 P-42） | 待定（硬性阻断，方案未出；是否把 OCR 列为受限须用户同意） | `services/aicore`（uploads / mock 通道 / 图像源装配）、`apps/miniprogram` 商户 OCR 页、`成果/06-启动包/`、P-42、4.2 的 08 组 | 2026-12-20 |
| P-69 | 「钱包流水 0 条」归因未确认（信用分 85 可见、流水 0 条；托管 FROZEN 且 `simulated=true`；不能区分「演示无资金事件」与「未落账 / 查询缺口」） | 待定（观察项） | `services/acc`（流水落账与查询）、`apps/miniprogram` 我的 / 钱包页、06 组证据、P-33 | 2026-12-20 |

## 6. 待确认队列(状态 `待定`,按影响面从大到小)

1. **P-01** 前端 base 前缀 —— 不确认则所有前端请求可能 404,且刷新 Cookie 对不上。→ 待用户 / 前端会话拍板。
2. **P-05** 网关 delivery 路由未启用 —— 不启用则报价链路整体不通,联调无从开始。→ 待网关会话。
3. **P-06** 移动端/服务端缺 `.env.example` —— 不建模板,新变量就只能往 root 模板里塞,端边界立刻模糊。→ 待各端/各服务会话。
4. **P-02** 金额类型 —— **CRED 价目表 `price` 已裁决/生效为 string 小数（2026-12-17）**；仅 TRADE/SETTLE 的金额类型仍待定（delivery 半条随 `/delivery/quote` 裁剪作废），不确认则剩余金额精度在前后端交界处仍有丢精度风险。→ 待 TRADE/SETTLE 口径负责人。
5. **P-03** OCR 成功码 —— 不确认则前端只能双分支容错。→ 待 AICORE 会话。
6. ~~**P-04** 因素码~~ —— **已定**：以 PROFILE `HabitFactorCode` 十码为唯一对外码表，AICORE 与 ASSIST 向它对齐（旧码保留兼容别名），见 `pending.md` P-04 与 §5 索引。
7. ~~**P-08 / P-22** 网关 civic 路由未启用~~ —— **已废弃**：civic 随裁剪移除（服务与路由均已删除），P-08 / P-22 一并失效，见 `pending.md` P-08/P-22 与 §5 索引。
8. **P-07** CIVIC 五项依赖真实值缺失 —— 现用模拟值可开发,但**不能当定档**;做到对应微服务时逐项替换。→ 待部署方/运维 + CRED/DASH/TICKET 会话。
9. **C-06** TICKET 申诉形态冲突 —— civic 服务级设计说「只生成跳转 URL」,ticket 契约是 `POST .../appeal` 真实写入。→ 待 TICKET 会话。
10. **P-10** 网关 3 条服务路由未启用(cred/trace/ticket;prod 已拆至 P-16) —— 不启用则首页经网关调这 3 个服务的接口全部 404,首页联调无从开始。→ 待网关会话。
11. **P-15** ACC-09 角色契约单值 —— 不补 `roles`/`primaryRole` 则首页多角色场景切换无法验收。→ 待 ACC + routing 会话。
12. **P-12** PROD-11 今日推荐 —— **已落地(2026-11-26)**:PROD 已交付 `GET /prod/items/recommended`,C-08 刷新时刻 `02:00`(`Asia/Shanghai`)已回写,前端可切真实数据;网关 `prod` 路由 **P-16 已落地**(`http://localhost:8086`,`ready: true`)。→ 无需再跟踪。
13. **P-11** CIVIC-17 后端 M3 未实现(用户裁决首页展示) —— mock 先行,交付后切真实数据并回写。→ 待 CIVIC 会话。
14. **P-13** 首页跳转目标页 S-19/S-23 —— **路由侧已落地(2026-11-19)**:八条落点在 `apps/pc/src/routes/registry.ts` 登记并带 `milestone`,点击可达统一占位页;目标页本体随 M2/M3 交付。→ 待 S-19/S-23 页面会话。
15. **P-14** 红黑榜「本周」文案口径 —— 联调时与 CRED 会话对齐(加时间窗参数或改文案)。→ 待 CRED 会话。
16. **P-28** ACC 内部实名无出生日期 —— 不补则 PROFILE 的 `minorFlag`/`ageBand` 恒为未知,ASSIST 未成年人内容限制只能按「未知从严」兜底。→ 待 ACC + PROFILE/ASSIST 会话。
17. **P-30** 取消 / 超时关单的库存回补机制待定 —— 不拍板则 `cancel` 描述里的「库存回补」承诺无机制,C-16 的活动库存两套账一致性受影响;本变更 `add-ecommerce-contract` 只登记收口时点:**首次产生真实 `sku.stock` 后必须收口**(回补方案仍未定、本变更不裁决)。→ 待 PROD(活动库存账本)+ TRADE 会话。

> 每清一项:改状态为 `已定`,把「默认取值」升为「目标口径」,`changelog` 记一行,并同步所有引用处。

## 7. 维护约定

- **值只在这里定**;代码与文档都是实现。任何"我查到代码里就是这么写的"都不构成口径依据——代码可能本身就是漂移值。
- **改一个值 = 同一次提交内改完全部引用处** + 一行 `changelog`。
- **密钥只登记变量名与注入方式**,不写真实值;模板文件一律用 `your_` / `changeme` 占位。
- 条目正文只描述口径与出处,**不复制大段 schema**——字段细节以 `services/*/docs/openapi.yaml` 为准,避免出现第二份真相。
