# Spec Delta

## Purpose

为小程序端与 PC 端的前端交付提供一组可执行、三态判定、失败即红、证据可重放的验证门禁（R1–R8），其中静态部分即 A1–A6；冻结页面计数、登录可达与唯一有效观察环境的口径，使「测过」成为可被命令与原始输出复现的事实，而不是一次口头声明。

## ADDED Requirements

### Requirement: 门禁三态与失败阻断

前端交付 SHALL 以 R1–R8 分层门禁验证，每层 MUST 可独立执行。每层结论 MUST 是 `pass`、`fail`、`unverified` 三者之一。任一层 `fail` MUST 以非零退出码阻断该项交付，MUST NOT 以其他层通过抵免；任一层 `unverified` MUST NOT 被计为通过，且 MUST 写明未验证的原因、覆盖范围与剩余命中数。门禁结论 MUST 附可重放的命令、退出码与原始输出位置。

#### Scenario: 任一层失败即阻断
- **WHEN** 八层中任意一层以非零退出码结束
- **THEN** 该项交付 MUST 被判为未通过，结论 MUST 指明层号、命令与退出码

#### Scenario: 未验证层不得计数为通过
- **WHEN** 某一层因前置未就绪或证据缺失只能判 `unverified`
- **THEN** 报告 MUST 标注 `unverified` 及原因，MUST NOT 把它计入通过层数

#### Scenario: 无命令证据的通过不算通过
- **WHEN** 某层只给出「已通过」的文字结论而没有命令、退出码与原始输出
- **THEN** 该结论 MUST NOT 被采信为门禁证据

#### Scenario: 退出码 1 与 2 不可互充
- **WHEN** 断言在有效产物上命中（exit 1）与无法判定产物（exit 2）同时可能被误用
- **THEN** exit 1 MUST 标「A 未通过」，exit 2 MUST 标「待验」并要求重跑构建，MUST NOT 把 2 当作默认通过

### Requirement: 测试环境隔离

小程序测试套件 MUST 在开发者本地存在 `apps/miniprogram/.env.local`（其中 `VITE_API_BASE_URL=http://127.0.0.1:8081/api/v1`）时仍然全绿：`pnpm --filter @minsheng/miniprogram test` MUST 达到 68/68 文件、842/842 用例、退出码 0。隔离 MUST 在测试配置内完成，MUST NOT 要求删除或改写本地环境文件。MUST 有一条守卫用例断言 `resolveApiConfig(readApiEnv()).baseUrl === ''`，隔离失效时该用例 MUST 先失败。

#### Scenario: 保留污染文件仍全绿
- **WHEN** `.env.local` 原样存在且执行 `pnpm --filter @minsheng/miniprogram test`
- **THEN** 结果为 68/68 文件、842/842 用例、退出码 0，MUST NOT 出现以本地基址为前提的失败

#### Scenario: 守卫用例断言空基址
- **WHEN** 执行隔离守卫用例
- **THEN** 断言 `resolveApiConfig(readApiEnv()).baseUrl === ''` 成立

#### Scenario: 隔离失效守卫先红
- **WHEN** 测试配置中的环境覆盖被移除而 `.env.local` 仍在
- **THEN** 守卫用例 MUST 先行失败并指出读到了非空基址

### Requirement: 运行时能力通道零取用（A2）

小程序源码 MUST NOT 以 `globalThis` 取用平台运行时 API：`apps/miniprogram/src/**/*.{ts,vue,js}` 中 `/globalThis/` 计数 MUST 为 0。产物 `dist/build/mp-weixin/**/*.js` 中 `globalThis.uni` 的点访问、括号访问（`globalThis["uni"]`）与可选链 MUST 计数为 0，赋值 MUST 计数为 0，扫描 MUST fail-closed。命中 MUST 打印「文件:行:上下文」并阻断。`.index.<api>` 与 `wx.*` MAY 只打印诊断；`globalThis.wx` 赋值 MUST 允许，不判失败。

