# Design

## Context

现状与约束（依据均在仓内可复核）：

- `apps/miniprogram` 是 uni-app（Vue 3）空壳：`src/` 下仅 `App.vue`、`main.js`、`pages.json`（只注册 1 个页面、无 tabBar）、`manifest.json`、`uni.scss`、`pages/index/index.vue`。无 `tsconfig.json`，无 `@minsheng/*` 依赖。
- 根 `package.json` 已有 `dev:mp` / `dev:mp:weixin` / `build:mp` / `build:mp:weixin` 四条脚本；PDD §3 已定档「移动端 uni-app」，故框架不是待决项。
- `packages/api-client` 已把传输层抽象成 `TransportAdapter` 缝（`src/transport/index.ts` 导出 `createAxiosTransport` 与 adapter 类型），页面层经 `request()` 统一出入，幂等键、错误归一、信封解析均在该包内。
- `packages/shared` 是框架无关 TS（鉴权、信用分、时间、错误文案）。
- 后端就绪度分两档：ACC / CRED / PROD / ASSIST / AICORE / PROFILE 已落地；TRADE 与 DELIVERY 只有 `Application` + `HealthController` 两个类，网关对二者标 `ready: false`。
- 契约侧完整：`scripts/check-doc-operation-refs.mjs` 对本端文档实测 **PASS 41 / FAIL 0**，`services/trade/docs/openapi.yaml` 有 19 个 operation、`services/delivery/docs/openapi.yaml` 有 38 个。
- 门禁现状：`eslint.config.mjs` 的 `ignores` 显式含 `apps/miniprogram/**`（注释写明「移动端由后续变更单独接入」）；`vitest.config.ts` 的 `include` 与根 `typecheck` 均只覆盖 `apps/pc` 与 `packages/*`。

## Goals / Non-Goals

**Goals:**

- 13 个必备页面 + 1 个可选页面在微信小程序载体上可逐页验收，且验收证据可落盘。
- 让 9 个后端已就绪的页面走真接口，其余 5 处以契约导出的演示数据承接，界面可辨识、状态可汇总。
- 小程序逻辑层进入自动化门禁，避免第二个不受约束的前端。

**Non-Goals:**

- 不落地 TRADE 与 DELIVERY 服务（不在本变更范围内，另立变更）。
- 不做助手浮层形态（本次已定独立页）。
- 不把 H5 作为交付目标：`dev:h5` 仅作开发期预览，验收载体是 `mp-weixin`。
- 不做骑手端、不做经营端完整工作台（`P-08` 是唯一经营入口，且为可选页）。
- 不引入多端分包、不做主题换肤。

## Decisions

### D1 沿用 uni-app + Vue 3，不切 Taro 与原生

PDD §3 已定档移动端 uni-app，且壳与四条脚本已在，切换不是本变更的决策权。已考虑的备选：Taro（React，可与 `apps/pc` 统一语言、复用类型与请求层心智，代价是重建空壳并重写全部页面）；微信原生 WXML（体积最小、坑最少，代价是维护第二套语言且拿不到 H5）。选 uni-app 的理由不是「壳已在」而是**定档在 PDD**；语言分裂的代价由「`packages/shared` 与 `packages/api-client` 框架无关」这一既有设计抵消。

### D2 请求层复用 `@minsheng/api-client`，只新增传输适配器

注入小程序传输实现到既有 `TransportAdapter` 接口，页面只经 `request()` 取数。已考虑的备选：在小程序内重写一套请求层。否决理由：会造出第二套错误码映射、第二套幂等键逻辑、第二套信封解析，与 PC 漂移且违背 eslint 中「请求层唯一通道」的既有约束（该约束的豁免注释同样写明 axios 只允许出现在 `transport/` 一个目录）。

### D3 演示数据从 openapi 导出，不手写 fixture

按用户决策「按接口文档 mock」。已考虑的备选：手写 fixture（快，但会与契约漂移，且现有门禁 `check-doc-operation-refs` 只校验文档引用、不校验数据形状）；MSW（`apps/pc/src/mocks/browser.ts` 依赖浏览器 Service Worker，小程序运行时没有该能力）。落地方式：演示数据按契约 path 与方法索引，与真实传输实现同签名，由开关切换；字段名与错误码以 `openapi.yaml` 为唯一来源。

### D4 助手先做独立页

