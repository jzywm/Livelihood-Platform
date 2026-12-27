# Design

## Context

`apps/miniprogram/src` 现有 28 处 `globalThis` 取用，其中 12 个生产文件通过各自的局部读取函数取宿主运行时，形态统一为：

- `src/request/transport.ts:51` → `readMiniProgramUni()`，读不到按传输失败处理；
- `src/session/index.ts:79` → `readRuntime()`，读不到返回 `null`；
- `src/router/guard.ts:193` → `readRuntime()`，读不到返回 `null`；
- `src/pages/home/quick-entries.ts:120` 等 4 个导航文件 → `readNavigationRuntime()`，读不到静默不跳；
- 其余页面/组合式函数（`review/index.vue:38`、`logistics/index.vue:45`、`logistics/map-marker.ts:185`、`item/use-item-detail.ts:102`、`order/receiver.ts:145`）同构。

H5 与 vitest（node/jsdom）下 `uni` 挂在全局对象上，`(globalThis).uni` 能取到或被测试替身写入；微信小程序里 `uni` 由运行时装在模块作用域可见的位置，**不挂在 `globalThis` 上**，上述 12 处一律取到 `undefined`，于是导航、守卫、请求、会话全部静默降级。这是「点了没反应 / 未登录不跳登录 / 卡片报网络错误」四类现象的同源根因。

同时 `src/request/test-utils/fake-uni.ts:52,58` 以写入/删除 `globalThis.uni` 的方式安装替身，使「源码内 `globalThis` 归零」无法达成；另有 2 处非 `uni` 的全局取用（`src/demo/switch.ts:47` 的 `process.env`、`src/pages/seckill/countdown.ts:46` 的 `performance.now`）。

## Goals / Non-Goals

**Goals**

- 新增单一运行时出口模块，12 个生产文件与全部测试替身经它取用/注入，`apps/miniprogram/src` 内 `globalThis` 计数为 0。
- 生产环境取不到运行时能力时**可观测地失败**（按来源去重上报一次），不再无声无息；测试环境保持既有的 `null` 降级语义，842 用例仍全绿。
- 产物层不再出现 `globalThis.uni` 的读点与赋值，使 `add-frontend-test-gates` 的 G1/G2 具备转 `pass` 的条件。

**Non-Goals**

- 不改任何接口、契约、数据模型、后端代码。
- 不修页面级缺陷（快捷入口参数、详情接口入参、BUG-002、BUG-018），它们属 `detect-frontend-page-bugs` / `audit-miniprogram-pages` / `fix-miniprogram-page-defects`。
- 不改构建配置、`.env.local`、产物内网地址策略（属 `add-frontend-test-gates` 的 `--allow-intranet`）与本变更无关。

## Decisions

**D1 用「入口模块 + 两个取用函数」而不是全局 shim。**
新增 `src/runtime/uni.ts`，导出 `getRuntime(source)`（缺失即抛 `RuntimeUnavailableError`，带来源标识）、`tryRuntime(source)`（缺失返回 `null`）、`setRuntimeForTest()` / `resetRuntimeForTest()`（仅测试用）。
备选一：在 `main.ts` 里补 `globalThis.uni = uni` 的 shim。否决——产物层门禁仍会命中 `globalThis.uni` 赋值，等于让门禁红着上线；且掩盖真实缺失，H5 与小程序行为继续分叉。
备选二：让 12 处调用点全部改成 `getRuntime().xxx()`。否决——改动面从「读取函数体」扩大到全部调用点，且原语义（测试环境静默降级）会变成抛错，842 用例大面积变红。

**D2 12 个文件只换「读取函数体」，签名与调用点不动。**
每个文件的 `readXxxRuntime()` 由 `(globalThis as ...).uni ?? null` 改为 `tryRuntime('<来源>')`，来源字符串取模块相对路径，作为错误与上报的定位依据。这是最小 diff，也保住既有 `null` 降级的测试语义。

**D3 「显式失败」落在出口内部，按来源去重。**
`tryRuntime` 取不到时：测试模式（`import.meta.env.MODE === 'test'`）只返回 `null` 不上报；非测试模式经统一错误通道上报一次并返回 `null`——同一来源在会话内只上报一次，避免错误风暴；需要强约束的调用方用 `getRuntime` 直接抛。
备选：在业务代码里判断 `if (!runtime) throw`。否决——12 处各写一遍判断，口径必然漂移，也测不全。

**D4 测试替身改为注入，不再写全局。**
`fake-uni.ts` 的 `installFakeUni` 改为 `setRuntimeForTest(fake)`，`uninstall` 改为 `resetRuntimeForTest()`；用例内的 `(globalThis as { uni?: ... }).uni = fake` 同步改为注入。这样替身不污染全局，产物与源码都干净。

**D5 两处非 `uni` 全局取用按宿主支持写法替换。**
`src/demo/switch.ts:47` 的 `process.env` 改 `import.meta.env`（Vite/uni-app 两处都成立）；`src/pages/seckill/countdown.ts:46` 的 `performance.now` 改 `Date.now()`（倒计时只需毫秒级单调推进，避免宿主 `performance` 差异）。

## Risks / Trade-offs

- **风险：测试环境与生产的语义分叉**（测试静默、生产上报）。缓解——两态由出口单点决定并有单测锁定，业务代码不判断环境。
- **风险：去重上报本身失控**（来源字符串写错导致重复上报）。缓解——来源取模块路径常量，单测断言同源只上报一次。
- **权衡：不接受「每处显式抛错」**，换来 842 用例不返工；代价是异常宿主下仍会退化为 `null` 返回，靠上报兜可见性。
- **风险：G1/G2 门禁脚本当前不存在**（`scripts/` 下无 `*mp*` 文件）。缓解——本变更的验收先用等价命令取证（源码 `globalThis` 计数、产物 `globalThis.uni` 读点计数），门禁脚本由 `add-frontend-test-gates` 落地后复跑一次。

## Migration Plan

1. 先落出口模块与其单测（不接线，可独立验证）。
2. 按域替换 12 个读取函数：请求/会话 → 路由/导航 → 页面/组合式，每域替换后跑该域单测。
3. 迁移测试替身与 10 处用例，跑全量 842 用例。
4. 收尾两处非 `uni` 全局取用，全量复跑。
5. 重建 `dist/build/mp-weixin`，取产物层证据；微信开发者工具冒烟（证据等级 1A：开发者工具算数，软键盘/地图层级/tabBar/安全区/真机项单列不阻塞）。
6. 回滚方式：单次提交内完成，`git revert` 即可；出口模块与新读取函数并存期间无数据迁移。

## Open Questions

- 门禁脚本（`check-mp-globalthis.mjs` / `check-mp-dist.mjs`）落地后，G1/G2 的判定阈值是否把 `*.spec.ts`、`test-utils/` 排除在外：本变更按「全量归零」执行，若门禁选择排除测试文件，需回头放宽本变更的验收口径。
- 生产错误上报走哪个通道（现有错误通道是否足以承接「运行时缺失」这一新错误类），待研发经理在 apply 时确认，不在本变更内新增上报链路。
