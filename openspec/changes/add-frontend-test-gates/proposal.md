# Proposal

## Why

小程序端有 12 个生产文件以 `(globalThis as { uni?: … }).uni` 的写法取运行时 API。H5 下 `uni` 挂在全局对象上可用，微信小程序里 `uni` 不在 `globalThis` 上，取到的恒为 `undefined`，于是导航、路由守卫、请求适配与会话读写全部静默失效——不抛错、不报警，只是点了没反应。既有 842 条用例替换了传输层与运行时替身，因此「单测全绿」与「页面在真机可用」之间没有必然联系，这类失效无法被现有测试发现。

另一侧，`apps/miniprogram/.env.local` 里的 `VITE_API_BASE_URL=http://127.0.0.1:8081/api/v1` 会进入测试进程，实测造成 42 条用例失败（移开该文件后 842/842 全绿）。测试结果取决于开发者本机有哪个环境文件，属 I 类基建偏差：同一份代码在不同机器上给出不同结论。

用户补充的观察环境把问题钉得更死：当时是「本机全部微服务已启动 + 微信开发者工具」，看到「小程序没有登录页」，并且**部分**卡片显示网络错误。后端当时是启动的，因此「8081 未启动导致错误态」的误判已撤回。四条现象按用户原文归因，不按机制推测：P1「小程序端没有登录页面」→ A1a 绿 + A2 红 + D 运行时未登录不可达（登录页一直注册在 `pages.json:28`，`router/guard.js` 读点取不到 `reLaunch`，`guard.ts:196-199` 的 `if (relaunch === undefined) return` 静默无操作）；P2「首页快捷入口点击不能跳转」→ A2 红（`pages/home/quick-entries.js` 与三份 `detail-nav.js`），期望已拍板为「能跳到」、落点 URL 正确，非置灰；P3「累计大量页面级 BUG」→ A2 红 + A1b/A1c 绿 + 契约层（前轮已修 BUG-019/020/021）；P4「我使用的是微信开发者工具，当时所有的微服务也都开着，然后一些卡片还显示网络错误」→ A2 红 + A3 红，两条独立失败路径：①`transport.ts:133-136` 读不到 `uni.request` 抛 `小程序运行时未注入 uni.request`（network 类错误直接来源）；②产物烤进 `http://127.0.0.1:8081/api/v1`，开发者工具可通、真机必不通。「一些卡片而非全部」须实证，#W17 逐卡片记 endpoint + errMsg，二分「读点失败」与「base 不可达」。

产物与源码的 mtime 对比把根因进一步钉死：`dist/build/mp-weixin/app.js` 为 `2026-12-15 19:43:20`，晚于 `src` 下最新 mtime（`src/manifest.json` `2026-12-15 19:17:49`；架构师回信写的 `12-14 16:51:20` 实为第二新，不影响结论），即现有产物**不 stale、反映当前源码**，是有效测量而非证据缺失。12 处 `globalThis.uni` 至今仍在源码里、`pages.json` 仍以 home 为第一页，重建只会让门禁变红而不是变绿；因此本沙箱结论是「A 未通过（Gate 4 不通过）」，不是「待验」。

两件事的共同点不是业务逻辑写错，而是「验证本身不可信」。因此单开一个变更承载测试与验收基建：把验证固化为可执行、失败即红的分层门禁 R1–R8（静态部分即 A1–A6），并冻结验收口径（页面总数、PC 端三套计数口径、快捷入口期望行为）与唯一有效观察环境，作为后续修复与验收的共同基线。

## What Changes

