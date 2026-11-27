# Design

## Context

动机见 `proposal.md` —— Why。实现本变更所需的契约与数据事实：

- `services/prod/docs/openapi.yaml` 现有 13 path / 16 operation（`/prod/items`、`/items/mine`、`/items/{itemId}`、`/delist`、`/review`、`/suppliers/{supplierId}`、`/assist`、`/favorites`、`/inquiries`、`/items/recommended`、`/seckill/activities` 与 `/{actId}`、`/{actId}/order`）；`/skus` 与 `/reviews` **零命中**。
- `services/prod/docs/er.md` 现 6 张表：`item`、`favorite`（月表）、`inquiry`、`seckill_activity`、`seckill_sku`、`supplier_binding`。`item` 已有 `spec varchar(100) NULL`（`:264`）与 `price decimal(18,2)`（`:265`，API 输出 string 小数），**无库存列**。
- `er.md:131` 与 `:247` 已把「商品 SKU 库存表 `sku` / `sku.stock` 的建模与归属」明确登记为 **§5.7 待标定项**，写明「由用户/架构裁决是否随商品域下一变更补 `sku` / `stock` 表」。**本变更即是那个"下一变更"**，裁决结果为「落表」。
- `seckill_sku.spec` 为 `varchar(100) NOT NULL`，注释写「对齐 `item.spec` / `ItemDetail.spec`；无规格活动取**空串**而非 NULL」（`:340`），且 `(activity_id, spec)` 唯一（`:340`、`:75`）。
- `services/trade/docs/openapi.yaml` 现有 13 path：有 `/{orderId}/cancel`、`/{orderId}/events`，**没有 `/pay`**；`OrderStatus` 枚举含 `PENDING_PAYMENT` → `PAID`（`:922-927`），状态机口径见 `:177`、`:234`。
- `docs/adr/11-决策记录.md`：**D20** 定 `/pay` 为契约外新增、**模拟支付**（不接通道、不做回调验签）；**D22** 定「秒杀库存 `seckill_sku.stock` 独立于 `sku.stock`（两套账）」；**D23** 定评价「写入归 TRADE、PROD 只读聚合」；**D24** 定评价影响推荐（落 ASSIST 已有 `review_rate`）。
- `scripts/check-doc-contract-status.mjs` 现状：实测 `PASS 8 / FAIL 0 / 未判定行 77`，只判状态列的 A（契约已有但文档标「契约无」）与 B（文档标「已定」但契约没有）两向。
- 既有跨端口径约束：金额字段 `number` vs 字符串小数存在未决项 **P-02**；`item.price` 的 API 口径已在 `er.md:242` 定档为「string 小数」。

## Goals / Non-Goals

**Goals**

- 让电商 5 页（P-10~P-14）的 3 个缺口 operation 有可实现的契约形状，且形状与数据归属自洽。
- 把 SKU 落表这次**改判**写进 `er.md` 与 `05-数据模型与查询方案.md`，关掉 §5.7 的待标定项。
- 让「页面文档引用了不存在的 operation」这类漂移下次能被机械挡住。

**Non-Goals**

- 不写任何服务端实现：`sku` 表的 Flyway DDL、`/skus`、`/reviews`、`/pay` 的 Controller/用例、评价内部接口的服务端实现，均归后续实施变更。
- 不改 `seckill_sku` 结构（不改 D22 的两套账）。
- 不动 `apps/miniprogram` 代码。
- 不接真实支付通道（D20 已定模拟）。

## Decisions

### D1 `sku` 表落表，关掉 `er.md` §5.7 待标定项

新增 `sku` 表（`services/prod/docs/er.md` 表数 6 → 7）：

| 列 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `sku_id` | bigint | PK | 全局号源（雪花），API 输出 `sku_` 前缀串 |
| `item_id` | bigint | NOT NULL，普通索引 | 逻辑关联 `item`，非外键 |
| `spec` | varchar(100) | NOT NULL DEFAULT '' | 规格名；**无规格取空串**（对齐 `seckill_sku.spec` 的既有约定，不用 NULL） |
| `price` | decimal(18,2) | NOT NULL | 该规格成交价；API 输出 string 小数 |
| `stock` | int UNSIGNED | NOT NULL DEFAULT 0 | 可售库存（普通库存账本） |
| `version` | int UNSIGNED | NOT NULL DEFAULT 0 | 乐观锁（与 `seckill_sku` 同款） |
| `created_at` | datetime(3) | NOT NULL DEFAULT CURRENT_TIMESTAMP(3) | 创建时间（对齐本域其余 6 表的公共审计列约定） |
| `updated_at` | datetime(3) | NOT NULL DEFAULT CURRENT_TIMESTAMP(3) | 最近更新时间（价格 / 库存变更留痕） |

