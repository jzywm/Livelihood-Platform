# Tasks

## 1. PROD 契约：规格与评价读取

- [x] 1.1 在 `services/prod/docs/openapi.yaml` 新增 `GET /prod/items/{itemId}/skus`（PRD-4）：响应 `Envelope<SkuList>`；`404` 时 `3006`（商品不存在）；operation `description` 写明「规格列表不分页」。新增 schema `SkuList`（`itemId` + `skus[]`）与 `SkuView`（`skuId` / `spec` / `price`（string，string 小数）/ `stock`（integer）/ `available`（boolean，服务端派生））。验证：`(Select-String -Path services\prod\docs\openapi.yaml -Pattern '/prod/items/\{itemId\}/skus').Count` ≥1；`Select-String -Pattern 'SkuView','SkuList'` 各命中 ≥2；`node scripts/check-contract-drift.mjs` 输出含 `prod OK`。
- [x] 1.2 同文件新增 `GET /prod/items/{itemId}/reviews`（PRD-5，只读聚合）：分页参数 `page` / `pageSize`（缺省 20、上限 100，与既有列表口径一致）；响应 `Envelope<ItemReviewPage>`；`404` 时 `3006`。新增 schema `ItemReviewPage`（`itemId` / `reviewCount` / `positiveRate`（string，0~1 四位小数）/ `page` / `pageSize` / `total` / `items[]`）与 `ItemReviewView`（`reviewId` / `orderId` / `rating`（1~5）/ `content` / `buyerNameMasked` / `createdAt`）。`description` 必须写明「评价写入在 TRADE（D23），本 operation 只读聚合」。验证：`Select-String -Path services\prod\docs\openapi.yaml -Pattern '/prod/items/\{itemId\}/reviews'` ≥1；`ItemReviewPage`、`ItemReviewView` 各命中 ≥2；`check-contract-drift.mjs` 仍输出 `prod OK` 且 operation 计数由 16 变为 18。
- [x] 1.3 给 `item.price` / `MarketItemView.price` / `ItemDetail.price` 的既有 `description` 各补一句语义收窄说明：「起售价 = 该商品最便宜 SKU 的价格，规格级价格见 `GET /prod/items/{itemId}/skus`」。验证：`(Select-String -Path services\prod\docs\openapi.yaml -Pattern '起售价').Count` ≥3。

## 2. TRADE 契约：模拟支付与评价内部读

- [x] 2.1 在 `services/trade/docs/openapi.yaml` 新增 `POST /trade/orders/{orderId}/pay`（TRD-7）：请求体为空；响应 `Envelope<PayResult>`，`PayResult` = `orderId` / `status`（枚举仅 `PAID`）/ `paidAt`（date-time）/ `simulated`（boolean，固定 `true`）；`422` 时 `3007`（非待付款外的其他状态不可支付）。`description` 必须写明「模拟支付（D20）：不接三方通道、不做回调验签；已 `PAID` 重复调用幂等成功并返回首次 `paidAt`」。验证：`(Select-String -Path services\trade\docs\openapi.yaml -Pattern '/trade/orders/\{orderId\}/pay').Count` ≥1；`Select-String -Pattern 'PayResult'` 命中 ≥2；`check-contract-drift.mjs` 输出含 `trade OK` 且计数由 16 变为 17。
- [x] 2.2 同文件在 `x-external-interfaces.endpoints` 下新增 `GET /trade/internal/items/{itemId}/reviews`：**不进公开 `paths`**；鉴权头 `X-Internal-Token`；响应与 PROD 的 `ItemReviewPage` 同形（字段逐字一致，便于 PROD 直传）；`description` 写明「仅供 PROD 的 PRD-5 聚合与 ASSIST 的 D24 推荐权重复用，前端勿调」。验证：`(Select-String -Path services\trade\docs\openapi.yaml -Pattern '/trade/internal/items/\{itemId\}/reviews').Count` = 1，且该行位于 `x-external-interfaces:` 段内（`Select-String -Pattern 'x-external-interfaces:' -Context 0,60` 中可见）；公开 `paths` 下 `/trade/internal/` 命中 = 0。
- [x] 2.3 在 `services/gateway/src/main/resources/application.yml` 的 `gateway.internal-paths` 增 `/api/v1/trade/internal/`，使内部接口命中即 `404 + 3006`。验证：`(Select-String -Path services\gateway\src\main\resources\application.yml -Pattern '/api/v1/trade/internal/').Count` = 1；`mvn -o -f services/gateway/pom.xml test -Dtest=InternalPathGuard*` 通过（失败时贴 `Tests run` 行）。

