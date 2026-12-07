# Tasks

> 顺序按 TDD：先让用例红，再改实现转绿，最后跑门禁。每步验证命令与结果写在任务里，不凭印象勾选。

## 1. 回归测试先行

- [x] 1.1 在 `apps/pc/src/pages/ShopDetailPage.test.tsx` 增加「关闭态：成功态也不渲染『我要投诉』入口」用例，并让既有入口用例（点击 / 编码 / 异常 id）显式打开开关替身；验证：`npx vitest run apps/pc/src/pages/ShopDetailPage.test.tsx` 中新用例红、失败原因为「链接仍然存在」，其余用例绿。
- [x] 1.2 增加「真实模块的开关仍为 `false`」用例（`vi.importActual`），防止为了过测试把常量翻成 `true`；验证：同命令中该用例绿。

## 2. 修复实现

- [x] 2.1 把详情页投诉动作行改为由 `PC_CONSUMER_OFFSCOPE_ENTRIES` 条件渲染（关闭时动作行与链接都不进入组件树，不残留空容器）；验证：1.1 转为绿，`npx vitest run apps/pc/src/pages/ShopDetailPage.test.tsx` 24/24 通过。

补充（同属本任务、实现后才暴露）：`apps/pc/src/routes/acceptance.test.tsx` 原以 `shop-complaint-link` 作为「档案成功态已拿到联调数据」的哨兵，入口下线后哨兵失效；改取 `shop-header-name`（同样只在成功态出现），并在注释里写明原因。验证：`npx vitest run apps/pc/src/routes/acceptance.test.tsx` 42/42 通过。

## 3. 文档与口径同步

- [x] 3.1 更新 `ShopDetailPage.tsx` 文件头「投诉动作」说明与 `features/home/offScopeEntries.ts` 的「谁共用它」清单，登记一店一档投诉入口；验证：两处注释都在，且与实际条件渲染一致。
- [x] 3.2 回写 `docs/qa/PC-缺陷台账.md` 的 BUG-04 状态为「已修」，注明承接变更名与验证命令；验证：条目含 `fix-shop-detail-complaint-entry`。

## 4. 门禁

- [x] 4.1 `pnpm typecheck`；验证：exit 0。

  首跑 exit 2 的失败点是小程序演示层字段表（`ORDER_DETAIL_SHAPE` 缺 `deliveryOrderId`），与本次改动无关，已由并行变更 `align-demo-order-detail-shape` 修复；修复后复跑 `pnpm typecheck` **exit 0**（2026-12-05 20:39，五份 tsconfig 全过）。

- [x] 4.2 `pnpm lint`；验证：exit 0（实测 19:43，含新增 mock 与条件渲染）。
- [ ] 4.3 `pnpm test`（全量）；验证：exit 0，记录通过用例数与耗时。

  现状：**3157/3158 通过、1 例失败、exit 1**（20:09 复跑，253 文件）。唯一失败为 `apps/pc/src/routes/acceptance.test.tsx > 6.1 > CONSUMER 直达 /shops 渲染 找好店`：全量并发下该文件耗时 **306 s**（独立跑 43 s），懒加载超 60 s 预算；**同一用例在 `BASELINE.md` §「前端全量复跑」已被登记为并发负载偶发**（含「隔离复跑 42/42 通过」的结论），本次现象与之一致。隔离与联跑证据：`npx vitest run ShopDetailPage.test.tsx` 24/24、`npx vitest run acceptance.test.tsx` 42/42、两文件联跑 66/66。判定：非本变更引入，门禁红项按既有偶发处理，不勾「exit 0」。
- [x] 4.4 `openspec validate fix-shop-detail-complaint-entry --strict`；验证：exit 0（输出 `Change … is valid`，skip_specs 提示为 INFO）。

## Workflow follow-up

- 归档前确认 `docs/qa/PC-缺陷台账.md` 的 BUG-04 已标「已修」，且 `openspec validate --all --strict` 全绿。
- 若后续 S-09 进入 PC 交付面，需同时打开首页与详情页共用的 `PC_CONSUMER_OFFSCOPE_ENTRIES`，本变更不预置该动作。
- `apps/miniprogram/src/demo/contract.ts` 的类型断言红项单独承接（先确认是 TRADE 生成物新增字段还是演示字段表过期），不要与本变更混在一起。