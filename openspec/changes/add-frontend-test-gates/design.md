# Design

## Context

见 `proposal.md` 的 Why。当前状态约束：

- 根因已查明：12 个生产文件以 `(globalThis as { uni?: … }).uni` 取运行时，微信小程序里该对象不存在，导航 / 守卫 / 请求 / 会话静默失效。文件清单：`apps/miniprogram/src/session/index.ts:79`、`src/request/transport.ts:51`、`src/router/guard.ts:193`、`src/pages/review/index.vue:38`、`src/pages/home/quick-entries.ts:120`、`src/pages/home/detail-nav.ts:19`、`src/pages/shops/detail-nav.ts:20`、`src/pages/rankings/detail-nav.ts:24`、`src/pages/logistics/index.vue:45`、`src/pages/logistics/map-marker.ts:185`、`src/pages/item/use-item-detail.ts:102`、`src/pages/order/receiver.ts:145`。
- G1 的实测面（2026-12-16 复核）：`apps/miniprogram/src/**` 当前 `globalThis` 共 28 处 = 12 处生产 `uni` 取用 + 4 处测试替身（`src/request/test-utils/fake-uni.ts:4,52,58`、`src/router/reachability.spec.ts:204`）+ 10 处测试用例 + 2 处非 `uni` 的全局取用（`src/demo/switch.ts:47` 取 `process.env`、`src/pages/seckill/countdown.ts:46` 取 `performance.now`）。按「`globalThis` 0 次」字面口径，归零不止 12 处；范围问题见 Open Questions。
- 测试替身制造了假绿：`src/request/test-utils/fake-uni.ts:52` 把假实现挂到 `globalThis.uni`，`src/router/reachability.spec.ts:204` 等用例同样注入全局，因此单测里「全局有 uni」这个前提永远成立，与真机相反。
- 测试环境被本地文件污染：`apps/miniprogram/.env.local` 的 `VITE_API_BASE_URL=http://127.0.0.1:8081/api/v1` 进入测试进程，实测 42 条失败；移开后 842/842 全绿、68 文件。
- 观察环境已钉死：用户在本机全部微服务启动 + 微信开发者工具下看到「没有登录页」与「部分卡片网络错误」。后端当时是启动的，「8081 未启动导致错误态」的误判已撤回。产物实测 2 处内网字面量：`common/vendor.js:8`（`.env.local` 的 base 被 define 烤入）与 `demo/switch.js:1`（内联 `VITE_API_BASE_URL:"http://127.0.0.1:8081/api/v1"`），构成第二层原因（内网地址泄漏 + 开发者工具合法域名校验可能失败）。
- 四条现象按用户原文归因（不按机制推测）：P1「小程序端没有登录页面」→ A1a 绿 + A2 红 + D 运行时未登录不可达（`pages.json:28` 一直注册登录页；`guard.ts:196-199` 的 `if (relaunch === undefined) return` 静默无操作）；P2「首页快捷入口点击不能跳转」→ A2 红（`pages/home/quick-entries.js` + 三份 `detail-nav.js`），期望「能跳到」；P3「累计大量页面级 BUG」→ A2 红 + A1b/A1c 绿 + 契约层（BUG-019/020/021 已修）；P4「微信开发者工具 + 微服务全开，一些卡片仍显示网络错误」→ A2 红 + A3 红，两条独立失败路径：①`transport.ts:133-136` 读不到 `uni.request` 抛 `小程序运行时未注入 uni.request`；②产物烤进内网 base（开发者工具可通、真机必不通）。
- 产物新鲜度已实测：`apps/miniprogram/dist/build/mp-weixin/app.js` mtime `2026-12-15 19:43:20`，`src` 下最新 mtime 为 `src/manifest.json` `2026-12-15 19:17:49`（架构师回信引用的 `12-14 16:51:20` 是次新，不影响结论），即现有产物不 stale、反映当前源码，是有效测量而非证据缺失；12 处 `globalThis.uni` 仍在源码、`pages.json` 首页仍是 `pages/home/index`，重建只会红。根因是 12 个源文件的运行时注入，不是构建配置。
- 既有门禁事实：`pnpm --filter @minsheng/miniprogram test`（68 文件 / 842 用例）、`pnpm typecheck`、`pnpm lint`、`openspec validate --all --strict` 在 `fix-miniprogram-page-defects` 收口时四条均 exit 0，可作 R3–R5 的基线取值。
- PC 端可执行真值只有一处：`apps/pc/src/routes/registered.test.ts:140-141` 断言 `expect(routableRoutes()).toHaveLength(17)`；注册表总数 `ROUTE_REGISTRY` 111 条（`registry.test.ts:299`）、`path === null` 1 条、不在 PC 承载 93 条（`registry.test.ts:393`）。18 挂载 / 19 人工台账在代码中无对应断言。
- 页面真值：`apps/miniprogram/src/pages.json` 共 15 条（含 `pages/dev/states/index`，A5 冻结值即 15）；剔除 dev 页后 14 条为路由可达口径；`apps/miniprogram/src/index/index.vue` 存在但不在 `pages` 中，属入口/模板页，不是用户页面。
- 用户已拍板：①R1–R8 与修正后的 A 门禁由新变更承载，不并入 `detect-frontend-page-bugs`、不动 `fix-miniprogram-page-defects`；②「快捷入口不跳转」期望「能跳到」。**不再需要**「首屏=登录页是否产品口径」的裁决（`pages.json:4` = home、`:28` = login，`app.json` 无 `entryPagePath`）。
- 用户裁定回填（2026-12-16，本私聊文字确认）：①**D 证据等级 = 接受「本机微信开发者工具 + 全部微服务」**，真机项（含 BUG-018）单独列待验清单、不阻塞交付，微信端冒烟按「开发者工具通过」收口；②**PC 验收基数 = 17 自动门禁与 19 人工台账两条并行**，报告分开列、不得混用，18 挂载不作验收基数、只记差额来源；③UI 线待命，有功能需求再启动。