## 3. 数据模型：`sku` 表落表（关掉 `er.md` §5.7）

- [x] 3.1 按 `db-design` 七章规范回写 `services/prod/docs/er.md`，表数 6 → 7：§1 ER 图增 `SKU` 实体与 `ITEM — SKU` 1:N 关系；§2 实体清单增 `sku`（共享主库、不分片）；§3 设计约定增两条不变量——「`item.price` 恒等于其最便宜 SKU 的 `price`」与「两套库存账：`sku.stock` 普通库存 / `seckill_sku.stock` 活动库存，互不占用（D22）」；§5 分片矩阵增 `sku` 不分片；§6 数据字典与 §7 表设计说明书按 design D1 的列定义（`sku_id` PK / `item_id` 普通索引 / `spec NOT NULL DEFAULT ''` / `price decimal(18,2)` / `stock int UNSIGNED` / `version int UNSIGNED` / `uk_item_spec (item_id, spec)`）逐项落位。验证：`(Select-String -Path services\prod\docs\er.md -Pattern '^\| `sku`').Count` ≥2（§2 与 §5 各一行）；`Select-String -Pattern 'uk_item_spec'` 命中 ≥2（§6 与 §7）；`Select-String -Pattern '待定.*本域 `er.md` 现无 `sku`'` = 0（§5.7 的待标定行已关闭）。
- [x] 3.2 在 `er.md` §5.7 把该待标定行改为「已裁决（本变更 `add-ecommerce-contract`）：落 `sku` 表，列与索引见 §6/§7」并保留编号；同批更新 `docs/design/05-数据模型与查询方案.md` §一 的 PROD 表清单与 §二 分片方案（6 → 7 张）。验证：`(Select-String -Path docs\design\05-数据模型与查询方案.md -Pattern 'supplier_binding').Count` ≥1 且该可见清单中出现 `sku`；`node scripts/check-doc-consistency.mjs` 退出码 0。
- [x] 3.3 留痕改判：在 `openspec/changes/implement-prod-service/design.md` 的「不做什么」处把「不建 `sku` 表」改为「**已改判**：`sku` 表由 `add-ecommerce-contract` 裁决落表（依据 `docs/adr/03-裁剪说明.md` §二、D22、`04-接口文档.md` §十 的 PRD-4 依赖），本变更仍不写该表 DDL」。验证：`(Select-String -Path openspec\changes\implement-prod-service\design.md -Pattern '不建 `sku` 表').Count` = 0 且 `'已改判'` 命中 ≥1。

## 4. 派生产物与门禁

- [x] 4.1 补 `packages/api-client/src/endpoints/prod/index.ts` 与 `src/endpoints/trade/index.ts` 的端点函数（prod 16 → 18、trade 公开 16 → **19**），并按改后契约重生成 `src/generated/{prod,trade}.d.ts` 与 `services/{prod,trade}/docs/openapi.apifox.json`。验证：`(Select-String -Path packages\api-client\src\endpoints\prod\index.ts -Pattern 'export const ').Count` = 18、trade = 19；`node .dsh/regen-apifox.cjs prod` 与 `node .dsh/regen-apifox.cjs trade` 均输出 `MATCH`；`node scripts/check-handwritten-api-types.mjs` 退出码 0。
  - 注（2026-11-27 校正数字）：trade 原写「16 → 17」，实测 19。契约侧构成为 `HEAD 16 + add-prod-trade-contract-gap 的 cancel/events 2 + 本变更 /pay 1`，非本变更越界；`docs/api/04-接口文档.md:195` 已按 19 记载同一构成。
