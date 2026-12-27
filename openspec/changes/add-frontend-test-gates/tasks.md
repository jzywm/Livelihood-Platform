# Tasks

> 本文件是 apply 阶段的任务清单。本轮只落文档，所有任务保持未勾选；apply 由用户显式发起后按序推进，完成任务须同时给出验证证据。

## 1. 验收口径与证据基线

- [ ] 1.1 在 `openspec/changes/add-frontend-test-gates/evidence/README.md` 固化证据模板：每条证据必含命令、执行人、执行时间、退出码、原始 stdout/stderr 路径、环境（Windows 本机全微服务 + 微信开发者工具版本），首条记录为 `git status --short`；验证：模板字段与 `design.md` 决策 8/9 逐条对应，且不含「未验证」默认可通过的口径。
- [ ] 1.2 落小程序页面三方比对导出：`node -e` 或根 `scripts/` 脚本同时读 `apps/miniprogram/src/pages.json`、`apps/miniprogram/src/pages/**/` 文件系统、`apps/miniprogram/src/router/reachability.spec.ts` 的 `PAGE_ROUTES`，输出差异表；验证：脚本退出码 0，输出 `pages.json` 15 条、剔除 dev 页后 14 条，且与 `expect(PAGE_ROUTES).toHaveLength(14)` 一致。
- [ ] 1.3 落 PC 17 可路由导出命令：运行 `pnpm --filter @pc test -- registered`（或仓库既有等价命令）并保存 `routableRoutes()` 为 17 的原始输出；验证：命令退出码 0，输出含 17 与 `apps/pc/src/routes/registered.test.ts:140` 断言通过。
- [ ] 1.4 按用户裁定 2C 落 PC 17 自动门禁 + 19 人工台账并行：证据目录写差额说明（注册表 111 条、`path === null` 1 条、93 条不在 PC 承载、台账第 17 行「已巡 17 页 + 2 个全局面」），报告分两行列 17 与 19 并附各自来源命令；验证：报告分列、不得混用或相加，18 挂载不作验收基数。

## 2. R8 测试环境隔离（P0）

- [ ] 2.1 在 `apps/miniprogram/vitest.config.ts` 增加 `define: { 'import.meta.env.VITE_API_BASE_URL': '""' }`；验证：先移除该行跑守卫用例应失败，再加回应通过（先红后绿两段原始输出都留证）。
- [ ] 2.2 新增 `apps/miniprogram/src/test-env-guard.spec.ts` 断言 `resolveApiConfig(readApiEnv()).baseUrl === ''`；验证：`pnpm --filter @minsheng/miniprogram test src/test-env-guard.spec.ts` 退出码 0。
- [ ] 2.3 保留 `apps/miniprogram/.env.local` 原样，跑全量 `pnpm --filter @minsheng/miniprogram test`；验证：68/68 文件、842/842 用例、退出码 0，原始输出存 `evidence/r8/`。

## 3. G1 源码层零取用（A2 的源码层）

- [ ] 3.1 新增根 `scripts/check-mp-globalthis.mjs`（源码层专扫，供 pre-commit 使用；不依赖 dist）：扫描 `apps/miniprogram/src/**/*.{ts,vue,js}` 的 `/globalThis/` 出现次数，命中打印 `文件:行` 与规则标识，0 次 exit 0、有命中 exit 1，支持 `--self-test` / `--json` / `--root`；验证：在当前未修复树上运行 exit 1，命中基线 28 处 = 12 处生产 `uni` + 4 处测试替身（`src/request/test-utils/fake-uni.ts:4,52,58`、`src/router/reachability.spec.ts:204`）+ 10 处测试用例 + 2 处非 `uni` 全局（`src/demo/switch.ts:47`、`src/pages/seckill/countdown.ts:46`），修复后须重新核对为 0。
- [ ] 3.2 核验 12 处生产文件已改为经 `apps/miniprogram/src/runtime/uni.ts` 单一出口 + 裸 `uni`（该替换由修复变更交付，本任务只核验）；验证：`node scripts/check-mp-globalthis.mjs` exit 0，且 `src/runtime/uni.ts` 是 `src/**` 内唯一访问平台运行时的出口。
- [ ] 3.3 核验测试替身不再写 `globalThis.uni`（`src/request/test-utils/fake-uni.ts:52`、`src/router/reachability.spec.ts:204` 等已改为经单一出口注入）；验证：`check-mp-globalthis.mjs` exit 0，全量用例仍 842/842 通过。
- [ ] 3.4 把 G1 接入 `.githooks/pre-commit`（调用 `node scripts/check-mp-globalthis.mjs --json`）；验证：本地提交一次含 `globalThis` 的临时改动被拦，移除后提交通过，两段输出留证。