## Goals / Non-Goals

**Goals:**

- 把 R1–R8 固化成可独立执行、三态判定、失败即红、证据可用一条命令重放的分层门禁；未落地层必须显式标 `unverified`，不得静默跳过。
- 让测试结论与开发者本地环境文件解耦（R8，P0）。判据是可观测行为，不是配置长相：保留 `.env.local` 时 68/68 文件、842/842 用例、exit 0。
- 让「页面总数」「登录页可达」这类验收基数只有一个可执行来源；PC 端 17 自动门禁与 19 人工台账两条并行、报告分开列，18 挂载不作验收基数。
- 把用户对快捷入口的新裁定写成对既有裁决的显式推翻条目，并标清依赖前置与 F 类重估工作。
- 把「唯一有效观察环境」和「部分卡片」写进验收前提，防止用 H5 / jsdom / 单页首屏冒充结论。

**Non-Goals:**

- 不修复任何产品缺陷：12 处 `globalThis.uni` 的改法、`src/runtime/uni.ts` 的落地、快捷入口改成能跳转、详情接口与 `itemId` 入参的补齐，都不在本变更内落地。本轮只写文档。
- 不并入 `detect-frontend-page-bugs`：该变更 Non-Goals 明写「只发现、定位、分级与钉住，修复由后续变更承接」，两者目标不同。
- 不改动 `fix-miniprogram-page-defects` 的已收口证据链（28/29 项）：其 `tasks.md` 勾选、`.tmp/fanout/fix-miniprogram-page-defects/` 日志与 `docs/qa/MP-缺陷台账.md` 既有状态行均为归档证据，回写即篡改。
- 不修改 `detect-frontend-page-bugs` 的任何 requirement；A1–A6 全部落本变更。
- 本轮不修改任何产品代码与配置（含 `apps/miniprogram/vitest.config.ts`）；apply 闸门仍关，须用户显式发起。
- 不代验收官判定验收结论，不代产品经理裁定 F 类状态。
- 不把微信开发者工具当六真机：真机项（软键盘、地图层级、tabBar、安全区、BUG-018）单列待验清单、不阻塞交付（用户已裁定 1A），但仍不得把开发者工具证据写成真机证据。

