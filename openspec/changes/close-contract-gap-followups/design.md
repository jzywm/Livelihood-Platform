# Design

## Context

上一变更（`add-prod-trade-contract-gap`）已 `isComplete`，tks 全勾，但仍未归档。它交付了 `scripts/check-doc-contract-status.mjs`（含 `--self-test` 与 `--root` 夹具），设计 D7 自认「多一个 CI 入口待接入」。本仓门禁现状：`.githooks/pre-commit` 只跑 `pnpm lint`、`check-doc-consistency`、`openspec validate --all --strict`；`.github/workflows/pr-checks.yml` 的 verify job 有 doc-consistency 与 `check-contract-drift --report`（注释仍写「11 条 apifox 落后」，实测已降为 8 条且全属 delivery）。`docs/联调口径` 现有编号到 C-15 / P-29。

## Goals / Non-Goals

**Goals:**
- 让「检出并阻断」中的「阻断」真正成立，且不误伤他域存量。
- 让 `seckillVoucher` 与「库存回补」两处跨服务约定可从编号反查。
- 让 04 §八的数量与契约逐条一致。
- 让上一变更的 proposal 与代码对得上。

**Non-Goals:**
- 不实现库存回补（依赖 PROD 活动库存账本实现）。
- 不修 delivery 的 8 条 apifox 漂移、不修前端手写同名类型、不补 prod 的 2 个端点函数。
- 不重开上一变更的范围或任务。

## Decisions

### D1 两处入口都接：pre-commit + pr-checks

只接 CI 会让坏提交先落地、事后才发现；只接 pre-commit 则 `--no-verify` 一绕就没了。两处同一条命令，口径一致。
备选：只接 CI（否决：反馈太晚）；只接本地（否决：可被跳过）。

### D2 回补机制登记为 P 条目，不定机制

回补要走事件、HTTP 同步还是对账补偿，取决于 PROD 的活动库存账本怎么实现；现在拍板会锁死错误方案。P-30 只写责任方、候选方案与待定项。
备选：现在定事件驱动（否决：PROD 还没有事件出口，写了也是空话）。

### D3 `seckillVoucher` 登记为 C 条目

它是 PROD→TRADE 的跨服务字段（凭证一次性、未过期、与 `itemId` 匹配，失败 3007/422），必须与契约同源可查，不能只躺在 design 的 Open Questions 里。

### D4 契约描述只加「待定 + 编号」指针

`openapi.yaml` 是接口事实源，不是设计文档。cancel 的描述只补一句「回补机制待定，见 P-30」，不写实现细节，避免把未定方案写进契约。

### D5 04 §八 只订正数量与漏项，不重排整章

按 `services/prod/docs/openapi.yaml` 的 16 个 operation 逐条标注「落地 / 不落地」，订正「8 个」为核对后的实际值并补上被漏掉的名称；差额来源写进提交说明，不在文档里展开。

### D6 回写上一变更 proposal 时只补「已做」

只动 `What Changes` / `Impact` 两节，补 D8（`seckillVoucher`）、D9（`.gitattributes`）与新增脚本；不改 Capabilities、不改 tasks、不重判范围，回写后 `openspec validate add-prod-trade-contract-gap --strict` 必须仍 valid。

## Risks / Trade-offs

- [门禁接入后他人提交被拦] → 脚本只对已登记行判红（D7 原有口径），未登记只统计；`--self-test` 便于排障。
- [C/P 编号与并发会话撞号] → 先占号（C-16 / P-30）再落笔，并在 `changelog.md` 追加一行。
- [04 §八 订正引出争议] → 以 `openapi.yaml` 逐条标注为准；有争议的名称写进提交说明，不在文档里辩论。
- [回写被当成改范围] → 只动两节；validate 必须仍 valid；若 reviewer 认为越界，可退回为「在 follow-up 里记录差异」。

## Migration Plan

1. 本地接 pre-commit 并做一次「故意改坏 → 被拦 → 还原」验证；
2. 接 pr-checks 并同步其注释里的漂移条数；
3. 登记 C-16 / P-30 与 changelog；
4. 契约描述加指针并重生成产物；
5. 订正 04 与回写上一变更 proposal；
6. 全量门禁 + `openspec validate --all --strict`。

## Open Questions

- 回补最终走事件还是对账？由 PROD 实现批次定，P-30 承载。