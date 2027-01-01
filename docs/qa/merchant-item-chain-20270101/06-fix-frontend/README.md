# W300 · PC 端返修证据（缺陷 1、2 / AC-12、13、17）

日期：2027-01-01（Asia/Shanghai）
仓库：`C:\soft\progrom\Livelihood-Platform`
范围：仅 `apps/pc/` 下前端文件与证据目录；未启动服务、未做浏览器走查、未 commit/push、未勾 tasks。

## 改动与缺陷对应

| 项 | 文件:行号 | 改动 |
| --- | --- | --- |
| 缺陷 1 登录页验证码字段 | `apps/pc/src/pages/LoginPage.tsx:10-11,452-460` | `CaptchaChallenge` 注释补 `type/image/backgroundImage` 互斥说明；取图由只读 `backgroundImage` 改为按 type 分支：`SLIDER` 读 `backgroundImage`，`IMAGE`（及非 SLIDER）读 `image`。 |
| 缺陷 1 mock 契约同步 | `apps/pc/src/mocks/handlers/acc.ts:36-37,220-224` | ACC-01 mock 改为 `IMAGE` 返回 `image: CAPTCHA_IMAGE`、`backgroundImage:null`、`sliderImage:null`；`SLIDER` 才返回 `backgroundImage/sliderImage`。 |
| 缺陷 1 测试 | `apps/pc/src/mocks/handlers/handlers.test.ts:633`；`apps/pc/src/pages/LoginPage.test.tsx:59-64,143-153` | mock 断言改读 `body.data.image`；LoginPage 夹具改 `image`，新增用例让响应同时带错误 `backgroundImage`，断言 `<img src>` 取 `image`，覆盖 IMAGE 读错字段回归。 |
| AC-12 指出缺失字段 | `apps/pc/src/pages/ManageOnboardPage.tsx:10-18,54-63,103-112,176-270` | 新增 `FieldErrors` 与四项必填字段文案；提交时逐字段收集缺失，汇总 `feedback` 并给四个字段渲染行内 `<p>`、`aria-invalid`、`aria-describedby`；输入/上传后清除对应错误。`ManageOnboardPage.test.tsx:76-102` 断言四项错误与 aria，`:104-123` 单独断言只留空法定代表人时指出该字段且不发请求。 |
| AC-13 3008 文案 | `apps/pc/src/pages/ManageOnboardPage.tsx:39,119-121,137-150` | `errorText` 的 3008 改为「该营业执照已入驻，请勿重复提交」；`handleSubmit` 用 `failure` 保留服务端映射，`outcome === 'unknown'` 时优先展示 `failure`，避免 3008 被通用「提交结果未知」覆盖。`ManageOnboardPage.test.tsx:125-141` 断言含「该营业执照已入驻」、不含「提交结果未知」、无成功态。 |
| AC-17 进页读绑定/只读回填 | `apps/pc/src/pages/ManageProductsPage.tsx:179-196,283,358,446-470` | `useEffect` 改为挂载即调 `GET /prod/suppliers/mine`（依赖 `[]`），成功回填 `supplierId`；抽屉不再打开时重置。供应商输入框 `readOnly`，有值时为灰底/次要文字色；提交按钮保持 `!supplierLoaded || !supplierId` 禁用。`ManageProductsPage.test.tsx:64-105` 断言进页即调用、提交回填只读、幂等拉取与刷新。 |
| AC-17 未绑定禁用+提示 | `apps/pc/src/pages/ManageProductsPage.tsx:283,350-382` | `supplierUnbound = supplierLoaded && !supplierId`；上架按钮 `disabled`；提示「当前账号未绑定供应商」渲染在列表区域之外，`items/mine` 403/2002 落到列表通用 forbidden 态时提示与禁用入口仍可见。`ManageProductsPage.test.tsx:109-125` 用 403+2002 mock 断言提示、按钮禁用、列表不渲染数据表。 |
| 缺陷 2 CSP 直传目标 | `apps/pc/index.html:17-21,28` | `connect-src` 由 `'self'` 扩为 `'self' http://127.0.0.1:8083 http://localhost:8083`，仅登记 OCR 上传直传的两个 mock OSS origin；`default/script/style/img/font` 其余指令未变，未使用通配符或 `https:`。注释同步说明已登记直传目标。 |

## 实际执行的命令与结果

以下均在本工作区执行，原始输出见同目录 txt 文件。

1. 定向单测：
   ```
   pnpm exec vitest run apps/pc/src/pages/LoginPage.test.tsx apps/pc/src/mocks/handlers/handlers.test.ts apps/pc/src/pages/ManageOnboardPage.test.tsx apps/pc/src/pages/ManageProductsPage.test.tsx
   ```
   实测：`Test Files 4 passed (4)`、`Tests 212 passed (212)`、exit 0；输出 `vitest-targeted.txt`。