## Decisions

**决策 1：R8 用测试配置的 `define` 隔离环境变量，而不是删 `.env.local` 或逐用例 stub。** `apps/miniprogram/.env.local` 是开发者真实联调配置（指向本机 8081 网关），删它等于强迫「本地联调」与「可信测试」二选一；逐用例 `vi.stubEnv` 只覆盖显式 stub 的用例，漏一个就假绿。`define: { 'import.meta.env.VITE_API_BASE_URL': '""' }` 一处生效、覆盖整份套件，代价是被固定为编译期常量（本套件本就不该依赖外部地址）。备选：（a）删除/改写 `.env.local`——破坏本地联调，否决；（b）加 `.env.test`——Vite 的 `.env.local` 优先级最高且对所有 mode 生效，覆盖不掉，否决；（c）全局 `beforeEach` 清理——时序与作用域都不保证，否决。

**决策 2：R8 的判据写成「保留污染文件仍全绿」，而不是「配置里有 define」。** 判据必须是被测行为：配了 `define` 却因为读取点不是字面量成员表达式而不生效，是最可能的假绿（见风险 1）。因此守卫用例直接断言 `resolveApiConfig(readApiEnv()).baseUrl === ''`，它先红后绿才能证明隔离真的生效。

**决策 3：A2 分源码层 G1 与产物层 G2/G3，三层字节级规则。** G1 在 `apps/miniprogram/src/**/*.{ts,vue,js}` 中要求 `/globalThis/` 计数 0：它比产物扫描更早、更快、定位到行；测试替身与测试用例同属命中面，迁移完成后一并归零。G2 对 `dist/build/mp-weixin/**/*.js` 要求 `/globalThis\s*\??\s*(?:\.\s*uni|\[\s*['"]uni['"]\s*\])/g` 计数 0：该式同时覆盖点访问、括号访问 `globalThis["uni"]` 与可选链 `globalThis?.uni`，`\s*\??\s*` 让三者无法用空格或 `?.` 绕过；fail-closed——文件读不到或解析失败即判失败，不得当成 0 命中；命中打印「文件:行:上下文」。G3 要求 `/globalThis\s*(?:\.\s*uni|\[\s*['"]uni['"]\s*\])\s*=[^=]/g` 赋值计数 0，`[^=]` 排除 `==` 比较。诊断只打印不判失败的两项：`.index.<api>` 集合（现 6 处，uni-app 产物内部索引块的已知噪声位）与 `wx.*` 计数（现 47 处）。`globalThis.wx`（`common/vendor.js:8` 的 `globalThis.wx=e`，1 处赋值）**允许**，A2 只禁 `globalThis.uni`；框架自写不视为缺陷，但架构师建议不用该平台抽象（绕过编译器通道等于再次把运行时能力挂全局）。现状：点访问 12 处、赋值 0 处、括号 0 处。备选：（a）只扫产物——定位差、反馈慢，否决；（b）只扫源码——无法证明产物，否决；（c）dev server 冒烟——正是它一直绿、真机黑，否决。