按用户决策。已考虑的备选：挂每页的全局浮层，体验接近 PC 的 `AssistantDock`。否决理由：小程序没有 DOM 层级概念，浮层要处理 `cover-view` 原生层级与跨页状态常驻，把流式对话的生命周期拆到 13 个页面上，`onHide` / `onUnload` 的清理面成倍放大。独立页把会话生命周期收敛在一页内，先跑通「问一句 → 跳转」闭环。

### D5 对话先走整段返回，流式后置

`services/assist` 的对话接口同时支持流式与整段两种模式。小程序不支持 `EventSource`；分块接收需要自行解析事件帧。已考虑的备选：直接实现分块解析。否决理由：跳转闭环的验证点不依赖逐字上屏，先整段返回可验证「动作帧 → 跳转」主链路，流式作为后续增强，避免把首版交付压在自制流式解析上。

### D6 会话承载：两枚令牌都落本地存储，刷新经请求体传递

`acc-session` 已定档小程序走 `POST /acc/auth/miniprogram/{login,refresh}`：刷新令牌经响应体下发、经请求体传递、每次轮换覆盖旧值，且网关已放行该路径前缀。已考虑的备选：Cookie（小程序无浏览器 Cookie 语义）；只发短令牌过期静默重登（体验差且放大登录频次）。因此本端不再做承载方式决策，只落实「不落日志、轮换覆盖」两条要求。

### D7 首页移除「今日提醒」卡且不找替代源

按用户决策。已考虑的备选：按 `03-裁剪说明` 的设想用「信用分变化提醒」替代。否决理由：CRED 契约没有提供分数变化提醒类接口，硬做等于自造数据源。首页收窄为「红黑榜摘要卡 + 4 个快捷入口」，与 PC 首页既有口径一致。

### D8 门禁分层接入：逻辑层纳入，`.vue` 模板不纳入

纳入项：`eslint` 的 `ignores` 收窄到只排除 `.vue`，`apps/miniprogram/**/*.{ts,js}` 进入 lint；新增 `tsconfig.json` 并把该工程接入根 `typecheck`；`vitest.config.ts` 增补 `apps/miniprogram/src/**/*.test.ts` 与对应覆盖阈值；并加一条与 PC 同构的禁令，禁止 `uni.request` / `wx.request` 出现在页面目录。已考虑的备选：引入 `eslint-plugin-vue` + `vue-tsc` + `@vue/test-utils` 全量纳入 `.vue`。否决理由：新增三个依赖与一套配置，且 uni-app 组件单测需要模拟小程序运行时，投入大于收益；`.vue` 的正确性改由真机/模拟器逐页点验清单兜底，并在交付记录里注明这是**人工验收**而非自动化门禁。

### D9 页面清单与接口映射以既有三份文档为准，不重新设计

`apps/miniprogram/docs/01-页面清单与路由.md` 定义 13+1 页与路由，`02-页面接口映射.md` 定义每页数据块到接口的映射。两份已被 `contract-conformance` 的文档引用门禁覆盖（41 条全命中）。本变更只把文档里已过期的「待补充」按契约收口（助手推荐/快捷操作/评价的出参、钱包汇总出参、骑手位置字段名均已存在于契约），不重新定义页面集合。

## Risks / Trade-offs

- **5 处页面长期停在演示数据**：TRADE 与 DELIVERY 未落地，`P-09`、`P-11` 抢购、`P-12`、`P-13`、`P-14` 只能验收交互与状态，不能验收真实链路 → 缓解：界面上「演示数据」标注不可移除；交付汇总把这几处单列为未联调，MUST NOT 计入联调通过数。
- **演示数据与契约漂移**：手改演示数据后与 `openapi.yaml` 不一致 → 缓解：演示数据的结构取自契约生成物，改动时先改契约；并把「演示数据字段名与契约 schema 一致」写成可执行断言。
- **`.vue` 模板不受自动化门禁**（D8 的代价）→ 缓解：逐页点验清单落到交付记录，每页列出「进入方式 / 观察点 / 结论」三列，缺一页不算通过。
- **13 页一次交付的体量**：单次变更偏大，回归面广 → 缓解：按依赖分波次（地基 → 真接口 9 页 → 演示数据 5 处 → 门禁收口），每波次结束跑一次全量门禁。
- **登录口径与未来微信一键登录的落差**：当前登录只要求手机号 + 人机验证，不依赖 `wx.login` 换取 openid。若后续要一键登录，需新增端点与规格 → 缓解：作为后续变更处理，本变更不预留半成品入口。
- **小程序端包体积**：`packages/ui` 是 React 组件与图表封装，整体引入会撑爆主包 → 缓解：本端不引入 `packages/ui`；红黑榜不做图表，用文本与徽章表达。