## 4. A 门禁（产物层）

- [ ] 4.1 用占位基址构建：`VITE_API_BASE_URL=https://api.example.invalid/api/v1 pnpm --filter @minsheng/miniprogram build:mp-weixin`；验证：`apps/miniprogram/dist/build/mp-weixin/` 生成，且构建日志不含本机 8081；不设 `VITE_API_BASE_URL` 时须能走同源相对路径。
- [ ] 4.2 新增根 `scripts/check-mp-build-artifact.mjs`（定稿名，替代 `check-mp-dist.mjs`）：0 = pass、1 = 断言不通过（有有效产物证据）、2 = 无法判定/用法错误（dist 缺失、`app.json` 不可解析、`--root` 错、产物 stale）；`--self-test` 为变异自检（在产物副本塞一处 `globalThis.uni`，必须被检出）、`--json`、`--root <dir>`；仅用 node `fs/path` 跨平台；沿用 `scripts/check-desktop-shell.mjs:21-23,37-41,367-371` 范式；验证：三种退出码各跑一次 0/1/2；`--self-test` 必须检出变异并 exit 0，未检出 exit 1。
- [ ] 4.3 在脚本内实现 A1a `login-registered`：`pages.includes("pages/login/index")` ∧ `pages/login/index.{js,json,wxml}` 存在 ∧ 不在 `tabBar.list` ∧ `app.json` 无 `entryPagePath` 字段；`pages[0] === login` 不参与判定；验证：当前仓库检查 exit 0，人为移除 `pages/login/index` 或注入 `entryPagePath` 时 exit 1。
- [ ] 4.4 在脚本内实现 A1b `page-artifacts-complete`：`app.json.pages` 每项 `dist/<path>.js/.json/.wxml` 三件套齐全（现有 15/15）；验证：删掉任一页的 `.wxml` 后 exit 1，恢复后 exit 0。
- [ ] 4.5 在脚本内实现 A1c `no-orphan-page`：`dist/**/pages/**/*.js` 中三件套齐备的页必须在 `app.json.pages`；首跑定基线，红则先修或按「文件+行」白名单显式豁免，不得默认放行；验证：#W17 首跑输出孤儿清单与基线台账，白名单每项含文件+行与评审记录。
- [ ] 4.6 在脚本内实现 A2 的 G2/G3：G2 用 `/globalThis\s*\??\s*(?:\.\s*uni|\[\s*['"]uni['"]\s*\])/g` 计数 0（点访问、括号访问、`?.` 全覆盖），G3 用 `/globalThis\s*(?:\.\s*uni|\[\s*['"]uni['"]\s*\])\s*=[^=]/g` 赋值计数 0；fail-closed（读不到或解析失败判失败）；命中打印「文件:行:上下文」；诊断只打印 `.index.<api>` 集合（现 6 处）与 `wx.*` 计数（现 47 处），`globalThis.wx` 1 处赋值允许；验证：现树跑出 12 处读点、0 处赋值并 exit 1；括号访问与 `?.` 形式的变异样本均被检出。
- [ ] 4.7 在脚本内实现 A3 `no-intranet-address` 与 A4 `base-host-report`：A3 要求不含 `/127\.0\.0\.1/` 且不含 `/localhost:\d+/`（**不裸禁 `localhost`**），现状命中 2 处（`common/vendor.js:8`、`demo/switch.js:1`）exit 1；`--allow-intranet` 为本地联调显式开关，不进 CI 且输出 WARN；A4 列出全部 `https?://` 主机供核对；验证：占位 base 重建后 A3 归零 exit 0，A4 报告主机只有占位值或同源相对路径。
- [ ] 4.8 在脚本内实现 A5 `page-count-frozen` 与 A6 `build-freshness`：A5 要求 `app.json.pages.length === 15`（含 `pages/dev/states/index`），`tabBar.list.length` 只诊断；A6 要求产物 mtime ≥ 源码最新 mtime，否则 exit 2；验证：现树 `app.js` `2026-12-15 19:43:20` > `manifest.json` `2026-12-15 19:17:49`，A6 通过、整体结论 exit 1 而非 2；改动源码后不重建须 exit 2。
- [ ] 4.9 根 `package.json` 增加 `"check:mp-build": "node scripts/check-mp-build-artifact.mjs"`；验证：`pnpm check:mp-build` 在现树 exit 1，且与直接 `node scripts/check-mp-build-artifact.mjs` 结果一致。
- [ ] 4.10 在 `.github/workflows/pr-checks.yml` 的 `verify` job（`:20-22`）内、`Unit tests`（`:50-51`）之后加一步，**不新增 job**：步骤名 `Check mp-weixin build artifact`，step `timeout-minutes: 10`、不动 job 总时限；run 两步 `pnpm --filter @minsheng/miniprogram build:mp-weixin` 与 `node scripts/check-mp-build-artifact.mjs --json`；若 Linux runner 上 `uni` bin 不可执行，`runs-on` 不动、构建命令换 `pnpm exec uni build -p mp-weixin`；验证：PR 上该 step 在构建成功后执行断言，缺失 dist 时以 exit 2 显示「待验」而非通过，真实命中时以 exit 1 显示「A 未通过」。