**决策 4：三态退出码已合成，本沙箱结论是 1 而不是 2。** `scripts/check-mp-build-artifact.mjs`：0 = pass（CI 绿）；1 = 断言不通过（有有效产物证据，CI 红「A 未通过」）；2 = 无法判定/用法错误（dist 缺失、`app.json` 不可解析、`--root` 错、产物 stale，CI 红但标签「待验」、要求重跑构建）。1 与 2 的唯一区别是**能不能得出「不通过」这个结论**，不得让 2 变成默认绿。本机实测 `dist/build/mp-weixin/app.js` mtime `2026-12-15 19:43:20` 晚于 `src/manifest.json` `19:17:49`（A6 通过、不 stale），且产物命中 12 处点访问 + 2 处内网字面量，故正确结论是 1。CI 侧「只认本次构建产物」更强：dist 被 `.gitignore:3` 忽略，CI 里读不到仓库内产物，2 只在构建步骤失败时出现。CI 接入按 `pr-checks.yml:1` 的 D7「不新增重复阶段」定稿：不新增 job，在 `verify` job（`:20-22`）的 `Unit tests`（`:50-51`）之后加 step `Check mp-weixin build artifact`，step `timeout-minutes: 10`、不动 job 总时限；run 为 `pnpm --filter @minsheng/miniprogram build:mp-weixin` 与 `node scripts/check-mp-build-artifact.mjs --json` 两步。根 `package.json` 加 `"check:mp-build"`。Linux runner 上 `uni` bin 可执行性是唯一未验证前置，不可用时构建命令换 `pnpm exec uni build -p mp-weixin`（脚本只用 node `fs/path`，跨平台）。脚本沿用 `scripts/check-desktop-shell.mjs` 范式：0/1/2 退出码 + `--self-test` + `--json` + `--root`（见 `:21-23,37-41,367-371`）；`--self-test` 是变异自检：在产物副本塞一处 `globalThis.uni`，必须被检出。A6 判定用产物 mtime ≥ 源码最新 mtime，否则 exit 2。

**决策 5：启动页断言由「顺序为登录页」改为「静态注册 + 运行时未登录可达」，且不需要用户产品裁决。** `pages[0] === login` 把「数组第一项」当成「用户能看到登录页」，但启动页还受 `entryPagePath`、场景值、扫码路径与守卫重定向影响；把登录页放第一位反而会让正常用户一进来就停在登录页。该断言已彻底作废。新判据拆成两层：静态 A1a `login-registered`（`pages.includes("pages/login/index")` ∧ 三件套齐全 ∧ 不在 `tabBar.list` ∧ `app.json` 无 `entryPagePath` 字段，表达式 `pages.includes("pages/login/index") && tabBar.list.every(i => i.pagePath !== "pages/login/index") && !("entryPagePath" in app)`）；运行时 D 层 `login-reachable-when-unauthenticated` 验证未登录访问受保护页时 `guard.ts:196-204` 的 `reLaunchTo` 真的落到登录页。`pages.json:4` = home、`:28` = login，`app.json` 无 `entryPagePath`，因此「首屏=登录页」无需产品裁决。备选：（a）保留顺序断言——误判且与产品预期相反，否决；（b）只做静态检查——证明不了「能到」，否决。

**决策 6：平台 API 走 `src/runtime/uni.ts` 单一出口 + 裸 `uni`，撤回 `main.js` 注入。** 单一出口让「取运行时」只有一处实现，G1 可以用「`globalThis` 0 次」这一条硬规则守住；调用点直接写 `uni.navigateTo`，类型由 `@dcloudio/types` 提供。`main.js` 注入方案的撤回原因是覆盖不全与顺序敏感：注入必须早于所有模块求值，而页面/组合式函数可能在注入前就已捕获引用；同时它把「有没有注入」变成运行期隐式前提。备选：（a）`main.js` 注入——顺序与覆盖面不可控，否决；（b）每个文件保留局部断言——正是现状 12 处的来源，否决。