- **新增分层门禁 R1–R8**（职责见 `design.md`）；静态部分即 A1–A6。每层必须可独立执行，结论只允许 `pass` / `fail` / `unverified` 三态；`fail` 以非零退出码阻断，`unverified` 不得计为通过，也不得以「其余层通过」抵免。
- **A 门禁脚本已定稿**：`scripts/check-mp-build-artifact.mjs`。`--self-test` = 变异自检（在产物副本塞一处 `globalThis.uni`，必须被检出）、`--json`、`--root <dir>`；根 `package.json` 加 `"check:mp-build": "node scripts/check-mp-build-artifact.mjs"`；范式取自 `scripts/check-desktop-shell.mjs:21-23,37-41,367-371`。
- **CI 接入已定稿**：`pr-checks.yml:1` 明写「不新增重复阶段，对齐 design D7」，故不新增 job；在 `verify` job（`:20-22`，`ubuntu-latest`、`timeout-minutes: 30`）的 `Unit tests`（`:50-51`）之后加一步，步骤名 `Check mp-weixin build artifact`，step `timeout-minutes: 10`、不动 job 总时限，run 两步：`pnpm --filter @minsheng/miniprogram build:mp-weixin` 与 `node scripts/check-mp-build-artifact.mjs --json`。Linux runner 上 `uni` bin 是否可执行是唯一未验证前置；不可用时 `runs-on` 不动、构建命令换 `pnpm exec uni build -p mp-weixin`（脚本只用 node `fs/path`，跨平台）。
- **A 断言集**：A1a `login-registered`、A1b `page-artifacts-complete`、A1c `no-orphan-page`、A2 `runtime-capability-channel`（G1/G2/G3）、A3 `no-intranet-address`、A4 `base-host-report`、A5 `page-count-frozen`、A6 `build-freshness`。A1a = `pages.includes("pages/login/index")` ∧ 三件套齐全 ∧ 不在 `tabBar.list` ∧ `app.json` 无 `entryPagePath` 字段；A1b = `app.json.pages` 每项 `dist/<path>.js/.json/.wxml` 齐全（现有 15/15）；A1c = 三件套齐备的页必须在 `app.json.pages`，首跑定基线，红则先修或按「文件+行」白名单显式豁免，不得默认放行。A2 的 G1 在 `apps/miniprogram/src/**/*.{ts,vue,js}` 中要求 `/globalThis/` 计数 0；G2 在 dist `**/*.js` 中要求 `/globalThis\s*\??\s*(?:\.\s*uni|\[\s*['"]uni['"]\s*\])/g` 计数 0（同时覆盖点访问、括号访问 `globalThis["uni"]` 与 `?.`，fail-closed，命中打印「文件:行:上下文」）；G3 要求 `/globalThis\s*(?:\.\s*uni|\[\s*['"]uni['"]\s*\])\s*=[^=]/g` 赋值计数 0；诊断打印 `.index.<api>` 集合（6 处）与 `wx.*` 计数（47 处），不判失败；`globalThis.wx`（`common/vendor.js:8` 的 `globalThis.wx=e`，1 处赋值）允许，A2 只禁 `globalThis.uni`。A3 精化正则：产物不含 `/127\.0\.0\.1/` 且不含 `/localhost:\d+/`，**不可裸禁 `localhost`**（`common/vendor.js:8` 有框架自带 `Fl=Ll&&window.location.href||"http://localhost"` 即 Vue `hasBrowserEnv` 分支，裸禁永久假红）；现状红 2 处（`common/vendor.js:8` 的 `.env.local` base 被 define 烤入、`demo/switch.js:1` 内联 `http://127.0.0.1:8081/api/v1`）；本地联调给 `--allow-intranet` 显式开关，不进 CI 且输出 WARN。A4 列出产物全部 `https?://` 主机供核对，CI 用 `https://api.example.invalid/api/v1` 或不设 `VITE_API_BASE_URL` 走同源相对路径。A5 `app.json.pages.length === 15`（含 `pages/dev/states/index`），`tabBar.list.length` 只诊断（现状 4）。A6 产物 mtime ≥ 源码最新 mtime，否则 exit 2。
- **三态退出码已合成**：0 = pass（CI 绿）；1 = 断言不通过（有有效产物证据，CI 红「A 未通过」）；2 = 无法判定/用法错误（dist 缺失、`app.json` 不可解析、`--root` 错、产物 stale，CI 红但标签「待验」、要求重跑构建）。1 与 2 的唯一区别是「能不能得出不通过这个结论」，不得让 2 变成默认绿；本沙箱当前结论是 1（A 未通过），不是 2。
- **启动页断言彻底作废**：`pages[0] === login` 不再作为判据，**也不需要用户就「首屏=登录页」做产品裁决**（`pages.json:4` = home、`:28` = login，`app.json` 无 `entryPagePath`）。拆成静态 `login-registered`（A1a）与运行时 `login-reachable-when-unauthenticated`（D 层）；后者静态层断不了，只能由运行时冒烟覆盖。
- **A/D 放行关系**：A = 静态产物门禁，进 `verify` job 阻塞，管「编译期能力通道」；D = 运行时冒烟（微信开发者工具 + `@dcloudio/uni-automator`），**不进 GitHub 门禁**（ubuntu-latest 无开发者工具，长期红），落本地 pre-push 或自托管 Windows runner、`continue-on-error: true`，只产证据存档。A 绿→放行 D；A 红→打回 D 不必跑；A 不替代或豁免 D，也不顶替真机项。**用户已裁定 1A（2026-12-16）**：D 的证据等级接受「本机微信开发者工具 + 全部微服务」，D 绿 + 开发者工具证据即判微信端冒烟通过；真机项（含 BUG-018）单列待验清单、不阻塞交付，BUG-018 保持「已修复但真机待验」。
- **平台 API 单一出口**：主推 `src/runtime/uni.ts` 单一出口 + 调用点裸 `uni`；`main.js` 注入方案已撤回（覆盖不全、初始化顺序敏感）。框架自写 `globalThis.wx` 允许但建议不走该平台抽象（绕过编译器通道等于再次把运行时能力挂全局）。
- **挂载边界**：R2 与 R8 同属一组「门禁卫生」（R8 与 #W11 的 vitest 环境隔离并项）；不挂 `detect-frontend-page-bugs` 的 `tasks.md:33`（其 6.1 全量检测基线，分母会互相污染），也不塞进 `specs/frontend-page-bug-detection/spec.md:93-103`（其正文 `:95` 限定「静态规则扫描」，塞产物断言是改写语义）；该变更 6.1 只引用本变更的「构建产物门禁」Requirement 作前置。
- **R8 定为 P0**：`apps/miniprogram/vitest.config.ts` 增加 `define: { 'import.meta.env.VITE_API_BASE_URL': '""' }`；新增 `apps/miniprogram/src/test-env-guard.spec.ts`，断言 `resolveApiConfig(readApiEnv()).baseUrl === ''`；主判据为 `pnpm --filter @minsheng/miniprogram test` 在**保留** `apps/miniprogram/.env.local` 的前提下 68/68 文件、842/842 用例、exit 0。
- **验收口径冻结**：小程序 `pages` 冻结 15 页（含 `pages/dev/states/index`）；14 是路由可达口径（不含 dev/states），由 `apps/miniprogram/src/router/reachability.spec.ts` 的 14 页断言守住；生产包是否剔 dev 页**不列为待拍板项**（牵动 `demo/switch` 与 switches 依赖，超出本次门禁，单独立项）。**用户已裁定 2C（2026-12-16）**：PC 端 17 可路由（`registered.test.ts:140`）作自动门禁、19 人工台账作人工口径，两条并行、报告分列、不得混用；18 挂载不作验收基数，只记差额来源。页面真值按「`pages.json` / 文件系统 / `routes.ts` 三方比对」，`pages/dev/states` 与 `pages/index/index.vue` 进显式白名单（R3 不再阻塞）。本轮「全量」含 PC 端与真机项（真机项单列待验清单、不阻塞交付）。
- **观察环境定义**：本机全部微服务启动 + 微信开发者工具是本次唯一有效观察环境；同时写明「微信开发者工具 ≠ 真机」，BUG-018（`docs/qa/MP-缺陷台账.md:294`）的真机项不能以免测标注充抵，仍「已修复但真机待验」。
- **推翻既有裁决一处**：首页「商品详情」快捷入口的期望行为由「置灰 + 文案『商品详情暂未开放』、点击不跳转」改为「能跳到」，判据是入口可点、落点 URL 正确、目标页已注册三者同时成立。按 BUG-001 产品裁决做的置灰收口不算修好跳转；本变更把该推翻写成显式条目，并标出 F 类状态需重估、依赖前置（详情接口、`itemId` 入参）尚未就绪。
- **豁免与白名单**：`manifest.json` appid 未提交改动（`wxf73b0025894fedb4`）不参与断言，但取证清单第一条记 `git status --short`；`project.config.json` 的 `libVersion` 为空、`minified=false` 不参与断言；字符串白名单只允许「文件+行」且变更需评审，A3 精化正则下本期白名单预期为空。
- **边界三不**：不并入 `detect-frontend-page-bugs`（其 Non-Goals 明写只发现不修复）；不改动已 28/29 收口的 `fix-miniprogram-page-defects` 证据链（回写等于篡改归档证据）；本轮不修改任何产品代码与配置。

