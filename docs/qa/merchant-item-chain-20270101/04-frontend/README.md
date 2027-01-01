# add-merchant-item-chain · 前端实施证据（任务 5.1–5.3、6.1–8.4）

采集时间：2027-01-01（Asia/Shanghai）。本目录只记录前端改动与命令实测输出，不包含验收判定。

## 一、改动文件清单

### 小程序（任务 5.1–5.3）
- `apps/miniprogram/src/pages/item/list.vue`（新增，2978 B）
- `apps/miniprogram/src/pages/item/list-page.ts`（新增，5627 B）
- `apps/miniprogram/src/pages/item/list-page.spec.ts`（新增，3322 B）
- `apps/miniprogram/src/pages/item/list.spec.ts`（新增，3661 B）
- `apps/miniprogram/src/pages.json`（新增 `pages/item/list`）
- `apps/miniprogram/src/router/routes.ts`（PAGE_PATHS.itemList、P-18）
- `apps/miniprogram/src/router/routes.spec.ts`（15 条口径）
- `apps/miniprogram/src/router/reachability.spec.ts`（15 页、移除 P-10 例外）
- `apps/miniprogram/src/pages/home/quick-entries.ts`（itemDetail → PAGE_PATHS.itemList、available:true）
- `apps/miniprogram/src/pages/home/HomeBoard.vue`（入口注释与文案口径）
- `apps/miniprogram/src/pages/home/home-board.spec.ts`（入口断言）

### PC 页面（任务 6.1–8.4）
- `apps/pc/src/pages/ManageOnboardPage.tsx`（新增，7709 B）
- `apps/pc/src/pages/ManageOnboardPage.test.tsx`（新增，4736 B）
- `apps/pc/src/pages/ManageProductsPage.tsx`（上架抽屉、空态与错误映射）
- `apps/pc/src/pages/ManageProductsPage.test.tsx`（追加 1 条上架抽屉用例）
- `apps/pc/src/pages/SuperviseCertReviewPage.tsx`（新增，6122 B）
- `apps/pc/src/pages/SuperviseCertReviewPage.test.tsx`（新增，3202 B）
- `apps/pc/src/pages/SuperviseItemReviewPage.tsx`（新增，5279 B）
- `apps/pc/src/pages/SuperviseItemReviewPage.test.tsx`（新增，3088 B）

### PC 路由与装配
- `apps/pc/src/routes/paths.ts`（M-02 / R-03 / R-23 路径常量）
- `apps/pc/src/routes/registry.ts`（M-02、R-03 `delivery:'in-scope'`；新增 R-23 与导航）
- `apps/pc/src/routes/pages.ts`（三条 lazy 映射）
- `apps/pc/src/routes/ManagePageEntries.tsx`（M-02 entry）
- `apps/pc/src/routes/registry.test.ts`、`router.test.tsx`、`pages.test.tsx`、`registered.test.ts`（可路由 20 条、已实现页计数与 pageId 清单）

### API client（前端取数层）
- `packages/api-client/src/endpoints/aicore/index.ts`（新增 `uploadOcrImage`，multipart 直传 uploadUrl）
- `packages/api-client/src/endpoints/cred/index.ts`（`reviewMerchants`）
- `packages/api-client/src/endpoints/prod/index.ts`（`listItemsReview`、`listSuppliersMine`）
- `packages/api-client/src/generated/cred.d.ts`、`prod.d.ts`（按契约重新生成的类型）

## 二、命令与实测输出

完整摘录见同目录 `test-output.txt`。要点：

| 命令 | 实测结果 | 退出码 |
| --- | --- | --- |
| `pnpm lint` | 无输出错误，`eslint` 正常结束 | 0 |
| `pnpm typecheck`（根脚本，PC/shared/api-client/ui/小程序） | 无类型错误 | 0 |
| `pnpm exec tsc -p apps/pc/tsconfig.json --noEmit --strict --noUnusedLocals --noUnusedParameters --noFallthroughCasesInSwitch` | 无类型错误 | 0 |
| `pnpm exec tsc -p packages/api-client/tsconfig.json --noEmit --strict --noUnusedLocals --noUnusedParameters` | 无类型错误 | 0 |
| 小程序 tsc（同上 strict 参数） | 无类型错误 | 0 |
| PC 新增/修改页面 4 个测试文件 | Test Files 4 passed，Tests 22 passed | 0 |
| PC 路由 `registry/pages/registered` 3 个测试文件 | Test Files 3 passed，Tests 109 passed | 0 |
| PC `router.test.tsx` | Test Files 1 passed，Tests 54 passed | 0 |
| 小程序 5 个相关 spec | Test Files 5 passed，Tests 45 passed | 0 |
| `pnpm --filter @minsheng/miniprogram build:mp-weixin` | `DONE Build complete.`（构建前 FREE_GiB=7.13） | 0 |
| `npx --no-install openspec validate --all --strict` | `Totals: 36 passed, 0 failed (36 items)` | 0 |
| `node scripts/check-doc-consistency.mjs` | `PASS 19 / FAIL 0 / SKIP 3`，无差异 | 0 |

未运行仓库根全量 `pnpm test`（本轮只运行与改动相关的定向用例），因此不对全量测试作任何结论。

## 三、构建产物（MP）

命令：`pnpm --filter @minsheng/miniprogram build:mp-weixin`。
- `apps/miniprogram/dist/build/mp-weixin/app.json` 的 `pages` 包含 `pages/item/list`（node 读取结果为 `true`）
- `apps/miniprogram/dist/build/mp-weixin/pages/item/list.js`（1529 B）、`list.json`（128 B）、`list.wxml`（1251 B）、`list.wxss`（0 B）
- 页面逻辑在 `pages/item/list-page.js`：包含 `溯源暂不可用` 与 `prod/items/recommended` 字符串

## 四、缺项与限制（如实记录）

1. 契约 `services/prod/docs/openapi.yaml` 的 `ItemCreateRequest` 未声明 `batchId`、`price`、`supplierId` 的 `pattern`（只有 example / 说明）；页面按 tasks.md 与现有示例实现了前端正则，若后端正则不同需以后端为准调整前端，未改契约。
2. R-03 证照核验列表的数据契约 `MerchantAuditItem` 无 `category` 字段，页面按现有契约用 `industry` 映射「品类」列；`CertStatusBadge` 复用现有组件，`certStatus` 展示的是契约枚举（测试用 `UNDER_REVIEW` → 文案「核验中」）。
3. 证照上传走 `POST /aicore/ocr/uploads` 取凭证后，以 multipart 字段 `file` 直传 `uploadUrl`。当前后端提供的是 mock OSS 通道，不代表已验证真实 OSS；`uploadOcrImage` 放于 `@minsheng/api-client`（eslint 仅在该包豁免 fetch），未让页面直接发请求。
4. 未启动 Docker/服务栈，未跑浏览器点击自动化、未做真机/微信开发者工具走查、未做人工目视核对；所有功能仅由 jsdom/vitest 单元测试与构建产物检查支撑。
5. 未修改 `services/` 下文件（git status 中的 services 改动属于后端并行工作，不是本单产物）；未改 PRD/specs/tasks；未 commit、未 push、未勾选 tasks.md。
