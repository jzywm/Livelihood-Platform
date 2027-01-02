# W303 / N-02 前端小修：供应商编号只读框灰色背景

日期：2027-01-03
范围：仅 `apps/pc/src/pages/ManageProductsPage.tsx` 与 `apps/pc/src/pages/ManageProductsPage.test.tsx`。
未 commit、未 push、未勾 tasks、未改契约/后端。

## 改动

| 文件 | 行号 | 改动 |
|---|---|---|
| `apps/pc/src/pages/ManageProductsPage.tsx` | 451–466（关键行 461） | 上架抽屉「供应商编号」只读输入框在已回填（`supplierId` 非空）时，`backgroundColor` 由 `designTokens.color.bgContainer`（`#FFFFFF`）改为 `designTokens.color.bgPage`（`#F5F6F8`）；保留 `readOnly`、`designTokens.color.textSecondary`（`#4B5563`）文字色、既有 `aria-label` 与 `label htmlFor`。未回填时仍用 `fieldStyle`。 |
| `apps/pc/src/pages/ManageProductsPage.test.tsx` | 33（import）、78–88 | 引入 `designTokens`；在既有 AC-17 用例中新增断言：已回填只读框的 `style.backgroundColor` 等于 `bgPage` 经 `getComputedStyle` 解析后的颜色，并显式断言为 `rgb(245, 246, 248)`，文字色为 `rgb(75, 85, 99)`；原 `readOnly` 断言保留。 |

`designTokens.color.bgPage` 定义见 `packages/ui/src/tokens/tokens.ts:89`（`'#F5F6F8'`）；`bgContainer` 在同文件 `:91`（`'#FFFFFF'`）。

## 命令与实测输出

### 定向 vitest（原始命令）

`pnpm exec vitest run apps/pc/src/pages/ManageProductsPage.test.tsx`

```text
 ✓ apps/pc/src/pages/ManageProductsPage.test.tsx (15 tests) 65560ms
 Test Files  1 passed (1)
      Tests  15 passed (15)
   Start at  01:09:46
   Duration  125.71s (transform 3.79s, setup 119ms, collect 32.72s, tests 65.56s, environment 6.61s, prepare 814ms)
VITEST_PLAIN_EXIT=0
```

输出原文：`vitest-manage-products.txt`。

补记：首次以同一命令执行时，vitest worker 异常退出（`Error: Worker exited unexpectedly`，测试 0 条执行），当时可用内存仅 4.37 GiB；随后以 `--pool=forks --poolOptions.forks.singleFork=true` 得到同样的 15 passed（输出见 `vitest-manage-products-singlefork.txt`），再用原始命令复跑通过（见上）。首次崩溃栈见会话日志 `call_00_...`，未留存为独立文件。

### typecheck

`pnpm typecheck`（仓库根，五段 tsc：pc / shared / api-client / ui / miniprogram，含 `--strict --noUnusedLocals`）

```text
TYPECHECK_EXIT=0
```

输出原文：`typecheck.txt`。

### lint

`pnpm lint`（仓库根 eslint）

```text
LINT_EXIT=0
```

输出原文：`lint.txt`。

### 仓库校验（AGENTS.md 要求）

- `npx --no-install openspec validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`，`OPENSPEC_EXIT=0`（`openspec.log`）
- `node scripts/check-doc-consistency.mjs` → `PASS 19 / FAIL 0 / SKIP 3`，`DOCCHECK_EXIT=0`（`doccheck.log`）

## 未做项

- 未启动服务、未跑浏览器/Electron 页面走查，未做人工目视核对；灰底仅由 jsdom 样式断言与令牌值核对。
- 未跑仓库根全量 `pnpm test`（本单只要求定向用例）。
- 未 commit/push；未勾选 `openspec/changes/*/tasks.md`。