- [x] 4.2 新增 `scripts/check-doc-operation-refs.mjs`：只扫 `apps/miniprogram/docs/**/*.md`，抽出形如 `GET|POST|PUT|PATCH|DELETE /服务/路径` 的引用，与 `services/*/docs/openapi.yaml` 的 `paths` 按「方法 + 路径模板」比对（模板变量名归一为 `{}`，见 design D7 的 R1 裁决；`{xxx}` 两侧同源归一后比对、忽略 query 串），缺失即非零退出并输出「文档位置 / 引用 / 缺失路径」三项；支持 `--json`。验证：脚本对当前仓库退出码为 0（`node scripts/check-doc-operation-refs.mjs`）；构造一条缺失引用后重跑，退出码非零且报出该行（改完复原）。<br>　注：反向自测优先用脚本自带的 `--root <夹具目录>` 在临时夹具上做（不触碰真实文档）；确需改真实文档时必须先备份、验完立即还原。
- [x] 4.3 把该脚本接入 `.githooks/pre-commit` 与 CI 既有检查步骤（不新增独立流水线阶段），与 `check-doc-contract-status.mjs` 同批调用。验证：`Select-String -Path .githooks\pre-commit -Pattern 'check-doc-operation-refs'` 命中 ≥1；人为制造一条缺失引用后执行该钩子，提交被阻断。<br>　注：钩子用 `set -uo pipefail` + `run()` 汇总 `FAILED` 后 `exit 1` 阻断，不是 `set -e` 直接中断；阻断效果等价，验收时看「脚本非零 → FAILED 置位 → 钩子 exit 1」这条控制流。

## 5. 文档回写

- [x] 5.1 `docs/api/04-接口文档.md`：把 PRD-4 / PRD-5 / TRD-7 三行的状态列由「本期新增（契约无）」改为「本期新增（契约已定）」，并在 TRADE 章节的内部接口附录补 `GET /trade/internal/items/{itemId}/reviews` 一行；同步 PROD / TRADE 的接口计数声明。验证：`(Select-String -Path docs\api\04-接口文档.md -Pattern '本期新增(\*\*)?（契约无）').Count` = 0（原为 3 行，均已改「契约已定」）；`node scripts/check-doc-contract-status.mjs` 输出 `FAIL 0`。<br>　注：状态列原文带 markdown 粗体（`**本期新增**（契约无）`），字面式 `本期新增（契约无）` 在改前也是 0 命中，故验证式必须容错粗体。
- [x] 5.2 `apps/miniprogram/docs/02-页面接口映射.md`：把 P-10 / P-14 两处对 `/prod/items/{itemId}/reviews` 的待补充表述改为已定并指向 `ItemReviewPage`；把 P-07 段与 §十三 里本变更不涉及的待补充项**保留原样**（不清扫他人欠账）。验证：`node scripts/check-doc-operation-refs.mjs` 退出码 0；P-10/P-14 的 reviews 行均出现 `ItemReviewPage`；`(Select-String -Path apps\miniprogram\docs\02-页面接口映射.md -Pattern 'review_count|review_score').Count` = 0。<br>　注：原文实际写的是 `review_count` / `review_score`（字段名与契约的 `reviewCount` / `positiveRate` 不符），不是「待补充：出参结构」；本次一并修正字段名，属正解而非超范围。
- [x] 5.3 `docs/联调口径/`：`pending.md` 更新 P-30（库存回补）为「首次产生真实 `sku.stock` 后必须收口」并标注本变更；`contract.md` 登记 `sku` 表与评价内部读的归属口径；`changelog.md` 追加本变更登记。验证：`(Select-String -Path docs\联调口径\pending.md -Pattern 'add-ecommerce-contract').Count` ≥1；`node scripts/check-doc-consistency.mjs` 退出码 0。

## 6. 集成校验

- [x] 6.1 门禁全跑并贴输出：`node scripts/check-contract-drift.mjs`、`node scripts/check-doc-consistency.mjs`、`node scripts/check-doc-contract-status.mjs`、`node scripts/check-handwritten-api-types.mjs`、`node scripts/check-doc-operation-refs.mjs`，以及 `openspec validate add-ecommerce-contract --strict`。验证：六条命令逐条执行，前五条退出码 0、末条退出码 0；`check-contract-drift.mjs` 输出中 `prod` 与 `trade` 的 operation 计数分别为 **18 / 19**（数字构成见 4.1 注）。
- [x] 6.2 交叉核对形状一致性：PROD 的 `ItemReviewPage` 与 TRADE 内部接口返回的 `ItemReviewPage` 字段名、必填性、类型逐字一致；`SkuView.price` 与 `item.price` 同为 string 小数口径。验证：用 `Select-String -Path services\prod\docs\openapi.yaml,services\trade\docs\openapi.yaml -Pattern 'ItemReviewPage' -Context 0,20` 比对两处字段清单无差异；`node scripts/check-contract-drift.mjs` 退出码 0。

## Workflow follow-up

- 评审通过后归档本变更，把 delta 合并进 `openspec/specs/contract-conformance/spec.md`。
- `sku` 表的 Flyway DDL、`/skus`、`/reviews`、`/pay` 与内部评价接口的服务端实现，由后续实施变更承接（不在本变更范围）。