#### Scenario: 源码零出现
- **WHEN** 扫描 `apps/miniprogram/src/**/*.{ts,vue,js}`
- **THEN** `globalThis` 的出现次数 MUST 为 0，退出码 MUST 为 0

#### Scenario: 括号访问与可选链同样命中
- **WHEN** 产物出现 `globalThis["uni"]`、`globalThis['uni']` 或 `globalThis?.uni`
- **THEN** 门禁 MUST 判失败，MUST NOT 因只匹配点访问而漏报

#### Scenario: 赋值同样命中
- **WHEN** 产物出现 `globalThis.uni = …` 形式的赋值
- **THEN** 门禁 MUST 判失败，MUST NOT 因只查读点而漏报

#### Scenario: 读不到文件即失败
- **WHEN** 扫描器无法读取或解析任一产物文件
- **THEN** 门禁 MUST 判失败，MUST NOT 把该文件当作 0 命中

#### Scenario: 诊断项不判失败
- **WHEN** 产物中出现 `.index.<api>`（现 6 处）或 `wx.*`（现 47 处），或 1 处 `globalThis.wx` 赋值
- **THEN** 这些命中 MUST 只打印诊断，MUST NOT 使门禁失败

#### Scenario: 现树判红
- **WHEN** 对当前产物执行 A2
- **THEN** MUST 报出 12 处点访问、0 处赋值，并以退出码 1 判「A 未通过」

### Requirement: 登录页注册与页面产物完整性（A1）

登录页与页面产物 MUST 通过三项静态检查：A1a `login-registered`——`pages` 含 `pages/login/index`、三件套齐全、不在 `tabBar.list`、`app.json` 无 `entryPagePath` 字段；A1b `page-artifacts-complete`——`app.json.pages` 每项 `dist/<path>.js/.json/.wxml` 齐全；A1c `no-orphan-page`——三件套齐备的页必须在 `app.json.pages`，首跑定基线，红则先修或按「文件+行」白名单显式豁免，MUST NOT 默认放行。`pages[0] === login` MUST NOT 参与判定。

#### Scenario: 登录页静态注册通过
- **WHEN** 执行 A1a
- **THEN** 登录页在 `pages` 中、三件套齐备、不在 `tabBar.list`、`app.json` 无 `entryPagePath`，退出码 0

#### Scenario: 顺序无关
- **WHEN** 登录页不在 `pages` 数组首位但注册信息齐备
- **THEN** 检查 MUST 判 `pass`，MUST NOT 因顺序判失败

#### Scenario: 缺三件套判失败
- **WHEN** `app.json.pages` 中任一页的 `dist` 产物缺 `.js`、`.json` 或 `.wxml`
- **THEN** A1b MUST 判失败并报出缺项页

#### Scenario: 孤儿页首跑即红须处置
- **WHEN** 某页三件套齐备但不在 `app.json.pages`
- **THEN** A1c MUST 判失败；首跑基线后 MUST 先修复或按「文件+行」白名单显式豁免，MUST NOT 默认放行

#### Scenario: 移除登录页判失败
- **WHEN** 从 `pages` 移除登录页或注入指向它的 `entryPagePath`
- **THEN** A1a MUST 判失败并 exit 1

### Requirement: 内网地址与基址报告（A3/A4）

产物 MUST NOT 含内网地址：`dist/build/mp-weixin/**/*.js` MUST NOT 命中 `/127\.0\.0\.1/`，MUST NOT 命中 `/localhost:\d+/`。`localhost` MUST NOT 被裸禁：框架自带 `http://localhost` 字符串属允许噪声。本地联调 MAY 用 `--allow-intranet` 显式开关，该开关 MUST NOT 进入 CI 且 MUST 输出 WARN。A4 `base-host-report` MUST 列出产物全部 `https?://` 主机；CI MUST 用 `https://api.example.invalid/api/v1` 或不设 `VITE_API_BASE_URL` 走同源相对路径。