**决策 7：A3 必须用精化正则，不能裸禁 `localhost`；A4 只做基址诊断。** A3 对 `dist/**/*.js` 要求不含 `/127\.0\.0\.1/` 且不含 `/localhost:\d+/`：`common/vendor.js:8` 有框架自带 `Fl=Ll&&window.location.href||"http://localhost"`（Vue 的 `hasBrowserEnv` 分支），裸禁 `localhost` 会永久假红；`:8081` 这类带端口形式才是本项目的泄漏特征。现状红 2 处：`common/vendor.js:8`（`.env.local` base 被 define 烤入）与 `demo/switch.js:1`（内联 `http://127.0.0.1:8081/api/v1`）。本地联调需要时给 `--allow-intranet` 显式开关，不进 CI 且输出 WARN，避免把「能构建」和「地址卫生」搅在一起。A4 `base-host-report` 只列出产物全部 `https?://` 主机与位置，供核对是否等于 CI 占位值 `https://api.example.invalid/api/v1`；不设 `VITE_API_BASE_URL` 时走同源相对路径。备选：（a）只在源码里查字符串——`vendor.js` 的地址来自构建期替换，源码查不到，否决；（b）用真实可达域名占位——CI 可能真的发出请求，否决。

**决策 8：观察环境写进验收前提，「部分卡片」按两条独立失败路径判定。** 本机全部微服务 + 微信开发者工具是本轮唯一有效观察环境：H5 有全局 `uni`，jsdom 有测试替身，两者都会把根因藏起来。P4 的两条路径必须分开记录：①请求未出栈——`transport.ts:133-136` 读不到 `uni.request`，抛 `小程序运行时未注入 uni.request`，是 network 类错误的直接来源；②产物内置内网基址——开发者工具可通、真机必不通。验收范围写「部分卡片」而不是「首页首屏」，因为用户看到的是部分而非全部，单页验证无法覆盖请求适配在多页面上的差异；#W17 逐卡片记 endpoint + errMsg 做二分实证。

**决策 9：页面真值三方比对，A5 冻结 15；PC 17 自动门禁 + 19 人工台账并行（用户裁定 2C）。** 小程序以 `pages.json` 为注册真值、文件系统为存在真值、`reachability.spec.ts` 的 `PAGE_ROUTES` 为路由真值：`pages` 共 15 条（含 `pages/dev/states/index`，A5 冻结 `app.json.pages.length === 15`），14 条为剔除 dev 页后的路由可达口径；`pages/index/index.vue`（入口/模板页，不在 `pages` 注册）列入显式白名单并写明理由。A1b 校验 `app.json.pages` 每项 `dist/<path>.js/.json/.wxml` 三件套齐全（现 15/15）；A1c 校验三件套齐备的页必须出现在 `app.json.pages`，首跑定基线，红则先修或按「文件+行」白名单显式豁免，不得默认放行。生产包是否剔 dev 页**不列为待拍板项**：会牵动 `demo/switch` 与 switches 依赖，超出本次门禁，单独立项。PC 17 可路由有断言（`registered.test.ts:140`）→ 作自动门禁；19 人工台账作人工口径 → 两者分开出数、报告分列、不得混用；18 挂载在代码中无一致真值（注册表 111 条、`path === null` 1 条、93 条不在 PC 承载），不作验收基数、只在差额说明里记一笔。

**决策 10：对既有裁决的推翻写成显式条目，不改旧文档。** 用户新裁定改变了「什么叫做修好」：置灰 + 「商品详情暂未开放」是 BUG-001 产品裁决下的合规收口，但在「期望能跳到」下不成立。把推翻写进本变更的 spec 与 design，并指名被推翻的对象（`fix-miniprogram-page-defects` 2.2 与 `miniprogram-consumer`「页面互达」的商品详情例外），既保留旧证据链原貌，又让新口径有出处。备选：直接改旧 spec——会让归档证据与当时验收结论不一致，否决。

**决策 11：A 与 D 是放行关系，不是替代关系，且 D 不进 GitHub 门禁。** A 只回答「产物里有没有把缺陷烤进去」，D 才回答「微信运行时里能不能走到」。A 红时 D 不跑——跑也只会复现同一根因；A 绿也不证明 D 通过，因此 A MUST NOT 替代或豁免 D，更 MUST NOT 顶替真机项。D 依赖微信开发者工具与 `@dcloudio/uni-automator`，ubuntu-latest 上没有，放进 GitHub 门禁会长期红，故落本地 pre-push 或自托管 Windows runner、`continue-on-error: true`，只产证据存档。**用户已裁定 1A**：D 的证据等级接受「本机微信开发者工具 + 全部微服务」；D 绿 + 开发者工具证据即判微信端冒烟通过，真机项（软键盘、地图层级、tabBar、安全区、BUG-018）单列待验清单、不阻塞交付，BUG-018 状态保持「已修复但真机待验」，不得写成真机通过。

