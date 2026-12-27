# Proposal

## Why

小程序端在微信小程序里出现导航点了没反应、未登录不跳登录页、请求不出栈（部分卡片显示网络错误）、会话读写失效——四类现象同源：12 个生产文件以 `(globalThis as { uni?: … }).uni` 取平台运行时 API。H5 下 `uni` 挂在全局对象上可用，微信小程序里该对象不存在，取到的恒为 `undefined`，于是导航、守卫、请求适配、会话读取全部静默降级，既不抛错也不报警。

`add-frontend-test-gates` 只建门禁、明确不修产品缺陷（其 `design.md`「本变更不修复任何产品缺陷」），A2 层（源码 G1 / 产物 G2）在 12 处替换落地前只能登记 `unverified`。因此修复必须由本变更承载，否则门禁永远无法转 `pass`，用户看到的故障也不会消失。

## What Changes

- 新增 `apps/miniprogram/src/runtime/uni.ts` 作为平台运行时能力的**唯一出口**：集中取 `uni` 运行时对象并提供类型，页面与组合式函数直接使用裸 `uni`（类型来自 `@dcloudio/types`），不再自行从 `globalThis` 取。
- 12 个生产文件改为经上述出口取用运行时（清单见 Impact），`apps/miniprogram/src/**` 内 `globalThis` 出现次数由 28 处归零。
- 测试替身与测试用例改为经同一出口注入，不再把假实现挂到 `globalThis.uni`；`globalThis` 归零后 `pnpm --filter @minsheng/miniprogram test` 仍须 842/842 全绿。
- 归零的连带项：另 2 处非 `uni` 的全局取用（`src/demo/switch.ts:47` 取 `process.env`、`src/pages/seckill/countdown.ts:46` 取 `performance.now`）MUST 一并改走受支持写法，否则 G1 无法转绿。
- **不在本变更内**：页面级缺陷（快捷入口参数缺口、详情接口与 `itemId` 入参）、构建配置、`.env.local` 与产物内网地址、后端任何接口；这些分别由 `detect-frontend-page-bugs`、`verify-frontend-e2e-acceptance` 与门禁变更承接。**BREAKING** 无：不对外暴露的写法收敛，接口、契约、数据模型均不变。

## Capabilities

### New Capabilities

（无新增能力：本次是既有运行地基契约的实现落地，不新开能力边界。）

### Modified Capabilities

- `miniprogram-runtime`: 新增「平台运行时能力统一取用」要求——小程序端取用平台运行时 API MUST 经单一出口，源码与产物 MUST NOT 以 `globalThis` 取 `uni`；该要求把既有「统一请求出口 / 访问守卫 / 会话」三条要求在运行时层面补齐前提，接入 `add-frontend-test-gates` 的 G1/G2 门禁判定。

## Impact

- 新增：`apps/miniprogram/src/runtime/uni.ts`。
- 生产文件（12）：`src/session/index.ts:79`、`src/request/transport.ts:51`、`src/router/guard.ts:193`、`src/pages/review/index.vue:38`、`src/pages/home/quick-entries.ts:120`、`src/pages/home/detail-nav.ts:19`、`src/pages/shops/detail-nav.ts:20`、`src/pages/rankings/detail-nav.ts:24`、`src/pages/logistics/index.vue:45`、`src/pages/logistics/map-marker.ts:185`、`src/pages/item/use-item-detail.ts:102`、`src/pages/order/receiver.ts:145`。
- 测试侧：`src/request/test-utils/fake-uni.ts:4,52,58`、`src/router/reachability.spec.ts:204`，以及 10 处测试用例命中（以 `node scripts/check-mp-globalthis.mjs` 输出为准）。
- 非 `uni` 全局取用：`src/demo/switch.ts:47`（`process.env`）、`src/pages/seckill/countdown.ts:46`（`performance.now`）。
- 门禁联动：`add-frontend-test-gates` 的 G1（源码层 `globalThis` 计数 0）与 G2（产物层 `globalThis.uni` 读点 0）由本变更落地后转 `pass`；本变更不修改任何门禁脚本。
- 风险面：`apps/miniprogram` 全量 842 用例、微信开发者工具冒烟（证据等级按用户裁定 1A：开发者工具算数，真机项单列）。无后端、无数据库、无契约变更。