#### Scenario: 修复前基线两处命中判红
- **WHEN** 对修复前的当前产物执行 A3
- **THEN** MUST 报出 `common/vendor.js:8` 与 `demo/switch.js:1` 两处内网命中并 exit 1，任一漏报即判失败

> 这两处是修复前基线的可复现取证，MUST NOT 被写成「两处必须永久存在」的断言；修复后该场景随 A3 转绿失效，判据回到「零命中」。

#### Scenario: 框架自带 localhost 不误判
- **WHEN** 产物含 `window.location.href||"http://localhost"` 这类无端口框架字符串
- **THEN** A3 MUST 不判失败，MUST NOT 裸禁 `localhost`

#### Scenario: 本地开关不进 CI
- **WHEN** 使用 `--allow-intranet` 本地联调构建
- **THEN** 该开关 MUST NOT 出现在 CI 配置中，MUST 输出 WARN 提示地址卫生未通过

#### Scenario: 占位基址后转绿
- **WHEN** 用 `https://api.example.invalid/api/v1` 重建产物
- **THEN** A3 MUST 归零并 exit 0，A4 报告主机 MUST 只有该占位值或同源相对路径

### Requirement: 页面计数冻结与产物新鲜度（A5/A6）

A5 `page-count-frozen` MUST 断言 `app.json.pages.length === 15`（含 `pages/dev/states/index`），`tabBar.list.length` MAY 只诊断。A6 `build-freshness` MUST 要求产物 mtime ≥ 源码最新 mtime，否则以退出码 2 结束并标「待验」。生产包是否剔除 dev 页 MUST NOT 列为本次待拍板项，牵动 `demo/switch` 与 switches 依赖，超出本次门禁，单独立项。

#### Scenario: 15 页冻结
- **WHEN** 执行 A5
- **THEN** `app.json.pages.length` MUST 为 15，`tabBar.list.length` MUST 只作诊断输出

#### Scenario: 产物陈旧判待验
- **WHEN** 产物 mtime 早于源码最新 mtime
- **THEN** A6 MUST 以退出码 2 结束并标「待验」，MUST NOT 判 `pass`

#### Scenario: 现树不 stale 判红不是 2
- **WHEN** 对当前产物执行 A6
- **THEN** `app.js` `2026-12-15 19:43:20` 晚于 `manifest.json` `2026-12-15 19:17:49`，A6 MUST 通过；整体结论 MUST 为 exit 1，MUST NOT 判 exit 2

#### Scenario: dev 页剔除单独立项
- **WHEN** 讨论是否从生产包剔除 `pages/dev/states`
- **THEN** 该项 MUST NOT 列为本次待拍板，MUST 记为单独立项

### Requirement: 登录页注册与未登录可达

登录页 MUST 通过静态注册检查：`pages` 含 `pages/login/index`、三件套齐全、不在 `tabBar.list`、`app.json` 无 `entryPagePath` 字段。`pages[0] === login` MUST NOT 再作为判据，「首屏=登录页」MUST NOT 再列为待用户裁决项（`pages.json:4`=home、`:28`=login）。未登录进入受保护页面时，运行时守卫 MUST 将页面栈落到登录页；该行为 MUST 由运行时冒烟证明，MUST NOT 以静态检查替代。

#### Scenario: 登录页静态注册
- **WHEN** 执行登录页注册检查
- **THEN** 登录页在 `pages` 中、三件套齐备、不在 `tabBar.list`、`app.json` 无 `entryPagePath`

#### Scenario: 顺序断言作废
- **WHEN** 登录页不在 `pages` 数组首位但注册信息齐备
- **THEN** 检查 MUST 判 `pass`，MUST NOT 因顺序判失败