## Risks / Trade-offs

- **[R8 假绿：`define` 可能不生效]** `define` 只替换**字面量成员表达式** `import.meta.env.VITE_API_BASE_URL`；而 `packages/api-client/src/request.ts:40` 的 `readApiEnv()` 返回整份 `env` 对象，替换不到。落地时必须先跑守卫用例：若在 `define` 下仍读到 `http://127.0.0.1:8081/api/v1`，说明读取点需改为直接引用字面量成员表达式，否则 R8 写成「配置有了、行为没变」的假绿。
- **[A2 迁移完成前整层恒非 0]** 12 处生产文件与测试替身都命中 A2 → 迁移完成前只能登记为 `unverified`，不得用生产豁免把它变绿；报告必须显式打印剩余命中数。
- **[A3 裸禁 `localhost` 假红]** 框架自带 `http://localhost` 字符串在 `common/vendor.js:8`，若把 `/localhost/` 当门禁规则会永久红 → 必须用 `/localhost:\d+/`；A3 白名单只许「文件+行」且变更需评审，本期预期为空。
- **[stale 判定方向写反]** 本机实测产物比源码新（`app.js` `19:43:20` > `manifest.json` `19:17:49`、A6 通过），现树门禁必须判红（exit 1）；若判成 `unverified`（exit 2）说明 stale 方向或 build-freshness 实现写错，要作为验收点核一遍。
- **[A1c 首跑即红]** 孤儿页基线架构师未实测 → #W17 首跑定基线；首跑即红则先修或按「文件+行」白名单显式豁免，不得默认放行，也不得把首跑红当成「门禁不可用」而删除规则。
- **[A 绿被当成验收通过]** A 只覆盖产物层静态断言，产物干净不代表登录可达或快捷入口能跳 → A 只放行 D，不得写进任何「已验」结论。
- **[`.index.*` 与 `wx.*` 诊断被忽略]** 只打印不计失败意味着真实泄漏可能藏在其中 → 每次运行把 `.index.<api>` 集合（现 6 处）与 `wx.*` 计数（现 47 处）打印到日志，人工复核记录在案；`globalThis.wx` 的 1 处赋值允许，但建议不用该抽象。
- **[运行时冒烟不稳定且不进 CI]** `@dcloudio/uni-automator` 依赖微信开发者工具与 jest 27 peer，工具升级或端口占用都可能闪断 → 不进 GitHub 门禁，本地/自托管 runner 上 `continue-on-error: true`，失败必须附原始输出与截图，不能只说「工具问题」。
- **[D 证据等级已裁定]** 用户已裁定 1A：接受开发者工具证据，真机项单列不阻塞 → 微信端冒烟按「开发者工具通过」收口，报告必须注明「开发者工具通过 ≠ 真机通过」，真机项清单随报告附出。
- **[PC 两套口径不得混用]** 17 自动门禁与 19 人工台账并行（用户裁定 2C）→ 报告必须分列两行数字并注明各自来源命令，不得把 17 与 19 相加或取一充另一；18 挂载不作验收基数。
- **[Linux runner 上 `uni` bin 不可用]** 若 `pnpm --filter @minsheng/miniprogram build:mp-weixin` 在 ubuntu-latest 上失败 → 不改 `runs-on`，构建命令换 `pnpm exec uni build -p mp-weixin`；脚本只用 node `fs/path`，不引入平台相关命令。
- **[推翻旧裁决的连锁]** 快捷入口改成能跳转后，详情页会重新暴露 BUG-001 的缺参入口 → 必须同时前置 `itemId` 来源与详情接口，否则「修好跳转」会退化成「跳到报错页」。

