# Proposal

## Why

`add-prod-trade-contract-gap` 完成后留下四项同方向欠账：新增的状态列门禁脚本 `check-doc-contract-status.mjs` **没有任何入口调用**（spec 要求「检出并阻断」，「阻断」未交付）；取消/超时关单的「触发库存回补」在契约里是一句承诺，却没有机制、也没登记；秒杀凭证 `seckillVoucher` 是 PROD→TRADE 的跨服务字段，未进联调口径；`04-接口文档.md` §八「不落地的 8 个」与契约实际数量对不上。此外上一份变更的 proposal 未回写 D8/D9 与新增脚本，归档时会对不上代码。

## What Changes

- 门禁接入：`.githooks/pre-commit` 与 `.github/workflows/pr-checks.yml` 增加 `check-doc-contract-status` 调用。
- 跨端口径登记：`docs/联调口径/contract.md` 增 C-16（`seckillVoucher`）、`pending.md` 增 P-30（库存回补机制），`changelog.md` 追加一行。
- 契约描述澄清：`trade` 的 cancel 描述标注「回补机制待定，见 P-30」，不虚构机制。
- 文档订正：`04-接口文档.md` §八「不落地的 8 个」按契约逐条核对后订正数量与漏项。
- 回写：上一变更 `proposal.md` 的 What Changes / Impact 补齐实际改动（D8/D9、新脚本）。
- 不做：回补机制本身、delivery 漂移、前端手写同名类型、prod 端点缺口——均为他域存量。

## Capabilities

### New Capabilities

（无。）

### Modified Capabilities

- `contract-conformance`: 门禁入口必须接入提交与合入流程；跨服务字段与行为承诺必须登记口径编号或显式标注待定。

## Impact

- 流程：`scripts/check-doc-contract-status.mjs`（只接入，不改逻辑）、`.githooks/pre-commit`、`.github/workflows/pr-checks.yml`。
- 契约：`services/trade/docs/openapi.yaml`（仅 operation 描述，不改形状）。
- 文档：`docs/联调口径/{contract,pending,changelog}.md`、`docs/api/04-接口文档.md`。
- 工件：`openspec/changes/add-prod-trade-contract-gap/proposal.md`（只补「已做」，不改范围）。