#### Scenario: 无需产品裁决
- **WHEN** 判定登录页是否可达
- **THEN** 判据 MUST 只用静态注册与运行时可达，MUST NOT 要求用户裁定「首屏是否登录页」

#### Scenario: 未登录落到登录页
- **WHEN** 未登录状态直接进入任一受保护页面
- **THEN** 页面栈 MUST 落到登录页，MUST NOT 停在受保护页且无任何提示

### Requirement: 运行时冒烟的执行与证据

运行时冒烟 MUST 在「本机全部微服务启动 + 微信开发者工具」环境执行，MUST 以 `@dcloudio/uni-automator` 的窄目标用例覆盖未登录可达与快捷入口跳转。每条用例 MUST 记录执行人、命令、环境（工具版本与构建基址）与原始输出（stdout/stderr、退出码、页面栈），存入证据目录。D MUST NOT 进入 GitHub 门禁，MUST 落本地 pre-push 或自托管 Windows runner 且 `continue-on-error: true`，只产证据存档。A 与 D 是放行关系：A `pass` 才放行 D，A `fail` 时 D MUST NOT 执行；A MUST NOT 替代或豁免 D，也 MUST NOT 顶替真机项。用户已于 2026-12-16 书面裁定 1A：接受「本机微信开发者工具 + 全部微服务」作为 D 的证据等级，D `pass` + 该证据即可判微信端冒烟通过；真机项（含 BUG-018）MUST 单列待验清单、不阻塞交付，BUG-018 MUST 保持「已修复但真机待验」，MUST NOT 写成真机通过。

#### Scenario: 原始输出可复核
- **WHEN** 完成一条运行时冒烟用例
- **THEN** 证据 MUST 含执行人、命令、工具版本、页面栈与原始退出码

#### Scenario: 不进 GitHub 门禁
- **WHEN** 托管 runner 上没有微信开发者工具
- **THEN** D MUST NOT 进入 GitHub 阻断链路，MUST 只在本地或自托管 runner 上 `continue-on-error: true` 产证据

#### Scenario: 产物门禁红则冒烟不跑
- **WHEN** 构建产物门禁（A）判 `fail`
- **THEN** 运行时冒烟（D）MUST NOT 执行，直接以 A 的结论打回

#### Scenario: 开发者工具通过按 1A 收口但不得写成真机通过
- **WHEN** 运行时冒烟在开发者工具中通过，且附「本机微信开发者工具 + 全部微服务」证据
- **THEN** 用户裁定 1A 已书面接受该证据等级，微信端冒烟 MUST 判通过；报告 MUST 注明「开发者工具通过 ≠ 真机通过」，真机项 MUST 单列待验清单、不阻塞交付，BUG-018 状态 MUST 保持「已修复但真机待验」

### Requirement: 既有门禁基线固化

单元与契约用例、类型检查、代码规范三层 SHALL 作为基线门禁执行。每条命令的退出码与用例数 MUST 记录在案，小程序用例数 MUST NOT 低于 68 文件 / 842 用例的基线。基线变化 MUST 有明确说明（新增用例或显式删除），MUST NOT 以用例数下降后的结果当作通过。

#### Scenario: 用例数不低于基线
- **WHEN** 执行小程序全量用例
- **THEN** 文件数与用例数 MUST 不少于 68 / 842，差额 MUST 有说明

#### Scenario: 任一命令非零即红
- **WHEN** 类型检查或代码规范命令以非零退出码结束
- **THEN** 该层 MUST 判红，MUST NOT 以「只是告警」放行

### Requirement: 页面计数口径与验收基数