## Migration Plan

按依赖顺序落地（本轮只做第 0 步，其余待用户显式发起 apply）：

0. **本轮**：落盘本变更的 `proposal.md` / `design.md` / `tasks.md` / 两份 spec，跑 `openspec validate --strict`，不改任何产品代码与配置。
1. **R8（P0）**：先在测试配置加 `define`，补 `src/test-env-guard.spec.ts`；用「保留 `.env.local` 跑全绿」与「先红后绿」两条证据立住，再往下走。
2. **G1**：落 `scripts/check-mp-globalthis.mjs`（源码层专扫，供 pre-commit 使用），先在本机跑出剩余命中数（28 处）并登记为 `unverified`；12 处替换与测试替身迁移由修复变更交付，本变更只核验其归零。
3. **A 门禁脚本**：落 `scripts/check-mp-build-artifact.mjs`（A1a/A1b/A1c/A2 G2+G3/A3/A4/A5/A6），含 `--self-test` 变异自检、`--json`、`--root`、`--allow-intranet` 本地开关；本机现树跑出 exit 1（A 未通过）。根 `package.json` 加 `check:mp-build`。
4. **CI 接入**：在 `pr-checks.yml` 的 `verify` job 内、`Unit tests` 之后加 step `Check mp-weixin build artifact`（`timeout-minutes: 10`，run build + 脚本 `--json`），不新增 job。
5. **运行时冒烟（D）**：在 Windows + 微信开发者工具跑 `login-reachable-when-unauthenticated` 与快捷入口跳转窄目标用例，原始输出落证据目录；不进 GitHub 门禁，落本地 pre-push 或自托管 runner（`continue-on-error: true`）。
6. **R3–R6**：把既有三条命令的基线值写进门禁说明；页面三方比对与 PC 17 导出命令落盘；19 人工台账单独出数，与 17 分列（用户裁定 2C）；18 挂载只记差额。
7. **R7**：真机项（安全区、tabBar、地图图层、BUG-018）单列待验清单、不阻塞交付（用户裁定 1A），随修复变更补测，本层只登记清单与判据。
8. **收口**：`openspec validate --all --strict` 全绿、证据落本变更目录、由用户验收后再决定是否归档。

回滚：R8 单项回滚 = 移除 `define`（套件回到「受本地环境文件影响」的既有不可信状态，不引入新错误）；G1 单项回滚 = 移除扫描步骤，剩余命中数台账保留；A 门禁回滚 = 删除 `verify` job 内的 step，脚本保留可手动跑（`pnpm check:mp-build`）。

## Open Questions

- **已裁定（2026-12-16）**：D 的证据等级接受「本机微信开发者工具 + 全部微服务」作证据（用户选 1A）；真机项单列待验清单、不阻塞交付。
- 12 处替换与测试替身迁移由哪个修复变更承接、何时合入：A2 的 `unverified → pass` 依赖它；本变更只登记依赖，不代排期。
- `globalThis.wx` 的平台抽象是否单独立项收敛（本期允许 1 处赋值，架构师建议不走）：超出本次门禁，登记为后续项。
- 生产包是否剔除 `pages/dev/states`：不列为待拍板项，会牵动 `demo/switch` 与 switches 依赖，单独立项。
- **已裁定（2026-12-16）**：PC 端验收基数为 17 自动门禁 + 19 人工台账两条并行、报告分列（用户选 2C）；18 挂载不作验收基数，只记差额来源。
- 微信开发者工具版本与 `@dcloudio/uni-automator`（jest 27 peer）的兼容基线要不要钉版本；若不钉，冒烟失败的责任边界需在证据里写清。
- F 类状态（快捷入口相关）由验收官重估；本变更只登记推翻与依赖前置，不代判结论。
