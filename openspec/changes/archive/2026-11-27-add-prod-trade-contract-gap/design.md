# Design

## Context

`docs/api/04-接口文档.md` 把 5 个操作标注为「本期新增（契约无）」：`PRD-6/7/8`（秒杀列表、详情、扣库存）、`TRD-8`（取消未支付订单）、`TRD-9`（订单事件时间轴）。本仓规则是「`services/*/docs/openapi.yaml` 是接口唯一可手改源」，类型产物由它重生成并入库存，`check-contract-drift` 负责一致性。前端「MSW 先行」方案要求 mock 与将来实现共享同一份形状，否则必然漂移。

## Goals / Non-Goals

**Goals:**
- 让 5 个缺口端点有可被生成的契约形状，前端 mock 与端点函数都从它派生。
- 文档状态与契约一致，漂移门禁覆盖新增 operation。

**Non-Goals:**
- 不实现任何服务端逻辑（PROD/TRADE 仍为骨架）。
- 不改既有 operation 的语义。**例外（D8）**：为闭合秒杀凭证握手，在 `POST /trade/orders` 的 `OrderCreateRequest` 上新增一个**可选**字段 `seckillVoucher`——纯加法、不改变既有字段与既有调用方的行为。
- 不做支付通道（`/pay` 的模拟语义已定，本变更不涉及）。

## Decisions

### D1 只补契约，不补实现

契约先行是为了锁形状，不是为了跑通。实现留在后续后端变更，避免把「定义」和「落地」混在一次改动里。
备选：契约与实现同批（否决：把 10 天后端塞进一个前端先行变更，失去分批价值）。

### D2 秒杀归 PROD、订单操作归 TRADE

沿用 D21（秒杀是 PROD 内模块）与 D20（订单状态机归 TRADE）；新增 operation 挂在各自服务的既有 `paths` 下，不新建服务。
备选：秒杀独立服务（否决：演示规模不值得，且与既有权衡冲突）。

### D3 复用既有 schema，不新建同形结构

秒杀条目复用 `MarketItem`，订单取消/事件复用 `OrderView` 与新建的 `OrderEvent`；路径参数与错误码沿用 `_common` 的公共定义。
备选：为秒杀新建一套 SKU schema（否决：会与商品域出现两份口径）。

### D4 生成物重生成并纳入漂移门禁

改完两份 `openapi.yaml` 后重生成 `packages/api-client/src/generated/`，由 `check-contract-drift` 与手写类型守卫覆盖新增 operation。
备选：手写类型（否决：门禁会直接判红）。

### D5 门禁验收口径以「本变更零新增」为准

现状（2026-11-22 实测）：`check-contract-drift` 基线 exit 1，已有 11 条产物流失（delivery 8 条、prod 3 条，均属其他变更域的 apifox 派生同步欠账）；`check-handwritten-api-types` 基线 exit 1，`apps/pc/src/routes/registry.gate.test.ts` 有 1 处手写同名类型（属前端路由变更域）。这些缺口都不在本变更写域内。

裁决（用户 2026-11-22 选择「本变更加严口径」）：tasks 3.2 的 exit 0 收窄为本变更口径——

- prod/trade 新增的 5 个 operation 必须在 `openapi.yaml` 与 `openapi.apifox.json` **双向一致**，本变更不新增任何 MISSING/EXTRA；
- 两条门禁相比基线「零新增」漂移/违规（基线清单见 `.tmp/fanout/add-prod-trade-contract-gap/`）；
- 基线存量缺口记录在案、留给对应变更修复，不并入本变更。

代价：门禁总账仍为红；换来的是只对本变更会引入的漂移负责，不顺手改他人写域。

后续进展（G7 规范化重派生后）：apifox 改回由 `.dsh/regen-apifox.cjs` 从 yaml 派生（`MATCH`，全 LF），顺带治好了 prod 那 3 条既存 MISSING（inquiries / recommended / review），漂移总账由 11 行降为 8 行、残留全部属 delivery。手写同名类型仍只 1 处（`apps/pc/src/routes/registry.gate.test.ts:182`），不属本变更写域。

### D6 文档同步口径：改接口数、不 bump 契约版本

`docs/联调口径` 与各服务 README 的一致性检查（`check-doc-consistency.mjs`）比对「README 声明的接口数 / 契约版本」与 `openapi.yaml`。新增 operation 后两处 README 的接口数必然落后（prod 13→16、trade 16→18），必须同步；但**不 bump `info.version`**：本变更只做加法、未改既有 operation 语义，且 `er.md` 等多处文档按 `v1.2.0` 交叉引用，bump 会引出与本次无关的连锁回写。版本语义化留到归档批次统一处理。