页面总数 SHALL 以可执行导出为唯一依据，真值 MUST 由 `pages.json`、文件系统与 `routes.ts` 三方比对得出。小程序 `pages` MUST 冻结为 15 页（含 `pages/dev/states/index`）；剔除 dev 页后的 14 页为路由可达口径，MUST 与 `reachability.spec.ts` 的 14 页断言一致。用户已于 2026-12-16 书面裁定 2C：PC 端 17 可路由（`registered.test.ts:140`）MUST 作自动门禁并由既有断言守住；19 人工台账 MUST 作人工口径单独出数（附导出命令与期望条数）；两者 MUST 并行、报告分列、MUST NOT 混用或相加；18 挂载 MUST NOT 作验收基数，只在差额说明里记录来源。

#### Scenario: 15 页冻结可复现
- **WHEN** 导出 `pages.json` 页面清单
- **THEN** 条数 MUST 为 15，且含 `pages/dev/states/index`

#### Scenario: 路由可达 14 页可复现
- **WHEN** 从 15 页剔除 `pages/dev/states/index`
- **THEN** 条数 MUST 为 14，且与 `reachability.spec.ts` 的 14 页断言一致

#### Scenario: PC 17 可路由可复现
- **WHEN** 执行 `registered.test.ts` 中 `routableRoutes()` 的断言
- **THEN** 条数 MUST 为 17，退出码 MUST 为 0

#### Scenario: 17 自动门禁与 19 人工台账并行分列
- **WHEN** 执行 PC 端页面计数导出
- **THEN** 报告 MUST 分两行列出：17 可路由（自动门禁，退出码 0 断言通过）与 19 人工台账（人工口径，附导出命令）；两者 MUST NOT 混用或相加，18 挂载 MUST NOT 出现在验收基数里

### Requirement: 用户现象与门禁归因

四条用户现象 MUST 按原文归因，MUST NOT 按机制推测：P1「小程序端没有登录页面」→ A1a 绿 + A2 红 + D 未登录不可达；P2「首页快捷入口点击不能跳转」→ A2 红，期望「能跳到」；P3「累计大量页面级 BUG」→ A2 红 + A1b/A1c 绿 + 契约层（BUG-019/020/021 已修）；P4「微信开发者工具 + 微服务全开，一些卡片仍显示网络错误」→ A2 红 + A3 红，两条独立路径：请求未出栈（`transport.ts:133-136`）与产物内网基址。

#### Scenario: P1 登录页缺失归因
- **WHEN** 复现「小程序端没有登录页面」
- **THEN** 归因 MUST 写成 A1a 绿 + A2 红 + D 未登录不可达（`guard.ts:196-199` 静默无操作）

#### Scenario: P2 快捷入口不跳转归因
- **WHEN** 复现「首页快捷入口点击不能跳转」
- **THEN** 归因 MUST 写成 A2 红，期望 MUST 为「能跳到」而非置灰

#### Scenario: P3 页面级 BUG 归因
- **WHEN** 复现「累计大量页面级 BUG」
- **THEN** 归因 MUST 写成 A2 红 + A1b/A1c 绿 + 契约层（BUG-019/020/021 已修）

#### Scenario: P4 网络错误双路径
- **WHEN** 复现「微信开发者工具 + 微服务全开，一些卡片仍显示网络错误」
- **THEN** 归因 MUST 同时记录 A2 红与 A3 红两条独立路径，MUST NOT 合并为单一「网络错误」

### Requirement: 观察环境与验收范围

本轮唯一有效观察环境 MUST 为本机全部微服务启动 + 微信开发者工具；MUST NOT 以 H5、jsdom 或后端未启动的会话替代该环境下的结论。观察到的「部分卡片显示网络错误」MUST 分两类判定：请求未出栈归为运行时取用失效，产物内置内网基址归为地址泄漏，两者 MUST NOT 合并为同一条判据。验收 MUST 覆盖多个页面与多个卡片，MUST NOT 只验一页首屏；微信开发者工具 MUST NOT 被当作真机。

#### Scenario: 环境定义唯一
- **WHEN** 在本轮记录一条现象或结论
- **THEN** 证据 MUST 注明是否来自「本机全微服务 + 微信开发者工具」

