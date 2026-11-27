# Proposal

## Why

五个进行中变更（`add-manage-backoffice-pages` 7.3、`add-profile-management-page` 8.1、`add-supervise-pages` 5.3、`close-contract-gap-followups` 5.2、`add-assistant-dock` 7.1）的前端门禁任务全部未勾，卡在同一个红灯上：2026-11-24 20:15 实测 `pnpm test` 为 2159/2165，6 条失败被逐条归到「其他变更的文件」（`ProfilePage`、`RankingsPage`、`profile/SourceSection`、`shops/merchants`、`assist/sse` 与并发负载型超时）。于是每个变更都能说「不是我的」，红灯就长期挂账；`BASELINE.md` 只登记总数，不登记每条的归因与复跑证据，谁也判断不了它到底是不是产品缺陷。

## What Changes

- 复现并逐条分诊 `pnpm test` 的失败：判定类别（产品缺陷 / 用例缺陷 / 环境或负载）、归属文件、证据（复跑命令与输出摘要）。
- 按类别修复：产品缺陷改代码；用例缺陷改断言或补隔离，**不放宽、不跳过、不删除断言**；负载型偶发改显式 `waitFor` 超时或隔离实例。
- 连续两次全量复跑到全绿，并以复跑结果（而非旧记录）作为关闭依据。
- `BASELINE.md` 新增失败分诊表与两次复跑行，更新既有红项状态。
- 回写 `docs/frontend/联调切换清单.md` 中与事实不符的表述（页面本体已交付、M-41 / R-22 已落地、handler 已存在、`NotFoundPage` 已存在），**不触碰助手浮层 4 行**（归 `add-assistant-dock` 6.3，避免两个变更改同一张表的同一行）。
- 产出一段可被五个变更引用的「门禁复跑证据」，供它们各自勾选门禁任务使用；本变更**不代勾**他人的任务。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `delivery-baseline`: 基线台账要求「失败数非 0 时必须逐条登记分诊结论」；新增要求「失败分诊与归因」，禁止以「属于其他变更的文件」为由关闭红灯，也禁止靠放宽或跳过断言变绿。

## Impact

- `BASELINE.md`：新增分诊表与复跑行，更新 R-1 等既有红项状态。
- 失败用例与其被测代码：`apps/pc/src/pages/ProfilePage.test.tsx`、`apps/pc/src/pages/RankingsPage.test.tsx`、`apps/pc/src/features/profile/sections/SourceSection.test.tsx`、`apps/pc/src/features/shops/data/merchants.test.ts`、`packages/api-client/src/endpoints/assist/sse.test.ts`，以及各自被指向的实现文件（以任务 1.1 的实际复现清单为准，不按旧记录点名）。
- 文档：`docs/frontend/联调切换清单.md`（仅过期事实表述）。
- 不涉及：接口契约、网关路由、数据库、环境变量；不改 `services/*` 与 `openspec/specs/` 的主规格。
- 与五个进行中变更的关系：本变更只做证据供方与台账登记，不修改它们的任务勾选状态。