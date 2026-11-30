# Proposal

## Why

消费端链路已明确让给小程序端，但小程序侧仍是空壳。D31 把经营端与监管端留在 PC，PC 端又按「PC 只做展示、详情与下单由小程序承载」收敛了交付面（`consumer-home` 明文如此要求）；结果是 PC 端 19 页交付面里多处把真实动作指向小程序，而 `apps/miniprogram` 当前只有 1 个脚手架页面、无 tabBar、无请求层、无会话能力——两端一起看，消费链路是一条断在中间的线。

现在做它的依据已经齐备：13 个必备页面（`P-01`～`P-07`、`P-09`～`P-14`，另有可选 `P-08`）的页面清单与接口映射早在 `apps/miniprogram/docs/` 定稿；小程序专用会话端点 `POST /acc/auth/miniprogram/{login,refresh}` 已由 `acc-session` 定档并在网关放行；文档中的 41 条接口引用经 `scripts/check-doc-operation-refs.mjs` 实测 **全部命中** 契约，接口口径不需要返工。9 个页面的后端服务已落地，缺的只是端上实现。

## What Changes

- **新建 13 个必备页面 + 1 个可选页面**：`P-01` 登录、`P-02` 首页、`P-03` 找好店、`P-04` 一店一档、`P-05` 红黑榜、`P-06` 我的、`P-07` 助手、`P-09` 实时物流、`P-10` 商品详情、`P-11` 秒杀会场、`P-12` 下单确认、`P-13` 我的订单、`P-14` 评价，以及可选 `P-08` 证照上传。`P-06` 与 `P-08` 为完全新增页面，PC 无对应实现。
- **补齐运行地基**：统一请求层（含 `Authorization` 与 `traceId` 注入）、加载/空/错/无权限四态容器、会话与静默换发、4 个 tab 的路由壳与登录守卫、助手跳转信封。
- **TRADE 与 DELIVERY 未落地处的数据取自契约 mock**：`P-09`、`P-11` 的抢购动作、`P-12`、`P-13`、`P-14` 依赖的交易与配送服务目前只有健康检查骨架。这部分数据 SHALL 以 `services/{trade,delivery}/docs/openapi.yaml` 为准生成 mock，界面 MUST 显式标注「演示数据」，且 MUST NOT 被记为联调通过。
- **助手采用独立页面形态**（`P-07` 为独立页），不做跨页浮层。理由见 design。
- **首页不设「今日提醒」卡片**：其原数据源 TICKET 已随裁剪下线，且无可信替代源。首页只保留红黑榜摘要卡与 4 个不依赖接口的快捷入口，与 PC 首页口径一致。
- **工程收口**：接入 `@minsheng/api-client` 与 `@minsheng/shared`，补齐 `tsconfig`，并把 `apps/miniprogram` 纳入根级 `lint` / `typecheck` / `test` 三项门禁。
- 不改动任何后端服务、不改动任何既有契约。

## Capabilities

### New Capabilities

- `miniprogram-runtime`：小程序运行地基——请求与鉴权注入、四态容器、会话与静默换发、登录守卫与退回来路、契约 mock 通道与演示数据标注。
- `miniprogram-consumer`：小程序消费端页面与交互——13 个必备页面与 1 个可选页面的可验收行为、状态矩阵与跨页面语义（幂等提交、抢购两步、倒计时以服务端为准、断流不清空等）。

### Modified Capabilities

（无。）

三条理由，均为刻意取舍而非遗漏：其一，`consumer-home` 与 `consumer-login` 的既有要求带载体限定（「PC 桌面视口不滚动」「MUST NOT 进入浏览器可读存储」「页面地址」），它们描述的是 PC 上的行为；小程序是另一载体，把它的行为塞进这两份规格会让原有场景不可验证。其二，`acc-session` 已包含小程序端刷新凭据的两条要求，本变更只消费不改动。其三，`platform-frontend-assistant` 约束的是 PC 助手浮层，`P-07` 走独立页且跳转闭环在端上重写，不修改其要求。

## Impact

- **前端代码**：`apps/miniprogram/src` 新增页面目录、组件、请求层、会话态与主题变量；`apps/miniprogram/package.json` 增加 `@minsheng/api-client` 与 `@minsheng/shared` 两条依赖；新增 `apps/miniprogram/tsconfig.json`。
- **门禁**：根 `package.json` 的 `lint` / `typecheck` 脚本与 `vitest.config.ts` 的 `include` / coverage 范围需扩展到 `apps/miniprogram`，否则该端不受任何门禁约束。
- **接口**：只消费，不新增、不修改契约。`P-02` 首页数据面收窄为 2 个接口（`GET /acc/me`、`GET /cred/redblack`）。
- **后端**：不涉及。TRADE（契约 19 个 operation）与 DELIVERY（38 个 operation）的落地不在本变更范围内，本变更以契约 mock 承接并在后续变更中替换。
- **文档**：`apps/miniprogram/docs/` 三份文档中已过期的「待补充」（助手推荐/快捷操作的出参、钱包汇总出参、骑手位置字段名）随实现收口；`03-技术选型与目录骨架.md` 的「选型未定」需改为已定档结论（PDD §3 移动端 uni-app）。
- **不影响**：PC 端任何页面与路由；`acc-session`、`platform-gateway` 等后端相关能力规格。