唯一键 `uk_item_spec (item_id, spec)`：保证「一个商品的一个规格只有一行」，同时让秒杀活动能凭 `(item_id, spec)` 唯一定位到被秒杀的 SKU（见 D2）。

**与 `item.price` / `item.spec` 的关系**（防双份口径漂移）：

- `item.price` 保留，语义收窄为「**起售价**」= 该商品最便宜 SKU 的 `price`；`item.spec` 保留，语义收窄为「**默认规格名**」，仅在商品只有一个 SKU 时读取。
- 维护点唯一：写路径（上架与后续的规格维护）成组写入 `item` 与 `sku`，读接口（PRD-4/PRD-5/详情/列表）只从 `sku` 取价格与库存，绝不从 `item.price` 反推规格价格。
- 保留 `item.price` 而不删：`MarketItemView` / `ItemDetail` 已有该字段且 PC 首页推荐位依赖，删它是破坏性变更。代价是存在冗余，用「单一写路径 + 一条一致性用例」兜住（见 Risks）。

**为什么不是"不做多规格"（方案②）**：`er.md:247` 的待标定项本身就写着「秒杀 D22 的另一本账」，D22 的「秒杀库存不吃普通库存」只有在普通库存有宿主时才讲得通；且 04 文档 §十 的 PC 后台「商品与规格库存管理」页依赖 PRD-4。做单规格会把这两个前提同时架空。

### D2 秒杀按 `(item_id, spec)` 定位 SKU，不改 `seckill_sku` 结构

`seckill_sku.spec` 已经是「无规格取空串」且与 `item.spec` 对齐的口径（`er.md:340`），因此活动无需新增 `sku_id` 列即可唯一定位：活动所属商品的 `(item_id, spec)` → `sku` 的 `uk_item_spec`。

否决「给 `seckill_sku` 加 `sku_id` 必填列」：那是对一张**已实现并已落 DDL** 的表做非空列变更，需要回填与停机窗口，收益只是省一次字符串匹配。

### D3 PRD-4 形状：不分页的规格列表

`GET /prod/items/{itemId}/skus` → `Envelope<SkuList>`：

```
SkuList  = { itemId: string, skus: SkuView[] }
SkuView  = { skuId: string, spec: string, price: string(decimal), stock: integer, available: boolean }
```

- `available = stock > 0`，由服务端派生，不让前端自己算（前端算会与库存扣减时序打架）。
- **不分页**：单品规格数量有限（电商常态 < 100），分页会让详情页多一次翻页状态，而 `pageSize` 上限 100 的既有约定在小程序下拉刷新里反而更麻烦。与 `GET /prod/items/...` 系列里带分页的列表接口（`MarketPage`、`PageResult`）区别对待，并在 operation 描述里写明「规格列表不分页」。
- `price` 用 string 小数，与服务既有 `item.price` 口径（`er.md:242` 已定档）一致，顺带把 P-02 在 prod 侧的取值固定下来。

### D4 PRD-5 形状：分页的评价聚合

`GET /prod/items/{itemId}/reviews` → `Envelope<ItemReviewPage>`：

```
ItemReviewPage = { itemId, reviewCount: integer, positiveRate: string(0~1 四位小数),
                   page, pageSize, total, items: ItemReviewView[] }
ItemReviewView = { reviewId, orderId, rating(1~5), content, buyerNameMasked, createdAt }
```

`positiveRate` 用 string 而非 float：与 D24 的贝叶斯平滑公式（ASSIST 侧计算）保持同一数值口径，避免浮点误差在「好评率 95%」这类展示上抖动。`buyerNameMasked` 已脱敏（R-03 数据分级授权），PROD 不透出买家真名。

### D5 评价的内部读通道：`GET /trade/internal/items/{itemId}/reviews`

理由：D23 定「写入归 TRADE、PROD 只读聚合」，而 TRADE 现有 `GET /trade/orders` 是按账户维度，聚合不出单品评价；若让 PROD 自存评价副本即违反 D23 的数据归属。

- 形状：进 `services/trade/docs/openapi.yaml` 的 `x-external-interfaces`（**不进公开 `paths`**），响应与 `ItemReviewPage` **同形**，使 PROD 侧只需直传不需二次映射。
- 鉴权：`X-Internal-Token`（形态同 E-07/E-08）+ `TraceId.propagate`，与既有内部接口一致。
- 网关：`gateway.internal-paths` 增 `/api/v1/trade/internal/`，命中即 `404 + 3006`。
- 降级：PROD 侧的读超时与失败处理沿用「取不到就是没有」原则（D28/D29 同款）——返回 `reviewCount=0` / `positiveRate` 缺省的合法空聚合，MUST NOT 因评价读失败让商品详情整体 5xx。
- ASSIST 复用同一通道满足 D24，不再另开第二个内部接口。

### D6 `/pay` 的幂等语义