## 5. 运行时冒烟（D，微信开发者工具）

- [ ] 5.1 新增窄目标用例 `login-reachable-when-unauthenticated`（jest + `@dcloudio/uni-automator`），覆盖「未登录直接进入受保护页 → 页面栈落到登录页」；前置：A 门禁 `pass`（A 红则不跑本用例、直接打回）；执行人=前端工程师，复核人=测试工程师，环境=Windows 本机全部微服务启动 + 微信开发者工具打开 `apps/miniprogram/dist/build/mp-weixin`，命令=`pnpm --filter @minsheng/miniprogram exec jest test/runtime/login-reachable.test.js --runInBand`；交付=原始 stdout/stderr、退出码、工具版本、失败截图、页面栈路由列表，存 `evidence/runtime/<时间戳>-login-reachable/`；验证：用例通过且证据五项齐全，缺一不得勾选。
- [ ] 5.2 新增窄目标用例 `quick-entry-jump`，覆盖「首页商品详情快捷入口：入口可点 ∧ 落点 URL 正确 ∧ 目标页已注册」；前置同 5.1（A 绿才跑本用例）；执行人、环境、证据要求同 5.1，另须附入口点击前的可点状态与跳转后的页面栈；验证：三条件同时成立才判通过，置灰或落点未注册均判失败并留原始输出。
- [ ] 5.3 新增「部分卡片网络错误」复现矩阵：在微信开发者工具 + 本机全微服务下遍历首页、找好店、红黑榜、我的、物流、订单等页面上的多张卡片，逐卡片记录「请求是否出栈 / 响应码 / 产物基址 / errMsg」四项；验证：矩阵覆盖不少于 6 个页面、每页不少于 2 张卡片，且能区分「读点失败（`小程序运行时未注入 uni.request`）」与「base 不可达（内网基址）」两类原因。
- [ ] 5.4 D 不进 GitHub 门禁：落本地 pre-push 或自托管 Windows runner，job/step 带 `continue-on-error: true`，只产证据存档，不阻塞 PR；验证：workflow 中无依赖开发者工具的阻断 job，D 的证据目录与命令占位写清；A 绿只放行 D、A 红 D 不跑、A 不替代 D 也不替代真机项。
- [ ] 5.5 真机项状态核对（用户裁定 1A）：`docs/qa/MP-缺陷台账.md:294` 的 BUG-018 保持「已修复但真机待验」，开发者工具通过不得改写该状态；真机项单列待验清单、不阻塞交付；验证：台账该行状态未变，报告注明「开发者工具通过 ≠ 真机通过」，真机项清单随报告附出。
- [ ] 5.6 回填 D 的证据等级裁定 1A：用户已书面接受「本机微信开发者工具 + 全部微服务」作为 D 证据等级，D `pass` + 该证据即判微信端冒烟通过；验证：报告写明所采用的证据等级与 1A 裁定日期，真机项清单单列。

## 6. 基线固化与收口

> 跨变更接口：`detect-frontend-page-bugs` 的 6.1（其 `tasks.md:33`）只引用本变更「构建产物门禁」Requirement 作前置，不并入其分母、不复制判据；本变更不修改该目录任何文件。

- [ ] 6.1 固化 R3–R5 基线：记录 `pnpm --filter @minsheng/miniprogram test`（68/842）、`pnpm typecheck`、`pnpm lint` 的退出码与用例数，写入证据目录与门禁说明，用例数低于基线即判红；验证：四条命令原始输出齐全，`openspec validate --all --strict` 通过。
- [ ] 6.2 全量收口：汇总 R1–R8 每层结论（`pass`/`fail`/`unverified`）、A1–A6 每项结论与证据路径，跑 `openspec validate --all --strict`，提交用户验收；验证：报告逐层给命令与退出码，现树 A 的结论写明「exit 1，A 未通过」并附 12 处读点与 2 处内网命中；`unverified` 层注明原因与剩余命中数，用户确认后才进入归档（归档不在本任务内）。