#### Scenario: 两类原因分开
- **WHEN** 某卡片显示网络错误
- **THEN** 结论 MUST 分别记录请求是否出栈与产物是否含内网基址，MUST NOT 只写「网络错误」

#### Scenario: 部分卡片而非单页
- **WHEN** 执行验收
- **THEN** 覆盖 MUST 包含多个页面上的多个卡片，MUST NOT 以首页首屏代替全量观察

### Requirement: 验收范围变更的显式推翻

期望行为的改变 MUST 以显式推翻条目登记，写明被推翻的对象、新裁定与旧收口为何不再算通过。首页「商品详情」快捷入口的期望 MUST 为「能跳到」，判据为入口可点、落点 URL 正确、目标页已注册三者同时成立；置灰并标注「商品详情暂未开放」MUST NOT 记为已修复。推翻 MUST 指名 BUG-001 的置灰裁决，并标出前置（详情接口、`itemId` 入参）未就绪时缺陷保持未修。

#### Scenario: 置灰不算修好跳转
- **WHEN** 某入口以置灰 + 「暂未开放」文案收口，而新裁定的期望是能跳到
- **THEN** 该缺陷 MUST 仍记为未修，置灰 MUST NOT 作为修复证据

#### Scenario: 三条件同时成立
- **WHEN** 判定快捷入口已修好
- **THEN** 入口可点、落点 URL 正确、目标页已注册 MUST 同时成立，缺一 MUST NOT 判通过

#### Scenario: 依赖未就绪保持未修
- **WHEN** 详情接口或 `itemId` 入参尚未就绪
- **THEN** 该缺陷 MUST 保持未修，并 MUST 标注阻塞前置

### Requirement: 豁免与白名单

`manifest.json` appid 未提交改动（`wxf73b0025894fedb4`）MUST NOT 参与断言，但取证首条 MUST 记录 `git status --short`；`project.config.json` 的 `libVersion` 为空与 `minified=false` MUST NOT 参与断言。字符串白名单 MUST 只允许「文件+行」形式且变更 MUST 经评审，A3 精化正则下本期白名单 MUST 为空。`globalThis.wx` 的赋值 MAY 允许，但 MUST NOT 被推荐为平台抽象入口。

#### Scenario: appid 不参与但留痕
- **WHEN** 执行任一 A 门禁
- **THEN** appid 改动 MUST NOT 影响断言结果，证据目录首条 MUST 有 `git status --short`

#### Scenario: 框架配置不参与
- **WHEN** `project.config.json` 的 `libVersion` 为空或 `minified=false`
- **THEN** 这些字段 MUST NOT 参与断言或导致门禁失败

#### Scenario: 白名单只许文件行
- **WHEN** 确需豁免某项命中
- **THEN** 白名单项 MUST 写成「文件+行」并附评审记录，A3 本期白名单 MUST 为空

### Requirement: 证据链边界

本变更 MUST NOT 修改 `fix-miniprogram-page-defects` 的已勾选任务、复核日志与缺陷台账状态行，MUST NOT 并入 `detect-frontend-page-bugs` 的交付范围，MUST NOT 在本轮修改产品代码与配置。新增门禁证据 MUST 落在本变更自己的目录或日志下，MUST 可追溯到命令、执行人与执行时间。

#### Scenario: 旧证据链只读
- **WHEN** 本变更需要引用既有变更的结论
- **THEN** 只能引用其原有记录，MUST NOT 修改其任务勾选、日志或台账状态

#### Scenario: 新证据独立存放
- **WHEN** 本变更产出一条门禁证据
- **THEN** 该证据 MUST 写在本变更目录或专属日志中，并带命令、执行人与时间

#### Scenario: 本轮不改码
- **WHEN** 本轮工作结束时
- **THEN** `apps/miniprogram/src/**`、`apps/pc/src/**` 与 `apps/miniprogram/vitest.config.ts` MUST 保持未改动