`POST /trade/orders/{orderId}/pay` → `Envelope<PayResult>`，`PayResult = { orderId, status: "PAID", paidAt, simulated: true }`。

状态迁移：`PENDING_PAYMENT → PAID`；**已 `PAID` 再调用 → 幂等成功**，返回与首次相同的 `paidAt` 且不改时间；其他状态（`SHIPPED` / `COMPLETED` / `CLOSED` / `REFUNDING` 等）→ `3007` + HTTP `422`。`simulated: true` 是 D20「支付降级为模拟」在响应里的显式标记。

否决「已 `PAID` 返回 `3007`」：支付是前端最容易超时重试的动作（弱网、小程序切后台），幂等成功比判红更安全；`/cancel` 对非 `PENDING_PAYMENT` 返回 `3007` 是对的，因为重复取消没有「同一结果」可言。

### D7 新门禁脚本的匹配口径

`scripts/check-doc-operation-refs.mjs` **只扫** `apps/miniprogram/docs/**/*.md`，不扫 `docs/api/04-接口文档.md`（后者含内部接口与已废弃行，误报率高）。规范化规则：去掉 query 串与锚点、折叠重复斜杠、去掉末尾斜杠、忽略大小写差异、**模板变量名不参与比对**（`{xxx}` 两侧都归一为 `{}`）。命中不到即非零退出。

**R1（实施期裁决，2026-11-27）**：本 D 原写「`{xxx}` 按字面匹配」，实施后发现该口径在真实仓库不可执行——`apps/miniprogram/docs/01-页面清单与路由.md:116` 写 `POST /trade/orders/{id}/review`，而契约写 `/trade/orders/{orderId}/review`，同一 operation 只因模板变量命名不同就会被判红。字面口径会把「参数名不统一」误报成「接口不存在」，而本脚本要抓的是后者。故改为**两侧同源归一**（文档侧与契约侧走同一个 `normalizePath`），仍然抓得住真实缺陷（整段缺失、段名拼错、服务前缀错——这些差异都不在模板段上）。参数名是否统一不是本门禁的职责，留给契约评审。

否决「扩展 `check-doc-contract-status.mjs`」：那个脚本的输入是「状态列文本」，与本项要读的「路径引用」是两种数据源，合并会让单一脚本承担两套解析规则，排障时说不清是哪条规则红。

## Risks / Trade-offs

- [`item.price` 与 `sku.price` 冗余，可能漂移] → 单一写路径（上架时同组写入）+ 读接口只读 `sku` + 一条断言「`item.price` 等于其最便宜 SKU 的 `price`」的用例；`er.md` 在 §3 设计约定里写明该不变量。
- [`sku.stock` 与 `seckill_sku.stock` 两套账在取消/超时关单时回补不一致] → 这是既有未决项 **P-30**（回补机制未定），本变更**不**在设计里拍板回补方案，只在契约描述里继续沿用「回补由 TRADE 触发、不回调商品库存」的既有措辞，并把 P-30 标为「随本变更首次产生真实 `sku.stock` 后必须收口」。
- [PRD-5 依赖 TRADE 内部接口，TRADE 尚未实现 → 商品详情页评价区空] → 契约先定、`reviewCount=0` 走合法空聚合，页面不白屏；实现顺序上 TRADE 先于 PROD 的评价读路径。
- [新门禁脚本误报导致提交被无故阻断] → 只扫小程序文档一个目录，规则与契约写法一致；脚本自带 `--json` 与失败清单，便于快速判定是"文档写错"还是"契约缺失"。
- [`sku` 表让 `er.md` 从 6 张变 7 张，牵动 §2/§5/§6/§7 与 `05-数据模型与查询方案.md` 两处声明] → 按 `db-design` 七章规范同批回写，收尾组用 `check-doc-consistency.mjs` 兜底。

## Migration Plan

纯增量、无破坏性：

1. 契约层先落地（`prod` 2 个 operation + `trade` 1 个公开 operation + 1 个内部接口），同批重生成 `generated/{prod,trade}.d.ts` 与 apifox 产物。
2. 数据模型文档同批落地（`er.md` 7 表、`05-数据模型与查询方案.md`），DDL 仍归实施变更。
3. `04-接口文档.md` 状态列与索引同批改写。

回滚：删新增 operation/schema → 重生成产物 → 删 `trade/internal-paths` 一条。`sku` 表此时尚无 DDL，回滚无数据影响。

## Open Questions

- `POST /prod/seckill/activities/{actId}/order` 现有的「扣活动库存 → 交给 TRADE 建单」两步走，在引入 `sku.stock` 后是否需要在下单时**预留**普通库存（避免秒杀单与普通单争同一 SKU 库存）。这取决于 P-30 的回补方案，属实现期决策，不影响本变更的契约形状。