# W180 票据册：4.3 记录修正所涉缺陷 / 能力缺口

- 来源：软件公司-产品经理 W180（2026-12-22）
- 登记：软件公司-总经理
- 性质：**只建票，不实施**。本册不派单、不改业务代码、不跑测试、不动 `tasks.md`、不改变 4.3 结论。
- 编号说明：当前仓库没有统一的缺陷 / 工单编号系统；本单在 W180 票据册内编号为 **W180-T1 / W180-T2 / W180-T3**，未改 `docs/qa/MP-缺陷台账.md`、`docs/qa/PC-缺陷台账.md`、`docs/联调口径/pending.md` 等既有记录。正式编号与承载系统待产品经理确认；确认前以本册编号和文件路径引用。

## 票据一览

| 编号 | 标题 | 优先级 | 状态 | 是否 4.3 阻断项 | 归属初判 |
|---|---|---|---|---|---|
| W180-T1 | MP 助手「我的钱包」路由口径不一致导致跳转失败（条目 15） | 待产品经理指派 | Open（待受理） | 是（15 未通过） | 研发经理分派；涉及 assist 动作路由与 MP 导航处理 |
| W180-T2 | 秒杀空收货信息点击「立即抢购」先扣库存 / 额度且无释放入口 | **P1**（PM W180 明确） | Open（待受理） | 未由 PM 指定为本轮阻断项；30 / 31 仅因路径阻塞记受限，缺陷本身未消 | 研发经理分派；秒杀前端与交易 / 库存 / 额度链路 |
| W180-T3 | ACC 无完成 / 校验 MFA 端点，普通用户验收恒 403+2003（能力缺口） | 待产品经理指派 | Open（待受理） | **否**（PM 明确不算本里程碑阻断项，单独跟踪） | ACC + 产品 |
| W180-T4 | PC 端助手「我的钱包」动作永远不可达：G-07 `/me/wallet` 未交付且未进助手白名单，assist 下发的 `/wallet` 在 PC 亦非法 | P2 | Open（待受理） | **否**（PC/H5 端，与 MP-15 不同票；不得算作 MP-15 已修） | 研发经理分派；涉及 PC 路由注册表交付归属、助手白名单与 assist 路径口径 |

---

## W180-T1：MP 助手「我的钱包」路由口径不一致导致跳转失败