2. 路由相关单测（8 个文件，不含 acceptance）：
   ```
   pnpm exec vitest run apps/pc/src/routes/registry.test.ts apps/pc/src/routes/registry.gate.test.ts apps/pc/src/routes/registered.test.ts apps/pc/src/routes/router.test.tsx apps/pc/src/routes/pages.test.tsx apps/pc/src/routes/access.test.tsx apps/pc/src/routes/SessionGate.test.tsx apps/pc/src/routes/superviseDrilldown.test.tsx
   ```
   实测：`Test Files 8 passed (8)`、`Tests 195 passed (195)`、exit 0；输出 `vitest-routes.txt`。

3. 路由验收测试（已知偶发失败文件，本次实跑通过）：
   ```
   pnpm exec vitest run apps/pc/src/routes/acceptance.test.tsx
   ```
   实测：`Test Files 1 passed (1)`、`Tests 43 passed (43)`、exit 0；输出 `vitest-acceptance.txt`。

4. 类型检查：
   ```
   pnpm typecheck
   ```
   实测：exit 0（`apps/pc`、`packages/shared`、`packages/api-client`、`packages/ui`、`apps/miniprogram` 五段 tsc 均通过）；输出 `typecheck.txt`。

5. Lint：
   ```
   pnpm lint
   ```
   实测：exit 0；输出 `lint.txt`。

6. CSP 文本断言检查：在 `apps/pc` 内 grep `connect-src|Content-Security-Policy|127.0.0.1:8083`，仅命中 `apps/pc/index.html:17,28` 与 `apps/pc/vite.config.ts:70`（serve 模式剥离 meta 的插件），无测试断言 CSP 文本，无需同步测试。

7. 仓库要求的文档校验（因新增本证据 README 后执行）：
   ```
   npx openspec validate --all --strict
   node scripts/check-doc-consistency.mjs
   ```
   实测：openspec `Totals: 36 passed, 0 failed (36 items)`、exit 0（`openspec-validate.txt`）；文档一致性 `PASS 19 / FAIL 0 / SKIP 3`、exit 0（`doc-consistency.txt`）。

## 改动文件

`git diff --stat` 限定前端范围：
```
 apps/pc/index.html                            |   9 +-
 apps/pc/src/mocks/handlers/acc.ts            |  11 ++-
 apps/pc/src/mocks/handlers/handlers.test.ts  |   4 +-
 apps/pc/src/pages/LoginPage.test.tsx         |  15 +++-
 apps/pc/src/pages/LoginPage.tsx              |  13 ++-
 apps/pc/src/pages/ManageOnboardPage.test.tsx |  54 ++++++++++-
 apps/pc/src/pages/ManageOnboardPage.tsx      | 125 +++++++++++++++++++++++---
 apps/pc/src/pages/ManageProductsPage.test.tsx|  30 +++++--
 apps/pc/src/pages/ManageProductsPage.tsx     |  44 +++++++--
 9 files changed, 270 insertions(+), 35 deletions(-)
```

本目录新增：`README.md`、`vitest-targeted.txt`、`vitest-routes.txt`、`vitest-acceptance.txt`、`typecheck.txt`、`lint.txt`、`openspec-validate.txt`、`doc-consistency.txt`。

工作区另有 W299/其他并行任务的后端与脚本改动（`services/prod/**`、`services/prod/src/main/resources/db/migration/V6__supplier_binding_cred_subject.sql`、`scripts/seed-merchant-item-chain-precond.mjs`、`docs/qa/merchant-item-chain-20270101/05-integration/`），本单未触碰、未纳入上述改动清单。

## 未做项与边界

- 未启动服务、未打开浏览器/Electron 做页面级真实走查；本目录只记录组件/路由单测、typecheck、lint 的实际输出。
- 未跑仓库根全量 `pnpm test`；本次只跑上列定向文件与 9 个路由测试文件。
- 未改 `services/aicore` 的 mock OSS CORS 配置，属于后端/服务范围；本单仅完成 PC 侧 CSP `connect-src` 登记。若真实浏览器直传仍受服务端 CORS 限制，需由服务端负责人在 W299/对应单处理。
- 未改契约、需求、specs、tasks、inventory；未 commit/push；未勾选任务复选框。
- AC-17 下 `items/mine` 的 403+2002 仍按页面既有 `DataStateBoundary` 显示列表 forbidden 态；按 W300 要求保留列表区域外「当前账号未绑定供应商」提示并禁用上架入口，未重做页面错误架构。