## Capabilities

### New Capabilities

- `frontend-test-gates`: 前端（小程序与 PC）分层验证门禁能力——按 R1–R8 分层执行、三态判定、失败即红、证据可重放，并冻结页面计数、登录可达与验收基线口径，使「测过」能被证明，而不是被声称。

### Modified Capabilities

- `miniprogram-consumer`: 修改「页面互达」——登录页必须已注册且未登录可达；首页快捷入口与商品详情入口的期望由「不可点」改为「可跳转并携带契约参数」，并登记对既有置灰裁决的推翻与依赖前置。

## Impact

- 文档（本轮唯一改动）：新增 `openspec/changes/add-frontend-test-gates/` 下的 `proposal.md`、`design.md`、`tasks.md`、`specs/frontend-test-gates/spec.md`、`specs/miniprogram-consumer/spec.md`。
- 后续 apply 阶段才会触碰：`apps/miniprogram/vitest.config.ts`（R8 的 `define`）、新增 `apps/miniprogram/src/test-env-guard.spec.ts`（R8 守卫用例）、根 `scripts/` 下的源码扫描 / 产物断言 / 登录注册检查脚本（`scripts/check-mp-build-artifact.mjs`、`scripts/check-mp-globalthis.mjs`）、根 `package.json` 的 `check:mp-build`、`.github/workflows/pr-checks.yml` 的 `verify` job 内产物断言步骤（`Check mp-weixin build artifact`，不新增 job）、运行时冒烟脚本与用例。`apps/miniprogram/src/runtime/uni.ts` 与 12 处调用点替换属修复变更，本变更只登记依赖并在门禁侧核验。
- 不触碰：`apps/miniprogram/src/**` 产品源码（快捷入口与单一出口改动属后续修复变更）、`openspec/changes/fix-miniprogram-page-defects/**` 与 `openspec/changes/detect-frontend-page-bugs/**`、`docs/qa/*.md` 既有缺陷状态行。
- 风险：R8 的 `define` 只替换字面量成员表达式，而当前 `readApiEnv()` 返回整份 `import.meta.env` 对象（`packages/api-client/src/request.ts:40`），存在「配了 `define` 却不生效」的假绿风险，须先用守卫用例证明读到空串（详见 `design.md` 风险一节）；A2 在 12 处替换落地前必然非 0（现树 `globalThis` 共 28 处，整层按 `unverified` 登记，不得用生产豁免把它变绿）；产物门禁在现树上是红（12 处点访问 + 2 处内网字面量），不得因「重跑构建只会红」而改成跳过，也不得把 exit 1 误报成 exit 2；运行时冒烟依赖微信开发者工具与 `@dcloudio/uni-automator` 的 jest 27 peer，CI 托管机不可跑，故不进 GitHub 门禁，只落本地/自托管 runner 并作证据存档。
- 门禁：本变更文档自身须通过 `openspec validate --strict`；apply 仍由用户显式发起后另行开启。