### D7 为「状态列与契约一致」补机械检出臂

spec 的 Scenario「状态列与契约一致」要求「一致性检查报出该差异并阻断」，本文件 Risk 缓解项也写了「一致性脚本覆盖 `04-接口文档.md` 的状态列」，但实测 `check-doc-consistency.mjs` 只有 4 条断言（契约版本 / 接口数 / 汇总章小节数 / E-P-C 编号），**不覆盖状态列**——spec 与实现不符。

裁决：新增独立脚本 `scripts/check-doc-contract-status.mjs` 承担该断言——对**已登记行**做双向校验（A：契约已有但文档标「契约无」；B：文档标「已定」但契约没有），「契约有、文档完全未登记」只统计不判红（文档有意不登记 M2 占位/内部接口）；带 `--self-test` 与 `--root` 夹具；不动既有脚本（避免扰动另外 9 个服务的既有 PASS 账），tasks.md 增 4.3 追踪。代价：多一个 CI 入口待接入（D7 承认的遗留项）；收益是 spec 的 Scenario 首次有了可执行证据。

### D8 秒杀凭证握手：`OrderCreateRequest` 增可选 `seckillVoucher`

PRD-8 要求秒杀下单「返回秒杀凭证，交给 TRADE 建单」，但 `POST /trade/orders` 的 `OrderCreateRequest` 只有 `itemId/qty/remark`，凭证无处可传——这是前端 MSW 链路的唯一断点。裁决（用户 2026-11-22 明确要求补此握手）：在 `OrderCreateRequest` 增**可选** `seckillVoucher`（string，≤64），描述写明「由 PROD 秒杀下单返回；携带时 TRADE 建单前须校验凭证「一次性 + 未过期 + 与 itemId 匹配」，校验失败按 3007 返回（HTTP 422，与同文件其余 3007 场景一致）；缺省即普通下单」。

备选：另建 `POST /trade/seckill-orders`（否决：秒杀与普通下单出现两条建单路径，订单状态机要分叉）；在建单请求里同时加 `actId`/`source`（否决：凭证自描述，三处冗余必漂移）。

不做：取消/超时关单「回补活动库存」的机制仍不定（见 Open Questions）——那是 TRADE→PROD 的异步反哺，不改变建单形状。

### D9 用 `.gitattributes` 锁住派生产物的行尾

`core.autocrlf=true` 且仓库无 `.gitattributes`：`regen-apifox.cjs` / `gen-types.mjs` 输出 LF，但 checkout 会把 `openapi.apifox.json` 与 `generated/*.d.ts` 转成 CRLF，导致 `regen-apifox` 的字节比对（`MATCH`）在重新 checkout 后必然失败、一重打包就整文件重写。

裁决：新增 `.gitattributes`，只对 `services/*/docs/openapi.apifox.json` 与 `packages/api-client/src/generated/*.d.ts` 强制 `text eol=lf`（并让 `.gitattributes` 自身也 LF）；**不碰**手写源（`openapi.yaml`、`*.md`）——它们行尾现状不一，强制统一会在他人写域制造整文件 diff。验收：临时仓库开 `autocrlf=true` 重建工作区后，被覆盖文件为 LF、未覆盖的对照文件为 CRLF。

## Risks / Trade-offs

- [契约先行、实现滞后导致形状偏差] → 漂移门禁在实现落地时必须重跑；偏差走契约修改而非改前端。
- [秒杀库存语义容易被写错] → 沿用 D22「活动库存独立分配」，在 schema 描述里写明，不靠注释约定。
- [文档状态列漏改] → 一致性脚本覆盖 `04-接口文档.md` 的状态列。

## Migration Plan

1. 改两份 `openapi.yaml`；
2. 重生成类型产物与端点函数；
3. 跑漂移门禁与手写类型守卫；
4. 回写 `04-接口文档.md` 状态列。
   回滚：契约与产物同批回退，门禁仍可通过。

## Open Questions

- 订单事件是否包含操作者身份字段？（默认含 `actorRole`，随实现确认）
- **跨服务凭证握手（D8 已闭合）**：`OrderCreateRequest.seckillVoucher` 可选字段已入契约，失败语义 3007。
- **取消/超时关单的库存回补机制仍未定**：TRADE 侧 cancel 声明「触发库存回补」，但回补走 HTTP 同步、MQ 事件还是对账补偿未定，责任方（PROD 的活动库存账本）也未写进契约。建议在 `docs/联调口径/pending.md` 登记一条 C/P 条目（本轮该目录被并发会话写入，未落笔）。