## Migration Plan

本变更为**新增端**，不改动 PC 与后端，无存量用户迁移。

1. **波次一 · 地基**：接入共享层与请求适配器、补 `tsconfig`、四态容器、会话与守卫、tabBar 与路由壳、演示数据通道；并在此波次就把 `apps/miniprogram` 接进 `lint` 与 `typecheck`，让后续页面代码从一开始就受约束（覆盖率阈值留到波次四）。完成后跑一次全量门禁，确认 PC 侧三项指标不回归。
2. **波次二 · 真接口 9 页**：`P-01`～`P-07`、`P-10`、`P-08`（可选）。逐页在微信开发者工具点验并记录证据；此波次各页顺带把接口映射文档里对应的过期「待补充」按契约收口。
3. **波次三 · 演示数据 5 处**：`P-09`、`P-11`（会场真接口 + 抢购演示）、`P-12`、`P-13`、`P-14`。界面上必须可辨识演示数据。
4. **波次四 · 集成验收**：把测试与覆盖率阈值纳入门禁，产出逐页点验清单，跑六条全量门禁。

**回滚**：本端产物是独立小程序包与 `dist/**`，回滚即撤回发布版本；演示数据通道保留开关，后端就绪后切真实接口，无需回滚页面代码。PC 与后端无需回滚。

## Open Questions

- 设计稿与 design tokens 是否沿用 PC 的 `design-tokens.css`：可先用项目色板跑通，视觉细节后置，不影响规格与任务拆分。
- 是否启用分包 `subPackages`：13 页加助手的主包体积需实测后再定，实测前的任务不依赖该结论。
- 评价与退款争议等交易侧动作的最终归属：本变更按契约只做「已收货可评价」，其余交易动作不入本端。
- `consumer-home` 引用了不存在的 `platform-frontend-engineering`（该文件在 `openspec/specs/` 下不存在，属既有引用债）：与本变更无关，登记待后续变更修。用户未指派该项时不在本变更处理。

## 实现期裁决（2026-11-29，执行 tasks 1.1–1.8 时记录）

- **R1 小程序测试用端内配置**：`apps/miniprogram/vitest.config.ts`（vue 插件 + jsdom）承载 `pnpm --filter @minsheng/miniprogram test`；根 `vitest.config.ts` 的 `include` 与 coverage 仍归任务 4.1。理由：把组件测试并入根套件需要给 PC 套件引入 vue 插件，代价大于收益；4.1 只需再合并 include/coverage 口径。
- **R2 请求层接口契约**：`src/request/index.ts` 导出 `request` / `installMiniProgramTransport` / `configureSessionHooks({ getAccessToken, refreshToken, onUnauthorized })`；「401 → 换发一次 → 成功重放一次 / 失败引导登录」由 `@minsheng/api-client` 既有换发槽承载，本端只提供令牌读取与换发实现，不写第二套重试。
- **R3 四态示例页路径**：固定 `/pages/dev/states/index`，由 1.4 建页、1.5 在 `pages.json` 注册；四态容器增加 `ready` 状态承载默认插槽。
- **R4 登录页路由**：固定 `/pages/login/index`；换发失败与访问守卫都落此路径，来路经 `redirect` query 传递并由守卫统一规范化。
- **R5 演示数据开关**：`VITE_MP_DEMO_ENABLED`（口径 **E-49**），仅字面量 `true` 启用，生产构建必须空 / `false`；启动接线统一走 `installMiniProgramDataChannel()`，它在关闭时回落到真实 `uni` 适配器，因此不会出现「装了演示通道就丢掉真实传输」。
- **R6 点验替代口径**：执行环境未安装微信开发者工具，1.4 / 1.5 的「点验留证」以 **H5 真实浏览器 + PNG 截图 + DOM 文本** 替代（`apps/miniprogram/docs/verify/`），交付记录如实标注替代关系，**不记为**开发者工具点验；真实登录交互归 2.1，1.5 登录页只做占位壳，演示登录按钮受 R5 开关控制且不得作为生产入口。
- **R7 门禁修复边界**：1.7 组允许对 `apps/miniprogram/src/**` 做纯 lint 合规修复（规则名 / eslint-disable 注释），不得改运行时行为；实际只动了 3 处注释级改动。

**修正波次（G11 / G12）**：两轮独立验收给出 PASS + 若干非阻断缺口，已回灌修复：guard 来路 `trim` 校验与使用不一致、`docs/01`「今日提醒」残留、四态骨架高度与最终内容不同构（约 36px 跳变）、令牌最小形态校验缺失；修法与证据见交付记录。