- **编号 / 状态**：W180-T1 / Open，待受理。
- **优先级**：待产品经理指派。条目 15 仍是 4.3 唯一「未通过」，是 4.3 阻断项。
- **来源与裁决**：产品经理 W180 第一项第 1 点、第二项第 1 点；W178 只读分诊 §2。裁决为**维持「未通过」，属产品缺陷，不是样本问题，不接受改记「受限」**。
- **可复现现象**：H5 走查条目 15 点击「打开我的钱包」后提示「没找到可跳转的页面，换个说法」；W157 的 570 行请求日志中没有 `/assist/navigate`。
- **证据**：
  - [W178 分诊报告 §2](C:/soft/progrom/Livelihood-Platform/docs/qa/w175-4.3-failure-triage-20261221/REPORT.md#L34-L77)（15 的逐条核对）
  - [W157 条目 15 运行记录](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/assistant-wallet.json)、[h5-requests.log](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/requests/h5-requests.log)（570 行；无 `/assist/navigate`）
  - 后端默认 route：[config.py L139-L144](C:/soft/progrom/Livelihood-Platform/services/assist/src/assist/core/config.py#L139-L144) 的 wallet route 为 PC 路径 `/wallet`
  - MP 导航处理：[action-frame.ts L100-L108](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/assistant/action-frame.ts#L100-L108)（`isNavigableRoute` 只认 `/pages/`）、[同文件 L150-L156](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/assistant/action-frame.ts#L150-L156)（`route` 非空不调 `/assist/navigate`）、[navigation-deps.ts L19](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/assistant/navigation-deps.ts#L19)
- **最小补证**（受理后先做）：
  1. 抓一次实际 `action.route` 响应体（`/assist/chat` 响应或 SSE action 帧），记录请求 / 响应与行号；
  2. 核对运行态 Nacos 中 wallet 的 route 配置；
  3. 将实际 `action.route`、白名单与 MP 判定逐项对照后再定修复方案。
- **修复边界**：修复方向由研发决定；**不得为了让 15 变绿去放宽 `isNavigableRoute` 白名单而不修后端路径**。本票不预设实现，不改白名单，不手改 W157 记录。
- **关票条件**：有实际响应体与运行态配置证据；修复由研发完成并交验；15 在有效走查窗口重验通过；产品经理验收。当前未修，15 仍记「未通过」。

---

## W180-T2：秒杀空收货信息点击「立即抢购」先扣库存 / 额度且无释放入口

- **编号 / 状态**：W180-T2 / Open，待受理。
- **优先级**：**P1**（产品经理 W180 明确）。
- **来源与裁决**：产品经理 W180 第一项第 3 点；W178 只读分诊 §4、§5。PM 明确：这是**数据一致性缺陷**，按 P1 立票；**不得以 spec 未明说为由不立票**。
- **缺陷描述**：当前收货信息为空时点击「立即抢购」，代码路径先扣库存 / 额度，再校验收货信息，且已生成 `pendingIntents` 无撤销 / 释放入口。现有 spec 未明说该场景，但 PM 已裁决其属于数据一致性缺陷，须单独立票。
- **证据**：
  - [W178 分诊报告 §4](C:/soft/progrom/Livelihood-Platform/docs/qa/w175-4.3-failure-triage-20261221/REPORT.md#L122-L163)（条目 30）、[§5](C:/soft/progrom/Livelihood-Platform/docs/qa/w175-4.3-failure-triage-20261221/REPORT.md#L164-L205)（条目 31）
  - [W157 seckill 运行记录](C:/soft/progrom/Livelihood-Platform/docs/qa/w157-4.3-inventory-walk-20261221/run/seckill.json)
  - 源码：[use-seckill.ts L548-L593](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/seckill/use-seckill.ts#L548-L593)（先扣减后校验收货信息，`pendingIntents` 无撤销）
  - 口径背景：[pending.md P-44](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L78)、[P-47](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L82)、[P-30](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L57)
- **当前记录口径**：30、31 本轮按 PM 裁决改记「受限（路径阻塞）」；这只说明本轮没有点到、没有扣减请求，**不代表缺陷已消除**，缺陷由本票跟踪。
- **修复边界**：只建票不实施。修复方向（校验前置或补偿 / 释放链路）和是否需要规格补充由研发评估、产品裁决；不得手改订单 / 库存 / 额度，不得在共享演示账号上试扣。复验需专用可回滚秒杀环境，先备份相关表与 Redis 键并记录计数。
- **关票条件**：空收货信息场景不再产生无释放的库存 / 额度扣减，或有经产品认可的补偿 / 释放路径；含回归测试与可回滚环境证据；30 / 31 有效复验；产品经理验收。

---

## W180-T3：ACC 无完成 / 校验 MFA 端点，普通用户验收恒 403+2003

- **编号 / 状态**：W180-T3 / Open，待受理。
- **优先级**：待产品经理指派。PM 明确**不算本里程碑阻断项**，单独跟踪；不改变本轮 41 的「受限（样本阻塞）」记录，也不改变 4.3 结论。
- **来源与裁决**：产品经理 W180 第一项第 4 点；W178 只读分诊 §7。ACC 无完成 / 校验 MFA 端点，普通用户恒返回 403+2003，属能力缺口，单独立票。
- **证据**：
  - [W178 分诊报告 §7](C:/soft/progrom/Livelihood-Platform/docs/qa/w175-4.3-failure-triage-20261221/REPORT.md#L248-L292)（条目 41 与 ACC MFA 链路）
  - [SessionFlow.java L223-L234](C:/soft/progrom/Livelihood-Platform/services/acc/src/main/java/com/msz/acc/application/SessionFlow.java#L223-L234)、[同文件 L278-L283](C:/soft/progrom/Livelihood-Platform/services/acc/src/main/java/com/msz/acc/application/SessionFlow.java#L278-L283)
  - [OrderCommandService.java L739-L758](C:/soft/progrom/Livelihood-Platform/services/trade/src/main/java/com/msz/trade/application/order/OrderCommandService.java#L739-L758)（`requireMfa` 返回 403+2003）
  - 网关 [JwtAuthFilter.java L84-L101](C:/soft/progrom/Livelihood-Platform/services/gateway/src/main/java/com/msz/gateway/filter/JwtAuthFilter.java#L84-L101)；[ACC OpenAPI](C:/soft/progrom/Livelihood-Platform/services/acc/docs/openapi.yaml) 无完成 / 校验 MFA 端点
  - 口径：[pending.md P-59](C:/soft/progrom/Livelihood-Platform/docs/联调口径/pending.md#L97)
- **边界**：只建票不实施。41 本轮因缺「SHIPPED / PENDING_ACCEPTANCE 且已完成 MFA」样本记受限；**不得伪造 `X-User-Mfa` 或 token claim**，不得绕过网关 / 交易鉴权。MFA 能力是否、何时在本里程碑外补齐由产品判断。
- **关票条件**：ACC 提供合法的 MFA 完成 / 校验端点并与网关、交易契约一致；具备合规样本后 41 复验；按独立跟踪项验收，不计入本里程碑 4.3 阻断。

---

## 登记边界

- 本册三张票均为 **Open（待受理，只建票不实施）**；未指定负责人 / 排期，未改代码、测试、compose、OpenAPI、PRD、specs、`tasks.md` 或历史台账。
- 编号为 W180 票据册内编号；正式编号系统与迁移方式待产品经理确认。
- 修正后的 4.3 记录为：**通过 18 / 受限 25 / 未通过 1（仅 15）**；4.3 仍不通过、`tasks.md` 仍为 `[ ]`。三条结论不变：① 15 未修；② MP 端 44 条本轮一条未走；③ 本册只是立票，不是修复验收。

---

## 正式立项（产品经理，2026-12-23 09:40 +08:00）

**W180-T1 正式票号 = `MP-15`**（取 `成果/03-测试截图/inventory.md` 的条目序号，与 `W180-T1` 同票，双向可查）。状态由 `Open（待受理）` 改为 **已受理（修复中）**。

- **根因（MP 端 44 条走查坐实，非样本问题）**：assist 默认白名单把 `wallet` 目标写成 `/wallet`（[config.py L139-L145](C:/soft/progrom/Livelihood-Platform/services/assist/src/assist/core/config.py#L139-L145)）；运行态 `ASSIST_NACOS_ENABLED=false`（同文件 L437、[start-demo.mjs L277](C:/soft/progrom/Livelihood-Platform/scripts/handover/start-demo.mjs#L277)），8848 无监听，故生效的就是该默认值；MP 路由守卫 `isNavigableRoute` 只接受 `/pages/` 前缀 → 点击不跳，提示「没找到可跳转的页面，换个说法」。运行态响应体实测 `{"type":"NAVIGATE","route":"/wallet","needConfirm":true}`。
- **方案裁定：A2（只改小程序端，做精确语义别名），不改 assist 后端。** 依据（架构师 W186 只读实测）：`/assist/chat` 的 `ChatRequest` 只有 `sessionId/message/stream`，无 platform/source/appId 字段（[chat.py L94-L107](C:/soft/progrom/Livelihood-Platform/services/assist/src/assist/api/chat.py#L94-L107)、[openapi.yaml L362-L378](C:/soft/progrom/Livelihood-Platform/services/assist/docs/openapi.yaml#L362-L378)），后端无法按端分流；改默认值又需同步改前端 `navigateTo`，并不更小，且影响所有调用端。**A1 与「新增 platform 字段」第三方案均否决。**
- **PM 前提更正（架构师提出，我确认）**：我原以为「H5 端 `/wallet` 合法且此前可用」，实测不成立——W157 的 H5 端条目 15 同样「未通过」，且 5173 的 H5 产物就是 `apps/miniprogram` 的 H5 构建（路由形如 `#/pages/...`），源码无 `/wallet` 页面。因此 A2 一次改动同时覆盖 H5 与 MP 两端，不是我原先设想的「不能动 H5」。
- **映射目标**：小程序**没有独立钱包页**，钱包区块在 P-06「我的」页内（[routes.ts L87](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/router/routes.ts#L87)、[MineView.vue L105-L159](C:/soft/progrom/Livelihood-Platform/apps/miniprogram/src/pages/mine/MineView.vue#L105-L159)），故 `/wallet` → `/pages/mine/index`；因该页是 tabBar 页，须走 `uni.switchTab`。**验收口径写「落到我的页并出现记账汇总与钱包流水」，不得写成独立钱包页。**
- **实现单**：`#W187`（前端工程师）。改动面仅 `apps/miniprogram/src/pages/assistant/action-frame.ts`、同目录 `navigation-deps.ts` 与其两个 spec；**不得改** assist、`apps/pc`、`router/**`、`pages/mine/**`、PRD/specs/tasks、Nacos、start-demo、两个冻结证据目录；不构建、不开开发者工具、不 commit。
- **后续（我另派）**：重建小程序包 + 只复走 MP-15 一条，受 ≥4 GiB 两次采样内存闸门约束（当前 3.58 GiB，未开）。修完并复走通过后，才重判 4.3 是否可由 `[ ]` 转勾。
- **不在本票范围**：PC 端 G-07 是 `/me/wallet`，当前不认 `/wallet`，PC 助手钱包动作仍可能「目标不可达」，需另开票，不得算作本票已修。

---

## W180-T4：PC 端助手「我的钱包」动作不可达（G-07 未交付 + 路径口径不一致）

- **编号 / 状态**：W180-T4 / Open，待受理（2026-12-23 18:20 +08:00 由产品经理正式登记，此前仅在第 89 行以「不在本票范围」提及）。
- **优先级**：**P2**。理由：PC 端为 fail-closed，按钮置灰、无崩溃、无数据错误；不阻断 4.3（4.3 的 15 是小程序端，已由 MP-15 单独承载），但与 MP-15 同源（assist 助手动作路径口径），应随 MP-15 一并收口，避免两端长期各说一套。
- **缺陷事实（只读实测，未改代码）**：
  1. **PC 端没有交付 G-07 钱包页**。注册表里 G-07 写作 `path: '/me/wallet'` 但**未标注 `delivery`**，`defineRoute` 缺省落 `out-of-scope`（[registry.ts L141](C:/soft/progrom/Livelihood-Platform/apps/pc/src/routes/registry.ts#L141)、[L195](C:/soft/progrom/Livelihood-Platform/apps/pc/src/routes/registry.ts#L195)、[L207](C:/soft/progrom/Livelihood-Platform/apps/pc/src/routes/registry.ts#L207)），而路由树只挂 `in-scope` / `base`（同文件 L5、`routableRoutes()`）→ `/me/wallet` 在 PC 不可达。旁证：`apps/pc/src/features/wallet/` 下只有 `BindAccountPanel.tsx`（账号绑定面板），**没有钱包页组件**；`in-scope` 条目全仓仅 14 条，G-04…G-07 均不在其中。
  2. **assist 下发的 `/wallet` 在 PC 也过不了白名单**。PC 助手白名单不是独立清单，而是注册表派生：`delivery === 'in-scope' && assistantWhitelist === true`（[whitelist.ts L25-L31](C:/soft/progrom/Livelihood-Platform/apps/pc/src/features/assistant/whitelist.ts#L25-L31)、[registry.ts L216](C:/soft/progrom/Livelihood-Platform/apps/pc/src/routes/registry.ts#L216) 的注释口径）。`/wallet` 与 `/me/wallet` 都不在候选集内 → `findAssistantTarget` 返回 `null`。
  3. **用户可见表现**：PC 助手 `NAVIGATE` 动作反查白名单失败时渲染**置灰的「目标不可达」按钮**（[ActionCards.tsx L135](C:/soft/progrom/Livelihood-Platform/apps/pc/src/features/assistant/ActionCards.tsx#L135)、[L164](C:/soft/progrom/Livelihood-Platform/apps/pc/src/features/assistant/ActionCards.tsx#L164)），即 fail-closed，不跳错页也不抛错。原有 PC 助手单测只覆盖 `/complaints/new`（[fixtures/assist.ts L167-L185](C:/soft/progrom/Livelihood-Platform/apps/pc/src/mocks/fixtures/assist.ts#L167-L185)），**从未覆盖 wallet 语义**。
- **根因判断**：与 MP-15 同源——assist 默认白名单把 `wallet` 目标写成平台无关字符串 `/wallet`（[config.py L139-L145](C:/soft/progrom/Livelihood-Platform/services/assist/src/assist/core/config.py#L139-L145)），而两端各自的事实路径是 MP `/pages/mine/index`（钱包区块在「我的」页内）、PC `/me/wallet`（且该页未交付）。MP-15 的 A2 只在小程序动作帧内做了别名，**PC 侧无对应映射，故本票未被 MP-15 修复覆盖**。
- **建议方案（待研发经理分解，本册不实施）**：三选一，产品倾向 ①+③ 组合。
  ① **PC 侧加显式语义别名 + 白名单内的真实落点**：`/wallet` → 一个**已交付**的 PC 页面（候选：G-06 `/me/account` 的账号资产区块，或先由产品确认 G-07 是否在本里程碑交付）。没有落点就不能改，否则等于伪造可达。
  ② **补齐 G-07 交付**：把 `/me/wallet` 标 `delivery: 'in-scope'` 并实现钱包页（`/acc/wallet/summary`、`/acc/wallet/flows` 契约已存在），再让别名指向它。改动面最大，需产品确认是否本里程碑内做。
  ③ **契约侧收口**：给 `/assist/chat` 增加平台字段并让后端按端返回路由——**已被 MP-15 裁定否决**（改动面大于两端各自别名），本票不重提。
- **边界**：只建票不实施。不得为让按钮变绿而把 `/wallet` 塞进 `assistantWhitelist`（等于放宽「仅平台内已交付页」口径）；不得改 `isSameOriginPath`；不得改 assist 默认白名单（MP-15 已裁定 A1 否决）；本票**不计入 4.3 阻断**，也**不得**在任何汇报里写成「MP-15 两端已修」。
- **关票条件**：PC 助手「我的钱包」动作在真实运行态下点击后落到**已交付**的页面且页面标题/区块与产品口径一致（需运行态截图 + 该页请求 200 证据）；或产品书面裁定 PC 端本期不提供该动作，并把「目标不可达」写入已知限制。