**后续事项（不属于本变更 1.1–1.8）**：

1. `@minsheng/api-client` 根入口补 `TransportAdapter` 等类型导出，消掉小程序端的深导入；
2. api-client 暴露「直连适配器」注入缝，去掉小程序构建里 axios 的动态加载（本轮已接受的风险 R-2）；
3. 401 / 429 文案的「用户可见」半边由 2.x 页面消费 `describeRequestError` 时补齐；
4. 四态容器的页面级文案定制归 2.x / 3.x；
5. `apps/miniprogram/docs/01` 的 P-01～P-07 状态矩阵扩写到 14 页；`docs/03` 的「分包 / H5 交付 / design tokens」结论仍待定。

## 实现期裁决（续，2026-11-29～30，执行 tasks 2.1–4.3 时记录）

- **R8 页面实现约定**：每页逻辑放 `src/pages/<dir>/*.ts`，`.vue` 只做装配；数据区四态一律用 `src/components/states/DataState.vue`；错误文案统一 `describeRequestError`；取数只经 `src/request` 或 `@minsheng/api-client` 端点，页面目录禁直连（由 1.7 的 lint 禁令兜底）。
- **R9 未联调口径**：本机未启动任何后端服务、未安装微信开发者工具 → 各页「点验」类验证条款一律由**单测/组件挂载测试**等价覆盖，交付记录与逐页清单如实标注「未联调」，不写「已联调/已点验」。
- **R10 文档收口分工**：`docs/02` 的出参「待补充」由独立文档组统一按契约收口，页面组不改 docs；`docs/02` 的骑手位置字段名归 3.5 组，单行 edit。
- **R11 不做逐页 H5 点验**：逐页点验统一归 4.2 的清单（含人工待办），页面实现期不起 dev server、不截图。
- **R12 `DataState` 文案扩展**：`DataState` 缺 `emptyTitle` / `emptyDesc` 属性，`暂无记录` / `没有符合条件的店` 等页级文案暂由页面在 ready 插槽内承载；行为满足 spec，回收页级标题列为后续增强。
- **R13 演示数据通道**：5 处（P-09 / P-11 抢购 / P-12 / P-13 / P-14）经 `src/demo` 通道（启动装 `installMiniProgramDataChannel()`），数据块固定渲染 `DemoBadge`「演示数据」且不可移除；`readDataChannelStatus()` 的 `NOT_INTEGRATED` 是「未联调」的代码依据。
- **R14 幂等**：写操作复用 `@minsheng/api-client` 的幂等键能力（`trade.order` / `trade.review`），**重试复用同一键、新一笔换新键**，按钮点击即时置灰；契约未声明幂等头的写接口照常透传并登记口径缺口。
- **R15 服务端时间基准**：秒杀倒计时以**服务端 `serverTime` 锚点 + 单调经过时间**计算，设备时钟前后跳变不影响；禁止用 `new Date()` 直接当基准。
- **R16 测试命名**：本端测试用 `*.spec.ts`，根 `vitest.config.ts` 的 include 写成 `apps/miniprogram/src/**/*.{test,spec}.ts`（任务 4.1 原文写 `*.test.ts`，按实现命名落地，避免漏收集）。
- **R17 覆盖率范围**：根 coverage 的 include 增补 `apps/miniprogram/src/**/*.ts`（逻辑层，`.vue` 不纳），排除 `src/test/**`、`test-fixtures.ts`、`test-utils/**`；沿用 80% 阈值，实测全局 lines 96.92% / functions 95.24% / branches 88.10%。

**本轮登记的口径**（详见 `docs/联调口径/`）：P-40 ACC captcha 无 IMAGE 图字段、P-41 CRED 无实名/脱敏标记、P-42 AICORE OCR 无上传与采纳入口、P-43 TRADE 三个写操作无幂等键、P-44 PROD 秒杀扣减无幂等键、P-45 TRADE 无收货人/电话/地址字段、E-49 `VITE_MP_DEMO_ENABLED`。

**4.x 落地**：4.1 根门禁纳入小程序（244 files / 2998 tests，覆盖率三项达标）；4.2 产出 `apps/miniprogram/docs/04-逐页点验清单.md`（14 行逐页结论 + 5 处未联调 + 8 项人工待办）；4.3 六条全量门禁与交付记录见 `apps/miniprogram/docs/05-交付记录.md`。